import { motion, AnimatePresence } from 'framer-motion';
import {
  LogOut,
  AlertTriangle,
  ShieldCheck,
  X,
  QrCode,
  Smartphone,
  CreditCard
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { fmtINR, fmtRoundOff } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Shared portal overlays mounted once inside CustomerPortalLayout:
 * 1. Flying add-to-cart feedback tokens
 * 2. Logout confirmation modal
 * 3. Order / Quotation confirmation modal
 * 4. Cashfree secure checkout modal (QR / UPI / Credit / Debit Card)
 */
export default function CustomerPortalModals() {
  const {
    company,
    cartTotals,
    flyItems,
    setFlyItems,
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    handleConfirmLogout,
    decisionAlert,
    setDecisionAlert,
    cashfreeModal,
    setCashfreeModal,
    payChannel,
    setPayChannel,
    upiIdInput,
    setUpiIdInput,
    cardLast4,
    setCardLast4,
    cfProcessing,
    confirmCashfreePayment
  } = useCustomerPortal();

  return (
    <>
      {/* Flying Add-to-Cart Animation Layer */}
      <div className="pointer-events-none fixed inset-0 z-[120] overflow-hidden">
        {flyItems.map((fly) => (
          <motion.div
            key={fly.id}
            initial={{ x: fly.startX - 18, y: fly.startY - 10, scale: 1, opacity: 1 }}
            animate={{ x: fly.endX - 18, y: fly.endY - 10, scale: 0.35, opacity: 0.15 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() =>
              setFlyItems((prev) => prev.filter((item) => item.id !== fly.id))
            }
            className="fixed top-0 left-0 px-2 py-0.5 rounded-full bg-[#064635] text-[#DCFCE7] text-[9.5px] font-mono font-black shadow-lg"
          >
            {fly.label}
          </motion.div>
        ))}
      </div>

      {/* Logout Confirmation Modal */}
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
                  <h4 className="font-black text-sm text-slate-900 dark:text-white">
                    Confirm Logout
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Are you sure you want to sign out of{' '}
                    <strong>{company?.companyName || 'Storefront'}</strong>?
                    {cartTotals.count > 0 && (
                      <span className="block mt-1 text-amber-700 dark:text-amber-400 font-semibold">
                        You have {cartTotals.count} unit(s) in your cart that will be cleared on logout.
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <div className="px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLogoutConfirmOpen(false)}
                  className="h-8 text-xs cursor-pointer"
                >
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

      {/* Order / Quotation Confirmation Modal */}
      {decisionAlert && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-emerald-300 dark:border-emerald-700 rounded-2xl shadow-2xl w-full max-w-md p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4.5 h-4.5" />
              </div>
              <div>
                <h4 className="font-black text-xs text-slate-900 dark:text-white">
                  {decisionAlert.title}
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  {decisionAlert.message}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDecisionAlert(null)}
                className="h-8 text-xs"
              >
                Cancel
              </Button>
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

      {/* Cashfree Secure Checkout Modal */}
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
              <button
                type="button"
                onClick={() => setCashfreeModal(null)}
                className="p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 space-y-3 text-xs">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 font-mono text-[10.5px]">
                <div className="flex justify-between">
                  <span>Items Taxable:</span>
                  <span>{fmtINR(cashfreeModal.order.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST + Pkg + Delivery:</span>
                  <span>
                    {fmtINR(
                      Number(cashfreeModal.order.gstAmount) +
                        Number(cashfreeModal.order.packingCharges) +
                        Number(cashfreeModal.order.deliveryCharges)
                    )}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Round Off:</span>
                  <span>{fmtRoundOff(cashfreeModal.order.roundOff)}</span>
                </div>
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
                        active
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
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
                  <p className="text-[9.5px] font-mono text-slate-500">
                    Ref: {cashfreeModal.session.cashfreeOrderId}
                  </p>
                </div>
              )}

              {payChannel === 'UPI' && (
                <div className="space-y-1">
                  <Label className="text-[10.5px] font-bold">Enter UPI ID</Label>
                  <Input
                    value={upiIdInput}
                    onChange={(e) => setUpiIdInput(e.target.value)}
                    placeholder="customer@okicici"
                    className="h-8 font-mono text-xs"
                  />
                </div>
              )}

              {(payChannel === 'CREDIT_CARD' || payChannel === 'DEBIT_CARD') && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <Label className="text-[10.5px] font-bold">
                      {payChannel === 'CREDIT_CARD' ? 'Credit' : 'Debit'} Card Number
                    </Label>
                    <Input
                      value={cardLast4}
                      onChange={(e) => setCardLast4(e.target.value)}
                      placeholder="4111 •••• •••• 1111"
                      className="h-8 font-mono text-xs"
                    />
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
                {cfProcessing
                  ? 'Verifying...'
                  : `Complete ${fmtINR(cashfreeModal.session.payableAmount)} Payment`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
