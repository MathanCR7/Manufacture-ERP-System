import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LogOut,
  AlertTriangle,
  ShieldCheck,
  X,
  CreditCard,
  Banknote,
  Building2,
  CheckCircle2,
  Copy,
  Check,
  Lock,
  Loader2,
  Info,
  Download
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import CustomerPortalBillingBreakdown from './CustomerPortalBillingBreakdown';
import CustomerPortalNotificationPopup from './CustomerPortalNotificationPopup';
import { PORTAL_BRAND_NAME, fmtINR } from '../constants/portalConstants';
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
    checkoutModalOpen,
    setCheckoutModalOpen,
    selectedPaymentMode,
    allowedPaymentModes = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'],
    setSelectedPaymentMode,
    confirmCheckoutOrder,
    paymentConfig,
    bankDetails: ctxBankDetails,
    paymentReceiptModal,
    setPaymentReceiptModal,
    deliveryAddress,
    cfProcessing,
    confirmCashfreePayment,
    closeCashfreeModal,
    downloadPaymentInvoicePdf
  } = useCustomerPortal();

  const [copiedField, setCopiedField] = useState('');
  const copyText = (key, value) => {
    if (!value) return;
    navigator.clipboard?.writeText(String(value));
    setCopiedField(key);
    setTimeout(() => setCopiedField(''), 1500);
  };

  const cfConfigured = Boolean(paymentConfig?.cashfree?.configured);
  const bankDetails = ctxBankDetails || paymentConfig?.bankDetails || {};
  const grandTotal = Number(cartTotals?.estimatedTotal || 0);
  const allowOnline = allowedPaymentModes.includes('CASHFREE_ONLINE');
  const allowCod = allowedPaymentModes.includes('COD');
  const allowBank = allowedPaymentModes.includes('BANK_TRANSFER');
  const isSingleAllowedMode = allowedPaymentModes.length === 1;

  return (
    <>
      {/* Cookie-backed Notification Popup Alert */}
      <CustomerPortalNotificationPopup />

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
                    <strong>{PORTAL_BRAND_NAME}</strong>?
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

      {/* Checkout & Payment Gateway Selection Modal (Responsive Mobile/Tablet/Desktop) */}
      <AnimatePresence>
        {checkoutModalOpen && (
          <div className="fixed inset-0 z-[110] bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden"
            >
              <div className="px-3.5 py-2.5 bg-gradient-to-r from-[#064635] to-[#0D7A5F] text-white flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7.5 h-7.5 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-200" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-black text-[12.5px] truncate">Select Payment Method</h3>
                    <p className="text-[9.5px] text-emerald-100 truncate">
                      {cartTotals.lineCount} product(s) • {cartTotals.count} unit(s) • Zero extra payment charge
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={cfProcessing}
                  onClick={() => setCheckoutModalOpen(false)}
                  className="p-1 rounded-lg hover:bg-white/15 cursor-pointer disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 overflow-y-auto space-y-2.5 flex-1 min-h-0">
                {/* Summary */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 p-2.5">
                  <CustomerPortalBillingBreakdown
                    breakdown={cartTotals.breakdown}
                    compact
                    showCurrencySuffix
                    labelGrandTotal="Total Payable"
                  />
                  {deliveryAddress && (
                    <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[10.5px] text-slate-600 dark:text-slate-400">
                      <span className="font-bold text-slate-700 dark:text-slate-300">Deliver to: </span>
                      {deliveryAddress}
                    </div>
                  )}
                </div>

                {/* Single-price policy banner (exact PDF rule #1 & #8) */}
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 flex items-start gap-2 text-[10.5px] text-emerald-900 dark:text-emerald-200">
                  <Info className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Total payable: {fmtINR(grandTotal)}.</strong>{' '}
                    {isSingleAllowedMode
                      ? 'This is the enabled payment method configured for your account. No extra payment charges.'
                      : 'Choose any payment option enabled for your account. No extra payment charges.'}
                  </span>
                </div>

                {/* Per-Account Allowed Payment Options */}
                <div className="space-y-2.5">
                  {/* Option 1: Cashfree Online Payment */}
                  {allowOnline && (
                  <button
                    type="button"
                    disabled={!cfConfigured || cfProcessing}
                    onClick={() => setSelectedPaymentMode('CASHFREE_ONLINE')}
                    className={`w-full text-left p-3.5 rounded-xl border-2 transition-all flex items-start gap-3 ${
                      !cfConfigured
                        ? 'opacity-70 border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 cursor-not-allowed'
                        : selectedPaymentMode === 'CASHFREE_ONLINE'
                          ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 shadow-xs cursor-pointer'
                          : 'border-slate-200 dark:border-slate-800 hover:border-emerald-300 cursor-pointer'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      selectedPaymentMode === 'CASHFREE_ONLINE' && cfConfigured
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                    }`}>
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-black text-xs text-slate-900 dark:text-white">
                          Pay Online (Cashfree)
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                          ₹0 Extra Charge
                        </span>
                        {!cfConfigured && (
                          <span className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            Setup Pending (.env keys)
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                        UPI, QR Code, Debit Card, Credit Card &amp; Net Banking. Order is placed <strong>only after</strong> Cashfree verifies payment ID &amp; exact amount (locked <strong>PAID</strong>). If cancelled, your cart stays saved.
                      </p>
                    </div>
                  </button>
                  )}

                  {/* Option 2: Cash on Delivery */}
                  {allowCod && (
                  <button
                    type="button"
                    disabled={cfProcessing}
                    onClick={() => setSelectedPaymentMode('COD')}
                    className={`w-full text-left p-3.5 rounded-xl border-2 transition-all flex items-start gap-3 cursor-pointer ${
                      selectedPaymentMode === 'COD'
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 hover:border-emerald-300'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      selectedPaymentMode === 'COD'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300'
                    }`}>
                      <Banknote className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-black text-xs text-slate-900 dark:text-white">
                        Cash on Delivery (COD)
                      </div>
                      <p className="text-[10.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Pay when your shipment arrives. Once received and verified by our team, payment status is locked <strong>PAID</strong>.
                      </p>
                    </div>
                  </button>
                  )}

                  {/* Option 3: Manual Bank Transfer */}
                  {allowBank && (
                  <button
                    type="button"
                    disabled={cfProcessing}
                    onClick={() => setSelectedPaymentMode('BANK_TRANSFER')}
                    className={`w-full text-left p-3.5 rounded-xl border-2 transition-all flex items-start gap-3 cursor-pointer ${
                      selectedPaymentMode === 'BANK_TRANSFER'
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 hover:border-emerald-300'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      selectedPaymentMode === 'BANK_TRANSFER'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                    }`}>
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-black text-xs text-slate-900 dark:text-white">
                        Bank Transfer (NEFT / RTGS / IMPS)
                      </div>
                      <p className="text-[10.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Transfer directly to our business current account and enter your Order ID in remarks. Marked <strong>PAID</strong> after bank statement verification &amp; UTR entry.
                      </p>
                      {bankDetails?.configured && (bankDetails.bankName || bankDetails.accountNo) && (
                        <div className="mt-1.5 text-[10px] font-mono font-semibold text-indigo-700 dark:text-indigo-300 truncate">
                          {bankDetails.bankName}{bankDetails.accountNo ? ` • A/C: ${bankDetails.accountNo}` : ''}{bankDetails.ifsc ? ` • IFSC: ${bankDetails.ifsc}` : ''}
                        </div>
                      )}
                    </div>
                  </button>
                  )}
                </div>

                {/* Inline Bank Details Preview when Bank Transfer selected */}
                {allowBank && selectedPaymentMode === 'BANK_TRANSFER' && (
                  <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 p-3 space-y-2 text-[11px]">
                    <div className="font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5" /> Business Current Account Details
                    </div>
                    {bankDetails.configured ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {bankDetails.accountName && (
                          <div>
                            <div className="text-[9.5px] uppercase text-slate-500 font-bold">Account Name</div>
                            <div className="font-bold text-slate-900 dark:text-white">{bankDetails.accountName}</div>
                          </div>
                        )}
                        {bankDetails.bankName && (
                          <div>
                            <div className="text-[9.5px] uppercase text-slate-500 font-bold">Bank / Branch</div>
                            <div className="font-bold text-slate-900 dark:text-white">
                              {bankDetails.bankName}{bankDetails.branch ? ` • ${bankDetails.branch}` : ''}
                            </div>
                          </div>
                        )}
                        {bankDetails.accountNo && (
                          <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-indigo-100 dark:border-indigo-900">
                            <div>
                              <div className="text-[9px] uppercase text-slate-500 font-bold">Account No.</div>
                              <div className="font-mono font-black text-slate-900 dark:text-white">{bankDetails.accountNo}</div>
                            </div>
                            <button type="button" onClick={() => copyText('acc', bankDetails.accountNo)} className="text-indigo-600 cursor-pointer">
                              {copiedField === 'acc' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        )}
                        {bankDetails.ifsc && (
                          <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-indigo-100 dark:border-indigo-900">
                            <div>
                              <div className="text-[9px] uppercase text-slate-500 font-bold">IFSC Code</div>
                              <div className="font-mono font-black text-slate-900 dark:text-white">{bankDetails.ifsc}</div>
                            </div>
                            <button type="button" onClick={() => copyText('ifsc', bankDetails.ifsc)} className="text-indigo-600 cursor-pointer">
                              {copiedField === 'ifsc' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        )}
                        {bankDetails.upiVpa && (
                          <div className="sm:col-span-2 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-indigo-100 dark:border-indigo-900">
                            <div>
                              <div className="text-[9px] uppercase text-slate-500 font-bold">UPI ID</div>
                              <div className="font-mono font-black text-slate-900 dark:text-white">{bankDetails.upiVpa}</div>
                            </div>
                            <button type="button" onClick={() => copyText('upi', bankDetails.upiVpa)} className="text-indigo-600 cursor-pointer">
                              {copiedField === 'upi' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-slate-600 dark:text-slate-300">
                        Place your order now to receive your unique <strong>Customer Order ID (CP…)</strong>. Our accounts team will confirm our current account details.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col-reverse sm:flex-row justify-end gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={cfProcessing}
                  onClick={() => setCheckoutModalOpen(false)}
                  className="h-8 text-[11px] cursor-pointer"
                >
                  Back to Cart
                </Button>
                <Button
                  size="sm"
                  disabled={cfProcessing || (selectedPaymentMode === 'CASHFREE_ONLINE' && !cfConfigured)}
                  onClick={confirmCheckoutOrder}
                  className="h-8 px-4 rounded-lg bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
                >
                  {cfProcessing ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Processing...
                    </span>
                  ) : selectedPaymentMode === 'CASHFREE_ONLINE' ? (
                    `Pay ${fmtINR(grandTotal)} Online`
                  ) : selectedPaymentMode === 'BANK_TRANSFER' ? (
                    `Place Order • Bank Transfer (${fmtINR(grandTotal)})`
                  ) : (
                    `Place Order • Cash on Delivery (${fmtINR(grandTotal)})`
                  )}
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Cashfree Server Verification Overlay (Hosted Checkout runs in Cashfree SDK v3 modal — no raw card fields in ERP) */}
      {cashfreeModal && (
        <div className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="p-3.5 bg-gradient-to-r from-[#064E3B] to-[#0D9488] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-200" />
                <div>
                  <h3 className="font-black text-xs">Cashfree Secure Checkout</h3>
                  <p className="text-[10px] text-emerald-100">
                    {cashfreeModal.isPreOrder
                      ? `Cart Saved • ${cashfreeModal.session?.env}`
                      : `Order ${cashfreeModal.order?.orderNumber} • ${cashfreeModal.session?.env}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={cfProcessing}
                onClick={() => (closeCashfreeModal ? closeCashfreeModal() : setCashfreeModal(null))}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-center space-y-3">
              <Loader2 className="w-8 h-8 mx-auto text-emerald-600 animate-spin" />
              <div>
                <div className="font-black text-sm text-slate-900 dark:text-white">
                  {fmtINR(cashfreeModal.session?.payableAmount || cashfreeModal.order?.grandTotal)}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                  {cashfreeModal.isPreOrder
                    ? 'Complete your payment securely on the Cashfree popup. Your order will be placed ONLY after Cashfree confirms your payment ID and exact amount. If cancelled or dropped, your cart stays saved.'
                    : 'Complete your payment securely on the Cashfree checkout popup. We will verify the exact amount & status with the server automatically.'}
                </p>
              </div>
              <Button
                disabled={cfProcessing}
                onClick={confirmCashfreePayment}
                variant="outline"
                size="sm"
                className="w-full h-8 text-xs font-bold cursor-pointer"
              >
                {cfProcessing ? 'Verifying with Cashfree...' : 'Re-Check Payment Status'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Order & Payment Receipt Confirmation Modal */}
      <AnimatePresence>
        {paymentReceiptModal && (
          <div className="fixed inset-0 z-[125] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className={`p-4 text-white flex items-center gap-3 ${
                paymentReceiptModal.tone === 'paid'
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-600'
                  : paymentReceiptModal.tone === 'bank'
                    ? 'bg-gradient-to-r from-indigo-600 to-blue-600'
                    : 'bg-gradient-to-r from-[#064635] to-[#0D7A5F]'
              }`}>
                <CheckCircle2 className="w-7 h-7 shrink-0" />
                <div>
                  <h4 className="font-black text-sm">{paymentReceiptModal.title}</h4>
                  <p className="text-[11px] text-white/90 font-mono">
                    {paymentReceiptModal.orderNumber}
                  </p>
                </div>
              </div>
              <div className="p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between py-2 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                  <span className="text-slate-500 font-semibold">Amount</span>
                  <span className="font-mono font-black text-base text-slate-900 dark:text-white">
                    {fmtINR(paymentReceiptModal.amount)}
                  </span>
                </div>
                <div className="space-y-1.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Method</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-right">{paymentReceiptModal.methodSummary}</span>
                  </div>
                  {paymentReceiptModal.reference && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Payment Ref / UTR</span>
                      <button
                        type="button"
                        onClick={() => copyText('ref', paymentReceiptModal.reference)}
                        className="font-mono font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {paymentReceiptModal.reference}
                        {copiedField === 'ref' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  )}
                  {paymentReceiptModal.locked && (
                    <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-bold pt-1">
                      <Lock className="w-3.5 h-3.5" /> Status: PAID (Locked permanently)
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {paymentReceiptModal.message}
                </p>
              </div>
              <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
                {paymentReceiptModal.locked && paymentReceiptModal.orderId && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadPaymentInvoicePdf(paymentReceiptModal.orderId, paymentReceiptModal.orderNumber)}
                    className="h-8 px-3 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 font-bold text-xs cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" /> Download Payment Invoice (PDF)
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => setPaymentReceiptModal(null)}
                  className="h-8 px-4 bg-[#064635] hover:bg-[#0B5D47] text-white font-bold text-xs cursor-pointer"
                >
                  Done
                </Button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
