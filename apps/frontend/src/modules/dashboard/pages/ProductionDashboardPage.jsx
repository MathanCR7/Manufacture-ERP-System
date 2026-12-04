import React, { useEffect, useState, useRef, useMemo } from 'react';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import {
  ComposedChart,
  BarChart,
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
  Droplets,
  Flame,
  Layers,
  Boxes,
  FileText,
  Sliders,
  Maximize2,
  Minimize2,
  Clock,
  Users,
  ShieldCheck,
  Search,
  Calendar,
  ArrowRight,
  Plus,
  Cpu,
  Package
} from 'lucide-react';
import useAuthStore from '@/app/store/authStore';
import FioriCard from '../components/FioriCard';
import FioriStatusPill from '../components/FioriStatusPill';
import AttentionStrip from '../components/AttentionStrip';
import { formatIndian, formatMlWithLtr, formatQtyWithLtr } from '@/modules/production/utils/productionCalculation';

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
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const role = String(user?.role || '').toUpperCase();
  const isProductionOnly = role === 'PRODUCTION_STAFF' || role === 'OPERATOR' || (role.includes('PRODUCTION') && !['MAIN_MASTER', 'ADMIN', 'SUPERVISOR'].includes(role));

  const [period, setPeriod] = useState('all_time');
  const [customRange, setCustomRange] = useState({ startDate: '', endDate: '' });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(() => Date.now());

  const containerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const loadDashboard = async (silent = false) => {
    silent ? setBusy(true) : setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period, productionType: typeFilter, status: statusFilter });
      if (period === 'custom' && customRange.startDate) params.set('startDate', customRange.startDate);
      if (period === 'custom' && customRange.endDate) params.set('endDate', customRange.endDate);
      const res = await api.get(`/dashboard/production?${params.toString()}`);
      setData(res.data || {});
      setLastUpdated(Date.now());
    } catch (e) {
      setError(e?.response?.data?.error || e.message || 'Failed to load production dashboard');
    } finally {
      setLoading(false);
      setBusy(false);
    }
  };

  useEffect(() => {
    if (period === 'custom' && !customRange.startDate && !customRange.endDate) return;
    loadDashboard(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, statusFilter, typeFilter, customRange.startDate, customRange.endDate]);

  useEffect(() => {
    const onFs = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await (containerRef.current || document.documentElement).requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      setIsFullscreen((p) => !p);
    }
  };

  const d = data || {};
  const canViewCost = d.canViewCost !== undefined ? Boolean(d.canViewCost) && !isProductionOnly : !isProductionOnly;
  const mix = d.mixSummary || {};
  const fin = d.financialSummary || {};
  const moulds = d.mouldSummary || {};
  const util = d.utilitiesSummary || {};
  const statusCounts = d.statusCounts || {};

  const filteredBatches = useMemo(() => {
    const list = Array.isArray(d.recentBatches) ? d.recentBatches : [];
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase().trim();
    return list.filter((b) =>
      String(b.referenceNo || '').toLowerCase().includes(q) ||
      String(b.baseName || '').toLowerCase().includes(q) ||
      String(b.productName || '').toLowerCase().includes(q) ||
      String(b.shortBatchCode || '').toLowerCase().includes(q) ||
      String(b.shift || '').toLowerCase().includes(q)
    );
  }, [d.recentBatches, searchQuery]);

  // Build Pie Data: Cost Breakdown for Admin/Supervisors, Product Output Mix Share for PRODUCTION_STAFF
  const pieChartData = useMemo(() => {
    if (canViewCost && Array.isArray(d.costBreakdown) && d.costBreakdown.length > 0) {
      return d.costBreakdown;
    }
    const prods = Array.isArray(d.topProducts) ? d.topProducts.slice(0, 5) : [];
    return prods.map((p, idx) => ({
      name: String(p.productName || `SKU ${idx + 1}`).slice(0, 18),
      value: Math.round(Number(p.allocatedBaseMl || p.actualYield || 0) / 1000) || Number(p.actualYield || 0),
      color: PIE_PALETTE[idx % PIE_PALETTE.length]
    })).filter((x) => x.value > 0);
  }, [canViewCost, d.costBreakdown, d.topProducts]);

  const formattedSync = new Date(lastUpdated).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  return (
    <div
      ref={containerRef}
      className={`min-h-screen w-full max-w-full overflow-x-hidden bg-[#F3F5F7] dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2.5 sm:p-4 md:p-5 lg:p-6 space-y-3 sm:space-y-4 ${
        isFullscreen ? 'fixed inset-0 z-50 overflow-y-auto' : ''
      }`}
    >
      {/* ── 1. COMMAND HEADER & QUICK MODULE BAR (MOBILE-FIRST RESPONSIVE) ── */}
      <header className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-2 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                <Factory className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight">
                    Production Floor Command Center
                  </h1>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    LIVE • Sync {formattedSync}
                  </span>
                </div>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  Standard production batches, multi-day cockpit execution, thermal mix pool (ml / ltr), yield efficiency &amp; clean sheet analytics
                </p>
              </div>
            </div>
          </div>

          {/* Quick Navigation & Action Controls */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => navigate('/production/standard/add')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0A6ED1] hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Batch</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/production/standard')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Standard Cockpit</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/setup/mould-master')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Moulds ({moulds.totalMoulds || 0})</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/rm/stock')}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
            >
              <Package className="w-3.5 h-3.5" />
              <span>RM Stock</span>
            </button>
            <button
              type="button"
              onClick={() => loadDashboard(true)}
              disabled={busy}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
              title="Refresh Production Metrics"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              <span className="hidden min-[420px]:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen TV Mode'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Period, Production Type & Status Filter Strip */}
        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-slate-400 mr-1 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-indigo-500" /> Period:
            </span>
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
              <div className="flex items-center gap-1.5 text-xs">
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

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Filter by production type"
            >
              {TYPE_FILTERS.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>

            <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {STATUS_FILTERS.map((sf) => (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => setStatusFilter(sf.id)}
                  className={`px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                    statusFilter === sf.id
                      ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                  }`}
                >
                  {sf.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-2">
          <span>⚠️ {error}</span>
          <button type="button" onClick={() => loadDashboard(false)} className="underline font-bold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* ── 2. PROMINENT PRODUCTION & CLEAN-SHEET SUMMARY STRIP (4 BALANCED CARDS LIKE /dashboard) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3">
        {/* Card 1: Thermal Mix Pool (ml / ltr) */}
        <div
          onClick={() => navigate('/production/standard')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 rounded-lg p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-300 shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Pre-Mix &amp; Post-Evap Mix Pool
              </div>
              <div className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-white truncate">
                {formatMlWithLtr(mix.netPostEvapMixMl || 0, 0)}
              </div>
              <div className="text-[10.5px] text-amber-700 dark:text-amber-400 font-semibold mt-0.5 truncate">
                Pre: {formatMlWithLtr(mix.preEvapMixMl || 0, 0)} • Evap: {mix.avgEvapPct || 0}%
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 2: Total Yield Output & Multi-Day Execution */}
        <div
          onClick={() => navigate('/production/standard')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 rounded-lg p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                End Production Yield ({d.totalDaysExecuted || 0} Days)
              </div>
              <div className="text-base sm:text-lg font-mono font-black text-emerald-700 dark:text-emerald-300 truncate">
                {formatIndian(d.actualQtyMonth || 0, 1)}{' '}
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
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-lg p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  Clean Sheet Total Prod. Cost
                </div>
                <div className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-white truncate">
                  {formatRs(fin.totalProductionCost || 0)}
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
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-lg p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
                <Droplets className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  Allocated &amp; Tank Mix Balance
                </div>
                <div className="text-base sm:text-lg font-mono font-black text-indigo-700 dark:text-indigo-300 truncate">
                  {formatMlWithLtr(mix.allocatedMixMl || 0, 0)}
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
          onClick={() => navigate('/setup/mould-master')}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-purple-500 rounded-lg p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950 dark:text-purple-300 shrink-0">
              <Cpu className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Moulds, Bulk &amp; QC Status
              </div>
              <div className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-white truncate">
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

      {/* ── 3. NEEDS ATTENTION STRIP (UNALLOCATED MIX / ACTIVE DAYS / QC HOLDS) ── */}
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
          pill={{ text: d.oee >= 80 ? 'Optimal' : d.oee >= 50 ? 'Moderate' : 'Check Variance', type: d.oee >= 80 ? 'good' : d.oee >= 50 ? 'warning' : 'in-progress' }}
          icon={Zap}
          accent="#f59e0b"
          loading={loading}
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
        />
      </div>

      {/* ── 5. COCKPIT FLOOR EXECUTION MONITOR (8 COLS) + OEE & STATUS (4 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-8 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Production Cockpit Live Tracking"
            title="Active & Recent Batches — Cockpit Stages, Mix & Clean Sheet"
            icon={Sliders}
            redirectRoute="/production/standard"
            updatedAt={lastUpdated}
          >
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-36 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : filteredBatches.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                No production batches match the selected period/filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredBatches.slice(0, 6).map((b) => {
                  const stepNo = getFloorStepNumber(b.floorStage);
                  const stepPct = Math.round((stepNo / 5) * 100);
                  return (
                    <div
                      key={b.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-3 flex flex-col justify-between gap-2.5 hover:border-[#0A6ED1] transition-all"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-mono text-xs font-black text-[#0A6ED1] dark:text-blue-400">
                            {b.referenceNo}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800">
                              {b.completedDays}/{b.totalDays} Days • {b.dayBatchCode}
                            </span>
                            <FioriStatusPill status={b.status} type={getStatusPillType(b.status)} size="xs" />
                          </div>
                        </div>

                        <div className="text-xs font-bold text-slate-900 dark:text-white mt-1 truncate">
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
                            className="flex-1 py-1 px-2 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Sliders className="w-3 h-3" />
                            <span>Cockpit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate(`/production/standard?reportBatchId=${b.id}`)}
                            className="flex-1 py-1 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-bold flex items-center justify-center gap-1 cursor-pointer"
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
              <div className="flex justify-around items-center py-2">
                <OeeRing value={d.availability || 0} color="#4f46e5" label="Availability" />
                <OeeRing value={d.performance || 0} color="#10b981" label="Performance" />
                <OeeRing value={d.quality || 0} color="#f59e0b" label="Quality" />
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Composite OEE Score</span>
                <span className={`text-xl font-mono font-black ${d.oee >= 80 ? 'text-emerald-600' : d.oee >= 50 ? 'text-amber-600' : 'text-indigo-600'}`}>
                  {d.oee || 0}%
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Batch Status Distribution</div>
                <div className="grid grid-cols-2 gap-2">
                  {Object.entries(statusCounts).map(([st, cnt]) => (
                    <div key={st} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between">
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

      {/* ── 6. ANALYTICS CHARTS PAIR: DAILY OUTPUT + MIX TREND (7 COLS) & COST / MIX DONUT (5 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-7 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Multi-Day Shop Floor Throughput"
            title="Day-Wise Production Yield (Units) & Mix Consumed (Ltr)"
            icon={BarChart3}
            updatedAt={lastUpdated}
          >
            <div className="h-64 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={Array.isArray(d.dailyTrend) && d.dailyTrend.length > 0 ? d.dailyTrend : (d.weeklyTrend || [])} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey={Array.isArray(d.dailyTrend) && d.dailyTrend.length > 0 ? 'label' : 'week'} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="left" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip {...TT} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar
                    yAxisId="left"
                    dataKey={Array.isArray(d.dailyTrend) && d.dailyTrend.length > 0 ? 'goodQty' : 'actual'}
                    name="Good Output (Units)"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                  />
                  {Array.isArray(d.dailyTrend) && d.dailyTrend.length > 0 && (
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="allocatedMixLtr"
                      name="Mix Consumed (Ltr)"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </FioriCard>
        </div>

        <div className="lg:col-span-5 flex flex-col min-w-0">
          <FioriCard
            eyebrow={canViewCost ? 'Clean Sheet Economics' : 'Product Mix Allocation'}
            title={canViewCost ? 'Production Cost Composition Breakdown' : 'Mix & Output Share by Finished SKU'}
            icon={Layers}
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
                      <div key={`leg-${idx}`} className="flex items-center justify-between gap-2 p-1.5 rounded bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800">
                        <span className="flex items-center gap-1.5 truncate font-semibold text-slate-700 dark:text-slate-200">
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
              <div className="overflow-x-auto">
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
                      <tr key={`top-prod-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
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
            )}
          </FioriCard>
        </div>

        <div className="lg:col-span-6 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Formulation Bases & Moulds"
            title="Base Mix Economics & Mould vs Bulk Utilization"
            icon={Cpu}
            redirectRoute="/setup/mould-master"
            updatedAt={lastUpdated}
          >
            <div className="space-y-4">
              {/* Formulation Base Summary Table */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Formulation Bases Executed</div>
                <div className="overflow-x-auto">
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
                        <tr key={`base-u-${bi}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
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
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Top Active Moulds ({moulds.mouldOutputCount || 0} Mould Runs vs {moulds.bulkOutputCount || 0} Bulk)</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(d.mouldUsage || []).slice(0, 4).map((m, mi) => (
                    <div key={`mould-u-${mi}`} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <div className="text-[10px] font-mono font-black text-indigo-600 dark:text-indigo-400 truncate">{m.mouldCode}</div>
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">{m.mouldName}</div>
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5">{m.runsCount} runs • {formatIndian(m.totalPieces, 0)} pcs</div>
                    </div>
                  ))}
                  {(!d.mouldUsage || d.mouldUsage.length === 0) && (
                    <div className="col-span-4 text-center text-xs text-slate-400 py-2">All outputs in bulk mode or no mould logs yet</div>
                  )}
                </div>
              </div>
            </div>
          </FioriCard>
        </div>
      </div>

      {/* ── 8. COMPLETE PRODUCTION BATCHES, COCKPIT & CLEAN SHEET AUDIT TABLE (RESPONSIVE ON ALL DEVICES) ── */}
      <FioriCard
        eyebrow="Complete Production Ledger"
        title={`Production Batches, Cockpit & Clean Sheet Registry (${filteredBatches.length})`}
        icon={CheckCircle2}
        redirectRoute="/production/standard"
        updatedAt={lastUpdated}
        action={
          <div className="relative w-44 sm:w-64">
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
      >
        {/* Mobile Stacked Cards (< md) for zero horizontal cramping on phones */}
        <div className="md:hidden space-y-2.5">
          {filteredBatches.map((b) => (
            <div key={`mob-batch-${b.id}`} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-black text-[#0A6ED1] dark:text-blue-400">{b.referenceNo}</span>
                <FioriStatusPill status={b.status} type={getStatusPillType(b.status)} size="xs" />
              </div>
              <div className="font-bold text-slate-900 dark:text-white">{b.baseName} • {b.productName}</div>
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
                  className="flex-1 py-1.5 rounded bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                >
                  <Sliders className="w-3 h-3" /> Cockpit
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/production/standard?reportBatchId=${b.id}`)}
                  className="flex-1 py-1.5 rounded bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                >
                  <FileText className="w-3 h-3" /> Clean Sheet / PDF
                </button>
              </div>
            </div>
          ))}
          {!loading && filteredBatches.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-400">No production batches found.</div>
          )}
        </div>

        {/* Tablet & Desktop Full Structured Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-2.5">Batch Ref &amp; Date</th>
                <th className="py-2.5 px-2.5">Base &amp; Products</th>
                <th className="py-2.5 px-2.5 text-center">Days / Stage</th>
                <th className="py-2.5 px-2.5 text-right">Pre → Post / Alloc Mix</th>
                <th className="py-2.5 px-2.5 text-right">Planned / Good</th>
                <th className="py-2.5 px-2.5 text-right">Yield %</th>
                {canViewCost && <th className="py-2.5 px-2.5 text-right">Total Cost &amp; /Unit</th>}
                <th className="py-2.5 px-2.5 text-center">QC &amp; Status</th>
                <th className="py-2.5 px-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
              {filteredBatches.map((b) => (
                <tr key={`desk-batch-${b.id}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-2.5 px-2.5">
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
                  <td className="py-2.5 px-2.5 font-sans max-w-[200px]">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{b.baseName}</div>
                    <div className="text-[10.5px] text-slate-500 truncate" title={b.productName}>{b.productName}</div>
                  </td>
                  <td className="py-2.5 px-2.5 text-center">
                    <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 font-bold text-[10px]">
                      {b.completedDays}/{b.totalDays} Days
                    </span>
                    <div className="text-[9.5px] text-slate-400 mt-0.5">Batch {b.dayBatchCode}</div>
                  </td>
                  <td className="py-2.5 px-2.5 text-right">
                    <div className="font-bold text-purple-700 dark:text-purple-400">{formatMlWithLtr(b.allocatedMixMl, 0)}</div>
                    <div className="text-[9.5px] text-slate-400">Pre: {formatMlWithLtr(b.preEvapMixMl, 0)}</div>
                  </td>
                  <td className="py-2.5 px-2.5 text-right">
                    <div className="font-black text-emerald-600 dark:text-emerald-400">{formatIndian(b.partiallyDoneQty, 0)} good</div>
                    <div className="text-[9.5px] text-slate-400">Plan: {formatIndian(b.quantity, 0)}</div>
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-black">
                    <span className={b.yieldEfficiencyPct >= 95 ? 'text-emerald-600' : b.yieldEfficiencyPct >= 75 ? 'text-amber-600' : 'text-rose-600'}>
                      {b.yieldEfficiencyPct}%
                    </span>
                  </td>
                  {canViewCost && (
                    <td className="py-2.5 px-2.5 text-right">
                      <div className="font-black text-slate-900 dark:text-white">{formatRs(b.totalCost)}</div>
                      <div className="text-[9.5px] text-emerald-600 dark:text-emerald-400 font-bold">{formatRs(b.costPerUnit)}/u</div>
                    </td>
                  )}
                  <td className="py-2.5 px-2.5 text-center space-y-1">
                    <div>
                      <FioriStatusPill status={b.status} type={getStatusPillType(b.status)} size="xs" />
                    </div>
                    <div className="text-[9.5px] font-sans font-semibold text-slate-500">{b.qcStatus}</div>
                  </td>
                  <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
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
      </FioriCard>
    </div>
  );
}
