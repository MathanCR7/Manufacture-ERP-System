import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Info,
  Search,
  Table2,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import { buildCsvString, REPORT_CHART_COLORS } from '@/utils/rawMaterialsReportUtils';

/**
 * Accessible status/health pill always pairing an icon and explicit label text.
 */
export function StatusBadge({ status }) {
  const norm = String(status || '').toUpperCase().replace(/\s+/g, '_');

  const styles = {
    EXPIRED: {
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      Icon: XCircle,
      label: 'EXPIRED',
    },
    EXPIRING_SOON: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      Icon: AlertTriangle,
      label: 'EXPIRING SOON',
    },
    SAFE: {
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      Icon: CheckCircle2,
      label: 'SAFE',
    },
    NO_EXPIRY: {
      cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      Icon: Info,
      label: 'NO EXPIRY',
    },
    PAID: {
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      Icon: CheckCircle2,
      label: 'PAID',
    },
    PARTIALLY_PAID: {
      cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
      Icon: Clock,
      label: 'PARTIALLY PAID',
    },
    UNPAID: {
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      Icon: AlertTriangle,
      label: 'UNPAID',
    },
    OVERPAID: {
      cls: 'bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
      Icon: AlertTriangle,
      label: 'OVERPAID',
    },
    SUBTRACTION: {
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      Icon: ArrowDown,
      label: 'SUBTRACTION',
    },
    ADDITION: {
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      Icon: ArrowUp,
      label: 'ADDITION',
    },
    APPROVED: {
      cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
      Icon: CheckCircle2,
      label: 'APPROVED',
    },
  };

  const cfg = styles[norm] || {
    cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    Icon: Info,
    label: String(status || 'INFO').replace(/_/g, ' '),
  };
  const { Icon } = cfg;

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${cfg.cls}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

/**
 * Clickable KPI summary card with accent stripe, optional icon badge, and scroll target.
 */
