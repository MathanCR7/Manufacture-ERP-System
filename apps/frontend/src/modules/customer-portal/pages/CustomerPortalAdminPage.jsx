import { useState, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import {
  ShoppingBag, Users, Plus, Search, Copy, Check, RefreshCw,
  CheckCircle2, Truck, Key, Link as LinkIcon,
  AlertTriangle,
  X, Lock, Download,
  ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@/components/ui/table';
import DashboardBackButton from '@/components/ui/DashboardBackButton';
import Swal from 'sweetalert2';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';
import PortalOrderSummaryModal from '@/modules/customer-portal/components/PortalOrderSummaryModal';

const DELIVERY_MODES = [
  'Road Transport',
  'Rail Cargo',
  'Air Cargo',
  'Express Courier',
  'Customer Self-Pickup'
];

const STATUS_BADGE = {
  ORDER_PLACED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  REQUESTED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  QUOTATION_SENT: { label: 'Quotation Sent', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  QUOTATION_ACCEPTED: { label: 'Accepted', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' },
  QUOTATION_REJECTED: { label: 'Rejected', cls: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  ORDER_RECEIVED: { label: 'Order Received', cls: 'bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800' },
  WAITING_FOR_DISPATCH: { label: 'Waiting Dispatch', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  ON_PRODUCTION: { label: 'On Production', cls: 'bg-orange-50 text-orange-700 border-orange-200/80 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800' },
  SALES_ORDER_RAISED: { label: 'SO Raised', cls: 'bg-purple-50 text-purple-700 border-purple-200/80 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800' },
  COURIER_SCHEDULED: { label: 'Courier Assigned', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  DISPATCHED: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  DELIVERED: { label: 'Delivered', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  INVOICED: { label: 'Invoiced', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400' }
};

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

const PAYMENT_BADGE = {
  PAID: { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700' },
  SUCCESS: { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700' },
  PARTIAL: { label: 'Partial', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  PENDING: { label: 'Pending', cls: 'bg-sky-50 text-sky-700 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  FAILED: { label: 'Failed', cls: 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  UNPAID: { label: 'Unpaid', cls: 'bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' }
};

const fmtINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtDateTimeIST = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  }).toLowerCase();
  return `${datePart}, ${timePart}`;
};

const fmtShortDateIST = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
};

const getStageProgress = (status) => {
  const s = String(status || '').toUpperCase();
  if (['CANCELLED', 'QUOTATION_REJECTED'].includes(s)) return { rank: 0, barCls: 'bg-rose-400 dark:bg-rose-600' };
  if (['ORDER_PLACED', 'REQUESTED', 'QUOTATION_SENT', 'QUOTATION_ACCEPTED'].includes(s)) return { rank: 1, barCls: 'bg-indigo-600 dark:bg-indigo-400' };
  if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(s)) return { rank: 2, barCls: 'bg-indigo-600 dark:bg-indigo-400' };
  if (s === 'ON_PRODUCTION') return { rank: 3, barCls: 'bg-orange-500 dark:bg-orange-400' };
  if (['WAITING_FOR_DISPATCH', 'INVOICED'].includes(s)) return { rank: 3, barCls: 'bg-emerald-600 dark:bg-emerald-400' };
  if (['COURIER_SCHEDULED', 'OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) return { rank: 4, barCls: 'bg-sky-600 dark:bg-sky-400' };
  if (s === 'DELIVERED') return { rank: 5, barCls: 'bg-emerald-600 dark:bg-emerald-400' };
  return { rank: 1, barCls: 'bg-indigo-600 dark:bg-indigo-400' };
};

const STAGE_SORT_RANK = {
  CANCELLED: 0,
  QUOTATION_REJECTED: 0,
  ORDER_PLACED: 1,
  REQUESTED: 1,
  QUOTATION_SENT: 2,
  QUOTATION_ACCEPTED: 3,
  ORDER_RECEIVED: 4,
  SALES_ORDER_RAISED: 5,
  ON_PRODUCTION: 6,
  WAITING_FOR_DISPATCH: 7,
  INVOICED: 8,
  COURIER_SCHEDULED: 9,
  OUT_FOR_DELIVERY: 10,
  DISPATCHED: 10,
  DELIVERED: 11
};

function getOrderStockSummary(order) {
  const items = Array.isArray(order?.items) ? order.items : [];
  const usedByProd = new Map();
  let shortCount = 0;
  let totalQty = 0;
  let hasTrackedProducts = false;
  const uoms = new Set();

  items.forEach((it, idx) => {
    const qty = Math.max(0, Number(it.quantity || 0));
    totalQty += qty;
    const uom = String(it.uomName || 'pcs').trim().toLowerCase();
    if (uom) uoms.add(uom);
    if (!it.product) return;
    hasTrackedProducts = true;
    const totalStock = Math.max(0, Number(it.product.currentStock ?? 0));
    const key = it.productId || it.id || `line-${idx}`;
    const prevUsed = usedByProd.get(key) || 0;
    const available = Math.max(0, totalStock - prevUsed);
    usedByProd.set(key, prevUsed + qty);
    if (Number((qty - available).toFixed(3)) > 0) {
      shortCount += 1;
    }
  });

  const formattedQty = Number.isInteger(totalQty)
    ? String(totalQty)
    : String(Number(totalQty.toFixed(3)));
  const unitLabel = uoms.size === 1 ? [...uoms][0] : 'units';

  return {
    itemCount: items.length,
    totalQty,
    formattedQty,
    unitLabel,
    shortCount,
    hasTrackedProducts
  };
}

function getOrderPaidTimestamp(order) {
  if (!order) return null;
  const rawPay = String(order.paymentStatus || '').toUpperCase();
  const isPaid = Boolean(order.paymentLocked) || ['PAID', 'SUCCESS'].includes(rawPay);
  if (!isPaid) return null;
  return order.paidAt || order.paymentMeta?.verifiedAt || null;
}

function getOrderDispatchInfo(order) {
  const dateVal = order?.shipmentTracking?.expectedDeliveryDate || order?.expectedDeliveryDate || order?.requestedDeliveryDate || null;
  const transporter = order?.shipmentTracking?.courierCompany || order?.transporterName || '';
  const vehicle = order?.vehicleNo || '';
  return {
    dateVal,
    dateText: dateVal ? fmtShortDateIST(dateVal) : 'Date not set',
    transporterText: transporter || 'No transporter',
    vehicleText: vehicle || 'No vehicle'
  };
}

function StageProgressBar({ status }) {
  const { rank, barCls } = getStageProgress(status);
  return (
    <div className="flex items-center gap-1 mt-1.5 w-[80px]" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((seg) => (
        <span
          key={seg}
          className={`h-[4px] flex-1 rounded-full transition-colors ${
            seg <= rank ? barCls : 'bg-slate-200 dark:bg-slate-700'
          }`}
        />
      ))}
    </div>
  );
}

function SortIcon({ active, dir }) {
  if (!active) {
    return <ArrowUpDown className="w-3 h-3 text-slate-400/90 inline-block ml-1 shrink-0" />;
  }
  return dir === 'asc'
    ? <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 inline-block ml-1 shrink-0" />
    : <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 inline-block ml-1 shrink-0" />;
}

export default function CustomerPortalAdminPage({ defaultTab = 'orders' }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const activeTab = location.pathname.includes('/accounts') ? 'accounts' : (location.pathname === '/customer-portal-admin' ? 'orders' : defaultTab);
  const setActiveTab = (tab) => {
    navigate(tab === 'accounts' ? '/customer-portal-admin/accounts' : '/customer-portal-admin');
  };
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [stockFilter, setStockFilter] = useState('ALL'); // 'ALL' | 'IN_STOCK' | 'SHORTAGE'
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('order'); // 'order' | 'customer' | 'stock' | 'amount' | 'stage' | 'payment' | 'dispatch'
  const [sortDir, setSortDir] = useState('desc');
  const [accountSearch, setAccountSearch] = useState('');
  const [copiedId, setCopiedId] = useState('');

  // Modals State
  const [viewingOrder, setViewingOrder] = useState(null);

  const [deliveryOrder, setDeliveryOrder] = useState(null);
  const [deliveryForm, setDeliveryForm] = useState({
    status: 'OUT_FOR_DELIVERY',
    expectedDeliveryDate: '',
    deliveryMode: 'Road Transport',
    transporterName: '',
    vehicleNo: '',
    lrNo: '',
    ewayBillNo: '',
    allocatedLotNo: ''
  });

  const [paymentOrder, setPaymentOrder] = useState(null);
  const [paymentAudit, setPaymentAudit] = useState({ payments: [], events: [], loading: false });
  const [paymentForm, setPaymentForm] = useState({
    paymentStatus: 'PAID',
    paidAmount: '',
    paymentMethod: 'UPI',
    paymentChannel: 'UPI',
    paymentReference: '',
    bankStatementConfirmed: false,
    note: ''
  });

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountForm, setAccountForm] = useState({
    mode: 'existing', // 'existing' | 'new'
    customerId: '',
    username: '',
    password: '',
    regenerateLink: false,
    customerData: {
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      gstin: '',
      customerType: 'RETAIL'
    }
  });

  // Important-Decision Confirmation Dialog State
  const [confirmState, setConfirmState] = useState(null);

  // Queries — fetch full order list so 5 KPI cards always reflect live global totals
  const { data: ordersRes, isLoading: ordersLoading, isFetching: ordersFetching, refetch: refetchOrders } = useQuery({
    queryKey: ['cp-admin-orders'],
    queryFn: () =>
      api.get('/customer-portal/admin/orders').then((r) => r.data)
  });

  const { data: accountsRes, isLoading: accountsLoading, isFetching: accountsFetching, refetch: refetchAccounts } = useQuery({
    queryKey: ['cp-admin-accounts'],
    queryFn: () => api.get('/customer-portal/admin/accounts').then((r) => r.data)
  });

  const orders = useMemo(() => ordersRes?.orders || [], [ordersRes]);
  const cashfreeInfo = ordersRes?.cashfree || accountsRes?.cashfree || { configured: false, env: 'SANDBOX' };
  const accounts = useMemo(() => accountsRes?.accounts || [], [accountsRes]);
  const isSandboxMode = String(cashfreeInfo.env || '').toUpperCase() !== 'PRODUCTION' || !cashfreeInfo.configured;

  const enrichedOrders = useMemo(
    () =>
      orders.map((o) => ({
        order: o,
        stock: getOrderStockSummary(o),
        dispatch: getOrderDispatchInfo(o),
        paidAt: getOrderPaidTimestamp(o)
      })),
    [orders]
  );

  const globalStats = useMemo(() => {
    let orderPlaced = 0;
    let waitingDispatch = 0;
    let onProduction = 0;
    let outForDelivery = 0;
    let collected = 0;
    let unpaid = 0;

    orders.forEach((o) => {
      const st = String(o.status || '').toUpperCase();
      if (['ORDER_PLACED', 'REQUESTED'].includes(st)) orderPlaced += 1;
      else if (st === 'WAITING_FOR_DISPATCH') waitingDispatch += 1;
      else if (st === 'ON_PRODUCTION') onProduction += 1;
      else if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(st)) outForDelivery += 1;

      if (!['CANCELLED', 'QUOTATION_REJECTED'].includes(st)) {
        const gt = Number(o.grandTotal || 0);
        const rawPay = String(o.paymentStatus || '').toUpperCase();
        const isPaid = Boolean(o.paymentLocked) || ['PAID', 'SUCCESS'].includes(rawPay);
        const paidAmt = isPaid ? Number(o.paidAmount || gt) : Number(o.paidAmount || 0);
        collected += paidAmt;
        unpaid += Math.max(0, gt - paidAmt);
      }
    });

    return {
      totalOrders: orders.length,
      orderPlaced,
      waitingDispatch,
      onProduction,
      outForDelivery,
      collected: Number(collected.toFixed(2)),
      unpaid: Number(unpaid.toFixed(2))
    };
  }, [orders]);

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'customer' ? 'asc' : 'desc');
    }
  };

  const clearOrderFilters = () => {
    setSearchTerm('');
    setStatusFilter('ALL');
    setPaymentFilter('ALL');
    setStockFilter('ALL');
  };

  const filteredOrders = useMemo(() => {
    const byDropdowns = enrichedOrders.filter(({ order: o, stock }) => {
      if (statusFilter !== 'ALL') {
        const st = String(o.status || '').toUpperCase();
        if (statusFilter === 'ORDER_PLACED') {
          if (!['ORDER_PLACED', 'REQUESTED'].includes(st)) return false;
        } else if (statusFilter === 'OUT_FOR_DELIVERY') {
          if (!['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(st)) return false;
        } else if (st !== statusFilter) {
          return false;
        }
      }

      if (paymentFilter !== 'ALL') {
        const rawPay = String(o.paymentStatus || 'UNPAID').toUpperCase();
        const isPaid = Boolean(o.paymentLocked) || ['PAID', 'SUCCESS'].includes(rawPay);
        if (paymentFilter === 'PAID') {
          if (!isPaid) return false;
        } else if (rawPay !== paymentFilter) {
          return false;
        }
      }

      if (stockFilter === 'IN_STOCK' && stock.shortCount > 0) return false;
      if (stockFilter === 'SHORTAGE' && stock.shortCount === 0) return false;
      return true;
    });

    const searched = searchTerm.trim()
      ? fuzzyFilterAndSort(byDropdowns, searchTerm, ({ order: o }) => [
          o.orderNumber,
          o.customer?.name,
          o.customer?.phone,
          o.portalAccount?.username,
          o.paymentReference,
          o.vehicleNo,
          o.lrNo,
          o.shipmentTracking?.awbNumber,
          o.shipmentTracking?.courierCompany
        ])
      : byDropdowns;

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...searched].sort((a, b) => {
      if (sortBy === 'customer') {
        return String(a.order.customer?.name || '').localeCompare(String(b.order.customer?.name || '')) * factor;
      }
      if (sortBy === 'stock') {
        const diff = a.stock.shortCount - b.stock.shortCount;
        return (diff !== 0 ? diff : a.stock.totalQty - b.stock.totalQty) * factor;
      }
      if (sortBy === 'amount') {
        return (Number(a.order.grandTotal || 0) - Number(b.order.grandTotal || 0)) * factor;
      }
      if (sortBy === 'stage') {
        return ((STAGE_SORT_RANK[a.order.status] ?? 0) - (STAGE_SORT_RANK[b.order.status] ?? 0)) * factor;
      }
      if (sortBy === 'payment') {
        const aPaid = Boolean(a.order.paymentLocked) || ['PAID', 'SUCCESS'].includes(String(a.order.paymentStatus || '').toUpperCase());
        const bPaid = Boolean(b.order.paymentLocked) || ['PAID', 'SUCCESS'].includes(String(b.order.paymentStatus || '').toUpperCase());
        const statusCmp = Number(aPaid) - Number(bPaid);
        if (statusCmp !== 0) return statusCmp * factor;
        const aTs = a.paidAt ? new Date(a.paidAt).getTime() : 0;
        const bTs = b.paidAt ? new Date(b.paidAt).getTime() : 0;
        return (aTs - bTs) * factor;
      }
      if (sortBy === 'dispatch') {
        const aTs = a.dispatch.dateVal ? new Date(a.dispatch.dateVal).getTime() : 0;
        const bTs = b.dispatch.dateVal ? new Date(b.dispatch.dateVal).getTime() : 0;
        return (aTs - bTs) * factor;
      }
      // Default: Order (createdAt)
      const aTs = a.order.createdAt ? new Date(a.order.createdAt).getTime() : 0;
      const bTs = b.order.createdAt ? new Date(b.order.createdAt).getTime() : 0;
      return (aTs - bTs) * factor;
    });
  }, [enrichedOrders, statusFilter, paymentFilter, stockFilter, searchTerm, sortBy, sortDir]);

  const filteredAccounts = useMemo(() => {
    if (!accountSearch.trim()) return accounts;
    return fuzzyFilterAndSort(accounts, accountSearch, (a) => [
      a.name,
      a.phone,
      a.email,
      a.portalAccount?.username,
    ]);
  }, [accounts, accountSearch]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['cp-admin-orders'] });
    queryClient.invalidateQueries({ queryKey: ['cp-admin-accounts'] });
    queryClient.invalidateQueries({ queryKey: ['cp-pending-alerts'] });
  };

  // Mutations
  const updateStatusMut = useMutation({
    mutationFn: ({ id, ...payload }) => api.patch(`/customer-portal/admin/orders/${id}/status`, payload),
    onSuccess: (_res, vars) => {
      invalidateAll();
      setConfirmState(null);
      setDeliveryOrder(null);
      Swal.fire({
        icon: 'success',
        title: vars.status === 'DELIVERED' ? 'Marked as Delivered!' : (vars.status === 'OUT_FOR_DELIVERY' ? 'Marked Out for Delivery!' : 'Status Updated'),
        timer: 1800,
        showConfirmButton: false
      });
    },
    onError: (err) => {
      setConfirmState(null);
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const manualPaymentMut = useMutation({
    mutationFn: ({ id, payload }) => api.patch(`/customer-portal/admin/orders/${id}/manual-payment`, payload),
    onSuccess: () => {
      invalidateAll();
      setPaymentOrder(null);
      setConfirmState(null);
      Swal.fire({ icon: 'success', title: 'Payment Status Updated', timer: 1800, showConfirmButton: false });
    },
    onError: (err) => {
      setConfirmState(null);
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const saveAccountMut = useMutation({
    mutationFn: (payload) => api.post('/customer-portal/admin/accounts', payload),
    onSuccess: (res) => {
      invalidateAll();
      setAccountModalOpen(false);
      const data = res.data;
      Swal.fire({
        icon: 'success',
        title: 'Customer Portal Access Ready',
        html: `<div style="text-align:left;font-size:12px;line-height:1.5">
          <p><strong>Customer:</strong> ${data.customerName}</p>
          <p><strong>Username:</strong> <code>${data.username}</code></p>
          <p><strong>Auto-Login Link:</strong><br/><a href="${data.loginUrl}" target="_blank" style="color:#4f46e5;word-break:break-all">${data.loginUrl}</a></p>
        </div>`
      });
    },
    onError: (err) => {
      Swal.fire({ icon: 'error', title: 'Failed', text: err.response?.data?.error || err.message });
    }
  });

  const toggleAccountMut = useMutation({
    mutationFn: ({ id, regenerateLink }) => api.patch(`/customer-portal/admin/accounts/${id}/toggle`, { regenerateLink }),
    onSuccess: () => invalidateAll()
  });

  const handleCopy = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const downloadPaymentInvoicePdf = async (order) => {
    if (!order?.id) return;
    try {
      const res = await api.get(`/customer-portal/admin/orders/${order.id}/payment-invoice/pdf`, {
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = order.paymentInvoice?.filename || `${order.orderNumber}-payment-invoice.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    } catch (err) {
      let msg = err.response?.data?.error || err.message || 'Unable to download Payment Invoice PDF.';
      if (err.response?.data instanceof Blob) {
        try {
          const parsed = JSON.parse(await err.response.data.text());
          if (parsed?.error) msg = parsed.error;
        } catch {
          // ignore
        }
      }
      Swal.fire({ icon: 'error', title: 'Download Failed', text: msg });
    }
  };

  const openDeliveryModal = (order, defaultStatus = 'OUT_FOR_DELIVERY') => {
    setDeliveryOrder(order);
    setDeliveryForm({
      status: defaultStatus,
      expectedDeliveryDate: toDateInput(order.expectedDeliveryDate || order.requestedDeliveryDate),
      deliveryMode: order.deliveryMode || 'Road Transport',
      transporterName: order.transporterName || '',
      vehicleNo: order.vehicleNo || '',
      lrNo: order.lrNo || '',
      ewayBillNo: order.ewayBillNo || '',
      allocatedLotNo: order.allocatedLotNo || ''
    });
  };

  const openManualPaymentModal = async (order) => {
    const alreadyPaid = Boolean(order.paymentLocked) || ['PAID', 'SUCCESS'].includes(order.paymentStatus);
    setPaymentOrder(order);
    setPaymentForm({
      paymentStatus: alreadyPaid ? 'PAID' : 'PAID',
      paidAmount: String(Number(alreadyPaid ? (order.paidAmount || order.grandTotal || 0) : (order.grandTotal || 0))),
      paymentMethod: order.paymentMethod || 'UPI',
      paymentChannel: order.paymentChannel || (order.paymentModeSelection === 'COD' ? 'COD' : (order.paymentModeSelection === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'UPI')),
      paymentReference: order.paymentReference || '',
      bankStatementConfirmed: false,
      note: ''
    });
    setPaymentAudit({ payments: [], events: [], loading: true });
    try {
      const res = await api.get(`/customer-portal/admin/orders/${order.id}/payments`);
      setPaymentAudit({
        payments: res.data?.payments || [],
        events: res.data?.events || [],
        loading: false
      });
    } catch {
      setPaymentAudit({ payments: [], events: [], loading: false });
    }
  };

  const openAccountModal = (existingAccountRow = null) => {
    if (existingAccountRow) {
      setAccountForm({
        mode: 'existing',
        customerId: existingAccountRow.customerId,
        username: existingAccountRow.portalAccount?.username || (existingAccountRow.phone ? `cust_${existingAccountRow.phone.slice(-6)}` : `cust_${existingAccountRow.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}`),
        password: '',
        regenerateLink: false,
        customerData: {
          name: existingAccountRow.name || '',
          contactPerson: existingAccountRow.contactPerson || '',
          phone: existingAccountRow.phone || '',
          email: existingAccountRow.email || '',
          address: existingAccountRow.address || '',
          gstin: existingAccountRow.gstin || '',
          customerType: existingAccountRow.customerType || 'RETAIL'
        }
      });
    } else {
      setAccountForm({
        mode: 'new',
        customerId: '',
        username: '',
        password: '',
        regenerateLink: false,
        customerData: {
          name: '',
          contactPerson: '',
          phone: '',
          email: '',
          address: '',
          gstin: '',
          customerType: 'RETAIL'
        }
      });
    }
    setAccountModalOpen(true);
  };

  const hasActiveFilters = Boolean(
    searchTerm.trim() || statusFilter !== 'ALL' || paymentFilter !== 'ALL' || stockFilter !== 'ALL'
  );
  const portalAccountsCount = accounts.filter((a) => a.portalAccount).length;

  return (
    <div className="w-full max-w-full overflow-x-hidden px-3 sm:px-5 py-3 space-y-3.5 text-xs">
      <DashboardBackButton />

      {/* Top Header Banner Card */}
      <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-r from-[#f3f5ff] via-[#f6f7ff] to-[#eef1ff] dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 px-4 py-4 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 shadow-[0_1px_2px_rgba(79,70,229,0.06)]">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-[22px] font-black text-slate-900 dark:text-white tracking-tight leading-tight">
            Customer Portal Orders &amp; Access
          </h1>
          <p className="text-[12.5px] sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            Logins, links, quotations, Sales Order conversion and Cashfree settlements
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/customer-portal/login', '_blank')}
            className="h-9 px-3.5 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-950 border-slate-300/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Open Customer Storefront
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { refetchOrders(); refetchAccounts(); }}
            className="h-9 px-3.5 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-950 border-slate-300/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${(ordersFetching || accountsFetching) ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => openAccountModal(null)}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-semibold shadow-xs cursor-pointer"
          >
            Add Customer Portal Access
          </Button>
        </div>
      </div>

      {/* Cashfree Sandbox Mode Warning Banner */}
      {isSandboxMode && (
        <div className="rounded-xl border border-[#F3D188] dark:border-amber-700/70 bg-[#FEF9E7] dark:bg-amber-950/35 px-4 py-2.5 text-[12.5px] text-[#7A3E00] dark:text-amber-200 leading-snug">
          <strong className="font-bold">Cashfree is in sandbox mode.</strong>{' '}
          Online payments made through it are test payments. Verify any amount against your bank before dispatch.
        </div>
      )}

      {/* 5-Card KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          {
            label: 'Order Placed',
            val: globalStats.orderPlaced,
            topBorder: 'border-t-[#B45309] dark:border-t-amber-500',
            valCls: 'text-[#B45309] dark:text-amber-400',
            filterType: 'stage',
            filterVal: 'ORDER_PLACED',
            active: activeTab === 'orders' && statusFilter === 'ORDER_PLACED'
          },
          {
            label: 'Waiting Dispatch',
            val: globalStats.waitingDispatch,
            topBorder: 'border-t-[#047857] dark:border-t-emerald-500',
            valCls: 'text-[#047857] dark:text-emerald-400',
            filterType: 'stage',
            filterVal: 'WAITING_FOR_DISPATCH',
            active: activeTab === 'orders' && statusFilter === 'WAITING_FOR_DISPATCH'
          },
          {
            label: 'On Production',
            val: globalStats.onProduction,
            topBorder: 'border-t-[#C2410C] dark:border-t-orange-500',
            valCls: 'text-[#C2410C] dark:text-orange-400',
            filterType: 'stage',
            filterVal: 'ON_PRODUCTION',
            active: activeTab === 'orders' && statusFilter === 'ON_PRODUCTION'
          },
          {
            label: 'Out for Delivery',
            val: globalStats.outForDelivery,
            topBorder: 'border-t-[#0369A1] dark:border-t-sky-500',
            valCls: 'text-[#0369A1] dark:text-sky-400',
            filterType: 'stage',
            filterVal: 'OUT_FOR_DELIVERY',
            active: activeTab === 'orders' && statusFilter === 'OUT_FOR_DELIVERY'
          }
        ].map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => {
              setActiveTab('orders');
              setPaymentFilter('ALL');
              setStatusFilter((prev) => (prev === k.filterVal ? 'ALL' : k.filterVal));
            }}
            className={`text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 border-t-[3px] ${k.topBorder} rounded-xl px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all cursor-pointer min-w-0 ${
              k.active ? 'ring-2 ring-indigo-500/40 border-indigo-300 dark:border-indigo-700' : ''
            }`}
          >
            <div className="text-[12px] font-medium text-slate-600 dark:text-slate-400 truncate">{k.label}</div>
            <div className={`text-2xl sm:text-[26px] font-black mt-1 leading-tight tabular-nums ${k.valCls}`}>{k.val}</div>
          </button>
        ))}

        {/* 5th Card: Collected Revenue */}
        <button
          type="button"
          onClick={() => {
            setActiveTab('orders');
            setStatusFilter('ALL');
            setPaymentFilter((prev) => (prev === 'PAID' ? 'ALL' : 'PAID'));
          }}
          className={`col-span-2 md:col-span-1 text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 border-t-[3px] border-t-[#4F46E5] dark:border-t-indigo-500 rounded-xl px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all cursor-pointer min-w-0 ${
            activeTab === 'orders' && paymentFilter === 'PAID' ? 'ring-2 ring-indigo-500/40 border-indigo-300 dark:border-indigo-700' : ''
          }`}
        >
          <div className="text-[12px] font-medium text-slate-600 dark:text-slate-400 truncate">
            Collected from {globalStats.totalOrders} total orders
          </div>
          <div className="text-xl sm:text-[23px] font-black mt-1 leading-tight tabular-nums text-[#4F46E5] dark:text-indigo-400 truncate">
            {fmtINR(globalStats.collected)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums truncate">
            Unpaid: {fmtINR(globalStats.unpaid)}
          </div>
        </button>
      </div>

      {/* Subtle Section Switcher (Orders vs Login Credentials & Links) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'orders'
                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Orders ({orders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className={`px-3 py-1 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'accounts'
                ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Login Credentials &amp; Links ({portalAccountsCount}/{accounts.length})</span>
          </button>
        </div>

        {activeTab === 'orders' && filteredOrders.length !== orders.length && (
          <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
            Showing <strong className="text-slate-800 dark:text-slate-200">{filteredOrders.length}</strong> of {orders.length} orders
          </div>
        )}
      </div>

      {/* TAB 1: ORDERS & QUOTATION LIFECYCLE */}
      {activeTab === 'orders' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
          {/* Search + Filters + Clear Toolbar */}
          <div className="p-3.5 sm:px-4 sm:py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search order no., customer, phone, ref"
                className="h-9 pl-8.5 text-[12.5px] rounded-lg border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="flex items-center flex-wrap sm:flex-nowrap gap-2 shrink-0">
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 px-3 text-[12.5px] font-medium rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 min-w-[165px]"
                aria-label="Filter by workflow stage"
              >
                <option value="ALL">All workflow stages</option>
                <option value="ORDER_PLACED">Order Placed</option>
                <option value="QUOTATION_SENT">Quotation Sent</option>
                <option value="QUOTATION_ACCEPTED">Accepted</option>
                <option value="ORDER_RECEIVED">Order Received</option>
                <option value="WAITING_FOR_DISPATCH">Waiting Dispatch</option>
                <option value="ON_PRODUCTION">On Production</option>
                <option value="COURIER_SCHEDULED">Courier Assigned</option>
                <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                <option value="DELIVERED">Delivered</option>
                <option value="INVOICED">Invoiced</option>
                <option value="QUOTATION_REJECTED">Rejected</option>
              </SearchableSelect>

              <SearchableSelect
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="h-9 px-3 text-[12.5px] font-medium rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 min-w-[130px]"
                aria-label="Filter by payment status"
              >
                <option value="ALL">All payments</option>
                <option value="PAID">Paid</option>
                <option value="UNPAID">Unpaid</option>
                <option value="PENDING">Pending</option>
                <option value="PARTIAL">Partial</option>
                <option value="FAILED">Failed</option>
              </SearchableSelect>

              <SearchableSelect
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value)}
                className="h-9 px-3 text-[12.5px] font-medium rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 min-w-[115px]"
                aria-label="Filter by stock status"
              >
                <option value="ALL">All stock</option>
                <option value="IN_STOCK">In stock</option>
                <option value="SHORTAGE">Shortage</option>
              </SearchableSelect>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearOrderFilters}
                disabled={!hasActiveFilters}
                className="h-9 px-3.5 rounded-lg border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-[12.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                Clear
              </Button>
            </div>
          </div>

          {ordersLoading ? (
            <div className="p-10 text-center text-slate-400 text-xs">Loading customer portal orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="font-bold text-slate-700 dark:text-slate-200 text-sm">No customer portal orders found</p>
              <p className="text-xs mt-1">
                {hasActiveFilters
                  ? 'Try adjusting or clearing your search and filter selections.'
                  : 'Share a customer portal link from the Credentials tab so customers can place orders.'}
              </p>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearOrderFilters}
                  className="mt-3 h-8 px-3 text-xs rounded-lg cursor-pointer"
                >
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile & Tablet Cards (< 1024px) */}
              <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredOrders.map(({ order, stock, dispatch, paidAt }) => {
                  const st = STATUS_BADGE[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
                  const rawPay = String(order.paymentStatus || 'UNPAID').toUpperCase();
                  const paySt = PAYMENT_BADGE[rawPay] || PAYMENT_BADGE.UNPAID;
                  const isPaid = Boolean(order.paymentLocked) || ['PAID', 'SUCCESS'].includes(rawPay);
                  const isQuoteReq = String(order.orderType || 'ORDER').toUpperCase() === 'QUOTATION';
                  const payMethod = order.paymentChannel || order.paymentMethod || order.paymentModeSelection || '';
                  const orderTimeText = fmtDateTimeIST(order.createdAt);
                  const paidTimeText = paidAt ? fmtDateTimeIST(paidAt) : '';

                  return (
                    <div key={order.id} className="p-4 space-y-3">
                      {/* Row 1: Order # + Time vs Total */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => setViewingOrder(order)}
                              className="font-mono font-bold text-[14px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              {order.orderNumber}
                            </button>
                            {isQuoteReq && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300">
                                QUOTE
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Ordered: {orderTimeText || '—'}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-black text-[15px] text-slate-900 dark:text-white tabular-nums">
                            {fmtINR(order.grandTotal)}
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                            GST {fmtINR(order.gstAmount)}
                          </div>
                        </div>
                      </div>

                      {/* Row 2: Customer + Items/Stock */}
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">{order.customer?.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {order.customer?.phone || '—'} {order.portalAccount?.username ? `• @${order.portalAccount.username}` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {stock.itemCount} item{stock.itemCount === 1 ? '' : 's'}, {stock.formattedQty} {stock.unitLabel}
                          </div>
                          {stock.shortCount > 0 ? (
                            <span className="inline-flex mt-0.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70">
                              {stock.shortCount} item{stock.shortCount === 1 ? '' : 's'} short
                            </span>
                          ) : stock.hasTrackedProducts ? (
                            <span className="inline-flex mt-0.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70">
                              All in stock
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {/* Row 3: Stage + Payment (with payment time) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        <div>
                          <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${st.cls}`}>
                            {st.label}
                          </span>
                          <StageProgressBar status={order.status} />
                        </div>

                        <div className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => openManualPaymentModal(order)}
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${paySt.cls}`}
                          >
                            {isPaid && order.paymentLocked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                            <span>{isPaid ? (order.paymentLocked ? 'Paid, locked' : 'Paid') : paySt.label}</span>
                          </button>
                          {(payMethod || order.paymentReference) && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {payMethod}{payMethod && order.paymentReference ? ' • ' : ''}{order.paymentReference || ''}
                            </div>
                          )}
                          {paidTimeText && (
                            <div className="text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400">
                              Paid: {paidTimeText}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Row 4: Charges & Dispatch Meta */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="tabular-nums">
                          Packing {fmtINR(order.packingCharges)} • Delivery {fmtINR(order.deliveryCharges)}
                        </span>
                        <span>
                          {dispatch.dateText} • {dispatch.transporterText}
                        </span>
                      </div>

                      {/* Row 5: Actions */}
                      <div className="flex items-center flex-wrap gap-1.5 pt-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setViewingOrder(order)}
                          className="h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
                        >
                          View
                        </Button>
                        {isPaid && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => downloadPaymentInvoicePdf(order)}
                            className="h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
                            title="Download archived locked Payment Invoice PDF"
                          >
                            Download
                          </Button>
                        )}
                        {['ORDER_PLACED', 'REQUESTED'].includes(order.status) && (
                          <Button
                            size="sm"
                            onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=${isQuoteReq ? 'QUOTATION' : 'STANDARD'}&from=/customer-portal-admin`)}
                            className="h-8 px-3.5 rounded-lg text-[11.5px] bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                          >
                            {isQuoteReq ? 'Convert Quote' : 'Convert SO'}
                          </Button>
                        )}
                        {order.status === 'QUOTATION_SENT' && (
                          <Button
                            size="sm"
                            onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=QUOTATION&from=/customer-portal-admin`)}
                            className="h-8 px-3.5 rounded-lg text-[11.5px] bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                          >
                            Re-Quote
                          </Button>
                        )}
                        {order.status === 'QUOTATION_ACCEPTED' && (
                          <Button
                            size="sm"
                            onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`)}
                            className="h-8 px-3.5 rounded-lg text-[11.5px] bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                          >
                            Raise SO
                          </Button>
                        )}
                        {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED'].includes(order.status) || (order.status === 'INVOICED' && !order.outForDeliveryAt) ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openDeliveryModal(order, 'OUT_FOR_DELIVERY')}
                            className="h-8 px-2.5 rounded-lg text-[11.5px] border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 font-semibold cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5 mr-1" /> Dispatch
                          </Button>
                        ) : null}
                        {['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(order.status) && (
                          <Button
                            size="sm"
                            onClick={() => setConfirmState({
                              title: 'Mark Order as Delivered?',
                              message: `Confirm ${order.orderNumber} has been delivered to ${order.customer?.name}?`,
                              confirmLabel: 'Mark as Delivered',
                              tone: 'emerald',
                              onConfirm: () => updateStatusMut.mutate({ id: order.id, status: 'DELIVERED' })
                            })}
                            className="h-8 px-3 rounded-lg text-[11.5px] bg-teal-600 hover:bg-teal-700 text-white font-semibold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Delivered
                          </Button>
                        )}
                        {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED', 'OUT_FOR_DELIVERY', 'DISPATCHED', 'DELIVERED'].includes(order.status) && !order.erpInvoiceId && (
                          <Button
                            size="sm"
                            onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=INVOICE&from=/customer-portal-admin`)}
                            className="h-8 px-3.5 rounded-lg text-[11.5px] bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
                          >
                            Invoice
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View (>= 1024px) */}
              <div className="hidden lg:block w-full overflow-x-auto">
                <Table containerClassName="none" className="w-full min-w-[1080px] text-[12px] border-collapse">
                  <TableHeader className="bg-[#F6F7FC] dark:bg-slate-950/75 border-b border-slate-200/80 dark:border-slate-800">
                    <TableRow className="hover:bg-transparent">
                      {[
                        { key: 'order', label: 'Order', width: 'w-[14%]' },
                        { key: 'customer', label: 'Customer', width: 'w-[13%]' },
                        { key: 'stock', label: 'Items and stock', width: 'w-[12.5%]' },
                        { key: 'amount', label: 'Amount', width: 'w-[10.5%]' },
                        { key: 'stage', label: 'Stage', width: 'w-[11%]' },
                        { key: 'payment', label: 'Payment', width: 'w-[13.5%]' },
                        { key: 'dispatch', label: 'Dispatch', width: 'w-[10.5%]' }
                      ].map((col) => (
                        <TableHead key={col.key} className={`h-10 px-3 text-[11.5px] font-bold text-slate-600 dark:text-slate-300 ${col.width} whitespace-nowrap`}>
                          <button
                            type="button"
                            onClick={() => toggleSort(col.key)}
                            className="inline-flex items-center hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                          >
                            <span>{col.label}</span>
                            <SortIcon active={sortBy === col.key} dir={sortDir} />
                          </button>
                        </TableHead>
                      ))}
                      <TableHead className="h-10 px-3 text-[11.5px] font-bold text-slate-500 dark:text-slate-400 w-[15%] whitespace-nowrap">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-slate-100 dark:divide-slate-800/90">
                    {filteredOrders.map(({ order, stock, dispatch, paidAt }) => {
                      const st = STATUS_BADGE[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
                      const rawPay = String(order.paymentStatus || 'UNPAID').toUpperCase();
                      const paySt = PAYMENT_BADGE[rawPay] || PAYMENT_BADGE.UNPAID;
                      const isPaid = Boolean(order.paymentLocked) || ['PAID', 'SUCCESS'].includes(rawPay);
                      const isQuoteReq = String(order.orderType || 'ORDER').toUpperCase() === 'QUOTATION';
                      const payMethod = order.paymentChannel || order.paymentMethod || order.paymentModeSelection || '';
                      const orderTimeText = fmtDateTimeIST(order.createdAt);
                      const paidTimeText = paidAt ? fmtDateTimeIST(paidAt) : '';

                      return (
                        <TableRow key={order.id} className="hover:bg-slate-50/75 dark:hover:bg-slate-800/30 align-top">
                          {/* Order */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <button
                              type="button"
                              onClick={() => setViewingOrder(order)}
                              className="font-mono font-bold text-[13px] text-[#4F46E5] dark:text-indigo-400 hover:underline block text-left cursor-pointer"
                            >
                              {order.orderNumber}
                            </button>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 whitespace-nowrap">
                              {orderTimeText || '—'}
                            </div>
                            {isQuoteReq && (
                              <span className="inline-flex mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300">
                                QUOTE
                              </span>
                            )}
                          </TableCell>

                          {/* Customer */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <div className="font-extrabold text-[12.5px] text-slate-900 dark:text-white leading-snug">
                              {order.customer?.name || '—'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {order.customer?.phone || '—'}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                              @{order.portalAccount?.username || 'portal'}
                            </div>
                          </TableCell>

                          {/* Items and stock */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <div className="font-semibold text-[12.5px] text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {stock.itemCount} item{stock.itemCount === 1 ? '' : 's'}, {stock.formattedQty} {stock.unitLabel}
                            </div>
                            {stock.shortCount > 0 ? (
                              <span className="inline-flex mt-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/70 whitespace-nowrap">
                                {stock.shortCount} item{stock.shortCount === 1 ? '' : 's'} short
                              </span>
                            ) : stock.hasTrackedProducts ? (
                              <span className="inline-flex mt-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/70 whitespace-nowrap">
                                All in stock
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 mt-0.5 block">No items</span>
                            )}
                          </TableCell>

                          {/* Amount */}
                          <TableCell className="px-3 py-3.5 align-middle tabular-nums">
                            <div className="font-black text-[13px] text-slate-900 dark:text-white whitespace-nowrap">
                              {fmtINR(order.grandTotal)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug whitespace-nowrap">
                              <div>GST {fmtINR(order.gstAmount)}</div>
                              <div>Packing {fmtINR(order.packingCharges)}</div>
                              <div>Delivery {fmtINR(order.deliveryCharges)}</div>
                            </div>
                          </TableCell>

                          {/* Stage */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border whitespace-nowrap ${st.cls}`}>
                              {st.label}
                            </span>
                            <StageProgressBar status={order.status} />
                          </TableCell>

                          {/* Payment */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <button
                              type="button"
                              onClick={() => openManualPaymentModal(order)}
                              title={isPaid ? 'PAID (Locked permanently) — click to view payment audit trail' : 'Click to record / verify payment status'}
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold border cursor-pointer whitespace-nowrap ${paySt.cls}`}
                            >
                              {isPaid && order.paymentLocked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                              <span>{isPaid ? (order.paymentLocked ? 'Paid, locked' : 'Paid') : paySt.label}</span>
                            </button>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                              {payMethod && <div>{payMethod}</div>}
                              {order.paymentReference && (
                                <div className="font-mono text-[10.5px] truncate max-w-[165px]" title={order.paymentReference}>
                                  {order.paymentReference}
                                </div>
                              )}
                              {paidTimeText && (
                                <div className="text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400 mt-0.5 whitespace-nowrap">
                                  Paid {paidTimeText}
                                </div>
                              )}
                            </div>
                          </TableCell>

                          {/* Dispatch */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <div className="font-medium text-[12px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {dispatch.dateText}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug truncate max-w-[140px]" title={dispatch.transporterText}>
                              {dispatch.transporterText}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug truncate max-w-[140px]" title={dispatch.vehicleText}>
                              {dispatch.vehicleText}
                            </div>
                          </TableCell>

                          {/* Actions */}
                          <TableCell className="px-3 py-3.5 align-middle">
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setViewingOrder(order)}
                                className="h-8 px-3 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                View
                              </Button>

                              {isPaid && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => downloadPaymentInvoicePdf(order)}
                                  className="h-8 px-3 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                  title="Download archived locked Payment Invoice PDF"
                                >
                                  Download
                                </Button>
                              )}

                              {['ORDER_PLACED', 'REQUESTED'].includes(order.status) && (
                                <Button
                                  size="sm"
                                  onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=${isQuoteReq ? 'QUOTATION' : 'STANDARD'}&from=/customer-portal-admin`)}
                                  className="h-8 px-3.5 rounded-lg text-[12px] bg-[#4F46E5] hover:bg-indigo-700 text-white font-semibold shadow-2xs cursor-pointer"
                                  title={isQuoteReq ? 'Convert quotation request & send quote in /sales/order' : 'Convert to Sales Order in /sales/order & run live stock check'}
                                >
                                  {isQuoteReq ? 'Convert Quote' : 'Convert SO'}
                                </Button>
                              )}

                              {order.status === 'QUOTATION_SENT' && (
                                <Button
                                  size="sm"
                                  onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=QUOTATION&from=/customer-portal-admin`)}
                                  className="h-8 px-3.5 rounded-lg text-[12px] bg-[#4F46E5] hover:bg-indigo-700 text-white font-semibold shadow-2xs cursor-pointer"
                                  title="Update & re-send quote in /sales/order"
                                >
                                  Re-Quote
                                </Button>
                              )}

                              {order.status === 'QUOTATION_ACCEPTED' && (
                                <Button
                                  size="sm"
                                  onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`)}
                                  className="h-8 px-3.5 rounded-lg text-[12px] bg-[#4F46E5] hover:bg-indigo-700 text-white font-semibold shadow-2xs cursor-pointer"
                                  title="Raise Sales Order in /sales/order"
                                >
                                  Raise SO
                                </Button>
                              )}

                              {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED', 'COURIER_SCHEDULED', 'OUT_FOR_DELIVERY', 'DISPATCHED', 'DELIVERED'].includes(order.status) && !order.erpInvoiceId && (
                                <Button
                                  size="sm"
                                  onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=INVOICE&from=/customer-portal-admin`)}
                                  className="h-8 px-3.5 rounded-lg text-[12px] bg-[#4F46E5] hover:bg-indigo-700 text-white font-semibold shadow-2xs cursor-pointer"
                                  title="Raise Tax Invoice in /sales/order"
                                >
                                  Invoice
                                </Button>
                              )}

                              {(['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED', 'COURIER_SCHEDULED'].includes(order.status) || (order.status === 'INVOICED' && !order.outForDeliveryAt)) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openDeliveryModal(order, 'OUT_FOR_DELIVERY')}
                                  className="h-8 w-8 p-0 rounded-lg border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 cursor-pointer"
                                  title="Allocate lot, enter delivery details & mark Out for Delivery"
                                  aria-label="Dispatch details and lot allocation"
                                >
                                  <Truck className="w-3.5 h-3.5" />
                                </Button>
                              )}

                              {['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(order.status) && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openDeliveryModal(order, 'OUT_FOR_DELIVERY')}
                                    className="h-8 w-8 p-0 rounded-lg border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/50 cursor-pointer"
                                    title="Edit vehicle / LR / lot details"
                                    aria-label="Edit dispatch details"
                                  >
                                    <Truck className="w-3.5 h-3.5" />
                                  </Button>
                                  <Button
                                    size="sm"
                                    onClick={() => setConfirmState({
                                      title: 'Mark Order as Delivered?',
                                      message: `Confirm ${order.orderNumber} is delivered to ${order.customer?.name}? Customer storefront will show Marked as Delivered.`,
                                      confirmLabel: 'Mark Delivered',
                                      tone: 'emerald',
                                      onConfirm: () => updateStatusMut.mutate({ id: order.id, status: 'DELIVERED' })
                                    })}
                                    className="h-8 px-2.5 rounded-lg text-[11.5px] bg-teal-600 hover:bg-teal-700 text-white font-semibold cursor-pointer"
                                    title="Mark as Delivered"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                    Delivered
                                  </Button>
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: CUSTOMER CREDENTIALS & AUTO-GENERATED LOGIN LINKS */}
      {activeTab === 'accounts' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
          <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                placeholder="Search customer name, phone, username..."
                className="h-8 pl-8 text-xs rounded-lg"
              />
            </div>

            <Button size="sm" onClick={() => openAccountModal(null)} className="h-8 px-3 bg-indigo-600 text-white text-xs font-bold rounded-lg">
              <Plus className="w-3.5 h-3.5 mr-1" /> New Customer &amp; Portal Login
            </Button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {accountsLoading ? (
              <div className="p-8 text-center text-slate-400">Loading customers...</div>
            ) : filteredAccounts.length === 0 ? (
              <div className="p-8 text-center text-slate-400">No customers match your search.</div>
            ) : (
              filteredAccounts.map((acc) => {
                const hasPortal = Boolean(acc.portalAccount);
                return (
                  <div key={acc.customerId} className="p-3 flex flex-col md:flex-row md:items-center justify-between gap-2 hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 dark:text-white text-xs">{acc.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                          {acc.customerType}
                        </span>
                        {hasPortal ? (
                          <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${
                            acc.portalAccount.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {acc.portalAccount.isActive ? 'Portal Active' : 'Disabled'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            No Portal Login Yet
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-slate-500 flex items-center flex-wrap gap-x-3 gap-y-0.5">
                        {acc.phone && <span>📞 {acc.phone}</span>}
                        {acc.email && <span>✉️ {acc.email}</span>}
                        {hasPortal && <span className="font-mono text-indigo-600 font-bold">User: {acc.portalAccount.username}</span>}
                        <span>Portal Orders: {acc.portalOrdersCount}</span>
                      </div>
                      {hasPortal && (
                        <div className="text-[10px] font-mono text-slate-400 truncate max-w-xl">
                          🔗 {acc.portalAccount.loginUrl}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                      {hasPortal && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopy(acc.portalAccount.loginUrl, `url-${acc.customerId}`)}
                            className="h-7 px-2 text-[10.5px] font-semibold"
                          >
                            {copiedId === `url-${acc.customerId}` ? <Check className="w-3 h-3 text-emerald-600 mr-1" /> : <LinkIcon className="w-3 h-3 mr-1" />}
                            {copiedId === `url-${acc.customerId}` ? 'Link Copied' : 'Copy Auto-Link'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopy(
                              `Hello ${acc.name},\nAccess your online order portal here:\n${acc.portalAccount.loginUrl}\nUsername: ${acc.portalAccount.username}\n(You can also sign in directly via the auto-login link.)`,
                              `invite-${acc.customerId}`
                            )}
                            className="h-7 px-2 text-[10.5px] font-semibold border-emerald-200 text-emerald-700 bg-emerald-50/60"
                          >
                            {copiedId === `invite-${acc.customerId}` ? <Check className="w-3 h-3 mr-1" /> : <Copy className="w-3 h-3 mr-1" />}
                            {copiedId === `invite-${acc.customerId}` ? 'Invite Copied' : 'Copy Invite Msg'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => toggleAccountMut.mutate({ id: acc.portalAccount.id, regenerateLink: false })}
                            className="h-7 px-2 text-[10.5px]"
                          >
                            {acc.portalAccount.isActive ? 'Disable' : 'Enable'}
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        onClick={() => openAccountModal(acc)}
                        className="h-7 px-2.5 text-[10.5px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
                      >
                        <Key className="w-3 h-3 mr-1" />
                        {hasPortal ? 'Edit Credentials' : 'Create Login & Link'}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* MODAL: PAYMENT VERIFICATION, LOCKED PAID VIEW & AUDIT TRAIL */}
      {paymentOrder && (() => {
        const isLockedPaid = Boolean(paymentOrder.paymentLocked) || ['PAID', 'SUCCESS'].includes(String(paymentOrder.paymentStatus || '').toUpperCase());
        const isBankTransferMarkPaid = !isLockedPaid && ['PAID', 'SUCCESS'].includes(paymentForm.paymentStatus) && paymentForm.paymentChannel === 'BANK_TRANSFER';
        return (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  {isLockedPaid && <Lock className="w-4 h-4 text-emerald-600 shrink-0" />}
                  <h3 className="font-black text-sm text-slate-900 dark:text-white truncate">
                    {isLockedPaid ? 'Payment Verified (Locked PAID)' : 'Update Payment Status'} — {paymentOrder.orderNumber}
                  </h3>
                </div>
                <button type="button" onClick={() => setPaymentOrder(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
                {isLockedPaid && (
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-3 flex items-start gap-2 text-[11px] text-emerald-900 dark:text-emerald-200">
                    <Lock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <strong>Permanent PAID Lock Active.</strong> This order is verified <strong>PAID ({fmtINR(paymentOrder.paidAmount || paymentOrder.grandTotal)})</strong> and cannot be reverted to Unpaid, Pending, or Partial across Customer Portal, Admin, or Sales List.
                    </div>
                  </div>
                )}
                <div>
                  <Label className="text-[10px]">Payment Status</Label>
                  <SearchableSelect
                    disabled={isLockedPaid}
                    value={isLockedPaid ? 'PAID' : paymentForm.paymentStatus}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paymentStatus: e.target.value })}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold disabled:opacity-60"
                  >
                    <option value="PAID">PAID (Permanent Lock)</option>
                    {!isLockedPaid && <option value="PARTIAL">PARTIAL</option>}
                    {!isLockedPaid && <option value="PENDING">PENDING</option>}
                    {!isLockedPaid && <option value="UNPAID">UNPAID</option>}
                    {!isLockedPaid && <option value="FAILED">FAILED</option>}
                  </SearchableSelect>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[10px]">Channel / Mode</Label>
                    <SearchableSelect
                      disabled={isLockedPaid}
                      value={paymentForm.paymentChannel}
                      onChange={(e) => setPaymentForm({ ...paymentForm, paymentChannel: e.target.value, paymentMethod: e.target.value })}
                      className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold disabled:opacity-60"
                    >
                      <option value="UPI">UPI / QR</option>
                      <option value="COD">Cash on Delivery (COD)</option>
                      <option value="BANK_TRANSFER">Bank Transfer (NEFT / RTGS / IMPS)</option>
                      <option value="CREDIT_CARD">Credit Card</option>
                      <option value="DEBIT_CARD">Debit / ATM Card</option>
                      <option value="NET_BANKING">NetBanking</option>
                      <option value="CASH">Cash</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <Label className="text-[10px]">Paid Amount (₹)</Label>
                    <Input
                      type="number"
                      disabled={isLockedPaid}
                      value={paymentForm.paidAmount}
                      onChange={(e) => setPaymentForm({ ...paymentForm, paidAmount: e.target.value })}
                      className="h-8 text-xs font-mono disabled:opacity-60"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-[10px]">
                    Transaction / UTR Reference {isBankTransferMarkPaid && <span className="text-rose-600 font-bold">*</span>}
                  </Label>
                  <Input
                    disabled={isLockedPaid}
                    value={paymentForm.paymentReference}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paymentReference: e.target.value })}
                    placeholder="Cashfree Pay ID / Bank UTR / Receipt #"
                    className="h-8 text-xs font-mono disabled:opacity-60"
                  />
                </div>
                {!isLockedPaid && (
                  <div>
                    <Label className="text-[10px]">Admin Note</Label>
                    <Input
                      value={paymentForm.note}
                      onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })}
                      placeholder="Verification details..."
                      className="h-8 text-xs"
                    />
                  </div>
                )}
                {isBankTransferMarkPaid && (
                  <label className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 p-2.5 text-[10.5px] text-amber-900 dark:text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(paymentForm.bankStatementConfirmed)}
                      onChange={(e) => setPaymentForm({ ...paymentForm, bankStatementConfirmed: e.target.checked })}
                      className="mt-0.5"
                    />
                    <span>I confirm this amount has appeared in our business bank statement (not just a screenshot or phone call) and the UTR above is accurate.</span>
                  </label>
                )}

                {/* Payment Transactions & Audit Log */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-[10.5px] font-black uppercase tracking-wider text-slate-500">
                    Payment Records &amp; Audit Trail
                  </div>
                  {paymentAudit.loading ? (
                    <div className="text-[11px] text-slate-400">Loading payment audit log...</div>
                  ) : paymentAudit.events.length === 0 && paymentAudit.payments.length === 0 ? (
                    <div className="text-[11px] text-slate-400">No gateway events logged yet.</div>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                      {paymentAudit.events.map((ev) => (
                        <div key={ev.id} className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-2.5 py-1.5 text-[10px]">
                          <div className="flex items-center justify-between gap-2 font-bold text-slate-800 dark:text-slate-200">
                            <span>{ev.eventType.replace(/_/g, ' ')}</span>
                            <span className="font-mono text-[9px] text-slate-400">{new Date(ev.createdAt).toLocaleString('en-IN')}</span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-400 mt-0.5">{ev.message}</div>
                          <div className="text-[9px] font-mono text-slate-400">
                            {ev.source}{ev.actorName ? ` • ${ev.actorName}` : ''}{ev.reference ? ` • Ref: ${ev.reference}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-end gap-2 shrink-0">
                {isLockedPaid && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => downloadPaymentInvoicePdf(paymentOrder)}
                    className="border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-bold"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" /> Download Payment Invoice PDF
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => setPaymentOrder(null)}>
                  {isLockedPaid ? 'Close' : 'Cancel'}
                </Button>
                {!isLockedPaid && (
                  <Button
                    size="sm"
                    disabled={
                      manualPaymentMut.isPending ||
                      (isBankTransferMarkPaid && (!paymentForm.paymentReference.trim() || !paymentForm.bankStatementConfirmed))
                    }
                    onClick={() => setConfirmState({
                      title: 'Confirm Payment Status Update?',
                      message: `Update payment status of ${paymentOrder.orderNumber} to ${paymentForm.paymentStatus} (${fmtINR(paymentForm.paidAmount)}) via ${paymentForm.paymentChannel}?${['PAID', 'SUCCESS'].includes(paymentForm.paymentStatus) ? ' Once PAID, status will be permanently locked across portal & Sales List.' : ''}`,
                      confirmLabel: 'Save Payment Status',
                      tone: 'emerald',
                      onConfirm: () => manualPaymentMut.mutate({ id: paymentOrder.id, payload: paymentForm })
                    })}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    Save Payment
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL: CREATE / EDIT CUSTOMER PORTAL CREDENTIALS */}
      {accountModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-black text-sm text-slate-900 dark:text-white">
                Customer Portal Login &amp; Auto-Link
              </h3>
              <button type="button" onClick={() => setAccountModalOpen(false)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAccountForm({ ...accountForm, mode: 'existing' })}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold border ${accountForm.mode === 'existing' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200'}`}
                >
                  Existing Customer
                </button>
                <button
                  type="button"
                  onClick={() => setAccountForm({ ...accountForm, mode: 'new', customerId: '' })}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold border ${accountForm.mode === 'new' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-600 border-slate-200'}`}
                >
                  Create New Customer
                </button>
              </div>

              {accountForm.mode === 'existing' ? (
                <div>
                  <Label className="text-[10px]">Select Customer</Label>
                  <SearchableSelect
                    value={accountForm.customerId}
                    onChange={(e) => {
                      const sel = accounts.find((a) => a.customerId === e.target.value);
                      setAccountForm({
                        ...accountForm,
                        customerId: e.target.value,
                        username: sel?.portalAccount?.username || (sel ? `cust_${sel.name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8)}` : '')
                      });
                    }}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">-- Choose customer --</option>
                    {accounts.map((a) => (
                      <option key={a.customerId} value={a.customerId}>
                        {a.name} {a.phone ? `(${a.phone})` : ''} {a.portalAccount ? '✓ Has Portal' : ''}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <Label className="text-[10px]">Customer / Business Name *</Label>
                    <Input value={accountForm.customerData.name} onChange={(e) => setAccountForm({ ...accountForm, customerData: { ...accountForm.customerData, name: e.target.value } })} className="h-8 text-xs" />
                  </div>
                  <div>
                    <Label className="text-[10px]">Phone</Label>
                    <Input value={accountForm.customerData.phone} onChange={(e) => setAccountForm({ ...accountForm, customerData: { ...accountForm.customerData, phone: e.target.value } })} className="h-8 text-xs" />
                  </div>
                  <div>
                    <Label className="text-[10px]">Email</Label>
                    <Input value={accountForm.customerData.email} onChange={(e) => setAccountForm({ ...accountForm, customerData: { ...accountForm.customerData, email: e.target.value } })} className="h-8 text-xs" />
                  </div>
                  <div>
                    <Label className="text-[10px]">GSTIN</Label>
                    <Input value={accountForm.customerData.gstin} onChange={(e) => setAccountForm({ ...accountForm, customerData: { ...accountForm.customerData, gstin: e.target.value } })} className="h-8 text-xs" />
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-[10px]">Delivery Address</Label>
                    <Input value={accountForm.customerData.address} onChange={(e) => setAccountForm({ ...accountForm, customerData: { ...accountForm.customerData, address: e.target.value } })} className="h-8 text-xs" />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <Label className="text-[10px]">Portal Username *</Label>
                  <Input
                    value={accountForm.username}
                    onChange={(e) => setAccountForm({ ...accountForm, username: e.target.value })}
                    placeholder="e.g. royal_foods"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-[10px]">Portal Password {accountForm.mode === 'existing' ? '(blank = keep existing)' : '*'}</Label>
                  <Input
                    type="text"
                    value={accountForm.password}
                    onChange={(e) => setAccountForm({ ...accountForm, password: e.target.value })}
                    placeholder="Set login password"
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>

              <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={accountForm.regenerateLink}
                  onChange={(e) => setAccountForm({ ...accountForm, regenerateLink: e.target.checked })}
                />
                <span>Regenerate fresh auto-login token link</span>
              </label>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setAccountModalOpen(false)}>Cancel</Button>
              <Button
                size="sm"
                disabled={saveAccountMut.isPending}
                onClick={() => saveAccountMut.mutate({
                  createNewCustomer: accountForm.mode === 'new',
                  customerId: accountForm.customerId || undefined,
                  customerData: accountForm.customerData,
                  username: accountForm.username,
                  password: accountForm.password,
                  regenerateLink: accountForm.regenerateLink
                })}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
              >
                Save Credentials &amp; Generate Link
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: VIEW ORDER SUMMARY DETAILS (Responsive Two-Column Design) */}
      <PortalOrderSummaryModal
        order={viewingOrder}
        statusBadgeMap={STATUS_BADGE}
        onClose={() => setViewingOrder(null)}
        onNavigate={(url) => navigate(url)}
        onDownloadInvoice={downloadPaymentInvoicePdf}
      />

      {/* MODAL: DISPATCH / LOT ALLOCATION -> OUT FOR DELIVERY / DELIVERED */}
      {deliveryOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-sky-600" />
                  Dispatch Details &amp; Lot Allocation — {deliveryOrder.orderNumber}
                </h3>
                <p className="text-[11px] text-slate-500">{deliveryOrder.customer?.name} • Updates live on Customer Storefront</p>
              </div>
              <button type="button" onClick={() => setDeliveryOrder(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <Label className="text-[10px] font-bold">Mode of Delivery</Label>
                  <SearchableSelect
                    value={deliveryForm.deliveryMode}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, deliveryMode: e.target.value })}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                  >
                    {DELIVERY_MODES.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </SearchableSelect>
                </div>
                <div>
                  <Label className="text-[10px] font-bold">Delivery Date</Label>
                  <Input
                    type="date"
                    value={deliveryForm.expectedDeliveryDate}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, expectedDeliveryDate: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-[10px] font-bold">Transporter Name</Label>
                  <Input
                    value={deliveryForm.transporterName}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, transporterName: e.target.value })}
                    placeholder="Carrier or Agency name..."
                    className="h-8 text-xs"
                  />
                </div>
                <div>
                  <Label className="text-[10px] font-bold">Vehicle No</Label>
                  <Input
                    value={deliveryForm.vehicleNo}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, vehicleNo: e.target.value })}
                    placeholder="e.g. TN-01-AB-1234"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-[10px] font-bold">Docket / LR Number</Label>
                  <Input
                    value={deliveryForm.lrNo}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, lrNo: e.target.value })}
                    placeholder="LR-000000"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-[10px] font-bold">e-Way Bill No.</Label>
                  <Input
                    value={deliveryForm.ewayBillNo}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, ewayBillNo: e.target.value })}
                    placeholder="12-digit e-way bill number"
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[10px] font-bold">Allocated Lot / Batch Number(s)</Label>
                  <Input
                    value={deliveryForm.allocatedLotNo}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, allocatedLotNo: e.target.value })}
                    placeholder="e.g. LOT-202612-01, BATCH-A12"
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeliveryOrder(null)}>Cancel</Button>
              <Button
                size="sm"
                disabled={updateStatusMut.isPending}
                onClick={() => updateStatusMut.mutate({ id: deliveryOrder.id, ...deliveryForm, status: 'OUT_FOR_DELIVERY' })}
                className="bg-sky-600 hover:bg-sky-700 text-white font-bold"
              >
                <Truck className="w-3.5 h-3.5 mr-1" /> Mark Out for Delivery
              </Button>
              <Button
                size="sm"
                disabled={updateStatusMut.isPending}
                onClick={() => updateStatusMut.mutate({ id: deliveryOrder.id, ...deliveryForm, status: 'DELIVERED' })}
                className="bg-teal-600 hover:bg-teal-700 text-white font-bold"
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Mark as Delivered
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* IMPORTANT DECISION CONFIRMATION ALERT MODAL */}
      {confirmState && (
        <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-700 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-black text-sm text-slate-900 dark:text-white">{confirmState.title}</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{confirmState.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setConfirmState(null)}>Cancel</Button>
              <Button
                size="sm"
                onClick={confirmState.onConfirm}
                className={confirmState.tone === 'emerald' ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold' : 'bg-indigo-600 hover:bg-indigo-700 text-white font-bold'}
              >
                {confirmState.confirmLabel || 'Confirm'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
