const notificationService = require('./notifications.service');
const sse = require('./notifications.sse');
const prisma = require('../../database/prisma');

const MAX_FUZZY_SCAN = 2000;
const VALID_SORT_FIELDS = new Set(['eventAt', 'type', 'senderRole', 'status']);
const isAdminRole = (role) => String(role || '').trim().toUpperCase() === 'MAIN_MASTER';

const connectSSE = (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const userId = req.user.id;
  const role = req.user.role;

  res.write(`event: connected\n`);
  res.write(`data: ${JSON.stringify({ connected: true, userId, role, timestamp: new Date().toISOString() })}\n\n`);
  if (typeof res.flush === 'function') res.flush();

  sse.addClient(userId, role, res);
};

const markAsSeen = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const source = req.body?.source || req.query?.source || 'MARK_READ';
    await notificationService.markAsSeen(id, userId, prisma, source);
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
};

const enrichNotifications = async (notifs) => {
  const grnSubscribedNotifs = notifs.filter((n) => n.type === 'GRN_SUBMITTED');
  if (grnSubscribedNotifs.length === 0) return notifs;

  const grnIds = grnSubscribedNotifs
    .map((n) => {
      let meta = {};
      try {
        meta = typeof n.metadata === 'string' ? JSON.parse(n.metadata) : (n.metadata || {});
      } catch (_) {}
      return meta.grn_id || n.referenceId;
    })
    .filter(Boolean);

  if (grnIds.length === 0) return notifs;

  const grns = await prisma.gRNReceive.findMany({
    where: { id: { in: grnIds } },
    select: { id: true, status: true },
  });

  const statusMap = new Map(grns.map((g) => [g.id, g.status]));

  return notifs.map((n) => {
    if (n.type === 'GRN_SUBMITTED') {
      let meta = {};
      try {
        meta = typeof n.metadata === 'string' ? JSON.parse(n.metadata) : (n.metadata || {});
      } catch (_) {}
      const grnId = meta.grn_id || n.referenceId;
      const grnStatus = statusMap.get(grnId);
      if (grnStatus && grnStatus !== 'PENDING_LAB') {
        return {
          ...n,
          metadata: {
            ...meta,
            grn_status: grnStatus,
            is_tested: true,
          },
        };
      }
    }
    return n;
  });
};

const filterTargetedNotifications = (notifs, user) => {
  const userId = user?.id;
  const userRole = user?.role;
  const isAdmin = isAdminRole(userRole);
  const isMgr = isAdmin || String(userRole || '').trim().toUpperCase() === 'SUPERVISOR';
  return notifs.filter((n) => {
    let meta = {};
    try {
      meta = typeof n.metadata === 'string' ? JSON.parse(n.metadata) : (n.metadata || {});
    } catch (_) {}

    if (meta && meta.targetUserId) {
      if (isMgr) return true;
      return meta.targetUserId === userId;
    }

    if (n.type === 'HRM_FEED_POSTED' || n.type === 'HRM_HOLIDAY_ADDED') {
      if (isAdmin) return true;
      if (meta?.isGlobal) return true;
      if (meta?.authorId && meta.authorId === userId) return true;
      if (meta?.adminOnly) return isAdmin;
      const tRoles = Array.isArray(meta?.targetRoles) ? meta.targetRoles : [];
      const tUsers = Array.isArray(meta?.targetUserIds) ? meta.targetUserIds : [];
      if (tUsers.includes(userId)) return true;
      if (tRoles.includes(userRole)) return true;
      return tRoles.length === 0 && tUsers.length === 0;
    }

    return true;
  });
};

