const mockDb = {
  finishedProduct: { findMany: jest.fn() },
  customerPortalOrder: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn()
  },
  customerPortalOrderItem: {
    deleteMany: jest.fn(),
    createMany: jest.fn()
  },
  customerOrder: {
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  },
  customerPortalWishlist: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn()
  },
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn(),
  $transaction: jest.fn(async (cb) => cb(mockDb))
};

jest.mock('../../src/database/prisma', () => mockDb);
jest.mock('../../src/database/migrations/ensure_customer_portal_schema', () => ({
  ensureCustomerPortalSchema: jest.fn().mockResolvedValue({ applied: 0, errors: [] })
}));
jest.mock('../../src/services/documentSeries.service', () => ({
  getNextDocumentNumber: jest.fn().mockResolvedValue({ docNo: 'SO-TEST-001' })
}));
jest.mock('../../src/utils/auditAndNotify', () => ({
  emitModuleEvent: jest.fn().mockResolvedValue(true)
}));
jest.mock('../../src/database/migrations/ensure_cashfree_payment_schema', () => ({
  ensureCashfreePaymentSchema: jest.fn().mockResolvedValue(true)
}));
jest.mock('../../src/modules/customer-portal/cashfree.service', () => ({
  isCashfreeConfigured: jest.fn().mockReturnValue(true),
  getCashfreeEnv: jest.fn().mockReturnValue('SANDBOX'),
  amountsMatchExact: jest.fn((a, b) => Math.round(Number(a) * 100) === Math.round(Number(b) * 100)),
  sanitizeGatewayPayload: jest.fn((x) => x),
  summarizePaymentMethod: jest.fn(() => ({ group: 'UPI', methodCode: 'CASHFREE_UPI', summary: 'UPI (ab***@okicici)' })),
  verifyWebhookSignature: jest.fn().mockReturnValue({ valid: true }),
  createCashfreeOrder: jest.fn().mockResolvedValue({
    cashfreeOrderId: 'CF_TEST_1',
    paymentSessionId: 'sess_test_1',
    env: 'SANDBOX',
    mode: 'SANDBOX'
  }),
  verifyCashfreeOrder: jest.fn()
}));

const controller = require('../../src/modules/customer-portal/customerPortal.controller');

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; }
  };
  return res;
};

