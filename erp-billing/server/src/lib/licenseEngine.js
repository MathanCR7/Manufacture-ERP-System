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
  contact = null,
}) {
  const defaultContact = contact || {
    email: process.env.SUPPORT_EMAIL || process.env.OTP_EMAIL || 'mathansethupathy@gmail.com',
    phone: process.env.SUPPORT_PHONE || '9360163523',
    whatsapp: process.env.SUPPORT_WHATSAPP || '9360163523',
  };

  if (!erpInstance) {
    return {
      allowed: false,
      reason: 'INVALID_API_KEY',
      message: 'Invalid or unrecognized ERP API key.',
      contact: defaultContact,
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
      contact: defaultContact,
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
      message: 'No central license assignment found for this ERP user ID. Contact administrator.',
      contact: defaultContact,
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
    contact: defaultContact,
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
      message: 'Account deactivated. Please contact the administrator to renew or reactivate access.',
      ...basePayload,
    };
  }

  if (effectiveStatus === 'INACTIVE') {
    const msg = !user.isActive
      ? 'Account deactivated. Please contact the administrator to renew or reactivate access.'
      : `Account became inactive on ${formatDateISTISO(user.inactiveFrom)} (IST). Please contact administrator.`;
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
      message: `Company "${company.name}" is suspended. Please contact administrator for renewal.`,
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
    const finalDate = formatDateISO(addDaysUTC(oldest.dueDate, graceDays));
    return {
      allowed: false,
      reason: 'OVERDUE',
      message: `Subscription renewal required: invoice ${oldest.invoiceNumber} is overdue by ${daysOverdue} day(s) (final date ${finalDate} passed). Please renew to restore access.`,
      overdueInvoice: {
        invoiceNumber: oldest.invoiceNumber,
        dueDate: formatDateISO(oldest.dueDate),
        finalDate,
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
        const finalDate = formatDateISO(addDaysUTC(coveredThrough, graceDays));
        return {
          allowed: false,
          reason: 'EXPIRED',
          message: `Subscription renewal required: plan expired on ${formatDateISO(coveredThrough)} (final date ${finalDate} passed). Please take action to renew.`,
          ...basePayload,
        };
      }
    } else if (company.startDate) {
      if (today.getTime() > addDaysUTC(company.startDate, graceDays).getTime()) {
        return {
          allowed: false,
          reason: 'NOT_BILLED',
          message: `Subscription action required: no active or paid invoice past the ${graceDays}-day grace window from ${formatDateISO(company.startDate)}.`,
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
