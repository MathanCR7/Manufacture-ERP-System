import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDashboardHeroMetrics } from '../dashboardHeroMetrics.js';

test('resolveDashboardHeroMetrics returns exact zero defaults when no data is present (no hardcoded snapshot numbers)', () => {
  const m = resolveDashboardHeroMetrics(null, null, null);
  assert.equal(m.rmAvailableQty, 0);
  assert.equal(m.rmValuation, 0);
  assert.equal(m.rmValuationLakhs, '0.00');
  assert.equal(m.rmCatalogCount, 0);
  assert.equal(m.rmTotalStock, 0);
  assert.equal(m.rmTotalPoAmount, 0);
  assert.equal(m.rmPeriodIn, 0);
  assert.equal(m.rmPeriodOut, 0);
  assert.equal(m.rmInProgress, 0);
  assert.equal(m.fgAvailableStock, 0);
  assert.equal(m.fgColdRoomCartons, 0);
  assert.equal(m.fgDirectToStockCount, 0);
  assert.equal(m.fgQcHoldCount, 0);
  assert.equal(m.fgProduced, 0);
  assert.equal(m.fgSales, 0);
  assert.equal(m.fgReturns, 0);
});

test('resolveDashboardHeroMetrics preserves genuine 0 values instead of falling back to mock constants', () => {
  const m = resolveDashboardHeroMetrics(
    {
      totalAvailableStock: 0,
      totalRmValuation: 0,
      totalRawMaterials: 163,
      totalStockEver: 0,
      totalPoAmount: 541277,
      totalPeriodIn: 96326.05,
      totalPeriodOut: 0,
      totalInProgressStock: 0,
    },
    {
      totalFinishedGoodsStock: 0,
      coldRoomCartons: 0,
      directToStockCount: 0,
      qcHoldCount: 0,
      totalProduced: 0,
      totalSales: 0,
      totalReturns: 0,
    }
  );
  assert.equal(m.rmAvailableQty, 0);
  assert.equal(m.rmPeriodOut, 0);
  assert.equal(m.rmCatalogCount, 163);
  assert.equal(m.rmTotalPoAmount, 541277);
  assert.equal(m.fgAvailableStock, 0);
  assert.equal(m.fgProduced, 0);
  assert.equal(m.fgSales, 0);
  assert.equal(m.fgQcHoldCount, 0);
});

test('resolveDashboardHeroMetrics maps live API figures cleanly', () => {
  const m = resolveDashboardHeroMetrics(
    {
      totalAvailableStock: 89086.04,
      totalRmValuation: 423131.95,
      totalRawMaterials: 163,
      totalStockEver: 89086.04,
      totalPoAmount: 541277,
      totalPeriodIn: 96326.05,
      totalPeriodOut: 7240.01,
      totalInProgressStock: 0,
    },
    {
      totalFinishedGoodsStock: 4660.8,
      coldRoomCartons: 195,
      directToStockCount: 5,
      qcHoldCount: 0,
      totalProduced: 4672.8,
      totalSales: 12,
      totalReturns: 0,
    }
  );
  assert.equal(m.rmAvailableQty, 89086.04);
  assert.equal(m.rmValuationLakhs, '4.23');
  assert.equal(m.fgAvailableStock, 4660.8);
  assert.equal(m.fgProduced, 4672.8);
  assert.equal(m.fgSales, 12);
});
