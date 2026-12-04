import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  FlaskConical,
  ClipboardList,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Activity,
  CheckCircle2,
  Clock,
  Archive,
  Package,
  ShieldCheck,
  Layers,
  Eye,
  Calendar,
  Search,
  BarChart3,
  Plus,
  RotateCcw,
  Tag
} from 'lucide-react';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Pagination } from '@/components/ui/Pagination';
import useAuthStore from '@/app/store/authStore';
import FioriCard from '../components/FioriCard';
import FioriStatusPill from '../components/FioriStatusPill';
import AttentionStrip from '../components/AttentionStrip';

const TT = {
  contentStyle: { background: '#0f172a', border: '1px solid #334155', borderRadius: 10, fontSize: 12 },
  itemStyle: { color: '#e2e8f0' },
  labelStyle: { color: '#94a3b8', fontWeight: 700 }
};

const PERIOD_OPTIONS = [
  { id: 'all_time', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7D' },
  { id: '30d', label: '30D' },
  { id: 'this_month', label: 'This Month' },
  { id: 'custom', label: 'Custom' }
];

const PIE_DECISION_COLORS = ['#10B981', '#EF4444', '#F59E0B'];
const PIE_GRN_COLORS = ['#4F46E5', '#0EA5E9', '#F59E0B'];

const CATEGORY_COLORS = {
  REAGENT: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20',
  CHEMICAL: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20',
  CONSUMABLE: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20',
  EQUIPMENT: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20',
  GLASSWARE: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20',
  SAFETY: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20'
};

function safeFormatDate(dateVal, fmt = 'dd MMM yyyy') {
  if (!dateVal) return 'N/A';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return 'N/A';
    return format(d, fmt);
  } catch {
    return 'N/A';
  }
}

