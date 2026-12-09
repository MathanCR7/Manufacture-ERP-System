const { resolveConversionFactorForPair } = require('../../src/utils/rmUomNormalize');

// Mock Prisma before requiring controllers/services
const mockPrisma = {
  rawMaterial: {
    findFirst: jest.fn(),
    findMany: jest.fn()
  },
  rawMaterialPO: { findMany: jest.fn() },
  gRNReceiveItem: { findMany: jest.fn() },
  inventoryBatch: { findMany: jest.fn() },
  gRNLabTestResult: { findMany: jest.fn() },
  rMStockAdjustment: { findMany: jest.fn() },
  rMWasteItem: { findMany: jest.fn() },
  productionBatchRMUsage: { findMany: jest.fn() },
  productBOM: { findMany: jest.fn() },
  purchaseReturn: { findMany: jest.fn() },
  customerOrderItem: { findMany: jest.fn() },
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn()
};

jest.mock('../../src/database/prisma', () => mockPrisma);

const { getMaterialHistory } = require('../../src/modules/rawmaterial/rawmaterial.controller');
const {
  deductDayProductRawMaterials,
  syncCompletedStep3RmUsageForBatch
} = require('../../src/modules/production/services/standardProductionDay.service');

const mockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status: jest.fn(function (code) {
      this.statusCode = code;
      return this;
    }),
    json: jest.fn(function (payload) {
      this.body = payload;
      return this;
    })
  };
  return res;
};

