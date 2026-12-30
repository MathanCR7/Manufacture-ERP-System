import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FileText, Folder, FolderOpen, RefreshCw, Download, Trash2, Search,
  AlertTriangle, AlertCircle, Activity, Clock, HardDrive, ChevronDown,
  ChevronUp, Copy, Check, ShieldAlert, X, Loader2, Shield, Zap,
  Lock,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import DashboardBackButton from '@/components/ui/DashboardBackButton';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { Pagination } from '@/components/ui/Pagination';
import Swal from 'sweetalert2';

const toast = {
  success: (title) => Swal.fire({ toast: true, position: 'top-end', icon: 'success', title, showConfirmButton: false, timer: 2600 }),
  error: (title) => Swal.fire({ toast: true, position: 'top-end', icon: 'error', title, showConfirmButton: false, timer: 3200 }),
};

function fmtBytes(bytes = 0) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtIstShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(d);
}

const CORE_FOLDERS = new Set([
  'errors', 'warnings', 'security', 'http', 'system', 'auth', 'database', 'notifications', 'payments',
]);

const FOLDER_META = {
  errors: { label: 'Errors (All)', dot: 'bg-rose-500', desc: 'Mirrored ERROR & FATAL logs' },
  warnings: { label: 'Warnings (All)', dot: 'bg-amber-500', desc: 'Mirrored WARN logs' },
  security: { label: 'Security & Access', dot: 'bg-red-600', desc: '401/403 denials & IP locks' },
  http: { label: 'HTTP Traffic', dot: 'bg-sky-500', desc: 'Every API request & latency' },
  system: { label: 'System & Startup', dot: 'bg-indigo-500', desc: 'Boot, shutdown, crashes & clears' },
  auth: { label: 'Authentication', dot: 'bg-violet-500', desc: 'Login, logout, JWT & sessions' },
  database: { label: 'Database & Prisma', dot: 'bg-cyan-600', desc: 'Migrations, mutations & DB errors' },
  notifications: { label: 'Notifications', dot: 'bg-amber-400', desc: 'Alerts & feed dispatches' },
  production: { label: 'Production', dot: 'bg-orange-500', desc: 'Batches, moulds, QR & forecasting' },
  purchase: { label: 'Purchase & PO', dot: 'bg-blue-500', desc: 'POs, quotations & returns' },
  grn: { label: 'GRN Receiving', dot: 'bg-teal-500', desc: 'Goods receipt notes' },
  parties: { label: 'Parties Master', dot: 'bg-emerald-500', desc: 'Customers & suppliers' },
  rawmaterial: { label: 'Raw Materials', dot: 'bg-lime-600', desc: 'RM stock, waste & adjustments' },
  inventory: { label: 'Inventory & Setup', dot: 'bg-emerald-600', desc: 'Products, item setup & templates' },
  lab: { label: 'Lab & QC', dot: 'bg-fuchsia-500', desc: 'Lab tests & categories' },
  sales: { label: 'Sales & Orders', dot: 'bg-green-600', desc: 'Orders, billing & returns' },
  'customer-portal': { label: 'Customer Portal', dot: 'bg-sky-600', desc: 'Portal logins & orders' },
  payments: { label: 'Payments & Cashfree', dot: 'bg-emerald-500', desc: 'Cashfree orders, webhooks, PAID, FAILED & USER_DROPPED' },
  crm: { label: 'CRM', dot: 'bg-indigo-600', desc: 'Leads, accounts, deals & Drive' },
  hrm: { label: 'HRM & Attendance', dot: 'bg-purple-500', desc: 'Punches, leave, feeds & holidays' },
  finance: { label: 'Finance & GST', dot: 'bg-amber-600', desc: 'Bank, expenses, payments & GST' },
  assets: { label: 'Asset Management', dot: 'bg-slate-600', desc: 'Asset POs, GRPO & register' },
  reports: { label: 'Reports & Search', dot: 'bg-cyan-500', desc: 'KPIs, analytics & global search' },
  'company-req': { label: 'Company Req', dot: 'bg-pink-500', desc: 'Requirement forms & directory' },
  backups: { label: 'Backups', dot: 'bg-blue-600', desc: 'Database backups & exports' },
  users: { label: 'Users & Roles', dot: 'bg-violet-600', desc: 'User management & roles' },
  audit: { label: 'Audit & Logs', dot: 'bg-slate-500', desc: 'Audit trail & log operations' },
  general: { label: 'General', dot: 'bg-slate-400', desc: 'Uncategorized events' },
};

