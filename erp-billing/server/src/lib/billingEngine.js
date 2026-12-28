const { percentOfPaise } = require('./money');
const {
  computeBillingPeriod,
  formatDateISO,
  formatDateISTISO,
  getCycleMonths,
  getEffectiveUserStatus,
  startOfDayUTC,
} = require('./dates');
const { determineGstSplit, recommendMandateRail } = require('./gstStates');

function getEffectiveAccessPricePaise(userAccess) {
  if (userAccess?.overridePricePaise !== null && userAccess?.overridePricePaise !== undefined) {
    return Number(userAccess.overridePricePaise);
  }
  return Number(userAccess?.role?.monthlyPricePaise || 0);
}

function compareAccessForHighestRole(a, b) {
  const priceDiff = getEffectiveAccessPricePaise(b) - getEffectiveAccessPricePaise(a);
  if (priceDiff !== 0) return priceDiff;
  const orderDiff = (a.role.sortOrder ?? 100) - (b.role.sortOrder ?? 100);
  if (orderDiff !== 0) return orderDiff;
  const roleDiff = String(a.role.name || '').localeCompare(String(b.role.name || ''));
  if (roleDiff !== 0) return roleDiff;
  return String(a.erpInstance.name || '').localeCompare(String(b.erpInstance.name || ''));
}

const VALID_BILLING_METHODS = ['GLOBAL', 'PER_ERP', 'ROLE_WISE', 'COMPANY_WISE'];
const VALID_BILLING_CYCLES = [
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'TWO_YEARLY',
  'THREE_YEARLY',
  'CUSTOM',
];

const DEFAULT_DURATION_DISCOUNTS = {
  MONTHLY: 0,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
  TWO_YEARLY: 18,
  THREE_YEARLY: 22,
  CUSTOM: 0,
};

function computeRuleDiscountPaise(rule, baseAmountPaise) {
  if (!rule || baseAmountPaise <= 0) return 0;
  const val = Number(rule.value || 0);
  if (val <= 0) return 0;
  if (rule.kind === 'FLAT_PAISE') {
    return Math.min(baseAmountPaise, Math.round(val));
  }
  return Math.min(baseAmountPaise, percentOfPaise(baseAmountPaise, Math.min(100, val)));
}

/**
 * Evaluates applicable commercial discounts from DiscountRule[] + optional coupon +
 * customer yearlyDiscountPercent / negotiatedDiscountPercent.
 * Respects stackability (`allowDiscountStacking` or rule `isCombinable`).
 */
