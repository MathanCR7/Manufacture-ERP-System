import { useEffect, useState } from 'react';
import {
  Building2,
  Download,
  LogOut,
  Mail,
  MessageCircle,
  ShieldCheck,
  FileText,
  FileMinus2,
  CreditCard,
  CheckCircle2,
} from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
import { Badge, statusTone } from '../components/Badge';
import { useToast } from '../context/ToastContext';

export function CustomerPortalPage() {
  const { showToast } = useToast();
  const [checking, setChecking] = useState(true);
  const [customer, setCustomer] = useState(null);
  const [overview, setOverview] = useState(null);
  const [tab, setTab] = useState('invoices');

  // OTP Login state
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const loadOverview = async () => {
    try {
      const { data } = await api.get('/portal/overview');
      setOverview(data);
      setCustomer(data.company);
    } catch {
      setCustomer(null);
      setOverview(null);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post('/portal/auth/request-otp', { email });
      showToast(data.message || 'Verification code sent!');
      setStep('otp');
    } catch (err) {
      showToast(getApiError(err, 'Could not send OTP'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/portal/auth/verify-otp', { email, code });
      showToast('Welcome to your billing portal!');
      await loadOverview();
    } catch (err) {
      showToast(getApiError(err, 'Invalid code'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await api.post('/portal/auth/logout').catch(() => {});
    setCustomer(null);
    setOverview(null);
    setStep('email');
    setCode('');
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500 dark:bg-slate-950">
        Loading customer portal…
      </div>
    );
  }

  if (!customer || !overview) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-4">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-white p-7 shadow-2xl dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-black text-slate-900">Customer Billing Portal</h1>
              <p className="text-xs text-slate-500">Passwordless Email OTP Sign-In</p>
            </div>
          </div>

          {step === 'email' ? (
            <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
              <div>
                <label className="label-text">Registered Billing Email</label>
                <input
                  required
                  type="email"
                  className="input-field"
                  placeholder="billing@yourcompany.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
                {busy ? 'Sending code…' : 'Send 6-Digit Login Code'}
              </button>
              <p className="text-center text-[11px] text-slate-500">
                View GST tax invoices, credit notes, payment history &amp; renewal status.
              </p>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
              <p className="text-xs text-slate-600">
                Enter the 6-digit verification code sent to <strong>{email}</strong> (valid 5 minutes).
              </p>
              <input
                required
                inputMode="numeric"
                maxLength={6}
                className="input-field text-center text-xl font-black tracking-[0.4em]"
                placeholder="000000"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              <button type="submit" disabled={busy || code.length !== 6} className="btn-primary w-full py-2.5">
                {busy ? 'Verifying…' : 'Verify & Open Portal'}
              </button>
              <button
                type="button"
                onClick={() => setStep('email')}
                className="w-full text-center text-xs font-semibold text-indigo-600 hover:underline"
              >
                Use a different email
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const co = overview.company;
  const sup = overview.support;
  const waText = encodeURIComponent(`Hello ${sup.brand}, we need assistance with ${co.name} subscription / renewal.`);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6 dark:bg-slate-950 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-950 via-indigo-950 to-indigo-700 px-6 py-5 text-white shadow-md">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black">{co.name}</h1>
              <Badge tone={statusTone(co.status)}>{co.status}</Badge>
            </div>
            <p className="mt-1 text-xs text-indigo-100/85">
              {co.email} {co.gstin ? `• GSTIN: ${co.gstin}` : ''} • {co.billingCycle} • {co.activeUsers}/{co.userLimit} active seats
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <LogOut className="h-4 w-4" /> Sign Out
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="card p-4">
            <div className="text-xs font-semibold text-slate-500">Outstanding Due</div>
            <div className="tabular-nums mt-1 text-2xl font-black text-rose-600">{formatINR(co.outstandingPaise, { decimals: 2 })}</div>
            <div className="mt-1 text-[11px] text-slate-500">
              Recommended rail: <strong>{co.recommendedRail === 'ENACH' ? 'eNACH (>₹15k)' : 'UPI AutoPay (≤₹15k)'}</strong>
            </div>
          </div>
          <div className="card p-4">
            <div className="text-xs font-semibold text-slate-500">Paid Through</div>
            <div className="tabular-nums mt-1 text-xl font-black text-emerald-700">{formatDate(co.paidThroughDate)}</div>
            <div className="mt-1 text-[11px] text-slate-500">Grace period: {co.graceDays} days</div>
          </div>
          <div className="card p-4">
            <div className="text-xs font-semibold text-slate-500">Next Renewal</div>
            <div className="tabular-nums mt-1 text-xl font-black text-indigo-700">{formatDate(co.nextBillingDate)}</div>
            <div className="mt-1 text-[11px] text-slate-500">Mandate: {co.mandateStatus}</div>
          </div>
          <div className="card p-4">
            <div className="text-xs font-semibold text-slate-500">Advance / Credits</div>
            <div className="tabular-nums mt-1 text-2xl font-black text-slate-900">{formatINR(co.advanceBalancePaise, { decimals: 2 })}</div>
            <div className="mt-1 text-[11px] text-slate-500">Auto-adjustable on renewal</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            ['invoices', `Invoices (${overview.invoices.length})`, FileText],
            ['credit-notes', `Credit Notes (${overview.creditNotes.length})`, FileMinus2],
            ['payments', `Payments (${overview.payments.length})`, CreditCard],
            ['support', 'Plan & Support', ShieldCheck],
          ].map(([k, l, Icon]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                tab === k ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {l}
            </button>
          ))}
        </div>

        {tab === 'invoices' && (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">GST PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.invoices.map((i) => (
                  <tr key={i.id}>
                    <td className="px-4 py-3 font-bold text-slate-900">{i.invoiceNumber}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(i.periodStart)} – {formatDate(i.periodEnd)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(i.dueDate)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatINR(i.totalPaise, { decimals: 2 })}</td>
                    <td className="px-4 py-3 text-right tabular-nums font-bold">{formatINR(i.balancePaise, { decimals: 2 })}</td>
                    <td className="px-4 py-3"><Badge tone={statusTone(i.status)}>{i.status}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      <a href={`/api/portal/invoices/${i.id}/pdf`} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-200">
                        <Download className="h-3 w-3" /> PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'credit-notes' && (
          <div className="card overflow-x-auto">
            {overview.creditNotes.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No credit notes issued.</div>
            ) : (
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Credit Note #</th>
                    <th className="px-4 py-3">Original Invoice</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3 text-right">Total Credit</th>
                    <th className="px-4 py-3 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.creditNotes.map((cn) => (
                    <tr key={cn.id}>
                      <td className="px-4 py-3 font-bold text-slate-900">{cn.creditNoteNumber}</td>
                      <td className="px-4 py-3 text-slate-600">{cn.invoiceNumber}</td>
                      <td className="px-4 py-3 text-slate-600">{formatDate(cn.issueDate)}</td>
                      <td className="px-4 py-3 text-slate-600">{String(cn.reason).replace(/_/g, ' ')}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-emerald-700">{formatINR(cn.totalPaise, { decimals: 2 })}</td>
                      <td className="px-4 py-3 text-right">
                        <a href={`/api/portal/credit-notes/${cn.id}/pdf`} className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-[11px] font-semibold">
                          <Download className="h-3 w-3" /> PDF
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'payments' && (
          <div className="card overflow-x-auto">
            {overview.payments.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No payments recorded yet.</div>
            ) : (
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 text-slate-600">{formatDate(p.paymentDate)}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{p.invoiceNumber}</td>
                      <td className="px-4 py-3"><Badge tone="green">{p.method}</Badge></td>
                      <td className="px-4 py-3 text-slate-500">{p.referenceNo || '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-emerald-700">{formatINR(p.amountPaise, { decimals: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'support' && (
          <div className="card space-y-4 p-6">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Request Plan Upgrade, Renewal or Mandate Setup
            </div>
            <p className="text-sm text-slate-600">
              Contact {sup.brand} directly to add/remove seats, switch billing cycles (save up to 22%), or update your recurring mandate rail.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
                href={`https://wa.me/91${String(sup.whatsapp).replace(/\D/g, '').slice(-10)}?text=${waText}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp ({sup.phone})
              </a>
              <a
                href={`mailto:${sup.email}?subject=${encodeURIComponent(`Plan / Renewal Request - ${co.name}`)}&body=${waText}`}
                className="btn-secondary py-2.5"
              >
                <Mail className="h-4 w-4" /> Email {sup.email}
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
