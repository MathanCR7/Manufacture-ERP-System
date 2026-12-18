import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/axios';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import { 
  Factory, Plus, Search, Filter, RefreshCw, Eye, CheckCircle2, 
  Clock, AlertCircle, Play, Sparkles, Database, FileText, ChevronRight,
  Package, Check, Layers, Lock, FlaskConical, X, ArrowUpDown, ArrowUp, ArrowDown,
  RotateCcw, ChevronDown, Printer, Tag, Pencil, Sliders, Droplets, Trash2,
  FileSpreadsheet
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Pagination } from '@/components/ui/Pagination';
import BatchCompletionModal from '../components/BatchCompletionModal';
import ProductionBatchDetailModal from '../components/ProductionBatchDetailModal';
import BatchLabelModal from '../components/BatchLabelModal';
import ProductionFloorCockpitModal from '../components/ProductionFloorCockpitModal';
import { analyzeProductionBatchNumber } from '../utils/batchNumberUtil';
import useAuthStore from '@/app/store/authStore';
import Swal from 'sweetalert2';

export default function StandardProductionListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);

  // View Details Modal State
  const [viewModalOpen, setViewModalOpen] = useState(false);
  const [selectedViewBatchId, setSelectedViewBatchId] = useState(null);

  const urlReportBatchId = searchParams.get('reportBatchId');
  const urlCockpitBatchId = searchParams.get('cockpitBatchId');
  const urlCockpitDayNo = searchParams.get('dayNo') ? Number(searchParams.get('dayNo')) : null;
  const urlCockpitMode = searchParams.get('mode') === 'report' ? 'REPORT' : 'STEPS';

  // Production Floor Execution Cockpit Modal State (combined local triggers + deep-link URL params)
  const [cockpitModalOpen, setCockpitModalOpen] = useState(false);
  const [selectedCockpitBatchId, setSelectedCockpitBatchId] = useState(null);
  const [selectedCockpitDayNo, setSelectedCockpitDayNo] = useState(null);
  const [cockpitViewMode, setCockpitViewMode] = useState('STEPS');
  const [isCockpitReadOnly, setIsCockpitReadOnly] = useState(false);

  const activeCockpitBatchId = selectedCockpitBatchId || urlReportBatchId || urlCockpitBatchId;
  const isCockpitOpen = cockpitModalOpen || Boolean(urlReportBatchId || urlCockpitBatchId);
  const effectiveCockpitViewMode = selectedCockpitBatchId
    ? cockpitViewMode
    : (urlReportBatchId ? 'REPORT' : urlCockpitMode);
  const effectiveCockpitReadOnly = selectedCockpitBatchId
    ? isCockpitReadOnly
    : Boolean(urlReportBatchId || urlCockpitMode === 'REPORT');
  const effectiveCockpitDayNo = selectedCockpitBatchId
    ? selectedCockpitDayNo
    : urlCockpitDayNo;

  // GS1 Label Modal State
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [selectedLabelBatch, setSelectedLabelBatch] = useState(null);
  
  // Role visibility (hide amounts for production role, allow admin to see all)
  const currentUser = useAuthStore(s => s.user);
  const isProductionRole = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toUpperCase();
    const email = (currentUser.email || '').toLowerCase();
    if (role === 'MAIN_MASTER' || role === 'ADMIN' || role === 'SUPERVISOR') return false;
    return role === 'PRODUCTION_STAFF' || role === 'OPERATOR' || role.includes('PRODUCTION') || email.includes('production');
  }, [currentUser]);
  const canViewCosting = !isProductionRole;

  // Only Admin has permission to view & perform batch deletion (hidden for production role)
  const isAdmin = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toUpperCase();
    return role === 'MAIN_MASTER' || role === 'ADMIN' || role === 'SUPERVISOR';
  }, [currentUser]);
  const canDeleteBatch = isAdmin && !isProductionRole;

  // Batch Completion Modal State
  const [completionModalOpen, setCompletionModalOpen] = useState(false);
  const [batchToComplete, setBatchToComplete] = useState(null);
  const [completing, setCompleting] = useState(false);
  
  // Pro Filters & Search State
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [baseFilter, setBaseFilter] = useState('ALL');
  const [shiftFilter, setShiftFilter] = useState('ALL');
  const [datePreset, setDatePreset] = useState('ALL'); // ALL, TODAY, THIS_WEEK, THIS_MONTH

  // Multi-Row Selection State
  const [selectedBatchIds, setSelectedBatchIds] = useState([]);

  // Sorting State - default date descending (latest first)
  const [sortBy, setSortBy] = useState('date_desc');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const fetchBatches = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({ type: 'STANDARD', limit: '200' });
      const res = await api.get(`/production/batches-redesign?${params.toString()}`);
      setBatches(res.data?.batches || []);
    } catch (err) {
      console.error('Failed to load standard production batches', err);
      try {
        const legacyRes = await api.get('/production?status=all');
        const list = legacyRes.data?.batches || [];
        setBatches(list.filter(b => b.productionType !== 'Make to Order' && b.productionType !== 'ORDER_BASED'));
      } catch (e) {
        Swal.fire({ title: 'Error', text: 'Failed to load batches.', icon: 'error' });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBatches();
  }, []);

  // Distinct Base Masters for filter dropdown
  const baseOptions = useMemo(() => {
    const set = new Set();
    batches.forEach(b => {
      if (b.baseName) set.add(b.baseName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [batches]);

  // Computed status counts for filter pills
  const statusCounts = useMemo(() => {
    const counts = {
      ALL: batches.length,
      PLANNED: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      QC_QUEUE: 0,
      PAUSED: 0
    };
    batches.forEach(b => {
      const s = (b.status || '').toLowerCase();
      if (s === 'planned' || s === 'draft') counts.PLANNED++;
      else if (s === 'in progress') counts.IN_PROGRESS++;
      else if (s === 'completed' || s === 'qc_passed') counts.COMPLETED++;
      else if (s.includes('qc') || s.includes('lab test')) counts.QC_QUEUE++;
      else if (s === 'paused') counts.PAUSED++;
    });
    return counts;
  }, [batches]);

  // Row Selection Handlers
  const handleToggleSelectBatch = (id) => {
    setSelectedBatchIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (currentPageBatches) => {
    const pageIds = currentPageBatches.map(b => b.id);
    const allSelectedOnPage = pageIds.length > 0 && pageIds.every(id => selectedBatchIds.includes(id));
    if (allSelectedOnPage) {
      setSelectedBatchIds(prev => prev.filter(id => !pageIds.includes(id)));
    } else {
      setSelectedBatchIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleClearSelection = () => {
    setSelectedBatchIds([]);
  };

  const handleExportSelectedCSV = () => {
    const selectedBatches = batches.filter(b => selectedBatchIds.includes(b.id));
    if (selectedBatches.length === 0) return;

    const headers = ['Batch No', 'Date', 'Shift', 'Base Name', 'Template', 'Status', 'Total Cost'];
    const rows = selectedBatches.map(b => [
      `"${b.referenceNo || b.batchNo || ''}"`,
      `"${new Date(b.startDate || b.createdAt).toLocaleDateString('en-GB')}"`,
      `"${b.shift || 'Morning'}"`,
      `"${b.baseName || ''}"`,
      `"${b.templateName || ''}"`,
      `"${b.status || ''}"`,
      b.totalCost || 0
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `standard_batches_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleBulkStart = async () => {
    const eligibleBatches = batches.filter(b => selectedBatchIds.includes(b.id) && (b.status === 'Draft' || b.status === 'Planned'));
    if (eligibleBatches.length === 0) {
      Swal.fire({ title: 'No Draft Batches', text: 'None of the selected batches are in Draft/Planned status.', icon: 'info' });
      return;
    }
    const confirm = await Swal.fire({
      title: `Start ${eligibleBatches.length} Batches?`,
      text: `Are you sure you want to transition these batches to 'In Progress'?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Yes, Start',
      confirmButtonColor: '#4f46e5'
    });
    if (confirm.isConfirmed) {
      for (const b of eligibleBatches) {
        try {
          await api.patch(`/production/batches-redesign/${b.id}/status`, { status: 'In Progress' });
        } catch (_) {}
      }
      fetchBatches();
      setSelectedBatchIds([]);
      Swal.fire({ title: 'Batches Started!', text: `${eligibleBatches.length} batches started on floor.`, icon: 'success' });
    }
  };

  // Open Floor Execution Cockpit Modal (Interactive 5-Step Floor Run or Read-Only View)
  const handleOpenCockpit = (batch, mode = 'STEPS', isReadOnly = false, dayNo = null) => {
    setSelectedCockpitBatchId(batch.id);
    setSelectedCockpitDayNo(dayNo);
    setCockpitViewMode(mode);
    setIsCockpitReadOnly(isReadOnly);
    setCockpitModalOpen(true);
  };

  // Open Clean Sheet / Executive Cost & Yield Ledger
  const handleOpenCleanSheet = (batch, dayNo = null) => {
    setSelectedCockpitBatchId(batch.id);
    setSelectedCockpitDayNo(dayNo);
    setCockpitViewMode('REPORT');
    setIsCockpitReadOnly(true);
    setCockpitModalOpen(true);
  };

  // Handle Starting a batch
  const handleStartBatch = async (batch) => {
    try {
      await api.patch(`/production/batches-redesign/${batch.id}/status`, { status: 'In Progress' });
      fetchBatches();
      const promptRes = await Swal.fire({
        title: 'Batch Started on Factory Floor!',
        text: `Batch #${batch.referenceNo || batch.batchNo} is now In Progress. Open Floor Execution Cockpit now?`,
        icon: 'success',
        showCancelButton: true,
        confirmButtonText: '🚀 Open Floor Cockpit',
        cancelButtonText: 'Stay on List',
        confirmButtonColor: '#4f46e5'
      });
      if (promptRes.isConfirmed) {
        handleOpenCockpit(batch);
      }
    } catch (err) {
      console.error('Failed to start batch:', err);
      Swal.fire({ title: 'Error', text: 'Failed to start batch.', icon: 'error' });
    }
  };

  // Handle Delete Batch with automated stock restoration (Admin only)
  const handleDeleteBatch = async (batch) => {
    if (!canDeleteBatch) {
      Swal.fire({
        title: 'Access Restricted',
        text: 'Only administrators have permission to delete production batches.',
        icon: 'warning',
        confirmButtonColor: '#4f46e5'
      });
      return;
    }

    const batchIdentifier = batch.referenceNo || batch.batchNo || batch.id;
    const confirm = await Swal.fire({
      title: 'Delete Production Batch?',
      html: `
        <div style="text-align: left; font-size: 13px; line-height: 1.6;">
          <p>Are you sure you want to delete batch <strong>#${batchIdentifier}</strong>?</p>
          <div style="margin-top: 10px; padding: 10px; background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; color: #166534;">
            <p><strong>✓ Automatic Inventory Restoration:</strong></p>
            <p style="font-size: 11px; margin-top: 4px;">All raw material stock and lot balances allocated or consumed by this batch will be automatically returned to available warehouse inventory.</p>
          </div>
        </div>
      `,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Yes, Delete & Restore Stock',
      confirmButtonColor: '#ef4444',
      cancelButtonText: 'Cancel'
    });

    if (confirm.isConfirmed) {
      try {
        const res = await api.delete(`/production/standard/${batch.id}`);
        Swal.fire({
          title: 'Batch Deleted!',
          text: res.data?.message || `Batch #${batchIdentifier} was deleted and all raw materials were restored to inventory.`,
          icon: 'success',
          confirmButtonColor: '#4f46e5'
        });
        fetchBatches();
      } catch (err) {
        console.error('Failed to delete batch:', err);
        Swal.fire({
          title: 'Delete Failed',
          text: err.response?.data?.error || err.message || 'Failed to delete production batch',
          icon: 'error'
        });
      }
    }
  };

  // Open Completion Modal
  const handleOpenCompleteModal = (batch) => {
    setBatchToComplete(batch);
    setCompletionModalOpen(true);
  };

  // Open GS1 Label Modal
  const handleOpenLabelModal = (batch) => {
    setSelectedLabelBatch(batch);
    setLabelModalOpen(true);
  };

  // Submit actual yield and complete batch
  const handleSubmitCompletion = async (batchId, payload) => {
    try {
      setCompleting(true);
      await api.patch(`/production/batches-redesign/${batchId}/status`, {
        status: payload.labTestRequired ? 'Lab Test In Progress' : 'Completed',
        actualOutput: payload.actualOutput,
        labTestRequired: payload.labTestRequired,
        rmUsages: payload.rmUsages,
        note: payload.note,
        rejectedQty: payload.rejectedQty,
        scrapQty: payload.scrapQty,
        scrapReason: payload.scrapReason,
        ebStartReading: payload.ebStartReading,
        ebEndReading: payload.ebEndReading,
        ebUnitsKwh: payload.ebUnitsKwh,
        ebRatePerUnit: payload.ebRatePerUnit
      });

      setCompletionModalOpen(false);
      setBatchToComplete(null);

      if (payload.labTestRequired) {
        Swal.fire({
          title: 'Dispatched to QC Queue!',
          html: `
            <div style="text-align: left; font-size: 13px; line-height: 1.5;">
              <p><strong>🔬 Lab Test Required:</strong> Batch sent to QC Queue with status <strong>'Lab Test In Progress'</strong>.</p>
              <p><strong>📦 Finished Goods Stock:</strong> Held in Quarantine (0 sellable stock credited until Lab approval).</p>
              <p><strong>🌿 Raw Materials:</strong> Consumed ingredients deducted from inventory.</p>
            </div>
          `,
          icon: 'info'
        });
      } else {
        Swal.fire({
          title: 'Production Completed (Lab Exempt)!',
          html: `
            <div style="text-align: left; font-size: 13px; line-height: 1.5;">
              <p><strong>✓ Actual Yield:</strong> ${payload.actualOutput} units directly added to Available Finished Goods stock.</p>
              <p><strong>✓ RM Stock Deducted:</strong> Ingredients deducted from raw material inventory lots.</p>
              <p><strong>✓ Ready for Dispatch:</strong> Stock is immediately sellable.</p>
            </div>
          `,
          icon: 'success'
        });
      }
      fetchBatches();
    } catch (err) {
      console.error('Batch completion error:', err);
      Swal.fire({
        title: 'Error',
        text: err.response?.data?.error || 'Failed to complete production batch.',
        icon: 'error'
      });
    } finally {
      setCompleting(false);
    }
  };

  // ── FILTER & SORT MATCHING COMPACT PATTERN ──
  const sortedAndFiltered = useMemo(() => {
    let result = batches.filter(b => {
      // 1. Text Search across referenceNo, batchNo, baseName, templateName, shift, machineLine, status
      if (searchTerm.trim()) {
        const matchesTerm = fuzzyMatch([
          b.referenceNo,
          b.batchNo,
          b.product?.name,
          b.baseName,
          b.templateName,
          b.shift,
          b.machineLine,
          b.status,
        ], searchTerm);
        if (!matchesTerm) return false;
      }

      // 2. Status Filter
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'PLANNED' || statusFilter === 'Planned') {
          if (b.status !== 'Planned' && b.status !== 'Draft' && b.status !== 'PLANNED') return false;
        } else if (statusFilter === 'IN_PROGRESS' || statusFilter === 'In Progress') {
          if (b.status !== 'In Progress') return false;
        } else if (statusFilter === 'COMPLETED' || statusFilter === 'Completed') {
          if (b.status !== 'Completed' && b.status !== 'qc_passed') return false;
        } else if (statusFilter === 'QC_QUEUE' || statusFilter === 'Lab Test In Progress') {
          if (b.status !== 'Lab Test In Progress') return false;
        } else if (statusFilter === 'PAUSED' || statusFilter === 'Paused') {
          if (b.status !== 'Paused') return false;
        } else if (statusFilter === 'CANCELLED' || statusFilter === 'Cancelled') {
          if (b.status !== 'Cancelled' && b.status !== 'qc_failed') return false;
        } else if (b.status !== statusFilter) {
          return false;
        }
      }

      // 3. Base Master Filter
      if (baseFilter !== 'ALL') {
        if ((b.baseName || 'Unassigned') !== baseFilter) return false;
      }

      // 4. Shift Filter
      if (shiftFilter !== 'ALL') {
        if ((b.shift || '').toLowerCase() !== shiftFilter.toLowerCase()) return false;
      }

      // 5. Date Preset Filter
      if (datePreset !== 'ALL' && b.startDate) {
        const bDate = new Date(b.startDate);
        const now = new Date();
        if (datePreset === 'TODAY') {
          if (bDate.toDateString() !== now.toDateString()) return false;
        } else if (datePreset === 'THIS_WEEK') {
          const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          if (bDate < sevenDaysAgo) return false;
        } else if (datePreset === 'THIS_MONTH') {
          if (bDate.getMonth() !== now.getMonth() || bDate.getFullYear() !== now.getFullYear()) return false;
        }
      }

      return true;
    });

    // Sort evaluation
    result.sort((a, b) => {
      // 1. Batch No Sort
      if (sortBy === 'batch_asc') {
        return (a.referenceNo || a.batchNo || '').localeCompare(b.referenceNo || b.batchNo || '', undefined, { numeric: true, sensitivity: 'base' });
      }
      if (sortBy === 'batch_desc') {
        return (b.referenceNo || b.batchNo || '').localeCompare(a.referenceNo || a.batchNo || '', undefined, { numeric: true, sensitivity: 'base' });
      }

      // 2. Date Sort
      if (sortBy === 'date_asc') {
        const timeA = a.startDate ? new Date(a.startDate).getTime() : 0;
        const timeB = b.startDate ? new Date(b.startDate).getTime() : 0;
        return timeA - timeB;
      }
      if (sortBy === 'date_desc') {
        const timeA = a.startDate ? new Date(a.startDate).getTime() : 0;
        const timeB = b.startDate ? new Date(b.startDate).getTime() : 0;
        return timeB - timeA;
      }

      // 3. Base & Template Sort
      if (sortBy === 'base_asc') {
        return (a.baseName || '').localeCompare(b.baseName || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'base_desc') {
        return (b.baseName || '').localeCompare(a.baseName || '', undefined, { sensitivity: 'base' });
      }

      // 4. Status Sort
      if (sortBy === 'status_asc') {
        return (a.status || '').localeCompare(b.status || '');
      }
      if (sortBy === 'status_desc') {
        return (b.status || '').localeCompare(a.status || '');
      }

      // 5. Grand Total Cost Sort
      if (sortBy === 'cost_desc') {
        return Number(b.totalCost || 0) - Number(a.totalCost || 0);
      }
      if (sortBy === 'cost_asc') {
        return Number(a.totalCost || 0) - Number(b.totalCost || 0);
      }

      // 6. Cost/Unit Sort
      if (sortBy === 'cost_unit_desc') {
        const unitCostA = a.costPerUnit || (a.quantity > 0 ? a.totalCost / a.quantity : 0);
        const unitCostB = b.costPerUnit || (b.quantity > 0 ? b.totalCost / b.quantity : 0);
        return Number(unitCostB || 0) - Number(unitCostA || 0);
      }
      if (sortBy === 'cost_unit_asc') {
        const unitCostA = a.costPerUnit || (a.quantity > 0 ? a.totalCost / a.quantity : 0);
        const unitCostB = b.costPerUnit || (b.quantity > 0 ? b.totalCost / b.quantity : 0);
        return Number(unitCostA || 0) - Number(unitCostB || 0);
      }

      return 0;
    });

    return result;
  }, [batches, searchTerm, statusFilter, baseFilter, shiftFilter, sortBy]);

  // Pagination calculation
  const totalPages = Math.ceil(sortedAndFiltered.length / itemsPerPage) || 1;
  const paginatedBatches = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedAndFiltered.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedAndFiltered, currentPage, itemsPerPage]);

  const handleResetFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setBaseFilter('ALL');
    setShiftFilter('ALL');
    setDatePreset('ALL');
    setSortBy('date_desc');
    setCurrentPage(1);
  };

  // Toggle Column Sort Handlers
  const handleToggleSortBatch = () => {
    setSortBy(prev => prev === 'batch_asc' ? 'batch_desc' : 'batch_asc');
    setCurrentPage(1);
  };

  const handleToggleSortDate = () => {
    setSortBy(prev => prev === 'date_desc' ? 'date_asc' : 'date_desc');
    setCurrentPage(1);
  };

  const handleToggleSortBase = () => {
    setSortBy(prev => prev === 'base_asc' ? 'base_desc' : 'base_asc');
    setCurrentPage(1);
  };

  const handleToggleSortStatus = () => {
    setSortBy(prev => prev === 'status_asc' ? 'status_desc' : 'status_asc');
    setCurrentPage(1);
  };

  const handleToggleSortCost = () => {
    setSortBy(prev => prev === 'cost_desc' ? 'cost_asc' : 'cost_desc');
    setCurrentPage(1);
  };

  const handleToggleSortCostUnit = () => {
    setSortBy(prev => prev === 'cost_unit_desc' ? 'cost_unit_asc' : 'cost_unit_desc');
    setCurrentPage(1);
  };

  const formatCurrency = (val) => {
    return Number(val || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  };

  return (
    <div className="w-full px-2 sm:px-3 lg:px-4 py-2.5 space-y-2.5 max-w-[1700px] mx-auto text-slate-800 dark:text-slate-100 overflow-x-clip">
      
      {/* ── HEADER (Compact & Stylish) ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white dark:bg-slate-900 px-3.5 py-2.5 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-indigo-500 text-white flex items-center justify-center shadow-xs shadow-indigo-500/20 shrink-0">
            <Factory className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                Standard Production Management
              </h1>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800">
                Daily Shopfloor
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Routine manufacturing batches & capacity tracking • Click <span className="inline-flex items-center gap-0.5 font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-1 py-0.2 rounded border border-emerald-200/80 dark:border-emerald-800">📄 Clean Sheet</span> on any batch to view executive cost &amp; lot traceability
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto shrink-0">
          <button 
            type="button"
            onClick={() => navigate('/production/standard/add')}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white font-bold h-9 px-4 rounded-xl text-xs shadow-sm hover:shadow-md hover:shadow-indigo-500/20 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Add Standard Batch</span>
          </button>
        </div>
      </div>

      {/* ── METRIC CARDS (High-Density, 4 Columns) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5">
        <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-indigo-200 dark:hover:border-indigo-900/50 transition-all flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">Total Batches</p>
            <h3 className="text-lg sm:text-xl lg:text-2xl font-black text-slate-900 dark:text-white mt-0.5 font-mono">{batches.length}</h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
        </div>

        <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-amber-900/40 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-amber-300 dark:hover:border-amber-800 transition-all flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <span className="truncate">In Progress</span>
            </p>
            <h3 className="text-lg sm:text-xl lg:text-2xl font-black text-amber-600 dark:text-amber-400 mt-0.5 font-mono">
              {batches.filter(b => b.status === 'In Progress').length}
            </h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-emerald-900/40 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-emerald-300 dark:hover:border-emerald-800 transition-all flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider truncate">Completed</p>
            <h3 className="text-lg sm:text-xl lg:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 font-mono">
              {batches.filter(b => b.status === 'Completed' || b.status === 'qc_passed').length}
            </h3>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200/70 dark:border-indigo-900/40 shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-indigo-300 dark:hover:border-indigo-800 transition-all flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            {canViewCosting ? (
              <>
                <p className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider truncate">Planned Total Cost</p>
                <h3 className="text-sm sm:text-xl lg:text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-0.5 font-mono truncate">
                  ₹{formatCurrency(batches.reduce((s, b) => s + (b.totalCost || 0), 0))}
                </h3>
              </>
            ) : (
              <>
                <p className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider truncate">Total Units</p>
                <h3 className="text-sm sm:text-xl lg:text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-0.5 font-mono truncate">
                  {batches.reduce((s, b) => s + (Number(b.quantity) || 0), 0).toLocaleString()} Nos
                </h3>
              </>
            )}
          </div>
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* ── MAIN BATCH TABLE CARD ── */}
      <Card className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col text-xs">
        <CardContent className="p-0">

          {/* Quick Filter Status Pills Navigation Ribbon */}
          <div className="px-2.5 sm:px-3 py-1.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-950/30 flex flex-wrap lg:flex-nowrap items-center gap-1.5 lg:overflow-x-auto text-xs no-scrollbar">
            {[
              { id: 'ALL', label: 'All Batches', count: statusCounts.ALL },
              { id: 'Planned', label: 'Draft / Planned', count: statusCounts.PLANNED },
              { id: 'In Progress', label: 'In Progress', count: statusCounts.IN_PROGRESS, pulse: true },
              { id: 'Completed', label: 'Completed', count: statusCounts.COMPLETED },
              { id: 'Lab Test In Progress', label: 'In QC Queue', count: statusCounts.QC_QUEUE },
              { id: 'Paused', label: 'Paused', count: statusCounts.PAUSED }
            ].map(tab => {
              const isActive = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => { setStatusFilter(tab.id); setCurrentPage(1); }}
                  className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1.5 transition-all text-xs cursor-pointer shrink-0 border ${
                    isActive 
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.pulse && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-amber-300' : 'bg-amber-500'} animate-pulse`} />
                  )}
                  <span>{tab.label}</span>
                  <span className={`px-1.5 py-0.2 rounded font-mono text-[9.5px] ${
                    isActive 
                      ? 'bg-white/20 text-white' 
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Integrated Compact Toolbar: Search + Status + Base + Shift + Date + Reset */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2">
            
            {/* Search Input with quick clear */}
            <div className="flex items-center gap-2 flex-1 max-w-none lg:max-w-md">
              <div className="relative w-full">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search batch #, base, shift, status..."
                  value={searchTerm}
                  onChange={(e) => { 
                    setSearchTerm(e.target.value); 
                    setCurrentPage(1); 
                  }}
                  className="w-full pl-9 pr-8 py-2 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs bg-slate-50/60 focus:bg-white dark:bg-slate-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 h-9 shadow-3xs transition-all placeholder:text-slate-400"
                />
                {searchTerm && (
                  <button
                    onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full transition-colors cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {searchTerm && (
                <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-bold whitespace-nowrap hidden sm:inline-flex items-center gap-1">
                  <span>{sortedAndFiltered.length} found</span>
                </div>
              )}
            </div>

            {/* Filter Dropdowns & Reset Controls */}
            <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-2 w-full lg:w-auto justify-start lg:justify-end">
              
              {/* Status Filter */}
              <div className="relative min-w-0 sm:flex-none sm:min-w-[125px] flex items-center">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto h-9 pl-3 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                  aria-label="Filter by Status"
                >
                  <option value="ALL">All Status</option>
                  <option value="Planned">Planned / Draft</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Completed">Completed / Passed</option>
                  <option value="Lab Test In Progress">In QC Queue</option>
                  <option value="Paused">Paused</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </div>

              {/* Base Master Filter */}
              <div className="relative min-w-0 sm:flex-none sm:min-w-[140px] flex items-center">
                <select
                  value={baseFilter}
                  onChange={(e) => {
                    setBaseFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto h-9 pl-3 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                  aria-label="Filter by Base"
                >
                  <option value="ALL">All Formulations</option>
                  {baseOptions.map(base => (
                    <option key={base} value={base}>{base}</option>
                  ))}
                </select>
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </div>

              {/* Shift Filter */}
              <div className="relative min-w-0 sm:flex-none sm:min-w-[115px] flex items-center">
                <select
                  value={shiftFilter}
                  onChange={(e) => {
                    setShiftFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto h-9 pl-3 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                  aria-label="Filter by Shift"
                >
                  <option value="ALL">All Shifts</option>
                  <option value="Morning">Morning</option>
                  <option value="Evening">Evening</option>
                  <option value="Night">Night</option>
                  <option value="General">General</option>
                </select>
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </div>

              {/* Date Preset Filter */}
              <div className="relative min-w-0 sm:flex-none sm:min-w-[115px] flex items-center">
                <select
                  value={datePreset}
                  onChange={(e) => {
                    setDatePreset(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full sm:w-auto h-9 pl-3 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-xl bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                  aria-label="Filter by Date Range"
                >
                  <option value="ALL">All Dates</option>
                  <option value="TODAY">Today</option>
                  <option value="THIS_WEEK">This Week</option>
                  <option value="THIS_MONTH">This Month</option>
                </select>
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </div>

              {/* Reset Filters Button */}
              <button
                type="button"
                onClick={handleResetFilters}
                title="Reset All Filters and Search"
                className="col-span-2 sm:col-span-1 w-full sm:w-auto h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-950 hover:bg-slate-50 text-slate-600 hover:text-slate-900 dark:hover:text-slate-100 flex items-center justify-center gap-1.5 font-semibold text-xs shadow-3xs cursor-pointer transition-all hover:border-slate-300"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* ── MOBILE & TABLET BATCH CARDS (< lg) ── */}
          <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800 md:divide-y-0 md:p-3 md:grid md:grid-cols-2 md:gap-3 text-xs">
            {loading ? (
              <div className="col-span-full py-10 text-center text-slate-400">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-1.5 text-indigo-500" />
                <span className="text-xs">Loading standard production batches...</span>
              </div>
            ) : paginatedBatches.length === 0 ? (
              <div className="col-span-full py-10 px-4 text-center text-slate-400">
                <div className="flex flex-col items-center justify-center gap-1">
                  <Package className="w-6 h-6 text-slate-300 dark:text-slate-600" />
                  <span className="font-semibold text-slate-600 dark:text-slate-400 text-xs">No standard production batches found matching criteria.</span>
                  {searchTerm && (
                    <button
                      onClick={handleResetFilters}
                      className="text-xs text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer mt-0.5"
                    >
                      Clear search and filters
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="col-span-full px-3.5 py-2 md:rounded-xl md:border md:border-slate-200/80 md:dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paginatedBatches.length > 0 && paginatedBatches.every(b => selectedBatchIds.includes(b.id))}
                      onChange={() => handleSelectAll(paginatedBatches)}
                      className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>Select all on page ({paginatedBatches.length})</span>
                  </label>
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                    aria-label="Sort standard production batches"
                  >
                    <option value="date_desc">Sort: Newest Date</option>
                    <option value="date_asc">Sort: Oldest Date</option>
                    <option value="batch_asc">Sort: Batch # (A-Z)</option>
                    <option value="batch_desc">Sort: Batch # (Z-A)</option>
                    <option value="base_asc">Sort: Base (A-Z)</option>
                    <option value="status_asc">Sort: Status</option>
                    {canViewCosting && <option value="cost_desc">Sort: Highest Cost</option>}
                    {canViewCosting && <option value="cost_asc">Sort: Lowest Cost</option>}
                  </select>
                </div>
                {paginatedBatches.map((b) => {
                  const batchAnalysis = analyzeProductionBatchNumber(b.referenceNo || b.batchNo, b.startDate || b.createdAt);
                  const displayRefNo = batchAnalysis?.formattedBatchNo || b.referenceNo || b.batchNo;
                  const unitCost = b.costPerUnit || (b.quantity > 0 ? b.totalCost / b.quantity : 0);
                  const isSelected = selectedBatchIds.includes(b.id);

                  return (
                    <div
                      key={b.id}
                      className={`p-3.5 space-y-2.5 transition-colors md:rounded-xl md:border md:border-slate-200/80 md:dark:border-slate-800 ${
                        isSelected ? 'bg-indigo-50/50 dark:bg-indigo-950/30 md:border-indigo-300' : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      {/* Top row: Checkbox, Batch No & Status */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectBatch(b.id)}
                            className="w-4 h-4 mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                          />
                          <div className="min-w-0">
                            <div
                              onClick={() => handleOpenCockpit(b, 'STEPS', true)}
                              className="font-mono font-black text-indigo-600 dark:text-indigo-400 text-xs hover:underline cursor-pointer break-all"
                            >
                              {displayRefNo}
                            </div>
                            <div className="flex items-center gap-1 flex-wrap mt-0.5">
                              {b.shortBatchCode && (
                                <span className="inline-block text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                                  {b.shortBatchCode}
                                </span>
                              )}
                              {batchAnalysis?.isValid && (
                                <span className="inline-block text-[9.5px] font-mono font-medium text-slate-400 dark:text-slate-500">
                                  PROD • #{batchAnalysis.sequenceFormatted}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-0.5 shrink-0">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black ${
                            b.status === 'Completed' || b.status === 'qc_passed'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800'
                              : b.status === 'Lab Test In Progress'
                              ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800 animate-pulse'
                              : b.status === 'In Progress'
                              ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800'
                              : b.status === 'Paused'
                              ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200'
                              : b.status === 'qc_failed'
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                              : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800'
                          }`}>
                            {b.status === 'Lab Test In Progress'
                              ? '🔬 In QC Queue'
                              : b.status === 'qc_passed'
                              ? 'Completed'
                              : b.status === 'qc_failed'
                              ? 'QC Failed'
                              : b.status}
                          </span>
                          {(Number(b.completedDaysCount || 0) > 0 || Number(b.remainingMixBalanceMl || 0) > 1) && (
                            <span className="text-[9px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                              {Number(b.completedDaysCount || 0) > 0 ? `${b.completedDaysCount} Day${b.completedDaysCount > 1 ? 's' : ''} Done` : `Day ${b.activeDayNo || 1}`}
                              {Number(b.remainingMixBalanceMl || 0) > 1 && !b.isFinalized ? ` • ${Number(b.remainingMixBalanceMl || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ml left` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Middle Row: Base/Template & Date/Shift */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/70">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <FlaskConical className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="font-bold text-slate-800 dark:text-slate-200 text-xs break-words">
                              {b.baseName || 'Standard Base'}
                            </span>
                          </div>
                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 block font-mono pl-4.5">
                            {b.templateName || 'Master Formula'}
                          </span>
                        </div>
                        <div className="sm:text-right">
                          <span className="font-bold text-slate-900 dark:text-white block text-xs">
                            {new Date(b.startDate).toLocaleDateString('en-GB')}
                          </span>
                          <span className="text-[10px] text-slate-400 block font-mono">
                            {b.shift || 'Morning'} • {b.machineLine || 'Line 1'}
                          </span>
                        </div>
                      </div>

                      {/* Costing Row */}
                      {canViewCosting && (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 font-mono">
                          <div>
                            <span className="text-[9px] uppercase text-slate-400 block font-sans font-bold">Grand Total</span>
                            <span className="font-black text-slate-900 dark:text-white text-xs">₹{formatCurrency(b.totalCost)}</span>
                          </div>
                          <div className="text-right">
                            <span className="text-[9px] uppercase text-slate-400 block font-sans font-bold">Cost / Unit</span>
                            <span className="font-bold text-emerald-600 dark:text-emerald-400 text-xs">₹{formatCurrency(unitCost)}</span>
                          </div>
                        </div>
                      )}

                      {/* Operations Bar */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleOpenCockpit(b, 'STEPS', true)}
                          className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 text-xs font-bold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span>View</span>
                        </button>

                        {(b.status === 'Planned' || b.status === 'Draft') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenCockpit(b, 'STEPS', false)}
                              className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-xs font-bold cursor-pointer"
                            >
                              <Sliders className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              <span>Floor Run</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => navigate(`/production/standard/edit/${b.id}`)}
                              className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full border border-amber-300/90 dark:border-amber-800 bg-amber-50/80 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartBatch(b)}
                              className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                              <span>Start</span>
                            </button>
                          </>
                        )}

                        {(b.status === 'In Progress' || b.status === 'Paused') && (
                          <button
                            type="button"
                            onClick={() => handleOpenCockpit(b, 'STEPS', false)}
                            className={`inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full text-white text-xs font-bold cursor-pointer ${
                              b.status === 'Paused' ? 'bg-purple-600 hover:bg-purple-700' : 'bg-indigo-600 hover:bg-indigo-700'
                            }`}
                          >
                            <Sliders className="w-3.5 h-3.5 shrink-0" />
                            <span>{b.status === 'Paused' ? `Continue (Day ${(b.completedDaysCount || 0) + 1})` : 'Floor Run'}</span>
                          </button>
                        )}

                        {(b.status === 'Completed' || b.status === 'qc_passed' || Number(b.completedDaysCount || 0) > 0) && (
                          <>
                            {(b.status === 'Completed' || b.status === 'qc_passed') && (
                              <button
                                type="button"
                                onClick={() => handleOpenCockpit(b, 'STEPS', false)}
                                className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full border border-amber-300 dark:border-amber-800 bg-amber-50/80 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer"
                                title="Open Cockpit and Reopen to edit Day dates or yields"
                              >
                                <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenCleanSheet(b)}
                              className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span>Clean Sheet</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenLabelModal(b)}
                              className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 hover:bg-indigo-50/80 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span>GST Label</span>
                            </button>
                          </>
                        )}

                        {canDeleteBatch && (
                          <button
                            type="button"
                            onClick={() => handleDeleteBatch(b)}
                            className="inline-flex items-center justify-center h-7.5 w-7.5 rounded-full border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 text-xs cursor-pointer ml-auto"
                            title="Delete production batch"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>

          {/* ── BATCH LIST TABLE WITH INTERACTIVE COLUMN SORTING (Desktop View) ── */}
          <div className="hidden lg:block w-full overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50/80 dark:bg-slate-950/80 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200/80 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                <tr>

                  {/* Multi-Select All Checkbox */}
                  <th className="py-2 px-2 w-8 text-center">
                    <input
                      type="checkbox"
                      checked={paginatedBatches.length > 0 && paginatedBatches.every(b => selectedBatchIds.includes(b.id))}
                      onChange={() => handleSelectAll(paginatedBatches)}
                      className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      title="Select/Deselect all batches on this page"
                    />
                  </th>
                  
                  {/* 1. Batch No */}
                  <th className="py-2 px-2 w-[155px] whitespace-nowrap">
                    <button
                      onClick={handleToggleSortBatch}
                      className="inline-flex items-center gap-1 uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none font-bold"
                      title="Sort by Batch Number"
                    >
                      <span>Batch No</span>
                      {sortBy === 'batch_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : sortBy === 'batch_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>

                  {/* 2. Date & Shift */}
                  <th className="py-2 px-2 w-[140px] whitespace-nowrap">
                    <button
                      onClick={handleToggleSortDate}
                      className="inline-flex items-center gap-1 uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none font-bold"
                      title="Sort by Production Date"
                    >
                      <span>Date & Shift</span>
                      {sortBy === 'date_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : sortBy === 'date_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>

                  {/* 3. Base & Template */}
                  <th className="py-2 px-2 min-w-[150px] whitespace-nowrap">
                    <button
                      onClick={handleToggleSortBase}
                      className="inline-flex items-center gap-1 uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none font-bold"
                      title="Sort by Base Formulation"
                    >
                      <span>Base & Template</span>
                      {sortBy === 'base_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : sortBy === 'base_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>

                  {/* 4. Status */}
                  <th className="py-2 px-2 w-[130px] text-center whitespace-nowrap">
                    <button
                      onClick={handleToggleSortStatus}
                      className="inline-flex items-center gap-1 uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none font-bold mx-auto"
                      title="Sort by Status"
                    >
                      <span>Status</span>
                      {sortBy === 'status_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : sortBy === 'status_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                  </th>

                  {/* 5 & 6. Grand Total & Cost/Unit */}
                  {canViewCosting && (
                    <th className="py-2 px-2 w-[105px] text-right whitespace-nowrap">
                      <button
                        onClick={handleToggleSortCost}
                        className="inline-flex items-center gap-1 uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none font-bold ml-auto"
                        title="Sort by Grand Total Cost"
                      >
                        <span>Grand Total</span>
                        {sortBy === 'cost_desc' ? (
                          <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : sortBy === 'cost_asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </th>
                  )}
                  {canViewCosting && (
                    <th className="py-2 px-2 w-[95px] text-right whitespace-nowrap">
                      <button
                        onClick={handleToggleSortCostUnit}
                        className="inline-flex items-center gap-1 uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none font-bold ml-auto"
                        title="Sort by Unit Cost"
                      >
                        <span>Cost/Unit</span>
                        {sortBy === 'cost_unit_desc' ? (
                          <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : sortBy === 'cost_unit_asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </th>
                  )}

                  {/* 7. Operations */}
                  <th className="py-2 px-3 text-right whitespace-nowrap">Operations</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={canViewCosting ? 8 : 6} className="py-8 text-center text-slate-400">
                      <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-1.5 text-indigo-500" />
                      <span className="text-xs">Loading standard production batches...</span>
                    </td>
                  </tr>
                ) : paginatedBatches.length === 0 ? (
                  <tr>
                    <td colSpan={canViewCosting ? 8 : 6} className="py-8 text-center text-slate-400">
                      <div className="flex flex-col items-center justify-center gap-1">
                        <Package className="w-6 h-6 text-slate-300 dark:text-slate-600" />
                        <span className="font-semibold text-slate-600 dark:text-slate-400 text-xs">No standard production batches found matching criteria.</span>
                        {searchTerm && (
                          <button
                            onClick={handleResetFilters}
                            className="text-xs text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer mt-0.5"
                          >
                            Clear search and filters
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedBatches.map((b) => {
                    const batchAnalysis = analyzeProductionBatchNumber(b.referenceNo || b.batchNo, b.startDate || b.createdAt);
                    const displayRefNo = batchAnalysis?.formattedBatchNo || b.referenceNo || b.batchNo;
                    const unitCost = b.costPerUnit || (b.quantity > 0 ? b.totalCost / b.quantity : 0);
                    const isSelected = selectedBatchIds.includes(b.id);

                    return (
                      <tr 
                        key={b.id} 
                        className={`transition-colors border-b border-slate-100 dark:border-slate-800/60 ${
                          isSelected 
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-50/70' 
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >

                        {/* Row Selection Checkbox */}
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectBatch(b.id)}
                            className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                        </td>
                        
                        {/* 1. Batch No */}
                        <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                          <div 
                            onClick={() => handleOpenCockpit(b, 'STEPS', true)}
                            className="font-black text-indigo-600 dark:text-indigo-400 text-xs hover:underline cursor-pointer tracking-tight"
                            title="Click to view batch parameters"
                          >
                            {displayRefNo}
                          </div>
                          <div className="flex items-center gap-1 flex-wrap mt-0.5">
                            {b.shortBatchCode && (
                              <span className="inline-block text-[9px] font-mono font-bold px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                                {b.shortBatchCode}
                              </span>
                            )}
                            {batchAnalysis?.isValid && (
                              <span className="inline-block text-[9.5px] font-mono font-medium text-slate-400 dark:text-slate-500">
                                PROD • #{batchAnalysis.sequenceFormatted}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 2. Date & Shift */}
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <span className="font-bold text-slate-900 dark:text-white block text-xs">
                            {new Date(b.startDate).toLocaleDateString('en-GB')}
                          </span>
                          <span className="text-[10px] text-slate-400 block font-mono">
                            {b.shift || 'Morning'} • {b.machineLine || 'Line 1'}
                          </span>
                        </td>

                        {/* 3. Base & Template */}
                        <td className="py-1.5 px-2 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <FlaskConical className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="font-bold text-slate-800 dark:text-slate-200 block text-xs">
                              {b.baseName || 'Standard Base'}
                            </span>
                          </div>
                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400 block font-mono ml-4.5">
                            {b.templateName || 'Master Formula'}
                          </span>
                        </td>

                        {/* 4. Status */}
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">
                          <div className="flex flex-col items-center gap-0.5">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black ${
                              b.status === 'Completed' || b.status === 'qc_passed'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800'
                                : b.status === 'Lab Test In Progress'
                                ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800 animate-pulse'
                                : b.status === 'In Progress'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800'
                                : b.status === 'Paused'
                                ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200'
                                : b.status === 'qc_failed'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800'
                            }`}>
                              {b.status === 'Lab Test In Progress'
                                ? '🔬 In QC Queue'
                                : b.status === 'qc_passed'
                                ? 'Completed'
                                : b.status === 'qc_failed'
                                ? 'QC Failed'
                                : b.status}
                            </span>
                            {(Number(b.completedDaysCount || 0) > 0 || Number(b.remainingMixBalanceMl || 0) > 1) && (
                              <span className="text-[9px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                {Number(b.completedDaysCount || 0) > 0 ? `${b.completedDaysCount} Day${b.completedDaysCount > 1 ? 's' : ''} Done` : `Day ${b.activeDayNo || 1}`}
                                {Number(b.remainingMixBalanceMl || 0) > 1 && !b.isFinalized ? ` • ${Number(b.remainingMixBalanceMl || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ml left` : ''}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* 5 & 6. Grand Total & Cost/Unit */}
                        {canViewCosting && (
                          <td className="py-1.5 px-2 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap text-xs">
                            ₹{formatCurrency(b.totalCost)}
                          </td>
                        )}
                        {canViewCosting && (
                          <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap text-xs">
                            ₹{formatCurrency(unitCost)}
                          </td>
                        )}

                        {/* 7. Operations (Stylish Capsule Buttons with Perfect Padding) */}
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2 flex-nowrap shrink-0">
                            
                            {/* View Button */}
                            <button
                              type="button"
                              onClick={() => handleOpenCockpit(b, 'STEPS', true)}
                              className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 text-xs font-bold cursor-pointer shadow-3xs hover:shadow-2xs active:scale-[0.98] transition-all shrink-0"
                              title="View entered floor cockpit parameters in read-only mode"
                            >
                              <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span>View</span>
                            </button>

                            {/* Draft/Planned Batch Operations */}
                            {(b.status === 'Planned' || b.status === 'Draft') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenCockpit(b, 'STEPS', false)}
                                  className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full border border-indigo-200 dark:border-indigo-800 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-xs font-bold cursor-pointer shadow-3xs active:scale-[0.98] transition-all shrink-0"
                                  title="Open Floor Cockpit to allocate lots and preview merge math"
                                >
                                  <Sliders className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                  <span>Floor Run</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => navigate(`/production/standard/edit/${b.id}`)}
                                  className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full border border-amber-300/90 dark:border-amber-800 bg-amber-50/80 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer shadow-3xs active:scale-[0.98] transition-all shrink-0"
                                  title="Edit draft batch and details"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>Edit</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleStartBatch(b)}
                                  className="inline-flex items-center gap-1.5 h-7.5 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer shadow-xs hover:shadow-indigo-500/25 active:scale-[0.98] transition-all shrink-0"
                                  title="Start manufacturing batch on floor"
                                >
                                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                                  <span>Start</span>
                                </button>
                              </>
                            )}

                            {/* In Progress or Paused Batch Operations */}
                            {(b.status === 'In Progress' || b.status === 'Paused') && (
                              <button
                                type="button"
                                onClick={() => handleOpenCockpit(b, 'STEPS', false)}
                                className={`inline-flex items-center gap-1.5 h-7.5 px-4 rounded-full text-white text-xs font-bold cursor-pointer shadow-xs active:scale-[0.98] transition-all shrink-0 ${
                                  b.status === 'Paused' 
                                    ? 'bg-purple-600 hover:bg-purple-700 shadow-purple-600/25' 
                                    : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/25'
                                }`}
                                title={b.status === 'Paused' ? 'Resume Paused Production / Start Next Day or Edit Completed Day Costs' : 'Open Floor Execution Cockpit (Evaporation & Mould Math)'}
                              >
                                <Sliders className="w-3.5 h-3.5 shrink-0" />
                                <span>{b.status === 'Paused' ? `Continue (Day ${(b.completedDaysCount || 0) + 1})` : 'Floor Run'}</span>
                              </button>
                            )}

                            {/* Completed / Has Day Runs Operations */}
                            {(b.status === 'Completed' || b.status === 'qc_passed' || Number(b.completedDaysCount || 0) > 0) && (
                              <>
                                {(b.status === 'Completed' || b.status === 'qc_passed') && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenCockpit(b, 'STEPS', false)}
                                    className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full border border-amber-300/90 dark:border-amber-800 bg-amber-50/80 hover:bg-amber-100 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer shadow-3xs active:scale-[0.98] transition-all shrink-0"
                                    title="Open Cockpit with Reopen option to edit Day dates or yields"
                                  >
                                    <Pencil className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span>Edit</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleOpenCleanSheet(b)}
                                  className="inline-flex items-center gap-1.5 h-7.5 px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer shadow-xs hover:shadow-emerald-600/30 active:scale-[0.98] transition-all shrink-0"
                                  title="Open Executive Clean Sheet, Day-by-Day Yields, PO Raw Material Consumption & Cost Ledger"
                                >
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  <span>Clean Sheet</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenLabelModal(b)}
                                  className="inline-flex items-center gap-1.5 h-7.5 px-3.5 rounded-full border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 hover:bg-indigo-50/80 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer shadow-3xs active:scale-[0.98] transition-all shrink-0"
                                  title="Print GST Compliance, Product Batch & 8-Digit Serial Label"
                                >
                                  <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                  <span>GST Label</span>
                                </button>
                              </>
                            )}

                            {/* Admin Delete Action */}
                            {canDeleteBatch && (
                              <button
                                type="button"
                                onClick={() => handleDeleteBatch(b)}
                                className="inline-flex items-center justify-center h-7.5 w-7.5 rounded-full border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 text-xs cursor-pointer shadow-3xs active:scale-[0.98] transition-all shrink-0"
                                title="Delete production batch and automatically restore all raw material stock to inventory"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* ── PAGINATION CONTROLS (Compact & Integrated) ── */}
          <div className="px-3 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="text-center sm:text-left">
              {sortedAndFiltered.length > 0 ? (
                <span>
                  Showing <strong className="text-slate-700 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</strong> to <strong className="text-slate-700 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, sortedAndFiltered.length)}</strong> of <strong className="text-slate-700 dark:text-slate-200">{sortedAndFiltered.length}</strong> batches
                </span>
              ) : (
                <span>0 batches found</span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex justify-center scale-90 sm:scale-95 origin-center max-w-full overflow-x-auto">
                <Pagination 
                  currentPage={currentPage} 
                  totalPages={totalPages} 
                  onPageChange={setCurrentPage} 
                />
              </div>
            )}

            <div className="text-[10px] text-slate-400 flex items-center justify-between sm:justify-end w-full sm:w-auto gap-2">
              <span>Page {currentPage} of {totalPages}</span>
              <div className="flex items-center gap-1 border-l border-slate-200 dark:border-slate-800 pl-2">
                <span>Per page:</span>
                <select
                  value={itemsPerPage}
                  onChange={(e) => {
                    setItemsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-transparent text-slate-600 dark:text-slate-300 font-semibold text-[10px] cursor-pointer focus:outline-none"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </div>

        </CardContent>
      </Card>

      {/* ── BATCH COMPLETION & STOCK DEDUCTION MODAL ── */}
      <BatchCompletionModal
        isOpen={completionModalOpen}
        onClose={() => {
          setCompletionModalOpen(false);
          setBatchToComplete(null);
        }}
        batch={batchToComplete}
        onSubmit={handleSubmitCompletion}
        submitting={completing}
      />

      {/* ── PRODUCTION BATCH DETAIL MODAL (Lifecycle, Pauses, SOP Guide, RM Formulation) ── */}
      <ProductionBatchDetailModal
        isOpen={viewModalOpen}
        onClose={() => {
          setViewModalOpen(false);
          setSelectedViewBatchId(null);
        }}
        batchId={selectedViewBatchId}
        onStatusUpdated={fetchBatches}
        onOpenCompleteModal={handleOpenCompleteModal}
        canViewCosting={canViewCosting}
      />

      {/* ── FLOATING MULTI-SELECT ACTION BAR ── */}
      {selectedBatchIds.length > 0 && (
        <div className="fixed bottom-4 sm:bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] bg-slate-900/95 dark:bg-slate-950/95 text-white backdrop-blur-md px-3 sm:px-4 py-2 rounded-xl shadow-2xl border border-slate-700/80 flex flex-wrap items-center justify-center gap-2 sm:gap-3 animate-in fade-in slide-in-from-bottom-4 text-xs font-bold">
          <div className="flex items-center gap-2 pr-2.5 border-r border-slate-700">
            <span className="w-4.5 h-4.5 rounded-full bg-indigo-600 text-white text-[10px] flex items-center justify-center font-mono">
              {selectedBatchIds.length}
            </span>
            <span className="hidden sm:inline text-xs">Selected</span>
          </div>

          <button
            type="button"
            onClick={handleBulkStart}
            className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white h-7.5 px-3 rounded-lg font-bold text-xs shadow-xs transition-all cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Start Selected</span>
          </button>

          <button
            type="button"
            onClick={handleExportSelectedCSV}
            className="inline-flex items-center gap-1.5 border border-slate-700 hover:bg-slate-800 text-white h-7.5 px-3 rounded-lg font-bold text-xs shadow-xs transition-all cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={handleClearSelection}
            className="text-slate-400 hover:text-white transition-colors text-xs ml-1 cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      {/* ── GS1 BATCH LABEL & BARCODE MODAL ── */}
      {labelModalOpen && selectedLabelBatch && (
        <BatchLabelModal
          isOpen={labelModalOpen}
          onClose={() => {
            setLabelModalOpen(false);
            setSelectedLabelBatch(null);
          }}
          batchId={selectedLabelBatch.id}
          batch={selectedLabelBatch}
          batchStatus={selectedLabelBatch.status}
        />
      )}

      {/* ── PRODUCTION FLOOR EXECUTION COCKPIT MODAL (Evaporation, UOM Merge & Mould Math) ── */}
      {isCockpitOpen && activeCockpitBatchId && (
        <ProductionFloorCockpitModal
          isOpen={isCockpitOpen}
          onClose={() => {
            setCockpitModalOpen(false);
            setSelectedCockpitBatchId(null);
            setSelectedCockpitDayNo(null);
            setIsCockpitReadOnly(false);
            fetchBatches();
            try {
              if (typeof setSearchParams === 'function') {
                setSearchParams(prev => {
                  const next = new URLSearchParams(prev);
                  next.delete('cockpitBatchId');
                  next.delete('reportBatchId');
                  next.delete('mode');
                  next.delete('dayNo');
                  return next;
                });
              }
            } catch (spErr) {
              console.warn('Notice clearing search params on cockpit close:', spErr);
            }
          }}
          batchId={activeCockpitBatchId}
          initialDayNo={effectiveCockpitDayNo}
          initialViewMode={effectiveCockpitViewMode}
          readOnly={effectiveCockpitReadOnly}
          onBatchUpdated={fetchBatches}
          onOpenCompleteModal={handleOpenCompleteModal}
          onOpenCleanSheet={handleOpenCleanSheet}
        />
      )}

    </div>
  );
}
