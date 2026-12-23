const prisma = require('../../database/prisma');
const userService = require('../user/user.service');
const {
  USER_PUBLIC_SELECT,
  USER_MINI_SELECT,
  toIstDateStr,
  getWeekBounds,
  getDayOfWeek,
  parseDateOrNull,
  cleanStr,
  parseJsonArray,
  getDefaultShift,
  getEffectiveShiftForUser,
  ensureProfileForUser,
  ensureOnboardingTasksForUser,
  ensureLeaveBalancesForUser,
  isHolidayApplicableToEmployee,
  mapUserWithProfile,
  buildError,
} = require('./hrm.helpers');

/**
 * Reconciles all existing User records from User Management into HRM tables
 * without modifying any User Management code or deleting any data.
 */
async function syncAllUsersFromUserManagement(year = new Date().getFullYear()) {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      empId: true,
      role: true,
      doj: true,
      name: true,
      hasAppAccess: true,
      isActive: true,
    },
  });
  const defaultShift = await getDefaultShift();
  let createdProfiles = 0;
  let updatedSyncTimestamps = 0;

  for (const u of users) {
    const existing = await prisma.hrmEmployeeProfile.findUnique({ where: { userId: u.id } });
    if (!existing) {
      await ensureProfileForUser(u, defaultShift?.id || null);
      await ensureOnboardingTasksForUser(u.id, true, 'User Management Sync');
      createdProfiles += 1;
    } else {
      await prisma.hrmEmployeeProfile.update({
        where: { userId: u.id },
        data: {
          lastSyncedAt: new Date(),
          ...(existing.badgeCode ? {} : { badgeCode: u.empId || null }),
          ...(existing.defaultShiftId ? {} : { defaultShiftId: defaultShift?.id || null }),
        },
      });
      await ensureOnboardingTasksForUser(u.id, existing.onboardingStatus === 'COMPLETED', 'User Management Sync');
      updatedSyncTimestamps += 1;
    }
    await ensureLeaveBalancesForUser(u.id, year);
  }

  return {
    totalUsers: users.length,
    withAppAccess: users.filter((u) => u.hasAppAccess !== false).length,
    withoutAppAccess: users.filter((u) => u.hasAppAccess === false).length,
    activeUsers: users.filter((u) => u.isActive !== false).length,
    createdProfiles,
    updatedSyncTimestamps,
    syncedAt: new Date().toISOString(),
  };
}

async function listEmployees(filters = {}) {
  const { search, department, role, access, onboardingStatus, includeInactive } = filters;

  const where = {};
  if (includeInactive !== 'true' && includeInactive !== true) {
    where.isActive = true;
  }
  if (role && role !== 'ALL') {
    where.role = role;
  }
  if (access === 'WITH_ACCESS') {
    where.hasAppAccess = true;
  } else if (access === 'WITHOUT_ACCESS') {
    where.hasAppAccess = false;
  }

  const [users, profiles, tasks, shifts] = await Promise.all([
    prisma.user.findMany({
      where,
      select: USER_PUBLIC_SELECT,
      orderBy: [{ empId: 'asc' }, { name: 'asc' }],
    }),
    prisma.hrmEmployeeProfile.findMany(),
    prisma.hrmOnboardingTask.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.hrmShift.findMany({ orderBy: { name: 'asc' } }),
  ]);

  const profileMap = new Map(profiles.map((p) => [p.userId, p]));
  const shiftsMap = new Map(shifts.map((s) => [s.id, s]));
  const managersMap = new Map(users.map((u) => [u.id, u]));
  const tasksMap = new Map();
  for (const t of tasks) {
    if (!tasksMap.has(t.userId)) tasksMap.set(t.userId, []);
    tasksMap.get(t.userId).push(t);
  }

  let items = users.map((u) =>
    mapUserWithProfile(u, profileMap.get(u.id), tasksMap.get(u.id) || [], shiftsMap, managersMap)
  );

  if (department && department !== 'ALL') {
    items = items.filter((e) => String(e.profile?.department || '').toLowerCase() === String(department).toLowerCase());
  }
  if (onboardingStatus && onboardingStatus !== 'ALL') {
    items = items.filter((e) => String(e.profile?.onboardingStatus || '').toUpperCase() === String(onboardingStatus).toUpperCase());
  }
  if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    items = items.filter((e) =>
      [e.empId, e.name, e.email, e.role, e.contactNo, e.profile?.department, e.profile?.designation, e.profile?.badgeCode]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }

  return items;
}

