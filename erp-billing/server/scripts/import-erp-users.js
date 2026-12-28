/**
 * One-time / repeatable read-only user importer from JSON exported from an ERP DB.
 * Never writes to or connects to any ERP database directly — pass a JSON array file
 * produced via a read-only SELECT query.
 *
 * Usage:
 *   node scripts/import-erp-users.js --file /tmp/erp_users.json --company "VITTA INDUSTRIES" --company-code VITTA_IND --erp-code MFG_ERP
 */
const fs = require('fs');
const prisma = require('../src/lib/prisma');
const { startOfDayUTC } = require('../src/lib/dates');

function getArg(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

const ROLE_MAP = {
  MAIN_MASTER: { code: 'MAIN_ADMIN', name: 'Main Admin', defaultPaise: 80000, sortOrder: 1 },
  MAIN_ADMIN: { code: 'MAIN_ADMIN', name: 'Main Admin', defaultPaise: 80000, sortOrder: 1 },
  SUPERVISOR: { code: 'SUPERVISOR', name: 'Supervisor', defaultPaise: 60000, sortOrder: 2 },
  PURCHASE_ACCOUNTANT: { code: 'PURCHASE_ACCOUNTANT', name: 'Purchase Accountant', defaultPaise: 50000, sortOrder: 3 },
  MATERIALS_RECEIVER: { code: 'MATERIALS_RECEIVER', name: 'Materials Receiver', defaultPaise: 40000, sortOrder: 4 },
  LAB_ASSISTANT: { code: 'LAB_ASSISTANT', name: 'Lab Assistant', defaultPaise: 30000, sortOrder: 5 },
  PRODUCTION_STAFF: { code: 'PRODUCTION_STAFF', name: 'Production Staff', defaultPaise: 0, sortOrder: 6 },
  SALES_TEAM: { code: 'SALES_TEAM', name: 'Sales Team', defaultPaise: 0, sortOrder: 7 },
  DELIVERY_STAFF: { code: 'DELIVERY_STAFF', name: 'Delivery Staff', defaultPaise: 0, sortOrder: 8 },
};

async function main() {
  const filePath = getArg('--file');
  const companyName = getArg('--company', 'VITTA INDUSTRIES');
  const companyCode = getArg('--company-code', 'VITTA_IND');
  const companyEmail = getArg('--company-email', 'vittaindustries@gmail.com');
  const erpCode = getArg('--erp-code', 'MFG_ERP');
  const userLimit = Math.max(1, Number(getArg('--user-limit', '25')));

  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('Provide --file /path/to/users.json');
  }

  const rows = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(rows)) throw new Error('Input JSON must be an array of users');

  const erp = await prisma.erpInstance.findUnique({ where: { code: erpCode } });
  if (!erp) throw new Error(`ERP instance with code "${erpCode}" not found`);

  const today = startOfDayUTC(new Date());
  const customer = await prisma.customer.upsert({
    where: { code: companyCode },
    update: {},
    create: {
      code: companyCode,
      name: companyName,
      email: companyEmail,
      billingCycle: 'MONTHLY',
      billingMethod: 'GLOBAL',
      baseFeePaise: 0,
      yearlyDiscountPercent: 0,
      userLimit,
      graceDays: 7,
      startDate: today,
      nextBillingDate: today,
      status: 'ACTIVE',
      notes: `Synced read-only from ${erp.name} (${erpCode}). Review role pricing and user limit before generating invoices.`,
    },
  });

  // Ensure every mapped role exists (never overwrite admin-edited prices on existing roles).
  const rolesByCode = new Map();
  for (const row of rows) {
    const rawRole = String(row.role || '').trim().toUpperCase();
    const spec = ROLE_MAP[rawRole] || {
      code: rawRole.replace(/[^A-Z0-9_]/g, '_') || 'CUSTOM_ROLE',
      name: rawRole
        .toLowerCase()
        .split('_')
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
        .join(' ') || 'Custom Role',
      defaultPaise: 0,
      sortOrder: 100,
    };
    if (!rolesByCode.has(spec.code)) {
      const role = await prisma.role.upsert({
        where: { code: spec.code },
        update: {},
        create: {
          code: spec.code,
          name: spec.name,
          description: `Imported role from ${erp.name} (${rawRole})`,
          monthlyPricePaise: spec.defaultPaise,
          isSystem: spec.sortOrder <= 5,
          isActive: true,
          sortOrder: spec.sortOrder,
        },
      });
      rolesByCode.set(spec.code, role);
    }
  }

  let createdUsers = 0;
  let updatedUsers = 0;

  for (const row of rows) {
    const externalUserId = String(row.id).trim();
    const fullName = String(row.name || row.email || externalUserId).trim();
    const email = row.email ? String(row.email).trim() : null;
    const phone = row.contact_no ? String(row.contact_no).trim() : null;
    const isActive = Boolean(row.isActive) && row.has_app_access !== false;
    const rawRole = String(row.role || '').trim().toUpperCase();
    const roleCode = (ROLE_MAP[rawRole]?.code || rawRole.replace(/[^A-Z0-9_]/g, '_')) || 'CUSTOM_ROLE';
    const role = rolesByCode.get(roleCode);

    const existingAccess = await prisma.userAccess.findUnique({
      where: { erpInstanceId_externalUserId: { erpInstanceId: erp.id, externalUserId } },
      include: { user: true },
    });

    if (existingAccess) {
      await prisma.user.update({
        where: { id: existingAccess.userId },
        data: { fullName, email, phone },
      });
      await prisma.userAccess.update({
        where: { id: existingAccess.id },
        data: { roleId: role.id },
      });
      updatedUsers += 1;
    } else {
      await prisma.user.create({
        data: {
          customerId: customer.id,
          fullName,
          email,
          phone,
          isActive,
          notes: row.has_app_access === false ? 'Imported with app access disabled in ERP (inactive).' : null,
          userAccesses: {
            create: {
              erpInstanceId: erp.id,
              roleId: role.id,
              externalUserId,
              isActive,
            },
          },
        },
      });
      createdUsers += 1;
    }
  }

  console.log(`✅ Sync complete for ${customer.name} (${erp.name}): ${createdUsers} created, ${updatedUsers} updated.`);
}

main()
  .catch((err) => {
    console.error('❌ Import failed:', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
