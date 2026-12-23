import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Users, Clock, CalendarDays, ClipboardList, FileText, Umbrella,
  CheckCircle2, AlertCircle, Send, Heart, Plus, Trash2, Briefcase,
  Building2, ShieldCheck, ShieldOff, ArrowRight, RefreshCw, MapPin,
  BarChart3, UserCheck, ChevronLeft, ChevronRight, Pencil,
} from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, PieChart, Pie, Cell,
} from 'recharts';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmSegmentedTabs, HrmUnderlineTabs, HrmStatusBadge,
  HrmAvatar, HrmCheckInActionButton, HrmModal, HrmEmptyState, useElapsedSeconds,
} from '../components/HrmUI';
import {
  fmtDateDisplay, fmtDateShort, fmtTime12, fmtHHMMTo12, fmtSecondsHMS,
  fmtMinutesHM, formatRole, todayIstStr, toastSuccess, toastError, extractErrMsg,
} from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';
import LeaveApplicationModal from '../components/LeaveApplicationModal';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHART_COLORS = ['#4F46E5', '#10B981', '#F59E0B', '#0EA5E9', '#8B5CF6', '#EC4899', '#EF4444'];

export default function HrmMySpacePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(user?.role);

  const [scope, setScope] = useState('my'); // my | team | org
  const [topTab, setTopTab] = useState('overview'); // overview | dashboard | calendar | delegation
  const [innerTab, setInnerTab] = useState(() => (searchParams.get('tab') === 'leave' ? 'leave' : 'activities'));
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [editingLeave, setEditingLeave] = useState(null);
  const [leaveFilter, setLeaveFilter] = useState('active'); // active | rejected
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const [data, setData] = useState(null);
  const [employees, setEmployees] = useState([]);
  const [teamBoard, setTeamBoard] = useState(null);
  const [delegations, setDelegations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [orgSearch, setOrgSearch] = useState('');
  const [orgAccessFilter, setOrgAccessFilter] = useState('ALL');
  const [calMonth, setCalMonth] = useState(() => todayIstStr().slice(0, 7));

  // Quick Feed composer
  const [feedText, setFeedText] = useState('');
  const [feedTitle, setFeedTitle] = useState('');
  const [postingFeed, setPostingFeed] = useState(false);

  // Delegation Modal
  const [showDelegModal, setShowDelegModal] = useState(false);
  const [delegForm, setDelegForm] = useState({
    delegateeId: '',
    scope: 'ALL',
    startDate: todayIstStr(),
    endDate: todayIstStr(),
    reason: '',
  });

  // Self profile edit state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [myRes, empRes, boardRes, delRes] = await Promise.allSettled([
        api.get('/hrm/my-space'),
        isViewer ? api.get('/hrm/employees') : Promise.resolve({ data: [] }),
        isViewer ? api.get('/hrm/attendance/team-board') : Promise.resolve({ data: null }),
        isViewer ? api.get('/hrm/delegations') : Promise.resolve({ data: [] }),
      ]);
      if (myRes.status === 'fulfilled') setData(myRes.value.data);
      if (empRes.status === 'fulfilled') setEmployees(Array.isArray(empRes.value.data) ? empRes.value.data : []);
      if (boardRes.status === 'fulfilled') setTeamBoard(boardRes.value.data);
      if (delRes.status === 'fulfilled') setDelegations(Array.isArray(delRes.value.data) ? delRes.value.data : []);
    } catch (err) {
      toastError('Failed to load My Space', extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [isViewer]);

  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'leave') {
      setScope('my');
      setTopTab('overview');
      setInnerTab('leave');
    } else if (qTab === 'approvals' && isViewer) {
      setScope('my');
      setTopTab('overview');
      setInnerTab('approvals');
    }
  }, [searchParams, isViewer]);

  useEffect(() => {
    if (!isViewer && scope !== 'my') setScope('my');
    if (!isViewer && !['overview', 'calendar'].includes(topTab)) setTopTab('overview');
    if (!isViewer && !['activities', 'profile', 'attendance', 'leave'].includes(innerTab)) setInnerTab('activities');
  }, [isViewer, scope, topTab, innerTab]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const attState = data?.attendanceState || { isCheckedIn: false, activeLog: null, todayCompletedMinutes: 0 };
  const { totalTodaySeconds } = useElapsedSeconds(
    attState.isCheckedIn,
    attState.activeLog?.checkIn,
    attState.todayCompletedMinutes
  );

  const emp = data?.employee;
  const shiftToday = data?.shiftToday;

  const openSelfProfileEdit = () => {
    setProfileForm({
      contactNo: emp?.contactNo || '',
      presentAddress: emp?.presentAddress || '',
      permanentAddress: emp?.permanentAddress || '',
      bloodGroup: emp?.bloodGroup || '',
      personalEmail: emp?.profile?.personalEmail || '',
      maritalStatus: emp?.profile?.maritalStatus || '',
      emergencyContactName: emp?.profile?.emergencyContactName || '',
      emergencyContactRelation: emp?.profile?.emergencyContactRelation || '',
      emergencyContactPhone: emp?.profile?.emergencyContactPhone || '',
    });
    setEditingProfile(true);
  };

  const saveSelfProfile = async () => {
    if (!emp?.id) return;
    setSavingProfile(true);
    try {
      await api.patch(`/hrm/employees/${emp.id}`, profileForm);
      toastSuccess('Profile updated & synced to database');
      setEditingProfile(false);
      loadData();
    } catch (err) {
      toastError('Update failed', extractErrMsg(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePostFeed = async (e) => {
    e.preventDefault();
    if (!feedText.trim()) return;
    setPostingFeed(true);
    try {
      await api.post('/hrm/announcements', {
        title: feedTitle.trim() || 'Team Update',
        content: feedText.trim(),
        category: 'FEED',
      });
      setFeedTitle('');
      setFeedText('');
      toastSuccess('Posted to team feed');
      loadData();
    } catch (err) {
      toastError('Failed to post', extractErrMsg(err));
    } finally {
      setPostingFeed(false);
    }
  };

  const handleReviewLeave = async (id, action, reasonText = '') => {
    try {
      await api.patch(`/hrm/leave-requests/${id}/review`, { action, rejectionReason: reasonText || undefined });
      toastSuccess(
        action === 'APPROVED' ? 'Leave accepted & deducted from balance' : action === 'REJECTED' ? 'Leave rejected (not taken)' : `Leave ${action.toLowerCase()}`,
        'Employee notification sent.'
      );
      setRejectTarget(null);
      setRejectReason('');
      loadData();
    } catch (err) {
      toastError('Action failed', extractErrMsg(err));
    }
  };

  const handleDeleteLeave = async (id) => {
    try {
      await api.delete(`/hrm/leave-requests/${id}`);
      toastSuccess('Leave request removed');
      loadData();
    } catch (err) {
      toastError('Remove failed', extractErrMsg(err));
    }
  };

  const handleReviewTimesheet = async (id, action) => {
    try {
      await api.patch(`/hrm/timesheets/${id}/review`, { action });
      toastSuccess(`Timesheet ${action.toLowerCase()}`);
      loadData();
    } catch (err) {
      toastError('Action failed', extractErrMsg(err));
    }
  };

  const handleCreateDelegation = async (e) => {
    e.preventDefault();
    try {
      await api.post('/hrm/delegations', delegForm);
      toastSuccess('Delegation saved');
      setShowDelegModal(false);
      setDelegForm({ delegateeId: '', scope: 'ALL', startDate: todayIstStr(), endDate: todayIstStr(), reason: '' });
      loadData();
    } catch (err) {
      toastError('Failed to save delegation', extractErrMsg(err));
    }
  };

  const handleDeleteDelegation = async (id) => {
    try {
      await api.delete(`/hrm/delegations/${id}`);
      toastSuccess('Delegation removed');
      loadData();
    } catch (err) {
      toastError('Failed to remove', extractErrMsg(err));
    }
  };

  const filteredOrgEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (orgAccessFilter === 'WITH' && !e.hasAppAccess) return false;
      if (orgAccessFilter === 'WITHOUT' && e.hasAppAccess) return false;
      if (orgSearch.trim()) {
        const q = orgSearch.toLowerCase();
        return [e.name, e.empId, e.role, e.profile?.department, e.profile?.designation, e.email]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      }
      return true;
    });
  }, [employees, orgAccessFilter, orgSearch]);

  const deptChartData = useMemo(() => {
    const map = new Map();
    employees.forEach((e) => {
      const d = e.profile?.department || 'Production';
      map.set(d, (map.get(d) || 0) + 1);
    });
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [employees]);

  const accessPieData = useMemo(() => [
    { name: 'With App Access', value: employees.filter((e) => e.hasAppAccess).length },
    { name: 'Without App Access', value: employees.filter((e) => !e.hasAppAccess).length },
  ], [employees]);

  // Build calendar grid for calMonth
  const calendarCells = useMemo(() => {
    const [yr, mo] = calMonth.split('-').map(Number);
    const first = new Date(Date.UTC(yr, mo - 1, 1));
    const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    const startPad = first.getUTCDay();
    const cells = [];
    for (let i = 0; i < startPad; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push(`${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
    }
    return cells;
  }, [calMonth]);

  const shiftMonth = (delta) => {
    const [yr, mo] = calMonth.split('-').map(Number);
    const d = new Date(Date.UTC(yr, mo - 1 + delta, 1));
    setCalMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  if (loading && !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-14 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />)}
        </div>
        <div className="h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
      </div>
    );
  }

  const totalPendingApprovals =
    (data?.approvals?.leaves?.length || 0) +
    (data?.approvals?.timesheets?.length || 0) +
    (data?.approvals?.hrRequests?.filter((r) => ['OPEN', 'IN_PROGRESS'].includes(r.status)).length || 0);

  return (
    <div className="space-y-5">
      {/* Clean CRM-Style Header Bar */}
      <HrmPageHeader
        icon={Users}
        title="My Space"
        badge="HRM"
        subtitle={isViewer ? 'Manage attendance, leave, time logs and your team.' : 'Your personal attendance check-in/out and work schedule.'}
        rightContent={
          <div className="flex flex-wrap items-center gap-2">
            <HrmSegmentedTabs
              tabs={[
                { value: 'my', label: 'My Space' },
                ...(isViewer ? [
                  { value: 'team', label: 'Team' },
                  { value: 'org', label: 'Organization' },
                ] : []),
              ]}
              active={scope}
              onChange={setScope}
            />
            <HrmCheckInActionButton
              isCheckedIn={attState.isCheckedIn}
              activeLog={attState.activeLog}
              onClick={() => navigate('/hrm/attendance')}
            />
          </div>
        }
      />

      {/* ── SCOPE: TEAM ─────────────────────────────────────────────────── */}
      {isViewer && scope === 'team' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Checked In</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-800 dark:text-emerald-200">{teamBoard?.counts?.checkedIn ?? 0}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Yet to Check-in</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-800 dark:text-amber-200">{teamBoard?.counts?.yetToCheckIn ?? 0}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500">Checked Out</p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white">{teamBoard?.counts?.checkedOut ?? 0}</p>
            </div>
            <div className="rounded-2xl border border-violet-200 bg-violet-50/70 p-4 dark:border-violet-500/30 dark:bg-violet-500/10">
              <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">On Leave</p>
              <p className="mt-1 text-2xl font-extrabold text-violet-800 dark:text-violet-200">{teamBoard?.counts?.onLeave ?? 0}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              { key: 'checkedIn', title: 'Checked In', tone: 'border-emerald-200 dark:border-emerald-500/30', dot: 'bg-emerald-500' },
              { key: 'yetToCheckIn', title: 'Yet to check-in', tone: 'border-amber-200 dark:border-amber-500/30', dot: 'bg-amber-500' },
              { key: 'checkedOut', title: 'Checked Out', tone: 'border-slate-200 dark:border-slate-800', dot: 'bg-slate-400' },
              { key: 'onLeave', title: 'On Leave', tone: 'border-violet-200 dark:border-violet-500/30', dot: 'bg-violet-500' },
            ].map((col) => {
              const list = teamBoard?.[col.key] || [];
              return (
                <div key={col.key} className={`rounded-2xl border ${col.tone} bg-white dark:bg-slate-900 flex flex-col max-h-[520px]`}>
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-4 py-3">
                    <span className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                      <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                      {col.title}
                    </span>
                    <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {list.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
                    {list.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-400">No employees</p>
                    ) : list.map((m) => (
                      <div key={m.id} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                        <div className="flex items-center gap-2.5">
                          <HrmAvatar name={m.name} photo={m.profilePhoto} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                              {m.empId} · {m.name}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {m.shift?.name || 'General'} · {m.shift ? `${fmtHHMMTo12(m.shift.startTime)} - ${fmtHHMMTo12(m.shift.endTime)}` : '9:00 AM - 6:00 PM'}
                            </p>
                          </div>
                        </div>
                        {m.activeLog?.checkIn && (
                          <p className="mt-2 flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            <Clock className="h-3 w-3" /> In at {fmtTime12(m.activeLog.checkIn)}
                            {m.activeLog.checkInLocation && <span className="truncate text-slate-400">· {m.activeLog.checkInLocation}</span>}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── SCOPE: ORGANIZATION ─────────────────────────────────────────── */}
      {isViewer && scope === 'org' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={orgSearch}
                onChange={(e) => setOrgSearch(e.target.value)}
                placeholder="Search employees by name, ID, dept..."
                className="w-64 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <SearchableSelect
                value={orgAccessFilter}
                onChange={(e) => setOrgAccessFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="ALL">All Employees ({employees.length})</option>
                <option value="WITH">With App Access ({employees.filter((e) => e.hasAppAccess).length})</option>
                <option value="WITHOUT">Without App Access ({employees.filter((e) => !e.hasAppAccess).length})</option>
              </SearchableSelect>
            </div>
            <button
              type="button"
              onClick={() => navigate('/hrm/onboarding')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
            >
              Manage in Onboarding <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredOrgEmployees.map((e) => (
              <div key={e.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs hover:shadow-md transition-all dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-start gap-3">
                  <HrmAvatar name={e.name} photo={e.profilePhoto} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">{e.name}</p>
                    <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                      {e.profile?.designation || formatRole(e.role)}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {e.empId || '—'} · {e.profile?.department || 'Production'}
                    </p>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${e.hasAppAccess ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'}`}>
                    {e.hasAppAccess ? <ShieldCheck className="h-3 w-3" /> : <ShieldOff className="h-3 w-3" />}
                    {e.hasAppAccess ? 'App Access' : 'No Access'}
                  </span>
                  <span className="text-slate-500 truncate">{e.contactNo || e.email}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── SCOPE: MY SPACE ─────────────────────────────────────────────── */}
      {scope === 'my' && (
        <>
          <HrmUnderlineTabs
            tabs={[
              { value: 'overview', label: 'Overview' },
              ...(isViewer ? [{ value: 'dashboard', label: 'Dashboard' }] : []),
              { value: 'calendar', label: 'Calendar' },
              ...(isViewer ? [{ value: 'delegation', label: 'Delegation', count: delegations.length }] : []),
            ]}
            active={topTab}
            onChange={setTopTab}
          />

          {/* TOP TAB: OVERVIEW */}
          {topTab === 'overview' && (
            <div className="space-y-4">
              {/* 4 Clean CRM-Style KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {/* Profile Status Card */}
                <div className={`rounded-xl border p-4 bg-white dark:bg-slate-900 shadow-sm flex items-center gap-3.5 ${
                  attState.isCheckedIn
                    ? 'border-emerald-200 dark:border-emerald-800/70 bg-gradient-to-br from-emerald-500/5 to-transparent'
                    : 'border-slate-200 dark:border-slate-800'
                }`}>
                  <HrmAvatar name={emp?.name || user?.name} photo={emp?.profilePhoto} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{emp?.name || user?.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {emp?.profile?.designation || formatRole(user?.role)} • {emp?.empId || 'ID'}
                      </p>
                    </div>
                    <div className="mt-2">
                      {attState.isCheckedIn ? (
                        <HrmStatusBadge status="CHECKED_IN" label="Checked In" />
                      ) : attState.todayLogs?.length > 0 ? (
                        <HrmStatusBadge status="CHECKED_OUT" label="Checked Out" />
                      ) : (
                        <HrmStatusBadge status="YET_TO_CHECK_IN" label="Yet to Check-in" />
                      )}
                    </div>
                  </div>
                </div>

                {/* Hours today live ticking */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-emerald-500/10 to-teal-500/5 bg-white dark:bg-slate-900 p-4 shadow-sm">
                  <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Hours today</p>
                  <p className={`mt-1.5 font-mono text-2xl font-black tracking-tight tabular-nums ${attState.isCheckedIn ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>
                    {fmtSecondsHMS(totalTodaySeconds)}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                    {shiftToday ? `${shiftToday.name}, ${fmtHHMMTo12(shiftToday.startTime)} - ${fmtHHMMTo12(shiftToday.endTime)}` : 'General, 9:00 AM - 6:00 PM'}
                  </p>
                </div>

                {/* Absent this week */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-rose-500/10 to-pink-500/5 bg-white dark:bg-slate-900 p-4 shadow-sm">
                  <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Absent this week</p>
                  <p className="mt-1.5 text-2xl font-black tracking-tight text-rose-600 dark:text-rose-400">
                    {data?.absentThisWeek?.count ?? 0} {data?.absentThisWeek?.count === 1 ? 'day' : 'days'}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                    {(data?.absentThisWeek?.dates || []).length > 0
                      ? data.absentThisWeek.dates.map(fmtDateShort).join(' and ')
                      : 'No absences this week'}
                  </p>
                </div>

                {/* Reportees (Admin & Supervisor only) */}
                {isViewer && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-indigo-500/10 to-violet-500/5 bg-white dark:bg-slate-900 p-4 shadow-sm">
                  <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Reportees</p>
                  <p className="mt-1.5 text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                    {data?.reportees?.length ?? 0} shown
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                    {(data?.reportees || []).slice(0, 2).map((r) => r.empId || r.name).join(' and ') || 'No direct reportees'}
                  </p>
                </div>
                )}
              </div>

              {/* Banner Alert if no time log today (Admin & Supervisor only) */}
              {isViewer && (data?.timeLogStatus?.todayEntries || 0) === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  <span className="flex items-center gap-2 font-semibold">
                    <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                    You are yet to submit your time logs today!
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/hrm/time-logs')}
                    className="font-bold text-amber-900 underline underline-offset-2 hover:text-amber-700 dark:text-amber-200 cursor-pointer"
                  >
                    Log time
                  </button>
                </div>
              )}

              {/* Main 2-Column Content Grid matching Image 1 & 2 */}
              <div className="grid grid-cols-1 xl:grid-cols-[1fr_290px] gap-4 items-start">
                <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden min-w-0">
                  <div className="px-4 sm:px-5 pt-3.5 border-b border-slate-100 dark:border-slate-800 overflow-x-auto scrollbar-thin">
                    <div className="flex items-center gap-5 min-w-max">
                      {[
                        { value: 'activities', label: 'Activities' },
                        { value: 'profile', label: 'Profile' },
                        { value: 'attendance', label: 'Attendance' },
                        { value: 'leave', label: 'Leave' },
                        ...(isViewer ? [
                          { value: 'feeds', label: 'Feeds' },
                          { value: 'approvals', label: 'Approvals', count: totalPendingApprovals },
                          { value: 'timelogs', label: 'Time Logs' },
                          { value: 'timesheets', label: 'Timesheets' },
                          { value: 'jobs', label: 'Jobs' },
                        ] : []),
                      ].map((t) => (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => setInnerTab(t.value)}
                          className={`pb-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                            innerTab === t.value
                              ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                          }`}
                        >
                          {t.label}
                          {t.count > 0 && (
                            <span className="rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 px-1.5 text-[9px] font-bold">
                              {t.count}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 sm:p-5">
                    {/* ACTIVITIES: Work Schedule + Reportees */}
                    {innerTab === 'activities' && (
                      <div className="space-y-5">
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Work Schedule</h3>
                            <span className="text-xs font-medium text-slate-400">
                              {fmtDateDisplay(data?.weekStart)} – {fmtDateDisplay(data?.weekEnd)}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                            {(data?.workSchedule || []).map((day) => {
                              const isToday = day.date === data?.today;
                              const cardTint =
                                isToday ? 'border-indigo-500 bg-gradient-to-br from-indigo-50 to-violet-50 ring-2 ring-indigo-500/20 dark:from-indigo-500/20 dark:to-violet-500/15' :
                                day.status === 'WEEKEND' ? 'border-amber-200 bg-amber-50/60 dark:border-amber-500/25 dark:bg-amber-500/10' :
                                day.status === 'ABSENT' ? 'border-rose-200 bg-rose-50/60 dark:border-rose-500/25 dark:bg-rose-500/10' :
                                day.status === 'PRESENT' || day.status === 'CHECKED_IN' ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/25 dark:bg-emerald-500/10' :
                                day.status === 'HOLIDAY' ? 'border-sky-200 bg-sky-50/60 dark:border-sky-500/25 dark:bg-sky-500/10' :
                                day.status === 'LEAVE' ? 'border-fuchsia-200 bg-fuchsia-50/60 dark:border-fuchsia-500/25 dark:bg-fuchsia-500/10' :
                                'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70';
                              return (
                                <div
                                  key={day.date}
                                  className={`rounded-2xl border p-3 text-center transition-all hover:shadow-sm ${cardTint}`}
                                >
                                  <p className="text-[11px] font-bold text-slate-500">{DAY_NAMES[day.dayOfWeek]}</p>
                                  <p className={`mt-1 text-xl font-black ${isToday ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-900 dark:text-white'}`}>{day.date.slice(8, 10)}</p>
                                  <div className="mt-2">
                                    <HrmStatusBadge
                                      status={day.status}
                                      label={day.status === 'CHECKED_IN' ? 'LIVE' : day.status === 'HOLIDAY' ? 'HOLIDAY' : day.status}
                                      className="text-[9px] px-2"
                                    />
                                  </div>
                                  {day.workedMinutes > 0 && (
                                    <p className="mt-1.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400">
                                      {fmtMinutesHM(day.workedMinutes)}h
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {isViewer && (
                        <div>
                          <div className="flex items-center justify-between mb-3">
                            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Reportees</h3>
                            <button
                              type="button"
                              onClick={() => setScope('team')}
                              className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                            >
                              View all
                            </button>
                          </div>
                          <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800">
                            <table className="w-full text-xs">
                              <thead className="bg-slate-50 dark:bg-slate-800/70">
                                <tr>
                                  <th className="px-4 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">ID</th>
                                  <th className="px-4 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Name</th>
                                  <th className="px-4 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Shift</th>
                                  <th className="px-4 py-2.5 text-left font-bold uppercase tracking-wider text-[10px] text-slate-500">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {(data?.reportees || []).length === 0 ? (
                                  <tr>
                                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">No reportees assigned.</td>
                                  </tr>
                                ) : (data?.reportees || []).map((r) => (
                                  <tr key={r.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                                    <td className="px-4 py-3 font-mono font-semibold text-slate-500">{r.empId}</td>
                                    <td className="px-4 py-3">
                                      <div className="flex items-center gap-2">
                                        <HrmAvatar name={r.name} photo={r.profilePhoto} size="xs" />
                                        <span className="font-bold text-slate-800 dark:text-slate-100">{r.name}</span>
                                      </div>
                                    </td>
                                    <td className="px-4 py-3 text-slate-500">{r.shiftName || '—'}</td>
                                    <td className="px-4 py-3">
                                      <HrmStatusBadge status={r.status} />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                        )}
                      </div>
                    )}

                    {/* FEEDS */}
                    {isViewer && innerTab === 'feeds' && (
                      <div className="space-y-4">
                        {isAdmin && (
                        <form onSubmit={handlePostFeed} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
                          <input
                            type="text"
                            value={feedTitle}
                            onChange={(e) => setFeedTitle(e.target.value)}
                            placeholder="Title (optional)..."
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          />
                          <textarea
                            rows={2}
                            value={feedText}
                            onChange={(e) => setFeedText(e.target.value)}
                            placeholder="Share an update, appreciation, or announcement with your team..."
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                          />
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={postingFeed || !feedText.trim()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                            >
                              <Send className="h-3.5 w-3.5" /> Post Update
                            </button>
                          </div>
                        </form>
                        )}
                        <div className="space-y-3">
                          {(data?.announcements || []).map((a) => (
                            <div key={a.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-sm font-bold text-slate-900 dark:text-white">{a.title}</p>
                                  <p className="text-[11px] text-slate-400">{a.authorName || 'HR Admin'} · {fmtDateDisplay(a.createdAt)}</p>
                                </div>
                                <HrmStatusBadge status={a.category === 'EVENT' ? 'HOLIDAY' : 'IN_PROGRESS'} label={a.category} />
                              </div>
                              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">{a.content}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* PROFILE */}
                    {innerTab === 'profile' && (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3 flex-wrap">
                          <div className="flex items-center gap-3">
                            <HrmAvatar name={emp?.name} photo={emp?.profilePhoto} size="xl" />
                            <div>
                              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">{emp?.name}</h3>
                              <p className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold">
                                {emp?.profile?.designation} · {emp?.profile?.department}
                              </p>
                              <p className="text-[11px] text-slate-500">Emp ID: {emp?.empId} · Joined: {fmtDateDisplay(emp?.doj)}</p>
                            </div>
                          </div>
                          {isAdmin && (
                          <button
                            type="button"
                            onClick={openSelfProfileEdit}
                            className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 cursor-pointer"
                          >
                            Edit My Details
                          </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                          {[
                            ['Email', emp?.email],
                            ['Personal Email', emp?.profile?.personalEmail],
                            ['Phone', emp?.contactNo],
                            ['Blood Group', emp?.bloodGroup],
                            ['Gender', emp?.gender],
                            ['Work Location', emp?.profile?.workLocation],
                            ['Employment Type', emp?.profile?.employmentType?.replace(/_/g, ' ')],
                            ['Default Shift', emp?.profile?.defaultShift ? `${emp.profile.defaultShift.name} (${emp.profile.defaultShift.startTime}-${emp.profile.defaultShift.endTime})` : '—'],
                            ['Reporting Manager', emp?.profile?.reportingManager?.name || '—'],
                            ['Emergency Contact', emp?.profile?.emergencyContactName ? `${emp.profile.emergencyContactName} (${emp.profile.emergencyContactPhone || ''})` : emp?.fatherContact],
                            ['Present Address', emp?.presentAddress],
                            ['Permanent Address', emp?.permanentAddress],
                          ].map(([k, v]) => (
                            <div key={k} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</p>
                              <p className="mt-1 font-semibold text-slate-800 dark:text-slate-200 break-words">{v || '—'}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* APPROVALS */}
                    {innerTab === 'approvals' && (
                      <div className="space-y-4">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                          Pending Leave Requests ({data?.approvals?.leaves?.length || 0})
                        </h4>
                        {(data?.approvals?.leaves || []).length === 0 ? (
                          <p className="text-xs text-slate-400">No pending leave approvals.</p>
                        ) : (
                          <div className="space-y-2">
                            {data.approvals.leaves.map((lv) => (
                              <div key={lv.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                                <div>
                                  <p className="text-xs font-bold text-slate-800 dark:text-white">{lv.user?.name} · {lv.leaveType?.name}</p>
                                  <p className="text-[11px] text-slate-500">{lv.startDate} to {lv.endDate} ({lv.daysCount}d) — {lv.reason || 'No reason'}</p>
                                </div>
                                {isViewer && (
                                  <div className="flex items-center gap-1.5">
                                    <button onClick={() => handleReviewLeave(lv.id, 'APPROVED')} className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer">Accept</button>
                                    <button onClick={() => { setRejectTarget(lv); setRejectReason(''); }} className="rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer">Reject</button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 pt-2">
                          Pending Timesheets ({data?.approvals?.timesheets?.length || 0})
                        </h4>
                        {(data?.approvals?.timesheets || []).length === 0 ? (
                          <p className="text-xs text-slate-400">No pending timesheet approvals.</p>
                        ) : (
                          <div className="space-y-2">
                            {data.approvals.timesheets.map((ts) => (
                              <div key={ts.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                                <div>
                                  <p className="text-xs font-bold text-slate-800 dark:text-white">{ts.user?.name} · {ts.weekStart} to {ts.weekEnd}</p>
                                  <p className="text-[11px] text-slate-500">Total: {ts.totalHours}h (Billable: {ts.billableHours}h)</p>
                                </div>
                                {isAdmin && (
                                  <div className="flex items-center gap-1.5">
                                    <button onClick={() => handleReviewTimesheet(ts.id, 'APPROVED')} className="rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer">Approve</button>
                                    <button onClick={() => handleReviewTimesheet(ts.id, 'REJECTED')} className="rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-700 cursor-pointer">Reject</button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* LEAVE (available to ALL 8 roles for own leave; Edit only for Admin & Supervisor) */}
                    {innerTab === 'leave' && (() => {
                      const allMyLeaves = Array.isArray(data?.myLeaveRequests) ? data.myLeaveRequests : [];
                      const activeMyLeaves = allMyLeaves.filter((r) => r.status !== 'REJECTED' && r.status !== 'CANCELLED');
                      const rejectedMyLeaves = allMyLeaves.filter((r) => r.status === 'REJECTED');
                      const shownLeaves = leaveFilter === 'rejected' ? rejectedMyLeaves : activeMyLeaves;
                      return (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">My Leave Balance</h4>
                            <p className="text-[11px] text-slate-500">Leave balance is deducted only after Admin or Supervisor accepts your request.</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => { setEditingLeave(null); setShowLeaveModal(true); }}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer transition"
                            >
                              <Plus className="h-3.5 w-3.5" /> Apply Leave
                            </button>
                            {isViewer && (
                              <button
                                type="button"
                                onClick={() => navigate('/hrm/leave-tracker')}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                Leave Tracker <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {(data?.leaveBalances || []).map((b) => (
                            <div key={b.id} className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 bg-white dark:bg-slate-900">
                              <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{b.leaveType?.name}</p>
                              <div className="mt-2 flex items-center justify-between text-xs">
                                <span className="text-slate-500">Available</span>
                                <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{b.available}</span>
                              </div>
                              <div className="mt-1 flex items-center justify-between text-xs">
                                <span className="text-slate-500">Taken</span>
                                <span className="font-semibold text-slate-700 dark:text-slate-300">{b.used}</span>
                              </div>
                              {Number(b.pending || 0) > 0 && (
                                <p className="mt-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                  {b.pending}d pending approval
                                </p>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="space-y-2.5 pt-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">My Leave Requests</h4>
                            <div className="inline-flex items-center gap-1 rounded-full bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setLeaveFilter('active')}
                                className={`rounded-full px-2.5 py-1 font-bold cursor-pointer ${leaveFilter === 'active' ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-950 dark:text-blue-400' : 'text-slate-500'}`}
                              >
                                Active ({activeMyLeaves.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => setLeaveFilter('rejected')}
                                className={`rounded-full px-2.5 py-1 font-bold cursor-pointer ${leaveFilter === 'rejected' ? 'bg-white text-rose-600 shadow-xs dark:bg-slate-950 dark:text-rose-400' : 'text-slate-500'}`}
                              >
                                Rejected ({rejectedMyLeaves.length})
                              </button>
                            </div>
                          </div>

                          {shownLeaves.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400 dark:border-slate-800">
                              {leaveFilter === 'rejected' ? 'No rejected leave requests.' : 'No active leave requests.'}
                            </p>
                          ) : (
                            <div className="space-y-2">
                              {shownLeaves.map((r) => (
                                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="font-bold text-slate-900 dark:text-white">{r.leaveType?.name} · {r.daysCount} day(s)</p>
                                      <HrmStatusBadge status={r.status} label={r.status === 'PENDING' ? 'PENDING APPROVAL' : r.status === 'REJECTED' ? 'REJECTED — NOT TAKEN' : r.status} />
                                    </div>
                                    <p className="text-[11px] text-slate-500 mt-0.5">{r.startDate} → {r.endDate}{r.reason ? ` · ${r.reason}` : ''}</p>
                                    {r.status === 'REJECTED' && r.rejectionReason && (
                                      <p className="text-[11px] font-semibold text-rose-600 mt-0.5">Reason: {r.rejectionReason}</p>
                                    )}
                                  </div>
                                  {isViewer && (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => { setEditingLeave(r); setShowLeaveModal(true); }}
                                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                        title="Edit my leave"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteLeave(r.id)}
                                        className="rounded-lg border border-transparent p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer dark:hover:bg-rose-950/40"
                                        title="Remove leave request"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      );
                    })()}

                    {/* ATTENDANCE */}
                    {innerTab === 'attendance' && (
                      <div className="space-y-3">
                        <p className="text-xs text-slate-500">Today's check-in/out records:</p>
                        {(attState.todayLogs || []).length === 0 ? (
                          <p className="text-xs text-slate-400">No check-in logged today.</p>
                        ) : (attState.todayLogs || []).map((lg) => (
                          <div key={lg.id} className="rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-bold text-emerald-600">In: {fmtTime12(lg.checkIn)}</span>
                              <span className="mx-2 text-slate-300">|</span>
                              <span className={lg.checkOut ? 'font-bold text-rose-600' : 'text-emerald-600 font-semibold'}>
                                {lg.checkOut ? `Out: ${fmtTime12(lg.checkOut)}` : 'Running...'}
                              </span>
                              {lg.checkInLocation && (
                                <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                                  <MapPin className="h-3 w-3" /> {lg.checkInLocation}
                                </p>
                              )}
                            </div>
                            <HrmStatusBadge status={lg.status || 'PRESENT'} />
                          </div>
                        ))}
                        <button onClick={() => navigate('/hrm/attendance')} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer">
                          Open Attendance & Check-in <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {/* TIME LOGS / TIMESHEETS */}
                    {(innerTab === 'timelogs' || innerTab === 'timesheets') && (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                          <p className="text-xs text-slate-500">Today's Logged Hours</p>
                          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                            {Number(data?.timeLogStatus?.todayLoggedHours || 0).toFixed(2)} Hrs
                          </p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            Weekly Timesheet Status: <HrmStatusBadge status={data?.timeLogStatus?.currentWeekTimesheetStatus || 'DRAFT'} />
                          </p>
                        </div>
                        <button onClick={() => navigate('/hrm/time-logs')} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer">
                          Open Time Logs & Timesheets <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {/* JOBS */}
                    {innerTab === 'jobs' && (
                      <div className="space-y-3">
                        {(data?.openJobs || []).length === 0 ? (
                          <HrmEmptyState icon={Briefcase} title="No open positions right now" description="HR Admin can publish internal job openings from Employee Engagement." />
                        ) : (data?.openJobs || []).map((job) => (
                          <div key={job.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-white">{job.title}</p>
                              <p className="text-xs text-slate-500">{job.department} · {job.location} · {job.openPositions} opening(s)</p>
                            </div>
                            <HrmStatusBadge status={job.status} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Right Sidebar: Clean CRM-Style Quick Actions Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1 mb-1">Quick actions</h3>
                  {[
                    { label: attState.isCheckedIn ? 'Check out now' : 'Check in now', icon: Clock, onClick: () => navigate('/hrm/attendance'), tone: attState.isCheckedIn ? 'text-rose-600 bg-rose-50 dark:bg-rose-950/50 dark:text-rose-300' : 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-300' },
                    { label: 'Apply leave', icon: Umbrella, onClick: () => { setEditingLeave(null); setShowLeaveModal(true); }, tone: 'text-sky-600 bg-sky-50 dark:bg-sky-950/50 dark:text-sky-300' },
                    ...(isViewer ? [
                      { label: 'Review approvals', icon: ClipboardList, onClick: () => setInnerTab('approvals'), count: totalPendingApprovals, tone: 'text-blue-600 bg-blue-50 dark:bg-blue-950/50 dark:text-blue-300' },
                      { label: 'Leave tracker', icon: Umbrella, onClick: () => navigate('/hrm/leave-tracker'), tone: 'text-sky-600 bg-sky-50 dark:bg-sky-950/50 dark:text-sky-300' },
                      { label: 'Time logs & sheets', icon: FileText, onClick: () => navigate('/hrm/time-logs'), tone: 'text-violet-600 bg-violet-50 dark:bg-violet-950/50 dark:text-violet-300' },
                    ] : []),
                    ...(isAdmin ? [
                      { label: 'Add time log', icon: Clock, onClick: () => navigate('/hrm/time-logs?add=1'), tone: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-300' },
                      { label: 'Onboard employee', icon: UserCheck, onClick: () => navigate('/hrm/onboarding?new=1'), tone: 'text-teal-600 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300' },
                    ] : []),
                  ].map((qa) => (
                    <button
                      key={qa.label}
                      type="button"
                      onClick={qa.onClick}
                      className="flex w-full items-center justify-between gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-xs font-semibold text-slate-700 hover:border-slate-200 hover:bg-slate-50 dark:text-slate-200 dark:hover:border-slate-700 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${qa.tone}`}>
                          <qa.icon className="h-3.5 w-3.5" />
                        </span>
                        {qa.label}
                      </span>
                      {qa.count > 0 && (
                        <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                          {qa.count}
                        </span>
                      )}
                    </button>
                  ))}

                  {(data?.upcomingHolidays || []).length > 0 && (
                    <div className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">Upcoming Holidays</p>
                      {data.upcomingHolidays.slice(0, 3).map((h) => (
                        <div key={h.id} className="rounded-xl bg-sky-50/70 dark:bg-sky-500/10 px-3 py-2 text-[11px]">
                          <p className="font-bold text-sky-800 dark:text-sky-300 truncate">{h.name}</p>
                          <p className="text-sky-600/80 dark:text-sky-400">{fmtDateDisplay(h.date)}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TOP TAB: DASHBOARD */}
          {topTab === 'dashboard' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-indigo-600" /> Workforce by Department
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={deptChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#4F46E5" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" /> App Access Control Split
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={accessPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={85} label>
                        {accessPieData.map((entry, idx) => (
                          <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {/* TOP TAB: CALENDAR */}
          {topTab === 'calendar' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {new Date(`${calMonth}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
                </h3>
                <div className="flex items-center gap-1.5">
                  <button onClick={() => shiftMonth(-1)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 dark:border-slate-700 cursor-pointer"><ChevronLeft className="h-4 w-4" /></button>
                  <button onClick={() => setCalMonth(todayIstStr().slice(0, 7))} className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 cursor-pointer">Today</button>
                  <button onClick={() => shiftMonth(1)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 dark:border-slate-700 cursor-pointer"><ChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-bold uppercase text-slate-400">
                {DAY_NAMES.map((d) => <div key={d}>{d}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {calendarCells.map((dateStr, idx) => {
                  if (!dateStr) return <div key={`pad-${idx}`} className="h-16 sm:h-20 rounded-xl bg-slate-50/50 dark:bg-slate-800/20" />;
                  const isToday = dateStr === todayIstStr();
                  const hol = (data?.upcomingHolidays || []).find((h) => h.date <= dateStr && (h.endDate || h.date) >= dateStr);
                  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
                  const isWknd = dow === 0 || dow === 6;
                  return (
                    <div
                      key={dateStr}
                      className={`h-16 sm:h-20 rounded-xl border p-2 flex flex-col justify-between text-xs ${
                        isToday ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/15' :
                        hol ? 'border-sky-200 bg-sky-50/70 dark:bg-sky-500/10 dark:border-sky-500/30' :
                        isWknd ? 'border-amber-100 bg-amber-50/40 dark:bg-amber-500/5 dark:border-slate-800' :
                        'border-slate-100 bg-white dark:border-slate-800 dark:bg-slate-900'
                      }`}
                    >
                      <span className={`font-bold ${isToday ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-700 dark:text-slate-300'}`}>
                        {dateStr.slice(8, 10)}
                      </span>
                      {hol && <span className="text-[9px] font-bold text-sky-700 dark:text-sky-300 truncate">{hol.name}</span>}
                      {!hol && isWknd && <span className="text-[9px] font-semibold text-amber-600">Weekend</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TOP TAB: DELEGATION */}
          {isViewer && topTab === 'delegation' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Approval Delegations</h3>
                  <p className="text-xs text-slate-500">Temporarily delegate leave, attendance or timesheet approvals to a colleague.</p>
                </div>
                {isAdmin && (
                <button
                  type="button"
                  onClick={() => setShowDelegModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Delegation
                </button>
                )}
              </div>
              {delegations.length === 0 ? (
                <HrmEmptyState icon={Users} title="No active delegations" description="Create a delegation rule when you are away or on shift leave." />
              ) : (
                <div className="space-y-2.5">
                  {delegations.map((dl) => (
                    <div key={dl.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">
                          {dl.delegator?.name} → {dl.delegatee?.name}
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          Scope: <span className="font-semibold">{dl.scope}</span> · {dl.startDate} to {dl.endDate} {dl.reason ? `· ${dl.reason}` : ''}
                        </p>
                      </div>
                      {isAdmin && (
                      <button onClick={() => handleDeleteDelegation(dl.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer">
                        <Trash2 className="h-4 w-4" />
                      </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Self-Profile Edit Modal */}
      <HrmModal
        open={editingProfile}
        onClose={() => setEditingProfile(false)}
        title="Edit My Profile"
        subtitle="Updates sync directly with User Management & HRM database."
        footer={
          <>
            <button onClick={() => setEditingProfile(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={saveSelfProfile} disabled={savingProfile} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer">
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {[
            ['contactNo', 'Phone Number'],
            ['personalEmail', 'Personal Email'],
            ['bloodGroup', 'Blood Group'],
            ['maritalStatus', 'Marital Status'],
            ['emergencyContactName', 'Emergency Contact Name'],
            ['emergencyContactRelation', 'Relation'],
            ['emergencyContactPhone', 'Emergency Phone'],
          ].map(([k, label]) => (
            <label key={k} className="space-y-1">
              <span className="font-semibold text-slate-600 dark:text-slate-300">{label}</span>
              <input
                type="text"
                value={profileForm[k] || ''}
                onChange={(e) => setProfileForm((p) => ({ ...p, [k]: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
          ))}
          <label className="space-y-1 sm:col-span-2">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Present Address</span>
            <textarea
              rows={2}
              value={profileForm.presentAddress || ''}
              onChange={(e) => setProfileForm((p) => ({ ...p, presentAddress: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </label>
        </div>
      </HrmModal>

      {/* Add Delegation Modal */}
      <HrmModal
        open={showDelegModal}
        onClose={() => setShowDelegModal(false)}
        title="Add Approval Delegation"
        maxWidth="max-w-md"
        footer={
          <>
            <button onClick={() => setShowDelegModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={handleCreateDelegation} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer">Save Delegation</button>
          </>
        }
      >
        <form onSubmit={handleCreateDelegation} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Delegate To *</span>
            <SearchableSelect
              required
              value={delegForm.delegateeId}
              onChange={(e) => setDelegForm((p) => ({ ...p, delegateeId: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="">Select Employee</option>
              {employees.filter((e) => e.id !== user?.id).map((e) => (
                <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>
              ))}
            </SearchableSelect>
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Scope</span>
            <SearchableSelect
              value={delegForm.scope}
              onChange={(e) => setDelegForm((p) => ({ ...p, scope: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="ALL">All Approvals</option>
              <option value="LEAVE">Leave Approvals</option>
              <option value="ATTENDANCE">Attendance Approvals</option>
              <option value="TIMESHEET">Timesheet Approvals</option>
            </SearchableSelect>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-slate-600 dark:text-slate-300">Start Date *</span>
              <input type="date" value={delegForm.startDate} onChange={(e) => setDelegForm((p) => ({ ...p, startDate: e.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-600 dark:text-slate-300">End Date *</span>
              <input type="date" value={delegForm.endDate} onChange={(e) => setDelegForm((p) => ({ ...p, endDate: e.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Reason</span>
            <textarea rows={2} value={delegForm.reason} onChange={(e) => setDelegForm((p) => ({ ...p, reason: e.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
          </label>
        </form>
      </HrmModal>
      {/* Shared Zoho-Style Apply / Edit Leave Modal */}
      <LeaveApplicationModal
        open={showLeaveModal}
        onClose={() => { setShowLeaveModal(false); setEditingLeave(null); }}
        onSuccess={loadData}
        editingRequest={editingLeave}
        leaveTypes={data?.activeLeaveTypes || []}
        balances={data?.leaveBalances || []}
        holidays={data?.holidays || data?.upcomingHolidays || []}
        employees={employees}
        isAdmin={isAdmin}
        isViewer={isViewer}
        currentUser={user}
      />

      {/* Reject Reason Modal (Admin & Supervisor) */}
      <HrmModal
        open={Boolean(rejectTarget)}
        onClose={() => { setRejectTarget(null); setRejectReason(''); }}
        title="Reject Leave Request"
        subtitle="Rejecting removes this leave from active bookings; no balance will be deducted."
        maxWidth="max-w-md"
        footer={
          <>
            <button type="button" onClick={() => { setRejectTarget(null); setRejectReason(''); }} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button type="button" onClick={() => handleReviewLeave(rejectTarget.id, 'REJECTED', rejectReason)} className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer">Confirm Reject</button>
          </>
        }
      >
        {rejectTarget && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-700 dark:text-slate-200">
              Reject <strong>{rejectTarget.user?.name}</strong>&apos;s <strong>{rejectTarget.leaveType?.name}</strong> ({rejectTarget.daysCount}d: {rejectTarget.startDate} to {rejectTarget.endDate})?
            </p>
            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Reason (optional)</label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter reason for rejecting..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-rose-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>
        )}
      </HrmModal>
    </div>
  );
}
