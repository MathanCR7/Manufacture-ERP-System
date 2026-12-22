import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ArrowUpDown,
  Columns3,
  Download,
  Filter,
  List,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { CrmStatusBadge } from '../components/CrmShared';
import {
  RELATED_ENTITY_TYPES,
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
} from '../utils/crmOptions';
import { exportRowsToExcel, formatDateShort } from '../utils/crmUtils';

const SYSTEM_FILTERS = [
  { key: 'my_tasks', label: 'My Tasks' },
  { key: 'today', label: 'Due Today' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'recurring', label: 'Repeat Enabled' },
  { key: 'with_reminder', label: 'With Reminder' },
  { key: 'closed', label: 'Completed' },
];

const PRIORITY_COLORS = {
  Highest: 'text-rose-600 font-bold',
  High: 'text-orange-600 font-semibold',
  Normal: 'text-slate-600 dark:text-slate-300',
  Low: 'text-sky-600',
  Lowest: 'text-slate-400',
};

const COL_HEADER_CLS = {
  'Not Started': 'bg-cyan-50 border-t-2 border-t-cyan-400 dark:bg-cyan-950/40',
  Deferred: 'bg-sky-50 border-t-2 border-t-sky-400 dark:bg-sky-950/40',
  'In Progress': 'bg-teal-50 border-t-2 border-t-teal-500 dark:bg-teal-950/40',
  Completed: 'bg-emerald-50 border-t-2 border-t-emerald-500 dark:bg-emerald-950/40',
  'Waiting for input': 'bg-indigo-50 border-t-2 border-t-indigo-400 dark:bg-indigo-950/40',
};

