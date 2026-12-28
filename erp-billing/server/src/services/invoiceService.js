const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { calculateInvoice } = require('../lib/billingEngine');
const { buildActivePeriodKey, getEffectiveUserStatus, startOfDayUTC } = require('../lib/dates');
const { logAudit } = require('../lib/audit');

function getIssuerInfo() {
  return {
    name: env.COMPANY_NAME,
    email: env.COMPANY_EMAIL,
    phone: env.COMPANY_PHONE,
    address: env.COMPANY_ADDRESS,
    gstin: env.COMPANY_GSTIN,
  };
}

async function loadCustomerForBilling(customerId, tx = prisma) {
  return tx.customer.findUnique({
    where: { id: customerId },
    include: {
      users: {
        include: {
          userAccesses: {
            include: {
              role: true,
              erpInstance: true,
            },
          },
        },
        orderBy: { fullName: 'asc' },
      },
    },
  });
}

async function allocateInvoiceNumber(tx, issueDate) {
  const d = startOfDayUTC(issueDate);
  const ym = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = `INV-${ym}-`;

  const last = await tx.invoice.findFirst({
    where: { invoiceNumber: { startsWith: prefix } },
    orderBy: { invoiceNumber: 'desc' },
    select: { invoiceNumber: true },
  });

  let nextSeq = 1;
  if (last?.invoiceNumber) {
    const part = last.invoiceNumber.slice(prefix.length);
    const parsed = Number.parseInt(part, 10);
    if (Number.isFinite(parsed)) nextSeq = parsed + 1;
  }

  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

async function previewCustomerInvoice(
  customerId,
  { periodStart, billingMethodOverride, selectedUserIds, selectedRoleIds, baseFeeOverridePaise } = {}
) {
  const customer = await loadCustomerForBilling(customerId);
  if (!customer) {
    const err = new Error('Company not found');
    err.status = 404;
    throw err;
  }
  const now = new Date();
  const calc = calculateInvoice({
    customer,
    users: customer.users,
    gstPercent: env.GST_PERCENT,
    periodStart: periodStart || customer.nextBillingDate || customer.startDate,
    evaluationDate: now,
    issuer: getIssuerInfo(),
    billingMethodOverride,
    selectedUserIds,
    selectedRoleIds,
    baseFeeOverridePaise,
  });

  // Expose selectable active users and roles for the Billing page selective checkboxes
  const availableUsers = customer.users
    .filter((u) => getEffectiveUserStatus(u, now) !== 'INACTIVE')
    .map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      status: getEffectiveUserStatus(u, now),
      roles: (u.userAccesses || [])
        .filter((a) => a.isActive)
        .map((a) => `${a.erpInstance?.name}: ${a.role?.name}`),
    }));

  const roleMap = new Map();
  for (const u of customer.users) {
    if (getEffectiveUserStatus(u, now) === 'INACTIVE') continue;
    for (const ua of u.userAccesses || []) {
      if (!ua.isActive || !ua.role) continue;
      if (!roleMap.has(ua.role.id)) {
        roleMap.set(ua.role.id, {
          id: ua.role.id,
          name: ua.role.name,
          monthlyPricePaise: ua.role.monthlyPricePaise,
          seatCount: 0,
        });
      }
      roleMap.get(ua.role.id).seatCount += 1;
    }
  }

  return {
    customer: {
      id: customer.id,
      code: customer.code,
      name: customer.name,
      email: customer.email,
      status: customer.status,
      billingCycle: customer.billingCycle,
      billingMethod: customer.billingMethod,
      baseFeePaise: customer.baseFeePaise,
      userLimit: customer.userLimit,
      graceDays: customer.graceDays,
      nextBillingDate: customer.nextBillingDate,
    },
    availableUsers,
    availableRoles: [...roleMap.values()].sort((a, b) => b.monthlyPricePaise - a.monthlyPricePaise),
    ...calc,
  };
}

