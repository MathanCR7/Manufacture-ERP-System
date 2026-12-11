/**
 * Utilities for Expenses ledger: consolidated attachments gallery, sorting tie-breaker,
 * and optional Tax/GST/Charges column configuration.
 */

export const DEFAULT_EXPENSE_OPTIONAL_COLUMNS = {
  taxable: false,
  gst: false,
  charges: false,
};

/**
 * Flatten all supporting attachments AND payment receipt photos across filtered expenses
 * so users can review, search, preview, and download every file from one unified view.
 */
export function collectExpenseAttachments(expenses = [], getCategoryMetaFn = null) {
  if (!Array.isArray(expenses)) return [];
  const items = [];

  expenses.forEach((exp) => {
    if (!exp) return;
    const catMeta = typeof getCategoryMetaFn === 'function' ? getCategoryMetaFn(exp.category) : null;
    const catLabel = catMeta?.label || exp.category || 'General';
    const baseMeta = {
      expenseId: exp.id,
      expenseNumber: exp.expenseNumber || 'EXP-—',
      expenseDate: exp.date || null,
      expenseTitle: exp.title || 'Untitled Expense',
      categoryLabel: catLabel,
      categoryColor: catMeta?.color || '#6366f1',
      supplierName: exp.supplierName || (exp.isSupplierExpense ? 'Vendor' : 'Internal'),
      invoiceNo: exp.invoiceNo || null,
      totalAmount: Number(exp.totalAmount || exp.amount || 0),
    };

    const atts = Array.isArray(exp.attachments) ? exp.attachments : [];
    atts.forEach((file, idx) => {
      if (!file) return;
      const url = file.url || (typeof file === 'string' ? file : '');
      if (!url) return;
      const name = file.name || file.originalName || url.split('/').pop() || `Attachment-${idx + 1}`;
      const isPdf =
        (file.type && String(file.type).toLowerCase().includes('pdf')) ||
        String(url).toLowerCase().split('?')[0].endsWith('.pdf');

      items.push({
        ...baseMeta,
        key: `${exp.id}-att-${file.id || idx}`,
        sourceType: 'ATTACHMENT',
        sourceLabel: 'Bill / Supporting Doc',
        fileId: file.id || `att-${idx}`,
        name,
        url,
        size: file.size || null,
        mimeType: file.type || (isPdf ? 'application/pdf' : 'image/*'),
        isPdf,
        uploadedAt: file.uploadedAt || exp.updatedAt || exp.date || null,
        rawFile: file,
      });
    });

    if (exp.paymentImage) {
      const pUrl = String(exp.paymentImage);
      const isPdf = pUrl.toLowerCase().split('?')[0].endsWith('.pdf');
      items.push({
        ...baseMeta,
        key: `${exp.id}-payment-proof`,
        sourceType: 'PAYMENT_PROOF',
        sourceLabel: 'Payment Proof',
        fileId: `proof-${exp.id}`,
        name: `Payment Receipt (${baseMeta.expenseNumber})`,
        url: pUrl,
        size: null,
        mimeType: isPdf ? 'application/pdf' : 'image/*',
        isPdf,
        uploadedAt: exp.paymentDate || exp.updatedAt || exp.date || null,
        rawFile: { url: pUrl, name: `Payment Receipt - ${baseMeta.expenseNumber}` },
      });
    }
  });

  return items;
}

/**
 * Count all files (supporting attachments + payment proof) for a single expense row.
 */
export function getExpenseTotalFileCount(exp) {
  if (!exp) return 0;
  const attCount = Array.isArray(exp.attachments) ? exp.attachments.length : 0;
  const hasProof = exp.paymentImage ? 1 : 0;
  return attCount + hasProof;
}

/**
 * Compare two expenses deterministically by the selected field, with expenseNumber & createdAt tie-breakers
 * so rows on the same date always appear in exact numeric sequence.
 */
export function compareExpensesByField(a, b, { sortBy = 'date', sortOrder = 'desc', getGstTotal, getPaidVal, getChargesTotal } = {}) {
  const gstFn = getGstTotal || ((e) => Number(e.cgstAmount || 0) + Number(e.sgstAmount || 0) + Number(e.igstAmount || 0));
  const paidFn = getPaidVal || ((e) => {
    const totalExp = Number(e.totalAmount || e.amount || 0);
    const status = e.paymentStatus || 'PAID';
    return e.paidAmount != null ? Number(e.paidAmount) : (status === 'PAID' ? totalExp : 0);
  });
  const chgFn = getChargesTotal || ((e) =>
    Number(e.shippingAmount || 0) +
    Number(e.packingAmount || 0) +
    Number(e.loadingAmount || 0) +
    Number(e.otherCharges || 0) -
    Number(e.discountAmount || 0)
  );

  let valA;
  let valB;

  switch (sortBy) {
    case 'date':
      valA = new Date(a.date).getTime() || 0;
      valB = new Date(b.date).getTime() || 0;
      break;
    case 'expenseNumber':
      valA = (a.expenseNumber || '').toLowerCase();
      valB = (b.expenseNumber || '').toLowerCase();
      break;
    case 'category':
      valA = (a.category || '').toLowerCase();
      valB = (b.category || '').toLowerCase();
      break;
    case 'title':
      valA = (a.title || '').toLowerCase();
      valB = (b.title || '').toLowerCase();
      break;
    case 'supplierName':
      valA = (a.supplierName || (a.isSupplierExpense ? '' : 'internal')).toLowerCase();
      valB = (b.supplierName || (b.isSupplierExpense ? '' : 'internal')).toLowerCase();
      break;
    case 'taxableAmount':
      valA = Number(a.taxableAmount || a.amount || 0);
      valB = Number(b.taxableAmount || b.amount || 0);
      break;
    case 'gstTax':
      valA = gstFn(a);
      valB = gstFn(b);
      break;
    case 'charges':
      valA = chgFn(a);
      valB = chgFn(b);
      break;
    case 'amount':
      valA = Number(a.totalAmount || a.amount || 0);
      valB = Number(b.totalAmount || b.amount || 0);
      break;
    case 'paidAmount':
      valA = paidFn(a);
      valB = paidFn(b);
      break;
    case 'paymentStatus':
      valA = (a.paymentStatus || 'PAID').toLowerCase();
      valB = (b.paymentStatus || 'PAID').toLowerCase();
      break;
    case 'attachments':
      valA = getExpenseTotalFileCount(a);
      valB = getExpenseTotalFileCount(b);
      break;
    default:
      valA = (a[sortBy] || '').toString().toLowerCase();
      valB = (b[sortBy] || '').toString().toLowerCase();
      break;
  }

  if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
  if (valA > valB) return sortOrder === 'asc' ? 1 : -1;

  // Deterministic tie-breaker by expenseNumber (numeric aware)
  const expNumCmp = (a.expenseNumber || '').localeCompare(b.expenseNumber || '', undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  if (expNumCmp !== 0) {
    return sortOrder === 'asc' ? expNumCmp : -expNumCmp;
  }

  const createdA = new Date(a.createdAt || 0).getTime();
  const createdB = new Date(b.createdAt || 0).getTime();
  if (createdA !== createdB) {
    return sortOrder === 'asc' ? createdA - createdB : createdB - createdA;
  }
  return 0;
}
