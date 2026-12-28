const { calculateInvoice } = require('../src/lib/billingEngine');
const { computeBillingPeriod, addMonthsUTC } = require('../src/lib/dates');

function buildSampleData(overrides = {}) {
  const roles = {
    MAIN_ADMIN: { id: 'r1', code: 'MAIN_ADMIN', name: 'Main Admin', monthlyPricePaise: 80000, sortOrder: 1 },
    SUPERVISOR: { id: 'r2', code: 'SUPERVISOR', name: 'Supervisor', monthlyPricePaise: 60000, sortOrder: 2 },
    PURCHASE_ACCOUNTANT: { id: 'r3', code: 'PURCHASE_ACCOUNTANT', name: 'Purchase Accountant', monthlyPricePaise: 50000, sortOrder: 3 },
    MATERIALS_RECEIVER: { id: 'r4', code: 'MATERIALS_RECEIVER', name: 'Materials Receiver', monthlyPricePaise: 40000, sortOrder: 4 },
    LAB_ASSISTANT: { id: 'r5', code: 'LAB_ASSISTANT', name: 'Lab Assistant', monthlyPricePaise: 30000, sortOrder: 5 },
    FREE_VIEWER: { id: 'r6', code: 'FREE_VIEWER', name: 'Viewer (Free)', monthlyPricePaise: 0, sortOrder: 6 },
  };

  const erps = {
    MFG: { id: 'e1', code: 'MFG_ERP', name: 'Manufacturing ERP' },
    FOOD: { id: 'e2', code: 'FOOD_ERP', name: 'Food ERP' },
  };

  const customer = {
    id: 'c1',
    code: 'ABC_MFG',
    name: 'ABC Manufacturing Pvt Ltd',
    email: 'accounts@abcmfg.example.com',
    billingCycle: 'MONTHLY',
    billingMethod: 'GLOBAL',
    baseFeePaise: 0,
    yearlyDiscountPercent: 10,
    userLimit: 10,
    graceDays: 7,
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    nextBillingDate: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };

  const users = [
    {
      id: 'u1',
      fullName: 'Arun',
      email: 'arun@abcmfg.example.com',
      isActive: true,
      userAccesses: [
        { id: 'ua1', isActive: true, erpInstance: erps.MFG, role: roles.SUPERVISOR, externalUserId: '101' },
        { id: 'ua2', isActive: true, erpInstance: erps.FOOD, role: roles.PURCHASE_ACCOUNTANT, externalUserId: '201' },
      ],
    },
    {
      id: 'u2',
      fullName: 'Kumar',
      email: 'kumar@abcmfg.example.com',
      isActive: true,
      userAccesses: [
        { id: 'ua3', isActive: true, erpInstance: erps.MFG, role: roles.MATERIALS_RECEIVER, externalUserId: '102' },
      ],
    },
    {
      id: 'u3',
      fullName: 'Priya',
      email: 'priya@abcmfg.example.com',
      isActive: true,
      userAccesses: [
        { id: 'ua4', isActive: true, erpInstance: erps.FOOD, role: roles.MAIN_ADMIN, externalUserId: '202' },
      ],
    },
  ];

  return { customer, users, roles, erps };
}

