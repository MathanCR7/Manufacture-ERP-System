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
  LayoutGrid,
  List,
  MapPin,
  Paperclip,
  Phone,
  Plus,
  Table2,
  Trash2,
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
import SearchableSelect from '@/components/ui/SearchableSelect';
import {
  CrmActionToolbar,
  CrmHorizontalFilterPanel,
  CrmPageHeaderBar,
  CrmPaginationBar,
} from '../components/CrmCollapsibleFilterLayout';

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
    if (def.type === 'source') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any source</option>{sourceOptions.map((o) => <option key={o} value={o}>{o}</option>)}</SearchableSelect>;
    }
    if (def.type === 'owner') {
      return <SearchableSelect value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any owner</option>{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SearchableSelect>;
    }
    return <input type="text" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Contains..." className={cls} />;
  };

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <CrmPageHeaderBar
        title="All Contacts"
        subtitle="Click any row to open Overview & Timeline · Hover truncated text to view full details"
        actions={
          <>
            <button
              type="button"
              onClick={() => handleExport(selectedIds.length ? contacts.filter((c) => selectedIds.includes(c.id)) : contacts)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" /> Export
            </button>
            <button
              type="button"
              onClick={() => navigate('/crm/contacts/create')}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Create Contact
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
        searchPlaceholder="Search contacts..."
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
              <option value="name_asc">Name A–Z</option>
              <option value="name_desc">Name Z–A</option>
              <option value="account_asc">Account A–Z</option>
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
          title="Filter Contacts by"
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
              records={contacts.map((c) => {
                const useMailing = c.mailing_lat !== null && c.mailing_lat !== undefined && c.mailing_lng !== null && c.mailing_lng !== undefined;
                return {
                  id: c.id,
                  name: c.name,
                  avatar: resolveMediaUrl(c.contact_image),
                  subtitle: [c.title, c.account_name || c.resolved_vendor_name].filter(Boolean).join(' · '),
                  addressLabel: useMailing ? 'Mailing Address' : 'Other Address',
                  address: useMailing
                    ? (c.mailing_address || [c.mailing_city, c.mailing_state, c.mailing_country ? `(${c.mailing_country})` : '', c.mailing_zip ? `Pin-${c.mailing_zip}` : ''].filter(Boolean).join(', '))
                    : (c.other_address || [c.other_city, c.other_state, c.other_country ? `(${c.other_country})` : '', c.other_zip ? `Pin-${c.other_zip}` : ''].filter(Boolean).join(', ')),
                  infoRows: [
                    { label: 'Contact Owner', value: c.owner_name || '—' },
                    { label: 'Email', value: c.email || '—' },
                    { label: 'Phone', value: c.phone || '—' },
                    { label: 'Mobile', value: c.mobile || '—' },
                    { label: 'Department', value: c.department || '—' },
                  ],
                  lat: useMailing ? c.mailing_lat : c.other_lat,
                  lng: useMailing ? c.mailing_lng : c.other_lng,
                  raw: c,
                };
              })}
              onSelect={(c) => navigate(`/crm/contacts/${c.id}`)}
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
                    <div
                      key={r.id}
                      onClick={() => navigate(`/crm/contacts/${r.id}`)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 shadow-sm hover:border-blue-400 hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <div className="h-9 w-9 rounded-full bg-emerald-100 dark:bg-emerald-950/60 overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                          {avatar ? <img src={avatar} alt={r.name} className="w-full h-full object-cover" /> : (r.name || 'C').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p title={r.name} className="font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                            {r.name}
                          </p>
                          <p title={r.title || r.role || r.department || ''} className="text-[11px] text-slate-500 truncate">{r.title || r.role || r.department || '—'}</p>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                        {r.account_name && (
                          <Link
                            to={`/crm/customers/${r.customer_id}`}
                            onClick={(e) => e.stopPropagation()}
                            title={`Account: ${r.account_name}`}
                            className="text-blue-600 dark:text-blue-400 hover:underline block truncate"
                          >
                            Account: {r.account_name}
                          </Link>
                        )}
                        {r.resolved_vendor_name && <p title={`Vendor: ${r.resolved_vendor_name}`} className="truncate text-slate-500">Vendor: {r.resolved_vendor_name}</p>}
                        {r.email && <p title={r.email} className="truncate">{r.email}</p>}
                        {(r.phone || r.mobile) && (
                          <p title={r.phone || r.mobile} className="inline-flex items-center gap-1 truncate max-w-full"><Phone className="h-3 w-3 text-slate-400 shrink-0" /> {r.phone || r.mobile}</p>
                        )}
                        {addrText && (
                          <button
                            type="button"
                            title={addrText}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMapPreview({
                                title: `Locate on Map — ${r.name}`,
                                formattedAddress: addrText,
                                lat: r.mailing_lat,
                                lng: r.mailing_lng,
                              });
                            }}
                            className="flex items-center gap-1 text-[10.5px] text-blue-600 hover:underline truncate max-w-full cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-rose-500 shrink-0" /> <span className="truncate">{addrText}</span>
                          </button>
                        )}
                      </div>
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-400">
                        <CrmActivityRibbon dueDate={r.next_activity_due_at} subject={r.next_activity_subject} activityType={r.next_activity_type} />
                        <span title={r.owner_name || ''} className="ml-auto truncate max-w-[120px]">{r.owner_name || '—'}</span>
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
                      <th className={`${viewMode === 'table' ? 'w-[7%]' : 'w-[8%]'} px-1.5 py-2 text-left font-bold truncate`} title="Activity">Activity</th>
                      <th className={`${viewMode === 'table' ? 'w-[13%]' : 'w-[15%]'} px-1.5 py-2 text-left font-bold truncate`} title="Contact Name">Contact Name</th>
                      <th className={`${viewMode === 'table' ? 'w-[12%]' : 'w-[15%]'} px-1.5 py-2 text-left font-bold truncate`} title="Account Name">Account Name</th>
                      <th className={`${viewMode === 'table' ? 'w-[12%]' : 'w-[15%]'} px-1.5 py-2 text-left font-bold truncate`} title="Email">Email</th>
                      <th className={`${viewMode === 'table' ? 'w-[11%]' : 'w-[12%]'} px-1.5 py-2 text-left font-bold truncate`} title="Phone">Phone</th>
                      <th className={`${viewMode === 'table' ? 'w-[10%]' : 'w-[13%]'} px-1.5 py-2 text-left font-bold truncate`} title="Address">Address</th>
                      {viewMode === 'table' && (
                        <>
                          <th className="w-[8%] px-1.5 py-2 text-left font-bold truncate" title="Vendor Name">Vendor</th>
                          <th className="w-[7%] px-1.5 py-2 text-left font-bold truncate" title="Department">Department</th>
                        </>
                      )}
                      <th className={`${viewMode === 'table' ? 'w-[8%]' : 'w-[10%]'} px-1.5 py-2 text-left font-bold truncate`} title="Contact Owner">Owner</th>
                      <th className="w-[9%] px-1.5 py-2 text-right font-bold truncate" title="Actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {isLoading ? (
                      <tr><td colSpan={viewMode === 'table' ? 11 : 9} className="px-3 py-10 text-center text-slate-400">Loading contacts...</td></tr>
                    ) : pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={viewMode === 'table' ? 11 : 9} className="px-3 py-10 text-center text-slate-400">
                          No contacts yet. Click &ldquo;Create Contact&rdquo; to create your first CRM contact.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((r) => {
                        const addrText = r.mailing_address || [r.mailing_flat_no, r.mailing_street, r.mailing_city, r.mailing_state].filter(Boolean).join(', ');
                        const hasPin = r.mailing_lat !== null && r.mailing_lat !== undefined && r.mailing_lng !== null && r.mailing_lng !== undefined;
                        const phoneVal = r.phone || r.mobile || '';
                        const accDisplay = r.account_name || (r.resolved_vendor_name ? `${r.resolved_vendor_name} (Vendor)` : '');
                        return (
                          <tr
                            key={r.id}
                            onClick={() => navigate(`/crm/contacts/${r.id}`)}
                            title={`Open Overview & Timeline — ${r.name}`}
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
                            <td className="px-1.5 py-1.5 overflow-hidden">
                              <div className="truncate" title={r.next_activity_subject || ''}>
                                <CrmActivityRibbon dueDate={r.next_activity_due_at} subject={r.next_activity_subject} activityType={r.next_activity_type} />
                              </div>
                            </td>
                            <td className="px-1.5 py-1.5 overflow-hidden" title={r.name || ''}>
                              <span className="font-semibold text-blue-600 dark:text-blue-400 hover:underline block truncate">
                                {r.name}
                              </span>
                            </td>
                            <td className="px-1.5 py-1.5 overflow-hidden" title={accDisplay}>
                              {r.customer_id && r.account_name ? (
                                <Link
                                  to={`/crm/customers/${r.customer_id}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-blue-600 dark:text-blue-400 hover:underline block truncate"
                                >
                                  {r.account_name}
                                </Link>
                              ) : (r.resolved_vendor_name ? <span className="text-slate-600 dark:text-slate-300 block truncate">{r.resolved_vendor_name} (Vendor)</span> : '—')}
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={r.email || ''}>
                              <span className="block truncate">{r.email || '—'}</span>
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={phoneVal}>
                              {phoneVal ? (
                                <a
                                  href={`tel:${phoneVal}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 hover:text-blue-600 max-w-full"
                                >
                                  <span className="truncate">{phoneVal}</span>
                                  <Phone className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                                </a>
                              ) : '—'}
                            </td>
                            <td className="px-1.5 py-1.5 overflow-hidden">
                              {(addrText || hasPin) ? (
                                <button
                                  type="button"
                                  title={addrText || 'Click to locate on map'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMapPreview({
                                      title: `Locate on Map — ${r.name}`,
                                      formattedAddress: addrText || `${r.mailing_lat}, ${r.mailing_lng}`,
                                      lat: r.mailing_lat,
                                      lng: r.mailing_lng,
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 text-left text-blue-600 dark:text-blue-400 hover:underline max-w-full cursor-pointer"
                                >
                                  <MapPin className={`h-3 w-3 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                                  <span className="truncate">{addrText || 'View pin'}</span>
                                </button>
                              ) : '—'}
                            </td>
                            {viewMode === 'table' && (
                              <>
                                <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={r.resolved_vendor_name || ''}>
                                  <span className="block truncate">{r.resolved_vendor_name || '—'}</span>
                                </td>
                                <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={r.department || ''}>
                                  <span className="block truncate">{r.department || '—'}</span>
                                </td>
                              </>
                            )}
                            <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={r.owner_name || ''}>
                              <span className="block truncate">{r.owner_name || '—'}</span>
                            </td>
                            <td className="px-1.5 py-1.5 text-right overflow-hidden" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/contacts/${r.id}/edit`)}
                                  title="Edit contact"
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10px] font-bold cursor-pointer shrink-0"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setMetaTarget({ type: 'Contact', id: r.id, title: r.contact_no || r.name })}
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
                total={contacts.length}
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
