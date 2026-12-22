import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import {
  ComposedChart,
  Bar,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer
} from 'recharts';
import {
  Factory,
  Zap,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Activity,
  BarChart3,
  Flame,
  Layers,
  Boxes,
  FileText,
  Sliders,
  Clock,
  Users,
  ShieldCheck,
  Search,
  Calendar,
  ArrowRight,
  Plus,
  Cpu,
  RotateCcw
} from 'lucide-react';
import useAuthStore from '@/app/store/authStore';
import FioriCard from '../components/FioriCard';
import FioriStatusPill from '../components/FioriStatusPill';
import AttentionStrip from '../components/AttentionStrip';
import { Pagination } from '@/components/ui/Pagination';
import { formatIndian, formatMlWithLtr, formatQtyWithLtr } from '@/modules/production/utils/productionCalculation';
import { useIsCompactScreen } from '@/hooks/useIsCompactScreen';
import SearchableSelect from '@/components/ui/SearchableSelect';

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

const STATUS_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'IN_PROGRESS', label: 'In Progress' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'QC', label: 'QC Hold' },
  { id: 'PLANNED', label: 'Planned' }
];

const TYPE_FILTERS = [
  { id: 'ALL', label: 'All Types' },
  { id: 'STANDARD', label: 'Standard' },
  { id: 'ORDER_BASED', label: 'Order-Based' },
  { id: 'STOCK_UPDATE', label: 'Stock Update' }
];

const PIE_PALETTE = ['#4f46e5', '#10b981', '#f59e0b', '#9333ea', '#0ea5e9', '#ef4444'];