function matchesCategory(type = '', category = 'ALL') {
  if (!category || category === 'ALL') return true;
  const t = String(type || '').toUpperCase();
  switch (String(category).toUpperCase()) {
    case 'ALERTS':
      return t.includes('STOCK_') || t.includes('LOW_STOCK') || t.includes('REORDER') || t.includes('VARIANCE') || t.includes('WASTE');
    case 'PRODUCTION':
      return t.startsWith('PRODUCTION_') || t.startsWith('QC_') || t === 'STOCK_REPRODUCTION' || t === 'FINAL_QTY_SUBMITTED';
    case 'FINANCE':
      return t.startsWith('EXPENSE_') || t.startsWith('PAYMENT_') || t.startsWith('BANK_');
    case 'PARTIES':
      return t.startsWith('PARTY_') || t.startsWith('COMPANY_REQ_');
    case 'ITEM_SETUP':
      return t === 'ITEM_SETUP_UPDATED' || t === 'PRODUCT_UPDATED' || t === 'TAX_SETTINGS_UPDATED' || t.includes('_STOCK_ADJUSTED');
    case 'HRM':
      return t.startsWith('HRM_') || t.startsWith('LEAVE_') || t.startsWith('ATTENDANCE_');
    case 'SECURITY':
      return t.startsWith('SECURITY_') || t === 'PASSWORD_CHANGE_REQUEST';
    case 'ADMIN':
      return t.startsWith('USER_') || t === 'PASSWORD_CHANGE_REQUEST' || t.startsWith('SYSTEM_') || t.startsWith('SECURITY_');
    case 'PO':
      return t.startsWith('PO_') || t.startsWith('QUOTATION_') || t.startsWith('PURCHASE_RETURN_') || t === 'UPCOMING_DELIVERY' || t.startsWith('EMAIL_');
    default:
      return t.startsWith(`${String(category).toUpperCase()}_`);
  }
}

function parseDateBound(dateStr, isEnd) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).trim())) return null;
  const d = new Date(`${String(dateStr).trim()}${isEnd ? 'T23:59:59.999+05:30' : 'T00:00:00.000+05:30'}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizeStr(s = '') {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function matchesSearch(notif, searchRaw) {
  const q = String(searchRaw || '').toLowerCase().trim();
  if (!q) return true;
  const qNorm = normalizeStr(q);
  const fields = [
    notif.message,
    notif.type,
    String(notif.type || '').replace(/_/g, ' '),
    notif.senderRole,
    String(notif.senderRole || '').replace(/_/g, ' '),
    notif.referenceType,
    notif.referenceId,
    notif.userSeenBy?.name,
    typeof notif.metadata === 'string' ? notif.metadata : JSON.stringify(notif.metadata || {}),
  ]
    .filter(Boolean)
    .map((x) => String(x).toLowerCase());

  if (fields.some((f) => f.includes(q))) return true;
  if (qNorm && fields.some((f) => normalizeStr(f).includes(qNorm))) return true;

  const tokens = q.split(/\s+/).filter(Boolean);
  return tokens.every((tok) => {
    const tn = normalizeStr(tok);
    return fields.some((f) => f.includes(tok) || (tn && normalizeStr(f).includes(tn)));
  });
}

async function attachViewSummaries(notifs, maxPreview = 5) {
  const dbIds = notifs
    .map((n) => n.id)
    .filter((id) => id && !String(id).startsWith('upcoming-delivery-'));
  if (dbIds.length === 0) return notifs;
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT nv.notification_id, nv.user_id, nv.source, nv.first_viewed_at, nv.last_viewed_at, nv.view_count,
              u.name AS user_name, u.role AS user_role, u.emp_id AS user_emp_id
       FROM notification_views nv
       LEFT JOIN "User" u ON u.id = nv.user_id
       WHERE nv.notification_id = ANY($1::text[])
       ORDER BY nv.first_viewed_at ASC`,
      dbIds
    );
    const grouped = new Map();
    for (const r of rows) {
      const list = grouped.get(r.notification_id) || [];
      list.push({
        userId: r.user_id,
        userName: r.user_name || r.user_id,
        userRole: r.user_role || 'UNKNOWN',
        empId: r.user_emp_id || null,
        source: r.source || 'MARK_READ',
        firstViewedAt: r.first_viewed_at,
        lastViewedAt: r.last_viewed_at,
        viewCount: Number(r.view_count || 1),
      });
      grouped.set(r.notification_id, list);
    }

    return notifs.map((n) => {
      const list = grouped.get(n.id);
      if (list && list.length > 0) {
        return {
          ...n,
          viewCount: list.length,
          totalViews: list.reduce((acc, v) => acc + v.viewCount, 0),
          viewers: list.slice(0, maxPreview),
        };
      }
      if (n.seenAt && n.seenBy) {
        return {
          ...n,
          viewCount: 1,
          totalViews: 1,
          viewers: [{
            userId: n.seenBy,
            userName: n.userSeenBy?.name || n.seenBy,
            userRole: n.userSeenBy?.role || 'UNKNOWN',
            empId: n.userSeenBy?.empId || null,
            source: 'LEGACY',
            firstViewedAt: n.seenAt,
            lastViewedAt: n.seenAt,
            viewCount: 1,
          }],
        };
      }
      return {
        ...n,
        viewCount: 0,
        totalViews: 0,
        viewers: [],
      };
    });
  } catch (_) {
    return notifs.map((n) => {
      if (n.seenAt && n.seenBy) {
        return {
          ...n,
          viewCount: 1,
          totalViews: 1,
          viewers: [{
            userId: n.seenBy,
            userName: n.userSeenBy?.name || n.seenBy,
            userRole: n.userSeenBy?.role || 'UNKNOWN',
            empId: n.userSeenBy?.empId || null,
            source: 'LEGACY',
            firstViewedAt: n.seenAt,
            lastViewedAt: n.seenAt,
            viewCount: 1,
          }],
        };
      }
      return { ...n, viewCount: 0, totalViews: 0, viewers: [] };
    });
  }
}

