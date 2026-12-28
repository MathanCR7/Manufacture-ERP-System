import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  FileSpreadsheet,
  FileDown,
  Search,
  AlertCircle,
  Calendar,
  TrendingUp,
  ShoppingCart,
  Wallet,
  HardDrive,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  X,
  BarChart2,
  Receipt,
  IndianRupee,
  Landmark,
  CheckCircle2,
  MapPin,
  Phone,
  Mail,
  Building2,
  Filter,
  Link2,
  Lock,
  ArrowLeft,
  Save,
  Trash2,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { api } from '@/lib/axios';
import GstHubCharts from '../components/GstHubCharts';
import { exportGstHubExcel, exportGstHubPdf } from '../utils/gstHubExports';
import SearchableSelect from '@/components/ui/SearchableSelect';

const UNIFIED_ACCENT_HEX = '#1B365D';
const UNIFIED_BANNER_CLASS = 'from-[#1B365D] via-[#1E3A6E] to-[#132645]';
const UNIFIED_BADGE_CLASS = 'bg-[#F5B400]/20 text-[#FFE082] border-[#F5B400]/40';

const MODULES = [
  {
    id: 'sales',
    label: 'Sales',
    subtitle: 'Tax Invoices, POS & Credit Notes',
    partyTab: 'Customer Wise',
    partyLabel: 'Customer',
    icon: TrendingUp,
    accentHex: UNIFIED_ACCENT_HEX,
    bannerClass: UNIFIED_BANNER_CLASS,
    badgeClass: UNIFIED_BADGE_CLASS,
  },
  {
    id: 'purchase',
    label: 'Purchase',
    subtitle: 'Raw Material POs & Debit Notes',
    partyTab: 'Vendor Wise',
    partyLabel: 'Vendor',
    icon: ShoppingCart,
    accentHex: UNIFIED_ACCENT_HEX,
    bannerClass: UNIFIED_BANNER_CLASS,
    badgeClass: UNIFIED_BADGE_CLASS,
  },
  {
    id: 'expense',
    label: 'Expense',
    subtitle: 'Operating Expenses & Input GST',
    partyTab: 'Vendor Wise',
    partyLabel: 'Vendor',
    icon: Wallet,
    accentHex: UNIFIED_ACCENT_HEX,
    bannerClass: UNIFIED_BANNER_CLASS,
    badgeClass: UNIFIED_BADGE_CLASS,
  },
  {
    id: 'asset',
    label: 'Asset',
    subtitle: 'Capital Asset POs & A/P Invoices',
    partyTab: 'Vendor Wise',
    partyLabel: 'Vendor',
    icon: HardDrive,
    accentHex: UNIFIED_ACCENT_HEX,
    bannerClass: UNIFIED_BANNER_CLASS,
    badgeClass: UNIFIED_BADGE_CLASS,
  },
];

const PERIOD_MODES = [
  { id: 'all', label: 'All Time' },
  { id: 'fy', label: 'Financial Year' },
  { id: 'year', label: 'Year' },
  { id: 'month', label: 'Month' },
  { id: 'day', label: 'Day' },
  { id: 'range', label: 'Date Range' },
];

const VIEW_TABS = [
  { id: 'invoices', label: 'Invoices' },
  { id: 'month', label: 'Month Wise' },
  { id: 'gst', label: 'GST Wise' },
  { id: 'party', label: 'Party Wise' },
];

const STATUS_OPTIONS = ['ALL', 'Paid', 'Partial', 'Unpaid', 'Cancelled'];
const PAGE_SIZES = [25, 50, 100, 'ALL'];

const fmtInr = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const round2 = (v) => Number((Math.round(Number(v || 0) * 100) / 100).toFixed(2));

const SOURCE_TO_CANONICAL = {
  SALES_INVOICE: 'SALES_INVOICE',
  POS: 'SALES_INVOICE',
  SALES_ORDER: 'SALES_INVOICE',
  SALES_RETURN: 'SALES_RETURN',
  PURCHASE_PO: 'PURCHASE_ORDER',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  PURCHASE_RETURN: 'PURCHASE_RETURN',
  EXPENSE: 'EXPENSE',
  ASSET_AP_INVOICE: 'ASSET_AP_INVOICE',
  ASSET_PO: 'ASSET_PO',
};

const SOURCE_TO_MODULE = {
  SALES_INVOICE: 'sales',
  POS: 'sales',
  SALES_ORDER: 'sales',
  SALES_RETURN: 'sales',
  PURCHASE_PO: 'purchase',
  PURCHASE_ORDER: 'purchase',
  PURCHASE_RETURN: 'purchase',
  EXPENSE: 'expense',
  ASSET_AP_INVOICE: 'asset',
  ASSET_PO: 'asset',
};

const MODULE_BADGE_CLASSES = {
  sales: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-500/30',
  purchase: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-500/30',
  expense: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/30',
  asset: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-500/20 dark:text-purple-200 dark:border-purple-500/30',
};

const canonicalSourceOf = (src) => {
  const up = String(src || '').trim().toUpperCase();
  return SOURCE_TO_CANONICAL[up] || up;
};

const makeLinkKeyFromRow = (r) => {
  const src = canonicalSourceOf(r.sourceType || r.invoice_source);
  const idPart = r.invoiceId ?? r.id ?? '';
  const noPart = String(r.invoiceNumber || r.invoiceNo || '').trim().toUpperCase();
  return `${src}|${idPart || noPart}`;
};

const parseAllocNum = (val) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

const statusBadgeClass = (status) => {
  const s = String(status || '').toLowerCase();
  if (s === 'paid' || s === 'completed') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-800/80';
  }
  if (s === 'partial') {
    return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-800/80';
  }
  if (s === 'cancelled') {
    return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
  }
  return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-800/80';
};

const typeBadgeClass = (type) => {
  const t = String(type || '').toLowerCase();
  if (t.includes('credit')) {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-800/80';
  }
  if (t.includes('debit')) {
    return 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-800/80';
  }
  if (t.includes('pos')) {
    return 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-800/80';
  }
  return 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-800/80';
};

