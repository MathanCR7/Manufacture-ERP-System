/**
 * Pure normalization, formatting, axis, and CSV helpers for `/reports/overall`.
 * Reuses base numeric, rupee, date, CSV, and chart constants from `rawMaterialsReportUtils.js`.
 */

import {
  REPORT_CHART_COLORS,
  PIE_PALETTE,
  toNum,
  roundN,
  fmtQty,
  fmtInr,
  fmtSignedInr,
  fmtDateISO,
  buildCsvString,
} from './rawMaterialsReportUtils.js';

export {
  REPORT_CHART_COLORS,
  PIE_PALETTE,
  toNum,
  roundN,
  fmtQty,
  fmtInr,
  fmtSignedInr,
  fmtDateISO,
  buildCsvString,
};

export function formatCompactInrAxis(v, compact = false) {
  const num = toNum(v);
  if (!compact) return fmtInr(num);
  if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
  if (Math.abs(num) >= 1000) return `₹${(num / 1000).toFixed(0)}k`;
  return `₹${num}`;
}

/**
 * Computes comparison analytics (total, average, leader, trailing item, % shares & variance vs average)
 * for any chart dataset's primary metric so the interactive Details View gives instant insights.
 */
export function computeChartComparisonInsights(data = [], metricKey = 'withTax', extraSeries = []) {
  const rows = Array.isArray(data) ? data.filter((d) => d && typeof d === 'object') : [];
  if (rows.length === 0) {
    return {
      count: 0,
      total: 0,
      average: 0,
      leader: null,
      trailing: null,
      items: [],
    };
  }

  const values = rows.map((r) => toNum(r[metricKey]));
  const total = roundN(values.reduce((s, v) => s + v, 0), 2);
  const nonZeroVals = values.filter((v) => v > 0);
  const positiveSum = nonZeroVals.reduce((s, v) => s + v, 0);
  const average = rows.length > 0 ? roundN(total / rows.length, 2) : 0;

  const items = rows.map((r, idx) => {
    const val = roundN(toNum(r[metricKey]), 2);
    const sharePct = positiveSum > 0 && val > 0 ? roundN((val / positiveSum) * 100, 1) : 0;
    const vsAvgPct = average > 0 ? roundN(((val - average) / average) * 100, 1) : 0;
    const breakdown = extraSeries.map((s) => ({
      key: s.key,
      label: s.label,
      color: s.color,
      value: roundN(toNum(r[s.key]), 2),
    }));
    return {
      ...r,
      _index: idx,
      _metricValue: val,
      _sharePct: sharePct,
      _vsAvgPct: vsAvgPct,
      _breakdown: breakdown,
    };
  });

  const sorted = [...items].sort((a, b) => b._metricValue - a._metricValue);
  const positiveSorted = sorted.filter((i) => i._metricValue > 0);
  const leader = sorted[0] || null;
  const trailing = positiveSorted.length > 1
    ? positiveSorted[positiveSorted.length - 1]
    : (sorted[sorted.length - 1] || null);

  return {
    count: rows.length,
    total,
    average,
    leader,
    trailing,
    items,
  };
}

function normTaxTriplet(obj = {}, fallbackQty = false) {
  const src = obj && typeof obj === 'object' ? obj : {};
  const res = {
    count: toNum(src.count),
    qty: toNum(src.qty),
    exclTax: toNum(src.exclTax),
    tax: toNum(src.tax),
    withTax: toNum(src.withTax),
    costTotal: toNum(src.costTotal),
  };
  if (fallbackQty) {
    res.addQty = toNum(src.addQty);
    res.subQty = toNum(src.subQty);
    res.netQty = toNum(src.netQty);
  }
  return res;
}

function normSalesDocBucket(obj = {}) {
  const src = obj && typeof obj === 'object' ? obj : {};
  return {
    count: toNum(src.count),
    qty: toNum(src.qty),
    exclTax: toNum(src.exclTax),
    tax: toNum(src.tax),
    freight: toNum(src.freight),
    roundOff: toNum(src.roundOff),
    withTax: toNum(src.withTax),
    costAmount: toNum(src.costAmount),
    profitAmount: toNum(src.profitAmount),
    marginPct: toNum(src.marginPct),
    paidAmount: toNum(src.paidAmount),
    dueAmount: toNum(src.dueAmount),
  };
}

