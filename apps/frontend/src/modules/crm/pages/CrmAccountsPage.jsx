import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Filter,
  LayoutGrid,
  List,
  MapPin,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { CrmNotesAttachmentsModal, CrmStatusBadge } from '../components/CrmShared';
import {
  ACCOUNT_OWNERSHIP_OPTIONS,
  ACCOUNT_RATING_OPTIONS,
  ACCOUNT_TYPE_OPTIONS,
  DEFAULT_INDUSTRIES,
  mergeUniqueOptions,
  resolveMediaUrl,
} from '../utils/crmOptions';
import {
  CrmLocationPickerModal,
  CrmRecordsMapView,
} from '../components/CrmLocationPickerModal';
import { exportRowsToExcel, formatINR } from '../utils/crmUtils';

const SYSTEM_FILTERS = [
  { key: 'linked_erp', label: 'Linked ERP Customers' },
  { key: 'has_parent', label: 'Has Parent Account' },
  { key: 'has_website', label: 'Has Website' },
  { key: 'has_phone', label: 'Has Phone' },
  { key: 'with_pin', label: 'Pinned on Map' },
  { key: 'open_opps', label: 'With Open Opportunities' },
];

const FIELD_FILTERS = [
  { key: 'accountName', label: 'Account Name', type: 'text' },
  { key: 'accountNumber', label: 'Account Number', type: 'text' },
  { key: 'ownerId', label: 'Account Owner', type: 'owner' },
  { key: 'accountSite', label: 'Account Site', type: 'text' },
  { key: 'accountType', label: 'Account Type', type: 'accountType' },
  { key: 'industry', label: 'Industry', type: 'industry' },
  { key: 'ownership', label: 'Ownership', type: 'ownership' },
  { key: 'rating', label: 'Rating', type: 'rating' },
  { key: 'phone', label: 'Phone', type: 'text' },
  { key: 'website', label: 'Website', type: 'text' },
  { key: 'tickerSymbol', label: 'Ticker Symbol', type: 'text' },
  { key: 'sicCode', label: 'SIC Code', type: 'text' },
  { key: 'billingCity', label: 'Billing City', type: 'text' },
  { key: 'billingState', label: 'Billing State', type: 'text' },
  { key: 'billingCountry', label: 'Billing Country', type: 'text' },
];

const normalizeUrl = (url) => {
  if (!url) return '';
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
};

