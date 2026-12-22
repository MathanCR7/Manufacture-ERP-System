import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { api } from '@/lib/axios';
import { formatINR, formatDate, renderPaymentStatusChip, renderFulfilmentChip } from '@/utils/financeFormatters';
import { exportToExcel, exportToPDF } from '@/utils/reportExportUtils';
import SearchSelect from '@/components/ui/SearchSelect';
import {
  FileText, Search, RefreshCw, Download, CreditCard, Layers,
  ArrowUpDown, ArrowUp, ArrowDown, AlertTriangle, ShoppingCart,
  HardDrive, DollarSign, Package, ExternalLink, Eye, Printer,
  FileSpreadsheet, X, Landmark, Users, ReceiptIndianRupee
} from 'lucide-react';
import DocumentDetailDrawer from '../components/DocumentDetailDrawer';
import RecordPaymentModal from '../components/RecordPaymentModal';
import BankStatementPagination from '../components/bank-statement/BankStatementPagination';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DATE_PRESETS = [
  { id: 'ALL', label: 'All Dates' },
  { id: 'TODAY', label: 'Today' },
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'LAST_MONTH', label: 'Last Month' },
  { id: 'THIS_FY', label: 'This FY' },
  { id: 'CUSTOM', label: 'Custom' }
];

function computePresetDates(presetId) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const pad = (n) => String(n).padStart(2, '0');
  const toIso = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  if (presetId === 'TODAY') {
    const t = toIso(now);
    return { from: t, to: t };
  }
  if (presetId === 'THIS_MONTH') {
    return { from: toIso(new Date(y, m, 1)), to: toIso(new Date(y, m + 1, 0)) };
  }
  if (presetId === 'LAST_MONTH') {
    return { from: toIso(new Date(y, m - 1, 1)), to: toIso(new Date(y, m, 0)) };
  }
  if (presetId === 'THIS_FY') {
    const fyStart = m >= 3 ? y : y - 1;
    return { from: `${fyStart}-04-01`, to: `${fyStart + 1}-03-31` };
  }
  return { from: '', to: '' };
}

