import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  BookOpenCheck, ArrowLeft, Search, RefreshCw, Download, FileSpreadsheet,
  FileText, Printer, ArrowUpDown, ArrowUp, ArrowDown, Eye, ExternalLink,
  Layers, ShieldCheck, IndianRupee, Landmark, Filter, RotateCcw,
  ChevronRight, AlertTriangle, TrendingUp, TrendingDown
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import { formatINR, renderPaymentStatusChip } from '@/utils/financeFormatters';
import { exportToCSV, exportToPDF } from '@/utils/reportExportUtils';
import BankStatementPagination from '../components/bank-statement/BankStatementPagination';
import GstVoucherDrilldownModal from '../components/GstVoucherDrilldownModal';
import {
  INDIAN_FY_MONTHS,
  QUICK_FILTER_OPTIONS,
  TAX_COMPONENT_OPTIONS,
  SALES_SCOPE_OPTIONS,
  DEFAULT_GST_LEDGER_FILTERS,
  getRateBadgeTone,
  formatTallyDate,
  buildGstLedgerQueryParams,
  parseGstLedgerUrlState,
  resolveFilterPeriodLabel,
} from '../utils/gstRateLedgerUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * TallyPrime-Style GST Rate-Wise Ledger Display & Transaction Report.
 * Screen 1: Consolidated GST Rate Classification Dashboard + Duty/Tax Ledger Breakdown.
 * Screen 2: Selected GST Rate Transaction Register with Intrastate/Interstate filters, Dr/Cr totals & Drilldown.
 */
