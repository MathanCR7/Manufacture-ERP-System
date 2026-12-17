/**
 * Pure normalization, formatting, and drill-down slicing helpers for `/reports/production-batches`.
 * Reuses base numeric, currency, date, CSV, and chart helpers from `overallReportUtils.js`.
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
  formatCompactInrAxis,
} from './overallReportUtils.js';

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
  formatCompactInrAxis,
};

export const DAY_BADGE_THEMES = [
  'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200',
  'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  'border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-200',
  'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  'border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-200',
];

export function formatMlAndLtr(mlVal) {
  const ml = toNum(mlVal);
  const ltr = ml / 1000;
  return `${fmtQty(ml, 0)} ml / ${fmtQty(ltr, 2)} L`;
}

export function normalizeProductionBatchesPayload(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const sum = src.summary && typeof src.summary === 'object' ? src.summary : {};
  const chartsSrc = src.charts && typeof src.charts === 'object' ? src.charts : {};
  const opts = src.filterOptions && typeof src.filterOptions === 'object' ? src.filterOptions : {};

  return {
    generatedAt: src.generatedAt || null,
    filterInfo: src.filterInfo || { preset: 'all', label: 'All Time', startDate: null, endDate: null },
    filterOptions: {
      statuses: Array.isArray(opts.statuses) ? opts.statuses : [],
      productionTypes: Array.isArray(opts.productionTypes) ? opts.productionTypes : [],
      baseNames: Array.isArray(opts.baseNames) ? opts.baseNames : [],
      qcStatuses: Array.isArray(opts.qcStatuses) ? opts.qcStatuses : [],
    },
    summary: {
      totalBatches: toNum(sum.totalBatches),
      completedCount: toNum(sum.completedCount),
      inProgressCount: toNum(sum.inProgressCount),
      plannedCount: toNum(sum.plannedCount),
      deletedBatchesCount: toNum(sum.deletedBatchesCount),
      totalDaysCount: toNum(sum.totalDaysCount),
      totalOutputsCount: toNum(sum.totalOutputsCount),
      uniqueProductsCount: toNum(sum.uniqueProductsCount),
      uniqueRmsCount: toNum(sum.uniqueRmsCount),
      mouldsUsedCount: toNum(sum.mouldsUsedCount),
      basesMasterCount: toNum(sum.basesMasterCount),
      mouldsMasterCount: toNum(sum.mouldsMasterCount),
      totalStaffCount: toNum(sum.totalStaffCount),
      totalStaffHours: toNum(sum.totalStaffHours),
      totalPreEvapLtr: toNum(sum.totalPreEvapLtr),
      totalEvapLossLtr: toNum(sum.totalEvapLossLtr),
      avgEvapRatePct: toNum(sum.avgEvapRatePct),
      totalPostEvapLtr: toNum(sum.totalPostEvapLtr),
      totalAllocatedLtr: toNum(sum.totalAllocatedLtr),
      totalWasteLtr: toNum(sum.totalWasteLtr),
      totalCarryMl: toNum(sum.totalCarryMl),
      totalBaseMixCost: toNum(sum.totalBaseMixCost),
      totalAddedRmCost: toNum(sum.totalAddedRmCost),
      totalFlavoursCost: toNum(sum.totalFlavoursCost),
      totalPackagingCost: toNum(sum.totalPackagingCost),
      totalRmSubTotal: toNum(sum.totalRmSubTotal),
      totalMatExclTax: toNum(sum.totalMatExclTax),
      totalMatTax: toNum(sum.totalMatTax),
      totalMatWithTax: toNum(sum.totalMatWithTax),
      totalLabourCost: toNum(sum.totalLabourCost),
      totalEbCost: toNum(sum.totalEbCost),
      totalEbKwh: toNum(sum.totalEbKwh),
      totalOverheadCost: toNum(sum.totalOverheadCost),
      totalWastageAmt: toNum(sum.totalWastageAmt),
      totalConversionCost: toNum(sum.totalConversionCost),
      totalGrandCost: toNum(sum.totalGrandCost),
      totalProdExclTax: toNum(sum.totalProdExclTax),
      totalProdTax: toNum(sum.totalProdTax),
      totalProdWithTax: toNum(sum.totalProdWithTax),
      totalPlannedQty: toNum(sum.totalPlannedQty),
      totalGoodQty: toNum(sum.totalGoodQty),
      totalRejectedQty: toNum(sum.totalRejectedQty),
      totalScrapQty: toNum(sum.totalScrapQty),
      overallEfficiencyPct: toNum(sum.overallEfficiencyPct),
      floorRunYieldPct: toNum(sum.floorRunYieldPct),
      avgUnitCost: toNum(sum.avgUnitCost),
      totalSaleExclGst: toNum(sum.totalSaleExclGst),
      totalSaleTax: toNum(sum.totalSaleTax),
      totalSaleInclGst: toNum(sum.totalSaleInclGst),
      totalEstGrossProfit: toNum(sum.totalEstGrossProfit),
      overallMarginPct: toNum(sum.overallMarginPct),
      stockLotsCount: toNum(sum.stockLotsCount),
      totalLotInitialQty: toNum(sum.totalLotInitialQty),
      totalLotRemQty: toNum(sum.totalLotRemQty),
      totalLotDispQty: toNum(sum.totalLotDispQty),
      lotSellThroughPct: toNum(sum.lotSellThroughPct),
      statusCounts: sum.statusCounts && typeof sum.statusCounts === 'object' ? sum.statusCounts : {},
    },
    batches: Array.isArray(src.batches) ? src.batches : [],
    days: Array.isArray(src.days) ? src.days : [],
    outputs: Array.isArray(src.outputs) ? src.outputs : [],
    baseFormulations: Array.isArray(src.baseFormulations) ? src.baseFormulations : [],
    rmAllocations: Array.isArray(src.rmAllocations) ? src.rmAllocations : [],
    uniqueRmSummary: Array.isArray(src.uniqueRmSummary) ? src.uniqueRmSummary : [],
    mouldUtilization: Array.isArray(src.mouldUtilization) ? src.mouldUtilization : [],
    baseMasterSummary: Array.isArray(src.baseMasterSummary) ? src.baseMasterSummary : [],
    staffPerformance: Array.isArray(src.staffPerformance) ? src.staffPerformance : [],
    stageTimeline: Array.isArray(src.stageTimeline) ? src.stageTimeline : [],
    stockLots: Array.isArray(src.stockLots) ? src.stockLots : [],
    charts: {
      batchCostComposition: Array.isArray(chartsSrc.batchCostComposition) ? chartsSrc.batchCostComposition : [],
      evaporationMixBehavior: Array.isArray(chartsSrc.evaporationMixBehavior) ? chartsSrc.evaporationMixBehavior : [],
      batchYieldEfficiency: Array.isArray(chartsSrc.batchYieldEfficiency) ? chartsSrc.batchYieldEfficiency : [],
      costComponentShare: Array.isArray(chartsSrc.costComponentShare) ? chartsSrc.costComponentShare : [],
      dayByDayTrend: Array.isArray(chartsSrc.dayByDayTrend) ? chartsSrc.dayByDayTrend : [],
      categoryProduction: Array.isArray(chartsSrc.categoryProduction) ? chartsSrc.categoryProduction : [],
      topProducedSkus: Array.isArray(chartsSrc.topProducedSkus) ? chartsSrc.topProducedSkus : [],
      topConsumedRms: Array.isArray(chartsSrc.topConsumedRms) ? chartsSrc.topConsumedRms : [],
      mouldBehavior: Array.isArray(chartsSrc.mouldBehavior) ? chartsSrc.mouldBehavior : [],
      staffBehaviour: Array.isArray(chartsSrc.staffBehaviour) ? chartsSrc.staffBehaviour : [],
    },
  };
}

/**
 * Slices all child records (days, outputs, base recipe lines, RM traceability, and stock lots)
 * belonging to a specific batch for instant in-page Clean-Sheet audit inspection.
 */
export function sliceBatchDrilldownData(model, batchId) {
  if (!model || !batchId) return null;
  const batch = (model.batches || []).find((b) => b.id === batchId) || null;
  if (!batch) return null;
  return {
    batch,
    days: (model.days || []).filter((d) => d.batchId === batchId),
    outputs: (model.outputs || []).filter((o) => o.batchId === batchId),
    baseFormulations: (model.baseFormulations || []).filter((f) => f.batchId === batchId),
    rmAllocations: (model.rmAllocations || []).filter((r) => r.batchId === batchId),
    stockLots: (model.stockLots || []).filter((l) => l.batchId === batchId),
  };
}
