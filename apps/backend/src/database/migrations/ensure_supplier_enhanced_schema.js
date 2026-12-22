const defaultPrisma = require('../prisma');

let isEnsured = false;

/**
 * Safely ensures additive Supplier columns for country phone codes, alternate phone numbers,
 * 3-line billing & delivery addresses, and extra delivery locations exist.
 * Idempotent and non-destructive.
 */
async function ensureSupplierEnhancedSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return { applied: 0, errors: [] };

  const statements = [
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "phone_country_code" TEXT NOT NULL DEFAULT '+91';`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "additional_phones" JSONB DEFAULT '[]'::jsonb;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "address_line_1" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "address_line_2" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "address_line_3" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "same_as_delivery_address" BOOLEAN NOT NULL DEFAULT true;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "delivery_address" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "delivery_address_line_1" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "delivery_address_line_2" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "delivery_address_line_3" TEXT;`,
    `ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "delivery_locations" JSONB DEFAULT '[]'::jsonb;`,
  ];

  let applied = 0;
  const errors = [];
  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push({ sql, message: err.message });
      console.warn('[ensureSupplierEnhancedSchema] Statement warning:', err.message);
    }
  }

  if (errors.length === 0) isEnsured = true;
  return { applied, errors };
}

if (require.main === module) {
  ensureSupplierEnhancedSchema(defaultPrisma, true)
    .then(async (res) => {
      console.log(`Supplier enhanced schema check completed (${res.applied} statements executed, ${res.errors.length} warnings).`);
      await defaultPrisma.$disconnect();
      if (res.errors.length > 0) process.exit(1);
    })
    .catch(async (err) => {
      console.error('Supplier enhanced schema migration failed:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { ensureSupplierEnhancedSchema };
