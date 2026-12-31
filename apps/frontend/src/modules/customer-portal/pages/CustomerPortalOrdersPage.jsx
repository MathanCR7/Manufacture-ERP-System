import { useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Info,
  ShoppingBag,
  Calendar,
  Truck,
  Lock,
  CheckCircle2,
  CreditCard,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Package,
  Hash,
  Minimize2,
  LayoutGrid,
  List,
  ArrowRight,
  Clock,
  ShieldCheck,
  Factory,
  ExternalLink,
  MapPin,
  Phone,
  Globe,
  CalendarClock,
  Download,
  Search,
  X,
  FileText
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import OrderLifecycleTimeline from '../components/OrderLifecycleTimeline';
import CustomerPortalBillingBreakdown from '../components/CustomerPortalBillingBreakdown';
import {
  ORDER_STATUS_META,
  ACTIVE_TRACK_STATUSES,
  fmtINR,
  isOrderPaid,
  canPayOrder,
  getOrderStageRank,
  getOrderBillingBreakdown
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

const ORDERS_VIEW_STORAGE_KEY = 'cp_orders_view_mode';

function readInitialOrdersView() {
  try {
    return localStorage.getItem(ORDERS_VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function getCardAccent(status) {
  if (['DELIVERED', 'INVOICED'].includes(status)) {
    return {
      border: 'border-l-emerald-500',
      topBar: 'from-emerald-500 to-teal-400',
      miniBar: 'bg-emerald-500',
      icon: ShieldCheck,
      iconTone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
    };
  }
  if (status === 'COURIER_SCHEDULED') {
    return {
      border: 'border-l-cyan-500',
      topBar: 'from-cyan-500 to-sky-400',
      miniBar: 'bg-cyan-500',
      icon: CalendarClock,
      iconTone: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300'
    };
  }
  if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(status)) {
    return {
      border: 'border-l-sky-500',
      topBar: 'from-sky-500 to-cyan-400',
      miniBar: 'bg-sky-500',
      icon: Truck,
      iconTone: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300'
    };
  }
  if (status === 'ON_PRODUCTION') {
    return {
      border: 'border-l-orange-500',
      topBar: 'from-orange-500 to-amber-400',
      miniBar: 'bg-orange-500',
      icon: Factory,
      iconTone: 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-300'
    };
  }
  if (['WAITING_FOR_DISPATCH', 'ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(status)) {
    return {
      border: 'border-l-indigo-500',
      topBar: 'from-indigo-500 to-violet-400',
      miniBar: 'bg-indigo-500',
      icon: Package,
      iconTone: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300'
    };
  }
  return {
    border: 'border-l-[#35639B] dark:border-l-sky-400',
    topBar: 'from-[#2F588C] to-sky-400',
    miniBar: 'bg-[#2F588C] dark:bg-sky-400',
    icon: Clock,
    iconTone: 'bg-[#E8F0FA] text-[#1E3A5F] dark:bg-sky-950/60 dark:text-sky-300'
  };
}

function getStatusPillTone(status) {
  if (['DELIVERED', 'INVOICED'].includes(status)) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (status === 'COURIER_SCHEDULED') {
    return 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800';
  }
  if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(status)) {
    return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800';
  }
  if (status === 'ON_PRODUCTION') {
    return 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800';
  }
  if (status === 'WAITING_FOR_DISPATCH') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(status)) {
    return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800';
  }
  return 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/80';
}

function getWaitingMessage(status) {
  if (status === 'ORDER_PLACED' || status === 'REQUESTED') {
    return 'Waiting for team confirmation.';
  }
  if (status === 'ORDER_RECEIVED' || status === 'SALES_ORDER_RAISED') {
    return 'Order received. Checking stock and fulfillment schedule.';
  }
  if (status === 'WAITING_FOR_DISPATCH') {
    return 'Ready! Waiting for dispatch & carrier assignment.';
  }
  if (status === 'ON_PRODUCTION') {
    return 'Currently in production at our facility.';
  }
  if (status === 'COURIER_SCHEDULED') {
    return 'Courier assigned! Package is scheduled and will switch to Out for Delivery on the expected delivery date.';
  }
  if (status === 'OUT_FOR_DELIVERY' || status === 'DISPATCHED') {
    return 'Dispatched & out for delivery!';
  }
  if (status === 'DELIVERED' || status === 'INVOICED') {
    return 'Marked as delivered.';
  }
  return '';
}

function formatPlacedDate(dateValue, compact = false) {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(compact ? {} : { second: '2-digit' })
  });
}

function extractIsoYmd(dateValue) {
  if (!dateValue) return '';
  const s = String(dateValue).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDeliveryDate(dateValue) {
  if (!dateValue) return 'Scheduled by Team';
  const iso = extractIsoYmd(dateValue);
  const d = iso ? new Date(`${iso}T00:00:00`) : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return 'Scheduled by Team';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getOrderExpectedDateRaw(order) {
  return order?.shipmentTracking?.expectedDeliveryDate || order?.expectedDeliveryDate || order?.requestedDeliveryDate || null;
}

function getOrderDispatchMode(order) {
  return String(order?.deliveryMode || '').trim();
}

function getOrderTransporter(order) {
  return String(order?.shipmentTracking?.courierCompany || order?.transporterName || '').trim();
}

function MiniProgressDots({ status, miniBarClass }) {
  const rank = getOrderStageRank(status);
  return (
    <div className="flex items-center gap-1.5" aria-label={`Progress step ${rank} of 6`}>
      <div className="flex items-center gap-1 flex-1">
        {[1, 2, 3, 4, 5, 6].map((step) => (
          <span
            key={step}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              rank >= step ? miniBarClass : 'bg-slate-200 dark:bg-slate-700/80'
            }`}
          />
        ))}
      </div>
      <span className="text-[9.5px] font-mono font-bold text-slate-400 shrink-0">
        {rank}/6
      </span>
    </div>
  );
}

function OrderAccordionCard({
  order,
  mode,
  viewMode,
  isExpanded,
  isHighlighted,
  historyExpanded,
  copiedKey,
  cfProcessing,
  onToggleExpand,
  onToggleHistory,
  onCopy,
  onPay,
  onDownloadInvoice
}) {
  const st = ORDER_STATUS_META[order.status] || {
    label: order.status,
    shortLabel: order.status
  };
  const paid = isOrderPaid(order);
  const statusLabel =
    order.status === 'SALES_ORDER_RAISED' && paid ? 'Order Received' : st.label;
  const canPay = canPayOrder(order);
  const stockByProd = new Map(
    ((order.stockCheckMeta && order.stockCheckMeta.items) || []).map((s) => [s.productId, s])
  );
  const displayDeliveryDate = getOrderExpectedDateRaw(order);
  const statusEvents = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const billing = getOrderBillingBreakdown(order);
  const itemCount = (order.items || []).length;

  const courier = order.shipmentTracking || null;
  const trackingId = courier?.awbNumber || order.lrNo || order.orderNumber;
  const hasCarrierLr = Boolean(courier?.awbNumber || order.lrNo);
  const transportName = getOrderTransporter(order) || order.deliveryMode || 'To be assigned';
  const dispatchMode = getOrderDispatchMode(order);
  const safeTrackUrl =
    courier?.trackingUrl && /^https?:\/\//i.test(String(courier.trackingUrl).trim())
      ? String(courier.trackingUrl).trim()
      : null;
  const accent = getCardAccent(order.status);
  const StageIcon = accent.icon;
  const statusPillCls = getStatusPillTone(order.status);
  const isTrackMode = mode === 'track';
  const isGridClosed = !isTrackMode && viewMode === 'grid' && !isExpanded;
  const latestEvent = statusEvents.length > 0 ? statusEvents[statusEvents.length - 1] : null;

  return (
    <motion.div
      layout="position"
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={`group relative bg-white dark:bg-slate-900 rounded-2xl border shadow-2xs transition-all overflow-hidden ${
        isGridClosed
          ? 'hover:-translate-y-0.5 hover:shadow-lg hover:border-indigo-300/80 dark:hover:border-indigo-700/80'
          : `border-l-4 ${accent.border} hover:shadow-md`
      } ${
        !isTrackMode && viewMode === 'grid' && isExpanded ? 'md:col-span-2 xl:col-span-3' : ''
      } ${
        isHighlighted
          ? 'border-indigo-500 ring-2 ring-indigo-500/20'
          : 'border-slate-200/90 dark:border-slate-800'
      }`}
    >
      {/* Subtle Top Gradient Strip on Grid Cards */}
      {isGridClosed && (
        <div className={`h-1 w-full bg-gradient-to-r ${accent.topBar}`} />
      )}

      {/* Clickable Header */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        onClick={onToggleExpand}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleExpand();
          }
        }}
        className={`w-full text-left cursor-pointer select-none transition-colors ${
          isGridClosed
            ? 'p-3 flex flex-col justify-between gap-2 h-[calc(100%-4px)] hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
            : 'px-3 py-2 sm:px-3.5 sm:py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
        }`}
      >
        {isGridClosed ? (
          <>
            {/* Attractive Compact 3-Column Grid Card (Closed) */}
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7.5 h-7.5 rounded-lg flex items-center justify-center shrink-0 shadow-xs ${accent.iconTone}`}
                  >
                    <StageIcon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-mono font-black text-[11.5px] text-[#0F1E33] dark:text-white truncate">
                      {order.orderNumber}
                    </div>
                    <div className="text-[9.5px] font-semibold text-slate-400">
                      Customer Order · {itemCount} item{itemCount === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>
                <span
                  className="w-6 h-6 rounded-md bg-[#E8F0FA] group-hover:bg-indigo-100 dark:bg-slate-800 dark:group-hover:bg-indigo-950/60 text-[#1E3A5F] dark:text-sky-300 flex items-center justify-center shrink-0 transition-colors"
                  aria-hidden="true"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="flex items-center flex-wrap gap-1">
                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${statusPillCls}`}>
                  {statusLabel}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border inline-flex items-center gap-1 ${
                    paid
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/80'
                  }`}
                >
                  {paid && <CheckCircle2 className="w-2.5 h-2.5" />}
                  {paid ? 'Paid' : 'Unpaid'}
                </span>
              </div>

              <MiniProgressDots status={order.status} miniBarClass={accent.miniBar} />

              <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-500 dark:text-slate-400">
                <span className="truncate">Placed {formatPlacedDate(order.createdAt, true)}</span>
                {order.lrNo && (
                  <span className="font-mono text-[9px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 px-1.5 py-0.5 rounded shrink-0">
                    LR: {order.lrNo}
                  </span>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <div className="text-[8.5px] uppercase font-bold tracking-wider text-slate-400">
                  Total Payable
                </div>
                <div className="text-[15px] font-black font-mono text-[#0F1E33] dark:text-white leading-tight">
                  {fmtINR(order.grandTotal)}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 group-hover:bg-indigo-600 text-slate-700 group-hover:text-white dark:bg-slate-800 dark:text-slate-200 dark:group-hover:bg-indigo-600 text-[10px] font-bold inline-flex items-center gap-1 transition-colors shrink-0">
                Details <ArrowRight className="w-2.5 h-2.5" />
              </span>
            </div>
          </>
        ) : (
          <>
            {/* Wide Horizontal Bar (List View & Track Mode & Expanded Header) */}
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <div
                className={`w-7.5 h-7.5 rounded-lg hidden sm:flex items-center justify-center shrink-0 shadow-xs ${accent.iconTone}`}
              >
                <StageIcon className="w-3.5 h-3.5" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-[#E8F0FA] dark:bg-sky-950/60 text-[#1E3A5F] dark:text-sky-300 font-mono font-extrabold text-[10.5px]">
                    {order.orderNumber}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#EEF3F9] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-300 font-bold text-[9.5px]">
                    Customer Order
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${statusPillCls}`}>
                    {statusLabel}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border inline-flex items-center gap-1 ${
                      paid
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/80'
                    }`}
                  >
                    {paid && <CheckCircle2 className="w-2.5 h-2.5" />}
                    {paid ? 'Payment: Paid' : 'Payment: Unpaid'}
                  </span>
                </div>
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                  <span>Placed {formatPlacedDate(order.createdAt)}</span>
                  <span>· {itemCount} item{itemCount === 1 ? '' : 's'}</span>
                  {order.paymentChannel && <span>· Paid via {order.paymentChannel}</span>}
                  {order.lrNo && !isExpanded && (
                    <span className="font-mono font-semibold text-sky-700 dark:text-sky-300">
                      · AWB/LR: {order.lrNo}
                    </span>
                  )}
                  {(courier?.courierCompany || order.transporterName) && !isExpanded && (
                    <span className="font-semibold text-slate-600 dark:text-slate-300">
                      · {courier?.courierCompany || order.transporterName}
                    </span>
                  )}
                  {dispatchMode && !isExpanded && (
                    <span className="text-indigo-600 dark:text-indigo-300 font-semibold">
                      · {dispatchMode}
                    </span>
                  )}
                  {displayDeliveryDate && !isExpanded && (
                    <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                      · ETA {formatDeliveryDate(displayDeliveryDate)}
                    </span>
                  )}
                  {isTrackMode && !isExpanded && !order.lrNo && !courier?.awbNumber && (
                    <span className="text-sky-600 dark:text-sky-400 font-medium">
                      · Click to view Tracking ID &amp; Courier details
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3 shrink-0">
              {!isExpanded && (
                <div className="hidden lg:block w-22">
                  <MiniProgressDots status={order.status} miniBarClass={accent.miniBar} />
                </div>
              )}
              <div className="text-left sm:text-right">
                <div className="text-[8.5px] uppercase font-bold tracking-wider text-slate-400">
                  Total Payable
                </div>
                <div className="text-[15px] font-black font-mono text-[#0F1E33] dark:text-white leading-tight">
                  {fmtINR(order.grandTotal)}
                </div>
              </div>
              <span
                className="w-7 h-7 rounded-lg bg-[#E8F0FA] hover:bg-[#DCE7F7] dark:bg-slate-800 dark:hover:bg-slate-700 text-[#1E3A5F] dark:text-sky-300 flex items-center justify-center shrink-0 transition-colors"
                title={isExpanded ? 'Close details' : 'Open details'}
              >
                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Expanded Full Details */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            key="expanded-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-slate-100 dark:border-slate-800"
          >
            <div className="p-2.5 sm:p-3 space-y-2.5 bg-slate-50/40 dark:bg-slate-950/30">
              {/* Full Courier & Shipment Tracking Details Card (all 13 courier fields, customer-safe) */}
              {courier && (
                <div className="rounded-xl border border-cyan-200 dark:border-cyan-800/80 bg-gradient-to-br from-cyan-50/85 via-sky-50/60 to-indigo-50/40 dark:from-cyan-950/35 dark:via-sky-950/25 dark:to-indigo-950/20 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <Truck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                          Courier / Transporter &amp; Live Tracking
                        </div>
                        <div className="text-[13px] font-black text-[#0F1E33] dark:text-white truncate">
                          {courier.courierCompany || order.transporterName}
                        </div>
                      </div>
                    </div>

                    {safeTrackUrl && (
                      <a
                        href={safeTrackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="h-8 px-3 rounded-lg bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 hover:from-cyan-700 hover:to-indigo-700 text-white text-[10.5px] font-bold inline-flex items-center gap-1.5 shadow-xs transition-all shrink-0"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Track on {courier.courierCompany}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 text-[11px]">
                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400">
                          AWB / Docket / LR No.
                        </div>
                        <div className="font-mono font-black text-[#0F1E33] dark:text-white truncate mt-0.5">
                          {courier.awbNumber || order.lrNo || '—'}
                        </div>
                      </div>
                      {(courier.awbNumber || order.lrNo) && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCopy(courier.awbNumber || order.lrNo, `${order.id}-awb`);
                          }}
                          className="p-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-cyan-50 dark:hover:bg-cyan-950/50 text-slate-500 cursor-pointer shrink-0"
                          title="Copy AWB / LR Number"
                        >
                          {copiedKey === `${order.id}-awb` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>

                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400">
                          Customer Order ID
                        </div>
                        <div className="font-mono font-black text-indigo-600 dark:text-indigo-400 truncate mt-0.5">
                          {order.orderNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopy(order.orderNumber, `${order.id}-ord`);
                        }}
                        className="p-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-500 cursor-pointer shrink-0"
                        title="Copy Customer Order ID"
                      >
                        {copiedKey === `${order.id}-ord` ? (
                          <Check className="w-3 h-3 text-emerald-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>

                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                      <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                        <Truck className="w-2.5 h-2.5" /> Mode of Dispatch
                      </div>
                      <div className="font-bold text-[#0F1E33] dark:text-white truncate mt-0.5">
                        {dispatchMode || 'Road Transport'}
                      </div>
                    </div>

                    <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                      <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                        <Calendar className="w-2.5 h-2.5" /> Expected Delivery
                      </div>
                      <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        {courier.expectedDeliveryDate || order.expectedDeliveryDate
                          ? formatDeliveryDate(courier.expectedDeliveryDate || order.expectedDeliveryDate)
                          : 'To be updated'}
                      </div>
                    </div>

                    {order.vehicleNo && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Truck className="w-2.5 h-2.5" /> Vehicle No.
                        </div>
                        <div className="font-mono font-bold text-[#0F1E33] dark:text-white truncate mt-0.5">
                          {order.vehicleNo}
                        </div>
                      </div>
                    )}

                    {order.ewayBillNo && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <FileText className="w-2.5 h-2.5" /> e-Way Bill No.
                        </div>
                        <div className="font-mono font-bold text-[#0F1E33] dark:text-white truncate mt-0.5">
                          {order.ewayBillNo}
                        </div>
                      </div>
                    )}

                    {courier.consignmentId && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[8.5px] font-bold uppercase text-slate-400">
                            Shipment / Consignment ID
                          </div>
                          <div className="font-mono font-bold text-[#0F1E33] dark:text-white truncate mt-0.5">
                            {courier.consignmentId}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCopy(courier.consignmentId, `${order.id}-cn`);
                          }}
                          className="p-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-cyan-50 dark:hover:bg-cyan-950/50 text-slate-500 cursor-pointer shrink-0"
                          title="Copy Consignment ID"
                        >
                          {copiedKey === `${order.id}-cn` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}

                    {courier.dispatchDate && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Calendar className="w-2.5 h-2.5" /> Dispatch Date
                        </div>
                        <div className="font-mono font-bold text-[#0F1E33] dark:text-white mt-0.5">
                          {formatDeliveryDate(courier.dispatchDate)}
                        </div>
                      </div>
                    )}

                    {courier.destinationPincode && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <MapPin className="w-2.5 h-2.5" /> Destination Pincode
                        </div>
                        <div className="font-mono font-bold text-[#0F1E33] dark:text-white mt-0.5">
                          {courier.destinationPincode}
                        </div>
                      </div>
                    )}

                    {courier.customerMobile && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Phone className="w-2.5 h-2.5" /> Customer Mobile
                        </div>
                        <div className="font-mono font-bold text-[#0F1E33] dark:text-white mt-0.5">
                          {courier.customerMobile}
                        </div>
                      </div>
                    )}

                    {safeTrackUrl && (
                      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5 sm:col-span-2 lg:col-span-2">
                        <div className="text-[8.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Globe className="w-2.5 h-2.5" /> Tracking Website URL
                        </div>
                        <a
                          href={safeTrackUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono text-[10.5px] font-bold text-sky-600 dark:text-sky-400 hover:underline break-all mt-0.5 inline-flex items-center gap-1"
                        >
                          <span>{safeTrackUrl}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </div>
                    )}
                  </div>

                  {courier.notes && (
                    <div className="text-[10.5px] text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
                      <strong>Dispatch Note:</strong> {courier.notes}
                    </div>
                  )}
                </div>
              )}

              {/* Tracking ID & Transport Name Highlights */}
              {!courier && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-sky-900/70 px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[9.5px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center gap-1">
                      <Hash className="w-3 h-3" /> Tracking ID {hasCarrierLr ? '(LR No)' : '(Order ID)'}
                    </div>
                    <div className="font-mono font-black text-xs sm:text-[13px] text-[#0F1E33] dark:text-white truncate mt-0.5">
                      {trackingId}
                    </div>
                    {!hasCarrierLr && (
                      <div className="text-[9.5px] text-slate-400">
                        Carrier LR will appear on dispatch
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopy(trackingId, `${order.id}-trk`);
                    }}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-slate-500 hover:text-sky-700 dark:text-slate-300 cursor-pointer shrink-0"
                    title="Copy Tracking ID"
                    aria-label="Copy Tracking ID"
                  >
                    {copiedKey === `${order.id}-trk` ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="rounded-xl bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-sky-900/70 px-3 py-2.5">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center gap-1">
                    <Truck className="w-3 h-3" /> Transport Name
                  </div>
                  <div className="font-extrabold text-xs sm:text-[13px] text-[#0F1E33] dark:text-white truncate mt-0.5">
                    {transportName}
                  </div>
                  {order.vehicleNo && (
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      Vehicle: {order.vehicleNo}
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2.5">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3 h-3" /> Delivery Date
                  </div>
                  <div className="font-bold font-mono text-xs sm:text-[13px] text-[#0F1E33] dark:text-white mt-0.5">
                    {formatDeliveryDate(displayDeliveryDate)}
                  </div>
                </div>

                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2.5">
                  <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <Package className="w-3 h-3" /> Mode &amp; Dispatch Ref
                  </div>
                  <div className="font-bold text-xs sm:text-[13px] text-[#0F1E33] dark:text-white truncate mt-0.5">
                    {order.deliveryMode || 'Assigned on Dispatch'}
                  </div>
                  {(order.allocatedLotNo || order.ewayBillNo) && (
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {[
                        order.allocatedLotNo ? `Lot: ${order.allocatedLotNo}` : '',
                        order.ewayBillNo ? `EWB: ${order.ewayBillNo}` : ''
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              </div>
              )}

              {/* Tracking History Panel (5 circular icons + respective date & time underneath) */}
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                <button
                  type="button"
                  onClick={onToggleHistory}
                  className="w-full flex items-center gap-1.5 text-left text-[12px] font-extrabold text-[#0F1E33] dark:text-white cursor-pointer"
                >
                  {historyExpanded ? (
                    <ChevronDown className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                  ) : (
                    <ChevronUp className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                  )}
                  <span>
                    Tracking History ({Math.max(1, statusEvents.length)} update
                    {Math.max(1, statusEvents.length) === 1 ? '' : 's'})
                  </span>
                </button>

                {historyExpanded && (
                  <div className="space-y-3 pt-1">
                    <OrderLifecycleTimeline order={order} variant="full" />

                    <div className="space-y-1.5 text-[11.5px] pt-1 border-t border-slate-100 dark:border-slate-800">
                      {statusEvents.length > 0 ? (
                        statusEvents.map((ev, idx) => (
                          <div key={`${ev.label}-${idx}`} className="flex items-start gap-2">
                            <span
                              className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                                idx === statusEvents.length - 1
                                  ? 'bg-[#0F1E33] dark:bg-sky-400'
                                  : 'bg-slate-300 dark:bg-slate-600'
                              }`}
                            />
                            <div className="text-slate-700 dark:text-slate-200 leading-snug">
                              <strong className="text-[#0F1E33] dark:text-white">{ev.label}</strong>
                              {ev.at ? `, ${formatPlacedDate(ev.at)}` : ''}.{' '}
                              <span className="text-slate-500 dark:text-slate-400">
                                {ev.detail || (idx === statusEvents.length - 1 ? getWaitingMessage(order.status) : '')}
                              </span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="flex items-start gap-2">
                          <span className="w-2 h-2 rounded-full mt-1.5 shrink-0 bg-[#0F1E33] dark:bg-sky-400" />
                          <div className="text-slate-700 dark:text-slate-200 leading-snug">
                            <strong className="text-[#0F1E33] dark:text-white">
                              {latestEvent?.label || statusLabel}
                            </strong>
                            , {formatPlacedDate(order.createdAt)}.{' '}
                            <span className="text-slate-500 dark:text-slate-400">
                              {getWaitingMessage(order.status)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Delivery date: <strong className="text-slate-700 dark:text-slate-200">{formatDeliveryDate(displayDeliveryDate)}</strong>
                      {' · '}
                      Mode of delivery: <strong className="text-slate-700 dark:text-slate-200">{order.deliveryMode || 'Assigned on Dispatch'}</strong>
                      {order.transporterName ? (
                        <>
                          {' · '}
                          Transport: <strong className="text-slate-700 dark:text-slate-200">{order.transporterName}</strong>
                        </>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>

              {/* Side-by-Side Items + Billing Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
                <div className="lg:col-span-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
                  <div className="text-[12px] font-extrabold text-[#0F1E33] dark:text-white pb-2">
                    Items ({itemCount})
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {itemCount === 0 ? (
                      <div className="py-4 text-center text-slate-400 text-[11px]">
                        Summary order record
                      </div>
                    ) : (
                      (order.items || []).map((it) => {
                        const stk = stockByProd.get(it.productId);
                        return (
                          <div
                            key={it.id}
                            className="py-2.5 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-[12px] text-[#0F1E33] dark:text-white truncate">
                                  {it.productName}
                                </span>
                                {stk && (
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold ${
                                      stk.inStock
                                        ? 'bg-[#E8F0FA] text-[#1E3A5F] dark:bg-sky-950/60 dark:text-sky-300'
                                        : 'bg-orange-50 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                                    }`}
                                  >
                                    {stk.inStock ? 'Ready to Dispatch' : 'On Production'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                {it.quantity} {it.uomName} × {fmtINR(it.unitPrice)} · GST {Number(it.gstRate)}%
                              </div>
                            </div>
                            <div className="font-mono font-extrabold text-[12px] text-[#0F1E33] dark:text-white shrink-0">
                              {fmtINR(it.lineTotal)}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="lg:col-span-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
                  <div className="text-[12px] font-extrabold text-[#0F1E33] dark:text-white pb-2">
                    Billing Breakdown
                  </div>
                  <CustomerPortalBillingBreakdown
                    breakdown={billing}
                    compact
                    showCurrencySuffix
                    labelGrandTotal="Grand Total"
                  />
                </div>
              </div>

              {order.adminQuotationNote && (
                <div className="px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-[11px]">
                  <strong>Note:</strong> {order.adminQuotationNote}
                </div>
              )}

              {/* Bottom Status / Actions Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  {!canPay && !paid && (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>{getWaitingMessage(order.status)}</span>
                    </>
                  )}
                  {paid && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Paid ({fmtINR(order.paidAmount)})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {paid && order.source !== 'ERP' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onDownloadInvoice && onDownloadInvoice(order)}
                      className="h-8 px-3 text-[11px] rounded-lg border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 font-bold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 mr-1" /> Payment Invoice (PDF)
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onToggleExpand}
                    className="h-8 px-3 text-[11px] rounded-lg cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5 mr-1" /> Close
                  </Button>
                  {canPay && onPay && (
                    <Button
                      size="sm"
                      disabled={cfProcessing}
                      onClick={() => onPay(order)}
                      className="h-8 px-3.5 text-[11px] bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-lg cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5 mr-1" /> Pay {fmtINR(order.grandTotal)}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/**
 * Customer Orders (Grid + List switcher, collapsible full details) & Track Package (active non-delivered only).
 * Displays strictly the unique Customer Order ID (CP<CC><FY4><MM><SEQ4>) — never internal SO or Invoice numbers.
 */
export default function CustomerPortalOrdersPage({ mode = 'orders' }) {
  const {
    myOrders,
    ordersLoading,
    highlightedOrderId,
    setHighlightedOrderId,
    cfProcessing,
    allowedPaymentModes = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'],
    openCashfreeCheckout,
    downloadPaymentInvoicePdf,
    navigateToView
  } = useCustomerPortal();

  const [statusFilter, setStatusFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState(readInitialOrdersView);
  const [expandedMap, setExpandedMap] = useState({});
  const [historyMap, setHistoryMap] = useState({});
  const [copiedKey, setCopiedKey] = useState(null);
  // Track Package dedicated search & filter state
  const [trackSearch, setTrackSearch] = useState('');
  const [trackModeFilter, setTrackModeFilter] = useState('ALL');
  const [trackEtaDate, setTrackEtaDate] = useState('');

  const isTrackMode = mode === 'track';

  // Strictly undelivered active shipments only (delivered/invoiced/cancelled never appear on Track Package)
  const undeliveredOrders = useMemo(
    () =>
      myOrders.filter(
        (o) => ACTIVE_TRACK_STATUSES.includes(o.status) && !o.deliveredAt
      ),
    [myOrders]
  );

  const trackDispatchModes = useMemo(() => {
    const set = new Set();
    undeliveredOrders.forEach((o) => {
      const m = getOrderDispatchMode(o);
      if (m) set.add(m);
    });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [undeliveredOrders]);

  const trackStats = useMemo(() => {
    let onProd = 0;
    let courierAssigned = 0;
    let outForDelivery = 0;
    undeliveredOrders.forEach((o) => {
      if (o.status === 'ON_PRODUCTION') onProd += 1;
      else if (o.status === 'COURIER_SCHEDULED') courierAssigned += 1;
      else if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(o.status)) outForDelivery += 1;
    });
    return { total: undeliveredOrders.length, onProd, courierAssigned, outForDelivery };
  }, [undeliveredOrders]);

  const hasTrackFilters = Boolean(trackSearch.trim() || trackModeFilter !== 'ALL' || trackEtaDate || statusFilter !== 'ALL');
  const clearTrackFilters = useCallback(() => {
    setTrackSearch('');
    setTrackModeFilter('ALL');
    setTrackEtaDate('');
    setStatusFilter('ALL');
  }, []);

  const handleSetViewMode = useCallback((nextMode) => {
    setViewMode(nextMode);
    try {
      localStorage.setItem(ORDERS_VIEW_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const summaryStats = useMemo(() => {
    let activeCount = 0;
    let deliveredCount = 0;
    let unpaidAmount = 0;
    myOrders.forEach((o) => {
      if (ACTIVE_TRACK_STATUSES.includes(o.status)) activeCount += 1;
      if (['DELIVERED', 'INVOICED'].includes(o.status)) deliveredCount += 1;
      if (!isOrderPaid(o) && !['CANCELLED', 'QUOTATION_REJECTED'].includes(o.status)) {
        unpaidAmount += Math.max(0, Number(o.grandTotal || 0) - Number(o.paidAmount || 0));
      }
    });
    return { total: myOrders.length, activeCount, deliveredCount, unpaidAmount };
  }, [myOrders]);

  const statusFilterCounts = useMemo(() => {
    const sourceList = isTrackMode ? undeliveredOrders : myOrders;
    const counts = {
      ALL: sourceList.length,
      PLACED: 0,
      ON_PRODUCTION: 0,
      WAITING: 0,
      COURIER_SCHEDULED: 0,
      OUT_FOR_DELIVERY: 0,
      DELIVERED: 0
    };
    sourceList.forEach((o) => {
      const s = o.status;
      if (['ORDER_PLACED', 'REQUESTED'].includes(s)) counts.PLACED += 1;
      else if (s === 'ON_PRODUCTION') counts.ON_PRODUCTION += 1;
      else if (['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'SALES_ORDER_RAISED'].includes(s)) {
        counts.WAITING += 1;
      } else if (s === 'COURIER_SCHEDULED') counts.COURIER_SCHEDULED += 1;
      else if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) counts.OUT_FOR_DELIVERY += 1;
      else if (['DELIVERED', 'INVOICED'].includes(s)) counts.DELIVERED += 1;
    });
    return counts;
  }, [myOrders, undeliveredOrders, isTrackMode]);

  const filteredMyOrders = useMemo(() => {
    let list = isTrackMode ? undeliveredOrders : myOrders;

    if (statusFilter === 'PLACED') {
      list = list.filter((o) => ['ORDER_PLACED', 'REQUESTED'].includes(o.status));
    } else if (statusFilter === 'ON_PRODUCTION') {
      list = list.filter((o) => o.status === 'ON_PRODUCTION');
    } else if (statusFilter === 'WAITING') {
      list = list.filter((o) =>
        ['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'SALES_ORDER_RAISED'].includes(o.status)
      );
    } else if (statusFilter === 'COURIER_SCHEDULED') {
      list = list.filter((o) => o.status === 'COURIER_SCHEDULED');
    } else if (statusFilter === 'OUT_FOR_DELIVERY') {
      list = list.filter((o) => ['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(o.status));
    } else if (!isTrackMode && statusFilter === 'DELIVERED') {
      list = list.filter((o) => ['DELIVERED', 'INVOICED'].includes(o.status));
    }

    if (isTrackMode) {
      if (trackModeFilter !== 'ALL') {
        list = list.filter((o) => getOrderDispatchMode(o).toLowerCase() === trackModeFilter.toLowerCase());
      }
      if (trackEtaDate) {
        list = list.filter((o) => extractIsoYmd(getOrderExpectedDateRaw(o)) === trackEtaDate);
      }
      const q = trackSearch.trim().toLowerCase();
      if (q) {
        list = list.filter((o) => {
          const c = o.shipmentTracking || {};
          const rawEta = getOrderExpectedDateRaw(o);
          const isoEta = extractIsoYmd(rawEta);
          const dmyEta = isoEta ? `${isoEta.slice(8, 10)}-${isoEta.slice(5, 7)}-${isoEta.slice(0, 4)}` : '';
          const prettyEta = rawEta ? formatDeliveryDate(rawEta) : '';
          const rawDisp = c.dispatchDate;
          const isoDisp = extractIsoYmd(rawDisp);
          const dmyDisp = isoDisp ? `${isoDisp.slice(8, 10)}-${isoDisp.slice(5, 7)}-${isoDisp.slice(0, 4)}` : '';
          const haystack = [
            o.orderNumber,
            c.courierCompany,
            o.transporterName,
            c.awbNumber,
            o.lrNo,
            c.consignmentId,
            o.deliveryMode,
            o.vehicleNo,
            o.ewayBillNo,
            c.destinationPincode,
            c.customerMobile,
            c.notes,
            o.allocatedLotNo,
            isoEta,
            dmyEta,
            prettyEta,
            isoDisp,
            dmyDisp
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return haystack.includes(q);
        });
      }
    }

    return list;
  }, [myOrders, undeliveredOrders, statusFilter, isTrackMode, trackModeFilter, trackEtaDate, trackSearch]);

  const isOrderExpanded = useCallback(
    (orderId) =>
      Object.prototype.hasOwnProperty.call(expandedMap, orderId)
        ? Boolean(expandedMap[orderId])
        : highlightedOrderId === orderId,
    [expandedMap, highlightedOrderId]
  );

  const toggleOrder = useCallback(
    (orderId) => {
      setExpandedMap((prev) => {
        const current = Object.prototype.hasOwnProperty.call(prev, orderId)
          ? Boolean(prev[orderId])
          : highlightedOrderId === orderId;
        return { ...prev, [orderId]: !current };
      });
    },
    [highlightedOrderId]
  );

  const toggleHistory = useCallback((orderId) => {
    setHistoryMap((prev) => ({
      ...prev,
      [orderId]: Object.prototype.hasOwnProperty.call(prev, orderId) ? !prev[orderId] : false
    }));
  }, []);

  const hasAnyExpanded = useMemo(
    () => filteredMyOrders.some((o) => isOrderExpanded(o.id)),
    [filteredMyOrders, isOrderExpanded]
  );

  const handleCollapseAll = useCallback(() => {
    const next = {};
    filteredMyOrders.forEach((o) => {
      next[o.id] = false;
    });
    setExpandedMap(next);
  }, [filteredMyOrders]);

  const handleCopy = useCallback(async (text, key) => {
    try {
      await navigator.clipboard.writeText(String(text || ''));
    } catch {
      // ignore clipboard errors on non-HTTPS contexts
    }
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }, []);

  return (
    <div className="flex-1 w-full space-y-2.5">
      {highlightedOrderId && (
        <div className="px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between text-[10.5px] text-[#2F588C] dark:text-sky-300">
          <span>Showing selected order from search</span>
          <button
            type="button"
            onClick={() => setHighlightedOrderId(null)}
            className="font-bold hover:underline cursor-pointer"
          >
            Clear highlight
          </button>
        </div>
      )}

      {/* Compact Live KPI Strip (My Orders only) */}
      {!isTrackMode && !ordersLoading && myOrders.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {[
            {
              label: 'Total Orders',
              value: summaryStats.total,
              sub: 'All recorded orders',
              tone: 'from-indigo-500 to-violet-500',
              icon: ShoppingBag
            },
            {
              label: 'Active / In Progress',
              value: summaryStats.activeCount,
              sub: 'Not yet delivered',
              tone: 'from-sky-500 to-cyan-500',
              icon: Truck
            },
            {
              label: 'Delivered',
              value: summaryStats.deliveredCount,
              sub: 'Completed shipments',
              tone: 'from-emerald-500 to-teal-500',
              icon: ShieldCheck
            },
            {
              label: 'Unpaid Balance',
              value: fmtINR(summaryStats.unpaidAmount),
              sub: 'Pending settlement',
              tone: 'from-amber-500 to-orange-500',
              icon: CreditCard
            }
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 px-3 py-2 shadow-2xs flex items-center gap-2.5"
              >
                <div
                  className={`w-7.5 h-7.5 rounded-lg bg-gradient-to-br ${kpi.tone} text-white flex items-center justify-center shrink-0 shadow-xs`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 truncate">
                    {kpi.label}
                  </div>
                  <div className="text-[15px] sm:text-base font-black font-mono text-[#0F1E33] dark:text-white truncate mt-0.5">
                    {kpi.value}
                  </div>
                  <div className="text-[9px] text-slate-400 truncate">{kpi.sub}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Track Package Live KPI Strip & Search Toolbar (undelivered only) */}
      {isTrackMode && !ordersLoading && undeliveredOrders.length > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {[
              { label: 'Undelivered Orders', value: trackStats.total, sub: 'Active tracking only', tone: 'from-sky-500 to-indigo-500', icon: Package },
              { label: 'On Production', value: trackStats.onProd, sub: 'Being prepared', tone: 'from-orange-500 to-amber-500', icon: Factory },
              { label: 'Courier Assigned', value: trackStats.courierAssigned, sub: 'Awaiting delivery date', tone: 'from-cyan-500 to-sky-500', icon: CalendarClock },
              { label: 'Out for Delivery', value: trackStats.outForDelivery, sub: 'In transit to you', tone: 'from-emerald-500 to-teal-500', icon: Truck }
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 px-3 py-2 shadow-2xs flex items-center gap-2.5"
                >
                  <div className={`w-7.5 h-7.5 rounded-lg bg-gradient-to-br ${kpi.tone} text-white flex items-center justify-center shrink-0 shadow-xs`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 truncate">
                      {kpi.label}
                    </div>
                    <div className="text-[15px] sm:text-base font-black font-mono text-[#0F1E33] dark:text-white truncate mt-0.5">
                      {kpi.value}
                    </div>
                    <div className="text-[9px] text-slate-400 truncate">{kpi.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 p-2.5 shadow-2xs space-y-2">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
              <div className="relative md:col-span-6">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10" />
                <input
                  type="text"
                  value={trackSearch}
                  onChange={(e) => setTrackSearch(e.target.value)}
                  placeholder="Search Order ID (CP…), Transporter, AWB/LR, Vehicle, e-Way Bill, Mode, Pincode, Mobile, or Date..."
                  aria-label="Search undelivered shipments"
                  className="w-full h-8 pl-8 pr-8 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-sky-500 transition-colors"
                />
                {trackSearch && (
                  <button
                    type="button"
                    onClick={() => setTrackSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Clear tracking search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="md:col-span-3">
                <select
                  value={trackModeFilter}
                  onChange={(e) => setTrackModeFilter(e.target.value)}
                  aria-label="Filter by mode of dispatch"
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 outline-none focus:border-sky-500"
                >
                  <option value="ALL">All dispatch modes</option>
                  {trackDispatchModes.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3 flex items-center gap-1.5">
                <input
                  type="date"
                  value={trackEtaDate}
                  onChange={(e) => setTrackEtaDate(e.target.value)}
                  title="Filter by Expected Delivery Date"
                  aria-label="Filter by expected delivery date"
                  className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-200 outline-none focus:border-sky-500"
                />
                {hasTrackFilters && (
                  <button
                    type="button"
                    onClick={clearTrackFilters}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-600 dark:hover:bg-rose-950/40 text-[10.5px] font-bold text-slate-600 dark:text-slate-300 shrink-0 cursor-pointer transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center flex-wrap gap-1">
                {[
                  { id: 'ALL', label: 'All Active', count: statusFilterCounts.ALL },
                  { id: 'PLACED', label: 'Order Placed', count: statusFilterCounts.PLACED },
                  { id: 'ON_PRODUCTION', label: 'On Production', count: statusFilterCounts.ON_PRODUCTION },
                  { id: 'WAITING', label: 'Waiting Dispatch', count: statusFilterCounts.WAITING },
                  { id: 'COURIER_SCHEDULED', label: 'Courier Assigned', count: statusFilterCounts.COURIER_SCHEDULED },
                  { id: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', count: statusFilterCounts.OUT_FOR_DELIVERY }
                ].map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`h-6.5 px-2.5 rounded-full text-[9.5px] font-bold border inline-flex items-center gap-1 transition-all cursor-pointer ${
                        active
                          ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`px-1 py-0.2 rounded-full text-[8.5px] font-mono leading-none ${
                          active ? 'bg-white/20 text-white' : 'bg-slate-200/80 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 ml-auto">
                Showing <strong className="text-slate-900 dark:text-white">{filteredMyOrders.length}</strong> of {undeliveredOrders.length} undelivered
              </span>
            </div>
          </div>
        </>
      )}

      {/* Info Banner */}
      <div className="px-3 py-1.5 rounded-lg bg-emerald-50/90 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 flex flex-wrap items-center justify-between gap-2 text-[10px] text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
          <span>
            {isTrackMode ? (
              <>
                Showing <strong>active (not yet delivered)</strong> packages only (
                <strong>{filteredMyOrders.length}</strong>). Click any order to view{' '}
                <strong>Tracking ID</strong>, <strong>Transport Name</strong>, and live stage timestamps.
              </>
            ) : (
              <>
                Switch between <strong>Grid</strong> and <strong>List</strong> views anytime. Click
                any order to open or close full tracking, items &amp; billing details.
              </>
            )}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {hasAnyExpanded && (
            <button
              type="button"
              onClick={handleCollapseAll}
              className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9.5px] font-bold text-slate-600 dark:text-slate-300 hover:border-indigo-400 inline-flex items-center gap-1 cursor-pointer"
            >
              <Minimize2 className="w-2.5 h-2.5" /> Close All
            </button>
          )}
          <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
            Auto-refreshes every 30s
          </span>
        </div>
      </div>

      {/* Status Filter Pills + Attractive Grid / List Switcher (My Orders) */}
      {!isTrackMode && !ordersLoading && myOrders.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center flex-wrap gap-1.5">
            {[
              { id: 'ALL', label: 'All Orders', count: statusFilterCounts.ALL },
              { id: 'PLACED', label: 'Order Placed', count: statusFilterCounts.PLACED },
              { id: 'ON_PRODUCTION', label: 'On Production', count: statusFilterCounts.ON_PRODUCTION },
              { id: 'WAITING', label: 'Waiting Dispatch', count: statusFilterCounts.WAITING },
              { id: 'COURIER_SCHEDULED', label: 'Courier Assigned', count: statusFilterCounts.COURIER_SCHEDULED },
              { id: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', count: statusFilterCounts.OUT_FOR_DELIVERY },
              { id: 'DELIVERED', label: 'Delivered', count: statusFilterCounts.DELIVERED }
            ].map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`h-7 px-2.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 transition-all cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-mono leading-none ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Animated Grid / List Toggle */}
          <div
            className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xs self-start sm:self-auto shrink-0"
            role="group"
            aria-label="Order layout view switcher"
          >
            {[
              { id: 'grid', label: 'Grid', icon: LayoutGrid },
              { id: 'list', label: 'List', icon: List }
            ].map((opt) => {
              const Icon = opt.icon;
              const active = viewMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSetViewMode(opt.id)}
                  aria-pressed={active}
                  className={`relative h-7 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="ordersViewModePill"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 shadow-xs"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {ordersLoading ? (
        <div className="p-10 text-center text-slate-400 text-xs">Loading your orders...</div>
      ) : filteredMyOrders.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
          <ShoppingBag className="w-8 h-8 mx-auto text-slate-300" />
          <p className="font-bold text-xs text-slate-600 dark:text-slate-300">
            {myOrders.length === 0
              ? 'No orders placed yet'
              : isTrackMode
                ? 'All caught up — no pending or in-transit packages!'
                : 'No orders match this status'}
          </p>
          {myOrders.length === 0 ? (
            <Button
              size="sm"
              onClick={() => navigateToView('add_order')}
              className="h-8 text-[11px] bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
            >
              Order Products
            </Button>
          ) : isTrackMode ? (
            hasTrackFilters ? (
              <Button
                size="sm"
                variant="outline"
                onClick={clearTrackFilters}
                className="h-7.5 text-[10.5px] cursor-pointer"
              >
                Clear Search &amp; Filters
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigateToView('orders')}
                className="h-7.5 text-[10.5px] cursor-pointer"
              >
                View Delivered Orders
              </Button>
            )
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setStatusFilter('ALL')}
              className="h-8 text-[11px] cursor-pointer"
            >
              Show All Orders
            </Button>
          )}
        </div>
      ) : (
        <div
          className={
            isTrackMode || viewMode === 'list'
              ? 'space-y-2'
              : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 items-stretch'
          }
        >
          {filteredMyOrders.map((order) => (
            <OrderAccordionCard
              key={order.id}
              order={order}
              mode={mode}
              viewMode={viewMode}
              isExpanded={isOrderExpanded(order.id)}
              isHighlighted={highlightedOrderId === order.id}
              historyExpanded={
                Object.prototype.hasOwnProperty.call(historyMap, order.id)
                  ? Boolean(historyMap[order.id])
                  : true
              }
              copiedKey={copiedKey}
              cfProcessing={cfProcessing}
              onToggleExpand={() => toggleOrder(order.id)}
              onToggleHistory={() => toggleHistory(order.id)}
              onCopy={handleCopy}
              onPay={allowedPaymentModes.includes('CASHFREE_ONLINE') ? openCashfreeCheckout : null}
              onDownloadInvoice={downloadPaymentInvoicePdf}
            />
          ))}
        </div>
      )}
    </div>
  );
}
