/**
 * Pure utility functions & constants for TallyPrime-Style GST Rate-Wise Ledger Reporting.
 * Kept framework-agnostic so both React components and Node unit tests can share one source of truth.
 */

export const INDIAN_FY_MONTHS = [
  { value: 'ALL', label: 'All Months' },
  { value: '4', label: 'April (Month 01)', short: 'Apr' },
  { value: '5', label: 'May (Month 02)', short: 'May' },
  { value: '6', label: 'June (Month 03)', short: 'Jun' },
  { value: '7', label: 'July (Month 04)', short: 'Jul' },
  { value: '8', label: 'August (Month 05)', short: 'Aug' },
  { value: '9', label: 'September (Month 06)', short: 'Sep' },
  { value: '10', label: 'October (Month 07)', short: 'Oct' },
  { value: '11', label: 'November (Month 08)', short: 'Nov' },
  { value: '12', label: 'December (Month 09)', short: 'Dec' },
  { value: '1', label: 'January (Month 10)', short: 'Jan' },
  { value: '2', label: 'February (Month 11)', short: 'Feb' },
  { value: '3', label: 'March (Month 12)', short: 'Mar' },
];

export const QUICK_FILTER_OPTIONS = [
  { value: 'ALL_TIME', label: 'All Time' },
  { value: 'THIS_FY', label: 'This FY (Apr–Mar)' },
  { value: 'PREV_FY', label: 'Previous FY' },
  { value: 'TODAY', label: 'Today' },
  { value: 'THIS_MONTH', label: 'This Month' },
  { value: 'PREV_MONTH', label: 'Previous Month' },
  { value: 'THIS_QUARTER', label: 'This Quarter' },
  { value: 'CUSTOM', label: 'Custom Date Range' },
];

export const TAX_COMPONENT_OPTIONS = [
  { value: 'ALL', label: 'All Components (CGST+SGST & IGST)' },
  { value: 'INTRA', label: 'Intra-State (CGST + SGST)' },
  { value: 'INTER', label: 'Inter-State (IGST)' },
];

export const SALES_SCOPE_OPTIONS = [
  {
    value: 'BILLING_ALL',
    label: 'All Billed & Open Sales Orders (ERP Finance Match)',
    shortLabel: 'Invoices + Open SO',
  },
  {
    value: 'INVOICES_ONLY',
    label: 'Tax Invoices & POS Only (Strict GST Return)',
    shortLabel: 'Invoices Only',
  },
];

export const DEFAULT_GST_LEDGER_FILTERS = {
  financialYear: 'ALL',
  month: 'ALL',
  quickFilter: 'ALL_TIME',
  from: '',
  to: '',
  type: 'ALL',
  taxComponent: 'ALL',
  voucherType: 'ALL',
  salesScope: 'BILLING_ALL',
  search: '',
  sortBy: 'date',
  sortDir: 'desc',
  page: 1,
  limit: 25,
};

const RATE_TONE_MAP = {
  GST_0: {
    pill: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    accent: 'text-sky-600 dark:text-sky-400',
    rowHighlight: 'hover:bg-sky-50/50 dark:hover:bg-sky-950/25',
  },
  GST_5: {
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    accent: 'text-emerald-600 dark:text-emerald-400',
    rowHighlight: 'hover:bg-emerald-50/50 dark:hover:bg-emerald-950/25',
  },
  GST_12: {
    pill: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
    accent: 'text-teal-600 dark:text-teal-400',
    rowHighlight: 'hover:bg-teal-50/50 dark:hover:bg-teal-950/25',
  },
  GST_18: {
    pill: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
    accent: 'text-indigo-600 dark:text-indigo-400',
    rowHighlight: 'hover:bg-indigo-50/50 dark:hover:bg-indigo-950/25',
  },
  GST_28: {
    pill: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
    accent: 'text-purple-600 dark:text-purple-400',
    rowHighlight: 'hover:bg-purple-50/50 dark:hover:bg-purple-950/25',
  },
  EXEMPT: {
    pill: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    accent: 'text-amber-600 dark:text-amber-400',
    rowHighlight: 'hover:bg-amber-50/50 dark:hover:bg-amber-950/25',
  },
  NIL_RATED: {
    pill: 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
    accent: 'text-cyan-600 dark:text-cyan-400',
    rowHighlight: 'hover:bg-cyan-50/50 dark:hover:bg-cyan-950/25',
  },
  NON_GST: {
    pill: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
    accent: 'text-orange-600 dark:text-orange-400',
    rowHighlight: 'hover:bg-orange-50/50 dark:hover:bg-orange-950/25',
  },
  UNAVAILABLE: {
    pill: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700',
    accent: 'text-slate-600 dark:text-slate-400',
    rowHighlight: 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40',
  },
};

