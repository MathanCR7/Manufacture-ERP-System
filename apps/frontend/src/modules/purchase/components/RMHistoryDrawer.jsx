import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { exportRMHistoryToExcel } from '../utils/exportRMHistoryExcel';
import { getConversionFactor } from '@/utils/uomConversion';
import Swal from 'sweetalert2';
import {
  X,
  Clock,
  Calendar,
  ShoppingCart,
  Truck,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  RefreshCw,
  Package,
  Layers,
  FileText,
  CheckCircle2,
  XCircle,
  Maximize2,
  Minimize2,
  Trash2,
  Cpu,
  User,
  ArrowDownRight,
  ArrowUpRight,
  TrendingUp,
  Inbox,
  Warehouse,
  IndianRupee,
  RotateCcw,
  FileSpreadsheet,
  Download,
  ShoppingBag
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function RMHistoryDrawer({ 
  materialId, 
  isOpen, 
  onClose,
  initialTab = 'timeline',
  targetBatch = null
}) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState(initialTab || 'timeline');
  const [isExpanded, setIsExpanded] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Sync activeTab when initialTab or isOpen changes
  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab, materialId]);

  // Fetch full history from backend
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['rm-history', materialId],
    queryFn: async () => {
      if (!materialId) return null;
      const res = await api.get(`/rm-stock/${materialId}/history`);
      return res.data;
    },
    enabled: !!materialId && isOpen,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  // All Hooks must execute unconditionally at the top level before any early return
  const rawProductionUsages = data?.productionUsages || [];
  const productionUsages = useMemo(() => {
    const seen = new Set();
    return rawProductionUsages.filter((u, idx) => {
      const key = `${u.batchId || u.batchNumber}_${u.id || idx}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [rawProductionUsages]);

  if (!isOpen) return null;

  const formatUOM = (uom) => {
    if (!uom) return '';
    const str = String(uom).trim();
    if (/^[0-9a-fA-F-]{32,36}$/.test(str)) {
      return 'Nos';
    }
    return str;
  };

  const material = data?.material;
  const materialUnit = formatUOM(material?.unit);
  const convFactor = getConversionFactor(materialUnit, material?.alternateUom, material?.conversionFactor);
  const summary = data?.summary;
  const timeline = data?.timeline || [];
  const purchases = data?.purchases || [];
  const grnReceipts = data?.grnReceipts || [];
  const batches = data?.batches || [];
  const labReports = data?.labReports || [];
  const stockAdjustments = data?.stockAdjustments || [];
  const wasteRecords = data?.wasteRecords || [];
  const purchaseReturns = data?.purchaseReturns || [];
  const resales = data?.resales || [];

  const formatDate = (d) => {
    if (!d) return '—';
    try {
      const date = new Date(d);
      return date.toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return String(d);
    }
  };

  const formatShortDate = (d) => {
    if (!d) return '—';
    try {
      return new Date(d).toLocaleDateString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return String(d);
    }
  };

  const formatCurrency = (val) => {
    return '₹' + Number(val || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  };

  const isUsageCancelled = (usage) => (
    Boolean(usage?.isCancelled) ||
    String(usage?.batchStatus || '').trim().toLowerCase() === 'cancelled' ||
    String(usage?.usageStatus || '').trim().toUpperCase() === 'CANCELLED'
  );

  const isUsageCompleted = (usage) => {
    if (isUsageCancelled(usage)) return false;
    const s = String(usage?.batchStatus || '').trim().toLowerCase();
    const us = String(usage?.usageStatus || '').trim().toUpperCase();
    return (
      us === 'CONSUMED' ||
      Boolean(usage?.isDayCompleted) ||
      ['completed', 'qc_exempt', 'closed', 'yield completed', 'yielded'].includes(s)
    );
  };

  const isUsageInProgress = (usage) => {
    if (isUsageCancelled(usage) || isUsageCompleted(usage)) return false;
    const s = String(usage?.batchStatus || '').trim().toLowerCase();
    return ['in progress', 'planned', 'draft', 'running', 'paused', 'active', 'hold'].includes(s);
  };

  const getBatchStatusMeta = (usage) => {
    if (isUsageCancelled(usage)) {
      return {
        key: 'cancelled',
        label: 'Production Cancelled',
        shortLabel: 'Cancelled',
        badgeClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-900',
        noteClass: 'text-rose-500 dark:text-rose-400',
        note: 'Stock Released',
        icon: AlertCircle
      };
    }
    if (isUsageCompleted(usage)) {
      return {
        key: 'completed',
        label: 'Production Yielded',
        shortLabel: 'Yield Completed',
        badgeClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        noteClass: 'text-emerald-600 dark:text-emerald-400',
        note: 'Stock Deducted',
        icon: CheckCircle2
      };
    }
    return {
      key: 'in_progress',
      label: 'In Progress',
      shortLabel: 'In Progress',
      badgeClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800',
      noteClass: 'text-amber-600 dark:text-amber-400',
      note: 'Pending Yield',
      icon: Clock
    };
  };

  const handleExportExcel = async () => {
    if (!material || !data) return;

    try {
      setIsExporting(true);
      const fileName = await exportRMHistoryToExcel(data);
      Swal.fire({
        icon: 'success',
        title: 'Excel Export Complete!',
        text: `Full lifecycle audit report exported: ${fileName}`,
        timer: 3500,
        showConfirmButton: false,
        toast: true,
        position: 'top-end'
      });
    } catch (err) {
      console.error('Failed to export raw material history:', err);
      Swal.fire({
        icon: 'error',
        title: 'Export Failed',
        text: err.message || 'An error occurred while generating the Excel report.'
      });
    } finally {
      setIsExporting(false);
    }
  };

  const getTimelineIcon = (type) => {
    switch (type) {
      case 'PURCHASE_ORDER':
        return <ShoppingCart className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'GRN_RECEIVE':
        return <Truck className="w-4 h-4 text-teal-600 dark:text-teal-400" />;
      case 'INVENTORY_BATCH':
        return <Warehouse className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      case 'LAB_QC':
        return <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
      case 'STOCK_ADJUSTMENT':
        return <RotateCcw className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />;
      case 'RM_WASTE':
        return <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />;
      case 'PRODUCTION_USAGE':
        return <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
      case 'PURCHASE_RETURN':
        return <RotateCcw className="w-4 h-4 text-red-600 dark:text-red-400" />;
      case 'RESALE_OUTFLOW':
        return <ShoppingBag className="w-4 h-4 text-purple-600 dark:text-purple-400" />;
      default:
        return <Clock className="w-4 h-4 text-slate-500" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden print:static print:inset-auto print:overflow-visible">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity animate-in fade-in duration-200 print:hidden"
        onClick={onClose}
      />

      {/* Drawer Container */}
      <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-10 print:static print:inset-auto print:pl-0">
        <div 
          className={`w-screen ${
            isExpanded ? 'max-w-6xl' : 'max-w-4xl'
          } bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col h-full transition-all duration-300 ease-out animate-in slide-in-from-right duration-300 print:max-w-full print:shadow-none print:border-none`}
        >
          {/* ────────────────── TOP STICKY HEADER ────────────────── */}
          <div className="px-5 py-4 sm:px-6 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm shrink-0 z-10 flex items-center justify-between gap-4 print:border-b-2 print:border-slate-300">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 shadow-sm">
                <Package className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight truncate">
                    {material?.name || 'Raw Material Lifecycle History'}
                  </h2>
                  {material?.code && (
                    <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {material.code}
                    </span>
                  )}
                  {material?.category && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900">
                      {material.category}
                    </span>
                  )}
                  {targetBatch && (
                    <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 flex items-center gap-1 shadow-xs animate-pulse">
                      <Warehouse className="w-3 h-3" />
                      Batch: {targetBatch}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  Comprehensive audit trail • Purchases, Gate Inward, QC Reports, Batches, Adjustments & Usages
                </p>
              </div>
            </div>

            {/* Header Action Buttons */}
            <div className="flex items-center gap-1.5 shrink-0 print:hidden">
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                title="Refresh history data"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={handleExportExcel}
                disabled={isExporting || isFetching || !material}
                title="Export Complete Lifecycle Report to Excel (.xlsx)"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/80 transition-colors cursor-pointer shadow-xs disabled:opacity-50"
              >
                <FileSpreadsheet className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 ${isExporting ? 'animate-bounce' : ''}`} />
                <span className="hidden sm:inline">{isExporting ? 'Exporting...' : 'Export Excel'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsExpanded(prev => !prev)}
                title={isExpanded ? "Collapse width" : "Expand width"}
                className="hidden lg:flex p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onClose}
                title="Close drawer"
                className="p-2 rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer ml-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* ────────────────── SCROLLABLE BODY ────────────────── */}
          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 space-y-6">
            {isLoading ? (
              <div className="py-24 flex flex-col items-center justify-center space-y-3">
                <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin" />
                <p className="text-sm text-slate-500 font-medium">Loading lifecycle history...</p>
              </div>
            ) : error ? (
              <div className="py-12 px-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-center space-y-3">
                <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
                <h3 className="text-base font-bold text-rose-800 dark:text-rose-300">Failed to load material history</h3>
                <p className="text-xs text-rose-600 dark:text-rose-400 max-w-md mx-auto">
                  {error.response?.data?.error || error.message || 'An error occurred while querying history data.'}
                </p>
                <Button variant="outline" size="sm" onClick={() => refetch()}>
                  Try Again
                </Button>
              </div>
            ) : (
              <>
                {/* ────────────────── EXECUTIVE KPI TILES ────────────────── */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
                  {/* Current Stock */}
                  <div className="p-3 rounded-2xl bg-gradient-to-br from-indigo-50/70 to-indigo-100/40 dark:from-indigo-950/40 dark:to-indigo-900/20 border border-indigo-100 dark:border-indigo-900/50 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                      <Warehouse className="w-3 h-3" /> Current Stock
                    </span>
                    <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-baseline gap-1">
                      {material?.currentStock?.toLocaleString()}
                      <span className="text-xs font-semibold text-slate-500 uppercase">{materialUnit}</span>
                    </div>
                    {material?.hasAlternateUom && material?.alternateUom && (
                      <div className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        ≈ {Number((Number(material?.currentStock || 0) * convFactor).toFixed(2)).toLocaleString()} {material?.alternateUom}
                      </div>
                    )}
                    <div className="text-[10px] text-indigo-700 dark:text-indigo-300 font-medium truncate">
                      Valued: {formatCurrency(material?.stockValue)}
                    </div>
                  </div>

                  {/* Total Purchased */}
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1">
                      <ShoppingCart className="w-3 h-3" /> Purchased
                    </span>
                    <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-baseline gap-1">
                      {summary?.totalPurchasedQty?.toLocaleString() || 0}
                      <span className="text-xs font-semibold text-slate-500 uppercase">{materialUnit}</span>
                    </div>
                    <div className="text-[10px] text-slate-500 font-medium truncate">
                      Total: {formatCurrency(summary?.totalPurchasedValue)}
                    </div>
                  </div>

                  {/* Total Inwarded (GRN) */}
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400 flex items-center gap-1">
                      <Truck className="w-3 h-3" /> Inwarded
                    </span>
                    <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-baseline gap-1">
                      {summary?.totalInwardedQty?.toLocaleString() || 0}
                      <span className="text-xs font-semibold text-slate-500 uppercase">{materialUnit}</span>
                    </div>
                    <div className="text-[10px] text-teal-600 dark:text-teal-400 font-medium">
                      {grnReceipts.length} GRN Receipts
                    </div>
                  </div>

                  {/* Consumed in Production */}
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <Cpu className="w-3 h-3" /> Consumed
                    </span>
                    <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-baseline gap-1">
                      {summary?.totalConsumedQty?.toLocaleString() || 0}
                      <span className="text-xs font-semibold text-slate-500 uppercase">{materialUnit}</span>
                    </div>
                    {material?.hasAlternateUom && material?.alternateUom && (
                      <div className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        ≈ {Number((Number(summary?.totalConsumedQty || 0) * convFactor).toFixed(2)).toLocaleString()} {material?.alternateUom}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-500 font-medium truncate flex items-center justify-between gap-1 flex-wrap">
                      <span>Cost: {formatCurrency(summary?.totalConsumedCost || 0)}</span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {productionUsages.some(isUsageCompleted) && (
                          <span className="text-emerald-600 font-bold text-[9px] bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.2 rounded border border-emerald-200 dark:border-emerald-800">
                            {productionUsages.filter(isUsageCompleted).length} Yielded
                          </span>
                        )}
                        {productionUsages.some(isUsageInProgress) && (
                          <span className="text-amber-600 font-bold text-[9px] bg-amber-50 dark:bg-amber-950/60 px-1.5 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                            {productionUsages.filter(isUsageInProgress).length} In Progress
                          </span>
                        )}
                        {productionUsages.some(isUsageCancelled) && (
                          <span className="text-rose-500 font-bold text-[9px] bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.2 rounded border border-rose-200 dark:border-rose-900">
                            {productionUsages.filter(isUsageCancelled).length} Cancelled
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Stock Adjustments */}
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400 flex items-center gap-1">
                      <RotateCcw className="w-3 h-3" /> Net Adjusted
                    </span>
                    <div className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-baseline gap-1">
                      {summary?.netAdjustedQty > 0 ? `+${summary.netAdjustedQty}` : (summary?.netAdjustedQty || 0)}
                      <span className="text-xs font-semibold text-slate-500 uppercase">{materialUnit}</span>
                    </div>
                    <div className="text-[10px] text-slate-500 font-medium truncate">
                      +{summary?.totalAdjustmentAddition || 0} / -{summary?.totalAdjustmentSubtraction || 0}
                    </div>
                  </div>

                  {/* Wastage */}
                  <div className={`p-3 rounded-2xl transition-all space-y-1 ${
                    (summary?.totalWastedQty || 0) > 0
                      ? 'bg-rose-50/90 dark:bg-rose-950/40 border-2 border-rose-300 dark:border-rose-800 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800'
                  }`}>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1">
                      <Trash2 className="w-3 h-3 text-rose-600" /> Wasted
                    </span>
                    <div className="text-base sm:text-lg font-black text-rose-600 dark:text-rose-400 flex items-baseline gap-1">
                      {summary?.totalWastedQty?.toLocaleString() || 0}
                      <span className="text-xs font-semibold text-rose-500 uppercase">{materialUnit}</span>
                    </div>
                    <div className="text-[10px] text-rose-600 dark:text-rose-400 font-bold truncate">
                      Loss: {formatCurrency(summary?.totalWastedLoss)}
                    </div>
                  </div>

                  {/* Resale & Dispatches */}
                  <div className={`p-3 rounded-2xl transition-all space-y-1 ${
                    (summary?.totalResaleQty || 0) > 0
                      ? 'bg-purple-50/90 dark:bg-purple-950/40 border-2 border-purple-300 dark:border-purple-800 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800'
                  }`}>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 flex items-center gap-1">
                      <ShoppingBag className="w-3 h-3 text-purple-600" /> Resale & Sold
                    </span>
                    <div className="text-base sm:text-lg font-black text-purple-700 dark:text-purple-300 flex items-baseline gap-1">
                      {summary?.totalResaleQty?.toLocaleString() || 0}
                      <span className="text-xs font-semibold text-purple-500 uppercase">{materialUnit}</span>
                    </div>
                    <div className="text-[10px] text-purple-600 dark:text-purple-400 font-bold truncate">
                      Value: {formatCurrency(summary?.totalResaleAmount || 0)} ({resales.length})
                    </div>
                  </div>
                </div>

                {/* ────────────────── EMPTY STATE IF NO HISTORY ────────────────── */}
                {!summary?.hasHistory ? (
                  <div className="py-14 px-6 rounded-3xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-center space-y-4">
                    <div className="w-16 h-16 mx-auto rounded-3xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-sm">
                      <Inbox className="w-8 h-8" />
                    </div>
                    <div className="space-y-1 max-w-md mx-auto">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        There is no history for this raw material yet
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        No purchase orders, GRN gate entries, lab QC inspections, inventory batches, manual stock adjustments, or manufacturing consumptions have been recorded for <span className="font-semibold text-slate-700 dark:text-slate-300">{material?.name}</span> ({material?.code}).
                      </p>
                    </div>

                    <div className="inline-flex flex-wrap items-center justify-center gap-2 pt-2">
                      <span className="text-[11px] px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium">
                        Current Stock: {material?.currentStock} {materialUnit}
                      </span>
                      <span className="text-[11px] px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium">
                        Alert Threshold: {material?.alertLevel} {materialUnit}
                      </span>
                      <span className="text-[11px] px-3 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 font-medium">
                        Standard Rate: {formatCurrency(material?.ratePerUnit)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* ────────────────── NAVIGATION TABS ────────────────── */}
                    <div className="border-b border-slate-200 dark:border-slate-800 print:hidden">
                      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-1 text-xs">
                        {[
                          { id: 'timeline', label: 'All Timeline', count: timeline.length, icon: Clock },
                          { id: 'purchases', label: 'Purchases (POs)', count: purchases.length, icon: ShoppingCart },
                          { id: 'grn', label: 'GRN & Batches', count: Math.max(grnReceipts.length, batches.length), icon: Truck },
                          { id: 'lab', label: 'Lab & QC Reports', count: labReports.length, icon: ShieldCheck },
                          { id: 'adjustments', label: 'Stock Adjustments', count: stockAdjustments.length, icon: RotateCcw },
                          { id: 'waste', label: 'RM Wastage', count: wasteRecords.length, icon: Trash2 },
                          { id: 'usage', label: 'Production Usage', count: productionUsages.length, icon: Cpu },
                          { id: 'resales', label: 'Resale & Dispatches', count: resales.length, icon: ShoppingBag },
                          ...(purchaseReturns.length > 0 ? [{ id: 'returns', label: 'Returns', count: purchaseReturns.length, icon: RotateCcw }] : []),
                        ].map((tab) => {
                          const Icon = tab.icon;
                          const isActive = activeTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              onClick={() => setActiveTab(tab.id)}
                              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-medium whitespace-nowrap transition-all cursor-pointer ${
                                isActive
                                  ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                              <span>{tab.label}</span>
                              <span
                                className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                                  isActive
                                    ? 'bg-white/20 text-white'
                                    : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {tab.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* ────────────────── TAB CONTENTS ────────────────── */}

                    {/* 1. TIMELINE TAB */}
                    {activeTab === 'timeline' && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Chronological Lifecycle Events ({timeline.length})
                          </h3>
                        </div>

                        <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                          {timeline.map((event) => {
                            const isTargetBatch = targetBatch && (
                              event.metadata?.batchNumber === targetBatch ||
                              (typeof event.title === 'string' && event.title.includes(targetBatch)) ||
                              (typeof event.subtitle === 'string' && event.subtitle.includes(targetBatch))
                            );
                            return (
                              <div key={event.id} className="relative group">
                                {/* Circle icon node */}
                                <div className={`absolute -left-6 top-1 w-5 h-5 rounded-full bg-white dark:bg-slate-900 border-2 flex items-center justify-center transition-colors shadow-xs ${
                                  isTargetBatch
                                    ? 'border-emerald-500 ring-2 ring-emerald-500/40'
                                    : 'border-slate-300 dark:border-slate-700 group-hover:border-indigo-500'
                                }`}>
                                  {getTimelineIcon(event.type)}
                                </div>

                                {/* Event Card */}
                                <div className={`p-3.5 sm:p-4 rounded-2xl border transition-all space-y-2 ${
                                  isTargetBatch
                                    ? 'bg-emerald-50/50 dark:bg-emerald-950/40 border-2 border-emerald-500 shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500/20'
                                    : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-800/80 shadow-xs hover:border-slate-300 dark:hover:border-slate-700'
                                }`}>
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                                        {event.title}
                                      </span>
                                      {isTargetBatch && (
                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-600 text-white flex items-center gap-1 shadow-xs">
                                          <CheckCircle2 className="w-3 h-3" /> Target Batch Event
                                        </span>
                                      )}
                                      {event.status === 'PRODUCTION_FAILED' ? (
                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-rose-600 text-white flex items-center gap-1 shadow-xs">
                                          <AlertTriangle className="w-3 h-3" /> Production Failed
                                        </span>
                                      ) : event.status === 'CANCELLED' ? (
                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 border border-rose-300 dark:border-rose-900 flex items-center gap-1">
                                          <AlertCircle className="w-3 h-3 text-rose-600" /> Cancelled
                                        </span>
                                      ) : event.status && (
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                          {event.status}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-slate-400 font-mono">
                                      {formatDate(event.timestamp)}
                                    </span>
                                  </div>

                                  <p className="text-xs text-slate-600 dark:text-slate-300">
                                    {event.subtitle}
                                  </p>

                                  {/* Quick Link in New Tab */}
                                  <div className="pt-1 flex items-center gap-2 flex-wrap">
                                    {event.type === 'PURCHASE_ORDER' && event.metadata?.poId && (
                                      <div className="inline-flex items-center gap-2 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => window.open(`/purchase-orders/${event.metadata.poId}`, '_blank')}
                                          className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline cursor-pointer"
                                        >
                                          <span>Open PO ({event.metadata.referenceNo})</span>
                                          <ArrowUpRight className="w-3 h-3 opacity-80" />
                                        </button>
                                        {event.metadata?.supplierInvoiceDate && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                                            <Calendar className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                            <span>Inv Date: {formatShortDate(event.metadata.supplierInvoiceDate)}</span>
                                          </span>
                                        )}
                                      </div>
                                    )}
                                    {event.type === 'GRN_RECEIVE' && (
                                      <button
                                        type="button"
                                        onClick={() => window.open(`/grn/view/${event.metadata?.grnId || ''}`, '_blank')}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:text-teal-700 dark:hover:text-teal-300 hover:underline cursor-pointer"
                                      >
                                        <span>Open GRN ({event.metadata?.referenceNo})</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                    {event.type === 'INVENTORY_BATCH' && event.metadata?.batchNumber && (
                                      <button
                                        type="button"
                                        onClick={() => navigate(`/qr-lifecycle/${encodeURIComponent(event.metadata.batchNumber)}`)}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:underline cursor-pointer"
                                      >
                                        <span>View Batch ({event.metadata.batchNumber})</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                    {event.type === 'LAB_QC' && (
                                      <button
                                        type="button"
                                        onClick={() => window.open(`/lab/results?search=${event.metadata?.grnReferenceNo || ''}`, '_blank')}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer"
                                      >
                                        <span>View Lab QC Report</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                    {event.type === 'PRODUCTION_USAGE' && event.metadata?.batchId && (
                                      <button
                                        type="button"
                                        onClick={() => window.open(`/production/batches?id=${event.metadata.batchId}&from=rm_stock`, '_blank')}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline cursor-pointer"
                                      >
                                        <span>View Production Batch ({event.metadata.batchNumber})</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                    {event.type === 'STOCK_ADJUSTMENT' && (
                                      <button
                                        type="button"
                                        onClick={() => window.open('/rm/stock-adjustment/list', '_blank')}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-600 dark:text-cyan-400 hover:text-cyan-700 dark:hover:text-cyan-300 hover:underline cursor-pointer"
                                      >
                                        <span>View Stock Adjustments</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                    {event.type === 'RM_WASTE' && (
                                      <button
                                        type="button"
                                        onClick={() => window.open('/waste/raw-material', '_blank')}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:underline cursor-pointer"
                                      >
                                        <span>View RM Wastage List</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                    {event.type === 'PURCHASE_RETURN' && (
                                      <button
                                        type="button"
                                        onClick={() => window.open('/purchase-return/list', '_blank')}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:underline cursor-pointer"
                                      >
                                        <span>View Purchase Returns</span>
                                        <ArrowUpRight className="w-3 h-3 opacity-80" />
                                      </button>
                                    )}
                                  </div>

                                  {event.user && (
                                    <div className="text-[10px] text-slate-400 flex items-center gap-1 pt-1 border-t border-slate-100 dark:border-slate-800/60">
                                      <User className="w-3 h-3" /> Logged by: <span className="font-semibold text-slate-600 dark:text-slate-300">{event.user}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* 2. PURCHASES TAB */}
                    {activeTab === 'purchases' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Purchase Orders ({purchases.length})
                          </h3>
                        </div>

                        {purchases.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                            No purchase orders found for this material.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                                <tr>
                                  <th className="p-3 w-10 text-center">#</th>
                                  <th className="p-3">PO Reference</th>
                                  <th className="p-3">Order Date</th>
                                  <th className="p-3 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-extrabold border-x border-emerald-200/60 dark:border-emerald-800/50">
                                    Supplier Invoice Date
                                  </th>
                                  <th className="p-3">Supplier</th>
                                  <th className="p-3 text-right">Qty</th>
                                  <th className="p-3 text-right">Unit Rate</th>
                                  <th className="p-3 text-right">Item Total</th>
                                  <th className="p-3 text-center">Status</th>
                                  <th className="p-3 text-center">Payment</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {purchases.map((po, pIdx) => {
                                  const invDate = po.supplierInvoiceDate || po.invoiceDate;
                                  return (
                                    <tr key={po.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                      <td className="p-3 text-center text-slate-400 font-mono font-medium">{pIdx + 1}</td>
                                      <td className="p-3 font-mono font-bold">
                                        <button
                                          type="button"
                                          onClick={() => window.open(`/purchase-orders/${po.id}`, '_blank')}
                                          className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer font-bold transition-colors"
                                          title="Open Purchase Order in new tab"
                                        >
                                          <span>{po.referenceNo}</span>
                                          <ArrowUpRight className="w-3 h-3 opacity-70" />
                                        </button>
                                      </td>
                                      <td className="p-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                        {formatShortDate(po.orderDate)}
                                      </td>
                                      <td className="p-3 whitespace-nowrap bg-emerald-50/30 dark:bg-emerald-950/20 border-x border-emerald-100/60 dark:border-emerald-900/40">
                                        {invDate ? (
                                          <div className="flex flex-col items-start gap-0.5">
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold font-mono bg-emerald-100/80 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 shadow-2xs">
                                              <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                              <span>{formatShortDate(invDate)}</span>
                                            </span>
                                            {po.supplierInvoiceNo && (
                                              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono font-semibold pl-1" title={`Supplier Invoice No: ${po.supplierInvoiceNo}`}>
                                                Inv #{po.supplierInvoiceNo}
                                              </span>
                                            )}
                                          </div>
                                        ) : (
                                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium text-slate-400 bg-slate-100 dark:bg-slate-800">
                                            —
                                          </span>
                                        )}
                                      </td>
                                      <td className="p-3">
                                        <div className="font-semibold text-slate-900 dark:text-white">{po.supplierName}</div>
                                        {po.supplierContact && (
                                          <div className="text-[10px] text-slate-400">{po.supplierContact}</div>
                                        )}
                                      </td>
                                      <td className="p-3 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                        {po.orderedQty?.toLocaleString()} <span className="text-[10px] font-semibold text-slate-400">{formatUOM(po.uom || materialUnit)}</span>
                                      </td>
                                      <td className="p-3 text-right font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                        {formatCurrency(po.unitPrice)}
                                      </td>
                                      <td className="p-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                        {formatCurrency(po.itemTotal)}
                                      </td>
                                      <td className="p-3 text-center">
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                                          {po.status}
                                        </span>
                                      </td>
                                      <td className="p-3 text-center">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                          po.paymentStatus === 'PAID'
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                            : po.paymentStatus === 'PARTIALLY_PAID'
                                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                        }`}>
                                          {po.paymentStatus}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="bg-slate-50/90 dark:bg-slate-800/80 font-bold border-t-2 border-slate-200 dark:border-slate-700 text-xs">
                                <tr>
                                  <td colSpan={5} className="p-3 text-right text-slate-600 dark:text-slate-300">
                                    Total Ordered ({purchases.length} POs):
                                  </td>
                                  <td className="p-3 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                    {purchases.reduce((acc, p) => acc + Number(p.orderedQty || 0), 0).toLocaleString()} <span className="text-[10px] text-slate-400">{materialUnit}</span>
                                  </td>
                                  <td></td>
                                  <td className="p-3 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                    {formatCurrency(purchases.reduce((acc, p) => acc + Number(p.itemTotal || 0), 0))}
                                  </td>
                                  <td colSpan={2}></td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 3. GRN & INWARD BATCHES TAB */}
                    {activeTab === 'grn' && (
                      <div className="space-y-6">
                        {/* 1. Inventory Batches Section */}
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                              <Warehouse className="w-3.5 h-3.5 text-emerald-600" />
                              Inventory Stock Batches ({batches.length})
                            </h3>
                            {targetBatch && (
                              <span className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800">
                                Target: {targetBatch}
                              </span>
                            )}
                          </div>

                          {batches.length === 0 ? (
                            <div className="py-6 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                              No inventory stock batches recorded yet for this material.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 gap-3">
                              {/* Sort batches so targetBatch is prioritized first */}
                              {[...batches].sort((a, b) => {
                                if (targetBatch) {
                                  if (a.batchNumber === targetBatch) return -1;
                                  if (b.batchNumber === targetBatch) return 1;
                                }
                                return new Date(b.createdAt) - new Date(a.createdAt);
                              }).map((batch) => {
                                const isTarget = targetBatch && (
                                  batch.batchNumber === targetBatch ||
                                  (typeof batch.batchNumber === 'string' && batch.batchNumber.toLowerCase().includes(targetBatch.toLowerCase()))
                                );
                                return (
                                  <div
                                    key={batch.id}
                                    className={`p-4 rounded-2xl transition-all space-y-3 ${
                                      isTarget
                                        ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-2 border-emerald-500 shadow-md shadow-emerald-500/10 ring-2 ring-emerald-500/20'
                                        : 'bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 shadow-xs'
                                    }`}
                                  >
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="font-mono font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                                          <Warehouse className="w-4 h-4 text-emerald-600" />
                                          {batch.batchNumber}
                                        </span>
                                        {isTarget && (
                                          <span className="text-[10px] font-black px-2.5 py-0.5 rounded-md bg-emerald-600 text-white flex items-center gap-1 shadow-xs">
                                            <CheckCircle2 className="w-3 h-3" />
                                            Selected PO Batch
                                          </span>
                                        )}
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                          batch.status === 'AVAILABLE'
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                        }`}>
                                          {batch.status || 'AVAILABLE'}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs text-slate-500 font-mono">
                                          Stored: {formatDate(batch.createdAt)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => navigate(`/qr-lifecycle/${encodeURIComponent(batch.batchNumber)}`)}
                                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-950/60 hover:bg-emerald-200/60 px-2.5 py-1 rounded-lg transition-colors cursor-pointer border border-emerald-200 dark:border-emerald-800"
                                          title="View Batch QR & Lifecycle"
                                        >
                                          <span>QR Traceability</span>
                                          <ArrowUpRight className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">Net Stock Quantity</span>
                                        <span className="font-black text-slate-900 dark:text-white text-sm">
                                          {batch.netQty?.toLocaleString()} <span className="text-xs font-semibold text-slate-500">{batch.uom || material?.unit}</span>
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">Storage Location</span>
                                        <span className="font-semibold text-slate-800 dark:text-slate-200">{batch.storageLocation || 'Main RM Warehouse'}</span>
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">PO Reference</span>
                                        {batch.poId ? (
                                          <button
                                            type="button"
                                            onClick={() => window.open(`/purchase-orders/${batch.poId}`, '_blank')}
                                            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                            title="Open PO in new tab"
                                          >
                                            <span>{batch.poReferenceNo}</span>
                                            <ArrowUpRight className="w-3 h-3 opacity-70" />
                                          </button>
                                        ) : (
                                          <span className="font-medium text-slate-800 dark:text-slate-200">{batch.poReferenceNo || 'Direct / Exemption'}</span>
                                        )}
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">Expiry Date</span>
                                        <span className="font-mono text-slate-700 dark:text-slate-300">
                                          {batch.expiryDate ? formatShortDate(batch.expiryDate) : 'No Expiry'}
                                        </span>
                                      </div>
                                    </div>

                                    {(batch.grnReferenceNo && batch.grnReferenceNo !== 'N/A') && (
                                      <div className="pt-1 text-[11px] text-slate-500 flex items-center gap-2">
                                        <span>Linked GRN: <strong className="text-slate-700 dark:text-slate-300 font-mono">{batch.grnReferenceNo}</strong></span>
                                        {batch.supplierName && batch.supplierName !== 'N/A' && (
                                          <span>• Supplier: <strong className="text-slate-700 dark:text-slate-300">{batch.supplierName}</strong></span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* 2. GRN Inward Receipts Section */}
                        <div className="space-y-3 pt-2">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                              <Truck className="w-3.5 h-3.5 text-teal-600" />
                              GRN Gate Inward Receipts ({grnReceipts.length})
                            </h3>
                          </div>

                          {grnReceipts.length === 0 ? (
                            <div className="py-6 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                              No GRN inward receipts found for this material.
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {grnReceipts.map((grn) => {
                                const isTargetGRN = targetBatch && (
                                  grn.batch?.batchNumber === targetBatch ||
                                  (typeof grn.batch?.batchNumber === 'string' && grn.batch.batchNumber.toLowerCase().includes(targetBatch.toLowerCase()))
                                );
                                return (
                                  <div
                                    key={grn.id}
                                    className={`p-4 rounded-2xl transition-all space-y-3 ${
                                      isTargetGRN
                                        ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-2 border-emerald-500 shadow-sm'
                                        : 'bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 shadow-xs'
                                    }`}
                                  >
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => window.open(`/grn/view/${grn.grnId || grn.id}`, '_blank')}
                                          className="font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                          title="Open GRN in new tab"
                                        >
                                          <span>{grn.referenceNo}</span>
                                          <ArrowUpRight className="w-3.5 h-3.5 opacity-70" />
                                        </button>
                                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-900">
                                          Gate Entry: {grn.grnStatus}
                                        </span>
                                        {grn.inventoryStatus === 'UPLOADED' && (
                                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                                            Uploaded to Stock
                                          </span>
                                        )}
                                        {isTargetGRN && (
                                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-600 text-white">
                                            Matched Batch
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-xs text-slate-500 font-mono">
                                        Received: {formatDate(grn.receivedDate)}
                                      </span>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">PO Reference</span>
                                        {grn.poId ? (
                                          <button
                                            type="button"
                                            onClick={() => window.open(`/purchase-orders/${grn.poId}`, '_blank')}
                                            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                            title="Open PO in new tab"
                                          >
                                            <span>{grn.poReferenceNo}</span>
                                            <ArrowUpRight className="w-3 h-3 opacity-70" />
                                          </button>
                                        ) : (
                                          <span className="font-medium text-slate-800 dark:text-slate-200">{grn.poReferenceNo}</span>
                                        )}
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">Supplier</span>
                                        <span className="font-medium text-slate-800 dark:text-slate-200">{grn.supplierName}</span>
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">Expected / Received</span>
                                        <span className="font-bold text-slate-900 dark:text-white">
                                          {grn.expectedQty} / {grn.actualReceivedQty} {material?.unit}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-[10px] text-slate-400 block font-semibold">Receiver</span>
                                        <span className="font-medium text-slate-800 dark:text-slate-200">{grn.receivedByName}</span>
                                      </div>
                                    </div>

                                    {(grn.challanNumber || grn.invoiceNumber || grn.vehicleNumber) && (
                                      <div className="flex flex-wrap items-center gap-3 pt-2 text-[11px] text-slate-500 bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded-xl border border-slate-100 dark:border-slate-800/80">
                                        {grn.challanNumber && <span>Challan: <strong className="text-slate-700 dark:text-slate-300">{grn.challanNumber}</strong></span>}
                                        {grn.invoiceNumber && <span>Invoice: <strong className="text-slate-700 dark:text-slate-300">{grn.invoiceNumber}</strong></span>}
                                        {grn.vehicleNumber && <span>Vehicle: <strong className="text-slate-700 dark:text-slate-300">{grn.vehicleNumber}</strong></span>}
                                        {grn.driverName && <span>Driver: <strong className="text-slate-700 dark:text-slate-300">{grn.driverName}</strong></span>}
                                      </div>
                                    )}

                                    {/* Linked Inventory Batch */}
                                    {grn.batch && (
                                      <div className={`p-2.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                                        isTargetGRN
                                          ? 'bg-emerald-100/60 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 ring-1 ring-emerald-500/30'
                                          : 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-100 dark:border-emerald-900/50'
                                      }`}>
                                        <div className="flex items-center gap-2">
                                          <Warehouse className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                          <div>
                                            <button
                                              type="button"
                                              onClick={() => navigate(`/qr-lifecycle/${encodeURIComponent(grn.batch.batchNumber)}`)}
                                              className="font-mono font-bold text-emerald-800 dark:text-emerald-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                              title="Open Inventory Batch QR & Lifecycle"
                                            >
                                              <span>{grn.batch.batchNumber}</span>
                                              <ArrowUpRight className="w-3 h-3 opacity-70" />
                                            </button>
                                            <span className="text-[10px] text-emerald-700 dark:text-emerald-400 ml-2">Location: {grn.batch.storageLocation}</span>
                                          </div>
                                        </div>
                                        <div className="text-right text-[11px] text-emerald-700 dark:text-emerald-300">
                                          Net Qty: <strong>{grn.batch.netQty} {material?.unit}</strong>
                                          {grn.batch.expiryDate && (
                                            <span className="ml-2 font-mono">Exp: {formatShortDate(grn.batch.expiryDate)}</span>
                                          )}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* 4. LAB & QC REPORTS TAB */}
                    {activeTab === 'lab' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Quality Control & Lab Inspection Reports ({labReports.length})
                          </h3>
                        </div>

                        {labReports.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                            No laboratory test reports found for this material.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {labReports.map((lab) => {
                              const isApproved = lab.overallDecision === 'APPROVED';
                              const isRejected = lab.overallDecision === 'REJECTED';
                              return (
                                <div key={lab.id} className="p-4 rounded-2xl bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <button
                                        type="button"
                                        onClick={() => window.open(`/lab/results?search=${lab.grnReferenceNo || ''}`, '_blank')}
                                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:opacity-90 ${
                                          isApproved
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                            : isRejected
                                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                        }`}
                                        title="View Lab QC result in new tab"
                                      >
                                        {isApproved ? <CheckCircle2 className="w-3.5 h-3.5" /> : isRejected ? <XCircle className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                                        QC Decision: {lab.overallDecision}
                                        <ArrowUpRight className="w-3 h-3 opacity-70" />
                                      </button>
                                      {lab.grnReferenceNo && (
                                        <button
                                          type="button"
                                          onClick={() => window.open(`/grn/view/${lab.grnId || ''}`, '_blank')}
                                          className="font-mono text-xs text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                          title="View GRN in new tab"
                                        >
                                          <span>GRN: {lab.grnReferenceNo}</span>
                                          <ArrowUpRight className="w-3 h-3 opacity-70" />
                                        </button>
                                      )}
                                    </div>
                                    <span className="text-xs text-slate-400 font-mono">
                                      Tested: {formatDate(lab.testDate)}
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                    <div>
                                      <span className="text-[10px] text-slate-400 block font-semibold">Tested By</span>
                                      <span className="font-medium text-slate-800 dark:text-slate-200">{lab.testedByName}</span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-slate-400 block font-semibold">Sample Tested</span>
                                      <span className="font-medium text-slate-800 dark:text-slate-200">{lab.sampleQty} {material?.unit}</span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-slate-400 block font-semibold">Expiry Date</span>
                                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{formatShortDate(lab.expiryDate)}</span>
                                    </div>
                                    <div>
                                      <span className="text-[10px] text-slate-400 block font-semibold">Supplier</span>
                                      <span className="font-medium text-slate-800 dark:text-slate-200">{lab.supplierName}</span>
                                    </div>
                                  </div>

                                  {lab.testNotes && (
                                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                                      <span className="font-semibold text-slate-700 dark:text-slate-200 block text-[10px] uppercase">Test Findings & Observations:</span>
                                      {lab.testNotes}
                                    </div>
                                  )}

                                  {lab.overrideReason && (
                                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300">
                                      <span className="font-bold block text-[10px] uppercase">Manual Override Reason:</span>
                                      {lab.overrideReason}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 5. STOCK ADJUSTMENTS TAB */}
                    {activeTab === 'adjustments' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Manual Stock Adjustments ({stockAdjustments.length})
                          </h3>
                          <button
                            type="button"
                            onClick={() => window.open('/rm/stock-adjustment/list', '_blank')}
                            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Open Adjustments</span>
                            <ArrowUpRight className="w-3 h-3 opacity-70" />
                          </button>
                        </div>

                        {stockAdjustments.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                            No manual stock adjustments logged for this material.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                                <tr>
                                  <th className="p-3 w-10 text-center">#</th>
                                  <th className="p-3">Created Date</th>
                                  <th className="p-3">Updated At</th>
                                  <th className="p-3">Type</th>
                                  <th className="p-3 text-right">Quantity</th>
                                  <th className="p-3">Reason / Notes</th>
                                  <th className="p-3">Adjusted By</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {stockAdjustments.map((adj, aIdx) => {
                                  const isAdd = adj.type === 'ADDITION';
                                  return (
                                    <tr key={adj.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                      <td className="p-3 text-center text-slate-400 font-mono font-medium">{aIdx + 1}</td>
                                      <td className="p-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                        {formatDate(adj.createdAt)}
                                      </td>
                                      <td className="p-3 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap text-[11px]">
                                        {formatDate(adj.updatedAt || adj.createdAt)}
                                      </td>
                                      <td className="p-3">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 w-fit ${
                                          isAdd
                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                        }`}>
                                          {isAdd ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                                          {isAdd ? '+ ADDITION' : '- SUBTRACTION'}
                                        </span>
                                      </td>
                                      <td className="p-3 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                        {isAdd ? `+${adj.quantity}` : `-${adj.quantity}`} {material?.unit}
                                      </td>
                                      <td className="p-3 text-slate-600 dark:text-slate-300 max-w-xs">
                                        {adj.notes}
                                      </td>
                                      <td className="p-3">
                                        <div className="font-semibold text-slate-800 dark:text-slate-200">{adj.userName}</div>
                                        <div className="text-[10px] text-slate-400">{adj.userRole}</div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="bg-slate-50/90 dark:bg-slate-800/80 font-bold border-t-2 border-slate-200 dark:border-slate-700 text-xs">
                                <tr>
                                  <td colSpan={4} className="p-3 text-right text-slate-600 dark:text-slate-300">
                                    Net Stock Adjustment (+{summary?.totalAdjustmentAddition || 0} / -{summary?.totalAdjustmentSubtraction || 0}):
                                  </td>
                                  <td className="p-3 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                    {summary?.netAdjustedQty > 0 ? `+${summary.netAdjustedQty}` : (summary?.netAdjustedQty || 0)} {material?.unit}
                                  </td>
                                  <td colSpan={2}></td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 6. RM WASTAGE TAB */}
                    {activeTab === 'waste' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Raw Material Wastage Records ({wasteRecords.length})
                          </h3>
                        </div>

                        {wasteRecords.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                            No wastage records logged for this material.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                                <tr>
                                  <th className="p-3 w-10 text-center">#</th>
                                  <th className="p-3">Waste Ref</th>
                                  <th className="p-3">Batch & Traceability</th>
                                  <th className="p-3">Date</th>
                                  <th className="p-3 text-right">Wasted Qty</th>
                                  <th className="p-3 text-right">Estimated Loss</th>
                                  <th className="p-3">Reason / Notes</th>
                                  <th className="p-3">Responsible</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {wasteRecords.map((waste, wIdx) => (
                                  <tr key={waste.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                    <td className="p-3 text-center text-slate-400 font-mono font-medium">{wIdx + 1}</td>
                                    <td className="p-3 font-mono font-bold">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => window.open('/waste/raw-material', '_blank')}
                                          className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:underline inline-flex items-center gap-1 cursor-pointer font-bold"
                                          title="Open RM Wastage in new tab"
                                        >
                                          <span>{waste.referenceNo}</span>
                                          <ArrowUpRight className="w-3 h-3 opacity-70" />
                                        </button>
                                        {(waste.isProductionFailed || (waste.notes && waste.notes.includes('Production Failed')) || (waste.remarks && waste.remarks.includes('Production Failed'))) && (
                                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200 border border-rose-300 dark:border-rose-800 inline-flex items-center gap-1 shadow-2xs">
                                            <AlertTriangle className="w-3 h-3 text-rose-600" />
                                            Production Failed
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="p-3 text-slate-700 dark:text-slate-300">
                                      {waste.batchNumber ? (
                                        <div className="space-y-0.5">
                                          <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400 text-xs">
                                            {waste.batchNumber}
                                          </div>
                                          {waste.weight && (
                                            <div className="text-[10px] text-slate-500 font-medium">
                                              Wt: {waste.weight}
                                            </div>
                                          )}
                                          {waste.mfgBatchNo && (
                                            <div className="text-[10px] text-slate-500 font-medium">
                                              MFG: {waste.mfgBatchNo}
                                            </div>
                                          )}
                                          {waste.expiryDate && (
                                            <div className="text-[10px] text-rose-500 font-semibold">
                                              Exp: {formatShortDate(waste.expiryDate)}
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-slate-400 italic text-[11px]">General Stock</span>
                                      )}
                                    </td>
                                    <td className="p-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                      {formatShortDate(waste.date)}
                                    </td>
                                    <td className="p-3 text-right font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                                      {waste.quantity?.toLocaleString()} {waste.uom}
                                    </td>
                                    <td className="p-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                      {formatCurrency(waste.lossAmount)}
                                    </td>
                                    <td className="p-3 text-slate-600 dark:text-slate-300 max-w-xs">
                                      {waste.notes}
                                    </td>
                                    <td className="p-3">
                                      <div className="font-semibold text-slate-800 dark:text-slate-200">{waste.responsiblePerson}</div>
                                      <div className="text-[10px] text-slate-400">Logged by: {waste.createdBy}</div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot className="bg-slate-50/90 dark:bg-slate-800/80 font-bold border-t-2 border-slate-200 dark:border-slate-700 text-xs">
                                <tr>
                                  <td colSpan={4} className="p-3 text-right text-slate-600 dark:text-slate-300">
                                    Total Wastage ({wasteRecords.length} records):
                                  </td>
                                  <td className="p-3 text-right font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                                    {summary?.totalWastedQty?.toLocaleString() || 0} {material?.unit}
                                  </td>
                                  <td className="p-3 text-right font-black text-rose-600 dark:text-rose-400 whitespace-nowrap">
                                    {formatCurrency(summary?.totalWastedLoss || 0)}
                                  </td>
                                  <td colSpan={2}></td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 7. PRODUCTION USAGE TAB */}
                    {activeTab === 'usage' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Consumed in Production Batches ({productionUsages.length})
                          </h3>
                        </div>

                        {productionUsages.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-2xl">
                            No production batch consumption recorded for this material.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                                <tr>
                                  <th className="p-3 w-10 text-center">#</th>
                                  <th className="p-3">Batch Number</th>
                                  <th className="p-3">Finished Product</th>
                                  <th className="p-3 text-center">Batch Status</th>
                                  <th className="p-3">Date</th>
                                  <th className="p-3 text-right">Required Qty</th>
                                  <th className="p-3 text-right">Used Qty</th>
                                  <th className="p-3 text-right">Unit Cost</th>
                                  <th className="p-3 text-right">Total Cost</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {productionUsages.map((usage, uIdx) => {
                                  const statusMeta = getBatchStatusMeta(usage);
                                  const StatusIcon = statusMeta.icon;

                                  return (
                                    <tr key={usage.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                      <td className="p-3 text-center text-slate-400 font-mono font-medium">{uIdx + 1}</td>
                                      <td className="p-3 font-mono font-bold">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (usage.batchId) {
                                                window.open(`/production/batches?id=${usage.batchId}&from=rm_stock`, '_blank');
                                              }
                                            }}
                                            className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer font-bold transition-colors"
                                            title="View batch in /production/batches (New Tab)"
                                          >
                                            <span>{usage.batchNumber}</span>
                                            <ArrowUpRight className="w-3 h-3 opacity-70" />
                                          </button>
                                        </div>
                                      </td>
                                      <td className="p-3 font-semibold text-slate-900 dark:text-white">
                                        <div className="font-bold flex items-center gap-1.5 flex-wrap">
                                          <span>{usage.productName}</span>
                                          {usage.dayLabel && (
                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                              {usage.dayLabel}
                                            </span>
                                          )}
                                        </div>
                                        {usage.batchReferenceNo && usage.batchNo && usage.batchNo !== usage.batchReferenceNo && (
                                          <span className="text-[10px] text-slate-400 font-mono">Ref: {usage.batchReferenceNo}</span>
                                        )}
                                      </td>
                                      <td className="p-3 text-center whitespace-nowrap">
                                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border shadow-2xs ${statusMeta.badgeClass}`}>
                                          <StatusIcon className="w-3 h-3 shrink-0" />
                                          <span>{statusMeta.label}</span>
                                        </span>
                                        <div className={`text-[9px] font-semibold mt-0.5 ${statusMeta.noteClass}`}>
                                          {statusMeta.note}
                                        </div>
                                      </td>
                                      <td className="p-3 text-slate-600 dark:text-slate-300 whitespace-nowrap font-medium">
                                        {formatShortDate(usage.date)}
                                      </td>
                                      <td className="p-3 text-right text-slate-500 font-medium">
                                        <div>{usage.requiredQty?.toLocaleString()} {material?.unit}</div>
                                        {material?.hasAlternateUom && material?.alternateUom && (
                                          <div className="text-[9.5px] text-slate-400 font-mono">
                                            ({Number((Number(usage.requiredQty || 0) * (Number(material?.conversionFactor) || 1000)).toFixed(2)).toLocaleString()} {material?.alternateUom})
                                          </div>
                                        )}
                                      </td>
                                      <td className="p-3 text-right font-black whitespace-nowrap">
                                        {statusMeta.key === 'cancelled' ? (
                                          <div className="flex flex-col items-end">
                                            <span className="line-through text-slate-400 text-[11px] font-normal">
                                              {usage.actualUsedQty?.toLocaleString()} {material?.unit}
                                            </span>
                                            <span className="text-rose-600 dark:text-rose-400 font-bold text-xs">
                                              0 {material?.unit}
                                            </span>
                                          </div>
                                        ) : statusMeta.key === 'in_progress' ? (
                                          <div className="flex flex-col items-end">
                                            <div className="text-slate-900 dark:text-white font-bold">
                                              {usage.actualUsedQty?.toLocaleString()} {material?.unit}
                                            </div>
                                            {material?.hasAlternateUom && material?.alternateUom && (
                                              <div className="text-[9.5px] font-mono text-amber-600 dark:text-amber-400 font-bold">
                                                ({Number((Number(usage.actualUsedQty || 0) * (Number(material?.conversionFactor) || 1000)).toFixed(2)).toLocaleString()} {material?.alternateUom})
                                              </div>
                                            )}
                                            <span className="text-[9px] text-amber-600 dark:text-amber-400 font-medium">
                                              Allocated
                                            </span>
                                          </div>
                                        ) : (
                                          <div className="flex flex-col items-end">
                                            <div className="text-slate-900 dark:text-white font-black">
                                              {usage.actualUsedQty?.toLocaleString()} {material?.unit}
                                            </div>
                                            {material?.hasAlternateUom && material?.alternateUom && (
                                              <div className="text-[9.5px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                                                ({Number((Number(usage.actualUsedQty || 0) * (Number(material?.conversionFactor) || 1000)).toFixed(2)).toLocaleString()} {material?.alternateUom})
                                              </div>
                                            )}
                                            <span className="text-[9px] text-emerald-600 dark:text-emerald-400 font-medium">
                                              Deducted
                                            </span>
                                          </div>
                                        )}
                                      </td>
                                      <td className="p-3 text-right font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                        {formatCurrency(usage.unitCost)}
                                      </td>
                                      <td className="p-3 text-right font-bold whitespace-nowrap font-mono">
                                        {statusMeta.key === 'cancelled' ? (
                                          <div className="flex flex-col items-end">
                                            <span className="line-through text-slate-400 text-[11px] font-normal">
                                              {formatCurrency(usage.totalCost)}
                                            </span>
                                            <span className="text-rose-600 dark:text-rose-400 font-bold text-xs">
                                              {formatCurrency(0)}
                                            </span>
                                          </div>
                                        ) : (
                                          <span className={statusMeta.key === 'completed' ? 'text-slate-900 dark:text-white font-black' : 'text-slate-700 dark:text-slate-300'}>
                                            {formatCurrency(usage.totalCost)}
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="bg-slate-50/90 dark:bg-slate-800/80 font-bold border-t-2 border-slate-200 dark:border-slate-700 text-xs">
                                <tr>
                                  <td colSpan={5} className="p-3 text-right text-slate-600 dark:text-slate-300">
                                    <div className="font-bold">Total Consumed (Deducted from Stock):</div>
                                    <div className="text-[10px] text-slate-400 font-normal">
                                      {productionUsages.filter(isUsageCompleted).length} Completed Yield
                                      {productionUsages.filter(isUsageInProgress).length > 0 && (
                                        <span> • {productionUsages.filter(isUsageInProgress).length} In Progress (Allocated)</span>
                                      )}
                                      {productionUsages.filter(isUsageCancelled).length > 0 && (
                                        <span> • {productionUsages.filter(isUsageCancelled).length} Cancelled (Released)</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="p-3 text-right text-slate-600 dark:text-slate-300">
                                    {productionUsages.reduce((acc, u) => acc + (u.isCancelled ? 0 : Number(u.requiredQty || 0)), 0).toLocaleString()} {material?.unit}
                                  </td>
                                  <td className="p-3 text-right font-black text-slate-900 dark:text-white whitespace-nowrap">
                                    <div>{summary?.totalConsumedQty?.toLocaleString() || 0} {material?.unit}</div>
                                    {material?.hasAlternateUom && material?.alternateUom && (
                                      <div className="text-[9.5px] font-mono text-emerald-600 dark:text-emerald-400">
                                        ≈ {Number((Number(summary?.totalConsumedQty || 0) * (Number(material?.conversionFactor) || 1000)).toFixed(2)).toLocaleString()} {material?.alternateUom}
                                      </div>
                                    )}
                                  </td>
                                  <td></td>
                                  <td className="p-3 text-right font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap font-mono text-sm">
                                    {formatCurrency(summary?.totalConsumedCost || 0)}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </div>
                    )}

                    {/* 8. PURCHASE RETURNS TAB */}
                    {activeTab === 'returns' && purchaseReturns.length > 0 && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Purchase Returns ({purchaseReturns.length})
                          </h3>
                        </div>

                        <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                              <tr>
                                <th className="p-3">Return Ref</th>
                                <th className="p-3">Date</th>
                                <th className="p-3">Supplier</th>
                                <th className="p-3 text-right">Returned Qty</th>
                                <th className="p-3">Return Reason</th>
                                <th className="p-3 text-center">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {purchaseReturns.map((ret) => (
                                <tr key={ret.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                  <td className="p-3 font-mono font-bold">
                                    <button
                                      type="button"
                                      onClick={() => window.open('/purchase-return/list', '_blank')}
                                      className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:underline inline-flex items-center gap-1 cursor-pointer font-bold"
                                      title="Open Purchase Returns in new tab"
                                    >
                                      <span>{ret.referenceNo}</span>
                                      <ArrowUpRight className="w-3 h-3 opacity-70" />
                                    </button>
                                  </td>
                                  <td className="p-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                    {formatShortDate(ret.returnDate)}
                                  </td>
                                  <td className="p-3 font-semibold text-slate-800 dark:text-slate-200">
                                    {ret.supplierName}
                                  </td>
                                  <td className="p-3 text-right font-black text-red-600 dark:text-red-400">
                                    {ret.returnQty} {material?.unit}
                                  </td>
                                  <td className="p-3 text-slate-600 dark:text-slate-300">
                                    <div className="font-semibold">{ret.returnReason}</div>
                                    {ret.reasonDescription && <div className="text-[10px] text-slate-400">{ret.reasonDescription}</div>}
                                  </td>
                                  <td className="p-3 text-center">
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                      {ret.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* 9. RESALE & DISPATCHES TAB */}
                    {activeTab === 'resales' && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                            Resale Orders & Packing Item Dispatches ({resales.length})
                          </h3>
                          <div className="text-xs font-mono font-bold text-purple-700 dark:text-purple-300">
                            Total Resold: {summary?.totalResaleQty || 0} {material?.unit} • {formatCurrency(summary?.totalResaleAmount || 0)}
                          </div>
                        </div>

                        {resales.length === 0 ? (
                          <div className="py-12 px-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2 bg-slate-50/50 dark:bg-slate-850">
                            <ShoppingBag className="w-8 h-8 text-purple-400 mx-auto" />
                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No resale orders or dispatches recorded</p>
                            <p className="text-[11px] text-slate-400">
                              When this raw material is sold on Sales Orders, POS Billing, or added as packing material, dispatches will appear here.
                            </p>
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-slate-50/80 dark:bg-slate-800/60 text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                                <tr>
                                  <th className="p-3">Doc # & Type</th>
                                  <th className="p-3">Date</th>
                                  <th className="p-3">Customer</th>
                                  <th className="p-3 text-right">Sold Qty</th>
                                  <th className="p-3 text-right">Unit Price</th>
                                  <th className="p-3 text-right">Line Total</th>
                                  <th className="p-3">Allocated Batch / GRN</th>
                                  <th className="p-3 text-center">Status</th>
                                  <th className="p-3 text-center">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                                {resales.map((sale) => {
                                  const isInvoice = sale.docType === 'Invoice' || sale.docType === 'POS';
                                  return (
                                    <tr key={sale.id} className="hover:bg-purple-50/30 dark:hover:bg-purple-950/20 transition-colors">
                                      <td className="p-3">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className={`px-1.5 py-0.5 rounded font-mono font-black text-[9px] uppercase tracking-wider ${
                                            sale.docType === 'Invoice'
                                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200 border border-blue-300'
                                              : sale.docType === 'POS'
                                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200 border border-emerald-300'
                                              : sale.docType === 'Quotation'
                                              ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200 border border-purple-300'
                                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 border border-amber-300'
                                          }`}>
                                            {sale.docType}
                                          </span>
                                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                                            {sale.docNo}
                                          </span>
                                          {sale.isPackingCharge && (
                                            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 text-[9px] font-bold border border-amber-200" title="Added as packing charge material (e.g. Thermocol box / Dry Ice)">
                                              📦 Packing
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="p-3 text-slate-600 dark:text-slate-400 whitespace-nowrap font-mono text-[11px]">
                                        {formatShortDate(sale.orderDate)}
                                      </td>
                                      <td className="p-3 font-semibold text-slate-800 dark:text-slate-200">
                                        {sale.customerName}
                                      </td>
                                      <td className="p-3 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap">
                                        {sale.quantity} {sale.uom || material?.unit}
                                      </td>
                                      <td className="p-3 text-right font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                        {formatCurrency(sale.unitPrice)}
                                      </td>
                                      <td className="p-3 text-right font-mono font-bold text-purple-700 dark:text-purple-300 whitespace-nowrap">
                                        {formatCurrency(sale.subtotal)}
                                      </td>
                                      <td className="p-3">
                                        <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                          <span className="font-semibold">{sale.batchNo || 'Direct Stock'}</span>
                                        </div>
                                      </td>
                                      <td className="p-3 text-center">
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                                          ['Delivered', 'Invoiced', 'Completed', 'Paid'].includes(sale.status)
                                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                        }`}>
                                          <span className={`w-1.5 h-1.5 rounded-full ${
                                            ['Delivered', 'Invoiced', 'Completed', 'Paid'].includes(sale.status) ? 'bg-emerald-500' : 'bg-amber-500'
                                          }`}></span>
                                          <span>{sale.status}</span>
                                        </span>
                                      </td>
                                      <td className="p-3 text-center">
                                        <button
                                          type="button"
                                          onClick={() => window.open(`/sales/order?id=${sale.orderId}`, '_blank')}
                                          className="px-2.5 py-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950 dark:hover:bg-indigo-900 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                                          title="Open document in new tab"
                                        >
                                          <span>View</span>
                                          <ArrowUpRight className="w-3 h-3 opacity-80" />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>

          {/* ────────────────── PINNED STICKY FOOTER ────────────────── */}
          <div className="px-5 py-3.5 sm:px-6 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 backdrop-blur-sm shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 print:hidden">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              {summary?.hasHistory
                ? `Total ${timeline.length} lifecycle events recorded across purchase, inward, QC, adjustments, and usages.`
                : 'No historical transactions recorded yet.'}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportExcel}
                disabled={isExporting || isFetching || !material}
                className="h-9 px-3.5 text-xs rounded-xl flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shadow-xs disabled:opacity-50"
              >
                <FileSpreadsheet className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 ${isExporting ? 'animate-bounce' : ''}`} />
                {isExporting ? 'Generating Excel...' : 'Export Excel Report (.xlsx)'}
              </Button>
              <Button
                size="sm"
                onClick={onClose}
                className="h-9 px-4 text-xs rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-100"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
