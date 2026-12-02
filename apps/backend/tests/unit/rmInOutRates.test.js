jest.mock('../../src/database/prisma', () => ({
  rawMaterial: { findMany: jest.fn() },
  rawMaterialPO: { findMany: jest.fn() },
  gRNReceiveItem: { findMany: jest.fn() },
  productionBatchRMUsage: { findMany: jest.fn() },
  rMStockAdjustment: { findMany: jest.fn() },
  rMWasteItem: { findMany: jest.fn() },
  purchaseReturn: { findMany: jest.fn() },
  customerOrderItem: { findMany: jest.fn() },
  $queryRawUnsafe: jest.fn()
}));

const prisma = require('../../src/database/prisma');
const { computeRmStockCore } = require('../../src/modules/rawmaterial/rawmaterial.controller');

describe('RM In-Out Stock Historical Transaction Rates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('preserves per-PO and per-batch historical rates on IN, OUT, and WIP transactions instead of overwriting with latest PO rate', async () => {
    prisma.rawMaterial.findMany.mockResolvedValue([
      {
        id: 'rm-milk',
        code: 'RM-00001',
        name: 'MILK RAW',
        unitId: 'liter',
        hasAlternateUom: true,
        alternateUom: 'ml',
        conversionFactor: 1000,
        consumptionUnit: 'ml',
        baseUomQty: 1,
        alternateUomQty: 1000,
        openingStock: 0,
        currentStock: 400,
        ratePerUnit: 50,
        alertLevel: 0,
        category: { name: 'Pre Mix Ingredients' },
        uoms: []
      }
    ]);

    // Ordered newest first (createdAt desc)
    prisma.rawMaterialPO.findMany.mockResolvedValue([
      {
        id: 'po-new',
        referenceNo: 'PO-000040',
        status: 'APPROVED',
        createdAt: new Date('2026-12-02T11:49:00Z'),
        supplier: { id: 's2', name: 'SUP B' },
        grnReceives: [{ id: 'grn-new' }],
        items: [{ id: 'rm-milk', quantity: 160, unitPrice: 50, subtotal: 8000, gstApplicable: false }]
      },
      {
        id: 'po-mid',
        referenceNo: 'PO-000033',
        status: 'APPROVED',
        createdAt: new Date('2026-11-30T05:58:00Z'),
        supplier: { id: 's1', name: 'SUP A' },
        grnReceives: [{ id: 'grn-mid' }],
        items: [{ id: 'rm-milk', quantity: 240, unitPrice: 52, subtotal: 12480, gstApplicable: false }]
      },
      {
        id: 'po-old',
        referenceNo: 'PO-000020',
        status: 'APPROVED',
        createdAt: new Date('2026-09-24T08:35:00Z'),
        supplier: { id: 's1', name: 'SUP A' },
        grnReceives: [{ id: 'grn-old' }],
        items: [{ id: 'rm-milk', quantity: 160, unitPrice: 48, subtotal: 7680, gstApplicable: false }]
      }
    ]);

    prisma.gRNReceiveItem.findMany.mockResolvedValue([
      {
        id: 'gi-new',
        rmId: 'rm-milk',
        rmName: 'MILK RAW',
        actualReceivedQty: 160,
        expectedQty: 160,
        batchNumber: 'BATCH-005',
        grn: {
          id: 'grn-new',
          referenceNo: 'GRN-000058',
          status: 'LAB_APPROVED',
          receivedDate: new Date('2026-12-02T11:56:00Z'),
          po: { id: 'po-new', referenceNo: 'PO-000040', supplier: { name: 'SUP B' } },
          receiver: { name: 'Admin' },
          inventoryBatches: []
        }
      },
      {
        id: 'gi-mid',
        rmId: 'rm-milk',
        rmName: 'MILK RAW',
        actualReceivedQty: 240,
        expectedQty: 240,
        batchNumber: 'BATCH-004',
        grn: {
          id: 'grn-mid',
          referenceNo: 'GRN-000052',
          status: 'LAB_APPROVED',
          receivedDate: new Date('2026-12-01T11:40:00Z'),
          po: { id: 'po-mid', referenceNo: 'PO-000033', supplier: { name: 'SUP A' } },
          receiver: { name: 'Admin' },
          inventoryBatches: []
        }
      },
      {
        id: 'gi-old',
        rmId: 'rm-milk',
        rmName: 'MILK RAW',
        actualReceivedQty: 160,
        expectedQty: 160,
        batchNumber: 'BATCH-002',
        grn: {
          id: 'grn-old',
          referenceNo: 'GRN-000020',
          status: 'LAB_APPROVED',
          receivedDate: new Date('2026-09-24T08:39:00Z'),
          po: { id: 'po-old', referenceNo: 'PO-000020', supplier: { name: 'SUP A' } },
          receiver: { name: 'Admin' },
          inventoryBatches: []
        }
      }
    ]);

    prisma.productionBatchRMUsage.findMany.mockResolvedValue([
      {
        id: 'u-wip',
        rmId: 'rm-milk',
        batchId: 'b-wip',
        status: 'ALLOCATED',
        selectedUom: 'Ltr',
        requiredQty: 240,
        actualUsedQty: 240,
        unitCost: 52,
        totalCost: 12480,
        internalBatchNo: 'BATCH-004',
        batch: { id: 'b-wip', referenceNo: 'PROD20261127-0001', batchNo: 'PROD20261127-0001', status: 'In Progress', startDate: new Date('2026-11-27T00:00:00Z'), product: { name: 'Choc Chip' } }
      },
      {
        id: 'u-old',
        rmId: 'rm-milk',
        batchId: 'b-old',
        status: 'CONSUMED',
        selectedUom: 'liter',
        requiredQty: 160,
        actualUsedQty: 160,
        unitCost: 48,
        totalCost: 7680,
        internalBatchNo: 'BATCH-002',
        batch: { id: 'b-old', referenceNo: 'PROD20260823-0001', batchNo: 'PROD20260823-0001', status: 'In Progress', startDate: new Date('2026-08-23T00:00:00Z'), product: { name: 'Malai Badam' } }
      }
    ]);

    prisma.rMStockAdjustment.findMany.mockResolvedValue([]);
    prisma.rMWasteItem.findMany.mockResolvedValue([]);
    prisma.purchaseReturn.findMany.mockResolvedValue([]);
    prisma.customerOrderItem.findMany.mockResolvedValue([]);
    prisma.$queryRawUnsafe.mockResolvedValue([]);

    const result = await computeRmStockCore({ period: 'all' });
    const milk = result.materials.find(m => m.code === 'RM-00001');
    expect(milk).toBeDefined();
    expect(milk.periodInQty).toBe(560);
    expect(milk.periodOutQty).toBe(160);
    expect(milk.inProgressStock).toBe(240);
    expect(milk.currentStock).toBe(400);
    expect(milk.availableStock).toBe(160);

    const byRef = Object.fromEntries(milk.transactions.map(t => [t.referenceNo, t]));
    expect(byRef['GRN-000020']).toMatchObject({ rate: 48, amount: 7680 });
    expect(byRef['GRN-000052']).toMatchObject({ rate: 52, amount: 12480 });
    expect(byRef['GRN-000058']).toMatchObject({ rate: 50, amount: 8000 });
    expect(byRef['PROD20260823-0001']).toMatchObject({ rate: 48, amount: 7680, flow: 'OUT' });
    expect(byRef['PROD20261127-0001']).toMatchObject({ rate: 52, amount: 12480, flow: 'IN_PROGRESS' });
  });
});
