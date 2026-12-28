const express = require('express');
const prisma = require('../lib/prisma');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const action = req.query.action ? String(req.query.action).trim() : undefined;
    const entityType = req.query.entityType ? String(req.query.entityType).trim() : undefined;
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);

    const where = {
      ...(action ? { action } : {}),
      ...(entityType ? { entityType } : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { entityType: { contains: search, mode: 'insensitive' } },
              { adminUsername: { contains: search, mode: 'insensitive' } },
              { entityId: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const logs = await prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        admin: { select: { id: true, username: true, displayName: true } },
      },
    });

    const actionGroups = await prisma.auditLog.groupBy({
      by: ['action'],
      orderBy: { action: 'asc' },
    });

    return res.json({
      logs,
      actions: actionGroups.map((a) => a.action),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
