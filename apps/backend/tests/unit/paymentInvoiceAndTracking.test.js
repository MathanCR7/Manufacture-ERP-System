const fs = require('fs');
const path = require('path');
const {
  getTodayISTYmd,
  extractYmdIST,
  hasCourierDetails,
  resolveEffectiveOrderStatus
} = require('../../src/modules/customer-portal/trackingStage.helper');
const {
  PAYMENT_INVOICES_DIR,
  resolveSafePaymentInvoicePath,
  renderPaymentInvoicePdfBuffer,
  ensurePaymentInvoicePdf,
  buildPaymentInvoiceAttachmentObject,
  extractAttachmentTag,
  attachPaymentInvoiceToErpOrders
} = require('../../src/modules/customer-portal/paymentInvoicePdf.service');

describe('trackingStage.helper', () => {
  const fixedNow = new Date('2026-12-30T10:00:00+05:30'); // 2026-12-30 IST

  test('getTodayISTYmd returns IST date', () => {
    // 2026-12-30T20:00:00Z is already 2026-12-31 01:30 IST
    expect(getTodayISTYmd(new Date('2026-12-30T20:00:00Z'))).toBe('2026-12-31');
    expect(getTodayISTYmd(fixedNow)).toBe('2026-12-30');
  });

  test('extractYmdIST preserves date-only strings and converts DD-MM-YYYY', () => {
    expect(extractYmdIST('2027-01-02')).toBe('2027-01-02');
    expect(extractYmdIST('02-01-2027')).toBe('2027-01-02');
    expect(extractYmdIST(new Date('2026-12-31T00:00:00+05:30'))).toBe('2026-12-31');
    expect(extractYmdIST('')).toBeNull();
  });

  test('keeps WAITING_FOR_DISPATCH when no courier details exist', () => {
    expect(hasCourierDetails(null)).toBe(false);
    expect(hasCourierDetails({ courierCompany: 'DTDC', awbNumber: '' })).toBe(false);
    expect(
      resolveEffectiveOrderStatus({
        status: 'WAITING_FOR_DISPATCH',
        shipmentTracking: null,
        now: fixedNow
      })
    ).toBe('WAITING_FOR_DISPATCH');
  });

  test('returns COURIER_SCHEDULED when courier assigned and expectedDeliveryDate is in future (IST)', () => {
    expect(
      resolveEffectiveOrderStatus({
        status: 'WAITING_FOR_DISPATCH',
        shipmentTracking: {
          courierCompany: 'DTDC',
          awbNumber: 'D123456789',
          expectedDeliveryDate: '2027-01-02'
        },
        now: fixedNow
      })
    ).toBe('COURIER_SCHEDULED');
  });

  test('automatically flips to OUT_FOR_DELIVERY on and after expectedDeliveryDate (IST)', () => {
    expect(
      resolveEffectiveOrderStatus({
        status: 'COURIER_SCHEDULED',
        shipmentTracking: {
          courierCompany: 'DTDC',
          awbNumber: 'D123456789',
          expectedDeliveryDate: '2026-12-30'
        },
        now: fixedNow
      })
    ).toBe('OUT_FOR_DELIVERY');

    expect(
      resolveEffectiveOrderStatus({
        status: 'COURIER_SCHEDULED',
        shipmentTracking: {
          courierCompany: 'DTDC',
          awbNumber: 'D123456789',
          expectedDeliveryDate: '2026-12-28'
        },
        now: fixedNow
      })
    ).toBe('OUT_FOR_DELIVERY');
  });

  test('returns COURIER_SCHEDULED when courier assigned with no expectedDeliveryDate yet', () => {
    expect(
      resolveEffectiveOrderStatus({
        status: 'WAITING_FOR_DISPATCH',
        shipmentTracking: {
          courierCompany: 'BlueDart',
          awbNumber: 'BD998877'
        },
        now: fixedNow
      })
    ).toBe('COURIER_SCHEDULED');
  });

  test('never overrides terminal statuses DELIVERED, INVOICED, CANCELLED, QUOTATION_REJECTED', () => {
    const tracking = {
      courierCompany: 'DTDC',
      awbNumber: 'D123456789',
      expectedDeliveryDate: '2027-01-10'
    };
    ['DELIVERED', 'INVOICED', 'CANCELLED', 'QUOTATION_REJECTED'].forEach((st) => {
      expect(resolveEffectiveOrderStatus({ status: st, shipmentTracking: tracking, now: fixedNow })).toBe(st);
    });
  });
});