export default function CrmTasksPage({ bootstrap }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [showFilter, setShowFilter] = useState(true);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('due_asc');
  const [viewMode, setViewMode] = useState('kanban'); // 'kanban' | 'list' | 'table'
  const [activeSystemFilter, setActiveSystemFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [relatedFilter, setRelatedFilter] = useState('');
  const [dragTaskId, setDragTaskId] = useState(null);

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (activeSystemFilter) p.systemFilter = activeSystemFilter;
    if (priorityFilter) p.priority = priorityFilter;
    if (ownerFilter) p.ownerId = ownerFilter;
    if (relatedFilter) p.relatedType = relatedFilter;
    return p;
  }, [sort, search, activeSystemFilter, priorityFilter, ownerFilter, relatedFilter]);

  const { data: tasks = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-tasks', queryParams],
    queryFn: async () => (await api.get('/crm/tasks', { params: queryParams })).data,
  });

  const moveStatus = useMutation({
    mutationFn: async ({ id, status }) => (await api.put(`/crm/tasks/${id}`, { status })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-tasks'] });
      qc.invalidateQueries({ queryKey: ['crm-dashboard'] });
    },
    onError: (err) => Swal.fire({ icon: 'error', title: 'Move Failed', text: err.response?.data?.message || err.message }),
  });

  const handleDelete = async (task) => {
    const ok = await Swal.fire({
      icon: 'warning',
      title: `Archive ${task.task_no}?`,
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      confirmButtonText: 'Archive',
    });
    if (!ok.isConfirmed) return;
    await api.delete(`/crm/tasks/${task.id}`);
    qc.invalidateQueries({ queryKey: ['crm-tasks'] });
  };

  const handleExport = () => {
    exportRowsToExcel(
      tasks.map((t) => ({
        'Task #': t.task_no,
        Subject: t.subject,
        Status: t.status,
        Priority: t.priority,
        'Due Date': t.due_date ? String(t.due_date).slice(0, 10) : '',
        'Task Owner': t.owner_name || '',
        Name: t.name_label ? `${t.name_type}: ${t.name_label}` : '',
        'Related To': t.related_label ? `${t.related_type}: ${t.related_label}` : '',
        Description: t.description || '',
      })),
      'Tasks',
      'crm-tasks.xlsx'
    );
  };

  const resetFilters = () => {
    setSearch('');
    setActiveSystemFilter('');
    setPriorityFilter('');
    setOwnerFilter('');
    setRelatedFilter('');
  };

  const hasFilters = Boolean(search || activeSystemFilter || priorityFilter || ownerFilter || relatedFilter);

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      {/* Top Pill */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="px-3 py-1 rounded-md bg-slate-200/80 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100">
            All Tasks
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500">
            Tasks by Status
          </span>
          {hasFilters && (
            <button type="button" onClick={resetFilters} className="text-[11px] font-semibold text-blue-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer">
              <X className="h-3 w-3" /> Clear filters
            </button>
          )}
        </div>
        <span className="text-[11px] text-slate-400 hidden sm:inline">Drag cards between status columns to update live</span>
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
              <option value="due_asc">Sort: Due Soonest</option>
              <option value="priority_desc">Priority Highest</option>
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="subject_asc">Subject A–Z</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            {[
              { id: 'kanban', label: 'Kanban View', Icon: Columns3 },
              { id: 'list', label: 'List View', Icon: List },
              { id: 'table', label: 'Table View', Icon: Table2 },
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
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer">
            <Download className="h-3.5 w-3.5 text-blue-600" /> Export
          </button>
          <button type="button" onClick={() => navigate('/crm/tasks/create')} className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer">
            <Plus className="h-3.5 w-3.5" /> Create Task
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="flex flex-col lg:flex-row gap-3 items-start">
        {showFilter && (
          <aside className="w-full lg:w-56 shrink-0 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-4 lg:sticky lg:top-2 shadow-xs">
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Filter Tasks by</h3>
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks..." className="w-full h-8 pl-8 pr-2 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs" />
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">System Defined Filters</p>
              {SYSTEM_FILTERS.map((sf) => (
                <label key={sf.key} className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 py-0.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeSystemFilter === sf.key}
                    onChange={() => setActiveSystemFilter(activeSystemFilter === sf.key ? '' : sf.key)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                  />
                  <span>{sf.label}</span>
                </label>
              ))}
            </div>

            <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Filter By Fields</p>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Priority</span>
                <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All</option>
                  {TASK_PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Task Owner</span>
                <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Owners</option>
                  {(bootstrap?.users || []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500">Related To</span>
                <select value={relatedFilter} onChange={(e) => setRelatedFilter(e.target.value)} className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="">All Modules</option>
                  {RELATED_ENTITY_TYPES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
            </div>
          </aside>
        )}

        <div className="flex-1 min-w-0 w-full">
          {viewMode === 'kanban' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2.5">
              {TASK_STATUS_OPTIONS.map((status) => {
                const colTasks = tasks.filter((t) => t.status === status);
                return (
                  <div
                    key={status}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragTaskId) {
                        moveStatus.mutate({ id: dragTaskId, status });
                        setDragTaskId(null);
                      }
                    }}
                    className="rounded-lg bg-slate-100/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col min-h-[420px]"
                  >
                    <div className={`px-3 py-2 rounded-t-lg border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 ${COL_HEADER_CLS[status] || ''}`}>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{status}</span>
                      <span className="px-1.5 py-0.5 rounded-full bg-white/90 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                        {colTasks.length}
                      </span>
                    </div>

                    <div className="p-2 space-y-2 flex-1 overflow-y-auto max-h-[70vh]">
                      {isLoading ? (
                        <p className="py-6 text-center text-[11px] text-slate-400">Loading...</p>
                      ) : colTasks.length === 0 ? (
                        <p className="py-12 text-center text-[11px] font-semibold text-slate-400">No Tasks found.</p>
                      ) : (
                        colTasks.map((t) => (
                          <div
                            key={t.id}
                            draggable
                            onDragStart={() => setDragTaskId(t.id)}
                            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-3 space-y-1 shadow-xs hover:border-blue-400 cursor-grab active:cursor-grabbing text-[11.5px]"
                          >
                            <button
                              type="button"
                              onClick={() => navigate(`/crm/tasks/${t.id}/edit`)}
                              className="text-left font-bold text-slate-900 dark:text-white hover:text-blue-600 leading-snug block w-full cursor-pointer"
                            >
                              {t.subject}
                            </button>
                            <p className="text-slate-600 dark:text-slate-400">{t.due_date ? new Date(t.due_date).toLocaleDateString('en-GB') : 'No due date'}</p>
                            <p className={PRIORITY_COLORS[t.priority] || ''}>{t.priority}</p>
                            <p className="text-slate-500 truncate">{t.owner_name || 'Unassigned'}</p>
                            {t.name_label && <p className="text-slate-700 dark:text-slate-300 truncate">{t.name_label}</p>}
                            {t.related_label && <p className="text-slate-500 truncate">{t.related_label}</p>}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className={`w-full ${viewMode === 'table' ? 'text-[11px]' : 'text-xs'}`}>
                  <thead className="bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Task #</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Subject</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Due Date</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Status</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Priority</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Name</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Related To</th>
                      <th className="px-3 py-2.5 text-left font-bold whitespace-nowrap">Task Owner</th>
                      <th className="px-3 py-2.5 text-right font-bold whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {tasks.length === 0 ? (
                      <tr><td colSpan={9} className="px-4 py-12 text-center text-slate-400">No tasks found. Click &ldquo;Create Task&rdquo; to begin.</td></tr>
                    ) : (
                      tasks.map((t) => (
                        <tr key={t.id} className="hover:bg-blue-50/40 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">{t.task_no}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <button type="button" onClick={() => navigate(`/crm/tasks/${t.id}/edit`)} className="font-semibold text-blue-600 hover:underline cursor-pointer">
                              {t.subject}
                            </button>
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{formatDateShort(t.due_date)}</td>
                          <td className="px-3 py-2 whitespace-nowrap"><CrmStatusBadge status={t.status} /></td>
                          <td className={`px-3 py-2 whitespace-nowrap ${PRIORITY_COLORS[t.priority] || ''}`}>{t.priority}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{t.name_label || '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{t.related_label ? `${t.related_type}: ${t.related_label}` : '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{t.owner_name || '—'}</td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button type="button" onClick={() => handleDelete(t)} className="p-1 rounded text-rose-500 hover:bg-rose-50 cursor-pointer" title="Archive">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                Total Records <strong className="text-slate-900 dark:text-white">{tasks.length}</strong>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
