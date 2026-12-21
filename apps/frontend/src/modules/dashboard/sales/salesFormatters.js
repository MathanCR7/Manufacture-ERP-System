import { normalizeSalesReportsPayload } from '@/utils/salesReportsUtils';

export const REPORT_ALLOWED_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'];

export const SALES_CHART_COLORS = {
  blue: '#0A6ED1',
  emerald: '#10b981',
  amber: '#f59e0b',
  indigo: '#6366f1',
  orange: '#f97316',
  rose: '#ef4444',
  cyan: '#06b6d4',
  teal: '#14b8a6',
  slate: '#64748b',
};

export const SALES_PIE_PALETTE = [
  '#0A6ED1',
  '#10b981',
  '#f59e0b',
  '#6366f1',
  '#f97316',
  '#06b6d4',
  '#ef4444',
  '#ec4899',
  '#64748b',
];

export const SALES_DATE_PRESETS = [
  { key: 'all', label: 'All Time' },
  { key: 'this_fy', label: 'This FY (Apr–Mar)' },
  { key: 'last_fy', label: 'Last FY (Apr–Mar)' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last_7d', label: 'Last 7 Days' },
  { key: 'last_30d', label: 'Last 30 Days' },
  { key: 'this_week', label: 'This Week' },
  { key: 'last_week', label: 'Last Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'this_quarter', label: 'This Quarter' },
  { key: 'last_quarter', label: 'Last Quarter' },
  { key: 'this_year', label: 'This Year' },
  { key: 'custom', label: 'Custom Range' },
];

export const SALES_DASHBOARD_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'stages', label: 'Stages & Pipeline' },
  { key: 'ledger', label: 'Orders & Ledger' },
  { key: 'products', label: 'Products & Customers' },
  { key: 'samples', label: 'Samples & Returns' },
  { key: 'analytics', label: 'Analytics (9)' },
];

export const DOC_BADGE_MAP = {
  INVOICE: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  POS: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
  WAITING_SALES_ORDER: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  INVOICED_SO: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  WAITING_QUOTATION: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  CONVERTED_QT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  SAMPLE_ORDER: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  DELETED: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/80 dark:text-rose-200 dark:border-rose-700',
};

export const PAY_BADGE_MAP = {
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  PARTIAL: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  PENDING: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  FREE_SAMPLE: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
};

export const STAGE_FILTER_OPTIONS = [
  { value: 'INVOICE', label: 'Tax Invoice' },
  { value: 'POS', label: 'Retail POS' },
  { value: 'WAITING_SALES_ORDER', label: 'Active Sales Order' },
  { value: 'INVOICED_SO', label: 'Invoiced SO' },
  { value: 'WAITING_QUOTATION', label: 'Open Quotation' },
  { value: 'CONVERTED_QT', label: 'Converted QT' },
  { value: 'SAMPLE_ORDER', label: 'Free Sample' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'DELETED', label: 'Deleted' },
];

export const PAYMENT_FILTER_OPTIONS = [
  { value: 'PAID', label: 'Paid' },
  { value: 'PARTIAL', label: 'Partial' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'FREE_SAMPLE', label: 'Free Sample' },
];

export const CHANNEL_FILTER_OPTIONS = [
  { value: 'INTERNAL', label: 'Internal ERP' },
  { value: 'CUSTOMER_PORTAL', label: 'Customer Portal' },
];

export function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function round2(val) {
  return Math.round((toNum(val) + Number.EPSILON) * 100) / 100;
}

export function round6(val) {
  return Math.round((toNum(val) + Number.EPSILON) * 1000000) / 1000000;
}

/**
 * Exact Indian Rupee formatter — NEVER abbreviates to K, L, or Cr.
 */
