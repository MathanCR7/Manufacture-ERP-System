const prisma = require('../../src/database/prisma');
const mouldMasterController = require('../../src/modules/item-setup/mouldMaster.controller');
const bulkStorageUnitController = require('../../src/modules/item-setup/bulkStorageUnit.controller');
const iceCreamMouldController = require('../../src/modules/production/iceCreamMould.controller');
const StandardProductionController = require('../../src/modules/production/standardProduction.controller');

jest.mock('../../src/database/prisma', () => ({
  $executeRawUnsafe: jest.fn(),
  $queryRawUnsafe: jest.fn(),
  rawMaterial: {
    findMany: jest.fn()
  }
}));

function createRes() {
  const res = {
    statusCode: 200,
    body: null,
    status: jest.fn(function (code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function (data) {
      this.body = data;
      return this;
    })
  };
  return res;
}

describe('Mould Master & Bulk Storage Unit Controllers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('mouldMasterController.getAll runs single-statement DDL and returns moulds cleanly', async () => {
    const sampleMoulds = [
      { id: '1', mouldCode: 'SG-2006', mouldName: 'Egypt Small (SG 2006)', mouldCategory: '2000 Series', capacityMl: 18, cavityCount: 42, status: 'ACTIVE', specificationStatus: 'VERIFIED' },
      { id: '2', mouldCode: 'SG-3006', mouldName: 'Flat Stick (SG 3006)', mouldCategory: '3000 Series', capacityMl: 40, cavityCount: 50, status: 'ACTIVE', specificationStatus: 'VERIFIED' }
    ];

    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ count: 4 }])
      .mockResolvedValueOnce(sampleMoulds);

    const res = createRes();
    await mouldMasterController.getAll({ query: { all: '1' } }, res, jest.fn());

    // Every $executeRawUnsafe call should be a single statement (no semicolon-chained ALTER statements)
    for (const call of prisma.$executeRawUnsafe.mock.calls) {
      const sql = String(call[0] || '');
      expect(sql.includes('CREATE TABLE') && sql.includes('ALTER TABLE')).toBe(false);
    }

    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(2);
    expect(res.body[0].mouldCode).toBe('SG-2006');
  });

  test('mouldMasterController.getAll falls back to ice_cream_mould when production_moulds returns empty', async () => {
    const viewMoulds = [
      { id: 'v1', mouldCode: 'SG-8112', mouldName: 'Kulfi Small (SG 8112)', mouldCategory: '8000 Series', status: 'ACTIVE' }
    ];

    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(viewMoulds);

    const res = createRes();
    await mouldMasterController.getAll({ query: { all: '1' } }, res, jest.fn());

    expect(res.body).toHaveLength(1);
    expect(res.body[0].mouldCode).toBe('SG-8112');
    const secondQuerySql = String(prisma.$queryRawUnsafe.mock.calls[1][0]);
    expect(secondQuerySql).toContain('FROM "ice_cream_mould"');
  });

  test('bulkStorageUnitController.getAll runs single-statement DDL and returns all active bulk units', async () => {
    const sampleUnits = [
      { id: 'b1', unitCode: 'BLK-1000ML', unitName: 'Liter (1,000 ml)', unitType: 'Liter', capacityMl: 1000, status: 'ACTIVE' },
      { id: 'b2', unitCode: 'BLK-2000ML', unitName: 'Gallon (2,000 ml)', unitType: 'Gallon', capacityMl: 2000, status: 'ACTIVE' },
      { id: 'b3', unitCode: 'BLK-5000ML', unitName: 'Tub (5 Litres)', unitType: 'Tub', capacityMl: 5000, status: 'ACTIVE' },
      { id: 'b4', unitCode: 'BLK-20000ML', unitName: 'Can (20 Litres)', unitType: 'Can', capacityMl: 20000, status: 'ACTIVE' }
    ];

    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ count: 4 }])
      .mockResolvedValueOnce(sampleUnits);

    const res = createRes();
    await bulkStorageUnitController.getAll({ query: { all: '1' } }, res, jest.fn());

    for (const call of prisma.$executeRawUnsafe.mock.calls) {
      const sql = String(call[0] || '');
      expect(sql.includes('CREATE TABLE') && sql.includes('ALTER TABLE')).toBe(false);
    }

    expect(res.body).toHaveLength(4);
    expect(res.body.map(u => u.unitCode)).toEqual(['BLK-1000ML', 'BLK-2000ML', 'BLK-5000ML', 'BLK-20000ML']);
  });

  test('iceCreamMouldController.getMoulds selects literal dimensionSource instead of non-existent column', async () => {
    prisma.$queryRawUnsafe.mockResolvedValueOnce([
      { id: 'm1', mouldCode: 'SG-2006', mouldName: 'Egypt Small (SG 2006)', dimensionSource: 'SPECIFICATION' }
    ]);

    const res = createRes();
    await iceCreamMouldController.getMoulds({ query: {} }, res, jest.fn());

    const executedSql = String(prisma.$queryRawUnsafe.mock.calls[0][0]);
    expect(executedSql).toContain("'SPECIFICATION' AS \"dimensionSource\"");
    expect(res.body).toHaveLength(1);
  });

  test('standardProductionController.getMoulds returns grouped & normalized moulds with parameterized category filter', async () => {
    prisma.$queryRawUnsafe.mockResolvedValueOnce([
      {
        id: 'm1',
        mould_code: 'SG-8112',
        mould_name: 'Kulfi Small (SG 8112)',
        mould_category: '8000 Series',
        model_number: 'SG-8112',
        capacity_ml: 50,
        cavity_count: 42,
        total_nominal_capacity_ml: 2100,
        specification_status: 'VERIFIED',
        status: 'ACTIVE',
        linked_raw_materials: [{ rmCode: 'RM-00120', rmName: 'STICK 144 MM', quantityPerUnit: 1 }]
      }
    ]);

    const res = createRes();
    await StandardProductionController.getMoulds({ query: { all: '1', category: '8000 Series' } }, res, jest.fn());

    expect(prisma.$queryRawUnsafe).toHaveBeenCalledWith(expect.any(String), '8000 Series');
    expect(res.body.success).toBe(true);
    expect(res.body.total).toBe(1);
    expect(res.body.moulds[0].mouldCode).toBe('SG-8112');
    expect(res.body.moulds[0].mould_code).toBe('SG-8112');
    expect(res.body.moulds[0].linkedRawMaterials).toHaveLength(1);
  });

  test('seedIceCreamMoulds never deletes custom moulds or overwrites existing mould edits on deploy', async () => {
    const { seedIceCreamMoulds } = require('../../src/database/migrations/seed_ice_cream_moulds');
    const fakeDb = {
      $executeRawUnsafe: jest.fn().mockResolvedValue(1)
    };

    await seedIceCreamMoulds(fakeDb);

    const sqlStatements = fakeDb.$executeRawUnsafe.mock.calls.map((c) => String(c[0] || ''));
    expect(sqlStatements.length).toBeGreaterThan(0);
    for (const sql of sqlStatements) {
      expect(/\bDELETE\b/i.test(sql)).toBe(false);
      expect(/DO\s+UPDATE/i.test(sql)).toBe(false);
    }
  });
});
