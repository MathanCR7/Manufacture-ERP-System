const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { calculateInvoice } = require('../lib/billingEngine');
const { addDaysUTC, diffDaysUTC, formatDateISO, getEffectiveUserStatus, startOfDayUTC } = require('../lib/dates');
const { sendRenewalReminderEmail } = require('./mailer');
const { logAudit } = require('../lib/audit');
const { generateDueInvoices } = require('./invoiceService');

let timer = null;

async function buildReminderPayloadForCustomer(customer, { invoice = null, now = new Date() } = {}) {
  const today = startOfDayUTC(now);
  const dueDate = startOfDayUTC(invoice ? invoice.dueDate : customer.nextBillingDate);
  const graceDays = Number(customer.graceDays ?? 7);
  const finalDate = addDaysUTC(dueDate, graceDays);
  const daysRemaining = diffDaysUTC(dueDate, today);

  let amountPaise = 0;
  if (invoice) {
    amountPaise = Math.max(0, Number(invoice.totalPaise || 0) - Number(invoice.paidPaise || 0));
  } else {
    const calc = calculateInvoice({
      customer,
      users: customer.users || [],
      gstPercent: env.GST_PERCENT,
      periodStart: dueDate,
      evaluationDate: now,
    });
    amountPaise = calc.totalPaise;
  }

  const affectedUsers = [];
  for (const u of customer.users || []) {
    if (getEffectiveUserStatus(u, now) === 'INACTIVE') continue;
    for (const ua of u.userAccesses || []) {
      if (!ua.isActive) continue;
      affectedUsers.push({
        fullName: u.fullName,
        email: u.email || '',
        roleName: ua.role?.name || '-',
        erpName: ua.erpInstance?.name || '-',
      });
    }
  }

  return {
    companyName: customer.name,
    invoiceNumber: invoice?.invoiceNumber || null,
    dueDate,
    finalDate,
    daysRemaining,
    graceDays,
    amountPaise,
    users: affectedUsers,
    reminderKey: invoice
      ? `inv:${invoice.id}:${formatDateISO(dueDate)}`
      : `cust:${customer.id}:${formatDateISO(dueDate)}`,
  };
}

async function sendCustomerRenewalReminder(customerId, { invoiceId = null, req = null, admin = null, force = false } = {}) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      users: {
        include: { userAccesses: { include: { role: true, erpInstance: true } } },
        orderBy: { fullName: 'asc' },
      },
      invoices: {
        where: { status: { in: ['UNPAID', 'PARTIAL'] } },
        orderBy: { dueDate: 'asc' },
      },
    },
  });
  if (!customer) {
    const err = new Error('Company not found');
    err.status = 404;
    throw err;
  }

  const targetInvoice = invoiceId
    ? customer.invoices.find((i) => i.id === invoiceId) || null
    : customer.invoices[0] || null;

  const payload = await buildReminderPayloadForCustomer(customer, { invoice: targetInvoice });

  if (!force) {
    const already = await prisma.auditLog.findFirst({
      where: {
        action: 'RENEWAL_REMINDER_SENT',
        entityId: payload.reminderKey,
      },
    });
    if (already) {
      return { skipped: true, reason: 'Already sent for this due date', reminderKey: payload.reminderKey };
    }
  }

  const recipients = new Set();
  if (customer.email) recipients.add(customer.email);
  if (env.SUPPORT_EMAIL) recipients.add(env.SUPPORT_EMAIL);

  const mailRes = await sendRenewalReminderEmail({
    to: [...recipients].join(', '),
    payload,
  });

  await logAudit({
    req,
    admin,
    action: 'RENEWAL_REMINDER_SENT',
    entityType: 'RenewalReminder',
    entityId: payload.reminderKey,
    details: {
      companyName: customer.name,
      recipients: [...recipients],
      invoiceNumber: payload.invoiceNumber,
      dueDate: formatDateISO(payload.dueDate),
      finalDate: formatDateISO(payload.finalDate),
      daysRemaining: payload.daysRemaining,
      amountPaise: payload.amountPaise,
      delivered: mailRes.delivered,
    },
  });

  return { skipped: false, recipients: [...recipients], ...mailRes, payload };
}

async function runDueRenewalReminders({ now = new Date() } = {}) {
  const today = startOfDayUTC(now);
  const windowDays = env.REMINDER_DAYS_BEFORE || 7;
  const customers = await prisma.customer.findMany({
    where: { status: 'ACTIVE' },
    select: { id: true, nextBillingDate: true, invoices: { where: { status: { in: ['UNPAID', 'PARTIAL'] } }, select: { id: true, dueDate: true } } },
  });

  const sent = [];
  const skipped = [];
  const errors = [];

  for (const c of customers) {
    const targetInv = c.invoices.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))[0];
    const targetDate = startOfDayUTC(targetInv ? targetInv.dueDate : c.nextBillingDate);
    const daysLeft = diffDaysUTC(targetDate, today);
    if (daysLeft <= windowDays) {
      try {
        const res = await sendCustomerRenewalReminder(c.id, { invoiceId: targetInv?.id || null });
        if (res.skipped) skipped.push(c.id);
        else sent.push({ customerId: c.id, recipients: res.recipients });
      } catch (err) {
        errors.push({ customerId: c.id, error: err.message });
      }
    }
  }
  return { sent, skipped, errors };
}

