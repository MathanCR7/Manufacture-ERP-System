export const IST_TZ = 'Asia/Kolkata';

export const FINANCE_EXEC_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'ADMIN'];

export const FINANCE_CHART_COLORS = {
  primary: '#0A6ED1',
  emerald: '#10b981',
  rose: '#ef4444',
  amber: '#f59e0b',
  indigo: '#6366f1',
  violet: '#8b5cf6',
  teal: '#14b8a6',
  sky: '#0ea5e9',
  orange: '#f97316',
  slate: '#64748b',
};

export const FINANCE_PIE_PALETTE = [
  '#0A6ED1',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#6366f1',
  '#8b5cf6',
  '#14b8a6',
  '#0ea5e9',
  '#f97316',
  '#ec4899',
];

export const FINANCE_DATE_PRESETS = [
  { key: 'all', label: 'All Time' },
  { key: 'this_fy', label: 'This FY (Apr–Mar)' },
  { key: 'last_fy', label: 'Last FY' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last_7_days', label: 'Last 7 Days' },
  { key: 'last_30_days', label: 'Last 30 Days' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'this_quarter', label: 'This Quarter' },
  { key: 'last_quarter', label: 'Last Quarter' },
  { key: 'custom', label: 'Custom Range' },
];

export const COMPARE_OPTIONS = [
  { key: 'previous', label: 'vs Previous period' },
  { key: 'last_year', label: 'vs Same period last year' },
  { key: 'none', label: 'vs No comparison' },
];

export const GROUP_BY_OPTIONS = [
  { key: 'day', label: 'By Day' },
  { key: 'week', label: 'By Week' },
  { key: 'month', label: 'By Month' },
  { key: 'quarter', label: 'By Quarter' },
];

export const DIRECTION_OPTIONS = [
  { value: 'PAYABLE', label: 'Payables (OUT)' },
  { value: 'RECEIVABLE', label: 'Receivables (IN)' },
];

export const DOC_TYPE_LABELS = {
  ASSET_PO: 'Asset PO (CapEx)',
  PURCHASE_ORDER: 'Purchase Order (RM)',
  EXPENSE: 'Expense Bill',
  SALES_INVOICE: 'Sales Tax Invoice',
  SALES_ORDER: 'Sales Order (View Drift)',
  UNALLOCATED: 'Unallocated',
};

export const DOC_TYPE_OPTIONS = [
  { value: 'ASSET_PO', label: 'Asset PO (CapEx)' },
  { value: 'PURCHASE_ORDER', label: 'Purchase Order (RM)' },
  { value: 'EXPENSE', label: 'Expense Bill' },
  { value: 'SALES_INVOICE', label: 'Sales Tax Invoice' },
  { value: 'SALES_ORDER', label: 'Sales Order (Live View)' },
];

export const PAYMENT_STATUS_OPTIONS = [
  { value: 'PAID', label: 'PAID' },
  { value: 'PARTIAL', label: 'PARTIAL' },
  { value: 'UNPAID', label: 'UNPAID / PENDING' },
  { value: 'OVERDUE', label: 'OVERDUE' },
];

export const FINANCE_DASHBOARD_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'aging', label: 'AR & AP Ageing' },
  { key: 'cashbank', label: 'Cash & Bank' },
  { key: 'gst', label: 'GST & Tax' },
  { key: 'expenses', label: 'Expenses & CapEx' },
  { key: 'documents', label: 'Documents Ledger' },
  { key: 'payments', label: 'Payments & Advices' },
];

export function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function round2(v) {
  return Math.round(toNum(v) * 100) / 100;
}

/**
 * Exact Indian currency format (Rs 1,23,456 or Rs 1,23,456.78) — NEVER K/L/Cr.
 */
export function fmtInrExact(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const abs = Math.abs(n);
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.004;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(abs);
  return `${n < 0 ? '-' : ''}Rs ${formatted}`;
}

export function fmtInrFull(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const abs = Math.abs(n);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${n < 0 ? '-' : ''}Rs ${formatted}`;
}

export function fmtSignedInrExact(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  if (n > 0) return `+${fmtInrExact(n)}`;
  return fmtInrExact(n);
}

export function fmtQtyExact(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const hasDecimals = Math.abs(n - Math.round(n)) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(n);
}

export function fmtPct(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `${Number(value).toFixed(digits)}%`;
}

export function fmtDateIst(value) {
  if (!value) return '—';
  const s = String(value);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+05:30`) : new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: IST_TZ,
  }).format(d);
}

export function fmtTimeIst(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: IST_TZ,
  }).format(date);
}