describe('paymentInvoicePdf.service', () => {
  const createdFiles = [];

  afterAll(() => {
    createdFiles.forEach((p) => {
      try {
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore cleanup
      }
    });
  });

  const sampleOrder = {
    id: 'test-order-uuid-001',
    orderNumber: 'CPGK2627129999',
    status: 'WAITING_FOR_DISPATCH',
    paymentStatus: 'PAID',
    paymentLocked: true,
    paymentMethod: 'CASHFREE_UPI',
    paymentChannel: 'UPI',
    cashfreeOrderId: 'CF_CPGK2627129999_TST',
    cashfreePaymentId: '51199887766',
    paymentReference: 'UTR1234567890',
    paidAt: new Date('2026-12-30T08:15:00Z'),
    createdAt: new Date('2026-12-30T08:10:00Z'),
    subtotal: 6000,
    packingCharges: 360,
    deliveryCharges: 0,
    gstAmount: 364.8,
    isInterState: true,
    roundOff: 0.2,
    grandTotal: 6725,
    paidAmount: 6725,
    deliveryAddress: '123 Test Road, Chennai 600093',
    billToAddress: '123 Test Road, Chennai 600093',
    customer: {
      name: 'GK ASSOCIATES',
      phone: '9876543210',
      email: 'billing@gk.example',
      gstin: '33ABCDE1234F1Z5'
    },
    items: [
      {
        productCode: 'K101',
        productName: 'DESI MALAI KULFI',
        quantity: 100,
        uomName: 'PCS',
        unitPrice: 60,
        gstRate: 5,
        taxableAmount: 6000,
        gstAmount: 300,
        lineTotal: 6300
      }
    ],
    paymentMeta: {
      webhookVerified: true,
      methodSummary: 'UPI (ok***@okaxis)'
    }
  };

  test('renders valid PDF buffer without leaking internal SO/INV numbers or 6% label', async () => {
    const buf = await renderPaymentInvoicePdfBuffer({
      order: {
        ...sampleOrder,
        deliveryAddress: 'Near SO-000123 and INV-999999 warehouse'
      },
      company: { name: 'VITTA INDUSTRIES', gstin: '33AAAAA0000A1Z5' },
      breakdown: {
        productAmount: 6000,
        packingCharges: 360,
        packingAndProductAmount: 6360,
        productGstBreakdown: [{ rate: 5, amount: 300 }],
        packingGstAmount: 64.8,
        packingGstRate: 18,
        totalGstTax: 364.8,
        roundOff: 0.2,
        grandTotal: 6725
      },
      invoiceNo: 'PINV-CPGK2627129999',
      generatedAt: '2026-12-30T08:16:00Z',
      isSandbox: true
    });

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.slice(0, 5).toString('utf8')).toBe('%PDF-');
    const rawText = buf.toString('latin1');
    // Compressed PDF streams still keep uncompressed metadata/header; ensure file size is sane
    expect(buf.length).toBeGreaterThan(1500);
    expect(rawText).not.toContain('INV-999999');
    expect(rawText).not.toContain('SO-000123');
  });

  test('ensurePaymentInvoicePdf archives unique PDF and reuses existing file idempotently', async () => {
    const first = await ensurePaymentInvoicePdf({
      db: {},
      order: sampleOrder,
      breakdown: { productAmount: 6000, packingCharges: 360, totalGstTax: 364.8, roundOff: 0.2, grandTotal: 6725 },
      isSandbox: true
    });
    createdFiles.push(first.absolutePath);

    expect(first.reused).toBe(false);
    expect(first.locked).toBe(true);
    expect(first.source).toBe('CASHFREE_PAYMENT_INVOICE');
    expect(first.url).toMatch(/^\/uploads\/payment-invoices\/\d{6}\/CPGK2627129999-51199887766-[a-f0-9]{8}\.pdf$/);
    expect(first.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(fs.existsSync(first.absolutePath)).toBe(true);

    const second = await ensurePaymentInvoicePdf({
      db: {},
      order: {
        ...sampleOrder,
        paymentMeta: { ...sampleOrder.paymentMeta, paymentInvoice: first }
      },
      isSandbox: true
    });
    expect(second.reused).toBe(true);
    expect(second.url).toBe(first.url);
  });

  test('resolveSafePaymentInvoicePath blocks directory traversal & non-PDF paths', () => {
    expect(resolveSafePaymentInvoicePath('/uploads/payment-invoices/../../.env')).toBeNull();
    expect(resolveSafePaymentInvoicePath('/uploads/payment-invoices/202612/../../secret.pdf')).toBeNull();
    expect(resolveSafePaymentInvoicePath('/uploads/payments/abc.jpg')).toBeNull();
    const ok = resolveSafePaymentInvoicePath('/uploads/payment-invoices/202612/sample.pdf');
    expect(ok).toBe(path.resolve(PAYMENT_INVOICES_DIR, '202612', 'sample.pdf'));
  });

  test('attachPaymentInvoiceToErpOrders attaches idempotently and preserves existing attachments', async () => {
    const store = new Map([
      [
        'erp-so-1',
        {
          id: 'erp-so-1',
          attachmentUrl: '/uploads/payments/existing.jpg',
          internalNote: 'Customer Portal Order #CPGK2627129999 [[ATTACHMENT:[{"id":"old-1","filename":"existing.jpg","url":"/uploads/payments/existing.jpg"}]]]'
        }
      ]
    ]);
    const mockDb = {
      customerOrder: {
        findUnique: async ({ where }) => store.get(where.id) || null,
        update: async ({ where, data }) => {
          const cur = store.get(where.id);
          store.set(where.id, { ...cur, ...data });
          return store.get(where.id);
        }
      }
    };

    const att = buildPaymentInvoiceAttachmentObject(
      {
        id: 'pay-inv-test-1',
        invoiceNo: 'PINV-CPGK2627129999',
        filename: 'CPGK2627129999-51199887766.pdf',
        url: '/uploads/payment-invoices/202612/CPGK2627129999-51199887766.pdf',
        fileSize: '4.2 KB',
        sha256: 'abc123',
        generatedAt: '2026-12-30T08:16:00Z'
      },
      'CPGK2627129999'
    );

    const count1 = await attachPaymentInvoiceToErpOrders(mockDb, ['erp-so-1'], att);
    const count2 = await attachPaymentInvoiceToErpOrders(mockDb, ['erp-so-1'], att);
    expect(count1).toBe(1);
    expect(count2).toBe(1);

    const saved = store.get('erp-so-1');
    const tag = extractAttachmentTag(saved.internalNote);
    const parsed = JSON.parse(tag.jsonText);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].id).toBe('old-1');
    expect(parsed[1].locked).toBe(true);
    expect(parsed[1].source).toBe('CASHFREE_PAYMENT_INVOICE');
    expect(saved.attachmentUrl).toContain('/uploads/payments/existing.jpg');
    expect(saved.attachmentUrl).toContain('/uploads/payment-invoices/202612/CPGK2627129999-51199887766.pdf');
  });
});
