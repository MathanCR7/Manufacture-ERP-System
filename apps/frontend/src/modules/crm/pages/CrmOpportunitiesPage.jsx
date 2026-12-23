import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  Building2,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Edit3,
  List,
  Lock,
  MapPin,
  Minimize2,
  Paperclip,
  Phone,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  CrmModal,
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import {
  CrmLocationPickerModal,
  CrmRecordsMapView,
} from '../components/CrmLocationPickerModal';
import {
  CrmActionToolbar,
  CrmHorizontalFilterPanel,
  CrmPageHeaderBar,
  CrmPaginationBar,
} from '../components/CrmCollapsibleFilterLayout';
import {
  DEAL_STAGES,
  DEAL_TYPE_OPTIONS,
  DEFAULT_LEAD_SOURCES,
  mergeUniqueOptions,
} from '../utils/crmOptions';
import { exportRowsToExcel, formatDateShort, formatINR } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const SYSTEM_FILTERS = [
  { key: 'open', label: 'Open Deals' },
  { key: 'closing_soon', label: 'Closing Next 30 Days' },
  { key: 'overdue', label: 'Overdue Closing' },
  { key: 'closed_won', label: 'Closed Won' },
  { key: 'closed_lost', label: 'Closed Lost' },
  { key: 'activities', label: 'Activities' },
  { key: 'with_pin', label: 'Pinned on Map' },
];

const FIELD_FILTERS = [
  { key: 'accountName', label: 'Account Name', type: 'text' },
  { key: 'minAmount', label: 'Amount (Min ₹)', type: 'number' },
  { key: 'maxAmount', label: 'Amount (Max ₹)', type: 'number' },
  { key: 'campaignSource', label: 'Campaign Source', type: 'text' },
  { key: 'city', label: 'City', type: 'text' },
  { key: 'contactName', label: 'Contact Name', type: 'text' },
  { key: 'ownerId', label: 'Deal Owner', type: 'owner' },
  { key: 'dealType', label: 'Deal Type', type: 'dealType' },
  { key: 'leadSource', label: 'Lead Source', type: 'leadSource' },
  { key: 'nextStep', label: 'Next Step', type: 'text' },
  { key: 'stage', label: 'Stage', type: 'stage' },
  { key: 'state', label: 'State', type: 'text' },
];

