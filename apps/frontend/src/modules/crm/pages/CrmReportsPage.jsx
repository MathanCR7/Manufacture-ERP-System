import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, FileDown } from 'lucide-react';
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
import { CrmStatusBadge } from '../components/CrmShared';
import { exportRowsToExcel, exportTableToPdf, formatDateShort, formatINR } from '../utils/crmUtils';

const COLORS = ['#4f46e5', '#10b981', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444'];

const REPORTS = [
  { key: 'funnel', label: 'Sales Funnel' },
  { key: 'quotationRegister', label: 'Quotation Register' },
  { key: 'winLoss', label: 'Win & Loss' },
  { key: 'orderBook', label: 'Order Book' },
  { key: 'salesPerformance', label: 'Sales Performance' },
  { key: 'activityReport', label: 'Activity Report' },
  { key: 'complaintAnalysis', label: 'Complaint Analysis' },
  { key: 'salesByRegion', label: 'Sales by Region' },
  { key: 'topCustomers', label: 'Top Customers' },
  { key: 'salesByProduct', label: 'Sales by Product' },
];

export default function CrmReportsPage({ bootstrap }) {
  const [active, setActive] = useState('funnel');
  const [filters, setFilters] = useState({ from: '', to: '', ownerId: '', region: '', customerId: '', product: '' });

  const { data, isLoading } = useQuery({
    queryKey: ['crm-reports', filters],
    queryFn: async () => (await api.get('/crm/reports', { params: filters })).data,
  });

  const getTableDef = () => {
    switch (active) {
      case 'funnel':
        return {
          title: 'Sales Funnel',
          cols: [
            { key: 'stage', label: 'Stage' },
            { key: 'count', label: 'Count' },
            { key: 'value', label: 'Value (₹)', render: (r) => formatINR(r.value) },
            { key: 'conversionPct', label: 'Conv %', render: (r) => (r.conversionPct === null ? '—' : `${r.conversionPct}%`) },
          ],
          rows: data?.funnel || [],
        };
      case 'quotationRegister':
        return {
          title: 'Quotation Register',
          cols: [
            { key: 'quoteNo', label: 'Quote' },
            { key: 'customer', label: 'Customer' },
            { key: 'owner', label: 'Owner' },
            { key: 'value', label: 'Value', render: (r) => formatINR(r.value) },
            { key: 'status', label: 'Status' },
            { key: 'ageDays', label: 'Age (days)' },
          ],
          rows: data?.quotationRegister || [],
        };
      case 'winLoss':
        return {
          title: 'Win & Loss Analysis',
          cols: [
            { key: 'reason', label: 'Lost Reason' },
            { key: 'count', label: 'Deals Lost' },
          ],
          rows: data?.winLoss?.lostReasons || [],
        };
      case 'orderBook':
        return {
          title: 'Order Book (Live ERP + CRM)',
          cols: [
            { key: 'source', label: 'Source' },
            { key: 'orderNo', label: 'Order #' },
            { key: 'customer', label: 'Customer' },
            { key: 'orderedQty', label: 'Ordered' },
            { key: 'dispatchedQty', label: 'Dispatched' },
            { key: 'pendingQty', label: 'Pending' },
            { key: 'value', label: 'Value', render: (r) => formatINR(r.value) },
            { key: 'dueDate', label: 'Due Date', render: (r) => formatDateShort(r.dueDate) },
          ],
          rows: data?.orderBook || [],
        };
      case 'salesPerformance':
        return {
          title: 'Sales Performance',
          cols: [
            { key: 'salesPerson', label: 'Sales Person' },
            { key: 'target', label: 'Target', render: (r) => formatINR(r.target) },
            { key: 'achieved', label: 'Achieved', render: (r) => formatINR(r.achieved) },
            { key: 'achievementPct', label: '%', render: (r) => (r.achievementPct === null ? '—' : `${r.achievementPct}%`) },
          ],
          rows: data?.salesPerformance || [],
        };
      case 'activityReport':
        return {
          title: 'Activity Report',
          cols: [
            { key: 'user', label: 'User' },
            { key: 'calls', label: 'Calls' },
            { key: 'visits', label: 'Visits' },
            { key: 'meetings', label: 'Meetings' },
            { key: 'emails', label: 'Emails' },
            { key: 'overdueTasks', label: 'Overdue' },
          ],
          rows: data?.activityReport || [],
        };
      case 'complaintAnalysis':
        return {
          title: 'Complaint Analysis',
          cols: [
            { key: 'product', label: 'Product' },
            { key: 'defect', label: 'Defect' },
            { key: 'count', label: 'Count' },
            { key: 'avgDaysToClose', label: 'Avg Days to Close', render: (r) => r.avgDaysToClose ?? '—' },
          ],
          rows: data?.complaintAnalysis || [],
        };
      case 'topCustomers':
        return {
          title: `Top Customers (${data?.meta?.revenueBasis || 'Live ERP'})`,
          cols: [
            { key: 'customer', label: 'Customer' },
            { key: 'docs', label: 'Documents' },
            { key: 'basis', label: 'Basis' },
            { key: 'value', label: 'Value', render: (r) => formatINR(r.value) },
          ],
          rows: data?.topCustomers || [],
        };
      case 'salesByProduct':
        return {
          title: `Sales by Product (${data?.meta?.revenueBasis || 'Live ERP'})`,
          cols: [
            { key: 'product', label: 'Product' },
            { key: 'qty', label: 'Qty' },
            { key: 'value', label: 'Taxable Value', render: (r) => formatINR(r.value) },
          ],
          rows: data?.salesByProduct || [],
        };
      default:
        return {
          title: 'Live Sales by Region (Zero Double-Counting)',
          cols: [
            { key: 'region', label: 'State / Region' },
            { key: 'invoicedValue', label: 'Invoiced Value', render: (r) => formatINR(r.invoicedValue) },
            { key: 'salesOrderValue', label: 'Sales Order Value', render: (r) => formatINR(r.salesOrderValue) },
            { key: 'docCount', label: 'Invoices' },
          ],
          rows: data?.salesByRegion || [],
        };
    }
  };

  const def = getTableDef();

  const renderChart = () => {
    if (!def.rows || def.rows.length === 0) {
      return <div className="h-56 flex items-center justify-center text-xs text-slate-400">No data matches these filters yet.</div>;
    }
    if (active === 'salesByRegion' || active === 'topCustomers') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={def.rows} dataKey="value" nameKey={active === 'salesByRegion' ? 'region' : 'customer'} innerRadius={52} outerRadius={86} paddingAngle={3}>
              {def.rows.map((_, idx) => <Cell key={idx} fill={COLORS[idx % COLORS.length]} />)}
            </Pie>
            <Tooltip formatter={(v) => formatINR(v)} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
          </PieChart>
        </ResponsiveContainer>
      );
    }
    if (active === 'orderBook') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={def.rows.slice(0, 12)}>
            <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
            <XAxis dataKey="orderNo" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="orderedQty" name="Ordered" fill="#4f46e5" radius={[4, 4, 0, 0]} />
            <Bar dataKey="dispatchedQty" name="Dispatched" fill="#10b981" radius={[4, 4, 0, 0]} />
            <Bar dataKey="pendingQty" name="Pending" fill="#f59e0b" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      );
    }
    if (active === 'salesPerformance') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={def.rows}>
            <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
            <XAxis dataKey="salesPerson" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip formatter={(v) => formatINR(v)} />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="target" name="Target" fill="#94a3b8" radius={[4, 4, 0, 0]} />
            <Bar dataKey="achieved" name="Achieved" fill="#10b981" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      );
    }
    if (active === 'activityReport') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={def.rows}>
            <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
            <XAxis dataKey="user" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            <Bar dataKey="calls" stackId="a" fill="#4f46e5" />
            <Bar dataKey="visits" stackId="a" fill="#10b981" />
            <Bar dataKey="meetings" stackId="a" fill="#0ea5e9" />
            <Bar dataKey="emails" stackId="a" fill="#f59e0b" />
          </BarChart>
        </ResponsiveContainer>
      );
    }
    const xKey = active === 'funnel' ? 'stage' : active === 'quotationRegister' ? 'quoteNo' : active === 'winLoss' ? 'reason' : active === 'salesByProduct' ? 'product' : 'defect';
    const yKey = active === 'salesByProduct' || active === 'quotationRegister' ? 'value' : 'count';
    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={def.rows.slice(0, 12)}>
          <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
          <XAxis dataKey={xKey} tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip formatter={yKey === 'value' ? (v) => formatINR(v) : undefined} />
          <Bar dataKey={yKey} radius={[6, 6, 0, 0]}>
            {def.rows.slice(0, 12).map((_, idx) => <Cell key={idx} fill={COLORS[idx % COLORS.length]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <div className="space-y-4 py-4">
      {/* Attractive Header */}
      <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-900 to-violet-900 p-5 text-white flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-indigo-200 mb-1">
            <BarChart3 className="h-3.5 w-3.5" /> Live ERP + CRM Analytics
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">CRM Reports Suite</h1>
          <p className="text-xs text-indigo-100/80">
            Revenue basis: <strong>{data?.meta?.revenueBasis || 'Live ERP'}</strong> · {data?.meta?.liveInvoicesCount ?? 0} Invoices · {data?.meta?.liveSalesOrdersCount ?? 0} Sales Orders · {data?.meta?.liveQuotationsCount ?? 0} ERP Quotations
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => exportRowsToExcel(def.rows, def.title, `crm-${active}.xlsx`)} className="h-9 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"><Download className="h-3.5 w-3.5" /> Excel</button>
          <button type="button" onClick={() => exportTableToPdf(def.title, `Filter: ${filters.from || 'All'} to ${filters.to || 'All'} | Basis: ${data?.meta?.revenueBasis || 'Live'}`, def.cols, def.rows, `crm-${active}.pdf`)} className="h-9 px-3.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"><FileDown className="h-3.5 w-3.5" /> PDF</button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
        <input type="date" value={filters.from} onChange={(e) => setFilters((p) => ({ ...p, from: e.target.value }))} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
        <input type="date" value={filters.to} onChange={(e) => setFilters((p) => ({ ...p, to: e.target.value }))} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
        <select value={filters.ownerId} onChange={(e) => setFilters((p) => ({ ...p, ownerId: e.target.value }))} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><option value="">All Sales Reps</option>{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
        <select value={filters.region} onChange={(e) => setFilters((p) => ({ ...p, region: e.target.value }))} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><option value="">All Regions</option>{(bootstrap?.states || []).map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}</select>
        <select value={filters.customerId} onChange={(e) => setFilters((p) => ({ ...p, customerId: e.target.value }))} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"><option value="">All Customers</option>{(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <input placeholder="Product keyword..." value={filters.product} onChange={(e) => setFilters((p) => ({ ...p, product: e.target.value }))} className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900" />
      </div>

      {/* Report Switcher */}
      <div className="flex flex-wrap gap-1.5">
        {REPORTS.map((r) => (
          <button key={r.key} type="button" onClick={() => setActive(r.key)} className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${active === r.key ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-indigo-300'}`}>{r.label}</button>
        ))}
      </div>

      {active === 'winLoss' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5"><span className="text-emerald-700 font-bold">Won Deals</span><p className="text-2xl font-black text-emerald-700 mt-0.5">{data?.winLoss?.won || 0} <span className="text-sm font-semibold">({formatINR(data?.winLoss?.wonValue)})</span></p></div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 dark:bg-rose-950/30 p-3.5"><span className="text-rose-700 font-bold">Lost Deals</span><p className="text-2xl font-black text-rose-700 mt-0.5">{data?.winLoss?.lost || 0} <span className="text-sm font-semibold">({formatINR(data?.winLoss?.lostValue)})</span></p></div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 dark:bg-indigo-950/30 p-3.5"><span className="text-indigo-700 font-bold">Win Rate</span><p className="text-2xl font-black text-indigo-700 mt-0.5">{data?.winLoss?.winRate === null || data?.winLoss?.winRate === undefined ? '—' : `${data.winLoss.winRate}%`}</p></div>
        </div>
      )}

      {/* Visual Chart Panel for every report */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-2">{def.title}</h3>
        <div className="h-64">{renderChart()}</div>
      </div>

      {/* Data Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shadow-xs">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
            <tr>{def.cols.map((c) => <th key={c.key} className="px-3 py-2.5 text-left font-extrabold text-[10px] uppercase tracking-wider text-slate-500">{c.label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <tr><td colSpan={def.cols.length} className="py-8 text-center text-slate-400">Loading report...</td></tr>
            ) : def.rows.length === 0 ? (
              <tr><td colSpan={def.cols.length} className="py-8 text-center text-slate-400">No records match these filters.</td></tr>
            ) : (
              def.rows.map((r, i) => (
                <tr key={i} className="hover:bg-indigo-50/40 dark:hover:bg-slate-800/40">
                  {def.cols.map((c) => (
                    <td key={c.key} className="px-3 py-2.5">
                      {c.key === 'status' ? <CrmStatusBadge status={r[c.key]} /> : c.render ? c.render(r) : r[c.key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
