const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { rupeesToPaise } = require('../lib/money');
const { formatDateISO, parseDateInput, startOfDayUTC } = require('../lib/dates');
const {
  INDIAN_GST_STATES,
  calculateProration,
  determineGstSplit,
  recommendMandateRail,
} = require('../lib/gstStates');
const { getGatewayStatus } = require('../services/paymentGateway');
const { generateCreditNotePdfBuffer } = require('../services/invoicePdf');
const { runPreDebitNotices } = require('../services/scheduler');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const complianceSettingsSchema = z.object({
  issuerStateCode: z.string().trim().regex(/^\d{2}$/, 'State code must be 2 digits'),
  issuerGstin: z.string().trim().max(20).optional().nullable(),
  defaultSacCode: z.string().trim().min(4).max(10),
  preDebitNoticeHours: z.coerce.number().int().min(24).max(168),
  maxDunningRetries: z.coerce.number().int().min(1).max(10),
  dunningRetryIntervalHours: z.coerce.number().int().min(6).max(240),
  upiAutopayLimitRupees: z.coerce.number().min(100).max(100000),
});

const createCreditNoteSchema = z.object({
  invoiceId: z.string().min(1, 'Original invoice is required'),
  amountRupees: z.coerce.number().positive('Credit taxable amount must be positive').max(100000000),
  reason: z.enum(['PRORATION_DOWNGRADE', 'REFUND', 'BILLING_ERROR', 'GOODWILL', 'PLAN_CHANGE']).default('PRORATION_DOWNGRADE'),
  applyMode: z.enum(['INVOICE', 'ADVANCE', 'NONE']).default('INVOICE'),
  notes: z.string().trim().max(1000).optional().nullable(),
  issueDate: z.string().optional(),
});

