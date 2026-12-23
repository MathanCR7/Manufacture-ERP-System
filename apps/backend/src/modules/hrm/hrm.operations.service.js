const crypto = require('crypto');
const prisma = require('../../database/prisma');
const notificationService = require('../notifications/notifications.service');
const {
  USER_MINI_SELECT,
  toIstDateStr,
  getWeekBounds,
  parseJsonArray,
  parseDateOrNull,
  cleanStr,
  buildError,
} = require('./hrm.helpers');

const ALL_ERP_ROLES = [
  'MAIN_MASTER',
  'SUPERVISOR',
  'PURCHASE_ACCOUNTANT',
  'MATERIALS_RECEIVER',
  'LAB_ASSISTANT',
  'PRODUCTION_STAFF',
  'SALES_TEAM',
  'DELIVERY_STAFF',
];

// ── DEPARTMENTS & DESIGNATIONS ───────────────────────────────────────────────

async function listDepartments() {
  const [depts, profiles] = await Promise.all([
    prisma.hrmDepartment.findMany({
      include: { designations: { orderBy: { title: 'asc' } } },
      orderBy: { name: 'asc' },
    }),
    prisma.hrmEmployeeProfile.findMany({ select: { department: true } }),
  ]);
  const counts = new Map();
  for (const p of profiles) {
    const key = String(p.department || '').toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return depts.map((d) => ({
    ...d,
    employeeCount: counts.get(d.name.toLowerCase()) || 0,
  }));
}

async function createDepartment(body) {
  const name = cleanStr(body.name);
  if (!name) throw buildError(400, 'Department name is required.');
  return prisma.hrmDepartment.create({
    data: {
      name,
      code: cleanStr(body.code)?.toUpperCase() || null,
      headUserId: cleanStr(body.headUserId),
      description: cleanStr(body.description),
    },
  });
}

async function updateDepartment(id, body) {
  return prisma.hrmDepartment.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: cleanStr(body.name) } : {}),
      ...(body.code !== undefined ? { code: cleanStr(body.code)?.toUpperCase() || null } : {}),
      ...(body.headUserId !== undefined ? { headUserId: cleanStr(body.headUserId) } : {}),
      ...(body.description !== undefined ? { description: cleanStr(body.description) } : {}),
      ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
    },
  });
}

async function deleteDepartment(id) {
  await prisma.hrmDepartment.delete({ where: { id } });
  return { success: true };
}

async function listDesignations() {
  return prisma.hrmDesignation.findMany({
    include: { department: true },
    orderBy: { title: 'asc' },
  });
}

async function createDesignation(body) {
  const title = cleanStr(body.title);
  if (!title) throw buildError(400, 'Designation title is required.');
  return prisma.hrmDesignation.create({
    data: {
      title,
      departmentId: cleanStr(body.departmentId),
      grade: cleanStr(body.grade),
      description: cleanStr(body.description),
    },
    include: { department: true },
  });
}

async function deleteDesignation(id) {
  await prisma.hrmDesignation.delete({ where: { id } });
  return { success: true };
}

// ── SHIFTS MASTER ────────────────────────────────────────────────────────────

async function listShifts() {
  return prisma.hrmShift.findMany({ orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
}

async function createShift(body) {
  const name = cleanStr(body.name);
  const code = cleanStr(body.code)?.toUpperCase();
  if (!name || !code) throw buildError(400, 'Shift name and code are required.');

  if (body.isDefault) {
    await prisma.hrmShift.updateMany({ data: { isDefault: false } });
  }

  return prisma.hrmShift.create({
    data: {
      name,
      code,
      startTime: body.startTime || '09:00',
      endTime: body.endTime || '18:00',
      graceMinutes: Number(body.graceMinutes ?? 15),
      breakMinutes: Number(body.breakMinutes ?? 60),
      halfDayHours: Number(body.halfDayHours ?? 4),
      fullDayHours: Number(body.fullDayHours ?? 8),
      weeklyOffDays: parseJsonArray(body.weeklyOffDays, [0, 6]).map(Number),
      color: body.color || '#4F46E5',
      isDefault: Boolean(body.isDefault),
      description: cleanStr(body.description),
    },
  });
}

async function updateShift(id, body) {
  if (body.isDefault) {
    await prisma.hrmShift.updateMany({ where: { id: { not: id } }, data: { isDefault: false } });
  }
  return prisma.hrmShift.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: cleanStr(body.name) } : {}),
      ...(body.code !== undefined ? { code: cleanStr(body.code)?.toUpperCase() } : {}),
      ...(body.startTime !== undefined ? { startTime: body.startTime } : {}),
      ...(body.endTime !== undefined ? { endTime: body.endTime } : {}),
      ...(body.graceMinutes !== undefined ? { graceMinutes: Number(body.graceMinutes) } : {}),
      ...(body.breakMinutes !== undefined ? { breakMinutes: Number(body.breakMinutes) } : {}),
      ...(body.halfDayHours !== undefined ? { halfDayHours: Number(body.halfDayHours) } : {}),
      ...(body.fullDayHours !== undefined ? { fullDayHours: Number(body.fullDayHours) } : {}),
      ...(body.weeklyOffDays !== undefined ? { weeklyOffDays: parseJsonArray(body.weeklyOffDays, [0, 6]).map(Number) } : {}),
      ...(body.color !== undefined ? { color: body.color } : {}),
      ...(body.isDefault !== undefined ? { isDefault: Boolean(body.isDefault) } : {}),
      ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
      ...(body.description !== undefined ? { description: cleanStr(body.description) } : {}),
    },
  });
}

