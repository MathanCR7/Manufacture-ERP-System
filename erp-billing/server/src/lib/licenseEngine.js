const { addDaysUTC, diffDaysUTC, formatDateISO, startOfDayUTC } = require('./dates');

/**
 * Pure license & access-blocking evaluator for POST /api/license/check.
 *
 * Blocking precedence:
 * 1. ERP instance must be ACTIVE
 * 2. user_access must exist for (erpInstance, externalUserId)
 * 3. user_access.isActive must be true
 * 4. user.isActive must be true
 * 5. customer.status must be ACTIVE (not SUSPENDED)
 * 6. No active UNPAID/PARTIAL invoice may be overdue beyond company.graceDays
 * 7. Subscription must not be expired beyond company.graceDays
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
      reason: 'USER_NOT_FOUND',
      message: 'No central license assignment found for this ERP user ID.',
      role: null,
      company: null,
      user: null,
      erp: { id: erpInstance.id, code: erpInstance.code, name: erpInstance.name, status: erpInstance.status },
    };
  }

  const { user, role } = userAccess;
  const company = user.customer;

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
      reason: 'ACCESS_DISABLED',
      message: 'Access to this ERP has been disabled for this user.',
      ...basePayload,
    };
  }

  if (!user.isActive) {
    return {
      allowed: false,
      reason: 'USER_DEACTIVATED',
      message: 'This user account is deactivated in the central portal.',
      ...basePayload,
    };
  }

  if (company.status !== 'ACTIVE') {
    return {
      allowed: false,
      reason: 'COMPANY_SUSPENDED',
      message: `Company "${company.name}" is suspended.`,
      ...basePayload,
    };
  }

  const today = startOfDayUTC(now);
  const graceDays = Number(company.graceDays || 0);
  const nonVoidInvoices = invoices.filter((inv) => inv.status !== 'VOID');

  // Check overdue UNPAID/PARTIAL invoices beyond grace days.
  const overdueInvoices = nonVoidInvoices
    .filter((inv) => inv.status === 'UNPAID' || inv.status === 'PARTIAL')
    .filter((inv) => {
      const graceEnd = addDaysUTC(inv.dueDate, graceDays);
      return today.getTime() > graceEnd.getTime();
    })
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));

  if (overdueInvoices.length > 0) {
    const oldest = overdueInvoices[0];
    const daysOverdue = diffDaysUTC(today, oldest.dueDate);
    return {
      allowed: false,
      reason: 'INVOICE_OVERDUE',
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

  // Check subscription expiration when no active invoice is currently within grace days.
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
      const graceEnd = addDaysUTC(coveredThrough, graceDays);
      if (today.getTime() > graceEnd.getTime()) {
        return {
          allowed: false,
          reason: 'SUBSCRIPTION_EXPIRED',
          message: `Subscription expired on ${formatDateISO(coveredThrough)} (grace period of ${graceDays} days has ended).`,
          ...basePayload,
        };
      }
    } else if (company.startDate) {
      const initialGraceEnd = addDaysUTC(company.startDate, graceDays);
      if (today.getTime() > initialGraceEnd.getTime()) {
        return {
          allowed: false,
          reason: 'SUBSCRIPTION_EXPIRED',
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
