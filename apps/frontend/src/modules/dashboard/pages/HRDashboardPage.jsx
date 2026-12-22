import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  Activity, AlertCircle, CheckCircle2, Clock, FileCheck2, IndianRupee,
  Search, Shield, Smartphone, UserCheck, Users, UserX,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import SearchableSelect from '@/components/ui/SearchableSelect';

const AUTO_REFRESH_MS = 30000;
const EXEC_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'ADMIN'];
const DIRECTORY_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF', 'ADMIN'];
const COLORS = ['#0A6ED1', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6', '#6366f1', '#ec4899'];

const ROLE_COLORS = {
  MAIN_MASTER: '#0A6ED1',
  ADMIN: '#4f46e5',
  SUPERVISOR: '#8b5cf6',
  PURCHASE_ACCOUNTANT: '#10b981',
  MATERIALS_RECEIVER: '#0ea5e9',
  LAB_ASSISTANT: '#f59e0b',
  PRODUCTION_STAFF: '#ec4899',
  SALES_TEAM: '#14b8a6',
  DELIVERY_STAFF: '#6366f1',
};

const formatRole = (role) =>
  String(role || 'Unknown')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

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

const fmtDuration = (secs) => {
  if (!secs || Number(secs) <= 0) return '—';
  const s = Math.floor(Number(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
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

const fmtDateTimeIst = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(d);
};

const hasValue = (v) => v !== null && v !== undefined && String(v).trim() !== '';

function SimpleKpi({ title, value, sub, icon: Icon, accent = '#0A6ED1', loading = false, tooltip }) {
  return (
    <div
      title={tooltip}
      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3 sm:p-3.5 relative overflow-hidden min-w-0 hover:shadow-sm transition"
    >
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
        <div className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums leading-tight truncate">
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

function ProgressRow({ label, count, total, color = '#0A6ED1' }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1 gap-2">
        <span className="text-slate-700 dark:text-slate-300 font-medium truncate">{label}</span>
        <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
          {count} / {total} ({pct}%)
        </span>
      </div>
      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'team', label: 'Workforce & Attendance' },
  { key: 'sessions', label: 'Login Activity' },
];

export default function HRDashboardPage() {
  const userRole = useAuthStore((s) => s.user?.role || '');
  const canUseExecHr = EXEC_ROLES.includes(userRole);
  const canViewDirectory = DIRECTORY_ROLES.includes(userRole);

  const [hrData, setHrData] = useState(null);
  const [execHr, setExecHr] = useState(null);
  const [directory, setDirectory] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [selectedRole, setSelectedRole] = useState('ALL');
  const [activeTab, setActiveTab] = useState('overview');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  const reqIdRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    api.get('/attendance/users')
      .then((res) => setUsers(Array.isArray(res.data) ? res.data : []))
      .catch(() => setUsers([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const rid = ++reqIdRef.current;
    const params = selectedUser ? { userId: selectedUser } : {};

    Promise.allSettled([
      api.get('/dashboard/hr', { params }),
      canUseExecHr ? api.get('/dashboard/executive/hr', { params: { preset: 'all_time' } }) : Promise.resolve({ skipped: true }),
      canViewDirectory ? api.get('/users') : Promise.resolve({ skipped: true }),
    ]).then(([hrRes, execRes, dirRes]) => {
      if (cancelled || rid !== reqIdRef.current) return;
      if (hrRes.status === 'fulfilled') {
        setHrData(hrRes.value?.data || {});
        setErrorMsg('');
        setLastUpdated(new Date());
      } else {
        setErrorMsg(hrRes.reason?.response?.data?.message || hrRes.reason?.message || 'Failed to load HR dashboard');
      }
      if (execRes.status === 'fulfilled' && !execRes.value?.skipped) {
        setExecHr(execRes.value?.data || null);
      }
      if (dirRes.status === 'fulfilled' && !dirRes.value?.skipped) {
        const list = Array.isArray(dirRes.value?.data) ? dirRes.value.data : [];
        setDirectory(list);
      }
    });

    return () => { cancelled = true; };
  }, [selectedUser, canUseExecHr, canViewDirectory]);

  const refreshSilent = useCallback(async () => {
    if (document.visibilityState === 'hidden' || inFlightRef.current) return;
    inFlightRef.current = true;
    const rid = ++reqIdRef.current;
    try {
      const params = selectedUser ? { userId: selectedUser } : {};
      const [hrRes, execRes, dirRes] = await Promise.allSettled([
        api.get('/dashboard/hr', { params }),
        canUseExecHr ? api.get('/dashboard/executive/hr', { params: { preset: 'all_time' } }) : Promise.resolve({ skipped: true }),
        canViewDirectory ? api.get('/users') : Promise.resolve({ skipped: true }),
      ]);
      if (rid !== reqIdRef.current) return;
      if (hrRes.status === 'fulfilled') {
        setHrData(hrRes.value?.data || {});
        setLastUpdated(new Date());
      }
      if (execRes.status === 'fulfilled' && !execRes.value?.skipped) {
        setExecHr(execRes.value?.data || null);
      }
      if (dirRes.status === 'fulfilled' && !dirRes.value?.skipped) {
        setDirectory(Array.isArray(dirRes.value?.data) ? dirRes.value.data : []);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [selectedUser, canUseExecHr, canViewDirectory]);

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

  const loading = !hrData;
  const d = hrData || {};
  const att = d.attendance || {};
  const paySummary = execHr?.paySummary || null;
  const totalDaysLogged = (d.userStats || []).reduce((s, u) => s + Number(u.daysPresent || 0), 0);
  const overtimeVal = execHr?.metrics?.overtimeHours?.value;

  const dirById = useMemo(() => {
    const map = new Map();
    directory.forEach((u) => map.set(u.id, u));
    return map;
  }, [directory]);

  const scopedDirectory = useMemo(() => {
    if (!selectedUser) return directory;
    return directory.filter((u) => u.id === selectedUser);
  }, [directory, selectedUser]);

  // Compliance & onboarding completion counts (boolean checks only — never exposes raw IDs/numbers)
  const compliance = useMemo(() => {
    const total = scopedDirectory.length;
    const count = (fn) => scopedDirectory.filter(fn).length;
    return {
      total,
      appAccess: count((u) => u.hasAppAccess !== false),
      doj: count((u) => hasValue(u.doj)),
      contact: count((u) => hasValue(u.contactNo)),
      aadhar: count((u) => hasValue(u.aadhar)),
      pan: count((u) => hasValue(u.pan)),
      bank: count((u) => hasValue(u.bankAccountNo)),
      epfo: count((u) => hasValue(u.epfoNo)),
      esi: count((u) => hasValue(u.esiNo)),
      allCoreDocs: count((u) => hasValue(u.aadhar) && hasValue(u.pan) && hasValue(u.bankAccountNo)),
    };
  }, [scopedDirectory]);

  const genderBreakdown = useMemo(() => {
    const map = {};
    scopedDirectory.forEach((u) => {
      const g = hasValue(u.gender) ? String(u.gender).trim() : 'Not set';
      map[g] = (map[g] || 0) + 1;
    });
    return Object.entries(map)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [scopedDirectory]);

  const rolePieData = useMemo(
    () => (d.roleDistribution || []).map((r) => ({
      name: formatRole(r.role),
      role: r.role,
      value: Number(r.count || 0),
    })).sort((a, b) => b.value - a.value),
    [d.roleDistribution]
  );

  const roleOptions = useMemo(
    () => [...new Set((d.userStats || []).map((u) => u.role).filter(Boolean))].sort(),
    [d.userStats]
  );

  const mergedTeam = useMemo(() => {
    const stats = d.userStats || [];
    const list = stats.map((u) => {
      const prof = dirById.get(u.id) || {};
      const docsDone = [hasValue(prof.aadhar), hasValue(prof.pan), hasValue(prof.bankAccountNo)].filter(Boolean).length;
      return {
        ...u,
        empId: prof.empId || '—',
        doj: prof.doj || null,
        contactNo: prof.contactNo || '—',
        workingHours: prof.workingHours ?? null,
        hasAppAccess: prof.hasAppAccess !== false,
        hasProfile: Boolean(dirById.has(u.id)),
        docsDone,
      };
    });
    return list.sort((a, b) => Number(b.daysPresent || 0) - Number(a.daysPresent || 0));
  }, [d.userStats, dirById]);

  const filteredTeam = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedTeam.filter((u) => {
      if (selectedRole !== 'ALL' && u.role !== selectedRole) return false;
      if (!q) return true;
      return [u.name, u.empId, formatRole(u.role), u.contactNo]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [mergedTeam, selectedRole, search]);

  const sessions = useMemo(() => d.recentSessions || [], [d.recentSessions]);
  const openSessionsCount = useMemo(() => sessions.filter((s) => !s.logoutAt).length, [sessions]);
  const distinctSessionUsers = useMemo(() => new Set(sessions.map((s) => s.name).filter(Boolean)).size, [sessions]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) =>
      String(s.name || '').toLowerCase().includes(q) ||
      formatRole(s.role).toLowerCase().includes(q)
    );
  }, [sessions, search]);

  const timeStr = lastUpdated
    ? new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).format(lastUpdated)
    : null;

  return (
    <div className="-m-4 sm:-m-6 lg:-m-8 flex flex-col bg-slate-50 dark:bg-slate-950 h-[calc(100vh-4rem)] supports-[height:100dvh]:h-[calc(100dvh-4rem)] overflow-hidden">
      {/* Slim Pinned Top Bar */}
      <div className="shrink-0 px-3 sm:px-5 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 whitespace-nowrap">
            HR Workforce Dashboard
          </h1>
          <SearchableSelect
            value={selectedUser}
            onChange={(e) => setSelectedUser(e.target.value)}
            aria-label="Filter by employee"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer max-w-[230px]"
          >
            <option value="">All Team Members</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({formatRole(u.role)})
              </option>
            ))}
          </SearchableSelect>
        </div>

        {timeStr && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <Clock className="w-3 h-3 text-slate-400" />
            <span>Live · {timeStr} IST</span>
          </span>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 py-3 space-y-3">
        {errorMsg && (
          <div className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 8 Simple Workforce KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          <SimpleKpi title="Total Team" value={loading ? '—' : String(d.totalEmployees || 0)} sub={`${d.activeEmployees || 0} active`} icon={Users} accent="#0A6ED1" loading={loading} />
          <SimpleKpi title="App Access" value={compliance.total > 0 ? String(compliance.appAccess) : '—'} sub={compliance.total > 0 ? `of ${compliance.total} enabled` : 'Directory restricted'} icon={Smartphone} accent="#0ea5e9" loading={loading} />
          <SimpleKpi title="Present Today" value={loading ? '—' : String(att.todayPresent || 0)} sub="Checked in today" icon={UserCheck} accent="#10b981" loading={loading} />
          <SimpleKpi title="Checked Out" value={loading ? '—' : String(att.todayOut || 0)} sub="Checked out today" icon={UserX} accent="#f59e0b" loading={loading} />
          <SimpleKpi title="Attendance %" value={loading ? '—' : (totalDaysLogged > 0 ? `${att.attendanceRate}%` : 'No data yet')} sub={totalDaysLogged > 0 ? `${att.absenteeismRate}% absent` : '0 check-ins this mo.'} icon={Activity} accent="#6366f1" loading={loading} />
          <SimpleKpi title="Overtime Hrs" value={overtimeVal !== null && overtimeVal !== undefined ? `${overtimeVal}h` : 'No data yet'} sub="Labour logs" icon={Clock} accent="#14b8a6" loading={loading} />
          <SimpleKpi title="Docs Ready" value={compliance.total > 0 ? `${compliance.allCoreDocs}/${compliance.total}` : '—'} sub="Aadhaar + PAN + Bank" icon={FileCheck2} accent="#ec4899" loading={loading} />
          <SimpleKpi
            title="Monthly Payroll"
            value={paySummary && !paySummary.restricted ? fmtInrExact(paySummary.totalMonthlyGrossPay) : (canUseExecHr ? 'Restricted' : 'Admin only')}
            sub={paySummary && !paySummary.restricted ? `CTC: ${fmtInrExact(paySummary.totalYearlyCtc)}` : 'Admin / Master only'}
            icon={IndianRupee}
            accent="#8b5cf6"
            loading={loading}
            tooltip="Compensation data is restricted by the server to MAIN_MASTER / ADMIN roles."
          />
        </div>

        {/* Simple Notes Strip */}
        {!loading && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-bold text-slate-800 dark:text-slate-100">Quick Notes:</span>
            {totalDaysLogged === 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                No attendance check-ins logged this month
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Overtime logs: {overtimeVal !== null && overtimeVal !== undefined ? 'Active' : 'No data yet'}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Safety incidents: Not tracked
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
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              <div className="lg:col-span-2">
                <Panel title="Weekly Attendance (Last 7 Days)" sub="Daily present vs absent employees">
                  <div className="h-[250px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={Array.isArray(d.weeklyAttendance) ? d.weeklyAttendance : []} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                        <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="present" name="Present" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                        <Bar dataKey="absent" name="Absent" fill="#fca5a5" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              </div>

              <Panel title="Team by Role" sub={`${d.totalEmployees || 0} employees across ${rolePieData.length} roles`}>
                {rolePieData.length === 0 && !loading ? (
                  <p className="py-10 text-center text-xs text-slate-400">No data yet</p>
                ) : (
                  <>
                    <div className="h-[160px]">
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <PieChart>
                          <Pie data={rolePieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={36} outerRadius={64} paddingAngle={2} isAnimationActive={false}>
                            {rolePieData.map((r, i) => (
                              <Cell key={r.role} fill={ROLE_COLORS[r.role] || COLORS[i % COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v) => [`${v} staff`, 'Count']} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-1.5 mt-2">
                      {rolePieData.map((r, i) => {
                        const pct = d.totalEmployees > 0 ? Math.round((r.value / d.totalEmployees) * 100) : 0;
                        const color = ROLE_COLORS[r.role] || COLORS[i % COLORS.length];
                        return (
                          <div key={r.role} className="flex items-center justify-between text-xs gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
                              <span className="text-slate-600 dark:text-slate-300 truncate">{r.name}</span>
                            </span>
                            <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums shrink-0">{r.value} ({pct}%)</span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </Panel>
            </div>

            {compliance.total > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <Panel title="Onboarding & KYC Completeness" sub="Counts only — no sensitive document numbers shown">
                  <div className="space-y-2.5">
                    <ProgressRow label="Date of Joining (DOJ)" count={compliance.doj} total={compliance.total} color="#0A6ED1" />
                    <ProgressRow label="Phone / Contact No" count={compliance.contact} total={compliance.total} color="#0ea5e9" />
                    <ProgressRow label="Aadhaar Uploaded" count={compliance.aadhar} total={compliance.total} color="#10b981" />
                    <ProgressRow label="PAN Uploaded" count={compliance.pan} total={compliance.total} color="#6366f1" />
                    <ProgressRow label="Bank Details" count={compliance.bank} total={compliance.total} color="#8b5cf6" />
                    <ProgressRow label="EPFO Registered" count={compliance.epfo} total={compliance.total} color="#f59e0b" />
                    <ProgressRow label="ESI Registered" count={compliance.esi} total={compliance.total} color="#ec4899" />
                  </div>
                </Panel>

                <Panel title="Workforce Gender Split" sub="From active employee profiles">
                  <div className="h-[220px]">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <BarChart data={genderBreakdown} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(v) => [`${v} staff`, 'Count']} />
                        <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                          {genderBreakdown.map((g, i) => (
                            <Cell key={g.name} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Panel>
              </div>
            )}
          </div>
        )}

        {/* WORKFORCE & ATTENDANCE TAB */}
        {activeTab === 'team' && (
          <div className="pb-4">
            <Panel title={`Workforce Directory (${filteredTeam.length})`} sub="Employee profile status & monthly attendance (shows '—' when 0 check-ins)">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, emp ID, role..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:border-[#0A6ED1] focus:outline-none"
                  />
                </div>
                <SearchableSelect
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="ALL">All Roles</option>
                  {roleOptions.map((r) => (
                    <option key={r} value={r}>{formatRole(r)}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-bold whitespace-nowrap">Emp ID</th>
                      <th className="px-3 py-2 font-bold whitespace-nowrap">Employee</th>
                      <th className="px-3 py-2 font-bold whitespace-nowrap">Role</th>
                      <th className="px-3 py-2 font-bold whitespace-nowrap">Joined</th>
                      <th className="px-3 py-2 font-bold whitespace-nowrap">Contact</th>
                      <th className="px-3 py-2 font-bold whitespace-nowrap">App Access</th>
                      <th className="px-3 py-2 font-bold text-right whitespace-nowrap">Docs</th>
                      <th className="px-3 py-2 font-bold text-right whitespace-nowrap">Days Present</th>
                      <th className="px-3 py-2 font-bold text-right whitespace-nowrap">Avg Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredTeam.length === 0 ? (
                      <tr><td colSpan={9} className="py-8 text-center text-slate-400">No employees found</td></tr>
                    ) : (
                      filteredTeam.map((u) => {
                        const color = ROLE_COLORS[u.role] || '#0A6ED1';
                        const days = Number(u.daysPresent || 0);
                        return (
                          <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2 font-semibold text-[#0A6ED1] whitespace-nowrap">{u.empId}</td>
                            <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">{u.name}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold" style={{ background: `${color}18`, color }}>
                                {formatRole(u.role)}
                              </span>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtDateIst(u.doj)}</td>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">{u.contactNo}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {u.hasProfile ? (
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  u.hasAppAccess
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                }`}>
                                  <CheckCircle2 className="w-3 h-3" />
                                  {u.hasAppAccess ? 'Enabled' : 'Disabled'}
                                </span>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                              {u.hasProfile ? (
                                <span className={`font-bold ${u.docsDone === 3 ? 'text-emerald-600' : 'text-amber-600'}`}>
                                  {u.docsDone}/3
                                </span>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{days}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                              {days > 0 ? `${u.avgHours}h` : '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        )}

        {/* LOGIN ACTIVITY TAB */}
        {activeTab === 'sessions' && (
          <div className="space-y-3 pb-4">
            <div className="grid grid-cols-3 gap-2.5">
              <SimpleKpi title="Recent Sessions" value={String(sessions.length)} sub="Latest login entries" icon={Activity} accent="#0A6ED1" />
              <SimpleKpi title="Open / Active" value={String(openSessionsCount)} sub="No logout recorded" icon={UserCheck} accent="#10b981" />
              <SimpleKpi title="Distinct Users" value={String(distinctSessionUsers)} sub="Logged in recently" icon={Users} accent="#8b5cf6" />
            </div>

            <Panel title="Recent Login Activity" sub="Latest ERP login and logout sessions (IST)">
              <div className="relative w-full sm:w-64 mb-3">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search user or role..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:border-[#0A6ED1] focus:outline-none"
                />
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-bold">User</th>
                      <th className="px-3 py-2 font-bold">Role</th>
                      <th className="px-3 py-2 font-bold">Login Time</th>
                      <th className="px-3 py-2 font-bold">Logout Time</th>
                      <th className="px-3 py-2 font-bold text-right">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {filteredSessions.length === 0 ? (
                      <tr><td colSpan={5} className="py-8 text-center text-slate-400">No login sessions yet</td></tr>
                    ) : (
                      filteredSessions.map((s, i) => {
                        const color = ROLE_COLORS[s.role] || '#0A6ED1';
                        return (
                          <tr key={`${s.name}-${s.loginAt}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 whitespace-nowrap">
                              <Shield className="w-3.5 h-3.5 shrink-0" style={{ color }} />
                              <span>{s.name}</span>
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">{formatRole(s.role)}</td>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtDateTimeIst(s.loginAt)}</td>
                            <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                              {s.logoutAt ? fmtDateTimeIst(s.logoutAt) : (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                                  Active / Open
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                              {fmtDuration(s.duration)}
                            </td>
                          </tr>
                        );
                      })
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
