import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, CreditCard } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR, toDateInputValue } from '../lib/format';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

const METHODS = ['UPI', 'BANK', 'NEFT', 'RTGS', 'IMPS', 'CASH', 'CARD', 'CHEQUE'];

export function PaymentsPage() {
  const [searchParams] = useSearchParams();
  const [payments, setPayments] = useState([]);
  const [summary, setSummary] = useState({ totalCollectedPaise: 0, byMethod: [] });
  const [openInvoices, setOpenInvoices] = useState([]);
  const [methodFilter, setMethodFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(Boolean(searchParams.get('invoiceId')));
  const [form, setForm] = useState({
    invoiceId: searchParams.get('invoiceId') || '',
    amountRupees: '',
    method: 'UPI',
    referenceNo: '',
    paymentDate: toDateInputValue(),
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const [pRes, sRes, iRes] = await Promise.all([
        api.get('/payments', { params: { method: methodFilter || undefined } }),
        api.get('/payments/summary'),
        api.get('/billing/invoices'),
      ]);
      setPayments(pRes.data.payments || []);
      setSummary(sRes.data);
      const payable = (iRes.data.invoices || []).filter(
        (inv) => inv.status === 'UNPAID' || inv.status === 'PARTIAL'
      );
      setOpenInvoices(payable);
      if (form.invoiceId) {
        const match = payable.find((inv) => inv.id === form.invoiceId);
        if (match && !form.amountRupees) {
          setForm((prev) => ({ ...prev, amountRupees: String(match.balancePaise / 100) }));
        }
      }
    } catch (err) {
      showToast(getApiError(err, 'Failed to load payments'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [methodFilter]);

  const selectedInvoice = openInvoices.find((i) => i.id === form.invoiceId);

  const handleInvoicePick = (id) => {
    const match = openInvoices.find((i) => i.id === id);
    setForm((prev) => ({
      ...prev,
      invoiceId: id,
      amountRupees: match ? String(match.balancePaise / 100) : '',
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/payments', {
        invoiceId: form.invoiceId,
        amountRupees: Number(form.amountRupees),
        method: form.method,
        referenceNo: form.referenceNo || null,
        paymentDate: form.paymentDate,
        notes: form.notes || null,
      });
      showToast('Payment recorded');
      setModalOpen(false);
      setForm({
        invoiceId: '',
        amountRupees: '',
        method: 'UPI',
        referenceNo: '',
        paymentDate: toDateInputValue(),
        notes: '',
      });
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Payments</h2>
          <p className="text-sm text-slate-500">
            Record full or partial payments via UPI, bank transfer, cash, card, or cheque
          </p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
          <Plus className="h-4 w-4" />
          Record Payment
        </button>
      </div>

      {/* Summary cards */}
      <div className="space-y-3">
        <div className="card flex flex-wrap items-center justify-between gap-2 px-5 py-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Total Collected</div>
          <div className="tabular-nums text-2xl font-extrabold text-emerald-700">
            {formatINR(summary.totalCollectedPaise, { decimals: 2 })}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {METHODS.map((m) => {
            const item = (summary.byMethod || []).find((x) => x.method === m);
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMethodFilter(methodFilter === m ? '' : m)}
                className={`card p-3.5 text-left transition ${
                  methodFilter === m ? 'border-brand-600 ring-2 ring-brand-500/20' : 'hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
                  <span>{m}</span>
                  <span>{item?.count || 0}x</span>
                </div>
                <div className="tabular-nums mt-1 text-base font-bold text-slate-900">
                  {formatINR(item?.amountPaise || 0)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">Payment Ledger</h3>
          <SearchableSelect
            className="input-field w-44"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
          >
            <option value="">All methods</option>
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </SearchableSelect>
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Recorded By</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Loading payments…
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-slate-700">{formatDate(p.paymentDate)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.customer?.name}</td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-slate-700">{p.invoice?.invoiceNumber}</span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="indigo">{p.method}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.referenceNo || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {p.recordedByAdmin?.displayName || p.recordedByAdmin?.username || '—'}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold text-emerald-700">
                      {formatINR(p.amountPaise, { decimals: 2 })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-100 md:hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading payments…</div>
          ) : payments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No payments recorded yet.</div>
          ) : (
            payments.map((p) => (
              <div key={p.id} className="space-y-1.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{p.customer?.name}</div>
                    <div className="font-mono text-xs text-slate-500">{p.invoice?.invoiceNumber}</div>
                  </div>
                  <span className="tabular-nums font-bold text-emerald-700">
                    {formatINR(p.amountPaise, { decimals: 2 })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{formatDate(p.paymentDate)}{p.referenceNo ? ` • ${p.referenceNo}` : ''}</span>
                  <Badge tone="indigo">{p.method}</Badge>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        size="md"
        title="Record Payment"
        subtitle="Partial payments automatically update the invoice status to PARTIAL."
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="payment-form" disabled={saving || !form.invoiceId} className="btn-primary">
              <CreditCard className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save Payment'}
            </button>
          </>
        }
      >
        <form id="payment-form" onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="label-text">Open Invoice *</label>
            <SearchableSelect
              required
              className="input-field w-full"
              value={form.invoiceId}
              onChange={(e) => handleInvoicePick(e.target.value)}
            >
              <option value="">Select unpaid or partial invoice…</option>
              {openInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNumber} — {inv.customer?.name} (Balance: {formatINR(inv.balancePaise, { decimals: 2 })})
                </option>
              ))}
            </SearchableSelect>
            {selectedInvoice && (
              <p className="mt-1 text-xs text-slate-500">
                Total: {formatINR(selectedInvoice.totalPaise, { decimals: 2 })} • Paid:{' '}
                {formatINR(selectedInvoice.paidPaise, { decimals: 2 })} • Remaining:{' '}
                <strong className="text-rose-700">{formatINR(selectedInvoice.balancePaise, { decimals: 2 })}</strong>
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label-text">Amount (INR) *</label>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                max={selectedInvoice ? selectedInvoice.balancePaise / 100 : undefined}
                className="input-field tabular-nums"
                value={form.amountRupees}
                onChange={(e) => setForm({ ...form, amountRupees: e.target.value })}
              />
            </div>
            <div>
              <label className="label-text">Payment Method *</label>
              <SearchableSelect
                className="input-field w-full"
                value={form.method}
                onChange={(e) => setForm({ ...form, method: e.target.value })}
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Payment Date *</label>
              <input
                required
                type="date"
                className="input-field"
                value={form.paymentDate}
                onChange={(e) => setForm({ ...form, paymentDate: e.target.value })}
              />
            </div>
            <div>
              <label className="label-text">Reference / UTR / Cheque #</label>
              <input
                className="input-field"
                value={form.referenceNo}
                onChange={(e) => setForm({ ...form, referenceNo: e.target.value })}
                placeholder="e.g. UTR123456789"
              />
            </div>
          </div>
          <div>
            <label className="label-text">Notes</label>
            <textarea
              rows={2}
              className="input-field"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
