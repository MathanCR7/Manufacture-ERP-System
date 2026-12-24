import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  MapPin,
  Maximize2,
  UserCog,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { invalidateAllCrmQueries } from '../utils/crmUtils';
import { CrmAvatarUploader } from '../components/CrmEntityPickers';
import {
  DEFAULT_INDUSTRIES,
  DEFAULT_LEAD_SOURCES,
  LEAD_RATING_OPTIONS,
  LEAD_STATUS_OPTIONS,
  SALUTATIONS,
  mergeUniqueOptions,
} from '../utils/crmOptions';
import { CrmLocationPickerModal } from '../components/CrmLocationPickerModal';
import SearchableSelect from '@/components/ui/SearchableSelect';

const buildEmptyLead = (defaultOwnerId = '') => ({
  leadImage: '',
  ownerId: defaultOwnerId,
  salutation: '-None-',
  firstName: '',
  lastName: '',
  companyName: '',
  title: '',
  email: '',
  phone: '',
  fax: '',
  mobile: '',
  website: '',
  source: '-None-',
  status: 'New',
  industry: '-None-',
  noOfEmployees: '',
  annualRevenue: '',
  rating: '-None-',
  emailOptOut: false,
  skypeId: '',
  secondaryEmail: '',
  twitter: '',
  addressLine: '',
  flatNo: '',
  street: '',
  city: '',
  state: '',
  country: 'India',
  zipCode: '',
  latitude: '',
  longitude: '',
  description: '',
  nextFollowUp: '',
  productInterest: '',
  dropReason: '',
});

const mapLeadToForm = (lead, defaultOwnerId = '') => {
  if (!lead) return buildEmptyLead(defaultOwnerId);
  return {
    leadImage: lead.lead_image || '',
    ownerId: lead.owner_id || '',
    salutation: lead.salutation || '-None-',
    firstName: lead.first_name || '',
    lastName: lead.last_name || lead.contact_person || '',
    companyName: lead.company_name || '',
    title: lead.title || '',
    email: lead.email || '',
    phone: lead.phone || '',
    fax: lead.fax || '',
    mobile: lead.mobile || '',
    website: lead.website || '',
    source: lead.source || '-None-',
    status: lead.status || 'New',
    industry: lead.industry || '-None-',
    noOfEmployees: lead.no_of_employees ?? '',
    annualRevenue: lead.annual_revenue ?? '',
    rating: lead.rating || '-None-',
    emailOptOut: Boolean(lead.email_opt_out),
    skypeId: lead.skype_id || '',
    secondaryEmail: lead.secondary_email || '',
    twitter: lead.twitter || '',
    addressLine: lead.address_line || '',
    flatNo: lead.flat_no || '',
    street: lead.street || '',
    city: lead.city || '',
    state: lead.state || '',
    country: lead.country || 'India',
    zipCode: lead.zip_code || '',
    latitude: lead.latitude ?? '',
    longitude: lead.longitude ?? '',
    description: lead.description || lead.notes || '',
    nextFollowUp: lead.next_follow_up ? String(lead.next_follow_up).slice(0, 10) : '',
    productInterest: lead.product_interest || '',
    dropReason: lead.drop_reason || '',
  };
};

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-4 shrink-0 sm:w-36';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors';
const requiredInputCls =
  `${inputCls} border-l-[3px] border-l-rose-500 focus:border-l-rose-500`;

export default function CrmLeadFormPage({ bootstrap }) {
  const { id } = useParams();
  const isEdit = Boolean(id);

  const { data: existingLead, isLoading } = useQuery({
    queryKey: ['crm-lead-detail', id],
    queryFn: async () => (await api.get(`/crm/leads/${id}`)).data,
    enabled: isEdit,
  });

  if (isEdit && isLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading lead...
      </div>
    );
  }

  return (
    <CrmLeadFormInner
      key={isEdit ? (existingLead?.id || id) : 'create'}
      id={id}
      isEdit={isEdit}
      existingLead={existingLead}
      bootstrap={bootstrap}
    />
  );
}

