const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

const mockTx = {
  $queryRaw: jest.fn(),
  customerOrder: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  },
  customerOrderItem: {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: 'coi-1' }),
    aggregate: jest.fn(),
    findFirst: jest.fn()
  },
  customerOrderDelivery: {
    deleteMany: jest.fn(),
    createMany: jest.fn(),
    create: jest.fn()
  },
  customer: {
    findUnique: jest.fn(),
    findFirst: jest.fn()
  },
  companyDetails: {
    findFirst: jest.fn()
  },
  finishedProduct: {
    findUnique: jest.fn()
  },
  rawMaterial: {
    findUnique: jest.fn()
  },
  productStockMovement: {
    deleteMany: jest.fn(),
    create: jest.fn()
  },
  auditLog: {
    create: jest.fn()
  }
};

jest.mock('../../src/database/prisma', () => ({
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn(),
  $transaction: jest.fn(async (fn) => fn(mockTx)),
  customerOrder: mockTx.customerOrder,
  customerOrderItem: mockTx.customerOrderItem,
  customerOrderDelivery: mockTx.customerOrderDelivery,
  customer: mockTx.customer,
  companyDetails: mockTx.companyDetails,
  finishedProduct: mockTx.finishedProduct,
  rawMaterial: mockTx.rawMaterial,
  productStockMovement: mockTx.productStockMovement
}));

jest.mock('../../src/database/migrations/ensure_customer_portal_schema', () => ({
  ensureCustomerOrderSourceColumn: jest.fn().mockResolvedValue(true)
}));

jest.mock('../../src/utils/auditAndNotify', () => ({
  emitActivityNotification: jest.fn().mockResolvedValue(undefined),
  emitModuleEvent: jest.fn().mockResolvedValue(undefined)
}));

jest.mock('../../src/modules/notifications/notifications.service', () => ({
  checkProductStockAlerts: jest.fn().mockResolvedValue(undefined),
  createNotification: jest.fn().mockResolvedValue(undefined)
}));

jest.mock('../../src/services/documentSeries.service', () => ({
  getNextNumber: jest.fn().mockResolvedValue({ docNo: 'SO0003262712', prefix: 'SO' }),
  syncDocumentNumber: jest.fn().mockResolvedValue(undefined)
}));

jest.mock('../../src/services/stockReservation.service', () => ({
  getProductStockSummary: jest.fn().mockResolvedValue({ onHand: 50, totalReserved: 0, freeStock: 50, isStockItem: true }),
  getAvailableForInvoice: jest.fn().mockResolvedValue({ available: 50, freeStock: 50, reservedForLine: 0, isStockItem: true }),
  checkAndUpdateOrderStatus: jest.fn().mockResolvedValue(undefined)
}));

jest.mock('../../src/utils/communication', () => ({
  sendSalesInvoiceDual: jest.fn().mockResolvedValue(undefined),
  resendDocument: jest.fn().mockResolvedValue({ success: true }),
  generateInvoicePDFBuffer: jest.fn()
}));

const prisma = require('../../src/database/prisma');
const ordersRouter = require('../../src/modules/production/orders.routes');
const stockReservationService = require('../../src/services/stockReservation.service');

const app = express();
app.use(express.json());
app.use('/api/orders', ordersRouter);
app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

function makeToken() {
  return jwt.sign(
    { id: 'user-1', role: 'MAIN_MASTER', name: 'Admin' },
    process.env.JWT_SECRET || 'manufacturing-erp-super-secret-jwt-key-dev'
  );
}

