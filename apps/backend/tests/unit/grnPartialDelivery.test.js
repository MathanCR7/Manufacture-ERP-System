const express = require('express');
const request = require('supertest');

describe('GRN Partial Delivery vs Mark Purchase Order as Fully Delivered', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  function buildAppWithMockPrisma(mockPrisma) {
    jest.doMock('../../src/database/prisma', () => mockPrisma);
    jest.doMock('../../src/middlewares/auth.middleware', () => (req, _res, next) => {
      req.user = { id: 'user-1', name: 'Tester', role: 'MAIN_MASTER', email: 'test@example.com' };
      next();
    });
    jest.doMock('../../src/middlewares/role.middleware', () => () => (_req, _res, next) => next());
    jest.doMock('../../src/utils/referenceGenerator', () => ({
      generateReferenceNo: jest.fn(async () => 'GRN-TEST-001')
    }));
    jest.doMock('../../src/modules/notifications/workflow.notifications', () => ({
      triggerGRNCreated: jest.fn(async () => {}),
      triggerLabRMApproved: jest.fn(async () => {}),
      triggerRMLowStockAlert: jest.fn(async () => {})
    }));
    jest.doMock('../../src/modules/grn/grn.helper', () => ({
      getNextBatchForRM: jest.fn(async () => ({ batchNumber: 'BATCH-TEST-001' })),
      receivePOAndProcess: jest.fn(async () => ({})),
      resolveBatchUomId: jest.fn(async () => 'uom-1'),
      cleanupPOReceiptsAndBatches: jest.fn(async () => {}),
      autoHealMultiItemGrnBatches: jest.fn(async () => false)
    }));

    const grnRoutes = require('../../src/modules/grn/grn.routes');
    const app = express();
    app.use(express.json());
    app.use('/api/grn', grnRoutes);
    app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
    return app;
  }

  test('Lab-exempt partial receipt (10 of 12, isFinalDelivery=false) stays PARTIALLY_DELIVERED / PARTIALLY_RECEIVED', async () => {
    let poUpdateData = null;
    const mockTx = {
      gRNReceive: {
        create: jest.fn(async ({ data }) => ({
          id: 'grn-1',
          poId: data.poId,
          referenceNo: 'GRN-TEST-001',
          isFinalDelivery: data.isFinalDelivery,
          items: [{ rmId: 'rm-1', rmName: 'SUGAR WHITE', actualReceivedQty: 10 }],
          po: { id: data.poId, referenceNo: 'PO-000033', supplier: { name: 'Vendor' }, uom: { abbreviation: 'kg' } }
        })),
        findMany: jest.fn(async () => [])
      },
      rawMaterial: {
        findFirst: jest.fn(async () => ({ id: 'rm-1', name: 'SUGAR WHITE', code: 'RM-00002', categoryId: 'cat-1' })),
        update: jest.fn(async () => ({ id: 'rm-1', currentStock: 10 }))
      },
      inventoryBatch: {
        findFirst: jest.fn(async () => null),
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: 'lot-1' }))
      },
      rMCategory: { findUnique: jest.fn(async () => ({ name: 'Pre Mix' })) },
      rawMaterialPO: {
        update: jest.fn(async ({ data }) => {
          poUpdateData = data;
          return { id: '15a454f1-7696-4c54-8945-28574ffac14e', ...data };
        })
      },
      auditLog: { create: jest.fn(async () => ({})) }
    };

    const mockPrisma = {
      rawMaterialPO: {
        findUnique: jest.fn(async () => ({
          id: '15a454f1-7696-4c54-8945-28574ffac14e',
          referenceNo: 'PO-000033',
          status: 'ORDERED',
          deliveredStatus: 'PENDING',
          quantity: 12,
          name: 'SUGAR WHITE',
          rmId: 'rm-1',
          items: [{ id: 'rm-1', rmId: 'rm-1', name: 'SUGAR WHITE', quantity: 12 }],
          supplier: { name: 'Vendor' },
          uom: { abbreviation: 'kg' }
        }))
      },
      gRNReceive: {
        findMany: jest.fn(async () => [])
      },
      rawMaterial: {
        findFirst: jest.fn(async () => ({ id: 'rm-1', name: 'SUGAR WHITE', code: 'RM-00002' }))
      },
      $transaction: jest.fn(async (fn) => fn(mockTx))
    };

    const app = buildAppWithMockPrisma(mockPrisma);

    const res = await request(app)
      .post('/api/grn/receive')
      .send({
        poId: '15a454f1-7696-4c54-8945-28574ffac14e',
        receivedDate: '2026-12-01',
        isFinalDelivery: false,
        amountPaid: 0,
        items: [{
          rmId: 'rm-1',
          rmName: 'SUGAR WHITE',
          expectedQty: 12,
          actualReceivedQty: 10,
          labTestRequired: false,
          batchNumber: 'BATCH-SUGAR-001'
        }]
      });

    expect(res.status).toBe(201);
    expect(poUpdateData).toEqual({
      status: 'PARTIALLY_RECEIVED',
      totalReceivedQty: 10,
      deliveredStatus: 'PARTIALLY_DELIVERED'
    });
  });

  test('When isFinalDelivery=true (checkbox checked), PO moves to APPROVED / FULLY_DELIVERED', async () => {
    let poUpdateData = null;
    const mockTx = {
      gRNReceive: {
        create: jest.fn(async ({ data }) => ({
          id: 'grn-2',
          poId: data.poId,
          referenceNo: 'GRN-TEST-002',
          isFinalDelivery: data.isFinalDelivery,
          items: [{ rmId: 'rm-1', rmName: 'SUGAR WHITE', actualReceivedQty: 2 }],
          po: { id: data.poId, referenceNo: 'PO-000033', supplier: { name: 'Vendor' }, uom: { abbreviation: 'kg' } }
        })),
        findMany: jest.fn(async () => [{ items: [{ actualReceivedQty: 10 }] }])
      },
      rawMaterial: {
        findFirst: jest.fn(async () => ({ id: 'rm-1', name: 'SUGAR WHITE', code: 'RM-00002', categoryId: 'cat-1' })),
        update: jest.fn(async () => ({ id: 'rm-1', currentStock: 12 }))
      },
      inventoryBatch: {
        findFirst: jest.fn(async () => null),
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: 'lot-2' }))
      },
      rMCategory: { findUnique: jest.fn(async () => ({ name: 'Pre Mix' })) },
      rawMaterialPO: {
        update: jest.fn(async ({ data }) => {
          poUpdateData = data;
          return { id: '15a454f1-7696-4c54-8945-28574ffac14e', ...data };
        })
      },
      auditLog: { create: jest.fn(async () => ({})) }
    };

    const mockPrisma = {
      rawMaterialPO: {
        findUnique: jest.fn(async () => ({
          id: '15a454f1-7696-4c54-8945-28574ffac14e',
          referenceNo: 'PO-000033',
          status: 'PARTIALLY_RECEIVED',
          deliveredStatus: 'PARTIALLY_DELIVERED',
          quantity: 12,
          name: 'SUGAR WHITE',
          rmId: 'rm-1',
          items: [{ id: 'rm-1', rmId: 'rm-1', name: 'SUGAR WHITE', quantity: 12 }],
          supplier: { name: 'Vendor' },
          uom: { abbreviation: 'kg' }
        }))
      },
      gRNReceive: {
        findMany: jest.fn(async () => [{ items: [{ actualReceivedQty: 10 }] }])
      },
      rawMaterial: {
        findFirst: jest.fn(async () => ({ id: 'rm-1', name: 'SUGAR WHITE', code: 'RM-00002' }))
      },
      $transaction: jest.fn(async (fn) => fn(mockTx))
    };

    const app = buildAppWithMockPrisma(mockPrisma);

    const res = await request(app)
      .post('/api/grn/receive')
      .send({
        poId: '15a454f1-7696-4c54-8945-28574ffac14e',
        receivedDate: '2026-12-02',
        isFinalDelivery: true,
        amountPaid: 0,
        items: [{
          rmId: 'rm-1',
          rmName: 'SUGAR WHITE',
          expectedQty: 2,
          actualReceivedQty: 2,
          labTestRequired: false,
          batchNumber: 'BATCH-SUGAR-002'
        }]
      });

    expect(res.status).toBe(201);
    expect(poUpdateData).toEqual({
      status: 'APPROVED',
      totalReceivedQty: 12,
      deliveredStatus: 'FULLY_DELIVERED'
    });
  });
});
