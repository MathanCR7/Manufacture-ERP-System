import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  MapPin,
  Phone,
  Plus,
  Search,
  UserRound,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { invalidateAllCrmQueries } from '../utils/crmUtils';
import { CrmLocationPickerModal } from '../components/CrmLocationPickerModal';
import {
  DEAL_STAGES,
  DEAL_TYPE_OPTIONS,
  DEFAULT_LEAD_SOURCES,
  mergeUniqueOptions,
} from '../utils/crmOptions';
import SearchableSelect from '@/components/ui/SearchableSelect';

const labelCls = 'text-xs font-medium text-slate-600 dark:text-slate-300 sm:text-right sm:pr-4 shrink-0 sm:w-36';
const inputCls =
  'w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors';
const requiredInputCls =
  `${inputCls} border-l-[3px] border-l-rose-500 focus:border-l-rose-500`;

const buildEmptyDeal = (defaultOwnerId = '', presetStage = 'Qualification') => {
  const stObj = DEAL_STAGES.find((s) => s.key.toLowerCase() === String(presetStage || '').toLowerCase()) || DEAL_STAGES[0];
  return {
    ownerId: defaultOwnerId,
    title: '',
    accountId: '',
    customerId: '',
    accountName: '',
    dealType: '-None-',
    nextStep: '',
    leadSource: '-None-',
    contactId: '',
    contactName: '',
    amount: '',
    expectedClose: '',
    stage: stObj.key,
    lostReason: '',
    probability: stObj.probability,
    campaignSource: '',
    addressLine: '',
    city: '',
    state: '',
    country: 'India',
    zipCode: '',
    latitude: '',
    longitude: '',
    description: '',
  };
};

const mapDealToForm = (d, defaultOwnerId = '', presetStage = 'Qualification') => {
  if (!d) return buildEmptyDeal(defaultOwnerId, presetStage);
  return {
    ownerId: d.owner_id || '',
    title: d.title || '',
    accountId: d.account_id || '',
    customerId: d.customer_id || '',
    accountName: d.account_display_name || d.account_name || d.customer_name || '',
    dealType: d.deal_type || '-None-',
    nextStep: d.next_step || '',
    leadSource: d.lead_source || '-None-',
    contactId: d.contact_id || '',
    contactName: d.contact_display_name || d.contact_name || '',
    amount: d.amount ?? d.value ?? '',
    expectedClose: d.expected_close ? String(d.expected_close).slice(0, 10) : '',
    stage: d.stage || 'Qualification',
    lostReason: d.lost_reason || '',
    probability: d.probability ?? 10,
    campaignSource: d.campaign_source || '',
    addressLine: d.address_line || '',
    city: d.city || '',
    state: d.state || '',
    country: d.country || 'India',
    zipCode: d.zip_code || '',
    latitude: d.latitude ?? '',
    longitude: d.longitude ?? '',
    description: d.description || d.notes || '',
  };
};

