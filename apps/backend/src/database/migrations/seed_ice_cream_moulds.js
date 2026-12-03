const prisma = require('../prisma');

const MOULD_SEEDS = [
  {
    mouldCode: 'SG-2006',
    mouldName: 'Egypt Small (SG 2006)',
    mouldCategory: '2000 Series',
    modelNumber: 'SG-2006',
    capacityMl: 18.00,
    cavityCount: 42,
    totalNominalCapacityMl: 756.00,
    trayLengthMm: 325,
    trayWidthMm: 245,
    trayHeightMm: 160,
    dimensionText: '5N Mould / Delivery 210 NOS',
    material: 'Stainless Steel 304',
    machineType: 'Brine tank line',
    dimensionSource: 'Satnam Group / Manufacturer',
    specificationStatus: 'VERIFIED',
    supplierId: 'SUP-SATNAM-01',
    supplierName: 'Satnam Group',
    status: 'ACTIVE'
  },
  {
    mouldCode: 'SG-3006',
    mouldName: 'Flat Stick (SG 3006)',
    mouldCategory: '3000 Series',
    modelNumber: 'SG-3006',
    capacityMl: 40.00,
    cavityCount: 50,
    totalNominalCapacityMl: 2000.00,
    trayLengthMm: 325,
    trayWidthMm: 260,
    trayHeightMm: 160,
    dimensionText: '10N Mould / Delivery 500 NOS',
    material: 'Stainless Steel 304',
    machineType: 'Brine tank line',
    dimensionSource: 'Satnam Group / Manufacturer',
    specificationStatus: 'VERIFIED',
    supplierId: 'SUP-SATNAM-01',
    supplierName: 'Satnam Group',
    status: 'ACTIVE'
  },
  {
    mouldCode: 'SG-8112',
    mouldName: 'Kulfi Small (SG 8112)',
    mouldCategory: '8000 Series',
    modelNumber: 'SG-8112',
    capacityMl: 50.00,
    cavityCount: 42,
    totalNominalCapacityMl: 2100.00,
    trayLengthMm: 325,
    trayWidthMm: 245,
    trayHeightMm: 160,
    dimensionText: '20N Mould / Delivery 840 NOS',
    material: 'Stainless Steel 304',
    machineType: 'Brine tank line',
    dimensionSource: 'Satnam Group / Manufacturer',
    specificationStatus: 'VERIFIED',
    supplierId: 'SUP-SATNAM-01',
    supplierName: 'Satnam Group',
    status: 'ACTIVE'
  },
  {
    mouldCode: 'SG-8115',
    mouldName: 'Kulfi Large (SG 8115)',
    mouldCategory: '8000 Series',
    modelNumber: 'SG-8115',
    capacityMl: 70.00,
    cavityCount: 42,
    totalNominalCapacityMl: 2940.00,
    trayLengthMm: 325,
    trayWidthMm: 245,
    trayHeightMm: 160,
    dimensionText: '10N Mould / Delivery 420 NOS',
    material: 'Stainless Steel 304',
    machineType: 'Brine tank line',
    dimensionSource: 'Satnam Group / Manufacturer',
    specificationStatus: 'VERIFIED',
    supplierId: 'SUP-SATNAM-01',
    supplierName: 'Satnam Group',
    status: 'ACTIVE'
  }
];

async function seedIceCreamMoulds(customPrisma = null) {
  const db = customPrisma || prisma;
  console.log(`🔄 Ensuring default Ice Cream Moulds (${MOULD_SEEDS.length} starter specifications)...`);

  // Non-destructive seed: NEVER delete or overwrite user-created / edited moulds!
  let icCount = 0;
  for (const m of MOULD_SEEDS) {
    try {
      await db.$executeRawUnsafe(`
        INSERT INTO "ice_cream_moulds" (
          "mould_code", "mould_name", "mould_category", "model_number",
          "capacity_ml", "cavity_count",
          "length_mm", "width_mm", "height_mm",
          "material", "machine_type", "dimension_source",
          "specification_status", "supplier_id", "supplier_name", "status"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
        )
        ON CONFLICT ("mould_code") DO NOTHING;
      `,
        m.mouldCode,
        m.mouldName,
        m.mouldCategory,
        m.modelNumber,
        m.capacityMl,
        m.cavityCount,
        m.trayLengthMm,
        m.trayWidthMm,
        m.trayHeightMm,
        m.material,
        m.machineType,
        m.dimensionSource,
        m.specificationStatus,
        m.supplierId,
        m.supplierName,
        m.status
      );
      icCount++;
    } catch (err) {
      console.warn(`Notice inserting into ice_cream_moulds ${m.mouldCode}:`, err.message);
    }
  }

  // Insert default starter moulds into production_moulds ONLY if missing (never overwrite edits)
  let pmCount = 0;
  for (const m of MOULD_SEEDS) {
    try {
      await db.$executeRawUnsafe(`
        INSERT INTO "production_moulds" (
          "mould_code", "mould_name", "mould_category", "model_number",
          "capacity_ml", "cavity_count",
          "tray_length_mm", "tray_width_mm", "tray_height_mm",
          "dimension_text", "material", "machine_type",
          "specification_status", "supplier_id", "supplier_name", "status"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
        )
        ON CONFLICT ("mould_code") DO NOTHING;
      `,
        m.mouldCode,
        m.mouldName,
        m.mouldCategory,
        m.modelNumber,
        m.capacityMl,
        m.cavityCount,
        m.trayLengthMm,
        m.trayWidthMm,
        m.trayHeightMm,
        m.dimensionText,
        m.material,
        m.machineType,
        m.specificationStatus,
        m.supplierId,
        m.supplierName,
        m.status
      );
      pmCount++;
    } catch (err) {
      console.warn(`Notice inserting into production_moulds ${m.mouldCode}:`, err.message);
    }
  }

  // Ensure view ice_cream_mould exists pointing to all columns of production_moulds
  try {
    await db.$executeRawUnsafe(`
      CREATE OR REPLACE VIEW ice_cream_mould AS
      SELECT * FROM production_moulds;
    `);
  } catch (viewErr) {
    console.log('View creation notice (view may already point to production_moulds):', viewErr.message);
  }

  console.log(`✅ Ensured ${icCount} default rows in ice_cream_moulds and ${pmCount} in production_moulds (non-destructive).`);
}

module.exports = { seedIceCreamMoulds, MOULD_SEEDS };
