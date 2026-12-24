import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  MapPin,
  Maximize2,
  Store,
  UserCheck,
  UserCog,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { invalidateAllCrmQueries } from '../utils/crmUtils';
import { CrmAvatarUploader, CrmLookupModal } from '../components/CrmEntityPickers';
import {
  DEFAULT_LEAD_SOURCES,
  SALUTATIONS,
  mergeUniqueOptions,
} from '../utils/crmOptions';
import { CrmLocationPickerModal } from '../components/CrmLocationPickerModal';
import SearchableSelect from '@/components/ui/SearchableSelect';

const buildEmptyContact = (defaultOwnerId = '') => ({
  contactImage: '',
  ownerId: defaultOwnerId,
  leadSource: '-None-',
  salutation: '-None-',
  firstName: '',
  lastName: '',
  accountId: '',
  customerId: '',
  accountName: '',
  vendorId: '',
  vendorName: '',
  email: '',
  title: '',
  phone: '',
  department: '',
  otherPhone: '',
  homePhone: '',
  mobile: '',
  fax: '',
  assistant: '',
  dob: '',
  asstPhone: '',
  isPrimary: false,
  emailOptOut: false,
  skypeId: '',
  secondaryEmail: '',
  twitter: '',
  reportingTo: '',
  reportingToName: '',
  mailingAddress: '',
  mailingFlatNo: '',
  mailingStreet: '',
  mailingCity: '',
  mailingState: '',
  mailingCountry: 'India',
  mailingZip: '',
  mailingLat: '',
  mailingLng: '',
  otherAddress: '',
  otherFlatNo: '',
  otherStreet: '',
  otherCity: '',
  otherState: '',
  otherCountry: '',
  otherZip: '',
  otherLat: '',
  otherLng: '',
  description: '',
});

const mapContactToForm = (c, defaultOwnerId = '') => {
  if (!c) return buildEmptyContact(defaultOwnerId);
  return {
    contactImage: c.contact_image || '',
    ownerId: c.owner_id || '',
    leadSource: c.lead_source || '-None-',
    salutation: c.salutation || '-None-',
    firstName: c.first_name || '',
    lastName: c.last_name || c.name || '',
    accountId: c.account_id || '',
    customerId: c.customer_id || '',
    accountName: c.account_name || '',
    vendorId: c.vendor_id || '',
    vendorName: c.resolved_vendor_name || c.vendor_name || '',
    email: c.email || '',
    title: c.title || c.role || '',
    phone: c.phone || '',
    department: c.department || '',
    otherPhone: c.other_phone || '',
    homePhone: c.home_phone || '',
    mobile: c.mobile || '',
    fax: c.fax || '',
    assistant: c.assistant || '',
    dob: c.dob ? String(c.dob).slice(0, 10) : '',
    asstPhone: c.asst_phone || '',
    isPrimary: Boolean(c.is_primary),
    emailOptOut: Boolean(c.email_opt_out),
    skypeId: c.skype_id || '',
    secondaryEmail: c.secondary_email || '',
    twitter: c.twitter || '',
    reportingTo: c.reporting_to || '',
    reportingToName: c.reporting_to_name || '',
    mailingAddress: c.mailing_address || '',
    mailingFlatNo: c.mailing_flat_no || '',
    mailingStreet: c.mailing_street || '',
    mailingCity: c.mailing_city || '',
    mailingState: c.mailing_state || '',
    mailingCountry: c.mailing_country || 'India',
    mailingZip: c.mailing_zip || '',
    mailingLat: c.mailing_lat ?? '',
    mailingLng: c.mailing_lng ?? '',
    otherAddress: c.other_address || '',
    otherFlatNo: c.other_flat_no || '',
    otherStreet: c.other_street || '',
    otherCity: c.other_city || '',
    otherState: c.other_state || '',
    otherCountry: c.other_country || '',
    otherZip: c.other_zip || '',
    otherLat: c.other_lat ?? '',
    otherLng: c.other_lng ?? '',
    description: c.description || c.notes || '',
  };
};

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-4 shrink-0 sm:w-36';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors';
const requiredInputCls =
  `${inputCls} border-l-[3px] border-l-rose-500 focus:border-l-rose-500`;