const slabBadgeClass = (rate) => {
  const r = Number(rate || 0);
  if (r === 0) {
    return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
  if (r <= 5) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-800/80';
  }
  if (r <= 12) {
    return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-800/80';
  }
  if (r <= 18) {
    return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-800/80';
  }
  if (r <= 28) {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-800/80';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-800/80';
};

const getRowSlabs = (r) => {
  if (Array.isArray(r.gstSlabs) && r.gstSlabs.length > 0) return r.gstSlabs;
  const igst = Number(r.igst || 0);
  const cgst = Number(r.cgst || 0);
  const sgst = Number(r.sgst || 0);
  const cess = Number(r.cess || 0);
  return [
    {
      rate: Number(r.gstRate ?? 0),
      taxableValue: Number(r.taxableValue || 0),
      cgst,
      sgst,
      igst,
      cess,
      totalTax: round2(cgst + sgst + igst + cess),
      sources: ['Items'],
    },
  ];
};

const getRowRates = (r) => {
  if (Array.isArray(r.gstRates) && r.gstRates.length > 0) return r.gstRates;
  return [...new Set(getRowSlabs(r).map((s) => Number(s.rate ?? 0)))].sort((a, b) => a - b);
};

const computeTotals = (list) =>
  list.reduce(
    (acc, r) => {
      if (r.docCategory === 'Credit Note') acc.creditNotes += 1;
      else if (r.docCategory === 'Debit Note') acc.debitNotes += 1;
      else acc.invoices += 1;
      acc.taxableValue = round2(acc.taxableValue + Number(r.taxableValue || 0));
      acc.igst = round2(acc.igst + Number(r.igst || 0));
      acc.cgst = round2(acc.cgst + Number(r.cgst || 0));
      acc.sgst = round2(acc.sgst + Number(r.sgst || 0));
      acc.cess = round2(acc.cess + Number(r.cess || 0));
      acc.total = round2(acc.total + Number(r.invoiceValue || 0));
      if (String(r.status).toLowerCase() === 'paid') {
        acc.paidCount += 1;
        acc.paidAmount = round2(acc.paidAmount + Number(r.invoiceValue || 0));
      }
      return acc;
    },
    {
      invoices: 0,
      creditNotes: 0,
      debitNotes: 0,
      taxableValue: 0,
      igst: 0,
      cgst: 0,
      sgst: 0,
      cess: 0,
      total: 0,
      paidCount: 0,
      paidAmount: 0,
    }
  );

const buildSummary = (list, keyFn, labelFn) => {
  const map = new Map();
  list.forEach((r) => {
    const key = keyFn(r);
    if (!map.has(key)) {
      map.set(key, {
        key,
        label: labelFn(r),
        invoices: 0,
        creditNotes: 0,
        debitNotes: 0,
        taxableValue: 0,
        igst: 0,
        cgst: 0,
        sgst: 0,
        total: 0,
      });
    }
    const g = map.get(key);
    if (r.docCategory === 'Credit Note') g.creditNotes += 1;
    else if (r.docCategory === 'Debit Note') g.debitNotes += 1;
    else g.invoices += 1;
    g.taxableValue = round2(g.taxableValue + Number(r.taxableValue || 0));
    g.igst = round2(g.igst + Number(r.igst || 0));
    g.cgst = round2(g.cgst + Number(r.cgst || 0));
    g.sgst = round2(g.sgst + Number(r.sgst || 0));
    g.total = round2(g.total + Number(r.invoiceValue || 0));
  });
  return Array.from(map.values());
};

const SortIcon = ({ active, dir }) => {
  if (!active) return <ArrowUpDown className="ml-1 inline h-3 w-3 opacity-45" />;
  return dir === 'asc' ? (
    <ArrowUp className="ml-1 inline h-3 w-3 text-[#F5B400]" />
  ) : (
    <ArrowDown className="ml-1 inline h-3 w-3 text-[#F5B400]" />
  );
};

export default function GstFilingPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const bankTxnId = searchParams.get('bankTxnId') || searchParams.get('txnId') || '';

  const [activeModule, setActiveModule] = useState('sales');
  const [periodMode, setPeriodMode] = useState('all');
  const [selectedFy, setSelectedFy] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedDay, setSelectedDay] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [viewTab, setViewTab] = useState('invoices');

  // Bank Statement Link Mode state (activated when ?bankTxnId=<id> is in URL)
  const [linkTxn, setLinkTxn] = useState(null);
  const [linkLoadedForId, setLinkLoadedForId] = useState('');
  const [linkSaving, setLinkSaving] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [linkSuccess, setLinkSuccess] = useState('');
  const [linkNotes, setLinkNotes] = useState('');
  const [selectedLinksMap, setSelectedLinksMap] = useState(() => new Map());
  const [hasExistingLinks, setHasExistingLinks] = useState(false);
  const [showSelectedTray, setShowSelectedTray] = useState(true);

  // Filters & sorting
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [rateFilter, setRateFilter] = useState('ALL');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [showFilters, setShowFilters] = useState(false);
  const [showCharts, setShowCharts] = useState(false);
  const [sortConfig, setSortConfig] = useState({ key: 'isoDate', dir: 'desc' });
  const [summarySort, setSummarySort] = useState({ key: 'total', dir: 'desc' });

  // UI state
  const [expandedRowId, setExpandedRowId] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [cache, setCache] = useState({});
  const [reloadTicks, setReloadTicks] = useState({});
  const [loadingModule, setLoadingModule] = useState('sales');
  const [errorByModule, setErrorByModule] = useState({});
  const [exporting, setExporting] = useState('');
  const fetchedKeysRef = useRef(new Set());

  const moduleMeta = MODULES.find((m) => m.id === activeModule) || MODULES[0];
  const currentTick = reloadTicks[activeModule] || 0;
  const loading = loadingModule === activeModule;
  const error = errorByModule[activeModule] || '';

  // Load bank transaction & saved links whenever ?bankTxnId= is present
  useEffect(() => {
    if (!bankTxnId) return undefined;

    let cancelled = false;
    api
      .get(`/finance/bank-statement/transactions/${encodeURIComponent(bankTxnId)}/links`)
      .then((res) => {
        if (cancelled) return;
        const payload = res.data?.data;
        if (!payload?.transaction) {
          setLinkError('Could not load bank statement transaction.');
          setLinkTxn(null);
          return;
        }
        const txn = payload.transaction;
        const savedLinks = Array.isArray(payload.links) ? payload.links : [];
        const nextMap = new Map();
        for (const al of savedLinks) {
          const src = canonicalSourceOf(al.sourceType || al.invoice_source);
          const key = `${src}|${al.invoiceId || String(al.invoiceNo || '').trim().toUpperCase()}`;
          nextMap.set(key, {
            key,
            module: al.module || SOURCE_TO_MODULE[src] || 'purchase',
            sourceType: src,
            invoiceId: al.invoiceId || '',
            invoiceNo: al.invoiceNo || '',
            invoiceDate: al.invoiceDate || '',
            partyName: al.partyName || '',
            partyGstin: al.partyGstin || '',
            taxableValue: Number(al.taxableValue || 0),
            cgst: Number(al.cgst || 0),
            sgst: Number(al.sgst || 0),
            igst: Number(al.igst || 0),
            invoiceTotal: Number(al.invoiceTotal || 0),
            allocatedAmount: String(al.allocatedAmount ?? al.invoiceTotal ?? 0),
          });
        }
        setLinkTxn(txn);
        setLinkError('');
        setLinkSuccess('');
        setLinkNotes(txn.gst_notes || '');
        setSelectedLinksMap(nextMap);
        setHasExistingLinks(savedLinks.length > 0);
        setShowSelectedTray(true);
        setViewTab('invoices');
        setPage(1);

        // Enforce initial module matching CREDIT -> Sales, DEBIT -> Purchase/Expense/Asset
        const targetModule =
          txn.direction === 'CREDIT'
            ? 'sales'
            : savedLinks.length > 0 && ['purchase', 'expense', 'asset'].includes(savedLinks[0].module)
              ? savedLinks[0].module
              : 'purchase';
        setActiveModule((prev) => {
          const nextMod =
            txn.direction === 'CREDIT'
              ? 'sales'
              : prev === 'sales'
                ? targetModule
                : prev;
          if (!fetchedKeysRef.current.has(`${nextMod}#0`)) {
            setLoadingModule(nextMod);
          }
          return nextMod;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setLinkTxn(null);
        setLinkError(err?.response?.data?.error || err?.message || 'Failed to load bank transaction.');
      })
      .finally(() => {
        if (!cancelled) setLinkLoadedForId(bankTxnId);
      });

    return () => {
      cancelled = true;
    };
  }, [bankTxnId]);

  const linkLoading = Boolean(bankTxnId && linkLoadedForId !== bankTxnId);
  const activeLinkTxn = bankTxnId && linkTxn && String(linkTxn.id) === String(bankTxnId) ? linkTxn : null;
  const inLinkMode = Boolean(activeLinkTxn);
  const allowedLinkModules = useMemo(
    () => (activeLinkTxn ? new Set(activeLinkTxn.allowedModules || []) : null),
    [activeLinkTxn]
  );
  const isModuleAllowedForLink = (modId) => !inLinkMode || !allowedLinkModules || allowedLinkModules.has(modId);
  const showLinkCheckboxes = inLinkMode && viewTab === 'invoices' && isModuleAllowedForLink(activeModule);

  const selectedLinksList = useMemo(() => Array.from(selectedLinksMap.values()), [selectedLinksMap]);
  const linkTally = useMemo(() => {
    const bankAmountPaise = Math.round(Number(activeLinkTxn?.bank_amount || 0) * 100);
    const linkedTotalPaise = selectedLinksList.reduce(
      (sum, item) => sum + Math.round(parseAllocNum(item.allocatedAmount) * 100),
      0
    );
    const deviationPaise = linkedTotalPaise - bankAmountPaise;
    let status = 'UNLINKED';
    if (selectedLinksList.length > 0) {
      if (Math.abs(deviationPaise) <= 1) status = 'TALLIED';
      else if (deviationPaise < -1) status = 'PARTIAL';
      else status = 'OVER_ALLOCATED';
    }
    const pct = bankAmountPaise > 0
      ? Math.min(100, Math.max(0, Math.round((linkedTotalPaise / bankAmountPaise) * 100)))
      : 0;
    return {
      bankAmount: bankAmountPaise / 100,
      linkedTotal: linkedTotalPaise / 100,
      deviation: deviationPaise / 100,
      remainingAmount: deviationPaise < 0 ? Math.abs(deviationPaise) / 100 : 0,
      overAmount: deviationPaise > 0 ? deviationPaise / 100 : 0,
      status,
      progressPct: pct,
      count: selectedLinksList.length,
    };
  }, [activeLinkTxn, selectedLinksList]);

  useEffect(() => {
    const fetchKey = `${activeModule}#${currentTick}`;
    const fetchedKeys = fetchedKeysRef.current;
    if (fetchedKeys.has(fetchKey)) return undefined;
    fetchedKeys.add(fetchKey);
    let cancelled = false;
    let settled = false;
    api
      .get('/finance/gst-hub', { params: { module: activeModule } })
      .then((res) => {
        if (cancelled) return;
        settled = true;
        const data = res.data?.data || { rows: [] };
        setCache((prev) => ({ ...prev, [activeModule]: data }));
        setErrorByModule((prev) => ({ ...prev, [activeModule]: '' }));
      })
      .catch((err) => {
        if (cancelled) return;
        fetchedKeys.delete(fetchKey);
        setErrorByModule((prev) => ({
          ...prev,
          [activeModule]: err?.response?.data?.error || err?.message || 'Failed to load GST data.',
        }));
      })
      .finally(() => {
        if (!cancelled) setLoadingModule((cur) => (cur === activeModule ? null : cur));
      });
    return () => {
      cancelled = true;
      if (!settled) fetchedKeys.delete(fetchKey);
    };
  }, [activeModule, currentTick]);

  const rawRows = useMemo(() => cache[activeModule]?.rows || [], [cache, activeModule]);

  const filterOptions = useMemo(() => {
    const fys = [...new Set(rawRows.map((r) => r.financialYear).filter(Boolean))].sort((a, b) => b.localeCompare(a));
    const years = [...new Set(rawRows.map((r) => r.year).filter(Boolean))].sort((a, b) => b - a).map(String);
    const monthsMap = new Map();
    rawRows.forEach((r) => {
      if (r.monthKey && r.monthLabel) monthsMap.set(r.monthKey, r.monthLabel);
    });
    const months = [...monthsMap.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([value, label]) => ({ value, label }));
    const days = [...new Set(rawRows.map((r) => r.invoiceIsoDate || r.isoDate).filter(Boolean))].sort((a, b) =>
      b.localeCompare(a)
    );
    const rateSet = new Set();
    rawRows.forEach((r) => {
      getRowRates(r).forEach((rt) => rateSet.add(String(Number(rt))));
    });
    const rates = [...rateSet].sort((a, b) => Number(a) - Number(b));
    const states = [...new Set(rawRows.map((r) => r.placeOfSupply).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return { fys, years, months, days, rates, states };
  }, [rawRows]);

  const effectiveFy = selectedFy && filterOptions.fys.includes(selectedFy) ? selectedFy : filterOptions.fys[0] || '';
  const effectiveYear =
    selectedYear && filterOptions.years.includes(selectedYear) ? selectedYear : filterOptions.years[0] || '';
  const effectiveMonth =
    selectedMonth && filterOptions.months.some((m) => m.value === selectedMonth)
      ? selectedMonth
      : filterOptions.months[0]?.value || '';
  const effectiveDay = selectedDay || filterOptions.days[0] || '';

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawRows.filter((r) => {
      // ALL date filters strictly match Invoice Date (never entryDate)
      const invIso = r.invoiceIsoDate || r.isoDate || '';
      if (periodMode === 'fy' && effectiveFy && r.financialYear !== effectiveFy) return false;
      if (periodMode === 'year' && effectiveYear && String(r.year) !== String(effectiveYear)) return false;
      if (periodMode === 'month' && effectiveMonth && r.monthKey !== effectiveMonth) return false;
      if (periodMode === 'day' && effectiveDay && invIso !== effectiveDay) return false;
      if (periodMode === 'range') {
        if (dateFrom && (!invIso || invIso < dateFrom)) return false;
        if (dateTo && (!invIso || invIso > dateTo)) return false;
      }
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (rateFilter !== 'ALL' && !getRowRates(r).some((rt) => String(Number(rt)) === rateFilter)) return false;
      if (stateFilter !== 'ALL' && r.placeOfSupply !== stateFilter) return false;

      if (!q) return true;
      return [
        r.gstin,
        r.tradeName,
        r.mobile,
        r.email,
        r.address,
        r.invoiceNumber,
        r.invoiceType,
        r.invoiceDate,
        r.placeOfSupply,
        r.gstrPeriod,
        r.remarks,
        r.status,
        r.gstRateLabel || getRowRates(r).map((rt) => `${rt}%`).join(', '),
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [
    rawRows,
    periodMode,
    effectiveFy,
    effectiveYear,
    effectiveMonth,
    effectiveDay,
    dateFrom,
    dateTo,
    statusFilter,
    rateFilter,
    stateFilter,
    searchQuery,
  ]);

  const sortedRows = useMemo(() => {
    const list = [...filteredRows];
    const { key, dir } = sortConfig;
    const mult = dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (['taxableValue', 'cgst', 'sgst', 'igst', 'invoiceValue', 'gstRate', 'cess'].includes(key)) {
        return (Number(a[key] || 0) - Number(b[key] || 0)) * mult;
      }
      return String(a[key] || '').localeCompare(String(b[key] || '')) * mult;
    });
    return list;
  }, [filteredRows, sortConfig]);

  const totals = useMemo(() => computeTotals(filteredRows), [filteredRows]);

  const summaryRows = useMemo(() => {
    let base;
    if (viewTab === 'month') {
      base = buildSummary(filteredRows, (r) => r.monthKey || 'UNKNOWN', (r) => r.monthLabel || 'Unknown');
    } else if (viewTab === 'gst') {
      // Exact per-slab attribution so multi-rate invoices split into real GST buckets (e.g. 5% and 18%)
      const map = new Map();
      filteredRows.forEach((r) => {
        const docKey = `${r.sourceType || 'DOC'}-${r.id}`;
        getRowSlabs(r).forEach((slab) => {
          const rateNum = Number(slab.rate ?? 0);
          const key = String(rateNum);
          if (!map.has(key)) {
            map.set(key, {
              key,
              label: `GST @ ${rateNum}%`,
              invSet: new Set(),
              cnSet: new Set(),
              dnSet: new Set(),
              taxableValue: 0,
              igst: 0,
              cgst: 0,
              sgst: 0,
              total: 0,
            });
          }
          const g = map.get(key);
          if (r.docCategory === 'Credit Note') g.cnSet.add(docKey);
          else if (r.docCategory === 'Debit Note') g.dnSet.add(docKey);
          else g.invSet.add(docKey);
          const sTaxable = Number(slab.taxableValue || 0);
          const sIgst = Number(slab.igst || 0);
          const sCgst = Number(slab.cgst || 0);
          const sSgst = Number(slab.sgst || 0);
          const sCess = Number(slab.cess || 0);
          g.taxableValue = round2(g.taxableValue + sTaxable);
          g.igst = round2(g.igst + sIgst);
          g.cgst = round2(g.cgst + sCgst);
          g.sgst = round2(g.sgst + sSgst);
          g.total = round2(g.total + sTaxable + sIgst + sCgst + sSgst + sCess);
        });
      });
      base = Array.from(map.values()).map((g) => ({
        key: g.key,
        label: g.label,
        invoices: g.invSet.size,
        creditNotes: g.cnSet.size,
        debitNotes: g.dnSet.size,
        taxableValue: g.taxableValue,
        igst: g.igst,
        cgst: g.cgst,
        sgst: g.sgst,
        total: g.total,
      }));
    } else if (viewTab === 'party') {
      base = buildSummary(filteredRows, (r) => r.tradeName || '-', (r) => r.tradeName || '-');
    } else {
      return [];
    }
    const { key, dir } = summarySort;
    const mult = dir === 'asc' ? 1 : -1;
    return base.sort((a, b) => {
      if (key === 'label') {
        if (viewTab === 'month') return a.key.localeCompare(b.key) * mult;
        if (viewTab === 'gst') return (Number(a.key) - Number(b.key)) * mult;
        return String(a.label).localeCompare(String(b.label)) * mult;
      }
      return (Number(a[key] || 0) - Number(b[key] || 0)) * mult;
    });
  }, [filteredRows, viewTab, summarySort]);

  const totalPages = pageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(sortedRows.length / Number(pageSize)));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    if (pageSize === 'ALL') return sortedRows;
    const start = (safePage - 1) * Number(pageSize);
    return sortedRows.slice(start, start + Number(pageSize));
  }, [sortedRows, safePage, pageSize]);

  const activeFilterCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (rateFilter !== 'ALL' ? 1 : 0) +
    (stateFilter !== 'ALL' ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (periodMode !== 'all' ? 1 : 0);

  const periodLabel = useMemo(() => {
    if (periodMode === 'fy') return effectiveFy || 'All Time';
    if (periodMode === 'year') return effectiveYear || 'All Time';
    if (periodMode === 'month') {
      return filterOptions.months.find((m) => m.value === effectiveMonth)?.label || effectiveMonth || 'All Time';
    }
    if (periodMode === 'day') return effectiveDay ? `Inv ${effectiveDay.split('-').reverse().join('/')}` : 'All Time';
    if (periodMode === 'range') {
      const f = dateFrom ? dateFrom.split('-').reverse().join('/') : 'Start';
      const t = dateTo ? dateTo.split('-').reverse().join('/') : 'End';
      return dateFrom || dateTo ? `${f} – ${t}` : 'All Time';
    }
    return 'All Time';
  }, [periodMode, effectiveFy, effectiveYear, effectiveMonth, effectiveDay, dateFrom, dateTo, filterOptions.months]);

  const viewLabel =
    viewTab === 'party' ? moduleMeta.partyTab : VIEW_TABS.find((t) => t.id === viewTab)?.label || 'Invoices';
  const dimLabel = viewTab === 'month' ? 'Month' : viewTab === 'gst' ? 'GST Rate' : moduleMeta.partyLabel;

  const handleSelectModule = (modId) => {
    if (inLinkMode && !isModuleAllowedForLink(modId)) return;
    setActiveModule(modId);
    setExpandedRowId(null);
    setPage(1);
    setStatusFilter('ALL');
    setRateFilter('ALL');
    setStateFilter('ALL');
    if (!cache[modId]) setLoadingModule(modId);
  };

  const toggleLinkRow = (row) => {
    if (!showLinkCheckboxes) return;
    const key = makeLinkKeyFromRow(row);
    const canonical = canonicalSourceOf(row.sourceType);
    const mod = SOURCE_TO_MODULE[canonical] || activeModule;
    setLinkError('');
    setLinkSuccess('');
    setSelectedLinksMap((prev) => {
      const next = new Map(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        const invVal = Number(row.invoiceValue || 0);
        next.set(key, {
          key,
          module: mod,
          sourceType: canonical,
          invoiceId: row.id !== undefined && row.id !== null ? String(row.id) : '',
          invoiceNo: row.invoiceNumber || `${canonical}-${row.id}`,
          invoiceDate: row.invoiceIsoDate || row.isoDate || '',
          partyName: row.tradeName || '',
          partyGstin: row.gstin || '',
          taxableValue: Number(row.taxableValue || 0),
          cgst: Number(row.cgst || 0),
          sgst: Number(row.sgst || 0),
          igst: Number(row.igst || 0),
          invoiceTotal: invVal,
          allocatedAmount: String(round2(invVal)),
        });
      }
      return next;
    });
    setShowSelectedTray(true);
  };

  const allPagedRowsSelected = useMemo(
    () => showLinkCheckboxes && pagedRows.length > 0 && pagedRows.every((r) => selectedLinksMap.has(makeLinkKeyFromRow(r))),
    [showLinkCheckboxes, pagedRows, selectedLinksMap]
  );

  const toggleSelectAllPagedRows = (checked) => {
    if (!showLinkCheckboxes) return;
    setLinkError('');
    setLinkSuccess('');
    setSelectedLinksMap((prev) => {
      const next = new Map(prev);
      for (const row of pagedRows) {
        const key = makeLinkKeyFromRow(row);
        if (checked) {
          if (!next.has(key)) {
            const canonical = canonicalSourceOf(row.sourceType);
            const mod = SOURCE_TO_MODULE[canonical] || activeModule;
            const invVal = Number(row.invoiceValue || 0);
            next.set(key, {
              key,
              module: mod,
              sourceType: canonical,
              invoiceId: row.id !== undefined && row.id !== null ? String(row.id) : '',
              invoiceNo: row.invoiceNumber || `${canonical}-${row.id}`,
              invoiceDate: row.invoiceIsoDate || row.isoDate || '',
              partyName: row.tradeName || '',
              partyGstin: row.gstin || '',
              taxableValue: Number(row.taxableValue || 0),
              cgst: Number(row.cgst || 0),
              sgst: Number(row.sgst || 0),
              igst: Number(row.igst || 0),
              invoiceTotal: invVal,
              allocatedAmount: String(round2(invVal)),
            });
          }
        } else {
          next.delete(key);
        }
      }
      return next;
    });
    if (checked) setShowSelectedTray(true);
  };

  const updateLinkAllocatedAmount = (key, rawVal) => {
    setLinkError('');
    setLinkSuccess('');
    setSelectedLinksMap((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.set(key, { ...next.get(key), allocatedAmount: rawVal });
      return next;
    });
  };

  const removeSelectedLink = (key) => {
    setLinkError('');
    setLinkSuccess('');
    setSelectedLinksMap((prev) => {
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  };

  const matchRemainingForLink = (key) => {
    if (!linkTxn) return;
    const bankPaise = Math.round(Number(linkTxn.bank_amount || 0) * 100);
    const othersPaise = selectedLinksList.reduce(
      (sum, it) => (it.key === key ? sum : sum + Math.round(parseAllocNum(it.allocatedAmount) * 100)),
      0
    );
    const targetAmt = round2((bankPaise - othersPaise) / 100);
    updateLinkAllocatedAmount(key, String(targetAmt));
  };

  const exitLinkMode = () => {
    setLinkTxn(null);
    setLinkLoadedForId('');
    setLinkError('');
    setLinkSuccess('');
    setLinkNotes('');
    setHasExistingLinks(false);
    setSelectedLinksMap(new Map());
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('bankTxnId');
    nextParams.delete('txnId');
    nextParams.delete('accountId');
    nextParams.delete('finYear');
    nextParams.delete('month');
    setSearchParams(nextParams, { replace: true });
  };

  const handleSaveLinks = async () => {
    if (!bankTxnId || !linkTxn || linkSaving) return;
    setLinkError('');
    setLinkSuccess('');

    // Validate allocated amounts before sending
    const payloadLinks = [];
    for (const item of selectedLinksList) {
      const amt = parseAllocNum(item.allocatedAmount);
      if (Math.abs(amt) < 0.01) {
        setLinkError(`Enter a non-zero allocated amount for "${item.invoiceNo}".`);
        return;
      }
      payloadLinks.push({
        module: item.module,
        sourceType: item.sourceType,
        invoiceId: item.invoiceId || null,
        invoiceNo: item.invoiceNo,
        invoiceDate: item.invoiceDate || null,
        partyName: item.partyName,
        partyGstin: item.partyGstin,
        taxableValue: item.taxableValue,
        cgst: item.cgst,
        sgst: item.sgst,
        igst: item.igst,
        invoiceTotal: item.invoiceTotal,
        allocatedAmount: round2(amt),
      });
    }

    try {
      setLinkSaving(true);
      const res = await api.put(`/finance/bank-statement/transactions/${encodeURIComponent(bankTxnId)}/links`, {
        links: payloadLinks,
        notes: linkNotes,
      });
      if (!res.data?.success) {
        setLinkError(res.data?.error || 'Could not save linked documents.');
        return;
      }
      const saved = res.data.data || {};
      const nextLinks = Array.isArray(saved.links) ? saved.links : [];
      const nextMap = new Map();
      for (const al of nextLinks) {
        const src = canonicalSourceOf(al.sourceType || al.invoice_source);
        const key = `${src}|${al.invoiceId || String(al.invoiceNo || '').trim().toUpperCase()}`;
        nextMap.set(key, {
          key,
          module: al.module || SOURCE_TO_MODULE[src] || 'purchase',
          sourceType: src,
          invoiceId: al.invoiceId || '',
          invoiceNo: al.invoiceNo || '',
          invoiceDate: al.invoiceDate || '',
          partyName: al.partyName || '',
          partyGstin: al.partyGstin || '',
          taxableValue: Number(al.taxableValue || 0),
          cgst: Number(al.cgst || 0),
          sgst: Number(al.sgst || 0),
          igst: Number(al.igst || 0),
          invoiceTotal: Number(al.invoiceTotal || 0),
          allocatedAmount: String(al.allocatedAmount ?? al.invoiceTotal ?? 0),
        });
      }
      setSelectedLinksMap(nextMap);
      setHasExistingLinks(nextLinks.length > 0);
      const st = saved.tally?.status || 'UNLINKED';
      if (st === 'TALLIED') {
        setLinkSuccess(`Saved & Tallied! Linked ${nextLinks.length} document(s) matching ${fmtInr(saved.tally.bankAmount)} (Δ ₹0.00).`);
      } else if (st === 'PARTIAL') {
        setLinkSuccess(`Saved Partial Link (unfulfilled) — ${fmtInr(saved.tally.remainingAmount)} remaining. You can reopen anytime from Bank Statement to complete.`);
      } else if (st === 'OVER_ALLOCATED') {
        setLinkSuccess(`Link updated — Over-allocated by ${fmtInr(saved.tally.overAmount)}. Adjust allocated amounts to tally.`);
      } else {
        setLinkSuccess('Cleared all linked documents for this bank transaction.');
      }
    } catch (err) {
      setLinkError(err?.response?.data?.error || err?.message || 'Failed to save linked documents.');
    } finally {
      setLinkSaving(false);
    }
  };

  const handleRefresh = () => {
    setLoadingModule(activeModule);
    setErrorByModule((prev) => ({ ...prev, [activeModule]: '' }));
    setReloadTicks((prev) => ({ ...prev, [activeModule]: (prev[activeModule] || 0) + 1 }));
  };

  const handleSort = (key) => {
    setPage(1);
    setSortConfig((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : prev.key === key ? 'asc' : key === 'tradeName' || key === 'invoiceNumber' ? 'asc' : 'desc',
    }));
  };

  const handleSummarySort = (key) => {
    setSummarySort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'asc' ? 'desc' : prev.key === key ? 'asc' : key === 'label' ? 'asc' : 'desc',
    }));
  };

  const clearAllFilters = () => {
    setPeriodMode('all');
    setSelectedDay('');
    setDateFrom('');
    setDateTo('');
    setStatusFilter('ALL');
    setRateFilter('ALL');
    setStateFilter('ALL');
    setSearchQuery('');
    setPage(1);
  };

  const handleDrillDown = (sr) => {
    if (viewTab === 'month') {
      setPeriodMode('month');
      setSelectedMonth(sr.key);
    } else if (viewTab === 'gst') {
      setRateFilter(sr.key);
    } else if (viewTab === 'party') {
      setSearchQuery(sr.label);
    }
    setViewTab('invoices');
    setPage(1);
  };

  const handleExportExcel = async () => {
    if (!sortedRows.length) return;
    setExporting('excel');
    try {
      await exportGstHubExcel({
        moduleKey: activeModule,
        periodLabel,
        viewTab,
        dimLabel,
        rows: sortedRows,
        summaryRows,
        totals,
      });
    } finally {
      setExporting('');
    }
  };

  const handleExportPdf = () => {
    if (!sortedRows.length) return;
    setExporting('pdf');
    try {
      exportGstHubPdf({
        moduleKey: activeModule,
        periodLabel,
        viewTab,
        viewLabel,
        dimLabel,
        rows: sortedRows,
        summaryRows,
        totals,
      });
    } finally {
      setExporting('');
    }
  };

  const totalDocs = totals.invoices + totals.creditNotes + totals.debitNotes;
  const paidPct = totalDocs > 0 ? Math.round((totals.paidCount / totalDocs) * 100) : 0;
  const totalTax = round2(totals.cgst + totals.sgst + totals.igst + totals.cess);
  const hasIgst = totals.igst !== 0;

  const kpiCards = [
    {
      label: 'Documents',
      value: String(totalDocs),
      sub: `${paidPct}% paid (${totals.paidCount}/${totalDocs})`,
      icon: Receipt,
      accent: 'border-t-[#1B365D]',
      iconTone: 'bg-slate-100 text-[#1B365D] dark:bg-slate-800 dark:text-slate-200',
      progress: paidPct,
    },
    {
      label: 'Taxable Value',
      value: fmtInr(totals.taxableValue),
      sub: 'Before GST',
      icon: IndianRupee,
      accent: 'border-t-blue-600',
      iconTone: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
    },
    {
      label: 'CGST',
      value: fmtInr(totals.cgst),
      sub: 'Central Tax',
      icon: Landmark,
      accent: 'border-t-teal-600',
      iconTone: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400',
    },
    {
      label: 'SGST',
      value: fmtInr(totals.sgst),
      sub: 'State / UT Tax',
      icon: Landmark,
      accent: 'border-t-sky-600',
      iconTone: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400',
    },
    {
      label: 'IGST',
      value: fmtInr(totals.igst),
      sub: 'Inter-State Tax',
      icon: Landmark,
      accent: 'border-t-violet-600',
      iconTone: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400',
    },
    {
      label: 'Grand Total',
      value: fmtInr(totals.total),
      sub: `Total Tax: ${fmtInr(totalTax)}`,
      icon: CheckCircle2,
      accent: 'border-t-[#F5B400]',
      iconTone: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400',
    },
  ];

  const hasData = sortedRows.length > 0;
  const maxSummaryTotal = Math.max(1, ...summaryRows.map((s) => Math.abs(s.total)));
  const hasMultiRateRows = useMemo(
    () => filteredRows.some((r) => getRowRates(r).length > 1),
    [filteredRows]
  );
  const gstWiseTotal = useMemo(
    () => (viewTab === 'gst' ? round2(summaryRows.reduce((s, sr) => s + Number(sr.total || 0), 0)) : totals.total),
    [viewTab, summaryRows, totals.total]
  );
  const gstRoundOffDiff = viewTab === 'gst' ? round2(totals.total - gstWiseTotal) : 0;

  return (
    <div className="w-full min-w-0 flex-1 space-y-3 p-3 sm:p-4 lg:p-5 bg-slate-50 dark:bg-slate-950">
      {/* Executive Header Banner + Module Switcher + Downloads */}
      <div className={`overflow-hidden rounded-2xl bg-gradient-to-r ${moduleMeta.bannerClass} text-white shadow-md`}>
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur-sm ring-1 ring-white/20">
              <moduleMeta.icon className="h-5 w-5 text-[#F5B400]" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight">
                  GST Register · {moduleMeta.label}
                </h1>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${moduleMeta.badgeClass}`}>
                  {periodLabel}
                </span>
              </div>
              <p className="truncate text-[11px] sm:text-xs text-white/75">
                {moduleMeta.subtitle} · Filtered by Invoice Date (primary)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCharts((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                showCharts
                  ? 'border-white/30 bg-white/20 text-white'
                  : 'border-white/20 bg-white/5 text-white/80 hover:bg-white/15'
              }`}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{showCharts ? 'Hide Charts' : 'Show Charts'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!hasData || exporting === 'excel'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              title="Download full GST Excel workbook"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{exporting === 'excel' ? 'Exporting...' : 'Export Excel'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!hasData || exporting === 'pdf'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B400] px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-sm transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              title="Download full GST landscape PDF report"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>{exporting === 'pdf' ? 'Exporting...' : 'Export PDF'}</span>
            </button>
          </div>
        </div>

        {/* Module Selector Bar */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-white/15 bg-black/15 px-4 py-2 sm:px-5" role="tablist" aria-label="GST Modules">
          {MODULES.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            const locked = inLinkMode && !isModuleAllowedForLink(m.id);
            const count = cache[m.id]?.count;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={locked}
                onClick={() => handleSelectModule(m.id)}
                title={
                  locked
                    ? activeLinkTxn?.direction === 'CREDIT'
                      ? 'Credit bank transactions can only be linked to Sales documents'
                      : 'Debit bank transactions can only be linked to Purchase, Expense, or Asset documents'
                    : m.subtitle
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                  locked
                    ? 'cursor-not-allowed bg-white/5 text-white/35 opacity-55'
                    : active
                      ? 'cursor-pointer bg-[#F5B400] text-slate-950 shadow-sm'
                      : 'cursor-pointer bg-white/10 text-white/85 hover:bg-white/20 hover:text-white'
                }`}
              >
                {locked ? <Lock className="h-3 w-3" /> : <Icon className="h-3.5 w-3.5" />}
                <span>{m.label}</span>
                {typeof count === 'number' && !locked && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-extrabold tabular-nums leading-none ${
                      active ? 'bg-slate-950/15 text-slate-950' : 'bg-white/15 text-white'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
          {inLinkMode && (
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[10.5px] font-bold text-[#FFE082]">
              <Link2 className="h-3 w-3" />
              {activeLinkTxn.direction === 'CREDIT'
                ? 'CREDIT → Sales only'
                : 'DEBIT → Purchase, Expense & Asset'}
            </span>
          )}
        </div>
      </div>

      {/* Bank Statement Linking & Tally Bar (shown only when ?bankTxnId=<id>) */}
      {bankTxnId && (
        <div className="sticky top-2 z-20 overflow-hidden rounded-2xl border-2 border-[#3646C9]/40 bg-white shadow-lg dark:border-indigo-500/50 dark:bg-slate-900">
          {linkLoading ? (
            <div className="flex items-center gap-2.5 px-4 py-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-[#3646C9] dark:text-indigo-400" />
              <span>Loading bank statement transaction &amp; existing links…</span>
            </div>
          ) : !activeLinkTxn ? (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{linkError || 'Bank statement transaction not found.'}</span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/finance/bank-statement')}
                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-slate-800 border border-slate-300 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Bank Statement
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {/* Top Row: Transaction Identity + Live Tally KPIs + Actions */}
              <div className="flex flex-col gap-3 p-3 sm:p-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-black uppercase tracking-wide ${
                        activeLinkTxn.direction === 'CREDIT'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40'
                          : 'bg-rose-100 text-rose-800 border border-rose-300 dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40'
                      }`}
                    >
                      <Link2 className="h-3 w-3" />
                      {activeLinkTxn.direction === 'CREDIT'
                        ? 'CREDIT · Link Sales Only'
                        : 'DEBIT · Link Purchase / Expense / Asset'}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {activeLinkTxn.txn_date_display}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {activeLinkTxn.account_name}
                    </span>
                    {(activeLinkTxn.utr || activeLinkTxn.ref_no) && (
                      <span className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                        Ref: {activeLinkTxn.utr || activeLinkTxn.ref_no}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 break-words">
                    {activeLinkTxn.party_name ? `${activeLinkTxn.party_name} — ` : ''}
                    <span className="font-medium text-slate-600 dark:text-slate-300">{activeLinkTxn.description}</span>
                  </div>
                </div>

                {/* Live 3-Box Tally & Deviation Readout */}
                <div className="grid grid-cols-3 gap-2 shrink-0">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-right dark:border-slate-700 dark:bg-slate-800/80">
                    <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Bank {activeLinkTxn.direction === 'CREDIT' ? 'Cr' : 'Dr'}
                    </div>
                    <div className="font-mono text-xs sm:text-sm font-black tabular-nums text-slate-900 dark:text-white">
                      {fmtInr(linkTally.bankAmount)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-right dark:border-indigo-500/30 dark:bg-indigo-950/50">
                    <div className="text-[9.5px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                      Linked ({linkTally.count})
                    </div>
                    <div className="font-mono text-xs sm:text-sm font-black tabular-nums text-indigo-900 dark:text-indigo-100">
                      {fmtInr(linkTally.linkedTotal)}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl border px-3 py-1.5 text-right ${
                      linkTally.status === 'TALLIED'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200'
                        : linkTally.status === 'PARTIAL'
                          ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200'
                          : linkTally.status === 'OVER_ALLOCATED'
                            ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200'
                            : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-[9.5px] font-bold uppercase tracking-wider">
                      {linkTally.status === 'TALLIED'
                        ? '✓ Tallied'
                        : linkTally.status === 'PARTIAL'
                          ? 'Partial Left'
                          : linkTally.status === 'OVER_ALLOCATED'
                            ? 'Over By'
                            : 'Deviation'}
                    </div>
                    <div className="font-mono text-xs sm:text-sm font-black tabular-nums">
                      {linkTally.status === 'TALLIED'
                        ? '₹0.00'
                        : linkTally.status === 'PARTIAL'
                          ? `-${fmtInr(linkTally.remainingAmount)}`
                          : linkTally.status === 'OVER_ALLOCATED'
                            ? `+${fmtInr(linkTally.overAmount)}`
                            : fmtInr(linkTally.bankAmount)}
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={linkSaving}
                    onClick={handleSaveLinks}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold text-white shadow-sm transition-colors disabled:opacity-50 cursor-pointer ${
                      linkTally.status === 'TALLIED'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : linkTally.status === 'PARTIAL'
                          ? 'bg-amber-600 hover:bg-amber-700'
                          : linkTally.status === 'OVER_ALLOCATED'
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-[#3646C9] hover:bg-[#2b39ab]'
                    }`}
                  >
                    {linkSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    <span>
                      {linkTally.count === 0
                        ? hasExistingLinks ? 'Clear Saved Links' : 'Save Link'
                        : linkTally.status === 'TALLIED'
                          ? hasExistingLinks ? 'Update & Tally' : 'Save & Tally'
                          : linkTally.status === 'PARTIAL'
                            ? hasExistingLinks ? 'Update Partial Link' : 'Save Partial Link'
                            : hasExistingLinks ? 'Update Link (Over)' : 'Save Link (Over)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/finance/bank-statement')}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={exitLinkMode}
                    title="Exit link mode and browse GST register normally"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Allocation Progress Bar + Notes + Status Messages */}
              <div className="bg-slate-50/70 px-3 py-2 sm:px-4 dark:bg-slate-900/70 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="h-2 flex-1 min-w-[140px] overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className={`h-full transition-all duration-300 ${
                        linkTally.status === 'TALLIED'
                          ? 'bg-emerald-500'
                          : linkTally.status === 'OVER_ALLOCATED'
                            ? 'bg-rose-500'
                            : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, linkTally.progressPct)}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                    {linkTally.progressPct}% allocated
                  </span>
                  <input
                    type="text"
                    value={linkNotes}
                    onChange={(e) => setLinkNotes(e.target.value)}
                    placeholder="Optional remark / reason if partial or deviation…"
                    className="flex-1 min-w-[200px] max-w-md rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  {selectedLinksList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSelectedTray((v) => !v)}
                      className="text-[11px] font-bold text-[#3646C9] hover:underline dark:text-indigo-400 cursor-pointer"
                    >
                      {showSelectedTray ? `Hide Selected (${selectedLinksList.length})` : `Show Selected (${selectedLinksList.length})`}
                    </button>
                  )}
                </div>

                {linkError && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{linkError}</span>
                  </div>
                )}
                {linkSuccess && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      {linkSuccess}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/finance/bank-statement')}
                      className="font-bold underline cursor-pointer"
                    >
                      Return to Bank Statement →
                    </button>
                  </div>
                )}

                {/* Multi-Selected Linked Documents Tray (persists across Purchase / Expense / Asset tabs!) */}
                {showSelectedTray && selectedLinksList.length > 0 && (
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950/80 divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedLinksList.map((item) => (
                      <div
                        key={item.key}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                          <span className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${MODULE_BADGE_CLASSES[item.module] || MODULE_BADGE_CLASSES.purchase}`}>
                            {item.module}
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{item.invoiceNo}</span>
                          <span className="truncate max-w-[180px] text-slate-600 dark:text-slate-300">{item.partyName || '—'}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            Inv Total: {fmtInr(item.invoiceTotal)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <label className="text-[10px] font-bold uppercase text-slate-500">Alloc ₹</label>
                          <input
                            type="number"
                            step="0.01"
                            value={item.allocatedAmount}
                            onChange={(e) => updateLinkAllocatedAmount(item.key, e.target.value)}
                            className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-right font-mono text-[11px] font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                          />
                          {linkTally.status !== 'TALLIED' && (
                            <button
                              type="button"
                              onClick={() => matchRemainingForLink(item.key)}
                              title="Auto-fill this line so total matches the bank amount exactly"
                              className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200 cursor-pointer"
                            >
                              Tally
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeSelectedLink(item.key)}
                            title="Remove this linked document"
                            className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Period, View Tabs & Advanced Filters Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          {/* Period Modes (strictly by Invoice Date) + Contextual Picker */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#1B365D]/10 px-2 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[#1B365D] dark:bg-[#F5B400]/15 dark:text-[#FFE082]">
              <Calendar className="h-3 w-3" />
              Inv Date
            </span>
            {PERIOD_MODES.map((pm) => {
              const active = periodMode === pm.id;
              return (
                <button
                  key={pm.id}
                  type="button"
                  onClick={() => {
                    setPeriodMode(pm.id);
                    setPage(1);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition-all cursor-pointer ${
                    active
                      ? 'border-amber-500 bg-[#F5B400] text-slate-950 shadow-2xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {pm.label}
                </button>
              );
            })}

            {periodMode === 'fy' && filterOptions.fys.length > 0 && (
              <SearchableSelect
                value={effectiveFy}
                onChange={(e) => { setSelectedFy(e.target.value); setPage(1); }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {filterOptions.fys.map((fy) => (
                  <option key={fy} value={fy}>{fy}</option>
                ))}
              </SearchableSelect>
            )}

            {periodMode === 'year' && filterOptions.years.length > 0 && (
              <SearchableSelect
                value={effectiveYear}
                onChange={(e) => { setSelectedYear(e.target.value); setPage(1); }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {filterOptions.years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </SearchableSelect>
            )}

            {periodMode === 'month' && filterOptions.months.length > 0 && (
              <SearchableSelect
                value={effectiveMonth}
                onChange={(e) => { setSelectedMonth(e.target.value); setPage(1); }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {filterOptions.months.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </SearchableSelect>
            )}

            {periodMode === 'day' && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 dark:border-slate-700 dark:bg-slate-800" title="Filter by Invoice Date">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={effectiveDay}
                  onChange={(e) => { setSelectedDay(e.target.value); setPage(1); }}
                  aria-label="Filter by Invoice Date"
                  className="bg-transparent text-[11.5px] font-semibold text-slate-800 focus:outline-none dark:text-slate-100"
                />
              </div>
            )}

            {periodMode === 'range' && (
              <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-0.5 dark:border-slate-700 dark:bg-slate-800" title="Filter by Invoice Date range">
                <span className="text-[10.5px] font-bold text-slate-400">From</span>
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                  aria-label="Invoice Date From"
                  className="bg-transparent text-[11.5px] font-semibold text-slate-800 focus:outline-none dark:text-slate-100"
                />
                <span className="text-[10.5px] font-bold text-slate-400">To</span>
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                  aria-label="Invoice Date To"
                  className="bg-transparent text-[11.5px] font-semibold text-slate-800 focus:outline-none dark:text-slate-100"
                />
              </div>
            )}
          </div>

          {/* View Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {VIEW_TABS.map((vt) => {
              const label = vt.id === 'party' ? moduleMeta.partyTab : vt.label;
              const active = viewTab === vt.id;
              return (
                <button
                  key={vt.id}
                  type="button"
                  onClick={() => {
                    setViewTab(vt.id);
                    setExpandedRowId(null);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition-all cursor-pointer ${
                    active
                      ? 'border-[#1B365D] bg-[#1B365D] text-white shadow-2xs dark:border-indigo-500 dark:bg-indigo-600'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search + Filter Toggle Row */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              placeholder="Search party, invoice number, GSTIN, mobile, state or address..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-8 text-xs text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setPage(1); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              showFilters || activeFilterCount > 0
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[9.5px] font-bold leading-none text-white">
                {activeFilterCount}
              </span>
            )}
          </button>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-500/15 dark:text-rose-300 cursor-pointer"
            >
              <X className="h-3 w-3" />
              <span>Clear</span>
            </button>
          )}

          <span className="ml-auto text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Showing <strong className="text-slate-800 dark:text-slate-100">{filteredRows.length}</strong> of{' '}
            <strong className="text-slate-800 dark:text-slate-100">{rawRows.length}</strong>
          </span>
        </div>

        {/* Collapsible Faceted Filter Row */}
        {showFilters && (
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-100 bg-slate-50/80 p-2.5 sm:grid-cols-3 lg:grid-cols-4 dark:border-slate-800 dark:bg-slate-800/40">
            <label className="flex flex-col gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1"><Filter className="h-3 w-3" /> Status</span>
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold normal-case text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>{st === 'ALL' ? 'All Statuses' : st}</option>
                ))}
              </SearchableSelect>
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>GST Rate</span>
              <SearchableSelect
                value={rateFilter}
                onChange={(e) => { setRateFilter(e.target.value); setPage(1); }}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold normal-case text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="ALL">All GST Slabs</option>
                {filterOptions.rates.map((r) => (
                  <option key={r} value={r}>GST @ {r}%</option>
                ))}
              </SearchableSelect>
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1"><MapPin className="h-3 w-3" /> Place of Supply</span>
              <SearchableSelect
                value={stateFilter}
                onChange={(e) => { setStateFilter(e.target.value); setPage(1); }}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold normal-case text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="ALL">All States</option>
                {filterOptions.states.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </SearchableSelect>
            </label>

            <label className="flex flex-col gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Sort Invoices By</span>
              <SearchableSelect
                value={`${sortConfig.key}:${sortConfig.dir}`}
                onChange={(e) => {
                  const [k, d] = e.target.value.split(':');
                  setSortConfig({ key: k, dir: d });
                  setPage(1);
                }}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold normal-case text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="isoDate:desc">Invoice Date (Newest first)</option>
                <option value="isoDate:asc">Invoice Date (Oldest first)</option>
                <option value="entryIsoDate:desc">Entry Date (Newest first)</option>
                <option value="entryIsoDate:asc">Entry Date (Oldest first)</option>
                <option value="invoiceValue:desc">Amount (High → Low)</option>
                <option value="invoiceValue:asc">Amount (Low → High)</option>
                <option value="taxableValue:desc">Taxable (High → Low)</option>
                <option value="tradeName:asc">Party Name (A → Z)</option>
                <option value="gstRate:desc">GST Rate (High → Low)</option>
              </SearchableSelect>
            </label>
          </div>
        )}
      </div>

      {/* 6-Card Executive KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className={`rounded-xl border border-slate-200 border-t-[3px] ${c.accent} bg-white p-3 shadow-2xs transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900 min-w-0`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {c.label}
                </span>
                <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-lg ${c.iconTone}`}>
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="mt-1.5 font-mono text-sm sm:text-base font-extrabold tabular-nums text-slate-900 dark:text-white break-words">
                {loading && !cache[activeModule] ? '—' : c.value}
              </div>
              <div className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500 truncate">{c.sub}</div>
              {typeof c.progress === 'number' && (
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${c.progress}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Interactive Charts Section */}
      {showCharts && !loading && hasData && (
        <GstHubCharts
          rows={filteredRows}
          moduleKey={activeModule}
          accentHex={moduleMeta.accentHex}
          onSelectMonth={(monthKey) => {
            setPeriodMode('month');
            setSelectedMonth(monthKey);
            setPage(1);
          }}
          onSelectRate={(rk) => {
            setRateFilter((cur) => (cur === rk ? 'ALL' : rk));
            setPage(1);
          }}
        />
      )}

      {/* Error Banner */}
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Zero-Overflow Responsive Data Panel */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        {loading && !cache[activeModule] ? (
          <div className="space-y-2.5 p-5">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-9 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : !hasData ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <Receipt className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              No {moduleMeta.label} GST records match these filters
            </p>
            <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
              Adjust your period, GST slab, or search query to view records.
            </p>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-3 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>
        ) : viewTab === 'invoices' ? (
          <>
            {/* Desktop & Tablet Zero-Overflow Sortable Table (Click Row to Expand All 17 GSTR Fields) */}
            <div className="hidden md:block">
              <table className="w-full table-fixed border-collapse text-xs">
                <thead>
                  <tr className="bg-[#1B365D] text-white dark:bg-slate-800">
                    {showLinkCheckboxes && (
                      <th className="w-[3.2%] px-2 py-2.5 text-center" title="Select all visible rows to link">
                        <input
                          type="checkbox"
                          checked={allPagedRowsSelected}
                          onChange={(e) => toggleSelectAllPagedRows(e.target.checked)}
                          aria-label="Select all visible invoices to link"
                          className="h-3.5 w-3.5 rounded border-white/40 accent-[#F5B400] cursor-pointer"
                        />
                      </th>
                    )}
                    <th className={`${hasIgst ? 'w-[8%]' : 'w-[8.5%]'} px-2 py-2.5 text-left font-bold cursor-pointer select-none text-[#FFE082]`} onClick={() => handleSort('isoDate')} title="Primary date filter column">
                      Inv Date <SortIcon active={sortConfig.key === 'isoDate'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[7.5%]' : 'w-[8%]'} px-2 py-2.5 text-left font-bold cursor-pointer select-none`} onClick={() => handleSort('entryIsoDate')}>
                      Date <SortIcon active={sortConfig.key === 'entryIsoDate'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[10%]' : 'w-[11%]'} px-2 py-2.5 text-left font-bold cursor-pointer select-none`} onClick={() => handleSort('invoiceNumber')}>
                      Invoice # <SortIcon active={sortConfig.key === 'invoiceNumber'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[18%]' : 'w-[20%]'} px-2 py-2.5 text-left font-bold cursor-pointer select-none`} onClick={() => handleSort('tradeName')}>
                      Party &amp; GSTIN <SortIcon active={sortConfig.key === 'tradeName'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[10%]' : 'w-[10.5%]'} px-1.5 py-2.5 text-center font-bold cursor-pointer select-none`} onClick={() => handleSort('gstRate')}>
                      Type/Rate <SortIcon active={sortConfig.key === 'gstRate'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[9.5%]' : 'w-[10.5%]'} px-2 py-2.5 text-right font-bold cursor-pointer select-none`} onClick={() => handleSort('taxableValue')}>
                      Taxable <SortIcon active={sortConfig.key === 'taxableValue'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[6.5%]' : 'w-[7%]'} px-1.5 py-2.5 text-right font-bold cursor-pointer select-none`} onClick={() => handleSort('cgst')}>
                      CGST <SortIcon active={sortConfig.key === 'cgst'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[6.5%]' : 'w-[7%]'} px-1.5 py-2.5 text-right font-bold cursor-pointer select-none`} onClick={() => handleSort('sgst')}>
                      SGST <SortIcon active={sortConfig.key === 'sgst'} dir={sortConfig.dir} />
                    </th>
                    {hasIgst && (
                      <th className="w-[6.5%] px-1.5 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSort('igst')}>
                        IGST <SortIcon active={sortConfig.key === 'igst'} dir={sortConfig.dir} />
                      </th>
                    )}
                    <th className={`${hasIgst ? 'w-[9.5%]' : 'w-[10%]'} px-2 py-2.5 text-right font-bold cursor-pointer select-none`} onClick={() => handleSort('invoiceValue')}>
                      Total <SortIcon active={sortConfig.key === 'invoiceValue'} dir={sortConfig.dir} />
                    </th>
                    <th className={`${hasIgst ? 'w-[8%]' : 'w-[7.5%]'} px-1.5 py-2.5 text-center font-bold cursor-pointer select-none`} onClick={() => handleSort('status')}>
                      Status <SortIcon active={sortConfig.key === 'status'} dir={sortConfig.dir} />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedRows.map((r, idx) => {
                    const rowKey = `${r.sourceType}-${r.id}`;
                    const linkKey = makeLinkKeyFromRow(r);
                    const isLinkedSelected = showLinkCheckboxes && selectedLinksMap.has(linkKey);
                    const isOpen = expandedRowId === rowKey;
                    const colCount = (hasIgst ? 11 : 10) + (showLinkCheckboxes ? 1 : 0);
                    return (
                      <Fragment key={rowKey}>
                        <tr
                          onClick={() => setExpandedRowId(isOpen ? null : rowKey)}
                          className={`cursor-pointer transition-colors ${
                            isLinkedSelected
                              ? 'bg-emerald-50/80 ring-1 ring-inset ring-emerald-400/50 hover:bg-emerald-50 dark:bg-emerald-950/35 dark:hover:bg-emerald-950/50'
                              : isOpen
                                ? 'bg-indigo-50/70 dark:bg-indigo-950/30'
                                : idx % 2 === 1
                                  ? 'bg-slate-50/60 hover:bg-blue-50/50 dark:bg-slate-800/30 dark:hover:bg-slate-800/70'
                                  : 'bg-white hover:bg-blue-50/50 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                          }`}
                          title="Click to view full GSTR details"
                        >
                          {showLinkCheckboxes && (
                            <td
                              className="px-2 py-2.5 text-center"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLinkRow(r);
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={isLinkedSelected}
                                onChange={() => toggleLinkRow(r)}
                                onClick={(e) => e.stopPropagation()}
                                aria-label={`Link invoice ${r.invoiceNumber || r.tradeName}`}
                                className="h-3.5 w-3.5 rounded border-slate-300 accent-emerald-600 cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="px-2 py-2.5 text-[11px] font-bold text-[#1B365D] dark:text-[#FFE082] whitespace-nowrap">
                            {r.invoiceDate || '—'}
                          </td>
                          <td className="px-2 py-2.5 text-[10.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {r.entryDate || r.invoiceDate || '—'}
                          </td>
                          <td className="px-2 py-2.5 min-w-0">
                            <div className="truncate font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100" title={r.invoiceNumber}>
                              {r.invoiceNumber || '—'}
                            </div>
                            <div className="truncate text-[9.5px] text-slate-400">{r.gstrPeriod}</div>
                          </td>
                          <td className="px-2.5 py-2.5 min-w-0">
                            <div className="truncate text-[11.5px] font-semibold text-slate-800 dark:text-slate-100" title={r.tradeName}>
                              {r.tradeName}
                            </div>
                            <div className="truncate font-mono text-[9.5px] text-slate-500 dark:text-slate-400">
                              {r.gstin || 'Unregistered'} {r.placeOfSupply ? `· ${r.placeOfSupply}` : ''}
                            </div>
                          </td>
                          <td className="px-1.5 py-2.5 text-center">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              <span className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold leading-none ${typeBadgeClass(r.invoiceType)}`}>
                                {r.invoiceType}
                              </span>
                              {getRowRates(r).map((rt) => (
                                <span
                                  key={rt}
                                  className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold leading-none tabular-nums ${slabBadgeClass(rt)}`}
                                  title={`GST slab ${rt}%`}
                                >
                                  {rt}%
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-200">
                            {fmtInr(r.taxableValue)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-[10.5px] tabular-nums text-slate-600 dark:text-slate-300">
                            {fmtInr(r.cgst)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-mono text-[10.5px] tabular-nums text-slate-600 dark:text-slate-300">
                            {fmtInr(r.sgst)}
                          </td>
                          {hasIgst && (
                            <td className="px-2 py-2.5 text-right font-mono text-[10.5px] tabular-nums text-violet-700 dark:text-violet-300">
                              {fmtInr(r.igst)}
                            </td>
                          )}
                          <td className="px-2.5 py-2.5 text-right font-mono text-[11.5px] font-extrabold tabular-nums text-[#1B365D] dark:text-white">
                            {fmtInr(r.invoiceValue)}
                          </td>
                          <td className="px-2 py-2.5 text-center">
                            <div className="inline-flex items-center gap-0.5">
                              <span className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold leading-none ${statusBadgeClass(r.status)}`}>
                                {r.status}
                              </span>
                              <ChevronDown className={`h-3 w-3 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-indigo-500' : ''}`} />
                            </div>
                          </td>
                        </tr>

                        {isOpen && (
                          <tr className="bg-slate-50/90 dark:bg-slate-800/60">
                            <td colSpan={colCount} className="px-4 py-3 border-l-4 border-l-[#F5B400]">
                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-[11px]">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                    <Building2 className="h-3 w-3" /> Supplier / Party
                                  </div>
                                  <div className="font-bold text-slate-800 dark:text-slate-100">{r.tradeName}</div>
                                  <div className="font-mono text-slate-600 dark:text-slate-300">GSTIN: {r.gstin || '—'}</div>
                                  <div className="text-slate-500 dark:text-slate-400">Place of Supply: {r.placeOfSupply || '—'}</div>
                                </div>
                                <div className="space-y-1">
                                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400">Contact Details</div>
                                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                                    <Phone className="h-3 w-3 text-amber-500" /> {r.mobile && r.mobile !== '0' ? r.mobile : 'Not provided'}
                                  </div>
                                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 break-all">
                                    <Mail className="h-3 w-3 text-amber-500 shrink-0" /> {r.email && r.email !== '0' ? r.email : 'Not provided'}
                                  </div>
                                  <div className="text-slate-500 dark:text-slate-400">
                                    Invoice Date: <strong className="text-[#1B365D] dark:text-[#FFE082]">{r.invoiceDate || '—'}</strong> · Entry Date: <strong>{r.entryDate || r.invoiceDate || '—'}</strong>
                                  </div>
                                  <div className="text-slate-500 dark:text-slate-400">
                                    Period: <strong>{r.gstrPeriod}</strong> · Remarks: <strong>{r.remarks}</strong>
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                                    <MapPin className="h-3 w-3" /> Address
                                  </div>
                                  <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                                    {r.address || 'No address recorded'}
                                  </p>
                                </div>
                                <div className="rounded-lg border border-slate-200 bg-white p-2.5 font-mono dark:border-slate-700 dark:bg-slate-900 space-y-0.5">
                                  <div className="flex justify-between"><span className="text-slate-400">Taxable:</span><span>{fmtInr(r.taxableValue)}</span></div>
                                  <div className="flex justify-between"><span className="text-slate-400">IGST:</span><span>{fmtInr(r.igst)}</span></div>
                                  <div className="flex justify-between"><span className="text-slate-400">CGST:</span><span>{fmtInr(r.cgst)}</span></div>
                                  <div className="flex justify-between"><span className="text-slate-400">SGST:</span><span>{fmtInr(r.sgst)}</span></div>
                                  <div className="flex justify-between"><span className="text-slate-400">Cess:</span><span>{fmtInr(r.cess)}</span></div>
                                  {Math.abs(Number(r.roundOff || 0)) >= 0.01 && (
                                    <div className="flex justify-between"><span className="text-slate-400">Round-Off:</span><span>{fmtInr(r.roundOff)}</span></div>
                                  )}
                                  <div className="flex justify-between border-t border-slate-100 pt-1 font-bold text-[#1B365D] dark:border-slate-800 dark:text-white">
                                    <span>Invoice Value:</span><span>{fmtInr(r.invoiceValue)}</span>
                                  </div>
                                </div>
                              </div>

                              {/* Per-Slab GST Rate Breakup */}
                              <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#1B365D] dark:border-slate-800 dark:bg-slate-800/80 dark:text-[#FFE082]">
                                  <span>GST Rate Breakup ({getRowRates(r).length} slab{getRowRates(r).length === 1 ? '' : 's'})</span>
                                  <span className="font-mono normal-case text-slate-500 dark:text-slate-300">
                                    Rates: {getRowRates(r).map((rt) => `${rt}%`).join(' + ')}
                                  </span>
                                </div>
                                <table className="w-full table-fixed border-collapse text-[11px]">
                                  <thead>
                                    <tr className="border-b border-slate-100 bg-slate-50/50 text-[10px] font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                                      <th className="w-[14%] px-3 py-1.5 text-left">GST Rate</th>
                                      <th className="w-[22%] px-2 py-1.5 text-left">Applied On</th>
                                      <th className="w-[16%] px-2 py-1.5 text-right">Taxable</th>
                                      <th className="w-[12%] px-2 py-1.5 text-right">CGST</th>
                                      <th className="w-[12%] px-2 py-1.5 text-right">SGST</th>
                                      <th className="w-[12%] px-2 py-1.5 text-right">IGST</th>
                                      <th className="w-[12%] px-3 py-1.5 text-right">Total Tax</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {getRowSlabs(r).map((slab) => (
                                      <tr key={slab.rate} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                        <td className="px-3 py-1.5">
                                          <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold tabular-nums leading-none ${slabBadgeClass(slab.rate)}`}>
                                            {slab.rate}% {slab.igst !== 0 ? 'IGST' : slab.cgst !== 0 || slab.sgst !== 0 ? 'GST' : 'Exempt'}
                                          </span>
                                        </td>
                                        <td className="px-2 py-1.5 text-slate-600 dark:text-slate-300 truncate">
                                          {Array.isArray(slab.sources) && slab.sources.length ? slab.sources.join(', ') : 'Items'}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-100">
                                          {fmtInr(slab.taxableValue)}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                          {fmtInr(slab.cgst)}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                          {fmtInr(slab.sgst)}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-violet-700 dark:text-violet-300">
                                          {fmtInr(slab.igst)}
                                        </td>
                                        <td className="px-3 py-1.5 text-right font-mono font-bold tabular-nums text-[#1B365D] dark:text-[#FFE082]">
                                          {fmtInr(slab.totalTax)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#1B365D]/30 bg-[#DBEAFE] font-bold text-[#1B365D] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                    <td colSpan={showLinkCheckboxes ? 6 : 5} className="px-2.5 py-2.5 text-xs">
                      Filtered Total ({filteredRows.length} records)
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(totals.taxableValue)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[10.5px] tabular-nums">{fmtInr(totals.cgst)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[10.5px] tabular-nums">{fmtInr(totals.sgst)}</td>
                    {hasIgst && (
                      <td className="px-2 py-2.5 text-right font-mono text-[10.5px] tabular-nums">{fmtInr(totals.igst)}</td>
                    )}
                    <td className="px-2.5 py-2.5 text-right font-mono text-[11.5px] tabular-nums">{fmtInr(totals.total)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Mobile Card List (Zero Overflow on Any Phone) */}
            <div className="divide-y divide-slate-200 dark:divide-slate-800 md:hidden">
              {pagedRows.map((r) => {
                const rowKey = `${r.sourceType}-${r.id}`;
                const isLinkedSelected = showLinkCheckboxes && selectedLinksMap.has(makeLinkKeyFromRow(r));
                const isOpen = expandedRowId === rowKey;
                return (
                  <div
                    key={rowKey}
                    onClick={() => setExpandedRowId(isOpen ? null : rowKey)}
                    className={`p-3 cursor-pointer ${
                      isLinkedSelected
                        ? 'bg-emerald-50/80 ring-1 ring-inset ring-emerald-400/50 dark:bg-emerald-950/35'
                        : 'active:bg-slate-50 dark:active:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {showLinkCheckboxes && (
                          <input
                            type="checkbox"
                            checked={isLinkedSelected}
                            onChange={() => toggleLinkRow(r)}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Link invoice ${r.invoiceNumber || r.tradeName}`}
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-emerald-600 cursor-pointer"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-900 dark:text-white">{r.tradeName}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-500">
                            <span>{r.invoiceNumber || '—'}</span>
                            <span>·</span>
                            <span className="font-bold text-[#1B365D] dark:text-[#FFE082]">Inv: {r.invoiceDate}</span>
                            <span>·</span>
                            <span>Date: {r.entryDate || r.invoiceDate}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-xs font-extrabold text-[#1B365D] dark:text-white">
                          {fmtInr(r.invoiceValue)}
                        </div>
                        <span className={`mt-0.5 inline-block rounded border px-1.5 py-0.5 text-[9px] font-bold ${statusBadgeClass(r.status)}`}>
                          {r.status}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600 dark:text-slate-300">
                      <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${typeBadgeClass(r.invoiceType)}`}>
                        {r.invoiceType}
                      </span>
                      {getRowRates(r).map((rt) => (
                        <span
                          key={rt}
                          className={`rounded border px-1.5 py-0.5 text-[9px] font-bold tabular-nums ${slabBadgeClass(rt)}`}
                        >
                          {rt}%
                        </span>
                      ))}
                      <span className="font-mono">Taxable {fmtInr(r.taxableValue)}</span>
                      {r.igst !== 0 ? (
                        <span className="font-mono text-violet-600 dark:text-violet-400">IGST {fmtInr(r.igst)}</span>
                      ) : (
                        <span className="font-mono">Tax {fmtInr(r.cgst + r.sgst)}</span>
                      )}
                    </div>

                    {isOpen && (
                      <div className="mt-2.5 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[10.5px] dark:border-slate-700 dark:bg-slate-800/60">
                        <div><strong>GSTIN:</strong> <span className="font-mono">{r.gstin || 'Unregistered'}</span></div>
                        <div><strong>Place of Supply:</strong> {r.placeOfSupply || '—'} · <strong>Period:</strong> {r.gstrPeriod}</div>
                        <div><strong>Mobile:</strong> {r.mobile !== '0' ? r.mobile : '—'} · <strong>Email:</strong> {r.email !== '0' ? r.email : '—'}</div>
                        <div><strong>Address:</strong> {r.address || '—'}</div>
                        <div className="flex flex-wrap gap-3 pt-1 font-mono text-[10px]">
                          <span>CGST {fmtInr(r.cgst)}</span>
                          <span>SGST {fmtInr(r.sgst)}</span>
                          <span>IGST {fmtInr(r.igst)}</span>
                          <span>Cess {fmtInr(r.cess)}</span>
                          {Math.abs(Number(r.roundOff || 0)) >= 0.01 && (
                            <span>Round-Off {fmtInr(r.roundOff)}</span>
                          )}
                        </div>
                        <div className="mt-1.5 space-y-1 rounded border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                          <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#1B365D] dark:text-[#FFE082]">
                            GST Rate Breakup
                          </div>
                          {getRowSlabs(r).map((slab) => (
                            <div key={slab.rate} className="flex items-center justify-between gap-2 text-[10px]">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className={`rounded border px-1 py-0.5 text-[9px] font-bold tabular-nums leading-none ${slabBadgeClass(slab.rate)}`}>
                                  {slab.rate}%
                                </span>
                                <span className="truncate text-slate-500 dark:text-slate-400">
                                  {Array.isArray(slab.sources) && slab.sources.length ? slab.sources.join(', ') : 'Items'}
                                </span>
                              </div>
                              <span className="font-mono text-right whitespace-nowrap text-slate-700 dark:text-slate-200">
                                {fmtInr(slab.taxableValue)} → <strong>{fmtInr(slab.totalTax)}</strong>
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Mobile Totals Card */}
              <div className="bg-[#DBEAFE] px-3 py-2.5 text-xs font-bold text-[#1B365D] dark:bg-slate-800 dark:text-white">
                <div className="flex justify-between">
                  <span>Total ({filteredRows.length} records)</span>
                  <span className="font-mono">{fmtInr(totals.total)}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-3 font-mono text-[10px] font-semibold">
                  <span>Taxable {fmtInr(totals.taxableValue)}</span>
                  <span>CGST {fmtInr(totals.cgst)}</span>
                  <span>SGST {fmtInr(totals.sgst)}</span>
                  {hasIgst && <span>IGST {fmtInr(totals.igst)}</span>}
                </div>
              </div>
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                <span>Rows:</span>
                <SearchableSelect
                  value={String(pageSize)}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPageSize(v === 'ALL' ? 'ALL' : Number(v));
                    setPage(1);
                  }}
                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  {PAGE_SIZES.map((sz) => (
                    <option key={String(sz)} value={String(sz)}>{sz === 'ALL' ? 'All' : sz}</option>
                  ))}
                </SearchableSelect>
                <span>
                  Page <strong className="text-slate-800 dark:text-slate-100">{safePage}</strong> of{' '}
                  <strong className="text-slate-800 dark:text-slate-100">{totalPages}</strong>
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        ) : (
          /* Zero-Overflow Summary Reports (Month Wise / GST Wise / Customer|Vendor Wise) */
          <>
            <div className="hidden md:block">
              <table className="w-full table-fixed border-collapse text-xs">
                <thead>
                  <tr className="bg-[#1B365D] text-white dark:bg-slate-800">
                    <th className="w-[26%] px-3 py-2.5 text-left font-bold cursor-pointer select-none" onClick={() => handleSummarySort('label')}>
                      {dimLabel} <SortIcon active={summarySort.key === 'label'} dir={summarySort.dir} />
                    </th>
                    <th className="w-[7%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('invoices')}>
                      Inv <SortIcon active={summarySort.key === 'invoices'} dir={summarySort.dir} />
                    </th>
                    <th className="w-[7%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('creditNotes')}>
                      CN <SortIcon active={summarySort.key === 'creditNotes'} dir={summarySort.dir} />
                    </th>
                    <th className="w-[7%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('debitNotes')}>
                      DN <SortIcon active={summarySort.key === 'debitNotes'} dir={summarySort.dir} />
                    </th>
                    <th className="w-[13%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('taxableValue')}>
                      Taxable Value <SortIcon active={summarySort.key === 'taxableValue'} dir={summarySort.dir} />
                    </th>
                    <th className="w-[10%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('cgst')}>
                      CGST <SortIcon active={summarySort.key === 'cgst'} dir={summarySort.dir} />
                    </th>
                    <th className="w-[10%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('sgst')}>
                      SGST <SortIcon active={summarySort.key === 'sgst'} dir={summarySort.dir} />
                    </th>
                    {hasIgst && (
                      <th className="w-[9%] px-2 py-2.5 text-right font-bold cursor-pointer select-none" onClick={() => handleSummarySort('igst')}>
                        IGST <SortIcon active={summarySort.key === 'igst'} dir={summarySort.dir} />
                      </th>
                    )}
                    <th className={`${hasIgst ? 'w-[11%]' : 'w-[20%]'} px-3 py-2.5 text-right font-bold cursor-pointer select-none`} onClick={() => handleSummarySort('total')}>
                      Total <SortIcon active={summarySort.key === 'total'} dir={summarySort.dir} />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {summaryRows.map((sr, idx) => {
                    const share = Math.min(100, Math.round((Math.abs(sr.total) / maxSummaryTotal) * 100));
                    return (
                      <tr
                        key={sr.key}
                        onClick={() => handleDrillDown(sr)}
                        className={`cursor-pointer transition-colors ${
                          idx % 2 === 1
                            ? 'bg-slate-50/60 hover:bg-blue-50/60 dark:bg-slate-800/30 dark:hover:bg-slate-800/70'
                            : 'bg-white hover:bg-blue-50/60 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                        }`}
                        title="Click to drill down into matching invoices"
                      >
                        <td className="px-3 py-2.5 min-w-0">
                          <div className="truncate font-semibold text-slate-800 dark:text-slate-100">{sr.label}</div>
                          <div className="mt-1 h-1 w-full max-w-[180px] overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full transition-all duration-300"
                              style={{ width: `${share}%`, backgroundColor: moduleMeta.accentHex }}
                            />
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{sr.invoices}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400">{sr.creditNotes}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-purple-600 dark:text-purple-400">{sr.debitNotes}</td>
                        <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(sr.taxableValue)}</td>
                        <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(sr.cgst)}</td>
                        <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(sr.sgst)}</td>
                        {hasIgst && (
                          <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums text-violet-700 dark:text-violet-300">
                            {fmtInr(sr.igst)}
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right font-mono text-[11.5px] font-extrabold tabular-nums text-[#1B365D] dark:text-white">
                          {fmtInr(sr.total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#1B365D]/30 bg-[#DBEAFE] font-bold text-[#1B365D] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                    <td className="px-3 py-2.5">Total ({summaryRows.length} groups)</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{totals.invoices}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{totals.creditNotes}</td>
                    <td className="px-2 py-2.5 text-right tabular-nums">{totals.debitNotes}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(totals.taxableValue)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(totals.cgst)}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(totals.sgst)}</td>
                    {hasIgst && (
                      <td className="px-2 py-2.5 text-right font-mono text-[11px] tabular-nums">{fmtInr(totals.igst)}</td>
                    )}
                    <td className="px-3 py-2.5 text-right font-mono text-[11.5px] tabular-nums">{fmtInr(viewTab === 'gst' ? gstWiseTotal : totals.total)}</td>
                  </tr>
                </tfoot>
              </table>
              {viewTab === 'gst' && (hasMultiRateRows || Math.abs(gstRoundOffDiff) >= 0.01) && (
                <div className="border-t border-slate-100 bg-slate-50/70 px-3 py-2 text-[10.5px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  {hasMultiRateRows && (
                    <span>
                      Multi-rate invoices are split across each applicable GST slab (e.g. 5% and 18%). Total Inv/CN/DN counts show unique documents.
                    </span>
                  )}
                  {Math.abs(gstRoundOffDiff) >= 0.01 && (
                    <span className={hasMultiRateRows ? 'ml-2' : ''}>
                      Round-off adjustment: <strong className="font-mono text-slate-700 dark:text-slate-200">{fmtInr(gstRoundOffDiff)}</strong> (Invoice Grand Total: <strong className="font-mono text-[#1B365D] dark:text-[#FFE082]">{fmtInr(totals.total)}</strong>).
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Mobile Summary Cards */}
            <div className="divide-y divide-slate-200 dark:divide-slate-800 md:hidden">
              {summaryRows.map((sr) => (
                <div
                  key={sr.key}
                  onClick={() => handleDrillDown(sr)}
                  className="p-3 cursor-pointer active:bg-slate-50 dark:active:bg-slate-800/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">{sr.label}</span>
                    <span className="font-mono text-xs font-extrabold text-[#1B365D] dark:text-white">{fmtInr(sr.total)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2.5 text-[10px] text-slate-500 dark:text-slate-400">
                    <span>Inv: <strong>{sr.invoices}</strong></span>
                    <span>CN: <strong>{sr.creditNotes}</strong></span>
                    <span>DN: <strong>{sr.debitNotes}</strong></span>
                    <span className="font-mono">Taxable {fmtInr(sr.taxableValue)}</span>
                    <span className="font-mono">CGST {fmtInr(sr.cgst)}</span>
                    <span className="font-mono">SGST {fmtInr(sr.sgst)}</span>
                    {hasIgst && <span className="font-mono text-violet-600">IGST {fmtInr(sr.igst)}</span>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Footer note */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-400 dark:text-slate-500">
        <span>
          Live PostgreSQL data · {moduleMeta.label} · {periodLabel} · Click any row for full invoice details
        </span>
        <span>
          Export Excel &amp; Export PDF download the complete GSTR register (Asia/Kolkata).
        </span>
      </div>
    </div>
  );
}
