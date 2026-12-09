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

    expect(milk.valuationBreakdown).toEqual({
      purchased: { qty: 560, withoutTax: 28160, tax: 0, total: 28160 },
      consumed: { qty: 160, withoutTax: 7680, tax: 0, total: 7680 },
      available: { qty: 160, withoutTax: 8192, tax: 0, total: 8192 },
      closing: { qty: 400, withoutTax: 20480, tax: 0, total: 20480 },
      wip: { qty: 240, withoutTax: 12288, tax: 0, total: 12288 },
    });

    // allPurchaseOrders retains ALL POs (560 liter) including fully-consumed PO-000020 while contributingPOs holds only active lots
    expect(milk.contributingPOs).toHaveLength(2);
    expect(milk.allPurchaseOrders).toHaveLength(3);
    expect(milk.allPurchaseOrders.find((p) => p.poRef === 'PO-000020')).toMatchObject({
      allocatedQty: 0,
      usedQty: 160,
      lineQty: 160,
      isFullyConsumed: true,
    });
  });

  it('keeps Step-3 completed batch allocations in OUT STK (never drops Completed batches) and populates adjustment rates', async () => {
    prisma.rawMaterial.findMany.mockResolvedValue([
      {
        id: 'rm-vanilla',
        code: 'RM-00149',
        name: 'VANILLA 2626(CEC)',
        unitId: 'ML',
        hasAlternateUom: true,
        alternateUom: 'liter',
        conversionFactor: 0.001,
        consumptionUnit: 'ML',
        baseUomQty: 1000,
        alternateUomQty: 1,
        openingStock: 0,
        currentStock: 9910,
        ratePerUnit: 1.1596,
        alertLevel: 0,
        category: { name: 'Essence' },
        uoms: []
      },
      {
        id: 'rm-adj',
        code: 'RM-00114',
        name: 'FERRERO ROCHER',
        unitId: 'pcs',
        hasAlternateUom: false,
        openingStock: 0,
        currentStock: 9,
        ratePerUnit: 25,
        alertLevel: 0,
        category: { name: 'Topping' },
        uoms: []
      }
    ]);
    prisma.rawMaterialPO.findMany.mockResolvedValue([]);
    prisma.gRNReceiveItem.findMany.mockResolvedValue([
      {
        id: 'gi-van',
        rmId: 'rm-vanilla',
        rmName: 'VANILLA 2626(CEC)',
        actualReceivedQty: 10000,
        expectedQty: 10000,
        batchNumber: 'BATCH-VAN-001',
        grn: {
          id: 'grn-van',
          referenceNo: 'GRN-000045',
          status: 'LAB_APPROVED',
          receivedDate: new Date('2026-09-20T00:00:00Z'),
          po: { id: 'po-van', referenceNo: 'PO-000005', supplier: { name: 'CEC' } },
          receiver: { name: 'Admin' },
          inventoryBatches: []
        }
      },
      {
        id: 'gi-adj',
        rmId: 'rm-adj',
        rmName: 'FERRERO ROCHER',
        actualReceivedQty: 10,
        expectedQty: 10,
        batchNumber: 'BATCH-FR-001',
        grn: {
          id: 'grn-adj',
          referenceNo: 'GRN-000046',
          status: 'LAB_APPROVED',
          receivedDate: new Date('2026-09-20T00:00:00Z'),
          po: { id: 'po-adj', referenceNo: 'PO-000006', supplier: { name: 'Sup' } },
          receiver: { name: 'Admin' },
          inventoryBatches: []
        }
      }
    ]);

    // Step-3 batch has Day 1 CONSUMED row in production_batch_rm_usage AND Completed alloc rows for Day 1 + Day 2
    prisma.productionBatchRMUsage.findMany.mockResolvedValue([
      {
        id: 'step3-usage-d1',
        rmId: 'rm-vanilla',
        batchId: 'b-comp',
        status: 'CONSUMED',
        selectedUom: 'ML',
        requiredQty: 50,
        actualUsedQty: 50,
        unitCost: 1.1596,
        totalCost: 57.98,
        batch: {
          id: 'b-comp',
          referenceNo: 'PROD20260919-0001',
          batchNo: 'PROD20260919-0001',
          status: 'Completed',
          completeDate: new Date('2026-12-02T12:00:00Z'),
          startDate: new Date('2026-09-19T00:00:00Z'),
          product: { name: 'FD BASE' }
        }
      }
    ]);

    prisma.rMStockAdjustment.findMany.mockResolvedValue([
      {
        id: 'adj-uuid-101c78',
        rawMaterialId: 'rm-adj',
        type: 'SUBTRACTION',
        quantity: 1,
        notes: 'Missing item',
        createdAt: new Date('2026-09-30T00:00:00Z'),
        user: { name: 'Admin' }
      }
    ]);
    prisma.rMWasteItem.findMany.mockResolvedValue([]);
    prisma.purchaseReturn.findMany.mockResolvedValue([]);
    prisma.customerOrderItem.findMany.mockResolvedValue([]);
    prisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batch_allocation pa')) {
        // Ensure SQL no longer excludes Completed batches
        expect(sql).not.toContain('pb.completed_at IS NULL');
        expect(sql).not.toContain("'completed'");
        return [
          {
            id: 'pa-1',
            batch_id: 'b-comp',
            day_no: 1,
            day_status: 'COMPLETED',
            day_production_date: new Date('2026-09-19T00:00:00Z'),
            batch_no: 'PROD20260919-0001',
            reference_no: 'PROD20260919-0001',
            batch_status: 'Completed',
            complete_date: new Date('2026-12-02T12:00:00Z'),
            product_name: 'Vanilla Cup',
            product_rms: [{ rmId: 'rm-vanilla', takenQty: 50, uom: 'ML', unitRate: 1.1596 }]
          },
          {
            id: 'pa-2',
            batch_id: 'b-comp',
            day_no: 2,
            day_status: 'COMPLETED',
            day_production_date: new Date('2026-09-20T00:00:00Z'),
            batch_no: 'PROD20260919-0001',
            reference_no: 'PROD20260919-0001',
            batch_status: 'Completed',
            complete_date: new Date('2026-12-02T12:00:00Z'),
            product_name: 'Vanilla Cup',
            product_rms: [{ rmId: 'rm-vanilla', takenQty: 40, uom: 'ML', unitRate: 1.1596 }]
          }
        ];
      }
      return [];
    });

    const result = await computeRmStockCore({ period: 'all' });
    const vanilla = result.materials.find(m => m.code === 'RM-00149');
    expect(vanilla.periodOutQty).toBeCloseTo(90, 4);
    expect(vanilla.currentStock).toBeCloseTo(9910, 4);

    const adjRm = result.materials.find(m => m.code === 'RM-00114');
    expect(adjRm.periodOutQty).toBeCloseTo(1, 4);
    expect(adjRm.currentStock).toBeCloseTo(9, 4);
    const adjTx = adjRm.transactions.find(t => t.type === 'ADJUSTMENT_SUB');
    expect(adjTx).toMatchObject({ rate: 25, amount: 25 });
  });

  it('computes Purchased, Consumed, and Available Excl. Tax + GST = Total cleanly for taxed POs', async () => {
    prisma.rawMaterial.findMany.mockResolvedValue([
      {
        id: 'rm-sugar',
        code: 'RM-00002',
        name: 'SUGAR WHITE',
        unitId: 'kg',
        openingStock: 0,
        currentStock: 205,
        ratePerUnit: 57.15,
        alertLevel: 0,
        category: { name: 'Sweeteners' },
        uoms: []
      }
    ]);
    prisma.rawMaterialPO.findMany.mockResolvedValue([
      {
        id: 'po-34',
        referenceNo: 'PO-000034',
        status: 'APPROVED',
        createdAt: new Date('2026-11-30T10:00:00Z'),
        supplier: { id: 's1', name: 'VIJAYA & COMPANY' },
        grnReceives: [{ id: 'g-34' }],
        items: [{ id: 'rm-sugar', quantity: 200, unitPrice: 57.145, subtotal: 11429, gstApplicable: true, gstPercentage: 5 }]
      },
      {
        id: 'po-12',
        referenceNo: 'PO-000012',
        status: 'APPROVED',
        createdAt: new Date('2026-09-24T10:00:00Z'),
        supplier: { id: 's1', name: 'VIJAYA & COMPANY' },
        grnReceives: [{ id: 'g-12' }],
        items: [{ id: 'rm-sugar', quantity: 150, unitPrice: 51.81, subtotal: 7771.5, gstApplicable: true, gstPercentage: 5 }]
      }
    ]);
    prisma.gRNReceiveItem.findMany.mockResolvedValue([
      {
        id: 'gi-34', rmId: 'rm-sugar', rmName: 'SUGAR WHITE', actualReceivedQty: 200, expectedQty: 200,
        grn: { id: 'g-34', referenceNo: 'GRN-34', status: 'LAB_APPROVED', receivedDate: new Date('2026-11-30T10:05:00Z'), po: { id: 'po-34', referenceNo: 'PO-000034', supplier: { name: 'VIJAYA & COMPANY' } }, receiver: { name: 'Admin' }, inventoryBatches: [] }
      },
      {
        id: 'gi-12', rmId: 'rm-sugar', rmName: 'SUGAR WHITE', actualReceivedQty: 150, expectedQty: 150,
        grn: { id: 'g-12', referenceNo: 'GRN-12', status: 'LAB_APPROVED', receivedDate: new Date('2026-09-24T10:05:00Z'), po: { id: 'po-12', referenceNo: 'PO-000012', supplier: { name: 'VIJAYA & COMPANY' } }, receiver: { name: 'Admin' }, inventoryBatches: [] }
      }
    ]);
    prisma.productionBatchRMUsage.findMany.mockResolvedValue([
      {
        id: 'u-s1', rmId: 'rm-sugar', batchId: 'b-s1', status: 'CONSUMED', selectedUom: 'kg', requiredQty: 145, actualUsedQty: 145, unitCost: 51.81, totalCost: 7512.45,
        batch: { id: 'b-s1', referenceNo: 'PROD-S1', batchNo: 'PROD-S1', status: 'Completed', startDate: new Date('2026-10-10T00:00:00Z'), product: { name: 'Base Mix' } }
      }
    ]);
    prisma.rMStockAdjustment.findMany.mockResolvedValue([]);
    prisma.rMWasteItem.findMany.mockResolvedValue([]);
    prisma.purchaseReturn.findMany.mockResolvedValue([]);
    prisma.customerOrderItem.findMany.mockResolvedValue([]);
    prisma.$queryRawUnsafe.mockResolvedValue([]);

    const result = await computeRmStockCore({ period: 'all' });
    const sugar = result.materials.find(m => m.code === 'RM-00002');
    expect(sugar.currentStock).toBe(205);
    expect(sugar.valuationBreakdown.purchased).toEqual({ qty: 350, withoutTax: 19200.5, tax: 960.03, total: 20160.53 });
    expect(sugar.valuationBreakdown.consumed).toEqual({ qty: 145, withoutTax: 7512.45, tax: 375.63, total: 7888.08 });
    expect(sugar.valuationBreakdown.available).toEqual({ qty: 205, withoutTax: 11688.05, tax: 584.4, total: 12272.45 });
    expect(sugar.allPurchaseOrders.find((p) => p.poRef === 'PO-000034')).toMatchObject({ allocatedQty: 200, usedQty: 0, lineQty: 200 });
    expect(sugar.allPurchaseOrders.find((p) => p.poRef === 'PO-000012')).toMatchObject({ allocatedQty: 5, usedQty: 145, lineQty: 150 });
  });
});

