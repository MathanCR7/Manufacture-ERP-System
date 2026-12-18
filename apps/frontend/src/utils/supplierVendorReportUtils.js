/**
 * Pure formatting & normalization helpers for Supplier / Vendor Reports (`/reports/purchase-vendor`).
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
} from './productReportUtils.js';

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

export function formatVendorStreamsLabel(streamsList = []) {
  const arr = Array.isArray(streamsList) ? streamsList : [];
  if (arr.length === 0) return 'Master Only';
  return arr
    .map((s) => {
      switch (String(s)) {
        case 'RM_PO':
          return 'RM PO';
        case 'ASSET':
          return 'Asset';
        case 'EXPENSE':
          return 'Expense';
        case 'RM_LOT':
          return 'RM Lots';
        case 'RM_ADJ':
          return 'RM Adj';
        case 'RM_QUOT':
          return 'RFQ';
        case 'PUR_RET':
          return 'Return';
        default:
          return s;
      }
    })
    .join(' · ');
}

function normStreamBucket(src = {}) {
  return {
    count: toNum(src.count ?? src.activeCount ?? src.poCount),
    activeCount: toNum(src.activeCount),
    deletedCount: toNum(src.deletedCount),
    poCount: toNum(src.poCount),
    grpoCount: toNum(src.grpoCount),
    grnCount: toNum(src.grnCount),
    invoiceCount: toNum(src.invoiceCount),
    assetsCount: toNum(src.assetsCount),
    quotationsCount: toNum(src.quotationsCount),
    docsCount: toNum(src.docsCount),
    exclTax: toNum(src.exclTax),
    taxAmt: toNum(src.taxAmt),
    otherAndRound: toNum(src.otherAndRound),
    withTax: toNum(src.withTax),
    paidAmount: toNum(src.paidAmount ?? src.invoicedPaid),
    dueAmount: toNum(src.dueAmount ?? src.invoicedDue),
    capitalizedCost: toNum(src.capitalizedCost),
    bookValue: toNum(src.bookValue),
    invoicedTotal: toNum(src.invoicedTotal),
    topVendor: src.topVendor || null,
  };
}

/**
 * Safely normalizes GET `/reports/purchase-vendor` JSON response.
 */
export function normalizeSupplierVendorPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {};
  const summary = src.summary || {};
  const topVendors = src.topVendors || {};
  const charts = src.charts || {};

  return {
    snapshotTimestamp: src.snapshotTimestamp || new Date().toISOString(),
    periodLabel: src.periodLabel || 'All Time',
    periodPreset: src.periodPreset || 'all',
    periodDateRange: src.periodDateRange || 'All-Time Unified Suppliers, RM POs, Assets, Expenses & Adjustments Audit',
    summary: {
      suppliers: {
        totalRegistered: toNum(summary.suppliers?.totalRegistered),
        activeRegistered: toNum(summary.suppliers?.activeRegistered),
        withGstinCount: toNum(summary.suppliers?.withGstinCount),
        activeTransactingVendors: toNum(summary.suppliers?.activeTransactingVendors),
        totalUnifiedVendors: toNum(summary.suppliers?.totalUnifiedVendors),
      },
      combinedSpend: normStreamBucket(summary.combinedSpend),
      rawMaterials: normStreamBucket(summary.rawMaterials),
      assetManagement: normStreamBucket(summary.assetManagement),
      vendorExpenses: normStreamBucket(summary.vendorExpenses),
      allExpenses: normStreamBucket(summary.allExpenses),
      adjustmentsAndStock: {
        rmLotsCount: toNum(summary.adjustmentsAndStock?.rmLotsCount),
        rmLotsStockWithTax: toNum(summary.adjustmentsAndStock?.rmLotsStockWithTax),
        rmLotsExpiredWithTax: toNum(summary.adjustmentsAndStock?.rmLotsExpiredWithTax),
        rmAdjCount: toNum(summary.adjustmentsAndStock?.rmAdjCount),
        rmAdjNetWithTax: toNum(summary.adjustmentsAndStock?.rmAdjNetWithTax),
        rmWasteCount: toNum(summary.adjustmentsAndStock?.rmWasteCount),
        rmWasteWithTax: toNum(summary.adjustmentsAndStock?.rmWasteWithTax),
        purchaseReturnCount: toNum(summary.adjustmentsAndStock?.purchaseReturnCount),
        purchaseReturnWithTax: toNum(summary.adjustmentsAndStock?.purchaseReturnWithTax),
        prodAdjCount: toNum(summary.adjustmentsAndStock?.prodAdjCount),
        prodAdjWithTax: toNum(summary.adjustmentsAndStock?.prodAdjWithTax),
        prodWasteCount: toNum(summary.adjustmentsAndStock?.prodWasteCount),
      },
    },
    topVendors: {
      overall: Array.isArray(topVendors.overall) ? topVendors.overall : [],
      rawMaterials: Array.isArray(topVendors.rawMaterials) ? topVendors.rawMaterials : [],
      assetManagement: Array.isArray(topVendors.assetManagement) ? topVendors.assetManagement : [],
      expenses: Array.isArray(topVendors.expenses) ? topVendors.expenses : [],
    },
    vendors: Array.isArray(src.vendors) ? src.vendors : [],
    rmPurchaseOrders: Array.isArray(src.rmPurchaseOrders) ? src.rmPurchaseOrders : [],
    assetPOs: Array.isArray(src.assetPOs) ? src.assetPOs : [],
    assetGRPOs: Array.isArray(src.assetGRPOs) ? src.assetGRPOs : [],
    assetInvoices: Array.isArray(src.assetInvoices) ? src.assetInvoices : [],
    assets: Array.isArray(src.assets) ? src.assets : [],
    vendorExpenses: Array.isArray(src.vendorExpenses) ? src.vendorExpenses : [],
    allExpenses: Array.isArray(src.allExpenses) ? src.allExpenses : [],
    expenseCategoriesSummary: Array.isArray(src.expenseCategoriesSummary) ? src.expenseCategoriesSummary : [],
    vendorRmLots: Array.isArray(src.vendorRmLots) ? src.vendorRmLots : [],
    rmAdjustments: Array.isArray(src.rmAdjustments) ? src.rmAdjustments : [],
    rmWastage: Array.isArray(src.rmWastage) ? src.rmWastage : [],
    purchaseReturns: Array.isArray(src.purchaseReturns) ? src.purchaseReturns : [],
    productAdjustments: Array.isArray(src.productAdjustments) ? src.productAdjustments : [],
    productWastage: Array.isArray(src.productWastage) ? src.productWastage : [],
    charts: {
      streamComparison: Array.isArray(charts.streamComparison) ? charts.streamComparison : [],
      topOverall: Array.isArray(charts.topOverall) ? charts.topOverall : [],
      topRmVendors: Array.isArray(charts.topRmVendors) ? charts.topRmVendors : [],
      topAssetVendors: Array.isArray(charts.topAssetVendors) ? charts.topAssetVendors : [],
      topExpenseVendors: Array.isArray(charts.topExpenseVendors) ? charts.topExpenseVendors : [],
      paymentSettlement: Array.isArray(charts.paymentSettlement) ? charts.paymentSettlement : [],
      expenseByCategory: Array.isArray(charts.expenseByCategory) ? charts.expenseByCategory : [],
      monthlySpendTrend: Array.isArray(charts.monthlySpendTrend) ? charts.monthlySpendTrend : [],
      vendorLotHealth: Array.isArray(charts.vendorLotHealth) ? charts.vendorLotHealth : [],
    },
  };
}
