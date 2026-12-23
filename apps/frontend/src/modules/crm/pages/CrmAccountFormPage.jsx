import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Copy,
  Info,
  Link2,
  Loader2,
  MapPin,
  Maximize2,
  UserCog,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { CrmAvatarUploader, CrmLookupModal } from '../components/CrmEntityPickers';
import {
  ACCOUNT_OWNERSHIP_OPTIONS,
  ACCOUNT_RATING_OPTIONS,
  ACCOUNT_TYPE_OPTIONS,
  DEFAULT_INDUSTRIES,
  mergeUniqueOptions,
} from '../utils/crmOptions';
import { CrmLocationPickerModal } from '../components/CrmLocationPickerModal';
import { formatCrmNumberPreview } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const buildEmptyAccount = (defaultOwnerId = '') => ({
  accountImage: '',
  ownerId: defaultOwnerId,
  accountName: '',
  accountSite: '',
  parentAccountId: '',
  parentAccountName: '',
  customerId: '',
  erpCustomerName: '',
  accountNumber: '',
  accountType: '-None-',
  industry: '-None-',
  annualRevenue: '',
  rating: '-None-',
  phone: '',
  fax: '',
  website: '',
  tickerSymbol: '',
  ownership: '-None-',
  employees: '',
  sicCode: '',
  billingAddress: '',
  billingFlatNo: '',
  billingStreet: '',
  billingCity: '',
  billingState: '',
  billingCountry: 'India',
  billingZip: '',
  billingLat: '',
  billingLng: '',
  shippingAddress: '',
  shippingFlatNo: '',
  shippingStreet: '',
  shippingCity: '',
  shippingState: '',
  shippingCountry: '',
  shippingZip: '',
  shippingLat: '',
  shippingLng: '',
  description: '',
});

const mapAccountToForm = (a, defaultOwnerId = '') => {
  if (!a) return buildEmptyAccount(defaultOwnerId);
  return {
    accountImage: a.account_image || '',
    ownerId: a.owner_id || '',
    accountName: a.account_name || '',
    accountSite: a.account_site || '',
    parentAccountId: a.parent_account_id || '',
    parentAccountName: a.parent_account_name || '',
    customerId: a.customer_id || '',
    erpCustomerName: a.erp_customer_name || '',
    accountNumber: a.account_number || a.account_no || '',
    accountType: a.account_type || '-None-',
    industry: a.industry || '-None-',
    annualRevenue: a.annual_revenue ?? '',
    rating: a.rating || '-None-',
    phone: a.phone || '',
    fax: a.fax || '',
    website: a.website || '',
    tickerSymbol: a.ticker_symbol || '',
    ownership: a.ownership || '-None-',
    employees: a.employees ?? '',
    sicCode: a.sic_code || '',
    billingAddress: a.billing_address || '',
    billingFlatNo: a.billing_flat_no || '',
    billingStreet: a.billing_street || '',
    billingCity: a.billing_city || '',
    billingState: a.billing_state || '',
    billingCountry: a.billing_country || 'India',
    billingZip: a.billing_zip || '',
    billingLat: a.billing_lat ?? '',
    billingLng: a.billing_lng ?? '',
    shippingAddress: a.shipping_address || '',
    shippingFlatNo: a.shipping_flat_no || '',
    shippingStreet: a.shipping_street || '',
    shippingCity: a.shipping_city || '',
    shippingState: a.shipping_state || '',
    shippingCountry: a.shipping_country || '',
    shippingZip: a.shipping_zip || '',
    shippingLat: a.shipping_lat ?? '',
    shippingLng: a.shipping_lng ?? '',
    description: a.description || '',
  };
};

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-4 shrink-0 sm:w-36';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors';
const requiredInputCls =
  `${inputCls} border-l-[3px] border-l-rose-500 focus:border-l-rose-500`;

