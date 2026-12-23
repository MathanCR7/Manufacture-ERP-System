import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Loader2, FileBarChart2, AlertCircle } from 'lucide-react';
import { api } from '@/lib/axios';
import { HrmModal } from './HrmUI';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { fmtDateDisplay, todayIstStr, toastSuccess, toastError, extractErrMsg } from '../utils/hrmUtils';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getDatesBetween(startStr, endStr) {
  if (!startStr || !endStr || endStr < startStr) return [];
  const dates = [];
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const cur = new Date(start);
  let guard = 0;
  while (cur <= end && guard < 90) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard += 1;
  }
  return dates;
}

function fmtDayLabel(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const dow = DAY_NAMES[d.getUTCDay()];
  return `${dow} ${fmtDateDisplay(dateStr)}`;
}

function parseExistingDayMap(editingRequest) {
  const map = {};
  if (!editingRequest) return map;
  const raw = editingRequest.halfDaySession;
  if (typeof raw === 'string' && raw.trim().startsWith('[')) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach((s) => {
          if (s?.date && s?.duration) map[s.date] = s.duration;
        });
        return map;
      }
    } catch {}
  }
  if (editingRequest.isHalfDay && editingRequest.startDate) {
    map[editingRequest.startDate] = raw === 'SECOND_HALF' ? 'SECOND_HALF' : 'FIRST_HALF';
  }
  return map;
}

/**
 * Shared Apply / Edit Leave Modal matching the Zoho-style per-day duration layout + live balance sidebar.
 * - Uses ERP's SearchableSelect for all dropdowns (zero raw <select> elements).
 * - Calculates total days excluding applicable holidays, with Full Day / First Half / Second Half per date.
 * - Live balance preview reminds users that leave is only deducted once accepted by Admin/Supervisor.
 */