export default function FinanceDocumentsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const normalizeTabParam = (val) => {
    const u = String(val || 'ALL').toUpperCase();
    return u === 'SALES_ORDER' ? 'SALES_INVOICE' : u;
  };
  const [activeTab, setActiveTab] = useState(normalizeTabParam(searchParams.get('type')));
  const [directionFilter, setDirectionFilter] = useState(searchParams.get('direction') || 'ALL');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'ALL');
  const [fulfilmentFilter, setFulfilmentFilter] = useState(searchParams.get('fulfilment') || 'ALL');
  const [partyFilter, setPartyFilter] = useState(searchParams.get('party_id') || '');
  const [parties, setParties] = useState([]);

  const [datePreset, setDatePreset] = useState(
    searchParams.get('from') || searchParams.get('to') ? 'CUSTOM' : 'ALL'
  );
  const [dateFrom, setDateFrom] = useState(searchParams.get('from') || '');
  const [dateTo, setDateTo] = useState(searchParams.get('to') || '');

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [activeSearch, setActiveSearch] = useState(searchParams.get('search') || '');
  const [page, setPage] = useState(() => {
    const p = parseInt(searchParams.get('page') || '1', 10);
    return p > 0 ? p : 1;
  });
  const [limit, setLimit] = useState(() => {
    const l = parseInt(searchParams.get('limit') || '25', 10);
    return l > 0 ? l : 25;
  });
  const [sortBy, setSortBy] = useState(searchParams.get('sortBy') || 'doc_date');
  const [sortDir, setSortDir] = useState(searchParams.get('sortDir') || 'DESC');

  const [documents, setDocuments] = useState([]);
  const [summary, setSummary] = useState(null);
  const [typeCounts, setTypeCounts] = useState({});
  const [meta, setMeta] = useState({ total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(false);

  // Modals & Drawers
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentModalDoc, setPaymentModalDoc] = useState(null);

  // Sync incoming external URL param updates cleanly without cascading render errors
  useEffect(() => {
    const t = setTimeout(() => {
      const urlStatus = searchParams.get('status') || 'ALL';
      const rawUrlType = searchParams.get('type') || 'ALL';
      const urlType = rawUrlType.toUpperCase() === 'SALES_ORDER' ? 'SALES_INVOICE' : rawUrlType;
      const urlDir = searchParams.get('direction') || 'ALL';
      const urlFulfil = searchParams.get('fulfilment') || 'ALL';
      const urlParty = searchParams.get('party_id') || '';
      const urlSearch = searchParams.get('search') || '';
      const urlFrom = searchParams.get('from') || '';
      const urlTo = searchParams.get('to') || '';
      const urlPage = parseInt(searchParams.get('page') || '1', 10);
      const urlLimit = parseInt(searchParams.get('limit') || '25', 10);
      setStatusFilter(urlStatus);
      setActiveTab(urlType);
      setDirectionFilter(urlDir);
      setFulfilmentFilter(urlFulfil);
      setPartyFilter(urlParty);
      setActiveSearch(urlSearch);
      setSearchInput(urlSearch);
      setDateFrom(urlFrom);
      setDateTo(urlTo);
      if (urlPage > 0) setPage(urlPage);
      if (urlLimit > 0) setLimit(urlLimit);
    }, 0);
    return () => clearTimeout(t);
  }, [searchParams]);

  // Debounce live typing search cleanly
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== activeSearch) {
        setActiveSearch(searchInput);
        setPage(1);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, activeSearch]);

  const updateQueryParams = useCallback(
    (updates) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(updates).forEach(([key, val]) => {
            if (val === undefined || val === null || val === '' || val === 'ALL') {
              next.delete(key);
            } else {
              next.set(key, String(val));
            }
          });
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  useEffect(() => {
    api
      .get('/finance/parties')
      .then((res) => {
        if (res.data?.success) setParties(res.data.data || []);
      })
      .catch(console.error);
  }, []);

  const fetchDocuments = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        type: activeTab,
        status: statusFilter,
        fulfilment: fulfilmentFilter,
        direction: directionFilter !== 'ALL' ? directionFilter : '',
        party_id: partyFilter,
        from: dateFrom,
        to: dateTo,
        search: activeSearch.trim(),
        page: String(page),
        limit: String(limit),
        sortBy,
        sortDir
      });
      const res = await api.get(`/finance/documents?${params.toString()}`);
      if (res.data?.success) {
        setDocuments(res.data.data || []);
        setSummary(res.data.summary);
        setTypeCounts(res.data.typeCounts || {});
        setMeta(res.data.meta || { total: 0, page: 1, totalPages: 1 });
      }
    } catch (err) {
      console.error('Error fetching finance documents:', err);
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    directionFilter,
    statusFilter,
    fulfilmentFilter,
    partyFilter,
    dateFrom,
    dateTo,
    activeSearch,
    page,
    limit,
    sortBy,
    sortDir
  ]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchDocuments();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchDocuments]);

  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    setPage(1);
    updateQueryParams({ type: newTab, page: 1 });
  };

  const handleStatusChange = (newStatus) => {
    setStatusFilter(newStatus);
    setPage(1);
    updateQueryParams({ status: newStatus, page: 1 });
  };

  const handleFulfilmentChange = (newVal) => {
    setFulfilmentFilter(newVal);
    setPage(1);
    updateQueryParams({ fulfilment: newVal, page: 1 });
  };

  const handleDirectionChange = (newDir) => {
    setDirectionFilter(newDir);
    setPage(1);
    updateQueryParams({ direction: newDir, page: 1 });
  };

  const handlePartyChange = (newParty) => {
    setPartyFilter(newParty || '');
    setPage(1);
    updateQueryParams({ party_id: newParty || '', page: 1 });
  };

  const handleDatePresetClick = (presetId) => {
    setDatePreset(presetId);
    if (presetId !== 'CUSTOM') {
      const { from, to } = computePresetDates(presetId);
      setDateFrom(from);
      setDateTo(to);
      setPage(1);
      updateQueryParams({ from, to, page: 1 });
    }
  };

  const handleClearFilters = () => {
    setActiveTab('ALL');
    setDirectionFilter('ALL');
    setStatusFilter('ALL');
    setFulfilmentFilter('ALL');
    setPartyFilter('');
    setDatePreset('ALL');
    setDateFrom('');
    setDateTo('');
    setSearchInput('');
    setActiveSearch('');
    setSortBy('doc_date');
    setSortDir('DESC');
    setPage(1);
    updateQueryParams({
      type: 'ALL',
      direction: 'ALL',
      status: 'ALL',
      fulfilment: 'ALL',
      party_id: '',
      from: '',
      to: '',
      search: '',
      sortBy: 'doc_date',
      sortDir: 'DESC',
      page: 1
    });
  };

  const handleSortToggle = (col) => {
    const newDir = sortBy === col && sortDir === 'DESC' ? 'ASC' : 'DESC';
    setSortBy(col);
    setSortDir(newDir);
    setPage(1);
    updateQueryParams({ sortBy: col, sortDir: newDir, page: 1 });
  };

  const renderSortIndicator = (col) => {
    if (sortBy !== col) return <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-70" />;
    return sortDir === 'ASC'
      ? <ArrowUp className="w-3 h-3 text-[#3646C9] dark:text-indigo-400 font-bold" />
      : <ArrowDown className="w-3 h-3 text-[#3646C9] dark:text-indigo-400 font-bold" />;
  };

  const getOriginalDocumentUrl = (doc) => {
    if (!doc) return '#';
    const docId = doc.doc_id;
    switch (doc.doc_type) {
      case 'PURCHASE_ORDER':
        return `/purchase-orders/${docId}`;
      case 'ASSET_PO':
        return `/asset-management/orders?id=${docId}`;
      case 'ASSET_AP_INVOICE':
        return `/asset-management/invoice?id=${docId}`;
      case 'EXPENSE':
        return `/finance/expenses?id=${docId}&search=${encodeURIComponent(doc.doc_no || '')}`;
      case 'SALES_ORDER':
      case 'SALES_INVOICE':
        return `/sales/list?id=${docId}&search=${encodeURIComponent(doc.doc_no || '')}`;
      default:
        return '#';
    }
  };

  const handleViewRedirect = (doc, e) => {
    if (e) e.stopPropagation();
    if (!doc) return;
    navigate(getOriginalDocumentUrl(doc), {
      state: { fromFinance: true, docId: doc.doc_id, docNo: doc.doc_no }
    });
  };

  const handlePayRedirect = (doc, e) => {
    if (e) e.stopPropagation();
    if (!doc) return;
    const docId = doc.doc_id;
    const docNo = doc.doc_no;
    const state = {
      openPayment: true,
      fromFinance: true,
      docId,
      docNo,
      balance: doc.balance,
      grandTotal: doc.grand_total,
      partyName: doc.party_name
    };
    switch (doc.doc_type) {
      case 'PURCHASE_ORDER':
        navigate(`/purchase-orders/${docId}?action=payment`, { state });
        break;
      case 'ASSET_PO':
        navigate(`/asset-management/orders?id=${docId}&action=payment`, { state });
        break;
      case 'ASSET_AP_INVOICE':
        navigate(`/asset-management/invoice?id=${docId}&action=payment`, { state });
        break;
      case 'EXPENSE':
        navigate(`/finance/expenses?id=${docId}&action=payment&search=${encodeURIComponent(docNo || '')}`, { state });
        break;
      case 'SALES_ORDER':
      case 'SALES_INVOICE':
        setPaymentModalDoc(doc);
        setIsPaymentModalOpen(true);
        break;
      default:
        setPaymentModalDoc(doc);
        setIsPaymentModalOpen(true);
        break;
    }
  };

  const handleExportExcel = () => {
    if (!documents.length) return;
    const rows = documents.map((d) => ({
      'Doc No': d.doc_no || '',
      'Document Type': d.doc_type || '',
      Date: formatDate(d.doc_date),
      'Due Date': d.due_date ? formatDate(d.due_date) : 'N/A',
      'Party / Counterparty': d.party_name || '',
      Direction: d.direction || '',
      'Subtotal (₹)': Number(d.subtotal || 0),
      'Total GST (₹)': Number(d.tax_cgst || 0) + Number(d.tax_sgst || 0) + Number(d.tax_igst || 0),
      'Grand Total (₹)': Number(d.grand_total || 0),
      'Paid Amount (₹)': Number(d.paid_amount || 0),
      'Balance (₹)': Number(d.balance || 0),
      'Payment Status': (d.payment_status || 'UNPAID').replace(/_/g, ' '),
      Fulfilment: d.fulfilment_status || 'PENDING',
      Overdue: d.is_overdue ? `YES (${d.overdue_days || 0}d)` : 'NO'
    }));
    const columns = Object.keys(rows[0]).map((key) => ({ header: key, key }));
    const statusSuffix = statusFilter !== 'ALL' ? `_${statusFilter}` : '';
    exportToExcel(`Finance_Documents_${activeTab}${statusSuffix}`, 'Finance Ledger', columns, rows);
  };

  const handleDownloadPDF = () => {
    if (!documents.length) return;
    const columns = [
      { header: 'Doc No', key: 'doc_no' },
      { header: 'Date', key: 'doc_date', accessor: (d) => formatDate(d.doc_date) },
      { header: 'Due Date', key: 'due_date', accessor: (d) => (d.due_date ? formatDate(d.due_date) : '-') },
      { header: 'Party', key: 'party_name' },
      { header: 'Total', key: 'grand_total', accessor: (d) => formatINR(d.grand_total) },
      { header: 'Paid', key: 'paid_amount', accessor: (d) => formatINR(d.paid_amount) },
      { header: 'Balance', key: 'balance', accessor: (d) => formatINR(d.balance) },
      {
        header: 'Status',
        key: 'payment_status',
        accessor: (d) => `${d.payment_status || 'UNPAID'}${d.is_overdue ? ' (OVERDUE)' : ''}`
      }
    ];
    const summaryCards = summary
      ? [
          { label: 'Total Billed', value: formatINR(summary.totalBilled) },
          { label: 'GST Tax', value: formatINR(summary.totalTax) },
          { label: 'Settled / Paid', value: formatINR(summary.totalPaid) },
          { label: 'Balance', value: formatINR(summary.totalBalance) }
        ]
      : [];
    exportToPDF({
      title: 'Financial Documents & Ledger Report',
      subtitle: `Type: ${activeTab} | Status: ${statusFilter} | Direction: ${directionFilter} | Records: ${documents.length}`,
      columns,
      data: documents,
      summaryCards,
      companyName: 'Manufacturing ERP - Finance'
    });
  };

  const tabs = [
    { id: 'ALL', label: 'All Documents', icon: Layers },
    { id: 'PURCHASE_ORDER', label: 'Raw Material POs', icon: ShoppingCart },
    { id: 'ASSET_PO', label: 'Asset POs', icon: HardDrive },
    { id: 'ASSET_AP_INVOICE', label: 'Asset Invoices', icon: ReceiptIndianRupee },
    { id: 'EXPENSE', label: 'Expenses', icon: DollarSign },
    { id: 'SALES_INVOICE', label: 'Sales Invoices', icon: Package }
  ];

  const partySelectOptions = useMemo(
    () => [
      { value: '', label: 'All Parties / Counterparties', subLabel: 'Show all vendors & customers' },
      ...parties.map((p) => ({
        value: p.id,
        label: p.name,
        subLabel: `${p.type || 'PARTY'}${p.phone ? ` • ${p.phone}` : ''}${p.gstin ? ` • ${p.gstin}` : ''}`
      }))
    ],
    [parties]
  );

  const hasActiveFilters =
    activeTab !== 'ALL' ||
    directionFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    fulfilmentFilter !== 'ALL' ||
    Boolean(partyFilter) ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(activeSearch);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F4F6FA] dark:bg-slate-950 text-[#14213D] dark:text-slate-100 p-2 sm:p-2.5 text-xs transition-colors">
      <div className="w-full space-y-2.5">
        {/* Compact Dark Executive Top Bar */}
        <header className="bg-[#111A36] dark:bg-slate-900 dark:border dark:border-slate-800 text-white rounded-[14px] px-3 py-2.5 sm:px-3.5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 lg:gap-2 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-black tracking-tight truncate">
                  Financial Documents &amp; Multi-Ledger
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-bold text-slate-200 border border-white/15 shrink-0">
                  {meta.total || 0} Docs
                </span>
                {statusFilter === 'OVERDUE' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-500/20 text-rose-200 border border-rose-400/40 inline-flex items-center gap-1 shrink-0">
                    <AlertTriangle className="w-3 h-3" /> Overdue Active
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300/90 truncate hidden sm:block">
                Payables, receivables, GST breakup, settlement progress &amp; direct voucher jump links
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => navigate('/finance/ledger')}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Ledger</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/finance/bank-statement')}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Landmark className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Bank</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/finance/gst')}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <ReceiptIndianRupee className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">GST</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Print</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={documents.length === 0}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-rose-300" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={documents.length === 0}
              className="h-7 sm:h-8 px-2 sm:px-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 border border-white/15 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPaymentModalDoc(null);
                setIsPaymentModalOpen(true);
              }}
              className="h-7 sm:h-8 px-2.5 sm:px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer ml-auto sm:ml-0"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>General Payment</span>
            </button>
          </div>
        </header>

        {/* Compact 6-KPI Summary Strip */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <div className="bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 px-2.5 sm:px-3 py-2 border-t-2 border-t-[#3646C9] min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-400 truncate">Filtered Docs</div>
              <div className="text-sm font-black font-mono tabular-nums text-[#14213D] dark:text-white mt-0.5 flex items-center justify-between gap-1 flex-wrap">
                <span>{summary.totalCount ?? meta.total}</span>
                {summary.overdueCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange('OVERDUE')}
                    className="text-[10px] font-bold text-[#B4232F] dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    {summary.overdueCount} Overdue
                  </button>
                )}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 px-2.5 sm:px-3 py-2 border-t-2 border-t-slate-400 min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-400 truncate">Total Billed</div>
              <div className="text-sm font-black font-mono tabular-nums text-[#14213D] dark:text-white mt-0.5 truncate">
                {formatINR(summary.totalBilled)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 px-2.5 sm:px-3 py-2 border-t-2 border-t-indigo-400 min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-400 truncate">Total GST Tax</div>
              <div className="text-sm font-black font-mono tabular-nums text-[#3646C9] dark:text-indigo-400 mt-0.5 truncate">
                {formatINR(summary.totalTax)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 px-2.5 sm:px-3 py-2 border-t-2 border-t-[#087A55] min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400 truncate">Settled / Paid</div>
              <div className="text-sm font-black font-mono tabular-nums text-[#087A55] dark:text-emerald-400 mt-0.5 truncate">
                {formatINR(summary.totalPaid)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 px-2.5 sm:px-3 py-2 border-t-2 border-t-sky-500 min-w-0">
              <div className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400 truncate">Advance Held</div>
              <div className="text-sm font-black font-mono tabular-nums text-sky-600 dark:text-sky-400 mt-0.5 truncate">
                {formatINR(summary.totalAdvance)}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 px-2.5 sm:px-3 py-2 border-t-2 border-t-[#B4232F] min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400 truncate">Balance Due</div>
              <div className="text-sm font-black font-mono tabular-nums text-[#B4232F] dark:text-rose-400 mt-0.5 truncate">
                {formatINR(summary.totalBalance)}
              </div>
            </div>
          </div>
        )}

        {/* Document Category Tabs + Direction + Refresh */}
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 p-2 space-y-2 shadow-2xs print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E2E8F0] dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1 w-full sm:w-auto">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                const count = typeCounts[tab.id];
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleTabChange(tab.id)}
                    className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#3646C9] text-white shadow-2xs'
                        : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#14213D] dark:text-slate-200 hover:bg-[#EEF2F8] dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                    {count !== undefined && (
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <div className="flex-1 sm:flex-none grid grid-cols-3 sm:flex rounded-lg border border-[#CBD5E1] dark:border-slate-700 p-0.5 bg-[#F4F6FA] dark:bg-slate-800 text-[10.5px] sm:text-[11px] font-bold">
                {[
                  { id: 'ALL', label: 'All Books', activeCls: 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-white shadow-2xs' },
                  { id: 'PAYABLE', label: 'Payables', activeCls: 'bg-rose-600 text-white shadow-2xs' },
                  { id: 'RECEIVABLE', label: 'Receivables', activeCls: 'bg-emerald-600 text-white shadow-2xs' }
                ].map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => handleDirectionChange(d.id)}
                    className={`px-2 sm:px-2.5 py-1 rounded-md transition-colors cursor-pointer text-center ${
                      directionFilter === d.id ? d.activeCls : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={fetchDocuments}
                title="Refresh Ledger Data"
                className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-[#EEF2F8] dark:hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#3646C9]' : ''}`} />
              </button>
            </div>
          </div>

          {/* Search, Party, Status, Fulfilment & Sort Controls Row */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative w-full sm:flex-1 sm:min-w-[190px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search Doc No, Vendor, Customer..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="h-8 w-full pl-8 pr-7 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-[#14213D] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#3646C9]/30"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setActiveSearch('');
                    setPage(1);
                    updateQueryParams({ search: '', page: 1 });
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="w-full sm:w-56 min-w-0">
              <SearchSelect
                options={partySelectOptions}
                value={partyFilter}
                onChange={handlePartyChange}
                placeholder="All Parties"
                searchPlaceholder="Filter vendor / customer..."
                size="sm"
                className="w-full text-xs"
                triggerClassName="h-8 rounded-lg border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium"
              />
            </div>

            <div className="grid grid-cols-2 sm:contents gap-1.5 w-full sm:w-auto">
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => handleStatusChange(e.target.value)}
                aria-label="Filter by Payment Status"
                className="w-full sm:w-auto h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] sm:text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer"
              >
                <option value="ALL">All Statuses</option>
                <option value="OVERDUE">Overdue Only</option>
                <option value="UNPAID">Unpaid</option>
                <option value="PARTIALLY_PAID">Partially Paid</option>
                <option value="PAID">Fully Paid</option>
                <option value="ADVANCE_PAID">Advance Paid</option>
                <option value="OVERPAID">Overpaid</option>
              </SearchableSelect>

              <SearchableSelect
                value={fulfilmentFilter}
                onChange={(e) => handleFulfilmentChange(e.target.value)}
                aria-label="Filter by Fulfilment Status"
                className="w-full sm:w-auto h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] sm:text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer"
              >
                <option value="ALL">All Fulfilment</option>
                <option value="COMPLETE">Complete</option>
                <option value="PARTIAL">Partial</option>
                <option value="PENDING">Pending</option>
              </SearchableSelect>
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <SearchableSelect
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [col, dir] = e.target.value.split(':');
                  setSortBy(col);
                  setSortDir(dir);
                  setPage(1);
                  updateQueryParams({ sortBy: col, sortDir: dir, page: 1 });
                }}
                aria-label="Sort Documents"
                className="flex-1 sm:flex-none h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] sm:text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer min-w-0"
              >
                <option value="doc_date:DESC">Sort: Newest Date</option>
                <option value="doc_date:ASC">Sort: Oldest Date</option>
                <option value="due_date:ASC">Sort: Earliest Due</option>
                <option value="balance:DESC">Sort: Highest Balance</option>
                <option value="grand_total:DESC">Sort: Highest Total</option>
                <option value="paid_amount:DESC">Sort: Highest Paid</option>
                <option value="party_name:ASC">Sort: Party (A-Z)</option>
                <option value="doc_no:ASC">Sort: Doc No</option>
              </SearchableSelect>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="h-8 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-[#EEF2F8] dark:hover:bg-slate-800 text-[11px] font-bold text-[#3646C9] dark:text-indigo-400 cursor-pointer shrink-0"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Date Range Presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E2E8F0] dark:border-slate-800">
            {DATE_PRESETS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => handleDatePresetClick(pr.id)}
                className={`h-7 px-2 sm:px-2.5 rounded-lg text-[10.5px] sm:text-[11px] font-bold border transition-colors cursor-pointer ${
                  datePreset === pr.id
                    ? 'bg-[#3646C9] border-[#3646C9] text-white'
                    : 'bg-[#F8FAFC] dark:bg-slate-800 border-[#E2E8F0] dark:border-slate-700 text-[#14213D] dark:text-slate-200 hover:bg-[#EEF2F8] dark:hover:bg-slate-700'
                }`}
              >
                {pr.label}
              </button>
            ))}

            <div className="grid grid-cols-[1fr_auto_1fr] sm:flex items-center gap-1.5 w-full sm:w-auto sm:ml-1">
              <input
                type="date"
                value={dateFrom}
                aria-label="From Date"
                onChange={(e) => {
                  const val = e.target.value;
                  setDatePreset('CUSTOM');
                  setDateFrom(val);
                  setPage(1);
                  updateQueryParams({ from: val, page: 1 });
                }}
                className="w-full sm:w-auto min-w-0 h-7 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
              />
              <span className="text-slate-400 font-bold text-center">–</span>
              <input
                type="date"
                value={dateTo}
                aria-label="To Date"
                onChange={(e) => {
                  const val = e.target.value;
                  setDatePreset('CUSTOM');
                  setDateTo(val);
                  setPage(1);
                  updateQueryParams({ to: val, page: 1 });
                }}
                className="w-full sm:w-auto min-w-0 h-7 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
              />
            </div>
          </div>
        </div>

        {/* Compact Non-Overflowing Gridded Zebra Table + Mobile/Tablet Card View */}
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
          {/* MOBILE & TABLET CARD VIEW (< lg) */}
          <div className="lg:hidden">
            {loading && documents.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                <RefreshCw className="w-5 h-5 mx-auto animate-spin mb-1.5 text-[#3646C9]" />
                Loading financial documents...
              </div>
            ) : documents.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400">
                <AlertTriangle className="w-6 h-6 mx-auto mb-1.5 text-slate-400" />
                <p className="font-bold text-slate-600 dark:text-slate-300">No financial documents match the active filter</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Try clearing filters or selecting another tab.</p>
              </div>
            ) : (
              <div className="divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[68vh] overflow-y-auto">
                {documents.map((doc, idx) => {
                  const grandTotal = Number(doc.grand_total) || 0;
                  const paidAmount = Number(doc.paid_amount) || 0;
                  const balance = Number(doc.balance) || 0;
                  const progress = Math.min(100, Math.round((paidAmount / Math.max(1, grandTotal)) * 100));
                  const isSettleable = balance > 1;

                  return (
                    <div
                      key={`${doc.doc_type}-${doc.doc_id}`}
                      onClick={() => {
                        setSelectedDoc(doc);
                        setIsDetailOpen(true);
                      }}
                      className={`p-3 space-y-2.5 cursor-pointer transition-colors ${
                        idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB]/70 dark:bg-slate-800/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-extrabold text-xs text-[#3646C9] dark:text-indigo-400">
                              {doc.doc_no}
                            </span>
                            <span className="text-[9.5px] font-bold text-slate-400 uppercase px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800">
                              {doc.doc_type.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="font-bold text-xs text-[#14213D] dark:text-white mt-0.5 break-words">
                            {doc.party_name}{' '}
                            <span className="text-[10px] font-medium text-slate-400">
                              ({doc.direction === 'PAYABLE' ? 'Supplier' : 'Customer'})
                            </span>
                          </div>
                        </div>
                        <div className="text-right font-mono shrink-0">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {formatDate(doc.doc_date)}
                          </div>
                          {doc.due_date && (
                            <div className={`text-[9.5px] ${doc.is_overdue ? 'text-[#B4232F] dark:text-rose-400 font-extrabold' : 'text-slate-400'}`}>
                              Due {formatDate(doc.due_date)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderPaymentStatusChip(doc.payment_status, doc.is_overdue, doc.overdue_days)}
                        {renderFulfilmentChip(doc.fulfilment_status)}
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 rounded-xl p-2">
                        <div className="min-w-0">
                          <div className="text-[9.5px] font-bold uppercase text-slate-400">Total</div>
                          <div className="font-mono font-black text-[#14213D] dark:text-white truncate">
                            {formatINR(grandTotal)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9.5px] font-bold uppercase text-slate-400">Paid</div>
                          <div className="font-mono font-bold text-[#087A55] dark:text-emerald-400 truncate">
                            {formatINR(paidAmount)}
                          </div>
                        </div>
                        <div className="min-w-0 text-right">
                          <div className="text-[9.5px] font-bold uppercase text-slate-400">Balance</div>
                          <div className="font-mono font-black text-[#B4232F] dark:text-rose-400 truncate">
                            {formatINR(balance)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5 flex-1 max-w-[110px]">
                          <div className="flex-1 bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${progress === 100 ? 'bg-emerald-500' : progress > 0 ? 'bg-amber-500' : 'bg-transparent'}`}
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono font-bold text-slate-400">{progress}%</span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSettleable ? (
                            <button
                              type="button"
                              onClick={(e) => handlePayRedirect(doc, e)}
                              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CreditCard className="w-3 h-3" />
                              <span>Pay</span>
                            </button>
                          ) : (
                            <span className="text-[10px] font-bold text-[#087A55] dark:text-emerald-400 bg-[#E6F5EF] dark:bg-emerald-500/15 px-1.5 py-0.5 rounded border border-[#087A55]/25 dark:border-emerald-500/30">
                              Paid
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleViewRedirect(doc, e)}
                            className="px-2.5 py-1 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-bold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDoc(doc);
                              setIsDetailOpen(true);
                            }}
                            title="Quick line-item preview"
                            className="p-1.5 rounded-md text-slate-500 hover:text-[#14213D] dark:hover:text-white bg-slate-100 dark:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {summary && (
              <div className="px-3 py-2 bg-[#EEF2F8] dark:bg-slate-800/95 border-t-2 border-[#CBD5E1] dark:border-slate-700 text-[11px] font-black text-[#14213D] dark:text-slate-100 flex flex-wrap items-center justify-between gap-2">
                <span className="uppercase tracking-wide">TOTAL ({meta.total})</span>
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                  <span>Billed: {formatINR(summary.totalBilled)}</span>
                  <span className="text-[#087A55] dark:text-emerald-400">Paid: {formatINR(summary.totalPaid)}</span>
                  <span className="text-[#B4232F] dark:text-rose-400">Bal: {formatINR(summary.totalBalance)}</span>
                </div>
              </div>
            )}
          </div>

          {/* DESKTOP TABLE (UNCHANGED) */}
          <div className="hidden lg:block overflow-x-auto max-h-[64vh]">
            <table className="w-full text-left border-collapse [&_th]:border-r [&_th]:border-[#CBD5E1] dark:border-slate-700 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-[#E2E8F0] dark:border-slate-800 [&_td:last-child]:border-r-0">
              <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10px] font-bold uppercase text-[#14213D] dark:text-slate-100 select-none">
                <tr>
                  <th className="py-2 px-2 cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('doc_no')}>
                    <span className="inline-flex items-center gap-1">Doc No {renderSortIndicator('doc_no')}</span>
                  </th>
                  <th className="py-2 px-2 cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('doc_date')}>
                    <span className="inline-flex items-center gap-1">Date / Due {renderSortIndicator('doc_date')}</span>
                  </th>
                  <th className="py-2 px-2 cursor-pointer" onClick={() => handleSortToggle('party_name')}>
                    <span className="inline-flex items-center gap-1">Party {renderSortIndicator('party_name')}</span>
                  </th>
                  <th className="py-2 px-1.5 text-right cursor-pointer whitespace-nowrap hidden xl:table-cell" onClick={() => handleSortToggle('subtotal')}>
                    <span className="inline-flex items-center justify-end gap-1">Subtotal {renderSortIndicator('subtotal')}</span>
                  </th>
                  <th className="py-2 px-1.5 text-right cursor-pointer whitespace-nowrap hidden 2xl:table-cell" onClick={() => handleSortToggle('gst')}>
                    <span className="inline-flex items-center justify-end gap-1">GST {renderSortIndicator('gst')}</span>
                  </th>
                  <th className="py-2 px-2 text-right cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('grand_total')}>
                    <span className="inline-flex items-center justify-end gap-1">Total {renderSortIndicator('grand_total')}</span>
                  </th>
                  <th className="py-2 px-2 text-right cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('paid_amount')}>
                    <span className="inline-flex items-center justify-end gap-1">Paid {renderSortIndicator('paid_amount')}</span>
                  </th>
                  <th className="py-2 px-2 text-right cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('balance')}>
                    <span className="inline-flex items-center justify-end gap-1">Balance {renderSortIndicator('balance')}</span>
                  </th>
                  <th className="py-2 px-1.5 text-center whitespace-nowrap hidden lg:table-cell">Settled</th>
                  <th className="py-2 px-2 cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('fulfilment_status')}>
                    <span className="inline-flex items-center gap-1">Fulfil {renderSortIndicator('fulfilment_status')}</span>
                  </th>
                  <th className="py-2 px-2 cursor-pointer whitespace-nowrap" onClick={() => handleSortToggle('payment_status')}>
                    <span className="inline-flex items-center gap-1">Status {renderSortIndicator('payment_status')}</span>
                  </th>
                  <th className="py-2 px-2 text-center whitespace-nowrap action-cell">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-[11.5px] text-[#14213D] dark:text-slate-100">
                {loading && documents.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-12 text-center text-slate-400">
                      <RefreshCw className="w-5 h-5 mx-auto animate-spin mb-1.5 text-[#3646C9]" />
                      Loading financial documents...
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-12 text-center text-slate-400">
                      <AlertTriangle className="w-6 h-6 mx-auto mb-1.5 text-slate-400" />
                      <p className="font-bold text-slate-600 dark:text-slate-300">No financial documents match the active filter</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Try clearing filters or selecting another tab.</p>
                    </td>
                  </tr>
                ) : (
                  documents.map((doc, idx) => {
                    const grandTotal = Number(doc.grand_total) || 0;
                    const paidAmount = Number(doc.paid_amount) || 0;
                    const balance = Number(doc.balance) || 0;
                    const gstAmt = Number(doc.tax_cgst || 0) + Number(doc.tax_sgst || 0) + Number(doc.tax_igst || 0);
                    const progress = Math.min(100, Math.round((paidAmount / Math.max(1, grandTotal)) * 100));
                    const isSettleable = balance > 1;

                    return (
                      <tr
                        key={`${doc.doc_type}-${doc.doc_id}`}
                        onClick={() => {
                          setSelectedDoc(doc);
                          setIsDetailOpen(true);
                        }}
                        className={`cursor-pointer transition-colors hover:bg-[#E8EEFA]/75 dark:hover:bg-slate-800/90 ${
                          idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB] dark:bg-slate-800/45'
                        }`}
                      >
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <span className="font-mono font-extrabold text-[#3646C9] dark:text-indigo-400 hover:underline">
                              {doc.doc_no}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleViewRedirect(doc, e)}
                              title={`Open ${doc.doc_type}`}
                              className="text-slate-400 hover:text-[#3646C9] p-0.5 no-print cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="text-[9.5px] font-bold text-slate-400 uppercase">
                            {doc.doc_type.replace(/_/g, ' ')}
                          </div>
                        </td>

                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="font-mono font-semibold text-[11px]">{formatDate(doc.doc_date)}</div>
                          {doc.due_date && (
                            <div className={`text-[9.5px] font-mono ${doc.is_overdue ? 'text-[#B4232F] dark:text-rose-400 font-extrabold' : 'text-slate-400'}`}>
                              Due {formatDate(doc.due_date)}
                            </div>
                          )}
                        </td>

                        <td className="py-1.5 px-2 max-w-[180px]" title={doc.party_name}>
                          <div className="font-bold truncate">{doc.party_name}</div>
                          <div className="text-[9.5px] text-slate-400">
                            {doc.direction === 'PAYABLE' ? 'Supplier' : 'Customer'}
                          </div>
                        </td>

                        <td className="py-1.5 px-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap hidden xl:table-cell">
                          {formatINR(doc.subtotal)}
                        </td>

                        <td className="py-1.5 px-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap hidden 2xl:table-cell">
                          {formatINR(gstAmt)}
                        </td>

                        <td className="py-1.5 px-2 text-right font-mono tabular-nums font-black whitespace-nowrap">
                          {formatINR(grandTotal)}
                        </td>

                        <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold text-[#087A55] dark:text-emerald-400 whitespace-nowrap">
                          {formatINR(paidAmount)}
                        </td>

                        <td className="py-1.5 px-2 text-right font-mono tabular-nums font-black text-[#B4232F] dark:text-rose-400 whitespace-nowrap">
                          {formatINR(balance)}
                        </td>

                        <td className="py-1.5 px-1.5 text-center whitespace-nowrap hidden lg:table-cell">
                          <div className="w-10 mx-auto bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${progress === 100 ? 'bg-emerald-500' : progress > 0 ? 'bg-amber-500' : 'bg-transparent'}`}
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                          <span className="text-[9.5px] text-slate-400 font-mono font-bold">{progress}%</span>
                        </td>

                        <td className="py-1.5 px-2 whitespace-nowrap">
                          {renderFulfilmentChip(doc.fulfilment_status)}
                        </td>

                        <td className="py-1.5 px-2 whitespace-nowrap">
                          {renderPaymentStatusChip(doc.payment_status, doc.is_overdue, doc.overdue_days)}
                        </td>

                        <td className="py-1.5 px-2 text-center whitespace-nowrap action-cell" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            {isSettleable ? (
                              <button
                                type="button"
                                onClick={(e) => handlePayRedirect(doc, e)}
                                title="Settle payment"
                                className="px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CreditCard className="w-3 h-3" />
                                <span>Pay</span>
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold text-[#087A55] dark:text-emerald-400 bg-[#E6F5EF] dark:bg-emerald-500/15 px-1.5 py-0.5 rounded border border-[#087A55]/25 dark:border-emerald-500/30">
                                Paid
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => handleViewRedirect(doc, e)}
                              title={`Open ${doc.doc_type}`}
                              className="px-2 py-1 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-bold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDoc(doc);
                                setIsDetailOpen(true);
                              }}
                              title="Quick line-item preview"
                              className="p-1 rounded-md text-slate-400 hover:text-[#14213D] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {summary && (
                <tfoot className="sticky bottom-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-t-2 border-[#CBD5E1] dark:border-slate-700 text-[11px] font-black text-[#14213D] dark:text-slate-100">
                  <tr>
                    <td colSpan={3} className="py-2 px-2 uppercase tracking-wide">
                      TOTAL ({meta.total} FILTERED DOCUMENTS)
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono tabular-nums hidden xl:table-cell whitespace-nowrap">
                      {formatINR(summary.totalSubtotal)}
                    </td>
                    <td className="py-2 px-1.5 text-right font-mono tabular-nums hidden 2xl:table-cell whitespace-nowrap">
                      {formatINR(summary.totalTax)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatINR(summary.totalBilled)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400 whitespace-nowrap">
                      {formatINR(summary.totalPaid)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-[#B4232F] dark:text-rose-400 whitespace-nowrap">
                      {formatINR(summary.totalBalance)}
                    </td>
                    <td className="py-2 px-1.5 hidden lg:table-cell" />
                    <td colSpan={3} className="py-2 px-2" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <BankStatementPagination
            page={meta.page || page}
            totalPages={meta.totalPages || 1}
            totalItems={meta.total || 0}
            pageSize={limit}
            onPageChange={(nextPage) => {
              setPage(nextPage);
              updateQueryParams({ page: nextPage });
            }}
            onPageSizeChange={(nextLimit) => {
              setLimit(nextLimit);
              setPage(1);
              updateQueryParams({ limit: nextLimit, page: 1 });
            }}
            itemLabel="documents"
          />
        </div>
      </div>

      {/* Document Detail Drawer */}
      <DocumentDetailDrawer
        isOpen={isDetailOpen}
        onClose={() => setIsDetailOpen(false)}
        doc={selectedDoc}
        onRecordPayment={(d) => handlePayRedirect(d)}
        onRefresh={fetchDocuments}
      />

      {/* General Record Payment Modal */}
      <RecordPaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onSuccess={fetchDocuments}
        initialDoc={paymentModalDoc}
      />
    </div>
  );
}
