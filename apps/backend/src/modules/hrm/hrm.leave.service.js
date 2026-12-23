const prisma = require('../../database/prisma');
const { DEFAULT_LEAVE_TYPES } = require('../../database/migrations/ensure_hrm_schema');
const {
  USER_MINI_SELECT,
  getDateRangeArray,
  parseJsonArray,
  cleanStr,
  ensureLeaveBalancesForUser,
  isHolidayApplicableToEmployee,
  getEffectiveShiftForUser,
  buildError,
} = require('./hrm.helpers');

async function seedDefaultLeaveTypes(year = new Date().getFullYear()) {
  const yr = Number(year) || new Date().getFullYear();
  let created = 0;
  for (const lt of DEFAULT_LEAVE_TYPES) {
    const existing = await prisma.hrmLeaveType.findUnique({ where: { code: lt.code } });
    if (!existing) {
      await prisma.hrmLeaveType.create({
        data: {
          code: lt.code,
          name: lt.name,
          annualQuota: Number(lt.annual_quota || 0),
          isPaid: Boolean(lt.is_paid),
          allowCarryForward: Boolean(lt.allow_carry_forward),
          maxCarryForward: Number(lt.max_carry_forward || 0),
          requiresApproval: true,
          color: lt.color || '#3B82F6',
          icon: lt.icon || 'sun',
          sortOrder: Number(lt.sort_order || 10),
          description: lt.description || null,
          isActive: true,
        },
      });
      created += 1;
    }
  }
  const syncResult = await syncAllLeaveBalances(yr, false);
  const items = await prisma.hrmLeaveType.findMany({
    include: { _count: { select: { requests: true, balances: true } } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
  return { created, syncedBalances: syncResult.createdBalances, items };
}

async function syncAllLeaveBalances(year = new Date().getFullYear(), overwriteAllocated = false) {
  const yr = Number(year) || new Date().getFullYear();
  const [users, activeLeaveTypes] = await Promise.all([
    prisma.user.findMany({ where: { isActive: true }, select: { id: true } }),
    prisma.hrmLeaveType.findMany({ where: { isActive: true } }),
  ]);

  let createdBalances = 0;
  let updatedBalances = 0;

  if (users.length > 0 && activeLeaveTypes.length > 0) {
    const rows = [];
    for (const u of users) {
      for (const lt of activeLeaveTypes) {
        rows.push({
          userId: u.id,
          leaveTypeId: lt.id,
          year: yr,
          allocated: Number(lt.annualQuota || 0),
          carryForward: 0,
          used: 0,
          pending: 0,
        });
      }
    }
    const createdRes = await prisma.hrmLeaveBalance.createMany({
      data: rows,
      skipDuplicates: true,
    });
    createdBalances = createdRes.count || 0;

    if (overwriteAllocated) {
      for (const lt of activeLeaveTypes) {
        const upd = await prisma.hrmLeaveBalance.updateMany({
          where: { leaveTypeId: lt.id, year: yr },
          data: { allocated: Number(lt.annualQuota || 0) },
        });
        updatedBalances += upd.count || 0;
      }
    }
  }

  return { year: yr, usersCount: users.length, leaveTypesCount: activeLeaveTypes.length, createdBalances, updatedBalances };
}

async function listLeaveTypes() {
  let items = await prisma.hrmLeaveType.findMany({
    include: { _count: { select: { requests: true, balances: true } } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });

  // Self-heal if table is empty (e.g. fresh environment before startup seed)
  if (items.length === 0) {
    const seeded = await seedDefaultLeaveTypes(new Date().getFullYear());
    items = seeded.items;
  }

  return items;
}

async function createLeaveType(body) {
  const name = cleanStr(body.name);
  const code = cleanStr(body.code)?.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!name || !code) throw buildError(400, 'Leave type name and code are required.');

  const annualQuota = Math.max(0, Number(body.annualQuota ?? 0));
  const maxCarryForward = body.allowCarryForward ? Math.max(0, Number(body.maxCarryForward ?? 0)) : 0;
  const yr = Number(body.year) || new Date().getFullYear();

  const existingCode = await prisma.hrmLeaveType.findUnique({ where: { code } });
  if (existingCode) throw buildError(409, `A leave type with code "${code}" already exists.`);
  const existingName = await prisma.hrmLeaveType.findUnique({ where: { name } });
  if (existingName) throw buildError(409, `A leave type named "${name}" already exists.`);

  const maxSort = await prisma.hrmLeaveType.aggregate({ _max: { sortOrder: true } });
  const sortOrder = body.sortOrder !== undefined ? Number(body.sortOrder) : Number(maxSort._max.sortOrder || 0) + 1;

  const created = await prisma.hrmLeaveType.create({
    data: {
      name,
      code,
      annualQuota,
      isPaid: body.isPaid !== false,
      allowCarryForward: Boolean(body.allowCarryForward),
      maxCarryForward,
      requiresApproval: body.requiresApproval !== false,
      color: cleanStr(body.color) || '#3B82F6',
      icon: cleanStr(body.icon) || 'sunrise',
      description: cleanStr(body.description),
      sortOrder,
      isActive: body.isActive !== false,
    },
  });

  // Immediately initialize leave balances for all active users for the selected year
  let syncedUsersCount = 0;
  if (created.isActive) {
    const activeUsers = await prisma.user.findMany({ where: { isActive: true }, select: { id: true } });
    if (activeUsers.length > 0) {
      const balRes = await prisma.hrmLeaveBalance.createMany({
        data: activeUsers.map((u) => ({
          userId: u.id,
          leaveTypeId: created.id,
          year: yr,
          allocated: annualQuota,
          carryForward: 0,
          used: 0,
          pending: 0,
        })),
        skipDuplicates: true,
      });
      syncedUsersCount = balRes.count || 0;
    }
  }

  const withCount = await prisma.hrmLeaveType.findUnique({
    where: { id: created.id },
    include: { _count: { select: { requests: true, balances: true } } },
  });
  return { ...withCount, syncedUsersCount };
}

async function updateLeaveType(id, body) {
  const existing = await prisma.hrmLeaveType.findUnique({ where: { id } });
  if (!existing) throw buildError(404, 'Leave type not found.');

  const data = {};
  if (body.name !== undefined) {
    const name = cleanStr(body.name);
    if (!name) throw buildError(400, 'Leave type name cannot be empty.');
    data.name = name;
  }
  if (body.code !== undefined) {
    const code = cleanStr(body.code)?.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) throw buildError(400, 'Leave type code cannot be empty.');
    data.code = code;
  }
  if (body.annualQuota !== undefined) data.annualQuota = Math.max(0, Number(body.annualQuota || 0));
  if (body.isPaid !== undefined) data.isPaid = Boolean(body.isPaid);
  if (body.allowCarryForward !== undefined) {
    data.allowCarryForward = Boolean(body.allowCarryForward);
    if (!data.allowCarryForward) data.maxCarryForward = 0;
  }
  if (body.maxCarryForward !== undefined && data.allowCarryForward !== false) {
    data.maxCarryForward = Math.max(0, Number(body.maxCarryForward || 0));
  }
  if (body.requiresApproval !== undefined) data.requiresApproval = Boolean(body.requiresApproval);
  if (body.color !== undefined) data.color = cleanStr(body.color) || existing.color;
  if (body.icon !== undefined) data.icon = cleanStr(body.icon) || existing.icon;
  if (body.description !== undefined) data.description = cleanStr(body.description);
  if (body.sortOrder !== undefined) data.sortOrder = Number(body.sortOrder || 0);
  if (body.isActive !== undefined) data.isActive = Boolean(body.isActive);

  const updated = await prisma.hrmLeaveType.update({
    where: { id },
    data,
    include: { _count: { select: { requests: true, balances: true } } },
  });

  let syncedUsersCount = 0;
  if (body.syncToBalances) {
    const yr = Number(body.year) || new Date().getFullYear();
    const activeUsers = await prisma.user.findMany({ where: { isActive: true }, select: { id: true } });
    if (activeUsers.length > 0 && updated.isActive) {
      await prisma.hrmLeaveBalance.createMany({
        data: activeUsers.map((u) => ({
          userId: u.id,
          leaveTypeId: updated.id,
          year: yr,
          allocated: Number(updated.annualQuota || 0),
          carryForward: 0,
          used: 0,
          pending: 0,
        })),
        skipDuplicates: true,
      });
    }
    const updRes = await prisma.hrmLeaveBalance.updateMany({
      where: { leaveTypeId: updated.id, year: yr },
      data: { allocated: Number(updated.annualQuota || 0) },
    });
    syncedUsersCount = updRes.count || 0;
  }

  return { ...updated, syncedUsersCount };
}

async function deleteLeaveType(id) {
  const existing = await prisma.hrmLeaveType.findUnique({
    where: { id },
    include: { _count: { select: { requests: true } } },
  });
  if (!existing) throw buildError(404, 'Leave type not found.');

  if ((existing._count?.requests || 0) > 0) {
    const deactivated = await prisma.hrmLeaveType.update({
      where: { id },
      data: { isActive: false },
      include: { _count: { select: { requests: true, balances: true } } },
    });
    return {
      success: true,
      softDeactivated: true,
      message: `${existing.name} has ${existing._count.requests} historical request(s) and was deactivated instead of deleted.`,
      leaveType: deactivated,
    };
  }

  await prisma.hrmLeaveType.delete({ where: { id } });
  return {
    success: true,
    softDeactivated: false,
    message: `${existing.name} deleted.`,
  };
}

async function getLeaveBalances(userId, year = new Date().getFullYear()) {
  const yr = Number(year) || new Date().getFullYear();
  await ensureLeaveBalancesForUser(userId, yr);
  const balances = await prisma.hrmLeaveBalance.findMany({
    where: { userId, year: yr },
    include: { leaveType: true },
    orderBy: { leaveType: { sortOrder: 'asc' } },
  });

  return balances.map((b) => ({
    ...b,
    available: Math.max(0, Number(b.allocated || 0) + Number(b.carryForward || 0) - Number(b.used || 0) - Number(b.pending || 0)),
  }));
}

async function adjustLeaveBalance(body) {
  const { userId, leaveTypeId, year, allocated, carryForward, used } = body;
  if (!userId || !leaveTypeId) throw buildError(400, 'userId and leaveTypeId are required.');
  const yr = Number(year) || new Date().getFullYear();

  return prisma.hrmLeaveBalance.upsert({
    where: { userId_leaveTypeId_year: { userId, leaveTypeId, year: yr } },
    update: {
      ...(allocated !== undefined ? { allocated: Number(allocated) } : {}),
      ...(carryForward !== undefined ? { carryForward: Number(carryForward) } : {}),
      ...(used !== undefined ? { used: Number(used) } : {}),
    },
    create: {
      userId,
      leaveTypeId,
      year: yr,
      allocated: Number(allocated || 0),
      carryForward: Number(carryForward || 0),
      used: Number(used || 0),
      pending: 0,
    },
    include: { leaveType: true },
  });
}

async function calculateApplicableLeaveDays(userId, startDate, endDate, isHalfDay = false) {
  if (isHalfDay) return 0.5;
  const dates = getDateRangeArray(startDate, endDate);
  if (dates.length === 0) return 0;

  const year = Number(startDate.slice(0, 4)) || new Date().getFullYear();
  const [holidays, profile, shift] = await Promise.all([
    prisma.hrmHoliday.findMany({ where: { year } }),
    prisma.hrmEmployeeProfile.findUnique({ where: { userId }, include: { defaultShift: true } }),
    getEffectiveShiftForUser(userId, startDate),
  ]);

  let count = 0;
  for (const d of dates) {
    const isHol = holidays.some((h) => h.date <= d && (h.endDate || h.date) >= d && isHolidayApplicableToEmployee(h, profile, shift));
    if (!isHol) count += 1;
  }
  return count > 0 ? count : dates.length;
}

async function applyLeave(reqUser, body = {}) {
  const isAdmin = reqUser.role === 'MAIN_MASTER';
  const targetUserId = isAdmin && body.userId ? body.userId : reqUser.id;
  const { leaveTypeId, startDate, endDate, isHalfDay = false, halfDaySession, teamEmailId, reason, autoApprove = false } = body;

  if (!leaveTypeId) throw buildError(400, 'Please select a leave type.');
  if (!startDate || !endDate) throw buildError(400, 'Start and end dates are required.');
  if (endDate < startDate) throw buildError(400, 'End date cannot be before start date.');

  const leaveType = await prisma.hrmLeaveType.findUnique({ where: { id: leaveTypeId } });
  if (!leaveType) throw buildError(404, 'Leave type not found.');

  const year = Number(startDate.slice(0, 4)) || new Date().getFullYear();
  await ensureLeaveBalancesForUser(targetUserId, year);

  const daysCount = await calculateApplicableLeaveDays(targetUserId, startDate, endDate, Boolean(isHalfDay));
  if (daysCount <= 0) throw buildError(400, 'Selected date range has 0 working days.');

  const balance = await prisma.hrmLeaveBalance.findUnique({
    where: { userId_leaveTypeId_year: { userId: targetUserId, leaveTypeId, year } },
  });
  const available = Number(balance?.allocated || 0) + Number(balance?.carryForward || 0) - Number(balance?.used || 0) - Number(balance?.pending || 0);

  // Paid leave types with positive quota warn/block only if over balance
  if (leaveType.isPaid && Number(leaveType.annualQuota || 0) > 0 && daysCount > available && !isAdmin) {
    throw buildError(400, `Insufficient ${leaveType.name} balance. Available: ${available} day(s), Requested: ${daysCount} day(s).`);
  }

  const shouldApprove = isAdmin && autoApprove;
  const status = shouldApprove ? 'APPROVED' : 'PENDING';

  return prisma.$transaction(async (tx) => {
    const req = await tx.hrmLeaveRequest.create({
      data: {
        userId: targetUserId,
        leaveTypeId,
        startDate,
        endDate,
        daysCount,
        isHalfDay: Boolean(isHalfDay),
        halfDaySession: isHalfDay ? (halfDaySession || 'FIRST_HALF') : null,
        teamEmailId: cleanStr(teamEmailId),
        reason: cleanStr(reason),
        status,
        approvedBy: shouldApprove ? reqUser.id : null,
        approvedByName: shouldApprove ? reqUser.name : null,
        approvedAt: shouldApprove ? new Date() : null,
      },
      include: {
        user: { select: USER_MINI_SELECT },
        leaveType: true,
      },
    });

    await tx.hrmLeaveBalance.update({
      where: { userId_leaveTypeId_year: { userId: targetUserId, leaveTypeId, year } },
      data: shouldApprove
        ? { used: { increment: daysCount } }
        : { pending: { increment: daysCount } },
    });

    return req;
  });
}

async function listLeaveRequests(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const { scope = 'MY', status, leaveTypeId, year, userId } = query;
  const where = {};

  if (scope === 'MY' || !isViewer) {
    if (scope === 'TEAM' && !isViewer) {
      where.user = { hrmProfile: { reportingManagerId: reqUser.id } };
    } else {
      where.userId = reqUser.id;
    }
  } else if (userId && userId !== 'ALL') {
    where.userId = userId;
  }

  if (status && status !== 'ALL') where.status = status;
  if (leaveTypeId && leaveTypeId !== 'ALL') where.leaveTypeId = leaveTypeId;
  if (year) {
    where.startDate = { gte: `${year}-01-01`, lte: `${year}-12-31` };
  }

  return prisma.hrmLeaveRequest.findMany({
    where,
    include: {
      user: { select: USER_MINI_SELECT },
      leaveType: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
}

async function reviewLeaveRequest(id, action, reqUser, rejectionReason = null) {
  const existing = await prisma.hrmLeaveRequest.findUnique({
    where: { id },
    include: { leaveType: true },
  });
  if (!existing) throw buildError(404, 'Leave request not found.');

  const year = Number(existing.startDate.slice(0, 4)) || new Date().getFullYear();
  await ensureLeaveBalancesForUser(existing.userId, year);

  const upper = String(action || '').toUpperCase();
  if (!['APPROVED', 'REJECTED', 'CANCELLED'].includes(upper)) {
    throw buildError(400, 'Invalid action. Use APPROVED, REJECTED, or CANCELLED.');
  }

  if (upper === 'CANCELLED' && reqUser.role !== 'MAIN_MASTER' && existing.userId !== reqUser.id) {
    throw buildError(403, 'You can only cancel your own leave requests.');
  }
  if ((upper === 'APPROVED' || upper === 'REJECTED') && reqUser.role !== 'MAIN_MASTER') {
    throw buildError(403, 'Only HR Admin can approve or reject leave requests.');
  }

  return prisma.$transaction(async (tx) => {
    const prev = existing.status;
    const days = Number(existing.daysCount || 0);

    const updated = await tx.hrmLeaveRequest.update({
      where: { id },
      data: {
        status: upper,
        approvedBy: upper !== 'CANCELLED' ? reqUser.id : existing.approvedBy,
        approvedByName: upper !== 'CANCELLED' ? reqUser.name : existing.approvedByName,
        approvedAt: upper !== 'CANCELLED' ? new Date() : existing.approvedAt,
        rejectionReason: upper === 'REJECTED' ? cleanStr(rejectionReason) : existing.rejectionReason,
      },
      include: {
        user: { select: USER_MINI_SELECT },
        leaveType: true,
      },
    });

    const balWhere = { userId_leaveTypeId_year: { userId: existing.userId, leaveTypeId: existing.leaveTypeId, year } };
    const bal = await tx.hrmLeaveBalance.findUnique({ where: balWhere });
    if (bal) {
      let nextPending = Number(bal.pending || 0);
      let nextUsed = Number(bal.used || 0);

      if (prev === 'PENDING') nextPending = Math.max(0, nextPending - days);
      if (prev === 'APPROVED') nextUsed = Math.max(0, nextUsed - days);

      if (upper === 'PENDING') nextPending += days;
      if (upper === 'APPROVED') nextUsed += days;

      await tx.hrmLeaveBalance.update({
        where: balWhere,
        data: { pending: nextPending, used: nextUsed },
      });
    }

    return updated;
  });
}

async function listHolidays(query = {}) {
  const year = query.year ? Number(query.year) : new Date().getFullYear();
  const holidays = await prisma.hrmHoliday.findMany({
    where: { year },
    orderBy: { date: 'asc' },
  });

  if (query.scope === 'MY' && query.userId) {
    const [profile, shift] = await Promise.all([
      prisma.hrmEmployeeProfile.findUnique({ where: { userId: query.userId }, include: { defaultShift: true } }),
      getEffectiveShiftForUser(query.userId),
    ]);
    return holidays.filter((h) => isHolidayApplicableToEmployee(h, profile, shift));
  }

  return holidays;
}

async function createHoliday(body, reqUser) {
  const name = cleanStr(body.name);
  const date = cleanStr(body.date);
  if (!name || !date) throw buildError(400, 'Holiday name and date are required.');

  const endDate = cleanStr(body.endDate) || date;
  const year = Number(date.slice(0, 4)) || new Date().getFullYear();
  const applicabilityType = cleanStr(body.applicabilityType) || 'ALL';
  const applicabilityValues = parseJsonArray(body.applicabilityValues, []);

  const holiday = await prisma.hrmHoliday.create({
    data: {
      name,
      date,
      endDate,
      classification: cleanStr(body.classification) || 'Holiday',
      applicabilityType,
      applicabilityValues,
      description: cleanStr(body.description),
      reminderDaysBefore: body.reminderDaysBefore !== '' && body.reminderDaysBefore !== null && body.reminderDaysBefore !== undefined
        ? Number(body.reminderDaysBefore)
        : null,
      notifyViaFeeds: body.notifyViaFeeds !== false,
      reprocessLeaves: Boolean(body.reprocessLeaves),
      year,
      createdBy: reqUser?.id || null,
    },
  });

  // Automatically publish feed announcement if requested (matching screenshot 7 checkbox!)
  if (holiday.notifyViaFeeds) {
    await prisma.hrmAnnouncement.create({
      data: {
        title: `Holiday Announced: ${holiday.name}`,
        content: `${holiday.name} (${holiday.classification}) is scheduled on ${holiday.date}${holiday.endDate && holiday.endDate !== holiday.date ? ` to ${holiday.endDate}` : ''}.${holiday.description ? `\n${holiday.description}` : ''}`,
        category: 'EVENT',
        authorId: reqUser?.id || null,
        authorName: reqUser?.name || 'HR Admin',
        targetAudience: applicabilityType === 'ALL' ? 'ALL' : `${applicabilityType}: ${applicabilityValues.join(', ')}`,
      },
    });
  }

  // Optionally reprocess overlapping leaves if requested (matching screenshot 7 checkbox!)
  if (holiday.reprocessLeaves) {
    const overlapping = await prisma.hrmLeaveRequest.findMany({
      where: {
        status: { in: ['PENDING', 'APPROVED'] },
        startDate: { lte: endDate },
        endDate: { gte: date },
      },
    });
    for (const lv of overlapping) {
      if (lv.isHalfDay) continue;
      const newDays = await calculateApplicableLeaveDays(lv.userId, lv.startDate, lv.endDate, false);
      const diff = Number(lv.daysCount || 0) - newDays;
      if (diff > 0) {
        const yr = Number(lv.startDate.slice(0, 4)) || year;
        await prisma.hrmLeaveRequest.update({ where: { id: lv.id }, data: { daysCount: newDays } });
        const bal = await prisma.hrmLeaveBalance.findUnique({
          where: { userId_leaveTypeId_year: { userId: lv.userId, leaveTypeId: lv.leaveTypeId, year: yr } },
        });
        if (bal) {
          await prisma.hrmLeaveBalance.update({
            where: { id: bal.id },
            data: lv.status === 'APPROVED'
              ? { used: Math.max(0, Number(bal.used || 0) - diff) }
              : { pending: Math.max(0, Number(bal.pending || 0) - diff) },
          });
        }
      }
    }
  }

  return holiday;
}

async function updateHoliday(id, body) {
  const existing = await prisma.hrmHoliday.findUnique({ where: { id } });
  if (!existing) throw buildError(404, 'Holiday not found.');
  const date = body.date !== undefined ? cleanStr(body.date) : existing.date;
  const year = Number(String(date).slice(0, 4)) || existing.year;

  return prisma.hrmHoliday.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: cleanStr(body.name) } : {}),
      date,
      year,
      ...(body.endDate !== undefined ? { endDate: cleanStr(body.endDate) || date } : {}),
      ...(body.classification !== undefined ? { classification: cleanStr(body.classification) } : {}),
      ...(body.applicabilityType !== undefined ? { applicabilityType: cleanStr(body.applicabilityType) || 'ALL' } : {}),
      ...(body.applicabilityValues !== undefined ? { applicabilityValues: parseJsonArray(body.applicabilityValues, []) } : {}),
      ...(body.description !== undefined ? { description: cleanStr(body.description) } : {}),
      ...(body.reminderDaysBefore !== undefined ? { reminderDaysBefore: body.reminderDaysBefore === '' || body.reminderDaysBefore === null ? null : Number(body.reminderDaysBefore) } : {}),
    },
  });
}

async function deleteHoliday(id) {
  await prisma.hrmHoliday.delete({ where: { id } });
  return { success: true };
}

async function getTeamOnLeave(dateStr) {
  return prisma.hrmLeaveRequest.findMany({
    where: {
      status: 'APPROVED',
      startDate: { lte: dateStr },
      endDate: { gte: dateStr },
    },
    include: {
      user: { select: USER_MINI_SELECT },
      leaveType: true,
    },
    orderBy: { startDate: 'asc' },
  });
}

module.exports = {
  listLeaveTypes,
  seedDefaultLeaveTypes,
  syncAllLeaveBalances,
  createLeaveType,
  updateLeaveType,
  deleteLeaveType,
  getLeaveBalances,
  adjustLeaveBalance,
  applyLeave,
  listLeaveRequests,
  reviewLeaveRequest,
  listHolidays,
  createHoliday,
  updateHoliday,
  deleteHoliday,
  getTeamOnLeave,
};
