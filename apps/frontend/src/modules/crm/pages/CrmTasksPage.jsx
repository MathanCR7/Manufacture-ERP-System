import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  List,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { CrmStatusBadge } from '../components/CrmShared';
import {
  RELATED_ENTITY_TYPES,
  TASK_PRIORITY_OPTIONS,
  TASK_STATUS_OPTIONS,
} from '../utils/crmOptions';
import { exportRowsToExcel, formatDateShort } from '../utils/crmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';
import {
  CrmActionToolbar,
  CrmPageHeaderBar,
  CrmPaginationBar,
  CrmSegmentedFilterBar,
} from '../components/CrmCollapsibleFilterLayout';

const STATUS_SEGMENTS = [
  { key: '', label: 'All' },
  { key: 'Not Started', label: 'Not Started' },
  { key: 'In Progress', label: 'In Progress' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'Completed', label: 'Completed' },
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

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('due_asc');
  const [viewMode, setViewMode] = useState('kanban'); // 'kanban' | 'list' | 'table'
  const [segment, setSegment] = useState('');
  const [dueToday, setDueToday] = useState(false);
  const [myTasks, setMyTasks] = useState(false);
  const [priority, setPriority] = useState('');
  const [relatedType, setRelatedType] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [dragTaskId, setDragTaskId] = useState(null);

  const queryParams = useMemo(() => {
    const p = { sort };
    if (search.trim()) p.search = search.trim();
    if (segment === 'overdue') p.systemFilter = 'overdue';
    else if (segment) p.status = segment;
    if (dueToday) p.today = 'true';
    if (myTasks) p.myTasks = 'true';
    if (priority) p.priority = priority;
    if (relatedType) p.relatedType = relatedType;
    if (ownerId) p.ownerId = ownerId;
    return p;
  }, [sort, search, segment, dueToday, myTasks, priority, relatedType, ownerId]);

  const { data: tasks = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['crm-tasks', queryParams],
    queryFn: async () => (await api.get('/crm/tasks', { params: queryParams })).data,
  });

  const totalPages = Math.max(1, Math.ceil(tasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageTasks = tasks.slice((safePage - 1) * pageSize, safePage * pageSize);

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
    setSegment('');
    setDueToday(false);
    setMyTasks(false);
    setPriority('');
    setRelatedType('');
    setOwnerId('');
    setPage(1);
  };

  const hasFilters = Boolean(search.trim() || segment || dueToday || myTasks || priority || relatedType || ownerId);

  return (
    <div className="pt-2 pb-6 space-y-2.5">
      <CrmPageHeaderBar
        title="All Tasks"
        badge={
          <span className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500">
            Tasks by Status
          </span>
        }
        subtitle="Drag cards between status columns to update live"
        actions={
          <>
            <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer shadow-2xs">
              <Download className="h-3.5 w-3.5 text-blue-600" /> Export
            </button>
            <button type="button" onClick={() => navigate('/crm/tasks/create')} className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer">
              <Plus className="h-3.5 w-3.5" /> Create Task
            </button>
          </>
        }
      />

      <CrmActionToolbar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        searchPlaceholder="Search tasks..."
        onRefresh={() => refetch()}
        isFetching={isFetching}
        sortControl={
          <SearchableSelect
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] font-medium text-slate-700 dark:text-slate-200 w-auto shrink-0"
          >
            <option value="due_asc">Sort: Due Soonest</option>
            <option value="priority_desc">Sort: Priority Highest</option>
            <option value="newest">Sort: Newest</option>
            <option value="oldest">Sort: Oldest</option>
            <option value="subject_asc">Sort: Subject A–Z</option>
          </SearchableSelect>
        }
        viewControls={
          <>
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
          { key: 'today', label: 'Due Today', active: dueToday, onClick: () => { setDueToday((p) => !p); setPage(1); } },
          { key: 'myTasks', label: 'My Tasks', active: myTasks, onClick: () => { setMyTasks((p) => !p); setPage(1); } },
        ]}
        dropdowns={[
          {
            key: 'priority',
            label: 'Priority',
            value: priority,
            onChange: (v) => { setPriority(v); setPage(1); },
            options: TASK_PRIORITY_OPTIONS,
          },
          {
            key: 'relatedType',
            label: 'Related To',
            value: relatedType,
            onChange: (v) => { setRelatedType(v); setPage(1); },
            options: RELATED_ENTITY_TYPES,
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
                    {pageTasks.length === 0 ? (
                      <tr><td colSpan={9} className="px-4 py-12 text-center text-slate-400">No tasks found. Click &ldquo;Create Task&rdquo; to begin.</td></tr>
                    ) : (
                      pageTasks.map((t) => (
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
              <CrmPaginationBar
                total={tasks.length}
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
    </div>
  );
}