function normPoBucket(obj = {}) {
  const src = obj && typeof obj === 'object' ? obj : {};
  return {
    count: toNum(src.count),
    exclTax: toNum(src.exclTax),
    cgst: toNum(src.cgst),
    sgst: toNum(src.sgst),
    igst: toNum(src.igst),
    tax: toNum(src.tax),
    otherCharges: toNum(src.otherCharges),
    roundOff: toNum(src.roundOff),
    withTax: toNum(src.withTax),
    rawPaid: toNum(src.rawPaid),
    cappedPaid: toNum(src.cappedPaid),
    overpaid: toNum(src.overpaid),
    dueAmount: toNum(src.dueAmount),
    paidCount: toNum(src.paidCount),
    partialCount: toNum(src.partialCount),
    unpaidCount: toNum(src.unpaidCount),
  };
}

/**
 * Safely normalizes the GET `/api/reports/overall` payload so every section card,
 * table, chart, and CSV export renders reliably without null/undefined errors.
 */
export function normalizeOverallAuditPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {};
  const po = src.purchaseOrders || {};
  const poSum = po.summary || {};
  const rm = src.rawMaterials || {};
  const rmSum = rm.summary || {};
  const prod = src.production || {};
  const prodSum = prod.summary || {};
  const pStk = src.productStock || {};
  const pStkSum = pStk.summary || {};
  const sales = src.sales || {};
  const salesSum = sales.summary || {};
  const charts = src.charts || {};

  return {
    snapshotTimestamp: src.snapshotTimestamp || new Date().toISOString(),
    periodLabel: src.periodLabel || 'All Time',
    periodDateRange: src.periodDateRange || 'Cross-Module Lifetime ERP Audit',
    purchaseOrders: {
      summary: {
        activeCount: toNum(poSum.activeCount),
        deletedCount: toNum(poSum.deletedCount),
        totalCount: toNum(poSum.totalCount),
        active: normPoBucket(poSum.active),
        deleted: normPoBucket(poSum.deleted),
        combined: normPoBucket(poSum.combined),
        byPoStatus: Array.isArray(poSum.byPoStatus) ? poSum.byPoStatus : [],
        byPaymentStatus: Array.isArray(poSum.byPaymentStatus) ? poSum.byPaymentStatus : [],
      },
      orders: Array.isArray(po.orders) ? po.orders : [],
    },
    rawMaterials: {
      summary: {
        totalMaterials: toNum(rmSum.totalMaterials),
        categoryCount: toNum(rmSum.categoryCount),
        activeStockCount: toNum(rmSum.activeStockCount),
        zeroStockCount: toNum(rmSum.zeroStockCount),
        lowStockCount: toNum(rmSum.lowStockCount),
        totalIn: normTaxTriplet(rmSum.totalIn),
        wip: normTaxTriplet(rmSum.wip),
        productionUsed: normTaxTriplet(rmSum.productionUsed),
        wastage: normTaxTriplet(rmSum.wastage),
        adjustments: normTaxTriplet(rmSum.adjustments, true),
        resale: {
          count: toNum(rmSum.resale?.count),
          totalDocsCount: toNum(rmSum.resale?.totalDocsCount),
          qty: toNum(rmSum.resale?.qty),
          waitingQty: toNum(rmSum.resale?.waitingQty),
          waitingWithTax: toNum(rmSum.resale?.waitingWithTax),
          costExclTax: toNum(rmSum.resale?.costExclTax),
          costTax: toNum(rmSum.resale?.costTax),
          costWithTax: toNum(rmSum.resale?.costWithTax),
          exclTax: toNum(rmSum.resale?.exclTax),
          tax: toNum(rmSum.resale?.tax),
          withTax: toNum(rmSum.resale?.withTax),
          profit: toNum(rmSum.resale?.profit),
        },
        purchaseReturns: normTaxTriplet(rmSum.purchaseReturns),
        availableStock: normTaxTriplet(rmSum.availableStock),
        currentStock: normTaxTriplet(rmSum.currentStock),
        lotTotals: {
          lotCount: toNum(rmSum.lotTotals?.lotCount),
          usedLotCount: toNum(rmSum.lotTotals?.usedLotCount),
          usedExclTax: toNum(rmSum.lotTotals?.usedExclTax),
          usedTax: toNum(rmSum.lotTotals?.usedTax),
          usedWithTax: toNum(rmSum.lotTotals?.usedWithTax),
          remExclTax: toNum(rmSum.lotTotals?.remExclTax),
          remTax: toNum(rmSum.lotTotals?.remTax),
          remWithTax: toNum(rmSum.lotTotals?.remWithTax),
        },
      },
      materials: Array.isArray(rm.materials) ? rm.materials : [],
      lotUsage: Array.isArray(rm.lotUsage) ? rm.lotUsage : [],
      resaleRows: Array.isArray(rm.resaleRows) ? rm.resaleRows : [],
      wasteRows: Array.isArray(rm.wasteRows) ? rm.wasteRows : [],
      adjustmentRows: Array.isArray(rm.adjustmentRows) ? rm.adjustmentRows : [],
    },
    production: {
      summary: {
        totalBatches: toNum(prodSum.totalBatches),
        standardBatchesCount: toNum(prodSum.standardBatchesCount),
        completedCount: toNum(prodSum.completedCount),
        inProgressCount: toNum(prodSum.inProgressCount),
        draftCount: toNum(prodSum.draftCount),
        totalDaysCount: toNum(prodSum.totalDaysCount),
        totalPreEvapLtr: toNum(prodSum.totalPreEvapLtr),
        totalEvapLossLtr: toNum(prodSum.totalEvapLossLtr),
        totalPostEvapLtr: toNum(prodSum.totalPostEvapLtr),
        totalBaseMixCost: toNum(prodSum.totalBaseMixCost),
        totalAllocatedBaseMixCost: toNum(prodSum.totalAllocatedBaseMixCost),
        totalAddedRmCost: toNum(prodSum.totalAddedRmCost),
        totalRmSubTotal: toNum(prodSum.totalRmSubTotal),
        totalEbCost: toNum(prodSum.totalEbCost),
        totalEbKwh: toNum(prodSum.totalEbKwh),
        totalLabourCost: toNum(prodSum.totalLabourCost),
        totalOverheadCost: toNum(prodSum.totalOverheadCost),
        totalWastageAmt: toNum(prodSum.totalWastageAmt),
        totalConversionCost: toNum(prodSum.totalConversionCost),
        totalGrandCost: toNum(prodSum.totalGrandCost),
        totalPlannedQty: toNum(prodSum.totalPlannedQty),
        totalGoodQty: toNum(prodSum.totalGoodQty),
        totalRejectedQty: toNum(prodSum.totalRejectedQty),
        totalScrapQty: toNum(prodSum.totalScrapQty),
        overallEfficiencyPct: toNum(prodSum.overallEfficiencyPct),
        avgUnitCost: toNum(prodSum.avgUnitCost),
      },
      batches: Array.isArray(prod.batches) ? prod.batches : [],
    },
    productStock: {
      summary: {
        totalProducts: toNum(pStkSum.totalProducts),
        stockedCount: toNum(pStkSum.stockedCount),
        zeroStockCount: toNum(pStkSum.zeroStockCount),
        categoryCount: toNum(pStkSum.categoryCount),
        subcategoryCount: toNum(pStkSum.subcategoryCount),
        productionIn: normTaxTriplet(pStkSum.productionIn),
        invoiceOut: normTaxTriplet(pStkSum.invoiceOut),
        sampleOut: normTaxTriplet(pStkSum.sampleOut),
        waiting: normTaxTriplet(pStkSum.waiting),
        availableStock: normTaxTriplet(pStkSum.availableStock),
        currentStock: normTaxTriplet(pStkSum.currentStock),
        lowStockCount: toNum(pStkSum.lowStockCount),
        criticalAlertsCount: toNum(pStkSum.criticalAlertsCount),
        adjustmentsCount: toNum(pStkSum.adjustmentsCount),
        adjustmentsNetQty: toNum(pStkSum.adjustmentsNetQty),
        wastageCount: toNum(pStkSum.wastageCount),
        wastageQty: toNum(pStkSum.wastageQty),
        salesReturnsCount: toNum(pStkSum.salesReturnsCount),
        stockLotsCount: toNum(pStkSum.stockLotsCount),
      },
      products: Array.isArray(pStk.products) ? pStk.products : [],
      categories: Array.isArray(pStk.categories) ? pStk.categories : [],
      lots: Array.isArray(pStk.lots) ? pStk.lots : [],
      lowStockAlerts: Array.isArray(pStk.lowStockAlerts) ? pStk.lowStockAlerts : [],
      adjustments: Array.isArray(pStk.adjustments) ? pStk.adjustments : [],
      wastages: Array.isArray(pStk.wastages) ? pStk.wastages : [],
    },
    sales: {
      summary: {
        invoices: normSalesDocBucket(salesSum.invoices),
        pos: normSalesDocBucket(salesSum.pos),
        quotations: {
          all: normSalesDocBucket(salesSum.quotations?.all),
          open: normSalesDocBucket(salesSum.quotations?.open),
          converted: normSalesDocBucket(salesSum.quotations?.converted),
        },
        salesOrders: {
          all: normSalesDocBucket(salesSum.salesOrders?.all),
          open: normSalesDocBucket(salesSum.salesOrders?.open),
          invoiced: normSalesDocBucket(salesSum.salesOrders?.invoiced),
        },
        sampleOrders: normSalesDocBucket(salesSum.sampleOrders),
        deletedOrCancelled: normSalesDocBucket(salesSum.deletedOrCancelled),
        returns: {
          count: toNum(salesSum.returns?.count),
          qty: toNum(salesSum.returns?.qty),
          exclTax: toNum(salesSum.returns?.exclTax),
          tax: toNum(salesSum.returns?.tax),
          withTax: toNum(salesSum.returns?.withTax),
          restockableQty: toNum(salesSum.returns?.restockableQty),
          damagedQty: toNum(salesSum.returns?.damagedQty),
        },
        netRevenue: {
          exclTax: toNum(salesSum.netRevenue?.exclTax),
          tax: toNum(salesSum.netRevenue?.tax),
          withTax: toNum(salesSum.netRevenue?.withTax),
          profitAfterReturns: toNum(salesSum.netRevenue?.profitAfterReturns),
        },
        customers: {
          totalRegistered: toNum(salesSum.customers?.totalRegistered),
          activeOrdering: toNum(salesSum.customers?.activeOrdering),
          totalDue: toNum(salesSum.customers?.totalDue),
        },
      },
      documents: Array.isArray(sales.documents) ? sales.documents : [],
      returns: Array.isArray(sales.returns) ? sales.returns : [],
      customers: Array.isArray(sales.customers) ? sales.customers : [],
    },
    charts: {
      financialFlowComparison: Array.isArray(charts.financialFlowComparison) ? charts.financialFlowComparison : [],
      poStatusBreakdownChart: Array.isArray(charts.poStatusBreakdownChart) ? charts.poStatusBreakdownChart : [],
      poByPaymentSplitChart: Array.isArray(charts.poByPaymentSplitChart) ? charts.poByPaymentSplitChart : [],
      poBySupplierTop10: Array.isArray(charts.poBySupplierTop10) ? charts.poBySupplierTop10 : [],
      rmLifecycleComparison: Array.isArray(charts.rmLifecycleComparison) ? charts.rmLifecycleComparison : [],
      rmCategoryValuation: Array.isArray(charts.rmCategoryValuation) ? charts.rmCategoryValuation : [],
      rmTopUsedLotsChart: Array.isArray(charts.rmTopUsedLotsChart) ? charts.rmTopUsedLotsChart : [],
      productionCostCompositionChart: Array.isArray(charts.productionCostCompositionChart)
        ? charts.productionCostCompositionChart
        : [],
      prodBatchComparisonChart: Array.isArray(charts.prodBatchComparisonChart) ? charts.prodBatchComparisonChart : [],
      productLifecycleComparison: Array.isArray(charts.productLifecycleComparison) ? charts.productLifecycleComparison : [],
      productCategoryComparison: Array.isArray(charts.productCategoryComparison) ? charts.productCategoryComparison : [],
      productTopStockChart: Array.isArray(charts.productTopStockChart) ? charts.productTopStockChart : [],
      salesFunnelChart: Array.isArray(charts.salesFunnelChart) ? charts.salesFunnelChart : [],
      salesCustomerTop10: Array.isArray(charts.salesCustomerTop10) ? charts.salesCustomerTop10 : [],
      gstTaxPositionChart: Array.isArray(charts.gstTaxPositionChart) ? charts.gstTaxPositionChart : [],
    },
  };
}

