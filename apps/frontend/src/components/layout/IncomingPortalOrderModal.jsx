import { useState, useMemo, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  ShoppingBag, X, Send, ArrowRight, ChevronLeft, ChevronRight,
  MapPin, Phone, Mail, FileText, Truck, Calendar, AlertTriangle,
  CheckCircle2, Clock, Package, Sparkles, ExternalLink, BellRing
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  FOUR_HOURS_MS,
  buildAlertCookieName,
  readCookieState,
  resolvePendingNotificationAlert,
  markAlertShown,
  markAlertsSeen
} from '@/utils/notificationAlertCookie';

const ALLOWED_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF'];
const AUTO_CLOSE_MS = 3000;
const TICK_INTERVAL_MS = 60000;

const fmtINR = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function OrderDetailsPopup({
  order,
  totalCount,
  currentIndex,
  isReminder,
  isPaused,
  progressKey,
  onPrev,
  onNext,
  onSnooze4h,
  onDismissSeen,
  onNavigate,
  onMouseEnter,
  onMouseLeave
}) {
  const stockMeta = useMemo(
    () => order.stockCheckMeta || { allInStock: false, shortageCount: 0, items: [] },
    [order.stockCheckMeta]
  );
  const stockByProduct = useMemo(() => {
    const map = new Map();
    for (const s of stockMeta.items || []) {
      map.set(s.productId, s);
    }
    return map;
  }, [stockMeta]);

  const isQuoteReq = String(order.orderType || 'ORDER').toUpperCase() === 'QUOTATION';
  const targetMode = isQuoteReq ? 'QUOTATION' : 'STANDARD';
  const targetUrl = `/sales/order?portalOrderId=${order.id}&mode=${targetMode}&from=/customer-portal-admin`;

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 sm:px-5 py-3 bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 text-white flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                isReminder ? 'bg-orange-300 text-slate-900' : 'bg-amber-400 text-slate-900'
              }`}>
                {isReminder ? <BellRing className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                {isReminder
                  ? '4h Unseen Reminder'
                  : isQuoteReq
                    ? 'New Quotation Request'
                    : 'New Customer Sale Order'}
              </span>
              <span className="font-mono text-sm font-black">{order.orderNumber}</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                stockMeta.allInStock
                  ? 'bg-emerald-400/20 border-emerald-200/70 text-emerald-50'
                  : 'bg-amber-400/25 border-amber-200/70 text-amber-50'
              }`}>
                {stockMeta.allInStock ? '✓ All In Stock → Waiting for Dispatch' : `⚠ ${stockMeta.shortageCount} Short → On Production`}
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/15 text-indigo-50">
                {isPaused ? 'Timer paused' : 'Auto-closes in 3s'}
              </span>
            </div>
            <p className="text-[11px] text-indigo-100 truncate mt-0.5">
              Raised {new Date(order.createdAt).toLocaleString('en-IN')} • {order.customer?.name} (@{order.portalAccount?.username || 'portal'})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {totalCount > 1 && (
            <div className="flex items-center gap-1 bg-white/15 rounded-lg px-1.5 py-1 text-[11px] font-bold">
              <button type="button" onClick={onPrev} className="p-0.5 hover:bg-white/20 rounded cursor-pointer" title="Previous">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono px-1">{currentIndex + 1}/{totalCount}</span>
              <button type="button" onClick={onNext} className="p-0.5 hover:bg-white/20 rounded cursor-pointer" title="Next">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onDismissSeen}
            className="p-1.5 rounded-lg hover:bg-white/15 text-white cursor-pointer"
            title="Mark seen & close"
            aria-label="Mark seen and close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 3-second shrinking auto-close progress bar */}
      <div className="h-1 w-full bg-indigo-100 dark:bg-indigo-950 shrink-0 overflow-hidden">
        {isPaused ? (
          <div className="h-full w-full bg-amber-400/80" />
        ) : (
          <div
            key={progressKey}
            className="h-full bg-gradient-to-r from-amber-400 via-emerald-400 to-indigo-500 origin-left"
            style={{
              animation: `portalAlertCountdown ${AUTO_CLOSE_MS}ms linear forwards`
            }}
          />
        )}
      </div>
      <style>{`@keyframes portalAlertCountdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }`}</style>

      {/* Scrollable Body */}
      <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 text-xs flex-1">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-[10px] font-black uppercase text-indigo-600 tracking-wide">Customer Details</div>
            <div className="font-black text-sm text-slate-900 dark:text-white">{order.customer?.name}</div>
            {order.customer?.gstin && (
              <div className="font-mono text-[10.5px] text-slate-500">GSTIN: {order.customer.gstin}</div>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
              {order.customer?.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" />{order.customer.phone}</span>}
              {order.customer?.email && <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" />{order.customer.email}</span>}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-[10px] font-black uppercase text-slate-500 tracking-wide inline-flex items-center gap-1">
              <MapPin className="w-3 h-3" /> Ship-To &amp; Bill-To
            </div>
            <div className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
              <strong>Ship:</strong> {order.deliveryAddress || order.customer?.address || 'Not specified'}
            </div>
            <div className="text-[10.5px] text-slate-500 leading-snug">
              <strong>Bill:</strong> {order.billToAddress || order.customer?.address || order.deliveryAddress || 'Same as Ship-To'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1">
            <div className="text-[10px] font-black uppercase text-amber-700 dark:text-amber-300 tracking-wide inline-flex items-center gap-1">
              <Clock className="w-3 h-3" /> Delivery Preference
            </div>
            <div className="text-[11px] text-slate-800 dark:text-slate-200 inline-flex items-center gap-1">
              <Calendar className="w-3 h-3 text-amber-600" />
              <strong>Date:</strong>{' '}
              {order.requestedDeliveryDate
                ? new Date(order.requestedDeliveryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                : 'Earliest possible'}
            </div>
            <div className="text-[11px] text-slate-800 dark:text-slate-200 flex items-center gap-1">
              <Truck className="w-3 h-3 text-amber-600" />
              <strong>Mode:</strong> {order.deliveryMode || 'Not specified'}
            </div>
            {order.customerNote && (
              <div className="text-[11px] text-amber-900 dark:text-amber-200 pt-0.5 flex items-start gap-1">
                <FileText className="w-3 h-3 shrink-0 mt-0.5" />
                <span>{order.customerNote}</span>
              </div>
            )}
          </div>
        </div>

        {/* Ordered Items Table */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-3 py-2 bg-slate-100/80 dark:bg-slate-800/60 flex items-center justify-between gap-2">
            <div className="font-black text-[11px] text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-indigo-600" />
              Ordered Products ({(order.items || []).length}) — Live Stock Check
            </div>
            <span className="text-[10px] text-slate-500">
              {isQuoteReq ? 'Set final price, delivery date & mode inside /sales/order' : 'Allocate qty & logistics inside /sales/order'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-[10px] uppercase text-slate-500 font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 text-left">Product</th>
                  <th className="px-2 py-2 text-center">Qty</th>
                  <th className="px-2 py-2 text-center">Stock Status</th>
                  <th className="px-2 py-2 text-right">Rate (₹)</th>
                  <th className="px-2 py-2 text-center">GST %</th>
                  <th className="px-2.5 py-2 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(order.items || []).map((it, idx) => {
                  const st = stockByProduct.get(it.productId);
                  const avail = st ? st.availableQty : Number(it.product?.currentStock ?? 0);
                  const qty = Number(it.quantity || 0);
                  const inStock = st ? st.inStock : avail >= qty;
                  const shortBy = st ? st.shortfall : Math.max(0, qty - avail);

                  return (
                    <tr key={it.id || idx} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-2.5 py-2 min-w-[160px]">
                        <div className="font-bold text-slate-900 dark:text-white">{it.productName}</div>
                        <div className="text-[10px] font-mono text-slate-400">{it.productCode || 'FP'} • {it.uomName}</div>
                      </td>
                      <td className="px-2 py-2 text-center font-mono font-bold">{qty}</td>
                      <td className="px-2 py-2 text-center whitespace-nowrap">
                        {inStock ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" /> In Stock ({avail})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300">
                            <AlertTriangle className="w-3 h-3" /> Avl {avail} • Short {shortBy}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono">{fmtINR(it.unitPrice)}</td>
                      <td className="px-2 py-2 text-center font-mono">{Number(it.gstRate ?? 0)}%</td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {fmtINR(it.lineTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Summary Totals */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
          <div><span className="text-[9.5px] font-sans text-slate-400 block">Taxable</span><strong>{fmtINR(order.subtotal)}</strong></div>
          <div><span className="text-[9.5px] font-sans text-slate-400 block">GST Total</span><strong>{fmtINR(order.gstAmount)}</strong></div>
          <div><span className="text-[9.5px] font-sans text-slate-400 block">Packing</span><strong>{fmtINR(order.packingCharges)}</strong></div>
          <div><span className="text-[9.5px] font-sans text-slate-400 block">Delivery</span><strong>{fmtINR(order.deliveryCharges)}</strong></div>
          <div><span className="text-[9.5px] font-sans font-bold text-indigo-600 block">Est. Grand Total</span><strong className="text-sm text-indigo-700 dark:text-indigo-300">{fmtINR(order.grandTotal)}</strong></div>
        </div>
      </div>

      {/* Footer Actions — Strictly matches orderType and routes through /sales/order */}
      <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={onSnooze4h} className="h-8 text-xs">
            Remind in 4h
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onNavigate('/customer-portal-admin')}
            className="h-8 text-xs"
          >
            <ExternalLink className="w-3.5 h-3.5 mr-1" /> All Store Orders
          </Button>
        </div>

        <Button
          size="sm"
          onClick={() => onNavigate(targetUrl)}
          className={`h-9 px-4 text-xs font-bold text-white ${
            isQuoteReq ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          {isQuoteReq ? (
            <>
              <Send className="w-3.5 h-3.5 mr-1" /> Convert to Quotation &amp; Send Quote
            </>
          ) : (
            <>Convert to Sale Order</>
          )}
          <ArrowRight className="w-3.5 h-3.5 ml-1" />
        </Button>
      </div>
    </div>
  );
}

export default function IncomingPortalOrderModal() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, token } = useAuthStore();
  const canView = Boolean(token && user && ALLOWED_ROLES.includes(user.role));
  const cookieName = useMemo(
    () => buildAlertCookieName('erp_portal_order_alert', user?.id),
    [user?.id]
  );

  // Scoped state entry avoids synchronous setState inside useEffect when switching users
  const [cookieEntry, setCookieEntry] = useState(() => ({
    name: cookieName,
    state: readCookieState(cookieName)
  }));
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [pausedByBrowse, setPausedByBrowse] = useState(false);

  const cookieState =
    cookieEntry.name === cookieName ? cookieEntry.state : readCookieState(cookieName);

  const { data } = useQuery({
    queryKey: ['cp-pending-alerts'],
    queryFn: () => api.get('/customer-portal/admin/pending-alerts').then((r) => r.data),
    enabled: canView,
    refetchInterval: 60000,
    refetchOnWindowFocus: true,
    staleTime: 15000
  });

  useEffect(() => {
    if (!canView) return undefined;
    const handler = () => queryClient.invalidateQueries({ queryKey: ['cp-pending-alerts'] });
    window.addEventListener('refresh-portal-alerts', handler);
    return () => window.removeEventListener('refresh-portal-alerts', handler);
  }, [canView, queryClient]);

  // Re-evaluate 4-hour unseen reminder even if the tab stays open without refresh
  useEffect(() => {
    if (!canView) return undefined;
    const id = setInterval(() => setTickNow(Date.now()), TICK_INTERVAL_MS);
    return () => clearInterval(id);
  }, [canView]);

  const pendingOrders = useMemo(() => {
    const raw = Array.isArray(data?.orders) ? data.orders : [];
    return [...raw].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  }, [data]);

  const alertDecision = useMemo(
    () =>
      resolvePendingNotificationAlert({
        items: pendingOrders,
        state: cookieState,
        now: tickNow,
        reminderMs: FOUR_HOURS_MS
      }),
    [pendingOrders, cookieState, tickNow]
  );

  const latestOrderId = alertDecision.latestItem?.id || '';
  const shouldShowModal = canView && pendingOrders.length > 0 && alertDecision.shouldShow;
  const isPaused = isHovered || pausedByBrowse;

  const handleAutoCloseSnooze = useCallback(() => {
    if (!latestOrderId) return;
    const nextState = markAlertShown(cookieName, latestOrderId, Date.now());
    setCookieEntry({ name: cookieName, state: nextState });
    setTickNow(Date.now());
    setActiveIndex(0);
    setPausedByBrowse(false);
    setIsHovered(false);
  }, [cookieName, latestOrderId]);

  const handleDismissSeen = useCallback(() => {
    const allIds = pendingOrders.map((o) => o.id);
    const nextState = markAlertsSeen(cookieName, allIds, Date.now());
    setCookieEntry({ name: cookieName, state: nextState });
    setTickNow(Date.now());
    setActiveIndex(0);
    setPausedByBrowse(false);
    setIsHovered(false);
  }, [cookieName, pendingOrders]);

  const handleNavigate = useCallback(
    (path) => {
      const allIds = pendingOrders.map((o) => o.id);
      const nextState = markAlertsSeen(cookieName, allIds, Date.now());
      setCookieEntry({ name: cookieName, state: nextState });
      setTickNow(Date.now());
      setActiveIndex(0);
      setPausedByBrowse(false);
      setIsHovered(false);
      navigate(path);
    },
    [cookieName, pendingOrders, navigate]
  );

  // Auto-close ERP customer-order caution modal after 3 seconds unless hovered or browsing
  useEffect(() => {
    if (!shouldShowModal || isPaused || !latestOrderId) return undefined;
    const timer = setTimeout(handleAutoCloseSnooze, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [shouldShowModal, isPaused, latestOrderId, handleAutoCloseSnooze]);

  // No floating bottom-left "Store Orders" pill; render nothing when dismissed or caught up
  if (!shouldShowModal) return null;

  const safeIndex = activeIndex % pendingOrders.length;
  const activeOrder = pendingOrders[safeIndex];

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleAutoCloseSnooze();
      }}
    >
      <OrderDetailsPopup
        key={activeOrder.id}
        order={activeOrder}
        totalCount={pendingOrders.length}
        currentIndex={safeIndex}
        isReminder={alertDecision.isReminder}
        isPaused={isPaused}
        progressKey={`${latestOrderId}-${isPaused ? 'paused' : 'run'}`}
        onPrev={() => {
          setPausedByBrowse(true);
          setActiveIndex((prev) => (prev - 1 + pendingOrders.length) % pendingOrders.length);
        }}
        onNext={() => {
          setPausedByBrowse(true);
          setActiveIndex((prev) => (prev + 1) % pendingOrders.length);
        }}
        onSnooze4h={handleAutoCloseSnooze}
        onDismissSeen={handleDismissSeen}
        onNavigate={handleNavigate}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      />
    </div>
  );
}
