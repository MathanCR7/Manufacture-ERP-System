const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const accessInputSchema = z.object({
  erpInstanceId: z.string().min(1, 'ERP instance is required'),
  roleId: z.string().min(1, 'Role is required'),
  externalUserId: z.string().trim().min(1, 'User ID inside the ERP is required').max(120),
  isActive: z.boolean().optional().default(true),
});

const createUserSchema = z.object({
  customerId: z.string().min(1, 'Company is required'),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(40).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  notes: z.string().trim().max(500).optional().nullable(),
  accesses: z.array(accessInputSchema).optional().default([]),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email('Invalid email address').optional().nullable().or(z.literal('')),
  phone: z.string().trim().max(40).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const userStatusSchema = z.object({
  isActive: z.boolean(),
});

const updateAccessSchema = z.object({
  roleId: z.string().min(1).optional(),
  externalUserId: z.string().trim().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
});

const userInclude = {
  customer: {
    select: { id: true, code: true, name: true, status: true, userLimit: true, billingMethod: true },
  },
  userAccesses: {
    include: {
      erpInstance: { select: { id: true, code: true, name: true, status: true, industry: { select: { name: true } } } },
      role: { select: { id: true, code: true, name: true, monthlyPricePaise: true, isActive: true } },
    },
    orderBy: { erpInstance: { name: 'asc' } },
  },
};

function assertUniqueAccessInputs(accesses) {
  const seenErps = new Set();
  for (const a of accesses) {
    if (seenErps.has(a.erpInstanceId)) {
      const err = new Error('A user cannot be assigned twice to the same ERP. Edit the existing access instead.');
      err.status = 400;
      throw err;
    }
    seenErps.add(a.erpInstanceId);
  }
}

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const erpInstanceId = req.query.erpInstanceId ? String(req.query.erpInstanceId) : undefined;
    const roleId = req.query.roleId ? String(req.query.roleId) : undefined;
    const statusFilter = req.query.status;

    const where = {
      ...(customerId ? { customerId } : {}),
      ...(statusFilter === 'active' ? { isActive: true } : statusFilter === 'inactive' ? { isActive: false } : {}),
      ...(erpInstanceId || roleId
        ? {
            userAccesses: {
              some: {
                ...(erpInstanceId ? { erpInstanceId } : {}),
                ...(roleId ? { roleId } : {}),
              },
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { fullName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
              { userAccesses: { some: { externalUserId: { contains: search, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const users = await prisma.user.findMany({
      where,
      include: userInclude,
      orderBy: [{ customer: { name: 'asc' } }, { fullName: 'asc' }],
    });

    return res.json({ users });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    if (!user) return res.status(404).json({ error: 'User not found' });
    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(createUserSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    assertUniqueAccessInputs(data.accesses);

    const created = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: data.customerId } });
      if (!customer) {
        const err = new Error('Company not found');
        err.status = 404;
        throw err;
      }

      if (data.isActive) {
        const activeCount = await tx.user.count({ where: { customerId: customer.id, isActive: true } });
        if (activeCount >= customer.userLimit) {
          const err = new Error(
            `User limit reached for ${customer.name} (${activeCount}/${customer.userLimit} active users). Increase the company user limit or deactivate an existing user.`
          );
          err.status = 400;
          err.code = 'USER_LIMIT_REACHED';
          throw err;
        }
      }

      const user = await tx.user.create({
        data: {
          customerId: customer.id,
          fullName: data.fullName,
          email: data.email || null,
          phone: data.phone || null,
          isActive: data.isActive,
          notes: data.notes || null,
          userAccesses: {
            create: data.accesses.map((a) => ({
              erpInstanceId: a.erpInstanceId,
              roleId: a.roleId,
              externalUserId: a.externalUserId,
              isActive: a.isActive ?? true,
            })),
          },
        },
        include: userInclude,
      });

      await logAudit({
        req,
        action: 'USER_CREATED',
        entityType: 'User',
        entityId: user.id,
        details: {
          fullName: user.fullName,
          customerName: customer.name,
          accessCount: user.userAccesses.length,
        },
        tx,
      });

      return user;
    });

    return res.status(201).json({ user: created });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'That external ERP user ID is already assigned to another user in the same ERP.',
      });
    }
    return next(err);
  }
});

router.put('/:id', validate(updateUserSchema), async (req, res, next) => {
  try {
    const existing = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'User not found' });

    const data = req.validated.body;
    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
        ...(data.email !== undefined ? { email: data.email || null } : {}),
        ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
      },
      include: userInclude,
    });

    await logAudit({
      req,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: updated.id,
      details: { fullName: updated.fullName },
    });

    return res.json({ user: updated });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', validate(userStatusSchema), async (req, res, next) => {
  try {
    const { isActive } = req.validated.body;
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id: req.params.id },
        include: { customer: true },
      });
      if (!existing) {
        const err = new Error('User not found');
        err.status = 404;
        throw err;
      }

      if (isActive && !existing.isActive) {
        const activeCount = await tx.user.count({
          where: { customerId: existing.customerId, isActive: true },
        });
        if (activeCount >= existing.customer.userLimit) {
          const err = new Error(
            `Cannot reactivate ${existing.fullName}: ${existing.customer.name} has reached its ${existing.customer.userLimit}-user limit.`
          );
          err.status = 400;
          err.code = 'USER_LIMIT_REACHED';
          throw err;
        }
      }

      const user = await tx.user.update({
        where: { id: existing.id },
        data: { isActive },
        include: userInclude,
      });

      await logAudit({
        req,
        action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entityType: 'User',
        entityId: user.id,
        details: { fullName: user.fullName, customerName: existing.customer.name },
        tx,
      });

      return user;
    });

    return res.json({ user: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/access', validate(accessInputSchema), async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const data = req.validated.body;
    const access = await prisma.userAccess.create({
      data: {
        userId: user.id,
        erpInstanceId: data.erpInstanceId,
        roleId: data.roleId,
        externalUserId: data.externalUserId,
        isActive: data.isActive ?? true,
      },
      include: {
        erpInstance: true,
        role: true,
      },
    });

    await logAudit({
      req,
      action: 'USER_ACCESS_ADDED',
      entityType: 'UserAccess',
      entityId: access.id,
      details: {
        userId: user.id,
        fullName: user.fullName,
        erpName: access.erpInstance.name,
        roleName: access.role.name,
        externalUserId: access.externalUserId,
      },
    });

    const refreshed = await prisma.user.findUnique({ where: { id: user.id }, include: userInclude });
    return res.status(201).json({ user: refreshed, access });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'This user already has access to that ERP, or the external ERP user ID is already taken.',
      });
    }
    return next(err);
  }
});

