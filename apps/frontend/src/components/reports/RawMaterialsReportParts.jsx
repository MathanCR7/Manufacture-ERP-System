import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  BarChart2,
  Check,
  Copy,
  Download,
  PieChart as PieIcon,
  Search,
  Table2,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import { buildCsvString, PIE_PALETTE, REPORT_CHART_COLORS } from '@/utils/rawMaterialsReportUtils';

/**
 * Compact clickable KPI card featuring Without Tax, GST Tax, and With Tax amount breakdown.
 */
export function TaxBreakdownKpiCard({
  title,
  primaryValue,
  primaryLabel,
  subText,
  exclTax,
  taxAmt,
  withTax,
  fmtInrFn,
  tone = 'blue',
  icon: Icon,
  onClick,
}) {
  const toneCfg = {
    blue: {
      border: 'border-blue-200/80 dark:border-blue-900/60 hover:border-blue-400 dark:hover:border-blue-500',
      stripe: 'from-blue-600 to-sky-400',
      iconBg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/80 dark:text-blue-400',
      primary: 'text-blue-700 dark:text-blue-300',
      withTaxCls: 'text-blue-700 dark:text-blue-300',
    },
    orange: {
      border: 'border-orange-200/80 dark:border-orange-900/60 hover:border-orange-400 dark:hover:border-orange-500',
      stripe: 'from-orange-500 to-amber-400',
      iconBg: 'bg-orange-50 text-orange-600 dark:bg-orange-950/80 dark:text-orange-400',
      primary: 'text-orange-700 dark:text-orange-300',
      withTaxCls: 'text-orange-700 dark:text-orange-300',
    },
    emerald: {
      border: 'border-emerald-200/80 dark:border-emerald-900/60 hover:border-emerald-400 dark:hover:border-emerald-500',
      stripe: 'from-emerald-600 to-teal-400',
      iconBg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/80 dark:text-emerald-400',
      primary: 'text-emerald-700 dark:text-emerald-300',
      withTaxCls: 'text-emerald-700 dark:text-emerald-300',
    },
    indigo: {
      border: 'border-indigo-200/80 dark:border-indigo-900/60 hover:border-indigo-400 dark:hover:border-indigo-500',
      stripe: 'from-indigo-600 to-violet-400',
      iconBg: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/80 dark:text-indigo-400',
      primary: 'text-indigo-700 dark:text-indigo-300',
      withTaxCls: 'text-indigo-700 dark:text-indigo-300',
    },
    rose: {
      border: 'border-rose-200/80 dark:border-rose-900/60 hover:border-rose-400 dark:hover:border-rose-500',
      stripe: 'from-rose-600 to-pink-500',
      iconBg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/80 dark:text-rose-400',
      primary: 'text-rose-700 dark:text-rose-300',
      withTaxCls: 'text-rose-700 dark:text-rose-300',
    },
  }[tone] || {
    border: 'border-slate-200 dark:border-slate-800',
    stripe: 'from-slate-500 to-slate-400',
    iconBg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    primary: 'text-slate-900 dark:text-slate-100',
    withTaxCls: 'text-slate-900 dark:text-slate-100',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-3.5 text-left shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-900/95 ${toneCfg.border}`}
    >
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${toneCfg.stripe}`} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 pt-0.5">
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {title}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className={`text-xl font-extrabold tabular-nums tracking-tight sm:text-2xl ${toneCfg.primary}`}>
              {primaryValue}
            </span>
            {primaryLabel ? (
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {primaryLabel}
              </span>
            ) : null}
          </div>
          {subText ? (
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {subText}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {Icon ? (
            <span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${toneCfg.iconBg}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          ) : null}
          <ArrowUpRight
            className="h-3.5 w-3.5 text-slate-400 opacity-0 transition-opacity group-hover:text-blue-600 group-hover:opacity-100"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Mandatory Excl Tax / GST Tax / With Tax Strip */}
      <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-lg border border-slate-100 bg-slate-50/90 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-800/60">
        <div className="min-w-0">
          <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Without Tax
          </div>
          <div className="truncate text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200">
            {fmtInrFn(exclTax)}
          </div>
        </div>
        <div className="min-w-0 border-x border-slate-200/80 px-1.5 dark:border-slate-700/80">
          <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Tax (GST)
          </div>
          <div className="truncate text-[11px] font-bold tabular-nums text-amber-700 dark:text-amber-300">
            {fmtInrFn(taxAmt)}
          </div>
        </div>
        <div className="min-w-0 pl-0.5">
          <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            With Tax
          </div>
          <div className={`truncate text-[11px] font-extrabold tabular-nums ${toneCfg.withTaxCls}`}>
            {fmtInrFn(withTax)}
          </div>
        </div>
      </div>
    </button>
  );
}