async function fetchUpcomingNotifications(role) {
  if (!['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER'].includes(role)) return [];
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const posToday = await prisma.rawMaterialPO.findMany({
    where: {
      status: { in: ['RECEIVED', 'APPROVED', 'ORDERED'] },
      expectedDelivery: { gte: todayStart, lte: todayEnd },
    },
    include: { supplier: true },
  });

  const poIds = posToday.map((p) => p.id);
  if (poIds.length === 0) return [];
  const existingGrns = await prisma.gRNReceive.findMany({
    where: { poId: { in: poIds } },
    select: { poId: true },
  });
  const grnPoIds = new Set(existingGrns.map((g) => g.poId));
  return posToday
    .filter((p) => !grnPoIds.has(p.id))
    .map((po) => ({
      id: `upcoming-delivery-${po.id}`,
      type: 'UPCOMING_DELIVERY',
      title: 'Upcoming RM Delivery Today',
      message: `Raw material ${po.name} (PO: ${po.referenceNo}) is expected for delivery today.`,
      eventAt: new Date().toISOString(),
      referenceType: 'PO',
      referenceId: po.id,
      senderRole: 'SYSTEM',
      metadata: {
        po_id: po.id,
        po_ref: po.referenceNo,
        rm_id: po.rmId,
        rm_name: po.name,
        qty: po.quantity,
        supplier: po.supplier?.name || 'Unknown',
      },
      recipientRoles: ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER'],
      seenAt: null,
      seenBy: null,
      viewCount: 0,
    }));
}

