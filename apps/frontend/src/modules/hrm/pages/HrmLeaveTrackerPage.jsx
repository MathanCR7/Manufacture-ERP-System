import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Umbrella, CalendarDays, Plus, ChevronLeft, ChevronRight, Download,
  Stethoscope, Sunrise, Timer, AlertCircle, Heart, RefreshCw, List,
  Calendar, Check, X, Settings, Trash2, Users, Loader2, Pencil,
  Briefcase, Shield, Star, ChevronUp, Eye,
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
import LeaveApplicationModal from '../components/LeaveApplicationModal';
import { FeedViewsModal } from '../components/HrmFeedsSection';

const LEAVE_ICONS = {
  sunrise: Sunrise,
  timer: Timer,
  alert: AlertCircle,
  heart: Heart,
  refresh: RefreshCw,
  stethoscope: Stethoscope,
  sun: Sunrise,
  briefcase: Briefcase,
  shield: Shield,
  calendar: CalendarDays,
  star: Star,
};

const ICON_OPTIONS = [
  { value: 'sunrise', label: 'Sunrise (Casual)' },
  { value: 'timer', label: 'Timer (Earned)' },
  { value: 'stethoscope', label: 'Medical (Sick)' },
  { value: 'heart', label: 'Heart (Parental)' },
  { value: 'alert', label: 'Alert (Unpaid)' },
  { value: 'refresh', label: 'Refresh (Sabbatical)' },
  { value: 'briefcase', label: 'Briefcase (Duty / Travel)' },
  { value: 'shield', label: 'Shield (Emergency)' },
  { value: 'calendar', label: 'Calendar (Comp Off)' },
  { value: 'star', label: 'Star (Special)' },
];

const POLICY_COLORS = [
  '#3B82F6', '#10B981', '#8B5CF6', '#F97316',
  '#EF4444', '#EAB308', '#0EA5E9', '#64748B',
];

const EMPTY_NEW_POLICY = {
  name: '',
  code: '',
  annualQuota: 0,
  isPaid: true,
  allowCarryForward: false,
  maxCarryForward: 0,
  requiresApproval: true,
  color: '#3B82F6',
  icon: 'sunrise',
  description: '',
};

function buildDraftFromLeaveType(lt) {
  return {
    name: lt.name || '',
    code: lt.code || '',
    annualQuota: Number(lt.annualQuota ?? 0),
    isPaid: lt.isPaid !== false,
    allowCarryForward: Boolean(lt.allowCarryForward),
    maxCarryForward: Number(lt.maxCarryForward ?? 0),
    requiresApproval: lt.requiresApproval !== false,
    color: lt.color || '#3B82F6',
    icon: lt.icon || 'sunrise',
    description: lt.description || '',
    isActive: lt.isActive !== false,
  };
}

function buildPolicyDraftMap(list = []) {
  const drafts = {};
  (Array.isArray(list) ? list : []).forEach((lt) => {
    drafts[lt.id] = buildDraftFromLeaveType(lt);
  });
  return drafts;
}

