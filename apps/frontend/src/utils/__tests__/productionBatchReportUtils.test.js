import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMlAndLtr,
  normalizeProductionBatchesPayload,
  sliceBatchDrilldownData,
} from '../productionBatchReportUtils.js';

test('normalizeProductionBatchesPayload safely defaults empty payloads', () => {
  const norm = normalizeProductionBatchesPayload(null);
  assert.equal(norm.summary.totalBatches, 0);
  assert.equal(norm.summary.totalGrandCost, 0);
  assert.deepEqual(norm.batches, []);
  assert.deepEqual(norm.charts.batchCostComposition, []);
});

test('normalizeProductionBatchesPayload preserves all production and behavior collections cleanly', () => {
  const payload = normalizeProductionBatchesPayload({
    summary: {
      totalBatches: 5,
      totalDaysCount: 14,
      totalGrandCost: 138917.74,
      totalPreEvapLtr: 1056.56,
      totalPostEvapLtr: 852.3,
    },
    batches: [{ id: 'b1', referenceNo: 'PROD20261127-0001' }],
    days: [{ id: 'd1', batchId: 'b1', dayNo: 1 }],
    outputs: [{ id: 'o1', batchId: 'b1', actualYield: 44 }],
    baseFormulations: [{ id: 'f1', batchId: 'b1', rmCode: 'RM-00001', formulationLabel: '100.000%' }],
    rmAllocations: [{ id: 'r1', batchId: 'b1', code: 'RM-00156' }],
    stockLots: [{ id: 'l1', batchId: 'b1', remainingQty: 44 }],
    charts: {
      batchCostComposition: [{ name: 'PROD20261127-0001', totalCost: 47131.84 }],
    },
  });

  assert.equal(payload.summary.totalBatches, 5);
  assert.equal(payload.summary.totalGrandCost, 138917.74);
  assert.equal(payload.batches.length, 1);
  assert.equal(payload.charts.batchCostComposition.length, 1);

  const sliced = sliceBatchDrilldownData(payload, 'b1');
  assert.equal(sliced.batch.referenceNo, 'PROD20261127-0001');
  assert.equal(sliced.days.length, 1);
  assert.equal(sliced.outputs.length, 1);
  assert.equal(sliced.baseFormulations.length, 1);
  assert.equal(sliced.rmAllocations.length, 1);
  assert.equal(sliced.stockLots.length, 1);
  assert.equal(sliceBatchDrilldownData(payload, 'missing'), null);
});

test('formatMlAndLtr formats Indian ml and liters cleanly', () => {
  assert.equal(formatMlAndLtr(326200), '3,26,200 ml / 326.2 L');
});
