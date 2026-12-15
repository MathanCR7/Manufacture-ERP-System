import React, { useState, useEffect } from 'react';
import { api } from '@/lib/axios';
import { 
  DollarSign, Download, FileSpreadsheet, FileText, Search, RefreshCw, X,
  TrendingUp, ShoppingBag, Package, CreditCard, BarChart2, PieChart as PieIcon, Layers
} from 'lucide-react';
import { 
  ResponsiveContainer, ComposedChart, Line, Bar, AreaChart, Area, BarChart, XAxis, YAxis, 
  CartesianGrid, Tooltip as RechartsTooltip, Legend 
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Pagination } from '@/components/ui/Pagination';
import DateRangeFilter from '@/components/reports/DateRangeFilter';
import ReportViewSwitcher from '@/components/reports/ReportViewSwitcher';
import { exportToCSV, exportToExcel, exportToPDF } from '@/utils/reportExportUtils';
import useCompanyStore from '@/app/store/companyStore';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import { useIsCompactScreen } from '@/hooks/useIsCompactScreen';

export default function SalesSummaryReportPage() {
  const companyName = useCompanyStore(s => s.company?.companyName) || 'Manufacturing ERP';
  const isCompact = useIsCompactScreen();

  const [dateFilter, setDateFilter] = useState({ datePreset: 'this_month', startDate: '', endDate: '' });
  const [viewMode, setViewMode] = useState('both');
  const [chartMode, setChartMode] = useState('composed'); // 'composed', 'area', 'orders'
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [reportData, setReportData] = useState({ data: [], aggregates: {}, trend: [], filterInfo: {}, pagination: {} });
  const [currentPage, setCurrentPage] = useState(1);

  const fetchReport = async (page = currentPage) => {
    setLoading(true);
    try {
      const params = {
        page,
        pageSize: 20,
        datePreset: dateFilter.datePreset,
        startDate: dateFilter.startDate,
        endDate: dateFilter.endDate
      };
      const res = await api.get('/reports/sales-summary', { params });
      setReportData(res.data || { data: [], aggregates: {}, trend: [], filterInfo: {}, pagination: {} });
    } catch (err) {
      console.error('Failed to load sales summary report', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(1);
    setCurrentPage(1);
  }, [dateFilter]);

  const handlePageChange = (p) => {
    setCurrentPage(p);
    fetchReport(p);
  };

  const aggs = reportData.aggregates || {};
  const orders = reportData.data || [];
  const trendData = reportData.trend || [];

  const filteredOrders = !searchTerm.trim()
    ? orders
    : fuzzyFilterAndSort(orders, searchTerm, (o) => [
        o.orderNumber,
        o.docNo,
        o.referenceNo,
        o.customer?.name,
      ]);

  // Recent orders bar data for quick comparison
  const recentOrdersBar = filteredOrders.slice(0, 7).map(o => ({
    name: o.orderNumber?.replace('ORD-', '') || 'Order',
    fullName: o.orderNumber || 'Order',
    amount: Number(o.grandTotal || 0),
    items: o.items?.length || 1
  }));

  const columns = [
    { header: 'Order #', accessor: (r) => r.orderNumber || r.docNo || r.referenceNo || 'N/A' },
    { header: 'Channel', accessor: (r) => (r.orderSource === 'CUSTOMER_PORTAL' || r.orderMode === 'CUSTOMER_PORTAL') ? 'Customer Side Order' : 'Internal ERP / POS' },
    { header: 'Customer', accessor: (r) => r.customer?.name || 'Walk-in Customer' },
    { header: 'Date', accessor: (r) => r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN') : '-' },
    { header: 'Items', accessor: (r) => r.items?.length || 0 },
    { header: 'Total (₹)', accessor: (r) => `₹${Number(r.grandTotal || 0).toLocaleString('en-IN')}` },
    { header: 'Type', accessor: (r) => r.type || 'Invoice' },
    { header: 'Status', accessor: (r) => r.status || 'Confirmed' }
  ];

  const handleExportCSV = () => {
    exportToCSV('Sales_Summary_Report', columns, filteredOrders);
  };

  const handleExportExcel = () => {
    exportToExcel('Sales_Summary_Report', 'Sales Summary', columns, filteredOrders);
  };

  const handleExportPDF = () => {
    exportToPDF({
      title: 'Sales & Revenue Summary Report',
      subtitle: `Period: ${reportData.filterInfo?.label || 'Custom'} (${reportData.filterInfo?.startDate?.split('T')[0]} to ${reportData.filterInfo?.endDate?.split('T')[0]})`,
      columns,
      data: filteredOrders,
      companyName,
      summaryCards: [
        { label: 'Total Revenue', value: `₹${Number(aggs.totalRevenue || 0).toLocaleString('en-IN')}` },
        { label: 'Total Orders', value: aggs.totalOrders || 0 },
        { label: 'Units Sold', value: aggs.totalUnitsSold || '0' },
        { label: 'Avg Order Value', value: `₹${Number(aggs.avgOrderValue || 0).toLocaleString('en-IN')}` }
      ]
    });
  };

  return (
    <div className="w-full max-w-full overflow-x-clip px-3 sm:px-5 py-3 space-y-3 mx-auto text-xs">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
        <div className="min-w-0">
          <h1 className="text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-emerald-500 shrink-0" />
            <span className="truncate">Sales &amp; Revenue Summary Report</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Revenue trends, orders volume, units dispatched, and average transaction metrics.
          </p>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 self-start lg:self-auto flex-wrap w-full lg:w-auto">
          <ReportViewSwitcher viewMode={viewMode} onChange={setViewMode} className="w-full sm:w-auto justify-center" />
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              onClick={handleExportCSV}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 h-8 rounded-lg border-slate-200 dark:border-slate-800 text-xs font-semibold px-2.5 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>CSV</span>
            </Button>
            <Button
              variant="outline"
              onClick={handleExportExcel}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 h-8 rounded-lg border-slate-200 dark:border-slate-800 text-xs font-semibold px-2.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>Excel</span>
            </Button>
            <Button
              onClick={handleExportPDF}
              className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs px-2.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Print PDF</span>
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <Card className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs min-w-0">
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Total Revenue</p>
              <h3 className="text-sm sm:text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums truncate" title={`₹${Number(aggs.totalRevenue || 0).toLocaleString('en-IN')}`}>
                ₹{Number(aggs.totalRevenue || 0).toLocaleString('en-IN')}
              </h3>
            </div>
            <div className="p-1.5 sm:p-2 bg-emerald-500/10 text-emerald-500 rounded-lg shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs min-w-0">
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Orders Count</p>
              <h3 className="text-sm sm:text-xl font-black text-slate-900 dark:text-white mt-0.5 tabular-nums truncate">
                {aggs.totalOrders || 0}
              </h3>
              <p
                className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5 truncate"
                title={`Customer Side Orders: ${aggs.customerPortalOrders || 0} (₹${Number(aggs.customerPortalRevenue || 0).toLocaleString('en-IN')})`}
              >
                Customer Side Orders: {aggs.customerPortalOrders || 0} (₹{Number(aggs.customerPortalRevenue || 0).toLocaleString('en-IN')})
              </p>
            </div>
            <div className="p-1.5 sm:p-2 bg-indigo-500/10 text-indigo-500 rounded-lg shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs min-w-0">
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Units Dispatched</p>
              <h3 className="text-sm sm:text-xl font-black text-indigo-600 dark:text-indigo-400 mt-0.5 tabular-nums truncate">
                {Number(aggs.totalUnitsSold || 0).toLocaleString()}
              </h3>
            </div>
            <div className="p-1.5 sm:p-2 bg-blue-500/10 text-blue-500 rounded-lg shrink-0">
              <Package className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs min-w-0">
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Avg Order Value</p>
              <h3 className="text-sm sm:text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums truncate" title={`₹${Number(aggs.avgOrderValue || 0).toLocaleString('en-IN')}`}>
                ₹{Number(aggs.avgOrderValue || 0).toLocaleString('en-IN')}
              </h3>
            </div>
            <div className="p-1.5 sm:p-2 bg-amber-500/10 text-amber-500 rounded-lg shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Date Filter & Search */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 bg-white dark:bg-slate-900 p-2 sm:p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <DateRangeFilter
            value={dateFilter}
            onChange={setDateFilter}
          />
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-60 min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search order # or customer..."
              className="h-8 pl-8 pr-7 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => fetchReport(currentPage)}
            disabled={loading}
            className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      </div>

      {/* CHART VIEW */}
      {(viewMode === 'chart' || viewMode === 'both') && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Trend Chart: Composed (Line + Bar Overlay) or Area */}
          <Card className="lg:col-span-2 min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs p-3 sm:p-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span className="truncate">Sales Trend: Revenue (Line) &amp; Order Volume (Bar Overlay)</span>
                </h3>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  Dual-axis ERP analysis: Monitor monetary velocity alongside order throughput
                </p>
              </div>

              {/* Chart Mode Switcher */}
              <div className="flex w-full sm:w-auto items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 self-start sm:self-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setChartMode('composed')}
                  className={`flex-1 sm:flex-none px-2 py-1 sm:py-0.5 rounded text-[11px] font-semibold transition-all text-center whitespace-nowrap ${
                    chartMode === 'composed'
                      ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Line + Bar
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('area')}
                  className={`flex-1 sm:flex-none px-2 py-1 sm:py-0.5 rounded text-[11px] font-semibold transition-all text-center whitespace-nowrap ${
                    chartMode === 'area'
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Area Trend
                </button>
              </div>
            </div>

            <div className="h-52 sm:h-56 w-full min-w-0">
              {trendData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  {chartMode === 'composed' ? (
                    /* ComposedChart: Line chart with Bar overlay for orders */
                    <ComposedChart data={trendData} margin={{ top: 5, right: isCompact ? 4 : 15, left: isCompact ? -12 : -5, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.12} />
                      <XAxis dataKey="date" tick={{ fontSize: 9 }} stroke="#64748b" />
                      <YAxis
                        yAxisId="left"
                        width={isCompact ? 44 : 60}
                        tick={{ fontSize: 9 }}
                        stroke="#64748b"
                        tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`}
                      />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        width={isCompact ? 28 : 40}
                        tick={{ fontSize: 9 }}
                        stroke="#64748b"
                        allowDecimals={false}
                      />
                      <RechartsTooltip 
                        formatter={(val, name) => [
                          name === 'Revenue (₹)' ? `₹${Number(val).toLocaleString('en-IN')}` : `${val} Orders`,
                          name
                        ]}
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                      />
                      <Legend verticalAlign="top" height={24} iconSize={8} wrapperStyle={{ fontSize: '11px' }} />
                      <Bar yAxisId="right" dataKey="orders" name="Orders Count" fill="#6366f1" opacity={0.35} radius={[3, 3, 0, 0]} />
                      <Line yAxisId="left" type="monotone" dataKey="revenue" name="Revenue (₹)" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3, fill: '#10b981' }} activeDot={{ r: 5 }} />
                    </ComposedChart>
                  ) : (
                    /* AreaChart: Classic smooth area */
                    <AreaChart data={trendData} margin={{ top: 5, right: 15, left: -10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="salesGradCompact" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.12} />
                      <XAxis dataKey="date" tick={{ fontSize: 9 }} stroke="#64748b" />
                      <YAxis tick={{ fontSize: 9 }} stroke="#64748b" tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} />
                      <RechartsTooltip 
                        formatter={(val) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Revenue']}
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                      />
                      <Area type="monotone" dataKey="revenue" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#salesGradCompact)" />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                  No trend data available for selected period.
                </div>
              )}
            </div>
          </Card>

          {/* Secondary Comparison Chart: Recent Order Sizes (Bar) */}
          <Card className="min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs p-3 sm:p-3.5">
            <div className="flex items-center justify-between mb-2">
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <BarChart2 className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="truncate">Recent Order Ticket Sizes (₹)</span>
                </h3>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Order-level size comparison</p>
              </div>
            </div>
            <div className="h-52 sm:h-56 w-full min-w-0">
              {recentOrdersBar.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={recentOrdersBar} margin={{ top: 5, right: 10, left: -5, bottom: 15 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.12} />
                    <XAxis dataKey="name" tick={{ fontSize: 9 }} angle={-20} textAnchor="end" stroke="#64748b" />
                    <YAxis tick={{ fontSize: 9 }} stroke="#64748b" tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} />
                    <RechartsTooltip 
                      formatter={(val, _, props) => [`₹${Number(val).toLocaleString('en-IN')}`, props.payload.fullName]}
                      contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                    />
                    <Bar dataKey="amount" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                  No orders recorded.
                </div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* TABLE VIEW */}
      {(viewMode === 'table' || viewMode === 'both') && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
          {/* Mobile & Tablet Cards (< lg) */}
          <div className="lg:hidden">
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 p-2.5 sm:p-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="animate-pulse rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5 bg-slate-50/40 dark:bg-slate-900">
                    <div className="flex justify-between gap-2">
                      <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-28" />
                      <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-16" />
                    </div>
                    <div className="h-3.5 bg-slate-200 dark:bg-slate-700 rounded w-2/3" />
                    <div className="grid grid-cols-3 gap-2">
                      <div className="h-7 bg-slate-200 dark:bg-slate-700 rounded" />
                      <div className="h-7 bg-slate-200 dark:bg-slate-700 rounded" />
                      <div className="h-7 bg-slate-200 dark:bg-slate-700 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="py-10 px-4 text-center text-slate-400 dark:text-slate-500">
                <ShoppingBag className="w-8 h-8 mx-auto mb-1.5 opacity-30" />
                No sales orders found matching the filter criteria.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 md:divide-y-0 md:grid md:grid-cols-2 md:gap-3 md:p-3">
                {filteredOrders.map((order) => {
                  const isPortalOrder = order.orderSource === 'CUSTOMER_PORTAL' || order.orderMode === 'CUSTOMER_PORTAL';
                  const statusLower = (order.status || '').toLowerCase();
                  const statusCls =
                    statusLower === 'confirmed' || statusLower === 'delivered'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : statusLower === 'cancelled'
                      ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800';

                  return (
                    <div
                      key={`mob-${order.id}`}
                      className="p-3 sm:p-3.5 md:rounded-xl md:border md:border-slate-200/80 md:dark:border-slate-800 md:bg-slate-50/40 md:dark:bg-slate-900/60 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-mono font-bold text-slate-900 dark:text-white text-xs truncate">
                            {order.orderNumber || order.docNo || order.referenceNo || 'N/A'}
                          </div>
                          {isPortalOrder && (
                            <span className="inline-flex items-center px-1.5 py-0.5 mt-1 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800">
                              Customer Side Order
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {order.type || 'Invoice'}
                          </span>
                          <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${statusCls}`}>
                            {order.status || 'Confirmed'}
                          </span>
                        </div>
                      </div>

                      <div className="font-semibold text-slate-800 dark:text-slate-200 text-xs break-words">
                        {order.customer?.name || 'Walk-in Customer'}
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-2">
                        <div className="min-w-0">
                          <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Date</span>
                          <span className="text-slate-600 dark:text-slate-300 font-medium block truncate">
                            {order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN') : '-'}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Items</span>
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                            {order.items?.length || 0}
                          </span>
                        </div>
                        <div className="min-w-0 text-right">
                          <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Total</span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums block truncate">
                            ₹{Number(order.grandTotal || 0).toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop Table View (>= lg) */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-[11.5px] border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 font-semibold uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3">Order #</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3 text-center">Items</th>
                  <th className="py-2.5 px-3 text-right">Total Amount</th>
                  <th className="py-2.5 px-3 text-center">Type</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={7} className="py-3 px-3 bg-slate-50/50 dark:bg-slate-800/20">
                        <div className="h-3.5 bg-slate-200 dark:bg-slate-700 rounded w-full"></div>
                      </td>
                    </tr>
                  ))
                ) : filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400 dark:text-slate-500">
                      <ShoppingBag className="w-8 h-8 mx-auto mb-1.5 opacity-30" />
                      No sales orders found matching the filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => {
                    const isPortalOrder = order.orderSource === 'CUSTOMER_PORTAL' || order.orderMode === 'CUSTOMER_PORTAL';
                    return (
                    <tr key={order.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                        <div>{order.orderNumber || order.docNo || order.referenceNo || 'N/A'}</div>
                        {isPortalOrder && (
                          <span className="inline-flex items-center px-1.5 py-0.5 mt-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800">
                            Customer Side Order
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-800 dark:text-slate-200">
                        {order.customer?.name || 'Walk-in Customer'}
                      </td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                        {order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN') : '-'}
                      </td>
                      <td className="py-2 px-3 text-center text-slate-600 dark:text-slate-300">
                        {order.items?.length || 0}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                        ₹{Number(order.grandTotal || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {order.type || 'Invoice'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                          (order.status || '').toLowerCase() === 'confirmed' || (order.status || '').toLowerCase() === 'delivered'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : (order.status || '').toLowerCase() === 'cancelled'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                        }`}>
                          {order.status || 'Confirmed'}
                        </span>
                      </td>
                    </tr>
                  );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* High-density Pagination Footer */}
          <div className="px-2 sm:px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 max-w-full overflow-x-auto">
            <Pagination
              currentPage={reportData.pagination?.page || currentPage}
              totalPages={reportData.pagination?.totalPages || 1}
              totalRecords={reportData.pagination?.totalRecords || filteredOrders.length}
              pageSize={reportData.pagination?.pageSize || 20}
              onPageChange={handlePageChange}
            />
          </div>
        </div>
      )}
    </div>
  );
}
