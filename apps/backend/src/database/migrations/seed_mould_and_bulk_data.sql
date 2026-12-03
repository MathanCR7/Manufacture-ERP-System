-- ==============================================================================
-- Schema Verification Script for Moulds and Bulk Storage Units
-- All master data is managed in PostgreSQL via Prisma (zero hardcoded seed rows).
-- ==============================================================================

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
  "supplier_id" VARCHAR(50) DEFAULT 'SUP-SATNAM-01',
  "supplier_name" VARCHAR(150) DEFAULT 'Satnam Group',
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "total_sets_in_plant" INT DEFAULT 10,
  "notes" TEXT,
  "linked_raw_materials" JSONB DEFAULT '[]'::jsonb,
  "created_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "total_sets_in_plant" INT DEFAULT 10;
ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb;
ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "dimension_source" VARCHAR(150) DEFAULT 'Custom';

CREATE TABLE IF NOT EXISTS "bulk_storage_units" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "unit_code" VARCHAR(50) UNIQUE NOT NULL,
  "unit_name" VARCHAR(150) NOT NULL,
  "unit_type" VARCHAR(50) NOT NULL DEFAULT 'Gallon',
  "capacity_ml" NUMERIC(12, 2) NOT NULL DEFAULT 2000,
  "nominal_volume_ltr" NUMERIC(10, 3) NOT NULL DEFAULT 2.000,
  "tare_weight_kg" NUMERIC(10, 3) DEFAULT 0.08,
  "material" VARCHAR(100) DEFAULT 'Food Grade Polypropylene',
  "standard_waste_percent" NUMERIC(5, 2) DEFAULT 0.5,
  "description" TEXT,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "linked_raw_materials" JSONB DEFAULT '[]'::jsonb,
  "created_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "bulk_storage_units" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb;

ALTER TABLE "production_moulds" OWNER TO leonex_web_user;
ALTER TABLE "bulk_storage_units" OWNER TO leonex_web_user;
GRANT ALL PRIVILEGES ON TABLE "production_moulds" TO leonex_web_user, erp_user, PUBLIC;
GRANT ALL PRIVILEGES ON TABLE "bulk_storage_units" TO leonex_web_user, erp_user, PUBLIC;
