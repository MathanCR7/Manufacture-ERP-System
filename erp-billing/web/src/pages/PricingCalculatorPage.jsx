import { useEffect, useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  Calculator,
  Share2,
  MessageCircle,
  Mail,
  Server,
  ShieldCheck,
  Users,
  Layers,
  Tag,
  Download,
  ExternalLink,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatINR } from '../lib/format';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';

const CYCLE_META = [
  { key: 'MONTHLY', label: 'Monthly', months: 1, tag: 'Flexible' },
  { key: 'QUARTERLY', label: 'Quarterly', months: 3, tag: 'Starter Save' },
  { key: 'HALF_YEARLY', label: 'Half-Yearly', months: 6, tag: 'Smart Save' },
  { key: 'YEARLY', label: 'Yearly', months: 12, tag: 'Most Popular' },
  { key: 'TWO_YEARLY', label: '2 Years', months: 24, tag: 'Best Value' },
  { key: 'THREE_YEARLY', label: '3 Years', months: 36, tag: 'Max Savings' },
  { key: 'CUSTOM', label: 'Custom', months: 18, tag: 'Tailored' },
];

export function PricingCalculatorPage({ isPublic = false }) {
  const [catalog, setCatalog] = useState(null);
  const [cycle, setCycle] = useState('MONTHLY');
  const [customMonths, setCustomMonths] = useState(18);
  const [billingMethod, setBillingMethod] = useState('GLOBAL');
  const [baseFeeRupees, setBaseFeeRupees] = useState(0);
  const [setupFeeRupees, setSetupFeeRupees] = useState(0);
  const [hostingFeeRupees, setHostingFeeRupees] = useState(0);
  const [storageAddonRupees, setStorageAddonRupees] = useState(0);
  const [erpCount, setErpCount] = useState(1);
  const [includedUsers, setIncludedUsers] = useState(10);
  const [extraUserRateRupees, setExtraUserRateRupees] = useState(300);
  const [roleQty, setRoleQty] = useState({});
  const [selectedAddonKeys, setSelectedAddonKeys] = useState([]);
  const [couponCode, setCouponCode] = useState('');
  const [proRataDays, setProRataDays] = useState(30);
  const [estimate, setEstimate] = useState(null);
  const [predictions, setPredictions] = useState([]);
  const [calculating, setCalculating] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    api
      .get('/plans/public')
      .then((res) => {
        setCatalog(res.data);
        setBaseFeeRupees(Number(res.data.stats?.defaultBaseFeeRupees || 0));
        setErpCount(Math.max(1, Number(res.data.stats?.activeErps || 1)));
        const initQty = {};
        (res.data.roles || []).forEach((r) => {
          initQty[r.id] = Number(r.activeSeatCount || 0);
        });
        setRoleQty(initQty);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!catalog) return;
    const t = setTimeout(async () => {
      setCalculating(true);
      try {
        const selectedAddons = (catalog.addonCatalog || [])
          .filter((a) => selectedAddonKeys.includes(a.key))
          .map((a) => ({ name: a.name, monthlyPriceRupees: a.monthlyPriceRupees }));

        const { data } = await api.post('/plans/calculate', {
          billingCycle: cycle,
          customMonths: Number(customMonths || 18),
          billingMethod,
          baseFeeRupees: Number(baseFeeRupees || 0),
          setupFeeRupees: Number(setupFeeRupees || 0),
          hostingFeeRupees: Number(hostingFeeRupees || 0),
          storageAddonRupees: Number(storageAddonRupees || 0),
          includedUsers: Number(includedUsers || 0),
          extraUserRateRupees: Number(extraUserRateRupees || 0),
          erpCount: Number(erpCount || 1),
          roleQuantities: roleQty,
          selectedAddons,
          couponCode: couponCode.trim() || null,
          ...(proRataDays < 30 ? { proRataDays: Number(proRataDays), proRataTotalDays: 30 } : {}),
        });
        setEstimate(data.estimate);
        setPredictions(data.predictions || []);
      } catch {
        // ignore transient inputs
      } finally {
        setCalculating(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [
    catalog,
    cycle,
    customMonths,
    billingMethod,
    baseFeeRupees,
    setupFeeRupees,
    hostingFeeRupees,
    storageAddonRupees,
    includedUsers,
    extraUserRateRupees,
    erpCount,
    roleQty,
    selectedAddonKeys,
    couponCode,
    proRataDays,
  ]);

  const slabByCycle = new Map((catalog?.durationSlabs || []).map((s) => [s.billingCycle, s.value]));
  const maxDiscount = Math.max(0, ...(catalog?.durationSlabs || []).map((s) => Number(s.value || 0)));

  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/plans` : 'https://billing.leonex.net/plans';
  const brand = catalog?.brand || { name: 'ERP Billing Console', email: 'mathansethupathy@gmail.com', phone: '9360163523', whatsapp: '9360163523' };
  const waText = encodeURIComponent(
    `Hello! I calculated an ERP subscription quote on ${brand.name}:\nPlan: ${cycle}${cycle === 'CUSTOM' ? ` (${customMonths} mo)` : ''}\nFirst Invoice: ${estimate ? formatINR(estimate.firstInvoiceTotalPaise, { decimals: 2 }) : '-'}\nSavings: ${estimate ? formatINR(estimate.discountPaise) : '-'}`
  );

  const handleCopyShare = () => {
    navigator.clipboard?.writeText(shareUrl);
    showToast('Public pricing link copied to clipboard!');
  };

  return (
    <div className={isPublic ? 'min-h-screen bg-slate-50 px-4 py-6 dark:bg-slate-950 sm:px-6 lg:px-10' : 'space-y-6'}>
      <div className={isPublic ? 'mx-auto max-w-7xl space-y-6' : 'space-y-6'}>
        {/* Live Advertisement Hero Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-indigo-950 to-brand-900 p-6 text-white shadow-xl sm:p-9">
          <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-indigo-500/20 blur-3xl" />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold backdrop-blur">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                Live Pricing &amp; Savings • Pay Longer, Save up to {maxDiscount || 22}%
              </div>
              <h1 className="text-2xl font-black tracking-tight sm:text-4xl">
                Transparent Multi-ERP SaaS Pricing
              </h1>
              <p className="text-sm text-indigo-100/90 sm:text-base">
                Real-time pricing straight from {brand.name}. Mix monthly, quarterly, half-yearly, yearly or multi-year plans with instant advance &amp; bulk discounts.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <a
                  href={`https://wa.me/91${String(brand.whatsapp).replace(/\D/g, '').slice(-10)}?text=${waText}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-400"
                >
                  <MessageCircle className="h-4 w-4" />
                  Get Quote on WhatsApp
                </a>
                <a
                  href={`mailto:${brand.email}?subject=${encodeURIComponent('ERP Subscription Quote Request')}&body=${waText}`}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <Mail className="h-4 w-4" />
                  Email Sales
                </a>
                <button
                  type="button"
                  onClick={handleCopyShare}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <Share2 className="h-4 w-4" />
                  Share Live Link
                </button>
                <a
                  href="/api/plans/proposal-pdf"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold text-slate-950 shadow-lg transition hover:bg-amber-300"
                >
                  <Download className="h-4 w-4" />
                  Download 4-Page PDF
                </a>
                <a
                  href="/proposal"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                >
                  <ExternalLink className="h-4 w-4" />
                  Responsive Brochure
                </a>
              </div>
            </div>

            {/* Live Stats Tiles */}
            <div className="grid grid-cols-2 gap-3 sm:min-w-[260px]">
              <div className="rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur">
                <Server className="h-4 w-4 text-cyan-300" />
                <div className="tabular-nums mt-2 text-2xl font-extrabold">{catalog?.stats?.activeErps ?? '—'}</div>
                <div className="text-[11px] text-indigo-100/80">Live ERP Hostings</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur">
                <Users className="h-4 w-4 text-emerald-300" />
                <div className="tabular-nums mt-2 text-2xl font-extrabold">{catalog?.stats?.activeUsers ?? '—'}</div>
                <div className="text-[11px] text-indigo-100/80">Active Seats</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur">
                <ShieldCheck className="h-4 w-4 text-amber-300" />
                <div className="tabular-nums mt-2 text-2xl font-extrabold">{catalog?.stats?.defaultTrialDays ?? 14}d</div>
                <div className="text-[11px] text-indigo-100/80">Free Trial Window</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/10 p-4 backdrop-blur">
                <Layers className="h-4 w-4 text-pink-300" />
                <div className="tabular-nums mt-2 text-2xl font-extrabold">{catalog?.stats?.gstPercent ?? 18}%</div>
                <div className="text-[11px] text-indigo-100/80">Standard GST</div>
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Advance Payment Discount Cards */}
        <div>
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            1. Choose Billing Duration — Higher Advance, Bigger Discount
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {CYCLE_META.map((c) => {
              const disc = slabByCycle.get(c.key) ?? 0;
              const active = cycle === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setCycle(c.key)}
                  className={`relative rounded-2xl border p-3.5 text-left transition ${
                    active
                      ? 'border-brand-600 bg-brand-600 text-white shadow-lg shadow-brand-600/25'
                      : 'border-slate-200 bg-white text-slate-900 hover:border-brand-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                  }`}
                >
                  {disc > 0 && (
                    <span
                      className={`absolute -top-2.5 right-2 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        active ? 'bg-amber-300 text-slate-950' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                      }`}
                    >
                      {disc}% OFF
                    </span>
                  )}
                  <div className="text-sm font-bold">{c.label}</div>
                  <div className={`text-[11px] ${active ? 'text-blue-100' : 'text-slate-500'}`}>
                    {c.key === 'CUSTOM' ? `${customMonths} mo` : `${c.months} mo`} • {c.tag}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Calculator Grid */}
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <div className="card space-y-4 p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Calculator className="h-4 w-4 text-brand-600" />
                2. Configure Subscription &amp; Infrastructure
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="label-text">Billing Method</label>
                  <SearchableSelect
                    className="input-field w-full"
                    value={billingMethod}
                    onChange={(e) => setBillingMethod(e.target.value)}
                  >
                    <option value="GLOBAL">Global User-wise (best role once)</option>
                    <option value="PER_ERP">Per ERP (separate per ERP)</option>
                    <option value="ROLE_WISE">Role-wise</option>
                    <option value="COMPANY_WISE">Company-wise Flat Fee</option>
                  </SearchableSelect>
                </div>
                {cycle === 'CUSTOM' && (
                  <div>
                    <label className="label-text">Custom Duration (Months)</label>
                    <input type="number" min="1" max="60" className="input-field tabular-nums" value={customMonths} onChange={(e) => setCustomMonths(e.target.value)} />
                  </div>
                )}
                <div>
                  <label className="label-text">ERP Instances Connected</label>
                  <input type="number" min="1" max="10" className="input-field tabular-nums" value={erpCount} onChange={(e) => setErpCount(Math.max(1, Number(e.target.value || 1)))} />
                </div>
                <div>
                  <label className="label-text">Base ERP Fee (₹/mo)</label>
                  <input type="number" min="0" step="100" className="input-field tabular-nums" value={baseFeeRupees} onChange={(e) => setBaseFeeRupees(e.target.value)} />
                </div>
                <div>
                  <label className="label-text">Dedicated Hosting (₹/mo)</label>
                  <input type="number" min="0" step="100" className="input-field tabular-nums" value={hostingFeeRupees} onChange={(e) => setHostingFeeRupees(e.target.value)} />
                </div>
                <div>
                  <label className="label-text">Storage &amp; Backups (₹/mo)</label>
                  <input type="number" min="0" step="100" className="input-field tabular-nums" value={storageAddonRupees} onChange={(e) => setStorageAddonRupees(e.target.value)} />
                </div>
                <div>
                  <label className="label-text">One-Time Setup Fee (₹)</label>
                  <input type="number" min="0" step="500" className="input-field tabular-nums" value={setupFeeRupees} onChange={(e) => setSetupFeeRupees(e.target.value)} />
                </div>
                {billingMethod === 'COMPANY_WISE' && (
                  <>
                    <div>
                      <label className="label-text">Included Users</label>
                      <input type="number" min="0" className="input-field tabular-nums" value={includedUsers} onChange={(e) => setIncludedUsers(e.target.value)} />
                    </div>
                    <div>
                      <label className="label-text">Extra User Rate (₹/mo)</label>
                      <input type="number" min="0" className="input-field tabular-nums" value={extraUserRateRupees} onChange={(e) => setExtraUserRateRupees(e.target.value)} />
                    </div>
                  </>
                )}
                <div>
                  <label className="label-text">Pro-rata Days ({proRataDays}/30)</label>
                  <input type="range" min="1" max="30" value={proRataDays} onChange={(e) => setProRataDays(Number(e.target.value))} className="mt-2.5 w-full accent-brand-600" />
                </div>
                <div>
                  <label className="label-text">Promo Coupon Code</label>
                  <input className="input-field uppercase" placeholder="e.g. WELCOME10" value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase())} />
                </div>
              </div>
            </div>

            {/* Live Role Seat Counters */}
            <div className="card space-y-3 p-5">
              <div className="text-sm font-bold text-slate-900">3. Select Users by Role (Live Rates)</div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(catalog?.roles || []).map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-500">
                        {r.monthlyPricePaise === 0 ? 'Free' : `${formatINR(r.monthlyPricePaise)}/mo`}
                      </div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      value={roleQty[r.id] ?? 0}
                      onChange={(e) => setRoleQty({ ...roleQty, [r.id]: Math.max(0, Number(e.target.value || 0)) })}
                      className="input-field w-20 text-center tabular-nums"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Optional Add-on Modules — HRM & CRM only */}
            <div className="card space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-slate-900">4. Optional Add-on Modules (HRM &amp; CRM)</div>
                <span className="text-[11px] font-medium text-slate-500">
                  Live modules from your ERP system
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(catalog?.addonCatalog || []).map((a) => {
                  const checked = selectedAddonKeys.includes(a.key);
                  return (
                    <label
                      key={a.key}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-xs transition ${
                        checked
                          ? 'border-brand-500 bg-blue-50 text-brand-900 ring-1 ring-brand-500/30 dark:bg-brand-600/20 dark:text-blue-200'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 dark:border-slate-700 dark:bg-slate-900'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedAddonKeys((prev) =>
                            checked ? prev.filter((k) => k !== a.key) : [...prev, a.key]
                          )
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 rounded text-brand-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold">{a.name}</span>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                            ₹{a.monthlyPriceRupees}/mo
                          </span>
                        </div>
                        {a.description && (
                          <p className="mt-1 text-[11px] leading-snug opacity-80">{a.description}</p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Live Multi-Cycle Amount Prediction Table */}
            {predictions.length > 0 && (
              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
                  <div className="text-sm font-bold text-slate-900">
                    5. Predicted Pricing by Duration (Live Data &amp; Discounts)
                  </div>
                  <span className="text-[11px] text-slate-500">Click any row to apply cycle</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Cycle</th>
                        <th className="px-4 py-2.5 text-right">Gross</th>
                        <th className="px-4 py-2.5 text-right">Discount / Save</th>
                        <th className="px-4 py-2.5 text-right">GST ({estimate?.gstPercent ?? 18}%)</th>
                        <th className="px-4 py-2.5 text-right">Recurring Total</th>
                        <th className="px-4 py-2.5 text-right">Effective / mo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {predictions.map((p) => {
                        const isSelected = p.billingCycle === cycle;
                        return (
                          <tr
                            key={p.billingCycle}
                            onClick={() => setCycle(p.billingCycle)}
                            className={`cursor-pointer transition ${
                              isSelected
                                ? 'bg-blue-50/90 font-semibold dark:bg-brand-600/20'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <span className="font-bold text-slate-900">{p.billingCycle.replace('_', ' ')}</span>
                              <span className="ml-1.5 text-slate-400">({p.months}m)</span>
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                              {formatINR(p.recurringGrossPaise)}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-emerald-700">
                              {p.discountPaise > 0
                                ? `-${formatINR(p.discountPaise)} (${p.effectiveDiscountPercent}%)`
                                : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                              {formatINR(p.gstAmountPaise, { decimals: 2 })}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums font-bold text-slate-900">
                              {formatINR(p.recurringTotalPaise, { decimals: 2 })}
                            </td>
                            <td className="px-4 py-2.5 text-right tabular-nums font-bold text-brand-700">
                              {formatINR(p.monthlyEquivalentPaise, { decimals: 2 })}/mo
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Live Quote Breakdown */}
          <div className="lg:col-span-4">
            <div className="card sticky top-20 space-y-4 p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">Live Quote Summary</h3>
                {calculating && <span className="text-[11px] text-slate-400">Updating…</span>}
              </div>

              {estimate && estimate.discountPaise > 0 && (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <Tag className="h-4 w-4 shrink-0" />
                  You save {formatINR(estimate.discountPaise, { decimals: 2 })} ({estimate.effectiveDiscountPercent}% off!)
                </div>
              )}

              {estimate ? (
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>Duration ({estimate.multiplier} mo)</span>
                    <span className="font-semibold text-slate-900">{estimate.billingCycle.replace('_', ' ')}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Base Subscription</span>
                    <span className="tabular-nums">{formatINR(estimate.baseFeePaise, { decimals: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Users ({estimate.billableUsers})</span>
                    <span className="tabular-nums">{formatINR(estimate.userChargesPaise, { decimals: 2 })}</span>
                  </div>
                  {(estimate.extraLines || []).map((l, i) => (
                    <div key={i} className="flex justify-between text-xs text-slate-600">
                      <span className="pr-2">{l.label}</span>
                      <span className="tabular-nums">{formatINR(l.periodPricePaise, { decimals: 2 })}</span>
                    </div>
                  ))}
                  {(estimate.appliedDiscounts || []).map((d, i) => (
                    <div key={i} className="flex justify-between text-xs font-semibold text-emerald-700">
                      <span>{d.name}</span>
                      <span className="tabular-nums">-{formatINR(d.amountPaise, { decimals: 2 })}</span>
                    </div>
                  ))}
                  {estimate.couponError && (
                    <div className="rounded bg-rose-50 px-2.5 py-1 text-xs text-rose-700">{estimate.couponError}</div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-800">
                    <span>Taxable Subtotal</span>
                    <span className="tabular-nums">{formatINR(estimate.subtotalPaise, { decimals: 2 })}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>CGST + SGST ({estimate.gstPercent}% illustrative)</span>
                    <span className="tabular-nums">{formatINR(estimate.gstAmountPaise, { decimals: 2 })}</span>
                  </div>
                  <div className="flex justify-between border-t-2 border-slate-900 pt-2.5 text-lg font-black text-slate-900">
                    <span>First Invoice</span>
                    <span className="tabular-nums">{formatINR(estimate.firstInvoiceTotalPaise, { decimals: 2 })}</span>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Following Recurring Cycle</span>
                      <strong className="tabular-nums text-slate-900">{formatINR(estimate.recurringInvoiceTotalPaise, { decimals: 2 })}</strong>
                    </div>
                    <div className="mt-1 flex justify-between">
                      <span className="text-slate-500">Effective Monthly</span>
                      <strong className="tabular-nums text-brand-700">{formatINR(estimate.monthlyEquivalentPaise, { decimals: 2 })}/mo</strong>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center text-sm text-slate-500">Loading live quote…</div>
              )}

              {(catalog?.bulkSlabs || []).length > 0 && (
                <div className="space-y-1.5 border-t border-slate-200 pt-3">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Bonus Automatic Discounts</div>
                  {catalog.bulkSlabs.map((s) => (
                    <div key={s.id} className="flex items-start gap-1.5 text-xs text-slate-600">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span><strong>{s.name}</strong> — {s.value}% off</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[10.5px] leading-snug text-slate-400">
                Illustrative estimate powered by live database rates. Actual GST treatment depends on supply classification.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
