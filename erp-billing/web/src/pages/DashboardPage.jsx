import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Users,
  UserCheck,
  UserX,
  CalendarClock,
  TrendingUp,
  AlertTriangle,
  Server,
  Download,
  Search,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  LabelList,
} from 'recharts';
import { api, getApiError } from '../lib/api';
import { downloadCsv, formatDate, formatINR } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { SearchableSelect } from '../components/SearchableSelect';
import { Pagination } from '../components/Pagination';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeContext';

export function DashboardPage() {
  const { isDark } = useTheme();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatus, setReportStatus] = useState('');
  const [reportCompany, setReportCompany] = useState('');
  const [reportPage, setReportPage] = useState(1);
  const [reportPageSize, setReportPageSize] = useState(10);
  const { showToast } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/dashboard');
      setData(res.data);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load dashboard'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filteredReport = useMemo(() => {
    const rows = data?.userReport || [];
    const q = reportSearch.trim().toLowerCase();
    return rows.filter((u) => {
      if (reportStatus && u.status !== reportStatus) return false;
      if (reportCompany && u.companyId !== reportCompany) return false;
      if (q) {
        const hay = [
          u.fullName,
          u.email,
          u.companyName,
          ...(u.erpRoles || []).map((r) => `${r.erpName} ${r.roleName} ${r.externalUserId}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, reportSearch, reportStatus, reportCompany]);

  const handleExportCsv = () => {
    const headers = [
      'Name',
      'Email',
      'Company',
      'ERP & Role',
      'Status',
      'Inactive From (IST)',
      'Billing Cycle',
      'Charge Per Cycle (INR)',
    ];
    const rows = filteredReport.map((u) => [
      u.fullName,
      u.email,
      u.companyName,
      (u.erpRoles || []).map((r) => `${r.erpName}: ${r.roleName} (ID:${r.externalUserId})`).join(' | '),
      u.status,
      u.inactiveFrom || '',
      u.billingCycle,
      (Number(u.cycleChargePaise || 0) / 100).toFixed(2),
    ]);
    downloadCsv(`erp-billing-users-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    showToast(`Exported ${rows.length} user(s) to CSV`);
  };

  if (loading && !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="card h-28 animate-pulse bg-slate-100" />
        ))}
      </div>
    );
  }

  const kpis = data?.kpis || {};
  const chartData = (data?.collectionSeries || []).map((row) => ({
    month: row.month,
    Billed: Number((row.billedPaise / 100).toFixed(2)),
    Collected: Number((row.collectedPaise / 100).toFixed(2)),
  }));
  const maxChartValue = chartData.reduce((m, r) => Math.max(m, r.Billed, r.Collected), 0);
  const formatYAxis = (v) => {
    const n = Number(v || 0);
    if (n === 0) return '₹0';
    if (n >= 1000) {
      const k = n / 1000;
      return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return `₹${n}`;
  };

  const erpData = data?.usersPerErp || [];

  const kpiCards = [
    {
      title: 'Companies',
      value: kpis.totalCompanies ?? 0,
      sub: `${kpis.activeCompanies ?? 0} active • ${kpis.suspendedCompanies ?? 0} suspended`,
      icon: Building2,
      tone: 'bg-blue-50 text-brand-700',
      to: '/companies',
    },
    {
      title: 'Active Users',
      value: kpis.activeUsers ?? 0,
      sub: 'Currently allowed & consuming seats',
      icon: UserCheck,
      tone: 'bg-emerald-50 text-emerald-700',
      to: '/users',
    },
    {
      title: 'Scheduled Inactive',
      value: kpis.scheduledUsers ?? 0,
      sub: 'Future inactive-from date (IST)',
      icon: CalendarClock,
      tone: 'bg-amber-50 text-amber-700',
      to: '/users',
    },
    {
      title: 'Inactive Users',
      value: kpis.inactiveUsers ?? 0,
      sub: 'Deactivated or past inactive date',
      icon: UserX,
      tone: 'bg-rose-50 text-rose-700',
      to: '/users',
    },
    {
      title: 'Billable Users',
      value: kpis.billableUsers ?? 0,
      sub: 'Active users with assigned ERP roles',
      icon: Users,
      tone: 'bg-indigo-50 text-indigo-700',
      to: '/billing',
    },
    {
      title: 'Monthly Recurring Revenue',
      value: formatINR(kpis.mrrPaise || 0),
      sub: 'Ex-GST normalized monthly run rate',
      icon: TrendingUp,
      tone: 'bg-emerald-50 text-emerald-700',
      to: '/billing',
    },
    {
      title: 'Pending Payments',
      value: formatINR(kpis.pendingPaymentsPaise || 0),
      sub: `${kpis.openInvoicesCount ?? 0} open • ${kpis.blockedCount ?? 0} blocked past grace`,
      icon: AlertTriangle,
      tone: kpis.overdueCount > 0 ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700',
      to: '/payments',
    },
  ];

  const expiredCompanies = data?.expiredCompanies || [];
  const suspendedCompaniesList = data?.suspendedCompaniesList || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Portfolio Overview</h2>
          <p className="text-sm text-slate-500">
            Centralized user licensing, revenue &amp; access alerts across all connected ERPs
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* 7 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((c, idx) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.title}
              to={c.to}
              className={`card group p-4 transition hover:border-brand-500/40 sm:p-5 ${
                idx === 5 ? 'lg:col-span-2' : idx === 6 ? 'lg:col-span-1' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {c.title}
                  </div>
                  <div className="tabular-nums mt-2 text-2xl font-extrabold text-slate-900">
                    {c.value}
                  </div>
                </div>
                <div className={`shrink-0 rounded-xl p-2.5 ${c.tone}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-2.5 text-xs text-slate-500">{c.sub}</div>
            </Link>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4">
            <h3 className="text-base font-bold text-slate-900">6-Month Money Received vs Billed</h3>
            <p className="text-xs text-slate-500">Amounts in INR (including GST)</p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis
                  allowDecimals={false}
                  domain={maxChartValue === 0 ? [0, 1000] : ['auto', 'auto']}
                  tick={{ fontSize: 12, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={formatYAxis}
                />
                <Tooltip
                  separator=": "
                  formatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`}
                  contentStyle={{
                    borderRadius: 10,
                    borderColor: isDark ? '#334155' : '#e2e8f0',
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    color: isDark ? '#f1f5f9' : '#0f172a',
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Billed" fill="#93c5fd" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Collected" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Users per ERP</h3>
            <Link to="/erps" className="text-xs font-semibold text-brand-600 hover:text-brand-700">
              Manage
            </Link>
          </div>
          <div className="h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={erpData} layout="vertical" margin={{ top: 0, right: 30, left: 0, bottom: 0 }}>
                <XAxis type="number" allowDecimals={false} hide />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  interval={0}
                  tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    borderColor: isDark ? '#334155' : '#e2e8f0',
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    color: isDark ? '#f1f5f9' : '#0f172a',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="activeUsers" name="Active Users" fill="#4f46e5" radius={[0, 6, 6, 0]} barSize={20} minPointSize={2}>
                  <LabelList
                    dataKey="activeUsers"
                    position="right"
                    formatter={(v) => String(v ?? 0)}
                    style={{ fontSize: 11, fontWeight: 700, fill: '#334155' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
            {erpData.map((e) => (
              <div key={e.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="flex min-w-0 items-center gap-2">
                  <Server className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="truncate font-medium text-slate-800">{e.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(e.status)}>{e.status}</Badge>
                  <span className="tabular-nums w-6 text-right font-bold text-slate-900">
                    {e.activeUsers}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Detailed User Report + Safe CSV Export */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">User Billing Report</h3>
            <p className="text-xs text-slate-500">
              {filteredReport.length} user(s) shown &bull; Formula-safe CSV export
            </p>
          </div>
          <button type="button" onClick={handleExportCsv} className="btn-secondary">
            <Download className="h-4 w-4" />
            Download CSV
          </button>
        </div>

        <div className="grid gap-3 border-b border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              id="report-search"
              type="text"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="Search name, email, role, ERP ID…"
              aria-label="Search user report"
              className="input-field pl-9"
            />
          </div>
          <SearchableSelect
            id="report-status"
            aria-label="Filter report by status"
            className="input-field w-full"
            value={reportStatus}
            onChange={(e) => setReportStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SCHEDULED">Scheduled Inactive</option>
            <option value="INACTIVE">Inactive</option>
          </SearchableSelect>
          <SearchableSelect
            id="report-company"
            aria-label="Filter report by company"
            className="input-field w-full"
            value={reportCompany}
            onChange={(e) => setReportCompany(e.target.value)}
          >
            <option value="">All companies</option>
            {(data?.companyOptions || []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SearchableSelect>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">ERP &amp; Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Inactive From</th>
                <th className="px-4 py-3 text-right">Charge / Cycle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredReport.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No users found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredReport.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((u) => (
                  <tr key={u.userId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email || u.phone || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <div className="font-medium">{u.companyName}</div>
                      <div className="text-[11px] text-slate-500">{u.billingCycle}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {(u.erpRoles || []).map((r, i) => (
                        <div key={i}>
                          <strong>{r.erpName}</strong>: {r.roleName}{' '}
                          {r.isOverride && (
                            <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">
                              Manual
                            </span>
                          )}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(u.status)}>{u.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.inactiveFrom || '—'}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(u.cycleChargePaise, { decimals: 2 })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="divide-y divide-slate-100 md:hidden">
          {filteredReport.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">No users found.</div>
          ) : (
            filteredReport.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((u) => (
              <div key={u.userId} className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{u.fullName}</div>
                    <div className="truncate text-xs text-slate-500">{u.email || u.phone || '—'}</div>
                  </div>
                  <Badge tone={statusTone(u.status)}>{u.status}</Badge>
                </div>
                <div className="text-xs text-slate-600">
                  <strong>{u.companyName}</strong> &bull; {u.billingCycle}
                </div>
                <div className="space-y-0.5 text-xs text-slate-700">
                  {(u.erpRoles || []).map((r, i) => (
                    <div key={i}>
                      {r.erpName}: <strong>{r.roleName}</strong>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs">
                  <span className="text-slate-500">
                    {u.inactiveFrom ? `Inactive from ${u.inactiveFrom}` : 'No scheduled stop'}
                  </span>
                  <span className="tabular-nums font-bold text-slate-900">
                    {formatINR(u.cycleChargePaise, { decimals: 2 })}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
        {filteredReport.length > 0 && (
          <Pagination
            totalItems={filteredReport.length}
            page={reportPage}
            pageSize={reportPageSize}
            pageSizeOptions={[10, 20, 50]}
            onPageChange={setReportPage}
            onPageSizeChange={(n) => {
              setReportPageSize(n);
              setReportPage(1);
            }}
            label="users"
          />
        )}
      </div>

      {/* Overdue / Expired / Suspended / Renewing in 7 Days */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <h3 className="text-base font-bold text-slate-900">Overdue, Expired &amp; Suspended</h3>
            </div>
            <Link to="/billing" className="text-xs font-semibold text-brand-600 hover:underline">
              View Invoices
            </Link>
          </div>
          {(data?.overdueAlerts || []).length === 0 &&
          expiredCompanies.length === 0 &&
          suspendedCompaniesList.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              All active companies are healthy and within terms.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {suspendedCompaniesList.map((s) => (
                <div key={`s-${s.customerId}`} className="flex items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">{s.customerName}</div>
                    <div className="text-xs text-slate-500">{s.email}</div>
                  </div>
                  <Badge tone="red">SUSPENDED</Badge>
                </div>
              ))}
              {expiredCompanies.map((ex) => (
                <div key={`e-${ex.customerId}`} className="flex items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">{ex.customerName}</div>
                    <div className="text-xs text-slate-500">
                      Expired {formatDate(ex.expiredOn)} ({ex.daysExpired}d ago)
                    </div>
                  </div>
                  <Badge tone="red">EXPIRED</Badge>
                </div>
              ))}
              {(data?.overdueAlerts || []).map((a) => (
                <div key={a.invoiceId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">{a.customerName}</div>
                    <div className="text-xs text-slate-500">
                      {a.invoiceNumber} • Due {formatDate(a.dueDate)} • {a.daysOverdue}d overdue (grace {a.graceDays}d)
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-sm font-bold text-rose-700">
                      {formatINR(a.balancePaise, { decimals: 2 })}
                    </span>
                    <Badge tone={a.isBlocked ? 'red' : 'amber'}>
                      {a.isBlocked ? 'OVERDUE • BLOCKED' : 'GRACE WINDOW'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-brand-600" />
              <h3 className="text-base font-bold text-slate-900">Renewing Within 7 Days</h3>
            </div>
            <Link to="/billing" className="text-xs font-semibold text-brand-600 hover:underline">
              Generate Due
            </Link>
          </div>
          {(data?.upcomingRenewals || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No companies renewing within the next 7 days.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.upcomingRenewals.map((r) => (
                <div key={r.customerId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                  <div>
                    <div className="font-semibold text-slate-900">{r.customerName}</div>
                    <div className="text-xs text-slate-500">
                      {r.billingCycle} • {r.billableUsers} billable user(s) • Next bill {formatDate(r.nextBillingDate)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums text-sm font-bold text-slate-900">
                      {formatINR(r.estimatedTotalPaise)}
                    </span>
                    <Badge tone={r.daysUntilRenewal <= 0 ? 'amber' : 'blue'}>
                      {r.daysUntilRenewal <= 0 ? 'Due now' : `In ${r.daysUntilRenewal}d`}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {data?.meta && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
          GST Rate: <strong>{data.meta.gstPercent}%</strong> &bull; Automatic Hourly Invoicing:{' '}
          <strong>{data.meta.autoInvoice ? 'Enabled (AUTO_INVOICE=true)' : 'Manual mode (AUTO_INVOICE=false)'}</strong>
        </div>
      )}
    </div>
  );
}