export function calcDeltaPct(current, previous) {
  if (previous === null || previous === undefined) return null;
  const prev = Number(previous);
  const cur = Number(current);
  if (!Number.isFinite(prev) || !Number.isFinite(cur) || Math.abs(prev) < 0.0001) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

function getTodayPartsIst() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  return { y, m, d };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toIsoDate(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function addDays(y, m, d, delta) {
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function lastDayOfMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function toExecPreset(preset) {
  switch (preset) {
    case 'all': return 'all_time';
    case 'last_7_days': return 'last_7d';
    case 'last_30_days': return 'last_30d';
    default: return preset || 'all_time';
  }
}

export function resolveFinancePresetParams(preset = 'all', customFrom = '', customTo = '') {
  const { y, m, d } = getTodayPartsIst();
  const todayIso = toIsoDate(y, m, d);
  const fyStartYear = m >= 4 ? y : y - 1;

  switch (preset) {
    case 'today':
      return { from: todayIso, to: todayIso, label: 'Today' };
    case 'yesterday': {
      const yd = addDays(y, m, d, -1);
      return { from: yd, to: yd, label: 'Yesterday' };
    }
    case 'last_7_days':
      return { from: addDays(y, m, d, -6), to: todayIso, label: 'Last 7 Days' };
    case 'last_30_days':
      return { from: addDays(y, m, d, -29), to: todayIso, label: 'Last 30 Days' };
    case 'this_week': {
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const mondayOffset = dow === 0 ? -6 : 1 - dow;
      return { from: addDays(y, m, d, mondayOffset), to: todayIso, label: 'This Week' };
    }
    case 'this_month':
      return { from: toIsoDate(y, m, 1), to: toIsoDate(y, m, lastDayOfMonth(y, m)), label: 'This Month' };
    case 'last_month': {
      const lm = m === 1 ? 12 : m - 1;
      const ly = m === 1 ? y - 1 : y;
      return { from: toIsoDate(ly, lm, 1), to: toIsoDate(ly, lm, lastDayOfMonth(ly, lm)), label: 'Last Month' };
    }
    case 'this_quarter': {
      const qStartM = Math.floor((m - 1) / 3) * 3 + 1;
      const qEndM = qStartM + 2;
      return { from: toIsoDate(y, qStartM, 1), to: toIsoDate(y, qEndM, lastDayOfMonth(y, qEndM)), label: 'This Quarter' };
    }
    case 'last_quarter': {
      const curQStart = Math.floor((m - 1) / 3) * 3 + 1;
      let qStartM = curQStart - 3;
      let qy = y;
      if (qStartM < 1) {
        qStartM += 12;
        qy -= 1;
      }
      const qEndM = qStartM + 2;
      return { from: toIsoDate(qy, qStartM, 1), to: toIsoDate(qy, qEndM, lastDayOfMonth(qy, qEndM)), label: 'Last Quarter' };
    }
    case 'this_fy':
      return {
        from: `${fyStartYear}-04-01`,
        to: `${fyStartYear + 1}-03-31`,
        label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(2)}`,
      };
    case 'last_fy':
      return {
        from: `${fyStartYear - 1}-04-01`,
        to: `${fyStartYear}-03-31`,
        label: `FY ${fyStartYear - 1}-${String(fyStartYear).slice(2)}`,
      };
    case 'custom':
      return {
        from: customFrom || '',
        to: customTo || '',
        label: customFrom || customTo ? `${customFrom || 'Start'} to ${customTo || 'Today'}` : 'Custom Range',
      };
    case 'all':
    default:
      return { from: '', to: '', label: 'All Time' };
  }
}

export function exportFinanceCsv(filename, columns = [], rows = []) {
  const safeName = String(filename || 'finance-dashboard-export').replace(/[^a-zA-Z0-9._-]+/g, '_');
  const finalName = safeName.endsWith('.csv') ? safeName : `${safeName}.csv`;

  const escape = (val) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const header = columns.map((c) => escape(c.label || c.header || c.key)).join(',');
  const lines = rows.map((row) =>
    columns
      .map((c) => {
        const raw = typeof c.csvValue === 'function'
          ? c.csvValue(row)
          : typeof c.accessor === 'function'
            ? c.accessor(row)
            : row[c.key];
        return escape(raw);
      })
      .join(',')
  );

  const csv = [header, ...lines].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = finalName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function computeWorkingCapitalRatios({ kpi = {}, splitDirection = [], execMetrics = null, bankLedgerSummary = {} }) {
  const payableSplit = splitDirection.find((d) => d.direction === 'PAYABLE') || {};
  const receivableSplit = splitDirection.find((d) => d.direction === 'RECEIVABLE') || {};

  const billed = toNum(kpi.totalBilled);
  const paid = toNum(kpi.totalPaid);
  const outstanding = toNum(kpi.totalOutstanding);
  const overdue = toNum(kpi.overdueAmount);
  const liquidCash = toNum(kpi.totalLiquidCash);
  const stmtBalance = toNum(bankLedgerSummary.currentLedgerBalance);

  const payablesNet = execMetrics?.payablesNet?.value !== undefined
    ? toNum(execMetrics.payablesNet.value)
    : toNum(payableSplit.total_outstanding);
  const payablesGross = execMetrics?.payablesGross?.value !== undefined
    ? toNum(execMetrics.payablesGross.value)
    : toNum(payableSplit.total_outstanding);
  const arInvoicesOnly = execMetrics?.receivablesInvoicesOnly?.value !== undefined
    ? toNum(execMetrics.receivablesInvoicesOnly.value)
    : toNum(receivableSplit.total_outstanding);

  const settlementRate = billed > 0 ? round2((paid / billed) * 100) : 0;
  const overdueRatio = outstanding > 0 ? round2((overdue / outstanding) * 100) : 0;
  const cashCoveragePct = payablesGross > 0 ? round2((liquidCash / payablesGross) * 100) : 100;
  const stmtCoveragePct = payablesGross > 0 ? round2((stmtBalance / payablesGross) * 100) : 100;
  const netWorkingCapitalErp = round2(liquidCash + arInvoicesOnly - payablesNet);
  const netWorkingCapitalStmt = round2(stmtBalance + arInvoicesOnly - payablesNet);

  return {
    settlementRate,
    overdueRatio,
    cashCoveragePct,
    stmtCoveragePct,
    netWorkingCapitalErp,
    netWorkingCapitalStmt,
    payablesGross,
    payablesNet,
    arInvoicesOnly,
    arLiveView: toNum(receivableSplit.total_outstanding),
  };
}

export function buildFinanceSparklines({ finDash = null, execFin = null }) {
  const monthlyTrend = Array.isArray(finDash?.monthlyTrend) ? finDash.monthlyTrend : [];
  const bankMonthly = Array.isArray(finDash?.bankMonthlyFlow) ? finDash.bankMonthlyFlow : [];
  const collectionsTrend = Array.isArray(execFin?.collectionsVsPayments) ? execFin.collectionsVsPayments : [];
  const gstRows = Array.isArray(execFin?.gstRegister) ? execFin.gstRegister : [];

  return {
    billed: monthlyTrend.map((r) => ({ period: r.month, value: toNum(r.billed) })),
    paid: monthlyTrend.map((r) => ({ period: r.month, value: toNum(r.paid) })),
    outstanding: monthlyTrend.map((r) => ({ period: r.month, value: toNum(r.outstanding) })),
    bankInflow: bankMonthly.map((r) => ({ period: r.month, value: toNum(r.cash_inflow) })),
    bankOutflow: bankMonthly.map((r) => ({ period: r.month, value: toNum(r.cash_outflow) })),
    paymentsOut: collectionsTrend.map((r) => ({ period: r.period, value: toNum(r.paymentsOut) })),
    collectionsIn: collectionsTrend.map((r) => ({ period: r.period, value: toNum(r.collections) })),
    itc: gstRows.map((r) => ({ period: r.month, value: toNum(r.carryForwardItc) })),
  };
}

export function buildFinanceAlerts({ finDash = null, execFin = null, expensesData = null }) {
  const alerts = [];
  const overduePayables = Array.isArray(execFin?.overduePayables) ? execFin.overduePayables : [];
  const overdueArInv = Array.isArray(execFin?.overdueReceivables) ? execFin.overdueReceivables : [];
  const payableCredits = execFin?.metrics?.payablesCredits;
  const liveViewDrift = toNum(execFin?.liveViewDriftAmount);
  const kpi = finDash?.kpi || {};
  const bankSummary = finDash?.bankLedgerSummary || {};
  const upcomingDues = Array.isArray(finDash?.upcomingDues) ? finDash.upcomingDues : [];
  const cashByAccount = Array.isArray(execFin?.cashByAccount) ? execFin.cashByAccount : [];
  const budgets = Array.isArray(expensesData?.departmentCapexBudgets) ? expensesData.departmentCapexBudgets : [];
  const budgetOverruns = budgets.filter((b) => toNum(b.utilized) > toNum(b.allocated));

  if (overduePayables.length > 0) {
    const sumOver = overduePayables.reduce((s, r) => s + toNum(r.balance), 0);
    alerts.push({
      key: 'overdue_payables',
      severity: 'CRITICAL',
      title: `${overduePayables.length} overdue payable bill(s) totalling ${fmtInrExact(sumOver)}`,
      note: 'Positive balances past due date (excludes overpaid credits)',
      targetTab: 'aging',
    });
  } else if (toNum(kpi.overdueCount) > 0) {
    alerts.push({
      key: 'overdue_docs',
      severity: 'CRITICAL',
      title: `${kpi.overdueCount} overdue finance document(s) totalling ${fmtInrExact(kpi.overdueAmount)}`,
      note: 'Review in AR & AP Ageing tab',
      targetTab: 'aging',
    });
  }

  if (overdueArInv.length > 0) {
    const sumAr = overdueArInv.reduce((s, r) => s + toNum(r.balance), 0);
    alerts.push({
      key: 'overdue_ar_invoices',
      severity: 'CRITICAL',
      title: `${overdueArInv.length} overdue invoice receivable(s): ${fmtInrExact(sumAr)}`,
      note: 'Invoices & POS bills only (excludes Sales Orders & Quotations)',
      targetTab: 'aging',
    });
  }

  if (budgetOverruns.length > 0) {
    alerts.push({
      key: 'capex_overruns',
      severity: 'CRITICAL',
      title: `${budgetOverruns.length} department CapEx budget overrun(s)`,
      note: budgetOverruns.map((b) => b.department).join(', '),
      targetTab: 'expenses',
    });
  }

  if (Math.abs(liveViewDrift) > 1) {
    alerts.push({
      key: 'view_drift',
      severity: 'WARNING',
      title: `Live v_finance_documents AR drift: ${fmtSignedInrExact(liveViewDrift)}`,
      note: 'Database view still includes SALES_ORDER rows; AR KPI uses invoices only',
      targetTab: 'aging',
    });
  }

  if (cashByAccount.length > 0 && cashByAccount.every((a) => a.isStatic)) {
    alerts.push({
      key: 'static_bank_balances',
      severity: 'WARNING',
      title: 'ERP bank_accounts balances are static (= opening balance)',
      note: `Payments do not update bank_accounts; imported bank statement balance is ${fmtInrExact(bankSummary.currentLedgerBalance || 0)}`,
      targetTab: 'cashbank',
    });
  }

  if (toNum(bankSummary.needsGstReviewCount) > 0) {
    alerts.push({
      key: 'bank_gst_review',
      severity: 'WARNING',
      title: `${bankSummary.needsGstReviewCount} bank statement transaction(s) pending GST review`,
      note: `${bankSummary.reviewedCount || 0} reviewed out of ${bankSummary.txnCount || 0} uploaded transactions`,
      targetTab: 'gst',
    });
  }

  if (upcomingDues.length > 0) {
    const sumUp = upcomingDues.reduce((s, r) => s + toNum(r.balance), 0);
    alerts.push({
      key: 'upcoming_dues',
      severity: 'WARNING',
      title: `${upcomingDues.length} payment(s) due within next 30 days: ${fmtInrExact(sumUp)}`,
      note: 'Plan cash flow ahead of due dates',
      targetTab: 'overview',
    });
  }

  const unpaidExpCount = toNum(expensesData?.metrics?.unpaidAmount?.count);
  if (unpaidExpCount > 0) {
    alerts.push({
      key: 'unpaid_expenses',
      severity: 'WARNING',
      title: `${unpaidExpCount} unpaid expense bill(s): ${fmtInrExact(expensesData?.metrics?.unpaidAmount?.value)}`,
      note: 'Check Expenses & CapEx tab for pending settlements',
      targetTab: 'expenses',
    });
  }

  if (toNum(payableCredits?.count) > 0) {
    alerts.push({
      key: 'ap_credits',
      severity: 'INFO',
      title: `${payableCredits.count} overpaid payable credit row(s): ${fmtInrExact(payableCredits.value)}`,
      note: 'Separated from gross payables to keep AP exposure accurate',
      targetTab: 'aging',
    });
  }

  alerts.push({
    key: 'net_profit_gap',
    severity: 'INFO',
    title: 'Net profit (after interest & tax): Not tracked',
    note: 'Operating approximation shows Gross Profit − Expenses only (no CoA / interest / tax tables)',
    targetTab: 'overview',
  });

  const order = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  alerts.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

  const counts = alerts.reduce(
    (acc, a) => {
      if (a.severity === 'CRITICAL') acc.critical += 1;
      else if (a.severity === 'WARNING') acc.warning += 1;
      else acc.info += 1;
      return acc;
    },
    { critical: 0, warning: 0, info: 0 }
  );

  return { alerts, counts };
}
