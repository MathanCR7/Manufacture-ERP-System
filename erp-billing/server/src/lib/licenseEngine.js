const {
  addDaysUTC,
  diffDaysUTC,
  formatDateISO,
  formatDateISTISO,
  getEffectiveUserStatus,
  startOfDayUTC,
} = require('./dates');

/**
 * Pure license & access-blocking evaluator for POST /api/license/check.
 *
 * Reason codes:
 * - INVALID_API_KEY (401 in route)
 * - ERP_INACTIVE
 * - NO_ACCESS (missing assignment for externalUserId)
 * - USER_INACTIVE (disabled access, deactivated user, or scheduled inactiveFrom reached in IST)
 * - SUSPENDED (company suspended)
 * - NOT_STARTED (subscription startDate is in the future)
 * - OVERDUE (active UNPAID/PARTIAL invoice past dueDate + graceDays)
 * - EXPIRED (prior paid subscription ended beyond graceDays)
 * - NOT_BILLED (no paid or active invoice exists past initial startDate + graceDays)
 */
function evaluateLicense({
  erpInstance,
  userAccess,
  invoices = [],
  now = new Date(),
}) {
  if (!erpInstance) {
    return {
      allowed: false,
      reason: 'INVALID_API_KEY',
      message: 'Invalid or unrecognized ERP API key.',
      role: null,
      company: null,
      user: null,
    };
  }

  if (erpInstance.status !== 'ACTIVE') {
    return {
      allowed: false,
      reason: 'ERP_INACTIVE',
      message: `ERP instance "${erpInstance.name}" is currently ${erpInstance.status.toLowerCase()}.`,
      role: null,
      company: null,
      user: null,
      erp: { id: erpInstance.id, code: erpInstance.code, name: erpInstance.name, status: erpInstance.status },
    };
  }

  if (!userAccess || !userAccess.user || !userAccess.user.customer || !userAccess.role) {
    return {
      allowed: false,
      reason: 'NO_ACCESS',
      message: 'No central license assignment found for this ERP user ID.',
      role: null,
      company: null,
      user: null,
      erp: { id: erpInstance.id, code: erpInstance.code, name: erpInstance.name, status: erpInstance.status },
    };
  }

  const { user, role } = userAccess;
  const company = user.customer;
  const effectiveStatus = getEffectiveUserStatus(user, now);

  const basePayload = {
    role: { id: role.id, code: role.code, name: role.name },
    company: {
      id: company.id,
      code: company.code,
      name: company.name,
      status: company.status,
      graceDays: company.graceDays,
    },
    user: {
      id: user.id,
      fullName: user.fullName,
      externalUserId: userAccess.externalUserId,
      status: effectiveStatus,
      inactiveFrom: user.inactiveFrom ? formatDateISTISO(user.inactiveFrom) : null,
    },
    erp: {
      id: erpInstance.id,
      code: erpInstance.code,
      name: erpInstance.name,
      status: erpInstance.status,
    },
  };

  if (!userAccess.isActive) {
    return {
      allowed: false,
      reason: 'USER_INACTIVE',
      message: 'Access to this ERP has been disabled for this user.',
      ...basePayload,
    };
  }

  if (effectiveStatus === 'INACTIVE') {
    const msg = !user.isActive
      ? 'This user account is deactivated in the central portal.'
      : `This user became inactive on ${formatDateISTISO(user.inactiveFrom)} (IST).`;
    return {
      allowed: false,
      reason: 'USER_INACTIVE',
      message: msg,
      ...basePayload,
    };
  }

  if (company.status !== 'ACTIVE') {
    return {
      allowed: false,
      reason: 'SUSPENDED',
      message: `Company "${company.name}" is suspended.`,
      ...basePayload,
    };
  }

  const today = startOfDayUTC(now);

  if (company.startDate && today.getTime() < startOfDayUTC(company.startDate).getTime()) {
    return {
      allowed: false,
      reason: 'NOT_STARTED',
      message: `Subscription for "${company.name}" starts on ${formatDateISO(company.startDate)}.`,
      ...basePayload,
    };
  }

  const graceDays = Number(company.graceDays || 0);
  const nonVoidInvoices = invoices.filter((inv) => inv.status !== 'VOID');

  // Check overdue UNPAID/PARTIAL invoices beyond grace days.
  const overdueInvoices = nonVoidInvoices
    .filter((inv) => inv.status === 'UNPAID' || inv.status === 'PARTIAL')
    .filter((inv) => today.getTime() > addDaysUTC(inv.dueDate, graceDays).getTime())
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  if (overdueInvoices.length > 0) {
    const oldest = overdueInvoices[0];
    const daysOverdue = diffDaysUTC(today, oldest.dueDate);
    return {
      allowed: false,
      reason: 'OVERDUE',
      message: `Invoice ${oldest.invoiceNumber} is overdue by ${daysOverdue} day(s) (grace period: ${graceDays} days).`,
      overdueInvoice: {
        invoiceNumber: oldest.invoiceNumber,
        dueDate: formatDateISO(oldest.dueDate),
        daysOverdue,
        balancePaise: Math.max(0, Number(oldest.totalPaise || 0) - Number(oldest.paidPaise || 0)),
      },
      ...basePayload,
    };
  }

  const openInvoicesWithinGrace = nonVoidInvoices.filter(
    (inv) =>
      (inv.status === 'UNPAID' || inv.status === 'PARTIAL') &&
      today.getTime() <= addDaysUTC(inv.dueDate, graceDays).getTime()
  );

  const paidInvoices = nonVoidInvoices.filter((inv) => inv.status === 'PAID');
  let coveredThrough = company.paidThroughDate ? startOfDayUTC(company.paidThroughDate) : null;
  for (const inv of paidInvoices) {
    const end = startOfDayUTC(inv.periodEnd);
    if (!coveredThrough || end.getTime() > coveredThrough.getTime()) {
      coveredThrough = end;
    }
  }

  if (openInvoicesWithinGrace.length === 0) {
    if (coveredThrough) {
      if (today.getTime() > addDaysUTC(coveredThrough, graceDays).getTime()) {
        return {
          allowed: false,
          reason: 'EXPIRED',
          message: `Subscription expired on ${formatDateISO(coveredThrough)} (grace period of ${graceDays} days has ended).`,
          ...basePayload,
        };
      }
    } else if (company.startDate) {
      if (today.getTime() > addDaysUTC(company.startDate, graceDays).getTime()) {
        return {
          allowed: false,
          reason: 'NOT_BILLED',
          message: `No paid or active invoice exists past the initial ${graceDays}-day grace window from ${formatDateISO(company.startDate)}.`,
          ...basePayload,
        };
      }
    }
  }

  return {
    allowed: true,
    reason: null,
    message: 'Access allowed.',
    ...basePayload,
  };
}

module.exports = { evaluateLicense };
