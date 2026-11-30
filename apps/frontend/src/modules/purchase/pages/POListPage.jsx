import { useState, useEffect, useMemo, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import { format } from 'date-fns';
import Swal from 'sweetalert2';
import {
  Plus, Search, Eye, Edit, Trash2, ChevronRight, ChevronDown,
  CheckCircle2, Clock, Package, TrendingUp, FileText,
  RotateCcw, X, ArrowUpDown, ArrowUp, ArrowDown,
  Image as ImageIcon, Printer, Download, Paperclip, FileCheck,
  FileSpreadsheet, CheckSquare
} from 'lucide-react';
import { 
  UpdatePaymentSettlementModal, 
  PaymentSettlementDetailsModal 
} from '../components/PaymentSettlementManager';
import { SupplierInvoiceModal } from '../components/SupplierInvoiceManager';
import { ImagePreviewModal } from '../components/PaymentFieldsSection';
import { exportPurchaseOrderToExcel } from '../utils/poExportPrintUtils';
import { generatePurchaseOrderPDF } from '../utils/purchaseOrderPdfGenerator';
import POExportModal from '../components/POExportModal';
import POTimePeriodDropdown from '../components/POTimePeriodDropdown';
import { 
  generatePOTablePDF, 
  generatePOTableExcel, 
  getDefaultSelectedFields 
} from '../utils/poTableExportEngine';
import useCompanyStore from '@/app/store/companyStore';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Card, CardContent } from '@/components/ui/card';
import { Pagination } from '@/components/ui/Pagination';
import DashboardBackButton from '@/components/ui/DashboardBackButton';

const STATUS_ORDER = ['PENDING', 'ORDERED', 'RECEIVED'];
const STATUS_LABELS = {
  PENDING: 'Draft',
  ORDERED: 'Ordered',
  RECEIVED: 'Received',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled'
};

function StatusChip({ status }) {
  let badgeColor = 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';
  if (status === 'APPROVED' || status === 'RECEIVED') {
    badgeColor = 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800';
  } else if (status === 'ORDERED' || status === 'IN_PROGRESS') {
    badgeColor = 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800';
  } else if (status === 'PENDING') {
    badgeColor = 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800';
  } else if (status === 'REJECTED' || status === 'CANCELLED') {
    badgeColor = 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800';
  }

  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 text-[9.5px] font-extrabold rounded-md border uppercase tracking-wider ${badgeColor}`}>
      {STATUS_LABELS[status] || status}
    </span>
  );
}

function StatusAdvanceButton({ po }) {
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);

  const currentIdx = STATUS_ORDER.indexOf(po.status);
  if (currentIdx === -1 || currentIdx >= STATUS_ORDER.length - 1) return null;

  const nextStatus = STATUS_ORDER[currentIdx + 1];

  const handleAdvance = async (e) => {
    e.stopPropagation();
    setLoading(true);
    try {
      await api.patch(`/grn/po/${po.id}/status`, { status: nextStatus });
      queryClient.invalidateQueries({ queryKey: ['pos'] });
      queryClient.invalidateQueries({ queryKey: ['upcoming-deliveries'] });
      queryClient.invalidateQueries({ queryKey: ['pending-lab-tests'] });
      queryClient.invalidateQueries({ queryKey: ['rm-stocks'] });
    } catch (err) {
      console.error('Failed to advance PO status:', err);
    } finally {
      setLoading(false);
    }
  };

  const actionTitle = nextStatus === 'ORDERED' 
    ? 'Advance to Ordered (makes order visible in Upcoming Deliveries)'
    : 'Mark as Received (auto-routes to Lab Test or updates Inventory Stock)';

  const actionText = nextStatus === 'ORDERED' ? 'Order' : 'Receive';

  return (
    <button
      onClick={handleAdvance}
      disabled={loading}
      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-extrabold rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800 transition-all cursor-pointer disabled:opacity-50 shrink-0"
      title={actionTitle}
    >
      <span>{actionText}</span>
      <ChevronRight className="w-2.5 h-2.5" />
    </button>
  );
}

function StatCard({ icon: Icon, label, value, borderClass, bgClass, iconColorClass, isLoading, onClick }) {
  return (
    <div 
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      className={`bg-white dark:bg-slate-900 rounded-xl border p-2.5 sm:p-3 shadow-2xs flex items-center gap-2 sm:gap-3 transition-all duration-200 select-none min-w-0 ${
        onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98]' : ''
      } ${borderClass}`}
    >
      <div className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${bgClass}`}>
        <Icon className={`w-4 h-4 sm:w-4.5 sm:h-4.5 ${iconColorClass}`} />
      </div>
      <div className="space-y-0.5 min-w-0 flex-1">
        <p className="text-[9px] sm:text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider truncate">{label}</p>
        {isLoading ? (
          <Skeleton className="h-5 w-16 rounded" />
        ) : (
          <p className="text-sm sm:text-base lg:text-lg font-extrabold text-slate-900 dark:text-slate-100 font-mono tracking-tight truncate">{value}</p>
        )}
      </div>
    </div>
  );
}

// Payment modals are managed via UpdatePaymentSettlementModal & PaymentSettlementDetailsModal in PaymentSettlementManager


function PaymentStatusCell({ po, onOpenSummary }) {
  const total = Number(po.totalAmount || po.amount || 0);
  const paid = Number(po.paidAmount || 0);
  const currentStatus = po.paymentStatus || (paid >= total && total > 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'UNPAID');

  const config = {
    PAID: {
      label: 'PAID',
      dotColor: 'bg-emerald-500',
      badgeClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200/90 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 hover:border-emerald-300',
    },
    PARTIALLY_PAID: {
      label: 'PARTIAL',
      dotColor: 'bg-indigo-500',
      badgeClass: 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 border-indigo-200/90 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 hover:border-indigo-300',
    },
    UNPAID: {
      label: 'UNPAID',
      dotColor: 'bg-amber-500',
      badgeClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border-amber-200/90 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/60 hover:border-amber-300',
    },
  }[currentStatus] || {
    label: currentStatus,
    dotColor: 'bg-slate-400',
    badgeClass: 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100',
  };

  const hasProof = !!po.paymentImage;

  return (
    <div className="flex items-center justify-center whitespace-nowrap">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenSummary(po);
        }}
        className={`group/pay inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold tracking-wide cursor-pointer transition-all shadow-3xs ${config.badgeClass}`}
        title="Click to view payment settlement details & proof"
      >
        <span className={`w-1.5 h-1.5 rounded-full ${config.dotColor}`} />
        <span>{config.label}</span>
        {hasProof && (
          <ImageIcon className="w-2.5 h-2.5 opacity-80 group-hover/pay:opacity-100 text-emerald-600 dark:text-emerald-400" />
        )}
      </button>
    </div>
  );
}

