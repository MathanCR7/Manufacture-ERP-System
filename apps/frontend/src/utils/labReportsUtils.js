/**
 * Pure formatting, normalization & CSV export helpers for `/reports/lab-reports`.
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
import { formatCompactInrAxis } from './productReportUtils.js';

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

/**
 * Formats lab/QC status badge labels and colors consistently.
 */
export function getLabStatusBadge(status, isExempt = false) {
  const s = String(status || '').toUpperCase();
  if (isExempt || s === 'EXEMPT' || s === 'EXEMPT_PASS') {
    return {
      label: isExempt || s === 'EXEMPT' ? 'EXEMPT' : 'EXEMPT PASS',
      cls: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    };
  }
  if (['LAB_APPROVED', 'APPROVED', 'PASSED', 'PASS', 'SUFFICIENT', 'UPLOADED', 'ACTIVE'].includes(s)) {
    return {
      label: s === 'LAB_APPROVED' ? 'APPROVED' : s,
      cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    };
  }
  if (['LAB_REJECTED', 'REJECTED', 'FAILED', 'FAIL', 'CRITICAL', 'EXPIRED'].includes(s)) {
    return {
      label: s === 'LAB_REJECTED' ? 'REJECTED' : s,
      cls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    };
  }
  if (['LAB_RESAMPLE', 'NEED_SAMPLE', 'RE-SAMPLE', 'LOW_STOCK', 'PARTIAL', 'URGENT'].includes(s)) {
    return {
      label: s === 'LAB_RESAMPLE' || s === 'NEED_SAMPLE' ? 'RE-SAMPLE' : s.replace('_', ' '),
      cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    };
  }
  return {
    label: s.replace(/_/g, ' ') || 'PENDING',
    cls: 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
  };
}

/**
 * Normalizes GET `/reports/lab-reports` response into safe defaults so KPI cards,
 * tables, and all 9 charts render reliably without null/undefined errors.
 */