function evaluateDiscounts({
  recurringGrossPaise,
  billingCycle,
  billableUserCount,
  distinctErpCount,
  discountRules = null,
  customerYearlyDiscountPercent = 0,
  couponCode = null,
  negotiatedDiscountPercent = 0,
  allowDiscountStacking = false,
  now = new Date(),
  overrideDiscountPercent = null,
}) {
  if (recurringGrossPaise <= 0) {
    return { appliedDiscounts: [], discountPaise: 0, effectiveDiscountPercent: 0, couponError: null };
  }

  if (overrideDiscountPercent !== null && overrideDiscountPercent !== undefined && Number(overrideDiscountPercent) >= 0) {
    const pct = Math.min(100, Number(overrideDiscountPercent));
    const amt = percentOfPaise(recurringGrossPaise, pct);
    return {
      appliedDiscounts:
        pct > 0
          ? [{ code: 'CUSTOM', name: `Manual Discount (${pct}%)`, category: 'NEGOTIATED', kind: 'PERCENT', value: pct, amountPaise: amt }]
          : [],
      discountPaise: amt,
      effectiveDiscountPercent: pct,
      couponError: null,
    };
  }

  // Backward-compatible legacy behavior when no discountRules table array is passed
  if (!Array.isArray(discountRules)) {
    const pct = billingCycle === 'YEARLY' ? Math.max(0, Number(customerYearlyDiscountPercent || 0)) : 0;
    const amt = pct > 0 ? percentOfPaise(recurringGrossPaise, Math.min(100, pct)) : 0;
    return {
      appliedDiscounts:
        amt > 0
          ? [{ code: 'YEARLY_DISC', name: `Yearly Discount (${pct}%)`, category: 'ADVANCE_DURATION', kind: 'PERCENT', value: pct, amountPaise: amt }]
          : [],
      discountPaise: amt,
      effectiveDiscountPercent: pct,
      couponError: null,
    };
  }

  const todayMs = now.getTime();
  const candidates = [];
  let couponError = null;
  const cleanCoupon = couponCode ? String(couponCode).trim().toUpperCase() : '';

  const isDateValid = (rule) => {
    if (rule.validFrom && new Date(rule.validFrom).getTime() > todayMs) return false;
    if (rule.validUntil && new Date(rule.validUntil).getTime() + 86399999 < todayMs) return false;
    return true;
  };

  for (const rule of discountRules) {
    if (!rule || !rule.isActive) continue;
    if (!isDateValid(rule)) continue;
    if (rule.minAmountPaise && recurringGrossPaise < Number(rule.minAmountPaise)) continue;

    if (rule.category === 'ADVANCE_DURATION' && rule.billingCycle === billingCycle) {
      const amountPaise = computeRuleDiscountPaise(rule, recurringGrossPaise);
      if (amountPaise > 0) {
        candidates.push({
          ruleId: rule.id,
          code: rule.code || rule.billingCycle,
          name: rule.name,
          category: rule.category,
          kind: rule.kind,
          value: Number(rule.value),
          isCombinable: Boolean(rule.isCombinable),
          amountPaise,
        });
      }
    } else if (rule.category === 'BULK_USER' && rule.minUsers && billableUserCount >= Number(rule.minUsers)) {
      const amountPaise = computeRuleDiscountPaise(rule, recurringGrossPaise);
      if (amountPaise > 0) {
        candidates.push({
          ruleId: rule.id,
          code: rule.code || 'BULK',
          name: rule.name,
          category: rule.category,
          kind: rule.kind,
          value: Number(rule.value),
          isCombinable: Boolean(rule.isCombinable),
          amountPaise,
        });
      }
    } else if (rule.category === 'MULTI_ERP' && distinctErpCount >= 2) {
      const amountPaise = computeRuleDiscountPaise(rule, recurringGrossPaise);
      if (amountPaise > 0) {
        candidates.push({
          ruleId: rule.id,
          code: rule.code || 'MULTI_ERP',
          name: rule.name,
          category: rule.category,
          kind: rule.kind,
          value: Number(rule.value),
          isCombinable: Boolean(rule.isCombinable),
          amountPaise,
        });
      }
    }
  }

  // Keep only the single highest-value rule per non-coupon category (e.g., 30 users gets 10%, not 5% + 10%)
  const bestByCategory = new Map();
  for (const c of candidates) {
    const prev = bestByCategory.get(c.category);
    if (!prev || c.amountPaise > prev.amountPaise) {
      bestByCategory.set(c.category, c);
    }
  }
  const deduped = [...bestByCategory.values()];

  // Explicit customer yearlyDiscountPercent overrides/competes for YEARLY cycle if higher
  if (billingCycle === 'YEARLY' && Number(customerYearlyDiscountPercent || 0) > 0) {
    const pct = Number(customerYearlyDiscountPercent);
    const amt = percentOfPaise(recurringGrossPaise, pct);
    const prev = deduped.find((d) => d.category === 'ADVANCE_DURATION');
    if (!prev || amt > prev.amountPaise) {
      const idx = deduped.findIndex((d) => d.category === 'ADVANCE_DURATION');
      const entry = {
        ruleId: null,
        code: 'CUSTOMER_YEARLY',
        name: `Company Yearly Discount (${pct}%)`,
        category: 'ADVANCE_DURATION',
        kind: 'PERCENT',
        value: pct,
        isCombinable: false,
        amountPaise: amt,
      };
      if (idx >= 0) deduped[idx] = entry;
      else deduped.push(entry);
    }
  }

  // Coupon code lookup
  if (cleanCoupon) {
    const match = discountRules.find(
      (r) => r.category === 'COUPON' && r.code && String(r.code).toUpperCase() === cleanCoupon
    );
    if (!match) {
      couponError = `Coupon "${cleanCoupon}" not found.`;
    } else if (!match.isActive) {
      couponError = `Coupon "${cleanCoupon}" is inactive.`;
    } else if (!isDateValid(match)) {
      couponError = `Coupon "${cleanCoupon}" is expired or not yet active.`;
    } else if (match.maxUses && Number(match.usedCount || 0) >= Number(match.maxUses)) {
      couponError = `Coupon "${cleanCoupon}" has reached its maximum usage limit.`;
    } else if (match.minAmountPaise && recurringGrossPaise < Number(match.minAmountPaise)) {
      couponError = `Minimum amount of INR ${(Number(match.minAmountPaise) / 100).toFixed(0)} required for "${cleanCoupon}".`;
    } else {
      const amt = computeRuleDiscountPaise(match, recurringGrossPaise);
      if (amt > 0) {
        deduped.push({
          ruleId: match.id,
          code: match.code,
          name: match.name,
          category: 'COUPON',
          kind: match.kind,
          value: Number(match.value),
          isCombinable: Boolean(match.isCombinable),
          amountPaise: amt,
        });
      }
    }
  }

  if (Number(negotiatedDiscountPercent || 0) > 0) {
    const pct = Math.min(100, Number(negotiatedDiscountPercent));
    deduped.push({
      ruleId: null,
      code: 'NEGOTIATED',
      name: `Negotiated Discount (${pct}%)`,
      category: 'NEGOTIATED',
      kind: 'PERCENT',
      value: pct,
      isCombinable: true,
      amountPaise: percentOfPaise(recurringGrossPaise, pct),
    });
  }

  if (deduped.length === 0) {
    return { appliedDiscounts: [], discountPaise: 0, effectiveDiscountPercent: 0, couponError };
  }

  // Decide stacking: combine if global stacking enabled OR pick best non-combinable + combinable addons
  let appliedDiscounts = [];
  if (allowDiscountStacking) {
    appliedDiscounts = deduped;
  } else {
    const combinables = deduped.filter((d) => d.isCombinable);
    const exclusives = deduped.filter((d) => !d.isCombinable);
    if (exclusives.length > 0) {
      exclusives.sort((a, b) => b.amountPaise - a.amountPaise);
      appliedDiscounts = [exclusives[0], ...combinables];
    } else {
      appliedDiscounts = combinables;
    }
  }

  // Cap combined discounts at recurringGrossPaise (sequential cap)
  let remaining = recurringGrossPaise;
  const finalApplied = [];
  let totalDiscount = 0;
  for (const d of appliedDiscounts) {
    if (remaining <= 0) break;
    const applied = Math.min(remaining, d.amountPaise);
    if (applied > 0) {
      finalApplied.push({ ...d, amountPaise: applied });
      totalDiscount += applied;
      remaining -= applied;
    }
  }

  const effectiveDiscountPercent =
    recurringGrossPaise > 0 ? Number(((totalDiscount / recurringGrossPaise) * 100).toFixed(2)) : 0;

  return { appliedDiscounts: finalApplied, discountPaise: totalDiscount, effectiveDiscountPercent, couponError };
}

