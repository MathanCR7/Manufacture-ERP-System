const prisma = require('../../database/prisma');
const {
  USER_MINI_SELECT,
  toIstDateStr,
  toIstMinutesOfDay,
  parseHHMM,
  getDateRangeArray,
  getWeekBounds,
  getDayOfWeek,
  parseJsonArray,
  getDefaultShift,
  getEffectiveShiftForUser,
  isHolidayApplicableToEmployee,
  buildError,
} = require('./hrm.helpers');

/**
 * Enhanced check-in saving Shift, GPS Coordinates, Location Label, Accuracy, Work Mode, Late Minutes
 */
async function checkIn(reqUser, body = {}, reqIp = '127.0.0.1') {
  const isAdminActor = reqUser.role === 'MAIN_MASTER';
  const targetUserId = isAdminActor && body.userId ? body.userId : reqUser.id;
  const punchTime = body.punchTime && isAdminActor ? new Date(body.punchTime) : new Date();
  if (Number.isNaN(punchTime.getTime())) throw buildError(400, 'Invalid check-in time');

  const workDate = body.workDate && isAdminActor ? body.workDate : toIstDateStr(punchTime);

  const existingActive = await prisma.attendanceLog.findFirst({
    where: { userId: targetUserId, checkOut: null },
    orderBy: { checkIn: 'desc' },
  });
  if (existingActive) {
    throw buildError(400, 'Already checked in. Please check out first.');
  }

  // Resolve shift: explicitly chosen -> assigned for date -> profile default -> system default
  let shift = null;
  if (body.shiftId) {
    shift = await prisma.hrmShift.findUnique({ where: { id: body.shiftId } });
  }
  if (!shift) {
    shift = await getEffectiveShiftForUser(targetUserId, workDate);
  }
  if (!shift) {
    shift = await getDefaultShift();
  }

  // Compute late minutes against shift start + grace
  let lateMinutes = 0;
  let status = 'PRESENT';
  if (shift?.startTime) {
    const shiftStartMin = parseHHMM(shift.startTime);
    const grace = Number(shift.graceMinutes || 0);
    const actualMin = toIstMinutesOfDay(punchTime);
    // Avoid false huge late mark on overnight shifts crossing midnight
    const diff = actualMin - shiftStartMin;
    if (diff > grace && diff < 720) {
      lateMinutes = diff;
      status = 'LATE';
    }
  }

  const lat = body.lat !== undefined && body.lat !== null && body.lat !== '' ? Number(body.lat) : null;
  const lng = body.lng !== undefined && body.lng !== null && body.lng !== '' ? Number(body.lng) : null;
  const accuracy = body.accuracy !== undefined && body.accuracy !== null && body.accuracy !== '' ? Number(body.accuracy) : null;

  const log = await prisma.attendanceLog.create({
    data: {
      userId: targetUserId,
      checkIn: punchTime,
      workDate,
      ipAddress: reqIp || '127.0.0.1',
      shiftId: shift?.id || null,
      shiftName: shift?.name || body.shiftName || 'General',
      checkInLat: Number.isFinite(lat) ? lat : null,
      checkInLng: Number.isFinite(lng) ? lng : null,
      checkInLocation: body.location ? String(body.location).trim() : (Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : null),
      checkInAccuracy: Number.isFinite(accuracy) ? accuracy : null,
      workMode: body.workMode || 'OFFICE',
      status,
      lateMinutes,
      source: isAdminActor && body.userId && body.userId !== reqUser.id ? 'ADMIN_MANUAL' : 'WEB',
      checkInNote: body.note ? String(body.note).trim() : null,
    },
    include: {
      user: { select: USER_MINI_SELECT },
      shift: true,
    },
  });

  return log;
}

/**
 * Enhanced check-out saving Check-Out GPS Location, Time, Duration, Overtime, Half-Day status, and Note
 */