const EMPTY_FORM = {
  id: '',
  ownerId: '',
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
  stage: 'Qualification',
  probability: 10,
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

const CLOSED_LOST_STAGES = ['closed lost', 'closed lost to competition', 'lost'];

function ChooseAccountModal({ onSelect, onClose, onNewAccount, selectedAccountId, erpCustomers = [] }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const { data: accounts = [], isLoading } = useQuery({
    queryKey: ['crm-accounts-picker', search],
    queryFn: async () => (await api.get('/crm/accounts', { params: { search: search.trim() || undefined } })).data,
  });

  // Merge CRM Accounts + ERP Customers not yet mirrored in CRM Accounts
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
        addressLine: a.billing_address_line || '',
        city: a.billing_city || '',
        state: a.billing_state || '',
        country: a.billing_country || 'India',
        zipCode: a.billing_zip_code || '',
        latitude: a.billing_latitude ?? '',
        longitude: a.billing_longitude ?? '',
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
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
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

export default function CrmOpportunitiesPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [view, setView] = useState('kanban'); // 'kanban' | 'list' | 'map'
  const [showFilter, setShowFilter] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [activeSystemFilter, setActiveSystemFilter] = useState('');
  const [enabledFields, setEnabledFields] = useState({});
  const [fieldValues, setFieldValues] = useState({});
  const [collapsedStages, setCollapsedStages] = useState({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [showModal, setShowModal] = useState(false);
  const [showAccountPicker, setShowAccountPicker] = useState(false);
  const [showContactPicker, setShowContactPicker] = useState(false);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [metaTarget, setMetaTarget] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const dropdowns = bootstrap?.settings?.dropdowns || {};
  const leadSourceOptions = mergeUniqueOptions(
    DEFAULT_LEAD_SOURCES.filter((s) => s !== '-None-'),
    dropdowns.sources || []
  );
  const lostReasons = dropdowns.lostReasons || ['Price', 'Lead time', 'Quality', 'Competitor', 'Cancelled', 'Other'];
  const users = bootstrap?.users || [];

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    Object.entries(enabledFields).forEach(([k, on]) => {
      if (on && fieldValues[k] !== undefined && String(fieldValues[k]).trim() !== '') {
        p[k] = fieldValues[k];
      }
    });
    return p;
  }, [sort, search, activeSystemFilter, enabledFields, fieldValues]);

  const { data: deals = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-opportunities', queryParams],
    queryFn: async () => (await api.get('/crm/deals', { params: queryParams })).data,
  });

  // Group into the 9 Zoho Deal stages + optional "Unaccounted" bucket for legacy stages
  const knownStageKeys = useMemo(() => new Set(DEAL_STAGES.map((s) => s.key.toLowerCase())), []);
  const unaccountedDeals = useMemo(
    () => deals.filter((d) => !knownStageKeys.has(String(d.stage || '').toLowerCase())),
    [deals, knownStageKeys]
  );

  const visibleColumns = useMemo(() => {
    const cols = [...DEAL_STAGES];
    if (unaccountedDeals.length > 0) {
      cols.push({ key: '__unaccounted__', label: 'Unaccounted', probability: null, color: '#64748b' });
    }
    return cols;
  }, [unaccountedDeals]);

  const totalPages = Math.max(1, Math.ceil(deals.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = deals.slice((safePage - 1) * pageSize, safePage * pageSize);

  const activeFieldFilterCount = Object.entries(enabledFields).filter(([k, on]) => on && String(fieldValues[k] || '').trim() !== '').length;
  const activeFilterCount = (activeSystemFilter ? 1 : 0) + activeFieldFilterCount;
  const hasActiveFilters = Boolean(search.trim() || activeFilterCount > 0);

  const expectedRevenue = useMemo(() => {
    const amt = Number(form.amount || 0);
    const prob = Number(form.probability || 0);
    if (!Number.isFinite(amt) || !Number.isFinite(prob)) return 0;
    return (amt * prob) / 100;
  }, [form.amount, form.probability]);

  const openCreate = (presetStage = 'Qualification') => {
    const stObj = DEAL_STAGES.find((s) => s.key === presetStage) || DEAL_STAGES[0];
    setForm({
      ...EMPTY_FORM,
      stage: stObj.key,
      probability: stObj.probability,
      ownerId: users[0]?.id || '',
    });
    setShowModal(true);
  };

  const openEdit = (d) => {
    setForm({
      id: d.id,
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
    });
    setShowModal(true);
  };

  const saveDeal = useMutation({
    mutationFn: async () => {
      if (!String(form.title || '').trim()) throw new Error('Deal Name is required.');
      if (!String(form.accountName || '').trim() && !form.accountId && !form.customerId) {
        throw new Error('Account Name is required.');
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
      if (form.id) {
        return (await api.put(`/crm/deals/${form.id}`, payload)).data;
      }
      return (await api.post('/crm/deals', payload)).data;
    },
    onSuccess: (_res, opts) => {
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
      if (opts?.saveAndNew) {
        setForm({ ...EMPTY_FORM, ownerId: form.ownerId || users[0]?.id || '', stage: 'Qualification', probability: 10 });
      } else {
        setShowModal(false);
        setForm(EMPTY_FORM);
      }
      Swal.fire({
        icon: 'success',
        title: form.id ? 'Deal Updated' : 'Deal Created',
        timer: 1200,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Error', text: err.response?.data?.message || err.message }),
  });

  const moveStage = async (deal, nextStage) => {
    if (!nextStage || nextStage === '__unaccounted__' || deal.stage === nextStage) return;
    let lostReason;
    if (CLOSED_LOST_STAGES.includes(nextStage.toLowerCase())) {
      const res = await Swal.fire({
        title: `Mark "${deal.title}" as ${nextStage}`,
        input: 'select',
        inputOptions: Object.fromEntries(lostReasons.map((r) => [r, r])),
        inputPlaceholder: 'Select lost reason',
        showCancelButton: true,
        confirmButtonColor: '#e11d48',
        confirmButtonText: 'Confirm',
      });
      if (!res.isConfirmed) return;
      lostReason = res.value || 'Other';
    }
    try {
      await api.put(`/crm/deals/${deal.id}`, { stage: nextStage, lostReason });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Update Failed', text: err.response?.data?.message || err.message });
    }
  };

  const handleBulkArchive = async () => {
    if (!selectedIds.length) return;
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive ${selectedIds.length} deal(s)?`,
      text: 'Records are soft-deleted safely and can be restored by an admin.',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await Promise.all(selectedIds.map((id) => api.delete(`/crm/deals/${id}`)));
    setSelectedIds([]);
    qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
    qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
  };

  const handleExport = () => {
    const data = deals.map((d) => ({
      'Deal #': d.opp_no,
      'Deal Name': d.title,
      'Account Name': d.account_display_name || d.customer_name || '',
      'Contact Name': d.contact_display_name || d.contact_name || '',
      Stage: d.stage,
      'Amount (INR)': d.value ?? 0,
      'Probability (%)': d.probability ?? 0,
      'Expected Revenue (INR)': d.weighted_value ?? 0,
      'Closing Date': formatDateShort(d.expected_close),
      Type: d.deal_type || '',
      'Next Step': d.next_step || '',
      'Lead Source': d.lead_source || '',
      'Campaign Source': d.campaign_source || '',
      City: d.city || '',
      State: d.state || '',
      'Deal Owner': d.owner_name || '',
    }));
    exportRowsToExcel(data, 'Deals', 'crm-deals.xlsx');
  };

  const resetFilters = () => {
    setSearch('');
    setActiveSystemFilter('');
    setEnabledFields({});
    setFieldValues({});
    setFilterQuery('');
    setPage(1);
  };

  const renderFieldInput = (def) => {
    const val = fieldValues[def.key] || '';
    const onChange = (v) => {
      setFieldValues((p) => ({ ...p, [def.key]: v }));
      setPage(1);
    };
    const cls = 'w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs';
    if (def.type === 'stage') {
      return (
        <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}>
          <option value="">Any stage</option>
          {DEAL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </SearchableSelect>
      );
    }
    if (def.type === 'dealType') {
      return (
        <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}>
          <option value="">Any type</option>
          {DEAL_TYPE_OPTIONS.filter((o) => o !== '-None-').map((o) => <option key={o} value={o}>{o}</option>)}
        </SearchableSelect>
      );
    }
    if (def.type === 'leadSource') {
      return (
        <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}>
          <option value="">Any source</option>
          {leadSourceOptions.map((o) => <option key={o} value={o}>{o}</option>)}
        </SearchableSelect>
      );
    }
    if (def.type === 'owner') {
      return (
        <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}>
          <option value="">Any owner</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </SearchableSelect>
      );
    }
    if (def.type === 'number') {
      return <input type="number" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Amount in ₹..." className={cls} />;
    }
    return <input type="text" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Contains..." className={cls} />;
  };

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      {/* Header Bar (matching Leads page) */}
      <CrmPageHeaderBar
        title="All Deals"
        subtitle="Stage View · Drag cards between stages · Click Filter to filter · Map view with directions"
        badge={
          <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 text-[10.5px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
            {deals.length} Deals · {formatINR(deals.reduce((s, d) => s + Number(d.value || 0), 0))}
          </span>
        }
        actions={
          <>
            <button
              type="button"
              onClick={handleExport}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export
            </button>
            <button
              type="button"
              onClick={() => openCreate('Qualification')}
              className="h-8 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1 shadow-sm cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Create Deal
            </button>
          </>
        }
      />

      {/* Action Toolbar (matching Leads page) */}
      <CrmActionToolbar
        showFilter={showFilter}
        onToggleFilter={() => setShowFilter((p) => !p)}
        activeFilterCount={activeFilterCount}
        search={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search deal, account, contact, next step, city..."
        sortControl={
          <div className="inline-flex items-center gap-1">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
            <SearchableSelect
              value={sort}
              onChange={(e) => { setSort(e.target.value); setPage(1); }}
              className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="amount_desc">Amount: High to Low</option>
              <option value="amount_asc">Amount: Low to High</option>
              <option value="closing_asc">Closing Date: Soonest</option>
              <option value="name_asc">Deal Name: A–Z</option>
              <option value="name_desc">Deal Name: Z–A</option>
            </SearchableSelect>
          </div>
        }
        viewControls={
          <>
            <button
              type="button"
              onClick={() => setView('kanban')}
              title="Stage View (Kanban)"
              className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${view === 'kanban' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              <Columns3 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setView('list')}
              title="List View"
              className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${view === 'list' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setView('map')}
              title="Map View"
              className={`h-8 px-2 rounded-lg inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${view === 'map' ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              <MapPin className="h-3.5 w-3.5" />
            </button>
          </>
        }
        onRefresh={() => refetch()}
        isFetching={isFetching}
      />

      {/* Collapsible Horizontal Filter Panel (identical concept to Leads page!) */}
      {showFilter && (
        <CrmHorizontalFilterPanel
          title="Filter Deals by"
          systemFilters={SYSTEM_FILTERS}
          activeSystemFilter={activeSystemFilter}
          onToggleSystemFilter={(key) => { setActiveSystemFilter(key); setPage(1); }}
          fieldDefs={FIELD_FILTERS}
          filterQuery={filterQuery}
          onFilterQueryChange={setFilterQuery}
          enabledFields={enabledFields}
          onToggleField={(key, wasChecked) => {
            setEnabledFields((p) => ({ ...p, [key]: !wasChecked }));
            if (wasChecked) setFieldValues((p) => ({ ...p, [key]: '' }));
            setPage(1);
          }}
          fieldValues={fieldValues}
          renderFieldInput={renderFieldInput}
          hasActiveFilters={hasActiveFilters}
          onClearAll={resetFilters}
          onClose={() => setShowFilter(false)}
        />
      )}

      {/* Bulk Action Strip in List View */}
      {view === 'list' && selectedIds.length > 0 && (
        <div className="rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-3 py-2 flex items-center justify-between text-xs">
          <span className="font-bold text-blue-800 dark:text-blue-200">{selectedIds.length} deal(s) selected</span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={handleBulkArchive} className="h-7 px-3 rounded-lg bg-rose-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer">
              <Trash2 className="h-3 w-3" /> Archive
            </button>
            <button type="button" onClick={() => setSelectedIds([])} className="h-7 px-2.5 rounded-lg border border-blue-300 text-blue-700 dark:text-blue-200 font-semibold cursor-pointer">
              Clear
            </button>
          </div>
        </div>
      )}

      {/* MAIN CONTENT: STAGE VIEW (KANBAN) | LIST | MAP */}
      {view === 'map' ? (
        <CrmRecordsMapView
          entityLabel="Deal"
          records={deals.map((d) => ({
            id: d.id,
            name: d.title,
            subtitle: `${d.opp_no} · ${d.stage}`,
            addressLabel: 'Deal Location',
            address: d.address_line || [d.city, d.state, d.zip_code ? `Pin-${d.zip_code}` : ''].filter(Boolean).join(', '),
            infoRows: [
              { label: 'Deal Owner', value: d.owner_name || '—' },
              { label: 'Account', value: d.account_display_name || d.customer_name || '—' },
              { label: 'Contact', value: d.contact_display_name || d.contact_name || '—' },
              { label: 'Stage', value: `${d.stage} (${d.probability}%)` },
              { label: 'Amount', value: formatINR(d.value) },
              { label: 'Closing Date', value: formatDateShort(d.expected_close) },
            ],
            lat: d.latitude,
            lng: d.longitude,
            raw: d,
          }))}
          onSelect={(d) => openEdit(d)}
        />
      ) : view === 'kanban' ? (
        <div className="overflow-x-auto pb-3">
          <div className="flex items-stretch gap-2.5 min-h-[520px] w-max min-w-full">
            {visibleColumns.map((st) => {
              const isUnaccounted = st.key === '__unaccounted__';
              const cards = isUnaccounted
                ? unaccountedDeals
                : deals.filter((d) => String(d.stage || '').toLowerCase() === st.key.toLowerCase());
              const totalVal = cards.reduce((s, d) => s + Number(d.value || 0), 0);
              const isCollapsed = Boolean(collapsedStages[st.key]);

              if (isCollapsed) {
                return (
                  <button
                    key={st.key}
                    type="button"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      const dragged = deals.find((d) => d.id === dragId);
                      if (dragged) moveStage(dragged, st.key);
                      setDragId(null);
                    }}
                    onClick={() => setCollapsedStages((p) => ({ ...p, [st.key]: false }))}
                    title={`Expand ${st.label}`}
                    className="w-11 shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900 hover:bg-slate-200/70 dark:hover:bg-slate-800/90 flex flex-col items-center py-3 gap-2.5 cursor-pointer transition-colors"
                    style={{ borderTopWidth: '3px', borderTopColor: st.color }}
                  >
                    <span
                      className="text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                      style={{ writingMode: 'vertical-rl' }}
                    >
                      {st.label}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full bg-white dark:bg-slate-800 text-[10px] font-black text-slate-700 dark:text-slate-200 tabular-nums">
                      {cards.length}
                    </span>
                    {st.probability !== null && (
                      <span
                        className="text-[10px] font-semibold text-slate-500 whitespace-nowrap"
                        style={{ writingMode: 'vertical-rl' }}
                      >
                        {st.probability}% · {formatINR(totalVal)}
                      </span>
                    )}
                  </button>
                );
              }

              return (
                <div
                  key={st.key}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    const dragged = deals.find((d) => d.id === dragId);
                    if (dragged) moveStage(dragged, st.key);
                    setDragId(null);
                  }}
                  className="w-[248px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/70 flex flex-col overflow-hidden"
                >
                  {/* Stage Column Header */}
                  <div
                    className="px-3 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800"
                    style={{ borderTopWidth: '3px', borderTopColor: st.color }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-extrabold text-slate-800 dark:text-white truncate">{st.label}</span>
                        <span
                          className="px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white shrink-0 tabular-nums"
                          style={{ background: st.color }}
                        >
                          {cards.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCollapsedStages((p) => ({ ...p, [st.key]: true }))}
                        title={`Collapse ${st.label}`}
                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
                      >
                        <Minimize2 className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between mt-1 text-[11px]">
                      <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">{formatINR(totalVal)}</span>
                      {st.probability !== null && <span className="text-slate-500 font-semibold">{st.probability}%</span>}
                    </div>
                  </div>

                  {/* Cards */}
                  <div className="p-2 space-y-2 flex-1 overflow-y-auto">
                    {cards.map((d) => {
                      const hasPin = d.latitude !== null && d.latitude !== undefined && d.longitude !== null && d.longitude !== undefined;
                      return (
                        <div
                          key={d.id}
                          draggable
                          onDragStart={() => setDragId(d.id)}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 shadow-sm cursor-grab active:cursor-grabbing hover:border-blue-400 transition-all text-xs space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openEdit(d)}
                              className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 leading-snug text-left cursor-pointer"
                            >
                              {d.title}
                            </button>
                            <button
                              type="button"
                              onClick={() => setMetaTarget({ id: d.id, title: d.opp_no })}
                              title="Notes & Attachments"
                              className="text-slate-400 hover:text-indigo-600 shrink-0 cursor-pointer"
                            >
                              <Paperclip className="h-3 w-3" />
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">{d.stage}</p>
                          <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400 truncate">
                            {d.account_display_name || d.customer_name || '—'}
                          </p>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">{d.owner_name || '—'}</p>
                          {(d.contact_display_name || d.contact_name) && (
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                              {d.contact_display_name || d.contact_name}
                            </p>
                          )}
                          <div className="pt-1.5 mt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div>
                              <p className="font-black text-slate-900 dark:text-white tabular-nums">{formatINR(d.value)}</p>
                              <p className="text-[10px] text-slate-400">{formatDateShort(d.expected_close)}</p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {hasPin && <MapPin className="h-3.5 w-3.5 text-rose-500" title={d.city || 'Pinned'} />}
                              <span
                                className="h-2.5 w-2.5 rounded-sm"
                                style={{ background: st.color }}
                                title={`${d.probability}%`}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {cards.length === 0 && (
                      <div className="py-10 text-center space-y-2">
                        <p className="text-[11px] text-slate-400">No Deals found.</p>
                      </div>
                    )}
                  </div>

                  {/* Quick Create in column */}
                  {!isUnaccounted && (
                    <button
                      type="button"
                      onClick={() => openCreate(st.key)}
                      className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/90 hover:bg-blue-50 dark:hover:bg-slate-800 text-[11px] font-bold text-blue-600 dark:text-blue-400 inline-flex items-center justify-between cursor-pointer"
                    >
                      <span>Create Deal</span>
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="w-10 px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      checked={pageRows.length > 0 && selectedIds.length === pageRows.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? pageRows.map((r) => r.id) : [])}
                      className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                    />
                  </th>
                  <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Deal #</th>
                  <th className="px-3 py-2.5 text-left font-bold">Deal Name</th>
                  <th className="px-3 py-2.5 text-left font-bold">Account Name</th>
                  <th className="px-3 py-2.5 text-left font-bold">Contact Name</th>
                  <th className="px-3 py-2.5 text-left font-bold">Stage</th>
                  <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Amount</th>
                  <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Prob %</th>
                  <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Expected Rev.</th>
                  <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Closing Date</th>
                  <th className="px-3 py-2.5 text-left font-bold">Location</th>
                  <th className="px-3 py-2.5 text-left font-bold">Deal Owner</th>
                  <th className="px-3 py-2.5 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {isLoading ? (
                  <tr><td colSpan={13} className="py-12 text-center text-slate-400">Loading deals...</td></tr>
                ) : pageRows.length === 0 ? (
                  <tr><td colSpan={13} className="py-12 text-center text-slate-400">No deals found.</td></tr>
                ) : (
                  pageRows.map((d) => {
                    const textLoc = d.address_line || [d.city, d.state].filter(Boolean).join(', ');
                    const hasPin = d.latitude !== null && d.latitude !== undefined && d.longitude !== null && d.longitude !== undefined;
                    return (
                      <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(d.id)}
                            onChange={() => setSelectedIds((p) => (p.includes(d.id) ? p.filter((x) => x !== d.id) : [...p, d.id]))}
                            className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-indigo-600 whitespace-nowrap">{d.opp_no}</td>
                        <td className="px-3 py-2.5">
                          <button type="button" onClick={() => openEdit(d)} className="font-bold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer">
                            {d.title}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 dark:text-slate-200">{d.account_display_name || d.customer_name || '—'}</td>
                        <td className="px-3 py-2.5 text-slate-500">{d.contact_display_name || d.contact_name || '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap"><CrmStatusBadge status={d.stage} /></td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums">{formatINR(d.value)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{d.probability}%</td>
                        <td className="px-3 py-2.5 text-right text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">{formatINR(d.weighted_value)}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-500">{formatDateShort(d.expected_close)}</td>
                        <td className="px-3 py-2.5">
                          {textLoc ? (
                            <button type="button" onClick={() => openEdit(d)} className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[160px] cursor-pointer">
                              <MapPin className={`h-3.5 w-3.5 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                              <span className="truncate">{textLoc}</span>
                            </button>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">{d.owner_name || '—'}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => openEdit(d)} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                              <Edit3 className="h-3 w-3" /> Edit
                            </button>
                            {d.customer_id && (
                              <button type="button" onClick={() => navigate(`/crm/enquiries?oppId=${d.id}&customerId=${d.customer_id}`)} className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10.5px] font-bold cursor-pointer">
                                Enquiry
                              </button>
                            )}
                            <button type="button" onClick={() => setMetaTarget({ id: d.id, title: d.opp_no })} className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer">
                              <Paperclip className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <CrmPaginationBar
            total={deals.length}
            pageSize={pageSize}
            onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
            safePage={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
            ChevronLeftIcon={ChevronLeft}
            ChevronRightIcon={ChevronRight}
          />
        </div>
      )}

      {/* CREATE / EDIT DEAL MODAL (matching Zoho Create Deal screenshot) */}
      {showModal && (
        <CrmModal
          title={form.id ? 'Edit Deal' : 'Create Deal'}
          subtitle={form.id ? 'Update Deal Information, stage, probability, or map location' : 'Deal Information · Auto-calculates Expected Revenue'}
          onClose={() => setShowModal(false)}
          maxWidth="max-w-4xl"
        >
          <div className="space-y-5 text-xs">
            {/* Deal Information */}
            <div className="space-y-3">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                Deal Information
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                {/* Left Column */}
                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Deal Owner</span>
                  <div className="sm:col-span-2">
                    <SearchableSelect
                      value={form.ownerId}
                      onChange={(e) => setForm((p) => ({ ...p, ownerId: e.target.value }))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">-None-</option>
                      {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </SearchableSelect>
                  </div>
                </label>

                {/* Right Column */}
                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Amount</span>
                  <div className="sm:col-span-2 relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.amount}
                      onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
                      placeholder="0.00"
                      className="w-full h-9 pl-7 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                </label>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Deal Name <span className="text-rose-500">*</span></span>
                  <div className="sm:col-span-2">
                    <input
                      value={form.title}
                      onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                      placeholder="e.g. Bulk Ice Cream Mould Order"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 border-l-2 border-l-rose-500 bg-white dark:bg-slate-950"
                    />
                  </div>
                </label>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Closing Date <span className="text-rose-500">*</span></span>
                  <div className="sm:col-span-2">
                    <input
                      type="date"
                      value={form.expectedClose}
                      onChange={(e) => setForm((p) => ({ ...p, expectedClose: e.target.value }))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 border-l-2 border-l-rose-500 bg-white dark:bg-slate-950"
                    />
                  </div>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Account Name <span className="text-rose-500">*</span></span>
                  <div className="sm:col-span-2 flex items-center gap-1">
                    <input
                      value={form.accountName}
                      onChange={(e) => setForm((p) => ({ ...p, accountName: e.target.value }))}
                      onClick={() => !form.accountName && setShowAccountPicker(true)}
                      placeholder="Select or type Account..."
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 border-l-2 border-l-rose-500 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccountPicker(true)}
                      title="Choose Account"
                      className="h-9 w-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 cursor-pointer shrink-0"
                    >
                      <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    </button>
                  </div>
                </div>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Stage <span className="text-rose-500">*</span></span>
                  <div className="sm:col-span-2">
                    <SearchableSelect
                      value={form.stage}
                      onChange={(e) => {
                        const next = e.target.value;
                        const found = DEAL_STAGES.find((s) => s.key === next);
                        setForm((p) => ({
                          ...p,
                          stage: next,
                          probability: found ? found.probability : p.probability,
                        }));
                      }}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 border-l-2 border-l-rose-500 bg-white dark:bg-slate-950"
                    >
                      {DEAL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </SearchableSelect>
                  </div>
                </label>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Type</span>
                  <div className="sm:col-span-2">
                    <SearchableSelect
                      value={form.dealType}
                      onChange={(e) => setForm((p) => ({ ...p, dealType: e.target.value }))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {DEAL_TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                    </SearchableSelect>
                  </div>
                </label>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Probability (%)</span>
                  <div className="sm:col-span-2">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={form.probability}
                      onChange={(e) => setForm((p) => ({ ...p, probability: e.target.value }))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                </label>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Next Step</span>
                  <div className="sm:col-span-2">
                    <input
                      value={form.nextStep}
                      onChange={(e) => setForm((p) => ({ ...p, nextStep: e.target.value }))}
                      placeholder="e.g. Send revised quotation"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Expected Revenue</span>
                  <div className="sm:col-span-2 relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                    <input
                      type="text"
                      readOnly
                      value={expectedRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      className="w-full h-9 pl-7 pr-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 font-bold tabular-nums cursor-not-allowed"
                    />
                    <Lock className="h-3.5 w-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Lead Source</span>
                  <div className="sm:col-span-2">
                    <SearchableSelect
                      value={form.leadSource}
                      onChange={(e) => setForm((p) => ({ ...p, leadSource: e.target.value }))}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="-None-">-None-</option>
                      {leadSourceOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                    </SearchableSelect>
                  </div>
                </label>

                <label className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Campaign Source</span>
                  <div className="sm:col-span-2">
                    <input
                      value={form.campaignSource}
                      onChange={(e) => setForm((p) => ({ ...p, campaignSource: e.target.value }))}
                      placeholder="e.g. Trade Expo 2026"
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 sm:items-center gap-1.5">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Contact Name</span>
                  <div className="sm:col-span-2 flex items-center gap-1">
                    <input
                      value={form.contactName}
                      onChange={(e) => setForm((p) => ({ ...p, contactName: e.target.value }))}
                      placeholder="Select or type Contact..."
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => setShowContactPicker(true)}
                      title="Choose Contact"
                      className="h-9 w-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <UserRound className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Location Information (for Map View) */}
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                Location Information (Map View)
              </h4>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={form.addressLine}
                  onChange={(e) => setForm((p) => ({ ...p, addressLine: e.target.value }))}
                  onClick={() => !form.addressLine && setShowMapPicker(true)}
                  placeholder="Enter Location or click Locate on Map..."
                  className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="h-9 px-3.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-blue-100"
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

            {/* Description Information */}
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                Description Information
              </h4>
              <label className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-start">
                <span className="font-semibold text-slate-600 dark:text-slate-300 sm:pt-2">Description</span>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Enter deal notes, scope, specifications, or next actions..."
                  className="sm:col-span-5 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </label>
            </div>
          </div>

          <div className="mt-5 pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setShowModal(false)} className="h-9 px-4 rounded-lg border border-slate-300 dark:border-slate-700 font-bold cursor-pointer">
              Cancel
            </button>
            {!form.id && (
              <button
                type="button"
                onClick={() => saveDeal.mutate({ saveAndNew: true })}
                disabled={saveDeal.isPending}
                className="h-9 px-4 rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold cursor-pointer disabled:opacity-60"
              >
                Save and New
              </button>
            )}
            <button
              type="button"
              onClick={() => saveDeal.mutate({ saveAndNew: false })}
              disabled={saveDeal.isPending}
              className="h-9 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-60"
            >
              {saveDeal.isPending ? 'Saving...' : 'Save'}
            </button>
          </div>
        </CrmModal>
      )}

      {showAccountPicker && (
        <ChooseAccountModal
          selectedAccountId={form.accountId}
          erpCustomers={bootstrap?.customers || []}
          onNewAccount={() => {
            setShowAccountPicker(false);
            setShowModal(false);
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

      {metaTarget && (
        <CrmNotesAttachmentsModal
          entityType="Opportunity"
          entityId={metaTarget.id}
          title={metaTarget.title}
          onClose={() => setMetaTarget(null)}
        />
      )}
    </div>
  );
}
