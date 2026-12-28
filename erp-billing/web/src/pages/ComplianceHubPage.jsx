import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FileMinus2,
  BellRing,
  ArrowLeftRight,
  Settings2,
  Download,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  CreditCard,
  ShieldCheck,
} from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

export function ComplianceHubPage() {
  const { showToast } = useToast();
  const [tab, setTab] = useState('credit-notes');
  const [loading, setLoading] = useState(true);

  const [settings, setSettings] = useState(null);
  const [states, setStates] = useState([]);
  const [gateway, setGateway] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [creditNotes, setCreditNotes] = useState([]);
  const [dunning, setDunning] = useState(null);
  const [planEvents, setPlanEvents] = useState([]);

  // Credit Note form
  const [cnForm, setCnForm] = useState({
    invoiceId: '',
    amountRupees: '',
    reason: 'PRORATION_DOWNGRADE',
    applyMode: 'INVOICE',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  // Dunning form
  const [dunForm, setDunForm] = useState({
    invoiceId: '',
    rail: 'UPI_AUTOPAY',
    status: 'FAILED',
    failureReason: 'Insufficient balance',
    notes: '',
  });

  // Proration wizard form
  const [proForm, setProForm] = useState({
    customerId: '',
    oldMonthlyRupees: '1000',
    newMonthlyRupees: '2500',
    cycleDays: '30',
    remainingDays: '20',
    timing: 'IMMEDIATE',
    summary: '',
  });
  const [proPreview, setProPreview] = useState(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, cRes, iRes, cnRes, dRes, pRes] = await Promise.all([
        api.get('/compliance/settings'),
        api.get('/customers'),
        api.get('/billing/invoices'),
        api.get('/compliance/credit-notes'),
        api.get('/compliance/dunning'),
        api.get('/compliance/proration/events'),
      ]);
      setSettings(sRes.data.settings);
      setStates(sRes.data.states || []);
      setGateway(sRes.data.gateway);
      const custs = cRes.data.customers || [];
      setCustomers(custs);
      const invs = (iRes.data.invoices || []).filter((i) => i.status !== 'VOID');
      setInvoices(invs);
      setCreditNotes(cnRes.data.creditNotes || []);
      setDunning(dRes.data);
      setPlanEvents(pRes.data.events || []);

      if (!cnForm.invoiceId && invs[0]) setCnForm((f) => ({ ...f, invoiceId: invs[0].id }));
      if (!dunForm.invoiceId && (dRes.data.openInvoices || [])[0]) {
        setDunForm((f) => ({ ...f, invoiceId: dRes.data.openInvoices[0].id }));
      }
      if (!proForm.customerId && custs[0]) setProForm((f) => ({ ...f, customerId: custs[0].id }));
    } catch (err) {
      showToast(getApiError(err, 'Failed to load GST & Dunning data'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!proForm.customerId) return;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post('/compliance/proration/preview', {
          customerId: proForm.customerId,
          oldMonthlyRupees: Number(proForm.oldMonthlyRupees || 0),
          newMonthlyRupees: Number(proForm.newMonthlyRupees || 0),
          cycleDays: Number(proForm.cycleDays || 30),
          remainingDays: Number(proForm.remainingDays || 0),
          timing: proForm.timing,
        });
        setProPreview(data.preview);
      } catch {
        setProPreview(null);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [proForm.customerId, proForm.oldMonthlyRupees, proForm.newMonthlyRupees, proForm.cycleDays, proForm.remainingDays, proForm.timing]);

  const handleCreateCreditNote = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/compliance/credit-notes', {
        invoiceId: cnForm.invoiceId,
        amountRupees: Number(cnForm.amountRupees),
        reason: cnForm.reason,
        applyMode: cnForm.applyMode,
        notes: cnForm.notes || null,
      });
      showToast(`Created Credit Note ${data.creditNote.creditNoteNumber}`);
      setCnForm((f) => ({ ...f, amountRupees: '', notes: '' }));
      loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Could not create credit note'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRunPreDebit = async () => {
    setSaving(true);
    try {
      const { data } = await api.post('/compliance/dunning/pre-debit/run');
      showToast(`24h Pre-debit notices: sent ${data.sent?.length || 0}, checked ${data.checked || 0}`);
      loadAll();
    } catch (err) {
      showToast(getApiError(err, 'Pre-debit trigger failed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLogDunning = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/compliance/dunning/attempts', dunForm);
      showToast(
        data.nextRetry
          ? `Logged attempt #${data.attempt.attemptNo}; auto-scheduled retry #${data.nextRetry.attemptNo}`
          : `Logged dunning attempt #${data.attempt.attemptNo}`
      );
      loadAll();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResolveDunning = async (id, status) => {
    try {
      await api.patch(`/compliance/dunning/attempts/${id}`, { status });
      showToast(`Marked attempt ${status}`);
      loadAll();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const handleApplyProration = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/compliance/proration/apply', {
        customerId: proForm.customerId,
        oldMonthlyRupees: Number(proForm.oldMonthlyRupees || 0),
        newMonthlyRupees: Number(proForm.newMonthlyRupees || 0),
        cycleDays: Number(proForm.cycleDays || 30),
        remainingDays: Number(proForm.remainingDays || 0),
        timing: proForm.timing,
        summary: proForm.summary || null,
      });
      showToast(
        data.creditNoteId
          ? 'Plan change applied & linked GST Credit Note issued!'
          : 'Plan change recorded successfully!'
      );
      setProForm((f) => ({ ...f, summary: '' }));
      loadAll();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      await api.put('/compliance/settings', {
        issuerStateCode: settings.issuerStateCode,
        issuerGstin: settings.issuerGstin || null,
        defaultSacCode: settings.defaultSacCode,
        preDebitNoticeHours: Number(settings.preDebitNoticeHours),
        maxDunningRetries: Number(settings.maxDunningRetries),
        dunningRetryIntervalHours: Number(settings.dunningRetryIntervalHours),
        upiAutopayLimitRupees: Number(settings.upiAutopayLimitRupees),
      });
      showToast('GST, RBI & Dunning settings saved');
      loadAll();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const dm = dunning?.metrics || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">GST, Credit Notes, Dunning &amp; Proration</h2>
          <p className="text-sm text-slate-500">
            India subscription compliance: CGST/SGST vs IGST, linked credit notes, 24h pre-debit alerts, ₹15k rail check &amp; plan proration
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/compliance/export/tally-csv" className="btn-secondary text-xs">
            <Download className="h-4 w-4" />
            Tally / Zoho GST CSV
          </a>
          <Link to="/portal" target="_blank" className="btn-primary text-xs">
            <ExternalLink className="h-4 w-4" />
            Open Customer Portal
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          ['credit-notes', `Credit Notes (${creditNotes.length})`, FileMinus2],
          ['dunning', 'Dunning, Churn & 24h Notice', BellRing],
          ['proration', 'Upgrade / Downgrade Proration', ArrowLeftRight],
          ['settings', 'GST Settings & Razorpay Seam', Settings2],
        ].map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === key
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {loading && !settings ? (
        <div className="card p-10 text-center text-sm text-slate-500">Loading compliance hub…</div>
      ) : (
        <>
          {/* TAB 1: LINKED CREDIT NOTES */}
          {tab === 'credit-notes' && (
            <div className="grid gap-5 lg:grid-cols-12">
              <form onSubmit={handleCreateCreditNote} className="card space-y-3 p-5 lg:col-span-4">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Plus className="h-4 w-4 text-indigo-600" />
                  Issue Linked GST Credit Note
                </div>
                <div>
                  <label className="label-text">Original Invoice *</label>
                  <SearchableSelect
                    required
                    className="input-field w-full"
                    value={cnForm.invoiceId}
                    onChange={(e) => setCnForm({ ...cnForm, invoiceId: e.target.value })}
                  >
                    <option value="">Select invoice…</option>
                    {invoices.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} — {i.customer?.name} ({formatINR(i.totalPaise)})
                      </option>
                    ))}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="label-text">Taxable Credit Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="input-field tabular-nums"
                    placeholder="e.g. 500"
                    value={cnForm.amountRupees}
                    onChange={(e) => setCnForm({ ...cnForm, amountRupees: e.target.value })}
                  />
                  <p className="mt-1 text-[11px] text-slate-500">GST split matches original invoice automatically.</p>
                </div>
                <div>
                  <label className="label-text">Reason</label>
                  <SearchableSelect
                    className="input-field w-full"
                    value={cnForm.reason}
                    onChange={(e) => setCnForm({ ...cnForm, reason: e.target.value })}
                  >
                    <option value="PRORATION_DOWNGRADE">Proration Downgrade</option>
                    <option value="PLAN_CHANGE">Plan Change</option>
                    <option value="REFUND">Refund</option>
                    <option value="BILLING_ERROR">Billing Error</option>
                    <option value="GOODWILL">Goodwill Adjustment</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="label-text">Apply Mode</label>
                  <SearchableSelect
                    className="input-field w-full"
                    value={cnForm.applyMode}
                    onChange={(e) => setCnForm({ ...cnForm, applyMode: e.target.value })}
                  >
                    <option value="INVOICE">Apply to Open Invoice (overflow → Advance)</option>
                    <option value="ADVANCE">Credit Customer Advance Balance</option>
                    <option value="NONE">Issue Only (no auto-adjustment)</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="label-text">Notes</label>
                  <input
                    className="input-field"
                    placeholder="Optional explanation"
                    value={cnForm.notes}
                    onChange={(e) => setCnForm({ ...cnForm, notes: e.target.value })}
                  />
                </div>
                <button type="submit" disabled={saving} className="btn-primary w-full">
                  {saving ? 'Issuing…' : 'Issue Credit Note'}
                </button>
              </form>

              <div className="card overflow-hidden lg:col-span-8">
                <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
                  Issued Credit Notes ({creditNotes.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[650px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">CN #</th>
                        <th className="px-4 py-2.5">Original Invoice</th>
                        <th className="px-4 py-2.5">Customer</th>
                        <th className="px-4 py-2.5">Tax Split</th>
                        <th className="px-4 py-2.5 text-right">Total</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">PDF</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {creditNotes.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                            No credit notes issued yet.
                          </td>
                        </tr>
                      ) : (
                        creditNotes.map((cn) => (
                          <tr key={cn.id}>
                            <td className="px-4 py-3 font-bold text-slate-900">{cn.creditNoteNumber}</td>
                            <td className="px-4 py-3 text-indigo-700 dark:text-indigo-400">
                              {cn.invoice?.invoiceNumber}
                            </td>
                            <td className="px-4 py-3 text-slate-700">{cn.customer?.name}</td>
                            <td className="px-4 py-3 text-[11px] text-slate-600">
                              {cn.supplyType === 'INTER_STATE'
                                ? `IGST ${formatINR(cn.igstPaise, { decimals: 2 })}`
                                : cn.supplyType === 'EXPORT_ZERO_RATED'
                                ? 'Export 0%'
                                : `CGST ${formatINR(cn.cgstPaise, { decimals: 2 })} + SGST ${formatINR(cn.sgstPaise, { decimals: 2 })}`}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums font-bold text-slate-900">
                              {formatINR(cn.totalPaise, { decimals: 2 })}
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone="indigo">{cn.status}</Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <a
                                href={`/api/compliance/credit-notes/${cn.id}/pdf`}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                              >
                                <Download className="h-3 w-3" /> PDF
                              </a>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DUNNING, 24h PRE-DEBIT, ₹15k RAIL & CHURN */}
          {tab === 'dunning' && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="card p-4">
                  <div className="text-xs font-semibold uppercase text-slate-500">Failed-Payment Rate</div>
                  <div className="tabular-nums mt-1 text-2xl font-black text-rose-600">{dm.failedRatePct ?? 0}%</div>
                  <div className="text-[11px] text-slate-500">{dm.failedCount ?? 0} failed / {dm.totalAttempts ?? 0} attempts</div>
                </div>
                <div className="card p-4">
                  <div className="text-xs font-semibold uppercase text-slate-500">Recovery Rate</div>
                  <div className="tabular-nums mt-1 text-2xl font-black text-emerald-600">{dm.recoveryRatePct ?? 0}%</div>
                  <div className="text-[11px] text-slate-500">{dm.recoveredCount ?? 0} recovered</div>
                </div>
                <div className="card p-4">
                  <div className="text-xs font-semibold uppercase text-slate-500">Voluntary / Involuntary Churn</div>
                  <div className="tabular-nums mt-1 text-2xl font-black text-slate-900">
                    {dm.voluntaryChurnCount ?? 0} / {dm.involuntaryChurnCount ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500">Suspended company classification</div>
                </div>
                <div className="card p-4">
                  <div className="text-xs font-semibold uppercase text-slate-500">24h Pre-Debit Notices</div>
                  <div className="tabular-nums mt-1 text-2xl font-black text-indigo-600">{dm.preDebitSentCount ?? 0}</div>
                  <div className="text-[11px] text-slate-500">{dm.openAwaitingNoticeCount ?? 0} open awaiting notice</div>
                </div>
              </div>

              {(dunning?.highValueInvoices || []).length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <strong>RBI ₹15,000 Rule:</strong> {dunning.highValueInvoices.length} open invoice(s) exceed ₹15,000 — recommend <strong>eNACH</strong> mandate instead of OTP-free UPI AutoPay.
                </div>
              )}

              <div className="grid gap-5 lg:grid-cols-12">
                <form onSubmit={handleLogDunning} className="card space-y-3 p-5 lg:col-span-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">Log Debit / Retry Event</span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleRunPreDebit}
                      className="btn-secondary px-2.5 py-1 text-[11px]"
                    >
                      <BellRing className="h-3 w-3" /> Send 24h Notice
                    </button>
                  </div>
                  <div>
                    <label className="label-text">Open Invoice *</label>
                    <SearchableSelect
                      required
                      className="input-field w-full"
                      value={dunForm.invoiceId}
                      onChange={(e) => setDunForm({ ...dunForm, invoiceId: e.target.value })}
                    >
                      <option value="">Select open invoice…</option>
                      {(dunning?.openInvoices || []).map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.invoiceNumber} — {i.customerName} ({formatINR(i.balancePaise)}) [{i.recommendedRail}]
                        </option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="label-text">Mandate Rail</label>
                      <SearchableSelect
                        className="input-field w-full"
                        value={dunForm.rail}
                        onChange={(e) => setDunForm({ ...dunForm, rail: e.target.value })}
                      >
                        <option value="UPI_AUTOPAY">UPI AutoPay</option>
                        <option value="ENACH">eNACH</option>
                        <option value="CARD_EMANDATE">Card Mandate</option>
                        <option value="MANUAL">Manual</option>
                      </SearchableSelect>
                    </div>
                    <div>
                      <label className="label-text">Outcome</label>
                      <SearchableSelect
                        className="input-field w-full"
                        value={dunForm.status}
                        onChange={(e) => setDunForm({ ...dunForm, status: e.target.value })}
                      >
                        <option value="FAILED">Failed (auto-retry)</option>
                        <option value="OPTED_OUT">Customer Opted Out</option>
                        <option value="SUCCEEDED">Recovered / Succeeded</option>
                        <option value="SCHEDULED">Schedule Retry</option>
                      </SearchableSelect>
                    </div>
                  </div>
                  <div>
                    <label className="label-text">Reason</label>
                    <input
                      className="input-field"
                      value={dunForm.failureReason}
                      onChange={(e) => setDunForm({ ...dunForm, failureReason: e.target.value })}
                    />
                  </div>
                  <button type="submit" disabled={saving || !(dunning?.openInvoices || []).length} className="btn-primary w-full">
                    Record Dunning Attempt
                  </button>
                </form>

                <div className="card overflow-hidden lg:col-span-8">
                  <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
                    Dunning &amp; Pre-Debit Queue
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[650px] text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Invoice</th>
                          <th className="px-4 py-2.5">Customer</th>
                          <th className="px-4 py-2.5">Rail / #</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5">Details</th>
                          <th className="px-4 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(dunning?.attempts || []).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                              No pre-debit notices or retry attempts logged yet.
                            </td>
                          </tr>
                        ) : (
                          dunning.attempts.map((a) => (
                            <tr key={a.id}>
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{a.invoice?.invoiceNumber}</td>
                              <td className="px-4 py-2.5 text-slate-700">{a.customer?.name}</td>
                              <td className="px-4 py-2.5 text-slate-600">{a.rail} {a.attemptNo > 0 ? `#${a.attemptNo}` : '(Notice)'}</td>
                              <td className="px-4 py-2.5">
                                <Badge tone={a.status === 'SUCCEEDED' ? 'green' : a.status === 'FAILED' || a.status === 'OPTED_OUT' ? 'red' : 'amber'}>
                                  {a.status}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5 text-[11px] text-slate-500">
                                {a.failureReason || a.notes || formatDate(a.scheduledFor)}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                {a.status === 'SCHEDULED' || a.status === 'FAILED' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleResolveDunning(a.id, 'SUCCEEDED')}
                                    className="rounded bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                                  >
                                    Mark Recovered
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">{formatDate(a.executedAt || a.createdAt)}</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: MID-CYCLE PRORATION WIZARD */}
          {tab === 'proration' && (
            <div className="grid gap-5 lg:grid-cols-12">
              <form onSubmit={handleApplyProration} className="card space-y-4 p-5 lg:col-span-5">
                <div className="text-sm font-bold text-slate-900">Mid-Cycle Upgrade / Downgrade Wizard</div>
                <div>
                  <label className="label-text">Company *</label>
                  <SearchableSelect
                    required
                    className="input-field w-full"
                    value={proForm.customerId}
                    onChange={(e) => setProForm({ ...proForm, customerId: e.target.value })}
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </SearchableSelect>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label-text">Old Plan (₹/mo)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input-field tabular-nums"
                      value={proForm.oldMonthlyRupees}
                      onChange={(e) => setProForm({ ...proForm, oldMonthlyRupees: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">New Plan (₹/mo)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input-field tabular-nums"
                      value={proForm.newMonthlyRupees}
                      onChange={(e) => setProForm({ ...proForm, newMonthlyRupees: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">Cycle Days</label>
                    <input
                      type="number"
                      min="1"
                      max="366"
                      className="input-field tabular-nums"
                      value={proForm.cycleDays}
                      onChange={(e) => setProForm({ ...proForm, cycleDays: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">Remaining Days</label>
                    <input
                      type="number"
                      min="0"
                      max="366"
                      className="input-field tabular-nums"
                      value={proForm.remainingDays}
                      onChange={(e) => setProForm({ ...proForm, remainingDays: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="label-text">Billing Timing</label>
                  <SearchableSelect
                    className="input-field w-full"
                    value={proForm.timing}
                    onChange={(e) => setProForm({ ...proForm, timing: e.target.value })}
                  >
                    <option value="IMMEDIATE">Immediate (downgrade auto-issues Credit Note)</option>
                    <option value="NEXT_INVOICE">Add to Next Invoice</option>
                    <option value="CYCLE_END">Switch at Cycle End (no proration)</option>
                  </SearchableSelect>
                </div>

                {proPreview && (
                  <div className="space-y-1.5 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs dark:border-indigo-900 dark:bg-indigo-950/30">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Unused credit ({proPreview.remainingDays}/{proPreview.cycleDays}d)</span>
                      <span className="tabular-nums font-semibold text-emerald-700">-{formatINR(proPreview.creditPaise, { decimals: 2 })}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">New plan charge ({proPreview.remainingDays}/{proPreview.cycleDays}d)</span>
                      <span className="tabular-nums font-semibold text-slate-900">{formatINR(proPreview.chargePaise, { decimals: 2 })}</span>
                    </div>
                    <div className="flex justify-between border-t border-indigo-200 pt-1.5 font-bold text-slate-900 dark:border-indigo-800">
                      <span>Net Taxable {proPreview.netDeltaPaise < 0 ? 'Credit' : 'Due'}</span>
                      <span className="tabular-nums">{formatINR(Math.abs(proPreview.netDeltaPaise), { decimals: 2 })}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-slate-600">
                      <span>GST ({proPreview.gstPercent}% • {proPreview.supplyType})</span>
                      <span className="tabular-nums">{formatINR(Math.abs(proPreview.gstPaise), { decimals: 2 })}</span>
                    </div>
                    <div className="flex justify-between border-t border-indigo-300 pt-1.5 text-sm font-black text-indigo-900 dark:text-indigo-200">
                      <span>Total {proPreview.totalDeltaPaise < 0 ? 'Credit Note' : 'Adjustment'}</span>
                      <span className="tabular-nums">{formatINR(Math.abs(proPreview.totalDeltaPaise), { decimals: 2 })}</span>
                    </div>
                  </div>
                )}

                <button type="submit" disabled={saving} className="btn-primary w-full">
                  <RefreshCw className="h-4 w-4" />
                  Apply Plan Change
                </button>
              </form>

              <div className="card overflow-hidden lg:col-span-7">
                <div className="border-b border-slate-200 px-5 py-3.5 text-sm font-bold text-slate-900">
                  Plan Change &amp; Proration History ({planEvents.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {planEvents.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">No mid-cycle plan changes recorded yet.</div>
                  ) : (
                    planEvents.map((ev) => (
                      <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-xs">
                        <div>
                          <div className="flex items-center gap-2">
                            <strong className="text-slate-900">{ev.customer?.name}</strong>
                            <Badge tone={ev.changeType === 'UPGRADE' ? 'blue' : 'amber'}>{ev.changeType}</Badge>
                            <Badge tone="slate">{ev.timing}</Badge>
                          </div>
                          <div className="mt-0.5 text-slate-500">{ev.summary}</div>
                        </div>
                        <div className="text-right">
                          <div className={`tabular-nums font-bold ${ev.totalDeltaPaise < 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                            {ev.totalDeltaPaise < 0 ? '-' : '+'}{formatINR(Math.abs(ev.totalDeltaPaise), { decimals: 2 })}
                          </div>
                          <div className="text-[10.5px] text-slate-400">{formatDate(ev.effectiveDate)}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: GST SETTINGS & RAZORPAY READINESS */}
          {tab === 'settings' && settings && (
            <div className="grid gap-5 lg:grid-cols-12">
              <form onSubmit={handleSaveSettings} className="card space-y-4 p-5 lg:col-span-7">
                <div className="text-sm font-bold text-slate-900">Indian GST, RBI &amp; Dunning Configuration</div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="label-text">Issuer State (Place of Supply Base)</label>
                    <SearchableSelect
                      className="input-field w-full"
                      value={settings.issuerStateCode}
                      onChange={(e) => setSettings({ ...settings, issuerStateCode: e.target.value })}
                    >
                      {states.map((s) => (
                        <option key={s.code} value={s.code}>{s.code} - {s.name}</option>
                      ))}
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="label-text">Issuer GSTIN</label>
                    <input
                      className="input-field uppercase"
                      placeholder="33AAAAA0000A1Z5"
                      value={settings.issuerGstin || ''}
                      onChange={(e) => setSettings({ ...settings, issuerGstin: e.target.value.toUpperCase() })}
                    />
                  </div>
                  <div>
                    <label className="label-text">Default SAC Code (Confirm with CA)</label>
                    <input
                      className="input-field tabular-nums"
                      value={settings.defaultSacCode}
                      onChange={(e) => setSettings({ ...settings, defaultSacCode: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">UPI AutoPay Limit (RBI Rule ₹)</label>
                    <input
                      type="number"
                      min="100"
                      max="100000"
                      className="input-field tabular-nums"
                      value={settings.upiAutopayLimitRupees}
                      onChange={(e) => setSettings({ ...settings, upiAutopayLimitRupees: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">Pre-Debit Notice Hours (min 24h)</label>
                    <input
                      type="number"
                      min="24"
                      max="168"
                      className="input-field tabular-nums"
                      value={settings.preDebitNoticeHours}
                      onChange={(e) => setSettings({ ...settings, preDebitNoticeHours: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label-text">Max Dunning Retries / Interval (hrs)</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="1"
                        max="10"
                        className="input-field tabular-nums"
                        value={settings.maxDunningRetries}
                        onChange={(e) => setSettings({ ...settings, maxDunningRetries: e.target.value })}
                      />
                      <input
                        type="number"
                        min="6"
                        max="240"
                        className="input-field tabular-nums"
                        value={settings.dunningRetryIntervalHours}
                        onChange={(e) => setSettings({ ...settings, dunningRetryIntervalHours: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
                <button type="submit" disabled={saving} className="btn-primary">
                  Save Compliance Settings
                </button>
              </form>

              <div className="space-y-4 lg:col-span-5">
                <div className="card space-y-3 p-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <CreditCard className="h-4 w-4 text-indigo-600" />
                      Razorpay Integration Seam
                    </div>
                    <Badge tone={gateway?.configured ? 'green' : 'amber'}>
                      {gateway?.configured ? 'CONNECTED' : 'PLUG-IN READY'}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600">{gateway?.note}</p>
                  <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-[11px] font-mono text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <div>RAZORPAY_KEY_ID=rzp_...</div>
                    <div>RAZORPAY_KEY_SECRET=...</div>
                    <div>RAZORPAY_WEBHOOK_SECRET=...</div>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="h-4 w-4" />
                    HMAC SHA-256 webhook signature verifier ready
                  </div>
                </div>

                <div className="card space-y-2.5 p-5">
                  <div className="text-sm font-bold text-slate-900">Accounting &amp; Customer Portal</div>
                  <p className="text-xs text-slate-600">
                    Export all Sales Invoices &amp; linked Credit Notes (CGST/SGST/IGST/SAC split) for Tally or Zoho Books.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a href="/api/compliance/export/tally-csv" className="btn-secondary flex-1 text-xs">
                      <Download className="h-3.5 w-3.5" /> GST CSV Export
                    </a>
                    <Link to="/portal" target="_blank" className="btn-secondary flex-1 text-xs">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Customer Portal
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
