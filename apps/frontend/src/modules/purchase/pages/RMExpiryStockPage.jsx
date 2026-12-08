import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import {
  Clock,
  CheckCircle2,
  AlertCircle,
  Search,
  RefreshCw,
  FileSpreadsheet,
  Trash2,
  Eye,
  Package,
  ArrowLeft,
  Lock,
  Scale,
  Tag,
  Calendar,
  MapPin,
  ShieldCheck,
  X,
  ChevronDown,
  Truck,
  FileText
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Pagination } from '@/components/ui/Pagination';
import Swal from 'sweetalert2';

const DEPLETED_STATUSES = new Set(['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED']);

// Robust, crash-proof date formatting helper
function formatSafeDate(dateVal, pattern = 'dd-MM-yyyy') {
  if (!dateVal || dateVal === '—' || dateVal === '-' || dateVal === 'N/A' || dateVal === 'null' || dateVal === 'undefined') {
    return '—';
  }
  if (typeof dateVal === 'string' && /^\d{2}-\d{2}-\d{4}$/.test(dateVal.trim())) {
    return dateVal.trim();
  }
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) {
      return typeof dateVal === 'string' && dateVal.length > 0 && dateVal !== '—' ? dateVal : '—';
    }
    return format(d, pattern);
  } catch {
    return typeof dateVal === 'string' && dateVal.length > 0 && dateVal !== '—' ? dateVal : '—';
  }
}

function formatQty(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

function formatInr(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getExpirySourceLabel(b) {
  if (b.isLabExempt) return 'Lab Exempt';
  if (b.expirySource === 'LAB_TEST') return 'Lab Verified';
  if (b.expirySource === 'GRN') return 'GRN Recorded';
  return 'PO / Batch';
}

function ExpiryStatusBadge({ healthStatus, daysRemaining }) {
  if (healthStatus === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
        EXPIRED ({Math.abs(Number(daysRemaining || 0))}d ago)
      </span>
    );
  }
  if (healthStatus === 'EXPIRING_SOON') {
    const isToday = Number(daysRemaining) === 0;
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
        {isToday ? 'EXPIRES TODAY' : `IN ${daysRemaining} DAYS`}
      </span>
    );
  }
  if (healthStatus === 'SAFE') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100/80 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        SAFE ({daysRemaining}d)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 whitespace-nowrap">
      NO EXPIRY
    </span>
  );
}

function LabDecisionBadge({ decision, isLabExempt }) {
  const upper = String(decision || 'N/A').toUpperCase();
  if (isLabExempt || upper === 'EXEMPT') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
        Lab Exempt
      </span>
    );
  }
  if (upper === 'PASS' || upper === 'PASSED' || upper === 'APPROVED') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
        {upper}
      </span>
    );
  }
  if (upper === 'FAIL' || upper === 'FAILED' || upper === 'REJECTED') {
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
        {upper}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
      {upper}
    </span>
  );
}