/**
 * Compact full-bleed responsive section container.
 */
export function AuditSectionCard({
  id,
  title,
  subtitle,
  badge,
  icon: Icon,
  headerRight = null,
  onBackToTop,
  children,
}) {
  return (
    <section
      id={id}
      className="scroll-mt-16 w-full rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2.5 rounded-t-2xl sm:px-5 sm:py-3 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {Icon ? (
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : null}
            <h2 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-slate-100">
              {title}
            </h2>
            {badge ? (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {badge}
              </span>
            ) : null}
          </div>
          {subtitle ? (
            <p className="mt-0.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {headerRight}
          {onBackToTop ? (
            <button
              type="button"
              onClick={onBackToTop}
              className="shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              ↑ Top
            </button>
          ) : null}
        </div>
      </div>
      <div className="p-3 sm:p-4">
        {children}
      </div>
    </section>
  );
}

/**
 * Reusable interactive data table with fuzzy search, dropdown filters,
 * hide-zero-stock toggle, multi-column sorting, sticky header/first column, and CSV export.
 */
export function ReportDataTable({
  rows = [],
  columns = [],
  searchFields,
  searchPlaceholder = 'Search code, name, category...',
  forceSearch = false,
  filters = [],
  hideZeroPredicate = null,
  hideZeroLabel = 'Hide zero stock',
  defaultHideZero = false,
  dimRowPredicate = null,
  initialSortKey = null,
  initialSortDir = 'asc',
  stickyFirstCol = false,
  maxHeightClass = 'max-h-[480px]',
  csvFileName = 'raw-materials-report.csv',
  emptyMessage = 'No matching records found.',
}) {
  const [search, setSearch] = useState('');
  const [filterVals, setFilterVals] = useState({});
  const [hideZero, setHideZero] = useState(defaultHideZero);
  const [sortKey, setSortKey] = useState(initialSortKey);
  const [sortDir, setSortDir] = useState(initialSortDir);
  const [copied, setCopied] = useState(false);

  const showSearch = forceSearch || rows.length > 8;

  const processedRows = useMemo(() => {
    let list = Array.isArray(rows) ? [...rows] : [];

    if (hideZeroPredicate && hideZero) {
      list = list.filter((r) => !hideZeroPredicate(r));
    }

    for (const f of filters) {
      const selected = filterVals[f.key];
      if (selected && selected !== 'ALL') {
        list = list.filter((r) => String(f.getValue(r)) === String(selected));
      }
    }

    const q = search.trim();
    if (q && searchFields) {
      list = list.filter((r) => fuzzyMatch(searchFields(r), q));
    }

    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        const dir = sortDir === 'desc' ? -1 : 1;
        list.sort((a, b) => {
          const va = col.sortValue ? col.sortValue(a) : a[col.key];
          const vb = col.sortValue ? col.sortValue(b) : b[col.key];
          const na = typeof va === 'number' ? va : Number.NaN;
          const nb = typeof vb === 'number' ? vb : Number.NaN;
          if (!Number.isNaN(na) && !Number.isNaN(nb)) {
            return (na - nb) * dir;
          }
          return String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true }) * dir;
        });
      }
    }

    return list;
  }, [rows, hideZero, hideZeroPredicate, filters, filterVals, search, searchFields, sortKey, sortDir, columns]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      const col = columns.find((c) => c.key === key);
      setSortKey(key);
      setSortDir(col?.align === 'right' ? 'desc' : 'asc');
    }
  };

  const buildTableCsv = () => {
    const headers = columns.map((c) => c.header);
    const dataRows = processedRows.map((row) =>
      columns.map((c) => {
        if (c.csvValue) return c.csvValue(row);
        if (c.sortValue) return c.sortValue(row);
        return row[c.key] ?? '';
      })
    );
    return buildCsvString(headers, dataRows);
  };

  const handleDownloadCsv = () => {
    const csv = buildTableCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = csvFileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyCsv = async () => {
    try {
      const csv = buildTableCsv();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(csv);
      } else {
        const el = document.createElement('textarea');
        el.value = csv;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      handleDownloadCsv();
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {showSearch && searchFields ? (
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          ) : null}

          {filters.map((f) => {
            const opts = Array.isArray(f.options) ? f.options : [];
            return (
              <select
                key={f.key}
                value={filterVals[f.key] || 'ALL'}
                onChange={(e) => setFilterVals((prev) => ({ ...prev, [f.key]: e.target.value }))}
                aria-label={f.label}
                className="max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="ALL">All {f.label} ({opts.length})</option>
                {opts.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            );
          })}

          {hideZeroPredicate ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 select-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
              <input
                type="checkbox"
                checked={hideZero}
                onChange={(e) => setHideZero(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>{hideZeroLabel}</span>
            </label>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
            {processedRows.length === rows.length
              ? `${rows.length} rows`
              : `${processedRows.length} / ${rows.length} rows`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copy CSV</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              title="Download filtered rows as CSV"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      </div>

      <div className={`relative w-full overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 ${maxHeightClass}`}>
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-20 bg-slate-100/95 text-[11px] font-semibold uppercase tracking-wide text-slate-700 shadow-[0_1px_0_0_rgba(148,163,184,0.35)] dark:bg-slate-800/95 dark:text-slate-200">
            <tr>
              {columns.map((col, idx) => {
                const isFirstSticky = stickyFirstCol && idx === 0;
                const isSorted = sortKey === col.key;
                const sortable = col.sortable !== false;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`whitespace-nowrap px-2.5 py-2 ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    } ${
                      isFirstSticky
                        ? 'sticky left-0 z-30 bg-slate-100 dark:bg-slate-800'
                        : ''
                    }`}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className={`inline-flex items-center gap-1 font-semibold hover:text-blue-600 dark:hover:text-blue-400 ${
                          col.align === 'right' ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3 w-3 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-35" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span>{col.header}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/80 dark:bg-slate-900">
            {processedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              processedRows.map((row, rIdx) => {
                const isDim = dimRowPredicate ? dimRowPredicate(row) : false;
                return (
                  <tr
                    key={row.id || row.code || row.referenceNo || rIdx}
                    className={`transition-colors hover:bg-blue-50/60 dark:hover:bg-slate-800/60 ${
                      isDim ? 'opacity-55' : ''
                    }`}
                  >
                    {columns.map((col, idx) => {
                      const isFirstSticky = stickyFirstCol && idx === 0;
                      const content = col.render ? col.render(row) : (row[col.key] ?? '—');
                      return (
                        <td
                          key={col.key}
                          className={`px-2.5 py-1.5 align-top ${
                            col.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : ''
                          } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                            isFirstSticky
                              ? 'sticky left-0 z-10 bg-white font-semibold text-slate-900 shadow-[1px_0_0_0_rgba(148,163,184,0.2)] dark:bg-slate-900 dark:text-slate-100'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {content}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Interactive 3-Mode Chart Card supporting Bar, Area/Line, and Pie/Donut views with toggle buttons
 * plus a collapsible exact-values table showing Without Tax / GST Tax / With Tax breakdowns.
 */
export function ChartWithTableCard({
  title,
  subtitle,
  data = [],
  layout = 'horizontal',
  series = [],
  pieKey = null,
  defaultType = 'bar',
  globalSwitch = null,
  valueFormatter = (v) => String(v),
  tableColumns = [],
  isDark = false,
  className = '',
}) {
  const [localType, setLocalType] = useState(defaultType);
  const [lastSeq, setLastSeq] = useState(globalSwitch?.seq ?? 0);
  const [showTable, setShowTable] = useState(false);

  if (globalSwitch?.type && globalSwitch.seq !== lastSeq) {
    setLastSeq(globalSwitch.seq);
    setLocalType(globalSwitch.type);
  }

  const chartType = localType;
  const activePieKey = pieKey || series[series.length - 1]?.key || 'withTax';

  const axisTickColor = isDark ? '#cbd5e1' : '#475569';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#cbd5e1';

  const truncateTick = (v) => {
    const s = String(v ?? '');
    return s.length > 20 ? `${s.slice(0, 19)}…` : s;
  };

  const pieData = useMemo(() => {
    const positive = data
      .map((d) => ({ name: d.name, value: Number(d[activePieKey] || 0) }))
      .filter((d) => d.value > 0);
    if (positive.length <= 8) return positive;
    const top = positive.slice(0, 7);
    const otherSum = positive.slice(7).reduce((s, x) => s + x.value, 0);
    return [...top, { name: 'Others', value: Math.round(otherSum * 100) / 100 }];
  }, [data, activePieKey]);

  const typeButtons = [
    { key: 'bar', label: 'Bar', Icon: BarChart2 },
    { key: 'area', label: 'Area', Icon: TrendingUp },
    { key: 'pie', label: 'Pie', Icon: PieIcon },
  ];

  const renderChart = () => {
    if (data.length === 0) {
      return (
        <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          No chart data available
        </div>
      );
    }

    if (chartType === 'pie') {
      if (pieData.length === 0) {
        return (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No positive values to plot in Pie view
          </div>
        );
      }
      const total = pieData.reduce((s, d) => s + d.value, 0);
      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              contentStyle={{
                backgroundColor: tooltipBg,
                borderColor: tooltipBorder,
                borderRadius: '0.75rem',
                fontSize: '12px',
                color: isDark ? '#f8fafc' : '#0f172a',
              }}
              formatter={(value, name) => {
                const pct = total > 0 ? ((Number(value) / total) * 100).toFixed(1) : '0.0';
                return [`${valueFormatter(value, false)} (${pct}%)`, name];
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: '11px' }}
              formatter={(val) => truncateTick(val)}
            />
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="46%"
              innerRadius="46%"
              outerRadius="76%"
              paddingAngle={2}
              isAnimationActive={false}
            >
              {pieData.map((_, idx) => (
                <Cell key={idx} fill={PIE_PALETTE[idx % PIE_PALETTE.length]} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'area') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 14, left: 4, bottom: 26 }}>
            <defs>
              {series.map((s, idx) => {
                const c = s.color || (idx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange);
                return (
                  <linearGradient key={s.key} id={`grad-${s.key}-${idx}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={c} stopOpacity={0.32} />
                    <stop offset="95%" stopColor={c} stopOpacity={0.03} />
                  </linearGradient>
                );
              })}
            </defs>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={truncateTick}
              interval={0}
              angle={data.length > 4 ? -18 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 44 : 26}
            />
            <YAxis tick={{ fill: axisTickColor, fontSize: 10 }} tickFormatter={(v) => valueFormatter(v, true)} />
            <Tooltip
              contentStyle={{
                backgroundColor: tooltipBg,
                borderColor: tooltipBorder,
                borderRadius: '0.75rem',
                fontSize: '12px',
                color: isDark ? '#f8fafc' : '#0f172a',
              }}
              formatter={(value, name) => [valueFormatter(value, false), name]}
            />
            {series.length > 1 ? <Legend wrapperStyle={{ fontSize: '11px' }} /> : null}
            {series.map((s, idx) => {
              const c = s.color || (idx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange);
              return (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={c}
                  strokeWidth={2}
                  fill={`url(#grad-${s.key}-${idx})`}
                  isAnimationActive={false}
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    // Default Bar view (horizontal or vertical)
    return (
      <ResponsiveContainer width="100%" height="100%">
        {layout === 'horizontal' ? (
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 14, left: 2, bottom: 8 }}>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={(v) => valueFormatter(v, true)}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={118}
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={truncateTick}
            />
            <Tooltip
              cursor={{ fill: isDark ? 'rgba(51,65,85,0.35)' : 'rgba(226,232,240,0.45)' }}
              contentStyle={{
                backgroundColor: tooltipBg,
                borderColor: tooltipBorder,
                borderRadius: '0.75rem',
                fontSize: '12px',
                color: isDark ? '#f8fafc' : '#0f172a',
              }}
              formatter={(value, name) => [valueFormatter(value, false), name]}
            />
            {series.length > 1 ? <Legend wrapperStyle={{ fontSize: '11px' }} /> : null}
            {series.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId={s.stackId}
                fill={s.color || (idx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange)}
                radius={s.stackId ? [0, 0, 0, 0] : [0, 4, 4, 0]}
                isAnimationActive={false}
              >
                {s.colorByItem
                  ? data.map((entry, eIdx) => (
                      <Cell key={eIdx} fill={s.colorByItem(entry, eIdx)} />
                    ))
                  : null}
              </Bar>
            ))}
          </BarChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 14, left: 4, bottom: 26 }}>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={truncateTick}
              interval={0}
              angle={data.length > 4 ? -16 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 42 : 26}
            />
            <YAxis tick={{ fill: axisTickColor, fontSize: 10 }} tickFormatter={(v) => valueFormatter(v, true)} />
            <Tooltip
              cursor={{ fill: isDark ? 'rgba(51,65,85,0.35)' : 'rgba(226,232,240,0.45)' }}
              contentStyle={{
                backgroundColor: tooltipBg,
                borderColor: tooltipBorder,
                borderRadius: '0.75rem',
                fontSize: '12px',
                color: isDark ? '#f8fafc' : '#0f172a',
              }}
              formatter={(value, name) => [valueFormatter(value, false), name]}
            />
            {series.length > 1 ? <Legend wrapperStyle={{ fontSize: '11px' }} /> : null}
            {series.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                stackId={s.stackId}
                fill={s.color || (idx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange)}
                radius={s.stackId ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                isAnimationActive={false}
              >
                {s.colorByItem
                  ? data.map((entry, eIdx) => (
                      <Cell key={eIdx} fill={s.colorByItem(entry, eIdx)} />
                    ))
                  : null}
              </Bar>
            ))}
          </BarChart>
        )}
      </ResponsiveContainer>
    );
  };

  return (
    <div className={`flex flex-col rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-4 ${className}`}>
      <div className="mb-2.5 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-bold tracking-tight text-slate-900 sm:text-sm dark:text-slate-100">
            {title}
          </h3>
          {subtitle ? (
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {/* 3-Type Toggle (Bar | Area | Pie) */}
          <div
            role="group"
            aria-label={`Chart type for ${title}`}
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800"
          >
            {typeButtons.map(({ key, label, Icon: BtnIcon }) => {
              const active = chartType === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLocalType(key)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <BtnIcon className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden xs:inline sm:inline">{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
              showTable
                ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Table2 className="h-3 w-3" aria-hidden="true" />
            <span>{showTable ? 'Hide' : 'Data'}</span>
          </button>
        </div>
      </div>

      <div className="h-[240px] w-full min-w-0 sm:h-[265px]">
        {renderChart()}
      </div>

      {showTable && tableColumns.length > 0 ? (
        <div className="mt-2.5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <tr>
                {tableColumns.map((c) => (
                  <th key={c.key} className={`px-2 py-1.5 ${c.align === 'right' ? 'text-right' : ''}`}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.map((row, idx) => (
                <tr key={row.name || idx} className="dark:text-slate-300">
                  {tableColumns.map((c) => (
                    <td
                      key={c.key}
                      className={`px-2 py-1.5 ${c.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : ''}`}
                    >
                      {c.render ? c.render(row) : (row[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