export function getRateBadgeTone(rateKey) {
  if (RATE_TONE_MAP[rateKey]) return RATE_TONE_MAP[rateKey];
  return {
    pill: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    accent: 'text-blue-600 dark:text-blue-400',
    rowHighlight: 'hover:bg-blue-50/50 dark:hover:bg-blue-950/25',
  };
}

/**
 * Computes Indian Financial Year ('YYYY-YY') for any Date/ISO string.
 */
export function getIndianFyForDate(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '2026-27';
  const yr = d.getFullYear();
  const month = d.getMonth() + 1;
  const startYr = month >= 4 ? yr : yr - 1;
  const endTwo = String((startYr + 1) % 100).padStart(2, '0');
  return `${startYr}-${endTwo}`;
}

/**
 * Formats ISO date 'YYYY-MM-DD' into classic TallyPrime '05-Nov-26' notation.
 */
export function formatTallyDate(dateVal) {
  if (!dateVal) return '-';
  const s = String(dateVal).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return String(dateVal);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const moIdx = Number(m[2]) - 1;
  return `${m[3]}-${months[moIdx] || m[2]}-${m[1].slice(2)}`;
}

/**
 * Formats INR cleanly without requiring JSX dependency.
 */
export function formatInrPlain(value, decimals = 2) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

/**
 * Builds clean query params for API calls & URL synchronization.
 */
export function buildGstLedgerQueryParams(filters = {}, gstRate = null) {
  const params = {};
  if (gstRate) params.gstRate = gstRate;
  if (filters.financialYear && filters.financialYear !== 'ALL') params.financialYear = filters.financialYear;
  if (filters.month && filters.month !== 'ALL') params.month = filters.month;
  if (filters.quickFilter && filters.quickFilter !== 'ALL_TIME') params.quickFilter = filters.quickFilter;
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  if (filters.type && filters.type !== 'ALL') params.type = filters.type;
  if (filters.taxComponent && filters.taxComponent !== 'ALL') params.taxComponent = filters.taxComponent;
  if (filters.voucherType && filters.voucherType !== 'ALL') params.voucherType = filters.voucherType;
  if (filters.salesScope && filters.salesScope !== 'BILLING_ALL') params.salesScope = filters.salesScope;
  if (filters.search && String(filters.search).trim()) params.search = String(filters.search).trim();
  if (filters.sortBy && filters.sortBy !== 'date') params.sortBy = filters.sortBy;
  if (filters.sortDir && filters.sortDir !== 'desc') params.sortDir = filters.sortDir;
  if (filters.page && Number(filters.page) > 1) params.page = String(filters.page);
  if (filters.limit && Number(filters.limit) !== 25) params.limit = String(filters.limit);
  return params;
}

/**
 * Parses URL search parameters back into selected rate + filter state.
 */
export function parseGstLedgerUrlState(searchStr = '') {
  const sp = new URLSearchParams(searchStr);
  const selectedRateKey = sp.get('gstRate') || null;
  const filters = {
    ...DEFAULT_GST_LEDGER_FILTERS,
    financialYear: sp.get('financialYear') || 'ALL',
    month: sp.get('month') || 'ALL',
    quickFilter: sp.get('quickFilter') || (sp.get('from') || sp.get('to') ? 'CUSTOM' : 'ALL_TIME'),
    from: sp.get('from') || '',
    to: sp.get('to') || '',
    type: sp.get('type') || 'ALL',
    taxComponent: sp.get('taxComponent') || 'ALL',
    voucherType: sp.get('voucherType') || 'ALL',
    salesScope: sp.get('salesScope') || 'BILLING_ALL',
    search: sp.get('search') || '',
    sortBy: sp.get('sortBy') || 'date',
    sortDir: sp.get('sortDir') || 'desc',
    page: Math.max(1, Number(sp.get('page') || 1)),
    limit: Math.min(200, Math.max(10, Number(sp.get('limit') || 25))),
  };
  return { selectedRateKey, filters };
}

/**
 * Produces human-readable period badge text matching backend FY & Month filter rules.
 */
export function resolveFilterPeriodLabel(filters = {}) {
  const { financialYear, month, quickFilter, from, to } = filters;
  if (from && to) return `${formatTallyDate(from)} to ${formatTallyDate(to)}`;
  if (from) return `From ${formatTallyDate(from)}`;
  if (to) return `Up to ${formatTallyDate(to)}`;

  const monthObj = INDIAN_FY_MONTHS.find((m) => m.value === String(month));
  const monthLabel = month && month !== 'ALL' ? (monthObj?.short || `Month ${month}`) : '';

  if (financialYear && financialYear !== 'ALL') {
    return monthLabel ? `FY ${financialYear} · ${monthLabel}` : `FY ${financialYear} (Apr–Mar)`;
  }
  if (monthLabel) return `${monthLabel} (All Years)`;

  const qObj = QUICK_FILTER_OPTIONS.find((q) => q.value === quickFilter);
  return qObj ? qObj.label : 'All Time';
}

/**
 * Neutralizes Excel CSV formula injection prefixes.
 */
export function sanitizeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}
