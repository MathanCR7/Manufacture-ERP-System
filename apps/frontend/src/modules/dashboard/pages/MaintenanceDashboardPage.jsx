import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  Activity, AlertCircle, CalendarClock, CheckCircle2, Clock, ExternalLink,
  HardDrive, IndianRupee, Search, Shield, TrendingDown, Wrench,
} from 'lucide-react';
import { api } from '@/lib/axios';

const AUTO_REFRESH_MS = 30000;
const COLORS = ['#0A6ED1', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6', '#6366f1', '#ec4899'];

const fmtInrExact = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const n = Number(value);
  const abs = Math.abs(n);
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.004;
  return `${n < 0 ? '-' : ''}Rs ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(abs)}`;
};

const fmtDateIst = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
};

const getDueLabel = (dateVal) => {
  if (!dateVal) return { text: '—', cls: 'text-slate-400' };
  const days = Math.ceil((new Date(dateVal).getTime() - Date.now()) / 86400000);
  if (days <= 0) return { text: 'Overdue', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' };
  if (days <= 7) return { text: `${days}d left`, cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' };
  return { text: `${days}d left`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' };
};

function SimpleKpi({ title, value, sub, icon: Icon, accent = '#0A6ED1', loading = false }) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 sm:p-3.5 relative overflow-hidden min-w-0 hover:shadow-sm transition">
      <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: accent }} />
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
          {title}
        </span>
        <div className="p-1.5 rounded-lg shrink-0" style={{ background: `${accent}18` }}>
          <Icon className="w-3.5 h-3.5" style={{ color: accent }} />
        </div>
      </div>
      {loading ? (
        <div className="h-6 w-20 rounded bg-slate-100 dark:bg-slate-800 animate-pulse my-1" />
      ) : (
        <div className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums leading-tight truncate" title={String(value)}>
          {value}
        </div>
      )}
      {sub && (
        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1 truncate" title={sub}>
          {sub}
        </div>
      )}
    </div>
  );
}

function Panel({ title, sub, children }) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 min-w-0 shadow-xs">
      <div className="mb-3 pb-2 border-b border-slate-100 dark:border-slate-800">
        <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
        {sub && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'schedules', label: 'Service & Warranties' },
  { key: 'assets', label: 'All Assets' },
];

