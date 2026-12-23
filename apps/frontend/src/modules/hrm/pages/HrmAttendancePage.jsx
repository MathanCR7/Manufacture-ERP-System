import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Clock, LogIn, LogOut, MapPin, Navigation, Download, Search,
  ChevronLeft, ChevronRight, CalendarDays, Users, Phone, Edit3,
  CheckCircle2, Plus, Trash2, ShieldOff,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import {
  HrmPageHeader, HrmSegmentedTabs, HrmUnderlineTabs, HrmStatusBadge,
  HrmAvatar, HrmKpiCard, HrmModal, HrmEmptyState, useElapsedSeconds,
} from '../components/HrmUI';
import LocationMapPreview from '../components/LocationMapPreview';
import {
  WORK_MODES, fmtDateDisplay, fmtTime12, fmtTime24, fmtHHMMTo12,
  fmtSecondsHMS, fmtMinutesHM, todayIstStr, getWeekRange, addDaysStr,
  captureGeoLocation, downloadHrmExcelReport, toastSuccess, toastError, extractErrMsg,
} from '../utils/hrmUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function HrmAttendancePage() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'MAIN_MASTER';
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(user?.role);

  const [scope, setScope] = useState('my'); // my | team
  const [myTab, setMyTab] = useState('summary'); // summary | shift
  const [teamTab, setTeamTab] = useState('board'); // board | roster | logs | sessions
  const [weekRef, setWeekRef] = useState(todayIstStr());

  const [status, setStatus] = useState({ isCheckedIn: false, activeLog: null, todayShift: null, todayCompletedMinutes: 0, todayLogs: [] });
  const [summaryData, setSummaryData] = useState(null);
  const [teamBoard, setTeamBoard] = useState(null);
  const [roster, setRoster] = useState(null);
  const [logs, setLogs] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [employees, setEmployees] = useState([]);

  // Check-in / Check-out interactive form state
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [workMode, setWorkMode] = useState('OFFICE');
  const [note, setNote] = useState('');
  const [geo, setGeo] = useState({ lat: null, lng: null, accuracy: null, location: '', loading: false, error: null });
  const [punching, setPunching] = useState(false);

  // Filters for Logs/Sessions
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filterUserId, setFilterUserId] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [rosterScope, setRosterScope] = useState('ALL');

  // Modals
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignForm, setAssignForm] = useState({
    userIds: [], shiftId: '', startDate: todayIstStr(), endDate: addDaysStr(todayIstStr(), 6), note: '', setAsDefault: false,
  });

  const [showManualModal, setShowManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    userId: '', action: 'check-in', shiftId: '', workMode: 'PLANT', location: 'Main Plant Gate', note: '', punchTime: '',
  });

  const [editingLog, setEditingLog] = useState(null);
  const [editLogForm, setEditLogForm] = useState({});

  const weekBounds = useMemo(() => getWeekRange(weekRef), [weekRef]);
  const { activeSeconds, totalTodaySeconds } = useElapsedSeconds(
    status.isCheckedIn,
    status.activeLog?.checkIn,
    status.todayCompletedMinutes
  );

  const detectLocation = useCallback(async () => {
    setGeo((p) => ({ ...p, loading: true, error: null }));
    const res = await captureGeoLocation();
    setGeo({
      lat: res.lat,
      lng: res.lng,
      accuracy: res.accuracy,
      location: res.location || '',
      loading: false,
      error: res.error,
    });
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [stRes, sumRes, boardRes, rosRes, logRes, sesRes, shRes, empRes] = await Promise.allSettled([
        api.get('/hrm/attendance/status'),
        api.get('/hrm/attendance/summary', { params: weekBounds }),
        isViewer ? api.get('/hrm/attendance/team-board') : Promise.resolve({ data: null }),
        isViewer ? api.get('/hrm/attendance/roster', { params: { ...weekBounds, scope: rosterScope } }) : Promise.resolve({ data: null }),
        api.get('/hrm/attendance/logs', {
          params: {
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
            userId: isViewer && filterUserId !== 'ALL' ? filterUserId : undefined,
          },
        }),
        isViewer ? api.get('/hrm/attendance/sessions', {
          params: {
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
            userId: filterUserId !== 'ALL' ? filterUserId : undefined,
          },
        }) : Promise.resolve({ data: [] }),
        api.get('/hrm/shifts'),
        isViewer ? api.get('/hrm/employees') : Promise.resolve({ data: [] }),
      ]);

      if (stRes.status === 'fulfilled') {
        setStatus(stRes.value.data);
        if (!selectedShiftId && stRes.value.data?.todayShift?.id) {
          setSelectedShiftId(stRes.value.data.todayShift.id);
        }
      }
      if (sumRes.status === 'fulfilled') setSummaryData(sumRes.value.data);
      if (boardRes.status === 'fulfilled') setTeamBoard(boardRes.value.data);
      if (rosRes.status === 'fulfilled') setRoster(rosRes.value.data);
      if (logRes.status === 'fulfilled') setLogs(Array.isArray(logRes.value.data) ? logRes.value.data : []);
      if (sesRes.status === 'fulfilled') setSessions(Array.isArray(sesRes.value.data) ? sesRes.value.data : []);
      if (shRes.status === 'fulfilled') setShifts(Array.isArray(shRes.value.data) ? shRes.value.data : []);
      if (empRes.status === 'fulfilled') setEmployees(Array.isArray(empRes.value.data) ? empRes.value.data : []);
    } catch (err) {
      toastError('Failed to load attendance', extractErrMsg(err));
    }
  }, [weekBounds, rosterScope, fromDate, toDate, filterUserId, isViewer, selectedShiftId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    detectLocation();
  }, [detectLocation]);

  const handleCheckIn = async () => {
    setPunching(true);
    try {
      const latestGeo = geo.lat ? geo : await captureGeoLocation();
      if (latestGeo.lat) setGeo({ ...latestGeo, loading: false });
      await api.post('/hrm/attendance/check-in', {
        shiftId: selectedShiftId || status.todayShift?.id || undefined,
        workMode,
        lat: latestGeo.lat,
        lng: latestGeo.lng,
        accuracy: latestGeo.accuracy,
        location: latestGeo.location || geo.location || 'Web Check-In',
        note,
      });
      setNote('');
      toastSuccess('Checked in! Location, time & shift saved.');
      window.dispatchEvent(new Event('hrm-attendance-updated'));
      await loadAll();
    } catch (err) {
      toastError('Check-in failed', extractErrMsg(err));
    } finally {
      setPunching(false);
    }
  };

  const handleCheckOut = async () => {
    setPunching(true);
    try {
      const latestGeo = geo.lat ? geo : await captureGeoLocation();
      await api.post('/hrm/attendance/check-out', {
        lat: latestGeo.lat,
        lng: latestGeo.lng,
        accuracy: latestGeo.accuracy,
        location: latestGeo.location || geo.location || 'Web Check-Out',
        note: note || 'Thank You.',
      });
      setNote('');
      toastSuccess('Checked out! Duration, location & shift saved.');
      window.dispatchEvent(new Event('hrm-attendance-updated'));
      await loadAll();
    } catch (err) {
      toastError('Check-out failed', extractErrMsg(err));
    } finally {
      setPunching(false);
    }
  };

  const handleManualPunch = async (e) => {
    e.preventDefault();
    try {
      const endpoint = manualForm.action === 'check-in' ? '/hrm/attendance/check-in' : '/hrm/attendance/check-out';
      await api.post(endpoint, {
        userId: manualForm.userId,
        shiftId: manualForm.shiftId || undefined,
        workMode: manualForm.workMode,
        location: manualForm.location,
        note: manualForm.note,
        punchTime: manualForm.punchTime ? new Date(manualForm.punchTime).toISOString() : undefined,
      });
      toastSuccess(`Manual ${manualForm.action} recorded`);
      setShowManualModal(false);
      window.dispatchEvent(new Event('hrm-attendance-updated'));
      loadAll();
    } catch (err) {
      toastError('Manual punch failed', extractErrMsg(err));
    }
  };

  const handleAssignShifts = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/hrm/attendance/roster/assign', assignForm);
      toastSuccess(`Assigned ${res.data.shiftName} to ${res.data.employees} employee(s)`);
      setShowAssignModal(false);
      loadAll();
    } catch (err) {
      toastError('Shift assignment failed', extractErrMsg(err));
    }
  };

  const openEditLogModal = (log) => {
    const toLocalInput = (dt) => {
      if (!dt) return '';
      const d = new Date(dt);
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    setEditingLog(log);
    setEditLogForm({
      checkIn: toLocalInput(log.checkIn),
      checkOut: toLocalInput(log.checkOut),
      shiftId: log.shiftId || '',
      workMode: log.workMode || 'OFFICE',
      status: log.status || 'PRESENT',
      checkInLocation: log.checkInLocation || '',
      checkOutLocation: log.checkOutLocation || '',
      note: log.note || '',
    });
  };

  const saveEditLog = async () => {
    if (!editingLog) return;
    try {
      await api.patch(`/hrm/attendance/logs/${editingLog.id}`, {
        ...editLogForm,
        checkIn: editLogForm.checkIn ? new Date(editLogForm.checkIn).toISOString() : undefined,
        checkOut: editLogForm.checkOut ? new Date(editLogForm.checkOut).toISOString() : null,
      });
      toastSuccess('Attendance log regularized in database');
      setEditingLog(null);
      window.dispatchEvent(new Event('hrm-attendance-updated'));
      loadAll();
    } catch (err) {
      toastError('Update failed', extractErrMsg(err));
    }
  };

  const handleDeleteLog = async (id) => {
    try {
      await api.delete(`/hrm/attendance/logs/${id}`);
      toastSuccess('Log deleted');
      window.dispatchEvent(new Event('hrm-attendance-updated'));
      loadAll();
    } catch (err) {
      toastError('Delete failed', extractErrMsg(err));
    }
  };

  const toggleAssignUser = (uid) => {
    setAssignForm((p) => ({
      ...p,
      userIds: p.userIds.includes(uid) ? p.userIds.filter((id) => id !== uid) : [...p.userIds, uid],
    }));
  };

  const filteredLogs = useMemo(() => {
    if (!searchText.trim()) return logs;
    const q = searchText.toLowerCase();
    return logs.filter((l) => [l.user?.name, l.user?.empId, l.shiftName, l.checkInLocation, l.note].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
  }, [logs, searchText]);

  const filteredSessions = useMemo(() => {
    if (!searchText.trim()) return sessions;
    const q = searchText.toLowerCase();
    return sessions.filter((s) => [s.user?.name, s.user?.empId, s.ip].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)));
  }, [sessions, searchText]);

  const activeShiftObj = status.activeLog?.shift || status.todayShift || shifts.find((s) => s.id === selectedShiftId);
  const inputCls = 'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white';

  return (
    <div className="space-y-5">
      <HrmPageHeader
        icon={Clock}
        title="Attendance"
        badge="GPS · Time · Shift"
        subtitle="Check in turns green, check out turns red — saved live with location, timestamp & shift."
        rightContent={
          <>
            <HrmSegmentedTabs
              tabs={[
                { value: 'my', label: 'My Data' },
                ...(isViewer ? [{ value: 'team', label: 'Team' }] : []),
              ]}
              active={scope}
              onChange={setScope}
            />
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setManualForm((p) => ({ ...p, shiftId: shifts.find((s) => s.isDefault)?.id || shifts[0]?.id || '' }));
                  setShowManualModal(true);
                }}
                className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300 cursor-pointer transition"
              >
                <ShieldOff className="h-3.5 w-3.5" /> Kiosk / Staff Punch
              </button>
            )}
            {isViewer && (
            <button
              type="button"
              onClick={() => downloadHrmExcelReport('attendance', { fromDate: fromDate || weekBounds.startDate, toDate: toDate || weekBounds.endDate })}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer transition"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            )}
          </>
        }
      />

      {/* ── LIVE CHECK-IN / CHECK-OUT HERO CARD (Turns GREEN on Check-In, RED Check-Out!) ── */}
      <div
        className={`rounded-2xl border-2 p-5 shadow-sm transition-all ${
          status.isCheckedIn
            ? 'border-emerald-400 bg-gradient-to-br from-emerald-50 via-white to-emerald-50/40 dark:border-emerald-500/60 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900'
            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5 items-center">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              {status.isCheckedIn ? (
                <span className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-3.5 py-1 text-xs font-extrabold text-white shadow-sm">
                  <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                  CHECKED IN · {fmtTime12(status.activeLog?.checkIn)}
                </span>
              ) : (
                <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 border border-slate-200 px-3.5 py-1 text-xs font-extrabold text-slate-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300">
                  <span className="h-2 w-2 rounded-full bg-slate-400" />
                  NOT CHECKED IN
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-300">
                <CalendarDays className="h-3.5 w-3.5" />
                {activeShiftObj ? `${activeShiftObj.name} [ ${fmtHHMMTo12(activeShiftObj.startTime)} - ${fmtHHMMTo12(activeShiftObj.endTime)} ]` : 'General [ 9:00 AM - 6:00 PM ]'}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-4">
              <p className={`font-mono text-3xl sm:text-4xl font-black tracking-tight tabular-nums ${status.isCheckedIn ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>
                {fmtSecondsHMS(status.isCheckedIn ? activeSeconds : totalTodaySeconds)}
              </p>
              <span className="text-xs font-semibold text-slate-500">
                {status.isCheckedIn ? 'Active session duration' : 'Total worked today'}
              </span>
            </div>

            {/* Shift, Work Mode, Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {!status.isCheckedIn && (
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Shift</label>
                  <SearchableSelect className={inputCls} value={selectedShiftId} onChange={(e) => setSelectedShiftId(e.target.value)}>
                    {shifts.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.startTime}-{s.endTime})</option>
                    ))}
                  </SearchableSelect>
                </div>
              )}
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Work Mode</label>
                <SearchableSelect className={inputCls} value={workMode} onChange={(e) => setWorkMode(e.target.value)} disabled={status.isCheckedIn}>
                  {WORK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </SearchableSelect>
              </div>
              <div className={status.isCheckedIn ? 'sm:col-span-2' : ''}>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  {status.isCheckedIn ? 'Check-out Note' : 'Check-in Note (optional)'}
                </label>
                <input
                  className={inputCls}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={status.isCheckedIn ? 'Add notes for check out...' : 'Optional shift note...'}
                />
              </div>
            </div>

            {/* Location Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800/70">
              <MapPin className={`h-4 w-4 shrink-0 ${geo.lat ? 'text-emerald-600' : 'text-amber-500'}`} />
              <input
                value={geo.location}
                onChange={(e) => setGeo((p) => ({ ...p, location: e.target.value }))}
                placeholder={geo.loading ? 'Capturing GPS location...' : 'Enter or capture location...'}
                className="flex-1 min-w-[160px] bg-transparent outline-none text-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={detectLocation}
                disabled={geo.loading}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Navigation className={`h-3 w-3 ${geo.loading ? 'animate-spin' : ''}`} />
                {geo.loading ? 'Locating...' : 'Refresh GPS'}
              </button>
            </div>
            {geo.error && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">GPS note: {geo.error} — you can still enter a location label and punch in/out.</p>
            )}

            {/* Primary Action Buttons: GREEN Check-In when punched out, GREEN status + RED Check-Out when checked in! */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {status.isCheckedIn ? (
                <>
                  <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Checked In ({fmtTime12(status.activeLog?.checkIn)})</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCheckOut}
                    disabled={punching}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-extrabold text-white shadow-md shadow-rose-200 hover:bg-rose-700 active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer dark:shadow-none"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{punching ? 'Saving...' : `Check out · ${fmtSecondsHMS(activeSeconds).replace(/\s/g, '')} Hrs`}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleCheckIn}
                  disabled={punching}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-7 py-3 text-sm font-extrabold text-white shadow-md shadow-emerald-200 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60 transition-all cursor-pointer dark:shadow-none"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{punching ? 'Checking in...' : 'Check In (Save Location & Shift)'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Map Preview */}
          <div className="space-y-2">
            {geo.lat && geo.lng ? (
              <>
                <LocationMapPreview
                  lat={geo.lat}
                  lng={geo.lng}
                  label={geo.location}
                  color={status.isCheckedIn ? '#10B981' : '#4F46E5'}
                  height="190px"
                />
                <p className="text-[10px] text-slate-500 text-right">
                  Coords: {geo.lat.toFixed(5)}, {geo.lng.toFixed(5)}{geo.accuracy ? ` (±${geo.accuracy}m)` : ''}
                </p>
              </>
            ) : (
              <div className="flex h-[190px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center dark:border-slate-700 dark:bg-slate-800/40">
                <MapPin className="h-8 w-8 text-slate-400 mb-2" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Location Capture Ready</p>
                <p className="text-[11px] text-slate-400 mt-1">Click Refresh GPS to pin coordinates on the map.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── SCOPE: MY DATA (matching Image 9) ──────────────────────────── */}
      {scope === 'my' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <HrmUnderlineTabs
              tabs={[
                { value: 'summary', label: 'Attendance Summary' },
                { value: 'shift', label: 'Shift' },
              ]}
              active={myTab}
              onChange={setMyTab}
            />
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900 text-xs overflow-hidden">
              <button onClick={() => setWeekRef((d) => addDaysStr(d, -7))} className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><ChevronLeft className="h-4 w-4" /></button>
              <span className="px-3 py-1.5 font-bold text-slate-800 dark:text-white">{fmtDateDisplay(weekBounds.startDate)} – {fmtDateDisplay(weekBounds.endDate)}</span>
              <button onClick={() => setWeekRef((d) => addDaysStr(d, 7))} className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>

          {myTab === 'summary' && summaryData && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(summaryData.rows || []).map((row) => (
                  <div key={row.date} className={`grid grid-cols-1 md:grid-cols-[120px_1fr_110px] gap-3 items-center px-5 py-4 ${row.isToday ? 'bg-indigo-50/40 dark:bg-indigo-500/10' : ''}`}>
                    <div>
                      <p className="text-xs font-extrabold text-slate-800 dark:text-white">
                        {DAY_NAMES[row.dayOfWeek]} <span className={`ml-1 inline-flex rounded-md px-1.5 py-0.5 ${row.isToday ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}>{row.date.slice(8, 10)}</span>
                      </p>
                      {row.firstCheckIn && (
                        <p className="text-[11px] font-bold text-emerald-600 mt-0.5">{fmtTime12(row.firstCheckIn)}</p>
                      )}
                      {row.lateMinutes > 0 && (
                        <p className="text-[10px] font-semibold text-orange-600">Late by {fmtMinutesHM(row.lateMinutes)}</p>
                      )}
                    </div>

                    {/* Visual Timeline Bar matching Image 9 */}
                    <div className="relative flex items-center py-2">
                      <div className={`h-0.5 w-full rounded-full ${
                        row.status === 'ABSENT' ? 'bg-rose-400' :
                        row.status === 'WEEKEND' ? 'bg-amber-400' :
                        row.status === 'HOLIDAY' ? 'bg-sky-400' :
                        row.status === 'LEAVE' ? 'bg-violet-400' :
                        row.status === 'PRESENT' || row.status === 'LATE' ? 'bg-emerald-500' :
                        'bg-slate-200 dark:bg-slate-700'
                      }`} />
                      <div className="absolute left-1/2 -translate-x-1/2">
                        <HrmStatusBadge
                          status={row.status}
                          label={row.holidayName || row.leaveType || (row.status === 'PRESENT' ? 'Present' : row.status)}
                        />
                      </div>
                      {row.checkInLocation && (
                        <span className="hidden lg:inline-flex items-center gap-1 absolute right-0 -bottom-2.5 text-[9px] text-slate-400 max-w-[220px] truncate">
                          <MapPin className="h-2.5 w-2.5" /> {row.checkInLocation}
                        </span>
                      )}
                    </div>

                    <div className="md:text-right">
                      <p className="font-mono text-xs font-extrabold text-slate-900 dark:text-white">{fmtMinutesHM(row.workedMinutes)}</p>
                      <p className="text-[10px] text-slate-400">Hrs worked</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Footer Summary Bar matching Image 9 */}
              <div className="flex flex-wrap items-center gap-5 border-t border-slate-200 bg-slate-50 px-5 py-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                {[
                  ['Payable Days', `${summaryData.summary?.payableDays ?? 0} Days`, 'border-amber-400'],
                  ['Present', `${summaryData.summary?.presentDays ?? 0} Day`, 'border-emerald-500'],
                  ['On Duty', `${summaryData.summary?.onDutyDays ?? 0} Day`, 'border-violet-500'],
                  ['Paid Leave', `${summaryData.summary?.paidLeaveDays ?? 0} Day`, 'border-blue-500'],
                  ['Holidays', `${summaryData.summary?.holidayDays ?? 0} Day`, 'border-cyan-500'],
                  ['Weekend', `${summaryData.summary?.weekendDays ?? 0} Days`, 'border-orange-400'],
                  ['Total Hours', `${fmtMinutesHM(summaryData.summary?.totalMinutes ?? 0)} Hrs`, 'border-indigo-500'],
                ].map(([label, val, borderCls]) => (
                  <div key={label} className={`border-l-2 ${borderCls} pl-2.5`}>
                    <p className="text-[10px] font-semibold text-slate-500">{label}</p>
                    <p className="font-extrabold text-slate-900 dark:text-white">{val}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {myTab === 'shift' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
              {(summaryData?.rows || []).map((row) => (
                <div key={row.date} className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-bold text-slate-400">{DAY_NAMES[row.dayOfWeek]}</p>
                  <p className="text-lg font-extrabold text-slate-900 dark:text-white">{row.date.slice(8, 10)}</p>
                  <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/70 p-2 dark:border-indigo-500/30 dark:bg-indigo-500/15">
                    <p className="text-xs font-bold text-indigo-700 dark:text-indigo-300">{row.shift?.name || 'General'}</p>
                    <p className="text-[10px] text-indigo-600/80 dark:text-indigo-400">{row.shift ? `${fmtHHMMTo12(row.shift.startTime)} - ${fmtHHMMTo12(row.shift.endTime)}` : '9:00 AM - 6:00 PM'}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── SCOPE: TEAM ────────────────────────────────────────────────── */}
      {scope === 'team' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <HrmUnderlineTabs
              tabs={[
                { value: 'board', label: 'Live Board' },
                { value: 'roster', label: 'Shift Roster' },
                { value: 'logs', label: 'Work Shifts (Logs)', count: logs.length },
                { value: 'sessions', label: 'Login Sessions', count: sessions.length },
              ]}
              active={teamTab}
              onChange={setTeamTab}
            />
            {teamTab === 'roster' && isAdmin && (
              <button
                onClick={() => {
                  setAssignForm((p) => ({
                    ...p,
                    shiftId: shifts[0]?.id || '',
                    startDate: weekBounds.startDate,
                    endDate: weekBounds.endDate,
                  }));
                  setShowAssignModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Assign shift
              </button>
            )}
          </div>

          {/* LIVE BOARD (matching Image 11) */}
          {teamTab === 'board' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {[
                { key: 'checkedIn', title: 'Checked In', headerCls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
                { key: 'yetToCheckIn', title: 'Yet to check-in', headerCls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' },
                { key: 'checkedOut', title: 'Checked Out', headerCls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700' },
                { key: 'onLeave', title: 'On Leave', headerCls: 'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30' },
              ].map((col) => {
                const list = teamBoard?.[col.key] || [];
                return (
                  <div key={col.key} className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[540px]">
                    <div className={`flex items-center justify-between border-b px-4 py-3 text-xs font-extrabold ${col.headerCls}`}>
                      <span>{col.title}</span>
                      <span className="rounded-full bg-white/80 dark:bg-slate-900/50 px-2 py-0.5 text-[11px]">{list.length}</span>
                    </div>
                    <div className="flex-1 overflow-y-auto p-3 space-y-2.5 scrollbar-thin">
                      {list.length === 0 ? (
                        <p className="py-10 text-center text-xs text-slate-400">Empty</p>
                      ) : list.map((emp) => (
                        <div key={emp.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <HrmAvatar name={emp.name} photo={emp.profilePhoto} size="sm" />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{emp.empId} - {emp.name}</p>
                                <p className="text-[10px] text-slate-500 truncate">{emp.shift?.name || 'General'} - {emp.shift ? `${fmtHHMMTo12(emp.shift.startTime)} - ${fmtHHMMTo12(emp.shift.endTime)}` : '9:00 AM - 6:00 PM'}</p>
                              </div>
                            </div>
                            {emp.contactNo && (
                              <a href={`tel:${emp.contactNo}`} className="text-slate-400 hover:text-indigo-600 p-1"><Phone className="h-3.5 w-3.5" /></a>
                            )}
                          </div>
                          {emp.activeLog && (
                            <p className="mt-2 text-[10px] font-bold text-emerald-600 truncate">
                              In: {fmtTime12(emp.activeLog.checkIn)} {emp.activeLog.checkInLocation ? `· ${emp.activeLog.checkInLocation}` : ''}
                            </p>
                          )}
                          {!emp.hasAppAccess && (
                            <span className="mt-1.5 inline-block rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 px-2 py-0.5 text-[9px] font-bold">No App Access</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* SHIFT ROSTER MATRIX (matching Image 10) */}
          {teamTab === 'roster' && roster && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900 text-xs overflow-hidden">
                  <button onClick={() => setWeekRef((d) => addDaysStr(d, -7))} className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><ChevronLeft className="h-4 w-4" /></button>
                  <span className="px-3 py-1.5 font-bold">{fmtDateDisplay(roster.weekStart)} – {fmtDateDisplay(roster.weekEnd)}</span>
                  <button onClick={() => setWeekRef((d) => addDaysStr(d, 7))} className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"><ChevronRight className="h-4 w-4" /></button>
                </div>
                <SearchableSelect value={rosterScope} onChange={(e) => setRosterScope(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white">
                  <option value="ALL">All Employees</option>
                  <option value="DIRECT">Direct Reportees</option>
                </SearchableSelect>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-x-auto">
                <table className="w-full min-w-[900px] text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-4 py-3 text-left font-bold text-slate-500 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10">Employee</th>
                      {(roster.dates || []).map((d) => {
                        const isToday = d === todayIstStr();
                        const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
                        return (
                          <th key={d} className={`px-3 py-2.5 text-center ${isToday ? 'text-indigo-600' : 'text-slate-500'}`}>
                            <p className="text-[10px] font-bold uppercase">{DAY_NAMES[dow]}</p>
                            <span className={`mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-lg font-extrabold ${isToday ? 'bg-indigo-600 text-white' : ''}`}>{d.slice(8, 10)}</span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(roster.rows || []).map((r) => (
                      <tr key={r.user.id}>
                        <td className="px-4 py-3 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-100 dark:border-slate-800">
                          <div className="flex items-center gap-2.5 min-w-[180px]">
                            <HrmAvatar name={r.user.name} photo={r.user.profilePhoto} size="sm" />
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">{r.user.empId} - {r.user.name}</p>
                              <p className="text-[10px] text-slate-500">{r.user.department}</p>
                            </div>
                          </div>
                        </td>
                        {(roster.dates || []).map((d) => {
                          const cell = r.days?.[d];
                          return (
                            <td key={d} className="px-2 py-2.5 text-center">
                              <div
                                className="rounded-xl border px-2 py-1.5 text-left"
                                style={{
                                  borderColor: `${cell?.color || '#4F46E5'}44`,
                                  backgroundColor: `${cell?.color || '#4F46E5'}12`,
                                }}
                              >
                                <p className="text-[11px] font-extrabold text-slate-800 dark:text-white truncate">{cell?.shiftName}</p>
                                <p className="text-[9px] text-slate-500 whitespace-nowrap">{fmtHHMMTo12(cell?.startTime)} - {fmtHHMMTo12(cell?.endTime)}</p>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ALL LOGS & LOGIN SESSIONS (matching Image 12!) */}
          {(teamTab === 'logs' || teamTab === 'sessions') && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">From Date</label>
                  <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">To Date</label>
                  <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Filter by User</label>
                  <SearchableSelect value={filterUserId} onChange={(e) => setFilterUserId(e.target.value)} className={inputCls}>
                    <option value="ALL">All Users</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name}</option>)}
                  </SearchableSelect>
                </div>
                <button onClick={() => { setFromDate(''); setToDate(''); setFilterUserId('ALL'); setSearchText(''); }} className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 cursor-pointer">
                  Clear
                </button>
                <div className="relative ml-auto min-w-[200px]">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search logs..." className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
                </div>
              </div>

              {teamTab === 'logs' ? (
                <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                  <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{filteredLogs.length} shift record(s)</p>
                    <button onClick={() => downloadHrmExcelReport('attendance', { fromDate: fromDate || undefined, toDate: toDate || undefined, userId: filterUserId })} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
                      <Download className="h-3.5 w-3.5" /> Export Excel
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70">
                        <tr>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">SN</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">User</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Date</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Shift</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-emerald-600">In Time</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-rose-600">Out Time</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Duration</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Location</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Note</th>
                          {isAdmin && <th className="px-4 py-3 text-right text-[10px] font-bold uppercase text-slate-500">Edit</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredLogs.length === 0 ? (
                          <tr><td colSpan={isAdmin ? 10 : 9} className="px-4 py-12 text-center text-slate-400">No attendance logs found.</td></tr>
                        ) : filteredLogs.map((l, i) => (
                          <tr key={l.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                            <td className="px-4 py-3 text-slate-400">{i + 1}</td>
                            <td className="px-4 py-3"><p className="font-bold text-slate-900 dark:text-white">{l.user?.name}</p><p className="text-[10px] text-slate-500">{l.user?.empId}</p></td>
                            <td className="px-4 py-3">{l.workDate || fmtDateDisplay(l.checkIn)}</td>
                            <td className="px-4 py-3 font-semibold text-indigo-600 dark:text-indigo-400">{l.shiftName || l.shift?.name || 'General'}</td>
                            <td className="px-4 py-3 font-mono font-bold text-emerald-600">{fmtTime24(l.checkIn)}</td>
                            <td className="px-4 py-3 font-mono font-bold text-rose-600">{l.checkOut ? fmtTime24(l.checkOut) : <HrmStatusBadge status="CHECKED_IN" label="Active" />}</td>
                            <td className="px-4 py-3 font-semibold">{l.duration !== null ? `${fmtMinutesHM(l.duration)}h` : 'Live'}</td>
                            <td className="px-4 py-3 text-slate-500 max-w-[180px] truncate">{l.checkInLocation || '—'}</td>
                            <td className="px-4 py-3 text-slate-500 max-w-[140px] truncate">{l.note || l.checkInNote || '—'}</td>
                            {isAdmin && (
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <button onClick={() => openEditLogModal(l)} className="rounded-lg p-1.5 text-indigo-600 hover:bg-indigo-50 cursor-pointer"><Edit3 className="h-3.5 w-3.5" /></button>
                                <button onClick={() => handleDeleteLog(l.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                  <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-bold">{filteredSessions.length} login session(s)</p>
                    <button onClick={() => downloadHrmExcelReport('login-sessions', { fromDate: fromDate || undefined, toDate: toDate || undefined })} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">
                      <Download className="h-3.5 w-3.5" /> Export Excel
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/70">
                        <tr>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">SN</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">User</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Login Date</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-teal-600">Login Time</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Logout Time</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">Duration</th>
                          <th className="px-4 py-3 text-left text-[10px] font-bold uppercase text-slate-500">IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredSessions.map((s, i) => (
                          <tr key={s.id}>
                            <td className="px-4 py-3 text-slate-400">{i + 1}</td>
                            <td className="px-4 py-3 font-bold">{s.user?.name}</td>
                            <td className="px-4 py-3">{fmtDateDisplay(s.loginAt)}</td>
                            <td className="px-4 py-3 font-mono font-bold text-teal-600">{fmtTime24(s.loginAt)}</td>
                            <td className="px-4 py-3 font-mono">{s.logoutAt ? fmtTime24(s.logoutAt) : <span className="text-emerald-600 font-bold">● Active</span>}</td>
                            <td className="px-4 py-3">{s.durationSeconds != null ? `${Math.floor(s.durationSeconds / 3600)}h ${Math.floor((s.durationSeconds % 3600) / 60)}m` : 'Active'}</td>
                            <td className="px-4 py-3 text-slate-500">{s.ip}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Assign Shift Modal */}
      <HrmModal
        open={showAssignModal}
        onClose={() => setShowAssignModal(false)}
        title="Assign Shift Schedule"
        maxWidth="max-w-lg"
        footer={
          <>
            <button onClick={() => setShowAssignModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={handleAssignShifts} className="rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Assign Shift</button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div>
            <label className="block font-bold mb-1">Shift *</label>
            <SearchableSelect className={inputCls} value={assignForm.shiftId} onChange={(e) => setAssignForm((p) => ({ ...p, shiftId: e.target.value }))}>
              {shifts.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.startTime} - {s.endTime})</option>)}
            </SearchableSelect>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">From Date *</label><input type="date" className={inputCls} value={assignForm.startDate} onChange={(e) => setAssignForm((p) => ({ ...p, startDate: e.target.value }))} /></div>
            <div><label className="block font-bold mb-1">To Date *</label><input type="date" className={inputCls} value={assignForm.endDate} onChange={(e) => setAssignForm((p) => ({ ...p, endDate: e.target.value }))} /></div>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-bold">Select Employees ({assignForm.userIds.length})</label>
              <button type="button" onClick={() => setAssignForm((p) => ({ ...p, userIds: p.userIds.length === employees.length ? [] : employees.map((e) => e.id) }))} className="text-[11px] font-bold text-indigo-600 cursor-pointer">
                {assignForm.userIds.length === employees.length ? 'Clear all' : 'Select all'}
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2 space-y-1">
              {employees.map((e) => (
                <label key={e.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                  <input type="checkbox" checked={assignForm.userIds.includes(e.id)} onChange={() => toggleAssignUser(e.id)} />
                  <span className="font-semibold">{e.empId} — {e.name}</span>
                  {!e.hasAppAccess && <span className="ml-auto text-[10px] font-bold text-amber-600">No Access</span>}
                </label>
              ))}
            </div>
          </div>
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input type="checkbox" checked={assignForm.setAsDefault} onChange={(e) => setAssignForm((p) => ({ ...p, setAsDefault: e.target.checked }))} />
            Also update employee's default shift
          </label>
        </div>
      </HrmModal>

      {/* Admin Kiosk / Staff Manual Punch Modal */}
      <HrmModal
        open={showManualModal}
        onClose={() => setShowManualModal(false)}
        title="Admin Kiosk / Manual Punch"
        subtitle="Record Check-In or Check-Out for any employee, including workers without app access."
        maxWidth="max-w-md"
        footer={
          <>
            <button onClick={() => setShowManualModal(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button
              onClick={handleManualPunch}
              className={`rounded-xl px-5 py-2 text-xs font-bold text-white cursor-pointer ${manualForm.action === 'check-in' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'}`}
            >
              Record {manualForm.action === 'check-in' ? 'Check-In' : 'Check-Out'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-bold mb-1">Employee *</label>
            <SearchableSelect className={inputCls} value={manualForm.userId} onChange={(e) => setManualForm((p) => ({ ...p, userId: e.target.value }))}>
              <option value="">Select Employee</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.empId} — {e.name} {!e.hasAppAccess ? '(No App Access)' : ''}</option>)}
            </SearchableSelect>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setManualForm((p) => ({ ...p, action: 'check-in' }))} className={`rounded-xl border py-2 font-bold cursor-pointer ${manualForm.action === 'check-in' ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200'}`}>Check-In (Green)</button>
            <button type="button" onClick={() => setManualForm((p) => ({ ...p, action: 'check-out' }))} className={`rounded-xl border py-2 font-bold cursor-pointer ${manualForm.action === 'check-out' ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200'}`}>Check-Out (Red)</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block font-bold mb-1">Shift</label><SearchableSelect className={inputCls} value={manualForm.shiftId} onChange={(e) => setManualForm((p) => ({ ...p, shiftId: e.target.value }))}>{shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SearchableSelect></div>
            <div><label className="block font-bold mb-1">Mode</label><SearchableSelect className={inputCls} value={manualForm.workMode} onChange={(e) => setManualForm((p) => ({ ...p, workMode: e.target.value }))}>{WORK_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</SearchableSelect></div>
          </div>
          <div><label className="block font-bold mb-1">Date & Time (blank = now)</label><input type="datetime-local" className={inputCls} value={manualForm.punchTime} onChange={(e) => setManualForm((p) => ({ ...p, punchTime: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Location</label><input className={inputCls} value={manualForm.location} onChange={(e) => setManualForm((p) => ({ ...p, location: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Note</label><input className={inputCls} value={manualForm.note} onChange={(e) => setManualForm((p) => ({ ...p, note: e.target.value }))} /></div>
        </div>
      </HrmModal>

      {/* Edit / Regularize Log Modal */}
      <HrmModal
        open={Boolean(editingLog)}
        onClose={() => setEditingLog(null)}
        title={`Regularize Attendance — ${editingLog?.user?.name || ''}`}
        maxWidth="max-w-lg"
        footer={
          <>
            <button onClick={() => setEditingLog(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 cursor-pointer">Cancel</button>
            <button onClick={saveEditLog} className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white cursor-pointer">Save Changes</button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div><label className="block font-bold mb-1">Check-In</label><input type="datetime-local" className={inputCls} value={editLogForm.checkIn || ''} onChange={(e) => setEditLogForm((p) => ({ ...p, checkIn: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Check-Out</label><input type="datetime-local" className={inputCls} value={editLogForm.checkOut || ''} onChange={(e) => setEditLogForm((p) => ({ ...p, checkOut: e.target.value }))} /></div>
          <div><label className="block font-bold mb-1">Shift</label><SearchableSelect className={inputCls} value={editLogForm.shiftId || ''} onChange={(e) => setEditLogForm((p) => ({ ...p, shiftId: e.target.value }))}>{shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SearchableSelect></div>
          <div><label className="block font-bold mb-1">Status</label><SearchableSelect className={inputCls} value={editLogForm.status || 'PRESENT'} onChange={(e) => setEditLogForm((p) => ({ ...p, status: e.target.value }))}>{['PRESENT', 'LATE', 'HALF_DAY', 'ON_DUTY', 'OVERTIME', 'ABSENT'].map((st) => <option key={st} value={st}>{st}</option>)}</SearchableSelect></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Check-In Location</label><input className={inputCls} value={editLogForm.checkInLocation || ''} onChange={(e) => setEditLogForm((p) => ({ ...p, checkInLocation: e.target.value }))} /></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Check-Out Location</label><input className={inputCls} value={editLogForm.checkOutLocation || ''} onChange={(e) => setEditLogForm((p) => ({ ...p, checkOutLocation: e.target.value }))} /></div>
          <div className="sm:col-span-2"><label className="block font-bold mb-1">Note</label><textarea rows={2} className={inputCls} value={editLogForm.note || ''} onChange={(e) => setEditLogForm((p) => ({ ...p, note: e.target.value }))} /></div>
        </div>
      </HrmModal>
    </div>
  );
}
