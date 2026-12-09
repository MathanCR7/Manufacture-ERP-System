import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import {
  Package,
  Search,
  AlertTriangle,
  History,
  X,
  Eye,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Filter,
  RotateCcw,
  Calendar,
  ArrowDownLeft,
  ArrowUpRight,
  IndianRupee,
  CheckCircle2,
  Clock,
  Layers,
  Tag,
  TableProperties,
  BarChart3,
  Maximize2,
  Minimize2,
  Download,
  FileSpreadsheet,
  FileText,
  ExternalLink,
  Loader2,
  LayoutGrid,
  ChevronDown,
  Sparkles
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Pagination } from '@/components/ui/Pagination';
import SearchSelect from '@/components/ui/SearchSelect';
import ProductHistoryDrawer from '@/modules/production/components/ProductHistoryDrawer';
import ProductStockQueryModal from '@/modules/production/components/ProductStockQueryModal';
import { ProductDateCellModal, ProductExportModal } from '@/modules/production/components/ProductInOutModals';
import {
  formatQty,
  filterAndSortProductInOutRows,
  filterAndSortProductTransactions,
  buildProductInOutMatrix,
  buildCategoryFilterOptions,
  buildSubcategoryFilterOptions
} from '@/modules/production/utils/productInOutUtils';
import {
  exportProductMatrixToExcel,
  exportProductStreamToExcel,
  exportProductMatrixToPdf
} from '@/modules/production/utils/exportProductInOutReport';

const PERIOD_LABELS = {
  all: { label: 'All Time', badge: 'All Time' },
  today: { label: 'Today', badge: 'Today' },
  yesterday: { label: 'Yesterday', badge: 'Yesterday' },
  this_week: { label: 'This Week', badge: 'Week' },
  last_week: { label: 'Last Week', badge: 'Last Wk' },
  this_month: { label: 'This Month', badge: 'Month' },
  last_month: { label: 'Last Month', badge: 'Last Mo' },
  this_year: { label: 'This Year', badge: 'Year' },
  custom: { label: 'Custom Range', badge: 'Custom' },
};

const ITEMS_PER_PAGE = 25;
const STREAM_PER_PAGE = 30;
const SUMMARY_ASC_FIELDS = new Set(['code', 'name', 'category']);
const STREAM_ASC_FIELDS = new Set(['flow', 'type', 'name', 'code', 'doc', 'batch', 'party']);

function StockSortableTh({ label, field, sortKey, onToggle, renderIcon, align = 'left', className = '', title }) {
  const isActive = sortKey === `${field}_asc` || sortKey === `${field}_desc`;
  return (
    <th
      onClick={() => onToggle(field)}
      title={title || `Sort by ${label}`}
      className={`px-3 py-2.5 select-none cursor-pointer transition-colors group whitespace-nowrap ${
        isActive
          ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/50'
          : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
      } ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'} ${className}`}
    >
      <span
        className={`inline-flex items-center gap-1 ${
          align === 'right' ? 'flex-row-reverse' : align === 'center' ? 'justify-center' : ''
        }`}
      >
        <span>{label}</span>
        {renderIcon(field)}
      </span>
    </th>
  );
}

