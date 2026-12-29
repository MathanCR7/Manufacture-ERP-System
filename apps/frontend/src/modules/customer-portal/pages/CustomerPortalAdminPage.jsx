import { useState, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import {
  ShoppingBag, Users, Plus, Search, Copy, Check, RefreshCw, Send,
  CheckCircle2, Truck, CreditCard, Key, Link as LinkIcon,
  AlertTriangle, ExternalLink, Eye,
  X, UserPlus, Receipt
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

const DELIVERY_MODES = [
  'Road Transport',
  'Rail Cargo',
  'Air Cargo',
  'Express Courier',
  'Customer Self-Pickup'
];

const STATUS_BADGE = {
  ORDER_PLACED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  REQUESTED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  QUOTATION_SENT: { label: 'Quotation Sent', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  QUOTATION_ACCEPTED: { label: 'Accepted by Customer', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' },
  QUOTATION_REJECTED: { label: 'Rejected', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  ORDER_RECEIVED: { label: 'Order Received', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800' },
  WAITING_FOR_DISPATCH: { label: 'Waiting for Dispatch', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  ON_PRODUCTION: { label: 'Order is on Production', cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800' },
  SALES_ORDER_RAISED: { label: 'Sales Order Raised', cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  DISPATCHED: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  DELIVERED: { label: 'Marked as Delivered', cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800' },
  INVOICED: { label: 'Invoiced', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400' }
};

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

const PAYMENT_BADGE = {
  PAID: { label: 'PAID', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700' },
  SUCCESS: { label: 'SUCCESS / PAID', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700' },
  PARTIAL: { label: 'PARTIAL', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300' },
  PENDING: { label: 'PENDING', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300' },
  FAILED: { label: 'FAILED', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300' },
  UNPAID: { label: 'UNPAID', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300' }
};

const fmtINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
  const [searchTerm, setSearchTerm] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [copiedId, setCopiedId] = useState('');

  // Modals State
  const [viewingOrder, setViewingOrder] = useState(null);
  const [quotationOrder, setQuotationOrder] = useState(null);
  const [quotForm, setQuotForm] = useState({
    items: [],
    packingCharges: 0,
    packingGstRate: 18,
    deliveryCharges: 0,
    deliveryGstRate: 18,
    otherCharges: 0,
    discountAmount: 0,
    isInterState: false,
    roundOff: '',
    expectedDeliveryDate: '',
    deliveryMode: 'Road Transport',
    adminQuotationNote: ''
  });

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
  const [paymentForm, setPaymentForm] = useState({
    paymentStatus: 'SUCCESS',
    paidAmount: '',
    paymentMethod: 'UPI',
    paymentChannel: 'UPI',
    paymentReference: '',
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

  // Queries
  const { data: ordersRes, isLoading: ordersLoading, refetch: refetchOrders } = useQuery({
    queryKey: ['cp-admin-orders', statusFilter, paymentFilter],
    queryFn: () =>
      api.get('/customer-portal/admin/orders', {
        params: { status: statusFilter, paymentStatus: paymentFilter }
      }).then((r) => r.data)
  });

  const { data: accountsRes, isLoading: accountsLoading, refetch: refetchAccounts } = useQuery({
    queryKey: ['cp-admin-accounts'],
    queryFn: () => api.get('/customer-portal/admin/accounts').then((r) => r.data)
  });

  const orders = useMemo(() => ordersRes?.orders || [], [ordersRes]);
  const summary = ordersRes?.summary || {};
  const cashfreeInfo = ordersRes?.cashfree || accountsRes?.cashfree || { configured: false, env: 'SANDBOX' };
  const accounts = useMemo(() => accountsRes?.accounts || [], [accountsRes]);

  const filteredOrders = useMemo(() => {
    if (!searchTerm.trim()) return orders;
    return fuzzyFilterAndSort(orders, searchTerm, (o) => [
      o.orderNumber,
      o.customer?.name,
      o.customer?.phone,
      o.portalAccount?.username,
      o.paymentReference,
    ]);
  }, [orders, searchTerm]);

  const filteredAccounts = useMemo(() => {
    if (!accountSearch.trim()) return accounts;
    return fuzzyFilterAndSort(accounts, accountSearch, (a) => [
      a.name,
      a.phone,
      a.email,
      a.portalAccount?.username,
    ]);
  }, [accounts, accountSearch]);

  // Live Preview Calculation for Quotation Modal
  const quotPreview = useMemo(() => {
    let subtotal = 0;
    let itemGst = 0;
    for (const it of quotForm.items || []) {
      const qty = Math.max(0, Number(it.quantity || 0));
      const price = Math.max(0, Number(it.unitPrice || 0));
      const disc = Math.max(0, Math.min(100, Number(it.discountPercent || 0)));
      const gst = Math.max(0, Number(it.gstRate ?? 18));
      const taxable = qty * price * (1 - disc / 100);
      subtotal += taxable;
      itemGst += taxable * (gst / 100);
    }
    const pkg = Math.max(0, Number(quotForm.packingCharges || 0));
    const pkgGst = pkg * (Number(quotForm.packingGstRate || 0) / 100);
    const del = Math.max(0, Number(quotForm.deliveryCharges || 0));
    const delGst = del * (Number(quotForm.deliveryGstRate || 0) / 100);
    const other = Math.max(0, Number(quotForm.otherCharges || 0));
    const discVal = Math.max(0, Number(quotForm.discountAmount || 0));
    const totalGst = itemGst + pkgGst + delGst;
    const raw = Math.max(0, subtotal - discVal + totalGst + pkg + del + other);
    const roundOff = quotForm.roundOff !== '' && quotForm.roundOff !== null
      ? Number(quotForm.roundOff)
      : Number((Math.round(raw) - raw).toFixed(2));
    return {
      subtotal,
      totalGst,
      pkg,
      del,
      other,
      discVal,
      roundOff,
      grandTotal: Math.max(0, raw + roundOff)
    };
  }, [quotForm]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['cp-admin-orders'] });
    queryClient.invalidateQueries({ queryKey: ['cp-admin-accounts'] });
    queryClient.invalidateQueries({ queryKey: ['cp-pending-alerts'] });
  };

  // Mutations
  const sendQuotationMut = useMutation({
    mutationFn: ({ id, payload }) => api.post(`/customer-portal/admin/orders/${id}/send-quotation`, payload),
    onSuccess: () => {
      invalidateAll();
      setQuotationOrder(null);
      setConfirmState(null);
      Swal.fire({ icon: 'success', title: 'Quotation Sent', text: 'Customer can now review and accept this quotation.', timer: 2200, showConfirmButton: false });
    },
    onError: (err) => {
      setConfirmState(null);
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const convertToSOMut = useMutation({
    mutationFn: (id) => api.post(`/customer-portal/admin/orders/${id}/convert-to-sales-order`),
    onSuccess: () => {
      invalidateAll();
      setConfirmState(null);
      Swal.fire({ icon: 'success', title: 'Sales Order Raised!', text: 'Sales Order created in ERP and Cashfree payment unlocked for the customer.', timer: 2500, showConfirmButton: false });
    },
    onError: (err) => {
      setConfirmState(null);
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.error || err.message });
    }
  });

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

  const raiseInvoiceMut = useMutation({
    mutationFn: (id) => api.post(`/customer-portal/admin/orders/${id}/raise-invoice`),
    onSuccess: () => {
      invalidateAll();
      setConfirmState(null);
      Swal.fire({ icon: 'success', title: 'Invoice Raised!', text: 'Tax Invoice created & recorded under Customer Portal channel in Sales Reports.', timer: 2500, showConfirmButton: false });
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

  const openQuotationModal = (order) => {
    setQuotationOrder(order);
    setQuotForm({
      items: (order.items || []).map((it) => ({
        id: it.id,
        productId: it.productId,
        productName: it.productName,
        uomName: it.uomName,
        quantity: Number(it.quantity || 1),
        unitPrice: Number(it.unitPrice || 0),
        discountPercent: Number(it.discountPercent || 0),
        gstRate: Number(it.gstRate ?? 18)
      })),
      packingCharges: Number(order.packingCharges || 0),
      packingGstRate: Number(order.packingGstRate || 18),
      deliveryCharges: Number(order.deliveryCharges || 0),
      deliveryGstRate: Number(order.deliveryGstRate || 18),
      otherCharges: Number(order.otherCharges || 0),
      discountAmount: Number(order.discountAmount || 0),
      isInterState: Boolean(order.isInterState),
      roundOff: order.roundOff != null ? String(Number(order.roundOff)) : '',
      expectedDeliveryDate: toDateInput(order.expectedDeliveryDate || order.requestedDeliveryDate),
      deliveryMode: order.deliveryMode || 'Road Transport',
      adminQuotationNote: order.adminQuotationNote || ''
    });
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

  const openManualPaymentModal = (order) => {
    setPaymentOrder(order);
    setPaymentForm({
      paymentStatus: ['PAID', 'SUCCESS'].includes(order.paymentStatus) ? 'SUCCESS' : 'SUCCESS',
      paidAmount: String(Number(order.grandTotal || 0)),
      paymentMethod: order.paymentMethod || 'CASHFREE_UPI',
      paymentChannel: order.paymentChannel || 'UPI',
      paymentReference: order.paymentReference || '',
      note: ''
    });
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

  return (
    <div className="w-full max-w-full overflow-x-hidden px-2 sm:px-3 py-2 space-y-2.5 text-xs">
      <DashboardBackButton />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <ShoppingBag className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
                Customer Portal Orders &amp; Access
              </h1>
              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${
                cashfreeInfo.configured
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300'
              }`}>
                <CreditCard className="w-3 h-3" />
                Cashfree {cashfreeInfo.configured ? cashfreeInfo.env : 'Sandbox Simulator'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Manage customer login credentials, auto-generated links, quotations, Sales Order conversion &amp; Cashfree settlements
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/customer-portal/login', '_blank')}
            className="h-7.5 px-2.5 rounded-lg text-[11px] font-semibold border-indigo-200 text-indigo-700 bg-indigo-50/60 hover:bg-indigo-100"
          >
            <ExternalLink className="w-3.5 h-3.5 mr-1" />
            Open Customer Storefront
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { refetchOrders(); refetchAccounts(); }}
            className="h-7.5 px-2 rounded-lg text-[11px]"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => openAccountModal(null)}
            className="h-7.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold"
          >
            <UserPlus className="w-3.5 h-3.5 mr-1" />
            Add Customer Portal Access
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {[
          { label: 'Total Orders', val: summary.totalOrders || 0, color: 'text-slate-900 dark:text-white', filter: 'ALL' },
          { label: 'Order Placed', val: summary.orderPlacedCount ?? summary.requestedCount ?? 0, color: 'text-amber-600', filter: 'ORDER_PLACED' },
          { label: 'Waiting Dispatch', val: summary.waitingDispatchCount || 0, color: 'text-emerald-600', filter: 'WAITING_FOR_DISPATCH' },
          { label: 'On Production', val: summary.onProductionCount || 0, color: 'text-orange-600', filter: 'ON_PRODUCTION' },
          { label: 'Out for Delivery', val: summary.outForDeliveryCount || 0, color: 'text-sky-600', filter: 'OUT_FOR_DELIVERY' },
          { label: 'Collected (Paid)', val: fmtINR(summary.totalPaid || 0), color: 'text-emerald-600', filter: 'PAID_ONLY' }
        ].map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => {
              setActiveTab('orders');
              if (k.filter === 'PAID_ONLY') {
                setStatusFilter('ALL');
                setPaymentFilter('PAID');
              } else {
                setStatusFilter(k.filter);
                setPaymentFilter('ALL');
              }
            }}
            className="text-left bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2.5 shadow-2xs hover:border-indigo-400 transition-all cursor-pointer min-w-0"
          >
            <div className="text-[9.5px] font-bold uppercase text-slate-400 truncate">{k.label}</div>
            <div className={`text-sm sm:text-base font-black font-mono mt-0.5 truncate ${k.color}`}>{k.val}</div>
          </button>
        ))}
      </div>

      {/* Main Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'orders'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>Customer Orders &amp; Quotations ({orders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
            activeTab === 'accounts'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Customer Login Credentials &amp; Links ({accounts.filter(a => a.portalAccount).length}/{accounts.length})</span>
        </button>
      </div>

      {/* TAB 1: ORDERS & QUOTATION LIFECYCLE */}
      {activeTab === 'orders' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
          <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search order #, customer, phone, ref..."
                className="h-8 pl-8 text-xs rounded-lg"
              />
            </div>

            <div className="flex items-center flex-wrap gap-1.5">
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 px-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Workflow Stages</option>
                <option value="ORDER_PLACED">Order Placed (Needs Quote / SO)</option>
                <option value="QUOTATION_SENT">Quotation Sent</option>
                <option value="QUOTATION_ACCEPTED">Accepted (Ready for SO)</option>
                <option value="ORDER_RECEIVED">Order Received</option>
                <option value="WAITING_FOR_DISPATCH">Waiting for Dispatch (In Stock)</option>
                <option value="ON_PRODUCTION">Order is on Production</option>
                <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                <option value="DELIVERED">Marked as Delivered</option>
                <option value="INVOICED">Invoiced</option>
                <option value="QUOTATION_REJECTED">Rejected</option>
              </SearchableSelect>

              <SearchableSelect
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="h-8 px-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="ALL">All Payments</option>
                <option value="PAID">Paid / Success</option>
                <option value="UNPAID">Unpaid</option>
                <option value="PENDING">Pending</option>
                <option value="PARTIAL">Partial</option>
                <option value="FAILED">Failed</option>
              </SearchableSelect>
            </div>
          </div>

          {ordersLoading ? (
            <div className="p-8 text-center text-slate-400">Loading customer portal orders...</div>
          ) : filteredOrders.length === 0 ? (
            <div className="p-10 text-center text-slate-400">
              <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="font-bold text-slate-600 dark:text-slate-300">No customer portal orders found</p>
              <p className="text-[11px] mt-0.5">Share a customer portal link from the Credentials tab so customers can place orders.</p>
            </div>
          ) : (
            <>
              {/* Mobile & Tablet Cards (< 1024px) */}
              <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredOrders.map((order) => {
                  const st = STATUS_BADGE[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600' };
                  const paySt = PAYMENT_BADGE[order.paymentStatus] || PAYMENT_BADGE.UNPAID;
                  return (
                    <div key={order.id} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-bold text-indigo-600">{order.orderNumber}</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${st.cls}`}>{st.label}</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${paySt.cls}`}>{paySt.label}</span>
                          </div>
                          <p className="font-bold text-slate-900 dark:text-white mt-0.5">{order.customer?.name}</p>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-black text-slate-900 dark:text-white">{fmtINR(order.grandTotal)}</div>
                          <div className="text-[10px] text-slate-400">{order.items?.length || 0} item(s)</div>
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-1.5 pt-1">
                        <Button size="sm" variant="outline" onClick={() => setViewingOrder(order)} className="h-7 px-2 text-[10.5px]">
                          <Eye className="w-3 h-3 mr-1" /> View
                        </Button>
                        {['ORDER_PLACED', 'REQUESTED', 'QUOTATION_SENT'].includes(order.status) && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=QUOTATION&from=/customer-portal-admin`)}
                              className="h-7 px-2 text-[10.5px] bg-indigo-600 text-white font-bold"
                            >
                              <Send className="w-3 h-3 mr-1" /> Quote
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`)}
                              className="h-7 px-2 text-[10.5px] bg-purple-600 text-white font-bold"
                            >
                              <CheckCircle2 className="w-3 h-3 mr-1" /> Convert SO
                            </Button>
                          </>
                        )}
                        {order.status === 'QUOTATION_ACCEPTED' && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`)}
                              className="h-7 px-2 text-[10.5px] bg-purple-600 text-white font-bold"
                            >
                              <CheckCircle2 className="w-3 h-3 mr-1" /> Sales Order (/sales/order)
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmState({
                                title: 'Convert Quotation to Sales Order?',
                                message: `Create ERP Sales Order for ${order.customer?.name} (${fmtINR(order.grandTotal)}). System will auto-check stock and set Waiting for Dispatch or Order is on Production.`,
                                confirmLabel: 'Yes, Convert to SO',
                                tone: 'indigo',
                                onConfirm: () => convertToSOMut.mutate(order.id)
                              })}
                              className="h-7 px-2 text-[10.5px] border-purple-200 text-purple-700"
                            >
                              Quick SO
                            </Button>
                          </>
                        )}
                        {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED'].includes(order.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openDeliveryModal(order, 'OUT_FOR_DELIVERY')}
                            className="h-7 px-2 text-[10.5px] border-sky-200 text-sky-700 font-bold"
                          >
                            <Truck className="w-3 h-3 mr-1" /> Out for Delivery
                          </Button>
                        )}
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
                            className="h-7 px-2 text-[10.5px] bg-teal-600 text-white font-bold"
                          >
                            <CheckCircle2 className="w-3 h-3 mr-1" /> Mark Delivered
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => openManualPaymentModal(order)} className="h-7 px-2 text-[10.5px]">
                          <CreditCard className="w-3 h-3 mr-1" /> Payment
                        </Button>
                        {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED', 'OUT_FOR_DELIVERY', 'DISPATCHED', 'DELIVERED'].includes(order.status) && !order.erpInvoiceId && (
                          <Button
                            size="sm"
                            onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=INVOICE&from=/customer-portal-admin`)}
                            className="h-7 px-2 text-[10.5px] bg-emerald-600 text-white font-bold"
                          >
                            <Receipt className="w-3 h-3 mr-1" /> Invoice (/sales/order)
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table View (>= 1024px) */}
              <div className="hidden lg:block w-full overflow-hidden">
                <Table containerClassName="none" className="w-full table-fixed text-[11px] border-collapse">
                  <colgroup>
                    <col style={{ width: '10%' }} />
                    <col style={{ width: '15%' }} />
                    <col style={{ width: '14%' }} />
                    <col style={{ width: '11%' }} />
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '25%' }} />
                  </colgroup>
                  <TableHeader className="bg-slate-50/90 dark:bg-slate-950/70 text-[10px] font-bold uppercase text-slate-500">
                    <TableRow>
                      <TableHead className="h-8 px-2">Order #</TableHead>
                      <TableHead className="h-8 px-2">Customer</TableHead>
                      <TableHead className="h-8 px-2">Charges &amp; Tax</TableHead>
                      <TableHead className="h-8 px-2 text-right">Grand Total</TableHead>
                      <TableHead className="h-8 px-2 text-center">Workflow Stage</TableHead>
                      <TableHead className="h-8 px-2 text-center">Payment Status</TableHead>
                      <TableHead className="h-8 px-2 text-center">Manage Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredOrders.map((order) => {
                      const st = STATUS_BADGE[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600' };
                      const paySt = PAYMENT_BADGE[order.paymentStatus] || PAYMENT_BADGE.UNPAID;
                      const isPaid = ['PAID', 'SUCCESS'].includes(order.paymentStatus);

                      return (
                        <TableRow key={order.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <TableCell className="px-2 py-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => setViewingOrder(order)}
                              className="font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline truncate block max-w-full cursor-pointer"
                            >
                              {order.orderNumber}
                            </button>
                            <div className="text-[9.5px] text-slate-400 truncate">
                              {new Date(order.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })}
                            </div>
                          </TableCell>

                          <TableCell className="px-2 py-1.5 min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white truncate">{order.customer?.name}</div>
                            <div className="text-[9.5px] text-slate-400 truncate">
                              @{order.portalAccount?.username || 'portal'} • {order.items?.length || 0} item(s)
                            </div>
                          </TableCell>

                          <TableCell className="px-2 py-1.5 min-w-0 text-[9.5px] font-mono text-slate-600 dark:text-slate-300">
                            <div className="truncate">GST: {fmtINR(order.gstAmount)}</div>
                            <div className="truncate text-slate-400">
                              Pkg: ₹{Number(order.packingCharges || 0).toFixed(0)} • Del: ₹{Number(order.deliveryCharges || 0).toFixed(0)}
                            </div>
                          </TableCell>

                          <TableCell className="px-2 py-1.5 text-right font-mono font-black text-slate-900 dark:text-white truncate">
                            {fmtINR(order.grandTotal)}
                          </TableCell>

                          <TableCell className="px-1.5 py-1.5 text-center">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold border max-w-full truncate ${st.cls}`}>
                              {st.label}
                            </span>
                          </TableCell>

                          <TableCell className="px-1.5 py-1.5 text-center min-w-0">
                            <button
                              type="button"
                              onClick={() => openManualPaymentModal(order)}
                              title="Click to manually update payment status"
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold border cursor-pointer max-w-full truncate ${paySt.cls}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPaid ? 'bg-emerald-600' : 'bg-amber-500'}`} />
                              <span className="truncate">{paySt.label}</span>
                            </button>
                            {order.paymentChannel && (
                              <div className="text-[8.5px] font-mono text-slate-400 mt-0.5 truncate">
                                {order.paymentChannel} {order.paymentReference ? `• ${order.paymentReference}` : ''}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="px-2 py-1.5 text-center">
                            <div className="flex items-center justify-center gap-1 flex-wrap">
                              <Button size="sm" variant="outline" onClick={() => setViewingOrder(order)} className="h-6.5 px-1.5 text-[10px]">
                                <Eye className="w-3 h-3" />
                              </Button>

                              {['ORDER_PLACED', 'REQUESTED', 'QUOTATION_SENT'].includes(order.status) && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=QUOTATION&from=/customer-portal-admin`)}
                                    className="h-6.5 px-2 text-[10px] bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                                    title="Quote in /sales/order"
                                  >
                                    <Send className="w-3 h-3 mr-1" />
                                    Quote
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openQuotationModal(order)}
                                    className="h-6.5 px-1.5 text-[9.5px] border-indigo-200 text-indigo-600"
                                    title="Quick Inline Quote Modal (with Delivery Date & Mode)"
                                  >
                                    Quick
                                  </Button>
                                  <Button
                                    size="sm"
                                    onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`)}
                                    className="h-6.5 px-2 text-[10px] bg-purple-600 hover:bg-purple-700 text-white font-bold"
                                    title="Convert to Sales Order in /sales/order & run live stock check"
                                  >
                                    SO
                                  </Button>
                                </>
                              )}

                              {order.status === 'QUOTATION_ACCEPTED' && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`)}
                                    className="h-6.5 px-2 text-[10px] bg-purple-600 hover:bg-purple-700 text-white font-bold"
                                    title="Raise Sales Order in /sales/order"
                                  >
                                    <CheckCircle2 className="w-3 h-3 mr-1" />
                                    Raise SO
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setConfirmState({
                                      title: 'Quick Convert to Sales Order?',
                                      message: `Convert ${order.orderNumber} (${fmtINR(order.grandTotal)}) into an active ERP Sales Order? Live stock check will set Waiting for Dispatch or Order is on Production.`,
                                      confirmLabel: 'Raise Sales Order',
                                      tone: 'indigo',
                                      onConfirm: () => convertToSOMut.mutate(order.id)
                                    })}
                                    className="h-6.5 px-1.5 text-[9.5px] border-purple-200 text-purple-700"
                                    title="1-Click Convert to Sales Order"
                                  >
                                    Quick SO
                                  </Button>
                                </>
                              )}

                              {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED'].includes(order.status) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openDeliveryModal(order, 'OUT_FOR_DELIVERY')}
                                  className="h-6.5 px-2 text-[10px] border-sky-200 text-sky-700 font-bold"
                                  title="Allocate lot, enter delivery details & mark Out for Delivery"
                                >
                                  <Truck className="w-3 h-3 mr-1" />
                                  Dispatch/Lot
                                </Button>
                              )}

                              {['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(order.status) && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openDeliveryModal(order, 'OUT_FOR_DELIVERY')}
                                    className="h-6.5 px-1.5 text-[9.5px] border-sky-200 text-sky-700"
                                    title="Edit vehicle / LR / lot details"
                                  >
                                    <Truck className="w-3 h-3" />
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
                                    className="h-6.5 px-2 text-[10px] bg-teal-600 hover:bg-teal-700 text-white font-bold"
                                  >
                                    <CheckCircle2 className="w-3 h-3 mr-1" />
                                    Delivered
                                  </Button>
                                </>
                              )}

                              {['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED', 'OUT_FOR_DELIVERY', 'DISPATCHED', 'DELIVERED'].includes(order.status) && !order.erpInvoiceId && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => navigate(`/sales/order?portalOrderId=${order.id}&mode=INVOICE&from=/customer-portal-admin`)}
                                    className="h-6.5 px-2 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                    title="Raise Tax Invoice in /sales/order"
                                  >
                                    <Receipt className="w-3 h-3 mr-1" />
                                    Invoice
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setConfirmState({
                                      title: 'Quick Raise Tax Invoice (Delivered)?',
                                      message: `Mark order ${order.orderNumber} as Delivered and raise Tax Invoice (${fmtINR(order.grandTotal)}) into Sales Reports?`,
                                      confirmLabel: 'Raise Invoice',
                                      tone: 'emerald',
                                      onConfirm: () => raiseInvoiceMut.mutate(order.id)
                                    })}
                                    className="h-6.5 px-1.5 text-[9.5px] border-emerald-200 text-emerald-700"
                                    title="1-Click Raise Invoice"
                                  >
                                    Quick INV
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

      {/* MODAL: QUOTATION PRICING & CHARGES EDITOR */}
      {quotationOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm text-slate-900 dark:text-white">
                  Prepare &amp; Send Quotation — {quotationOrder.orderNumber}
                </h3>
                <p className="text-[11px] text-slate-500">{quotationOrder.customer?.name} • Set rates, GST, Packing &amp; Delivery charges</p>
              </div>
              <button type="button" onClick={() => setQuotationOrder(null)} className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3">
              <div className="space-y-2">
                {quotForm.items.map((it, idx) => (
                  <div key={it.id || idx} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <div className="sm:col-span-5">
                      <div className="font-bold text-slate-900 dark:text-white truncate">{it.productName}</div>
                      <div className="text-[10px] text-slate-400">Qty: {it.quantity} {it.uomName}</div>
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="text-[9.5px] text-slate-500">Rate (₹)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={it.unitPrice}
                        onChange={(e) => {
                          const next = [...quotForm.items];
                          next[idx] = { ...next[idx], unitPrice: e.target.value };
                          setQuotForm({ ...quotForm, items: next });
                        }}
                        className="h-7.5 text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="text-[9.5px] text-slate-500">Disc %</Label>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        value={it.discountPercent}
                        onChange={(e) => {
                          const next = [...quotForm.items];
                          next[idx] = { ...next[idx], discountPercent: e.target.value };
                          setQuotForm({ ...quotForm, items: next });
                        }}
                        className="h-7.5 text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Label className="text-[9.5px] text-slate-500">GST Rate %</Label>
                      <Input
                        type="number"
                        min="0"
                        value={it.gstRate}
                        onChange={(e) => {
                          const next = [...quotForm.items];
                          next[idx] = { ...next[idx], gstRate: e.target.value };
                          setQuotForm({ ...quotForm, items: next });
                        }}
                        className="h-7.5 text-xs font-mono"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <div>
                  <Label className="text-[10px]">Packing Charges (₹)</Label>
                  <Input type="number" min="0" value={quotForm.packingCharges} onChange={(e) => setQuotForm({ ...quotForm, packingCharges: e.target.value })} className="h-8 text-xs font-mono" />
                </div>
                <div>
                  <Label className="text-[10px]">Packing GST %</Label>
                  <Input type="number" min="0" value={quotForm.packingGstRate} onChange={(e) => setQuotForm({ ...quotForm, packingGstRate: e.target.value })} className="h-8 text-xs font-mono" />
                </div>
                <div>
                  <Label className="text-[10px]">Delivery Charges (₹)</Label>
                  <Input type="number" min="0" value={quotForm.deliveryCharges} onChange={(e) => setQuotForm({ ...quotForm, deliveryCharges: e.target.value })} className="h-8 text-xs font-mono" />
                </div>
                <div>
                  <Label className="text-[10px]">Delivery GST %</Label>
                  <Input type="number" min="0" value={quotForm.deliveryGstRate} onChange={(e) => setQuotForm({ ...quotForm, deliveryGstRate: e.target.value })} className="h-8 text-xs font-mono" />
                </div>
                <div>
                  <Label className="text-[10px]">Other Charges (₹)</Label>
                  <Input type="number" min="0" value={quotForm.otherCharges} onChange={(e) => setQuotForm({ ...quotForm, otherCharges: e.target.value })} className="h-8 text-xs font-mono" />
                </div>
                <div>
                  <Label className="text-[10px]">Extra Discount (₹)</Label>
                  <Input type="number" min="0" value={quotForm.discountAmount} onChange={(e) => setQuotForm({ ...quotForm, discountAmount: e.target.value })} className="h-8 text-xs font-mono" />
                </div>
                <div>
                  <Label className="text-[10px]">Round Off (Auto if blank)</Label>
                  <Input type="number" step="0.01" value={quotForm.roundOff} onChange={(e) => setQuotForm({ ...quotForm, roundOff: e.target.value })} placeholder="Auto" className="h-8 text-xs font-mono" />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                    <input type="checkbox" checked={quotForm.isInterState} onChange={(e) => setQuotForm({ ...quotForm, isInterState: e.target.checked })} />
                    <span>Inter-State IGST</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <Label className="text-[10px]">Expected Delivery Date</Label>
                  <Input
                    type="date"
                    value={quotForm.expectedDeliveryDate}
                    onChange={(e) => setQuotForm({ ...quotForm, expectedDeliveryDate: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                <div>
                  <Label className="text-[10px]">Mode of Delivery</Label>
                  <SearchableSelect
                    value={quotForm.deliveryMode}
                    onChange={(e) => setQuotForm({ ...quotForm, deliveryMode: e.target.value })}
                    className="w-full h-8 px-2 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {DELIVERY_MODES.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </SearchableSelect>
                </div>
              </div>

              <div>
                <Label className="text-[10px]">Quotation Notes / Terms for Customer</Label>
                <Input
                  value={quotForm.adminQuotationNote}
                  onChange={(e) => setQuotForm({ ...quotForm, adminQuotationNote: e.target.value })}
                  placeholder="Delivery timeline, packing details, payment terms..."
                  className="h-8 text-xs"
                />
              </div>

              <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
                <div><span className="text-[9.5px] text-slate-500 block">Taxable</span><strong>{fmtINR(quotPreview.subtotal)}</strong></div>
                <div><span className="text-[9.5px] text-slate-500 block">GST Total</span><strong>{fmtINR(quotPreview.totalGst)}</strong></div>
                <div><span className="text-[9.5px] text-slate-500 block">Pkg + Del</span><strong>{fmtINR(quotPreview.pkg + quotPreview.del)}</strong></div>
                <div><span className="text-[9.5px] text-slate-500 block">Round Off</span><strong>{quotPreview.roundOff >= 0 ? `+${quotPreview.roundOff}` : quotPreview.roundOff}</strong></div>
                <div><span className="text-[9.5px] text-indigo-600 block font-sans font-bold">Grand Total</span><strong className="text-indigo-700 dark:text-indigo-300 text-sm">{fmtINR(quotPreview.grandTotal)}</strong></div>
              </div>
            </div>

            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setQuotationOrder(null)}>Cancel</Button>
              <Button
                size="sm"
                onClick={() => setConfirmState({
                  title: 'Send Quotation to Customer?',
                  message: `Send Quotation for ${quotationOrder.orderNumber} totaling ${fmtINR(quotPreview.grandTotal)} (including GST, packing charges, delivery & round-off)? Customer will need to accept it before a Sales Order can be raised.`,
                  confirmLabel: 'Confirm & Send Quotation',
                  tone: 'indigo',
                  onConfirm: () => sendQuotationMut.mutate({ id: quotationOrder.id, payload: quotForm })
                })}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
              >
                <Send className="w-3.5 h-3.5 mr-1" /> Send Quotation
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MANUAL PAYMENT OVERRIDE */}
      {paymentOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-black text-sm text-slate-900 dark:text-white">
                Manual Payment Status — {paymentOrder.orderNumber}
              </h3>
              <button type="button" onClick={() => setPaymentOrder(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-2.5">
              <div>
                <Label className="text-[10px]">Payment Status</Label>
                <SearchableSelect
                  value={paymentForm.paymentStatus}
                  onChange={(e) => setPaymentForm({ ...paymentForm, paymentStatus: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                >
                  <option value="SUCCESS">SUCCESS / PAID (Green)</option>
                  <option value="PAID">PAID (Green)</option>
                  <option value="PARTIAL">PARTIAL</option>
                  <option value="PENDING">PENDING</option>
                  <option value="UNPAID">UNPAID</option>
                  <option value="FAILED">FAILED</option>
                </SearchableSelect>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[10px]">Channel / Mode</Label>
                  <SearchableSelect
                    value={paymentForm.paymentChannel}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paymentChannel: e.target.value, paymentMethod: e.target.value })}
                    className="w-full h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                  >
                    <option value="QR">QR Code Scan</option>
                    <option value="UPI">UPI</option>
                    <option value="CREDIT_CARD">Credit Card</option>
                    <option value="DEBIT_CARD">Debit / ATM Card</option>
                    <option value="NET_BANKING">NetBanking</option>
                    <option value="BANK_TRANSFER">Bank / NEFT / RTGS</option>
                    <option value="CASH">Cash</option>
                  </SearchableSelect>
                </div>
                <div>
                  <Label className="text-[10px]">Paid Amount (₹)</Label>
                  <Input
                    type="number"
                    value={paymentForm.paidAmount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, paidAmount: e.target.value })}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <Label className="text-[10px]">Transaction / UTR Reference</Label>
                <Input
                  value={paymentForm.paymentReference}
                  onChange={(e) => setPaymentForm({ ...paymentForm, paymentReference: e.target.value })}
                  placeholder="Cashfree Pay ID / UTR / Cheque #"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div>
                <Label className="text-[10px]">Admin Note</Label>
                <Input
                  value={paymentForm.note}
                  onChange={(e) => setPaymentForm({ ...paymentForm, note: e.target.value })}
                  placeholder="Optional verification note..."
                  className="h-8 text-xs"
                />
              </div>
            </div>
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setPaymentOrder(null)}>Cancel</Button>
              <Button
                size="sm"
                onClick={() => setConfirmState({
                  title: 'Confirm Manual Payment Status Update?',
                  message: `Update payment status of ${paymentOrder.orderNumber} to ${paymentForm.paymentStatus} (${fmtINR(paymentForm.paidAmount)}) via ${paymentForm.paymentChannel}? This also syncs with linked ERP Sales Orders/Invoices.`,
                  confirmLabel: 'Save Payment Status',
                  tone: 'emerald',
                  onConfirm: () => manualPaymentMut.mutate({ id: paymentOrder.id, payload: paymentForm })
                })}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                Save Payment
              </Button>
            </div>
          </div>
        </div>
      )}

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

      {/* MODAL: VIEW ORDER SUMMARY DETAILS */}
      {viewingOrder && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="font-black text-sm text-slate-900 dark:text-white">
                  Portal Order Summary — {viewingOrder.orderNumber}
                </h3>
                <p className="text-[11px] text-slate-500">{viewingOrder.customer?.name} • {viewingOrder.customer?.phone}</p>
              </div>
              <button type="button" onClick={() => setViewingOrder(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border rounded-xl overflow-hidden">
                {(viewingOrder.items || []).map((it) => {
                  const avail = Number(it.product?.currentStock ?? 0);
                  const inStk = avail >= Number(it.quantity || 0);
                  return (
                    <div key={it.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">{it.productName}</div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap">
                          <span>{it.quantity} {it.uomName} × {fmtINR(it.unitPrice)} • GST {Number(it.gstRate)}%</span>
                          {it.product && (
                            <span className={`px-1.5 py-0.2 rounded-full font-bold text-[9.5px] ${inStk ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'}`}>
                              {inStk ? `In Stock (${avail})` : `Shortage (Avl ${avail})`}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="font-mono font-bold text-right shrink-0">{fmtINR(it.lineTotal)}</div>
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 font-mono text-[11px]">
                <div>Subtotal: <strong>{fmtINR(viewingOrder.subtotal)}</strong></div>
                <div>GST Total: <strong>{fmtINR(viewingOrder.gstAmount)}</strong></div>
                <div>Packing: <strong>{fmtINR(viewingOrder.packingCharges)}</strong></div>
                <div>Delivery: <strong>{fmtINR(viewingOrder.deliveryCharges)}</strong></div>
                <div>Round Off: <strong>{Number(viewingOrder.roundOff || 0)}</strong></div>
                <div className="text-indigo-600 font-black">Grand Total: {fmtINR(viewingOrder.grandTotal)}</div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-0.5">
                  <strong className="block text-[10px] uppercase text-slate-400">Shipping &amp; Billing</strong>
                  <div><strong>Ship-To:</strong> {viewingOrder.deliveryAddress || '—'}</div>
                  <div><strong>Bill-To:</strong> {viewingOrder.billToAddress || '—'}</div>
                  <div><strong>Delivery Date:</strong> {viewingOrder.expectedDeliveryDate ? new Date(viewingOrder.expectedDeliveryDate).toLocaleDateString('en-IN') : (viewingOrder.requestedDeliveryDate ? new Date(viewingOrder.requestedDeliveryDate).toLocaleDateString('en-IN') : '—')}</div>
                  <div><strong>Mode:</strong> {viewingOrder.deliveryMode || '—'}</div>
                </div>
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-0.5">
                  <strong className="block text-[10px] uppercase text-slate-400">Dispatch &amp; Lot Details</strong>
                  <div><strong>Transporter:</strong> {viewingOrder.transporterName || '—'}</div>
                  <div><strong>Vehicle No:</strong> {viewingOrder.vehicleNo || '—'}</div>
                  <div><strong>Docket / LR No:</strong> {viewingOrder.lrNo || '—'}</div>
                  <div><strong>e-Way Bill / Lot:</strong> {viewingOrder.ewayBillNo || '—'} {viewingOrder.allocatedLotNo ? `• Lot: ${viewingOrder.allocatedLotNo}` : ''}</div>
                </div>
              </div>
              {(viewingOrder.customerNote || viewingOrder.adminQuotationNote) && (
                <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-[11px] space-y-1">
                  {viewingOrder.customerNote && <div><strong>Customer Note:</strong> {viewingOrder.customerNote}</div>}
                  {viewingOrder.adminQuotationNote && <div><strong>Quotation Note:</strong> {viewingOrder.adminQuotationNote}</div>}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