export default function CrmAccountFormPage({ bootstrap }) {
  const { id } = useParams();
  const isEdit = Boolean(id);

  const { data: existingAccount, isLoading } = useQuery({
    queryKey: ['crm-account-detail', id],
    queryFn: async () => (await api.get(`/crm/accounts/${id}`)).data,
    enabled: isEdit,
  });

  if (isEdit && isLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading account...
      </div>
    );
  }

  return (
    <CrmAccountFormInner
      key={isEdit ? (existingAccount?.id || id) : 'create'}
      id={id}
      isEdit={isEdit}
      existingAccount={existingAccount}
      bootstrap={bootstrap}
    />
  );
}

function CrmAccountFormInner({ id, isEdit, existingAccount, bootstrap }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [form, setForm] = useState(() => mapAccountToForm(existingAccount, bootstrap?.currentUser?.id || ''));
  const [mapTarget, setMapTarget] = useState(null); // 'billing' | 'shipping' | null
  const [lookupTarget, setLookupTarget] = useState(null); // 'parent' | 'customer' | null
  const [showAddrDetails, setShowAddrDetails] = useState(() =>
    Boolean(existingAccount?.billing_city || existingAccount?.shipping_city || existingAccount?.billing_lat || existingAccount?.shipping_lat)
  );
  const [saveAndNew, setSaveAndNew] = useState(false);

  const effectiveOwnerId = form.ownerId || (!isEdit ? (bootstrap?.currentUser?.id || '') : '');
  const industryOptions = mergeUniqueOptions(DEFAULT_INDUSTRIES, bootstrap?.settings?.dropdowns?.industries || []);

  const { data: allAccounts = [] } = useQuery({
    queryKey: ['crm-accounts-lookup'],
    queryFn: async () => (await api.get('/crm/accounts')).data,
    staleTime: 30 * 1000,
  });

  const setField = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const saveMutation = useMutation({
    mutationFn: async (payload) =>
      isEdit
        ? (await api.put(`/crm/accounts/${id}`, payload)).data
        : (await api.post('/crm/accounts', payload)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-accounts'] });
      qc.invalidateQueries({ queryKey: ['crm-accounts-lookup'] });
      qc.invalidateQueries({ queryKey: ['crm-account-detail', id] });
      Swal.fire({
        icon: 'success',
        title: isEdit ? 'Account Updated' : 'Account Created',
        timer: 1300,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
      if (saveAndNew && !isEdit) {
        setForm(buildEmptyAccount(bootstrap?.currentUser?.id || ''));
        setShowAddrDetails(false);
        setSaveAndNew(false);
      } else {
        navigate('/crm/accounts');
      }
    },
    onError: (err) => {
      setSaveAndNew(false);
      Swal.fire({ icon: 'error', title: 'Unable to save Account', text: err.response?.data?.message || err.message });
    },
  });

  const handleSubmit = (andNew = false) => {
    if (!form.accountName.trim()) {
      Swal.fire({ icon: 'warning', title: 'Account Name is required', text: 'Please enter an Account Name.' });
      return;
    }
    setSaveAndNew(andNew);
    saveMutation.mutate({ ...form, ownerId: effectiveOwnerId });
  };

  const handleCopyAddress = () => {
    setForm((prev) => ({
      ...prev,
      shippingAddress: prev.billingAddress,
      shippingFlatNo: prev.billingFlatNo,
      shippingStreet: prev.billingStreet,
      shippingCity: prev.billingCity,
      shippingState: prev.billingState,
      shippingCountry: prev.billingCountry,
      shippingZip: prev.billingZip,
      shippingLat: prev.billingLat,
      shippingLng: prev.billingLng,
    }));
    Swal.fire({ icon: 'success', title: 'Billing address copied to Shipping address', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
  };

  const handleLocationPicked = (loc) => {
    if (mapTarget === 'billing') {
      setForm((prev) => ({
        ...prev,
        billingAddress: loc.formattedAddress || prev.billingAddress,
        billingFlatNo: loc.flatNo || prev.billingFlatNo,
        billingStreet: loc.street || prev.billingStreet,
        billingCity: loc.city || prev.billingCity,
        billingState: loc.state || prev.billingState,
        billingCountry: loc.country || prev.billingCountry || 'India',
        billingZip: loc.zipCode || prev.billingZip,
        billingLat: loc.lat ?? prev.billingLat,
        billingLng: loc.lng ?? prev.billingLng,
      }));
    } else if (mapTarget === 'shipping') {
      setForm((prev) => ({
        ...prev,
        shippingAddress: loc.formattedAddress || prev.shippingAddress,
        shippingFlatNo: loc.flatNo || prev.shippingFlatNo,
        shippingStreet: loc.street || prev.shippingStreet,
        shippingCity: loc.city || prev.shippingCity,
        shippingState: loc.state || prev.shippingState,
        shippingCountry: loc.country || prev.shippingCountry || 'India',
        shippingZip: loc.zipCode || prev.shippingZip,
        shippingLat: loc.lat ?? prev.shippingLat,
        shippingLng: loc.lng ?? prev.shippingLng,
      }));
    }
    setShowAddrDetails(true);
    setMapTarget(null);
  };

  return (
    <div className="pb-10 pt-2">
      {/* Sticky Header */}
      <div className="sticky top-0 z-20 -mx-2 sm:-mx-3 lg:-mx-4 px-4 sm:px-6 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {isEdit ? `Edit Account${existingAccount?.account_no ? ` · ${existingAccount.account_no}` : ''}` : 'Create Account'}
          </h1>
          <span className="text-xs text-slate-400 hidden sm:inline">
            Company account linked optionally with live ERP Customers
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/crm/accounts')}
            className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Cancel
          </button>
          {!isEdit && (
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => handleSubmit(true)}
              className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
            >
              Save and New
            </button>
          )}
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => handleSubmit(false)}
            className="h-8 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {saveMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save
          </button>
        </div>
      </div>

      {/* Main Form Card */}
      <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs p-5 sm:p-7 space-y-8">
        {/* Account Image */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Account Logo</h2>
          <CrmAvatarUploader value={form.accountImage} onChange={(v) => setField('accountImage', v)} label="Account Logo" module="accounts" recordNo={existingAccount?.account_no || ''} />
        </section>

        {/* Account Information (exact 2-col Zoho layout) */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            Account Information
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-3.5">
            {/* LEFT COLUMN */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Account Owner</label>
                <div className="flex flex-1 min-w-0">
                  <SearchableSelect
                    value={effectiveOwnerId}
                    onChange={(e) => setField('ownerId', e.target.value)}
                    className={`${inputCls} rounded-r-none border-r-0`}
                  >
                    <option value="">Select owner</option>
                    {(bootstrap?.users || []).map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </SearchableSelect>
                  <span className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-500">
                    <UserCog className="h-4 w-4" />
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Account Name</label>
                <input
                  type="text"
                  required
                  value={form.accountName}
                  onChange={(e) => setField('accountName', e.target.value)}
                  className={requiredInputCls}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Account Site</label>
                <input type="text" value={form.accountSite} onChange={(e) => setField('accountSite', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Parent Account</label>
                <div className="flex flex-1 min-w-0">
                  <input
                    type="text"
                    readOnly
                    value={form.parentAccountName}
                    onClick={() => setLookupTarget('parent')}
                    placeholder="Select parent account..."
                    className={`${inputCls} rounded-r-none border-r-0 cursor-pointer`}
                  />
                  <button
                    type="button"
                    onClick={() => setLookupTarget('parent')}
                    className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                    title="Choose Parent Account"
                  >
                    <Building2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Account Number</label>
                <input
                  type="text"
                  value={form.accountNumber}
                  onChange={(e) => setField('accountNumber', e.target.value)}
                  placeholder={`Auto-assigned ${formatCrmNumberPreview('ACC')} if blank`}
                  className={inputCls}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Account Type</label>
                <SearchableSelect value={form.accountType} onChange={(e) => setField('accountType', e.target.value)} className={inputCls}>
                  {ACCOUNT_TYPE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Industry</label>
                <SearchableSelect value={form.industry} onChange={(e) => setField('industry', e.target.value)} className={inputCls}>
                  {industryOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Annual Revenue</label>
                <div className="relative flex flex-1 min-w-0">
                  <span className="inline-flex items-center px-2.5 h-9 rounded-l-md border border-r-0 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
                    Rs.
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.annualRevenue}
                    onChange={(e) => setField('annualRevenue', e.target.value)}
                    placeholder="0.00"
                    className={`${inputCls} rounded-none`}
                  />
                  <span
                    title="Annual revenue in INR"
                    className="inline-flex items-center px-2.5 h-9 rounded-r-md border border-l-0 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Rating</label>
                <SearchableSelect value={form.rating} onChange={(e) => setField('rating', e.target.value)} className={inputCls}>
                  {ACCOUNT_RATING_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Phone</label>
                <input type="text" value={form.phone} onChange={(e) => setField('phone', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Fax</label>
                <input type="text" value={form.fax} onChange={(e) => setField('fax', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Website</label>
                <input type="text" value={form.website} onChange={(e) => setField('website', e.target.value)} placeholder="https://" className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Ticker Symbol</label>
                <input type="text" value={form.tickerSymbol} onChange={(e) => setField('tickerSymbol', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Ownership</label>
                <SearchableSelect value={form.ownership} onChange={(e) => setField('ownership', e.target.value)} className={inputCls}>
                  {ACCOUNT_OWNERSHIP_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Employees</label>
                <input type="number" min="0" value={form.employees} onChange={(e) => setField('employees', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>SIC Code</label>
                <input type="text" value={form.sicCode} onChange={(e) => setField('sicCode', e.target.value)} className={inputCls} />
              </div>
            </div>
          </div>

          {/* Optional ERP Customer Link */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-x-10">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>ERP Customer</label>
              <div className="flex flex-1 min-w-0">
                <input
                  type="text"
                  readOnly
                  value={form.erpCustomerName}
                  onClick={() => setLookupTarget('customer')}
                  placeholder="Optional: link live ERP Customer for 360° invoices/AR"
                  className={`${inputCls} rounded-r-none border-r-0 cursor-pointer`}
                />
                <button
                  type="button"
                  onClick={() => setLookupTarget('customer')}
                  className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                  title="Link ERP Customer"
                >
                  <Link2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Address Information with Copy Address & Map Pickers */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Address Information</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowAddrDetails((p) => !p)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {showAddrDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {showAddrDetails ? 'Hide Detailed Fields' : 'Show Detailed Fields'}
              </button>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="h-7 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="h-3 w-3" /> Copy Address
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-4">
            {/* Billing Address */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Billing Address</label>
                <div className="relative flex flex-1 min-w-0 gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={form.billingAddress}
                      onChange={(e) => setField('billingAddress', e.target.value)}
                      onClick={() => !form.billingAddress && setMapTarget('billing')}
                      placeholder="Enter Location"
                      className={`${inputCls} pr-8`}
                    />
                    <button
                      type="button"
                      onClick={() => setMapTarget('billing')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-blue-600 cursor-pointer"
                      title="Pick Billing Address on map"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapTarget('billing')}
                    className="h-9 px-2.5 shrink-0 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5 text-rose-500" /> Map
                  </button>
                </div>
              </div>
              {form.billingLat !== '' && form.billingLng !== '' && (
                <div className="sm:pl-40 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  Pinned: {Number(form.billingLat).toFixed(6)}, {Number(form.billingLng).toFixed(6)}
                </div>
              )}
              {showAddrDetails && (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Billing Street</label><input type="text" value={form.billingStreet} onChange={(e) => setField('billingStreet', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Billing City</label><input type="text" value={form.billingCity} onChange={(e) => setField('billingCity', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Billing State</label><input type="text" value={form.billingState} onChange={(e) => setField('billingState', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Billing Zip</label><input type="text" value={form.billingZip} onChange={(e) => setField('billingZip', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Billing Country</label><input type="text" value={form.billingCountry} onChange={(e) => setField('billingCountry', e.target.value)} className={inputCls} /></div>
                </div>
              )}
            </div>

            {/* Shipping Address */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Shipping Address</label>
                <div className="relative flex flex-1 min-w-0 gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={form.shippingAddress}
                      onChange={(e) => setField('shippingAddress', e.target.value)}
                      onClick={() => !form.shippingAddress && setMapTarget('shipping')}
                      placeholder="Enter Location"
                      className={`${inputCls} pr-8`}
                    />
                    <button
                      type="button"
                      onClick={() => setMapTarget('shipping')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-blue-600 cursor-pointer"
                      title="Pick Shipping Address on map"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapTarget('shipping')}
                    className="h-9 px-2.5 shrink-0 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5 text-rose-500" /> Map
                  </button>
                </div>
              </div>
              {form.shippingLat !== '' && form.shippingLng !== '' && (
                <div className="sm:pl-40 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  Pinned: {Number(form.shippingLat).toFixed(6)}, {Number(form.shippingLng).toFixed(6)}
                </div>
              )}
              {showAddrDetails && (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Shipping Street</label><input type="text" value={form.shippingStreet} onChange={(e) => setField('shippingStreet', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Shipping City</label><input type="text" value={form.shippingCity} onChange={(e) => setField('shippingCity', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Shipping State</label><input type="text" value={form.shippingState} onChange={(e) => setField('shippingState', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Shipping Zip</label><input type="text" value={form.shippingZip} onChange={(e) => setField('shippingZip', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Shipping Country</label><input type="text" value={form.shippingCountry} onChange={(e) => setField('shippingCountry', e.target.value)} className={inputCls} /></div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Description Information */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            Description Information
          </h2>
          <div className="flex flex-col sm:flex-row gap-1">
            <label className={`${labelCls} sm:pt-2`}>Description</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              className="w-full max-w-3xl px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
        </section>
      </div>

      {mapTarget && (
        <CrmLocationPickerModal
          title={mapTarget === 'billing' ? 'Click to Pick Billing Address' : 'Click to Pick Shipping Address'}
          initialValue={
            mapTarget === 'billing'
              ? {
                  formattedAddress: form.billingAddress,
                  flatNo: form.billingFlatNo,
                  street: form.billingStreet,
                  city: form.billingCity,
                  state: form.billingState,
                  country: form.billingCountry,
                  zipCode: form.billingZip,
                  lat: form.billingLat,
                  lng: form.billingLng,
                }
              : {
                  formattedAddress: form.shippingAddress,
                  flatNo: form.shippingFlatNo,
                  street: form.shippingStreet,
                  city: form.shippingCity,
                  state: form.shippingState,
                  country: form.shippingCountry,
                  zipCode: form.shippingZip,
                  lat: form.shippingLat,
                  lng: form.shippingLng,
                }
          }
          onConfirm={handleLocationPicked}
          onClose={() => setMapTarget(null)}
        />
      )}

      {lookupTarget === 'parent' && (
        <CrmLookupModal
          title="Select Parent Account"
          items={(allAccounts || []).filter((a) => a.id !== id)}
          selectedId={form.parentAccountId}
          getTitle={(a) => a.account_name}
          getSubtitle={(a) => [a.account_number || a.account_no, a.account_type, a.billing_city].filter(Boolean).join(' · ')}
          onSelect={(a) => {
            setForm((prev) => ({ ...prev, parentAccountId: a?.id || '', parentAccountName: a?.account_name || '' }));
            setLookupTarget(null);
          }}
          onClose={() => setLookupTarget(null)}
        />
      )}

      {lookupTarget === 'customer' && (
        <CrmLookupModal
          title="Link Live ERP Customer"
          items={bootstrap?.customers || []}
          selectedId={form.customerId}
          getTitle={(c) => c.name}
          getSubtitle={(c) => [c.gstin, c.phone, c.state].filter(Boolean).join(' · ')}
          onSelect={(c) => {
            setForm((prev) => ({ ...prev, customerId: c?.id || '', erpCustomerName: c?.name || '' }));
            setLookupTarget(null);
          }}
          onClose={() => setLookupTarget(null)}
        />
      )}
    </div>
  );
}
