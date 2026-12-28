const { percentOfPaise } = require('./money');
const {
  computeBillingPeriod,
  formatDateISO,
  formatDateISTISO,
  getEffectiveUserStatus,
  startOfDayUTC,
} = require('./dates');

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

/**
 * Pure invoice calculation engine. All amounts are integer paise.
 *
 * Billing methods:
 * - GLOBAL (default): user-wise, once per active user at highest-priced active access.
 * - PER_ERP: user-wise, charged separately for each active ERP access.
 * - ROLE_WISE: grouped by role (each active access charged at role price, or manual override).
 * - COMPANY_WISE: flat company base fee only (active users included at ₹0 extra).
 *
 * Selective options (optional):
 * - billingMethodOverride: override company default method for this invoice.
 * - selectedUserIds: array of user IDs to include (null/undefined = all active users).
 * - selectedRoleIds: array of role IDs to include (null/undefined = all active roles).
 * - baseFeeOverridePaise: override monthly base fee for this invoice.
 */
function calculateInvoice({
  customer,
  users = [],
  gstPercent = 18,
  periodStart,
  issueDate = new Date(),
  evaluationDate = new Date(),
  issuer = {},
  billingMethodOverride = null,
  selectedUserIds = null,
  selectedRoleIds = null,
  baseFeeOverridePaise = null,
}) {
  const billingCycle = customer.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
  const rawMethod = billingMethodOverride || customer.billingMethod || 'GLOBAL';
  const billingMethod = VALID_BILLING_METHODS.includes(rawMethod) ? rawMethod : 'GLOBAL';
  const multiplier = billingCycle === 'YEARLY' ? 12 : 1;
  const yearlyDiscountPercent =
    billingCycle === 'YEARLY' ? Number(customer.yearlyDiscountPercent || 0) : 0;
  const effectiveGstPercent = Number(gstPercent ?? 18);

  const effectivePeriodStart = startOfDayUTC(periodStart || customer.nextBillingDate || customer.startDate);
  const { periodEnd, nextBillingDate } = computeBillingPeriod(effectivePeriodStart, billingCycle);
  const effectiveIssueDate = startOfDayUTC(issueDate);
  const dueDate = effectivePeriodStart;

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
      // Flat company fee: list active users as included at ₹0 extra.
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
      const periodPaise = monthlyPaise * multiplier;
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
        periodUnitPricePaise: roleMonthlyUnit * multiplier,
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
      // PER_ERP and ROLE_WISE both charge each active access assignment at effective role/override price
      const sortedAccesses = [...activeAccesses].sort((a, b) =>
        String(a.erpInstance.name || '').localeCompare(String(b.erpInstance.name || ''))
      );
      const accessDetails = [];
      let userMonthlyTotal = 0;

      for (const ua of sortedAccesses) {
        const monthlyPaise = getEffectiveAccessPricePaise(ua);
        const periodPaise = monthlyPaise * multiplier;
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
          periodUnitPricePaise: roleMonthlyUnit * multiplier,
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
        periodPricePaise: userMonthlyTotal * multiplier,
        assignedAccesses: accessDetails,
      });
    }
  }

  const monthlyBaseFeePaise =
    baseFeeOverridePaise !== null && baseFeeOverridePaise !== undefined
      ? Math.max(0, Number(baseFeeOverridePaise))
      : Number(customer.baseFeePaise || 0);
  const baseFeePaise = monthlyBaseFeePaise * multiplier;
  const userChargesPaise = monthlyUserChargesPaise * multiplier;
  const grossPaise = baseFeePaise + userChargesPaise;
  const discountPaise =
    billingCycle === 'YEARLY' && yearlyDiscountPercent > 0
      ? percentOfPaise(grossPaise, yearlyDiscountPercent)
      : 0;
  const subtotalPaise = grossPaise - discountPaise;
  const gstAmountPaise = percentOfPaise(subtotalPaise, effectiveGstPercent);
  const totalPaise = subtotalPaise + gstAmountPaise;

  const roleSummary = [...roleMap.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || b.monthlyUnitPricePaise - a.monthlyUnitPricePaise
  );
  const erpBreakdown = [...erpMap.values()].sort((a, b) => a.erpName.localeCompare(b.erpName));

  const priceSnapshot = {
    version: 3,
    generatedAt: new Date().toISOString(),
    issuer: {
      name: issuer.name || '',
      email: issuer.email || '',
      phone: issuer.phone || '',
      address: issuer.address || '',
      gstin: issuer.gstin || '',
    },
    customer: {
      id: customer.id,
      code: customer.code,
      name: customer.name,
      email: customer.email,
      phone: customer.phone || '',
      address: customer.address || '',
      gstin: customer.gstin || '',
      userLimit: customer.userLimit,
      graceDays: customer.graceDays,
    },
    terms: {
      billingCycle,
      billingMethod,
      multiplier,
      periodStart: formatDateISO(effectivePeriodStart),
      periodEnd: formatDateISO(periodEnd),
      dueDate: formatDateISO(dueDate),
      yearlyDiscountPercent,
      gstPercent: effectiveGstPercent,
      selectiveFilterApplied: Boolean(userFilterSet || roleFilterSet),
      selectedUserIds: userFilterSet ? [...userFilterSet] : null,
      selectedRoleIds: roleFilterSet ? [...roleFilterSet] : null,
    },
    amounts: {
      monthlyBaseFeePaise,
      monthlyUserChargesPaise,
      baseFeePaise,
      userChargesPaise,
      grossPaise,
      discountPaise,
      subtotalPaise,
      gstAmountPaise,
      totalPaise,
      monthlyEquivalentTotalPaise: billingCycle === 'YEARLY' ? Math.round(totalPaise / 12) : totalPaise,
    },
    counts: {
      billableUsers: billableUserCount,
      billableSeats: billableSeatCount,
      skippedUsers: skippedUsers.length,
    },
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
    billingMethod,
    baseFeePaise,
    userChargesPaise,
    grossPaise,
    discountPaise,
    subtotalPaise,
    gstPercent: effectiveGstPercent,
    gstAmountPaise,
    totalPaise,
    billableUserCount,
    billableSeatCount,
    roleSummary,
    erpBreakdown,
    userLines,
    skippedUsers,
    priceSnapshot,
  };
}

module.exports = {
  calculateInvoice,
  compareAccessForHighestRole,
  getEffectiveAccessPricePaise,
  VALID_BILLING_METHODS,
};
