import { useState, useMemo } from 'react';
import {
  Info,
  ShoppingBag,
  Calendar,
  Truck,
  Lock,
  CheckCircle2,
  CreditCard,
  Package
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
  getOrderBillingBreakdown
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Customer Orders, Package Tracking & Billing Summary Page (Orders ONLY — no quotations).
 * Displays strictly the unique Customer Order ID (CP<CC><FY4><MM><SEQ4>) — never internal SO or Invoice numbers.
 */
export default function CustomerPortalOrdersPage({ mode = 'orders' }) {
  const {
    myOrders,
    ordersLoading,
    highlightedOrderId,
    setHighlightedOrderId,
    cfProcessing,
    openCashfreeCheckout,
    navigateToView
  } = useCustomerPortal();

  const [statusFilter, setStatusFilter] = useState('ALL');

  const statusFilterCounts = useMemo(() => {
    const counts = {
      ALL: myOrders.length,
      PLACED: 0,
      ON_PRODUCTION: 0,
      WAITING: 0,
      OUT_FOR_DELIVERY: 0,
      DELIVERED: 0
    };
    myOrders.forEach((o) => {
      const s = o.status;
      if (['ORDER_PLACED', 'REQUESTED'].includes(s)) counts.PLACED += 1;
      else if (s === 'ON_PRODUCTION') counts.ON_PRODUCTION += 1;
      else if (['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'SALES_ORDER_RAISED'].includes(s)) {
        counts.WAITING += 1;
      } else if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) counts.OUT_FOR_DELIVERY += 1;
      else if (['DELIVERED', 'INVOICED'].includes(s)) counts.DELIVERED += 1;
    });
    return counts;
  }, [myOrders]);

  const filteredMyOrders = useMemo(() => {
    if (mode === 'track') {
      return myOrders.filter((o) => ACTIVE_TRACK_STATUSES.includes(o.status));
    }
    if (statusFilter === 'ALL') return myOrders;
    if (statusFilter === 'PLACED') {
      return myOrders.filter((o) => ['ORDER_PLACED', 'REQUESTED'].includes(o.status));
    }
    if (statusFilter === 'ON_PRODUCTION') {
      return myOrders.filter((o) => o.status === 'ON_PRODUCTION');
    }
    if (statusFilter === 'WAITING') {
      return myOrders.filter((o) =>
        ['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'SALES_ORDER_RAISED'].includes(o.status)
      );
    }
    if (statusFilter === 'OUT_FOR_DELIVERY') {
      return myOrders.filter((o) => ['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(o.status));
    }
    if (statusFilter === 'DELIVERED') {
      return myOrders.filter((o) => ['DELIVERED', 'INVOICED'].includes(o.status));
    }
    return myOrders;
  }, [myOrders, statusFilter, mode]);

  return (
    <div className="flex-1 w-full space-y-3">
      {highlightedOrderId && (
        <div className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between text-[11px] text-[#2F588C] dark:text-sky-300">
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

      <div className="px-3 py-2 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-900 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
          <span>
            Track every package by your unique <strong>Customer Order ID</strong> from{' '}
            <strong>Order Placed</strong> → <strong>Order Received</strong> →{' '}
            <strong>Waiting Dispatch / On Production</strong> → <strong>Out for Delivery</strong> →{' '}
            <strong>Delivered</strong>.
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
          Auto-refreshes every 30s
        </span>
      </div>

      {/* Status Filter Pills */}
      {mode !== 'track' && !ordersLoading && myOrders.length > 0 && (
        <div className="flex items-center flex-wrap gap-1.5">
          {[
            { id: 'ALL', label: 'All Orders', count: statusFilterCounts.ALL },
            { id: 'PLACED', label: 'Order Placed', count: statusFilterCounts.PLACED },
            { id: 'ON_PRODUCTION', label: 'On Production', count: statusFilterCounts.ON_PRODUCTION },
            { id: 'WAITING', label: 'Waiting Dispatch', count: statusFilterCounts.WAITING },
            { id: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', count: statusFilterCounts.OUT_FOR_DELIVERY },
            { id: 'DELIVERED', label: 'Delivered', count: statusFilterCounts.DELIVERED }
          ].map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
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
            {myOrders.length === 0
              ? 'No orders placed yet'
              : mode === 'track'
                ? 'No packages currently in transit or production'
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
          ) : (
            mode !== 'track' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setStatusFilter('ALL')}
                className="h-8 text-[11px] cursor-pointer"
              >
                Show All Orders
              </Button>
            )
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMyOrders.map((order) => {
            const st = ORDER_STATUS_META[order.status] || {
              label: order.status,
              cls: 'bg-slate-100 text-slate-600'
            };
            const paid = isOrderPaid(order);
            const statusLabel =
              order.status === 'SALES_ORDER_RAISED' && paid ? 'Order Received' : st.label;
            const canPay = canPayOrder(order);
            const stockByProd = new Map(
              ((order.stockCheckMeta && order.stockCheckMeta.items) || []).map((s) => [s.productId, s])
            );
            const displayDeliveryDate = order.expectedDeliveryDate || order.requestedDeliveryDate;
            const statusEvents = Array.isArray(order.statusHistory) ? order.statusHistory : [];
            const billing = getOrderBillingBreakdown(order);

            return (
              <div
                key={order.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-4 shadow-2xs space-y-3 border ${
                  highlightedOrderId === order.id
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : 'border-slate-200/90 dark:border-slate-800'
                }`}
              >
                {/* Header: Customer Order ID ONLY (never internal SO/INV numbers) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-mono font-black text-xs text-indigo-700 dark:text-indigo-300">
                        <Package className="w-3 h-3 shrink-0" />
                        {order.orderNumber}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[9.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        Customer Order
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${st.cls}`}>
                        {statusLabel}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border ${
                          paid
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {paid ? 'PAID' : `PAYMENT: ${order.paymentStatus}`}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                      Placed {new Date(order.createdAt).toLocaleString('en-IN')}
                      {order.paymentChannel ? ` • Paid via ${order.paymentChannel}` : ''}
                    </p>
                  </div>

                  <div className="text-left sm:text-right font-mono">
                    <div className="text-[9.5px] uppercase text-slate-400 font-sans font-bold">
                      Total Payable
                    </div>
                    <div className="text-lg font-black text-slate-900 dark:text-white">
                      {fmtINR(order.grandTotal)}
                    </div>
                  </div>
                </div>

                {/* Live Package Tracking Timeline */}
                <OrderLifecycleTimeline order={order} variant="full" />

                {/* Delivery Date & Dispatch Info */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2.5 rounded-xl bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-900 text-[10.5px]">
                  <div>
                    <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 flex items-center gap-1">
                      <Calendar className="w-2.5 h-2.5" /> Delivery Date
                    </span>
                    <strong className="font-mono">
                      {displayDeliveryDate
                        ? new Date(displayDeliveryDate).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric'
                          })
                        : 'Scheduled by Team'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 flex items-center gap-1">
                      <Truck className="w-2.5 h-2.5" /> Mode of Delivery
                    </span>
                    <strong>{order.deliveryMode || 'Assigned on Dispatch'}</strong>
                  </div>
                  {(order.transporterName || order.vehicleNo) && (
                    <div>
                      <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                        Transporter / Vehicle
                      </span>
                      <strong className="font-mono">
                        {[order.transporterName, order.vehicleNo].filter(Boolean).join(' • ')}
                      </strong>
                    </div>
                  )}
                  {(order.lrNo || order.allocatedLotNo || order.ewayBillNo) && (
                    <div>
                      <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 block">
                        LR / Lot / e-Way
                      </span>
                      <strong className="font-mono">
                        {[
                          order.lrNo ? `LR:${order.lrNo}` : '',
                          order.allocatedLotNo ? `Lot:${order.allocatedLotNo}` : '',
                          order.ewayBillNo ? `EWB:${order.ewayBillNo}` : ''
                        ]
                          .filter(Boolean)
                          .join(' • ')}
                      </strong>
                    </div>
                  )}
                </div>

                {/* Expandable Package Tracking History */}
                {statusEvents.length > 0 && (
                  <details className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-3 py-2 text-[10.5px]">
                    <summary className="font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                      Tracking History ({statusEvents.length} updates)
                    </summary>
                    <div className="mt-2 space-y-1.5 pl-2.5 border-l-2 border-indigo-300 dark:border-indigo-800">
                      {statusEvents.map((ev, evIdx) => (
                        <div
                          key={`${ev.label}-${evIdx}`}
                          className="flex flex-wrap items-baseline justify-between gap-2"
                        >
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            {ev.label}
                            {ev.detail ? (
                              <span className="font-normal text-slate-500 dark:text-slate-400">
                                {' '}— {ev.detail}
                              </span>
                            ) : null}
                          </span>
                          <span className="font-mono text-[9.5px] text-slate-400">
                            {ev.at
                              ? new Date(ev.at).toLocaleString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                              : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {/* Items + Exact Billing Breakdown Side-by-Side on Large Screens */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                  <div className="lg:col-span-7 divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-100 dark:border-slate-800 overflow-hidden text-[11px]">
                    {(order.items || []).length === 0 ? (
                      <div className="p-3 text-center text-slate-400 text-[11px]">
                        Summary order record
                      </div>
                    ) : (
                      (order.items || []).map((it) => {
                        const stk = stockByProd.get(it.productId);
                        return (
                          <div
                            key={it.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/30"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold truncate">{it.productName}</span>
                                {stk && (
                                  <span
                                    className={`px-1.5 py-0.2 rounded-full text-[8.5px] font-bold border ${
                                      stk.inStock
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300'
                                        : 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300'
                                    }`}
                                  >
                                    {stk.inStock ? 'Ready to Dispatch' : 'On Production'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[9.5px] text-slate-500 font-mono">
                                {it.quantity} {it.uomName} × {fmtINR(it.unitPrice)} • GST{' '}
                                {Number(it.gstRate)}%
                              </div>
                            </div>
                            <div className="font-mono font-bold shrink-0">{fmtINR(it.lineTotal)}</div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="lg:col-span-5">
                    <CustomerPortalBillingBreakdown
                      breakdown={billing}
                      subtitle="Billing Breakdown"
                      showCurrencySuffix
                      labelGrandTotal="Grand Total"
                    />
                  </div>
                </div>

                {order.adminQuotationNote && (
                  <div className="px-3 py-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-[10.5px]">
                    <strong>Note:</strong> {order.adminQuotationNote}
                  </div>
                )}

                {/* Status Message & Pay Button */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                    {!canPay && !paid && (
                      <>
                        <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                        <span>
                          {(order.status === 'ORDER_PLACED' || order.status === 'REQUESTED') &&
                            'Order Placed! Waiting for team confirmation.'}
                          {order.status === 'ORDER_RECEIVED' && 'Order Received! Checking fulfillment.'}
                          {order.status === 'WAITING_FOR_DISPATCH' &&
                            'Ready! Waiting for dispatch & lot assignment.'}
                          {order.status === 'ON_PRODUCTION' &&
                            'Your order is currently on production.'}
                          {(order.status === 'OUT_FOR_DELIVERY' || order.status === 'DISPATCHED') &&
                            'Dispatched & Out for Delivery!'}
                          {(order.status === 'DELIVERED' || order.status === 'INVOICED') &&
                            'Marked as Delivered!'}
                        </span>
                      </>
                    )}
                    {paid && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Paid ({fmtINR(order.paidAmount)})
                      </span>
                    )}
                  </div>

                  {canPay && (
                    <Button
                      size="sm"
                      disabled={cfProcessing}
                      onClick={() => openCashfreeCheckout(order)}
                      className="h-8 px-3.5 text-[11px] bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold rounded-lg cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5 mr-1" /> Pay {fmtINR(order.grandTotal)}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
