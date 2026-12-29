import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import usePortalTheme from '../hooks/usePortalTheme';
import { CustomerPortalContext } from './customerPortalContext';
import {
  PORTAL_ROUTES,
  VIEW_MODE_KEY,
  SIDEBAR_COLLAPSED_KEY,
  PAGE_META_BY_PATH,
  fmtINR,
  getInitials,
  getMinOrderQty,
  isOrderPaid,
  canPayOrder
} from '../constants/portalConstants';

export default function CustomerPortalProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const {
    token,
    account,
    customer,
    cart,
    clearSession,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart
  } = useCustomerPortalStore();

  const { theme, setTheme, isDark, toggleTheme } = usePortalTheme();

  // Persistent Catalog View Mode (Grid vs Wholesale List)
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // ignore storage failures
    }
  }, [viewMode]);

  // Shared UI & filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryId, setCategoryId] = useState('ALL');
  const [subcategoryId, setSubcategoryId] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState('all');
  const [sortBy, setSortBy] = useState('popular');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [highlightedOrderId, setHighlightedOrderId] = useState(null);

  // Navigation drawer / collapsible desktop sidebar / collapsible cart panel state
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [cartCollapsed, setCartCollapsed] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed));
    } catch {
      // ignore storage failures
    }
  }, [sidebarCollapsed]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [showBillTo, setShowBillTo] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  // Address / note draft state (no effect needed to sync initial address)
  const [deliveryAddressDraft, setDeliveryAddressDraft] = useState(null);
  const [billToAddressDraft, setBillToAddressDraft] = useState(null);
  const [customerNote, setCustomerNote] = useState('');

  // Flying feedback + 3-second "Added to Cart" popup
  const headerCartRef = useRef(null);
  const popupTimerRef = useRef(null);
  const flashTimerRef = useRef(null);
  const [flyItems, setFlyItems] = useState([]);
  const [cartPopupVisible, setCartPopupVisible] = useState(false);
  const [recentAddedIds, setRecentAddedIds] = useState([]);
  const [recentAddedFlashId, setRecentAddedFlashId] = useState(null);
  const [popupSeq, setPopupSeq] = useState(0);

  // Modals
  const [decisionAlert, setDecisionAlert] = useState(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [cashfreeModal, setCashfreeModal] = useState(null);
  const [payChannel, setPayChannel] = useState('QR');
  const [upiIdInput, setUpiIdInput] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [cfProcessing, setCfProcessing] = useState(false);

  const pageMeta = PAGE_META_BY_PATH[location.pathname] || {
    id: 'dashboard',
    title: null,
    isDashboard: true
  };

  const isCatalogRoute =
    location.pathname === PORTAL_ROUTES.addOrder || location.pathname === PORTAL_ROUTES.products;
  const isCartPage = location.pathname === PORTAL_ROUTES.cart;
  const isCartOpenOnScreen =
    isCartPage || (isCatalogRoute && isDesktop && !cartCollapsed) || mobileCartOpen;

  useEffect(() => {
    if (!token) {
      navigate(PORTAL_ROUTES.login, { replace: true });
    }
  }, [token, navigate]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => {
      const desktopNow = window.innerWidth >= 1024;
      setIsDesktop(desktopNow);
      if (desktopNow && !cartCollapsed && isCatalogRoute) {
        setCartPopupVisible(false);
        if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [cartCollapsed, isCatalogRoute]);

  useEffect(() => {
    if (isCartOpenOnScreen && popupTimerRef.current) {
      clearTimeout(popupTimerRef.current);
    }
  }, [isCartOpenOnScreen]);

  useEffect(
    () => () => {
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    },
    []
  );

  // Live API queries (all strictly scoped by customer JWT on the backend)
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

  const company = profileRes?.company || null;
  const liveCustomer = profileRes?.customer || customer || null;
  const deliveryAddress =
    deliveryAddressDraft !== null ? deliveryAddressDraft : (liveCustomer?.address || '');
  const billToAddress =
    billToAddressDraft !== null ? billToAddressDraft : (liveCustomer?.address || '');

  const setDeliveryAddress = useCallback((val) => setDeliveryAddressDraft(val), []);
  const setBillToAddress = useCallback((val) => setBillToAddressDraft(val), []);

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
    for (const p of products) map.set(p.categoryId, (map.get(p.categoryId) || 0) + 1);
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

  // Live catalog price/GST/MOQ resolution (zero stock exposure)
  const liveCart = useMemo(
    () =>
      (cart || []).map((item) => {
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
      }),
    [cart, productById]
  );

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

  const triggerAddFeedback = useCallback(
    (prod, event) => {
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

      if (!isCartOpenOnScreen) {
        setPopupSeq((s) => s + 1);
        setCartPopupVisible(true);
        if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
        popupTimerRef.current = setTimeout(() => setCartPopupVisible(false), 3000);
      } else {
        setCartPopupVisible(false);
        if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
      }
    },
    [isCartOpenOnScreen]
  );

  const handleQuickAdd = useCallback(
    (prod, event, qtyOverride = null) => {
      const normalized = { ...prod, id: prod.id || prod.productId };
      const existing = cartByProductId.get(normalized.id);
      const moq = getMinOrderQty(normalized);
      const qtyToAdd = qtyOverride !== null ? qtyOverride : existing ? 1 : moq;
      addToCart(normalized, qtyToAdd);
      triggerAddFeedback(normalized, event);
    },
    [addToCart, triggerAddFeedback, cartByProductId]
  );

  const handleStepDecrement = useCallback(
    (prod) => {
      const id = prod.id || prod.productId;
      const existing = cartByProductId.get(id);
      if (!existing) return;
      const moq = getMinOrderQty(prod);
      if (existing.quantity <= moq) removeFromCart(id);
      else updateCartQty(id, existing.quantity - 1);
    },
    [cartByProductId, removeFromCart, updateCartQty]
  );

  // Wishlist mutations (strictly per portalAccountId)
  const toggleWishlistMut = useMutation({
    mutationFn: (productId) =>
      customerApi.post(`/customer-portal/wishlist/${productId}/toggle`).then((r) => r.data),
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
    mutationFn: (productId) =>
      customerApi.delete(`/customer-portal/wishlist/${productId}`).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cp-wishlist', account?.id] });
      queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
    }
  });

  const handleMoveToCart = useCallback(
    (item, event) => {
      handleQuickAdd(item, event);
      removeWishlistMut.mutate(item.productId || item.id);
    },
    [handleQuickAdd, removeWishlistMut]
  );

  const handleMoveAllWishlistToCart = useCallback(() => {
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
  }, [wishlistItems, addToCart, cartByProductId, removeWishlistMut, isCartOpenOnScreen]);

  // Order & Quotation mutations (delivery date & mode of delivery are set by ERP only)
  const submitCartMut = useMutation({
    mutationFn: (requestedType) =>
      customerApi.post('/customer-portal/orders', {
        items: liveCart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        orderType: requestedType,
        deliveryAddress,
        billToAddress: showBillTo ? billToAddress || deliveryAddress : deliveryAddress,
        customerNote
      }),
    onSuccess: (res, requestedType) => {
      clearCart();
      setCustomerNote('');
      setDecisionAlert(null);
      setMobileCartOpen(false);
      setCartPopupVisible(false);
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders', account?.id] });
      navigate(PORTAL_ROUTES.orders);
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
      Swal.fire({
        icon: 'error',
        title:
          err.response?.data?.code === 'MOQ_NOT_MET' ? 'Minimum Order Quantity Not Met' : 'Error',
        text: err.response?.data?.error || err.message
      });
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
        text:
          vars.action === 'ACCEPT'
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
      Swal.fire({
        icon: 'error',
        title:
          err.response?.data?.code === 'MOQ_NOT_MET' ? 'Minimum Order Quantity Not Met' : 'Error',
        text: err.response?.data?.error || err.message
      });
    }
  });

  const rateProductMut = useMutation({
    mutationFn: ({ productId, rating }) =>
      customerApi.post(`/customer-portal/catalog/${productId}/rating`, { rating }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
    }
  });

  const openOrderConfirm = useCallback(
    (requestedType) => {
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
        title:
          requestedType === 'QUOTATION'
            ? 'Submit B2B Quotation Request?'
            : 'Place B2B Sales Order?',
        message: `Submit ${liveCart.length} product(s) (${cartTotals.count} total units, est. ${fmtINR(
          cartTotals.estimatedTotal
        )})? Packing charges, delivery charges, delivery date & mode of delivery will be confirmed by our team.`,
        confirmLabel:
          requestedType === 'QUOTATION' ? 'Submit Quotation Request' : 'Place Sales Order',
        tone: 'emerald',
        onConfirm: () => submitCartMut.mutate(requestedType)
      });
    },
    [liveCart, cartTotals.count, cartTotals.estimatedTotal, submitCartMut]
  );

  // Cashfree Payment handlers
  const openCashfreeCheckout = useCallback(
    async (order) => {
      setCfProcessing(true);
      try {
        const res = await customerApi.post(`/customer-portal/orders/${order.id}/payment/initiate`, {
          preferredChannel: payChannel
        });
        setCashfreeModal({ order, session: res.data });
      } catch (err) {
        Swal.fire({
          icon: 'error',
          title: 'Payment Not Available',
          text: err.response?.data?.error || err.message
        });
      } finally {
        setCfProcessing(false);
      }
    },
    [payChannel]
  );

  const accountId = account?.id;
  const confirmCashfreePayment = useCallback(async () => {
    if (!cashfreeModal) return;
    setCfProcessing(true);
    try {
      const refHint =
        payChannel === 'UPI' && upiIdInput
          ? `UPI:${upiIdInput}`
          : (payChannel === 'CREDIT_CARD' || payChannel === 'DEBIT_CARD') && cardLast4
            ? `${payChannel}:****${cardLast4.slice(-4)}`
            : `${payChannel}_${Date.now().toString().slice(-6)}`;

      const res = await customerApi.post(
        `/customer-portal/orders/${cashfreeModal.order.id}/payment/verify`,
        {
          paymentChannel: payChannel,
          paymentReference: refHint,
          simulateOutcome: 'SUCCESS'
        }
      );

      queryClient.invalidateQueries({ queryKey: ['cp-my-orders', accountId] });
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
      Swal.fire({
        icon: 'error',
        title: 'Verification Failed',
        text: err.response?.data?.error || err.message
      });
    } finally {
      setCfProcessing(false);
    }
  }, [cashfreeModal, payChannel, upiIdInput, cardLast4, queryClient, accountId]);

  // Derived notifications & universal search (strictly scoped to THIS customer's own data)
  const pendingActionCount = useMemo(
    () =>
      myOrders.filter(
        (o) =>
          o.source !== 'ERP' &&
          (o.status === 'QUOTATION_SENT' || canPayOrder(o))
      ).length,
    [myOrders]
  );

  const customerNotifications = useMemo(() => {
    const items = [];
    myOrders.forEach((o) => {
      const paid = isOrderPaid(o);
      if (o.status === 'ORDER_PLACED' || o.status === 'REQUESTED') {
        items.push({
          id: `wait-${o.id}`,
          tone: 'blue',
          text: `${o.orderNumber} is waiting for seller confirmation`,
          order: o
        });
      } else if (o.status === 'QUOTATION_SENT') {
        items.push({
          id: `qt-${o.id}`,
          tone: 'blue',
          text: `Price quote ready on ${o.orderNumber} (${fmtINR(o.grandTotal)})`,
          order: o
        });
      } else if (o.status === 'ON_PRODUCTION') {
        items.push({
          id: `prod-${o.id}`,
          tone: 'rose',
          text: `${o.orderNumber} is on production`,
          order: o
        });
      } else if (o.status === 'OUT_FOR_DELIVERY' || o.status === 'DISPATCHED') {
        items.push({
          id: `ship-${o.id}`,
          tone: 'emerald',
          text: `${o.orderNumber} is out for delivery`,
          order: o
        });
      }
      if (!paid && o.status !== 'CANCELLED' && o.status !== 'QUOTATION_REJECTED') {
        items.push({
          id: `pay-${o.id}`,
          tone: 'rose',
          text: `Payment pending on ${o.orderNumber} (${fmtINR(o.grandTotal)})`,
          order: o
        });
      }
    });
    return items;
  }, [myOrders]);

  const universalResults = useMemo(() => {
    const q = searchTerm.trim();
    if (!q) return { products: [], orders: [], wishlist: [] };
    const prodHits = fuzzyFilterAndSort(products, q, (p) => [
      p.name,
      p.code,
      p.sku,
      p.categoryName,
      p.subcategoryName,
      p.brand
    ]).slice(0, 6);
    const orderHits = fuzzyFilterAndSort(myOrders, q, (o) => [
      o.orderNumber,
      o.erpDocumentType,
      o.status,
      o.erpStatus,
      o.paymentStatus,
      o.deliveryMode,
      o.transporterName,
      o.vehicleNo,
      o.lrNo,
      ...(o.items || []).map((it) => it.productName),
      ...(o.documentHistory || []).map((d) => d.referenceNo)
    ]).slice(0, 6);
    const wishHits = fuzzyFilterAndSort(wishlistItems, q, (w) => [
      w.name,
      w.code,
      w.categoryName,
      w.subcategoryName
    ]).slice(0, 4);
    return { products: prodHits, orders: orderHits, wishlist: wishHits };
  }, [searchTerm, products, myOrders, wishlistItems]);

  // Unified route navigation helpers
  const navigateToView = useCallback(
    (viewId) => {
      setCartPopupVisible(false);
      setMobileSidebarOpen(false);
      const routeMap = {
        dashboard: PORTAL_ROUTES.store,
        add_order: PORTAL_ROUTES.addOrder,
        catalog: PORTAL_ROUTES.products,
        wishlist: PORTAL_ROUTES.wishlist,
        cart: PORTAL_ROUTES.cart,
        orders: PORTAL_ROUTES.orders,
        quotations: PORTAL_ROUTES.quotations,
        track: PORTAL_ROUTES.track,
        payments: PORTAL_ROUTES.payments,
        invoices: PORTAL_ROUTES.invoices,
        addresses: PORTAL_ROUTES.addresses,
        profile: PORTAL_ROUTES.profile,
        help: PORTAL_ROUTES.help
      };
      if (viewId === 'add_order') {
        setViewMode('list');
        setCartCollapsed(false);
      } else if (viewId === 'catalog') {
        setViewMode('grid');
      }
      navigate(routeMap[viewId] || PORTAL_ROUTES.store);
    },
    [navigate]
  );

  const handleSelectOrder = useCallback(
    (order) => {
      if (!order) {
        navigate(PORTAL_ROUTES.orders);
        return;
      }
      setHighlightedOrderId(order.id);
      navigate(PORTAL_ROUTES.orders);
    },
    [navigate]
  );

  const handleSelectCategory = useCallback(
    (catId) => {
      setCategoryId(catId);
      setSubcategoryId('ALL');
      setViewMode('grid');
      navigate(PORTAL_ROUTES.products);
    },
    [navigate]
  );

  const handleHeaderCartClick = useCallback(() => {
    setCartPopupVisible(false);
    if (isCatalogRoute) {
      if (window.innerWidth < 1024) setMobileCartOpen(true);
      else setCartCollapsed((prev) => !prev);
      return;
    }
    navigate(PORTAL_ROUTES.cart);
  }, [isCatalogRoute, navigate]);

  const handleConfirmLogout = useCallback(() => {
    setLogoutConfirmOpen(false);
    clearSession();
    navigate(PORTAL_ROUTES.login, { replace: true });
  }, [clearSession, navigate]);

  const clearAllFilters = useCallback(() => {
    setCategoryId('ALL');
    setSubcategoryId('ALL');
    setQuickFilter('all');
    setSearchTerm('');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('popular');
  }, []);

  const navBadges = useMemo(
    () => ({
      wishlistCount: wishlistIdSet.size,
      cartCount: cartTotals.count,
      ordersCount: myOrders.length
    }),
    [wishlistIdSet.size, cartTotals.count, myOrders.length]
  );

  const companyInitials = useMemo(() => getInitials(company?.companyName, 'VI'), [company?.companyName]);
  const customerInitials = useMemo(
    () => getInitials(liveCustomer?.name || account?.username, 'CU'),
    [liveCustomer?.name, account?.username]
  );

  const value = {
    // Session & profile
    token,
    account,
    customer: liveCustomer,
    company,
    companyInitials,
    customerInitials,
    // Theme
    theme,
    setTheme,
    isDark,
    toggleTheme,
    // Route metadata
    pageMeta,
    isCatalogRoute,
    isCartPage,
    isCartOpenOnScreen,
    // Data
    products,
    categories,
    subcategories,
    catalogLoading,
    wishlistItems,
    wishlistIdSet,
    wishlistLoading,
    myOrders,
    ordersLoading,
    categoryCounts,
    subcategoryCounts,
    // Cart & MOQ
    liveCart,
    cartByProductId,
    belowMoqItems,
    cartTotals,
    popupCartItems,
    cartCollapsed,
    setCartCollapsed,
    mobileCartOpen,
    setMobileCartOpen,
    cartPopupVisible,
    setCartPopupVisible,
    popupSeq,
    recentAddedFlashId,
    flyItems,
    setFlyItems,
    headerCartRef,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    handleQuickAdd,
    handleStepDecrement,
    handleFixAllMoq,
    // Filters & search
    viewMode,
    setViewMode,
    searchTerm,
    setSearchTerm,
    categoryId,
    setCategoryId,
    subcategoryId,
    setSubcategoryId,
    quickFilter,
    setQuickFilter,
    sortBy,
    setSortBy,
    minPrice,
    setMinPrice,
    maxPrice,
    setMaxPrice,
    clearAllFilters,
    universalResults,
    highlightedOrderId,
    setHighlightedOrderId,
    // Order address/note drafts
    deliveryAddress,
    setDeliveryAddress,
    billToAddress,
    setBillToAddress,
    showBillTo,
    setShowBillTo,
    customerNote,
    setCustomerNote,
    // Sidebar
    mobileSidebarOpen,
    setMobileSidebarOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebar,
    navBadges,
    // Notifications
    pendingActionCount,
    customerNotifications,
    // Mutations & actions
    toggleWishlistMut,
    removeWishlistMut,
    handleMoveToCart,
    handleMoveAllWishlistToCart,
    rateProductMut,
    submitCartMut,
    respondQuotationMut,
    openOrderConfirm,
    // Modals & Cashfree
    decisionAlert,
    setDecisionAlert,
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    handleConfirmLogout,
    cashfreeModal,
    setCashfreeModal,
    payChannel,
    setPayChannel,
    upiIdInput,
    setUpiIdInput,
    cardLast4,
    setCardLast4,
    cfProcessing,
    openCashfreeCheckout,
    confirmCashfreePayment,
    // Navigation helpers
    navigateToView,
    handleSelectOrder,
    handleSelectCategory,
    handleHeaderCartClick
  };

  return (
    <CustomerPortalContext.Provider value={value}>
      {children}
    </CustomerPortalContext.Provider>
  );
}
