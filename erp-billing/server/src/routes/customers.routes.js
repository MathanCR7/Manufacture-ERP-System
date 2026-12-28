const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const { parseDateInput, startOfDayUTC, isUserEffectivelyActive } = require('../lib/dates');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const customerBodySchema = z.object({
  name: z.string().trim().min(2, 'Company name is required').max(150),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,32}$/, 'Code must be 2-32 chars (A-Z, 0-9, _, -)')
    .optional(),
  email: z.string().trim().email('Valid company email is required'),
  phone: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || gstinRegex.test(v), 'Invalid GSTIN format (15 characters)')
    .optional()
    .nullable(),
  billingCycle: z.enum(['MONTHLY', 'YEARLY']).default('MONTHLY'),
  billingMethod: z.enum(['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE']).default('GLOBAL'),
  baseFeeRupees: z.coerce.number().min(0).max(10000000).optional(),
  baseFeePaise: z.coerce.number().int().min(0).optional(),
  yearlyDiscountPercent: z.coerce.number().min(0).max(100).default(0),
  userLimit: z.coerce.number().int().min(1, 'User limit must be at least 1').max(100000).default(10),
  graceDays: z.coerce.number().int().min(0).max(365).default(7),
  startDate: z.string().min(1, 'Start date is required'),
  nextBillingDate: z.string().optional().nullable(),
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const customerUpdateSchema = customerBodySchema.partial();

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().max(300).optional(),
});

function generateCompanyCode(name) {
  const base = String(name || 'COMP')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 14) || 'COMP';
  const suffix = Math.floor(100 + Math.random() * 900);
  return `${base}_${suffix}`;
}

