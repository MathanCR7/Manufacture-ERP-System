import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFullINR,
  formatPageQty,
  computeRmStockPageTotals,
  computeRmInOutMaterialPageTotals,
  computeRmMatrixDatePageTotals,
  computeRmTransactionStreamPageTotals,
} from '../rmStockTotalsUtils.js';

test('formatPageQty and formatFullINR format Indian locales accurately', () => {
  assert.equal(formatPageQty(1234.5678, 3), '1,234.568');
  assert.equal(formatPageQty(0), '0');
  assert.equal(formatFullINR(12543.5), '₹12,543.50');
});

test('computeRmStockPageTotals sums physical, available, WIP and tax valuation across a page', () => {
  const rows = [
    {
      id: 'rm-1',
      currentStock: 100,
      availableQuantity: 80,
      inProgressStock: 20,
      alertLevel: 10,
      hasPo: true,
      valueWithTax: 11800,
      valueWithoutTax: 10000,
      taxValue: 1800,
    },
    {
      id: 'rm-2',
      currentStock: 5,
      availableQuantity: 5,
      alertLevel: 10,
      hasPo: true,
      valueWithTax: 525,
      valueWithoutTax: 500,
      taxValue: 25,
      availableValueWithTax: 525,
      availableValueWithoutTax: 500,
    },
    {
      id: 'rm-3',
      currentStock: 0,
      availableQuantity: 0,
      alertLevel: 0,
      hasPo: false,
      valueWithTax: 999, // ignored when hasPo is false
    },
  ];

  const res = computeRmStockPageTotals(rows);
  assert.equal(res.count, 3);
  assert.equal(res.totalQty, 105);
  assert.equal(res.availableQty, 85);
  assert.equal(res.wipQty, 20);
  assert.equal(res.valueWithTax, 12325);
  assert.equal(res.valueWithoutTax, 10500);
  assert.equal(res.taxValue, 1825);
  // 11800 * (80 / 100) + 525 = 9440 + 525 = 9965
  assert.equal(res.availableValueWithTax, 9965);
  assert.equal(res.availableValueWithoutTax, 8500);
  assert.equal(res.lowStockCount, 2); // rm-2 (5<=10) and rm-3 (0<=0)
  assert.equal(res.valuedCount, 2);
});

test('computeRmInOutMaterialPageTotals sums material summary & matrix columns accurately', () => {
  const rows = [
    {
      id: 'm1',
      currentStock: 50,
      inProgressStock: 10,
      periodInQty: 70,
      periodOutQty: 20,
      valuation: 4500.4,
      hasLabRejection: false,
    },
    {
      id: 'm2',
      currentStock: 25.5,
      availableStock: 25.5,
      inProgressStock: 0,
      periodInQty: 30,
      periodOutQty: 4.5,
      netMovement: 25.5,
      valuation: 1200.6,
      labStatus: 'LAB_REJECTED',
    },
  ];

  const res = computeRmInOutMaterialPageTotals(rows);
  assert.equal(res.count, 2);
  assert.equal(res.totalQty, 75.5);
  assert.equal(res.wipQty, 10);
  assert.equal(res.availableQty, 65.5);
  assert.equal(res.inQty, 100);
  assert.equal(res.outQty, 24.5);
  assert.equal(res.netQty, 75.5);
  assert.equal(res.valuation, 5701);
  assert.equal(res.wipMaterialCount, 1);
  assert.equal(res.rejectedCount, 1);
});

test('computeRmMatrixDatePageTotals computes per-date sums and respects movementFilter', () => {
  const rows = [{ id: 'm1' }, { id: 'm2' }];
  const matrixData = {
    m1: { '10-12-2026': { inQty: 12, outQty: 3, wipQty: 2 } },
    m2: { '10-12-2026': { inQty: 8.5, outQty: 1.5, wipQty: 0 } },
  };
  const dates = ['10-12-2026', '11-12-2026'];

  const all = computeRmMatrixDatePageTotals(rows, matrixData, dates, 'ALL');
  assert.deepEqual(all['10-12-2026'], { inQty: 20.5, outQty: 4.5, wipQty: 2 });
  assert.deepEqual(all['11-12-2026'], { inQty: 0, outQty: 0, wipQty: 0 });

  const inOnly = computeRmMatrixDatePageTotals(rows, matrixData, dates, 'IN_ONLY');
  assert.deepEqual(inOnly['10-12-2026'], { inQty: 20.5, outQty: 0, wipQty: 0 });

  const wipOnly = computeRmMatrixDatePageTotals(rows, matrixData, dates, 'IN_PROGRESS');
  assert.deepEqual(wipOnly['10-12-2026'], { inQty: 0, outQty: 0, wipQty: 2 });
});

test('computeRmTransactionStreamPageTotals separates IN, OUT, WIP and rejected transactions', () => {
  const txs = [
    { flow: 'IN', quantity: 100, amount: 5200 },
    { flow: 'OUT', quantity: 24.5, amount: 1274 },
    { flow: 'OUT', isInProgress: true, quantity: 12, amount: 624 },
    { flow: 'IN', quantity: 5, amount: 300, isLabRejected: true },
  ];

  const res = computeRmTransactionStreamPageTotals(txs);
  assert.equal(res.count, 4);
  assert.equal(res.inQty, 105);
  assert.equal(res.inCount, 2);
  assert.equal(res.inAmount, 5500);
  assert.equal(res.outQty, 24.5);
  assert.equal(res.outCount, 1);
  assert.equal(res.outAmount, 1274);
  assert.equal(res.wipQty, 12);
  assert.equal(res.wipCount, 1);
  assert.equal(res.wipAmount, 624);
  assert.equal(res.totalAmount, 7398);
  assert.equal(res.rejectedCount, 1);
});
