import { useMemo } from 'react';
import { Lock, ShieldCheck, CreditCard, Banknote, Building2, Clock, CheckCircle2, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtINR, isOrderPaid, canPayOrder } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

function formatMethodLabel(method) {
  const m = String(method || '').toUpperCase();
  if (m.includes('UPI')) return 'Cashfree UPI / QR';
  if (m.includes('CREDIT')) return 'Cashfree Credit Card';
  if (m.includes('DEBIT')) return 'Cashfree Debit Card';
  if (m.includes('NET_BANKING')) return 'Cashfree Net Banking';
  if (m.includes('CASHFREE')) return 'Cashfree Online';
  if (m === 'COD') return 'Cash on Delivery';
  if (m === 'BANK_TRANSFER') return 'Bank Transfer';
  return method || '—';
}

function getMethodIcon(method) {
  const m = String(method || '').toUpperCase();
  if (m === 'COD') return Banknote;
  if (m === 'BANK_TRANSFER') return Building2;
  return CreditCard;
}

/**
 * Payments & Balance Page (/customer-portal/payments).
 * Responsive desktop table + mobile card layout with immutable PAID badges & Cashfree retry.
 */
export default function CustomerPortalPaymentsPage() {
  const {
    myOrders,
    myPayments = [],
    paymentConfig,
    allowedPaymentModes = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'],
    openCashfreeCheckout,
    downloadPaymentInvoicePdf,
    handleSelectOrder
  } = useCustomerPortal();

  const paymentSummary = useMemo(() => {
    let totalPaid = 0;
    let totalPending = 0;
    myOrders.forEach((o) => {
      if (o.status === 'CANCELLED' || o.status === 'QUOTATION_REJECTED') return;
      const gt = Number(o.grandTotal || 0);
      const paid = isOrderPaid(o) ? Number(o.paidAmount || 0) || gt : Number(o.paidAmount || 0);
      totalPaid += paid;
      totalPending += Math.max(0, gt - paid);
    });
    return {
      totalPaid: Number(totalPaid.toFixed(2)),
      totalPending: Number(totalPending.toFixed(2)),
      count: myOrders.filter((o) => o.status !== 'CANCELLED').length
    };
  }, [myOrders]);

  const cfConfigured = Boolean(paymentConfig?.cashfree?.configured);

  return (
    <div className="flex-1 w-full space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="rounded-xl bg-emerald-600 dark:bg-emerald-800 text-white px-3.5 py-2.5 shadow-xs">
          <div className="text-[10px] text-white/85 font-medium">Total Paid</div>
          <div className="text-lg font-black font-mono mt-0.5 leading-tight">{fmtINR(paymentSummary.totalPaid)}</div>
        </div>
        <div className="rounded-xl bg-[#C95C6E] dark:bg-[#8E3A49] text-white px-3.5 py-2.5 shadow-xs">
          <div className="text-[10px] text-white/85 font-medium">Pending Balance</div>
          <div className="text-lg font-black font-mono mt-0.5 leading-tight">
            {fmtINR(paymentSummary.totalPending)}
          </div>
        </div>
        <div className="rounded-xl bg-[#466EA5] dark:bg-[#2F4E7C] text-white px-3.5 py-2.5 shadow-xs">
          <div className="text-[10px] text-white/85 font-medium">Active Orders / Invoices</div>
          <div className="text-lg font-black font-mono mt-0.5 leading-tight">{paymentSummary.count}</div>
        </div>
      </div>

      {/* Zero-fee policy banner */}
      <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/80 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-emerald-900 dark:text-emerald-200">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          Pay by UPI, QR, debit card, credit card or net banking. No extra payment charges.
        </span>
        <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-white/80 dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800">
          {cfConfigured ? `Cashfree ${paymentConfig?.cashfree?.env || 'ACTIVE'}` : 'Online Setup Pending • COD & Bank Transfer Active'}
        </span>
      </div>

      {/* Orders Payment Status Table (Desktop) + Cards (Mobile) */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
        <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white">
            Order Payment Ledger
          </h3>
          <span className="text-[9.5px] text-slate-500">
            Paid orders are permanently locked
          </span>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 text-[9.5px] uppercase text-slate-500">
              <tr>
                <th className="py-2 px-2.5 text-left font-bold">Customer Order ID</th>
                <th className="py-2 px-2.5 text-left font-bold">Date</th>
                <th className="py-2 px-2.5 text-left font-bold">Method</th>
                <th className="py-2 px-2.5 text-left font-bold">Ref / UTR</th>
                <th className="py-2 px-2.5 text-center font-bold">Payment Status</th>
                <th className="py-2 px-2.5 text-right font-bold">Amount</th>
                <th className="py-2 px-2.5 text-right font-bold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {myOrders.map((ord) => {
                const paid = isOrderPaid(ord);
                const canPay = canPayOrder(ord) && cfConfigured && allowedPaymentModes.includes('CASHFREE_ONLINE');
                const Icon = getMethodIcon(ord.paymentMethod || ord.paymentModeSelection);
                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-2.5 font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                      {ord.orderNumber}
                    </td>
                    <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {new Date(ord.createdAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                      <span className="inline-flex items-center gap-1 font-semibold text-[10.5px]">
                        <Icon className="w-3 h-3 text-slate-400" />
                        {formatMethodLabel(ord.paymentMethod || ord.paymentModeSelection)}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 font-mono text-[10px] text-slate-500 whitespace-nowrap">
                      {ord.paymentReference || '—'}
                    </td>
                    <td className="py-2 px-2.5 text-center whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold ${
                          paid
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {paid && <Lock className="w-2.5 h-2.5" />}
                        {paid ? 'PAID' : ord.paymentStatus}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono font-bold whitespace-nowrap">
                      {fmtINR(ord.grandTotal)}
                    </td>
                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        {paid && ord.source !== 'ERP' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => downloadPaymentInvoicePdf(ord)}
                            className="h-7 px-2.5 text-[10px] border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                            title="Download locked Payment Invoice PDF"
                          >
                            <Download className="w-3 h-3 mr-1" /> Invoice PDF
                          </Button>
                        )}
                        {canPay ? (
                          <Button
                            size="sm"
                            onClick={() => openCashfreeCheckout(ord)}
                            className="h-7 px-3 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                          >
                            Pay Now
                          </Button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSelectOrder(ord)}
                            className="text-[11px] font-bold text-[#2F588C] dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            View
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {myOrders.map((ord) => {
            const paid = isOrderPaid(ord);
            const canPay = canPayOrder(ord) && cfConfigured && allowedPaymentModes.includes('CASHFREE_ONLINE');
            return (
              <div key={ord.id} className="p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400">
                    {ord.orderNumber}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-extrabold ${
                      paid
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {paid && <Lock className="w-2.5 h-2.5" />}
                    {paid ? 'PAID' : ord.paymentStatus}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span>{formatMethodLabel(ord.paymentMethod || ord.paymentModeSelection)}</span>
                  <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                    {fmtINR(ord.grandTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                  <span>{new Date(ord.createdAt).toLocaleDateString('en-IN')}{ord.paymentReference ? ` • ${ord.paymentReference}` : ''}</span>
                  <div className="inline-flex items-center gap-1.5">
                    {paid && ord.source !== 'ERP' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => downloadPaymentInvoicePdf(ord)}
                        className="h-7 px-2.5 text-[10px] border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 font-bold"
                      >
                        <Download className="w-3 h-3 mr-1" /> PDF
                      </Button>
                    )}
                    {canPay ? (
                      <Button
                        size="sm"
                        onClick={() => openCashfreeCheckout(ord)}
                        className="h-7 px-3 text-[10px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                      >
                        Pay Now
                      </Button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSelectOrder(ord)}
                        className="text-[11px] font-bold text-[#2F588C] dark:text-sky-400"
                      >
                        View
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Verified Payment Attempts / Gateway Audit Log */}
      {myPayments.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-emerald-600" />
            <h3 className="font-extrabold text-[11.5px] text-slate-900 dark:text-white">
              Transaction History ({myPayments.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-[10.5px]">
            {myPayments.slice(0, 30).map((tx) => {
              const ok = tx.status === 'PAID';
              return (
                <div key={tx.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">{tx.orderNumber}</span>
                      <span>• {tx.methodSummary || tx.gateway}</span>
                      {ok && (
                        <span className="inline-flex items-center gap-0.5 text-[9.5px] text-emerald-700 dark:text-emerald-300 font-extrabold">
                          <CheckCircle2 className="w-3 h-3" /> Verified
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      {new Date(tx.paidAt || tx.createdAt).toLocaleString('en-IN')}
                      {tx.bankReference || tx.cfPaymentId ? ` • Ref: ${tx.bankReference || tx.cfPaymentId}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-black text-slate-900 dark:text-white">
                      {fmtINR(ok ? tx.paidAmount : tx.expectedAmount)}
                    </div>
                    <div className={`text-[9.5px] font-extrabold ${ok ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {tx.status}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
