import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  CheckCircle2,
  Download,
  Filter,
  LayoutGrid,
  List,
  Phone,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import CrmCallModal from '../components/CrmCallModal';
import { CrmStatusBadge } from '../components/CrmShared';
import {
  CALL_PURPOSE_OPTIONS,
  CALL_STATUS_OPTIONS,
  CALL_TYPE_OPTIONS,
  formatDateTimeIST,
} from '../utils/crmOptions';
import { exportRowsToExcel } from '../utils/crmUtils';

const SYSTEM_FILTERS = [
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'completed', label: 'Completed' },
  { key: 'today', label: 'Today' },
  { key: 'outbound', label: 'Outbound' },
  { key: 'inbound', label: 'Inbound' },
  { key: 'missed', label: 'Missed' },
];

export default function CrmCallsPage({ bootstrap }) {
  const qc = useQueryClient();
  const [showFilter, setShowFilter] = useState(true);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('start_desc');
  const [viewMode, setViewMode] = useState('list');
  const [activeSystemFilter, setActiveSystemFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [purposeFilter, setPurposeFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [modalCall, setModalCall] = useState(null);

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    if (typeFilter) p.callType = typeFilter;
    if (statusFilter) p.callStatus = statusFilter;
    if (purposeFilter) p.callPurpose = purposeFilter;
    if (ownerFilter) p.ownerId = ownerFilter;
    return p;
  }, [sort, search, activeSystemFilter, typeFilter, statusFilter, purposeFilter, ownerFilter]);

  const { data: calls = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-calls', queryParams],
    queryFn: async () => (await api.get('/crm/calls', { params: queryParams })).data,
  });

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

  const hasFilters = Boolean(search || activeSystemFilter || typeFilter || statusFilter || purposeFilter || ownerFilter);

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="px-3 py-1 rounded-md bg-slate-200/80 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100">
            All Calls
          </span>
          {hasFilters && (
            <button type="button" onClick={() => { setSearch(''); setActiveSystemFilter(''); setTypeFilter(''); setStatusFilter(''); setPurposeFilter(''); setOwnerFilter(''); }} className="text-[11px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer">
              <X className="h-3 w-3" /> Clear filters
            </button>
          )}
        </div>
        <span className="text-[11px] text-slate-400 hidden sm:inline">Live meeting &amp; call overlap detection enabled</span>
      </div>

      {/* Toolbar */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilter((p) => !p)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-semibold cursor-pointer ${
              showFilter ? 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <Filter className="h-3.5 w-3.5" /> Filter
          </button>

          <div className="relative inline-flex items-center">
            <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 pl-7 pr-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold">
              <option value="start_desc">Sort: Latest First</option>
              <option value="start_asc">Upcoming Soonest</option>
              <option value="subject_asc">Subject A–Z</option>
              <option value="newest">Created Newest</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            {[
              { id: 'list', label: 'List View', Icon: List },
              { id: 'tile', label: 'Tile View', Icon: LayoutGrid },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                title={label}
                onClick={() => setViewMode(id)}
                className={`h-8 w-8 rounded-md flex items-center justify-center cursor-pointer ${
                  viewMode === id ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
            <button type="button" onClick={() => refetch()} title="Refresh" className="h-8 w-8 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer">
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer">
            <Download className="h-3.5 w-3.5 text-blue-600" /> Export
          </button>
          <button type="button" onClick={() => setModalCall({})} className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer">
            <Plus className="h-3.5 w-3.5" /> Schedule a Call
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showFilter && (
          <aside className="w-full lg:w-56 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-4 lg:sticky lg:top-2 shadow-xs">
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Filter Calls by</h3>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search calls..." className="w-full h-8 pl-8 pr-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs" />
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">System Defined Filters</p>
              {SYSTEM_FILTERS.map((sf) => (
                <label key={sf.key} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 py-0.5 cursor-pointer">
                  <input type="checkbox" checked={activeSystemFilter === sf.key} onChange={() => setActiveSystemFilter(activeSystemFilter === sf.key ? '' : sf.key)} className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600" />
                  <span>{sf.label}</span>
                </label>
              ))}
            </div>
            <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Call Type</span>
                <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Types</option>
                  {CALL_TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Call Status</span>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Status</option>
                  {CALL_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Call Purpose</span>
                <select value={purposeFilter} onChange={(e) => setPurposeFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Purposes</option>
                  {CALL_PURPOSE_OPTIONS.filter((p) => p !== '-None-').map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Call Owner</span>
                <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Owners</option>
                  {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
            </div>
          </aside>
        )}

        <div className="flex-1 min-w-0 w-full">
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
                    ) : calls.length === 0 ? (
                      <tr><td colSpan={10} className="px-4 py-12 text-center text-slate-400">No calls yet. Click &ldquo;Schedule a Call&rdquo; to begin.</td></tr>
                    ) : (
                      calls.map((c) => (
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
              <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                Total Records <strong className="text-slate-900 dark:text-white">{calls.length}</strong>
              </div>
            </div>
          )}
        </div>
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
