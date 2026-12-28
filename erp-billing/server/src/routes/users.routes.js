const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const {
  addDaysUTC,
  diffDaysUTC,
  formatDateISO,
  formatDateISTISO,
  getCycleMonths,
  getEffectiveUserStatus,
  isUserEffectivelyActive,
  startOfDayIST,
  startOfDayUTC,
} = require('../lib/dates');
const { evaluateLicense } = require('../lib/licenseEngine');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const dateStrRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalOverrideSchema = z.object({
  overridePriceRupees: z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      if (v === null || v === '') return null;
      const num = Number(v);
      return Number.isFinite(num) ? num : NaN;
    })
    .refine((v) => v === undefined || v === null || (!Number.isNaN(v) && v >= 0 && v <= 1000000), {
      message: 'Manual price must be blank (role price) or a non-negative amount',
    }),
  overridePricePaise: z.union([z.number().int().min(0), z.null()]).optional(),
});

const accessInputSchema = z
  .object({
    erpInstanceId: z.string().min(1, 'ERP instance is required'),
    roleId: z.string().min(1, 'Role is required'),
    externalUserId: z.string().trim().min(1, 'User ID inside the ERP is required').max(120),
    isActive: z.boolean().optional().default(true),
  })
  .merge(optionalOverrideSchema);

const optionalInactiveFromSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null || v.trim() === '') return null;
    return v.trim();
  })
  .refine((v) => v === undefined || v === null || dateStrRegex.test(v), {
    message: 'Inactive-from date must be YYYY-MM-DD (India time)',
  });

const createUserSchema = z.object({
  customerId: z.string().min(1, 'Company is required'),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(40).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  inactiveFrom: optionalInactiveFromSchema,
  notes: z.string().trim().max(500).optional().nullable(),
  accesses: z.array(accessInputSchema).optional().default([]),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(40).optional().nullable(),
  inactiveFrom: optionalInactiveFromSchema,
  notes: z.string().trim().max(500).optional().nullable(),
});

const userStatusSchema = z.object({
  isActive: z.boolean().optional(),
  inactiveFrom: optionalInactiveFromSchema,
});

const updateAccessSchema = z
  .object({
    roleId: z.string().min(1).optional(),
    externalUserId: z.string().trim().min(1).max(120).optional(),
    isActive: z.boolean().optional(),
  })
  .merge(optionalOverrideSchema);

const userInclude = {
  customer: {
    select: {
      id: true,
      code: true,
      name: true,
      email: true,
      status: true,
      userLimit: true,
      billingMethod: true,
      billingCycle: true,
      customBillingMonths: true,
      graceDays: true,
      startDate: true,
      nextBillingDate: true,
      paidThroughDate: true,
    },
  },
  userAccesses: {
    include: {
      erpInstance: { select: { id: true, code: true, name: true, status: true, industry: { select: { name: true } } } },
      role: { select: { id: true, code: true, name: true, monthlyPricePaise: true, isActive: true } },
    },
    orderBy: { erpInstance: { name: 'asc' } },
  },
};

function computeUserMonthlyAndCycleCharge(user, serializedAccesses) {
  const effectiveStatus = getEffectiveUserStatus(user);
  if (effectiveStatus === 'INACTIVE') {
    return { monthlyChargePaise: 0, cycleChargePaise: 0 };
  }
  const activeAccesses = (serializedAccesses || []).filter((a) => a.isActive);
  if (activeAccesses.length === 0) return { monthlyChargePaise: 0, cycleChargePaise: 0 };

  const method = user.customer?.billingMethod || 'GLOBAL';
  let monthlyPaise = 0;
  if (method === 'COMPANY_WISE') {
    monthlyPaise = 0;
  } else if (method === 'PER_ERP' || method === 'ROLE_WISE') {
    monthlyPaise = activeAccesses.reduce((s, a) => s + Number(a.effectivePricePaise || 0), 0);
  } else {
    monthlyPaise = Math.max(...activeAccesses.map((a) => Number(a.effectivePricePaise || 0)));
  }
  const months = Math.max(1, getCycleMonths(user.customer?.billingCycle || 'MONTHLY', user.customer?.customBillingMonths || 1));
  return {
    monthlyChargePaise: monthlyPaise,
    cycleChargePaise: monthlyPaise * months,
  };
}

