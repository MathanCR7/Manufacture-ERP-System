/**
 * Pure calculation utilities for /sales/list page-wise totals and
 * Without-GST / GST Amount / Grand Total / Paid / Due breakdowns.
 */

export function roundSales2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function isSampleSalesOrder(order) {
  if (!order) return false;
  return (
    order.type === 'Sample Order' ||
    order.orderMode === 'SAMPLE' ||
    Boolean(order.isSample)
  );
}

/**
 * Derive monetary breakdown for a single sales document row.
 * Ensures Sample Orders contribute ₹0 while regular documents satisfy
 * `withoutGst + gstAmount === grandTotal` cleanly for table reconciliation.
 */
export function computeSalesOrderTaxBreakdown(order) {
  if (!order || isSampleSalesOrder(order)) {
    return {
      isSample: Boolean(order && isSampleSalesOrder(order)),
      withoutGst: 0,
      gstAmount: 0,
      taxTypeLabel: '—',
      grandTotal: 0,
      paidAmount: 0,
      dueAmount: 0,
      hasDue: false,
    };
  }

  const grandTotal = roundSales2(
    Math.max(0, Number(order.grandTotal ?? order.totalSubtotal ?? 0))
  );
  const cgst = Number(order.cgst || 0);
  const sgst = Number(order.sgst || 0);
  const igst = Number(order.igst || 0);
  const gstAmount = roundSales2(Math.max(0, cgst + sgst + igst));
  const rawWithoutGst =
    grandTotal > 0 || gstAmount > 0
      ? Math.max(0, grandTotal - gstAmount)
      : Number(order.totalSubtotal || 0);
  const withoutGst = roundSales2(rawWithoutGst);

  let paidAmount = 0;
  const rawPaid = Number(order.amountPaid || 0);
  if (rawPaid > 0) {
    paidAmount = roundSales2(Math.min(grandTotal, rawPaid));
  } else if (order.paymentStatus === 'PAID' || order.type === 'POS') {
    paidAmount = grandTotal;
  }
  const dueAmount = roundSales2(Math.max(0, grandTotal - paidAmount));

  let taxTypeLabel = 'No GST';
  if (gstAmount > 0) {
    taxTypeLabel = igst > 0 ? 'IGST' : 'CGST+SGST';
  }

  return {
    isSample: false,
    withoutGst,
    gstAmount,
    taxTypeLabel,
    grandTotal,
    paidAmount,
    dueAmount,
    hasDue: dueAmount > 0.005,
  };
}

/**
 * Aggregate page-wise totals across all visible rows in /sales/list.
 */
export function computeSalesPageTotals(orders = []) {
  const list = Array.isArray(orders) ? orders : [];
  let count = 0;
  let sampleCount = 0;
  let withoutGst = 0;
  let gstAmount = 0;
  let grandTotal = 0;
  let paidAmount = 0;
  let dueAmount = 0;
  let dueCount = 0;

  for (const order of list) {
    count += 1;
    const row = computeSalesOrderTaxBreakdown(order);
    if (row.isSample) {
      sampleCount += 1;
      continue;
    }
    withoutGst += row.withoutGst;
    gstAmount += row.gstAmount;
    grandTotal += row.grandTotal;
    paidAmount += row.paidAmount;
    dueAmount += row.dueAmount;
    if (row.hasDue) dueCount += 1;
  }

  return {
    count,
    sampleCount,
    withoutGst: roundSales2(withoutGst),
    gstAmount: roundSales2(gstAmount),
    grandTotal: roundSales2(grandTotal),
    paidAmount: roundSales2(paidAmount),
    dueAmount: roundSales2(dueAmount),
    dueCount,
  };
}

export function formatSalesINR(value) {
  return `₹${(Number(value) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
