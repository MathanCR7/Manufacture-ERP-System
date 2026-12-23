import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Timer, Plus, Send, Download, Check, X, Trash2, Edit3, Clock, FileCheck2, Briefcase,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmKpiCard, HrmUnderlineTabs, HrmStatusBadge, HrmAvatar, HrmModal, HrmEmptyState,
} from '../components/HrmUI';
import {
  todayIstStr, getWeekRange, fmtDateDisplay, downloadHrmExcelReport,
  toastSuccess, toastError, extractErrMsg,
} from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const EMPTY_LOG = {
  userId: '',
  logDate: todayIstStr(),
  projectName: '',
  jobName: '',
  taskTitle: '',
  hours: '1',
  startTime: '09:00',
  endTime: '10:00',
  billable: true,
  notes: '',
};

export default function HrmTimeLogsPage() {
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(user?.role);

  const [tab, setTab] = useState(searchParams.get('tab') || 'logs'); // logs | timesheets | approvals
  const [timeLogs, setTimeLogs] = useState([]);
  const [timesheets, setTimesheets] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);

  const [fromDate, setFromDate] = useState(() => getWeekRange().startDate);
  const [toDate, setToDate] = useState(() => getWeekRange().endDate);
  const [filterUserId, setFilterUserId] = useState('ALL');

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_LOG);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [lgRes, tsRes, empRes] = await Promise.allSettled([
        api.get('/hrm/time-logs', {
          params: {
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
            userId: isViewer && filterUserId !== 'ALL' ? filterUserId : undefined,
          },
        }),
        api.get('/hrm/timesheets'),
        api.get('/hrm/employees'),
      ]);
      if (lgRes.status === 'fulfilled') setTimeLogs(Array.isArray(lgRes.value.data) ? lgRes.value.data : []);
      if (tsRes.status === 'fulfilled') setTimesheets(Array.isArray(tsRes.value.data) ? tsRes.value.data : []);
      if (empRes.status === 'fulfilled') setEmployees(Array.isArray(empRes.value.data) ? empRes.value.data : []);
    } catch (err) {
      toastError('Failed to load time logs', extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, filterUserId, isViewer]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (searchParams.get('add') === '1') {
      setEditingId(null);
      setForm(EMPTY_LOG);
      setShowModal(true);
    }
  }, [searchParams]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        hours: Number(form.hours || 0),
        userId: isAdmin && form.userId ? form.userId : undefined,
      };
      if (editingId) {
        await api.patch(`/hrm/time-logs/${editingId}`, payload);
        toastSuccess('Time log updated');
      } else {
        await api.post('/hrm/time-logs', payload);
        toastSuccess('Time log saved to database');
      }
      setShowModal(false);
      setEditingId(null);
      setForm(EMPTY_LOG);
      loadAll();
    } catch (err) {
      toastError('Save failed', extractErrMsg(err));
    }
  };

  const handleDelete = async (id) => {
    try {
      await api.delete(`/hrm/time-logs/${id}`);
      toastSuccess('Time log deleted');
      loadAll();
    } catch (err) {
      toastError('Delete failed', extractErrMsg(err));
    }
  };

  const handleSubmitWeekTimesheet = async () => {
    try {
      await api.post('/hrm/timesheets/submit', { weekStart: fromDate || getWeekRange().startDate });
      toastSuccess('Weekly timesheet submitted for approval');
      loadAll();
    } catch (err) {
      toastError('Submit failed', extractErrMsg(err));
    }
  };

  const handleReviewTimesheet = async (id, action) => {
    try {
      await api.patch(`/hrm/timesheets/${id}/review`, { action });
      toastSuccess(`Timesheet ${action.toLowerCase()}`);
      loadAll();
    } catch (err) {
      toastError('Action failed', extractErrMsg(err));
    }
  };

  const stats = useMemo(() => {
    const today = todayIstStr();
    const todayHrs = timeLogs.filter((l) => l.logDate === today).reduce((a, b) => a + Number(b.hours || 0), 0);
    const totalHrs = timeLogs.reduce((a, b) => a + Number(b.hours || 0), 0);
    const billableHrs = timeLogs.filter((l) => l.billable).reduce((a, b) => a + Number(b.hours || 0), 0);
    const pendingTs = timesheets.filter((t) => t.status === 'SUBMITTED').length;
    return { todayHrs, totalHrs, billableHrs, pendingTs };
  }, [timeLogs, timesheets]);

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={Timer}
        title="Time Logs & Timesheets"
        badge="HRM"
        subtitle="Record project/job hours, track billable effort, and submit weekly timesheets."
        rightContent={
          <>
            <button
              type="button"
              onClick={() => downloadHrmExcelReport('time-logs', { fromDate, toDate })}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer transition"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            {isAdmin && (
            <button
              type="button"
              onClick={handleSubmitWeekTimesheet}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 cursor-pointer transition"
            >
              <Send className="h-3.5 w-3.5" /> Submit Timesheet
            </button>
            )}
            {isAdmin && (
            <button
              type="button"
              onClick={() => { setEditingId(null); setForm(EMPTY_LOG); setShowModal(true); }}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer transition"
            >
              <Plus className="h-3.5 w-3.5" /> Add Time Log
            </button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <HrmKpiCard label="Today's Hours" value={`${stats.todayHrs.toFixed(2)}h`} icon={Clock} accent="indigo" />
        <HrmKpiCard label="Period Total" value={`${stats.totalHrs.toFixed(2)}h`} icon={Timer} accent="emerald" />
        <HrmKpiCard label="Billable Hours" value={`${stats.billableHrs.toFixed(2)}h`} icon={Briefcase} accent="sky" />
        <HrmKpiCard label="Pending Timesheets" value={stats.pendingTs} icon={FileCheck2} accent="amber" />
      </div>

      <HrmUnderlineTabs
        tabs={[
          { value: 'logs', label: 'Time Logs', count: timeLogs.length },
          { value: 'timesheets', label: 'Weekly Timesheets', count: timesheets.length },
          ...(isViewer ? [{ value: 'approvals', label: 'Approvals', count: stats.pendingTs }] : []),
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-end gap-3">
            <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label><input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} /></div>
            <div><label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label><input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} /></div>
            {isViewer && (
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Employee</label>
                <SearchableSelect value={filterUserId} onChange={(e) => setFilterUserId(e.target.value)} className={inputCls}>
                  <option value="ALL">All Employees</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>)}
                </SearchableSelect>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70">
                  <tr>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Date</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Employee</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Project / Job</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Task</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Hours</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Billable</th>
                    <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Status</th>
                    {isAdmin && <th className="px-4 py-3 text-right text-[10px] font-bold uppercase text-slate-500">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loading ? (
                    <tr><td colSpan={isAdmin ? 8 : 7} className="px-4 py-12 text-center text-slate-400">Loading...</td></tr>
                  ) : timeLogs.length === 0 ? (
                    <tr><td colSpan={isAdmin ? 8 : 7} className="px-4 py-12 text-center text-slate-400">No time logs recorded for this period.</td></tr>
                  ) : timeLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-medium">{fmtDateDisplay(l.logDate)}</td>
                      <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{l.user?.name}</td>
                      <td className="px-4 py-3"><p className="font-semibold">{l.projectName}</p><p className="text-[10px] text-slate-500">{l.jobName || '—'}</p></td>
                      <td className="px-4 py-3 max-w-xs truncate">{l.taskTitle}</td>
                      <td className="px-4 py-3 font-extrabold text-indigo-600 dark:text-indigo-400">{Number(l.hours).toFixed(2)}h</td>
                      <td className="px-4 py-3">{l.billable ? <span className="text-emerald-600 font-bold">Billable</span> : <span className="text-slate-400">Non-billable</span>}</td>
                      <td className="px-4 py-3"><HrmStatusBadge status={l.status} /></td>
                      {isAdmin && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button onClick={() => { setEditingId(l.id); setForm({ userId: l.userId, logDate: l.logDate, projectName: l.projectName, jobName: l.jobName || '', taskTitle: l.taskTitle, hours: String(l.hours), startTime: l.startTime || '', endTime: l.endTime || '', billable: l.billable, notes: l.notes || '' }); setShowModal(true); }} className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50 cursor-pointer"><Edit3 className="h-3.5 w-3.5" /></button>
                        <button onClick={() => handleDelete(l.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                      </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {(tab === 'timesheets' || tab === 'approvals') && (
        <div className="space-y-3">
          {timesheets.filter((t) => tab !== 'approvals' || t.status === 'SUBMITTED').length === 0 ? (
            <HrmEmptyState icon={FileCheck2} title="No timesheets found" description="Log your hours and click Submit Timesheet to send a weekly summary for review." />
          ) : timesheets
            .filter((t) => tab !== 'approvals' || t.status === 'SUBMITTED')
            .map((ts) => (
              <div key={ts.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <HrmAvatar name={ts.user?.name} photo={ts.user?.profilePhoto} size="md" />
                  <div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white">{ts.user?.name} ({ts.user?.empId})</p>
                    <p className="text-xs text-slate-500">Week: {fmtDateDisplay(ts.weekStart)} – {fmtDateDisplay(ts.weekEnd)} · {ts.timeLogs?.length || 0} log entries</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="text-right">
                    <p className="text-base font-extrabold text-indigo-600 dark:text-indigo-400">{Number(ts.totalHours).toFixed(2)}h</p>
                    <p className="text-[10px] text-slate-500">Billable: {Number(ts.billableHours).toFixed(2)}h</p>
                  </div>
                  <HrmStatusBadge status={ts.status} />
                  {isAdmin && ts.status === 'SUBMITTED' && (
                    <div className="flex gap-1.5">
                      <button onClick={() => handleReviewTimesheet(ts.id, 'APPROVED')} className="rounded-lg bg-emerald-600 p-2 text-white hover:bg-emerald-700 cursor-pointer"><Check className="h-4 w-4" /></button>
                      <button onClick={() => handleReviewTimesheet(ts.id, 'REJECTED')} className="rounded-lg bg-rose-600 p-2 text-white hover:bg-rose-700 cursor-pointer"><X className="h-4 w-4" /></button>
                    </div>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}

      <HrmModal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editingId ? 'Edit Time Log' : 'Add Time Log'}
        maxWidth="max-w-lg"
        footer={
          <>
            <button onClick={() => setShowModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={handleSave} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Save Log</button>
          </>
        }
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {isAdmin && (
            <div className="sm:col-span-2">
              <label className="block font-bold mb-1">Employee</label>
              <SearchableSelect className={inputCls} value={form.userId} onChange={(e) => setForm((p) => ({ ...p, userId: e.target.value }))}>
                <option value="">Myself ({user?.name})</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>)}
              </SearchableSelect>
            </div>
          )}
          <div><label className="block font-bold mb-1">Date *</label><input type="date" className={inputCls} value={form.logDate} onChange={(e) => setForm((p) => ({ ...p, logDate: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Hours *</label><input type="number" step="0.25" min="0.25" className={inputCls} value={form.hours} onChange={(e) => setForm((p) => ({ ...p, hours: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Project / Department *</label><input className={inputCls} value={form.projectName} onChange={(e) => setForm((p) => ({ ...p, projectName: e.target.value }))} placeholder="e.g. Production Batch" /></div>
          <div><label className="block font-bold mb-1">Job Name</label><input className={inputCls} value={form.jobName} onChange={(e) => setForm((p) => ({ ...p, jobName: e.target.value }))} placeholder="e.g. Shift A" /></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Task Description *</label><input className={inputCls} value={form.taskTitle} onChange={(e) => setForm((p) => ({ ...p, taskTitle: e.target.value }))} placeholder="What did you work on?" /></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Notes</label><textarea rows={2} className={inputCls} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} /></div>
          <label className="inline-flex items-center gap-2 font-semibold sm:col-span-2 cursor-pointer">
            <input type="checkbox" checked={form.billable} onChange={(e) => setForm((p) => ({ ...p, billable: e.target.checked }))} /> Billable hours
          </label>
        </form>
      </HrmModal>
    </div>
  );
}
