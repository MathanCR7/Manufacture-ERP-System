const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

const tempAuditDir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-sales-delete-audit-'));
const tempAuditFile = path.join(tempAuditDir, 'deleted-sales-orders.jsonl');
process.env.SALES_DELETE_AUDIT_FILE = tempAuditFile;

jest.mock('../../src/database/prisma', () => ({
  $queryRawUnsafe: jest.fn().mockResolvedValue([]),
  $executeRawUnsafe: jest.fn().mockResolvedValue(0),
  $transaction: jest.fn(),
  customerOrder: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
  },
  user: {
    findUnique: jest.fn().mockResolvedValue({ ipAddress: null, isActive: true }),
  },
  customerOrderItem: {
    updateMany: jest.fn(),
  },
  productionBatchNew: {
    findMany: jest.fn(),
  },
  customerPortalOrder: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
  },
  batchAllocation: {
    count: jest.fn(),
    deleteMany: jest.fn(),
  },
  productStockMovement: {
    deleteMany: jest.fn(),
  },
  auditLog: {
    create: jest.fn(),
  },
}));

jest.mock('../../src/services/stockReservation.service', () => ({
  releaseReservationForOrder: jest.fn().mockResolvedValue(undefined),
  allocateStockForOrder: jest.fn().mockResolvedValue(undefined),
  allocateStockToWaitingOrders: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../src/services/batchAllocation.service', () => ({
  commitDecrements: jest.fn().mockResolvedValue(undefined),
  restoreStock: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../src/modules/notifications/notifications.service', () => ({
  checkProductStockAlerts: jest.fn().mockResolvedValue(undefined),
}));

const prisma = require('../../src/database/prisma');
const stockReservationService = require('../../src/services/stockReservation.service');
const batchAllocationService = require('../../src/services/batchAllocation.service');
const ordersRouter = require('../../src/modules/production/orders.routes');
const {
  appendDeletedOrderAuditRecord,
  readDeletedOrderAuditRecords,
} = require('../../src/utils/salesDeleteAuditFile');
const {
  evaluateOrderDeleteConflicts,
  computeStockImpactSummary,
  deleteQuotationOrSalesOrder,
} = require('../../src/modules/production/services/salesOrderDelete.service');

