/**
 * Utilities for /sales/list commercial lifecycle filtering & conversion history detection.
 *
 * Rules:
 * - A Quotation that has been converted to a Sales Order (or downstream Invoice)
 *   is superseded and hidden from standalone rows/counts — it remains viewable
 *   via the Sales Order's History popup (and searchable via documentChain).
 * - A Sales Order that has been converted into a Tax Invoice is superseded and
 *   hidden from standalone rows/counts — it remains viewable via the Tax Invoice's
 *   History popup (and searchable via documentChain).
 */

export function isQuotationConvertedToSO(order) {
  if (!order || order.type !== 'Quotation') return false;
  if (order.status === 'Converted' || order.isConvertedQuote || order.convertedToOrder) {
    return true;
  }
  if (
    Array.isArray(order.childOrders) &&
    order.childOrders.some((c) => c.type === 'Sales Order' || c.type === 'Invoice')
  ) {
    return true;
  }
  if (
    Array.isArray(order.documentChain) &&
    order.documentChain.some((d) => d.id !== order.id && (d.type === 'Sales Order' || d.type === 'Invoice'))
  ) {
    return true;
  }
  return false;
}

export function isSalesOrderConvertedToInvoice(order) {
  if (!order || order.type !== 'Sales Order') return false;
  if (order.status === 'Invoiced' || order.invoicedToOrder) {
    return true;
  }
  if (
    Array.isArray(order.childOrders) &&
    order.childOrders.some((c) => c.type === 'Invoice' || c.orderType === 'Invoice')
  ) {
    return true;
  }
  if (
    Array.isArray(order.documentChain) &&
    order.documentChain.some((d) => d.id !== order.id && d.type === 'Invoice')
  ) {
    return true;
  }
  return false;
}

export function getActiveSalesListOrders(orders = []) {
  if (!Array.isArray(orders)) return [];
  return orders.filter(
    (order) => !isQuotationConvertedToSO(order) && !isSalesOrderConvertedToInvoice(order)
  );
}

export function getCustomerOrderId(order) {
  if (!order) return '';
  const direct = String(order.portalOrderNumber || order.portalOrder?.orderNumber || '').trim();
  if (direct) return direct;
  const ref = String(order.customerRefNo || '').trim();
  if (/^CP[A-Z0-9-]{4,}$/i.test(ref)) return ref;
  return '';
}

export function computeSalesTabCounts(activeOrders = []) {
  const list = Array.isArray(activeOrders) ? activeOrders : [];
  const all = list.length;
  const pos = list.filter((o) => o.type === 'POS').length;
  const invoices = list.filter((o) => o.type === 'Invoice').length;
  const salesOrders = list.filter((o) => o.type === 'Sales Order').length;
  const needProduction = list.filter(
    (o) =>
      o.status === 'Waiting for Production' ||
      o.orderMode === 'NEED_PLANNING' ||
      (o.type === 'Sales Order' && !isSalesOrderConvertedToInvoice(o))
  ).length;
  const quotations = list.filter((o) => o.type === 'Quotation').length;
  const sampleOrders = list.filter(
    (o) => o.type === 'Sample Order' || o.orderMode === 'SAMPLE' || Boolean(o.isSample)
  ).length;
  const portalOrders = list.filter((o) =>
    o.portalOrderSource ? o.portalOrderSource === 'PORTAL' : Boolean(getCustomerOrderId(o))
  ).length;
  return { all, pos, invoices, salesOrders, needProduction, quotations, sampleOrders, portalOrders };
}

export function hasConversionHistory(order) {
  if (!order) return false;
  if (Array.isArray(order.documentChain) && order.documentChain.length > 1) return true;
  if (order.sourceOrderId || order.parentDoc || order.sourceOrder) return true;
  return false;
}

/**
 * Delete eligibility guard for /sales/list UI:
 * - Allowed ONLY for Quotations and Sales Orders (NEVER for Invoices or POS bills)
 * - Blocked when Supervisor read-only or when already converted / invoiced / delivered
 */
export function canDeleteSalesDocument(order, { isReadOnly = false } = {}) {
  if (!order || isReadOnly) return false;
  const normType = String(order.type || '').trim().toUpperCase();
  if (normType !== 'QUOTATION' && normType !== 'SALES ORDER' && normType !== 'SALES_ORDER') {
    return false;
  }
  if (normType === 'QUOTATION') {
    return !isQuotationConvertedToSO(order);
  }
  const normStatus = String(order.status || '').trim().toUpperCase();
  if (
    isSalesOrderConvertedToInvoice(order) ||
    order.isInvoicedOrder ||
    normStatus === 'DELIVERED' ||
    normStatus === 'INVOICED'
  ) {
    return false;
  }
  return true;
}
