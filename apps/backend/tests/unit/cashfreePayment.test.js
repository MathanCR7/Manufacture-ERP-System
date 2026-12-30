const crypto = require('crypto');

const mockEnv = {
  CASHFREE_ENV: 'SANDBOX',
  CASHFREE_APP_ID: 'TEST_APP_ID',
  CASHFREE_SECRET_KEY: 'TEST_SECRET_KEY_123456',
  CASHFREE_API_VERSION: '2023-08-01',
  CASHFREE_WEBHOOK_SECRET: 'TEST_WEBHOOK_SECRET',
  FRONTEND_URL: 'https://erp.leonex.net',
  PUBLIC_API_URL: 'https://erp.leonex.net'
};

const mockDb = {
  customerPortalOrder: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn()
  },
  customerPortalPayment: {
    create: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  },
  customerPortalPaymentEvent: {
    create: jest.fn(),
    findMany: jest.fn()
  },
  customerOrder: {
    updateMany: jest.fn(),
    update: jest.fn()
  },
  finishedProduct: { findMany: jest.fn() },
  $queryRawUnsafe: jest.fn().mockResolvedValue([]),
  $executeRawUnsafe: jest.fn().mockResolvedValue(0),
  $transaction: jest.fn(async (cb) => cb(mockDb))
};

jest.mock('../../src/config/env', () => mockEnv);
jest.mock('../../src/database/prisma', () => mockDb);
jest.mock('../../src/database/migrations/ensure_customer_portal_schema', () => ({
  ensureCustomerPortalSchema: jest.fn().mockResolvedValue({ applied: 0, errors: [] })
}));
jest.mock('../../src/database/migrations/ensure_cashfree_payment_schema', () => ({
  ensureCashfreePaymentSchema: jest.fn().mockResolvedValue(true)
}));
jest.mock('../../src/utils/auditAndNotify', () => ({
  emitModuleEvent: jest.fn().mockResolvedValue(true)
}));

const axios = require('axios');
jest.mock('axios');

const cashfreeService = require('../../src/modules/customer-portal/cashfree.service');
const {
  isPaidPaymentStatus,
  assertPaymentStatusNotDowngraded
} = require('../../src/modules/customer-portal/paymentLock.helper');
const controller = require('../../src/modules/customer-portal/customerPortal.controller');

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; }
  };
  return res;
};

