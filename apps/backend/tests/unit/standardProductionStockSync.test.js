describe('Standard Production & RM Stock Sync Guards', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  test('deleteBatch does NOT add phantom stock back when batch has base_rm_deducted=false and status="In Progress"', async () => {
    const executedSql = [];
    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batches WHERE id = $1')) {
          return [{ id: 'batch-1', reference_no: 'PROD-TEST-1', status: 'In Progress', base_rm_deducted: false }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        executedSql.push({ sql, params });
        return 1;
      })
    };
    const mockPrisma = {
      $transaction: jest.fn(async (fn) => fn(mockTx))
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    jest.doMock('../../src/modules/setup/tax.controller', () => ({ getTaxSettingsData: jest.fn() }));
    const controller = require('../../src/modules/production/standardProduction.controller');

    const req = { params: { id: 'batch-1' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await controller.deleteBatch(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));

    const rmOrLotUpdates = executedSql.filter(
      (entry) => entry.sql.includes('UPDATE "InventoryBatch"') || entry.sql.includes('UPDATE "RawMaterial"')
    );
    expect(rmOrLotUpdates).toHaveLength(0);
  });

  test('deleteBatch restores CONSUMED RM stock and caps InventoryBatch netQty when base_rm_deducted=true', async () => {
    const executedSql = [];
    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batches WHERE id = $1')) {
          return [{ id: 'batch-2', reference_no: 'PROD-TEST-2', status: 'In Progress', base_rm_deducted: true }];
        }
        if (sql.includes('FROM production_batch_allocations')) {
          return [{
            inventory_batch_id: '152b25c3-3219-4e5b-ae6a-d78e7aa31390',
            lot_number: 'BATCH-MILKRAW-003',
            allocated_qty: 160
          }];
        }
        if (sql.includes('FROM production_batch_rm_usage u')) {
          return [{
            rm_id: '1ee4933f-92d2-4d8f-86f3-8aa8c769eaf5',
            qty: 160,
            selected_uom: 'Ltr',
            input_qty: 160,
            conversion_factor_used: 1,
            base_uom: 'liter',
            rm_conversion_factor: 1000
          }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        executedSql.push({ sql, params });
        return 1;
      })
    };
    const mockPrisma = {
      $transaction: jest.fn(async (fn) => fn(mockTx))
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    jest.doMock('../../src/modules/setup/tax.controller', () => ({ getTaxSettingsData: jest.fn() }));
    const controller = require('../../src/modules/production/standardProduction.controller');

    const req = { params: { id: 'batch-2' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await controller.deleteBatch(req, res, next);

    expect(next).not.toHaveBeenCalled();
    const lotRestore = executedSql.find((e) => e.sql.includes('UPDATE "InventoryBatch"'));
    const rmRestore = executedSql.find((e) => e.sql.includes('UPDATE "RawMaterial"'));
    expect(lotRestore).toBeDefined();
    expect(lotRestore.sql).toContain('LEAST("receivedQty"');
    expect(lotRestore.params).toEqual([160, '152b25c3-3219-4e5b-ae6a-d78e7aa31390']);
    expect(rmRestore).toBeDefined();
    expect(rmRestore.params).toEqual([160, '1ee4933f-92d2-4d8f-86f3-8aa8c769eaf5']);
  });

  test('deductBaseRawMaterialsOnce cascades remaining taken_qty FEFO when primary lot netQty < taken_qty', async () => {
    const rmId = '1ee4933f-92d2-4d8f-86f3-8aa8c769eaf5';
    const lot3Id = '152b25c3-3219-4e5b-ae6a-d78e7aa31390';
    const lot4Id = 'f13010f5-8adc-4136-9add-615b991b4f21';

    const lotState = new Map([
      [lot3Id, { id: lot3Id, netQty: 160, rawMaterialId: rmId }],
      [lot4Id, { id: lot4Id, netQty: 240, rawMaterialId: rmId }]
    ]);
    let rmStock = 400;

    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql, ...params) => {
        if (sql.includes('SELECT id, base_rm_deducted FROM production_batches')) {
          return [{ id: 'batch-milk', base_rm_deducted: false }];
        }
        if (sql.includes('SELECT * FROM production_batch_rm_line')) {
          return [{ raw_material_id: rmId, lot_id: lot3Id, taken_qty: 240, uom: 'Ltr' }];
        }
        if (sql.includes('SELECT "currentStock", name')) {
          return [{ currentStock: rmStock, name: 'MILK RAW', consumptionUnit: 'ml' }];
        }
        if (sql.includes('FROM "production_batch_allocations"')) {
          return [{ inventory_batch_id: lot3Id, allocated_qty: 10, lot_number: 'BATCH-MILKRAW-003', rm_id: rmId }];
        }
        if (sql.includes('FROM "InventoryBatch" WHERE id = $1')) {
          const lot = lotState.get(params[0]);
          return lot ? [lot] : [];
        }
        if (sql.includes('WHERE "rawMaterialId" = $1')) {
          return [...lotState.values()].filter((l) => l.rawMaterialId === params[0] && l.netQty > 0.0001 && l.id !== params[1]);
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        if (sql.includes('UPDATE "RawMaterial"')) {
          rmStock = Math.max(0, rmStock - Number(params[0]));
        } else if (sql.includes('UPDATE "InventoryBatch"')) {
          const lot = lotState.get(params[1]);
          if (lot) {
            lot.netQty = Math.max(0, lot.netQty - Number(params[0]));
          }
        }
        return 1;
      })
    };

    jest.doMock('../../src/database/prisma', () => ({}));
    const { deductBaseRawMaterialsOnce } = require('../../src/modules/production/services/standardProductionDay.service');

    await deductBaseRawMaterialsOnce(mockTx, 'batch-milk');

    expect(rmStock).toBe(160);
    expect(lotState.get(lot3Id).netQty).toBe(0);
    expect(lotState.get(lot4Id).netQty).toBe(160);
  });

  test('computeRmStockCore classifies completed Day Step-3 allocations as OUT and active IN_PROGRESS Day as WIP', async () => {
    const rmId = 'rm-cashew-1';
    const mockPrisma = {
      rawMaterial: {
        findMany: jest.fn(async () => [{
          id: rmId,
          code: 'RM-00008',
          name: 'CASHEW DRY',
          unitId: 'kg',
          currentStock: 9.8,
          openingStock: 0,
          ratePerUnit: 900,
          alertLevel: 1,
          category: { name: 'Dry Fruits' },
          hasAlternateUom: true,
          alternateUom: 'gm',
          conversionFactor: 1000
        }])
      },
      rawMaterialPO: { findMany: jest.fn(async () => []) },
      gRNReceiveItem: {
        findMany: jest.fn(async () => [{
          id: 'grn-item-1',
          rmId: 'RM-00008',
          rmName: 'CASHEW DRY',
          actualReceivedQty: 10,
          expectedQty: 10,
          createdAt: new Date('2026-10-01T00:00:00Z'),
          grn: {
            id: 'grn-1',
            referenceNo: 'GRN-000010',
            receivedDate: new Date('2026-10-01T00:00:00Z'),
            po: { id: 'po-1', referenceNo: 'PO-000010', supplier: { name: 'Vendor' } },
            inventoryBatches: [{ id: 'lot-1', batchNumber: 'BATCH-CASHEW-001' }]
          }
        }])
      },
      productionBatchRMUsage: { findMany: jest.fn(async () => []) },
      rMStockAdjustment: { findMany: jest.fn(async () => []) },
      rMWasteItem: { findMany: jest.fn(async () => []) },
      purchaseReturn: { findMany: jest.fn(async () => []) },
      customerOrderItem: { findMany: jest.fn(async () => []) },
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batch_rm_line')) return [];
        if (sql.includes('FROM production_batch_allocation pa')) {
          return [
            {
              id: 'pba-day4',
              batch_id: 'batch-multi',
              day_no: 4,
              day_status: 'COMPLETED',
              day_production_date: new Date('2026-11-28T00:00:00Z'),
              batch_no: 'PROD-M-1',
              reference_no: 'PROD-M-1',
              batch_status: 'In Progress',
              product_name: 'Malai Badam',
              product_rms: [{ rmId, rmName: 'CASHEW DRY', takenQty: 0.2, uom: 'kg' }]
            },
            {
              id: 'pba-day5',
              batch_id: 'batch-multi',
              day_no: 5,
              day_status: 'IN_PROGRESS',
              day_production_date: new Date('2026-12-01T00:00:00Z'),
              batch_no: 'PROD-M-1',
              reference_no: 'PROD-M-1',
              batch_status: 'In Progress',
              product_name: 'Kesar Malai',
              product_rms: [{ rmId, rmName: 'CASHEW DRY', takenQty: 0.2, uom: 'kg' }]
            }
          ];
        }
        return [];
      })
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    const { computeRmStockCore } = require('../../src/modules/rawmaterial/rawmaterial.controller');

    const result = await computeRmStockCore({ period: 'all' });
    const row = result.materials.find((m) => m.id === rmId);

    expect(row.periodInQty).toBeCloseTo(10, 4);
    expect(row.periodOutQty).toBeCloseTo(0.2, 4);
    expect(row.currentStock).toBeCloseTo(9.8, 4);
    expect(row.inProgressStock).toBeCloseTo(0.2, 4);
    expect(row.availableStock).toBeCloseTo(9.6, 4);
  });

  test('reconcileRmAndLotDeltas caps lot restore at receivedQty and spills remaining restore LIFO to keep InventoryBatch sum synced', async () => {
    const rmId = '8dcb12bc-44fe-42f3-b8d5-87496094a071';
    const lot1Id = '526dd60d-8bb8-49e0-b288-51550c0f8c9b';
    const lot2Id = '19586682-6a8c-49fb-adc3-e3ce9e26d84b';

    const lots = new Map([
      [lot1Id, { id: lot1Id, rawMaterialId: rmId, receivedQty: 150, netQty: 120, createdAt: new Date('2026-08-12T00:00:00Z'), expiryDate: new Date('2026-06-30T00:00:00Z') }],
      [lot2Id, { id: lot2Id, rawMaterialId: rmId, receivedQty: 200, netQty: 160, createdAt: new Date('2026-11-27T00:00:00Z'), expiryDate: new Date('2028-01-18T00:00:00Z') }]
    ]);
    let rmStock = 280;

    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql, ...params) => {
        if (sql.includes('WHERE id = $1 FOR UPDATE')) {
          const lot = lots.get(params[0]);
          return lot ? [lot] : [];
        }
        if (sql.includes('WHERE "rawMaterialId" = $1') && sql.includes('"netQty" < "receivedQty"')) {
          return [...lots.values()]
            .filter(l => l.rawMaterialId === params[0] && l.netQty < l.receivedQty - 0.0001)
            .sort((a, b) => b.createdAt - a.createdAt);
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        if (sql.includes('UPDATE "RawMaterial"')) {
          rmStock = Number((rmStock + Number(params[0])).toFixed(4));
        } else if (sql.includes('UPDATE "InventoryBatch"')) {
          const lot = lots.get(params[1]);
          if (lot) lot.netQty = Number((lot.netQty + Number(params[0])).toFixed(4));
        }
        return 1;
      })
    };

    jest.doMock('../../src/database/prisma', () => ({ $transaction: jest.fn() }));
    const { reconcileRmAndLotDeltas } = require('../../src/modules/production/services/standardProductionDay.service');

    // Old batch line had 50 kg allocated nominally to lot1 (though lot1 only has 30 kg headroom before hitting receivedQty=150)
    await reconcileRmAndLotDeltas(mockTx, [{
      rmId,
      oldQty: 50,
      newQty: 0,
      oldLots: [{ lotId: lot1Id, lotNum: 'BATCH-SUGARWHITE-001', qty: 50 }],
      newLots: []
    }]);

    expect(lots.get(lot1Id).netQty).toBe(150); // Capped strictly at receivedQty
    expect(lots.get(lot2Id).netQty).toBe(180); // Remaining 20 spilled cleanly to lot2
    expect(rmStock).toBe(330);
    expect(lots.get(lot1Id).netQty + lots.get(lot2Id).netQty).toBe(rmStock);
  });

  test('completeDayRun discards unused empty IN_PROGRESS Day 3 and finishes production when Day 1-2 already allocated 100% mix', async () => {
    const executedSql = [];
    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('SELECT * FROM production_batches WHERE id = $1')) {
          return [{ id: 'batch-1017', reference_no: 'PROD20261017-0001', batch_no: 'PROD20261017-0001', status: 'In Progress', active_day_no: 3, is_finalized: false, net_post_evap_mix_ml: 184212, pause_history: [] }];
        }
        if (sql.includes('SELECT id, status FROM production_batch_days')) {
          return [{ id: 'day-3-id', status: 'IN_PROGRESS' }];
        }
        if (sql.includes('FROM production_batch_allocation')) return [];
        if (sql.includes('mix_after_evap_ml') || sql.includes('net_post_evap_mix_ml')) {
          return [{ net_post_evap_mix_ml: 184212, mix_after_evap_ml: 184212 }];
        }
        if (sql.includes('COALESCE(SUM(allocated_mix_ml), 0)')) {
          return [{ used_ml: 184212 }];
        }
        if (sql.includes("status <> 'IN_PROGRESS'")) {
          return [
            { id: 'day-1', day_no: 1, status: 'COMPLETED', qc_status: 'PASSED', allocated_mix_ml: 130000, total_output_qty: 81, lab_test_required: false, day_batch_code: '171026' },
            { id: 'day-2', day_no: 2, status: 'COMPLETED', qc_status: 'PASSED', allocated_mix_ml: 54212, total_output_qty: 616, lab_test_required: false, day_batch_code: '191026' }
          ];
        }
        if (sql.includes('SELECT * FROM production_batch_days WHERE batch_id = $1 ORDER BY day_no')) {
          return [
            { id: 'day-1', day_no: 1, status: 'COMPLETED', qc_status: 'PASSED', allocated_mix_ml: 130000, total_output_qty: 81, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 0 },
            { id: 'day-2', day_no: 2, status: 'COMPLETED', qc_status: 'PASSED', allocated_mix_ml: 54212, total_output_qty: 616, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 0 }
          ];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        executedSql.push({ sql, params });
        return 1;
      })
    };

    jest.doMock('../../src/database/prisma', () => ({
      $transaction: jest.fn(async (fn) => fn(mockTx)),
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRawUnsafe: jest.fn(async () => [{ count: 1 }])
    }));

    const { completeDayRun } = require('../../src/modules/production/services/standardProductionDay.service');
    const result = await completeDayRun({
      batchId: 'batch-1017',
      dayNo: 3,
      allocations: [],
      finalizeProduction: true,
      operatorName: 'Supervisor'
    });

    expect(result.finalizedEntireProduction).toBe(true);
    expect(result.parentStatus).toBe('Completed');
    expect(result.dayNo).toBe(2);
    expect(result.discardedUnusedDayNo).toBe(3);
    expect(executedSql.some(e => e.sql.includes('DELETE FROM production_batch_days') && e.params[1] === 3)).toBe(true);
    expect(executedSql.some(e => e.sql.includes('UPDATE production_batches') && e.params[1] === 'Completed' && e.params[2] === 2)).toBe(true);
  });

  test('updateCompletedDayRun rejects actualYield = 0 with 422 when base mix is allocated (> 0)', async () => {
    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('SELECT * FROM production_batches WHERE id = $1')) {
          return [{ id: 'batch-1', reference_no: 'PROD-1', active_day_no: 1, net_post_evap_mix_ml: 5000 }];
        }
        if (sql.includes('SELECT * FROM production_batch_days WHERE batch_id = $1 AND id = $2')) {
          return [{ id: 'day-1', batch_id: 'batch-1', day_no: 1, status: 'COMPLETED', production_date: '2026-11-27' }];
        }
        if (sql.includes('FROM production_batch_day_outputs WHERE day_id = $1')) {
          return [{ id: 'out-1', seq: 1, product_id: 'P1', actual_yield: 40, product_rms: [] }];
        }
        if (sql.includes('mix_after_evap_ml') || sql.includes('net_post_evap_mix_ml')) {
          return [{ net_post_evap_mix_ml: 5000, mix_after_evap_ml: 5000 }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async () => 1),
      finishedProduct: {
        findMany: jest.fn(async () => [{ id: 'P1', name: 'Brownie Choco', unit: { abbreviation: 'pcs' } }])
      }
    };

    jest.doMock('../../src/database/prisma', () => ({
      $transaction: jest.fn(async (fn) => fn(mockTx)),
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRawUnsafe: jest.fn(async () => [{ count: 1 }])
    }));

    const { updateCompletedDayRun } = require('../../src/modules/production/services/standardProductionDay.service');
    await expect(updateCompletedDayRun({
      batchId: 'batch-1',
      dayId: 'day-1',
      allocations: [{
        seq: 1,
        productId: 'P1',
        useMould: true,
        capacityMl: 70,
        cavities: 40,
        trays: 1,
        allocatedBaseMl: 2800,
        actualYield: 0,
        productRms: []
      }],
      productYields: [{ seq: 1, productId: 'P1', actualGoodOutput: 0 }]
    })).rejects.toMatchObject({ statusCode: 422 });
  });

  test('getBatchDetails does not resurrect deleted product_rms from stale mould_allocations when DB array is empty', async () => {
    const stale130 = [{ rawMaterialId: 'rm-130', rawMaterialCode: 'RM-00155', rawMaterialName: 'PACKING ROLL 130MM', takenQty: 1, uom: 'kg' }];
    const mockPrisma = {
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batches pb')) {
          return [{
            id: 'b-empty-rm',
            reference_no: 'PROD-EMPTY-RM',
            status: 'Completed',
            is_finalized: true,
            active_day_no: 1,
            mould_allocations: JSON.stringify([{ seq: 1, productId: 'P132', productRms: stale130 }])
          }];
        }
        if (sql.includes('FROM production_batch_days WHERE batch_id = $1 ORDER BY day_no')) {
          return [{ id: 'd-1', batch_id: 'b-empty-rm', day_no: 1, status: 'COMPLETED', allocated_mix_ml: 2000 }];
        }
        if (sql.includes('FROM production_batch_day_outputs o')) {
          return [{
            id: 'out-132',
            day_id: 'd-1',
            day_no: 1,
            seq: 1,
            product_id: 'P132',
            product_name: 'Biscoff',
            use_mould: true,
            allocated_base_ml: 2000,
            actual_yield: 40,
            product_rms: []
          }];
        }
        if (sql.includes('FROM production_batch_allocation pba')) {
          return [{
            seq: 1,
            day_no: 1,
            product_id: 'P132',
            product_name: 'Biscoff',
            use_mould: true,
            allocated_base_ml: 2000,
            actual_yield: 40,
            product_rms: []
          }];
        }
        return [];
      }),
      rawMaterial: { findMany: jest.fn(async () => []) }
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    jest.doMock('../../src/modules/setup/tax.controller', () => ({ getTaxSettingsData: jest.fn(async () => ({})) }));
    const controller = require('../../src/modules/production/standardProduction.controller');

    const req = { params: { id: 'b-empty-rm' }, query: { dayNo: '1' }, user: { role: 'ADMIN' } };
    const res = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    const next = jest.fn();

    await controller.getBatchDetails(req, res, next);
    expect(next).not.toHaveBeenCalled();
    const payload = res.json.mock.calls[0][0];
    expect(Array.isArray(payload.allocations)).toBe(true);
    expect(payload.allocations[0].productRms).toEqual([]);
  });

  test('updateCompletedDayRun with finalizeProduction=true finalizes reopened Day 2 and cleans unused IN_PROGRESS Day 3 when mix is 100% allocated', async () => {
    const executedSql = [];
    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('SELECT * FROM production_batches WHERE id = $1')) {
          return [{ id: 'b-day2-reopen', reference_no: 'PROD-D2', status: 'In Progress', active_day_no: 2, is_finalized: false, net_post_evap_mix_ml: 5000 }];
        }
        if (sql.includes('SELECT * FROM production_batch_days WHERE batch_id = $1 AND id = $2')) {
          return [{ id: 'day-2-id', batch_id: 'b-day2-reopen', day_no: 2, status: 'COMPLETED', production_date: '2026-11-28', day_batch_code: '281126' }];
        }
        if (sql.includes('FROM production_batch_day_outputs WHERE day_id = $1')) {
          return [{ id: 'out-d2', seq: 1, product_id: 'P2', product_name: 'Choco Bar', uom: 'pcs', actual_yield: 30, product_batch_no: '281126-CHOCOBAR-281126', product_serial_no: 'SER-0001', product_rms: [], pushed_to_sales: true }];
        }
        if (sql.includes('mix_after_evap_ml') || sql.includes('net_post_evap_mix_ml')) {
          return [{ net_post_evap_mix_ml: 5000, mix_after_evap_ml: 5000 }];
        }
        if (sql.includes('FROM production_batch_days') && sql.includes('used_other')) {
          return [{ used_other: 2500 }];
        }
        if (sql.includes('COALESCE(SUM(allocated_mix_ml), 0)')) {
          return [{ used_ml: 2500 }];
        }
        if (sql.includes('FROM production_batch_days WHERE batch_id = $1 ORDER BY day_no')) {
          return [
            { id: 'day-1-id', day_no: 1, status: 'COMPLETED', qc_status: 'PASSED', allocated_mix_ml: 2500, total_output_qty: 30, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 0 },
            { id: 'day-2-id', day_no: 2, status: 'COMPLETED', qc_status: 'PASSED', allocated_mix_ml: 2500, total_output_qty: 35, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 0 },
            { id: 'day-3-id', day_no: 3, status: 'IN_PROGRESS', qc_status: 'EXEMPT', allocated_mix_ml: 0, total_output_qty: 0, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 0 }
          ];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        executedSql.push({ sql, params });
        return 1;
      }),
      finishedProduct: {
        findMany: jest.fn(async () => [{ id: 'P2', name: 'Choco Bar', unit: { abbreviation: 'pcs' } }])
      },
      rawMaterial: { findMany: jest.fn(async () => []) }
    };

    jest.doMock('../../src/database/prisma', () => ({
      $transaction: jest.fn(async (fn) => fn(mockTx)),
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRawUnsafe: jest.fn(async () => [{ count: 1 }])
    }));

    const { updateCompletedDayRun } = require('../../src/modules/production/services/standardProductionDay.service');
    const result = await updateCompletedDayRun({
      batchId: 'b-day2-reopen',
      dayId: 'day-2-id',
      allocations: [{
        seq: 1,
        productId: 'P2',
        useMould: true,
        capacityMl: 70,
        cavities: 35,
        trays: 1,
        allocatedBaseMl: 2500,
        actualYield: 35,
        productRms: []
      }],
      productYields: [{ seq: 1, productId: 'P2', actualGoodOutput: 35 }],
      finalizeProduction: true,
      operatorName: 'Supervisor'
    });

    expect(result.finalized).toBe(true);
    expect(executedSql.some(e => e.sql.includes('DELETE FROM production_batch_days d') && e.params[1] === 2)).toBe(true);
    expect(executedSql.some(e => e.sql.includes("SET status = 'Completed'") && e.sql.includes('is_finalized = TRUE'))).toBe(true);
  });

  test('calculateDayProductCosting allocates labour, EB, and overhead by base mix volume (not output pcs) with remainder absorption', () => {
    const { calculateDayProductCosting, round2 } = require('../../src/modules/production/utils/productionCalculation');

    // Mixed Day: large 4L Gallon runs (few units, high mix volume) + Popsicle Mini (126 pcs, 2,000 ml)
    const outputs = [
      { productId: 'G-CHOC', allocatedBaseMl: 237080, productTotalMixMl: 245000, actualYield: 60, baseRmCost: 23841.61, productRmCost: 11700.00 },
      { productId: 'P156', allocatedBaseMl: 2000, productTotalMixMl: 2150, actualYield: 126, baseRmCost: 201.13, productRmCost: 131.22 }
    ];
    const costing = calculateDayProductCosting({
      outputs,
      totalBaseRmCost: 24042.74,
      netPostEvapMixMl: 239080,
      preEvapMixMl: 250000,
      ebTotalCost: 120,
      labourTotalCost: 2500,
      overheadAmt: 100
    });

    const p156 = costing.outputs.find(o => o.productId === 'P156');
    // Share = 2000 / 239080 (~0.8365%), so labour is ~₹20.91 (NOT ₹334.07 from piece-count share 126/186)
    expect(p156.allocatedLabourCost).toBeLessThan(25);
    expect(p156.allocatedEbCost).toBe(1.00);
    expect(p156.allocatedOverheadCost).toBe(0.84);
    expect(p156.unitCost).toBeCloseTo(2.82, 2);

    // Without EB/Overhead, P156 matches ₹2.80/pc
    const costingNoExtra = calculateDayProductCosting({
      outputs,
      totalBaseRmCost: 24042.74,
      netPostEvapMixMl: 239080,
      preEvapMixMl: 250000,
      ebTotalCost: 0,
      labourTotalCost: 2500,
      overheadAmt: 0
    });
    expect(costingNoExtra.outputs.find(o => o.productId === 'P156').unitCost).toBe(2.80);

    // Sum of all output totals matches dayGrandTotal to exact paisa; trailing 0-mix row stays 0
    const threeWay = calculateDayProductCosting({
      outputs: [
        { productId: 'A', allocatedBaseMl: 1000, actualYield: 10, baseRmCost: 100, productRmCost: 0 },
        { productId: 'B', allocatedBaseMl: 1000, actualYield: 20, baseRmCost: 100, productRmCost: 0 },
        { productId: 'C', allocatedBaseMl: 1000, actualYield: 30, baseRmCost: 100, productRmCost: 0 },
        { productId: 'Z', allocatedBaseMl: 0, actualYield: 0, baseRmCost: 0, productRmCost: 0 }
      ],
      totalBaseRmCost: 300,
      netPostEvapMixMl: 3000,
      ebTotalCost: 100,
      labourTotalCost: 100,
      overheadAmt: 50
    });
    expect(threeWay.outputs[2].allocatedLabourCost).toBe(33.34);
    expect(threeWay.outputs[2].allocatedEbCost).toBe(33.34);
    expect(threeWay.outputs[2].allocatedOverheadCost).toBe(16.66);
    expect(threeWay.outputs[3].totalCost).toBe(0);
    const sumTotalCost = round2(threeWay.outputs.reduce((s, o) => s + o.totalCost, 0));
    expect(sumTotalCost).toBe(threeWay.dayGrandTotal);
  });
});
