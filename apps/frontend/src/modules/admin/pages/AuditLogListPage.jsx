import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Shield, RefreshCw, Download, Search, X, ChevronDown, ChevronUp,
  ArrowRight, ArrowUpDown, ArrowUp, ArrowDown, Copy, Check,
  FileSpreadsheet, FileText, Loader2, Clock, User, HardDrive,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  format, startOfDay, endOfDay, subDays, startOfWeek, endOfWeek,
  startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear,
} from 'date-fns';
import ExcelJS from 'exceljs';
import Swal from 'sweetalert2';

import { Card, CardContent } from '@/components/ui/card';
import DashboardBackButton from '@/components/ui/DashboardBackButton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Pagination } from '@/components/ui/Pagination';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { SortSelect } from '@/components/ui/SortSelect';
import DateRangeFilter from '@/components/reports/DateRangeFilter';
import { scoreFuzzyMatch } from '@/utils/fuzzySearch';

const toast = {
  success: (title) => Swal.fire({ toast: true, position: 'top-end', icon: 'success', title, showConfirmButton: false, timer: 2400 }),
  error: (title) => Swal.fire({ toast: true, position: 'top-end', icon: 'error', title, showConfirmButton: false, timer: 3200 }),
};

const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Sort: Newest first' },
  { value: 'createdAt:asc', label: 'Sort: Oldest first' },
  { value: 'user:asc', label: 'Sort: User (A → Z)' },
  { value: 'user:desc', label: 'Sort: User (Z → A)' },
  { value: 'role:asc', label: 'Sort: Role (A → Z)' },
  { value: 'action:asc', label: 'Sort: Action (A → Z)' },
  { value: 'tableName:asc', label: 'Sort: Table (A → Z)' },
  { value: 'ip:asc', label: 'Sort: IP Address (A → Z)' },
];

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100];

const FIELD_LABELS = {
  type: 'Type',
  name: 'Name',
  quantity: 'Quantity',
  amount: 'Amount (₹)',
  uomId: 'UOM ID',
  uomName: 'UOM',
  expectedDelivery: 'Expected Delivery',
  supplierId: 'Supplier ID',
  supplierName: 'Supplier',
  customerName: 'Customer',
  referenceNo: 'Reference No',
  docNo: 'Document No',
  batchNo: 'Batch No',
  batchNumber: 'Batch No',
  orderNo: 'Order No',
  paymentNo: 'Payment No',
  rmId: 'RM ID',
  status: 'Status',
  paymentStatus: 'Payment Status',
  paymentMode: 'Payment Mode',
  grandTotal: 'Grand Total (₹)',
  amountPaid: 'Amount Paid (₹)',
  totalSubtotal: 'Subtotal (₹)',
  actualOutput: 'Actual Output',
  rejectedQuantity: 'Rejected Qty',
  createdBy: 'Created By',
  createdByName: 'Created By Name',
  createdAt: 'Created At',
  updatedAt: 'Updated At',
  editedBy: 'Edited By (ID)',
  editedByName: 'Edited By',
  editedByRole: 'Editor Role',
  endpoint: 'Endpoint',
  method: 'HTTP Method',
  _actorName: 'Portal Customer',
  _actorType: 'Actor Type',
};

const DATE_PRESET_LABELS = {
  all: 'All Time',
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This Week',
  last_week: 'Last Week',
  this_month: 'This Month',
  last_month: 'Last Month',
  this_quarter: 'This Quarter',
  this_year: 'This Year',
  custom: 'Custom',
};

