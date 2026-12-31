import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import { customerApi } from '@/lib/customerApi';
import useCustomerPortalStore from '@/app/store/customerPortalStore';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import {
  FOUR_HOURS_MS,
  buildAlertCookieName,
  readCookieState,
  resolvePendingNotificationAlert,
  markAlertShown,
  markAlertsSeen
} from '@/utils/notificationAlertCookie';
import usePortalTheme from '../hooks/usePortalTheme';
import { CustomerPortalContext } from './customerPortalContext';
import {
  PORTAL_ROUTES,
  PORTAL_BRAND_SHORT,
  VIEW_MODE_KEY,
  SIDEBAR_COLLAPSED_KEY,
  PAGE_META_BY_PATH,
  fmtINR,
  getInitials,
  getMinOrderQty,
  isOrderPaid,
  canPayOrder,
  computePortalCartBreakdown
} from '../constants/portalConstants';
import { loadCashfreeSdk } from '../utils/loadCashfreeSdk';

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

  // Order note draft state (delivery & billing addresses are managed by ERP Admin only)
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
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [selectedPaymentMode, setSelectedPaymentMode] = useState(null);
  const [paymentReceiptModal, setPaymentReceiptModal] = useState(null);
  const [cashfreeModal, setCashfreeModal] = useState(null);
  const [payChannel, setPayChannel] = useState('UPI');
  const [cfProcessing, setCfProcessing] = useState(false);
  const handledReturnRef = useRef('');

  const pageMeta = PAGE_META_BY_PATH[location.pathname] || {
    id: 'dashboard',
    title: null,
    isDashboard: true
  };

  const isCatalogRoute =
    location.pathname === PORTAL_ROUTES.addOrder || location.pathname === PORTAL_ROUTES.products;
  const isCartOpenOnScreen =
    (isCatalogRoute && isDesktop && !cartCollapsed) || mobileCartOpen;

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
    enabled: Boolean(token),
    refetchOnWindowFocus: true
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

  const { data: paymentConfig } = useQuery({
    queryKey: ['cp-payment-config', account?.id],
    queryFn: () => customerApi.get('/customer-portal/payment-config').then((r) => r.data),
    enabled: Boolean(token),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true
  });

  const accountId = account?.id;

  // Synchronously patch allowedPaymentModes across React Query caches so open modals update in <1 frame
  const applyAllowedPaymentModes = useCallback(
    (rawModes, targetAccountId = null) => {
      if (targetAccountId && accountId && String(targetAccountId) !== String(accountId)) {
        return;
      }
      const validSet = new Set(['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER']);
      if (!Array.isArray(rawModes)) return;
      const normalized = [...new Set(rawModes.map((m) => String(m || '').trim().toUpperCase()).filter((m) => validSet.has(m)))];
      if (normalized.length === 0) return;

      queryClient.setQueryData(['cp-payment-config', accountId], (prev) =>
        prev
          ? { ...prev, allowedPaymentModes: normalized }
          : { allowedPaymentModes: normalized }
      );
      queryClient.setQueryData(['cp-profile'], (prev) =>
        prev && prev.account
          ? { ...prev, account: { ...prev.account, allowedPaymentModes: normalized } }
          : prev
      );
      setSelectedPaymentMode((prev) => (prev && normalized.includes(prev) ? prev : null));

      // If cache was not hydrated yet (e.g. missing cashfree/bank metadata), pull full config right away
      const latestConfig = queryClient.getQueryData(['cp-payment-config', accountId]);
      if (!latestConfig?.cashfree) {
        queryClient.invalidateQueries({ queryKey: ['cp-payment-config', accountId] });
      }
    },
    [accountId, queryClient]
  );

  // Instant cross-device push via SSE + same-browser instant cross-tab sync via BroadcastChannel
  useEffect(() => {
    if (!token || !accountId) return undefined;

    const apiBase = String(customerApi.defaults.baseURL || '/api').replace(/\/+$/, '');
    const streamUrl = `${apiBase}/customer-portal/stream?portalToken=${encodeURIComponent(token)}`;
    let es = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource(streamUrl);
      const handlePayload = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          if (Array.isArray(data?.allowedPaymentModes)) {
            applyAllowedPaymentModes(data.allowedPaymentModes, data.portalAccountId);
          }
        } catch {
          // ignore malformed event frames
        }
      };
      es.addEventListener('connected', handlePayload);
      es.addEventListener('payment-modes-updated', handlePayload);
    }

    let bc = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('horeca-cp-sync');
      bc.onmessage = (evt) => {
        const data = evt?.data;
        if (data?.type === 'payment-modes-updated' && Array.isArray(data.allowedPaymentModes)) {
          applyAllowedPaymentModes(data.allowedPaymentModes, data.portalAccountId);
        }
      };
    }

    return () => {
      if (es) es.close();
      if (bc) bc.close();
    };
  }, [token, accountId, applyAllowedPaymentModes]);

  const { data: myPayments = [], isLoading: paymentsLoading } = useQuery({
    queryKey: ['cp-my-payments', account?.id],
    queryFn: () => customerApi.get('/customer-portal/payments').then((r) => r.data || []),
    enabled: Boolean(token),
    refetchInterval: 30000
  });

  const allowedPaymentModes = useMemo(() => {
    const raw = paymentConfig?.allowedPaymentModes || profileRes?.account?.allowedPaymentModes;
    const validSet = new Set(['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER']);
    if (!Array.isArray(raw)) return ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'];
    const filtered = [...new Set(raw.map((m) => String(m || '').toUpperCase()).filter((m) => validSet.has(m)))];
    return filtered.length > 0 ? filtered : ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'];
  }, [paymentConfig, profileRes]);

  const effectivePaymentMode = useMemo(() => {
    if (selectedPaymentMode && allowedPaymentModes.includes(selectedPaymentMode)) {
      return selectedPaymentMode;
    }
    if (allowedPaymentModes.includes('CASHFREE_ONLINE') && paymentConfig?.cashfree?.configured) {
      return 'CASHFREE_ONLINE';
    }
    return allowedPaymentModes[0] || 'COD';
  }, [selectedPaymentMode, allowedPaymentModes, paymentConfig]);

  const company = profileRes?.company || null;
  const liveCustomer = profileRes?.customer || customer || null;
  const deliveryAddress = String(liveCustomer?.address || '').trim();
  const billToAddress = String(liveCustomer?.address || '').trim();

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
    const breakdown = computePortalCartBreakdown(liveCart);
    return {
      subtotal: breakdown.productAmount,
      packingCharges: breakdown.packingCharges,
      packingGstAmount: breakdown.packingGstAmount,
      gst: breakdown.totalGstTax,
      roundOff: breakdown.roundOff,
      estimatedTotal: breakdown.grandTotal,
      count: liveCart.reduce((sum, i) => sum + Number(i.quantity || 0), 0),
      lineCount: liveCart.length,
      breakdown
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

  // Order-only submission (addresses enforced from DB profile, 6% packing & delivery auto-calculated by server)
  const submitCartMut = useMutation({
    mutationFn: ({ paymentModeSelection = 'COD' } = {}) =>
      customerApi.post('/customer-portal/orders', {
        items: liveCart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        orderType: 'ORDER',
        paymentModeSelection,
        customerNote
      }),
    onError: (err) => {
      setDecisionAlert(null);
      if (err.response?.data?.code === 'MOQ_NOT_MET') {
        queryClient.invalidateQueries({ queryKey: ['cp-catalog', account?.id] });
      }
      Swal.fire({
        icon: 'error',
        title:
          err.response?.data?.code === 'MOQ_NOT_MET' ? 'Minimum Order Quantity Not Met' : 'Order Error',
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

  const verifyOrderPaymentWithServer = useCallback(
    async ({ portalOrderId, cashfreeOrderId, orderNumber }) => {
      setCfProcessing(true);
      try {
        const res = await customerApi.post(
          `/customer-portal/orders/${portalOrderId}/payment/verify`,
          { cashfreeOrderId }
        );
        queryClient.invalidateQueries({ queryKey: ['cp-my-orders', accountId] });
        queryClient.invalidateQueries({ queryKey: ['cp-my-payments', accountId] });
        setCashfreeModal(null);

        if (res.data?.success) {
          setPaymentReceiptModal({
            tone: 'paid',
            title: 'Payment Verified & Confirmed (PAID)',
            orderId: res.data?.order?.id || portalOrderId,
            orderNumber: res.data?.order?.orderNumber || orderNumber,
            amount: res.data?.order?.grandTotal,
            reference: res.data?.bankReference || res.data?.cfPaymentId || cashfreeOrderId,
            methodSummary: res.data?.methodSummary || 'Cashfree Online Payment',
            locked: true,
            message: 'Your payment is verified by the server and permanently marked PAID across orders & invoices. Download your locked Payment Invoice PDF below.'
          });
          return true;
        }

        Swal.fire({
          icon: res.data?.status === 'PENDING' ? 'info' : 'warning',
          title: res.data?.status === 'PENDING' ? 'Payment Confirmation Pending' : 'Payment Not Completed',
          text:
            res.data?.failureReason ||
            `Payment status is ${res.data?.orderStatus || res.data?.status || 'PENDING'}. If money was debited, it will auto-confirm once Cashfree sends the webhook.`
        });
        return false;
      } catch (err) {
        Swal.fire({
          icon: 'error',
          title: 'Payment Verification Failed',
          text: err.response?.data?.error || err.message
        });
        return false;
      } finally {
        setCfProcessing(false);
      }
    },
    [queryClient, accountId]
  );

  // Launch official Cashfree JS SDK v3 checkout for any order
  const launchCashfreeSession = useCallback(
    async (order) => {
      setCfProcessing(true);
      try {
        const { data: session } = await customerApi.post(
          `/customer-portal/orders/${order.id}/payment/initiate`,
          { preferredChannel: payChannel }
        );
        if (!session?.paymentSessionId) {
          throw new Error('Cashfree did not return a valid payment session.');
        }

        setCashfreeModal({ order, session });
        const cashfree = await loadCashfreeSdk(session.env || 'sandbox');
        const checkoutResult = await cashfree.checkout({
          paymentSessionId: session.paymentSessionId,
          redirectTarget: '_modal'
        });

        if (checkoutResult?.error) {
          setCashfreeModal(null);
          Swal.fire({
            icon: 'warning',
            title: 'Payment Cancelled or Interrupted',
            text: checkoutResult.error.message || 'You can retry payment anytime from My Orders or Payments.'
          });
          return;
        }

        await verifyOrderPaymentWithServer({
          portalOrderId: order.id,
          cashfreeOrderId: session.cashfreeOrderId,
          orderNumber: order.orderNumber
        });
      } catch (err) {
        setCashfreeModal(null);
        Swal.fire({
          icon: 'error',
          title: err.response?.data?.code === 'CASHFREE_NOT_CONFIGURED' ? 'Online Payment Setup Pending' : 'Payment Error',
          text: err.response?.data?.error || err.message
        });
      } finally {
        setCfProcessing(false);
      }
    },
    [payChannel, verifyOrderPaymentWithServer]
  );

  // Verifies a pre-order Cashfree checkout intent on the server.
  // Order is placed & cart cleared ONLY when server confirms PAID + verified cfPaymentId + exact amount.
  const verifyOnlineCheckoutWithServer = useCallback(
    async ({ intentId, cashfreeOrderId, clientCancelled = false, clientError = null }) => {
      setCfProcessing(true);
      try {
        const res = await customerApi.post('/customer-portal/checkout/online/verify', {
          intentId,
          cashfreeOrderId,
          clientCancelled,
          clientError
        });

        if (res.data?.success && res.data?.order) {
          clearCart();
          setCustomerNote('');
          setCheckoutModalOpen(false);
          setMobileCartOpen(false);
          setCartPopupVisible(false);
          setCashfreeModal(null);
          queryClient.invalidateQueries({ queryKey: ['cp-my-orders', accountId] });
          queryClient.invalidateQueries({ queryKey: ['cp-my-payments', accountId] });
          navigate(PORTAL_ROUTES.payments);
          setPaymentReceiptModal({
            tone: 'paid',
            title: 'Payment Verified & Order Placed (PAID)',
            orderId: res.data.order.id,
            orderNumber: res.data.order.orderNumber,
            amount: res.data.order.grandTotal,
            reference: res.data.bankReference || res.data.cfPaymentId || cashfreeOrderId,
            methodSummary: res.data.methodSummary || 'Cashfree Online Payment',
            locked: true,
            message:
              'Your Cashfree payment ID was verified by the server. Your order is now placed and permanently locked PAID across orders & invoices. Download your locked Payment Invoice PDF below.'
          });
          return true;
        }

        const st = String(res.data?.status || '').toUpperCase();
        if (st === 'PENDING') {
          Swal.fire({
            icon: 'info',
            title: 'Payment Confirmation Pending',
            text:
              res.data?.failureReason ||
              'Cashfree has not finalized your payment ID yet. Your cart is still saved and no duplicate order will be created. Click Re-Check Payment Status shortly.'
          });
          return false;
        }

        // FAILED / USER_DROPPED / CANCELLED — keep cart 100% intact & place NO order
        setCashfreeModal(null);
        const failTitle =
          st === 'CANCELLED'
            ? 'Payment Cancelled'
            : st === 'USER_DROPPED'
              ? 'Payment Cancelled / Dropped'
              : 'Payment Failed';
        Swal.fire({
          icon: st === 'FAILED' ? 'error' : 'warning',
          title: failTitle,
          text: `${res.data?.failureReason || clientError || 'Your online payment was not completed.'} No order was placed and all your cart items are still saved so you can retry anytime.`
        });
        return false;
      } catch (err) {
        const code = err.response?.data?.code;
        if (code === 'AMOUNT_MISMATCH') {
          setCashfreeModal(null);
        }
        Swal.fire({
          icon: 'error',
          title: code === 'AMOUNT_MISMATCH' ? 'Payment Amount Mismatch' : 'Payment Verification Failed',
          text: `${err.response?.data?.error || err.message} No order was placed and your cart remains saved.`
        });
        return false;
      } finally {
        setCfProcessing(false);
      }
    },
    [clearCart, queryClient, accountId, navigate]
  );

  // Payment-first checkout from /customer-portal/add-order:
  // Creates a Cashfree session WITHOUT placing a CustomerPortalOrder or clearing the cart.
  const launchOnlineCheckoutFromCart = useCallback(async () => {
    setCfProcessing(true);
    try {
      const { data: session } = await customerApi.post('/customer-portal/checkout/online/initiate', {
        items: liveCart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        customerNote,
        preferredChannel: payChannel
      });
      if (!session?.paymentSessionId || !session?.intentId) {
        throw new Error('Cashfree did not return a valid checkout session.');
      }

      setCheckoutModalOpen(false);
      setCashfreeModal({
        isPreOrder: true,
        intentId: session.intentId,
        session
      });

      const cashfree = await loadCashfreeSdk(session.env || 'sandbox');
      // Release lock while Cashfree's hosted modal is open so user is never trapped if popup stalls
      setCfProcessing(false);
      const checkoutResult = await cashfree.checkout({
        paymentSessionId: session.paymentSessionId,
        redirectTarget: '_modal'
      });

      // Always verify with server even when SDK reports cancel/error, in case UPI succeeded right before close
      await verifyOnlineCheckoutWithServer({
        intentId: session.intentId,
        cashfreeOrderId: session.cashfreeOrderId,
        clientCancelled: Boolean(checkoutResult?.error),
        clientError: checkoutResult?.error?.message || null
      });
    } catch (err) {
      setCashfreeModal(null);
      if (err.response?.data?.code === 'MOQ_NOT_MET') {
        queryClient.invalidateQueries({ queryKey: ['cp-catalog', accountId] });
      }
      Swal.fire({
        icon: 'error',
        title:
          err.response?.data?.code === 'CASHFREE_NOT_CONFIGURED'
            ? 'Online Payment Setup Pending'
            : err.response?.data?.code === 'MOQ_NOT_MET'
              ? 'Minimum Order Quantity Not Met'
              : 'Payment Cancelled / Error',
        text: `${err.response?.data?.error || err.message} No order was placed and your cart is still saved.`
      });
    } finally {
      setCfProcessing(false);
    }
  }, [liveCart, customerNote, payChannel, queryClient, accountId, verifyOnlineCheckoutWithServer]);

  // Auto-verify Cashfree redirect return URLs:
  // 1. Pre-order checkout return on /customer-portal/add-order (?cf_checkout_id=...&cf_order_id=...)
  // 2. Existing unpaid order retry return on /customer-portal/payments (?cf_order_id=...&portal_order_id=...)
  useEffect(() => {
    if (!token) return;
    const params = new URLSearchParams(location.search);
    const cfOrderId = params.get('cf_order_id');
    const cfCheckoutId = params.get('cf_checkout_id');
    const portalOrderId = params.get('portal_order_id');
    if (cfCheckoutId && cfOrderId) {
      const key = `intent:${cfCheckoutId}:${cfOrderId}`;
      if (handledReturnRef.current === key) return;
      handledReturnRef.current = key;
      verifyOnlineCheckoutWithServer({ intentId: cfCheckoutId, cashfreeOrderId: cfOrderId }).finally(() => {
        navigate(location.pathname, { replace: true });
      });
      return;
    }
    if (!cfOrderId || !portalOrderId) return;
    const key = `${portalOrderId}:${cfOrderId}`;
    if (handledReturnRef.current === key) return;
    handledReturnRef.current = key;
    verifyOrderPaymentWithServer({ portalOrderId, cashfreeOrderId: cfOrderId }).finally(() => {
      navigate(location.pathname, { replace: true });
    });
  }, [token, location.search, location.pathname, navigate, verifyOrderPaymentWithServer, verifyOnlineCheckoutWithServer]);

  const openOrderConfirm = useCallback(() => {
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
    queryClient.invalidateQueries({ queryKey: ['cp-payment-config', accountId] });
    setCheckoutModalOpen(true);
  }, [liveCart, queryClient, accountId]);

  const confirmCheckoutOrder = useCallback(async () => {
    if (liveCart.length === 0) return;
    const mode = effectivePaymentMode || 'COD';
    if (mode === 'CASHFREE_ONLINE' && !paymentConfig?.cashfree?.configured) {
      Swal.fire({
        icon: 'info',
        title: 'Online Payment Setup Pending',
        text: 'Add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in backend .env to enable Cashfree checkout, or choose Cash on Delivery / Bank Transfer.'
      });
      return;
    }

    if (mode === 'CASHFREE_ONLINE') {
      await launchOnlineCheckoutFromCart();
      return;
    }

    setCfProcessing(true);
    try {
      const res = await submitCartMut.mutateAsync({ paymentModeSelection: mode });
      const createdOrder = res.data;
      clearCart();
      setCustomerNote('');
      setCheckoutModalOpen(false);
      setMobileCartOpen(false);
      setCartPopupVisible(false);
      queryClient.invalidateQueries({ queryKey: ['cp-my-orders', accountId] });
      queryClient.invalidateQueries({ queryKey: ['cp-my-payments', accountId] });

      navigate(PORTAL_ROUTES.orders);
      setPaymentReceiptModal({
        tone: mode === 'BANK_TRANSFER' ? 'bank' : 'cod',
        title: mode === 'BANK_TRANSFER' ? 'Order Placed — Bank Transfer Details' : 'Order Placed (Cash on Delivery)',
        orderNumber: createdOrder.orderNumber,
        amount: createdOrder.grandTotal,
        methodSummary: mode === 'BANK_TRANSFER' ? 'Manual Bank Transfer (NEFT / RTGS / IMPS)' : 'Cash on Delivery (COD)',
        bankDetails: mode === 'BANK_TRANSFER' ? paymentConfig?.bankDetails : null,
        locked: false,
        message:
          mode === 'BANK_TRANSFER'
            ? `Include Order ID ${createdOrder.orderNumber} in your bank transfer remarks. Your order will be marked PAID after our accounts team verifies the credit in the bank statement and records your UTR.`
            : `Your order is placed as Cash on Delivery (UNPAID). Status will be locked PAID once payment is collected and confirmed.`
      });
    } catch {
      // handled by submitCartMut.onError
    } finally {
      setCfProcessing(false);
    }
  }, [
    liveCart.length,
    effectivePaymentMode,
    paymentConfig,
    submitCartMut,
    clearCart,
    queryClient,
    accountId,
    navigate,
    launchOnlineCheckoutFromCart
  ]);

  const openCashfreeCheckout = useCallback(
    async (order) => {
      if (!order || isOrderPaid(order)) return;
      await launchCashfreeSession(order);
    },
    [launchCashfreeSession]
  );

  const downloadPaymentInvoicePdf = useCallback(async (orderOrId, fallbackOrderNumber = 'ORDER') => {
    const orderId = typeof orderOrId === 'string' ? orderOrId : orderOrId?.id;
    const orderNo = typeof orderOrId === 'string' ? fallbackOrderNumber : (orderOrId?.orderNumber || fallbackOrderNumber);
    const filename = (typeof orderOrId === 'object' && orderOrId?.paymentInvoice?.filename)
      ? orderOrId.paymentInvoice.filename
      : `${orderNo}-payment-invoice.pdf`;
    if (!orderId) return;
    try {
      const res = await customerApi.get(`/customer-portal/orders/${orderId}/payment-invoice/pdf`, {
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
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
          // keep fallback msg
        }
      }
      Swal.fire({ icon: 'error', title: 'Download Failed', text: msg });
    }
  }, []);

  const confirmCashfreePayment = useCallback(async () => {
    if (!cashfreeModal?.session) return;
    if (cashfreeModal.isPreOrder && cashfreeModal.intentId) {
      await verifyOnlineCheckoutWithServer({
        intentId: cashfreeModal.intentId,
        cashfreeOrderId: cashfreeModal.session.cashfreeOrderId
      });
      return;
    }
    if (!cashfreeModal.order) return;
    await verifyOrderPaymentWithServer({
      portalOrderId: cashfreeModal.order.id,
      cashfreeOrderId: cashfreeModal.session.cashfreeOrderId,
      orderNumber: cashfreeModal.order.orderNumber
    });
  }, [cashfreeModal, verifyOrderPaymentWithServer, verifyOnlineCheckoutWithServer]);

  const closeCashfreeModal = useCallback(async () => {
    if (cashfreeModal?.isPreOrder && cashfreeModal.intentId && cashfreeModal.session?.cashfreeOrderId) {
      await verifyOnlineCheckoutWithServer({
        intentId: cashfreeModal.intentId,
        cashfreeOrderId: cashfreeModal.session.cashfreeOrderId,
        clientCancelled: true,
        clientError: 'Payment window closed before completion.'
      });
      return;
    }
    setCashfreeModal(null);
  }, [cashfreeModal, verifyOnlineCheckoutWithServer]);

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

  // Cookie-backed notification popup state (once seen = suppressed; new = latest alert; unseen 4h = reminder)
  const notifCookieName = useMemo(
    () => buildAlertCookieName('horeca_cp_notif', accountId),
    [accountId]
  );
  const [notifStateEntry, setNotifStateEntry] = useState(() => ({
    name: notifCookieName,
    state: readCookieState(notifCookieName)
  }));
  const [notifTickNow, setNotifTickNow] = useState(() => Date.now());

  const activeNotifState =
    notifStateEntry.name === notifCookieName
      ? notifStateEntry.state
      : readCookieState(notifCookieName);

  useEffect(() => {
    if (!token) return undefined;
    const id = setInterval(() => setNotifTickNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, [token]);

  const notificationAlert = useMemo(
    () =>
      resolvePendingNotificationAlert({
        items: customerNotifications,
        state: activeNotifState,
        now: notifTickNow,
        reminderMs: FOUR_HOURS_MS
      }),
    [customerNotifications, activeNotifState, notifTickNow]
  );

  const unseenNotificationCount = notificationAlert.unseenCount;
  const seenNotifIdSet = useMemo(() => new Set(activeNotifState.s || []), [activeNotifState.s]);

  const markNotificationAlertShown = useCallback(
    (latestId) => {
      const targetId = latestId || customerNotifications[0]?.id;
      if (!targetId) return;
      const now = Date.now();
      const next = markAlertShown(notifCookieName, targetId, now);
      setNotifStateEntry({ name: notifCookieName, state: next });
      setNotifTickNow(now);
    },
    [notifCookieName, customerNotifications]
  );

  const markAllNotificationsSeen = useCallback(() => {
    if (customerNotifications.length === 0) return;
    const now = Date.now();
    const next = markAlertsSeen(
      notifCookieName,
      customerNotifications.map((n) => n.id),
      now
    );
    setNotifStateEntry({ name: notifCookieName, state: next });
    setNotifTickNow(now);
  }, [notifCookieName, customerNotifications]);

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
      o.status,
      o.paymentStatus,
      o.deliveryMode,
      o.transporterName,
      o.vehicleNo,
      o.lrNo,
      ...(o.items || []).map((it) => it.productName)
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
        catalog: PORTAL_ROUTES.addOrder,
        wishlist: PORTAL_ROUTES.wishlist,
        cart: PORTAL_ROUTES.cart,
        orders: PORTAL_ROUTES.orders,
        track: PORTAL_ROUTES.track,
        payments: PORTAL_ROUTES.payments,
        invoices: PORTAL_ROUTES.invoices,
        addresses: PORTAL_ROUTES.addresses,
        profile: PORTAL_ROUTES.profile,
        help: PORTAL_ROUTES.help
      };
      if (viewId === 'add_order' || viewId === 'cart') {
        setCartCollapsed(false);
        if (typeof window !== 'undefined' && window.innerWidth < 1024 && viewId === 'cart') {
          setMobileCartOpen(true);
        }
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
    setCartCollapsed(false);
    if (window.innerWidth < 1024) setMobileCartOpen(true);
    navigate(PORTAL_ROUTES.addOrder);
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

  const companyInitials = PORTAL_BRAND_SHORT;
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
    // Read-only DB addresses + order note draft
    deliveryAddress,
    billToAddress,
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
    notificationAlert,
    unseenNotificationCount,
    seenNotifIdSet,
    markNotificationAlertShown,
    markAllNotificationsSeen,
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
    checkoutModalOpen,
    setCheckoutModalOpen,
    selectedPaymentMode: effectivePaymentMode,
    allowedPaymentModes,
    setSelectedPaymentMode,
    confirmCheckoutOrder,
    paymentConfig,
    bankDetails: paymentConfig?.bankDetails || profileRes?.bankDetails || null,
    myPayments,
    paymentsLoading,
    paymentReceiptModal,
    setPaymentReceiptModal,
    cashfreeModal,
    setCashfreeModal,
    payChannel,
    setPayChannel,
    cfProcessing,
    openCashfreeCheckout,
    confirmCashfreePayment,
    closeCashfreeModal,
    downloadPaymentInvoicePdf,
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
