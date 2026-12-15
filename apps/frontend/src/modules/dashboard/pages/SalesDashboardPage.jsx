import React, { useEffect, useState } from 'react';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import {
  AreaChart, Area, PieChart, Pie, Cell, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';
import {
  DollarSign, ShoppingBag, TrendingUp, Users, Star,
  RefreshCw, ArrowUpRight, ArrowDownRight
} from 'lucide-react';
import { useIsCompactScreen } from '@/hooks/useIsCompactScreen';

const fmt = (n) => {
  const num = Number(n || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(num);
};

const STATUS_COLORS = {
  Pending: '#f59e0b', Confirmed: '#3b82f6', 'In Production': '#8b5cf6',
  'Ready for Shipment': '#10b981', Delivered: '#22c55e', Cancelled: '#ef4444'
};
const COLORS = ['#6366f1','#10b981','#f59e0b','#ef4444','#3b82f6','#ec4899','#14b8a6','#8b5cf6'];

const TT = {
  contentStyle: { background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 },
  itemStyle: { color: '#e2e8f0' }, labelStyle: { color: '#94a3b8' }
};

function KPICard({ title, value, sub, icon: Icon, accent, trend, loading, onClick, className = '' }) {
  return (
    <div 
      onClick={onClick}
      className={`bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 p-3.5 sm:p-4 md:p-5 flex flex-col justify-between hover:shadow-md transition-all relative overflow-hidden group min-w-0 ${
        onClick ? 'cursor-pointer hover:-translate-y-1 hover:border-indigo-400 dark:hover:border-indigo-900/60 hover:bg-slate-50/20 dark:hover:bg-slate-950/20' : 'hover:-translate-y-0.5'
      } ${className}`}
    >
      <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: accent }} />
      <div className="flex justify-between items-start mb-2 sm:mb-3">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 truncate mr-1">{title}</span>
        <div className="p-1.5 sm:p-2 rounded-xl group-hover:scale-110 transition-transform duration-300 flex-shrink-0" style={{ background: accent + '22' }}>
          <Icon size={14} style={{ color: accent }} />
        </div>
      </div>
      <div className="text-base sm:text-xl md:text-2xl font-black text-slate-800 dark:text-slate-100 mb-1 truncate tabular-nums" title={typeof value === 'string' ? value : undefined}>
        {loading ? <span className="inline-block h-6 sm:h-7 w-20 sm:w-24 bg-slate-100 dark:bg-slate-800 animate-pulse rounded-lg" /> : value}
      </div>
      {sub && (
        <div className={`flex items-center gap-1 text-[11px] sm:text-xs truncate ${trend === 'up' ? 'text-emerald-500' : trend === 'down' ? 'text-rose-500' : 'text-slate-400 dark:text-slate-500'}`}>
          {trend === 'up' && <ArrowUpRight size={12} className="shrink-0" />}
          {trend === 'down' && <ArrowDownRight size={12} className="shrink-0" />}
          <span className="truncate">{sub}</span>
        </div>
      )}
    </div>
  );
}

function Card({ title, accent = '#6366f1', children }) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 p-3.5 sm:p-5 min-w-0 overflow-hidden">
      <div className="flex items-center gap-2 mb-3 sm:mb-4 pb-2.5 sm:pb-3 border-b border-slate-100 dark:border-slate-800">
        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: accent }} />
        <h3 className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 truncate">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function StatusBadge({ status }) {
  const c = STATUS_COLORS[status] || '#64748b';
  return (
    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold" style={{ background: c + '22', color: c }}>{status}</span>
  );
}