export function normalizeLabReportsPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {};
  const s = src.summary || {};
  const charts = src.charts || {};

  const grns = s.grns || {};
  const rmLab = s.rmLab || {};
  const categories = s.categories || {};
  const labInventory = s.labInventory || {};
  const productionQc = s.productionQc || {};
  const overallHealth = s.overallHealth || {};

  return {
    fetchedAt: src.fetchedAt || new Date().toISOString(),
    generatedAt: src.generatedAt || src.fetchedAt || new Date().toISOString(),
    filterInfo: {
      preset: src.filterInfo?.preset || 'all',
      label: src.filterInfo?.label || 'All Time',
      startDate: src.filterInfo?.startDate || '',
      endDate: src.filterInfo?.endDate || '',
    },
    summary: {
      grns: {
        totalGrns: toNum(grns.totalGrns),
        totalItems: toNum(grns.totalItems),
        exemptGrns: toNum(grns.exemptGrns),
        labRequiredGrns: toNum(grns.labRequiredGrns),
        pendingLabGrns: toNum(grns.pendingLabGrns),
        approvedGrns: toNum(grns.approvedGrns),
        rejectedGrns: toNum(grns.rejectedGrns),
        resampleGrns: toNum(grns.resampleGrns),
        uploadedToInvCount: toNum(grns.uploadedToInvCount),
        shortDeliveryCount: toNum(grns.shortDeliveryCount),
        totalExpectedQty: toNum(grns.totalExpectedQty),
        totalReceivedQty: toNum(grns.totalReceivedQty),
        totalRejectedQty: toNum(grns.totalRejectedQty),
        totalReturnQty: toNum(grns.totalReturnQty),
        totalSampleQty: toNum(grns.totalSampleQty),
        withoutTax: toNum(grns.withoutTax),
        gstTax: toNum(grns.gstTax),
        otherCharges: toNum(grns.otherCharges),
        roundOff: toNum(grns.roundOff),
        withTax: toNum(grns.withTax),
        exemptValueWithTax: toNum(grns.exemptValueWithTax),
        testedValueWithTax: toNum(grns.testedValueWithTax),
      },
      rmLab: {
        pendingQueueCount: toNum(rmLab.pendingQueueCount),
        urgentPendingCount: toNum(rmLab.urgentPendingCount),
        completedTestsCount: toNum(rmLab.completedTestsCount),
        totalResultItems: toNum(rmLab.totalResultItems),
        testedMaterialsCount: toNum(rmLab.testedMaterialsCount),
        exemptMaterialsCount: toNum(rmLab.exemptMaterialsCount),
        approvedCount: toNum(rmLab.approvedCount),
        rejectedCount: toNum(rmLab.rejectedCount),
        resampleCount: toNum(rmLab.resampleCount),
        passRatePct: toNum(rmLab.passRatePct, 100),
        sampleQtyTotal: toNum(rmLab.sampleQtyTotal),
        testedGrnWithoutTax: toNum(rmLab.testedGrnWithoutTax),
        testedGrnGstTax: toNum(rmLab.testedGrnGstTax),
        testedGrnWithTax: toNum(rmLab.testedGrnWithTax),
        legacyTestsCount: toNum(rmLab.legacyTestsCount),
      },
      categories: {
        totalCategories: toNum(categories.totalCategories),
        activeCategories: toNum(categories.activeCategories),
        inactiveCategories: toNum(categories.inactiveCategories),
        totalParametersDefined: toNum(categories.totalParametersDefined),
        requiredSpecRulesCount: toNum(categories.requiredSpecRulesCount),
      },
      labInventory: {
        totalItems: toNum(labInventory.totalItems),
        totalStockQty: toNum(labInventory.totalStockQty),
        sufficientCount: toNum(labInventory.sufficientCount),
        lowStockCount: toNum(labInventory.lowStockCount),
        criticalCount: toNum(labInventory.criticalCount),
        expiredCount: toNum(labInventory.expiredCount),
        alertCount: toNum(labInventory.alertCount),
        totalUsagesCount: toNum(labInventory.totalUsagesCount),
        totalQuantityConsumed: toNum(labInventory.totalQuantityConsumed),
      },
      productionQc: {
        pendingQueueCount: toNum(productionQc.pendingQueueCount),
        evaluatedTestsCount: toNum(productionQc.evaluatedTestsCount),
        passedCount: toNum(productionQc.passedCount),
        failedCount: toNum(productionQc.failedCount),
        partialCount: toNum(productionQc.partialCount),
        passRatePct: toNum(productionQc.passRatePct, 100),
        totalBatchesCount: toNum(productionQc.totalBatchesCount),
        exemptBatchesCount: toNum(productionQc.exemptBatchesCount),
        approvedBatchesCount: toNum(productionQc.approvedBatchesCount),
        rejectedBatchesCount: toNum(productionQc.rejectedBatchesCount),
        pendingBatchesCount: toNum(productionQc.pendingBatchesCount),
        totalDaysCount: toNum(productionQc.totalDaysCount),
        exemptDaysCount: toNum(productionQc.exemptDaysCount),
        pendingDaysCount: toNum(productionQc.pendingDaysCount),
        approvedDaysCount: toNum(productionQc.approvedDaysCount),
        rejectedDaysCount: toNum(productionQc.rejectedDaysCount),
        totalOutputsCount: toNum(productionQc.totalOutputsCount),
        finishedLotsCount: toNum(productionQc.finishedLotsCount),
        goodQtyTotal: toNum(productionQc.goodQtyTotal),
        rejectedQtyTotal: toNum(productionQc.rejectedQtyTotal),
        quarantineQty: toNum(productionQc.quarantineQty),
        withoutTax: toNum(productionQc.withoutTax),
        gstTax: toNum(productionQc.gstTax),
        withTax: toNum(productionQc.withTax),
      },
      overallHealth: {
        totalInspectionPoints: toNum(overallHealth.totalInspectionPoints),
        combinedCompliancePct: toNum(overallHealth.combinedCompliancePct, 100),
        quarantineExposureQty: toNum(overallHealth.quarantineExposureQty),
      },
    },
    grns: Array.isArray(src.grns) ? src.grns : [],
    pendingRmTests: Array.isArray(src.pendingRmTests) ? src.pendingRmTests : [],
    rmLabResults: Array.isArray(src.rmLabResults) ? src.rmLabResults : [],
    rmLabResultItems: Array.isArray(src.rmLabResultItems) ? src.rmLabResultItems : [],
    legacyRmTests: Array.isArray(src.legacyRmTests) ? src.legacyRmTests : [],
    rmLabCategories: Array.isArray(src.rmLabCategories) ? src.rmLabCategories : [],
    labInventoryItems: Array.isArray(src.labInventoryItems) ? src.labInventoryItems : [],
    labInventoryUsages: Array.isArray(src.labInventoryUsages) ? src.labInventoryUsages : [],
    productionQcQueue: Array.isArray(src.productionQcQueue) ? src.productionQcQueue : [],
    productionQcEvaluations: Array.isArray(src.productionQcEvaluations) ? src.productionQcEvaluations : [],
    productionBatchQcSummary: Array.isArray(src.productionBatchQcSummary) ? src.productionBatchQcSummary : [],
    productionDayQcRows: Array.isArray(src.productionDayQcRows) ? src.productionDayQcRows : [],
    charts: {
      grnLabPipeline: Array.isArray(charts.grnLabPipeline) ? charts.grnLabPipeline : [],
      grnTaxMonthlyTrend: Array.isArray(charts.grnTaxMonthlyTrend) ? charts.grnTaxMonthlyTrend : [],
      grnBySupplier: Array.isArray(charts.grnBySupplier) ? charts.grnBySupplier : [],
      rmLabDecisions: Array.isArray(charts.rmLabDecisions) ? charts.rmLabDecisions : [],
      labCategoryCoverage: Array.isArray(charts.labCategoryCoverage) ? charts.labCategoryCoverage : [],
      labInventoryByCategory: Array.isArray(charts.labInventoryByCategory) ? charts.labInventoryByCategory : [],
      labInventoryUsageTrend: Array.isArray(charts.labInventoryUsageTrend) ? charts.labInventoryUsageTrend : [],
      productionQcStatus: Array.isArray(charts.productionQcStatus) ? charts.productionQcStatus : [],
      productionYieldVsRejection: Array.isArray(charts.productionYieldVsRejection) ? charts.productionYieldVsRejection : [],
    },
  };
}
