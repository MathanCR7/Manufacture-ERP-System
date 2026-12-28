const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { generateApiKey, looksLikeDbSecret } = require('../lib/crypto');
const { isUserEffectivelyActive } = require('../lib/dates');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const industrySchema = z.object({
  name: z.string().trim().min(2, 'Industry name is required').max(100),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,40}$/)
    .optional(),
  description: z.string().trim().max(400).optional().nullable(),
});

const createErpSchema = z.object({
  name: z.string().trim().min(2, 'ERP name is required').max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,32}$/, 'Code must be 2-32 uppercase letters, numbers, or underscores'),
  industryId: z.string().min(1, 'Industry is required'),
  hostingUrl: z.string().trim().url('Enter a valid hosting URL (https://...)'),
  dbRefNote: z.string().trim().max(500).optional().nullable(),
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']).default('ACTIVE'),
});

const updateErpSchema = createErpSchema.omit({ code: true }).partial();

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'INACTIVE']),
});

function sanitizeErp(erp) {
  return {
    id: erp.id,
    code: erp.code,
    name: erp.name,
    industryId: erp.industryId,
    industry: erp.industry,
    hostingUrl: erp.hostingUrl,
    dbRefNote: erp.dbRefNote,
    status: erp.status,
    apiKeyPrefix: erp.apiKeyPrefix,
    apiKeyRotatedAt: erp.apiKeyRotatedAt,
    lastCheckedAt: erp.lastCheckedAt,
    activeUserCount: erp._count?.userAccesses ?? undefined,
    createdAt: erp.createdAt,
    updatedAt: erp.updatedAt,
  };
}

router.get('/industries', async (_req, res, next) => {
  try {
    const industries = await prisma.industry.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { erpInstances: true } } },
    });
    return res.json({ industries });
  } catch (err) {
    return next(err);
  }
});

router.post('/industries', validate(industrySchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    const code =
      data.code ||
      data.name
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 32);

    const industry = await prisma.industry.create({
      data: {
        code,
        name: data.name,
        description: data.description || null,
      },
    });

    await logAudit({
      req,
      action: 'INDUSTRY_CREATED',
      entityType: 'Industry',
      entityId: industry.id,
      details: { name: industry.name, code: industry.code },
    });

    return res.status(201).json({ industry });
  } catch (err) {
    return next(err);
  }
});

router.get('/', async (_req, res, next) => {
  try {
    const erps = await prisma.erpInstance.findMany({
      orderBy: { name: 'asc' },
      include: {
        industry: true,
        userAccesses: {
          where: { isActive: true },
          select: { user: { select: { isActive: true, inactiveFrom: true } } },
        },
      },
    });
    const now = new Date();
    return res.json({
      erps: erps.map((e) => ({
        ...sanitizeErp(e),
        activeUserCount: e.userAccesses.filter((ua) => isUserEffectivelyActive(ua.user, now)).length,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', validate(createErpSchema), async (req, res, next) => {
  try {
    const data = req.validated.body;
    if (looksLikeDbSecret(data.dbRefNote)) {
      return res.status(400).json({
        error: 'Database reference note must NOT contain passwords or full credentialed connection URLs.',
      });
    }

    const { rawKey, prefix, hash } = generateApiKey(data.code);
    const created = await prisma.erpInstance.create({
      data: {
        code: data.code,
        name: data.name,
        industryId: data.industryId,
        hostingUrl: data.hostingUrl,
        dbRefNote: data.dbRefNote || null,
        status: data.status,
        apiKeyHash: hash,
        apiKeyPrefix: prefix,
        apiKeyRotatedAt: new Date(),
      },
      include: { industry: true },
    });

    await logAudit({
      req,
      action: 'ERP_CREATED',
      entityType: 'ErpInstance',
      entityId: created.id,
      details: { code: created.code, name: created.name, hostingUrl: created.hostingUrl, apiKeyPrefix: prefix },
    });

    return res.status(201).json({
      erp: sanitizeErp(created),
      apiKey: rawKey,
      warning: 'Save this API key now. For security, it will not be shown again.',
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', validate(updateErpSchema), async (req, res, next) => {
  try {
    const existing = await prisma.erpInstance.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'ERP instance not found' });

    const data = req.validated.body;
    if (looksLikeDbSecret(data.dbRefNote)) {
      return res.status(400).json({
        error: 'Database reference note must NOT contain passwords or full credentialed connection URLs.',
      });
    }

    const updated = await prisma.erpInstance.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.industryId !== undefined ? { industryId: data.industryId } : {}),
        ...(data.hostingUrl !== undefined ? { hostingUrl: data.hostingUrl } : {}),
        ...(data.dbRefNote !== undefined ? { dbRefNote: data.dbRefNote || null } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
      },
      include: {
        industry: true,
        _count: { select: { userAccesses: { where: { isActive: true, user: { isActive: true } } } } },
      },
    });

    await logAudit({
      req,
      action: 'ERP_UPDATED',
      entityType: 'ErpInstance',
      entityId: updated.id,
      details: { name: updated.name, hostingUrl: updated.hostingUrl, status: updated.status },
    });

    return res.json({ erp: sanitizeErp(updated) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/status', validate(statusSchema), async (req, res, next) => {
  try {
    const existing = await prisma.erpInstance.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'ERP instance not found' });

    const updated = await prisma.erpInstance.update({
      where: { id: existing.id },
      data: { status: req.validated.body.status },
      include: {
        industry: true,
        _count: { select: { userAccesses: { where: { isActive: true, user: { isActive: true } } } } },
      },
    });

    await logAudit({
      req,
      action: 'ERP_STATUS_CHANGED',
      entityType: 'ErpInstance',
      entityId: updated.id,
      details: { code: updated.code, previousStatus: existing.status, newStatus: updated.status },
    });

    return res.json({ erp: sanitizeErp(updated) });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/rotate-key', async (req, res, next) => {
  try {
    const existing = await prisma.erpInstance.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'ERP instance not found' });

    const { rawKey, prefix, hash } = generateApiKey(existing.code);
    const updated = await prisma.erpInstance.update({
      where: { id: existing.id },
      data: {
        apiKeyHash: hash,
        apiKeyPrefix: prefix,
        apiKeyRotatedAt: new Date(),
      },
      include: { industry: true },
    });

    await logAudit({
      req,
      action: 'ERP_API_KEY_ROTATED',
      entityType: 'ErpInstance',
      entityId: updated.id,
      details: { code: updated.code, oldPrefix: existing.apiKeyPrefix, newPrefix: prefix },
    });

    return res.json({
      erp: sanitizeErp(updated),
      apiKey: rawKey,
      warning: 'The previous API key is now invalid. Update this ERP server .env immediately.',
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