async function checkOut(reqUser, body = {}) {
  const isAdminActor = reqUser.role === 'MAIN_MASTER';
  const targetUserId = isAdminActor && body.userId ? body.userId : reqUser.id;
  const punchTime = body.punchTime && isAdminActor ? new Date(body.punchTime) : new Date();
  if (Number.isNaN(punchTime.getTime())) throw buildError(400, 'Invalid check-out time');

  const existing = await prisma.attendanceLog.findFirst({
    where: body.logId
      ? { id: body.logId, userId: targetUserId }
      : { userId: targetUserId, checkOut: null },
    orderBy: { checkIn: 'desc' },
    include: { shift: true },
  });
  if (!existing) {
    throw buildError(400, 'No active check-in found.');
  }
  if (existing.checkOut && !isAdminActor) {
    throw buildError(400, 'This session is already checked out.');
  }

  const durationMins = Math.max(0, Math.round((punchTime.getTime() - new Date(existing.checkIn).getTime()) / 60000));
  const fullDayMins = Number(existing.shift?.fullDayHours || 8) * 60;
  const halfDayMins = Number(existing.shift?.halfDayHours || 4) * 60;
  const overtimeMinutes = Math.max(0, durationMins - fullDayMins);

  let status = existing.status || 'PRESENT';
  if (durationMins < halfDayMins && status !== 'ON_DUTY') {
    status = 'HALF_DAY';
  } else if (overtimeMinutes >= 30 && status === 'PRESENT') {
    status = 'OVERTIME';
  }

  const lat = body.lat !== undefined && body.lat !== null && body.lat !== '' ? Number(body.lat) : null;
  const lng = body.lng !== undefined && body.lng !== null && body.lng !== '' ? Number(body.lng) : null;
  const accuracy = body.accuracy !== undefined && body.accuracy !== null && body.accuracy !== '' ? Number(body.accuracy) : null;

  const log = await prisma.attendanceLog.update({
    where: { id: existing.id },
    data: {
      checkOut: punchTime,
      duration: durationMins,
      overtimeMinutes,
      status,
      checkOutLat: Number.isFinite(lat) ? lat : existing.checkOutLat,
      checkOutLng: Number.isFinite(lng) ? lng : existing.checkOutLng,
      checkOutLocation: body.location
        ? String(body.location).trim()
        : (Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : existing.checkOutLocation),
      checkOutAccuracy: Number.isFinite(accuracy) ? accuracy : existing.checkOutAccuracy,
      note: body.note !== undefined ? (String(body.note || '').trim() || null) : existing.note,
    },
    include: {
      user: { select: USER_MINI_SELECT },
      shift: true,
    },
  });

  return log;
}

async function getMyStatus(userId) {
  const todayStr = toIstDateStr();
  const [active, shift, todayLogs] = await Promise.all([
    prisma.attendanceLog.findFirst({
      where: { userId, checkOut: null },
      orderBy: { checkIn: 'desc' },
      include: { shift: true },
    }),
    getEffectiveShiftForUser(userId, todayStr),
    prisma.attendanceLog.findMany({
      where: { userId, workDate: todayStr },
      orderBy: { checkIn: 'desc' },
      include: { shift: true },
    }),
  ]);

  const completedMinutes = todayLogs
    .filter((l) => l.checkOut)
    .reduce((acc, l) => acc + Number(l.duration || 0), 0);

  return {
    isCheckedIn: Boolean(active),
    activeLog: active || null,
    todayShift: shift || null,
    todayCompletedMinutes: completedMinutes,
    todayLogs,
    today: todayStr,
  };
}

/**
 * Weekly Attendance Summary Timeline (matching screenshot 9!)
 */
