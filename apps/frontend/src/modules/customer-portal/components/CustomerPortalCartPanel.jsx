import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingBag,
  PanelRightClose,
  X,
  AlertTriangle,
  Trash2,
  Truck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EmeraldPillStepper from './EmeraldPillStepper';
import {
  fmtINR,
  fmtCompactINR,
  fmtRoundOff,
  getMinOrderQty
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Reusable Order Cart Panel (NO delivery date or mode inputs — those are set by ERP).
 * Used in 3 places:
 *  - variant="sidebar": collapsible right card on /add-order & /products (desktop)
 *  - variant="drawer": slide-over drawer on mobile/tablet
 *  - variant="page": full standalone view on /customer-portal/cart
 */
export default function CustomerPortalCartPanel({ variant = 'sidebar', onClose }) {
  const {
    liveCart,
    cartTotals,
    belowMoqItems,
    clearCart,
    updateCartQty,
    removeFromCart,
    handleStepDecrement,
    handleQuickAdd,
    handleFixAllMoq,
    deliveryAddress,
    setDeliveryAddress,
    billToAddress,
    setBillToAddress,
    showBillTo,
    setShowBillTo,
    customerNote,
    setCustomerNote,
    submitCartMut,
    openOrderConfirm,
    navigateToView
  } = useCustomerPortal();

  const isDrawer = variant === 'drawer';
  const isPage = variant === 'page';

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-900 ${
        isDrawer
          ? 'h-full'
          : isPage
            ? 'rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden'
            : 'max-h-[calc(100vh-5.5rem)]'
      }`}
    >
      {/* Header */}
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
          {!isPage && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer transition-colors"
              title={isDrawer ? 'Close cart' : 'Collapse cart'}
            >
              {isDrawer ? <X className="w-4 h-4" /> : <PanelRightClose className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Items + Address/Notes */}
      <div className={`flex-1 overflow-y-auto px-4 py-1 ${isPage ? '' : 'min-h-0'}`}>
        {liveCart.length === 0 ? (
          <div className="py-12 text-center text-slate-400 space-y-2.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-emerald-500" />
            </div>
            <div>
              <p className="font-bold text-[12px] text-slate-700 dark:text-slate-300">
                Your cart is empty
              </p>
              <p className="text-[10.5px] mt-0.5">
                Add products from Grid, List, or Wishlist
              </p>
            </div>
            {isPage && (
              <Button
                size="sm"
                onClick={() => navigateToView('add_order')}
                className="h-8 px-4 rounded-full bg-[#325A8B] hover:bg-[#274870] text-white text-[11px] font-bold cursor-pointer"
              >
                Browse Products
              </Button>
            )}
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
                        {fmtCompactINR(item.salePrice)} × {curQty} (+{item.gstRate}% GST) •{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {fmtCompactINR(lineAmt)}
                        </strong>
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
              <Label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Delivery Address
              </Label>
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
              <Label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Order / Packing Notes
              </Label>
              <Input
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
                placeholder="Packing or unloading instructions..."
                className="h-9 text-[11.5px] mt-1 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="px-2.5 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 text-[10px] text-emerald-900 dark:text-emerald-200 flex items-start gap-1.5 leading-snug">
              <Truck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Delivery date and mode of delivery are scheduled and confirmed by our team after order review.
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Footer Totals & Submit Buttons */}
      {liveCart.length > 0 && (
        <div className="px-4 py-3.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/70 space-y-3 shrink-0">
          <div className="space-y-1 text-[11.5px]">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>
                Items Taxable ({liveCart.length} lines • {cartTotals.count}u)
              </span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                {fmtINR(cartTotals.subtotal)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>Estimated GST</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                {fmtINR(cartTotals.gst)}
              </span>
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
              <span className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">
                Est. Total
              </span>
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
                  <strong>{belowMoqItems.length}</strong>{' '}
                  {belowMoqItems.length === 1 ? 'item is' : 'items are'} below minimum order quantity. Reach MOQ to proceed.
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
}
