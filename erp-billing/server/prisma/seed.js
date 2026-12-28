const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');
const { env } = require('../src/config/env');
const { generateApiKey } = require('../src/lib/crypto');
const { startOfDayUTC } = require('../src/lib/dates');

const prisma = new PrismaClient();

const DEFAULT_ROLES = [
  {
    code: 'MAIN_ADMIN',
    name: 'Main Admin',
    description: 'Full ERP administrative control and master configuration',
    monthlyPricePaise: 80000, // ₹800
    isSystem: true,
    sortOrder: 1,
  },
  {
    code: 'SUPERVISOR',
    name: 'Supervisor',
    description: 'Operations and floor supervision across shifts and workflows',
    monthlyPricePaise: 60000, // ₹600
    isSystem: true,
    sortOrder: 2,
  },
  {
    code: 'PURCHASE_ACCOUNTANT',
    name: 'Purchase Accountant',
    description: 'Procurement, supplier billing, purchase orders, and ledgers',
    monthlyPricePaise: 50000, // ₹500
    isSystem: true,
    sortOrder: 3,
  },
  {
    code: 'MATERIALS_RECEIVER',
    name: 'Materials Receiver',
    description: 'Inward stock verification, GRN entries, and store receiving',
    monthlyPricePaise: 40000, // ₹400
    isSystem: true,
    sortOrder: 4,
  },
  {
    code: 'LAB_ASSISTANT',
    name: 'Lab Assistant',
    description: 'Quality inspection, lab testing logs, and batch clearance',
    monthlyPricePaise: 30000, // ₹300
    isSystem: true,
    sortOrder: 5,
  },
];

const DEFAULT_INDUSTRIES = [
  {
    code: 'MANUFACTURING',
    name: 'Manufacturing',
    description: 'Discrete and process manufacturing plants',
  },
  {
    code: 'FOOD',
    name: 'Food Processing',
    description: 'Food & beverage production and cold-chain operations',
  },
  {
    code: 'RETAIL',
    name: 'Retail & Distribution',
    description: 'Multi-branch retail, warehousing, and wholesale ERP',
  },
];

const DEFAULT_ERPS = [
  {
    code: 'MFG_ERP',
    name: 'Manufacturing ERP',
    industryCode: 'MANUFACTURING',
    hostingUrl: env.ERP1_URL,
    dbRefNote: 'Isolated PostgreSQL database on ERP1 host (reference only — no credentials stored here)',
  },
  {
    code: 'FOOD_ERP',
    name: 'Food ERP',
    industryCode: 'FOOD',
    hostingUrl: env.ERP2_URL,
    dbRefNote: 'Isolated PostgreSQL database on ERP2 host (reference only — no credentials stored here)',
  },
  {
    code: 'RETAIL_ERP',
    name: 'Retail ERP',
    industryCode: 'RETAIL',
    hostingUrl: env.ERP3_URL,
    dbRefNote: 'Isolated PostgreSQL database on ERP3 host (reference only — no credentials stored here)',
  },
];

async function seedAdmins() {
  const adminSpecs = [
    {
      username: env.ADMIN1_USERNAME,
      password: env.ADMIN1_PASSWORD,
      displayName: env.ADMIN1_NAME || 'Primary Admin',
    },
    {
      username: env.ADMIN2_USERNAME,
      password: env.ADMIN2_PASSWORD,
      displayName: env.ADMIN2_NAME || 'Operations Admin',
    },
  ];

  let seededCount = 0;
  for (const spec of adminSpecs) {
    if (!spec.username) {
      console.warn('⚠️  Skipping admin seed entry (missing username in .env)');
      continue;
    }
    const normalizedUsername = spec.username.trim().toLowerCase();
    // Passwordless OTP login: if no password is configured, store a random unusable bcrypt hash.
    const secretMaterial = spec.password || crypto.randomBytes(32).toString('hex');
    const passwordHash = await bcrypt.hash(secretMaterial, 12);
    await prisma.admin.upsert({
      where: { username: normalizedUsername },
      update: {
        ...(spec.password ? { passwordHash } : {}),
        displayName: spec.displayName,
        isActive: true,
      },
      create: {
        username: normalizedUsername,
        passwordHash,
        displayName: spec.displayName,
        isActive: true,
      },
    });
    seededCount += 1;
    console.log(`✅ Admin synced: ${normalizedUsername} (OTP login enabled)`);
  }

  if (seededCount === 0) {
    throw new Error('No admins seeded. Set ADMIN1_USERNAME and ADMIN2_USERNAME in .env');
  }
}

