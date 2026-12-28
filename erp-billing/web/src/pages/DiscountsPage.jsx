import { useEffect, useState } from 'react';
import { Percent, Tag, Settings2, Plus, Pencil, Trash2, Check, Save } from 'lucide-react';
import { api, getApiError } from '../lib/api';
import { formatDate, formatINR } from '../lib/format';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

const emptyRule = (category = 'COUPON') => ({
  name: '',
  code: '',
  category,
  kind: 'PERCENT',
  value: category === 'ADVANCE_DURATION' ? '10' : '5',
  billingCycle: category === 'ADVANCE_DURATION' ? 'YEARLY' : '',
  minUsers: category === 'BULK_USER' ? '15' : '',
  minAmountRupees: '',
  maxUses: '',
  validFrom: '',
  validUntil: '',
  isCombinable: category !== 'ADVANCE_DURATION',
  isActive: true,
  description: '',
});

export function DiscountsPage() {
  const [tab, setTab] = useState('slabs'); // slabs | coupons | settings
  const [rules, setRules] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyRule('COUPON'));
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();

  const load = async () => {
    setLoading(true);
    try {
      const [rRes, sRes] = await Promise.all([
        api.get('/discounts/rules'),
        api.get('/discounts/settings'),
      ]);
      setRules(rRes.data.rules || []);
      setSettings({
        ...sRes.data.settings,
        defaultLateFeeRupees: String((sRes.data.settings?.defaultLateFeePaise || 0) / 100),
      });
    } catch (err) {
      showToast(getApiError(err, 'Failed to load discount rules'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const slabs = rules.filter((r) => r.category !== 'COUPON');
  const coupons = rules.filter((r) => r.category === 'COUPON');

  const openCreate = (cat) => {
    setEditing(null);
    setForm(emptyRule(cat));
    setModalOpen(true);
  };

  const openEdit = (rule) => {
    setEditing(rule);
    setForm({
      name: rule.name || '',
      code: rule.code || '',
      category: rule.category,
      kind: rule.kind || 'PERCENT',
      value: rule.kind === 'FLAT_PAISE' ? String(Number(rule.value || 0) / 100) : String(rule.value ?? 0),
      billingCycle: rule.billingCycle || '',
      minUsers: rule.minUsers ? String(rule.minUsers) : '',
      minAmountRupees: rule.minAmountPaise ? String(rule.minAmountPaise / 100) : '',
      maxUses: rule.maxUses ? String(rule.maxUses) : '',
      validFrom: rule.validFrom ? String(rule.validFrom).slice(0, 10) : '',
      validUntil: rule.validUntil ? String(rule.validUntil).slice(0, 10) : '',
      isCombinable: Boolean(rule.isCombinable),
      isActive: rule.isActive !== false,
      description: rule.description || '',
    });
    setModalOpen(true);
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        code: form.code ? form.code.toUpperCase() : null,
        category: form.category,
        kind: form.kind,
        value: form.kind === 'FLAT_PAISE' ? 0 : Number(form.value || 0),
        ...(form.kind === 'FLAT_PAISE' ? { valueRupees: Number(form.value || 0) } : {}),
        billingCycle: form.category === 'ADVANCE_DURATION' ? form.billingCycle || null : null,
        minUsers: form.category === 'BULK_USER' && form.minUsers ? Number(form.minUsers) : null,
        minAmountRupees: form.minAmountRupees !== '' ? Number(form.minAmountRupees) : null,
        maxUses: form.maxUses !== '' ? Number(form.maxUses) : null,
        validFrom: form.validFrom || null,
        validUntil: form.validUntil || null,
        isCombinable: Boolean(form.isCombinable),
        isActive: Boolean(form.isActive),
        description: form.description || null,
      };
      if (editing) {
        await api.put(`/discounts/rules/${editing.id}`, payload);
        showToast('Discount rule updated');
      } else {
        await api.post('/discounts/rules', payload);
        showToast('Discount rule created');
      }
      setModalOpen(false);
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule) => {
    try {
      await api.put(`/discounts/rules/${rule.id}`, { isActive: !rule.isActive });
      showToast(rule.isActive ? 'Rule paused' : 'Rule activated');
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const handleDeleteRule = async (rule) => {
    if (!window.confirm(`Delete discount rule "${rule.name}"?`)) return;
    try {
      await api.delete(`/discounts/rules/${rule.id}`);
      showToast('Discount rule deleted');
      load();
    } catch (err) {
      showToast(getApiError(err), 'error');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/discounts/settings', {
        defaultBillingCycle: settings.defaultBillingCycle,
        defaultBillingMethod: settings.defaultBillingMethod,
        proRataEnabled: Boolean(settings.proRataEnabled),
        proRataMode: settings.proRataMode,
        defaultTrialDays: Number(settings.defaultTrialDays || 0),
        defaultGraceDays: Number(settings.defaultGraceDays || 0),
        defaultRenewalMode: settings.defaultRenewalMode,
        gstPercent: Number(settings.gstPercent || 18),
        allowDiscountStacking: Boolean(settings.allowDiscountStacking),
        multiErpDiscountPercent: Number(settings.multiErpDiscountPercent || 0),
        loyaltyDiscountPercent: Number(settings.loyaltyDiscountPercent || 0),
        earlyRenewalDiscountPercent: Number(settings.earlyRenewalDiscountPercent || 0),
        defaultLateFeeRupees: Number(settings.defaultLateFeeRupees || 0),
      });
      showToast('Billing engine settings saved');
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
          <h2 className="text-xl font-bold text-slate-900">Discounts &amp; Billing Rules</h2>
          <p className="text-sm text-slate-500">
            Configure advance payment slabs (0%–22%), bulk user discounts, promo coupons, and global engine settings
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openCreate('ADVANCE_DURATION')} className="btn-secondary">
            <Plus className="h-4 w-4" />
            New Slab
          </button>
          <button type="button" onClick={() => openCreate('COUPON')} className="btn-primary">
            <Plus className="h-4 w-4" />
            New Coupon
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'slabs', label: `Discount Slabs (${slabs.length})`, icon: Percent },
          { key: 'coupons', label: `Promo Coupons (${coupons.length})`, icon: Tag },
          { key: 'settings', label: 'Billing Engine Settings', icon: Settings2 },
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

      {loading ? (
        <div className="card p-10 text-center text-sm text-slate-500">Loading discount rules…</div>
      ) : tab === 'slabs' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {slabs.map((rule) => (
            <div key={rule.id} className="card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge tone={rule.category === 'ADVANCE_DURATION' ? 'indigo' : rule.category === 'BULK_USER' ? 'blue' : 'green'}>
                      {rule.category.replace('_', ' ')}
                    </Badge>
                    <h3 className="mt-2 text-base font-bold text-slate-900">{rule.name}</h3>
                  </div>
                  <div className="text-right">
                    <div className="tabular-nums text-2xl font-extrabold text-brand-600">
                      {rule.kind === 'PERCENT' ? `${rule.value}%` : formatINR(rule.value)}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {rule.billingCycle || (rule.minUsers ? `${rule.minUsers}+ users` : 'Rule')}
                    </div>
                  </div>
                </div>
                {rule.description && <p className="mt-2 text-xs text-slate-500">{rule.description}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone={rule.isActive ? 'green' : 'slate'}>{rule.isActive ? 'ACTIVE' : 'PAUSED'}</Badge>
                  {rule.isCombinable && <Badge tone="amber">STACKABLE</Badge>}
                </div>
              </div>
              <div className="mt-4 flex items-center justify-end gap-1 border-t border-slate-100 pt-3">
                <button type="button" onClick={() => handleToggleRule(rule)} className="btn-secondary px-2.5 py-1 text-xs">
                  {rule.isActive ? 'Pause' : 'Enable'}
                </button>
                <button type="button" onClick={() => openEdit(rule)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" title="Edit">
                  <Pencil className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => handleDeleteRule(rule)} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50" title="Delete">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'coupons' ? (
        <div className="card overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Campaign</th>
                  <th className="px-4 py-3 text-right">Discount</th>
                  <th className="px-4 py-3 text-center">Usage</th>
                  <th className="px-4 py-3">Valid Until</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {coupons.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      No promo coupons yet. Click &ldquo;New Coupon&rdquo; to create one.
                    </td>
                  </tr>
                ) : (
                  coupons.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono text-xs font-bold text-brand-700">{c.code}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="text-xs text-slate-500">{c.isCombinable ? 'Combinable with slabs' : 'Exclusive'}</div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-bold text-emerald-700">
                        {c.kind === 'PERCENT' ? `${c.value}%` : formatINR(c.value)}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums text-xs text-slate-600">
                        {c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ' / ∞'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{c.validUntil ? formatDate(c.validUntil) : 'No expiry'}</td>
                      <td className="px-4 py-3">
                        <Badge tone={c.isActive ? 'green' : 'slate'}>{c.isActive ? 'ACTIVE' : 'PAUSED'}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => openEdit(c)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100">
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button type="button" onClick={() => handleDeleteRule(c)} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50">
                            <Trash2 className="h-4 w-4" />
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
            {coupons.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">No promo coupons yet.</div>
            ) : (
              coupons.map((c) => (
                <div key={c.id} className="space-y-1.5 p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-brand-700">{c.code}</span>
                    <Badge tone={c.isActive ? 'green' : 'slate'}>{c.isActive ? 'ACTIVE' : 'PAUSED'}</Badge>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{c.name}</div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>{c.kind === 'PERCENT' ? `${c.value}% off` : `${formatINR(c.value)} off`}</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => openEdit(c)} className="font-semibold text-brand-600">Edit</button>
                      <button type="button" onClick={() => handleDeleteRule(c)} className="font-semibold text-rose-600">Delete</button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        settings && (
          <form onSubmit={handleSaveSettings} className="card max-w-4xl space-y-5 p-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="label-text">Default Billing Cycle</label>
                <SearchableSelect
                  className="input-field w-full"
                  value={settings.defaultBillingCycle}
                  onChange={(e) => setSettings({ ...settings, defaultBillingCycle: e.target.value })}
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly (3 mo)</option>
                  <option value="HALF_YEARLY">Half-Yearly (6 mo)</option>
                  <option value="YEARLY">Yearly (12 mo)</option>
                  <option value="TWO_YEARLY">2 Years</option>
                  <option value="THREE_YEARLY">3 Years</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="label-text">Default Billing Method</label>
                <SearchableSelect
                  className="input-field w-full"
                  value={settings.defaultBillingMethod}
                  onChange={(e) => setSettings({ ...settings, defaultBillingMethod: e.target.value })}
                >
                  <option value="GLOBAL">Global User-wise</option>
                  <option value="PER_ERP">Per ERP</option>
                  <option value="ROLE_WISE">Role-wise</option>
                  <option value="COMPANY_WISE">Company-wise Flat Fee</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="label-text">Renewal Method</label>
                <SearchableSelect
                  className="input-field w-full"
                  value={settings.defaultRenewalMode}
                  onChange={(e) => setSettings({ ...settings, defaultRenewalMode: e.target.value })}
                >
                  <option value="BOTH">Both Options</option>
                  <option value="AUTO">Automatic Renewal</option>
                  <option value="MANUAL">Manual Renewal</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="label-text">GST Rate (%)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="50"
                  className="input-field tabular-nums"
                  value={settings.gstPercent}
                  onChange={(e) => setSettings({ ...settings, gstPercent: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Default Free Trial (Days)</label>
                <input
                  type="number"
                  min="0"
                  max="365"
                  className="input-field tabular-nums"
                  value={settings.defaultTrialDays}
                  onChange={(e) => setSettings({ ...settings, defaultTrialDays: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Payment Grace Period (Days)</label>
                <input
                  type="number"
                  min="0"
                  max="90"
                  className="input-field tabular-nums"
                  value={settings.defaultGraceDays}
                  onChange={(e) => setSettings({ ...settings, defaultGraceDays: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Default Late Fee (INR)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="input-field tabular-nums"
                  value={settings.defaultLateFeeRupees}
                  onChange={(e) => setSettings({ ...settings, defaultLateFeeRupees: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text">Pro-rata Calculation</label>
                <SearchableSelect
                  className="input-field w-full"
                  value={settings.proRataMode}
                  onChange={(e) => setSettings({ ...settings, proRataMode: e.target.value })}
                >
                  <option value="DAILY">Daily Pro-rata</option>
                  <option value="NONE">Disabled</option>
                </SearchableSelect>
              </div>
              <div>
                <label className="label-text">Early Renewal Discount (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  className="input-field tabular-nums"
                  value={settings.earlyRenewalDiscountPercent}
                  onChange={(e) => setSettings({ ...settings, earlyRenewalDiscountPercent: e.target.value })}
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm dark:border-slate-700 dark:bg-slate-800/40">
              <input
                type="checkbox"
                checked={Boolean(settings.allowDiscountStacking)}
                onChange={(e) => setSettings({ ...settings, allowDiscountStacking: e.target.checked })}
                className="h-4 w-4 rounded text-brand-600"
              />
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">Allow stacking non-combinable discounts</div>
                <div className="text-xs text-slate-500">
                  Off (recommended): picks the best exclusive discount plus stackable volume/multi-ERP rules.
                </div>
              </div>
            </label>

            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="btn-primary">
                <Save className="h-4 w-4" />
                {saving ? 'Saving…' : 'Save Billing Settings'}
              </button>
            </div>
          </form>
        )
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'Create Discount Rule'}
        subtitle="Changes apply immediately to new quotes, live pricing calculator, and future invoices."
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" form="discount-rule-form" disabled={saving} className="btn-primary">
              <Check className="h-4 w-4" />
              {saving ? 'Saving…' : 'Save Rule'}
            </button>
          </>
        }
      >
        <form id="discount-rule-form" onSubmit={handleSaveRule} className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label-text">Rule / Campaign Name *</label>
            <input required className="input-field" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Launch Offer 10% Off" />
          </div>
          <div>
            <label className="label-text">Category</label>
            <SearchableSelect className="input-field w-full" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="ADVANCE_DURATION">Advance Duration Slab</option>
              <option value="BULK_USER">Bulk User Slab</option>
              <option value="MULTI_ERP">Multi-ERP Discount</option>
              <option value="LOYALTY">Loyalty Discount</option>
              <option value="EARLY_RENEWAL">Early Renewal Discount</option>
              <option value="COUPON">Promotional Coupon</option>
              <option value="NEGOTIATED">Negotiated Discount</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="label-text">Code (uppercase)</label>
            <input className="input-field uppercase" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="WELCOME10" />
          </div>
          <div>
            <label className="label-text">Discount Type</label>
            <SearchableSelect className="input-field w-full" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="PERCENT">Percentage (%)</option>
              <option value="FLAT_PAISE">Flat Amount (INR)</option>
            </SearchableSelect>
          </div>
          <div>
            <label className="label-text">{form.kind === 'PERCENT' ? 'Percent (%)' : 'Amount (INR)'} *</label>
            <input required type="number" min="0" step="0.01" className="input-field tabular-nums" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
          </div>
          {form.category === 'ADVANCE_DURATION' && (
            <div>
              <label className="label-text">Billing Cycle</label>
              <SearchableSelect className="input-field w-full" value={form.billingCycle} onChange={(e) => setForm({ ...form, billingCycle: e.target.value })}>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="HALF_YEARLY">Half-Yearly</option>
                <option value="YEARLY">Yearly</option>
                <option value="TWO_YEARLY">2 Years</option>
                <option value="THREE_YEARLY">3 Years</option>
              </SearchableSelect>
            </div>
          )}
          {form.category === 'BULK_USER' && (
            <div>
              <label className="label-text">Minimum Users</label>
              <input type="number" min="1" className="input-field tabular-nums" value={form.minUsers} onChange={(e) => setForm({ ...form, minUsers: e.target.value })} />
            </div>
          )}
          <div>
            <label className="label-text">Min Order Amount (INR)</label>
            <input type="number" min="0" step="0.01" className="input-field tabular-nums" value={form.minAmountRupees} onChange={(e) => setForm({ ...form, minAmountRupees: e.target.value })} />
          </div>
          <div>
            <label className="label-text">Max Uses (optional)</label>
            <input type="number" min="1" className="input-field tabular-nums" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
          </div>
          <div>
            <label className="label-text">Valid Until</label>
            <input type="date" className="input-field" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} />
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.isCombinable} onChange={(e) => setForm({ ...form, isCombinable: e.target.checked })} className="h-4 w-4 rounded text-brand-600" />
              Combinable with other discounts
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="h-4 w-4 rounded text-brand-600" />
              Active
            </label>
          </div>
          <div className="sm:col-span-2">
            <label className="label-text">Description</label>
            <input className="input-field" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </form>
      </Modal>
    </div>
  );
}
