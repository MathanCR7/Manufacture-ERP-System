/**
 * Pure formatting, normalization, axis, and fallback audit helpers for `/reports/product-stock`.
 * Reuses base formatters & palette from `rawMaterialsReportUtils.js` without duplication.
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

/**
 * Formats compact ₹ values for Recharts SVG Y/X axes while keeping full tooltips.
 */
export function formatCompactInrAxis(v, compact = false) {
  const num = toNum(v);
  if (!compact) return fmtInr(num);
  if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
  if (Math.abs(num) >= 1000) return `₹${(num / 1000).toFixed(0)}k`;
  return `₹${num}`;
}

export function formatOrderClassificationLabel(classification) {
  switch (String(classification || '')) {
    case 'INVOICE_OUT':
      return 'Invoice (OUT)';
    case 'WAITING_SALES_ORDER':
      return 'Waiting SO';
    case 'WAITING_QUOTATION':
      return 'Waiting QT';
    case 'CONVERTED_OR_INVOICED':
      return 'Converted';
    default:
      return classification || '—';
  }
}

/**
 * Normalizes the GET `/reports/product-stock` response into safe defaults so
 * cards, tables, and all 9 charts render reliably without null/undefined errors.
 */
export function normalizeProductAuditPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {};
  const summary = src.summary || {};
  const charts = src.charts || {};

  return {
    snapshotTimestamp: src.snapshotTimestamp || new Date().toISOString(),
    periodLabel: src.periodLabel || 'All Time',
    periodDateRange: src.periodDateRange || 'Lifetime All Stock Movements',
    summary: {
      totalProducts: toNum(summary.totalProducts),
      stockedCount: toNum(summary.stockedCount),
      zeroStockCount: toNum(summary.zeroStockCount),
      categoryCount: toNum(summary.categoryCount),
      subcategoryCount: toNum(summary.subcategoryCount),
      totalCurrentStock: toNum(summary.totalCurrentStock),
      totalDirectDbStock: toNum(summary.totalDirectDbStock),
      stockDriftQty: toNum(summary.stockDriftQty),
      totalAvailableStock: toNum(summary.totalAvailableStock),
      totalShortfallQty: toNum(summary.totalShortfallQty),
      totalProdInQty: toNum(summary.totalProdInQty),
      prodInCostTotal: toNum(summary.prodInCostTotal),
      batchHeaderGrandTotal: toNum(summary.batchHeaderGrandTotal),
      prodInExclGst: toNum(summary.prodInExclGst),
      prodInGstAmt: toNum(summary.prodInGstAmt),
      prodInInclGst: toNum(summary.prodInInclGst),
      prodBatchesCount: toNum(summary.prodBatchesCount),
      prodDayOutputsCount: toNum(summary.prodDayOutputsCount),
      stockLotsCount: toNum(summary.stockLotsCount),
      lotDayDiffQty: toNum(summary.lotDayDiffQty),
      invoiceOutQty: toNum(summary.invoiceOutQty),
      invoiceDocsCount: toNum(summary.invoiceDocsCount),
      invoiceOutFifoCost: toNum(summary.invoiceOutFifoCost),
      invoiceOutExclGst: toNum(summary.invoiceOutExclGst),
      invoiceOutGstAmt: toNum(summary.invoiceOutGstAmt),
      invoiceOutWithGst: toNum(summary.invoiceOutWithGst),
      invoiceOutPaid: toNum(summary.invoiceOutPaid),
      invoiceOutBalance: toNum(summary.invoiceOutBalance),
      closingCostValuation: toNum(summary.closingCostValuation),
      closingStockExclGst: toNum(summary.closingStockExclGst),
      closingStockGstAmt: toNum(summary.closingStockGstAmt),
      closingStockInclGst: toNum(summary.closingStockInclGst),
      grossMarginExclGst: toNum(summary.grossMarginExclGst),
      waitingCount: toNum(summary.waitingCount),
      waitingQtyTotal: toNum(summary.waitingQtyTotal),
      waitingExclGst: toNum(summary.waitingExclGst),
      waitingFreight: toNum(summary.waitingFreight),
      waitingItemGst: toNum(summary.waitingItemGst),
      waitingFreightGst: toNum(summary.waitingFreightGst),
      waitingGstAmt: toNum(summary.waitingGstAmt),
      waitingRoundOff: toNum(summary.waitingRoundOff),
      waitingWithGst: toNum(summary.waitingWithGst),
      waitingSoCount: toNum(summary.waitingSoCount),
      waitingSoQty: toNum(summary.waitingSoQty),
      waitingSoExclGst: toNum(summary.waitingSoExclGst),
      waitingSoFreight: toNum(summary.waitingSoFreight),
      waitingSoGstAmt: toNum(summary.waitingSoGstAmt),
      waitingSoRoundOff: toNum(summary.waitingSoRoundOff),
      waitingSoWithGst: toNum(summary.waitingSoWithGst),
      waitingQtCount: toNum(summary.waitingQtCount),
      waitingQtQty: toNum(summary.waitingQtQty),
      waitingQtExclGst: toNum(summary.waitingQtExclGst),
      waitingQtFreight: toNum(summary.waitingQtFreight),
      waitingQtGstAmt: toNum(summary.waitingQtGstAmt),
      waitingQtRoundOff: toNum(summary.waitingQtRoundOff),
      waitingQtWithGst: toNum(summary.waitingQtWithGst),
      lowStockCount: toNum(summary.lowStockCount),
      criticalAlertsCount: toNum(summary.criticalAlertsCount),
      lowAlertsCount: toNum(summary.lowAlertsCount),
      lowStockTotalQty: toNum(summary.lowStockTotalQty),
      lowStockExclGst: toNum(summary.lowStockExclGst),
      lowStockGstAmt: toNum(summary.lowStockGstAmt),
      lowStockInclGst: toNum(summary.lowStockInclGst),
      adjustmentsCount: toNum(summary.adjustmentsCount),
      wastagesCount: toNum(summary.wastagesCount),
      salesReturnsCount: toNum(summary.salesReturnsCount),
      totalOrdersCount: toNum(summary.totalOrdersCount),
      totalTxnsCount: toNum(summary.totalTxnsCount),
      zeroSalePriceStockedCount: toNum(summary.zeroSalePriceStockedCount),
    },
    categories: Array.isArray(src.categories) ? src.categories : [],
    subcategories: Array.isArray(src.subcategories) ? src.subcategories : [],
    products: Array.isArray(src.products) ? src.products : [],
    topOrdered: Array.isArray(src.topOrdered) ? src.topOrdered : [],
    topProduction: Array.isArray(src.topProduction) ? src.topProduction : [],
    customerOrders: Array.isArray(src.customerOrders) ? src.customerOrders : [],
    invoices: Array.isArray(src.invoices) ? src.invoices : [],
    invoiceLineItems: Array.isArray(src.invoiceLineItems) ? src.invoiceLineItems : [],
    waitingOrderLines: Array.isArray(src.waitingOrderLines) ? src.waitingOrderLines : [],
    productionBatches: Array.isArray(src.productionBatches) ? src.productionBatches : [],
    productionDayOutputs: Array.isArray(src.productionDayOutputs) ? src.productionDayOutputs : [],
    stockLots: Array.isArray(src.stockLots) ? src.stockLots : [],
    lowStockAlerts: Array.isArray(src.lowStockAlerts) ? src.lowStockAlerts : [],
    adjustments: Array.isArray(src.adjustments) ? src.adjustments : [],
    wastages: Array.isArray(src.wastages) ? src.wastages : [],
    salesReturns: Array.isArray(src.salesReturns) ? src.salesReturns : [],
    charts: {
      lifecycleTaxComparison: Array.isArray(charts.lifecycleTaxComparison) ? charts.lifecycleTaxComparison : [],
      categoryValueComparison: Array.isArray(charts.categoryValueComparison) ? charts.categoryValueComparison : [],
      topProductsByStockValue: Array.isArray(charts.topProductsByStockValue) ? charts.topProductsByStockValue : [],
      topOrderedChart: Array.isArray(charts.topOrderedChart) ? charts.topOrderedChart : [],
      topProductionChart: Array.isArray(charts.topProductionChart) ? charts.topProductionChart : [],
      subcategoryValueComparison: Array.isArray(charts.subcategoryValueComparison) ? charts.subcategoryValueComparison : [],
      stockHealthByCategory: Array.isArray(charts.stockHealthByCategory) ? charts.stockHealthByCategory : [],
      ordersByDocClassification: Array.isArray(charts.ordersByDocClassification) ? charts.ordersByDocClassification : [],
      gstSlabDistribution: Array.isArray(charts.gstSlabDistribution) ? charts.gstSlabDistribution : [],
    },
  };
}
