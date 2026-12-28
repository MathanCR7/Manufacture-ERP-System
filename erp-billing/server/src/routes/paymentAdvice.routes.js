const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const { addDaysUTC, diffDaysUTC, parseDateInput, startOfDayUTC } = require('../lib/dates');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const paymentMethodEnum = z.enum(['UPI', 'BANK', 'CASH', 'CARD', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS']);

const createAdviceSchema = z.object({
  customerId: z.string().min(1, 'Customer is required'),
  erpInstanceId: z.string().optional().nullable(),
  adviceDate: z.string().optional(),
  adviceType: z.enum(['RECEIPT', 'REFUND', 'ADJUSTMENT', 'CREDIT_NOTE']).default('RECEIPT'),
  method: paymentMethodEnum.default('UPI'),
  referenceNo: z.string().trim().max(120).optional().nullable(),
  amountRupees: z.coerce.number().min(0).max(100000000),
  useAdvanceBalance: z.boolean().optional().default(false),
  invoiceAllocations: z
    .array(
      z.object({
        invoiceId: z.string().min(1),
        amountRupees: z.coerce.number().min(0).max(100000000),
      })
    )
    .optional()
    .default([]),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

async function allocateAdviceNumber(tx, adviceDate) {
  const d = startOfDayUTC(adviceDate);
  const ym = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = `ADV-${ym}-`;
  const last = await tx.paymentAdvice.findFirst({
    where: { adviceNumber: { startsWith: prefix } },
    orderBy: { adviceNumber: 'desc' },
    select: { adviceNumber: true },
  });
  let seq = 1;
  if (last?.adviceNumber) {
    const parsed = Number.parseInt(last.adviceNumber.slice(prefix.length), 10);
    if (Number.isFinite(parsed)) seq = parsed + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

router.get('/summary', async (_req, res, next) => {
  try {
    const today = startOfDayUTC(new Date());
    const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));

    const [
      allPayments,
      monthPayments,
      openInvoices,
      customers,
      advices,
      refundAgg,
      creditAgg,
    ] = await Promise.all([
      prisma.payment.aggregate({ _sum: { amountPaise: true }, _count: { id: true } }),
      prisma.payment.aggregate({
        where: { paymentDate: { gte: monthStart } },
        _sum: { amountPaise: true },
        _count: { id: true },
      }),
      prisma.invoice.findMany({
        where: { status: { in: ['UNPAID', 'PARTIAL'] } },
        include: { customer: { select: { id: true, name: true, graceDays: true } } },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.customer.findMany({
        select: { id: true, name: true, advanceBalancePaise: true },
      }),
      prisma.paymentAdvice.findMany({
        take: 12,
        include: {
          customer: { select: { id: true, name: true, code: true } },
          erpInstance: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ adviceDate: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.paymentAdvice.aggregate({
        where: { adviceType: 'REFUND' },
        _sum: { amountReceivedPaise: true },
      }),
      prisma.paymentAdvice.aggregate({
        where: { adviceType: 'CREDIT_NOTE' },
        _sum: { amountReceivedPaise: true },
      }),
    ]);

    const outstandingPaise = openInvoices.reduce(
      (s, i) => s + Math.max(0, Number(i.totalPaise) - Number(i.paidPaise)),
      0
    );
    const overdueCount = openInvoices.filter(
      (i) => today.getTime() > startOfDayUTC(i.dueDate).getTime()
    ).length;
    const totalAdvancePaise = customers.reduce((s, c) => s + Number(c.advanceBalancePaise || 0), 0);

    return res.json({
      kpis: {
        totalCollectedPaise: Number(allPayments._sum.amountPaise || 0),
        monthCollectedPaise: Number(monthPayments._sum.amountPaise || 0),
        outstandingPaise,
        openInvoicesCount: openInvoices.length,
        overdueCount,
        advanceReceivedPaise: totalAdvancePaise,
        refundsPaise: Number(refundAgg._sum.amountReceivedPaise || 0),
        creditNotesPaise: Number(creditAgg._sum.amountReceivedPaise || 0),
      },
      recentAdvices: advices,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const adviceType = req.query.adviceType ? String(req.query.adviceType).toUpperCase() : undefined;
    const search = String(req.query.search || '').trim();
    const validTypes = ['RECEIPT', 'REFUND', 'ADJUSTMENT', 'CREDIT_NOTE'];

    const where = {
      ...(customerId ? { customerId } : {}),
      ...(adviceType && validTypes.includes(adviceType) ? { adviceType } : {}),
      ...(search
        ? {
            OR: [
              { adviceNumber: { contains: search, mode: 'insensitive' } },
              { referenceNo: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const advices = await prisma.paymentAdvice.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, code: true, email: true } },
        erpInstance: { select: { id: true, name: true, code: true } },
        recordedByAdmin: { select: { id: true, username: true, displayName: true } },
      },
      orderBy: [{ adviceDate: 'desc' }, { createdAt: 'desc' }],
    });

    return res.json({ advices });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(createAdviceSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const amountPaise = rupeesToPaise(b.amountRupees);
    const adviceDate = b.adviceDate ? parseDateInput(b.adviceDate) : startOfDayUTC(new Date());

    if (amountPaise <= 0 && !b.useAdvanceBalance) {
      return res.status(400).json({ error: 'Enter an amount greater than 0 or enable advance balance adjustment.' });
    }

    const result = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({
        where: { id: b.customerId },
        include: {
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

      const adviceNumber = await allocateAdviceNumber(tx, adviceDate);
      const allocationsApplied = [];
      let totalAllocatedPaise = 0;
      let nextAdvanceBalance = Number(customer.advanceBalancePaise || 0);
      let recordedAdvanceDelta = 0;

      if (b.adviceType === 'RECEIPT' || b.adviceType === 'ADJUSTMENT' || b.adviceType === 'CREDIT_NOTE') {
        const availableFromAdvance = b.useAdvanceBalance ? nextAdvanceBalance : 0;
        let poolPaise = amountPaise + availableFromAdvance;
        let advanceConsumed = 0;

        // Allocate against explicitly chosen invoices first
        const requestedMap = new Map();
        for (const row of b.invoiceAllocations || []) {
          const amt = rupeesToPaise(row.amountRupees);
          if (amt > 0) requestedMap.set(row.invoiceId, (requestedMap.get(row.invoiceId) || 0) + amt);
        }

        const targets = [];
        if (requestedMap.size > 0) {
          for (const [invoiceId, wantPaise] of requestedMap.entries()) {
            const inv = customer.invoices.find((i) => i.id === invoiceId);
            if (!inv) continue;
            targets.push({ inv, capPaise: wantPaise });
          }
        } else if (b.adviceType === 'RECEIPT') {
          // If no invoice selected explicitly, auto-allocate FIFO across open invoices
          for (const inv of customer.invoices) {
            targets.push({ inv, capPaise: Math.max(0, inv.totalPaise - inv.paidPaise) });
          }
        }

        for (const { inv, capPaise } of targets) {
          if (poolPaise <= 0) break;
          const balance = Math.max(0, inv.totalPaise - inv.paidPaise);
          if (balance <= 0) continue;
          const apply = Math.min(poolPaise, balance, capPaise);
          if (apply <= 0) continue;

          if (b.adviceType === 'RECEIPT' || b.adviceType === 'CREDIT_NOTE') {
            await tx.payment.create({
              data: {
                invoiceId: inv.id,
                customerId: customer.id,
                amountPaise: apply,
                method: b.method,
                referenceNo: b.referenceNo ? `${adviceNumber} / ${b.referenceNo}` : adviceNumber,
                paymentDate: adviceDate,
                notes: `[${b.adviceType}] ${b.remarks || adviceNumber}`,
                recordedByAdminId: req.admin.id,
              },
            });
          }

          const newPaid = inv.paidPaise + apply;
          const newStatus = newPaid >= inv.totalPaise ? 'PAID' : 'PARTIAL';
          await tx.invoice.update({
            where: { id: inv.id },
            data: { paidPaise: newPaid, status: newStatus },
          });

          if (newStatus === 'PAID') {
            const prevPaidThrough = customer.paidThroughDate
              ? startOfDayUTC(customer.paidThroughDate)
              : null;
            const periodEnd = startOfDayUTC(inv.periodEnd);
            if (!prevPaidThrough || periodEnd.getTime() > prevPaidThrough.getTime()) {
              await tx.customer.update({
                where: { id: customer.id },
                data: { paidThroughDate: periodEnd },
              });
            }
          }

          allocationsApplied.push({
            invoiceId: inv.id,
            invoiceNumber: inv.invoiceNumber,
            appliedPaise: apply,
            newStatus,
          });
          totalAllocatedPaise += apply;
          poolPaise -= apply;
        }

        if (b.useAdvanceBalance) {
          const fromFresh = Math.min(amountPaise, totalAllocatedPaise);
          advanceConsumed = Math.min(availableFromAdvance, Math.max(0, totalAllocatedPaise - fromFresh));
          nextAdvanceBalance -= advanceConsumed;
        }

        // Unallocated excess from fresh cash receipt goes into customer advance balance
        if (b.adviceType === 'RECEIPT') {
          const leftoverFresh = Math.max(0, amountPaise - Math.min(amountPaise, totalAllocatedPaise));
          nextAdvanceBalance += leftoverFresh;
          recordedAdvanceDelta = leftoverFresh;
        } else if (b.adviceType === 'CREDIT_NOTE') {
          const leftoverCredit = Math.max(0, amountPaise - Math.min(amountPaise, totalAllocatedPaise));
          nextAdvanceBalance += leftoverCredit;
          recordedAdvanceDelta = leftoverCredit;
        }

        await tx.customer.update({
          where: { id: customer.id },
          data: { advanceBalancePaise: Math.max(0, nextAdvanceBalance) },
        });
      } else if (b.adviceType === 'REFUND') {
        if (amountPaise > nextAdvanceBalance) {
          nextAdvanceBalance = 0;
        } else {
          nextAdvanceBalance -= amountPaise;
        }
        await tx.customer.update({
          where: { id: customer.id },
          data: { advanceBalancePaise: nextAdvanceBalance },
        });
      }

      const remainingInvoices = await tx.invoice.findMany({
        where: { customerId: customer.id, status: { in: ['UNPAID', 'PARTIAL'] } },
        select: { totalPaise: true, paidPaise: true },
      });
      const outstandingAfterPaise = remainingInvoices.reduce(
        (s, i) => s + Math.max(0, i.totalPaise - i.paidPaise),
        0
      );

      const advice = await tx.paymentAdvice.create({
        data: {
          adviceNumber,
          customerId: customer.id,
          erpInstanceId: b.erpInstanceId || null,
          adviceDate,
          adviceType: b.adviceType,
          method: b.method,
          referenceNo: b.referenceNo || null,
          amountReceivedPaise: amountPaise,
          allocatedPaise: totalAllocatedPaise,
          advancePaise: recordedAdvanceDelta,
          outstandingAfterPaise,
          allocations: allocationsApplied,
          remarks: b.remarks || null,
          recordedByAdminId: req.admin.id,
        },
        include: {
          customer: { select: { id: true, name: true, code: true, advanceBalancePaise: true } },
          erpInstance: { select: { id: true, name: true, code: true } },
        },
      });

      await logAudit({
        req,
        action: 'PAYMENT_ADVICE_CREATED',
        entityType: 'PaymentAdvice',
        entityId: advice.id,
        details: {
          adviceNumber,
          customerName: customer.name,
          adviceType: b.adviceType,
          amountPaise,
          allocatedPaise: totalAllocatedPaise,
          advancePaise: recordedAdvanceDelta,
          method: b.method,
        },
        tx,
      });

      return advice;
    });

    return res.status(201).json({ advice: result });
  } catch (err) {
    return next(err);
  }
});

router.get('/outstanding', async (_req, res, next) => {
  try {
    const today = startOfDayUTC(new Date());
    const invoices = await prisma.invoice.findMany({
      where: { status: { in: ['UNPAID', 'PARTIAL'] } },
      include: {
        customer: {
          select: { id: true, name: true, code: true, email: true, graceDays: true, advanceBalancePaise: true },
        },
      },
      orderBy: { dueDate: 'asc' },
    });

    const grouped = new Map();
    for (const inv of invoices) {
      const balance = Math.max(0, inv.totalPaise - inv.paidPaise);
      const graceEnd = addDaysUTC(inv.dueDate, inv.customer?.graceDays ?? 7);
      const daysOverdue = Math.max(0, diffDaysUTC(today, inv.dueDate));
      const isPastGrace = today.getTime() > graceEnd.getTime();
      const entry = grouped.get(inv.customerId) || {
        customerId: inv.customerId,
        customerName: inv.customer.name,
        code: inv.customer.code,
        email: inv.customer.email,
        advanceBalancePaise: inv.customer.advanceBalancePaise || 0,
        outstandingPaise: 0,
        overdueCount: 0,
        isPastGrace: false,
        invoices: [],
      };
      entry.outstandingPaise += balance;
      if (daysOverdue > 0) entry.overdueCount += 1;
      if (isPastGrace) entry.isPastGrace = true;
      entry.invoices.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        dueDate: inv.dueDate,
        finalDate: graceEnd,
        totalPaise: inv.totalPaise,
        paidPaise: inv.paidPaise,
        balancePaise: balance,
        status: inv.status,
        daysOverdue,
        isPastGrace,
      });
      grouped.set(inv.customerId, entry);
    }

    return res.json({
      outstanding: [...grouped.values()].sort((a, b) => b.outstandingPaise - a.outstandingPaise),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/ledger/:customerId', async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { id: req.params.customerId },
      include: {
        invoices: { where: { status: { not: 'VOID' } }, orderBy: { issueDate: 'asc' } },
        payments: {
          include: { invoice: { select: { invoiceNumber: true } } },
          orderBy: { paymentDate: 'asc' },
        },
        paymentAdvices: { orderBy: { adviceDate: 'asc' } },
      },
    });
    if (!customer) return res.status(404).json({ error: 'Company not found' });

    const entries = [];
    for (const inv of customer.invoices) {
      entries.push({
        id: `inv-${inv.id}`,
        date: inv.issueDate,
        type: 'INVOICE',
        reference: inv.invoiceNumber,
        description: `${inv.billingCycle.replace('_', ' ')} invoice (${inv.status})`,
        debitPaise: inv.totalPaise,
        creditPaise: 0,
      });
    }
    for (const p of customer.payments) {
      entries.push({
        id: `pay-${p.id}`,
        date: p.paymentDate,
        type: 'PAYMENT',
        reference: p.referenceNo || p.invoice?.invoiceNumber || 'PAYMENT',
        description: `${p.method} received against ${p.invoice?.invoiceNumber || 'invoice'}`,
        debitPaise: 0,
        creditPaise: p.amountPaise,
      });
    }
    for (const a of customer.paymentAdvices) {
      if (a.adviceType === 'REFUND') {
        entries.push({
          id: `adv-${a.id}`,
          date: a.adviceDate,
          type: 'REFUND',
          reference: a.adviceNumber,
          description: `Refund (${a.method})${a.remarks ? ` — ${a.remarks}` : ''}`,
          debitPaise: a.amountReceivedPaise,
          creditPaise: 0,
        });
      }
    }

    entries.sort((a, b) => new Date(a.date) - new Date(b.date));
    let runningBalancePaise = 0;
    const ledger = entries.map((e) => {
      runningBalancePaise += e.debitPaise - e.creditPaise;
      return { ...e, runningBalancePaise };
    });

    return res.json({
      customer: {
        id: customer.id,
        name: customer.name,
        code: customer.code,
        advanceBalancePaise: customer.advanceBalancePaise || 0,
      },
      totalBilledPaise: entries.reduce((s, e) => s + e.debitPaise, 0),
      totalPaidPaise: entries.reduce((s, e) => s + e.creditPaise, 0),
      closingBalancePaise: runningBalancePaise,
      ledger,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