export default function CrmAccountsPage({ bootstrap }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [showFilter, setShowFilter] = useState(true);
  const [filterQuery, setFilterQuery] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'tile' | 'table' | 'map'
  const [showViewMenu, setShowViewMenu] = useState(false);
  const [activeSystemFilter, setActiveSystemFilter] = useState('');
  const [enabledFields, setEnabledFields] = useState({});
  const [fieldValues, setFieldValues] = useState({});
  const [selectedIds, setSelectedIds] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [metaTarget, setMetaTarget] = useState(null);
  const [mapPreview, setMapPreview] = useState(null);

  const industryOptions = mergeUniqueOptions(
    DEFAULT_INDUSTRIES.filter((s) => s !== '-None-'),
    bootstrap?.settings?.dropdowns?.industries || []
  );
  const typeOptions = ACCOUNT_TYPE_OPTIONS.filter((s) => s !== '-None-');
  const ownershipOptions = ACCOUNT_OWNERSHIP_OPTIONS.filter((s) => s !== '-None-');
  const ratingOptions = ACCOUNT_RATING_OPTIONS.filter((s) => s !== '-None-');

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    Object.entries(enabledFields).forEach(([k, on]) => {
      if (on && fieldValues[k]) p[k] = fieldValues[k];
    });
    return p;
  }, [sort, search, activeSystemFilter, enabledFields, fieldValues]);

  const { data: accounts = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-accounts', queryParams],
    queryFn: async () => (await api.get('/crm/accounts', { params: queryParams })).data,
  });

  const syncErpMutation = useMutation({
    mutationFn: async () => (await api.post('/crm/accounts/sync-erp-customers')).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-accounts'] });
      qc.invalidateQueries({ queryKey: ['crm-accounts-lookup'] });
      Swal.fire({
        icon: 'success',
        title: 'ERP Customers Synced',
        text: `Imported ${res.synced} new account(s); ${res.skipped} already linked (of ${res.totalErpCustomers} live customers).`,
        confirmButtonColor: '#2563eb',
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Sync Failed', text: err.response?.data?.message || err.message }),
  });

  const totalPages = Math.max(1, Math.ceil(accounts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = accounts.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive ${selectedIds.length} account(s)?`,
      text: 'Accounts are soft-deleted safely without affecting ERP customer ledgers.',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await Promise.all(selectedIds.map((aid) => api.delete(`/crm/accounts/${aid}`)));
    setSelectedIds([]);
    qc.invalidateQueries({ queryKey: ['crm-accounts'] });
  };

  const handleExport = (targetRows = accounts) => {
    const data = targetRows.map((r) => ({
      'Account #': r.account_no,
      'Account Name': r.account_name,
      'Account Number': r.account_number || '',
      'Account Site': r.account_site || '',
      'Parent Account': r.parent_account_name || '',
      'Account Type': r.account_type || '',
      Industry: r.industry || '',
      Rating: r.rating || '',
      Ownership: r.ownership || '',
      'Annual Revenue': r.annual_revenue ?? '',
      Employees: r.employees ?? '',
      'SIC Code': r.sic_code || '',
      'Ticker Symbol': r.ticker_symbol || '',
      Phone: r.phone || '',
      Fax: r.fax || '',
      Website: r.website || '',
      'Billing Address': r.billing_address || '',
      'Billing City': r.billing_city || '',
      'Billing State': r.billing_state || '',
      'Shipping Address': r.shipping_address || '',
      'Account Owner': r.owner_name || '',
    }));
    exportRowsToExcel(data, 'Accounts', 'crm-accounts.xlsx');
  };

  const toggleAllPage = (checked) => setSelectedIds(checked ? pageRows.map((r) => r.id) : []);
  const toggleOne = (id) => setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const filteredFieldDefs = FIELD_FILTERS.filter((f) => f.label.toLowerCase().includes(filterQuery.trim().toLowerCase()));
  const filteredSystemDefs = SYSTEM_FILTERS.filter((f) => f.label.toLowerCase().includes(filterQuery.trim().toLowerCase()));

  const hasActiveFilters = Boolean(
    search.trim() ||
    activeSystemFilter ||
    Object.entries(enabledFields).some(([k, v]) => v && fieldValues[k])
  );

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
    const cls = 'mt-1.5 w-full h-8 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs';
    if (def.type === 'owner') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any owner</option>{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>;
    }
    if (def.type === 'accountType') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any type</option>{typeOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'industry') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any industry</option>{industryOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'ownership') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any ownership</option>{ownershipOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'rating') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any rating</option>{ratingOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    return <input type="text" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Contains..." className={cls} />;
  };

  const erpCustCount = bootstrap?.customers?.length || 0;

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      {/* Top View Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="px-3 py-1 rounded-md bg-slate-200/80 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100">
            All Accounts
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <X className="h-3 w-3" /> Clear filters
            </button>
          )}
        </div>
        <span className="text-[11px] text-slate-400 hidden sm:inline">
          Click any account name to edit or sync live ERP customers
        </span>
      </div>

      {/* Zoho-style Toolbar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilter((p) => !p)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-semibold cursor-pointer ${
              showFilter
                ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
            }`}
          >
            <Filter className="h-3.5 w-3.5" /> Filter
          </button>

          <div className="relative inline-flex items-center">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-8 pl-7 pr-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="name_asc">Account Name A–Z</option>
              <option value="name_desc">Account Name Z–A</option>
              <option value="owner_asc">Owner A–Z</option>
              <option value="revenue_desc">Revenue High–Low</option>
            </select>
          </div>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

          <div className="relative flex items-center gap-1">
            {[
              { id: 'list', label: 'Custom List View', Icon: List },
              { id: 'tile', label: 'Tile View', Icon: LayoutGrid },
              { id: 'table', label: 'Table View', Icon: Table2 },
              { id: 'map', label: 'Map View', Icon: MapPin },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                title={label}
                onClick={() => setViewMode(id)}
                className={`h-8 w-8 rounded-md flex items-center justify-center cursor-pointer ${
                  viewMode === id
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowViewMenu((p) => !p)}
              className="h-8 px-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {showViewMenu && (
              <div
                onMouseLeave={() => setShowViewMenu(false)}
                className="absolute left-0 top-full mt-1 z-30 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1"
              >
                {[
                  { id: 'list', label: 'Custom List View', Icon: List },
                  { id: 'tile', label: 'Tile View', Icon: LayoutGrid },
                  { id: 'table', label: 'Table View', Icon: Table2 },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => { setViewMode(id); setShowViewMenu(false); }}
                    className={`w-full px-3 py-2 text-left text-xs font-medium inline-flex items-center gap-2 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer ${
                      viewMode === id ? 'bg-blue-50/70 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300' : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" /> {label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => refetch()}
              title="Refresh accounts"
              className="h-8 w-8 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {erpCustCount > 0 && (
            <button
              type="button"
              disabled={syncErpMutation.isPending}
              onClick={() => syncErpMutation.mutate()}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncErpMutation.isPending ? 'animate-spin' : ''}`} />
              Sync ERP Customers ({erpCustCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => handleExport(selectedIds.length ? accounts.filter((a) => selectedIds.includes(a.id)) : accounts)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-blue-600" /> Export
          </button>
          <button
            type="button"
            onClick={() => navigate('/crm/accounts/create')}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Create Account
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showFilter && (
          <aside className="w-full lg:w-60 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-4 lg:sticky lg:top-2 max-h-[78vh] overflow-y-auto shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Filter Accounts by</h3>
                <button type="button" onClick={() => setShowFilter(false)} className="lg:hidden p-1 text-slate-400">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search accounts..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">System Defined Filters</p>
              <div className="space-y-1">
                {filteredSystemDefs.map((sf) => {
                  const active = activeSystemFilter === sf.key;
                  return (
                    <label key={sf.key} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer py-0.5 hover:text-blue-600">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => { setActiveSystemFilter(active ? '' : sf.key); setPage(1); }}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                      />
                      <span className="truncate">{sf.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Filter By Fields</p>
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Find filter field..."
                className="w-full h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
              />
              <div className="space-y-1.5 pt-1">
                {filteredFieldDefs.map((def) => {
                  const checked = Boolean(enabledFields[def.key]);
                  return (
                    <div key={def.key}>
                      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer py-0.5 hover:text-blue-600">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setEnabledFields((p) => ({ ...p, [def.key]: !p[def.key] }));
                            if (checked) setFieldValues((p) => ({ ...p, [def.key]: '' }));
                          }}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                        />
                        <span className="truncate">{def.label}</span>
                      </label>
                      {checked && renderFieldInput(def)}
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        )}

        <div className="flex-1 min-w-0 w-full space-y-2">
          {selectedIds.length > 0 && (
            <div className="rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-blue-800 dark:text-blue-200">{selectedIds.length} account(s) selected</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport(accounts.filter((a) => selectedIds.includes(a.id)))}
                  className="h-7 px-2.5 rounded bg-white dark:bg-slate-900 border border-blue-200 text-blue-700 font-semibold cursor-pointer"
                >
                  Export Selected
                </button>
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="h-7 px-2.5 rounded bg-rose-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" /> Archive
                </button>
                <button type="button" onClick={() => setSelectedIds([])} className="text-slate-500 hover:underline cursor-pointer">
                  Clear
                </button>
              </div>
            </div>
          )}

          {viewMode === 'map' ? (
            <CrmRecordsMapView
              entityLabel="Account"
              records={accounts.map((a) => ({
                id: a.id,
                name: a.account_name,
                subtitle: [a.account_type, a.industry].filter(Boolean).join(' · '),
                address: a.billing_address || [a.billing_city, a.billing_state].filter(Boolean).join(', '),
                lat: a.billing_lat ?? a.shipping_lat,
                lng: a.billing_lng ?? a.shipping_lng,
                raw: a,
              }))}
              onSelect={(a) => navigate(`/crm/accounts/${a.id}/edit`)}
            />
          ) : viewMode === 'tile' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {isLoading ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400">Loading accounts...</div>
              ) : pageRows.length === 0 ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2">
                  <p>No accounts yet. Create one or sync live ERP customers.</p>
                </div>
              ) : (
                pageRows.map((r) => {
                  const logo = resolveMediaUrl(r.account_image);
                  const addrText = r.billing_address || [r.billing_city, r.billing_state].filter(Boolean).join(', ');
                  return (
                    <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-xs hover:border-blue-300">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="h-10 w-10 rounded-lg bg-blue-50 dark:bg-blue-950/60 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-blue-700 dark:text-blue-300">
                          {logo ? <img src={logo} alt={r.account_name} className="w-full h-full object-cover" /> : (r.account_name || 'A').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => navigate(`/crm/accounts/${r.id}/edit`)}
                            className="font-bold text-sm text-blue-600 dark:text-blue-400 hover:underline truncate block cursor-pointer"
                          >
                            {r.account_name}
                          </button>
                          <p className="text-[11px] text-slate-500 truncate">{r.account_type || r.industry || r.account_number || r.account_no}</p>
                        </div>
                        {r.rating && <CrmStatusBadge status={r.rating} />}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                        {r.phone && (
                          <p className="inline-flex items-center gap-1"><Phone className="h-3 w-3 text-slate-400" /> {r.phone}</p>
                        )}
                        {r.website && (
                          <a href={normalizeUrl(r.website)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline truncate flex items-center gap-1">
                            <ExternalLink className="h-3 w-3 shrink-0" /> <span className="truncate">{r.website}</span>
                          </a>
                        )}
                        {addrText && (
                          <button
                            type="button"
                            onClick={() => setMapPreview({
                              title: `Locate on Map — ${r.account_name}`,
                              formattedAddress: addrText,
                              lat: r.billing_lat,
                              lng: r.billing_lng,
                            })}
                            className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline truncate max-w-full cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-rose-500 shrink-0" /> <span className="truncate">{addrText}</span>
                          </button>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                        {r.customer_id ? (
                          <Link to={`/crm/customers/${r.customer_id}`} className="text-emerald-600 font-semibold hover:underline">
                            Customer 360°
                          </Link>
                        ) : <span />}
                        <span>{r.owner_name || '—'}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className={`w-full ${viewMode === 'table' ? 'text-[11px]' : 'text-xs'}`}>
                  <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="w-9 px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={pageRows.length > 0 && selectedIds.length === pageRows.length}
                          onChange={(e) => toggleAllPage(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                        />
                      </th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Account Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Phone</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Website</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Account Owner</th>
                      {viewMode === 'table' && (
                        <>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Account #</th>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Type</th>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Industry</th>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Rating</th>
                          <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Annual Revenue</th>
                        </>
                      )}
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {isLoading ? (
                      <tr><td colSpan={11} className="px-4 py-12 text-center text-slate-400">Loading accounts...</td></tr>
                    ) : pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-4 py-12 text-center text-slate-400">
                          <p>No CRM accounts yet.</p>
                          <div className="mt-3 flex items-center justify-center gap-2">
                            {erpCustCount > 0 && (
                              <button
                                type="button"
                                onClick={() => syncErpMutation.mutate()}
                                className="h-8 px-3 rounded-md bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Import Live ERP Customers ({erpCustCount})
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => navigate('/crm/accounts/create')}
                              className="h-8 px-3 rounded-md bg-blue-600 text-white text-xs font-bold cursor-pointer"
                            >
                              Create Account
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((r) => {
                        const addrText = r.billing_address || [r.billing_city, r.billing_state].filter(Boolean).join(', ');
                        const hasPin = r.billing_lat !== null && r.billing_lat !== undefined && r.billing_lng !== null && r.billing_lng !== undefined;
                        return (
                          <tr key={r.id} className="hover:bg-blue-50/40 dark:hover:bg-slate-800/50 transition-colors">
                            <td className="px-3 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(r.id)}
                                onChange={() => toggleOne(r.id)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                              />
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/accounts/${r.id}/edit`)}
                                  className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {r.account_name}
                                </button>
                                {r.customer_id && (
                                  <Link
                                    to={`/crm/customers/${r.customer_id}`}
                                    className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold hover:bg-emerald-100"
                                    title="Open ERP Customer 360°"
                                  >
                                    360°
                                  </Link>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {r.phone ? (
                                <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1.5 hover:text-blue-600">
                                  <span>{r.phone}</span>
                                  <Phone className="h-3 w-3 text-slate-400" />
                                </a>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap max-w-[240px] truncate">
                              {r.website ? (
                                <a
                                  href={normalizeUrl(r.website)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                                >
                                  <span className="truncate">{r.website}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {r.owner_name || '—'}
                            </td>
                            {viewMode === 'table' && (
                              <>
                                <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-500">{r.account_number || r.account_no}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap">{r.account_type || '—'}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap">{r.industry || '—'}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap">{r.rating ? <CrmStatusBadge status={r.rating} /> : '—'}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap text-right font-semibold tabular-nums">{r.annual_revenue ? formatINR(r.annual_revenue) : '—'}</td>
                              </>
                            )}
                            <td className="px-3 py-2.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1">
                                {(addrText || hasPin) && (
                                  <button
                                    type="button"
                                    onClick={() => setMapPreview({
                                      title: `Locate on Map — ${r.account_name}`,
                                      formattedAddress: addrText || `${r.billing_lat}, ${r.billing_lng}`,
                                      lat: r.billing_lat,
                                      lng: r.billing_lng,
                                    })}
                                    className="p-1 rounded hover:bg-blue-50 cursor-pointer"
                                    title="Locate on map"
                                  >
                                    <MapPin className={`h-3.5 w-3.5 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/accounts/${r.id}/edit`)}
                                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMetaTarget({ type: 'Account', id: r.id, title: r.account_no })}
                                  className="p-1 rounded text-slate-400 hover:text-blue-600 cursor-pointer"
                                  title="Notes & Attachments"
                                >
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

              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-3">
                  <span>Total Records <strong className="text-slate-900 dark:text-white">{accounts.length}</strong></span>
                  <select
                    value={pageSize}
                    onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                    className="h-7 px-2 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                  >
                    {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-semibold">
                    {accounts.length === 0 ? '0 to 0' : `${(safePage - 1) * pageSize + 1} to ${Math.min(accounts.length, safePage * pageSize)}`}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {mapPreview && (
        <CrmLocationPickerModal
          title={mapPreview.title}
          initialValue={mapPreview}
          readOnly
          onClose={() => setMapPreview(null)}
        />
      )}

      {metaTarget && (
        <CrmNotesAttachmentsModal entityType={metaTarget.type} entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />
      )}
    </div>
  );
}