function computeDateBounds(range) {
  const preset = range?.preset || 'all';
  if (preset === 'all') return { dateFrom: '', dateTo: '' };
  if (preset === 'custom') return { dateFrom: range?.startDate || '', dateTo: range?.endDate || '' };
  const now = new Date();
  let from = now;
  let to = now;
  switch (preset) {
    case 'today':
      from = startOfDay(now); to = endOfDay(now); break;
    case 'yesterday': {
      const y = subDays(now, 1);
      from = startOfDay(y); to = endOfDay(y); break;
    }
    case 'this_week':
      from = startOfWeek(now, { weekStartsOn: 1 }); to = endOfWeek(now, { weekStartsOn: 1 }); break;
    case 'last_week': {
      const lw = subDays(startOfWeek(now, { weekStartsOn: 1 }), 1);
      from = startOfWeek(lw, { weekStartsOn: 1 }); to = endOfWeek(lw, { weekStartsOn: 1 }); break;
    }
    case 'this_month':
      from = startOfMonth(now); to = endOfMonth(now); break;
    case 'last_month': {
      const lm = subDays(startOfMonth(now), 1);
      from = startOfMonth(lm); to = endOfMonth(lm); break;
    }
    case 'this_quarter':
      from = startOfQuarter(now); to = endOfQuarter(now); break;
    case 'this_year':
      from = startOfYear(now); to = endOfYear(now); break;
    default:
      return { dateFrom: '', dateTo: '' };
  }
  return {
    dateFrom: format(from, 'yyyy-MM-dd'),
    dateTo: format(to, 'yyyy-MM-dd'),
  };
}

function fmtValText(key, val) {
  if (val === null || val === undefined || val === '') return '—';
  const lk = String(key || '').toLowerCase();
  if (lk.includes('delivery') || lk.endsWith('at')) {
    try {
      const d = new Date(val);
      if (!Number.isNaN(d.getTime())) return format(d, 'dd MMM yyyy, HH:mm');
    } catch { /* fallback */ }
  }
  if (['amount', 'grandtotal', 'amountpaid', 'totalsubtotal'].includes(lk)) {
    const num = Number(val);
    if (!Number.isNaN(num)) return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') {
    try { return JSON.stringify(val); } catch { return String(val); }
  }
  return String(val);
}

function fmtVal(key, val) {
  const txt = fmtValText(key, val);
  if (txt === '—') return <span className="italic text-slate-400 font-medium">—</span>;
  return txt;
}

