import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Umbrella, CalendarDays, Plus, ChevronLeft, ChevronRight, Download,
  Stethoscope, Sunrise, Timer, AlertCircle, Heart, RefreshCw, List,
  Calendar, Check, X, Settings, Trash2, Users,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmSegmentedTabs, HrmUnderlineTabs, HrmStatusBadge,
  HrmAvatar, HrmModal, HrmEmptyState,
} from '../components/HrmUI';
import {
  fmtDateDisplay, todayIstStr, downloadHrmExcelReport,
  toastSuccess, toastError, extractErrMsg,
} from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const LEAVE_ICONS = {
  sunrise: Sunrise,
  timer: Timer,
  alert: AlertCircle,
  heart: Heart,
  refresh: RefreshCw,
  stethoscope: Stethoscope,
  sun: Sunrise,
};

export default function HrmLeaveTrackerPage() {
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(user?.role);

  const [scope, setScope] = useState('my'); // my | team | holidays
  const [myTab, setMyTab] = useState('summary'); // summary | requests | shift
  const [teamTab, setTeamTab] = useState('requests'); // reportees | onleave | requests
  const [teamScope, setTeamScope] = useState('ALL'); // DIRECT | ALL
  const [holidayScope, setHolidayScope] = useState('ALL'); // MY | ALL
  const [viewMode, setViewMode] = useState('list'); // list | calendar
  const [year, setYear] = useState(() => new Date().getFullYear());

  const [balances, setBalances] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [myRequests, setMyRequests] = useState([]);
  const [teamRequests, setTeamRequests] = useState([]);
  const [onLeaveToday, setOnLeaveToday] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [myAttendanceSummary, setMyAttendanceSummary] = useState(null);
  const [leaveTypeFilter, setLeaveTypeFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  // Apply Leave Modal
  const [showApply, setShowApply] = useState(false);
  const [applyForm, setApplyForm] = useState({
    userId: '',
    leaveTypeId: '',
    startDate: todayIstStr(),
    endDate: todayIstStr(),
    isHalfDay: false,
    halfDaySession: 'FIRST_HALF',
    teamEmailId: '',
    reason: '',
    autoApprove: false,
  });

  // Add Holiday Modal (matching Image 7)
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [holidayForm, setHolidayForm] = useState({
    id: null,
    name: '',
    date: todayIstStr(),
    endDate: '',
    applicabilityType: 'Shifts',
    applicabilityValues: [],
    classification: 'Holiday',
    description: '',
    reminderDaysBefore: '',
    notifyViaFeeds: true,
    reprocessLeaves: false,
  });

  // Leave Policy Editor Modal
  const [showPolicies, setShowPolicies] = useState(false);
  const [policyEdits, setPolicyEdits] = useState({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [balRes, ltRes, myReqRes, teamReqRes, olRes, holRes, empRes, shiftRes, deptRes, attRes] = await Promise.allSettled([
        api.get('/hrm/leave-balances', { params: { year } }),
        api.get('/hrm/leave-types'),
        api.get('/hrm/leave-requests', { params: { scope: 'MY', year } }),
        isViewer ? api.get('/hrm/leave-requests', { params: { scope: 'TEAM', year } }) : Promise.resolve({ data: [] }),
        api.get('/hrm/team-on-leave', { params: { date: todayIstStr() } }),
        api.get('/hrm/holidays', { params: { year, scope: holidayScope } }),
        api.get('/hrm/employees'),
        api.get('/hrm/shifts'),
        api.get('/hrm/departments'),
        api.get('/hrm/attendance/summary'),
      ]);
      if (balRes.status === 'fulfilled') setBalances(balRes.value.data || []);
      if (ltRes.status === 'fulfilled') {
        const list = ltRes.value.data || [];
        setLeaveTypes(list);
        const edits = {};
        list.forEach((lt) => { edits[lt.id] = lt.annualQuota; });
        setPolicyEdits(edits);
      }
      if (myReqRes.status === 'fulfilled') setMyRequests(myReqRes.value.data || []);
      if (teamReqRes.status === 'fulfilled') setTeamRequests(teamReqRes.value.data || []);
      if (olRes.status === 'fulfilled') setOnLeaveToday(olRes.value.data || []);
      if (holRes.status === 'fulfilled') setHolidays(holRes.value.data || []);
      if (empRes.status === 'fulfilled') setEmployees(empRes.value.data || []);
      if (shiftRes.status === 'fulfilled') setShifts(shiftRes.value.data || []);
      if (deptRes.status === 'fulfilled') setDepartments(deptRes.value.data || []);
      if (attRes.status === 'fulfilled') setMyAttendanceSummary(attRes.value.data || null);
    } catch (err) {
      toastError('Failed to load leave tracker', extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [year, holidayScope, isViewer]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (searchParams.get('apply') === '1') {
      setShowApply(true);
    }
  }, [searchParams]);

  const totalBooked = balances.reduce((s, b) => s + Number(b.used || 0), 0);

  const handleApplyLeave = async (e) => {
    e.preventDefault();
    try {
      await api.post('/hrm/leave-requests', {
        ...applyForm,
        userId: isAdmin && applyForm.userId ? applyForm.userId : undefined,
        endDate: applyForm.isHalfDay ? applyForm.startDate : applyForm.endDate,
      });
      toastSuccess('Leave request submitted');
      setShowApply(false);
      setApplyForm({
        userId: '',
        leaveTypeId: '',
        startDate: todayIstStr(),
        endDate: todayIstStr(),
        isHalfDay: false,
        halfDaySession: 'FIRST_HALF',
        teamEmailId: '',
        reason: '',
        autoApprove: false,
      });
      loadAll();
    } catch (err) {
      toastError('Could not submit leave', extractErrMsg(err));
    }
  };

  const handleReviewLeave = async (id, action) => {
    try {
      await api.patch(`/hrm/leave-requests/${id}/review`, { action });
      toastSuccess(`Leave ${action.toLowerCase()}`);
      loadAll();
    } catch (err) {
      toastError('Action failed', extractErrMsg(err));
    }
  };

  const handleSaveHoliday = async (e) => {
    e.preventDefault();
    try {
      if (holidayForm.id) {
        await api.patch(`/hrm/holidays/${holidayForm.id}`, holidayForm);
        toastSuccess('Holiday updated');
      } else {
        await api.post('/hrm/holidays', holidayForm);
        toastSuccess('Holiday added to database');
      }
      setShowHolidayModal(false);
      setHolidayForm({
        id: null, name: '', date: todayIstStr(), endDate: '', applicabilityType: 'Shifts',
        applicabilityValues: [], classification: 'Holiday', description: '', reminderDaysBefore: '',
        notifyViaFeeds: true, reprocessLeaves: false,
      });
      loadAll();
    } catch (err) {
      toastError('Failed to save holiday', extractErrMsg(err));
    }
  };

  const handleDeleteHoliday = async (id) => {
    try {
      await api.delete(`/hrm/holidays/${id}`);
      toastSuccess('Holiday deleted');
      loadAll();
    } catch (err) {
      toastError('Delete failed', extractErrMsg(err));
    }
  };

  const handleSavePolicies = async () => {
    try {
      await Promise.all(
        Object.entries(policyEdits).map(([id, quota]) =>
          api.patch(`/hrm/leave-types/${id}`, { annualQuota: Number(quota || 0) })
        )
      );
      toastSuccess('Leave policies updated');
      setShowPolicies(false);
      loadAll();
    } catch (err) {
      toastError('Failed to update policies', extractErrMsg(err));
    }
  };

  const toggleApplicabilityVal = (val) => {
    setHolidayForm((p) => {
      const exists = p.applicabilityValues.includes(val);
      return {
        ...p,
        applicabilityValues: exists
          ? p.applicabilityValues.filter((v) => v !== val)
          : [...p.applicabilityValues, val],
      };
    });
  };

  const filteredTeamRequests = useMemo(() => {
    return teamRequests.filter((r) => {
      if (leaveTypeFilter !== 'ALL' && r.leaveTypeId !== leaveTypeFilter) return false;
      if (teamScope === 'DIRECT') {
        const emp = employees.find((e) => e.id === r.userId);
        return emp?.profile?.reportingManagerId === user?.id;
      }
      return true;
    });
  }, [teamRequests, leaveTypeFilter, teamScope, employees, user?.id]);

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={Umbrella}
        title="Leave Tracker"
        badge="HRM"
        subtitle="Track leave balances, apply for leave, manage team approvals & company holidays."
        rightContent={
          <>
            <HrmSegmentedTabs
              tabs={[
                { value: 'my', label: 'My Data' },
                ...(isViewer ? [{ value: 'team', label: 'Team' }] : []),
                { value: 'holidays', label: 'Holidays' },
              ]}
              active={scope}
              onChange={setScope}
            />
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowPolicies(true)}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer transition"
              >
                <Settings className="h-3.5 w-3.5" /> Policies
              </button>
            )}
            <button
              type="button"
              onClick={() => downloadHrmExcelReport('leave-requests', { fromDate: `${year}-01-01`, toDate: `${year}-12-31`, year })}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer transition"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
          </>
        }
      />

      {/* Year & View Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-4 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>Leave booked this year: <strong className="text-slate-900 dark:text-white">{totalBooked}</strong></span>
          <span className="text-slate-300">|</span>
          <span>Absent: <strong className="text-rose-600">{myAttendanceSummary?.summary?.absentDays ?? 0}</strong></span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden text-xs">
            <button onClick={() => setYear((y) => y - 1)} className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><ChevronLeft className="h-4 w-4" /></button>
            <span className="px-3 py-1.5 font-bold text-slate-800 dark:text-slate-100">01-Jan-{year} – 31-Dec-{year}</span>
            <button onClick={() => setYear((y) => y + 1)} className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><ChevronRight className="h-4 w-4" /></button>
          </div>
          <div className="hidden sm:inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5">
            <button onClick={() => setViewMode('list')} className={`rounded-lg p-1.5 cursor-pointer ${viewMode === 'list' ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20' : 'text-slate-400'}`}><List className="h-3.5 w-3.5" /></button>
            <button onClick={() => setViewMode('calendar')} className={`rounded-lg p-1.5 cursor-pointer ${viewMode === 'calendar' ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20' : 'text-slate-400'}`}><Calendar className="h-3.5 w-3.5" /></button>
          </div>
          {scope === 'holidays' ? (
            isAdmin && (
              <button
                type="button"
                onClick={() => setShowHolidayModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Holidays
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={() => setShowApply(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Apply Leave
            </button>
          )}
        </div>
      </div>

      {/* ── SCOPE: MY DATA (matching Image 3) ──────────────────────────── */}
      {scope === 'my' && (
        <div className="space-y-4">
          <HrmUnderlineTabs
            tabs={[
              { value: 'summary', label: 'Leave Summary' },
              { value: 'requests', label: 'Leave Requests', count: myRequests.length },
              { value: 'shift', label: 'Shift' },
            ]}
            active={myTab}
            onChange={setMyTab}
          />

          {myTab === 'summary' && (
            <div className="space-y-5">
              {/* 6 Colorful Leave Type Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
                {balances.map((b) => {
                  const Icon = LEAVE_ICONS[b.leaveType?.icon] || Sunrise;
                  const color = b.leaveType?.color || '#3B82F6';
                  const totalQuota = Math.max(0, Number(b.allocated || 0) + Number(b.carryForward || 0));
                  const pct = totalQuota > 0 ? Math.min(100, Math.round((Number(b.available || 0) / totalQuota) * 100)) : 0;
                  return (
                    <div
                      key={b.id}
                      className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between"
                    >
                      <div className="absolute top-0 left-0 right-0 h-1.5" style={{ backgroundColor: color }} />
                      <div className="text-center pt-1">
                        <p className="text-xs font-black text-slate-800 dark:text-white truncate">{b.leaveType?.name}</p>
                        <div
                          className="mx-auto my-3.5 flex h-12 w-12 items-center justify-center rounded-2xl shadow-sm"
                          style={{ backgroundColor: `${color}22`, color, boxShadow: `0 6px 18px ${color}25` }}
                        >
                          <Icon className="h-6 w-6" />
                        </div>
                      </div>
                      <div className="space-y-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 font-medium">Available</span>
                          <span className="font-black text-emerald-600 dark:text-emerald-400">{b.available}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 font-medium">Booked</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200">{b.used}</span>
                        </div>
                        {b.pending > 0 && (
                          <div className="flex items-center justify-between">
                            <span className="text-amber-600 font-semibold">Pending</span>
                            <span className="font-bold text-amber-600">{b.pending}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Upcoming Leaves & Holidays */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-4">Upcoming Leaves & Holidays</h3>
                {holidays.length === 0 && myRequests.length === 0 ? (
                  <HrmEmptyState
                    icon={CalendarDays}
                    title="No upcoming leaves or holidays"
                    description="Apply for leave or add company holidays to populate this timeline."
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {holidays.slice(0, 6).map((h) => (
                      <div key={h.id} className="flex items-center justify-between rounded-xl border border-sky-100 bg-sky-50/50 p-3 text-xs dark:border-sky-500/20 dark:bg-sky-500/10">
                        <div>
                          <p className="font-bold text-sky-900 dark:text-sky-200">{h.name}</p>
                          <p className="text-[11px] text-sky-600 dark:text-sky-400">{fmtDateDisplay(h.date)} · {h.classification}</p>
                        </div>
                        <HrmStatusBadge status="HOLIDAY" />
                      </div>
                    ))}
                    {myRequests.filter((r) => r.status !== 'CANCELLED').slice(0, 6).map((r) => (
                      <div key={r.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white">{r.leaveType?.name} ({r.daysCount}d)</p>
                          <p className="text-[11px] text-slate-500">{r.startDate} to {r.endDate}</p>
                        </div>
                        <HrmStatusBadge status={r.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {myTab === 'requests' && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Leave Type</th>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Dates</th>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Days</th>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Reason</th>
                      <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Status</th>
                      <th className="px-4 py-3 text-right text-[10px] font-bold uppercase text-slate-500">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {myRequests.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">No leave requests found for {year}.</td></tr>
                    ) : myRequests.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{r.leaveType?.name}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{r.startDate} → {r.endDate}</td>
                        <td className="px-4 py-3 font-semibold">{r.daysCount}</td>
                        <td className="px-4 py-3 text-slate-500 max-w-xs truncate">{r.reason || '—'}</td>
                        <td className="px-4 py-3"><HrmStatusBadge status={r.status} /></td>
                        <td className="px-4 py-3 text-right">
                          {r.status === 'PENDING' && (
                            <button onClick={() => handleReviewLeave(r.id, 'CANCELLED')} className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 cursor-pointer">
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {myTab === 'shift' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Assigned Weekly Shifts</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
                {(myAttendanceSummary?.rows || []).map((row) => (
                  <div key={row.date} className={`rounded-xl border p-3 text-xs ${row.isToday ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-500/10' : 'border-slate-200 dark:border-slate-800'}`}>
                    <p className="font-bold text-slate-800 dark:text-white">{fmtDateDisplay(row.date)}</p>
                    <p className="mt-1 font-semibold text-indigo-600 dark:text-indigo-400">{row.shift?.name || 'General'}</p>
                    <p className="text-[11px] text-slate-500">{row.shift ? `${row.shift.startTime} - ${row.shift.endTime}` : '09:00 - 18:00'}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── SCOPE: TEAM (matching Image 8) ─────────────────────────────── */}
      {scope === 'team' && (
        <div className="space-y-4">
          <HrmUnderlineTabs
            tabs={[
              { value: 'reportees', label: 'Reportees', count: employees.length },
              { value: 'onleave', label: 'On Leave', count: onLeaveToday.length },
              { value: 'requests', label: 'Leave Requests', count: teamRequests.filter((r) => r.status === 'PENDING').length },
            ]}
            active={teamTab}
            onChange={setTeamTab}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <SearchableSelect value={leaveTypeFilter} onChange={(e) => setLeaveTypeFilter(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white">
              <option value="ALL">All Leave Types</option>
              {leaveTypes.map((lt) => <option key={lt.id} value={lt.id}>{lt.name}</option>)}
            </SearchableSelect>
            <div className="flex items-center gap-2">
              <HrmSegmentedTabs
                tabs={[
                  { value: 'DIRECT', label: 'Direct' },
                  { value: 'ALL', label: 'All' },
                ]}
                active={teamScope}
                onChange={setTeamScope}
              />
              {isAdmin && (
                <button onClick={() => setShowApply(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">
                  <Plus className="h-3.5 w-3.5" /> Add Request
                </button>
              )}
            </div>
          </div>

          {teamTab === 'requests' && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
              {filteredTeamRequests.length === 0 ? (
                <div className="p-6">
                  <HrmEmptyState
                    icon={Umbrella}
                    title="No data was found."
                    description="Team leave applications (including non-app-access staff entered by HR) appear here."
                    action={isAdmin ? <button onClick={() => setShowApply(true)} className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white cursor-pointer">Add Request</button> : null}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70">
                      <tr>
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Employee</th>
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Type</th>
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Period</th>
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Days</th>
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Reason</th>
                        <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Status</th>
                        <th className="px-4 py-3 text-right text-[10px] font-bold uppercase text-slate-500">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredTeamRequests.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <HrmAvatar name={r.user?.name} photo={r.user?.profilePhoto} size="xs" />
                              <div>
                                <p className="font-bold text-slate-900 dark:text-white">{r.user?.name}</p>
                                <p className="text-[10px] text-slate-500">{r.user?.empId}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-semibold">{r.leaveType?.name}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{r.startDate} → {r.endDate}</td>
                          <td className="px-4 py-3 font-bold">{r.daysCount}</td>
                          <td className="px-4 py-3 text-slate-500 max-w-xs truncate">{r.reason || '—'}</td>
                          <td className="px-4 py-3"><HrmStatusBadge status={r.status} /></td>
                          <td className="px-4 py-3 text-right">
                            {isAdmin && r.status === 'PENDING' && (
                              <div className="inline-flex gap-1.5">
                                <button onClick={() => handleReviewLeave(r.id, 'APPROVED')} className="rounded-lg bg-emerald-600 p-1.5 text-white hover:bg-emerald-700 cursor-pointer" title="Approve"><Check className="h-3.5 w-3.5" /></button>
                                <button onClick={() => handleReviewLeave(r.id, 'REJECTED')} className="rounded-lg bg-rose-600 p-1.5 text-white hover:bg-rose-700 cursor-pointer" title="Reject"><X className="h-3.5 w-3.5" /></button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {teamTab === 'onleave' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {onLeaveToday.length === 0 ? (
                <div className="col-span-full">
                  <HrmEmptyState icon={Users} title="Everyone is scheduled today" description="No approved leaves for today." />
                </div>
              ) : onLeaveToday.map((lv) => (
                <div key={lv.id} className="rounded-2xl border border-violet-200 bg-white p-4 dark:border-violet-500/30 dark:bg-slate-900 flex items-center gap-3">
                  <HrmAvatar name={lv.user?.name} photo={lv.user?.profilePhoto} size="md" />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{lv.user?.name}</p>
                    <p className="text-xs text-violet-600 dark:text-violet-300">{lv.leaveType?.name}</p>
                    <p className="text-[11px] text-slate-500">{lv.startDate} → {lv.endDate}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {teamTab === 'reportees' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {employees.map((e) => (
                <div key={e.id} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex items-center gap-3">
                  <HrmAvatar name={e.name} photo={e.profilePhoto} size="md" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">{e.empId} · {e.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">{e.profile?.department} · {e.profile?.designation}</p>
                    <span className="text-[10px] font-bold text-indigo-600">{e.hasAppAccess ? 'App Access' : 'No App Access'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── SCOPE: HOLIDAYS (matching Image 6) ─────────────────────────── */}
      {scope === 'holidays' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SearchableSelect value={holidayScope} onChange={(e) => setHolidayScope(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white">
              <option value="MY">My Holidays</option>
              <option value="ALL">All Holidays</option>
            </SearchableSelect>
          </div>
          {holidays.length === 0 ? (
            <HrmEmptyState
              icon={CalendarDays}
              title="No holiday data to display currently"
              description="Add national, festival, shift-specific or plant shutdown holidays."
              action={isAdmin ? <button onClick={() => setShowHolidayModal(true)} className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white cursor-pointer">Add Holidays</button> : null}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {holidays.map((h) => (
                <div key={h.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white">{h.name}</p>
                      <p className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                        {fmtDateDisplay(h.date)}{h.endDate && h.endDate !== h.date ? ` → ${fmtDateDisplay(h.endDate)}` : ''}
                      </p>
                    </div>
                    <HrmStatusBadge status="HOLIDAY" label={h.classification} />
                  </div>
                  {h.description && <p className="text-xs text-slate-500">{h.description}</p>}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                    <span>Applies to: <strong>{h.applicabilityType}</strong>{Array.isArray(h.applicabilityValues) && h.applicabilityValues.length > 0 ? ` (${h.applicabilityValues.join(', ')})` : ''}</span>
                    {isAdmin && (
                      <button onClick={() => handleDeleteHoliday(h.id)} className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── APPLY LEAVE MODAL (matching Images 4 & 5) ──────────────────── */}
      <HrmModal
        open={showApply}
        onClose={() => setShowApply(false)}
        title="Apply Leave"
        maxWidth="max-w-lg"
        footer={
          <>
            <button onClick={() => setShowApply(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={handleApplyLeave} className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">Submit</button>
          </>
        }
      >
        <form onSubmit={handleApplyLeave} className="space-y-4 text-xs">
          {isAdmin && (
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Employee (leave blank for self)</label>
              <SearchableSelect className={inputCls} value={applyForm.userId} onChange={(e) => setApplyForm((p) => ({ ...p, userId: e.target.value }))}>
                <option value="">Myself ({user?.name})</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{e.empId} — {e.name} {!e.hasAppAccess ? '(No App Access)' : ''}</option>
                ))}
              </SearchableSelect>
            </div>
          )}

          {/* Leave Type SearchableSelect (reusing ERP shared component) */}
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Leave type *</label>
            <SearchableSelect
              required
              value={applyForm.leaveTypeId}
              onChange={(e) => setApplyForm((p) => ({ ...p, leaveTypeId: e.target.value }))}
              searchPlaceholder="Search leave type..."
              className="w-full h-9 text-xs"
            >
              <option value="">Select leave type</option>
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.name} ({lt.isPaid ? 'Paid' : 'Unpaid'})
                </option>
              ))}
            </SearchableSelect>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">From Date *</label>
              <input type="date" className={inputCls} value={applyForm.startDate} onChange={(e) => setApplyForm((p) => ({ ...p, startDate: e.target.value, endDate: p.endDate < e.target.value ? e.target.value : p.endDate }))} />
            </div>
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">To Date *</label>
              <input type="date" disabled={applyForm.isHalfDay} className={inputCls} value={applyForm.isHalfDay ? applyForm.startDate : applyForm.endDate} onChange={(e) => setApplyForm((p) => ({ ...p, endDate: e.target.value }))} />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" checked={applyForm.isHalfDay} onChange={(e) => setApplyForm((p) => ({ ...p, isHalfDay: e.target.checked }))} />
            Half day leave
          </label>

          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Team Email ID</label>
            <input type="email" className={inputCls} value={applyForm.teamEmailId} onChange={(e) => setApplyForm((p) => ({ ...p, teamEmailId: e.target.value }))} placeholder="team@company.com" />
          </div>

          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Reason for leave</label>
            <textarea rows={3} className={inputCls} value={applyForm.reason} onChange={(e) => setApplyForm((p) => ({ ...p, reason: e.target.value }))} placeholder="Enter reason..." />
          </div>

          {isAdmin && (
            <label className="inline-flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer">
              <input type="checkbox" checked={applyForm.autoApprove} onChange={(e) => setApplyForm((p) => ({ ...p, autoApprove: e.target.checked }))} />
              Approve immediately (Admin)
            </label>
          )}
        </form>
      </HrmModal>

      {/* ── ADD HOLIDAY MODAL (matching Image 7) ───────────────────────── */}
      <HrmModal
        open={showHolidayModal}
        onClose={() => setShowHolidayModal(false)}
        title="Add Holidays"
        maxWidth="max-w-xl"
        footer={
          <>
            <button onClick={() => setShowHolidayModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={handleSaveHoliday} className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer">Save</button>
          </>
        }
      >
        <form onSubmit={handleSaveHoliday} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Name *</label>
            <input required className={inputCls} value={holidayForm.name} onChange={(e) => setHolidayForm((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. Pongal, Independence Day" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Date *</label>
              <input type="date" required className={inputCls} value={holidayForm.date} onChange={(e) => setHolidayForm((p) => ({ ...p, date: e.target.value }))} />
            </div>
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">End Date (optional)</label>
              <input type="date" className={inputCls} value={holidayForm.endDate} onChange={(e) => setHolidayForm((p) => ({ ...p, endDate: e.target.value }))} />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
            <p className="font-bold text-slate-700 dark:text-slate-200">Set holiday applicability</p>
            <div className="flex flex-wrap items-center gap-2">
              <SearchableSelect
                value={holidayForm.applicabilityType}
                onChange={(e) => setHolidayForm((p) => ({ ...p, applicabilityType: e.target.value, applicabilityValues: [] }))}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="ALL">All Employees</option>
                <option value="Shifts">Shifts</option>
                <option value="Department">Department</option>
                <option value="Location">Location</option>
              </SearchableSelect>
              {holidayForm.applicabilityType === 'Shifts' && (
                <div className="flex flex-wrap gap-1.5">
                  {shifts.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => toggleApplicabilityVal(s.name)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${holidayForm.applicabilityValues.includes(s.name) ? 'border-sky-500 bg-sky-100 text-sky-700' : 'border-slate-200 bg-white text-slate-600 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300'}`}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              {holidayForm.applicabilityType === 'Department' && (
                <div className="flex flex-wrap gap-1.5">
                  {departments.map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      onClick={() => toggleApplicabilityVal(d.name)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${holidayForm.applicabilityValues.includes(d.name) ? 'border-sky-500 bg-sky-100 text-sky-700' : 'border-slate-200 bg-white text-slate-600 dark:bg-slate-900 dark:border-slate-700 dark:text-slate-300'}`}
                    >
                      {d.name}
                    </button>
                  ))}
                </div>
              )}
              {holidayForm.applicabilityType === 'Location' && (
                <input
                  placeholder="Comma-separated locations..."
                  value={holidayForm.applicabilityValues.join(', ')}
                  onChange={(e) => setHolidayForm((p) => ({ ...p, applicabilityValues: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) }))}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              )}
            </div>
            <p className="text-[11px] text-slate-500">Note: Shift based holiday will override location based holiday.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Classification *</label>
              <SearchableSelect className={inputCls} value={holidayForm.classification} onChange={(e) => setHolidayForm((p) => ({ ...p, classification: e.target.value }))}>
                <option value="Holiday">Holiday</option>
                <option value="Restricted Holiday">Restricted Holiday</option>
                <option value="Optional">Optional</option>
                <option value="Plant Shutdown">Plant Shutdown</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Reminder email (days before)</label>
              <input type="number" min="0" className={inputCls} value={holidayForm.reminderDaysBefore} onChange={(e) => setHolidayForm((p) => ({ ...p, reminderDaysBefore: e.target.value }))} placeholder="e.g. 2" />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Description</label>
            <input className={inputCls} value={holidayForm.description} onChange={(e) => setHolidayForm((p) => ({ ...p, description: e.target.value }))} />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" checked={holidayForm.notifyViaFeeds} onChange={(e) => setHolidayForm((p) => ({ ...p, notifyViaFeeds: e.target.checked }))} className="mt-0.5" />
              <span>
                <strong className="block text-slate-800 dark:text-slate-100">Notify applicable employees via feeds</strong>
                <span className="text-[11px] text-slate-500">Publishes an instant announcement card to Employee Engagement & My Space feeds.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" checked={holidayForm.reprocessLeaves} onChange={(e) => setHolidayForm((p) => ({ ...p, reprocessLeaves: e.target.checked }))} className="mt-0.5" />
              <span>
                <strong className="block text-slate-800 dark:text-slate-100">Reprocess leave applications based on this added holiday</strong>
                <span className="text-[11px] text-slate-500">Overlapping leaves will be recalculated and balances adjusted automatically.</span>
              </span>
            </label>
          </div>
        </form>
      </HrmModal>

      {/* Leave Policies Modal */}
      <HrmModal
        open={showPolicies}
        onClose={() => setShowPolicies(false)}
        title="Leave Types & Annual Quotas"
        maxWidth="max-w-lg"
        footer={
          <>
            <button onClick={() => setShowPolicies(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={handleSavePolicies} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Save Quotas</button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {leaveTypes.map((lt) => (
            <div key={lt.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div>
                <p className="font-bold text-slate-900 dark:text-white">{lt.name} ({lt.code})</p>
                <p className="text-[11px] text-slate-500">{lt.isPaid ? 'Paid Leave' : 'Unpaid Leave'}</p>
              </div>
              <input
                type="number"
                min="0"
                step="0.5"
                value={policyEdits[lt.id] ?? lt.annualQuota}
                onChange={(e) => setPolicyEdits((p) => ({ ...p, [lt.id]: e.target.value }))}
                className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold text-right dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          ))}
        </div>
      </HrmModal>
    </div>
  );
}
