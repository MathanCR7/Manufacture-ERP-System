import { useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUp, ArrowUpDown, Download, Search, X,
} from 'lucide-react';
import Pagination from '@/components/ui/Pagination';
import { Skeleton } from '@/components/ui/skeleton';
import { exportFinanceCsv } from './financeFormatters';
import SearchableSelect from '@/components/ui/SearchableSelect';

const PAGE_SIZES = [15, 25, 50, 100, 'ALL'];

export default function FinanceDataTable({
  rows = [],
  columns = [],
  searchFields = null,
  searchPlaceholder = 'Search records...',
  filters = [],
  initialSortKey = null,
  initialSortDir = 'desc',
  stickyFirstCol = false,
  onRowClick = null,
  csvFileName = 'finance-dashboard-export.csv',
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
              onChange={(e) => { setFilterVals((prev) => ({ ...prev, [f.key]: e.target.value })); setPage(1); }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-[#0A6ED1] focus:outline-none cursor-pointer"
            >
              <option value="ALL">{f.allLabel || `All ${f.label}`}</option>
              {(f.options || []).map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </SearchableSelect>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {filtered.length} row(s)
          </span>
          <SearchableSelect
            value={pageSize}
            onChange={(e) => {
              const v = e.target.value === 'ALL' ? 'ALL' : Number(e.target.value);
              setPageSize(v);
              setPage(1);
            }}
            aria-label="Rows per page"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {PAGE_SIZES.map((s) => (
              <option key={s} value={s}>{s === 'ALL' ? 'All' : `${s} / page`}</option>
            ))}
          </SearchableSelect>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportFinanceCsv(csvFileName, columns.map((c) => ({
              key: c.key,
              label: c.label,
              csvValue: c.csvValue || ((r) => (typeof c.sortValue === 'function' ? c.sortValue(r) : r[c.key])),
            })), filtered)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">CSV</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/30 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          {emptyMessage}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                {columns.map((c, idx) => {
                  const sorted = sortKey === c.key;
                  const sticky = stickyFirstCol && idx === 0;
                  return (
                    <th
                      key={c.key}
                      onClick={() => handleSort(c)}
                      className={`px-3 py-2 font-bold whitespace-nowrap select-none ${
                        c.sortable === false ? '' : 'cursor-pointer hover:text-slate-900 dark:hover:text-slate-100'
                      } ${c.align === 'right' ? 'text-right' : ''} ${
                        sticky ? 'sticky left-0 z-10 bg-slate-50 dark:bg-slate-950' : ''
                      }`}
                    >
                      <span className={`inline-flex items-center gap-1 ${c.align === 'right' ? 'flex-row-reverse' : ''}`}>
                        <span>{c.label}</span>
                        {c.sortable !== false && (
                          sorted
                            ? (sortDir === 'asc' ? <ArrowUp className="w-3 h-3 text-[#0A6ED1]" /> : <ArrowDown className="w-3 h-3 text-[#0A6ED1]" />)
                            : <ArrowUpDown className="w-3 h-3 opacity-35" />
                        )}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 bg-white dark:bg-slate-900">
              {visible.map((row, rIdx) => (
                <tr
                  key={row.id ?? row.doc_id ?? row.docNo ?? row.payment_no ?? rIdx}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`${onRowClick ? 'cursor-pointer hover:bg-blue-50/50 dark:hover:bg-blue-950/20' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/40'} transition`}
                >
                  {columns.map((c, idx) => {
                    const sticky = stickyFirstCol && idx === 0;
                    return (
                      <td
                        key={c.key}
                        className={`px-3 py-2 whitespace-nowrap ${
                          c.align === 'right' ? 'text-right tabular-nums' : ''
                        } ${sticky ? 'sticky left-0 z-10 bg-white dark:bg-slate-900' : ''} ${c.className || ''}`}
                      >
                        {c.render ? c.render(row) : (row[c.key] ?? '—')}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageSize !== 'ALL' && totalPages > 1 && (
        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={setPage}
          totalItems={filtered.length}
          itemsPerPage={effectivePageSize}
        />
      )}
    </div>
  );
}