describe('Order Dates Editing, Stock Recalculation & Quotation Tracking Conversion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (fn) => fn(mockTx));
    stockReservationService.getProductStockSummary.mockResolvedValue({
      onHand: 50,
      totalReserved: 0,
      freeStock: 50,
      isStockItem: true
    });
  });

  test('PUT /api/orders/:id updates Posting Date, Delivery Date, Document Date and returns fresh updated record', async () => {
    const orderId = '9e0ad761-14b0-48dd-b922-cd0800f64377';
    const existingOrder = {
      id: orderId,
      referenceNo: 'CO-000010',
      docNo: 'SO0002262710',
      type: 'Sales Order',
      status: 'Shortage (Production Required)',
      orderMode: 'STANDARD',
      customerId: 'cust-1',
      deliveryDate: new Date('2026-10-12T12:00:00.000Z'),
      createdAt: new Date('2026-10-09T14:21:00.000Z'),
      deliveryAddress: 'Salem',
      billToAddress: 'Salem',
      shippingMethod: 'Road Transport',
      customerRefNo: 'SO0002262710',
      salesEmployee: '-No Sales Employee-',
      paymentTerms: 'Not Paid',
      paymentStatus: 'PENDING',
      amountPaid: 0,
      attachmentUrl: null,
      internalNote: '',
      quotationNote: null,
      childOrders: []
    };

    const refreshedOrder = {
      ...existingOrder,
      deliveryDate: new Date('2026-12-05T12:00:00.000Z'),
      createdAt: new Date('2026-12-05T12:00:00.000Z'),
      status: 'Ready to Invoice',
      grandTotal: 4631,
      internalNote: '[[ANCILLARY_TAX_CODES:{"freightTaxCode":"EXEMPT","loadingTaxCode":"EXEMPT","packingTaxCode":"EXEMPT","otherTaxCode":"EXEMPT"}]]\n[[DOCUMENT_DATES:{"postingDate":"2026-12-05","documentDate":"2026-12-06"}]]',
      customer: { id: 'cust-1', name: 'SRIDHAR' },
      items: [],
      deliveries: [],
      creator: { id: 'user-1', name: 'Admin', email: 'a@b.com', role: 'MAIN_MASTER' }
    };

    // First findUnique (checkOrderImmutability) -> inside tx existing -> inside tx refreshed
    mockTx.customerOrder.findUnique
      .mockResolvedValueOnce(existingOrder)
      .mockResolvedValueOnce(existingOrder)
      .mockResolvedValueOnce(refreshedOrder);

    mockTx.finishedProduct.findUnique.mockResolvedValue({
      id: 'prod-1',
      name: 'Kulfi Almond',
      totalCost: 100,
      hsnCode: '21050000',
      gstRate: 5,
      isStockItem: true,
      unit: { abbreviation: 'pcs', name: 'pcs' }
    });
    mockTx.customerOrder.update.mockResolvedValue(refreshedOrder);
    mockTx.customerOrderItem.deleteMany.mockResolvedValue({ count: 1 });
    mockTx.customerOrderItem.createMany.mockResolvedValue({ count: 1 });
    mockTx.customerOrderDelivery.deleteMany.mockResolvedValue({ count: 1 });
    mockTx.productStockMovement.deleteMany.mockResolvedValue({ count: 0 });

    const res = await request(app)
      .put(`/api/orders/${orderId}`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({
        type: 'Sales Order',
        customerId: 'cust-1',
        postingDate: '05-12-2026',
        deliveryDate: '2026-12-05',
        documentDate: '06-12-2026',
        status: 'Ready to Invoice',
        collectTax: true,
        totalSubtotal: 4410.5,
        cgst: 110.25,
        sgst: 110.25,
        igst: 0,
        roundOff: 0,
        grandTotal: 4631,
        items: [
          {
            productId: 'prod-1',
            itemType: 'PRODUCT',
            quantity: 10,
            unitPrice: 441.05,
            discount: 0,
            gstRate: 5
          }
        ]
      });

    expect(res.status).toBe(200);
    expect(res.body.postingDate).toBe('2026-12-05');
    expect(res.body.documentDate).toBe('2026-12-06');
    expect(res.body.status).toBe('Ready to Invoice');

    // Verify customerOrder.update received normalized dates & [[DOCUMENT_DATES:...]]
    const updateCall = mockTx.customerOrder.update.mock.calls[0][0];
    expect(updateCall.data.deliveryDate.toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(updateCall.data.createdAt.toISOString()).toBe('2026-12-05T12:00:00.000Z');
    expect(updateCall.data.internalNote).toContain('"postingDate":"2026-12-05"');
    expect(updateCall.data.internalNote).toContain('"documentDate":"2026-12-06"');

    // Verify reservedQty / shortfallQty were recalculated (not zeroed)
    const createItemsCall = mockTx.customerOrderItem.createMany.mock.calls[0][0];
    expect(createItemsCall.data[0].reservedQty).toBe(10);
    expect(createItemsCall.data[0].shortfallQty).toBe(0);
  });

  test('Unconverted Quotation can update values & dates, but converted Quotation is locked (403) while Sales Order edits freely', async () => {
    const quoteId = 'qt-100';
    const unconvertedQuote = {
      id: quoteId,
      referenceNo: 'CO-000020',
      docNo: 'QT0001262712',
      type: 'Quotation',
      status: 'Quotation',
      orderMode: 'QUOTATION',
      customerId: 'cust-1',
      deliveryDate: new Date('2026-12-04T12:00:00.000Z'),
      createdAt: new Date('2026-12-04T12:00:00.000Z'),
      internalNote: '',
      childOrders: []
    };

    const updatedQuote = {
      ...unconvertedQuote,
      deliveryDate: new Date('2026-12-08T12:00:00.000Z'),
      createdAt: new Date('2026-12-05T12:00:00.000Z'),
      grandTotal: 5250,
      internalNote: '[[DOCUMENT_DATES:{"postingDate":"2026-12-05","documentDate":"2026-12-05"}]]',
      customer: { id: 'cust-1', name: 'SRIDHAR' },
      items: [],
      deliveries: [],
      creator: { id: 'user-1', name: 'Admin', email: 'a@b.com', role: 'MAIN_MASTER' }
    };

    mockTx.customerOrder.findUnique
      .mockResolvedValueOnce(unconvertedQuote)
      .mockResolvedValueOnce(unconvertedQuote)
      .mockResolvedValueOnce(updatedQuote);
    mockTx.finishedProduct.findUnique.mockResolvedValue({
      id: 'prod-1',
      name: 'Kulfi Almond',
      totalCost: 100,
      gstRate: 5,
      isStockItem: true,
      unit: { abbreviation: 'pcs' }
    });
    mockTx.customerOrder.update.mockResolvedValue(updatedQuote);
    mockTx.customerOrderItem.deleteMany.mockResolvedValue({ count: 1 });
    mockTx.customerOrderItem.createMany.mockResolvedValue({ count: 1 });
    mockTx.customerOrderDelivery.deleteMany.mockResolvedValue({ count: 0 });
    mockTx.productStockMovement.deleteMany.mockResolvedValue({ count: 0 });

    // 1. Unconverted quotation update succeeds
    const quoteRes = await request(app)
      .put(`/api/orders/${quoteId}`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({
        type: 'Quotation',
        customerId: 'cust-1',
        postingDate: '2026-12-05',
        deliveryDate: '2026-12-08',
        documentDate: '2026-12-05',
        grandTotal: 5250,
        items: [{ productId: 'prod-1', quantity: 10, unitPrice: 500, discount: 0, gstRate: 5 }]
      });
    expect(quoteRes.status).toBe(200);
    expect(quoteRes.body.status).toBe('Quotation');
    expect(quoteRes.body.postingDate).toBe('2026-12-05');

    // 2. Trying to morph Quotation into Sales Order via PUT is blocked
    mockTx.customerOrder.findUnique
      .mockResolvedValueOnce(unconvertedQuote)
      .mockResolvedValueOnce(unconvertedQuote);
    const morphRes = await request(app)
      .put(`/api/orders/${quoteId}`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({
        type: 'Sales Order',
        customerId: 'cust-1',
        items: [{ productId: 'prod-1', quantity: 10, unitPrice: 500, discount: 0, gstRate: 5 }]
      });
    expect(morphRes.status).toBe(400);

    // 3. After conversion, editing Quotation returns 403 Locked (tracking data preserved)
    const convertedQuote = {
      ...updatedQuote,
      status: 'Converted',
      childOrders: [{ id: 'so-100', docNo: 'SO0003262712', referenceNo: 'SO0003262712', type: 'Sales Order', status: 'Ready to Invoice' }]
    };
    mockTx.customerOrder.findUnique.mockResolvedValueOnce(convertedQuote);
    const lockedRes = await request(app)
      .put(`/api/orders/${quoteId}`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({
        type: 'Quotation',
        customerId: 'cust-1',
        items: [{ productId: 'prod-1', quantity: 5, unitPrice: 500, discount: 0, gstRate: 5 }]
      });
    expect(lockedRes.status).toBe(403);
    expect(lockedRes.body.isLocked).toBe(true);
  });

  test('POST /api/orders/:id/convert-to-order atomically prevents duplicate Sales Orders', async () => {
    const quoteId = 'qt-200';
    const quotation = {
      id: quoteId,
      referenceNo: 'QT0002262712',
      docNo: 'QT0002262712',
      type: 'Quotation',
      status: 'Quotation',
      customerId: 'cust-1',
      deliveryDate: new Date('2026-12-06T12:00:00.000Z'),
      deliveryAddress: 'Salem',
      billToAddress: 'Salem',
      shippingMethod: 'Road Transport',
      placeOfSupply: '33',
      sellerStateCode: '33',
      buyerStateCode: '33',
      taxType: 'Intra-State',
      paymentTerms: 'Net 30',
      freight: 0,
      loadingCharges: 0,
      packingCharges: 0,
      insurance: 0,
      otherCharges: 0,
      discountValue: 0,
      tdsDeduction: 0,
      customer: { id: 'cust-1', name: 'SRIDHAR', gstin: '33ABCDE1234F1Z5', phone: '9629308251' },
      items: [
        {
          id: 'qi-1',
          productId: 'prod-1',
          itemType: 'PRODUCT',
          isPackingCharge: false,
          quantity: 5,
          unitPrice: 200,
          discount: 0,
          discountPercent: 0,
          gstRate: 5,
          hsnCode: '21050000',
          uomName: 'pcs'
        }
      ],
      childOrders: [],
      deletedAt: null
    };

    mockTx.customerOrder.findUnique.mockResolvedValueOnce(quotation);
    mockTx.customerOrder.updateMany.mockResolvedValueOnce({ count: 1 });
    mockTx.customer.findUnique.mockResolvedValueOnce(quotation.customer);
    mockTx.companyDetails.findFirst.mockResolvedValueOnce({ stateCode: '33' });
    mockTx.finishedProduct.findUnique.mockResolvedValueOnce({
      id: 'prod-1',
      name: 'Kulfi',
      totalCost: 80,
      salePrice: 200,
      isStockItem: true,
      unit: { abbreviation: 'pcs' }
    });
    mockTx.customerOrder.findFirst.mockResolvedValueOnce(null);
    mockTx.customerOrder.create.mockResolvedValueOnce({
      id: 'so-200',
      docNo: 'SO0003262712',
      referenceNo: 'SO0003262712',
      type: 'Sales Order',
      status: 'Ready to Invoice',
      sourceOrderId: quoteId,
      grandTotal: 1050,
      paymentStatus: 'PENDING',
      createdAt: new Date('2026-12-05T12:00:00.000Z'),
      deliveryDate: new Date('2026-12-06T12:00:00.000Z'),
      internalNote: '[[DOCUMENT_DATES:{"postingDate":"2026-12-05","documentDate":"2026-12-05"}]]'
    });
    mockTx.customerOrderItem.create.mockResolvedValueOnce({ id: 'so-item-1' });
    mockTx.customerOrderDelivery.create.mockResolvedValueOnce({ id: 'del-1' });
    mockTx.auditLog.create.mockResolvedValueOnce({ id: 'aud-1' });

    // 1st conversion creates 1 Sales Order
    const res1 = await request(app)
      .post(`/api/orders/${quoteId}/convert-to-order`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({});
    expect(res1.status).toBe(201);
    expect(res1.body.docNo).toBe('SO0003262712');
    expect(res1.body.sourceOrderId).toBe(quoteId);
    expect(mockTx.customerOrder.updateMany).toHaveBeenCalledWith({
      where: { id: quoteId, status: { not: 'Converted' }, deletedAt: null },
      data: { status: 'Converted' }
    });

    // Concurrent 2nd conversion where atomic claim fails (count: 0) is rejected with alreadyConverted
    mockTx.customerOrder.findUnique.mockResolvedValueOnce(quotation);
    mockTx.customerOrder.updateMany.mockResolvedValueOnce({ count: 0 });
    mockTx.customerOrder.findFirst.mockResolvedValueOnce({
      id: 'so-200',
      docNo: 'SO0003262712',
      referenceNo: 'SO0003262712'
    });

    const res2 = await request(app)
      .post(`/api/orders/${quoteId}/convert-to-order`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({});
    expect(res2.status).toBe(400);
    expect(res2.body.alreadyConverted).toBe(true);
    expect(res2.body.convertedOrderId).toBe('so-200');
  });

  test('GET /api/orders/:id exposes independent postingDate & documentDate from metadata', async () => {
    mockTx.customerOrder.findFirst.mockResolvedValueOnce({
      id: 'ord-55',
      referenceNo: 'CO-000055',
      docNo: 'SO0005262712',
      type: 'Sales Order',
      status: 'Ready to Invoice',
      createdAt: new Date('2026-12-05T12:00:00.000Z'),
      deliveryDate: new Date('2026-12-05T12:00:00.000Z'),
      internalNote: '[[DOCUMENT_DATES:{"postingDate":"2026-12-05","documentDate":"2026-12-07"}]]',
      customer: { id: 'cust-1', name: 'SRIDHAR' },
      items: [],
      deliveries: [],
      productionBatches: [],
      creator: { id: 'user-1', name: 'Admin', email: 'a@b.com', role: 'MAIN_MASTER' }
    });
    mockTx.customerOrder.findMany.mockResolvedValueOnce([
      {
        id: 'ord-55',
        docNo: 'SO0005262712',
        referenceNo: 'CO-000055',
        type: 'Sales Order',
        status: 'Ready to Invoice',
        orderMode: 'STANDARD',
        sourceOrderId: null,
        grandTotal: 1000,
        createdAt: new Date('2026-12-05T12:00:00.000Z'),
        deliveryDate: new Date('2026-12-05T12:00:00.000Z')
      }
    ]);

    const res = await request(app)
      .get('/api/orders/ord-55')
      .set('Authorization', `Bearer ${makeToken()}`);
    expect(res.status).toBe(200);
    expect(res.body.postingDate).toBe('2026-12-05');
    expect(res.body.documentDate).toBe('2026-12-07');
  });

  test('After Quotation is converted, downstream Sales Order can update values & dates without touching Quotation', async () => {
    const quoteId = 'qt-300';
    const soId = 'so-300';
    const convertedSo = {
      id: soId,
      referenceNo: 'CO-000099',
      docNo: 'SO0009262712',
      type: 'Sales Order',
      status: 'Ready to Invoice',
      orderMode: 'STANDARD',
      sourceOrderId: quoteId,
      customerId: 'cust-1',
      deliveryDate: new Date('2026-12-05T12:00:00.000Z'),
      createdAt: new Date('2026-12-05T12:00:00.000Z'),
      internalNote: '[[DOCUMENT_DATES:{"postingDate":"2026-12-05","documentDate":"2026-12-05"}]]',
      childOrders: []
    };

    const refreshedSo = {
      ...convertedSo,
      deliveryDate: new Date('2026-12-10T12:00:00.000Z'),
      createdAt: new Date('2026-12-06T12:00:00.000Z'),
      grandTotal: 2100,
      internalNote: '[[DOCUMENT_DATES:{"postingDate":"2026-12-06","documentDate":"2026-12-08"}]]',
      customer: { id: 'cust-1', name: 'SRIDHAR' },
      items: [],
      deliveries: [],
      creator: { id: 'user-1', name: 'Admin', email: 'a@b.com', role: 'MAIN_MASTER' }
    };

    mockTx.customerOrder.findUnique
      .mockResolvedValueOnce(convertedSo)
      .mockResolvedValueOnce(convertedSo)
      .mockResolvedValueOnce(refreshedSo);
    mockTx.finishedProduct.findUnique.mockResolvedValueOnce({
      id: 'prod-1',
      name: 'Kulfi',
      totalCost: 80,
      isStockItem: true,
      unit: { abbreviation: 'pcs' }
    });
    mockTx.customerOrder.update.mockResolvedValueOnce(refreshedSo);
    mockTx.customerOrderItem.deleteMany.mockResolvedValueOnce({ count: 1 });
    mockTx.customerOrderItem.createMany.mockResolvedValueOnce({ count: 1 });
    mockTx.customerOrderDelivery.deleteMany.mockResolvedValueOnce({ count: 0 });
    mockTx.productStockMovement.deleteMany.mockResolvedValueOnce({ count: 0 });

    const res = await request(app)
      .put(`/api/orders/${soId}`)
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({
        type: 'Sales Order',
        customerId: 'cust-1',
        postingDate: '2026-12-06',
        deliveryDate: '2026-12-10',
        documentDate: '2026-12-08',
        totalSubtotal: 2000,
        cgst: 50,
        sgst: 50,
        igst: 0,
        grandTotal: 2100,
        items: [{ productId: 'prod-1', quantity: 10, unitPrice: 200, discount: 0, gstRate: 5 }]
      });

    expect(res.status).toBe(200);
    expect(res.body.grandTotal).toBe(2100);
    expect(res.body.postingDate).toBe('2026-12-06');
    expect(res.body.documentDate).toBe('2026-12-08');
    // Only the Sales Order row (soId) was updated; parent quotation (quoteId) was never mutated
    expect(mockTx.customerOrder.update).toHaveBeenCalledTimes(1);
    expect(mockTx.customerOrder.update.mock.calls[0][0].where).toEqual({ id: soId });
  });

  test('GET /api/orders/:id/document-flow returns chronological Quotation -> Sales Order -> Invoice history with timestamps', async () => {
    const qt = {
      id: 'qt-flow-1',
      docNo: 'QT0001262710',
      referenceNo: 'QT0001262710',
      type: 'Quotation',
      status: 'Converted',
      sourceOrderId: null,
      grandTotal: 4000,
      paymentStatus: 'PENDING',
      createdAt: new Date('2026-12-05T07:00:00.000Z'),
      updatedAt: new Date('2026-12-05T08:00:00.000Z'),
      customer: { id: 'cust-1', name: 'BOOPATHI', phone: '8754773449' },
      items: [{ productName: 'Choco Kulfi', quantity: 10, unitPrice: 400, subtotal: 4000 }]
    };
    const so = {
      id: 'so-flow-1',
      docNo: 'SO0001262712',
      referenceNo: 'SO0001262712',
      type: 'Sales Order',
      status: 'Delivered',
      sourceOrderId: 'qt-flow-1',
      grandTotal: 4410,
      paymentStatus: 'PENDING',
      createdAt: new Date('2026-12-05T08:00:00.000Z'),
      updatedAt: new Date('2026-12-05T09:15:00.000Z'),
      customer: { id: 'cust-1', name: 'BOOPATHI', phone: '8754773449' },
      items: [{ productName: 'Choco Kulfi', quantity: 10, unitPrice: 420, subtotal: 4200 }]
    };
    const inv = {
      id: 'inv-flow-1',
      docNo: 'INV0001262712',
      referenceNo: 'INV0001262712',
      type: 'Invoice',
      status: 'Delivered',
      sourceOrderId: 'so-flow-1',
      grandTotal: 4410,
      paymentStatus: 'PAID',
      createdAt: new Date('2026-12-05T09:15:00.000Z'),
      updatedAt: new Date('2026-12-05T09:15:00.000Z'),
      customer: { id: 'cust-1', name: 'BOOPATHI', phone: '8754773449' },
      items: [{ productName: 'Choco Kulfi', quantity: 10, unitPrice: 420, subtotal: 4200 }]
    };

    mockTx.customerOrder.findFirst.mockResolvedValueOnce(inv);
    mockTx.customerOrder.findMany.mockResolvedValueOnce([inv, qt, so]);

    const res = await request(app)
      .get('/api/orders/inv-flow-1/document-flow')
      .set('Authorization', `Bearer ${makeToken()}`);

    expect(res.status).toBe(200);
    expect(res.body.chainSummary).toBe('QT0001262710 → SO0001262712 → INV0001262712');
    expect(res.body.documents.map((d) => d.type)).toEqual(['Quotation', 'Sales Order', 'Invoice']);
    expect(res.body.documents[1].convertedFromDocNo).toBe('QT0001262710');
    expect(res.body.documents[2].convertedFromDocNo).toBe('SO0001262712');
    expect(res.body.documents[0].convertedAt).toBe(so.createdAt.toISOString());
    expect(res.body.timeline).toHaveLength(3);
    expect(res.body.timeline[1].action).toContain('Converted from Quotation #QT0001262710 into Sales Order');
    expect(res.body.timeline[2].action).toContain('Converted from Sales Order #SO0001262712 into Tax Invoice');
  });
});