export default function LeaveApplicationModal({
  open,
  onClose,
  onSuccess,
  editingRequest = null,
  leaveTypes = [],
  balances = [],
  holidays = [],
  employees = [],
  isAdmin = false,
  isViewer = false,
  currentUser = null,
  year = new Date().getFullYear(),
}) {
  const navigate = useNavigate();
  const isEditing = Boolean(editingRequest?.id);

  const [userId, setUserId] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [startDate, setStartDate] = useState(todayIstStr());
  const [endDate, setEndDate] = useState(todayIstStr());
  const [dayMap, setDayMap] = useState({});
  const [teamEmailId, setTeamEmailId] = useState('');
  const [reason, setReason] = useState('');
  const [autoApprove, setAutoApprove] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const activeLeaveTypes = useMemo(
    () => (Array.isArray(leaveTypes) ? leaveTypes.filter((lt) => lt.isActive !== false) : []),
    [leaveTypes]
  );

  useEffect(() => {
    if (!open) return;
    if (editingRequest) {
      setUserId(editingRequest.userId || '');
      setLeaveTypeId(editingRequest.leaveTypeId || '');
      setStartDate(editingRequest.startDate || todayIstStr());
      setEndDate(editingRequest.endDate || editingRequest.startDate || todayIstStr());
      setDayMap(parseExistingDayMap(editingRequest));
      setTeamEmailId(editingRequest.teamEmailId || '');
      setReason(editingRequest.reason || '');
      setAutoApprove(false);
    } else {
      setUserId('');
      setLeaveTypeId(activeLeaveTypes[0]?.id || '');
      setStartDate(todayIstStr());
      setEndDate(todayIstStr());
      setDayMap({});
      setTeamEmailId('');
      setReason('');
      setAutoApprove(false);
    }
  }, [open, editingRequest, activeLeaveTypes.length]);

  const dateList = useMemo(() => getDatesBetween(startDate, endDate), [startDate, endDate]);

  const holidayDateSet = useMemo(() => {
    const s = new Set();
    (Array.isArray(holidays) ? holidays : []).forEach((h) => {
      if (!h?.date) return;
      getDatesBetween(h.date, h.endDate || h.date).forEach((d) => s.add(d));
    });
    return s;
  }, [holidays]);

  const dayRows = useMemo(
    () =>
      dateList.map((d) => {
        const isHoliday = holidayDateSet.has(d);
        const duration = dayMap[d] || 'FULL_DAY';
        return {
          date: d,
          label: fmtDayLabel(d),
          isHoliday,
          duration,
          days: isHoliday ? 0 : duration === 'FULL_DAY' ? 1 : 0.5,
        };
      }),
    [dateList, dayMap, holidayDateSet]
  );

  const totalDays = useMemo(() => dayRows.reduce((sum, r) => sum + r.days, 0), [dayRows]);

  const selectedLeaveType = useMemo(
    () => activeLeaveTypes.find((lt) => lt.id === leaveTypeId) || leaveTypes.find((lt) => lt.id === leaveTypeId) || null,
    [activeLeaveTypes, leaveTypes, leaveTypeId]
  );

  const selectedBalance = useMemo(() => {
    const bal = (Array.isArray(balances) ? balances : []).find((b) => b.leaveTypeId === leaveTypeId);
    if (!bal) {
      return { allocated: Number(selectedLeaveType?.annualQuota || 0), used: 0, pending: 0, available: Number(selectedLeaveType?.annualQuota || 0) };
    }
    const allocated = Number(bal.allocated || 0) + Number(bal.carryForward || 0);
    const used = Number(bal.used || 0);
    // If editing an already-approved leave of the same type, add its old days back for preview
    const creditBack = isEditing && editingRequest?.status === 'APPROVED' && editingRequest?.leaveTypeId === leaveTypeId
      ? Number(editingRequest.daysCount || 0)
      : 0;
    return {
      allocated,
      used: Math.max(0, used - creditBack),
      pending: Number(bal.pending || 0),
      available: Math.max(0, allocated - Math.max(0, used - creditBack)),
    };
  }, [balances, leaveTypeId, selectedLeaveType, isEditing, editingRequest]);

  const balanceAfterBooking = Number((selectedBalance.available - totalDays).toFixed(2));
  const isOverQuota = Boolean(
    selectedLeaveType?.isPaid &&
    Number(selectedLeaveType?.annualQuota || 0) > 0 &&
    balanceAfterBooking < 0 &&
    !isAdmin
  );

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!leaveTypeId) {
      toastError('Please select a leave type');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      toastError('Please select a valid date range');
      return;
    }
    if (totalDays <= 0) {
      toastError('Selected dates have 0 working days');
      return;
    }
    if (isOverQuota) {
      toastError('Insufficient leave balance', `Available: ${selectedBalance.available} day(s), Requested: ${totalDays} day(s).`);
      return;
    }

    const daySelections = dayRows.map((r) => ({ date: r.date, duration: r.duration }));
    const computedHalfDay = daySelections.length === 1 && daySelections[0].duration !== 'FULL_DAY';
    const payload = {
      leaveTypeId,
      startDate,
      endDate,
      isHalfDay: computedHalfDay,
      halfDaySession: computedHalfDay ? daySelections[0].duration : undefined,
      daySelections,
      teamEmailId: teamEmailId.trim() || undefined,
      reason: reason.trim() || undefined,
      ...(!isEditing && isAdmin ? { userId: userId || undefined, autoApprove } : {}),
    };

    setSubmitting(true);
    try {
      if (isEditing) {
        await api.patch(`/hrm/leave-requests/${editingRequest.id}`, payload);
        toastSuccess('Leave request updated');
      } else {
        const res = await api.post('/hrm/leave-requests', payload);
        toastSuccess(
          res.data?.status === 'APPROVED' ? 'Leave approved & recorded' : 'Leave request submitted for approval',
          res.data?.status === 'PENDING' ? 'Admin & Supervisor have been notified.' : undefined
        );
      }
      onSuccess?.();
      onClose?.();
    } catch (err) {
      toastError(isEditing ? 'Failed to update leave' : 'Could not submit leave', extractErrMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white';
  const reqYear = Number(String(startDate || year).slice(0, 4)) || year;

  return (
    <HrmModal
      open={open}
      onClose={() => !submitting && onClose?.()}
      title={isEditing ? 'Update Leave Request' : 'Apply Leave'}
      subtitle={
        isEditing
          ? 'Only Master Admin and Supervisor (own leave) can modify leave requests.'
          : 'Submitted requests require Admin or Supervisor approval. Leave balance is deducted only after acceptance.'
      }
      maxWidth="max-w-4xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Total booking: <strong className="text-slate-900 dark:text-white">{totalDays} Day(s)</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || totalDays <= 0 || isOverQuota}
              onClick={handleSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700 cursor-pointer disabled:opacity-50 transition"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isEditing ? 'Update Leave' : 'Submit'}
            </button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start text-xs">
        {/* Left Main Form */}
        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
          {!isEditing && isAdmin && employees.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2 sm:items-center">
              <label className="font-bold text-slate-600 dark:text-slate-300">Employee</label>
              <SearchableSelect
                className="w-full h-9 text-xs"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                searchPlaceholder="Search employee..."
              >
                <option value="">Myself ({currentUser?.name})</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.empId} — {emp.name} {!emp.hasAppAccess ? '(No Access)' : ''}
                  </option>
                ))}
              </SearchableSelect>
            </div>
          )}

          {/* Leave Type */}
          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2 sm:items-center">
            <label className="font-bold text-slate-600 dark:text-slate-300">
              Leave type <span className="text-rose-500">*</span>
            </label>
            <SearchableSelect
              required
              value={leaveTypeId}
              onChange={(e) => setLeaveTypeId(e.target.value)}
              searchPlaceholder="Search leave type..."
              className="w-full h-9 text-xs"
            >
              <option value="">Select leave type</option>
              {activeLeaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>
                  {lt.name} ({lt.isPaid ? 'Paid' : 'Unpaid'})
                </option>
              ))}
            </SearchableSelect>
          </div>

          {/* Date Range */}
          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2 sm:items-start">
            <label className="font-bold text-slate-600 dark:text-slate-300 sm:pt-2">
              Date <span className="text-rose-500">*</span>
            </label>
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="date"
                  required
                  className={inputCls}
                  value={startDate}
                  onChange={(e) => {
                    const v = e.target.value;
                    setStartDate(v);
                    if (endDate < v) setEndDate(v);
                  }}
                />
                <input
                  type="date"
                  required
                  min={startDate}
                  className={inputCls}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>

              {/* Per-day Full / Half Day Breakdown Table (matching reference screenshot) */}
              {dayRows.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 scrollbar-thin">
                    {dayRows.map((row) => (
                      <div key={row.date} className="grid grid-cols-[1fr_160px] items-center gap-3 px-3.5 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{row.label}</span>
                          {row.isHoliday && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950 dark:text-sky-300">
                              Holiday (0d)
                            </span>
                          )}
                        </div>
                        {row.isHoliday ? (
                          <span className="text-right text-[11px] font-semibold text-slate-400">Excluded</span>
                        ) : (
                          <SearchableSelect
                            value={row.duration}
                            onChange={(e) => setDayMap((prev) => ({ ...prev, [row.date]: e.target.value }))}
                            className="w-full h-8 text-xs"
                          >
                            <option value="FULL_DAY">Full Day</option>
                            <option value="FIRST_HALF">First Half (0.5)</option>
                            <option value="SECOND_HALF">Second Half (0.5)</option>
                          </SearchableSelect>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-extrabold dark:border-slate-800 dark:bg-slate-950/60">
                    <span className="text-slate-500">Total</span>
                    <span className="text-slate-900 dark:text-white">{totalDays} Day(s)</span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Team Email ID */}
          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2 sm:items-center">
            <label className="font-bold text-slate-600 dark:text-slate-300">Team Email ID</label>
            <input
              type="email"
              className={inputCls}
              value={teamEmailId}
              onChange={(e) => setTeamEmailId(e.target.value)}
              placeholder="team@company.com"
            />
          </div>

          {/* Reason */}
          <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-2 sm:items-start">
            <label className="font-bold text-slate-600 dark:text-slate-300 sm:pt-2">Reason for leave</label>
            <textarea
              rows={3}
              className={inputCls}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Enter reason for leave..."
            />
          </div>

          {!isEditing && isAdmin && (
            <div className="sm:pl-[148px]">
              <label className="inline-flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                />
                Approve immediately (Admin override)
              </label>
            </div>
          )}
        </form>

        {/* Right Live Balance Sidebar (matching reference screenshot) */}
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 border-b border-slate-100 pb-2 dark:border-slate-800">
              <span>As on {fmtDateDisplay(startDate)}</span>
              <span>Day(s)</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Available balance</span>
              <span className="font-extrabold text-emerald-600 dark:text-emerald-400">{selectedBalance.available}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Current booking</span>
              <span className="font-bold text-slate-900 dark:text-white">{totalDays}</span>
            </div>
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="font-bold text-blue-600 dark:text-blue-400">Balance after booking</span>
              <span className={`font-extrabold ${balanceAfterBooking < 0 ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
                {balanceAfterBooking}
              </span>
            </div>
            {selectedBalance.pending > 0 && (
              <p className="text-[10.5px] text-amber-600 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30 rounded-lg px-2 py-1">
                {selectedBalance.pending}d pending approval (not deducted yet)
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-2">
            <div className="text-[11px] font-bold text-slate-500 border-b border-slate-100 pb-2 dark:border-slate-800">
              As on 31-Dec-{reqYear}
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">Estimated balance</span>
              <span className={`font-extrabold ${balanceAfterBooking < 0 ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
                {balanceAfterBooking}
              </span>
            </div>
          </div>

          {isOverQuota && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[11px] font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Exceeds available {selectedLeaveType?.name} balance.</span>
            </div>
          )}

          {isViewer && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                navigate('/hrm/reports');
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 cursor-pointer dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 transition"
            >
              <FileBarChart2 className="h-3.5 w-3.5" /> View Leave Report
            </button>
          )}
        </div>
      </div>
    </HrmModal>
  );
}
