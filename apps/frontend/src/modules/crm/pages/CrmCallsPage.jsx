import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  LayoutGrid,
  List,
  Phone,
  PhoneCall,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/axios';
import CrmCallModal from '../components/CrmCallModal';
import { CrmStatusBadge } from '../components/CrmShared';
import {
  CALL_PURPOSE_OPTIONS,
  CALL_TYPE_OPTIONS,
  formatDateTimeIST,
} from '../utils/crmOptions';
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
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'completed', label: 'Completed' },
  { key: 'missed', label: 'Missed' },
];

export default function CrmCallsPage({ bootstrap }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('start_desc');
  const [viewMode, setViewMode] = useState('list');
  const [segment, setSegment] = useState('');
  const [todayOnly, setTodayOnly] = useState(false);
  const [callType, setCallType] = useState('');
  const [callPurpose, setCallPurpose] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [modalCall, setModalCall] = useState(null);

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (segment === 'scheduled') p.callStatus = 'Scheduled';
    else if (segment === 'completed') p.callStatus = 'Completed';
    else if (segment === 'missed') p.systemFilter = 'missed';
    if (todayOnly) p.today = 'true';
    if (callType) p.callType = callType;
    if (callPurpose) p.callPurpose = callPurpose;
    if (ownerId) p.ownerId = ownerId;
    return p;
  }, [sort, search, segment, todayOnly, callType, callPurpose, ownerId]);

  const { data: calls = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-calls', queryParams],
    queryFn: async () => (await api.get('/crm/calls', { params: queryParams })).data,
  });

  const totalPages = Math.max(1, Math.ceil(calls.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageCalls = calls.slice((safePage - 1) * pageSize, safePage * pageSize);

  const markComplete = useMutation({
    mutationFn: async (id) => (await api.put(`/crm/calls/${id}`, { callStatus: 'Completed' })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-calls'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    },
  });

  const handleDelete = async (c) => {
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive call "${c.subject}"?`,
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await api.delete(`/crm/calls/${c.id}`);
    qc.invalidateQueries({ queryKey: ['crm-calls'] });
  };

  const handleExport = () => {
    exportRowsToExcel(
      calls.map((c) => ({
        'Call #': c.call_no,
        Subject: c.subject,
        'Call Type': c.call_type,
        Status: c.call_status,
        'Call Start Time': formatDateTimeIST(c.start_at),
        'Duration (min)': c.duration_minutes,
        'Call For': c.call_for_label || '',
        'Related To': c.related_label ? `${c.related_type}: ${c.related_label}` : '',
        Purpose: c.call_purpose || '',
        Agenda: c.call_agenda || '',
        Owner: c.owner_name || '',
      })),
      'Calls',
      'crm-calls.xlsx'
    );
  };

  const resetFilters = () => {
    setSearch('');
    setSegment('');
    setTodayOnly(false);
    setCallType('');
    setCallPurpose('');
    setOwnerId('');
    setPage(1);
  };

  const hasFilters = Boolean(search.trim() || segment || todayOnly || callType || callPurpose || ownerId);

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <CrmPageHeaderBar
        title="All Calls"
        subtitle="Live meeting & call overlap detection enabled"
        actions={
          <>
            <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer shadow-2xs">
              <Download className="h-3.5 w-3.5 text-blue-600" /> Export
            </button>
            <button type="button" onClick={() => setModalCall({})} className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer">
              <Plus className="h-3.5 w-3.5" /> Schedule a Call
            </button>
          </>
        }
      />

      <CrmActionToolbar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        searchPlaceholder="Search calls..."
        onRefresh={() => refetch()}
        isFetching={isFetching}
        sortControl={
          <SearchableSelect
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] font-medium text-slate-700 dark:text-slate-200 w-auto shrink-0"
          >
            <option value="start_desc">Sort: Latest First</option>
            <option value="start_asc">Sort: Upcoming Soonest</option>
            <option value="subject_asc">Sort: Subject A–Z</option>
            <option value="newest">Sort: Created Newest</option>
          </SearchableSelect>
        }
        viewControls={
          <>
            {[
              { id: 'list', label: 'List View', Icon: List },
              { id: 'tile', label: 'Tile View', Icon: LayoutGrid },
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
          </>
        }
      />

      <CrmSegmentedFilterBar
        segments={STATUS_SEGMENTS}
        activeSegment={segment}
        onSegmentChange={(key) => { setSegment(key); setPage(1); }}
        toggles={[
          { key: 'today', label: 'Today', active: todayOnly, onClick: () => { setTodayOnly((p) => !p); setPage(1); } },
        ]}
        dropdowns={[
          {
            key: 'callType',
            label: 'Call Type',
            value: callType,
            onChange: (v) => { setCallType(v); setPage(1); },
            options: CALL_TYPE_OPTIONS,
          },
          {
            key: 'callPurpose',
            label: 'Purpose',
            value: callPurpose,
            onChange: (v) => { setCallPurpose(v); setPage(1); },
            options: CALL_PURPOSE_OPTIONS.filter((p) => p !== '-None-'),
          },
          {
            key: 'ownerId',
            label: 'Owner',
            value: ownerId,
            onChange: (v) => { setOwnerId(v); setPage(1); },
            options: (bootstrap?.users || []).map((u) => ({ value: u.id, label: u.name })),
          },
        ]}
        hasActiveFilters={hasFilters}
        onClearAll={resetFilters}
      />

      {/* Full-Width Content */}
      <div className="w-full">
          {viewMode === 'tile' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {calls.length === 0 ? (
                <div className="col-span-full py-16 text-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  No calls scheduled yet. Click &ldquo;Schedule a Call&rdquo;.
                </div>
              ) : (
                calls.map((c) => (
                  <div key={c.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 shadow-xs text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" onClick={() => setModalCall(c)} className="font-bold text-sm text-blue-600 hover:underline text-left cursor-pointer">
                        {c.subject}
                      </button>
                      <CrmStatusBadge status={c.call_status} />
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                      <PhoneCall className="h-3.5 w-3.5 text-blue-500" /> {c.call_type} · {formatDateTimeIST(c.start_at)}
                    </p>
                    {c.call_for_label && <p className="text-slate-500">For: {c.call_for_label}</p>}
                    {c.call_purpose && <p className="text-[11px] font-semibold text-indigo-600">{c.call_purpose}</p>}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Subject</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Call Type</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Start Time</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Duration</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Call For</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Related To</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Purpose</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Status</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Owner</th>
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {isLoading ? (
                      <tr><td colSpan={10} className="px-4 py-12 text-center text-slate-400">Loading calls...</td></tr>
                    ) : pageCalls.length === 0 ? (
                      <tr><td colSpan={10} className="px-4 py-12 text-center text-slate-400">No calls yet. Click &ldquo;Schedule a Call&rdquo; to begin.</td></tr>
                    ) : (
                      pageCalls.map((c) => (
                        <tr key={c.id} className="hover:bg-blue-50/40 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <button type="button" onClick={() => setModalCall(c)} className="font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1.5 cursor-pointer">
                              <Phone className="h-3.5 w-3.5" /> {c.subject}
                            </button>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{c.call_type}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{formatDateTimeIST(c.start_at)}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{c.duration_minutes} min</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{c.call_for_label || '—'}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{c.related_label || '—'}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{c.call_purpose || '—'}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap"><CrmStatusBadge status={c.call_status} /></td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{c.owner_name || '—'}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {c.call_status !== 'Completed' && (
                                <button type="button" onClick={() => markComplete.mutate(c.id)} className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[10.5px] font-bold inline-flex items-center gap-0.5 cursor-pointer" title="Mark Completed">
                                  <CheckCircle2 className="h-3 w-3" /> Done
                                </button>
                              )}
                              <button type="button" onClick={() => setModalCall(c)} className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-blue-100 text-[10.5px] font-bold cursor-pointer">
                                Edit
                              </button>
                              <button type="button" onClick={() => handleDelete(c)} className="p-1 rounded text-rose-500 hover:bg-rose-50 cursor-pointer" title="Archive">
                                <Trash2 className="h-3.5 w-3.5" />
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
                total={calls.length}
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

      {modalCall !== null && (
        <CrmCallModal
          call={modalCall.id ? modalCall : null}
          bootstrap={bootstrap}
          onClose={() => setModalCall(null)}
        />
      )}
    </div>
  );
}