const LEVEL_STYLES = {
  FATAL: 'bg-rose-600 text-white border-rose-700',
  ERROR: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  WARN: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  HTTP: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  INFO: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  DEBUG: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

const LEVEL_BAR_COLOR = {
  FATAL: 'bg-rose-700',
  ERROR: 'bg-rose-500',
  WARN: 'bg-amber-400',
  HTTP: 'bg-sky-500',
  INFO: 'bg-emerald-500',
  DEBUG: 'bg-slate-400',
};

const STATUS_BADGE = (code) => {
  const n = Number(code);
  if (!n) return '';
  if (n >= 500) return 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300';
  if (n >= 400) return 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300';
  if (n >= 300) return 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300';
  return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300';
};

export default function SystemLogsPage() {
  const user = useAuthStore((s) => s.user);
  const isMasterAdmin = user?.role === 'MAIN_MASTER';
  const [searchParams] = useSearchParams();
  const initialFolderParam = String(searchParams.get('folder') || '').trim().toLowerCase();

  const [summary, setSummary] = useState(null);
  const [folders, setFolders] = useState([]);
  const [folderSearch, setFolderSearch] = useState('');
  const [selectedFolder, setSelectedFolder] = useState(/^[a-z0-9_-]{1,40}$/.test(initialFolderParam) ? initialFolderParam : 'all');

  useEffect(() => {
    const param = String(searchParams.get('folder') || '').trim().toLowerCase();
    if (/^[a-z0-9_-]{1,40}$/.test(param) && param !== selectedFolder) {
      setSelectedFolder(param);
      setSelectedFile('');
      setPage(1);
    }
  }, [searchParams]);
  const [selectedFile, setSelectedFile] = useState('');
  const [level, setLevel] = useState('ALL');
  const [method, setMethod] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('');
  const [slowOnly, setSlowOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [refreshMs, setRefreshMs] = useState('0');

  const [logsPayload, setLogsPayload] = useState({ items: [], total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [expandedKey, setExpandedKey] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [clearModal, setClearModal] = useState({ open: false, mode: 'folder', olderThanDays: 30 });
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadMeta = useCallback(async () => {
    if (!isMasterAdmin) return;
    try {
      const [sumRes, folRes] = await Promise.all([
        api.get('/logs/summary'),
        api.get('/logs/folders'),
      ]);
      setSummary(sumRes.data || null);
      setFolders(folRes.data?.folders || []);
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || 'Failed to load log folders');
    }
  }, [isMasterAdmin]);

  const loadLogs = useCallback(async () => {
    if (!isMasterAdmin) return;
    setLoading(true);
    try {
      const params = {
        folder: selectedFolder,
        file: selectedFile || undefined,
        level,
        method,
        status: statusFilter || undefined,
        slowOnly: slowOnly ? 'true' : undefined,
        search: debouncedSearch || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit,
      };
      const res = await api.get('/logs', { params });
      setLogsPayload(res.data || { items: [], total: 0, totalPages: 1 });
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.response?.data?.message || 'Failed to load log report');
    } finally {
      setLoading(false);
    }
  }, [isMasterAdmin, selectedFolder, selectedFile, level, method, statusFilter, slowOnly, debouncedSearch, dateFrom, dateTo, page, limit]);

  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { loadLogs(); }, [loadLogs]);

  useEffect(() => {
    const ms = Number(refreshMs);
    if (!ms || !isMasterAdmin) return undefined;
    const id = setInterval(() => { loadMeta(); loadLogs(); }, ms);
    return () => clearInterval(id);
  }, [refreshMs, isMasterAdmin, loadMeta, loadLogs]);

  const activeFolderObj = useMemo(
    () => folders.find((f) => f.folder === selectedFolder) || null,
    [folders, selectedFolder]
  );

  const { coreFolders, moduleFolders } = useMemo(() => {
    const q = folderSearch.trim().toLowerCase();
    const visible = folders.filter((f) => {
      if (!q) return true;
      const meta = FOLDER_META[f.folder];
      return f.folder.toLowerCase().includes(q)
        || (meta?.label || '').toLowerCase().includes(q)
        || (meta?.desc || '').toLowerCase().includes(q);
    });
    return {
      coreFolders: visible.filter((f) => CORE_FOLDERS.has(f.folder)),
      moduleFolders: visible.filter((f) => !CORE_FOLDERS.has(f.folder)),
    };
  }, [folders, folderSearch]);

  const levelBreakdownTotal = useMemo(() => {
    const b = summary?.levelBreakdown || {};
    return Object.values(b).reduce((s, n) => s + Number(n || 0), 0);
  }, [summary]);

  const resetFilters = () => {
    setLevel('ALL');
    setMethod('ALL');
    setStatusFilter('');
    setSlowOnly(false);
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setSelectedFile('');
    setPage(1);
  };

  const hasActiveFilters = level !== 'ALL' || method !== 'ALL' || statusFilter || slowOnly || search || dateFrom || dateTo || selectedFile;

  const handleSelectFolder = (folder) => {
    setSelectedFolder(folder);
    setSelectedFile('');
    setSlowOnly(false);
    setPage(1);
  };

  const handleExport = async (format) => {
    try {
      const res = await api.get('/logs/export', {
        params: {
          folder: selectedFolder,
          file: selectedFile || undefined,
          level,
          method,
          status: statusFilter || undefined,
          slowOnly: slowOnly ? 'true' : undefined,
          search: debouncedSearch || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          format,
        },
        responseType: 'blob',
      });
      const blobUrl = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `erp-logs-${selectedFolder}-${new Date().toISOString().slice(0, 10)}.${format}`;
      a.click();
      URL.revokeObjectURL(blobUrl);
      toast.success(`Exported ${format.toUpperCase()} log report`);
    } catch (_) {
      toast.error('Export failed');
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      const payload = {
        mode: clearModal.mode,
        folder: selectedFolder !== 'all' ? selectedFolder : undefined,
        file: selectedFile || undefined,
        olderThanDays: clearModal.mode === 'older' ? Number(clearModal.olderThanDays || 30) : undefined,
      };
      const res = await api.delete('/logs/clear', { data: payload });
      toast.success(`Cleared ${res.data?.deletedFiles ?? 0} file(s) (${fmtBytes(res.data?.freedBytes)})`);
      setClearModal({ open: false, mode: 'folder', olderThanDays: 30 });
      setSelectedFile('');
      setPage(1);
      await Promise.all([loadMeta(), loadLogs()]);
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Failed to clear logs');
    } finally {
      setClearing(false);
    }
  };

  const handleCopy = (entry, key) => {
    navigator.clipboard?.writeText(JSON.stringify(entry, null, 2));
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  // Defense-in-depth UI lock for non-Master Admin roles
  if (!isMasterAdmin) {
    return (
      <div className="mx-auto max-w-lg py-16 px-4 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">Master Admin Access Only</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          The folder-wise System Log Report is restricted exclusively to the <strong className="font-mono">MAIN_MASTER</strong> role.
        </p>
      </div>
    );
  }

  const renderFolderButton = (f) => {
    const active = selectedFolder === f.folder;
    const meta = FOLDER_META[f.folder] || { label: f.folder, dot: 'bg-slate-400', desc: '' };
    return (
      <button
        key={f.folder}
        type="button"
        onClick={() => handleSelectFolder(f.folder)}
        title={meta.desc}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition cursor-pointer ${
          active
            ? 'bg-indigo-50 text-indigo-700 font-bold border-l-2 border-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-400'
            : 'text-slate-700 hover:bg-slate-50 border-l-2 border-transparent dark:text-slate-300 dark:hover:bg-slate-800/50'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full shrink-0 ${meta.dot}`} />
            <span className="truncate">{meta.label}</span>
          </div>
          <p className="pl-4 text-[10px] text-slate-400 truncate">
            {f.fileCount} file(s) · {fmtBytes(f.totalSizeBytes)}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {f.errorCount > 0 && (
            <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
              {f.errorCount}E
            </span>
          )}
          {f.warnCount > 0 && f.errorCount === 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              {f.warnCount}W
            </span>
          )}
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {f.totalEntries}
          </span>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* Clean Header Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <DashboardBackButton />
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-indigo-600 shrink-0">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                System Log Report
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-300">
                  <Shield className="h-2.5 w-2.5" /> MASTER ADMIN
                </span>
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                {summary?.totalFolders ?? 27} module folders · {summary?.retentionDays ?? 30}-day retention · {summary?.maxFileMb ?? 10} MB rotation · Auto-redacts secrets
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchableSelect
              value={refreshMs}
              onChange={(e) => setRefreshMs(e.target.value)}
              className="h-8 w-28 text-xs font-semibold"
            >
              <option value="0">Auto: Off</option>
              <option value="5000">Every 5s</option>
              <option value="15000">Every 15s</option>
              <option value="30000">Every 30s</option>
            </SearchableSelect>

            <button
              type="button"
              onClick={() => { loadMeta(); loadLogs(); }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>

            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>

            <button
              type="button"
              onClick={() => handleExport('json')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> JSON
            </button>

            <button
              type="button"
              onClick={() => setClearModal({
                open: true,
                mode: selectedFile ? 'file' : (selectedFolder !== 'all' ? 'folder' : 'older'),
                olderThanDays: 30,
              })}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
        </div>
      </div>

      {/* Interactive KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {[
          {
            label: 'Entries Today', value: summary?.todayEntries ?? 0, icon: Activity,
            cls: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-500/15',
            onClick: () => { handleSelectFolder('all'); resetFilters(); },
          },
          {
            label: 'Errors Today', value: summary?.todayErrors ?? 0, icon: AlertCircle,
            cls: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15',
            onClick: () => { handleSelectFolder('errors'); setLevel('ALL'); },
          },
          {
            label: 'Warnings Today', value: summary?.todayWarnings ?? 0, icon: AlertTriangle,
            cls: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15',
            onClick: () => { handleSelectFolder('warnings'); setLevel('ALL'); },
          },
          {
            label: 'HTTP 5xx Today', value: summary?.http5xxToday ?? 0, icon: ShieldAlert,
            cls: 'text-rose-700 bg-rose-50 dark:bg-rose-500/15',
            onClick: () => { handleSelectFolder('http'); setStatusFilter('5xx'); },
          },
          {
            label: `Slow (>=${((summary?.slowRequestMs ?? 2000) / 1000).toFixed(0)}s)`, value: summary?.slowRequestsToday ?? 0, icon: Zap,
            cls: 'text-sky-600 bg-sky-50 dark:bg-sky-500/15',
            onClick: () => { handleSelectFolder('http'); setSlowOnly(true); },
          },
          {
            label: 'Disk Used', value: fmtBytes(summary?.totalSizeBytes), icon: HardDrive,
            cls: 'text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-200',
            onClick: undefined,
          },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            disabled={!card.onClick}
            onClick={card.onClick}
            className={`rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xs transition dark:border-slate-800 dark:bg-slate-900 ${
              card.onClick ? 'hover:border-indigo-300 hover:shadow-sm cursor-pointer' : 'cursor-default'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">{card.label}</p>
              <span className={`rounded-lg p-1.5 shrink-0 ${card.cls}`}><card.icon className="h-3.5 w-3.5" /></span>
            </div>
            <p className="mt-1.5 text-lg font-black text-slate-900 dark:text-white">{card.value}</p>
          </button>
        ))}
      </div>

      {/* Level Distribution Bar */}
      {levelBreakdownTotal > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-slate-700 dark:text-slate-200">Today&apos;s Log Level Distribution</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {['FATAL', 'ERROR', 'WARN', 'HTTP', 'INFO', 'DEBUG'].map((lvl) => {
                const count = summary?.levelBreakdown?.[lvl] ?? 0;
                const active = level === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => { setLevel(active ? 'ALL' : lvl); setPage(1); }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold cursor-pointer transition ${
                      active ? 'ring-2 ring-indigo-400 ' : ''
                    }${LEVEL_STYLES[lvl]}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${LEVEL_BAR_COLOR[lvl]}`} />
                    {lvl}: {count}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            {['FATAL', 'ERROR', 'WARN', 'HTTP', 'INFO', 'DEBUG'].map((lvl) => {
              const count = Number(summary?.levelBreakdown?.[lvl] || 0);
              if (!count) return null;
              const pct = Math.max(1.5, (count / levelBreakdownTotal) * 100);
              return <div key={lvl} className={`${LEVEL_BAR_COLOR[lvl]} h-full transition-all`} style={{ width: `${pct}%` }} title={`${lvl}: ${count}`} />;
            })}
          </div>
        </div>
      )}

      {/* Main Split: Folder Categories + Report Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-4 items-start">
        {/* Folder-Wise Categories Panel */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Module Folders ({folders.length})
            </span>
            <span className="text-[10px] font-mono text-slate-400">{summary?.totalFiles ?? 0} files</span>
          </div>

          {/* Mobile/Tablet dropdown + quick pills */}
          <div className="p-3 space-y-2 lg:hidden">
            <SearchableSelect
              value={selectedFolder}
              onChange={(e) => handleSelectFolder(e.target.value)}
              className="w-full text-xs font-semibold"
            >
              <option value="all">All Folders ({summary?.totalEntries ?? 0})</option>
              {folders.map((f) => (
                <option key={f.folder} value={f.folder}>
                  {(FOLDER_META[f.folder]?.label || f.folder)} ({f.totalEntries}{f.errorCount ? ` · ${f.errorCount}E` : ''})
                </option>
              ))}
            </SearchableSelect>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {['all', 'errors', 'warnings', 'security', 'http', 'database', 'production', 'hrm', 'crm', 'finance', 'sales'].map((k) => {
                const active = selectedFolder === k;
                const label = k === 'all' ? 'All' : (FOLDER_META[k]?.label || k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleSelectFolder(k)}
                    className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[10.5px] font-bold cursor-pointer ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Desktop categorized folder tree */}
          <div className="hidden lg:block">
            <div className="p-2 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
                <input
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                  placeholder="Filter folders..."
                  className="h-7 w-full rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-2 text-[11px] outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="max-h-[650px] overflow-y-auto">
              <button
                type="button"
                onClick={() => handleSelectFolder('all')}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs border-b border-slate-100 dark:border-slate-800 transition cursor-pointer ${
                  selectedFolder === 'all'
                    ? 'bg-indigo-50 text-indigo-700 font-bold border-l-2 border-l-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300'
                    : 'text-slate-700 hover:bg-slate-50 border-l-2 border-l-transparent dark:text-slate-300 dark:hover:bg-slate-800/50'
                }`}
              >
                <span className="flex items-center gap-2">
                  {selectedFolder === 'all' ? <FolderOpen className="h-4 w-4" /> : <Folder className="h-4 w-4 text-slate-400" />}
                  All Module Folders
                </span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {summary?.totalEntries ?? 0}
                </span>
              </button>

              {coreFolders.length > 0 && (
                <>
                  <p className="px-3 pt-2.5 pb-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400">
                    Core &amp; Security
                  </p>
                  <div className="divide-y divide-slate-50 dark:divide-slate-800/40">
                    {coreFolders.map(renderFolderButton)}
                  </div>
                </>
              )}

              {moduleFolders.length > 0 && (
                <>
                  <p className="px-3 pt-3 pb-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-400 border-t border-slate-100 dark:border-slate-800">
                    ERP Module Categories
                  </p>
                  <div className="divide-y divide-slate-50 dark:divide-slate-800/40 pb-2">
                    {moduleFolders.map(renderFolderButton)}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Panel: Advanced Filters + Responsive Viewer + Pagination */}
        <div className="space-y-3 min-w-0">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-2">
              <div className="relative xl:col-span-2">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search message, path, user, req ID..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <SearchableSelect value={level} onChange={(e) => { setLevel(e.target.value); setPage(1); }} className="h-9 text-xs font-semibold">
                <option value="ALL">All Levels</option>
                <option value="FATAL">FATAL</option>
                <option value="ERROR">ERROR</option>
                <option value="WARN">WARN</option>
                <option value="HTTP">HTTP</option>
                <option value="INFO">INFO</option>
                <option value="DEBUG">DEBUG</option>
              </SearchableSelect>

              <SearchableSelect value={method} onChange={(e) => { setMethod(e.target.value); setPage(1); }} className="h-9 text-xs font-semibold">
                <option value="ALL">All Methods</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </SearchableSelect>

              <SearchableSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} className="h-9 text-xs font-semibold">
                <option value="">All Status</option>
                <option value="2xx">2xx OK</option>
                <option value="4xx">4xx Client</option>
                <option value="5xx">5xx Server</option>
                <option value="401">401 Unauth</option>
                <option value="403">403 Forbidden</option>
                <option value="404">404 Not Found</option>
                <option value="500">500 Internal</option>
              </SearchableSelect>

              <SearchableSelect
                value={selectedFile}
                onChange={(e) => { setSelectedFile(e.target.value); setPage(1); }}
                className="h-9 text-xs font-semibold"
                disabled={!activeFolderObj?.files?.length}
              >
                <option value="">{activeFolderObj ? `All Files (${activeFolderObj.fileCount})` : 'Daily file...'}</option>
                {(activeFolderObj?.files || []).map((fi) => (
                  <option key={fi.name} value={fi.name}>{fi.name} ({fmtBytes(fi.sizeBytes)})</option>
                ))}
              </SearchableSelect>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => { setSlowOnly((v) => !v); setPage(1); }}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold cursor-pointer transition ${
                    slowOnly
                      ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Zap className="h-3 w-3" /> Slow Only
                </button>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <X className="h-3 w-3" /> Reset
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <SearchableSelect
                  value={String(limit)}
                  onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
                  className="h-7 w-24 text-[10.5px] font-semibold"
                >
                  <option value="10">10 / page</option>
                  <option value="25">25 / page</option>
                  <option value="50">50 / page</option>
                  <option value="100">100 / page</option>
                  <option value="200">200 / page</option>
                </SearchableSelect>
                <span className="text-[11px] font-semibold text-slate-500">
                  {logsPayload.total.toLocaleString()} log(s)
                </span>
                <button
                  type="button"
                  onClick={() => handleExport('log')}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[10.5px] font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  .log
                </button>
              </div>
            </div>
          </div>

          {/* Responsive Log Listing */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            {/* Active folder header strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 dark:border-slate-800 dark:bg-slate-800/40 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${FOLDER_META[selectedFolder]?.dot || 'bg-indigo-500'}`} />
                <span className="font-extrabold text-slate-800 dark:text-white truncate">
                  {selectedFolder === 'all' ? 'All Module Folders' : (FOLDER_META[selectedFolder]?.label || selectedFolder)}
                </span>
                {selectedFile && <span className="font-mono text-[10.5px] text-slate-500 truncate">/ {selectedFile}</span>}
              </div>
              <span className="text-[10.5px] text-slate-500">
                Page {page} of {logsPayload.totalPages || 1}
              </span>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-slate-500">
                <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                <span className="text-xs font-medium">Loading structured logs...</span>
              </div>
            ) : !logsPayload.items?.length ? (
              <div className="py-16 px-4 text-center space-y-1">
                <FileText className="mx-auto h-8 w-8 text-slate-300" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">No log entries match</p>
                <p className="text-xs text-slate-400">Try clearing filters or selecting another ERP module folder.</p>
              </div>
            ) : (
              <>
                {/* Mobile / Small Tablet Card List */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
                  {logsPayload.items.map((entry, idx) => {
                    const rowKey = `${entry.ts}-${entry._folder}-${idx}`;
                    const isExpanded = expandedKey === rowKey;
                    const statusCls = STATUS_BADGE(entry.statusCode);
                    const meta = FOLDER_META[entry.folder || entry._folder] || { dot: 'bg-slate-400' };
                    return (
                      <div key={rowKey} className="p-3 space-y-1.5">
                        <button
                          type="button"
                          onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                          className="w-full text-left space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5">
                              <span className={`inline-flex rounded border px-1.5 py-0.5 text-[9.5px] font-extrabold ${LEVEL_STYLES[entry.level] || LEVEL_STYLES.INFO}`}>
                                {entry.level}
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                                {entry.folder || entry._folder}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-slate-400">{fmtIstShort(entry.ts)}</span>
                          </div>
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-100 break-words">{entry.message}</p>
                          {(entry.path || entry.userName || entry.statusCode) && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              {entry.statusCode && (
                                <span className={`rounded px-1.5 py-0.5 font-mono font-bold ${statusCls}`}>{entry.statusCode}</span>
                              )}
                              {entry.durationMs !== undefined && (
                                <span className={`font-mono font-semibold ${entry.durationMs >= (summary?.slowRequestMs ?? 2000) ? 'text-rose-600' : ''}`}>
                                  {entry.durationMs}ms
                                </span>
                              )}
                              {entry.path && <span className="font-mono truncate max-w-[200px]">{entry.method} {entry.path}</span>}
                              {entry.userName && <span className="font-semibold text-indigo-600 dark:text-indigo-400">{entry.userName}</span>}
                            </div>
                          )}
                        </button>
                        {isExpanded && (
                          <div className="pt-2 space-y-2">
                            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                              <span className="font-mono truncate">{entry._folder}/{entry._file}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(entry, rowKey)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 font-bold cursor-pointer dark:border-slate-700"
                              >
                                {copiedKey === rowKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                Copy
                              </button>
                            </div>
                            <pre className="max-h-60 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-[10px] text-slate-100 whitespace-pre-wrap break-all">
                              {JSON.stringify(entry, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Structured Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 dark:bg-slate-800/70 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500 w-40">Time (IST)</th>
                        <th className="px-3 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500 w-20">Level</th>
                        <th className="px-3 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500 w-32">Category</th>
                        <th className="px-3 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Message / Endpoint</th>
                        <th className="px-3 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500 w-40">Actor</th>
                        <th className="px-3 py-2.5 text-right font-bold uppercase tracking-wider text-[10px] text-slate-500 w-28">Status / ms</th>
                        <th className="px-2 py-2.5 w-9" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {logsPayload.items.map((entry, idx) => {
                        const rowKey = `${entry.ts}-${entry._folder}-${idx}`;
                        const isExpanded = expandedKey === rowKey;
                        const statusCls = STATUS_BADGE(entry.statusCode);
                        const meta = FOLDER_META[entry.folder || entry._folder] || { dot: 'bg-slate-400' };
                        return (
                          <React.Fragment key={rowKey}>
                            <tr
                              onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="px-3 py-2.5 font-mono text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {fmtIstShort(entry.ts)}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span className={`inline-flex rounded border px-1.5 py-0.5 text-[9.5px] font-extrabold ${LEVEL_STYLES[entry.level] || LEVEL_STYLES.INFO}`}>
                                  {entry.level}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                                  {entry.folder || entry._folder}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 max-w-[400px]">
                                <p className="font-semibold text-slate-800 dark:text-slate-100 truncate">{entry.message}</p>
                                {entry.path && (
                                  <p className="font-mono text-[10px] text-slate-400 truncate">
                                    {entry.method} {entry.path}{entry.requestId ? ` · req:${entry.requestId}` : ''}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                {entry.userName ? (
                                  <div className="min-w-0">
                                    <p className="font-semibold text-slate-700 dark:text-slate-200 truncate">{entry.userName}</p>
                                    <p className="text-[10px] text-slate-400 truncate">{entry.userRole}</p>
                                  </div>
                                ) : (
                                  <span className="text-[10.5px] text-slate-400">System</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {entry.statusCode && (
                                    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${statusCls}`}>
                                      {entry.statusCode}
                                    </span>
                                  )}
                                  {entry.durationMs !== undefined && (
                                    <span className={`font-mono text-[10px] font-semibold ${entry.durationMs >= (summary?.slowRequestMs ?? 2000) ? 'text-rose-600' : 'text-slate-500'}`}>
                                      {entry.durationMs}ms
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-2 py-2.5 text-slate-400">
                                {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-slate-50/90 dark:bg-slate-950/60">
                                <td colSpan={7} className="px-4 py-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[10.5px] text-slate-500">
                                    <span className="font-mono">
                                      File: <strong>{entry._folder}/{entry._file}</strong> · UTC: {entry.ts}{entry.ip ? ` · IP: ${entry.ip}` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); handleCopy(entry, rowKey); }}
                                      className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                                    >
                                      {copiedKey === rowKey ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                                      {copiedKey === rowKey ? 'Copied' : 'Copy JSON'}
                                    </button>
                                  </div>
                                  <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-3 font-mono text-[10.5px] text-slate-100 whitespace-pre-wrap break-all dark:border-slate-800">
                                    {JSON.stringify(entry, null, 2)}
                                  </pre>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {logsPayload.total > 0 && (
              <div className="border-t border-slate-100 p-2.5 sm:p-3 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40">
                <Pagination
                  currentPage={page}
                  totalPages={logsPayload.totalPages || 1}
                  totalRecords={logsPayload.total}
                  pageSize={limit}
                  onPageChange={setPage}
                  onPageSizeChange={(n) => { setLimit(n); setPage(1); }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clear Logs Modal (MAIN_MASTER only) */}
      {clearModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-rose-600" /> Clear System Logs
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Removes selected log files from disk. Every clear action is audited in <code className="font-mono">logs/system/</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClearModal((m) => ({ ...m, open: false }))}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              {[
                { value: 'file', label: `Current file only (${selectedFolder}/${selectedFile || 'none'})`, disabled: !selectedFile || selectedFolder === 'all' },
                { value: 'folder', label: `Entire "${FOLDER_META[selectedFolder]?.label || selectedFolder}" folder`, disabled: selectedFolder === 'all' },
                { value: 'older', label: 'All log files older than N days' },
                { value: 'all', label: 'ALL log files across ALL folders' },
              ].map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-center gap-2 rounded-lg border p-2.5 cursor-pointer ${
                    opt.disabled ? 'opacity-40 cursor-not-allowed' : ''
                  } ${clearModal.mode === opt.value ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-500/10' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  <input
                    type="radio"
                    name="clearMode"
                    disabled={opt.disabled}
                    checked={clearModal.mode === opt.value}
                    onChange={() => setClearModal((m) => ({ ...m, mode: opt.value }))}
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-100">{opt.label}</span>
                </label>
              ))}

              {clearModal.mode === 'older' && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Older than</span>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={clearModal.olderThanDays}
                    onChange={(e) => setClearModal((m) => ({ ...m, olderThanDays: e.target.value }))}
                    className="w-20 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <span className="text-slate-500">day(s)</span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setClearModal((m) => ({ ...m, open: false }))}
                className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {clearing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
