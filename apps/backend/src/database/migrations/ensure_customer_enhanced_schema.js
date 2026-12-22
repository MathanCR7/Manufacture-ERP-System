const defaultPrisma = require('../prisma');

let isEnsured = false;

/**
 * Safely ensures additive Customer columns for country phone codes, WhatsApp number,
 * and 3-line primary & delivery addresses exist.
 * Idempotent and non-destructive.
 */
async function ensureCustomerEnhancedSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return { applied: 0, errors: [] };

  const statements = [
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "phone_country_code" TEXT NOT NULL DEFAULT '+91';`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "whatsapp_same_as_phone" BOOLEAN NOT NULL DEFAULT true;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "whatsapp_country_code" TEXT NOT NULL DEFAULT '+91';`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "whatsapp_number" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "address_line_1" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "address_line_2" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "address_line_3" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "same_as_delivery_address" BOOLEAN NOT NULL DEFAULT true;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "delivery_address" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "delivery_address_line_1" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "delivery_address_line_2" TEXT;`,
    `ALTER TABLE "Customer" ADD COLUMN IF NOT EXISTS "delivery_address_line_3" TEXT;`,
  ];

  let applied = 0;
  const errors = [];
  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push({ sql, message: err.message });
      console.warn('[ensureCustomerEnhancedSchema] Statement warning:', err.message);
    }
  }

  if (errors.length === 0) isEnsured = true;
  return { applied, errors };
}

if (require.main === module) {
  ensureCustomerEnhancedSchema(defaultPrisma, true)
    .then(async (res) => {
      console.log(`Customer enhanced schema check completed (${res.applied} statements executed, ${res.errors.length} warnings).`);
      await defaultPrisma.$disconnect();
      if (res.errors.length > 0) process.exit(1);
    })
    .catch(async (err) => {
      console.error('Customer enhanced schema migration failed:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { ensureCustomerEnhancedSchema };