function isPolicyDraftDirty(orig, draft) {
  if (!orig || !draft) return false;
  return (
    String(draft.name || '').trim() !== String(orig.name || '').trim() ||
    String(draft.code || '').trim().toUpperCase() !== String(orig.code || '').trim().toUpperCase() ||
    Number(draft.annualQuota || 0) !== Number(orig.annualQuota || 0) ||
    Boolean(draft.isPaid) !== Boolean(orig.isPaid) ||
    Boolean(draft.allowCarryForward) !== Boolean(orig.allowCarryForward) ||
    Number(draft.allowCarryForward ? draft.maxCarryForward || 0 : 0) !== Number(orig.allowCarryForward ? orig.maxCarryForward || 0 : 0) ||
    Boolean(draft.requiresApproval) !== Boolean(orig.requiresApproval) ||
    String(draft.color || '#3B82F6') !== String(orig.color || '#3B82F6') ||
    String(draft.icon || 'sunrise') !== String(orig.icon || 'sunrise') ||
    String(draft.description || '').trim() !== String(orig.description || '').trim() ||
    Boolean(draft.isActive) !== Boolean(orig.isActive)
  );
}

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
  const [statusView, setStatusView] = useState('active'); // active | rejected
  const [loading, setLoading] = useState(true);

  // Apply / Edit Leave Modal
  const [showApply, setShowApply] = useState(false);
  const [editingLeave, setEditingLeave] = useState(null);

  // Reject Reason Modal
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [holidayViewsTarget, setHolidayViewsTarget] = useState(null);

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
  const [policyDrafts, setPolicyDrafts] = useState({});
  const [policiesLoading, setPoliciesLoading] = useState(false);
  const [policiesError, setPoliciesError] = useState('');
  const [policiesSaving, setPoliciesSaving] = useState(false);
  const [syncQuotasOnSave, setSyncQuotasOnSave] = useState(true);
  const [expandedPolicyId, setExpandedPolicyId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showNewPolicyForm, setShowNewPolicyForm] = useState(false);
  const [newPolicy, setNewPolicy] = useState(EMPTY_NEW_POLICY);
  const [creatingPolicy, setCreatingPolicy] = useState(false);

  const fetchLeaveTypes = useCallback(async ({ silent = false } = {}) => {
    setPoliciesLoading(true);
    setPoliciesError('');
    try {
      const res = await api.get('/hrm/leave-types');
      const list = Array.isArray(res.data) ? res.data : [];
      setLeaveTypes(list);
      setPolicyDrafts(buildPolicyDraftMap(list));
      return list;
    } catch (err) {
      const msg = extractErrMsg(err);
      setPoliciesError(msg || 'Failed to load leave policies.');
      if (!silent) toastError('Could not load leave policies', msg);
      return null;
    } finally {
      setPoliciesLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      // Run in small sequential batches (max 3 concurrent) to avoid DB connection spikes
      const [balRes, ltRes, holRes] = await Promise.allSettled([
        api.get('/hrm/leave-balances', { params: { year } }),
        api.get('/hrm/leave-types'),
        api.get('/hrm/holidays', { params: { year, scope: holidayScope } }),
      ]);

      const [myReqRes, teamReqRes, olRes] = await Promise.allSettled([
        api.get('/hrm/leave-requests', { params: { scope: 'MY', year } }),
        isViewer ? api.get('/hrm/leave-requests', { params: { scope: 'TEAM', year } }) : Promise.resolve({ data: [] }),
        api.get('/hrm/team-on-leave', { params: { date: todayIstStr() } }),
      ]);

      const [empRes, shiftRes, deptRes] = await Promise.allSettled([
        api.get('/hrm/employees'),
        api.get('/hrm/shifts'),
        api.get('/hrm/departments'),
      ]);

      const [attRes] = await Promise.allSettled([
        api.get('/hrm/attendance/summary'),
      ]);

      if (balRes.status === 'fulfilled') {
        setBalances(Array.isArray(balRes.value.data) ? balRes.value.data : []);
      } else {
        toastError('Failed to load leave balances', extractErrMsg(balRes.reason));
      }

      if (ltRes.status === 'fulfilled') {
        const list = Array.isArray(ltRes.value.data) ? ltRes.value.data : [];
        setLeaveTypes(list);
        setPolicyDrafts(buildPolicyDraftMap(list));
        setPoliciesError('');
      } else {
        const msg = extractErrMsg(ltRes.reason);
        setPoliciesError(msg || 'Failed to load leave policies.');
        toastError('Failed to load leave policies', msg);
      }

      if (holRes.status === 'fulfilled') setHolidays(Array.isArray(holRes.value.data) ? holRes.value.data : []);
      if (myReqRes.status === 'fulfilled') setMyRequests(Array.isArray(myReqRes.value.data) ? myReqRes.value.data : []);
      if (teamReqRes.status === 'fulfilled') setTeamRequests(Array.isArray(teamReqRes.value.data) ? teamReqRes.value.data : []);
      if (olRes.status === 'fulfilled') setOnLeaveToday(Array.isArray(olRes.value.data) ? olRes.value.data : []);
      if (empRes.status === 'fulfilled') setEmployees(Array.isArray(empRes.value.data) ? empRes.value.data : []);
      if (shiftRes.status === 'fulfilled') setShifts(Array.isArray(shiftRes.value.data) ? shiftRes.value.data : []);
      if (deptRes.status === 'fulfilled') setDepartments(Array.isArray(deptRes.value.data) ? deptRes.value.data : []);
      if (attRes.status === 'fulfilled') setMyAttendanceSummary(attRes.value.data || null);
    } catch (err) {
      toastError('Failed to load leave tracker', extractErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [year, holidayScope, isViewer]);

  const openPoliciesModal = useCallback(() => {
    setShowPolicies(true);
    setExpandedPolicyId(null);
    setConfirmDeleteId(null);
    setShowNewPolicyForm(false);
    fetchLeaveTypes({ silent: true });
  }, [fetchLeaveTypes]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (searchParams.get('apply') === '1') {
      setShowApply(true);
    }
  }, [searchParams]);

  // Mark linked common holiday announcements as viewed when opening Holidays tab
  useEffect(() => {
    if (scope !== 'holidays' || !holidays.length) return;
    const ids = holidays.map((h) => h.announcementId).filter(Boolean);
    if (!ids.length) return;
    api.post('/hrm/announcements/mark-viewed', { ids }).catch(() => {});
  }, [scope, holidays]);

  const totalBooked = balances.reduce((s, b) => s + Number(b.used || 0), 0);

  const handleReviewLeave = async (id, action, reasonText = '') => {
    try {
      await api.patch(`/hrm/leave-requests/${id}/review`, { action, rejectionReason: reasonText || undefined });
      toastSuccess(
        action === 'APPROVED' ? 'Leave accepted & deducted from balance' : action === 'REJECTED' ? 'Leave rejected (not taken)' : `Leave ${action.toLowerCase()}`,
        action === 'APPROVED' || action === 'REJECTED' ? 'Applicant has been notified.' : undefined
      );
      setRejectTarget(null);
      setRejectReason('');
      loadAll();
    } catch (err) {
      toastError('Action failed', extractErrMsg(err));
    }
  };

  const handleDeleteLeave = async (id) => {
    try {
      await api.delete(`/hrm/leave-requests/${id}`);
      toastSuccess('Leave request removed');
      loadAll();
    } catch (err) {
      toastError('Remove failed', extractErrMsg(err));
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

  const updatePolicyDraft = (id, patch) => {
    setPolicyDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), ...patch },
    }));
  };

  const handleSeedDefaults = async () => {
    setPoliciesLoading(true);
    setPoliciesError('');
    try {
      const res = await api.post('/hrm/leave-types/seed-defaults', { year });
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      setLeaveTypes(items);
      setPolicyDrafts(buildPolicyDraftMap(items));
      toastSuccess(
        res.data?.created > 0
          ? `Loaded ${res.data.created} default leave policy(ies)`
          : 'All default leave policies are already present'
      );
      loadAll();
    } catch (err) {
      const msg = extractErrMsg(err);
      setPoliciesError(msg || 'Failed to seed default policies.');
      toastError('Could not load default policies', msg);
    } finally {
      setPoliciesLoading(false);
    }
  };

  const handleCreatePolicy = async (e) => {
    e?.preventDefault?.();
    const name = newPolicy.name.trim();
    const code = newPolicy.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!name || !code) {
      toastError('Missing required fields', 'Enter both leave policy name and code.');
      return;
    }
    setCreatingPolicy(true);
    try {
      const res = await api.post('/hrm/leave-types', {
        ...newPolicy,
        name,
        code,
        annualQuota: Math.max(0, Number(newPolicy.annualQuota || 0)),
        maxCarryForward: newPolicy.allowCarryForward ? Math.max(0, Number(newPolicy.maxCarryForward || 0)) : 0,
        year,
      });
      toastSuccess(
        `${name} (${code}) added`,
        res.data?.syncedUsersCount ? `Initialized balances for ${res.data.syncedUsersCount} active employee(s)` : undefined
      );
      setNewPolicy(EMPTY_NEW_POLICY);
      setShowNewPolicyForm(false);
      await fetchLeaveTypes({ silent: true });
      loadAll();
    } catch (err) {
      toastError('Failed to create leave policy', extractErrMsg(err));
    } finally {
      setCreatingPolicy(false);
    }
  };

  const handleDeletePolicy = async (lt) => {
    try {
      const res = await api.delete(`/hrm/leave-types/${lt.id}`);
      toastSuccess(res.data?.softDeactivated ? 'Policy deactivated' : 'Policy deleted', res.data?.message);
      setConfirmDeleteId(null);
      await fetchLeaveTypes({ silent: true });
      loadAll();
    } catch (err) {
      toastError('Failed to remove policy', extractErrMsg(err));
    }
  };

  const handleSavePolicies = async () => {
    if (leaveTypes.length === 0) return;
    setPoliciesSaving(true);
    try {
      const dirty = leaveTypes.filter((lt) => isPolicyDraftDirty(lt, policyDrafts[lt.id]));
      if (dirty.length > 0) {
        for (const lt of dirty) {
          const d = policyDrafts[lt.id];
          await api.patch(`/hrm/leave-types/${lt.id}`, {
            ...d,
            name: String(d.name || '').trim(),
            code: String(d.code || '').trim().toUpperCase(),
            annualQuota: Math.max(0, Number(d.annualQuota || 0)),
            maxCarryForward: d.allowCarryForward ? Math.max(0, Number(d.maxCarryForward || 0)) : 0,
            syncToBalances: syncQuotasOnSave,
            year,
          });
        }
        toastSuccess(
          `Saved ${dirty.length} leave ${dirty.length === 1 ? 'policy' : 'policies'}`,
          syncQuotasOnSave ? `Employee quotas synced for ${year}` : undefined
        );
      } else if (syncQuotasOnSave) {
        const res = await api.post('/hrm/leave-types/sync-balances', { year, overwriteAllocated: true });
        toastSuccess(
          'Leave quotas synced',
          `Updated ${res.data?.updatedBalances ?? 0} balance record(s) across ${res.data?.usersCount ?? 0} employees for ${year}`
        );
      } else {
        toastSuccess('No policy changes to save');
      }
      setShowPolicies(false);
      loadAll();
    } catch (err) {
      toastError('Failed to update policies', extractErrMsg(err));
    } finally {
      setPoliciesSaving(false);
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
      if (statusView === 'active' && (r.status === 'REJECTED' || r.status === 'CANCELLED')) return false;
      if (statusView === 'rejected' && r.status !== 'REJECTED') return false;
      if (leaveTypeFilter !== 'ALL' && r.leaveTypeId !== leaveTypeFilter) return false;
      if (teamScope === 'DIRECT') {
        const emp = employees.find((e) => e.id === r.userId);
        return emp?.profile?.reportingManagerId === user?.id;
      }
      return true;
    });
  }, [teamRequests, statusView, leaveTypeFilter, teamScope, employees, user?.id]);

  const filteredMyRequests = useMemo(() => {
    return myRequests.filter((r) => {
      if (statusView === 'active') return r.status !== 'REJECTED' && r.status !== 'CANCELLED';
      return r.status === 'REJECTED';
    });
  }, [myRequests, statusView]);

  const activeLeaveTypes = useMemo(
    () => leaveTypes.filter((lt) => lt.isActive !== false),
    [leaveTypes]
  );

  const visibleBalances = useMemo(
    () => balances.filter((b) => b.leaveType?.isActive !== false || Number(b.used || 0) > 0 || Number(b.pending || 0) > 0),
    [balances]
  );

  const policyStats = useMemo(() => {
    const drafts = leaveTypes.map((lt) => policyDrafts[lt.id] || buildDraftFromLeaveType(lt));
    const active = drafts.filter((d) => d.isActive !== false);
    const paid = active.filter((d) => d.isPaid !== false);
    const totalPaidDays = paid.reduce((sum, d) => sum + Number(d.annualQuota || 0), 0);
    return { total: drafts.length, active: active.length, paid: paid.length, totalPaidDays };
  }, [leaveTypes, policyDrafts]);

  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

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
                onClick={openPoliciesModal}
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
            isViewer && (
              <button
                type="button"
                onClick={() => { setEditingLeave(null); setShowApply(true); }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Apply Leave
              </button>
            )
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
              {/* Leave Type Balance Cards */}
              {loading && visibleBalances.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="h-44 rounded-2xl border border-slate-200 bg-white p-4 animate-pulse dark:border-slate-800 dark:bg-slate-900" />
                  ))}
                </div>
              ) : visibleBalances.length === 0 ? (
                <HrmEmptyState
                  icon={Umbrella}
                  title="No leave policies configured yet"
                  description={policiesError || `No leave balances found for ${year}. Retry loading or configure leave policies.`}
                  action={
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={loadAll}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Retry
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={openPoliciesModal}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer"
                        >
                          <Settings className="h-3.5 w-3.5" /> Configure Policies
                        </button>
                      )}
                    </div>
                  }
                />
              ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
                {visibleBalances.map((b) => {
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
                        {b.leaveType?.isActive === false && (
                          <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-500 dark:bg-slate-800">Inactive</span>
                        )}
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
                        {Number(b.carryForward || 0) > 0 && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-400 font-medium">Carry Fwd</span>
                            <span className="font-semibold text-blue-600 dark:text-blue-400">{b.carryForward}</span>
                          </div>
                        )}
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
              )}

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
                    {myRequests.filter((r) => r.status === 'APPROVED' || r.status === 'PENDING').slice(0, 6).map((r) => (
                      <div key={r.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white">{r.leaveType?.name} ({r.daysCount}d)</p>
                          <p className="text-[11px] text-slate-500">{r.startDate} to {r.endDate}</p>
                        </div>
                        <HrmStatusBadge status={r.status} label={r.status === 'PENDING' ? 'PENDING APPROVAL' : r.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {myTab === 'requests' && (
            <div className="space-y-3">
              <div className="flex items-center justify-end">
                <div className="inline-flex items-center gap-1 rounded-full bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                  <button type="button" onClick={() => setStatusView('active')} className={`rounded-full px-3 py-1 font-bold cursor-pointer ${statusView === 'active' ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-950 dark:text-blue-400' : 'text-slate-500'}`}>
                    Active ({myRequests.filter((r) => r.status !== 'REJECTED' && r.status !== 'CANCELLED').length})
                  </button>
                  <button type="button" onClick={() => setStatusView('rejected')} className={`rounded-full px-3 py-1 font-bold cursor-pointer ${statusView === 'rejected' ? 'bg-white text-rose-600 shadow-xs dark:bg-slate-950 dark:text-rose-400' : 'text-slate-500'}`}>
                    Rejected ({myRequests.filter((r) => r.status === 'REJECTED').length})
                  </button>
                </div>
              </div>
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
                      {filteredMyRequests.length === 0 ? (
                        <tr><td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                          {statusView === 'rejected' ? `No rejected leave requests for ${year}.` : `No active leave requests found for ${year}.`}
                        </td></tr>
                      ) : filteredMyRequests.map((r) => (
                        <tr key={r.id}>
                          <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">{r.leaveType?.name}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{r.startDate} → {r.endDate}</td>
                          <td className="px-4 py-3 font-semibold">{r.daysCount}</td>
                          <td className="px-4 py-3 text-slate-500 max-w-xs truncate">
                            {r.status === 'REJECTED' && r.rejectionReason ? `Rejected: ${r.rejectionReason}` : (r.reason || '—')}
                          </td>
                          <td className="px-4 py-3">
                            <HrmStatusBadge status={r.status} label={r.status === 'PENDING' ? 'PENDING APPROVAL' : r.status === 'REJECTED' ? 'REJECTED — NOT TAKEN' : r.status} />
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {(isAdmin || (user?.role === 'SUPERVISOR' && r.userId === user?.id)) && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => { setEditingLeave(r); setShowApply(true); }}
                                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:text-slate-300"
                                  title="Edit leave"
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
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-full bg-slate-100 p-0.5 dark:bg-slate-800 text-[11px]">
                <button type="button" onClick={() => setStatusView('active')} className={`rounded-full px-3 py-1 font-bold cursor-pointer ${statusView === 'active' ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-950 dark:text-blue-400' : 'text-slate-500'}`}>
                  Active ({teamRequests.filter((r) => r.status !== 'REJECTED' && r.status !== 'CANCELLED').length})
                </button>
                <button type="button" onClick={() => setStatusView('rejected')} className={`rounded-full px-3 py-1 font-bold cursor-pointer ${statusView === 'rejected' ? 'bg-white text-rose-600 shadow-xs dark:bg-slate-950 dark:text-rose-400' : 'text-slate-500'}`}>
                  Rejected ({teamRequests.filter((r) => r.status === 'REJECTED').length})
                </button>
              </div>
              <HrmSegmentedTabs
                tabs={[
                  { value: 'DIRECT', label: 'Direct' },
                  { value: 'ALL', label: 'All' },
                ]}
                active={teamScope}
                onChange={setTeamScope}
              />
              {isViewer && (
                <button onClick={() => { setEditingLeave(null); setShowApply(true); }} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer">
                  <Plus className="h-3.5 w-3.5" /> Apply Leave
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
                          <td className="px-4 py-3 text-slate-500 max-w-xs truncate">
                            {r.status === 'REJECTED' && r.rejectionReason ? `Rejected: ${r.rejectionReason}` : (r.reason || '—')}
                          </td>
                          <td className="px-4 py-3">
                            <HrmStatusBadge status={r.status} label={r.status === 'PENDING' ? 'PENDING APPROVAL' : r.status === 'REJECTED' ? 'REJECTED — NOT TAKEN' : r.status} />
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {isViewer && r.status === 'PENDING' && (
                                <>
                                  <button onClick={() => handleReviewLeave(r.id, 'APPROVED')} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-emerald-700 cursor-pointer inline-flex items-center gap-1" title="Accept Leave">
                                    <Check className="h-3 w-3" /> Accept
                                  </button>
                                  <button onClick={() => { setRejectTarget(r); setRejectReason(''); }} className="rounded-lg bg-rose-600 px-2.5 py-1 text-[10.5px] font-bold text-white hover:bg-rose-700 cursor-pointer inline-flex items-center gap-1" title="Reject Leave (Not Taken)">
                                    <X className="h-3 w-3" /> Reject
                                  </button>
                                </>
                              )}
                              {(isAdmin || (user?.role === 'SUPERVISOR' && r.userId === user?.id)) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => { setEditingLeave(r); setShowApply(true); }}
                                    className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:text-slate-300"
                                    title="Edit leave"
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
                                </>
                              )}
                            </div>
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
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                    <span className="min-w-0 truncate">Applies to: <strong>{h.applicabilityType}</strong>{Array.isArray(h.applicabilityValues) && h.applicabilityValues.length > 0 ? ` (${h.applicabilityValues.join(', ')})` : ''}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {h.announcementId && isViewer && (
                        <button
                          type="button"
                          onClick={() => setHolidayViewsTarget(h)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[10.5px] font-bold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300 cursor-pointer transition"
                          title="View who saw this holiday with date & time"
                        >
                          <Eye className="h-3 w-3" /> Views ({h.viewCount ?? 0})
                        </button>
                      )}
                      {isAdmin && (
                        <button onClick={() => handleDeleteHoliday(h.id)} className="rounded-lg p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── HOLIDAY VIEWS MODAL ───────────────────────────────────────── */}
      <FeedViewsModal
        open={Boolean(holidayViewsTarget)}
        onClose={() => setHolidayViewsTarget(null)}
        announcementId={holidayViewsTarget?.announcementId}
        title={holidayViewsTarget ? `${holidayViewsTarget.name} · ${fmtDateDisplay(holidayViewsTarget.date)}` : 'Holiday Views'}
      />

      {/* ── SHARED ZOHO-STYLE APPLY / EDIT LEAVE MODAL ─────────────────── */}
      <LeaveApplicationModal
        open={showApply}
        onClose={() => { setShowApply(false); setEditingLeave(null); }}
        onSuccess={loadAll}
        editingRequest={editingLeave}
        leaveTypes={leaveTypes}
        balances={balances}
        holidays={holidays}
        employees={employees}
        isAdmin={isAdmin}
        isViewer={isViewer}
        currentUser={user}
        year={year}
      />

      {/* ── REJECT REASON MODAL (Admin & Supervisor) ──────────────────── */}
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
                className={inputCls}
              />
            </div>
          </div>
        )}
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
        onClose={() => !policiesSaving && setShowPolicies(false)}
        title="Leave Types & Annual Quotas"
        subtitle={`Configure leave policies, carry-forward rules, and annual quotas synced with employee balances for ${year}.`}
        maxWidth="max-w-3xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={syncQuotasOnSave}
                onChange={(e) => setSyncQuotasOnSave(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Sync updated quotas to all active employees for {year}</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={policiesSaving}
                onClick={() => setShowPolicies(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={policiesSaving || policiesLoading || leaveTypes.length === 0}
                onClick={handleSavePolicies}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50 transition"
              >
                {policiesSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {policiesSaving ? 'Saving...' : 'Save Policies'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {/* Summary Bar & Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                Total: {policyStats.total}
              </span>
              <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300">
                Active: {policyStats.active}
              </span>
              <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300">
                Paid Days/Yr: {policyStats.totalPaidDays}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fetchLeaveTypes()}
                disabled={policiesLoading}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                title="Refresh policies"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${policiesLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setShowNewPolicyForm((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 cursor-pointer dark:bg-blue-600 dark:hover:bg-blue-700"
              >
                {showNewPolicyForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {showNewPolicyForm ? 'Close Form' : 'New Leave Type'}
              </button>
            </div>
          </div>

          {/* Inline Create New Policy Form */}
          {showNewPolicyForm && (
            <form
              onSubmit={handleCreatePolicy}
              className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3 dark:border-blue-900/60 dark:bg-blue-950/20"
            >
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">Add New Leave Type</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Name *</label>
                  <input
                    required
                    value={newPolicy.name}
                    onChange={(e) => setNewPolicy((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. Maternity Leave"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Code *</label>
                  <input
                    required
                    maxLength={12}
                    value={newPolicy.code}
                    onChange={(e) => setNewPolicy((p) => ({ ...p, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') }))}
                    placeholder="e.g. ML"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono uppercase outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Annual Quota (days)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={newPolicy.annualQuota}
                    onChange={(e) => setNewPolicy((p) => ({ ...p, annualQuota: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Icon</label>
                  <SearchableSelect
                    value={newPolicy.icon}
                    onChange={(e) => setNewPolicy((p) => ({ ...p, icon: e.target.value }))}
                    className="w-full h-8 text-xs"
                  >
                    {ICON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </SearchableSelect>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Accent Color</label>
                  <div className="flex flex-wrap items-center gap-1.5 h-8">
                    {POLICY_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setNewPolicy((p) => ({ ...p, color: hex }))}
                        className={`h-6 w-6 rounded-full border-2 cursor-pointer transition ${newPolicy.color === hex ? 'border-slate-900 scale-110 dark:border-white' : 'border-transparent'}`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Color ${hex}`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Description</label>
                <input
                  value={newPolicy.description}
                  onChange={(e) => setNewPolicy((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Optional policy notes or eligibility criteria..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={newPolicy.isPaid} onChange={(e) => setNewPolicy((p) => ({ ...p, isPaid: e.target.checked }))} />
                  Paid leave
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={newPolicy.requiresApproval} onChange={(e) => setNewPolicy((p) => ({ ...p, requiresApproval: e.target.checked }))} />
                  Requires approval
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={newPolicy.allowCarryForward} onChange={(e) => setNewPolicy((p) => ({ ...p, allowCarryForward: e.target.checked }))} />
                  Allow carry forward
                </label>
                {newPolicy.allowCarryForward && (
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Max days:</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={newPolicy.maxCarryForward}
                      onChange={(e) => setNewPolicy((p) => ({ ...p, maxCarryForward: e.target.value }))}
                      className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-right dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => { setShowNewPolicyForm(false); setNewPolicy(EMPTY_NEW_POLICY); }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-slate-600 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingPolicy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                >
                  {creatingPolicy && <Loader2 className="h-3 w-3 animate-spin" />}
                  {creatingPolicy ? 'Creating...' : 'Create Policy'}
                </button>
              </div>
            </form>
          )}

          {/* Error Banner */}
          {policiesError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="font-semibold truncate">{policiesError}</span>
              </div>
              <button
                type="button"
                onClick={() => fetchLeaveTypes()}
                className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
              >
                Retry
              </button>
            </div>
          )}

          {/* Loading / Empty / Policy Rows */}
          {policiesLoading && leaveTypes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <p className="font-semibold">Loading leave policies...</p>
            </div>
          ) : leaveTypes.length === 0 ? (
            <HrmEmptyState
              icon={Settings}
              title="No leave policies found"
              description="Load the 6 standard leave policies (Casual, Earned, Sick, LWP, Paternity, Sabbatical) or create your own above."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleSeedDefaults}
                    disabled={policiesLoading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Load Default Policies
                  </button>
                  <button
                    type="button"
                    onClick={() => fetchLeaveTypes()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </button>
                </div>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {leaveTypes.map((lt) => {
                const draft = policyDrafts[lt.id] || buildDraftFromLeaveType(lt);
                const dirty = isPolicyDraftDirty(lt, draft);
                const Icon = LEAVE_ICONS[draft.icon] || Sunrise;
                const color = draft.color || '#3B82F6';
                const isExpanded = expandedPolicyId === lt.id;
                const reqCount = lt._count?.requests || 0;

                return (
                  <div
                    key={lt.id}
                    className={`rounded-xl border transition ${
                      !draft.isActive
                        ? 'border-slate-200 bg-slate-50/80 opacity-75 dark:border-slate-800 dark:bg-slate-900/50'
                        : dirty
                          ? 'border-blue-300 bg-blue-50/20 dark:border-blue-800 dark:bg-blue-950/10'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                      {/* Identity */}
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                          style={{ backgroundColor: `${color}1A`, borderColor: `${color}40`, color }}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-bold text-slate-900 dark:text-white truncate">{draft.name || lt.name}</p>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {draft.code || lt.code}
                            </span>
                            {dirty && (
                              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                                Edited
                              </span>
                            )}
                            {!draft.isActive && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                Off
                              </span>
                            )}
                            {reqCount > 0 && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                {reqCount} req
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate">
                            {draft.description || (draft.isPaid ? 'Paid leave policy' : 'Unpaid leave policy')}
                          </p>
                        </div>
                      </div>

                      {/* Controls */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={draft.annualQuota}
                            onChange={(e) => updatePolicyDraft(lt.id, { annualQuota: e.target.value })}
                            className="w-14 bg-transparent text-right text-xs font-extrabold text-slate-900 outline-none dark:text-white"
                            aria-label={`${draft.name} annual quota`}
                          />
                          <span className="text-[10px] font-semibold text-slate-400">days</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => updatePolicyDraft(lt.id, { isPaid: !draft.isPaid })}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer transition ${
                            draft.isPaid
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                          title="Toggle Paid / Unpaid"
                        >
                          {draft.isPaid ? 'Paid' : 'Unpaid'}
                        </button>

                        <button
                          type="button"
                          onClick={() => updatePolicyDraft(lt.id, { allowCarryForward: !draft.allowCarryForward })}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer transition ${
                            draft.allowCarryForward
                              ? 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                          title="Toggle Carry Forward"
                        >
                          CF {draft.allowCarryForward ? `(${draft.maxCarryForward || 0})` : 'Off'}
                        </button>

                        <button
                          type="button"
                          onClick={() => updatePolicyDraft(lt.id, { isActive: !draft.isActive })}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold cursor-pointer transition ${
                            draft.isActive
                              ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                              : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300'
                          }`}
                          title="Toggle Active Status"
                        >
                          {draft.isActive ? 'Active' : 'Inactive'}
                        </button>

                        <button
                          type="button"
                          onClick={() => setExpandedPolicyId(isExpanded ? null : lt.id)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 cursor-pointer dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          title="Edit policy details"
                        >
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                        </button>

                        {confirmDeleteId === lt.id ? (
                          <div className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-1.5 py-0.5 dark:border-rose-900 dark:bg-rose-950/50">
                            <button
                              type="button"
                              onClick={() => handleDeletePolicy(lt)}
                              className="px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:underline cursor-pointer dark:text-rose-300"
                            >
                              {reqCount > 0 ? 'Disable' : 'Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(lt.id)}
                            className="rounded-lg border border-transparent p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 cursor-pointer dark:hover:bg-rose-950/40"
                            title={reqCount > 0 ? 'Deactivate policy (has requests)' : 'Delete policy'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Expanded Details Editor */}
                    {isExpanded && (
                      <div className="border-t border-slate-100 bg-slate-50/70 p-3 space-y-3 rounded-b-xl dark:border-slate-800 dark:bg-slate-950/40">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Display Name</label>
                            <input
                              value={draft.name}
                              onChange={(e) => updatePolicyDraft(lt.id, { name: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Code</label>
                            <input
                              maxLength={12}
                              value={draft.code}
                              onChange={(e) => updatePolicyDraft(lt.id, { code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono uppercase outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Icon</label>
                            <SearchableSelect
                              value={draft.icon}
                              onChange={(e) => updatePolicyDraft(lt.id, { icon: e.target.value })}
                              className="w-full h-8 text-xs"
                            >
                              {ICON_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>{opt.label}</option>
                              ))}
                            </SearchableSelect>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Description</label>
                            <input
                              value={draft.description}
                              onChange={(e) => updatePolicyDraft(lt.id, { description: e.target.value })}
                              placeholder="Short rule or eligibility summary..."
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Accent Color</label>
                            <div className="flex flex-wrap items-center gap-1.5 h-8">
                              {POLICY_COLORS.map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  onClick={() => updatePolicyDraft(lt.id, { color: hex })}
                                  className={`h-5 w-5 rounded-full border-2 cursor-pointer transition ${draft.color === hex ? 'border-slate-900 scale-110 dark:border-white' : 'border-transparent'}`}
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.requiresApproval}
                              onChange={(e) => updatePolicyDraft(lt.id, { requiresApproval: e.target.checked })}
                            />
                            Requires HR approval
                          </label>
                          {draft.allowCarryForward && (
                            <div className="inline-flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">Max Carry Forward:</span>
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={draft.maxCarryForward}
                                onChange={(e) => updatePolicyDraft(lt.id, { maxCarryForward: e.target.value })}
                                className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-right dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                              />
                              <span className="text-[10px] text-slate-400">days</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </HrmModal>
    </div>
  );
}
