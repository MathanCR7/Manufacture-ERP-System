import test from 'node:test';
import assert from 'node:assert/strict';
import { getLabStatusBadge, normalizeLabReportsPayload } from '../labReportsUtils.js';

test('getLabStatusBadge maps all GRN, Lab Inventory, and QC states cleanly', () => {
  assert.equal(getLabStatusBadge('LAB_APPROVED', true).label, 'EXEMPT');
  assert.equal(getLabStatusBadge('LAB_APPROVED', false).label, 'APPROVED');
  assert.equal(getLabStatusBadge('LAB_RESAMPLE', false).label, 'RE-SAMPLE');
  assert.equal(getLabStatusBadge('LOW_STOCK', false).label, 'LOW STOCK');
  assert.equal(getLabStatusBadge('CRITICAL', false).label, 'CRITICAL');
  assert.equal(getLabStatusBadge('PENDING_LAB', false).label, 'PENDING LAB');
});

test('normalizeLabReportsPayload applies safe defaults for partial or empty responses', () => {
  const empty = normalizeLabReportsPayload({});
  assert.equal(empty.summary.grns.totalGrns, 0);
  assert.equal(empty.summary.grns.withTax, 0);
  assert.equal(empty.summary.rmLab.passRatePct, 100);
  assert.equal(empty.summary.categories.totalCategories, 0);
  assert.equal(empty.summary.labInventory.totalItems, 0);
  assert.equal(empty.summary.productionQc.pendingQueueCount, 0);
  assert.deepEqual(empty.grns, []);
  assert.deepEqual(empty.charts.grnLabPipeline, []);

  const hydrated = normalizeLabReportsPayload({
    summary: {
      grns: { totalGrns: '42', withoutTax: '468787.5', gstTax: '42945.12', withTax: '511812' },
      rmLab: { completedTestsCount: 5, passRatePct: 100 },
      categories: { totalCategories: 14, totalParametersDefined: 50 },
      productionQc: { totalBatchesCount: 5, exemptBatchesCount: 5 },
    },
    grns: [{ id: 'g1', referenceNo: 'GRN-0001' }],
  });

  assert.equal(hydrated.summary.grns.totalGrns, 42);
  assert.equal(hydrated.summary.grns.withTax, 511812);
  assert.equal(hydrated.summary.categories.totalParametersDefined, 50);
  assert.equal(hydrated.grns.length, 1);
});
