import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Pencil, Power, FileText } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR, paiseToRupeeInput, toDateInputValue } from '../lib/format';
import { Badge, billingMethodLabel, statusTone } from '../components/Badge';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

const emptyForm = () => ({
  name: '',
  email: '',
  phone: '',
  address: '',
  gstin: '',
  stateCode: '33',
  isExport: false,
  lutNumber: '',
  preferredMandateRail: 'UPI_AUTOPAY',
  mandateStatus: 'NONE',
  mandateMaxRupees: '',
  portalEmail: '',
  portalEnabled: true,
  billingCycle: 'MONTHLY',
  customBillingMonths: '18',
  billingMethod: 'GLOBAL',
  paymentTerms: 'PREPAID',
  renewalMode: 'BOTH',
  baseFeeRupees: '0',
  setupFeeRupees: '0',
  hostingFeeRupees: '0',
  storageAddonRupees: '0',
  includedUsers: '0',
  extraUserRateRupees: '0',
  minimumChargeRupees: '0',
  lateFeeRupees: '0',
  trialDays: '0',
  yearlyDiscountPercent: '12',
  userLimit: '10',
  graceDays: '7',
  startDate: toDateInputValue(),
  notes: '',
});

export function CompaniesPage() {
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();
  const navigate = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/customers', {
        params: { search: search || undefined, status: statusFilter || undefined },
      });
      setCompanies(data.customers || []);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load companies'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [search, statusFilter]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (c) => {
    setEditing(c);
    setForm({
      name: c.name || '',
      email: c.email || '',
      phone: c.phone || '',
      address: c.address || '',
      gstin: c.gstin || '',
      stateCode: c.stateCode || '33',
      isExport: Boolean(c.isExport),
      lutNumber: c.lutNumber || '',
      preferredMandateRail: c.preferredMandateRail || 'UPI_AUTOPAY',
      mandateStatus: c.mandateStatus || 'NONE',
      mandateMaxRupees: c.mandateMaxPaise !== null && c.mandateMaxPaise !== undefined ? paiseToRupeeInput(c.mandateMaxPaise) : '',
      portalEmail: c.portalEmail || '',
      portalEnabled: c.portalEnabled ?? true,
      billingCycle: c.billingCycle || 'MONTHLY',
      customBillingMonths: String(c.customBillingMonths ?? 18),
      billingMethod: c.billingMethod || 'GLOBAL',
      paymentTerms: c.paymentTerms || 'PREPAID',
      renewalMode: c.renewalMode || 'BOTH',
      baseFeeRupees: paiseToRupeeInput(c.baseFeePaise),
      setupFeeRupees: paiseToRupeeInput(c.setupFeePaise),
      hostingFeeRupees: paiseToRupeeInput(c.hostingFeePaise),
      storageAddonRupees: paiseToRupeeInput(c.storageAddonPaise),
      includedUsers: String(c.includedUsers ?? 0),
      extraUserRateRupees: paiseToRupeeInput(c.extraUserRatePaise),
      minimumChargeRupees: paiseToRupeeInput(c.minimumChargePaise),
      lateFeeRupees: paiseToRupeeInput(c.lateFeePaise),
      trialDays: String(c.trialDays ?? 0),
      yearlyDiscountPercent: String(c.yearlyDiscountPercent ?? 0),
      userLimit: String(c.userLimit ?? 10),
      graceDays: String(c.graceDays ?? 7),
      startDate: toDateInputValue(c.startDate),
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        email: form.email,
        phone: form.phone || null,
        address: form.address || null,
        gstin: form.gstin || null,
        stateCode: form.stateCode || null,
        isExport: Boolean(form.isExport),
        lutNumber: form.lutNumber || null,
        preferredMandateRail: form.preferredMandateRail,
        mandateStatus: form.mandateStatus,
        mandateMaxRupees: form.mandateMaxRupees === '' ? null : Number(form.mandateMaxRupees),
        portalEmail: form.portalEmail || null,
        portalEnabled: Boolean(form.portalEnabled),
        billingCycle: form.billingCycle,
        customBillingMonths: Number(form.customBillingMonths || 1),
        billingMethod: form.billingMethod,
        paymentTerms: form.paymentTerms,
        renewalMode: form.renewalMode,
        baseFeeRupees: Number(form.baseFeeRupees || 0),
        setupFeeRupees: Number(form.setupFeeRupees || 0),
        hostingFeeRupees: Number(form.hostingFeeRupees || 0),
        storageAddonRupees: Number(form.storageAddonRupees || 0),
        includedUsers: Number(form.includedUsers || 0),
        extraUserRateRupees: Number(form.extraUserRateRupees || 0),
        minimumChargeRupees: Number(form.minimumChargeRupees || 0),
        lateFeeRupees: Number(form.lateFeeRupees || 0),
        trialDays: Number(form.trialDays || 0),
        yearlyDiscountPercent: Number(form.yearlyDiscountPercent || 0),
        userLimit: Number(form.userLimit || 10),
        graceDays: Number(form.graceDays || 0),
        startDate: form.startDate,
        notes: form.notes || null,
      };
      if (editing) {
        await api.put(`/customers/${editing.id}`, payload);
        showToast('Company updated');
      } else {
        await api.post('/customers', payload);
        showToast('Company created');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      showToast(getApiError(err, 'Could not save company'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (c) => {
    const nextStatus = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const ok = window.confirm(
      nextStatus === 'SUSPENDED'
        ? `Suspend "${c.name}"? All users from this company will be blocked from accessing every connected ERP.`
        : `Reactivate "${c.name}"?`
    );
    if (!ok) return;
    let churnType = null;
    let reason = undefined;
    if (nextStatus === 'SUSPENDED') {
      const isInvoluntary = window.confirm(
        'Was this suspension caused by failed/unpaid payment (Involuntary churn)?\nOK = Involuntary (payment failure)\nCancel = Voluntary (customer chose to cancel/pause)'
      );
      churnType = isInvoluntary ? 'INVOLUNTARY' : 'VOLUNTARY';
      reason = window.prompt('Optional churn / suspension reason:', '') || undefined;
    }
    try {
      await api.patch(`/customers/${c.id}/status`, { status: nextStatus, churnType, reason });
      showToast(nextStatus === 'SUSPENDED' ? `Company suspended (${churnType})` : 'Company reactivated');
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Companies</h2>
          <p className="text-sm text-slate-500">Customer subscriptions, user limits, billing cycles &amp; grace windows</p>
        </div>
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="h-4 w-4" />
          Add Company
        </button>
      </div>

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, code, email or GSTIN…"
            className="input-field pl-9"
          />
        </div>
        <SearchableSelect
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field w-full sm:w-44"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </SearchableSelect>
      </div>

      <div className="card overflow-hidden">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Billing Terms</th>
                <th className="px-4 py-3">Users</th>
                <th className="px-4 py-3">Next Bill / Grace</th>
                <th className="px-4 py-3">Balance</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Loading companies…
                  </td>
                </tr>
              ) : companies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    No companies found. Click &ldquo;Add Company&rdquo; to create your first customer.
                  </td>
                </tr>
              ) : (
                companies.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{c.name}</div>
                      <div className="text-xs text-slate-500">
                        {c.email}
                        {c.gstin ? ` • ${c.gstin}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone="indigo">{c.billingCycle}</Badge>
                        <Badge tone="slate">{billingMethodLabel(c.billingMethod)}</Badge>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        Base: {formatINR(c.baseFeePaise)}/mo
                        {c.billingCycle === 'YEARLY' ? ` • ${c.yearlyDiscountPercent}% off` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">
                      <span className="font-semibold text-slate-900">{c.activeUsers}</span>
                      <span className="text-slate-400"> / {c.userLimit}</span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-800">{formatDate(c.nextBillingDate)}</div>
                      <div className="text-xs text-slate-500">{c.graceDays} grace days</div>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">
                      <div className={c.pendingBalancePaise > 0 ? 'font-bold text-rose-700' : 'text-slate-500'}>
                        {formatINR(c.pendingBalancePaise, { decimals: 2 })}
                      </div>
                      {c.hasOverdueBeyondGrace && (
                        <div className="text-[11px] font-semibold text-rose-600">Past grace • Blocked</div>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => navigate(`/billing?customerId=${c.id}`)}
                          className="rounded-lg p-2 text-brand-600 hover:bg-blue-50"
                          title="Preview / generate invoice"
                        >
                          <FileText className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                          title="Edit company"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStatus(c)}
                          className={`rounded-lg p-2 ${
                            c.status === 'ACTIVE'
                              ? 'text-rose-600 hover:bg-rose-50'
                              : 'text-emerald-600 hover:bg-emerald-50'
                          }`}
                          title={c.status === 'ACTIVE' ? 'Suspend company' : 'Activate company'}
                        >
                          <Power className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-100 md:hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading companies…</div>
          ) : companies.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No companies found.</div>
          ) : (
            companies.map((c) => (
              <div key={c.id} className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="truncate text-xs text-slate-500">{c.email}</div>
                  </div>
                  <Badge tone={statusTone(c.status)}>{c.status}</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <Badge tone="indigo">{c.billingCycle}</Badge>
                  <Badge tone="slate">{c.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global'}</Badge>
                  <Badge tone="blue">{c.activeUsers}/{c.userLimit} seats</Badge>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Next bill: {formatDate(c.nextBillingDate)}</span>
                  <span className={`tabular-nums font-bold ${c.pendingBalancePaise > 0 ? 'text-rose-700' : 'text-slate-500'}`}>
                    {formatINR(c.pendingBalancePaise, { decimals: 2 })}
                  </span>
                </div>
                <div className="flex gap-2 border-t border-slate-100 pt-2">
                  <button type="button" onClick={() => navigate(`/billing?customerId=${c.id}`)} className="btn-secondary flex-1 py-1.5 text-xs">
                    <FileText className="h-3.5 w-3.5" /> Bill
                  </button>
                  <button type="button" onClick={() => openEdit(c)} className="btn-secondary flex-1 py-1.5 text-xs">
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button type="button" onClick={() => toggleStatus(c)} className="btn-secondary px-2.5 py-1.5 text-xs">
                    <Power className={`h-3.5 w-3.5 ${c.status === 'ACTIVE' ? 'text-rose-600' : 'text-emerald-600'}`} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Add Company'}
        subtitle="Configure subscription terms, user limit, billing method, and grace days."
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" form="company-form" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Create Company'}
            </button>
          </>
        }
      >
        <form id="company-form" onSubmit={handleSave} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label-text">Company Name *</label>
            <input
              required
              className="input-field"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Acme Industries Pvt Ltd"
            />
          </div>
          <div>
            <label className="label-text">Billing Email *</label>
            <input
              required
              type="email"
              className="input-field"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="accounts@company.com"
            />
          </div>
          <div>
            <label className="label-text">Phone</label>
            <input
              className="input-field"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="+91 98765 43210"
            />
          </div>
          <div>
            <label className="label-text">GSTIN</label>
            <input
              className="input-field uppercase"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              placeholder="33ABCDE1234F1Z5"
              maxLength={15}
            />
          </div>
          <div>
            <label className="label-text">Start Date *</label>
            <input
              required
              type="date"
              className="input-field"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Billing Cycle</label>
            <SearchableSelect
              className="input-field w-full"
              value={form.billingCycle}
              onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}
            >
              <option value="MONTHLY">Monthly (1 mo)</option>
              <option value="QUARTERLY">Quarterly (3 mo)</option>
              <option value="HALF_YEARLY">Half-Yearly (6 mo)</option>
              <option value="YEARLY">Yearly (12 mo)</option>
              <option value="TWO_YEARLY">Two-Yearly (24 mo)</option>
              <option value="THREE_YEARLY">Three-Yearly (36 mo)</option>
              <option value="CUSTOM">Custom Duration</option>
            </SearchableSelect>
          </div>
          {form.billingCycle === 'CUSTOM' && (
            <div>
              <label className="label-text">Custom Months</label>
              <input
                type="number"
                min="1"
                max="60"
                className="input-field tabular-nums"
                value={form.customBillingMonths}
                onChange={(e) => setForm({ ...form, customBillingMonths: e.target.value })}
              />
            </div>
          )}
          <div>
            <label className="label-text">Billing Method</label>
            <SearchableSelect
              className="input-field w-full"
              value={form.billingMethod}
              onChange={(e) => setForm({ ...form, billingMethod: e.target.value })}
            >
              <option value="GLOBAL">User-wise — Global (highest role once)</option>
              <option value="PER_ERP">User-wise — Per ERP (each ERP access)</option>
              <option value="ROLE_WISE">Role-wise (grouped by role price)</option>
              <option value="COMPANY_WISE">Company-wise (flat base fee only)</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="label-text">Payment Terms</label>
            <SearchableSelect
              className="input-field w-full"
              value={form.paymentTerms}
              onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
            >
              <option value="PREPAID">Prepaid (pay in advance)</option>
              <option value="POSTPAID">Postpaid (pay after period)</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="label-text">Renewal Mode</label>
            <SearchableSelect
              className="input-field w-full"
              value={form.renewalMode}
              onChange={(e) => setForm({ ...form, renewalMode: e.target.value })}
            >
              <option value="BOTH">Both (Auto or Manual)</option>
              <option value="AUTO">Automatic Renewal</option>
              <option value="MANUAL">Manual Renewal</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="label-text">Monthly Base Fee (INR)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.baseFeeRupees}
              onChange={(e) => setForm({ ...form, baseFeeRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">One-Time Setup Fee (INR)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.setupFeeRupees}
              onChange={(e) => setForm({ ...form, setupFeeRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Dedicated Hosting (INR/mo)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.hostingFeeRupees}
              onChange={(e) => setForm({ ...form, hostingFeeRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Storage &amp; Backup (INR/mo)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.storageAddonRupees}
              onChange={(e) => setForm({ ...form, storageAddonRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Included Users (Company-wise)</label>
            <input
              type="number"
              min="0"
              className="input-field tabular-nums"
              value={form.includedUsers}
              onChange={(e) => setForm({ ...form, includedUsers: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Extra User Rate (INR/mo)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.extraUserRateRupees}
              onChange={(e) => setForm({ ...form, extraUserRateRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Min. Monthly Charge (INR)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.minimumChargeRupees}
              onChange={(e) => setForm({ ...form, minimumChargeRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Late Fee (INR)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="input-field tabular-nums"
              value={form.lateFeeRupees}
              onChange={(e) => setForm({ ...form, lateFeeRupees: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Free Trial Days</label>
            <input
              type="number"
              min="0"
              max="365"
              className="input-field tabular-nums"
              value={form.trialDays}
              onChange={(e) => setForm({ ...form, trialDays: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Yearly Discount (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              className="input-field tabular-nums"
              value={form.yearlyDiscountPercent}
              onChange={(e) => setForm({ ...form, yearlyDiscountPercent: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">User Limit *</label>
            <input
              required
              type="number"
              min="1"
              className="input-field tabular-nums"
              value={form.userLimit}
              onChange={(e) => setForm({ ...form, userLimit: e.target.value })}
            />
          </div>
          <div>
            <label className="label-text">Grace Days *</label>
            <input
              required
              type="number"
              min="0"
              max="365"
              className="input-field tabular-nums"
              value={form.graceDays}
              onChange={(e) => setForm({ ...form, graceDays: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2 grid gap-3 rounded-xl border border-indigo-200/70 bg-indigo-50/40 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/20 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2 lg:col-span-3 text-xs font-bold uppercase tracking-wide text-indigo-800 dark:text-indigo-300">
              GST Place of Supply, RBI Mandate &amp; Customer Portal
            </div>
            <div>
              <label className="label-text">State Code (2-digit GST)</label>
              <input
                maxLength={2}
                placeholder="33 (TN)"
                className="input-field tabular-nums"
                value={form.stateCode}
                onChange={(e) => setForm({ ...form, stateCode: e.target.value.replace(/\D/g, '').slice(0, 2) })}
              />
            </div>
            <div>
              <label className="label-text">Preferred Mandate Rail</label>
              <SearchableSelect
                className="input-field w-full"
                value={form.preferredMandateRail}
                onChange={(e) => setForm({ ...form, preferredMandateRail: e.target.value })}
              >
                <option value="UPI_AUTOPAY">UPI AutoPay (≤₹15k)</option>
                <option value="ENACH">eNACH (&gt;₹15k / Annual)</option>
                <option value="CARD_EMANDATE">Card e-Mandate</option>
                <option value="MANUAL">Manual</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Mandate Status</label>
              <SearchableSelect
                className="input-field w-full"
                value={form.mandateStatus}
                onChange={(e) => setForm({ ...form, mandateStatus: e.target.value })}
              >
                <option value="NONE">None</option>
                <option value="PENDING_AUTH">Pending Auth</option>
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused</option>
                <option value="REVOKED">Revoked</option>
                <option value="EXPIRED">Expired</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="label-text">Mandate Ceiling (INR)</label>
              <input
                type="number"
                min="0"
                placeholder="e.g. 15000"
                className="input-field tabular-nums"
                value={form.mandateMaxRupees}
                onChange={(e) => setForm({ ...form, mandateMaxRupees: e.target.value })}
              />
            </div>
            <div>
              <label className="label-text">Portal Login Email</label>
              <input
                type="email"
                placeholder="Same as billing email"
                className="input-field"
                value={form.portalEmail}
                onChange={(e) => setForm({ ...form, portalEmail: e.target.value })}
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5 text-xs">
              <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={Boolean(form.isExport)}
                  onChange={(e) => setForm({ ...form, isExport: e.target.checked })}
                />
                Zero-Rated Export (LUT)
              </label>
              <label className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={Boolean(form.portalEnabled)}
                  onChange={(e) => setForm({ ...form, portalEnabled: e.target.checked })}
                />
                Customer Portal Enabled
              </label>
            </div>
            {form.isExport && (
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="label-text">LUT Number (Export Reference)</label>
                <input
                  className="input-field"
                  placeholder="AD33..."
                  value={form.lutNumber}
                  onChange={(e) => setForm({ ...form, lutNumber: e.target.value })}
                />
              </div>
            )}
          </div>
          <div className="sm:col-span-2">
            <label className="label-text">Address</label>
            <textarea
              rows={2}
              className="input-field"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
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
