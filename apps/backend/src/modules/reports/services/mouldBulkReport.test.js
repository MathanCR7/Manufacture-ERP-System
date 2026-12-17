const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildMouldBulkReport,
  classifyAddedMaterialRole,
  resolveBulkContainerMeta,
} = require('./mouldBulkReport.service');

test('classifyAddedMaterialRole accurately separates STICK, PACKING, and FLAVOUR additions', () => {
  assert.equal(classifyAddedMaterialRole('RM-00120', 'STICK 144 MM', 'Wooden Stick'), 'STICK');
  assert.equal(classifyAddedMaterialRole('RM-00119', 'STICK 65 MM', 'Wooden Stick'), 'STICK');
  assert.equal(classifyAddedMaterialRole('RM-00156', 'PACKING ROLL 170MM', 'Packing'), 'PACKING');
  assert.equal(classifyAddedMaterialRole('RM-00121', 'GALLON BOX 4LTR', 'Packaging'), 'PACKING');
  assert.equal(classifyAddedMaterialRole('RM-00110', 'BISCUITS', 'Biscuit'), 'FLAVOUR');
});

test('resolveBulkContainerMeta classifies 4L Gallon vs Direct Liter pours cleanly', () => {
  const gallon = resolveBulkContainerMeta({
    bulk_uom: null,
    uom_label: 'Gallon',
    product_name: 'Vanilla Gallon 4L',
    category_name: 'Gallon',
  });
  assert.equal(gallon.key, 'BULK-GALLON');
  assert.equal(gallon.uom, 'Gallon');

  const direct = resolveBulkContainerMeta({
    bulk_uom: 'LITER',
    uom_label: 'Ltr',
    product_name: 'Vanilla Bulk Direct',
    category_name: 'Bulk Liter',
  });
  assert.equal(direct.key, 'BULK-LITER');
  assert.equal(direct.uom, 'Ltr');
});

