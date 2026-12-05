const {
  resolveProductStockSummary,
  resolveLowStockProducts,
  resolveProductStockHistory
} = require('../../src/modules/production/services/productStockQuery.service');

describe('Product Stock Query & Respective-Item Ledger/View Accuracy', () => {
  test('resolveProductStockSummary uses sellable lot stock (126) over drifted current_stock (677) and preserves zero stock (0)', async () => {
    const mockPrisma = {
      productSubcategory: {
        findMany: jest.fn(async () => [
          { id: 'sub-pop-spec', name: 'Popsicle Special' },
          { id: 'sub-kulfi-trad', name: 'Kulfi Traditional' }
        ])
      },
      $queryRaw: jest.fn(async () => [
        {
          id: 'p134-id',
          code: 'P134',
          name: 'Rose Gulkanda',
          subcategoryId: 'sub-pop-spec',
          openingStock: 0,
          currentStock: 677,
          salePrice: 35,
          alertLevel: 10,
          unitId: 'pcs',
          specifications: { group: 'Popsicle', category: 'Popsicle Special' },
          createdAt: new Date('2026-10-03T19:37:38.513Z'),
          categoryName: 'Popsicle',
          unitAbbr: 'pcs',
          unitName: 'Pieces',
          minLevel: 10,
          maxLevel: 500,
          reorderPoint: 25,
          netMovement: 0
        },
        {
          id: 'k102-id',
          code: 'K102',
          name: 'Malai Vanilla',
          subcategoryId: 'sub-kulfi-trad',
          openingStock: 0,
          currentStock: 0,
          salePrice: 20,
          alertLevel: 10,
          unitId: 'pcs',
          specifications: { group: 'Kulfi Stick', category: 'Kulfi Traditional' },
          createdAt: new Date('2026-10-03T19:37:38.065Z'),
          categoryName: 'Kulfi Stick',
          unitAbbr: 'pcs',
          unitName: 'Pieces',
          minLevel: 5,
          maxLevel: 100,
          reorderPoint: 10,
          netMovement: 80
        }
      ]),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM finished_product_stock_lots')) {
          return [{ product_id: 'p134-id', batch_id: 'batch-2', remaining_qty: 126 }];
        }
        return [];
      }),
      productionBatchNew: {
        findMany: jest.fn(async () => [])
      }
    };

    const summary = await resolveProductStockSummary(mockPrisma);
    const p134 = summary.find(p => p.code === 'P134');
    const k102 = summary.find(p => p.code === 'K102');

    expect(p134.currentStock).toBe(126);
    expect(p134.totalValue).toBe(126 * 35);
    expect(p134.status).toBe('OK');
    expect(p134.subcategory).toBe('Popsicle Special');
    expect(p134.hasStockDeviation).toBe(true);
    expect(p134.directStock).toBe(677);
    expect(p134.createdAt).toBeInstanceOf(Date);

    // K102 has current_stock = 0 and no lots: must NOT fall back to phantom 80 netMovement
    expect(k102.currentStock).toBe(0);
    expect(k102.status).toBe('Critical');

    const lowStock = await resolveLowStockProducts(mockPrisma);
    expect(lowStock.map(x => x.code)).toEqual(['K102']);
  });

  test('resolveProductStockHistory returns respective item yield (126/126), cost (9.18 / 1156.52), RM share, and synthesized ledger entry', async () => {
    const mockPrisma = {
      finishedProduct: {
        findFirst: jest.fn(async () => ({
          id: 'p134-id',
          code: 'P134',
          name: 'Rose Gulkanda',
          categoryId: 'cat-pop',
          category: { id: 'cat-pop', name: 'Popsicle' },
          subcategory: { id: 'sub-pop-spec', name: 'Popsicle Special' },
          unit: { abbreviation: 'pcs', name: 'Pieces' },
          salePrice: 35,
          openingStock: 0,
          currentStock: 677,
          alertLevel: 10,
          stockLevels: [{ minLevel: 10, maxLevel: 500, reorderPoint: 25 }],
          bom: [],
          nonInventoryCosts: [],
          stages: [],
          specifications: { gstPercent: 5, hsnCode: '21050000' },
          createdAt: new Date('2026-10-03T19:37:38.513Z')
        })),
        findMany: jest.fn(async () => [
          {
            id: 'p113-id',
            code: 'P113',
            name: 'Mango',
            openingStock: 0,
            currentStock: 150,
            salePrice: 25,
            unit: { abbreviation: 'pcs' },
            subcategory: { name: 'Popsicle Regular' }
          }
        ])
      },
      productStockMovement: {
        findMany: jest.fn(async () => [])
      },
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batch_day_outputs o')) {
          return [{
            id: 'day-out-1',
            batch_id: 'batch-2',
            day_id: 'day-4',
            day_no: 4,
            product_id: 'p134-id',
            product_name: 'Rose Gulkanda',
            uom: 'pcs',
            product_batch_no: '290826-ROSEGULKANDA-290826-D4',
            product_serial_no: 'VITTAINDUSTRIES-ROSEGULKANDA-00000003',
            allocated_base_ml: 6000,
            theoretical_qty: 126,
            actual_yield: 126,
            base_rm_cost: 380.22,
            product_rm_cost: 401.3,
            allocated_eb_cost: 0,
            allocated_labour_cost: 375,
            total_cost: 1156.52,
            unit_cost: 9.18,
            qc_status: 'EXEMPT',
            pushed_to_sales: true,
            day_status: 'COMPLETED',
            production_date: new Date('2026-08-29T00:00:00.000Z'),
            parent_reference_no: 'PROD20260823-0002',
            base_name: 'KULFI BASE',
            template_name: 'KULFI BASE TEMPLATE',
            lot_remaining_qty: 126,
            product_rms: [
              { rmId: 'rm-rose', rmCode: 'RM-00068', rmName: 'MOROCCAN ROSE(OSSORO)', qty: 10, uom: 'ML', unitRate: 1.07, totalCost: 10.7 },
              { rmId: 'rm-stick', rmCode: 'RM-00120', rmName: 'STICK 144 MM', qty: 126, uom: 'Nos', unitRate: 0.23, totalCost: 28.98 }
            ],
            created_at: new Date('2026-11-24T09:10:26.142Z'),
            updated_at: new Date('2026-11-26T09:54:45.114Z')
          }];
        }
        if (sql.includes('FROM finished_product_stock_lots l')) {
          return [{ product_id: 'p134-id', batch_id: 'batch-2', remaining_qty: 126 }];
        }
        if (sql.includes('FROM production_batch_rm_line pbl')) {
          return [
            {
              batch_id: 'batch-2',
              raw_material_id: 'rm-milk',
              uom: 'liter',
              qty: 160,
              unit_rate: 48,
              rm_code: 'RM-00001',
              rm_name: 'MILK RAW',
              rm_unit: 'liter',
              current_stock: 400
            }
          ];
        }
        if (sql.includes('SELECT DISTINCT batch_id')) {
          return [{ batch_id: 'batch-2' }];
        }
        return [];
      }),
      productionBatchNew: {
        findMany: jest.fn(async () => [
          {
            id: 'batch-2',
            referenceNo: 'PROD20260823-0002',
            batchNo: 'PROD20260823-0002',
            productionType: 'STANDARD',
            status: 'In Progress',
            quantity: 2000,
            actualOutput: 1613,
            grandTotal: 26715.7,
            costPerUnit: 16.56,
            shift: 'Evening',
            machineLine: 'Main Processing Line',
            startDate: new Date('2026-08-23T00:00:00.000Z'),
            createdAt: new Date('2026-11-21T11:52:57.841Z'),
            updatedAt: new Date('2026-12-01T09:29:34.125Z'),
            rmUsages: [],
            qcTests: []
          }
        ])
      },
      customerOrderItem: { findMany: jest.fn(async () => []) },
      productWastage: { findMany: jest.fn(async () => []) },
      salesReturnItem: { findMany: jest.fn(async () => []) },
      rawMaterial: {
        findMany: jest.fn(async () => [
          { id: 'rm-rose', code: 'RM-00068', name: 'MOROCCAN ROSE(OSSORO)', unitId: 'ML', currentStock: 500 },
          { id: 'rm-stick', code: 'RM-00120', name: 'STICK 144 MM', unitId: 'Nos', currentStock: 29808 }
        ])
      }
    };

    const history = await resolveProductStockHistory(mockPrisma, 'p134-id');

    expect(history.product.currentStock).toBe(126);
    expect(history.product.subcategory).toBe('Popsicle Special');
    expect(history.product.stockHealth).toBe('OPTIMAL');
    expect(history.costingSummary.avgCostPrice).toBe(9.18);
    expect(history.costingSummary.closingValue).toBe(1156.68);

    // Production Receipts shows ONLY Rose Gulkanda's 126 pcs (not 2000 / 1613 / 26715.70)
    expect(history.batches).toHaveLength(1);
    expect(history.batches[0].plannedQuantity).toBe(126);
    expect(history.batches[0].actualOutput).toBe(126);
    expect(history.batches[0].yieldPercent).toBe('100.0');
    expect(history.batches[0].unitCost).toBe(9.18);
    expect(history.batches[0].totalCost).toBe(1156.52);
    expect(history.batches[0].batchNo).toBe('290826-ROSEGULKANDA-290826-D4');
    expect(history.metrics.completedBatchesCount).toBe(1);

    // Base share scaled to 380.22 (NOT whole batch 7680!)
    const milkShare = history.actualRawMaterials.find(r => r.rmCode === 'RM-00001');
    expect(milkShare).toBeDefined();
    expect(milkShare.totalCost).toBe(380.22);

    // Ledger & Timeline synthesized for Day 4 output
    expect(history.ledger).toHaveLength(1);
    expect(history.ledger[0].quantity).toBe(126);
    expect(history.ledger[0].balanceAfter).toBe(126);
    expect(history.timeline).toHaveLength(1);

    // Same category item uses live stock (150), not openingStock (0)
    expect(history.categoryProducts[0].currentStock).toBe(150);
  });

  test('resolveProductStockHistory excludes unrelated multi-day base-mix batches where productId is only a placeholder', async () => {
    const mockPrisma = {
      finishedProduct: {
        findFirst: jest.fn(async () => ({
          id: 'k105-id',
          code: 'K105',
          name: 'Malai Badam',
          categoryId: 'cat-kulfi',
          category: { id: 'cat-kulfi', name: 'Kulfi Stick' },
          subcategory: { id: 'sub-kulfi-trad', name: 'Kulfi Traditional' },
          unit: { abbreviation: 'pcs', name: 'Pieces' },
          salePrice: 25,
          openingStock: 0,
          currentStock: 126,
          alertLevel: 10,
          stockLevels: [{ minLevel: 10, maxLevel: 500, reorderPoint: 25 }],
          bom: [],
          nonInventoryCosts: [],
          stages: [],
          specifications: {},
          createdAt: new Date()
        })),
        findMany: jest.fn(async () => [])
      },
      productStockMovement: { findMany: jest.fn(async () => []) },
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batch_day_outputs o')) {
          return [{
            id: 'k105-out',
            batch_id: 'batch-2',
            day_id: 'day-3',
            day_no: 3,
            product_id: 'k105-id',
            product_name: 'Malai Badam',
            uom: 'pcs',
            product_batch_no: '270826-MALAIBADAM-270826',
            product_serial_no: 'VITTAINDUSTRIES-MALAIBADAM-00000001',
            theoretical_qty: 126,
            actual_yield: 126,
            base_rm_cost: 380,
            product_rm_cost: 500,
            total_cost: 1694.84,
            unit_cost: 13.45,
            pushed_to_sales: true,
            day_status: 'COMPLETED',
            parent_reference_no: 'PROD20260823-0002',
            product_rms: []
          }];
        }
        if (sql.includes('FROM finished_product_stock_lots l')) {
          return [{ product_id: 'k105-id', batch_id: 'batch-2', remaining_qty: 126 }];
        }
        if (sql.includes('FROM production_batch_days WHERE batch_id = ANY')) {
          return [{ batch_id: 'batch-1' }, { batch_id: 'batch-2' }];
        }
        if (sql.includes('SELECT DISTINCT batch_id')) {
          return [{ batch_id: 'batch-2' }];
        }
        return [];
      }),
      productionBatchNew: {
        findMany: jest.fn(async () => [
          {
            id: 'batch-1',
            productId: 'k105-id',
            referenceNo: 'PROD20260823-0001',
            status: 'In Progress',
            quantity: 2000,
            actualOutput: 678.5,
            grandTotal: 29086.61,
            rmUsages: [],
            qcTests: []
          },
          {
            id: 'batch-2',
            productId: 'k105-id',
            referenceNo: 'PROD20260823-0002',
            status: 'In Progress',
            quantity: 2000,
            actualOutput: 1613,
            grandTotal: 26715.7,
            rmUsages: [],
            qcTests: []
          }
        ])
      },
      customerOrderItem: { findMany: jest.fn(async () => []) },
      productWastage: { findMany: jest.fn(async () => []) },
      salesReturnItem: { findMany: jest.fn(async () => []) }
    };

    const hist = await resolveProductStockHistory(mockPrisma, 'k105-id');
    expect(hist.batches).toHaveLength(1);
    expect(hist.batches[0].rawReferenceNo).toBe('PROD20260823-0002');
    expect(hist.batches[0].actualOutput).toBe(126);
    expect(hist.costingSummary.avgCostPrice).toBe(13.45);
  });

  test('resolveProductStockSummary does not assign multi-product batch remainingQty to header placeholder productId', async () => {
    const mockPrisma = {
      productSubcategory: { findMany: jest.fn(async () => []) },
      $queryRaw: jest.fn(async () => [
        {
          id: 'k107-id',
          code: 'K107',
          name: 'Chocoalte Chip',
          openingStock: 0,
          currentStock: 0,
          salePrice: 26,
          alertLevel: 10,
          unitId: 'pcs',
          specifications: {},
          createdAt: new Date(),
          netMovement: 0
        }
      ]),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM finished_product_stock_lots l')) {
          return [{ product_id: 'other-sku', batch_id: 'batch-multi', remaining_qty: 925 }];
        }
        return [];
      }),
      productionBatchNew: {
        findMany: jest.fn(async () => [
          { id: 'batch-multi', productId: 'k107-id', remainingQty: 925 }
        ])
      }
    };

    const summary = await resolveProductStockSummary(mockPrisma);
    expect(summary[0].currentStock).toBe(0);
    expect(summary[0].hasStockDeviation).toBe(false);
  });
});