const app = express();
app.use(express.json());
app.use('/api/orders', ordersRouter);
app.use((err, req, res, _next) => {
  res.status(err.statusCode || err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

function makeToken(role = 'MAIN_MASTER') {
  return jwt.sign(
    { id: 'user-admin-1', role, name: 'QA Tester', email: 'qa@leonex.net' },
    process.env.JWT_SECRET || 'manufacturing-erp-super-secret-jwt-key-dev'
  );
}

function buildOrderFixture(overrides = {}) {
  return {
    id: 'ord-so-1',
    referenceNo: 'REF-SO-001',
    docNo: 'SO0005262712',
    type: 'Sales Order',
    status: 'Waiting for Production',
    orderMode: 'NEED_PLANNING',
    orderSource: 'INTERNAL',
    sourceOrderId: null,
    customerId: 'cust-1',
    customerName: 'Alpha Ice Cream Distributors',
    customerPhone: '9876543210',
    customer: { id: 'cust-1', name: 'Alpha Ice Cream Distributors', phone: '9876543210', email: 'alpha@example.com' },
    deliveryDate: new Date('2026-12-15T00:00:00Z'),
    createdAt: new Date('2026-12-10T10:00:00Z'),
    deletedAt: null,
    createdBy: 'user-admin-1',
    totalSubtotal: 2400,
    totalCost: 1800,
    cgst: 216,
    sgst: 216,
    igst: 0,
    grandTotal: 2832,
    paymentStatus: 'UNPAID',
    amountPaid: 0,
    quotationNote: null,
    internalNote: 'Test open SO',
    childOrders: [],
    deliveries: [],
    returns: [],
    items: [
      {
        id: 'item-1',
        productId: 'prod-p133',
        rawMaterialId: null,
        itemType: 'PRODUCT',
        productName: 'Biscoff Stick',
        quantity: 20,
        invoicedQty: 0,
        reservedQty: 8,
        shortfallQty: 12,
        unitPrice: 120,
        gstRate: 18,
        subtotal: 2400,
        uomName: 'pcs',
        batchNo: null,
        product: { id: 'prod-p133', code: 'P133', name: 'Biscoff Stick', unit: { abbreviation: 'pcs', name: 'Pieces' } },
        rawMaterial: null,
      },
    ],
    ...overrides,
  };
}

describe('Sales Quotation & Sales Order Delete Workflow + Conflict Checks + Audit File + IN/OUT Stock Reflection', () => {
  let txClient;

  beforeEach(() => {
    jest.clearAllMocks();
    if (fs.existsSync(tempAuditFile)) {
      fs.unlinkSync(tempAuditFile);
    }

    txClient = {
      customerOrder: { update: jest.fn().mockResolvedValue({}) },
      customerOrderItem: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      batchAllocation: {
        count: jest.fn().mockResolvedValue(0),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      productStockMovement: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customerPortalOrder: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-db-1' }) },
    };

    prisma.$transaction.mockImplementation(async (fn) => fn(txClient));
    prisma.productionBatchNew.findMany.mockResolvedValue([]);
    prisma.customerPortalOrder.findMany.mockResolvedValue([]);
  });

  afterAll(() => {
    fs.rmSync(tempAuditDir, { recursive: true, force: true });
  });

  test('Audit file helper appends and queries Quotation & Sales Order delete records cleanly', async () => {
    const separateAudit = path.join(tempAuditDir, 'direct-helper.jsonl');
    await appendDeletedOrderAuditRecord(
      {
        documentType: 'Quotation',
        orderId: 'q-1',
        docNo: 'QT0001',
        customerName: 'Blue Bell Cafe',
        grandTotal: 1500,
        reason: 'Customer revised order',
        deletedBy: { id: 'u1', name: 'Admin', role: 'MAIN_MASTER' },
        stockImpact: { waitingQtyRemoved: 10, reservedQtyReleased: 0, affectedProducts: [] },
      },
      separateAudit
    );
    await appendDeletedOrderAuditRecord(
      {
        documentType: 'Sales Order',
        orderId: 's-1',
        docNo: 'SO0009',
        customerName: 'Metro Creamery',
        grandTotal: 5400,
        reason: 'Cancelled before dispatch',
        deletedBy: { id: 'u1', name: 'Admin', role: 'MAIN_MASTER' },
        stockImpact: { waitingQtyRemoved: 45, reservedQtyReleased: 12, affectedProducts: [] },
      },
      separateAudit
    );

    const all = await readDeletedOrderAuditRecords({ auditFilePath: separateAudit });
    expect(all.total).toBe(2);
    expect(all.records[0].docNo).toBe('SO0009'); // newest first
    expect(all.records[1].docNo).toBe('QT0001');

    const onlyQuotes = await readDeletedOrderAuditRecords({ type: 'Quotation', auditFilePath: separateAudit });
    expect(onlyQuotes.total).toBe(1);
    expect(onlyQuotes.records[0].customerName).toBe('Blue Bell Cafe');

    const searchMetro = await readDeletedOrderAuditRecords({ search: 'Metro', auditFilePath: separateAudit });
    expect(searchMetro.total).toBe(1);
    expect(searchMetro.records[0].docNo).toBe('SO0009');
  });

  test('evaluateOrderDeleteConflicts strictly forbids Invoice and POS documents', () => {
    const invVerdict = evaluateOrderDeleteConflicts(buildOrderFixture({ type: 'Invoice', docNo: 'INV0001' }));
    expect(invVerdict.allowed).toBe(false);
    expect(invVerdict.statusCode).toBe(403);
    expect(invVerdict.code).toBe('INVOICE_DELETE_FORBIDDEN');

    const posVerdict = evaluateOrderDeleteConflicts(buildOrderFixture({ type: 'POS', docNo: 'POS0001' }));
    expect(posVerdict.allowed).toBe(false);
    expect(posVerdict.statusCode).toBe(403);
    expect(posVerdict.code).toBe('INVOICE_DELETE_FORBIDDEN');
  });

  test('evaluateOrderDeleteConflicts flags converted quotes, invoiced/partial SOs, production batches, payments, and deliveries', () => {
    const convertedQuote = evaluateOrderDeleteConflicts(
      buildOrderFixture({
        type: 'Quotation',
        docNo: 'QT0001',
        status: 'Converted',
        childOrders: [{ id: 'so-9', type: 'Sales Order', docNo: 'SO0009', deletedAt: null }],
      })
    );
    expect(convertedQuote.allowed).toBe(false);
    expect(convertedQuote.statusCode).toBe(409);
    expect(convertedQuote.conflicts[0]).toContain('already converted');

    const complexConflictSO = evaluateOrderDeleteConflicts(
      buildOrderFixture({
        type: 'Sales Order',
        status: 'Partly Invoiced',
        amountPaid: 500,
        paymentStatus: 'PARTIAL',
        childOrders: [{ id: 'inv-1', type: 'Invoice', docNo: 'INV0001', deletedAt: null }],
        items: [{ id: 'i1', quantity: 10, invoicedQty: 4, reservedQty: 0 }],
        deliveries: [{ id: 'del-1', status: 'DELIVERED' }],
        returns: [{ id: 'ret-1' }],
      }),
      {
        activeBatches: [{ id: 'bat-1', referenceNo: 'PROD-001', status: 'In Progress', deletedAt: null }],
        portalOrders: [{ id: 'po-1', orderNumber: 'WEB-101', paidAmount: 500, paymentStatus: 'PAID' }],
      }
    );
    expect(complexConflictSO.allowed).toBe(false);
    expect(complexConflictSO.statusCode).toBe(409);
    expect(complexConflictSO.conflicts.length).toBeGreaterThanOrEqual(6);
  });

  test('computeStockImpactSummary calculates removed Waiting List & released reserved qty accurately', () => {
    const so = buildOrderFixture();
    const impact = computeStockImpactSummary(so);
    expect(impact.waitingQtyRemoved).toBe(20);
    expect(impact.reservedQtyReleased).toBe(8);
    expect(impact.affectedProducts).toHaveLength(1);
    expect(impact.affectedProducts[0]).toMatchObject({
      productCode: 'P133',
      waitingQtyRemoved: 20,
      reservedQtyReleased: 8,
    });
  });

  test('GET /api/orders/:id/delete-check returns 403 for Invoice, 409 for conflicted SO, and 200 for open Quotation/SO', async () => {
    prisma.customerOrder.findUnique.mockResolvedValueOnce(buildOrderFixture({ type: 'Invoice', docNo: 'INV-99' }));
    const invRes = await request(app)
      .get('/api/orders/inv-1/delete-check')
      .set('Authorization', `Bearer ${makeToken()}`);
    expect(invRes.status).toBe(200);
    expect(invRes.body.allowed).toBe(false);
    expect(invRes.body.statusCode).toBe(403);

    prisma.customerOrder.findUnique.mockResolvedValueOnce(
      buildOrderFixture({ type: 'Sales Order', status: 'Confirmed', amountPaid: 250, paymentStatus: 'PARTIAL' })
    );
    const conflictRes = await request(app)
      .get('/api/orders/so-conflict/delete-check')
      .set('Authorization', `Bearer ${makeToken()}`);
    expect(conflictRes.status).toBe(200);
    expect(conflictRes.body.allowed).toBe(false);
    expect(conflictRes.body.statusCode).toBe(409);
    expect(conflictRes.body.conflicts.length).toBeGreaterThan(0);

    prisma.customerOrder.findUnique.mockResolvedValueOnce(buildOrderFixture());
    const okRes = await request(app)
      .get('/api/orders/ord-so-1/delete-check')
      .set('Authorization', `Bearer ${makeToken()}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.allowed).toBe(true);
    expect(okRes.body.stockImpact.waitingQtyRemoved).toBe(20);
    expect(okRes.body.stockImpact.reservedQtyReleased).toBe(8);
  });

  test('DELETE /api/orders/:id rejects Invoice (403), Supervisor role (403), and active production conflicts (409)', async () => {
    prisma.customerOrder.findUnique.mockResolvedValueOnce(buildOrderFixture({ type: 'Invoice', docNo: 'INV-100' }));
    const invDel = await request(app)
      .delete('/api/orders/inv-100')
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({ reason: 'Attempt invoice delete' });
    expect(invDel.status).toBe(403);
    expect(txClient.customerOrder.update).not.toHaveBeenCalled();

    const supDel = await request(app)
      .delete('/api/orders/ord-so-1')
      .set('Authorization', `Bearer ${makeToken('SUPERVISOR')}`)
      .send({ reason: 'Supervisor attempt' });
    expect(supDel.status).toBe(403);

    prisma.customerOrder.findUnique.mockResolvedValueOnce(buildOrderFixture());
    prisma.productionBatchNew.findMany.mockResolvedValueOnce([
      { id: 'bat-9', referenceNo: 'PROD-2026-09', status: 'In Progress', deletedAt: null },
    ]);
    const prodConflictDel = await request(app)
      .delete('/api/orders/ord-so-1')
      .set('Authorization', `Bearer ${makeToken()}`)
      .send({ reason: 'Test conflict' });
    expect(prodConflictDel.status).toBe(409);
    expect(prodConflictDel.body.conflicts[0]).toContain('PROD-2026-09');
    expect(fs.existsSync(tempAuditFile)).toBe(false);
  });

  test('DELETE /api/orders/:id deletes eligible Quotation & Sales Order, releases IN/OUT stock & Waiting List, logs DB + Audit File, and GET /deleted-audit returns it', async () => {
    // 1. Delete open Sales Order with reservedQty = 8 and batchAllocation = 1
    txClient.batchAllocation.count.mockResolvedValueOnce(1);
    prisma.customerOrder.findUnique.mockResolvedValueOnce(buildOrderFixture());

    const delSoRes = await request(app)
      .delete('/api/orders/ord-so-1')
      .set('Authorization', `Bearer ${makeToken('SALES_TEAM')}`)
      .send({ reason: 'Customer postponed bulk order' });

    expect(delSoRes.status).toBe(200);
    expect(delSoRes.body.success).toBe(true);
    expect(delSoRes.body.deletedOrder.docNo).toBe('SO0005262712');
    expect(delSoRes.body.stockImpact.waitingQtyRemoved).toBe(20);
    expect(delSoRes.body.stockImpact.reservedQtyReleased).toBe(8);

    // Soft delete precedes FIFO stock release so deleted order never re-receives reservation
    expect(txClient.customerOrder.update).toHaveBeenCalledWith({
      where: { id: 'ord-so-1' },
      data: { deletedAt: expect.any(Date) },
    });
    expect(stockReservationService.releaseReservationForOrder).toHaveBeenCalledWith('ord-so-1', txClient);
    expect(txClient.customerOrderItem.updateMany).toHaveBeenCalledWith({
      where: { orderId: 'ord-so-1' },
      data: { reservedQty: 0, shortfallQty: 0 },
    });
    expect(batchAllocationService.restoreStock).toHaveBeenCalledWith('ord-so-1', 'user-admin-1', txClient);
    expect(txClient.productStockMovement.deleteMany).toHaveBeenCalledWith({ where: { orderId: 'ord-so-1' } });
    expect(txClient.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'DELETE_SALES_ORDER',
          tableName: 'customer_orders',
          recordId: 'ord-so-1',
        }),
      })
    );

    // 2. Delete open Quotation directly via service or HTTP
    prisma.customerOrder.findUnique.mockResolvedValueOnce(
      buildOrderFixture({
        id: 'ord-qt-1',
        docNo: 'QT0008262711',
        referenceNo: 'REF-QT-8',
        type: 'Quotation',
        status: 'Quotation',
      })
    );
    const qtRes = await deleteQuotationOrSalesOrder({
      orderId: 'ord-qt-1',
      reason: 'Superseded quote',
      user: { id: 'user-admin-1', name: 'QA Tester', role: 'MAIN_MASTER' },
      prismaClient: prisma,
      auditFilePath: tempAuditFile,
    });
    expect(qtRes.success).toBe(true);
    expect(txClient.auditLog.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'DELETE_QUOTATION',
          recordId: 'ord-qt-1',
        }),
      })
    );

    // 3. Query GET /api/orders/deleted-audit from UI endpoint
    const auditRes = await request(app)
      .get('/api/orders/deleted-audit?type=ALL&search=')
      .set('Authorization', `Bearer ${makeToken()}`);

    expect(auditRes.status).toBe(200);
    expect(auditRes.body.success).toBe(true);
    expect(auditRes.body.total).toBe(2);
    expect(auditRes.body.records[0].docNo).toBe('QT0008262711');
    expect(auditRes.body.records[1].docNo).toBe('SO0005262712');
    expect(auditRes.body.records[1].reason).toBe('Customer postponed bulk order');
    expect(auditRes.body.records[1].recordSnapshot.items).toHaveLength(1);
  });
});