const formatRs = (val) => {
  const num = Number(val || 0);
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(2)} L`;
  return `₹${formatIndian(num, 2)}`;
};

const formatDateDMY = (dateVal) => {
  if (!dateVal) return '—';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return String(dateVal).split('T')[0];
    return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  } catch {
    return '—';
  }
};

function getStatusPillType(status = '') {
  const s = String(status).toLowerCase();
  if (s === 'completed' || s === 'qc_passed') return 'good';
  if (s.includes('progress') || s === 'active') return 'in-progress';
  if (s.includes('fail') || s.includes('hold')) return 'critical';
  if (s.includes('pause') || s.includes('pending')) return 'warning';
  return 'neutral';
}

function getFloorStepNumber(floorStage = '') {
  const s = String(floorStage || '').toUpperCase();
  if (s.includes('STEP5') || s.includes('COMPLETE')) return 5;
  if (s.includes('STEP4') || s.includes('STAGE')) return 4;
  if (s.includes('STEP3') || s.includes('ALLOC') || s.includes('MOULD')) return 3;
  if (s.includes('STEP2') || s.includes('EVAP') || s.includes('MERGE')) return 2;
  return 1;
}

function OeeRing({ value, color, label }) {
  const safeVal = Math.min(100, Math.max(0, Number(value || 0)));
  const r = 34;
  const circ = 2 * Math.PI * r;
  return (
    <div className="flex flex-col items-center">
      <div className="relative flex items-center justify-center">
        <svg width="82" height="82" viewBox="0 0 90 90" style={{ transform: 'rotate(-90deg)' }}>
          <circle cx="45" cy="45" r={r} fill="none" stroke="currentColor" strokeWidth="8.5" className="text-slate-100 dark:text-slate-800" />
          <circle
            cx="45"
            cy="45"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="8.5"
            strokeDasharray={`${(safeVal / 100) * circ} ${circ}`}
            strokeLinecap="round"
          />
        </svg>
        <span className="absolute text-xs font-mono font-black text-slate-900 dark:text-slate-100">{safeVal}%</span>
      </div>
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-1">{label}</div>
    </div>
  );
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
        {loading ? <span className="inline-block h-6 w-24 bg-slate-100 dark:bg-slate-800 animate-pulse rounded" /> : value}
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

export default function ProductionDashboardPage() {
  const isCompact = useIsCompactScreen();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const role = String(user?.role || '').toUpperCase();
  const isProductionOnly =
    role === 'PRODUCTION_STAFF' ||
    role === 'OPERATOR' ||
    (role.includes('PRODUCTION') && !['MAIN_MASTER', 'ADMIN', 'SUPERVISOR'].includes(role));

  const [period, setPeriod] = useState('all_time');
  const [customRange, setCustomRange] = useState({ startDate: '', endDate: '' });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [compareMode, setCompareMode] = useState('yield'); // 'yield' | 'mix' | 'batches' | 'cost'

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(() => Date.now());

  const containerRef = useRef(null);

  // Role-safe responsive routes (prevents staff hitting RoleGuard-restricted setup pages)
  const mouldsRoute = isProductionOnly ? '/production/standard' : '/setup/mould-master';
  const baseMasterRoute = '/production/masters/base';
  const yieldForecastRoute = isProductionOnly ? '/production/standard' : '/reports/production-reports';

  const loadDashboard = useCallback(async ({ silent = false, forceFresh = true } = {}) => {
    silent ? setBusy(true) : setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period, productionType: typeFilter, status: statusFilter });
      if (period === 'custom' && customRange.startDate) params.set('startDate', customRange.startDate);
      if (period === 'custom' && customRange.endDate) params.set('endDate', customRange.endDate);
      if (forceFresh) params.set('_t', String(Date.now()));

      const res = await api.get(`/dashboard/production?${params.toString()}`, {
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
      });
      setData(res.data || {});
      setLastUpdated(Date.now());
    } catch (e) {
      setError(e?.response?.data?.error || e.message || 'Failed to load production dashboard');
    } finally {
      setLoading(false);
      setBusy(false);
    }
  }, [period, typeFilter, statusFilter, customRange.startDate, customRange.endDate]);

  // Initial load on page mount/reload + filter changes
  useEffect(() => {
    if (period === 'custom' && !customRange.startDate && !customRange.endDate) return;
    loadDashboard({ silent: false, forceFresh: true });
  }, [loadDashboard, period, customRange.startDate, customRange.endDate]);

  // Auto-check live data when user switches back to tab or focuses window
  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        loadDashboard({ silent: true, forceFresh: true });
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [loadDashboard]);

  const d = data || {};
  const canViewCost = d.canViewCost !== undefined ? Boolean(d.canViewCost) && !isProductionOnly : !isProductionOnly;
  const mix = d.mixSummary || {};
  const fin = d.financialSummary || {};
  const moulds = d.mouldSummary || {};
  const util = d.utilitiesSummary || {};
  const statusCounts = d.statusCounts || {};
  const hasScopedData = Number(d.totalBatches || 0) > 0;
  const hasAnyDbData = Boolean(d.hasAnyData || Number(d.allTimeBatchesCount || 0) > 0);

  const filteredBatches = useMemo(() => {
    const list = Array.isArray(d.recentBatches) ? d.recentBatches : [];
    if (!searchQuery.trim()) return list;
    return fuzzyFilterAndSort(list, searchQuery, (b) => [
      b.referenceNo,
      b.baseName,
      b.productName,
      b.shortBatchCode,
      b.shift,
    ]);
  }, [d.recentBatches, searchQuery]);

  // Strictly display ONLY 2 batches in Production Cockpit Live Tracking card
  const cockpitPreviewBatches = useMemo(() => filteredBatches.slice(0, 2), [filteredBatches]);
  const extraBatchesCount = Math.max(0, filteredBatches.length - 2);

  // Complete Production Ledger: 5 rows per page with Pagination
  const LEDGER_PAGE_SIZE = 5;
  const ledgerTotalPages = Math.max(1, Math.ceil(filteredBatches.length / LEDGER_PAGE_SIZE));
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const paginatedBatches = useMemo(() => {
    const start = (safeLedgerPage - 1) * LEDGER_PAGE_SIZE;
    return filteredBatches.slice(start, start + LEDGER_PAGE_SIZE);
  }, [filteredBatches, safeLedgerPage]);

  useEffect(() => {
    setLedgerPage(1);
  }, [searchQuery, period, statusFilter, typeFilter]);

  // Build Comparative Chart Data based on selected compareMode
  const comparativeChartConfig = useMemo(() => {
    const daily = Array.isArray(d.dailyTrend) ? d.dailyTrend : [];
    const weekly = Array.isArray(d.weeklyTrend) ? d.weeklyTrend : [];
    const batches = Array.isArray(d.batchComparison) ? d.batchComparison : [];

    if (compareMode === 'mix') {
      if (daily.length > 0) {
        return {
          title: 'Comparative Tank Mix Flow — Opening / Post-Evap vs Allocated (Ltr)',
          data: daily,
          xKey: 'label',
          bars: [
            { key: 'openingMixLtr', name: 'Post-Evap / Opening Mix (Ltr)', color: '#f59e0b' },
            { key: 'allocatedMixLtr', name: 'Allocated Mix Consumed (Ltr)', color: '#4f46e5' }
          ],
          line: { key: 'yieldPct', name: 'Day Yield %', color: '#10b981' },
          isBatchAxis: false
        };
      }
      return {
        title: 'Comparative Batch Tank Mix — Pre-Evap vs Post-Evap vs Allocated (Ltr)',
        data: batches,
        xKey: 'shortLabel',
        bars: [
          { key: 'preEvapLtr', name: 'Pre-Evap Mix (Ltr)', color: '#f59e0b' },
          { key: 'postEvapLtr', name: 'Post-Evap Mix (Ltr)', color: '#0ea5e9' },
          { key: 'allocatedLtr', name: 'Allocated Mix (Ltr)', color: '#4f46e5' }
        ],
        line: { key: 'evapPct', name: 'Evap Loss %', color: '#ef4444' },
        isBatchAxis: true
      };
    }

    if (compareMode === 'batches') {
      return {
        title: 'Batch-to-Batch Comparative Throughput (Planned vs Good vs Rejects)',
        data: batches,
        xKey: 'shortLabel',
        bars: [
          { key: 'plannedQty', name: 'Planned Target', color: '#94a3b8' },
          { key: 'goodQty', name: 'Actual Good Yield', color: '#10b981' },
          { key: 'rejectQty', name: 'Rejected', color: '#ef4444' }
        ],
        line: { key: 'yieldPct', name: 'Yield Efficiency %', color: '#4f46e5' },
        isBatchAxis: true
      };
    }

    if (compareMode === 'cost' && canViewCost) {
      return {
        title: 'Batch Clean Sheet Cost Comparison (Base RM vs Added RM vs Conversion)',
        data: batches.map((b) => ({
          ...b,
          conversionCost: Number(((b.labourCost || 0) + (b.electricityCost || 0) + (b.overheadCost || 0)).toFixed(2))
        })),
        xKey: 'shortLabel',
        bars: [
          { key: 'baseRmCost', name: 'Base Mix RM (₹)', color: '#4f46e5' },
          { key: 'addedRmCost', name: 'Added RMs & Packing (₹)', color: '#9333ea' },
          { key: 'conversionCost', name: 'Labour + EB + OH (₹)', color: '#f59e0b' }
        ],
        line: { key: 'costPerUnit', name: 'Cost / Unit (₹)', color: '#10b981' },
        isBatchAxis: true,
        isCostChart: true
      };
    }

    // Default: 'yield' — Comparative Planned vs Actual Yield + Efficiency %
    const useDaily = daily.length > 0;
    return {
      title: 'Comparative Production Yield — Planned Target vs Actual Good Output',
      data: useDaily ? daily : weekly,
      xKey: useDaily ? 'label' : 'week',
      bars: [
        { key: useDaily ? 'plannedQty' : 'planned', name: 'Planned Target (Units)', color: '#94a3b8' },
        { key: useDaily ? 'goodQty' : 'actual', name: 'Actual Good Yield (Units)', color: '#10b981' },
        ...(useDaily ? [{ key: 'rejectQty', name: 'Rejected (Units)', color: '#ef4444' }] : [])
      ],
      line: useDaily ? { key: 'yieldPct', name: 'Yield %', color: '#4f46e5' } : null,
      isBatchAxis: false
    };
  }, [compareMode, d.dailyTrend, d.weeklyTrend, d.batchComparison, canViewCost]);

  // Build Pie Data: Cost Breakdown for Admin/Supervisors, Product Mix Output Share for PRODUCTION_STAFF
  const pieChartData = useMemo(() => {
    if (canViewCost && Array.isArray(d.costBreakdown) && d.costBreakdown.length > 0) {
      return d.costBreakdown;
    }
    const prods = Array.isArray(d.topProducts) ? d.topProducts.slice(0, 5) : [];
    return prods
      .map((p, idx) => ({
        name: String(p.productName || `SKU ${idx + 1}`).slice(0, 18),
        value: Math.round(Number(p.allocatedBaseMl || p.actualYield || 0) / 1000) || Number(p.actualYield || 0),
        color: PIE_PALETTE[idx % PIE_PALETTE.length]
      }))
      .filter((x) => x.value > 0);
  }, [canViewCost, d.costBreakdown, d.topProducts]);

  const handleResetFiltersAndCheck = () => {
    setPeriod('all_time');
    setStatusFilter('ALL');
    setTypeFilter('ALL');
    setSearchQuery('');
    setCustomRange({ startDate: '', endDate: '' });
  };

  return (
    <div
      ref={containerRef}
      className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F3F5F7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors p-2.5 sm:p-4 md:p-5 lg:p-6 space-y-3 sm:space-y-3.5"
    >
      {/* ── 1. PROMINENT PRODUCTION SUMMARY STRIP (4 BALANCED CARDS MATCHING OVERALL /dashboard) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3" aria-label="Production Summary Overview">
        {/* Card 1: Thermal Mix Pool (ml / ltr) */}
        <div
          onClick={() => navigate('/production/standard')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Standard Production Batches"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-300 shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Pre-Mix &amp; Post-Evap Mix Pool
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-slate-100 truncate">
                {loading ? '—' : formatMlWithLtr(mix.netPostEvapMixMl || 0, 0)}
              </div>
              <div className="text-[10.5px] text-amber-700 dark:text-amber-400 font-semibold mt-0.5 truncate">
                Pre: {formatMlWithLtr(mix.preEvapMixMl || 0, 0)} • Evap: {mix.avgEvapPct || 0}%
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 2: End Production Yield & Multi-Day Execution */}
        <div
          onClick={() => navigate('/production/standard')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Standard Production Cockpit & Multi-Day Tracking"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                End Production Yield ({d.totalDaysExecuted || 0} Days)
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-emerald-700 dark:text-emerald-300 truncate">
                {loading ? '—' : formatIndian(d.actualQtyMonth || 0, 1)}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">units good</span>
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 truncate">
                Yield Eff: <strong className="text-emerald-600">{d.yieldEfficiencyPct || 0}%</strong> • {d.totalOutputLines || 0} Product Runs
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 3: Clean Sheet Production Cost (Admin) OR Tank Mix Allocation (PRODUCTION_STAFF) */}
        {canViewCost ? (
          <div
            onClick={() => navigate('/production/standard')}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
            title="View Clean Sheet Costing & Reports in Standard Production"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  Clean Sheet Total Prod. Cost
                </div>
                <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                  {loading ? '—' : formatRs(fin.totalProductionCost || 0)}
                </div>
                <div className="text-[10.5px] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5 truncate">
                  Avg/Unit: {formatRs(fin.avgCostPerUnit || 0)} • Labour: {formatRs(fin.labourCost || 0)}
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all shrink-0" />
          </div>
        ) : (
          <div
            onClick={() => navigate('/production/standard')}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
            title="Open Floor Cockpit Mix Allocation"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  Tank Mix Allocated to Moulds
                </div>
                <div className="text-lg sm:text-xl font-mono font-black text-indigo-700 dark:text-indigo-300 truncate">
                  {loading ? '—' : formatMlWithLtr(mix.allocatedMixMl || 0, 0)}
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 truncate">
                  Unallocated Tank Bal: {formatMlWithLtr(mix.remainingMixMl || 0, 0)}
                </div>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all shrink-0" />
          </div>
        )}

        {/* Card 4: Floor Cockpit, Moulds & QC Clearance */}
        <div
          onClick={() => navigate(Number(d.qcHoldBatchesCount || 0) > 0 ? '/production/qc-queue' : mouldsRoute)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-purple-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Moulds & Quality Control Clearance"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950 dark:text-purple-300 shrink-0">
              <Cpu className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Moulds, Bulk &amp; QC Status
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {moulds.activeMoulds || 0} / {moulds.totalMoulds || 0}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">Active Moulds</span>
              </div>
              <div className="text-[10.5px] text-purple-600 dark:text-purple-400 font-semibold mt-0.5 truncate">
                Mould Runs: {moulds.mouldOutputCount || 0} • Bulk: {moulds.bulkOutputCount || 0} • QC {d.qcPassRate || 100}%
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>
      </div>

      {/* ── 2. SLIM RESPONSIVE FILTER, LIVE DATA-CHECK & REFRESH BAR ── */}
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
            <div className="flex flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto">
              <input
                type="date"
                value={customRange.startDate}
                onChange={(e) => setCustomRange((p) => ({ ...p, startDate: e.target.value }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] min-w-0 flex-1 sm:flex-initial"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customRange.endDate}
                onChange={(e) => setCustomRange((p) => ({ ...p, endDate: e.target.value }))}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] min-w-0 flex-1 sm:flex-initial"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <SearchableSelect
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer min-w-0 max-w-full"
            aria-label="Filter by production type"
          >
            {TYPE_FILTERS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </SearchableSelect>

          <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {STATUS_FILTERS.map((sf) => (
              <button
                key={sf.id}
                type="button"
                onClick={() => setStatusFilter(sf.id)}
                className={`px-2 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer ${
                  statusFilter === sf.id
                    ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                }`}
              >
                {sf.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => loadDashboard({ silent: true, forceFresh: true })}
            disabled={busy || loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
            title="Reload fresh production data and check live database"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0A6ED1] ${busy || loading ? 'animate-spin' : ''}`} />
            <span>{busy || loading ? 'Checking...' : 'Refresh Data'}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/production/standard/add')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0A6ED1] hover:bg-blue-700 text-white text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Batch</span>
          </button>
        </div>
      </div>

      {/* Live Error Banner */}
      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>⚠️ {error}</span>
          <button
            type="button"
            onClick={() => loadDashboard({ silent: false, forceFresh: true })}
            className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
          >
            Retry Data Check
          </button>
        </div>
      )}

      {/* Empty / Data-Availability Guard Banner when current filter returns 0 batches */}
      {!loading && !error && !hasScopedData && (
        <div className="p-3 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            {hasAnyDbData ? (
              <span>
                Checked live database: <strong>0 batches</strong> match current filter, while{' '}
                <strong>{d.allTimeBatchesCount} total batches</strong> exist across All Time.
              </span>
            ) : (
              <span>Checked live database: No production batches have been created yet.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasAnyDbData && (
              <button
                type="button"
                onClick={handleResetFiltersAndCheck}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Show All ({d.allTimeBatchesCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => loadDashboard({ silent: true, forceFresh: true })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 font-bold text-[11px] cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
              <span>Re-check</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/production/standard/add')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0A6ED1] text-white font-bold text-[11px] cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Start Batch</span>
            </button>
          </div>
        </div>
      )}

      {/* ── 3. NEEDS ATTENTION STRIP ── */}
      {Array.isArray(d.attentionItems) && d.attentionItems.length > 0 && (
        <AttentionStrip items={d.attentionItems} />
      )}

      {/* ── 4. 6 OPERATIONAL KPI TILES (GRID 2 -> 3 -> 6 ACROSS DEVICES) ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <KpiTile
          title="Total Batches"
          value={d.totalBatches || 0}
          sub={`Std: ${d.standardBatches || 0} • Order: ${d.orderBasedBatches || 0}`}
          extraSub={`Active: ${d.activeBatchesCount || 0} • Done: ${d.completedBatchesCount || 0}`}
          icon={Factory}
          accent="#4f46e5"
          loading={loading}
          onClick={() => navigate('/production/standard')}
        />
        <KpiTile
          title="Floor Days Executed"
          value={`${d.totalDaysExecuted || 0} Days`}
          sub={`Done: ${d.completedDaysCount || 0} • Live: ${d.activeDaysCount || 0}`}
          extraSub={`${d.totalOutputLines || 0} Finished Output Lines`}
          icon={Clock}
          accent="#0ea5e9"
          loading={loading}
          onClick={() => navigate('/production/standard')}
        />
        <KpiTile
          title="OEE Efficiency"
          value={`${d.oee || 0}%`}
          sub={`Perf: ${d.performance || 0}% • Avail: ${d.availability || 0}%`}
          pill={{
            text: d.oee >= 80 ? 'Optimal' : d.oee >= 50 ? 'Moderate' : 'Check Variance',
            type: d.oee >= 80 ? 'good' : d.oee >= 50 ? 'warning' : 'in-progress'
          }}
          icon={Zap}
          accent="#f59e0b"
          loading={loading}
          onClick={() => navigate(yieldForecastRoute)}
        />
        <KpiTile
          title="QC Clearance Rate"
          value={`${d.qcPassRate || 0}%`}
          sub={`Cleared: ${d.qcPassed || 0} • Fail: ${d.qcFailed || 0}`}
          extraSub={`Pending Lab Hold: ${d.qcHoldBatchesCount || 0}`}
          icon={ShieldCheck}
          accent="#10b981"
          loading={loading}
          onClick={() => navigate('/production/qc-queue')}
        />
        <KpiTile
          title="Evap & Scrap Loss"
          value={`${mix.avgEvapPct || 0}% Evap`}
          sub={`Evap: ${formatMlWithLtr(mix.evaporationLossMl || 0, 0)}`}
          extraSub={`Rej: ${formatIndian(d.totalRejectedQty || 0, 1)} • Scrap: ${d.scrapRate || 0}%`}
          icon={AlertTriangle}
          accent="#ef4444"
          loading={loading}
          onClick={() => navigate('/production/standard')}
        />
        <KpiTile
          title="Crew & Utilities (EB)"
          value={`${util.crewShiftsTotal || 0} Shifts`}
          sub={`Power Logged: ${formatIndian(util.ebUnitsKwh || 0, 1)} kWh`}
          extraSub={canViewCost ? `EB: ${formatRs(fin.electricityCost || 0)}` : 'Floor Shift Operations'}
          icon={Users}
          accent="#8b5cf6"
          loading={loading}
          onClick={() => navigate('/production/standard')}
        />
      </div>

      {/* ── 5. COCKPIT FLOOR EXECUTION MONITOR (8 COLS — MAX 2 CARDS + MORE LINK) + OEE (4 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-8 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Production Cockpit Live Tracking"
            title="Active & Recent Batches — Cockpit Stages, Mix & Clean Sheet"
            icon={Sliders}
            redirectRoute="/production/standard"
            updatedAt={lastUpdated}
            action={
              <button
                type="button"
                onClick={() => navigate('/production/standard')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0A6ED1]/10 hover:bg-[#0A6ED1] text-[#0A6ED1] hover:text-white dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-600 dark:hover:text-white text-[10.5px] font-bold transition-colors cursor-pointer"
              >
                <span>More Batches ({filteredBatches.length})</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            }
          >
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[1, 2].map((n) => (
                  <div key={n} className="h-44 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : cockpitPreviewBatches.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <div className="text-xs text-slate-400">No production batches match the selected filters.</div>
                <button
                  type="button"
                  onClick={() => navigate('/production/standard')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0A6ED1] text-white text-xs font-bold cursor-pointer"
                >
                  <span>Go to Standard Production</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex flex-col justify-between flex-1 gap-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cockpitPreviewBatches.map((b) => {
                    const stepNo = getFloorStepNumber(b.floorStage);
                    const stepPct = Math.round((stepNo / 5) * 100);
                    return (
                      <div
                        key={b.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-3 flex flex-col justify-between gap-2.5 hover:border-[#0A6ED1] transition-all"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => navigate(`/production/standard?cockpitBatchId=${b.id}`)}
                              className="font-mono text-xs font-black text-[#0A6ED1] dark:text-blue-400 hover:underline cursor-pointer text-left"
                            >
                              {b.referenceNo}
                            </button>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800">
                                {b.completedDays}/{b.totalDays} Days • {b.dayBatchCode}
                              </span>
                              <FioriStatusPill status={b.status} type={getStatusPillType(b.status)} size="xs" />
                            </div>
                          </div>

                          <div className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate" title={`${b.baseName} -> ${b.productName}`}>
                            {b.baseName} <span className="font-normal text-slate-400">→</span> {b.productName}
                          </div>

                          <div className="mt-2 space-y-1 text-[10.5px] font-mono">
                            <div className="flex justify-between text-slate-600 dark:text-slate-300">
                              <span className="font-sans">Post-Evap / Alloc:</span>
                              <strong>{formatMlWithLtr(b.allocatedMixMl, 0)}</strong>
                            </div>
                            <div className="flex justify-between text-slate-600 dark:text-slate-300">
                              <span className="font-sans">Good Yield / Plan:</span>
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {formatIndian(b.partiallyDoneQty, 0)} / {formatIndian(b.quantity, 0)} ({b.yieldEfficiencyPct}%)
                              </strong>
                            </div>
                            {canViewCost && (
                              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                                <span className="font-sans">Clean Sheet Total Cost:</span>
                                <strong className="text-slate-900 dark:text-white">
                                  {formatRs(b.totalCost)} ({formatRs(b.costPerUnit)}/u)
                                </strong>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div>
                            <div className="flex justify-between text-[9.5px] text-slate-500 mb-0.5">
                              <span>Cockpit Step {stepNo}/5 ({b.floorStage})</span>
                              <span className="font-mono font-bold">{stepPct}%</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                              <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${stepPct}%` }} />
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
                            <button
                              type="button"
                              onClick={() => navigate(`/production/standard?cockpitBatchId=${b.id}`)}
                              className="flex-1 py-1.5 px-2 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <Sliders className="w-3 h-3" />
                              <span>Cockpit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => navigate(`/production/standard?reportBatchId=${b.id}`)}
                              className="flex-1 py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <FileText className="w-3 h-3" />
                              <span>Clean Sheet / PDF</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Click More -> Responsive Standard Production Page */}
                <button
                  type="button"
                  onClick={() => navigate('/production/standard')}
                  className="w-full py-2 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#0A6ED1] bg-slate-50/60 hover:bg-blue-50/50 dark:bg-slate-800/40 dark:hover:bg-blue-950/30 text-xs font-bold text-[#0A6ED1] dark:text-blue-400 flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                >
                  <span>
                    {extraBatchesCount > 0
                      ? `View More Batches (+${extraBatchesCount} more) — Open All in Standard Production`
                      : 'Open Full Standard Production & Floor Cockpit Page'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </FioriCard>
        </div>

        <div className="lg:col-span-4 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Plant Efficiency & Status"
            title="OEE Breakdown & Work Order Pipeline"
            icon={Zap}
            redirectRoute="/production/standard"
            updatedAt={lastUpdated}
          >
            <div className="flex-1 flex flex-col justify-between space-y-4">
              <div className="flex flex-wrap sm:flex-nowrap justify-around items-center gap-2 py-2">
                <OeeRing value={d.availability || 0} color="#4f46e5" label="Availability" />
                <OeeRing value={d.performance || 0} color="#10b981" label="Performance" />
                <OeeRing value={d.quality || 0} color="#f59e0b" label="Quality" />
              </div>

              <div
                onClick={() => navigate(yieldForecastRoute)}
                className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 hover:border-[#0A6ED1] cursor-pointer transition-colors"
                title="View Production Yield Analytics"
              >
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Composite OEE Score</span>
                <span className={`text-xl font-mono font-black ${d.oee >= 80 ? 'text-emerald-600' : d.oee >= 50 ? 'text-amber-600' : 'text-indigo-600'}`}>
                  {d.oee || 0}%
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Batch Status Distribution</div>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(statusCounts).map(([st, cnt]) => (
                    <div
                      key={st}
                      onClick={() => navigate('/production/standard')}
                      className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 hover:border-[#0A6ED1] flex items-center justify-between cursor-pointer transition-colors min-w-0"
                    >
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate">{st}</span>
                      <span className="text-sm font-mono font-black text-slate-900 dark:text-white">{cnt}</span>
                    </div>
                  ))}
                  {Object.keys(statusCounts).length === 0 && (
                    <div className="col-span-2 text-center text-xs text-slate-400 py-2">No status counts yet</div>
                  )}
                </div>
              </div>
            </div>
          </FioriCard>
        </div>
      </div>

      {/* ── 6. COMPARATIVE ANALYTICS CHARTS PAIR: COMPARATIVE BAR/LINE (7 COLS) & COMPOSITION DONUT (5 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-7 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Comparative Shop Floor Analytics"
            title={comparativeChartConfig.title}
            icon={BarChart3}
            redirectRoute={yieldForecastRoute}
            updatedAt={lastUpdated}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 max-w-full">
                {[
                  { id: 'yield', label: 'Planned vs Yield' },
                  { id: 'mix', label: 'Mix Flow (Ltr)' },
                  { id: 'batches', label: 'Batch Compare' },
                  ...(canViewCost ? [{ id: 'cost', label: 'Cost Compare' }] : [])
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCompareMode(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      compareMode === tab.id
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
            {(!comparativeChartConfig.data || comparativeChartConfig.data.length === 0) ? (
              <div className="h-64 sm:h-72 flex items-center justify-center text-xs text-slate-400">
                No comparative chart series available for selected filters.
              </div>
            ) : (
              <div className="h-64 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={comparativeChartConfig.data}
                    margin={isCompact ? { top: 10, right: 0, bottom: 0, left: -16 } : { top: 10, right: 8, bottom: 0, left: -12 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis
                      dataKey={comparativeChartConfig.xKey}
                      tick={{ fill: '#94a3b8', fontSize: isCompact ? 9 : 10 }}
                      axisLine={false}
                      tickLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      yAxisId="left"
                      width={isCompact ? 34 : 60}
                      tick={{ fill: '#94a3b8', fontSize: isCompact ? 9 : 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    {comparativeChartConfig.line && (
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        width={isCompact ? 32 : 60}
                        tick={{ fill: '#94a3b8', fontSize: isCompact ? 9 : 10 }}
                        axisLine={false}
                        tickLine={false}
                      />
                    )}
                    <Tooltip
                      {...TT}
                      formatter={(val, name) => {
                        if (String(name).includes('₹')) return formatRs(val);
                        if (String(name).includes('%')) return `${val}%`;
                        if (String(name).includes('Ltr')) return `${formatIndian(val, 2)} Ltr`;
                        return formatIndian(val, 1);
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: isCompact ? 10 : 11 }} />
                    {comparativeChartConfig.bars.map((b) => (
                      <Bar
                        key={b.key}
                        yAxisId="left"
                        dataKey={b.key}
                        name={b.name}
                        fill={b.color}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                      />
                    ))}
                    {comparativeChartConfig.line && (
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey={comparativeChartConfig.line.key}
                        name={comparativeChartConfig.line.name}
                        stroke={comparativeChartConfig.line.color}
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
            eyebrow={canViewCost ? 'Clean Sheet Economics' : 'Product Mix Allocation'}
            title={canViewCost ? 'Production Cost Composition Breakdown' : 'Mix & Output Share by Finished SKU'}
            icon={Layers}
            redirectRoute="/production/standard"
            updatedAt={lastUpdated}
          >
            {pieChartData.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-12">
                No chart breakdown available for selected scope.
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-3 flex-1">
                <div className="w-44 h-44 shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieChartData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={42}
                        outerRadius={68}
                        paddingAngle={2}
                      >
                        {pieChartData.map((entry, idx) => (
                          <Cell key={`cell-${idx}`} fill={entry.color || PIE_PALETTE[idx % PIE_PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        {...TT}
                        formatter={(val) => (canViewCost ? formatRs(val) : `${formatIndian(val, 0)} Ltr`)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex-1 w-full space-y-1.5 text-xs min-w-0">
                  {pieChartData.map((item, idx) => {
                    const tot = pieChartData.reduce((s, x) => s + Number(x.value || 0), 0) || 1;
                    const pct = ((item.value / tot) * 100).toFixed(1);
                    return (
                      <div key={`leg-${idx}`} className="flex items-center justify-between gap-2 p-1.5 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 min-w-0">
                        <span className="flex items-center gap-1.5 min-w-0 flex-1 font-semibold text-slate-700 dark:text-slate-200">
                          <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.color || PIE_PALETTE[idx % PIE_PALETTE.length] }} />
                          <span className="truncate">{item.name}</span>
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                          {canViewCost ? `${formatRs(item.value)} (${pct}%)` : `${formatIndian(item.value, 0)} Ltr (${pct}%)`}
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

      {/* ── 7. TOP FINISHED PRODUCTS (6 COLS) & FORMULATION BASES + MOULDS (6 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-6 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Finished SKU Output Leaderboard"
            title="Top Produced Products (Yield, Mix ml/ltr & Cost/Unit)"
            icon={Boxes}
            redirectRoute="/products/stock"
            updatedAt={lastUpdated}
          >
            {(!d.topProducts || d.topProducts.length === 0) ? (
              <div className="py-10 text-center text-xs text-slate-400">No finished goods output logged yet.</div>
            ) : (
              <>
                {/* Mobile Stacked Cards (< md) */}
                <div className="md:hidden space-y-2">
                  {d.topProducts.map((p, idx) => (
                    <div
                      key={`mob-top-prod-${idx}`}
                      onClick={() => navigate('/products/stock')}
                      className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#0A6ED1] cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white break-words min-w-0 flex-1">
                          {p.productName}
                        </span>
                        <span className="text-[10.5px] font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {p.yieldPct}% Yield
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono text-slate-600 dark:text-slate-300">
                        <div>Runs: <strong className="text-slate-800 dark:text-slate-200">{p.outputLines}</strong></div>
                        <div className="text-right">Mix: <strong className="text-indigo-600 dark:text-indigo-400">{formatMlWithLtr(p.allocatedBaseMl, 0)}</strong></div>
                        <div>Good: <strong className="text-emerald-600 dark:text-emerald-400">{formatQtyWithLtr(p.actualYield, p.uom, 0)}</strong></div>
                        {canViewCost && (
                          <div className="text-right">Avg: <strong className="text-slate-900 dark:text-white">{formatRs(p.avgUnitCost)}/u</strong></div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Tablet & Desktop Table (>= md) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                        <th className="py-2 px-2">Product SKU</th>
                        <th className="py-2 px-2 text-right">Runs</th>
                        <th className="py-2 px-2 text-right">Mix Used</th>
                        <th className="py-2 px-2 text-right">Good Yield</th>
                        <th className="py-2 px-2 text-right">Yield %</th>
                        {canViewCost && <th className="py-2 px-2 text-right">Avg Cost/u</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                      {d.topProducts.map((p, idx) => (
                        <tr
                          key={`top-prod-${idx}`}
                          onClick={() => navigate('/products/stock')}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                        >
                          <td className="py-2 px-2 font-sans font-bold text-slate-900 dark:text-white max-w-[170px] truncate" title={p.productName}>
                            {p.productName}
                          </td>
                          <td className="py-2 px-2 text-right text-slate-500">{p.outputLines}</td>
                          <td className="py-2 px-2 text-right text-indigo-600 dark:text-indigo-400 font-bold">
                            {formatMlWithLtr(p.allocatedBaseMl, 0)}
                          </td>
                          <td className="py-2 px-2 text-right font-black text-emerald-600 dark:text-emerald-400">
                            {formatQtyWithLtr(p.actualYield, p.uom, 0)}
                          </td>
                          <td className="py-2 px-2 text-right font-bold">{p.yieldPct}%</td>
                          {canViewCost && (
                            <td className="py-2 px-2 text-right font-bold text-slate-900 dark:text-white">
                              {formatRs(p.avgUnitCost)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </FioriCard>
        </div>

        <div className="lg:col-span-6 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Formulation Bases & Moulds"
            title="Base Mix Economics & Mould vs Bulk Utilization"
            icon={Cpu}
            redirectRoute={mouldsRoute}
            updatedAt={lastUpdated}
          >
            <div className="space-y-4">
              {/* Formulation Base Summary */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Formulation Bases Executed</span>
                  <button
                    type="button"
                    onClick={() => navigate(baseMasterRoute)}
                    className="text-[10.5px] font-bold text-[#0A6ED1] hover:underline cursor-pointer"
                  >
                    Open Base Master →
                  </button>
                </div>

                {/* Mobile Stacked Cards (< md) */}
                <div className="md:hidden space-y-2">
                  {(d.baseUtilization || []).map((b, bi) => (
                    <div
                      key={`mob-base-u-${bi}`}
                      onClick={() => navigate(baseMasterRoute)}
                      className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#0A6ED1] cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white break-words min-w-0 flex-1">{b.baseName}</span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">{b.batchCount} batches</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono text-slate-600 dark:text-slate-300">
                        <div>Post-Evap: <strong className="text-amber-700 dark:text-amber-400">{formatMlWithLtr(b.postEvapMl, 0)}</strong></div>
                        <div className="text-right">Output: <strong className="text-emerald-600">{formatIndian(b.goodQty, 0)}</strong></div>
                        {canViewCost && <div className="col-span-2">Total Cost: <strong className="text-slate-900 dark:text-white">{formatRs(b.totalCost)}</strong></div>}
                      </div>
                    </div>
                  ))}
                  {(!d.baseUtilization || d.baseUtilization.length === 0) && (
                    <div className="py-4 text-center text-xs text-slate-400">No formulation base data</div>
                  )}
                </div>

                {/* Tablet & Desktop Table (>= md) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                        <th className="py-1.5 px-2">Formulation Base</th>
                        <th className="py-1.5 px-2 text-right">Batches</th>
                        <th className="py-1.5 px-2 text-right">Post-Evap Mix</th>
                        <th className="py-1.5 px-2 text-right">Good Output</th>
                        {canViewCost && <th className="py-1.5 px-2 text-right">Total Cost</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                      {(d.baseUtilization || []).map((b, bi) => (
                        <tr
                          key={`base-u-${bi}`}
                          onClick={() => navigate(baseMasterRoute)}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                        >
                          <td className="py-1.5 px-2 font-sans font-bold text-slate-900 dark:text-white truncate max-w-[150px]">{b.baseName}</td>
                          <td className="py-1.5 px-2 text-right">{b.batchCount}</td>
                          <td className="py-1.5 px-2 text-right text-amber-700 dark:text-amber-400 font-bold">{formatMlWithLtr(b.postEvapMl, 0)}</td>
                          <td className="py-1.5 px-2 text-right font-bold text-emerald-600">{formatIndian(b.goodQty, 0)}</td>
                          {canViewCost && <td className="py-1.5 px-2 text-right font-bold">{formatRs(b.totalCost)}</td>}
                        </tr>
                      ))}
                      {(!d.baseUtilization || d.baseUtilization.length === 0) && (
                        <tr><td colSpan={canViewCost ? 5 : 4} className="py-4 text-center text-slate-400">No formulation base data</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Top Moulds Used */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  Top Active Moulds ({moulds.mouldOutputCount || 0} Mould Runs vs {moulds.bulkOutputCount || 0} Bulk)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(d.mouldUsage || []).slice(0, 4).map((m, mi) => (
                    <div
                      key={`mould-u-${mi}`}
                      onClick={() => navigate(mouldsRoute)}
                      className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 hover:border-[#0A6ED1] cursor-pointer transition-colors min-w-0"
                    >
                      <div className="text-[10px] font-mono font-black text-indigo-600 dark:text-indigo-400 truncate">{m.mouldCode}</div>
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">{m.mouldName}</div>
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">{m.runsCount} runs • {formatIndian(m.totalPieces, 0)} pcs</div>
                    </div>
                  ))}
                  {(!d.mouldUsage || d.mouldUsage.length === 0) && (
                    <div className="col-span-2 sm:col-span-4 text-center text-xs text-slate-400 py-2">All outputs in bulk mode or no mould logs yet</div>
                  )}
                </div>
              </div>
            </div>
          </FioriCard>
        </div>
      </div>

      {/* ── 8. COMPLETE PRODUCTION BATCHES, COCKPIT & CLEAN SHEET REGISTRY (RESPONSIVE ON ALL DEVICES) ── */}
      <FioriCard
        eyebrow="Complete Production Ledger"
        title={`Production Batches, Cockpit & Clean Sheet Registry (${filteredBatches.length})`}
        icon={CheckCircle2}
        redirectRoute="/production/standard"
        updatedAt={lastUpdated}
        stretch={false}
        action={
          <div className="relative w-52 sm:w-64 max-w-full">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search batch, base, SKU..."
              className="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        }
        footerContent={
          <button
            type="button"
            onClick={() => navigate('/production/standard')}
            className="text-[11px] font-bold text-[#0A6ED1] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <span>Open Standard Production List</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        }
      >
        {/* Mobile & Tablet Stacked Cards (< lg) */}
        <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {loading && paginatedBatches.length === 0 ? (
            Array.from({ length: 2 }).map((_, idx) => (
              <div key={`mob-skel-${idx}`} className="h-36 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))
          ) : (
            paginatedBatches.map((b) => (
              <div key={`mob-batch-${b.id}`} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigate(`/production/standard?cockpitBatchId=${b.id}`)}
                    className="font-mono font-black text-[#0A6ED1] dark:text-blue-400 hover:underline cursor-pointer text-left"
                  >
                    {b.referenceNo}
                  </button>
                  <FioriStatusPill status={b.status} type={getStatusPillType(b.status)} size="xs" />
                </div>
                <div className="font-bold text-slate-900 dark:text-white break-words">{b.baseName} • {b.productName}</div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  <div>Days: <strong>{b.completedDays}/{b.totalDays}</strong></div>
                  <div>Start: <strong>{formatDateDMY(b.startDate)}</strong></div>
                  <div>Alloc: <strong>{formatMlWithLtr(b.allocatedMixMl, 0)}</strong></div>
                  <div>Good: <strong className="text-emerald-600">{formatIndian(b.partiallyDoneQty, 0)} ({b.yieldEfficiencyPct}%)</strong></div>
                  {canViewCost && <div className="col-span-2">Cost: <strong>{formatRs(b.totalCost)}</strong> ({formatRs(b.costPerUnit)}/u)</div>}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate(`/production/standard?cockpitBatchId=${b.id}`)}
                    className="flex-1 py-1.5 rounded bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Sliders className="w-3 h-3" /> Cockpit
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/production/standard?reportBatchId=${b.id}`)}
                    className="flex-1 py-1.5 rounded bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3 h-3" /> Clean Sheet / PDF
                  </button>
                </div>
              </div>
            ))
          )}
          {!loading && filteredBatches.length === 0 && (
            <div className="md:col-span-2 py-8 text-center text-xs text-slate-400">No production batches found.</div>
          )}
        </div>

        {/* Desktop Full Structured Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="py-1.5 px-2.5">Batch Ref &amp; Date</th>
                <th className="py-1.5 px-2.5">Base &amp; Products</th>
                <th className="py-1.5 px-2.5 text-center">Days / Stage</th>
                <th className="py-1.5 px-2.5 text-right">Pre → Post / Alloc Mix</th>
                <th className="py-1.5 px-2.5 text-right">Planned / Good</th>
                <th className="py-1.5 px-2.5 text-right">Yield %</th>
                {canViewCost && <th className="py-1.5 px-2.5 text-right">Total Cost &amp; /Unit</th>}
                <th className="py-1.5 px-2.5 text-center">QC &amp; Status</th>
                <th className="py-1.5 px-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
              {paginatedBatches.map((b) => (
                <tr key={`desk-batch-${b.id}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-1.5 px-2.5">
                    <button
                      type="button"
                      onClick={() => navigate(`/production/standard?cockpitBatchId=${b.id}`)}
                      className="font-black text-[#0A6ED1] dark:text-blue-400 hover:underline cursor-pointer text-left"
                    >
                      {b.referenceNo}
                    </button>
                    <div className="text-[10px] text-slate-400 font-sans">
                      {formatDateDMY(b.startDate)} • {b.shift}
                    </div>
                  </td>
                  <td className="py-1.5 px-2.5 font-sans max-w-[200px]">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{b.baseName}</div>
                    <div className="text-[10.5px] text-slate-500 truncate" title={b.productName}>{b.productName}</div>
                  </td>
                  <td className="py-1.5 px-2.5 text-center">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-bold text-[10px]">
                      {b.completedDays}/{b.totalDays} Days
                    </span>
                    <div className="text-[9.5px] text-slate-400 mt-0.5">Batch {b.dayBatchCode}</div>
                  </td>
                  <td className="py-1.5 px-2.5 text-right">
                    <div className="font-bold text-purple-700 dark:text-purple-400">{formatMlWithLtr(b.allocatedMixMl, 0)}</div>
                    <div className="text-[9.5px] text-slate-400">Pre: {formatMlWithLtr(b.preEvapMixMl, 0)}</div>
                  </td>
                  <td className="py-1.5 px-2.5 text-right">
                    <div className="font-black text-emerald-600 dark:text-emerald-400">{formatIndian(b.partiallyDoneQty, 0)} good</div>
                    <div className="text-[9.5px] text-slate-400">Plan: {formatIndian(b.quantity, 0)}</div>
                  </td>
                  <td className="py-1.5 px-2.5 text-right font-black">
                    <span className={b.yieldEfficiencyPct >= 95 ? 'text-emerald-600' : b.yieldEfficiencyPct >= 75 ? 'text-amber-600' : 'text-rose-600'}>
                      {b.yieldEfficiencyPct}%
                    </span>
                  </td>
                  {canViewCost && (
                    <td className="py-1.5 px-2.5 text-right">
                      <div className="font-black text-slate-900 dark:text-white">{formatRs(b.totalCost)}</div>
                      <div className="text-[9.5px] text-emerald-600 dark:text-emerald-400 font-bold">{formatRs(b.costPerUnit)}/u</div>
                    </td>
                  )}
                  <td className="py-1.5 px-2.5 text-center space-y-1">
                    <div>
                      <FioriStatusPill status={b.status} type={getStatusPillType(b.status)} size="xs" />
                    </div>
                    <div className="text-[9.5px] font-sans font-semibold text-slate-500">{b.qcStatus}</div>
                  </td>
                  <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => navigate(`/production/standard?cockpitBatchId=${b.id}`)}
                        className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold cursor-pointer"
                        title="Open Floor Cockpit"
                      >
                        Cockpit
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/production/standard?reportBatchId=${b.id}`)}
                        className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold cursor-pointer"
                        title="Open Clean Sheet Report & Download PDF"
                      >
                        Clean Sheet
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && filteredBatches.length === 0 && (
                <tr>
                  <td colSpan={canViewCost ? 9 : 8} className="py-8 text-center text-slate-400 text-xs">
                    No production batches match the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Ledger Pagination (5 records per page) */}
        <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 max-w-full overflow-x-auto">
          <Pagination
            currentPage={safeLedgerPage}
            totalPages={ledgerTotalPages}
            totalRecords={filteredBatches.length}
            pageSize={LEDGER_PAGE_SIZE}
            onPageChange={(page) => setLedgerPage(Math.max(1, Math.min(ledgerTotalPages, page)))}
            className="px-0"
          />
        </div>
      </FioriCard>
    </div>
  );
}