function resolveBaseFeePaise(data, fallback = 0) {
  if (typeof data.baseFeePaise === 'number') return data.baseFeePaise;
  if (typeof data.baseFeeRupees === 'number') return rupeesToPaise(data.baseFeeRupees);
  return fallback;
}

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const status = req.query.status && ['ACTIVE', 'SUSPENDED'].includes(req.query.status)
      ? req.query.status
      : undefined;

    const where = {
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { gstin: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const customers = await prisma.customer.findMany({
      where,
      orderBy: [{ status: 'asc' }, { name: 'asc' }],
      include: {
        users: {
          select: {
            id: true,
            isActive: true,
            inactiveFrom: true,
            userAccesses: {
              where: { isActive: true },
              select: { id: true, overridePricePaise: true, role: { select: { monthlyPricePaise: true } } },
            },
          },
        },
        invoices: {
          where: { status: { in: ['UNPAID', 'PARTIAL'] } },
          select: { id: true, invoiceNumber: true, dueDate: true, totalPaise: true, paidPaise: true },
        },
      },
    });

    const now = new Date();
    const today = startOfDayUTC(now);
    const result = customers.map((c) => {
      const activeUsers = c.users.filter((u) => isUserEffectivelyActive(u, now)).length;
      const pendingBalancePaise = c.invoices.reduce(
        (sum, inv) => sum + Math.max(0, inv.totalPaise - inv.paidPaise),
        0
      );
      const hasOverdueBeyondGrace = c.invoices.some((inv) => {
        const graceEnd = new Date(startOfDayUTC(inv.dueDate).getTime() + c.graceDays * 86400000);
        return today.getTime() > graceEnd.getTime();
      });

      const { users, invoices, ...rest } = c;
      return {
        ...rest,
        yearlyDiscountPercent: Number(c.yearlyDiscountPercent),
        activeUsers,
        totalUsers: users.length,
        openInvoiceCount: invoices.length,
        pendingBalancePaise,
        hasOverdueBeyondGrace,
      };
    });

    return res.json({ customers: result });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { id: req.params.id },
      include: {
        users: {
          include: {
            userAccesses: {
              include: { role: true, erpInstance: { include: { industry: true } } },
            },
          },
          orderBy: { fullName: 'asc' },
        },
        invoices: {
          orderBy: { issueDate: 'desc' },
          take: 25,
          include: { payments: true },
        },
        payments: {
          orderBy: { paymentDate: 'desc' },
          take: 25,
          include: { invoice: { select: { invoiceNumber: true } } },
        },
      },
    });

    if (!customer) return res.status(404).json({ error: 'Company not found' });

    const now = new Date();
    return res.json({
      customer: {
        ...customer,
        yearlyDiscountPercent: Number(customer.yearlyDiscountPercent),
        activeUsers: customer.users.filter((u) => isUserEffectivelyActive(u, now)).length,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(customerBodySchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    const startDate = parseDateInput(data.startDate);
    const nextBillingDate = data.nextBillingDate ? parseDateInput(data.nextBillingDate) : startDate;
    const code = data.code || generateCompanyCode(data.name);
    const baseFeePaise = resolveBaseFeePaise(data, 0);

    const customer = await prisma.customer.create({
      data: {
        code,
        name: data.name,
        email: data.email,
        phone: data.phone || null,
        address: data.address || null,
        gstin: data.gstin || null,
        billingCycle: data.billingCycle,
        billingMethod: data.billingMethod,
        baseFeePaise,
        yearlyDiscountPercent: data.yearlyDiscountPercent,
        userLimit: data.userLimit,
        graceDays: data.graceDays,
        startDate,
        nextBillingDate,
        status: data.status || 'ACTIVE',
        notes: data.notes || null,
      },
    });

    await logAudit({
      req,
      action: 'COMPANY_CREATED',
      entityType: 'Customer',
      entityId: customer.id,
      details: {
        name: customer.name,
        billingCycle: customer.billingCycle,
        billingMethod: customer.billingMethod,
        userLimit: customer.userLimit,
        baseFeePaise: customer.baseFeePaise,
      },
    });

    return res.status(201).json({
      customer: {
        ...customer,
        yearlyDiscountPercent: Number(customer.yearlyDiscountPercent),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', validate(customerUpdateSchema), async (req, res, next) => {
  try {
    const existing = await prisma.customer.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Company not found' });

    const data = req.validated.body;
    const existingUsers = await prisma.user.findMany({
      where: { customerId: existing.id, isActive: true },
      select: { id: true, isActive: true, inactiveFrom: true },
    });
    const activeUserCount = existingUsers.filter((u) => isUserEffectivelyActive(u)).length;
    if (typeof data.userLimit === 'number' && data.userLimit < activeUserCount) {
      return res.status(400).json({
        error: `Cannot reduce user limit to ${data.userLimit} because ${activeUserCount} active users exist. Deactivate users first.`,
      });
    }

    const updated = await prisma.customer.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.code !== undefined ? { code: data.code } : {}),
        ...(data.email !== undefined ? { email: data.email } : {}),
        ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
        ...(data.address !== undefined ? { address: data.address || null } : {}),
        ...(data.gstin !== undefined ? { gstin: data.gstin || null } : {}),
        ...(data.billingCycle !== undefined ? { billingCycle: data.billingCycle } : {}),
        ...(data.billingMethod !== undefined ? { billingMethod: data.billingMethod } : {}),
        ...(data.baseFeePaise !== undefined || data.baseFeeRupees !== undefined
          ? { baseFeePaise: resolveBaseFeePaise(data, existing.baseFeePaise) }
          : {}),
        ...(data.yearlyDiscountPercent !== undefined
          ? { yearlyDiscountPercent: data.yearlyDiscountPercent }
          : {}),
        ...(data.userLimit !== undefined ? { userLimit: data.userLimit } : {}),
        ...(data.graceDays !== undefined ? { graceDays: data.graceDays } : {}),
        ...(data.startDate !== undefined ? { startDate: parseDateInput(data.startDate) } : {}),
        ...(data.nextBillingDate
          ? { nextBillingDate: parseDateInput(data.nextBillingDate) }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
      },
    });

    await logAudit({
      req,
      action: 'COMPANY_UPDATED',
      entityType: 'Customer',
      entityId: updated.id,
      details: {
        name: updated.name,
        billingCycle: updated.billingCycle,
        billingMethod: updated.billingMethod,
        userLimit: updated.userLimit,
        graceDays: updated.graceDays,
        baseFeePaise: updated.baseFeePaise,
      },
    });

    return res.json({
      customer: {
        ...updated,
        yearlyDiscountPercent: Number(updated.yearlyDiscountPercent),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', validate(statusSchema), async (req, res, next) => {
  try {
    const existing = await prisma.customer.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Company not found' });

    const { status, reason } = req.validated.body;
    const updated = await prisma.customer.update({
      where: { id: existing.id },
      data: { status },
    });

    await logAudit({
      req,
      action: status === 'SUSPENDED' ? 'COMPANY_SUSPENDED' : 'COMPANY_ACTIVATED',
      entityType: 'Customer',
      entityId: updated.id,
      details: { name: updated.name, previousStatus: existing.status, newStatus: status, reason: reason || null },
    });

    return res.json({
      customer: {
        ...updated,
        yearlyDiscountPercent: Number(updated.yearlyDiscountPercent),
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