async function getEmployeeById(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: USER_PUBLIC_SELECT });
  if (!user) throw buildError(404, 'Employee not found');

  await ensureProfileForUser(user);
  const [profile, tasks, shifts, allUsers] = await Promise.all([
    prisma.hrmEmployeeProfile.findUnique({ where: { userId } }),
    prisma.hrmOnboardingTask.findMany({ where: { userId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    prisma.hrmShift.findMany(),
    prisma.user.findMany({ select: USER_MINI_SELECT }),
  ]);

  const shiftsMap = new Map(shifts.map((s) => [s.id, s]));
  const managersMap = new Map(allUsers.map((u) => [u.id, u]));

  return mapUserWithProfile(user, profile, tasks, shiftsMap, managersMap);
}

function splitUserAndHrmPayload(body = {}) {
  const userFields = {};
  const userKeys = [
    'hasAppAccess', 'name', 'username', 'email', 'emails', 'password', 'role',
    'ipAddress', 'empId', 'contactNo', 'contacts', 'dob', 'doj', 'gender',
    'bloodGroup', 'fatherName', 'fatherContact', 'motherName', 'motherContact',
    'husbandName', 'husbandContact', 'spouseName', 'spouseContact',
    'presentAddress', 'permanentAddress', 'aadhar', 'pan', 'epfoNo', 'esiNo',
    'bankAccountName', 'bankName', 'bankAccountNo', 'bankBranch', 'bankIfsc',
    'familyRemarks', 'grossPay', 'yearlyCtc', 'workingHours',
    'profilePhoto', 'selfiePhoto', 'selfieLocation', 'cv',
    'presentAddressProof', 'permanentAddressProof', 'aadharDoc', 'panDoc',
    'bankProof', 'familyDoc', 'familyPhotos', 'attachments', 'isActive',
  ];
  for (const k of userKeys) {
    if (body[k] !== undefined) userFields[k] = body[k];
  }

  const hrm = body.hrmProfile && typeof body.hrmProfile === 'object' ? body.hrmProfile : body;
  const hrmData = {};
  const hrmMappings = {
    department: (v) => cleanStr(v),
    designation: (v) => cleanStr(v),
    employmentType: (v) => cleanStr(v) || 'FULL_TIME',
    workLocation: (v) => cleanStr(v) || 'Main Plant',
    reportingManagerId: (v) => cleanStr(v),
    defaultShiftId: (v) => cleanStr(v),
    probationEndDate: (v) => parseDateOrNull(v),
    confirmationDate: (v) => parseDateOrNull(v),
    noticePeriodDays: (v) => (v === '' || v === null || v === undefined ? 30 : Math.max(0, Number(v) || 0)),
    maritalStatus: (v) => cleanStr(v),
    nationality: (v) => cleanStr(v) || 'Indian',
    personalEmail: (v) => cleanStr(v),
    emergencyContactName: (v) => cleanStr(v),
    emergencyContactRelation: (v) => cleanStr(v),
    emergencyContactPhone: (v) => cleanStr(v),
    badgeCode: (v) => cleanStr(v),
    biometricId: (v) => cleanStr(v),
    uanNumber: (v) => cleanStr(v),
    panVerified: (v) => Boolean(v),
    aadharVerified: (v) => Boolean(v),
    onboardingStatus: (v) => cleanStr(v) || 'IN_PROGRESS',
    onboardingDate: (v) => parseDateOrNull(v),
    offerLetterNo: (v) => cleanStr(v),
    offerDate: (v) => parseDateOrNull(v),
    bgvStatus: (v) => cleanStr(v) || 'PENDING',
    assetIssuedNotes: (v) => cleanStr(v),
    hrRemarks: (v) => cleanStr(v),
    skills: (v) => parseJsonArray(v, []),
    education: (v) => parseJsonArray(v, []),
    priorExperience: (v) => parseJsonArray(v, []),
    customFields: (v) => (v && typeof v === 'object' ? v : {}),
  };

  for (const [key, fn] of Object.entries(hrmMappings)) {
    if (hrm[key] !== undefined) hrmData[key] = fn(hrm[key]);
  }

  return { userFields, hrmData };
}

/**
 * Onboards a new employee (WITH or WITHOUT app access).
 * Persists core identity/statutory/bank fields directly into `User` via existing `userService.createUser`
 * (zero changes to User Management code), and stores excess HRM fields into `HrmEmployeeProfile`
 * plus initializes `HrmOnboardingTask` and `HrmLeaveBalance`.
 */
async function onboardNewEmployee(body, actor) {
  const { userFields, hrmData } = splitUserAndHrmPayload(body);

  // Use existing User Management service cleanly
  const createdUser = await userService.createUser({
    ...userFields,
    hasAppAccess: userFields.hasAppAccess !== false,
  });

  const defaultShiftId = hrmData.defaultShiftId || (await getDefaultShift())?.id || null;
  const profile = await prisma.hrmEmployeeProfile.upsert({
    where: { userId: createdUser.id },
    update: {
      ...hrmData,
      defaultShiftId,
      badgeCode: hrmData.badgeCode || createdUser.empId || null,
      lastSyncedAt: new Date(),
    },
    create: {
      userId: createdUser.id,
      ...hrmData,
      defaultShiftId,
      onboardingStatus: hrmData.onboardingStatus || 'IN_PROGRESS',
      onboardingDate: hrmData.onboardingDate || createdUser.doj || new Date(),
      badgeCode: hrmData.badgeCode || createdUser.empId || null,
      lastSyncedAt: new Date(),
    },
  });

  // Create onboarding tasks (custom if provided, otherwise default checklist)
  const customTasks = Array.isArray(body.onboardingTasks) ? body.onboardingTasks : null;
  if (customTasks && customTasks.length > 0) {
    await prisma.hrmOnboardingTask.createMany({
      data: customTasks.map((t, idx) => ({
        userId: createdUser.id,
        title: String(t.title || '').trim() || `Task ${idx + 1}`,
        category: t.category || 'DOCUMENTATION',
        description: cleanStr(t.description),
        isRequired: t.isRequired !== false,
        isCompleted: Boolean(t.isCompleted),
        completedAt: t.isCompleted ? new Date() : null,
        completedBy: t.isCompleted ? actor?.name || 'HR Admin' : null,
        sortOrder: idx + 1,
      })),
    });
  } else {
    await ensureOnboardingTasksForUser(
      createdUser.id,
      profile.onboardingStatus === 'COMPLETED',
      actor?.name || 'HR Admin'
    );
  }

  await ensureLeaveBalancesForUser(createdUser.id, new Date().getFullYear());

  return getEmployeeById(createdUser.id);
}

/**
 * Updates an employee's User Management fields (synced via existing userService.updateUser)
 * AND their extended HRM Profile fields in HrmEmployeeProfile.
 */
async function updateEmployeeFull(userId, body, actor, isAdminEdit = false) {
  const existing = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, empId: true, role: true } });
  if (!existing) throw buildError(404, 'Employee not found');

  const { userFields, hrmData } = splitUserAndHrmPayload(body);

  // Sync User Management fields only if provided (and restrict sensitive fields to admin)
  const allowedSelfFields = ['contactNo', 'contacts', 'presentAddress', 'permanentAddress', 'bloodGroup', 'spouseName', 'spouseContact', 'profilePhoto'];
  const fieldsToUpdate = isAdminEdit
    ? userFields
    : Object.fromEntries(Object.entries(userFields).filter(([k]) => allowedSelfFields.includes(k)));

  // Never send empty password on edit
  if (fieldsToUpdate.password !== undefined && !String(fieldsToUpdate.password || '').trim()) {
    delete fieldsToUpdate.password;
  }

  if (Object.keys(fieldsToUpdate).length > 0) {
    await userService.updateUser(userId, fieldsToUpdate);
  }

  const allowedSelfHrmFields = ['maritalStatus', 'personalEmail', 'emergencyContactName', 'emergencyContactRelation', 'emergencyContactPhone', 'skills', 'education', 'priorExperience'];
  const hrmToUpdate = isAdminEdit
    ? hrmData
    : Object.fromEntries(Object.entries(hrmData).filter(([k]) => allowedSelfHrmFields.includes(k)));

  await prisma.hrmEmployeeProfile.upsert({
    where: { userId },
    update: { ...hrmToUpdate, lastSyncedAt: new Date() },
    create: {
      userId,
      ...hrmToUpdate,
      badgeCode: hrmToUpdate.badgeCode || existing.empId || null,
      lastSyncedAt: new Date(),
    },
  });

  return getEmployeeById(userId);
}