export function KpiJumpCard({ title, value, subtitle, onClick, tone = 'neutral', icon: Icon }) {
  const toneStyles = {
    neutral: {
      border: 'border-slate-200/90 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600',
      accent: 'from-slate-400 to-slate-500',
      iconBg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
      val: 'text-slate-900 dark:text-slate-100',
    },
    blue: {
      border: 'border-blue-200/80 dark:border-blue-900/60 hover:border-blue-400 dark:hover:border-blue-500',
      accent: 'from-blue-500 to-sky-400',
      iconBg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/80 dark:text-blue-400',
      val: 'text-blue-700 dark:text-blue-300',
    },
    orange: {
      border: 'border-orange-200/80 dark:border-orange-900/60 hover:border-orange-400 dark:hover:border-orange-500',
      accent: 'from-orange-500 to-amber-400',
      iconBg: 'bg-orange-50 text-orange-600 dark:bg-orange-950/80 dark:text-orange-400',
      val: 'text-orange-700 dark:text-orange-300',
    },
    emerald: {
      border: 'border-emerald-200/80 dark:border-emerald-900/60 hover:border-emerald-400 dark:hover:border-emerald-500',
      accent: 'from-emerald-500 to-teal-400',
      iconBg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/80 dark:text-emerald-400',
      val: 'text-emerald-700 dark:text-emerald-300',
    },
    rose: {
      border: 'border-rose-200/80 dark:border-rose-900/60 hover:border-rose-400 dark:hover:border-rose-500',
      accent: 'from-rose-500 to-pink-500',
      iconBg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/80 dark:text-rose-400',
      val: 'text-rose-700 dark:text-rose-300',
    },
  }[tone] || {
    border: 'border-slate-200/90 dark:border-slate-800',
    accent: 'from-slate-400 to-slate-500',
    iconBg: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    val: 'text-slate-900 dark:text-slate-100',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-3.5 sm:p-4 text-left shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-900/95 ${toneStyles.border}`}
    >
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${toneStyles.accent}`} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 pt-0.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {Icon ? (
            <span className={`inline-flex h-6 w-6 items-center justify-center rounded-lg ${toneStyles.iconBg}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          ) : null}
          <ArrowUpRight
            className="h-3.5 w-3.5 text-slate-400 opacity-0 transition-opacity group-hover:text-blue-600 group-hover:opacity-100 dark:group-hover:text-blue-400"
            aria-hidden="true"
          />
        </div>
      </div>
      <div className={`mt-2 font-extrabold tabular-nums tracking-tight text-xl sm:text-2xl ${toneStyles.val}`}>
        {value}
      </div>
      {subtitle ? (
        <div className="mt-1.5 text-xs leading-snug text-slate-600 dark:text-slate-400">
          {subtitle}
        </div>
      ) : null}
    </button>
  );
}

/**
 * Full-bleed responsive section card with optional collapse toggle and smooth Top link.
 */
export function AuditSectionCard({
  id,
  title,
  subtitle,
  badge,
  icon: Icon,
  collapsible = false,
  isOpen = true,
  onToggle,
  onBackToTop,
  children,
}) {
  return (
    <section
      id={id}
      className="scroll-mt-4 w-full rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-3.5 rounded-t-2xl sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900/80">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {Icon ? (
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            ) : null}
            {collapsible ? (
              <button
                type="button"
                onClick={onToggle}
                aria-expanded={isOpen}
                className="inline-flex items-center gap-2 text-left text-base font-bold tracking-tight text-slate-900 hover:text-blue-600 sm:text-lg dark:text-slate-100 dark:hover:text-blue-400"
              >
                {isOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                )}
                <span>{title}</span>
              </button>
            ) : (
              <h2 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-slate-100">
                {title}
              </h2>
            )}
            {badge ? (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {badge}
              </span>
            ) : null}
          </div>
          {subtitle ? (
            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {subtitle}
            </p>
          ) : null}
        </div>
        {onBackToTop ? (
          <button
            type="button"
            onClick={onBackToTop}
            className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            ↑ Top
          </button>
        ) : null}
      </div>
      {(!collapsible || isOpen) && (
        <div className="p-3.5 sm:p-5">
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * Reusable interactive data table supporting fuzzy search, dropdown filters,
 * hide-zero-stock toggle, multi-column sorting, sticky header/first col, and CSV export/copy.
 */
export function ReportDataTable({
  rows = [],
  columns = [],
  searchFields,
  searchPlaceholder = 'Search code, name, lot, PO...',
  forceSearch = false,
  filters = [],
  hideZeroPredicate = null,
  hideZeroLabel = 'Hide zero stock',
  defaultHideZero = false,
  dimRowPredicate = null,
  initialSortKey = null,
  initialSortDir = 'asc',
  stickyFirstCol = false,
  maxHeightClass = 'max-h-[540px]',
  csvFileName = 'raw-materials-audit.csv',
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
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {showSearch && searchFields ? (
            <div className="relative w-full sm:w-64 lg:w-72">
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
          <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
            {processedRows.length === rows.length
              ? `${rows.length} rows`
              : `${processedRows.length} / ${rows.length} rows`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy CSV</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              title="Download filtered rows as CSV"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Table container */}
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
                    className={`whitespace-nowrap px-3 py-2.5 ${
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
                  className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              processedRows.map((row, rIdx) => {
                const isDim = dimRowPredicate ? dimRowPredicate(row) : false;
                return (
                  <tr
                    key={row.id || row.code || row.referenceNo || row.module || rIdx}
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
                          className={`px-3 py-2 align-top ${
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
 * Reusable analytics chart card with Recharts BarChart + collapsible data table.
 */
export function ChartWithTableCard({
  title,
  subtitle,
  data = [],
  layout = 'horizontal',
  series = [],
  valueFormatter = (v) => String(v),
  xLabel = '',
  yLabel = '',
  tableColumns = [],
  isDark = false,
}) {
  const [showTable, setShowTable] = useState(false);

  const axisTickColor = isDark ? '#cbd5e1' : '#475569';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#cbd5e1';

  const truncateTick = (v) => {
    const s = String(v ?? '');
    return s.length > 22 ? `${s.slice(0, 21)}…` : s;
  };

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-slate-100">
            {title}
          </h3>
          {subtitle ? (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{showTable ? 'Hide data' : 'View data'}</span>
        </button>
      </div>

      <div className="h-[260px] w-full min-w-0 sm:h-[300px]">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No chart data available
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {layout === 'horizontal' ? (
              <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 6, right: 16, left: 4, bottom: 18 }}
              >
                <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: axisTickColor, fontSize: 11 }}
                  tickFormatter={(v) => valueFormatter(v, true)}
                  label={
                    xLabel
                      ? { value: xLabel, position: 'insideBottom', offset: -10, fill: axisTickColor, fontSize: 11 }
                      : undefined
                  }
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={132}
                  tick={{ fill: axisTickColor, fontSize: 11 }}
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
                {series.length > 1 ? <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} /> : null}
                {series.map((s, sIdx) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId={s.stackId}
                    fill={s.color || (sIdx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange)}
                    radius={s.stackId ? [0, 0, 0, 0] : [0, 4, 4, 0]}
                    isAnimationActive={false}
                  >
                    {s.colorByItem
                      ? data.map((entry, idx) => (
                          <Cell key={idx} fill={s.colorByItem(entry, idx)} />
                        ))
                      : null}
                  </Bar>
                ))}
              </BarChart>
            ) : (
              <BarChart
                data={data}
                margin={{ top: 10, right: 16, left: 6, bottom: 28 }}
              >
                <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: axisTickColor, fontSize: 11 }}
                  tickFormatter={truncateTick}
                  interval={0}
                  angle={data.length > 5 ? -18 : 0}
                  textAnchor={data.length > 5 ? 'end' : 'middle'}
                  height={data.length > 5 ? 46 : 30}
                />
                <YAxis
                  tick={{ fill: axisTickColor, fontSize: 11 }}
                  tickFormatter={(v) => valueFormatter(v, true)}
                  label={
                    yLabel
                      ? {
                          value: yLabel,
                          angle: -90,
                          position: 'insideLeft',
                          fill: axisTickColor,
                          fontSize: 11,
                        }
                      : undefined
                  }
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
                {series.length > 1 ? <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '4px' }} /> : null}
                {series.map((s, sIdx) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId={s.stackId}
                    fill={s.color || (sIdx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange)}
                    radius={s.stackId ? [0, 0, 0, 0] : [4, 4, 0, 0]}
                    isAnimationActive={false}
                  >
                    {s.colorByItem
                      ? data.map((entry, idx) => (
                          <Cell key={idx} fill={s.colorByItem(entry, idx)} />
                        ))
                      : null}
                  </Bar>
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>

      {showTable && tableColumns.length > 0 ? (
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <tr>
                {tableColumns.map((c) => (
                  <th key={c.key} className={`px-2.5 py-1.5 ${c.align === 'right' ? 'text-right' : ''}`}>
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
                      className={`px-2.5 py-1.5 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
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
