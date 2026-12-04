import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  Package,
  Truck,
  ShoppingCart,
  ClipboardList,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Calendar,
  Search,
  BarChart3,
  ShieldCheck,
  Clock,
  CheckCircle2,
  RotateCcw,
  Archive,
  Layers,
  Eye,
  Plus,
  Activity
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
import { Skeleton } from '@/components/ui/skeleton';
import { Pagination } from '@/components/ui/Pagination';
import useAuthStore from '@/app/store/authStore';
import FioriCard from '../components/FioriCard';
import FioriStatusPill from '../components/FioriStatusPill';
import AttentionStrip from '../components/AttentionStrip';

const PAGE_SIZE = 5;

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

const PIE_PALETTE = ['#10B981', '#F59E0B', '#0A6ED1', '#EF4444', '#8B5CF6'];

const fmtINR = (val) => {
  const num = Number(val || 0);
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(2)} L`;
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const fmtNum = (val, digits = 2) => {
  const n = Number(val || 0);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 1,
    maximumFractionDigits: digits
  });
};

function safeFormatDate(dateVal, fmt = 'dd MMM yyyy') {
  if (!dateVal) return '—';
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '—';
    return format(d, fmt);
  } catch {
    return '—';
  }
}

function getGrnPillType(status) {
  if (status === 'LAB_APPROVED') return 'good';
  if (status === 'LAB_REJECTED') return 'critical';
  if (status === 'PENDING_LAB' || status === 'LAB_RESAMPLE') return 'warning';
  return 'neutral';
}

function getDeliveryPill(row) {
  if (row.isFullyDelivered || row.deliveredStatus === 'FULLY_DELIVERED') {
    return { label: 'Delivered', type: 'good' };
  }
  if (row.isOverdue) {
    return { label: 'Overdue', type: 'critical' };
  }
  if (row.isPartiallyReceived || row.deliveredStatus === 'PARTIALLY_DELIVERED') {
    return { label: 'Partial', type: 'warning' };
  }
  return { label: 'Awaiting', type: 'in-progress' };
}

function getRmStatusPill(status) {
  if (status === 'OK') return { label: 'Healthy', type: 'good' };
  if (status === 'Low') return { label: 'Low Stock', type: 'warning' };
  return { label: status || 'Critical', type: 'critical' };
}

function KpiTile({ title, value, sub, extraSub, pill, icon: Icon, accent = '#0A6ED1', loading, onClick }) {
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

export default function InventoryDashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const role = String(user?.role || '').toUpperCase();

  // Role-safe destination permissions aligned with router/index.jsx
  const canReceiveGate = role === 'MAIN_MASTER' || role === 'MATERIALS_RECEIVER';
  const canOpenGrn = ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT'].includes(role);
  const canOpenPo = ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER'].includes(role);
  const canOpenReturns = ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF'].includes(role);
  const canOpenRmStock = ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'LAB_ASSISTANT'].includes(role);

  const grnRoute = canOpenGrn ? '/grn/list?from=inventory' : '/purchase-orders?from=inventory';
  const upcomingRoute = canOpenGrn ? '/grn/upcoming?from=inventory' : '/purchase-orders?from=inventory';
  const poRoute = canOpenPo ? '/purchase-orders?from=inventory' : '/rm/stock?from=inventory';
  const returnsRoute = canOpenReturns ? '/purchase-return/list?from=inventory' : poRoute;
  const rmStockRoute = canOpenRmStock ? '/rm/stock?from=inventory' : '/inventory/health-check';

  const [period, setPeriod] = useState('all_time');
  const [customRange, setCustomRange] = useState({ startDate: '', endDate: '' });

  // Interactive panels & pagination states
  const [chartMode, setChartMode] = useState('monthly_docs'); // 'monthly_docs' | 'monthly_qty' | 'daily_gate' | 'expiry_health'
  const [pieMode, setPieMode] = useState('po_fulfillment'); // 'po_fulfillment' | 'grn_status' | 'rm_health'
  const [deliveryFilter, setDeliveryFilter] = useState('all'); // 'all' | 'awaiting' | 'partial' | 'delivered' | 'overdue'
  const [radarTab, setRadarTab] = useState('low_stock'); // 'low_stock' | 'expiry' | 'adjustments'
  const [ledgerTab, setLedgerTab] = useState('grn'); // 'grn' | 'upcoming' | 'po' | 'returns' | 'rm' | 'adjustments'
  const [ledgerSearch, setLedgerSearch] = useState('');

  const [deliveryPage, setDeliveryPage] = useState(1);
  const [radarPage, setRadarPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);

  const fetchInventoryData = useCallback(async () => {
    const params = new URLSearchParams({ period, _t: String(Date.now()) });
    if (period === 'custom' && customRange.startDate) params.set('startDate', customRange.startDate);
    if (period === 'custom' && customRange.endDate) params.set('endDate', customRange.endDate);
    const res = await api.get(`/dashboard/inventory?${params.toString()}`, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' }
    });
    return res.data;
  }, [period, customRange.startDate, customRange.endDate]);

  const { data, isLoading, isFetching, error, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['inventory-dashboard', period, customRange.startDate, customRange.endDate],
    queryFn: fetchInventoryData,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true
  });

  const d = data || {};
  const s = d.summary || {};
  const poSummary = d.poSummary || {};
  const delSummary = d.deliveriesSummary || {};
  const grnSummary = d.grnSummary || {};
  const retSummary = d.returnsSummary || {};
  const batchSummary = d.batchSummary || {};
  const adjSummary = d.adjSummary || {};

  const poRecords = Array.isArray(d.poRecords) ? d.poRecords : [];
  const upcomingDeliveries = Array.isArray(d.upcomingDeliveries) ? d.upcomingDeliveries : [];
  const grnRecords = Array.isArray(d.grnRecords) ? d.grnRecords : [];
  const purchaseReturns = Array.isArray(d.purchaseReturnRecords) ? d.purchaseReturnRecords : [];
  const rmStockList = Array.isArray(d.rmStockList) ? d.rmStockList : [];
  const reorderAlerts = Array.isArray(d.reorderAlerts) ? d.reorderAlerts : [];
  const expiryWatchlist = Array.isArray(d.expiryWatchlist) ? d.expiryWatchlist : [];
  const adjustmentsList = Array.isArray(d.adjustmentsList) ? d.adjustmentsList : [];

  useEffect(() => { setDeliveryPage(1); }, [deliveryFilter, period]);
  useEffect(() => { setRadarPage(1); }, [radarTab, period]);
  useEffect(() => { setLedgerPage(1); }, [ledgerTab, ledgerSearch, period]);

  // Comparative chart setup
  const comparativeChart = useMemo(() => {
    if (chartMode === 'monthly_qty') {
      return {
        title: 'Monthly Ordered vs Received Quantity (6M)',
        xKey: 'month',
        data: Array.isArray(d.monthlyInboundTrend) ? d.monthlyInboundTrend : [],
        bars: [
          { key: 'Ordered Qty', name: 'Ordered Qty', color: '#0A6ED1' },
          { key: 'Received Qty', name: 'Received Qty', color: '#10B981' }
        ]
      };
    }
    if (chartMode === 'daily_gate') {
      return {
        title: '14-Day PO Raised vs GRN Gate Receipts',
        xKey: 'date',
        data: Array.isArray(d.movementTrend) ? d.movementTrend : [],
        bars: [
          { key: 'pos', name: 'POs Raised', color: '#6366F1' },
          { key: 'in', name: 'GRNs Logged', color: '#10B981' }
        ],
        line: { key: 'out', name: 'Dispatch Orders', color: '#F59E0B' }
      };
    }
    if (chartMode === 'expiry_health') {
      return {
        title: 'RM Stock Lot Shelf-Life Comparison',
        xKey: 'bucket',
        useCellColors: true,
        data: [
          { bucket: 'Expired', count: batchSummary.expiredBatches || 0, fill: '#EF4444' },
          { bucket: '<= 30 Days', count: batchSummary.expiring30dBatches || 0, fill: '#F59E0B' },
          { bucket: '31-60 Days', count: batchSummary.expiring60dBatches || 0, fill: '#0EA5E9' },
          { bucket: 'Safe (>60d)', count: batchSummary.healthyBatches || 0, fill: '#10B981' }
        ],
        bars: [{ key: 'count', name: 'Active Batches', color: '#0A6ED1' }]
      };
    }
    return {
      title: 'Monthly PO Raised vs GRN Deliveries (6M)',
      xKey: 'month',
      data: Array.isArray(d.monthlyInboundTrend) ? d.monthlyInboundTrend : [],
      bars: [
        { key: 'POs Raised', name: 'POs Raised', color: '#0A6ED1' },
        { key: 'GRNs Logged', name: 'GRNs Received', color: '#10B981' }
      ]
    };
  }, [chartMode, d.monthlyInboundTrend, d.movementTrend, batchSummary]);

  // Donut split setup
  const pieConfig = useMemo(() => {
    if (pieMode === 'grn_status') {
      const items = [
        { name: 'Lab Approved', value: grnSummary.approvedCount || 0 },
        { name: 'Pending Lab', value: grnSummary.pendingLabCount || 0 },
        { name: 'Re-sample', value: grnSummary.resampleCount || 0 },
        { name: 'Rejected', value: grnSummary.rejectedCount || 0 }
      ].filter((x) => x.value > 0);
      return {
        title: 'GRN Lab & Clearance Breakdown',
        data: items,
        total: grnSummary.totalGrns || 0
      };
    }
    if (pieMode === 'rm_health') {
      const items = [
        { name: 'Healthy RM', value: s.okRmCount || 0 },
        { name: 'Low Stock', value: s.lowStockCount || 0 },
        { name: 'Critical / Out', value: s.criticalCount || 0 }
      ].filter((x) => x.value > 0);
      return {
        title: 'Raw Material Stock Health',
        data: items,
        total: s.totalRmItems || 0
      };
    }
    const items = [
      { name: 'Fully Delivered', value: delSummary.deliveredCount || 0 },
      { name: 'Partial Pending', value: delSummary.partialCount || 0 },
      { name: 'Awaiting Gate', value: delSummary.awaitingCount || 0 },
      { name: 'Overdue POs', value: delSummary.overdueCount || 0 }
    ].filter((x) => x.value > 0);
    return {
      title: 'PO & Delivery Fulfillment Split',
      data: items,
      total: delSummary.totalEligible || 0
    };
  }, [pieMode, grnSummary, s, delSummary]);

  // Filtered Deliveries Panel (5/page)
  const filteredDeliveries = useMemo(() => {
    return upcomingDeliveries.filter((row) => {
      if (deliveryFilter === 'awaiting') return !row.hasGrn && !row.isFullyDelivered;
      if (deliveryFilter === 'partial') return row.isPartiallyReceived;
      if (deliveryFilter === 'delivered') return row.isFullyDelivered;
      if (deliveryFilter === 'overdue') return row.isOverdue;
      return true;
    });
  }, [upcomingDeliveries, deliveryFilter]);

  const deliveryTotalPages = Math.max(1, Math.ceil(filteredDeliveries.length / PAGE_SIZE));
  const paginatedDeliveries = filteredDeliveries.slice((deliveryPage - 1) * PAGE_SIZE, deliveryPage * PAGE_SIZE);

  // Radar Panel (5/page)
  const radarRows = useMemo(() => {
    if (radarTab === 'expiry') return expiryWatchlist;
    if (radarTab === 'adjustments') return adjustmentsList;
    return reorderAlerts;
  }, [radarTab, expiryWatchlist, adjustmentsList, reorderAlerts]);

  const radarTotalPages = Math.max(1, Math.ceil(radarRows.length / PAGE_SIZE));
  const paginatedRadar = radarRows.slice((radarPage - 1) * PAGE_SIZE, radarPage * PAGE_SIZE);

  // Master Bottom Ledger (5/page + Search)
  const filteredLedger = useMemo(() => {
    let base = [];
    if (ledgerTab === 'grn') base = grnRecords;
    else if (ledgerTab === 'upcoming') base = upcomingDeliveries;
    else if (ledgerTab === 'po') base = poRecords;
    else if (ledgerTab === 'returns') base = purchaseReturns;
    else if (ledgerTab === 'rm') base = rmStockList;
    else base = adjustmentsList;

    const q = ledgerSearch.toLowerCase().trim();
    if (!q) return base;
    return base.filter((row) =>
      [
        row.referenceNo,
        row.poRef,
        row.grnRef,
        row.name,
        row.materialName,
        row.code,
        row.materialCode,
        row.category,
        row.supplierName,
        row.receiverName,
        row.userName,
        row.status,
        row.deliveredStatus,
        row.invoiceNumber,
        row.returnReason
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q))
    );
  }, [ledgerTab, ledgerSearch, grnRecords, upcomingDeliveries, poRecords, purchaseReturns, rmStockList, adjustmentsList]);

  const ledgerTotalPages = Math.max(1, Math.ceil(filteredLedger.length / PAGE_SIZE));
  const paginatedLedger = filteredLedger.slice((ledgerPage - 1) * PAGE_SIZE, ledgerPage * PAGE_SIZE);

  if (isLoading && !data) {
    return (
      <div className="min-h-screen w-full bg-[#F3F5F7] dark:bg-slate-950 p-3 sm:p-5 lg:p-6 space-y-4">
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
      {/* ── 1. TOP 4 EXECUTIVE SUMMARY CARDS (PO, UPCOMING DELIVERIES, GRN RECORDS, RM STOCK) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3" aria-label="Material Receiver Summary Strip">
        {/* Card 1: Purchase Orders */}
        <div
          onClick={() => navigate(poRoute)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0A6ED1] dark:hover:border-blue-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Purchase Orders"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-blue-50 text-[#0A6ED1] dark:bg-blue-950 dark:text-blue-300 shrink-0">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Purchase Orders (RM Pipeline)
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {poSummary.totalCount || 0}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">POs</span>{' '}
                <span className="text-xs font-bold text-[#0A6ED1] dark:text-blue-400">
                  ({fmtINR(poSummary.totalValue)})
                </span>
              </div>
              <div className="text-[10.5px] font-semibold mt-0.5 truncate">
                <span className="text-emerald-700 dark:text-emerald-400">Paid: {fmtINR(poSummary.paidAmount)}</span> •{' '}
                <span className="text-amber-600 dark:text-amber-400">Unpaid: {fmtINR(poSummary.unpaidAmount)}</span>
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0A6ED1] group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 2: Upcoming & Active Deliveries */}
        <div
          onClick={() => navigate(upcomingRoute)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Upcoming Deliveries"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-300 shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                Upcoming &amp; Gate Deliveries
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {delSummary.activePendingCount || 0}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">Pending</span>{' '}
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  / {delSummary.deliveredCount || 0} Delivered
                </span>
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 truncate">
                Awaiting: <strong>{delSummary.awaitingCount || 0}</strong> • Partial: <strong>{delSummary.partialCount || 0}</strong> • Overdue: <strong className="text-rose-600">{delSummary.overdueCount || 0}</strong>
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 3: GRN Gate Receipts */}
        <div
          onClick={() => navigate(grnRoute)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open Complete GRN Records"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                GRN Records &amp; Received Qty
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-emerald-700 dark:text-emerald-300 truncate">
                {grnSummary.totalGrns || 0}{' '}
                <span className="text-[11px] font-normal text-slate-500 font-sans">
                  GRNs ({fmtNum(grnSummary.totalReceivedQty, 1)} qty)
                </span>
              </div>
              <div className="text-[10.5px] text-emerald-700 dark:text-emerald-400 font-semibold mt-0.5 truncate">
                Approved: <strong>{grnSummary.approvedCount || 0}</strong> • Pending Lab: <strong>{grnSummary.pendingLabCount || 0}</strong> • Short: <strong>{grnSummary.shortDeliveryCount || 0}</strong>
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>

        {/* Card 4: RM Stock & Shelf-Life */}
        <div
          onClick={() => navigate(rmStockRoute)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-lg p-3 sm:p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer flex items-center justify-between gap-2 group min-w-0"
          title="Open RM Stock & Batches"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
                RM Store Stock &amp; Valuation
              </div>
              <div className="text-lg sm:text-xl font-mono font-black text-slate-900 dark:text-white truncate">
                {fmtINR(s.rmTotalValue)}{' '}
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  • {s.totalRmItems || 0} Items
                </span>
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-slate-300 font-semibold mt-0.5 truncate">
                Batches: <strong>{batchSummary.availableBatches || 0}</strong> • Low: <strong className="text-amber-600">{s.lowStockCount || 0}</strong> • Critical: <strong className="text-rose-600">{s.criticalCount || 0}</strong>
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all shrink-0" />
        </div>
      </div>

      {/* ── 2. SLIM RESPONSIVE PERIOD FILTER, QUICK LINKS & LIVE REFRESH BAR ── */}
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
            onClick={() => navigate(upcomingRoute)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold cursor-pointer"
          >
            <Truck className="w-3 h-3" />
            <span>Upcoming ({delSummary.activePendingCount || 0})</span>
          </button>

          <button
            type="button"
            onClick={() => navigate(grnRoute)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold cursor-pointer"
          >
            <ClipboardList className="w-3 h-3" />
            <span>GRNs ({grnSummary.totalGrns || 0})</span>
          </button>

          <button
            type="button"
            onClick={() => navigate(poRoute)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0A6ED1] hover:bg-blue-700 text-white text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
          >
            <ShoppingCart className="w-3 h-3" />
            <span>POs ({poSummary.totalCount || 0})</span>
          </button>

          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Reload & check live database"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0A6ED1] ${isFetching ? 'animate-spin' : ''}`} />
            <span>{isFetching ? 'Checking...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Live Error Banner */}
      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>⚠️ Failed to load inventory &amp; receiving data: {error.message}</span>
          <button type="button" onClick={() => refetch()} className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-bold cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {/* Period Empty-Data Guard Banner */}
      {!isLoading && !error && !d.hasScopedActivity && d.hasAnyData && (
        <div className="p-3 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              No PO/GRN activity in the selected period ({period}), while <strong>{poSummary.allTimeCount || 0} POs</strong> and{' '}
              <strong>{grnSummary.allTimeGrns || 0} GRN records</strong> exist across All Time.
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

      {/* ── 4. 6 OPERATIONAL RECEIVING & STORE KPI TILES ── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <KpiTile
          title="Awaiting Deliveries"
          value={delSummary.awaitingCount || 0}
          sub={`${delSummary.expectedTodayCount || 0} Expected Today`}
          extraSub={`Overdue: ${delSummary.overdueCount || 0} POs`}
          icon={Clock}
          accent="#0A6ED1"
          loading={isLoading}
          onClick={() => navigate(upcomingRoute)}
        />
        <KpiTile
          title="Partial Deliveries"
          value={delSummary.partialCount || 0}
          sub={`${fmtNum(delSummary.awaitingQty, 1)} Balance Pending`}
          extraSub="Multi-trip POs open"
          icon={Truck}
          accent="#F59E0B"
          loading={isLoading}
          onClick={() => navigate(upcomingRoute)}
        />
        <KpiTile
          title="Delivered POs"
          value={delSummary.deliveredCount || 0}
          sub={`${fmtNum(poSummary.totalReceivedQty, 1)} Total Recd Qty`}
          pill={{
            text: `${poSummary.approvedCount || 0} Approved POs`,
            type: 'good'
          }}
          icon={CheckCircle2}
          accent="#10B981"
          loading={isLoading}
          onClick={() => navigate(poRoute)}
        />
        <KpiTile
          title="GRN Stock Uploaded"
          value={`${grnSummary.uploadedStockCount || 0} / ${grnSummary.totalGrns || 0}`}
          sub={`Exempt: ${grnSummary.exemptCount || 0} • Pending Lab: ${grnSummary.pendingLabCount || 0}`}
          extraSub={`Short Deliveries: ${grnSummary.shortDeliveryCount || 0}`}
          icon={ShieldCheck}
          accent="#4F46E5"
          loading={isLoading}
          onClick={() => navigate(grnRoute)}
        />
        <KpiTile
          title="Purchase Returns"
          value={retSummary.totalCount || 0}
          sub={`${retSummary.pendingCount || 0} Pending • ${retSummary.closedCount || 0} Closed`}
          extraSub={`Return Qty: ${fmtNum(retSummary.totalReturnQty, 1)}`}
          icon={RotateCcw}
          accent="#EC4899"
          loading={isLoading}
          onClick={() => navigate(returnsRoute)}
        />
        <KpiTile
          title="RM Low & Expiry"
          value={(s.lowStockCount || 0) + (s.criticalCount || 0)}
          sub={`${s.criticalCount || 0} Critical • ${s.lowStockCount || 0} Low`}
          extraSub={`Expired Lots: ${batchSummary.expiredBatches || 0} • <=30d: ${batchSummary.expiring30dBatches || 0}`}
          icon={AlertTriangle}
          accent="#EF4444"
          loading={isLoading}
          onClick={() => navigate(canOpenRmStock ? '/rm/stock/low?from=inventory' : rmStockRoute)}
        />
      </div>

      {/* ── 5. COMPARATIVE ANALYTICS CHARTS (7 COLS + 5 COLS) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-7 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Comparative Procurement & Gate Analytics"
            title={comparativeChart.title}
            icon={BarChart3}
            redirectRoute={grnRoute}
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'monthly_docs', label: 'PO vs GRN' },
                  { id: 'monthly_qty', label: 'Qty Trend' },
                  { id: 'daily_gate', label: '14D Gate' },
                  { id: 'expiry_health', label: 'Lot Expiry' }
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
            {!comparativeChart.data || comparativeChart.data.length === 0 ? (
              <div className="h-64 sm:h-72 flex items-center justify-center text-xs text-slate-400">
                No chart records available.
              </div>
            ) : (
              <div className="h-64 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={comparativeChart.data} margin={{ top: 10, right: 8, bottom: 0, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey={comparativeChart.xKey} tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} />
                    <RechartsTooltip {...TT} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {comparativeChart.bars.map((b) => (
                      <Bar key={b.key} dataKey={b.key} name={b.name} fill={b.color} radius={[4, 4, 0, 0]} maxBarSize={36}>
                        {comparativeChart.useCellColors &&
                          comparativeChart.data.map((entry, idx) => (
                            <Cell key={`inv-cell-${idx}`} fill={entry.fill || b.color} />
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
            eyebrow="Fulfillment, Lab Clearance & Stock Mix"
            title={pieConfig.title}
            icon={Layers}
            redirectRoute={upcomingRoute}
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'po_fulfillment', label: 'Deliveries' },
                  { id: 'grn_status', label: 'GRN Lab' },
                  { id: 'rm_health', label: 'RM Stock' }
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
              <div className="h-64 sm:h-72 flex items-center justify-center text-xs text-slate-400">
                No breakdown records available.
              </div>
            ) : (
              <div className="h-64 sm:h-72 w-full flex flex-col">
                <div className="flex-1 min-h-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieConfig.data}
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={84}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {pieConfig.data.map((_, i) => (
                          <Cell key={`inv-pie-${i}`} fill={PIE_PALETTE[i % PIE_PALETTE.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip {...TT} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="text-center text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  Total in view: <strong className="font-mono text-slate-900 dark:text-white">{pieConfig.total}</strong>
                </div>
              </div>
            )}
          </FioriCard>
        </div>
      </div>

      {/* ── 6. UPCOMING DELIVERIES PIPELINE + RM STOCK / EXPIRY RADAR (6 + 6, 5 ROWS/PAGE) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-6 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Gate Receiving Queue"
            title={`Upcoming & Delivered POs (${filteredDeliveries.length})`}
            icon={Truck}
            redirectRoute={upcomingRoute}
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'all', label: `All (${upcomingDeliveries.length})` },
                  { id: 'awaiting', label: `Awaiting (${delSummary.awaitingCount || 0})` },
                  { id: 'partial', label: `Partial (${delSummary.partialCount || 0})` },
                  { id: 'delivered', label: `Delivered (${delSummary.deliveredCount || 0})` }
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDeliveryFilter(t.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      deliveryFilter === t.id
                        ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            }
            footerContent={
              deliveryTotalPages > 1 ? (
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-[10px] text-slate-400">Page {deliveryPage}/{deliveryTotalPages}</span>
                  <Pagination currentPage={deliveryPage} totalPages={deliveryTotalPages} onPageChange={setDeliveryPage} />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(upcomingRoute)}
                  className="text-[11px] font-bold text-[#0A6ED1] hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Full Upcoming Deliveries</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )
            }
          >
            {paginatedDeliveries.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">No deliveries matching filter.</div>
            ) : (
              <div className="space-y-2">
                {paginatedDeliveries.map((row) => {
                  const pill = getDeliveryPill(row);
                  const pct = row.totalOrderedQty > 0
                    ? Math.min(100, Math.round((row.totalReceivedQty / row.totalOrderedQty) * 100))
                    : (row.isFullyDelivered ? 100 : 0);
                  const targetUrl = !row.isFullyDelivered && canReceiveGate
                    ? `/grn/receive/${row.id}`
                    : (canOpenPo ? `/purchase-orders/${row.id}?from=inventory` : upcomingRoute);
                  return (
                    <div
                      key={row.id}
                      onClick={() => navigate(targetUrl)}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#0A6ED1] bg-slate-50/50 dark:bg-slate-800/30 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-black text-[#0A6ED1] dark:text-blue-400">{row.referenceNo}</span>
                          <FioriStatusPill status={pill.label} type={pill.type} size="xs" />
                          {row.grnRef && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              {row.grnRef}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{row.name}</div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          {row.supplierName} • Exp: {safeFormatDate(row.expectedDelivery)} • Recd: <strong className="text-slate-800 dark:text-slate-200">{fmtNum(row.totalReceivedQty, 1)}</strong>/{fmtNum(row.totalOrderedQty, 1)} {row.uom}
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${row.isFullyDelivered ? 'bg-emerald-500' : row.isOverdue ? 'bg-rose-500' : 'bg-[#0A6ED1]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-300">{pct}%</span>
                        {!row.isFullyDelivered && canReceiveGate ? (
                          <span className="px-2.5 py-1 rounded bg-[#0A6ED1] text-white text-[10.5px] font-bold flex items-center gap-1">
                            <Plus className="w-3 h-3" /> Receive
                          </span>
                        ) : (
                          <span className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                            <Eye className="w-3 h-3" /> View
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </FioriCard>
        </div>

        <div className="lg:col-span-6 flex flex-col min-w-0">
          <FioriCard
            eyebrow="Store Health & Batch Radar"
            title={
              radarTab === 'expiry'
                ? `RM Lot Shelf-Life (${expiryWatchlist.length})`
                : radarTab === 'adjustments'
                ? `Recent Stock Adjustments (${adjustmentsList.length})`
                : `Low & Critical RM Stock (${reorderAlerts.length})`
            }
            icon={Archive}
            redirectRoute={radarTab === 'expiry' ? '/rm/stock/expiry?from=inventory' : radarTab === 'adjustments' ? '/rm/stock-adjustment/list?from=inventory' : '/rm/stock/low?from=inventory'}
            updatedAt={dataUpdatedAt}
            action={
              <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {[
                  { id: 'low_stock', label: `Low RM (${reorderAlerts.length})` },
                  { id: 'expiry', label: `Expiry (${expiryWatchlist.length})` },
                  { id: 'adjustments', label: `Adj (${adjustmentsList.length})` }
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRadarTab(t.id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                      radarTab === t.id
                        ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            }
            footerContent={
              radarTotalPages > 1 ? (
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-[10px] text-slate-400">Page {radarPage}/{radarTotalPages}</span>
                  <Pagination currentPage={radarPage} totalPages={radarTotalPages} onPageChange={setRadarPage} />
                </div>
              ) : (
                <span className="text-[10px] text-slate-400 font-mono">
                  Batch Lots: {batchSummary.availableBatches || 0} Active • +{adjSummary.additionCount || 0} / -{adjSummary.subtractionCount || 0} Adj
                </span>
              )
            }
          >
            {paginatedRadar.length === 0 ? (
              <div className="py-10 text-center text-xs text-emerald-600 font-semibold">✅ All store items healthy</div>
            ) : (
              <div className="space-y-2">
                {paginatedRadar.map((row, idx) => (
                  <div
                    key={row.id || idx}
                    onClick={() => navigate(radarTab === 'expiry' ? '/rm/stock/expiry?from=inventory' : radarTab === 'adjustments' ? '/rm/stock-adjustment/list?from=inventory' : '/rm/stock/low?from=inventory')}
                    className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-[#0A6ED1] bg-slate-50/50 dark:bg-slate-800/30 transition-all cursor-pointer flex items-center justify-between gap-2"
                  >
                    {radarTab === 'low_stock' && (
                      <>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#0A6ED1]">{row.code}</span>
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{row.name}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 truncate">
                            {row.category} • Stock: <strong className="text-slate-800 dark:text-slate-200">{fmtNum(row.currentStock, 1)} {row.unit}</strong> • Alert: {fmtNum(row.alertLevel, 1)}
                          </div>
                        </div>
                        <FioriStatusPill status={getRmStatusPill(row.status).label} type={getRmStatusPill(row.status).type} size="xs" />
                      </>
                    )}
                    {radarTab === 'expiry' && (
                      <>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#0A6ED1]">{row.batchNumber}</span>
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{row.rawMaterialName}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 truncate">
                            Net: <strong>{fmtNum(row.netQty, 1)} {row.uom}</strong> • Exp: {safeFormatDate(row.expiryDate)} {row.poRef ? `• ${row.poRef}` : ''}
                          </div>
                        </div>
                        <FioriStatusPill
                          status={row.daysLeft <= 0 ? 'EXPIRED' : `${row.daysLeft}d left`}
                          type={row.daysLeft <= 0 ? 'critical' : row.daysLeft <= 30 ? 'warning' : 'good'}
                          size="xs"
                        />
                      </>
                    )}
                    {radarTab === 'adjustments' && (
                      <>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] font-bold text-[#0A6ED1]">{row.materialCode}</span>
                            <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{row.materialName}</span>
                          </div>
                          <div className="text-[10.5px] text-slate-500 truncate">
                            {row.userName} • {safeFormatDate(row.createdAt)} {row.notes ? `• ${row.notes}` : ''}
                          </div>
                        </div>
                        <FioriStatusPill
                          status={`${row.type === 'ADDITION' ? '+' : '-'}${fmtNum(row.quantity, 1)}`}
                          type={row.type === 'ADDITION' ? 'good' : 'warning'}
                          size="xs"
                        />
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </FioriCard>
        </div>
      </div>

      {/* ── 7. COMPLETE MATERIAL RECEIVER LEDGER (ALL GRNs, UPCOMING, POs, RETURNS, RM STOCK & ADJUSTMENTS • 5 ROWS/PAGE) ── */}
      <FioriCard
        eyebrow="Complete Gate Receiving, Procurement & Store Registry"
        title={`Inbound Deliveries, POs, GRNs & Store Stock (${filteredLedger.length})`}
        icon={Activity}
        redirectRoute={
          ledgerTab === 'grn' ? grnRoute
          : ledgerTab === 'upcoming' ? upcomingRoute
          : ledgerTab === 'po' ? poRoute
          : ledgerTab === 'returns' ? returnsRoute
          : rmStockRoute
        }
        updatedAt={dataUpdatedAt}
        stretch={false}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {[
                { id: 'grn', label: `GRN Records (${grnRecords.length})` },
                { id: 'upcoming', label: `Deliveries (${upcomingDeliveries.length})` },
                { id: 'po', label: `Purchase Orders (${poRecords.length})` },
                { id: 'returns', label: `Returns (${purchaseReturns.length})` },
                { id: 'rm', label: `RM Stock (${rmStockList.length})` },
                { id: 'adjustments', label: `Adj (${adjustmentsList.length})` }
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLedgerTab(t.id)}
                  className={`px-2 sm:px-2.5 py-1 rounded-md text-[10.5px] font-bold transition-all cursor-pointer ${
                    ledgerTab === t.id
                      ? 'bg-white dark:bg-slate-900 text-[#0A6ED1] dark:text-blue-400 shadow-2xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative w-44 sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search PO, GRN, supplier, RM..."
                className="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-hidden focus:ring-1 focus:ring-[#0A6ED1]"
              />
            </div>
          </div>
        }
        footerContent={
          <div className="flex items-center gap-3 flex-wrap">
            <button type="button" onClick={() => navigate(upcomingRoute)} className="text-[11px] font-bold text-[#0A6ED1] hover:underline flex items-center gap-1 cursor-pointer">
              <span>Upcoming Deliveries</span><ArrowRight className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => navigate(grnRoute)} className="text-[11px] font-bold text-emerald-600 hover:underline flex items-center gap-1 cursor-pointer">
              <span>Full GRN Archive</span><ArrowRight className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => navigate(poRoute)} className="text-[11px] font-bold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer">
              <span>Purchase Orders</span><ArrowRight className="w-3 h-3" />
            </button>
          </div>
        }
      >
        {/* Mobile Stacked Cards (< md) */}
        <div className="md:hidden space-y-2.5">
          {paginatedLedger.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No records match the selected view.</div>
          ) : (
            paginatedLedger.map((row, idx) => (
              <div
                key={`mob-inv-${row.id || idx}`}
                onClick={() => {
                  if (ledgerTab === 'grn' && canOpenGrn) navigate(`/grn/view/${row.id}?from=inventory`);
                  else if (ledgerTab === 'upcoming') {
                    if (!row.isFullyDelivered && canReceiveGate) navigate(`/grn/receive/${row.id}`);
                    else if (canOpenPo) navigate(`/purchase-orders/${row.id}?from=inventory`);
                  } else if (ledgerTab === 'po' && canOpenPo) navigate(`/purchase-orders/${row.id}?from=inventory`);
                  else if (ledgerTab === 'returns') navigate(returnsRoute);
                  else if (ledgerTab === 'rm') navigate(rmStockRoute);
                  else navigate(canOpenRmStock ? '/rm/stock-adjustment/list?from=inventory' : rmStockRoute);
                }}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5 text-xs cursor-pointer"
              >
                {ledgerTab === 'grn' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.referenceNo}</span>
                      <FioriStatusPill status={row.isExempt ? 'EXEMPT' : row.status} type={getGrnPillType(row.status)} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.materialName} • {fmtNum(row.receivedQty, 1)} {row.uom}</div>
                    <div className="text-[10.5px] text-slate-500">PO: {row.poRef} • {row.supplierName} • {safeFormatDate(row.receivedDate)}</div>
                  </>
                )}
                {ledgerTab === 'upcoming' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.referenceNo}</span>
                      <FioriStatusPill status={getDeliveryPill(row).label} type={getDeliveryPill(row).type} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.name}</div>
                    <div className="text-[10.5px] text-slate-500">{row.supplierName} • Recd {fmtNum(row.totalReceivedQty, 1)}/{fmtNum(row.totalOrderedQty, 1)} {row.uom} • Exp: {safeFormatDate(row.expectedDelivery)}</div>
                  </>
                )}
                {ledgerTab === 'po' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.referenceNo}</span>
                      <FioriStatusPill status={row.status} type={row.status === 'APPROVED' ? 'good' : 'in-progress'} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.name} • {fmtINR(row.amount)}</div>
                    <div className="text-[10.5px] text-slate-500">{row.supplierName} • {fmtNum(row.totalReceivedQty, 1)}/{fmtNum(row.totalOrderedQty, 1)} {row.uom} • {row.paymentStatus}</div>
                  </>
                )}
                {ledgerTab === 'returns' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.referenceNo}</span>
                      <FioriStatusPill status={row.status} type={row.status === 'CLOSED' ? 'good' : 'warning'} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.materialName} • {fmtNum(row.returnQty, 1)} {row.uom}</div>
                    <div className="text-[10.5px] text-slate-500">PO: {row.poRef} • GRN: {row.grnRef} • {row.returnReason}</div>
                  </>
                )}
                {ledgerTab === 'rm' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.code}</span>
                      <FioriStatusPill status={getRmStatusPill(row.status).label} type={getRmStatusPill(row.status).type} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.name}</div>
                    <div className="text-[10.5px] text-slate-500">{row.category} • Stock: {fmtNum(row.currentStock, 1)} {row.unit} • Val: {fmtINR(row.value)}</div>
                  </>
                )}
                {ledgerTab === 'adjustments' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-[#0A6ED1]">{row.materialCode}</span>
                      <FioriStatusPill status={row.type} type={row.type === 'ADDITION' ? 'good' : 'warning'} size="xs" />
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white">{row.materialName} ({row.type === 'ADDITION' ? '+' : '-'}{fmtNum(row.quantity, 1)})</div>
                    <div className="text-[10.5px] text-slate-500">{row.userName} • {safeFormatDate(row.createdAt)}</div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              {ledgerTab === 'grn' && (
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3">GRN Ref</th>
                  <th className="py-2 px-3">PO Ref</th>
                  <th className="py-2 px-3">Material &amp; Supplier</th>
                  <th className="py-2 px-3">Qty Recd</th>
                  <th className="py-2 px-3">Receiver / Invoice</th>
                  <th className="py-2 px-3">Lab &amp; Stock Status</th>
                  <th className="py-2 px-3">Received On</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              )}
              {ledgerTab === 'upcoming' && (
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3">PO Ref</th>
                  <th className="py-2 px-3">Raw Material</th>
                  <th className="py-2 px-3">Supplier</th>
                  <th className="py-2 px-3">Expected Date</th>
                  <th className="py-2 px-3">Ordered / Recd / Pending</th>
                  <th className="py-2 px-3">Latest GRN</th>
                  <th className="py-2 px-3">Delivery Status</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              )}
              {ledgerTab === 'po' && (
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3">PO Ref</th>
                  <th className="py-2 px-3">Raw Material</th>
                  <th className="py-2 px-3">Supplier</th>
                  <th className="py-2 px-3">Ordered / Recd Qty</th>
                  <th className="py-2 px-3">PO Amount &amp; Payment</th>
                  <th className="py-2 px-3">PO &amp; Delivery</th>
                  <th className="py-2 px-3">Expected / Raised</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              )}
              {ledgerTab === 'returns' && (
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3">Return Ref</th>
                  <th className="py-2 px-3">PO / GRN</th>
                  <th className="py-2 px-3">Material &amp; Supplier</th>
                  <th className="py-2 px-3">Return Qty</th>
                  <th className="py-2 px-3">Reason</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Date</th>
                </tr>
              )}
              {ledgerTab === 'rm' && (
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Raw Material</th>
                  <th className="py-2 px-3">Category</th>
                  <th className="py-2 px-3">Current Stock</th>
                  <th className="py-2 px-3">Reorder Level</th>
                  <th className="py-2 px-3">Rate / Value</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              )}
              {ledgerTab === 'adjustments' && (
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Raw Material</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Quantity</th>
                  <th className="py-2 px-3">Notes</th>
                  <th className="py-2 px-3">Updated By</th>
                  <th className="py-2 px-3">Date</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {paginatedLedger.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No records match your search/filter.
                  </td>
                </tr>
              ) : (
                paginatedLedger.map((row, idx) => {
                  if (ledgerTab === 'grn') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2 px-3 font-mono font-bold text-[#0A6ED1]">{row.referenceNo}</td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{row.poRef}</td>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900 dark:text-white truncate max-w-[200px]">{row.materialName}</div>
                          <div className="text-[10.5px] text-slate-500 truncate max-w-[200px]">{row.supplierName}</div>
                        </td>
                        <td className="py-2 px-3 font-mono">
                          <strong className="text-slate-900 dark:text-white">{fmtNum(row.receivedQty, 1)} {row.uom}</strong>
                          {row.isShortDelivery && <span className="ml-1 text-[9.5px] px-1 py-0.5 rounded bg-amber-100 text-amber-700 font-bold">SHORT</span>}
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                          <div>{row.receiverName}</div>
                          <div className="text-[10px] font-mono text-slate-400">{row.invoiceNumber || row.challanNumber || row.vehicleNumber || '—'}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1 flex-wrap">
                            <FioriStatusPill status={row.status} type={getGrnPillType(row.status)} size="xs" />
                            <FioriStatusPill status={row.inventoryStatus === 'UPLOADED' ? 'STOCK IN' : 'PENDING'} type={row.inventoryStatus === 'UPLOADED' ? 'good' : 'neutral'} size="xs" />
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{safeFormatDate(row.receivedDate)}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(canOpenGrn ? `/grn/view/${row.id}?from=inventory` : poRoute)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 hover:text-[#0A6ED1] hover:border-[#0A6ED1] cursor-pointer"
                            title="View GRN"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  if (ledgerTab === 'upcoming') {
                    const pill = getDeliveryPill(row);
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2 px-3 font-mono font-bold text-[#0A6ED1]">{row.referenceNo}</td>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-white truncate max-w-[190px]">{row.name}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 truncate max-w-[160px]">{row.supplierName}</td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">{safeFormatDate(row.expectedDelivery)}</td>
                        <td className="py-2 px-3 font-mono">
                          <span>{fmtNum(row.totalOrderedQty, 1)}</span> /{' '}
                          <strong className="text-emerald-600">{fmtNum(row.totalReceivedQty, 1)}</strong> /{' '}
                          <span className="text-amber-600">{fmtNum(row.pendingQty, 1)} {row.uom}</span>
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500">{row.grnRef || '—'}</td>
                        <td className="py-2 px-3">
                          <FioriStatusPill status={pill.label} type={pill.type} size="xs" />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(!row.isFullyDelivered && canReceiveGate ? `/grn/receive/${row.id}` : (canOpenPo ? `/purchase-orders/${row.id}?from=inventory` : upcomingRoute))}
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:border-[#0A6ED1] text-[#0A6ED1] font-bold text-[10.5px] cursor-pointer"
                          >
                            {!row.isFullyDelivered && canReceiveGate ? 'Receive' : 'View PO'}
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  if (ledgerTab === 'po') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2 px-3 font-mono font-bold text-[#0A6ED1]">{row.referenceNo}</td>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-white truncate max-w-[190px]">{row.name}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300 truncate max-w-[160px]">{row.supplierName}</td>
                        <td className="py-2 px-3 font-mono">
                          {fmtNum(row.totalReceivedQty, 1)} / {fmtNum(row.totalOrderedQty, 1)} {row.uom}
                        </td>
                        <td className="py-2 px-3 font-mono">
                          <strong className="text-slate-900 dark:text-white">{fmtINR(row.amount)}</strong>
                          <div className="text-[10px] text-slate-400">{row.paymentStatus}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-1 flex-wrap">
                            <FioriStatusPill status={row.status} type={row.status === 'APPROVED' ? 'good' : 'in-progress'} size="xs" />
                            <FioriStatusPill status={getDeliveryPill(row).label} type={getDeliveryPill(row).type} size="xs" />
                          </div>
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{safeFormatDate(row.expectedDelivery)}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(canOpenPo ? `/purchase-orders/${row.id}?from=inventory` : poRoute)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 hover:text-[#0A6ED1] hover:border-[#0A6ED1] cursor-pointer"
                            title="View Purchase Order"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  }

                  if (ledgerTab === 'returns') {
                    return (
                      <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-2 px-3 font-mono font-bold text-[#0A6ED1]">{row.referenceNo}</td>
                        <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">{row.poRef} / {row.grnRef}</td>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900 dark:text-white">{row.materialName}</div>
                          <div className="text-[10px] text-slate-500">{row.supplierName}</div>
                        </td>
                        <td className="py-2 px-3 font-mono font-bold">{fmtNum(row.returnQty, 1)} {row.uom}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.returnReason}</td>
                        <td className="py-2 px-3"><FioriStatusPill status={row.status} type={row.status === 'CLOSED' ? 'good' : 'warning'} size="xs" /></td>
                        <td className="py-2 px-3 font-mono text-slate-500">{safeFormatDate(row.returnDate)}</td>
                      </tr>
                    );
                  }

                  if (ledgerTab === 'rm') {
                    const pill = getRmStatusPill(row.status);
                    return (
                      <tr key={row.id || idx} onClick={() => navigate(rmStockRoute)} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer">
                        <td className="py-2 px-3 font-mono font-bold text-[#0A6ED1]">{row.code}</td>
                        <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">{row.name}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.category}</td>
                        <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-white">{fmtNum(row.currentStock, 2)} {row.unit}</td>
                        <td className="py-2 px-3 font-mono text-slate-500">{fmtNum(row.alertLevel, 1)}</td>
                        <td className="py-2 px-3 font-mono">
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">{fmtINR(row.value)}</span>
                          <div className="text-[10px] text-slate-400">@{fmtINR(row.ratePerUnit)}</div>
                        </td>
                        <td className="py-2 px-3"><FioriStatusPill status={pill.label} type={pill.type} size="xs" /></td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={row.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-2 px-3 font-mono font-bold text-[#0A6ED1]">{row.materialCode}</td>
                      <td className="py-2 px-3 font-bold text-slate-900 dark:text-white">{row.materialName}</td>
                      <td className="py-2 px-3"><FioriStatusPill status={row.type} type={row.type === 'ADDITION' ? 'good' : 'warning'} size="xs" /></td>
                      <td className="py-2 px-3 font-mono font-bold">{row.type === 'ADDITION' ? '+' : '-'}{fmtNum(row.quantity, 1)}</td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300 truncate max-w-[200px]">{row.notes || '—'}</td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.userName}</td>
                      <td className="py-2 px-3 font-mono text-slate-500">{safeFormatDate(row.createdAt)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom 5-Row Pagination Bar */}
        {ledgerTotalPages > 1 && (
          <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <div>
              Showing <strong className="text-slate-800 dark:text-slate-200">{(ledgerPage - 1) * PAGE_SIZE + 1}</strong> to{' '}
              <strong className="text-slate-800 dark:text-slate-200">{Math.min(ledgerPage * PAGE_SIZE, filteredLedger.length)}</strong> of{' '}
              <strong className="text-slate-800 dark:text-slate-200">{filteredLedger.length}</strong> entries
            </div>
            <Pagination currentPage={ledgerPage} totalPages={ledgerTotalPages} onPageChange={setLedgerPage} />
          </div>
        )}
      </FioriCard>
    </div>
  );
}