export const OVERALL_CHART_SECTION_KEYS = ['po', 'rm', 'prod', 'product', 'sales', 'charts'];
export const OVERALL_TABLE_SECTION_KEYS = ['po', 'rm', 'prod', 'product', 'sales'];

/**
 * Resolves whether a section's charts or tables should be visible, combining
 * global On/Off state with optional per-section user overrides.
 */
export function resolveSectionVisibility(globalOn, overrides = {}, sectionKey) {
  if (overrides && typeof overrides[sectionKey] === 'boolean') {
    return overrides[sectionKey];
  }
  return Boolean(globalOn);
}

/**
 * Builds active chart/table section count summaries and effective On/Off flags.
 */
export function buildOverallVisibilityState(
  globalChartsOn = false,
  globalTablesOn = false,
  chartOverrides = {},
  tableOverrides = {}
) {
  const charts = {};
  let activeChartSections = 0;
  for (const k of OVERALL_CHART_SECTION_KEYS) {
    const visible = resolveSectionVisibility(globalChartsOn, chartOverrides, k);
    charts[k] = visible;
    if (visible) activeChartSections += 1;
  }

  const tables = {};
  let activeTableSections = 0;
  for (const k of OVERALL_TABLE_SECTION_KEYS) {
    const visible = resolveSectionVisibility(globalTablesOn, tableOverrides, k);
    tables[k] = visible;
    if (visible) activeTableSections += 1;
  }

  return {
    charts,
    tables,
    activeChartSections,
    activeTableSections,
    hasAnyChartVisible: activeChartSections > 0,
    hasAnyTableVisible: activeTableSections > 0,
  };
}