const getNotifications = async (req, res, next) => {
  try {
    const role = req.user.role;
    const isAdmin = isAdminRole(role);
    const {
      paginated,
      page,
      limit,
      status = 'ALL',
      category = 'ALL',
      type = 'ALL',
      senderRole = 'ALL',
      recipientRole = 'ALL',
      dateFrom = '',
      dateTo = '',
      search = '',
      sortBy = 'eventAt',
      sortOrder = 'desc',
    } = req.query;

    const baseWhere = { recipientRoles: { has: role } };
    const upcomingNotifications = await fetchUpcomingNotifications(role);

    if (paginated === 'true') {
      const pageNum = Math.max(1, parseInt(page, 10) || 1);
      const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 15));
      const cleanSearch = String(search || '').trim();
      const safeSortBy = VALID_SORT_FIELDS.has(sortBy) ? sortBy : 'eventAt';
      const safeSortOrder = String(sortOrder || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

      const and = [baseWhere];
      const fromDt = parseDateBound(dateFrom, false);
      const toDt = parseDateBound(dateTo, true);
      if (fromDt || toDt) {
        const eventAt = {};
        if (fromDt) eventAt.gte = fromDt;
        if (toDt) eventAt.lte = toDt;
        and.push({ eventAt });
      }
      if (status === 'UNREAD') and.push({ seenAt: null });
      if (status === 'READ') and.push({ seenAt: { not: null } });
      if (type && type !== 'ALL') and.push({ type: String(type).trim() });
      if (senderRole && senderRole !== 'ALL') and.push({ senderRole: String(senderRole).trim() });
      if (isAdmin && recipientRole && recipientRole !== 'ALL') {
        and.push({ recipientRoles: { has: String(recipientRole).trim() } });
      }

      const where = { AND: and };
      const orderBy = safeSortBy === 'status'
        ? [{ seenAt: safeSortOrder === 'asc' ? 'asc' : 'desc' }, { eventAt: 'desc' }]
        : [{ [safeSortBy]: safeSortOrder }, { eventAt: 'desc' }];

      const needsMemoryFilter = (category && category !== 'ALL') || Boolean(cleanSearch);
      const include = { userSeenBy: { select: { name: true, role: true } } };

      const nowMs = Date.now();
      const upcomingInDateRange = (!fromDt || nowMs >= fromDt.getTime()) && (!toDt || nowMs <= toDt.getTime());

      if (!needsMemoryFilter) {
        const skip = (pageNum - 1) * limitNum;
        const [notifications, totalDb] = await Promise.all([
          prisma.notification.findMany({ where, orderBy, skip, take: limitNum, include }),
          prisma.notification.count({ where }),
        ]);

        const enriched = filterTargetedNotifications(await enrichNotifications(notifications), req.user);
        const includeUpcoming = pageNum === 1
          && upcomingInDateRange
          && status !== 'READ'
          && (type === 'ALL' || type === 'UPCOMING_DELIVERY')
          && (senderRole === 'ALL' || senderRole === 'SYSTEM')
          && (recipientRole === 'ALL' || ['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER'].includes(recipientRole));

        const combined = [...(includeUpcoming ? upcomingNotifications : []), ...enriched];
        const finalData = isAdmin ? await attachViewSummaries(combined, 5) : combined;
        const total = totalDb + (includeUpcoming ? upcomingNotifications.length : 0);

        return res.status(200).json({
          data: finalData,
          meta: {
            total,
            page: pageNum,
            limit: limitNum,
            totalPages: Math.max(1, Math.ceil(total / limitNum)),
          },
        });
      }

      const candidates = await prisma.notification.findMany({
        where,
        orderBy,
        take: MAX_FUZZY_SCAN,
        include,
      });

      const enrichedAll = filterTargetedNotifications(await enrichNotifications(candidates), req.user);
      const combinedAll = [
        ...(status !== 'READ' && upcomingInDateRange ? upcomingNotifications : []),
        ...enrichedAll,
      ];

      const filtered = combinedAll.filter((n) => {
        if (!matchesCategory(n.type, category)) return false;
        if (type && type !== 'ALL' && n.type !== type) return false;
        if (senderRole && senderRole !== 'ALL' && (n.senderRole || 'SYSTEM') !== senderRole) return false;
        if (isAdmin && recipientRole && recipientRole !== 'ALL' && !(n.recipientRoles || []).includes(recipientRole)) return false;
        if (cleanSearch && !matchesSearch(n, cleanSearch)) return false;
        return true;
      });

      const total = filtered.length;
      const skip = (pageNum - 1) * limitNum;
      const pageSlice = filtered.slice(skip, skip + limitNum);
      const finalData = isAdmin ? await attachViewSummaries(pageSlice, 5) : pageSlice;

      return res.status(200).json({
        data: finalData,
        meta: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.max(1, Math.ceil(total / limitNum)),
        },
      });
    }

    // Legacy non-paginated response (used by NotificationBell.jsx) — kept as array; attaches viewer summaries for MAIN_MASTER
    const notifications = await prisma.notification.findMany({
      where: baseWhere,
      orderBy: { eventAt: 'desc' },
      take: 50,
      include: isAdmin ? { userSeenBy: { select: { name: true, role: true, empId: true } } } : undefined,
    });
    const enriched = filterTargetedNotifications(await enrichNotifications(notifications), req.user);
    const combined = [...upcomingNotifications, ...enriched];
    const finalData = isAdmin ? await attachViewSummaries(combined, 5) : combined;
    return res.status(200).json(finalData);
  } catch (err) {
    return next(err);
  }
};

const getFacets = async (req, res, next) => {
  try {
    const role = req.user.role;
    const isAdmin = isAdminRole(role);
    const baseWhere = { recipientRoles: { has: role } };

    const [typeRows, senderRows, roleRows] = await Promise.all([
      prisma.notification.findMany({ where: baseWhere, distinct: ['type'], select: { type: true }, orderBy: { type: 'asc' }, take: 200 }),
      prisma.notification.findMany({ where: baseWhere, distinct: ['senderRole'], select: { senderRole: true }, orderBy: { senderRole: 'asc' }, take: 50 }),
      isAdmin
        ? prisma.notification.findMany({ where: baseWhere, select: { recipientRoles: true }, take: 500 })
        : Promise.resolve([]),
    ]);

    const recipientSet = new Set();
    for (const r of roleRows) {
      for (const rr of (r.recipientRoles || [])) recipientSet.add(rr);
    }

    res.status(200).json({
      types: typeRows.map((r) => r.type).filter(Boolean).sort(),
      senderRoles: senderRows.map((r) => r.senderRole).filter(Boolean).sort(),
      recipientRoles: Array.from(recipientSet).sort(),
    });
  } catch (err) {
    next(err);
  }
};

