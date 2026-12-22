import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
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
import { CrmNotesAttachmentsModal } from '../components/CrmShared';
import { CrmActivityRibbon } from '../components/CrmEntityPickers';
import {
  DEFAULT_LEAD_SOURCES,
  mergeUniqueOptions,
  resolveMediaUrl,
} from '../utils/crmOptions';
import {
  CrmLocationPickerModal,
  CrmRecordsMapView,
} from '../components/CrmLocationPickerModal';
import { exportRowsToExcel } from '../utils/crmUtils';

const SYSTEM_FILTERS = [
  { key: 'activities', label: 'Activities' },
  { key: 'has_account', label: 'Linked to Account' },
  { key: 'has_vendor', label: 'Linked to Vendor' },
  { key: 'with_pin', label: 'Pinned on Map' },
  { key: 'opt_out', label: 'Email Opt Out' },
];

const FIELD_FILTERS = [
  { key: 'accountName', label: 'Account Name', type: 'text' },
  { key: 'vendorName', label: 'Vendor Name', type: 'text' },
  { key: 'assistant', label: 'Assistant', type: 'text' },
  { key: 'asstPhone', label: 'Asst Phone', type: 'text' },
  { key: 'contactName', label: 'Contact Name', type: 'text' },
  { key: 'department', label: 'Department', type: 'text' },
  { key: 'title', label: 'Title', type: 'text' },
  { key: 'email', label: 'Email', type: 'text' },
  { key: 'phone', label: 'Phone / Mobile', type: 'text' },
  { key: 'leadSource', label: 'Lead Source', type: 'source' },
  { key: 'mailingCity', label: 'Mailing City', type: 'text' },
  { key: 'mailingState', label: 'Mailing State', type: 'text' },
  { key: 'mailingCountry', label: 'Mailing Country', type: 'text' },
  { key: 'ownerId', label: 'Contact Owner', type: 'owner' },
];

