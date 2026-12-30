import { useState } from 'react';
import { X, Lock, CreditCard, Save, Loader2, ShieldCheck, AlertCircle } from 'lucide-react';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SearchableSelect from '@/components/ui/SearchableSelect';

const PAYMENT_MODES = [
  'UPI / QR',
  'Bank Transfer / NEFT',
  'Cash',
  'Cheque',
  'Credit Card',
  'Debit Card',
  'Cashfree Online',
  'Cash on Delivery'
];

const PAYMENT_TERMS_OPTIONS = [
  'Immediate / PAID',
  'Net 7',
  'Net 15',
  'Net 30',
  'Net 45',
  'Advance Received',
  'Due on Receipt'
];

const fmtINR = (v) =>
  `₹${Number(v || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

function buildInitialForm(order) {
  const grandTotal = Number(order?.grandTotal || order?.totalSubtotal || 0);
  const st = String(order?.paymentStatus || 'PENDING').trim().toUpperCase();
  const mappedSt =
    st === 'SUCCESS'
      ? 'PAID'
      : st === 'PARTIALLY_PAID'
        ? 'PARTIAL'
        : ['PAID', 'PARTIAL', 'PENDING', 'UNPAID'].includes(st)
          ? st
          : 'PENDING';
  return {
    paymentStatus: mappedSt,
    paymentMode: order?.paymentMode || order?.paymentMethod || 'Bank Transfer / NEFT',
    paymentTerms: order?.paymentTerms || (mappedSt === 'PAID' ? 'Immediate / PAID' : 'Net 30'),
    amountPaid: String(mappedSt === 'PAID' ? (Number(order?.amountPaid || 0) || grandTotal) : Number(order?.amountPaid || 0))
  };
}

function PaymentStatusEditModalContent({ onClose, order, customerOrderId, onSaved }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(() => buildInitialForm(order));

  const currentStatusUpper = String(order?.paymentStatus || 'PENDING').trim().toUpperCase();
  const isAlreadyPaid = ['PAID', 'SUCCESS'].includes(currentStatusUpper);
  const grandTotal = Number(order?.grandTotal || order?.totalSubtotal || 0);

  const handleStatusChange = (nextStatus) => {
    setForm((prev) => ({
      ...prev,
      paymentStatus: nextStatus,
      paymentTerms: nextStatus === 'PAID' ? 'Immediate / PAID' : prev.paymentTerms,
      amountPaid:
        nextStatus === 'PAID'
          ? String(grandTotal)
          : nextStatus === 'UNPAID' || nextStatus === 'PENDING'
            ? '0'
            : prev.amountPaid
    }));
    if (error) setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isAlreadyPaid) {
      onClose();
      return;
    }

    const paidNum = Number(form.amountPaid || 0);
    if (!Number.isFinite(paidNum) || paidNum < 0) {
      setError('Paid amount must be a valid non-negative number.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        paymentStatus: form.paymentStatus,
        paymentMode: form.paymentMode,
        paymentTerms: form.paymentStatus === 'PAID' ? 'PAID' : form.paymentTerms,
        amountPaid: form.paymentStatus === 'PAID' ? Math.max(paidNum, grandTotal) : paidNum
      };
      const res = await api.patch(`/orders/${order.id}/update-details`, payload);
      if (onSaved) onSaved(order.id, res.data || payload);
      Swal.fire({
        icon: 'success',
        title: form.paymentStatus === 'PAID' ? 'Marked PAID & Locked!' : 'Payment Status Updated',
        text: `Only payment settlement was updated${customerOrderId ? ` for ${customerOrderId}` : ''}. All other invoice details remain locked.`,
        timer: 2200,
        showConfirmButton: false
      });
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err.message || 'Failed to update payment status.');
    } finally {
      setSaving(false);
    }
  };

  const partyName = order.customerName || order.customer?.name || 'Customer';
  const displayRef = customerOrderId || 'Invoice';

  return (
    <div
      className="fixed inset-0 z-[115] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              {isAlreadyPaid ? <Lock className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black truncate">
                {isAlreadyPaid ? 'Payment Status (Locked PAID)' : 'Edit Payment Status Only'}
              </h3>
              <p className="text-[10.5px] text-amber-50 truncate font-mono">
                {displayRef} • {partyName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            aria-label="Close payment status dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          {/* Read-only Invoice Snapshot */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3 h-3 text-amber-500" /> Fixed Document Details
              </span>
              <span>{order.type} • {order.status}</span>
            </div>
            <div className="flex items-center justify-between pt-0.5">
              <span className="font-bold text-slate-700 dark:text-slate-200 truncate">{partyName}</span>
              <span className="font-mono font-black text-sm text-slate-900 dark:text-white shrink-0">
                {fmtINR(grandTotal)}
              </span>
            </div>
            <div className="text-[10px] text-slate-500">
              Items, quantities, prices, GST, discounts, and dates cannot be modified on Invoiced / Delivered documents.
            </div>
          </div>

          {isAlreadyPaid && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3 flex items-start gap-2 text-[11px] text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Permanent PAID Lock Active.</strong> This document is verified <strong>PAID ({fmtINR(order.amountPaid || grandTotal)})</strong> and cannot be reverted to Unpaid, Pending, or Partial.
              </span>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-start gap-2 text-[11px] font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-[11px] font-bold">Payment Status</Label>
              <SearchableSelect
                disabled={isAlreadyPaid}
                value={isAlreadyPaid ? 'PAID' : form.paymentStatus}
                onChange={(e) => handleStatusChange(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold disabled:opacity-60"
              >
                <option value="PAID">PAID (Permanent Lock)</option>
                {!isAlreadyPaid && <option value="PARTIAL">PARTIAL</option>}
                {!isAlreadyPaid && <option value="PENDING">PENDING</option>}
                {!isAlreadyPaid && <option value="UNPAID">UNPAID</option>}
              </SearchableSelect>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold">Payment Mode</Label>
                <SearchableSelect
                  disabled={isAlreadyPaid}
                  value={form.paymentMode}
                  onChange={(e) => setForm((prev) => ({ ...prev, paymentMode: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold disabled:opacity-60"
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </SearchableSelect>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-bold">Amount Paid (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={isAlreadyPaid}
                  value={form.amountPaid}
                  onChange={(e) => setForm((prev) => ({ ...prev, amountPaid: e.target.value }))}
                  className="h-9 text-xs font-mono font-bold disabled:opacity-60"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-bold">Payment Terms</Label>
              <SearchableSelect
                disabled={isAlreadyPaid}
                value={isAlreadyPaid ? 'Immediate / PAID' : form.paymentTerms}
                onChange={(e) => setForm((prev) => ({ ...prev, paymentTerms: e.target.value }))}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold disabled:opacity-60"
              >
                {PAYMENT_TERMS_OPTIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </SearchableSelect>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving} className="h-8.5 px-3.5 text-xs cursor-pointer">
              {isAlreadyPaid ? 'Close' : 'Cancel'}
            </Button>
            {!isAlreadyPaid && (
              <Button
                type="submit"
                size="sm"
                disabled={saving}
                className="h-8.5 px-4 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 mr-1" /> Save Payment Status
                  </>
                )}
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Payment-Status-Only Edit Modal for Delivered & Invoiced documents on /sales/list.
 * Remounts cleanly per order via `key` so no effect-driven setState is needed.
 */
export default function PaymentStatusEditModal({ isOpen, onClose, order, customerOrderId, onSaved }) {
  if (!isOpen || !order) return null;
  return (
    <PaymentStatusEditModalContent
      key={order.id}
      onClose={onClose}
      order={order}
      customerOrderId={customerOrderId}
      onSaved={onSaved}
    />
  );
}
