import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import {
  ShoppingBag, ShoppingCart, Search, Star, Flame, TrendingDown, Layers,
  Plus, Minus, Trash2, LogOut, CheckCircle2, CreditCard,
  QrCode, Smartphone, ShieldCheck, AlertTriangle, X, Package,
  Info, Lock, Check, Truck, Calendar, Factory, LayoutGrid, List,
  PanelRightClose, PanelRightOpen, ChevronRight, SlidersHorizontal
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Swal from 'sweetalert2';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

const fmtINR = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtCompactINR = (v) => {
  const n = Number(v || 0);
  return Number.isInteger(n) ? `₹${n.toLocaleString('en-IN')}` : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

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

const ACCENT_BAR_COLORS = [
  'bg-amber-500', 'bg-indigo-500', 'bg-emerald-500', 'bg-rose-500',
  'bg-sky-500', 'bg-violet-500', 'bg-orange-500', 'bg-teal-500'
];

const getAccentBar = (key = '') => {
  let hash = 0;
  const s = String(key);
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) % 997;
  }
  return ACCENT_BAR_COLORS[hash % ACCENT_BAR_COLORS.length];
};

const ORDER_STATUS_META = {
  ORDER_PLACED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300' },
  REQUESTED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300' },
  QUOTATION_SENT: { label: 'Price Quote Received', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300' },
  QUOTATION_ACCEPTED: { label: 'Accepted • Awaiting SO', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300' },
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
  if (s === 'QUOTATION_REJECTED' || s === 'CANCELLED') return null;

  const isOnProd = s === 'ON_PRODUCTION';
  const stageRank = (() => {
    if (['DELIVERED', 'INVOICED'].includes(s)) return 5;
    if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) return 4;
    if (['WAITING_FOR_DISPATCH', 'ON_PRODUCTION'].includes(s)) return 3;
    if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(s)) return 2;
    return 1;
  })();

  const steps = [
    { rank: 1, label: 'Order Placed', icon: ShoppingBag },
    { rank: 2, label: 'Order Received', icon: CheckCircle2 },
    {
      rank: 3,
      label: isOnProd ? 'On Production' : 'Waiting Dispatch',
      icon: isOnProd ? Factory : Package,
      isProd: isOnProd
    },
    { rank: 4, label: 'Out for Delivery', icon: Truck },
    { rank: 5, label: 'Delivered', icon: ShieldCheck }
  ];

  return (
    <div className="pt-1.5 pb-1 overflow-x-auto">
      <div className="flex items-start justify-between min-w-[380px] gap-1 relative">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const completed = stageRank > step.rank || (stageRank === 5 && step.rank === 5);
          const current = stageRank === step.rank && stageRank !== 5;
          const circleCls = completed
            ? 'bg-emerald-600 text-white border-emerald-600'
            : current
            ? step.isProd
              ? 'bg-orange-500 text-white border-orange-500 ring-3 ring-orange-100 dark:ring-orange-950/60'
              : 'bg-indigo-600 text-white border-indigo-600 ring-3 ring-indigo-100 dark:ring-indigo-950/60'
            : 'bg-white dark:bg-slate-900 text-slate-400 border-slate-200 dark:border-slate-700';

          const lineCls = stageRank > step.rank ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-800';

          return (
            <div key={step.rank} className="flex-1 flex flex-col items-center relative">
              {idx < steps.length - 1 && (
                <div className={`hidden sm:block absolute top-3 left-1/2 w-full h-0.5 ${lineCls}`} />
              )}
              <div className={`relative z-10 w-6 h-6 rounded-full border-2 flex items-center justify-center ${circleCls}`}>
                <Icon className="w-3 h-3" />
              </div>
              <span className={`mt-1 text-[9px] font-bold text-center leading-tight px-0.5 ${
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

function getStockPill(stock) {
  const n = Number(stock || 0);
  if (n > 10) return { text: `Stock ${n}`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' };
  if (n > 0) return { text: `Only ${n}`, cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' };
  return { text: 'Stock 0', cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800' };
}

function QtyStepper({ value, onDecrement, onIncrement, onChange, compact = false }) {
  return (
    <div className={`inline-flex items-center rounded-lg border border-indigo-200 dark:border-indigo-700 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs ${compact ? 'h-6' : 'h-6.5'}`}>
      <button
        type="button"
        onClick={onDecrement}
        className={`${compact ? 'w-5.5' : 'w-6'} h-full flex items-center justify-center hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer transition-colors`}
        aria-label="Decrease quantity"
      >
        <Minus className="w-2.5 h-2.5" />
      </button>
      <input
        type="number"
        min="0"
        value={value}
        onChange={(e) => {
          const parsed = parseInt(e.target.value, 10);
          onChange(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
        }}
        className={`${compact ? 'w-8 text-[10.5px]' : 'w-9 text-[11px]'} text-center font-mono font-bold text-slate-900 dark:text-white bg-transparent outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
      />
      <button
        type="button"
        onClick={onIncrement}
        className={`${compact ? 'w-5.5' : 'w-6'} h-full flex items-center justify-center hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer transition-colors`}
        aria-label="Increase quantity"
      >
        <Plus className="w-2.5 h-2.5" />
      </button>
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
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('cp_store_view_mode') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryId, setCategoryId] = useState('ALL');
  const [subcategoryId, setSubcategoryId] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState('all'); // 'all' | 'top_selling' | 'top_rated' | 'low_cost' | 'in_stock'
  const [sortBy, setSortBy] = useState('popular');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showPriceFilter, setShowPriceFilter] = useState(false);

  // Collapsible cart panel (desktop) + Drawer (mobile/tablet)
  const [cartCollapsed, setCartCollapsed] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [showBillTo, setShowBillTo] = useState(false);

  // Order metadata fields
  const [deliveryAddress, setDeliveryAddress] = useState(customer?.address || '');
  const [billToAddress, setBillToAddress] = useState(customer?.address || '');
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(() => {
    const d = new Date(Date.now() + 2 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [deliveryMode, setDeliveryMode] = useState('Road Transport');
  const [customerNote, setCustomerNote] = useState('');

  // Add-to-cart flying animation + toast feedback
  const headerCartRef = useRef(null);
  const [flyItems, setFlyItems] = useState([]);
  const [addedToast, setAddedToast] = useState(null);
  const [recentAddedId, setRecentAddedId] = useState(null);
  const toastTimerRef = useRef(null);
  const flashTimerRef = useRef(null);

  // Confirmation Alert Modal
  const [decisionAlert, setDecisionAlert] = useState(null);

  // Cashfree Payment Modal State
  const [cashfreeModal, setCashfreeModal] = useState(null);
  const [payChannel, setPayChannel] = useState('QR');
  const [upiIdInput, setUpiIdInput] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [cfProcessing, setCfProcessing] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('cp_store_view_mode', viewMode);
    } catch {
      // ignore storage errors
    }
  }, [viewMode]);

  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
  }, []);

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
  const categories = useMemo(() => catalogRes?.categories || [], [catalogRes]);
  const subcategories = useMemo(() => catalogRes?.subcategories || [], [catalogRes]);

  const productById = useMemo(() => {
    const map = new Map();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const categoryCounts = useMemo(() => {
    const map = new Map();
    for (const p of products) {
      map.set(p.categoryId, (map.get(p.categoryId) || 0) + 1);
    }
    return map;
  }, [products]);

  const subcategoryCounts = useMemo(() => {
    const map = new Map();
    for (const p of products) {
      if (p.subcategoryId) {
        map.set(p.subcategoryId, (map.get(p.subcategoryId) || 0) + 1);
      }
    }
    return map;
  }, [products]);

  const availableSubcategories = useMemo(() => {
    if (categoryId === 'ALL') return [];
    return subcategories.filter((s) => s.categoryId === categoryId);
  }, [subcategories, categoryId]);

  const activeCategoryName = useMemo(() => {
    if (categoryId === 'ALL') return 'All Products';
    return categories.find((c) => c.id === categoryId)?.name || 'Category';
  }, [categories, categoryId]);

  // Always resolve live catalog price/GST so stale localStorage cart items stay accurate
  const liveCart = useMemo(() => {
    return (cart || []).map((item) => {
      const liveProd = productById.get(item.productId);
      return liveProd
        ? {
            ...item,
            salePrice: Number(liveProd.salePrice ?? item.salePrice ?? 0),
            gstRate: Number(liveProd.gstRate ?? item.gstRate ?? 5),
            uomName: liveProd.uomName || item.uomName || 'pcs',
            currentStock: Number(liveProd.currentStock ?? 0)
          }
        : item;
    });
  }, [cart, productById]);

  const cartByProductId = useMemo(() => {
    const map = new Map();
    for (const item of liveCart) map.set(item.productId, item);
    return map;
  }, [liveCart]);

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
    if (minPrice !== '' && !Number.isNaN(Number(minPrice))) {
      list = list.filter((p) => Number(p.salePrice) >= Number(minPrice));
    }
    if (maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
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

    const effectiveSort = quickFilter === 'low_cost' && sortBy === 'popular' ? 'price_asc' : sortBy;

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
    for (const item of liveCart) {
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
      count: liveCart.reduce((sum, i) => sum + Number(i.quantity || 0), 0),
      lineCount: liveCart.length
    };
  }, [liveCart]);

  // Animated flying dot + toast + highlight on add-to-cart
  const triggerAddAnimation = useCallback((prod, event) => {
    const startRect = event?.currentTarget?.getBoundingClientRect?.();
    const targetRect = headerCartRef.current?.getBoundingClientRect?.();
    if (startRect && targetRect) {
      const id = `${prod.id}-${Date.now()}-${Math.random()}`;
      setFlyItems((prev) => [
        ...prev.slice(-4),
        {
          id,
          label: prod.code || '+1',
          startX: startRect.left + startRect.width / 2,
          startY: startRect.top + startRect.height / 2,
          endX: targetRect.left + targetRect.width / 2,
          endY: targetRect.top + targetRect.height / 2
        }
      ]);
    }
    setRecentAddedId(prod.id);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setRecentAddedId(null), 650);

    setAddedToast({ name: prod.name, code: prod.code, qty: 1 });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setAddedToast(null), 1600);
  }, []);

  const handleQuickAdd = useCallback((prod, event, qty = 1) => {
    addToCart(prod, qty);
    triggerAddAnimation(prod, event);
  }, [addToCart, triggerAddAnimation]);

  // Mutations
  const submitCartMut = useMutation({
    mutationFn: (requestedType) =>
      customerApi.post('/customer-portal/orders', {
        items: liveCart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        orderType: requestedType,
        deliveryAddress,
        billToAddress: showBillTo ? (billToAddress || deliveryAddress) : deliveryAddress,
        requestedDeliveryDate: requestedDeliveryDate || null,
        deliveryMode,
        customerNote
      }),
    onSuccess: (res, requestedType) => {
      clearCart();
      setCustomerNote('');
      setDecisionAlert(null);
      setMobileCartOpen(false);
      setActiveView('orders');
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders'] });
      Swal.fire({
        icon: 'success',
        title: requestedType === 'QUOTATION' ? 'Quotation Request Placed!' : 'Sales Order Placed!',
        text: `Order ${res.data.orderNumber} is now Order Placed. Our team will confirm packing, delivery charges & delivery schedule.`,
        timer: 2800,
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
      setCashfreeModal({ order, session: res.data });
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
          text: `${fmtINR(cashfreeModal.order.grandTotal)} received via Cashfree (${payChannel}).`,
          timer: 2600,
          showConfirmButton: false
        });
      }
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Verification Failed', text: err.response?.data?.error || err.message });
    } finally {
      setCfProcessing(false);
    }
  };

  const openOrderConfirm = (requestedType) => {
    if (liveCart.length === 0) return;
    setDecisionAlert({
      title: requestedType === 'QUOTATION' ? 'Submit B2B Quotation Request?' : 'Place B2B Sales Order?',
      message: `Submit ${liveCart.length} product(s) (${cartTotals.count} total units, est. ${fmtINR(cartTotals.estimatedTotal)}) via ${deliveryMode} for delivery on ${requestedDeliveryDate || 'earliest date'}? Packing & delivery charges will be confirmed by our team.`,
      confirmLabel: requestedType === 'QUOTATION' ? 'Submit Quotation Request' : 'Place Sales Order',
      tone: 'indigo',
      onConfirm: () => submitCartMut.mutate(requestedType)
    });
  };

  const pendingActionCount = myOrders.filter(
    (o) => o.status === 'QUOTATION_SENT' || (PAYMENT_UNLOCKED_STATUSES.includes(o.status) && !['PAID', 'SUCCESS'].includes(o.paymentStatus))
  ).length;

  const hasFilters = categoryId !== 'ALL' || subcategoryId !== 'ALL' || quickFilter !== 'all' || searchTerm || minPrice || maxPrice;

  const clearAllFilters = () => {
    setCategoryId('ALL');
    setSubcategoryId('ALL');
    setQuickFilter('all');
    setSearchTerm('');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('popular');
  };

  // Shared Cart Body (used inside desktop collapsible panel & mobile drawer)
  const renderCartContent = (isDrawer = false) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900">
      {/* Cart Header */}
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShoppingCart className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white truncate">
            Your order ({liveCart.length} {liveCart.length === 1 ? 'item' : 'items'})
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {liveCart.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => (isDrawer ? setMobileCartOpen(false) : setCartCollapsed(true))}
            className="p-1 rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            title={isDrawer ? 'Close cart' : 'Collapse cart'}
          >
            {isDrawer ? <X className="w-3.5 h-3.5" /> : <PanelRightClose className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Scrollable Items & Delivery Form */}
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2.5">
        {liveCart.length === 0 ? (
          <div className="py-10 text-center text-slate-400">
            <div className="w-11 h-11 mx-auto mb-2 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-indigo-400" />
            </div>
            <p className="font-bold text-[11px] text-slate-600 dark:text-slate-300">Your order is empty</p>
            <p className="text-[10px] mt-0.5">Add products from Grid or List view</p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            <div className="space-y-1.5">
              {liveCart.map((item) => {
                const lineAmt = Number(item.quantity || 0) * Number(item.salePrice || 0);
                return (
                  <motion.div
                    key={item.productId}
                    layout
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, x: 18, scale: 0.95 }}
                    transition={{ duration: 0.16 }}
                    className="p-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-[11px] text-slate-900 dark:text-white truncate leading-tight">
                        {item.name}
                      </div>
                      <div className="text-[9.5px] text-slate-500 font-mono truncate">
                        {fmtCompactINR(item.salePrice)} × {item.quantity} (+{item.gstRate}% GST) • <strong className="text-slate-700 dark:text-slate-200">{fmtCompactINR(lineAmt)}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <QtyStepper
                        compact
                        value={item.quantity}
                        onDecrement={() => updateCartQty(item.productId, item.quantity - 1)}
                        onIncrement={() => updateCartQty(item.productId, item.quantity + 1)}
                        onChange={(q) => updateCartQty(item.productId, q)}
                      />
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.productId)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                        title="Remove"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </AnimatePresence>
        )}

        {liveCart.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <Label className="text-[9.5px] font-bold uppercase text-slate-500">Delivery Address</Label>
              <Input
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Ship-to destination address"
                className="h-7.5 text-[11px] mt-0.5 rounded-lg"
              />
              <button
                type="button"
                onClick={() => setShowBillTo((prev) => !prev)}
                className="text-[9.5px] font-bold text-indigo-600 hover:underline mt-0.5 cursor-pointer"
              >
                {showBillTo ? '− Hide Bill-To address' : '+ Different Bill-To address?'}
              </button>
              {showBillTo && (
                <Input
                  value={billToAddress}
                  onChange={(e) => setBillToAddress(e.target.value)}
                  placeholder="Billing address"
                  className="h-7.5 text-[11px] mt-1 rounded-lg"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <Label className="text-[9.5px] font-bold uppercase text-slate-500">Delivery Date</Label>
                <Input
                  type="date"
                  value={requestedDeliveryDate}
                  onChange={(e) => setRequestedDeliveryDate(e.target.value)}
                  className="h-7.5 text-[10.5px] font-mono mt-0.5 rounded-lg px-2"
                />
              </div>
              <div>
                <Label className="text-[9.5px] font-bold uppercase text-slate-500">Mode of Delivery</Label>
                <SearchableSelect
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value)}
                  className="w-full h-7.5 px-1.5 text-[10.5px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 mt-0.5"
                >
                  {DELIVERY_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </SearchableSelect>
              </div>
            </div>

            <div>
              <Label className="text-[9.5px] font-bold uppercase text-slate-500">Order / Packing Notes</Label>
              <Input
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="Packing or unloading instructions..."
                className="h-7.5 text-[11px] mt-0.5 rounded-lg"
              />
            </div>
          </div>
        )}
      </div>

      {/* Sticky Footer Totals & Dual Buttons */}
      {liveCart.length > 0 && (
        <div className="px-3 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 space-y-2 shrink-0">
          <div className="space-y-0.5 text-[10.5px]">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Items Taxable ({cartTotals.count} units)</span>
              <span className="font-mono font-semibold">{fmtINR(cartTotals.subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Estimated GST</span>
              <span className="font-mono font-semibold">{fmtINR(cartTotals.gst)}</span>
            </div>
            <div className="flex justify-between text-amber-700 dark:text-amber-400">
              <span>Packing &amp; Delivery</span>
              <span className="font-semibold">Quoted by Seller</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Round Off</span>
              <span className="font-mono">{cartTotals.roundOff >= 0 ? `+${cartTotals.roundOff}` : cartTotals.roundOff}</span>
            </div>
            <div className="flex justify-between items-baseline pt-1.5 border-t border-slate-200 dark:border-slate-800">
              <span className="text-[11.5px] font-extrabold text-slate-900 dark:text-white">Est. Total</span>
              <motion.span
                key={cartTotals.estimatedTotal}
                initial={{ scale: 1.08 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.18 }}
                className="text-base font-black font-mono text-slate-900 dark:text-white"
              >
                {fmtINR(cartTotals.estimatedTotal)}
              </motion.span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Button
              disabled={submitCartMut.isPending}
              onClick={() => openOrderConfirm('ORDER')}
              className="w-full h-8.5 rounded-lg bg-[#2E2CA6] hover:bg-[#23218B] text-white font-bold text-[11.5px] shadow-xs cursor-pointer"
            >
              Place Sales Order
            </Button>
            <Button
              variant="outline"
              disabled={submitCartMut.isPending}
              onClick={() => openOrderConfirm('QUOTATION')}
              className="w-full h-8 rounded-lg border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-bold text-[11px] cursor-pointer"
            >
              Request Quotation
            </Button>
          </div>
          <p className="text-[9px] text-slate-500 leading-snug text-center">
            Online payment (QR, UPI, Card) unlocks once your Sales Order is raised.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-[#F6F7FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* FULL-WIDTH COMPACT HEADER (Deep Indigo Brand Theme) */}
      <header className="sticky top-0 z-30 bg-[#1B1954] text-white border-b border-white/10 shadow-sm w-full">
        <div className="w-full px-2.5 sm:px-4 h-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-500/30 border border-indigo-300/30 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-3.5 h-3.5 text-indigo-200" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-extrabold text-xs sm:text-[13px] tracking-tight uppercase truncate">
                {company?.companyName || 'B2B Storefront'}
              </div>
              <div className="text-[9.5px] text-indigo-200/90 truncate">
                {customer?.name} {account?.username ? `(@${account.username})` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('catalog')}
              className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                activeView === 'catalog'
                  ? 'bg-[#4644B8] text-white shadow-xs'
                  : 'text-indigo-100 hover:bg-white/10'
              }`}
            >
              Order products
            </button>

            <button
              type="button"
              onClick={() => setActiveView('orders')}
              className={`relative px-2.5 sm:px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                activeView === 'orders'
                  ? 'bg-[#4644B8] text-white shadow-xs'
                  : 'text-indigo-100 hover:bg-white/10'
              }`}
            >
              <span>My Orders</span>
              {pendingActionCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-amber-400 text-slate-900">
                  {pendingActionCount}
                </span>
              )}
            </button>

            {/* Cart Button (always visible as flying animation target!) */}
            <motion.button
              ref={headerCartRef}
              type="button"
              onClick={() => {
                if (activeView !== 'catalog') setActiveView('catalog');
                if (window.innerWidth < 1024) {
                  setMobileCartOpen(true);
                } else {
                  setCartCollapsed((prev) => !prev);
                }
              }}
              animate={cartTotals.count > 0 ? { scale: [1, 1.06, 1] } : {}}
              key={`hdr-cart-${cartTotals.count}`}
              transition={{ duration: 0.25 }}
              className="relative px-2 sm:px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Toggle Order Cart"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <motion.span
                key={`badge-${cartTotals.count}`}
                initial={{ scale: 1.45 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 18 }}
                className="font-mono font-black text-[10.5px]"
              >
                {liveCart.length}
              </motion.span>
              {cartTotals.estimatedTotal > 0 && (
                <span className="hidden md:inline font-mono text-[10px] opacity-95">
                  {fmtCompactINR(cartTotals.estimatedTotal)}
                </span>
              )}
            </motion.button>

            <button
              type="button"
              onClick={() => { clearSession(); navigate('/customer-portal/login', { replace: true }); }}
              className="px-2 py-1 rounded-lg text-indigo-200 hover:text-white hover:bg-white/10 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
              title="Logout"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* VIEW 1: FULL-SCREEN CATALOG (GRID + WHOLESALE ORDER SHEET) + COLLAPSIBLE CART */}
      {activeView === 'catalog' && (
        <div className="flex-1 flex w-full min-h-0 relative">
          {/* LEFT: FULL-WIDTH CATALOG AREA */}
          <div className="flex-1 min-w-0 flex flex-col px-2.5 sm:px-4 py-2.5 pb-20 lg:pb-4 space-y-2.5">
            {/* Compact Filter & View Switcher Bar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-2 sm:p-2.5 shadow-2xs space-y-2">
              {/* Row 1: Search + Quick Dropdowns + Grid/List Toggle + Cart Expand Button */}
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search products by name, code, SKU, brand..."
                    className="pl-8 h-8 text-[11.5px] rounded-lg bg-slate-50/70 dark:bg-slate-950/60"
                  />
                </div>

                <SearchableSelect
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="h-8 px-2 text-[11px] font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="popular">Sort: Top Selling</option>
                  <option value="rating">Sort: Top Rated</option>
                  <option value="price_asc">Price: Low → High</option>
                  <option value="price_desc">Price: High → Low</option>
                  <option value="name_asc">Name: A → Z</option>
                  <option value="newest">Newest First</option>
                </SearchableSelect>

                <button
                  type="button"
                  onClick={() => setShowPriceFilter((v) => !v)}
                  className={`h-8 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    showPriceFilter || minPrice || maxPrice
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50'
                  }`}
                  title="Price range filter"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span className="hidden sm:inline">Price</span>
                </button>

                {/* Grid / List View Switcher */}
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`h-7 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                    title="Grid Card View"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`h-7 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                      viewMode === 'list'
                        ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                    title="Wholesale Order Sheet (List View)"
                  >
                    <List className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">List</span>
                  </button>
                </div>

                {/* Desktop Cart Re-open Button when collapsed */}
                {cartCollapsed && (
                  <button
                    type="button"
                    onClick={() => setCartCollapsed(false)}
                    className="hidden lg:inline-flex h-8 px-2.5 rounded-lg bg-[#2E2CA6] text-white text-[11px] font-bold items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <PanelRightOpen className="w-3.5 h-3.5" />
                    <span>Show Cart ({liveCart.length})</span>
                  </button>
                )}
              </div>

              {/* Optional Price Range Inputs */}
              <AnimatePresence>
                {showPriceFilter && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center gap-1.5 pt-1">
                      <span className="text-[10px] font-bold text-slate-500">Price Range:</span>
                      <Input
                        type="number"
                        value={minPrice}
                        onChange={(e) => setMinPrice(e.target.value)}
                        placeholder="Min ₹"
                        className="w-20 h-7 text-[11px] font-mono rounded-lg"
                      />
                      <span className="text-slate-400 text-xs">–</span>
                      <Input
                        type="number"
                        value={maxPrice}
                        onChange={(e) => setMaxPrice(e.target.value)}
                        placeholder="Max ₹"
                        className="w-20 h-7 text-[11px] font-mono rounded-lg"
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Row 2: Smart Quick Filters + Product Count */}
              <div className="flex items-center flex-wrap gap-1">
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
                      className={`px-2 py-1 rounded-md text-[10.5px] font-bold border inline-flex items-center gap-1 transition-all cursor-pointer ${
                        active
                          ? 'bg-[#2E2CA6] text-white border-[#2E2CA6] shadow-2xs'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{pill.label}</span>
                    </button>
                  );
                })}

                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="px-2 py-1 text-[10.5px] font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    Clear all
                  </button>
                )}

                <span className="ml-auto text-[10.5px] font-semibold text-slate-500">
                  Showing <strong className="text-slate-800 dark:text-slate-200">{filteredProducts.length}</strong> of {products.length} products
                </span>
              </div>

              {/* Row 3: CLICKABLE CATEGORY PILLS */}
              <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1 overflow-x-auto pb-0.5">
                <span className="text-[9.5px] font-extrabold uppercase tracking-wide text-slate-400 shrink-0 mr-1">
                  Categories:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryId('ALL');
                    setSubcategoryId('ALL');
                  }}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition-all cursor-pointer ${
                    categoryId === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                  }`}
                >
                  All ({products.length})
                </button>
                {categories.map((cat) => {
                  const active = categoryId === cat.id;
                  const count = categoryCounts.get(cat.id) || 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        setCategoryId(active ? 'ALL' : cat.id);
                        setSubcategoryId('ALL');
                      }}
                      className={`shrink-0 px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                        active
                          ? 'bg-[#2E2CA6] text-white border-[#2E2CA6] shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40'
                      }`}
                    >
                      <span>{cat.name}</span>
                      <span className={`text-[9px] font-mono px-1 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Row 4: AUTO-EXPANDING SUBCATEGORY PILLS WHEN A CATEGORY IS CLICKED */}
              <AnimatePresence initial={false}>
                {categoryId !== 'ALL' && availableSubcategories.length > 0 && (
                  <motion.div
                    key={categoryId}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden"
                  >
                    <div className="pt-1.5 border-t border-dashed border-indigo-200 dark:border-indigo-900 flex items-center flex-wrap gap-1">
                      <span className="text-[9.5px] font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-400 shrink-0 mr-1 inline-flex items-center gap-0.5">
                        <ChevronRight className="w-3 h-3" /> {activeCategoryName} Subcategories:
                      </span>
                      <button
                        type="button"
                        onClick={() => setSubcategoryId('ALL')}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer ${
                          subcategoryId === 'ALL'
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                        }`}
                      >
                        All {activeCategoryName} ({categoryCounts.get(categoryId) || 0})
                      </button>
                      {availableSubcategories.map((sub) => {
                        const active = subcategoryId === sub.id;
                        const count = subcategoryCounts.get(sub.id) || 0;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setSubcategoryId(active ? 'ALL' : sub.id)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                              active
                                ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-indigo-200 dark:border-slate-700 hover:border-purple-400 hover:bg-purple-50/40'
                            }`}
                          >
                            <span>{sub.name}</span>
                            <span className={`text-[9px] font-mono ${active ? 'text-purple-100' : 'text-slate-400'}`}>
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Product Results */}
            {catalogLoading ? (
              <div className="p-12 text-center text-slate-400 text-xs">Loading product catalog...</div>
            ) : filteredProducts.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
                <Package className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No products match your selection</p>
                <Button size="sm" variant="outline" onClick={clearAllFilters} className="h-7 text-[11px]">
                  Clear filters
                </Button>
              </div>
            ) : viewMode === 'grid' ? (
              /* COMPACT RESPONSIVE GRID VIEW */
              <div className={`grid gap-2 ${
                cartCollapsed
                  ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
                  : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
              }`}>
                {filteredProducts.map((prod) => {
                  const inCart = cartByProductId.get(prod.id);
                  const stk = getStockPill(prod.currentStock);
                  const isFlashing = recentAddedId === prod.id;
                  return (
                    <motion.div
                      key={prod.id}
                      layout="position"
                      animate={isFlashing ? { scale: [1, 1.03, 1] } : {}}
                      transition={{ duration: 0.22 }}
                      className={`bg-white dark:bg-slate-900 rounded-xl p-2.5 flex flex-col justify-between gap-2 transition-all border ${
                        inCart
                          ? 'border-[#2E2CA6] ring-1 ring-[#2E2CA6]/20 shadow-sm'
                          : 'border-slate-200/90 dark:border-slate-800 hover:border-indigo-300 hover:shadow-sm'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[9.5px] font-bold text-slate-400 truncate">
                            {prod.code}
                          </span>
                          <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full border shrink-0 ${stk.cls}`}>
                            {stk.text}
                          </span>
                        </div>

                        <div>
                          <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white leading-tight line-clamp-2">
                            {prod.name}
                          </h3>
                          <p className="text-[9.5px] text-slate-500 truncate mt-0.5">
                            {prod.subcategoryName || prod.categoryName}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <div className="flex items-center gap-0.5" title="Rate this product">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={() => rateProductMut.mutate({ productId: prod.id, rating: star })}
                                className="cursor-pointer hover:scale-125 transition-transform"
                              >
                                <Star
                                  className={`w-2.5 h-2.5 ${
                                    star <= Math.round(prod.myRating || prod.avgRating || 0)
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-slate-300 dark:text-slate-700'
                                  }`}
                                />
                              </button>
                            ))}
                            {prod.avgRating > 0 && (
                              <span className="ml-0.5 font-mono text-[9px] text-slate-500">{prod.avgRating}</span>
                            )}
                          </div>
                          {prod.unitsSold > 0 && (
                            <span className="text-[9px] font-bold text-orange-600 inline-flex items-center gap-0.5 shrink-0">
                              <Flame className="w-2.5 h-2.5" />{prod.unitsSold}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1.5">
                        <div className="min-w-0 leading-tight">
                          <div className="text-[12.5px] font-black font-mono text-slate-900 dark:text-white truncate">
                            {fmtCompactINR(prod.salePrice)}
                            <span className="text-[9px] font-medium text-slate-400">/{prod.uomName}</span>
                          </div>
                          <div className="text-[8.5px] font-mono text-slate-400">+{prod.gstRate}% GST</div>
                        </div>

                        {inCart ? (
                          <QtyStepper
                            compact
                            value={inCart.quantity}
                            onDecrement={() => updateCartQty(prod.id, inCart.quantity - 1)}
                            onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                            onChange={(q) => updateCartQty(prod.id, q)}
                          />
                        ) : (
                          <motion.button
                            whileTap={{ scale: 0.9 }}
                            type="button"
                            onClick={(e) => handleQuickAdd(prod, e, 1)}
                            className="h-6.5 px-2.5 rounded-lg bg-[#2E2CA6] hover:bg-[#23218B] text-white text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer shadow-2xs shrink-0"
                          >
                            <Plus className="w-3 h-3" /> Add
                          </motion.button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              /* WHOLESALE ORDER SHEET — DENSE RESPONSIVE LIST VIEW */
              <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden">
                {/* Desktop / Tablet Dense Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-950/70 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-left">Product</th>
                        <th className="py-2 px-2 text-left">Code</th>
                        <th className="py-2 px-2 text-left">Category</th>
                        <th className="py-2 px-2 text-center">Stock</th>
                        <th className="py-2 px-2 text-right">Rate</th>
                        <th className="py-2 px-2 text-center">GST</th>
                        <th className="py-2 px-2 text-center w-28">Quantity</th>
                        <th className="py-2 px-3 text-right w-24">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredProducts.map((prod) => {
                        const inCart = cartByProductId.get(prod.id);
                        const qty = inCart ? Number(inCart.quantity || 0) : 0;
                        const amount = qty * Number(prod.salePrice || 0);
                        const stk = getStockPill(prod.currentStock);
                        const barColor = getAccentBar(prod.categoryName || prod.code);

                        return (
                          <tr
                            key={prod.id}
                            className={`transition-colors ${
                              qty > 0
                                ? 'bg-amber-50/70 dark:bg-indigo-950/35'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                            }`}
                          >
                            <td className="py-1.5 px-3 min-w-[180px]">
                              <div className="flex items-center gap-2">
                                <span className={`w-1.5 h-6 rounded-full shrink-0 ${barColor}`} />
                                <div className="min-w-0 leading-tight">
                                  <div className="font-bold text-[11px] text-slate-900 dark:text-white truncate">
                                    {prod.name}
                                  </div>
                                  {prod.subcategoryName && (
                                    <div className="text-[9.5px] text-slate-500 truncate">{prod.subcategoryName}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-1.5 px-2 font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {prod.code}
                            </td>
                            <td className="py-1.5 px-2 text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {prod.categoryName}
                            </td>
                            <td className="py-1.5 px-2 text-center whitespace-nowrap">
                              <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border ${stk.cls}`}>
                                {prod.currentStock > 0 ? `${prod.currentStock} in stock` : 'Stock 0'}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              {fmtINR(prod.salePrice)}
                              <span className="text-[9px] text-slate-400 font-normal">/{prod.uomName}</span>
                            </td>
                            <td className="py-1.5 px-2 text-center font-mono text-[10.5px] text-slate-500 whitespace-nowrap">
                              {prod.gstRate}%
                            </td>
                            <td className="py-1.5 px-2 text-center whitespace-nowrap">
                              <QtyStepper
                                compact
                                value={qty}
                                onDecrement={() => updateCartQty(prod.id, Math.max(0, qty - 1))}
                                onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                                onChange={(nextQty) => {
                                  if (nextQty <= 0) removeFromCart(prod.id);
                                  else if (inCart) updateCartQty(prod.id, nextQty);
                                  else addToCart(prod, nextQty);
                                }}
                              />
                            </td>
                            <td className="py-1.5 px-3 text-right font-mono font-extrabold text-[11px] text-slate-900 dark:text-white whitespace-nowrap">
                              {qty > 0 ? fmtINR(amount) : <span className="text-slate-300 dark:text-slate-700">—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Compact Row List */}
                <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredProducts.map((prod) => {
                    const inCart = cartByProductId.get(prod.id);
                    const qty = inCart ? Number(inCart.quantity || 0) : 0;
                    const stk = getStockPill(prod.currentStock);
                    const barColor = getAccentBar(prod.categoryName || prod.code);

                    return (
                      <div
                        key={prod.id}
                        className={`p-2 flex items-center justify-between gap-2 ${
                          qty > 0 ? 'bg-amber-50/70 dark:bg-indigo-950/35' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className={`w-1 h-7 rounded-full shrink-0 ${barColor}`} />
                          <div className="min-w-0 leading-tight">
                            <div className="font-bold text-[11px] truncate">{prod.name}</div>
                            <div className="text-[9.5px] font-mono text-slate-500 flex items-center gap-1.5 flex-wrap">
                              <span>{prod.code}</span>
                              <span>{fmtCompactINR(prod.salePrice)}/{prod.uomName}</span>
                              <span>+{prod.gstRate}%</span>
                              <span className={`px-1 rounded border text-[8.5px] font-bold ${stk.cls}`}>{stk.text}</span>
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0">
                          {qty > 0 ? (
                            <QtyStepper
                              compact
                              value={qty}
                              onDecrement={() => updateCartQty(prod.id, Math.max(0, qty - 1))}
                              onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                              onChange={(nextQty) => {
                                if (nextQty <= 0) removeFromCart(prod.id);
                                else if (inCart) updateCartQty(prod.id, nextQty);
                                else addToCart(prod, nextQty);
                              }}
                            />
                          ) : (
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              type="button"
                              onClick={(e) => handleQuickAdd(prod, e, 1)}
                              className="h-6.5 px-2 rounded-lg bg-[#2E2CA6] text-white text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add
                            </motion.button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Compact Wholesale Bottom Action Bar (List View when Desktop Cart is collapsed) */}
            {viewMode === 'list' && cartCollapsed && liveCart.length > 0 && (
              <div className="hidden lg:flex sticky bottom-2 z-20 items-center justify-between gap-4 px-4 py-2.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-indigo-200 dark:border-indigo-800 shadow-lg text-[11px]">
                <div className="flex items-center gap-5 font-mono">
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">Items</span><strong>{liveCart.length} ({cartTotals.count}u)</strong></div>
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">Taxable</span><strong>{fmtINR(cartTotals.subtotal)}</strong></div>
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">GST</span><strong>{fmtINR(cartTotals.gst)}</strong></div>
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">Packing &amp; Delivery</span><strong className="font-sans text-amber-700">Quoted by Seller</strong></div>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="text-right font-mono">
                    <span className="text-[9px] font-sans text-slate-400 block">Est. Total</span>
                    <strong className="text-base font-black">{fmtINR(cartTotals.estimatedTotal)}</strong>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openOrderConfirm('QUOTATION')}
                    className="h-8 text-[11px] font-bold border-indigo-300 text-indigo-700 cursor-pointer"
                  >
                    Request Quotation
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => openOrderConfirm('ORDER')}
                    className="h-8 text-[11px] font-bold bg-[#2E2CA6] hover:bg-[#23218B] text-white cursor-pointer"
                  >
                    Place Sales Order
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: COLLAPSIBLE DESKTOP ORDER CART PANEL */}
          <AnimatePresence initial={false}>
            {!cartCollapsed && (
              <motion.aside
                key="desktop-cart"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 320, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: 'easeInOut' }}
                className="hidden lg:block shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-12 h-[calc(100vh-3rem)] overflow-hidden"
              >
                <div className="w-[320px] h-full">
                  {renderCartContent(false)}
                </div>
              </motion.aside>
            )}
          </AnimatePresence>

          {/* MOBILE / TABLET STICKY BOTTOM CART BAR */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#1B1954] text-white px-3 py-2 border-t border-white/15 shadow-xl flex items-center justify-between gap-3">
            <div className="leading-tight min-w-0">
              <div className="text-[10px] text-indigo-200">
                {liveCart.length} {liveCart.length === 1 ? 'item' : 'items'} • {cartTotals.count} units
              </div>
              <div className="font-mono font-black text-sm truncate">
                {fmtINR(cartTotals.estimatedTotal)}
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => setMobileCartOpen(true)}
              className="h-8 px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              View Order Cart
            </Button>
          </div>

          {/* MOBILE / TABLET SLIDE-OVER CART DRAWER */}
          <AnimatePresence>
            {mobileCartOpen && (
              <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setMobileCartOpen(false)}
                  className="fixed inset-0 bg-black/50 backdrop-blur-xs"
                />
                <motion.div
                  initial={{ x: '100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  className="relative z-10 w-full max-w-[340px] h-full shadow-2xl overflow-hidden"
                >
                  {renderCartContent(true)}
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* VIEW 2: MY ORDERS (FULL-WIDTH COMPACT + LIVE 5-STEP TIMELINE) */}
      {activeView === 'orders' && (
        <main className="flex-1 w-full px-2.5 sm:px-4 py-3 space-y-2.5">
          <div className="px-3 py-2 rounded-xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-indigo-900 dark:text-indigo-200">
            <div className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 text-indigo-600" />
              <span>Track live updates from <strong>Order Placed</strong> → <strong>Order Received</strong> → <strong>Waiting Dispatch / On Production</strong> → <strong>Out for Delivery</strong> → <strong>Delivered</strong>.</span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300">
              Auto-refreshes every 30s
            </span>
          </div>

          {ordersLoading ? (
            <div className="p-10 text-center text-slate-400 text-xs">Loading your orders...</div>
          ) : myOrders.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <ShoppingBag className="w-8 h-8 mx-auto text-slate-300" />
              <p className="font-bold text-xs text-slate-600 dark:text-slate-300">No orders placed yet</p>
              <Button size="sm" onClick={() => setActiveView('catalog')} className="h-7.5 text-[11px] bg-[#2E2CA6] text-white">
                Order Products
              </Button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {myOrders.map((order) => {
                const st = ORDER_STATUS_META[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600' };
                const isPaid = ['PAID', 'SUCCESS'].includes(order.paymentStatus);
                const canPay = PAYMENT_UNLOCKED_STATUSES.includes(order.status) && Boolean(order.erpSalesOrderId) && !isPaid;
                const stockByProd = new Map(((order.stockCheckMeta && order.stockCheckMeta.items) || []).map((s) => [s.productId, s]));
                const hasDispatchDetails = Boolean(order.expectedDeliveryDate || order.requestedDeliveryDate || order.deliveryMode || order.transporterName || order.vehicleNo || order.lrNo || order.allocatedLotNo);

                return (
                  <div key={order.id} className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-3 shadow-2xs space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-black text-xs text-indigo-700 dark:text-indigo-400">{order.orderNumber}</span>
                          <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-bold text-slate-600 dark:text-slate-300">
                            {order.orderType === 'QUOTATION' ? 'Quotation Request' : 'B2B Sale Order'}
                          </span>
                          <span className={`px-2 py-0.2 rounded-full text-[9.5px] font-bold border ${st.cls}`}>{st.label}</span>
                          <span className={`px-2 py-0.2 rounded-full text-[9.5px] font-extrabold border ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}>
                            {isPaid ? 'PAID' : `PAYMENT: ${order.paymentStatus}`}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500">
                          Placed {new Date(order.createdAt).toLocaleString('en-IN')}
                          {order.paymentChannel ? ` • Paid via ${order.paymentChannel}` : ''}
                          {order.paymentReference ? ` (Ref: ${order.paymentReference})` : ''}
                        </p>
                      </div>

                      <div className="text-left sm:text-right font-mono">
                        <div className="text-[9px] uppercase text-slate-400 font-sans font-bold">Total Payable</div>
                        <div className="text-base font-black text-slate-900 dark:text-white">{fmtINR(order.grandTotal)}</div>
                      </div>
                    </div>

                    <OrderLifecycleTimeline order={order} />

                    {hasDispatchDetails && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 rounded-lg bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-900 text-[10.5px]">
                        <div>
                          <span className="text-[9px] font-bold uppercase text-sky-600 flex items-center gap-1"><Calendar className="w-2.5 h-2.5" /> Delivery Date</span>
                          <strong className="font-mono">
                            {order.expectedDeliveryDate
                              ? new Date(order.expectedDeliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                              : order.requestedDeliveryDate
                              ? new Date(order.requestedDeliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                              : 'TBD'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold uppercase text-sky-600 flex items-center gap-1"><Truck className="w-2.5 h-2.5" /> Mode</span>
                          <strong>{order.deliveryMode || 'TBD'}</strong>
                        </div>
                        {(order.transporterName || order.vehicleNo) && (
                          <div>
                            <span className="text-[9px] font-bold uppercase text-sky-600 block">Transporter / Vehicle</span>
                            <strong className="font-mono">{[order.transporterName, order.vehicleNo].filter(Boolean).join(' • ')}</strong>
                          </div>
                        )}
                        {(order.lrNo || order.allocatedLotNo || order.ewayBillNo) && (
                          <div>
                            <span className="text-[9px] font-bold uppercase text-sky-600 block">LR / Lot / e-Way</span>
                            <strong className="font-mono">
                              {[order.lrNo ? `LR:${order.lrNo}` : '', order.allocatedLotNo ? `Lot:${order.allocatedLotNo}` : '', order.ewayBillNo ? `EWB:${order.ewayBillNo}` : ''].filter(Boolean).join(' • ')}
                            </strong>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-100 dark:border-slate-800 overflow-hidden text-[11px]">
                      {(order.items || []).map((it) => {
                        const stk = stockByProd.get(it.productId);
                        return (
                          <div key={it.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/30">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold truncate">{it.productName}</span>
                                {stk && (
                                  <span className={`px-1.5 py-0.2 rounded-full text-[8.5px] font-bold border ${
                                    stk.inStock ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-orange-50 text-orange-700 border-orange-200'
                                  }`}>
                                    {stk.inStock ? 'In Stock' : `On Production (Short ${stk.shortfall})`}
                                  </span>
                                )}
                              </div>
                              <div className="text-[9.5px] text-slate-500 font-mono">
                                {it.quantity} {it.uomName} × {fmtINR(it.unitPrice)} • GST {Number(it.gstRate)}%
                              </div>
                            </div>
                            <div className="font-mono font-bold shrink-0">{fmtINR(it.lineTotal)}</div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 text-[10px] font-mono">
                      <div><span className="text-slate-400 block text-[9px] font-sans">Taxable</span><strong>{fmtINR(order.subtotal)}</strong></div>
                      <div><span className="text-slate-400 block text-[9px] font-sans">GST</span><strong>{fmtINR(order.gstAmount)}</strong></div>
                      <div><span className="text-slate-400 block text-[9px] font-sans">Packing</span><strong>{fmtINR(order.packingCharges)}</strong></div>
                      <div><span className="text-slate-400 block text-[9px] font-sans">Delivery</span><strong>{fmtINR(order.deliveryCharges)}</strong></div>
                      <div><span className="text-slate-400 block text-[9px] font-sans">Round Off</span><strong>{Number(order.roundOff || 0)}</strong></div>
                      <div><span className="text-indigo-600 block text-[9px] font-sans font-bold">Grand Total</span><strong className="text-indigo-600">{fmtINR(order.grandTotal)}</strong></div>
                    </div>

                    {order.adminQuotationNote && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 text-[10.5px]">
                        <strong>Seller Note:</strong> {order.adminQuotationNote}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                        {!canPay && !isPaid && (
                          <>
                            <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                            <span>
                              {(order.status === 'ORDER_PLACED' || order.status === 'REQUESTED') && 'Order Placed! Waiting for seller to confirm pricing, delivery date & mode.'}
                              {order.status === 'QUOTATION_SENT' && 'Review the Price Quote above, then Accept or Decline.'}
                              {order.status === 'QUOTATION_ACCEPTED' && 'Accepted! Payment unlocks once Sales Order is raised.'}
                              {order.status === 'QUOTATION_REJECTED' && 'You declined this quotation.'}
                              {order.status === 'ORDER_RECEIVED' && 'Order Received! Checking stock.'}
                              {order.status === 'WAITING_FOR_DISPATCH' && 'In stock! Waiting for dispatch & lot assignment.'}
                              {order.status === 'ON_PRODUCTION' && 'Ordered quantity exceeds current stock. Order is on production.'}
                              {(order.status === 'OUT_FOR_DELIVERY' || order.status === 'DISPATCHED') && 'Dispatched & Out for Delivery!'}
                              {(order.status === 'DELIVERED' || order.status === 'INVOICED') && 'Marked as Delivered!'}
                            </span>
                          </>
                        )}
                        {isPaid && (
                          <span className="text-emerald-600 font-bold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Paid ({fmtINR(order.paidAmount)})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {order.status === 'QUOTATION_SENT' && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDecisionAlert({
                                title: 'Decline This Quotation?',
                                message: `Reject quotation ${order.orderNumber} (${fmtINR(order.grandTotal)})?`,
                                confirmLabel: 'Yes, Decline',
                                tone: 'rose',
                                onConfirm: () => respondQuotationMut.mutate({ id: order.id, action: 'REJECT', note: 'Declined by customer' })
                              })}
                              className="h-7 px-2.5 text-[10.5px] border-rose-200 text-rose-600 font-bold"
                            >
                              Decline
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => setDecisionAlert({
                                title: 'Accept Quotation?',
                                message: `Accept Quotation ${order.orderNumber} for ${fmtINR(order.grandTotal)} (incl. GST, Packing & Delivery)?`,
                                confirmLabel: 'Accept Quotation',
                                tone: 'emerald',
                                onConfirm: () => respondQuotationMut.mutate({ id: order.id, action: 'ACCEPT', note: 'Accepted by customer' })
                              })}
                              className="h-7 px-2.5 text-[10.5px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                            >
                              <Check className="w-3 h-3 mr-1" /> Accept Quote
                            </Button>
                          </>
                        )}

                        {canPay && (
                          <Button
                            size="sm"
                            disabled={cfProcessing}
                            onClick={() => openCashfreeCheckout(order)}
                            className="h-7.5 px-3 text-[10.5px] bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-lg"
                          >
                            <CreditCard className="w-3.5 h-3.5 mr-1" />
                            Pay {fmtINR(order.grandTotal)}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* FLYING ADD-TO-CART ANIMATION LAYER */}
      <div className="pointer-events-none fixed inset-0 z-[120] overflow-hidden">
        {flyItems.map((fly) => (
          <motion.div
            key={fly.id}
            initial={{ x: fly.startX - 18, y: fly.startY - 10, scale: 1, opacity: 1 }}
            animate={{ x: fly.endX - 18, y: fly.endY - 10, scale: 0.35, opacity: 0.15 }}
            transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => setFlyItems((prev) => prev.filter((item) => item.id !== fly.id))}
            className="fixed top-0 left-0 px-2 py-0.5 rounded-full bg-[#2E2CA6] text-white text-[9.5px] font-mono font-black shadow-lg"
          >
            {fly.label}
          </motion.div>
        ))}
      </div>

      {/* COMPACT ADD-TO-CART TOAST */}
      <AnimatePresence>
        {addedToast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ duration: 0.18 }}
            className="fixed bottom-16 lg:bottom-4 left-1/2 -translate-x-1/2 z-[110] px-3 py-1.5 rounded-full bg-slate-900/95 text-white text-[11px] font-bold shadow-xl inline-flex items-center gap-1.5 pointer-events-none"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Added {addedToast.name} ({addedToast.code})</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* CONFIRMATION ALERT MODAL */}
      {decisionAlert && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-700 rounded-2xl shadow-2xl w-full max-w-md p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4.5 h-4.5" />
              </div>
              <div>
                <h4 className="font-black text-xs text-slate-900 dark:text-white">{decisionAlert.title}</h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">{decisionAlert.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={() => setDecisionAlert(null)} className="h-8 text-xs">Cancel</Button>
              <Button
                size="sm"
                onClick={decisionAlert.onConfirm}
                className={`h-8 text-xs font-bold text-white ${
                  decisionAlert.tone === 'rose'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : decisionAlert.tone === 'emerald'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-[#2E2CA6] hover:bg-[#23218B]'
                }`}
              >
                {decisionAlert.confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CASHFREE CHECKOUT MODAL */}
      {cashfreeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-3.5 bg-gradient-to-r from-[#1B1954] to-[#4644B8] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-300" />
                <div>
                  <h3 className="font-black text-xs">Cashfree Secure Checkout</h3>
                  <p className="text-[10px] text-indigo-100">
                    Order {cashfreeModal.order.orderNumber} • {cashfreeModal.session.mode}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setCashfreeModal(null)} className="p-1 rounded-lg hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 space-y-3 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 font-mono text-[10.5px]">
                <div className="flex justify-between"><span>Items Taxable:</span><span>{fmtINR(cashfreeModal.order.subtotal)}</span></div>
                <div className="flex justify-between"><span>GST + Pkg + Delivery:</span><span>{fmtINR(Number(cashfreeModal.order.gstAmount) + Number(cashfreeModal.order.packingCharges) + Number(cashfreeModal.order.deliveryCharges))}</span></div>
                <div className="flex justify-between"><span>Round Off:</span><span>{Number(cashfreeModal.order.roundOff || 0)}</span></div>
                <div className="flex justify-between text-xs font-black text-indigo-600 pt-1 border-t">
                  <span>Total Payable:</span>
                  <span>{fmtINR(cashfreeModal.session.payableAmount)}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {[
                  { id: 'QR', label: 'QR Scan', icon: QrCode },
                  { id: 'UPI', label: 'UPI ID', icon: Smartphone },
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
                      className={`p-2 rounded-lg border text-[10px] font-bold flex flex-col items-center gap-1 cursor-pointer transition-all ${
                        active ? 'bg-indigo-50 border-indigo-500 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300' : 'border-slate-200 dark:border-slate-800 text-slate-600'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {payChannel === 'QR' && (
                <div className="p-3 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 dark:bg-indigo-950/20 text-center space-y-1.5">
                  <div className="w-24 h-24 mx-auto bg-white p-1.5 rounded-xl border flex items-center justify-center">
                    <QrCode className="w-18 h-18 text-slate-800" />
                  </div>
                  <p className="font-bold text-[11px]">Scan with GPay, PhonePe, Paytm or BHIM</p>
                  <p className="text-[9.5px] font-mono text-slate-500">Ref: {cashfreeModal.session.cashfreeOrderId}</p>
                </div>
              )}

              {payChannel === 'UPI' && (
                <div className="space-y-1">
                  <Label className="text-[10.5px] font-bold">Enter UPI ID</Label>
                  <Input value={upiIdInput} onChange={(e) => setUpiIdInput(e.target.value)} placeholder="customer@okicici" className="h-8 font-mono text-xs" />
                </div>
              )}

              {(payChannel === 'CREDIT_CARD' || payChannel === 'DEBIT_CARD') && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <Label className="text-[10.5px] font-bold">{payChannel === 'CREDIT_CARD' ? 'Credit' : 'Debit'} Card Number</Label>
                    <Input value={cardLast4} onChange={(e) => setCardLast4(e.target.value)} placeholder="4111 •••• •••• 1111" className="h-8 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-[10.5px] font-bold">Expiry</Label>
                    <Input placeholder="MM/YY" className="h-8 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-[10.5px] font-bold">CVV</Label>
                    <Input type="password" placeholder="•••" className="h-8 font-mono text-xs" />
                  </div>
                </div>
              )}

              <Button
                disabled={cfProcessing}
                onClick={confirmCashfreePayment}
                className="w-full h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs"
              >
                {cfProcessing ? 'Verifying...' : `Complete ${fmtINR(cashfreeModal.session.payableAmount)} Payment`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