describe('Cashfree Payment Gateway, PDF Pricing Rules & Immutable PAID Lock', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv.CASHFREE_APP_ID = 'TEST_APP_ID';
    mockEnv.CASHFREE_SECRET_KEY = 'TEST_SECRET_KEY_123456';
    mockEnv.CASHFREE_WEBHOOK_SECRET = 'TEST_WEBHOOK_SECRET';
    mockDb.$transaction.mockImplementation(async (cb) => cb(mockDb));
    mockDb.customerPortalPaymentEvent.create.mockResolvedValue({ id: 'evt-1' });
    mockDb.customerPortalPayment.update.mockResolvedValue({ id: 'pay-1' });
    mockDb.customerOrder.updateMany.mockResolvedValue({ count: 1 });
  });

  test('exact PDF example order math equals ₹6,835.00 with zero convenience fee', () => {
    const result = controller.computePortalFinancials({
      items: [
        { productId: 'p1', productName: 'Desi Malai', quantity: 12, unitPrice: 20, gstRate: 5 },
        { productId: 'p2', productName: 'Kesar Malai', quantity: 14, unitPrice: 22, gstRate: 5 },
        { productId: 'p3', productName: 'Vanilla', quantity: 15, unitPrice: 370, gstRate: 5 }
      ],
      packingCharges: 365.88,
      packingGstRate: 18,
      isInterState: true
    });
    expect(result.subtotal).toBe(6098.0);
    expect(result.packingCharges).toBe(365.88);
    expect(result.itemGstTotal).toBe(304.9);
    expect(result.packingGstAmount).toBe(65.86);
    expect(result.totalGst || result.gstAmount).toBe(370.76);
    expect(result.roundOff).toBe(0.36);
    expect(result.grandTotal).toBe(6835.0);
  });

  test('unconfigured Cashfree throws 503 CASHFREE_NOT_CONFIGURED and never fakes paid=true', async () => {
    mockEnv.CASHFREE_APP_ID = '';
    mockEnv.CASHFREE_SECRET_KEY = '';
    expect(cashfreeService.isCashfreeConfigured()).toBe(false);
    await expect(cashfreeService.createCashfreeOrder({ orderId: 'CF_1', amount: 100 }))
      .rejects.toMatchObject({ statusCode: 503, code: 'CASHFREE_NOT_CONFIGURED' });
    await expect(cashfreeService.verifyCashfreeOrder('CF_1', 100))
      .rejects.toMatchObject({ statusCode: 503, code: 'CASHFREE_NOT_CONFIGURED' });
  });

  test('HMAC-SHA256 webhook signature verification accepts valid and rejects tampered payloads', () => {
    const ts = '1767090000';
    const rawBody = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'CF_TEST' } } });
    const goodSig = crypto.createHmac('sha256', mockEnv.CASHFREE_WEBHOOK_SECRET).update(ts + rawBody).digest('base64');

    expect(cashfreeService.verifyWebhookSignature({ rawBody, signature: goodSig, timestamp: ts }).valid).toBe(true);
    expect(cashfreeService.verifyWebhookSignature({ rawBody: rawBody + ' ', signature: goodSig, timestamp: ts }).valid).toBe(false);
    expect(cashfreeService.verifyWebhookSignature({ rawBody, signature: 'bad', timestamp: ts }).valid).toBe(false);
  });

  test('sanitizeGatewayPayload strips secret/card/cvv keys and summarizePaymentMethod masks UPI', () => {
    const cleaned = cashfreeService.sanitizeGatewayPayload({
      cf_payment_id: '123',
      card_number: '4111111111111111',
      cvv: '999',
      nested: { client_secret: 'abc', ok: true }
    });
    expect(cleaned.card_number).toBeUndefined();
    expect(cleaned.cvv).toBeUndefined();
    expect(cleaned.nested.client_secret).toBeUndefined();
    expect(cleaned.nested.ok).toBe(true);

    const summary = cashfreeService.summarizePaymentMethod({
      payment_group: 'upi',
      payment_method: { upi: { upi_id: 'customername@okicici' } }
    });
    expect(summary.methodCode).toBe('CASHFREE_UPI');
    expect(summary.summary).toBe('UPI (cu***@okicici)');
  });

  test('verifyPortalPayment blocks amount mismatch (409) and never marks PAID', async () => {
    mockDb.customerPortalOrder.findFirst.mockResolvedValue({
      id: 'ord-1',
      orderNumber: 'CPGK2627120001',
      customerId: 'c1',
      grandTotal: 6835,
      paidAmount: 0,
      paymentStatus: 'PENDING',
      paymentLocked: false,
      cashfreeOrderId: 'CF_ORD_1'
    });
    mockDb.customerPortalPayment.findFirst.mockResolvedValue({ id: 'pay-1', cashfreeOrderId: 'CF_ORD_1' });
    axios.get
      .mockResolvedValueOnce({ data: { order_status: 'PAID', order_amount: 6800, cf_order_id: 99 } })
      .mockResolvedValueOnce({ data: [{ payment_status: 'SUCCESS', payment_amount: 6800, cf_payment_id: 77 }] });

    const res = makeRes();
    await controller.verifyPortalPayment({
      params: { id: 'ord-1' },
      customerPortal: { customerId: 'c1', portalAccountId: 'pa-1' },
      body: { cashfreeOrderId: 'CF_ORD_1' },
      headers: {}
    }, res, jest.fn());

    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('AMOUNT_MISMATCH');
    expect(mockDb.customerPortalOrder.update).not.toHaveBeenCalled();
    expect(mockDb.customerPortalPaymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'AMOUNT_MISMATCH_BLOCKED' }) })
    );
  });

  test('handleCashfreeWebhook rejects invalid sig (401) and marks exact-match valid sig PAID + locked + syncs ERP', async () => {
    mockDb.customerPortalPayment.findUnique.mockResolvedValue({
      id: 'pay-1',
      portalOrderId: 'ord-1',
      cashfreeOrderId: 'CF_ORD_1'
    });
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-1',
      orderNumber: 'CPGK2627120001',
      customerId: 'c1',
      erpSalesOrderId: 'erp-so-1',
      erpInvoiceId: 'erp-inv-1',
      grandTotal: 6835,
      paidAmount: 0,
      paymentStatus: 'PENDING',
      paymentLocked: false,
      cashfreeOrderId: 'CF_ORD_1'
    });

    const badRes = makeRes();
    await controller.handleCashfreeWebhook({
      headers: { 'x-webhook-signature': 'invalid', 'x-webhook-timestamp': '1767090000' },
      rawBody: '{"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"CF_ORD_1"}}}',
      body: { type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'CF_ORD_1' } } }
    }, badRes);
    expect(badRes.statusCode).toBe(401);

    // Now valid webhook with exact ₹6,835.00
    const ts = '1767090000';
    const bodyObj = {
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: { order_id: 'CF_ORD_1', order_amount: 6835, cf_order_id: 99 },
        payment: { payment_status: 'SUCCESS', payment_amount: 6835, cf_payment_id: 777, bank_reference: 'UTR123', payment_group: 'upi', payment_method: { upi: { upi_id: 'buyer@okaxis' } } }
      }
    };
    const rawBody = JSON.stringify(bodyObj);
    const sig = crypto.createHmac('sha256', mockEnv.CASHFREE_WEBHOOK_SECRET).update(ts + rawBody).digest('base64');

    axios.get
      .mockResolvedValueOnce({ data: { order_status: 'PAID', order_amount: 6835, cf_order_id: 99 } })
      .mockResolvedValueOnce({ data: [bodyObj.data.payment] });
    mockDb.customerPortalOrder.update.mockResolvedValue({ id: 'ord-1', paymentStatus: 'PAID', paymentLocked: true });

    const okRes = makeRes();
    await controller.handleCashfreeWebhook({
      headers: { 'x-webhook-signature': sig, 'x-webhook-timestamp': ts },
      rawBody,
      body: bodyObj
    }, okRes);

    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.markedPaid).toBe(true);
    expect(mockDb.customerPortalOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentStatus: 'PAID', paymentLocked: true, paidAmount: 6835 }) })
    );
    expect(mockDb.customerOrder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['erp-so-1', 'erp-inv-1'] } },
        data: expect.objectContaining({ paymentStatus: 'PAID', amountPaid: 6835, paymentTerms: 'PAID' })
      })
    );
  });

  test('permanent PAID lock blocks reverting PAID -> UNPAID/PARTIAL and logs BLOCKED_PAID_TO_UNPAID', async () => {
    expect(isPaidPaymentStatus('PAID')).toBe(true);
    expect(isPaidPaymentStatus('SUCCESS')).toBe(true);
    expect(assertPaymentStatusNotDowngraded({ currentStatus: 'PAID', nextStatus: 'UNPAID' }).allowed).toBe(false);
    expect(assertPaymentStatusNotDowngraded({ currentStatus: 'PAID', nextStatus: 'PARTIAL' }).allowed).toBe(false);
    expect(assertPaymentStatusNotDowngraded({ currentStatus: 'PAID', nextStatus: 'PAID', currentPaidAmount: 500, nextPaidAmount: 200 }).allowed).toBe(false);
    expect(assertPaymentStatusNotDowngraded({ currentStatus: 'UNPAID', nextStatus: 'PAID' }).allowed).toBe(true);

    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-paid',
      orderNumber: 'CPGK2627120009',
      paymentStatus: 'PAID',
      paymentLocked: true,
      grandTotal: 1000,
      paidAmount: 1000
    });

    const res = makeRes();
    await controller.updateManualPaymentAdmin({
      params: { id: 'ord-paid' },
      user: { id: 'adm-1', name: 'Admin' },
      body: { paymentStatus: 'UNPAID', paidAmount: 0 },
      headers: {}
    }, res, jest.fn());

    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('PAYMENT_LOCKED_PAID');
    expect(mockDb.customerPortalPaymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ eventType: 'BLOCKED_PAID_TO_UNPAID' }) })
    );
  });

  test('Bank Transfer manual PAID requires UTR / bank reference number', async () => {
    mockDb.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'ord-bank',
      orderNumber: 'CPGK2627120010',
      paymentStatus: 'UNPAID',
      paymentLocked: false,
      grandTotal: 1500,
      paidAmount: 0,
      paymentReference: null
    });

    const res = makeRes();
    await controller.updateManualPaymentAdmin({
      params: { id: 'ord-bank' },
      user: { id: 'adm-1', name: 'Admin' },
      body: { paymentStatus: 'PAID', paymentChannel: 'BANK_TRANSFER', paymentReference: '' },
      headers: {}
    }, res, jest.fn());

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/UTR/i);
  });
});
