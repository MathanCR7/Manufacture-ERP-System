import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import {
  ArrowRightCircle,
  ArrowUpDown,
  Ban,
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
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  CrmModal,
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import { CrmActivityRibbon } from '../components/CrmEntityPickers';
import {
  DEFAULT_INDUSTRIES,
  DEFAULT_LEAD_SOURCES,
  LEAD_RATING_OPTIONS,
  LEAD_STATUS_OPTIONS,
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
  { key: 'today', label: 'Due Today' },
  { key: 'overdue', label: 'Overdue Follow-ups' },
  { key: 'with_pin', label: 'Pinned on Map' },
  { key: 'opt_out', label: 'Email Opt Out' },
  { key: 'converted', label: 'Converted Leads' },
];

const FIELD_FILTERS = [
  { key: 'address', label: 'Address', type: 'text' },
  { key: 'city', label: 'Address - City', type: 'text' },
  { key: 'country', label: 'Address - Country / Region', type: 'text' },
  { key: 'flatNo', label: 'Address - Flat / House No.', type: 'text' },
  { key: 'state', label: 'Address - State', type: 'text' },
  { key: 'company', label: 'Company', type: 'text' },
  { key: 'email', label: 'Email', type: 'text' },
  { key: 'phone', label: 'Phone / Mobile', type: 'text' },
  { key: 'source', label: 'Lead Source', type: 'source' },
  { key: 'status', label: 'Lead Status', type: 'status' },
  { key: 'industry', label: 'Industry', type: 'industry' },
  { key: 'rating', label: 'Rating', type: 'rating' },
  { key: 'ownerId', label: 'Lead Owner', type: 'owner' },
];

export default function CrmLeadsPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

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

  const [convertTarget, setConvertTarget] = useState(null);
  const [convertForm, setConvertForm] = useState({
    opportunityTitle: '',
    estimatedValue: '',
    expectedClose: '',
    existingCustomerId: '',
  });
  const [metaTarget, setMetaTarget] = useState(null);
  const [mapPreview, setMapPreview] = useState(null);

  const dropdowns = bootstrap?.settings?.dropdowns || {};
  const sourceOptions = mergeUniqueOptions(DEFAULT_LEAD_SOURCES.filter((s) => s !== '-None-'), dropdowns.sources || []);
  const industryOptions = mergeUniqueOptions(DEFAULT_INDUSTRIES.filter((s) => s !== '-None-'), dropdowns.industries || []);
  const statusOptions = LEAD_STATUS_OPTIONS.filter((s) => s !== '-None-');
  const ratingOptions = LEAD_RATING_OPTIONS.filter((s) => s !== '-None-');
  const dropReasons = dropdowns.dropReasons || ['No need', 'Budget', 'No capability', 'Duplicate'];

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    Object.entries(enabledFields).forEach(([k, on]) => {
      if (on && fieldValues[k]) p[k] = fieldValues[k];
    });
    return p;
  }, [sort, search, activeSystemFilter, enabledFields, fieldValues]);

  const { data: leads = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-leads', queryParams],
    queryFn: async () => (await api.get('/crm/leads', { params: queryParams })).data,
  });

  const totalPages = Math.max(1, Math.ceil(leads.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = leads.slice((safePage - 1) * pageSize, safePage * pageSize);

  const convertLead = useMutation({
    mutationFn: async () => (await api.post(`/crm/leads/${convertTarget.id}/convert`, convertForm)).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-contacts'] });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-customers'] });
      qc.invalidateQueries({ queryKey: ['crm-bootstrap'] });
      setConvertTarget(null);
      Swal.fire({
        icon: 'success',
        title: 'Lead Converted!',
        text: `Created/linked Customer, Contact ${res.contactNo || ''} & Opportunity ${res.oppNo}.`,
        confirmButtonText: 'Open Customer 360°',
        showCancelButton: true,
        confirmButtonColor: '#2563eb',
      }).then((r) => {
        if (r.isConfirmed) navigate(`/crm/customers/${res.customerId}`);
      });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Convert Failed', text: err.response?.data?.message || err.message }),
  });

  const handleDrop = async (lead) => {
    const res = await Swal.fire({
      title: `Drop ${lead.lead_no}?`,
      input: 'select',
      inputOptions: Object.fromEntries(dropReasons.map((r) => [r, r])),
      inputPlaceholder: 'Select drop reason',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
    });
    if (!res.isConfirmed || !res.value) return;
    await api.put(`/crm/leads/${lead.id}`, { status: 'Dropped', dropReason: res.value });
    qc.invalidateQueries({ queryKey: ['crm-leads'] });
  };

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive ${selectedIds.length} lead(s)?`,
      text: 'Records are soft-deleted safely and can be restored by an admin.',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await Promise.all(selectedIds.map((lid) => api.delete(`/crm/leads/${lid}`)));
    setSelectedIds([]);
    qc.invalidateQueries({ queryKey: ['crm-leads'] });
  };

  const handleExcelImport = async (file) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws);
      const res = await api.post('/crm/leads/import', { rows });
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      Swal.fire({
        icon: 'success',
        title: `Imported ${res.data.imported} lead(s)`,
        text: res.data.skipped?.length ? `${res.data.skipped.length} row(s) skipped.` : 'All rows imported cleanly.',
      });
    } catch (err) {
      Swal.fire({ icon: 'error', title: 'Import Failed', text: err.response?.data?.message || err.message });
    }
  };

  const handleExport = (targetRows = leads) => {
    const data = targetRows.map((r) => ({
      'Lead #': r.lead_no,
      'Lead Name': r.contact_person,
      Company: r.company_name,
      Title: r.title || '',
      Email: r.email || '',
      Phone: r.phone || '',
      Mobile: r.mobile || '',
      'Lead Source': r.source || '',
      'Lead Status': r.status || '',
      Industry: r.industry || '',
      Rating: r.rating || '',
      'Annual Revenue': r.annual_revenue ?? '',
      Address: r.address_line || '',
      City: r.city || '',
      State: r.state || '',
      Country: r.country || '',
      ZIP: r.zip_code || '',
      Latitude: r.latitude ?? '',
      Longitude: r.longitude ?? '',
      'Lead Owner': r.owner_name || '',
    }));
    exportRowsToExcel(data, 'Leads', 'crm-leads.xlsx');
  };

  const toggleAllPage = (checked) => {
    setSelectedIds(checked ? pageRows.map((r) => r.id) : []);
  };
  const toggleOne = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const filteredFieldDefs = FIELD_FILTERS.filter((f) =>
    f.label.toLowerCase().includes(filterQuery.trim().toLowerCase())
  );
  const filteredSystemDefs = SYSTEM_FILTERS.filter((f) =>
    f.label.toLowerCase().includes(filterQuery.trim().toLowerCase())
  );

  const resetFilters = () => {
    setSearch('');
    setActiveSystemFilter('');
    setEnabledFields({});
    setFieldValues({});
    setFilterQuery('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
    activeSystemFilter ||
    Object.entries(enabledFields).some(([k, v]) => v && fieldValues[k])
  );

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
    if (def.type === 'status') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any status</option>{statusOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'industry') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any industry</option>{industryOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'rating') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any rating</option>{ratingOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    }
    if (def.type === 'owner') {
      return <select value={val} onChange={(e) => onChange(e.target.value)} className={cls}><option value="">Any owner</option>{(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>;
    }
    return <input type="text" value={val} onChange={(e) => onChange(e.target.value)} placeholder="Contains..." className={cls} />;
  };

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      {/* Top View Pill Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="px-3 py-1 rounded-md bg-slate-200/80 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100">
            All Leads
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
          Click any lead name to edit or map pin to locate on map
        </span>
      </div>

      {/* Zoho-style Toolbar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilter((p) => !p)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-semibold cursor-pointer transition-colors ${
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
              <option value="company_asc">Company A–Z</option>
              <option value="followup_asc">Follow-up Soonest</option>
            </select>
          </div>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

          {/* View Switcher Icon Strip + Dropdown matching screenshot */}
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
                className={`h-8 w-8 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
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
              title="Switch view layout"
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
              title="Refresh leads"
              className="h-8 w-8 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <Upload className="h-3.5 w-3.5 text-emerald-600" /> Import
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleExcelImport(f); e.target.value = ''; }} />
          </label>
          <button
            type="button"
            onClick={() => handleExport(selectedIds.length ? leads.filter((l) => selectedIds.includes(l.id)) : leads)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-blue-600" /> Export
          </button>
          <button
            type="button"
            onClick={() => navigate('/crm/leads/create')}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Create Lead
          </button>
        </div>
      </div>

      {/* Main Split: Left Collapsible Filter Sidebar + Right Content */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showFilter && (
          <aside className="w-full lg:w-60 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-4 lg:sticky lg:top-2 max-h-[78vh] overflow-y-auto shadow-xs">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Filter Leads by</h3>
                <button
                  type="button"
                  onClick={() => setShowFilter(false)}
                  className="lg:hidden p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search leads..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* System Defined Filters */}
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

            {/* Filter By Fields */}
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

        {/* Right Main View Container */}
        <div className="flex-1 min-w-0 w-full space-y-2">
          {selectedIds.length > 0 && (
            <div className="rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-blue-800 dark:text-blue-200">
                {selectedIds.length} lead(s) selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport(leads.filter((l) => selectedIds.includes(l.id)))}
                  className="h-7 px-2.5 rounded bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-semibold cursor-pointer"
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
              entityLabel="Lead"
              records={leads.map((l) => ({
                id: l.id,
                name: l.contact_person,
                subtitle: `${l.company_name} · ${l.status}`,
                address: l.address_line || [l.city, l.state].filter(Boolean).join(', '),
                lat: l.latitude,
                lng: l.longitude,
                raw: l,
              }))}
              onSelect={(l) => navigate(`/crm/leads/${l.id}/edit`)}
            />
          ) : viewMode === 'tile' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {isLoading ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400">Loading leads...</div>
              ) : pageRows.length === 0 ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  No leads found. Click &ldquo;Create Lead&rdquo; to add one.
                </div>
              ) : (
                pageRows.map((r) => {
                  const avatar = resolveMediaUrl(r.lead_image);
                  const addrText = r.address_line || [r.city, r.state].filter(Boolean).join(', ');
                  return (
                    <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-xs hover:border-blue-300 transition-colors">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-10 w-10 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300">
                            {avatar ? <img src={avatar} alt={r.contact_person} className="w-full h-full object-cover" /> : (r.contact_person || 'L').slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => navigate(`/crm/leads/${r.id}/edit`)}
                              className="font-bold text-sm text-blue-600 dark:text-blue-400 hover:underline truncate block cursor-pointer"
                            >
                              {r.contact_person}
                            </button>
                            <p className="text-xs text-slate-500 truncate">{r.company_name}</p>
                          </div>
                        </div>
                        <CrmStatusBadge status={r.status} />
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                        {r.email && <p className="truncate">{r.email}</p>}
                        {(r.phone || r.mobile) && (
                          <p className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3 text-slate-400" /> {r.phone || r.mobile}
                          </p>
                        )}
                        {addrText && (
                          <button
                            type="button"
                            onClick={() => setMapPreview({
                              title: `Locate on Map — ${r.company_name}`,
                              formattedAddress: addrText,
                              lat: r.latitude,
                              lng: r.longitude,
                            })}
                            className="flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline truncate max-w-full cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-rose-500 shrink-0" /> <span className="truncate">{addrText}</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                        <CrmActivityRibbon
                          dueDate={r.next_activity_due_at || r.next_follow_up}
                          subject={r.next_activity_subject || `Follow up with ${r.contact_person}`}
                          activityType={r.next_activity_type || 'Call'}
                        />
                        <span className="text-slate-400 ml-auto">{r.owner_name || 'Unassigned'}</span>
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
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Lead Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Company</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Email</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Phone</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Address</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Lead Source</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Lead Owner</th>
                      {viewMode === 'table' && (
                        <>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Status</th>
                          <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Industry</th>
                        </>
                      )}
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {isLoading ? (
                      <tr><td colSpan={12} className="px-4 py-12 text-center text-slate-400">Loading leads...</td></tr>
                    ) : pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-4 py-12 text-center text-slate-400">
                          No leads yet. Click &ldquo;Create Lead&rdquo; to add your first lead.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((r) => {
                        const addrText = r.address_line || [r.flat_no, r.street, r.city, r.state].filter(Boolean).join(', ');
                        const hasPin = r.latitude !== null && r.latitude !== undefined && r.longitude !== null && r.longitude !== undefined;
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
                              <CrmActivityRibbon
                                dueDate={r.next_activity_due_at || r.next_follow_up}
                                subject={r.next_activity_subject || `Follow up with ${r.contact_person}`}
                                activityType={r.next_activity_type || 'Call'}
                              />
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => navigate(`/crm/leads/${r.id}/edit`)}
                                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer text-left"
                              >
                                {r.contact_person}
                              </button>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-800 dark:text-slate-100">
                              {r.company_name}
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
                                    title: `Locate on Map — ${r.company_name}`,
                                    formattedAddress: addrText || `${r.latitude}, ${r.longitude}`,
                                    lat: r.latitude,
                                    lng: r.longitude,
                                  })}
                                  className="inline-flex items-center gap-1 text-left text-blue-600 dark:text-blue-400 hover:underline max-w-full cursor-pointer"
                                  title="Click to locate on map"
                                >
                                  <MapPin className={`h-3.5 w-3.5 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                                  <span className="truncate">{addrText || 'View pin'}</span>
                                </button>
                              ) : '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {r.source || '—'}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-200">
                              {r.owner_name || '—'}
                            </td>
                            {viewMode === 'table' && (
                              <>
                                <td className="px-3 py-2.5 whitespace-nowrap"><CrmStatusBadge status={r.status} /></td>
                                <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">{r.industry || '—'}</td>
                              </>
                            )}
                            <td className="px-3 py-2.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/leads/${r.id}/edit`)}
                                  className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold cursor-pointer"
                                >
                                  Edit
                                </button>
                                {!['Converted', 'Dropped'].includes(r.status) && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConvertTarget(r);
                                        setConvertForm({
                                          opportunityTitle: `${r.company_name} — ${r.product_interest || 'Requirement'}`,
                                          estimatedValue: '',
                                          expectedClose: '',
                                          existingCustomerId: '',
                                        });
                                      }}
                                      className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                                      title="Convert to Customer, Contact & Opportunity"
                                    >
                                      <ArrowRightCircle className="h-3 w-3" /> Convert
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDrop(r)}
                                      className="p-1 rounded text-rose-500 hover:bg-rose-50 cursor-pointer"
                                      title="Drop lead"
                                    >
                                      <Ban className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setMetaTarget({ type: 'Lead', id: r.id, title: r.lead_no })}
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

              {/* Footer Pagination matching Zoho screenshot */}
              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-3">
                  <span>Total Records <strong className="text-slate-900 dark:text-white">{leads.length}</strong></span>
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
                    {leads.length === 0 ? '0 to 0' : `${(safePage - 1) * pageSize + 1} to ${Math.min(leads.length, safePage * pageSize)}`}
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

      {convertTarget && (
        <CrmModal
          title={`Convert Lead ${convertTarget.lead_no}`}
          subtitle="Creates Customer (or links existing), Primary Contact (with address & map pin), and Opportunity"
          onClose={() => setConvertTarget(null)}
          maxWidth="max-w-lg"
        >
          <div className="space-y-3">
            <label className="block space-y-1"><span className="font-bold">Link Existing Customer (optional)</span>
              <select value={convertForm.existingCustomerId} onChange={(e) => setConvertForm((p) => ({ ...p, existingCustomerId: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="">Create new Customer: {convertTarget.company_name}</option>
                {(bootstrap?.customers || []).map((c) => <option key={c.id} value={c.id}>{c.name} {c.gstin ? `(${c.gstin})` : ''}</option>)}
              </select>
            </label>
            <label className="block space-y-1"><span className="font-bold">Opportunity Title *</span>
              <input value={convertForm.opportunityTitle} onChange={(e) => setConvertForm((p) => ({ ...p, opportunityTitle: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1"><span className="font-bold">Estimated Value (₹)</span>
                <input type="number" value={convertForm.estimatedValue} onChange={(e) => setConvertForm((p) => ({ ...p, estimatedValue: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </label>
              <label className="block space-y-1"><span className="font-bold">Expected Close</span>
                <input type="date" value={convertForm.expectedClose} onChange={(e) => setConvertForm((p) => ({ ...p, expectedClose: e.target.value }))} className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </label>
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setConvertTarget(null)} className="h-9 px-4 rounded-lg border border-slate-200 font-bold cursor-pointer">Cancel</button>
              <button type="button" onClick={() => convertLead.mutate()} disabled={convertLead.isPending} className="h-9 px-4 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer">
                <UserCheck className="h-3.5 w-3.5" /> {convertLead.isPending ? 'Converting...' : 'Convert Now'}
              </button>
            </div>
          </div>
        </CrmModal>
      )}

      {metaTarget && (
        <CrmNotesAttachmentsModal entityType={metaTarget.type} entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />
      )}
    </div>
  );
}
