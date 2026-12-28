const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { rupeesToPaise } = require('../lib/money');
const { calculateInvoice } = require('../lib/billingEngine');
const { validate } = require('../middlewares/validate');

const router = express.Router();

const DEFAULT_ADDON_CATALOG = [
  { key: 'hr', name: 'HR & Attendance Module', monthlyPriceRupees: 1000 },
  { key: 'payroll', name: 'Payroll & Compliance', monthlyPriceRupees: 1200 },
  { key: 'crm', name: 'Sales CRM & Drive Sync', monthlyPriceRupees: 1500 },
  { key: 'analytics', name: 'Executive BI Analytics', monthlyPriceRupees: 900 },
  { key: 'integrations', name: 'API & Webhook Integrations', monthlyPriceRupees: 750 },
];

const calcSchema = z.object({
  billingCycle: z
    .enum(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'TWO_YEARLY', 'THREE_YEARLY', 'CUSTOM'])
    .default('YEARLY'),
  customMonths: z.coerce.number().int().min(1).max(60).optional().default(18),
  billingMethod: z.enum(['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE']).default('GLOBAL'),
  baseFeeRupees: z.coerce.number().min(0).max(10000000).default(3000),
  setupFeeRupees: z.coerce.number().min(0).max(10000000).default(0),
  hostingFeeRupees: z.coerce.number().min(0).max(10000000).default(0),
  storageAddonRupees: z.coerce.number().min(0).max(10000000).default(0),
  includedUsers: z.coerce.number().int().min(0).max(10000).default(0),
  extraUserRateRupees: z.coerce.number().min(0).max(100000).default(300),
  erpCount: z.coerce.number().int().min(1).max(10).default(1),
  roleQuantities: z.record(z.string(), z.coerce.number().int().min(0).max(1000)).optional().default({}),
  selectedAddons: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        monthlyPriceRupees: z.coerce.number().min(0).max(1000000),
      })
    )
    .optional()
    .default([]),
  couponCode: z.string().trim().max(40).optional().nullable(),
  proRataDays: z.coerce.number().int().min(1).max(31).optional().nullable(),
  proRataTotalDays: z.coerce.number().int().min(1).max(31).optional().nullable(),
});

// Public live pricing & advertisement endpoint (no PII or customer records exposed!)
router.get('/public', async (_req, res, next) => {
  try {
    const [settings, roles, rules, activeErpCount, activeUsersCount] = await Promise.all([
      prisma.billingSettings.findUnique({ where: { id: 'default' } }),
      prisma.role.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { monthlyPricePaise: 'desc' }],
        select: { id: true, code: true, name: true, description: true, monthlyPricePaise: true },
      }),
      prisma.discountRule.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { value: 'asc' }],
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          kind: true,
          value: true,
          billingCycle: true,
          minUsers: true,
          isCombinable: true,
          description: true,
        },
      }),
      prisma.erpInstance.count({ where: { status: 'ACTIVE' } }),
      prisma.user.count({ where: { isActive: true } }),
    ]);

    return res.json({
      brand: {
        name: env.COMPANY_NAME || 'ERP Billing Console',
        email: env.SUPPORT_EMAIL || 'mathansethupathy@gmail.com',
        phone: env.SUPPORT_PHONE || '9360163523',
        whatsapp: env.SUPPORT_WHATSAPP || '9360163523',
      },
      stats: {
        activeErps: activeErpCount,
        activeUsers: activeUsersCount,
        activeRoles: roles.length,
        gstPercent: Number(settings?.gstPercent ?? env.GST_PERCENT ?? 18),
        defaultTrialDays: settings?.defaultTrialDays ?? 14,
        defaultGraceDays: settings?.defaultGraceDays ?? 7,
        allowDiscountStacking: Boolean(settings?.allowDiscountStacking),
      },
      roles,
      durationSlabs: rules
        .filter((r) => r.category === 'ADVANCE_DURATION')
        .map((r) => ({ ...r, value: Number(r.value) })),
      bulkSlabs: rules
        .filter((r) => r.category === 'BULK_USER' || r.category === 'MULTI_ERP')
        .map((r) => ({ ...r, value: Number(r.value) })),
      addonCatalog: DEFAULT_ADDON_CATALOG,
    });
  } catch (err) {
    return next(err);
  }
});