describe('B2B Customer Portal Storefront -> ERP Lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.$queryRawUnsafe.mockResolvedValue([]);
    mockDb.$transaction.mockImplementation(async (cb) => cb(mockDb));
    mockDb.customerOrder.update.mockResolvedValue({});
  });

  test('parseOptionalDate handles YYYY-MM-DD, DD-MM-YYYY, and rejects empty/invalid', () => {
    expect(controller.parseOptionalDate('2026-12-30').toISOString()).toContain('2026-12-30');
    expect(controller.parseOptionalDate('30-12-2026').toISOString()).toContain('2026-12-30');
    expect(controller.parseOptionalDate('')).toBeNull();
    expect(controller.parseOptionalDate(null)).toBeNull();
    expect(controller.parseOptionalDate('not-a-date')).toBeNull();
  });

  test('evaluateOrderStockAvailability returns WAITING_FOR_DISPATCH when all ordered qty is available', async () => {
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Mango Kulfi', currentStock: 50 },
      { id: 'p2', code: 'P102', productName: 'Pista Stick', currentStock: 20 }
    ]);

    const res = await controller.evaluateOrderStockAvailability([
      { productId: 'p1', quantity: 25 },
      { productId: 'p2', quantity: 20 }
    ], mockDb);

    expect(res.allInStock).toBe(true);
    expect(res.shortageCount).toBe(0);
    expect(res.nextSuggestedStatus).toBe('WAITING_FOR_DISPATCH');
  });

  test('evaluateOrderStockAvailability returns ON_PRODUCTION when ordered qty exceeds currentStock (incl. duplicate lines)', async () => {
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Mango Kulfi', currentStock: 10 }
    ]);

    const res = await controller.evaluateOrderStockAvailability([
      { productId: 'p1', quantity: 6 },
      { productId: 'p1', quantity: 6 }
    ], mockDb);

    expect(res.allInStock).toBe(false);
    expect(res.shortageCount).toBe(1);
    expect(res.nextSuggestedStatus).toBe('ON_PRODUCTION');
    expect(res.items[1].shortfall).toBe(2);
  });

  test('createPortalOrder sets ORDER_PLACED with delivery preferences and stockCheckMeta', async () => {
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Mango Kulfi', salePrice: 50, cgst: 2.5, sgst: 2.5, currentStock: 100, unit: { abbreviation: 'pcs' } }
    ]);
    mockDb.customerPortalOrder.create.mockImplementation(async ({ data }) => ({
      id: 'ord-1',
      ...data,
      customer: { name: 'Royal Foods' },
      items: data.items.create
    }));

    const req = {
      customerPortal: { customerId: 'c1', portalAccountId: 'a1', customer: { name: 'GURUKSHETA', address: 'Chennai' } },
      body: {
        items: [{ productId: 'p1', quantity: 10 }],
        orderType: 'QUOTATION', // forced to ORDER on customer side
        requestedDeliveryDate: '2026-12-31',
        deliveryMode: 'Road Transport',
        deliveryAddress: 'Tampered Address',
        billToAddress: 'Tampered HQ',
        customerNote: 'Need insulated crate'
      }
    };
    const res = makeRes();
    const next = jest.fn();

    await controller.createPortalOrder(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.body.orderNumber).toMatch(/^CPGU\d{6}0001$/);
    expect(res.body.status).toBe('ORDER_PLACED');
    expect(res.body.orderType).toBe('ORDER');
    expect(res.body.deliveryMode).toBe('Road Transport');
    // Addresses come from authoritative DB profile, not client override
    expect(res.body.deliveryAddress).toBe('Chennai');
    expect(res.body.billToAddress).toBe('Chennai');
    // Auto 6% packing & delivery charge (6% of 500 = 30) taxed at 18% (5.40) + product 5% (25) = 30.40
    expect(res.body.packingCharges).toBe(30);
    expect(res.body.packingGstRate).toBe(18);
    expect(res.body.billingBreakdown.productAmount).toBe(500);
    expect(res.body.billingBreakdown.packingAndProductAmount).toBe(530);
    expect(res.body.billingBreakdown.packingGstAmount).toBe(5.4);
    expect(res.body.billingBreakdown.totalGstTax).toBe(30.4);
    expect(res.body.billingBreakdown.roundOff).toBe(-0.4);
    expect(res.body.billingBreakdown.grandTotal).toBe(560);
    expect(res.body.stockCheckMeta.nextSuggestedStatus).toBe('WAITING_FOR_DISPATCH');
  });

  test('getPendingPortalOrderAlertsAdmin fetches ORDER_PLACED and legacy REQUESTED orders', async () => {
    mockDb.customerPortalOrder.findMany.mockResolvedValue([
      { id: 'ord-1', orderNumber: 'CP-000001', status: 'ORDER_PLACED', items: [{ productId: 'p1', quantity: 5 }] }
    ]);
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Mango Kulfi', currentStock: 3 }
    ]);

    const res = makeRes();
    await controller.getPendingPortalOrderAlertsAdmin({}, res, jest.fn());
    expect(res.body.count).toBe(1);
    expect(res.body.orders[0].stockCheckMeta.nextSuggestedStatus).toBe('ON_PRODUCTION');
    expect(res.body.deliveryModes).toContain('Customer Self-Pickup');
  });

  test('convertToSalesOrderAdmin allows converting from ORDER_PLACED and sets WAITING_FOR_DISPATCH or ON_PRODUCTION', async () => {
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-1',
      orderNumber: 'CP-000001',
      customerId: 'c1',
      status: 'ORDER_PLACED',
      subtotal: 500,
      discountAmount: 0,
      packingCharges: 100,
      packingGstRate: 18,
      deliveryCharges: 200,
      deliveryGstRate: 18,
      otherCharges: 0,
      gstAmount: 79,
      cgstAmount: 39.5,
      sgstAmount: 39.5,
      igstAmount: 0,
      isInterState: false,
      roundOff: 0,
      grandTotal: 879,
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      deliveryMode: 'Rail Cargo',
      customer: { name: 'Royal Foods', phone: '9876543210' },
      items: [{ productId: 'p1', productName: 'Mango Kulfi', quantity: 10, unitPrice: 50, discountPercent: 0, gstRate: 5, taxableAmount: 500 }]
    });
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Mango Kulfi', currentStock: 2 } // shortage -> ON_PRODUCTION
    ]);
    mockDb.customerOrder.create.mockResolvedValue({ id: 'erp-so-1' });
    mockDb.customerPortalOrder.update.mockImplementation(async ({ data }) => ({
      id: 'ord-1',
      orderNumber: 'CP-000001',
      ...data
    }));

    const res = makeRes();
    const next = jest.fn();
    await controller.convertToSalesOrderAdmin({ params: { id: 'ord-1' }, user: { id: 'u1' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.body.status).toBe('ON_PRODUCTION');
    expect(res.body.orderReceivedAt).toBeTruthy();
    expect(res.body.deliveryMode).toBe('Rail Cargo');
  });

  test('syncFromSalesOrderAdmin computes WAITING_FOR_DISPATCH on STANDARD and preserves OUT_FOR_DELIVERY', async () => {
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Mango Kulfi', currentStock: 100 }
    ]);
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-1',
      status: 'ORDER_PLACED',
      items: [{ productId: 'p1', quantity: 5 }]
    });
    mockDb.customerPortalOrder.update.mockImplementation(async ({ data }) => ({
      id: 'ord-1',
      orderNumber: 'CP-000001',
      ...data
    }));

    const res = makeRes();
    await controller.syncFromSalesOrderAdmin({
      params: { id: 'ord-1' },
      body: {
        erpOrderId: 'so-1',
        orderMode: 'STANDARD',
        deliveryDate: '2026-12-31',
        shippingMethod: 'Express Courier',
        vehicleNo: 'TN-01-AB-1234',
        lrNo: 'LR-9988',
        items: [{ productId: 'p1', quantity: 5, unitPrice: 50, gstRate: 5 }]
      }
    }, res, jest.fn());

    expect(res.body.status).toBe('WAITING_FOR_DISPATCH');
    expect(res.body.deliveryMode).toBe('Express Courier');
    expect(res.body.vehicleNo).toBe('TN-01-AB-1234');
    expect(res.body.lrNo).toBe('LR-9988');

    // Does not downgrade OUT_FOR_DELIVERY back to WAITING_FOR_DISPATCH
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-1',
      status: 'OUT_FOR_DELIVERY',
      items: [{ productId: 'p1', quantity: 5 }]
    });
    mockDb.customerPortalOrder.update.mockImplementationOnce(async ({ data }) => ({
      id: 'ord-1',
      orderNumber: 'CP-000001',
      status: 'OUT_FOR_DELIVERY',
      ...data
    }));
    const res2 = makeRes();
    const next2 = jest.fn();
    await controller.syncFromSalesOrderAdmin({
      params: { id: 'ord-1' },
      body: { erpOrderId: 'so-1', orderMode: 'STANDARD', items: [{ productId: 'p1', quantity: 5, unitPrice: 50, gstRate: 5 }] }
    }, res2, next2);
    expect(next2).not.toHaveBeenCalled();
    expect(res2.body.status).toBe('OUT_FOR_DELIVERY');

    // Invoicing before dispatch records erpInvoiceId/invoicedAt without prematurely marking DELIVERED
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-inv-pre',
      status: 'WAITING_FOR_DISPATCH',
      orderNumber: 'CP-000003',
      deliveredAt: null,
      items: [{ productId: 'p1', quantity: 2 }]
    });
    mockDb.customerPortalOrder.update.mockImplementationOnce(async ({ data }) => ({
      id: 'ord-inv-pre',
      orderNumber: 'CP-000003',
      status: 'WAITING_FOR_DISPATCH',
      ...data
    }));
    const resInv = makeRes();
    const nextInv = jest.fn();
    await controller.syncFromSalesOrderAdmin({
      params: { id: 'ord-inv-pre' },
      body: { erpOrderId: 'inv-1', orderMode: 'INVOICE', items: [{ productId: 'p1', quantity: 2, unitPrice: 20, gstRate: 18 }] }
    }, resInv, nextInv);
    expect(nextInv).not.toHaveBeenCalled();
    expect(resInv.body.status).toBe('WAITING_FOR_DISPATCH');
    expect(resInv.body.erpInvoiceId).toBe('inv-1');
    expect(resInv.body.invoicedAt).toBeDefined();
    expect(resInv.body.deliveredAt).toBeUndefined();
  });

  test('updatePortalOrderStatusAdmin updates OUT_FOR_DELIVERY with lot/transport and DELIVERED syncs ERP', async () => {
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-1',
      orderNumber: 'CP-000001',
      status: 'WAITING_FOR_DISPATCH',
      erpSalesOrderId: 'erp-so-1'
    });
    mockDb.customerPortalOrder.update.mockImplementation(async ({ data }) => ({
      id: 'ord-1',
      orderNumber: 'CP-000001',
      ...data
    }));

    const res = makeRes();
    await controller.updatePortalOrderStatusAdmin({
      params: { id: 'ord-1' },
      body: {
        status: 'OUT_FOR_DELIVERY',
        transporterName: 'KPN Travels',
        vehicleNo: 'TN-09-CD-4321',
        lrNo: 'LR-112233',
        ewayBillNo: '123456789012',
        allocatedLotNo: 'LOT-2026-A1'
      }
    }, res, jest.fn());
    expect(res.body.status).toBe('OUT_FOR_DELIVERY');
    expect(res.body.allocatedLotNo).toBe('LOT-2026-A1');
    expect(res.body.outForDeliveryAt).toBeTruthy();

    const res2 = makeRes();
    await controller.updatePortalOrderStatusAdmin({
      params: { id: 'ord-1' },
      body: { status: 'DELIVERED' }
    }, res2, jest.fn());
    expect(res2.body.status).toBe('DELIVERED');
    expect(res2.body.deliveredAt).toBeTruthy();
    expect(mockDb.customerOrder.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'erp-so-1' },
      data: expect.objectContaining({ status: 'Delivered' })
    }));
  });

  test('initiatePortalPayment allows ORDER_PLACED when Cashfree configured, blocks CANCELLED and already PAID (409)', async () => {
    const cfMock = require('../../src/modules/customer-portal/cashfree.service');
    cfMock.isCashfreeConfigured.mockReturnValueOnce(false);
    const resUnconf = makeRes();
    await controller.initiatePortalPayment({ params: { id: 'ord-0' }, customerPortal: { customerId: 'c1' }, headers: {} }, resUnconf, jest.fn());
    expect(resUnconf.statusCode).toBe(503);
    expect(resUnconf.body.code).toBe('CASHFREE_NOT_CONFIGURED');

    mockDb.customerPortalOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-cancelled',
      status: 'CANCELLED',
      grandTotal: 100,
      paidAmount: 0
    });
    const resCancelled = makeRes();
    await controller.initiatePortalPayment({ params: { id: 'ord-cancelled' }, customerPortal: { customerId: 'c1' }, headers: {} }, resCancelled, jest.fn());
    expect(resCancelled.statusCode).toBe(400);

    mockDb.customerPortalOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-paid',
      status: 'ORDER_PLACED',
      paymentStatus: 'PAID',
      paymentLocked: true,
      grandTotal: 1200,
      paidAmount: 1200
    });
    const resPaid = makeRes();
    await controller.initiatePortalPayment({ params: { id: 'ord-paid' }, customerPortal: { customerId: 'c1' }, headers: {} }, resPaid, jest.fn());
    expect(resPaid.statusCode).toBe(409);
    expect(resPaid.body.code).toBe('PAYMENT_LOCKED_PAID');

    mockDb.customerPortalOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-2',
      orderNumber: 'CP-000002',
      customerId: 'c1',
      status: 'ORDER_PLACED',
      grandTotal: 1200,
      paidAmount: 0,
      paymentStatus: 'UNPAID',
      customer: { name: 'Royal Foods', email: 'a@b.com', phone: '9999999999' }
    });
    mockDb.customerPortalOrder.update.mockResolvedValue({});
    const resOk = makeRes();
    await controller.initiatePortalPayment({ params: { id: 'ord-2' }, customerPortal: { customerId: 'c1' }, headers: {} }, resOk, jest.fn());
    expect(resOk.statusCode).toBe(200);
    expect(resOk.body.cashfreeOrderId).toBe('CF_TEST_1');
  });

  test('wishlist handlers isolate strictly by portalAccountId', async () => {
    mockDb.finishedProduct.findFirst = jest.fn().mockResolvedValue({ id: 'p1' });
    mockDb.customerPortalWishlist.findUnique.mockResolvedValueOnce(null);
    mockDb.customerPortalWishlist.create.mockResolvedValue({ id: 'w1' });
    mockDb.customerPortalWishlist.count.mockResolvedValue(1);

    const resAdd = makeRes();
    await controller.toggleWishlistItem({
      params: { productId: 'p1' },
      customerPortal: { portalAccountId: 'acct-user-A', customerId: 'cust-1' }
    }, resAdd, jest.fn());
    expect(resAdd.body).toEqual({ wishlisted: true, productId: 'p1', count: 1 });
    expect(mockDb.customerPortalWishlist.create).toHaveBeenCalledWith({
      data: { portalAccountId: 'acct-user-A', customerId: 'cust-1', productId: 'p1' }
    });

    mockDb.customerPortalWishlist.findMany.mockResolvedValue([]);
    const resOther = makeRes();
    await controller.getMyWishlist({
      customerPortal: { portalAccountId: 'acct-user-B', customerId: 'cust-2' }
    }, resOther, jest.fn());
    expect(mockDb.customerPortalWishlist.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { portalAccountId: 'acct-user-B' } })
    );
    expect(resOther.body.count).toBe(0);
  });

  test('createPortalOrder enforces minOrderQty (including NaN, 0, multi-item & duplicate splits) and sanitizes confidential stock counts', async () => {
    mockDb.finishedProduct.findMany.mockResolvedValue([
      { id: 'p1', code: 'K101', productName: 'Desi Malai', salePrice: 20, cgst: 2.5, sgst: 2.5, currentStock: 854, minOrderQty: 24, unit: { abbreviation: 'pcs' } },
      { id: 'p2', code: 'K103', productName: 'Kesar Malai', salePrice: 22, cgst: 2.5, sgst: 2.5, currentStock: 120, minOrderQty: 12, unit: { abbreviation: 'pcs' } }
    ]);

    const resLow = makeRes();
    await controller.createPortalOrder({
      customerPortal: { customerId: 'c1', portalAccountId: 'a1', customer: { address: 'Chennai' } },
      body: { items: [{ productId: 'p1', quantity: 10 }] }
    }, resLow, jest.fn());
    expect(resLow.statusCode).toBe(400);
    expect(resLow.body.code).toBe('MOQ_NOT_MET');
    expect(resLow.body.error).toContain('minimum order quantity of 24 pcs');
    expect(resLow.body.violations).toHaveLength(1);

    const resNaN = makeRes();
    await controller.createPortalOrder({
      customerPortal: { customerId: 'c1', portalAccountId: 'a1', customer: { address: 'Chennai' } },
      body: { items: [{ productId: 'p1', quantity: 'abc' }] }
    }, resNaN, jest.fn());
    expect(resNaN.statusCode).toBe(400);
    expect(resNaN.body.code).toBe('MOQ_NOT_MET');

    const resZero = makeRes();
    await controller.createPortalOrder({
      customerPortal: { customerId: 'c1', portalAccountId: 'a1', customer: { address: 'Chennai' } },
      body: { items: [{ productId: 'p1', quantity: 0 }] }
    }, resZero, jest.fn());
    expect(resZero.statusCode).toBe(400);
    expect(resZero.body.code).toBe('MOQ_NOT_MET');

    const resMultiLow = makeRes();
    await controller.createPortalOrder({
      customerPortal: { customerId: 'c1', portalAccountId: 'a1', customer: { address: 'Chennai' } },
      body: {
        items: [
          { productId: 'p1', quantity: 10 },
          { productId: 'p1', quantity: 10 }, // combined 20 < 24
          { productId: 'p2', quantity: 6 }   // 6 < 12
        ]
      }
    }, resMultiLow, jest.fn());
    expect(resMultiLow.statusCode).toBe(400);
    expect(resMultiLow.body.code).toBe('MOQ_NOT_MET');
    expect(resMultiLow.body.violations).toHaveLength(2);

    mockDb.customerPortalOrder.create.mockImplementation(async ({ data }) => ({
      id: 'ord-moq',
      ...data,
      customer: { name: 'Royal Foods' },
      items: data.items.create
    }));
    const resSplitOk = makeRes();
    await controller.createPortalOrder({
      customerPortal: { customerId: 'c1', portalAccountId: 'a1', customer: { address: 'Chennai' } },
      body: {
        items: [
          { productId: 'p1', quantity: 12 },
          { productId: 'p1', quantity: 12 } // combined 24 >= 24
        ]
      }
    }, resSplitOk, jest.fn());
    expect(resSplitOk.statusCode).toBe(201);
    expect(resSplitOk.body.stockCheckMeta.items[0]).toEqual({ productId: 'p1', inStock: true });
    expect(resSplitOk.body.stockCheckMeta.items[0].availableQty).toBeUndefined();
    expect(resSplitOk.body.stockCheckMeta.items[0].shortfall).toBeUndefined();
  });

  test('listMyPortalOrders merges portal orders with ERP sales orders/invoices, deduplicates converted parents, and builds QT->SO->INV history', async () => {
    mockDb.customerPortalOrder.findMany.mockResolvedValue([
      {
        id: 'cp-1',
        orderNumber: 'CP-000001',
        orderType: 'ORDER',
        status: 'REQUESTED',
        paymentStatus: 'UNPAID',
        erpSalesOrderId: null,
        erpInvoiceId: null,
        erpQuotationId: null,
        grandTotal: 389,
        createdAt: new Date('2026-12-28T10:00:00Z'),
        items: []
      }
    ]);
    mockDb.customerOrder.findMany.mockResolvedValue([
      {
        id: 'so-open',
        referenceNo: 'SO0008262712',
        docNo: 'SO0008262712',
        type: 'Sales Order',
        status: 'Shortage (Production Required)',
        paymentStatus: 'PENDING',
        sourceOrderId: null,
        totalSubtotal: 10360,
        cgst: 317.28,
        sgst: 317.27,
        igst: 0,
        packingCharges: 647.5,
        freight: 0,
        loadingCharges: 0,
        insurance: 0,
        otherCharges: 0,
        roundOff: -0.05,
        grandTotal: 11642,
        amountPaid: 0,
        deliveryDate: new Date('2026-12-29T12:00:00Z'),
        shippingMethod: 'Road Transport',
        createdAt: new Date('2026-12-28T09:00:00Z'),
        updatedAt: new Date('2026-12-28T09:00:00Z'),
        items: [{ id: 'i1', productId: 'p1', productName: 'Tender Coconut', quantity: 4, unitPrice: 950, subtotal: 3800, gstRate: 5, uomName: 'Ltr' }],
        deliveries: []
      },
      {
        id: 'qt-old',
        referenceNo: 'QT0002262710',
        docNo: 'QT0002262710',
        type: 'Quotation',
        status: 'Converted',
        paymentStatus: 'PENDING',
        sourceOrderId: null,
        grandTotal: 27743,
        createdAt: new Date('2026-10-21T08:00:00Z'),
        items: [],
        deliveries: []
      },
      {
        id: 'so-old',
        referenceNo: 'SO0002262711',
        docNo: 'SO0002262711',
        type: 'Sales Order',
        status: 'Invoiced',
        paymentStatus: 'PENDING',
        sourceOrderId: 'qt-old',
        grandTotal: 27743,
        createdAt: new Date('2026-10-22T08:00:00Z'),
        items: [],
        deliveries: []
      },
      {
        id: 'inv-old',
        referenceNo: 'INV0005262712',
        docNo: 'INV0005262712',
        type: 'Invoice',
        status: 'Delivered',
        paymentStatus: 'PAID',
        sourceOrderId: 'so-old',
        totalSubtotal: 24750,
        cgst: 752.67,
        sgst: 752.67,
        igst: 0,
        packingCharges: 0,
        freight: 1488,
        loadingCharges: 0,
        insurance: 0,
        otherCharges: 0,
        roundOff: -0.34,
        grandTotal: 27743,
        amountPaid: 27743,
        deliveryDate: new Date('2026-10-24T12:00:00Z'),
        shippingMethod: 'Road Transport',
        createdAt: new Date('2026-10-24T12:00:00Z'),
        updatedAt: new Date('2026-10-24T12:00:00Z'),
        items: [],
        deliveries: [{ deliveryDate: new Date('2026-10-24T12:00:00Z'), status: 'Delivered', note: 'Delivered OK' }]
      }
    ]);

    const res = makeRes();
    await controller.listMyPortalOrders({ customerPortal: { customerId: 'c-gk', customer: { name: 'GK ASSOCIATES' } } }, res, jest.fn());
    expect(res.statusCode).toBe(200);
    // Internal SO/INV/QT numbers are NEVER exposed to customers; legacy ERP orders receive CP<CC><FY4><MM><SEQ4> tracking IDs
    expect(res.body).toHaveLength(3);
    expect(res.body[0].orderNumber).toBe('CP-000001');
    expect(res.body[1].orderNumber).toBe('CPGK2627120001');
    expect(res.body[2].orderNumber).toBe('CPGK2627100001');
    expect(res.body[1].orderNumber).not.toMatch(/SO|INV|QT/);
    expect(res.body[2].orderNumber).not.toMatch(/SO|INV|QT/);
    expect(res.body[1].status).toBe('ON_PRODUCTION');
    expect(res.body[1].source).toBe('ERP');
    expect(res.body[1].expectedDeliveryDate).toEqual(new Date('2026-12-29T12:00:00Z'));
    expect(res.body[1].deliveryMode).toBe('Road Transport');
    expect(res.body[1].documentHistory).toEqual([]);
    expect(res.body[1].billingBreakdown).toMatchObject({
      productAmount: 10360,
      packingCharges: 647.5,
      packingAndProductAmount: 11007.5,
      packingGstAmount: 116.55,
      totalGstTax: 634.55,
      roundOff: -0.05,
      grandTotal: 11642
    });
    expect(res.body[2].status).toBe('INVOICED');
    expect(res.body[2].paymentStatus).toBe('PAID');
    expect(res.body[2].documentHistory).toEqual([]);
    expect(res.body[2].statusHistory.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(res.body)).not.toContain('SO0008262712');
    expect(JSON.stringify(res.body)).not.toContain('INV0005262712');
    expect(JSON.stringify(res.body)).not.toContain('QT0002262710');
  });

  test('CP<CC><FY4><MM> order numbering and 6% packing/delivery + 18% GST calculation match Indian FY', () => {
    expect(controller.getCustomerCodePrefix('GURUKSHETA')).toBe('GU');
    expect(controller.getCustomerCodePrefix('GK ASSOCIATES')).toBe('GK');
    expect(controller.buildPortalOrderPrefix('GURUKSHETA', new Date('2026-12-29T10:00:00Z'))).toBe('CPGU262712');
    expect(controller.buildPortalOrderPrefix('GURUKSHETA', new Date('2027-01-15T10:00:00Z'))).toBe('CPGU262701');
    expect(controller.buildPortalOrderPrefix('GURUKSHETA', new Date('2027-04-02T10:00:00Z'))).toBe('CPGU272804');

    const fin = controller.computePortalFinancials({
      items: [{ productId: 'p1', quantity: 1, unitPrice: 10360, gstRate: 5 }],
      packingCharges: Number((10360 * 0.06).toFixed(2)),
      packingGstRate: 18,
      deliveryCharges: 0,
      isInterState: true
    });
    expect(fin.subtotal).toBe(10360);
    expect(fin.packingCharges).toBe(621.6);
    expect(fin.packingAndProductAmount).toBe(10981.6);
    expect(fin.productGstBreakdown).toEqual([{ rate: 5, amount: 518 }]);
    expect(fin.packingGstAmount).toBe(111.89);
    expect(fin.gstAmount).toBe(629.89);
    expect(fin.roundOff).toBe(-0.49);
    expect(fin.grandTotal).toBe(11611);
  });
});