export function fmtInrExact(val, { forceDecimals = false } = {}) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return 'Not tracked';
  const n = Number(val);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const hasDecimals = Math.abs(abs - Math.round(abs)) >= 0.005;
  return `${sign}Rs ${abs.toLocaleString('en-IN', {
    minimumFractionDigits: forceDecimals || hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtSignedInrExact(val) {
  const n = toNum(val);
  if (Math.abs(n) < 0.005) return fmtInrExact(0);
  return n > 0 ? `+${fmtInrExact(n)}` : fmtInrExact(n);
}

/**
 * Exact quantity formatter (no forced 1-decimal rounding, no K/L/Cr).
 */
export function fmtQtyExact(val, maxDecimals = 6) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const n = Number(val);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function fmtDateISO(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().slice(0, 10);
}

export function fmtDateIst(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatSalesStageLabel(classification) {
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

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getTodayIstParts() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  return { year: map.year, month: map.month, day: map.day };
}

function shiftYmd(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function endOfMonthDay(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Maps UI date presets (including FY April–March presets in Asia/Kolkata)
 * into query params understood by GET `/api/reports/sales_reports`.
 */
export function resolveSalesPresetParams(presetKey = 'all', customFrom = '', customTo = '') {
  const key = String(presetKey || 'all').toLowerCase();
  const { year, month, day } = getTodayIstParts();
  const today = `${year}-${pad2(month)}-${pad2(day)}`;

  switch (key) {
    case 'all':
      return { params: { datePreset: 'all' }, label: 'All Time', from: '', to: '' };
    case 'today':
      return { params: { datePreset: 'today' }, label: 'Today', from: today, to: today };
    case 'yesterday': {
      const yest = shiftYmd(year, month, day, -1);
      return { params: { datePreset: 'yesterday' }, label: 'Yesterday', from: yest, to: yest };
    }
    case 'last_7d': {
      const start = shiftYmd(year, month, day, -6);
      return {
        params: { datePreset: 'custom', startDate: start, endDate: today },
        label: 'Last 7 Days',
        from: start,
        to: today,
      };
    }
    case 'last_30d': {
      const start = shiftYmd(year, month, day, -29);
      return {
        params: { datePreset: 'custom', startDate: start, endDate: today },
        label: 'Last 30 Days',
        from: start,
        to: today,
      };
    }
    case 'this_week':
      return { params: { datePreset: 'this_week' }, label: 'This Week', from: '', to: '' };
    case 'last_week':
      return { params: { datePreset: 'last_week' }, label: 'Last Week', from: '', to: '' };
    case 'this_month':
      return { params: { datePreset: 'this_month' }, label: 'This Month', from: `${year}-${pad2(month)}-01`, to: today };
    case 'last_month': {
      const prevM = month === 1 ? 12 : month - 1;
      const prevY = month === 1 ? year - 1 : year;
      const start = `${prevY}-${pad2(prevM)}-01`;
      const end = `${prevY}-${pad2(prevM)}-${pad2(endOfMonthDay(prevY, prevM))}`;
      return { params: { datePreset: 'custom', startDate: start, endDate: end }, label: 'Last Month', from: start, to: end };
    }
    case 'this_quarter':
      return { params: { datePreset: 'this_quarter' }, label: 'This Quarter', from: '', to: '' };
    case 'last_quarter': {
      const qIdx = Math.floor((month - 1) / 3);
      const prevQIdx = qIdx === 0 ? 3 : qIdx - 1;
      const prevQY = qIdx === 0 ? year - 1 : year;
      const startM = prevQIdx * 3 + 1;
      const endM = startM + 2;
      const start = `${prevQY}-${pad2(startM)}-01`;
      const end = `${prevQY}-${pad2(endM)}-${pad2(endOfMonthDay(prevQY, endM))}`;
      return { params: { datePreset: 'custom', startDate: start, endDate: end }, label: 'Last Quarter', from: start, to: end };
    }
    case 'this_fy': {
      const fyStartY = month >= 4 ? year : year - 1;
      const start = `${fyStartY}-04-01`;
      const end = `${fyStartY + 1}-03-31`;
      return {
        params: { datePreset: 'custom', startDate: start, endDate: end },
        label: `FY ${fyStartY}-${String(fyStartY + 1).slice(-2)}`,
        from: start,
        to: end,
      };
    }
    case 'last_fy': {
      const fyStartY = (month >= 4 ? year : year - 1) - 1;
      const start = `${fyStartY}-04-01`;
      const end = `${fyStartY + 1}-03-31`;
      return {
        params: { datePreset: 'custom', startDate: start, endDate: end },
        label: `FY ${fyStartY}-${String(fyStartY + 1).slice(-2)}`,
        from: start,
        to: end,
      };
    }
    case 'this_year':
      return { params: { datePreset: 'this_year' }, label: `Year ${year}`, from: `${year}-01-01`, to: today };
    case 'custom': {
      const s = customFrom || '';
      const e = customTo || '';
      if (s && e) {
        return {
          params: { datePreset: 'custom', startDate: s, endDate: e },
          label: `${s} to ${e}`,
          from: s,
          to: e,
        };
      }
      return { params: { datePreset: 'all' }, label: 'Custom Range', from: s, to: e };
    }
    default:
      return { params: { datePreset: 'all' }, label: 'All Time', from: '', to: '' };
  }
}

function escapeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function exportSalesCsv(filename, columns, rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const header = columns.map((c) => escapeCsvCell(c.header ?? c.label ?? c.key)).join(',');
  const lines = rows.map((row) =>
    columns
      .map((c) => {
        const val = typeof c.csvValue === 'function'
          ? c.csvValue(row)
          : typeof c.format === 'function'
            ? c.format(row[c.key], row)
            : row[c.key];
        return escapeCsvCell(val);
      })
      .join(',')
  );
  const blob = new Blob([[header, ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function summarizeDocs(docs = []) {
  let qty = 0;
  let exclGst = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let gstAmt = 0;
  let freight = 0;
  let packingCharges = 0;
  let loadingCharges = 0;
  let otherCharges = 0;
  let discountValue = 0;
  let roundOff = 0;
  let withGst = 0;
  let paidAmount = 0;
  let dueAmount = 0;
  let paidDocs = 0;
  let partialDocs = 0;
  let dueDocs = 0;
  let costExclTax = 0;
  let costTaxAmt = 0;
  let costWithTax = 0;
  let notionalExclGst = 0;
  let notionalGstAmt = 0;
  let notionalWithGst = 0;

  for (const d of docs) {
    qty = round6(qty + toNum(d.totalQty));
    exclGst = round2(exclGst + toNum(d.exclGst));
    cgst = round2(cgst + toNum(d.cgst));
    sgst = round2(sgst + toNum(d.sgst));
    igst = round2(igst + toNum(d.igst));
    gstAmt = round2(gstAmt + toNum(d.gstAmt));
    freight = round2(freight + toNum(d.freight));
    packingCharges = round2(packingCharges + toNum(d.packingCharges));
    loadingCharges = round2(loadingCharges + toNum(d.loadingCharges));
    otherCharges = round2(otherCharges + toNum(d.otherCharges));
    discountValue = round2(discountValue + toNum(d.discountValue));
    roundOff = round2(roundOff + toNum(d.roundOff));
    withGst = round2(withGst + toNum(d.withGst));
    paidAmount = round2(paidAmount + toNum(d.paidAmount));
    dueAmount = round2(dueAmount + toNum(d.dueAmount));
    costExclTax = round2(costExclTax + toNum(d.costExclTax));
    costTaxAmt = round2(costTaxAmt + toNum(d.costTaxAmt));
    costWithTax = round2(costWithTax + toNum(d.costWithTax));
    notionalExclGst = round2(notionalExclGst + toNum(d.notionalExclGst));
    notionalGstAmt = round2(notionalGstAmt + toNum(d.notionalGstAmt));
    notionalWithGst = round2(notionalWithGst + toNum(d.notionalWithGst));
    if (d.paymentStatus === 'PAID') paidDocs += 1;
    else if (d.paymentStatus === 'PARTIAL') partialDocs += 1;
    else if (!d.isSample) dueDocs += 1;
  }

  const profitExclVsExcl = round2(exclGst - costExclTax);
  const profitAmount = round2(exclGst - costWithTax);
  const marginPct = exclGst > 0 ? round2((profitAmount / exclGst) * 100) : 0;

  return {
    count: docs.length,
    qty,
    exclGst,
    cgst,
    sgst,
    igst,
    gstAmt,
    freight,
    packingCharges,
    loadingCharges,
    otherCharges,
    discountValue,
    roundOff,
    withGst,
    paidAmount,
    dueAmount,
    paidDocs,
    partialDocs,
    dueDocs,
    costExclTax,
    costTaxAmt,
    costWithTax,
    profitExclVsExcl,
    profitAmount,
    marginPct,
    notionalExclGst,
    notionalGstAmt,
    notionalWithGst,
  };
}

/**
 * Normalizes raw `/reports/sales_reports` response and optionally applies
 * multi-select client-side dimension filters (customer, stage, payment, channel)
 * so every KPI card, reconciliation pill, table, and all 9 charts stay 100% consistent.
 */
/**
 * Rule 1: Only active Tax Invoice / Retail POS sales bills carry costing.
 * All other documents (Sales Orders, Quotations, Sample Orders, Cancelled, Deleted)
 * have costing forced to 0.
 */
export function isInvoiceSalesBill(doc) {
  if (!doc || doc.isDeleted || doc.isCancelled || doc.isSample) return false;
  const cls = String(doc.classification || '').toUpperCase();
  return Boolean(doc.isInvoice || cls === 'INVOICE' || cls === 'POS');
}

/**
 * Rule 2: Only documents whose paymentStatus is strictly 'PAID' count their full
 * amount (withGst) as credit/collected. All other statuses contribute 0 credit.
 */
export function isPaidSalesDoc(doc) {
  if (!doc || doc.isDeleted || doc.isCancelled || doc.isSample) return false;
  return String(doc.paymentStatus || '').trim().toUpperCase() === 'PAID';
}

function sanitizeDocumentRow(d) {
  const withGst = d.isSample ? 0 : round2(toNum(d.withGst));
  const exclGst = d.isSample ? 0 : round2(toNum(d.exclGst));
  const invoiceBill = isInvoiceSalesBill(d);
  const paid = isPaidSalesDoc(d);

  // Costing ONLY on invoice sales bills
  const costExclTax = invoiceBill ? round2(toNum(d.costExclTax)) : 0;
  const costTaxAmt = invoiceBill ? round2(toNum(d.costTaxAmt)) : 0;
  const costWithTax = invoiceBill ? round2(toNum(d.costWithTax)) : 0;
  const profitAmount = invoiceBill ? round2(exclGst - costWithTax) : 0;
  const marginPct = invoiceBill && exclGst > 0 ? round2((profitAmount / exclGst) * 100) : 0;

  // Credit (paidAmount) = FULL withGst ONLY if paymentStatus === 'PAID'; otherwise 0
  const paidAmount = paid ? withGst : 0;
  const dueAmount = (d.isSample || d.isDeleted || d.isCancelled) ? 0 : (paid ? 0 : withGst);

  return {
    ...d,
    exclGst,
    withGst,
    costExclTax,
    costTaxAmt,
    costWithTax,
    profitAmount,
    marginPct,
    paidAmount,
    dueAmount,
  };
}

function sanitizeLineItemRow(li) {
  const invoiceBill = isInvoiceSalesBill(li);
  const withoutGst = li.isSample ? 0 : round2(toNum(li.withoutGst));
  const costExclTax = invoiceBill ? round2(toNum(li.costExclTax)) : 0;
  const costTaxAmt = invoiceBill ? round2(toNum(li.costTaxAmt)) : 0;
  const costWithTax = invoiceBill ? round2(toNum(li.costWithTax)) : 0;
  const fifoUnitCost = invoiceBill ? round2(toNum(li.fifoUnitCost)) : 0;
  const profitAmount = invoiceBill ? round2(withoutGst - costWithTax) : 0;
  const marginPct = invoiceBill && withoutGst > 0 ? round2((profitAmount / withoutGst) * 100) : 0;

  return {
    ...li,
    withoutGst,
    fifoUnitCost,
    costExclTax,
    costTaxAmt,
    costWithTax,
    profitAmount,
    marginPct,
  };
}

export function buildSalesSparklines(model) {
  const docs = (model?.documents || []).filter((d) => !d.isDeleted && !d.isCancelled && d.date);
  const byDay = new Map();
  for (const d of docs) {
    const day = String(d.date).slice(0, 10);
    const cur = byDay.get(day) || {
      day,
      netSales: 0,
      so: 0,
      qt: 0,
      samples: 0,
      cogs: 0,
      collected: 0,
    };
    if (isInvoiceSalesBill(d)) {
      cur.netSales = round2(cur.netSales + toNum(d.exclGst));
      cur.cogs = round2(cur.cogs + toNum(d.costWithTax));
    } else if (d.classification === 'WAITING_SALES_ORDER' || d.classification === 'INVOICED_SO') {
      cur.so = round2(cur.so + toNum(d.withGst));
    } else if (d.classification === 'WAITING_QUOTATION' || d.classification === 'CONVERTED_QT') {
      cur.qt = round2(cur.qt + toNum(d.withGst));
    } else if (d.isSample) {
      cur.samples = round2(cur.samples + toNum(d.notionalWithGst));
    }
    // Credit sparkline: ONLY status === 'PAID' counts all amount as credit
    if (isPaidSalesDoc(d)) {
      cur.collected = round2(cur.collected + toNum(d.withGst));
    }
    byDay.set(day, cur);
  }
  const ordered = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  const series = (key) => ordered.map((r) => ({ period: r.day, value: r[key] }));
  return {
    netSales: series('netSales'),
    salesOrders: series('so'),
    quotations: series('qt'),
    samples: series('samples'),
    cogs: series('cogs'),
    collected: series('collected'),
  };
}

export function buildSalesAlerts(model) {
  const alerts = [];
  const docs = model?.documents || [];
  const s = model?.summary || {};
  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const overdueSos = docs.filter(
    (d) =>
      !d.isDeleted &&
      !d.isCancelled &&
      d.classification === 'WAITING_SALES_ORDER' &&
      d.deliveryDate &&
      String(d.deliveryDate).slice(0, 10) < todayIso
  );
  if (overdueSos.length > 0) {
    const overdueVal = round2(overdueSos.reduce((acc, d) => acc + toNum(d.withGst), 0));
    alerts.push({
      key: 'overdue_so',
      severity: 'CRITICAL',
      title: `${overdueSos.length} overdue active sales order(s)`,
      note: `Past delivery date · Value ${fmtInrExact(overdueVal)}`,
      targetTab: 'ledger',
    });
  }

  const totalDue = toNum(s.customers?.totalDue);
  if (totalDue > 0.01) {
    const dueDocsCount = docs.filter((d) => !d.isDeleted && !d.isCancelled && !d.isSample && toNum(d.dueAmount) > 0.01).length;
    alerts.push({
      key: 'customer_due',
      severity: 'CRITICAL',
      title: `Unpaid amount (excl. non-PAID credit): ${fmtInrExact(totalDue)}`,
      note: `${dueDocsCount} document(s) without PAID status`,
      targetTab: 'products',
    });
  }

  const openSoCount = toNum(s.salesOrders?.open?.count);
  if (openSoCount > 0) {
    alerts.push({
      key: 'open_so_unbilled',
      severity: 'WARNING',
      title: `${openSoCount} active sales order(s) awaiting invoice`,
      note: `Value ${fmtInrExact(s.salesOrders?.open?.withGst)} · ${fmtQtyExact(s.salesOrders?.open?.qty || 0)} units (no costing until invoiced)`,
      targetTab: 'ledger',
    });
  }

  const openQtCount = toNum(s.quotations?.open?.count);
  if (openQtCount > 0) {
    alerts.push({
      key: 'open_qt',
      severity: 'WARNING',
      title: `${openQtCount} open quotation(s) awaiting conversion`,
      note: `Pipeline ${fmtInrExact(s.quotations?.open?.withGst)} · Conv rate ${s.quotations?.conversionRatePct || 0}%`,
      targetTab: 'ledger',
    });
  }

  const returnsCount = toNum(s.returns?.count);
  if (returnsCount > 0) {
    alerts.push({
      key: 'sales_returns',
      severity: 'WARNING',
      title: `${returnsCount} sales return(s) recorded`,
      note: `Refund ${fmtInrExact(s.returns?.withTax)} · Damaged ${fmtQtyExact(s.returns?.damagedQty || 0)}`,
      targetTab: 'samples',
    });
  }

  const sampleCount = toNum(s.sampleOrders?.count);
  if (sampleCount > 0) {
    alerts.push({
      key: 'sample_orders_info',
      severity: 'INFO',
      title: `${sampleCount} free sample order(s) issued`,
      note: `Notional MRP ${fmtInrExact(s.sampleOrders?.notionalWithGst)} · Costing: Rs 0 (non-invoice)`,
      targetTab: 'samples',
    });
  }

  const invPosCount = toNum(s.invoicesAndPos?.count);
  if (invPosCount === 0) {
    alerts.push({
      key: 'no_invoices',
      severity: 'INFO',
      title: 'No Tax Invoices or POS bills posted in this period',
      note: 'Costing applies only to invoice sales bills',
      targetTab: 'stages',
    });
  }

  const delCount = (model?.deletedAuditRecords || []).length;
  if (delCount > 0) {
    alerts.push({
      key: 'deleted_audit',
      severity: 'INFO',
      title: `${delCount} deleted / cancelled order(s) in audit trail`,
      note: `Value ${fmtInrExact(s.deletedAndCancelled?.withGst)}`,
      targetTab: 'samples',
    });
  }

  const counts = {
    critical: alerts.filter((a) => a.severity === 'CRITICAL').length,
    warning: alerts.filter((a) => a.severity === 'WARNING').length,
    info: alerts.filter((a) => a.severity === 'INFO').length,
  };

  return { alerts, counts };
}

/**
 * Normalizes raw `/reports/sales_reports` response, ALWAYS enforces:
 *   1. Costing ONLY on Invoice sales bills (Tax Invoice / Retail POS).
 *   2. Credit (paidAmount) = full amount ONLY when paymentStatus === 'PAID'; otherwise 0.
 * Also applies optional multi-select dimension filters so KPI cards, alerts,
 * sparklines, tables, and all 9 charts stay 100% consistent.
 */
export function buildFilteredSalesModel(rawPayload, dims = {}) {
  const base = normalizeSalesReportsPayload(rawPayload);
  const selCustomers = Array.isArray(dims.customer) ? dims.customer : [];
  const selStages = Array.isArray(dims.stage) ? dims.stage : [];
  const selPayments = Array.isArray(dims.payment) ? dims.payment : [];
  const selChannels = Array.isArray(dims.channel) ? dims.channel : [];

  const hasDimFilter =
    selCustomers.length > 0 || selStages.length > 0 || selPayments.length > 0 || selChannels.length > 0;

  const custSet = new Set(selCustomers);
  const stageSet = new Set(selStages);
  const paySet = new Set(selPayments);
  const chSet = new Set(selChannels);

  const sanitizedDocs = base.documents.map(sanitizeDocumentRow);
  const sanitizedLines = base.lineItems.map(sanitizeLineItemRow);
  const sanitizedSampleDocs = base.sampleOrdersDetail.map(sanitizeDocumentRow);
  const sanitizedSampleLines = base.sampleLineItems.map(sanitizeLineItemRow);
  const sanitizedDeleted = base.deletedAuditRecords.map((rec) => ({
    ...rec,
    costWithTax: 0,
  }));

  const documents = hasDimFilter
    ? sanitizedDocs.filter((d) => {
        if (custSet.size > 0 && !custSet.has(d.customerName)) return false;
        if (stageSet.size > 0 && !stageSet.has(d.classification)) return false;
        if (paySet.size > 0 && !paySet.has(d.paymentStatus)) return false;
        if (chSet.size > 0 && !chSet.has(d.orderSource)) return false;
        return true;
      })
    : sanitizedDocs;

  const allowedOrderIds = new Set(documents.map((d) => d.id));
  const allowedDocNos = new Set(documents.map((d) => d.docNo));

  const lineItems = hasDimFilter
    ? sanitizedLines.filter((li) => allowedOrderIds.has(li.orderId) || allowedDocNos.has(li.docNo))
    : sanitizedLines;
  const sampleOrdersDetail = hasDimFilter
    ? sanitizedSampleDocs.filter((d) => allowedOrderIds.has(d.id) || allowedDocNos.has(d.docNo))
    : sanitizedSampleDocs;
  const sampleLineItems = hasDimFilter
    ? sanitizedSampleLines.filter((li) => allowedOrderIds.has(li.orderId) || allowedDocNos.has(li.docNo))
    : sanitizedSampleLines;
  const returns = hasDimFilter
    ? base.returns.filter((r) => {
        if (custSet.size > 0 && !custSet.has(r.customerName)) return false;
        if (stageSet.size > 0 || paySet.size > 0 || chSet.size > 0) {
          return allowedOrderIds.has(r.orderId) || allowedDocNos.has(r.invoiceDocNo);
        }
        return true;
      })
    : base.returns;
  const deletedAuditRecords = hasDimFilter
    ? sanitizedDeleted.filter((rec) => {
        if (custSet.size > 0 && !custSet.has(rec.customerName)) return false;
        if (stageSet.size > 0 && !stageSet.has('DELETED') && !stageSet.has('CANCELLED')) return false;
        return true;
      })
    : sanitizedDeleted;

  const activeDocs = documents.filter((d) => !d.isDeleted && !d.isCancelled);
  const taxInvoiceDocs = activeDocs.filter((d) => d.classification === 'INVOICE');
  const posDocs = activeDocs.filter((d) => d.classification === 'POS');
  const invoiceAndPosDocs = activeDocs.filter((d) => isInvoiceSalesBill(d));
  const soOpenDocs = activeDocs.filter((d) => d.classification === 'WAITING_SALES_ORDER');
  const soInvoicedDocs = activeDocs.filter((d) => d.classification === 'INVOICED_SO');
  const soAllDocs = [...soOpenDocs, ...soInvoicedDocs];
  const qtOpenDocs = activeDocs.filter((d) => d.classification === 'WAITING_QUOTATION');
  const qtConvertedDocs = activeDocs.filter((d) => d.classification === 'CONVERTED_QT');
  const qtAllDocs = [...qtOpenDocs, ...qtConvertedDocs];
  const sampleDocs = activeDocs.filter((d) => d.isSample);
  const dbDeletedDocs = documents.filter((d) => d.isDeleted);
  const cancelledDocs = documents.filter((d) => d.isCancelled);

  const taxInvSum = summarizeDocs(taxInvoiceDocs);
  const posSum = summarizeDocs(posDocs);
  const revOutSum = summarizeDocs(invoiceAndPosDocs);
  const soOpenSum = summarizeDocs(soOpenDocs);
  const soInvoicedSum = summarizeDocs(soInvoicedDocs);
  const soAllSum = summarizeDocs(soAllDocs);
  const qtOpenSum = summarizeDocs(qtOpenDocs);
  const qtConvertedSum = summarizeDocs(qtConvertedDocs);
  const qtAllSum = summarizeDocs(qtAllDocs);
  const sampleSum = summarizeDocs(sampleDocs);
  const delCancelSum = summarizeDocs([...dbDeletedDocs, ...cancelledDocs]);
  const nonSupersededSum = summarizeDocs([...invoiceAndPosDocs, ...soOpenDocs, ...qtOpenDocs, ...sampleDocs]);
  const portalSum = summarizeDocs(activeDocs.filter((d) => d.orderSource === 'CUSTOMER_PORTAL'));
  const internalSum = summarizeDocs(activeDocs.filter((d) => d.orderSource !== 'CUSTOMER_PORTAL'));

  const retQty = round6(returns.reduce((s, r) => s + toNum(r.quantity), 0));
  const retExcl = round2(returns.reduce((s, r) => s + toNum(r.exclTax), 0));
  const retTax = round2(returns.reduce((s, r) => s + toNum(r.tax), 0));
  const retIncl = round2(returns.reduce((s, r) => s + toNum(r.withTax), 0));

  const netExclAfterReturns = round2(revOutSum.exclGst - retExcl);
  const netGstAfterReturns = round2(revOutSum.gstAmt - retTax);
  const netWithGstAfterReturns = round2(revOutSum.withGst - retIncl);
  const netProfitAfterSampleAndReturns = round2(revOutSum.profitAmount - retExcl);

  const documentStageMatrix = [
    { stageKey: 'INVOICE', stageLabel: 'Tax Invoices (Stock OUT)', redirectType: 'Invoice', ...taxInvSum },
    { stageKey: 'POS', stageLabel: 'Retail POS Bills (Stock OUT)', redirectType: 'POS', ...posSum },
    { stageKey: 'SALES_ORDER_OPEN', stageLabel: 'Standard Sales Orders (Active / Waiting)', redirectType: 'Sales Order', ...soOpenSum },
    { stageKey: 'SALES_ORDER_CONVERTED', stageLabel: 'Standard Sales Orders (Invoiced)', redirectType: 'Sales Order', ...soInvoicedSum },
    { stageKey: 'QUOTATION_OPEN', stageLabel: 'Quotations (Open Pipeline)', redirectType: 'Quotation', ...qtOpenSum },
    { stageKey: 'QUOTATION_CONVERTED', stageLabel: 'Quotations (Converted to SO)', redirectType: 'Quotation', ...qtConvertedSum },
    { stageKey: 'SAMPLE_ORDER', stageLabel: 'Sample Orders (Free / No Costing)', redirectType: 'Sample Order', ...sampleSum },
    { stageKey: 'DELETED_CANCELLED', stageLabel: 'Deleted / Cancelled Documents', redirectType: 'ALL', ...delCancelSum },
  ];

  // Recompute product ranking from sanitized lineItems (costing ONLY from Invoice/POS bills)
  const prodMap = new Map();
  for (const li of lineItems) {
    const isSup = li.classification === 'INVOICED_SO' || li.classification === 'CONVERTED_QT';
    if (li.isDeleted || li.isCancelled || isSup || li.itemType === 'PACKING_RM') continue;
    const key = `${li.itemType}::${li.code}::${li.name}`;
    const prev = prodMap.get(key) || {
      id: key,
      itemType: li.itemType,
      code: li.code,
      name: li.name,
      category: li.category,
      uom: li.uom,
      invoicedQty: 0,
      waitingQty: 0,
      sampleQty: 0,
      totalQty: 0,
      exclGst: 0,
      gstAmt: 0,
      withGst: 0,
      costExclTax: 0,
      costTaxAmt: 0,
      costWithTax: 0,
      sampleCostWithTax: 0,
      profitAmount: 0,
      marginPct: 0,
      docsCount: 0,
      _docs: new Set(),
    };
    if (li.isSample) {
      prev.sampleQty = round6(prev.sampleQty + toNum(li.qty));
    } else if (isInvoiceSalesBill(li)) {
      prev.invoicedQty = round6(prev.invoicedQty + toNum(li.qty));
      prev.exclGst = round2(prev.exclGst + toNum(li.withoutGst));
      prev.gstAmt = round2(prev.gstAmt + toNum(li.gstAmt));
      prev.withGst = round2(prev.withGst + toNum(li.withGst));
      prev.costExclTax = round2(prev.costExclTax + toNum(li.costExclTax));
      prev.costTaxAmt = round2(prev.costTaxAmt + toNum(li.costTaxAmt));
      prev.costWithTax = round2(prev.costWithTax + toNum(li.costWithTax));
    } else {
      prev.waitingQty = round6(prev.waitingQty + toNum(li.qty));
    }
    prev.totalQty = round6(prev.invoicedQty + prev.waitingQty + prev.sampleQty);
    prev.profitAmount = round2(prev.exclGst - prev.costWithTax);
    prev.marginPct = prev.exclGst > 0 ? round2((prev.profitAmount / prev.exclGst) * 100) : 0;
    prev._docs.add(li.docNo);
    prev.docsCount = prev._docs.size;
    prodMap.set(key, prev);
  }

  const productSalesRanking = [...prodMap.values()]
    .map((entry) => {
      const rest = { ...entry };
      delete rest._docs;
      return rest;
    })
    .sort((a, b) => (b.withGst - a.withGst) || (b.totalQty - a.totalQty))
    .map((r, i) => ({ rank: i + 1, ...r }));

  // Recompute customer rollup from sanitized activeDocs
  const custMeta = new Map(base.customers.map((c) => [c.name, c]));
  const custMap = new Map();
  for (const d of activeDocs) {
    const meta = custMeta.get(d.customerName);
    const prev = custMap.get(d.customerName) || {
      id: d.customerId || d.customerName,
      name: d.customerName,
      phone: d.customerPhone || meta?.phone || '—',
      gstin: meta?.gstin || 'URP',
      customerType: d.customerType || meta?.customerType || 'RETAIL',
      creditLimit: meta?.creditLimit || 0,
      invoiceCount: 0,
      posCount: 0,
      salesOrderCount: 0,
      quotationCount: 0,
      sampleCount: 0,
      exclGst: 0,
      gstAmt: 0,
      withGst: 0,
      costExclTax: 0,
      costTaxAmt: 0,
      costWithTax: 0,
      sampleCostWithTax: 0,
      profitAmount: 0,
      marginPct: 0,
      paidAmount: 0,
      dueAmount: 0,
      waitingWithGst: 0,
      returnCount: 0,
      returnAmount: 0,
    };
    const isSuperseded = d.classification === 'INVOICED_SO' || d.classification === 'CONVERTED_QT';
    if (d.isSample) {
      prev.sampleCount += 1;
    } else if (d.classification === 'POS') {
      prev.posCount += 1;
      prev.exclGst = round2(prev.exclGst + toNum(d.exclGst));
      prev.gstAmt = round2(prev.gstAmt + toNum(d.gstAmt));
      prev.withGst = round2(prev.withGst + toNum(d.withGst));
      prev.costExclTax = round2(prev.costExclTax + toNum(d.costExclTax));
      prev.costTaxAmt = round2(prev.costTaxAmt + toNum(d.costTaxAmt));
      prev.costWithTax = round2(prev.costWithTax + toNum(d.costWithTax));
    } else if (isInvoiceSalesBill(d)) {
      prev.invoiceCount += 1;
      prev.exclGst = round2(prev.exclGst + toNum(d.exclGst));
      prev.gstAmt = round2(prev.gstAmt + toNum(d.gstAmt));
      prev.withGst = round2(prev.withGst + toNum(d.withGst));
      prev.costExclTax = round2(prev.costExclTax + toNum(d.costExclTax));
      prev.costTaxAmt = round2(prev.costTaxAmt + toNum(d.costTaxAmt));
      prev.costWithTax = round2(prev.costWithTax + toNum(d.costWithTax));
    } else if (d.classification === 'WAITING_SALES_ORDER') {
      prev.salesOrderCount += 1;
      prev.waitingWithGst = round2(prev.waitingWithGst + toNum(d.withGst));
    } else if (d.classification === 'INVOICED_SO') {
      prev.salesOrderCount += 1;
    } else if (d.classification === 'WAITING_QUOTATION') {
      prev.quotationCount += 1;
      prev.waitingWithGst = round2(prev.waitingWithGst + toNum(d.withGst));
    } else if (d.classification === 'CONVERTED_QT') {
      prev.quotationCount += 1;
    }
    // Paid-only credit across active non-superseded docs (avoid double counting converted QT/SO)
    if (!d.isSample && !isSuperseded) {
      prev.paidAmount = round2(prev.paidAmount + toNum(d.paidAmount));
      prev.dueAmount = round2(prev.dueAmount + toNum(d.dueAmount));
    }
    prev.profitAmount = round2(prev.exclGst - prev.costWithTax);
    prev.marginPct = prev.exclGst > 0 ? round2((prev.profitAmount / prev.exclGst) * 100) : 0;
    custMap.set(d.customerName, prev);
  }
  const customers = [...custMap.values()].sort(
    (a, b) => (b.withGst - a.withGst) || (b.waitingWithGst - a.waitingWithGst) || (b.paidAmount - a.paidAmount)
  );

  // Recompute daily trend from sanitized activeDocs
  const dailyMap = new Map();
  for (const d of activeDocs) {
    if (!d.date) continue;
    const dayKey = String(d.date).slice(0, 10);
    const t = dailyMap.get(dayKey) || {
      name: dayKey,
      exclGst: 0,
      gstAmt: 0,
      withGst: 0,
      costWithTax: 0,
      creditAmount: 0,
      docs: 0,
    };
    if (isInvoiceSalesBill(d)) {
      t.exclGst = round2(t.exclGst + toNum(d.exclGst));
      t.gstAmt = round2(t.gstAmt + toNum(d.gstAmt));
      t.withGst = round2(t.withGst + toNum(d.withGst));
      t.costWithTax = round2(t.costWithTax + toNum(d.costWithTax));
      t.docs += 1;
    }
    if (isPaidSalesDoc(d)) {
      t.creditAmount = round2(t.creditAmount + toNum(d.withGst));
    }
    dailyMap.set(dayKey, t);
  }

  const sampleProdMap = new Map();
  for (const li of sampleLineItems) {
    const key = `${li.code}::${li.name}`;
    const prev = sampleProdMap.get(key) || {
      name: li.code && li.code !== 'PROD' ? `${li.code} ${li.name}` : li.name,
      qty: 0,
      costExclTax: 0,
      costTaxAmt: 0,
      costWithTax: 0,
      notionalWithGst: 0,
    };
    prev.qty = round6(prev.qty + toNum(li.qty));
    prev.notionalWithGst = round2(prev.notionalWithGst + toNum(li.notionalRate) * toNum(li.qty) * (1 + toNum(li.gstPct) / 100));
    sampleProdMap.set(key, prev);
  }

  const shortStageName = (stageKey) => ({
    INVOICE: 'Tax Invoice',
    POS: 'Retail POS',
    SALES_ORDER_OPEN: 'Active SO',
    SALES_ORDER_CONVERTED: 'Invoiced SO',
    QUOTATION_OPEN: 'Open QT',
    QUOTATION_CONVERTED: 'Conv QT',
    SAMPLE_ORDER: 'Sample Ord',
    DELETED_CANCELLED: 'Deleted/Can',
  }[stageKey] || stageKey);

  const charts = {
    docTypeComparison: documentStageMatrix
      .filter((m) => m.count > 0 || ['INVOICE', 'POS', 'SALES_ORDER_OPEN', 'QUOTATION_OPEN', 'SAMPLE_ORDER'].includes(m.stageKey))
      .map((m) => ({
        name: shortStageName(m.stageKey),
        docs: m.count,
        exclGst: m.exclGst,
        gstAmt: m.gstAmt,
        withGst: m.withGst,
        costExclTax: m.costExclTax,
        costTaxAmt: m.costTaxAmt,
        costWithTax: m.costWithTax,
        profitAmount: m.profitAmount,
      })),
    salesVsCostTaxComparison: [
      { name: 'Invoices & POS (Sales)', exclTax: revOutSum.exclGst, taxAmt: revOutSum.gstAmt, withTax: revOutSum.withGst },
      { name: 'Invoices & POS (Cost)', exclTax: revOutSum.costExclTax, taxAmt: revOutSum.costTaxAmt, withTax: revOutSum.costWithTax },
      { name: 'Active SO Pipeline', exclTax: soOpenSum.exclGst, taxAmt: soOpenSum.gstAmt, withTax: soOpenSum.withGst },
      { name: 'Open Quotations', exclTax: qtOpenSum.exclGst, taxAmt: qtOpenSum.gstAmt, withTax: qtOpenSum.withGst },
      { name: 'Paid Credit (Status=PAID)', exclTax: nonSupersededSum.paidAmount, taxAmt: 0, withTax: nonSupersededSum.paidAmount },
    ],
    dailySalesTrend: [...dailyMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    pipelineFunnel: [
      { name: 'Quotations (All)', docs: qtAllSum.count, withGst: qtAllSum.withGst, costWithTax: 0 },
      { name: 'Sales Orders (All)', docs: soAllSum.count, withGst: soAllSum.withGst, costWithTax: 0 },
      { name: 'Invoices & POS', docs: revOutSum.count, withGst: revOutSum.withGst, costWithTax: revOutSum.costWithTax },
      { name: 'Sample Orders', docs: sampleSum.count, withGst: sampleSum.notionalWithGst, costWithTax: 0 },
    ],
    topProductsRevenueCost: productSalesRanking.slice(0, 12).map((p) => ({
      name: p.code && p.code !== '—' ? `${p.code} ${p.name}` : p.name,
      exclGst: p.exclGst,
      costWithTax: p.costWithTax,
      profitAmount: p.profitAmount,
      withGst: p.withGst,
    })),
    topCustomersSales: customers
      .filter((c) => c.withGst > 0 || c.waitingWithGst > 0 || c.paidAmount > 0)
      .slice(0, 12)
      .map((c) => ({
        name: c.name,
        paidAmount: c.paidAmount,
        dueAmount: c.dueAmount,
        costWithTax: c.costWithTax,
        withGst: c.withGst,
      })),
    sampleCostBreakdown: [...sampleProdMap.values()],
    paymentStatusMix: ['PAID', 'PARTIAL', 'PENDING', 'FREE_SAMPLE'].map((st) => {
      const matching = activeDocs.filter((d) =>
        st === 'FREE_SAMPLE'
          ? d.isSample
          : (!d.isSample && (st === 'PENDING' ? (d.paymentStatus !== 'PAID' && d.paymentStatus !== 'PARTIAL') : d.paymentStatus === st))
      );
      const agg = summarizeDocs(matching);
      return {
        name: st === 'FREE_SAMPLE' ? 'Free Sample' : st,
        docs: agg.count,
        withGst: st === 'FREE_SAMPLE' ? agg.notionalWithGst : agg.withGst,
        paidAmount: agg.paidAmount,
        dueAmount: agg.dueAmount,
      };
    }),
    taxAndChannelMix: [
      {
        name: 'Intra-State (CGST+SGST)',
        docs: activeDocs.filter((d) => d.taxType === 'INTRA_STATE').length,
        exclGst: round2(activeDocs.filter((d) => d.taxType === 'INTRA_STATE').reduce((s, d) => s + toNum(d.exclGst), 0)),
        gstAmt: round2(activeDocs.filter((d) => d.taxType === 'INTRA_STATE').reduce((s, d) => s + toNum(d.gstAmt), 0)),
        withGst: round2(activeDocs.filter((d) => d.taxType === 'INTRA_STATE').reduce((s, d) => s + toNum(d.withGst), 0)),
      },
      {
        name: 'Inter-State (IGST)',
        docs: activeDocs.filter((d) => d.taxType === 'INTER_STATE').length,
        exclGst: round2(activeDocs.filter((d) => d.taxType === 'INTER_STATE').reduce((s, d) => s + toNum(d.exclGst), 0)),
        gstAmt: round2(activeDocs.filter((d) => d.taxType === 'INTER_STATE').reduce((s, d) => s + toNum(d.gstAmt), 0)),
        withGst: round2(activeDocs.filter((d) => d.taxType === 'INTER_STATE').reduce((s, d) => s + toNum(d.withGst), 0)),
      },
      { name: 'Internal ERP Channel', docs: internalSum.count, exclGst: internalSum.exclGst, gstAmt: internalSum.gstAmt, withGst: internalSum.withGst },
      { name: 'Customer Portal Channel', docs: portalSum.count, exclGst: portalSum.exclGst, gstAmt: portalSum.gstAmt, withGst: portalSum.withGst },
    ],
  };

  return {
    ...base,
    hasDimFilter,
    summary: {
      totalDocsCount: activeDocs.length,
      totalAllIncludingDeleted: documents.length,
      activeNonSuperseded: nonSupersededSum,
      invoices: taxInvSum,
      pos: posSum,
      invoicesAndPos: revOutSum,
      salesOrders: {
        all: soAllSum,
        open: soOpenSum,
        invoiced: soInvoicedSum,
        invoicedRatePct: soAllDocs.length > 0 ? round2((soInvoicedDocs.length / soAllDocs.length) * 100) : 0,
      },
      quotations: {
        all: qtAllSum,
        open: qtOpenSum,
        converted: qtConvertedSum,
        conversionRatePct: qtAllDocs.length > 0 ? round2((qtConvertedDocs.length / qtAllDocs.length) * 100) : 0,
      },
      sampleOrders: { ...sampleSum, lineItemsCount: sampleLineItems.length },
      returns: {
        count: returns.length,
        qty: retQty,
        restockableQty: base.summary.returns.restockableQty,
        damagedQty: base.summary.returns.damagedQty,
        exclTax: retExcl,
        tax: retTax,
        withTax: retIncl,
      },
      netRevenueAfterReturns: {
        exclGst: netExclAfterReturns,
        gstAmt: netGstAfterReturns,
        withGst: netWithGstAfterReturns,
        grossMarginPct: netExclAfterReturns > 0 ? round2((revOutSum.profitAmount / netExclAfterReturns) * 100) : 0,
        netProfitAfterSampleAndReturns,
      },
      deletedAndCancelled: {
        ...delCancelSum,
        dbDeletedCount: dbDeletedDocs.length,
        cancelledCount: cancelledDocs.length,
        auditFileRecordsCount: deletedAuditRecords.length,
      },
      portalVsInternal: { portal: portalSum, internal: internalSum },
      customers: {
        totalRegistered: base.summary.customers.totalRegistered,
        activeOrdering: customers.length,
        b2bCount: customers.filter((c) => ['B2B', 'DISTRIBUTOR', 'WHOLESALE'].includes(c.customerType)).length,
        totalDue: round2(customers.reduce((s, c) => s + toNum(c.dueAmount), 0)),
      },
    },
    documentStageMatrix,
    documents,
    sampleOrdersDetail,
    sampleLineItems,
    lineItems,
    productSalesRanking,
    customers,
    returns,
    deletedAuditRecords,
    charts,
  };
}
