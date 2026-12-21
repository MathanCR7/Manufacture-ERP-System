export const DATE_PRESET_OPTIONS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last_7d', label: 'Last 7 days' },
  { key: 'last_30d', label: 'Last 30 days' },
  { key: 'this_week', label: 'This week' },
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'this_quarter', label: 'This quarter' },
  { key: 'last_quarter', label: 'Last quarter' },
  { key: 'this_fy', label: 'This FY' },
  { key: 'last_fy', label: 'Last FY' },
  { key: 'all_time', label: 'All time' },
  { key: 'custom', label: 'Custom range' },
];

export const COMPARE_OPTIONS = [
  { key: 'previous', label: 'Previous period' },
  { key: 'last_year', label: 'Same period last year' },
  { key: 'none', label: 'No comparison' },
];

export const GROUP_BY_OPTIONS = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'quarter', label: 'Quarter' },
];

export const DIMENSION_META = [
  { key: 'customer', label: 'Customer' },
  { key: 'product', label: 'Product' },
  { key: 'productCategory', label: 'Product Category' },
  { key: 'supplier', label: 'Supplier' },
  { key: 'rawMaterial', label: 'Raw Material' },
  { key: 'warehouse', label: 'Warehouse / Plant', disabled: true, note: 'Not tracked in schema' },
  { key: 'productionLine', label: 'Production Line' },
  { key: 'batchStatus', label: 'Batch Status' },
  { key: 'orderStatus', label: 'Order Status' },
  { key: 'poStatus', label: 'PO Status' },
  { key: 'grnQcStatus', label: 'GRN QC Status' },
  { key: 'paymentStatus', label: 'Payment Status' },
  { key: 'expenseCategory', label: 'Expense Category' },
  { key: 'department', label: 'Department' },
  { key: 'salesEmployee', label: 'Sales Employee' },
  { key: 'stateCode', label: 'State Code' },
];

export const EXECUTIVE_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'sales', label: 'Sales' },
  { key: 'purchase', label: 'Purchase & GRN' },
  { key: 'inventory', label: 'Inventory' },
  { key: 'production', label: 'Production' },
  { key: 'quality', label: 'Quality & Dispatch' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'finance', label: 'Finance' },
  { key: 'hr', label: 'HR' },
];

export const CHART_COLORS = ['#0A6ED1', '#10b981', '#f59e0b', '#6366f1', '#ec4899', '#14b8a6', '#f97316', '#8b5cf6', '#ef4444', '#64748b'];

export function formatInr(val, { decimals = 2 } = {}) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return 'Not tracked';
  const n = Number(val);
  const sign = n < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatInrShort(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return 'Not tracked';
  const n = Number(val);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}Rs ${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}Rs ${(abs / 1e5).toFixed(2)} L`;
  if (abs >= 1e3) return `${sign}Rs ${(abs / 1e3).toFixed(2)} K`;
  return `${sign}Rs ${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatNumber(val, decimals = 2) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

export function formatDateIst(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
}

export function metricFallbackText(metric) {
  if (!metric) return 'Not tracked';
  if (metric.status === 'missing') return 'Not tracked';
  if (metric.status === 'empty') return 'No data yet';
  return '—';
}

export function formatMetricValue(metric, { currency = false, short = true, suffix = '' } = {}) {
  if (!metric || metric.value === null || metric.value === undefined) return metricFallbackText(metric);
  if (metric.status === 'missing') return 'Not tracked';
  if (metric.status === 'empty' && Number(metric.value) === 0) return 'No data yet';
  if (currency) return short ? formatInrShort(metric.value) : formatInr(metric.value);
  return `${formatNumber(metric.value)}${suffix}`;
}

export function formatGrowth(changePct) {
  if (changePct === null || changePct === undefined || Number.isNaN(Number(changePct))) return '−';
  const n = Number(changePct);
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

// CSV export with formula-injection protection
function escapeCsvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function exportCsv(filename, columns, rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const header = columns.map((c) => escapeCsvCell(c.label || c.key)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(typeof c.format === 'function' ? c.format(row[c.key], row) : row[c.key])).join(',')
  );
  const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
