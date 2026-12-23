import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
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
  CrmPageHeaderBar,
  CrmPaginationBar,
  CrmSegmentedFilterBar,
} from '../components/CrmCollapsibleFilterLayout';
import {
  DEAL_STAGES,
  DEAL_TYPE_OPTIONS,
  DEFAULT_LEAD_SOURCES,
  mergeUniqueOptions,
} from '../utils/crmOptions';
import { exportRowsToExcel, formatDateShort, formatINR } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DEAL_SEGMENTS = [
  { key: '', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'closing_soon', label: 'Closing 30d' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'closed_won', label: 'Won' },
  { key: 'closed_lost', label: 'Lost' },
];

const CLOSED_LOST_STAGES = ['closed lost', 'closed lost to competition', 'lost'];

export default function CrmOpportunitiesPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [view, setView] = useState('kanban'); // 'kanban' | 'list' | 'map'
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [segment, setSegment] = useState('');
  const [withPin, setWithPin] = useState(false);
  const [stageFilter, setStageFilter] = useState('');
  const [dealType, setDealType] = useState('');
  const [leadSource, setLeadSource] = useState('');
  const [ownerId, setOwnerId] = useState('');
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
    if (segment) p.systemFilter = segment;
    if (withPin) p.withPin = 'true';
    if (stageFilter) p.stage = stageFilter;
    if (dealType) p.dealType = dealType;
    if (leadSource) p.leadSource = leadSource;
    if (ownerId) p.ownerId = ownerId;
    return p;
  }, [sort, search, segment, withPin, stageFilter, dealType, leadSource, ownerId]);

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

  const hasActiveFilters = Boolean(search.trim() || segment || withPin || stageFilter || dealType || leadSource || ownerId);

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
    setSegment('');
    setWithPin(false);
    setStageFilter('');
    setDealType('');
    setLeadSource('');
    setOwnerId('');
    setPage(1);
  };

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      {/* Header Bar (matching Leads page) */}
      <CrmPageHeaderBar
        title="All Deals"
        subtitle="Click any row or card to open Overview & Timeline · Hover truncated text to view full details"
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

      <CrmActionToolbar
        search={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search deals, account, contact, city..."
        sortControl={
          <SearchableSelect
            value={sort}
            onChange={(e) => { setSort(e.target.value); setPage(1); }}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] font-medium text-slate-700 dark:text-slate-200 w-auto shrink-0 cursor-pointer"
          >
            <option value="newest">Sort: Newest First</option>
            <option value="oldest">Sort: Oldest First</option>
            <option value="amount_desc">Sort: Amount High–Low</option>
            <option value="amount_asc">Sort: Amount Low–High</option>
            <option value="closing_asc">Sort: Closing Soonest</option>
            <option value="name_asc">Sort: Name A–Z</option>
            <option value="name_desc">Sort: Name Z–A</option>
          </SearchableSelect>
        }
        viewControls={
          <>
            {[
              { id: 'kanban', label: 'Stage View (Kanban)', Icon: Columns3 },
              { id: 'list', label: 'List View', Icon: List },
              { id: 'map', label: 'Map View', Icon: MapPin },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                title={label}
                className={`h-9 w-9 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                  view === id
                    ? 'bg-blue-100 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </>
        }
        onRefresh={() => refetch()}
        isFetching={isFetching}
      />

      <CrmSegmentedFilterBar
        segments={DEAL_SEGMENTS}
        activeSegment={segment}
        onSegmentChange={(key) => { setSegment(key); setPage(1); }}
        toggles={[
          { key: 'withPin', label: 'Pinned on Map', active: withPin, onClick: () => { setWithPin((p) => !p); setPage(1); } },
        ]}
        dropdowns={[
          {
            key: 'stage',
            label: 'Stage',
            value: stageFilter,
            onChange: (v) => { setStageFilter(v); setPage(1); },
            options: DEAL_STAGES.map((s) => ({ value: s.key, label: s.label })),
          },
          {
            key: 'dealType',
            label: 'Type',
            value: dealType,
            onChange: (v) => { setDealType(v); setPage(1); },
            options: DEAL_TYPE_OPTIONS.filter((o) => o !== '-None-'),
          },
          {
            key: 'leadSource',
            label: 'Source',
            value: leadSource,
            onChange: (v) => { setLeadSource(v); setPage(1); },
            options: leadSourceOptions,
          },
          {
            key: 'ownerId',
            label: 'Owner',
            value: ownerId,
            onChange: (v) => { setOwnerId(v); setPage(1); },
            options: users.map((u) => ({ value: u.id, label: u.name })),
          },
        ]}
        hasActiveFilters={hasActiveFilters}
        onClearAll={resetFilters}
      />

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
                          onClick={() => goDetail(d.id)}
                          title={`Open Overview & Timeline — ${d.title}`}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5 shadow-sm cursor-pointer hover:border-blue-400 transition-all text-[11px] space-y-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span title={d.title} className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 leading-snug text-left truncate">
                              {d.title}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setMetaTarget({ id: d.id, title: d.opp_no }); }}
                              title="Notes & Attachments"
                              className="text-slate-400 hover:text-indigo-600 shrink-0 cursor-pointer"
                            >
                              <Paperclip className="h-3 w-3" />
                            </button>
                          </div>
                          <p title={d.stage} className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{d.stage}</p>
                          <p title={d.account_display_name || d.customer_name || ''} className="text-[10.5px] font-medium text-blue-600 dark:text-blue-400 truncate">
                            {d.account_display_name || d.customer_name || '—'}
                          </p>
                          <p title={d.owner_name || ''} className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{d.owner_name || '—'}</p>
                          {(d.contact_display_name || d.contact_name) && (
                            <p title={d.contact_display_name || d.contact_name} className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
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
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm w-full">
          <div className="w-full overflow-hidden">
            <table className="w-full table-fixed text-[10.5px]">
              <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-[10px] uppercase tracking-wide">
                <tr>
                  <th className="w-[2.5%] px-1 py-2 text-center">
                    <input
                      type="checkbox"
                      checked={pageRows.length > 0 && selectedIds.length === pageRows.length}
                      onChange={(e) => setSelectedIds(e.target.checked ? pageRows.map((r) => r.id) : [])}
                      className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                    />
                  </th>
                  <th className="w-[6.5%] px-1 py-2 text-left font-bold truncate" title="Deal #">Deal #</th>
                  <th className="w-[12%] px-1.5 py-2 text-left font-bold truncate" title="Deal Name">Deal Name</th>
                  <th className="w-[10%] px-1.5 py-2 text-left font-bold truncate" title="Account Name">Account</th>
                  <th className="w-[9%] px-1.5 py-2 text-left font-bold truncate" title="Contact Name">Contact</th>
                  <th className="w-[9%] px-1.5 py-2 text-left font-bold truncate" title="Stage">Stage</th>
                  <th className="w-[7.5%] px-1.5 py-2 text-right font-bold truncate" title="Amount">Amount</th>
                  <th className="w-[4%] px-1 py-2 text-right font-bold truncate" title="Probability %">Prob</th>
                  <th className="w-[7.5%] px-1.5 py-2 text-right font-bold truncate" title="Expected Revenue">Exp. Rev.</th>
                  <th className="w-[7%] px-1 py-2 text-left font-bold truncate" title="Closing Date">Close</th>
                  <th className="w-[8%] px-1.5 py-2 text-left font-bold truncate" title="Location">Location</th>
                  <th className="w-[7%] px-1.5 py-2 text-left font-bold truncate" title="Deal Owner">Owner</th>
                  <th className="w-[10%] px-1.5 py-2 text-right font-bold truncate" title="Actions">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {isLoading ? (
                  <tr><td colSpan={13} className="py-10 text-center text-slate-400">Loading deals...</td></tr>
                ) : pageRows.length === 0 ? (
                  <tr><td colSpan={13} className="py-10 text-center text-slate-400">No deals found.</td></tr>
                ) : (
                  pageRows.map((d) => {
                    const textLoc = d.address_line || [d.city, d.state].filter(Boolean).join(', ');
                    const hasPin = d.latitude !== null && d.latitude !== undefined && d.longitude !== null && d.longitude !== undefined;
                    const accName = d.account_display_name || d.customer_name || '';
                    const cntName = d.contact_display_name || d.contact_name || '';
                    return (
                      <tr
                        key={d.id}
                        onClick={() => goDetail(d.id)}
                        title={`Open Overview & Timeline — ${d.title}`}
                        className="hover:bg-blue-50/70 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                      >
                        <td className="px-1 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(d.id)}
                            onChange={() => setSelectedIds((p) => (p.includes(d.id) ? p.filter((x) => x !== d.id) : [...p, d.id]))}
                            className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                          />
                        </td>
                        <td className="px-1 py-1.5 font-mono font-bold text-indigo-600 overflow-hidden" title={d.opp_no || ''}>
                          <span className="block truncate">{d.opp_no}</span>
                        </td>
                        <td className="px-1.5 py-1.5 overflow-hidden" title={d.title || ''}>
                          <span className="font-bold text-blue-600 dark:text-blue-400 hover:underline block truncate">
                            {d.title}
                          </span>
                        </td>
                        <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={accName}>
                          <span className="block truncate">{accName || '—'}</span>
                        </td>
                        <td className="px-1.5 py-1.5 text-slate-500 overflow-hidden" title={cntName}>
                          <span className="block truncate">{cntName || '—'}</span>
                        </td>
                        <td className="px-1.5 py-1.5 overflow-hidden" title={d.stage || ''}>
                          <div className="truncate"><CrmStatusBadge status={d.stage} /></div>
                        </td>
                        <td className="px-1.5 py-1.5 text-right font-bold tabular-nums overflow-hidden" title={formatINR(d.value)}>
                          <span className="block truncate">{formatINR(d.value)}</span>
                        </td>
                        <td className="px-1 py-1.5 text-right tabular-nums overflow-hidden" title={`${d.probability}%`}>
                          {d.probability}%
                        </td>
                        <td className="px-1.5 py-1.5 text-right text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums overflow-hidden" title={formatINR(d.weighted_value)}>
                          <span className="block truncate">{formatINR(d.weighted_value)}</span>
                        </td>
                        <td className="px-1 py-1.5 text-slate-500 overflow-hidden" title={formatDateShort(d.expected_close)}>
                          <span className="block truncate">{formatDateShort(d.expected_close)}</span>
                        </td>
                        <td className="px-1.5 py-1.5 overflow-hidden" title={textLoc}>
                          {textLoc ? (
                            <span className="inline-flex items-center gap-0.5 text-blue-600 dark:text-blue-400 max-w-full">
                              <MapPin className={`h-3 w-3 shrink-0 ${hasPin ? 'text-rose-500' : 'text-slate-400'}`} />
                              <span className="truncate">{textLoc}</span>
                            </span>
                          ) : '—'}
                        </td>
                        <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={d.owner_name || ''}>
                          <span className="block truncate">{d.owner_name || '—'}</span>
                        </td>
                        <td className="px-1.5 py-1.5 text-right overflow-hidden" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center justify-end gap-0.5">
                            <button
                              type="button"
                              onClick={() => goEdit(d.id)}
                              title="Edit deal"
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10px] font-bold inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                            >
                              <Edit3 className="h-2.5 w-2.5" /> Edit
                            </button>
                            {d.customer_id && (
                              <button
                                type="button"
                                onClick={() => navigate(`/crm/enquiries?oppId=${d.id}&customerId=${d.customer_id}`)}
                                title="Open Enquiry"
                                className="px-1 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 text-[10px] font-bold cursor-pointer shrink-0"
                              >
                                <span className="hidden 2xl:inline">Enquiry</span>
                                <span className="2xl:hidden">Enq</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setMetaTarget({ id: d.id, title: d.opp_no })}
                              title="Notes & Attachments"
                              className="p-0.5 text-slate-400 hover:text-indigo-600 cursor-pointer shrink-0"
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
