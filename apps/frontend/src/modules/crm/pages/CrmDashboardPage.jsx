import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Briefcase,
  Building2,
  Clock,
  FileText,
  Handshake,
  IndianRupee,
  Plus,
  Receipt,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import {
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
import { api } from '@/lib/axios';
import { CrmKpiCard, CrmStatusBadge } from '../components/CrmShared';
import { formatDateShort, formatDateTimeShort, formatINR } from '../utils/crmUtils';

const STATE_COLORS = ['#4f46e5', '#10b981', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6'];

export default function CrmDashboardPage({ bootstrap }) {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ from: '', to: '', ownerId: '', region: '', productGroup: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['crm-dashboard', filters],
    queryFn: async () => (await api.get('/crm/dashboard', { params: filters })).data,
  });

  const kpis = data?.kpis || {};
  const live = data?.liveErp || {};
  const charts = data?.charts || {};
  const highlights = data?.highlights || {};

  return (
    <div className="space-y-5 py-4">
      {/* Attractive Gradient Executive Hero Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-indigo-700 via-violet-700 to-slate-900 p-5 sm:p-6 text-white shadow-lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 backdrop-blur-xs text-[10.5px] font-bold tracking-wide uppercase">
              <Sparkles className="h-3 w-3 text-amber-300" />
              Live Manufacturing CRM · {data?.scope === 'OWN' ? 'Your Records' : 'All Team Records'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">CRM Command Center</h1>
            <p className="text-xs sm:text-sm text-indigo-100/90 max-w-2xl">
              End-to-end flow: Lead → Opportunity → Enquiry → Feasibility &amp; Costing → Quotation → Sales Order → Dispatch → Service
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/crm/leads" className="h-9 px-3.5 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors">
              <Plus className="h-3.5 w-3.5" /> New Lead
            </Link>
            <Link to="/crm/opportunities" className="h-9 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
              <Briefcase className="h-3.5 w-3.5" /> Pipeline
            </Link>
            <Link to="/crm/quotations" className="h-9 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
              <FileText className="h-3.5 w-3.5" /> Quotes
            </Link>
            <Link to="/crm/reports" className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors">
              <TrendingUp className="h-3.5 w-3.5" /> Reports
            </Link>
          </div>
        </div>

        {/* Filter Bar inside Hero */}
        <div className="mt-4 pt-4 border-t border-white/15 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <input
            type="date"
            value={filters.from}
            onChange={(e) => setFilters((p) => ({ ...p, from: e.target.value }))}
            className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/60 focus:outline-none focus:bg-white/20 [color-scheme:dark]"
            title="From date"
          />
          <input
            type="date"
            value={filters.to}
            onChange={(e) => setFilters((p) => ({ ...p, to: e.target.value }))}
            className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder-white/60 focus:outline-none focus:bg-white/20 [color-scheme:dark]"
            title="To date"
          />
          <select
            value={filters.ownerId}
            onChange={(e) => setFilters((p) => ({ ...p, ownerId: e.target.value }))}
            className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/20 text-white focus:outline-none focus:bg-white/20"
          >
            <option value="" className="text-slate-900">All Sales Reps</option>
            {(bootstrap?.users || []).map((u) => (
              <option key={u.id} value={u.id} className="text-slate-900">{u.name}</option>
            ))}
          </select>
          <select
            value={filters.region}
            onChange={(e) => setFilters((p) => ({ ...p, region: e.target.value }))}
            className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/20 text-white focus:outline-none focus:bg-white/20"
          >
            <option value="" className="text-slate-900">All Regions / States</option>
            {(bootstrap?.states || []).map((s) => (
              <option key={s.code} value={s.name} className="text-slate-900">{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* 6 PDF Core KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3">
        <CrmKpiCard
          title="Open Pipeline"
          value={isLoading ? '...' : formatINR(kpis.openPipeline)}
          subtitle={`${kpis.openOppCount || 0} open opportunities`}
          icon={Briefcase}
          tone="indigo"
          onClick={() => navigate('/crm/opportunities')}
        />
        <CrmKpiCard
          title="Weighted Pipeline"
          value={isLoading ? '...' : formatINR(kpis.weightedPipeline)}
          subtitle="Value × stage probability"
          icon={TrendingUp}
          tone="violet"
          onClick={() => navigate('/crm/opportunities')}
        />
        <CrmKpiCard
          title="Quotes Awaiting Reply"
          value={isLoading ? '...' : kpis.quotesAwaitingReply || 0}
          subtitle={`${kpis.expiringQuotesCount || 0} expiring · ${kpis.pendingQuoteApprovals || 0} approval`}
          icon={FileText}
          tone="sky"
          onClick={() => navigate('/crm/quotations')}
        />
        <CrmKpiCard
          title="Follow-ups Today"
          value={isLoading ? '...' : kpis.followUpsDueToday || 0}
          subtitle={`${kpis.overdueFollowUpsCount || 0} overdue`}
          icon={Activity}
          tone={kpis.overdueFollowUpsCount > 0 ? 'rose' : 'amber'}
          onClick={() => navigate('/crm/activities')}
        />
        <CrmKpiCard
          title="Win Rate"
          value={isLoading ? '...' : kpis.winRate === null || kpis.winRate === undefined ? '—' : `${kpis.winRate}%`}
          subtitle={`${kpis.wonCount || 0} won of ${(kpis.wonCount || 0) + (kpis.lostCount || 0)} closed`}
          icon={Trophy}
          tone="emerald"
          onClick={() => navigate('/crm/reports')}
        />
        <CrmKpiCard
          title="Open Complaints"
          value={isLoading ? '...' : kpis.openComplaints || 0}
          subtitle="Status not closed"
          icon={AlertTriangle}
          tone={kpis.openComplaints > 0 ? 'rose' : 'emerald'}
          onClick={() => navigate('/crm/complaints')}
        />
      </div>

      {/* Live ERP Interlink Strip */}
      <div className="rounded-2xl border border-indigo-200/70 dark:border-indigo-900/50 bg-white dark:bg-slate-900 p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            Live ERP Business Snapshot (Real-Time PostgreSQL)
          </span>
          <div className="flex flex-wrap gap-3 text-[11px] font-bold">
            <Link to="/crm/customers" className="text-indigo-600 hover:underline inline-flex items-center gap-0.5">Customers 360° <ArrowUpRight className="h-3 w-3" /></Link>
            <Link to="/parties/suppliers" className="text-blue-600 hover:underline inline-flex items-center gap-0.5">Suppliers <ArrowUpRight className="h-3 w-3" /></Link>
            <Link to="/crm/tracking" className="text-emerald-600 hover:underline inline-flex items-center gap-0.5">Order Tracking <ArrowUpRight className="h-3 w-3" /></Link>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 text-xs">
          <Link to="/crm/customers" className="rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/50 p-3 hover:shadow-sm transition-all">
            <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-bold"><Users className="h-3.5 w-3.5" /> Customers</span>
            <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white">{live.customersCount ?? 0}</span>
          </Link>
          <Link to="/parties/suppliers" className="rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-900/50 p-3 hover:shadow-sm transition-all">
            <span className="flex items-center gap-1 text-blue-700 dark:text-blue-300 font-bold"><Handshake className="h-3.5 w-3.5" /> Suppliers</span>
            <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white">{live.suppliersCount ?? 0}</span>
          </Link>
          <Link to="/crm/orders" className="rounded-xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-900/50 p-3 hover:shadow-sm transition-all">
            <span className="flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-bold"><Building2 className="h-3.5 w-3.5" /> Sales Orders</span>
            <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white">{live.liveSalesOrdersCount ?? 0}</span>
            <span className="text-[10.5px] font-semibold text-slate-500">{formatINR(live.liveSalesOrdersValue)}</span>
          </Link>
          <Link to="/sales/list" className="rounded-xl bg-violet-50/60 dark:bg-violet-950/20 border border-violet-200/70 dark:border-violet-900/50 p-3 hover:shadow-sm transition-all">
            <span className="flex items-center gap-1 text-violet-700 dark:text-violet-300 font-bold"><FileText className="h-3.5 w-3.5" /> ERP Quotes</span>
            <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white">{live.liveQuotationsCount ?? 0}</span>
            <span className="text-[10.5px] font-semibold text-slate-500">{formatINR(live.liveQuotationsValue)}</span>
          </Link>
          <Link to="/sales/list" className="rounded-xl bg-sky-50/60 dark:bg-sky-950/20 border border-sky-200/70 dark:border-sky-900/50 p-3 hover:shadow-sm transition-all">
            <span className="flex items-center gap-1 text-sky-700 dark:text-sky-300 font-bold"><Receipt className="h-3.5 w-3.5" /> Live Invoices</span>
            <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white">{live.liveInvoicesCount ?? 0}</span>
            <span className="text-[10.5px] font-semibold text-slate-500">{formatINR(live.liveInvoicesValue)}</span>
          </Link>
          <Link to="/finance/ledger" className="rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/50 p-3 hover:shadow-sm transition-all">
            <span className="flex items-center gap-1 text-rose-700 dark:text-rose-300 font-bold"><IndianRupee className="h-3.5 w-3.5" /> Receivables</span>
            <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white">{formatINR(live.totalReceivables)}</span>
          </Link>
        </div>
      </div>

      {/* 4 Rich Interactive Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Pipeline by Stage (₹)</h3>
          <p className="text-[11px] text-slate-500 mb-3">Gross value vs probability-weighted value</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.pipelineByStage || []}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis dataKey="stage" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v) => formatINR(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="value" name="Pipeline Value" radius={[6, 6, 0, 0]} fill="#4f46e5" />
                <Bar dataKey="weighted" name="Weighted Value" radius={[6, 6, 0, 0]} fill="#10b981" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Live ERP Sales by State / Region</h3>
          <p className="text-[11px] text-slate-500 mb-3">Invoices (or Sales Orders if not invoiced yet — zero double-counting)</p>
          <div className="h-64">
            {(charts.liveSalesByState || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No regional sales data yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={charts.liveSalesByState}
                    dataKey="value"
                    nameKey="state"
                    innerRadius={56}
                    outerRadius={88}
                    paddingAngle={3}
                  >
                    {charts.liveSalesByState.map((_, idx) => (
                      <Cell key={idx} fill={STATE_COLORS[idx % STATE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => formatINR(v)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Conversion Funnel</h3>
          <p className="text-[11px] text-slate-500 mb-3">Leads → Enquiries → Quotations → Sales Orders → Won</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.funnel || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis type="number" tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="stage" width={130} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" name="Records" fill="#6366f1" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Live ERP Order Status Breakdown</h3>
          <p className="text-[11px] text-slate-500 mb-3">Grouped directly from live customer_orders</p>
          <div className="h-60">
            {(charts.liveOrderBreakdown || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No orders yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.liveOrderBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 9 }} interval={0} angle={-15} textAnchor="end" height={50} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip formatter={(v) => formatINR(v)} />
                  <Bar dataKey="value" name="Value (₹)" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Top Live Customers */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Top Live ERP Customers</h3>
            <p className="text-[11px] text-slate-500">Orders, invoiced revenue &amp; live AR balance · Click any row for 360° view</p>
          </div>
          <Link to="/crm/customers" className="text-xs font-bold text-indigo-600 hover:underline">All Customers →</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2 text-left text-[10px] font-extrabold uppercase text-slate-500">Customer</th>
                <th className="px-3 py-2 text-left text-[10px] font-extrabold uppercase text-slate-500">GSTIN</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">SO / Inv</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">Sales Order Value</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">Invoiced Value</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">Outstanding AR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(highlights.topCustomers || []).map((c) => (
                <tr key={c.id} onClick={() => navigate(`/crm/customers/${c.id}`)} className="hover:bg-indigo-50/40 dark:hover:bg-slate-800/50 cursor-pointer">
                  <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white">{c.name}</td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">{c.gstin || '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.so_count} / {c.inv_count}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{formatINR(c.so_val)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-black text-emerald-600">{formatINR(c.invoiced_val)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums font-bold text-rose-600">{formatINR(c.outstanding)}</td>
                </tr>
              ))}
              {(highlights.topCustomers || []).length === 0 && (
                <tr><td colSpan={6} className="py-6 text-center text-slate-400">No customer transactions yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Action Highlights: Overdue Follow-ups & Expiring Quotes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-rose-200/70 dark:border-rose-900/50 bg-white dark:bg-slate-900 p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-rose-500" /> Overdue Follow-ups &amp; Due Today
            </h3>
            <Link to="/crm/activities" className="text-xs font-bold text-indigo-600 hover:underline">View all</Link>
          </div>
          <div className="space-y-2 text-xs">
            {[...(highlights.overdueFollowUps || []), ...(highlights.dueToday || [])].slice(0, 6).map((act) => (
              <div key={act.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{act.act_no} · {act.subject}</p>
                  <p className="text-[11px] text-slate-500 truncate">{act.related_label || act.related_type} · {act.assigned_name || 'Unassigned'}</p>
                </div>
                <span className="text-[10.5px] font-mono font-bold text-rose-600 shrink-0">{formatDateTimeShort(act.due_at)}</span>
              </div>
            ))}
            {(highlights.overdueFollowUps || []).length === 0 && (highlights.dueToday || []).length === 0 && (
              <p className="text-xs text-slate-400 py-4 text-center">No overdue or today follow-ups yet.</p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200/70 dark:border-amber-900/50 bg-white dark:bg-slate-900 p-4 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-amber-500" /> Quotes Expiring Within 7 Days
            </h3>
            <Link to="/crm/quotations" className="text-xs font-bold text-indigo-600 hover:underline">View all</Link>
          </div>
          <div className="space-y-2 text-xs">
            {(highlights.expiringQuotes || []).map((q) => (
              <div key={q.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{q.quote_no} rev {q.revision} · {q.customer_name}</p>
                  <p className="text-[11px] text-slate-500">Valid until {formatDateShort(q.valid_until)}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-black text-slate-900 dark:text-white">{formatINR(q.grand_total)}</span>
                  <CrmStatusBadge status={q.status} />
                </div>
              </div>
            ))}
            {(highlights.expiringQuotes || []).length === 0 && (
              <p className="text-xs text-slate-400 py-4 text-center">No sent quotes expiring within 7 days.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
