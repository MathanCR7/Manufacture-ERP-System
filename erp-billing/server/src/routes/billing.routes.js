const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const { parseDateInput, startOfDayUTC, addDaysUTC } = require('../lib/dates');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');
const {
  previewCustomerInvoice,
  generateCustomerInvoice,
  generateDueInvoices,
} = require('../services/invoiceService');
const { generateInvoicePdfBuffer } = require('../services/invoicePdf');
const { sendInvoiceEmail } = require('../services/mailer');
const { sendCustomerRenewalReminder, runDueRenewalReminders } = require('../services/scheduler');

const router = express.Router();

const billingMethodEnum = z.enum(['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE']);
const billingCycleEnum = z.enum([
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'TWO_YEARLY',
  'THREE_YEARLY',
  'CUSTOM',
]);

const generateBodySchema = z.object({
  periodStart: z.string().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  billingCycleOverride: billingCycleEnum.optional().nullable(),
  customMonthsOverride: z.coerce.number().int().min(1).max(60).optional().nullable(),
  billingMethodOverride: billingMethodEnum.optional().nullable(),
  selectedUserIds: z.array(z.string()).optional().nullable(),
  selectedRoleIds: z.array(z.string()).optional().nullable(),
  baseFeeOverrideRupees: z.coerce.number().min(0).max(10000000).optional().nullable(),
  includeSetupFee: z.boolean().optional().nullable(),
  setupFeeOverrideRupees: z.coerce.number().min(0).max(10000000).optional().nullable(),
  hostingFeeOverrideRupees: z.coerce.number().min(0).max(10000000).optional().nullable(),
  storageAddonOverrideRupees: z.coerce.number().min(0).max(10000000).optional().nullable(),
  proRataDays: z.coerce.number().int().min(1).max(31).optional().nullable(),
  proRataTotalDays: z.coerce.number().int().min(1).max(31).optional().nullable(),
  lateFeeRupees: z.coerce.number().min(0).max(1000000).optional().nullable(),
  couponCode: z.string().trim().max(40).optional().nullable(),
  negotiatedDiscountPercent: z.coerce.number().min(0).max(100).optional().nullable(),
  creditAdjustmentRupees: z.coerce.number().min(0).max(10000000).optional().nullable(),
});

const voidBodySchema = z.object({
  reason: z.string().trim().min(3, 'Provide a reason for voiding this invoice').max(400),
});

const emailBodySchema = z.object({
  to: z.string().trim().email('Valid recipient email required').optional(),
});

function formatInvoice(inv) {
  const balancePaise =
    inv.status === 'VOID' ? 0 : Math.max(0, Number(inv.totalPaise || 0) - Number(inv.paidPaise || 0));
  return {
    ...inv,
    gstPercent: Number(inv.gstPercent),
    balancePaise,
  };
}

router.get('/preview/:customerId', async (req, res, next) => {
  try {
    const q = req.query;
    const periodStart = q.periodStart ? parseDateInput(String(q.periodStart)) : undefined;
    const rawMethod = q.billingMethod ? String(q.billingMethod).toUpperCase() : null;
    const validMethods = ['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE'];
    const billingMethodOverride = rawMethod && validMethods.includes(rawMethod) ? rawMethod : null;

    const rawCycle = q.billingCycle ? String(q.billingCycle).toUpperCase() : null;
    const validCycles = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'TWO_YEARLY', 'THREE_YEARLY', 'CUSTOM'];
    const billingCycleOverride = rawCycle && validCycles.includes(rawCycle) ? rawCycle : null;
    const customMonthsOverride = q.customMonths ? Number(q.customMonths) : null;

    const selectedUserIds =
      q.selectedUserIds !== undefined
        ? String(q.selectedUserIds).split(',').map((s) => s.trim()).filter(Boolean)
        : null;
    const selectedRoleIds =
      q.selectedRoleIds !== undefined
        ? String(q.selectedRoleIds).split(',').map((s) => s.trim()).filter(Boolean)
        : null;
    const toOptPaise = (v) => (v !== undefined && v !== '' && v !== null ? rupeesToPaise(Number(v)) : null);

    const preview = await previewCustomerInvoice(req.params.customerId, {
      periodStart,
      billingCycleOverride,
      customMonthsOverride,
      billingMethodOverride,
      selectedUserIds,
      selectedRoleIds,
      baseFeeOverridePaise: toOptPaise(q.baseFeeOverrideRupees),
      includeSetupFee: q.includeSetupFee === 'true' ? true : q.includeSetupFee === 'false' ? false : null,
      setupFeeOverridePaise: toOptPaise(q.setupFeeOverrideRupees),
      hostingFeeOverridePaise: toOptPaise(q.hostingFeeOverrideRupees),
      storageAddonOverridePaise: toOptPaise(q.storageAddonOverrideRupees),
      proRataDays: q.proRataDays ? Number(q.proRataDays) : null,
      proRataTotalDays: q.proRataTotalDays ? Number(q.proRataTotalDays) : null,
      lateFeePaise: q.lateFeeRupees ? rupeesToPaise(Number(q.lateFeeRupees)) : 0,
      couponCode: q.couponCode ? String(q.couponCode).trim() : null,
      negotiatedDiscountPercent: q.negotiatedDiscountPercent ? Number(q.negotiatedDiscountPercent) : 0,
      creditAdjustmentPaise: q.creditAdjustmentRupees ? rupeesToPaise(Number(q.creditAdjustmentRupees)) : 0,
    });
    return res.json({ preview });
  } catch (err) {
    return next(err);
  }
});