async function getAttendanceSummary(userId, startDate, endDate) {
  const todayStr = toIstDateStr();
  const bounds = startDate && endDate ? { weekStart: startDate, weekEnd: endDate, dates: getDateRangeArray(startDate, endDate) } : getWeekBounds(todayStr);

  const [logs, assignments, profile, defaultShift, holidays, leaves] = await Promise.all([
    prisma.attendanceLog.findMany({
      where: {
        userId,
        workDate: { in: bounds.dates },
      },
      orderBy: { checkIn: 'asc' },
      include: { shift: true },
    }),
    prisma.hrmShiftAssignment.findMany({
      where: { userId, date: { in: bounds.dates } },
      include: { shift: true },
    }),
    prisma.hrmEmployeeProfile.findUnique({ where: { userId }, include: { defaultShift: true } }),
    getDefaultShift(),
    prisma.hrmHoliday.findMany({
      where: {
        date: { lte: bounds.weekEnd },
      },
    }),
    prisma.hrmLeaveRequest.findMany({
      where: {
        userId,
        status: 'APPROVED',
        startDate: { lte: bounds.weekEnd },
        endDate: { gte: bounds.weekStart },
      },
      include: { leaveType: true },
    }),
  ]);

  const assignMap = new Map(assignments.map((a) => [a.date, a.shift]));
  const baseShift = profile?.defaultShift || defaultShift;

  let presentDays = 0;
  let absentDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let onDutyDays = 0;
  let holidayDays = 0;
  let weekendDays = 0;
  let totalMinutes = 0;

  const rows = bounds.dates.map((d) => {
    const dow = getDayOfWeek(d);
    const dayShift = assignMap.get(d) || baseShift;
    const offDays = parseJsonArray(dayShift?.weeklyOffDays, [0, 6]).map(Number);
    const dayLogs = logs.filter((l) => (l.workDate || toIstDateStr(l.checkIn)) === d);
    const mins = dayLogs.reduce((acc, l) => {
      if (l.duration !== null && l.duration !== undefined) return acc + Number(l.duration);
      if (!l.checkOut && d === todayStr) return acc + Math.max(0, Math.round((Date.now() - new Date(l.checkIn).getTime()) / 60000));
      return acc;
    }, 0);
    totalMinutes += mins;

    const holiday = holidays.find((h) => h.date <= d && (h.endDate || h.date) >= d && isHolidayApplicableToEmployee(h, profile, dayShift));
    const leave = leaves.find((lv) => lv.startDate <= d && lv.endDate >= d);

    let status = 'UPCOMING';
    if (dayLogs.length > 0) {
      if (dayLogs.some((l) => l.status === 'ON_DUTY')) {
        status = 'ON_DUTY';
        onDutyDays += 1;
      } else {
        status = dayLogs.some((l) => (l.lateMinutes || 0) > 0) ? 'LATE' : 'PRESENT';
        presentDays += 1;
      }
    } else if (holiday) {
      status = 'HOLIDAY';
      holidayDays += 1;
    } else if (leave) {
      status = 'LEAVE';
      if (leave.leaveType?.isPaid !== false) paidLeaveDays += leave.isHalfDay ? 0.5 : 1;
      else unpaidLeaveDays += leave.isHalfDay ? 0.5 : 1;
    } else if (offDays.includes(dow)) {
      status = 'WEEKEND';
      weekendDays += 1;
    } else if (d < todayStr) {
      status = 'ABSENT';
      absentDays += 1;
    } else if (d === todayStr) {
      status = 'TODAY';
    }

    return {
      date: d,
      dayOfWeek: dow,
      isToday: d === todayStr,
      status,
      shift: dayShift ? { id: dayShift.id, name: dayShift.name, startTime: dayShift.startTime, endTime: dayShift.endTime, color: dayShift.color } : null,
      workedMinutes: mins,
      firstCheckIn: dayLogs[0]?.checkIn || null,
      lastCheckOut: dayLogs[dayLogs.length - 1]?.checkOut || null,
      lateMinutes: dayLogs[0]?.lateMinutes || 0,
      checkInLocation: dayLogs[0]?.checkInLocation || null,
      checkOutLocation: dayLogs[dayLogs.length - 1]?.checkOutLocation || null,
      holidayName: holiday?.name || null,
      leaveType: leave?.leaveType?.name || null,
      logs: dayLogs,
    };
  });

  const payableDays = presentDays + onDutyDays + paidLeaveDays + holidayDays + weekendDays;

  return {
    weekStart: bounds.weekStart,
    weekEnd: bounds.weekEnd,
    defaultShift: baseShift,
    summary: {
      payableDays,
      presentDays,
      absentDays,
      onDutyDays,
      paidLeaveDays,
      unpaidLeaveDays,
      holidayDays,
      weekendDays,
      totalMinutes,
    },
    rows,
  };
}