function createMockPrisma() {
  return {
    $queryRawUnsafe: async (sql) => {
      const q = String(sql);
      if (q.includes('FROM production_batches pb')) {
        return [
          {
            id: 'batch-1',
            reference_no: 'PROD20261201-0001',
            batch_no: '011226',
            production_type: 'STANDARD',
            status: 'COMPLETED',
            qc_status: 'PASSED',
            start_date: '2026-12-01T00:00:00.000Z',
            complete_date: '2026-12-01T08:00:00.000Z',
            created_at: '2026-12-01T00:00:00.000Z',
            sub_total: 1500,
            grand_total: 1700,
            labour_total_cost: 200,
            eb_total_cost: 0,
            overhead_amt: 0,
            wastage_amt: 0,
            merged_pre_evap_ml: 10000,
            evaporation_rate_pct: 10,
            evaporation_loss_ml: 1000,
            net_post_evap_mix_ml: 9000,
            base_name: 'Classic Mix',
            base_code: 'BM-01',
          },
        ];
      }
      if (q.includes('FROM production_batch_days d')) {
        return [
          {
            id: 'day-1',
            batch_id: 'batch-1',
            day_no: 1,
            production_date: '2026-12-01T00:00:00.000Z',
            day_batch_code: '011226',
            status: 'COMPLETED',
            allocated_mix_ml: 6000,
            waste_ml: 0,
            labour_total_cost: 200,
            eb_total_cost: 0,
            overhead_amt: 0,
          },
        ];
      }
      if (q.includes('FROM production_batch_day_outputs o')) {
        return [
          // Run 1: True Mould line SG-6016
          {
            id: 'out-1',
            batch_id: 'batch-1',
            day_id: 'day-1',
            day_no: 1,
            seq: 1,
            product_id: 'p-1',
            product_code: 'P133',
            product_name: 'Biscoff Bar',
            category_name: 'Kulfi & Stick',
            subcategory_name: 'Bar',
            uom_label: 'pcs',
            bulk_uom: null,
            sale_price: 50,
            cgst: 2.5,
            sgst: 2.5,
            igst: 0,
            product_batch_no: '011226-P133',
            use_mould: true,
            mould_id: 'm-6016',
            mould_code: 'SG-6016',
            mould_name: 'Large Flat Stick',
            mould_category: 'Silicone Stick',
            capacity_ml: 60,
            cavities: 16,
            trays: 3,
            allocated_base_ml: 2000,
            waste_ml: 50,
            theoretical_qty: 48,
            actual_yield: 44,
            reject_output: 0,
            base_rm_cost: 200,
            product_rm_cost: 131.75,
            allocated_eb_cost: 0,
            allocated_labour_cost: 66.67,
            total_cost: 398.42,
            unit_cost: 9.05,
            qc_status: 'PASSED',
            product_rms: [
              {
                rawMaterialId: 'rm-flavour',
                rmCode: 'RM-00110',
                rmName: 'BISCUITS',
                category: 'Biscuit',
                uom: 'gm',
                takenQty: 150,
                unitRate: 0.6667,
                totalCost: 100,
                taxPercent: 5,
                allocatedBatches: [{ lotNumber: 'LOT-BIS-1', uom: 'gm', allocatedQty: 150 }],
              },
              {
                rawMaterialId: 'rm-stick',
                rmCode: 'RM-00120',
                rmName: 'STICK 144 MM',
                category: 'Wooden Stick',
                uom: 'Nos',
                takenQty: 44,
                unitRate: 0.23,
                totalCost: 10.12,
                taxPercent: 5,
                allocatedBatches: [{ lotNumber: 'LOT-STK-1', uom: 'Nos', allocatedQty: 44 }],
              },
              {
                rawMaterialId: 'rm-pack',
                rmCode: 'RM-00156',
                rmName: 'PACKING ROLL 170MM',
                category: 'Packing',
                uom: 'pcs',
                primaryUom: 'kg',
                alternateUom: 'pcs',
                conversionFactor: 600,
                takenQty: 44,
                unitRate: 0.4917,
                totalCost: 21.63,
                taxPercent: 18,
                allocatedBatches: [{ lotNumber: 'LOT-PKG-1', uom: 'kg', allocatedQty: 0.0733 }],
              },
            ],
            day_production_date: '2026-12-01T00:00:00.000Z',
          },
          // Run 2 & 3: Bulk Gallon with stale mould_code & mixed casing in product_name
          {
            id: 'out-2',
            batch_id: 'batch-1',
            day_id: 'day-1',
            day_no: 1,
            seq: 2,
            product_id: 'p-2',
            product_code: 'BG101',
            product_name: 'VANILLA',
            category_name: 'Gallon',
            subcategory_name: 'Classic',
            uom_label: 'Gallon',
            bulk_uom: null,
            sale_price: 400,
            cgst: 2.5,
            sgst: 2.5,
            igst: 0,
            product_batch_no: '011226-BG101',
            use_mould: false,
            mould_id: 'm-6016',
            mould_code: 'SG-6016',
            mould_name: 'Large Flat Stick',
            capacity_ml: 0,
            cavities: 1,
            trays: 0,
            allocated_base_ml: 2000,
            waste_ml: 0,
            theoretical_qty: 1,
            actual_yield: 1,
            reject_output: 0,
            base_rm_cost: 200,
            product_rm_cost: 15,
            allocated_eb_cost: 0,
            allocated_labour_cost: 66.67,
            total_cost: 281.67,
            unit_cost: 281.67,
            product_rms: [
              {
                rawMaterialId: 'rm-box',
                rmCode: 'RM-00121',
                rmName: 'GALLON BOX 4LTR',
                category: 'Packaging',
                uom: 'Nos',
                takenQty: 1,
                unitRate: 15,
                totalCost: 15,
                taxPercent: 18,
                allocatedBatches: [{ lotNumber: 'LOT-BOX-1', uom: 'Nos', allocatedQty: 1 }],
              },
            ],
            day_production_date: '2026-12-01T00:00:00.000Z',
          },
          {
            id: 'out-3',
            batch_id: 'batch-1',
            day_id: 'day-1',
            day_no: 1,
            seq: 3,
            product_id: 'p-2',
            product_code: 'BG101',
            product_name: 'Vanilla',
            category_name: 'Gallon',
            subcategory_name: 'Classic',
            uom_label: 'Gallon',
            bulk_uom: null,
            sale_price: 400,
            cgst: 2.5,
            sgst: 2.5,
            igst: 0,
            product_batch_no: '011226-BG101-B',
            use_mould: false,
            mould_id: null,
            mould_code: null,
            capacity_ml: 0,
            cavities: 1,
            trays: 0,
            allocated_base_ml: 2000,
            waste_ml: 0,
            theoretical_qty: 1,
            actual_yield: 1,
            reject_output: 0,
            base_rm_cost: 200,
            product_rm_cost: 15,
            allocated_eb_cost: 0,
            allocated_labour_cost: 66.66,
            total_cost: 281.66,
            unit_cost: 281.66,
            product_rms: [
              {
                rawMaterialId: 'rm-box',
                rmCode: 'RM-00121',
                rmName: 'GALLON BOX 4LTR',
                category: 'Packaging',
                uom: 'Nos',
                takenQty: 1,
                unitRate: 15,
                totalCost: 15,
                taxPercent: 18,
                allocatedBatches: [{ lotNumber: 'LOT-BOX-1', uom: 'Nos', allocatedQty: 1 }],
              },
            ],
            day_production_date: '2026-12-01T00:00:00.000Z',
          },
        ];
      }
      if (q.includes('FROM production_batch_rm_line l')) {
        return [
          {
            id: 'rml-1',
            batch_id: 'batch-1',
            raw_material_id: 'rm-milk',
            uom: 'Ltr',
            taken_qty: 10,
            unit_rate: 90,
            total_cost: 900,
            rm_code: 'RM-00001',
            rm_name: 'MILK RAW',
            conversion_factor: 1,
          },
        ];
      }
      if (q.includes('FROM production_batch_merge')) {
        return [
          {
            batch_id: 'batch-1',
            merged_total_ml: 10000,
            evaporation_pct: 10,
            evaporated_ml: 1000,
            mix_after_evap_ml: 9000,
          },
        ];
      }
      if (q.includes('FROM production_moulds')) {
        return [
          {
            id: 'm-6016',
            mould_code: 'SG-6016',
            mould_name: 'Large Flat Stick',
            mould_category: 'Silicone Stick',
            capacity_ml: 60,
            cavity_count: 16,
            total_nominal_capacity_ml: 960,
            total_sets_in_plant: 10,
            status: 'ACTIVE',
            linked_raw_materials: [],
          },
          {
            id: 'm-2001',
            mould_code: 'SG-2001',
            mould_name: 'Classic Candy 2001',
            mould_category: 'Silicone Stick',
            capacity_ml: 50,
            cavity_count: 20,
            total_nominal_capacity_ml: 1000,
            total_sets_in_plant: 4,
            status: 'ACTIVE',
            linked_raw_materials: [],
          },
        ];
      }
      if (q.includes('FROM finished_product_stock_lots l')) {
        return [];
      }
      return [];
    },
    rawMaterialPO: { findMany: async () => [] },
    rawMaterial: {
      findMany: async () => [
        { id: 'rm-milk', code: 'RM-00001', name: 'MILK RAW', unitId: 'Ltr', conversionFactor: 1 },
        { id: 'rm-flavour', code: 'RM-00110', name: 'BISCUITS', unitId: 'kg', conversionFactor: 1000 },
        { id: 'rm-stick', code: 'RM-00120', name: 'STICK 144 MM', unitId: 'Nos', conversionFactor: 1 },
        { id: 'rm-pack', code: 'RM-00156', name: 'PACKING ROLL 170MM', unitId: 'kg', alternateUom: 'pcs', conversionFactor: 600 },
        { id: 'rm-box', code: 'RM-00121', name: 'GALLON BOX 4LTR', unitId: 'Nos', conversionFactor: 1 },
      ],
    },
  };
}