export default function POListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore(s => s.user);

  // Search & Filter State (Supports ?status=PENDING or ?status=DRAFT from URL)
  const initialUrlStatus = (searchParams.get('status') || '').toUpperCase();
  const defaultStatus = (initialUrlStatus === 'DRAFT' || initialUrlStatus === 'PENDING')
    ? 'PENDING'
    : (initialUrlStatus && initialUrlStatus !== 'ALL' ? initialUrlStatus : 'ALL');

  // URL query params initialization for Date Filter
  const initialPeriod = searchParams.get('period') || 'all';
  const initialStartDate = searchParams.get('startDate') || '';
  const initialEndDate = searchParams.get('endDate') || '';
  const initialDateBasis = searchParams.get('dateBasis') || 'invoice_date';

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState(defaultStatus);
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('recent');

  // Time Period & Date Range Filter State
  const [period, setPeriod] = useState(initialPeriod);
  const [customStartDate, setCustomStartDate] = useState(initialStartDate);
  const [customEndDate, setCustomEndDate] = useState(initialEndDate);
  const [appliedCustomStart, setAppliedCustomStart] = useState(initialStartDate);
  const [appliedCustomEnd, setAppliedCustomEnd] = useState(initialEndDate);
  const [dateBasis, setDateBasis] = useState(initialDateBasis); // 'invoice_date' | 'po_date'

  const [paymentModalPO, setPaymentModalPO] = useState(null);
  const [summaryModalPO, setSummaryModalPO] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [invoiceModalPO, setInvoiceModalPO] = useState(null);

  // Row Selection State & Export Modal State (null = All POs selected by default)
  const [selectedPoIds, setSelectedPoIds] = useState(null);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportModalFormat, setExportModalFormat] = useState('PDF');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const canChangeStatus = ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'].includes(user?.role);
  const canAddPurchase = ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'].includes(user?.role);

  const { data: pos = [], isLoading, refetch } = useQuery({
    queryKey: ['pos'],
    queryFn: async () => {
      const response = await api.get('/rm/po');
      return response.data;
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => { await api.delete(`/rm/po/${id}`); },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['pos'] }); }
  });

  useEffect(() => {
    useCompanyStore.getState().fetchCompany();
  }, []);

  const handleExportPDF = async (po) => {
    try {
      let fullPo = po;
      if (!po.inventoryBatches || po.inventoryBatches.length === 0 || !po.supplier?.address || !po.items) {
        try {
          const res = await api.get(`/rm/po/${po.id}`);
          if (res.data) fullPo = res.data;
        } catch (fetchErr) {
          console.warn('Fallback to local PO data:', fetchErr);
        }
      }
      await useCompanyStore.getState().fetchCompany();
      await generatePOTablePDF({
        pos: [fullPo],
        fields: getDefaultSelectedFields(),
        downloadedTime: new Date(),
        company: useCompanyStore.getState().company,
        includeDossiers: true
      });
    } catch (err) {
      console.error('Error generating PDF:', err);
      generatePurchaseOrderPDF(po);
    }
  };

  const handleExportExcel = async (po) => {
    try {
      let fullPo = po;
      if (!po.inventoryBatches || po.inventoryBatches.length === 0 || !po.supplier?.address || !po.items) {
        try {
          const res = await api.get(`/rm/po/${po.id}`);
          if (res.data) fullPo = res.data;
        } catch (fetchErr) {
          console.warn('Fallback to local PO data:', fetchErr);
        }
      }
      await useCompanyStore.getState().fetchCompany();
      await generatePOTableExcel({
        pos: [fullPo],
        fields: getDefaultSelectedFields(),
        downloadedTime: new Date(),
        company: useCompanyStore.getState().company
      });
    } catch (err) {
      console.error('Error exporting Excel:', err);
      exportPurchaseOrderToExcel(po);
    }
  };

  const augmentedPos = useMemo(() => {
    return (pos || []).map(po => {
      const total = Number(po.grandTotal && Number(po.grandTotal) > 0 ? po.grandTotal : po.amount || 0);
      const paid = Number(po.paidAmount !== undefined && po.paidAmount !== null ? po.paidAmount : (po.paymentStatus === 'PAID' ? total : 0));
      const due = Math.max(0, total - paid);
      const pStatus = po.paymentStatus || (paid >= total && total > 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'UNPAID');

      // Check if Lab Exempt or already approved by lab test
      const isExempt = 
        po.grnReceives?.some(g => g.isExempt === true) ||
        (Array.isArray(po.items) && po.items.length > 0 && po.items.every(i => i.labTestRequired === false));
      const labApproved = po.grnReceives?.some(g => g.status === 'LAB_APPROVED' || g.labTest?.overallDecision === 'APPROVED');

      // Rule: If lab exempt or already lab approved, PO status automatically displays APPROVED.
      // Only if lab test is required and not yet approved does it display RECEIVED.
      let effectiveStatus = po.status;
      if (effectiveStatus === 'RECEIVED' && (isExempt || labApproved)) {
        effectiveStatus = 'APPROVED';
      }

      return {
        ...po,
        status: effectiveStatus,
        totalAmount: total,
        paidAmount: paid,
        dueAmount: due,
        paymentStatus: pStatus
      };
    });
  }, [pos]);

  // Handle Custom Date Range Apply
  const handleApplyCustomRange = (e) => {
    e?.preventDefault();
    if (!customStartDate && !customEndDate) {
      Swal.fire({
        icon: 'warning',
        title: 'Select Dates',
        text: 'Please select a start date and/or end date for the custom period.',
        timer: 3000,
        toast: true,
        position: 'top-end'
      });
      return;
    }
    setPeriod('custom');
    setAppliedCustomStart(customStartDate);
    setAppliedCustomEnd(customEndDate);
    setCurrentPage(1);
  };

  // Handle Custom Date Range Clear
  const handleClearCustomRange = () => {
    setCustomStartDate('');
    setCustomEndDate('');
    setAppliedCustomStart('');
    setAppliedCustomEnd('');
    setCurrentPage(1);
  };

  // Calculate Date Boundaries for current period
  const dateRange = useMemo(() => {
    const now = new Date();
    let start = null;
    let end = null;

    if (period === 'today') {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (period === 'this_year') {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    } else if (period === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
      end = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
    } else if (period === 'this_week') {
      const dayOfWeek = (now.getDay() + 6) % 7; // Monday as start of week
      const monday = new Date(now);
      monday.setDate(monday.getDate() - dayOfWeek);
      monday.setHours(0, 0, 0, 0);
      start = monday;
      end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (period === 'last_week') {
      const dayOfWeek = (now.getDay() + 6) % 7;
      const lastMonday = new Date(now);
      lastMonday.setDate(lastMonday.getDate() - dayOfWeek - 7);
      lastMonday.setHours(0, 0, 0, 0);
      const lastSunday = new Date(lastMonday);
      lastSunday.setDate(lastSunday.getDate() + 6);
      lastSunday.setHours(23, 59, 59, 999);
      start = lastMonday;
      end = lastSunday;
    } else if (period === 'this_month') {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (period === 'last_month') {
      start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (period === 'custom' || appliedCustomStart || appliedCustomEnd) {
      if (appliedCustomStart) {
        const p = String(appliedCustomStart).split('-');
        start = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 0, 0, 0, 0);
      }
      if (appliedCustomEnd) {
        const p = String(appliedCustomEnd).split('-');
        end = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 23, 59, 59, 999);
      }
    }

    return { start, end };
  }, [period, appliedCustomStart, appliedCustomEnd]);

  // Check if a date string/timestamp falls within active date range
  const isDateInPeriod = useCallback((rawDate) => {
    if (period === 'all') return true;
    if (!dateRange.start && !dateRange.end) return true;
    if (!rawDate) return false;

    let targetTime;
    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
      const parts = rawDate.trim().split('-');
      targetTime = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0).getTime();
    } else {
      const parsed = new Date(rawDate);
      if (isNaN(parsed.getTime())) return false;
      targetTime = parsed.getTime();
    }

    if (dateRange.start && targetTime < dateRange.start.getTime()) return false;
    if (dateRange.end && targetTime > dateRange.end.getTime()) return false;
    return true;
  }, [period, dateRange]);

  // Comprehensive human-readable period description and timestamp range
  const periodDisplayText = useMemo(() => {
    const formatDate = (d) => {
      if (!d) return '';
      return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    };

    const targetDateLabel = dateBasis === 'invoice_date' ? 'Supplier Invoice Date' : 'PO Creation Date';

    if (period === 'all') {
      return {
        label: 'All Time',
        shortBadge: 'All Time',
        rangeText: `Lifetime POs up to ${formatDate(new Date())}`,
        dateBasisLabel: targetDateLabel,
        isHistorical: false
      };
    }
    if (period === 'today') {
      return {
        label: 'Today',
        shortBadge: 'Today',
        rangeText: `${formatDate(new Date())} (00:00 - 23:59)`,
        dateBasisLabel: targetDateLabel,
        isHistorical: false
      };
    }
    if (period === 'this_year') {
      return {
        label: 'This Year',
        shortBadge: 'This Year',
        rangeText: `${formatDate(dateRange.start)} to ${formatDate(dateRange.end)} (${new Date().getFullYear()})`,
        dateBasisLabel: targetDateLabel,
        isHistorical: false
      };
    }
    if (period === 'this_week') {
      return {
        label: 'This Week',
        shortBadge: 'This Week',
        rangeText: `${formatDate(dateRange.start)} to ${formatDate(dateRange.end)} (Mon to Today)`,
        dateBasisLabel: targetDateLabel,
        isHistorical: false
      };
    }
    if (period === 'last_week') {
      return {
        label: 'Last Week',
        shortBadge: 'Last Week',
        rangeText: `${formatDate(dateRange.start)} to ${formatDate(dateRange.end)} (Last Week Mon–Sun)`,
        dateBasisLabel: targetDateLabel,
        isHistorical: true
      };
    }
    if (period === 'this_month') {
      return {
        label: 'This Month',
        shortBadge: 'This Month',
        rangeText: `${formatDate(dateRange.start)} to ${formatDate(dateRange.end)}`,
        dateBasisLabel: targetDateLabel,
        isHistorical: false
      };
    }
    if (period === 'last_month') {
      return {
        label: 'Last Month',
        shortBadge: 'Last Month',
        rangeText: `${formatDate(dateRange.start)} to ${formatDate(dateRange.end)} (Previous Month)`,
        dateBasisLabel: targetDateLabel,
        isHistorical: true
      };
    }
    if (period === 'custom') {
      return {
        label: 'Custom Range',
        shortBadge: 'Custom Range',
        rangeText: `${formatDate(dateRange.start) || 'Start'} to ${formatDate(dateRange.end) || 'End'}`,
        dateBasisLabel: targetDateLabel,
        isHistorical: Boolean(dateRange.end && dateRange.end.getTime() < new Date().getTime())
      };
    }
    return {
      label: 'All Time',
      shortBadge: 'All Time',
      rangeText: `All Purchase Orders`,
      dateBasisLabel: targetDateLabel,
      isHistorical: false
    };
  }, [period, dateRange, dateBasis]);

  // Filter Logic
  const filteredPOs = useMemo(() => {
    return augmentedPos.filter(po => {
      const term = searchTerm.toLowerCase().trim();
      const matchesSearch = !term || (
        (po.referenceNo || '').toLowerCase().includes(term) ||
        (po.rmId || '').toLowerCase().includes(term) ||
        (po.name || '').toLowerCase().includes(term) ||
        (po.supplierName || po.supplier?.name || '').toLowerCase().includes(term) ||
        (po.supplierInvoiceNo || '').toLowerCase().includes(term) ||
        (po.supplierInvoiceDate ? format(new Date(po.supplierInvoiceDate), 'dd-MM-yyyy') : '').includes(term) ||
        (po.ewayBillNo || '').toLowerCase().includes(term) ||
        (po.vehicleNumber || '').toLowerCase().includes(term) ||
        (po.paymentMode || '').toLowerCase().includes(term) ||
        (po.paymentRef || '').toLowerCase().includes(term) ||
        (po.paymentNotes || '').toLowerCase().includes(term) ||
        (po.items && Array.isArray(po.items) && po.items.some(it => (it.name || it.materialName || '').toLowerCase().includes(term)))
      );

      const matchesStatus = statusFilter === 'ALL' || 
        po.status === statusFilter ||
        ((statusFilter === 'PENDING' || statusFilter === 'DRAFT') && (po.status === 'PENDING' || po.status === 'DRAFT'));
      const matchesPayment = paymentFilter === 'ALL' || po.paymentStatus === paymentFilter;

      // Date Range Filter (Using Invoice Date by default or PO Creation Date)
      let matchesDate = true;
      if (period !== 'all') {
        const targetDate = dateBasis === 'po_date' ? po.createdAt : po.supplierInvoiceDate;
        matchesDate = isDateInPeriod(targetDate);
      }

      return matchesSearch && matchesStatus && matchesPayment && matchesDate;
    });
  }, [augmentedPos, searchTerm, statusFilter, paymentFilter, period, dateBasis, isDateInPeriod]);

  // Sort Logic (Just like /setup/raw-material)
  const sortedPOs = useMemo(() => {
    let list = [...filteredPOs];
    list.sort((a, b) => {
      if (sortBy === 'recent') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      if (sortBy === 'oldest') return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      if (sortBy === 'inv_desc') return new Date(b.supplierInvoiceDate || 0) - new Date(a.supplierInvoiceDate || 0);
      if (sortBy === 'inv_asc') return new Date(a.supplierInvoiceDate || 0) - new Date(b.supplierInvoiceDate || 0);
      if (sortBy === 'ref_asc') return (a.referenceNo || '').localeCompare(b.referenceNo || '', undefined, { numeric: true, sensitivity: 'base' });
      if (sortBy === 'ref_desc') return (b.referenceNo || '').localeCompare(a.referenceNo || '', undefined, { numeric: true, sensitivity: 'base' });
      if (sortBy === 'supplier_asc') {
        const sA = a.supplierName || a.supplier?.name || '';
        const sB = b.supplierName || b.supplier?.name || '';
        return sA.localeCompare(sB, undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'supplier_desc') {
        const sA = a.supplierName || a.supplier?.name || '';
        const sB = b.supplierName || b.supplier?.name || '';
        return sB.localeCompare(sA, undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'total_desc') return Number(b.totalAmount || 0) - Number(a.totalAmount || 0);
      if (sortBy === 'total_asc') return Number(a.totalAmount || 0) - Number(b.totalAmount || 0);
      if (sortBy === 'due_desc') return Number(b.dueAmount || 0) - Number(a.dueAmount || 0);
      if (sortBy === 'due_asc') return Number(a.dueAmount || 0) - Number(b.dueAmount || 0);
      return 0;
    });
    return list;
  }, [filteredPOs, sortBy]);

  // Paginated PO list
  const totalPages = Math.ceil(sortedPOs.length / itemsPerPage) || 1;
  const paginatedPOs = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedPOs.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedPOs, currentPage, itemsPerPage]);

  // Row Selection logic: null means "All POs selected by default"
  const isRowSelected = (id) => selectedPoIds === null || selectedPoIds.has(id);
  const selectedCount = selectedPoIds === null ? sortedPOs.length : selectedPoIds.size;

  const handleToggleSelectRow = (id) => {
    setSelectedPoIds(prev => {
      const currentSet = prev === null ? new Set(sortedPOs.map(p => p.id)) : new Set(prev);
      if (currentSet.has(id)) currentSet.delete(id);
      else currentSet.add(id);
      return currentSet;
    });
  };

  const handleToggleSelectAllVisible = () => {
    const visibleIds = paginatedPOs.map(p => p.id);
    const areAllVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => isRowSelected(id));
    setSelectedPoIds(prev => {
      const currentSet = prev === null ? new Set(sortedPOs.map(p => p.id)) : new Set(prev);
      if (areAllVisibleSelected) {
        visibleIds.forEach(id => currentSet.delete(id));
      } else {
        visibleIds.forEach(id => currentSet.add(id));
      }
      return currentSet;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedPoIds(null); // Resets to all selected
  };

  const handleClearSelection = () => {
    setSelectedPoIds(new Set());
  };

  const selectedPOsList = useMemo(() => {
    if (selectedPoIds === null) return sortedPOs;
    return sortedPOs.filter(p => selectedPoIds.has(p.id));
  }, [sortedPOs, selectedPoIds]);

  const handleOpenExportModal = (format = 'PDF') => {
    if (selectedCount === 0) {
      Swal.fire({
        icon: 'warning',
        title: 'No POs Selected',
        text: 'Please select at least 1 Purchase Order using the checkboxes.',
        timer: 2500,
        showConfirmButton: false,
        toast: true,
        position: 'top-end'
      });
      return;
    }
    setExportModalFormat(format);
    setIsExportModalOpen(true);
  };

  const totalAmount = augmentedPos.reduce((s, p) => s + Number(p.totalAmount || 0), 0);
  const totalPaid = augmentedPos.reduce((s, p) => s + Number(p.paidAmount || 0), 0);
  const pendingCount = augmentedPos.filter(p => p.status === 'PENDING' || p.status === 'DRAFT').length;

  const isFilterActive = searchTerm !== '' || statusFilter !== 'ALL' || paymentFilter !== 'ALL' || sortBy !== 'recent' || period !== 'all' || dateBasis !== 'invoice_date';

  const handleResetFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setPaymentFilter('ALL');
    setSortBy('recent');
    setPeriod('all');
    setDateBasis('invoice_date');
    setCustomStartDate('');
    setCustomEndDate('');
    setAppliedCustomStart('');
    setAppliedCustomEnd('');
    setCurrentPage(1);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete('status');
      next.delete('period');
      next.delete('startDate');
      next.delete('endDate');
      next.delete('dateBasis');
      return next;
    }, { replace: true });
  };

  // Sync statusFilter and date filter changes with URL query string
  useEffect(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (statusFilter && statusFilter !== 'ALL') {
        next.set('status', statusFilter);
      } else {
        next.delete('status');
      }

      if (period && period !== 'all') {
        next.set('period', period);
      } else {
        next.delete('period');
      }

      if (appliedCustomStart) {
        next.set('startDate', appliedCustomStart);
      } else {
        next.delete('startDate');
      }

      if (appliedCustomEnd) {
        next.set('endDate', appliedCustomEnd);
      } else {
        next.delete('endDate');
      }

      if (dateBasis && dateBasis !== 'invoice_date') {
        next.set('dateBasis', dateBasis);
      } else {
        next.delete('dateBasis');
      }

      if (next.toString() !== prev.toString()) {
        return next;
      }
      return prev;
    }, { replace: true });
  }, [statusFilter, period, appliedCustomStart, appliedCustomEnd, dateBasis, setSearchParams]);

  // Header quick sort toggles
  const handleToggleSortDate = () => {
    setSortBy(prev => (prev === 'recent' ? 'oldest' : 'recent'));
    setCurrentPage(1);
  };

  const handleToggleSortInvDate = () => {
    setSortBy(prev => (prev === 'inv_desc' ? 'inv_asc' : 'inv_desc'));
    setCurrentPage(1);
  };

  const handleToggleSortRef = () => {
    setSortBy(prev => (prev === 'ref_asc' ? 'ref_desc' : 'ref_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortSupplier = () => {
    setSortBy(prev => (prev === 'supplier_asc' ? 'supplier_desc' : 'supplier_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortTotal = () => {
    setSortBy(prev => (prev === 'total_desc' ? 'total_asc' : 'total_desc'));
    setCurrentPage(1);
  };

  const handleToggleSortDue = () => {
    setSortBy(prev => (prev === 'due_desc' ? 'due_asc' : 'due_desc'));
    setCurrentPage(1);
  };

  const formatSupplierInvoiceDate = (dateVal) => {
    if (!dateVal) return 'N/A';
    try {
      const d = new Date(dateVal);
      return isNaN(d.getTime()) ? 'N/A' : format(d, 'dd-MM-yyyy');
    } catch {
      return 'N/A';
    }
  };

  return (
    <div className="w-full max-w-full overflow-x-hidden px-2 sm:px-3 py-2 space-y-2 mx-auto transition-all duration-200">
      <DashboardBackButton />
      
      {/* Sleek Compact Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800 min-w-0">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-800 shadow-3xs shrink-0">
            <Package className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white truncate">
                Purchase Orders
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 shrink-0">
                {filteredPOs.length === augmentedPos.length
                  ? `${pos.length} ${pos.length === 1 ? 'PO' : 'POs'}`
                  : `${filteredPOs.length} of ${pos.length} POs`}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Manage and audit raw material procurement, vendor billing, and payment settlements.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap self-start sm:self-auto w-full sm:w-auto justify-start sm:justify-end">
          {/* Select All Button near Add Purchase */}
          {isSelectionMode ? (
            <Button
              onClick={() => {
                if (selectedCount === sortedPOs.length && sortedPOs.length > 0) {
                  handleClearSelection();
                } else {
                  handleSelectAllFiltered();
                }
              }}
              variant="outline"
              className="h-7 sm:h-8 px-2 sm:px-2.5 bg-white dark:bg-slate-900 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 active:scale-95"
              title={selectedCount === sortedPOs.length ? "Deselect all purchase orders" : `Select all ${sortedPOs.length} purchase orders`}
            >
              <CheckSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>
                {selectedCount === sortedPOs.length && sortedPOs.length > 0
                  ? `Deselect (${selectedCount})`
                  : `Select All (${sortedPOs.length})`}
              </span>
            </Button>
          ) : (
            <Button
              onClick={() => {
                setIsSelectionMode(true);
                handleSelectAllFiltered();
              }}
              variant="outline"
              className="h-7 sm:h-8 px-2 sm:px-2.5 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 active:scale-95"
              title="Show checkboxes and select all purchase orders"
            >
              <CheckSquare className="w-3.5 h-3.5 text-slate-500" />
              <span>Select All</span>
            </Button>
          )}

          {/* Export PDF Button - solid red matching Add Purchase style (Single instance on page) */}
          <Button
            onClick={() => {
              if (!isSelectionMode) {
                setIsSelectionMode(true);
                setExportModalFormat('PDF');
              } else {
                handleOpenExportModal('PDF');
              }
            }}
            className="h-7 sm:h-8 px-2.5 sm:px-3 bg-red-600 hover:bg-red-700 text-white rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 active:scale-95"
            title={!isSelectionMode ? "Show checkboxes to select POs for PDF export" : `Export ${selectedCount} selected POs to PDF`}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isSelectionMode ? `PDF (${selectedCount})` : 'Export PDF'}</span>
          </Button>

          {/* Export Excel Button - solid green matching Add Purchase style (Single instance on page) */}
          <Button
            onClick={() => {
              if (!isSelectionMode) {
                setIsSelectionMode(true);
                setExportModalFormat('EXCEL');
              } else {
                handleOpenExportModal('EXCEL');
              }
            }}
            className="h-7 sm:h-8 px-2.5 sm:px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 active:scale-95"
            title={!isSelectionMode ? "Show checkboxes to select POs for Excel export" : `Export ${selectedCount} selected POs to Excel`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{isSelectionMode ? `Excel (${selectedCount})` : 'Export Excel'}</span>
          </Button>

          {/* Hide Checkboxes when in selection mode */}
          {isSelectionMode && (
            <Button
              onClick={() => setIsSelectionMode(false)}
              variant="ghost"
              className="h-7 sm:h-8 px-2 sm:px-2.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0"
              title="Hide table checkboxes"
            >
              <X className="w-3.5 h-3.5" />
              <span>Hide</span>
            </Button>
          )}

          {canAddPurchase && (
            <Button
              onClick={() => navigate('/purchase-orders/create')}
              className="h-7 sm:h-8 px-2.5 sm:px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center gap-1 sm:gap-1.5 shrink-0 active:scale-95"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Purchase</span>
            </Button>
          )}
        </div>
      </div>

      {/* Stat Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 sm:gap-2">
        <StatCard 
          icon={Package} 
          label="Total POs" 
          value={augmentedPos.length} 
          borderClass="border-slate-200/70 dark:border-slate-800" 
          bgClass="bg-indigo-50/80 dark:bg-indigo-950/30" 
          iconColorClass="text-indigo-600 dark:text-indigo-400" 
          isLoading={isLoading}
          onClick={() => {
            setStatusFilter('ALL');
            setPaymentFilter('ALL');
            setCurrentPage(1);
          }}
        />
        <StatCard 
          icon={Clock} 
          label="Pending / Draft" 
          value={pendingCount} 
          borderClass="border-slate-200/70 dark:border-slate-800" 
          bgClass="bg-amber-50/80 dark:bg-amber-950/30" 
          iconColorClass="text-amber-600 dark:text-amber-400" 
          isLoading={isLoading}
          onClick={() => {
            setStatusFilter(prev => (prev === 'PENDING' || prev === 'DRAFT') ? 'ALL' : 'PENDING');
            setCurrentPage(1);
          }}
        />
        <StatCard 
          icon={CheckCircle2} 
          label="Total Paid" 
          value={`₹${(totalPaid/1000).toFixed(1)}K`} 
          borderClass="border-slate-200/70 dark:border-slate-800" 
          bgClass="bg-emerald-50/80 dark:bg-emerald-950/30" 
          iconColorClass="text-emerald-600 dark:text-emerald-400" 
          isLoading={isLoading}
          onClick={() => {
            setPaymentFilter(prev => prev === 'PAID' ? 'ALL' : 'PAID');
            setCurrentPage(1);
          }}
        />
        <StatCard 
          icon={TrendingUp} 
          label="Total Value" 
          value={`₹${(totalAmount/1000).toFixed(1)}K`} 
          borderClass="border-slate-200/70 dark:border-slate-800" 
          bgClass="bg-purple-50/80 dark:bg-purple-950/30" 
          iconColorClass="text-purple-600 dark:text-purple-400" 
          isLoading={isLoading}
          onClick={handleResetFilters}
        />
      </div>

      {/* Main Table Card */}
      <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden flex flex-col text-xs">
        <CardContent className="p-0">
          {/* Integrated Pro Toolbar (Matched with /setup/raw-material & Suppliers) */}
          <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-1.5">
            {/* Search Input with quick clear */}
            <div className="relative w-full md:w-64 lg:w-72">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search PO, supplier, material, invoice, eway..."
                value={searchTerm}
                onChange={(e) => { 
                  setSearchTerm(e.target.value); 
                  setCurrentPage(1); 
                }}
                className="w-full pl-8 pr-7 py-1.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 h-8 shadow-3xs transition-all placeholder:text-slate-400"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Filter and Sort Controls */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 w-full md:w-auto justify-start md:justify-end">
              {searchTerm && (
                <div className="col-span-2 sm:col-span-1 text-[11px] text-indigo-600 dark:text-indigo-400 font-medium hidden lg:inline-flex items-center gap-1">
                  <span>Found {sortedPOs.length} matches</span>
                </div>
              )}

              {/* Date Range & Invoice Date Filter */}
              <div className="col-span-2 sm:col-span-1 w-full sm:w-auto">
                <POTimePeriodDropdown
                  period={period}
                  setPeriod={(p) => {
                    setPeriod(p);
                    setCurrentPage(1);
                  }}
                  customStartDate={customStartDate}
                  setCustomStartDate={setCustomStartDate}
                  customEndDate={customEndDate}
                  setCustomEndDate={setCustomEndDate}
                  appliedCustomStart={appliedCustomStart}
                  appliedCustomEnd={appliedCustomEnd}
                  handleApplyCustomRange={handleApplyCustomRange}
                  handleClearCustomRange={handleClearCustomRange}
                  dateBasis={dateBasis}
                  setDateBasis={(basis) => {
                    setDateBasis(basis);
                    setCurrentPage(1);
                  }}
                  periodDisplayText={periodDisplayText}
                  matchCount={filteredPOs.length}
                  isFetching={isLoading}
                />
              </div>

              {/* Status Filter */}
              <div className="relative flex items-center w-full sm:w-auto">
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-8 pl-2.5 pr-7 text-xs font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                >
                  <option value="ALL">Status: All</option>
                  <option value="PENDING">Draft</option>
                  <option value="ORDERED">Ordered</option>
                  <option value="RECEIVED">Received</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
              </div>

              {/* Payment Filter */}
              <div className="relative flex items-center w-full sm:w-auto">
                <select
                  value={paymentFilter}
                  onChange={(e) => {
                    setPaymentFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-8 pl-2.5 pr-7 text-xs font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                >
                  <option value="ALL">Payment: All</option>
                  <option value="PAID">Paid Only</option>
                  <option value="PARTIALLY_PAID">Partial</option>
                  <option value="UNPAID">Unpaid Only</option>
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
              </div>

              {/* Sort Dropdown (Styled identically to /setup/raw-material) */}
              <div className={`relative flex items-center w-full sm:w-auto ${isFilterActive ? 'col-span-2 sm:col-span-1' : 'col-span-2 sm:col-span-1'}`}>
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-indigo-600 dark:text-indigo-400">
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </span>
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-8 pl-8 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600"
                  aria-label="Sort options"
                >
                  <option value="recent">Sort: Date (Newest First)</option>
                  <option value="oldest">Sort: Date (Oldest First)</option>
                  <option value="inv_desc">Sort: Inv Date (Newest First)</option>
                  <option value="inv_asc">Sort: Inv Date (Oldest First)</option>
                  <option value="ref_asc">Sort: PO Ref (A → Z)</option>
                  <option value="ref_desc">Sort: PO Ref (Z → A)</option>
                  <option value="supplier_asc">Sort: Supplier (A → Z)</option>
                  <option value="supplier_desc">Sort: Supplier (Z → A)</option>
                  <option value="total_desc">Sort: Grand Total (High to Low)</option>
                  <option value="total_asc">Sort: Grand Total (Low to High)</option>
                  <option value="due_desc">Sort: Due Amount (High to Low)</option>
                  <option value="due_asc">Sort: Due Amount (Low to High)</option>
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
              </div>

              {/* Quick Reset */}
              {isFilterActive && (
                <button
                  onClick={handleResetFilters}
                  className="col-span-2 sm:col-span-1 w-full sm:w-auto justify-center h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors flex items-center gap-1 text-[11px] font-medium shrink-0 cursor-pointer shadow-3xs"
                  title="Reset filters and sort"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile & Tablet Responsive View (NO Horizontal Scroll, Displays All Data) */}
          <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {isLoading ? (
              <div className="py-12 text-center text-slate-400">Loading purchase orders...</div>
            ) : paginatedPOs.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                <FileText className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">No purchase orders found</p>
                <p className="text-[11px] text-slate-400">Try adjusting your search or filters.</p>
              </div>
            ) : (
              paginatedPOs.map((po, idx) => {
                const computedIdx = (currentPage - 1) * itemsPerPage + idx + 1;
                return (
                  <div key={po.id} className="p-3.5 space-y-2.5 transition-colors hover:bg-indigo-50/20 dark:hover:bg-slate-800/30">
                    {/* Top Row: [Checkbox] + #SN + Date + Purchase Status Badge */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
                        {isSelectionMode && (
                          <input
                            type="checkbox"
                            checked={isRowSelected(po.id)}
                            onChange={() => handleToggleSelectRow(po.id)}
                            className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4 cursor-pointer align-middle"
                          />
                        )}
                        <span className="text-[10px] text-slate-400 font-bold font-mono">
                          #{computedIdx}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                          {po.createdAt ? format(new Date(po.createdAt), 'dd-MM-yyyy') : '—'}
                          {' • '}
                          <span className={po.supplierInvoiceDate ? 'text-slate-700 dark:text-slate-300 font-semibold' : 'text-slate-400'}>
                            Inv: {formatSupplierInvoiceDate(po.supplierInvoiceDate)}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <StatusChip status={po.status} />
                        {canChangeStatus && ['PENDING', 'ORDERED'].includes(po.status) && (
                          <StatusAdvanceButton po={po} />
                        )}
                      </div>
                    </div>

                    {/* PO Reference + Invoices / E-Way Tags */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <button
                          onClick={() => navigate(`/purchase-orders/${po.id}`)}
                          className="font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer text-left"
                        >
                          {po.referenceNo}
                        </button>
                        {(po.supplierInvoiceNo || po.ewayBillNo) && (
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            {po.supplierInvoiceNo && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700">
                                Inv: {po.supplierInvoiceNo}
                              </span>
                            )}
                            {po.ewayBillNo && (
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60">
                                E-Way: {po.ewayBillNo}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Payment Status Cell Pill */}
                      <PaymentStatusCell 
                        po={po} 
                        onOpenSummary={(selectedPo) => setSummaryModalPO(selectedPo)} 
                      />
                    </div>

                    {/* Supplier Name */}
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <span className="text-[10px] text-slate-400 uppercase font-bold mr-1">Supplier:</span>
                      {po.supplierName || po.supplier?.name || '—'}
                    </div>

                    {/* 3-Column Financial Metrics Subgrid */}
                    <div className="grid grid-cols-1 min-[380px]:grid-cols-3 gap-1.5 sm:gap-2 text-xs">
                      <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 min-w-0">
                        <span className="text-[9px] uppercase font-bold text-slate-400 block">Grand Total</span>
                        <span className="font-mono font-black text-[11px] sm:text-xs text-slate-900 dark:text-slate-100 mt-0.5 block truncate">
                          ₹{Number(po.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>

                      <div 
                        onClick={() => setPaymentModalPO({ po, initialStatus: po.paymentStatus })}
                        className="p-2 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/40 cursor-pointer hover:bg-emerald-100/50 transition-colors min-w-0"
                        title="Click to update payment"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] uppercase font-bold text-emerald-700 dark:text-emerald-400">Paid</span>
                          <Edit className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <span className="font-mono font-bold text-[11px] sm:text-xs text-emerald-600 dark:text-emerald-400 mt-0.5 block truncate">
                          ₹{Number(po.paidAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>

                      <div 
                        onClick={() => setPaymentModalPO({ 
                          po, 
                          initialStatus: po.dueAmount > 0 && po.paidAmount > 0 ? 'PARTIALLY_PAID' : (Number(po.dueAmount) === 0 ? 'PAID' : 'PARTIALLY_PAID') 
                        })}
                        className="p-2 rounded-lg bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/40 cursor-pointer hover:bg-rose-100/50 transition-colors min-w-0"
                        title="Click to update payment"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] uppercase font-bold text-rose-700 dark:text-rose-400">Due</span>
                          <Edit className="w-2.5 h-2.5 text-rose-600 dark:text-rose-400" />
                        </div>
                        <span className="font-mono font-black text-[11px] sm:text-xs text-rose-600 dark:text-rose-400 mt-0.5 block truncate">
                          ₹{Number(po.dueAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>

                    {/* Action Buttons Bar */}
                    <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex-wrap">
                      <div className="flex items-center gap-1 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => navigate(`/purchase-orders/${po.id}`)}
                          className="h-7 px-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 cursor-pointer inline-flex items-center gap-1"
                          title="View PO Details"
                        >
                          <Eye className="w-3.5 h-3.5 text-indigo-600" />
                          <span>View</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleExportPDF(po)}
                          className="h-7 px-2 text-xs font-semibold text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1"
                          title="Download PDF"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-500" />
                          <span className="hidden sm:inline">PDF</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleExportExcel(po)}
                          className="h-7 px-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 cursor-pointer inline-flex items-center gap-1"
                          title="Export Excel"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="hidden sm:inline">Excel</span>
                        </Button>

                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInvoiceModalPO(po);
                          }}
                          className={`h-7 px-2 text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center gap-1 ${
                            po.supplierInvoiceFile
                              ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                          title="Supplier Invoice"
                        >
                          {po.supplierInvoiceFile ? <FileCheck className="w-3.5 h-3.5 text-emerald-600" /> : <Paperclip className="w-3.5 h-3.5 text-slate-500" />}
                          <span>Invoice</span>
                        </Button>
                      </div>

                      <div className="flex items-center gap-1">
                        {canAddPurchase && (po.status?.toUpperCase() === 'PENDING' || po.status?.toUpperCase() === 'DRAFT' || po.status?.toUpperCase() === 'ORDERED') && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigate(`/purchase-orders/edit/${po.id}`)}
                            className="h-7 w-7 p-0 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                            title="Edit"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Button>
                        )}

                        {canAddPurchase && (po.status?.toUpperCase() === 'PENDING' || po.status?.toUpperCase() === 'DRAFT') && (
                          <AlertDialog>
                            <AlertDialogTrigger
                              className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer inline-flex items-center justify-center border-0 bg-transparent"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </AlertDialogTrigger>
                            <AlertDialogContent className="w-[calc(100vw-24px)] max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 sm:p-6">
                              <AlertDialogHeader>
                                <AlertDialogTitle className="text-slate-900 dark:text-white">Delete Purchase Order?</AlertDialogTitle>
                                <AlertDialogDescription className="text-slate-500 dark:text-slate-400 text-xs">
                                  Are you sure you want to delete PO <strong className="text-slate-800 dark:text-slate-200 font-mono">{po.referenceNo}</strong>? This action cannot be undone.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel className="rounded-xl text-xs">Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => deleteMutation.mutate(po.id)}
                                  className="bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs"
                                >
                                  Delete
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}

                        {canAddPurchase && (po.status === 'ORDERED' || po.status === 'RECEIVED' || po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') && (
                          <AlertDialog>
                            <AlertDialogTrigger
                              className="h-7 w-7 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors cursor-pointer inline-flex items-center justify-center border-0 bg-transparent"
                              title={po.status === 'ORDERED' ? "Revert Order to Draft" : "Undo Receive / Revert PO"}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </AlertDialogTrigger>
                            <AlertDialogContent className="w-[calc(100vw-24px)] max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 sm:p-6">
                              <AlertDialogHeader>
                                <AlertDialogTitle className="text-slate-900 dark:text-white">
                                  {po.status === 'ORDERED' ? 'Revert Order to Draft?' : 'Undo Receipt / Revert PO?'}
                                </AlertDialogTitle>
                                <AlertDialogDescription className="text-slate-500 dark:text-slate-400 text-xs">
                                  {po.status === 'ORDERED' ? (
                                    <span>Revert PO <strong>{po.referenceNo}</strong> back to Draft (Pending) status so you can freely edit the purchase order.</span>
                                  ) : (
                                    <span className="space-y-2 block text-left">
                                      <span>Choose how you want to revert PO <strong>{po.referenceNo}</strong>:</span>
                                      <span className="p-2.5 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 rounded-xl text-[11px] border border-amber-200 dark:border-amber-800 block">
                                        ⚠ Reverting will remove all GRNs and inventory batches, and reverse any stock added to Raw Material inventory.
                                      </span>
                                    </span>
                                  )}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter className="flex-col sm:flex-row gap-2">
                                <AlertDialogCancel className="rounded-xl border-slate-200 dark:border-slate-800 text-xs">Cancel</AlertDialogCancel>

                                {(po.status === 'RECEIVED' || po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') && (
                                  <AlertDialogAction
                                    onClick={async () => {
                                      await api.patch(`/grn/po/${po.id}/status`, { status: 'ORDERED' });
                                      queryClient.invalidateQueries({ queryKey: ['pos'] });
                                      queryClient.invalidateQueries({ queryKey: ['upcoming-deliveries'] });
                                      queryClient.invalidateQueries({ queryKey: ['pending-lab-tests'] });
                                      queryClient.invalidateQueries({ queryKey: ['rm-stocks'] });
                                      queryClient.invalidateQueries({ queryKey: ['po-detail', po.id] });
                                      queryClient.invalidateQueries({ queryKey: ['po-edit', po.id] });
                                    }}
                                    className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                                  >
                                    Undo Receive (To Ordered)
                                  </AlertDialogAction>
                                )}

                                <AlertDialogAction
                                  onClick={async () => {
                                    await api.patch(`/grn/po/${po.id}/status`, { status: 'PENDING' });
                                    queryClient.invalidateQueries({ queryKey: ['pos'] });
                                    queryClient.invalidateQueries({ queryKey: ['upcoming-deliveries'] });
                                    queryClient.invalidateQueries({ queryKey: ['pending-lab-tests'] });
                                    queryClient.invalidateQueries({ queryKey: ['rm-stocks'] });
                                    queryClient.invalidateQueries({ queryKey: ['po-detail', po.id] });
                                    queryClient.invalidateQueries({ queryKey: ['po-edit', po.id] });
                                  }}
                                  className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                                >
                                  Revert to Draft
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table View (ONLY on screens lg and larger >= 1024px) */}
          <div className="hidden lg:block w-full overflow-x-auto">
            <Table className="w-full table-fixed text-[11px] border-collapse">
              <colgroup>
                {isSelectionMode && <col style={{ width: '28px' }} />}
                <col style={{ width: '30px' }} />
                <col style={{ width: '74px' }} />
                <col style={{ width: '80px' }} />
                <col style={{ width: '86px' }} />
                <col style={{ width: '120px' }} />
                <col style={{ width: '110px' }} />
                <col style={{ width: '84px' }} />
                <col style={{ width: '78px' }} />
                <col style={{ width: '78px' }} />
                <col style={{ width: '84px' }} />
                <col style={{ width: '120px' }} />
              </colgroup>
              <TableHeader className="bg-slate-50/90 dark:bg-slate-950/70 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800 select-none">
                <TableRow className="dark:border-slate-800">
                  {/* 0. Select All Checkbox: displayed only when Export PDF/Excel is clicked */}
                  {isSelectionMode && (
                    <TableHead className="py-1.5 px-1 text-center w-[28px] min-w-[28px]">
                      <input
                        type="checkbox"
                        checked={paginatedPOs.length > 0 && paginatedPOs.every(p => isRowSelected(p.id))}
                        onChange={handleToggleSelectAllVisible}
                        className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer align-middle"
                        title="Select/Deselect visible rows"
                      />
                    </TableHead>
                  )}

                  {/* 1. SN */}
                  <TableHead className="py-1.5 px-1 text-center text-[10px] uppercase tracking-wider font-extrabold w-[30px] min-w-[30px]">
                    SN
                  </TableHead>

                  {/* 2. Date */}
                  <TableHead 
                    onClick={handleToggleSortDate}
                    className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors w-[74px] min-w-[74px]"
                  >
                    <div className="flex items-center gap-1 truncate">
                      <span>Date</span>
                      {sortBy === 'oldest' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : sortBy === 'recent' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </div>
                  </TableHead>

                  {/* 3. Supplier Invoice Date (Right after Date) */}
                  <TableHead 
                    onClick={handleToggleSortInvDate}
                    className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors w-[80px] min-w-[80px]"
                    title="Supplier Invoice Date (Click to sort)"
                  >
                    <div className="flex items-center gap-1 truncate">
                      <span>Inv Date</span>
                      {sortBy === 'inv_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : sortBy === 'inv_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </div>
                  </TableHead>

                  {/* 4. PO Reference */}
                  <TableHead 
                    onClick={handleToggleSortRef}
                    className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors w-[86px] min-w-[86px]"
                  >
                    <div className="flex items-center gap-1 truncate">
                      <span>PO Ref</span>
                      {sortBy === 'ref_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : sortBy === 'ref_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </div>
                  </TableHead>

                  {/* 5. Supplier */}
                  <TableHead 
                    onClick={handleToggleSortSupplier}
                    className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors w-[120px] min-w-[120px]"
                  >
                    <div className="flex items-center gap-1 truncate">
                      <span>Supplier</span>
                      {sortBy === 'supplier_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : sortBy === 'supplier_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </div>
                  </TableHead>

                  {/* 6. Purchase Status */}
                  <TableHead className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold w-[110px] min-w-[110px]">
                    <div className="truncate">Purchase Status</div>
                  </TableHead>

                  {/* 7. Grand Total */}
                  <TableHead 
                    onClick={handleToggleSortTotal}
                    className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold text-right cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors w-[84px] min-w-[84px]"
                  >
                    <div className="flex items-center justify-end gap-1 truncate">
                      <span>Grand Total</span>
                      {sortBy === 'total_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : sortBy === 'total_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </div>
                  </TableHead>

                  {/* 8. Paid Amount */}
                  <TableHead className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold text-right w-[78px] min-w-[78px]">
                    <div className="truncate">Paid Amount</div>
                  </TableHead>

                  {/* 9. Due Amount */}
                  <TableHead 
                    onClick={handleToggleSortDue}
                    className="py-1.5 px-1.5 text-[10px] uppercase tracking-wider font-extrabold text-right cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors w-[78px] min-w-[78px]"
                  >
                    <div className="flex items-center justify-end gap-1 truncate">
                      <span>Due Amount</span>
                      {sortBy === 'due_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : sortBy === 'due_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />
                      )}
                    </div>
                  </TableHead>

                  {/* 10. Payment Status */}
                  <TableHead className="py-1.5 px-1 text-[10px] uppercase tracking-wider font-extrabold text-center w-[84px] min-w-[84px]">
                    <div className="truncate">Payment Status</div>
                  </TableHead>

                  {/* 11. Action */}
                  <TableHead className="py-1.5 px-1 text-[10px] uppercase tracking-wider font-extrabold text-center w-[120px] min-w-[120px]">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i} className="border-b border-slate-100 dark:border-slate-800">
                      {Array.from({ length: isSelectionMode ? 12 : 11 }).map((__, j) => (
                        <TableCell key={j} className="py-1.5 px-1.5"><Skeleton className="h-4 w-full rounded" /></TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : paginatedPOs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isSelectionMode ? 12 : 11} className="h-40 text-center py-8 text-slate-400 dark:text-slate-500 font-medium">
                      <div className="flex flex-col items-center justify-center space-y-1.5">
                        <FileText className="w-6 h-6 text-slate-300 dark:text-slate-600" />
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">No purchase orders found</p>
                        <p className="text-[11px] text-slate-400">Try adjusting your search or filters.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedPOs.map((po, idx) => {
                    const computedIdx = (currentPage - 1) * itemsPerPage + idx + 1;
                    return (
                      <TableRow 
                        key={po.id} 
                        className="hover:bg-indigo-50/30 dark:hover:bg-slate-800/40 transition-colors group"
                      >
                        {/* 0. Row Checkbox (only displayed when Export PDF/Excel is clicked) */}
                        {isSelectionMode && (
                          <TableCell className="py-1.5 px-1 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isRowSelected(po.id)}
                              onChange={() => handleToggleSelectRow(po.id)}
                              className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer align-middle"
                            />
                          </TableCell>
                        )}

                        {/* 1. SN */}
                        <TableCell className="py-1.5 px-1 text-center font-bold text-slate-400 text-[10px] select-none truncate">
                          {computedIdx}
                        </TableCell>

                        {/* 2. Date */}
                        <TableCell className="py-1.5 px-1.5 text-[10.5px] text-slate-600 dark:text-slate-300 font-medium truncate" title={po.createdAt ? format(new Date(po.createdAt), 'dd-MM-yyyy') : '—'}>
                          <span className="truncate block font-mono">
                            {po.createdAt ? format(new Date(po.createdAt), 'dd-MM-yyyy') : '—'}
                          </span>
                        </TableCell>

                        {/* 3. Supplier Invoice Date (Right after Date) */}
                        <TableCell 
                          className="py-1.5 px-1.5 text-[10.5px] font-mono font-medium truncate"
                          title={`Supplier Invoice Date: ${formatSupplierInvoiceDate(po.supplierInvoiceDate)}`}
                        >
                          <span className={`truncate block ${po.supplierInvoiceDate ? 'text-slate-700 dark:text-slate-300 font-semibold' : 'text-slate-400 dark:text-slate-500'}`}>
                            {formatSupplierInvoiceDate(po.supplierInvoiceDate)}
                          </span>
                        </TableCell>

                        {/* 4. PO Reference */}
                        <TableCell className="py-1.5 px-1.5 text-xs truncate">
                          <button
                            onClick={() => navigate(`/purchase-orders/${po.id}`)}
                            className="font-mono font-bold text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer block truncate text-left leading-tight"
                            title={`View ${po.referenceNo}`}
                          >
                            {po.referenceNo}
                          </button>
                          {(po.supplierInvoiceNo || po.ewayBillNo) && (
                            <div className="flex items-center gap-1 mt-0.5 truncate leading-none">
                              {po.supplierInvoiceNo && (
                                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200/60 truncate" title={`Invoice: ${po.supplierInvoiceNo}`}>
                                  Inv: {po.supplierInvoiceNo}
                                </span>
                              )}
                              {po.ewayBillNo && (
                                <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 shrink-0" title={`E-Way: ${po.ewayBillNo}`}>
                                  E-Way
                                </span>
                              )}
                            </div>
                          )}
                        </TableCell>

                        {/* 5. Supplier */}
                        <TableCell className="py-1.5 px-1.5 text-[10.5px] text-slate-700 dark:text-slate-300 font-semibold truncate" title={po.supplierName || po.supplier?.name || '—'}>
                          <span className="truncate block">
                            {po.supplierName || po.supplier?.name || '—'}
                          </span>
                        </TableCell>

                        {/* 6. Purchase Status */}
                        <TableCell className="py-1.5 px-1.5">
                          <div className="flex items-center gap-1 whitespace-nowrap">
                            <StatusChip status={po.status} />
                            {canChangeStatus && ['PENDING', 'ORDERED'].includes(po.status) && (
                              <StatusAdvanceButton po={po} />
                            )}
                          </div>
                        </TableCell>

                        {/* 7. Grand Total */}
                        <TableCell className="py-1.5 px-1.5 text-right font-bold text-slate-900 dark:text-slate-100 font-mono text-[10.5px] truncate">
                          ₹{Number(po.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </TableCell>

                        {/* 8. Paid Amount */}
                        <TableCell 
                          className="py-1.5 px-1.5 text-right cursor-pointer group/paid hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors truncate"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPaymentModalPO({ po, initialStatus: po.paymentStatus });
                          }}
                          title="Click to update payment"
                        >
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold text-[10.5px] font-mono group-hover/paid:underline inline-flex items-center justify-end gap-1">
                            ₹{Number(po.paidAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            <Edit className="w-2.5 h-2.5 opacity-0 group-hover/paid:opacity-100 transition-opacity text-emerald-600 dark:text-emerald-400" />
                          </span>
                        </TableCell>

                        {/* 9. Due Amount */}
                        <TableCell 
                          className="py-1.5 px-1.5 text-right cursor-pointer group/due hover:bg-rose-50/40 dark:hover:bg-rose-950/20 transition-colors truncate"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPaymentModalPO({ 
                              po, 
                              initialStatus: po.dueAmount > 0 && po.paidAmount > 0 ? 'PARTIALLY_PAID' : (Number(po.dueAmount) === 0 ? 'PAID' : 'PARTIALLY_PAID') 
                            });
                          }}
                          title="Click to update payment"
                        >
                          <span className="text-rose-500 dark:text-rose-400 font-black text-[10.5px] font-mono group-hover/due:underline inline-flex items-center justify-end gap-1">
                            ₹{Number(po.dueAmount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            <Edit className="w-2.5 h-2.5 opacity-0 group-hover/due:opacity-100 transition-opacity text-rose-500 dark:text-rose-400" />
                          </span>
                        </TableCell>

                        {/* 10. Payment Status */}
                        <TableCell className="py-1.5 px-1 text-center whitespace-nowrap">
                          <PaymentStatusCell 
                            po={po} 
                            onOpenSummary={(selectedPo) => setSummaryModalPO(selectedPo)} 
                          />
                        </TableCell>

                        {/* 11. Action: Compact icon buttons with tight spacing */}
                        <TableCell className="py-1.5 px-1 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1 whitespace-nowrap">
                            <Button
                              variant="ghost" 
                              size="icon"
                              onClick={() => navigate(`/purchase-orders/${po.id}`)}
                              className="h-6 w-6 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer shrink-0"
                              title="View Details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost" 
                              size="icon"
                              onClick={() => handleExportPDF(po)}
                              className="h-6 w-6 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer shrink-0"
                              title="Download PDF"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost" 
                              size="icon"
                              onClick={() => handleExportExcel(po)}
                              className="h-6 w-6 rounded-md text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer shrink-0"
                              title="Export to Excel (.xlsx)"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost" 
                              size="icon"
                              onClick={(e) => {
                                e.stopPropagation();
                                setInvoiceModalPO(po);
                              }}
                              className={`h-6 w-6 rounded-md transition-colors cursor-pointer shrink-0 relative ${
                                po.supplierInvoiceFile
                                  ? 'text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50'
                                  : 'text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                              }`}
                              title={po.supplierInvoiceFile ? `Supplier Invoice Attached (${po.supplierInvoiceNo || 'File'}) - Click to View/Update` : 'Attach Supplier Invoice (PDF/Image)'}
                            >
                              {po.supplierInvoiceFile ? (
                                <>
                                  <FileCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                                </>
                              ) : (
                                <Paperclip className="w-3.5 h-3.5" />
                              )}
                            </Button>
                            {canAddPurchase && (po.status?.toUpperCase() === 'PENDING' || po.status?.toUpperCase() === 'DRAFT' || po.status?.toUpperCase() === 'ORDERED') && (
                              <Button
                                variant="ghost" 
                                size="icon"
                                onClick={() => navigate(`/purchase-orders/edit/${po.id}`)}
                                className="h-6 w-6 rounded-md text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors cursor-pointer shrink-0"
                                title="Edit Purchase Order"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            {canAddPurchase && (po.status?.toUpperCase() === 'PENDING' || po.status?.toUpperCase() === 'DRAFT') && (
                              <AlertDialog>
                                <AlertDialogTrigger
                                  className="h-6 w-6 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center border-0 bg-transparent"
                                  title="Delete"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </AlertDialogTrigger>
                                <AlertDialogContent className="w-[calc(100vw-24px)] max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 sm:p-6">
                                  <AlertDialogHeader>
                                    <AlertDialogTitle className="text-slate-900 dark:text-white">Delete Purchase Order?</AlertDialogTitle>
                                    <AlertDialogDescription className="text-slate-500 dark:text-slate-400 text-xs">
                                      Are you sure you want to delete PO <strong className="text-slate-800 dark:text-slate-200 font-mono">{po.referenceNo}</strong>? This action cannot be undone.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel className="rounded-xl text-xs">Cancel</AlertDialogCancel>
                                    <AlertDialogAction
                                      onClick={() => deleteMutation.mutate(po.id)}
                                      className="bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs"
                                    >
                                      Delete
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            )}

                            {canAddPurchase && (po.status === 'ORDERED' || po.status === 'RECEIVED' || po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') && (
                              <AlertDialog>
                                <AlertDialogTrigger
                                  className="h-6 w-6 rounded-md text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center border-0 bg-transparent"
                                  title={po.status === 'ORDERED' ? "Revert Order to Draft" : "Undo Receive / Revert PO"}
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </AlertDialogTrigger>
                                <AlertDialogContent className="w-[calc(100vw-24px)] max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 sm:p-6">
                                  <AlertDialogHeader>
                                    <AlertDialogTitle className="text-slate-900 dark:text-white">
                                      {po.status === 'ORDERED' ? 'Revert Order to Draft?' : 'Undo Receipt / Revert PO?'}
                                    </AlertDialogTitle>
                                    <AlertDialogDescription className="text-slate-500 dark:text-slate-400 text-xs">
                                      {po.status === 'ORDERED' ? (
                                        <span>Revert PO <strong>{po.referenceNo}</strong> back to Draft (Pending) status so you can freely edit the purchase order.</span>
                                      ) : (
                                        <span className="space-y-2 block text-left">
                                          <span>Choose how you want to revert PO <strong>{po.referenceNo}</strong>:</span>
                                          <span className="p-2 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 rounded-xl text-[11px] border border-amber-200 dark:border-amber-800 block">
                                            ⚠ Reverting will remove all GRNs and inventory batches, and reverse any stock added to Raw Material inventory.
                                          </span>
                                        </span>
                                      )}
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter className="flex-col sm:flex-row gap-2">
                                    <AlertDialogCancel className="rounded-xl border-slate-200 dark:border-slate-800 text-xs">Cancel</AlertDialogCancel>

                                    {(po.status === 'RECEIVED' || po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED') && (
                                      <AlertDialogAction
                                        onClick={async () => {
                                          await api.patch(`/grn/po/${po.id}/status`, { status: 'ORDERED' });
                                          queryClient.invalidateQueries({ queryKey: ['pos'] });
                                          queryClient.invalidateQueries({ queryKey: ['upcoming-deliveries'] });
                                          queryClient.invalidateQueries({ queryKey: ['pending-lab-tests'] });
                                          queryClient.invalidateQueries({ queryKey: ['rm-stocks'] });
                                          queryClient.invalidateQueries({ queryKey: ['po-detail', po.id] });
                                          queryClient.invalidateQueries({ queryKey: ['po-edit', po.id] });
                                        }}
                                        className="rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                                      >
                                        Undo Receive (To Ordered)
                                      </AlertDialogAction>
                                    )}

                                    <AlertDialogAction
                                      onClick={async () => {
                                        await api.patch(`/grn/po/${po.id}/status`, { status: 'PENDING' });
                                        queryClient.invalidateQueries({ queryKey: ['pos'] });
                                        queryClient.invalidateQueries({ queryKey: ['upcoming-deliveries'] });
                                        queryClient.invalidateQueries({ queryKey: ['pending-lab-tests'] });
                                        queryClient.invalidateQueries({ queryKey: ['rm-stocks'] });
                                        queryClient.invalidateQueries({ queryKey: ['po-detail', po.id] });
                                        queryClient.invalidateQueries({ queryKey: ['po-edit', po.id] });
                                      }}
                                      className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                                    >
                                      Revert to Draft
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination Footer */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="text-center sm:text-left">
              {sortedPOs.length > 0 ? (
                <span>
                  Showing <strong className="text-slate-700 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</strong> to <strong className="text-slate-700 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, sortedPOs.length)}</strong> of <strong className="text-slate-700 dark:text-slate-200">{sortedPOs.length}</strong> POs
                </span>
              ) : (
                <span>0 purchase orders found</span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="max-w-full overflow-x-auto">
                <Pagination 
                  currentPage={currentPage} 
                  totalPages={totalPages} 
                  onPageChange={setCurrentPage} 
                />
              </div>
            )}

            <div className="text-[10px] text-slate-400 flex items-center gap-2">
              <span className="hidden sm:inline">Page {currentPage} of {totalPages}</span>
              <div className="flex items-center gap-1 sm:border-l sm:border-slate-200 sm:dark:border-slate-800 sm:pl-2">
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

      {/* Payment Settlement Details Modal (Multi-installment, DateTime, Modes, Receipt Zoom) */}
      {summaryModalPO && (
        <PaymentSettlementDetailsModal
          po={augmentedPos.find(p => p.id === summaryModalPO.id) || summaryModalPO}
          onClose={() => setSummaryModalPO(null)}
          onEditPayment={(idx = null) => {
            const selected = augmentedPos.find(p => p.id === summaryModalPO.id) || summaryModalPO;
            setSummaryModalPO(null);
            setPaymentModalPO({ po: selected, initialEditIndex: idx });
          }}
        />
      )}

      {/* Modern Multi-Installment Payment Settlement Modal */}
      {paymentModalPO && (
        <UpdatePaymentSettlementModal
          po={paymentModalPO?.po || paymentModalPO}
          initialEditIndex={paymentModalPO?.initialEditIndex ?? null}
          onClose={() => setPaymentModalPO(null)}
          onUpdated={() => {
            refetch();
            queryClient.invalidateQueries({ queryKey: ['pos'] });
          }}
        />
      )}

      {/* Payment Proof Fullscreen Image Modal */}
      {previewImage && (
        <ImagePreviewModal
          src={previewImage.src}
          title={previewImage.title}
          onClose={() => setPreviewImage(null)}
        />
      )}

      {/* Supplier Invoice Upload / View / Update Modal */}
      {invoiceModalPO && (
        <SupplierInvoiceModal
          isOpen={true}
          po={augmentedPos.find(p => p.id === invoiceModalPO.id) || invoiceModalPO}
          onClose={() => setInvoiceModalPO(null)}
          onUpdated={() => {
            refetch();
            queryClient.invalidateQueries({ queryKey: ['pos'] });
          }}
        />
      )}

      {/* PO Export Modal (Interactive Header/Detail Checkboxes, Live Download Timestamp, PDF & ExcelJS) */}
      {isExportModalOpen && (
        <POExportModal
          key={`po-export-modal-${exportModalFormat}-${selectedCount}`}
          isOpen={isExportModalOpen}
          onClose={() => {
            setIsExportModalOpen(false);
            setIsSelectionMode(false); // Automatically hide checkboxes whenever modal is closed
          }}
          allPOs={sortedPOs}
          selectedPOs={selectedPOsList}
          defaultFormat={exportModalFormat}
        />
      )}
    </div>
  );
}