export default function CrmContactsPage({ bootstrap }) {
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

  const sourceOptions = mergeUniqueOptions(
    DEFAULT_LEAD_SOURCES.filter((s) => s !== '-None-'),
    bootstrap?.settings?.dropdowns?.sources || []
  );

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    Object.entries(enabledFields).forEach(([k, on]) => {
      if (on && fieldValues[k]) p[k] = fieldValues[k];
    });
    return p;
  }, [sort, search, activeSystemFilter, enabledFields, fieldValues]);

  const { data: contacts = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-contacts', queryParams],
    queryFn: async () => (await api.get('/crm/contacts', { params: queryParams })).data,
  });

  const totalPages = Math.max(1, Math.ceil(contacts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = contacts.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive ${selectedIds.length} contact(s)?`,
      text: 'Contacts are soft-deleted safely and preserved in history.',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await Promise.all(selectedIds.map((cid) => api.delete(`/crm/contacts/${cid}`)));
    setSelectedIds([]);
    qc.invalidateQueries({ queryKey: ['crm-contacts'] });
  };

  const handleExport = (targetRows = contacts) => {
    const data = targetRows.map((r) => ({
      'Contact #': r.contact_no || '',
      'Contact Name': r.name,
      'Account Name': r.account_name || '',
      'Vendor Name': r.resolved_vendor_name || r.vendor_name || '',
      Title: r.title || r.role || '',
      Department: r.department || '',
      Email: r.email || '',
      Phone: r.phone || '',
      Mobile: r.mobile || '',
      'Lead Source': r.lead_source || '',
      'Mailing Address': r.mailing_address || '',
      'Mailing City': r.mailing_city || '',
      'Mailing State': r.mailing_state || '',
      'Mailing Country': r.mailing_country || '',
      'Other Address': r.other_address || '',
      'Contact Owner': r.owner_name || '',
    }));
    exportRowsToExcel(data, 'Contacts', 'crm-contacts.xlsx');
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
    if (def.type === 'source') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any source</option>{sourceOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'owner') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any owner</option>{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>;
    }
    return <input type="text" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Contains..." className={cls} />;
  };

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      {/* Top View Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="px-3 py-1 rounded-md bg-slate-200/80 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100">
            All Contacts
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
          Customer &amp; vendor contacts synced with ERP accounts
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
              <option value="name_asc">Name A–Z</option>
              <option value="name_desc">Name Z–A</option>
              <option value="account_asc">Account A–Z</option>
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
              title="Refresh contacts"
              className="h-8 w-8 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport(selectedIds.length ? contacts.filter((c) => selectedIds.includes(c.id)) : contacts)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-blue-600" /> Export
          </button>
          <button
            type="button"
            onClick={() => navigate('/crm/contacts/create')}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Create Contact
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showFilter && (
          <aside className="w-full lg:w-60 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-4 lg:sticky lg:top-2 max-h-[78vh] overflow-y-auto shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Filter Contacts by</h3>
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
                  placeholder="Search contacts..."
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
              <span className="font-bold text-blue-800 dark:text-blue-200">{selectedIds.length} contact(s) selected</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport(contacts.filter((c) => selectedIds.includes(c.id)))}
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
              entityLabel="Contact"
              records={contacts.map((c) => ({
                id: c.id,
                name: c.name,
                subtitle: [c.title, c.account_name || c.resolved_vendor_name].filter(Boolean).join(' · '),
                address: c.mailing_address || [c.mailing_city, c.mailing_state].filter(Boolean).join(', '),
                lat: c.mailing_lat ?? c.other_lat,
                lng: c.mailing_lng ?? c.other_lng,
                raw: c,
              }))}
              onSelect={(c) => navigate(`/crm/contacts/${c.id}/edit`)}
            />
          ) : viewMode === 'tile' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {isLoading ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400">Loading contacts...</div>
              ) : pageRows.length === 0 ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  No contacts yet. Click &ldquo;Create Contact&rdquo; to add one.
                </div>
              ) : (
                pageRows.map((r) => {
                  const avatar = resolveMediaUrl(r.contact_image);
                  const addrText = r.mailing_address || [r.mailing_city, r.mailing_state].filter(Boolean).join(', ');
                  return (
                    <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-xs hover:border-blue-300">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="h-10 w-10 rounded-full bg-emerald-100 dark:bg-emerald-950/60 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-emerald-700 dark:text-emerald-300">
                          {avatar ? <img src={avatar} alt={r.name} className="w-full h-full object-cover" /> : (r.name || 'C').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => navigate(`/crm/contacts/${r.id}/edit`)}
                            className="font-bold text-sm text-blue-600 dark:text-blue-400 hover:underline truncate block cursor-pointer"
                          >
                            {r.name}
                          </button>
                          <p className="text-xs text-slate-500 truncate">{r.title || r.role || r.department || '—'}</p>
                        </div>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                        {r.account_name && (
                          <Link to={`/crm/customers/${r.customer_id}`} className="text-blue-600 dark:text-blue-400 hover:underline block truncate">
                            Account: {r.account_name}
                          </Link>
                        )}
                        {r.resolved_vendor_name && <p className="truncate text-slate-500">Vendor: {r.resolved_vendor_name}</p>}
                        {r.email && <p className="truncate">{r.email}</p>}
                        {(r.phone || r.mobile) && (
                          <p className="inline-flex items-center gap-1"><Phone className="h-3 w-3 text-slate-400" /> {r.phone || r.mobile}</p>
                        )}
                        {addrText && (
                          <button
                            type="button"
                            onClick={() => setMapPreview({
                              title: `Locate on Map — ${r.name}`,
                              formattedAddress: addrText,
                              lat: r.mailing_lat,
                              lng: r.mailing_lng,
                            })}
                            className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline truncate max-w-full cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-rose-500 shrink-0" /> <span className="truncate">{addrText}</span>
                          </button>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                        <CrmActivityRibbon dueDate={r.next_activity_due_at} subject={r.next_activity_subject} activityType={r.next_activity_type} />
                        <span className="ml-auto">{r.owner_name || '—'}</span>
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
                      <th className="w-24 px-2 py-2.5 text-left font-bold whitespace-nowrap">Activity</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Contact Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Account Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Email</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Phone</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Address</th>
                      {viewMode === 'table' && (
                        <>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Vendor Name</th>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Department</th>
                        </>
                      )}
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Contact Owner</th>
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {isLoading ? (
                      <tr><td colSpan={11} className="px-4 py-12 text-center text-slate-400">Loading contacts...</td></tr>
                    ) : pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-4 py-12 text-center text-slate-400">
                          No contacts yet. Click &ldquo;Create Contact&rdquo; to create your first CRM contact.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((r) => {
                        const addrText = r.mailing_address || [r.mailing_flat_no, r.mailing_street, r.mailing_city, r.mailing_state].filter(Boolean).join(', ');
                        const hasPin = r.mailing_lat !== null && r.mailing_lat !== undefined && r.mailing_lng !== null && r.mailing_lng !== undefined;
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
                            <td className="px-2 py-2.5 whitespace-nowrap">
                              <CrmActivityRibbon dueDate={r.next_activity_due_at} subject={r.next_activity_subject} activityType={r.next_activity_type} />
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => navigate(`/crm/contacts/${r.id}/edit`)}
                                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                              >
                                {r.name}
                              </button>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {r.customer_id && r.account_name ? (
                                <Link to={`/crm/customers/${r.customer_id}`} className="text-blue-600 dark:text-blue-400 hover:underline">
                                  {r.account_name}
                                </Link>
                              ) : (r.resolved_vendor_name ? <span className="text-slate-600 dark:text-slate-300">{r.resolved_vendor_name} (Vendor)</span> : '—')}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 max-w-[190px] truncate">
                              {r.email || '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {(r.phone || r.mobile) ? (
                                <a href={`tel:${r.phone || r.mobile}`} className="inline-flex items-center gap-1.5 hover:text-blue-600">
                                  <span>{r.phone || r.mobile}</span>
                                  <Phone className="h-3 w-3 text-slate-400" />
                                </a>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 max-w-[200px]">
                              {(addrText || hasPin) ? (
                                <button
                                  type="button"
                                  onClick={() => setMapPreview({
                                    title: `Locate on Map — ${r.name}`,
                                    formattedAddress: addrText || `${r.mailing_lat}, ${r.mailing_lng}`,
                                    lat: r.mailing_lat,
                                    lng: r.mailing_lng,
                                  })}
                                  className="inline-flex items-center gap-1 text-left text-blue-600 dark:text-blue-400 hover:underline max-w-full cursor-pointer"
                                >
                                  <MapPin className={`h-3.5 w-3.5 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                                  <span className="truncate">{addrText || 'View pin'}</span>
                                </button>
                              ) : '—'}
                            </td>
                            {viewMode === 'table' && (
                              <>
                                <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">{r.resolved_vendor_name || '—'}</td>
                                <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">{r.department || '—'}</td>
                              </>
                            )}
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {r.owner_name || '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/contacts/${r.id}/edit`)}
                                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMetaTarget({ type: 'Contact', id: r.id, title: r.contact_no || r.name })}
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
                  <span>Total Records <strong className="text-slate-900 dark:text-white">{contacts.length}</strong></span>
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
                    {contacts.length === 0 ? '0 to 0' : `${(safePage - 1) * pageSize + 1} to ${Math.min(contacts.length, safePage * pageSize)}`}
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