function inspectInvoiceForUser(inv, userId) {
  const snap = inv.priceSnapshot && typeof inv.priceSnapshot === 'object' ? inv.priceSnapshot : {};
  const userLines = Array.isArray(snap.userLines) ? snap.userLines : [];
  const skippedUsers = Array.isArray(snap.skippedUsers) ? snap.skippedUsers : [];
  const matchedLines = userLines.filter((l) => l.userId === userId);
  const skipped = skippedUsers.find((s) => s.userId === userId) || null;
  if (matchedLines.length > 0) {
    return {
      includedUser: true,
      userChargePaise: matchedLines.reduce((s, l) => s + Number(l.periodPricePaise || 0), 0),
      userMonthlyPaise: matchedLines.reduce((s, l) => s + Number(l.monthlyPricePaise || 0), 0),
      userRoleCharged: matchedLines.map((l) => l.chargedRoleName).filter(Boolean).join(', ') || null,
      skippedReason: null,
    };
  }
  return {
    includedUser: false,
    userChargePaise: 0,
    userMonthlyPaise: 0,
    userRoleCharged: null,
    skippedReason: skipped?.reason || null,
  };
}

function computeUserBillingSummary(serializedUser, customerInvoices = [], now = new Date()) {
  const customer = serializedUser.customer || {};
  const today = startOfDayUTC(now);
  const graceDays = Number(customer.graceDays ?? 7);
  const nonVoid = customerInvoices.filter((inv) => inv.status !== 'VOID');

  const annotatedInvoices = nonVoid.map((inv) => ({
    inv,
    userInfo: inspectInvoiceForUser(inv, serializedUser.id),
  }));

  // Prefer PAID invoices that specifically included the user; fall back to company PAID invoices
  const paidUserScoped = annotatedInvoices
    .filter((x) => x.inv.status === 'PAID' && x.userInfo.includedUser)
    .sort((a, b) => new Date(b.inv.periodEnd) - new Date(a.inv.periodEnd));
  const paidCompany = annotatedInvoices
    .filter((x) => x.inv.status === 'PAID')
    .sort((a, b) => new Date(b.inv.periodEnd) - new Date(a.inv.periodEnd));
  const lastPaidEntry = paidUserScoped[0] || paidCompany[0] || null;

  let paidThroughDate = customer.paidThroughDate ? startOfDayUTC(customer.paidThroughDate) : null;
  for (const x of paidCompany) {
    const end = startOfDayUTC(x.inv.periodEnd);
    if (!paidThroughDate || end.getTime() > paidThroughDate.getTime()) {
      paidThroughDate = end;
    }
  }

  const openInvoices = annotatedInvoices
    .filter((x) => x.inv.status === 'UNPAID' || x.inv.status === 'PARTIAL')
    .sort((a, b) => new Date(a.inv.dueDate) - new Date(b.inv.dueDate));
  const oldestOpen = openInvoices[0] || null;

  const nextRenewalDate = customer.nextBillingDate ? formatDateISO(customer.nextBillingDate) : null;
  const daysUntilRenewal = customer.nextBillingDate ? diffDaysUTC(customer.nextBillingDate, today) : null;

  // Evaluate exact deactivation trigger & date
  let deactivation = {
    date: null,
    daysRemaining: null,
    source: 'ACTIVE_NO_EXPIRY',
    label: 'Active',
    detail: 'No deactivation date scheduled.',
    tone: 'green',
  };

  if (serializedUser.effectiveStatus === 'INACTIVE') {
    deactivation = {
      date: serializedUser.inactiveFromDate || null,
      daysRemaining: 0,
      source: 'USER_INACTIVE',
      label: 'Deactivated now',
      detail: serializedUser.isActive
        ? `Scheduled inactive-from date (${serializedUser.inactiveFromDate} IST) has been reached.`
        : 'User account is manually deactivated.',
      tone: 'red',
    };
  } else if (customer.status !== 'ACTIVE') {
    deactivation = {
      date: null,
      daysRemaining: 0,
      source: 'COMPANY_SUSPENDED',
      label: 'Blocked now (Company suspended)',
      detail: `${customer.name} is suspended — all ERP access is blocked.`,
      tone: 'red',
    };
  } else {
    const candidates = [];
    if (serializedUser.inactiveFromDate) {
      const schedDays = diffDaysUTC(serializedUser.inactiveFromDate, today);
      candidates.push({
        date: serializedUser.inactiveFromDate,
        daysRemaining: schedDays,
        source: 'SCHEDULED_INACTIVE',
        label: `Scheduled on ${serializedUser.inactiveFromDate}`,
        detail: `Admin scheduled deactivation at 00:00 IST (${schedDays} day${Math.abs(schedDays) === 1 ? '' : 's'} left).`,
        tone: 'amber',
      });
    }
    if (oldestOpen) {
      const graceEnd = addDaysUTC(oldestOpen.inv.dueDate, graceDays);
      const blockDate = addDaysUTC(graceEnd, 1);
      const daysLeft = diffDaysUTC(blockDate, today);
      candidates.push({
        date: formatDateISO(blockDate),
        daysRemaining: daysLeft,
        source: 'INVOICE_OVERDUE_GRACE',
        label: daysLeft <= 0 ? 'Deactivates / blocked now (overdue)' : `If unpaid: ${formatDateISO(blockDate)}`,
        detail: `${oldestOpen.inv.invoiceNumber} is due ${formatDateISO(oldestOpen.inv.dueDate)} (+${graceDays}d grace through ${formatDateISO(graceEnd)}).`,
        tone: daysLeft <= 7 ? 'red' : 'amber',
      });
    } else if (paidThroughDate) {
      const graceEnd = addDaysUTC(paidThroughDate, graceDays);
      const blockDate = addDaysUTC(graceEnd, 1);
      const daysLeft = diffDaysUTC(blockDate, today);
      candidates.push({
        date: formatDateISO(blockDate),
        daysRemaining: daysLeft,
        source: 'SUBSCRIPTION_EXPIRY_GRACE',
        label: daysLeft <= 0 ? 'Expired past grace' : `If unrenewed: ${formatDateISO(blockDate)}`,
        detail: `Paid through ${formatDateISO(paidThroughDate)} (+${graceDays}d grace through ${formatDateISO(graceEnd)}).`,
        tone: daysLeft <= 7 ? 'red' : 'blue',
      });
    } else if (customer.startDate) {
      const graceEnd = addDaysUTC(customer.startDate, graceDays);
      const blockDate = addDaysUTC(graceEnd, 1);
      const daysLeft = diffDaysUTC(blockDate, today);
      candidates.push({
        date: formatDateISO(blockDate),
        daysRemaining: daysLeft,
        source: 'NOT_BILLED_GRACE',
        label: daysLeft <= 0 ? 'Action required (unbilled)' : `Needs invoice by ${formatDateISO(graceEnd)}`,
        detail: `Initial grace window ends ${formatDateISO(graceEnd)} (${graceDays}d from start date).`,
        tone: daysLeft <= 3 ? 'red' : 'amber',
      });
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => a.date.localeCompare(b.date));
      deactivation = candidates[0];
    }
  }

  const latestPayment = lastPaidEntry?.inv?.payments?.[0] || null;
  const charges = computeUserMonthlyAndCycleCharge(serializedUser, serializedUser.userAccesses);

  const primaryAccess = (serializedUser.userAccesses || []).find((a) => a.isActive) || serializedUser.userAccesses?.[0] || null;
  const licenseCheck = primaryAccess
    ? evaluateLicense({
        erpInstance: primaryAccess.erpInstance,
        userAccess: {
          ...primaryAccess,
          user: {
            id: serializedUser.id,
            fullName: serializedUser.fullName,
            isActive: serializedUser.isActive,
            inactiveFrom: serializedUser.inactiveFrom,
            customer,
          },
        },
        invoices: customerInvoices,
        now,
      })
    : { allowed: false, reason: 'NO_ACCESS', message: 'No ERP access assigned.' };

  return {
    monthlyChargePaise: charges.monthlyChargePaise,
    cycleChargePaise: charges.cycleChargePaise,
    paidThroughDate: paidThroughDate ? formatDateISO(paidThroughDate) : null,
    nextRenewalDate,
    daysUntilRenewal,
    graceDays,
    openInvoicesCount: openInvoices.length,
    lastPaidInvoice: lastPaidEntry
      ? {
          id: lastPaidEntry.inv.id,
          invoiceNumber: lastPaidEntry.inv.invoiceNumber,
          periodStart: formatDateISO(lastPaidEntry.inv.periodStart),
          periodEnd: formatDateISO(lastPaidEntry.inv.periodEnd),
          totalPaise: lastPaidEntry.inv.totalPaise,
          paidPaise: lastPaidEntry.inv.paidPaise,
          userSharePaise: lastPaidEntry.userInfo.userChargePaise,
          includedUser: lastPaidEntry.userInfo.includedUser,
          paymentDate: latestPayment ? formatDateISO(latestPayment.paymentDate) : null,
          paymentMethod: latestPayment?.method || null,
          referenceNo: latestPayment?.referenceNo || null,
        }
      : null,
    oldestOpenInvoice: oldestOpen
      ? {
          id: oldestOpen.inv.id,
          invoiceNumber: oldestOpen.inv.invoiceNumber,
          periodStart: formatDateISO(oldestOpen.inv.periodStart),
          periodEnd: formatDateISO(oldestOpen.inv.periodEnd),
          dueDate: formatDateISO(oldestOpen.inv.dueDate),
          graceEndDate: formatDateISO(addDaysUTC(oldestOpen.inv.dueDate, graceDays)),
          balancePaise: Math.max(0, oldestOpen.inv.totalPaise - oldestOpen.inv.paidPaise),
          userSharePaise: oldestOpen.userInfo.userChargePaise,
          includedUser: oldestOpen.userInfo.includedUser,
        }
      : null,
    deactivation,
    licenseCheck: {
      allowed: licenseCheck.allowed,
      reason: licenseCheck.reason,
      message: licenseCheck.message,
    },
  };
}

