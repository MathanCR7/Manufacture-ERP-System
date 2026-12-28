const express = require('express');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { calculateInvoice, getEffectiveAccessPricePaise } = require('../lib/billingEngine');
const {
  addDaysUTC,
  diffDaysUTC,
  formatDateISTISO,
  getCycleMonths,
  getEffectiveUserStatus,
  startOfDayUTC,
} = require('../lib/dates');

const router = express.Router();

router.get('/', async (_req, res, next) => {
  try {
    const now = new Date();
    const today = startOfDayUTC(now);
    const in7Days = addDaysUTC(today, 7);

    const [customers, erps, openInvoices, allPayments6m, allInvoices6m, allPaidInvoices] = await Promise.all([
      prisma.customer.findMany({
        include: {
          users: {
            include: {
              userAccesses: {
                include: { role: true, erpInstance: true },
              },
            },
            orderBy: { fullName: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.erpInstance.findMany({
        include: {
          industry: true,
          userAccesses: {
            where: { isActive: true },
            select: {
              user: { select: { isActive: true, inactiveFrom: true } },
            },
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.invoice.findMany({
        where: { status: { in: ['UNPAID', 'PARTIAL'] } },
        include: {
          customer: { select: { id: true, name: true, email: true, graceDays: true, status: true } },
        },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.payment.findMany({
        where: {
          paymentDate: {
            gte: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1)),
          },
        },
        select: { amountPaise: true, paymentDate: true },
      }),
      prisma.invoice.findMany({
        where: {
          status: { not: 'VOID' },
          issueDate: {
            gte: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1)),
          },
        },
        select: { totalPaise: true, issueDate: true },
      }),
      prisma.invoice.findMany({
        where: { status: 'PAID' },
        select: { customerId: true, periodEnd: true },
      }),
    ]);

    const activeCompanies = customers.filter((c) => c.status === 'ACTIVE');
    const suspendedList = customers
      .filter((c) => c.status === 'SUSPENDED')
      .map((c) => ({ customerId: c.id, customerName: c.name, email: c.email }));

    const maxPaidByCustomer = new Map();
    for (const p of allPaidInvoices) {
      const end = startOfDayUTC(p.periodEnd);
      const prev = maxPaidByCustomer.get(p.customerId);
      if (!prev || end.getTime() > prev.getTime()) maxPaidByCustomer.set(p.customerId, end);
    }

    const openCustomerIds = new Set(openInvoices.map((i) => i.customerId));

    let totalActiveUsers = 0;
    let totalScheduledUsers = 0;
    let totalInactiveUsers = 0;
    let totalBillableUsers = 0;
    let mrrPaise = 0;

    const renewingIn7Days = [];
    const expiredCompanies = [];
    const userReport = [];

    for (const c of customers) {
      const isCompanyActive = c.status === 'ACTIVE';
      const calc = calculateInvoice({
        customer: c,
        users: c.users,
        gstPercent: env.GST_PERCENT,
        periodStart: c.nextBillingDate || c.startDate,
        evaluationDate: now,
      });

      const chargeByUserId = new Map();
      for (const line of calc.userLines) {
        chargeByUserId.set(line.userId, {
          monthlyChargePaise: line.monthlyPricePaise,
          cycleChargePaise: line.periodPricePaise,
          isOverride: Boolean(line.isOverride),
        });
      }

      for (const u of c.users) {
        const status = getEffectiveUserStatus(u, now);
        if (status === 'ACTIVE') totalActiveUsers += 1;
        else if (status === 'SCHEDULED') totalScheduledUsers += 1;
        else totalInactiveUsers += 1;

        const charge = chargeByUserId.get(u.id) || { monthlyChargePaise: 0, cycleChargePaise: 0, isOverride: false };
        const erpRoles = (u.userAccesses || []).map((ua) => ({
          erpName: ua.erpInstance?.name || '-',
          roleName: ua.role?.name || '-',
          externalUserId: ua.externalUserId,
          isActive: ua.isActive,
          effectivePricePaise: getEffectiveAccessPricePaise(ua),
          isOverride: ua.overridePricePaise !== null && ua.overridePricePaise !== undefined,
        }));

        userReport.push({
          userId: u.id,
          fullName: u.fullName,
          email: u.email || '',
          phone: u.phone || '',
          companyId: c.id,
          companyName: c.name,
          billingCycle: c.billingCycle,
          billingMethod: c.billingMethod,
          status,
          inactiveFrom: u.inactiveFrom ? formatDateISTISO(u.inactiveFrom) : null,
          erpRoles,
          monthlyChargePaise: status === 'INACTIVE' ? 0 : charge.monthlyChargePaise,
          cycleChargePaise: status === 'INACTIVE' ? 0 : charge.cycleChargePaise,
          isOverride: charge.isOverride,
        });
      }

      if (isCompanyActive) {
        totalBillableUsers += calc.billableUserCount;
        const cycleMonths = Math.max(1, getCycleMonths(c.billingCycle, c.customBillingMonths));
        mrrPaise += Math.round(Math.max(0, calc.recurringGrossPaise - calc.discountPaise) / cycleMonths);

        const renewalDate = startOfDayUTC(c.nextBillingDate);
        if (renewalDate.getTime() <= in7Days.getTime()) {
          renewingIn7Days.push({
            customerId: c.id,
            customerName: c.name,
            billingCycle: c.billingCycle,
            nextBillingDate: c.nextBillingDate,
            daysUntilRenewal: diffDaysUTC(renewalDate, today),
            estimatedTotalPaise: calc.totalPaise,
            billableUsers: calc.billableUserCount,
          });
        }

        const coveredThrough = c.paidThroughDate
          ? startOfDayUTC(c.paidThroughDate)
          : maxPaidByCustomer.get(c.id) || null;
        if (coveredThrough && !openCustomerIds.has(c.id)) {
          const graceEnd = addDaysUTC(coveredThrough, c.graceDays);
          if (today.getTime() > graceEnd.getTime()) {
            expiredCompanies.push({
              customerId: c.id,
              customerName: c.name,
              expiredOn: coveredThrough,
              daysExpired: diffDaysUTC(today, coveredThrough),
            });
          }
        }
      }
    }

    renewingIn7Days.sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal);
    userReport.sort((a, b) => a.companyName.localeCompare(b.companyName) || a.fullName.localeCompare(b.fullName));

    const pendingPaymentsPaise = openInvoices.reduce(
      (sum, inv) => sum + Math.max(0, inv.totalPaise - inv.paidPaise),
      0
    );

    const overdueAlerts = openInvoices
      .filter((inv) => today.getTime() > startOfDayUTC(inv.dueDate).getTime())
      .map((inv) => {
        const daysOverdue = diffDaysUTC(today, inv.dueDate);
        const graceDays = inv.customer?.graceDays ?? 7;
        return {
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          customerId: inv.customerId,
          customerName: inv.customer?.name || '-',
          dueDate: inv.dueDate,
          balancePaise: Math.max(0, inv.totalPaise - inv.paidPaise),
          daysOverdue,
          graceDays,
          isBlocked: daysOverdue > graceDays,
        };
      })
      .sort((a, b) => b.daysOverdue - a.daysOverdue);

    const monthLabels = [];
    const monthBuckets = new Map();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      monthBuckets.set(key, { key, month: label, billedPaise: 0, collectedPaise: 0 });
      monthLabels.push(key);
    }

    for (const inv of allInvoices6m) {
      const d = new Date(inv.issueDate);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (monthBuckets.has(key)) monthBuckets.get(key).billedPaise += inv.totalPaise;
    }
    for (const p of allPayments6m) {
      const d = new Date(p.paymentDate);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (monthBuckets.has(key)) monthBuckets.get(key).collectedPaise += p.amountPaise;
    }

    const collectionSeries = monthLabels.map((k) => monthBuckets.get(k));

    const usersPerErp = erps.map((e) => ({
      id: e.id,
      code: e.code,
      name: e.name,
      industry: e.industry.name,
      status: e.status,
      activeUsers: e.userAccesses.filter((ua) => getEffectiveUserStatus(ua.user, now) !== 'INACTIVE').length,
      lastCheckedAt: e.lastCheckedAt,
    }));

    return res.json({
      kpis: {
        totalCompanies: customers.length,
        activeCompanies: activeCompanies.length,
        suspendedCompanies: suspendedList.length,
        activeUsers: totalActiveUsers,
        scheduledUsers: totalScheduledUsers,
        inactiveUsers: totalInactiveUsers,
        billableUsers: totalBillableUsers,
        mrrPaise,
        pendingPaymentsPaise,
        advanceBalancePaise: customers.reduce((s, c) => s + Number(c.advanceBalancePaise || 0), 0),
        openInvoicesCount: openInvoices.length,
        overdueCount: overdueAlerts.length,
        blockedCount: overdueAlerts.filter((a) => a.isBlocked).length,
      },
      collectionSeries,
      usersPerErp,
      upcomingRenewals: renewingIn7Days,
      overdueAlerts,
      expiredCompanies,
      suspendedCompaniesList: suspendedList,
      userReport,
      companyOptions: customers.map((c) => ({ id: c.id, name: c.name })),
      meta: {
        gstPercent: env.GST_PERCENT,
        autoInvoice: env.AUTO_INVOICE,
        companyName: env.COMPANY_NAME,
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