async function toggleOnboardingTask(userId, taskId, payload, actor) {
  const task = await prisma.hrmOnboardingTask.findFirst({ where: { id: taskId, userId } });
  if (!task) throw buildError(404, 'Onboarding task not found');

  const isCompleted = payload.isCompleted !== undefined ? Boolean(payload.isCompleted) : !task.isCompleted;
  const updated = await prisma.hrmOnboardingTask.update({
    where: { id: taskId },
    data: {
      isCompleted,
      completedAt: isCompleted ? new Date() : null,
      completedBy: isCompleted ? actor?.name || 'HR Admin' : null,
      notes: payload.notes !== undefined ? cleanStr(payload.notes) : task.notes,
      dueDate: payload.dueDate !== undefined ? parseDateOrNull(payload.dueDate) : task.dueDate,
    },
  });

  // Auto-update onboardingStatus based on task completion
  const allTasks = await prisma.hrmOnboardingTask.findMany({ where: { userId } });
  const required = allTasks.filter((t) => t.isRequired);
  const doneReq = required.filter((t) => t.isCompleted).length;
  const doneAny = allTasks.filter((t) => t.isCompleted).length;

  let nextStatus = 'PREBOARDING';
  if (required.length > 0 && doneReq === required.length) {
    nextStatus = 'COMPLETED';
  } else if (doneAny > 0) {
    nextStatus = 'IN_PROGRESS';
  }
  await prisma.hrmEmployeeProfile.upsert({
    where: { userId },
    update: { onboardingStatus: nextStatus, updatedAt: new Date() },
    create: { userId, onboardingStatus: nextStatus },
  });

  return { task: updated, onboardingStatus: nextStatus };
}