function resolveOverridePaise(data, existingValue = null) {
  if (data.overridePricePaise !== undefined) return data.overridePricePaise;
  if (data.overridePriceRupees !== undefined) {
    return data.overridePriceRupees === null ? null : rupeesToPaise(data.overridePriceRupees);
  }
  return existingValue;
}

function serializeUser(u, now = new Date()) {
  const effectiveStatus = getEffectiveUserStatus(u, now);
  return {
    ...u,
    effectiveStatus,
    inactiveFromDate: u.inactiveFrom ? formatDateISTISO(u.inactiveFrom) : null,
    userAccesses: (u.userAccesses || []).map((a) => ({
      ...a,
      effectivePricePaise:
        a.overridePricePaise !== null && a.overridePricePaise !== undefined
          ? a.overridePricePaise
          : a.role?.monthlyPricePaise ?? 0,
    })),
  };
}

function assertUniqueAccessInputs(accesses) {
  const seenErps = new Set();
  for (const a of accesses) {
    if (seenErps.has(a.erpInstanceId)) {
      const err = new Error('A user cannot be assigned twice to the same ERP. Edit the existing access instead.');
      err.status = 400;
      throw err;
    }
    seenErps.add(a.erpInstanceId);
  }
}

async function countEffectiveActiveUsers(tx, customerId, now = new Date(), excludeUserId = null) {
  const rows = await tx.user.findMany({
    where: { customerId, isActive: true, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
    select: { id: true, isActive: true, inactiveFrom: true },
  });
  return rows.filter((r) => isUserEffectivelyActive(r, now)).length;
}

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const erpInstanceId = req.query.erpInstanceId ? String(req.query.erpInstanceId) : undefined;
    const roleId = req.query.roleId ? String(req.query.roleId) : undefined;
    const statusFilter = String(req.query.status || '').toLowerCase();

    const where = {
      ...(customerId ? { customerId } : {}),
      ...(erpInstanceId || roleId
        ? {
            userAccesses: {
              some: {
                ...(erpInstanceId ? { erpInstanceId } : {}),
                ...(roleId ? { roleId } : {}),
              },
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
              { userAccesses: { some: { externalUserId: { contains: search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const rawUsers = await prisma.user.findMany({
      where,
      include: userInclude,
      orderBy: [{ customer: { name: 'asc' } }, { fullName: 'asc' }],
    });

    const now = new Date();
    const customerIds = [...new Set(rawUsers.map((u) => u.customerId))];
    const companyInvoices = customerIds.length
      ? await prisma.invoice.findMany({
          where: { customerId: { in: customerIds }, status: { not: 'VOID' } },
          include: {
            payments: {
              orderBy: { paymentDate: 'desc' },
              select: { id: true, amountPaise: true, method: true, referenceNo: true, paymentDate: true },
            },
          },
          orderBy: { periodEnd: 'desc' },
        })
      : [];
    const invoicesByCustomer = new Map();
    for (const inv of companyInvoices) {
      const arr = invoicesByCustomer.get(inv.customerId) || [];
      arr.push(inv);
      invoicesByCustomer.set(inv.customerId, arr);
    }

    let users = rawUsers.map((u) => {
      const serialized = serializeUser(u, now);
      return {
        ...serialized,
        billingSummary: computeUserBillingSummary(serialized, invoicesByCustomer.get(u.customerId) || [], now),
      };
    });
    if (statusFilter === 'active') users = users.filter((u) => u.effectiveStatus === 'ACTIVE');
    else if (statusFilter === 'scheduled') users = users.filter((u) => u.effectiveStatus === 'SCHEDULED');
    else if (statusFilter === 'inactive') users = users.filter((u) => u.effectiveStatus === 'INACTIVE');

    return res.json({ users });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({ user: serializeUser(user) });
  } catch (err) {
    return next(err);
  }
});

// Full user-wise invoice history, paid/renewal/deactivation dates, and timeline
router.get('/:id/details', async (req, res, next) => {
  try {
    const now = new Date();
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const serialized = serializeUser(user, now);
    const accessIds = (user.userAccesses || []).map((a) => a.id);

    const [customerInvoices, auditLogs] = await Promise.all([
      prisma.invoice.findMany({
        where: { customerId: user.customerId },
        include: {
          payments: {
            orderBy: { paymentDate: 'desc' },
            select: { id: true, amountPaise: true, method: true, referenceNo: true, paymentDate: true, notes: true },
          },
        },
        orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.auditLog.findMany({
        where: {
          OR: [
            { entityType: 'User', entityId: user.id },
            ...(accessIds.length ? [{ entityType: 'UserAccess', entityId: { in: accessIds } }] : []),
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 60,
        select: {
          id: true,
          adminUsername: true,
          action: true,
          entityType: true,
          entityId: true,
          details: true,
          createdAt: true,
        },
      }),
    ]);

    const summary = computeUserBillingSummary(serialized, customerInvoices, now);

    const invoices = customerInvoices.map((inv) => {
      const userInfo = inspectInvoiceForUser(inv, user.id);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        status: inv.status,
        billingCycle: inv.billingCycle,
        billingMethod: inv.billingMethod,
        periodStart: formatDateISO(inv.periodStart),
        periodEnd: formatDateISO(inv.periodEnd),
        issueDate: formatDateISO(inv.issueDate),
        dueDate: formatDateISO(inv.dueDate),
        totalPaise: inv.totalPaise,
        paidPaise: inv.paidPaise,
        balancePaise: inv.status === 'VOID' ? 0 : Math.max(0, inv.totalPaise - inv.paidPaise),
        voidReason: inv.voidReason,
        includedUser: userInfo.includedUser,
        userChargePaise: userInfo.userChargePaise,
        userMonthlyPaise: userInfo.userMonthlyPaise,
        userRoleCharged: userInfo.userRoleCharged,
        skippedReason: userInfo.skippedReason,
        payments: inv.payments.map((p) => ({
          id: p.id,
          amountPaise: p.amountPaise,
          method: p.method,
          referenceNo: p.referenceNo,
          paymentDate: formatDateISO(p.paymentDate),
          notes: p.notes,
        })),
      };
    });

    // Build chronological timeline (past/current events + upcoming renewal/deactivation milestones)
    const timeline = [];
    const todayIso = formatDateISO(now);

    timeline.push({
      id: `user-created-${user.id}`,
      type: 'ACCOUNT_CREATED',
      tone: 'blue',
      isFuture: false,
      date: user.createdAt,
      title: 'Central user account created',
      description: `${user.fullName} added under ${user.customer?.name || 'company'}.`,
    });

    for (const a of user.userAccesses || []) {
      timeline.push({
        id: `access-${a.id}`,
        type: 'ACCESS_ASSIGNED',
        tone: a.isActive ? 'indigo' : 'slate',
        isFuture: false,
        date: a.createdAt,
        title: `${a.erpInstance?.name || 'ERP'} access assigned`,
        description: `Role: ${a.role?.name || '-'} • External ID: ${a.externalUserId}${a.overridePricePaise !== null && a.overridePricePaise !== undefined ? ` • Manual rate: ₹${(a.overridePricePaise / 100).toFixed(2)}/mo` : ''}`,
      });
    }

    for (const inv of invoices) {
      if (!inv.includedUser && !inv.skippedReason) continue;
      timeline.push({
        id: `inv-${inv.id}`,
        type: inv.includedUser ? 'INVOICE_GENERATED' : 'INVOICE_SKIPPED',
        tone: inv.status === 'VOID' ? 'slate' : inv.status === 'PAID' ? 'green' : inv.includedUser ? 'amber' : 'slate',
        isFuture: false,
        date: `${inv.issueDate}T00:00:00.000Z`,
        title: inv.includedUser
          ? `Invoice ${inv.invoiceNumber} (${inv.status})`
          : `Excluded from ${inv.invoiceNumber}`,
        description: inv.includedUser
          ? `${inv.periodStart} to ${inv.periodEnd} • User share: ₹${(inv.userChargePaise / 100).toFixed(2)} (${inv.userRoleCharged || '—'}) • Due ${inv.dueDate}`
          : `Reason: ${inv.skippedReason || 'Not billable'}`,
        meta: { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, status: inv.status },
      });

      if (inv.includedUser) {
        for (const p of inv.payments) {
          timeline.push({
            id: `pay-${p.id}`,
            type: 'PAYMENT_RECEIVED',
            tone: 'green',
            isFuture: false,
            date: `${p.paymentDate}T00:00:00.000Z`,
            title: `Payment received (${inv.invoiceNumber})`,
            description: `₹${(p.amountPaise / 100).toFixed(2)} via ${p.method}${p.referenceNo ? ` • Ref: ${p.referenceNo}` : ''}`,
          });
        }
      }
    }

    for (const log of auditLogs) {
      // Avoid duplicating the creation event
      if (log.action === 'USER_CREATED' || log.action === 'USER_ACCESS_ADDED') continue;
      const d = log.details && typeof log.details === 'object' ? log.details : {};
      let desc = log.adminUsername ? `By ${log.adminUsername}` : 'System';
      if (log.action === 'USER_ACCESS_UPDATED' && d.previousRole && d.newRole) {
        desc += ` • ${d.previousRole} → ${d.newRole}${d.isActive === false ? ' (disabled)' : ''}`;
      } else if (d.inactiveFrom) {
        desc += ` • Inactive from ${d.inactiveFrom} (IST)`;
      }
      timeline.push({
        id: `audit-${log.id}`,
        type: 'AUDIT_EVENT',
        tone: log.action.includes('DEACTIVAT') || log.action.includes('REMOVED') || log.action.includes('SCHEDULED')
          ? 'red'
          : log.action.includes('ACTIVAT') || log.action.includes('CLEARED')
          ? 'green'
          : 'slate',
        isFuture: false,
        date: log.createdAt,
        title: log.action.replace(/_/g, ' '),
        description: desc,
      });
    }

    // Upcoming future milestones
    if (summary.nextRenewalDate && summary.nextRenewalDate >= todayIso && user.customer?.status === 'ACTIVE') {
      timeline.push({
        id: 'future-renewal',
        type: 'NEXT_RENEWAL',
        tone: 'blue',
        isFuture: true,
        date: `${summary.nextRenewalDate}T00:00:00.000Z`,
        title: 'Next renewal date',
        description: `Company renewal cycle (${user.customer.billingCycle}) — est. ₹${(summary.cycleChargePaise / 100).toFixed(2)} for this user.`,
      });
    }
    if (serialized.inactiveFromDate && serialized.effectiveStatus === 'SCHEDULED') {
      timeline.push({
        id: 'future-scheduled-inactive',
        type: 'SCHEDULED_DEACTIVATION',
        tone: 'amber',
        isFuture: true,
        date: `${serialized.inactiveFromDate}T00:00:00.000Z`,
        title: 'Scheduled deactivation (IST)',
        description: 'Account automatically loses ERP access at 00:00 IST on this date.',
      });
    }
    if (summary.deactivation?.date && summary.deactivation.source !== 'USER_INACTIVE' && summary.deactivation.source !== 'SCHEDULED_INACTIVE') {
      timeline.push({
        id: 'future-auto-deactivate',
        type: 'AUTO_DEACTIVATION',
        tone: 'red',
        isFuture: true,
        date: `${summary.deactivation.date}T00:00:00.000Z`,
        title: summary.deactivation.source === 'INVOICE_OVERDUE_GRACE' ? 'Auto-deactivates if unpaid' : 'Expires if not renewed',
        description: summary.deactivation.detail,
      });
    }

    timeline.sort((a, b) => new Date(b.date) - new Date(a.date));

    return res.json({
      user: serialized,
      summary,
      invoices,
      timeline,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(createUserSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    assertUniqueAccessInputs(data.accesses);

    const inactiveFromDate =
      data.inactiveFrom === undefined || data.inactiveFrom === null
        ? null
        : startOfDayIST(data.inactiveFrom);

    const now = new Date();
    const candidateActive = isUserEffectivelyActive({ isActive: data.isActive, inactiveFrom: inactiveFromDate }, now);

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: data.customerId } });
      if (!customer) {
        const err = new Error('Company not found');
        err.status = 404;
        throw err;
      }

      if (data.email) {
        const dupEmail = await tx.user.findFirst({
          where: {
            customerId: customer.id,
            email: { equals: data.email, mode: 'insensitive' },
          },
          select: { id: true, fullName: true },
        });
        if (dupEmail) {
          const err = new Error(
            `Duplicate user: "${dupEmail.fullName}" already uses ${data.email} in ${customer.name}.`
          );
          err.status = 409;
          throw err;
        }
      }

      if (candidateActive) {
        const activeCount = await countEffectiveActiveUsers(tx, customer.id, now);
        if (activeCount >= customer.userLimit) {
          const err = new Error(
            `User limit reached for ${customer.name} (${activeCount}/${customer.userLimit} active users). Increase the company user limit or deactivate an existing user.`
          );
          err.status = 400;
          err.code = 'USER_LIMIT_REACHED';
          throw err;
        }
      }

      const user = await tx.user.create({
        data: {
          customerId: customer.id,
          fullName: data.fullName,
          email: data.email || null,
          phone: data.phone || null,
          isActive: data.isActive,
          inactiveFrom: inactiveFromDate,
          notes: data.notes || null,
          userAccesses: {
            create: data.accesses.map((a) => ({
              erpInstanceId: a.erpInstanceId,
              roleId: a.roleId,
              externalUserId: a.externalUserId,
              overridePricePaise: resolveOverridePaise(a, null),
              isActive: a.isActive ?? true,
            })),
          },
        },
        include: userInclude,
      });

      await logAudit({
        req,
        action: 'USER_CREATED',
        entityType: 'User',
        entityId: user.id,
        details: {
          fullName: user.fullName,
          customerName: customer.name,
          inactiveFrom: data.inactiveFrom || null,
          accessCount: user.userAccesses.length,
        },
        tx,
      });

      return serializeUser(user, now);
    });

    return res.status(201).json({ user: created });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'That external ERP user ID is already assigned to another user in the same ERP.',
      });
    }
    return next(err);
  }
});

router.put('/:id', validate(updateUserSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id: req.params.id }, include: { customer: true } });
      if (!existing) {
        const err = new Error('User not found');
        err.status = 404;
        throw err;
      }

      const nextInactiveFrom =
        data.inactiveFrom === undefined
          ? existing.inactiveFrom
          : data.inactiveFrom === null
          ? null
          : startOfDayIST(data.inactiveFrom);

      const wasActive = isUserEffectivelyActive(existing, now);
      const willBeActive = isUserEffectivelyActive({ isActive: existing.isActive, inactiveFrom: nextInactiveFrom }, now);

      if (!wasActive && willBeActive) {
        const activeCount = await countEffectiveActiveUsers(tx, existing.customerId, now, existing.id);
        if (activeCount >= existing.customer.userLimit) {
          const err = new Error(
            `Cannot reactivate ${existing.fullName}: ${existing.customer.name} has reached its ${existing.customer.userLimit}-user limit.`
          );
          err.status = 400;
          err.code = 'USER_LIMIT_REACHED';
          throw err;
        }
      }

      const user = await tx.user.update({
        where: { id: existing.id },
        data: {
          ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
          ...(data.email !== undefined ? { email: data.email || null } : {}),
          ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
          ...(data.inactiveFrom !== undefined ? { inactiveFrom: nextInactiveFrom } : {}),
          ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        },
        include: userInclude,
      });

      const prevDate = existing.inactiveFrom ? formatDateISTISO(existing.inactiveFrom) : null;
      const nextDate = nextInactiveFrom ? formatDateISTISO(nextInactiveFrom) : null;
      const action =
        prevDate !== nextDate
          ? nextDate
            ? 'USER_INACTIVE_SCHEDULED'
            : 'USER_SCHEDULE_CLEARED'
          : 'USER_UPDATED';

      await logAudit({
        req,
        action,
        entityType: 'User',
        entityId: user.id,
        details: { fullName: user.fullName, previousInactiveFrom: prevDate, inactiveFrom: nextDate },
        tx,
      });

      return serializeUser(user, now);
    });

    return res.json({ user: updated });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', validate(userStatusSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id: req.params.id },
        include: { customer: true },
      });
      if (!existing) {
        const err = new Error('User not found');
        err.status = 404;
        throw err;
      }

      const nextIsActive = data.isActive !== undefined ? data.isActive : existing.isActive;
      const nextInactiveFrom =
        data.inactiveFrom === undefined
          ? data.isActive === true
            ? null // explicit Activate clears any past/future inactiveFrom schedule
            : existing.inactiveFrom
          : data.inactiveFrom === null
          ? null
          : startOfDayIST(data.inactiveFrom);

      const wasActive = isUserEffectivelyActive(existing, now);
      const willBeActive = isUserEffectivelyActive({ isActive: nextIsActive, inactiveFrom: nextInactiveFrom }, now);

      if (!wasActive && willBeActive) {
        const activeCount = await countEffectiveActiveUsers(tx, existing.customerId, now, existing.id);
        if (activeCount >= existing.customer.userLimit) {
          const err = new Error(
            `Cannot activate ${existing.fullName}: ${existing.customer.name} has reached its ${existing.customer.userLimit}-user limit.`
          );
          err.status = 400;
          err.code = 'USER_LIMIT_REACHED';
          throw err;
        }
      }

      const user = await tx.user.update({
        where: { id: existing.id },
        data: { isActive: nextIsActive, inactiveFrom: nextInactiveFrom },
        include: userInclude,
      });

      const action =
        data.inactiveFrom !== undefined && data.isActive === undefined
          ? nextInactiveFrom
            ? 'USER_INACTIVE_SCHEDULED'
            : 'USER_SCHEDULE_CLEARED'
          : willBeActive
          ? 'USER_ACTIVATED'
          : 'USER_DEACTIVATED';

      await logAudit({
        req,
        action,
        entityType: 'User',
        entityId: user.id,
        details: {
          fullName: user.fullName,
          customerName: existing.customer.name,
          isActive: nextIsActive,
          inactiveFrom: nextInactiveFrom ? formatDateISTISO(nextInactiveFrom) : null,
        },
        tx,
      });

      return serializeUser(user, now);
    });

    return res.json({ user: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/access', validate(accessInputSchema), async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const data = req.validated.body;
    const overridePricePaise = resolveOverridePaise(data, null);

    const access = await prisma.userAccess.create({
      data: {
        userId: user.id,
        erpInstanceId: data.erpInstanceId,
        roleId: data.roleId,
        externalUserId: data.externalUserId,
        overridePricePaise,
        isActive: data.isActive ?? true,
      },
      include: { erpInstance: true, role: true },
    });

    await logAudit({
      req,
      action: 'USER_ACCESS_ADDED',
      entityType: 'UserAccess',
      entityId: access.id,
      details: {
        userId: user.id,
        fullName: user.fullName,
        erpName: access.erpInstance.name,
        roleName: access.role.name,
        externalUserId: access.externalUserId,
        overridePricePaise,
      },
    });

    const refreshed = await prisma.user.findUnique({ where: { id: user.id }, include: userInclude });
    return res.status(201).json({ user: serializeUser(refreshed), access });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'This user already has access to that ERP, or the external ERP user ID is already taken.',
      });
    }
    return next(err);
  }
});

