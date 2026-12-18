const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// Seed fake prisma module BEFORE requiring services so no DB pool hangs the test runner
const prismaPath = require.resolve('../../../../database/prisma');
const fakePrisma = {
  $transaction: async (fn) => fn(fakePrisma),
  $queryRawUnsafe: async () => [],
  $executeRawUnsafe: async () => 0,
  $queryRaw: async () => [],
  rawMaterial: { findMany: async () => [] },
  finishedProduct: { findMany: async () => [] },
  productStockMovement: { findMany: async () => [] },
  customerOrderItem: { findMany: async () => [] },
  productWastage: { findMany: async () => [] },
  salesReturnItem: { findMany: async () => [] },
  productSubcategory: { findMany: async () => [] },
  productionBatchNew: { findMany: async () => [] },
};
require.cache[prismaPath] = {
  id: prismaPath,
  filename: prismaPath,
  loaded: true,
  exports: fakePrisma,
};

const taxPath = require.resolve('../../../setup/tax.controller');
require.cache[taxPath] = {
  id: taxPath,
  filename: taxPath,
  loaded: true,
  exports: { getTaxSettingsData: async () => ({ companyName: 'VITTA INDUSTRIES' }) },
};

const { resolveProductInOutStock } = require('../productStockQuery.service');
const { updateCompletedDayRun } = require('../standardProductionDay.service');