const getNotificationViews = async (req, res, next) => {
  try {
    if (!isAdminRole(req.user.role)) {
      return res.status(403).json({ error: 'Only admin (MAIN_MASTER) users can view who saw a notification.' });
    }
    const { id } = req.params;
    if (!id || String(id).startsWith('upcoming-delivery-')) {
      return res.status(404).json({ error: 'View timeline is not available for live reminder items.' });
    }

    const notif = await prisma.notification.findUnique({
      where: { id },
      include: {
        userSender: { select: { id: true, name: true, role: true, empId: true } },
        userSeenBy: { select: { id: true, name: true, role: true, empId: true } },
      },
    });
    if (!notif) return res.status(404).json({ error: 'Notification not found.' });

    let viewRows = [];
    try {
      viewRows = await prisma.$queryRawUnsafe(
        `SELECT nv.id, nv.user_id, nv.source, nv.first_viewed_at, nv.last_viewed_at, nv.view_count,
                u.name AS user_name, u.role AS user_role, u.emp_id AS user_emp_id, u.email AS user_email
         FROM notification_views nv
         LEFT JOIN "User" u ON u.id = nv.user_id
         WHERE nv.notification_id = $1
         ORDER BY nv.first_viewed_at ASC`,
        id
      );
    } catch (_) {
      viewRows = [];
    }

    const views = viewRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name || r.user_id,
      userRole: r.user_role || 'UNKNOWN',
      empId: r.user_emp_id || null,
      email: r.user_email || null,
      source: r.source || 'MARK_READ',
      firstViewedAt: r.first_viewed_at,
      lastViewedAt: r.last_viewed_at,
      viewCount: Number(r.view_count || 1),
    }));

    // Synthesize legacy record if notification_views didn't have it yet
    if (views.length === 0 && notif.seenAt && notif.userSeenBy) {
      views.push({
        id: `legacy-${notif.id}`,
        userId: notif.userSeenBy.id,
        userName: notif.userSeenBy.name,
        userRole: notif.userSeenBy.role,
        empId: notif.userSeenBy.empId || null,
        email: null,
        source: 'LEGACY',
        firstViewedAt: notif.seenAt,
        lastViewedAt: notif.seenAt,
        viewCount: 1,
      });
    }

    return res.status(200).json({
      notification: {
        id: notif.id,
        type: notif.type,
        message: notif.message,
        eventAt: notif.eventAt,
        createdAt: notif.createdAt,
        recipientRoles: notif.recipientRoles || [],
        senderRole: notif.senderRole,
        senderName: notif.userSender?.name || notif.senderRole,
        referenceType: notif.referenceType,
        referenceId: notif.referenceId,
        seenAt: notif.seenAt,
      },
      summary: {
        uniqueViewers: views.length,
        totalViews: views.reduce((acc, v) => acc + v.viewCount, 0),
        firstSeenAt: views.length ? views[0].firstViewedAt : null,
        lastSeenAt: views.length
          ? views.reduce((latest, v) => (new Date(v.lastViewedAt) > new Date(latest) ? v.lastViewedAt : latest), views[0].lastViewedAt)
          : null,
      },
      views,
    });
  } catch (err) {
    return next(err);
  }
};

const markAllAsSeen = async (req, res, next) => {
  try {
    const role = req.user.role;
    const userId = req.user.id;
    await notificationService.markAllAsSeen(role, userId);
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
};

const getAuditLogs = async (req, res, next) => {
  try {
    if (!isAdminRole(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const notifications = await prisma.notification.findMany({
      include: {
        userSeenBy: { select: { name: true, role: true, empId: true } },
      },
      orderBy: { eventAt: 'desc' },
    });
    const withViews = await attachViewSummaries(notifications, 10);
    res.status(200).json(withViews);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  connectSSE,
  markAsSeen,
  markAllAsSeen,
  getNotifications,
  getFacets,
  getNotificationViews,
  getAuditLogs,
};
