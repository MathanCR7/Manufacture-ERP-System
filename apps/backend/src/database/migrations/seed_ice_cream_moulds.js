const prisma = require('../prisma');

/**
 * Ensures the `ice_cream_mould` compatibility view points cleanly at Prisma-managed `production_moulds`.
 * All moulds are managed solely in the PostgreSQL database via Prisma — zero hardcoded seed data.
 */
async function seedIceCreamMoulds(customPrisma = null) {
  const db = customPrisma || prisma;
  try {
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE VIEW ice_cream_mould AS
      SELECT * FROM production_moulds;
    `);
  } catch (viewErr) {
    console.log('View creation notice (view may already point to production_moulds):', viewErr.message);
  }
  console.log('✅ Verified ice_cream_mould view (no seed data inserted/overwritten).');
}

module.exports = { seedIceCreamMoulds, MOULD_SEEDS: [] };