function csvSafeCell(v) {
  const s = String(v ?? '');
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function getActorInfo(log) {
  if (log?.newValue?._actorType === 'CUSTOMER') {
    return {
      name: `${log.newValue._actorName || 'Customer'} (Customer)`,
      role: 'CUSTOMER PORTAL',
      roleCode: 'CUSTOMER_PORTAL',
    };
  }
  return {
    name: log?.user?.name || log?.userId || 'System',
    role: log?.user?.role?.replace(/_/g, ' ') || 'SYSTEM',
    roleCode: log?.user?.role || 'SYSTEM',
  };
}

function DiffPanel({ oldValue, newValue }) {
  if (!oldValue && !newValue) {
    return <p className="text-xs text-slate-400 p-4">No detail captured.</p>;
  }

  const allKeys = Array.from(
    new Set([...Object.keys(oldValue || {}), ...Object.keys(newValue || {})])
  ).filter((k) => !['uomId', 'supplierId', 'createdBy', 'editedBy'].includes(k));

  const changedKeys = allKeys.filter((k) => {
    const ov = (oldValue || {})[k];
    const nv = (newValue || {})[k];
    const ovStr = ov instanceof Date ? ov.toISOString() : (typeof ov === 'object' && ov !== null ? JSON.stringify(ov) : String(ov ?? ''));
    const nvStr = nv instanceof Date ? nv.toISOString() : (typeof nv === 'object' && nv !== null ? JSON.stringify(nv) : String(nv ?? ''));
    return ovStr !== nvStr;
  });
  const unchangedKeys = allKeys.filter((k) => !changedKeys.includes(k));

  return (
    <div className="text-xs bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
      {changedKeys.length > 0 && (
        <>
          <div className="px-3.5 sm:px-4 py-2 bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200/80 dark:border-amber-500/20 text-amber-800 dark:text-amber-300 font-bold text-[10.5px] uppercase tracking-wider flex items-center gap-1.5">
            <span>~</span>
            <span>Changed Fields ({changedKeys.length})</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {changedKeys.map((k) => (
              <div
                key={k}
                className="grid grid-cols-1 md:grid-cols-[170px_1fr_24px_1fr] items-center gap-2 px-3.5 sm:px-4 py-2.5 bg-white dark:bg-slate-950/40"
              >
                <span className="text-slate-500 dark:text-slate-400 font-bold text-[10.5px] uppercase tracking-wide break-words">
                  {FIELD_LABELS[k] || k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim()}
                </span>
                <div className="text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/20 px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-semibold break-words overflow-wrap-anywhere min-w-0">
                  {fmtVal(k, (oldValue || {})[k])}
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 rotate-90 md:rotate-0 mx-auto shrink-0" />
                <div className="text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-semibold break-words overflow-wrap-anywhere min-w-0">
                  {fmtVal(k, (newValue || {})[k])}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {unchangedKeys.length > 0 && (
        <details className="outline-none">
          <summary className="px-4 py-2 text-slate-400 dark:text-slate-500 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 select-none font-semibold text-[10.5px] uppercase tracking-wider border-t border-slate-100 dark:border-slate-800">
            Unchanged fields ({unchangedKeys.length}) — click to expand
          </summary>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {unchangedKeys.map((k) => (
              <div key={k} className="grid grid-cols-1 sm:grid-cols-[170px_1fr] gap-1 sm:gap-2 px-4 py-2 bg-slate-50/50 dark:bg-slate-900/50">
                <span className="font-bold text-[10px] uppercase text-slate-400 dark:text-slate-500">
                  {FIELD_LABELS[k] || k}
                </span>
                <span className="font-medium text-[11.5px] text-slate-600 dark:text-slate-300 break-words font-mono">
                  {fmtVal(k, (oldValue || {})[k])}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {changedKeys.length === 0 && (
        <div className="px-4 py-3 text-slate-400 text-xs font-semibold">No field changes detected.</div>
      )}
    </div>
  );
}

function ActionBadge({ action = '' }) {
  const act = String(action).toUpperCase();
  let cls = 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  if (act === 'CREATE' || act.startsWith('CREATE_') || act.includes('CONVERT') || act.includes('RAISE_')) {
    cls = 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
  } else if (act === 'DELETE' || act.startsWith('DELETE_') || act.includes('CANCEL') || act.includes('REJECT') || act.includes('REVERSE')) {
    cls = 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
  } else if (act === 'UPDATE' || act.startsWith('UPDATE_') || act.includes('RECORD_') || act.includes('SYNC_') || act.includes('SEND_')) {
    cls = 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30';
  }
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border uppercase tracking-wide whitespace-nowrap ${cls}`}>
      {action}
    </span>
  );
}

function SortableHeader({ label, column, sortBy, sortOrder, onSort, className = '' }) {
  const isActive = sortBy === column;
  return (
    <TableHead className={`py-3 px-3 whitespace-nowrap ${className}`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
          isActive
            ? 'text-indigo-600 dark:text-indigo-400'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <span>{label}</span>
        {isActive ? (
          sortOrder === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-45" />
        )}
      </button>
    </TableHead>
  );
}

export default function AuditLogListPage() {
  const [dateRange, setDateRange] = useState({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' });
  const [userFilter, setUserFilter] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [tableFilter, setTableFilter] = useState('ALL');
  const [ipFilter, setIpFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expandedRow, setExpandedRow] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setCurrentPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const onOutside = (e) => {
      if (exportRef.current && !exportRef.current.contains(e.target)) setExportOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const { dateFrom, dateTo } = useMemo(() => computeDateBounds(dateRange), [dateRange]);

  const queryParams = useMemo(() => {
    const params = {
      page: currentPage,
      limit: pageSize,
      sortBy,
      sortOrder,
    };
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
    if (userFilter !== 'ALL') params.userId = userFilter;
    if (roleFilter !== 'ALL') params.role = roleFilter;
    if (actionFilter !== 'ALL') params.action = actionFilter;
    if (tableFilter !== 'ALL') params.tableName = tableFilter;
    if (ipFilter !== 'ALL') params.ip = ipFilter;
    if (debouncedSearch) params.search = debouncedSearch;
    return params;
  }, [currentPage, pageSize, sortBy, sortOrder, dateFrom, dateTo, userFilter, roleFilter, actionFilter, tableFilter, ipFilter, debouncedSearch]);

  const { data: facetsData, refetch: refetchFacets } = useQuery({
    queryKey: ['audit-logs-facets'],
    queryFn: async () => (await api.get('/audit-logs/facets')).data,
    staleTime: 60 * 1000,
  });

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['audit-logs', queryParams],
    queryFn: async () => (await api.get('/audit-logs', { params: queryParams })).data,
    placeholderData: (prev) => prev,
  });

  const facets = facetsData || { users: [], roles: [], actions: [], tables: [], ips: [] };
  const rawLogs = data?.data || [];
  const meta = data?.meta || { totalPages: 1, total: 0, page: currentPage, limit: pageSize };

  // Secondary client-side fuzzy ranking score (server already filtered whole DB)
  const logs = useMemo(() => {
    if (!debouncedSearch || rawLogs.length <= 1) return rawLogs;
    if (sortBy !== 'createdAt' || sortOrder !== 'desc') return rawLogs;
    return [...rawLogs].sort((a, b) => {
      const sa = scoreFuzzyMatch([
        getActorInfo(a).name, getActorInfo(a).role, a.ip, a.action, a.tableName, a.recordId,
        JSON.stringify(a.oldValue || {}), JSON.stringify(a.newValue || {}),
      ], debouncedSearch).score;
      const sb = scoreFuzzyMatch([
        getActorInfo(b).name, getActorInfo(b).role, b.ip, b.action, b.tableName, b.recordId,
        JSON.stringify(b.oldValue || {}), JSON.stringify(b.newValue || {}),
      ], debouncedSearch).score;
      return sb - sa;
    });
  }, [rawLogs, debouncedSearch, sortBy, sortOrder]);

  const handleSortColumn = (col) => {
    if (sortBy === col) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortOrder(col === 'createdAt' ? 'desc' : 'asc');
    }
    setCurrentPage(1);
  };

  const handleSortSelect = (val) => {
    const [col, ord] = String(val || 'createdAt:desc').split(':');
    setSortBy(col || 'createdAt');
    setSortOrder(ord === 'asc' ? 'asc' : 'desc');
    setCurrentPage(1);
  };

  const handleRefresh = () => {
    refetch();
    refetchFacets();
    toast.success('Audit logs refreshed');
  };

  const handleClearAll = () => {
    setDateRange({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' });
    setUserFilter('ALL');
    setRoleFilter('ALL');
    setActionFilter('ALL');
    setTableFilter('ALL');
    setIpFilter('ALL');
    setSearchInput('');
    setDebouncedSearch('');
    setSortBy('createdAt');
    setSortOrder('desc');
    setCurrentPage(1);
    setExpandedRow(null);
  };

  const handleCopyId = (e, id) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(id).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    }).catch(() => {});
  };

  const buildFilterChips = () => {
    const chips = [];
    if (dateRange.preset !== 'all' && (dateFrom || dateTo)) {
      const label = dateFrom && dateTo && dateFrom !== dateTo
        ? `Date: ${format(new Date(dateFrom), 'dd MMM')} – ${format(new Date(dateTo), 'dd MMM yyyy')}`
        : `Date: ${DATE_PRESET_LABELS[dateRange.preset] || dateFrom}`;
      chips.push({ key: 'date', label, onRemove: () => { setDateRange({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' }); setCurrentPage(1); } });
    }
    if (userFilter !== 'ALL') {
      const u = facets.users.find((x) => x.value === userFilter);
      chips.push({ key: 'user', label: `User: ${u?.label || userFilter}`, onRemove: () => { setUserFilter('ALL'); setCurrentPage(1); } });
    }
    if (roleFilter !== 'ALL') {
      chips.push({ key: 'role', label: `Role: ${roleFilter.replace(/_/g, ' ')}`, onRemove: () => { setRoleFilter('ALL'); setCurrentPage(1); } });
    }
    if (actionFilter !== 'ALL') {
      chips.push({ key: 'action', label: `Action: ${actionFilter}`, onRemove: () => { setActionFilter('ALL'); setCurrentPage(1); } });
    }
    if (tableFilter !== 'ALL') {
      chips.push({ key: 'table', label: `Table: ${tableFilter}`, onRemove: () => { setTableFilter('ALL'); setCurrentPage(1); } });
    }
    if (ipFilter !== 'ALL') {
      chips.push({ key: 'ip', label: `IP: ${ipFilter}`, onRemove: () => { setIpFilter('ALL'); setCurrentPage(1); } });
    }
    if (debouncedSearch) {
      chips.push({ key: 'search', label: `Search: "${debouncedSearch}"`, onRemove: () => { setSearchInput(''); setDebouncedSearch(''); setCurrentPage(1); } });
    }
    return chips;
  };

  const activeChips = buildFilterChips();

  const handleExport = async (kind) => {
    setExportOpen(false);
    setExporting(true);
    try {
      const exportParams = { ...queryParams };
      delete exportParams.page;
      delete exportParams.limit;
      const res = await api.get('/audit-logs/export', { params: exportParams });
      const rows = res.data?.data || [];
      if (rows.length === 0) {
        toast.error('No audit logs match the current filters.');
        return;
      }

      const headers = ['Timestamp (IST)', 'User', 'Role', 'IP Address', 'Action', 'Table', 'Record ID', 'Old Value', 'New Value'];
      const formattedRows = rows.map((log) => {
        const actor = getActorInfo(log);
        return [
          format(new Date(log.createdAt), 'dd MMM yyyy HH:mm:ss'),
          actor.name,
          actor.role,
          log.ip || '',
          log.action || '',
          log.tableName || '',
          log.recordId || '',
          log.oldValue ? JSON.stringify(log.oldValue) : '',
          log.newValue ? JSON.stringify(log.newValue) : '',
        ];
      });

      const stamp = format(new Date(), 'yyyyMMdd_HHmmss');

      if (kind === 'csv') {
        const csv = [
          headers.map(csvSafeCell).join(','),
          ...formattedRows.map((r) => r.map(csvSafeCell).join(',')),
        ].join('\n');
        const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `audit-logs_${stamp}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success(`Exported ${rows.length} rows to CSV`);
        return;
      }

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Audit Logs');
      ws.addRow(headers);
      const headerRow = ws.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
      formattedRows.forEach((r) => ws.addRow(r));
      ws.columns = [
        { width: 22 }, { width: 24 }, { width: 20 }, { width: 18 },
        { width: 22 }, { width: 22 }, { width: 38 }, { width: 42 }, { width: 42 },
      ];
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `audit-logs_${stamp}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${rows.length} rows to Excel`);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const startIdx = meta.total > 0 ? (currentPage - 1) * pageSize + 1 : 0;
  const endIdx = Math.min(currentPage * pageSize, meta.total);

  return (
    <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-5 space-y-4 mx-auto text-xs">
      <DashboardBackButton />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="p-2.5 bg-indigo-50 dark:bg-indigo-500/20 border border-indigo-100 dark:border-indigo-500/30 rounded-xl shrink-0">
            <Shield className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
              Audit Logs
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
              System-wide monitoring of all Create, Update, and Delete actions. Click a row to see old → new value diff.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isFetching}
            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <div className="relative flex-1 sm:flex-none" ref={exportRef}>
            <button
              type="button"
              onClick={() => setExportOpen((p) => !p)}
              disabled={exporting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Export CSV / Excel</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>

            {exportOpen && (
              <div className="absolute right-0 mt-1.5 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-40 p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Export Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>Export CSV (.csv)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fuzzy Search, Sort & Filters Card */}
      <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs">
        <CardContent className="p-3.5 sm:p-4 space-y-3.5">
          {/* Top row: Fuzzy Search + SortSelect */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by user, record ID, document no (SO...), reference no, IP address or changed value..."
                aria-label="Fuzzy search audit logs"
                className="w-full h-9 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => { setSearchInput(''); setDebouncedSearch(''); setCurrentPage(1); }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="w-full sm:w-52 shrink-0">
              <SortSelect
                value={`${sortBy}:${sortOrder}`}
                onChange={handleSortSelect}
                options={SORT_OPTIONS}
                className="w-full [&>button]:w-full"
              />
            </div>
          </div>

          {/* 6-Column Filter Bar (responsive 1 -> 2 -> 3 -> 6 cols) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Date Range
              </label>
              <DateRangeFilter
                value={dateRange}
                onChange={(next) => { setDateRange(next); setCurrentPage(1); }}
                className="w-full [&>button]:w-full [&>button]:h-9 [&>button]:justify-between [&>button]:rounded-xl"
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                User
              </label>
              <SearchableSelect
                value={userFilter}
                onChange={(e) => { setUserFilter(e.target.value); setCurrentPage(1); }}
                searchPlaceholder="Search user..."
                className="w-full h-9 rounded-xl border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                <option value="ALL">All users</option>
                {facets.users.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </SearchableSelect>
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Role
              </label>
              <SearchableSelect
                value={roleFilter}
                onChange={(e) => { setRoleFilter(e.target.value); setCurrentPage(1); }}
                searchPlaceholder="Search role..."
                className="w-full h-9 rounded-xl border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                <option value="ALL">All roles</option>
                {facets.roles.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, ' ')}
                  </option>
                ))}
              </SearchableSelect>
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Action
              </label>
              <SearchableSelect
                value={actionFilter}
                onChange={(e) => { setActionFilter(e.target.value); setCurrentPage(1); }}
                searchPlaceholder="Search action..."
                className="w-full h-9 rounded-xl border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                <option value="ALL">All actions</option>
                <optgroup label="Categories">
                  <option value="CREATE">Create (All)</option>
                  <option value="UPDATE">Update (All)</option>
                  <option value="DELETE">Delete (All)</option>
                </optgroup>
                {facets.actions.length > 0 && (
                  <optgroup label="Exact Actions">
                    {facets.actions.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </optgroup>
                )}
              </SearchableSelect>
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Table
              </label>
              <SearchableSelect
                value={tableFilter}
                onChange={(e) => { setTableFilter(e.target.value); setCurrentPage(1); }}
                searchPlaceholder="Search table..."
                className="w-full h-9 rounded-xl border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                <option value="ALL">All tables</option>
                {facets.tables.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </SearchableSelect>
            </div>

            <div className="space-y-1 min-w-0">
              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                IP Address
              </label>
              <SearchableSelect
                value={ipFilter}
                onChange={(e) => { setIpFilter(e.target.value); setCurrentPage(1); }}
                searchPlaceholder="Search IP..."
                className="w-full h-9 rounded-xl border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                <option value="ALL">Any IP</option>
                {facets.ips.map((ip) => (
                  <option key={ip} value={ip}>{ip}</option>
                ))}
              </SearchableSelect>
            </div>
          </div>

          {/* Active filter chips + summary count */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30 cursor-pointer transition-colors"
                >
                  <span className="truncate max-w-[180px]">{chip.label}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              ))}
              {activeChips.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="text-[11px] font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 px-2 py-1 rounded-md hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                >
                  Clear all
                </button>
              )}
            </div>

            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap ml-auto">
              {meta.total > 0
                ? `Showing ${startIdx}–${endIdx} of ${meta.total.toLocaleString()} records`
                : '0 records'}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Data Card */}
      <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 space-y-2.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          ) : (
            <>
              {/* Mobile & Tablet Card View */}
              <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {logs.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 font-semibold">
                    No audit logs match your filters
                  </div>
                ) : (
                  logs.map((log) => {
                    const isExpanded = expandedRow === log.id;
                    const hasDetails = Boolean(log.oldValue || log.newValue);
                    const actor = getActorInfo(log);
                    return (
                      <div
                        key={log.id}
                        className={`p-3.5 sm:p-4 space-y-2.5 transition-colors ${hasDetails ? 'cursor-pointer' : ''} ${
                          isExpanded ? 'bg-indigo-50/30 dark:bg-indigo-950/15' : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                        }`}
                        onClick={() => hasDetails && setExpandedRow(isExpanded ? null : log.id)}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <ActionBadge action={log.action} />
                            <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 uppercase break-all">
                              {log.tableName}
                            </span>
                          </div>
                          {hasDetails && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setExpandedRow(isExpanded ? null : log.id); }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/50 cursor-pointer shrink-0"
                            >
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                              <span>{isExpanded ? 'Hide' : 'View'}</span>
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div className="flex items-center gap-1.5 text-slate-800 dark:text-slate-100 font-bold">
                            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{format(new Date(log.createdAt), 'dd MMM yyyy')}</span>
                            <span className="text-[10.5px] text-slate-400 font-mono font-semibold">
                              {format(new Date(log.createdAt), 'HH:mm:ss')}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200 min-w-0">
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{actor.name}</span>
                            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 uppercase shrink-0">
                              {actor.role}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono font-semibold">
                            <HardDrive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="break-all">{log.ip}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            <span title={log.recordId}>ID: {String(log.recordId || '').slice(0, 12)}…</span>
                            <button
                              type="button"
                              onClick={(e) => handleCopyId(e, log.recordId)}
                              className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              title="Copy full Record ID"
                            >
                              {copiedId === log.recordId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2" onClick={(e) => e.stopPropagation()}>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-semibold break-all">
                              Record ID: <span className="font-mono text-indigo-600 dark:text-indigo-400">{log.recordId}</span>
                            </div>
                            <DiffPanel oldValue={log.oldValue} newValue={log.newValue} />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Sortable Table */}
              <div className="hidden lg:block overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800">
                    <TableRow className="hover:bg-transparent">
                      <SortableHeader label="Timestamp" column="createdAt" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortColumn} className="w-36" />
                      <SortableHeader label="User" column="user" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortColumn} />
                      <SortableHeader label="Role" column="role" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortColumn} />
                      <SortableHeader label="IP Address" column="ip" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortColumn} />
                      <SortableHeader label="Action" column="action" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortColumn} />
                      <SortableHeader label="Table" column="tableName" sortBy={sortBy} sortOrder={sortOrder} onSort={handleSortColumn} />
                      <TableHead className="py-3 px-3 whitespace-nowrap text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Record ID
                      </TableHead>
                      <TableHead className="py-3 px-3 whitespace-nowrap text-center w-24 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Details
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-14 text-slate-400 font-semibold">
                          No audit logs match your filters
                        </TableCell>
                      </TableRow>
                    ) : (
                      logs.map((log) => {
                        const isExpanded = expandedRow === log.id;
                        const hasDetails = Boolean(log.oldValue || log.newValue);
                        const actor = getActorInfo(log);
                        return (
                          <React.Fragment key={log.id}>
                            <TableRow
                              className={`border-b border-slate-100 dark:border-slate-800 last:border-none transition-colors ${hasDetails ? 'cursor-pointer' : ''} ${
                                isExpanded
                                  ? 'bg-indigo-50/35 dark:bg-indigo-950/15'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                              }`}
                              onClick={() => hasDetails && setExpandedRow(isExpanded ? null : log.id)}
                            >
                              <TableCell className="py-3 px-3 whitespace-nowrap">
                                <div className="font-bold text-slate-800 dark:text-slate-100">
                                  {format(new Date(log.createdAt), 'dd MMM yyyy')}
                                </div>
                                <div className="text-[10.5px] text-slate-400 font-mono mt-0.5">
                                  {format(new Date(log.createdAt), 'HH:mm:ss')}
                                </div>
                              </TableCell>

                              <TableCell className="py-3 px-3 font-bold text-slate-800 dark:text-slate-200 max-w-[190px] truncate" title={actor.name}>
                                {actor.name}
                              </TableCell>

                              <TableCell className="py-3 px-3 whitespace-nowrap">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 uppercase tracking-wide">
                                  {actor.role}
                                </span>
                              </TableCell>

                              <TableCell className="py-3 px-3 font-mono text-slate-600 dark:text-slate-300 font-semibold whitespace-nowrap">
                                {log.ip}
                              </TableCell>

                              <TableCell className="py-3 px-3 whitespace-nowrap">
                                <ActionBadge action={log.action} />
                              </TableCell>

                              <TableCell className="py-3 px-3 font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 uppercase whitespace-nowrap">
                                {log.tableName}
                              </TableCell>

                              <TableCell className="py-3 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1" title={log.recordId}>
                                  <span>{String(log.recordId || '').slice(0, 8)}…</span>
                                  <button
                                    type="button"
                                    onClick={(e) => handleCopyId(e, log.recordId)}
                                    className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                                    title="Copy full Record ID"
                                  >
                                    {copiedId === log.recordId ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 opacity-60" />}
                                  </button>
                                </span>
                              </TableCell>

                              <TableCell className="py-3 px-3 text-center whitespace-nowrap">
                                {hasDetails ? (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); setExpandedRow(isExpanded ? null : log.id); }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50 border border-indigo-200/70 dark:border-indigo-800/50 cursor-pointer transition-colors"
                                  >
                                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                    <span>{isExpanded ? 'Hide' : 'View'}</span>
                                  </button>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </TableCell>
                            </TableRow>

                            {isExpanded && (
                              <TableRow className="bg-slate-50/50 dark:bg-slate-950/30 border-b border-slate-200/70 dark:border-slate-800 hover:bg-slate-50/50 dark:hover:bg-slate-950/30">
                                <TableCell colSpan={8} className="p-4">
                                  <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider">
                                    <span>
                                      Record ID:{' '}
                                      <span className="font-mono text-indigo-600 dark:text-indigo-400 lowercase">{log.recordId}</span>
                                    </span>
                                    <span>·</span>
                                    <span>
                                      Table: <strong className="text-slate-700 dark:text-slate-200">{log.tableName}</strong>
                                    </span>
                                    <span>·</span>
                                    <span>
                                      Timestamp:{' '}
                                      <span className="font-mono text-slate-700 dark:text-slate-200">
                                        {format(new Date(log.createdAt), 'dd MMM yyyy, HH:mm:ss')}
                                      </span>
                                    </span>
                                  </div>
                                  <DiffPanel oldValue={log.oldValue} newValue={log.newValue} />
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {/* Pagination Footer */}
          <div className="px-3.5 sm:px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Rows per page:
              </span>
              <SearchableSelect
                value={String(pageSize)}
                onChange={(e) => { setPageSize(Number(e.target.value) || 10); setCurrentPage(1); }}
                searchPlaceholder="Size..."
                className="h-8 w-20 rounded-lg border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                {PAGE_SIZE_OPTIONS.map((sz) => (
                  <option key={sz} value={String(sz)}>{sz}</option>
                ))}
              </SearchableSelect>
            </div>

            <div className="w-full md:w-auto flex justify-center md:justify-end overflow-x-auto max-w-full">
              <Pagination
                currentPage={currentPage}
                totalPages={meta.totalPages || 1}
                totalRecords={meta.total || 0}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
