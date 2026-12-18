/**
 * Pure formatting, normalization, and classification helpers for `/reports/sales_reports`.
 * Reuses shared currency, date, CSV, and chart formatters without duplication.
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

export function formatSalesDocClassification(classification) {
  switch (String(classification || '')) {
    case 'INVOICE':
      return 'Tax Invoice';
    case 'POS':
      return 'Retail POS';
    case 'WAITING_SALES_ORDER':
      return 'Active Sales Order';
    case 'INVOICED_SO':
      return 'Invoiced SO';
    case 'WAITING_QUOTATION':
      return 'Open Quotation';
    case 'CONVERTED_QT':
      return 'Converted QT';
    case 'SAMPLE_ORDER':
      return 'Free Sample';
    case 'CANCELLED':
      return 'Cancelled';
    case 'DELETED':
      return 'Deleted';
    default:
      return classification || '—';
  }
}

function normalizeDocBucket(src = {}) {
  return {
    count: toNum(src.count),
    qty: toNum(src.qty),
    exclGst: toNum(src.exclGst),
    cgst: toNum(src.cgst),
    sgst: toNum(src.sgst),
    igst: toNum(src.igst),
    gstAmt: toNum(src.gstAmt),
    freight: toNum(src.freight),
    packingCharges: toNum(src.packingCharges),
    loadingCharges: toNum(src.loadingCharges),
    otherCharges: toNum(src.otherCharges),
    discountValue: toNum(src.discountValue),
    roundOff: toNum(src.roundOff),
    withGst: toNum(src.withGst),
    paidAmount: toNum(src.paidAmount),
    dueAmount: toNum(src.dueAmount),
    paidDocs: toNum(src.paidDocs),
    partialDocs: toNum(src.partialDocs),
    dueDocs: toNum(src.dueDocs),
    costExclTax: toNum(src.costExclTax),
    costTaxAmt: toNum(src.costTaxAmt),
    costWithTax: toNum(src.costWithTax),
    profitExclVsExcl: toNum(src.profitExclVsExcl),
    profitAmount: toNum(src.profitAmount),
    marginPct: toNum(src.marginPct),
    notionalExclGst: toNum(src.notionalExclGst),
    notionalGstAmt: toNum(src.notionalGstAmt),
    notionalWithGst: toNum(src.notionalWithGst),
    lineItemsCount: toNum(src.lineItemsCount),
  };
}

/**
 * Safely normalizes GET `/reports/sales_reports` response payload.
 */
