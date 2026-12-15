import React, { useState, useEffect } from 'react';
import { api } from '@/lib/axios';
import { 
  Clock, Download, FileSpreadsheet, FileText, Search, RefreshCw, X,
  AlertTriangle, ShieldAlert, CheckCircle2, DollarSign, Archive, Layers, BarChart2, PieChart as PieIcon
} from 'lucide-react';
import { 
  ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, 
  CartesianGrid, Tooltip as RechartsTooltip, Legend 
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Pagination } from '@/components/ui/Pagination';
import ReportViewSwitcher from '@/components/reports/ReportViewSwitcher';
import { exportToCSV, exportToExcel, exportToPDF } from '@/utils/reportExportUtils';
import useCompanyStore from '@/app/store/companyStore';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import { useIsCompactScreen } from '@/hooks/useIsCompactScreen';

const BUCKET_COLORS = {
  '0-30': '#10b981',
  '31-60': '#3b82f6',
  '61-90': '#f59e0b',
  '90+': '#ef4444'
};

export default function StockAgingReportPage() {
  const companyName = useCompanyStore(s => s.company?.companyName) || 'Manufacturing ERP';
  const isCompact = useIsCompactScreen();

  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedBucket, setSelectedBucket] = useState('All');
  const [viewMode, setViewMode] = useState('both');
  const [chartMode, setChartMode] = useState('grouped'); // 'grouped' | 'ranked' | 'valuation'
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [reportData, setReportData] = useState({ data: [], buckets: {}, pagination: {} });
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    const fetchCats = async () => {
      try {
        const res = await api.get('/categories');
        if (res.data?.data) {
          setCategories(res.data.data);
        } else if (Array.isArray(res.data)) {
          setCategories(res.data);
        }
      } catch (err) {
        // Silent fallback
      }
    };
    fetchCats();
  }, []);

  const fetchReport = async (page = currentPage) => {
    setLoading(true);
    try {
      const params = {
        page,
        pageSize: 20,
        categoryId: selectedCategory !== 'All' ? selectedCategory : undefined
      };
      const res = await api.get('/reports/stock-aging', { params });
      setReportData(res.data || { data: [], buckets: {}, pagination: {} });
    } catch (err) {
      console.error('Failed to load stock aging report', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(1);
    setCurrentPage(1);
  }, [selectedCategory]);

  const handlePageChange = (p) => {
    setCurrentPage(p);
    fetchReport(p);
  };

  const buckets = reportData.buckets || {
    '0-30': { count: 0, totalValuation: 0 },
    '31-60': { count: 0, totalValuation: 0 },
    '61-90': { count: 0, totalValuation: 0 },
    '90+': { count: 0, totalValuation: 0 }
  };

  let items = reportData.data || [];
  if (selectedBucket !== 'All') {
    items = items.filter(r => r.agingBucket === selectedBucket);
  }
  if (searchTerm.trim()) {
    items = fuzzyFilterAndSort(items, searchTerm, (r) => {
      const cat = typeof r.category === 'object' && r.category !== null ? (r.category.name || '') : String(r.category || '');
      return [r.name, r.code, cat];
    });
  }

  // Dual-metric comparison grouped data: Valuation ₹ vs Batch Count per age bucket
  const agingGroupedData = [
    { 
      name: '0-30d Fresh', 
      valuation: Number(buckets['0-30']?.totalValuation || 0), 
      batches: Number(buckets['0-30']?.count || 0) 
    },
    { 
      name: '31-60d Normal', 
      valuation: Number(buckets['31-60']?.totalValuation || 0), 
      batches: Number(buckets['31-60']?.count || 0) 
    },
    { 
      name: '61-90d Slow', 
      valuation: Number(buckets['61-90']?.totalValuation || 0), 
      batches: Number(buckets['61-90']?.count || 0) 
    },
    { 
      name: '90+d Critical', 
      valuation: Number(buckets['90+']?.totalValuation || 0), 
      batches: Number(buckets['90+']?.count || 0) 
    }
  ];

  // Ranked Horizontal Bar Data: Top Aged Products locking up capital
  const rankedAgedProducts = [...items]
    .sort((a, b) => (Number(b.stockValuation) || 0) - (Number(a.stockValuation) || 0))
    .slice(0, 6)
    .map(p => ({
      name: p.name?.length > 15 ? `${p.name.substring(0, 15)}...` : (p.name || p.code),
      valuation: Number(p.stockValuation || 0),
      ageDays: p.ageDays || 0,
      fill: BUCKET_COLORS[p.agingBucket] || '#6366f1'
    }));

  // Valuation Histogram Data
  const agingBucketBarData = [
    { name: '0-30d (Fresh)', valuation: Number(buckets['0-30']?.totalValuation || 0), fill: BUCKET_COLORS['0-30'] },
    { name: '31-60d (Normal)', valuation: Number(buckets['31-60']?.totalValuation || 0), fill: BUCKET_COLORS['31-60'] },
    { name: '61-90d (Slow)', valuation: Number(buckets['61-90']?.totalValuation || 0), fill: BUCKET_COLORS['61-90'] },
    { name: '90+d (Critical)', valuation: Number(buckets['90+']?.totalValuation || 0), fill: BUCKET_COLORS['90+'] }
  ];

  // Capital Share Composition Donut Data
  const agingCapitalPieData = [
    { name: '0-30 Days', value: Number(buckets['0-30']?.totalValuation || 0), color: BUCKET_COLORS['0-30'] },
    { name: '31-60 Days', value: Number(buckets['31-60']?.totalValuation || 0), color: BUCKET_COLORS['31-60'] },
    { name: '61-90 Days', value: Number(buckets['61-90']?.totalValuation || 0), color: BUCKET_COLORS['61-90'] },
    { name: '90+ Days', value: Number(buckets['90+']?.totalValuation || 0), color: BUCKET_COLORS['90+'] }
  ].filter(d => d.value > 0);

  const columns = [
    { header: 'Product Code', accessor: (r) => r.code || 'N/A' },
    { header: 'Product Name', accessor: (r) => r.name || '' },
    { header: 'Category', accessor: (r) => r.category || 'General' },
    { header: 'Current Stock', accessor: (r) => Number(r.currentStock || 0).toLocaleString() },
    { header: 'Unit Cost', accessor: (r) => `₹${Number(r.totalCost || 0).toFixed(2)}` },
    { header: 'Stock Valuation', accessor: (r) => `₹${Number(r.stockValuation || 0).toLocaleString('en-IN')}` },
    { header: 'Age (Days)', accessor: (r) => `${r.ageDays} days` },
    { header: 'Aging Bucket', accessor: (r) => r.agingBucket },
    { header: 'Last Production', accessor: (r) => r.lastProductionDate ? new Date(r.lastProductionDate).toLocaleDateString() : 'N/A' }
  ];

  const handleExportCSV = () => {
    exportToCSV('Stock_Aging_Analysis_Report', columns, items);
  };

  const handleExportExcel = () => {
    exportToExcel('Stock_Aging_Analysis_Report', 'Stock Aging', columns, items);
  };

  const handleExportPDF = () => {
    exportToPDF({
      title: 'Inventory Stock Aging & Shelf-Life Report',
      subtitle: `Filter: ${selectedCategory !== 'All' ? selectedCategory : 'All Categories'} | Bucket: ${selectedBucket}`,
      columns,
      data: items,
      companyName,
      summaryCards: [
        { label: '0-30 Days (Active)', value: `₹${Number(buckets['0-30']?.totalValuation || 0).toLocaleString('en-IN')} (${buckets['0-30']?.count || 0} items)` },
        { label: '31-60 Days', value: `₹${Number(buckets['31-60']?.totalValuation || 0).toLocaleString('en-IN')} (${buckets['31-60']?.count || 0} items)` },
        { label: '61-90 Days (Slow)', value: `₹${Number(buckets['61-90']?.totalValuation || 0).toLocaleString('en-IN')} (${buckets['61-90']?.count || 0} items)` },
        { label: '90+ Days (Critical)', value: `₹${Number(buckets['90+']?.totalValuation || 0).toLocaleString('en-IN')} (${buckets['90+']?.count || 0} items)` }
      ]
    });
  };

  const getBucketBadge = (bucket) => {
    switch (bucket) {
      case '0-30':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
      case '31-60':
        return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800';
      case '61-90':
        return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
      case '90+':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 font-bold';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300';
    }
  };

  const totalAtRisk = (buckets['61-90']?.totalValuation || 0) + (buckets['90+']?.totalValuation || 0);

  return (
    <div className="w-full max-w-full overflow-x-clip px-3 sm:px-5 py-3 space-y-3 mx-auto text-xs">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
        <div className="min-w-0">
          <h1 className="text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="w-5 h-5 text-indigo-500 shrink-0" />
            <span className="truncate">Stock Aging &amp; Inventory Shelf-Life Report</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Analyze finished inventory age buckets (0–30, 31–60, 61–90, 90+ days), prevent obsolescence, and unlock stagnant capital.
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

      {/* Aging Bucket KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {/* 0-30 Days */}
        <Card 
          onClick={() => setSelectedBucket(selectedBucket === '0-30' ? 'All' : '0-30')}
          className={`cursor-pointer transition-all duration-200 bg-white dark:bg-slate-900 border rounded-xl shadow-xs hover:border-emerald-500 min-w-0 ${
            selectedBucket === '0-30' ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200/80 dark:border-slate-800'
          }`}
        >
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">0 - 30d (Fresh)</p>
              </div>
              <h3 className="text-sm sm:text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums truncate" title={`₹${Number(buckets['0-30']?.totalValuation || 0).toLocaleString('en-IN')}`}>
                ₹{Number(buckets['0-30']?.totalValuation || 0).toLocaleString('en-IN')}
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">{buckets['0-30']?.count || 0} batches</p>
            </div>
            <div className="p-1.5 sm:p-2 bg-emerald-500/10 text-emerald-500 rounded-lg shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        {/* 31-60 Days */}
        <Card 
          onClick={() => setSelectedBucket(selectedBucket === '31-60' ? 'All' : '31-60')}
          className={`cursor-pointer transition-all duration-200 bg-white dark:bg-slate-900 border rounded-xl shadow-xs hover:border-blue-500 min-w-0 ${
            selectedBucket === '31-60' ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200/80 dark:border-slate-800'
          }`}
        >
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">31 - 60d (Normal)</p>
              </div>
              <h3 className="text-sm sm:text-xl font-black text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums truncate" title={`₹${Number(buckets['31-60']?.totalValuation || 0).toLocaleString('en-IN')}`}>
                ₹{Number(buckets['31-60']?.totalValuation || 0).toLocaleString('en-IN')}
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">{buckets['31-60']?.count || 0} batches</p>
            </div>
            <div className="p-1.5 sm:p-2 bg-blue-500/10 text-blue-500 rounded-lg shrink-0">
              <Layers className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        {/* 61-90 Days */}
        <Card 
          onClick={() => setSelectedBucket(selectedBucket === '61-90' ? 'All' : '61-90')}
          className={`cursor-pointer transition-all duration-200 bg-white dark:bg-slate-900 border rounded-xl shadow-xs hover:border-amber-500 min-w-0 ${
            selectedBucket === '61-90' ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-slate-200/80 dark:border-slate-800'
          }`}
        >
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"></span>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">61 - 90d (Slow)</p>
              </div>
              <h3 className="text-sm sm:text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums truncate" title={`₹${Number(buckets['61-90']?.totalValuation || 0).toLocaleString('en-IN')}`}>
                ₹{Number(buckets['61-90']?.totalValuation || 0).toLocaleString('en-IN')}
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">{buckets['61-90']?.count || 0} batches</p>
            </div>
            <div className="p-1.5 sm:p-2 bg-amber-500/10 text-amber-500 rounded-lg shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        {/* 90+ Days */}
        <Card 
          onClick={() => setSelectedBucket(selectedBucket === '90+' ? 'All' : '90+')}
          className={`cursor-pointer transition-all duration-200 bg-white dark:bg-slate-900 border rounded-xl shadow-xs hover:border-rose-500 min-w-0 ${
            selectedBucket === '90+' ? 'border-rose-500 ring-2 ring-rose-500/20' : 'border-slate-200/80 dark:border-slate-800'
          }`}
        >
          <CardContent className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">90+d (Critical)</p>
              </div>
              <h3 className="text-sm sm:text-xl font-black text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums truncate" title={`₹${Number(buckets['90+']?.totalValuation || 0).toLocaleString('en-IN')}`}>
                ₹{Number(buckets['90+']?.totalValuation || 0).toLocaleString('en-IN')}
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">{buckets['90+']?.count || 0} batches</p>
            </div>
            <div className="p-1.5 sm:p-2 bg-rose-500/10 text-rose-500 rounded-lg shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Warning banner if high value in 61+ days */}
      {totalAtRisk > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-300 text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>Capital Attention Required:</strong> ₹{totalAtRisk.toLocaleString('en-IN')} of inventory is older than 60 days.
            </span>
          </div>
          {selectedBucket !== 'All' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedBucket('All')}
              className="text-xs font-semibold h-7 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 px-2 shrink-0"
            >
              Clear Filter
            </Button>
          )}
        </div>
      )}

      {/* Filters Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 bg-white dark:bg-slate-900 p-2 sm:p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            aria-label="Filter by product category"
            className="h-8 w-full sm:w-auto min-w-[140px] max-w-full px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <div className="flex w-full sm:w-auto items-center overflow-x-auto no-scrollbar bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
            {['All', '0-30', '31-60', '61-90', '90+'].map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setSelectedBucket(b)}
                className={`flex-1 sm:flex-none px-2 py-1 rounded-md text-xs font-medium transition-all text-center whitespace-nowrap ${
                  selectedBucket === b
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {b === 'All' ? 'All' : `${b}d`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-60 min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search product code or name..."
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

      {/* CHART VIEW (Shown when viewMode is 'chart' or 'both') */}
      {(viewMode === 'chart' || viewMode === 'both') && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Primary Chart Card with Interactive Mode Switcher */}
          <Card className="lg:col-span-2 min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs p-3 sm:p-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2.5">
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <BarChart2 className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span className="truncate">
                    {chartMode === 'grouped' ? 'Aging Bucket Comparison (Valuation vs Batches)' :
                     chartMode === 'ranked' ? 'Top Aged Inventory by Capital Value (Ranked)' :
                     'Working Capital Tied Across Age Buckets (₹)'}
                  </span>
                </h3>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  {chartMode === 'grouped' ? 'Dual-axis comparison of tied capital value (₹) and batch frequencies' :
                   chartMode === 'ranked' ? 'Horizontal ranking of highest-value stagnant products with shelf age' :
                   'Inventory valuation distribution across 0-30, 31-60, 61-90, 90+ days'}
                </p>
              </div>

              {/* Chart Mode Switcher Pills */}
              <div className="flex flex-wrap sm:flex-nowrap w-full sm:w-auto items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-0.5 rounded-lg shrink-0 self-start sm:self-auto border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setChartMode('grouped')}
                  className={`flex-1 sm:flex-none px-2 py-1 sm:py-0.5 rounded text-[10px] font-semibold transition-all text-center whitespace-nowrap ${
                    chartMode === 'grouped'
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Grouped Comparison
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('ranked')}
                  className={`flex-1 sm:flex-none px-2 py-1 sm:py-0.5 rounded text-[10px] font-semibold transition-all text-center whitespace-nowrap ${
                    chartMode === 'ranked'
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Top Aged (Ranked)
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('valuation')}
                  className={`flex-1 sm:flex-none px-2 py-1 sm:py-0.5 rounded text-[10px] font-semibold transition-all text-center whitespace-nowrap ${
                    chartMode === 'valuation'
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Valuation Bar
                </button>
              </div>
            </div>

            <div className="h-52 sm:h-56 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'grouped' ? (
                  /* Dual-Axis Grouped Bar Chart */
                  <BarChart data={agingGroupedData} margin={{ top: 5, right: isCompact ? 2 : 15, left: isCompact ? -12 : -5, bottom: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.12} />
                    <XAxis dataKey="name" tick={{ fontSize: 9.5 }} stroke="#64748b" />
                    <YAxis 
                      yAxisId="val" 
                      width={isCompact ? 40 : 58}
                      tick={{ fontSize: 9 }} 
                      stroke="#6366f1" 
                      tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} 
                    />
                    <YAxis 
                      yAxisId="cnt" 
                      orientation="right" 
                      width={isCompact ? 26 : 36}
                      tick={{ fontSize: 9 }} 
                      stroke="#10b981" 
                    />
                    <RechartsTooltip 
                      formatter={(val, name) => [
                        name === 'Valuation (₹)' ? `₹${Number(val).toLocaleString('en-IN')}` : `${val} Batches`,
                        name
                      ]}
                      contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                    />
                    <Legend verticalAlign="top" height={24} iconSize={8} wrapperStyle={{ fontSize: '10.5px' }} />
                    <Bar yAxisId="val" dataKey="valuation" name="Valuation (₹)" fill="#6366f1" radius={[3, 3, 0, 0]} />
                    <Bar yAxisId="cnt" dataKey="batches" name="Batch Count" fill="#10b981" radius={[3, 3, 0, 0]} />
                  </BarChart>
                ) : chartMode === 'ranked' ? (
                  /* Ranked Horizontal Bar Chart for Top Aged Items */
                  rankedAgedProducts.length > 0 ? (
                    <BarChart layout="vertical" data={rankedAgedProducts} margin={{ top: 5, right: isCompact ? 8 : 15, left: isCompact ? 0 : 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#334155" opacity={0.12} />
                      <XAxis 
                        type="number" 
                        tick={{ fontSize: 9 }} 
                        stroke="#64748b" 
                        tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} 
                      />
                      <YAxis 
                        dataKey="name" 
                        type="category" 
                        tick={{ fontSize: 9 }} 
                        stroke="#64748b" 
                        width={isCompact ? 76 : 90} 
                      />
                      <RechartsTooltip 
                        formatter={(val, _, item) => [
                          `₹${Number(val).toLocaleString('en-IN')} (${item.payload.ageDays} days in stock)`,
                          'Tied Capital'
                        ]}
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                      />
                      <Bar dataKey="valuation" name="Valuation (₹)" radius={[0, 4, 4, 0]}>
                        {rankedAgedProducts.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  ) : (
                    <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                      No aged inventory items recorded.
                    </div>
                  )
                ) : (
                  /* Valuation Bar Chart across buckets */
                  <BarChart data={agingBucketBarData} margin={{ top: 5, right: isCompact ? 4 : 10, left: isCompact ? -6 : 10, bottom: 15 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.15} />
                    <XAxis dataKey="name" tick={{ fontSize: 9 }} angle={-15} textAnchor="end" stroke="#64748b" />
                    <YAxis width={isCompact ? 42 : 55} tick={{ fontSize: 10 }} stroke="#64748b" tickFormatter={(v) => `₹${v >= 1000 ? `${(v/1000).toFixed(0)}k` : v}`} />
                    <RechartsTooltip 
                      formatter={(val) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Capital Valuation']}
                      contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                    />
                    <Bar dataKey="valuation" radius={[4, 4, 0, 0]}>
                      {agingBucketBarData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </Card>

          {/* Capital Share Composition Donut Chart */}
          <Card className="min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs p-3 sm:p-3.5">
            <div className="flex items-center justify-between mb-2">
              <div className="min-w-0">
                <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <PieIcon className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="truncate">Capital Share by Age Bucket</span>
                </h3>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Proportional valuation breakdown</p>
              </div>
            </div>
            <div className={`${isCompact && agingCapitalPieData.length > 0 ? 'h-60' : 'h-52'} sm:h-56 w-full min-w-0 flex items-center justify-center`}>
              {agingCapitalPieData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={agingCapitalPieData}
                      cx="50%"
                      cy={isCompact ? '41%' : '46%'}
                      innerRadius={isCompact ? 38 : 46}
                      outerRadius={isCompact ? 56 : 68}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {agingCapitalPieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip 
                      formatter={(val, name) => [`₹${Number(val).toLocaleString('en-IN')}`, name]}
                      contentStyle={{ backgroundColor: '#0f172a', borderRadius: '8px', border: '1px solid #334155', color: '#fff', fontSize: '11px', padding: '6px 10px' }}
                    />
                    <Legend 
                      verticalAlign="bottom" 
                      height={32} 
                      iconSize={8}
                      formatter={(val) => <span className="text-[10.5px] text-slate-600 dark:text-slate-300">{val}</span>}
                    />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="text-slate-400 text-xs">No aging data available.</div>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* TABLE VIEW (Shown when viewMode is 'table' or 'both') */}
      {(viewMode === 'table' || viewMode === 'both') && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
          {/* Mobile & Tablet Cards (< lg) */}
          <div className="lg:hidden">
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 p-2.5 sm:p-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="animate-pulse rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5 bg-slate-50/40 dark:bg-slate-900">
                    <div className="flex justify-between gap-2">
                      <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-32" />
                      <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-16" />
                    </div>
                    <div className="h-3.5 bg-slate-200 dark:bg-slate-700 rounded w-1/2" />
                    <div className="h-10 bg-slate-200 dark:bg-slate-700 rounded w-full" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="py-10 px-4 text-center text-slate-400 dark:text-slate-500">
                <Archive className="w-8 h-8 mx-auto mb-1.5 opacity-30" />
                No aged inventory found matching the selected filters.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 md:divide-y-0 md:grid md:grid-cols-2 md:gap-3 md:p-3">
                {items.map((row) => (
                  <div
                    key={`mob-${row.id}`}
                    className="p-3 sm:p-3.5 md:rounded-xl md:border md:border-slate-200/80 md:dark:border-slate-800 md:bg-slate-50/40 md:dark:bg-slate-900/60 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900 dark:text-white text-xs break-words">
                          {row.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{row.code}</span>
                          <span>·</span>
                          <span>{row.category}</span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] border ${getBucketBadge(row.agingBucket)}`}>
                          {row.agingBucket} Days
                        </span>
                        <span className={`text-[10.5px] font-bold ${
                          row.ageDays > 90 ? 'text-rose-600 dark:text-rose-400' :
                          row.ageDays > 60 ? 'text-amber-600 dark:text-amber-400' :
                          'text-slate-600 dark:text-slate-300'
                        }`}>
                          {row.ageDays} d in stock
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 p-2">
                      <div className="min-w-0">
                        <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Stock Qty</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {Number(row.currentStock).toLocaleString()}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Unit Cost</span>
                        <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                          ₹{Number(row.totalCost).toFixed(2)}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Valuation</span>
                        <span className="font-bold text-slate-900 dark:text-white tabular-nums block truncate">
                          ₹{Number(row.stockValuation).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div className="min-w-0 sm:text-right">
                        <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Last Move</span>
                        <span className="text-slate-500 dark:text-slate-400 text-[10.5px] block truncate">
                          {row.lastProductionDate ? new Date(row.lastProductionDate).toLocaleDateString() : 'N/A'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Desktop Table (>= lg) */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-[11.5px] border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 font-semibold uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3">Product</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3 text-right">Stock Qty</th>
                  <th className="py-2.5 px-3 text-right">Unit Cost</th>
                  <th className="py-2.5 px-3 text-right">Valuation</th>
                  <th className="py-2.5 px-3 text-center">Days in Stock</th>
                  <th className="py-2.5 px-3 text-center">Aging Bucket</th>
                  <th className="py-2.5 px-3 text-right">Last Movement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                {loading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="animate-pulse">
                      <td colSpan={8} className="py-3 px-3 bg-slate-50/50 dark:bg-slate-800/20">
                        <div className="h-3.5 bg-slate-200 dark:bg-slate-700 rounded w-full"></div>
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400 dark:text-slate-500">
                      <Archive className="w-8 h-8 mx-auto mb-1.5 opacity-30" />
                      No aged inventory found matching the selected filters.
                    </td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-2 px-3">
                        <span className="font-semibold text-slate-900 dark:text-white block">{row.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{row.code}</span>
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.category}</td>
                      <td className="py-2 px-3 text-right font-semibold text-slate-800 dark:text-slate-200">
                        {Number(row.currentStock).toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-300">
                        ₹{Number(row.totalCost).toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                        ₹{Number(row.stockValuation).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] font-bold ${
                          row.ageDays > 90 ? 'text-rose-600 dark:text-rose-400' :
                          row.ageDays > 60 ? 'text-amber-600 dark:text-amber-400' :
                          'text-slate-700 dark:text-slate-300'
                        }`}>
                          {row.ageDays} d
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] border ${getBucketBadge(row.agingBucket)}`}>
                          {row.agingBucket} Days
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400 text-[10.5px]">
                        {row.lastProductionDate ? new Date(row.lastProductionDate).toLocaleDateString() : 'N/A'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* High-density Pagination Footer */}
          <div className="px-2 sm:px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 max-w-full overflow-x-auto">
            <Pagination
              currentPage={reportData.pagination?.page || currentPage}
              totalPages={reportData.pagination?.totalPages || 1}
              totalRecords={reportData.pagination?.totalRecords || items.length}
              pageSize={reportData.pagination?.pageSize || 20}
              onPageChange={handlePageChange}
            />
          </div>
        </div>
      )}
    </div>
  );
}
