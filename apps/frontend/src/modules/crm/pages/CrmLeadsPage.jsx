import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as XLSX from 'xlsx';
import Swal from 'sweetalert2';
import {
  ArrowRightCircle,
  Ban,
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
  Upload,
  UserCheck,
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
import SearchableSelect from '@/components/ui/SearchableSelect';
import {
  CrmActionToolbar,
  CrmPageHeaderBar,
  CrmPaginationBar,
  CrmSegmentedFilterBar,
} from '../components/CrmCollapsibleFilterLayout';

const STATUS_SEGMENTS = [
  { key: '', label: 'All' },
  { key: 'New', label: 'New' },
  { key: 'Contacted', label: 'Contacted' },
  { key: 'Qualified', label: 'Qualified' },
  { key: 'Converted', label: 'Converted' },
];
const STATUS_SEGMENT_KEYS = new Set(['New', 'Contacted', 'Qualified', 'Converted']);

export default function CrmLeadsPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'tile' | 'table' | 'map'
  const [showViewMenu, setShowViewMenu] = useState(false);
  const [status, setStatus] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const [withPin, setWithPin] = useState(false);
  const [source, setSource] = useState('');
  const [industry, setIndustry] = useState('');
  const [rating, setRating] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [convertTarget, setConvertTarget] = useState(null);
  const [convertForm, setConvertForm] = useState({
    opportunityTitle: '',
    estimatedValue: '',
    expectedClose: '',
    existingAccountId: '',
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
    if (status) p.status = status;
    if (todayOnly) p.today = 'true';
    if (withPin) p.withPin = 'true';
    if (source) p.source = source;
    if (industry) p.industry = industry;
    if (rating) p.rating = rating;
    if (ownerId) p.ownerId = ownerId;
    return p;
  }, [sort, search, status, todayOnly, withPin, source, industry, rating, ownerId]);

  const { data: leads = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-leads', queryParams],
    queryFn: async () => (await api.get('/crm/leads', { params: queryParams })).data,
  });

  const { data: allAccounts = [] } = useQuery({
    queryKey: ['crm-accounts-lookup'],
    queryFn: async () => (await api.get('/crm/accounts')).data,
    staleTime: 30 * 1000,
  });

  const convertTargetOptions = useMemo(() => {
    const linkedCustomerIds = new Set();
    const crmAccounts = (Array.isArray(allAccounts) ? allAccounts : []).map((a) => {
      if (a.customer_id) linkedCustomerIds.add(a.customer_id);
      return {
        value: `acc:${a.id}`,
        accountId: a.id,
        customerId: a.customer_id || '',
        label: `Account: ${a.account_name}${a.account_no ? ` (${a.account_no})` : ''}`,
      };
    });
    const erpCustomers = (Array.isArray(bootstrap?.customers) ? bootstrap.customers : [])
      .filter((c) => !linkedCustomerIds.has(c.id))
      .map((c) => ({
        value: `cust:${c.id}`,
        accountId: '',
        customerId: c.id,
        label: `Customer: ${c.name}${c.gstin ? ` (${c.gstin})` : ''}`,
      }));
    return [...crmAccounts, ...erpCustomers];
  }, [allAccounts, bootstrap?.customers]);

  useEffect(() => {
    const convertId = searchParams.get('convert');
    if (!convertId || !leads.length) return;
    const target = leads.find((l) => l.id === convertId);
    if (!target || ['Converted', 'Dropped'].includes(target.status)) return;
    setConvertTarget(target);
    setConvertForm({
      opportunityTitle: `${target.company_name} — ${target.product_interest || 'Requirement'}`,
      estimatedValue: '',
      expectedClose: '',
      existingAccountId: '',
      existingCustomerId: '',
    });
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('convert');
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, leads, setSearchParams]);

  const totalPages = Math.max(1, Math.ceil(leads.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = leads.slice((safePage - 1) * pageSize, safePage * pageSize);

  const convertLead = useMutation({
    mutationFn: async () => (await api.post(`/crm/leads/${convertTarget.id}/convert`, convertForm)).data,
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      qc.invalidateQueries({ queryKey: ['crm-accounts'] });
      qc.invalidateQueries({ queryKey: ['crm-contacts'] });
      qc.invalidateQueries({ queryKey: ['crm-opportunities'] });
      qc.invalidateQueries({ queryKey: ['crm-customers'] });
      qc.invalidateQueries({ queryKey: ['crm-bootstrap'] });
      setConvertTarget(null);
      window.dispatchEvent(new CustomEvent('crm-tour:event', {
        detail: {
          type: 'lead-converted',
          accountId: res.accountId,
          contactId: res.contactId,
          opportunityId: res.opportunityId,
        },
      }));
      Swal.fire({
        icon: 'success',
        title: 'Lead Converted!',
        text: `Created/linked Account ${res.accountNo || ''}, Contact ${res.contactNo || ''} & Deal ${res.oppNo || ''}.`,
        confirmButtonText: res.accountId ? 'Open Account' : 'Open Customer 360°',
        showCancelButton: true,
        confirmButtonColor: '#2563eb',
      }).then((r) => {
        if (r.isConfirmed) navigate(res.accountId ? `/crm/accounts/${res.accountId}` : `/crm/customers/${res.customerId}`);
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

  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setTodayOnly(false);
    setWithPin(false);
    setSource('');
    setIndustry('');
    setRating('');
    setOwnerId('');
    setPage(1);
  };

  const hasActiveFilters = Boolean(search.trim() || status || todayOnly || withPin || source || industry || rating || ownerId);

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <CrmPageHeaderBar
        title="All Leads"
        subtitle="Click any row to open Overview & Timeline · Hover truncated text to view full details"
        actions={
          <>
            <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs">
              <Upload className="h-3.5 w-3.5 text-emerald-600" /> Import
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleExcelImport(f); e.target.value = ''; }} />
            </label>
            <button
              type="button"
              onClick={() => handleExport(selectedIds.length ? leads.filter((l) => selectedIds.includes(l.id)) : leads)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-2xs"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" /> Export
            </button>
            <button
              type="button"
              data-tour="lead-create-btn"
              onClick={() => navigate('/crm/leads/create')}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Create Lead
            </button>
          </>
        }
      />

      <CrmActionToolbar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        searchPlaceholder="Search leads..."
        onRefresh={() => refetch()}
        isFetching={isFetching}
        sortControl={
          <SearchableSelect
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] font-medium text-slate-700 dark:text-slate-200 w-auto shrink-0 cursor-pointer"
          >
            <option value="newest">Sort: Newest</option>
            <option value="oldest">Sort: Oldest</option>
            <option value="name_asc">Sort: Name A–Z</option>
            <option value="name_desc">Sort: Name Z–A</option>
            <option value="company_asc">Sort: Company A–Z</option>
            <option value="followup_asc">Sort: Follow-up Soonest</option>
          </SearchableSelect>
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
                className={`h-9 w-9 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                  viewMode === id
                    ? 'bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}

            <button
              type="button"
              onClick={() => setShowViewMenu((p) => !p)}
              className="h-9 px-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Switch view layout"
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

      <CrmSegmentedFilterBar
        segments={STATUS_SEGMENTS}
        activeSegment={STATUS_SEGMENT_KEYS.has(status) ? status : ''}
        onSegmentChange={(key) => { setStatus(key); setPage(1); }}
        toggles={[
          { key: 'today', label: 'Due Today', active: todayOnly, onClick: () => { setTodayOnly((p) => !p); setPage(1); } },
          { key: 'withPin', label: 'Pinned on Map', active: withPin, onClick: () => { setWithPin((p) => !p); setPage(1); } },
        ]}
        dropdowns={[
          {
            key: 'status',
            label: 'Status',
            value: status,
            onChange: (v) => { setStatus(v); setPage(1); },
            options: statusOptions,
          },
          {
            key: 'source',
            label: 'Source',
            value: source,
            onChange: (v) => { setSource(v); setPage(1); },
            options: sourceOptions,
          },
          {
            key: 'industry',
            label: 'Industry',
            value: industry,
            onChange: (v) => { setIndustry(v); setPage(1); },
            options: industryOptions,
          },
          {
            key: 'rating',
            label: 'Rating',
            value: rating,
            onChange: (v) => { setRating(v); setPage(1); },
            options: ratingOptions,
          },
          {
            key: 'ownerId',
            label: 'Owner',
            value: ownerId,
            onChange: (v) => { setOwnerId(v); setPage(1); },
            options: (bootstrap?.users || []).map((u) => ({ value: u.id, label: u.name })),
          },
        ]}
        hasActiveFilters={hasActiveFilters}
        onClearAll={resetFilters}
      />

      {/* Full-Width Content Container */}
      <div className="w-full space-y-2">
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
                avatar: resolveMediaUrl(l.lead_image),
                subtitle: `${l.company_name} · ${l.status}`,
                addressLabel: 'Lead Address',
                address: l.address_line || [l.flat_no, l.street, l.city, l.state, l.zip_code ? `Pin-${l.zip_code}` : ''].filter(Boolean).join(', '),
                infoRows: [
                  { label: 'Lead Owner', value: l.owner_name || '—' },
                  { label: 'Company', value: l.company_name || '—' },
                  { label: 'Email', value: l.email || '—' },
                  { label: 'Phone', value: l.phone || '—' },
                  { label: 'Mobile', value: l.mobile || '—' },
                ],
                lat: l.latitude,
                lng: l.longitude,
                raw: l,
              }))}
              onSelect={(l) => navigate(`/crm/leads/${l.id}`)}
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
                    <div
                      key={r.id}
                      onClick={() => navigate(`/crm/leads/${r.id}`)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 shadow-sm hover:border-blue-400 hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="h-9 w-9 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center text-[11px] font-bold text-slate-600 dark:text-slate-300">
                            {avatar ? <img src={avatar} alt={r.contact_person} className="w-full h-full object-cover" /> : (r.contact_person || 'L').slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p title={r.contact_person} className="font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                              {r.contact_person}
                            </p>
                            <p title={r.company_name} className="text-[11px] text-slate-500 truncate">{r.company_name}</p>
                          </div>
                        </div>
                        <CrmStatusBadge status={r.status} />
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                        {r.email && <p title={r.email} className="truncate">{r.email}</p>}
                        {(r.phone || r.mobile) && (
                          <p title={r.phone || r.mobile} className="inline-flex items-center gap-1 truncate max-w-full">
                            <Phone className="h-3 w-3 text-slate-400 shrink-0" /> {r.phone || r.mobile}
                          </p>
                        )}
                        {addrText && (
                          <button
                            type="button"
                            title={addrText}
                            onClick={(e) => {
                              e.stopPropagation();
                              setMapPreview({
                                title: `Locate on Map — ${r.company_name}`,
                                formattedAddress: addrText,
                                lat: r.latitude,
                                lng: r.longitude,
                              });
                            }}
                            className="flex items-center gap-1 text-[10.5px] text-blue-600 dark:text-blue-400 hover:underline truncate max-w-full cursor-pointer"
                          >
                            <MapPin className="h-3 w-3 text-rose-500 shrink-0" /> <span className="truncate">{addrText}</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                        <CrmActivityRibbon
                          dueDate={r.next_activity_due_at || r.next_follow_up}
                          subject={r.next_activity_subject || `Follow up with ${r.contact_person}`}
                          activityType={r.next_activity_type || 'Call'}
                        />
                        <span title={r.owner_name || 'Unassigned'} className="text-slate-400 ml-auto truncate max-w-[120px]">{r.owner_name || 'Unassigned'}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden w-full">
              <div className="w-full overflow-x-auto lg:overflow-hidden">
                <table className={`w-full min-w-[920px] lg:min-w-0 table-fixed ${viewMode === 'table' ? 'text-[10px]' : 'text-[11px]'}`}>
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
                      <th className={`${viewMode === 'table' ? 'w-[11%]' : 'w-[13%]'} px-1.5 py-2 text-left font-bold truncate`} title="Lead Name">Lead Name</th>
                      <th className={`${viewMode === 'table' ? 'w-[12%]' : 'w-[14%]'} px-1.5 py-2 text-left font-bold truncate`} title="Company">Company</th>
                      <th className={`${viewMode === 'table' ? 'w-[10%]' : 'w-[13%]'} px-1.5 py-2 text-left font-bold truncate`} title="Email">Email</th>
                      <th className={`${viewMode === 'table' ? 'w-[10%]' : 'w-[11%]'} px-1.5 py-2 text-left font-bold truncate`} title="Phone">Phone</th>
                      <th className={`${viewMode === 'table' ? 'w-[9%]' : 'w-[11%]'} px-1.5 py-2 text-left font-bold truncate`} title="Address">Address</th>
                      <th className={`${viewMode === 'table' ? 'w-[6%]' : 'w-[7%]'} px-1.5 py-2 text-left font-bold truncate`} title="Lead Source">Source</th>
                      <th className={`${viewMode === 'table' ? 'w-[6%]' : 'w-[7%]'} px-1.5 py-2 text-left font-bold truncate`} title="Lead Owner">Owner</th>
                      {viewMode === 'table' && (
                        <>
                          <th className="w-[7%] px-1.5 py-2 text-left font-bold truncate" title="Status">Status</th>
                          <th className="w-[7%] px-1.5 py-2 text-left font-bold truncate" title="Industry">Industry</th>
                        </>
                      )}
                      <th className={`${viewMode === 'table' ? 'w-[12%]' : 'w-[13%]'} px-1.5 py-2 text-right font-bold truncate`} title="Actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {isLoading ? (
                      <tr><td colSpan={viewMode === 'table' ? 12 : 10} className="px-3 py-10 text-center text-slate-400">Loading leads...</td></tr>
                    ) : pageRows.length === 0 ? (
                      <tr>
                        <td colSpan={viewMode === 'table' ? 12 : 10} className="px-3 py-10 text-center text-slate-400">
                          No leads yet. Click &ldquo;Create Lead&rdquo; to add your first lead.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map((r) => {
                        const addrText = r.address_line || [r.flat_no, r.street, r.city, r.state].filter(Boolean).join(', ');
                        const hasPin = r.latitude !== null && r.latitude !== undefined && r.longitude !== null && r.longitude !== undefined;
                        const phoneVal = r.phone || r.mobile || '';
                        return (
                          <tr
                            key={r.id}
                            onClick={() => navigate(`/crm/leads/${r.id}`)}
                            title={`Open Overview & Timeline — ${r.contact_person || r.company_name}`}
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
                              <div className="truncate" title={r.next_activity_subject || `Follow up with ${r.contact_person}`}>
                                <CrmActivityRibbon
                                  dueDate={r.next_activity_due_at || r.next_follow_up}
                                  subject={r.next_activity_subject || `Follow up with ${r.contact_person}`}
                                  activityType={r.next_activity_type || 'Call'}
                                />
                              </div>
                            </td>
                            <td className="px-1.5 py-1.5 overflow-hidden" title={r.contact_person || ''}>
                              <span className="font-semibold text-blue-600 dark:text-blue-400 hover:underline block truncate">
                                {r.contact_person}
                              </span>
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-800 dark:text-slate-100 overflow-hidden" title={r.company_name || ''}>
                              <span className="block truncate">{r.company_name}</span>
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
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMapPreview({
                                      title: `Locate on Map — ${r.company_name}`,
                                      formattedAddress: addrText || `${r.latitude}, ${r.longitude}`,
                                      lat: r.latitude,
                                      lng: r.longitude,
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 text-left text-blue-600 dark:text-blue-400 hover:underline max-w-full cursor-pointer"
                                  title={addrText || 'Click to locate on map'}
                                >
                                  <MapPin className={`h-3 w-3 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                                  <span className="truncate">{addrText || 'View pin'}</span>
                                </button>
                              ) : '—'}
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={r.source || ''}>
                              <span className="block truncate">{r.source || '—'}</span>
                            </td>
                            <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={r.owner_name || ''}>
                              <span className="block truncate">{r.owner_name || '—'}</span>
                            </td>
                            {viewMode === 'table' && (
                              <>
                                <td className="px-1.5 py-1.5 overflow-hidden" title={r.status || ''}>
                                  <div className="truncate"><CrmStatusBadge status={r.status} /></div>
                                </td>
                                <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={r.industry || ''}>
                                  <span className="block truncate">{r.industry || '—'}</span>
                                </td>
                              </>
                            )}
                            <td className="px-1.5 py-1.5 text-right overflow-hidden" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-0.5 max-w-full">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/crm/leads/${r.id}/edit`)}
                                  title="Edit lead"
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10px] font-bold cursor-pointer shrink-0"
                                >
                                  Edit
                                </button>
                                {!['Converted', 'Dropped'].includes(r.status) && (
                                  <>
                                    <button
                                      type="button"
                                      data-tour="lead-convert-btn"
                                      onClick={() => {
                                        setConvertTarget(r);
                                        setConvertForm({
                                          opportunityTitle: `${r.company_name} — ${r.product_interest || 'Requirement'}`,
                                          estimatedValue: '',
                                          expectedClose: '',
                                          existingAccountId: '',
                                          existingCustomerId: '',
                                        });
                                      }}
                                      className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                                      title="Convert to Customer, Contact & Deal"
                                    >
                                      <ArrowRightCircle className="h-3 w-3 shrink-0" />
                                      <span className="hidden 2xl:inline">Convert</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDrop(r)}
                                      className="p-0.5 rounded text-rose-500 hover:bg-rose-50 cursor-pointer shrink-0"
                                      title="Drop lead"
                                    >
                                      <Ban className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setMetaTarget({ type: 'Lead', id: r.id, title: r.lead_no })}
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
                total={leads.length}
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

      {convertTarget && (
        <CrmModal
          title={`Convert Lead ${convertTarget.lead_no}`}
          subtitle="Creates Customer (or links existing), Primary Contact (with address & map pin), and Opportunity"
          onClose={() => setConvertTarget(null)}
          maxWidth="max-w-lg"
        >
          <div data-tour="lead-convert-modal" className="space-y-3">
            <label className="block space-y-1"><span className="font-bold">Link Existing Account / Customer (optional)</span>
              <SearchableSelect
                value={
                  convertForm.existingAccountId
                    ? `acc:${convertForm.existingAccountId}`
                    : (convertForm.existingCustomerId ? `cust:${convertForm.existingCustomerId}` : '')
                }
                onChange={(e) => {
                  const val = e.target.value;
                  const match = convertTargetOptions.find((o) => o.value === val);
                  setConvertForm((p) => ({
                    ...p,
                    existingAccountId: match?.accountId || '',
                    existingCustomerId: match?.customerId || '',
                  }));
                }}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Create new Account &amp; Customer: {convertTarget.company_name}</option>
                {convertTargetOptions.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </SearchableSelect>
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
              <button type="button" data-tour="lead-convert-submit" onClick={() => convertLead.mutate()} disabled={convertLead.isPending} className="h-9 px-4 rounded-lg bg-emerald-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer">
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