async function generateCustomerInvoice(
  customerId,
  {
    periodStart,
    notes,
    admin = null,
    req = null,
    billingMethodOverride = null,
    selectedUserIds = null,
    selectedRoleIds = null,
    baseFeeOverridePaise = null,
  } = {}
) {
  return prisma.$transaction(async (tx) => {
    const customer = await loadCustomerForBilling(customerId, tx);
    if (!customer) {
      const err = new Error('Company not found');
      err.status = 404;
      throw err;
    }

    const issueDate = startOfDayUTC(new Date());
    const targetStart = startOfDayUTC(periodStart || customer.nextBillingDate || customer.startDate);

    const calc = calculateInvoice({
      customer,
      users: customer.users,
      gstPercent: env.GST_PERCENT,
      periodStart: targetStart,
      issueDate,
      evaluationDate: new Date(),
      issuer: getIssuerInfo(),
      billingMethodOverride,
      selectedUserIds,
      selectedRoleIds,
      baseFeeOverridePaise,
    });

    const activePeriodKey = buildActivePeriodKey(customer.id, calc.periodStart, calc.periodEnd);

    const existing = await tx.invoice.findUnique({ where: { activePeriodKey } });
    if (existing) {
      const err = new Error(
        `An active invoice (${existing.invoiceNumber}) already exists for this billing period.`
      );
      err.status = 409;
      throw err;
    }

    const invoiceNumber = await allocateInvoiceNumber(tx, issueDate);
    const isZeroTotal = calc.totalPaise === 0;

    const invoice = await tx.invoice.create({
      data: {
        invoiceNumber,
        customerId: customer.id,
        periodStart: calc.periodStart,
        periodEnd: calc.periodEnd,
        activePeriodKey,
        issueDate: calc.issueDate,
        dueDate: calc.dueDate,
        billingCycle: calc.billingCycle,
        billingMethod: calc.billingMethod,
        baseFeePaise: calc.baseFeePaise,
        userChargesPaise: calc.userChargesPaise,
        discountPaise: calc.discountPaise,
        subtotalPaise: calc.subtotalPaise,
        gstPercent: calc.gstPercent,
        gstAmountPaise: calc.gstAmountPaise,
        totalPaise: calc.totalPaise,
        paidPaise: 0,
        status: isZeroTotal ? 'PAID' : 'UNPAID',
        priceSnapshot: calc.priceSnapshot,
        notes: notes || null,
        createdByAdminId: admin?.id || req?.admin?.id || null,
      },
      include: {
        customer: true,
        payments: true,
      },
    });

    const updates = {};
    const currentNext = startOfDayUTC(customer.nextBillingDate);
    if (calc.periodStart.getTime() >= currentNext.getTime()) {
      updates.nextBillingDate = calc.nextBillingDate;
    }
    if (isZeroTotal) {
      const prevPaid = customer.paidThroughDate ? startOfDayUTC(customer.paidThroughDate) : null;
      if (!prevPaid || calc.periodEnd.getTime() > prevPaid.getTime()) {
        updates.paidThroughDate = calc.periodEnd;
      }
    }
    if (Object.keys(updates).length > 0) {
      await tx.customer.update({ where: { id: customer.id }, data: updates });
    }

    await logAudit({
      req,
      admin,
      action: 'INVOICE_GENERATED',
      entityType: 'Invoice',
      entityId: invoice.id,
      details: {
        invoiceNumber: invoice.invoiceNumber,
        customerName: customer.name,
        billingCycle: invoice.billingCycle,
        billingMethod: invoice.billingMethod,
        totalPaise: invoice.totalPaise,
        billableUsers: calc.billableUserCount,
        selective: Boolean(selectedUserIds || selectedRoleIds || billingMethodOverride),
        auto: !admin && !req,
      },
      tx,
    });

    return invoice;
  });
}

async function generateDueInvoices({ admin = null, req = null, asOfDate = new Date() } = {}) {
  const cutoff = startOfDayUTC(asOfDate);
  const dueCustomers = await prisma.customer.findMany({
    where: { status: 'ACTIVE', nextBillingDate: { lte: cutoff } },
    select: { id: true, name: true, nextBillingDate: true },
    orderBy: { nextBillingDate: 'asc' },
  });

  const generated = [];
  const skipped = [];
  const errors = [];

  for (const cust of dueCustomers) {
    try {
      const inv = await generateCustomerInvoice(cust.id, {
        periodStart: cust.nextBillingDate,
        admin,
        req,
      });
      generated.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerId: cust.id,
        customerName: cust.name,
        totalPaise: inv.totalPaise,
      });
    } catch (err) {
      if (err.status === 409) {
        skipped.push({ customerId: cust.id, customerName: cust.name, reason: err.message });
      } else {
        errors.push({ customerId: cust.id, customerName: cust.name, error: err.message });
      }
    }
  }

  return { checked: dueCustomers.length, generated, skipped, errors };
}

module.exports = {
  getIssuerInfo,
  previewCustomerInvoice,
  generateCustomerInvoice,
  generateDueInvoices,
};
