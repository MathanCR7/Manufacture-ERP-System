const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildProductionBatchesAuditReport,
  computeBatchFormulationPercentages,
  resolveLineTaxBreakdown,
} = require('./productionBatchesAuditReport.service');
const { resolveDateRange } = require('../../../utils/dateRangePresets');

test('resolveDateRange supports all and all_time presets without clamping to current month', () => {
  const rAll = resolveDateRange('all');
  assert.equal(rAll.preset, 'all');
  assert.equal(rAll.label, 'All Time');
  assert.ok(rAll.startDate <= new Date('2010-01-01T00:00:00Z'));

  const rAllTime = resolveDateRange('ALL_TIME');
  assert.equal(rAllTime.preset, 'all');
});

test('computeBatchFormulationPercentages computes Milk Raw = 100% and normalizes gm/kg/ml/Ltr ratios', () => {
  const formulated = computeBatchFormulationPercentages([
    { rmCode: 'RM-00001', rmName: 'MILK RAW', takenQty: 240, uom: 'Ltr' },
    { rmCode: 'RM-00006', rmName: 'BUTTER RAW', takenQty: 17, uom: 'kg' },
    { rmCode: 'RM-00004', rmName: 'STABLILIZER', takenQty: 1200, uom: 'gm' },
    { rmCode: 'RM-00005', rmName: 'SMP - SRI KRISHNA', takenQty: 20, uom: 'kg' },
    { rmCode: 'RM-00002', rmName: 'SUGAR WHITE', takenQty: 48, uom: 'kg' },
  ]);

  assert.equal(formulated[0].formulationLabel, '100.000%');
  assert.equal(formulated[1].formulationLabel, '7.083%');
  assert.equal(formulated[2].formulationLabel, '0.500%');
  assert.equal(formulated[3].formulationLabel, '8.333%');
  assert.equal(formulated[4].formulationLabel, '20.000%');
});

test('resolveLineTaxBreakdown splits EXCL_GST vs INCL_GST vs NO_GST accurately', () => {
  const taxRef18 = { gstPct: 18, rateWithoutTax: 100, rateWithTax: 118 };
  const bookedExcl = resolveLineTaxBreakdown(10, 100, 1000, taxRef18, 1);
  assert.equal(bookedExcl.exclTax, 1000);
  assert.equal(bookedExcl.tax, 180);
  assert.equal(bookedExcl.withTax, 1180);

  const bookedIncl = resolveLineTaxBreakdown(10, 118, 1180, taxRef18, 1);
  assert.equal(bookedIncl.exclTax, 1000);
  assert.equal(bookedIncl.tax, 180);
  assert.equal(bookedIncl.withTax, 1180);

  const noTax = resolveLineTaxBreakdown(10, 50, 500, null, 1);
  assert.equal(noTax.tax, 0);
  assert.equal(noTax.exclTax, 500);
});