function ChooseAccountModal({ onSelect, onClose, onNewAccount, selectedAccountId, erpCustomers = [] }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ['crm-accounts-picker', search],
    queryFn: async () => (await api.get('/crm/accounts', { params: { search: search.trim() || undefined } })).data,
  });

  const rows = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const a of accounts) {
      const key = String(a.account_name || '').trim().toLowerCase();
      if (key) seen.add(key);
      list.push({
        kind: 'account',
        id: a.id,
        accountId: a.id,
        customerId: a.customer_id || '',
        name: a.account_name,
        phone: a.phone || '',
        website: a.website || '',
        ownerName: a.owner_name || '—',
        addressLine: a.billing_address || a.billing_address_line || '',
        city: a.billing_city || '',
        state: a.billing_state || '',
        country: a.billing_country || 'India',
        zipCode: a.billing_zip || a.billing_zip_code || '',
        latitude: a.billing_lat ?? a.billing_latitude ?? '',
        longitude: a.billing_lng ?? a.billing_longitude ?? '',
      });
    }
    const q = search.trim().toLowerCase();
    for (const c of erpCustomers) {
      const key = String(c.name || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      if (q && !key.includes(q)) continue;
      list.push({
        kind: 'customer',
        id: `cust-${c.id}`,
        accountId: '',
        customerId: c.id,
        name: c.name,
        phone: c.phone || '',
        website: '',
        ownerName: 'ERP Customer',
        addressLine: c.address || '',
        city: '',
        state: c.state || '',
        country: 'India',
        zipCode: '',
        latitude: '',
        longitude: '',
      });
    }
    return list;
  }, [accounts, erpCustomers, search]);

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="fixed inset-0 z-[1600] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">Choose Account</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search by Account Name"
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-blue-400 dark:border-blue-600 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <button
            type="button"
            onClick={onNewAccount}
            className="h-9 px-3.5 rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-blue-100 dark:hover:bg-blue-950"
          >
            <Plus className="h-3.5 w-3.5" /> New Account
          </button>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 sticky top-0">
              <tr>
                <th className="w-10 px-3 py-2.5 text-center" />
                <th className="px-3 py-2.5 text-left font-bold">Account Name</th>
                <th className="px-3 py-2.5 text-left font-bold">Phone</th>
                <th className="px-3 py-2.5 text-left font-bold">Website</th>
                <th className="px-3 py-2.5 text-left font-bold">Account Owner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {isLoading ? (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">Loading accounts...</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={5} className="py-10 text-center text-slate-400">No matching accounts found.</td></tr>
              ) : (
                pageRows.map((row) => {
                  const isSel = selectedAccountId && (selectedAccountId === row.accountId || selectedAccountId === row.id);
                  return (
                    <tr
                      key={row.id}
                      onClick={() => onSelect(row)}
                      className={`cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-blue-50 dark:bg-blue-950/50'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center">
                        <span className={`inline-block h-3.5 w-3.5 rounded-full border-2 ${isSel ? 'border-blue-600 bg-blue-600' : 'border-slate-400'}`} />
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-blue-600 dark:text-blue-400">
                        {row.name}
                        {row.kind === 'customer' && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-bold">ERP</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.phone ? (
                          <span className="inline-flex items-center gap-1">{row.phone} <Phone className="h-3 w-3 text-slate-400" /></span>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400 truncate max-w-[200px]">{row.website || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-slate-200 whitespace-nowrap">{row.ownerName}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between text-xs text-slate-500">
          <span>{rows.length} account(s)</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"><ChevronLeft className="h-3.5 w-3.5" /></button>
            <span className="tabular-nums">{safePage} / {totalPages}</span>
            <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"><ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChooseContactModal({ onSelect, onClose, selectedContactId }) {
  const [search, setSearch] = useState('');
  const { data: contacts = [], isLoading } = useQuery({
    queryKey: ['crm-contacts-picker', search],
    queryFn: async () => (await api.get('/crm/contacts', { params: { search: search.trim() || undefined } })).data,
  });

  return (
    <div className="fixed inset-0 z-[1600] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Choose Contact</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <div className="relative max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search contact name or email..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-blue-400 bg-white dark:bg-slate-950 text-xs focus:outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="w-10 px-3 py-2" />
                <th className="px-3 py-2 text-left font-bold">Contact Name</th>
                <th className="px-3 py-2 text-left font-bold">Account / Company</th>
                <th className="px-3 py-2 text-left font-bold">Phone</th>
                <th className="px-3 py-2 text-left font-bold">Email</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading ? (
                <tr><td colSpan={5} className="py-8 text-center text-slate-400">Loading contacts...</td></tr>
              ) : contacts.length === 0 ? (
                <tr><td colSpan={5} className="py-8 text-center text-slate-400">No contacts found.</td></tr>
              ) : (
                contacts.slice(0, 50).map((ct) => {
                  const sel = selectedContactId === ct.id;
                  return (
                    <tr
                      key={ct.id}
                      onClick={() => onSelect(ct)}
                      className={`cursor-pointer ${sel ? 'bg-blue-50 dark:bg-blue-950/50' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}
                    >
                      <td className="px-3 py-2 text-center">
                        <span className={`inline-block h-3.5 w-3.5 rounded-full border-2 ${sel ? 'border-blue-600 bg-blue-600' : 'border-slate-400'}`} />
                      </td>
                      <td className="px-3 py-2 font-semibold text-blue-600 dark:text-blue-400">{ct.name || ct.full_name}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{ct.account_name || ct.customer_name || ct.vendor_name || ct.company_name || '—'}</td>
                      <td className="px-3 py-2 text-slate-500">{ct.phone || ct.mobile || '—'}</td>
                      <td className="px-3 py-2 text-slate-500">{ct.email || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function CrmDealFormPage({ bootstrap }) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(id);
  const presetStage = searchParams.get('stage') || 'Qualification';
  const presetKey = [
    presetStage,
    searchParams.get('accountId') || '',
    searchParams.get('customerId') || '',
    searchParams.get('contactId') || '',
  ].join('|');

  const { data: existingDeal, isLoading } = useQuery({
    queryKey: ['crm-deal-detail', id],
    queryFn: async () => (await api.get(`/crm/deals/${id}`)).data,
    enabled: isEdit,
  });

  if (isEdit && isLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" /> Loading deal...
      </div>
    );
  }

  return (
    <CrmDealFormInner
      key={isEdit ? (existingDeal?.id || id) : `create-${presetKey}`}
      id={id}
      isEdit={isEdit}
      existingDeal={existingDeal}
      presetStage={presetStage}
      presetLink={{
        accountId: searchParams.get('accountId') || '',
        customerId: searchParams.get('customerId') || '',
        accountName: searchParams.get('accountName') || '',
        contactId: searchParams.get('contactId') || '',
        contactName: searchParams.get('contactName') || '',
      }}
      bootstrap={bootstrap}
    />
  );
}

function CrmDealFormInner({ id, isEdit, existingDeal, presetStage, presetLink, bootstrap }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const users = bootstrap?.users || [];
  const defaultOwnerId = bootstrap?.currentUser?.id || users[0]?.id || '';
  const dropdowns = bootstrap?.settings?.dropdowns || {};
  const leadSourceOptions = mergeUniqueOptions(
    DEFAULT_LEAD_SOURCES.filter((s) => s !== '-None-'),
    dropdowns.sources || []
  );
  const lostReasons = dropdowns.lostReasons || ['Price', 'Lead time', 'Quality', 'Competitor', 'Cancelled', 'Other'];
  const CLOSED_LOST_KEYS = ['lost', 'closed lost', 'closed lost to competition'];

  const [form, setForm] = useState(() => {
    const base = mapDealToForm(existingDeal, defaultOwnerId, presetStage);
    if (!isEdit && presetLink) {
      if (presetLink.accountId) base.accountId = presetLink.accountId;
      if (presetLink.customerId) base.customerId = presetLink.customerId;
      if (presetLink.accountName) base.accountName = presetLink.accountName;
      if (presetLink.contactId) base.contactId = presetLink.contactId;
      if (presetLink.contactName) base.contactName = presetLink.contactName;
    }
    return base;
  });
  const [showAccountPicker, setShowAccountPicker] = useState(false);
  const [showContactPicker, setShowContactPicker] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);

  const setField = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const expectedRevenue = useMemo(() => {
    const amt = Number(form.amount || 0);
    const prob = Number(form.probability || 0);
    if (!Number.isFinite(amt) || !Number.isFinite(prob)) return 0;
    return (amt * prob) / 100;
  }, [form.amount, form.probability]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!String(form.title || '').trim()) throw new Error('Deal Name is required.');
      if (!String(form.accountName || '').trim() && !form.accountId && !form.customerId) {
        throw new Error('Account Name is required.');
      }
      const isLost = CLOSED_LOST_KEYS.includes(String(form.stage || '').toLowerCase());
      if (isLost && !String(form.lostReason || '').trim()) {
        throw new Error('Lost Reason is required when marking a deal as Closed Lost.');
      }
      const payload = {
        ownerId: form.ownerId || null,
        title: form.title.trim(),
        accountId: form.accountId || null,
        customerId: form.customerId || null,
        accountName: form.accountName.trim(),
        dealType: form.dealType && form.dealType !== '-None-' ? form.dealType : null,
        nextStep: form.nextStep || null,
        leadSource: form.leadSource && form.leadSource !== '-None-' ? form.leadSource : null,
        contactId: form.contactId || null,
        contactName: form.contactName || null,
        amount: form.amount === '' ? 0 : Number(form.amount),
        value: form.amount === '' ? 0 : Number(form.amount),
        expectedClose: form.expectedClose || null,
        stage: form.stage,
        lostReason: CLOSED_LOST_KEYS.includes(String(form.stage || '').toLowerCase()) ? (form.lostReason || null) : null,
        probability: form.probability === '' ? undefined : Number(form.probability),
        campaignSource: form.campaignSource || null,
        addressLine: form.addressLine || null,
        city: form.city || null,
        state: form.state || null,
        country: form.country || 'India',
        zipCode: form.zipCode || null,
        latitude: form.latitude === '' ? null : form.latitude,
        longitude: form.longitude === '' ? null : form.longitude,
        description: form.description || null,
        notes: form.description || null,
      };
      if (isEdit) {
        return (await api.put(`/crm/deals/${id}`, payload)).data;
      }
      return (await api.post('/crm/deals', payload)).data;
    },
    onSuccess: (res, opts) => {
      invalidateAllCrmQueries(qc);
      if (!isEdit) {
        window.dispatchEvent(new CustomEvent('crm-tour:event', {
          detail: { type: 'deal-created', id: res?.id },
        }));
      }
      Swal.fire({
        icon: 'success',
        title: isEdit ? 'Deal Updated' : `Deal ${res?.opp_no || ''} Created`,
        timer: 1300,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
      if (opts?.saveAndNew) {
        setForm(buildEmptyDeal(form.ownerId || defaultOwnerId, presetStage));
      } else {
        navigate('/crm/deals');
      }
    },
    onError: (err) => {
      Swal.fire({
        icon: 'error',
        title: 'Save Failed',
        text: err.response?.data?.message || err.message,
      });
    },
  });

  const handleSubmit = (saveAndNew = false) => saveMutation.mutate({ saveAndNew });

  return (
    <div className="pb-10 pt-2">
      {/* Sticky Header (matching Accounts & Leads form pages) */}
      <div className="sticky top-0 z-20 -mx-1 sm:-mx-1.5 lg:-mx-2 px-3 sm:px-5 py-3 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {isEdit ? `Edit Deal${existingDeal?.opp_no ? ` · ${existingDeal.opp_no}` : ''}` : 'Create Deal'}
          </h1>
          <span className="text-xs text-slate-400 hidden sm:inline">
            Deal Information · Expected Revenue auto-calculates from Amount × Probability
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/crm/deals')}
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
            data-tour="deal-save-btn"
            disabled={saveMutation.isPending}
            onClick={() => handleSubmit(false)}
            className="h-8 px-5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {saveMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save
          </button>
        </div>
      </div>

      {/* Main Form Card */}
      <div className="mt-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm p-5 sm:p-7 space-y-8">
        {/* Deal Information */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
            Deal Information
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-4">
            {/* Row 1 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Deal Owner</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect
                  value={form.ownerId}
                  onChange={(e) => setField('ownerId', e.target.value)}
                  className={inputCls}
                >
                  <option value="">-None-</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Amount</label>
              <div className="flex-1 min-w-0 relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  data-tour="deal-amount-input"
                  value={form.amount}
                  onChange={(e) => setField('amount', e.target.value)}
                  placeholder="0.00"
                  className={`${inputCls} pl-7 tabular-nums`}
                />
              </div>
            </div>

            {/* Row 2 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Deal Name <span className="text-rose-500">*</span></label>
              <input
                data-tour="deal-title-input"
                value={form.title}
                onChange={(e) => setField('title', e.target.value)}
                placeholder="e.g. Bulk Ice Cream Mould Order"
                className={`flex-1 min-w-0 ${requiredInputCls}`}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Closing Date <span className="text-rose-500">*</span></label>
              <input
                type="date"
                value={form.expectedClose}
                onChange={(e) => setField('expectedClose', e.target.value)}
                className={`flex-1 min-w-0 ${requiredInputCls}`}
              />
            </div>

            {/* Row 3 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Account Name <span className="text-rose-500">*</span></label>
              <div className="flex-1 min-w-0 flex items-center gap-1.5">
                <input
                  value={form.accountName}
                  onChange={(e) => setField('accountName', e.target.value)}
                  onClick={() => !form.accountName && setShowAccountPicker(true)}
                  placeholder="Choose or enter Account..."
                  className={`flex-1 min-w-0 ${requiredInputCls}`}
                />
                <button
                  type="button"
                  onClick={() => setShowAccountPicker(true)}
                  title="Choose Account"
                  className="h-9 w-9 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1" data-tour="deal-stage-select">
              <label className={labelCls}>Stage <span className="text-rose-500">*</span></label>
              <div className="flex-1 min-w-0">
                <SearchableSelect
                  value={form.stage}
                  onChange={(e) => {
                    const next = e.target.value;
                    const found = DEAL_STAGES.find((s) => s.key === next);
                    const nextIsLost = CLOSED_LOST_KEYS.includes(String(next || '').toLowerCase());
                    setForm((p) => ({
                      ...p,
                      stage: next,
                      lostReason: nextIsLost ? p.lostReason : '',
                      probability: found ? found.probability : p.probability,
                    }));
                  }}
                  className={requiredInputCls}
                >
                  {DEAL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </SearchableSelect>
              </div>
            </div>

            {CLOSED_LOST_KEYS.includes(String(form.stage || '').toLowerCase()) && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-1">
                <label className={labelCls}>Lost Reason <span className="text-rose-500">*</span></label>
                <div className="flex-1 min-w-0">
                  <SearchableSelect
                    value={form.lostReason}
                    onChange={(e) => setField('lostReason', e.target.value)}
                    className={requiredInputCls}
                  >
                    <option value="">Select lost reason...</option>
                    {lostReasons.map((r) => <option key={r} value={r}>{r}</option>)}
                  </SearchableSelect>
                </div>
              </div>
            )}

            {/* Row 4 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Type</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect
                  value={form.dealType}
                  onChange={(e) => setField('dealType', e.target.value)}
                  className={inputCls}
                >
                  {DEAL_TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Probability (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={form.probability}
                onChange={(e) => setField('probability', e.target.value)}
                className={`flex-1 min-w-0 ${inputCls} tabular-nums`}
              />
            </div>

            {/* Row 5 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Next Step</label>
              <input
                value={form.nextStep}
                onChange={(e) => setField('nextStep', e.target.value)}
                placeholder="e.g. Send revised quotation"
                className={`flex-1 min-w-0 ${inputCls}`}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Expected Revenue</label>
              <div className="flex-1 min-w-0 relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                <input
                  type="text"
                  readOnly
                  value={expectedRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  className={`${inputCls} pl-7 pr-8 bg-slate-100 dark:bg-slate-800/70 font-bold text-slate-700 dark:text-slate-200 tabular-nums cursor-not-allowed`}
                />
                <Lock className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* Row 6 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Lead Source</label>
              <div className="flex-1 min-w-0">
                <SearchableSelect
                  value={form.leadSource}
                  onChange={(e) => setField('leadSource', e.target.value)}
                  className={inputCls}
                >
                  <option value="-None-">-None-</option>
                  {leadSourceOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                </SearchableSelect>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Campaign Source</label>
              <input
                value={form.campaignSource}
                onChange={(e) => setField('campaignSource', e.target.value)}
                placeholder="e.g. Trade Expo 2026"
                className={`flex-1 min-w-0 ${inputCls}`}
              />
            </div>

            {/* Row 7 */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1">
              <label className={labelCls}>Contact Name</label>
              <div className="flex-1 min-w-0 flex items-center gap-1.5">
                <input
                  value={form.contactName}
                  onChange={(e) => setField('contactName', e.target.value)}
                  placeholder="Choose or enter Contact..."
                  className={`flex-1 min-w-0 ${inputCls}`}
                />
                <button
                  type="button"
                  onClick={() => setShowContactPicker(true)}
                  title="Choose Contact"
                  className="h-9 w-9 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <UserRound className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Address / Map Location */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
            Location Information (Map View)
          </h2>
          <div className="flex flex-col sm:flex-row sm:items-center gap-1">
            <label className={labelCls}>Deal Location</label>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={form.addressLine}
                  onChange={(e) => setField('addressLine', e.target.value)}
                  onClick={() => !form.addressLine && setShowMapPicker(true)}
                  placeholder="Enter Location or click Locate on Map..."
                  className={`flex-1 min-w-[200px] ${inputCls}`}
                />
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="h-9 px-3.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-blue-100 shrink-0"
                >
                  <MapPin className="h-3.5 w-3.5 text-rose-500" /> Locate on Map
                </button>
              </div>
              {form.latitude !== '' && form.longitude !== '' && (
                <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                  Pinned: {Number(form.latitude).toFixed(6)}, {Number(form.longitude).toFixed(6)}
                  {form.city ? ` · ${form.city}` : ''}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Description Information */}
        <section className="space-y-4">
          <h2 className="text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
            Description Information
          </h2>
          <div className="flex flex-col sm:flex-row sm:items-start gap-1">
            <label className={`${labelCls} sm:pt-2`}>Description</label>
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setField('description', e.target.value)}
              placeholder="Enter deal notes, scope, specifications, or next actions..."
              className="flex-1 min-w-0 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
        </section>
      </div>

      {showAccountPicker && (
        <ChooseAccountModal
          selectedAccountId={form.accountId}
          erpCustomers={bootstrap?.customers || []}
          onNewAccount={() => {
            setShowAccountPicker(false);
            navigate('/crm/accounts/create');
          }}
          onSelect={(acc) => {
            setForm((p) => ({
              ...p,
              accountId: acc.accountId || '',
              customerId: acc.customerId || p.customerId,
              accountName: acc.name,
              addressLine: p.addressLine || acc.addressLine || '',
              city: p.city || acc.city || '',
              state: p.state || acc.state || '',
              country: p.country || acc.country || 'India',
              zipCode: p.zipCode || acc.zipCode || '',
              latitude: p.latitude !== '' ? p.latitude : acc.latitude,
              longitude: p.longitude !== '' ? p.longitude : acc.longitude,
            }));
            setShowAccountPicker(false);
          }}
          onClose={() => setShowAccountPicker(false)}
        />
      )}

      {showContactPicker && (
        <ChooseContactModal
          selectedContactId={form.contactId}
          onSelect={(ct) => {
            setForm((p) => ({
              ...p,
              contactId: ct.id,
              contactName: ct.name || ct.full_name || '',
              accountName: p.accountName || ct.account_name || ct.customer_name || ct.company_name || '',
              accountId: p.accountId || ct.account_id || '',
              customerId: p.customerId || ct.customer_id || '',
            }));
            setShowContactPicker(false);
          }}
          onClose={() => setShowContactPicker(false)}
        />
      )}

      {showMapPicker && (
        <CrmLocationPickerModal
          title="Locate Deal on Map"
          initialValue={{
            formattedAddress: form.addressLine,
            city: form.city,
            state: form.state,
            country: form.country,
            zipCode: form.zipCode,
            lat: form.latitude,
            lng: form.longitude,
          }}
          onConfirm={(loc) => {
            setForm((p) => ({
              ...p,
              addressLine: loc.formattedAddress || p.addressLine,
              city: loc.city || p.city,
              state: loc.state || p.state,
              country: loc.country || p.country || 'India',
              zipCode: loc.zipCode || p.zipCode,
              latitude: loc.lat ?? p.latitude,
              longitude: loc.lng ?? p.longitude,
            }));
            setShowMapPicker(false);
          }}
          onClose={() => setShowMapPicker(false)}
        />
      )}
    </div>
  );
}