test('resolveProductInOutStock nets production_reversal against production_in cleanly on swapped & edited completed batches', async () => {
  const mangoId = '11111111-1111-4111-8111-111111111111';
  const alphonsoId = '22222222-2222-4222-8222-222222222222';
  const batchId = 'batch-1';
  const dayId = '33333333-3333-4333-8333-333333333333';

  const mockPrisma = {
    productSubcategory: { findMany: async () => [{ id: 'sub1', name: 'Classic Cream Gallon' }, { id: 'sub2', name: 'Premium Bulk' }] },
    productionBatchNew: { findMany: async () => [] },
    $queryRaw: async () => [
      {
        id: mangoId,
        code: 'BG105',
        name: 'Mango',
        subcategoryId: 'sub1',
        openingStock: 0,
        currentStock: 0,
        salePrice: 1200,
        alertLevel: 5,
        unitId: 'u-gal',
        specifications: null,
        createdAt: new Date('2026-08-01T00:00:00Z'),
        categoryName: 'Gallon',
        unitAbbr: 'Gallon',
        unitName: 'Gallon',
        minLevel: 2,
        maxLevel: 50,
        reorderPoint: 5,
        netMovement: 0,
      },
      {
        id: alphonsoId,
        code: 'BG301',
        name: 'Alphonso Mango',
        subcategoryId: 'sub2',
        openingStock: 0,
        currentStock: 3.5,
        salePrice: 1350,
        alertLevel: 5,
        unitId: 'u-gal',
        specifications: null,
        createdAt: new Date('2026-08-01T00:00:00Z'),
        categoryName: 'Gallon',
        unitAbbr: 'Gallon',
        unitName: 'Gallon',
        minLevel: 2,
        maxLevel: 50,
        reorderPoint: 5,
        netMovement: 3.5,
      },
    ],
    finishedProduct: {
      findMany: async () => [
        { id: mangoId, totalCost: 350, hsnCode: '2105', specifications: null },
        { id: alphonsoId, totalCost: 411.37, hsnCode: '2105', specifications: null },
      ],
    },
    productStockMovement: {
      findMany: async () => [
        {
          id: 'm1',
          productId: mangoId,
          batchId,
          orderId: null,
          type: 'production_in',
          quantity: 5,
          direction: 1,
          note: 'Initial completed output',
          createdAt: new Date('2026-08-26T10:00:00Z'),
          batch: { id: batchId, referenceNo: 'PROD20260826-0001', batchNo: '260826', deletedAt: null },
          order: null,
          creator: { id: 'u1', name: 'Admin', role: 'MAIN_MASTER' },
        },
        {
          id: 'm2',
          productId: mangoId,
          batchId,
          orderId: null,
          type: 'production_reversal',
          quantity: 5,
          direction: -1,
          note: 'Day 1 Edit Removed Output',
          createdAt: new Date('2026-08-26T11:00:00Z'),
          batch: { id: batchId, referenceNo: 'PROD20260826-0001', batchNo: '260826', deletedAt: null },
          order: null,
          creator: { id: 'u1', name: 'Admin', role: 'MAIN_MASTER' },
        },
        {
          id: 'm3',
          productId: alphonsoId,
          batchId,
          orderId: null,
          type: 'production_in',
          quantity: 4,
          direction: 1,
          note: 'Swapped replacement output',
          createdAt: new Date('2026-08-26T11:05:00Z'),
          batch: { id: batchId, referenceNo: 'PROD20260826-0001', batchNo: '260826', deletedAt: null },
          order: null,
          creator: { id: 'u1', name: 'Admin', role: 'MAIN_MASTER' },
        },
        {
          id: 'm4',
          productId: alphonsoId,
          batchId,
          orderId: null,
          type: 'production_reversal',
          quantity: 0.5,
          direction: -1,
          note: 'Day 1 Output Edited (-0.5)',
          createdAt: new Date('2026-08-26T11:30:00Z'),
          batch: { id: batchId, referenceNo: 'PROD20260826-0001', batchNo: '260826', deletedAt: null },
          order: null,
          creator: { id: 'u1', name: 'Admin', role: 'MAIN_MASTER' },
        },
      ],
    },
    customerOrderItem: { findMany: async () => [] },
    productWastage: { findMany: async () => [] },
    salesReturnItem: { findMany: async () => [] },
    $queryRawUnsafe: async (sql) => {
      if (sql.includes('FROM product_stock_movements WHERE id')) {
        return [
          { id: 'm1', product_batch_no: '260826-MANGO-260826', product_serial_no: 'S0', day_id: dayId },
          { id: 'm2', product_batch_no: '260826-MANGO-260826', product_serial_no: 'S0', day_id: dayId },
          { id: 'm3', product_batch_no: '260826-ALPHONSOMANGO-260826', product_serial_no: 'S1', day_id: dayId },
          { id: 'm4', product_batch_no: '260826-ALPHONSOMANGO-260826', product_serial_no: 'S1', day_id: dayId },
        ];
      }
      if (sql.includes('FROM finished_product_stock_lots l')) {
        return [
          {
            id: 'lot-alphonso',
            product_id: alphonsoId,
            batch_id: batchId,
            day_id: dayId,
            day_output_id: 'out-alphonso',
            product_batch_no: '260826-ALPHONSOMANGO-260826',
            product_serial_no: 'S1',
            initial_qty: 3.5,
            remaining_qty: 3.5,
            unit_cost: 411.37,
            created_at: new Date('2026-08-26T11:05:00Z'),
            batch_ref: 'PROD20260826-0001',
            batch_deleted_at: null,
          },
        ];
      }
      if (sql.includes('FROM finished_product_stock_lots')) {
        return [{ product_id: alphonsoId, batch_id: batchId, remaining_qty: 3.5 }];
      }
      if (sql.includes('FROM production_batch_day_outputs o')) {
        return [
          {
            id: 'out-alphonso',
            batch_id: batchId,
            day_id: dayId,
            day_no: 1,
            product_id: alphonsoId,
            product_batch_no: '260826-ALPHONSOMANGO-260826',
            product_serial_no: 'S1',
            actual_yield: 3.5,
            theoretical_qty: 4,
            unit_cost: 411.37,
            total_cost: 1439.78,
            pushed_to_sales: true,
            uom: 'Gallon',
            day_status: 'COMPLETED',
            created_at: new Date('2026-08-26T11:05:00Z'),
            updated_at: new Date('2026-08-26T11:30:00Z'),
            production_date: new Date('2026-08-26T00:00:00Z'),
            batch_day_status: 'COMPLETED',
            parent_reference_no: 'PROD20260826-0001',
            production_type: 'STANDARD',
            batch_status: 'Completed',
            batch_deleted_at: null,
          },
        ];
      }
      return [];
    },
  };

  const result = await resolveProductInOutStock(mockPrisma, { period: 'all' });
  const mango = result.products.find(p => p.id === mangoId);
  const alphonso = result.products.find(p => p.id === alphonsoId);

  assert.equal(mango.currentStock, 0);
  assert.equal(mango.periodInQty, 0);
  assert.equal(mango.periodOutQty, 0);
  assert.equal(mango.rawMovementInQty, 0);
  assert.equal(mango.endProductionQty, 0);
  assert.equal(mango.hasMovementDeviation, false);

  assert.equal(alphonso.currentStock, 3.5);
  assert.equal(alphonso.periodInQty, 3.5);
  assert.equal(alphonso.periodOutQty, 0);
  assert.equal(alphonso.rawMovementInQty, 3.5);
  assert.equal(alphonso.endProductionQty, 3.5);
  assert.equal(alphonso.hasMovementDeviation, false);
});