/**
 * Live Team Attendance Board (matching screenshot 11: Checked In vs Yet to check-in vs Checked Out vs On Leave)
 */
async function getTeamLiveBoard(dateStr = toIstDateStr(), requester = null) {
  const [users, profiles, assignments, logs, leaves, defaultShift] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: USER_MINI_SELECT,
      orderBy: [{ empId: 'asc' }, { name: 'asc' }],
    }),
    prisma.hrmEmployeeProfile.findMany({ include: { defaultShift: true } }),
    prisma.hrmShiftAssignment.findMany({ where: { date: dateStr }, include: { shift: true } }),
    prisma.attendanceLog.findMany({
      where: {
        OR: [
          { workDate: dateStr },
          { checkOut: null },
        ],
      },
      orderBy: { checkIn: 'desc' },
      include: { shift: true },
    }),
    prisma.hrmLeaveRequest.findMany({
      where: {
        status: 'APPROVED',
        startDate: { lte: dateStr },
        endDate: { gte: dateStr },
      },
      include: { leaveType: true },
    }),
    getDefaultShift(),
  ]);

  const profMap = new Map(profiles.map((p) => [p.userId, p]));
  const assignMap = new Map(assignments.map((a) => [a.userId, a.shift]));
  const leaveMap = new Map(leaves.map((lv) => [lv.userId, lv]));

  const checkedIn = [];
  const yetToCheckIn = [];
  const checkedOut = [];
  const onLeave = [];

  for (const u of users) {
    const prof = profMap.get(u.id);
    const shift = assignMap.get(u.id) || prof?.defaultShift || defaultShift;
    const uLogs = logs.filter((l) => l.userId === u.id && (l.workDate === dateStr || !l.checkOut));
    const active = uLogs.find((l) => !l.checkOut);
    const todayDone = uLogs.find((l) => l.workDate === dateStr && l.checkOut);
    const leave = leaveMap.get(u.id);

    const card = {
      id: u.id,
      empId: u.empId || '—',
      name: u.name,
      role: u.role,
      contactNo: u.contactNo,
      profilePhoto: u.profilePhoto,
      hasAppAccess: u.hasAppAccess !== false,
      department: prof?.department || 'Production',
      designation: prof?.designation || String(u.role || '').replace(/_/g, ' '),
      shift: shift ? { id: shift.id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime, color: shift.color } : null,
      activeLog: active || null,
      lastLog: todayDone || null,
      leaveType: leave?.leaveType?.name || null,
    };

    if (active) {
      checkedIn.push(card);
    } else if (todayDone) {
      checkedOut.push(card);
    } else if (leave) {
      onLeave.push(card);
    } else {
      yetToCheckIn.push(card);
    }
  }

  return {
    date: dateStr,
    counts: {
      total: users.length,
      checkedIn: checkedIn.length,
      yetToCheckIn: yetToCheckIn.length,
      checkedOut: checkedOut.length,
      onLeave: onLeave.length,
    },
    checkedIn,
    yetToCheckIn,
    checkedOut,
    onLeave,
  };
}

/**
 * Shift Roster Matrix (matching screenshot 10!)
 */
