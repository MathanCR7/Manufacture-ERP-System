const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { hashApiKey, safeEqualHex } = require('../lib/crypto');
const { evaluateLicense } = require('../lib/licenseEngine');
const { licenseLimiter } = require('../middlewares/rateLimiters');

const router = express.Router();

const checkSchema = z.object({
  externalUserId: z.union([z.string(), z.number()]).transform((val) => String(val).trim()).refine((v) => v.length > 0 && v.length <= 120, 'externalUserId is required'),
});

router.post('/check', licenseLimiter, async (req, res, next) => {
  try {
    const rawKey = req.headers['x-api-key'];
    if (!rawKey || typeof rawKey !== 'string') {
      return res.status(401).json({
        allowed: false,
        reason: 'MISSING_API_KEY',
        message: 'x-api-key header is required.',
      });
    }

    const parsed = checkSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        allowed: false,
        reason: 'INVALID_REQUEST',
        message: 'Body must contain a non-empty externalUserId.',
      });
    }

    const candidateHash = hashApiKey(rawKey.trim());
    const erpInstance = await prisma.erpInstance.findUnique({
      where: { apiKeyHash: candidateHash },
      include: { industry: true },
    });

    if (!erpInstance || !safeEqualHex(erpInstance.apiKeyHash, candidateHash)) {
      return res.status(401).json({
        allowed: false,
        reason: 'INVALID_API_KEY',
        message: 'Invalid ERP API key.',
      });
    }

    // Throttle lastCheckedAt updates so high-frequency license calls don't overload writes.
    const now = new Date();
    if (!erpInstance.lastCheckedAt || now.getTime() - erpInstance.lastCheckedAt.getTime() > 60000) {
      prisma.erpInstance
        .update({ where: { id: erpInstance.id }, data: { lastCheckedAt: now } })
        .catch(() => {});
    }

    const { externalUserId } = parsed.data;
    const userAccess = await prisma.userAccess.findUnique({
      where: {
        erpInstanceId_externalUserId: {
          erpInstanceId: erpInstance.id,
          externalUserId,
        },
      },
      include: {
        role: true,
        user: {
          include: {
            customer: true,
          },
        },
      },
    });

    let invoices = [];
    if (userAccess?.user?.customerId) {
      invoices = await prisma.invoice.findMany({
        where: {
          customerId: userAccess.user.customerId,
          status: { not: 'VOID' },
        },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          dueDate: true,
          periodEnd: true,
          totalPaise: true,
          paidPaise: true,
        },
      });
    }

    const decision = evaluateLicense({
      erpInstance,
      userAccess,
      invoices,
      now,
    });

    return res.status(200).json(decision);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
