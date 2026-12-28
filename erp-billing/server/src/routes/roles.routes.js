const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name is required').max(100),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,40}$/, 'Code must be 2-40 uppercase letters, numbers, or underscores')
    .optional(),
  description: z.string().trim().max(400).optional().nullable(),
  monthlyPriceRupees: z.coerce.number().min(0).max(1000000).optional(),
  monthlyPricePaise: z.coerce.number().int().min(0).optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
});

const updateRoleSchema = createRoleSchema.partial().extend({
  isActive: z.boolean().optional(),
});

function toRoleCode(name) {
  return String(name || 'ROLE')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 36) || 'CUSTOM_ROLE';
}

function resolvePricePaise(data, fallback = 0) {
  if (typeof data.monthlyPricePaise === 'number') return data.monthlyPricePaise;
  if (typeof data.monthlyPriceRupees === 'number') return rupeesToPaise(data.monthlyPriceRupees);
  return fallback;
}

router.get('/', async (_req, res, next) => {
  try {
    const roles = await prisma.role.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { userAccesses: { where: { isActive: true } } },
        },
      },
    });

    return res.json({
      roles: roles.map((r) => ({
        ...r,
        activeAssignedCount: r._count.userAccesses,
        _count: undefined,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(createRoleSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    const code = data.code || toRoleCode(data.name);
    const monthlyPricePaise = resolvePricePaise(data, 0);

    const role = await prisma.role.create({
      data: {
        code,
        name: data.name,
        description: data.description || null,
        monthlyPricePaise,
        isSystem: false,
        isActive: true,
        sortOrder: data.sortOrder ?? 100,
      },
    });

    await logAudit({
      req,
      action: 'ROLE_CREATED',
      entityType: 'Role',
      entityId: role.id,
      details: { name: role.name, code: role.code, monthlyPricePaise: role.monthlyPricePaise },
    });

    return res.status(201).json({ role: { ...role, activeAssignedCount: 0 } });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', validate(updateRoleSchema), async (req, res, next) => {
  try {
    const existing = await prisma.role.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Role not found' });

    const data = req.validated.body;
    const nextPrice = resolvePricePaise(data, existing.monthlyPricePaise);

    const updated = await prisma.role.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        monthlyPricePaise: nextPrice,
        ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      },
      include: {
        _count: { select: { userAccesses: { where: { isActive: true } } } },
      },
    });

    await logAudit({
      req,
      action: 'ROLE_UPDATED',
      entityType: 'Role',
      entityId: updated.id,
      details: {
        name: updated.name,
        previousPricePaise: existing.monthlyPricePaise,
        newPricePaise: updated.monthlyPricePaise,
        isActive: updated.isActive,
      },
    });

    return res.json({
      role: { ...updated, activeAssignedCount: updated._count.userAccesses, _count: undefined },
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const existing = await prisma.role.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { userAccesses: true } } },
    });
    if (!existing) return res.status(404).json({ error: 'Role not found' });

    if (existing.isSystem) {
      return res.status(400).json({ error: 'System roles cannot be deleted. You can set the price to 0 or deactivate it.' });
    }
    if (existing._count.userAccesses > 0) {
      return res.status(409).json({
        error: `Cannot delete role "${existing.name}" because ${existing._count.userAccesses} user assignment(s) reference it. Deactivate it instead.`,
      });
    }

    await prisma.role.delete({ where: { id: existing.id } });

    await logAudit({
      req,
      action: 'ROLE_DELETED',
      entityType: 'Role',
      entityId: existing.id,
      details: { name: existing.name, code: existing.code },
    });

    return res.json({ message: 'Role deleted' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
