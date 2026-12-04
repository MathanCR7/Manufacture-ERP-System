const fs = require('fs');
const path = require('path');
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
  },
  productionMould: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn()
  },
  bulkStorageUnit: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn()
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

describe('Mould Master & Bulk Storage Unit Controllers (Prisma-managed, Zero Seed Data)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('mouldMasterController.getAll uses Prisma productionMould and returns all moulds including custom moulds', async () => {
    const sampleMoulds = [
      { id: '1', mouldCode: 'SG-2006', mouldName: 'Egypt Small (SG 2006)', mouldCategory: '2000 Series', capacityMl: 18, cavityCount: 42, status: 'ACTIVE', specificationStatus: 'VERIFIED', totalSetsInPlant: 10 },
      { id: '2', mouldCode: 'SG-3006', mouldName: 'Flat Stick (SG 3006)', mouldCategory: '3000 Series', capacityMl: 40, cavityCount: 50, status: 'ACTIVE', specificationStatus: 'VERIFIED', totalSetsInPlant: 10 },
      { id: '3', mouldCode: 'SG-8112', mouldName: 'Kulfi Small (SG 8112)', mouldCategory: '8000 Series', capacityMl: 50, cavityCount: 42, status: 'ACTIVE', specificationStatus: 'VERIFIED', totalSetsInPlant: 10 },
      { id: '4', mouldCode: 'SG-8115', mouldName: 'Kulfi Large (SG 8115)', mouldCategory: '8000 Series', capacityMl: 70, cavityCount: 42, status: 'ACTIVE', specificationStatus: 'VERIFIED', totalSetsInPlant: 10 },
      { id: '5', mouldCode: 'SG-6016', mouldName: 'Large Flat Stick', mouldCategory: 'Custom', capacityMl: 72, cavityCount: 36, status: 'ACTIVE', specificationStatus: 'VERIFIED', totalSetsInPlant: 5 }
    ];

    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.productionMould.findMany.mockResolvedValueOnce(sampleMoulds);

    const res = createRes();
    await mouldMasterController.getAll({ query: { all: '1' } }, res, jest.fn());

    for (const call of prisma.$executeRawUnsafe.mock.calls) {
      const sql = String(call[0] || '');
      expect(sql.includes('CREATE TABLE') && sql.includes('ALTER TABLE')).toBe(false);
      expect(/INSERT\s+INTO/i.test(sql)).toBe(false);
    }

    expect(prisma.productionMould.findMany).toHaveBeenCalledTimes(1);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(5);
    expect(res.body.map(m => m.mouldCode)).toContain('SG-6016');
  });

  test('mouldMasterController.create stores new mould without writing generated column totalNominalCapacityMl', async () => {
    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.productionMould.findFirst.mockResolvedValueOnce(null);
    prisma.productionMould.create.mockResolvedValueOnce({
      id: 'm-new',
      mouldCode: 'SG-6016',
      mouldName: 'Large Flat Stick',
      mouldCategory: '6000 Series',
      capacityMl: 72,
      cavityCount: 36,
      totalNominalCapacityMl: 2592,
      status: 'ACTIVE',
      totalSetsInPlant: 5,
      linkedRawMaterials: []
    });

    const res = createRes();
    await mouldMasterController.create(
      { body: { mouldCode: 'SG-6016', mouldName: 'Large Flat Stick', mouldCategory: '6000 Series', capacityMl: 72, cavityCount: 36, totalSetsInPlant: 5 } },
      res,
      jest.fn()
    );

    expect(res.statusCode).toBe(201);
    expect(prisma.productionMould.create).toHaveBeenCalledTimes(1);
    const createPayload = prisma.productionMould.create.mock.calls[0][0].data;
    expect(createPayload).not.toHaveProperty('totalNominalCapacityMl');
    expect(createPayload.mouldCategory).toBe('6000 Series');
    expect(res.body.mouldCode).toBe('SG-6016');
    expect(res.body.totalNominalCapacityMl).toBe(2592);
  });

  test('mouldMasterController.update updates capacityMl, cavityCount, and 6000 Series without writing generated column', async () => {
    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.productionMould.findFirst.mockResolvedValueOnce({
      id: '11111111-1111-1111-1111-111111111111',
      mouldCode: 'SG-6016',
      mouldName: 'Large Flat Stick',
      mouldCategory: 'Custom',
      capacityMl: 72,
      cavityCount: 36
    });
    prisma.productionMould.update.mockResolvedValueOnce({
      id: '11111111-1111-1111-1111-111111111111',
      mouldCode: 'SG-6016',
      mouldName: 'Large Flat Stick',
      mouldCategory: '6000 Series',
      capacityMl: 80,
      cavityCount: 40,
      totalNominalCapacityMl: 3200,
      status: 'ACTIVE',
      totalSetsInPlant: 5,
      linkedRawMaterials: []
    });

    const res = createRes();
    await mouldMasterController.update(
      {
        params: { id: '11111111-1111-1111-1111-111111111111' },
        body: { mouldCategory: '6000 Series', capacityMl: 80, cavityCount: 40, totalSetsInPlant: 5 }
      },
      res,
      jest.fn()
    );

    expect(prisma.productionMould.update).toHaveBeenCalledTimes(1);
    const updateData = prisma.productionMould.update.mock.calls[0][0].data;
    expect(updateData).not.toHaveProperty('totalNominalCapacityMl');
    expect(updateData.mouldCategory).toBe('6000 Series');
    expect(updateData.capacityMl).toBe(80);
    expect(updateData.cavityCount).toBe(40);
    expect(res.body.mouldCategory).toBe('6000 Series');
    expect(res.body.totalNominalCapacityMl).toBe(3200);
  });

  test('mouldMasterController.getAll falls back to ice_cream_mould view when production_moulds is empty', async () => {
    const viewMoulds = [
      { id: 'v1', mouldCode: 'SG-8112', mouldName: 'Kulfi Small (SG 8112)', mouldCategory: '8000 Series', status: 'ACTIVE', capacityMl: 50, cavityCount: 42 }
    ];

    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.productionMould.findMany.mockResolvedValueOnce([]);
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

  test('bulkStorageUnitController.getAll uses Prisma bulkStorageUnit with zero hardcoded seeding', async () => {
    const sampleUnits = [
      { id: 'b1', unitCode: 'BLK-1000ML', unitName: 'Liter (1,000 ml)', unitType: 'Liter', capacityMl: 1000, nominalVolumeLtr: 1, status: 'ACTIVE' },
      { id: 'b2', unitCode: 'BLK-2000ML', unitName: 'Gallon (2,000 ml)', unitType: 'Gallon', capacityMl: 2000, nominalVolumeLtr: 2, status: 'ACTIVE' },
      { id: 'b3', unitCode: 'BLK-5000ML', unitName: 'Tub (5 Litres)', unitType: 'Tub', capacityMl: 5000, nominalVolumeLtr: 5, status: 'ACTIVE' },
      { id: 'b4', unitCode: 'BLK-20000ML', unitName: 'Can (20 Litres)', unitType: 'Can', capacityMl: 20000, nominalVolumeLtr: 20, status: 'ACTIVE' }
    ];

    prisma.$executeRawUnsafe.mockResolvedValue(0);
    prisma.bulkStorageUnit.findMany.mockResolvedValueOnce(sampleUnits);

    const res = createRes();
    await bulkStorageUnitController.getAll({ query: { all: '1' } }, res, jest.fn());

    for (const call of prisma.$executeRawUnsafe.mock.calls) {
      const sql = String(call[0] || '');
      expect(sql.includes('CREATE TABLE') && sql.includes('ALTER TABLE')).toBe(false);
      expect(/INSERT\s+INTO/i.test(sql)).toBe(false);
    }

    expect(prisma.bulkStorageUnit.findMany).toHaveBeenCalledTimes(1);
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

  test('schema migration SQL, redesign migration, and removed seeding scripts contain zero seed inserts or deletes', async () => {
    const redesignPath = path.resolve(__dirname, '../../src/database/migrations/ensure_production_batches_redesign_schema.js');
    const redesignSource = fs.readFileSync(redesignPath, 'utf8');
    expect(redesignSource.includes('seed_ice_cream_moulds')).toBe(false);
    expect(/INSERT\s+INTO\s+"?(?:production_moulds|ice_cream_moulds)"?/i.test(redesignSource)).toBe(false);
    expect(/\bDELETE\s+FROM\s+"?(?:production_moulds|ice_cream_moulds)"?/i.test(redesignSource)).toBe(false);

    const removedSeedScripts = [
      '../../src/database/prisma/seed.js',
      '../../src/database/migrations/seed_ice_cream_moulds.js',
      '../../src/database/migrations/seed_master_prompt_moulds.js',
      '../../src/scripts/seed_sales_engine.js'
    ];
    for (const relPath of removedSeedScripts) {
      expect(fs.existsSync(path.resolve(__dirname, relPath))).toBe(false);
    }

    const sqlFile = fs.readFileSync(
      path.resolve(__dirname, '../../src/database/migrations/seed_mould_and_bulk_data.sql'),
      'utf8'
    );
    expect(/INSERT\s+INTO/i.test(sqlFile)).toBe(false);
  });
});
