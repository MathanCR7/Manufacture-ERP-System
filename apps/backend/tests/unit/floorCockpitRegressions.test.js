describe('Floor Cockpit Regressions: Packaging Removal, Non-Zero Yield, and Live UOM/Alt-UOM Sync', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  test('rmUomNormalize.enrichProductRmWithMaster keeps DB-updated RM-00156 pcs (44 pcs), repairs base rate, and applies live updated Alt-UOM factor (600 -> 500)', () => {
    const { enrichProductRmWithMaster, resolveProductRmBaseQty } = require('../../src/utils/rmUomNormalize');

    const storedPrmUpdatedInDbToPcs = {
      rmId: '4cd1ffe2-f466-4e27-b47e-d78715a11b8c',
      rawMaterialId: '4cd1ffe2-f466-4e27-b47e-d78715a11b8c',
      rmCode: 'RM-00156',
      rmName: 'PACKING ROLL 170MM',
      uom: 'pcs',
      primaryUom: 'kg',
      hasAlternateUom: true,
      alternateUom: 'pcs',
      conversionFactor: 600,
      baseRatePerUnit: 295,
      takenQty: 44,
      qty: 44,
      unitRate: 296.21, // stale base kg rate left on line
      allocatedBatches: [
        {
          batchId: 'lot-170-1',
          lotNumber: 'BATCH-DIRECT',
          allocatedQty: 0.073333,
          uom: 'kg',
          unitRate: 296.21
        }
      ]
    };

    const masterAt600 = {
      id: '4cd1ffe2-f466-4e27-b47e-d78715a11b8c',
      code: 'RM-00156',
      name: 'PACKING ROLL 170MM',
      unitId: 'kg',
      hasAlternateUom: true,
      alternateUom: 'pcs',
      baseUomQty: 1,
      alternateUomQty: 600,
      conversionFactor: 600,
      ratePerUnit: 295
    };

    const synced600 = enrichProductRmWithMaster(storedPrmUpdatedInDbToPcs, masterAt600);
    expect(synced600.uom).toBe('pcs');
    expect(synced600.takenQty).toBe(44);
    expect(synced600.activeEntryMode).toBe('ALT');
    expect(synced600.conversionFactor).toBe(600);
    expect(synced600.baseTakenQty).toBeCloseTo(0.073333, 5);
    expect(synced600.unitRate).toBeCloseTo(296.21 / 600, 4);
    expect(synced600.totalCost).toBeCloseTo(44 * (296.21 / 600), 1);
    expect(resolveProductRmBaseQty(synced600, masterAt600)).toBeCloseTo(0.073333, 5);

    // User now edits RM Setup to 1 kg = 500 pcs and Rs. 300/kg
    const storedAt600Rate = {
      ...synced600,
      unitRate: Number((295 / 600).toFixed(4)),
      baseRatePerUnit: 295,
      allocatedBatches: []
    };
    const masterUpdatedTo500 = {
      ...masterAt600,
      alternateUomQty: 500,
      conversionFactor: 500,
      ratePerUnit: 300
    };

    const synced500 = enrichProductRmWithMaster(storedAt600Rate, masterUpdatedTo500);
    expect(synced500.uom).toBe('pcs');
    expect(synced500.takenQty).toBe(44);
    expect(synced500.conversionFactor).toBe(500);
    expect(synced500.baseUomQty).toBe(1);
    expect(synced500.alternateUomQty).toBe(500);
    expect(synced500.baseTakenQty).toBeCloseTo(44 / 500, 6);
    expect(synced500.unitRate).toBeCloseTo(0.6, 4);
  });

  test('isPackagingMaterial handles RM-00156 even with legacy kg UOM and never adds mix volume', () => {
    const { isPackagingMaterial, calculateAllocations } = require('../../src/modules/production/utils/productionCalculation');

    expect(isPackagingMaterial({
      rmCode: 'RM-00156',
      rmName: 'PACKING ROLL 170MM',
      uom: 'kg'
    })).toBe(true);

    const calc = calculateAllocations({
      availableMixMl: 5000,
      allocations: [
        {
          productId: 'P1',
          useMould: true,
          capacityMl: 50,
          cavities: 42,
          trays: 1,
          allocatedBaseMl: 2100,
          actualYield: 42,
          productRms: [
            { rmCode: 'RM-00156', rmName: 'PACKING ROLL 170MM', uom: 'kg', takenQty: 42 }
          ]
        }
      ]
    });

    expect(calc.isValid).toBe(true);
    expect(calc.allocations[0].productTotalMixMl).toBe(2100);
  });

  test('saveAllocations rejects ZERO_ACTUAL_YIELD when base mix > 0 and enriches productRms via live RM master map', async () => {
    const executedSql = [];
    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM production_batches WHERE id = $1')) {
          return [{ id: 'batch-1', reference_no: 'PROD-1', active_day_no: 2, short_batch_code: '271126', eb_rate_per_unit: 8.5 }];
        }
        if (sql.includes('SELECT mix_after_evap_ml')) {
          return [{ mix_after_evap_ml: 10000 }];
        }
        if (sql.includes('COALESCE(SUM(allocated_mix_ml), 0)')) {
          return [{ used_ml: 2000 }];
        }
        if (sql.includes('SELECT id, status FROM production_batch_days')) {
          return [{ id: 'day-2-id', status: 'IN_PROGRESS' }];
        }
        if (sql.includes('FROM "RawMaterial"') && !sql.includes('WHERE id = $1')) {
          return [{
            id: 'rm-170',
            code: 'RM-00156',
            name: 'PACKING ROLL 170MM',
            unit_abbr: 'kg',
            unit_name: 'Kilogram',
            unitId: 'kg',
            hasAlternateUom: true,
            alternateUom: 'pcs',
            baseUomQty: 1,
            alternateUomQty: 600,
            conversionFactor: 600,
            ratePerUnit: 295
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
      $transaction: jest.fn(async (fn) => fn(mockTx)),
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (/FROM\s+production_batches\b/i.test(sql)) {
          return [{ id: 'batch-1', status: 'In Progress', quantity: 10, is_finalized: false, active_day_no: 2 }];
        }
        return [];
      })
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    jest.doMock('../../src/modules/setup/tax.controller', () => ({ getTaxSettingsData: jest.fn() }));
    const controller = require('../../src/modules/production/standardProduction.controller');

    // 1. Reject actualYield = 0 when mix > 0 (saveAllocations responds directly with HTTP 422)
    const zeroRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const nextZero = jest.fn();
    await controller.saveAllocations({
      params: { id: 'batch-1' },
      body: {
        dayNo: 2,
        allocations: [
          {
            seq: 1,
            productId: 'P-ZERO',
            useMould: true,
            capacityMl: 50,
            cavities: 42,
            trays: 1,
            allocatedBaseMl: 2000,
            actualYield: 0,
            productRms: []
          }
        ]
      }
    }, zeroRes, nextZero);

    expect(nextZero).not.toHaveBeenCalled();
    expect(zeroRes.status).toHaveBeenCalledWith(422);
    const zeroPayload = zeroRes.json.mock.calls[0][0];
    expect(zeroPayload.errors.some(e => e.type === 'ZERO_ACTUAL_YIELD')).toBe(true);

    // 2. Accept positive yield and persist enriched RM-00156 without re-adding RM-00155
    const okRes = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const nextOk = jest.fn();
    await controller.saveAllocations({
      params: { id: 'batch-1' },
      body: {
        dayNo: 2,
        allocations: [
          {
            seq: 1,
            productId: 'P-OK',
            productName: 'Biscoff P148',
            useMould: true,
            capacityMl: 50,
            cavities: 42,
            trays: 1,
            allocatedBaseMl: 2000,
            actualYield: 44,
            productRms: [
              {
                rmId: 'rm-170',
                rmCode: 'RM-00156',
                rmName: 'PACKING ROLL 170MM',
                uom: 'pcs',
                takenQty: 44,
                qty: 44,
                conversionFactor: 500, // stale client factor
                unitRate: 295 // unscaled base rate
              }
            ]
          }
        ]
      }
    }, okRes, nextOk);

    expect(nextOk).not.toHaveBeenCalled();
    expect(okRes.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));

    const insertAlloc = executedSql.find(e => e.sql.includes('INSERT INTO production_batch_allocation'));
    expect(insertAlloc).toBeDefined();
    const persistedPrms = JSON.parse(insertAlloc.params[18]);
    expect(persistedPrms).toHaveLength(1);
    expect(persistedPrms[0].rmCode).toBe('RM-00156');
    expect(persistedPrms[0].uom).toBe('pcs');
    expect(persistedPrms[0].takenQty).toBe(44);
    expect(persistedPrms[0].conversionFactor).toBe(600);
    expect(persistedPrms[0].unitRate).toBeCloseTo(295 / 600, 4);
  });

  test('updateCompletedDayRun after Reopen & Resume keeps removed RM-00155 deleted, restores its stock, and blocks 0 actualYield when mix > 0', async () => {
    const executedSql = [];
    const oldOutputs = [
      {
        id: 'out-biscoff',
        day_no: 1,
        day_id: 'day-1-id',
        seq: 1,
        product_id: 'P-BISCOFF',
        product_name: 'Biscoff (P148)',
        uom: 'pcs',
        use_mould: true,
        mould_id: null,
        capacity_ml: 50,
        cavities: 42,
        trays: 1,
        waste_mode: 'PERCENT',
        waste_value: 0,
        allocated_base_ml: 2000,
        waste_ml: 0,
        theoretical_qty: 44,
        actual_yield: 44,
        reject_output: 0,
        product_batch_no: '271126-BISCOFF-271126',
        product_serial_no: 'SER-0001',
        company_prefix: 'LEO',
        serial_seq: 1,
        pushed_to_sales: true,
        qc_status: 'EXEMPT',
        lab_test_required: false,
        product_rms: [
          {
            rmId: 'rm-130',
            rawMaterialId: 'rm-130',
            rmCode: 'RM-00155',
            rmName: 'PACKING ROLL 130MM',
            uom: 'kg',
            takenQty: 1,
            qty: 1,
            unitRate: 280,
            allocatedBatches: [{ batchId: 'lot-130', lotNumber: 'LOT-130', allocatedQty: 1, uom: 'kg', unitRate: 280 }]
          },
          {
            rmId: 'rm-170',
            rawMaterialId: 'rm-170',
            rmCode: 'RM-00156',
            rmName: 'PACKING ROLL 170MM',
            uom: 'pcs',
            takenQty: 44,
            qty: 44,
            unitRate: 0.4917,
            allocatedBatches: [{ batchId: 'lot-170', lotNumber: 'LOT-170', allocatedQty: 0.073333, uom: 'kg', unitRate: 295 }]
          }
        ]
      }
    ];

    const mockTx = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (/FROM\s+production_batches\b/i.test(sql)) {
          return [{ id: 'b-reopen', reference_no: 'PROD20261127-0001', status: 'In Progress', active_day_no: 2, short_batch_code: '271126', eb_rate_per_unit: 8.5 }];
        }
        if (/FROM\s+production_batch_days\b/i.test(sql) && /WHERE\s+(id|batch_id)\s*=/i.test(sql) && !/ORDER\s+BY\s+day_no/i.test(sql) && !/used_other/i.test(sql)) {
          return [{ id: 'day-1-id', batch_id: 'b-reopen', day_no: 1, status: 'COMPLETED', qc_status: 'EXEMPT', day_batch_code: '271126', eb_rate_per_unit: 8.5 }];
        }
        if (/FROM\s+production_batch_day_outputs\s+WHERE\s+day_id/i.test(sql)) {
          return oldOutputs;
        }
        if (sql.includes('used_other')) {
          return [{ used_other: 0 }];
        }
        if (sql.includes('mix_after_evap_ml') || sql.includes('net_post_evap_mix_ml')) {
          return [{ net_post_evap_mix_ml: 5000, mix_after_evap_ml: 5000 }];
        }
        if (sql.includes('FROM "RawMaterial"') && !sql.includes('WHERE id = $1')) {
          return [{
            id: 'rm-170',
            code: 'RM-00156',
            name: 'PACKING ROLL 170MM',
            unit_abbr: 'kg',
            unit_name: 'Kilogram',
            unitId: 'kg',
            hasAlternateUom: true,
            alternateUom: 'pcs',
            baseUomQty: 1,
            alternateUomQty: 600,
            conversionFactor: 600,
            ratePerUnit: 295
          }];
        }
        if (sql.includes('FROM "InventoryBatch" WHERE id = $1')) {
          return [{ id: 'lot-130', netQty: 5, receivedQty: 10, rawMaterialId: 'rm-130' }];
        }
        if (/FROM\s+production_batch_days\s+WHERE\s+batch_id\s*=\s*\$1\s+ORDER\s+BY\s+day_no/i.test(sql)) {
          return [
            { id: 'day-1-id', day_no: 1, status: 'COMPLETED', qc_status: 'EXEMPT', allocated_mix_ml: 2000, total_output_qty: 44, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 21.63 },
            { id: 'day-2-id', day_no: 2, status: 'IN_PROGRESS', qc_status: 'EXEMPT', allocated_mix_ml: 0, total_output_qty: 0, total_rejected_qty: 0, eb_total_cost: 0, labour_total_cost: 0, overhead_amt: 0, product_rm_cost: 0 }
          ];
        }
        if (/FROM\s+production_batch_day_outputs\b/i.test(sql) && /ORDER\s+BY\s+o\.day_no/i.test(sql)) {
          return [{ ...oldOutputs[0], product_rms: oldOutputs[0].product_rms.slice(1) }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...params) => {
        executedSql.push({ sql, params });
        return 1;
      }),
      finishedProduct: {
        findMany: jest.fn(async () => [{ id: 'P-BISCOFF', name: 'Biscoff (P148)', unit: { abbreviation: 'pcs' } }])
      },
      rawMaterial: {
        findMany: jest.fn(async () => [
          { id: 'rm-130', code: 'RM-00155', name: 'PACKING ROLL 130MM', unitId: 'kg', hasAlternateUom: false, conversionFactor: 1 },
          { id: 'rm-170', code: 'RM-00156', name: 'PACKING ROLL 170MM', unitId: 'kg', hasAlternateUom: true, alternateUom: 'pcs', conversionFactor: 600, baseUomQty: 1, alternateUomQty: 600 }
        ])
      }
    };

    jest.doMock('../../src/database/prisma', () => ({
      $transaction: jest.fn(async (fn) => fn(mockTx)),
      $executeRawUnsafe: jest.fn(async () => 1),
      $queryRawUnsafe: jest.fn(async () => [])
    }));

    const { updateCompletedDayRun, getBatchDaysData } = require('../../src/modules/production/services/standardProductionDay.service');

    // First verify 0 yield is rejected when allocatedBaseMl > 0
    await expect(updateCompletedDayRun({
      batchId: 'b-reopen',
      dayId: 'day-1-id',
      allocations: [{
        seq: 1,
        productId: 'P-BISCOFF',
        useMould: true,
        capacityMl: 50,
        cavities: 42,
        trays: 1,
        allocatedBaseMl: 2000,
        actualYield: 0,
        productRms: oldOutputs[0].product_rms.slice(1)
      }],
      productYields: [{ seq: 1, productId: 'P-BISCOFF', actualGoodOutput: 0 }],
      operatorName: 'Supervisor'
    })).rejects.toMatchObject({ statusCode: 422 });

    // Now save Day 1 without RM-00155 and valid yield 44
    const updatedRes = await updateCompletedDayRun({
      batchId: 'b-reopen',
      dayId: 'day-1-id',
      allocations: [{
        seq: 1,
        productId: 'P-BISCOFF',
        useMould: true,
        capacityMl: 50,
        cavities: 42,
        trays: 1,
        allocatedBaseMl: 2000,
        actualYield: 44,
        productRms: [oldOutputs[0].product_rms[1]] // RM-00155 removed!
      }],
      productYields: [{ seq: 1, productId: 'P-BISCOFF', actualGoodOutput: 44 }],
      operatorName: 'Supervisor'
    });

    expect(updatedRes).toBeDefined();

    // Verify RM-00155 stock was restored (+1 kg)
    const rmRestore = executedSql.find(e => e.sql.includes('UPDATE "RawMaterial"') && e.params[1] === 'rm-130');
    expect(rmRestore).toBeDefined();
    expect(rmRestore.params[0]).toBe(1);

    // Verify persisted outputs, allocations, and mould_allocations exclude RM-00155 and retain RM-00156 as pcs
    const updOutputSql = executedSql.find(e => e.sql.includes('UPDATE production_batch_day_outputs'));
    expect(updOutputSql).toBeDefined();
    const persistedOutputPrms = JSON.parse(updOutputSql.params[18]);
    expect(persistedOutputPrms.map(p => p.rmCode)).toEqual(['RM-00156']);
    expect(persistedOutputPrms[0].uom).toBe('pcs');
    expect(persistedOutputPrms[0].takenQty).toBe(44);

    const updBatchMirror = executedSql.find(e => e.sql.includes('SET mould_allocations = $2::jsonb'));
    expect(updBatchMirror).toBeDefined();
    const mirroredAllocs = JSON.parse(updBatchMirror.params[1]);
    expect(mirroredAllocs[0].productRms.map(p => p.rmCode)).toEqual(['RM-00156']);

    const reloadedDays = await getBatchDaysData(mockTx, 'b-reopen', true);
    expect(reloadedDays[0].outputs[0].productRms.map(p => p.rmCode)).toEqual(['RM-00156']);
    expect(reloadedDays[0].outputs[0].productRms[0].uom).toBe('pcs');
  });
});