async function deleteShift(id) {
  await prisma.hrmShift.delete({ where: { id } });
  return { success: true };
}

// ── TIME LOGS & TIMESHEETS ───────────────────────────────────────────────────

async function listTimeLogs(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const where = {};
  if (!isViewer || query.scope === 'MY') where.userId = reqUser.id;
  else if (query.userId && query.userId !== 'ALL') where.userId = query.userId;

  if (query.fromDate) where.logDate = { ...where.logDate, gte: query.fromDate };
  if (query.toDate) where.logDate = { ...where.logDate, lte: query.toDate };

  return prisma.hrmTimeLog.findMany({
    where,
    include: { user: { select: USER_MINI_SELECT } },
    orderBy: [{ logDate: 'desc' }, { createdAt: 'desc' }],
    take: 400,
  });
}

async function createTimeLog(reqUser, body) {
  const isAdmin = reqUser.role === 'MAIN_MASTER';
  const targetUserId = isAdmin && body.userId ? body.userId : reqUser.id;
  const projectName = cleanStr(body.projectName);
  const taskTitle = cleanStr(body.taskTitle);
  const hours = Number(body.hours || 0);
  if (!projectName || !taskTitle) throw buildError(400, 'Project and task title are required.');
  if (!(hours > 0)) throw buildError(400, 'Hours must be greater than 0.');

  return prisma.hrmTimeLog.create({
    data: {
      userId: targetUserId,
      logDate: cleanStr(body.logDate) || toIstDateStr(),
      projectName,
      jobName: cleanStr(body.jobName),
      taskTitle,
      hours,
      startTime: cleanStr(body.startTime),
      endTime: cleanStr(body.endTime),
      billable: body.billable !== false,
      notes: cleanStr(body.notes),
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

async function updateTimeLog(id, reqUser, body) {
  const existing = await prisma.hrmTimeLog.findUnique({ where: { id } });
  if (!existing) throw buildError(404, 'Time log not found.');
  if (reqUser.role !== 'MAIN_MASTER' && existing.userId !== reqUser.id) {
    throw buildError(403, 'Forbidden.');
  }
  return prisma.hrmTimeLog.update({
    where: { id },
    data: {
      ...(body.logDate !== undefined ? { logDate: body.logDate } : {}),
      ...(body.projectName !== undefined ? { projectName: cleanStr(body.projectName) } : {}),
      ...(body.jobName !== undefined ? { jobName: cleanStr(body.jobName) } : {}),
      ...(body.taskTitle !== undefined ? { taskTitle: cleanStr(body.taskTitle) } : {}),
      ...(body.hours !== undefined ? { hours: Number(body.hours || 0) } : {}),
      ...(body.startTime !== undefined ? { startTime: cleanStr(body.startTime) } : {}),
      ...(body.endTime !== undefined ? { endTime: cleanStr(body.endTime) } : {}),
      ...(body.billable !== undefined ? { billable: Boolean(body.billable) } : {}),
      ...(body.notes !== undefined ? { notes: cleanStr(body.notes) } : {}),
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

async function deleteTimeLog(id, reqUser) {
  const existing = await prisma.hrmTimeLog.findUnique({ where: { id } });
  if (!existing) throw buildError(404, 'Time log not found.');
  if (reqUser.role !== 'MAIN_MASTER' && existing.userId !== reqUser.id) {
    throw buildError(403, 'Forbidden.');
  }
  await prisma.hrmTimeLog.delete({ where: { id } });
  return { success: true };
}

async function listTimesheets(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const where = {};
  if (!isViewer || query.scope === 'MY') where.userId = reqUser.id;
  else if (query.userId && query.userId !== 'ALL') where.userId = query.userId;
  if (query.status && query.status !== 'ALL') where.status = query.status;

  return prisma.hrmTimesheet.findMany({
    where,
    include: {
      user: { select: USER_MINI_SELECT },
      timeLogs: { orderBy: { logDate: 'asc' } },
    },
    orderBy: { weekStart: 'desc' },
    take: 150,
  });
}

async function submitTimesheet(reqUser, body = {}) {
  const targetUserId = reqUser.role === 'MAIN_MASTER' && body.userId ? body.userId : reqUser.id;
  const bounds = getWeekBounds(body.date || body.weekStart || toIstDateStr());

  const logs = await prisma.hrmTimeLog.findMany({
    where: {
      userId: targetUserId,
      logDate: { gte: bounds.weekStart, lte: bounds.weekEnd },
    },
  });
  if (logs.length === 0) throw buildError(400, 'Add at least one time log for this week before submitting.');

  const totalHours = logs.reduce((acc, l) => acc + Number(l.hours || 0), 0);
  const billableHours = logs.filter((l) => l.billable).reduce((acc, l) => acc + Number(l.hours || 0), 0);

  const ts = await prisma.hrmTimesheet.upsert({
    where: { userId_weekStart: { userId: targetUserId, weekStart: bounds.weekStart } },
    update: {
      weekEnd: bounds.weekEnd,
      totalHours,
      billableHours,
      status: 'SUBMITTED',
      submittedAt: new Date(),
      remarks: cleanStr(body.remarks),
    },
    create: {
      userId: targetUserId,
      weekStart: bounds.weekStart,
      weekEnd: bounds.weekEnd,
      totalHours,
      billableHours,
      status: 'SUBMITTED',
      submittedAt: new Date(),
      remarks: cleanStr(body.remarks),
    },
  });

  await prisma.hrmTimeLog.updateMany({
    where: { id: { in: logs.map((l) => l.id) } },
    data: { timesheetId: ts.id, status: 'SUBMITTED' },
  });

  return prisma.hrmTimesheet.findUnique({
    where: { id: ts.id },
    include: { user: { select: USER_MINI_SELECT }, timeLogs: true },
  });
}

async function reviewTimesheet(id, reqUser, action, remarks = null) {
  if (reqUser.role !== 'MAIN_MASTER') throw buildError(403, 'Only HR Admin can approve or reject timesheets.');
  const status = String(action || '').toUpperCase();
  if (!['APPROVED', 'REJECTED'].includes(status)) throw buildError(400, 'Action must be APPROVED or REJECTED.');

  const ts = await prisma.hrmTimesheet.update({
    where: { id },
    data: {
      status,
      reviewedBy: reqUser.id,
      reviewedByName: reqUser.name,
      reviewedAt: new Date(),
      remarks: cleanStr(remarks),
    },
    include: { user: { select: USER_MINI_SELECT }, timeLogs: true },
  });

  await prisma.hrmTimeLog.updateMany({ where: { timesheetId: id }, data: { status } });
  return ts;
}

// ── ANNOUNCEMENTS, POLLS, CELEBRATIONS & OPEN JOBS ───────────────────────────

function canUserSeeAnnouncement(ann, reqUser) {
  if (!ann || !reqUser) return false;
  if (reqUser.role === 'MAIN_MASTER') return true;
  if (ann.authorId && ann.authorId === reqUser.id) return true;
  const audience = String(ann.targetAudience || 'ALL').toUpperCase();
  if (audience === 'ALL' || ann.holidayId || String(ann.category || '').toUpperCase() === 'EVENT') return true;
  if (audience === 'ADMIN_ONLY') return false;

  const targetRoles = parseJsonArray(ann.targetRoles, []);
  const targetUserIds = parseJsonArray(ann.targetUserIds, []);
  const mentions = parseJsonArray(ann.mentions, []);
  const mentionedIds = mentions.map((m) => m?.id).filter(Boolean);

  if (targetUserIds.includes(reqUser.id) || mentionedIds.includes(reqUser.id)) return true;
  if (targetRoles.includes(reqUser.role)) return true;

  // Legacy holiday announcements formatted as "Shifts: ..." / "Department: ..." without structured arrays
  if (!targetRoles.length && !targetUserIds.length && !audience.startsWith('TARGETED')) return true;
  return false;
}

function canUserSeeAnnouncementViews(ann, reqUser) {
  if (!ann || !reqUser) return false;
  if (reqUser.role === 'MAIN_MASTER') return true;
  if (ann.authorId && ann.authorId === reqUser.id) return true;
  if (reqUser.role === 'SUPERVISOR' && (ann.holidayId || String(ann.targetAudience || 'ALL').toUpperCase() === 'ALL')) return true;
  return false;
}

async function listMentionUsers(reqUser) {
  const isBroadSender = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser?.role);
  const where = isBroadSender ? { isActive: true } : { isActive: true, role: 'MAIN_MASTER' };
  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      empId: true,
      name: true,
      username: true,
      role: true,
      profilePhoto: true,
      hasAppAccess: true,
    },
    orderBy: [{ name: 'asc' }],
  });
  return users;
}

async function listAnnouncements(reqUser = null) {
  const rows = await prisma.hrmAnnouncement.findMany({
    include: {
      views: {
        orderBy: { viewedAt: 'desc' },
      },
    },
    orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
    take: 150,
  });

  const filtered = reqUser ? rows.filter((a) => canUserSeeAnnouncement(a, reqUser)) : rows;

  return filtered.map((a) => {
    const views = Array.isArray(a.views) ? a.views : [];
    const hasViewed = reqUser ? views.some((v) => v.userId === reqUser.id) : false;
    const canSeeViews = reqUser ? canUserSeeAnnouncementViews(a, reqUser) : true;
    return {
      ...a,
      targetRoles: parseJsonArray(a.targetRoles, []),
      targetUserIds: parseJsonArray(a.targetUserIds, []),
      mentions: parseJsonArray(a.mentions, []),
      likes: parseJsonArray(a.likes, []),
      comments: parseJsonArray(a.comments, []),
      viewCount: views.length,
      hasViewed,
      canSeeViews,
      // Only attach detailed viewer records when requester is authorized (sender / Admin / Supervisor for global/holidays)
      views: canSeeViews ? views : undefined,
    };
  });
}

async function createAnnouncement(reqUser, body) {
  const content = cleanStr(body.content);
  const title = cleanStr(body.title) || (content ? content.slice(0, 60) : null);
  if (!title || !content) throw buildError(400, 'Content is required.');

  const isBroadSender = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  let targetAudience = 'ALL';
  let targetRoles = [];
  let targetUserIds = [];
  let mentions = [];

  if (!isBroadSender) {
    // Non-admin / non-supervisor can ONLY send feeds to Master Admin
    targetAudience = 'ADMIN_ONLY';
    targetRoles = ['MAIN_MASTER'];
    targetUserIds = [];
    const admins = await prisma.user.findMany({
      where: { isActive: true, role: 'MAIN_MASTER' },
      select: { id: true, name: true, empId: true, role: true },
    });
    const rawMentions = parseJsonArray(body.mentions, []);
    mentions = admins.filter((adm) => rawMentions.some((m) => m?.id === adm.id));
  } else {
    const rawAud = body.targetAudience ? String(body.targetAudience).toUpperCase() : '';
    const rawRoles = parseJsonArray(body.targetRoles, []).filter((r) => ALL_ERP_ROLES.includes(r));
    const rawUserIds = [...new Set(parseJsonArray(body.targetUserIds, []).map(String).filter(Boolean))];
    const rawMentionIds = [...new Set(parseJsonArray(body.mentions, []).map((m) => (typeof m === 'string' ? m : m?.id)).filter(Boolean))];

    // Resolve all mentioned/targeted users from DB for accurate metadata & roles
    const combinedUserIds = [...new Set([...rawUserIds, ...rawMentionIds])];
    const resolvedUsers = combinedUserIds.length > 0
      ? await prisma.user.findMany({
          where: { id: { in: combinedUserIds }, isActive: true },
          select: { id: true, name: true, empId: true, role: true },
        })
      : [];

    mentions = resolvedUsers.filter((u) => rawMentionIds.includes(u.id));
    targetUserIds = resolvedUsers.map((u) => u.id);

    if (rawAud === 'ADMIN_ONLY') {
      targetAudience = 'ADMIN_ONLY';
      targetRoles = ['MAIN_MASTER'];
      targetUserIds = [];
    } else if (rawAud === 'ALL') {
      // Explicit Global feed stays visible to everyone even when @mentions are included
      targetAudience = 'ALL';
      targetRoles = [];
      targetUserIds = [];
    } else if (rawAud === 'TARGETED' || rawRoles.length > 0 || targetUserIds.length > 0) {
      targetAudience = 'TARGETED';
      targetRoles = [...new Set(rawRoles)];
    } else {
      targetAudience = 'ALL';
      targetRoles = [];
      targetUserIds = [];
    }
  }

  const created = await prisma.hrmAnnouncement.create({
    data: {
      title,
      content,
      category: cleanStr(body.category) || 'FEED',
      authorId: reqUser.id,
      authorName: reqUser.name,
      authorRole: reqUser.role,
      isPinned: reqUser.role === 'MAIN_MASTER' ? Boolean(body.isPinned) : false,
      targetAudience,
      targetRoles,
      targetUserIds,
      mentions,
    },
  });

  // Auto-record sender's own view? No — keep Views strictly for recipients who view it so author sees who read it!

  // Push live Notification bar alert
  try {
    let recipientRoles = ALL_ERP_ROLES;
    let notifMeta = {
      announcementId: created.id,
      authorId: reqUser.id,
      authorName: reqUser.name,
      authorRole: reqUser.role,
      targetAudience,
      targetRoles,
      targetUserIds,
      isGlobal: targetAudience === 'ALL',
      adminOnly: targetAudience === 'ADMIN_ONLY',
      category: created.category,
    };

    if (targetAudience === 'ADMIN_ONLY') {
      recipientRoles = ['MAIN_MASTER'];
    } else if (targetAudience === 'TARGETED') {
      const userRoles = new Set(targetRoles);
      if (targetUserIds.length > 0) {
        const users = await prisma.user.findMany({
          where: { id: { in: targetUserIds } },
          select: { role: true },
        });
        users.forEach((u) => { if (u.role) userRoles.add(u.role); });
      }
      // Always include MAIN_MASTER in notification stream for visibility
      userRoles.add('MAIN_MASTER');
      recipientRoles = [...userRoles];
    }

    const audLabel =
      targetAudience === 'ALL'
        ? 'All employees'
        : targetAudience === 'ADMIN_ONLY'
          ? 'Master Admin'
          : [
              targetRoles.length ? targetRoles.map((r) => r.replace(/_/g, ' ')).join(', ') : null,
              targetUserIds.length ? `${targetUserIds.length} user(s)` : null,
            ].filter(Boolean).join(' · ');

    await notificationService.createNotification({
      type: 'HRM_FEED_POSTED',
      recipient_roles: recipientRoles,
      sender_role: reqUser.role || 'SYSTEM',
      sender_id: reqUser.id || 'system',
      reference_type: 'HRM_FEED',
      reference_id: created.id,
      event_at: new Date(),
      message: `${reqUser.name} posted a feed to ${audLabel}: "${title}"`,
      metadata: notifMeta,
    });
  } catch (err) {
    console.warn('[HRM Feed Notification] Failed to push notification:', err?.message || err);
  }

  return {
    ...created,
    targetRoles,
    targetUserIds,
    mentions,
    viewCount: 0,
    hasViewed: false,
    canSeeViews: true,
    views: [],
  };
}

async function markAnnouncementViewed(id, reqUser) {
  const ann = await prisma.hrmAnnouncement.findUnique({ where: { id } });
  if (!ann) throw buildError(404, 'Feed post not found.');
  if (!canUserSeeAnnouncement(ann, reqUser)) throw buildError(403, 'Not authorized to view this post.');

  const now = new Date();
  await prisma.hrmAnnouncementView.upsert({
    where: { announcementId_userId: { announcementId: id, userId: reqUser.id } },
    update: { lastViewedAt: now, userName: reqUser.name, userRole: reqUser.role },
    create: {
      announcementId: id,
      userId: reqUser.id,
      userName: reqUser.name || 'User',
      empId: reqUser.empId || null,
      userRole: reqUser.role || null,
      viewedAt: now,
      lastViewedAt: now,
    },
  });

  const viewCount = await prisma.hrmAnnouncementView.count({ where: { announcementId: id } });
  return { success: true, announcementId: id, viewCount };
}

async function markAnnouncementsViewed(ids, reqUser) {
  const cleanIds = [...new Set(parseJsonArray(ids, []).map(String).filter(Boolean))].slice(0, 100);
  if (cleanIds.length === 0) return { success: true, marked: 0 };

  const anns = await prisma.hrmAnnouncement.findMany({ where: { id: { in: cleanIds } } });
  const visible = anns.filter((a) => canUserSeeAnnouncement(a, reqUser));
  const dbUser = await prisma.user.findUnique({ where: { id: reqUser.id }, select: { empId: true, name: true, role: true } });
  const now = new Date();

  let marked = 0;
  for (const a of visible) {
    // Do not count the author's own passive load as a recipient view
    if (a.authorId && a.authorId === reqUser.id) continue;
    await prisma.hrmAnnouncementView.upsert({
      where: { announcementId_userId: { announcementId: a.id, userId: reqUser.id } },
      update: { lastViewedAt: now },
      create: {
        announcementId: a.id,
        userId: reqUser.id,
        userName: dbUser?.name || reqUser.name || 'User',
        empId: dbUser?.empId || reqUser.empId || null,
        userRole: dbUser?.role || reqUser.role || null,
        viewedAt: now,
        lastViewedAt: now,
      },
    });
    marked += 1;
  }

  return { success: true, marked };
}

async function getAnnouncementViews(id, reqUser) {
  const ann = await prisma.hrmAnnouncement.findUnique({ where: { id } });
  if (!ann) throw buildError(404, 'Feed post not found.');
  if (!canUserSeeAnnouncementViews(ann, reqUser)) {
    throw buildError(403, 'Only the sender, Master Admin, or Supervisor (for global/holidays) can see the viewed list.');
  }

  const views = await prisma.hrmAnnouncementView.findMany({
    where: { announcementId: id },
    include: {
      user: { select: { id: true, name: true, empId: true, role: true, profilePhoto: true } },
    },
    orderBy: { viewedAt: 'desc' },
  });

  return {
    announcementId: id,
    title: ann.title,
    count: views.length,
    views: views.map((v) => ({
      id: v.id,
      userId: v.userId,
      userName: v.user?.name || v.userName || 'User',
      empId: v.user?.empId || v.empId || '—',
      userRole: v.user?.role || v.userRole || '',
      profilePhoto: v.user?.profilePhoto || null,
      viewedAt: v.viewedAt,
      lastViewedAt: v.lastViewedAt,
    })),
  };
}

async function toggleAnnouncementLike(id, reqUser) {
  const ann = await prisma.hrmAnnouncement.findUnique({ where: { id } });
  if (!ann) throw buildError(404, 'Post not found.');
  const likes = parseJsonArray(ann.likes, []);
  const exists = likes.includes(reqUser.id);
  const nextLikes = exists ? likes.filter((uid) => uid !== reqUser.id) : [...likes, reqUser.id];
  return prisma.hrmAnnouncement.update({ where: { id }, data: { likes: nextLikes } });
}

async function addAnnouncementComment(id, reqUser, text) {
  const clean = cleanStr(text);
  if (!clean) throw buildError(400, 'Comment text is required.');
  const ann = await prisma.hrmAnnouncement.findUnique({ where: { id } });
  if (!ann) throw buildError(404, 'Post not found.');
  const comments = parseJsonArray(ann.comments, []);
  comments.push({
    id: crypto.randomUUID(),
    userId: reqUser.id,
    userName: reqUser.name,
    text: clean,
    createdAt: new Date().toISOString(),
  });
  return prisma.hrmAnnouncement.update({ where: { id }, data: { comments } });
}

async function deleteAnnouncement(id) {
  await prisma.hrmAnnouncement.delete({ where: { id } });
  return { success: true };
}

async function listPolls(reqUser) {
  const polls = await prisma.hrmPoll.findMany({
    include: { votes: true },
    orderBy: { createdAt: 'desc' },
  });
  return polls.map((p) => {
    const opts = parseJsonArray(p.options, []);
    const counts = new Map();
    for (const v of p.votes) counts.set(v.optionId, (counts.get(v.optionId) || 0) + 1);
    const myVote = p.votes.find((v) => v.userId === reqUser.id)?.optionId || null;
    return {
      id: p.id,
      question: p.question,
      expiresAt: p.expiresAt,
      isAnonymous: p.isAnonymous,
      isActive: p.isActive,
      createdAt: p.createdAt,
      totalVotes: p.votes.length,
      myVote,
      options: opts.map((o) => ({
        id: o.id,
        text: o.text,
        votes: counts.get(o.id) || 0,
        percent: p.votes.length > 0 ? Math.round(((counts.get(o.id) || 0) / p.votes.length) * 100) : 0,
      })),
    };
  });
}

async function createPoll(reqUser, body) {
  const question = cleanStr(body.question);
  const rawOptions = parseJsonArray(body.options, []).map((o) => (typeof o === 'string' ? o.trim() : o?.text?.trim())).filter(Boolean);
  if (!question) throw buildError(400, 'Poll question is required.');
  if (rawOptions.length < 2) throw buildError(400, 'Provide at least 2 poll options.');

  return prisma.hrmPoll.create({
    data: {
      question,
      options: rawOptions.map((text) => ({ id: crypto.randomUUID(), text })),
      expiresAt: parseDateOrNull(body.expiresAt),
      isAnonymous: Boolean(body.isAnonymous),
      createdBy: reqUser.id,
    },
  });
}

async function votePoll(pollId, reqUser, optionId) {
  if (!optionId) throw buildError(400, 'Select an option to vote.');
  await prisma.hrmPollVote.upsert({
    where: { pollId_userId: { pollId, userId: reqUser.id } },
    update: { optionId },
    create: { pollId, userId: reqUser.id, optionId },
  });
  const polls = await listPolls(reqUser);
  return polls.find((p) => p.id === pollId);
}

async function deletePoll(id) {
  await prisma.hrmPoll.delete({ where: { id } });
  return { success: true };
}

async function getCelebrations() {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, empId: true, name: true, role: true, dob: true, doj: true, profilePhoto: true },
  });
  const today = new Date();
  const birthdays = [];
  const anniversaries = [];

  const daysUntilNext = (dateVal) => {
    const d = new Date(dateVal);
    if (Number.isNaN(d.getTime())) return null;
    const next = new Date(today.getFullYear(), d.getMonth(), d.getDate());
    const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (next < startToday) next.setFullYear(today.getFullYear() + 1);
    const daysAway = Math.round((next - startToday) / 86400000);
    return { nextDate: next.toISOString().slice(0, 10), daysAway, originalYear: d.getFullYear() };
  };

  for (const u of users) {
    if (u.dob) {
      const info = daysUntilNext(u.dob);
      if (info && info.daysAway <= 90) {
        birthdays.push({ ...u, ...info });
      }
    }
    if (u.doj) {
      const info = daysUntilNext(u.doj);
      if (info && info.daysAway <= 90) {
        const years = Math.max(0, Number(info.nextDate.slice(0, 4)) - info.originalYear);
        anniversaries.push({ ...u, ...info, years });
      }
    }
  }

  birthdays.sort((a, b) => a.daysAway - b.daysAway);
  anniversaries.sort((a, b) => a.daysAway - b.daysAway);
  return { birthdays, anniversaries };
}

async function listJobOpenings() {
  return prisma.hrmJobOpening.findMany({ orderBy: { createdAt: 'desc' } });
}

async function createJobOpening(reqUser, body) {
  const title = cleanStr(body.title);
  if (!title) throw buildError(400, 'Job title is required.');
  return prisma.hrmJobOpening.create({
    data: {
      title,
      department: cleanStr(body.department),
      location: cleanStr(body.location) || 'Main Plant',
      employmentType: cleanStr(body.employmentType) || 'FULL_TIME',
      openPositions: Math.max(1, Number(body.openPositions || 1)),
      experienceRange: cleanStr(body.experienceRange),
      salaryRange: cleanStr(body.salaryRange),
      description: cleanStr(body.description),
      status: cleanStr(body.status) || 'OPEN',
      createdBy: reqUser.id,
    },
  });
}

async function updateJobOpening(id, body) {
  return prisma.hrmJobOpening.update({
    where: { id },
    data: {
      ...(body.title !== undefined ? { title: cleanStr(body.title) } : {}),
      ...(body.department !== undefined ? { department: cleanStr(body.department) } : {}),
      ...(body.location !== undefined ? { location: cleanStr(body.location) } : {}),
      ...(body.employmentType !== undefined ? { employmentType: cleanStr(body.employmentType) } : {}),
      ...(body.openPositions !== undefined ? { openPositions: Math.max(1, Number(body.openPositions || 1)) } : {}),
      ...(body.experienceRange !== undefined ? { experienceRange: cleanStr(body.experienceRange) } : {}),
      ...(body.salaryRange !== undefined ? { salaryRange: cleanStr(body.salaryRange) } : {}),
      ...(body.description !== undefined ? { description: cleanStr(body.description) } : {}),
      ...(body.status !== undefined ? { status: cleanStr(body.status) } : {}),
    },
  });
}

async function deleteJobOpening(id) {
  await prisma.hrmJobOpening.delete({ where: { id } });
  return { success: true };
}

// ── HR REQUESTS / HELPDESK ───────────────────────────────────────────────────

async function listHrRequests(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const where = {};
  if (!isViewer || query.scope === 'MY') where.userId = reqUser.id;
  if (query.status && query.status !== 'ALL') where.status = query.status;
  return prisma.hrmHrRequest.findMany({
    where,
    include: { user: { select: USER_MINI_SELECT } },
    orderBy: { createdAt: 'desc' },
  });
}

async function createHrRequest(reqUser, body) {
  const subject = cleanStr(body.subject);
  const requestType = cleanStr(body.requestType) || 'OTHER';
  if (!subject) throw buildError(400, 'Request subject is required.');
  const targetUserId = reqUser.role === 'MAIN_MASTER' && body.userId ? body.userId : reqUser.id;

  return prisma.hrmHrRequest.create({
    data: {
      userId: targetUserId,
      requestType,
      subject,
      description: cleanStr(body.description),
      priority: cleanStr(body.priority) || 'NORMAL',
      payload: body.payload && typeof body.payload === 'object' ? body.payload : {},
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

async function updateHrRequest(id, reqUser, body) {
  if (reqUser.role !== 'MAIN_MASTER') throw buildError(403, 'Only HR Admin can update HR request status.');
  const status = cleanStr(body.status);
  return prisma.hrmHrRequest.update({
    where: { id },
    data: {
      ...(status ? { status } : {}),
      ...(body.resolutionNote !== undefined ? { resolutionNote: cleanStr(body.resolutionNote) } : {}),
      ...(body.assignedTo !== undefined ? { assignedTo: cleanStr(body.assignedTo) } : {}),
      ...(status && ['RESOLVED', 'REJECTED'].includes(status) ? { resolvedAt: new Date() } : {}),
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

// ── ASSET ALLOCATIONS ────────────────────────────────────────────────────────

async function listAssetAllocations(query = {}) {
  const where = {};
  if (query.userId && query.userId !== 'ALL') where.userId = query.userId;
  if (query.status && query.status !== 'ALL') where.status = query.status;
  return prisma.hrmAssetAllocation.findMany({
    where,
    include: { user: { select: USER_MINI_SELECT } },
    orderBy: { createdAt: 'desc' },
  });
}

async function createAssetAllocation(reqUser, body) {
  const userId = cleanStr(body.userId);
  const assetName = cleanStr(body.assetName);
  if (!userId || !assetName) throw buildError(400, 'Employee and asset name are required.');
  return prisma.hrmAssetAllocation.create({
    data: {
      userId,
      assetName,
      assetCode: cleanStr(body.assetCode),
      category: cleanStr(body.category) || 'EQUIPMENT',
      serialNo: cleanStr(body.serialNo),
      issuedDate: cleanStr(body.issuedDate) || toIstDateStr(),
      condition: cleanStr(body.condition) || 'GOOD',
      status: cleanStr(body.status) || 'ISSUED',
      notes: cleanStr(body.notes),
      assignedBy: reqUser.name,
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

async function updateAssetAllocation(id, body) {
  return prisma.hrmAssetAllocation.update({
    where: { id },
    data: {
      ...(body.assetName !== undefined ? { assetName: cleanStr(body.assetName) } : {}),
      ...(body.assetCode !== undefined ? { assetCode: cleanStr(body.assetCode) } : {}),
      ...(body.category !== undefined ? { category: cleanStr(body.category) } : {}),
      ...(body.serialNo !== undefined ? { serialNo: cleanStr(body.serialNo) } : {}),
      ...(body.returnDate !== undefined ? { returnDate: cleanStr(body.returnDate) } : {}),
      ...(body.condition !== undefined ? { condition: cleanStr(body.condition) } : {}),
      ...(body.status !== undefined ? { status: cleanStr(body.status) } : {}),
      ...(body.notes !== undefined ? { notes: cleanStr(body.notes) } : {}),
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

async function deleteAssetAllocation(id) {
  await prisma.hrmAssetAllocation.delete({ where: { id } });
  return { success: true };
}

// ── DELEGATIONS ──────────────────────────────────────────────────────────────

async function listDelegations(reqUser) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  return prisma.hrmDelegation.findMany({
    where: isViewer ? {} : { OR: [{ delegatorId: reqUser.id }, { delegateeId: reqUser.id }] },
    include: {
      delegator: { select: USER_MINI_SELECT },
      delegatee: { select: USER_MINI_SELECT },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createDelegation(reqUser, body) {
  const delegateeId = cleanStr(body.delegateeId);
  const startDate = cleanStr(body.startDate);
  const endDate = cleanStr(body.endDate);
  if (!delegateeId || !startDate || !endDate) throw buildError(400, 'Delegatee, start date and end date are required.');
  const delegatorId = reqUser.role === 'MAIN_MASTER' && body.delegatorId ? body.delegatorId : reqUser.id;
  if (delegatorId === delegateeId) throw buildError(400, 'Cannot delegate approvals to yourself.');

  return prisma.hrmDelegation.create({
    data: {
      delegatorId,
      delegateeId,
      scope: cleanStr(body.scope) || 'ALL',
      startDate,
      endDate,
      reason: cleanStr(body.reason),
      isActive: true,
    },
    include: {
      delegator: { select: USER_MINI_SELECT },
      delegatee: { select: USER_MINI_SELECT },
    },
  });
}

async function deleteDelegation(id, reqUser) {
  const existing = await prisma.hrmDelegation.findUnique({ where: { id } });
  if (!existing) throw buildError(404, 'Delegation not found.');
  if (reqUser.role !== 'MAIN_MASTER' && existing.delegatorId !== reqUser.id) {
    throw buildError(403, 'Forbidden.');
  }
  await prisma.hrmDelegation.delete({ where: { id } });
  return { success: true };
}

// ── DOCUMENTS & POLICIES ─────────────────────────────────────────────────────

async function listDocuments(reqUser, query = {}) {
  const isViewer = ['MAIN_MASTER', 'SUPERVISOR'].includes(reqUser.role);
  const where = isViewer
    ? (query.userId && query.userId !== 'ALL' ? { userId: query.userId } : {})
    : { OR: [{ isCompanyWide: true }, { userId: reqUser.id }] };

  return prisma.hrmDocument.findMany({
    where,
    include: { user: { select: USER_MINI_SELECT } },
    orderBy: { createdAt: 'desc' },
  });
}

async function createDocument(reqUser, body) {
  const title = cleanStr(body.title);
  const fileUrl = cleanStr(body.fileUrl);
  if (!title || !fileUrl) throw buildError(400, 'Document title and file/URL are required.');
  return prisma.hrmDocument.create({
    data: {
      userId: body.isCompanyWide ? null : cleanStr(body.userId),
      title,
      category: cleanStr(body.category) || 'POLICY',
      fileUrl,
      fileName: cleanStr(body.fileName) || title,
      uploadedBy: reqUser.name,
      notes: cleanStr(body.notes),
      isCompanyWide: Boolean(body.isCompanyWide),
    },
    include: { user: { select: USER_MINI_SELECT } },
  });
}

async function deleteDocument(id) {
  await prisma.hrmDocument.delete({ where: { id } });
  return { success: true };
}

module.exports = {
  listDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  listDesignations,
  createDesignation,
  deleteDesignation,
  listShifts,
  createShift,
  updateShift,
  deleteShift,
  listTimeLogs,
  createTimeLog,
  updateTimeLog,
  deleteTimeLog,
  listTimesheets,
  submitTimesheet,
  reviewTimesheet,
  listMentionUsers,
  listAnnouncements,
  createAnnouncement,
  markAnnouncementViewed,
  markAnnouncementsViewed,
  getAnnouncementViews,
  toggleAnnouncementLike,
  addAnnouncementComment,
  deleteAnnouncement,
  listPolls,
  createPoll,
  votePoll,
  deletePoll,
  getCelebrations,
  listJobOpenings,
  createJobOpening,
  updateJobOpening,
  deleteJobOpening,
  listHrRequests,
  createHrRequest,
  updateHrRequest,
  listAssetAllocations,
  createAssetAllocation,
  updateAssetAllocation,
  deleteAssetAllocation,
  listDelegations,
  createDelegation,
  deleteDelegation,
  listDocuments,
  createDocument,
  deleteDocument,
};