export default function RMExpiryStockPage() {
  const navigate = useNavigate();

  // Filters & State
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | UPCOMING | EXPIRED | EXPIRING_SOON | SAFE | NO_EXPIRY
  const [daysHorizon, setDaysHorizon] = useState('ALL'); // ALL | 7 | 30 | 60 | 90
  const [sortBy, setSortBy] = useState('FEFO'); // FEFO | DAYS_ASC | VALUE_DESC | QTY_DESC | NAME_ASC
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(15);
  const [lastRefreshed, setLastRefreshed] = useState(new Date());

  // Modal State for Inspecting Full Batch Traceability
  const [inspectModalBatch, setInspectModalBatch] = useState(null);

  // Fetch FEFO data from backend (returns only active batches with remaining netQty > 0)
  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['rm-fefo-stock', categoryFilter, statusFilter, daysHorizon],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (categoryFilter !== 'ALL') params.append('category', categoryFilter);
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (daysHorizon !== 'ALL') params.append('daysWindow', daysHorizon);

      const response = await api.get(`/rm-stock/fefo?${params.toString()}`);
      setLastRefreshed(new Date());
      return response.data;
    },
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

  // Strict defensive guard: never render already-used / 0-stock / depleted batches
  const activeBatches = useMemo(() => {
    const raw = data?.batches || [];
    return raw.filter((b) => {
      const rem = Number(b.netQty || 0);
      const st = String(b.status || '').toUpperCase();
      return rem > 0.0001 && !DEPLETED_STATUSES.has(st);
    });
  }, [data?.batches]);

  const summary = data?.summary || {
    totalBatches: 0,
    excludedDepletedCount: 0,
    totalExpiredBatches: 0,
    totalExpiredQty: 0,
    totalExpiredValue: 0,
    totalExpiringSoonBatches: 0,
    totalExpiringSoonQty: 0,
    totalExpiringSoonValue: 0,
    totalSafeBatches: 0,
    totalSafeQty: 0,
    totalSafeValue: 0,
    totalUpcomingBatches: 0,
    totalUpcomingQty: 0,
    totalUpcomingValue: 0,
    totalNoExpiryBatches: 0,
    totalActiveValue: 0,
    totalLossAtRisk: 0,
  };

  // Distinct Categories for Dropdown
  const categoryOptions = useMemo(() => {
    const set = new Set();
    activeBatches.forEach((b) => {
      if (b.category) set.add(b.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeBatches]);

  // Client-side search + custom sorting
  const filteredBatches = useMemo(() => {
    let list = activeBatches;
    if (searchTerm.trim()) {
      list = fuzzyFilterAndSort(list, searchTerm, (b) => {
        const cat = typeof b.category === 'object' && b.category !== null ? (b.category.name || '') : String(b.category || '');
        return [
          b.rawMaterialName,
          b.rawMaterialCode,
          b.batchNumber,
          b.mfgBatchNo,
          cat,
          b.poReferenceNo,
          b.grnReferenceNo,
          b.supplierName,
          b.storageLocation,
        ];
      });
    }

    if (sortBy === 'FEFO' && searchTerm.trim()) return list;
    const sorted = [...list];
    if (sortBy === 'DAYS_ASC') {
      sorted.sort((a, b) => (a.daysRemaining ?? 999999) - (b.daysRemaining ?? 999999));
    } else if (sortBy === 'VALUE_DESC') {
      sorted.sort((a, b) => Number(b.batchValue || 0) - Number(a.batchValue || 0));
    } else if (sortBy === 'QTY_DESC') {
      sorted.sort((a, b) => Number(b.netQty || 0) - Number(a.netQty || 0));
    } else if (sortBy === 'NAME_ASC') {
      sorted.sort((a, b) => String(a.rawMaterialName || '').localeCompare(String(b.rawMaterialName || '')));
    }
    return sorted;
  }, [activeBatches, searchTerm, sortBy]);

  // Pagination
  const totalPages = Math.ceil(filteredBatches.length / itemsPerPage) || 1;
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedBatches = useMemo(() => {
    const start = (safeCurrentPage - 1) * itemsPerPage;
    return filteredBatches.slice(start, start + itemsPerPage);
  }, [filteredBatches, safeCurrentPage, itemsPerPage]);

  // Move to Wastage action
  const handleMoveToWastage = (batch) => {
    const isDark = document.documentElement.classList.contains('dark');
    Swal.fire({
      title: 'Move Batch to Wastage?',
      html: `
        <div class="text-left text-xs space-y-2 mt-2">
          <p>You are about to transfer remaining expired/expiring batch stock to raw material waste:</p>
          <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono space-y-1">
            <div><span class="text-slate-400">Material:</span> <b>${batch.rawMaterialName} (${batch.rawMaterialCode})</b></div>
            <div><span class="text-slate-400">Our Batch:</span> <b class="text-indigo-600 dark:text-indigo-400">${batch.batchNumber}</b></div>
            <div><span class="text-slate-400">Remaining Qty:</span> <b>${formatQty(batch.netQty)} ${batch.uom}</b> (of ${formatQty(batch.receivedQty)})</div>
            <div><span class="text-slate-400">Weight:</span> <b>${batch.weight || '—'}</b></div>
            <div><span class="text-slate-400">MFG Batch:</span> <b>${batch.mfgBatchNo || '—'}</b></div>
            <div><span class="text-slate-400">Expiry Date:</span> <b class="text-rose-600">${formatSafeDate(batch.expiryDate)}</b></div>
            <div><span class="text-slate-400">Remaining Value:</span> <b>${formatInr(batch.batchValue)}</b></div>
          </div>
          <p class="text-[11px] text-slate-500">This will prefill the RM Waste docket with full batch traceability.</p>
        </div>
      `,
      icon: 'warning',
      iconColor: '#ef4444',
      showCancelButton: true,
      confirmButtonText: 'Yes, Proceed to Waste Docket',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      background: isDark ? '#0f172a' : '#ffffff',
      color: isDark ? '#f8fafc' : '#0f172a',
      customClass: {
        popup: 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl',
        confirmButton: 'rounded-xl text-xs font-bold px-4 py-2',
        cancelButton: 'rounded-xl text-xs font-bold px-4 py-2'
      }
    }).then((result) => {
      if (result.isConfirmed) {
        navigate('/waste/raw-material/add', {
          state: {
            prefillBatch: {
              rawMaterialId: batch.rawMaterialId,
              rawMaterialName: batch.rawMaterialName,
              rawMaterialCode: batch.rawMaterialCode,
              category: batch.category,
              uom: batch.uom,
              totalRmStock: batch.totalRmStock,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              quantity: batch.netQty,
              batchQuantity: batch.netQty,
              weight: batch.weight || '',
              mfgBatchNo: batch.mfgBatchNo || '',
              mfgDate: batch.mfgDate ? (formatSafeDate(batch.mfgDate, 'yyyy-MM-dd') === '—' ? '' : formatSafeDate(batch.mfgDate, 'yyyy-MM-dd')) : '',
              expiryDate: batch.expiryDate ? (formatSafeDate(batch.expiryDate, 'yyyy-MM-dd') === '—' ? '' : formatSafeDate(batch.expiryDate, 'yyyy-MM-dd')) : '',
              ratePerUnit: batch.ratePerUnit || 0,
              lossAmount: batch.batchValue || 0,
              note: `Batch ${batch.batchNumber} (${formatQty(batch.netQty)} ${batch.uom}) moved to wastage from FEFO expiry tracker.`
            }
          }
        });
      }
    });
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (filteredBatches.length === 0) {
      Swal.fire({ title: 'No Data', text: 'No active remaining batches available to export.', icon: 'info' });
      return;
    }

    const rows = filteredBatches.map((b, idx) => ({
      'SN': idx + 1,
      'Raw Material Code': b.rawMaterialCode,
      'Raw Material Name': b.rawMaterialName,
      'Category': b.category,
      'Total RM Stock': `${formatQty(b.totalRmStock)} ${b.uom}`,
      'Our Batch No': b.batchNumber,
      'Received Qty': b.receivedQty,
      'Used Qty': b.usedQty || 0,
      'Wasted Qty': b.wastedQty || 0,
      'Remaining Batch Qty': b.netQty,
      'UOM': b.uom,
      'Unit Rate (₹)': b.ratePerUnit || 0,
      'Remaining Value (₹)': b.batchValue || 0,
      'Weight': b.weight || '—',
      'MFG Batch No': b.mfgBatchNo || '—',
      'MFG Date': formatSafeDate(b.mfgDate),
      'Expiry Date': b.expiryDate ? formatSafeDate(b.expiryDate) : 'No Expiry',
      'Expiry Source': getExpirySourceLabel(b),
      'Lab Status': b.labDecision,
      'Days Remaining': b.daysRemaining !== null ? b.daysRemaining : '—',
      'Expiry Status': b.healthStatus,
      'PO Number': b.poReferenceNo,
      'GRN Number': b.grnReferenceNo,
      'Received Date': formatSafeDate(b.receivedDate),
      'Supplier': b.supplierName,
      'Storage Location': b.storageLocation,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'FEFO_Active_Expiry');
    XLSX.writeFile(wb, `FEFO_RM_Active_Expiry_${formatSafeDate(new Date())}.xlsx`);
  };

  const resetAllFilters = () => {
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
    setDaysHorizon('ALL');
    setSortBy('FEFO');
    setSearchTerm('');
    setCurrentPage(1);
  };

  const hasActiveFilter = categoryFilter !== 'ALL' || statusFilter !== 'ALL' || daysHorizon !== 'ALL' || sortBy !== 'FEFO' || Boolean(searchTerm);

  return (
    <div className="w-full max-w-full overflow-x-hidden px-2.5 sm:px-4 py-2.5 space-y-3 mx-auto transition-all duration-200">
      {/* Top Header Panel */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-2.5 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/rm/stock')}
            className="h-8 w-8 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            title="Back to All RM Stock"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>

          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-200/80 dark:border-amber-800 shadow-2xs shrink-0">
            <Clock className="w-4.5 h-4.5" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white">
                RM Remaining Stock &amp; Expiry (FEFO)
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                {activeBatches.length} Active Remaining
              </span>
              {Number(summary.excludedDepletedCount || 0) > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {summary.excludedDepletedCount} Used / 0-Stock Hidden
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              Showing only batches with physical remaining stock (&gt; 0). Zero-stock / fully consumed batches are excluded.
              <span className="ml-2 font-mono text-[10px] text-slate-400 dark:text-slate-500">
                Synced: {lastRefreshed.toLocaleTimeString()}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full md:w-auto justify-start md:justify-end shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/rm/stock')}
            className="h-8 px-2.5 text-xs text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/80 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Package className="w-3.5 h-3.5 text-indigo-500" />
            <span>All RM Stock</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="h-8 px-2.5 text-xs text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>{isFetching ? 'Syncing...' : 'Sync'}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            className="h-8 px-2.5 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/80 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 shadow-2xs cursor-pointer inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Export FEFO</span>
          </Button>
        </div>
      </header>

      {/* KPI Metric Summary Cards (Responsive 2 cols on mobile -> 4 cols on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
        {/* Card 1: Upcoming Active Remaining (>0 days) */}
        <button
          type="button"
          onClick={() => { setStatusFilter(statusFilter === 'UPCOMING' ? 'ALL' : 'UPCOMING'); setCurrentPage(1); }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer shadow-2xs ${
            statusFilter === 'UPCOMING'
              ? 'bg-emerald-100/80 dark:bg-emerald-950/80 border-emerald-400 dark:border-emerald-600 ring-2 ring-emerald-500/30'
              : 'bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent dark:from-emerald-500/20 dark:via-slate-900 dark:to-slate-900 border-emerald-200/80 dark:border-emerald-800/60 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 truncate">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> Upcoming Remaining
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-black font-mono shrink-0">
              {summary.totalUpcomingBatches}
            </span>
          </div>
          <div className="text-base sm:text-lg font-black font-mono text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {formatQty(summary.totalUpcomingQty)} <span className="text-[11px] font-semibold">Units</span>
          </div>
          <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5 font-medium truncate">
            Active Value: {formatInr(summary.totalUpcomingValue)}
          </div>
        </button>

        {/* Card 2: Expiring Soon (<=30 Days) */}
        <button
          type="button"
          onClick={() => { setStatusFilter(statusFilter === 'EXPIRING_SOON' ? 'ALL' : 'EXPIRING_SOON'); setCurrentPage(1); }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer shadow-2xs ${
            statusFilter === 'EXPIRING_SOON'
              ? 'bg-amber-100/80 dark:bg-amber-950/80 border-amber-400 dark:border-amber-600 ring-2 ring-amber-500/30'
              : 'bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent dark:from-amber-500/20 dark:via-slate-900 dark:to-slate-900 border-amber-200/80 dark:border-amber-800/60 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-amber-700 dark:text-amber-400 flex items-center gap-1 truncate">
              <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" /> Expiring Soon (≤30d)
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-black font-mono shrink-0">
              {summary.totalExpiringSoonBatches}
            </span>
          </div>
          <div className="text-base sm:text-lg font-black font-mono text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {formatQty(summary.totalExpiringSoonQty)} <span className="text-[11px] font-semibold">Units</span>
          </div>
          <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5 font-medium truncate">
            At-Risk Value: {formatInr(summary.totalExpiringSoonValue)}
          </div>
        </button>

        {/* Card 3: Expired With Stock (>0 left in Store) */}
        <button
          type="button"
          onClick={() => { setStatusFilter(statusFilter === 'EXPIRED' ? 'ALL' : 'EXPIRED'); setCurrentPage(1); }}
          className={`text-left p-3 rounded-xl border transition-all cursor-pointer shadow-2xs ${
            statusFilter === 'EXPIRED'
              ? 'bg-rose-100/80 dark:bg-rose-950/80 border-rose-400 dark:border-rose-600 ring-2 ring-rose-500/30'
              : 'bg-gradient-to-br from-rose-500/10 via-rose-500/5 to-transparent dark:from-rose-500/20 dark:via-slate-900 dark:to-slate-900 border-rose-200/80 dark:border-rose-800/60 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-rose-700 dark:text-rose-400 flex items-center gap-1 truncate">
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" /> Expired In Store
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[10px] font-black font-mono shrink-0">
              {summary.totalExpiredBatches}
            </span>
          </div>
          <div className="text-base sm:text-lg font-black font-mono text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            {formatQty(summary.totalExpiredQty)} <span className="text-[11px] font-semibold">Units</span>
          </div>
          <div className="text-[10px] text-rose-600/90 dark:text-rose-400 mt-0.5 font-medium truncate">
            Expired Value: {formatInr(summary.totalExpiredValue)}
          </div>
        </button>

        {/* Card 4: Total Remaining Risk & Active Stock Value */}
        <div className="p-3 rounded-xl bg-gradient-to-br from-indigo-500/10 via-indigo-500/5 to-transparent dark:from-indigo-500/20 dark:via-slate-900 dark:to-slate-900 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-indigo-700 dark:text-indigo-400 truncate">
              Active Stock Exposure
            </span>
            <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold shrink-0">
              Value
            </span>
          </div>
          <div className="text-base sm:text-lg font-black font-mono text-slate-900 dark:text-white mt-1 tabular-nums truncate">
            {formatInr(summary.totalActiveValue)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            Risk Exposure: {formatInr(summary.totalLossAtRisk)}
          </div>
        </div>
      </div>

      {/* Main Card */}
      <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden flex flex-col text-xs">
        <CardContent className="p-0">
          {/* Quick Status Pill Tabs */}
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 flex items-center gap-1.5 overflow-x-auto">
            {[
              { id: 'ALL', label: 'All Remaining', count: summary.totalBatches },
              { id: 'UPCOMING', label: 'Upcoming Remaining', count: summary.totalUpcomingBatches },
              { id: 'EXPIRING_SOON', label: 'Expiring ≤30d', count: summary.totalExpiringSoonBatches },
              { id: 'EXPIRED', label: 'Expired With Stock', count: summary.totalExpiredBatches },
              { id: 'SAFE', label: 'Safe >30d', count: summary.totalSafeBatches },
              { id: 'NO_EXPIRY', label: 'No Expiry Date', count: summary.totalNoExpiryBatches },
            ].map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => { setStatusFilter(pill.id); setCurrentPage(1); }}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer border transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600 shadow-2xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}>
                    {pill.count || 0}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filter & Search Toolbar */}
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2">
            <div className="relative flex-1 lg:max-w-md">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search RM name, code, batch #, MFG batch, PO, GRN, supplier..."
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                className="w-full pl-8 pr-7 py-1.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 h-8"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
              {/* Category */}
              <div className="relative flex items-center">
                <select
                  value={categoryFilter}
                  onChange={(e) => { setCategoryFilter(e.target.value); setCurrentPage(1); }}
                  aria-label="Filter by category"
                  className="w-full sm:w-auto h-8 pl-2.5 pr-6 text-xs font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 appearance-none cursor-pointer"
                >
                  <option value="ALL">All Categories</option>
                  {categoryOptions.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none text-slate-400" />
              </div>

              {/* Horizon */}
              <div className="relative flex items-center">
                <select
                  value={daysHorizon}
                  onChange={(e) => { setDaysHorizon(e.target.value); setCurrentPage(1); }}
                  aria-label="Filter by days horizon"
                  className="w-full sm:w-auto h-8 pl-2.5 pr-6 text-xs font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 appearance-none cursor-pointer"
                >
                  <option value="ALL">All Horizons</option>
                  <option value="7">Next 7 Days</option>
                  <option value="30">Next 30 Days</option>
                  <option value="60">Next 60 Days</option>
                  <option value="90">Next 90 Days</option>
                </select>
                <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none text-slate-400" />
              </div>

              {/* Sort By */}
              <div className="relative flex items-center">
                <select
                  value={sortBy}
                  onChange={(e) => { setSortBy(e.target.value); setCurrentPage(1); }}
                  aria-label="Sort batches"
                  className="w-full sm:w-auto h-8 pl-2.5 pr-6 text-xs font-bold border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 appearance-none cursor-pointer"
                >
                  <option value="FEFO">Sort: FEFO Priority</option>
                  <option value="DAYS_ASC">Sort: Earliest Expiry</option>
                  <option value="VALUE_DESC">Sort: Highest Value</option>
                  <option value="QTY_DESC">Sort: Highest Stock</option>
                  <option value="NAME_ASC">Sort: Material A–Z</option>
                </select>
                <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none text-slate-400" />
              </div>

              {/* Rows per Page */}
              <div className="relative flex items-center">
                <select
                  value={itemsPerPage}
                  onChange={(e) => { setItemsPerPage(Number(e.target.value)); setCurrentPage(1); }}
                  aria-label="Rows per page"
                  className="w-full sm:w-auto h-8 pl-2.5 pr-6 text-xs font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 appearance-none cursor-pointer"
                >
                  {[15, 25, 50, 100].map((n) => (
                    <option key={n} value={n}>{n} / page</option>
                  ))}
                </select>
                <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none text-slate-400" />
              </div>

              {hasActiveFilter && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetAllFilters}
                  className="col-span-2 sm:col-span-1 h-8 px-2.5 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                >
                  Reset
                </Button>
              )}
            </div>
          </div>

          {/* Mobile & Tablet Card View (< lg: 0 horizontal overflow, full batch traceability) */}
          <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {isLoading ? (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <RefreshCw className="w-6 h-6 animate-spin text-amber-500 mx-auto" />
                <p className="text-xs font-semibold">Loading Active Remaining Batches...</p>
              </div>
            ) : paginatedBatches.length === 0 ? (
              <div className="py-12 px-4 text-center text-slate-400 space-y-2">
                <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-semibold">No active remaining batches matched your filters.</p>
              </div>
            ) : (
              paginatedBatches.map((b, idx) => {
                const rowNumber = (safeCurrentPage - 1) * itemsPerPage + idx + 1;
                const remPct = b.receivedQty > 0 ? Math.min(100, Math.round((b.netQty / b.receivedQty) * 100)) : 100;
                const isExpired = b.healthStatus === 'EXPIRED';
                const isExpiringSoon = b.healthStatus === 'EXPIRING_SOON';

                return (
                  <div
                    key={b.id || idx}
                    className={`p-3 sm:p-4 space-y-2.5 ${
                      isExpired
                        ? 'bg-rose-50/45 dark:bg-rose-950/20'
                        : isExpiringSoon
                          ? 'bg-amber-50/35 dark:bg-amber-950/20'
                          : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    {/* Header Strip */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono font-bold text-slate-400">#{rowNumber}</span>
                          <span className="font-mono text-[10px] font-extrabold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 px-1.5 py-0.5 rounded">
                            {b.rawMaterialCode}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                            {b.category}
                          </span>
                        </div>
                        <h3 className="font-black text-sm text-slate-900 dark:text-white leading-tight">
                          {b.rawMaterialName}
                        </h3>
                      </div>
                      <ExpiryStatusBadge healthStatus={b.healthStatus} daysRemaining={b.daysRemaining} />
                    </div>

                    {/* Batch + MFG Banner */}
                    <div className="p-2 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/35 border border-indigo-100 dark:border-indigo-900/50 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>{b.batchNumber}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-300 font-mono">
                        {b.mfgBatchNo && <span>MFG: {b.mfgBatchNo}</span>}
                        {b.weight && <span>• Wt: {b.weight}</span>}
                      </div>
                    </div>

                    {/* Remaining Stock Progress + Value */}
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Remaining Batch Qty</span>
                          <span className="font-mono font-black text-base text-slate-900 dark:text-white">
                            {formatQty(b.netQty)} <span className="text-[11px] font-semibold uppercase text-slate-500">{b.uom}</span>
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Remaining Value</span>
                          <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                            {formatInr(b.batchValue)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${remPct}%` }} />
                      </div>
                      <div className="flex flex-wrap items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                        <span>Rcvd: {formatQty(b.receivedQty)}</span>
                        <span>Used: {formatQty(b.usedQty || 0)}</span>
                        <span>RM Stock: {formatQty(b.totalRmStock)} {b.uom}</span>
                      </div>
                    </div>

                    {/* Source PO / GRN / Supplier / Dates */}
                    <div className="grid grid-cols-2 gap-2 text-[11px] p-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-white/70 dark:bg-slate-950/30">
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400">Traceability &amp; Supplier</div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{b.supplierName}</div>
                        <div className="font-mono text-[10px] text-slate-500 truncate">PO: {b.poReferenceNo} • GRN: {b.grnReferenceNo}</div>
                        <div className="text-[10px] text-slate-500 truncate">Loc: {b.storageLocation}</div>
                      </div>
                      <div className="space-y-0.5 text-right">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400">Dates &amp; QC</div>
                        <div className="font-mono text-[10.5px]">MFG: {formatSafeDate(b.mfgDate)}</div>
                        <div className={`font-mono font-bold ${isExpired ? 'text-rose-600 dark:text-rose-400' : isExpiringSoon ? 'text-amber-600 dark:text-amber-400' : 'text-slate-800 dark:text-slate-100'}`}>
                          EXP: {b.expiryDate ? formatSafeDate(b.expiryDate) : 'No Expiry'}
                        </div>
                        <div className="flex items-center justify-end gap-1 pt-0.5">
                          <span className="text-[10px] text-slate-400">{getExpirySourceLabel(b)}</span>
                          <LabDecisionBadge decision={b.labDecision} isLabExempt={b.isLabExempt} />
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setInspectModalBatch(b)}
                        className="flex-1 h-8 text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 rounded-lg cursor-pointer inline-flex items-center justify-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View All Details</span>
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleMoveToWastage(b)}
                        className={`flex-1 h-8 text-xs font-extrabold rounded-lg cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                          isExpired
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Move to Waste</span>
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table View (>= lg: Full traceability + sticky header + tabular alignment) */}
          <div className="hidden lg:block overflow-x-auto max-h-[64vh] min-h-[340px]">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-[10.5px] font-black text-slate-600 dark:text-slate-200 uppercase tracking-wide select-none shadow-2xs">
                <tr>
                  <th className="py-2.5 px-2.5 text-center w-9">#</th>
                  <th className="py-2.5 px-2.5 min-w-[175px]">Raw Material &amp; Location</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">RM Total</th>
                  <th className="py-2.5 px-2.5 min-w-[165px]">Our Batch / MFG Batch</th>
                  <th className="py-2.5 px-2.5 text-right min-w-[155px]">Remaining Stock &amp; Value</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">Weight</th>
                  <th className="py-2.5 px-2.5 min-w-[155px]">PO / GRN / Supplier</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">MFG &amp; Expiry Date</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Lab QC</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Expiry Status</th>
                  <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 font-medium">
                {isLoading ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-400">
                      <RefreshCw className="w-6 h-6 animate-spin text-amber-500 mx-auto mb-2" />
                      <span className="text-xs font-semibold">Loading Active Remaining FEFO Matrix...</span>
                    </td>
                  </tr>
                ) : paginatedBatches.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-400">
                      <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                      <span className="text-xs font-semibold">No active remaining batches match current filters.</span>
                    </td>
                  </tr>
                ) : (
                  paginatedBatches.map((b, idx) => {
                    const rowNumber = (safeCurrentPage - 1) * itemsPerPage + idx + 1;
                    const remPct = b.receivedQty > 0 ? Math.min(100, Math.round((b.netQty / b.receivedQty) * 100)) : 100;
                    const isExpired = b.healthStatus === 'EXPIRED';
                    const isExpiringSoon = b.healthStatus === 'EXPIRING_SOON';

                    return (
                      <tr
                        key={b.id || idx}
                        className={`transition-colors ${
                          isExpired
                            ? 'bg-rose-50/55 dark:bg-rose-950/20 hover:bg-rose-100/50 dark:hover:bg-rose-950/35'
                            : isExpiringSoon
                              ? 'bg-amber-50/45 dark:bg-amber-950/20 hover:bg-amber-100/40 dark:hover:bg-amber-950/30'
                              : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/45'
                        }`}
                      >
                        <td className="py-2 px-2.5 text-center font-mono text-[11px] text-slate-400 font-bold tabular-nums">
                          {rowNumber}
                        </td>

                        <td className="py-2 px-2.5">
                          <div className="font-bold text-slate-900 dark:text-white leading-tight">{b.rawMaterialName}</div>
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            <span className="font-mono text-[10px] font-extrabold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200/60 dark:border-indigo-800/60 px-1.5 py-0.2 rounded">
                              {b.rawMaterialCode}
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">{b.category}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                            <MapPin className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate max-w-[155px]">{b.storageLocation}</span>
                          </div>
                        </td>

                        <td className="py-2 px-2.5 text-right whitespace-nowrap tabular-nums">
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{formatQty(b.totalRmStock)}</span>
                          <span className="text-[10px] text-slate-400 ml-1 uppercase">{b.uom}</span>
                        </td>

                        <td className="py-2 px-2.5">
                          <div className="flex items-center gap-1">
                            <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-mono font-bold text-xs text-indigo-700 dark:text-indigo-300 select-all">
                              {b.batchNumber}
                            </span>
                            {b.batchNumber.match(/-[A-Z]$/) && (
                              <span className="text-[9.5px] font-black bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 px-1 rounded">
                                Split {b.batchNumber.slice(-1)}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            MFG Batch: <strong className="text-slate-700 dark:text-slate-300">{b.mfgBatchNo || '—'}</strong>
                          </div>
                        </td>

                        <td className="py-2 px-2.5 text-right tabular-nums">
                          <div className="font-mono font-black text-xs text-slate-900 dark:text-white">
                            {formatQty(b.netQty)} <span className="text-[10px] font-semibold uppercase text-slate-500">{b.uom}</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden my-1">
                            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${remPct}%` }} />
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            Rcvd {formatQty(b.receivedQty)} • Used {formatQty(b.usedQty || 0)}
                          </div>
                          <div className="text-[10.5px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {formatInr(b.batchValue)} {b.ratePerUnit > 0 ? `@ ₹${b.ratePerUnit}` : ''}
                          </div>
                        </td>

                        <td className="py-2 px-2.5 whitespace-nowrap text-xs text-slate-700 dark:text-slate-300">
                          {b.weight || '—'}
                        </td>

                        <td className="py-2 px-2.5">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[165px]" title={b.supplierName}>
                            {b.supplierName}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            PO: {b.poReferenceNo}
                          </div>
                          <div className="font-mono text-[10px] text-teal-600 dark:text-teal-400">
                            GRN: {b.grnReferenceNo} ({formatSafeDate(b.receivedDate)})
                          </div>
                        </td>

                        <td className="py-2 px-2.5 whitespace-nowrap font-mono">
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            MFG: {formatSafeDate(b.mfgDate)}
                          </div>
                          <div className={`text-xs font-bold ${isExpired ? 'text-rose-600 dark:text-rose-400' : isExpiringSoon ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
                            EXP: {b.expiryDate ? formatSafeDate(b.expiryDate) : 'No Expiry'}
                          </div>
                          <div className="text-[9.5px] font-sans font-semibold text-slate-400">
                            {getExpirySourceLabel(b)}
                          </div>
                        </td>

                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          <LabDecisionBadge decision={b.labDecision} isLabExempt={b.isLabExempt} />
                        </td>

                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          <ExpiryStatusBadge healthStatus={b.healthStatus} daysRemaining={b.daysRemaining} />
                        </td>

                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setInspectModalBatch(b)}
                              className="h-7 px-2 text-[10.5px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/60 cursor-pointer inline-flex items-center gap-1"
                              title="View full traceability, quantities & split allocations"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View</span>
                            </Button>

                            <Button
                              size="sm"
                              onClick={() => handleMoveToWastage(b)}
                              className={`h-7 px-2 text-[10.5px] font-extrabold rounded-lg cursor-pointer inline-flex items-center gap-1 ${
                                isExpired
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                              }`}
                              title="Move remaining batch stock to RM Wastage"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Waste</span>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs">
            <div className="text-slate-500 dark:text-slate-400 font-medium text-[11px] tabular-nums">
              Showing {filteredBatches.length > 0 ? (safeCurrentPage - 1) * itemsPerPage + 1 : 0} to{' '}
              {Math.min(safeCurrentPage * itemsPerPage, filteredBatches.length)} of {filteredBatches.length} active batches
            </div>
            {totalPages > 1 && (
              <Pagination
                currentPage={safeCurrentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
              />
            )}
          </div>
        </CardContent>
      </Card>

      {/* Inspect Batch Full Traceability Modal */}
      {inspectModalBatch && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          onClick={() => setInspectModalBatch(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden text-xs flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center border border-indigo-200 dark:border-indigo-800 shrink-0">
                  <Package className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-slate-900 dark:text-white truncate">
                    Batch Complete Details &amp; Traceability
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                    {inspectModalBatch.rawMaterialName} ({inspectModalBatch.rawMaterialCode}) • {inspectModalBatch.batchNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectModalBatch(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Stock & Valuation Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/60 tabular-nums">
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Received Qty</span>
                  <div className="font-mono font-bold text-slate-800 dark:text-slate-200 text-sm">
                    {formatQty(inspectModalBatch.receivedQty)} {inspectModalBatch.uom}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Used / Consumed</span>
                  <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300 text-sm">
                    {formatQty(inspectModalBatch.usedQty || 0)} {inspectModalBatch.uom}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Wasted</span>
                  <div className="font-mono font-bold text-rose-600 dark:text-rose-400 text-sm">
                    {formatQty(inspectModalBatch.wastedQty || 0)} {inspectModalBatch.uom}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-emerald-700 dark:text-emerald-400 block">Remaining Stock</span>
                  <div className="font-mono font-black text-emerald-700 dark:text-emerald-300 text-sm">
                    {formatQty(inspectModalBatch.netQty)} {inspectModalBatch.uom}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Remaining Value</span>
                  <div className="font-mono font-black text-slate-900 dark:text-white text-sm">
                    {formatInr(inspectModalBatch.batchValue)}
                  </div>
                  {inspectModalBatch.ratePerUnit > 0 && (
                    <span className="text-[10px] text-slate-400">Rate: ₹{inspectModalBatch.ratePerUnit}/{inspectModalBatch.uom}</span>
                  )}
                </div>
              </div>

              {/* Procurement, Store & Quality Metadata */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800">
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 flex items-center gap-1">
                    <FileText className="w-3 h-3" /> PO Reference
                  </span>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">{inspectModalBatch.poReferenceNo}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 flex items-center gap-1">
                    <Truck className="w-3 h-3" /> GRN / Received
                  </span>
                  <div className="font-mono font-bold text-teal-600 dark:text-teal-400 mt-0.5">{inspectModalBatch.grnReferenceNo}</div>
                  <div className="text-[10px] text-slate-400">{formatSafeDate(inspectModalBatch.receivedDate)}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 block">Supplier</span>
                  <div className="font-bold text-slate-900 dark:text-white mt-0.5 break-words">{inspectModalBatch.supplierName}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-extrabold text-slate-400 flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" /> Store &amp; QC Status
                  </span>
                  <div className="font-medium text-slate-700 dark:text-slate-300 mt-0.5">{inspectModalBatch.storageLocation}</div>
                  <div className="mt-1">
                    <LabDecisionBadge decision={inspectModalBatch.labDecision} isLabExempt={inspectModalBatch.isLabExempt} />
                  </div>
                </div>
              </div>

              {/* Split Batches Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Batch Lots &amp; Splits ({inspectModalBatch.allSplitBatches?.length || 1})
                  </h3>
                  <Badge variant="outline" className="text-[10px] font-mono font-bold text-indigo-600">
                    Active Balance: {formatQty(inspectModalBatch.netQty)} {inspectModalBatch.uom}
                  </Badge>
                </div>
                <ExpiryStatusBadge healthStatus={inspectModalBatch.healthStatus} daysRemaining={inspectModalBatch.daysRemaining} />
              </div>

              {/* Split Batches Breakdown */}
              <div className="space-y-2">
                {inspectModalBatch.allSplitBatches?.map((sb, sbIdx) => (
                  <div
                    key={sbIdx}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-xs text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800">
                          #{sb.splitIndex || sbIdx + 1}
                        </span>
                        <Lock className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-mono font-bold text-xs text-slate-900 dark:text-white tracking-wide">
                          {sb.batchNumber}
                        </span>
                      </div>
                      <span className="font-mono font-black text-xs text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                        Allocated Lot: {formatQty(sb.quantity)} {inspectModalBatch.uom}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase text-slate-400 flex items-center gap-1">
                          <Scale className="w-3 h-3 text-indigo-500" /> Weight
                        </span>
                        <div className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                          {sb.weight || inspectModalBatch.weight || '—'}
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] font-extrabold uppercase text-slate-400 flex items-center gap-1">
                          <Tag className="w-3 h-3 text-indigo-500" /> MFG Batch
                        </span>
                        <div className="font-mono font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                          {sb.mfgBatchNo || inspectModalBatch.mfgBatchNo || '—'}
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] font-extrabold uppercase text-slate-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-indigo-500" /> MFG Date
                        </span>
                        <div className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                          {formatSafeDate(sb.mfgDate || inspectModalBatch.mfgDate)}
                        </div>
                      </div>
                      <div>
                        <span className="text-[10px] font-extrabold uppercase text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-indigo-500" /> Expiry Date
                        </span>
                        <div className="font-mono font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                          {formatSafeDate(sb.expDate || inspectModalBatch.expiryDate)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 font-medium">
                Source: <b>{getExpirySourceLabel(inspectModalBatch)}</b>
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const target = inspectModalBatch;
                    setInspectModalBatch(null);
                    handleMoveToWastage(target);
                  }}
                  className="h-8 px-3 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-xl shadow-md cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Move Remaining to Wastage</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setInspectModalBatch(null)}
                  className="h-8 px-3 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