// Public live pricing calculator endpoint backed by the real billing engine
router.post('/calculate', validate(calcSchema), async (req, res, next) => {
  try {
    const b = req.validated.body;
    const [settings, roles, rules] = await Promise.all([
      prisma.billingSettings.findUnique({ where: { id: 'default' } }),
      prisma.role.findMany({ where: { isActive: true } }),
      prisma.discountRule.findMany({ where: { isActive: true } }),
    ]);

    const roleById = new Map(roles.map((r) => [r.id, r]));
    const fakeUsers = [];
    let idx = 1;
    for (const [roleId, rawQty] of Object.entries(b.roleQuantities || {})) {
      const role = roleById.get(roleId);
      const qty = Number(rawQty || 0);
      if (!role || qty <= 0) continue;
      for (let i = 0; i < qty; i++) {
        const accesses = [];
        for (let e = 0; e < b.erpCount; e++) {
          accesses.push({
            id: `ua_${idx}_${e}`,
            isActive: true,
            externalUserId: `calc_${idx}_${e}`,
            role,
            erpInstance: { id: `erp_${e}`, code: `ERP_${e + 1}`, name: `ERP ${e + 1}` },
          });
        }
        fakeUsers.push({
          id: `u_${idx}`,
          fullName: `User ${idx}`,
          isActive: true,
          inactiveFrom: null,
          userAccesses: accesses,
        });
        idx += 1;
      }
    }

    const calc = calculateInvoice({
      customer: {
        id: 'calc',
        code: 'ESTIMATE',
        name: 'Estimate',
        email: '',
        billingCycle: b.billingCycle,
        customBillingMonths: b.customMonths,
        billingMethod: b.billingMethod,
        baseFeePaise: rupeesToPaise(b.baseFeeRupees),
        setupFeePaise: rupeesToPaise(b.setupFeeRupees),
        setupFeeBilled: false,
        includedUsers: b.includedUsers,
        extraUserRatePaise: rupeesToPaise(b.extraUserRateRupees),
        hostingFeePaise: rupeesToPaise(b.hostingFeeRupees),
        storageAddonPaise: rupeesToPaise(b.storageAddonRupees),
        addonModulesJson: b.selectedAddons.map((a) => ({
          name: a.name,
          monthlyPricePaise: rupeesToPaise(a.monthlyPriceRupees),
        })),
        yearlyDiscountPercent: 0,
        userLimit: 10000,
        graceDays: settings?.defaultGraceDays ?? 7,
        startDate: new Date(),
        nextBillingDate: new Date(),
      },
      users: fakeUsers,
      gstPercent: Number(settings?.gstPercent ?? env.GST_PERCENT ?? 18),
      periodStart: new Date(),
      includeSetupFee: b.setupFeeRupees > 0,
      proRataDays: b.proRataDays || null,
      proRataTotalDays: b.proRataTotalDays || null,
      discountRules: rules,
      couponCode: b.couponCode || null,
      allowDiscountStacking: Boolean(settings?.allowDiscountStacking),
    });

    // Also compute equivalent monthly full-price total for savings comparison
    const monthlyBaseline = calc.recurringGrossPaise;
    const savingsPaise = calc.discountPaise;

    return res.json({
      estimate: {
        billingCycle: calc.billingCycle,
        multiplier: calc.multiplier,
        billingMethod: calc.billingMethod,
        billableUsers: calc.billableUserCount,
        billableSeats: calc.billableSeatCount,
        baseFeePaise: calc.baseFeePaise,
        userChargesPaise: calc.userChargesPaise,
        hostingFeePaise: calc.hostingFeePaise,
        storageAddonPaise: calc.storageAddonPaise,
        addonsPaise: calc.addonsPaise,
        setupFeePaise: calc.setupFeePaise,
        recurringGrossPaise: monthlyBaseline,
        grossPaise: calc.grossPaise,
        discountPaise: savingsPaise,
        effectiveDiscountPercent: calc.effectiveDiscountPercent,
        appliedDiscounts: calc.appliedDiscounts,
        couponError: calc.couponError,
        subtotalPaise: calc.subtotalPaise,
        gstPercent: calc.gstPercent,
        gstAmountPaise: calc.gstAmountPaise,
        cgstPaise: calc.cgstPaise,
        sgstPaise: calc.sgstPaise,
        firstInvoiceTotalPaise: calc.totalPaise,
        recurringInvoiceTotalPaise: calc.recurringTotalPaise,
        monthlyEquivalentPaise: calc.monthlyEquivalentTotalPaise,
        roleSummary: calc.roleSummary,
        extraLines: calc.extraLines,
      },
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