async function seedRoles() {
  const rolesByCode = {};
  for (const role of DEFAULT_ROLES) {
    // Do NOT overwrite monthlyPricePaise on re-seed so admin price edits persist.
    const record = await prisma.role.upsert({
      where: { code: role.code },
      update: {
        isSystem: true,
        sortOrder: role.sortOrder,
      },
      create: role,
    });
    rolesByCode[role.code] = record;
  }
  console.log(`✅ Seeded ${DEFAULT_ROLES.length} default roles (prices preserved if already present)`);
  return rolesByCode;
}

async function seedIndustriesAndErps() {
  const industriesByCode = {};
  for (const ind of DEFAULT_INDUSTRIES) {
    const record = await prisma.industry.upsert({
      where: { code: ind.code },
      update: {},
      create: ind,
    });
    industriesByCode[ind.code] = record;
  }

  const newlyIssuedKeys = [];
  const erpsByCode = {};
  for (const erp of DEFAULT_ERPS) {
    const existing = await prisma.erpInstance.findUnique({ where: { code: erp.code } });
    if (existing) {
      erpsByCode[erp.code] = await prisma.erpInstance.update({
        where: { code: erp.code },
        data: {
          hostingUrl: existing.hostingUrl || erp.hostingUrl,
        },
      });
      continue;
    }

    const { rawKey, prefix, hash } = generateApiKey(erp.code);
    const created = await prisma.erpInstance.create({
      data: {
        code: erp.code,
        name: erp.name,
        industryId: industriesByCode[erp.industryCode].id,
        hostingUrl: erp.hostingUrl,
        dbRefNote: erp.dbRefNote,
        status: 'ACTIVE',
        apiKeyHash: hash,
        apiKeyPrefix: prefix,
        apiKeyRotatedAt: new Date(),
      },
    });
    erpsByCode[erp.code] = created;
    newlyIssuedKeys.push({ code: erp.code, name: erp.name, apiKey: rawKey });
  }

  console.log(`✅ Seeded ${DEFAULT_INDUSTRIES.length} industries and ${DEFAULT_ERPS.length} ERP instances`);

  if (newlyIssuedKeys.length > 0) {
    console.log('\n================================================================');
    console.log('🔑 SAVE THESE ERP API KEYS NOW (shown ONCE, stored hashed only):');
    console.log('================================================================');
    for (const item of newlyIssuedKeys) {
      console.log(`  ${item.name} (${item.code}): ${item.apiKey}`);
    }
    console.log('================================================================\n');
  }

  return erpsByCode;
}

async function seedSampleData(rolesByCode, erpsByCode) {
  const existingCustomer = await prisma.customer.findUnique({ where: { code: 'ABC_MFG' } });
  if (existingCustomer) {
    console.log('ℹ️  Sample company ABC Manufacturing Pvt Ltd already exists — skipping duplicate seed');
    return;
  }

  const today = startOfDayUTC(new Date());
  const customer = await prisma.customer.create({
    data: {
      code: 'ABC_MFG',
      name: 'ABC Manufacturing Pvt Ltd',
      email: 'accounts@abcmfg.example.com',
      phone: '+91 98400 12345',
      address: 'Plot 42, Industrial Estate, Coimbatore, Tamil Nadu 641021',
      gstin: '33ABCDE1234F1Z5',
      billingCycle: 'MONTHLY',
      billingMethod: 'GLOBAL',
      baseFeePaise: 0,
      yearlyDiscountPercent: 10,
      userLimit: 10,
      graceDays: 7,
      startDate: today,
      nextBillingDate: today,
      status: 'ACTIVE',
      notes: 'Sample customer seeded for initial verification. Update or remove once live data is added.',
    },
  });

  const sampleUsers = [
    {
      fullName: 'Arun',
      email: 'arun@abcmfg.example.com',
      phone: '+91 98400 10001',
      accesses: [
        { erpCode: 'MFG_ERP', roleCode: 'SUPERVISOR', externalUserId: '101' },
        { erpCode: 'FOOD_ERP', roleCode: 'PURCHASE_ACCOUNTANT', externalUserId: '201' },
      ],
    },
    {
      fullName: 'Kumar',
      email: 'kumar@abcmfg.example.com',
      phone: '+91 98400 10002',
      accesses: [{ erpCode: 'MFG_ERP', roleCode: 'MATERIALS_RECEIVER', externalUserId: '102' }],
    },
    {
      fullName: 'Priya',
      email: 'priya@abcmfg.example.com',
      phone: '+91 98400 10003',
      accesses: [{ erpCode: 'FOOD_ERP', roleCode: 'MAIN_ADMIN', externalUserId: '202' }],
    },
  ];

  for (const spec of sampleUsers) {
    const user = await prisma.user.create({
      data: {
        customerId: customer.id,
        fullName: spec.fullName,
        email: spec.email,
        phone: spec.phone,
        isActive: true,
      },
    });
    for (const acc of spec.accesses) {
      await prisma.userAccess.create({
        data: {
          userId: user.id,
          erpInstanceId: erpsByCode[acc.erpCode].id,
          roleId: rolesByCode[acc.roleCode].id,
          externalUserId: acc.externalUserId,
          isActive: true,
        },
      });
    }
  }

  console.log('✅ Seeded sample company "ABC Manufacturing Pvt Ltd" with Arun, Kumar, and Priya');
}

