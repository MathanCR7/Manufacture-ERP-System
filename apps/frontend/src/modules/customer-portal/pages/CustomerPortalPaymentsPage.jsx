import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { fmtINR, isOrderPaid, canPayOrder } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Payments & Balance Page (/customer-portal/payments).
 */
export default function CustomerPortalPaymentsPage() {
  const { myOrders, openCashfreeCheckout, handleSelectOrder } = useCustomerPortal();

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

  return (
    <div className="flex-1 w-full space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-2xl bg-emerald-600 dark:bg-emerald-800 text-white p-4 shadow-sm">
          <div className="text-[11px] text-white/85">Total Paid</div>
          <div className="text-2xl font-black font-mono mt-1">{fmtINR(paymentSummary.totalPaid)}</div>
        </div>
        <div className="rounded-2xl bg-[#C95C6E] dark:bg-[#8E3A49] text-white p-4 shadow-sm">
          <div className="text-[11px] text-white/85">Pending Balance</div>
          <div className="text-2xl font-black font-mono mt-1">
            {fmtINR(paymentSummary.totalPending)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#466EA5] dark:bg-[#2F4E7C] text-white p-4 shadow-sm">
          <div className="text-[11px] text-white/85">Active Orders / Invoices</div>
          <div className="text-2xl font-black font-mono mt-1">{paymentSummary.count}</div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-100 dark:border-slate-800 text-[10.5px] text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-left font-bold">Order / Invoice</th>
                <th className="py-2.5 px-3 text-left font-bold">Date</th>
                <th className="py-2.5 px-3 text-left font-bold">Type</th>
                <th className="py-2.5 px-3 text-center font-bold">Payment Status</th>
                <th className="py-2.5 px-3 text-right font-bold">Amount</th>
                <th className="py-2.5 px-3 text-right font-bold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {myOrders.map((ord) => {
                const paid = isOrderPaid(ord);
                const canPay = canPayOrder(ord);
                return (
                  <tr key={ord.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#2F588C] dark:text-sky-400 whitespace-nowrap">
                      {ord.orderNumber}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {new Date(ord.createdAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {ord.source === 'ERP' ? `ERP ${ord.erpDocumentType}` : 'Store Order'}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          paid
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {paid ? 'PAID' : ord.paymentStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                      {fmtINR(ord.grandTotal)}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {canPay ? (
                        <Button
                          size="sm"
                          onClick={() => openCashfreeCheckout(ord)}
                          className="h-7 px-2.5 text-[10px] bg-emerald-600 text-white font-bold"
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
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