export default function ProductStockPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Synchronized URL period (?period=all default like /rm/stock/in-out?period=all)
  const [period, setPeriod] = useState(() => searchParams.get('period') || 'all');
  const [customStart, setCustomStart] = useState(() => searchParams.get('startDate') || '');
  const [customEnd, setCustomEnd] = useState(() => searchParams.get('endDate') || '');
  const [appliedCustomStart, setAppliedCustomStart] = useState(() => searchParams.get('startDate') || '');
  const [appliedCustomEnd, setAppliedCustomEnd] = useState(() => searchParams.get('endDate') || '');

  // Views & Responsive Controls
  const [viewMode, setViewMode] = useState('matrix'); // 'matrix' | 'summary' | 'stream'
  const [tabletViewMode, setTabletViewMode] = useState('card'); // 'card' | 'table'
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Filters & Sorting
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [subcategoryFilter, setSubcategoryFilter] = useState('ALL');
  const [movementFilter, setMovementFilter] = useState('ALL'); // ALL | IN_ONLY | OUT_ONLY | WAITING_LIST | AVAILABLE | WITH_MOVEMENT | LOW_CRITICAL | SHORTFALL
  const [sortBy, setSortBy] = useState('code_asc');
  const [streamSortBy, setStreamSortBy] = useState('date_desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [streamPage, setStreamPage] = useState(1);

  // Modals & Drawers
  const [selectedQueryProductId, setSelectedQueryProductId] = useState(null);
  const [showQueryModal, setShowQueryModal] = useState(false);
  const [selectedProductForHistory, setSelectedProductForHistory] = useState(null);
  const [showProductDrawer, setShowProductDrawer] = useState(false);
  const [activeCellModal, setActiveCellModal] = useState(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Exit Fullscreen on Escape
  useEffect(() => {
    if (!isFullscreen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Fetch Unified Finished Product IN-OUT + Yellow Waiting List Ledger
  const {
    data: ledgerResponse,
    isLoading,
    isFetching,
    isError,
    error,
    refetch
  } = useQuery({
    queryKey: ['products-stock-in-out', period, appliedCustomStart, appliedCustomEnd],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set('period', period);
      if (period === 'custom') {
        if (appliedCustomStart) params.set('startDate', appliedCustomStart);
        if (appliedCustomEnd) params.set('endDate', appliedCustomEnd);
      }
      const res = await api.get(`/products/stock/in-out?${params.toString()}`);
      return res.data;
    },
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  const products = useMemo(() => ledgerResponse?.products || [], [ledgerResponse]);
  const allTransactions = useMemo(() => ledgerResponse?.allTransactions || [], [ledgerResponse]);
  const summary = useMemo(() => ledgerResponse?.summary || {}, [ledgerResponse]);
  const periodInfo = PERIOD_LABELS[period] || PERIOD_LABELS.all;

  // Category & Subcategory fuzzy-searchable dropdown options
  const categoryOptions = useMemo(
    () => buildCategoryFilterOptions(products),
    [products]
  );

  const subcategoryOptions = useMemo(
    () => buildSubcategoryFilterOptions(products, categoryFilter),
    [products, categoryFilter]
  );

  const activeSubcategory = useMemo(
    () =>
      subcategoryFilter !== 'ALL' && !subcategoryOptions.some((opt) => opt.value === subcategoryFilter)
        ? 'ALL'
        : subcategoryFilter,
    [subcategoryFilter, subcategoryOptions]
  );

  // Handlers that update filter + reset pagination cleanly
  const handlePeriodChange = (nextPeriod) => {
    setPeriod(nextPeriod);
    setCurrentPage(1);
    setStreamPage(1);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('period', nextPeriod);
    if (nextPeriod !== 'custom') {
      nextParams.delete('startDate');
      nextParams.delete('endDate');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const applyCustomDates = () => {
    setAppliedCustomStart(customStart);
    setAppliedCustomEnd(customEnd);
    setCurrentPage(1);
    setStreamPage(1);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('period', 'custom');
    if (customStart) nextParams.set('startDate', customStart);
    if (customEnd) nextParams.set('endDate', customEnd);
    setSearchParams(nextParams, { replace: true });
  };

  const updateMovementFilter = (val) => {
    setMovementFilter(val);
    setCurrentPage(1);
    setStreamPage(1);
  };

  const resetAllFilters = () => {
    setSearchTerm('');
    setCategoryFilter('ALL');
    setSubcategoryFilter('ALL');
    setMovementFilter('ALL');
    setSortBy('code_asc');
    setStreamSortBy('date_desc');
    setCurrentPage(1);
    setStreamPage(1);
  };

  // Filtered Products + Chronological Stream + Matrix
  const filteredProducts = useMemo(
    () =>
      filterAndSortProductInOutRows(products, {
        searchTerm,
        categoryFilter,
        subcategoryFilter: activeSubcategory,
        movementFilter,
        sortBy,
      }),
    [products, searchTerm, categoryFilter, activeSubcategory, movementFilter, sortBy]
  );

  const filteredTransactions = useMemo(
    () =>
      filterAndSortProductTransactions(allTransactions, {
        searchTerm,
        categoryFilter,
        subcategoryFilter: activeSubcategory,
        movementFilter,
        sortBy: streamSortBy,
      }),
    [allTransactions, searchTerm, categoryFilter, activeSubcategory, movementFilter, streamSortBy]
  );

  const visibleProductIds = useMemo(() => filteredProducts.map((p) => p.id), [filteredProducts]);

  const { matrixDates, matrixData } = useMemo(
    () => buildProductInOutMatrix(allTransactions, visibleProductIds, movementFilter),
    [allTransactions, visibleProductIds, movementFilter]
  );

  // Paginated Slices
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredProducts.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredProducts, safePage]);

  const totalStreamPages = Math.max(1, Math.ceil(filteredTransactions.length / STREAM_PER_PAGE));
  const safeStreamPage = Math.min(streamPage, totalStreamPages);
  const paginatedStream = useMemo(() => {
    const start = (safeStreamPage - 1) * STREAM_PER_PAGE;
    return filteredTransactions.slice(start, start + STREAM_PER_PAGE);
  }, [filteredTransactions, safeStreamPage]);

  // Interactive Breakdown Percentages
  const totalMonitoredVolume = useMemo(
    () =>
      Math.max(
        0.0001,
        Number(summary.totalPeriodIn || 0) + Number(summary.totalPeriodOut || 0) + Number(summary.totalWaitingQty || 0)
      ),
    [summary]
  );

  // Navigation & Modal Actions
  const handleNavigateSales = (orderId, docNo) => {
    if (orderId) {
      navigate(`/sales/list?id=${encodeURIComponent(orderId)}`);
    } else if (docNo) {
      navigate(`/sales/list?search=${encodeURIComponent(docNo)}`);
    } else {
      navigate('/sales/list');
    }
  };

  const handleOpenQuery = (pId) => {
    setSelectedQueryProductId(pId);
    setShowQueryModal(true);
  };

  const handleOpenLedgerDrawer = (prod) => {
    setSelectedProductForHistory(prod);
    setShowProductDrawer(true);
  };

  const handleToggleSort = (field) => {
    setCurrentPage(1);
    setSortBy((prev) => {
      const firstDir = SUMMARY_ASC_FIELDS.has(field) ? 'asc' : 'desc';
      const altDir = firstDir === 'asc' ? 'desc' : 'asc';
      return prev === `${field}_${firstDir}` ? `${field}_${altDir}` : `${field}_${firstDir}`;
    });
  };

  const handleToggleStreamSort = (field) => {
    setStreamPage(1);
    setStreamSortBy((prev) => {
      const firstDir = STREAM_ASC_FIELDS.has(field) ? 'asc' : 'desc';
      const altDir = firstDir === 'asc' ? 'desc' : 'asc';
      return prev === `${field}_${firstDir}` ? `${field}_${altDir}` : `${field}_${firstDir}`;
    });
  };

  const renderSortIconFor = (activeSort, field) => {
    if (activeSort === `${field}_asc`) return <ArrowUp className="w-3 h-3 text-emerald-500 shrink-0" />;
    if (activeSort === `${field}_desc`) return <ArrowDown className="w-3 h-3 text-emerald-500 shrink-0" />;
    return <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60 group-hover:opacity-100 shrink-0" />;
  };

  const renderSortIcon = (field) => renderSortIconFor(sortBy, field);
  const renderStreamSortIcon = (field) => renderSortIconFor(streamSortBy, field);

  // Exports
  const handleExportMatrixExcel = async () => {
    try {
      setIsExportModalOpen(false);
      const file = await exportProductMatrixToExcel({
        products: filteredProducts,
        matrixDates,
        matrixData,
        periodLabel: summary.periodLabel || periodInfo.label,
      });
      Swal.fire({
        icon: 'success',
        title: 'Matrix Exported',
        text: `Downloaded ${file} (${filteredProducts.length} products)`,
        timer: 3000,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Export Failed', text: err.message });
    }
  };

  const handleExportStreamExcel = async () => {
    try {
      setIsExportModalOpen(false);
      const file = await exportProductStreamToExcel({
        transactions: filteredTransactions,
        periodLabel: summary.periodLabel || periodInfo.label,
      });
      Swal.fire({
        icon: 'success',
        title: 'Stream Exported',
        text: `Downloaded ${file} (${filteredTransactions.length} transactions)`,
        timer: 3000,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Export Failed', text: err.message });
    }
  };

  const handleExportPdf = () => {
    try {
      setIsExportModalOpen(false);
      const file = exportProductMatrixToPdf({
        products: filteredProducts,
        summary,
        periodLabel: summary.periodLabel || periodInfo.label,
      });
      Swal.fire({
        icon: 'success',
        title: 'PDF Downloaded',
        text: `Saved ${file}`,
        timer: 3000,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'PDF Failed', text: err.message });
    }
  };

  return (
    <div className="w-full max-w-full px-2.5 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-2.5 mx-auto">
      {/* ── HEADER BAR & VIEW SWITCHER (Mirroring RM-IN-OUT Design) ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="p-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs shrink-0">
              <Package className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <h1 className="text-base sm:text-xl font-black tracking-tight text-slate-900 dark:text-white">
              Product IN-OUT Stock
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black tracking-wider uppercase bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
              INVOICE OUT &amp; WAITING LEDGER
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 text-[9.5px] font-bold font-mono">
              {isFetching ? (
                <>
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                  <span>Syncing...</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>LIVE</span>
                </>
              )}
            </span>
          </div>
          <p className="text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Production IN (Green), Invoice-Only OUT (Red), and Quotation &amp; Sales Order Waiting List (Yellow) across all finished products.
          </p>
        </div>

        {/* Right Controls: 3-Mode View Switcher + Actions */}
        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-1.5 w-full lg:w-auto">
          <div className="inline-flex max-w-full overflow-x-auto no-scrollbar p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium">
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-xs flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'matrix'
                  ? 'bg-emerald-600 text-white shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <TableProperties className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="hidden sm:inline">Date-Wise </span>Matrix
              </span>
              <span
                className={`text-[9.5px] px-1.5 py-0.2 rounded-full font-mono ${
                  viewMode === 'matrix' ? 'bg-emerald-700 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {matrixDates.length} {matrixDates.length === 1 ? 'Date' : 'Dates'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('summary')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-xs flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'summary'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="hidden sm:inline">Product </span>Summary
              </span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode('stream')}
              className={`px-2 sm:px-2.5 py-1 rounded-md text-xs flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                viewMode === 'stream'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="hidden sm:inline">Transaction </span>Stream
              </span>
              <span className="text-[9.5px] px-1.5 py-0.2 rounded-full font-mono bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                {filteredTransactions.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 ml-auto lg:ml-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/products/stock-adjustment/list')}
              className="h-8 px-2.5 text-xs border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold cursor-pointer"
              title="Open Finished Product Stock Adjustments"
            >
              <RotateCcw className="w-3.5 h-3.5 text-indigo-600 sm:mr-1" />
              <span className="hidden md:inline">Adjustments</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsFullscreen((prev) => !prev)}
              className={`h-8 px-2.5 text-xs font-semibold cursor-pointer ${
                isFullscreen
                  ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-600 border-rose-300'
                  : 'text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-700'
              }`}
              title={isFullscreen ? 'Exit Full Screen (ESC)' : 'Expand Full Screen'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 sm:mr-1" /> : <Maximize2 className="w-3.5 h-3.5 sm:mr-1" />}
              <span className="hidden sm:inline">{isFullscreen ? 'Minimize' : 'Full Screen'}</span>
            </Button>

            <Button
              variant="default"
              size="sm"
              onClick={() => setIsExportModalOpen(true)}
              className="h-8 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer flex items-center gap-1 shadow-xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden xs:inline">Export</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </Button>
          </div>
        </div>
      </div>

      {/* ── KPI EXECUTIVE RIBBON (2 cols mobile -> 4 cols tablet -> 8 cols desktop) ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 2xl:grid-cols-8 gap-1.5 sm:gap-2">
        {/* 1. Stock Valuation */}
        <div
          onClick={() => updateMovementFilter('ALL')}
          className="border border-cyan-300/90 dark:border-cyan-800/80 bg-gradient-to-br from-cyan-500/10 via-cyan-500/5 to-transparent dark:from-cyan-500/20 dark:via-slate-900 dark:to-slate-900 rounded-xl px-2.5 py-2 cursor-pointer transition-all hover:border-cyan-400 shadow-2xs min-w-0"
          title={`Sellable Lot Value (Sale): ₹${Number(summary.totalValuation || 0).toLocaleString('en-IN')} | Mfg Cost Value: ₹${Number(summary.totalCostValuation || 0).toLocaleString('en-IN')} | DB Value: ₹${Number(summary.totalDirectDbValue || 0).toLocaleString('en-IN')}`}
        >
          <div className="flex items-center justify-between text-cyan-800 dark:text-cyan-300 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">Stock Value</span>
            <IndianRupee className="w-3 h-3 shrink-0" />
          </div>
          <div className="text-sm font-black text-cyan-900 dark:text-cyan-200 font-mono my-0.5 tabular-nums truncate">
            ₹{Number(summary.totalValuation || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[9px] text-cyan-700/90 dark:text-cyan-400/90 flex items-center justify-between gap-1">
            <span className="truncate font-mono">
              Cost: ₹{Number(summary.totalCostValuation || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </span>
            <span className="px-1 py-0.2 rounded bg-cyan-100 dark:bg-cyan-900/60 font-bold text-[8px] shrink-0">
              {periodInfo.badge}
            </span>
          </div>
        </div>

        {/* 2. Invoice Billed Sales (Invoices Only) */}
        <div
          onClick={() => updateMovementFilter(movementFilter === 'OUT_ONLY' ? 'ALL' : 'OUT_ONLY')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'OUT_ONLY'
              ? 'border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/70 dark:bg-indigo-950/40'
              : 'border-indigo-200/80 dark:border-indigo-900/50 bg-indigo-50/30 dark:bg-indigo-950/20 hover:border-indigo-400'
          }`}
        >
          <div className="flex items-center justify-between text-indigo-800 dark:text-indigo-300 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">Invoice Sales</span>
            <IndianRupee className="w-3 h-3 shrink-0" />
          </div>
          <div className="text-sm font-black text-indigo-800 dark:text-indigo-200 font-mono my-0.5 tabular-nums truncate">
            ₹{Number(summary.totalInvoiceSalesValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[9px] text-indigo-700/80 dark:text-indigo-400/80 flex items-center justify-between gap-1">
            <span className="truncate">{summary.invoicedDocsCount || 0} Invoice{(summary.invoicedDocsCount || 0) === 1 ? '' : 's'}</span>
            <span className="px-1 py-0.2 rounded bg-indigo-100 dark:bg-indigo-900/60 font-bold text-[8px] shrink-0">
              Invoice Only
            </span>
          </div>
        </div>

        {/* 3. Yellow Waiting Order Value */}
        <div
          onClick={() => updateMovementFilter(movementFilter === 'WAITING_LIST' ? 'ALL' : 'WAITING_LIST')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'WAITING_LIST'
              ? 'border-yellow-500 ring-2 ring-yellow-400/40 bg-yellow-100 dark:bg-yellow-950/60'
              : 'border-yellow-300 dark:border-yellow-800/70 bg-yellow-50/60 dark:bg-yellow-950/20 hover:border-yellow-400'
          }`}
        >
          <div className="flex items-center justify-between text-yellow-900 dark:text-yellow-300 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">Waiting Value</span>
            <Clock className="w-3 h-3 text-yellow-700 dark:text-yellow-400 shrink-0" />
          </div>
          <div className="text-sm font-black text-yellow-900 dark:text-yellow-200 font-mono my-0.5 tabular-nums truncate">
            ₹{Number(summary.totalWaitingValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[9px] text-yellow-800/90 dark:text-yellow-300/80 flex items-center justify-between gap-1">
            <span className="truncate">{summary.waitingDocsCount || 0} QT / SO Docs</span>
            <span className="px-1 py-0.2 rounded bg-yellow-200 dark:bg-yellow-900/70 font-bold text-[8px] shrink-0">
              Pending Inv
            </span>
          </div>
        </div>

        {/* 4. TOT STK (Physical Stock) */}
        <div
          onClick={() => updateMovementFilter(Number(summary.deviationProductsCount || 0) > 0 && movementFilter !== 'DEVIATION' ? 'DEVIATION' : 'ALL')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'DEVIATION'
              ? 'border-amber-500 ring-1.5 ring-amber-500/25 bg-amber-50/70 dark:bg-amber-950/35 shadow-2xs'
              : movementFilter === 'ALL'
              ? 'border-blue-500 ring-1.5 ring-blue-500/20 bg-blue-50/40 dark:bg-blue-950/30 shadow-2xs'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300'
          }`}
          title={`Live Sellable Lots: ${formatQty(summary.totalCurrentStock)} | Direct DB Current Stock: ${formatQty(summary.totalDirectDbStock ?? summary.totalCurrentStock)} | Click to inspect deviations`}
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">TOT STK</span>
            <Package className="w-3 h-3 text-blue-500 shrink-0" />
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-white font-mono my-0.5 tabular-nums">
            {formatQty(summary.totalCurrentStock)}
          </div>
          <div className="text-[9px] text-slate-500 flex items-center justify-between gap-1">
            <span className="truncate">Sellable Lots</span>
            {Number(summary.deviationProductsCount || 0) > 0 ? (
              <span className="px-1 py-0.2 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold text-[8px] shrink-0">
                ±{formatQty(Math.abs(Number(summary.totalStockDeviationQty || 0)), 1)} Diff
              </span>
            ) : (
              <span className="px-1 py-0.2 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold text-[8px] shrink-0">
                All
              </span>
            )}
          </div>
        </div>

        {/* 5. YELLOW WAITING LIST (QT & SO) */}
        <div
          onClick={() => updateMovementFilter(movementFilter === 'WAITING_LIST' ? 'ALL' : 'WAITING_LIST')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'WAITING_LIST'
              ? 'border-yellow-500 ring-2 ring-yellow-400/50 bg-yellow-100 dark:bg-yellow-950/60 shadow-2xs'
              : 'border-yellow-400 dark:border-yellow-700/80 bg-yellow-50/90 dark:bg-yellow-950/30 hover:border-yellow-500'
          }`}
          title="Click to filter products with Quotations or Sales Orders waiting for Invoice"
        >
          <div className="flex items-center justify-between text-yellow-950 dark:text-yellow-200 text-[10px]">
            <span className="font-black uppercase tracking-wider flex items-center gap-1 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-yellow-500 animate-pulse shrink-0" />
              <span>Waiting List</span>
            </span>
            <Clock className="w-3 h-3 text-yellow-700 shrink-0" />
          </div>
          <div className="text-sm font-black text-yellow-900 dark:text-yellow-100 font-mono my-0.5 tabular-nums">
            {formatQty(summary.totalWaitingQty)}
          </div>
          <div className="text-[9px] text-yellow-900/80 dark:text-yellow-300/80 flex items-center justify-between gap-1">
            <span className="truncate">
              QT: {formatQty(summary.totalQuotationWaitingQty, 0)} • SO: {formatQty(summary.totalSalesOrderWaitingQty, 0)}
            </span>
            {movementFilter === 'WAITING_LIST' && (
              <span className="px-1 py-0.2 rounded bg-yellow-300 text-yellow-950 font-bold text-[8px] shrink-0">
                Active
              </span>
            )}
          </div>
        </div>

        {/* 6. AVL STK (Net Free After Waiting) */}
        <div
          onClick={() => updateMovementFilter(movementFilter === 'AVAILABLE' ? 'ALL' : 'AVAILABLE')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'AVAILABLE'
              ? 'border-emerald-500 ring-1.5 ring-emerald-500/25 bg-emerald-50 dark:bg-emerald-950/40'
              : 'border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/30 dark:bg-emerald-950/20 hover:border-emerald-400'
          }`}
        >
          <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">AVL STK (Net)</span>
            <CheckCircle2 className="w-3 h-3 shrink-0" />
          </div>
          <div className="text-sm font-black text-emerald-700 dark:text-emerald-300 font-mono my-0.5 tabular-nums">
            {formatQty(summary.totalAvailableStock)}
          </div>
          <div className="text-[9px] text-emerald-700/80 dark:text-emerald-400/80 flex items-center justify-between gap-1">
            <span className="truncate">After Waiting List</span>
            {Number(summary.totalShortfallQty || 0) > 0 && (
              <span className="px-1 py-0.2 rounded bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-bold text-[8px] shrink-0">
                -{formatQty(summary.totalShortfallQty, 0)} Short
              </span>
            )}
          </div>
        </div>

        {/* 7. IN STK (Green — End-Production & Returns) */}
        <div
          onClick={() => updateMovementFilter(movementFilter === 'IN_ONLY' ? 'ALL' : 'IN_ONLY')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'IN_ONLY'
              ? 'border-emerald-500 ring-1.5 ring-emerald-500/25 bg-emerald-50 dark:bg-emerald-950/40'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300'
          }`}
          title={`End-Production Outcomes: +${formatQty(summary.totalEndProductionQty || 0)} (Cost: ₹${Number(summary.totalEndProductionCostValue || 0).toLocaleString('en-IN')}, Sale: ₹${Number(summary.totalEndProductionSaleValue || 0).toLocaleString('en-IN')})`}
        >
          <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">IN STK</span>
            <ArrowDownLeft className="w-3 h-3 shrink-0" />
          </div>
          <div className="text-sm font-black text-emerald-700 dark:text-emerald-300 font-mono my-0.5 tabular-nums">
            +{formatQty(summary.totalPeriodIn)}
          </div>
          <div className="text-[9px] text-slate-500 flex items-center justify-between gap-1">
            <span className="truncate font-mono">
              End-Prod: {formatQty(summary.totalEndProductionQty ?? summary.totalPeriodIn)}
            </span>
            {movementFilter === 'IN_ONLY' && (
              <span className="px-1 py-0.2 rounded bg-emerald-100 text-emerald-700 font-bold text-[8px] shrink-0">
                Active
              </span>
            )}
          </div>
        </div>

        {/* 8. OUT STK (Red — Invoices Only) */}
        <div
          onClick={() => updateMovementFilter(movementFilter === 'OUT_ONLY' ? 'ALL' : 'OUT_ONLY')}
          className={`border rounded-xl px-2.5 py-2 cursor-pointer transition-all min-w-0 ${
            movementFilter === 'OUT_ONLY'
              ? 'border-rose-500 ring-1.5 ring-rose-500/25 bg-rose-50 dark:bg-rose-950/40'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-rose-300'
          }`}
          title="Strict Outward: Counts only when converted into an Invoice (plus wastage/outward adjustments)"
        >
          <div className="flex items-center justify-between text-rose-700 dark:text-rose-400 text-[10px]">
            <span className="font-bold uppercase tracking-wider truncate">OUT (Invoice)</span>
            <ArrowUpRight className="w-3 h-3 shrink-0" />
          </div>
          <div className="text-sm font-black text-rose-700 dark:text-rose-300 font-mono my-0.5 tabular-nums">
            -{formatQty(summary.totalPeriodOut)}
          </div>
          <div className="text-[9px] text-slate-500 flex items-center justify-between gap-1">
            <span className="truncate">Converted Invoices Only</span>
            {movementFilter === 'OUT_ONLY' && (
              <span className="px-1 py-0.2 rounded bg-rose-100 text-rose-700 font-bold text-[8px] shrink-0">
                Active
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── INTERACTIVE MOVEMENT BREAKDOWN BAR ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 shadow-2xs space-y-1">
        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Interactive Movement Breakdown (Click to filter):</span>
          </div>
          {movementFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => updateMovementFilter('ALL')}
              className="text-[10px] text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-0.5 font-bold cursor-pointer"
            >
              <span>Reset ({movementFilter})</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex cursor-pointer shadow-inner">
          {Number(summary.totalPeriodIn || 0) > 0 && (
            <div
              onClick={() => updateMovementFilter('IN_ONLY')}
              style={{ width: `${Math.max(5, (Number(summary.totalPeriodIn || 0) / totalMonitoredVolume) * 100)}%` }}
              className={`h-full bg-emerald-500 hover:bg-emerald-600 transition-all ${movementFilter === 'IN_ONLY' ? 'ring-2 ring-white z-10' : ''}`}
              title={`Production Inward: +${formatQty(summary.totalPeriodIn)}`}
            />
          )}
          {Number(summary.totalPeriodOut || 0) > 0 && (
            <div
              onClick={() => updateMovementFilter('OUT_ONLY')}
              style={{ width: `${Math.max(4, (Number(summary.totalPeriodOut || 0) / totalMonitoredVolume) * 100)}%` }}
              className={`h-full bg-rose-500 hover:bg-rose-600 transition-all ${movementFilter === 'OUT_ONLY' ? 'ring-2 ring-white z-10' : ''}`}
              title={`Invoice Outward: -${formatQty(summary.totalPeriodOut)}`}
            />
          )}
          {Number(summary.totalWaitingQty || 0) > 0 && (
            <div
              onClick={() => updateMovementFilter('WAITING_LIST')}
              style={{ width: `${Math.max(5, (Number(summary.totalWaitingQty || 0) / totalMonitoredVolume) * 100)}%` }}
              className={`h-full bg-yellow-400 hover:bg-yellow-500 transition-all ${movementFilter === 'WAITING_LIST' ? 'ring-2 ring-white z-10' : ''}`}
              title={`Waiting List (QT/SO): ${formatQty(summary.totalWaitingQty)}`}
            />
          )}
        </div>

        <div className="flex items-center justify-between text-[10px] text-slate-500 flex-wrap gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => updateMovementFilter(movementFilter === 'IN_ONLY' ? 'ALL' : 'IN_ONLY')}
              className="flex items-center gap-1 cursor-pointer hover:text-emerald-600 font-medium"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Inward (+{formatQty(summary.totalPeriodIn)})</span>
            </button>
            <button
              type="button"
              onClick={() => updateMovementFilter(movementFilter === 'OUT_ONLY' ? 'ALL' : 'OUT_ONLY')}
              className="flex items-center gap-1 cursor-pointer hover:text-rose-600 font-medium"
            >
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              <span>Invoice Outward (-{formatQty(summary.totalPeriodOut)})</span>
            </button>
            <button
              type="button"
              onClick={() => updateMovementFilter(movementFilter === 'WAITING_LIST' ? 'ALL' : 'WAITING_LIST')}
              className="flex items-center gap-1 cursor-pointer hover:text-yellow-700 font-bold text-yellow-800 dark:text-yellow-300"
            >
              <span className="w-2 h-2 rounded-full bg-yellow-400" />
              <span>Waiting List QT/SO ({formatQty(summary.totalWaitingQty)})</span>
            </button>
          </div>
          <div className="font-mono text-[10px]">
            Net Movement:{' '}
            <strong className={Number(summary.netMovement || 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}>
              {Number(summary.netMovement || 0) >= 0 ? '+' : ''}
              {formatQty(summary.netMovement)}
            </strong>{' '}
            • {summary.activeMovementCount || 0} / {summary.totalProducts || 0} active
          </div>
        </div>
      </div>

      {/* ── END-PRODUCTION OUTCOME & DEVIATION RECONCILIATION STRIP ── */}
      {(Number(summary.totalEndProductionQty || 0) > 0 ||
        Number(summary.deviationProductsCount || 0) > 0 ||
        Number(summary.movementDeviationProductsCount || 0) > 0) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-bold">End-Production Outcomes:</span>
              <span className="font-mono font-black text-emerald-700 dark:text-emerald-400">
                {formatQty(summary.totalEndProductionQty)} units
              </span>
              <span className="text-slate-500 font-mono">
                (Mfg Cost: ₹{Number(summary.totalEndProductionCostValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} • Sale Val: ₹{Number(summary.totalEndProductionSaleValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })})
              </span>
            </span>

            {Number(summary.totalOrphanInQty || 0) > 0 && (
              <span className="text-amber-700 dark:text-amber-400 font-mono">
                • Non-Batch Test/Manual IN: +{formatQty(summary.totalOrphanInQty)}
              </span>
            )}
          </div>

          {(Number(summary.deviationProductsCount || 0) > 0 || Number(summary.movementDeviationProductsCount || 0) > 0) && (
            <button
              type="button"
              onClick={() => updateMovementFilter(movementFilter === 'DEVIATION' ? 'ALL' : 'DEVIATION')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-semibold cursor-pointer transition-colors ${
                movementFilter === 'DEVIATION'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700 hover:bg-amber-100'
              }`}
              title="Click to filter products with DB current_stock or movement vs End-Production mismatches"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>
                Deviation Audit: DB vs Lots{' '}
                <strong className="font-mono">
                  {Number(summary.totalStockDeviationQty || 0) >= 0 ? '+' : ''}
                  {formatQty(summary.totalStockDeviationQty)}
                </strong>{' '}
                (₹{Number(summary.totalStockDeviationValue || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })} / {summary.deviationProductsCount || 0} SKUs)
                {' • '}
                Mov vs End-Prod{' '}
                <strong className="font-mono">
                  {Number(summary.totalMovementDeviationQty || 0) >= 0 ? '+' : ''}
                  {formatQty(summary.totalMovementDeviationQty)}
                </strong>{' '}
                ({summary.movementDeviationProductsCount || 0} SKUs)
              </span>
            </button>
          )}
        </div>
      )}

      {/* ── SEARCH & MULTI-FILTER TOOLBAR ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 sm:p-2.5 shadow-2xs space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2">
          {/* 1. Fuzzy Search */}
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search product, code, INV/QT/SO, batch..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
                setStreamPage(1);
              }}
              className="w-full h-9 text-xs pl-8 pr-7 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setCurrentPage(1);
                  setStreamPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 2. Period Selector */}
          <div className="relative flex items-center">
            <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={period}
              onChange={(e) => handlePeriodChange(e.target.value)}
              className="w-full h-9 pl-8 pr-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="this_week">This Week</option>
              <option value="last_week">Last Week</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="this_year">This Year</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>

          {/* 3. Category Searchable Filter (Fuzzy Logic) */}
          <div className="relative flex items-center">
            <Layers className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 z-10 pointer-events-none" />
            <SearchSelect
              value={categoryFilter}
              onChange={(val) => {
                setCategoryFilter(val || 'ALL');
                setSubcategoryFilter('ALL');
                setCurrentPage(1);
                setStreamPage(1);
              }}
              options={categoryOptions}
              placeholder={`All Categories (${products.length})`}
              searchPlaceholder="Fuzzy search category..."
              showSearch={true}
              required={categoryFilter === 'ALL'}
              size="sm"
              triggerClassName="h-9 pl-8 pr-2.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:ring-1 focus:ring-emerald-500 shadow-none"
              menuClassName="min-w-[230px]"
            />
          </div>

          {/* 4. Subcategory Searchable Filter (Fuzzy Logic) */}
          <div className="relative flex items-center">
            <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 z-10 pointer-events-none" />
            <SearchSelect
              value={activeSubcategory}
              onChange={(val) => {
                setSubcategoryFilter(val || 'ALL');
                setCurrentPage(1);
                setStreamPage(1);
              }}
              options={subcategoryOptions}
              placeholder={`All Subcategories (${Math.max(0, subcategoryOptions.length - 1)})`}
              searchPlaceholder="Fuzzy search subcategory..."
              showSearch={true}
              required={activeSubcategory === 'ALL'}
              size="sm"
              triggerClassName="h-9 pl-8 pr-2.5 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:ring-1 focus:ring-emerald-500 shadow-none"
              menuClassName="min-w-[230px]"
            />
          </div>

          {/* 5. Movement / Stage Filter */}
          <div className="relative flex items-center">
            <Filter className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={movementFilter}
              onChange={(e) => updateMovementFilter(e.target.value)}
              className="w-full h-9 pl-8 pr-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="ALL">All Movement Status</option>
              <option value="WAITING_LIST">🟡 Waiting List Only (QT / SO)</option>
              <option value="OUT_ONLY">🔴 Invoice OUT Only</option>
              <option value="IN_ONLY">🟢 Production IN Only</option>
              <option value="WITH_MOVEMENT">✨ Active Movement Only</option>
              <option value="AVAILABLE">📦 Net Available (&gt; 0)</option>
              <option value="SHORTFALL">🔻 Waiting Shortfall</option>
              <option value="DEVIATION">⚠️ Stock / Prod Mismatch</option>
              <option value="LOW_CRITICAL">⚠️ Low / Critical Stock</option>
            </select>
          </div>

          {/* 6. Sort Order */}
          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={viewMode === 'stream' ? streamSortBy : sortBy}
              onChange={(e) => {
                if (viewMode === 'stream') {
                  setStreamSortBy(e.target.value);
                  setStreamPage(1);
                } else {
                  setSortBy(e.target.value);
                  setCurrentPage(1);
                }
              }}
              className="w-full h-9 pl-8 pr-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              {viewMode === 'stream' ? (
                <>
                  <option value="date_desc">Date (Newest First)</option>
                  <option value="date_asc">Date (Oldest First)</option>
                  <option value="qty_desc">Qty (Highest)</option>
                  <option value="qty_asc">Qty (Lowest)</option>
                  <option value="in_desc">IN (+) Highest</option>
                  <option value="out_desc">OUT (-) Highest</option>
                  <option value="waiting_desc">Waiting Highest</option>
                  <option value="amount_desc">Amount (Highest)</option>
                  <option value="amount_asc">Amount (Lowest)</option>
                  <option value="code_asc">Product Code (A → Z)</option>
                  <option value="name_asc">Product Name (A → Z)</option>
                  <option value="party_asc">Party (A → Z)</option>
                  <option value="flow_asc">Flow Group</option>
                </>
              ) : (
                <>
                  <option value="code_asc">Code (A → Z)</option>
                  <option value="code_desc">Code (Z → A)</option>
                  <option value="name_asc">Name (A → Z)</option>
                  <option value="name_desc">Name (Z → A)</option>
                  <option value="category_asc">Category (A → Z)</option>
                  <option value="health_desc">Health (Critical First)</option>
                  <option value="waiting_desc">Waiting Qty (Highest)</option>
                  <option value="out_desc">Invoice OUT (Highest)</option>
                  <option value="in_desc">Production IN (Highest)</option>
                  <option value="stock_desc">TOT STK (Highest)</option>
                  <option value="available_desc">AVL STK (Highest)</option>
                  <option value="rate_desc">Sale Price (Highest)</option>
                  <option value="valuation_desc">Total Value (Highest)</option>
                  <option value="deviation_desc">Deviation (Highest)</option>
                </>
              )}
            </select>
          </div>
        </div>

        {/* Custom Date Range Picker Strip */}
        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="font-bold text-slate-600 dark:text-slate-300">Custom Range:</span>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            />
            <Button size="sm" onClick={applyCustomDates} className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer">
              Apply Dates
            </Button>
          </div>
        )}
      </div>

      {/* ── INFO STRIP & LEGEND ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-1">
        <div className="flex items-center gap-2 flex-wrap text-slate-600 dark:text-slate-400">
          <span>
            Showing <strong className="text-slate-900 dark:text-white">{filteredProducts.length}</strong> products
          </span>
          <span>•</span>
          <span>
            Timeframe: <strong className="text-emerald-700 dark:text-emerald-400">{summary.periodLabel || periodInfo.label}</strong> ({summary.periodDateRange || 'Lifetime'})
          </span>
          {(searchTerm || categoryFilter !== 'ALL' || activeSubcategory !== 'ALL' || movementFilter !== 'ALL') && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer"
            >
              Clear All Filters
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300">
            🟢 IN = Green
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-300">
            🔴 OUT (Invoice Only) = Red
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-950 dark:bg-yellow-950 dark:text-yellow-200 border border-yellow-400">
            🟡 WAITING LIST (QT / SO) = Yellow
          </span>

          {/* Tablet Card / Table Switcher */}
          <div className="hidden sm:inline-flex lg:hidden p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setTabletViewMode('card')}
              className={`px-2 py-0.5 text-[10px] rounded font-bold cursor-pointer ${tabletViewMode === 'card' ? 'bg-white dark:bg-slate-900 shadow-2xs text-slate-900 dark:text-white' : 'text-slate-500'}`}
            >
              <LayoutGrid className="w-3 h-3 inline mr-0.5" /> Cards
            </button>
            <button
              type="button"
              onClick={() => setTabletViewMode('table')}
              className={`px-2 py-0.5 text-[10px] rounded font-bold cursor-pointer ${tabletViewMode === 'table' ? 'bg-white dark:bg-slate-900 shadow-2xs text-slate-900 dark:text-white' : 'text-slate-500'}`}
            >
              <TableProperties className="w-3 h-3 inline mr-0.5" /> Matrix
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportMatrixExcel}
            className="h-6 px-2 text-[10.5px] text-emerald-700 dark:text-emerald-300 border-emerald-300 font-bold cursor-pointer"
          >
            <FileSpreadsheet className="w-3 h-3 mr-1" /> Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportPdf}
            className="h-6 px-2 text-[10.5px] text-indigo-700 dark:text-indigo-300 border-indigo-300 font-bold cursor-pointer"
          >
            <FileText className="w-3 h-3 mr-1" /> PDF
          </Button>
        </div>
      </div>

      {/* ── MAIN CONTENT CARD ── */}
      {isError ? (
        <Card className="p-8 text-center border-rose-200 dark:border-rose-900">
          <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
          <p className="text-xs font-bold text-rose-600">{error?.message || 'Failed to load product stock data'}</p>
          <Button size="sm" variant="outline" onClick={() => refetch()} className="mt-3 mx-auto">
            Retry
          </Button>
        </Card>
      ) : viewMode === 'matrix' ? (
        /* ══════════════════════════════════════════════════════════════════
           VIEW A: DATE-WISE MOVEMENT MATRIX (EXACT RM-IN-OUT STYLE)
           ══════════════════════════════════════════════════════════════════ */
        <Card
          className={`border-slate-200 dark:border-slate-800 shadow-2xs bg-white dark:bg-slate-900 overflow-hidden py-0 gap-0 ${
            isFullscreen ? 'fixed inset-0 z-50 rounded-none border-none p-3 sm:p-4 flex flex-col h-screen w-screen' : ''
          }`}
        >
          {isFullscreen && (
            <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2">
                <TableProperties className="w-5 h-5 text-emerald-600" />
                <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  Product IN-OUT Movement Matrix ({filteredProducts.length} products × {matrixDates.length} dates)
                </h2>
              </div>
              <Button size="sm" onClick={() => setIsFullscreen(false)} className="h-8 px-3 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer">
                <Minimize2 className="w-3.5 h-3.5 mr-1" /> Exit Full Screen (ESC)
              </Button>
            </div>
          )}

          {/* Desktop Matrix Table (>= lg, or Tablet when table toggle active) */}
          <div
            className={`${tabletViewMode === 'table' ? 'block' : 'hidden lg:block'} overflow-auto ${
              isFullscreen ? 'flex-1 min-h-0' : 'max-h-[68vh]'
            } relative`}
          >
            <Table containerClassName="none" className="border-separate border-spacing-0 w-full">
              <TableHeader className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 shadow-xs">
                <TableRow className="text-[10px] bg-slate-100 dark:bg-slate-950">
                  {/* Frozen Columns 1-4 */}
                  <TableHead className="sticky top-0 left-0 z-50 bg-slate-100 dark:bg-slate-950 w-[72px] min-w-[72px] max-w-[72px] border-r border-b border-slate-200 dark:border-slate-800 px-1.5 py-2">
                    <button type="button" onClick={() => handleToggleSort('code')} className="group flex items-center gap-0.5 font-bold cursor-pointer">
                      <span>Code</span>
                      {renderSortIcon('code')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 left-[72px] z-50 bg-slate-100 dark:bg-slate-950 w-[92px] min-w-[92px] max-w-[92px] border-r border-b border-slate-200 dark:border-slate-800 px-1.5 py-2">
                    <button type="button" onClick={() => handleToggleSort('category')} className="group flex items-center gap-0.5 font-semibold cursor-pointer">
                      <span>Category</span>
                      {renderSortIcon('category')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 left-[164px] z-50 bg-slate-100 dark:bg-slate-950 w-[140px] min-w-[140px] max-w-[140px] border-r border-b border-slate-200 dark:border-slate-800 px-2 py-2">
                    <button type="button" onClick={() => handleToggleSort('name')} className="group flex items-center gap-0.5 font-bold cursor-pointer">
                      <span>Product Name</span>
                      {renderSortIcon('name')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 left-[304px] z-50 bg-slate-100 dark:bg-slate-950 w-[44px] min-w-[44px] max-w-[44px] border-r-2 border-b border-slate-300 dark:border-slate-700 shadow-[4px_0_6px_-2px_rgba(0,0,0,0.12)] px-1 py-2 text-center font-semibold">
                    UOM
                  </TableHead>

                  {/* Summary Numeric Columns */}
                  <TableHead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 text-right w-[68px] min-w-[68px] border-b border-slate-200 dark:border-slate-800 px-1.5 py-2">
                    <button type="button" onClick={() => handleToggleSort('stock')} className="group inline-flex items-center gap-0.5 font-bold ml-auto cursor-pointer">
                      <span>TOT STK</span>
                      {renderSortIcon('stock')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 text-right w-[68px] min-w-[68px] border-b border-slate-200 dark:border-slate-800 px-1.5 py-2 text-emerald-700 dark:text-emerald-400">
                    <button type="button" onClick={() => handleToggleSort('available')} className="group inline-flex items-center gap-0.5 font-bold ml-auto cursor-pointer">
                      <span>AVL STK</span>
                      {renderSortIcon('available')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 z-30 bg-yellow-50 dark:bg-yellow-950/60 text-right w-[82px] min-w-[82px] border-b border-slate-200 dark:border-slate-800 px-1.5 py-2 text-yellow-900 dark:text-yellow-300">
                    <button type="button" onClick={() => handleToggleSort('waiting')} className="group inline-flex items-center gap-0.5 font-black ml-auto cursor-pointer" title="Yellow Waiting List: Open Quotations + Un-Invoiced Sales Orders">
                      <span>WAITING</span>
                      {renderSortIcon('waiting')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 text-right w-[74px] min-w-[74px] border-b border-slate-200 dark:border-slate-800 px-1.5 py-2 text-emerald-700 dark:text-emerald-400">
                    <button type="button" onClick={() => handleToggleSort('in')} className="group inline-flex items-center gap-0.5 font-bold ml-auto cursor-pointer">
                      <span>IN STK</span>
                      {renderSortIcon('in')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 text-right w-[78px] min-w-[78px] border-b border-slate-200 dark:border-slate-800 px-1.5 py-2 text-rose-600 dark:text-rose-400">
                    <button type="button" onClick={() => handleToggleSort('out')} className="group inline-flex items-center gap-0.5 font-bold ml-auto cursor-pointer" title="OUT STK (Converted Invoices Only)">
                      <span>OUT (INV)</span>
                      {renderSortIcon('out')}
                    </button>
                  </TableHead>
                  <TableHead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 text-right w-[82px] min-w-[82px] border-r border-b border-slate-200 dark:border-slate-800 px-1.5 py-2">
                    <button type="button" onClick={() => handleToggleSort('valuation')} className="group inline-flex items-center gap-0.5 font-semibold ml-auto cursor-pointer">
                      <span>Value (₹)</span>
                      {renderSortIcon('valuation')}
                    </button>
                  </TableHead>

                  {/* Dynamic Date Columns */}
                  {matrixDates.length === 0 ? (
                    <TableHead className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 min-w-[130px] text-center border-b border-slate-200 dark:border-slate-800 text-slate-400">
                      No Movement Dates
                    </TableHead>
                  ) : (
                    matrixDates.map((dStr) => (
                      <TableHead
                        key={dStr}
                        className="sticky top-0 z-30 bg-slate-100 dark:bg-slate-950 w-[96px] min-w-[92px] text-center font-mono font-bold border-r border-b border-slate-200 dark:border-slate-800 px-1 py-2"
                      >
                        {dStr}
                      </TableHead>
                    ))
                  )}
                </TableRow>
              </TableHeader>

              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={10 + Math.max(1, matrixDates.length)} className="py-12 text-center text-slate-400 text-xs">
                      Loading finished product ledger &amp; matrix...
                    </TableCell>
                  </TableRow>
                ) : paginatedProducts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10 + Math.max(1, matrixDates.length)} className="py-12 text-center text-slate-400 text-xs">
                      No products match the active filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedProducts.map((prod, idx) => {
                    const isEven = idx % 2 === 1;
                    const cur = Number(prod.currentStock || 0);
                    const wait = Number(prod.waitingQty || 0);
                    const avl = Number(prod.availableStock ?? Math.max(0, cur - wait));
                    const hasWait = wait > 0;
                    const rowBg = hasWait
                      ? 'bg-yellow-50/75 dark:bg-yellow-950/20 hover:bg-yellow-100/75 dark:hover:bg-yellow-950/35'
                      : isEven
                      ? 'bg-slate-50/80 dark:bg-slate-800/35 hover:bg-emerald-50/60 dark:hover:bg-slate-800/70'
                      : 'bg-white dark:bg-slate-900 hover:bg-emerald-50/60 dark:hover:bg-slate-800/70';
                    const stickyBg = hasWait
                      ? 'bg-yellow-50 dark:bg-yellow-950/40'
                      : isEven
                      ? 'bg-slate-50 dark:bg-slate-800'
                      : 'bg-white dark:bg-slate-900';

                    return (
                      <TableRow key={prod.id} className={`${rowBg} border-b border-slate-200/70 dark:border-slate-800 text-[11px] group`}>
                        <TableCell
                          className={`sticky left-0 z-20 ${stickyBg} ${
                            hasWait ? 'border-l-4 border-l-yellow-400' : ''
                          } border-r border-slate-200 dark:border-slate-700 font-mono font-bold px-1.5 py-1.5 w-[72px] min-w-[72px] max-w-[72px] truncate`}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenQuery(prod.id)}
                            className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer block truncate"
                            title={`Open Stock Query for ${prod.code}`}
                          >
                            {prod.code}
                          </button>
                          {hasWait && (
                            <span className="inline-block mt-0.5 text-[8px] px-1 py-0 rounded bg-yellow-200 text-yellow-950 border border-yellow-400 font-bold leading-tight">
                              WAIT
                            </span>
                          )}
                        </TableCell>

                        <TableCell
                          className={`sticky left-[72px] z-20 ${stickyBg} border-r border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 px-1.5 py-1.5 w-[92px] min-w-[92px] max-w-[92px] truncate`}
                          title={`${prod.category}${prod.subcategory && prod.subcategory !== '-' ? ` • ${prod.subcategory}` : ''}`}
                        >
                          {prod.category || '—'}
                        </TableCell>

                        <TableCell
                          className={`sticky left-[164px] z-20 ${stickyBg} border-r border-slate-200 dark:border-slate-700 font-semibold text-slate-900 dark:text-white px-2 py-1.5 w-[140px] min-w-[140px] max-w-[140px] truncate`}
                          title={prod.name}
                        >
                          <button
                            type="button"
                            onClick={() => handleOpenQuery(prod.id)}
                            className="hover:underline text-left cursor-pointer truncate block w-full"
                          >
                            {prod.name}
                          </button>
                        </TableCell>

                        <TableCell
                          className={`sticky left-[304px] z-20 ${stickyBg} border-r-2 border-slate-300 dark:border-slate-700 shadow-[4px_0_6px_-2px_rgba(0,0,0,0.08)] font-mono text-slate-500 text-center px-1 py-1.5 w-[44px] min-w-[44px] max-w-[44px]`}
                        >
                          {prod.uom || 'pcs'}
                        </TableCell>

                        <TableCell className="text-right font-mono font-bold text-slate-900 dark:text-white px-1.5 py-1.5">
                          <div>{formatQty(cur)}</div>
                          {prod.hasStockDeviation && (
                            <div
                              className="text-[8.5px] font-bold text-amber-700 dark:text-amber-300 leading-tight"
                              title={`DB current_stock (${formatQty(prod.directStock)}) differs from sellable lots (${formatQty(cur)}) by ${Number(prod.stockDeviation || 0) >= 0 ? '+' : ''}${formatQty(prod.stockDeviation)}`}
                            >
                              DB:{formatQty(prod.directStock)}
                            </div>
                          )}
                        </TableCell>

                        <TableCell className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 px-1.5 py-1.5">
                          {formatQty(avl)}
                        </TableCell>

                        <TableCell className="text-right font-mono font-bold px-1.5 py-1.5">
                          {hasWait ? (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-yellow-100 dark:bg-yellow-950/70 text-yellow-950 dark:text-yellow-200 border border-yellow-400 text-[9.5px] font-black"
                              title={`Quotations: ${formatQty(prod.quotationWaitingQty)} | Sales Orders: ${formatQty(prod.salesOrderWaitingQty)}`}
                            >
                              🟡 {formatQty(wait)}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-normal">0</span>
                          )}
                        </TableCell>

                        <TableCell className="text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 px-1.5 py-1.5">
                          {Number(prod.periodInQty || 0) > 0 ? `+${formatQty(prod.periodInQty)}` : '0'}
                        </TableCell>

                        <TableCell className="text-right font-mono font-bold text-rose-600 dark:text-rose-400 px-1.5 py-1.5">
                          {Number(prod.periodOutQty || 0) > 0 ? `-${formatQty(prod.periodOutQty)}` : '0'}
                        </TableCell>

                        <TableCell className="text-right font-mono font-semibold text-slate-800 dark:text-slate-200 border-r border-slate-200 dark:border-slate-700 px-1.5 py-1.5">
                          ₹{Number(prod.valuation || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </TableCell>

                        {/* Matrix Date Cells */}
                        {matrixDates.length === 0 ? (
                          <TableCell className="text-center text-slate-400">—</TableCell>
                        ) : (
                          matrixDates.map((dStr) => {
                            const cell = matrixData[prod.id]?.[dStr];
                            if (!cell) {
                              return (
                                <TableCell key={dStr} className="text-center text-slate-300 dark:text-slate-700 border-r border-slate-100 dark:border-slate-800/80 px-1 py-1">
                                  —
                                </TableCell>
                              );
                            }

                            const hasIn = cell.inQty > 0;
                            const hasOut = cell.outQty > 0;
                            const hasCellWait = cell.waitingQty > 0;

                            return (
                              <TableCell
                                key={dStr}
                                onClick={() => setActiveCellModal({ product: prod, dateStr: dStr, cell })}
                                className={`text-center font-mono border-r border-slate-100 dark:border-slate-800/80 px-1 py-1 align-middle cursor-pointer transition-colors ${
                                  hasCellWait ? 'bg-yellow-50/90 dark:bg-yellow-950/30 hover:bg-yellow-100/80' : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/70'
                                }`}
                              >
                                <div className="flex flex-col items-center gap-0.5">
                                  {hasIn && (
                                    <div className="w-full inline-flex flex-col items-center px-1 py-0.2 rounded bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800">
                                      <span className="font-bold text-emerald-700 dark:text-emerald-300 text-[9.5px] leading-tight">
                                        +{formatQty(cell.inQty)}
                                      </span>
                                      {cell.inDocs[0]?.docNo && (
                                        <span className="text-[7.5px] text-emerald-700/80 dark:text-emerald-400 truncate max-w-[82px]">
                                          #{cell.inDocs[0].docNo}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {hasOut && (
                                    <div className="w-full inline-flex flex-col items-center px-1 py-0.2 rounded bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800">
                                      <span className="font-bold text-rose-700 dark:text-rose-300 text-[9.5px] leading-tight">
                                        -{formatQty(cell.outQty)}
                                      </span>
                                      {cell.invoiceDocs.slice(0, 2).map((inv, invIdx) => (
                                        <button
                                          key={invIdx}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleNavigateSales(inv.orderId, inv.docNo);
                                          }}
                                          className="text-[7.5px] font-bold text-rose-700 dark:text-rose-300 hover:underline truncate max-w-[82px] cursor-pointer"
                                          title={`Converted Invoice: ${inv.docNo} (${inv.partyName})`}
                                        >
                                          #{inv.docNo}
                                        </button>
                                      ))}
                                    </div>
                                  )}

                                  {hasCellWait && (
                                    <div className="w-full flex flex-col items-center gap-0.5 rounded bg-yellow-100 dark:bg-yellow-950/85 border border-yellow-400 dark:border-yellow-600 px-1 py-0.5 shadow-2xs">
                                      <span className="inline-flex items-center gap-0.5 font-black text-yellow-950 dark:text-yellow-200 text-[9px] leading-tight">
                                        <span className="w-1.5 h-1.5 rounded-full bg-yellow-500 animate-pulse shrink-0" />
                                        <span>{formatQty(cell.waitingQty)} WAIT</span>
                                      </span>
                                      {cell.waitingDocs.slice(0, 2).map((wd, wIdx) => (
                                        <button
                                          key={wIdx}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleNavigateSales(wd.orderId, wd.docNo);
                                          }}
                                          className="w-full px-1 py-0.2 rounded bg-yellow-300/90 hover:bg-yellow-400 text-yellow-950 dark:bg-yellow-800 dark:text-yellow-100 font-mono font-extrabold text-[7.5px] leading-tight truncate border border-yellow-500/70 cursor-pointer"
                                          title={`${wd.orderType} #${wd.docNo} (${wd.partyName}) — Waiting to convert to Invoice`}
                                        >
                                          {wd.stageBadge}: {wd.docNo}
                                        </button>
                                      ))}
                                      {cell.waitingDocs.length > 2 && (
                                        <span className="text-[7.5px] font-bold text-yellow-900 dark:text-yellow-300">
                                          +{cell.waitingDocs.length - 2} more
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </TableCell>
                            );
                          })
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile & Tablet Cards View (< lg, unless Tablet Table active) */}
          <div className={`${tabletViewMode === 'table' ? 'hidden' : 'lg:hidden'} divide-y divide-slate-200 dark:divide-slate-800 ${isFullscreen ? 'flex-1 min-h-0 overflow-y-auto' : ''}`}>
            {isLoading ? (
              <div className="p-8 text-center text-slate-400 text-xs">Loading finished product ledger...</div>
            ) : paginatedProducts.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">No products found matching active filters.</div>
            ) : (
              paginatedProducts.map((prod) => {
                const hasWait = Number(prod.waitingQty || 0) > 0;
                const activeDates = matrixDates.filter((d) => matrixData[prod.id]?.[d]);

                return (
                  <div
                    key={prod.id}
                    className={`p-3 sm:p-4 space-y-2.5 ${
                      hasWait ? 'bg-yellow-50/50 dark:bg-yellow-950/20 border-l-4 border-l-yellow-400' : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleOpenQuery(prod.id)}
                            className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {prod.code}
                          </button>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                            {prod.category}
                          </span>
                          {hasWait && (
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-yellow-200 text-yellow-950 border border-yellow-400 font-bold">
                              🟡 WAITING LIST
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenQuery(prod.id)}
                          className="text-left font-bold text-sm text-slate-900 dark:text-white hover:underline cursor-pointer mt-0.5 block"
                        >
                          {prod.name}
                        </button>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="text-sm font-black text-slate-900 dark:text-white">
                          {formatQty(prod.currentStock)} <span className="text-[10px] font-normal text-slate-500">{prod.uom}</span>
                        </div>
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                          Avl: {formatQty(prod.availableStock)}
                        </div>
                      </div>
                    </div>

                    {/* 5-Metric Strip */}
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 text-[11px] font-mono">
                      <div>
                        <span className="text-[9px] font-sans text-slate-400 block">IN (+)</span>
                        <strong className="text-emerald-600 dark:text-emerald-400">+{formatQty(prod.periodInQty)}</strong>
                      </div>
                      <div>
                        <span className="text-[9px] font-sans text-slate-400 block">OUT (INV)</span>
                        <strong className="text-rose-600 dark:text-rose-400">-{formatQty(prod.periodOutQty)}</strong>
                      </div>
                      <div>
                        <span className="text-[9px] font-sans text-slate-400 block">🟡 WAITING</span>
                        <strong className="text-yellow-800 dark:text-yellow-300">{formatQty(prod.waitingQty)}</strong>
                      </div>
                      <div>
                        <span className="text-[9px] font-sans text-slate-400 block">Price</span>
                        <span>₹{Number(prod.salePrice || 0).toFixed(0)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] font-sans text-slate-400 block">Value</span>
                        <strong className="text-slate-900 dark:text-white">₹{Number(prod.valuation || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                      </div>
                    </div>

                    {/* Pending Quotation / Sales Order Badges */}
                    {hasWait && Array.isArray(prod.waitingOrders) && prod.waitingOrders.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {prod.waitingOrders.slice(0, 4).map((w, wIdx) => (
                          <button
                            key={wIdx}
                            type="button"
                            onClick={() => handleNavigateSales(w.orderId, w.docNo)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-yellow-100 hover:bg-yellow-200 text-yellow-950 border border-yellow-400 font-mono text-[10px] font-bold cursor-pointer"
                          >
                            <span>🟡 {w.stageBadge}: {w.docNo}</span>
                            <span className="opacity-80">({formatQty(w.qty)})</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Date Movement Chips */}
                    {activeDates.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                        {activeDates.map((dStr) => {
                          const c = matrixData[prod.id]?.[dStr];
                          if (!c) return null;
                          return (
                            <div
                              key={dStr}
                              onClick={() => setActiveCellModal({ product: prod, dateStr: dStr, cell: c })}
                              className={`p-2 rounded-xl border font-mono text-xs cursor-pointer ${
                                c.waitingQty > 0
                                  ? 'bg-yellow-50 dark:bg-yellow-950/35 border-yellow-400'
                                  : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[10.5px] font-bold mb-1">
                                <span>{dStr}</span>
                                <span className="text-[9.5px] text-slate-500">{c.transactions.length} tx</span>
                              </div>
                              <div className="flex items-center gap-1 flex-wrap text-[10.5px]">
                                {c.inQty > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold">
                                    +{formatQty(c.inQty)}
                                  </span>
                                )}
                                {c.outQty > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 font-bold">
                                    -{formatQty(c.outQty)} INV
                                  </span>
                                )}
                                {c.waitingQty > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-yellow-200 text-yellow-950 font-bold border border-yellow-400">
                                    🟡 {formatQty(c.waitingQty)} WAIT
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <Button size="sm" onClick={() => handleOpenQuery(prod.id)} className="h-8 px-3 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer">
                        <Eye className="w-3.5 h-3.5 mr-1" /> View Query
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleOpenLedgerDrawer(prod)} className="h-8 px-3 text-xs font-bold cursor-pointer">
                        <History className="w-3.5 h-3.5 mr-1" /> Ledger
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      ) : viewMode === 'summary' ? (
        /* ══════════════════════════════════════════════════════════════════
           VIEW B: PRODUCT MASTER SUMMARY (INVENTORY + WAITING + INVOICE OUT)
           ══════════════════════════════════════════════════════════════════ */
        <Card className="border-slate-200 dark:border-slate-800 shadow-2xs bg-white dark:bg-slate-900 overflow-hidden py-0 gap-0">
          {/* Mobile/Tablet Cards (< lg) */}
          <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {paginatedProducts.map((prod) => (
              <div key={prod.id} className="p-3.5 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{prod.code}</span>
                      <span className="px-2 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[10px]">{prod.category}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold ${
                          prod.status === 'OK'
                            ? 'bg-emerald-100 text-emerald-700'
                            : prod.status === 'Low'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {prod.status === 'OK' ? 'Optimal' : prod.status}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white mt-0.5">{prod.name}</h3>
                  </div>
                  <div className="text-right font-mono">
                    <div className="font-black text-slate-900 dark:text-white">
                      {formatQty(prod.currentStock)} {prod.uom}
                    </div>
                    <div className="text-[10px] text-slate-500">Min: {prod.minLevel} / R: {prod.reorderPoint}</div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono text-[11px]">
                  <div>
                    <span className="text-[9px] text-slate-400 block font-sans">AVL</span>
                    <strong className="text-emerald-600">{formatQty(prod.availableStock)}</strong>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 block font-sans">WAIT (QT/SO)</span>
                    <strong className="text-yellow-800 dark:text-yellow-300">{formatQty(prod.waitingQty)}</strong>
                  </div>
                  <div>
                    <span className="text-[9px] text-slate-400 block font-sans">OUT (INV)</span>
                    <strong className="text-rose-600">-{formatQty(prod.periodOutQty)}</strong>
                  </div>
                  <div className="text-right">
                    <span className="text-[9px] text-slate-400 block font-sans">Valuation</span>
                    <strong>₹{Number(prod.valuation || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button size="sm" onClick={() => handleOpenQuery(prod.id)} className="h-8 px-3 bg-indigo-600 text-white text-xs font-bold cursor-pointer">
                    <Eye className="w-3.5 h-3.5 mr-1" /> View Query
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleOpenLedgerDrawer(prod)} className="h-8 px-3 text-xs font-bold cursor-pointer">
                    <History className="w-3.5 h-3.5 mr-1" /> Ledger
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (>= lg) */}
          <div className="hidden lg:block overflow-x-auto max-h-[68vh]">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800 uppercase text-[10px]">
                <tr>
                  <StockSortableTh label="Code" field="code" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} />
                  <StockSortableTh label="Product Name" field="name" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} />
                  <StockSortableTh label="Category / Sub" field="category" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} />
                  <StockSortableTh label="Health" field="health" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} align="center" />
                  <StockSortableTh label="TOT STK" field="stock" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} align="right" />
                  <StockSortableTh
                    label="🟡 Waiting (QT/SO)"
                    field="waiting"
                    sortKey={sortBy}
                    onToggle={handleToggleSort}
                    renderIcon={renderSortIcon}
                    align="right"
                    className="text-yellow-800 dark:text-yellow-300"
                  />
                  <StockSortableTh
                    label="AVL STK"
                    field="available"
                    sortKey={sortBy}
                    onToggle={handleToggleSort}
                    renderIcon={renderSortIcon}
                    align="right"
                    className="text-emerald-700 dark:text-emerald-400"
                  />
                  <StockSortableTh
                    label="IN (+)"
                    field="in"
                    sortKey={sortBy}
                    onToggle={handleToggleSort}
                    renderIcon={renderSortIcon}
                    align="right"
                    className="text-emerald-700 dark:text-emerald-400"
                  />
                  <StockSortableTh
                    label="OUT INV (-)"
                    field="out"
                    sortKey={sortBy}
                    onToggle={handleToggleSort}
                    renderIcon={renderSortIcon}
                    align="right"
                    className="text-rose-600 dark:text-rose-400"
                  />
                  <StockSortableTh label="Sale Price" field="rate" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} align="right" />
                  <StockSortableTh label="Total Value" field="valuation" sortKey={sortBy} onToggle={handleToggleSort} renderIcon={renderSortIcon} align="right" />
                  <th className="px-3 py-2.5 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedProducts.map((prod) => (
                  <tr
                    key={prod.id}
                    className={`${Number(prod.waitingQty || 0) > 0 ? 'bg-yellow-50/50 dark:bg-yellow-950/15' : ''} hover:bg-slate-50 dark:hover:bg-slate-800/40`}
                  >
                    <td className="px-3 py-2.5 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      <button type="button" onClick={() => handleOpenQuery(prod.id)} className="hover:underline cursor-pointer">
                        {prod.code}
                      </button>
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white">
                      <button type="button" onClick={() => handleOpenQuery(prod.id)} className="hover:underline text-left cursor-pointer">
                        {prod.name}
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium">{prod.category}</span>
                      {prod.subcategory && prod.subcategory !== '-' && (
                        <span className="ml-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 text-[10px]">
                          {prod.subcategory}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 text-[9.5px] font-bold rounded-lg ${
                          prod.status === 'OK'
                            ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                            : prod.status === 'Low'
                            ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                            : 'bg-rose-500/10 text-rose-600 border border-rose-500/20'
                        }`}
                      >
                        {prod.status === 'OK' ? 'Optimal' : prod.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      <div>
                        {formatQty(prod.currentStock)} <span className="text-[10px] text-slate-400 font-normal">{prod.uom}</span>
                      </div>
                      {prod.hasStockDeviation && (
                        <div className="text-[9.5px] font-bold text-amber-700 dark:text-amber-300">
                          DB: {formatQty(prod.directStock)} ({Number(prod.stockDeviation || 0) >= 0 ? '+' : ''}{formatQty(prod.stockDeviation)})
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {Number(prod.waitingQty || 0) > 0 ? (
                        <span className="px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-950 border border-yellow-400 text-[10px] font-black">
                          🟡 {formatQty(prod.waitingQty)}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-normal">0</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatQty(prod.availableStock)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-600">
                      <div>+{formatQty(prod.periodInQty)}</div>
                      {prod.hasMovementDeviation && (
                        <div
                          className="text-[9.5px] font-semibold text-amber-700 dark:text-amber-300"
                          title={`Raw movements (${formatQty(prod.rawMovementInQty)}) vs End-Production (${formatQty(prod.endProductionQty)})`}
                        >
                          Mov:{formatQty(prod.rawMovementInQty)} | EP:{formatQty(prod.endProductionQty)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-600">
                      -{formatQty(prod.periodOutQty)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">₹{Number(prod.salePrice || 0).toFixed(2)}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      ₹{Number(prod.valuation || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleOpenQuery(prod.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenLedgerDrawer(prod)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold cursor-pointer"
                        >
                          <History className="w-3 h-3" /> Ledger
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        /* ══════════════════════════════════════════════════════════════════
           VIEW C: DETAILED TRANSACTION STREAM (GREEN IN / RED INV / YELLOW QT-SO)
           ══════════════════════════════════════════════════════════════════ */
        <Card className="border-slate-200 dark:border-slate-800 shadow-2xs bg-white dark:bg-slate-900 overflow-hidden py-0 gap-0">
          {/* Mobile/Tablet Cards (< lg) */}
          <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {paginatedStream.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">No transactions match filters.</div>
            ) : (
              paginatedStream.map((tx) => {
                const isIn = tx.flow === 'IN';
                const isWait = tx.flow === 'WAITING_LIST';
                return (
                  <div
                    key={tx.id}
                    className={`p-3.5 space-y-1.5 text-xs ${isWait ? 'bg-yellow-50/50 dark:bg-yellow-950/20 border-l-4 border-l-yellow-400' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                              isIn ? 'bg-emerald-600 text-white' : isWait ? 'bg-yellow-400 text-yellow-950' : 'bg-rose-600 text-white'
                            }`}
                          >
                            {isIn ? 'IN' : isWait ? `WAITING (${tx.stageBadge})` : `OUT (${tx.stageBadge})`}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">#{tx.docNo || tx.referenceNo}</span>
                        </div>
                        <div className="font-bold text-slate-800 dark:text-slate-200 mt-1">
                          [{tx.productCode}] {tx.productName}
                        </div>
                        <div className="text-[10.5px] text-slate-500">
                          {tx.date ? new Date(tx.date).toLocaleString('en-IN') : '—'} • {tx.partyName}
                        </div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div
                          className={`text-sm font-black ${
                            isIn ? 'text-emerald-600' : isWait ? 'text-yellow-900 dark:text-yellow-200' : 'text-rose-600'
                          }`}
                        >
                          {isIn ? '+' : isWait ? '🟡 ' : '-'}
                          {formatQty(tx.quantity)} {tx.uom}
                        </div>
                        <div className="text-[10.5px] text-slate-500">₹{Number(tx.amount || 0).toLocaleString('en-IN')}</div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Stream Table (>= lg) */}
          <div className="hidden lg:block overflow-x-auto max-h-[68vh]">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800 uppercase text-[10px]">
                <tr>
                  <StockSortableTh label="Date & Time" field="date" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} />
                  <StockSortableTh label="Flow Status" field="flow" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} align="center" />
                  <StockSortableTh label="Transaction Type" field="type" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} />
                  <StockSortableTh label="Product" field="name" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} />
                  <StockSortableTh label="Document Ref" field="doc" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} />
                  <StockSortableTh label="Batch / Status" field="batch" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} />
                  <StockSortableTh label="Party / Source" field="party" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} />
                  <StockSortableTh
                    label="IN (+)"
                    field="in"
                    sortKey={streamSortBy}
                    onToggle={handleToggleStreamSort}
                    renderIcon={renderStreamSortIcon}
                    align="right"
                    className="text-emerald-700 dark:text-emerald-400"
                  />
                  <StockSortableTh
                    label="OUT INV (-)"
                    field="out"
                    sortKey={streamSortBy}
                    onToggle={handleToggleStreamSort}
                    renderIcon={renderStreamSortIcon}
                    align="right"
                    className="text-rose-600 dark:text-rose-400"
                  />
                  <StockSortableTh
                    label="🟡 Waiting"
                    field="waiting"
                    sortKey={streamSortBy}
                    onToggle={handleToggleStreamSort}
                    renderIcon={renderStreamSortIcon}
                    align="right"
                    className="text-yellow-800 dark:text-yellow-300"
                  />
                  <StockSortableTh label="Amount (₹)" field="amount" sortKey={streamSortBy} onToggle={handleToggleStreamSort} renderIcon={renderStreamSortIcon} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedStream.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-400">
                      No transactions match the current filter.
                    </td>
                  </tr>
                ) : (
                  paginatedStream.map((tx) => {
                    const isIn = tx.flow === 'IN';
                    const isOut = tx.flow === 'OUT';
                    const isWait = tx.flow === 'WAITING_LIST';
                    return (
                      <tr
                        key={tx.id}
                        className={`${
                          isWait
                            ? 'bg-yellow-50/75 dark:bg-yellow-950/20 border-l-4 border-l-yellow-400'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {tx.date ? new Date(tx.date).toLocaleString('en-IN') : '—'}
                        </td>
                        <td className="px-3 py-2 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                              isIn
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isOut
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-yellow-200 text-yellow-950 border border-yellow-400'
                            }`}
                          >
                            {isIn ? '🟢 IN' : isOut ? `🔴 OUT (${tx.stageBadge})` : `🟡 WAIT (${tx.stageBadge})`}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-700 dark:text-slate-300">{tx.typeLabel}</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => handleOpenQuery(tx.productId)}
                            className="text-left hover:underline cursor-pointer"
                          >
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 mr-1">[{tx.productCode}]</span>
                            <span className="font-bold text-slate-900 dark:text-white">{tx.productName}</span>
                          </button>
                        </td>
                        <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">
                          {(isOut || isWait) && tx.docNo ? (
                            <button
                              type="button"
                              onClick={() => handleNavigateSales(tx.orderId, tx.docNo)}
                              className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                            >
                              <span>{tx.docNo}</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            tx.docNo || tx.referenceNo
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {tx.orderStatus || tx.batchNo || '—'}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-700 dark:text-slate-300">{tx.partyName}</td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-emerald-600">
                          {isIn ? `+${formatQty(tx.quantity)}` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-rose-600">
                          {isOut ? `-${formatQty(tx.quantity)}` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-yellow-800 dark:text-yellow-300">
                          {isWait ? `🟡 ${formatQty(tx.quantity)}` : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold text-slate-900 dark:text-white">
                          ₹{Number(tx.amount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ── PAGINATION BAR ── */}
      {viewMode !== 'stream' && totalPages > 1 && (
        <div className="px-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row justify-between items-center gap-2 text-xs">
          <div className="text-slate-500">
            Showing {(safePage - 1) * ITEMS_PER_PAGE + 1} to {Math.min(safePage * ITEMS_PER_PAGE, filteredProducts.length)} of {filteredProducts.length} products
          </div>
          <Pagination currentPage={safePage} totalPages={totalPages} onPageChange={setCurrentPage} />
        </div>
      )}

      {viewMode === 'stream' && totalStreamPages > 1 && (
        <div className="px-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row justify-between items-center gap-2 text-xs">
          <div className="text-slate-500">
            Showing {(safeStreamPage - 1) * STREAM_PER_PAGE + 1} to {Math.min(safeStreamPage * STREAM_PER_PAGE, filteredTransactions.length)} of {filteredTransactions.length} transactions
          </div>
          <Pagination currentPage={safeStreamPage} totalPages={totalStreamPages} onPageChange={setStreamPage} />
        </div>
      )}

      {/* ── MODALS & DRAWERS ── */}
      <ProductDateCellModal
        cellContext={activeCellModal}
        onClose={() => setActiveCellModal(null)}
        onNavigateSales={handleNavigateSales}
        onOpenQuery={handleOpenQuery}
      />

      <ProductExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        onExportMatrixExcel={handleExportMatrixExcel}
        onExportStreamExcel={handleExportStreamExcel}
        onExportPdf={handleExportPdf}
        productCount={filteredProducts.length}
        txCount={filteredTransactions.length}
        dateCount={matrixDates.length}
        periodLabel={summary.periodLabel || periodInfo.label}
      />

      <ProductStockQueryModal
        productId={selectedQueryProductId}
        isOpen={showQueryModal}
        onClose={() => {
          setShowQueryModal(false);
          setSelectedQueryProductId(null);
        }}
        onOpenHistory={(pId) => {
          const match = products.find((p) => p.id === pId);
          if (match) setSelectedProductForHistory(match);
          setShowProductDrawer(true);
        }}
        onSelectProduct={(pId) => setSelectedQueryProductId(pId)}
        allProducts={products}
      />

      <ProductHistoryDrawer
        productId={selectedProductForHistory?.id}
        isOpen={showProductDrawer}
        onClose={() => {
          setShowProductDrawer(false);
          setSelectedProductForHistory(null);
        }}
      />
    </div>
  );
}