async function seedBillingSettingsAndDiscounts() {
  await prisma.billingSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      defaultBillingCycle: 'MONTHLY',
      defaultBillingMethod: 'GLOBAL',
      proRataEnabled: true,
      proRataMode: 'DAILY',
      defaultTrialDays: 14,
      defaultGraceDays: 7,
      defaultRenewalMode: 'BOTH',
      gstPercent: env.GST_PERCENT || 18,
      allowDiscountStacking: false,
      multiErpDiscountPercent: 5,
      loyaltyDiscountPercent: 5,
      earlyRenewalDiscountPercent: 3,
      defaultLateFeePaise: 0,
    },
  });

  const defaultSlabs = [
    {
      code: 'SLAB_MONTHLY',
      name: 'Monthly Plan',
      category: 'ADVANCE_DURATION',
      kind: 'PERCENT',
      value: 0,
      billingCycle: 'MONTHLY',
      isCombinable: false,
      description: 'Standard monthly billing (no advance discount)',
      sortOrder: 1,
    },
    {
      code: 'SLAB_QUARTERLY',
      name: 'Quarterly Advance (3%)',
      category: 'ADVANCE_DURATION',
      kind: 'PERCENT',
      value: 3,
      billingCycle: 'QUARTERLY',
      isCombinable: false,
      description: '3% off when paying 3 months in advance',
      sortOrder: 2,
    },
    {
      code: 'SLAB_HALF_YEARLY',
      name: 'Half-Yearly Advance (6%)',
      category: 'ADVANCE_DURATION',
      kind: 'PERCENT',
      value: 6,
      billingCycle: 'HALF_YEARLY',
      isCombinable: false,
      description: '6% off when paying 6 months in advance',
      sortOrder: 3,
    },
    {
      code: 'SLAB_YEARLY',
      name: 'Yearly Advance (12%)',
      category: 'ADVANCE_DURATION',
      kind: 'PERCENT',
      value: 12,
      billingCycle: 'YEARLY',
      isCombinable: false,
      description: '12% off when paying 12 months in advance',
      sortOrder: 4,
    },
    {
      code: 'SLAB_TWO_YEARLY',
      name: '2-Year Advance (18%)',
      category: 'ADVANCE_DURATION',
      kind: 'PERCENT',
      value: 18,
      billingCycle: 'TWO_YEARLY',
      isCombinable: false,
      description: '18% off when paying 24 months in advance',
      sortOrder: 5,
    },
    {
      code: 'SLAB_THREE_YEARLY',
      name: '3-Year Advance (22%)',
      category: 'ADVANCE_DURATION',
      kind: 'PERCENT',
      value: 22,
      billingCycle: 'THREE_YEARLY',
      isCombinable: false,
      description: '22% off when paying 36 months in advance',
      sortOrder: 6,
    },
    {
      code: 'BULK_15',
      name: 'Bulk Team Discount (15+ Users)',
      category: 'BULK_USER',
      kind: 'PERCENT',
      value: 5,
      minUsers: 15,
      isCombinable: true,
      description: 'Extra 5% off for companies with 15+ active users',
      sortOrder: 10,
    },
    {
      code: 'BULK_30',
      name: 'Enterprise Team Discount (30+ Users)',
      category: 'BULK_USER',
      kind: 'PERCENT',
      value: 10,
      minUsers: 30,
      isCombinable: true,
      description: 'Extra 10% off for companies with 30+ active users',
      sortOrder: 11,
    },
    {
      code: 'MULTI_ERP_5',
      name: 'Multi-ERP Suite Discount (5%)',
      category: 'MULTI_ERP',
      kind: 'PERCENT',
      value: 5,
      isCombinable: true,
      description: '5% off when a company subscribes to 2 or more ERP instances',
      sortOrder: 20,
    },
  ];

  for (const slab of defaultSlabs) {
    await prisma.discountRule.upsert({
      where: { code: slab.code },
      update: {},
      create: slab,
    });
  }
  console.log(`✅ Seeded billing settings and ${defaultSlabs.length} default discount slabs (edits preserved)`);
}

async function main() {
  console.log('🚀 Seeding ERP Billing Portal database...');
  await seedAdmins();
  const rolesByCode = await seedRoles();
  const erpsByCode = await seedIndustriesAndErps();
  await seedBillingSettingsAndDiscounts();
  if (env.SEED_SAMPLE_DATA) {
    await seedSampleData(rolesByCode, erpsByCode);
  }
  console.log('🎉 Seed complete.');
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
