import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  FileText,
  Download,
  Mail,
  Printer,
  Ban,
  Zap,
  Eye,
  CreditCard,
  Search,
} from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { Modal } from '../components/Modal';
import { useToast } from '../context/ToastContext';

export function BillingPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [companies, setCompanies] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(searchParams.get('customerId') || '');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [invoices, setInvoices] = useState([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [cycleFilter, setCycleFilter] = useState('');
  const [search, setSearch] = useState('');

  const [activeInvoice, setActiveInvoice] = useState(null);
  const [voidModal, setVoidModal] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadCompanies = async () => {
    const { data } = await api.get('/customers');
    const list = data.customers || [];
    setCompanies(list);
    if (!selectedCustomerId && list.length > 0) {
      setSelectedCustomerId(list[0].id);
    }
  };

  const loadInvoices = async () => {
    setInvoicesLoading(true);
    try {
      const { data } = await api.get('/billing/invoices', {
        params: {
          status: statusFilter || undefined,
          billingCycle: cycleFilter || undefined,
          search: search || undefined,
        },
      });
      setInvoices(data.invoices || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load invoices'), 'error');
    } finally {
      setInvoicesLoading(false);
    }
  };

  const loadPreview = async (customerId) => {
    if (!customerId) {
      setPreview(null);
      return;
    }
    setPreviewLoading(true);
    try {
      const { data } = await api.get(`/billing/preview/${customerId}`);
      setPreview(data.preview);
    } catch (err) {
      showToast(getApiError(err, 'Failed to preview invoice'), 'error');
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    loadCompanies().catch((err) => showToast(getApiError(err), 'error'));
  }, []);

  useEffect(() => {
    if (selectedCustomerId) loadPreview(selectedCustomerId);
  }, [selectedCustomerId]);

  useEffect(() => {
    const t = setTimeout(loadInvoices, 200);
    return () => clearTimeout(t);
  }, [statusFilter, cycleFilter, search]);

  const handleGenerateSingle = async () => {
    if (!selectedCustomerId) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/billing/invoices/generate/${selectedCustomerId}`, {});
      showToast(`Invoice ${data.invoice.invoiceNumber} created`);
      loadInvoices();
      loadCompanies();
      loadPreview(selectedCustomerId);
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateDue = async () => {
    if (!window.confirm('Generate invoices for all active companies whose next billing date is due today or earlier?')) {
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post('/billing/invoices/generate-due');
      showToast(
        `Checked ${data.checked} due company(s): ${data.generated.length} created, ${data.skipped.length} skipped.`
      );
      loadInvoices();
      loadCompanies();
      if (selectedCustomerId) loadPreview(selectedCustomerId);
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openInvoiceDetail = async (id) => {
    try {
      const { data } = await api.get(`/billing/invoices/${id}`);
      setActiveInvoice(data.invoice);
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const handleEmailInvoice = async (inv) => {
    setBusy(true);
    try {
      const { data } = await api.post(`/billing/invoices/${inv.id}/email`, {});
      showToast(data.message, data.devLogged ? 'info' : 'success');
      loadInvoices();
      if (activeInvoice?.id === inv.id) openInvoiceDetail(inv.id);
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVoidSubmit = async (e) => {
    e.preventDefault();
    if (!voidModal) return;
    setBusy(true);
    try {
      await api.post(`/billing/invoices/${voidModal.id}/void`, { reason: voidReason });
      showToast(`Invoice ${voidModal.invoiceNumber} voided`);
      setVoidModal(null);
      setVoidReason('');
      setActiveInvoice(null);
      loadInvoices();
      loadCompanies();
      if (selectedCustomerId) loadPreview(selectedCustomerId);
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const renderSnapshot = (snap) => {
    if (!snap) return null;
    const roles = snap.roleSummary || [];
    const users = snap.userLines || [];
    return (
      <div className="grid gap-5 lg:grid-cols-2">
        <div>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            Role-wise Summary
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Role</th>
                  <th className="px-3 py-2 text-center font-semibold">Qty</th>
                  <th className="px-3 py-2 text-right font-semibold">Rate</th>
                  <th className="px-3 py-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roles.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-slate-400">
                      No billable roles
                    </td>
                  </tr>
                ) : (
                  roles.map((r) => (
                    <tr key={r.roleId || r.roleCode}>
                      <td className="px-3 py-2 font-medium text-slate-800">{r.roleName}</td>
                      <td className="px-3 py-2 text-center tabular-nums">{r.count}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                        {formatINR(r.periodUnitPricePaise ?? r.monthlyUnitPricePaise)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                        {formatINR(r.amountPaise)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
            User-wise Breakdown ({snap.terms?.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global'})
          </h4>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">User &amp; ERP Access</th>
                  <th className="px-3 py-2 text-right font-semibold">Charge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="px-3 py-4 text-center text-slate-400">
                      No active billable users
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.userId}>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">{u.fullName}</div>
                        <div className="mt-0.5 space-y-0.5 text-[11px] text-slate-500">
                          {(u.assignedAccesses || []).map((a, i) => (
                            <div key={i}>
                              {a.erpName}: <strong>{a.roleName}</strong> (ID: {a.externalUserId}){' '}
                              {a.isOverride && (
                                <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">
                                  Manual
                                </span>
                              )}{' '}
                              {a.isCharged ? (
                                <span className="whitespace-nowrap font-semibold text-brand-600">• Billed</span>
                              ) : (
                                <span className="whitespace-nowrap text-slate-400">• Included</span>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right align-top tabular-nums font-semibold text-slate-900">
                        {formatINR(u.periodPricePaise)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Billing &amp; Invoices</h2>
          <p className="text-sm text-slate-500">
            Preview role-wise and user-wise charges, generate advance invoices, PDF export &amp; email
          </p>
        </div>
        <button type="button" disabled={busy} onClick={handleGenerateDue} className="btn-secondary">
          <Zap className="h-4 w-4 text-amber-600" />
          Generate All Due Invoices
        </button>
      </div>

      {/* Live Preview Card */}
      <div className="card p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div className="w-full max-w-sm">
            <label htmlFor="preview-customer-select" className="label-text">Preview Next Invoice For Company</label>
            <select
              id="preview-customer-select"
              className="input-field"
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
            >
              <option value="">Select a company…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.billingCycle} • {c.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global'})
                </option>
              ))}
            </select>
          </div>
          {preview && (
            <button type="button" disabled={busy} onClick={handleGenerateSingle} className="btn-primary">
              <FileText className="h-4 w-4" />
              Create Invoice ({formatINR(preview.totalPaise, { decimals: 2 })})
            </button>
          )}
        </div>

        {previewLoading ? (
          <div className="py-8 text-center text-sm text-slate-500">Calculating preview…</div>
        ) : preview ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
              <Badge tone="indigo">{preview.billingCycle}</Badge>
              <Badge tone="slate">{preview.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global (Highest Role)'}</Badge>
              <span className="whitespace-nowrap">
                Period: <strong>{formatDate(preview.periodStart)}</strong> &ndash;{' '}
                <strong>{formatDate(preview.periodEnd)}</strong>
              </span>
              <span className="whitespace-nowrap">
                Due: <strong>{formatDate(preview.dueDate)}</strong>
              </span>
              <span className="whitespace-nowrap">
                Billable: <strong>{preview.billableUserCount} user(s)</strong> ({preview.billableSeatCount} seat(s))
              </span>
            </div>

            {renderSnapshot(preview.priceSnapshot)}

            <div className="ml-auto w-full max-w-xs space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Base Fee</span>
                <span className="tabular-nums">{formatINR(preview.baseFeePaise, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>User Charges</span>
                <span className="tabular-nums">{formatINR(preview.userChargesPaise, { decimals: 2 })}</span>
              </div>
              {preview.discountPaise > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Yearly Discount</span>
                  <span className="tabular-nums">-{formatINR(preview.discountPaise, { decimals: 2 })}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-medium text-slate-800">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatINR(preview.subtotalPaise, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST ({preview.gstPercent}%)</span>
                <span className="tabular-nums">{formatINR(preview.gstAmountPaise, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between border-t-2 border-slate-900 pt-2 text-base font-extrabold text-slate-900">
                <span>Total</span>
                <span className="tabular-nums">{formatINR(preview.totalPaise, { decimals: 2 })}</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-6 text-center text-sm text-slate-500">Select a company to preview its next invoice.</div>
        )}
      </div>

      {/* Invoices List */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">Issued Invoices</h3>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="invoice-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice # or company…"
                aria-label="Search invoices"
                className="input-field w-full pl-9"
              />
            </div>
            <select
              id="invoice-status-filter"
              aria-label="Filter invoices by status"
              className="input-field w-full sm:w-36"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIAL">Partial</option>
              <option value="PAID">Paid</option>
              <option value="VOID">Void</option>
            </select>
            <select
              id="invoice-cycle-filter"
              aria-label="Filter invoices by billing cycle"
              className="input-field w-full sm:w-36"
              value={cycleFilter}
              onChange={(e) => setCycleFilter(e.target.value)}
            >
              <option value="">All cycles</option>
              <option value="MONTHLY">Monthly</option>
              <option value="YEARLY">Yearly</option>
            </select>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Period / Due</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoicesLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Loading invoices…
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No invoices generated yet.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{inv.invoiceNumber}</div>
                      <div className="text-xs text-slate-500">
                        {inv.billingCycle} • {inv.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 font-medium text-slate-800">{inv.customer?.name}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      <div>
                        {formatDate(inv.periodStart)} &ndash; {formatDate(inv.periodEnd)}
                      </div>
                      <div className={inv.isPastGrace ? 'font-semibold text-rose-600' : 'text-slate-500'}>
                        Due {formatDate(inv.dueDate)}
                        {inv.isPastGrace ? ' (past grace)' : inv.isOverdue ? ' (overdue)' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(inv.totalPaise, { decimals: 2 })}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      <span className={inv.balancePaise > 0 ? 'font-bold text-rose-700' : 'text-slate-400'}>
                        {formatINR(inv.balancePaise, { decimals: 2 })}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={statusTone(inv.status)}>{inv.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openInvoiceDetail(inv.id)}
                          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                          title="View invoice"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <a
                          href={`/api/billing/invoices/${inv.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                          title="Download PDF"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleEmailInvoice(inv)}
                          className="rounded-lg p-2 text-brand-600 hover:bg-blue-50"
                          title="Email invoice"
                        >
                          <Mail className="h-4 w-4" />
                        </button>
                        {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                          <button
                            type="button"
                            onClick={() => navigate(`/payments?invoiceId=${inv.id}`)}
                            className="rounded-lg p-2 text-emerald-600 hover:bg-emerald-50"
                            title="Record payment"
                          >
                            <CreditCard className="h-4 w-4" />
                          </button>
                        )}
                        {inv.status !== 'VOID' && (inv.payments || []).length === 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidModal(inv);
                              setVoidReason('');
                            }}
                            className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                            title="Void invoice"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="divide-y divide-slate-100 md:hidden">
          {invoicesLoading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading invoices…</div>
          ) : invoices.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No invoices generated yet.</div>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="whitespace-nowrap font-semibold text-slate-900">{inv.invoiceNumber}</div>
                    <div className="text-xs text-slate-600">{inv.customer?.name}</div>
                  </div>
                  <Badge tone={statusTone(inv.status)}>{inv.status}</Badge>
                </div>
                <div className="text-xs text-slate-500">
                  {inv.billingCycle} • {inv.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global'} • Due{' '}
                  <span className={inv.isPastGrace ? 'font-semibold text-rose-600' : ''}>
                    {formatDate(inv.dueDate)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="tabular-nums font-bold text-slate-900">
                    Total: {formatINR(inv.totalPaise, { decimals: 2 })}
                  </span>
                  <span className={`tabular-nums font-bold ${inv.balancePaise > 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                    Bal: {formatINR(inv.balancePaise, { decimals: 2 })}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
                  <button type="button" onClick={() => openInvoiceDetail(inv.id)} className="btn-secondary px-2.5 py-1 text-xs">
                    <Eye className="h-3.5 w-3.5" /> View
                  </button>
                  <a href={`/api/billing/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer" className="btn-secondary px-2.5 py-1 text-xs">
                    <Download className="h-3.5 w-3.5" /> PDF
                  </a>
                  <button type="button" disabled={busy} onClick={() => handleEmailInvoice(inv)} className="btn-secondary px-2.5 py-1 text-xs text-brand-700">
                    <Mail className="h-3.5 w-3.5" /> Email
                  </button>
                  {inv.status !== 'PAID' && inv.status !== 'VOID' && (
                    <button type="button" onClick={() => navigate(`/payments?invoiceId=${inv.id}`)} className="btn-secondary px-2.5 py-1 text-xs text-emerald-700">
                      <CreditCard className="h-3.5 w-3.5" /> Pay
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Invoice Detail / Print Modal */}
      <Modal
        open={Boolean(activeInvoice)}
        onClose={() => setActiveInvoice(null)}
        size="xl"
        title={activeInvoice ? `Invoice ${activeInvoice.invoiceNumber}` : ''}
        subtitle={activeInvoice?.customer?.name}
        footer={
          activeInvoice && (
            <>
              <button type="button" onClick={() => window.print()} className="btn-secondary">
                <Printer className="h-4 w-4" />
                Print
              </button>
              <a
                href={`/api/billing/invoices/${activeInvoice.id}/pdf`}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary"
              >
                <Download className="h-4 w-4" />
                PDF
              </a>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleEmailInvoice(activeInvoice)}
                className="btn-primary"
              >
                <Mail className="h-4 w-4" />
                Email Customer
              </button>
            </>
          )
        }
      >
        {activeInvoice && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl bg-slate-900 p-5 text-white">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-blue-300">
                  {activeInvoice.priceSnapshot?.issuer?.name || 'ERP Billing Console'}
                </div>
                <div className="mt-1 text-2xl font-extrabold">{activeInvoice.invoiceNumber}</div>
                <div className="mt-1 text-xs text-slate-300">
                  {formatDate(activeInvoice.periodStart)} &ndash; {formatDate(activeInvoice.periodEnd)} • Due{' '}
                  {formatDate(activeInvoice.dueDate)}
                </div>
              </div>
              <div className="text-right">
                <Badge tone={statusTone(activeInvoice.status)}>{activeInvoice.status}</Badge>
                <div className="tabular-nums mt-2 text-2xl font-extrabold">
                  {formatINR(activeInvoice.totalPaise, { decimals: 2 })}
                </div>
                <div className="text-xs text-slate-300">
                  Balance: {formatINR(activeInvoice.balancePaise, { decimals: 2 })}
                </div>
              </div>
            </div>

            {activeInvoice.voidReason && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <strong>Voided:</strong> {activeInvoice.voidReason}
              </div>
            )}

            {renderSnapshot(activeInvoice.priceSnapshot)}

            <div className="flex flex-wrap justify-between gap-6 border-t border-slate-200 pt-4">
              <div className="min-w-[240px] flex-1">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Recorded Payments
                </h4>
                {(activeInvoice.payments || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No payments recorded yet.</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {activeInvoice.payments.map((p) => (
                      <div key={p.id} className="flex items-center justify-between rounded bg-slate-50 px-3 py-2">
                        <span>
                          <strong>{p.method}</strong> • {formatDate(p.paymentDate)}
                          {p.referenceNo ? ` (${p.referenceNo})` : ''}
                        </span>
                        <span className="tabular-nums font-bold text-emerald-700">
                          {formatINR(p.amountPaise, { decimals: 2 })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="w-full max-w-xs space-y-1.5 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Base Fee</span>
                  <span className="tabular-nums">{formatINR(activeInvoice.baseFeePaise, { decimals: 2 })}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>User Charges</span>
                  <span className="tabular-nums">{formatINR(activeInvoice.userChargesPaise, { decimals: 2 })}</span>
                </div>
                {activeInvoice.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Yearly Discount</span>
                    <span className="tabular-nums">-{formatINR(activeInvoice.discountPaise, { decimals: 2 })}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-medium">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatINR(activeInvoice.subtotalPaise, { decimals: 2 })}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>GST ({activeInvoice.gstPercent}%)</span>
                  <span className="tabular-nums">{formatINR(activeInvoice.gstAmountPaise, { decimals: 2 })}</span>
                </div>
                <div className="flex justify-between border-t-2 border-slate-900 pt-2 text-base font-extrabold">
                  <span>Total</span>
                  <span className="tabular-nums">{formatINR(activeInvoice.totalPaise, { decimals: 2 })}</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Paid</span>
                  <span className="tabular-nums">{formatINR(activeInvoice.paidPaise, { decimals: 2 })}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Void Modal */}
      <Modal
        open={Boolean(voidModal)}
        onClose={() => setVoidModal(null)}
        size="sm"
        title={`Void ${voidModal?.invoiceNumber || ''}`}
        footer={
          <>
            <button type="button" onClick={() => setVoidModal(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="void-form" disabled={busy} className="btn-danger">
              Confirm Void
            </button>
          </>
        }
      >
        <form id="void-form" onSubmit={handleVoidSubmit} className="space-y-3">
          <p className="text-sm text-slate-600">
            Voiding clears this billing period lock so you can generate a corrected invoice.
          </p>
          <div>
            <label className="label-text">Reason *</label>
            <textarea
              required
              minLength={3}
              rows={3}
              className="input-field"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="e.g. Incorrect user count before invoice dispatch"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
