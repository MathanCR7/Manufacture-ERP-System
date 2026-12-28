const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { rupeesToPaise } = require('../lib/money');
const { parseDateInput } = require('../lib/dates');
const { logAudit } = require('../lib/audit');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const cycleEnum = z.enum([
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'TWO_YEARLY',
  'THREE_YEARLY',
  'CUSTOM',
]);

const settingsSchema = z.object({
  defaultBillingCycle: cycleEnum.optional(),
  defaultBillingMethod: z.enum(['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE']).optional(),
  proRataEnabled: z.boolean().optional(),
  proRataMode: z.enum(['DAILY', 'NONE']).optional(),
  defaultTrialDays: z.coerce.number().int().min(0).max(365).optional(),
  defaultGraceDays: z.coerce.number().int().min(0).max(90).optional(),
  defaultRenewalMode: z.enum(['MANUAL', 'AUTO', 'BOTH']).optional(),
  gstPercent: z.coerce.number().min(0).max(50).optional(),
  allowDiscountStacking: z.boolean().optional(),
  multiErpDiscountPercent: z.coerce.number().min(0).max(100).optional(),
  loyaltyDiscountPercent: z.coerce.number().min(0).max(100).optional(),
  earlyRenewalDiscountPercent: z.coerce.number().min(0).max(100).optional(),
  defaultLateFeeRupees: z.coerce.number().min(0).max(100000).optional(),
});

const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,40}$/, 'Code must be 2-40 characters (A-Z, 0-9, _, -)')
    .optional()
    .nullable(),
  category: z.enum([
    'ADVANCE_DURATION',
    'BULK_USER',
    'MULTI_ERP',
    'LOYALTY',
    'EARLY_RENEWAL',
    'COUPON',
    'NEGOTIATED',
  ]),
  kind: z.enum(['PERCENT', 'FLAT_PAISE']).default('PERCENT'),
  value: z.coerce.number().min(0).max(10000000),
  valueRupees: z.coerce.number().min(0).max(10000000).optional(),
  billingCycle: cycleEnum.optional().nullable(),
  minUsers: z.coerce.number().int().min(1).max(100000).optional().nullable(),
  minAmountRupees: z.coerce.number().min(0).max(10000000).optional().nullable(),
  maxUses: z.coerce.number().int().min(1).max(1000000).optional().nullable(),
  validFrom: z.string().optional().nullable(),
  validUntil: z.string().optional().nullable(),
  isCombinable: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
  description: z.string().trim().max(400).optional().nullable(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional().default(100),
});

function formatSettings(s) {
  if (!s) return null;
  return {
    ...s,
    gstPercent: Number(s.gstPercent),
    multiErpDiscountPercent: Number(s.multiErpDiscountPercent),
    loyaltyDiscountPercent: Number(s.loyaltyDiscountPercent),
    earlyRenewalDiscountPercent: Number(s.earlyRenewalDiscountPercent),
  };
}

function formatRule(r) {
  return {
    ...r,
    value: Number(r.value),
  };
}

router.get('/settings', async (_req, res, next) => {
  try {
    const settings = await prisma.billingSettings.upsert({
      where: { id: 'default' },
      update: {},
      create: { id: 'default' },
    });
    return res.json({ settings: formatSettings(settings) });
  } catch (err) {
    return next(err);
  }
});

router.put('/settings', validate(settingsSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const data = {
      ...(b.defaultBillingCycle !== undefined ? { defaultBillingCycle: b.defaultBillingCycle } : {}),
      ...(b.defaultBillingMethod !== undefined ? { defaultBillingMethod: b.defaultBillingMethod } : {}),
      ...(b.proRataEnabled !== undefined ? { proRataEnabled: b.proRataEnabled } : {}),
      ...(b.proRataMode !== undefined ? { proRataMode: b.proRataMode } : {}),
      ...(b.defaultTrialDays !== undefined ? { defaultTrialDays: b.defaultTrialDays } : {}),
      ...(b.defaultGraceDays !== undefined ? { defaultGraceDays: b.defaultGraceDays } : {}),
      ...(b.defaultRenewalMode !== undefined ? { defaultRenewalMode: b.defaultRenewalMode } : {}),
      ...(b.gstPercent !== undefined ? { gstPercent: b.gstPercent } : {}),
      ...(b.allowDiscountStacking !== undefined ? { allowDiscountStacking: b.allowDiscountStacking } : {}),
      ...(b.multiErpDiscountPercent !== undefined ? { multiErpDiscountPercent: b.multiErpDiscountPercent } : {}),
      ...(b.loyaltyDiscountPercent !== undefined ? { loyaltyDiscountPercent: b.loyaltyDiscountPercent } : {}),
      ...(b.earlyRenewalDiscountPercent !== undefined ? { earlyRenewalDiscountPercent: b.earlyRenewalDiscountPercent } : {}),
      ...(b.defaultLateFeeRupees !== undefined ? { defaultLateFeePaise: rupeesToPaise(b.defaultLateFeeRupees) } : {}),
    };

    const settings = await prisma.billingSettings.upsert({
      where: { id: 'default' },
      update: data,
      create: { id: 'default', ...data },
    });

    await logAudit({
      req,
      action: 'BILLING_SETTINGS_UPDATED',
      entityType: 'BillingSettings',
      entityId: 'default',
      details: data,
    });

    return res.json({ settings: formatSettings(settings) });
  } catch (err) {
    return next(err);
  }
});