async function getShiftRoster(startDate, endDate, filters = {}) {
  const bounds = startDate && endDate ? { weekStart: startDate, weekEnd: endDate, dates: getDateRangeArray(startDate, endDate) } : getWeekBounds(toIstDateStr());
  const whereUser = { isActive: true };
  if (filters.access === 'WITH_ACCESS') whereUser.hasAppAccess = true;
  if (filters.access === 'WITHOUT_ACCESS') whereUser.hasAppAccess = false;

  const [users, profiles, shifts, assignments] = await Promise.all([
    prisma.user.findMany({ where: whereUser, select: USER_MINI_SELECT, orderBy: [{ empId: 'asc' }, { name: 'asc' }] }),
    prisma.hrmEmployeeProfile.findMany({ include: { defaultShift: true } }),
    prisma.hrmShift.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
    prisma.hrmShiftAssignment.findMany({
      where: { date: { in: bounds.dates } },
      include: { shift: true },
    }),
  ]);

  const profMap = new Map(profiles.map((p) => [p.userId, p]));
  const defShift = shifts.find((s) => s.isDefault) || shifts[0] || null;
  const assignKeyMap = new Map(assignments.map((a) => [`${a.userId}_${a.date}`, a]));

  let list = users;
  if (filters.department && filters.department !== 'ALL') {
    list = list.filter((u) => String(profMap.get(u.id)?.department || '').toLowerCase() === String(filters.department).toLowerCase());
  }
  if (filters.scope === 'DIRECT' && filters.requesterId) {
    const directs = list.filter((u) => profMap.get(u.id)?.reportingManagerId === filters.requesterId);
    if (directs.length > 0) list = directs;
  }

  const rows = list.map((u) => {
    const prof = profMap.get(u.id);
    const baseShift = prof?.defaultShift || defShift;
    const days = {};
    for (const d of bounds.dates) {
      const a = assignKeyMap.get(`${u.id}_${d}`);
      const s = a?.shift || baseShift;
      days[d] = {
        assignmentId: a?.id || null,
        isCustom: Boolean(a),
        shiftId: s?.id || null,
        shiftName: s?.name || 'General',
        shiftCode: s?.code || 'GEN',
        startTime: s?.startTime || '09:00',
        endTime: s?.endTime || '18:00',
        color: s?.color || '#4F46E5',
        note: a?.note || null,
      };
    }
    return {
      user: {
        id: u.id,
        empId: u.empId || '—',
        name: u.name,
        role: u.role,
        profilePhoto: u.profilePhoto,
        hasAppAccess: u.hasAppAccess !== false,
        department: prof?.department || 'Production',
      },
      days,
    };
  });

  return {
    weekStart: bounds.weekStart,
    weekEnd: bounds.weekEnd,
    dates: bounds.dates,
    shifts,
    rows,
  };
}

/**
 * Bulk Assign Shift to one or many employees over a date range
 */
async function assignShifts(body, actor) {
  const { userIds = [], shiftId, startDate, endDate, note, setAsDefault = false } = body;
  if (!Array.isArray(userIds) || userIds.length === 0) throw buildError(400, 'Select at least one employee.');
  if (!shiftId) throw buildError(400, 'Please select a shift.');
  if (!startDate || !endDate) throw buildError(400, 'Start and end dates are required.');

  const shift = await prisma.hrmShift.findUnique({ where: { id: shiftId } });
  if (!shift) throw buildError(404, 'Shift not found');

  const dates = getDateRangeArray(startDate, endDate);
  if (dates.length === 0) throw buildError(400, 'Invalid date range.');

  let count = 0;
  for (const uid of userIds) {
    for (const d of dates) {
      await prisma.hrmShiftAssignment.upsert({
        where: { userId_date: { userId: uid, date: d } },
        update: { shiftId, note: note || null, assignedBy: actor?.name || actor?.id || 'HR' },
        create: { userId: uid, shiftId, date: d, note: note || null, assignedBy: actor?.name || actor?.id || 'HR' },
      });
      count += 1;
    }
    if (setAsDefault) {
      await prisma.hrmEmployeeProfile.upsert({
        where: { userId: uid },
        update: { defaultShiftId: shiftId },
        create: { userId: uid, defaultShiftId: shiftId },
      });
    }
  }

  return { success: true, assignedCount: count, shiftName: shift.name, days: dates.length, employees: userIds.length };
}

