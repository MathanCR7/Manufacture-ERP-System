import { parseInvoiceFiles } from './supplierInvoiceUtils.js';

/**
 * Format an INR rupee figure in full (never abbreviated to K/L).
 */
export function formatFullINR(amount, decimals = 2) {
  const num = Number(amount || 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `₹${safe.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/**
 * Compute authoritative Basic (Taxable), Tax (GST), Charges/RoundOff, Paid, and Due for a PO.
 */
export function computePoFinancialBreakdown(po = {}) {
  const grand = Number(po.grandTotal && Number(po.grandTotal) > 0 ? po.grandTotal : po.amount || 0);
  const total = Number.isFinite(grand) ? grand : 0;

  const paid = Number(
    po.paidAmount !== undefined && po.paidAmount !== null
      ? po.paidAmount
      : po.paymentStatus === 'PAID'
        ? total
        : 0
  );
  const due = Math.max(0, Math.round((total - paid) * 100) / 100);

  const headerGst = Number(po.cgst || 0) + Number(po.sgst || 0) + Number(po.igst || 0);
  const itemTaxSum = Array.isArray(po.items)
    ? po.items.reduce((sum, it) => sum + Number(it?.taxAmount || it?.gstAmount || 0), 0)
    : 0;
  const tax =
    headerGst > 0
      ? headerGst
      : Number(po.orderTax || 0) > 0
        ? Number(po.orderTax)
        : itemTaxSum;

  const charges =
    Number(po.shipping || 0) + Number(po.otherCharges || 0) - Number(po.discount || 0);

  let basic;
  if (Number(po.subtotal || 0) > 0) {
    basic = Number(po.subtotal);
  } else if (Array.isArray(po.items) && po.items.length > 0) {
    const itemSubSum = po.items.reduce((sum, it) => {
      const lineSub = Number(it?.subtotal || it?.totalPrice || 0);
      if (lineSub > 0) return sum + lineSub;
      return sum + Number(it?.quantity || 0) * Number(it?.unitPrice || it?.rate || 0);
    }, 0);
    basic = itemSubSum > 0 ? itemSubSum : Math.max(0, total - tax - charges);
  } else {
    basic = Math.max(0, total - tax - charges);
  }

  const roundOff = Math.round((total - (basic + tax + charges)) * 100) / 100;
  const otherAndRound = Math.round((charges + roundOff) * 100) / 100;

  return {
    basic: Math.round(basic * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    charges: Math.round(charges * 100) / 100,
    roundOff,
    otherAndRound,
    total: Math.round(total * 100) / 100,
    paid: Math.round(paid * 100) / 100,
    due,
  };
}

/**
 * Extract PO attachment files + latest attachment updated-on timestamp.
 */
export function extractPoAttachmentMeta(po = {}, parseFn = parseInvoiceFiles) {
  const invoiceFiles = parseFn(po.supplierInvoiceFile, po.referenceNo || po.id || 'PO');
  let latestMs = 0;
  let isFallbackDate = false;

  invoiceFiles.forEach((file) => {
    const rawTs = file?.uploadedAt || file?.updatedAt;
    if (rawTs) {
      const ms = new Date(rawTs).getTime();
      if (!Number.isNaN(ms) && ms > latestMs) {
        latestMs = ms;
      }
    }
  });

  if (invoiceFiles.length > 0 && latestMs === 0) {
    const fallbackTs = po.updatedAt || po.supplierInvoiceDate || po.createdAt;
    if (fallbackTs) {
      const ms = new Date(fallbackTs).getTime();
      if (!Number.isNaN(ms)) {
        latestMs = ms;
        isFallbackDate = true;
      }
    }
  }

  const paymentProofSet = new Set();
  if (po.paymentImage) paymentProofSet.add(po.paymentImage);
  if (Array.isArray(po.paymentHistory)) {
    po.paymentHistory.forEach((h) => {
      if (h?.paymentImage) paymentProofSet.add(h.paymentImage);
    });
  }

  return {
    invoiceFiles,
    invoiceFileCount: invoiceFiles.length,
    attachmentUpdatedAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    attachmentIsFallback: isFallbackDate,
    paymentProofUrls: Array.from(paymentProofSet),
    paymentProofCount: paymentProofSet.size,
  };
}

/**
 * Compute KPI or Page-Wise summary totals across any collection of augmented POs.
 */
export function computePoCollectionSummary(poList = []) {
  const acc = {
    count: 0,
    basic: 0,
    tax: 0,
    charges: 0,
    otherAndRound: 0,
    total: 0,
    paid: 0,
    due: 0,
    paidCount: 0,
    dueCount: 0,
    unpaidCount: 0,
    partialCount: 0,
    pendingDraftCount: 0,
    totalAttachmentFiles: 0,
    posWithAttachment: 0,
  };

  if (!Array.isArray(poList)) return acc;

  poList.forEach((po) => {
    const fin = po.financialBreakdown || computePoFinancialBreakdown(po);
    const total = Number(po.totalAmount ?? fin.total ?? 0);
    const paid = Number(po.paidAmount ?? fin.paid ?? 0);
    const due = Number(po.dueAmount ?? fin.due ?? Math.max(0, total - paid));

    acc.count += 1;
    acc.basic += fin.basic;
    acc.tax += fin.tax;
    acc.charges += fin.charges;
    acc.otherAndRound += fin.otherAndRound;
    acc.total += total;
    acc.paid += paid;
    acc.due += due;

    const pStatus =
      po.paymentStatus || (paid >= total && total > 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'UNPAID');
    const hasDue = due > 0.01 || pStatus === 'UNPAID' || pStatus === 'PARTIALLY_PAID';

    if (hasDue) {
      acc.dueCount += 1;
      if (pStatus === 'PARTIALLY_PAID' || paid > 0) acc.partialCount += 1;
      else acc.unpaidCount += 1;
    } else if (total > 0 || pStatus === 'PAID') {
      acc.paidCount += 1;
    }

    const st = String(po.status || '').toUpperCase();
    if (st === 'PENDING' || st === 'DRAFT') {
      acc.pendingDraftCount += 1;
    }

    const attCount =
      po.invoiceFileCount !== undefined
        ? Number(po.invoiceFileCount)
        : parseInvoiceFiles(po.supplierInvoiceFile, po.referenceNo || po.id || 'PO').length;
    if (attCount > 0) {
      acc.posWithAttachment += 1;
      acc.totalAttachmentFiles += attCount;
    }
  });

  acc.basic = Math.round(acc.basic * 100) / 100;
  acc.tax = Math.round(acc.tax * 100) / 100;
  acc.charges = Math.round(acc.charges * 100) / 100;
  acc.otherAndRound = Math.round(acc.otherAndRound * 100) / 100;
  acc.total = Math.round(acc.total * 100) / 100;
  acc.paid = Math.round(acc.paid * 100) / 100;
  acc.due = Math.round(acc.due * 100) / 100;

  return acc;
}