function KpiTile({ title, value, sub, extraSub, pill, icon: Icon, accent = '#4f46e5', loading, onClick }) {
  return (
    <div
      onClick={onClick}
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 sm:p-3.5 shadow-2xs transition-all flex flex-col justify-between min-w-0 relative overflow-hidden ${
        onClick ? 'cursor-pointer hover:border-[#0A6ED1] dark:hover:border-blue-500 hover:shadow-sm' : ''
      }`}
    >
      <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: accent }} />
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
          {title}
        </span>
        <div className="p-1.5 rounded-lg shrink-0" style={{ background: `${accent}18` }}>
          <Icon className="w-3.5 h-3.5" style={{ color: accent }} />
        </div>
      </div>
      <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
        {loading ? <span className="inline-block h-6 w-20 bg-slate-100 dark:bg-slate-800 animate-pulse rounded" /> : value}
      </div>
      <div className="mt-1.5 space-y-1">
        {sub && <div className="text-[10.5px] font-medium text-slate-600 dark:text-slate-300 truncate">{sub}</div>}
        {extraSub && <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 truncate">{extraSub}</div>}
        {pill && (
          <div className="pt-0.5">
            <FioriStatusPill status={pill.text} type={pill.type} size="xs" />
          </div>
        )}
      </div>
    </div>
  );
}

export default function LabDashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const role = String(user?.role || '').toUpperCase();
  const canOpenLabCategories = role === 'MAIN_MASTER' || role === 'LAB_ASSISTANT';
  const standardsRoute = canOpenLabCategories ? '/lab/rm-lab-category' : '/lab/results';

  const [period, setPeriod] = useState('all_time');
  const [customRange, setCustomRange] = useState({ startDate: '', endDate: '' });

  // Interactive section states
  const [chartMode, setChartMode] = useState('monthly'); // 'monthly' | 'expiry' | 'categories'
  const [pieMode, setPieMode] = useState('decisions'); // 'decisions' | 'grn'
  const [watchlistTab, setWatchlistTab] = useState('expiry'); // 'expiry' | 'rm' | 'production'
  const [standardsSearch, setStandardsSearch] = useState('');
  const [rightCardTab, setRightCardTab] = useState('standards'); // 'standards' | 'reagents'
  const [ledgerTab, setLedgerTab] = useState('items'); // 'items' | 'rm' | 'grn' | 'production' | 'usage'
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Pagination states (5 rows per page cleanly across all devices)
  const [watchlistPage, setWatchlistPage] = useState(1);
  const [standardsPage, setStandardsPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);

  const fetchLabData = useCallback(async () => {
    const params = new URLSearchParams({ period, _t: String(Date.now()) });
    if (period === 'custom' && customRange.startDate) params.set('startDate', customRange.startDate);
    if (period === 'custom' && customRange.endDate) params.set('endDate', customRange.endDate);
    const res = await api.get(`/dashboard/lab?${params.toString()}`, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
    });
    return res.data;
  }, [period, customRange.startDate, customRange.endDate]);

  const {
    data: dashData,
    isLoading,
    isFetching,
    error,
    dataUpdatedAt,
    refetch
  } = useQuery({
    queryKey: ['lab-dashboard-data', period, customRange.startDate, customRange.endDate],
    queryFn: fetchLabData,
    enabled: !(period === 'custom' && !customRange.startDate && !customRange.endDate),
    refetchInterval: 20000,
    refetchOnWindowFocus: true
  });

  // Auto-select Pending RM tab if there are pending RM GRNs awaiting test, otherwise Expiry Watchlist
  useEffect(() => {
    const rmPend = dashData?.pendingTests?.rm?.length || 0;
    const expCnt = dashData?.rmLotExpiry?.watchlist?.length || 0;
    if (rmPend > 0 && expCnt === 0) {
      setWatchlistTab('rm');
    }
  }, [dashData?.pendingTests?.rm?.length, dashData?.rmLotExpiry?.watchlist?.length]);

  useEffect(() => {
    setWatchlistPage(1);
  }, [watchlistTab, period]);

  useEffect(() => {
    setStandardsPage(1);
  }, [standardsSearch, rightCardTab]);

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerTab, ledgerSearch, period]);

  const d = dashData || {};
  const inv = d.inventoryStats || {};
  const pending = d.pendingTests || { rm: [], production: [] };
  const testStats = d.testStats || { rm: {}, production: {} };
  const grnSummary = d.grnSummary || {};
  const rmLotExpiry = d.rmLotExpiry || { watchlist: [] };
  const fgLotStats = d.fgLotStats || {};
  const rmLabCategories = useMemo(() => (Array.isArray(d.rmLabCategories) ? d.rmLabCategories : []), [d.rmLabCategories]);
  const testedItemsLedger = useMemo(() => (Array.isArray(d.testedItemsLedger) ? d.testedItemsLedger : []), [d.testedItemsLedger]);
  const recentRmResults = useMemo(() => (Array.isArray(d.recentRmResults) ? d.recentRmResults : []), [d.recentRmResults]);
  const recentProdResults = useMemo(() => (Array.isArray(d.recentProdResults) ? d.recentProdResults : []), [d.recentProdResults]);
  const recentGrnReceipts = useMemo(() => (Array.isArray(d.recentGrnReceipts) ? d.recentGrnReceipts : []), [d.recentGrnReceipts]);
  const recentUsages = useMemo(() => (Array.isArray(d.recentUsages) ? d.recentUsages : []), [d.recentUsages]);
  const lowStockLabItems = useMemo(() => (Array.isArray(d.lowStockLabItems) ? d.lowStockLabItems : []), [d.lowStockLabItems]);

  const pendingRmCount = pending.rm?.length || 0;
  const pendingProdCount = pending.production?.length || 0;
  const totalPendingCount = pendingRmCount + pendingProdCount;

  const rmApproved = Number(testStats.rm?.approved || 0);
  const rmRejected = Number(testStats.rm?.rejected || 0);
  const rmResample = Number(testStats.rm?.resample || 0);
  const prodPassed = Number(testStats.production?.passed || 0);
  const prodFailed = Number(testStats.production?.failed || 0);
  const totalLabApproved = rmApproved + prodPassed;
  const totalLabRejected = rmRejected + prodFailed;
  const totalEvaluated = totalLabApproved + totalLabRejected + rmResample;
  const qcPassRate = totalEvaluated > 0 ? ((totalLabApproved / totalEvaluated) * 100).toFixed(1) : '100.0';

  const itemsTested = Number(testStats.rm?.itemsTested || testedItemsLedger.length || 0);
  const itemsPassed = Number(testStats.rm?.itemsPassed || 0);

  // Comparative chart dataset
  const comparativeChart = useMemo(() => {
    if (chartMode === 'expiry') {
      const buckets = Array.isArray(d.lotHealthComparison) ? d.lotHealthComparison : [];
      return {
        title: 'RM Lot Shelf-Life Health Comparison (98 Inventory Lots)',
        data: buckets,
        xKey: 'bucket',
        bars: [{ key: 'count', name: 'RM Stock Lots', color: '#4f46e5' }],
        useCellColors: true
      };
    }
    if (chartMode === 'categories') {
      const cats = rmLabCategories.slice(0, 10).map((c) => ({
        name: String(c.name || '').replace(/ RM$/i, ''),
        testsCount: Array.isArray(c.labTests) ? c.labTests.length : 0
      }));
      return {
        title: 'Configured Lab Test Parameters by RM Category',
        data: cats,
        xKey: 'name',
        bars: [{ key: 'testsCount', name: 'Configured Lab Checks', color: '#8b5cf6' }],
        useCellColors: false
      };
    }
    // Default: 'monthly'
    const monthly = Array.isArray(d.monthlyTestingVolume) ? d.monthlyTestingVolume : [];
    return {
      title: 'Comparative Monthly Testing Activity — GRN Inspections vs RM Items vs Batch QC',
      data: monthly,
      xKey: 'month',
      bars: [
        { key: 'GRN Inspections', name: 'GRN Inspections', color: '#4f46e5' },
        { key: 'Tested RM Items', name: 'Tested RM Materials', color: '#10b981' },
        { key: 'Batch QC Tests', name: 'Batch QC Tests', color: '#f59e0b' }
      ],
      line: { key: 'total', name: 'Total Evaluations', color: '#0ea5e9' },
      useCellColors: false
    };
  }, [chartMode, d.monthlyTestingVolume, d.lotHealthComparison, rmLabCategories]);

  // Pie / Donut dataset
  const pieConfig = useMemo(() => {
    if (pieMode === 'grn') {
      const items = [
        { name: 'Lab Tested GRNs', value: Number(grnSummary.testedGrns || 0) },
        { name: 'Lab Exempt GRNs', value: Number(grnSummary.exemptGrns || 0) },
        { name: 'Pending Lab GRNs', value: Number(grnSummary.pendingLabGrns || 0) }
      ].filter((x) => x.value > 0);
      return {
        title: 'GRN Intake Clearance Coverage',
        centerCount: Number(grnSummary.totalGrns || 0),
        centerLabel: 'Total GRNs',
        colors: PIE_GRN_COLORS,
        data: items
      };
    }
    const items = [
      { name: 'Approved / Passed', value: totalLabApproved },
      { name: 'Rejected / Failed', value: totalLabRejected },
      { name: 'Re-sample Needed', value: rmResample }
    ].filter((x) => x.value > 0);
    return {
      title: 'Quality Decisions Breakdown',
      centerCount: totalEvaluated,
      centerLabel: 'Evaluated',
      colors: PIE_DECISION_COLORS,
      data: items
    };
  }, [pieMode, grnSummary, totalLabApproved, totalLabRejected, rmResample, totalEvaluated]);

  // Watchlist Pagination (5 rows per page)
  const activeWatchlistRows = useMemo(() => {
    if (watchlistTab === 'rm') return pending.rm || [];
    if (watchlistTab === 'production') return pending.production || [];
    return rmLotExpiry.watchlist || [];
  }, [watchlistTab, pending.rm, pending.production, rmLotExpiry.watchlist]);

  const watchlistTotalPages = Math.max(1, Math.ceil(activeWatchlistRows.length / 5));
  const safeWatchlistPage = Math.min(watchlistPage, watchlistTotalPages);
  const paginatedWatchlist = useMemo(() => {
    const start = (safeWatchlistPage - 1) * 5;
    return activeWatchlistRows.slice(start, start + 5);
  }, [activeWatchlistRows, safeWatchlistPage]);

  // Standards / Reagents Filter & Pagination (4 per page)
  const filteredStandards = useMemo(() => {
    if (!standardsSearch.trim()) return rmLabCategories;
    const q = standardsSearch.toLowerCase().trim();
    return rmLabCategories.filter((c) =>
      String(c.name || '').toLowerCase().includes(q) ||
      String(c.rmExamples || '').toLowerCase().includes(q) ||
      (Array.isArray(c.labTests) && c.labTests.some((t) => String(t).toLowerCase().includes(q)))
    );
  }, [rmLabCategories, standardsSearch]);

  const standardsTotalPages = Math.max(1, Math.ceil(filteredStandards.length / 4));
  const safeStandardsPage = Math.min(standardsPage, standardsTotalPages);
  const paginatedStandards = useMemo(() => {
    const start = (safeStandardsPage - 1) * 4;
    return filteredStandards.slice(start, start + 4);
  }, [filteredStandards, safeStandardsPage]);

  // Complete Ledger Filter & Pagination (5 rows per page)
  const filteredLedgerRows = useMemo(() => {
    const q = ledgerSearch.toLowerCase().trim();
    if (ledgerTab === 'items') {
      if (!q) return testedItemsLedger;
      return testedItemsLedger.filter((r) =>
        String(r.rmName || '').toLowerCase().includes(q) ||
        String(r.grnRef || '').toLowerCase().includes(q) ||
        String(r.supplierName || '').toLowerCase().includes(q) ||
        String(r.testerName || '').toLowerCase().includes(q)
      );
    }
    if (ledgerTab === 'rm') {
      if (!q) return recentRmResults;
      return recentRmResults.filter((r) =>
        String(r.grn?.referenceNo || '').toLowerCase().includes(q) ||
        String(r.materialSummary || '').toLowerCase().includes(q) ||
        String(r.grn?.po?.supplier?.name || '').toLowerCase().includes(q)
      );
    }
    if (ledgerTab === 'grn') {
      if (!q) return recentGrnReceipts;
      return recentGrnReceipts.filter((g) =>
        String(g.referenceNo || '').toLowerCase().includes(q) ||
        String(g.materialName || '').toLowerCase().includes(q) ||
        String(g.supplierName || '').toLowerCase().includes(q)
      );
    }
    if (ledgerTab === 'production') {
      if (!q) return recentProdResults;
      return recentProdResults.filter((t) =>
        String(t.batch?.referenceNo || '').toLowerCase().includes(q) ||
        String(t.batch?.product?.name || '').toLowerCase().includes(q)
      );
    }
    // usage
    if (!q) return recentUsages;
    return recentUsages.filter((u) =>
      String(u.labItem?.name || '').toLowerCase().includes(q) ||
      String(u.user?.name || '').toLowerCase().includes(q)
    );
  }, [ledgerTab, ledgerSearch, testedItemsLedger, recentRmResults, recentGrnReceipts, recentProdResults, recentUsages]);

  const ledgerTotalPages = Math.max(1, Math.ceil(filteredLedgerRows.length / 5));
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const paginatedLedger = useMemo(() => {
    const start = (safeLedgerPage - 1) * 5;
    return filteredLedgerRows.slice(start, start + 5);
  }, [filteredLedgerRows, safeLedgerPage]);

  if (isLoading && !dashData) {
    return (
      <div className="min-h-screen w-full max-w-full bg-[#F3F5F7] dark:bg-slate-950 p-2.5 sm:p-4 md:p-5 lg:p-6 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <Skeleton key={n} className="h-24 rounded-lg w-full" />
          ))}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Skeleton key={n} className="h-24 rounded-lg w-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <Skeleton className="h-80 rounded-lg lg:col-span-7" />
          <Skeleton className="h-80 rounded-lg lg:col-span-5" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#F3F5F7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors p-2.5 sm:p-4 md:p-5 lg:p-6 space-y-3 sm:space-y-3.5">
      {/* ── 1. PROMINENT LAB & QUALITY SUMMARY STRIP (4 BALANCED CARDS MATCHING /dashboard) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3" aria-label="Lab & Quality Summary Overview">
        {/* Card 1: RM Quality Testing & Evaluations */}
        <div
          onClick={() => navigate('/lab/results')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Complete RM Lab Test Results"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                RM Lab Inspections &amp; Pass Rate
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-emerald-700 dark:text-emerald-300 truncate">
                {itemsTested}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">
                  RM Items ({totalEvaluated} GRNs)
                </span>
              </div>
              <div className="text-[10.5px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5 truncate">
                Pass Rate: <strong>{qcPassRate}%</strong> • {itemsPassed} Passed / {Number(testStats.rm?.itemsFailed || 0)} Failed
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 2: RM Lot Shelf-Life & Expiry Radar */}
        <div
          onClick={() => navigate('/rm/stock/expiry')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-rose-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open RM Expiry & Shelf-Life Monitor"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950 dark:text-rose-300 shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                RM Shelf-Life &amp; Expiry Radar
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {rmLotExpiry.activeLots || 0}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">Active RM Lots</span>
              </div>
              <div className="text-[10.5px] font-semibold mt-0.5 truncate">
                <strong className="text-rose-600 dark:text-rose-400">{rmLotExpiry.expiredCount || 0} Expired</strong> •{' '}
                <strong className="text-amber-600 dark:text-amber-400">{rmLotExpiry.expiring30dCount || 0} &le;30d</strong> •{' '}
                <span className="text-slate-500">{fgLotStats.activeLots || 0} FG Lots</span>
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-rose-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 3: GRN Receipts & Pending QC Queue */}
        <div
          onClick={() => navigate(pendingRmCount > 0 ? '/lab/pending' : '/grn/list')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0A6ED1] rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="View GRN Deliveries & Pending Lab Queues"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-blue-50 text-[#0A6ED1] dark:bg-blue-950 dark:text-blue-300 shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                GRN Receipts &amp; Pending Queues
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {grnSummary.totalGrns || 0}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">GRNs</span>{' '}
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  ({totalPendingCount} Pending)
                </span>
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 truncate">
                Tested: <strong className="text-indigo-600">{grnSummary.testedGrns || 0}</strong> • Direct/Exempt: <strong>{grnSummary.exemptGrns || 0}</strong>
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0A6ED1] group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 4: RM Lab Categories & Lab Reagents Stock */}
        <div
          onClick={() => navigate(standardsRoute)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-purple-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open RM Lab Testing Categories & Lab Inventory"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950 dark:text-purple-300 shrink-0">
              <FlaskConical className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Lab Standards &amp; Reagent Stock
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {rmLabCategories.length}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">Standards</span>{' '}
                <span className="text-xs font-bold text-purple-600 dark:text-purple-400">
                  • {inv.totalItems || 0} Items
                </span>
              </div>
              <div className="text-[10.5px] text-purple-700 dark:text-purple-400 font-semibold mt-0.5 truncate">
                Critical Reagents: {(inv.criticalCount || 0) + (inv.expiredCount || 0)} • Low: {inv.lowStockCount || 0}
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>
      </div>

      {/* ── 2. SLIM RESPONSIVE PERIOD FILTER, LIVE REFRESH & QUICK ACTIONS BAR ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 sm:px-3 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <Calendar className="w-3.5 h-3.5 text-[#0A6ED1] shrink-0" />
          <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                  period === opt.id
                    ? 'bg-[#0A6ED1] text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customRange.startDate}
                onChange={(e) => setCustomRange((p) => ({ ...p, startDate: e.target.value }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customRange.endDate}
                onChange={(e) => setCustomRange((p) => ({ ...p, endDate: e.target.value }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => navigate('/lab/pending')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300 border border-violet-200 dark:border-violet-800 text-[11px] font-bold cursor-pointer"
          >
            <Clock className="w-3 h-3" />
            <span>Pending RM ({pendingRmCount})</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/production/qc-queue')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold cursor-pointer"
          >
            <Layers className="w-3 h-3" />
            <span>Batch QC ({pendingProdCount})</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/lab-inventory/use')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0A6ED1] hover:bg-blue-700 text-white text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Reagent</span>
          </button>

          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Reload & check live lab database"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0A6ED1] ${isFetching ? 'animate-spin' : ''}`} />
            <span>{isFetching ? 'Checking...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Live Error Banner */}
      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>⚠️ Failed to load lab dashboard data: {error.message}</span>
          <button type="button" onClick={() => refetch()} className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* Period Empty-Data Guard Banner */}
      {!isLoading && !error && !d.hasScopedTests && d.hasAnyData && (
        <div className="p-3 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              No lab test activity in the selected period ({period}), while <strong>{d.allTimeRmTestsCount || 0} GRN lab inspections</strong> and{' '}
              <strong>{rmLotExpiry.activeLots || 0} RM lots</strong> exist across All Time.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPeriod('all_time')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Show All Time</span>
          </button>
        </div>
      )}

      {/* ── 3. ACTIONABLE ATTENTION STRIP ── */}
      {Array.isArray(d.attentionItems) && d.attentionItems.length > 0 && (
        <AttentionStrip items={d.attentionItems} />
      )}

      {/* ── 4. 6 OPERATIONAL LAB KPI TILES (GRID 2 -> 3 -> 6 RESPONSIVE) ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <KpiTile
          title="Pending RM GRNs"
          value={pendingRmCount}
          sub={`${grnSummary.totalGrns || 0} Total GRNs Logged`}
          extraSub={`Exempt: ${grnSummary.exemptGrns || 0} • Tested: ${grnSummary.testedGrns || 0}`}
          icon={Clock}
          accent="#7c3aed"
          loading={isLoading}
          onClick={() => navigate('/lab/pending')}
        />
        <KpiTile
          title="Batch QC Queue"
          value={pendingProdCount}
          sub={`${testStats.production?.total || 0} Production Batches`}
          extraSub={`Direct Exempt: ${testStats.production?.exempt || 0}`}
          icon={Layers}
          accent="#4f46e5"
          loading={isLoading}
          onClick={() => navigate('/production/qc-queue')}
        />
        <KpiTile
          title="QC Pass Rate"
          value={`${qcPassRate}%`}
          sub={`${totalLabApproved} Approved • ${totalLabRejected} Rejected`}
          pill={{
            text: Number(qcPassRate) >= 95 ? 'Healthy Quality' : Number(qcPassRate) >= 80 ? 'Monitor' : 'Review Needed',
            type: Number(qcPassRate) >= 95 ? 'good' : Number(qcPassRate) >= 80 ? 'warning' : 'critical'
          }}
          icon={ShieldCheck}
          accent="#10b981"
          loading={isLoading}
          onClick={() => navigate('/lab/results')}
        />
        <KpiTile
          title="Tested RM Materials"
          value={itemsTested}
          sub={`Passed: ${itemsPassed} • Failed: ${Number(testStats.rm?.itemsFailed || 0)}`}
          extraSub={`${totalEvaluated} GRN Lab Evaluations`}
          icon={Activity}
          accent="#0ea5e9"
          loading={isLoading}
          onClick={() => navigate('/lab/results')}
        />
        <KpiTile
          title="Expired RM Lots"
          value={rmLotExpiry.expiredCount || 0}
          sub={`${rmLotExpiry.expiring30dCount || 0} Expiring <= 30 Days`}
          extraSub={`${rmLotExpiry.healthyCount || 0} Safe • ${rmLotExpiry.activeLots || 0} Active`}
          icon={AlertTriangle}
          accent="#ef4444"
          loading={isLoading}
          onClick={() => navigate('/rm/stock/expiry')}
        />
        <KpiTile
          title="RM Lab Standards"
          value={rmLabCategories.length}
          sub={`${inv.totalItems || 0} Lab Reagents Stocked`}
          extraSub={`Reagent Alerts: ${(inv.lowStockCount || 0) + (inv.criticalCount || 0) + (inv.expiredCount || 0)}`}
          icon={FlaskConical}
          accent="#8b5cf6"
          loading={isLoading}
          onClick={() => navigate(standardsRoute)}
        />
      </div>

      {/* ── 5. COMPARATIVE ANALYTICS CHARTS PAIR (7 COLS + 5 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-7 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Comparative Lab & Shelf-Life Analytics"
            title={comparativeChart.title}
            icon={BarChart3}
            redirectRoute="/lab/results"
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'monthly', label: 'Monthly Testing' },
                  { id: 'expiry', label: 'Lot Expiry Health' },
                  { id: 'categories', label: 'Lab Standards' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setChartMode(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      chartMode === tab.id
                        ? 'bg-[#0A6ED1] text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
          >
            {(!comparativeChart.data || comparativeChart.data.length === 0) ? (
              <div className="h-64 sm:h-72 flex items-center justify-center text-xs text-slate-400">
                No chart records available.
              </div>
            ) : (
              <div className="h-64 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={comparativeChart.data} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis
                      dataKey={comparativeChart.xKey}
                      tick={{ fill: '#94a3b8', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                      angle={chartMode === 'categories' ? -15 : 0}
                      height={chartMode === 'categories' ? 40 : 28}
                    />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                    <RechartsTooltip {...TT} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {comparativeChart.bars.map((b) => (
                      <Bar
                        key={b.key}
                        dataKey={b.key}
                        name={b.name}
                        fill={b.color}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                      >
                        {comparativeChart.useCellColors &&
                          comparativeChart.data.map((entry, idx) => (
                            <Cell key={`bar-cell-${idx}`} fill={entry.fill || b.color} />
                          ))}
                      </Bar>
                    ))}
                    {comparativeChart.line && (
                      <Line
                        type="monotone"
                        dataKey={comparativeChart.line.key}
                        name={comparativeChart.line.name}
                        stroke={comparativeChart.line.color}
                        strokeWidth={2.5}
                        dot={{ r: 3.5 }}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </FioriCard>
        </div>

        <div className="lg:col-span-5 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Quality Coverage & Outcomes"
            title={pieConfig.title}
            icon={ShieldCheck}
            redirectRoute="/lab/results"
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'decisions', label: 'Decisions' },
                  { id: 'grn', label: 'GRN Split' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPieMode(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      pieMode === tab.id
                        ? 'bg-[#0A6ED1] text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
          >
            {pieConfig.data.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-12">
                No quality decisions logged in this scope.
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-3 flex-1">
                <div className="w-44 h-44 relative shrink-0 flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieConfig.data}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={46}
                        outerRadius={70}
                        paddingAngle={3}
                      >
                        {pieConfig.data.map((entry, idx) => (
                          <Cell key={`pie-cell-${idx}`} fill={pieConfig.colors[idx % pieConfig.colors.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip {...TT} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute text-center pointer-events-none">
                    <div className="text-xl font-mono font-black text-slate-900 dark:text-white leading-none">
                      {pieConfig.centerCount}
                    </div>
                    <div className="text-[9px] font-bold uppercase text-slate-400 mt-0.5">
                      {pieConfig.centerLabel}
                    </div>
                  </div>
                </div>

                <div className="flex-1 w-full space-y-1.5 text-xs min-w-0">
                  {pieConfig.data.map((item, idx) => {
                    const tot = pieConfig.data.reduce((s, x) => s + Number(x.value || 0), 0) || 1;
                    const pct = ((item.value / tot) * 100).toFixed(1);
                    return (
                      <div key={`pie-leg-${idx}`} className="flex items-center justify-between gap-2 p-2 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                        <span className="flex items-center gap-2 truncate font-semibold text-slate-700 dark:text-slate-200">
                          <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: pieConfig.colors[idx % pieConfig.colors.length] }} />
                          <span className="truncate">{item.name}</span>
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                          {item.value} ({pct}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </FioriCard>
        </div>
      </div>

      {/* ── 6. EXPIRY RADAR & PENDING QUEUES (7 COLS) + LAB STANDARDS & REAGENTS (5 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        {/* Left 7 cols: Expiry Watchlist + Pending RM Tests + Production QC Queue */}
        <div className="lg:col-span-7 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Shelf-Life Alerts & Active Queues"
            title="RM Lot Expiry Radar & Inspection Queues"
            icon={AlertTriangle}
            redirectRoute={watchlistTab === 'expiry' ? '/rm/stock/expiry' : watchlistTab === 'rm' ? '/lab/pending' : '/production/qc-queue'}
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'expiry', label: `Expiry Watch (${rmLotExpiry.watchlist?.length || 0})` },
                  { id: 'rm', label: `Pending RM (${pendingRmCount})` },
                  { id: 'production', label: `Batch QC (${pendingProdCount})` }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setWatchlistTab(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      watchlistTab === tab.id
                        ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
          >
            <div className="flex flex-col justify-between flex-1 gap-3">
              {paginatedWatchlist.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto opacity-70" />
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    {watchlistTab === 'expiry'
                      ? 'No expired or expiring RM stock lots found'
                      : watchlistTab === 'rm'
                      ? 'All RM GRN deliveries have been inspected'
                      : 'No production batches awaiting QC clearance'}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {watchlistTab === 'expiry' &&
                    paginatedWatchlist.map((lot) => (
                      <div
                        key={lot.id}
                        onClick={() => navigate('/rm/stock/expiry')}
                        className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-rose-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer transition-all text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 dark:text-white truncate">{lot.rawMaterialName}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                              {lot.batchNumber}
                            </span>
                            <FioriStatusPill
                              status={lot.severity === 'EXPIRED' ? `Expired (${Math.abs(lot.daysRemaining)}d ago)` : `${lot.daysRemaining}d left`}
                              type={lot.severity === 'EXPIRED' ? 'critical' : 'warning'}
                              size="xs"
                            />
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                            {lot.rmCategory} • Supplier: <strong>{lot.supplierName}</strong>
                            {lot.mfgBatchNo ? ` • Mfg Lot: ${lot.mfgBatchNo}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 font-mono">
                          <div className="text-right">
                            <div className="font-black text-slate-900 dark:text-white">
                              {lot.netQty} <span className="font-sans text-[10px] font-normal text-slate-400">{lot.uom}</span>
                            </div>
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 font-bold">
                              Exp: {safeFormatDate(lot.expiryDate)}
                            </div>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        </div>
                      </div>
                    ))}

                  {watchlistTab === 'rm' &&
                    paginatedWatchlist.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => navigate(`/lab/test/${item.grnId}`)}
                        className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#0A6ED1] flex items-center justify-between gap-2 cursor-pointer transition-all text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 dark:text-white">{item.materialName}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {item.referenceNo}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            {item.itemCount} items • Supplier: <strong>{item.supplierName}</strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10.5px] font-mono text-slate-500">{safeFormatDate(item.createdAt, 'dd MMM, HH:mm')}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#0A6ED1]" />
                        </div>
                      </div>
                    ))}

                  {watchlistTab === 'production' &&
                    paginatedWatchlist.map((b) => (
                      <div
                        key={b.id}
                        onClick={() => navigate('/production/qc-queue', { state: { highlightBatchId: b.id, search: b.batchNumber } })}
                        className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#0A6ED1] flex items-center justify-between gap-2 cursor-pointer transition-all text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 dark:text-white">{b.productName}</span>
                            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                              {b.batchNumber}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-slate-500">
                            Qty: <strong>{Number(b.quantity || 0).toFixed(0)} {b.unit}</strong> • Status: <strong>{b.qcStatus}</strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10.5px] font-mono text-slate-500">{safeFormatDate(b.updatedAt, 'dd MMM')}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#0A6ED1]" />
                        </div>
                      </div>
                    ))}
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <Pagination
                  currentPage={safeWatchlistPage}
                  totalPages={watchlistTotalPages}
                  totalRecords={activeWatchlistRows.length}
                  pageSize={5}
                  onPageChange={(p) => setWatchlistPage(Math.max(1, Math.min(watchlistTotalPages, p)))}
                  className="px-0"
                />
              </div>
            </div>
          </FioriCard>
        </div>

        {/* Right 5 cols: Configured RM Lab Testing Standards & Critical Lab Inventory */}
        <div className="lg:col-span-5 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Standards & Lab Stock"
            title={rightCardTab === 'standards' ? `RM Lab Testing Standards (${rmLabCategories.length})` : 'Lab Inventory & Low Stock'}
            icon={Tag}
            redirectRoute={rightCardTab === 'standards' ? standardsRoute : '/lab-inventory/list'}
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'standards', label: `Standards (${rmLabCategories.length})` },
                  { id: 'reagents', label: `Reagents (${inv.totalItems || 0})` }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRightCardTab(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      rightCardTab === tab.id
                        ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            }
          >
            {rightCardTab === 'standards' ? (
              <div className="flex flex-col justify-between flex-1 gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={standardsSearch}
                    onChange={(e) => setStandardsSearch(e.target.value)}
                    placeholder="Filter standard, test param (pH, Fat, Brix)..."
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-hidden focus:ring-1 focus:ring-[#0A6ED1]"
                  />
                </div>

                <div className="space-y-2 flex-1">
                  {paginatedStandards.map((cat) => (
                    <div
                      key={cat.id}
                      onClick={() => navigate(standardsRoute)}
                      className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-purple-400 cursor-pointer transition-all"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">{cat.name}</span>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                          {Array.isArray(cat.labTests) ? cat.labTests.length : 0} checks
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {(Array.isArray(cat.labTests) ? cat.labTests : []).slice(0, 5).map((testName, ti) => (
                          <span
                            key={ti}
                            className="px-1.5 py-0.2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300"
                          >
                            {testName}
                          </span>
                        ))}
                      </div>
                      {cat.acceptableResults && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-1 truncate">
                          Spec: {cat.acceptableResults}
                        </div>
                      )}
                    </div>
                  ))}
                  {filteredStandards.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-400">No matching lab standards.</div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Pagination
                    currentPage={safeStandardsPage}
                    totalPages={standardsTotalPages}
                    totalRecords={filteredStandards.length}
                    pageSize={4}
                    onPageChange={(p) => setStandardsPage(Math.max(1, Math.min(standardsTotalPages, p)))}
                    className="px-0"
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-col justify-between flex-1 gap-3">
                <div className="space-y-2 max-h-[310px] overflow-y-auto pr-1">
                  {lowStockLabItems.length === 0 ? (
                    <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                      <Package className="w-8 h-8 text-slate-300 mx-auto" />
                      <div className="text-xs font-bold text-slate-500">
                        {inv.totalItems === 0 ? 'No lab reagents stocked in Lab Inventory yet' : 'All lab reagent stock levels sufficient'}
                      </div>
                    </div>
                  ) : (
                    lowStockLabItems.map((item) => {
                      const isExpired = item.expiryDate && new Date(item.expiryDate) <= new Date();
                      const stock = Number(item.currentStock || 0);
                      return (
                        <div
                          key={item.id}
                          onClick={() => navigate('/lab-inventory/list', { state: { search: item.name } })}
                          className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-amber-400 flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-800 dark:text-slate-200 truncate">{item.name}</div>
                            <span className={`inline-block mt-1 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${CATEGORY_COLORS[item.itemCategory] || ''}`}>
                              {item.itemCategory}
                            </span>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {stock} <span className="font-sans text-[10px] text-slate-400">{item.uom}</span>
                            </div>
                            <FioriStatusPill
                              status={isExpired ? 'Expired' : stock <= 0 ? 'Critical' : 'Low Stock'}
                              type={isExpired || stock <= 0 ? 'critical' : 'warning'}
                              size="xs"
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate('/lab-inventory/list')}
                    className="text-xs font-bold h-8"
                  >
                    Manage Inventory
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => navigate('/lab-inventory/use')}
                    className="bg-[#0A6ED1] hover:bg-blue-700 text-white text-xs font-bold h-8"
                  >
                    Log Reagent Usage
                  </Button>
                </div>
              </div>
            )}
          </FioriCard>
        </div>
      </div>

      {/* ── 7. COMPLETE LAB INSPECTIONS, TESTED MATERIALS & GRN LEDGER (5 ROWS/PAGE + PAGINATION) ── */}
      <FioriCard
        eyebrow="Complete Lab Quality Audit Registry"
        title={`Quality Inspections, Tested RM Lots & GRN Clearance (${filteredLedgerRows.length})`}
        icon={Activity}
        redirectRoute={ledgerTab === 'grn' ? '/grn/list' : '/lab/results'}
        updatedAt={dataUpdatedAt}
        stretch={false}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {[
                { id: 'items', label: `Tested Materials (${testedItemsLedger.length})` },
                { id: 'rm', label: `GRN Tests (${recentRmResults.length})` },
                { id: 'grn', label: `All GRNs (${recentGrnReceipts.length})` },
                { id: 'production', label: `Batch QC (${recentProdResults.length})` },
                { id: 'usage', label: `Reagents (${recentUsages.length})` }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLedgerTab(tab.id)}
                  className={`px-2 sm:px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer ${
                    ledgerTab === tab.id
                      ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-40 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search material, GRN, supplier..."
                className="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-hidden focus:ring-1 focus:ring-[#0A6ED1]"
              />
            </div>
          </div>
        }
        footerContent={
          <button
            type="button"
            onClick={() => navigate('/lab/results')}
            className="text-[11px] font-bold text-[#0A6ED1] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Open Full Lab Results Archive</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        }
      >
        {/* Mobile Stacked Cards (< md) */}
        <div className="md:hidden space-y-2.5">
          {paginatedLedger.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No records match the selected view.</div>
          ) : (
            paginatedLedger.map((row, idx) => (
              <div
                key={`mob-lab-${row.id || idx}`}
                onClick={() => {
                  if (ledgerTab === 'items' && row.grnId) navigate(`/lab/test/${row.grnId}`);
                  else if (ledgerTab === 'rm' && row.grnId) navigate(`/lab/test/${row.grnId}`);
                  else if (ledgerTab === 'grn' && row.id) navigate(`/grn/view/${row.id}`);
                  else if (ledgerTab === 'production') navigate('/production/qc-queue');
                }}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5 text-xs cursor-pointer"
              >
                {ledgerTab === 'items' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white truncate">{row.rmName}</span>
                      <FioriStatusPill status={row.passed ? 'PASSED' : 'FAILED'} type={row.passed ? 'good' : 'critical'} size="xs" />
                    </div>
                    <div className="text-[11px] font-mono text-[#0A6ED1]">{row.grnRef} • {row.testerName}</div>
                    <div className="text-[10.5px] text-slate-500">Supplier: {row.supplierName} • Exp: {safeFormatDate(row.expiryDate)}</div>
                  </>
                )}
                {ledgerTab === 'rm' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.grn?.referenceNo || '—'}</span>
                      <FioriStatusPill
                        status={row.overallDecision || 'NEED_SAMPLE'}
                        type={row.overallDecision === 'APPROVED' ? 'good' : row.overallDecision === 'REJECTED' ? 'critical' : 'warning'}
                        size="xs"
                      />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.materialSummary}</div>
                    <div className="text-[10.5px] text-slate-500">
                      Tested by {row.tester?.name || '—'} • {safeFormatDate(row.createdAt, 'dd MMM yyyy')}
                    </div>
                  </>
                )}
                {ledgerTab === 'grn' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.referenceNo}</span>
                      <FioriStatusPill status={row.isExempt ? 'EXEMPT' : row.status} type={row.isExempt ? 'neutral' : 'good'} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.materialName} ({row.itemCount} items)</div>
                    <div className="text-[10.5px] text-slate-500">
                      {row.supplierName} • {safeFormatDate(row.receivedDate)}
                    </div>
                  </>
                )}
                {ledgerTab === 'production' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.batch?.referenceNo || '—'}</span>
                      <FioriStatusPill status={row.result} type={String(row.result).toLowerCase() === 'pass' ? 'good' : 'critical'} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.batch?.product?.name || '—'}</div>
                  </>
                )}
                {ledgerTab === 'usage' && (
                  <>
                    <div className="font-bold text-slate-900 dark:text-white">{row.labItem?.name || '—'}</div>
                    <div className="text-[11px] font-mono">{row.quantityUsed} {row.labItem?.uom} • {row.user?.name || '—'}</div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        {/* Tablet & Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                {ledgerTab === 'items' && (
                  <>
                    <th className="py-1.5 px-2.5">Material Name</th>
                    <th className="py-1.5 px-2.5">GRN Ref</th>
                    <th className="py-1.5 px-2.5">Supplier</th>
                    <th className="py-1.5 px-2.5">Tested By</th>
                    <th className="py-1.5 px-2.5">Expiry Date</th>
                    <th className="py-1.5 px-2.5 text-center">Decision</th>
                    <th className="py-1.5 px-2.5">Tested On</th>
                    <th className="py-1.5 px-2.5 text-right">Action</th>
                  </>
                )}
                {ledgerTab === 'rm' && (
                  <>
                    <th className="py-1.5 px-2.5">GRN Reference</th>
                    <th className="py-1.5 px-2.5">Materials Inspected</th>
                    <th className="py-1.5 px-2.5">Supplier</th>
                    <th className="py-1.5 px-2.5">Tested By</th>
                    <th className="py-1.5 px-2.5 text-center">Decision</th>
                    <th className="py-1.5 px-2.5">Tested Date</th>
                    <th className="py-1.5 px-2.5 text-right">Action</th>
                  </>
                )}
                {ledgerTab === 'grn' && (
                  <>
                    <th className="py-1.5 px-2.5">GRN Ref</th>
                    <th className="py-1.5 px-2.5">Material / PO Scope</th>
                    <th className="py-1.5 px-2.5">Supplier</th>
                    <th className="py-1.5 px-2.5 text-center">Items</th>
                    <th className="py-1.5 px-2.5 text-center">Lab Mode</th>
                    <th className="py-1.5 px-2.5 text-center">Status</th>
                    <th className="py-1.5 px-2.5">Received Date</th>
                    <th className="py-1.5 px-2.5 text-right">Action</th>
                  </>
                )}
                {ledgerTab === 'production' && (
                  <>
                    <th className="py-1.5 px-2.5">Batch Ref</th>
                    <th className="py-1.5 px-2.5">Product</th>
                    <th className="py-1.5 px-2.5">Action Type</th>
                    <th className="py-1.5 px-2.5">Tested By</th>
                    <th className="py-1.5 px-2.5 text-center">Result</th>
                    <th className="py-1.5 px-2.5">Expiry Date</th>
                    <th className="py-1.5 px-2.5 text-right">Action</th>
                  </>
                )}
                {ledgerTab === 'usage' && (
                  <>
                    <th className="py-1.5 px-2.5">Reagent Used</th>
                    <th className="py-1.5 px-2.5">Qty Consumed</th>
                    <th className="py-1.5 px-2.5">Linked Inspection</th>
                    <th className="py-1.5 px-2.5">Logged By</th>
                    <th className="py-1.5 px-2.5">Usage Date</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-[11px]">
              {paginatedLedger.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-400">
                    No records match the current view or filter.
                  </td>
                </tr>
              ) : (
                paginatedLedger.map((row, idx) => {
                  if (ledgerTab === 'items') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white">{row.rmName}</td>
                        <td className="py-1.5 px-2.5 font-mono font-bold text-[#0A6ED1] dark:text-blue-400">{row.grnRef}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">{row.supplierName}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{row.testerName}</td>
                        <td className="py-1.5 px-2.5 font-mono text-slate-600 dark:text-slate-300">{safeFormatDate(row.expiryDate)}</td>
                        <td className="py-1.5 px-2.5 text-center">
                          <FioriStatusPill status={row.passed ? 'PASSED' : 'FAILED'} type={row.passed ? 'good' : 'critical'} size="xs" />
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-slate-500">{safeFormatDate(row.testedAt, 'dd MMM yyyy')}</td>
                        <td className="py-1.5 px-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(`/lab/test/${row.grnId}`)}
                            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 hover:text-[#0A6ED1] cursor-pointer"
                            title="Inspect GRN Lab Details"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }
                  if (ledgerTab === 'rm') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-1.5 px-2.5 font-mono font-black text-[#0A6ED1] dark:text-blue-400">{row.grn?.referenceNo || '—'}</td>
                        <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white max-w-[240px] truncate" title={(row.materials || []).join(', ')}>
                          {row.materialSummary}
                        </td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">{row.grn?.po?.supplier?.name || '—'}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{row.tester?.name || '—'}</td>
                        <td className="py-1.5 px-2.5 text-center">
                          <FioriStatusPill
                            status={row.overallDecision || 'NEED_SAMPLE'}
                            type={row.overallDecision === 'APPROVED' ? 'good' : row.overallDecision === 'REJECTED' ? 'critical' : 'warning'}
                            size="xs"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-slate-500">{safeFormatDate(row.createdAt, 'dd MMM yyyy, HH:mm')}</td>
                        <td className="py-1.5 px-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(`/lab/test/${row.grnId}`)}
                            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 hover:text-[#0A6ED1] cursor-pointer"
                            title="Open Lab Test Record"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }
                  if (ledgerTab === 'grn') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-1.5 px-2.5 font-mono font-black text-[#0A6ED1] dark:text-blue-400">{row.referenceNo}</td>
                        <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white max-w-[200px] truncate">{row.materialName}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300 max-w-[180px] truncate">{row.supplierName}</td>
                        <td className="py-1.5 px-2.5 text-center font-mono font-bold">{row.itemCount}</td>
                        <td className="py-1.5 px-2.5 text-center">
                          <FioriStatusPill status={row.isExempt ? 'Exempt' : 'Lab Tested'} type={row.isExempt ? 'neutral' : 'in-progress'} size="xs" />
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <FioriStatusPill status={row.status} type={row.status === 'LAB_APPROVED' ? 'good' : 'warning'} size="xs" />
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-slate-500">{safeFormatDate(row.receivedDate)}</td>
                        <td className="py-1.5 px-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(`/grn/view/${row.id}`)}
                            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 hover:text-[#0A6ED1] cursor-pointer"
                            title="View GRN Delivery"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }
                  if (ledgerTab === 'production') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-1.5 px-2.5 font-mono font-bold text-[#0A6ED1]">{row.batch?.referenceNo || '—'}</td>
                        <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white">{row.batch?.product?.name || '—'}</td>
                        <td className="py-1.5 px-2.5 uppercase font-bold text-[10px] text-slate-500">{row.action || '—'}</td>
                        <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{row.tester?.name || '—'}</td>
                        <td className="py-1.5 px-2.5 text-center">
                          <FioriStatusPill status={row.result} type={String(row.result).toLowerCase() === 'pass' ? 'good' : 'critical'} size="xs" />
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-slate-500">{safeFormatDate(row.expiryDate)}</td>
                        <td className="py-1.5 px-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => navigate('/production/qc-queue')}
                            className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 hover:text-[#0A6ED1] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white">{row.labItem?.name || '—'}</td>
                      <td className="py-1.5 px-2.5 font-mono font-bold">
                        {row.quantityUsed} <span className="text-[10px] text-slate-400 font-sans font-normal">{row.labItem?.uom}</span>
                      </td>
                      <td className="py-1.5 px-2.5 text-[#0A6ED1] font-mono">
                        {row.labTest?.grn?.referenceNo ? (
                          <button
                            type="button"
                            onClick={() => navigate(`/lab/test/${row.labTest.grnId}`)}
                            className="hover:underline cursor-pointer"
                          >
                            {row.labTest.grn.referenceNo}
                          </button>
                        ) : (
                          'Routine QC / Setup'
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">{row.user?.name || '—'}</td>
                      <td className="py-1.5 px-2.5 font-mono text-slate-500">{safeFormatDate(row.createdAt, 'dd MMM yyyy, HH:mm')}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Ledger Pagination (5 per page) */}
        <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
          <Pagination
            currentPage={safeLedgerPage}
            totalPages={ledgerTotalPages}
            totalRecords={filteredLedgerRows.length}
            pageSize={5}
            onPageChange={(page) => setLedgerPage(Math.max(1, Math.min(ledgerTotalPages, page)))}
            className="px-0"
          />
        </div>
      </FioriCard>
    </div>
  );
}
