import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import {
  ShoppingBag, ShoppingCart, Search, Star, Flame, TrendingDown, Layers,
  Plus, Minus, Trash2, LogOut, CheckCircle2, CreditCard,
  QrCode, Smartphone, ShieldCheck, AlertTriangle, X, Package,
  Info, Lock, Check, Truck, Calendar, Factory
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Swal from 'sweetalert2';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

const fmtINR = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const DELIVERY_MODES = [
  'Road Transport',
  'Rail Cargo',
  'Air Cargo',
  'Express Courier',
  'Customer Self-Pickup'
];

const PAYMENT_UNLOCKED_STATUSES = [
  'ORDER_RECEIVED',
  'WAITING_FOR_DISPATCH',
  'ON_PRODUCTION',
  'SALES_ORDER_RAISED',
  'OUT_FOR_DELIVERY',
  'DISPATCHED',
  'DELIVERED',
  'INVOICED'
];

const ORDER_STATUS_META = {
  ORDER_PLACED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300' },
  REQUESTED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300' },
  QUOTATION_SENT: { label: 'Price Quote Received (Action Needed)', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300' },
  QUOTATION_ACCEPTED: { label: 'Quotation Accepted • Awaiting SO', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300' },
  QUOTATION_REJECTED: { label: 'Quotation Declined', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300' },
  ORDER_RECEIVED: { label: 'Order Received', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300' },
  WAITING_FOR_DISPATCH: { label: 'Waiting for Dispatch', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300' },
  ON_PRODUCTION: { label: 'Order is on Production', cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300' },
  SALES_ORDER_RAISED: { label: 'Order Received • Ready to Pay', cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300' },
  DISPATCHED: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300' },
  DELIVERED: { label: 'Marked as Delivered', cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300' },
  INVOICED: { label: 'Delivered & Invoiced', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 border-slate-200' }
};

function OrderLifecycleTimeline({ order }) {
  const s = order.status;
  const isRejectedOrCancelled = s === 'QUOTATION_REJECTED' || s === 'CANCELLED';
  if (isRejectedOrCancelled) return null;

  const isOnProd = s === 'ON_PRODUCTION';
  const stageRank = (() => {
    if (['DELIVERED', 'INVOICED'].includes(s)) return 5;
    if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) return 4;
    if (['WAITING_FOR_DISPATCH', 'ON_PRODUCTION'].includes(s)) return 3;
    if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(s)) return 2;
    return 1; // ORDER_PLACED, REQUESTED, QUOTATION_SENT, QUOTATION_ACCEPTED
  })();

  const steps = [
    { rank: 1, label: 'Order Placed', icon: ShoppingBag },
    { rank: 2, label: 'Order Received', icon: CheckCircle2 },
    {
      rank: 3,
      label: isOnProd ? 'Order is on Production' : 'Waiting for Dispatch',
      icon: isOnProd ? Factory : Package,
      isProd: isOnProd
    },
    { rank: 4, label: 'Out for Delivery', icon: Truck },
    { rank: 5, label: 'Delivered', icon: ShieldCheck }
  ];

  return (
    <div className="pt-2 pb-1 px-1 overflow-x-auto">
      <div className="flex items-start justify-between min-w-[460px] gap-1 relative">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const completed = stageRank > step.rank || (stageRank === 5 && step.rank === 5);
          const current = stageRank === step.rank && stageRank !== 5;
          const circleCls = completed
            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
            : current
            ? step.isProd
              ? 'bg-orange-500 text-white border-orange-500 ring-4 ring-orange-100 dark:ring-orange-950/60'
              : 'bg-indigo-600 text-white border-indigo-600 ring-4 ring-indigo-100 dark:ring-indigo-950/60'
            : 'bg-white dark:bg-slate-900 text-slate-400 border-slate-200 dark:border-slate-700';

          const lineCls = stageRank > step.rank
            ? 'bg-emerald-500'
            : 'bg-slate-200 dark:bg-slate-800';

          return (
            <div key={step.rank} className="flex-1 flex flex-col items-center relative">
              {idx < steps.length - 1 && (
                <div className={`hidden sm:block absolute top-3.5 left-1/2 w-full h-0.5 ${lineCls}`} />
              )}
              <div className={`relative z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all ${circleCls}`}>
                <Icon className="w-3.5 h-3.5" />
              </div>
              <span className={`mt-1 text-[9.5px] font-bold text-center leading-tight px-0.5 ${
                current
                  ? (step.isProd ? 'text-orange-700 dark:text-orange-300' : 'text-indigo-700 dark:text-indigo-300')
                  : completed
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-400'
              }`}>
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CustomerPortalStorePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    token, account, customer, cart,
    clearSession, addToCart, updateCartQty, removeFromCart, clearCart
  } = useCustomerPortalStore();

  useEffect(() => {
    if (!token) {
      navigate('/customer-portal/login', { replace: true });
    }
  }, [token, navigate]);

  const [activeView, setActiveView] = useState('catalog'); // 'catalog' | 'orders'
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryId, setCategoryId] = useState('ALL');
  const [subcategoryId, setSubcategoryId] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState('all'); // 'all' | 'top_selling' | 'top_rated' | 'low_cost' | 'in_stock'
  const [sortBy, setSortBy] = useState('popular');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [orderType, setOrderType] = useState('ORDER'); // 'ORDER' | 'QUOTATION'
  const [deliveryAddress, setDeliveryAddress] = useState(customer?.address || '');
  const [billToAddress, setBillToAddress] = useState(customer?.address || '');
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(() => {
    const d = new Date(Date.now() + 2 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [deliveryMode, setDeliveryMode] = useState('Road Transport');
  const [customerNote, setCustomerNote] = useState('');

  // Confirmation Alert Modal (for Important Decisions: Submit Order, Accept Quotation, Reject Quotation)
  const [decisionAlert, setDecisionAlert] = useState(null);

  // Cashfree Payment Modal State
  const [cashfreeModal, setCashfreeModal] = useState(null);
  const [payChannel, setPayChannel] = useState('QR'); // 'QR' | 'UPI' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'NET_BANKING'
  const [upiIdInput, setUpiIdInput] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [cfProcessing, setCfProcessing] = useState(false);

  const { data: profileRes } = useQuery({
    queryKey: ['cp-profile'],
    queryFn: () => customerApi.get('/customer-portal/auth/me').then((r) => r.data),
    enabled: Boolean(token)
  });

  const { data: catalogRes, isLoading: catalogLoading } = useQuery({
    queryKey: ['cp-catalog'],
    queryFn: () => customerApi.get('/customer-portal/catalog').then((r) => r.data),
    enabled: Boolean(token)
  });

  const { data: myOrders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ['cp-my-orders'],
    queryFn: () => customerApi.get('/customer-portal/orders').then((r) => r.data || []),
    enabled: Boolean(token),
    refetchInterval: 30000,
    refetchOnWindowFocus: true
  });

  const company = profileRes?.company;
  const products = useMemo(() => catalogRes?.products || [], [catalogRes]);
  const categories = catalogRes?.categories || [];
  const subcategories = useMemo(() => catalogRes?.subcategories || [], [catalogRes]);

  const availableSubcategories = useMemo(() => {
    if (categoryId === 'ALL') return subcategories;
    return subcategories.filter((s) => s.categoryId === categoryId);
  }, [subcategories, categoryId]);

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (searchTerm.trim()) {
      list = fuzzyFilterAndSort(list, searchTerm, (p) => [
        p.name,
        p.code,
        p.sku,
        p.categoryName,
        p.subcategoryName,
        p.brand,
      ]);
    }
    if (categoryId !== 'ALL') {
      list = list.filter((p) => p.categoryId === categoryId);
    }
    if (subcategoryId !== 'ALL') {
      list = list.filter((p) => p.subcategoryId === subcategoryId);
    }
    if (minPrice !== '' && !isNaN(Number(minPrice))) {
      list = list.filter((p) => Number(p.salePrice) >= Number(minPrice));
    }
    if (maxPrice !== '' && !isNaN(Number(maxPrice))) {
      list = list.filter((p) => Number(p.salePrice) <= Number(maxPrice));
    }

    if (quickFilter === 'top_selling') {
      list = list.filter((p) => p.unitsSold > 0);
    } else if (quickFilter === 'top_rated') {
      list = list.filter((p) => p.avgRating > 0);
    } else if (quickFilter === 'low_cost') {
      list = list.filter((p) => Number(p.salePrice) > 0);
    } else if (quickFilter === 'in_stock') {
      list = list.filter((p) => p.currentStock > 0);
    }

    const effectiveSort =
      quickFilter === 'low_cost' && sortBy === 'popular' ? 'price_asc' : sortBy;

    if (effectiveSort === 'price_asc') list.sort((a, b) => a.salePrice - b.salePrice);
    else if (effectiveSort === 'price_desc') list.sort((a, b) => b.salePrice - a.salePrice);
    else if (effectiveSort === 'rating') list.sort((a, b) => (b.avgRating - a.avgRating) || (b.ratingCount - a.ratingCount) || (b.unitsSold - a.unitsSold));
    else if (effectiveSort === 'popular') list.sort((a, b) => (b.unitsSold - a.unitsSold) || (b.avgRating - a.avgRating));
    else if (effectiveSort === 'name_asc') list.sort((a, b) => a.name.localeCompare(b.name));
    else if (effectiveSort === 'newest') list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return list;
  }, [products, searchTerm, categoryId, subcategoryId, minPrice, maxPrice, quickFilter, sortBy]);

  const cartTotals = useMemo(() => {
    let subtotal = 0;
    let gst = 0;
    for (const item of cart) {
      const taxable = Number(item.quantity || 1) * Number(item.salePrice || 0);
      const tax = taxable * (Number(item.gstRate || 0) / 100);
      subtotal += taxable;
      gst += tax;
    }
    const raw = subtotal + gst;
    const roundOff = Number((Math.round(raw) - raw).toFixed(2));
    return {
      subtotal,
      gst,
      roundOff,
      estimatedTotal: Math.max(0, raw + roundOff),
      count: cart.reduce((sum, i) => sum + Number(i.quantity || 0), 0)
    };
  }, [cart]);

  // Mutations
  const submitCartMut = useMutation({
    mutationFn: () =>
      customerApi.post('/customer-portal/orders', {
        items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        orderType,
        deliveryAddress,
        billToAddress: billToAddress || deliveryAddress,
        requestedDeliveryDate: requestedDeliveryDate || null,
        deliveryMode,
        customerNote
      }),
    onSuccess: (res) => {
      clearCart();
      setCustomerNote('');
      setDecisionAlert(null);
      setMobileCartOpen(false);
      setActiveView('orders');
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders'] });
      Swal.fire({
        icon: 'success',
        title: orderType === 'QUOTATION' ? 'Quotation Request Placed!' : 'Sale Order Placed!',
        text: `Order ${res.data.orderNumber} is now Order Placed. Seller will share price quote with confirmed delivery date & mode of delivery.`,
        timer: 3000,
        showConfirmButton: false
      });
    },
    onError: (err) => {
      setDecisionAlert(null);
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const respondQuotationMut = useMutation({
    mutationFn: ({ id, action, note }) =>
      customerApi.post(`/customer-portal/orders/${id}/respond-quotation`, { action, note }),
    onSuccess: (_res, vars) => {
      setDecisionAlert(null);
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders'] });
      Swal.fire({
        icon: vars.action === 'ACCEPT' ? 'success' : 'info',
        title: vars.action === 'ACCEPT' ? 'Quotation Accepted!' : 'Quotation Declined',
        text: vars.action === 'ACCEPT'
          ? 'Your acceptance is recorded. Once the supplier raises a Sales Order, Cashfree payment will open.'
          : 'You declined this quotation.',
        timer: 2600,
        showConfirmButton: false
      });
    },
    onError: (err) => {
      setDecisionAlert(null);
      Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const rateProductMut = useMutation({
    mutationFn: ({ productId, rating }) => customerApi.post(`/customer-portal/catalog/${productId}/rating`, { rating }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cp-catalog'] });
    }
  });

  const openCashfreeCheckout = async (order) => {
    setCfProcessing(true);
    try {
      const res = await customerApi.post(`/customer-portal/orders/${order.id}/payment/initiate`, {
        preferredChannel: payChannel
      });
      setCashfreeModal({
        order,
        session: res.data
      });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Payment Not Available', text: err.response?.data?.error || err.message });
    } finally {
      setCfProcessing(false);
    }
  };

  const confirmCashfreePayment = async () => {
    if (!cashfreeModal) return;
    setCfProcessing(true);
    try {
      const refHint = payChannel === 'UPI' && upiIdInput
        ? `UPI:${upiIdInput}`
        : ((payChannel === 'CREDIT_CARD' || payChannel === 'DEBIT_CARD') && cardLast4
          ? `${payChannel}:****${cardLast4.slice(-4)}`
          : `${payChannel}_${Date.now().toString().slice(-6)}`);

      const res = await customerApi.post(`/customer-portal/orders/${cashfreeModal.order.id}/payment/verify`, {
        paymentChannel: payChannel,
        paymentReference: refHint,
        simulateOutcome: 'SUCCESS'
      });

      queryClient.invalidateQueries({ queryKey: ['cp-my-orders'] });
      setCashfreeModal(null);
      setUpiIdInput('');
      setCardLast4('');

      if (res.data?.success) {
        Swal.fire({
          icon: 'success',
          title: 'Payment Success (PAID)!',
          text: `${fmtINR(cashfreeModal.order.grandTotal)} received via Cashfree (${payChannel}). Status is now PAID.`,
          timer: 2800,
          showConfirmButton: false
        });
      }
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Verification Failed', text: err.response?.data?.error || err.message });
    } finally {
      setCfProcessing(false);
    }
  };

  const pendingActionCount = myOrders.filter(
    (o) => o.status === 'QUOTATION_SENT' || (PAYMENT_UNLOCKED_STATUSES.includes(o.status) && !['PAID', 'SUCCESS'].includes(o.paymentStatus))
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Standalone Customer Portal Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-2xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="font-black text-sm tracking-tight truncate">
                {company?.companyName || 'Storefront Portal'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                Welcome, <strong className="text-indigo-600">{customer?.name}</strong> (@{account?.username})
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setActiveView('catalog')}
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeView === 'catalog'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              POS Catalog
            </button>

            <button
              type="button"
              onClick={() => setActiveView('orders')}
              className={`relative px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                activeView === 'orders'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span>My Orders</span>
              {pendingActionCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-amber-500 text-white">
                  {pendingActionCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="lg:hidden relative px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>{cartTotals.count}</span>
            </button>

            <button
              type="button"
              onClick={() => { clearSession(); navigate('/customer-portal/login', { replace: true }); }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl w-full mx-auto px-3 sm:px-5 py-3 flex-1">
        {/* B2B Ordering, Packing & Delivery Policy Banner */}
        <div className="mb-3 px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-50 via-violet-50 to-sky-50 dark:from-indigo-950/50 dark:via-violet-950/40 dark:to-sky-950/40 border border-indigo-200/80 dark:border-indigo-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-indigo-900 dark:text-indigo-200">
          <div className="flex items-start sm:items-center gap-2">
            <Info className="w-4 h-4 shrink-0 text-indigo-600 mt-0.5 sm:mt-0" />
            <span>
              <strong>B2B Sale Order &amp; Quotation Portal:</strong> Select quantities and raise a <strong>Sale Order</strong> or <strong>Quotation Request</strong>.
              <strong> Packing charges &amp; delivery charges</strong> are confirmed by our team along with your <strong>delivery date &amp; mode of delivery</strong>. Track live order status from <strong>Order Placed</strong> through <strong>Delivered</strong>.
            </span>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-full bg-white/80 dark:bg-slate-900/70 border border-indigo-200 dark:border-indigo-800 text-[10px] font-black text-indigo-700 dark:text-indigo-300">
            Live Order Tracking Active
          </span>
        </div>

        {/* VIEW 1: POS CATALOG + CART */}
        {activeView === 'catalog' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left Product Catalog Area (8 cols on lg) */}
            <div className="lg:col-span-8 space-y-3 min-w-0">
              {/* Filter & Sort Bar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 shadow-2xs space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search end products by name, code, SKU, brand..."
                      className="pl-9 h-9 text-xs rounded-xl"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <SearchableSelect
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="h-9 px-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="popular">Sort: Top Selling / Popular</option>
                      <option value="rating">Sort: Top Rated</option>
                      <option value="price_asc">Sort: Price Low → High</option>
                      <option value="price_desc">Sort: Price High → Low</option>
                      <option value="name_asc">Sort: Name A → Z</option>
                      <option value="newest">Sort: Newest</option>
                    </SearchableSelect>

                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        value={minPrice}
                        onChange={(e) => setMinPrice(e.target.value)}
                        placeholder="Min ₹"
                        className="w-20 h-9 text-xs rounded-xl font-mono"
                      />
                      <span className="text-slate-400">-</span>
                      <Input
                        type="number"
                        value={maxPrice}
                        onChange={(e) => setMaxPrice(e.target.value)}
                        placeholder="Max ₹"
                        className="w-20 h-9 text-xs rounded-xl font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Smart Quick Filter Pills */}
                <div className="flex items-center flex-wrap gap-1.5">
                  {[
                    { id: 'all', label: 'All Products', icon: Layers },
                    { id: 'top_selling', label: 'Top Selling', icon: Flame },
                    { id: 'top_rated', label: 'Top Rated', icon: Star },
                    { id: 'low_cost', label: 'Low Cost', icon: TrendingDown },
                    { id: 'in_stock', label: 'In Stock', icon: Package }
                  ].map((pill) => {
                    const Icon = pill.icon;
                    const active = quickFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => {
                          setQuickFilter(pill.id);
                          if (pill.id === 'low_cost') setSortBy('price_asc');
                          else if (pill.id === 'top_rated') setSortBy('rating');
                          else if (pill.id === 'top_selling') setSortBy('popular');
                          else if (pill.id === 'all' && sortBy === 'price_asc') setSortBy('popular');
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 transition-all cursor-pointer ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{pill.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Category & Cascading Subcategory Filters */}
                <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <SearchableSelect
                    value={categoryId}
                    onChange={(e) => {
                      setCategoryId(e.target.value);
                      setSubcategoryId('ALL');
                    }}
                    className="h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="ALL">All Categories ({categories.length})</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </SearchableSelect>

                  <SearchableSelect
                    value={subcategoryId}
                    onChange={(e) => setSubcategoryId(e.target.value)}
                    className="h-8 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="ALL">All Subcategories ({availableSubcategories.length})</option>
                    {availableSubcategories.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </SearchableSelect>

                  {(categoryId !== 'ALL' || subcategoryId !== 'ALL' || quickFilter !== 'all' || searchTerm || minPrice || maxPrice) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryId('ALL');
                        setSubcategoryId('ALL');
                        setQuickFilter('all');
                        setSearchTerm('');
                        setMinPrice('');
                        setMaxPrice('');
                        setSortBy('popular');
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:underline px-2 cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  )}

                  <span className="ml-auto text-[11px] font-semibold text-slate-400">
                    Showing {filteredProducts.length} end product{filteredProducts.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>

              {/* Product Cards POS Grid */}
              {catalogLoading ? (
                <div className="p-12 text-center text-slate-400 text-xs">Loading product catalog...</div>
              ) : filteredProducts.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border p-12 text-center text-slate-400 text-xs">
                  No end products match your filter selection.
                </div>
              ) : (
                <div className="grid grid-cols-1 xs:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {filteredProducts.map((prod) => {
                    const inCart = cart.find((c) => c.productId === prod.id);
                    return (
                      <div
                        key={prod.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 shadow-2xs hover:shadow-md hover:border-indigo-300 transition-all flex flex-col justify-between gap-2"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-50 to-purple-50 dark:from-indigo-950/60 dark:to-purple-950/60 border border-indigo-100 dark:border-indigo-900 flex items-center justify-center overflow-hidden shrink-0">
                              {prod.imageUrl ? (
                                <img src={prod.imageUrl} alt={prod.name} className="w-full h-full object-cover" />
                              ) : (
                                <Package className="w-6 h-6 text-indigo-500" />
                              )}
                            </div>

                            <div className="flex flex-col items-end gap-1">
                              <span className="font-mono text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {prod.code}
                              </span>
                              <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${
                                prod.currentStock > 0
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'bg-orange-50 text-orange-700 border border-orange-200 dark:bg-orange-950/50 dark:text-orange-300'
                              }`}>
                                {prod.currentStock > 0 ? `In Stock: ${prod.currentStock}` : 'Production on Order'}
                              </span>
                            </div>
                          </div>

                          <div>
                            <h3 className="font-bold text-xs text-slate-900 dark:text-white line-clamp-2 uppercase leading-snug">
                              {prod.name}
                            </h3>
                            <div className="flex items-center flex-wrap gap-1 mt-1">
                              <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold">
                                {prod.categoryName}
                              </span>
                              {prod.subcategoryName && (
                                <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-semibold">
                                  {prod.subcategoryName}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Rating + Units Sold */}
                          <div className="flex items-center justify-between text-[10px] pt-1">
                            <div className="flex items-center gap-0.5" title="Rate this product">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <button
                                  key={star}
                                  type="button"
                                  onClick={() => rateProductMut.mutate({ productId: prod.id, rating: star })}
                                  className="cursor-pointer hover:scale-110 transition-transform"
                                >
                                  <Star
                                    className={`w-3 h-3 ${
                                      star <= Math.round(prod.myRating || prod.avgRating || 0)
                                        ? 'fill-amber-400 text-amber-400'
                                        : 'text-slate-300 dark:text-slate-700'
                                    }`}
                                  />
                                </button>
                              ))}
                              <span className="ml-1 font-mono text-slate-500">
                                {prod.avgRating > 0 ? `${prod.avgRating} (${prod.ratingCount})` : 'Rate'}
                              </span>
                            </div>
                            {prod.unitsSold > 0 && (
                              <span className="text-orange-600 font-bold flex items-center gap-0.5">
                                <Flame className="w-3 h-3" /> {prod.unitsSold} sold
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-black font-mono text-slate-900 dark:text-white">
                              {fmtINR(prod.salePrice)}
                              <span className="text-[9.5px] font-normal text-slate-400">/{prod.uomName}</span>
                            </div>
                            <div className="text-[9px] text-slate-400 font-mono">+{prod.gstRate}% GST</div>
                          </div>

                          {inCart ? (
                            <div className="flex items-center bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-xl overflow-hidden h-8">
                              <button
                                type="button"
                                onClick={() => updateCartQty(prod.id, inCart.quantity - 1)}
                                className="px-2 h-full hover:bg-indigo-100 text-indigo-700 font-bold cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                min="1"
                                value={inCart.quantity}
                                onChange={(e) => {
                                  const nextQty = parseInt(e.target.value, 10);
                                  if (!Number.isNaN(nextQty) && nextQty >= 1) updateCartQty(prod.id, nextQty);
                                }}
                                className="w-11 text-center font-mono font-black text-xs text-indigo-700 bg-transparent outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                              <button
                                type="button"
                                onClick={() => updateCartQty(prod.id, inCart.quantity + 1)}
                                className="px-2 h-full hover:bg-indigo-100 text-indigo-700 font-bold cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => addToCart(prod, 1)}
                              className="h-8 px-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                            >
                              <Plus className="w-3.5 h-3.5 mr-1" /> Add
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right POS Cart Panel (4 cols on desktop, Drawer on mobile) */}
            <div className={`${mobileCartOpen ? 'fixed inset-0 z-50 bg-black/50 flex justify-end lg:static lg:bg-transparent' : 'hidden lg:block'} lg:col-span-4 lg:sticky lg:top-20`}>
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-lg w-full max-w-md lg:max-w-none h-full lg:h-auto flex flex-col overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-indigo-600" />
                    <h3 className="font-black text-sm">Order Cart ({cartTotals.count} items)</h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {cart.length > 0 && (
                      <button type="button" onClick={clearCart} className="text-[11px] font-bold text-rose-600 hover:underline">
                        Clear
                      </button>
                    )}
                    <button type="button" onClick={() => setMobileCartOpen(false)} className="lg:hidden p-1">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-3 space-y-3 overflow-y-auto max-h-[55vh]">
                  {cart.length === 0 ? (
                    <div className="py-10 text-center text-slate-400 text-xs">
                      <ShoppingBag className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      Your cart is empty. Add end products from the POS catalog.
                    </div>
                  ) : (
                    cart.map((item) => (
                      <div key={item.productId} className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-xs truncate">{item.name}</div>
                          <div className="text-[10px] text-slate-500 font-mono">
                            {fmtINR(item.salePrice)} × {item.quantity} (+{item.gstRate}% GST)
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button type="button" onClick={() => updateCartQty(item.productId, item.quantity - 1)} className="w-6 h-6 rounded border bg-white dark:bg-slate-900 flex items-center justify-center cursor-pointer"><Minus className="w-3 h-3" /></button>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => {
                              const q = parseInt(e.target.value, 10);
                              if (!Number.isNaN(q) && q >= 1) updateCartQty(item.productId, q);
                            }}
                            className="w-10 text-center font-mono font-bold text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded h-6 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <button type="button" onClick={() => updateCartQty(item.productId, item.quantity + 1)} className="w-6 h-6 rounded border bg-white dark:bg-slate-900 flex items-center justify-center cursor-pointer"><Plus className="w-3 h-3" /></button>
                          <button type="button" onClick={() => removeFromCart(item.productId)} className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      </div>
                    ))
                  )}

                  {cart.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {/* B2B Order Type Selector */}
                      <div>
                        <Label className="text-[10px] font-bold uppercase text-slate-500">Order Request Type</Label>
                        <div className="grid grid-cols-2 gap-1.5 mt-1">
                          <button
                            type="button"
                            onClick={() => setOrderType('ORDER')}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                              orderType === 'ORDER'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            Raise Sale Order
                          </button>
                          <button
                            type="button"
                            onClick={() => setOrderType('QUOTATION')}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                              orderType === 'QUOTATION'
                                ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                                : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            Request Quotation
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label className="text-[10px] font-bold inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-indigo-600" /> Delivery Date
                          </Label>
                          <Input
                            type="date"
                            value={requestedDeliveryDate}
                            onChange={(e) => setRequestedDeliveryDate(e.target.value)}
                            className="h-8 text-[11px] font-mono mt-0.5"
                          />
                        </div>
                        <div>
                          <Label className="text-[10px] font-bold inline-flex items-center gap-1">
                            <Truck className="w-3 h-3 text-indigo-600" /> Delivery Mode
                          </Label>
                          <SearchableSelect
                            value={deliveryMode}
                            onChange={(e) => setDeliveryMode(e.target.value)}
                            className="w-full h-8 px-2 text-[11px] font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 mt-0.5"
                          >
                            {DELIVERY_MODES.map((m) => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </SearchableSelect>
                        </div>
                      </div>

                      <div>
                        <Label className="text-[10px] font-bold">Ship-To Address</Label>
                        <Input
                          value={deliveryAddress}
                          onChange={(e) => setDeliveryAddress(e.target.value)}
                          placeholder="Full shipping destination address"
                          className="h-8 text-xs mt-0.5"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold">Bill-To Address (optional)</Label>
                        <Input
                          value={billToAddress}
                          onChange={(e) => setBillToAddress(e.target.value)}
                          placeholder="Same as Ship-To if left blank"
                          className="h-8 text-xs mt-0.5"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold">Packing &amp; Delivery Notes</Label>
                        <Input
                          value={customerNote}
                          onChange={(e) => setCustomerNote(e.target.value)}
                          placeholder="Special cold-chain packing or unloading note..."
                          className="h-8 text-xs mt-0.5"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {cart.length > 0 && (
                  <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2 text-xs">
                    <div className="space-y-1 font-mono text-[11px]">
                      <div className="flex justify-between"><span>Items Taxable:</span><strong>{fmtINR(cartTotals.subtotal)}</strong></div>
                      <div className="flex justify-between"><span>Estimated GST:</span><strong>{fmtINR(cartTotals.gst)}</strong></div>
                      <div className="flex justify-between text-amber-600"><span>Packing &amp; Delivery:</span><strong>Quoted by Seller</strong></div>
                      <div className="flex justify-between"><span>Round Off:</span><strong>{cartTotals.roundOff >= 0 ? `+${cartTotals.roundOff}` : cartTotals.roundOff}</strong></div>
                      <div className="flex justify-between text-sm font-black text-indigo-700 dark:text-indigo-300 pt-1 border-t">
                        <span>Est. Total:</span>
                        <span>{fmtINR(cartTotals.estimatedTotal)}</span>
                      </div>
                    </div>

                    <Button
                      onClick={() => setDecisionAlert({
                        title: orderType === 'QUOTATION' ? 'Submit B2B Quotation Request?' : 'Place B2B Sale Order?',
                        message: `Submit ${cartTotals.count} unit(s) via ${deliveryMode} (preferred date: ${requestedDeliveryDate || 'Earliest'})? Status will be Order Placed while our team confirms packing, delivery charges & delivery schedule.`,
                        confirmLabel: orderType === 'QUOTATION' ? 'Submit Quotation Request' : 'Place Sale Order',
                        tone: 'indigo',
                        onConfirm: () => submitCartMut.mutate()
                      })}
                      disabled={submitCartMut.isPending}
                      className="w-full h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold"
                    >
                      {orderType === 'QUOTATION' ? 'Submit Quotation Request' : 'Place Sale Order'}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* VIEW 2: MY ORDERS, QUOTATIONS, ACCEPTANCE & CASHFREE PAYMENT */}
        {activeView === 'orders' && (
          <div className="space-y-3">
            {ordersLoading ? (
              <div className="p-12 text-center text-slate-400">Loading your orders...</div>
            ) : myOrders.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border p-12 text-center text-slate-400">
                <ShoppingBag className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="font-bold text-slate-600 dark:text-slate-300">No orders placed yet</p>
                <Button size="sm" onClick={() => setActiveView('catalog')} className="mt-3 bg-indigo-600 text-white">
                  Browse End Products
                </Button>
              </div>
            ) : (
              myOrders.map((order) => {
                const st = ORDER_STATUS_META[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600' };
                const isPaid = ['PAID', 'SUCCESS'].includes(order.paymentStatus);
                const canPay = PAYMENT_UNLOCKED_STATUSES.includes(order.status) && Boolean(order.erpSalesOrderId) && !isPaid;
                const stockByProd = new Map(((order.stockCheckMeta && order.stockCheckMeta.items) || []).map((s) => [s.productId, s]));
                const hasDispatchDetails = Boolean(order.expectedDeliveryDate || order.requestedDeliveryDate || order.deliveryMode || order.transporterName || order.vehicleNo || order.lrNo || order.allocatedLotNo);

                return (
                  <div key={order.id} className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-2xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-sm text-indigo-600">{order.orderNumber}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[9.5px] font-bold text-slate-600 dark:text-slate-300">
                            {order.orderType === 'QUOTATION' ? 'Quotation Request' : 'B2B Sale Order'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}`}>{st.label}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {isPaid ? 'PAYMENT SUCCESS • PAID' : `PAYMENT: ${order.paymentStatus}`}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Placed on {new Date(order.createdAt).toLocaleString('en-IN')}
                          {order.paymentChannel ? ` • Paid via ${order.paymentChannel}` : ''}
                          {order.paymentReference ? ` (Ref: ${order.paymentReference})` : ''}
                        </p>
                      </div>

                      <div className="text-left sm:text-right font-mono">
                        <div className="text-[10px] uppercase text-slate-400 font-sans font-bold">Total Payable (incl. GST &amp; Round-off)</div>
                        <div className="text-lg font-black text-slate-900 dark:text-white">{fmtINR(order.grandTotal)}</div>
                      </div>
                    </div>

                    {/* Live 5-Step B2B Tracking Timeline */}
                    <OrderLifecycleTimeline order={order} />

                    {/* Delivery Schedule & Dispatch Details Strip */}
                    {hasDispatchDetails && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-900 text-[11px]">
                        <div>
                          <span className="text-[9.5px] font-bold uppercase text-sky-600 flex items-center gap-1"><Calendar className="w-3 h-3" /> Delivery Date</span>
                          <strong className="font-mono text-slate-900 dark:text-white">
                            {order.expectedDeliveryDate
                              ? new Date(order.expectedDeliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                              : order.requestedDeliveryDate
                              ? new Date(order.requestedDeliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                              : 'TBD'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[9.5px] font-bold uppercase text-sky-600 flex items-center gap-1"><Truck className="w-3 h-3" /> Mode of Delivery</span>
                          <strong className="text-slate-900 dark:text-white">{order.deliveryMode || 'TBD'}</strong>
                        </div>
                        {(order.transporterName || order.vehicleNo) && (
                          <div>
                            <span className="text-[9.5px] font-bold uppercase text-sky-600 block">Transporter / Vehicle</span>
                            <strong className="font-mono text-slate-900 dark:text-white">
                              {[order.transporterName, order.vehicleNo].filter(Boolean).join(' • ')}
                            </strong>
                          </div>
                        )}
                        {(order.lrNo || order.allocatedLotNo || order.ewayBillNo) && (
                          <div>
                            <span className="text-[9.5px] font-bold uppercase text-sky-600 block">LR / Lot / e-Way</span>
                            <strong className="font-mono text-slate-900 dark:text-white">
                              {[order.lrNo ? `LR:${order.lrNo}` : '', order.allocatedLotNo ? `Lot:${order.allocatedLotNo}` : '', order.ewayBillNo ? `EWB:${order.ewayBillNo}` : ''].filter(Boolean).join(' • ')}
                            </strong>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Items List with Live Stock / Production Badge */}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-100 dark:border-slate-800 overflow-hidden text-xs">
                      {(order.items || []).map((it) => {
                        const stk = stockByProd.get(it.productId);
                        return (
                          <div key={it.id} className="p-2.5 flex items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/30">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold truncate">{it.productName}</span>
                                {stk && (
                                  <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-bold border ${
                                    stk.inStock
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-orange-50 text-orange-700 border-orange-200'
                                  }`}>
                                    {stk.inStock ? 'In Stock • Waiting Dispatch' : `On Production (Short ${stk.shortfall})`}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                {it.quantity} {it.uomName} × {fmtINR(it.unitPrice)} • GST {Number(it.gstRate)}%
                              </div>
                            </div>
                            <div className="font-mono font-bold shrink-0">{fmtINR(it.lineTotal)}</div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Financials Breakdown */}
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 text-[11px] font-mono">
                      <div><span className="text-slate-400 block text-[9.5px] font-sans">Taxable</span><strong>{fmtINR(order.subtotal)}</strong></div>
                      <div><span className="text-slate-400 block text-[9.5px] font-sans">GST Total</span><strong>{fmtINR(order.gstAmount)}</strong></div>
                      <div><span className="text-slate-400 block text-[9.5px] font-sans">Packing</span><strong>{fmtINR(order.packingCharges)}</strong></div>
                      <div><span className="text-slate-400 block text-[9.5px] font-sans">Delivery</span><strong>{fmtINR(order.deliveryCharges)}</strong></div>
                      <div><span className="text-slate-400 block text-[9.5px] font-sans">Round Off</span><strong>{Number(order.roundOff || 0)}</strong></div>
                      <div><span className="text-indigo-600 block text-[9.5px] font-sans font-bold">Grand Total</span><strong className="text-indigo-600">{fmtINR(order.grandTotal)}</strong></div>
                    </div>

                    {order.adminQuotationNote && (
                      <div className="p-2.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 text-xs">
                        <strong>Seller Quotation Note:</strong> {order.adminQuotationNote}
                      </div>
                    )}

                    {/* Customer Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        {!canPay && !isPaid && (
                          <>
                            <Lock className="w-3.5 h-3.5 text-amber-500" />
                            <span>
                              {(order.status === 'ORDER_PLACED' || order.status === 'REQUESTED') && 'Order Placed! Waiting for our team to confirm pricing, delivery date & mode of delivery.'}
                              {order.status === 'QUOTATION_SENT' && 'Please review the Price Quote, packing/delivery charges & delivery date above, then Accept or Decline.'}
                              {order.status === 'QUOTATION_ACCEPTED' && 'Quotation accepted! Payment unlocks once Sales Order is generated.'}
                              {order.status === 'QUOTATION_REJECTED' && 'You declined this quotation.'}
                              {order.status === 'ORDER_RECEIVED' && 'Order Received! Preparing dispatch check.'}
                              {order.status === 'WAITING_FOR_DISPATCH' && 'Stock is available! Waiting for dispatch & lot assignment.'}
                              {order.status === 'ON_PRODUCTION' && 'Ordered quantity exceeds current stock. Your order is on production!'}
                              {(order.status === 'OUT_FOR_DELIVERY' || order.status === 'DISPATCHED') && 'Dispatched & Out for Delivery!'}
                              {(order.status === 'DELIVERED' || order.status === 'INVOICED') && 'Marked as Delivered. Thank you for your order!'}
                            </span>
                          </>
                        )}
                        {isPaid && (
                          <span className="text-emerald-600 font-bold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-4 h-4" /> Paid &amp; Settled ({fmtINR(order.paidAmount)})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {order.status === 'QUOTATION_SENT' && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDecisionAlert({
                                title: 'Decline This Quotation?',
                                message: `Are you sure you want to reject quotation ${order.orderNumber} (${fmtINR(order.grandTotal)})? This important decision notifies the seller.`,
                                confirmLabel: 'Yes, Decline Quotation',
                                tone: 'rose',
                                onConfirm: () => respondQuotationMut.mutate({ id: order.id, action: 'REJECT', note: 'Declined by customer' })
                              })}
                              className="h-8 px-3 border-rose-200 text-rose-600 font-bold"
                            >
                              Decline Quotation
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => setDecisionAlert({
                                title: 'Important Decision: Accept Quotation?',
                                message: `By accepting Quotation ${order.orderNumber} for ${fmtINR(order.grandTotal)} (including all GST, Packing & Delivery charges and Round-Off), you confirm the order. Once converted to a Sales Order by the seller, you will be able to pay via Cashfree.`,
                                confirmLabel: 'Yes, Accept Quotation',
                                tone: 'emerald',
                                onConfirm: () => respondQuotationMut.mutate({ id: order.id, action: 'ACCEPT', note: 'Accepted by customer' })
                              })}
                              className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                            >
                              <Check className="w-3.5 h-3.5 mr-1" /> Accept Quotation
                            </Button>
                          </>
                        )}

                        {canPay && (
                          <Button
                            size="sm"
                            disabled={cfProcessing}
                            onClick={() => openCashfreeCheckout(order)}
                            className="h-9 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black rounded-xl shadow-sm"
                          >
                            <CreditCard className="w-4 h-4 mr-1.5" />
                            Pay {fmtINR(order.grandTotal)} with Cashfree (QR / UPI / Card)
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* IMPORTANT DECISION CONFIRMATION ALERT MODAL */}
      {decisionAlert && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-700 rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-black text-sm text-slate-900 dark:text-white">{decisionAlert.title}</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{decisionAlert.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setDecisionAlert(null)}>Cancel</Button>
              <Button
                size="sm"
                onClick={decisionAlert.onConfirm}
                className={
                  decisionAlert.tone === 'rose'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white font-bold'
                    : decisionAlert.tone === 'emerald'
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white font-bold'
                }
              >
                {decisionAlert.confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CASHFREE PAYMENT GATEWAY CHECKOUT MODAL (QR / UPI / DEBIT & CREDIT CARDS) */}
      {cashfreeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="p-4 bg-gradient-to-r from-indigo-600 to-purple-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-6 h-6 text-emerald-300" />
                <div>
                  <h3 className="font-black text-sm">Cashfree Secure Checkout</h3>
                  <p className="text-[11px] text-indigo-100">
                    Order {cashfreeModal.order.orderNumber} • {cashfreeModal.session.mode}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setCashfreeModal(null)} className="p-1 rounded-lg hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 font-mono text-[11px]">
                <div className="flex justify-between"><span>Items Taxable:</span><span>{fmtINR(cashfreeModal.order.subtotal)}</span></div>
                <div className="flex justify-between"><span>GST + Pkg + Delivery:</span><span>{fmtINR(Number(cashfreeModal.order.gstAmount) + Number(cashfreeModal.order.packingCharges) + Number(cashfreeModal.order.deliveryCharges))}</span></div>
                <div className="flex justify-between"><span>Round Off:</span><span>{Number(cashfreeModal.order.roundOff || 0)}</span></div>
                <div className="flex justify-between text-sm font-black text-indigo-600 pt-1 border-t">
                  <span>Total Payable:</span>
                  <span>{fmtINR(cashfreeModal.session.payableAmount)}</span>
                </div>
              </div>

              {/* Payment Channel Switcher: QR, UPI, Credit Card, Debit Card */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'QR', label: 'QR Scan', icon: QrCode },
                  { id: 'UPI', label: 'UPI App / ID', icon: Smartphone },
                  { id: 'CREDIT_CARD', label: 'Credit Card', icon: CreditCard },
                  { id: 'DEBIT_CARD', label: 'Debit Card', icon: CreditCard }
                ].map((m) => {
                  const Icon = m.icon;
                  const active = payChannel === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayChannel(m.id)}
                      className={`p-2 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 cursor-pointer transition-all ${
                        active
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 ring-1 ring-indigo-500/30'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {payChannel === 'QR' && (
                <div className="p-4 rounded-2xl border border-dashed border-indigo-300 bg-indigo-50/40 dark:bg-indigo-950/20 text-center space-y-2">
                  <div className="w-28 h-28 mx-auto bg-white p-2 rounded-xl border shadow-2xs flex items-center justify-center">
                    <QrCode className="w-20 h-20 text-slate-800" />
                  </div>
                  <p className="font-bold text-slate-800 dark:text-slate-200">Scan QR with GPay, PhonePe, Paytm or BHIM</p>
                  <p className="text-[10.5px] font-mono text-slate-500">Order Ref: {cashfreeModal.session.cashfreeOrderId}</p>
                </div>
              )}

              {payChannel === 'UPI' && (
                <div className="space-y-1.5">
                  <Label className="text-[11px] font-bold">Enter UPI ID (GPay / PhonePe / Paytm)</Label>
                  <Input
                    value={upiIdInput}
                    onChange={(e) => setUpiIdInput(e.target.value)}
                    placeholder="e.g. customer@okicici"
                    className="h-9 font-mono text-xs"
                  />
                </div>
              )}

              {(payChannel === 'CREDIT_CARD' || payChannel === 'DEBIT_CARD') && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <Label className="text-[11px] font-bold">{payChannel === 'CREDIT_CARD' ? 'Credit Card' : 'Debit Card'} Number</Label>
                    <Input
                      value={cardLast4}
                      onChange={(e) => setCardLast4(e.target.value)}
                      placeholder="4111 •••• •••• 1111"
                      className="h-9 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-bold">Expiry</Label>
                    <Input placeholder="MM/YY" className="h-9 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-[11px] font-bold">CVV</Label>
                    <Input type="password" placeholder="•••" className="h-9 font-mono text-xs" />
                  </div>
                </div>
              )}

              <Button
                disabled={cfProcessing}
                onClick={confirmCashfreePayment}
                className="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md"
              >
                {cfProcessing ? 'Verifying Cashfree Payment...' : `Verify & Complete ${fmtINR(cashfreeModal.session.payableAmount)} Payment`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
