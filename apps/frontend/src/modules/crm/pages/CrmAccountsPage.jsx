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
  LayoutGrid,
  List,
  MapPin,
  Paperclip,
  Phone,
  Plus,
  RefreshCw,
  Table2,
  Trash2,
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
import SearchableSelect from '@/components/ui/SearchableSelect';
import {
  CrmActionToolbar,
  CrmHorizontalFilterPanel,
  CrmPageHeaderBar,
  CrmPaginationBar,
} from '../components/CrmCollapsibleFilterLayout';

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

  const [showFilter, setShowFilter] = useState(false);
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

  const activeFieldFilterCount = Object.entries(enabledFields).filter(([k, on]) => on && fieldValues[k]).length;
  const activeFilterCount = (activeSystemFilter ? 1 : 0) + activeFieldFilterCount;
  const hasActiveFilters = Boolean(search.trim() || activeFilterCount > 0);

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
    if (def.type === 'owner') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any owner</option>{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SearchableSelect>;
    }
    if (def.type === 'accountType') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any type</option>{typeOptions.map((o) => <option key={o} value={o}>{o}</option>)}</SearchableSelect>;
    }
    if (def.type === 'industry') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any industry</option>{industryOptions.map((o) => <option key={o} value={o}>{o}</option>)}</SearchableSelect>;
    }
    if (def.type === 'ownership') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any ownership</option>{ownershipOptions.map((o) => <option key={o} value={o}>{o}</option>)}</SearchableSelect>;
    }
    if (def.type === 'rating') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any rating</option>{ratingOptions.map((o) => <option key={o} value={o}>{o}</option>)}</SearchableSelect>;
    }
    return <input type="text" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Contains..." className={cls} />;
  };

  const erpCustCount = bootstrap?.customers?.length || 0;

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <CrmPageHeaderBar
        title="All Accounts"
        subtitle="Click any row to open Overview & Timeline · Hover truncated text to view full details"
        actions={
          <>
            {erpCustCount > 0 && (
              <button
                type="button"
                disabled={syncErpMutation.isPending}
                onClick={() => syncErpMutation.mutate()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncErpMutation.isPending ? 'animate-spin' : ''}`} />
                Sync ERP Customers ({erpCustCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => handleExport(selectedIds.length ? accounts.filter((a) => selectedIds.includes(a.id)) : accounts)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" /> Export
            </button>
            <button
              type="button"
              onClick={() => navigate('/crm/accounts/create')}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Create Account
            </button>
          </>
        }
      />

      <CrmActionToolbar
        showFilter={showFilter}
        onToggleFilter={() => setShowFilter((p) => !p)}
        activeFilterCount={activeFilterCount}
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        searchPlaceholder="Search accounts..."
        onRefresh={() => refetch()}
        isFetching={isFetching}
        sortControl={
          <div className="relative inline-flex items-center">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none z-10" />
            <SearchableSelect
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-8 pl-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="name_asc">Account Name A–Z</option>
              <option value="name_desc">Account Name Z–A</option>
              <option value="owner_asc">Owner A–Z</option>
              <option value="revenue_desc">Revenue High–Low</option>
            </SearchableSelect>
          </div>
        }
        viewControls={
          <div className="relative flex items-center gap-0.5">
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
                className={`h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer ${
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
              className="h-8 px-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {showViewMenu && (
              <div
                onMouseLeave={() => setShowViewMenu(false)}
                className="absolute right-0 top-full mt-1 z-30 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1"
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
          </div>
        }
      />

      {showFilter && (
        <CrmHorizontalFilterPanel
          title="Filter Accounts by"
          systemFilters={SYSTEM_FILTERS}
          activeSystemFilter={activeSystemFilter}
          onToggleSystemFilter={(next) => { setActiveSystemFilter(next); setPage(1); }}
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

      {/* Full-Width Content */}
      <div className="w-full space-y-2">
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
              records={accounts.map((a) => {
                const useBilling = a.billing_lat !== null && a.billing_lat !== undefined && a.billing_lng !== null && a.billing_lng !== undefined;
                return {
                  id: a.id,
                  name: a.account_name,
                  avatar: resolveMediaUrl(a.account_image),
                  subtitle: [a.account_type, a.industry].filter(Boolean).join(' · '),
                  addressLabel: useBilling ? 'Billing Address' : 'Shipping Address',
                  address: useBilling
                    ? (a.billing_address || [a.billing_street, a.billing_city, a.billing_state, a.billing_zip ? `Pin-${a.billing_zip}` : ''].filter(Boolean).join(', '))
                    : (a.shipping_address || [a.shipping_street, a.shipping_city, a.shipping_state, a.shipping_zip ? `Pin-${a.shipping_zip}` : ''].filter(Boolean).join(', ')),
                  infoRows: [
                    { label: 'Account Owner', value: a.owner_name || '—' },
                    { label: 'Account Type', value: a.account_type || '—' },
                    { label: 'Industry', value: a.industry || '—' },
                    { label: 'Phone', value: a.phone || '—' },
                    { label: 'Website', value: a.website || '—' },
                  ],
                  lat: useBilling ? a.billing_lat : a.shipping_lat,
                  lng: useBilling ? a.billing_lng : a.shipping_lng,
                  raw: a,
                };
              })}
              onSelect={(a) => navigate(`/crm/accounts/${a.id}`)}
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
                    <div
                      key={r.id}
                      onClick={() => navigate(`/crm/accounts/${r.id}`)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 shadow-sm hover:border-blue-400 hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <div className="h-9 w-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-bold text-blue-700 dark:text-blue-300">
                          {logo ? <img src={logo} alt={r.account_name} className="w-full h-full object-cover" /> : (r.account_name || 'A').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p title={r.account_name} className="font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                            {r.account_name}
                          </p>
                          <p title={r.account_type || r.industry || r.account_number || r.account_no} className="text-[10.5px] text-slate-500 truncate">{r.account_type || r.industry || r.account_number || r.account_no}</p>
                        </div>
                        {r.rating && <CrmStatusBadge status={r.rating} />}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                        {r.phone && (
                          <p title={r.phone} className="inline-flex items-center gap-1 truncate max-w-full"><Phone className="h-3 w-3 text-slate-400 shrink-0" /> {r.phone}</p>
                        )}
                        {r.website && (
                          <a
                            href={normalizeUrl(r.website)}
                            target="_blank"
                            rel="noreferrer"
                            title={r.website}
                            onClick={(e) => e.stopPropagation()}
                            className="text-blue-600 hover:underline truncate flex items-center gap-1"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" /> <span className="truncate">{r.website}</span>
                          </a>
                        )}
                        {addrText && (
                          <button
                            type="button"
                            title={addrText}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMapPreview({
                                title: `Locate on Map — ${r.account_name}`,
                                formattedAddress: addrText,
                                lat: r.billing_lat,
                                lng: r.billing_lng,
                              });
                            }}
                            className="flex items-center gap-1 text-[10.5px] text-blue-600 hover:underline truncate max-w-full cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-rose-500 shrink-0" /> <span className="truncate">{addrText}</span>
                          </button>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-400">
                        {r.customer_id ? (
                          <Link
                            to={`/crm/customers/${r.customer_id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-emerald-600 font-semibold hover:underline"
                          >
                            Customer 360°
                          </Link>
                        ) : <span />}
                        <span title={r.owner_name || ''} className="truncate max-w-[120px]">{r.owner_name || '—'}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden w-full">
              <div className="w-full overflow-hidden">
                <table className={`w-full table-fixed ${viewMode === 'table' ? 'text-[10px]' : 'text-[11px]'}`}>
                  <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase tracking-wide">
                    <tr>
                      <th className="w-[3%] px-1 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={pageRows.length > 0 && selectedIds.length === pageRows.length}
                          onChange={(e) => toggleAllPage(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                        />
                      </th>
                      <th className={`${viewMode === 'table' ? 'w-[16%]' : 'w-[28%]'} px-1.5 py-2 text-left font-bold truncate`} title="Account Name">Account Name</th>
                      <th className={`${viewMode === 'table' ? 'w-[10%]' : 'w-[16%]'} px-1.5 py-2 text-left font-bold truncate`} title="Phone">Phone</th>
                      <th className={`${viewMode === 'table' ? 'w-[13%]' : 'w-[24%]'} px-1.5 py-2 text-left font-bold truncate`} title="Website">Website</th>
                      <th className={`${viewMode === 'table' ? 'w-[9%]' : 'w-[17%]'} px-1.5 py-2 text-left font-bold truncate`} title="Account Owner">Owner</th>
                      {viewMode === 'table' && (
                        <>
                          <th className="w-[8%] px-1.5 py-2 text-left font-bold truncate" title="Account Number">Account #</th>
                          <th className="w-[7%] px-1.5 py-2 text-left font-bold truncate" title="Account Type">Type</th>
                          <th className="w-[8%] px-1.5 py-2 text-left font-bold truncate" title="Industry">Industry</th>
                          <th className="w-[6%] px-1.5 py-2 text-left font-bold truncate" title="Rating">Rating</th>
                          <th className="w-[9%] px-1.5 py-2 text-right font-bold truncate" title="Annual Revenue">Revenue</th>
                        </>
                      )}
                      <th className={`${viewMode === 'table' ? 'w-[11%]' : 'w-[12%]'} px-1.5 py-2 text-right font-bold truncate`} title="Actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {isLoading ? (
                      <tr><td colSpan={viewMode === 'table' ? 11 : 6} className="px-3 py-10 text-center text-slate-400">Loading accounts...</td></tr>
                    ) : pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={viewMode === 'table' ? 11 : 6} className="px-3 py-10 text-center text-slate-400">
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
                          <tr
                            key={r.id}
                            onClick={() => navigate(`/crm/accounts/${r.id}`)}
                            title={`Open Overview & Timeline — ${r.account_name}`}
                            className="hover:bg-blue-50/70 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                          >
                            <td className="px-1 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={selectedIds.includes(r.id)}
                                onChange={() => toggleOne(r.id)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                              />
                            </td>
                            <td className="px-1.5 py-1.5 overflow-hidden" title={r.account_name || ''}>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-semibold text-blue-600 dark:text-blue-400 hover:underline truncate">
                                  {r.account_name}
                                </span>
                                {r.customer_id && (
                                  <Link
                                    to={`/crm/customers/${r.customer_id}`}
                                    onClick={(e) => e.stopPropagation()}
                                    className="px-1 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-bold hover:bg-emerald-100 shrink-0"
                                    title="Open ERP Customer 360°"
                                  >
                                    360°
                                  </Link>
                                )}
                              </div>
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={r.phone || ''}>
                              {r.phone ? (
                                <a
                                  href={`tel:${r.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 hover:text-blue-600 max-w-full"
                                >
                                  <span className="truncate">{r.phone}</span>
                                  <Phone className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                                </a>
                              ) : '—'}
                            </td>
                            <td className="px-1.5 py-1.5 overflow-hidden" title={r.website || ''}>
                              {r.website ? (
                                <a
                                  href={normalizeUrl(r.website)}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 max-w-full"
                                >
                                  <span className="truncate">{r.website}</span>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              ) : '—'}
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={r.owner_name || ''}>
                              <span className="block truncate">{r.owner_name || '—'}</span>
                            </td>
                            {viewMode === 'table' && (
                              <>
                                <td className="px-1.5 py-1.5 font-mono text-slate-500 overflow-hidden" title={r.account_number || r.account_no || ''}>
                                  <span className="block truncate">{r.account_number || r.account_no}</span>
                                </td>
                                <td className="px-1.5 py-1.5 overflow-hidden" title={r.account_type || ''}>
                                  <span className="block truncate">{r.account_type || '—'}</span>
                                </td>
                                <td className="px-1.5 py-1.5 overflow-hidden" title={r.industry || ''}>
                                  <span className="block truncate">{r.industry || '—'}</span>
                                </td>
                                <td className="px-1.5 py-1.5 overflow-hidden" title={r.rating || ''}>
                                  {r.rating ? <div className="truncate"><CrmStatusBadge status={r.rating} /></div> : '—'}
                                </td>
                                <td className="px-1.5 py-1.5 text-right font-semibold tabular-nums overflow-hidden" title={r.annual_revenue ? formatINR(r.annual_revenue) : ''}>
                                  <span className="block truncate">{r.annual_revenue ? formatINR(r.annual_revenue) : '—'}</span>
                                </td>
                              </>
                            )}
                            <td className="px-1.5 py-1.5 text-right overflow-hidden" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-0.5">
                                {(addrText || hasPin) && (
                                  <button
                                    type="button"
                                    onClick={() => setMapPreview({
                                      title: `Locate on Map — ${r.account_name}`,
                                      formattedAddress: addrText || `${r.billing_lat}, ${r.billing_lng}`,
                                      lat: r.billing_lat,
                                      lng: r.billing_lng,
                                    })}
                                    className="p-0.5 rounded hover:bg-blue-50 cursor-pointer shrink-0"
                                    title={addrText || 'Locate on map'}
                                  >
                                    <MapPin className={`h-3 w-3 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/accounts/${r.id}/edit`)}
                                  title="Edit account"
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10px] font-bold cursor-pointer shrink-0"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMetaTarget({ type: 'Account', id: r.id, title: r.account_no })}
                                  className="p-0.5 rounded text-slate-400 hover:text-blue-600 cursor-pointer shrink-0"
                                  title="Notes & Attachments"
                                >
                                  <Paperclip className="h-3 w-3" />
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
                total={accounts.length}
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