export default function SalesDashboardPage() {
  const navigate = useNavigate();
  const isCompact = useIsCompactScreen();
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [busy, setBusy]       = useState(false);

  const load = async (refresh = false) => {
    refresh ? setBusy(true) : setLoading(true);
    try { const r = await api.get('/dashboard/sales'); setData(r.data); }
    catch (e) { setError(e.message); }
    finally { setLoading(false); setBusy(false); }
  };

  useEffect(() => { load(); }, []);
  const d = data || {};

  return (
    <div className="space-y-4 sm:space-y-6 bg-[#F4F3FF] dark:bg-slate-950 -m-4 sm:-m-6 lg:-m-8 p-3.5 sm:p-6 lg:p-8 min-h-screen overflow-x-clip">
      {/* Responsive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <span>🧾 Sales Dashboard</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Order volumes, revenue metrics, conversion & customer growth</p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={busy}
          className="self-start sm:self-auto px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-all flex items-center gap-1.5 shadow-xs shrink-0"
        >
          <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm">⚠️ {error}</div>}

      {/* KPIs: 2 cols on phones (5th spans full), 3 on tablet, 5 on desktop */}
      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <KPICard title="Today's Revenue"   value={fmt(d.todaySales?.revenue)}  sub={`${d.todaySales?.orders || 0} orders`}           icon={DollarSign} accent="#10b981" loading={loading} onClick={() => navigate('/sales/list')} />
        <KPICard title="Month Revenue"     value={fmt(d.monthSales?.revenue)}  sub={`${d.monthSales?.orders || 0} orders`}            icon={TrendingUp}  accent="#6366f1" loading={loading} onClick={() => navigate('/sales/list')} />
        <KPICard title="Year Revenue"      value={fmt(d.yearSales?.revenue)}   sub={`${d.yearSales?.orders || 0} total`}              icon={ShoppingBag} accent="#8b5cf6" loading={loading} onClick={() => navigate('/sales/list')} />
        <KPICard title="Conversion Rate"   value={`${d.conversionRate || 0}%`} sub="Quote → Confirmed"                                icon={Star}        accent="#f59e0b" loading={loading} onClick={() => navigate('/sales/list')} />
        <KPICard title="New Customers"     value={d.newCustomers || 0}         sub={`of ${d.totalCustomers || 0} total`}              icon={Users}       accent="#ec4899" loading={loading} onClick={() => navigate('/parties/customers')} className="col-span-2 md:col-span-1" />
      </div>

      {/* Daily Chart + Status Pie */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        <div className="lg:col-span-2 min-w-0">
          <Card title="Daily Revenue (Last 14 Days)" accent="#10b981">
            <ResponsiveContainer width="100%" height={230}>
              <AreaChart data={Array.isArray(d?.dailySales) ? d.dailySales : []} margin={{ top: 5, right: isCompact ? 4 : 5, bottom: 0, left: isCompact ? -6 : 0 }}>
                <defs>
                  <linearGradient id="salG" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.1)" />
                <XAxis dataKey="date"    tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: '#94a3b8', fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => isCompact && Math.abs(v) >= 1000 ? `₹${(Number(v) / 1000).toFixed(0)}k` : fmt(v)}
                  width={isCompact ? 44 : 55}
                />
                <Tooltip {...TT} formatter={v => fmt(v)} />
                <Area type="monotone" dataKey="revenue" stroke="#10b981" strokeWidth={2} fill="url(#salG)" name="Revenue" dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </Card>
        </div>
        <Card title="Order Status Breakdown" accent="#6366f1">
          <ResponsiveContainer width="100%" height={isCompact ? 250 : 230}>
            <PieChart>
              <Pie
                data={Object.entries(d.orderStatusBreakdown || {}).map(([k, v]) => ({
                  name: k,
                  value: (v !== null && typeof v === 'object') ? Number(v.count ?? v.value ?? 0) : (Number(v) || 0)
                }))}
                cx="50%"
                cy={isCompact ? '40%' : '45%'}
                innerRadius={isCompact ? 34 : 40}
                outerRadius={isCompact ? 60 : 80}
                paddingAngle={3}
                dataKey="value"
              >
                {Object.keys(d.orderStatusBreakdown || {}).map((k, i) => (
                  <Cell key={k} fill={STATUS_COLORS[k] || COLORS[i % COLORS.length]} />
                ))}
              </Pie>
              <Tooltip {...TT} />
              <Legend wrapperStyle={{ fontSize: 11, color: '#94a3b8' }} />
            </PieChart>
          </ResponsiveContainer>
        </Card>
      </div>

      {/* Top Products + Top Customers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="Top Selling Products" accent="#f59e0b">
          <div className="space-y-3">
            {(d.topSellingProducts || []).map((p, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 text-[10px] font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-700 dark:text-slate-300 truncate mb-1">{p.name}</div>
                  <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400 rounded-full" style={{ width: `${Math.min(100, (p.revenue / (d.topSellingProducts[0]?.revenue || 1)) * 100)}%` }} />
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{fmt(p.revenue)}</div>
                  <div className="text-[10px] text-slate-400">{p.qty} units</div>
                </div>
              </div>
            ))}
            {!loading && (!d.topSellingProducts || d.topSellingProducts.length === 0) && (
              <p className="text-xs text-slate-400 text-center py-4">No sales data yet</p>
            )}
          </div>
        </Card>

        <Card title="Top Customers" accent="#ec4899">
          <div className="space-y-3">
            {(d.topCustomers || []).map((c, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-pink-50 dark:bg-pink-950/40 text-pink-600 dark:text-pink-400 text-[10px] font-bold flex items-center justify-center flex-shrink-0">{i + 1}</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-700 dark:text-slate-300 truncate">{c.name}</div>
                  <div className="text-[10px] text-slate-400">{c.orders} orders · {c.type}</div>
                </div>
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex-shrink-0">{fmt(c.revenue)}</span>
              </div>
            ))}
            {!loading && (!d.topCustomers || d.topCustomers.length === 0) && (
              <p className="text-xs text-slate-400 text-center py-4">No customer data yet</p>
            )}
          </div>
        </Card>
      </div>

      {/* Recent Orders */}
      <Card title="Recent Orders" accent="#3b82f6">
        {/* Mobile & Tablet Card List (< lg) */}
        <div className="lg:hidden">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="animate-pulse rounded-xl border border-slate-100 dark:border-slate-800 p-3 space-y-2">
                  <div className="flex justify-between gap-2">
                    <div className="h-3.5 bg-slate-100 dark:bg-slate-800 rounded w-24" />
                    <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-16" />
                  </div>
                  <div className="h-3.5 bg-slate-100 dark:bg-slate-800 rounded w-2/3" />
                  <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-full" />
                </div>
              ))}
            </div>
          ) : (!d.recentOrders || d.recentOrders.length === 0) ? (
            <p className="py-6 text-center text-slate-400 text-xs">No orders found</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {(d.recentOrders || []).map((o) => (
                <div
                  key={`mob-${o.id}`}
                  className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => navigate(`/sales/list?id=${o.id}&from=sales`)}
                        className="text-indigo-650 dark:text-indigo-400 font-semibold text-xs hover:underline cursor-pointer bg-transparent border-none p-0 text-left focus:outline-none truncate block max-w-full"
                      >
                        {o.referenceNo || `ORD-${o.id?.substring(0, 6)}`}
                      </button>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
                        {o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN') : '—'}
                      </span>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold text-xs tabular-nums">
                        {fmt(o.grandTotal || o.totalSubtotal)}
                      </span>
                      <StatusBadge status={o.status} />
                    </div>
                  </div>

                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/70 space-y-0.5">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 break-words">
                      {o.customerName}
                    </div>
                    {o.productNames && (
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 line-clamp-2 break-words">
                        {o.productNames}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Desktop Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800">
                {['Reference', 'Customer', 'Products', 'Amount', 'Status', 'Date'].map(h => (
                  <th key={h} className="pb-2 px-3 text-left text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(d.recentOrders || []).map(o => (
                <tr key={o.id} className="border-b border-slate-50 dark:border-slate-800/50 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-2.5 px-3">
                    <button
                      onClick={() => navigate(`/sales/list?id=${o.id}&from=sales`)}
                      className="text-indigo-650 dark:text-indigo-400 font-semibold text-xs hover:underline cursor-pointer bg-transparent border-none p-0 text-left focus:outline-none"
                    >
                      {o.referenceNo || `ORD-${o.id?.substring(0, 6)}`}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{o.customerName}</td>
                  <td className="py-2.5 px-3 text-slate-400 dark:text-slate-500 max-w-[160px] truncate">{o.productNames}</td>
                  <td className="py-2.5 px-3 text-emerald-600 dark:text-emerald-400 font-bold">{fmt(o.grandTotal || o.totalSubtotal)}</td>
                  <td className="py-2.5 px-3"><StatusBadge status={o.status} /></td>
                  <td className="py-2.5 px-3 text-slate-400 dark:text-slate-500 whitespace-nowrap text-xs">{o.createdAt ? new Date(o.createdAt).toLocaleDateString('en-IN') : '—'}</td>
                </tr>
              ))}
              {!loading && (!d.recentOrders || d.recentOrders.length === 0) && (
                <tr><td colSpan={6} className="py-6 text-center text-slate-400 text-xs">No orders found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
