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
import SearchableSelect from '@/components/ui/SearchableSelect';

const STATE_COLORS = ['#4f46e5', '#10b981', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6'];
const ACT_COLORS = ['#4f46e5', '#10b981', '#0ea5e9', '#f59e0b', '#8b5cf6'];

export default function CrmDashboardPage({ bootstrap }) {
  const navigate = useNavigate();
  const [filters, setFilters] = useState({ from: '', to: '', ownerId: '', region: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['crm-dashboard', filters],
    queryFn: async () => (await api.get('/crm/dashboard', { params: filters })).data,
  });

  const kpis = data?.kpis || {};
  const live = data?.liveErp || {};
  const charts = data?.charts || {};
  const highlights = data?.highlights || {};

  const topCustChart = (highlights.topCustomers || [])
    .filter((c) => Number(c.invoiced_val || 0) > 0 || Number(c.so_val || 0) > 0)
    .map((c) => ({
      name: String(c.name || '').length > 14 ? `${String(c.name).slice(0, 14)}…` : c.name,
      invoiced: Number(c.invoiced_val || 0),
      orders: Number(c.so_val || 0),
      ar: Number(c.outstanding || 0),
    }));

  const hasActiveFilters = Boolean(filters.from || filters.to || filters.ownerId || filters.region);

  return (
    <div className="space-y-3 py-2.5 w-full">
      {/* Compact Full-Width Filter & Quick Action Bar (No Hero Banner) */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 shadow-2xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1 text-xs">
          <input
            type="date"
            value={filters.from}
            onChange={(e) => setFilters((p) => ({ ...p, from: e.target.value }))}
            className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            title="From date"
            aria-label="From date"
          />
          <input
            type="date"
            value={filters.to}
            onChange={(e) => setFilters((p) => ({ ...p, to: e.target.value }))}
            className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            title="To date"
            aria-label="To date"
          />
          <SearchableSelect
            value={filters.ownerId}
            onChange={(e) => setFilters((p) => ({ ...p, ownerId: e.target.value }))}
            className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            aria-label="Sales Rep"
          >
            <option value="">All Sales Reps</option>
            {(bootstrap?.users || []).map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </SearchableSelect>
          <SearchableSelect
            value={filters.region}
            onChange={(e) => setFilters((p) => ({ ...p, region: e.target.value }))}
            className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            aria-label="Region or State"
          >
            <option value="">All Regions / States</option>
            {(bootstrap?.states || []).map((s) => (
              <option key={s.code} value={s.name}>{s.name}</option>
            ))}
          </SearchableSelect>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters({ from: '', to: '', ownerId: '', region: '' })}
              className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Clear
            </button>
          )}
          <Link to="/crm/leads" className="h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs">
            <Plus className="h-3.5 w-3.5" /> Lead
          </Link>
          <Link to="/crm/opportunities" className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
            <Briefcase className="h-3.5 w-3.5 text-indigo-500" /> Pipeline
          </Link>
          <Link to="/crm/tasks" className="h-8 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-indigo-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
            <Activity className="h-3.5 w-3.5 text-violet-500" /> Tasks
          </Link>
          <Link to="/crm/meetings" className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs">
            <Clock className="h-3.5 w-3.5" /> Meetings
          </Link>
        </div>
      </div>

      {/* 6 CRM KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
        <CrmKpiCard
          title="Open Pipeline"
          value={isLoading ? '...' : formatINR(kpis.openPipeline)}
          subtitle={`${kpis.openOppCount || 0} open deals`}
          icon={Briefcase}
          tone="indigo"
          onClick={() => navigate('/crm/opportunities')}
        />
        <CrmKpiCard
          title="Weighted Pipeline"
          value={isLoading ? '...' : formatINR(kpis.weightedPipeline)}
          subtitle="Value × stage %"
          icon={TrendingUp}
          tone="violet"
          onClick={() => navigate('/crm/opportunities')}
        />
        <CrmKpiCard
          title="Quotes Awaiting"
          value={isLoading ? '...' : kpis.quotesAwaitingReply || 0}
          subtitle={`${kpis.expiringQuotesCount || 0} exp · ${kpis.pendingQuoteApprovals || 0} appr`}
          icon={FileText}
          tone="sky"
          onClick={() => navigate('/crm/enquiries')}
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
          subtitle={`${kpis.wonCount || 0} / ${(kpis.wonCount || 0) + (kpis.lostCount || 0)} closed`}
          icon={Trophy}
          tone="emerald"
          onClick={() => navigate('/crm/opportunities')}
        />
        <CrmKpiCard
          title="Open Complaints"
          value={isLoading ? '...' : kpis.openComplaints || 0}
          subtitle="Status not closed"
          icon={AlertTriangle}
          tone={kpis.openComplaints > 0 ? 'rose' : 'emerald'}
          onClick={() => navigate('/crm/customers')}
        />
      </div>

      {/* 6 Live ERP Snapshot Cards (Real-Time PostgreSQL) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 text-xs">
        <Link to="/crm/customers" className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/25 p-3 hover:shadow-sm transition-all">
          <span className="flex items-center justify-between text-emerald-700 dark:text-emerald-300 font-bold text-[10.5px] uppercase tracking-wide">
            <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" /> Customers</span>
            <ArrowUpRight className="h-3 w-3 opacity-70" />
          </span>
          <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">{live.customersCount ?? 0}</span>
          <span className="text-[10px] font-medium text-emerald-700/80 dark:text-emerald-400">Live 360° master</span>
        </Link>
        <Link to="/parties/suppliers" className="rounded-2xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/25 p-3 hover:shadow-sm transition-all">
          <span className="flex items-center justify-between text-blue-700 dark:text-blue-300 font-bold text-[10.5px] uppercase tracking-wide">
            <span className="inline-flex items-center gap-1"><Handshake className="h-3.5 w-3.5" /> Suppliers</span>
            <ArrowUpRight className="h-3 w-3 opacity-70" />
          </span>
          <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">{live.suppliersCount ?? 0}</span>
          <span className="text-[10px] font-medium text-blue-700/80 dark:text-blue-400">Costing &amp; RFQ link</span>
        </Link>
        <Link to="/sales/order" className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/70 dark:bg-indigo-950/25 p-3 hover:shadow-sm transition-all">
          <span className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 font-bold text-[10.5px] uppercase tracking-wide">
            <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> Sales Orders</span>
            <ArrowUpRight className="h-3 w-3 opacity-70" />
          </span>
          <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">{live.liveSalesOrdersCount ?? 0}</span>
          <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">{formatINR(live.liveSalesOrdersValue)}</span>
        </Link>
        <Link to="/sales/list" className="rounded-2xl border border-violet-200/80 dark:border-violet-900/50 bg-violet-50/70 dark:bg-violet-950/25 p-3 hover:shadow-sm transition-all">
          <span className="flex items-center justify-between text-violet-700 dark:text-violet-300 font-bold text-[10.5px] uppercase tracking-wide">
            <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> ERP Quotes</span>
            <ArrowUpRight className="h-3 w-3 opacity-70" />
          </span>
          <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">{live.liveQuotationsCount ?? 0}</span>
          <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">{formatINR(live.liveQuotationsValue)}</span>
        </Link>
        <Link to="/sales/list" className="rounded-2xl border border-sky-200/80 dark:border-sky-900/50 bg-sky-50/70 dark:bg-sky-950/25 p-3 hover:shadow-sm transition-all">
          <span className="flex items-center justify-between text-sky-700 dark:text-sky-300 font-bold text-[10.5px] uppercase tracking-wide">
            <span className="inline-flex items-center gap-1"><Receipt className="h-3.5 w-3.5" /> Live Invoices</span>
            <ArrowUpRight className="h-3 w-3 opacity-70" />
          </span>
          <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">{live.liveInvoicesCount ?? 0}</span>
          <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">{formatINR(live.liveInvoicesValue)}</span>
        </Link>
        <Link to="/finance/ledger" className="rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/25 p-3 hover:shadow-sm transition-all">
          <span className="flex items-center justify-between text-rose-700 dark:text-rose-300 font-bold text-[10.5px] uppercase tracking-wide">
            <span className="inline-flex items-center gap-1"><IndianRupee className="h-3.5 w-3.5" /> Receivables</span>
            <ArrowUpRight className="h-3 w-3 opacity-70" />
          </span>
          <span className="block mt-1 text-xl font-black text-slate-900 dark:text-white tabular-nums">{formatINR(live.totalReceivables)}</span>
          <span className="text-[10px] font-medium text-rose-700/80 dark:text-rose-400">Live AR Aging</span>
        </Link>
      </div>

      {/* 6 Responsive Charts Grid (3×2 Desktop · 2×3 Tablet · 1×6 Mobile) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Pipeline by Stage (₹)</h3>
          <p className="text-[10.5px] text-slate-500 mb-2">Gross vs probability-weighted</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.pipelineByStage || []}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis dataKey="stage" tick={{ fontSize: 9.5 }} />
                <YAxis tick={{ fontSize: 9.5 }} width={46} />
                <Tooltip formatter={(v) => formatINR(v)} />
                <Legend wrapperStyle={{ fontSize: 10.5 }} />
                <Bar dataKey="value" name="Gross" radius={[5, 5, 0, 0]} fill="#4f46e5" />
                <Bar dataKey="weighted" name="Weighted" radius={[5, 5, 0, 0]} fill="#10b981" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Live Sales by State</h3>
          <p className="text-[10.5px] text-slate-500 mb-2">Zero double-counting (Invoices / SOs)</p>
          <div className="h-56">
            {(charts.liveSalesByState || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No regional sales yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={charts.liveSalesByState} dataKey="value" nameKey="state" innerRadius={48} outerRadius={78} paddingAngle={3}>
                    {charts.liveSalesByState.map((_, idx) => (
                      <Cell key={idx} fill={STATE_COLORS[idx % STATE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => formatINR(v)} />
                  <Legend wrapperStyle={{ fontSize: 10.5 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Top Live Customers (₹)</h3>
          <p className="text-[10.5px] text-slate-500 mb-2">Invoiced value vs AR balance</p>
          <div className="h-56">
            {topCustChart.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No customer orders yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topCustChart}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 9 }} interval={0} angle={-14} textAnchor="end" height={42} />
                  <YAxis tick={{ fontSize: 9.5 }} width={46} />
                  <Tooltip formatter={(v) => formatINR(v)} />
                  <Legend wrapperStyle={{ fontSize: 10.5 }} />
                  <Bar dataKey="invoiced" name="Invoiced" fill="#10b981" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="ar" name="AR Due" fill="#f43f5e" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Conversion Funnel</h3>
          <p className="text-[10.5px] text-slate-500 mb-2">Leads → Enquiries → Quotes → Orders → Won</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.funnel || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis type="number" tick={{ fontSize: 9.5 }} />
                <YAxis type="category" dataKey="stage" width={118} tick={{ fontSize: 9.5 }} />
                <Tooltip />
                <Bar dataKey="count" name="Records" fill="#6366f1" radius={[0, 7, 7, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Live Order Status Breakdown</h3>
          <p className="text-[10.5px] text-slate-500 mb-2">From live customer_orders</p>
          <div className="h-56">
            {(charts.liveOrderBreakdown || []).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No orders yet.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.liveOrderBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 8.5 }} interval={0} angle={-18} textAnchor="end" height={48} />
                  <YAxis tick={{ fontSize: 9.5 }} width={46} />
                  <Tooltip formatter={(v) => formatINR(v)} />
                  <Bar dataKey="value" name="Value (₹)" fill="#0ea5e9" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Activities by Type</h3>
          <p className="text-[10.5px] text-slate-500 mb-2">Calls, Visits, Meetings, Emails &amp; Tasks</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.activityByType || []}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                <XAxis dataKey="type" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 9.5 }} width={32} />
                <Tooltip />
                <Bar dataKey="count" name="Activities" radius={[5, 5, 0, 0]}>
                  {(charts.activityByType || []).map((_, idx) => (
                    <Cell key={idx} fill={ACT_COLORS[idx % ACT_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Live Customers Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">Top Live ERP Customers</h3>
            <p className="text-[10.5px] text-slate-500">Click any row to open Customer 360°</p>
          </div>
          <Link to="/crm/customers" className="text-xs font-bold text-indigo-600 hover:underline">All Customers →</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-3 py-2 text-left text-[10px] font-extrabold uppercase text-slate-500">Customer</th>
                <th className="px-3 py-2 text-left text-[10px] font-extrabold uppercase text-slate-500 hidden sm:table-cell">GSTIN</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">SO / Inv</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">SO Value</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">Invoiced</th>
                <th className="px-3 py-2 text-right text-[10px] font-extrabold uppercase text-slate-500">AR Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(highlights.topCustomers || []).map((c) => (
                <tr key={c.id} onClick={() => navigate(`/crm/customers/${c.id}`)} className="hover:bg-indigo-50/40 dark:hover:bg-slate-800/50 cursor-pointer">
                  <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">{c.name}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500 hidden sm:table-cell">{c.gstin || '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{c.so_count} / {c.inv_count}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold whitespace-nowrap">{formatINR(c.so_val)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-black text-emerald-600 whitespace-nowrap">{formatINR(c.invoiced_val)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold text-rose-600 whitespace-nowrap">{formatINR(c.outstanding)}</td>
                </tr>
              ))}
              {(highlights.topCustomers || []).length === 0 && (
                <tr><td colSpan={6} className="py-5 text-center text-slate-400">No customer transactions yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Action Queues (3-Col Desktop · 1-Col Mobile) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-rose-200/70 dark:border-rose-900/50 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-rose-500" /> Overdue &amp; Today
            </h3>
            <Link to="/crm/activities" className="text-[11px] font-bold text-indigo-600 hover:underline">All</Link>
          </div>
          <div className="space-y-1.5 text-xs">
            {[...(highlights.overdueFollowUps || []), ...(highlights.dueToday || [])].slice(0, 5).map((act) => (
              <div key={act.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 px-2.5 py-1.5">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{act.act_no} · {act.subject}</p>
                  <p className="text-[10.5px] text-slate-500 truncate">{act.related_label || act.related_type}</p>
                </div>
                <span className="text-[10px] font-mono font-bold text-rose-600 shrink-0">{formatDateTimeShort(act.due_at)}</span>
              </div>
            ))}
            {(highlights.overdueFollowUps || []).length === 0 && (highlights.dueToday || []).length === 0 && (
              <p className="text-xs text-slate-400 py-3 text-center">No overdue or today follow-ups.</p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200/70 dark:border-amber-900/50 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-amber-500" /> Expiring Quotes (7d)
            </h3>
            <Link to="/crm/enquiries" className="text-[11px] font-bold text-indigo-600 hover:underline">All</Link>
          </div>
          <div className="space-y-1.5 text-xs">
            {(highlights.expiringQuotes || []).slice(0, 5).map((q) => (
              <div key={q.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 px-2.5 py-1.5">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{q.quote_no} r{q.revision} · {q.customer_name}</p>
                  <p className="text-[10.5px] text-slate-500">{formatDateShort(q.valid_until)}</p>
                </div>
                <span className="font-black text-slate-900 dark:text-white shrink-0">{formatINR(q.grand_total)}</span>
              </div>
            ))}
            {(highlights.expiringQuotes || []).length === 0 && (
              <p className="text-xs text-slate-400 py-3 text-center">No quotes expiring within 7 days.</p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-rose-500" /> Open Complaints
            </h3>
            <Link to="/crm/customers" className="text-[11px] font-bold text-indigo-600 hover:underline">All</Link>
          </div>
          <div className="space-y-1.5 text-xs">
            {(highlights.recentComplaints || []).slice(0, 5).map((cp) => (
              <div key={cp.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 px-2.5 py-1.5">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{cp.cmp_no} · {cp.defect_type}</p>
                  <p className="text-[10.5px] text-slate-500 truncate">{cp.product_name || formatDateShort(cp.complaint_date)}</p>
                </div>
                <CrmStatusBadge status={cp.severity} />
              </div>
            ))}
            {(highlights.recentComplaints || []).length === 0 && (
              <p className="text-xs text-slate-400 py-3 text-center">No open complaints.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