describe('Billing Engine Calculations', () => {
  test('GLOBAL monthly billing charges Arun once at Supervisor (₹600), total ₹1,800 + 18% GST = ₹2,124', () => {
    const { customer, users } = buildSampleData({ billingMethod: 'GLOBAL', billingCycle: 'MONTHLY' });
    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });

    expect(inv.billableUserCount).toBe(3);
    expect(inv.billableSeatCount).toBe(3);
    expect(inv.baseFeePaise).toBe(0);
    expect(inv.userChargesPaise).toBe(180000); // ₹1,800
    expect(inv.discountPaise).toBe(0);
    expect(inv.subtotalPaise).toBe(180000);
    expect(inv.gstAmountPaise).toBe(32400); // ₹324
    expect(inv.totalPaise).toBe(212400); // ₹2,124

    // Arun should be billed at Supervisor (₹600)
    const arun = inv.userLines.find((l) => l.fullName === 'Arun');
    expect(arun.periodPricePaise).toBe(60000);
    expect(arun.chargedRoleCode).toBe('SUPERVISOR');

    // Role-wise summary: Main Admin 1 (₹800), Supervisor 1 (₹600), Materials Receiver 1 (₹400)
    expect(inv.roleSummary).toHaveLength(3);
    expect(inv.roleSummary.find((r) => r.roleCode === 'MAIN_ADMIN')).toMatchObject({ count: 1, amountPaise: 80000 });
    expect(inv.roleSummary.find((r) => r.roleCode === 'SUPERVISOR')).toMatchObject({ count: 1, amountPaise: 60000 });
    expect(inv.roleSummary.find((r) => r.roleCode === 'MATERIALS_RECEIVER')).toMatchObject({ count: 1, amountPaise: 40000 });
  });

  test('PER_ERP monthly billing charges Arun twice (₹600 + ₹500), total ₹2,300 + 18% GST = ₹2,714', () => {
    const { customer, users } = buildSampleData({ billingMethod: 'PER_ERP', billingCycle: 'MONTHLY' });
    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });

    expect(inv.billableUserCount).toBe(3);
    expect(inv.billableSeatCount).toBe(4);
    expect(inv.userChargesPaise).toBe(230000); // ₹2,300
    expect(inv.gstAmountPaise).toBe(41400); // ₹414
    expect(inv.totalPaise).toBe(271400); // ₹2,714

    const arun = inv.userLines.find((l) => l.fullName === 'Arun');
    expect(arun.periodPricePaise).toBe(110000);
    expect(inv.roleSummary.find((r) => r.roleCode === 'PURCHASE_ACCOUNTANT')).toMatchObject({ count: 1, amountPaise: 50000 });
  });

  test('YEARLY cycle multiplies (base fee + user charges) by 12, subtracts discount, then adds GST', () => {
    const { customer, users } = buildSampleData({
      billingMethod: 'GLOBAL',
      billingCycle: 'YEARLY',
      baseFeePaise: 50000, // ₹500/month
      yearlyDiscountPercent: 10,
    });
    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });

    // Monthly = 500 + 1800 = ₹2,300 -> x12 = ₹27,600 (2,760,000 paise)
    expect(inv.baseFeePaise).toBe(600000);
    expect(inv.userChargesPaise).toBe(2160000);
    expect(inv.grossPaise).toBe(2760000);
    // 10% discount = ₹2,760
    expect(inv.discountPaise).toBe(276000);
    expect(inv.subtotalPaise).toBe(2484000);
    // 18% GST on ₹24,840 = ₹4,471.20 (447,120 paise)
    expect(inv.gstAmountPaise).toBe(447120);
    expect(inv.totalPaise).toBe(2931120);
  });

  test('Free role (₹0) and deactivated users are handled accurately', () => {
    const { customer, users, roles, erps } = buildSampleData();
    users.push({
      id: 'u4',
      fullName: 'Guest Viewer',
      isActive: true,
      userAccesses: [{ id: 'ua5', isActive: true, erpInstance: erps.MFG, role: roles.FREE_VIEWER, externalUserId: '104' }],
    });
    users.push({
      id: 'u5',
      fullName: 'Former Staff',
      isActive: false,
      userAccesses: [{ id: 'ua6', isActive: true, erpInstance: erps.MFG, role: roles.MAIN_ADMIN, externalUserId: '105' }],
    });

    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });
    expect(inv.billableUserCount).toBe(4);
    expect(inv.skippedUsers).toHaveLength(1);
    expect(inv.skippedUsers[0].fullName).toBe('Former Staff');
    expect(inv.userChargesPaise).toBe(180000); // Free viewer adds ₹0
  });

  test('Price snapshot remains unchanged when live role prices change later', () => {
    const { customer, users, roles } = buildSampleData();
    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });

    // Mutate live role price after invoice creation
    roles.MAIN_ADMIN.monthlyPricePaise = 200000;
    expect(inv.priceSnapshot.roleSummary.find((r) => r.roleCode === 'MAIN_ADMIN').amountPaise).toBe(80000);
    expect(inv.priceSnapshot.amounts.totalPaise).toBe(212400);
  });

  test('Month-end clamping works properly for Jan 31 -> Feb 28/29', () => {
    const febNonLeap = addMonthsUTC('2026-01-31', 1);
    expect(febNonLeap.toISOString().slice(0, 10)).toBe('2026-02-28');
    const febLeap = addMonthsUTC('2024-01-31', 1);
    expect(febLeap.toISOString().slice(0, 10)).toBe('2024-02-29');

    const period = computeBillingPeriod('2026-12-01', 'MONTHLY');
    expect(period.periodStart.toISOString().slice(0, 10)).toBe('2026-12-01');
    expect(period.periodEnd.toISOString().slice(0, 10)).toBe('2026-12-31');
    expect(period.nextBillingDate.toISOString().slice(0, 10)).toBe('2027-01-01');
  });

  test('Manual per-user per-ERP price override (custom amount and 0=free) overrides role price', () => {
    const { customer, users } = buildSampleData({ billingMethod: 'GLOBAL', billingCycle: 'MONTHLY' });
    // Override Priya (Main Admin ₹800) to ₹0 (free)
    users[2].userAccesses[0].overridePricePaise = 0;
    // Override Arun Food ERP (Purchase Accountant ₹500) to ₹900 (higher than Supervisor ₹600!)
    users[0].userAccesses[1].overridePricePaise = 90000;

    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });
    // Arun ₹900 + Kumar ₹400 + Priya ₹0 = ₹1,300
    expect(inv.userChargesPaise).toBe(130000);
    expect(inv.userLines.find((l) => l.fullName === 'Arun')).toMatchObject({
      periodPricePaise: 90000,
      isOverride: true,
      chargedRoleCode: 'PURCHASE_ACCOUNTANT',
    });
    expect(inv.userLines.find((l) => l.fullName === 'Priya')).toMatchObject({
      periodPricePaise: 0,
      isOverride: true,
    });
  });

  test('Scheduled inactiveFrom (IST start of day) keeps user billed before date and excludes on/after date', () => {
    const { startOfDayIST } = require('../src/lib/dates');
    const { customer, users } = buildSampleData({ billingMethod: 'GLOBAL', billingCycle: 'MONTHLY' });
    users[1].inactiveFrom = startOfDayIST('2026-12-10'); // Kumar scheduled inactive 10 Dec 2026 00:00 IST

    // 09 Dec 2026 23:59 IST (= 2026-12-09T18:29:00Z) -> Kumar still SCHEDULED & billed
    const before = calculateInvoice({
      customer,
      users,
      gstPercent: 18,
      periodStart: '2026-12-01',
      evaluationDate: new Date('2026-12-09T18:29:00.000Z'),
    });
    expect(before.billableUserCount).toBe(3);
    expect(before.userChargesPaise).toBe(180000);
    expect(before.userLines.find((l) => l.fullName === 'Kumar').effectiveStatus).toBe('SCHEDULED');

    // 10 Dec 2026 00:00 IST (= 2026-12-09T18:30:00Z) -> Kumar is INACTIVE & excluded
    const onCutoff = calculateInvoice({
      customer,
      users,
      gstPercent: 18,
      periodStart: '2026-12-01',
      evaluationDate: new Date('2026-12-09T18:30:00.000Z'),
    });
    expect(onCutoff.billableUserCount).toBe(2);
    expect(onCutoff.userChargesPaise).toBe(140000);
    expect(onCutoff.skippedUsers[0].fullName).toBe('Kumar');
  });

  test('COMPANY_WISE flat fee bills base fee only and includes active users at ₹0', () => {
    const { customer, users } = buildSampleData({
      billingMethod: 'COMPANY_WISE',
      billingCycle: 'MONTHLY',
      baseFeePaise: 250000, // ₹2,500 flat/month
    });
    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });
    expect(inv.baseFeePaise).toBe(250000);
    expect(inv.userChargesPaise).toBe(0);
    expect(inv.subtotalPaise).toBe(250000);
    expect(inv.gstAmountPaise).toBe(45000);
    expect(inv.totalPaise).toBe(295000);
    expect(inv.billableUserCount).toBe(3);
  });

  test('ROLE_WISE and selective user/role filters calculate exact subtotal', () => {
    const { customer, users, roles } = buildSampleData({ billingMethod: 'GLOBAL', billingCycle: 'MONTHLY' });

    // Selective user filter: include only Arun & Priya (₹600 + ₹800 = ₹1,400)
    const userSel = calculateInvoice({
      customer,
      users,
      gstPercent: 18,
      periodStart: '2026-12-01',
      selectedUserIds: ['u1', 'u3'],
    });
    expect(userSel.billableUserCount).toBe(2);
    expect(userSel.userChargesPaise).toBe(140000);

    // ROLE_WISE with selected roles: Supervisor (₹600) + Purchase Accountant (₹500) = ₹1,100
    const roleSel = calculateInvoice({
      customer,
      users,
      gstPercent: 18,
      periodStart: '2026-12-01',
      billingMethodOverride: 'ROLE_WISE',
      selectedRoleIds: [roles.SUPERVISOR.id, roles.PURCHASE_ACCOUNTANT.id],
    });
    expect(roleSel.billingMethod).toBe('ROLE_WISE');
    expect(roleSel.userChargesPaise).toBe(110000);
    expect(roleSel.billableSeatCount).toBe(2);
  });

  test('Multi-cycle advance discounts: Quarterly 3%, Half-Yearly 6%, Yearly 12%, 2-Year 18%, 3-Year 22%, Custom 18mo', () => {
    const discountRules = [
      { id: 'd1', code: 'Q', name: 'Quarterly 3%', category: 'ADVANCE_DURATION', kind: 'PERCENT', value: 3, billingCycle: 'QUARTERLY', isActive: true, isCombinable: false },
      { id: 'd2', code: 'H', name: 'Half-Yearly 6%', category: 'ADVANCE_DURATION', kind: 'PERCENT', value: 6, billingCycle: 'HALF_YEARLY', isActive: true, isCombinable: false },
      { id: 'd3', code: 'Y', name: 'Yearly 12%', category: 'ADVANCE_DURATION', kind: 'PERCENT', value: 12, billingCycle: 'YEARLY', isActive: true, isCombinable: false },
      { id: 'd4', code: '2Y', name: '2-Year 18%', category: 'ADVANCE_DURATION', kind: 'PERCENT', value: 18, billingCycle: 'TWO_YEARLY', isActive: true, isCombinable: false },
      { id: 'd5', code: '3Y', name: '3-Year 22%', category: 'ADVANCE_DURATION', kind: 'PERCENT', value: 22, billingCycle: 'THREE_YEARLY', isActive: true, isCombinable: false },
    ];
    const base = { billingMethod: 'COMPANY_WISE', baseFeePaise: 500000, yearlyDiscountPercent: 0 };

    const q = calculateInvoice({ customer: { ...buildSampleData(base).customer, billingCycle: 'QUARTERLY' }, users: [], discountRules, gstPercent: 18 });
    expect(q.multiplier).toBe(3);
    expect(q.discountPaise).toBe(45000); // 3% of 15,000 = ₹450
    expect(q.subtotalPaise).toBe(1455000);

    const h = calculateInvoice({ customer: { ...buildSampleData(base).customer, billingCycle: 'HALF_YEARLY' }, users: [], discountRules, gstPercent: 18 });
    expect(h.multiplier).toBe(6);
    expect(h.subtotalPaise).toBe(2820000); // ₹28,200

    const y = calculateInvoice({ customer: { ...buildSampleData(base).customer, billingCycle: 'YEARLY' }, users: [], discountRules, gstPercent: 18 });
    expect(y.multiplier).toBe(12);
    expect(y.subtotalPaise).toBe(5280000); // ₹52,800

    const y2 = calculateInvoice({ customer: { ...buildSampleData(base).customer, billingCycle: 'TWO_YEARLY' }, users: [], discountRules, gstPercent: 18 });
    expect(y2.multiplier).toBe(24);
    expect(y2.discountPaise).toBe(2160000); // Save ₹21,600!
    expect(y2.subtotalPaise).toBe(9840000); // ₹98,400

    const y3 = calculateInvoice({ customer: { ...buildSampleData(base).customer, billingCycle: 'THREE_YEARLY' }, users: [], discountRules, gstPercent: 18 });
    expect(y3.multiplier).toBe(36);
    expect(y3.discountPaise).toBe(3960000); // 22% of ₹1,80,000 = ₹39,600

    const cust = calculateInvoice({ customer: { ...buildSampleData(base).customer, billingCycle: 'CUSTOM', customBillingMonths: 18 }, users: [], discountRules, gstPercent: 18 });
    expect(cust.multiplier).toBe(18);
    expect(cust.baseFeePaise).toBe(9000000);
  });

  test('Commercial ABC example: Base ₹3,000 + 5 extra users × ₹300 + HR ₹1,000 + Hosting ₹2,000 + Setup ₹5,000 = ₹14,750 first, ₹8,850 recurring', () => {
    const { roles, erps } = buildSampleData();
    const customer = {
      id: 'c_abc',
      code: 'ABC_FULL',
      name: 'ABC Manufacturing Pvt Ltd',
      email: 'abc@example.com',
      billingCycle: 'MONTHLY',
      billingMethod: 'COMPANY_WISE',
      baseFeePaise: 300000, // ₹3,000
      setupFeePaise: 500000, // ₹5,000 one-time
      setupFeeBilled: false,
      includedUsers: 10,
      extraUserRatePaise: 30000, // ₹300/extra user
      hostingFeePaise: 200000, // ₹2,000
      storageAddonPaise: 0,
      addonModulesJson: [{ name: 'HR Module', monthlyPricePaise: 100000 }], // ₹1,000
      yearlyDiscountPercent: 0,
      userLimit: 50,
      graceDays: 7,
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      nextBillingDate: new Date('2026-12-01T00:00:00.000Z'),
    };
    // 15 active users -> 5 extra users above 10 included
    const users = Array.from({ length: 15 }, (_, i) => ({
      id: `u_${i}`,
      fullName: `User ${i + 1}`,
      isActive: true,
      userAccesses: [{ id: `ua_${i}`, isActive: true, erpInstance: erps.MFG, role: roles.LAB_ASSISTANT, externalUserId: `${i}` }],
    }));

    const inv = calculateInvoice({ customer, users, gstPercent: 18, periodStart: '2026-12-01' });
    expect(inv.subtotalPaise).toBe(1250000); // ₹12,500
    expect(inv.gstAmountPaise).toBe(225000); // ₹2,250
    expect(inv.cgstPaise).toBe(112500); // ₹1,125
    expect(inv.sgstPaise).toBe(112500); // ₹1,125
    expect(inv.totalPaise).toBe(1475000); // First invoice ₹14,750
    expect(inv.recurringTotalPaise).toBe(885000); // Following monthly ₹8,850
  });

  test('Daily pro-rata billing scales mid-cycle user charge proportionally', () => {
    const { customer, users } = buildSampleData({ billingMethod: 'GLOBAL', billingCycle: 'MONTHLY' });
    // Half month (15/30): ₹1,800 -> ₹900 + 18% GST = ₹1,062
    const inv = calculateInvoice({
      customer,
      users,
      gstPercent: 18,
      periodStart: '2026-12-01',
      proRataDays: 15,
      proRataTotalDays: 30,
    });
    expect(inv.userChargesPaise).toBe(90000);
    expect(inv.gstAmountPaise).toBe(16200);
    expect(inv.totalPaise).toBe(106200);
  });

  test('Coupon stacking and non-combinable discount rules behave safely', () => {
    const rules = [
      { id: 'y', code: 'SLAB_YEARLY', name: 'Yearly 12%', category: 'ADVANCE_DURATION', kind: 'PERCENT', value: 12, billingCycle: 'YEARLY', isActive: true, isCombinable: false },
      { id: 'c1', code: 'SAVE10', name: 'Promo 10%', category: 'COUPON', kind: 'PERCENT', value: 10, isActive: true, isCombinable: false },
      { id: 'b1', code: 'MULTI', name: 'Multi-ERP 5%', category: 'MULTI_ERP', kind: 'PERCENT', value: 5, isActive: true, isCombinable: true },
    ];
    const { customer, users } = buildSampleData({ billingMethod: 'COMPANY_WISE', billingCycle: 'YEARLY', baseFeePaise: 500000, yearlyDiscountPercent: 0 });
    // Non-stacking: picks 12% (better than 10% coupon), plus Multi-ERP 5% if >1 ERP (Arun has 2 ERPs!)
    const inv = calculateInvoice({
      customer,
      users,
      discountRules: rules,
      couponCode: 'SAVE10',
      allowDiscountStacking: false,
      gstPercent: 18,
    });
    expect(inv.appliedDiscounts.map((d) => d.code)).toContain('SLAB_YEARLY');
    expect(inv.appliedDiscounts.map((d) => d.code)).not.toContain('SAVE10');
    expect(inv.appliedDiscounts.map((d) => d.code)).toContain('MULTI');
  });
});
