jest.mock('../../src/database/prisma', () => ({
  rawMaterial: { findMany: jest.fn(), findFirst: jest.fn() },
  inventoryBatch: { findMany: jest.fn(), count: jest.fn() },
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
const {
  computeFefoStockReport,
  getFefoStock
} = require('../../src/modules/rawmaterial/rawmaterial.controller');

const daysFromNow = (days) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d;
};

describe('RM Expiry & FEFO Stock Report (computeFefoStockReport & getFefoStock)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const sampleRawMaterials = [
    {
      id: 'rm-milk',
      code: 'RM-00001',
      name: 'MILK RAW',
      unitId: 'liter',
      currentStock: 160,
      ratePerUnit: 52,
      category: { name: 'Pre Mix Ingredients' },
      uoms: []
    },
    {
      id: 'rm-sugar',
      code: 'RM-00002',
      name: 'SUGAR',
      unitId: 'Kg',
      currentStock: 75,
      ratePerUnit: 40,
      category: { name: 'Sweeteners' },
      uoms: []
    },
    {
      id: 'rm-cocoa',
      code: 'RM-00003',
      name: 'COCOA POWDER',
      unitId: 'Kg',
      currentStock: 15,
      ratePerUnit: 200,
      category: { name: 'Powders' },
      uoms: []
    },
    {
      id: 'rm-pack',
      code: 'RM-00004',
      name: 'BOX CARTON',
      unitId: 'Pcs',
      currentStock: 100,
      ratePerUnit: 10,
      category: { name: 'Packing' },
      uoms: []
    }
  ];

  const buildSampleBatches = () => [
    {
      id: 'batch-milk-004-depleted',
      batchNumber: 'BATCH-MILKRAW-004',
      rawMaterialId: 'rm-milk',
      rawMaterialName: 'MILK RAW',
      status: 'DEPLETED',
      netQty: 0,
      receivedQty: 40,
      sampleQty: 0,
      wastedQty: 0,
      mfgBatchNo: 'BATCH - 000',
      mfgDate: new Date('2026-11-27T00:00:00Z'),
      expiryDate: daysFromNow(-10),
      storageLocation: 'Cold Storage A',
      weight: '40 Kg',
      createdAt: new Date('2026-11-27T00:00:00Z'),
      uom: { abbreviation: 'liter', name: 'Liter' },
      po: {
        id: 'po-33',
        referenceNo: 'PO-000033',
        createdAt: new Date('2026-11-26T00:00:00Z'),
        supplier: { name: 'SUP A' },
        items: []
      },
      grn: {
        id: 'grn-50',
        referenceNo: 'GRN-000050',
        receivedDate: new Date('2026-11-27T00:00:00Z'),
        items: [],
        isExempt: true
      }
    },
    {
      id: 'batch-zero-qty-active-status',
      batchNumber: 'BATCH-ZERO-001',
      rawMaterialId: 'rm-milk',
      rawMaterialName: 'MILK RAW',
      status: 'ACTIVE',
      netQty: 0,
      receivedQty: 20,
      sampleQty: 0,
      wastedQty: 0,
      expiryDate: daysFromNow(-3),
      createdAt: new Date('2026-11-28T00:00:00Z'),
      uom: { abbreviation: 'liter', name: 'Liter' },
      po: null,
      grn: null
    },
    {
      id: 'batch-milk-003-upcoming',
      batchNumber: 'BATCH-MILKRAW-003',
      rawMaterialId: 'rm-milk',
      rawMaterialName: 'MILK RAW',
      status: 'ACTIVE',
      netQty: 160,
      receivedQty: 200,
      sampleQty: 5,
      wastedQty: 10,
      mfgBatchNo: 'MFG-MILK-003',
      mfgDate: new Date('2026-12-01T00:00:00Z'),
      expiryDate: daysFromNow(12),
      storageLocation: 'Chiller 1',
      weight: '160 Kg',
      createdAt: new Date('2026-12-01T00:00:00Z'),
      uom: { abbreviation: 'liter', name: 'Liter' },
      po: {
        id: 'po-40',
        referenceNo: 'PO-000040',
        createdAt: new Date('2026-11-30T00:00:00Z'),
        supplier: { name: 'Dairy Co' },
        items: [{ id: 'rm-milk', rmId: 'rm-milk', unitPrice: 54 }]
      },
      grn: {
        id: 'grn-58',
        referenceNo: 'GRN-000058',
        receivedDate: new Date('2026-12-01T00:00:00Z'),
        items: [],
        isExempt: true
      }
    },
    {
      id: 'batch-today',
      batchNumber: 'BATCH-TODAY-001',
      rawMaterialId: 'rm-sugar',
      rawMaterialName: 'SUGAR',
      status: 'ACTIVE',
      netQty: 25,
      receivedQty: 25,
      sampleQty: 0,
      wastedQty: 0,
      expiryDate: daysFromNow(0),
      createdAt: new Date('2026-12-02T00:00:00Z'),
      uom: { abbreviation: 'Kg', name: 'Kilogram' },
      po: null,
      grn: null
    },
    {
      id: 'batch-safe',
      batchNumber: 'BATCH-SAFE-001',
      rawMaterialId: 'rm-sugar',
      rawMaterialName: 'SUGAR',
      status: 'ACTIVE',
      netQty: 50,
      receivedQty: 50,
      sampleQty: 0,
      wastedQty: 0,
      expiryDate: daysFromNow(90),
      createdAt: new Date('2026-12-02T00:00:00Z'),
      uom: { abbreviation: 'Kg', name: 'Kilogram' },
      po: null,
      grn: null
    },
    {
      id: 'batch-expired-with-stock',
      batchNumber: 'BATCH-EXP-HOLD',
      rawMaterialId: 'rm-cocoa',
      rawMaterialName: 'COCOA POWDER',
      status: 'ACTIVE',
      netQty: 15,
      receivedQty: 20,
      sampleQty: 0,
      wastedQty: 0,
      expiryDate: daysFromNow(-5),
      createdAt: new Date('2026-11-15T00:00:00Z'),
      uom: { abbreviation: 'Kg', name: 'Kilogram' },
      po: null,
      grn: null
    },
    {
      id: 'batch-no-expiry',
      batchNumber: 'BATCH-NOEXP-001',
      rawMaterialId: 'rm-pack',
      rawMaterialName: 'BOX CARTON',
      status: 'ACTIVE',
      netQty: 100,
      receivedQty: 100,
      sampleQty: 0,
      wastedQty: 0,
      expiryDate: null,
      createdAt: new Date('2026-12-03T00:00:00Z'),
      uom: { abbreviation: 'Pcs', name: 'Pieces' },
      po: null,
      grn: null
    }
  ];

  const filterBatchesByWhere = (batches, where) => {
    if (!where) return batches;
    return batches.filter((b) => {
      const qty = Number(b.netQty || 0);
      const st = String(b.status || '').toUpperCase();
      if (where.netQty?.gt !== undefined && !(qty > where.netQty.gt)) return false;
      if (where.status?.notIn && where.status.notIn.includes(st)) return false;
      return true;
    });
  };

  const makeMockDb = (batches, { simulatePrismaWhere = true } = {}) => ({
    rawMaterial: {
      findMany: jest.fn().mockResolvedValue(sampleRawMaterials),
      findFirst: jest.fn().mockResolvedValue(null)
    },
    inventoryBatch: {
      findMany: jest.fn().mockImplementation(async (args) => (
        simulatePrismaWhere ? filterBatchesByWhere(batches, args?.where) : batches
      )),
      count: jest.fn().mockImplementation(async () => (
        batches.filter((b) => (
          Number(b.netQty || 0) <= 0.0001 ||
          ['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED'].includes(String(b.status || '').toUpperCase())
        )).length
      ))
    }
  });

  test('excludes DEPLETED and zero-qty batches (e.g., BATCH-MILKRAW-004) from batches and summary while reporting excludedDepletedCount', async () => {
    const db = makeMockDb(buildSampleBatches());
    const result = await computeFefoStockReport({ status: 'ALL' }, db);

    const returnedNumbers = result.batches.map((b) => b.batchNumber);
    expect(returnedNumbers).not.toContain('BATCH-MILKRAW-004');
    expect(returnedNumbers).not.toContain('BATCH-ZERO-001');
    expect(returnedNumbers).toHaveLength(5);

    expect(result.summary.totalBatches).toBe(5);
    expect(result.summary.excludedDepletedCount).toBe(2);
    expect(result.summary.totalExpiredBatches).toBe(1);
    expect(result.summary.totalExpiringSoonBatches).toBe(2);
    expect(result.summary.totalSafeBatches).toBe(1);
    expect(result.summary.totalUpcomingBatches).toBe(3);
    expect(result.summary.totalNoExpiryBatches).toBe(1);
  });

  test('computes usedQty, ratePerUnit, batchValue, and classifies daysRemaining === 0 as EXPIRING_SOON', async () => {
    const db = makeMockDb(buildSampleBatches());
    const result = await computeFefoStockReport({ status: 'ALL' }, db);

    const milk003 = result.batches.find((b) => b.batchNumber === 'BATCH-MILKRAW-003');
    expect(milk003).toBeDefined();
    expect(milk003.netQty).toBe(160);
    expect(milk003.usedQty).toBe(25); // receivedQty 200 - sampleQty 5 - netQty 160 - wastedQty 10
    expect(milk003.ratePerUnit).toBe(52);
    expect(milk003.batchValue).toBeCloseTo(160 * 52, 2);
    expect(milk003.uom).toBe('liter');
    expect(milk003.healthStatus).toBe('EXPIRING_SOON');
    expect(milk003.poReferenceNo).toBe('PO-000040');
    expect(milk003.grnReferenceNo).toBe('GRN-000058');
    expect(milk003.supplierName).toBe('Dairy Co');

    const todayBatch = result.batches.find((b) => b.batchNumber === 'BATCH-TODAY-001');
    expect(todayBatch).toBeDefined();
    expect(todayBatch.daysRemaining).toBe(0);
    expect(todayBatch.healthStatus).toBe('EXPIRING_SOON');

    const expiredHold = result.batches.find((b) => b.batchNumber === 'BATCH-EXP-HOLD');
    expect(expiredHold.healthStatus).toBe('EXPIRED');

    const safeBatch = result.batches.find((b) => b.batchNumber === 'BATCH-SAFE-001');
    expect(safeBatch.healthStatus).toBe('SAFE');

    const noExpBatch = result.batches.find((b) => b.batchNumber === 'BATCH-NOEXP-001');
    expect(noExpBatch.healthStatus).toBe('NO_EXPIRY');
  });

  test('status=UPCOMING returns only active non-expired upcoming batches (EXPIRING_SOON + SAFE)', async () => {
    const db = makeMockDb(buildSampleBatches());
    const result = await computeFefoStockReport({ status: 'UPCOMING' }, db);

    const numbers = result.batches.map((b) => b.batchNumber);
    expect(numbers).toEqual(
      expect.arrayContaining(['BATCH-TODAY-001', 'BATCH-MILKRAW-003', 'BATCH-SAFE-001'])
    );
    expect(numbers).not.toContain('BATCH-EXP-HOLD');
    expect(numbers).not.toContain('BATCH-NOEXP-001');
    expect(numbers).not.toContain('BATCH-MILKRAW-004');
    expect(numbers).toHaveLength(3);
  });

  test('getFefoStock HTTP handler responds with { summary, batches } from computeFefoStockReport', async () => {
    const sample = buildSampleBatches();
    prisma.rawMaterial.findMany.mockResolvedValue(sampleRawMaterials);
    prisma.inventoryBatch.findMany.mockImplementation(async (args) => filterBatchesByWhere(sample, args?.where));
    prisma.inventoryBatch.count.mockResolvedValue(2);

    const req = { query: { status: 'UPCOMING' } };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const next = jest.fn();

    await getFefoStock(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledTimes(1);
    const payload = res.json.mock.calls[0][0];
    expect(payload.batches).toHaveLength(3);
    expect(payload.summary.totalUpcomingBatches).toBe(3);
  });
});
