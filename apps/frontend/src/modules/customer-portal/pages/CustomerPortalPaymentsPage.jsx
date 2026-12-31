import { useMemo, useState, useCallback, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import Swal from 'sweetalert2';
import {
  Lock,
  ShieldCheck,
  CreditCard,
  Banknote,
  Building2,
  Clock,
  CheckCircle2,
  Download,
  FileText,
  Eye,
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  X,
  Copy,
  Check,
  MapPin,
  Truck,
  ExternalLink,
  Loader2,
  Package,
  Calendar,
  AlertCircle,
  Receipt
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { customerApi } from '@/lib/customerApi';
import { generateA4TaxInvoice } from '@/utils/salesPdfGenerator';
import CustomerPortalBillingBreakdown from '../components/CustomerPortalBillingBreakdown';
import OrderLifecycleTimeline from '../components/OrderLifecycleTimeline';
import {
  fmtINR,
  isOrderPaid,
  canPayOrder,
  ORDER_STATUS_META,
  getOrderBillingBreakdown
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

function formatMethodLabel(method) {
  const m = String(method || '').toUpperCase();
  if (m.includes('UPI')) return 'Cashfree UPI / QR';
  if (m.includes('CREDIT')) return 'Credit Card';
  if (m.includes('DEBIT')) return 'Debit Card';
  if (m.includes('NET_BANKING')) return 'Net Banking';
  if (m.includes('CASHFREE')) return 'Cashfree Online';
  if (m === 'COD') return 'Cash on Delivery';
  if (m === 'BANK_TRANSFER') return 'Bank Transfer';
  return method || '—';
}

function getMethodBucket(method) {
  const m = String(method || '').toUpperCase();
  if (m === 'COD') return 'COD';
  if (m === 'BANK_TRANSFER') return 'BANK_TRANSFER';
  if (m.includes('CASHFREE') || m.includes('UPI') || m.includes('CREDIT') || m.includes('DEBIT') || m.includes('NET_BANKING')) {
    return 'CASHFREE_ONLINE';
  }
  return 'OTHER';
}

function getMethodIcon(method) {
  const m = String(method || '').toUpperCase();
  if (m === 'COD') return Banknote;
  if (m === 'BANK_TRANSFER') return Building2;
  return CreditCard;
}

function getNormalizedOrderStatus(status) {
  const s = String(status || '').toUpperCase();
  if (['DELIVERED', 'INVOICED'].includes(s)) return 'DELIVERED';
  if (['ORDER_PLACED', 'REQUESTED'].includes(s)) return 'ORDER_PLACED';
  if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) return 'OUT_FOR_DELIVERY';
  if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(s)) return 'ORDER_RECEIVED';
  if (s === 'ON_PRODUCTION') return 'ON_PRODUCTION';
  if (s === 'WAITING_FOR_DISPATCH') return 'WAITING_FOR_DISPATCH';
  if (s === 'COURIER_SCHEDULED') return 'COURIER_SCHEDULED';
  if (['CANCELLED', 'QUOTATION_REJECTED'].includes(s)) return 'CANCELLED';
  return 'ORDER_PLACED';
}

function getOrderStatusDisplay(ord) {
  const meta = ORDER_STATUS_META[ord?.status] || ORDER_STATUS_META.ORDER_PLACED;
  return {
    label: meta.shortLabel || meta.label || ord?.status || 'Order Placed',
    fullLabel: meta.label || ord?.status || 'Order Placed',
    cls: meta.cls || 'bg-slate-100 text-slate-700 border-slate-200'
  };
}

function getPaymentStatusKey(ord) {
  if (isOrderPaid(ord)) return 'PAID';
  const raw = String(ord?.paymentStatus || 'UNPAID').toUpperCase();
  if (raw === 'PARTIAL' || raw === 'PARTIALLY_PAID') return 'PARTIAL';
  if (raw === 'PENDING') return 'PENDING';
  return 'UNPAID';
}

function getOrderAmounts(ord) {
  const total = Number(ord?.grandTotal || 0);
  const paid = isOrderPaid(ord)
    ? Number(ord?.paidAmount || 0) || total
    : Number(ord?.paidAmount || 0);
  const isInactive = ['CANCELLED', 'QUOTATION_REJECTED'].includes(ord?.status);
  const pending = isInactive ? 0 : Math.max(0, Number((total - paid).toFixed(2)));
  return {
    total: Number(total.toFixed(2)),
    paid: Number(paid.toFixed(2)),
    pending
  };
}

function formatDateShort(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatTimeShort(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
}

function formatDateOnly(value) {
  if (!value) return '—';
  const s = String(value).trim();
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = ymd ? new Date(`${ymd[1]}-${ymd[2]}-${ymd[3]}T00:00:00Z`) : new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function safeHttpUrl(url) {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? s : null;
}

function SortIcon({ active, dir }) {
  if (!active) return <ArrowUpDown className="w-2.5 h-2.5 opacity-45 shrink-0" />;
  return dir === 'asc'
    ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
    : <ArrowDown className="w-2.5 h-2.5 text-indigo-600 dark:text-indigo-400 shrink-0" />;
}

/**
 * Payments & Balance Page (/customer-portal/payments).
 * Compact 100%-zoom responsive ledger with header, KPIs, search, multi-filter,
 * sortable table, rich order detail modal, Payment Invoice PDF (once paid),
 * and official Tax Invoice PDF (ONLY once converted to Invoice from /sales/list).
 */
export default function CustomerPortalPaymentsPage() {
  const queryClient = useQueryClient();
  const {
    account,
    myOrders = [],
    myPayments = [],
    ordersLoading,
    paymentConfig,
    allowedPaymentModes = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'],
    openCashfreeCheckout,
    downloadPaymentInvoicePdf
  } = useCustomerPortal();

  const [searchQuery, setSearchQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [docFilter, setDocFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState('desc');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [downloadingPaymentId, setDownloadingPaymentId] = useState(null);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? myOrders.find((o) => o.id === selectedOrderId) || null : null),
    [myOrders, selectedOrderId]
  );

  useEffect(() => {
    if (!selectedOrderId) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedOrderId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedOrderId]);

  const handleCopy = useCallback((key, text) => {
    if (!text) return;
    navigator.clipboard?.writeText(String(text));
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1600);
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['cp-my-orders', account?.id] }),
        queryClient.invalidateQueries({ queryKey: ['cp-my-payments', account?.id] }),
        queryClient.invalidateQueries({ queryKey: ['cp-payment-config', account?.id] })
      ]);
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  }, [queryClient, account?.id]);

  const handleDownloadPaymentInvoice = useCallback(async (ord) => {
    if (!ord?.id || downloadingPaymentId) return;
    setDownloadingPaymentId(ord.id);
    try {
      await downloadPaymentInvoicePdf(ord);
    } finally {
      setDownloadingPaymentId(null);
    }
  }, [downloadPaymentInvoicePdf, downloadingPaymentId]);

  const handleDownloadTaxInvoice = useCallback(async (ord) => {
    if (!ord?.id || !ord?.hasErpInvoice || downloadingInvoiceId) return;
    setDownloadingInvoiceId(ord.id);
    try {
      const { data } = await customerApi.get(`/customer-portal/orders/${ord.id}/invoice-data`);
      if (!data?.order) {
        throw new Error('Tax Invoice details are not available yet.');
      }
      const pdfBlob = generateA4TaxInvoice(data.order, data.companyDetails || {}, {
        showRates: true,
        withoutRate: false,
        withCategoryWise: true
      });
      const safeOrderNo = String(ord.orderNumber || 'ORDER').replace(/[^a-zA-Z0-9_-]/g, '_');
      const blobUrl = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${safeOrderNo}-tax-invoice.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      Swal.fire({
        icon: 'error',
        title: 'Invoice Download Failed',
        text: err.response?.data?.error || err.message || 'Unable to generate Tax Invoice PDF right now.'
      });
    } finally {
      setDownloadingInvoiceId(null);
    }
  }, [downloadingInvoiceId]);

  const paymentSummary = useMemo(() => {
    let totalOrderValue = 0;
    let totalPaid = 0;
    let totalPending = 0;
    let activeCount = 0;
    let invoicedCount = 0;
    let paidOrdersCount = 0;

    myOrders.forEach((o) => {
      if (o.status === 'CANCELLED' || o.status === 'QUOTATION_REJECTED') return;
      const { total, paid, pending } = getOrderAmounts(o);
      totalOrderValue += total;
      totalPaid += paid;
      totalPending += pending;
      activeCount += 1;
      if (o.hasErpInvoice) invoicedCount += 1;
      if (isOrderPaid(o)) paidOrdersCount += 1;
    });

    return {
      totalOrderValue: Number(totalOrderValue.toFixed(2)),
      totalPaid: Number(totalPaid.toFixed(2)),
      totalPending: Number(totalPending.toFixed(2)),
      activeCount,
      invoicedCount,
      paidOrdersCount
    };
  }, [myOrders]);

  const handleSort = useCallback((key) => {
    setSortBy((prevKey) => {
      if (prevKey === key) {
        setSortDir((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
        return prevKey;
      }
      setSortDir(key === 'createdAt' || key === 'total' || key === 'paid' || key === 'pending' ? 'desc' : 'asc');
      return key;
    });
  }, []);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
    orderStatusFilter !== 'ALL' ||
    paymentStatusFilter !== 'ALL' ||
    methodFilter !== 'ALL' ||
    docFilter !== 'ALL'
  );

  const clearFilters = useCallback(() => {
    setSearchQuery('');
    setOrderStatusFilter('ALL');
    setPaymentStatusFilter('ALL');
    setMethodFilter('ALL');
    setDocFilter('ALL');
  }, []);

  const filteredAndSortedOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = myOrders.filter((ord) => {
      const normOrderSt = getNormalizedOrderStatus(ord.status);
      if (orderStatusFilter !== 'ALL' && normOrderSt !== orderStatusFilter) return false;

      const payKey = getPaymentStatusKey(ord);
      if (paymentStatusFilter !== 'ALL') {
        if (paymentStatusFilter === 'UNPAID_OR_PENDING') {
          if (payKey !== 'UNPAID' && payKey !== 'PENDING') return false;
        } else if (payKey !== paymentStatusFilter) {
          return false;
        }
      }

      if (methodFilter !== 'ALL') {
        const bucket = getMethodBucket(ord.paymentMethod || ord.paymentModeSelection);
        if (bucket !== methodFilter) return false;
      }

      if (docFilter === 'INVOICED' && !ord.hasErpInvoice) return false;
      if (docFilter === 'PAYMENT_RECEIPT' && !(isOrderPaid(ord) && ord.source !== 'ERP')) return false;

      if (q) {
        const stDisplay = getOrderStatusDisplay(ord);
        const methodLbl = formatMethodLabel(ord.paymentMethod || ord.paymentModeSelection);
        const dateStr = formatDateShort(ord.createdAt);
        const itemNames = (ord.items || []).map((it) => `${it.productCode || ''} ${it.productName || ''}`).join(' ');
        const haystack = [
          ord.orderNumber,
          dateStr,
          ord.createdAt,
          stDisplay.label,
          stDisplay.fullLabel,
          ord.status,
          payKey,
          ord.paymentStatus,
          methodLbl,
          ord.paymentMethod,
          ord.paymentModeSelection,
          ord.paymentReference,
          ord.grandTotal,
          itemNames
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'orderNumber') {
        return String(a.orderNumber || '').localeCompare(String(b.orderNumber || '')) * mult;
      }
      if (sortBy === 'createdAt') {
        return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * mult;
      }
      if (sortBy === 'orderStatus') {
        return getOrderStatusDisplay(a).label.localeCompare(getOrderStatusDisplay(b).label) * mult;
      }
      if (sortBy === 'paymentStatus') {
        return getPaymentStatusKey(a).localeCompare(getPaymentStatusKey(b)) * mult;
      }
      if (sortBy === 'method') {
        return formatMethodLabel(a.paymentMethod || a.paymentModeSelection)
          .localeCompare(formatMethodLabel(b.paymentMethod || b.paymentModeSelection)) * mult;
      }
      if (sortBy === 'total') {
        return (getOrderAmounts(a).total - getOrderAmounts(b).total) * mult;
      }
      if (sortBy === 'paid') {
        return (getOrderAmounts(a).paid - getOrderAmounts(b).paid) * mult;
      }
      if (sortBy === 'pending') {
        return (getOrderAmounts(a).pending - getOrderAmounts(b).pending) * mult;
      }
      return 0;
    });
  }, [myOrders, searchQuery, orderStatusFilter, paymentStatusFilter, methodFilter, docFilter, sortBy, sortDir]);

  const cfConfigured = Boolean(paymentConfig?.cashfree?.configured);

  return (
    <div className="flex-1 w-full space-y-2.5">
      {/* Compact Branded Header Banner */}
      <div className="rounded-xl bg-gradient-to-r from-[#064635] via-[#0B5D47] to-[#114B5F] dark:from-[#042F24] dark:via-[#083D30] dark:to-[#0C3544] text-white px-3.5 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-white/15 backdrop-blur-xs flex items-center justify-center shrink-0 border border-white/15">
            <CreditCard className="w-4 h-4 text-emerald-200" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[14px] sm:text-[15px] font-black tracking-tight leading-tight">
                Payments &amp; Invoices
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 text-[9px] font-bold text-emerald-100 border border-white/15">
                <ShieldCheck className="w-2.5 h-2.5 text-emerald-300" />
                {cfConfigured ? `Cashfree ${paymentConfig?.cashfree?.env || 'ACTIVE'} • ₹0 Fee` : 'COD & Bank Transfer Active'}
              </span>
            </div>
            <p className="text-[10px] text-emerald-100/85 truncate mt-0.5">
              Order payment ledger, verified Payment Receipts, and official Tax Invoices (once invoiced).
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleRefresh}
          disabled={refreshing}
          className="h-7 px-2.5 text-[10px] font-bold bg-white/10 hover:bg-white/20 text-white border-white/25 hover:border-white/40 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3 h-3 mr-1 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="rounded-xl bg-emerald-600 dark:bg-emerald-800 text-white px-3 py-2 shadow-xs">
          <div className="text-[9.5px] text-white/85 font-semibold uppercase tracking-wide">Total Paid</div>
          <div className="text-[16px] sm:text-[17px] font-black font-mono mt-0.5 leading-tight truncate">
            {fmtINR(paymentSummary.totalPaid)}
          </div>
          <div className="text-[9px] text-emerald-100/85 mt-0.5">
            {paymentSummary.paidOrdersCount} order(s) paid &amp; locked
          </div>
        </div>
        <div className="rounded-xl bg-[#C95C6E] dark:bg-[#8E3A49] text-white px-3 py-2 shadow-xs">
          <div className="text-[9.5px] text-white/85 font-semibold uppercase tracking-wide">Pending Balance</div>
          <div className="text-[16px] sm:text-[17px] font-black font-mono mt-0.5 leading-tight truncate">
            {fmtINR(paymentSummary.totalPending)}
          </div>
          <div className="text-[9px] text-rose-100/85 mt-0.5">
            Outstanding across active orders
          </div>
        </div>
        <div className="rounded-xl bg-[#466EA5] dark:bg-[#2F4E7C] text-white px-3 py-2 shadow-xs">
          <div className="text-[9.5px] text-white/85 font-semibold uppercase tracking-wide">Total Order Value</div>
          <div className="text-[16px] sm:text-[17px] font-black font-mono mt-0.5 leading-tight truncate">
            {fmtINR(paymentSummary.totalOrderValue)}
          </div>
          <div className="text-[9px] text-sky-100/85 mt-0.5">
            {paymentSummary.activeCount} active order(s)
          </div>
        </div>
        <div className="rounded-xl bg-indigo-600 dark:bg-indigo-800 text-white px-3 py-2 shadow-xs">
          <div className="text-[9.5px] text-white/85 font-semibold uppercase tracking-wide">Tax Invoices Ready</div>
          <div className="text-[16px] sm:text-[17px] font-black font-mono mt-0.5 leading-tight">
            {paymentSummary.invoicedCount}
          </div>
          <div className="text-[9px] text-indigo-100/85 mt-0.5">
            Available for download
          </div>
        </div>
      </div>

      {/* Zero-fee policy strip */}
      <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/80 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-emerald-900 dark:text-emerald-200">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          Pay by UPI, QR, debit card, credit card or net banking with zero extra payment charges. Paid statuses are permanently locked.
        </span>
        <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
          <Lock className="w-2.5 h-2.5" /> Tax Invoice unlocks only after billing invoice generation
        </span>
      </div>

      {/* Search & Multi-Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 p-2 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Order ID, status, payment method, Ref / UTR, product..."
              className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="hidden sm:inline-flex items-center gap-1 text-[9.5px] font-bold uppercase text-slate-400 pr-0.5">
              <Filter className="w-3 h-3" /> Filters
            </span>
            <select
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              aria-label="Filter by order status"
            >
              <option value="ALL">All Order Statuses</option>
              <option value="ORDER_PLACED">Order Placed</option>
              <option value="ORDER_RECEIVED">Order Received</option>
              <option value="ON_PRODUCTION">On Production</option>
              <option value="WAITING_FOR_DISPATCH">Waiting for Dispatch</option>
              <option value="COURIER_SCHEDULED">Courier Assigned</option>
              <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
              <option value="DELIVERED">Delivered</option>
              <option value="CANCELLED">Cancelled</option>
            </select>

            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              aria-label="Filter by payment status"
            >
              <option value="ALL">All Payment Status</option>
              <option value="PAID">Paid (Locked)</option>
              <option value="PARTIAL">Partial</option>
              <option value="UNPAID_OR_PENDING">Unpaid / Pending</option>
            </select>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              aria-label="Filter by payment method"
            >
              <option value="ALL">All Methods</option>
              <option value="CASHFREE_ONLINE">Cashfree Online</option>
              <option value="COD">Cash on Delivery</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </select>

            <select
              value={docFilter}
              onChange={(e) => setDocFilter(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 cursor-pointer"
              aria-label="Filter by document availability"
            >
              <option value="ALL">All Documents</option>
              <option value="INVOICED">Tax Invoice Ready</option>
              <option value="PAYMENT_RECEIPT">Payment Invoice Ready</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-8 px-2.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[10px] font-bold hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}

            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 px-1 whitespace-nowrap">
              {filteredAndSortedOrders.length} of {myOrders.length}
            </span>
          </div>
        </div>
      </div>

      {/* Orders Payment Ledger (Sortable Desktop Table + Responsive Mobile Cards) */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
        <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Receipt className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white">
              Order Payment Ledger
            </h3>
          </div>
          <span className="text-[9.5px] text-slate-500 dark:text-slate-400">
            Click column headings to sort • Paid orders are permanently locked
          </span>
        </div>

        {ordersLoading && myOrders.length === 0 ? (
          <div className="py-10 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
            Loading payment ledger...
          </div>
        ) : filteredAndSortedOrders.length === 0 ? (
          <div className="py-10 px-4 text-center space-y-2">
            <AlertCircle className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {myOrders.length === 0 ? 'No orders found yet' : 'No matching orders for selected filters'}
            </div>
            {hasActiveFilters && (
              <Button size="sm" variant="outline" onClick={clearFilters} className="h-7 text-[10px] cursor-pointer">
                Reset Filters
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[10.5px] border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800 text-[9px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-2 text-left font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('orderNumber')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer">
                        Customer Order ID <SortIcon active={sortBy === 'orderNumber'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-left font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('createdAt')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer">
                        Ordered Date <SortIcon active={sortBy === 'createdAt'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-left font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('orderStatus')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer">
                        Order Status <SortIcon active={sortBy === 'orderStatus'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-center font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('paymentStatus')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer">
                        Payment Status <SortIcon active={sortBy === 'paymentStatus'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-left font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('method')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer">
                        Payment Method <SortIcon active={sortBy === 'method'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-left font-bold whitespace-nowrap">Ref / UTR</th>
                    <th className="py-2 px-2 text-right font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('total')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer ml-auto">
                        Total <SortIcon active={sortBy === 'total'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('paid')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer ml-auto">
                        Paid <SortIcon active={sortBy === 'paid'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right font-bold whitespace-nowrap">
                      <button type="button" onClick={() => handleSort('pending')} className="inline-flex items-center gap-1 hover:text-indigo-600 cursor-pointer ml-auto">
                        Pending <SortIcon active={sortBy === 'pending'} dir={sortDir} />
                      </button>
                    </th>
                    <th className="py-2 px-2 text-right font-bold whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredAndSortedOrders.map((ord) => {
                    const paid = isOrderPaid(ord);
                    const payKey = getPaymentStatusKey(ord);
                    const canPay = canPayOrder(ord) && cfConfigured && allowedPaymentModes.includes('CASHFREE_ONLINE');
                    const Icon = getMethodIcon(ord.paymentMethod || ord.paymentModeSelection);
                    const stDisplay = getOrderStatusDisplay(ord);
                    const { total, paid: paidAmt, pending: pendingAmt } = getOrderAmounts(ord);
                    const showPaymentInvoice = paid && ord.source !== 'ERP';
                    const showTaxInvoice = Boolean(ord.hasErpInvoice);
                    const refText = ord.paymentReference || '';

                    return (
                      <tr
                        key={ord.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2 px-2 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                          {ord.orderNumber}
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap">
                          <div className="font-semibold text-slate-700 dark:text-slate-200 leading-tight">
                            {formatDateShort(ord.createdAt)}
                          </div>
                          <div className="text-[9px] text-slate-400 leading-tight">
                            {formatTimeShort(ord.createdAt)}
                          </div>
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[9px] font-bold ${stDisplay.cls}`} title={stDisplay.fullLabel}>
                            {stDisplay.label}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold ${
                              payKey === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : payKey === 'PARTIAL'
                                  ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                            }`}
                          >
                            {paid && <Lock className="w-2.5 h-2.5" />}
                            {payKey}
                          </span>
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap text-slate-700 dark:text-slate-200">
                          <span className="inline-flex items-center gap-1 font-semibold text-[10px]">
                            <Icon className="w-3 h-3 text-slate-400 shrink-0" />
                            {formatMethodLabel(ord.paymentMethod || ord.paymentModeSelection)}
                          </span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[9.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap max-w-[125px]">
                          {refText ? (
                            <span className="inline-flex items-center gap-1 max-w-full">
                              <span className="truncate" title={refText}>{refText}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(`ref-${ord.id}`, refText)}
                                className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer shrink-0"
                                title="Copy Ref / UTR"
                              >
                                {copiedKey === `ref-${ord.id}` ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5" />}
                              </button>
                            </span>
                          ) : '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {fmtINR(total)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {fmtINR(paidAmt)}
                        </td>
                        <td className={`py-2 px-2 text-right font-mono font-bold whitespace-nowrap ${
                          pendingAmt > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400 dark:text-slate-500'
                        }`}>
                          {fmtINR(pendingAmt)}
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1 justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelectedOrderId(ord.id)}
                              className="h-6.5 px-2 text-[9.5px] font-bold border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="View complete order & billing details"
                            >
                              <Eye className="w-3 h-3 mr-1" /> View
                            </Button>

                            {showPaymentInvoice && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={downloadingPaymentId === ord.id}
                                onClick={() => handleDownloadPaymentInvoice(ord)}
                                className="h-6.5 px-2 text-[9.5px] font-bold border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                                title="Download auto-generated Payment Invoice PDF"
                              >
                                {downloadingPaymentId === ord.id ? (
                                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                ) : (
                                  <Download className="w-3 h-3 mr-1" />
                                )}
                                Payment Invoice
                              </Button>
                            )}

                            {showTaxInvoice && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={downloadingInvoiceId === ord.id}
                                onClick={() => handleDownloadTaxInvoice(ord)}
                                className="h-6.5 px-2 text-[9.5px] font-bold border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                                title="Download official Tax Invoice PDF"
                              >
                                {downloadingInvoiceId === ord.id ? (
                                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                                ) : (
                                  <FileText className="w-3 h-3 mr-1" />
                                )}
                                Invoice
                              </Button>
                            )}

                            {canPay && (
                              <Button
                                size="sm"
                                onClick={() => openCashfreeCheckout(ord)}
                                className="h-6.5 px-2.5 text-[9.5px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                              >
                                Pay Now
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile & Small Tablet Cards */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAndSortedOrders.map((ord) => {
                const paid = isOrderPaid(ord);
                const payKey = getPaymentStatusKey(ord);
                const canPay = canPayOrder(ord) && cfConfigured && allowedPaymentModes.includes('CASHFREE_ONLINE');
                const Icon = getMethodIcon(ord.paymentMethod || ord.paymentModeSelection);
                const stDisplay = getOrderStatusDisplay(ord);
                const { total, paid: paidAmt, pending: pendingAmt } = getOrderAmounts(ord);
                const showPaymentInvoice = paid && ord.source !== 'ERP';
                const showTaxInvoice = Boolean(ord.hasErpInvoice);

                return (
                  <div key={ord.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-black text-xs text-indigo-600 dark:text-indigo-400">
                          {ord.orderNumber}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {formatDateShort(ord.createdAt)} • {formatTimeShort(ord.createdAt)}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold ${
                            payKey === 'PAID'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : payKey === 'PARTIAL'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                          }`}
                        >
                          {paid && <Lock className="w-2.5 h-2.5" />}
                          {payKey}
                        </span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[8.5px] font-bold ${stDisplay.cls}`}>
                          {stDisplay.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Icon className="w-3 h-3 text-slate-400" />
                        {formatMethodLabel(ord.paymentMethod || ord.paymentModeSelection)}
                      </span>
                      {ord.paymentReference && (
                        <span className="font-mono text-[9.5px] text-slate-500 inline-flex items-center gap-1">
                          Ref: {ord.paymentReference}
                          <button
                            type="button"
                            onClick={() => handleCopy(`mref-${ord.id}`, ord.paymentReference)}
                            className="text-slate-400 hover:text-indigo-600"
                          >
                            {copiedKey === `mref-${ord.id}` ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5" />}
                          </button>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 p-2 text-center">
                      <div>
                        <div className="text-[8.5px] uppercase text-slate-400 font-bold">Total</div>
                        <div className="text-[11px] font-mono font-black text-slate-900 dark:text-white">{fmtINR(total)}</div>
                      </div>
                      <div>
                        <div className="text-[8.5px] uppercase text-emerald-600 font-bold">Paid</div>
                        <div className="text-[11px] font-mono font-black text-emerald-600 dark:text-emerald-400">{fmtINR(paidAmt)}</div>
                      </div>
                      <div>
                        <div className="text-[8.5px] uppercase text-rose-500 font-bold">Pending</div>
                        <div className={`text-[11px] font-mono font-black ${pendingAmt > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`}>
                          {fmtINR(pendingAmt)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedOrderId(ord.id)}
                        className="h-7 px-2.5 text-[10px] font-bold flex-1 min-w-[72px]"
                      >
                        <Eye className="w-3 h-3 mr-1" /> View
                      </Button>
                      {showPaymentInvoice && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={downloadingPaymentId === ord.id}
                          onClick={() => handleDownloadPaymentInvoice(ord)}
                          className="h-7 px-2.5 text-[10px] border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-bold flex-1 min-w-[110px]"
                        >
                          {downloadingPaymentId === ord.id ? (
                            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3 mr-1" />
                          )}
                          Payment Inv
                        </Button>
                      )}
                      {showTaxInvoice && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={downloadingInvoiceId === ord.id}
                          onClick={() => handleDownloadTaxInvoice(ord)}
                          className="h-7 px-2.5 text-[10px] border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-bold flex-1 min-w-[85px]"
                        >
                          {downloadingInvoiceId === ord.id ? (
                            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                          ) : (
                            <FileText className="w-3 h-3 mr-1" />
                          )}
                          Invoice
                        </Button>
                      )}
                      {canPay && (
                        <Button
                          size="sm"
                          onClick={() => openCashfreeCheckout(ord)}
                          className="h-7 px-3 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex-1 min-w-[80px]"
                        >
                          Pay Now
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Verified Payment Attempts / Gateway Audit Log */}
      {myPayments.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-emerald-600" />
            <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white">
              Transaction History ({myPayments.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-[10.5px]">
            {myPayments.slice(0, 30).map((tx) => {
              const ok = tx.status === 'PAID';
              return (
                <div key={tx.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">{tx.orderNumber}</span>
                      <span>• {tx.methodSummary || tx.gateway}</span>
                      {ok && (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] text-emerald-700 dark:text-emerald-300 font-extrabold">
                          <CheckCircle2 className="w-3 h-3" /> Verified
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {new Date(tx.paidAt || tx.createdAt).toLocaleString('en-IN')}
                      {tx.bankReference || tx.cfPaymentId ? ` • Ref: ${tx.bankReference || tx.cfPaymentId}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-black text-slate-900 dark:text-white">
                      {fmtINR(ok ? tx.paidAmount : tx.expectedAmount)}
                    </div>
                    <div className={`text-[9.5px] font-extrabold ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {tx.status}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Rich Order & Payment Detail Modal (triggered by View button) */}
      <AnimatePresence>
        {selectedOrder && (() => {
          const paid = isOrderPaid(selectedOrder);
          const payKey = getPaymentStatusKey(selectedOrder);
          const stDisplay = getOrderStatusDisplay(selectedOrder);
          const amounts = getOrderAmounts(selectedOrder);
          const billingBreakdown = getOrderBillingBreakdown(selectedOrder);
          const tracking = selectedOrder.shipmentTracking || null;
          const trackingUrl = safeHttpUrl(tracking?.trackingUrl);
          const showPaymentInvoice = paid && selectedOrder.source !== 'ERP';
          const showTaxInvoice = Boolean(selectedOrder.hasErpInvoice);
          const canPay = canPayOrder(selectedOrder) && cfConfigured && allowedPaymentModes.includes('CASHFREE_ONLINE');
          const items = Array.isArray(selectedOrder.items) ? selectedOrder.items : [];
          const totalUnits = items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);

          return (
            <div
              className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => setSelectedOrderId(null)}
            >
              <motion.div
                initial={{ opacity: 0, y: 20, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 20, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                onClick={(e) => e.stopPropagation()}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
              >
                {/* Modal Header */}
                <div className="px-4 py-3 bg-gradient-to-r from-[#064635] via-[#0B5D47] to-[#114B5F] text-white flex items-start justify-between gap-3 shrink-0">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-[15px] tracking-tight">
                        {selectedOrder.orderNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-white/15 border border-white/20">
                        {stDisplay.fullLabel}
                      </span>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold ${
                        payKey === 'PAID' ? 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/40' : 'bg-amber-400/25 text-amber-100 border border-amber-300/40'
                      }`}>
                        {paid && <Lock className="w-2.5 h-2.5" />}
                        PAYMENT: {payKey}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] text-emerald-100/85 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        Placed: {formatDateShort(selectedOrder.createdAt)} at {formatTimeShort(selectedOrder.createdAt)}
                      </span>
                      {selectedOrder.paidAt && (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-300" />
                          Paid: {formatDateShort(selectedOrder.paidAt)} at {formatTimeShort(selectedOrder.paidAt)}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderId(null)}
                    className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer shrink-0"
                    aria-label="Close order details"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-3.5 sm:p-4 overflow-y-auto space-y-3 flex-1 min-h-0">
                  {/* Payment Quick Summary Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                      <div className="text-[9px] uppercase font-bold text-slate-400">Total Amount</div>
                      <div className="text-[12.5px] font-mono font-black text-slate-900 dark:text-white mt-0.5">
                        {fmtINR(amounts.total)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/80 px-2.5 py-2">
                      <div className="text-[9px] uppercase font-bold text-emerald-600 dark:text-emerald-400">Paid Amount</div>
                      <div className="text-[12.5px] font-mono font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                        {fmtINR(amounts.paid)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-800/80 px-2.5 py-2">
                      <div className="text-[9px] uppercase font-bold text-rose-500 dark:text-rose-400">Pending Amount</div>
                      <div className="text-[12.5px] font-mono font-black text-rose-700 dark:text-rose-300 mt-0.5">
                        {fmtINR(amounts.pending)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                      <div className="text-[9px] uppercase font-bold text-slate-400">Method</div>
                      <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 mt-0.5 truncate">
                        {formatMethodLabel(selectedOrder.paymentMethod || selectedOrder.paymentModeSelection)}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-2.5 py-2">
                      <div className="text-[9px] uppercase font-bold text-slate-400">Ref / UTR</div>
                      <div className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 mt-0.5 flex items-center gap-1">
                        <span className="truncate">{selectedOrder.paymentReference || '—'}</span>
                        {selectedOrder.paymentReference && (
                          <button
                            type="button"
                            onClick={() => handleCopy(`modal-ref-${selectedOrder.id}`, selectedOrder.paymentReference)}
                            className="text-slate-400 hover:text-indigo-600 cursor-pointer shrink-0"
                          >
                            {copiedKey === `modal-ref-${selectedOrder.id}` ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Lifecycle Timeline */}
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Order Progress Timeline
                    </div>
                    <OrderLifecycleTimeline order={selectedOrder} variant="full" />
                  </div>

                  {/* Courier / Shipping Info (when assigned) */}
                  {(tracking?.courierCompany || tracking?.awbNumber || selectedOrder.transporterName || selectedOrder.lrNo) && (
                    <div className="rounded-xl border border-cyan-200/80 dark:border-cyan-800/70 bg-cyan-50/50 dark:bg-cyan-950/25 p-3">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold text-cyan-800 dark:text-cyan-200">
                          <Truck className="w-3.5 h-3.5" />
                          Dispatch &amp; Courier Details
                        </div>
                        {trackingUrl && (
                          <a
                            href={trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-cyan-700 dark:text-cyan-300 hover:underline"
                          >
                            Track on Courier Site <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                        <div>
                          <div className="text-slate-400 text-[9px] font-semibold">Courier / Transporter</div>
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {tracking?.courierCompany || selectedOrder.transporterName || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[9px] font-semibold">AWB / LR No.</div>
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-100">
                            {tracking?.awbNumber || selectedOrder.lrNo || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[9px] font-semibold">Dispatch Mode</div>
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {tracking?.shippingMethod || selectedOrder.deliveryMode || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[9px] font-semibold">Expected Delivery</div>
                          <div className="font-bold text-slate-800 dark:text-slate-100">
                            {formatDateOnly(tracking?.expectedDeliveryDate || selectedOrder.expectedDeliveryDate)}
                          </div>
                        </div>
                        {selectedOrder.vehicleNo && (
                          <div>
                            <div className="text-slate-400 text-[9px] font-semibold">Vehicle No.</div>
                            <div className="font-mono font-bold text-slate-800 dark:text-slate-100">{selectedOrder.vehicleNo}</div>
                          </div>
                        )}
                        {tracking?.consignmentId && (
                          <div>
                            <div className="text-slate-400 text-[9px] font-semibold">Consignment ID</div>
                            <div className="font-mono font-bold text-slate-800 dark:text-slate-100">{tracking.consignmentId}</div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Addresses */}
                  {(selectedOrder.billToAddress || selectedOrder.deliveryAddress) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-2.5">
                        <div className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                          <MapPin className="w-3 h-3 text-indigo-500" /> Billed To
                        </div>
                        <p className="text-[10.5px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                          {selectedOrder.billToAddress || selectedOrder.deliveryAddress}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-2.5">
                        <div className="inline-flex items-center gap-1 text-[9.5px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                          <Truck className="w-3 h-3 text-emerald-500" /> Delivered To
                        </div>
                        <p className="text-[10.5px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                          {selectedOrder.deliveryAddress || selectedOrder.billToAddress}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Ordered Items */}
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[10.5px] font-extrabold text-slate-800 dark:text-slate-100">
                        <Package className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        Ordered Items ({items.length})
                      </span>
                      <span className="text-[9.5px] font-bold text-slate-500">
                        {totalUnits} total unit(s)
                      </span>
                    </div>

                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-[10.5px]">
                        <thead className="bg-slate-50/70 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 text-[9px] uppercase text-slate-500">
                          <tr>
                            <th className="py-1.5 px-2.5 text-center w-8">#</th>
                            <th className="py-1.5 px-2.5 text-left">SKU / Product</th>
                            <th className="py-1.5 px-2.5 text-center">Qty</th>
                            <th className="py-1.5 px-2.5 text-right">Rate</th>
                            <th className="py-1.5 px-2.5 text-right">Taxable</th>
                            <th className="py-1.5 px-2.5 text-right">GST</th>
                            <th className="py-1.5 px-2.5 text-right">Line Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {items.map((it, idx) => (
                            <tr key={it.id || idx}>
                              <td className="py-1.5 px-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                              <td className="py-1.5 px-2.5">
                                <div className="font-bold text-slate-900 dark:text-slate-100">
                                  {it.productCode ? (
                                    <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">{it.productCode}</span>
                                  ) : null}
                                  {it.productName}
                                </div>
                              </td>
                              <td className="py-1.5 px-2.5 text-center font-mono font-bold whitespace-nowrap">
                                {it.quantity} <span className="text-[9px] text-slate-400 font-normal">{it.uomName || 'PCS'}</span>
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap">{fmtINR(it.unitPrice)}</td>
                              <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap">{fmtINR(it.taxableAmount)}</td>
                              <td className="py-1.5 px-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                                {fmtINR(it.gstAmount)} <span className="text-[9px]">({Number(it.gstRate || 0)}%)</span>
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                {fmtINR(it.lineTotal)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                      {items.map((it, idx) => (
                        <div key={it.id || idx} className="p-2.5 space-y-1 text-[10.5px]">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {it.productCode && (
                              <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1">{it.productCode}</span>
                            )}
                            {it.productName}
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono">
                            <span>{it.quantity} {it.uomName || 'PCS'} × {fmtINR(it.unitPrice)}</span>
                            <span className="font-black text-slate-900 dark:text-white">{fmtINR(it.lineTotal)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Bill Summary Breakdown */}
                  <CustomerPortalBillingBreakdown
                    breakdown={billingBreakdown}
                    subtitle="Bill Summary"
                    labelGrandTotal="Grand Total"
                  />

                  {selectedOrder.adminQuotationNote && (
                    <div className="rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[10.5px] text-amber-900 dark:text-amber-200">
                      <span className="font-extrabold">Note: </span>{selectedOrder.adminQuotationNote}
                    </div>
                  )}
                </div>

                {/* Modal Footer */}
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {showPaymentInvoice && (
                      <Button
                        size="sm"
                        disabled={downloadingPaymentId === selectedOrder.id}
                        onClick={() => handleDownloadPaymentInvoice(selectedOrder)}
                        className="h-7.5 px-3 text-[10.5px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                      >
                        {downloadingPaymentId === selectedOrder.id ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5 mr-1" />
                        )}
                        Download Payment Invoice
                      </Button>
                    )}
                    {showTaxInvoice && (
                      <Button
                        size="sm"
                        disabled={downloadingInvoiceId === selectedOrder.id}
                        onClick={() => handleDownloadTaxInvoice(selectedOrder)}
                        className="h-7.5 px-3 text-[10.5px] bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                      >
                        {downloadingInvoiceId === selectedOrder.id ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 mr-1" />
                        )}
                        Download Tax Invoice
                      </Button>
                    )}
                    {canPay && (
                      <Button
                        size="sm"
                        onClick={() => {
                          const target = selectedOrder;
                          setSelectedOrderId(null);
                          openCashfreeCheckout(target);
                        }}
                        className="h-7.5 px-3 text-[10.5px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                      >
                        Pay Now
                      </Button>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedOrderId(null)}
                    className="h-7.5 px-3 text-[10.5px] font-bold cursor-pointer"
                  >
                    Close
                  </Button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>
    </div>
  );
}