function CrmLeadFormInner({ id, isEdit, existingLead, bootstrap }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [form, setForm] = useState(() => mapLeadToForm(existingLead, bootstrap?.currentUser?.id || ''));
  const [mapOpen, setMapOpen] = useState(false);
  const [showAddrDetails, setShowAddrDetails] = useState(() =>
    Boolean(existingLead?.flat_no || existingLead?.street || existingLead?.city || existingLead?.latitude)
  );
  const [saveAndNew, setSaveAndNew] = useState(false);

  const isConverted = Boolean(
    isEdit && existingLead?.status === 'Converted' && existingLead?.converted_customer_id
  );

  const effectiveOwnerId = form.ownerId || (!isEdit ? (bootstrap?.currentUser?.id || '') : '');

  const dropdowns = bootstrap?.settings?.dropdowns || {};
  const sourceOptions = mergeUniqueOptions(DEFAULT_LEAD_SOURCES, dropdowns.sources || []);
  const industryOptions = mergeUniqueOptions(DEFAULT_INDUSTRIES, dropdowns.industries || []);
  const dropReasons = dropdowns.dropReasons || ['No need', 'Budget', 'No capability', 'Duplicate'];

  const setField = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const saveMutation = useMutation({
    mutationFn: async (payload) =>
      isEdit
        ? (await api.put(`/crm/leads/${id}`, payload)).data
        : (await api.post('/crm/leads', payload)).data,
    onSuccess: (res) => {
      invalidateAllCrmQueries(qc);
      if (!isEdit) {
        window.dispatchEvent(new CustomEvent('crm-tour:event', {
          detail: { type: 'lead-created', id: res?.id },
        }));
      }
      if (res?.duplicateWarning?.length) {
        Swal.fire({
          icon: 'warning',
          title: 'Saved — Duplicate Warning',
          text: `Similar company exists: ${res.duplicateWarning.map((d) => `${d.lead_no} (${d.company_name})`).join(', ')}`,
          confirmButtonColor: '#2563eb',
        });
      } else {
        Swal.fire({
          icon: 'success',
          title: isEdit ? 'Lead Updated' : 'Lead Created',
          timer: 1300,
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
        });
      }
      if (saveAndNew && !isEdit) {
        setForm(buildEmptyLead(bootstrap?.currentUser?.id || ''));
        setShowAddrDetails(false);
        setSaveAndNew(false);
      } else {
        navigate('/crm/leads');
      }
    },
    onError: (err) => {
      setSaveAndNew(false);
      Swal.fire({ icon: 'error', title: 'Unable to save Lead', text: err.response?.data?.message || err.message });
    },
  });

  const handleSubmit = (andNew = false) => {
    if (isConverted) {
      Swal.fire({
        icon: 'info',
        title: 'Lead is Converted',
        text: 'Converted leads are read-only history. Edit the linked Account, Contact, or Deal instead.',
      });
      return;
    }
    if (!form.companyName.trim()) {
      Swal.fire({ icon: 'warning', title: 'Company is required', text: 'Please enter the Company name.' });
      return;
    }
    if (!form.lastName.trim()) {
      Swal.fire({ icon: 'warning', title: 'Last Name is required', text: 'Please enter the Last Name.' });
      return;
    }
    if (form.status === 'Dropped' && !form.dropReason) {
      Swal.fire({ icon: 'warning', title: 'Drop Reason required', text: 'Select a drop reason when status is Dropped.' });
      return;
    }
    setSaveAndNew(andNew);
    saveMutation.mutate({ ...form, ownerId: effectiveOwnerId });
  };

  const handleLocationPicked = (loc) => {
    setForm((prev) => ({
      ...prev,
      addressLine: loc.formattedAddress || prev.addressLine,
      flatNo: loc.flatNo || prev.flatNo,
      street: loc.street || prev.street,
      city: loc.city || prev.city,
      state: loc.state || prev.state,
      country: loc.country || prev.country || 'India',
      zipCode: loc.zipCode || prev.zipCode,
      latitude: loc.lat !== null && loc.lat !== undefined ? loc.lat : prev.latitude,
      longitude: loc.lng !== null && loc.lng !== undefined ? loc.lng : prev.longitude,
    }));
    setShowAddrDetails(true);
    setMapOpen(false);
  };

  return (
    <div className="pb-10 pt-2">
      {/* Sticky Zoho-style Header Bar */}
      <div className="sticky top-0 z-20 -mx-1 sm:-mx-1.5 lg:-mx-2 px-3 sm:px-5 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {isEdit ? `Edit Lead${existingLead?.lead_no ? ` · ${existingLead.lead_no}` : ''}` : 'Create Lead'}
          </h1>
          {isConverted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <Lock className="h-3 w-3" /> Converted · Read-Only
            </span>
          ) : (
            <span className="text-xs text-slate-400 hidden sm:inline">
              Auto-numbered &amp; stored in live CRM database
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/crm/leads')}
            className="h-8 px-4 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {isConverted ? 'Back to Leads' : 'Cancel'}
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
            data-tour="lead-save-btn"
            disabled={saveMutation.isPending || isConverted}
            title={isConverted ? 'Converted leads are read-only history. Edit the linked Account, Contact, or Deal instead.' : undefined}
            onClick={() => handleSubmit(false)}
            className="h-8 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
          >
            {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isConverted ? <Lock className="h-3.5 w-3.5" /> : null}
            Save
          </button>
        </div>
      </div>

      {isConverted && (
        <div className="mt-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-bold">This Lead has been converted and is read-only history.</p>
              <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                To update company, contact, or deal details, edit the linked records below so all CRM views stay in sync.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {existingLead?.converted_account_id && (
              <Link
                to={`/crm/accounts/${existingLead.converted_account_id}`}
                className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 inline-flex items-center gap-1"
              >
                Account{existingLead.converted_account_no ? ` · ${existingLead.converted_account_no}` : ''} <ExternalLink className="h-3 w-3" />
              </Link>
            )}
            {existingLead?.converted_customer_id && (
              <Link
                to={`/crm/customers/${existingLead.converted_customer_id}`}
                className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 inline-flex items-center gap-1"
              >
                Customer 360° <ExternalLink className="h-3 w-3" />
              </Link>
            )}
            {existingLead?.converted_contact_id && (
              <Link
                to={`/crm/contacts/${existingLead.converted_contact_id}`}
                className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 inline-flex items-center gap-1"
              >
                Contact <ExternalLink className="h-3 w-3" />
              </Link>
            )}
            {existingLead?.converted_opportunity_id && (
              <Link
                to={`/crm/deals/${existingLead.converted_opportunity_id}`}
                className="h-7 px-2.5 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 inline-flex items-center gap-1"
              >
                Deal <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Main Form Card */}
      <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs p-5 sm:p-7">
        <fieldset disabled={isConverted} className={isConverted ? 'space-y-8 pointer-events-none opacity-80' : 'space-y-8'}>
        {/* Lead Image */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Lead Image</h2>
          <CrmAvatarUploader value={form.leadImage} onChange={(v) => setField('leadImage', v)} label="Lead Image" module="leads" recordNo={existingLead?.lead_no || ''} />
        </section>

        {/* Lead Information (exact 2-column Zoho layout) */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            Lead Information
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-3.5">
            {/* LEFT COLUMN */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Lead Owner</label>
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
                <label className={labelCls}>Title</label>
                <input type="text" value={form.title} onChange={(e) => setField('title', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Phone</label>
                <input type="text" data-tour="lead-phone-input" value={form.phone} onChange={(e) => setField('phone', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Mobile</label>
                <input type="text" value={form.mobile} onChange={(e) => setField('mobile', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Lead Source</label>
                <SearchableSelect value={form.source} onChange={(e) => setField('source', e.target.value)} className={inputCls}>
                  {sourceOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Industry</label>
                <SearchableSelect value={form.industry} onChange={(e) => setField('industry', e.target.value)} className={inputCls}>
                  {industryOptions.map((s) => <option key={s} value={s}>{s}</option>)}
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
                    className={`${inputCls} rounded-none`}
                    placeholder="0.00"
                  />
                  <span
                    title="Estimated annual revenue in INR"
                    className="inline-flex items-center px-2.5 h-9 rounded-r-md border border-l-0 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1 pt-1">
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
            </div>

            {/* RIGHT COLUMN */}
            <div className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Company</label>
                <input
                  type="text"
                  required
                  data-tour="lead-company-input"
                  value={form.companyName}
                  onChange={(e) => setField('companyName', e.target.value)}
                  className={requiredInputCls}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Last Name</label>
                <input
                  type="text"
                  required
                  data-tour="lead-lastname-input"
                  value={form.lastName}
                  onChange={(e) => setField('lastName', e.target.value)}
                  className={requiredInputCls}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Email</label>
                <input type="email" data-tour="lead-email-input" value={form.email} onChange={(e) => setField('email', e.target.value)} className={inputCls} />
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
                <label className={labelCls}>Lead Status</label>
                <SearchableSelect value={form.status} onChange={(e) => setField('status', e.target.value)} className={inputCls}>
                  {LEAD_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </SearchableSelect>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>No. of Employees</label>
                <input type="number" min="0" value={form.noOfEmployees} onChange={(e) => setField('noOfEmployees', e.target.value)} className={inputCls} />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Rating</label>
                <SearchableSelect value={form.rating} onChange={(e) => setField('rating', e.target.value)} className={inputCls}>
                  {LEAD_RATING_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </SearchableSelect>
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
            </div>
          </div>
        </section>

        {/* Address Information with Map Picker */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100">Address Information</h2>
            <button
              type="button"
              onClick={() => setShowAddrDetails((p) => !p)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {showAddrDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              {showAddrDetails ? 'Hide Detailed Fields' : 'Show Detailed Fields'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Address</label>
              <div className="relative flex flex-1 min-w-0 gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <input
                    type="text"
                    value={form.addressLine}
                    onChange={(e) => setField('addressLine', e.target.value)}
                    onClick={() => !form.addressLine && setMapOpen(true)}
                    placeholder="Enter Location"
                    className={`${inputCls} pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setMapOpen(true)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                    title="Pick or locate on map"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setMapOpen(true)}
                  className="h-9 px-3 shrink-0 rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <MapPin className="h-3.5 w-3.5 text-rose-500" /> Locate on Map
                </button>
              </div>
            </div>

            {(form.latitude !== '' && form.longitude !== '') && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Map Coordinates</label>
                <div className="text-xs font-mono text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-1.5 rounded-md">
                  {Number(form.latitude).toFixed(6)}, {Number(form.longitude).toFixed(6)}
                </div>
              </div>
            )}
          </div>

          {showAddrDetails && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-3.5 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Flat / House No.</label>
                <input type="text" value={form.flatNo} onChange={(e) => setField('flatNo', e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Street</label>
                <input type="text" value={form.street} onChange={(e) => setField('street', e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>City</label>
                <input type="text" value={form.city} onChange={(e) => setField('city', e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>State / Province</label>
                <input type="text" value={form.state} onChange={(e) => setField('state', e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Country / Region</label>
                <input type="text" value={form.country} onChange={(e) => setField('country', e.target.value)} className={inputCls} />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>ZIP / PIN Code</label>
                <input type="text" value={form.zipCode} onChange={(e) => setField('zipCode', e.target.value)} className={inputCls} />
              </div>
            </div>
          )}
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

        {/* Compact CRM Follow-up & Requirement Section */}
        <section className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Follow-up &amp; Requirement (Optional)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">Next Follow-up Date</span>
              <input
                type="date"
                value={form.nextFollowUp}
                onChange={(e) => setField('nextFollowUp', e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">Product Interest</span>
              <input
                type="text"
                value={form.productInterest}
                onChange={(e) => setField('productInterest', e.target.value)}
                placeholder="e.g. Bulk Dairy Mix, Ice Cream"
                className={inputCls}
              />
            </label>
            {form.status === 'Dropped' && (
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-rose-600">Drop Reason *</span>
                <SearchableSelect value={form.dropReason} onChange={(e) => setField('dropReason', e.target.value)} className={requiredInputCls}>
                  <option value="">Select drop reason</option>
                  {dropReasons.map((r) => <option key={r} value={r}>{r}</option>)}
                </SearchableSelect>
              </label>
            )}
          </div>
        </section>
        </fieldset>
      </div>

      {mapOpen && (
        <CrmLocationPickerModal
          title="Click to Pick a Location"
          initialValue={{
            formattedAddress: form.addressLine,
            flatNo: form.flatNo,
            street: form.street,
            city: form.city,
            state: form.state,
            country: form.country,
            zipCode: form.zipCode,
            lat: form.latitude,
            lng: form.longitude,
          }}
          onConfirm={handleLocationPicked}
          onClose={() => setMapOpen(false)}
        />
      )}
    </div>
  );
}
