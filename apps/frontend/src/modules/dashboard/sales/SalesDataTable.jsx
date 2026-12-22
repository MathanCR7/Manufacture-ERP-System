import { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUp, ArrowUpDown, Download, Search, X,
} from 'lucide-react';
import Pagination from '@/components/ui/Pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { exportSalesCsv } from './salesFormatters';
import SearchableSelect from '@/components/ui/SearchableSelect';

const PAGE_SIZES = [15, 25, 50, 100, 'ALL'];

export default function SalesDataTable({
  rows = [],
  columns = [],
  extraCsvColumns = [],
  searchFields = null,
  searchPlaceholder = 'Search records...',
  filters = [],
  dimRowPredicate = null,
  initialSortKey = null,
  initialSortDir = 'desc',
  stickyFirstCol = false,
  onRowClick = null,
  csvFileName = 'sales-dashboard-export.csv',
  loading = false,
  emptyMessage = 'No data yet',
}) {
  const [search, setSearch] = useState('');
  const [filterVals, setFilterVals] = useState({});
  const [sortKey, setSortKey] = useState(initialSortKey);
  const [sortDir, setSortDir] = useState(initialSortDir);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const filtered = useMemo(() => {
    let list = Array.isArray(rows) ? [...rows] : [];

    for (const f of filters) {
      const val = filterVals[f.key];
      if (val && val !== 'ALL') {
        list = list.filter((r) => String(f.getValue(r) ?? '') === String(val));
      }
    }

    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        const vals = searchFields
          ? searchFields(r)
          : columns.map((c) => r[c.key]);
        return vals.some((v) => String(v ?? '').toLowerCase().includes(q));
      });
    }

    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        const dir = sortDir === 'asc' ? 1 : -1;
        list.sort((a, b) => {
          const va = col.sortValue ? col.sortValue(a) : a[col.key];
          const vb = col.sortValue ? col.sortValue(b) : b[col.key];
          const na = typeof va === 'number' ? va : Number.NaN;
          const nb = typeof vb === 'number' ? vb : Number.NaN;
          if (!Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * dir;
          return String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true }) * dir;
        });
      }
    }

    return list;
  }, [rows, filters, filterVals, search, searchFields, columns, sortKey, sortDir]);

  const effectivePageSize = pageSize === 'ALL' ? Math.max(1, filtered.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const safePage = Math.min(page, totalPages);
  const visible = useMemo(() => {
    if (pageSize === 'ALL') return filtered;
    const start = (safePage - 1) * effectivePageSize;
    return filtered.slice(start, start + effectivePageSize);
  }, [filtered, pageSize, safePage, effectivePageSize]);

  const handleSort = (col) => {
    if (col.sortable === false) return;
    if (sortKey === col.key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(col.key);
      setSortDir(col.align === 'right' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  if (loading) {
    return (
      <div className="space-y-2 py-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-7 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#0A6ED1] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => { setSearch(''); setPage(1); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {filters.map((f) => (
            <SearchableSelect
              key={f.key}
              value={filterVals[f.key] || 'ALL'}
              onChange={(e) => { setFilterVals((p) => ({ ...p, [f.key]: e.target.value })); setPage(1); }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="ALL">{f.label}</option>
              {f.options.map((opt) => {
                const v = typeof opt === 'string' ? opt : opt.value;
                const l = typeof opt === 'string' ? opt : opt.label;
                return <option key={v} value={v}>{l}</option>;
              })}
            </SearchableSelect>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
            {filtered.length === rows.length ? `${rows.length} rows` : `${filtered.length} / ${rows.length} rows`}
          </span>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportSalesCsv(csvFileName, extraCsvColumns.length > 0 ? extraCsvColumns : columns, filtered)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {visible.length === 0 ? (
        <div className="py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30">
          {emptyMessage}
        </div>
      ) : (
        <>
          {/* Mobile & Tablet Card Stack (< lg) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 lg:hidden">
            {visible.map((row, idx) => {
              const dimmed = dimRowPredicate ? dimRowPredicate(row) : false;
              return (
                <div
                  key={row.id || row.auditId || row.docNo || idx}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1.5 text-xs transition ${
                    onRowClick ? 'cursor-pointer hover:border-[#0A6ED1]' : ''
                  } ${dimmed ? 'opacity-65' : ''}`}
                >
                  {columns.map((col, cIdx) => (
                    <div key={col.key} className={`flex items-start justify-between gap-2 ${cIdx === 0 ? 'pb-1.5 border-b border-slate-100 dark:border-slate-800' : ''}`}>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 shrink-0">
                        {col.header}
                      </span>
                      <div className="text-right tabular-nums break-words min-w-0">
                        {col.render ? col.render(row) : (row[col.key] ?? '—')}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>

          {/* Desktop Compact Data Table (>= lg) */}
          <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full border-collapse text-left text-[11.5px]">
              <thead className="bg-slate-50 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300">
                <tr>
                  {columns.map((col, idx) => {
                    const active = sortKey === col.key;
                    const sticky = stickyFirstCol && idx === 0 ? 'sticky left-0 z-10 bg-slate-50 dark:bg-slate-800' : '';
                    return (
                      <th
                        key={col.key}
                        onClick={() => handleSort(col)}
                        className={`px-2.5 py-2 whitespace-nowrap select-none ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        } ${col.sortable !== false ? 'cursor-pointer hover:text-slate-900 dark:hover:text-white' : ''} ${sticky}`}
                      >
                        <span className={`inline-flex items-center gap-1 ${col.align === 'right' ? 'justify-end' : ''}`}>
                          <span>{col.header}</span>
                          {col.sortable !== false && (
                            active
                              ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#0A6ED1]" /> : <ArrowDown className="w-3 h-3 text-[#0A6ED1]" />)
                              : <ArrowUpDown className="w-2.5 h-2.5 opacity-40" />
                          )}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {visible.map((row, rIdx) => {
                  const dimmed = dimRowPredicate ? dimRowPredicate(row) : false;
                  return (
                    <tr
                      key={row.id || row.auditId || row.docNo || rIdx}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      className={`transition-colors hover:bg-blue-50/40 dark:hover:bg-slate-800/50 ${
                        onRowClick ? 'cursor-pointer' : ''
                      } ${dimmed ? 'opacity-60 bg-slate-50/50 dark:bg-slate-950/30' : ''}`}
                    >
                      {columns.map((col, cIdx) => {
                        const sticky = stickyFirstCol && cIdx === 0 ? 'sticky left-0 bg-white dark:bg-slate-900' : '';
                        return (
                          <td
                            key={col.key}
                            className={`px-2.5 py-2 ${col.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : ''} ${
                              col.nowrap ? 'whitespace-nowrap' : ''
                            } ${sticky}`}
                          >
                            {col.render ? col.render(row) : (row[col.key] ?? '—')}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Pagination */}
      {filtered.length > 15 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/70 px-3 py-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
            <span>Rows / page:</span>
            <SearchableSelect
              value={String(pageSize)}
              onChange={(e) => {
                const v = e.target.value;
                setPageSize(v === 'ALL' ? 'ALL' : Number(v));
                setPage(1);
              }}
              className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[11px] font-semibold"
            >
              {PAGE_SIZES.map((sz) => (
                <option key={String(sz)} value={String(sz)}>
                  {sz === 'ALL' ? `All (${filtered.length})` : sz}
                </option>
              ))}
            </SearchableSelect>
          </div>
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalRecords={filtered.length}
            pageSize={effectivePageSize}
            onPageChange={setPage}
            className="p-0"
          />
        </div>
      )}
    </div>
  );
}