router.put('/:id/access/:accessId', validate(updateAccessSchema), async (req, res, next) => {
  try {
    const existing = await prisma.userAccess.findFirst({
      where: { id: req.params.accessId, userId: req.params.id },
      include: { user: true, erpInstance: true, role: true },
    });
    if (!existing) return res.status(404).json({ error: 'ERP access assignment not found' });

    const data = req.validated.body;
    const nextOverride = resolveOverridePaise(data, existing.overridePricePaise);

    const updated = await prisma.userAccess.update({
      where: { id: existing.id },
      data: {
        ...(data.roleId !== undefined ? { roleId: data.roleId } : {}),
        ...(data.externalUserId !== undefined ? { externalUserId: data.externalUserId } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(data.overridePricePaise !== undefined || data.overridePriceRupees !== undefined
          ? { overridePricePaise: nextOverride }
          : {}),
      },
      include: { erpInstance: true, role: true },
    });

    await logAudit({
      req,
      action: 'USER_ACCESS_UPDATED',
      entityType: 'UserAccess',
      entityId: updated.id,
      details: {
        fullName: existing.user.fullName,
        erpName: updated.erpInstance.name,
        previousRole: existing.role.name,
        newRole: updated.role.name,
        previousOverridePricePaise: existing.overridePricePaise,
        overridePricePaise: updated.overridePricePaise,
        externalUserId: updated.externalUserId,
        isActive: updated.isActive,
      },
    });

    const refreshed = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    return res.json({ user: serializeUser(refreshed), access: updated });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'That external ERP user ID is already assigned in this ERP.',
      });
    }
    return next(err);
  }
});

router.delete('/:id/access/:accessId', async (req, res, next) => {
  try {
    const existing = await prisma.userAccess.findFirst({
      where: { id: req.params.accessId, userId: req.params.id },
      include: { user: true, erpInstance: true, role: true },
    });
    if (!existing) return res.status(404).json({ error: 'ERP access assignment not found' });

    await prisma.userAccess.delete({ where: { id: existing.id } });

    await logAudit({
      req,
      action: 'USER_ACCESS_REMOVED',
      entityType: 'UserAccess',
      entityId: existing.id,
      details: {
        fullName: existing.user.fullName,
        erpName: existing.erpInstance.name,
        roleName: existing.role.name,
        externalUserId: existing.externalUserId,
      },
    });

    const refreshed = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    return res.json({ user: serializeUser(refreshed) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
