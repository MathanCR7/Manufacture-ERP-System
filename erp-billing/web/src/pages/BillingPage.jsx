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
import { Badge, billingMethodLabel, statusTone } from '../components/Badge';
import { Modal } from '../components/Modal';
import { Pagination } from '../components/Pagination';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

export function BillingPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [companies, setCompanies] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(searchParams.get('customerId') || '');
  const [billingCycleOverride, setBillingCycleOverride] = useState('');
  const [customMonthsOverride, setCustomMonthsOverride] = useState('18');
  const [billingMethodOverride, setBillingMethodOverride] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState(null); // null = all
  const [selectedRoleIds, setSelectedRoleIds] = useState(null); // null = all
  const [baseFeeOverrideRupees, setBaseFeeOverrideRupees] = useState('');
  const [setupFeeRupees, setSetupFeeRupees] = useState('');
  const [hostingFeeRupees, setHostingFeeRupees] = useState('');
  const [storageAddonRupees, setStorageAddonRupees] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [negotiatedDiscountPercent, setNegotiatedDiscountPercent] = useState('');
  const [proRataDays, setProRataDays] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [invoices, setInvoices] = useState([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [cycleFilter, setCycleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [invPage, setInvPage] = useState(1);
  const [invPageSize, setInvPageSize] = useState(10);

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

  const loadPreview = async (customerId, overrides = {}) => {
    if (!customerId) {
      setPreview(null);
      return;
    }
    setPreviewLoading(true);
    try {
      const m = overrides.billingMethodOverride !== undefined ? overrides.billingMethodOverride : billingMethodOverride;
      const cy = overrides.billingCycleOverride !== undefined ? overrides.billingCycleOverride : billingCycleOverride;
      const u = overrides.selectedUserIds !== undefined ? overrides.selectedUserIds : selectedUserIds;
      const r = overrides.selectedRoleIds !== undefined ? overrides.selectedRoleIds : selectedRoleIds;
      const b = overrides.baseFeeOverrideRupees !== undefined ? overrides.baseFeeOverrideRupees : baseFeeOverrideRupees;

      const params = {};
      if (m) params.billingMethod = m;
      if (cy) params.billingCycle = cy;
      if (cy === 'CUSTOM') params.customMonths = customMonthsOverride || 18;
      if (Array.isArray(u)) params.selectedUserIds = u.join(',');
      if (Array.isArray(r)) params.selectedRoleIds = r.join(',');
      if (b !== '' && b !== null && b !== undefined) params.baseFeeOverrideRupees = b;
      if (setupFeeRupees !== '') {
        params.includeSetupFee = Number(setupFeeRupees) > 0 ? 'true' : 'false';
        params.setupFeeOverrideRupees = setupFeeRupees;
      }
      if (hostingFeeRupees !== '') params.hostingFeeOverrideRupees = hostingFeeRupees;
      if (storageAddonRupees !== '') params.storageAddonOverrideRupees = storageAddonRupees;
      if (couponCode.trim()) params.couponCode = couponCode.trim().toUpperCase();
      if (negotiatedDiscountPercent !== '') params.negotiatedDiscountPercent = negotiatedDiscountPercent;
      if (proRataDays !== '') {
        params.proRataDays = proRataDays;
        params.proRataTotalDays = 30;
      }

      const { data } = await api.get(`/billing/preview/${customerId}`, { params });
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
    setSelectedUserIds(null);
    setSelectedRoleIds(null);
    setBillingCycleOverride('');
    setBillingMethodOverride('');
    setBaseFeeOverrideRupees('');
    setSetupFeeRupees('');
    setHostingFeeRupees('');
    setStorageAddonRupees('');
    setCouponCode('');
    setNegotiatedDiscountPercent('');
    setProRataDays('');
    if (selectedCustomerId) {
      loadPreview(selectedCustomerId, {
        billingCycleOverride: '',
        billingMethodOverride: '',
        selectedUserIds: null,
        selectedRoleIds: null,
        baseFeeOverrideRupees: '',
      });
    }
  }, [selectedCustomerId]);

  useEffect(() => {
    if (!selectedCustomerId) return;
    const t = setTimeout(() => loadPreview(selectedCustomerId), 220);
    return () => clearTimeout(t);
  }, [
    billingCycleOverride,
    customMonthsOverride,
    billingMethodOverride,
    selectedUserIds,
    selectedRoleIds,
    baseFeeOverrideRupees,
    setupFeeRupees,
    hostingFeeRupees,
    storageAddonRupees,
    couponCode,
    negotiatedDiscountPercent,
    proRataDays,
  ]);

  useEffect(() => {
    setInvPage(1);
    const t = setTimeout(loadInvoices, 200);
    return () => clearTimeout(t);
  }, [statusFilter, cycleFilter, search]);

  const handleGenerateSingle = async () => {
    if (!selectedCustomerId) return;
    setBusy(true);
    try {
      const payload = {
        ...(billingCycleOverride ? { billingCycleOverride } : {}),
        ...(billingCycleOverride === 'CUSTOM' ? { customMonthsOverride: Number(customMonthsOverride || 18) } : {}),
        ...(billingMethodOverride ? { billingMethodOverride } : {}),
        ...(Array.isArray(selectedUserIds) ? { selectedUserIds } : {}),
        ...(Array.isArray(selectedRoleIds) ? { selectedRoleIds } : {}),
        ...(baseFeeOverrideRupees !== '' ? { baseFeeOverrideRupees: Number(baseFeeOverrideRupees) } : {}),
        ...(setupFeeRupees !== ''
          ? { includeSetupFee: Number(setupFeeRupees) > 0, setupFeeOverrideRupees: Number(setupFeeRupees) }
          : {}),
        ...(hostingFeeRupees !== '' ? { hostingFeeOverrideRupees: Number(hostingFeeRupees) } : {}),
        ...(storageAddonRupees !== '' ? { storageAddonOverrideRupees: Number(storageAddonRupees) } : {}),
        ...(couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
        ...(negotiatedDiscountPercent !== '' ? { negotiatedDiscountPercent: Number(negotiatedDiscountPercent) } : {}),
        ...(proRataDays !== '' ? { proRataDays: Number(proRataDays), proRataTotalDays: 30 } : {}),
      };
      const { data } = await api.post(`/billing/invoices/generate/${selectedCustomerId}`, payload);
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

  const toggleUserSelection = (userId) => {
    const allIds = (preview?.availableUsers || []).map((u) => u.id);
    const current = Array.isArray(selectedUserIds) ? new Set(selectedUserIds) : new Set(allIds);
    if (current.has(userId)) current.delete(userId);
    else current.add(userId);
    setSelectedUserIds([...current]);
  };

  const toggleRoleSelection = (roleId) => {
    const allIds = (preview?.availableRoles || []).map((r) => r.id);
    const current = Array.isArray(selectedRoleIds) ? new Set(selectedRoleIds) : new Set(allIds);
    if (current.has(roleId)) current.delete(roleId);
    else current.add(roleId);
    setSelectedRoleIds([...current]);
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

  const handleSendReminder = async () => {
    if (!selectedCustomerId) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/billing/reminders/send/${selectedCustomerId}`, {});
      showToast(data.message, data.devLogged ? 'info' : 'success');
    } catch (err) {
      showToast(getApiError(err, 'Failed to send renewal reminder'), 'error');
    } finally {
      setBusy(false);
    }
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
        <div className="flex flex-wrap gap-2">
          {selectedCustomerId && (
            <button type="button" disabled={busy} onClick={handleSendReminder} className="btn-secondary">
              <Mail className="h-4 w-4 text-brand-600" />
              Send Renewal Notice
            </button>
          )}
          <button type="button" disabled={busy} onClick={handleGenerateDue} className="btn-secondary">
            <Zap className="h-4 w-4 text-amber-600" />
            Generate All Due Invoices
          </button>
        </div>
      </div>

      {/* Live Preview Card with Selective Billing Controls */}
      <div className="card p-5">
        <div className="mb-4 grid items-end gap-3 lg:grid-cols-12">
          <div className="lg:col-span-3">
            <label htmlFor="preview-customer-select" className="label-text">Company</label>
            <SearchableSelect
              id="preview-customer-select"
              className="input-field w-full"
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
            >
              <option value="">Select a company…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.billingCycle})
                </option>
              ))}
            </SearchableSelect>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="preview-cycle-select" className="label-text">Billing Cycle</label>
            <SearchableSelect
              id="preview-cycle-select"
              className="input-field w-full"
              value={billingCycleOverride}
              onChange={(e) => setBillingCycleOverride(e.target.value)}
            >
              <option value="">Company Default</option>
              <option value="MONTHLY">Monthly (1 mo)</option>
              <option value="QUARTERLY">Quarterly (3 mo)</option>
              <option value="HALF_YEARLY">Half-Yearly (6 mo)</option>
              <option value="YEARLY">Yearly (12 mo)</option>
              <option value="TWO_YEARLY">2 Years (24 mo)</option>
              <option value="THREE_YEARLY">3 Years (36 mo)</option>
              <option value="CUSTOM">Custom Months</option>
            </SearchableSelect>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="preview-method-select" className="label-text">Billing Mode</label>
            <SearchableSelect
              id="preview-method-select"
              className="input-field w-full"
              value={billingMethodOverride}
              onChange={(e) => {
                setBillingMethodOverride(e.target.value);
                setSelectedUserIds(null);
                setSelectedRoleIds(null);
              }}
            >
              <option value="">Company Default</option>
              <option value="GLOBAL">User-wise (Global)</option>
              <option value="PER_ERP">User-wise (Per ERP)</option>
              <option value="ROLE_WISE">Role-wise</option>
              <option value="COMPANY_WISE">Company-wise (Flat Fee)</option>
            </SearchableSelect>
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="preview-base-override" className="label-text">
              {(billingMethodOverride || preview?.billingMethod) === 'COMPANY_WISE' ? 'Flat Fee (₹/mo)' : 'Base Fee (₹)'}
            </label>
            <input
              id="preview-base-override"
              type="number"
              min="0"
              step="0.01"
              placeholder={preview ? String((preview.customer?.baseFeePaise || 0) / 100) : '0'}
              className="input-field tabular-nums"
              value={baseFeeOverrideRupees}
              onChange={(e) => setBaseFeeOverrideRupees(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2 lg:col-span-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="btn-secondary px-3 text-xs"
            >
              {showAdvanced ? 'Hide Extras' : 'Extras & Discount'}
            </button>
            {preview && (
              <button type="button" disabled={busy} onClick={handleGenerateSingle} className="btn-primary flex-1 lg:flex-none">
                <FileText className="h-4 w-4" />
                Create ({formatINR(preview.totalPaise, { decimals: 2 })})
              </button>
            )}
          </div>
        </div>

        {/* Advanced Commercial Charges, Pro-rata & Coupon Controls */}
        {(showAdvanced || billingCycleOverride === 'CUSTOM') && (
          <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-800/40 sm:grid-cols-2 lg:grid-cols-6">
            {billingCycleOverride === 'CUSTOM' && (
              <div>
                <label className="label-text">Custom Months</label>
                <input
                  type="number"
                  min="1"
                  max="60"
                  className="input-field tabular-nums"
                  value={customMonthsOverride}
                  onChange={(e) => setCustomMonthsOverride(e.target.value)}
                />
              </div>
            )}
            <div>
              <label className="label-text">Setup Fee (One-Time ₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="Auto"
                className="input-field tabular-nums"
                value={setupFeeRupees}
                onChange={(e) => setSetupFeeRupees(e.target.value)}
              />
            </div>
            <div>
              <label className="label-text">Hosting (₹/mo)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="0"
                className="input-field tabular-nums"
                value={hostingFeeRupees}
                onChange={(e) => setHostingFeeRupees(e.target.value)}
              />
            </div>
            <div>
              <label className="label-text">Storage Add-on (₹/mo)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="0"
                className="input-field tabular-nums"
                value={storageAddonRupees}
                onChange={(e) => setStorageAddonRupees(e.target.value)}
              />
            </div>
            <div>
              <label className="label-text">Coupon Code</label>
              <input
                className="input-field uppercase"
                placeholder="e.g. WELCOME10"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              />
            </div>
            <div>
              <label className="label-text">Negotiated Disc (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                placeholder="0"
                className="input-field tabular-nums"
                value={negotiatedDiscountPercent}
                onChange={(e) => setNegotiatedDiscountPercent(e.target.value)}
              />
            </div>
            <div>
              <label className="label-text">Pro-rata Days (/30)</label>
              <input
                type="number"
                min="1"
                max="30"
                placeholder="Full"
                className="input-field tabular-nums"
                value={proRataDays}
                onChange={(e) => setProRataDays(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* Selective Checkboxes */}
        {preview && (billingMethodOverride || preview.billingMethod) === 'ROLE_WISE' && (preview.availableRoles || []).length > 0 && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Select Roles to Include
              </span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedRoleIds(null)} className="font-semibold text-brand-600 hover:underline">
                  Select All
                </button>
                <button type="button" onClick={() => setSelectedRoleIds([])} className="font-semibold text-slate-500 hover:underline">
                  Clear
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {preview.availableRoles.map((r) => {
                const checked = !Array.isArray(selectedRoleIds) || selectedRoleIds.includes(r.id);
                return (
                  <label
                    key={r.id}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      checked
                        ? 'border-brand-500 bg-blue-50 text-brand-800 dark:border-brand-500/70 dark:bg-brand-600/20 dark:text-blue-200'
                        : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleRoleSelection(r.id)}
                      className="h-3.5 w-3.5 rounded text-brand-600"
                    />
                    {r.name} ({r.seatCount}) — {r.monthlyPricePaise === 0 ? 'Free' : formatINR(r.monthlyPricePaise)}
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {preview &&
          ['GLOBAL', 'PER_ERP'].includes(billingMethodOverride || preview.billingMethod) &&
          (preview.availableUsers || []).length > 0 && (
            <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/50">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Selective User Billing ({Array.isArray(selectedUserIds) ? selectedUserIds.length : preview.availableUsers.length}/{preview.availableUsers.length} selected)
                </span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setSelectedUserIds(null)} className="font-semibold text-brand-600 hover:underline">
                    Select All
                  </button>
                  <button type="button" onClick={() => setSelectedUserIds([])} className="font-semibold text-slate-500 hover:underline">
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid max-h-40 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                {preview.availableUsers.map((u) => {
                  const checked = !Array.isArray(selectedUserIds) || selectedUserIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                        checked
                          ? 'border-brand-400 bg-white text-slate-900 dark:border-brand-500/60 dark:bg-slate-900 dark:text-slate-100'
                          : 'border-slate-200 bg-slate-100/70 text-slate-400 dark:border-slate-700 dark:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUserSelection(u.id)}
                        className="h-3.5 w-3.5 shrink-0 rounded text-brand-600"
                      />
                      <span className="truncate font-semibold">{u.fullName}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

        {previewLoading ? (
          <div className="py-8 text-center text-sm text-slate-500">Calculating preview…</div>
        ) : preview ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
              <Badge tone="indigo">{preview.billingCycle}</Badge>
              <Badge tone="slate">{billingMethodLabel(preview.billingMethod)}</Badge>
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

            <div className="ml-auto w-full max-w-sm space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Base Fee</span>
                <span className="tabular-nums">{formatINR(preview.baseFeePaise, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>User Charges</span>
                <span className="tabular-nums">{formatINR(preview.userChargesPaise, { decimals: 2 })}</span>
              </div>
              {(preview.extraLines || []).map((line, i) => (
                <div key={i} className="flex justify-between text-slate-600">
                  <span className="truncate pr-2">{line.label}</span>
                  <span className="tabular-nums">{formatINR(line.periodPricePaise, { decimals: 2 })}</span>
                </div>
              ))}
              {(preview.appliedDiscounts || []).map((d, i) => (
                <div key={i} className="flex justify-between text-emerald-700">
                  <span className="truncate pr-2">{d.name}</span>
                  <span className="tabular-nums">-{formatINR(d.amountPaise, { decimals: 2 })}</span>
                </div>
              ))}
              {preview.couponError && (
                <div className="rounded bg-rose-50 px-2 py-1 text-xs text-rose-700">{preview.couponError}</div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-medium text-slate-800">
                <span>Taxable Subtotal</span>
                <span className="tabular-nums">{formatINR(preview.subtotalPaise, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>CGST ({(preview.gstPercent / 2).toFixed(1)}%) + SGST ({(preview.gstPercent / 2).toFixed(1)}%)</span>
                <span className="tabular-nums">{formatINR(preview.gstAmountPaise, { decimals: 2 })}</span>
              </div>
              <div className="flex justify-between border-t-2 border-slate-900 pt-2 text-base font-extrabold text-slate-900">
                <span>Total Payable</span>
                <span className="tabular-nums">{formatINR(preview.totalPaise, { decimals: 2 })}</span>
              </div>
              {preview.setupFeePaise > 0 && (
                <div className="flex justify-between border-t border-dashed border-slate-300 pt-1.5 text-xs text-slate-500">
                  <span>Next Recurring Cycle</span>
                  <span className="tabular-nums font-semibold">{formatINR(preview.recurringTotalPaise, { decimals: 2 })}</span>
                </div>
              )}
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
            <SearchableSelect
              id="invoice-status-filter"
              aria-label="Filter invoices by status"
              className="input-field w-full sm:w-40"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIAL">Partial</option>
              <option value="PAID">Paid</option>
              <option value="VOID">Void</option>
            </SearchableSelect>
            <SearchableSelect
              id="invoice-cycle-filter"
              aria-label="Filter invoices by billing cycle"
              className="input-field w-full sm:w-44"
              value={cycleFilter}
              onChange={(e) => setCycleFilter(e.target.value)}
            >
              <option value="">All cycles</option>
              <option value="MONTHLY">Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="HALF_YEARLY">Half-Yearly</option>
              <option value="YEARLY">Yearly</option>
              <option value="TWO_YEARLY">2 Years</option>
              <option value="THREE_YEARLY">3 Years</option>
              <option value="CUSTOM">Custom</option>
            </SearchableSelect>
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
                invoices.slice((invPage - 1) * invPageSize, invPage * invPageSize).map((inv) => (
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
            invoices.slice((invPage - 1) * invPageSize, invPage * invPageSize).map((inv) => (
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

      {!invoicesLoading && invoices.length > 0 && (
        <div className="card overflow-hidden">
          <Pagination
            totalItems={invoices.length}
            page={invPage}
            pageSize={invPageSize}
            pageSizeOptions={[5, 10, 25]}
            onPageChange={setInvPage}
            onPageSizeChange={(n) => {
              setInvPageSize(n);
              setInvPage(1);
            }}
            label="invoices"
          />
        </div>
      )}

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
              <button
                type="button"
                onClick={() => {
                  setActiveInvoice(null);
                  navigate('/compliance');
                }}
                className="btn-secondary"
              >
                Credit Note / Dunning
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
                <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px]">
                  <span className="rounded-full bg-white/15 px-2 py-0.5 font-semibold text-blue-100">
                    {activeInvoice.supplyType === 'INTER_STATE'
                      ? 'IGST (Inter-State)'
                      : activeInvoice.supplyType === 'EXPORT_ZERO_RATED'
                      ? 'Export (0% LUT)'
                      : 'CGST + SGST (Intra-State)'}
                  </span>
                  <span className="rounded-full bg-white/15 px-2 py-0.5 font-semibold text-blue-100">
                    SAC: {activeInvoice.sacCode || activeInvoice.priceSnapshot?.terms?.sacCode || '998314'}
                  </span>
                  <span className="rounded-full bg-white/15 px-2 py-0.5 font-semibold text-amber-200">
                    Rail: {(activeInvoice.recommendedRail || (activeInvoice.totalPaise > 1500000 ? 'ENACH' : 'UPI_AUTOPAY')) === 'ENACH' ? 'eNACH (>₹15k)' : 'UPI AutoPay (≤₹15k)'}
                  </span>
                  {activeInvoice.preDebitNoticedAt && (
                    <span className="rounded-full bg-emerald-500/25 px-2 py-0.5 font-semibold text-emerald-200">
                      24h Notice Sent
                    </span>
                  )}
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