router.get('/rules', async (req, res, next) => {
  try {
    const category = req.query.category ? String(req.query.category).toUpperCase() : undefined;
    const where = category ? { category } : {};
    const rules = await prisma.discountRule.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return res.json({ rules: rules.map(formatRule) });
  } catch (err) {
    return next(err);
  }
});

router.post('/rules', validate(ruleSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const finalValue =
      b.kind === 'FLAT_PAISE'
        ? typeof b.valueRupees === 'number'
          ? rupeesToPaise(b.valueRupees)
          : Math.round(b.value)
        : Math.min(100, b.value);

    const rule = await prisma.discountRule.create({
      data: {
        name: b.name,
        code: b.code || null,
        category: b.category,
        kind: b.kind,
        value: finalValue,
        billingCycle: b.billingCycle || null,
        minUsers: b.minUsers || null,
        minAmountPaise:
          typeof b.minAmountRupees === 'number' ? rupeesToPaise(b.minAmountRupees) : null,
        maxUses: b.maxUses || null,
        validFrom: b.validFrom ? parseDateInput(b.validFrom) : null,
        validUntil: b.validUntil ? parseDateInput(b.validUntil) : null,
        isCombinable: Boolean(b.isCombinable),
        isActive: b.isActive !== false,
        description: b.description || null,
        sortOrder: b.sortOrder ?? 100,
      },
    });

    await logAudit({
      req,
      action: 'DISCOUNT_RULE_CREATED',
      entityType: 'DiscountRule',
      entityId: rule.id,
      details: { name: rule.name, code: rule.code, category: rule.category, kind: rule.kind, value: Number(rule.value) },
    });

    return res.status(201).json({ rule: formatRule(rule) });
  } catch (err) {
    return next(err);
  }
});

router.put('/rules/:id', validate(ruleSchema.partial()), async (req, res, next) => {
  try {
    const existing = await prisma.discountRule.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Discount rule not found' });

    const b = req.validated.body;
    const effectiveKind = b.kind || existing.kind;
    let nextValue;
    if (b.valueRupees !== undefined && effectiveKind === 'FLAT_PAISE') {
      nextValue = rupeesToPaise(b.valueRupees);
    } else if (b.value !== undefined) {
      nextValue = effectiveKind === 'PERCENT' ? Math.min(100, b.value) : Math.round(b.value);
    }

    const updated = await prisma.discountRule.update({
      where: { id: existing.id },
      data: {
        ...(b.name !== undefined ? { name: b.name } : {}),
        ...(b.code !== undefined ? { code: b.code || null } : {}),
        ...(b.category !== undefined ? { category: b.category } : {}),
        ...(b.kind !== undefined ? { kind: b.kind } : {}),
        ...(nextValue !== undefined ? { value: nextValue } : {}),
        ...(b.billingCycle !== undefined ? { billingCycle: b.billingCycle || null } : {}),
        ...(b.minUsers !== undefined ? { minUsers: b.minUsers || null } : {}),
        ...(b.minAmountRupees !== undefined
          ? { minAmountPaise: b.minAmountRupees === null ? null : rupeesToPaise(b.minAmountRupees) }
          : {}),
        ...(b.maxUses !== undefined ? { maxUses: b.maxUses || null } : {}),
        ...(b.validFrom !== undefined ? { validFrom: b.validFrom ? parseDateInput(b.validFrom) : null } : {}),
        ...(b.validUntil !== undefined ? { validUntil: b.validUntil ? parseDateInput(b.validUntil) : null } : {}),
        ...(b.isCombinable !== undefined ? { isCombinable: b.isCombinable } : {}),
        ...(b.isActive !== undefined ? { isActive: b.isActive } : {}),
        ...(b.description !== undefined ? { description: b.description || null } : {}),
        ...(b.sortOrder !== undefined ? { sortOrder: b.sortOrder } : {}),
      },
    });

    await logAudit({
      req,
      action: 'DISCOUNT_RULE_UPDATED',
      entityType: 'DiscountRule',
      entityId: updated.id,
      details: { name: updated.name, code: updated.code, value: Number(updated.value), isActive: updated.isActive },
    });

    return res.json({ rule: formatRule(updated) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/rules/:id', async (req, res, next) => {
  try {
    const existing = await prisma.discountRule.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Discount rule not found' });

    await prisma.discountRule.delete({ where: { id: existing.id } });
    await logAudit({
      req,
      action: 'DISCOUNT_RULE_DELETED',
      entityType: 'DiscountRule',
      entityId: existing.id,
      details: { name: existing.name, code: existing.code },
    });
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/validate-coupon', async (req, res, next) => {
  try {
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ valid: false, error: 'Enter a coupon code' });
    const rule = await prisma.discountRule.findFirst({
      where: { code, category: 'COUPON' },
    });
    if (!rule || !rule.isActive) {
      return res.json({ valid: false, error: 'Coupon code not found or inactive.' });
    }
    const now = Date.now();
    if (rule.validFrom && new Date(rule.validFrom).getTime() > now) {
      return res.json({ valid: false, error: 'Coupon is not active yet.' });
    }
    if (rule.validUntil && new Date(rule.validUntil).getTime() + 86399999 < now) {
      return res.json({ valid: false, error: 'Coupon has expired.' });
    }
    if (rule.maxUses && rule.usedCount >= rule.maxUses) {
      return res.json({ valid: false, error: 'Coupon usage limit reached.' });
    }
    return res.json({ valid: true, rule: formatRule(rule) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
