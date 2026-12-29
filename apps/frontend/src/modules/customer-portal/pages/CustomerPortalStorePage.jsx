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
  PanelRightClose, PanelRightOpen, ChevronRight, SlidersHorizontal,
  Heart, Sun, Moon, Sparkles, Home, FileText, Receipt, MapPin,
  User, HelpCircle, Bell, Menu, ListOrdered, Phone, Mail, Building2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Swal from 'sweetalert2';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';
import CustomerPortalDashboard from '../components/CustomerPortalDashboard';

const THEME_KEY = 'cp_store_theme';
const fmtINR = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtRoundOff = (v) => {
  const n = Number(v || 0);
  return `${n >= 0 ? '+' : '-'}₹${Math.abs(n).toFixed(2)}`;
};
const fmtCompactINR = (v) => {
  const n = Number(v || 0);
  return Number.isInteger(n) ? `₹${n.toLocaleString('en-IN')}` : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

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

const CATEGORY_PALETTE = [
  { key: 'cassata', dot: 'bg-pink-500', bar: 'bg-pink-500', topBorder: 'border-t-pink-500', text: 'text-pink-600 dark:text-pink-400', activeBg: 'bg-pink-600 border-pink-600 text-white' },
  { key: 'family pack', dot: 'bg-blue-600', bar: 'bg-blue-600', topBorder: 'border-t-blue-600', text: 'text-blue-600 dark:text-blue-400', activeBg: 'bg-blue-600 border-blue-600 text-white' },
  { key: 'fd gallon', dot: 'bg-amber-700', bar: 'bg-amber-700', topBorder: 'border-t-amber-700', text: 'text-amber-700 dark:text-amber-400', activeBg: 'bg-amber-700 border-amber-700 text-white' },
  { key: 'gallon', dot: 'bg-amber-500', bar: 'bg-amber-500', topBorder: 'border-t-amber-500', text: 'text-amber-600 dark:text-amber-400', activeBg: 'bg-amber-600 border-amber-600 text-white' },
  { key: 'ice cream', dot: 'bg-slate-500', bar: 'bg-slate-500', topBorder: 'border-t-slate-500', text: 'text-slate-600 dark:text-slate-400', activeBg: 'bg-slate-600 border-slate-600 text-white' },
  { key: 'kulfi', dot: 'bg-rose-600', bar: 'bg-rose-600', topBorder: 'border-t-rose-600', text: 'text-rose-600 dark:text-rose-400', activeBg: 'bg-rose-600 border-rose-600 text-white' },
  { key: 'matka', dot: 'bg-orange-800', bar: 'bg-orange-800', topBorder: 'border-t-orange-800', text: 'text-orange-800 dark:text-orange-400', activeBg: 'bg-orange-800 border-orange-800 text-white' },
  { key: 'popsicle', dot: 'bg-violet-600', bar: 'bg-violet-600', topBorder: 'border-t-violet-600', text: 'text-violet-600 dark:text-violet-400', activeBg: 'bg-violet-600 border-violet-600 text-white' },
  { key: 'stick bar', dot: 'bg-teal-600', bar: 'bg-teal-600', topBorder: 'border-t-teal-600', text: 'text-teal-600 dark:text-teal-400', activeBg: 'bg-teal-600 border-teal-600 text-white' },
  { key: 'tub', dot: 'bg-sky-500', bar: 'bg-sky-500', topBorder: 'border-t-sky-500', text: 'text-sky-600 dark:text-sky-400', activeBg: 'bg-sky-600 border-sky-600 text-white' }
];

const getCategoryTheme = (name = '') => {
  const lower = String(name || '').toLowerCase();
  const matched = CATEGORY_PALETTE.find((p) => lower.includes(p.key));
  if (matched) return matched;
  let hash = 0;
  for (let i = 0; i < lower.length; i += 1) hash = (hash * 31 + lower.charCodeAt(i)) % 997;
  return CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
};

const getMinOrderQty = (item) => Math.max(1, Number(item?.minOrderQty || 1));

const ORDER_STATUS_META = {
  ORDER_PLACED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  REQUESTED: { label: 'Order Placed', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  QUOTATION_SENT: { label: 'Price Quote Received', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  QUOTATION_ACCEPTED: { label: 'Accepted • Awaiting SO', cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' },
  QUOTATION_REJECTED: { label: 'Quotation Declined', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  ORDER_RECEIVED: { label: 'Order Received', cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800' },
  WAITING_FOR_DISPATCH: { label: 'Waiting for Dispatch', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  ON_PRODUCTION: { label: 'Order is on Production', cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800' },
  SALES_ORDER_RAISED: { label: 'Order Received • Ready to Pay', cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  DISPATCHED: { label: 'Out for Delivery', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  DELIVERED: { label: 'Marked as Delivered', cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800' },
  INVOICED: { label: 'Delivered & Invoiced', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400' }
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
              : 'bg-[#064635] text-white border-[#064635] ring-3 ring-emerald-100 dark:bg-emerald-600 dark:border-emerald-500 dark:ring-emerald-950/70'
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
                  ? (step.isProd ? 'text-orange-700 dark:text-orange-300' : 'text-emerald-800 dark:text-emerald-300')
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

function getMoqPill(minOrderQty, uom = 'pcs') {
  const moq = Math.max(1, Number(minOrderQty || 1));
  if (moq > 1) {
    return {
      text: `Min. ${moq} ${uom}`,
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
    };
  }
  return {
    text: `Min. 1 ${uom}`,
    cls: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700'
  };
}

/**
 * Custom Forest-Emerald Pill Quantity Stepper (matches uploaded screenshot design):
 * Deep forest outer pill + soft mint rounded-square - / + buttons + bold centered qty & unit.
 */
function EmeraldPillStepper({ value, unit = 'pcs', onDecrement, onIncrement, onChange, size = 'md' }) {
  const isSm = size === 'sm';
  return (
    <div
      className={`inline-flex items-center justify-between bg-[#064635] dark:bg-[#05382A] border border-[#0B5D47] dark:border-emerald-500/40 rounded-full shadow-sm select-none ${
        isSm ? 'p-0.5 gap-1 h-7.5 min-w-[92px]' : 'p-1 gap-1.5 h-9 min-w-[114px]'
      }`}
    >
      <motion.button
        whileTap={{ scale: 0.86 }}
        type="button"
        onClick={onDecrement}
        className={`flex items-center justify-center rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] cursor-pointer transition-colors shrink-0 ${
          isSm ? 'w-6 h-6' : 'w-7 h-7'
        }`}
        aria-label="Decrease quantity"
      >
        <Minus className={isSm ? 'w-3 h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
      </motion.button>

      <div className="flex flex-col items-center justify-center leading-none min-w-[28px] px-0.5">
        <input
          type="number"
          min="0"
          value={value}
          onChange={(e) => {
            const parsed = parseInt(e.target.value, 10);
            onChange(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
          }}
          className={`text-center font-mono font-black text-white bg-transparent outline-none leading-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            isSm ? 'w-8 text-[11px]' : 'w-9 text-xs'
          }`}
        />
        <span className={`font-semibold text-emerald-100/90 uppercase tracking-tight leading-none mt-0.5 ${isSm ? 'text-[7.5px]' : 'text-[8px]'}`}>
          {unit}
        </span>
      </div>

      <motion.button
        whileTap={{ scale: 0.86 }}
        type="button"
        onClick={onIncrement}
        className={`flex items-center justify-center rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] cursor-pointer transition-colors shrink-0 ${
          isSm ? 'w-6 h-6' : 'w-7 h-7'
        }`}
        aria-label="Increase quantity"
      >
        <Plus className={isSm ? 'w-3 h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
      </motion.button>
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

  // Persistent Dark / Light theme shared with CustomerPortalLoginPage
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const [activeView, setActiveView] = useState('dashboard'); // 'dashboard' | 'add_order' | 'catalog' | 'wishlist' | 'orders' | 'quotations' | 'track' | 'payments' | 'invoices' | 'addresses' | 'profile' | 'help'
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('cp_store_view_mode') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [universalSearchOpen, setUniversalSearchOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [highlightedOrderId, setHighlightedOrderId] = useState(null);
  const universalSearchRef = useRef(null);
  const bellRef = useRef(null);
  const [categoryId, setCategoryId] = useState('ALL');
  const [subcategoryId, setSubcategoryId] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState('all'); // 'all' | 'top_selling' | 'top_rated' | 'low_cost'
  const [sortBy, setSortBy] = useState('popular');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [showPriceFilter, setShowPriceFilter] = useState(false);

  // Collapsible cart panel (desktop) + Drawer (mobile/tablet)
  const [cartCollapsed, setCartCollapsed] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [showBillTo, setShowBillTo] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));

  const isCatalogView = activeView === 'catalog' || activeView === 'add_order';
  const isCartOpenOnScreen = (isCatalogView && isDesktop && !cartCollapsed) || mobileCartOpen;

  // Order metadata fields (delivery date & mode of delivery are set by ERP after order review)
  const [deliveryAddress, setDeliveryAddress] = useState(customer?.address || '');
  const [billToAddress, setBillToAddress] = useState(customer?.address || '');
  const [customerNote, setCustomerNote] = useState('');
  const [orderTypeFilter, setOrderTypeFilter] = useState('ALL'); // 'ALL' | 'PORTAL' | 'SALES_ORDER' | 'INVOICE' | 'QUOTATION'

  // Add-to-cart flying animation + 3-second Zepto-style "Added to Cart" popup
  const headerCartRef = useRef(null);
  const [flyItems, setFlyItems] = useState([]);
  const [cartPopupVisible, setCartPopupVisible] = useState(false);
  const [recentAddedIds, setRecentAddedIds] = useState([]); // ordered newest-first
  const [recentAddedFlashId, setRecentAddedFlashId] = useState(null);
  const [popupSeq, setPopupSeq] = useState(0);
  const popupTimerRef = useRef(null);
  const flashTimerRef = useRef(null);

  // Confirmation Alert Modal + Logout Confirm Modal
  const [decisionAlert, setDecisionAlert] = useState(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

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

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => {
      const desktopNow = window.innerWidth >= 1024;
      setIsDesktop(desktopNow);
      if (desktopNow && !cartCollapsed && (activeView === 'catalog' || activeView === 'add_order')) {
        setCartPopupVisible(false);
        if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [cartCollapsed, activeView]);

  useEffect(() => {
    const onOutsideClick = (ev) => {
      if (universalSearchRef.current && !universalSearchRef.current.contains(ev.target)) {
        setUniversalSearchOpen(false);
      }
      if (bellRef.current && !bellRef.current.contains(ev.target)) {
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  useEffect(() => () => {
    if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
  }, []);

  useEffect(() => {
    if (isCartOpenOnScreen && popupTimerRef.current) {
      clearTimeout(popupTimerRef.current);
    }
  }, [isCartOpenOnScreen]);

  const { data: profileRes } = useQuery({
    queryKey: ['cp-profile'],
    queryFn: () => customerApi.get('/customer-portal/auth/me').then((r) => r.data),
    enabled: Boolean(token)
  });

  const { data: catalogRes, isLoading: catalogLoading } = useQuery({
    queryKey: ['cp-catalog', account?.id],
    queryFn: () => customerApi.get('/customer-portal/catalog').then((r) => r.data),
    enabled: Boolean(token)
  });

  const { data: wishlistRes, isLoading: wishlistLoading } = useQuery({
    queryKey: ['cp-wishlist', account?.id],
    queryFn: () => customerApi.get('/customer-portal/wishlist').then((r) => r.data),
    enabled: Boolean(token)
  });

  const { data: myOrders = [], isLoading: ordersLoading } = useQuery({
    queryKey: ['cp-my-orders', account?.id],
    queryFn: () => customerApi.get('/customer-portal/orders').then((r) => r.data || []),
    enabled: Boolean(token),
    refetchInterval: 30000,
    refetchOnWindowFocus: true
  });

  const company = profileRes?.company;
  const products = useMemo(() => catalogRes?.products || [], [catalogRes]);
  const categories = useMemo(() => catalogRes?.categories || [], [catalogRes]);
  const subcategories = useMemo(() => catalogRes?.subcategories || [], [catalogRes]);
  const wishlistItems = useMemo(() => wishlistRes?.items || [], [wishlistRes]);
  const wishlistIdSet = useMemo(() => {
    if (wishlistRes?.productIds) return new Set(wishlistRes.productIds);
    return new Set(products.filter((p) => p.isWishlisted).map((p) => p.id));
  }, [wishlistRes, products]);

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

  // Live catalog price/GST/MOQ resolution (never stuck with stale localStorage values; zero stock exposure)
  const liveCart = useMemo(() => {
    return (cart || []).map((item) => {
      const liveProd = productById.get(item.productId);
      return liveProd
        ? {
            ...item,
            salePrice: Number(liveProd.salePrice ?? item.salePrice ?? 0),
            gstRate: Number(liveProd.gstRate ?? item.gstRate ?? 5),
            uomName: liveProd.uomName || item.uomName || 'pcs',
            imageUrl: liveProd.imageUrl || item.imageUrl || null,
            minOrderQty: Math.max(1, Number(liveProd.minOrderQty || item.minOrderQty || 1))
          }
        : { ...item, minOrderQty: Math.max(1, Number(item.minOrderQty || 1)) };
    });
  }, [cart, productById]);

  const cartByProductId = useMemo(() => {
    const map = new Map();
    for (const item of liveCart) map.set(item.productId, item);
    return map;
  }, [liveCart]);

  const belowMoqItems = useMemo(
    () => liveCart.filter((it) => Number(it.quantity || 0) < getMinOrderQty(it)),
    [liveCart]
  );

  const handleFixAllMoq = useCallback(() => {
    belowMoqItems.forEach((it) => {
      updateCartQty(it.productId, getMinOrderQty(it));
    });
  }, [belowMoqItems, updateCartQty]);

  const filteredProducts = useMemo(() => {
    let list = [...products];
    if (searchTerm.trim()) {
      list = fuzzyFilterAndSort(list, searchTerm, (p) => [
        p.name, p.code, p.sku, p.categoryName, p.subcategoryName, p.brand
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

    if (quickFilter === 'top_selling') list = list.filter((p) => p.unitsSold > 0);
    else if (quickFilter === 'top_rated') list = list.filter((p) => p.avgRating > 0);
    else if (quickFilter === 'low_cost') list = list.filter((p) => Number(p.salePrice) > 0);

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
      count: liveCart.reduce((sum, i) => sum + Number(i.quantity || 0), 0), // e.g. 8 + 3 = 11!
      lineCount: liveCart.length
    };
  }, [liveCart]);

  // Items displayed inside the 3-second "Added to Cart" popover (newest touched first)
  const popupCartItems = useMemo(() => {
    const ordered = [];
    const seen = new Set();
    for (const id of recentAddedIds) {
      const found = cartByProductId.get(id);
      if (found && !seen.has(id)) {
        ordered.push(found);
        seen.add(id);
      }
    }
    for (const it of [...liveCart].reverse()) {
      if (ordered.length >= 3) break;
      if (!seen.has(it.productId)) {
        ordered.push(it);
        seen.add(it.productId);
      }
    }
    return ordered.slice(0, 3);
  }, [recentAddedIds, cartByProductId, liveCart]);

  // Trigger flying animation + 3-second "Added to Cart" popup
  const triggerAddFeedback = useCallback((prod, event) => {
    const prodId = prod.productId || prod.id;
    const startRect = event?.currentTarget?.getBoundingClientRect?.();
    const targetRect = headerCartRef.current?.getBoundingClientRect?.();
    if (startRect && targetRect) {
      const id = `${prodId}-${Date.now()}-${Math.random()}`;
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

    setRecentAddedIds((prev) => [prodId, ...prev.filter((x) => x !== prodId)].slice(0, 4));
    setRecentAddedFlashId(prodId);
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setRecentAddedFlashId(null), 650);

    // Only show the floating "Added to Cart" popup when the Cart panel/drawer is collapsed or closed
    if (!isCartOpenOnScreen) {
      setPopupSeq((s) => s + 1);
      setCartPopupVisible(true);
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      popupTimerRef.current = setTimeout(() => {
        setCartPopupVisible(false);
      }, 3000);
    } else {
      setCartPopupVisible(false);
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    }
  }, [isCartOpenOnScreen]);

  const handleQuickAdd = useCallback((prod, event, qtyOverride = null) => {
    const normalized = {
      ...prod,
      id: prod.id || prod.productId
    };
    const existing = cartByProductId.get(normalized.id);
    const moq = getMinOrderQty(normalized);
    const qtyToAdd = qtyOverride !== null ? qtyOverride : (existing ? 1 : moq);
    addToCart(normalized, qtyToAdd);
    triggerAddFeedback(normalized, event);
  }, [addToCart, triggerAddFeedback, cartByProductId]);

  const handleStepDecrement = useCallback((prod) => {
    const id = prod.id || prod.productId;
    const existing = cartByProductId.get(id);
    if (!existing) return;
    const moq = getMinOrderQty(prod);
    if (existing.quantity <= moq) {
      removeFromCart(id);
    } else {
      updateCartQty(id, existing.quantity - 1);
    }
  }, [cartByProductId, removeFromCart, updateCartQty]);

  // Wishlist DB Mutations (strictly isolated per portalAccountId)
  const toggleWishlistMut = useMutation({
    mutationFn: (productId) => customerApi.post(`/customer-portal/wishlist/${productId}/toggle`).then((r) => r.data),
    onMutate: async (productId) => {
      await queryClient.cancelQueries({ queryKey: ['cp-wishlist', account?.id] });
      const prev = queryClient.getQueryData(['cp-wishlist', account?.id]);
      if (prev) {
        const exists = (prev.productIds || []).includes(productId);
        const nextIds = exists
          ? prev.productIds.filter((id) => id !== productId)
          : [productId, ...(prev.productIds || [])];
        queryClient.setQueryData(['cp-wishlist', account?.id], {
          ...prev,
          count: nextIds.length,
          productIds: nextIds
        });
      }
      return { prev };
    },
    onError: (_err, _productId, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['cp-wishlist', account?.id], ctx.prev);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['cp-wishlist', account?.id] });
      queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
    }
  });

  const removeWishlistMut = useMutation({
    mutationFn: (productId) => customerApi.delete(`/customer-portal/wishlist/${productId}`).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cp-wishlist', account?.id] });
      queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
    }
  });

  const handleMoveToCart = (item, event) => {
    handleQuickAdd(item, event);
    removeWishlistMut.mutate(item.productId || item.id);
  };

  const handleMoveAllWishlistToCart = () => {
    if (wishlistItems.length === 0) return;
    wishlistItems.forEach((it) => {
      const id = it.productId || it.id;
      const moq = getMinOrderQty(it);
      addToCart({ ...it, id }, cartByProductId.has(id) ? 1 : moq);
      removeWishlistMut.mutate(id);
    });
    const first = wishlistItems[0];
    setRecentAddedIds(wishlistItems.map((it) => it.productId || it.id).slice(0, 4));
    if (!isCartOpenOnScreen) {
      setPopupSeq((s) => s + 1);
      setCartPopupVisible(true);
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      popupTimerRef.current = setTimeout(() => setCartPopupVisible(false), 3000);
    }
    if (first) setRecentAddedFlashId(first.productId || first.id);
  };

  // Order Mutations
  const submitCartMut = useMutation({
    mutationFn: (requestedType) =>
      customerApi.post('/customer-portal/orders', {
        items: liveCart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        orderType: requestedType,
        deliveryAddress,
        billToAddress: showBillTo ? (billToAddress || deliveryAddress) : deliveryAddress,
        customerNote
      }),
    onSuccess: (res, requestedType) => {
      clearCart();
      setCustomerNote('');
      setDecisionAlert(null);
      setMobileCartOpen(false);
      setCartPopupVisible(false);
      setActiveView('orders');
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders', account?.id] });
      Swal.fire({
        icon: 'success',
        title: requestedType === 'QUOTATION' ? 'Quotation Request Placed!' : 'Sales Order Placed!',
        text: `Order ${res.data.orderNumber} is now Order Placed. Our team will confirm packing, delivery charges, delivery date & mode of delivery.`,
        timer: 2800,
        showConfirmButton: false
      });
    },
    onError: (err) => {
      setDecisionAlert(null);
      if (err.response?.data?.code === 'MOQ_NOT_MET') {
        queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
      }
      Swal.fire({ icon: 'error', title: err.response?.data?.code === 'MOQ_NOT_MET' ? 'Minimum Order Quantity Not Met' : 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const respondQuotationMut = useMutation({
    mutationFn: ({ id, action, note }) =>
      customerApi.post(`/customer-portal/orders/${id}/respond-quotation`, { action, note }),
    onSuccess: (_res, vars) => {
      setDecisionAlert(null);
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders', account?.id] });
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
      if (err.response?.data?.code === 'MOQ_NOT_MET') {
        queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
      }
      Swal.fire({ icon: 'error', title: err.response?.data?.code === 'MOQ_NOT_MET' ? 'Minimum Order Quantity Not Met' : 'Error', text: err.response?.data?.error || err.message });
    }
  });

  const rateProductMut = useMutation({
    mutationFn: ({ productId, rating }) => customerApi.post(`/customer-portal/catalog/${productId}/rating`, { rating }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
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

      queryClient.invalidateQueries({ queryKey: ['cp-my-orders', account?.id] });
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
    const belowMoq = liveCart.find((it) => Number(it.quantity || 0) < getMinOrderQty(it));
    if (belowMoq) {
      const moq = getMinOrderQty(belowMoq);
      Swal.fire({
        icon: 'warning',
        title: 'Minimum Order Quantity Not Met',
        text: `${belowMoq.name} requires at least ${moq} ${belowMoq.uomName || 'pcs'}. Please increase quantity before ordering.`
      });
      return;
    }
    setDecisionAlert({
      title: requestedType === 'QUOTATION' ? 'Submit B2B Quotation Request?' : 'Place B2B Sales Order?',
      message: `Submit ${liveCart.length} product(s) (${cartTotals.count} total units, est. ${fmtINR(cartTotals.estimatedTotal)})? Packing charges, delivery charges, delivery date & mode of delivery will be confirmed by our team.`,
      confirmLabel: requestedType === 'QUOTATION' ? 'Submit Quotation Request' : 'Place Sales Order',
      tone: 'emerald',
      onConfirm: () => submitCartMut.mutate(requestedType)
    });
  };

  const handleGoToCart = () => {
    setCartPopupVisible(false);
    setActiveView('add_order');
    if (window.innerWidth < 1024) {
      setMobileCartOpen(true);
    } else {
      setCartCollapsed(false);
    }
  };

  const handleConfirmLogout = () => {
    setLogoutConfirmOpen(false);
    clearSession();
    navigate('/customer-portal/login', { replace: true });
  };

  const pendingActionCount = myOrders.filter(
    (o) => o.source !== 'ERP' && (o.status === 'QUOTATION_SENT' || (PAYMENT_UNLOCKED_STATUSES.includes(o.status) && !['PAID', 'SUCCESS'].includes(o.paymentStatus)))
  ).length;

  // Live notifications computed strictly from THIS customer's own orders
  const customerNotifications = useMemo(() => {
    const items = [];
    myOrders.forEach((o) => {
      const isPaid = ['PAID', 'SUCCESS'].includes(o.paymentStatus);
      if (o.status === 'ORDER_PLACED' || o.status === 'REQUESTED') {
        items.push({ id: `wait-${o.id}`, tone: 'blue', text: `${o.orderNumber} is waiting for seller confirmation`, order: o });
      } else if (o.status === 'QUOTATION_SENT') {
        items.push({ id: `qt-${o.id}`, tone: 'blue', text: `Price quote ready on ${o.orderNumber} (${fmtINR(o.grandTotal)})`, order: o });
      } else if (o.status === 'ON_PRODUCTION') {
        items.push({ id: `prod-${o.id}`, tone: 'rose', text: `${o.orderNumber} is on production`, order: o });
      } else if (o.status === 'OUT_FOR_DELIVERY' || o.status === 'DISPATCHED') {
        items.push({ id: `ship-${o.id}`, tone: 'emerald', text: `${o.orderNumber} is out for delivery`, order: o });
      }
      if (!isPaid && o.status !== 'CANCELLED' && o.status !== 'QUOTATION_REJECTED') {
        items.push({ id: `pay-${o.id}`, tone: 'rose', text: `Payment pending on ${o.orderNumber} (${fmtINR(o.grandTotal)})`, order: o });
      }
    });
    return items;
  }, [myOrders]);

  // Universal Search strictly scoped to THIS customer's own products, orders, invoices & wishlist
  const universalResults = useMemo(() => {
    const q = searchTerm.trim();
    if (!q) return { products: [], orders: [], wishlist: [] };
    const prodHits = fuzzyFilterAndSort(products, q, (p) => [
      p.name, p.code, p.sku, p.categoryName, p.subcategoryName, p.brand
    ]).slice(0, 6);
    const orderHits = fuzzyFilterAndSort(myOrders, q, (o) => [
      o.orderNumber, o.erpDocumentType, o.status, o.erpStatus, o.paymentStatus,
      o.deliveryMode, o.transporterName, o.vehicleNo, o.lrNo,
      ...(o.items || []).map((it) => it.productName),
      ...(o.documentHistory || []).map((d) => d.referenceNo)
    ]).slice(0, 6);
    const wishHits = fuzzyFilterAndSort(wishlistItems, q, (w) => [
      w.name, w.code, w.categoryName, w.subcategoryName
    ]).slice(0, 4);
    return { products: prodHits, orders: orderHits, wishlist: wishHits };
  }, [searchTerm, products, myOrders, wishlistItems]);

  const navigatePortalView = useCallback((viewId) => {
    setCartPopupVisible(false);
    setMobileSidebarOpen(false);
    setBellOpen(false);
    setUniversalSearchOpen(false);
    if (viewId === 'cart') {
      setActiveView('add_order');
      if (window.innerWidth < 1024) setMobileCartOpen(true);
      else setCartCollapsed(false);
      return;
    }
    if (viewId === 'add_order') {
      setViewMode('list');
      setCartCollapsed(false);
      setActiveView('add_order');
      return;
    }
    if (viewId === 'catalog') {
      setViewMode('grid');
      setActiveView('catalog');
      return;
    }
    if (viewId === 'quotations') {
      setOrderTypeFilter('QUOTATION');
      setActiveView('quotations');
      return;
    }
    if (viewId === 'invoices') {
      setOrderTypeFilter('INVOICE');
      setActiveView('invoices');
      return;
    }
    if (viewId === 'orders') {
      setOrderTypeFilter('ALL');
      setActiveView('orders');
      return;
    }
    setActiveView(viewId);
  }, []);

  const handleSelectOrderFromSearch = useCallback((order) => {
    setUniversalSearchOpen(false);
    setBellOpen(false);
    setHighlightedOrderId(order.id);
    setOrderTypeFilter('ALL');
    setActiveView('orders');
  }, []);

  const handleSelectCategoryFromDashboard = useCallback((catId) => {
    setCategoryId(catId);
    setSubcategoryId('ALL');
    setViewMode('grid');
    setActiveView('catalog');
  }, []);

  const companyInitials = useMemo(() => {
    const raw = String(company?.companyName || 'VI').trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase() || 'VI';
  }, [company?.companyName]);

  const customerInitials = useMemo(() => {
    const raw = String(customer?.name || account?.username || 'CU').trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return raw.slice(0, 2).toUpperCase() || 'CU';
  }, [customer?.name, account?.username]);

  const paymentSummary = useMemo(() => {
    let totalPaid = 0;
    let totalPending = 0;
    myOrders.forEach((o) => {
      if (o.status === 'CANCELLED' || o.status === 'QUOTATION_REJECTED') return;
      const gt = Number(o.grandTotal || 0);
      const paid = ['PAID', 'SUCCESS'].includes(o.paymentStatus) ? (Number(o.paidAmount || 0) || gt) : Number(o.paidAmount || 0);
      totalPaid += paid;
      totalPending += Math.max(0, gt - paid);
    });
    return {
      totalPaid: Number(totalPaid.toFixed(2)),
      totalPending: Number(totalPending.toFixed(2)),
      count: myOrders.filter((o) => o.status !== 'CANCELLED').length
    };
  }, [myOrders]);

  const sidebarNavItems = useMemo(() => ([
    { id: 'dashboard', label: 'Dashboard', icon: Home, badge: 0 },
    { id: 'add_order', label: 'Add Order', icon: Plus, badge: 0 },
    { id: 'catalog', label: 'Products', icon: Package, badge: 0 },
    { id: 'wishlist', label: 'Wishlist', icon: Heart, badge: wishlistIdSet.size },
    { id: 'cart', label: 'Cart', icon: ShoppingCart, badge: cartTotals.count },
    { id: 'orders', label: 'My Orders', icon: ListOrdered, badge: myOrders.length },
    { id: 'quotations', label: 'Quotations', icon: FileText, badge: 0 },
    { id: 'track', label: 'Track Delivery', icon: Truck, badge: 0 },
    { id: 'payments', label: 'Payments', icon: CreditCard, badge: 0 },
    { id: 'invoices', label: 'Invoices', icon: Receipt, badge: 0 },
    { id: 'addresses', label: 'Addresses', icon: MapPin, badge: 0 },
    { id: 'profile', label: 'Profile', icon: User, badge: 0 },
    { id: 'help', label: 'Help & Support', icon: HelpCircle, badge: 0 }
  ]), [wishlistIdSet.size, cartTotals.count, myOrders.length]);

  const isOrdersListView = activeView === 'orders' || activeView === 'quotations' || activeView === 'invoices' || activeView === 'track';

  const todayFormatted = useMemo(() => new Date().toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }), []);

  const orderFilterCounts = useMemo(() => {
    const counts = { ALL: myOrders.length, PORTAL: 0, SALES_ORDER: 0, INVOICE: 0, QUOTATION: 0 };
    myOrders.forEach((o) => {
      if (o.source !== 'ERP') counts.PORTAL += 1;
      const dt = String(o.erpDocumentType || '').toLowerCase();
      if (dt === 'sales order') counts.SALES_ORDER += 1;
      else if (dt === 'invoice') counts.INVOICE += 1;
      else if (dt === 'quotation' || (o.source !== 'ERP' && o.orderType === 'QUOTATION')) counts.QUOTATION += 1;
    });
    return counts;
  }, [myOrders]);

  const filteredMyOrders = useMemo(() => {
    if (activeView === 'track') {
      return myOrders.filter((o) =>
        ['ORDER_PLACED', 'REQUESTED', 'ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'SALES_ORDER_RAISED', 'OUT_FOR_DELIVERY', 'DISPATCHED'].includes(o.status)
      );
    }
    if (orderTypeFilter === 'ALL') return myOrders;
    if (orderTypeFilter === 'PORTAL') return myOrders.filter((o) => o.source !== 'ERP');
    if (orderTypeFilter === 'SALES_ORDER') return myOrders.filter((o) => String(o.erpDocumentType || '').toLowerCase() === 'sales order');
    if (orderTypeFilter === 'INVOICE') return myOrders.filter((o) => String(o.erpDocumentType || '').toLowerCase() === 'invoice');
    if (orderTypeFilter === 'QUOTATION') {
      return myOrders.filter((o) => String(o.erpDocumentType || '').toLowerCase() === 'quotation' || (o.source !== 'ERP' && o.orderType === 'QUOTATION'));
    }
    return myOrders;
  }, [myOrders, orderTypeFilter, activeView]);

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

  // Shared Cart Body
  const renderCartContent = (isDrawer = false) => (
    <div className={`flex flex-col bg-white dark:bg-slate-900 ${isDrawer ? 'h-full' : 'max-h-[calc(100vh-5.5rem)]'}`}>
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
        <h3 className="font-extrabold text-[14px] tracking-tight text-slate-900 dark:text-white truncate">
          Your Cart ({cartTotals.count} {cartTotals.count === 1 ? 'unit' : 'units'})
        </h3>
        <div className="flex items-center gap-2 shrink-0">
          {liveCart.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              className="text-[11.5px] font-bold text-[#DC2626] dark:text-rose-400 hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCartPopupVisible(false);
              if (isDrawer) setMobileCartOpen(false);
              else setCartCollapsed(true);
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer transition-colors"
            title={isDrawer ? 'Close cart' : 'Collapse cart'}
          >
            {isDrawer ? <X className="w-4 h-4" /> : <PanelRightClose className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-1 min-h-0">
        {liveCart.length === 0 ? (
          <div className="py-12 text-center text-slate-400">
            <div className="w-12 h-12 mx-auto mb-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-emerald-500" />
            </div>
            <p className="font-bold text-[12px] text-slate-700 dark:text-slate-300">Your cart is empty</p>
            <p className="text-[10.5px] mt-0.5">Add products from Grid, List, or Wishlist</p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {liveCart.map((item) => {
                const lineAmt = Number(item.quantity || 0) * Number(item.salePrice || 0);
                const moq = getMinOrderQty(item);
                const curQty = Number(item.quantity || 0);
                const isBelowMoq = curQty < moq;
                return (
                  <motion.div
                    key={item.productId}
                    layout
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: 18 }}
                    transition={{ duration: 0.16 }}
                    className={`py-2.5 flex items-center justify-between gap-2.5 ${
                      isBelowMoq ? 'bg-rose-50/75 dark:bg-rose-950/30 -mx-4 px-4' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-[12.5px] text-slate-900 dark:text-white truncate leading-snug">
                        {item.name}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono leading-snug mt-0.5">
                        {fmtCompactINR(item.salePrice)} × {curQty} (+{item.gstRate}% GST) • <strong className="text-slate-700 dark:text-slate-200">{fmtCompactINR(lineAmt)}</strong>
                      </div>
                      {isBelowMoq ? (
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-rose-700 dark:text-rose-300">
                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                            Need {moq - curQty} more (Min. {moq})
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.productId, moq)}
                            className="px-1.5 py-0.2 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[8.5px] font-bold cursor-pointer"
                          >
                            Set {moq}
                          </button>
                        </div>
                      ) : moq > 1 ? (
                        <div className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                          Min. {moq} {item.uomName || 'pcs'} met
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <EmeraldPillStepper
                        size="sm"
                        value={item.quantity}
                        unit={item.uomName || 'pcs'}
                        onDecrement={() => handleStepDecrement(item)}
                        onIncrement={() => handleQuickAdd(item, null, 1)}
                        onChange={(q) => updateCartQty(item.productId, q)}
                      />
                      <button
                        type="button"
                        onClick={() => removeFromCart(item.productId)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded-md cursor-pointer transition-colors"
                        title="Remove"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </AnimatePresence>
        )}

        {liveCart.length > 0 && (
          <div className="space-y-3 pt-3.5 pb-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Delivery Address</Label>
              <Input
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Ship-to destination address"
                className="h-9 text-[11.5px] mt-1 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={() => setShowBillTo((prev) => !prev)}
                className="text-[10.5px] font-bold text-[#064635] dark:text-emerald-400 hover:underline mt-1.5 cursor-pointer"
              >
                {showBillTo ? '− Hide Bill-To address' : '+ Different Bill-To address?'}
              </button>
              {showBillTo && (
                <Input
                  value={billToAddress}
                  onChange={(e) => setBillToAddress(e.target.value)}
                  placeholder="Billing address"
                  className="h-9 text-[11.5px] mt-1.5 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              )}
            </div>

            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Order / Packing Notes</Label>
              <Input
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="Packing or unloading instructions..."
                className="h-9 text-[11.5px] mt-1 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="px-2.5 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-[10px] text-emerald-900 dark:text-emerald-200 flex items-start gap-1.5 leading-snug">
              <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>Delivery date and mode of delivery are scheduled and confirmed by our team after order review.</span>
            </div>
          </div>
        )}
      </div>

      {liveCart.length > 0 && (
        <div className="px-4 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/70 space-y-3 shrink-0">
          <div className="space-y-1 text-[11.5px]">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Items Taxable ({liveCart.length} lines • {cartTotals.count}u)</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{fmtINR(cartTotals.subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Estimated GST</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{fmtINR(cartTotals.gst)}</span>
            </div>
            <div className="flex justify-between text-amber-700 dark:text-amber-400">
              <span>Packing &amp; Delivery</span>
              <span className="font-semibold">Quoted by Seller</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Round Off</span>
              <span className="font-mono">{fmtRoundOff(cartTotals.roundOff)}</span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200/90 dark:border-slate-800">
              <span className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">Est. Total</span>
              <motion.span
                key={cartTotals.estimatedTotal}
                initial={{ scale: 1.06 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.18 }}
                className="text-[20px] font-black font-mono text-[#064635] dark:text-emerald-400 tracking-tight"
              >
                {fmtINR(cartTotals.estimatedTotal)}
              </motion.span>
            </div>
          </div>

          {belowMoqItems.length > 0 && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex items-start justify-between gap-2 text-[10px] text-rose-800 dark:text-rose-200">
              <div className="flex items-start gap-1.5 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <span>
                  <strong>{belowMoqItems.length}</strong> {belowMoqItems.length === 1 ? 'item is' : 'items are'} below minimum order quantity. Reach MOQ to proceed.
                </span>
              </div>
              <button
                type="button"
                onClick={handleFixAllMoq}
                className="shrink-0 px-2 py-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[9.5px] font-bold cursor-pointer"
              >
                Fix All
              </button>
            </div>
          )}

          <div className="space-y-2">
            <Button
              disabled={submitCartMut.isPending || belowMoqItems.length > 0}
              onClick={() => openOrderConfirm('ORDER')}
              className="w-full h-10 rounded-full bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-bold text-[12.5px] shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {belowMoqItems.length > 0 ? 'Reach Minimum Qty to Order' : 'Place Sales Order'}
            </Button>
            <Button
              variant="outline"
              disabled={submitCartMut.isPending || belowMoqItems.length > 0}
              onClick={() => openOrderConfirm('QUOTATION')}
              className="w-full h-9.5 rounded-full border-[#064635]/50 dark:border-emerald-700 bg-white dark:bg-transparent text-[#064635] dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-bold text-[12px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Request Quotation
            </Button>
          </div>
          <p className="text-[9.5px] text-slate-500 leading-snug text-center">
            Online payment (QR, UPI, Card) unlocks once your Sales Order is raised.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-[#EEF2F7] dark:bg-[#07111F] text-slate-900 dark:text-slate-100 flex transition-colors">
      {/* DESKTOP FIXED BLUE ICON SIDEBAR RAIL */}
      <aside className="hidden lg:flex flex-col items-center w-[62px] shrink-0 bg-[#2F588C] dark:bg-[#0D1E38] text-white sticky top-0 h-screen py-3 gap-1.5 z-40 shadow-md overflow-y-auto overflow-x-hidden">
        <button
          type="button"
          onClick={() => navigatePortalView('dashboard')}
          className="w-10 h-10 rounded-xl bg-white text-[#2F588C] font-black text-[13px] tracking-tight flex items-center justify-center shrink-0 mb-2 shadow-sm cursor-pointer hover:scale-105 transition-transform"
          title={company?.companyName || 'Customer Portal'}
        >
          {companyInitials}
        </button>

        {sidebarNavItems.map((nav) => {
          const Icon = nav.icon;
          const active =
            activeView === nav.id ||
            (nav.id === 'orders' && activeView === 'orders' && orderTypeFilter === 'ALL');
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => navigatePortalView(nav.id)}
              title={nav.label}
              aria-label={nav.label}
              className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                active
                  ? 'bg-white text-[#2F588C] shadow-sm'
                  : 'text-white/80 hover:text-white hover:bg-white/15'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              {nav.badge > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[8.5px] inline-flex items-center justify-center border border-[#2F588C]">
                  {nav.badge > 99 ? '99+' : nav.badge}
                </span>
              )}
            </button>
          );
        })}
      </aside>

      {/* MOBILE / TABLET SLIDE-OUT SIDEBAR DRAWER */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10 w-[250px] h-full bg-[#2F588C] dark:bg-[#0D1E38] text-white flex flex-col p-3.5 gap-1 overflow-y-auto shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 pb-3 mb-2 border-b border-white/15">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white text-[#2F588C] font-black text-xs flex items-center justify-center shrink-0">
                    {companyInitials}
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="font-extrabold text-xs uppercase truncate">{company?.companyName || 'Storefront'}</div>
                    <div className="text-[10px] text-white/75 truncate">{customer?.name}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {sidebarNavItems.map((nav) => {
                const Icon = nav.icon;
                const active = activeView === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => navigatePortalView(nav.id)}
                    className={`w-full px-3 py-2 rounded-xl flex items-center gap-3 text-[12.5px] font-semibold transition-all cursor-pointer ${
                      active ? 'bg-white text-[#2F588C] font-bold shadow-xs' : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{nav.label}</span>
                    {nav.badge > 0 && (
                      <span className={`ml-auto px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-black ${active ? 'bg-[#2F588C] text-white' : 'bg-amber-400 text-slate-900'}`}>
                        {nav.badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <div className="mt-auto pt-3 border-t border-white/15 space-y-1">
                <button
                  type="button"
                  onClick={() => setLogoutConfirmOpen(true)}
                  className="w-full px-3 py-2 rounded-xl flex items-center gap-3 text-[12.5px] font-bold text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Logout</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* MAIN CONTENT COLUMN */}
      <div className="flex-1 min-w-0 flex flex-col p-2.5 sm:p-3.5 lg:p-4 gap-3.5 pb-20 lg:pb-6">
        {/* ROUNDED GRADIENT HERO HEADER WITH UNIVERSAL SEARCH ONLY */}
        <header className="relative z-30 rounded-2xl bg-gradient-to-r from-[#3863A0] via-[#6779A5] to-[#C87A8F] dark:from-[#1A355B] dark:via-[#2F335D] dark:to-[#5C2D49] text-white px-3.5 sm:px-5 py-3.5 shadow-sm space-y-3">
          {/* Top Bar: Mobile Menu + Universal Search + Bell + Light/Dark Segmented + Customer Pill + Logout */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* UNIVERSAL SEARCH BAR (strictly scoped to THIS logged-in customer's own data) */}
            <div ref={universalSearchRef} className="relative flex-1 min-w-[180px] max-w-[640px]">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onFocus={() => setUniversalSearchOpen(true)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setUniversalSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setUniversalSearchOpen(false);
                }}
                placeholder="Search products, orders, invoices..."
                aria-label="Universal search across your products, orders, and invoices"
                className="w-full h-9.5 pl-10 pr-8 rounded-full bg-white text-slate-800 placeholder:text-slate-400 text-[12.5px] font-medium shadow-xs outline-none focus:ring-2 focus:ring-white/60"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setUniversalSearchOpen(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Grouped Live Universal Search Dropdown (own customer data ONLY) */}
              <AnimatePresence>
                {universalSearchOpen && searchTerm.trim().length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 right-0 mt-2 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-[90] max-h-[380px] overflow-y-auto"
                  >
                    {universalResults.orders.length === 0 && universalResults.products.length === 0 && universalResults.wishlist.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No matching orders, invoices, or products found for &ldquo;{searchTerm}&rdquo;.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {universalResults.orders.length > 0 && (
                          <div className="p-2">
                            <div className="px-2 py-1 text-[9.5px] font-black uppercase tracking-wider text-slate-400">
                              Your Orders &amp; Invoices ({universalResults.orders.length})
                            </div>
                            {universalResults.orders.map((ord) => (
                              <button
                                key={ord.id}
                                type="button"
                                onClick={() => handleSelectOrderFromSearch(ord)}
                                className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="font-mono font-bold text-xs text-[#2F588C] dark:text-sky-400 truncate">
                                    {ord.orderNumber}
                                    <span className="ml-1.5 font-sans text-[10px] font-semibold text-slate-500">
                                      {ord.source === 'ERP' ? `ERP ${ord.erpDocumentType}` : 'Store Order'}
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate">
                                    {(ORDER_STATUS_META[ord.status]?.label) || ord.status} • {ord.paymentStatus}
                                  </div>
                                </div>
                                <span className="font-mono font-bold text-xs shrink-0">{fmtINR(ord.grandTotal)}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {universalResults.products.length > 0 && (
                          <div className="p-2">
                            <div className="px-2 py-1 text-[9.5px] font-black uppercase tracking-wider text-slate-400">
                              Products ({universalResults.products.length})
                            </div>
                            {universalResults.products.map((prod) => (
                              <button
                                key={prod.id}
                                type="button"
                                onClick={() => {
                                  setUniversalSearchOpen(false);
                                  setCategoryId('ALL');
                                  setSubcategoryId('ALL');
                                  setActiveView('catalog');
                                }}
                                className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-xs truncate">{prod.name}</div>
                                  <div className="text-[10px] text-slate-500 font-mono truncate">
                                    {prod.code} • {prod.categoryName} • Min. {getMinOrderQty(prod)} {prod.uomName}
                                  </div>
                                </div>
                                <span className="font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400 shrink-0">
                                  {fmtCompactINR(prod.salePrice)}/{prod.uomName}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
              {/* Notification Bell */}
              <div ref={bellRef} className="relative">
                <button
                  type="button"
                  onClick={() => setBellOpen((v) => !v)}
                  className="h-9 px-2.5 rounded-full bg-white/20 hover:bg-white/30 text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="Notifications"
                  aria-label="Order notifications"
                >
                  <Bell className="w-4 h-4" />
                  <span className="min-w-[19px] h-[19px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[10px] inline-flex items-center justify-center">
                    {customerNotifications.length || pendingActionCount}
                  </span>
                </button>
                <AnimatePresence>
                  {bellOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      className="absolute right-0 mt-2 w-[290px] sm:w-[320px] rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-[90]"
                    >
                      <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                        <span className="text-xs font-extrabold">Your Notifications</span>
                        <button type="button" onClick={() => setBellOpen(false)} className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="max-h-[260px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {customerNotifications.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-400">No pending alerts</div>
                        ) : (
                          customerNotifications.slice(0, 8).map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              onClick={() => handleSelectOrderFromSearch(n.order)}
                              className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-start gap-2.5 text-[11px] cursor-pointer"
                            >
                              <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${n.tone === 'rose' ? 'bg-rose-500' : n.tone === 'emerald' ? 'bg-emerald-500' : 'bg-[#35639B]'}`} />
                              <span>{n.text}</span>
                            </button>
                          ))
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Segmented Light / Dark Theme Pill */}
              <div className="hidden sm:inline-flex items-center p-0.5 rounded-full bg-white/20 backdrop-blur-xs">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`h-7.5 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    theme === 'light' ? 'bg-white text-[#2F588C] shadow-xs' : 'text-white/85 hover:text-white'
                  }`}
                >
                  <Sun className="w-3 h-3" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`h-7.5 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                    theme === 'dark' ? 'bg-white text-[#1E3A5F] shadow-xs' : 'text-white/85 hover:text-white'
                  }`}
                >
                  <Moon className="w-3 h-3" />
                  <span>Dark</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                className="sm:hidden w-9 h-9 rounded-full bg-white/20 text-white flex items-center justify-center cursor-pointer"
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
              </button>

              {/* Customer Avatar Pill */}
              <button
                type="button"
                onClick={() => navigatePortalView('profile')}
                className="hidden md:inline-flex h-9 pl-1 pr-3 rounded-full bg-white/20 hover:bg-white/30 text-white items-center gap-2 text-[11.5px] font-bold cursor-pointer transition-colors max-w-[175px]"
                title="My Profile"
              >
                <span className="w-7 h-7 rounded-full bg-amber-400 text-slate-900 font-black text-[10.5px] flex items-center justify-center shrink-0">
                  {customerInitials}
                </span>
                <span className="truncate">{customer?.name || account?.username}</span>
              </button>

              {/* Logout Pill */}
              <motion.button
                whileTap={{ scale: 0.94 }}
                type="button"
                onClick={() => setLogoutConfirmOpen(true)}
                className="h-9 px-3.5 rounded-full bg-[#D9536F] hover:bg-[#BE3E59] text-white inline-flex items-center gap-1.5 text-[11.5px] font-bold cursor-pointer shadow-xs transition-colors"
                title="Sign Out"
              >
                <span className="hidden sm:inline">Logout</span>
                <LogOut className="w-3.5 h-3.5 sm:hidden" />
              </motion.button>
            </div>
          </div>

          {/* Sub-Hero Greeting & Quick Action Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
            <div className="min-w-0 leading-tight">
              <h1 className="text-[17px] sm:text-[21px] font-extrabold tracking-tight truncate">
                {activeView === 'dashboard' && `Welcome back, ${customer?.name || 'Customer'}`}
                {activeView === 'add_order' && 'Add Order'}
                {activeView === 'catalog' && 'Products Catalog'}
                {activeView === 'wishlist' && 'My Wishlist'}
                {activeView === 'orders' && 'My Orders & Invoices'}
                {activeView === 'quotations' && 'Quotations'}
                {activeView === 'track' && 'Track Delivery'}
                {activeView === 'payments' && 'Payments & Balance'}
                {activeView === 'invoices' && 'Tax Invoices'}
                {activeView === 'addresses' && 'Delivery & Billing Addresses'}
                {activeView === 'profile' && 'Account Profile'}
                {activeView === 'help' && 'Help & Support'}
              </h1>
              <p className="text-[11px] sm:text-[11.5px] text-white/85 mt-0.5 truncate">
                {activeView === 'dashboard'
                  ? `${todayFormatted}. You have ${myOrders.length} orders.`
                  : `${company?.companyName || 'Storefront'} • ${customer?.name || ''}${account?.username ? ` (@${account.username})` : ''}`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeView !== 'add_order' && (
                <button
                  type="button"
                  onClick={() => navigatePortalView('add_order')}
                  className="h-9 px-3.5 rounded-full bg-white text-[#2C5282] hover:bg-slate-50 text-[11.5px] font-extrabold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Order</span>
                </button>
              )}

              {/* Cart Anchor Pill + 3-sec "Added to Cart" Popup (ONLY when cart is collapsed/closed) */}
              <div className="relative">
                <motion.button
                  ref={headerCartRef}
                  type="button"
                  onClick={() => {
                    setCartPopupVisible(false);
                    if (!isCatalogView) {
                      navigatePortalView('add_order');
                    } else if (window.innerWidth < 1024) {
                      setMobileCartOpen(true);
                    } else {
                      setCartCollapsed((prev) => !prev);
                    }
                  }}
                  key={`hdr-cart-${cartTotals.count}`}
                  animate={cartTotals.count > 0 ? { scale: [1, 1.05, 1] } : {}}
                  transition={{ duration: 0.22 }}
                  className="h-9 px-3.5 rounded-full bg-white/20 hover:bg-white/30 border border-white/30 text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="Open / Toggle Order Cart"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>Cart</span>
                  <span className="font-mono font-extrabold">{fmtCompactINR(cartTotals.estimatedTotal)}</span>
                  {cartTotals.count > 0 && (
                    <span className="min-w-[19px] h-[19px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[9.5px] inline-flex items-center justify-center">
                      {cartTotals.count}
                    </span>
                  )}
                </motion.button>

                {/* 3-SECOND "ADDED TO CART" POPUP — ONLY displayed when Cart panel/drawer is collapsed or closed */}
                <AnimatePresence>
                  {cartPopupVisible && popupCartItems.length > 0 && !isCartOpenOnScreen && (
                    <motion.div
                      key={`popup-${popupSeq}`}
                      initial={{ opacity: 0, y: -8, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.2 }}
                      className="absolute right-0 mt-2 w-[300px] sm:w-[320px] rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 shadow-2xl overflow-hidden z-[95] text-slate-900 dark:text-white"
                    >
                      <div className="px-3 py-2 bg-emerald-50/90 dark:bg-emerald-950/60 border-b border-emerald-100 dark:border-emerald-900 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          Added to Cart
                        </span>
                        <button
                          type="button"
                          onClick={() => setCartPopupVisible(false)}
                          className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-slate-500 cursor-pointer"
                          aria-label="Close popup"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[240px] overflow-y-auto">
                        {popupCartItems.map((it) => (
                          <div key={it.productId} className="px-3 py-2 flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-900 flex items-center justify-center shrink-0 overflow-hidden">
                              {it.imageUrl ? (
                                <img src={it.imageUrl} alt={it.name} className="w-full h-full object-cover" />
                              ) : (
                                <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-bold truncate leading-tight">{it.name}</div>
                              <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                                {it.uomName || 'pcs'} × <strong className="text-slate-900 dark:text-white">{it.quantity}</strong>
                              </div>
                              <div className="mt-1 inline-flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-mono font-black text-[10px]">
                                  {fmtCompactINR(it.salePrice)}
                                </span>
                                <span className="text-[9.5px] font-mono text-slate-400">
                                  = {fmtCompactINR(Number(it.salePrice) * Number(it.quantity))}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                        <button
                          type="button"
                          onClick={handleGoToCart}
                          className="w-full h-8 rounded-xl border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-extrabold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          Go to Cart ({cartTotals.count} units) <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <motion.div
                        key={`bar-${popupSeq}`}
                        initial={{ scaleX: 1 }}
                        animate={{ scaleX: 0 }}
                        transition={{ duration: 3, ease: 'linear' }}
                        style={{ transformOrigin: 'left' }}
                        className="h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-violet-500"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </header>

        {/* VIEW 0: CUSTOMER DASHBOARD (EXACT LIVE LAYOUT) */}
        {activeView === 'dashboard' && (
          <CustomerPortalDashboard
            myOrders={myOrders}
            products={products}
            categories={categories}
            cartTotals={cartTotals}
            notifications={customerNotifications}
            isDark={theme === 'dark'}
            onNavigateView={navigatePortalView}
            onSelectOrder={handleSelectOrderFromSearch}
            onSelectCategory={handleSelectCategoryFromDashboard}
          />
        )}

      {/* VIEW 1: ADD ORDER & PRODUCTS CATALOG (GRID + WHOLESALE ORDER SHEET) + FLOATING COLLAPSIBLE CART */}
      {isCatalogView && (
        <div className="flex-1 flex w-full min-h-0 relative lg:gap-4 items-start">
          <div className="flex-1 min-w-0 flex flex-col space-y-3">
            {/* Compact Filter, Wrapped Categories & View Switcher Panel (uses Universal Search in Header) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 shadow-xs space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {searchTerm.trim() ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-[11px] font-bold text-[#2F588C] dark:text-sky-300">
                    <Search className="w-3 h-3" />
                    Search: &ldquo;{searchTerm}&rdquo;
                    <button type="button" onClick={() => setSearchTerm('')} className="hover:text-rose-600 cursor-pointer" aria-label="Clear search filter">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                    {filteredProducts.length} / {products.length} products • Min. order qty applies
                  </span>
                )}

                <div className="flex items-center gap-1.5 ml-auto flex-wrap">
                <SearchableSelect
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="h-8 px-2 text-[11px] font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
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
                  className={`h-8 px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    showPriceFilter || minPrice || maxPrice
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span className="hidden sm:inline">Price</span>
                </button>

                {/* Grid / List View Switcher */}
                <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`h-7 px-2 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-[#064635] text-white shadow-2xs dark:bg-emerald-600'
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
                    className={`h-7 px-2 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                      viewMode === 'list'
                        ? 'bg-[#064635] text-white shadow-2xs dark:bg-emerald-600'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                    title="Wholesale Order Sheet (List View)"
                  >
                    <List className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">List</span>
                  </button>
                </div>

                {cartCollapsed && (
                  <button
                    type="button"
                    onClick={() => {
                      setCartPopupVisible(false);
                      setCartCollapsed(false);
                    }}
                    className="hidden lg:inline-flex h-8 px-2.5 rounded-xl bg-[#064635] hover:bg-[#0B5D47] text-white text-[11px] font-bold items-center gap-1 cursor-pointer shadow-xs"
                  >
                    <PanelRightOpen className="w-3.5 h-3.5" />
                    <span>Show Cart ({cartTotals.count})</span>
                  </button>
                )}
                </div>
              </div>

              <AnimatePresence>
                {showPriceFilter && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <span className="text-[10px] font-bold text-slate-500">Price Range:</span>
                      <Input type="number" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="Min ₹" className="w-20 h-7 text-[11px] font-mono rounded-lg" />
                      <span className="text-slate-400 text-xs">–</span>
                      <Input type="number" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} placeholder="Max ₹" className="w-20 h-7 text-[11px] font-mono rounded-lg" />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Smart Quick Filters (no confidential stock filter) */}
              <div className="flex items-center flex-wrap gap-1">
                {[
                  { id: 'all', label: 'All Products', icon: Layers },
                  { id: 'top_selling', label: 'Top Selling', icon: Flame },
                  { id: 'top_rated', label: 'Top Rated', icon: Star },
                  { id: 'low_cost', label: 'Low Cost', icon: TrendingDown }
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
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 transition-all cursor-pointer ${
                        active
                          ? 'bg-[#064635] text-white border-[#064635] dark:bg-emerald-600 dark:border-emerald-600'
                          : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{pill.label}</span>
                    </button>
                  );
                })}

                {hasFilters && (
                  <button type="button" onClick={clearAllFilters} className="px-2 py-1 text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer">
                    Clear all
                  </button>
                )}

                <span className="ml-auto text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                  Showing <strong className="text-slate-800 dark:text-white">{filteredProducts.length}</strong> / {products.length}
                </span>
              </div>

              {/* NON-OVERFLOWING WRAPPED CATEGORY GRID */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[9.5px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mr-1 inline-flex items-center gap-1">
                    <Sparkles className="w-3 h-3" /> Categories
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryId('ALL');
                      setSubcategoryId('ALL');
                    }}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                      categoryId === 'ALL'
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-emerald-600 dark:border-emerald-500 shadow-xs'
                        : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    <span>All</span>
                    <span className={`text-[9px] font-mono px-1 rounded-full ${categoryId === 'ALL' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                      {products.length}
                    </span>
                  </button>
                  {categories.map((cat) => {
                    const active = categoryId === cat.id;
                    const count = categoryCounts.get(cat.id) || 0;
                    const catTheme = getCategoryTheme(cat.name);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setCategoryId(active ? 'ALL' : cat.id);
                          setSubcategoryId('ALL');
                        }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                          active
                            ? `${catTheme.activeBg} shadow-xs`
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-white' : catTheme.dot}`} />
                        <span>{cat.name}</span>
                        <span className={`text-[9px] font-mono ${active ? 'text-white/90' : 'text-slate-400'}`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* EXPANDED SUBCATEGORIES (wrapped, zero overflow!) */}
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
                      <div className="p-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900 flex items-center flex-wrap gap-1.5">
                        <span className="text-[9.5px] font-black uppercase tracking-wide text-emerald-800 dark:text-emerald-300 mr-0.5 inline-flex items-center gap-0.5">
                          <ChevronRight className="w-3 h-3" /> {activeCategoryName} Subcategories:
                        </span>
                        <button
                          type="button"
                          onClick={() => setSubcategoryId('ALL')}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-all cursor-pointer ${
                            subcategoryId === 'ALL'
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 border-teal-200 dark:border-teal-800 hover:bg-teal-50'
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
                                  ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-emerald-200 dark:border-emerald-800 hover:border-emerald-500'
                              }`}
                            >
                              <span>{sub.name}</span>
                              <span className={`text-[9px] font-mono ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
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
            </div>

            {/* Legend Strip (MOQ + In-Cart Outline — no stock leak!) */}
            {!catalogLoading && filteredProducts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px]">
                <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span className="font-semibold">Ordering:</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold text-[9.5px]">
                    Minimum Order Qty (MOQ) applies per item
                  </span>
                </div>
                <span className="text-emerald-700 dark:text-emerald-400 font-bold text-[10px]">
                  Green outline = in cart
                </span>
              </div>
            )}

            {/* Product Results */}
            {catalogLoading ? (
              <div className="p-12 text-center text-slate-400 text-xs">Loading product catalog...</div>
            ) : filteredProducts.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
                <Package className="w-8 h-8 mx-auto text-slate-300" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No products match your selection</p>
                <Button size="sm" variant="outline" onClick={clearAllFilters} className="h-7 text-[11px]">Clear filters</Button>
              </div>
            ) : viewMode === 'grid' ? (
              /* COLOR-CODED COMPACT RESPONSIVE GRID VIEW */
              <div className={`grid gap-2.5 ${
                cartCollapsed
                  ? 'grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
                  : 'grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
              }`}>
                {filteredProducts.map((prod) => {
                  const inCart = cartByProductId.get(prod.id);
                  const isWished = wishlistIdSet.has(prod.id);
                  const moq = getMinOrderQty(prod);
                  const moqPill = getMoqPill(moq, prod.uomName || 'pcs');
                  const catTheme = getCategoryTheme(prod.categoryName || prod.code);
                  const isFlashing = recentAddedFlashId === prod.id;
                  return (
                    <motion.div
                      key={prod.id}
                      layout="position"
                      animate={isFlashing ? { scale: [1, 1.03, 1] } : {}}
                      transition={{ duration: 0.22 }}
                      className={`bg-white dark:bg-slate-900 rounded-2xl p-3 flex flex-col justify-between gap-2.5 transition-all border border-t-[3px] ${catTheme.topBorder} ${
                        inCart
                          ? 'border-[#064635] dark:border-emerald-500 ring-1 ring-[#064635]/40 dark:ring-emerald-500/40 shadow-sm'
                          : 'border-slate-200/90 dark:border-slate-800 hover:shadow-md'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-bold text-slate-400 truncate">
                            {prod.code}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${moqPill.cls}`}>
                              {moqPill.text}
                            </span>
                            <motion.button
                              whileTap={{ scale: 0.78 }}
                              type="button"
                              onClick={() => toggleWishlistMut.mutate(prod.id)}
                              className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                isWished
                                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-500'
                                  : 'text-slate-300 dark:text-slate-600 hover:text-rose-500 hover:bg-rose-50/70 dark:hover:bg-rose-950/30'
                              }`}
                              title={isWished ? 'Remove from Wishlist' : 'Save to Wishlist'}
                              aria-label="Toggle wishlist"
                            >
                              <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-500' : ''}`} />
                            </motion.button>
                          </div>
                        </div>

                        <div>
                          <h3 className="font-extrabold text-[12px] text-slate-900 dark:text-white leading-tight line-clamp-2">
                            {prod.name}
                          </h3>
                          <p className={`text-[10px] font-semibold truncate mt-0.5 ${catTheme.text}`}>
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
                                  className={`w-3 h-3 ${
                                    star <= Math.round(prod.myRating || prod.avgRating || 0)
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-slate-300 dark:text-slate-700'
                                  }`}
                                />
                              </button>
                            ))}
                            {prod.avgRating > 0 && (
                              <span className="ml-0.5 font-mono text-[9.5px] text-slate-500">{prod.avgRating}</span>
                            )}
                          </div>
                          {prod.unitsSold > 0 && (
                            <span className="text-[9.5px] font-bold text-orange-600 dark:text-orange-400 inline-flex items-center gap-0.5 shrink-0">
                              <Flame className="w-3 h-3" />{prod.unitsSold}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1.5">
                        <div className="min-w-0 leading-tight">
                          <div className="text-[13px] font-black font-mono text-slate-900 dark:text-white truncate">
                            {fmtCompactINR(prod.salePrice)}
                            <span className="text-[9.5px] font-medium text-slate-400">/{prod.uomName}</span>
                          </div>
                          <div className="text-[9px] font-mono text-emerald-700 dark:text-emerald-400 font-semibold">+{prod.gstRate}% GST</div>
                        </div>

                        {inCart ? (
                          <div className="flex flex-col items-end gap-0.5 shrink-0">
                            <EmeraldPillStepper
                              size="sm"
                              value={inCart.quantity}
                              unit={prod.uomName || 'pcs'}
                              onDecrement={() => handleStepDecrement(prod)}
                              onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                              onChange={(q) => updateCartQty(prod.id, q)}
                            />
                            {Number(inCart.quantity || 0) < moq && (
                              <span className="text-[8.5px] font-bold text-rose-600 dark:text-rose-400">
                                Min. {moq} required
                              </span>
                            )}
                          </div>
                        ) : (
                          <motion.button
                            whileTap={{ scale: 0.9 }}
                            type="button"
                            onClick={(e) => handleQuickAdd(prod, e)}
                            className="h-7.5 px-3 rounded-full bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-[#DCFCE7] dark:text-white text-[10.5px] font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-xs shrink-0"
                          >
                            <Plus className="w-3 h-3 stroke-[2.5]" /> Add{moq > 1 ? ` ${moq}` : ''}
                          </motion.button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            ) : (
              /* WHOLESALE ORDER SHEET — COLOR-CODED LIST VIEW (NO CONFIDENTIAL STOCK) */
              <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-2xs overflow-hidden">
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead className="bg-emerald-50/70 dark:bg-slate-950/80 text-[10px] font-bold uppercase text-emerald-900 dark:text-emerald-300 border-b border-emerald-100 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 px-3 text-left">Product</th>
                        <th className="py-2.5 px-2 text-left">Code</th>
                        <th className="py-2.5 px-2 text-left">Category</th>
                        <th className="py-2.5 px-2 text-center">Min Order</th>
                        <th className="py-2.5 px-2 text-right">Rate</th>
                        <th className="py-2.5 px-2 text-center">GST</th>
                        <th className="py-2.5 px-2 text-center">Wishlist</th>
                        <th className="py-2.5 px-2 text-center w-32">Quantity</th>
                        <th className="py-2.5 px-3 text-right w-24">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredProducts.map((prod) => {
                        const inCart = cartByProductId.get(prod.id);
                        const isWished = wishlistIdSet.has(prod.id);
                        const qty = inCart ? Number(inCart.quantity || 0) : 0;
                        const amount = qty * Number(prod.salePrice || 0);
                        const moq = getMinOrderQty(prod);
                        const moqPill = getMoqPill(moq, prod.uomName || 'pcs');
                        const catTheme = getCategoryTheme(prod.categoryName || prod.code);

                        return (
                          <tr
                            key={prod.id}
                            className={`transition-colors ${
                              qty > 0
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/35'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                            }`}
                          >
                            <td className="py-2 px-3 min-w-[175px]">
                              <div className="flex items-center gap-2.5">
                                <span className={`w-1.5 h-7 rounded-full shrink-0 ${catTheme.bar}`} />
                                <div className="min-w-0 leading-tight">
                                  <div className="font-extrabold text-[11.5px] text-slate-900 dark:text-white truncate">{prod.name}</div>
                                  {prod.subcategoryName && (
                                    <div className={`text-[9.5px] font-semibold truncate ${catTheme.text}`}>{prod.subcategoryName}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="py-2 px-2 font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">{prod.code}</td>
                            <td className="py-2 px-2 text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap">{prod.categoryName}</td>
                            <td className="py-2 px-2 text-center whitespace-nowrap">
                              <span className={`text-[9.5px] font-bold px-2.5 py-0.5 rounded-full border ${moqPill.cls}`}>
                                {moqPill.text}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-right font-mono font-bold whitespace-nowrap">
                              {fmtINR(prod.salePrice)}
                              <span className="text-[9px] text-slate-400 font-normal">/{prod.uomName}</span>
                            </td>
                            <td className="py-2 px-2 text-center font-mono text-[10.5px] text-emerald-700 dark:text-emerald-400 font-semibold whitespace-nowrap">
                              {prod.gstRate}%
                            </td>
                            <td className="py-2 px-2 text-center">
                              <motion.button
                                whileTap={{ scale: 0.78 }}
                                type="button"
                                onClick={() => toggleWishlistMut.mutate(prod.id)}
                                className={`w-7 h-7 mx-auto rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                                  isWished ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-500' : 'text-slate-300 dark:text-slate-600 hover:text-rose-500'
                                }`}
                                title={isWished ? 'Remove from Wishlist' : 'Save to Wishlist'}
                              >
                                <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-500' : ''}`} />
                              </motion.button>
                            </td>
                            <td className="py-2 px-2 text-center whitespace-nowrap">
                              {qty > 0 ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <EmeraldPillStepper
                                    size="sm"
                                    value={qty}
                                    unit={prod.uomName || 'pcs'}
                                    onDecrement={() => handleStepDecrement(prod)}
                                    onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                                    onChange={(nextQty) => {
                                      if (nextQty <= 0) removeFromCart(prod.id);
                                      else if (inCart) updateCartQty(prod.id, nextQty);
                                      else addToCart(prod, Math.max(moq, nextQty));
                                    }}
                                  />
                                  {qty < moq && (
                                    <span className="text-[8.5px] font-bold text-rose-600 dark:text-rose-400">
                                      Need {moq - qty} more
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <motion.button
                                  whileTap={{ scale: 0.9 }}
                                  type="button"
                                  onClick={(e) => handleQuickAdd(prod, e)}
                                  className="h-7.5 px-3 rounded-full bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 text-[#DCFCE7] dark:text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" /> Add{moq > 1 ? ` ${moq}` : ''}
                                </motion.button>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-extrabold text-[11px] whitespace-nowrap">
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
                    const isWished = wishlistIdSet.has(prod.id);
                    const qty = inCart ? Number(inCart.quantity || 0) : 0;
                    const moq = getMinOrderQty(prod);
                    const moqPill = getMoqPill(moq, prod.uomName || 'pcs');
                    const catTheme = getCategoryTheme(prod.categoryName || prod.code);

                    return (
                      <div key={prod.id} className={`p-2.5 flex items-center justify-between gap-2 ${qty > 0 ? 'bg-emerald-50/70 dark:bg-emerald-950/35' : ''}`}>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className={`w-1 h-8 rounded-full shrink-0 ${catTheme.bar}`} />
                          <div className="min-w-0 leading-tight">
                            <div className="font-bold text-[11px] truncate">{prod.name}</div>
                            <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                              <span>{prod.code}</span>
                              <span>{fmtCompactINR(prod.salePrice)}/{prod.uomName}</span>
                              <span>+{prod.gstRate}%</span>
                              <span className={`px-1 rounded border text-[8.5px] font-bold ${moqPill.cls}`}>{moqPill.text}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleWishlistMut.mutate(prod.id)}
                            className={`p-1 rounded-full cursor-pointer ${isWished ? 'text-rose-500' : 'text-slate-300 dark:text-slate-600'}`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${isWished ? 'fill-rose-500' : ''}`} />
                          </button>
                          {qty > 0 ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <EmeraldPillStepper
                                size="sm"
                                value={qty}
                                unit={prod.uomName || 'pcs'}
                                onDecrement={() => handleStepDecrement(prod)}
                                onIncrement={(e) => handleQuickAdd(prod, e, 1)}
                                onChange={(nextQty) => {
                                  if (nextQty <= 0) removeFromCart(prod.id);
                                  else if (inCart) updateCartQty(prod.id, nextQty);
                                  else addToCart(prod, Math.max(moq, nextQty));
                                }}
                              />
                              {qty < moq && (
                                <span className="text-[8.5px] font-bold text-rose-600 dark:text-rose-400">
                                  Min. {moq}
                                </span>
                              )}
                            </div>
                          ) : (
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              type="button"
                              onClick={(e) => handleQuickAdd(prod, e)}
                              className="h-7 px-2.5 rounded-full bg-[#064635] text-[#DCFCE7] text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Add{moq > 1 ? ` ${moq}` : ''}
                            </motion.button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Wholesale Sticky Summary Bar (List View + Collapsed Desktop Cart) */}
            {viewMode === 'list' && cartCollapsed && liveCart.length > 0 && (
              <div className="hidden lg:flex sticky bottom-2 z-20 items-center justify-between gap-4 px-4 py-2.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-emerald-200 dark:border-emerald-800 shadow-lg text-[11px]">
                <div className="flex items-center gap-5 font-mono">
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">Items</span><strong>{liveCart.length} ({cartTotals.count}u)</strong></div>
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">Taxable</span><strong>{fmtINR(cartTotals.subtotal)}</strong></div>
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">GST</span><strong>{fmtINR(cartTotals.gst)}</strong></div>
                  <div><span className="text-[9.5px] font-sans text-slate-400 block">Packing &amp; Delivery</span><strong className="font-sans text-amber-700 dark:text-amber-400">Quoted by Seller</strong></div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="text-right font-mono mr-1">
                    <span className="text-[9px] font-sans text-slate-400 block">Est. Total</span>
                    <strong className="text-base font-black text-[#064635] dark:text-emerald-400">{fmtINR(cartTotals.estimatedTotal)}</strong>
                  </div>
                  <Button size="sm" variant="outline" disabled={submitCartMut.isPending || belowMoqItems.length > 0} onClick={() => openOrderConfirm('QUOTATION')} className="h-8 text-[11px] font-bold border-emerald-400 text-[#064635] dark:text-emerald-300 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    Request Quotation
                  </Button>
                  <Button size="sm" disabled={submitCartMut.isPending || belowMoqItems.length > 0} onClick={() => openOrderConfirm('ORDER')} className="h-8 text-[11px] font-bold bg-[#064635] hover:bg-[#0B5D47] text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                    {belowMoqItems.length > 0 ? `Reach MOQ (${belowMoqItems.length})` : 'Place Sales Order'}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: FLOATING COLLAPSIBLE DESKTOP CART CARD */}
          <AnimatePresence initial={false}>
            {!cartCollapsed && (
              <motion.aside
                key="desktop-cart"
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 344, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: 'easeInOut' }}
                className="hidden lg:flex flex-col shrink-0 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm sticky top-[4.5rem] max-h-[calc(100vh-5.5rem)] overflow-hidden"
              >
                <div className="w-[344px] flex flex-col min-h-0 max-h-[calc(100vh-5.5rem)]">
                  {renderCartContent(false)}
                </div>
              </motion.aside>
            )}
          </AnimatePresence>

          {/* MOBILE / TABLET STICKY BOTTOM BAR */}
          <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#064635] dark:bg-[#04241C] text-white px-3.5 py-2.5 border-t border-emerald-400/20 shadow-xl flex items-center justify-between gap-3">
            <div className="leading-tight min-w-0">
              <div className="text-[10px] text-emerald-200">
                {cartTotals.count} {cartTotals.count === 1 ? 'unit' : 'units'} ({liveCart.length} lines)
              </div>
              <div className="font-mono font-black text-sm truncate">{fmtINR(cartTotals.estimatedTotal)}</div>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setCartPopupVisible(false);
                setMobileCartOpen(true);
              }}
              className="h-8.5 px-3.5 rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] font-black text-[11px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              View Cart ({cartTotals.count})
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
                  className="relative z-10 w-full max-w-[345px] h-full shadow-2xl overflow-hidden"
                >
                  {renderCartContent(true)}
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* VIEW 2: PER-USER WISHLIST (STORED IN POSTGRESQL, ISOLATED PER USER) */}
      {activeView === 'wishlist' && (
        <main className="flex-1 w-full px-2.5 sm:px-4 py-3 space-y-3">
          <div className="p-3 rounded-2xl bg-gradient-to-r from-rose-50 via-pink-50 to-emerald-50 dark:from-rose-950/35 dark:via-slate-900 dark:to-emerald-950/30 border border-rose-200/80 dark:border-rose-900/60 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0">
                <Heart className="w-4 h-4 fill-white" />
              </div>
              <div>
                <h2 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                  My Saved Wishlist ({wishlistItems.length})
                </h2>
                <p className="text-[10px] text-slate-600 dark:text-slate-400">
                  Private to your account (@{account?.username}) — saved securely in the database
                </p>
              </div>
            </div>
            {wishlistItems.length > 0 && (
              <Button
                size="sm"
                onClick={handleMoveAllWishlistToCart}
                className="h-8 px-3 rounded-xl bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
              >
                <ShoppingCart className="w-3.5 h-3.5 mr-1" /> Move All to Cart
              </Button>
            )}
          </div>

          {wishlistLoading ? (
            <div className="p-10 text-center text-slate-400 text-xs">Loading your wishlist...</div>
          ) : wishlistItems.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-400 flex items-center justify-center mx-auto">
                <Heart className="w-6 h-6" />
              </div>
              <p className="font-bold text-xs text-slate-700 dark:text-slate-200">No favorite items saved yet</p>
              <p className="text-[10.5px] text-slate-500">Tap the heart icon on any product to save it for quick re-ordering.</p>
              <Button size="sm" onClick={() => setActiveView('catalog')} className="h-8 text-[11px] rounded-xl bg-[#064635] hover:bg-[#0B5D47] text-white cursor-pointer">
                Browse Products
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5">
              {wishlistItems.map((item) => {
                const moq = getMinOrderQty(item);
                const moqPill = getMoqPill(moq, item.uomName || 'pcs');
                const catTheme = getCategoryTheme(item.categoryName || item.code);
                return (
                  <motion.div
                    key={item.productId}
                    layout
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className={`bg-white dark:bg-slate-900 border border-t-[3px] ${catTheme.topBorder} border-rose-200/70 dark:border-rose-900/50 rounded-2xl p-3 flex flex-col justify-between gap-2.5 shadow-2xs`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[9.5px] font-bold text-slate-400">{item.code}</span>
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${moqPill.cls}`}>{moqPill.text}</span>
                      </div>
                      <h3 className="font-extrabold text-xs text-slate-900 dark:text-white leading-snug line-clamp-2">{item.name}</h3>
                      <p className={`text-[9.5px] font-semibold truncate ${catTheme.text}`}>
                        {item.subcategoryName || item.categoryName}
                      </p>
                      <div className="pt-1 flex items-baseline gap-1">
                        <span className="text-sm font-black font-mono text-slate-900 dark:text-white">{fmtCompactINR(item.salePrice)}</span>
                        <span className="text-[9.5px] text-slate-400">/{item.uomName}</span>
                        <span className="text-[9px] font-mono text-emerald-700 dark:text-emerald-400 ml-1">+{item.gstRate}% GST</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <motion.button
                        whileTap={{ scale: 0.93 }}
                        type="button"
                        onClick={(e) => handleMoveToCart(item, e)}
                        className="flex-1 h-8 rounded-xl bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[10.5px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <ShoppingCart className="w-3.5 h-3.5" /> Move to Cart
                      </motion.button>
                      <button
                        type="button"
                        onClick={() => removeWishlistMut.mutate(item.productId)}
                        className="w-8 h-8 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer"
                        title="Remove from Wishlist"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </main>
      )}

      {/* VIEW 3: MY ORDERS / QUOTATIONS / INVOICES / TRACK DELIVERY */}
      {isOrdersListView && (
        <main className="flex-1 w-full space-y-2.5">
          {highlightedOrderId && (
            <div className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between text-[11px] text-[#2F588C] dark:text-sky-300">
              <span>Showing selected order from search</span>
              <button type="button" onClick={() => setHighlightedOrderId(null)} className="font-bold hover:underline cursor-pointer">
                Clear highlight
              </button>
            </div>
          )}
          <div className="px-3 py-2 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-emerald-900 dark:text-emerald-200">
            <div className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
              <span>Track live updates from <strong>Order Placed</strong> → <strong>Order Received</strong> → <strong>Waiting Dispatch / On Production</strong> → <strong>Out for Delivery</strong> → <strong>Delivered</strong>.</span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
              Auto-refreshes every 30s
            </span>
          </div>

          {/* Order Filter Pills with Live Counts */}
          {!ordersLoading && myOrders.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5">
              {[
                { id: 'ALL', label: 'All Orders', count: orderFilterCounts.ALL },
                { id: 'PORTAL', label: 'Store Orders', count: orderFilterCounts.PORTAL },
                { id: 'SALES_ORDER', label: 'Sales Orders', count: orderFilterCounts.SALES_ORDER },
                { id: 'INVOICE', label: 'Tax Invoices', count: orderFilterCounts.INVOICE },
                { id: 'QUOTATION', label: 'Quotations', count: orderFilterCounts.QUOTATION }
              ].map((tab) => {
                const active = orderTypeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setOrderTypeFilter(tab.id)}
                    className={`px-3 py-1 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? 'bg-[#064635] text-white border-[#064635] dark:bg-emerald-600 dark:border-emerald-500 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {ordersLoading ? (
            <div className="p-10 text-center text-slate-400 text-xs">Loading your orders...</div>
          ) : filteredMyOrders.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <ShoppingBag className="w-8 h-8 mx-auto text-slate-300" />
              <p className="font-bold text-xs text-slate-600 dark:text-slate-300">
                {myOrders.length === 0 ? 'No orders placed yet' : 'No orders match this filter'}
              </p>
              {myOrders.length === 0 ? (
                <Button size="sm" onClick={() => setActiveView('catalog')} className="h-7.5 text-[11px] bg-[#064635] text-white">Order Products</Button>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setOrderTypeFilter('ALL')} className="h-7.5 text-[11px]">Show All Orders</Button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredMyOrders.map((order) => {
                const st = ORDER_STATUS_META[order.status] || { label: order.status, cls: 'bg-slate-100 text-slate-600' };
                const isPaid = ['PAID', 'SUCCESS'].includes(order.paymentStatus);
                const statusLabel = (order.status === 'SALES_ORDER_RAISED' && isPaid) ? 'Order Received' : st.label;
                const isErp = order.source === 'ERP';
                const canPay = !isErp && PAYMENT_UNLOCKED_STATUSES.includes(order.status) && Boolean(order.erpSalesOrderId) && !isPaid;
                const stockByProd = new Map(((order.stockCheckMeta && order.stockCheckMeta.items) || []).map((s) => [s.productId, s]));
                const displayDeliveryDate = order.expectedDeliveryDate || order.requestedDeliveryDate;
                const docTrail = Array.isArray(order.documentHistory) ? order.documentHistory : [];
                const statusEvents = Array.isArray(order.statusHistory) ? order.statusHistory : [];

                return (
                  <div key={order.id} className={`bg-white dark:bg-slate-900 rounded-2xl p-3 shadow-2xs space-y-2.5 border ${highlightedOrderId === order.id ? 'border-[#35639B] ring-2 ring-[#35639B]/25' : 'border-slate-200/90 dark:border-slate-800'}`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-black text-xs text-emerald-700 dark:text-emerald-400">{order.orderNumber}</span>
                          <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                            isErp && String(order.erpDocumentType || '').toLowerCase() === 'invoice'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                              : isErp
                              ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}>
                            {isErp ? `ERP ${order.erpDocumentType}` : (order.orderType === 'QUOTATION' ? 'Quotation Request' : 'Store Order')}
                          </span>
                          <span className={`px-2 py-0.2 rounded-full text-[9.5px] font-bold border ${st.cls}`}>{statusLabel}</span>
                          {order.erpInvoiceId && order.status !== 'INVOICED' && (
                            <span className="px-2 py-0.2 rounded-full text-[9.5px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                              Invoiced
                            </span>
                          )}
                          <span className={`px-2 py-0.2 rounded-full text-[9.5px] font-extrabold border ${
                            isPaid ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                          }`}>
                            {isPaid ? 'PAID' : `PAYMENT: ${order.paymentStatus}`}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {isErp ? 'Recorded ' : 'Placed '}{new Date(order.createdAt).toLocaleString('en-IN')}
                          {order.erpStatus ? ` • ERP: ${order.erpStatus}` : ''}
                          {order.paymentChannel ? ` • Paid via ${order.paymentChannel}` : ''}
                          {order.paymentReference ? ` (Ref: ${order.paymentReference})` : ''}
                        </p>
                      </div>

                      <div className="text-left sm:text-right font-mono">
                        <div className="text-[9px] uppercase text-slate-400 font-sans font-bold">Total Payable</div>
                        <div className="text-base font-black text-slate-900 dark:text-white">{fmtINR(order.grandTotal)}</div>
                      </div>
                    </div>

                    {/* Linked Document History Trail (e.g. QT -> SO -> INV) */}
                    {docTrail.length > 1 && (
                      <div className="flex items-center flex-wrap gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-[10px]">
                        <span className="font-bold text-slate-500 dark:text-slate-400 mr-1 uppercase text-[9px] tracking-wider">History:</span>
                        {docTrail.map((doc, dIdx) => (
                          <span key={doc.id || doc.referenceNo} className="inline-flex items-center gap-1">
                            {dIdx > 0 && <ChevronRight className="w-3 h-3 text-slate-400" />}
                            <span className={`px-2 py-0.5 rounded-md font-mono font-bold border ${
                              doc.referenceNo === order.orderNumber
                                ? 'bg-[#064635] text-white border-[#064635] dark:bg-emerald-700'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}>
                              {doc.type}: {doc.referenceNo}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    <OrderLifecycleTimeline order={order} />

                    {/* Delivery Date & Dispatch Details (always visible on every order) */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 rounded-lg bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-900 text-[10.5px]">
                      <div>
                        <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 flex items-center gap-1"><Calendar className="w-2.5 h-2.5" /> Delivery Date</span>
                        <strong className="font-mono">
                          {displayDeliveryDate
                            ? new Date(displayDeliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                            : 'Scheduled by ERP'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 flex items-center gap-1"><Truck className="w-2.5 h-2.5" /> Mode of Delivery</span>
                        <strong>{order.deliveryMode || 'Assigned by ERP'}</strong>
                      </div>
                      {(order.transporterName || order.vehicleNo) && (
                        <div>
                          <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 block">Transporter / Vehicle</span>
                          <strong className="font-mono">{[order.transporterName, order.vehicleNo].filter(Boolean).join(' • ')}</strong>
                        </div>
                      )}
                      {(order.lrNo || order.allocatedLotNo || order.ewayBillNo) && (
                        <div>
                          <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 block">LR / Lot / e-Way</span>
                          <strong className="font-mono">
                            {[order.lrNo ? `LR:${order.lrNo}` : '', order.allocatedLotNo ? `Lot:${order.allocatedLotNo}` : '', order.ewayBillNo ? `EWB:${order.ewayBillNo}` : ''].filter(Boolean).join(' • ')}
                          </strong>
                        </div>
                      )}
                    </div>

                    {/* Expandable Status & Activity History */}
                    {statusEvents.length > 0 && (
                      <details className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-2.5 py-1.5 text-[10px]">
                        <summary className="font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                          Order History ({statusEvents.length} events)
                        </summary>
                        <div className="mt-1.5 space-y-1 pl-2 border-l-2 border-emerald-300 dark:border-emerald-800">
                          {statusEvents.map((ev, evIdx) => (
                            <div key={`${ev.label}-${evIdx}`} className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="text-slate-800 dark:text-slate-200 font-semibold">
                                {ev.label}
                                {ev.detail ? <span className="font-normal text-slate-500 dark:text-slate-400"> — {ev.detail}</span> : null}
                              </span>
                              <span className="font-mono text-[9.5px] text-slate-400">
                                {ev.at ? new Date(ev.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      </details>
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
                                    stk.inStock ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300'
                                  }`}>
                                    {stk.inStock ? 'Ready to Dispatch' : 'On Production'}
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
                      <div><span className="text-slate-400 block text-[9px] font-sans">Round Off</span><strong>{fmtRoundOff(order.roundOff)}</strong></div>
                      <div><span className="text-emerald-700 dark:text-emerald-400 block text-[9px] font-sans font-bold">Grand Total</span><strong className="text-emerald-700 dark:text-emerald-400">{fmtINR(order.grandTotal)}</strong></div>
                    </div>

                    {order.adminQuotationNote && (
                      <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-[10.5px]">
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
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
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
                            <CreditCard className="w-3.5 h-3.5 mr-1" /> Pay {fmtINR(order.grandTotal)}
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

      {/* VIEW 4: PAYMENTS & BALANCE */}
      {activeView === 'payments' && (
        <main className="flex-1 w-full space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl bg-emerald-600 dark:bg-emerald-800 text-white p-4 shadow-sm">
              <div className="text-[11px] text-white/85">Total Paid</div>
              <div className="text-2xl font-black font-mono mt-1">{fmtINR(paymentSummary.totalPaid)}</div>
            </div>
            <div className="rounded-2xl bg-[#C95C6E] dark:bg-[#8E3A49] text-white p-4 shadow-sm">
              <div className="text-[11px] text-white/85">Pending Balance</div>
              <div className="text-2xl font-black font-mono mt-1">{fmtINR(paymentSummary.totalPending)}</div>
            </div>
            <div className="rounded-2xl bg-[#466EA5] dark:bg-[#2F4E7C] text-white p-4 shadow-sm">
              <div className="text-[11px] text-white/85">Active Orders / Invoices</div>
              <div className="text-2xl font-black font-mono mt-1">{paymentSummary.count}</div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 text-[10.5px] text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-bold">Order / Invoice</th>
                    <th className="py-2.5 px-3 text-left font-bold">Date</th>
                    <th className="py-2.5 px-3 text-left font-bold">Type</th>
                    <th className="py-2.5 px-3 text-center font-bold">Payment Status</th>
                    <th className="py-2.5 px-3 text-right font-bold">Amount</th>
                    <th className="py-2.5 px-3 text-right font-bold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {myOrders.map((ord) => {
                    const isPaid = ['PAID', 'SUCCESS'].includes(ord.paymentStatus);
                    const canPay = ord.source !== 'ERP' && PAYMENT_UNLOCKED_STATUSES.includes(ord.status) && Boolean(ord.erpSalesOrderId) && !isPaid;
                    return (
                      <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-mono font-bold text-[#2F588C] dark:text-sky-400 whitespace-nowrap">{ord.orderNumber}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">{new Date(ord.createdAt).toLocaleDateString('en-IN')}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{ord.source === 'ERP' ? `ERP ${ord.erpDocumentType}` : 'Store Order'}</td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isPaid ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'}`}>
                            {isPaid ? 'PAID' : ord.paymentStatus}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">{fmtINR(ord.grandTotal)}</td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {canPay ? (
                            <Button size="sm" onClick={() => openCashfreeCheckout(ord)} className="h-7 px-2.5 text-[10px] bg-emerald-600 text-white font-bold">
                              Pay Now
                            </Button>
                          ) : (
                            <button type="button" onClick={() => handleSelectOrderFromSearch(ord)} className="text-[11px] font-bold text-[#2F588C] dark:text-sky-400 hover:underline cursor-pointer">
                              View
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      )}

      {/* VIEW 5: ADDRESSES */}
      {activeView === 'addresses' && (
        <main className="flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-2.5">
            <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-sm">
              <MapPin className="w-4 h-4" /> Default Ship-To Address
            </div>
            <textarea
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              rows={3}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs outline-none focus:ring-2 focus:ring-[#35639B]/30"
              placeholder="Enter shipping address for new orders"
            />
            <p className="text-[10.5px] text-slate-500">Used automatically in your Cart when placing a new Sales Order or Quotation Request.</p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-2.5">
            <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-sm">
              <Building2 className="w-4 h-4" /> Registered Bill-To Address
            </div>
            <textarea
              value={billToAddress}
              onChange={(e) => setBillToAddress(e.target.value)}
              rows={3}
              className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs outline-none focus:ring-2 focus:ring-[#35639B]/30"
              placeholder="Billing address"
            />
            <p className="text-[10.5px] text-slate-500">GSTIN: <strong className="font-mono text-slate-700 dark:text-slate-200">{customer?.gstin || 'Not provided'}</strong></p>
          </div>
        </main>
      )}

      {/* VIEW 6: PROFILE */}
      {activeView === 'profile' && (
        <main className="flex-1 w-full max-w-2xl">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="w-12 h-12 rounded-2xl bg-amber-400 text-slate-900 font-black text-base flex items-center justify-center shrink-0">
                {customerInitials}
              </div>
              <div>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{customer?.name || 'Customer'}</h2>
                <p className="text-xs text-slate-500">@{account?.username || 'account'} • {company?.companyName || 'Storefront'}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950"><span className="text-[10px] text-slate-400 block uppercase font-bold">Phone</span><strong>{customer?.phone || '—'}</strong></div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950"><span className="text-[10px] text-slate-400 block uppercase font-bold">Email</span><strong>{customer?.email || '—'}</strong></div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950"><span className="text-[10px] text-slate-400 block uppercase font-bold">GSTIN</span><strong className="font-mono">{customer?.gstin || '—'}</strong></div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950"><span className="text-[10px] text-slate-400 block uppercase font-bold">Orders Placed</span><strong className="font-mono">{myOrders.length}</strong></div>
            </div>
            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={() => setLogoutConfirmOpen(true)} className="bg-[#D9536F] hover:bg-[#BE3E59] text-white font-bold">
                <LogOut className="w-3.5 h-3.5 mr-1.5" /> Logout
              </Button>
            </div>
          </div>
        </main>
      )}

      {/* VIEW 7: HELP & SUPPORT */}
      {activeView === 'help' && (
        <main className="flex-1 w-full max-w-2xl">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-sm">
              <HelpCircle className="w-5 h-5" /> Seller Contact &amp; Support
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Need help with pricing, delivery dates, dispatch lots, or invoices? Contact <strong>{company?.companyName || 'our sales team'}</strong> directly:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-[#2F588C] dark:text-sky-400 shrink-0" />
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">Phone</span>
                  <strong>{company?.phone || 'Contact your sales representative'}</strong>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-[#2F588C] dark:text-sky-400 shrink-0" />
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">Email</span>
                  <strong>{company?.email || 'Available via your ERP contact'}</strong>
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => navigatePortalView('orders')} className="bg-[#325A8B] text-white font-bold">
                View My Orders
              </Button>
              <Button size="sm" variant="outline" onClick={() => navigatePortalView('add_order')}>
                Place New Order
              </Button>
            </div>
          </div>
        </main>
      )}
      </div>

      {/* FLYING ADD-TO-CART ANIMATION LAYER */}
      <div className="pointer-events-none fixed inset-0 z-[120] overflow-hidden">
        {flyItems.map((fly) => (
          <motion.div
            key={fly.id}
            initial={{ x: fly.startX - 18, y: fly.startY - 10, scale: 1, opacity: 1 }}
            animate={{ x: fly.endX - 18, y: fly.endY - 10, scale: 0.35, opacity: 0.15 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => setFlyItems((prev) => prev.filter((item) => item.id !== fly.id))}
            className="fixed top-0 left-0 px-2 py-0.5 rounded-full bg-[#064635] text-[#DCFCE7] text-[9.5px] font-mono font-black shadow-lg"
          >
            {fly.label}
          </motion.div>
        ))}
      </div>

      {/* LOGOUT CONFIRMATION ALERT MODAL */}
      <AnimatePresence>
        {logoutConfirmOpen && (
          <div className="fixed inset-0 z-[130] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: 8 }}
              transition={{ duration: 0.16 }}
              className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden"
            >
              <div className="p-4 bg-gradient-to-r from-rose-50 to-orange-50 dark:from-rose-950/50 dark:to-slate-900 flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <LogOut className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-black text-sm text-slate-900 dark:text-white">Confirm Logout</h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Are you sure you want to sign out of <strong>{company?.companyName || 'Storefront'}</strong>?
                    {cartTotals.count > 0 && (
                      <span className="block mt-1 text-amber-700 dark:text-amber-400 font-semibold">
                        You have {cartTotals.count} unit(s) in your cart that will be cleared on logout.
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setLogoutConfirmOpen(false)} className="h-8 text-xs cursor-pointer">
                  Stay Signed In
                </Button>
                <Button
                  size="sm"
                  onClick={handleConfirmLogout}
                  className="h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 mr-1" /> Yes, Logout
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ORDER / QUOTATION CONFIRMATION ALERT MODAL */}
      {decisionAlert && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-emerald-300 dark:border-emerald-700 rounded-2xl shadow-2xl w-full max-w-md p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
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
                    : 'bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600'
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
            <div className="p-3.5 bg-gradient-to-r from-[#064E3B] to-[#0D9488] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-200" />
                <div>
                  <h3 className="font-black text-xs">Cashfree Secure Checkout</h3>
                  <p className="text-[10px] text-emerald-100">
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
                <div className="flex justify-between"><span>Round Off:</span><span>{fmtRoundOff(cashfreeModal.order.roundOff)}</span></div>
                <div className="flex justify-between text-xs font-black text-emerald-700 dark:text-emerald-400 pt-1 border-t">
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
                        active ? 'bg-emerald-50 border-emerald-500 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {payChannel === 'QR' && (
                <div className="p-3 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20 text-center space-y-1.5">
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
