const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const { parseDateInput, startOfDayUTC } = require('../lib/dates');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const createPaymentSchema = z.object({
  invoiceId: z.string().min(1, 'Invoice is required'),
  amountRupees: z.coerce.number().positive('Payment amount must be greater than 0').optional(),
  amountPaise: z.coerce.number().int().positive('Payment amount must be greater than 0').optional(),
  method: z.enum(['UPI', 'BANK', 'CASH', 'CARD', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS']),
  referenceNo: z.string().trim().max(120).optional().nullable(),
  paymentDate: z.string().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

router.get('/', async (req, res, next) => {
  try {
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const invoiceId = req.query.invoiceId ? String(req.query.invoiceId) : undefined;
    const method = req.query.method ? String(req.query.method).toUpperCase() : undefined;
    const validMethods = ['UPI', 'BANK', 'CASH', 'CARD', 'CHEQUE', 'NEFT', 'RTGS', 'IMPS'];

    const where = {
      ...(customerId ? { customerId } : {}),
      ...(invoiceId ? { invoiceId } : {}),
      ...(method && validMethods.includes(method) ? { method } : {}),
    };

    const payments = await prisma.payment.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, code: true } },
        invoice: { select: { id: true, invoiceNumber: true, totalPaise: true, paidPaise: true, status: true } },
        recordedByAdmin: { select: { id: true, username: true, displayName: true } },
      },
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    });

    return res.json({ payments });
  } catch (err) {
    return next(err);
  }
});

router.get('/summary', async (_req, res, next) => {
  try {
    const grouped = await prisma.payment.groupBy({
      by: ['method'],
      _sum: { amountPaise: true },
      _count: { id: true },
    });

    const totalCollectedPaise = grouped.reduce((sum, g) => sum + Number(g._sum.amountPaise || 0), 0);
    return res.json({
      totalCollectedPaise,
      byMethod: grouped.map((g) => ({
        method: g.method,
        count: g._count.id,
        amountPaise: Number(g._sum.amountPaise || 0),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(createPaymentSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    const amountPaise =
      typeof data.amountPaise === 'number'
        ? data.amountPaise
        : typeof data.amountRupees === 'number'
        ? rupeesToPaise(data.amountRupees)
        : 0;

    if (amountPaise <= 0) {
      return res.status(400).json({ error: 'Payment amount must be greater than zero.' });
    }

    const paymentDate = data.paymentDate ? parseDateInput(data.paymentDate) : startOfDayUTC(new Date());

    const result = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({
        where: { id: data.invoiceId },
        include: { customer: true },
      });
      if (!invoice) {
        const err = new Error('Invoice not found');
        err.status = 404;
        throw err;
      }
      if (invoice.status === 'VOID') {
        const err = new Error('Cannot record a payment against a voided invoice.');
        err.status = 400;
        throw err;
      }
      if (invoice.status === 'PAID') {
        const err = new Error(`Invoice ${invoice.invoiceNumber} is already paid in full.`);
        err.status = 400;
        throw err;
      }

      const balance = invoice.totalPaise - invoice.paidPaise;
      if (amountPaise > balance) {
        const err = new Error(
          `Payment exceeds the remaining balance of INR ${(balance / 100).toFixed(2)}.`
        );
        err.status = 400;
        throw err;
      }

      const payment = await tx.payment.create({
        data: {
          invoiceId: invoice.id,
          customerId: invoice.customerId,
          amountPaise,
          method: data.method,
          referenceNo: data.referenceNo || null,
          paymentDate,
          notes: data.notes || null,
          recordedByAdminId: req.admin.id,
        },
        include: {
          customer: { select: { id: true, name: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
        },
      });

      const nextPaidPaise = invoice.paidPaise + amountPaise;
      const nextStatus = nextPaidPaise >= invoice.totalPaise ? 'PAID' : 'PARTIAL';

      const updatedInvoice = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          paidPaise: nextPaidPaise,
          status: nextStatus,
        },
      });

      if (nextStatus === 'PAID') {
        const existingPaidThrough = invoice.customer.paidThroughDate
          ? startOfDayUTC(invoice.customer.paidThroughDate)
          : null;
        const periodEnd = startOfDayUTC(invoice.periodEnd);
        if (!existingPaidThrough || periodEnd.getTime() > existingPaidThrough.getTime()) {
          await tx.customer.update({
            where: { id: invoice.customerId },
            data: { paidThroughDate: periodEnd },
          });
        }
      }

      await logAudit({
        req,
        action: 'PAYMENT_RECORDED',
        entityType: 'Payment',
        entityId: payment.id,
        details: {
          invoiceNumber: invoice.invoiceNumber,
          customerName: invoice.customer.name,
          amountPaise,
          method: data.method,
          referenceNo: data.referenceNo || null,
          newInvoiceStatus: nextStatus,
        },
        tx,
      });

      return { payment, invoice: updatedInvoice };
    });

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
