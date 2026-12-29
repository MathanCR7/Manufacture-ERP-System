import { useState, useMemo } from 'react';
import {
  Info,
  ShoppingBag,
  ChevronRight,
  Calendar,
  Truck,
  Lock,
  CheckCircle2,
  Check,
  CreditCard
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import OrderLifecycleTimeline from '../components/OrderLifecycleTimeline';
import {
  ORDER_STATUS_META,
  ACTIVE_TRACK_STATUSES,
  fmtINR,
  fmtRoundOff,
  isOrderPaid,
  canPayOrder
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Unified Orders, Quotations, Invoices & Track Delivery Page.
 * Reused across /customer-portal/orders, /quotations, /invoices, and /track via `mode`.
 */
export default function CustomerPortalOrdersPage({ mode = 'orders' }) {
  const {
    myOrders,
    ordersLoading,
    highlightedOrderId,
    setHighlightedOrderId,
    setDecisionAlert,
    respondQuotationMut,
    cfProcessing,
    openCashfreeCheckout,
    navigateToView
  } = useCustomerPortal();

  const defaultFilter =
    mode === 'quotations' ? 'QUOTATION' : mode === 'invoices' ? 'INVOICE' : 'ALL';
  const [orderTypeFilter, setOrderTypeFilter] = useState(defaultFilter);

  const orderFilterCounts = useMemo(() => {
    const counts = { ALL: myOrders.length, PORTAL: 0, SALES_ORDER: 0, INVOICE: 0, QUOTATION: 0 };
    myOrders.forEach((o) => {
      if (o.source !== 'ERP') counts.PORTAL += 1;
      const dt = String(o.erpDocumentType || '').toLowerCase();
      if (dt === 'sales order') counts.SALES_ORDER += 1;
      else if (dt === 'invoice') counts.INVOICE += 1;
      else if (dt === 'quotation' || (o.source !== 'ERP' && o.orderType === 'QUOTATION')) {
        counts.QUOTATION += 1;
      }
    });
    return counts;
  }, [myOrders]);

  const filteredMyOrders = useMemo(() => {
    if (mode === 'track') {
      return myOrders.filter((o) => ACTIVE_TRACK_STATUSES.includes(o.status));
    }
    if (orderTypeFilter === 'ALL') return myOrders;
    if (orderTypeFilter === 'PORTAL') return myOrders.filter((o) => o.source !== 'ERP');
    if (orderTypeFilter === 'SALES_ORDER') {
      return myOrders.filter((o) => String(o.erpDocumentType || '').toLowerCase() === 'sales order');
    }
    if (orderTypeFilter === 'INVOICE') {
      return myOrders.filter((o) => String(o.erpDocumentType || '').toLowerCase() === 'invoice');
    }
    if (orderTypeFilter === 'QUOTATION') {
      return myOrders.filter(
        (o) =>
          String(o.erpDocumentType || '').toLowerCase() === 'quotation' ||
          (o.source !== 'ERP' && o.orderType === 'QUOTATION')
      );
    }
    return myOrders;
  }, [myOrders, orderTypeFilter, mode]);

  return (
    <div className="flex-1 w-full space-y-2.5">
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
            Track live updates from <strong>Order Placed</strong> → <strong>Order Received</strong> →{' '}
            <strong>Waiting Dispatch / On Production</strong> → <strong>Out for Delivery</strong> →{' '}
            <strong>Delivered</strong>.
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
          Auto-refreshes every 30s
        </span>
      </div>

      {/* Filter Pills */}
      {mode !== 'track' && !ordersLoading && myOrders.length > 0 && (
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
                ? 'No orders currently in transit or production'
                : 'No orders match this filter'}
          </p>
          {myOrders.length === 0 ? (
            <Button
              size="sm"
              onClick={() => navigateToView('catalog')}
              className="h-7.5 text-[11px] bg-[#064635] text-white"
            >
              Order Products
            </Button>
          ) : (
            mode !== 'track' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setOrderTypeFilter('ALL')}
                className="h-7.5 text-[11px]"
              >
                Show All Orders
              </Button>
            )
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredMyOrders.map((order) => {
            const st = ORDER_STATUS_META[order.status] || {
              label: order.status,
              cls: 'bg-slate-100 text-slate-600'
            };
            const paid = isOrderPaid(order);
            const statusLabel =
              order.status === 'SALES_ORDER_RAISED' && paid ? 'Order Received' : st.label;
            const isErp = order.source === 'ERP';
            const canPay = canPayOrder(order);
            const stockByProd = new Map(
              ((order.stockCheckMeta && order.stockCheckMeta.items) || []).map((s) => [s.productId, s])
            );
            const displayDeliveryDate = order.expectedDeliveryDate || order.requestedDeliveryDate;
            const docTrail = Array.isArray(order.documentHistory) ? order.documentHistory : [];
            const statusEvents = Array.isArray(order.statusHistory) ? order.statusHistory : [];

            return (
              <div
                key={order.id}
                className={`bg-white dark:bg-slate-900 rounded-2xl p-3 shadow-2xs space-y-2.5 border ${
                  highlightedOrderId === order.id
                    ? 'border-[#35639B] ring-2 ring-[#35639B]/25'
                    : 'border-slate-200/90 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-black text-xs text-emerald-700 dark:text-emerald-400">
                        {order.orderNumber}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9px] font-bold border ${
                          isErp && String(order.erpDocumentType || '').toLowerCase() === 'invoice'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                            : isErp
                              ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isErp
                          ? `ERP ${order.erpDocumentType}`
                          : order.orderType === 'QUOTATION'
                            ? 'Quotation Request'
                            : 'Store Order'}
                      </span>
                      <span className={`px-2 py-0.2 rounded-full text-[9.5px] font-bold border ${st.cls}`}>
                        {statusLabel}
                      </span>
                      {order.erpInvoiceId && order.status !== 'INVOICED' && (
                        <span className="px-2 py-0.2 rounded-full text-[9.5px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800">
                          Invoiced
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.2 rounded-full text-[9.5px] font-extrabold border ${
                          paid
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {paid ? 'PAID' : `PAYMENT: ${order.paymentStatus}`}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {isErp ? 'Recorded ' : 'Placed '}
                      {new Date(order.createdAt).toLocaleString('en-IN')}
                      {order.erpStatus ? ` • ERP: ${order.erpStatus}` : ''}
                      {order.paymentChannel ? ` • Paid via ${order.paymentChannel}` : ''}
                      {order.paymentReference ? ` (Ref: ${order.paymentReference})` : ''}
                    </p>
                  </div>

                  <div className="text-left sm:text-right font-mono">
                    <div className="text-[9px] uppercase text-slate-400 font-sans font-bold">
                      Total Payable
                    </div>
                    <div className="text-base font-black text-slate-900 dark:text-white">
                      {fmtINR(order.grandTotal)}
                    </div>
                  </div>
                </div>

                {/* Linked Document History Trail (e.g. QT -> SO -> INV) */}
                {docTrail.length > 1 && (
                  <div className="flex items-center flex-wrap gap-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-[10px]">
                    <span className="font-bold text-slate-500 dark:text-slate-400 mr-1 uppercase text-[9px] tracking-wider">
                      History:
                    </span>
                    {docTrail.map((doc, dIdx) => (
                      <span key={doc.id || doc.referenceNo} className="inline-flex items-center gap-1">
                        {dIdx > 0 && <ChevronRight className="w-3 h-3 text-slate-400" />}
                        <span
                          className={`px-2 py-0.5 rounded-md font-mono font-bold border ${
                            doc.referenceNo === order.orderNumber
                              ? 'bg-[#064635] text-white border-[#064635] dark:bg-emerald-700'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {doc.type}: {doc.referenceNo}
                        </span>
                      </span>
                    ))}
                  </div>
                )}

                <OrderLifecycleTimeline order={order} variant="full" />

                {/* Delivery Date & Dispatch Details (Read-only from ERP) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 rounded-lg bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200/70 dark:border-sky-900 text-[10.5px]">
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
                        : 'Scheduled by ERP'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400 flex items-center gap-1">
                      <Truck className="w-2.5 h-2.5" /> Mode of Delivery
                    </span>
                    <strong>{order.deliveryMode || 'Assigned by ERP'}</strong>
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

                {/* Expandable Status History */}
                {statusEvents.length > 0 && (
                  <details className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 px-2.5 py-1.5 text-[10px]">
                    <summary className="font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                      Order History ({statusEvents.length} events)
                    </summary>
                    <div className="mt-1.5 space-y-1 pl-2 border-l-2 border-emerald-300 dark:border-emerald-800">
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

                {/* Order Line Items (never shows stock quantity) */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-100 dark:border-slate-800 overflow-hidden text-[11px]">
                  {(order.items || []).map((it) => {
                    const stk = stockByProd.get(it.productId);
                    return (
                      <div
                        key={it.id}
                        className="px-2.5 py-1.5 flex items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/30"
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
                  })}
                </div>

                {/* Totals Row */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 text-[10px] font-mono">
                  <div>
                    <span className="text-slate-400 block text-[9px] font-sans">Taxable</span>
                    <strong>{fmtINR(order.subtotal)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[9px] font-sans">GST</span>
                    <strong>{fmtINR(order.gstAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[9px] font-sans">Packing</span>
                    <strong>{fmtINR(order.packingCharges)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[9px] font-sans">Delivery</span>
                    <strong>{fmtINR(order.deliveryCharges)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[9px] font-sans">Round Off</span>
                    <strong>{fmtRoundOff(order.roundOff)}</strong>
                  </div>
                  <div>
                    <span className="text-emerald-700 dark:text-emerald-400 block text-[9px] font-sans font-bold">
                      Grand Total
                    </span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {fmtINR(order.grandTotal)}
                    </strong>
                  </div>
                </div>

                {order.adminQuotationNote && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-[10.5px]">
                    <strong>Seller Note:</strong> {order.adminQuotationNote}
                  </div>
                )}

                {/* Status Hint & Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="text-[10.5px] text-slate-500 flex items-center gap-1">
                    {!canPay && !paid && (
                      <>
                        <Lock className="w-3 h-3 text-amber-500 shrink-0" />
                        <span>
                          {(order.status === 'ORDER_PLACED' || order.status === 'REQUESTED') &&
                            'Order Placed! Waiting for seller to confirm pricing, delivery date & mode.'}
                          {order.status === 'QUOTATION_SENT' &&
                            'Review the Price Quote above, then Accept or Decline.'}
                          {order.status === 'QUOTATION_ACCEPTED' &&
                            'Accepted! Payment unlocks once Sales Order is raised.'}
                          {order.status === 'QUOTATION_REJECTED' && 'You declined this quotation.'}
                          {order.status === 'ORDER_RECEIVED' && 'Order Received! Checking stock.'}
                          {order.status === 'WAITING_FOR_DISPATCH' &&
                            'Ready! Waiting for dispatch & lot assignment.'}
                          {order.status === 'ON_PRODUCTION' &&
                            'Ordered quantity is being produced. Order is on production.'}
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

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {order.status === 'QUOTATION_SENT' && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setDecisionAlert({
                              title: 'Decline This Quotation?',
                              message: `Reject quotation ${order.orderNumber} (${fmtINR(order.grandTotal)})?`,
                              confirmLabel: 'Yes, Decline',
                              tone: 'rose',
                              onConfirm: () =>
                                respondQuotationMut.mutate({
                                  id: order.id,
                                  action: 'REJECT',
                                  note: 'Declined by customer'
                                })
                            })
                          }
                          className="h-7 px-2.5 text-[10.5px] border-rose-200 text-rose-600 font-bold"
                        >
                          Decline
                        </Button>
                        <Button
                          size="sm"
                          onClick={() =>
                            setDecisionAlert({
                              title: 'Accept Quotation?',
                              message: `Accept Quotation ${order.orderNumber} for ${fmtINR(
                                order.grandTotal
                              )} (incl. GST, Packing & Delivery)?`,
                              confirmLabel: 'Accept Quotation',
                              tone: 'emerald',
                              onConfirm: () =>
                                respondQuotationMut.mutate({
                                  id: order.id,
                                  action: 'ACCEPT',
                                  note: 'Accepted by customer'
                                })
                            })
                          }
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
    </div>
  );
}