export default function GstRateLedgerPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const company = useCompanyStore((s) => s.company);

  const initialUrlState = useMemo(() => parseGstLedgerUrlState(location.search), [location.search]);

  const [selectedRateKey, setSelectedRateKey] = useState(initialUrlState.selectedRateKey);
  const [filters, setFilters] = useState(initialUrlState.filters);
  const [searchInput, setSearchInput] = useState(initialUrlState.filters.search || '');

  // Screen 1 Dashboard state
  const [summaryData, setSummaryData] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [summaryError, setSummaryError] = useState('');

  // Screen 2 Rate Detail & Transactions state
  const [txnData, setTxnData] = useState(null);
  const [loadingTxns, setLoadingTxns] = useState(false);
  const [txnError, setTxnError] = useState('');

  // Drilldown Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalDetail, setModalDetail] = useState(null);

  // Export state
  const [exportingType, setExportingType] = useState('');

  // Sync URL query params cleanly without triggering loop on back/forward
  const syncUrl = useCallback((nextRateKey, nextFilters) => {
    const params = buildGstLedgerQueryParams(nextFilters, nextRateKey);
    const qs = new URLSearchParams(params).toString();
    const target = qs ? `${location.pathname}?${qs}` : location.pathname;
    if (`${location.pathname}${location.search}` !== target) {
      navigate(target, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  // Debounce search input -> filters.search
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((prev) => {
        if (prev.search === searchInput) return prev;
        const next = { ...prev, search: searchInput, page: 1 };
        syncUrl(selectedRateKey, next);
        return next;
      });
    }, 280);
    return () => clearTimeout(t);
  }, [searchInput, selectedRateKey, syncUrl]);

  // Fetch Screen 1 Summary Dashboard
  const fetchSummary = useCallback(async () => {
    try {
      setLoadingSummary(true);
      setSummaryError('');
      const params = {
        financialYear: filters.financialYear,
        month: filters.month,
        quickFilter: filters.quickFilter,
        from: filters.from,
        to: filters.to,
        salesScope: filters.salesScope,
      };
      const res = await api.get('/reports/gst-ledger/summary', { params });
      if (res.data?.success) {
        setSummaryData(res.data.data);
      } else {
        setSummaryError(res.data?.error || 'Failed to load GST Rate Summary');
      }
    } catch (err) {
      setSummaryError(err?.response?.data?.error || err.message || 'Unable to load GST Rate Ledger Summary');
    } finally {
      setLoadingSummary(false);
    }
  }, [filters.financialYear, filters.month, filters.quickFilter, filters.from, filters.to, filters.salesScope]);

  // Fetch Screen 2 Rate Transactions
  const fetchTransactions = useCallback(async () => {
    if (!selectedRateKey) return;
    try {
      setLoadingTxns(true);
      setTxnError('');
      const params = {
        gstRate: selectedRateKey,
        financialYear: filters.financialYear,
        month: filters.month,
        quickFilter: filters.quickFilter,
        from: filters.from,
        to: filters.to,
        type: filters.type,
        taxComponent: filters.taxComponent,
        voucherType: filters.voucherType,
        salesScope: filters.salesScope,
        search: filters.search,
        sortBy: filters.sortBy,
        sortDir: filters.sortDir,
        page: filters.page,
        limit: filters.limit,
      };
      const res = await api.get('/reports/gst-ledger/transactions', { params });
      if (res.data?.success) {
        setTxnData(res.data.data);
      } else {
        setTxnError(res.data?.error || 'Failed to load GST transactions');
      }
    } catch (err) {
      setTxnError(err?.response?.data?.error || err.message || 'Unable to load GST transactions');
    } finally {
      setLoadingTxns(false);
    }
  }, [
    selectedRateKey, filters.financialYear, filters.month, filters.quickFilter,
    filters.from, filters.to, filters.type, filters.taxComponent, filters.voucherType,
    filters.salesScope, filters.search, filters.sortBy, filters.sortDir, filters.page, filters.limit,
  ]);

  useEffect(() => {
    const t = setTimeout(() => { void fetchSummary(); }, 0);
    return () => clearTimeout(t);
  }, [fetchSummary]);

  useEffect(() => {
    if (!selectedRateKey) return undefined;
    const t = setTimeout(() => { void fetchTransactions(); }, 0);
    return () => clearTimeout(t);
  }, [selectedRateKey, fetchTransactions]);

  const updateFilter = (patch) => {
    setFilters((prev) => {
      const next = { ...prev, ...patch, page: patch.page !== undefined ? patch.page : 1 };
      syncUrl(selectedRateKey, next);
      return next;
    });
  };

  const handleOpenRate = (rateKey) => {
    setSelectedRateKey(rateKey);
    const next = { ...filters, page: 1 };
    setFilters(next);
    syncUrl(rateKey, next);
  };

  const handleBackToDashboard = () => {
    setSelectedRateKey(null);
    const next = { ...filters, type: 'ALL', taxComponent: 'ALL', voucherType: 'ALL', search: '', page: 1 };
    setSearchInput('');
    setFilters(next);
    syncUrl(null, next);
  };

  const handleResetFilters = () => {
    const next = { ...DEFAULT_GST_LEDGER_FILTERS };
    setSearchInput('');
    setFilters(next);
    syncUrl(selectedRateKey, next);
  };

  const handleSort = (column) => {
    const nextDir = filters.sortBy === column && filters.sortDir === 'desc' ? 'asc' : 'desc';
    updateFilter({ sortBy: column, sortDir: nextDir, page: 1 });
  };

  const openVoucherModal = async (row) => {
    setModalOpen(true);
    setModalLoading(true);
    setModalError('');
    setModalDetail(null);
    try {
      const res = await api.get(`/reports/gst-ledger/transactions/${encodeURIComponent(row.sourceType)}/${encodeURIComponent(row.sourceId)}`);
      if (res.data?.success) {
        setModalDetail(res.data.data);
      } else {
        setModalError(res.data?.error || 'Could not load voucher detail');
      }
    } catch (err) {
      setModalError(err?.response?.data?.error || err.message || 'Unable to fetch voucher detail');
    } finally {
      setModalLoading(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      setExportingType('xlsx');
      const params = {
        ...buildGstLedgerQueryParams(filters, selectedRateKey || 'ALL'),
        format: 'xlsx',
      };
      const res = await api.get('/reports/gst-ledger/export', { params, responseType: 'blob' });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gst-rate-ledger_${selectedRateKey || 'SUMMARY'}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(`Excel export failed: ${err?.message || 'Error'}`);
    } finally {
      setExportingType('');
    }
  };

  const handleExportCsvOrPdf = async (mode) => {
    try {
      setExportingType(mode);
      const companyTitle = company?.companyName || 'Manufacturing ERP';
      const periodLabel = resolveFilterPeriodLabel(filters);

      if (!selectedRateKey) {
        // Export Screen 1 Summary Classifications
        const cols = [
          { header: 'GST Rate', accessor: (r) => r.label },
          { header: 'Classification', accessor: (r) => r.classification },
          { header: 'Purchases', accessor: (r) => r.purchaseCount },
          { header: 'Sales', accessor: (r) => r.salesCount },
          { header: 'Purchase Taxable', accessor: (r) => r.purchaseTaxableAmount },
          { header: 'Sales Taxable', accessor: (r) => r.salesTaxableAmount },
          { header: 'Purchase GST', accessor: (r) => r.purchaseGstAmount },
          { header: 'Sales GST', accessor: (r) => r.salesGstAmount },
          { header: 'Total Txns', accessor: (r) => r.totalTransactions },
        ];
        if (mode === 'csv') {
          exportToCSV('gst-rate-classification-summary', cols, classifications);
        } else {
          exportToPDF({
            title: 'GST Rate-Wise Ledger Summary',
            subtitle: `Period: ${periodLabel} | Scope: ${filters.salesScope}`,
            columns: cols,
            data: classifications,
            companyName: companyTitle,
            summaryCards: [
              { label: 'Total Purchases', value: formatINR(summary?.totalPurchaseAmount) },
              { label: 'Total Sales', value: formatINR(summary?.totalSalesAmount) },
              { label: 'Input ITC GST', value: formatINR(summary?.totalPurchaseGst) },
              { label: 'Output Sales GST', value: formatINR(summary?.totalSalesGst) },
            ],
          });
        }
        return;
      }

      // Export Screen 2 Full Matching Rows (Server fetch with exportAll=true)
      const params = {
        ...buildGstLedgerQueryParams(filters, selectedRateKey),
        exportAll: 'true',
      };
      const res = await api.get('/reports/gst-ledger/transactions', { params });
      const rows = res.data?.data?.rows || [];
      const cols = [
        { header: 'Date', accessor: (r) => formatTallyDate(r.date) },
        { header: 'Voucher No', accessor: (r) => r.voucherNo },
        { header: 'Invoice No', accessor: (r) => r.invoiceNo || '-' },
        { header: 'Party Name', accessor: (r) => r.partyName },
        { header: 'GSTIN', accessor: (r) => r.partyGstin || '-' },
        { header: 'Type', accessor: (r) => r.voucherType },
        { header: 'GST Rate', accessor: (r) => r.gstRateLabel },
        { header: 'HSN/SAC', accessor: (r) => r.hsnSac || '-' },
        { header: 'Taxable', accessor: (r) => r.taxableAmount },
        { header: 'CGST', accessor: (r) => r.cgstAmount },
        { header: 'SGST', accessor: (r) => r.sgstAmount },
        { header: 'IGST', accessor: (r) => r.igstAmount },
        { header: 'Debit', accessor: (r) => r.debitAmount },
        { header: 'Credit', accessor: (r) => r.creditAmount },
      ];
      if (mode === 'csv') {
        exportToCSV(`gst-ledger-${selectedRateKey}`, cols, rows);
      } else {
        exportToPDF({
          title: `GST Rate Ledger — ${txnData?.selectedRateInfo?.label || selectedRateKey}`,
          subtitle: `Period: ${periodLabel} | Component: ${filters.taxComponent} | Matching Records: ${rows.length}`,
          columns: cols,
          data: rows,
          companyName: companyTitle,
          summaryCards: [
            { label: 'Taxable Value', value: formatINR(txnSummary?.taxableAmount) },
            { label: 'Total GST', value: formatINR(txnSummary?.totalGstAmount) },
            { label: 'Total Debit', value: formatINR(txnSummary?.debitAmount) },
            { label: 'Total Credit', value: formatINR(txnSummary?.creditAmount) },
          ],
        });
      }
    } catch (err) {
      alert(`Export failed: ${err?.message || 'Error'}`);
    } finally {
      setExportingType('');
    }
  };

  const classifications = summaryData?.classifications || [];
  const taxLedgers = summaryData?.taxLedgerSummary || [];
  const summary = summaryData?.summary || {};
  const availableFinYears = summaryData?.availableFinYears || ['2026-27', '2025-26', '2024-25'];

  const txnRows = txnData?.rows || [];
  const txnSummary = txnData?.summary || {};
  const txnMeta = txnData?.meta || { total: 0, page: 1, limit: 25, totalPages: 1 };
  const tabCounts = txnData?.tabCounts || { ALL: 0, PURCHASE: 0, SALES: 0, RETURN: 0 };
  const selectedRateInfo = txnData?.selectedRateInfo;
  const voucherTypes = txnData?.voucherTypes || [];

  const activePeriodLabel = resolveFilterPeriodLabel(filters);

  const renderSortIcon = (col) => {
    if (filters.sortBy !== col) return <ArrowUpDown className="w-3 h-3 opacity-40 inline ml-1" />;
    return filters.sortDir === 'asc'
      ? <ArrowUp className="w-3 h-3 text-emerald-500 inline ml-1" />
      : <ArrowDown className="w-3 h-3 text-emerald-500 inline ml-1" />;
  };

  const isLoadingActive = selectedRateKey ? loadingTxns : loadingSummary;

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F4F6FA] dark:bg-slate-950 text-[#14213D] dark:text-slate-100 p-2 sm:p-3 transition-colors print:bg-white print:p-0">
      <div className="w-full space-y-3">
        {/* TallyPrime Gateway Header */}
        <header className="bg-[#111A36] dark:bg-slate-900 dark:border dark:border-slate-800 text-white rounded-[14px] px-3.5 py-3 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <BookOpenCheck className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                {selectedRateKey && (
                  <button
                    type="button"
                    onClick={handleBackToDashboard}
                    className="h-6 px-2 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    <span>Rate List</span>
                  </button>
                )}
                <h1 className="text-base sm:text-lg font-black tracking-tight truncate">
                  {selectedRateKey
                    ? `GST Rate Ledger — ${selectedRateInfo?.label || selectedRateKey}`
                    : 'GST Rate-Wise Ledger Display'}
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-bold text-emerald-200">
                  <ShieldCheck className="w-3 h-3" />
                  <span>{activePeriodLabel}</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-300/90 mt-0.5 truncate">
                Gateway of Accounts <ChevronRight className="w-3 h-3 inline opacity-60" /> Display <ChevronRight className="w-3 h-3 inline opacity-60" /> Statutory GST Reports
                {selectedRateKey ? ` > ${selectedRateInfo?.label || selectedRateKey}` : ' > Dynamic Rate Classification'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => (selectedRateKey ? fetchTransactions() : fetchSummary())}
              disabled={isLoadingActive}
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingActive ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={Boolean(exportingType)}
              className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{exportingType === 'xlsx' ? 'Exporting...' : 'Excel (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportCsvOrPdf('csv')}
              disabled={Boolean(exportingType)}
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportCsvOrPdf('pdf')}
              disabled={Boolean(exportingType)}
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/finance/gst')}
              className="h-8 px-2.5 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span className="hidden md:inline">GST &amp; Filing</span>
            </button>
          </div>
        </header>

        {/* Quick Rate Switcher Bar (Works on both Screen 1 & Screen 2 for 1-click navigation) */}
        {classifications.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl px-3 py-2 shadow-2xs flex items-center gap-1.5 overflow-x-auto print:hidden">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 shrink-0 mr-1">
              GST Ledgers:
            </span>
            <button
              type="button"
              onClick={handleBackToDashboard}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition-all border ${
                selectedRateKey === null
                  ? 'bg-[#111A36] text-white border-[#111A36] dark:bg-emerald-600 dark:border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              All Rates Dashboard ({classifications.length})
            </button>
            <button
              type="button"
              onClick={() => handleOpenRate('ALL')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition-all border ${
                selectedRateKey === 'ALL'
                  ? 'bg-[#111A36] text-white border-[#111A36] dark:bg-emerald-600 dark:border-emerald-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              All Vouchers Register ({summary.totalTransactions || 0})
            </button>
            {classifications.map((c) => {
              const active = selectedRateKey === c.rateKey;
              return (
                <button
                  key={c.rateKey}
                  type="button"
                  onClick={() => handleOpenRate(c.rateKey)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer transition-all border inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#111A36] text-white border-[#111A36] dark:bg-emerald-600 dark:border-emerald-600 shadow-xs'
                      : 'bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{c.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>
                    {c.totalTransactions}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Global Period & Scope Filter Bar */}
        <section className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl p-3 shadow-2xs space-y-2.5 print:hidden">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 text-xs font-black text-[#14213D] dark:text-slate-100 uppercase tracking-wide">
              <Filter className="w-3.5 h-3.5 text-indigo-500" />
              <span>Financial Year, Month &amp; Accounting Scope Filters</span>
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-[11px] font-bold text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Filters</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            {/* Financial Year */}
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Financial Year (Apr–Mar)</span>
              <SearchableSelect
                value={filters.financialYear}
                onChange={(e) => updateFilter({
                  financialYear: e.target.value,
                  quickFilter: 'ALL_TIME',
                  from: '',
                  to: '',
                })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              >
                <option value="ALL">All Financial Years</option>
                {availableFinYears.map((fy) => (
                  <option key={fy} value={fy}>FY {fy}</option>
                ))}
              </SearchableSelect>
            </label>

            {/* Month (April - March order) */}
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Month</span>
              <SearchableSelect
                value={filters.month}
                onChange={(e) => updateFilter({
                  month: e.target.value,
                  quickFilter: 'ALL_TIME',
                  from: '',
                  to: '',
                })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              >
                {INDIAN_FY_MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </SearchableSelect>
            </label>

            {/* Quick Range */}
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Quick Period</span>
              <SearchableSelect
                value={filters.quickFilter}
                onChange={(e) => updateFilter({
                  quickFilter: e.target.value,
                  financialYear: 'ALL',
                  month: 'ALL',
                  from: e.target.value === 'CUSTOM' ? filters.from : '',
                  to: e.target.value === 'CUSTOM' ? filters.to : '',
                })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              >
                {QUICK_FILTER_OPTIONS.map((q) => (
                  <option key={q.value} value={q.value}>{q.label}</option>
                ))}
              </SearchableSelect>
            </label>

            {/* From Date */}
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">From Date</span>
              <input
                type="date"
                value={filters.from}
                onChange={(e) => updateFilter({
                  from: e.target.value,
                  quickFilter: 'CUSTOM',
                  financialYear: 'ALL',
                  month: 'ALL',
                })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </label>

            {/* To Date */}
            <label className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">To Date</span>
              <input
                type="date"
                value={filters.to}
                onChange={(e) => updateFilter({
                  to: e.target.value,
                  quickFilter: 'CUSTOM',
                  financialYear: 'ALL',
                  month: 'ALL',
                })}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            </label>

            {/* Sales Scope (Invoices & POS Only) */}
            <div className="block">
              <span className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Sales Inclusion Scope</span>
              <div className="w-full h-9 px-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center justify-between gap-1.5">
                <span className="truncate">Tax Invoices &amp; POS Only</span>
                <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-white/80 dark:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-700 shrink-0">GST</span>
              </div>
            </div>
          </div>
        </section>

        {/* Error Alert */}
        {(summaryError || txnError) && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{txnError || summaryError}</span>
          </div>
        )}

        {/* ====================================================================
            SCREEN 1: GST RATE-WISE LEDGER DASHBOARD
           ==================================================================== */}
        {selectedRateKey === null && (
          <div className="space-y-3">
            {/* 6 Summary Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
              <SummaryKpiCard
                title="Total Purchase Amount"
                value={formatINR(summary.totalPurchaseAmount)}
                subtitle={`${summary.purchaseTransactions || 0} purchase vouchers (Dr)`}
                tone="indigo"
                icon={TrendingDown}
              />
              <SummaryKpiCard
                title="Total Sales Amount"
                value={formatINR(summary.totalSalesAmount)}
                subtitle={`${summary.salesTransactions || 0} sales vouchers (Cr)`}
                tone="emerald"
                icon={TrendingUp}
              />
              <SummaryKpiCard
                title="Total Purchase GST"
                value={formatINR(summary.totalPurchaseGst)}
                subtitle="Input Tax Credit (ITC)"
                tone="cyan"
                icon={ShieldCheck}
              />
              <SummaryKpiCard
                title="Total Sales GST"
                value={formatINR(summary.totalSalesGst)}
                subtitle="Output GST Liability"
                tone="amber"
                icon={IndianRupee}
              />
              <SummaryKpiCard
                title="Total Taxable Amount"
                value={formatINR(summary.totalTaxableAmount)}
                subtitle={`Pur: ${formatINR(summary.totalPurchaseTaxable, false)}`}
                tone="slate"
                icon={Layers}
              />
              <SummaryKpiCard
                title="Total Transactions"
                value={String(summary.totalTransactions || 0)}
                subtitle={`${summary.multiRateVouchersCount || 0} multi-rate invoices`}
                tone="purple"
                icon={BookOpenCheck}
              />
            </div>

            {/* Net GST Position & Reconciliation Strip */}
            <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl px-3.5 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Net GST Liability vs ITC</span>
                  {Number(summary.netGstPayable || 0) > 0 ? (
                    <span className="font-black text-rose-600 dark:text-rose-400">
                      Net Payable: {formatINR(summary.netGstPayable)}
                    </span>
                  ) : (
                    <span className="font-black text-emerald-600 dark:text-emerald-400">
                      Net Excess ITC Credit: {formatINR(summary.itcCreditBalance)}
                    </span>
                  )}
                </div>
                <div className="h-6 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Sales Source Policy</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Tax Invoices &amp; POS Only: <strong>{formatINR(summary.invoicesOnlySalesAmount)}</strong>
                    {' · '}
                    <span className="text-slate-500 dark:text-slate-400">Quotations &amp; Sales Orders excluded</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleOpenRate('ALL')}
                className="h-8 px-3 rounded-lg bg-[#111A36] hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Open Full Voucher Register</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Classification Table + Duty Ledger Breakdown Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
              {/* Primary Table: GST Rate Classification */}
              <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden">
                <div className="px-4 py-2.5 bg-[#F8FAFC] dark:bg-slate-900/90 border-b border-[#CBD5E1] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-[#14213D] dark:text-white">
                      GST Rate Classification Register
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Click any GST rate row to drill into Intrastate (CGST+SGST) &amp; Interstate (IGST) vouchers without double-counting
                    </p>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    {classifications.length} Active Categories
                  </span>
                </div>

                {loadingSummary ? (
                  <div className="p-10 text-center text-xs font-bold text-slate-400">Loading GST Classifications...</div>
                ) : classifications.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No purchase or sales vouchers matched the selected Financial Year / Date range.
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#EEF2F8] dark:bg-slate-800/90 text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                          <tr>
                            <th className="px-3 py-2.5">GST Rate</th>
                            <th className="px-3 py-2.5">GST Classification</th>
                            <th className="px-2.5 py-2.5 text-right">Purchase Count</th>
                            <th className="px-2.5 py-2.5 text-right">Sales Count</th>
                            <th className="px-3 py-2.5 text-right">Purchase Taxable</th>
                            <th className="px-3 py-2.5 text-right">Sales Taxable</th>
                            <th className="px-3 py-2.5 text-right">Purchase GST</th>
                            <th className="px-3 py-2.5 text-right">Sales GST</th>
                            <th className="px-3 py-2.5 text-right">Total Txns</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {classifications.map((row) => {
                            const tone = getRateBadgeTone(row.rateKey);
                            return (
                              <tr
                                key={row.rateKey}
                                onClick={() => handleOpenRate(row.rateKey)}
                                tabIndex={0}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleOpenRate(row.rateKey); }}
                                className={`cursor-pointer transition-colors ${tone.rowHighlight}`}
                              >
                                <td className="px-3 py-2.5 whitespace-nowrap">
                                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-black ${tone.pill}`}>
                                    {row.label}
                                  </span>
                                  {row.rate > 0 && (
                                    <div className="text-[10px] text-slate-400 mt-0.5 font-medium">
                                      CGST {row.cgstRate}% · SGST {row.sgstRate}% · IGST {row.igstRate}%
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="font-bold text-slate-800 dark:text-slate-200">{row.classification}</div>
                                  <div className="text-[10px] text-slate-400">
                                    Intra: {row.intrastateCount} · Inter: {row.interstateCount}
                                  </div>
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-bold tabular-nums">{row.purchaseCount}</td>
                                <td className="px-2.5 py-2.5 text-right font-bold tabular-nums">{row.salesCount}</td>
                                <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{formatINR(row.purchaseTaxableAmount)}</td>
                                <td className="px-3 py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(row.salesTaxableAmount)}</td>
                                <td className="px-3 py-2.5 text-right font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{formatINR(row.purchaseGstAmount)}</td>
                                <td className="px-3 py-2.5 text-right font-bold text-amber-700 dark:text-amber-300 tabular-nums">{formatINR(row.salesGstAmount)}</td>
                                <td className="px-3 py-2.5 text-right">
                                  <span className="inline-flex items-center gap-1 font-black text-[#14213D] dark:text-white tabular-nums">
                                    {row.totalTransactions}
                                    <ChevronRight className="w-3.5 h-3.5 opacity-50" />
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot className="bg-[#F8FAFC] dark:bg-slate-800/90 border-t-2 border-slate-300 dark:border-slate-700 font-black">
                          <tr>
                            <td className="px-3 py-2.5" colSpan={2}>Consolidated Total</td>
                            <td className="px-2.5 py-2.5 text-right tabular-nums">{summary.purchaseTransactions || 0}</td>
                            <td className="px-2.5 py-2.5 text-right tabular-nums">{summary.salesTransactions || 0}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(summary.totalPurchaseTaxable)}</td>
                            <td className="px-3 py-2.5 text-right text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(summary.totalSalesTaxable)}</td>
                            <td className="px-3 py-2.5 text-right text-indigo-700 dark:text-indigo-300 tabular-nums">{formatINR(summary.totalPurchaseGst)}</td>
                            <td className="px-3 py-2.5 text-right text-amber-700 dark:text-amber-300 tabular-nums">{formatINR(summary.totalSalesGst)}</td>
                            <td className="px-3 py-2.5 text-right tabular-nums">{summary.totalTransactions || 0}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Mobile Responsive Cards */}
                    <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                      {classifications.map((row) => {
                        const tone = getRateBadgeTone(row.rateKey);
                        return (
                          <button
                            key={row.rateKey}
                            type="button"
                            onClick={() => handleOpenRate(row.rateKey)}
                            className="w-full text-left p-3 space-y-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={`px-2.5 py-0.5 rounded-full border text-xs font-black ${tone.pill}`}>{row.label}</span>
                              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{row.totalTransactions} txns →</span>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <div className="text-[10px] text-slate-400">Purchase ({row.purchaseCount})</div>
                                <div className="font-bold tabular-nums">{formatINR(row.purchaseTaxableAmount)}</div>
                                <div className="text-[10px] text-indigo-600 dark:text-indigo-400">GST: {formatINR(row.purchaseGstAmount)}</div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] text-slate-400">Sales ({row.salesCount})</div>
                                <div className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(row.salesTaxableAmount)}</div>
                                <div className="text-[10px] text-amber-600 dark:text-amber-400">GST: {formatINR(row.salesGstAmount)}</div>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Right Panel: Duty & Tax Component Ledgers (CGST / SGST / IGST Breakdown) */}
              <div className="xl:col-span-4 space-y-3">
                <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#F8FAFC] dark:bg-slate-900/90 border-b border-[#CBD5E1] dark:border-slate-800">
                    <h2 className="text-sm font-black text-[#14213D] dark:text-white">
                      Duties &amp; Taxes Breakdown
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Consolidated Input ITC vs Output Tax across CGST, SGST &amp; IGST
                    </p>
                  </div>
                  <div className="p-3 space-y-2.5">
                    {taxLedgers.map((tl) => (
                      <div key={tl.component} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-[#14213D] dark:text-white">{tl.label}</span>
                          <span className={`text-xs font-black tabular-nums ${tl.netPayable > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            {tl.netPayable > 0 ? `Payable: ${formatINR(tl.netPayable)}` : `ITC Credit: ${formatINR(Math.abs(tl.netPayable))}`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-slate-200 dark:border-slate-700">
                          <div>
                            <span className="text-slate-400 block">Input Credit (Purchase)</span>
                            <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{formatINR(tl.inputItc)}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-slate-400 block">Output Liability (Sales)</span>
                            <span className="font-bold text-amber-700 dark:text-amber-300 tabular-nums">{formatINR(tl.outputTax)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Slab Tax Volume Share Visualizer */}
                <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl p-3.5 shadow-2xs space-y-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Taxable Volume Share by Rate
                  </h3>
                  <div className="space-y-2">
                    {classifications.slice(0, 7).map((c) => {
                      const pct = summary.totalTaxableAmount > 0
                        ? Math.min(100, Math.round((c.totalTaxableAmount / summary.totalTaxableAmount) * 100))
                        : 0;
                      const tone = getRateBadgeTone(c.rateKey);
                      return (
                        <div key={`bar-${c.rateKey}`} className="space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className={`font-bold ${tone.accent}`}>{c.label}</span>
                            <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
                              {formatINR(c.totalTaxableAmount, false)} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#111A36] dark:bg-emerald-500 transition-all"
                              style={{ width: `${Math.max(pct, c.totalTaxableAmount > 0 ? 3 : 0)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            SCREEN 2: SELECTED GST RATE TRANSACTION REPORT
           ==================================================================== */}
        {selectedRateKey !== null && (
          <div className="space-y-3">
            {/* Rate Breakdown Header Banner */}
            <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl p-3.5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold uppercase text-slate-400">Selected Rate Ledger:</span>
                  <span className={`px-3 py-0.5 rounded-full border text-sm font-black ${getRateBadgeTone(selectedRateInfo?.rateKey || selectedRateKey).pill}`}>
                    {selectedRateInfo?.label || (selectedRateKey === 'ALL' ? 'All Consolidated GST Rates' : selectedRateKey)}
                  </span>
                  {selectedRateInfo?.classification && (
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      ({selectedRateInfo.classification})
                    </span>
                  )}
                </div>
                {selectedRateInfo && selectedRateInfo.rate > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-bold text-indigo-700 dark:text-indigo-300">
                      CGST: {selectedRateInfo.cgstRate}%
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-bold text-indigo-700 dark:text-indigo-300">
                      SGST: {selectedRateInfo.sgstRate}%
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 font-bold text-amber-700 dark:text-amber-300">
                      IGST: {selectedRateInfo.igstRate}%
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      Intra-State (CGST+SGST) &amp; Inter-State (IGST) unified under {selectedRateInfo.label}
                    </span>
                  </div>
                )}
              </div>

              {/* Rate-Specific Component Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {TAX_COMPONENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateFilter({ taxComponent: opt.value })}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                      filters.taxComponent === opt.value
                        ? 'bg-[#111A36] text-white border-[#111A36] dark:bg-emerald-600 dark:border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.value === 'ALL' ? 'All Supply Types' : opt.value === 'INTRA' ? 'CGST + SGST Only' : 'IGST Only'}
                  </button>
                ))}
              </div>
            </div>

            {/* Selected Rate Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
              <MiniStatCard label="Transactions" value={String(txnSummary.totalTransactions || 0)} />
              <MiniStatCard label="Taxable Value" value={formatINR(txnSummary.taxableAmount)} />
              <MiniStatCard label="CGST Amount" value={formatINR(txnSummary.cgstAmount)} tone="text-indigo-700 dark:text-indigo-300" />
              <MiniStatCard label="SGST Amount" value={formatINR(txnSummary.sgstAmount)} tone="text-indigo-700 dark:text-indigo-300" />
              <MiniStatCard label="IGST Amount" value={formatINR(txnSummary.igstAmount)} tone="text-amber-700 dark:text-amber-300" />
              <MiniStatCard label="Total GST" value={formatINR(txnSummary.totalGstAmount)} tone="text-emerald-700 dark:text-emerald-400" />
              <MiniStatCard label="Total Debit (Pur)" value={formatINR(txnSummary.debitAmount)} tone="text-rose-700 dark:text-rose-400" />
              <MiniStatCard label="Total Credit (Sal)" value={formatINR(txnSummary.creditAmount)} tone="text-emerald-700 dark:text-emerald-400" />
            </div>

            {/* Transaction Register Card */}
            <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden">
              {/* Tabs + Search + Voucher Type Bar */}
              <div className="p-3 bg-[#F8FAFC] dark:bg-slate-900/90 border-b border-[#CBD5E1] dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                {/* Category Tabs */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { key: 'ALL', label: 'All Transactions', count: tabCounts.ALL },
                    { key: 'PURCHASE', label: 'Purchases', count: tabCounts.PURCHASE },
                    { key: 'SALES', label: 'Sales', count: tabCounts.SALES },
                    { key: 'RETURN', label: 'Returns (DN / CN)', count: tabCounts.RETURN },
                  ].map((tab) => {
                    const active = filters.type === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => updateFilter({ type: tab.key })}
                        className={`h-8 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all border ${
                          active
                            ? 'bg-[#111A36] text-white border-[#111A36] dark:bg-emerald-600 dark:border-emerald-600 shadow-2xs'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Search + Voucher Type Filter */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="relative min-w-[230px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Search voucher, invoice, party, GSTIN, HSN..."
                      className="w-full h-8 pl-8 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                  </div>
                  <SearchableSelect
                    value={filters.voucherType}
                    onChange={(e) => updateFilter({ voucherType: e.target.value })}
                    aria-label="Filter by Voucher Type"
                    className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
                  >
                    <option value="ALL">All Voucher Types</option>
                    {voucherTypes.map((vt) => (
                      <option key={vt} value={vt}>{vt}</option>
                    ))}
                  </SearchableSelect>
                </div>
              </div>

              {/* Loading / Empty / Table */}
              {loadingTxns ? (
                <div className="p-12 text-center text-xs font-bold text-slate-400">
                  Loading matching GST ledger vouchers...
                </div>
              ) : txnRows.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <p className="text-sm font-bold text-slate-600 dark:text-slate-300">No Matching Transactions Found</p>
                  <p className="text-xs text-slate-400">
                    Try switching the Sales Scope toggle, clearing search, or widening Financial Year / Month filters.
                  </p>
                </div>
              ) : (
                <>
                  {/* Desktop Full Tally Register Table */}
                  <div className="hidden md:block overflow-x-auto max-h-[65vh]">
                    <table className="w-full text-[11px] text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700 shadow-2xs">
                        <tr>
                          <th className="px-2.5 py-2.5 whitespace-nowrap cursor-pointer" onClick={() => handleSort('date')}>
                            Date {renderSortIcon('date')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap cursor-pointer" onClick={() => handleSort('voucherNo')}>
                            Voucher No {renderSortIcon('voucherNo')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap">Invoice No</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap cursor-pointer" onClick={() => handleSort('partyName')}>
                            Party Name {renderSortIcon('partyName')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap">Party GSTIN</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap">Voucher Type</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap">GST Rate &amp; Class</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap">HSN/SAC</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right cursor-pointer" onClick={() => handleSort('taxableAmount')}>
                            Taxable {renderSortIcon('taxableAmount')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right">CGST</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right">SGST</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right">IGST</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right cursor-pointer" onClick={() => handleSort('gstAmount')}>
                            Total GST {renderSortIcon('gstAmount')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right cursor-pointer" onClick={() => handleSort('invoiceAmount')}>
                            Invoice Total {renderSortIcon('invoiceAmount')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right cursor-pointer" onClick={() => handleSort('debit')}>
                            Debit (₹) {renderSortIcon('debit')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-right cursor-pointer" onClick={() => handleSort('credit')}>
                            Credit (₹) {renderSortIcon('credit')}
                          </th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap">Status</th>
                          <th className="px-2.5 py-2.5 whitespace-nowrap text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {txnRows.map((row) => {
                          const tone = getRateBadgeTone(row.rateKey);
                          return (
                            <tr key={row.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/45 transition-colors">
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                <div className="font-bold text-slate-800 dark:text-slate-100">{formatTallyDate(row.date)}</div>
                                <div className="text-[10px] text-slate-400">FY {row.finYear}</div>
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openVoucherModal(row)}
                                  className="font-black text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer text-left"
                                >
                                  {row.voucherNo}
                                </button>
                                {row.isMultiRate && (
                                  <div
                                    title={`Multi-rate invoice: ${(row.allRateLabels || []).join(', ')}`}
                                    className="inline-flex items-center gap-0.5 ml-1 px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[9px] font-bold"
                                  >
                                    Multi-Rate
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300 max-w-[140px] truncate" title={row.invoiceNo}>
                                {row.invoiceNo || '-'}
                              </td>
                              <td className="px-2.5 py-2 max-w-[190px]">
                                <div className="font-bold text-slate-800 dark:text-slate-100 truncate" title={row.partyName}>{row.partyName}</div>
                                {row.itemNames?.length > 0 && (
                                  <div className="text-[10px] text-slate-400 truncate" title={row.itemNames.join(', ')}>
                                    {row.itemNames[0]}{row.itemNames.length > 1 ? ` +${row.itemNames.length - 1}` : ''}
                                  </div>
                                )}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap font-mono text-[10px] text-slate-600 dark:text-slate-300">
                                {row.partyGstin || '-'}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  row.categoryGroup === 'PURCHASE'
                                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                }`}>
                                  {row.voucherType}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${tone.pill}`}>
                                  {row.gstRateLabel}
                                </span>
                                <div className="text-[9px] text-slate-400 mt-0.5">{row.classification}</div>
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap font-mono text-[10px] max-w-[90px] truncate" title={row.hsnSac}>
                                {row.hsnSac || '-'}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right font-bold tabular-nums">{formatINR(row.taxableAmount)}</td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right tabular-nums">
                                <div>{row.cgstAmount !== 0 ? formatINR(row.cgstAmount) : '—'}</div>
                                {row.cgstPercent > 0 && <div className="text-[9px] text-slate-400">{row.cgstPercent}%</div>}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right tabular-nums">
                                <div>{row.sgstAmount !== 0 ? formatINR(row.sgstAmount) : '—'}</div>
                                {row.sgstPercent > 0 && <div className="text-[9px] text-slate-400">{row.sgstPercent}%</div>}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right tabular-nums">
                                <div>{row.igstAmount !== 0 ? formatINR(row.igstAmount) : '—'}</div>
                                {row.igstPercent > 0 && <div className="text-[9px] text-slate-400">{row.igstPercent}%</div>}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                {formatINR(row.totalGst)}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right font-black tabular-nums">
                                {formatINR(row.totalInvoiceAmount)}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right font-bold text-rose-700 dark:text-rose-400 tabular-nums">
                                {row.debitAmount > 0 ? formatINR(row.debitAmount) : '—'}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                {row.creditAmount > 0 ? formatINR(row.creditAmount) : '—'}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                {renderPaymentStatusChip(row.paymentStatus)}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap text-center">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openVoucherModal(row)}
                                    title="View Tally Voucher Details"
                                    className="p-1.5 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  {row.drilldownPath && (
                                    <button
                                      type="button"
                                      onClick={() => navigate(row.drilldownPath)}
                                      title="Open Original Module Document"
                                      className="p-1.5 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-[#EEF2F8] dark:bg-slate-800 border-t-2 border-slate-300 dark:border-slate-700 font-black">
                        <tr>
                          <td className="px-2.5 py-2.5" colSpan={8}>
                            Matching Scope Totals ({txnSummary.totalTransactions || 0} vouchers · Net Diff: {formatINR(txnSummary.netDifference)})
                          </td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{formatINR(txnSummary.taxableAmount)}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{formatINR(txnSummary.cgstAmount)}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{formatINR(txnSummary.sgstAmount)}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">{formatINR(txnSummary.igstAmount)}</td>
                          <td className="px-2.5 py-2.5 text-right text-indigo-700 dark:text-indigo-300 tabular-nums">{formatINR(txnSummary.totalGstAmount)}</td>
                          <td className="px-2.5 py-2.5 text-right tabular-nums">—</td>
                          <td className="px-2.5 py-2.5 text-right text-rose-700 dark:text-rose-400 tabular-nums">{formatINR(txnSummary.debitAmount)}</td>
                          <td className="px-2.5 py-2.5 text-right text-emerald-700 dark:text-emerald-400 tabular-nums">{formatINR(txnSummary.creditAmount)}</td>
                          <td className="px-2.5 py-2.5" colSpan={2} />
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Mobile Card Stack */}
                  <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                    {txnRows.map((row) => {
                      const tone = getRateBadgeTone(row.rateKey);
                      return (
                        <div key={`m-${row.id}`} className="p-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <button
                                type="button"
                                onClick={() => openVoucherModal(row)}
                                className="text-sm font-black text-indigo-700 dark:text-indigo-400 underline text-left cursor-pointer"
                              >
                                {row.voucherNo}
                              </button>
                              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">{row.partyName}</div>
                              <div className="text-[10px] text-slate-400">
                                {formatTallyDate(row.date)} · {row.voucherType} · GSTIN: {row.partyGstin || '-'}
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${tone.pill}`}>
                              {row.gstRateLabel}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/50 p-2 rounded-lg">
                            <div>
                              <span className="text-[10px] text-slate-400 block">Taxable</span>
                              <span className="font-bold tabular-nums">{formatINR(row.taxableAmount)}</span>
                            </div>
                            <div>
                              <span className="text-[10px] text-slate-400 block">Total GST</span>
                              <span className="font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{formatINR(row.totalGst)}</span>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] text-slate-400 block">{row.debitAmount > 0 ? 'Debit' : 'Credit'}</span>
                              <span className={`font-black tabular-nums ${row.debitAmount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                                {row.debitAmount > 0 ? formatINR(row.debitAmount) : formatINR(row.creditAmount)}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            {renderPaymentStatusChip(row.paymentStatus)}
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openVoucherModal(row)}
                                className="h-7 px-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold cursor-pointer"
                              >
                                Voucher Proof
                              </button>
                              {row.drilldownPath && (
                                <button
                                  type="button"
                                  onClick={() => navigate(row.drilldownPath)}
                                  className="h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                                >
                                  Source
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Pagination */}
                  <BankStatementPagination
                    page={txnMeta.page}
                    totalPages={txnMeta.totalPages}
                    totalItems={txnMeta.total}
                    pageSize={txnMeta.limit}
                    onPageChange={(nextPage) => updateFilter({ page: nextPage })}
                    onPageSizeChange={(nextLimit) => updateFilter({ limit: nextLimit, page: 1 })}
                    itemLabel="GST vouchers"
                  />
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Voucher Drilldown Modal */}
      <GstVoucherDrilldownModal
        isOpen={modalOpen}
        loading={modalLoading}
        error={modalError}
        detail={modalDetail}
        onClose={() => setModalOpen(false)}
        onOpenOriginal={(path) => {
          setModalOpen(false);
          navigate(path);
        }}
      />
    </div>
  );
}

function SummaryKpiCard({ title, value, subtitle, tone = 'slate', icon }) {
  const Icon = icon;
  const toneBorder = {
    indigo: 'border-l-indigo-500',
    emerald: 'border-l-emerald-500',
    cyan: 'border-l-cyan-500',
    amber: 'border-l-amber-500',
    slate: 'border-l-slate-500',
    purple: 'border-l-purple-500',
  }[tone] || 'border-l-slate-500';

  return (
    <div className={`bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 border-l-4 ${toneBorder} rounded-xl p-3 shadow-2xs space-y-1`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">{title}</span>
        {Icon && <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
      </div>
      <div className="text-base sm:text-lg font-black text-[#14213D] dark:text-white tabular-nums truncate">{value}</div>
      {subtitle && <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{subtitle}</div>}
    </div>
  );
}

function MiniStatCard({ label, value, tone = 'text-[#14213D] dark:text-white' }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-800 rounded-xl px-3 py-2 shadow-2xs">
      <div className="text-[10px] font-bold uppercase text-slate-400 truncate">{label}</div>
      <div className={`text-sm font-black tabular-nums truncate ${tone}`}>{value}</div>
    </div>
  );
}
