import { useMemo, useState } from 'react';
import {
  X,
  Lock,
  Download,
  Printer,
  Search
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SearchableSelect from '@/components/ui/SearchableSelect';

const fmtINR = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const fmtQty = (val) => {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '0';
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(3)));
};

const fmtRoundOff = (v) => {
  const n = Number(v || 0);
  if (n === 0) return '₹0.00';
  return `${n > 0 ? '+' : '-'}₹${Math.abs(n).toFixed(2)}`;
};

const fmtDate = (val) => {
  if (!val) return 'Not set';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const escapeHtml = (val) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function getPrimaryWorkflowAction(order) {
  if (!order) return null;
  const isQuoteReq = String(order.orderType || 'ORDER').toUpperCase() === 'QUOTATION';
  if (['ORDER_PLACED', 'REQUESTED'].includes(order.status)) {
    return isQuoteReq
      ? {
          label: 'Convert Quote',
          url: `/sales/order?portalOrderId=${order.id}&mode=QUOTATION&from=/customer-portal-admin`
        }
      : {
          label: 'Convert SO',
          url: `/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`
        };
  }
  if (order.status === 'QUOTATION_SENT') {
    return {
      label: 'Re-Quote',
      url: `/sales/order?portalOrderId=${order.id}&mode=QUOTATION&from=/customer-portal-admin`
    };
  }
  if (order.status === 'QUOTATION_ACCEPTED') {
    return {
      label: 'Raise SO',
      url: `/sales/order?portalOrderId=${order.id}&mode=STANDARD&from=/customer-portal-admin`
    };
  }
  if (
    [
      'ORDER_RECEIVED',
      'WAITING_FOR_DISPATCH',
      'ON_PRODUCTION',
      'SALES_ORDER_RAISED',
      'COURIER_SCHEDULED',
      'OUT_FOR_DELIVERY',
      'DISPATCHED',
      'DELIVERED'
    ].includes(order.status) &&
    !order.erpInvoiceId
  ) {
    return {
      label: 'Invoice',
      url: `/sales/order?portalOrderId=${order.id}&mode=INVOICE&from=/customer-portal-admin`
    };
  }
  return null;
}

function getStatusPillInfo(status, statusBadgeMap) {
  if (statusBadgeMap && statusBadgeMap[status]) {
    return statusBadgeMap[status];
  }
  return {
    label: String(status || 'Order Placed').replace(/_/g, ' '),
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
  };
}

function getPaymentPillInfo(order) {
  const raw = String(order?.paymentStatus || 'UNPAID').toUpperCase();
  const isPaid = Boolean(order?.paymentLocked) || ['PAID', 'SUCCESS'].includes(raw);
  if (isPaid) {
    return {
      label: order?.paymentLocked ? 'Paid, locked' : 'Paid',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
      isPaid: true
    };
  }
  if (raw === 'PARTIAL') {
    return {
      label: 'Partial',
      cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
      isPaid: false
    };
  }
  if (raw === 'PENDING') {
    return {
      label: 'Pending',
      cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
      isPaid: false
    };
  }
  if (raw === 'FAILED') {
    return {
      label: 'Failed',
      cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
      isPaid: false
    };
  }
  return {
    label: 'Unpaid',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    isPaid: false
  };
}

function PortalOrderSummaryModalContent({
  order,
  statusBadgeMap,
  onClose,
  onNavigate,
  onDownloadInvoice
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState('ALL'); // 'ALL' | 'IN_STOCK' | 'SHORTAGE'
  const [sortBy, setSortBy] = useState('ENTRY'); // 'ENTRY' | 'SHORTAGE_FIRST' | 'AMOUNT_DESC' | 'AMOUNT_ASC' | 'NAME_ASC'

  const enrichedItems = useMemo(() => {
    const rawItems = Array.isArray(order?.items) ? order.items : [];
    // Track cumulative qty per productId so duplicate lines do not double-count stock
    const usedByProd = new Map();
    return rawItems.map((it, idx) => {
      const qty = Math.max(0, Number(it.quantity || 0));
      const hasProduct = Boolean(it.product);
      const totalStock = Math.max(0, Number(it.product?.currentStock ?? 0));
      const key = it.productId || it.id || `line-${idx}`;
      const prevUsed = usedByProd.get(key) || 0;
      const availableForLine = Math.max(0, totalStock - prevUsed);
      usedByProd.set(key, prevUsed + qty);

      const shortfall = hasProduct ? Math.max(0, Number((qty - availableForLine).toFixed(3))) : 0;
      const inStock = !hasProduct || shortfall <= 0;
      const amount = Number(
        it.lineTotal !== undefined && it.lineTotal !== null
          ? it.lineTotal
          : Number(it.taxableAmount || 0) + Number(it.gstAmount || 0)
      );

      return {
        ...it,
        _index: idx,
        _qty: qty,
        _rate: Number(it.unitPrice || 0),
        _gstRate: Number(it.gstRate || 0),
        _amount: amount,
        _hasProduct: hasProduct,
        _totalStock: totalStock,
        _availableForLine: availableForLine,
        _shortfall: shortfall,
        _inStock: inStock,
        _uom: String(it.uomName || 'pcs').trim() || 'pcs'
      };
    });
  }, [order]);

  const stockStats = useMemo(() => {
    const allCount = enrichedItems.length;
    const shortageItems = enrichedItems.filter((it) => !it._inStock);
    const inStockCount = allCount - shortageItems.length;
    const shortageCount = shortageItems.length;
    const shortQtyTotal = Number(
      shortageItems.reduce((sum, it) => sum + it._shortfall, 0).toFixed(3)
    );
    const shortOrderValue = Number(
      shortageItems.reduce((sum, it) => sum + it._amount, 0).toFixed(2)
    );
    const uoms = new Set(shortageItems.map((it) => it._uom.toLowerCase()));
    const unitLabel = uoms.size === 1 ? [...uoms][0] : 'units';
    return {
      allCount,
      inStockCount,
      shortageCount,
      shortQtyTotal,
      shortOrderValue,
      unitLabel
    };
  }, [enrichedItems]);

  const displayedItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = enrichedItems.filter((it) => {
      if (stockFilter === 'IN_STOCK' && !it._inStock) return false;
      if (stockFilter === 'SHORTAGE' && it._inStock) return false;
      if (!q) return true;
      const haystack = `${it.productName || ''} ${it.productCode || ''} ${it.sku || ''} ${it.hsnCode || ''}`.toLowerCase();
      return haystack.includes(q);
    });

    const sorted = [...filtered];
    if (sortBy === 'SHORTAGE_FIRST') {
      sorted.sort((a, b) => Number(a._inStock) - Number(b._inStock) || b._shortfall - a._shortfall || a._index - b._index);
    } else if (sortBy === 'AMOUNT_DESC') {
      sorted.sort((a, b) => b._amount - a._amount || a._index - b._index);
    } else if (sortBy === 'AMOUNT_ASC') {
      sorted.sort((a, b) => a._amount - b._amount || a._index - b._index);
    } else if (sortBy === 'NAME_ASC') {
      sorted.sort((a, b) => String(a.productName || '').localeCompare(String(b.productName || '')));
    } else {
      sorted.sort((a, b) => a._index - b._index);
    }
    return sorted;
  }, [enrichedItems, searchTerm, stockFilter, sortBy]);

  const statusInfo = getStatusPillInfo(order.status, statusBadgeMap);
  const payInfo = getPaymentPillInfo(order);
  const primaryAction = getPrimaryWorkflowAction(order);

  const deliveryDateVal = order.shipmentTracking?.expectedDeliveryDate || order.expectedDeliveryDate || order.requestedDeliveryDate;
  const deliveryDateStr = fmtDate(deliveryDateVal);
  const deliveryModeStr = order.deliveryMode || 'Not set';
  const transporterStr = order.shipmentTracking?.courierCompany || order.transporterName || 'Not set';
  const vehicleStr = order.vehicleNo || 'Not set';
  const lrStr = order.shipmentTracking?.awbNumber || order.lrNo || 'Not set';
  const ewayLotParts = [
    order.ewayBillNo ? order.ewayBillNo : '',
    order.allocatedLotNo ? `Lot: ${order.allocatedLotNo}` : ''
  ].filter(Boolean);
  const ewayLotStr = ewayLotParts.length > 0 ? ewayLotParts.join(' • ') : 'Not set';

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=920,height=720');
    if (!win) return;
    const rowsHtml = enrichedItems
      .map(
        (it) => `
          <tr style="${!it._inStock ? 'background:#fef2f2;' : ''}">
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;">${escapeHtml(it.productName)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${escapeHtml(fmtQty(it._qty))}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;">${escapeHtml(fmtINR(it._rate))}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;">${escapeHtml(it._gstRate)}%</td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:center;color:${it._inStock ? '#15803d' : '#b91c1c'};font-weight:700;">
              ${escapeHtml(it._hasProduct ? (it._inStock ? `${fmtQty(it._totalStock)} available` : `Short ${fmtQty(it._shortfall)}`) : '—')}
            </td>
            <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:700;">${escapeHtml(fmtINR(it._amount))}</td>
          </tr>
        `
      )
      .join('');

    const html = `<!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Order Summary - ${escapeHtml(order.orderNumber)}</title>
          <style>
            body { font-family: Arial, sans-serif; color: #0f172a; margin: 24px; font-size: 12px; }
            .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #cbd5e1; padding-bottom: 12px; margin-bottom: 16px; }
            .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; margin-left: 6px; border: 1px solid #cbd5e1; }
            .short-box { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 10px 12px; border-radius: 8px; margin-bottom: 14px; font-weight: 700; }
            .grid { display: grid; grid-template-columns: 1fr 240px; gap: 20px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
            th { text-align: left; font-size: 11px; color: #64748b; padding: 8px 10px; border-bottom: 1px solid #cbd5e1; }
            .summary { border-left: 1px solid #e2e8f0; padding-left: 16px; }
            .srow { display: flex; justify-content: space-between; padding: 4px 0; }
            .total { border-top: 2px solid #0f172a; margin-top: 8px; padding-top: 10px; font-size: 16px; font-weight: 800; display: flex; justify-content: space-between; }
            .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 14px; font-size: 11.5px; }
            @media print { body { margin: 12px; } }
          </style>
        </head>
        <body>
          <div class="top">
            <div>
              <div style="font-size:18px;font-weight:800;">${escapeHtml(order.customer?.name || 'Customer')}</div>
              <div style="color:#64748b;margin-top:2px;">Order ${escapeHtml(order.orderNumber)}${order.customer?.phone ? `, ${escapeHtml(order.customer.phone)}` : ''}</div>
            </div>
            <div>
              <span class="badge">${escapeHtml(statusInfo.label)}</span>
              <span class="badge">${escapeHtml(payInfo.label)}</span>
            </div>
          </div>
          ${stockStats.shortageCount > 0 ? `<div class="short-box">${escapeHtml(stockStats.shortageCount)} item${stockStats.shortageCount === 1 ? ' is' : 's are'} short by ${escapeHtml(fmtQty(stockStats.shortQtyTotal))} ${escapeHtml(stockStats.unitLabel)} (order value ${escapeHtml(fmtINR(stockStats.shortOrderValue))}). Arrange stock before dispatch.</div>` : ''}
          <div class="grid">
            <div>
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th style="text-align:right;">Qty</th>
                    <th style="text-align:right;">Rate</th>
                    <th style="text-align:center;">GST</th>
                    <th style="text-align:center;">Stock</th>
                    <th style="text-align:right;">Amount</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
              <div class="meta">
                <div><strong>Ship to</strong><div style="margin-top:4px;color:#334155;">${escapeHtml(order.deliveryAddress || 'Not set')}</div></div>
                <div><strong>Bill to</strong><div style="margin-top:4px;color:#334155;">${escapeHtml(order.billToAddress || 'Not set')}</div></div>
                <div><strong>Delivery</strong><div style="margin-top:4px;">Date: ${escapeHtml(deliveryDateStr)}<br/>Mode: ${escapeHtml(deliveryModeStr)}</div></div>
                <div><strong>Dispatch and lot</strong><div style="margin-top:4px;">Transporter: ${escapeHtml(transporterStr)}<br/>Vehicle no.: ${escapeHtml(vehicleStr)}<br/>Docket / LR no.: ${escapeHtml(lrStr)}<br/>e-Way bill / lot: ${escapeHtml(ewayLotStr)}</div></div>
              </div>
            </div>
            <div class="summary">
              <div style="font-weight:800;font-size:13px;margin-bottom:10px;">Payment summary</div>
              <div class="srow"><span>Subtotal</span><span style="font-family:monospace;">${escapeHtml(fmtINR(order.subtotal))}</span></div>
              <div class="srow"><span>GST total</span><span style="font-family:monospace;">${escapeHtml(fmtINR(order.gstAmount))}</span></div>
              <div class="srow"><span>Packing</span><span style="font-family:monospace;">${escapeHtml(fmtINR(order.packingCharges))}</span></div>
              <div class="srow"><span>Delivery</span><span style="font-family:monospace;">${escapeHtml(fmtINR(order.deliveryCharges))}</span></div>
              <div class="srow"><span>Round off</span><span style="font-family:monospace;">${escapeHtml(fmtRoundOff(order.roundOff))}</span></div>
              <div class="total"><span>Grand total</span><span style="font-family:monospace;">${escapeHtml(fmtINR(order.grandTotal))}</span></div>
            </div>
          </div>
          <script>window.onload = function(){ window.print(); };</script>
        </body>
      </html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight truncate">
              {order.customer?.name || 'Customer Order'}
            </h3>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              Order <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{order.orderNumber}</span>
              {order.customer?.phone ? `, ${order.customer.phone}` : ''}
            </p>
          </div>

          <div className="flex items-center flex-wrap gap-2 shrink-0">
            <span className={`px-3 py-1 rounded-full text-[11px] font-bold border ${statusInfo.cls}`}>
              {statusInfo.label}
            </span>
            <span className={`px-3 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${payInfo.cls}`}>
              {payInfo.isPaid && order.paymentLocked && <Lock className="w-3 h-3" />}
              {payInfo.label}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close order summary"
              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Body: Two-Column on Desktop (lg+), Single Stacked Column on Mobile/Tablet */}
        <div className="flex-1 min-h-0 overflow-y-auto lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Left Main Content */}
          <div className="lg:col-span-9 lg:overflow-y-auto p-4 sm:p-6 space-y-4">
            {/* Shortage Alert Banner */}
            {stockStats.shortageCount > 0 && (
              <div className="rounded-xl bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200/90 dark:border-rose-800/80 px-3.5 py-2.5 text-xs sm:text-[12.5px] text-rose-800 dark:text-rose-200 leading-snug">
                <strong className="font-extrabold">
                  {stockStats.shortageCount} item{stockStats.shortageCount === 1 ? ' is' : 's are'} short by{' '}
                  {fmtQty(stockStats.shortQtyTotal)} {stockStats.unitLabel}
                </strong>{' '}
                (order value <span className="font-mono font-bold">{fmtINR(stockStats.shortOrderValue)}</span>). Arrange stock before dispatch.
              </div>
            )}

            {/* Search, Filter Pills & Sort Controls */}
            <div className="flex flex-col md:flex-row md:items-center gap-2">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search item"
                  className="h-9 pl-8 text-xs rounded-lg bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700"
                />
              </div>

              <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                {[
                  { id: 'ALL', label: `All (${stockStats.allCount})` },
                  { id: 'IN_STOCK', label: `In stock (${stockStats.inStockCount})` },
                  { id: 'SHORTAGE', label: `Shortage (${stockStats.shortageCount})` }
                ].map((pill) => {
                  const active = stockFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setStockFilter(pill.id)}
                      className={`h-9 px-3 rounded-lg text-[11.5px] font-bold border transition-all cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}

                <SearchableSelect
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11.5px] font-semibold text-slate-700 dark:text-slate-200 min-w-[130px]"
                  aria-label="Sort items"
                >
                  <option value="ENTRY">Order entry</option>
                  <option value="SHORTAGE_FIRST">Shortage first</option>
                  <option value="AMOUNT_DESC">Amount: High–Low</option>
                  <option value="AMOUNT_ASC">Amount: Low–High</option>
                  <option value="NAME_ASC">Name: A–Z</option>
                </SearchableSelect>
              </div>
            </div>

            {/* Items Table (sm+) */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 text-left font-semibold">Item</th>
                    <th className="py-2 px-2 text-right font-semibold">Qty</th>
                    <th className="py-2 px-2 text-right font-semibold">Rate</th>
                    <th className="py-2 px-2 text-left font-semibold">GST</th>
                    <th className="py-2 px-2 text-right font-semibold">Stock</th>
                    <th className="py-2 pl-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {displayedItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                        No items match the current search or stock filter.
                      </td>
                    </tr>
                  ) : (
                    displayedItems.map((it) => {
                      const isShort = !it._inStock;
                      return (
                        <tr
                          key={it.id || it._index}
                          className={
                            isShort
                              ? 'bg-rose-50/75 dark:bg-rose-950/25'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }
                        >
                          <td className="py-2.5 pr-3 font-extrabold text-slate-900 dark:text-white text-[13px] max-w-[260px]">
                            <div className="truncate" title={it.productName}>{it.productName}</div>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            {fmtQty(it._qty)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {fmtINR(it._rate)}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {it._gstRate}%
                          </td>
                          <td className="py-2.5 px-2 text-right whitespace-nowrap">
                            {it._hasProduct ? (
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                                  isShort
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/70'
                                }`}
                              >
                                {isShort
                                  ? `Short ${fmtQty(it._shortfall)}`
                                  : `${fmtQty(it._totalStock)} available`}
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono font-extrabold text-slate-900 dark:text-white whitespace-nowrap text-[13px]">
                            {fmtINR(it._amount)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Item Cards (<640px) */}
            <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {displayedItems.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">
                  No items match the current search or stock filter.
                </div>
              ) : (
                displayedItems.map((it) => {
                  const isShort = !it._inStock;
                  return (
                    <div
                      key={it.id || it._index}
                      className={`p-3 space-y-1.5 ${
                        isShort ? 'bg-rose-50/75 dark:bg-rose-950/25' : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-extrabold text-[13px] text-slate-900 dark:text-white min-w-0 truncate">
                          {it.productName}
                        </span>
                        <span className="font-mono font-extrabold text-[13px] text-slate-900 dark:text-white shrink-0">
                          {fmtINR(it._amount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {fmtQty(it._qty)} {it._uom} × {fmtINR(it._rate)} • GST {it._gstRate}%
                        </span>
                        {it._hasProduct && (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              isShort
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {isShort
                              ? `Short ${fmtQty(it._shortfall)}`
                              : `${fmtQty(it._totalStock)} available`}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Ship To / Bill To & Delivery / Dispatch and Lot */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-5 text-xs">
              <div>
                <h4 className="font-extrabold text-slate-900 dark:text-white mb-1.5">Ship to</h4>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {order.deliveryAddress || 'Not set'}
                </p>
              </div>
              <div>
                <h4 className="font-extrabold text-slate-900 dark:text-white mb-1.5">Bill to</h4>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {order.billToAddress || order.deliveryAddress || 'Not set'}
                </p>
              </div>

              <div>
                <h4 className="font-extrabold text-slate-900 dark:text-white mb-1.5">Delivery</h4>
                <dl className="grid grid-cols-[88px_1fr] gap-y-1 text-xs">
                  <dt className="text-slate-400">Date</dt>
                  <dd className="text-slate-700 dark:text-slate-200 font-medium">{deliveryDateStr}</dd>
                  <dt className="text-slate-400">Mode</dt>
                  <dd className="text-slate-700 dark:text-slate-200 font-medium">{deliveryModeStr}</dd>
                </dl>
              </div>

              <div>
                <h4 className="font-extrabold text-slate-900 dark:text-white mb-1.5">Dispatch and lot</h4>
                <dl className="grid grid-cols-[105px_1fr] gap-y-1 text-xs">
                  <dt className="text-slate-400">Transporter</dt>
                  <dd className="text-slate-700 dark:text-slate-200 font-medium truncate">{transporterStr}</dd>
                  <dt className="text-slate-400">Vehicle no.</dt>
                  <dd className="text-slate-700 dark:text-slate-200 font-medium font-mono">{vehicleStr}</dd>
                  <dt className="text-slate-400">Docket / LR no.</dt>
                  <dd className="text-slate-700 dark:text-slate-200 font-medium font-mono">{lrStr}</dd>
                  <dt className="text-slate-400">e-Way bill / lot</dt>
                  <dd className="text-slate-700 dark:text-slate-200 font-medium font-mono">{ewayLotStr}</dd>
                </dl>
              </div>
            </div>

            {/* Optional Customer / Quotation Notes */}
            {(order.customerNote || order.adminQuotationNote) && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11.5px] space-y-1 text-slate-700 dark:text-slate-300">
                {order.customerNote && (
                  <div>
                    <strong className="text-slate-900 dark:text-white">Customer Note:</strong> {order.customerNote}
                  </div>
                )}
                {order.adminQuotationNote && (
                  <div>
                    <strong className="text-slate-900 dark:text-white">Quotation Note:</strong> {order.adminQuotationNote}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Payment Summary Column */}
          <aside className="lg:col-span-3 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 p-4 sm:p-6 flex flex-col gap-4">
            <div>
              <h4 className="font-extrabold text-[13px] text-slate-900 dark:text-white mb-3.5">
                Payment summary
              </h4>
              <dl className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Subtotal</dt>
                  <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">{fmtINR(order.subtotal)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">GST total</dt>
                  <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">{fmtINR(order.gstAmount)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Packing</dt>
                  <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">{fmtINR(order.packingCharges)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Delivery</dt>
                  <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">{fmtINR(order.deliveryCharges)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Round off</dt>
                  <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">{fmtRoundOff(order.roundOff)}</dd>
                </div>
              </dl>

              <div className="mt-4 pt-3.5 border-t border-slate-900 dark:border-slate-200 flex items-baseline justify-between gap-2">
                <span className="font-extrabold text-[15px] text-slate-900 dark:text-white">
                  Grand total
                </span>
                <span className="font-mono font-black text-lg text-slate-900 dark:text-white">
                  {fmtINR(order.grandTotal)}
                </span>
              </div>

              <p className="mt-2.5 text-[11px] text-slate-400 dark:text-slate-500 leading-relaxed">
                Totals cover the whole order, whatever the filter.
              </p>
            </div>

            {payInfo.isPaid && onDownloadInvoice && (
              <div className="mt-auto pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Locked Payment Invoice</span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onDownloadInvoice(order)}
                  className="w-full h-8 text-[11px] border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" /> Download PDF
                </Button>
              </div>
            )}
          </aside>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-end gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrint}
            className="h-9 px-4 text-xs font-semibold rounded-lg border-slate-200 dark:border-slate-700 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 mr-1.5" /> Print
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-9 px-4 text-xs font-semibold rounded-lg border-slate-200 dark:border-slate-700 cursor-pointer"
          >
            Close
          </Button>
          {primaryAction && onNavigate && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onClose();
                onNavigate(primaryAction.url);
              }}
              className="h-9 px-5 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer"
            >
              {primaryAction.label}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Clean, responsive Portal Order Summary Modal (/customer-portal-admin -> View button).
 * Uses `key={order.id}` so search/filter/sort reset cleanly per order without effect setState.
 */
export default function PortalOrderSummaryModal({
  order,
  statusBadgeMap,
  onClose,
  onNavigate,
  onDownloadInvoice
}) {
  if (!order) return null;
  return (
    <PortalOrderSummaryModalContent
      key={order.id}
      order={order}
      statusBadgeMap={statusBadgeMap}
      onClose={onClose}
      onNavigate={onNavigate}
      onDownloadInvoice={onDownloadInvoice}
    />
  );
}