test('updateCompletedDayRun reconciles RM stock delta, reverses old product stock, credits new product stock, and blocks removing sold lots', async () => {
  const mangoId = '11111111-1111-4111-8111-111111111111';
  const alphonsoId = '22222222-2222-4222-8222-222222222222';
  const rmId = 'rm-mango-1';
  const invBatchId = '44444444-4444-4444-8444-444444444444';
  const batchId = 'batch-swap-test';
  const dayId = '55555555-5555-4555-8555-555555555555';
  const oldOutId = '66666666-6666-4666-8666-666666666666';

  const createTxMock = ({ lotRemainingQty = 5 }) => {
    const ops = {
      rmStockUpdates: [],
      lotUpdates: [],
      productStockUpdates: [],
      movements: [],
      deletedLots: [],
      insertedLots: [],
    };

    const tx = {
      ops,
      rawMaterial: {
        findMany: async () => [
          {
            id: rmId,
            code: 'RM-00034',
            name: 'MANGO',
            ratePerUnit: 220,
            unitId: 'liter',
            consumptionUnit: 'liter',
            hasAlternateUom: true,
            alternateUom: 'ml',
            conversionFactor: 1000,
            baseUomQty: 1,
            alternateUomQty: 1000,
            currentStock: 10,
            uoms: [],
          },
        ],
      },
      finishedProduct: {
        findMany: async () => [
          { id: mangoId, name: 'Mango', code: 'BG105', unit: { abbreviation: 'Gallon' } },
          { id: alphonsoId, name: 'Alphonso Mango', code: 'BG301', unit: { abbreviation: 'Gallon' } },
        ],
      },
      $queryRawUnsafe: async (sql) => {
        if (sql.includes('FROM production_batches WHERE id = $1')) {
          return [{
            id: batchId,
            reference_no: 'PROD20260826-0001',
            batch_no: '260826',
            status: 'Paused',
            net_post_evap_mix_ml: 20000,
            expiry_days: 365,
            active_day_no: 1,
          }];
        }
        if (sql.includes('FROM production_batch_days WHERE batch_id = $1 AND id = $2::uuid')) {
          return [{
            id: dayId,
            batch_id: batchId,
            day_no: 1,
            day_label: 'Day 1',
            production_date: new Date('2026-08-26T00:00:00Z'),
            day_batch_code: '260826',
            status: 'COMPLETED',
            qc_status: 'EXEMPT',
            lab_test_required: false,
            pushed_to_sales: true,
            allocated_mix_ml: 10000,
            eb_total_cost: 0,
            labour_total_cost: 0,
            overhead_amt: 0,
          }];
        }
        if (sql.includes('FROM production_batch_day_outputs WHERE day_id = $1::uuid ORDER BY seq ASC FOR UPDATE')) {
          return [{
            id: oldOutId,
            batch_id: batchId,
            day_id: dayId,
            day_no: 1,
            seq: 1,
            product_id: mangoId,
            product_name: 'Mango',
            uom: 'Gallon',
            product_batch_no: '260826-MANGO-260826',
            product_serial_no: 'VITTA-MANGO-00000001',
            allocated_base_ml: 10000,
            actual_yield: 5,
            pushed_to_sales: true,
            qc_status: 'EXEMPT',
            lab_test_required: false,
            product_rms: [{
              rmId,
              rmCode: 'RM-00034',
              rmName: 'MANGO',
              uom: 'liter',
              takenQty: 2,
              unitRate: 220,
              allocatedBatches: [{ batchId: invBatchId, lotNumber: 'BATCH-MANGO-001', allocatedQty: 2 }],
            }],
          }];
        }
        if (sql.includes('FROM finished_product_stock_lots') && sql.includes('WHERE day_id = $1::uuid')) {
          return [{ day_output_id: oldOutId, initial_qty: 5, remaining_qty: lotRemainingQty }];
        }
        if (sql.includes('FROM "InventoryBatch" WHERE id = $1 FOR UPDATE')) {
          return [{ id: invBatchId, netQty: 10, receivedQty: 15, rawMaterialId: rmId }];
        }
        if (sql.includes('SELECT COALESCE(SUM(allocated_mix_ml), 0) AS used_other')) return [{ used_other: 0 }];
        if (sql.includes('SELECT net_post_evap_mix_ml, merged_pre_evap_ml')) return [{ net_post_evap_mix_ml: 20000, merged_pre_evap_ml: 22000 }];
        if (sql.includes('FROM production_batch_rm_line')) return [];
        if (sql.includes('FROM "production_batch_allocations"')) return [];
        if (sql.includes('FROM product_serial_sequences')) return [{ next_seq: 2 }];
        if (sql.includes('FROM "TaxSettings"')) return [{ companyName: 'VITTA INDUSTRIES' }];
        if (sql.includes('FROM production_batch_days WHERE batch_id = $1 AND day_no < $2')) return [{ prior_ml: 0 }];
        if (sql.includes('FROM production_batch_days WHERE batch_id = $1 ORDER BY day_no ASC')) {
          return [{ day_no: 1, status: 'COMPLETED', allocated_mix_ml: 10000, total_output_qty: 5, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 660 }];
        }
        return [];
      },
      $executeRawUnsafe: async (sql, ...params) => {
        if (sql.includes('UPDATE "RawMaterial"')) {
          ops.rmStockUpdates.push({ sql: sql.includes('- $1') ? 'DECREMENT' : 'INCREMENT', qty: params[0], rmId: params[1] });
        } else if (sql.includes('UPDATE "InventoryBatch"')) {
          ops.lotUpdates.push({ sql: sql.includes('- $1') ? 'DECREMENT' : 'INCREMENT', qty: params[0], lotId: params[1] });
        } else if (sql.includes('UPDATE products')) {
          ops.productStockUpdates.push({ sql: sql.includes('- $1') ? 'REVERSAL' : 'CREDIT', qty: params[0], productId: params[1] });
        } else if (sql.includes('INSERT INTO product_stock_movements')) {
          ops.movements.push({ params });
        } else if (sql.includes('DELETE FROM finished_product_stock_lots WHERE day_output_id')) {
          ops.deletedLots.push(params[0]);
        } else if (sql.includes('INSERT INTO finished_product_stock_lots')) {
          ops.insertedLots.push({ productId: params[1], initialQty: params[11] });
        }
        return 1;
      },
    };
    return tx;
  };

  // 1. Happy path: Swap Mango -> Alphonso Mango AND increase MANGO RM from 2 L to 3 L
  const txHappy = createTxMock({ lotRemainingQty: 5 });
  fakePrisma.$transaction = async (fn) => fn(txHappy);
  fakePrisma.$queryRawUnsafe = txHappy.$queryRawUnsafe;
  fakePrisma.$executeRawUnsafe = txHappy.$executeRawUnsafe;

  await updateCompletedDayRun({
    batchId,
    dayId,
    allocations: [{
      seq: 1,
      productId: alphonsoId,
      productName: 'Alphonso Mango',
      useMould: false,
      bulkUom: 'Gallon',
      capacityMl: 2000,
      allocatedBaseMl: 10000,
      actualYield: 5,
      productRms: [{
        rmId,
        rmCode: 'RM-00034',
        rmName: 'MANGO',
        uom: 'liter',
        takenQty: 3,
        unitRate: 220,
        allocatedBatches: [{ batchId: invBatchId, lotNumber: 'BATCH-MANGO-001', allocatedQty: 3 }],
      }],
    }],
    productYields: [{ seq: 1, productId: alphonsoId, actualGoodOutput: 5 }],
    userId: 'user-1',
  });

  assert.deepEqual(txHappy.ops.rmStockUpdates, [{ sql: 'DECREMENT', qty: 1, rmId }]);
  assert.deepEqual(txHappy.ops.lotUpdates, [{ sql: 'DECREMENT', qty: 1, lotId: invBatchId }]);
  assert.deepEqual(txHappy.ops.productStockUpdates, [
    { sql: 'REVERSAL', qty: 5, productId: mangoId },
    { sql: 'CREDIT', qty: 5, productId: alphonsoId },
  ]);
  assert.deepEqual(txHappy.ops.deletedLots, [oldOutId]);
  assert.deepEqual(txHappy.ops.insertedLots, [{ productId: alphonsoId, initialQty: 5 }]);

  // 2. Guard path: Block swapping Mango when 2 of 5 units in that lot were already invoiced
  const txBlocked = createTxMock({ lotRemainingQty: 3 });
  fakePrisma.$transaction = async (fn) => fn(txBlocked);
  fakePrisma.$queryRawUnsafe = txBlocked.$queryRawUnsafe;
  fakePrisma.$executeRawUnsafe = txBlocked.$executeRawUnsafe;

  await assert.rejects(
    () => updateCompletedDayRun({
      batchId,
      dayId,
      allocations: [{
        seq: 1,
        productId: alphonsoId,
        productName: 'Alphonso Mango',
        useMould: false,
        bulkUom: 'Gallon',
        capacityMl: 2000,
        allocatedBaseMl: 10000,
        actualYield: 5,
        productRms: [],
      }],
      productYields: [{ seq: 1, productId: alphonsoId, actualGoodOutput: 5 }],
      userId: 'user-1',
    }),
    /already been billed\/dispatched/
  );
});