const createDunningSchema = z.object({
  invoiceId: z.string().min(1, 'Invoice is required'),
  rail: z.enum(['UPI_AUTOPAY', 'ENACH', 'CARD_EMANDATE', 'MANUAL']).default('UPI_AUTOPAY'),
  status: z.enum(['FAILED', 'OPTED_OUT', 'SCHEDULED', 'SUCCEEDED']).default('FAILED'),
  failureReason: z.string().trim().max(250).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const updateDunningSchema = z.object({
  status: z.enum(['SCHEDULED', 'SUCCEEDED', 'FAILED', 'OPTED_OUT', 'SKIPPED']),
  failureReason: z.string().trim().max(250).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const prorationSchema = z.object({
  customerId: z.string().min(1, 'Company is required'),
  oldMonthlyRupees: z.coerce.number().min(0).max(10000000),
  newMonthlyRupees: z.coerce.number().min(0).max(10000000),
  cycleDays: z.coerce.number().int().min(1).max(366).default(30),
  remainingDays: z.coerce.number().int().min(0).max(366).default(20),
  timing: z.enum(['IMMEDIATE', 'NEXT_INVOICE', 'CYCLE_END']).default('IMMEDIATE'),
  invoiceId: z.string().optional().nullable(),
  summary: z.string().trim().max(300).optional().nullable(),
});

function escapeCsvCell(val) {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

async function allocateCreditNoteNumber(tx, issueDate) {
  const d = startOfDayUTC(issueDate);
  const ym = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = `CN-${ym}-`;
  const last = await tx.creditNote.findFirst({
    where: { creditNoteNumber: { startsWith: prefix } },
    orderBy: { creditNoteNumber: 'desc' },
    select: { creditNoteNumber: true },
  });
  let seq = 1;
  if (last?.creditNoteNumber) {
    const parsed = Number.parseInt(last.creditNoteNumber.slice(prefix.length), 10);
    if (Number.isFinite(parsed)) seq = parsed + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

async function getSettings() {
  return prisma.billingSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: { id: 'default' },
  });
}

// 1. Settings + GST States + Razorpay readiness
router.get('/settings', async (_req, res, next) => {
  try {
    const settings = await getSettings();
    return res.json({
      settings: {
        ...settings,
        gstPercent: Number(settings.gstPercent),
        upiAutopayLimitRupees: Number(settings.upiAutopayLimitPaise || 1500000) / 100,
      },
      states: INDIAN_GST_STATES,
      gateway: getGatewayStatus(),
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/settings', validate(complianceSettingsSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const settings = await prisma.billingSettings.upsert({
      where: { id: 'default' },
      update: {
        issuerStateCode: b.issuerStateCode,
        issuerGstin: b.issuerGstin || null,
        defaultSacCode: b.defaultSacCode,
        preDebitNoticeHours: b.preDebitNoticeHours,
        maxDunningRetries: b.maxDunningRetries,
        dunningRetryIntervalHours: b.dunningRetryIntervalHours,
        upiAutopayLimitPaise: rupeesToPaise(b.upiAutopayLimitRupees),
      },
      create: {
        id: 'default',
        issuerStateCode: b.issuerStateCode,
        issuerGstin: b.issuerGstin || null,
        defaultSacCode: b.defaultSacCode,
        preDebitNoticeHours: b.preDebitNoticeHours,
        maxDunningRetries: b.maxDunningRetries,
        dunningRetryIntervalHours: b.dunningRetryIntervalHours,
        upiAutopayLimitPaise: rupeesToPaise(b.upiAutopayLimitRupees),
      },
    });
    await logAudit({
      req,
      action: 'COMPLIANCE_SETTINGS_UPDATED',
      entityType: 'BillingSettings',
      entityId: 'default',
      details: b,
    });
    return res.json({
      settings: {
        ...settings,
        gstPercent: Number(settings.gstPercent),
        upiAutopayLimitRupees: settings.upiAutopayLimitPaise / 100,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// 2. Linked GST Credit Notes
router.get('/credit-notes', async (req, res, next) => {
  try {
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const creditNotes = await prisma.creditNote.findMany({
      where: customerId ? { customerId } : undefined,
      include: {
        customer: { select: { id: true, name: true, code: true, gstin: true, stateCode: true } },
        invoice: { select: { id: true, invoiceNumber: true, totalPaise: true, paidPaise: true, status: true } },
      },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    return res.json({ creditNotes });
  } catch (err) {
    return next(err);
  }
});

router.post('/credit-notes', validate(createCreditNoteSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const issueDate = b.issueDate ? parseDateInput(b.issueDate) : startOfDayUTC(new Date());
    const subtotalPaise = rupeesToPaise(b.amountRupees);

    const created = await prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.findUnique({
        where: { id: b.invoiceId },
        include: { customer: true },
      });
      if (!inv) {
        const err = new Error('Original invoice not found');
        err.status = 404;
        throw err;
      }
      if (inv.status === 'VOID') {
        const err = new Error('Cannot issue a credit note against a VOID invoice');
        err.status = 400;
        throw err;
      }

      const settings = await tx.billingSettings.findUnique({ where: { id: 'default' } });
      const gstSplit = determineGstSplit({
        subtotalPaise,
        gstPercent: Number(inv.gstPercent ?? settings?.gstPercent ?? env.GST_PERCENT ?? 18),
        issuerStateCode: settings?.issuerStateCode || '33',
        customerStateCode: inv.placeOfSupplyStateCode || inv.customer.stateCode || null,
        customerGstin: inv.customer.gstin || null,
        isExport: Boolean(inv.customer.isExport || inv.supplyType === 'EXPORT_ZERO_RATED'),
      });
      const totalPaise = subtotalPaise + gstSplit.gstAmountPaise;
      const creditNoteNumber = await allocateCreditNoteNumber(tx, issueDate);

      let appliedPaise = 0;
      let appliedMode = 'NONE';
      let status = 'ISSUED';

      if (b.applyMode === 'INVOICE' && (inv.status === 'UNPAID' || inv.status === 'PARTIAL')) {
        const balance = Math.max(0, inv.totalPaise - inv.paidPaise);
        const applyToInv = Math.min(balance, totalPaise);
        if (applyToInv > 0) {
          const newPaid = inv.paidPaise + applyToInv;
          await tx.invoice.update({
            where: { id: inv.id },
            data: { paidPaise: newPaid, status: newPaid >= inv.totalPaise ? 'PAID' : 'PARTIAL' },
          });
          appliedPaise = applyToInv;
          appliedMode = 'INVOICE';
          status = 'APPLIED';
        }
        const leftover = totalPaise - applyToInv;
        if (leftover > 0) {
          await tx.customer.update({
            where: { id: inv.customerId },
            data: { advanceBalancePaise: { increment: leftover } },
          });
          appliedPaise = totalPaise;
          appliedMode = applyToInv > 0 ? 'INVOICE+ADVANCE' : 'ADVANCE';
          status = 'APPLIED';
        }
      } else if (b.applyMode === 'ADVANCE' || b.applyMode === 'INVOICE') {
        await tx.customer.update({
          where: { id: inv.customerId },
          data: { advanceBalancePaise: { increment: totalPaise } },
        });
        appliedPaise = totalPaise;
        appliedMode = 'ADVANCE';
        status = 'APPLIED';
      }

      const cn = await tx.creditNote.create({
        data: {
          creditNoteNumber,
          invoiceId: inv.id,
          customerId: inv.customerId,
          issueDate,
          reason: b.reason,
          notes: b.notes || null,
          supplyType: gstSplit.supplyType,
          sacCode: inv.sacCode || settings?.defaultSacCode || '998314',
          subtotalPaise,
          gstPercent: gstSplit.gstPercent,
          cgstPaise: gstSplit.cgstPaise,
          sgstPaise: gstSplit.sgstPaise,
          igstPaise: gstSplit.igstPaise,
          totalPaise,
          appliedPaise,
          appliedMode,
          status,
          createdByAdminId: req.admin.id,
        },
        include: {
          customer: { select: { id: true, name: true, code: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
        },
      });

      await logAudit({
        req,
        action: 'CREDIT_NOTE_CREATED',
        entityType: 'CreditNote',
        entityId: cn.id,
        details: {
          creditNoteNumber,
          invoiceNumber: inv.invoiceNumber,
          customerName: inv.customer.name,
          reason: b.reason,
          totalPaise,
          appliedMode,
        },
        tx,
      });

      return cn;
    });

    return res.status(201).json({ creditNote: created });
  } catch (err) {
    return next(err);
  }
});

router.get('/credit-notes/:id/pdf', async (req, res, next) => {
  try {
    const cn = await prisma.creditNote.findUnique({
      where: { id: req.params.id },
      include: { customer: true, invoice: true },
    });
    if (!cn) return res.status(404).json({ error: 'Credit note not found' });
    const settings = await getSettings();
    const pdf = await generateCreditNotePdfBuffer(
      cn,
      cn.customer,
      {
        name: env.COMPANY_NAME,
        gstin: settings.issuerGstin || env.COMPANY_GSTIN || '',
        stateCode: settings.issuerStateCode,
        sacCode: settings.defaultSacCode,
      },
      cn.invoice
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${cn.creditNoteNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
});

// 3. Dunning, 24h Pre-Debit Alerts, ₹15k Rail Check & Voluntary/Involuntary Churn Metrics
router.get('/dunning', async (_req, res, next) => {
  try {
    const settings = await getSettings();
    const [attempts, openInvoices, suspendedCustomers] = await Promise.all([
      prisma.dunningAttempt.findMany({
        include: {
          customer: { select: { id: true, name: true, code: true, email: true, mandateStatus: true, preferredMandateRail: true } },
          invoice: { select: { id: true, invoiceNumber: true, totalPaise: true, paidPaise: true, dueDate: true, status: true, recommendedRail: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 100,
      }),
      prisma.invoice.findMany({
        where: { status: { in: ['UNPAID', 'PARTIAL'] } },
        include: { customer: { select: { id: true, name: true, mandateStatus: true, preferredMandateRail: true, graceDays: true } } },
        orderBy: { dueDate: 'asc' },
      }),
      prisma.customer.findMany({
        where: { status: 'SUSPENDED' },
        select: { id: true, name: true, churnType: true, churnReason: true, churnedAt: true },
      }),
    ]);

    const debitAttempts = attempts.filter((a) => a.attemptNo > 0);
    const failedCount = debitAttempts.filter((a) => a.status === 'FAILED' || a.status === 'OPTED_OUT').length;
    const recoveredCount = debitAttempts.filter((a) => a.status === 'SUCCEEDED').length;
    const totalAttempts = debitAttempts.length;
    const failedRatePct = totalAttempts > 0 ? Math.round((failedCount / totalAttempts) * 100) : 0;
    const recoveryRatePct = failedCount + recoveredCount > 0 ? Math.round((recoveredCount / (failedCount + recoveredCount)) * 100) : 0;

    const limitPaise = Number(settings.upiAutopayLimitPaise || 1500000);
    const highValueInvoices = openInvoices
      .filter((i) => Math.max(0, i.totalPaise - i.paidPaise) > limitPaise)
      .map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        customerName: i.customer?.name || '-',
        balancePaise: Math.max(0, i.totalPaise - i.paidPaise),
        dueDate: i.dueDate,
        recommendedRail: 'ENACH',
      }));

    return res.json({
      metrics: {
        totalAttempts,
        failedCount,
        recoveredCount,
        failedRatePct,
        recoveryRatePct,
        preDebitSentCount: attempts.filter((a) => a.status === 'SENT_NOTICE').length,
        openAwaitingNoticeCount: openInvoices.filter((i) => !i.preDebitNoticedAt).length,
        highValueEnachCount: highValueInvoices.length,
        upiAutopayLimitPaise: limitPaise,
        voluntaryChurnCount: suspendedCustomers.filter((c) => c.churnType === 'VOLUNTARY').length,
        involuntaryChurnCount: suspendedCustomers.filter((c) => c.churnType === 'INVOLUNTARY').length,
        unclassifiedChurnCount: suspendedCustomers.filter((c) => !c.churnType).length,
      },
      attempts,
      highValueInvoices,
      openInvoices: openInvoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        customerId: i.customerId,
        customerName: i.customer?.name || '-',
        balancePaise: Math.max(0, i.totalPaise - i.paidPaise),
        dueDate: i.dueDate,
        preDebitNoticedAt: i.preDebitNoticedAt,
        recommendedRail: recommendMandateRail(Math.max(0, i.totalPaise - i.paidPaise), limitPaise),
      })),
      gateway: getGatewayStatus(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/dunning/pre-debit/run', async (_req, res, next) => {
  try {
    const result = await runPreDebitNotices();
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/dunning/attempts', validate(createDunningSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const settings = await getSettings();
    const result = await prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id: b.invoiceId }, include: { customer: true } });
      if (!inv) {
        const err = new Error('Invoice not found');
        err.status = 404;
        throw err;
      }

      const prevMax = await tx.dunningAttempt.count({ where: { invoiceId: inv.id, attemptNo: { gt: 0 } } });
      const attemptNo = prevMax + 1;
      const now = new Date();
      const attempt = await tx.dunningAttempt.create({
        data: {
          invoiceId: inv.id,
          customerId: inv.customerId,
          attemptNo,
          rail: b.rail,
          status: b.status,
          failureReason: b.failureReason || null,
          scheduledFor: now,
          executedAt: b.status === 'SCHEDULED' ? null : now,
          resolvedAt: b.status === 'SUCCEEDED' ? now : null,
          notes: b.notes || null,
        },
        include: {
          customer: { select: { id: true, name: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
        },
      });

      let nextRetry = null;
      if (b.status === 'FAILED' && attemptNo < settings.maxDunningRetries) {
        const nextAt = new Date(now.getTime() + settings.dunningRetryIntervalHours * 3600000);
        nextRetry = await tx.dunningAttempt.create({
          data: {
            invoiceId: inv.id,
            customerId: inv.customerId,
            attemptNo: attemptNo + 1,
            rail: b.rail,
            status: 'SCHEDULED',
            scheduledFor: nextAt,
            notes: `Auto-scheduled retry #${attemptNo + 1} (${settings.dunningRetryIntervalHours}h backoff)`,
          },
        });
      } else if (b.status === 'FAILED' && attemptNo >= settings.maxDunningRetries) {
        await tx.customer.update({
          where: { id: inv.customerId },
          data: {
            churnType: 'INVOLUNTARY',
            churnReason: b.failureReason || `Exhausted ${settings.maxDunningRetries} dunning retries on ${inv.invoiceNumber}`,
          },
        });
      }

      await logAudit({
        req,
        action: `DUNNING_${b.status}`,
        entityType: 'DunningAttempt',
        entityId: attempt.id,
        details: { invoiceNumber: inv.invoiceNumber, attemptNo, rail: b.rail, failureReason: b.failureReason },
        tx,
      });

      return { attempt, nextRetry };
    });
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

router.patch('/dunning/attempts/:id', validate(updateDunningSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const now = new Date();
    const updated = await prisma.dunningAttempt.update({
      where: { id: req.params.id },
      data: {
        status: b.status,
        failureReason: b.failureReason ?? undefined,
        notes: b.notes ?? undefined,
        executedAt: b.status !== 'SCHEDULED' ? now : undefined,
        resolvedAt: b.status === 'SUCCEEDED' || b.status === 'SKIPPED' ? now : undefined,
      },
    });
    await logAudit({
      req,
      action: 'DUNNING_UPDATED',
      entityType: 'DunningAttempt',
      entityId: updated.id,
      details: b,
    });
    return res.json({ attempt: updated });
  } catch (err) {
    return next(err);
  }
});

// 4. Mid-Cycle Upgrade / Downgrade Proration Wizard
router.get('/proration/events', async (_req, res, next) => {
  try {
    const events = await prisma.planChangeEvent.findMany({
      include: { customer: { select: { id: true, name: true, code: true } } },
      orderBy: [{ createdAt: 'desc' }],
      take: 50,
    });
    return res.json({ events });
  } catch (err) {
    return next(err);
  }
});

router.post('/proration/preview', validate(prorationSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const [customer, settings] = await Promise.all([
      prisma.customer.findUnique({ where: { id: b.customerId } }),
      getSettings(),
    ]);
    if (!customer) return res.status(404).json({ error: 'Company not found' });
    const calc = calculateProration({
      oldMonthlyPaise: rupeesToPaise(b.oldMonthlyRupees),
      newMonthlyPaise: rupeesToPaise(b.newMonthlyRupees),
      cycleDays: b.cycleDays,
      remainingDays: b.remainingDays,
      gstPercent: Number(settings.gstPercent ?? env.GST_PERCENT ?? 18),
      issuerStateCode: settings.issuerStateCode,
      customerStateCode: customer.stateCode,
      customerGstin: customer.gstin,
      isExport: customer.isExport,
    });
    return res.json({ preview: calc, customer: { id: customer.id, name: customer.name } });
  } catch (err) {
    return next(err);
  }
});

router.post('/proration/apply', validate(prorationSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const settings = await getSettings();
    const today = startOfDayUTC(new Date());

    const result = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: b.customerId } });
      if (!customer) {
        const err = new Error('Company not found');
        err.status = 404;
        throw err;
      }

      const calc = calculateProration({
        oldMonthlyPaise: rupeesToPaise(b.oldMonthlyRupees),
        newMonthlyPaise: rupeesToPaise(b.newMonthlyRupees),
        cycleDays: b.cycleDays,
        remainingDays: b.remainingDays,
        gstPercent: Number(settings.gstPercent ?? env.GST_PERCENT ?? 18),
        issuerStateCode: settings.issuerStateCode,
        customerStateCode: customer.stateCode,
        customerGstin: customer.gstin,
        isExport: customer.isExport,
      });

      let creditNoteId = null;
      if (b.timing === 'IMMEDIATE' && calc.netDeltaPaise < 0) {
        const targetInv = b.invoiceId
          ? await tx.invoice.findUnique({ where: { id: b.invoiceId } })
          : await tx.invoice.findFirst({
              where: { customerId: customer.id, status: { not: 'VOID' } },
              orderBy: { issueDate: 'desc' },
            });
        if (targetInv) {
          const cnNum = await allocateCreditNoteNumber(tx, today);
          const cn = await tx.creditNote.create({
            data: {
              creditNoteNumber: cnNum,
              invoiceId: targetInv.id,
              customerId: customer.id,
              issueDate: today,
              reason: 'PRORATION_DOWNGRADE',
              notes: b.summary || `Downgrade proration credit (${b.remainingDays}/${b.cycleDays} days remaining)`,
              supplyType: calc.supplyType,
              sacCode: settings.defaultSacCode,
              subtotalPaise: Math.abs(calc.netDeltaPaise),
              gstPercent: calc.gstPercent,
              cgstPaise: Math.abs(calc.cgstPaise),
              sgstPaise: Math.abs(calc.sgstPaise),
              igstPaise: Math.abs(calc.igstPaise),
              totalPaise: Math.abs(calc.totalDeltaPaise),
              appliedPaise: Math.abs(calc.totalDeltaPaise),
              appliedMode: 'ADVANCE',
              status: 'APPLIED',
              createdByAdminId: req.admin.id,
            },
          });
          creditNoteId = cn.id;
          await tx.customer.update({
            where: { id: customer.id },
            data: { advanceBalancePaise: { increment: Math.abs(calc.totalDeltaPaise) } },
          });
        }
      }

      const event = await tx.planChangeEvent.create({
        data: {
          customerId: customer.id,
          changeType: calc.changeType,
          timing: b.timing,
          effectiveDate: today,
          cycleDays: calc.cycleDays,
          remainingDays: calc.remainingDays,
          oldMonthlyPaise: calc.oldMonthlyPaise,
          newMonthlyPaise: calc.newMonthlyPaise,
          creditPaise: calc.creditPaise,
          chargePaise: calc.chargePaise,
          netDeltaPaise: calc.netDeltaPaise,
          gstPaise: calc.gstPaise,
          totalDeltaPaise: calc.totalDeltaPaise,
          invoiceId: b.invoiceId || null,
          creditNoteId,
          summary:
            b.summary ||
            `${calc.changeType}: ₹${b.oldMonthlyRupees}/mo -> ₹${b.newMonthlyRupees}/mo (${b.remainingDays}/${b.cycleDays}d, ${b.timing})`,
          createdByAdminId: req.admin.id,
        },
        include: { customer: { select: { id: true, name: true } } },
      });

      await logAudit({
        req,
        action: 'PLAN_PRORATION_APPLIED',
        entityType: 'PlanChangeEvent',
        entityId: event.id,
        details: { customerName: customer.name, changeType: calc.changeType, timing: b.timing, netDeltaPaise: calc.netDeltaPaise, creditNoteId },
        tx,
      });

      return { event, creditNoteId, preview: calc };
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

// 5. Tally / Zoho Books Accounting GST CSV Export
router.get('/export/tally-csv', async (_req, res, next) => {
  try {
    const [invoices, creditNotes] = await Promise.all([
      prisma.invoice.findMany({
        where: { status: { not: 'VOID' } },
        include: { customer: true },
        orderBy: { issueDate: 'asc' },
      }),
      prisma.creditNote.findMany({
        include: { customer: true, invoice: { select: { invoiceNumber: true } } },
        orderBy: { issueDate: 'asc' },
      }),
    ]);

    const headers = [
      'Voucher Type',
      'Voucher No',
      'Date',
      'Customer',
      'GSTIN',
      'Place of Supply',
      'Supply Type',
      'SAC Code',
      'Taxable Value (INR)',
      'CGST (INR)',
      'SGST (INR)',
      'IGST (INR)',
      'Total (INR)',
      'Status',
      'Original Invoice Ref',
    ];

    const rows = [];
    for (const inv of invoices) {
      const cgst = inv.cgstPaise || (inv.supplyType === 'INTER_STATE' ? 0 : Math.round(inv.gstAmountPaise / 2));
      const sgst = inv.sgstPaise || (inv.supplyType === 'INTER_STATE' ? 0 : inv.gstAmountPaise - cgst);
      const igst = inv.igstPaise || (inv.supplyType === 'INTER_STATE' ? inv.gstAmountPaise : 0);
      rows.push([
        'Sales Invoice',
        inv.invoiceNumber,
        formatDateISO(inv.issueDate),
        inv.customer?.name || '',
        inv.customer?.gstin || '',
        inv.placeOfSupplyStateCode || inv.customer?.stateCode || '',
        inv.supplyType,
        inv.sacCode || '998314',
        (inv.subtotalPaise / 100).toFixed(2),
        (cgst / 100).toFixed(2),
        (sgst / 100).toFixed(2),
        (igst / 100).toFixed(2),
        (inv.totalPaise / 100).toFixed(2),
        inv.status,
        '',
      ]);
    }
    for (const cn of creditNotes) {
      rows.push([
        'Credit Note',
        cn.creditNoteNumber,
        formatDateISO(cn.issueDate),
        cn.customer?.name || '',
        cn.customer?.gstin || '',
        cn.customer?.stateCode || '',
        cn.supplyType,
        cn.sacCode || '998314',
        (-cn.subtotalPaise / 100).toFixed(2),
        (-cn.cgstPaise / 100).toFixed(2),
        (-cn.sgstPaise / 100).toFixed(2),
        (-cn.igstPaise / 100).toFixed(2),
        (-cn.totalPaise / 100).toFixed(2),
        cn.status,
        cn.invoice?.invoiceNumber || '',
      ]);
    }

    const csv = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => r.map(escapeCsvCell).join(',')),
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="gst-accounting-export-${formatDateISO(new Date())}.csv"`);
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
