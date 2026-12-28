import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Wallet,
  Clock,
  ArrowDownLeft,
  RotateCcw,
  FileSpreadsheet,
  AlertCircle,
  Receipt,
} from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR, toDateInputValue } from '../lib/format';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

const METHODS = ['UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK', 'CARD', 'CASH', 'CHEQUE'];
const ADVICE_TYPES = ['RECEIPT', 'REFUND', 'ADJUSTMENT', 'CREDIT_NOTE'];

export function PaymentAdvicePage() {
  const [tab, setTab] = useState('advices'); // advices | ledger | outstanding
  const [summary, setSummary] = useState(null);
  const [advices, setAdvices] = useState([]);
  const [outstanding, setOutstanding] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [erps, setErps] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [ledgerCustomerId, setLedgerCustomerId] = useState('');
  const [ledgerData, setLedgerData] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    customerId: '',
    erpInstanceId: '',
    adviceDate: toDateInputValue(),
    adviceType: 'RECEIPT',
    method: 'UPI',
    referenceNo: '',
    amountRupees: '',
    useAdvanceBalance: false,
    remarks: '',
  });
  const [allocMap, setAllocMap] = useState({});
  const { showToast } = useToast();

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sumRes, advRes, outRes, cRes, eRes, iRes] = await Promise.all([
        api.get('/payment-advice/summary'),
        api.get('/payment-advice', {
          params: {
            search: search || undefined,
            adviceType: typeFilter || undefined,
          },
        }),
        api.get('/payment-advice/outstanding'),
        api.get('/customers'),
        api.get('/erps'),
        api.get('/billing/invoices'),
      ]);
      setSummary(sumRes.data);
      setAdvices(advRes.data.advices || []);
      setOutstanding(outRes.data.outstanding || []);
      const custList = cRes.data.customers || [];
      setCompanies(custList);
      setErps(eRes.data.erps || []);
      setOpenInvoices(
        (iRes.data.invoices || []).filter((i) => i.status === 'UNPAID' || i.status === 'PARTIAL')
      );
      if (!ledgerCustomerId && custList.length > 0) setLedgerCustomerId(custList[0].id);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load payment advice dashboard'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadAll, 200);
    return () => clearTimeout(t);
  }, [search, typeFilter]);

  useEffect(() => {
    if (!ledgerCustomerId || tab !== 'ledger') return;
    api
      .get(`/payment-advice/ledger/${ledgerCustomerId}`)
      .then((res) => setLedgerData(res.data))
      .catch((err) => showToast(getApiError(err), 'error'));
  }, [ledgerCustomerId, tab]);

  const customerOpenInvoices = useMemo(
    () => openInvoices.filter((i) => i.customerId === form.customerId),
    [openInvoices, form.customerId]
  );
  const selectedCustomer = companies.find((c) => c.id === form.customerId);

  const totalAllocatedInput = Object.values(allocMap).reduce((s, v) => s + Number(v || 0), 0);
  const amountInput = Number(form.amountRupees || 0);
  const advAvail = form.useAdvanceBalance ? (selectedCustomer?.advanceBalancePaise || 0) / 100 : 0;
  const unallocatedAdvance =
    form.adviceType === 'RECEIPT' || form.adviceType === 'CREDIT_NOTE'
      ? Math.max(0, amountInput - Math.min(amountInput, totalAllocatedInput || customerOpenInvoices.reduce((s, i) => s + i.balancePaise / 100, 0)))
      : 0;

  const openModal = () => {
    setForm({
      customerId: companies[0]?.id || '',
      erpInstanceId: '',
      adviceDate: toDateInputValue(),
      adviceType: 'RECEIPT',
      method: 'UPI',
      referenceNo: '',
      amountRupees: '',
      useAdvanceBalance: false,
      remarks: '',
    });
    setAllocMap({});
    setModalOpen(true);
  };

  const handleSubmitAdvice = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const invoiceAllocations = Object.entries(allocMap)
        .filter(([, amt]) => Number(amt) > 0)
        .map(([invoiceId, amt]) => ({ invoiceId, amountRupees: Number(amt) }));

      const { data } = await api.post('/payment-advice', {
        ...form,
        erpInstanceId: form.erpInstanceId || null,
        amountRupees: Number(form.amountRupees || 0),
        invoiceAllocations,
      });
      showToast(`Payment advice ${data.advice.adviceNumber} recorded`);
      setModalOpen(false);
      loadAll();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const k = summary?.kpis || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Payment Advice &amp; Live Billing</h2>
          <p className="text-sm text-slate-500">
            Track live collections, customer advances, multi-invoice allocations, refunds, credit notes &amp; ledgers
          </p>
        </div>
        <button type="button" onClick={openModal} className="btn-primary">
          <Plus className="h-4 w-4" />
          Create Payment Advice
        </button>
      </div>

      {/* Live KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Total Collected</span>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-extrabold text-emerald-700">
            {formatINR(k.totalCollectedPaise || 0, { decimals: 2 })}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            This month: <strong>{formatINR(k.monthCollectedPaise || 0)}</strong>
          </div>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Outstanding Dues</span>
            <Clock className="h-4 w-4 text-rose-600" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-extrabold text-rose-700">
            {formatINR(k.outstandingPaise || 0, { decimals: 2 })}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {k.openInvoicesCount || 0} open • {k.overdueCount || 0} overdue
          </div>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Advance Received</span>
            <ArrowDownLeft className="h-4 w-4 text-brand-600" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-extrabold text-brand-700">
            {formatINR(k.advanceReceivedPaise || 0, { decimals: 2 })}
          </div>
          <div className="mt-1 text-xs text-slate-500">Unallocated credit balance</div>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Refunds &amp; Credit Notes</span>
            <RotateCcw className="h-4 w-4 text-amber-600" />
          </div>
          <div className="tabular-nums mt-2 text-2xl font-extrabold text-amber-700">
            {formatINR((k.refundsPaise || 0) + (k.creditNotesPaise || 0), { decimals: 2 })}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Refunds: {formatINR(k.refundsPaise || 0)} • CN: {formatINR(k.creditNotesPaise || 0)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'advices', label: `Payment Advices (${advices.length})`, icon: Receipt },
          { key: 'outstanding', label: `Outstanding Report (${outstanding.length})`, icon: AlertCircle },
          { key: 'ledger', label: 'Customer Ledger', icon: FileSpreadsheet },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === key
                ? 'bg-brand-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'advices' && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search advice #, UTR, or company…"
                className="input-field pl-9"
              />
            </div>
            <SearchableSelect
              className="input-field w-full sm:w-48"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">All advice types</option>
              {ADVICE_TYPES.map((t) => (
                <option key={t} value={t}>{t.replace('_', ' ')}</option>
              ))}
            </SearchableSelect>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Advice #</th>
                  <th className="px-4 py-3">Company / ERP</th>
                  <th className="px-4 py-3">Type / Mode</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Received</th>
                  <th className="px-4 py-3 text-right">Advance</th>
                  <th className="px-4 py-3 text-right">Remaining Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">Loading payment advices…</td></tr>
                ) : advices.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No payment advices recorded yet.</td></tr>
                ) : (
                  advices.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-bold text-slate-900">{a.adviceNumber}</div>
                        <div className="text-[11px] text-slate-500">{formatDate(a.adviceDate)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{a.customer?.name}</div>
                        <div className="text-xs text-slate-500">{a.erpInstance?.name || 'All ERPs'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={a.adviceType === 'REFUND' ? 'red' : a.adviceType === 'CREDIT_NOTE' ? 'amber' : 'green'}>
                            {a.adviceType.replace('_', ' ')}
                          </Badge>
                          <Badge tone="indigo">{a.method}</Badge>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{a.referenceNo || '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">
                        {formatINR(a.amountReceivedPaise, { decimals: 2 })}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-brand-700">
                        {formatINR(a.advancePaise, { decimals: 2 })}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-rose-700">
                        {formatINR(a.outstandingAfterPaise, { decimals: 2 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-slate-100 md:hidden">
            {advices.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No payment advices yet.</div>
            ) : (
              advices.map((a) => (
                <div key={a.id} className="space-y-1.5 p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-mono text-xs font-bold text-slate-900">{a.adviceNumber}</div>
                      <div className="text-sm font-semibold text-slate-800">{a.customer?.name}</div>
                    </div>
                    <Badge tone={a.adviceType === 'REFUND' ? 'red' : 'green'}>{a.adviceType.replace('_', ' ')}</Badge>
                  </div>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span>{a.method} • {formatDate(a.adviceDate)}</span>
                    <span className="tabular-nums font-bold">{formatINR(a.amountReceivedPaise, { decimals: 2 })}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'outstanding' && (
        <div className="space-y-4">
          {outstanding.length === 0 ? (
            <div className="card p-10 text-center text-sm text-emerald-700 font-semibold">
              All invoices are paid — zero outstanding balance!
            </div>
          ) : (
            outstanding.map((grp) => (
              <div key={grp.customerId} className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
                  <div>
                    <span className="font-bold text-slate-900">{grp.customerName}</span>
                    <span className="ml-2 text-xs text-slate-500">{grp.email}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    {grp.advanceBalancePaise > 0 && (
                      <Badge tone="blue">Advance: {formatINR(grp.advanceBalancePaise)}</Badge>
                    )}
                    <span className="tabular-nums text-base font-extrabold text-rose-700">
                      Due: {formatINR(grp.outstandingPaise, { decimals: 2 })}
                    </span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Invoice</th>
                        <th className="px-4 py-2">Due Date</th>
                        <th className="px-4 py-2">Final Date</th>
                        <th className="px-4 py-2 text-right">Total</th>
                        <th className="px-4 py-2 text-right">Balance</th>
                        <th className="px-4 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {grp.invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{inv.invoiceNumber}</td>
                          <td className="px-4 py-2.5">{formatDate(inv.dueDate)}</td>
                          <td className="px-4 py-2.5">{formatDate(inv.finalDate)}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(inv.totalPaise, { decimals: 2 })}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums font-bold text-rose-700">{formatINR(inv.balancePaise, { decimals: 2 })}</td>
                          <td className="px-4 py-2.5">
                            <Badge tone={inv.isPastGrace ? 'red' : inv.daysOverdue > 0 ? 'amber' : 'blue'}>
                              {inv.isPastGrace ? 'PAST GRACE' : inv.daysOverdue > 0 ? `OVERDUE ${inv.daysOverdue}d` : inv.status}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'ledger' && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div className="w-full sm:w-80">
              <SearchableSelect
                className="input-field w-full"
                value={ledgerCustomerId}
                onChange={(e) => setLedgerCustomerId(e.target.value)}
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </SearchableSelect>
            </div>
            {ledgerData && (
              <div className="flex flex-wrap gap-4 text-xs">
                <span>Billed: <strong className="tabular-nums">{formatINR(ledgerData.totalBilledPaise, { decimals: 2 })}</strong></span>
                <span>Paid: <strong className="tabular-nums text-emerald-700">{formatINR(ledgerData.totalPaidPaise, { decimals: 2 })}</strong></span>
                <span>Balance: <strong className="tabular-nums text-rose-700">{formatINR(ledgerData.closingBalancePaise, { decimals: 2 })}</strong></span>
                <span>Advance: <strong className="tabular-nums text-brand-700">{formatINR(ledgerData.customer?.advanceBalancePaise || 0, { decimals: 2 })}</strong></span>
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Debit</th>
                  <th className="px-4 py-3 text-right">Credit</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(ledgerData?.ledger || []).length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-500">No ledger entries yet.</td></tr>
                ) : (
                  (ledgerData?.ledger || []).map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2.5 text-xs">{formatDate(row.date)}</td>
                      <td className="px-4 py-2.5"><Badge tone={row.type === 'PAYMENT' ? 'green' : row.type === 'REFUND' ? 'red' : 'slate'}>{row.type}</Badge></td>
                      <td className="px-4 py-2.5 font-mono text-xs">{row.reference}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{row.description}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-xs">{row.debitPaise ? formatINR(row.debitPaise, { decimals: 2 }) : '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-xs text-emerald-700">{row.creditPaise ? formatINR(row.creditPaise, { decimals: 2 }) : '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-xs font-bold">{formatINR(row.runningBalancePaise, { decimals: 2 })}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create Payment Advice Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create Payment Advice"
        subtitle="Allocate receipts across one or multiple invoices, capture unallocated advance, refunds, or credit notes."
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" form="advice-form" disabled={saving || !form.customerId} className="btn-primary">
              {saving ? 'Recording…' : 'Save Payment Advice'}
            </button>
          </>
        }
      >
        <form id="advice-form" onSubmit={handleSubmitAdvice} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label-text">Customer *</label>
              <SearchableSelect
                required
                className="input-field w-full"
                value={form.customerId}
                onChange={(e) => {
                  setForm({ ...form, customerId: e.target.value });
                  setAllocMap({});
                }}
              >
                <option value="">Select company…</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">ERP Instance (optional)</label>
              <SearchableSelect
                className="input-field w-full"
                value={form.erpInstanceId}
                onChange={(e) => setForm({ ...form, erpInstanceId: e.target.value })}
              >
                <option value="">All / Consolidated</option>
                {erps.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Advice Type</label>
              <SearchableSelect
                className="input-field w-full"
                value={form.adviceType}
                onChange={(e) => setForm({ ...form, adviceType: e.target.value })}
              >
                <option value="RECEIPT">Receipt (Payment Received)</option>
                <option value="CREDIT_NOTE">Credit Note Adjustment</option>
                <option value="ADJUSTMENT">Manual Adjustment</option>
                <option value="REFUND">Refund Paid Out</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Payment Mode</label>
              <SearchableSelect
                className="input-field w-full"
                value={form.method}
                onChange={(e) => setForm({ ...form, method: e.target.value })}
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Advice Date *</label>
              <input required type="date" className="input-field" value={form.adviceDate} onChange={(e) => setForm({ ...form, adviceDate: e.target.value })} />
            </div>
            <div>
              <label className="label-text">Amount Received / Adjusted (INR)</label>
              <input type="number" min="0" step="0.01" className="input-field tabular-nums" value={form.amountRupees} onChange={(e) => setForm({ ...form, amountRupees: e.target.value })} placeholder="0.00" />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Transaction Ref / UTR / Gateway ID</label>
              <input className="input-field" value={form.referenceNo} onChange={(e) => setForm({ ...form, referenceNo: e.target.value })} placeholder="e.g. UTR1234567890" />
            </div>
          </div>

          {selectedCustomer && (selectedCustomer.advanceBalancePaise || 0) > 0 && form.adviceType !== 'REFUND' && (
            <label className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <input
                type="checkbox"
                checked={form.useAdvanceBalance}
                onChange={(e) => setForm({ ...form, useAdvanceBalance: e.target.checked })}
                className="h-4 w-4 rounded text-brand-600"
              />
              Apply available customer advance balance ({formatINR(selectedCustomer.advanceBalancePaise, { decimals: 2 })})
            </label>
          )}

          {customerOpenInvoices.length > 0 && form.adviceType !== 'REFUND' && (
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase text-slate-500">
                <span>Allocate to Open Invoices (leave empty for auto FIFO)</span>
              </div>
              <div className="space-y-2">
                {customerOpenInvoices.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono font-semibold">{inv.invoiceNumber}</span>
                      <span className="ml-2 text-slate-500">Bal: {formatINR(inv.balancePaise, { decimals: 2 })}</span>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      max={inv.balancePaise / 100}
                      placeholder="0.00"
                      value={allocMap[inv.id] || ''}
                      onChange={(e) => setAllocMap({ ...allocMap, [inv.id]: e.target.value })}
                      className="input-field w-32 py-1 text-right tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center text-xs">
            <div>
              <div className="text-slate-500">Pool Available</div>
              <div className="tabular-nums font-bold text-slate-900">₹{(amountInput + advAvail).toFixed(2)}</div>
            </div>
            <div>
              <div className="text-slate-500">Explicitly Allocated</div>
              <div className="tabular-nums font-bold text-emerald-700">₹{totalAllocatedInput.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-slate-500">Excess → Advance</div>
              <div className="tabular-nums font-bold text-brand-700">₹{unallocatedAdvance.toFixed(2)}</div>
            </div>
          </div>

          <div>
            <label className="label-text">Remarks</label>
            <textarea rows={2} className="input-field" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