export default function CrmContactFormPage({ bootstrap }) {
  const { id } = useParams();
  const isEdit = Boolean(id);

  const { data: existingContact, isLoading } = useQuery({
    queryKey: ['crm-contact-detail', id],
    queryFn: async () => (await api.get(`/crm/contacts/${id}`)).data,
    enabled: isEdit,
  });

  if (isEdit && isLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading contact...
      </div>
    );
  }

  return (
    <CrmContactFormInner
      key={isEdit ? (existingContact?.id || id) : 'create'}
      id={id}
      isEdit={isEdit}
      existingContact={existingContact}
      bootstrap={bootstrap}
    />
  );
}

function CrmContactFormInner({ id, isEdit, existingContact, bootstrap }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();

  const [form, setForm] = useState(() => {
    const base = mapContactToForm(existingContact, bootstrap?.currentUser?.id || '');
    if (!isEdit) {
      const qAccId = searchParams.get('accountId') || '';
      const qCustId = searchParams.get('customerId') || '';
      const qAccName = searchParams.get('accountName') || '';
      if (qAccId) base.accountId = qAccId;
      if (qCustId) base.customerId = qCustId;
      if (qAccName) base.accountName = qAccName;
    }
    return base;
  });
  const [mapTarget, setMapTarget] = useState(null); // 'mailing' | 'other' | null
  const [lookupTarget, setLookupTarget] = useState(null); // 'customer' | 'vendor' | 'reporting' | null
  const [showAddrDetails, setShowAddrDetails] = useState(() =>
    Boolean(existingContact?.mailing_city || existingContact?.other_city || existingContact?.mailing_lat || existingContact?.other_lat)
  );
  const [saveAndNew, setSaveAndNew] = useState(false);

  const effectiveOwnerId = form.ownerId || (!isEdit ? (bootstrap?.currentUser?.id || '') : '');

  const sourceOptions = mergeUniqueOptions(DEFAULT_LEAD_SOURCES, bootstrap?.settings?.dropdowns?.sources || []);

  const { data: allContacts = [] } = useQuery({
    queryKey: ['crm-contacts-lookup'],
    queryFn: async () => (await api.get('/crm/contacts')).data,
    staleTime: 30 * 1000,
  });

  const { data: allAccounts = [] } = useQuery({
    queryKey: ['crm-accounts-lookup'],
    queryFn: async () => (await api.get('/crm/accounts')).data,
    staleTime: 30 * 1000,
  });

  const accountLookupItems = useMemo(() => {
    const linkedCustomerIds = new Set();
    const crmItems = (Array.isArray(allAccounts) ? allAccounts : []).map((a) => {
      if (a.customer_id) linkedCustomerIds.add(a.customer_id);
      return {
        id: a.id,
        accountId: a.id,
        customerId: a.customer_id || '',
        name: a.account_name || a.erp_customer_name || a.account_no,
        subtitle: [a.account_no, a.industry, a.phone, a.billing_state].filter(Boolean).join(' · '),
      };
    });
    const erpOnlyItems = (Array.isArray(bootstrap?.customers) ? bootstrap.customers : [])
      .filter((c) => !linkedCustomerIds.has(c.id))
      .map((c) => ({
        id: `cust:${c.id}`,
        accountId: '',
        customerId: c.id,
        name: c.name,
        subtitle: ['ERP Customer', c.gstin, c.phone, c.state].filter(Boolean).join(' · '),
      }));
    return [...crmItems, ...erpOnlyItems];
  }, [allAccounts, bootstrap?.customers]);

  const setField = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const saveMutation = useMutation({
    mutationFn: async (payload) =>
      isEdit
        ? (await api.put(`/crm/contacts/${id}`, payload)).data
        : (await api.post('/crm/contacts', payload)).data,
    onSuccess: (res) => {
      invalidateAllCrmQueries(qc);
      if (!isEdit) {
        window.dispatchEvent(new CustomEvent('crm-tour:event', {
          detail: { type: 'contact-created', id: res?.id },
        }));
      }
      Swal.fire({
        icon: 'success',
        title: isEdit ? 'Contact Updated' : 'Contact Created',
        timer: 1300,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
      if (saveAndNew && !isEdit) {
        setForm(buildEmptyContact(bootstrap?.currentUser?.id || ''));
        setShowAddrDetails(false);
        setSaveAndNew(false);
      } else {
        navigate('/crm/contacts');
      }
    },
    onError: (err) => {
      setSaveAndNew(false);
      Swal.fire({ icon: 'error', title: 'Unable to save Contact', text: err.response?.data?.message || err.message });
    },
  });

  const handleSubmit = (andNew = false) => {
    if (!form.lastName.trim()) {
      Swal.fire({ icon: 'warning', title: 'Last Name is required', text: 'Please enter the Last Name.' });
      return;
    }
    setSaveAndNew(andNew);
    saveMutation.mutate({ ...form, ownerId: effectiveOwnerId });
  };

  const handleCopyAddress = () => {
    setForm((prev) => ({
      ...prev,
      otherAddress: prev.mailingAddress,
      otherFlatNo: prev.mailingFlatNo,
      otherStreet: prev.mailingStreet,
      otherCity: prev.mailingCity,
      otherState: prev.mailingState,
      otherCountry: prev.mailingCountry,
      otherZip: prev.mailingZip,
      otherLat: prev.mailingLat,
      otherLng: prev.mailingLng,
    }));
    Swal.fire({ icon: 'success', title: 'Mailing address copied to Other address', timer: 1100, toast: true, position: 'top-end', showConfirmButton: false });
  };

  const handleLocationPicked = (loc) => {
    if (mapTarget === 'mailing') {
      setForm((prev) => ({
        ...prev,
        mailingAddress: loc.formattedAddress || prev.mailingAddress,
        mailingFlatNo: loc.flatNo || prev.mailingFlatNo,
        mailingStreet: loc.street || prev.mailingStreet,
        mailingCity: loc.city || prev.mailingCity,
        mailingState: loc.state || prev.mailingState,
        mailingCountry: loc.country || prev.mailingCountry || 'India',
        mailingZip: loc.zipCode || prev.mailingZip,
        mailingLat: loc.lat ?? prev.mailingLat,
        mailingLng: loc.lng ?? prev.mailingLng,
      }));
    } else if (mapTarget === 'other') {
      setForm((prev) => ({
        ...prev,
        otherAddress: loc.formattedAddress || prev.otherAddress,
        otherFlatNo: loc.flatNo || prev.otherFlatNo,
        otherStreet: loc.street || prev.otherStreet,
        otherCity: loc.city || prev.otherCity,
        otherState: loc.state || prev.otherState,
        otherCountry: loc.country || prev.otherCountry || 'India',
        otherZip: loc.zipCode || prev.otherZip,
        otherLat: loc.lat ?? prev.otherLat,
        otherLng: loc.lng ?? prev.otherLng,
      }));
    }
    setShowAddrDetails(true);
    setMapTarget(null);
  };

  return (
    <div className="pb-10 pt-2">
      {/* Sticky Header Bar */}
      <div className="sticky top-0 z-20 -mx-1 sm:-mx-1.5 lg:-mx-2 px-3 sm:px-5 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {isEdit ? `Edit Contact${existingContact?.contact_no ? ` · ${existingContact.contact_no}` : ''}` : 'Create Contact'}
          </h1>
          <span className="text-xs text-slate-400 hidden sm:inline">
            Link directly to ERP Customers &amp; Suppliers
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/crm/contacts')}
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
            data-tour="contact-save-btn"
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
        {/* Contact Image */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Contact Image</h2>
          <CrmAvatarUploader value={form.contactImage} onChange={(v) => setField('contactImage', v)} label="Contact Image" module="contacts" recordNo={existingContact?.contact_no || ''} />
        </section>

        {/* Contact Information (exact 2-column Zoho layout) */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            Contact Information
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-3.5">
            {/* LEFT COLUMN */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Contact Owner</label>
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
                <label className={labelCls}>First Name</label>
                <div className="flex flex-1 min-w-0">
                  <SearchableSelect
                    value={form.salutation}
                    onChange={(e) => setField('salutation', e.target.value)}
                    className="h-9 w-24 shrink-0 px-2 rounded-l-md border border-r-0 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    {SALUTATIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                  </SearchableSelect>
                  <input
                    type="text"
                    value={form.firstName}
                    onChange={(e) => setField('firstName', e.target.value)}
                    className={`${inputCls} rounded-l-none`}
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Account Name</label>
                <div className="flex flex-1 min-w-0" data-tour="contact-account-input">
                  <input
                    type="text"
                    readOnly
                    value={form.accountName}
                    onClick={() => setLookupTarget('customer')}
                    placeholder="Select Account or ERP customer..."
                    className={`${inputCls} rounded-r-none border-r-0 cursor-pointer`}
                  />
                  <button
                    type="button"
                    onClick={() => setLookupTarget('customer')}
                    className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                    title="Select Customer Account"
                  >
                    <Building2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Email</label>
                <input type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Phone</label>
                <input type="text" value={form.phone} onChange={(e) => setField('phone', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Other Phone</label>
                <input type="text" value={form.otherPhone} onChange={(e) => setField('otherPhone', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Mobile</label>
                <input type="text" value={form.mobile} onChange={(e) => setField('mobile', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Assistant</label>
                <input type="text" value={form.assistant} onChange={(e) => setField('assistant', e.target.value)} className={inputCls} />
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Lead Source</label>
                <SearchableSelect value={form.leadSource} onChange={(e) => setField('leadSource', e.target.value)} className={inputCls}>
                  {sourceOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Last Name</label>
                <input
                  type="text"
                  required
                  data-tour="contact-lastname-input"
                  value={form.lastName}
                  onChange={(e) => setField('lastName', e.target.value)}
                  className={requiredInputCls}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Vendor Name</label>
                <div className="flex flex-1 min-w-0">
                  <input
                    type="text"
                    readOnly
                    value={form.vendorName}
                    onClick={() => setLookupTarget('vendor')}
                    placeholder="Select ERP supplier / vendor..."
                    className={`${inputCls} rounded-r-none border-r-0 cursor-pointer`}
                  />
                  <button
                    type="button"
                    onClick={() => setLookupTarget('vendor')}
                    className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                    title="Select Vendor / Supplier"
                  >
                    <Store className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Title</label>
                <input type="text" value={form.title} onChange={(e) => setField('title', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Department</label>
                <input type="text" value={form.department} onChange={(e) => setField('department', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Home Phone</label>
                <input type="text" value={form.homePhone} onChange={(e) => setField('homePhone', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Fax</label>
                <input type="text" value={form.fax} onChange={(e) => setField('fax', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Date of Birth</label>
                <input
                  type="date"
                  value={form.dob}
                  onChange={(e) => setField('dob', e.target.value)}
                  placeholder="DD/MM/YYYY"
                  className={inputCls}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Asst Phone</label>
                <input type="text" value={form.asstPhone} onChange={(e) => setField('asstPhone', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1 pt-0.5" data-tour="contact-primary-checkbox">
                <label className={labelCls}>Primary Contact</label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isPrimary}
                    onChange={(e) => setField('isPrimary', e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                  />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Syncs name, phone &amp; email to ERP Customer master</span>
                </label>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1 pt-0.5">
                <label className={labelCls}>Email Opt Out</label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.emailOptOut}
                    onChange={(e) => setField('emailOptOut', e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span className="text-[11px] text-slate-400">Exclude from marketing emails</span>
                </label>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Skype ID</label>
                <input type="text" value={form.skypeId} onChange={(e) => setField('skypeId', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Secondary Email</label>
                <input type="email" value={form.secondaryEmail} onChange={(e) => setField('secondaryEmail', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Twitter</label>
                <div className="flex flex-1 min-w-0">
                  <span className="inline-flex items-center px-2.5 h-9 rounded-l-md border border-r-0 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-500">
                    @
                  </span>
                  <input
                    type="text"
                    value={form.twitter}
                    onChange={(e) => setField('twitter', e.target.value.replace(/^@+/, ''))}
                    className={`${inputCls} rounded-l-none`}
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Reporting To</label>
                <div className="flex flex-1 min-w-0">
                  <input
                    type="text"
                    readOnly
                    value={form.reportingToName}
                    onClick={() => setLookupTarget('reporting')}
                    placeholder="Select manager contact..."
                    className={`${inputCls} rounded-r-none border-r-0 cursor-pointer`}
                  />
                  <button
                    type="button"
                    onClick={() => setLookupTarget('reporting')}
                    className="h-9 w-9 shrink-0 rounded-r-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 flex items-center justify-center text-slate-500 hover:text-blue-600 cursor-pointer"
                    title="Select Reporting To Contact"
                  >
                    <UserCheck className="h-4 w-4" />
                  </button>
                </div>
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
            {/* Mailing Address */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Mailing Address</label>
                <div className="relative flex flex-1 min-w-0 gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={form.mailingAddress}
                      onChange={(e) => setField('mailingAddress', e.target.value)}
                      onClick={() => !form.mailingAddress && setMapTarget('mailing')}
                      placeholder="Enter Location"
                      className={`${inputCls} pr-8`}
                    />
                    <button
                      type="button"
                      onClick={() => setMapTarget('mailing')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-blue-600 cursor-pointer"
                      title="Pick Mailing Address on map"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapTarget('mailing')}
                    className="h-9 px-2.5 shrink-0 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5 text-rose-500" /> Map
                  </button>
                </div>
              </div>
              {form.mailingLat !== '' && form.mailingLng !== '' && (
                <div className="sm:pl-40 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  Pinned: {Number(form.mailingLat).toFixed(6)}, {Number(form.mailingLng).toFixed(6)}
                </div>
              )}
              {showAddrDetails && (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Mailing Street</label><input type="text" value={form.mailingStreet} onChange={(e) => setField('mailingStreet', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Mailing City</label><input type="text" value={form.mailingCity} onChange={(e) => setField('mailingCity', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Mailing State</label><input type="text" value={form.mailingState} onChange={(e) => setField('mailingState', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Mailing Zip</label><input type="text" value={form.mailingZip} onChange={(e) => setField('mailingZip', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Mailing Country</label><input type="text" value={form.mailingCountry} onChange={(e) => setField('mailingCountry', e.target.value)} className={inputCls} /></div>
                </div>
              )}
            </div>

            {/* Other Address */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Other Address</label>
                <div className="relative flex flex-1 min-w-0 gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={form.otherAddress}
                      onChange={(e) => setField('otherAddress', e.target.value)}
                      onClick={() => !form.otherAddress && setMapTarget('other')}
                      placeholder="Enter Location"
                      className={`${inputCls} pr-8`}
                    />
                    <button
                      type="button"
                      onClick={() => setMapTarget('other')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-blue-600 cursor-pointer"
                      title="Pick Other Address on map"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMapTarget('other')}
                    className="h-9 px-2.5 shrink-0 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="h-3.5 w-3.5 text-rose-500" /> Map
                  </button>
                </div>
              </div>
              {form.otherLat !== '' && form.otherLng !== '' && (
                <div className="sm:pl-40 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  Pinned: {Number(form.otherLat).toFixed(6)}, {Number(form.otherLng).toFixed(6)}
                </div>
              )}
              {showAddrDetails && (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Other Street</label><input type="text" value={form.otherStreet} onChange={(e) => setField('otherStreet', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Other City</label><input type="text" value={form.otherCity} onChange={(e) => setField('otherCity', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Other State</label><input type="text" value={form.otherState} onChange={(e) => setField('otherState', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Other Zip</label><input type="text" value={form.otherZip} onChange={(e) => setField('otherZip', e.target.value)} className={inputCls} /></div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1"><label className={labelCls}>Other Country</label><input type="text" value={form.otherCountry} onChange={(e) => setField('otherCountry', e.target.value)} className={inputCls} /></div>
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

      {/* Map Picker Modal for Mailing or Other Address */}
      {mapTarget && (
        <CrmLocationPickerModal
          title={mapTarget === 'mailing' ? 'Click to Pick Mailing Address' : 'Click to Pick Other Address'}
          initialValue={
            mapTarget === 'mailing'
              ? {
                  formattedAddress: form.mailingAddress,
                  flatNo: form.mailingFlatNo,
                  street: form.mailingStreet,
                  city: form.mailingCity,
                  state: form.mailingState,
                  country: form.mailingCountry,
                  zipCode: form.mailingZip,
                  lat: form.mailingLat,
                  lng: form.mailingLng,
                }
              : {
                  formattedAddress: form.otherAddress,
                  flatNo: form.otherFlatNo,
                  street: form.otherStreet,
                  city: form.otherCity,
                  state: form.otherState,
                  country: form.otherCountry,
                  zipCode: form.otherZip,
                  lat: form.otherLat,
                  lng: form.otherLng,
                }
          }
          onConfirm={handleLocationPicked}
          onClose={() => setMapTarget(null)}
        />
      )}

      {/* Searchable ERP Lookup Modals */}
      {lookupTarget === 'customer' && (
        <CrmLookupModal
          title="Select Account (CRM Account / ERP Customer)"
          items={accountLookupItems}
          selectedId={form.accountId || (form.customerId ? `cust:${form.customerId}` : '')}
          getTitle={(item) => item.name}
          getSubtitle={(item) => item.subtitle}
          onSelect={(item) => {
            setForm((prev) => ({
              ...prev,
              accountId: item?.accountId || '',
              customerId: item?.customerId || '',
              accountName: item?.name || '',
            }));
            setLookupTarget(null);
          }}
          onClose={() => setLookupTarget(null)}
        />
      )}

      {lookupTarget === 'vendor' && (
        <CrmLookupModal
          title="Select Vendor Name (ERP Supplier)"
          items={bootstrap?.suppliers || []}
          selectedId={form.vendorId}
          getTitle={(s) => s.name}
          getSubtitle={(s) => [s.gstin, s.phone, s.contactPerson].filter(Boolean).join(' · ')}
          onSelect={(s) => {
            setForm((prev) => ({ ...prev, vendorId: s?.id || '', vendorName: s?.name || '' }));
            setLookupTarget(null);
          }}
          onClose={() => setLookupTarget(null)}
        />
      )}

      {lookupTarget === 'reporting' && (
        <CrmLookupModal
          title="Select Reporting To Contact"
          items={(allContacts || []).filter((c) => c.id !== id)}
          selectedId={form.reportingTo}
          getTitle={(c) => c.name}
          getSubtitle={(c) => [c.title, c.account_name || c.resolved_vendor_name, c.email].filter(Boolean).join(' · ')}
          onSelect={(c) => {
            setForm((prev) => ({ ...prev, reportingTo: c?.id || '', reportingToName: c?.name || '' }));
            setLookupTarget(null);
          }}
          onClose={() => setLookupTarget(null)}
        />
      )}
    </div>
  );
}