export function normalizeSalesReportsPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {};
  const summary = src.summary || {};
  const charts = src.charts || {};

  return {
    snapshotTimestamp: src.snapshotTimestamp || new Date().toISOString(),
    periodLabel: src.periodLabel || 'All Time',
    periodPreset: src.periodPreset || 'all',
    periodDateRange: src.periodDateRange || 'All-Time Lifetime Sales, Cost, GST & Sample Audit',
    summary: {
      totalDocsCount: toNum(summary.totalDocsCount),
      totalAllIncludingDeleted: toNum(summary.totalAllIncludingDeleted),
      activeNonSuperseded: normalizeDocBucket(summary.activeNonSuperseded),
      invoices: normalizeDocBucket(summary.invoices),
      pos: normalizeDocBucket(summary.pos),
      invoicesAndPos: normalizeDocBucket(summary.invoicesAndPos),
      salesOrders: {
        all: normalizeDocBucket(summary.salesOrders?.all),
        open: normalizeDocBucket(summary.salesOrders?.open),
        invoiced: normalizeDocBucket(summary.salesOrders?.invoiced),
        invoicedRatePct: toNum(summary.salesOrders?.invoicedRatePct),
      },
      quotations: {
        all: normalizeDocBucket(summary.quotations?.all),
        open: normalizeDocBucket(summary.quotations?.open),
        converted: normalizeDocBucket(summary.quotations?.converted),
        conversionRatePct: toNum(summary.quotations?.conversionRatePct),
      },
      sampleOrders: normalizeDocBucket(summary.sampleOrders),
      returns: {
        count: toNum(summary.returns?.count),
        qty: toNum(summary.returns?.qty),
        restockableQty: toNum(summary.returns?.restockableQty),
        damagedQty: toNum(summary.returns?.damagedQty),
        exclTax: toNum(summary.returns?.exclTax),
        tax: toNum(summary.returns?.tax),
        withTax: toNum(summary.returns?.withTax),
      },
      netRevenueAfterReturns: {
        exclGst: toNum(summary.netRevenueAfterReturns?.exclGst),
        gstAmt: toNum(summary.netRevenueAfterReturns?.gstAmt),
        withGst: toNum(summary.netRevenueAfterReturns?.withGst),
        grossMarginPct: toNum(summary.netRevenueAfterReturns?.grossMarginPct),
        netProfitAfterSampleAndReturns: toNum(summary.netRevenueAfterReturns?.netProfitAfterSampleAndReturns),
      },
      deletedAndCancelled: {
        ...normalizeDocBucket(summary.deletedAndCancelled),
        dbDeletedCount: toNum(summary.deletedAndCancelled?.dbDeletedCount),
        cancelledCount: toNum(summary.deletedAndCancelled?.cancelledCount),
        auditFileRecordsCount: toNum(summary.deletedAndCancelled?.auditFileRecordsCount),
      },
      portalVsInternal: {
        portal: normalizeDocBucket(summary.portalVsInternal?.portal),
        internal: normalizeDocBucket(summary.portalVsInternal?.internal),
      },
      customers: {
        totalRegistered: toNum(summary.customers?.totalRegistered),
        activeOrdering: toNum(summary.customers?.activeOrdering),
        b2bCount: toNum(summary.customers?.b2bCount),
        totalDue: toNum(summary.customers?.totalDue),
      },
    },
    documentStageMatrix: Array.isArray(src.documentStageMatrix) ? src.documentStageMatrix : [],
    documents: Array.isArray(src.documents) ? src.documents : [],
    sampleOrdersDetail: Array.isArray(src.sampleOrdersDetail) ? src.sampleOrdersDetail : [],
    sampleLineItems: Array.isArray(src.sampleLineItems) ? src.sampleLineItems : [],
    lineItems: Array.isArray(src.lineItems) ? src.lineItems : [],
    productSalesRanking: Array.isArray(src.productSalesRanking) ? src.productSalesRanking : [],
    customers: Array.isArray(src.customers) ? src.customers : [],
    returns: Array.isArray(src.returns) ? src.returns : [],
    deletedAuditRecords: Array.isArray(src.deletedAuditRecords) ? src.deletedAuditRecords : [],
    charts: {
      docTypeComparison: Array.isArray(charts.docTypeComparison) ? charts.docTypeComparison : [],
      salesVsCostTaxComparison: Array.isArray(charts.salesVsCostTaxComparison) ? charts.salesVsCostTaxComparison : [],
      dailySalesTrend: Array.isArray(charts.dailySalesTrend) ? charts.dailySalesTrend : [],
      pipelineFunnel: Array.isArray(charts.pipelineFunnel) ? charts.pipelineFunnel : [],
      topProductsRevenueCost: Array.isArray(charts.topProductsRevenueCost) ? charts.topProductsRevenueCost : [],
      topCustomersSales: Array.isArray(charts.topCustomersSales) ? charts.topCustomersSales : [],
      sampleCostBreakdown: Array.isArray(charts.sampleCostBreakdown) ? charts.sampleCostBreakdown : [],
      paymentStatusMix: Array.isArray(charts.paymentStatusMix) ? charts.paymentStatusMix : [],
      taxAndChannelMix: Array.isArray(charts.taxAndChannelMix) ? charts.taxAndChannelMix : [],
    },
  };
}