router.get('/invoices', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const status = req.query.status ? String(req.query.status).toUpperCase() : undefined;
    const billingCycle = req.query.billingCycle ? String(req.query.billingCycle).toUpperCase() : undefined;
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const validStatuses = ['DRAFT', 'UNPAID', 'PARTIAL', 'PAID', 'VOID'];
    const validCycles = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'TWO_YEARLY', 'THREE_YEARLY', 'CUSTOM'];

    const where = {
      ...(customerId ? { customerId } : {}),
      ...(status && validStatuses.includes(status) ? { status } : {}),
      ...(billingCycle && validCycles.includes(billingCycle) ? { billingCycle } : {}),
      ...(search
        ? {
            OR: [
              { invoiceNumber: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        customer: { select: { id: true, code: true, name: true, email: true, graceDays: true, status: true } },
        payments: { orderBy: { paymentDate: 'desc' } },
      },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });

    const today = startOfDayUTC(new Date());
    return res.json({
      invoices: invoices.map((inv) => {
        const formatted = formatInvoice(inv);
        const graceEnd = addDaysUTC(inv.dueDate, inv.customer?.graceDays ?? 7);
        const isOverdue =
          (inv.status === 'UNPAID' || inv.status === 'PARTIAL') &&
          today.getTime() > startOfDayUTC(inv.dueDate).getTime();
        const isPastGrace =
          (inv.status === 'UNPAID' || inv.status === 'PARTIAL') && today.getTime() > graceEnd.getTime();
        return { ...formatted, isOverdue, isPastGrace };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/invoices/:id', async (req, res, next) => {
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id: req.params.id },
      include: {
        customer: true,
        payments: {
          orderBy: { paymentDate: 'desc' },
          include: { recordedByAdmin: { select: { id: true, username: true, displayName: true } } },
        },
        createdByAdmin: { select: { id: true, username: true, displayName: true } },
      },
    });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    return res.json({ invoice: formatInvoice(invoice) });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/generate/:customerId', validate(generateBodySchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const periodStart = b.periodStart ? parseDateInput(b.periodStart) : undefined;
    const optPaise = (v) => (typeof v === 'number' ? rupeesToPaise(v) : null);
    const invoice = await generateCustomerInvoice(req.params.customerId, {
      periodStart,
      notes: b.notes,
      admin: req.admin,
      req,
      billingCycleOverride: b.billingCycleOverride || null,
      customMonthsOverride: b.customMonthsOverride || null,
      billingMethodOverride: b.billingMethodOverride || null,
      selectedUserIds: b.selectedUserIds || null,
      selectedRoleIds: b.selectedRoleIds || null,
      baseFeeOverridePaise: optPaise(b.baseFeeOverrideRupees),
      includeSetupFee: b.includeSetupFee ?? null,
      setupFeeOverridePaise: optPaise(b.setupFeeOverrideRupees),
      hostingFeeOverridePaise: optPaise(b.hostingFeeOverrideRupees),
      storageAddonOverridePaise: optPaise(b.storageAddonOverrideRupees),
      proRataDays: b.proRataDays || null,
      proRataTotalDays: b.proRataTotalDays || null,
      lateFeePaise: typeof b.lateFeeRupees === 'number' ? rupeesToPaise(b.lateFeeRupees) : 0,
      couponCode: b.couponCode || null,
      negotiatedDiscountPercent: b.negotiatedDiscountPercent || 0,
      creditAdjustmentPaise: typeof b.creditAdjustmentRupees === 'number' ? rupeesToPaise(b.creditAdjustmentRupees) : 0,
    });
    return res.status(201).json({ invoice: formatInvoice(invoice) });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/generate-due', async (req, res, next) => {
  try {
    const summary = await generateDueInvoices({ admin: req.admin, req });
    await logAudit({
      req,
      action: 'BULK_DUE_INVOICES_RUN',
      entityType: 'Invoice',
      details: {
        checked: summary.checked,
        generatedCount: summary.generated.length,
        skippedCount: summary.skipped.length,
        errorCount: summary.errors.length,
      },
    });
    return res.json(summary);
  } catch (err) {
    return next(err);
  }
});

router.get('/invoices/:id/pdf', async (req, res, next) => {
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id: req.params.id },
      include: { customer: true },
    });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    const pdfBuffer = await generateInvoicePdfBuffer(invoice);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${invoice.invoiceNumber}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.end(pdfBuffer);
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/:id/email', validate(emailBodySchema), async (req, res, next) => {
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id: req.params.id },
      include: { customer: true },
    });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found' });

    const recipient = req.validated.body.to || invoice.customer.email;
    const pdfBuffer = await generateInvoicePdfBuffer(invoice);
    const result = await sendInvoiceEmail({ to: recipient, invoice, pdfBuffer });

    await prisma.invoice.update({
      where: { id: invoice.id },
      data: { emailedAt: new Date() },
    });

    await logAudit({
      req,
      action: 'INVOICE_EMAILED',
      entityType: 'Invoice',
      entityId: invoice.id,
      details: {
        invoiceNumber: invoice.invoiceNumber,
        to: recipient,
        delivered: result.delivered,
        devLogged: result.devLogged,
      },
    });

    return res.json({
      message: result.devLogged
        ? `SMTP not configured in dev mode — invoice email for ${recipient} was logged to the server terminal.`
        : `Invoice ${invoice.invoiceNumber} emailed to ${recipient}.`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/invoices/:id/void', validate(voidBodySchema), async (req, res, next) => {
  try {
    const voided = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: req.params.id },
        include: { payments: true, customer: true },
      });
      if (!invoice) {
        const err = new Error('Invoice not found');
        err.status = 404;
        throw err;
      }
      if (invoice.status === 'VOID') {
        const err = new Error('Invoice is already voided.');
        err.status = 400;
        throw err;
      }
      if (invoice.payments.length > 0) {
        const err = new Error(
          'Cannot void an invoice that has recorded payments. Handle refund/adjustment manually before voiding.'
        );
        err.status = 400;
        throw err;
      }

      const updated = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          status: 'VOID',
          activePeriodKey: null,
          voidReason: req.validated.body.reason,
          voidedAt: new Date(),
        },
        include: { customer: true, payments: true },
      });

      // Re-open nextBillingDate if no later active invoice exists for this company.
      const newerActive = await tx.invoice.findFirst({
        where: {
          customerId: invoice.customerId,
          status: { not: 'VOID' },
          periodStart: { gt: invoice.periodStart },
        },
      });
      if (!newerActive) {
        await tx.customer.update({
          where: { id: invoice.customerId },
          data: { nextBillingDate: invoice.periodStart },
        });
      }

      await logAudit({
        req,
        action: 'INVOICE_VOIDED',
        entityType: 'Invoice',
        entityId: invoice.id,
        details: {
          invoiceNumber: invoice.invoiceNumber,
          customerName: invoice.customer.name,
          reason: req.validated.body.reason,
        },
        tx,
      });

      return updated;
    });

    return res.json({ invoice: formatInvoice(voided) });
  } catch (err) {
    return next(err);
  }
});

router.post('/reminders/send/:customerId', async (req, res, next) => {
  try {
    const result = await sendCustomerRenewalReminder(req.params.customerId, {
      invoiceId: req.body?.invoiceId || null,
      req,
      admin: req.admin,
      force: true,
    });
    return res.json({
      message: result.devLogged
        ? `Dev mode: renewal notice logged for ${result.recipients.join(', ')}.`
        : `Renewal reminder emailed to ${result.recipients.join(', ')}.`,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/reminders/send-due', async (_req, res, next) => {
  try {
    const summary = await runDueRenewalReminders();
    return res.json(summary);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