test('buildMouldBulkReport separates stale-mould-id Bulk runs, computes stick/pack & post-evap cost, and handles ALL filters', async () => {
  const prisma = createMockPrisma();
  const report = await buildMouldBulkReport(prisma, {
    datePreset: 'all',
    mode: 'ALL',
    mouldCode: 'ALL',
    status: 'ALL',
  });

  // Base mix: ₹900 across 9000 ml post-evap -> ₹0.10 / ml -> ₹200 for 2000 ml per run (₹600 across 3 runs)
  assert.equal(report.summary.totalRuns, 3);
  assert.equal(report.summary.batchesCount, 1);

  // Stale mould_id on out-2 must NOT inflate SG-6016 mould runs!
  assert.equal(report.mouldSummary.length, 2);
  const sg6016 = report.mouldSummary.find((m) => m.mouldCode === 'SG-6016');
  const sg2001 = report.mouldSummary.find((m) => m.mouldCode === 'SG-2001');
  assert.equal(sg6016.runsCount, 1);
  assert.equal(sg6016.goodQty, 44);
  assert.equal(sg6016.stickQty, 44);
  assert.equal(sg6016.stickCost, 10.12);
  assert.equal(sg6016.packingQtyEntry, 44);
  assert.equal(sg6016.packingCost, 21.63);
  assert.equal(sg6016.baseMixCost, 200); // 2000 ml * (₹900 / 9000 ml post-evap = ₹0.10/ml)
  assert.equal(sg2001.runsCount, 0);
  assert.equal(sg2001.rank, 2);

  // Bulk Gallon combined BG101 VANILLA + BG101 Vanilla into 1 case-insensitive product row!
  assert.equal(report.bulkSummary.length, 1);
  assert.equal(report.bulkSummary[0].runsCount, 2);
  assert.equal(report.bulkSummary[0].goodQty, 2);
  assert.equal(report.topBulkProducts.length, 1);
  assert.equal(report.topBulkProducts[0].code, 'BG101');
  assert.equal(report.topBulkProducts[0].runsCount, 2);
  assert.equal(report.topBulkProducts[0].goodQty, 2);

  // Stick & Packing matrix normalization check (RM-00156 44 pcs -> 0.0733 kg)
  const packRoll = report.stickAndPackingMaterials.find((s) => s.rmCode === 'RM-00156');
  assert.equal(packRoll.entryQty, 44);
  assert.equal(packRoll.baseUom, 'kg');
  assert.ok(Math.abs(packRoll.baseQty - 0.0733) < 0.001);
  assert.equal(packRoll.varianceQty, 0);
  assert.equal(packRoll.formatsUsed, 'SG-6016');

  // Ensure JSON serializable with zero Sets/Maps leaking
  const roundTripped = JSON.parse(JSON.stringify(report));
  assert.equal(roundTripped.topBulkProducts[0].batchesCount, 1);
  assert.equal(roundTripped.topBulkProducts[0].batchesSet, undefined);
});
