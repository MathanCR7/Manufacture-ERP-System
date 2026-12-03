const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

/**
 * Schema-only setup for Moulds and Bulk Storage Units.
 * All master records are managed strictly in the PostgreSQL database via Prisma (no seed data).
 */
async function setupMouldAndBulkMasters() {
  console.log('Verifying Mould and Bulk Storage Unit schema columns...');

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "production_moulds" (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "mould_code" VARCHAR(50) UNIQUE NOT NULL,
      "mould_name" VARCHAR(150) NOT NULL,
      "mould_category" VARCHAR(50) NOT NULL DEFAULT '2000 Series',
      "model_number" VARCHAR(50),
      "capacity_ml" NUMERIC(12, 2) NOT NULL DEFAULT 50,
      "cavity_count" INT NOT NULL DEFAULT 42,
      "total_nominal_capacity_ml" NUMERIC(12, 2),
      "tray_length_mm" NUMERIC(10, 2),
      "tray_width_mm" NUMERIC(10, 2),
      "tray_height_mm" NUMERIC(10, 2),
      "cavity_length_mm" NUMERIC(10, 2),
      "cavity_width_mm" NUMERIC(10, 2),
      "cavity_depth_mm" NUMERIC(10, 2),
      "dimension_text" VARCHAR(255),
      "material" VARCHAR(100) DEFAULT 'SS 304 Food Grade',
      "machine_type" VARCHAR(100) DEFAULT 'Brine Tank Line 1',
      "dimension_source" VARCHAR(150) DEFAULT 'Custom',
      "specification_status" VARCHAR(50) NOT NULL DEFAULT 'VERIFIED',
      "supplier_id" VARCHAR(50),
      "supplier_name" VARCHAR(150) DEFAULT 'Satnam Group',
      "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
      "total_sets_in_plant" INT DEFAULT 10,
      "notes" TEXT,
      "linked_raw_materials" JSONB DEFAULT '[]'::jsonb,
      "created_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "total_sets_in_plant" INT DEFAULT 10;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "notes" TEXT;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb;`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "dimension_source" VARCHAR(150) DEFAULT 'Custom';`);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "bulk_storage_units" (
      "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "unit_code" VARCHAR(50) UNIQUE NOT NULL,
      "unit_name" VARCHAR(150) NOT NULL,
      "unit_type" VARCHAR(50) NOT NULL DEFAULT 'Tub',
      "capacity_ml" NUMERIC(12, 2) NOT NULL DEFAULT 1000,
      "nominal_volume_ltr" NUMERIC(10, 3) NOT NULL DEFAULT 1.000,
      "tare_weight_kg" NUMERIC(10, 3) DEFAULT 0,
      "material" VARCHAR(100) DEFAULT 'Food Grade Plastic PP',
      "standard_waste_percent" NUMERIC(5, 2) DEFAULT 0.5,
      "description" TEXT,
      "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
      "linked_raw_materials" JSONB DEFAULT '[]'::jsonb,
      "created_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await prisma.$executeRawUnsafe(`ALTER TABLE "bulk_storage_units" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb;`);

  console.log('✅ production_moulds and bulk_storage_units schema verified (Prisma-managed, zero seed data).');
}

if (require.main === module) {
  setupMouldAndBulkMasters()
    .then(() => prisma.$disconnect())
    .catch(err => {
      console.error('Setup failed:', err);
      return prisma.$disconnect();
    });
}

module.exports = setupMouldAndBulkMasters;