describe('RM History Audit & Step-3 Production Usage Sync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.rawMaterialPO.findMany.mockResolvedValue([]);
    mockPrisma.gRNReceiveItem.findMany.mockResolvedValue([]);
    mockPrisma.inventoryBatch.findMany.mockResolvedValue([]);
    mockPrisma.gRNLabTestResult.findMany.mockResolvedValue([]);
    mockPrisma.rMStockAdjustment.findMany.mockResolvedValue([]);
    mockPrisma.rMWasteItem.findMany.mockResolvedValue([]);
    mockPrisma.purchaseReturn.findMany.mockResolvedValue([]);
    mockPrisma.productBOM.findMany.mockResolvedValue([]);
    mockPrisma.customerOrderItem.findMany.mockResolvedValue([]);
    mockPrisma.rawMaterial.findMany.mockResolvedValue([]);
    mockPrisma.$executeRawUnsafe.mockResolvedValue(1);
  });

  test('resolveConversionFactorForPair returns 1 for same-scale count aliases like pcs vs Nos', () => {
    const rmNos = { id: 'rm-121', unitId: 'Nos', alternateUom: null, conversionFactor: 1 };
    expect(resolveConversionFactorForPair(rmNos, 'pcs', 1)).toBe(1);
    expect(resolveConversionFactorForPair(rmNos, 'Nos', 1)).toBe(1);

    const rmKg = { id: 'rm-kg', unitId: 'kg', alternateUom: 'gm', conversionFactor: 1000 };
    expect(resolveConversionFactorForPair(rmKg, 'gm', 1)).toBe(1000);

    const rmBox = { id: 'rm-box', unitId: 'Nos', alternateUom: 'Box', conversionFactor: 24 };
    expect(resolveConversionFactorForPair(rmBox, 'Box', null)).toBe(24);
  });

  test('getMaterialHistory returns full Step-3 multi-day consumption without batchId collapse or double-counting', async () => {
    const rmId = '4f823044-38ac-4d48-8761-de9bcb3caf5e';
    mockPrisma.rawMaterial.findFirst.mockResolvedValue({
      id: rmId,
      code: 'RM-00121',
      name: 'GALLON BOX 4LTR',
      unitId: 'Nos',
      hasAlternateUom: false,
      alternateUom: null,
      conversionFactor: 1,
      currentStock: 428.2,
      ratePerUnit: 14.9,
      alertLevel: 50,
      openingStock: 0,
      category: { id: 'cat-1', name: 'Packing Items', code: 'PK' },
      uoms: []
    });

    mockPrisma.inventoryBatch.findMany.mockResolvedValue([
      {
        id: 'lot-1',
        batchNumber: 'BATCH-GALLONBOX4LTR-001',
        receivedQty: 400,
        netQty: 28.2,
        rate: 14.7,
        createdAt: new Date('2026-08-20T10:00:00Z'),
        po: { supplier: { name: 'Box Supplier' }, referenceNo: 'PO-000009' }
      },
      {
        id: 'lot-2',
        batchNumber: 'BATCH-GALLONBOX4LTR-002',
        receivedQty: 400,
        netQty: 400,
        rate: 14.9,
        createdAt: new Date('2026-10-15T10:00:00Z'),
        po: { supplier: { name: 'Box Supplier' }, referenceNo: 'PO-000044' }
      }
    ]);

    // Legacy partial production_batch_rm_usage (missing earlier days, plus duplicate batch rows & bogus pcs factor 1000)
    mockPrisma.productionBatchRMUsage.findMany.mockResolvedValue([
      {
        id: 'u-b4-d2',
        batchId: 'b4',
        rmId,
        requiredQty: 12,
        actualUsedQty: 12,
        unitCost: 14.7,
        totalCost: 176.4,
        status: 'CONSUMED',
        selectedUom: 'pcs',
        inputQty: 12,
        conversionFactorUsed: 1000,
        internalBatchNo: 'BATCH-GALLONBOX4LTR-001',
        batch: {
          id: 'b4',
          batchNo: 'PROD20261127-0001',
          referenceNo: 'PROD20261127-0001',
          status: 'Completed',
          startDate: new Date('2026-11-27T00:00:00Z'),
          completedAt: new Date('2026-11-29T00:00:00Z'),
          product: { id: 'p-k107', name: 'Chocoalte Chip', code: 'K107' }
        }
      },
      {
        id: 'u-b1-d4-a',
        batchId: 'b1',
        rmId,
        requiredQty: 34,
        actualUsedQty: 34,
        unitCost: 14.7,
        totalCost: 499.8,
        status: 'CONSUMED',
        selectedUom: 'Nos',
        inputQty: 34,
        conversionFactorUsed: 1,
        internalBatchNo: 'BATCH-GALLONBOX4LTR-001',
        batch: {
          id: 'b1',
          batchNo: 'PROD20260823-0001',
          referenceNo: 'PROD20260823-0001',
          status: 'Completed',
          startDate: new Date('2026-08-23T00:00:00Z'),
          completedAt: new Date('2026-08-26T00:00:00Z'),
          product: { id: 'p-k105', name: 'Malai Badam', code: 'K105' }
        }
      },
      {
        id: 'u-b1-d4-b',
        batchId: 'b1',
        rmId,
        requiredQty: 26,
        actualUsedQty: 26,
        unitCost: 14.7,
        totalCost: 382.2,
        status: 'CONSUMED',
        selectedUom: 'Nos',
        inputQty: 26,
        conversionFactorUsed: 1,
        internalBatchNo: 'BATCH-GALLONBOX4LTR-001',
        batch: {
          id: 'b1',
          batchNo: 'PROD20260823-0001',
          referenceNo: 'PROD20260823-0001',
          status: 'Completed',
          startDate: new Date('2026-08-23T00:00:00Z'),
          completedAt: new Date('2026-08-26T00:00:00Z'),
          product: { id: 'p-k105', name: 'Malai Badam', code: 'K105' }
        }
      }
    ]);

    const makeAlloc = (id, batchId, refNo, dayNo, dayDate, prodName, qty, lotCost) => ({
      id,
      batch_id: batchId,
      day_no: dayNo,
      product_id: `prod-${prodName}`,
      batch_no: refNo,
      reference_no: refNo,
      batch_status: 'Completed',
      approval_status: 'APPROVED',
      cancelled_at: null,
      deleted_at: null,
      start_date: new Date('2026-08-23T00:00:00Z'),
      started_at: null,
      created_at: new Date('2026-08-23T00:00:00Z'),
      complete_date: new Date(dayDate),
      completed_at: new Date(dayDate),
      day_status: 'COMPLETED',
      day_production_date: new Date(dayDate),
      day_label: `Day ${dayNo}`,
      product_name: prodName,
      product_code: 'BG101',
      product_rms: [
        {
          rmId,
          uom: 'pcs',
          takenQty: qty,
          baseRate: 14.7,
          allocatedBatches: [
            { lotNumber: 'BATCH-GALLONBOX4LTR-001', allocatedQty: qty, unitRate: 14.7, allocatedAmount: lotCost }
          ]
        }
      ]
    });

    mockPrisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batch_rm_line')) return [];
      if (sql.includes('FROM production_batch_allocation pa')) {
        // Total = 93.5 + 50.3 + 97 + 131 = 371.8 across 4 batches (multi-day, multi-product)
        return [
          makeAlloc('pa-1', 'b1', 'PROD20260823-0001', 1, '2026-08-23', 'VANILLA', 7, 98),
          makeAlloc('pa-2', 'b1', 'PROD20260823-0001', 1, '2026-08-23', 'STRAWBERRY', 8, 112),
          makeAlloc('pa-3', 'b1', 'PROD20260823-0001', 2, '2026-08-24', 'Mango', 5, 73.5),
          makeAlloc('pa-4', 'b1', 'PROD20260823-0001', 2, '2026-08-24', 'Blueberry', 2.5, 36.75),
          makeAlloc('pa-5', 'b1', 'PROD20260823-0001', 3, '2026-08-25', 'STRAWBERRY', 11, 154),
          makeAlloc('pa-6', 'b1', 'PROD20260823-0001', 4, '2026-08-26', 'VANILLA', 34, 499.8),
          makeAlloc('pa-7', 'b1', 'PROD20260823-0001', 4, '2026-08-26', 'STRAWBERRY', 26, 382.2),
          makeAlloc('pa-8', 'b2', 'PROD20260919-0001', 1, '2026-09-19', 'VANILLA', 23.4, 327.6),
          makeAlloc('pa-9', 'b2', 'PROD20260919-0001', 1, '2026-09-19', 'Strawberry', 26.9, 395.43),
          makeAlloc('pa-10', 'b3', 'PROD20261017-0001', 1, '2026-10-17', 'VANILLA', 81, 1134),
          makeAlloc('pa-11', 'b3', 'PROD20261017-0001', 2, '2026-10-18', 'VANILLA', 16, 235.2),
          makeAlloc('pa-12', 'b4', 'PROD20261127-0001', 1, '2026-11-27', 'VANILLA', 119, 1753.8),
          makeAlloc('pa-13', 'b4', 'PROD20261127-0001', 2, '2026-11-29', 'STRAWBERRY', 12, 176.4)
        ];
      }
      return [];
    });

    const req = { params: { id: rmId } };
    const res = mockRes();
    const next = jest.fn((e) => { throw e; });

    await getMaterialHistory(req, res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body.summary.totalConsumedQty).toBe(371.8);
    expect(res.body.summary.totalConsumedCost).toBe(5378.68);
    expect(res.body.summary.completedBatchCount).toBe(13);
    expect(res.body.summary.inProgressBatchCount).toBe(0);
    expect(res.body.productionUsages).toHaveLength(13);
    // Latest issue should be Day 2 STRAWBERRY on PROD20261127-0001
    expect(res.body.productionUsages[0].batchNumber).toBe('PROD20261127-0001');
    expect(res.body.productionUsages[0].productOnlyName).toBe('STRAWBERRY');
    expect(res.body.productionUsages[0].dayLabel).toBe('Day 2');
    // Alternate UOM display must remain null when RM has no alternateUom configured
    expect(res.body.productionUsages.every(u => u.altActualUsedQty === null)).toBe(true);
    // Timeline metadata must carry actualUsedQty summing to exact 371.8
    const timelineUsageSum = res.body.timeline
      .filter(ev => ev.type === 'PRODUCTION_USAGE')
      .reduce((s, ev) => s + Number(ev.metadata?.actualUsedQty || 0), 0);
    expect(Number(timelineUsageSum.toFixed(4))).toBe(371.8);
  });

  test('getMaterialHistory separates Day 1 CONSUMED from Day 2 IN_PROGRESS inside an active multi-day batch', async () => {
    const rmId = 'rm-gallon-1';
    mockPrisma.rawMaterial.findFirst.mockResolvedValue({
      id: rmId,
      code: 'RM-00121',
      name: 'GALLON BOX 4LTR',
      unitId: 'Nos',
      hasAlternateUom: false,
      alternateUom: null,
      conversionFactor: 1,
      currentStock: 66,
      ratePerUnit: 14.7,
      alertLevel: 10,
      openingStock: 0,
      category: { name: 'Packing Items' },
      uoms: []
    });
    mockPrisma.productionBatchRMUsage.findMany.mockResolvedValue([
      {
        id: 'step3-pa-day1-0',
        batchId: 'batch-active',
        rmId,
        requiredQty: 34,
        actualUsedQty: 34,
        unitCost: 14.7,
        totalCost: 499.8,
        status: 'CONSUMED',
        batch: {
          id: 'batch-active',
          batchNo: 'PROD20261201-0001',
          referenceNo: 'PROD20261201-0001',
          status: 'In Progress',
          startDate: new Date('2026-12-01T00:00:00Z'),
          product: { name: 'VANILLA', code: 'BG101' }
        }
      }
    ]);
    mockPrisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batch_rm_line')) return [];
      if (sql.includes('FROM production_batch_allocation pa')) {
        return [
          {
            id: 'pa-day1',
            batch_id: 'batch-active',
            day_no: 1,
            batch_no: 'PROD20261201-0001',
            reference_no: 'PROD20261201-0001',
            batch_status: 'In Progress',
            day_status: 'COMPLETED',
            day_production_date: new Date('2026-12-01T00:00:00Z'),
            day_label: 'Day 1',
            product_name: 'VANILLA',
            product_code: 'BG101',
            product_rms: [{ rmId, uom: 'Nos', takenQty: 34, unitRate: 14.7 }]
          },
          {
            id: 'pa-day2',
            batch_id: 'batch-active',
            day_no: 2,
            batch_no: 'PROD20261201-0001',
            reference_no: 'PROD20261201-0001',
            batch_status: 'In Progress',
            day_status: 'IN_PROGRESS',
            day_production_date: null,
            day_label: 'Day 2',
            start_date: new Date('2026-12-02T00:00:00Z'),
            product_name: 'STRAWBERRY',
            product_code: 'BG102',
            product_rms: [{ rmId, uom: 'Nos', takenQty: 10, unitRate: 14.7 }]
          }
        ];
      }
      return [];
    });

    const req = { params: { id: rmId } };
    const res = mockRes();
    await getMaterialHistory(req, res, jest.fn((e) => { throw e; }));

    expect(res.body.summary.totalConsumedQty).toBe(34);
    expect(res.body.summary.totalAllocatedQty).toBe(10);
    expect(res.body.summary.completedBatchCount).toBe(1);
    expect(res.body.summary.inProgressBatchCount).toBe(1);
    expect(res.body.productionUsages).toHaveLength(2);
  });

  test('deductDayProductRawMaterials records factor 1 for pcs vs Nos and syncCompletedStep3RmUsageForBatch preserves Step-1 lines', async () => {
    const rmId = 'rm-nos';
    const executedSql = [];
    const tx = {
      rawMaterial: {
        findMany: jest.fn().mockResolvedValue([
          { id: rmId, code: 'RM-00121', unitId: 'Nos', alternateUom: null, conversionFactor: 1, ratePerUnit: 14.7 }
        ])
      },
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        executedSql.push({ sql, params });
        return 1;
      }),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('COUNT(*)::int AS cnt FROM production_batch_days')) return [{ cnt: 2 }];
        if (sql.includes('FROM production_batch_allocation pa')) {
          return [
            {
              id: 'pa-d1',
              product_rms: [
                {
                  rmId,
                  uom: 'pcs',
                  takenQty: 12,
                  baseRate: 14.7,
                  allocatedBatches: [{ lotNumber: 'LOT-001', allocatedQty: 12, unitRate: 14.7, allocatedAmount: 176.4 }]
                }
              ]
            },
            {
              id: 'pa-d2',
              product_rms: [
                {
                  rmId,
                  uom: 'pcs',
                  takenQty: 8,
                  baseRate: 14.7,
                  allocatedBatches: [{ lotNumber: 'LOT-001', allocatedQty: 8, unitRate: 14.7, allocatedAmount: 117.6 }]
                }
              ]
            }
          ];
        }
        return [];
      })
    };

    await deductDayProductRawMaterials(tx, 'batch-1', [
      {
        productRms: [
          {
            rmId,
            uom: 'pcs',
            takenQty: 12,
            baseRate: 14.7,
            allocatedBatches: [{ batchId: 'inv-1', lotNumber: 'LOT-001', allocatedQty: 12, unitRate: 14.7, allocatedAmount: 176.4 }]
          }
        ]
      }
    ]);

    const directInsert = executedSql.find(e => e.sql.includes('INSERT INTO production_batch_rm_usage'));
    expect(directInsert).toBeTruthy();
    // $12 is conversion_factor_used -> must be 1 (not 1000)
    expect(directInsert.params[11]).toBe(1);
    expect(directInsert.params[7]).toBe(176.4);

    executedSql.length = 0;
    await syncCompletedStep3RmUsageForBatch(tx, 'batch-1');

    const cleanupDelete = executedSql.find(e => e.sql.includes('DELETE FROM production_batch_rm_usage'));
    expect(cleanupDelete.sql).toContain("NOT EXISTS");
    expect(cleanupDelete.sql).toContain("production_batch_rm_line");

    const syncedInserts = executedSql.filter(e => e.sql.includes('INSERT INTO production_batch_rm_usage'));
    expect(syncedInserts).toHaveLength(2);
    expect(syncedInserts[0].params[0]).toBe('step3-pa-d1-0');
    expect(syncedInserts[1].params[0]).toBe('step3-pa-d2-0');
    expect(syncedInserts[0].params[11]).toBe(1);
  });

  test('getMaterialHistory returns converted invoice productSales for products using this RM while excluding Quotations & Sales Orders', async () => {
    const rmId = 'rm-121';
    mockPrisma.rawMaterial.findFirst.mockResolvedValue({
      id: rmId,
      code: 'RM-00121',
      name: 'GALLON BOX 4LTR',
      unitId: 'Nos',
      hasAlternateUom: false,
      alternateUom: null,
      conversionFactor: 1,
      currentStock: 428.2,
      ratePerUnit: 14.9,
      alertLevel: 10,
      openingStock: 0,
      category: { name: 'Packing Items' },
      uoms: []
    });
    mockPrisma.productionBatchRMUsage.findMany.mockResolvedValue([]);
    mockPrisma.$queryRawUnsafe.mockImplementation(async (sql) => {
      if (sql.includes('FROM production_batch_rm_line')) return [];
      if (sql.includes('FROM production_batch_allocation pa')) {
        return [
          {
            id: 'pa-1',
            batch_id: 'batch-0823',
            day_no: 1,
            product_id: 'prod-vanilla',
            batch_no: 'PROD20260823-0001',
            reference_no: 'PROD20260823-0001',
            batch_status: 'Completed',
            day_status: 'COMPLETED',
            day_production_date: new Date('2026-08-23T00:00:00Z'),
            product_name: 'VANILLA',
            product_code: 'BG101',
            product_rms: [{ rmId, uom: 'Nos', takenQty: 7, unitRate: 14 }]
          }
        ];
      }
      return [];
    });

    mockPrisma.customerOrderItem.findMany.mockImplementation(async (args) => {
      if (args?.where?.rawMaterialId) return [];
      if (args?.where?.productId) {
        return [
          {
            id: 'coi-inv',
            orderId: 'ord-inv-1',
            productId: 'prod-vanilla',
            quantity: 5,
            unitPrice: 350,
            subtotal: 1750,
            uomName: 'pcs',
            batchNo: '230826-VANILLA-230826',
            batchAllocationsData: [{ batchId: 'batch-0823', batchNo: '230826-VANILLA-230826', quantity: 5 }],
            product: { id: 'prod-vanilla', name: 'VANILLA', code: 'BG101', unit: { abbreviation: 'pcs' } },
            order: {
              id: 'ord-inv-1',
              docNo: 'INV0001262712',
              referenceNo: 'INV0001262712',
              type: 'Invoice',
              status: 'Delivered',
              deletedAt: null,
              createdAt: new Date('2026-12-01T10:00:00Z'),
              customer: { name: 'BOOPATHI' }
            }
          },
          {
            id: 'coi-so',
            orderId: 'ord-so-1',
            productId: 'prod-vanilla',
            quantity: 10,
            unitPrice: 370,
            subtotal: 3700,
            product: { id: 'prod-vanilla', name: 'VANILLA', code: 'BG101' },
            order: {
              id: 'ord-so-1',
              docNo: 'SO0002262711',
              type: 'Sales Order',
              status: 'Ready to Invoice',
              deletedAt: null,
              createdAt: new Date('2026-12-02T10:00:00Z'),
              customer: { name: 'GK ASSOCIATES' }
            }
          },
          {
            id: 'coi-qt',
            orderId: 'ord-qt-1',
            productId: 'prod-vanilla',
            quantity: 20,
            unitPrice: 370,
            subtotal: 7400,
            product: { id: 'prod-vanilla', name: 'VANILLA', code: 'BG101' },
            order: {
              id: 'ord-qt-1',
              docNo: 'QT0002262711',
              type: 'Quotation',
              status: 'Quotation',
              deletedAt: null,
              createdAt: new Date('2026-12-02T10:00:00Z'),
              customer: { name: 'Pasupathi' }
            }
          },
          {
            id: 'coi-other-batch',
            orderId: 'ord-inv-other',
            productId: 'prod-vanilla',
            quantity: 3,
            unitPrice: 350,
            subtotal: 1050,
            batchAllocationsData: [{ batchId: 'batch-NO-BOX', batchNo: 'OTHER-BATCH', quantity: 3 }],
            product: { id: 'prod-vanilla', name: 'VANILLA', code: 'BG101' },
            order: {
              id: 'ord-inv-other',
              docNo: 'INV999',
              type: 'Tax Invoice',
              status: 'Delivered',
              deletedAt: null,
              createdAt: new Date('2026-12-03T10:00:00Z'),
              customer: { name: 'OTHER CUST' }
            }
          }
        ];
      }
      return [];
    });

    const req = { params: { id: rmId } };
    const res = mockRes();
    await getMaterialHistory(req, res, jest.fn((e) => { throw e; }));

    expect(res.body.summary.totalResaleQty).toBe(0);
    expect(res.body.summary.productSalesCount).toBe(1);
    expect(res.body.summary.totalProductSalesQty).toBe(5);
    expect(res.body.summary.totalProductSalesAmount).toBe(1750);
    expect(res.body.productSales).toHaveLength(1);
    expect(res.body.productSales[0].docNo).toBe('INV0001262712');
    expect(res.body.productSales[0].customerName).toBe('BOOPATHI');
    expect(res.body.productSales[0].saleKind).toBe('PRODUCT_SALE');
  });

  test('getMaterialHistory filters multi-item PO and GRN inventoryBatches strictly to target RM', async () => {
    const thermocolId = '262268d1-605d-4bbc-a9a9-4f25e33b16f0';
    const dryIceId = '45060899-ef34-4537-8bbc-77f0ffc117f2';
    const chicoId = '389d7cfe-7973-4158-a160-ce0db40c4f62';

    mockPrisma.rawMaterial.findFirst.mockResolvedValue({
      id: thermocolId,
      code: 'RM-00153',
      name: 'THERMOCOL BOX 40L',
      unitId: 'pcs',
      hasAlternateUom: false,
      alternateUom: null,
      conversionFactor: 1,
      currentStock: 4,
      ratePerUnit: 577.5,
      alertLevel: 1,
      openingStock: 0,
      category: { name: 'Packing Items' },
      uoms: []
    });

    const po37Batches = [
      { id: 'b1', batchNumber: 'BATCH-CHICOFROZENPULP-001', rawMaterialId: chicoId, rawMaterialName: 'CHICO FROZEN PULP' },
      { id: 'b2', batchNumber: 'BATCH-THERMOCOLBOX40L-006', rawMaterialId: thermocolId, rawMaterialName: 'THERMOCOL BOX 40L' },
      { id: 'b3', batchNumber: 'BATCH-MANGOFROZENPULP-001', rawMaterialId: '514f', rawMaterialName: 'MANGO FROZEN PULP' }
    ];
    const po30Batches = [
      { id: 'b4', batchNumber: 'BATCH-DRYICE-003', rawMaterialId: dryIceId, rawMaterialName: 'DRY ICE' },
      { id: 'b5', batchNumber: 'BATCH-THERMOCOLBOX40L-003', rawMaterialId: thermocolId, rawMaterialName: 'THERMOCOL BOX 40L' }
    ];

    mockPrisma.rawMaterialPO.findMany.mockImplementation(async (args) => {
      if (args?.where?.items) {
        return [
          {
            id: 'po-37',
            referenceNo: 'PO-000037',
            createdAt: new Date('2026-11-27T00:00:00Z'),
            supplier: { name: 'THIRUMALAI' },
            status: 'DELIVERED',
            items: [
              { id: chicoId, rmId: 'RM-00101', name: 'CHICO FROZEN PULP', quantity: 5, unitPrice: 100 },
              { id: thermocolId, rmId: 'RM-00153', name: 'THERMOCOL BOX 40L', quantity: 1, unitPrice: 550, gstPercentage: 5, gstApplicable: true, total: 577.5 }
            ],
            inventoryBatches: po37Batches,
            grnReceives: [{ id: 'grn-37', inventoryBatches: po37Batches }]
          },
          {
            id: 'po-30',
            referenceNo: 'PO-000030',
            createdAt: new Date('2026-10-23T00:00:00Z'),
            supplier: { name: 'SICGIL INDIA' },
            status: 'DELIVERED',
            items: [
              { id: dryIceId, rmId: 'RM-00152', name: 'DRY ICE', quantity: 10, unitPrice: 50 },
              { id: thermocolId, rmId: 'RM-00153', name: 'THERMOCOL BOX 40L', quantity: 1, unitPrice: 572.7, gstPercentage: 18, gstApplicable: true, total: 675.79 }
            ],
            inventoryBatches: po30Batches,
            grnReceives: [{ id: 'grn-30', inventoryBatches: po30Batches }]
          }
        ];
      }
      return [];
    });

    mockPrisma.gRNReceiveItem.findMany.mockResolvedValue([
      {
        id: 'gi-37',
        rmId: thermocolId,
        expectedQty: 1,
        actualReceivedQty: 1,
        returnQty: 0,
        createdAt: new Date('2026-11-27T00:00:00Z'),
        grn: {
          id: 'grn-37',
          referenceNo: 'GRN-000050',
          poId: 'po-37',
          po: { referenceNo: 'PO-000037', supplier: { name: 'THIRUMALAI' } },
          inventoryBatches: po37Batches
        }
      }
    ]);

    mockPrisma.productionBatchRMUsage.findMany.mockResolvedValue([]);
    mockPrisma.$queryRawUnsafe.mockResolvedValue([]);

    const req = { params: { id: thermocolId } };
    const res = mockRes();
    await getMaterialHistory(req, res, jest.fn((e) => { throw e; }));

    expect(res.body.purchases).toHaveLength(2);
    expect(res.body.purchases[0].referenceNo).toBe('PO-000037');
    expect(res.body.purchases[0].batches).toEqual(['BATCH-THERMOCOLBOX40L-006']);
    expect(res.body.purchases[1].referenceNo).toBe('PO-000030');
    expect(res.body.purchases[1].batches).toEqual(['BATCH-THERMOCOLBOX40L-003']);
    expect(res.body.grnReceipts[0].batch?.batchNumber).toBe('BATCH-THERMOCOLBOX40L-006');
  });
});
