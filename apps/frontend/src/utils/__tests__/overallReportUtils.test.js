import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOverallVisibilityState,
  computeChartComparisonInsights,
  formatCompactInrAxis,
  normalizeOverallAuditPayload,
  resolveSectionVisibility,
} from '../overallReportUtils.js';

test('formatCompactInrAxis renders rupee ticks properly across desktop and compact views', () => {
  assert.equal(formatCompactInrAxis(541277, false), '₹5,41,277.00');
  assert.equal(formatCompactInrAxis(541277, true), '₹5.4L');
  assert.equal(formatCompactInrAxis(9041, true), '₹9k');
  assert.equal(formatCompactInrAxis(450, true), '₹450');
});

test('normalizeOverallAuditPayload returns complete safe structure when payload is empty or partial', () => {
  const empty = normalizeOverallAuditPayload(null);
  assert.equal(empty.purchaseOrders.summary.activeCount, 0);
  assert.equal(empty.purchaseOrders.summary.deletedCount, 0);
  assert.equal(empty.rawMaterials.lotUsage.length, 0);
  assert.equal(empty.production.summary.totalGrandCost, 0);
  assert.equal(empty.productStock.summary.totalProducts, 0);
  assert.equal(empty.sales.summary.invoices.profitAmount, 0);
  assert.equal(empty.charts.financialFlowComparison.length, 0);

  const populated = normalizeOverallAuditPayload({
    purchaseOrders: {
      summary: {
        activeCount: '43',
        deletedCount: '1',
        totalCount: '44',
        active: { exclTax: 496849.51, tax: 44348.22, withTax: 541277, cappedPaid: 480631, dueAmount: 60646 },
        deleted: { exclTax: 8000, tax: 0, withTax: 8000, count: 1 },
      },
      orders: [{ id: 'po-1', referenceNo: 'PO-000044', poStatus: 'APPROVED' }],
    },
    rawMaterials: {
      summary: {
        totalMaterials: 163,
        totalIn: { qty: 96206.05, exclTax: 468787.5, tax: 42945.08, withTax: 511732.58 },
        lotTotals: { lotCount: 109, usedWithTax: 131797.36, remWithTax: 387447.1 },
      },
      lotUsage: [{ id: 'lot-1', poRef: 'PO-000015', lotNumber: 'BATCH-BUTTER-003', usedWithTax: 21252 }],
    },
    production: {
      summary: { totalBatches: 5, totalBaseMixCost: 87417.75, totalAddedRmCost: 23879.99, totalLabourCost: 27500, totalEbCost: 120, totalGrandCost: 138917.74 },
      batches: [{ id: 'b-1', referenceNo: 'PROD20261127-0001', totalCost: 47131.84 }],
    },
    productStock: {
      summary: { totalProducts: 213, stockedCount: 50, currentStock: { qty: 4648.8, costTotal: 121493.7, withTax: 304540.88 } },
    },
    sales: {
      summary: {
        invoices: { count: 2, exclTax: 8610, tax: 430.5, withTax: 9041, costAmount: 6875.65, profitAmount: 1734.35, marginPct: 20.14 },
        returns: { count: 1, exclTax: 400, tax: 20, withTax: 420 },
      },
      customers: [{ id: 'c-1', name: 'SRIDHAR', withTax: 4631, costAmount: 3111.07, profitAmount: 1298.93 }],
    },
  });

  assert.equal(populated.purchaseOrders.summary.activeCount, 43);
  assert.equal(populated.purchaseOrders.summary.deleted.withTax, 8000);
  assert.equal(populated.rawMaterials.lotUsage[0].usedWithTax, 21252);
  assert.equal(populated.production.summary.totalGrandCost, 138917.74);
  assert.equal(populated.productStock.summary.currentStock.costTotal, 121493.7);
  assert.equal(populated.sales.summary.invoices.profitAmount, 1734.35);
  assert.equal(populated.sales.customers[0].costAmount, 3111.07);
});

test('computeChartComparisonInsights computes totals, shares, average, and variance vs average accurately', () => {
  const emptyInsights = computeChartComparisonInsights([], 'withTax');
  assert.equal(emptyInsights.count, 0);
  assert.equal(emptyInsights.total, 0);
  assert.equal(emptyInsights.leader, null);

  const insights = computeChartComparisonInsights(
    [
      { name: 'APPROVED', exclTax: 4000, tax: 200, withTax: 4200 },
      { name: 'PENDING', exclTax: 1800, tax: 90, withTax: 1890 },
      { name: 'DELETED', exclTax: 900, tax: 0, withTax: 900 },
    ],
    'withTax',
    [
      { key: 'exclTax', label: 'Without GST', color: '#257de0' },
      { key: 'withTax', label: 'With GST', color: '#10b981' },
    ]
  );

  assert.equal(insights.count, 3);
  assert.equal(insights.total, 6990);
  assert.equal(insights.average, 2330);
  assert.equal(insights.leader.name, 'APPROVED');
  assert.equal(insights.leader._sharePct, 60.1);
  assert.equal(insights.leader._vsAvgPct, 80.3);
  assert.equal(insights.trailing.name, 'DELETED');
  assert.equal(insights.items[0]._breakdown.length, 2);
});

test('resolveSectionVisibility and buildOverallVisibilityState handle global Off default, On/Off toggles, and section overrides', () => {
  // Default state: global Off -> all chart and table sections hidden
  const initState = buildOverallVisibilityState(false, false, {}, {});
  assert.equal(initState.activeChartSections, 0);
  assert.equal(initState.activeTableSections, 0);
  assert.equal(initState.hasAnyChartVisible, false);
  assert.equal(initState.hasAnyTableVisible, false);
  assert.equal(resolveSectionVisibility(false, {}, 'po'), false);

  // Per-section override turns only PO charts and Sales tables ON while globals remain Off
  const partialState = buildOverallVisibilityState(false, false, { po: true }, { sales: true });
  assert.equal(partialState.charts.po, true);
  assert.equal(partialState.charts.rm, false);
  assert.equal(partialState.activeChartSections, 1);
  assert.equal(partialState.tables.sales, true);
  assert.equal(partialState.tables.po, false);
  assert.equal(partialState.activeTableSections, 1);

  // Global On with empty overrides turns all 6 chart sections & all 5 table sections ON
  const allOn = buildOverallVisibilityState(true, true, {}, {});
  assert.equal(allOn.activeChartSections, 6);
  assert.equal(allOn.activeTableSections, 5);
  assert.equal(allOn.charts.charts, true);
  assert.equal(allOn.tables.prod, true);

  // Per-section Off override hides a single section even when global is On
  const oneOff = buildOverallVisibilityState(true, true, { charts: false }, { rm: false });
  assert.equal(oneOff.charts.charts, false);
  assert.equal(oneOff.activeChartSections, 5);
  assert.equal(oneOff.tables.rm, false);
  assert.equal(oneOff.activeTableSections, 4);
});
