import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Users,
  TrendingUp,
  AlertTriangle,
  CalendarClock,
  Server,
  ArrowRight,
  RefreshCw,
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
import { formatDate, formatINR } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { useToast } from '../context/ToastContext';

export function DashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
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

  if (loading && !data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
  const maxChartValue = chartData.reduce(
    (max, r) => Math.max(max, r.Billed, r.Collected),
    0
  );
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

  const cards = [
    {
      title: 'Companies',
      value: kpis.totalCompanies ?? 0,
      sub: `${kpis.activeCompanies ?? 0} active • ${kpis.suspendedCompanies ?? 0} suspended`,
      icon: Building2,
      tone: 'bg-blue-50 text-brand-700',
      to: '/companies',
    },
    {
      title: 'Billable Users',
      value: kpis.billableUsers ?? 0,
      sub: 'Active users with assigned ERP roles',
      icon: Users,
      tone: 'bg-indigo-50 text-indigo-700',
      to: '/users',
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Portfolio Overview</h2>
          <p className="text-sm text-slate-500">
            Centralized billing &amp; access status across all connected ERPs
          </p>
        </div>
        <button type="button" onClick={load} className="btn-secondary">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link key={c.title} to={c.to} className="card group p-5 transition hover:border-brand-500/40">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {c.title}
                  </div>
                  <div className="tabular-nums mt-2 text-2xl font-extrabold text-slate-900">
                    {c.value}
                  </div>
                </div>
                <div className={`rounded-xl p-2.5 ${c.tone}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>{c.sub}</span>
                <ArrowRight className="h-3.5 w-3.5 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-slate-900">6-Month Billing vs Collections</h3>
              <p className="text-xs text-slate-500">Amounts in INR (including GST)</p>
            </div>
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
                  contentStyle={{ borderRadius: 10, borderColor: '#e2e8f0', fontSize: 12 }}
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
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={{ borderRadius: 8, fontSize: 12 }} />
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

      {/* Alerts & Renewals */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <h3 className="text-base font-bold text-slate-900">Overdue Alerts</h3>
            </div>
            <Link to="/billing" className="text-xs font-semibold text-brand-600 hover:underline">
              View Invoices
            </Link>
          </div>
          {(data?.overdueAlerts || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No overdue invoices. All active accounts are within terms.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.overdueAlerts.map((a) => (
                <div key={a.invoiceId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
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
                      {a.isBlocked ? 'ERP Blocked' : 'Grace Window'}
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
              <CalendarClock className="h-4 w-4 text-brand-600" />
              <h3 className="text-base font-bold text-slate-900">Upcoming Renewals (30 Days)</h3>
            </div>
            <Link to="/billing" className="text-xs font-semibold text-brand-600 hover:underline">
              Generate Due
            </Link>
          </div>
          {(data?.upcomingRenewals || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No renewals scheduled in the next 30 days.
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