async function runPreDebitNotices({ now = new Date() } = {}) {
  const settings = await prisma.billingSettings.findUnique({ where: { id: 'default' } }).catch(() => null);
  const hoursWindow = Number(settings?.preDebitNoticeHours ?? 24);
  const noticeCutoff = new Date(now.getTime() + hoursWindow * 3600000);

  const invoices = await prisma.invoice.findMany({
    where: {
      status: { in: ['UNPAID', 'PARTIAL'] },
      preDebitNoticedAt: null,
      dueDate: { lte: noticeCutoff },
    },
    include: {
      customer: {
        include: {
          users: { include: { userAccesses: { include: { role: true, erpInstance: true } } } },
        },
      },
    },
    orderBy: { dueDate: 'asc' },
  });

  const sent = [];
  const errors = [];
  for (const inv of invoices) {
    if (!inv.customer || inv.customer.status !== 'ACTIVE') continue;
    try {
      const payload = await buildReminderPayloadForCustomer(inv.customer, { invoice: inv, now });
      const recipients = [...new Set([inv.customer.email, env.SUPPORT_EMAIL].filter(Boolean))];
      await sendRenewalReminderEmail({
        to: recipients.join(', '),
        payload: { ...payload, isPreDebitNotice: true },
      });
      await prisma.$transaction([
        prisma.invoice.update({ where: { id: inv.id }, data: { preDebitNoticedAt: now } }),
        prisma.dunningAttempt.create({
          data: {
            invoiceId: inv.id,
            customerId: inv.customerId,
            attemptNo: 0,
            rail: inv.recommendedRail || inv.customer.preferredMandateRail || 'UPI_AUTOPAY',
            status: 'SENT_NOTICE',
            scheduledFor: now,
            executedAt: now,
            notes: `RBI ${hoursWindow}h pre-debit notice sent to ${recipients.join(', ')}`,
          },
        }),
      ]);
      sent.push({ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, recipients });
    } catch (err) {
      errors.push({ invoiceId: inv.id, error: err.message });
    }
  }
  return { hoursWindow, checked: invoices.length, sent, errors };
}

function startAutoInvoiceScheduler() {
  const intervalMs = Math.max(60000, env.AUTO_INVOICE_INTERVAL_MS || 3600000);

  const runPeriodic = async () => {
    if (env.AUTO_INVOICE) {
      try {
        const result = await generateDueInvoices();
        if (result.generated.length > 0 || result.errors.length > 0) {
          console.log(
            `[AUTO_INVOICE] Checked ${result.checked}, generated ${result.generated.length}, skipped ${result.skipped.length}, errors ${result.errors.length}`
          );
        }
      } catch (err) {
        console.error('[AUTO_INVOICE] Failed:', err.message);
      }
    }

    try {
      const preDebit = await runPreDebitNotices();
      if (preDebit.sent.length > 0 || preDebit.errors.length > 0) {
        console.log(
          `[PRE_DEBIT_NOTICE] Sent ${preDebit.sent.length}, errors ${preDebit.errors.length}`
        );
      }
    } catch (err) {
      console.error('[PRE_DEBIT_NOTICE] Failed:', err.message);
    }

    try {
      const reminders = await runDueRenewalReminders();
      if (reminders.sent.length > 0 || reminders.errors.length > 0) {
        console.log(
          `[RENEWAL_REMINDER] Sent ${reminders.sent.length}, skipped ${reminders.skipped.length}, errors ${reminders.errors.length}`
        );
      }
    } catch (err) {
      console.error('[RENEWAL_REMINDER] Failed:', err.message);
    }
  };

  console.log(
    `⏰ Renewal reminder scheduler enabled (7-day prior email check every ${Math.round(intervalMs / 60000)}m). AUTO_INVOICE=${env.AUTO_INVOICE}`
  );
  setTimeout(runPeriodic, 20000).unref();
  timer = setInterval(runPeriodic, intervalMs);
  timer.unref();
}

function stopAutoInvoiceScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = {
  startAutoInvoiceScheduler,
  stopAutoInvoiceScheduler,
  sendCustomerRenewalReminder,
  runDueRenewalReminders,
  runPreDebitNotices,
  buildReminderPayloadForCustomer,
};