test('buildProductionBatchesAuditReport aggregates multi-day batches, PO zero-GST guard, normalized alt UOMs, moulds, staff & charts', async () => {
  // Ordered query dispatcher matching the 12 Promise.all queries in buildProductionBatchesAuditReport
  let rawCallIdx = 0;
  const rawResponses = [
    // 1. batches
    [
      {
        id: 'batch-1',
        reference_no: 'PROD20261127-0001',
        batch_no: 'PROD20261127-0001',
        production_type: 'STANDARD',
        status: 'Completed',
        qc_status: 'EXEMPT',
        start_date: new Date('2026-11-27T00:00:00Z'),
        complete_date: new Date('2026-11-28T06:00:00Z'),
        created_at: new Date('2026-11-27T00:00:00Z'),
        updated_at: new Date('2026-11-28T06:00:00Z'),
        deleted_at: null,
        is_finalized: true,
        active_day_no: 2,
        completed_days_count: 2,
        short_batch_code: '271126',
        product_id: 'p-1',
        product_code: 'P133',
        product_name: 'Biscoff',
        base_id: 'base-1',
        base_name: 'ICE CREAM BASE',
        base_code: 'ICB',
        template_id: null,
        template_name: null,
        order_id: null,
        order_doc_no: null,
        order_type: null,
        quantity: 200,
        good_quantity: 144,
        rejected_quantity: 0,
        scrap_quantity: 0,
        actual_output: 144,
        sub_total: 1500,
        grand_total: 2500,
        total_cost: 2500,
        cost_per_unit: 17.36,
        yield_percentage: 72,
        labour_total_cost: 800,
        labour_count: 1,
        labour_staff_details: [],
        eb_start_reading: 0,
        eb_end_reading: 10,
        eb_units_kwh: 10,
        eb_rate_per_unit: 10,
        eb_total_cost: 100,
        overhead_amt: 100,
        wastage_amt: 50,
        merged_pre_evap_ml: 20000,
        evaporation_rate_pct: 10,
        evaporation_loss_ml: 2000,
        net_post_evap_mix_ml: 18000,
        remaining_mix_balance_ml: 0,
        shift: 'Morning',
        machine_line: 'Main Processing Line',
        started_by: 'PROD',
        completed_by: 'ADMIN',
        expiry_date: new Date('2027-11-27T00:00:00Z'),
        expiry_days: 365,
        pause_history: [{ dayNo: 1 }],
        timeline_stages: [],
        creator_name: 'ADMIN',
      },
      {
        id: 'batch-del',
        reference_no: 'PROD-DELETED',
        status: 'Draft',
        deleted_at: new Date('2026-11-01T00:00:00Z'),
      },
    ],
    // 2. days
    [
      {
        id: 'day-1',
        batch_id: 'batch-1',
        day_no: 1,
        day_label: 'Day 1',
        production_date: new Date('2026-11-27T00:00:00Z'),
        day_batch_code: '271126',
        status: 'COMPLETED',
        qc_status: 'EXEMPT',
        pushed_to_sales: true,
        opening_mix_ml: 18000,
        allocated_mix_ml: 18000,
        waste_ml: 500,
        remaining_mix_ml: 0,
        total_output_qty: 144,
        total_rejected_qty: 0,
        eb_units_kwh: 10,
        eb_total_cost: 100,
        labour_total_cost: 800,
        overhead_amt: 100,
        base_rm_cost: 1000,
        product_rm_cost: 500,
        day_grand_total: 2500,
        assigned_users: [{ empId: 'VTE01', name: 'VIJAY', role: 'PRODUCTION_STAFF', hours: 8, minutes: 0, amount: 800 }],
        timeline_stages: [{ id: 'ageing', name: 'Ageing', category: 'Mixing', temperature: '4C', durationHours: 1, durationMinutes: 30 }],
      },
    ],
    // 3. dayOutputs
    [
      {
        id: 'out-1',
        batch_id: 'batch-1',
        day_id: 'day-1',
        day_no: 1,
        seq: 1,
        product_id: 'p-1',
        product_code: 'P133',
        product_name: 'Biscoff',
        category_name: 'Popsicle',
        subcategory_name: 'Special',
        uom_label: 'pcs',
        sale_price: 50,
        cgst: 2.5,
        sgst: 2.5,
        igst: 0,
        product_batch_no: 'LOT-BIS-1',
        product_serial_no: 'SER-001',
        use_mould: true,
        mould_id: 'm-1',
        mould_code: 'SG-6016',
        mould_name: 'Big Bar',
        capacity_ml: 72,
        cavities: 44,
        trays: 3,
        allocated_base_ml: 18000,
        waste_ml: 500,
        theoretical_qty: 150,
        actual_yield: 144,
        reject_output: 0,
        base_rm_cost: 1000,
        product_rm_cost: 500,
        allocated_eb_cost: 100,
        allocated_labour_cost: 800,
        total_cost: 2500,
        unit_cost: 17.36,
        qc_status: 'EXEMPT',
        pushed_to_sales: true,
        product_rms: [
          {
            rmId: 'rm-roll',
            rawMaterialId: 'rm-roll',
            rawMaterialCode: 'RM-00156',
            rawMaterialName: 'PACKING ROLL 170MM',
            category: 'Packing Items',
            uom: 'pcs',
            takenQty: 144,
            baseTakenQty: 0.24,
            conversionFactor: 600,
            unitRate: 0.59,
            totalCost: 84.96,
            taxPercent: 18,
            allocatedBatches: [{ lotNumber: 'BATCH-ROLL-1', uom: 'kg', allocatedQty: 0.24, unitRate: 300 }],
          },
          {
            rmId: 'rm-crush',
            rawMaterialId: 'rm-crush',
            rawMaterialCode: 'RM-00111',
            rawMaterialName: 'SPREAD / PASTER',
            category: 'Mix-In',
            uom: 'gm',
            takenQty: 500,
            unitRate: 0.8301,
            totalCost: 415.04,
            addToMix: true,
          },
        ],
        day_production_date: new Date('2026-11-27T00:00:00Z'),
      },
    ],
    // 4. rmLines
    [
      {
        id: 'rl-1',
        batch_id: 'batch-1',
        raw_material_id: 'rm-milk',
        lot_id: 'lot-milk',
        uom: 'Ltr',
        density: 1,
        available_qty: 50,
        required_qty: 18,
        taken_qty: 18,
        evaporates: true,
        merged: true,
        unit_rate: 50,
        total_cost: 900,
        rm_code: 'RM-00001',
        rm_name: 'MILK RAW',
        master_rate: 50,
        conversion_factor: 1,
        lot_batch_no: 'BATCH-MILK-1',
        po_ref: 'PO-000028',
      },
      {
        id: 'rl-2',
        batch_id: 'batch-1',
        raw_material_id: 'rm-sugar',
        lot_id: 'lot-sugar',
        uom: 'kg',
        density: 1,
        available_qty: 20,
        required_qty: 2,
        taken_qty: 2,
        evaporates: true,
        merged: true,
        unit_rate: 50,
        total_cost: 100,
        rm_code: 'RM-00002',
        rm_name: 'SUGAR WHITE',
        master_rate: 50,
        conversion_factor: 1,
        lot_batch_no: 'BATCH-SUGAR-1',
        po_ref: 'PO-000029',
      },
    ],
    // 5. legacyAllocs
    [],
    // 6. legacyUsages
    [],
    // 7. merges
    [{ batch_id: 'batch-1', merged_total_ml: 20000, evaporation_pct: 10, evaporation_applied: true, evaporated_ml: 2000, mix_after_evap_ml: 18000 }],
    // 8. stockLots
    [
      {
        id: 'flot-1',
        product_id: 'p-1',
        product_code: 'P133',
        product_name: 'Biscoff',
        category_name: 'Popsicle',
        batch_id: 'batch-1',
        prod_no: 'PROD20261127-0001',
        day_output_id: 'out-1',
        day_no: 1,
        product_batch_no: 'LOT-BIS-1',
        product_serial_no: 'SER-001',
        initial_qty: 144,
        remaining_qty: 100,
        unit_cost: 17.36,
        qc_status: 'EXEMPT',
        is_sellable: true,
        created_at: new Date('2026-11-27T00:00:00Z'),
      },
    ],
    // 9. moulds
    [{ id: 'm-1', mould_code: 'SG-6016', mould_name: 'Big Bar', mould_category: '6000', capacity_ml: 72, cavity_count: 44 }],
    // 10. bases
    [{ id: 'base-1', name: 'ICE CREAM BASE', code: 'ICB' }],
  ];

  const mockPrisma = {
    $queryRawUnsafe: async () => rawResponses[rawCallIdx++] || [],
    rawMaterialPO: {
      findMany: async () => [
        {
          id: 'po-milk',
          referenceNo: 'PO-000028',
          status: 'APPROVED',
          deletedAt: null,
          subtotal: 5000,
          orderTax: 0,
          grandTotal: 5000,
          // Explicit gstApplicable: false MUST force 0% GST even if stale gstPercentage: 18 exists!
          items: [{ id: 'rm-milk', rmId: 'RM-00001', name: 'MILK RAW', quantity: 100, unitPrice: 50, gstApplicable: false, gstPercentage: 18 }],
        },
        {
          id: 'po-sugar',
          referenceNo: 'PO-000029',
          status: 'APPROVED',
          deletedAt: null,
          subtotal: 1000,
          orderTax: 50,
          grandTotal: 1050,
          items: [{ id: 'rm-sugar', rmId: 'RM-00002', name: 'SUGAR WHITE', quantity: 20, unitPrice: 50, gstApplicable: true, gstPercentage: 5 }],
        },
        {
          id: 'po-roll',
          referenceNo: 'PO-000030',
          status: 'APPROVED',
          deletedAt: null,
          subtotal: 3000,
          orderTax: 540,
          grandTotal: 3540,
          items: [{ id: 'rm-roll', rmId: 'RM-00156', name: 'PACKING ROLL 170MM', quantity: 10, unitPrice: 300, gstApplicable: true, gstPercentage: 18 }],
        },
      ],
    },
    rawMaterial: {
      findMany: async () => [
        { id: 'rm-milk', code: 'RM-00001', name: 'MILK RAW', unitId: 'liter', category: { name: 'Pre Mix Ingredients' } },
        { id: 'rm-sugar', code: 'RM-00002', name: 'SUGAR WHITE', unitId: 'kg', category: { name: 'Pre Mix Ingredients' } },
        { id: 'rm-roll', code: 'RM-00156', name: 'PACKING ROLL 170MM', unitId: 'kg', alternateUom: 'pcs', conversionFactor: 600, category: { name: 'Packing Items' } },
        { id: 'rm-crush', code: 'RM-00111', name: 'SPREAD / PASTER', unitId: 'kg', alternateUom: 'gm', conversionFactor: 1000, category: { name: 'Mix-In' } },
      ],
    },
  };

  const report = await buildProductionBatchesAuditReport(mockPrisma, { datePreset: 'all' });

  // Deleted batch filtered out from main KPIs while recorded in deletedBatchesCount
  assert.equal(report.summary.totalBatches, 1);
  assert.equal(report.summary.deletedBatchesCount, 1);

  // Financial & tax reconciliation
  assert.equal(report.summary.totalBaseMixCost, 1000);
  assert.equal(report.summary.totalPackagingCost, 84.96);
  assert.equal(report.summary.totalFlavoursCost, 415.04);
  assert.equal(report.summary.totalAddedRmCost, 500);
  assert.equal(report.summary.totalLabourCost, 800);
  assert.equal(report.summary.totalEbCost, 100);
  assert.equal(report.summary.totalOverheadCost, 100);
  assert.equal(report.summary.totalGrandCost, 2500);

  // MILK RAW PO gstApplicable: false stays 0 tax (no phantom 18% GST)
  const milkUnique = report.uniqueRmSummary.find((r) => r.code === 'RM-00001');
  assert.equal(milkUnique.tax, 0);
  assert.equal(milkUnique.withTax, 900);

  // PACKING ROLL 170MM (144 pcs @ 600 pcs/kg) normalizes to 0.24 kg in uniqueRmSummary
  const rollUnique = report.uniqueRmSummary.find((r) => r.code === 'RM-00156');
  assert.equal(rollUnique.uom, 'kg');
  assert.equal(rollUnique.consumedQty, 0.24);
  assert.equal(rollUnique.tax, 12.96);
  assert.equal(rollUnique.withTax, 84.96);

  // SPREAD / PASTER (500 gm) normalizes to 0.5 kg in uniqueRmSummary
  const crushUnique = report.uniqueRmSummary.find((r) => r.code === 'RM-00111');
  assert.equal(crushUnique.uom, 'kg');
  assert.equal(crushUnique.consumedQty, 0.5);

  // Stock lot sell-through tracking (144 initial, 100 remaining -> 44 dispatched)
  assert.equal(report.summary.totalLotInitialQty, 144);
  assert.equal(report.summary.totalLotRemQty, 100);
  assert.equal(report.summary.totalLotDispQty, 44);

  // Behaviour aggregations populated
  assert.equal(report.mouldUtilization[0].mouldCode, 'SG-6016');
  assert.equal(report.staffPerformance[0].totalHours, 8);
  assert.equal(report.stageTimeline[0].totalMinutes, 90);
  assert.equal(report.baseFormulations[0].formulationLabel, '100.000%');
  assert.equal(report.baseFormulations[1].formulationLabel, '11.111%');
  assert.equal(report.charts.batchCostComposition.length, 1);
  assert.equal(report.charts.mouldBehavior.length, 1);
});
