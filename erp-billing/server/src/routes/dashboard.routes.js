const express = require('express');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { calculateInvoice } = require('../lib/billingEngine');
const { addDaysUTC, diffDaysUTC, startOfDayUTC } = require('../lib/dates');

const router = express.Router();

router.get('/', async (_req, res, next) => {
  try {
    const today = startOfDayUTC(new Date());
    const in30Days = addDaysUTC(today, 30);

    const [customers, erps, openInvoices, allPayments6m, allInvoices6m] = await Promise.all([
      prisma.customer.findMany({
        include: {
          users: {
            include: {
              userAccesses: {
                where: { isActive: true },
                include: { role: true, erpInstance: true },
              },
            },
          },
        },
      }),
      prisma.erpInstance.findMany({
        include: {
          industry: true,
          _count: {
            select: { userAccesses: { where: { isActive: true, user: { isActive: true } } } },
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
    ]);

    const activeCompanies = customers.filter((c) => c.status === 'ACTIVE');
    const suspendedCompanies = customers.length - activeCompanies.length;

    let totalBillableUsers = 0;
    let mrrPaise = 0;

    const upcomingRenewals = [];
    for (const c of activeCompanies) {
      const calc = calculateInvoice({
        customer: c,
        users: c.users,
        gstPercent: env.GST_PERCENT,
        periodStart: c.nextBillingDate || c.startDate,
      });
      totalBillableUsers += calc.billableUserCount;
      // MRR is normalized recurring revenue (ex-GST) per month.
      mrrPaise += c.billingCycle === 'YEARLY' ? Math.round(calc.subtotalPaise / 12) : calc.subtotalPaise;

      const renewalDate = startOfDayUTC(c.nextBillingDate);
      if (renewalDate.getTime() <= in30Days.getTime()) {
        upcomingRenewals.push({
          customerId: c.id,
          customerName: c.name,
          billingCycle: c.billingCycle,
          nextBillingDate: c.nextBillingDate,
          daysUntilRenewal: diffDaysUTC(renewalDate, today),
          estimatedTotalPaise: calc.totalPaise,
          billableUsers: calc.billableUserCount,
        });
      }
    }
    upcomingRenewals.sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal);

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

    // 6-month collection series
    const monthLabels = [];
    const monthBuckets = new Map();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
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
      activeUsers: e._count.userAccesses,
      lastCheckedAt: e.lastCheckedAt,
    }));

    return res.json({
      kpis: {
        totalCompanies: customers.length,
        activeCompanies: activeCompanies.length,
        suspendedCompanies,
        billableUsers: totalBillableUsers,
        mrrPaise,
        pendingPaymentsPaise,
        openInvoicesCount: openInvoices.length,
        overdueCount: overdueAlerts.length,
        blockedCount: overdueAlerts.filter((a) => a.isBlocked).length,
      },
      collectionSeries,
      usersPerErp,
      upcomingRenewals,
      overdueAlerts,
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