router.put('/:id/access/:accessId', validate(updateAccessSchema), async (req, res, next) => {
  try {
    const existing = await prisma.userAccess.findFirst({
      where: { id: req.params.accessId, userId: req.params.id },
      include: { user: true, erpInstance: true, role: true },
    });
    if (!existing) return res.status(404).json({ error: 'ERP access assignment not found' });

    const data = req.validated.body;
    const updated = await prisma.userAccess.update({
      where: { id: existing.id },
      data: {
        ...(data.roleId !== undefined ? { roleId: data.roleId } : {}),
        ...(data.externalUserId !== undefined ? { externalUserId: data.externalUserId } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
      include: { erpInstance: true, role: true },
    });

    await logAudit({
      req,
      action: 'USER_ACCESS_UPDATED',
      entityType: 'UserAccess',
      entityId: updated.id,
      details: {
        fullName: existing.user.fullName,
        erpName: updated.erpInstance.name,
        previousRole: existing.role.name,
        newRole: updated.role.name,
        externalUserId: updated.externalUserId,
        isActive: updated.isActive,
      },
    });

    const refreshed = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    return res.json({ user: refreshed, access: updated });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'That external ERP user ID is already assigned in this ERP.',
      });
    }
    return next(err);
  }
});

router.delete('/:id/access/:accessId', async (req, res, next) => {
  try {
    const existing = await prisma.userAccess.findFirst({
      where: { id: req.params.accessId, userId: req.params.id },
      include: { user: true, erpInstance: true, role: true },
    });
    if (!existing) return res.status(404).json({ error: 'ERP access assignment not found' });

    await prisma.userAccess.delete({ where: { id: existing.id } });

    await logAudit({
      req,
      action: 'USER_ACCESS_REMOVED',
      entityType: 'UserAccess',
      entityId: existing.id,
      details: {
        fullName: existing.user.fullName,
        erpName: existing.erpInstance.name,
        roleName: existing.role.name,
        externalUserId: existing.externalUserId,
      },
    });

    const refreshed = await prisma.user.findUnique({ where: { id: req.params.id }, include: userInclude });
    return res.json({ user: refreshed });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
