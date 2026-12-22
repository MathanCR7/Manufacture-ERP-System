import { useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  BarChart2,
  BarChart3,
  Check,
  Copy,
  Download,
  PieChart as PieIcon,
  Search,
  Table2,
  TrendingUp,
  X,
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
import Pagination from '@/components/ui/Pagination';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import { buildCsvString, PIE_PALETTE, REPORT_CHART_COLORS } from '@/utils/rawMaterialsReportUtils';
import {
  DEFAULT_REPORT_PAGE_SIZE,
  REPORT_PAGE_SIZE_OPTIONS,
  extractDefaultSearchValues,
  matchesReportFilterRow,
  normalizeReportFilterOption,
  paginateReportRows,
} from '@/utils/reportTablePagination';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Compact hook to tune Recharts axis widths & pie proportions on narrow phones (<640px)
 * without changing tablet/desktop rendering.
 */
function useIsCompactScreen() {
  const [compact, setCompact] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return compact;
}

/**
 * Compact clickable KPI card featuring Without Tax, GST Tax, and With Tax breakdown.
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
  redirectLabel = null,
  extraItems = [],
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
      className={`group relative flex w-full min-w-0 flex-col justify-between overflow-hidden rounded-xl border bg-white p-2.5 sm:p-3 text-left shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:bg-slate-900/95 ${toneCfg.border}`}
    >
      <div className={`absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r ${toneCfg.stripe}`} aria-hidden="true" />
      <div className="flex w-full items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
            {title}
          </div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
            <span className={`text-base font-extrabold tabular-nums tracking-tight sm:text-xl ${toneCfg.primary}`}>
              {primaryValue}
            </span>
            {primaryLabel ? (
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {primaryLabel}
              </span>
            ) : null}
          </div>
          {subText ? (
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={subText}>
              {subText}
            </div>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <div className="flex items-center gap-0.5">
            {Icon ? (
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-lg ${toneCfg.iconBg}`}>
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : null}
            <ArrowUpRight
              className="h-3.5 w-3.5 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600"
              aria-hidden="true"
            />
          </div>
          {redirectLabel ? (
            <span className="hidden sm:inline rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 transition-colors group-hover:bg-blue-50 group-hover:text-blue-700 dark:bg-slate-800 dark:text-slate-400 dark:group-hover:bg-blue-950/60 dark:group-hover:text-blue-300">
              {redirectLabel}
            </span>
          ) : null}
        </div>
      </div>

      {/* Compact Without Tax / Tax (GST) / With Tax Strip */}
      <div className="mt-2 grid w-full grid-cols-3 gap-1 rounded-lg border border-slate-100 bg-slate-50/90 px-1.5 sm:px-2 py-1 dark:border-slate-800 dark:bg-slate-800/60">
        <div className="min-w-0">
          <div className="text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-400 dark:text-slate-500 truncate">
            Without Tax
          </div>
          <div className="truncate text-[10px] sm:text-[10.5px] lg:text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-200" title={fmtInrFn(exclTax)}>
            {fmtInrFn(exclTax)}
          </div>
        </div>
        <div className="min-w-0 border-x border-slate-200/80 px-1 dark:border-slate-700/80">
          <div className="text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-400 dark:text-slate-500 truncate">
            Tax (GST)
          </div>
          <div className="truncate text-[10px] sm:text-[10.5px] lg:text-[11px] font-bold tabular-nums text-amber-700 dark:text-amber-300" title={fmtInrFn(taxAmt)}>
            {fmtInrFn(taxAmt)}
          </div>
        </div>
        <div className="min-w-0 pl-0.5">
          <div className="text-[8.5px] sm:text-[9px] font-semibold uppercase text-slate-400 dark:text-slate-500 truncate">
            With Tax
          </div>
          <div className={`truncate text-[10px] sm:text-[10.5px] lg:text-[11px] font-extrabold tabular-nums ${toneCfg.withTaxCls}`} title={fmtInrFn(withTax)}>
            {fmtInrFn(withTax)}
          </div>
        </div>
      </div>

      {extraItems.length > 0 ? (
        <div
          className={`mt-1.5 grid w-full gap-1 rounded-lg border border-slate-100 bg-slate-50/60 px-1.5 sm:px-2 py-1 dark:border-slate-800 dark:bg-slate-800/40 ${
            extraItems.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {extraItems.map((item, idx) => (
            <div
              key={item.label}
              className={`min-w-0 ${
                idx > 0 ? 'border-l border-slate-200/80 pl-1.5 dark:border-slate-700/80' : ''
              }`}
            >
              <div className="truncate text-[8px] font-semibold uppercase text-slate-400 dark:text-slate-500">
                {item.label}
              </div>
              <div
                className={`truncate text-[10px] font-bold tabular-nums ${
                  item.valueCls || 'text-slate-700 dark:text-slate-200'
                }`}
                title={item.hint || `${item.label}: ${item.value}`}
              >
                {item.value}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </button>
  );
}

/**
 * Compact full-bleed responsive section container with zero wasted margin/padding.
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
      className="scroll-mt-24 sm:scroll-mt-20 lg:scroll-mt-14 w-full min-w-0 overflow-x-clip rounded-xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2 rounded-t-xl sm:px-4 sm:py-2.5 dark:border-slate-800 dark:bg-slate-900/90">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {Icon ? (
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-600 dark:bg-blue-950/70 dark:text-blue-400">
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : null}
            <h2 className="text-xs font-bold tracking-tight text-slate-900 sm:text-sm dark:text-slate-100">
              {title}
            </h2>
            {badge ? (
              <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {badge}
              </span>
            ) : null}
            {subtitle ? (
              <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400">
                · {subtitle}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {headerRight}
          {onBackToTop ? (
            <button
              type="button"
              onClick={onBackToTop}
              className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              ↑ Top
            </button>
          ) : null}
        </div>
      </div>
      <div className="p-2.5 sm:p-3.5">
        {children}
      </div>
    </section>
  );
}

/**
 * Full-width responsive data table without vertical clipping boxes or excess cell spacing.
 * Supports fuzzy search, dropdown filters, hide-zero-stock toggle, sorting, and CSV export.
 */
function TableSearchInput({ value, onChange, placeholder = 'Search table...', className = 'w-full sm:w-60' }) {
  return (
    <div className={`relative ${className}`}>
      <Search
        className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full rounded-lg border border-slate-200 bg-white py-1 pl-7 pr-6 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

function TablePaginationBar({ pagination, pageSize, onPageChange, onPageSizeChange }) {
  if (!pagination?.showPagination) return null;
  return (
    <div className="flex flex-col gap-2 max-w-full overflow-x-clip rounded-xl border border-slate-200/90 bg-slate-50/75 px-2.5 py-1.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/70">
      <div className="flex items-center justify-center sm:justify-start gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
        <span>Rows / page:</span>
        <SearchableSelect
          value={String(pageSize)}
          onChange={(e) => {
            const val = e.target.value;
            onPageSizeChange(val === 'ALL' ? 'ALL' : Number(val));
          }}
          aria-label="Rows per page"
          className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          {REPORT_PAGE_SIZE_OPTIONS.map((opt) => (
            <option key={opt} value={String(opt)}>
              {opt === 'ALL' ? `All (${pagination.totalRecords})` : opt}
            </option>
          ))}
        </SearchableSelect>
      </div>

      <Pagination
        currentPage={pagination.currentPage}
        totalPages={pagination.totalPages}
        totalRecords={pagination.totalRecords}
        pageSize={pagination.effectivePageSize}
        onPageChange={onPageChange}
        className="p-0"
      />
    </div>
  );
}

/**
 * Full-width responsive data table without vertical clipping boxes or excess cell spacing.
 * Supports fuzzy search, dropdown filters, hide-zero-stock toggle, sorting, >15-row pagination, and CSV export.
 */
export function ReportDataTable({
  rows = [],
  columns = [],
  searchFields = null,
  searchPlaceholder = 'Search code, name, category...',
  forceSearch = true,
  filters = [],
  hideZeroPredicate = null,
  hideZeroLabel = 'Hide zero stock',
  defaultHideZero = false,
  dimRowPredicate = null,
  initialSortKey = null,
  initialSortDir = 'asc',
  defaultPageSize = DEFAULT_REPORT_PAGE_SIZE,
  paginationThreshold = DEFAULT_REPORT_PAGE_SIZE,
  stickyFirstCol = false,
  extraCsvColumns = [],
  onRowClick = null,
  csvFileName = 'raw-materials-report.csv',
  emptyMessage = 'No matching records found.',
}) {
  const [search, setSearch] = useState('');
  const [filterVals, setFilterVals] = useState({});
  const [hideZero, setHideZero] = useState(defaultHideZero);
  const [sortKey, setSortKey] = useState(initialSortKey);
  const [sortDir, setSortDir] = useState(initialSortDir);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [copied, setCopied] = useState(false);
  const [mobileView, setMobileView] = useState('cards'); // 'cards' | 'table' on < lg screens

  const showSearch = forceSearch && (rows.length > 0 || search.trim().length > 0);
  const sortableCols = useMemo(() => columns.filter((c) => c.sortable !== false), [columns]);

  const processedRows = useMemo(() => {
    let list = Array.isArray(rows) ? [...rows] : [];

    if (hideZeroPredicate && hideZero) {
      list = list.filter((r) => !hideZeroPredicate(r));
    }

    for (const f of filters) {
      const selected = filterVals[f.key];
      if (selected && selected !== 'ALL') {
        list = list.filter((r) => matchesReportFilterRow(f, r, selected));
      }
    }

    const q = search.trim();
    if (q) {
      list = list.filter((r) => {
        const fields = searchFields ? searchFields(r) : extractDefaultSearchValues(r, columns);
        return fuzzyMatch(fields, q);
      });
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

  const pagination = useMemo(
    () => paginateReportRows(processedRows, { page, pageSize, threshold: paginationThreshold }),
    [processedRows, page, pageSize, paginationThreshold]
  );

  const handleSearchChange = (val) => {
    setSearch(val);
    setPage(1);
  };

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      const col = columns.find((c) => c.key === key);
      setSortKey(key);
      setSortDir(col?.align === 'right' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const buildTableCsv = () => {
    const csvCols = extraCsvColumns.length > 0 ? extraCsvColumns : columns;
    const headers = csvCols.map((c) => c.header);
    const dataRows = processedRows.map((row) =>
      csvCols.map((c) => {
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
    <div className="space-y-2">
      <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {showSearch ? (
            <TableSearchInput
              value={search}
              onChange={handleSearchChange}
              placeholder={searchPlaceholder}
              className="w-full sm:w-60"
            />
          ) : null}

          {filters.map((f) => {
            const opts = Array.isArray(f.options) ? f.options : [];
            return (
              <SearchableSelect
                key={f.key}
                value={filterVals[f.key] || 'ALL'}
                onChange={(e) => {
                  setFilterVals((prev) => ({ ...prev, [f.key]: e.target.value }));
                  setPage(1);
                }}
                aria-label={f.label}
                className="flex-1 sm:flex-none min-w-[120px] max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="ALL">All {f.label} ({opts.length})</option>
                {opts.map((opt) => {
                  const normalized = normalizeReportFilterOption(opt);
                  return (
                    <option key={normalized.value} value={normalized.value}>
                      {normalized.label}
                    </option>
                  );
                })}
              </SearchableSelect>
            );
          })}

          {hideZeroPredicate ? (
            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 select-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
              <input
                type="checkbox"
                checked={hideZero}
                onChange={(e) => {
                  setHideZero(e.target.checked);
                  setPage(1);
                }}
                className="h-3 w-3 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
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
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCopyCsv}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet toolbar: Sort selector + Cards/Table toggle (< lg only) */}
      {rows.length > 0 ? (
        <div className="lg:hidden flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900/60">
          {sortableCols.length > 0 ? (
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <SearchableSelect
                value={sortKey || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setSortKey(null);
                    return;
                  }
                  const col = columns.find((c) => c.key === val);
                  setSortKey(val);
                  setSortDir(col?.align === 'right' ? 'desc' : 'asc');
                  setPage(1);
                }}
                aria-label="Sort table rows"
                className="min-w-0 flex-1 max-w-[210px] rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="">Default order</option>
                {sortableCols.map((c) => (
                  <option key={c.key} value={c.key}>
                    Sort: {c.header}
                  </option>
                ))}
              </SearchableSelect>
              {sortKey ? (
                <button
                  type="button"
                  onClick={() => {
                    setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                    setPage(1);
                  }}
                  aria-label={`Sort direction ${sortDir === 'asc' ? 'Ascending' : 'Descending'}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  {sortDir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                </button>
              ) : null}
            </div>
          ) : (
            <span />
          )}

          <div
            role="group"
            aria-label="Mobile layout view"
            className="inline-flex shrink-0 rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-950"
          >
            <button
              type="button"
              onClick={() => setMobileView('cards')}
              className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                mobileView === 'cards'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Cards
            </button>
            <button
              type="button"
              onClick={() => setMobileView('table')}
              className={`rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                mobileView === 'table'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Table
            </button>
          </div>
        </div>
      ) : null}

      {/* Mobile & Tablet Card Grid (< lg) */}
      <div className={mobileView === 'cards' ? 'lg:hidden' : 'hidden'}>
        {pagination.visibleRows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            {emptyMessage}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {pagination.visibleRows.map((row, rIdx) => {
              const isDim = dimRowPredicate ? dimRowPredicate(row) : false;
              const rankCol = columns.find((c) => c.key === 'rank');
              const badgeCol = columns.find((c) => ['classification', 'status', 'qcStatus'].includes(c.key));
              const primaryIdCol = columns.find((c) =>
                ['code', 'docNo', 'prodNo', 'productBatchNo', 'referenceNo', 'returnNo'].includes(c.key)
              );
              const secondaryIdCol = columns.find(
                (c) => c !== primaryIdCol && ['code', 'docNo', 'prodNo', 'productBatchNo'].includes(c.key)
              );
              const titleCol = columns.find((c) => c.key === 'name') || columns.find((c) => c.key === 'customerName');
              const subtitleCol =
                titleCol && titleCol.key !== 'customerName'
                  ? columns.find((c) => c.key === 'customerName')
                  : null;
              const headerKeys = new Set(
                [
                  rankCol?.key,
                  badgeCol?.key,
                  primaryIdCol?.key,
                  secondaryIdCol?.key,
                  titleCol?.key,
                  subtitleCol?.key,
                ].filter(Boolean)
              );
              const metricCols = columns.filter((c) => !headerKeys.has(c.key));
              const renderCell = (col) => (col.render ? col.render(row) : (row[col.key] ?? '—'));

              return (
                <div
                  key={row.id || row.code || row.referenceNo || row.docNo || `${pagination.currentPage}-${rIdx}`}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  role={onRowClick ? 'button' : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                  className={`rounded-xl border border-slate-200/90 bg-white p-2.5 shadow-2xs transition-colors dark:border-slate-800 dark:bg-slate-900 ${
                    onRowClick ? 'cursor-pointer hover:border-blue-400 active:bg-blue-50/40 dark:hover:border-blue-500' : ''
                  } ${isDim ? 'opacity-60' : ''}`}
                >
                  {/* Card Top Identity Row */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {rankCol ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            #{renderCell(rankCol)}
                          </span>
                        ) : null}
                        {primaryIdCol ? (
                          <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100 break-all">
                            {renderCell(primaryIdCol)}
                          </span>
                        ) : null}
                        {secondaryIdCol ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300 break-all">
                            {renderCell(secondaryIdCol)}
                          </span>
                        ) : null}
                      </div>
                      {titleCol ? (
                        <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 [&>div]:min-w-0 [&>div]:max-w-full [&_.truncate]:whitespace-normal [&_.truncate]:overflow-visible">
                          {renderCell(titleCol)}
                        </div>
                      ) : null}
                      {subtitleCol ? (
                        <div className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                          {renderCell(subtitleCol)}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {badgeCol ? <div className="text-[10px]">{renderCell(badgeCol)}</div> : null}
                      {onRowClick ? <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" /> : null}
                    </div>
                  </div>

                  {/* Card Metrics Grid */}
                  {metricCols.length > 0 ? (
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-slate-100 pt-2 sm:grid-cols-3 dark:border-slate-800/80">
                      {metricCols.map((col) => (
                        <div key={col.key} className="min-w-0">
                          <div className="truncate text-[9px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                            {col.header}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-snug text-slate-800 dark:text-slate-200 break-words [&>div]:min-w-0 [&>div]:max-w-full">
                            {renderCell(col)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Data Table (>= lg), or toggled on mobile/tablet */}
      <div className={`${mobileView === 'table' ? 'block' : 'hidden lg:block'} w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800`}>
        <table className="w-full border-collapse text-left text-[11px] leading-tight">
          <thead className="bg-slate-100/95 text-[10px] font-semibold uppercase tracking-wide text-slate-700 border-b border-slate-200 dark:bg-slate-800/95 dark:text-slate-200 dark:border-slate-700">
            <tr>
              {columns.map((col, idx) => {
                const isFirstSticky = stickyFirstCol && idx === 0;
                const isSorted = sortKey === col.key;
                const sortable = col.sortable !== false;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`whitespace-nowrap px-2 py-2 ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    } ${
                      isFirstSticky
                        ? 'sticky left-0 z-10 bg-slate-100 dark:bg-slate-800'
                        : ''
                    }`}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className={`inline-flex items-center gap-0.5 font-semibold hover:text-blue-600 dark:hover:text-blue-400 ${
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
                          <ArrowUpDown className="h-2.5 w-2.5 opacity-35" aria-hidden="true" />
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
            {pagination.visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pagination.visibleRows.map((row, rIdx) => {
                const isDim = dimRowPredicate ? dimRowPredicate(row) : false;
                return (
                  <tr
                    key={row.id || row.code || row.referenceNo || `${pagination.currentPage}-${rIdx}`}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`transition-colors hover:bg-blue-50/70 dark:hover:bg-slate-800/70 ${
                      onRowClick ? 'cursor-pointer' : ''
                    } ${isDim ? 'opacity-55' : ''}`}
                  >
                    {columns.map((col, idx) => {
                      const isFirstSticky = stickyFirstCol && idx === 0;
                      const content = col.render ? col.render(row) : (row[col.key] ?? '—');
                      return (
                        <td
                          key={col.key}
                          className={`px-2 py-1.5 align-middle ${
                            col.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : ''
                          } ${col.nowrap ? 'whitespace-nowrap' : ''} ${
                            isFirstSticky
                              ? 'sticky left-0 z-10 bg-white font-semibold text-slate-900 shadow-[1px_0_0_0_rgba(148,163,184,0.18)] dark:bg-slate-900 dark:text-slate-100'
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

      <TablePaginationBar
        pagination={pagination}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(nextSize) => {
          setPageSize(nextSize);
          setPage(1);
        }}
      />
    </div>
  );
}

/**
 * Interactive 3-Mode Chart Card (Bar | Area | Pie) with compact footprint and collapsible Data table.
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
  const chartUid = useId().replace(/:/g, '');
  const isCompact = useIsCompactScreen();
  const [localType, setLocalType] = useState(defaultType);
  const [lastSeq, setLastSeq] = useState(globalSwitch?.seq ?? 0);
  const [showTable, setShowTable] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(DEFAULT_REPORT_PAGE_SIZE);

  if (globalSwitch?.type && globalSwitch.seq !== lastSeq) {
    setLastSeq(globalSwitch.seq);
    setLocalType(globalSwitch.type);
  }

  const filteredTableData = useMemo(() => {
    const q = tableSearch.trim();
    if (!q) return data;
    return data.filter((row) => fuzzyMatch(extractDefaultSearchValues(row, tableColumns), q));
  }, [data, tableColumns, tableSearch]);

  const tablePagination = useMemo(
    () => paginateReportRows(filteredTableData, { page: tablePage, pageSize: tablePageSize }),
    [filteredTableData, tablePage, tablePageSize]
  );

  const chartType = localType;
  const activePieKey = pieKey || series[series.length - 1]?.key || 'withTax';

  const axisTickColor = isDark ? '#cbd5e1' : '#475569';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tooltipBg = isDark ? '#0f172a' : '#ffffff';
  const tooltipBorder = isDark ? '#334155' : '#cbd5e1';

  const truncateTick = (v) => {
    const s = String(v ?? '');
    const maxLen = isCompact ? 13 : 20;
    return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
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
            <Legend wrapperStyle={{ fontSize: isCompact ? '10px' : '11px' }} formatter={(val) => truncateTick(val)} />
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy={isCompact ? '40%' : '46%'}
              innerRadius={isCompact ? '38%' : '44%'}
              outerRadius={isCompact ? '64%' : '74%'}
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
          <AreaChart data={data} margin={{ top: 6, right: 12, left: 2, bottom: 22 }}>
            <defs>
              {series.map((s, idx) => {
                const c = s.color || (idx === 0 ? REPORT_CHART_COLORS.blue : REPORT_CHART_COLORS.orange);
                return (
                  <linearGradient key={s.key} id={`grad-${chartUid}-${s.key}-${idx}`} x1="0" y1="0" x2="0" y2="1">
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
              angle={data.length > 4 ? -16 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 38 : 24}
            />
            <YAxis width={isCompact ? 46 : 60} tick={{ fill: axisTickColor, fontSize: 10 }} tickFormatter={(v) => valueFormatter(v, true)} />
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
                  fill={`url(#grad-${chartUid}-${s.key}-${idx})`}
                  isAnimationActive={false}
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    return (
      <ResponsiveContainer width="100%" height="100%">
        {layout === 'horizontal' ? (
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 2, bottom: 6 }}>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={(v) => valueFormatter(v, true)}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={isCompact ? 82 : 112}
              tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }}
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
          <BarChart data={data} margin={{ top: 6, right: 12, left: 2, bottom: 22 }}>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={truncateTick}
              interval={0}
              angle={data.length > 4 ? -15 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 38 : 24}
            />
            <YAxis width={isCompact ? 46 : 60} tick={{ fill: axisTickColor, fontSize: 10 }} tickFormatter={(v) => valueFormatter(v, true)} />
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
    <div className={`flex min-w-0 flex-col rounded-xl border border-slate-200/90 bg-white p-2.5 sm:p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900 ${className}`}>
      <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-bold tracking-tight text-slate-900 sm:text-sm dark:text-slate-100">
            {title}
          </h3>
          {subtitle ? (
            <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1 shrink-0">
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
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-all ${
                    active
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  <BtnIcon className="h-3 w-3" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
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

      <div className={`${chartType === 'pie' ? 'h-[260px] sm:h-[235px]' : 'h-[215px] sm:h-[235px]'} w-full min-w-0`}>
        {renderChart()}
      </div>

      {showTable && tableColumns.length > 0 ? (
        <div className="mt-2 space-y-2">
          {data.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <TableSearchInput
                value={tableSearch}
                onChange={(v) => {
                  setTableSearch(v);
                  setTablePage(1);
                }}
                placeholder="Search chart data..."
                className="w-full sm:w-52"
              />
              <span className="text-[10px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                {filteredTableData.length === data.length
                  ? `${data.length} rows`
                  : `${filteredTableData.length} / ${data.length} rows`}
              </span>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  {tableColumns.map((c) => (
                    <th key={c.key} className={`px-2 py-1 ${c.align === 'right' ? 'text-right' : ''}`}>
                      {c.header ?? c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tablePagination.visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={tableColumns.length} className="px-2 py-3 text-center text-[11px] text-slate-400">
                      No matching records found.
                    </td>
                  </tr>
                ) : (
                  tablePagination.visibleRows.map((row, idx) => (
                    <tr key={row.name || idx} className="dark:text-slate-300">
                      {tableColumns.map((c) => (
                        <td
                          key={c.key}
                          className={`px-2 py-1 ${c.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : ''}`}
                        >
                          {c.render
                            ? c.render(row)
                            : typeof c.format === 'function'
                              ? c.format(row[c.key], row)
                              : (row[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <TablePaginationBar
            pagination={tablePagination}
            pageSize={tablePageSize}
            onPageChange={setTablePage}
            onPageSizeChange={(nextSize) => {
              setTablePageSize(nextSize);
              setTablePage(1);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Shared compact segmented On / Off pill control for Chart or Table visibility.
 */
export function OnOffSegmentedToggle({
  label,
  icon: Icon,
  isOn,
  onTurnOn,
  onTurnOff,
  compact = false,
}) {
  return (
    <div
      className={`inline-flex shrink-0 items-center rounded-lg border transition-colors ${
        isOn
          ? 'border-emerald-300/90 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/35'
          : 'border-slate-200 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-800/70'
      } ${compact ? 'p-0.5 text-[10.5px]' : 'p-0.5 text-[11px]'}`}
      role="group"
      aria-label={`${label} On Off Toggle`}
    >
      <span
        className={`inline-flex items-center gap-1 font-bold ${
          compact ? 'px-1.5' : 'px-2'
        } ${isOn ? 'text-emerald-800 dark:text-emerald-200' : 'text-slate-600 dark:text-slate-300'}`}
      >
        {Icon ? <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" /> : null}
        <span>{label}</span>
      </span>
      <button
        type="button"
        aria-pressed={isOn}
        onClick={onTurnOn}
        className={`rounded-md font-bold transition-all ${compact ? 'px-2 py-0.5' : 'px-2 py-0.5'} ${
          isOn
            ? 'bg-emerald-600 text-white shadow-2xs'
            : 'text-slate-600 hover:bg-emerald-100 hover:text-emerald-800 dark:text-slate-300 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-200'
        }`}
      >
        On
      </button>
      <button
        type="button"
        aria-pressed={!isOn}
        onClick={onTurnOff}
        className={`rounded-md font-bold transition-all ${compact ? 'px-2 py-0.5' : 'px-2 py-0.5'} ${
          !isOn
            ? 'bg-slate-700 text-white shadow-2xs dark:bg-slate-600'
            : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
        }`}
      >
        Off
      </button>
    </div>
  );
}

/**
 * Unified single-instance Chart On/Off and Table On/Off bar for ERP report headers & sticky navs.
 */
export function ReportChartTableToggleBar({
  showCharts,
  onTurnChartsOn,
  onTurnChartsOff,
  showTables,
  onTurnTablesOn,
  onTurnTablesOff,
  compact = false,
  className = '',
}) {
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <OnOffSegmentedToggle
        label="Chart"
        icon={BarChart3}
        isOn={Boolean(showCharts)}
        onTurnOn={onTurnChartsOn}
        onTurnOff={onTurnChartsOff}
        compact={compact}
      />
      <OnOffSegmentedToggle
        label="Table"
        icon={Table2}
        isOn={Boolean(showTables)}
        onTurnOn={onTurnTablesOn}
        onTurnOff={onTurnTablesOff}
        compact={compact}
      />
    </div>
  );
}
