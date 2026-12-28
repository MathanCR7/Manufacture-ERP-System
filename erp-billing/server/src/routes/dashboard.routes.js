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

    const [
      customers,
      erps,
      allInvoices,
      allPayments,
      allPaidInvoices,
      discountRules,
      roles,
    ] = await Promise.all([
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
        include: {
          customer: { select: { id: true, name: true, email: true, graceDays: true, status: true } },
        },
        orderBy: { invoiceNumber: 'asc' },
      }),
      prisma.payment.findMany({
        include: {
          customer: { select: { id: true, name: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
        },
        orderBy: { paymentDate: 'desc' },
      }),
      prisma.invoice.findMany({
        where: { status: 'PAID' },
        select: { customerId: true, periodEnd: true },
      }),
      prisma.discountRule.findMany({
        where: { isActive: true, category: 'ADVANCE_DURATION' },
        orderBy: [{ sortOrder: 'asc' }, { value: 'asc' }],
        select: {
          id: true,
          code: true,
          name: true,
          billingCycle: true,
          kind: true,
          value: true,
          description: true,
        },
      }),
      prisma.role.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { monthlyPricePaise: 'desc' }],
        select: {
          id: true,
          code: true,
          name: true,
          monthlyPricePaise: true,
          sortOrder: true,
        },
      }),
    ]);

    const openInvoices = allInvoices.filter((inv) => inv.status === 'UNPAID' || inv.status === 'PARTIAL');
    const sixMonthsAgo = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5, 1));
    const allPayments6m = allPayments.filter((p) => new Date(p.paymentDate) >= sixMonthsAgo);
    const allInvoices6m = allInvoices.filter(
      (i) => i.status !== 'VOID' && i.status !== 'DRAFT' && new Date(i.issueDate) >= sixMonthsAgo
    );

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
    const companyComparison = [];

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
          primaryRoleName: line.chargedRoleName || null,
          primaryRoleId: line.chargedRoleId || null,
        });
      }

      let cActive = 0;
      for (const u of c.users) {
        const status = getEffectiveUserStatus(u, now);
        if (status === 'ACTIVE') {
          totalActiveUsers += 1;
          cActive += 1;
        } else if (status === 'SCHEDULED') totalScheduledUsers += 1;
        else totalInactiveUsers += 1;

        const charge = chargeByUserId.get(u.id) || {
          monthlyChargePaise: 0,
          cycleChargePaise: 0,
          isOverride: false,
          primaryRoleName: null,
          primaryRoleId: null,
        };
        const erpRoles = (u.userAccesses || []).map((ua) => ({
          erpId: ua.erpInstanceId,
          erpName: ua.erpInstance?.name || '-',
          erpCode: ua.erpInstance?.code || '-',
          roleId: ua.roleId,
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
          primaryRoleName: charge.primaryRoleName || erpRoles[0]?.roleName || '-',
          primaryRoleId: charge.primaryRoleId || erpRoles[0]?.roleId || null,
          erpRoles,
          monthlyChargePaise: status === 'INACTIVE' ? 0 : charge.monthlyChargePaise,
          cycleChargePaise: status === 'INACTIVE' ? 0 : charge.cycleChargePaise,
          isOverride: charge.isOverride,
        });
      }

      const cycleMonths = Math.max(1, getCycleMonths(c.billingCycle, c.customBillingMonths));
      const companyMrrPaise = isCompanyActive
        ? Math.round(Math.max(0, calc.recurringGrossPaise - calc.discountPaise) / cycleMonths)
        : 0;
      const coveredThrough = c.paidThroughDate
        ? startOfDayUTC(c.paidThroughDate)
        : maxPaidByCustomer.get(c.id) || null;

      companyComparison.push({
        id: c.id,
        code: c.code,
        name: c.name,
        email: c.email,
        status: c.status,
        billingCycle: c.billingCycle,
        billingMethod: c.billingMethod,
        userLimit: c.userLimit,
        activeUsers: cActive,
        billableUsers: isCompanyActive ? calc.billableUserCount : 0,
        mrrPaise: companyMrrPaise,
        baseFeePaise: c.baseFeePaise,
        graceDays: c.graceDays,
        startDate: c.startDate,
        nextBillingDate: c.nextBillingDate,
        paidThroughDate: coveredThrough,
        advanceBalancePaise: Number(c.advanceBalancePaise || 0),
      });

      if (isCompanyActive) {
        totalBillableUsers += calc.billableUserCount;
        mrrPaise += companyMrrPaise;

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
      companies: companyComparison,
      invoices: allInvoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerId: inv.customerId,
        customerName: inv.customer?.name || '-',
        graceDays: inv.customer?.graceDays ?? 7,
        billingCycle: inv.billingCycle,
        billingMethod: inv.billingMethod,
        periodStart: inv.periodStart,
        periodEnd: inv.periodEnd,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        baseFeePaise: inv.baseFeePaise,
        userChargesPaise: inv.userChargesPaise,
        discountPaise: inv.discountPaise,
        subtotalPaise: inv.subtotalPaise,
        gstPercent: Number(inv.gstPercent ?? env.GST_PERCENT),
        gstAmountPaise: inv.gstAmountPaise,
        totalPaise: inv.totalPaise,
        paidPaise: inv.paidPaise,
        balancePaise: inv.status === 'VOID' ? 0 : Math.max(0, inv.totalPaise - inv.paidPaise),
        status: inv.status,
        voidReason: inv.voidReason,
        emailedAt: inv.emailedAt,
      })),
      payments: allPayments.map((p) => ({
        id: p.id,
        invoiceId: p.invoiceId,
        invoiceNumber: p.invoice?.invoiceNumber || '-',
        customerId: p.customerId,
        customerName: p.customer?.name || '-',
        amountPaise: p.amountPaise,
        method: p.method,
        referenceNo: p.referenceNo,
        paymentDate: p.paymentDate,
      })),
      discountSlabs: discountRules.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        billingCycle: r.billingCycle,
        kind: r.kind,
        value: Number(r.value),
        description: r.description,
      })),
      roles,
      companyOptions: customers.map((c) => ({ id: c.id, name: c.name })),
      meta: {
        gstPercent: env.GST_PERCENT,
        autoInvoice: env.AUTO_INVOICE,
        companyName: env.COMPANY_NAME,
        updatedAt: now.toISOString(),
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
