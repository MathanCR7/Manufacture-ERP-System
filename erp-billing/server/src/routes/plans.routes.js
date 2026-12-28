const express = require('express');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { rupeesToPaise } = require('../lib/money');
const { getEffectiveUserStatus } = require('../lib/dates');
const { calculateInvoice } = require('../lib/billingEngine');
const { generatePricingProposalPdfBuffer } = require('../services/pricingProposalPdf');
const { validate } = require('../middlewares/validate');

const router = express.Router();

// Only the two real optional add-on modules present in the ERP codebase (HRM & CRM)
const DEFAULT_ADDON_CATALOG = [
  {
    key: 'hrm',
    name: 'HRM Module',
    description: 'Employee master, attendance tracking, leave approvals, operations & HR reports',
    monthlyPriceRupees: 1000,
  },
  {
    key: 'crm',
    name: 'CRM Module',
    description: 'Sales pipeline, activities, campaigns, workflows & Google/Zoho Drive documents sync',
    monthlyPriceRupees: 1500,
  },
];

const PREDICTION_CYCLES = ['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'TWO_YEARLY', 'THREE_YEARLY'];

const calcSchema = z.object({
  billingCycle: z
    .enum(['MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'TWO_YEARLY', 'THREE_YEARLY', 'CUSTOM'])
    .default('MONTHLY'),
  customMonths: z.coerce.number().int().min(1).max(60).optional().default(18),
  billingMethod: z.enum(['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE']).default('GLOBAL'),
  baseFeeRupees: z.coerce.number().min(0).max(10000000).default(0),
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

// Public live pricing & advertisement endpoint (aggregated counts only — zero PII!)
router.get('/public', async (_req, res, next) => {
  try {
    const now = new Date();
    const [settings, roles, rules, activeErpCount, activeUsersCount] = await Promise.all([
      prisma.billingSettings.findUnique({ where: { id: 'default' } }),
      prisma.role.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { monthlyPricePaise: 'desc' }],
        include: {
          userAccesses: {
            where: { isActive: true },
            select: { user: { select: { isActive: true, inactiveFrom: true } } },
          },
        },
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

    const roleList = roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      monthlyPricePaise: r.monthlyPricePaise,
      activeSeatCount: (r.userAccesses || []).filter(
        (ua) => ua.user && getEffectiveUserStatus(ua.user, now) !== 'INACTIVE'
      ).length,
    }));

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
        activeRoles: roleList.length,
        gstPercent: Number(settings?.gstPercent ?? env.GST_PERCENT ?? 18),
        defaultTrialDays: settings?.defaultTrialDays ?? 14,
        defaultGraceDays: settings?.defaultGraceDays ?? 7,
        allowDiscountStacking: Boolean(settings?.allowDiscountStacking),
        defaultBaseFeeRupees: 0,
      },
      roles: roleList,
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

// Public live pricing calculator & multi-cycle prediction endpoint backed by the real billing engine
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

    const gstPercent = Number(settings?.gstPercent ?? env.GST_PERCENT ?? 18);
    const allowDiscountStacking = Boolean(settings?.allowDiscountStacking);
    const addonModulesJson = b.selectedAddons.map((a) => ({
      name: a.name,
      monthlyPricePaise: rupeesToPaise(a.monthlyPriceRupees),
    }));

    const runCalcForCycle = (targetCycle, targetCustomMonths = b.customMonths) =>
      calculateInvoice({
        customer: {
          id: 'calc',
          code: 'ESTIMATE',
          name: 'Estimate',
          email: '',
          billingCycle: targetCycle,
          customBillingMonths: targetCustomMonths,
          billingMethod: b.billingMethod,
          baseFeePaise: rupeesToPaise(b.baseFeeRupees),
          setupFeePaise: rupeesToPaise(b.setupFeeRupees),
          setupFeeBilled: false,
          includedUsers: b.includedUsers,
          extraUserRatePaise: rupeesToPaise(b.extraUserRateRupees),
          hostingFeePaise: rupeesToPaise(b.hostingFeeRupees),
          storageAddonPaise: rupeesToPaise(b.storageAddonRupees),
          addonModulesJson,
          yearlyDiscountPercent: 0,
          userLimit: 10000,
          graceDays: settings?.defaultGraceDays ?? 7,
          startDate: new Date(),
          nextBillingDate: new Date(),
        },
        users: fakeUsers,
        gstPercent,
        periodStart: new Date(),
        includeSetupFee: b.setupFeeRupees > 0,
        proRataDays: b.proRataDays || null,
        proRataTotalDays: b.proRataTotalDays || null,
        discountRules: rules,
        couponCode: b.couponCode || null,
        allowDiscountStacking,
      });

    const calc = runCalcForCycle(b.billingCycle, b.customMonths);

    const predictions = PREDICTION_CYCLES.map((cy) => {
      const p = runCalcForCycle(cy);
      return {
        billingCycle: cy,
        months: p.multiplier,
        recurringGrossPaise: p.recurringGrossPaise,
        discountPaise: p.discountPaise,
        effectiveDiscountPercent: p.effectiveDiscountPercent,
        subtotalPaise: p.subtotalPaise,
        gstAmountPaise: p.gstAmountPaise,
        firstInvoiceTotalPaise: p.totalPaise,
        recurringTotalPaise: p.recurringTotalPaise,
        monthlyEquivalentPaise: p.monthlyEquivalentTotalPaise,
      };
    });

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
        recurringGrossPaise: calc.recurringGrossPaise,
        grossPaise: calc.grossPaise,
        discountPaise: calc.discountPaise,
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
      predictions,
    });
  } catch (err) {
    return next(err);
  }
});

// Public dynamic Executive Technical Audit & Commercial Pricing Proposal PDF
router.get('/proposal-pdf', async (_req, res, next) => {
  try {
    const now = new Date();
    const [settings, roles, rules, activeErps] = await Promise.all([
      prisma.billingSettings.findUnique({ where: { id: 'default' } }),
      prisma.role.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { monthlyPricePaise: 'desc' }],
        include: {
          userAccesses: {
            where: { isActive: true },
            select: { user: { select: { isActive: true, inactiveFrom: true } } },
          },
        },
      }),
      prisma.discountRule.findMany({
        where: { isActive: true, category: 'ADVANCE_DURATION' },
        orderBy: [{ sortOrder: 'asc' }],
      }),
      prisma.erpInstance.count({ where: { status: 'ACTIVE' } }),
    ]);

    const rolePayload = roles.map((r) => ({
      code: r.code,
      name: r.name,
      monthlyPricePaise: r.monthlyPricePaise,
      activeSeatCount: (r.userAccesses || []).filter(
        (ua) => ua.user && getEffectiveUserStatus(ua.user, now) !== 'INACTIVE'
      ).length,
    }));

    const buffer = await generatePricingProposalPdfBuffer({
      brand: {
        name: env.COMPANY_NAME || 'ERP Billing Console',
        email: env.SUPPORT_EMAIL || 'mathansethupathy@gmail.com',
        phone: env.SUPPORT_PHONE || '9360163523',
      },
      roles: rolePayload,
      durationSlabs: rules.map((r) => ({ billingCycle: r.billingCycle, value: Number(r.value) })),
      gstPercent: Number(settings?.gstPercent ?? env.GST_PERCENT ?? 18),
      activeErps,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="ERP-Technical-Audit-and-Pricing-Proposal.pdf"');
    res.setHeader('Content-Length', buffer.length);
    return res.end(buffer);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
