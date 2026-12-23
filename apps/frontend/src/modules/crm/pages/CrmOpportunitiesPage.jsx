import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Edit3,
  List,
  MapPin,
  Minimize2,
  Paperclip,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import { CrmRecordsMapView } from '../components/CrmLocationPickerModal';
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

const CLOSED_LOST_STAGES = ['closed lost', 'closed lost to competition', 'lost'];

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
  const [dragId, setDragId] = useState(null);
  const [metaTarget, setMetaTarget] = useState(null);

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

  const activeFieldFilterCount = Object.entries(enabledFields).filter(
    ([k, on]) => on && String(fieldValues[k] || '').trim() !== ''
  ).length;
  const activeFilterCount = (activeSystemFilter ? 1 : 0) + activeFieldFilterCount;
  const hasActiveFilters = Boolean(search.trim() || activeFilterCount > 0);

  const goCreate = (presetStage) => {
    if (presetStage) navigate(`/crm/deals/create?stage=${encodeURIComponent(presetStage)}`);
    else navigate('/crm/deals/create');
  };

  const goEdit = (dealId) => navigate(`/crm/deals/${dealId}/edit`);
  const goDetail = (dealId) => navigate(`/crm/deals/${dealId}`);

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
              onClick={() => goCreate()}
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

      {/* Collapsible Horizontal Filter Panel (identical concept to Leads page) */}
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
          onSelect={(d) => goDetail(d.id)}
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
                              onClick={() => goDetail(d.id)}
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

                  {/* Quick Create in column -> navigates to full-page Create Deal with stage pre-selected */}
                  {!isUnaccounted && (
                    <button
                      type="button"
                      onClick={() => goCreate(st.key)}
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
                          <button type="button" onClick={() => goDetail(d.id)} className="font-bold text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer">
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
                            <button type="button" onClick={() => goDetail(d.id)} className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[160px] cursor-pointer">
                              <MapPin className={`h-3.5 w-3.5 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                              <span className="truncate">{textLoc}</span>
                            </button>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">{d.owner_name || '—'}</td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => goEdit(d.id)} className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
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