export default function MaintenanceDashboardPage() {
  const navigate = useNavigate();

  const [maintData, setMaintData] = useState(null);
  const [assetsList, setAssetsList] = useState([]);
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [activeTab, setActiveTab] = useState('overview');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);

  const applyResponses = useCallback((maintRes, assetsRes) => {
    if (maintRes.status === 'fulfilled') {
      setMaintData(maintRes.value?.data || {});
      setErrorMsg('');
      setLastUpdated(new Date());
    } else {
      setErrorMsg(maintRes.reason?.response?.data?.message || maintRes.reason?.message || 'Failed to load maintenance dashboard');
    }
    if (assetsRes.status === 'fulfilled') {
      const payload = assetsRes.value?.data;
      const rows = Array.isArray(payload) ? payload : (Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload?.assets) ? payload.assets : []));
      setAssetsList(rows);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const rid = ++reqIdRef.current;
    Promise.allSettled([
      api.get('/dashboard/maintenance'),
      api.get('/asset-management/assets'),
    ]).then(([maintRes, assetsRes]) => {
      if (cancelled || rid !== reqIdRef.current) return;
      applyResponses(maintRes, assetsRes);
    });
    return () => { cancelled = true; };
  }, [applyResponses]);

  const refreshSilent = useCallback(async () => {
    if (document.visibilityState === 'hidden' || inFlightRef.current) return;
    inFlightRef.current = true;
    const rid = ++reqIdRef.current;
    try {
      const [maintRes, assetsRes] = await Promise.allSettled([
        api.get('/dashboard/maintenance'),
        api.get('/asset-management/assets'),
      ]);
      if (rid !== reqIdRef.current) return;
      applyResponses(maintRes, assetsRes);
    } finally {
      inFlightRef.current = false;
    }
  }, [applyResponses]);

  useEffect(() => {
    const id = setInterval(refreshSilent, AUTO_REFRESH_MS);
    const onVis = () => { if (document.visibilityState === 'visible') refreshSilent(); };
    window.addEventListener('focus', onVis);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onVis);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refreshSilent]);

  const loading = !maintData;
  const d = maintData || {};
  const s = d.summary || {};

  const deptOptions = useMemo(() => {
    const set = new Set();
    (d.assetsByDept || []).forEach((x) => { if (x.department) set.add(x.department); });
    (d.budgets || []).forEach((b) => { if (b.department) set.add(b.department); });
    assetsList.forEach((a) => { if (a.department) set.add(a.department); });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [d.assetsByDept, d.budgets, assetsList]);

  const filteredAssetsByDept = useMemo(() => {
    const list = (d.assetsByDept || []).map((x) => ({
      department: x.department || 'Unassigned',
      count: Number(x.count || 0),
      value: Number(x.value || 0),
    }));
    if (selectedDept === 'ALL') return list.sort((a, b) => b.value - a.value);
    return list.filter((x) => x.department === selectedDept);
  }, [d.assetsByDept, selectedDept]);

  const filteredBudgets = useMemo(() => {
    const list = d.budgets || [];
    if (selectedDept === 'ALL') return list;
    return list.filter((b) => b.department === selectedDept);
  }, [d.budgets, selectedDept]);

  const categoryData = useMemo(
    () => (d.assetsByCategory || []).map((c) => ({
      name: c.category || 'Other',
      count: Number(c.count || 0),
      value: Number(c.value || 0),
    })).sort((a, b) => b.value - a.value),
    [d.assetsByCategory]
  );

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assetsList.filter((a) => {
      if (selectedDept !== 'ALL' && (a.department || 'Unassigned') !== selectedDept) return false;
      if (!q) return true;
      return [a.assetId, a.assetName, a.category, a.department, a.location, a.status]
        .some((f) => String(f || '').toLowerCase().includes(q));
    });
  }, [assetsList, selectedDept, search]);

  const budgetOverruns = (d.budgets || []).filter((b) => Number(b.utilized || 0) > Number(b.allocated || 0));
  const timeStr = lastUpdated
    ? new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(lastUpdated)
    : null;

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 flex flex-col bg-slate-50 dark:bg-slate-950 h-[calc(100vh-4rem)] supports-[height:100dvh]:h-[calc(100dvh-4rem)] overflow-hidden">
      {/* Slim Pinned Top Bar */}
      <div className="shrink-0 px-3 sm:px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Maintenance &amp; Assets
          </h1>
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            aria-label="Filter by department"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Departments</option>
            {deptOptions.map((dept) => (
              <option key={dept} value={dept}>{dept}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {timeStr && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <Clock className="w-3 h-3 text-slate-400" />
              <span>Live · {timeStr} IST</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => navigate('/asset-management')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <span>Asset Console</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-3">
        {errorMsg && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 6 Easy-to-Scan KPI Cards (Exact INR — NO K/L/Cr) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <SimpleKpi
            title="Total Assets"
            value={loading ? '—' : String(s.totalAssets || 0)}
            sub={`${s.activeAssets || 0} active`}
            icon={HardDrive}
            accent="#0A6ED1"
            loading={loading}
          />
          <SimpleKpi
            title="In Maintenance"
            value={loading ? '—' : String(s.inMaintenanceAssets || 0)}
            sub="Under repair / service"
            icon={Wrench}
            accent="#f59e0b"
            loading={loading}
          />
          <SimpleKpi
            title="Asset Availability"
            value={loading ? '—' : `${s.availability ?? 0}%`}
            sub={`${s.downtime ?? 0}% inactive / repair`}
            icon={Activity}
            accent="#10b981"
            loading={loading}
          />
          <SimpleKpi
            title="Asset Value"
            value={loading ? '—' : fmtInrExact(s.totalAssetValue)}
            sub={`Book: ${fmtInrExact(s.currentBookValue)}`}
            icon={IndianRupee}
            accent="#6366f1"
            loading={loading}
          />
          <SimpleKpi
            title="Depreciation"
            value={loading ? '—' : fmtInrExact(s.totalDepreciation)}
            sub={`Monthly: ${fmtInrExact(s.monthlyDepreciation)}`}
            icon={TrendingDown}
            accent="#8b5cf6"
            loading={loading}
          />
          <SimpleKpi
            title="Asset PO (Month)"
            value={loading ? '—' : fmtInrExact(s.maintenanceCostMonth)}
            sub="CapEx POs this month"
            icon={Shield}
            accent="#ec4899"
            loading={loading}
          />
        </div>

        {/* Simple Status Strip */}
        {!loading && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-bold text-slate-800 dark:text-slate-100">Quick Status:</span>
            <span className={`px-2 py-0.5 rounded-full border ${
              (d.upcomingMaintenance || []).length > 0
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
            }`}>
              {(d.upcomingMaintenance || []).length} service due in 7 days
            </span>
            <span className={`px-2 py-0.5 rounded-full border ${
              (d.warrantyExpiring || []).length > 0
                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
            }`}>
              {(d.warrantyExpiring || []).length} warranty expiring in 30 days
            </span>
            {budgetOverruns.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                {budgetOverruns.length} department budget overrun(s)
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Machine downtime &amp; OEE: No data yet
            </span>
          </div>
        )}

        {/* 3 Simple Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
          {TABS.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={`px-3 py-2 text-xs font-bold whitespace-nowrap rounded-t-lg border-b-2 transition cursor-pointer shrink-0 ${
                  active
                    ? 'border-[#0A6ED1] text-[#0A6ED1] bg-white dark:bg-slate-900'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="space-y-3 pb-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <Panel title="Assets by Category" sub="Share of capitalized asset value (exact INR)">
                {categoryData.length === 0 && !loading ? (
                  <p className="py-10 text-center text-xs text-slate-400">No assets found</p>
                ) : (
                  <>
                    <div className="h-[190px]">
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <PieChart>
                          <Pie
                            data={categoryData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={44}
                            outerRadius={76}
                            paddingAngle={2}
                            isAnimationActive={false}
                          >
                            {categoryData.map((_, i) => (
                              <Cell key={i} fill={COLORS[i % COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v) => fmtInrExact(v)} />
                          <Legend wrapperStyle={{ fontSize: 11 }} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 mt-2">
                      {categoryData.map((c, i) => (
                        <div key={c.name} className="flex items-center justify-between text-xs gap-2">
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
                            <span className="text-slate-600 dark:text-slate-300 truncate">{c.name} ({c.count})</span>
                          </span>
                          <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums shrink-0">
                            {fmtInrExact(c.value)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Panel>

              <Panel title="Assets by Department" sub="Capitalized value across plant departments">
                {filteredAssetsByDept.length === 0 && !loading ? (
                  <p className="py-10 text-center text-xs text-slate-400">No department data</p>
                ) : (
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={filteredAssetsByDept} layout="vertical" margin={{ top: 4, right: 16, left: 6, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={(v) => fmtInrExact(v).replace('Rs ', '')} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="department" width={95} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(v) => [fmtInrExact(v), 'Asset Value']} />
                        <Bar dataKey="value" fill="#0A6ED1" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Panel>
            </div>

            <Panel title="Department CapEx Budgets" sub="Allocated vs utilized budget for Asset POs">
              {filteredBudgets.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No budget records</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredBudgets.map((b) => {
                    const allocated = Number(b.allocated || 0);
                    const utilized = Number(b.utilized || 0);
                    const pct = allocated > 0 ? Math.min(100, Math.round((utilized / allocated) * 100)) : 0;
                    const over = utilized > allocated;
                    return (
                      <div key={b.id || b.department} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-bold text-slate-800 dark:text-slate-100">{b.department}</span>
                          <span className={`font-bold tabular-nums ${over ? 'text-rose-600' : 'text-[#0A6ED1]'}`}>{pct}%</span>
                        </div>
                        <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden mb-1.5">
                          <div
                            className={`h-full rounded-full ${over ? 'bg-rose-500' : 'bg-[#0A6ED1]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>Used: {fmtInrExact(utilized)}</span>
                          <span>Budget: {fmtInrExact(allocated)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>
        )}

        {/* SCHEDULES & WARRANTIES TAB */}
        {activeTab === 'schedules' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pb-4">
            <Panel title="Upcoming Maintenance (Next 7 Days)" sub="Scheduled preventive maintenance due soon">
              {(d.upcomingMaintenance || []).length === 0 ? (
                <div className="py-8 text-center text-xs text-emerald-600 flex flex-col items-center gap-1">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>No maintenance due in the next 7 days</span>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2 font-bold">Asset</th>
                        <th className="px-3 py-2 font-bold">Location</th>
                        <th className="px-3 py-2 font-bold">Service Date</th>
                        <th className="px-3 py-2 font-bold text-right">Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {d.upcomingMaintenance.map((a) => {
                        const due = getDueLabel(a.nextMaintenance);
                        return (
                          <tr key={a.id}>
                            <td className="px-3 py-2">
                              <div className="font-bold text-[#0A6ED1]">{a.assetId}</div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">{a.assetName}</div>
                            </td>
                            <td className="px-3 py-2 text-slate-500">{a.location || '—'}</td>
                            <td className="px-3 py-2 tabular-nums">{fmtDateIst(a.nextMaintenance)}</td>
                            <td className="px-3 py-2 text-right">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${due.cls}`}>
                                {due.text}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title="Warranties Expiring (Next 30 Days)" sub="Plan renewals before coverage ends">
              {(d.warrantyExpiring || []).length === 0 ? (
                <div className="py-8 text-center text-xs text-emerald-600 flex flex-col items-center gap-1">
                  <CalendarClock className="w-5 h-5" />
                  <span>No warranties expiring in the next 30 days</span>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2 font-bold">Asset</th>
                        <th className="px-3 py-2 font-bold">Department</th>
                        <th className="px-3 py-2 font-bold">Expiry</th>
                        <th className="px-3 py-2 font-bold text-right">Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {d.warrantyExpiring.map((a, i) => {
                        const due = getDueLabel(a.warrantyExpiry);
                        return (
                          <tr key={`${a.assetId}-${i}`}>
                            <td className="px-3 py-2">
                              <div className="font-bold text-[#0A6ED1]">{a.assetId}</div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">{a.assetName}</div>
                            </td>
                            <td className="px-3 py-2 text-slate-500">{a.department || '—'}</td>
                            <td className="px-3 py-2 tabular-nums">{fmtDateIst(a.warrantyExpiry)}</td>
                            <td className="px-3 py-2 text-right">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${due.cls}`}>
                                {due.text}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        )}

        {/* ALL ASSETS TAB */}
        {activeTab === 'assets' && (
          <div className="pb-4">
            <Panel title={`Asset Register (${filteredAssets.length})`} sub="Click any asset row to open Asset Management">
              <div className="relative w-full sm:w-72 mb-3">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search ID, name, category, location..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:border-[#0A6ED1] focus:outline-none"
                />
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-bold">Asset ID</th>
                      <th className="px-3 py-2 font-bold">Name</th>
                      <th className="px-3 py-2 font-bold">Category</th>
                      <th className="px-3 py-2 font-bold">Department</th>
                      <th className="px-3 py-2 font-bold">Location</th>
                      <th className="px-3 py-2 font-bold">Status</th>
                      <th className="px-3 py-2 font-bold text-right">Asset Value</th>
                      <th className="px-3 py-2 font-bold">Next Service</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredAssets.length === 0 ? (
                      <tr><td colSpan={8} className="py-8 text-center text-slate-400">No assets found</td></tr>
                    ) : (
                      filteredAssets.map((a) => (
                        <tr
                          key={a.id || a.assetId}
                          onClick={() => navigate(`/asset-management?search=${encodeURIComponent(a.assetId || a.assetName || '')}`)}
                          className="hover:bg-blue-50/50 dark:hover:bg-blue-950/20 cursor-pointer"
                        >
                          <td className="px-3 py-2 font-bold text-[#0A6ED1] whitespace-nowrap">{a.assetId || '—'}</td>
                          <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">{a.assetName || '—'}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">{a.category || '—'}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">{a.department || '—'}</td>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{a.location || '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              a.status === 'Active'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                            }`}>
                              {a.status || 'Unknown'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-bold tabular-nums whitespace-nowrap">
                            {fmtInrExact(a.capitalizedCost ?? a.purchaseCost ?? 0)}
                          </td>
                          <td className="px-3 py-2 tabular-nums whitespace-nowrap">{fmtDateIst(a.nextMaintenance)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        )}
      </div>
    </div>
  );
}
