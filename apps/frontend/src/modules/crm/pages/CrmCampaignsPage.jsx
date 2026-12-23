import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  LayoutGrid,
  List,
  Megaphone,
  Paperclip,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/axios';
import {
  CrmNotesAttachmentsModal,
  CrmStatusBadge,
} from '../components/CrmShared';
import {
  CrmActionToolbar,
  CrmPageHeaderBar,
  CrmPaginationBar,
  CrmSegmentedFilterBar,
} from '../components/CrmCollapsibleFilterLayout';
import {
  CAMPAIGN_TYPE_OPTIONS,
} from '../utils/crmOptions';
import { exportRowsToExcel, formatDateShort, formatINR } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const STATUS_SEGMENTS = [
  { key: '', label: 'All' },
  { key: 'Planning', label: 'Planning' },
  { key: 'Active', label: 'Active' },
  { key: 'Complete', label: 'Complete' },
  { key: 'Inactive', label: 'Inactive' },
  { key: 'Aborted', label: 'Aborted' },
];

export default function CrmCampaignsPage({ bootstrap }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [viewMode, setViewMode] = useState('list'); // 'list' | 'tile' | 'table'
  const [showViewMenu, setShowViewMenu] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [status, setStatus] = useState('');
  const [withDeals, setWithDeals] = useState(false);
  const [campaignType, setCampaignType] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [metaTarget, setMetaTarget] = useState(null);

  const users = bootstrap?.users || [];

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (status) p.status = status;
    if (withDeals) p.withDeals = 'true';
    if (campaignType) p.campaignType = campaignType;
    if (ownerId) p.ownerId = ownerId;
    return p;
  }, [sort, search, status, withDeals, campaignType, ownerId]);

  const { data: campaigns = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-campaigns', queryParams],
    queryFn: async () => (await api.get('/crm/campaigns', { params: queryParams })).data,
  });

  const totalPages = Math.max(1, Math.ceil(campaigns.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = campaigns.slice((safePage - 1) * pageSize, safePage * pageSize);

  const hasActiveFilters = Boolean(search.trim() || status || withDeals || campaignType || ownerId);

  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setWithDeals(false);
    setCampaignType('');
    setOwnerId('');
    setPage(1);
  };

  const toggleAllPage = (checked) => {
    setSelectedIds(checked ? pageRows.map((r) => r.id) : []);
  };

  const toggleOne = (id) => {
    setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  const handleBulkArchive = async () => {
    if (!selectedIds.length) return;
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive ${selectedIds.length} campaign(s)?`,
      text: 'Records are soft-deleted safely and can be restored by an admin.',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await Promise.all(selectedIds.map((id) => api.delete(`/crm/campaigns/${id}`)));
    setSelectedIds([]);
    qc.invalidateQueries({ queryKey: ['crm-campaigns'] });
  };

  const handleExport = (rowsToExport) => {
    const data = rowsToExport.map((c) => ({
      'Campaign #': c.campaign_no,
      'Campaign Name': c.campaign_name,
      Type: c.campaign_type || '',
      Status: c.status || '',
      'Start Date': formatDateShort(c.start_date),
      'End Date': formatDateShort(c.end_date),
      'Expected Revenue (INR)': c.expected_revenue ?? 0,
      'Budgeted Cost (INR)': c.budgeted_cost ?? 0,
      'Actual Cost (INR)': c.actual_cost ?? 0,
      'Expected Response': c.expected_response || '',
      'Numbers Sent': c.numbers_sent ?? '',
      'Parent Campaign': c.parent_campaign_name || '',
      'Won Revenue (INR)': c.won_revenue ?? 0,
      'Pipeline Value (INR)': c.pipeline_value ?? 0,
      'Campaign Owner': c.owner_name || '',
      Description: c.description || '',
    }));
    exportRowsToExcel(data, 'Campaigns', 'crm-campaigns.xlsx');
  };

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <CrmPageHeaderBar
        title="All Campaigns"
        subtitle="Click any row to open Overview & Timeline · Hover truncated text to view full details"
        badge={
          <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900 text-[10.5px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
            {campaigns.length} Campaigns · {formatINR(campaigns.reduce((s, c) => s + Number(c.expected_revenue || 0), 0))}
          </span>
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => handleExport(selectedIds.length ? campaigns.filter((c) => selectedIds.includes(c.id)) : campaigns)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shadow-sm"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" /> Export
            </button>
            <button
              type="button"
              onClick={() => navigate('/crm/activities/create')}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Create Campaign
            </button>
          </>
        }
      />

      <CrmActionToolbar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        searchPlaceholder="Search campaigns..."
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
            <option value="start_asc">Sort: Start Date Soonest</option>
            <option value="revenue_desc">Sort: Revenue High–Low</option>
            <option value="cost_desc">Sort: Actual Cost High–Low</option>
          </SearchableSelect>
        }
        viewControls={
          <div className="relative flex items-center gap-0.5">
            {[
              { id: 'list', label: 'Custom List View', Icon: List },
              { id: 'tile', label: 'Tile View', Icon: LayoutGrid },
              { id: 'table', label: 'Table View', Icon: Table2 },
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
        activeSegment={status}
        onSegmentChange={(key) => { setStatus(key); setPage(1); }}
        toggles={[
          { key: 'withDeals', label: 'With Deals', active: withDeals, onClick: () => { setWithDeals((p) => !p); setPage(1); } },
        ]}
        dropdowns={[
          {
            key: 'campaignType',
            label: 'Type',
            value: campaignType,
            onChange: (v) => { setCampaignType(v); setPage(1); },
            options: CAMPAIGN_TYPE_OPTIONS.filter((o) => o !== '-None-'),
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

      <div className="w-full space-y-2">
        {selectedIds.length > 0 && (
          <div className="rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-blue-800 dark:text-blue-200">{selectedIds.length} campaign(s) selected</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExport(campaigns.filter((c) => selectedIds.includes(c.id)))}
                className="h-7 px-2.5 rounded bg-white dark:bg-slate-900 border border-blue-200 text-blue-700 font-semibold cursor-pointer"
              >
                Export Selected
              </button>
              <button
                type="button"
                onClick={handleBulkArchive}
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

        {viewMode === 'tile' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {isLoading ? (
              <div className="col-span-full py-16 text-center text-xs text-slate-400">Loading campaigns...</div>
            ) : pageRows.length === 0 ? (
              <div className="col-span-full py-16 text-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                No campaigns yet. Click &ldquo;Create Campaign&rdquo; to add one.
              </div>
            ) : (
              pageRows.map((r) => (
                <div
                  key={r.id}
                  onClick={() => navigate(`/crm/activities/${r.id}`)}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 shadow-sm hover:border-blue-400 hover:bg-blue-50/30 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="h-9 w-9 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 shrink-0 flex items-center justify-center">
                        <Megaphone className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p title={r.campaign_name} className="font-bold text-xs text-blue-600 dark:text-blue-400 truncate">
                          {r.campaign_name}
                        </p>
                        <p title={`${r.campaign_no} · ${r.campaign_type || '—'}`} className="text-[10.5px] text-slate-500 truncate">
                          {r.campaign_no} · {r.campaign_type || '—'}
                        </p>
                      </div>
                    </div>
                    {r.status && <CrmStatusBadge status={r.status} />}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                    <div>
                      <span className="text-[9.5px] uppercase text-slate-400 block">Exp. Revenue</span>
                      <span className="font-bold text-slate-800 dark:text-slate-100 tabular-nums">{formatINR(r.expected_revenue)}</span>
                    </div>
                    <div>
                      <span className="text-[9.5px] uppercase text-slate-400 block">Actual Cost</span>
                      <span className="font-semibold tabular-nums">{formatINR(r.actual_cost)}</span>
                    </div>
                    <div className="truncate">
                      <span className="text-[9.5px] uppercase text-slate-400 block">Start</span>
                      <span>{formatDateShort(r.start_date)}</span>
                    </div>
                    <div className="truncate">
                      <span className="text-[9.5px] uppercase text-slate-400 block">End</span>
                      <span>{formatDateShort(r.end_date)}</span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>{r.deal_count || 0} deal(s) · {r.child_count || 0} child</span>
                    <span title={r.owner_name || ''} className="truncate max-w-[120px]">{r.owner_name || '—'}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden w-full">
            <div className="w-full overflow-x-auto lg:overflow-hidden">
              <table className={`w-full min-w-[820px] lg:min-w-0 table-fixed ${viewMode === 'table' ? 'text-[10px]' : 'text-[11px]'}`}>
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
                    <th className={`${viewMode === 'table' ? 'w-[10%]' : 'w-[12%]'} px-1.5 py-2 text-left font-bold truncate`} title="Campaign #">Campaign #</th>
                    <th className={`${viewMode === 'table' ? 'w-[15%]' : 'w-[22%]'} px-1.5 py-2 text-left font-bold truncate`} title="Campaign Name">Campaign Name</th>
                    <th className={`${viewMode === 'table' ? 'w-[9%]' : 'w-[11%]'} px-1.5 py-2 text-left font-bold truncate`} title="Type">Type</th>
                    <th className={`${viewMode === 'table' ? 'w-[8%]' : 'w-[9%]'} px-1.5 py-2 text-left font-bold truncate`} title="Status">Status</th>
                    <th className={`${viewMode === 'table' ? 'w-[8%]' : 'w-[9%]'} px-1.5 py-2 text-left font-bold truncate`} title="Start Date">Start Date</th>
                    <th className={`${viewMode === 'table' ? 'w-[8%]' : 'w-[9%]'} px-1.5 py-2 text-left font-bold truncate`} title="End Date">End Date</th>
                    {viewMode === 'table' && (
                      <>
                        <th className="w-[8%] px-1.5 py-2 text-right font-bold truncate" title="Expected Revenue">Exp. Rev.</th>
                        <th className="w-[8%] px-1.5 py-2 text-right font-bold truncate" title="Budgeted Cost">Budget</th>
                        <th className="w-[7%] px-1.5 py-2 text-right font-bold truncate" title="Actual Cost">Actual</th>
                        <th className="w-[5%] px-1 py-2 text-right font-bold truncate" title="Deals">Deals</th>
                      </>
                    )}
                    <th className={`${viewMode === 'table' ? 'w-[9%]' : 'w-[14%]'} px-1.5 py-2 text-left font-bold truncate`} title="Campaign Owner">Owner</th>
                    <th className={`${viewMode === 'table' ? 'w-[8%]' : 'w-[11%]'} px-1.5 py-2 text-right font-bold truncate`} title="Actions">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {isLoading ? (
                    <tr><td colSpan={viewMode === 'table' ? 13 : 9} className="px-3 py-10 text-center text-slate-400">Loading campaigns...</td></tr>
                  ) : pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={viewMode === 'table' ? 13 : 9} className="px-3 py-10 text-center text-slate-400">
                        No campaigns yet. Click &ldquo;Create Campaign&rdquo; to add your first campaign.
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => navigate(`/crm/activities/${r.id}`)}
                        title={`Open Overview & Timeline — ${r.campaign_name}`}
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
                        <td className="px-1.5 py-1.5 font-mono font-bold text-indigo-600 overflow-hidden" title={r.campaign_no || ''}>
                          <span className="block truncate">{r.campaign_no}</span>
                        </td>
                        <td className="px-1.5 py-1.5 overflow-hidden" title={r.campaign_name || ''}>
                          <span className="font-semibold text-blue-600 dark:text-blue-400 hover:underline block truncate">
                            {r.campaign_name}
                          </span>
                        </td>
                        <td className="px-1.5 py-1.5 text-slate-700 dark:text-slate-200 overflow-hidden" title={r.campaign_type || ''}>
                          <span className="block truncate">{r.campaign_type || '—'}</span>
                        </td>
                        <td className="px-1.5 py-1.5 overflow-hidden" title={r.status || ''}>
                          {r.status ? <div className="truncate"><CrmStatusBadge status={r.status} /></div> : '—'}
                        </td>
                        <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={formatDateShort(r.start_date)}>
                          <span className="block truncate">{formatDateShort(r.start_date)}</span>
                        </td>
                        <td className="px-1.5 py-1.5 text-slate-600 dark:text-slate-300 overflow-hidden" title={formatDateShort(r.end_date)}>
                          <span className="block truncate">{formatDateShort(r.end_date)}</span>
                        </td>
                        {viewMode === 'table' && (
                          <>
                            <td className="px-1.5 py-1.5 text-right font-semibold tabular-nums overflow-hidden" title={formatINR(r.expected_revenue)}>
                              <span className="block truncate">{formatINR(r.expected_revenue)}</span>
                            </td>
                            <td className="px-1.5 py-1.5 text-right tabular-nums overflow-hidden" title={formatINR(r.budgeted_cost)}>
                              <span className="block truncate">{formatINR(r.budgeted_cost)}</span>
                            </td>
                            <td className="px-1.5 py-1.5 text-right tabular-nums overflow-hidden" title={formatINR(r.actual_cost)}>
                              <span className="block truncate">{formatINR(r.actual_cost)}</span>
                            </td>
                            <td className="px-1 py-1.5 text-right font-bold tabular-nums overflow-hidden" title={`${r.deal_count || 0} linked deal(s)`}>
                              {r.deal_count || 0}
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
                              onClick={() => navigate(`/crm/activities/${r.id}/edit`)}
                              title="Edit campaign"
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10px] font-bold cursor-pointer shrink-0"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setMetaTarget({ type: 'Campaign', id: r.id, title: r.campaign_no })}
                              className="p-0.5 rounded text-slate-400 hover:text-blue-600 cursor-pointer shrink-0"
                              title="Notes & Attachments"
                            >
                              <Paperclip className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <CrmPaginationBar
              total={campaigns.length}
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

      {metaTarget && (
        <CrmNotesAttachmentsModal entityType={metaTarget.type} entityId={metaTarget.id} title={metaTarget.title} onClose={() => setMetaTarget(null)} />
      )}
    </div>
  );
}
