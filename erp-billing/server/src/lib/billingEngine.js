const { percentOfPaise } = require('./money');
const { computeBillingPeriod, formatDateISO, startOfDayUTC } = require('./dates');

function compareAccessForHighestRole(a, b) {
  const priceDiff = (b.role.monthlyPricePaise || 0) - (a.role.monthlyPricePaise || 0);
  if (priceDiff !== 0) return priceDiff;
  const orderDiff = (a.role.sortOrder ?? 100) - (b.role.sortOrder ?? 100);
  if (orderDiff !== 0) return orderDiff;
  const roleDiff = String(a.role.name || '').localeCompare(String(b.role.name || ''));
  if (roleDiff !== 0) return roleDiff;
  return String(a.erpInstance.name || '').localeCompare(String(b.erpInstance.name || ''));
}

/**
 * Pure invoice calculation engine. All amounts are integer paise.
 *
 * Rules:
 * - GLOBAL (default): each active user with >=1 active ERP access is charged ONCE
 *   at their highest-priced role across all assigned ERPs.
 * - PER_ERP: each active ERP access row is charged separately at that row's role price.
 * - MONTHLY: 1x monthly prices.
 * - YEARLY: 12x monthly prices, minus the company's yearlyDiscountPercent.
 * - Subtotal = baseFee + userCharges - discount.
 * - Total = subtotal + GST (computed on subtotal).
 * - Produces an immutable priceSnapshot to persist on the Invoice record.
 */
function calculateInvoice({
  customer,
  users = [],
  gstPercent = 18,
  periodStart,
  issueDate = new Date(),
  issuer = {},
}) {
  const billingCycle = customer.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
  const billingMethod = customer.billingMethod === 'PER_ERP' ? 'PER_ERP' : 'GLOBAL';
  const multiplier = billingCycle === 'YEARLY' ? 12 : 1;
  const yearlyDiscountPercent =
    billingCycle === 'YEARLY' ? Number(customer.yearlyDiscountPercent || 0) : 0;
  const effectiveGstPercent = Number(gstPercent ?? 18);

  const effectivePeriodStart = startOfDayUTC(periodStart || customer.nextBillingDate || customer.startDate);
  const { periodEnd, nextBillingDate } = computeBillingPeriod(effectivePeriodStart, billingCycle);
  const effectiveIssueDate = startOfDayUTC(issueDate);
  // Advance billing: invoice is due at the start of the billing period.
  const dueDate = effectivePeriodStart;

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
    if (!user.isActive) {
      skippedUsers.push({ userId: user.id, fullName: user.fullName, reason: 'User deactivated' });
      continue;
    }

    const activeAccesses = (user.userAccesses || []).filter(
      (ua) => ua && ua.isActive && ua.role && ua.erpInstance
    );

    if (activeAccesses.length === 0) {
      skippedUsers.push({ userId: user.id, fullName: user.fullName, reason: 'No active ERP access' });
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

    if (billingMethod === 'GLOBAL') {
      const sortedAccesses = [...activeAccesses].sort(compareAccessForHighestRole);
      const winning = sortedAccesses[0];
      const monthlyPaise = Number(winning.role.monthlyPricePaise || 0);
      const periodPaise = monthlyPaise * multiplier;

      monthlyUserChargesPaise += monthlyPaise;
      billableSeatCount += 1;

      userLines.push({
        lineType: 'GLOBAL_USER',
        userId: user.id,
        fullName: user.fullName,
        email: user.email || null,
        chargedRoleId: winning.role.id,
        chargedRoleCode: winning.role.code,
        chargedRoleName: winning.role.name,
        chargedErpId: winning.erpInstance.id,
        chargedErpName: winning.erpInstance.name,
        monthlyPricePaise: monthlyPaise,
        periodPricePaise: periodPaise,
        assignedAccesses: sortedAccesses.map((ua) => ({
          erpId: ua.erpInstance.id,
          erpCode: ua.erpInstance.code,
          erpName: ua.erpInstance.name,
          roleId: ua.role.id,
          roleCode: ua.role.code,
          roleName: ua.role.name,
          externalUserId: ua.externalUserId,
          monthlyPricePaise: Number(ua.role.monthlyPricePaise || 0),
          isCharged: ua.id === winning.id,
        })),
      });

      const roleEntry = roleMap.get(winning.role.id) || {
        roleId: winning.role.id,
        roleCode: winning.role.code,
        roleName: winning.role.name,
        monthlyUnitPricePaise: monthlyPaise,
        periodUnitPricePaise: periodPaise,
        count: 0,
        amountPaise: 0,
        sortOrder: winning.role.sortOrder ?? 100,
      };
      roleEntry.count += 1;
      roleEntry.amountPaise += periodPaise;
      roleMap.set(winning.role.id, roleEntry);
    } else {
      const sortedAccesses = [...activeAccesses].sort((a, b) =>
        String(a.erpInstance.name || '').localeCompare(String(b.erpInstance.name || ''))
      );
      const accessDetails = [];
      let userMonthlyTotal = 0;

      for (const ua of sortedAccesses) {
        const monthlyPaise = Number(ua.role.monthlyPricePaise || 0);
        const periodPaise = monthlyPaise * multiplier;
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
          monthlyPricePaise: monthlyPaise,
          periodPricePaise: periodPaise,
          isCharged: true,
        });

        const roleEntry = roleMap.get(ua.role.id) || {
          roleId: ua.role.id,
          roleCode: ua.role.code,
          roleName: ua.role.name,
          monthlyUnitPricePaise: monthlyPaise,
          periodUnitPricePaise: periodPaise,
          count: 0,
          amountPaise: 0,
          sortOrder: ua.role.sortOrder ?? 100,
        };
        roleEntry.count += 1;
        roleEntry.amountPaise += periodPaise;
        roleMap.set(ua.role.id, roleEntry);
      }

      userLines.push({
        lineType: 'PER_ERP_USER',
        userId: user.id,
        fullName: user.fullName,
        email: user.email || null,
        chargedRoleId: null,
        chargedRoleCode: null,
        chargedRoleName: `${sortedAccesses.length} ERP role${sortedAccesses.length === 1 ? '' : 's'}`,
        chargedErpId: null,
        chargedErpName: sortedAccesses.map((a) => a.erpInstance.name).join(', '),
        monthlyPricePaise: userMonthlyTotal,
        periodPricePaise: userMonthlyTotal * multiplier,
        assignedAccesses: accessDetails,
      });
    }
  }

  const monthlyBaseFeePaise = Number(customer.baseFeePaise || 0);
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
    version: 1,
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

module.exports = { calculateInvoice, compareAccessForHighestRole };