async function addOnboardingTask(userId, payload) {
  const title = cleanStr(payload.title);
  if (!title) throw buildError(400, 'Task title is required');
  const count = await prisma.hrmOnboardingTask.count({ where: { userId } });
  return prisma.hrmOnboardingTask.create({
    data: {
      userId,
      title,
      category: cleanStr(payload.category) || 'DOCUMENTATION',
      description: cleanStr(payload.description),
      isRequired: payload.isRequired !== false,
      dueDate: parseDateOrNull(payload.dueDate),
      sortOrder: count + 1,
    },
  });
}

async function deleteOnboardingTask(userId, taskId) {
  const task = await prisma.hrmOnboardingTask.findFirst({ where: { id: taskId, userId } });
  if (!task) throw buildError(404, 'Onboarding task not found');
  await prisma.hrmOnboardingTask.delete({ where: { id: taskId } });
  return { success: true };
}

/**
 * Rich aggregator for the My Space page (Overview, Work Schedule, KPIs, Reportees, Approvals, Banner)
 */
async function getMySpaceOverview(currentUser) {
  const userId = currentUser.id;
  const todayStr = toIstDateStr();
  const currentYear = new Date().getFullYear();
  const { weekStart, weekEnd, dates } = getWeekBounds(todayStr);

  await ensureProfileForUser(currentUser);
  await ensureLeaveBalancesForUser(userId, currentYear);

  // Execute queries in small batches to avoid saturating the PostgreSQL connection pool
  const employee = await getEmployeeById(userId);
  const shiftToday = await getEffectiveShiftForUser(userId, todayStr);

  const [activeLog, weekLogs, weekAssignments] = await Promise.all([
    prisma.attendanceLog.findFirst({
      where: { userId, checkOut: null },
      orderBy: { checkIn: 'desc' },
      include: { shift: true },
    }),
    prisma.attendanceLog.findMany({
      where: { userId, workDate: { in: dates } },
      orderBy: { checkIn: 'asc' },
      include: { shift: true },
    }),
    prisma.hrmShiftAssignment.findMany({
      where: { userId, date: { in: dates } },
      include: { shift: true },
    }),
  ]);

  const [holidays, myWeekLeaves, todayTimeLogs] = await Promise.all([
    prisma.hrmHoliday.findMany({ where: { year: currentYear }, orderBy: { date: 'asc' } }),
    prisma.hrmLeaveRequest.findMany({
      where: {
        userId,
        status: 'APPROVED',
        startDate: { lte: weekEnd },
        endDate: { gte: weekStart },
      },
      include: { leaveType: true },
    }),
    prisma.hrmTimeLog.findMany({ where: { userId, logDate: todayStr } }),
  ]);

  const canViewTeam = ['MAIN_MASTER', 'SUPERVISOR'].includes(currentUser.role);

  const [myCurrentTimesheet, allProfiles, allUsers] = await Promise.all([
    prisma.hrmTimesheet.findUnique({ where: { userId_weekStart: { userId, weekStart } } }),
    canViewTeam ? prisma.hrmEmployeeProfile.findMany({ include: { defaultShift: true } }) : Promise.resolve([]),
    canViewTeam ? prisma.user.findMany({ where: { isActive: true }, select: USER_MINI_SELECT, orderBy: { empId: 'asc' } }) : Promise.resolve([]),
  ]);

  const [pendingLeaves, pendingTimesheets, pendingHrRequests] = canViewTeam
    ? await Promise.all([
        prisma.hrmLeaveRequest.findMany({
          where: { status: 'PENDING' },
          include: { user: { select: USER_MINI_SELECT }, leaveType: true },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.hrmTimesheet.findMany({
          where: { status: 'SUBMITTED' },
          include: { user: { select: USER_MINI_SELECT } },
          orderBy: { submittedAt: 'desc' },
          take: 25,
        }),
        prisma.hrmHrRequest.findMany({
          where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
          include: { user: { select: USER_MINI_SELECT } },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
      ])
    : [[], [], []];

  const [announcements, openJobs, leaveBalances, myLeaveRequests, activeLeaveTypes] = await Promise.all([
    prisma.hrmAnnouncement.findMany({ orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }], take: 15 }),
    prisma.hrmJobOpening.findMany({ where: { status: 'OPEN' }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.hrmLeaveBalance.findMany({
      where: { userId, year: currentYear },
      include: { leaveType: true },
      orderBy: { leaveType: { sortOrder: 'asc' } },
    }),
    prisma.hrmLeaveRequest.findMany({
      where: { userId, startDate: { gte: `${currentYear}-01-01`, lte: `${currentYear}-12-31` } },
      include: { leaveType: true },
      orderBy: { createdAt: 'desc' },
      take: 60,
    }),
    prisma.hrmLeaveType.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, annualQuota: true, isPaid: true, allowCarryForward: true, maxCarryForward: true, color: true, icon: true, description: true, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    }),
  ]);

  const weeklyOffDays = parseJsonArray(shiftToday?.weeklyOffDays, [0, 6]).map(Number);
  const assignmentMap = new Map(weekAssignments.map((a) => [a.date, a.shift]));
  const logsByDate = new Map();
  for (const l of weekLogs) {
    const key = l.workDate || toIstDateStr(l.checkIn);
    if (!logsByDate.has(key)) logsByDate.set(key, []);
    logsByDate.get(key).push(l);
  }

  // Build 7-day work schedule (Sun..Sat)
  const absentDates = [];
  const workSchedule = dates.map((d) => {
    const dow = getDayOfWeek(d);
    const dayShift = assignmentMap.get(d) || shiftToday;
    const dayOffs = parseJsonArray(dayShift?.weeklyOffDays, weeklyOffDays).map(Number);
    const dayLogs = logsByDate.get(d) || [];
    const totalMins = dayLogs.reduce((acc, lg) => {
      if (lg.duration !== null && lg.duration !== undefined) return acc + Number(lg.duration);
      if (!lg.checkOut && d === todayStr) return acc + Math.max(0, Math.round((Date.now() - new Date(lg.checkIn).getTime()) / 60000));
      return acc;
    }, 0);
    const holiday = holidays.find((h) => h.date <= d && (h.endDate || h.date) >= d && isHolidayApplicableToEmployee(h, employee.profile, dayShift));
    const leave = myWeekLeaves.find((lv) => lv.startDate <= d && lv.endDate >= d);

    let status = 'UPCOMING';
    if (d === todayStr) {
      status = dayLogs.some((l) => !l.checkOut) ? 'CHECKED_IN' : dayLogs.length > 0 ? 'PRESENT' : 'TODAY';
    } else if (dayLogs.length > 0) {
      status = dayLogs.some((l) => (l.lateMinutes || 0) > 0) ? 'LATE' : 'PRESENT';
    } else if (holiday) {
      status = 'HOLIDAY';
    } else if (leave) {
      status = 'LEAVE';
    } else if (dayOffs.includes(dow)) {
      status = 'WEEKEND';
    } else if (d < todayStr) {
      status = 'ABSENT';
      absentDates.push(d);
    }

    return {
      date: d,
      dayOfWeek: dow,
      status,
      holidayName: holiday?.name || null,
      leaveType: leave?.leaveType?.name || null,
      shiftName: dayShift?.name || 'General',
      shiftTime: dayShift ? `${dayShift.startTime} - ${dayShift.endTime}` : '09:00 - 18:00',
      workedMinutes: totalMins,
      firstCheckIn: dayLogs[0]?.checkIn || null,
      lastCheckOut: dayLogs[dayLogs.length - 1]?.checkOut || null,
    };
  });

  // Today total worked minutes (including live active session)
  const todayLogs = logsByDate.get(todayStr) || [];
  const todayCompletedMins = todayLogs
    .filter((l) => l.checkOut)
    .reduce((acc, l) => acc + Number(l.duration || 0), 0);

  // Reportees: only populated for Admin & Supervisor (never leaked to other roles)
  let reporteeUsers = [];
  if (canViewTeam) {
    const directReportIds = new Set(
      allProfiles.filter((p) => p.reportingManagerId === userId).map((p) => p.userId)
    );
    reporteeUsers = allUsers.filter((u) => u.id !== userId && directReportIds.has(u.id));
    if (reporteeUsers.length === 0) {
      reporteeUsers = allUsers.filter((u) => u.id !== userId).slice(0, 8);
    }
  }

  const todayAllLogs = reporteeUsers.length > 0
    ? await prisma.attendanceLog.findMany({
        where: { userId: { in: reporteeUsers.map((u) => u.id) }, workDate: todayStr },
        orderBy: { checkIn: 'desc' },
      })
    : [];
  const todayTeamAssignments = reporteeUsers.length > 0
    ? await prisma.hrmShiftAssignment.findMany({
        where: { userId: { in: reporteeUsers.map((u) => u.id) }, date: todayStr },
        include: { shift: true },
      })
    : [];

  const profileByUser = new Map(allProfiles.map((p) => [p.userId, p]));
  const assignByUser = new Map(todayTeamAssignments.map((a) => [a.userId, a.shift]));
  const reportees = reporteeUsers.map((u) => {
    const uLogs = todayAllLogs.filter((l) => l.userId === u.id);
    const active = uLogs.find((l) => !l.checkOut);
    const last = uLogs[0];
    const uShift = assignByUser.get(u.id) || profileByUser.get(u.id)?.defaultShift || shiftToday;
    return {
      id: u.id,
      empId: u.empId || '—',
      name: u.name,
      role: u.role,
      profilePhoto: u.profilePhoto,
      hasAppAccess: u.hasAppAccess !== false,
      shiftName: uShift?.name || 'General',
      shiftTime: uShift ? `${uShift.startTime} - ${uShift.endTime}` : '09:00 - 18:00',
      status: active ? 'CHECKED_IN' : last ? 'CHECKED_OUT' : 'YET_TO_CHECK_IN',
      checkIn: active?.checkIn || last?.checkIn || null,
      checkOut: last?.checkOut || null,
      location: active?.checkInLocation || last?.checkInLocation || null,
    };
  });

  return {
    today: todayStr,
    weekStart,
    weekEnd,
    employee,
    shiftToday,
    attendanceState: {
      isCheckedIn: Boolean(activeLog),
      activeLog: activeLog || null,
      todayCompletedMinutes: todayCompletedMins,
      todayLogs,
    },
    absentThisWeek: {
      count: absentDates.length,
      dates: absentDates,
    },
    timeLogStatus: {
      todayLoggedHours: todayTimeLogs.reduce((acc, t) => acc + Number(t.hours || 0), 0),
      todayEntries: todayTimeLogs.length,
      currentWeekTimesheetStatus: myCurrentTimesheet?.status || 'DRAFT',
    },
    workSchedule,
    reportees,
    approvals: {
      leaves: pendingLeaves,
      timesheets: pendingTimesheets,
      hrRequests: pendingHrRequests,
    },
    leaveBalances: leaveBalances.map((b) => ({
      ...b,
      // Only APPROVED leaves deduct from available balance; PENDING is informational until accepted
      available: Math.max(0, Number(b.allocated || 0) + Number(b.carryForward || 0) - Number(b.used || 0)),
    })),
    myLeaveRequests,
    activeLeaveTypes,
    announcements,
    openJobs,
    upcomingHolidays: holidays.filter((h) => h.date >= todayStr).slice(0, 6),
    holidays,
  };
}

module.exports = {
  syncAllUsersFromUserManagement,
  listEmployees,
  getEmployeeById,
  onboardNewEmployee,
  updateEmployeeFull,
  toggleOnboardingTask,
  addOnboardingTask,
  deleteOnboardingTask,
  getMySpaceOverview,
};