/**
 * List attendance logs (Admin sees all or filtered; Staff sees own)
 */
async function listAttendanceLogs(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const { fromDate, toDate, userId, status, workMode } = query;
  const where = {};

  if (!isViewer) {
    where.userId = reqUser.id;
  } else if (userId && userId !== 'ALL') {
    where.userId = userId;
  }

  if (fromDate) where.checkIn = { ...where.checkIn, gte: new Date(`${fromDate}T00:00:00`) };
  if (toDate) where.checkIn = { ...where.checkIn, lte: new Date(`${toDate}T23:59:59`) };
  if (status && status !== 'ALL') where.status = status;
  if (workMode && workMode !== 'ALL') where.workMode = workMode;

  return prisma.attendanceLog.findMany({
    where,
    orderBy: { checkIn: 'desc' },
    take: 500,
    include: {
      user: { select: USER_MINI_SELECT },
      shift: true,
    },
  });
}

/**
 * Admin update / regularize an attendance log directly in Prisma
 */
async function updateAttendanceLog(logId, body, actor) {
  const existing = await prisma.attendanceLog.findUnique({ where: { id: logId }, include: { shift: true } });
  if (!existing) throw buildError(404, 'Attendance log not found');

  const checkInDate = body.checkIn ? new Date(body.checkIn) : existing.checkIn;
  const checkOutDate = body.checkOut === null ? null : (body.checkOut ? new Date(body.checkOut) : existing.checkOut);
  const duration = checkOutDate ? Math.max(0, Math.round((checkOutDate.getTime() - checkInDate.getTime()) / 60000)) : null;

  let shift = existing.shift;
  if (body.shiftId && body.shiftId !== existing.shiftId) {
    shift = await prisma.hrmShift.findUnique({ where: { id: body.shiftId } });
  }

  const fullDayMins = Number(shift?.fullDayHours || 8) * 60;
  const overtimeMinutes = duration !== null ? Math.max(0, duration - fullDayMins) : existing.overtimeMinutes;

  return prisma.attendanceLog.update({
    where: { id: logId },
    data: {
      checkIn: checkInDate,
      checkOut: checkOutDate,
      duration,
      workDate: toIstDateStr(checkInDate),
      shiftId: shift?.id || existing.shiftId,
      shiftName: shift?.name || existing.shiftName,
      checkInLocation: body.checkInLocation !== undefined ? body.checkInLocation : existing.checkInLocation,
      checkOutLocation: body.checkOutLocation !== undefined ? body.checkOutLocation : existing.checkOutLocation,
      workMode: body.workMode || existing.workMode,
      status: body.status || existing.status,
      overtimeMinutes,
      note: body.note !== undefined ? body.note : existing.note,
      regularized: true,
      regularizedBy: actor?.name || actor?.id || 'HR Admin',
    },
    include: {
      user: { select: USER_MINI_SELECT },
      shift: true,
    },
  });
}

async function deleteAttendanceLog(logId) {
  await prisma.attendanceLog.delete({ where: { id: logId } });
  return { success: true };
}

async function listSessions(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const where = {};
  if (!isViewer) where.userId = reqUser.id;
  else if (query.userId && query.userId !== 'ALL') where.userId = query.userId;
  if (query.fromDate) where.loginAt = { ...where.loginAt, gte: new Date(`${query.fromDate}T00:00:00`) };
  if (query.toDate) where.loginAt = { ...where.loginAt, lte: new Date(`${query.toDate}T23:59:59`) };

  return prisma.userSessionLog.findMany({
    where,
    orderBy: { loginAt: 'desc' },
    take: 300,
    include: { user: { select: USER_MINI_SELECT } },
  });
}

module.exports = {
  checkIn,
  checkOut,
  getMyStatus,
  getAttendanceSummary,
  getTeamLiveBoard,
  getShiftRoster,
  assignShifts,
  listAttendanceLogs,
  updateAttendanceLog,
  deleteAttendanceLog,
  listSessions,
};