/**
 * Pure SaaS invoice calculation engine. All amounts are integer paise.
 * Supports MONTHLY, QUARTERLY, HALF_YEARLY, YEARLY, TWO_YEARLY, THREE_YEARLY, CUSTOM,
 * GLOBAL / PER_ERP / ROLE_WISE / COMPANY_WISE methods, extra users above included seat limit,
 * dedicated hosting, storage add-on, add-on modules, one-time setup fee, minimum charge,
 * daily pro-rata scaling, late fees, discount slabs/coupons, credit adjustments, and CGST/SGST split.
 */
function calculateInvoice({
  customer,
  users = [],
  gstPercent = 18,
  periodStart,
  issueDate = new Date(),
  evaluationDate = new Date(),
  issuer = {},
  billingCycleOverride = null,
  customMonthsOverride = null,
  billingMethodOverride = null,
  selectedUserIds = null,
  selectedRoleIds = null,
  baseFeeOverridePaise = null,
  includeSetupFee = null,
  setupFeeOverridePaise = null,
  hostingFeeOverridePaise = null,
  storageAddonOverridePaise = null,
  extraAddons = null,
  proRataDays = null,
  proRataTotalDays = null,
  lateFeePaise = 0,
  creditAdjustmentPaise = 0,
  discountRules = null,
  couponCode = null,
  negotiatedDiscountPercent = 0,
  overrideDiscountPercent = null,
  allowDiscountStacking = false,
  issuerStateCode = null,
  sacCode = null,
  upiAutopayLimitPaise = 1500000,
}) {
  const rawCycle = billingCycleOverride || customer.billingCycle || 'MONTHLY';
  const billingCycle = VALID_BILLING_CYCLES.includes(rawCycle) ? rawCycle : 'MONTHLY';
  const customMonths = Number(customMonthsOverride ?? customer.customBillingMonths ?? 1);
  const rawMethod = billingMethodOverride || customer.billingMethod || 'GLOBAL';
  const billingMethod = VALID_BILLING_METHODS.includes(rawMethod) ? rawMethod : 'GLOBAL';

  const effectivePeriodStart = startOfDayUTC(periodStart || customer.nextBillingDate || customer.startDate);
  const { periodEnd, nextBillingDate, months: multiplier } = computeBillingPeriod(
    effectivePeriodStart,
    billingCycle,
    customMonths
  );
  const effectiveIssueDate = startOfDayUTC(issueDate);
  const dueDate = effectivePeriodStart;
  const effectiveGstPercent = Number(gstPercent ?? 18);

  const hasProRata =
    proRataDays !== null &&
    proRataDays !== undefined &&
    Number(proRataDays) > 0 &&
    Number(proRataTotalDays || 30) > 0 &&
    Number(proRataDays) < Number(proRataTotalDays || 30);
  const proRataRatio = hasProRata
    ? Math.min(1, Number(proRataDays) / Number(proRataTotalDays || 30))
    : 1;

  const userFilterSet = Array.isArray(selectedUserIds) ? new Set(selectedUserIds.map(String)) : null;
  const roleFilterSet = Array.isArray(selectedRoleIds) ? new Set(selectedRoleIds.map(String)) : null;

  const userLines = [];
  const skippedUsers = [];
  const roleMap = new Map();
  const erpMap = new Map();

  let monthlyUserChargesPaise = 0;
  let billableUserCount = 0;
  let billableSeatCount = 0;

  const sortedUsers = [...users].sort((a, b) =>
    String(a.fullName || '').localeCompare(String(b.fullName || ''))
  );

  for (const user of sortedUsers) {
    const status = getEffectiveUserStatus(user, evaluationDate);
    if (status === 'INACTIVE') {
      const reason = !user.isActive
        ? 'User deactivated'
        : `Scheduled inactive from ${formatDateISTISO(user.inactiveFrom)}`;
      skippedUsers.push({ userId: user.id, fullName: user.fullName, reason });
      continue;
    }

    if (userFilterSet && !userFilterSet.has(String(user.id))) {
      skippedUsers.push({ userId: user.id, fullName: user.fullName, reason: 'Excluded by selection' });
      continue;
    }

    let activeAccesses = (user.userAccesses || []).filter(
      (ua) => ua && ua.isActive && ua.role && ua.erpInstance
    );

    if (roleFilterSet) {
      activeAccesses = activeAccesses.filter((ua) => roleFilterSet.has(String(ua.role.id)));
    }

    if (activeAccesses.length === 0) {
      skippedUsers.push({
        userId: user.id,
        fullName: user.fullName,
        reason: roleFilterSet ? 'Role not selected' : 'No active ERP access',
      });
      continue;
    }

    billableUserCount += 1;

    for (const ua of activeAccesses) {
      const existingErp = erpMap.get(ua.erpInstance.id) || {
        erpId: ua.erpInstance.id,
        erpCode: ua.erpInstance.code,
        erpName: ua.erpInstance.name,
        userCount: 0,
      };
      existingErp.userCount += 1;
      erpMap.set(ua.erpInstance.id, existingErp);
    }

    if (billingMethod === 'COMPANY_WISE') {
      billableSeatCount += activeAccesses.length;
      userLines.push({
        lineType: 'COMPANY_INCLUDED_USER',
        userId: user.id,
        fullName: user.fullName,
        email: user.email || null,
        effectiveStatus: status,
        inactiveFrom: user.inactiveFrom ? formatDateISTISO(user.inactiveFrom) : null,
        chargedRoleId: null,
        chargedRoleCode: null,
        chargedRoleName: 'Included in flat fee',
        chargedErpId: null,
        chargedErpName: activeAccesses.map((a) => a.erpInstance.name).join(', '),
        isOverride: false,
        monthlyPricePaise: 0,
        periodPricePaise: 0,
        assignedAccesses: activeAccesses.map((ua) => ({
          erpId: ua.erpInstance.id,
          erpCode: ua.erpInstance.code,
          erpName: ua.erpInstance.name,
          roleId: ua.role.id,
          roleCode: ua.role.code,
          roleName: ua.role.name,
          externalUserId: ua.externalUserId,
          roleMonthlyPricePaise: Number(ua.role.monthlyPricePaise || 0),
          monthlyPricePaise: 0,
          isOverride: false,
          isCharged: false,
        })),
      });

      for (const ua of activeAccesses) {
        const roleEntry = roleMap.get(ua.role.id) || {
          roleId: ua.role.id,
          roleCode: ua.role.code,
          roleName: ua.role.name,
          monthlyUnitPricePaise: 0,
          periodUnitPricePaise: 0,
          count: 0,
          amountPaise: 0,
          hasOverride: false,
          sortOrder: ua.role.sortOrder ?? 100,
        };
        roleEntry.count += 1;
        roleMap.set(ua.role.id, roleEntry);
      }
    } else if (billingMethod === 'GLOBAL') {
      const sortedAccesses = [...activeAccesses].sort(compareAccessForHighestRole);
      const winning = sortedAccesses[0];
      const monthlyPaise = getEffectiveAccessPricePaise(winning);
      const periodPaise = Math.round(monthlyPaise * multiplier * proRataRatio);
      const isOverride =
        winning.overridePricePaise !== null && winning.overridePricePaise !== undefined;

      monthlyUserChargesPaise += monthlyPaise;
      billableSeatCount += 1;

      userLines.push({
        lineType: 'GLOBAL_USER',
        userId: user.id,
        fullName: user.fullName,
        email: user.email || null,
        effectiveStatus: status,
        inactiveFrom: user.inactiveFrom ? formatDateISTISO(user.inactiveFrom) : null,
        chargedRoleId: winning.role.id,
        chargedRoleCode: winning.role.code,
        chargedRoleName: winning.role.name,
        chargedErpId: winning.erpInstance.id,
        chargedErpName: winning.erpInstance.name,
        isOverride,
        monthlyPricePaise: monthlyPaise,
        periodPricePaise: periodPaise,
        assignedAccesses: sortedAccesses.map((ua) => {
          const accMonthly = getEffectiveAccessPricePaise(ua);
          const accOverride = ua.overridePricePaise !== null && ua.overridePricePaise !== undefined;
          return {
            erpId: ua.erpInstance.id,
            erpCode: ua.erpInstance.code,
            erpName: ua.erpInstance.name,
            roleId: ua.role.id,
            roleCode: ua.role.code,
            roleName: ua.role.name,
            externalUserId: ua.externalUserId,
            roleMonthlyPricePaise: Number(ua.role.monthlyPricePaise || 0),
            monthlyPricePaise: accMonthly,
            isOverride: accOverride,
            isCharged: ua.id === winning.id,
          };
        }),
      });

      const roleMonthlyUnit = Number(winning.role.monthlyPricePaise || 0);
      const roleEntry = roleMap.get(winning.role.id) || {
        roleId: winning.role.id,
        roleCode: winning.role.code,
        roleName: winning.role.name,
        monthlyUnitPricePaise: roleMonthlyUnit,
        periodUnitPricePaise: Math.round(roleMonthlyUnit * multiplier * proRataRatio),
        count: 0,
        amountPaise: 0,
        hasOverride: false,
        sortOrder: winning.role.sortOrder ?? 100,
      };
      roleEntry.count += 1;
      roleEntry.amountPaise += periodPaise;
      if (isOverride) roleEntry.hasOverride = true;
      roleMap.set(winning.role.id, roleEntry);
    } else {
      const sortedAccesses = [...activeAccesses].sort((a, b) =>
        String(a.erpInstance.name || '').localeCompare(String(b.erpInstance.name || ''))
      );
      const accessDetails = [];
      let userMonthlyTotal = 0;

      for (const ua of sortedAccesses) {
        const monthlyPaise = getEffectiveAccessPricePaise(ua);
        const periodPaise = Math.round(monthlyPaise * multiplier * proRataRatio);
        const isOverride = ua.overridePricePaise !== null && ua.overridePricePaise !== undefined;
        userMonthlyTotal += monthlyPaise;
        monthlyUserChargesPaise += monthlyPaise;
        billableSeatCount += 1;

        accessDetails.push({
          erpId: ua.erpInstance.id,
          erpCode: ua.erpInstance.code,
          erpName: ua.erpInstance.name,
          roleId: ua.role.id,
          roleCode: ua.role.code,
          roleName: ua.role.name,
          externalUserId: ua.externalUserId,
          roleMonthlyPricePaise: Number(ua.role.monthlyPricePaise || 0),
          monthlyPricePaise: monthlyPaise,
          periodPricePaise: periodPaise,
          isOverride,
          isCharged: true,
        });

        const roleMonthlyUnit = Number(ua.role.monthlyPricePaise || 0);
        const roleEntry = roleMap.get(ua.role.id) || {
          roleId: ua.role.id,
          roleCode: ua.role.code,
          roleName: ua.role.name,
          monthlyUnitPricePaise: roleMonthlyUnit,
          periodUnitPricePaise: Math.round(roleMonthlyUnit * multiplier * proRataRatio),
          count: 0,
          amountPaise: 0,
          hasOverride: false,
          sortOrder: ua.role.sortOrder ?? 100,
        };
        roleEntry.count += 1;
        roleEntry.amountPaise += periodPaise;
        if (isOverride) roleEntry.hasOverride = true;
        roleMap.set(ua.role.id, roleEntry);
      }

      userLines.push({
        lineType: billingMethod === 'ROLE_WISE' ? 'ROLE_USER' : 'PER_ERP_USER',
        userId: user.id,
        fullName: user.fullName,
        email: user.email || null,
        effectiveStatus: status,
        inactiveFrom: user.inactiveFrom ? formatDateISTISO(user.inactiveFrom) : null,
        chargedRoleId: null,
        chargedRoleCode: null,
        chargedRoleName: `${sortedAccesses.length} ERP role${sortedAccesses.length === 1 ? '' : 's'}`,
        chargedErpId: null,
        chargedErpName: sortedAccesses.map((a) => a.erpInstance.name).join(', '),
        isOverride: accessDetails.some((d) => d.isOverride),
        monthlyPricePaise: userMonthlyTotal,
        periodPricePaise: Math.round(userMonthlyTotal * multiplier * proRataRatio),
        assignedAccesses: accessDetails,
      });
    }
  }

  // Optional extra-user overage billing (when company defines includedUsers > 0 & extraUserRatePaise > 0)
  const includedUsers = Math.max(0, Number(customer.includedUsers || 0));
  const extraUserRatePaise = Math.max(0, Number(customer.extraUserRatePaise || 0));
  let extraUsersCount = 0;
  let monthlyExtraUserChargePaise = 0;
  if (billingMethod === 'COMPANY_WISE' && includedUsers > 0 && extraUserRatePaise > 0 && billableUserCount > includedUsers) {
    extraUsersCount = billableUserCount - includedUsers;
    monthlyExtraUserChargePaise = extraUsersCount * extraUserRatePaise;
    monthlyUserChargesPaise += monthlyExtraUserChargePaise;
  }

  const monthlyBaseFeePaise =
    baseFeeOverridePaise !== null && baseFeeOverridePaise !== undefined
      ? Math.max(0, Number(baseFeeOverridePaise))
      : Number(customer.baseFeePaise || 0);

  const monthlyHostingFeePaise =
    hostingFeeOverridePaise !== null && hostingFeeOverridePaise !== undefined
      ? Math.max(0, Number(hostingFeeOverridePaise))
      : Math.max(0, Number(customer.hostingFeePaise || 0));

  const monthlyStorageAddonPaise =
    storageAddonOverridePaise !== null && storageAddonOverridePaise !== undefined
      ? Math.max(0, Number(storageAddonOverridePaise))
      : Math.max(0, Number(customer.storageAddonPaise || 0));

  const rawAddons = Array.isArray(extraAddons)
    ? extraAddons
    : Array.isArray(customer.addonModulesJson)
    ? customer.addonModulesJson
    : [];
  const addonModules = rawAddons
    .filter((a) => a && a.name && Number(a.monthlyPricePaise || 0) > 0)
    .map((a) => ({
      name: String(a.name).trim(),
      monthlyPricePaise: Math.max(0, Math.round(Number(a.monthlyPricePaise || 0))),
      periodPricePaise: Math.round(Math.max(0, Number(a.monthlyPricePaise || 0)) * multiplier * proRataRatio),
    }));
  const monthlyAddonsPaise = addonModules.reduce((s, a) => s + a.monthlyPricePaise, 0);

  // One-time setup fee (never multiplied by billing cycle!)
  const shouldIncludeSetup =
    includeSetupFee === true
      ? true
      : includeSetupFee === false
      ? false
      : Number(customer.setupFeePaise || 0) > 0 && !customer.setupFeeBilled;
  const oneTimeSetupFeePaise = shouldIncludeSetup
    ? Math.max(
        0,
        Math.round(
          setupFeeOverridePaise !== null && setupFeeOverridePaise !== undefined
            ? Number(setupFeeOverridePaise)
            : Number(customer.setupFeePaise || 0)
        )
      )
    : 0;
  const oneTimeLateFeePaise = Math.max(0, Math.round(Number(lateFeePaise || 0)));

  let baseFeePaise = Math.round(monthlyBaseFeePaise * multiplier * proRataRatio);
  const userChargesPaise = Math.round(monthlyUserChargesPaise * multiplier * proRataRatio);
  const hostingFeePaise = Math.round(monthlyHostingFeePaise * multiplier * proRataRatio);
  const storageAddonPaise = Math.round(monthlyStorageAddonPaise * multiplier * proRataRatio);
  const addonsPaise = addonModules.reduce((s, a) => s + a.periodPricePaise, 0);

  // Enforce optional minimum recurring monthly charge
  let minimumTopupPaise = 0;
  const minimumChargePaise = Math.max(0, Number(customer.minimumChargePaise || 0));
  const rawRecurringBeforeMin = baseFeePaise + userChargesPaise + hostingFeePaise + storageAddonPaise + addonsPaise;
  const minForPeriod = Math.round(minimumChargePaise * multiplier * proRataRatio);
  if (minForPeriod > 0 && rawRecurringBeforeMin < minForPeriod) {
    minimumTopupPaise = minForPeriod - rawRecurringBeforeMin;
  }

  const recurringGrossPaise = rawRecurringBeforeMin + minimumTopupPaise;
  const grossPaise = recurringGrossPaise + oneTimeSetupFeePaise + oneTimeLateFeePaise;

  // Apply discounts ONLY to recurring SaaS fees (never silently discount setup/late fees)
  const { appliedDiscounts, discountPaise, effectiveDiscountPercent, couponError } = evaluateDiscounts({
    recurringGrossPaise,
    billingCycle,
    billableUserCount,
    distinctErpCount: erpMap.size,
    discountRules,
    customerYearlyDiscountPercent: customer.yearlyDiscountPercent || 0,
    couponCode,
    negotiatedDiscountPercent,
    overrideDiscountPercent,
    allowDiscountStacking,
    now: evaluationDate,
  });

  const extraLines = [];
  if (extraUsersCount > 0) {
    extraLines.push({
      label: `Additional Users (${extraUsersCount} × INR ${(extraUserRatePaise / 100).toFixed(0)}/mo)`,
      type: 'EXTRA_USERS',
      monthlyPricePaise: monthlyExtraUserChargePaise,
      periodPricePaise: Math.round(monthlyExtraUserChargePaise * multiplier * proRataRatio),
    });
  }
  if (hostingFeePaise > 0) {
    extraLines.push({
      label: 'Dedicated Hosting Fee',
      type: 'HOSTING',
      monthlyPricePaise: monthlyHostingFeePaise,
      periodPricePaise: hostingFeePaise,
    });
  }
  if (storageAddonPaise > 0) {
    extraLines.push({
      label: 'Storage & Backup Add-on',
      type: 'STORAGE',
      monthlyPricePaise: monthlyStorageAddonPaise,
      periodPricePaise: storageAddonPaise,
    });
  }
  for (const a of addonModules) {
    extraLines.push({
      label: `Add-on: ${a.name}`,
      type: 'ADDON_MODULE',
      monthlyPricePaise: a.monthlyPricePaise,
      periodPricePaise: a.periodPricePaise,
    });
  }
  if (minimumTopupPaise > 0) {
    extraLines.push({
      label: 'Minimum Monthly Commitment Adjustment',
      type: 'MINIMUM_CHARGE',
      monthlyPricePaise: Math.max(0, minimumChargePaise - Math.round(rawRecurringBeforeMin / Math.max(1, multiplier * proRataRatio))),
      periodPricePaise: minimumTopupPaise,
    });
  }
  if (oneTimeSetupFeePaise > 0) {
    extraLines.push({
      label: 'One-Time Setup, Migration & Training Fee',
      type: 'SETUP_FEE',
      monthlyPricePaise: 0,
      periodPricePaise: oneTimeSetupFeePaise,
      oneTime: true,
    });
  }
  if (oneTimeLateFeePaise > 0) {
    extraLines.push({
      label: 'Late Payment Fee',
      type: 'LATE_FEE',
      monthlyPricePaise: 0,
      periodPricePaise: oneTimeLateFeePaise,
      oneTime: true,
    });
  }

  const subtotalPaise = Math.max(0, grossPaise - discountPaise);
  const resolvedIssuerState = issuerStateCode || issuer.stateCode || '33';
  const resolvedSacCode = sacCode || issuer.sacCode || '998314';
  const gstSplit = determineGstSplit({
    subtotalPaise,
    gstPercent: effectiveGstPercent,
    issuerStateCode: resolvedIssuerState,
    customerStateCode: customer.stateCode || null,
    customerGstin: customer.gstin || null,
    isExport: Boolean(customer.isExport),
  });
  const gstAmountPaise = gstSplit.gstAmountPaise;
  const cgstPaise = gstSplit.cgstPaise;
  const sgstPaise = gstSplit.sgstPaise;
  const igstPaise = gstSplit.igstPaise;
  const supplyType = gstSplit.supplyType;
  const placeOfSupplyStateCode = gstSplit.placeOfSupplyStateCode;
  const totalBeforeCreditPaise = subtotalPaise + gstAmountPaise;
  const creditAppliedPaise = Math.min(totalBeforeCreditPaise, Math.max(0, Math.round(Number(creditAdjustmentPaise || 0))));
  const totalPaise = Math.max(0, totalBeforeCreditPaise - creditAppliedPaise);
  const recommendedRail = recommendMandateRail(totalPaise, upiAutopayLimitPaise);

  // Compute recurring-only invoice total (excludes one-time setup/late fee)
  const recurringSubtotalPaise = Math.max(0, recurringGrossPaise - discountPaise);
  const recurringGstPaise = percentOfPaise(recurringSubtotalPaise, gstSplit.gstPercent);
  const recurringTotalPaise = recurringSubtotalPaise + recurringGstPaise;

  const monthlyEquivalentTotalPaise =
    multiplier > 0 ? Math.round(recurringTotalPaise / (hasProRata ? multiplier * proRataRatio : multiplier)) : recurringTotalPaise;

  const roleSummary = [...roleMap.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || b.monthlyUnitPricePaise - a.monthlyUnitPricePaise
  );
  const erpBreakdown = [...erpMap.values()].sort((a, b) => a.erpName.localeCompare(b.erpName));

  // Keep baseFeePaise column aligned with stored legacy fields (base fee only; extra lines stay in snapshot)
  const storedBaseFeePlusExtrasPaise = baseFeePaise;

  const priceSnapshot = {
    version: 4,
    generatedAt: new Date().toISOString(),
    issuer: {
      name: issuer.name || '',
      email: issuer.email || '',
      phone: issuer.phone || '',
      address: issuer.address || '',
      gstin: issuer.gstin || '',
      stateCode: resolvedIssuerState,
      sacCode: resolvedSacCode,
    },
    customer: {
      id: customer.id,
      code: customer.code,
      name: customer.name,
      email: customer.email,
      phone: customer.phone || '',
      address: customer.address || '',
      gstin: customer.gstin || '',
      stateCode: placeOfSupplyStateCode,
      isExport: Boolean(customer.isExport),
      lutNumber: customer.lutNumber || '',
      userLimit: customer.userLimit,
      graceDays: customer.graceDays,
      paymentTerms: customer.paymentTerms || 'PREPAID',
      renewalMode: customer.renewalMode || 'BOTH',
    },
    terms: {
      billingCycle,
      customMonths: billingCycle === 'CUSTOM' ? customMonths : multiplier,
      billingMethod,
      multiplier,
      periodStart: formatDateISO(effectivePeriodStart),
      periodEnd: formatDateISO(periodEnd),
      dueDate: formatDateISO(dueDate),
      yearlyDiscountPercent: billingCycle === 'YEARLY' ? Number(customer.yearlyDiscountPercent || 0) : 0,
      effectiveDiscountPercent,
      couponCode: couponCode ? String(couponCode).trim().toUpperCase() : null,
      gstPercent: gstSplit.gstPercent,
      supplyType,
      placeOfSupplyStateCode,
      placeOfSupplyLabel: gstSplit.placeOfSupplyLabel,
      sacCode: resolvedSacCode,
      recommendedRail,
      proRataApplied: hasProRata,
      proRataDays: hasProRata ? Number(proRataDays) : null,
      proRataTotalDays: hasProRata ? Number(proRataTotalDays || 30) : null,
      selectiveFilterApplied: Boolean(userFilterSet || roleFilterSet),
      selectedUserIds: userFilterSet ? [...userFilterSet] : null,
      selectedRoleIds: roleFilterSet ? [...roleFilterSet] : null,
    },
    amounts: {
      monthlyBaseFeePaise,
      monthlyUserChargesPaise,
      monthlyHostingFeePaise,
      monthlyStorageAddonPaise,
      monthlyAddonsPaise,
      baseFeePaise: storedBaseFeePlusExtrasPaise,
      userChargesPaise,
      hostingFeePaise,
      storageAddonPaise,
      addonsPaise,
      minimumTopupPaise,
      setupFeePaise: oneTimeSetupFeePaise,
      lateFeePaise: oneTimeLateFeePaise,
      extraChargesPaise: hostingFeePaise + storageAddonPaise + addonsPaise + minimumTopupPaise + oneTimeSetupFeePaise + oneTimeLateFeePaise,
      recurringGrossPaise,
      grossPaise,
      discountPaise,
      subtotalPaise,
      gstAmountPaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      creditAppliedPaise,
      totalPaise,
      recurringTotalPaise,
      monthlyEquivalentTotalPaise,
    },
    counts: {
      billableUsers: billableUserCount,
      billableSeats: billableSeatCount,
      extraUsersCount,
      distinctErps: erpMap.size,
      skippedUsers: skippedUsers.length,
    },
    appliedDiscounts,
    extraLines,
    roleSummary,
    erpBreakdown,
    userLines,
    skippedUsers,
  };

  return {
    periodStart: effectivePeriodStart,
    periodEnd,
    nextBillingDate,
    issueDate: effectiveIssueDate,
    dueDate,
    billingCycle,
    multiplier,
    billingMethod,
    baseFeePaise: storedBaseFeePlusExtrasPaise,
    userChargesPaise,
    hostingFeePaise,
    storageAddonPaise,
    addonsPaise,
    setupFeePaise: oneTimeSetupFeePaise,
    lateFeePaise: oneTimeLateFeePaise,
    extraChargesPaise: priceSnapshot.amounts.extraChargesPaise,
    grossPaise,
    recurringGrossPaise,
    discountPaise,
    effectiveDiscountPercent,
    appliedDiscounts,
    couponError,
    subtotalPaise,
    gstPercent: gstSplit.gstPercent,
    supplyType,
    placeOfSupplyStateCode,
    placeOfSupplyLabel: gstSplit.placeOfSupplyLabel,
    sacCode: resolvedSacCode,
    recommendedRail,
    gstAmountPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    creditAppliedPaise,
    totalPaise,
    recurringTotalPaise,
    monthlyEquivalentTotalPaise,
    billableUserCount,
    billableSeatCount,
    extraLines,
    roleSummary,
    erpBreakdown,
    userLines,
    skippedUsers,
    priceSnapshot,
  };
}

module.exports = {
  calculateInvoice,
  evaluateDiscounts,
  compareAccessForHighestRole,
  getEffectiveAccessPricePaise,
  getCycleMonths,
  VALID_BILLING_METHODS,
  VALID_BILLING_CYCLES,
  DEFAULT_DURATION_DISCOUNTS,
};
