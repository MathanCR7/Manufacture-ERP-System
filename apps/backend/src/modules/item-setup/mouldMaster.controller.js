const prisma = require('../../database/prisma');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');

// Helper to format date into DDMMYY
function getDDMMYY(date = new Date()) {
  const d = new Date(date);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = String(d.getFullYear()).slice(-2);
  return `${day}${month}${year}`;
}

function toNumOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function serializeMouldRow(row) {
  if (!row) return null;
  const cap = Number(row.capacityMl ?? row.capacity_ml ?? 0);
  const cav = Number(row.cavityCount ?? row.cavity_count ?? 1);
  const totalNom = toNumOrNull(row.totalNominalCapacityMl ?? row.total_nominal_capacity_ml);
  return {
    id: row.id,
    mouldCode: row.mouldCode ?? row.mould_code,
    mouldName: row.mouldName ?? row.mould_name,
    mouldCategory: row.mouldCategory ?? row.mould_category,
    modelNumber: row.modelNumber ?? row.model_number ?? null,
    capacityMl: cap,
    cavityCount: cav,
    totalNominalCapacityMl: totalNom !== null ? totalNom : Number((cap * cav).toFixed(2)),
    trayLengthMm: toNumOrNull(row.trayLengthMm ?? row.tray_length_mm),
    trayWidthMm: toNumOrNull(row.trayWidthMm ?? row.tray_width_mm),
    trayHeightMm: toNumOrNull(row.trayHeightMm ?? row.tray_height_mm),
    cavityLengthMm: toNumOrNull(row.cavityLengthMm ?? row.cavity_length_mm),
    cavityWidthMm: toNumOrNull(row.cavityWidthMm ?? row.cavity_width_mm),
    cavityDepthMm: toNumOrNull(row.cavityDepthMm ?? row.cavity_depth_mm),
    dimensionText: row.dimensionText ?? row.dimension_text ?? null,
    material: row.material ?? 'Stainless Steel 304',
    machineType: row.machineType ?? row.machine_type ?? 'Brine tank line',
    specificationStatus: row.specificationStatus ?? row.specification_status ?? 'VERIFIED',
    supplierId: row.supplierId ?? row.supplier_id ?? null,
    supplierName: row.supplierName ?? row.supplier_name ?? 'Satnam Group',
    status: row.status ?? 'ACTIVE',
    totalSetsInPlant: Number(row.totalSetsInPlant ?? row.total_sets_in_plant ?? 10),
    notes: row.notes ?? null,
    linkedRawMaterials: Array.isArray(row.linkedRawMaterials ?? row.linked_raw_materials)
      ? (row.linkedRawMaterials ?? row.linked_raw_materials)
      : [],
    createdAt: row.createdAt ?? row.created_at,
    updatedAt: row.updatedAt ?? row.updated_at
  };
}

const REQUIRED_MOULD_COLUMNS = [
  { name: 'total_sets_in_plant', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "total_sets_in_plant" INT DEFAULT 10` },
  { name: 'notes', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "notes" TEXT` },
  { name: 'linked_raw_materials', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb` },
  { name: 'dimension_text', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "dimension_text" VARCHAR(255)` },
  { name: 'cavity_length_mm', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "cavity_length_mm" NUMERIC(10, 2)` },
  { name: 'cavity_width_mm', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "cavity_width_mm" NUMERIC(10, 2)` },
  { name: 'cavity_depth_mm', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "cavity_depth_mm" NUMERIC(10, 2)` },
  { name: 'dimension_source', ddl: `ALTER TABLE "production_moulds" ADD COLUMN IF NOT EXISTS "dimension_source" VARCHAR(150) DEFAULT 'Custom'` }
];

let tableEnsured = false;
async function ensureMouldTable() {
  if (tableEnsured) return;
  try {
    // Check information_schema first so non-owner DB roles (e.g. leonex_web_user)
    // never trigger PostgreSQL 42501 ("must be owner of table") on already-migrated tables.
    const existingCols = await prisma.$queryRawUnsafe(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'production_moulds'
    `).catch(() => []);

    const colSet = new Set(Array.isArray(existingCols) ? existingCols.map((c) => c.column_name) : []);
    if (colSet.size > 0 && REQUIRED_MOULD_COLUMNS.every((col) => colSet.has(col.name))) {
      tableEnsured = true;
      return;
    }

    if (colSet.size === 0) {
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
        )
      `);
    } else {
      for (const col of REQUIRED_MOULD_COLUMNS) {
        if (!colSet.has(col.name)) {
          await prisma.$executeRawUnsafe(col.ddl);
        }
      }
    }

    const legacyCols = await prisma.$queryRawUnsafe(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'ice_cream_moulds' AND column_name = 'linked_raw_materials'
    `).catch(() => []);
    if (Array.isArray(legacyCols) && legacyCols.length === 0) {
      await prisma.$executeRawUnsafe(`ALTER TABLE IF EXISTS "ice_cream_moulds" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb`).catch(() => {});
    }

    tableEnsured = true;
  } catch (err) {
    const code = err?.code || err?.meta?.code || '';
    const msg = String(err?.message || err || '');
    if (code === '42501' || msg.includes('42501') || msg.toLowerCase().includes('must be owner')) {
      tableEnsured = true;
      return;
    }
    console.error('[MouldMasterController] ensureMouldTable error:', msg);
  }
}

class MouldMasterController {
  // GET /api/item-setup/mould-master/next-code
  async getNextCode(req, res) {
    try {
      await ensureMouldTable();
      const dateStr = getDDMMYY();
      const prefix = `MLD${dateStr}-`;

      let lastCode = '';
      if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
        const last = await prisma.productionMould.findFirst({
          where: { mouldCode: { startsWith: prefix } },
          orderBy: { mouldCode: 'desc' },
          select: { mouldCode: true }
        });
        lastCode = last?.mouldCode || '';
      } else {
        const result = await prisma.$queryRawUnsafe(`
          SELECT "mould_code" FROM "production_moulds"
          WHERE "mould_code" LIKE $1
          ORDER BY "mould_code" DESC
          LIMIT 1
        `, `${prefix}%`).catch(() => []);
        lastCode = result?.[0]?.mould_code || '';
      }

      let nextSeq = 1;
      if (lastCode) {
        const match = lastCode.match(/(\d+)$/);
        if (match) nextSeq = parseInt(match[1], 10) + 1;
      }

      return res.json({ nextCode: `${prefix}${String(nextSeq).padStart(4, '0')}` });
    } catch (err) {
      console.error('Failed to get next mould code:', err);
      return res.json({ nextCode: `MLD${getDDMMYY()}-0001` });
    }
  }

  // GET /api/item-setup/mould-master
  async getAll(req, res) {
    try {
      await ensureMouldTable();
      const { search, category, status, specificationStatus, all } = req.query;

      if (prisma.productionMould && typeof prisma.productionMould.findMany === 'function') {
        const where = {};
        if (category && category !== 'ALL') where.mouldCategory = category;
        if (specificationStatus && specificationStatus !== 'ALL') where.specificationStatus = specificationStatus;
        if (status && status !== 'ALL') {
          where.status = status;
        } else if (all !== '1' && all !== 'true') {
          where.status = { not: 'INACTIVE' };
        }

        const prismaRows = await prisma.productionMould.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { mouldCode: 'asc' }]
        });
        const sorted = [...prismaRows].sort((a, b) => {
          const rankA = a.status === 'ACTIVE' ? 1 : 2;
          const rankB = b.status === 'ACTIVE' ? 1 : 2;
          if (rankA !== rankB) return rankA - rankB;
          const timeDiff = new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
          if (timeDiff !== 0) return timeDiff;
          return String(a.mouldCode || '').localeCompare(String(b.mouldCode || ''));
        });
        if (sorted.length > 0) {
          const serialized = sorted.map(serializeMouldRow);
          return res.json(
            search && search.trim()
              ? filterAndRankFuzzy(serialized, search, (m) => [
                  m.mouldCode,
                  m.mouldName,
                  m.mouldCategory,
                  m.modelNumber,
                  m.supplierName,
                  m.material,
                  m.machineType
                ])
              : serialized
          );
        }
      }

      let whereClause = `WHERE 1=1`;
      const params = [];
      let paramIdx = 1;

      if (category && category !== 'ALL') {
        whereClause += ` AND "mould_category" = $${paramIdx++}`;
        params.push(category);
      }
      if (specificationStatus && specificationStatus !== 'ALL') {
        whereClause += ` AND "specification_status" = $${paramIdx++}`;
        params.push(specificationStatus);
      }
      if (status && status !== 'ALL') {
        whereClause += ` AND "status" = $${paramIdx++}`;
        params.push(status);
      } else if (all !== '1' && all !== 'true') {
        whereClause += ` AND "status" != 'INACTIVE'`;
      }

      const sql = `
        SELECT 
          "id",
          "mould_code" AS "mouldCode",
          "mould_name" AS "mouldName",
          "mould_category" AS "mouldCategory",
          "model_number" AS "modelNumber",
          "capacity_ml"::FLOAT AS "capacityMl",
          "cavity_count" AS "cavityCount",
          "total_nominal_capacity_ml"::FLOAT AS "totalNominalCapacityMl",
          "tray_length_mm"::FLOAT AS "trayLengthMm",
          "tray_width_mm"::FLOAT AS "trayWidthMm",
          "tray_height_mm"::FLOAT AS "trayHeightMm",
          "cavity_length_mm"::FLOAT AS "cavityLengthMm",
          "cavity_width_mm"::FLOAT AS "cavityWidthMm",
          "cavity_depth_mm"::FLOAT AS "cavityDepthMm",
          "dimension_text" AS "dimensionText",
          "material",
          "machine_type" AS "machineType",
          "specification_status" AS "specificationStatus",
          "supplier_id" AS "supplierId",
          "supplier_name" AS "supplierName",
          "status",
          COALESCE("total_sets_in_plant", 10) AS "totalSetsInPlant",
          "notes",
          COALESCE("linked_raw_materials", '[]'::jsonb) AS "linkedRawMaterials",
          "created_at" AS "createdAt",
          "updated_at" AS "updatedAt"
        FROM "production_moulds"
        ${whereClause}
        ORDER BY 
          CASE WHEN "status" = 'ACTIVE' THEN 1 ELSE 2 END,
          "created_at" DESC,
          "mould_code" ASC
      `;

      let rows = await prisma.$queryRawUnsafe(sql, ...params).catch(() => []);
      if (!Array.isArray(rows) || rows.length === 0) {
        const viewSql = sql.replace('FROM "production_moulds"', 'FROM "ice_cream_mould"');
        rows = await prisma.$queryRawUnsafe(viewSql, ...params).catch(() => []);
      }

      const serializedRows = Array.isArray(rows) ? rows.map(serializeMouldRow) : [];
      return res.json(
        search && search.trim()
          ? filterAndRankFuzzy(serializedRows, search, (m) => [
              m.mouldCode,
              m.mouldName,
              m.mouldCategory,
              m.modelNumber,
              m.supplierName,
              m.material,
              m.machineType
            ])
          : serializedRows
      );
    } catch (err) {
      console.error('Failed to get moulds:', err);
      return res.json([]);
    }
  }

  // GET /api/item-setup/mould-master/:id
  async getById(req, res) {
    try {
      await ensureMouldTable();
      const { id } = req.params;
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
        const found = await prisma.productionMould.findFirst({
          where: isUuid ? { id } : { mouldCode: id }
        });
        if (!found) return res.status(404).json({ error: 'Mould master not found' });
        return res.json(serializeMouldRow(found));
      }

      const rows = await prisma.$queryRawUnsafe(`
        SELECT 
          "id", "mould_code" AS "mouldCode", "mould_name" AS "mouldName",
          "mould_category" AS "mouldCategory", "model_number" AS "modelNumber",
          "capacity_ml"::FLOAT AS "capacityMl", "cavity_count" AS "cavityCount",
          "total_nominal_capacity_ml"::FLOAT AS "totalNominalCapacityMl",
          "tray_length_mm"::FLOAT AS "trayLengthMm", "tray_width_mm"::FLOAT AS "trayWidthMm",
          "tray_height_mm"::FLOAT AS "trayHeightMm", "cavity_length_mm"::FLOAT AS "cavityLengthMm",
          "cavity_width_mm"::FLOAT AS "cavityWidthMm", "cavity_depth_mm"::FLOAT AS "cavityDepthMm",
          "dimension_text" AS "dimensionText", "material", "machine_type" AS "machineType",
          "specification_status" AS "specificationStatus", "supplier_id" AS "supplierId",
          "supplier_name" AS "supplierName", "status",
          COALESCE("total_sets_in_plant", 10) AS "totalSetsInPlant",
          "notes", COALESCE("linked_raw_materials", '[]'::jsonb) AS "linkedRawMaterials",
          "created_at" AS "createdAt", "updated_at" AS "updatedAt"
        FROM "production_moulds"
        WHERE ${isUuid ? `"id" = $1::uuid` : `"mould_code" = $1`}
        LIMIT 1
      `, id).catch(() => []);

      if (!rows || rows.length === 0) {
        return res.status(404).json({ error: 'Mould master not found' });
      }
      return res.json(serializeMouldRow(rows[0]));
    } catch (err) {
      console.error('Failed to get mould by id:', err);
      return res.status(404).json({ error: 'Mould not found' });
    }
  }

  // POST /api/item-setup/mould-master
  async create(req, res, next) {
    try {
      await ensureMouldTable();
      const body = req.body || {};

      let code = (body.mouldCode || body.mould_code || '').trim();
      if (!code) {
        const prefix = `MLD${getDDMMYY()}-`;
        let lastCode = '';
        if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
          const last = await prisma.productionMould.findFirst({
            where: { mouldCode: { startsWith: prefix } },
            orderBy: { mouldCode: 'desc' },
            select: { mouldCode: true }
          });
          lastCode = last?.mouldCode || '';
        } else {
          const result = await prisma.$queryRawUnsafe(`
            SELECT "mould_code" FROM "production_moulds" WHERE "mould_code" LIKE $1 ORDER BY "mould_code" DESC LIMIT 1
          `, `${prefix}%`).catch(() => []);
          lastCode = result?.[0]?.mould_code || '';
        }
        let seq = 1;
        if (lastCode) {
          const match = lastCode.match(/(\d+)$/);
          if (match) seq = parseInt(match[1], 10) + 1;
        }
        code = `${prefix}${String(seq).padStart(4, '0')}`;
      }

      if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
        const dup = await prisma.productionMould.findFirst({
          where: { mouldCode: { equals: code, mode: 'insensitive' } },
          select: { id: true }
        });
        if (dup) {
          return res.status(400).json({ error: `Mould with code '${code}' already exists.` });
        }
      } else {
        const dup = await prisma.$queryRawUnsafe(
          `SELECT "id" FROM "production_moulds" WHERE LOWER("mould_code") = LOWER($1) LIMIT 1`,
          code
        ).catch(() => []);
        if (Array.isArray(dup) && dup.length > 0) {
          return res.status(400).json({ error: `Mould with code '${code}' already exists.` });
        }
      }

      const name = (body.mouldName || body.mould_name || '').trim();
      if (!name) {
        return res.status(400).json({ error: 'Mould name is required.' });
      }

      const category = body.mouldCategory || body.mould_category || '2000 Series';
      const modelNumber = body.modelNumber || body.model_number || code;
      const capacityMl = Number(body.capacityMl ?? body.capacity_ml ?? 50);
      const cavityCount = parseInt(body.cavityCount ?? body.cavity_count ?? 42, 10) || 1;
      const trayLengthMm = toNumOrNull(body.trayLengthMm ?? body.tray_length_mm);
      const trayWidthMm = toNumOrNull(body.trayWidthMm ?? body.tray_width_mm);
      const trayHeightMm = toNumOrNull(body.trayHeightMm ?? body.tray_height_mm);
      const cavityLengthMm = toNumOrNull(body.cavityLengthMm ?? body.cavity_length_mm);
      const cavityWidthMm = toNumOrNull(body.cavityWidthMm ?? body.cavity_width_mm);
      const cavityDepthMm = toNumOrNull(body.cavityDepthMm ?? body.cavity_depth_mm);
      const dimensionText = body.dimensionText || body.dimension_text || null;
      const material = body.material || 'SS 304 Food Grade';
      const machineType = body.machineType || body.machine_type || 'Brine Tank Line 1';
      const specificationStatus = body.specificationStatus || body.specification_status || 'VERIFIED';
      const supplierName = body.supplierName || body.supplier_name || 'Satnam Group';
      const status = body.status || 'ACTIVE';
      const rawSets = parseInt(body.totalSetsInPlant ?? body.total_sets_in_plant ?? 10, 10);
      const totalSetsInPlant = Number.isFinite(rawSets) ? rawSets : 10;
      const notes = body.notes || null;
      const linkedRawMaterials = Array.isArray(body.linkedRawMaterials || body.linked_raw_materials)
        ? (body.linkedRawMaterials || body.linked_raw_materials)
        : [];

      if (prisma.productionMould && typeof prisma.productionMould.create === 'function') {
        const created = await prisma.productionMould.create({
          data: {
            mouldCode: code,
            mouldName: name,
            mouldCategory: category,
            modelNumber,
            capacityMl,
            cavityCount,
            trayLengthMm,
            trayWidthMm,
            trayHeightMm,
            cavityLengthMm,
            cavityWidthMm,
            cavityDepthMm,
            dimensionText,
            material,
            machineType,
            specificationStatus,
            supplierName,
            status,
            totalSetsInPlant,
            notes,
            linkedRawMaterials
          }
        });
        return res.status(201).json(serializeMouldRow(created));
      }

      const result = await prisma.$queryRawUnsafe(`
        INSERT INTO "production_moulds" (
          "mould_code", "mould_name", "mould_category", "model_number",
          "capacity_ml", "cavity_count",
          "tray_length_mm", "tray_width_mm", "tray_height_mm",
          "cavity_length_mm", "cavity_width_mm", "cavity_depth_mm",
          "dimension_text", "material", "machine_type",
          "specification_status", "supplier_name", "status", "total_sets_in_plant", "notes", "linked_raw_materials"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21::jsonb
        )
        RETURNING 
          "id", "mould_code" AS "mouldCode", "mould_name" AS "mouldName",
          "mould_category" AS "mouldCategory", "capacity_ml"::FLOAT AS "capacityMl",
          "cavity_count" AS "cavityCount", "total_nominal_capacity_ml"::FLOAT AS "totalNominalCapacityMl",
          "status", "total_sets_in_plant" AS "totalSetsInPlant", "notes",
          "linked_raw_materials" AS "linkedRawMaterials", "created_at" AS "createdAt"
      `,
      code, name, category, modelNumber,
      capacityMl, cavityCount,
      trayLengthMm, trayWidthMm, trayHeightMm,
      cavityLengthMm, cavityWidthMm, cavityDepthMm,
      dimensionText, material, machineType,
      specificationStatus, supplierName, status, totalSetsInPlant, notes, JSON.stringify(linkedRawMaterials));

      return res.status(201).json(serializeMouldRow(result[0]));
    } catch (err) {
      console.error('Failed to create mould:', err);
      return next(err);
    }
  }

  // PUT /api/item-setup/mould-master/:id
  async update(req, res, next) {
    try {
      await ensureMouldTable();
      const { id } = req.params;
      const b = req.body || {};
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
        const existing = await prisma.productionMould.findFirst({
          where: isUuid ? { id } : { mouldCode: id }
        });
        if (!existing) return res.status(404).json({ error: 'Mould master not found' });

        const nextCodeRaw = (b.mouldCode ?? b.mould_code ?? '').trim();
        let nextCode;
        if (nextCodeRaw && nextCodeRaw !== existing.mouldCode) {
          const dup = await prisma.productionMould.findFirst({
            where: {
              mouldCode: { equals: nextCodeRaw, mode: 'insensitive' },
              id: { not: existing.id }
            },
            select: { id: true }
          });
          if (dup) {
            return res.status(400).json({ error: `Mould with code '${nextCodeRaw}' already exists.` });
          }
          nextCode = nextCodeRaw;
        }

        const nextCap = b.capacityMl !== undefined ? Number(b.capacityMl) : Number(existing.capacityMl || 0);
        const nextCav = b.cavityCount !== undefined ? (parseInt(b.cavityCount, 10) || 1) : Number(existing.cavityCount || 1);
        const parsedSets = b.totalSetsInPlant !== undefined ? parseInt(b.totalSetsInPlant, 10) : undefined;

        const updated = await prisma.productionMould.update({
          where: { id: existing.id },
          data: {
            ...(nextCode ? { mouldCode: nextCode } : {}),
            ...(b.mouldName || b.mould_name ? { mouldName: b.mouldName || b.mould_name } : {}),
            ...(b.mouldCategory || b.mould_category ? { mouldCategory: b.mouldCategory || b.mould_category } : {}),
            ...(b.modelNumber !== undefined || b.model_number !== undefined ? { modelNumber: (b.modelNumber ?? b.model_number) || null } : {}),
            ...(b.capacityMl !== undefined ? { capacityMl: nextCap } : {}),
            ...(b.cavityCount !== undefined ? { cavityCount: nextCav } : {}),
            ...(b.trayLengthMm !== undefined ? { trayLengthMm: toNumOrNull(b.trayLengthMm) } : {}),
            ...(b.trayWidthMm !== undefined ? { trayWidthMm: toNumOrNull(b.trayWidthMm) } : {}),
            ...(b.trayHeightMm !== undefined ? { trayHeightMm: toNumOrNull(b.trayHeightMm) } : {}),
            ...(b.cavityLengthMm !== undefined ? { cavityLengthMm: toNumOrNull(b.cavityLengthMm) } : {}),
            ...(b.cavityWidthMm !== undefined ? { cavityWidthMm: toNumOrNull(b.cavityWidthMm) } : {}),
            ...(b.cavityDepthMm !== undefined ? { cavityDepthMm: toNumOrNull(b.cavityDepthMm) } : {}),
            ...(b.dimensionText !== undefined || b.dimension_text !== undefined ? { dimensionText: (b.dimensionText ?? b.dimension_text) || null } : {}),
            ...(b.material !== undefined ? { material: b.material } : {}),
            ...(b.machineType !== undefined || b.machine_type !== undefined ? { machineType: b.machineType ?? b.machine_type } : {}),
            ...(b.specificationStatus !== undefined || b.specification_status !== undefined ? { specificationStatus: b.specificationStatus ?? b.specification_status } : {}),
            ...(b.supplierName !== undefined || b.supplier_name !== undefined ? { supplierName: b.supplierName ?? b.supplier_name } : {}),
            ...(b.status !== undefined ? { status: b.status } : {}),
            ...(parsedSets !== undefined && Number.isFinite(parsedSets) ? { totalSetsInPlant: parsedSets } : {}),
            ...(b.notes !== undefined ? { notes: b.notes } : {}),
            ...(b.linkedRawMaterials !== undefined ? { linkedRawMaterials: b.linkedRawMaterials } : {})
          }
        });
        return res.json(serializeMouldRow(updated));
      }

      const linkedJson = b.linkedRawMaterials !== undefined ? JSON.stringify(b.linkedRawMaterials) : null;
      const result = await prisma.$queryRawUnsafe(`
        UPDATE "production_moulds" SET
          "mould_name" = COALESCE($2, "mould_name"),
          "mould_category" = COALESCE($3, "mould_category"),
          "model_number" = COALESCE($4, "model_number"),
          "capacity_ml" = COALESCE($5, "capacity_ml"),
          "cavity_count" = COALESCE($6, "cavity_count"),
          "tray_length_mm" = COALESCE($7, "tray_length_mm"),
          "tray_width_mm" = COALESCE($8, "tray_width_mm"),
          "tray_height_mm" = COALESCE($9, "tray_height_mm"),
          "cavity_length_mm" = COALESCE($10, "cavity_length_mm"),
          "cavity_width_mm" = COALESCE($11, "cavity_width_mm"),
          "cavity_depth_mm" = COALESCE($12, "cavity_depth_mm"),
          "dimension_text" = COALESCE($13, "dimension_text"),
          "material" = COALESCE($14, "material"),
          "machine_type" = COALESCE($15, "machine_type"),
          "specification_status" = COALESCE($16, "specification_status"),
          "supplier_name" = COALESCE($17, "supplier_name"),
          "status" = COALESCE($18, "status"),
          "total_sets_in_plant" = COALESCE($19, "total_sets_in_plant"),
          "notes" = COALESCE($20, "notes"),
          "linked_raw_materials" = COALESCE($21::jsonb, "linked_raw_materials"),
          "updated_at" = CURRENT_TIMESTAMP
        WHERE ${isUuid ? `"id" = $1::uuid` : `"mould_code" = $1`}
        RETURNING 
          "id", "mould_code" AS "mouldCode", "mould_name" AS "mouldName",
          "mould_category" AS "mouldCategory", "capacity_ml"::FLOAT AS "capacityMl",
          "cavity_count" AS "cavityCount", "total_nominal_capacity_ml"::FLOAT AS "totalNominalCapacityMl",
          "status", "total_sets_in_plant" AS "totalSetsInPlant", "notes",
          "linked_raw_materials" AS "linkedRawMaterials", "updated_at" AS "updatedAt"
      `,
      id,
      b.mouldName || b.mould_name || null,
      b.mouldCategory || b.mould_category || null,
      b.modelNumber || b.model_number || null,
      b.capacityMl !== undefined ? Number(b.capacityMl) : null,
      b.cavityCount !== undefined ? parseInt(b.cavityCount, 10) : null,
      b.trayLengthMm !== undefined ? Number(b.trayLengthMm) : null,
      b.trayWidthMm !== undefined ? Number(b.trayWidthMm) : null,
      b.trayHeightMm !== undefined ? Number(b.trayHeightMm) : null,
      b.cavityLengthMm !== undefined ? Number(b.cavityLengthMm) : null,
      b.cavityWidthMm !== undefined ? Number(b.cavityWidthMm) : null,
      b.cavityDepthMm !== undefined ? Number(b.cavityDepthMm) : null,
      b.dimensionText || b.dimension_text || null,
      b.material || null,
      b.machineType || b.machine_type || null,
      b.specificationStatus || b.specification_status || null,
      b.supplierName || b.supplier_name || null,
      b.status || null,
      b.totalSetsInPlant !== undefined ? parseInt(b.totalSetsInPlant, 10) : null,
      b.notes !== undefined ? b.notes : null,
      linkedJson);

      if (!result || result.length === 0) {
        return res.status(404).json({ error: 'Mould master not found' });
      }
      return res.json(serializeMouldRow(result[0]));
    } catch (err) {
      console.error('Failed to update mould:', err);
      return next(err);
    }
  }

  // PATCH /api/item-setup/mould-master/:id/status
  async toggleStatus(req, res, next) {
    try {
      await ensureMouldTable();
      const { id } = req.params;
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
        const existing = await prisma.productionMould.findFirst({
          where: isUuid ? { id } : { mouldCode: id }
        });
        if (!existing) return res.status(404).json({ error: 'Mould not found' });
        const nextStatus = existing.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
        const updated = await prisma.productionMould.update({
          where: { id: existing.id },
          data: { status: nextStatus },
          select: { id: true, mouldCode: true, status: true, updatedAt: true }
        });
        return res.json(updated);
      }

      const result = await prisma.$queryRawUnsafe(`
        UPDATE "production_moulds"
        SET 
          "status" = CASE WHEN "status" = 'ACTIVE' THEN 'INACTIVE' ELSE 'ACTIVE' END,
          "updated_at" = CURRENT_TIMESTAMP
        WHERE ${isUuid ? `"id" = $1::uuid` : `"mould_code" = $1`}
        RETURNING "id", "mould_code" AS "mouldCode", "status", "updated_at" AS "updatedAt"
      `, id);
      if (!result || result.length === 0) {
        return res.status(404).json({ error: 'Mould not found' });
      }
      return res.json(result[0]);
    } catch (err) {
      console.error('Failed to toggle mould status:', err);
      return next(err);
    }
  }

  // DELETE /api/item-setup/mould-master/:id
  async delete(req, res, next) {
    try {
      await ensureMouldTable();
      const { id } = req.params;
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      const inBatch = await prisma.$queryRawUnsafe(`
        SELECT "id" FROM "production_batches" 
        WHERE "mould_id" = $1 OR "mould_code" = $1
        LIMIT 1
      `, id).catch(() => []);

      if (Array.isArray(inBatch) && inBatch.length > 0) {
        if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
          const existing = await prisma.productionMould.findFirst({
            where: isUuid ? { id } : { mouldCode: id },
            select: { id: true }
          });
          if (existing) {
            await prisma.productionMould.update({
              where: { id: existing.id },
              data: { status: 'INACTIVE' }
            });
          }
        } else {
          await prisma.$queryRawUnsafe(`
            UPDATE "production_moulds" SET "status" = 'INACTIVE', "updated_at" = CURRENT_TIMESTAMP
            WHERE ${isUuid ? `"id" = $1::uuid` : `"mould_code" = $1`}
          `, id);
        }
        return res.json({ message: 'Mould is referenced by production batches. It has been marked INACTIVE.', softDeleted: true });
      }

      if (prisma.productionMould && typeof prisma.productionMould.findFirst === 'function') {
        const existing = await prisma.productionMould.findFirst({
          where: isUuid ? { id } : { mouldCode: id },
          select: { id: true }
        });
        if (!existing) return res.status(404).json({ error: 'Mould not found' });
        await prisma.productionMould.delete({ where: { id: existing.id } });
      } else {
        await prisma.$queryRawUnsafe(`
          DELETE FROM "production_moulds" 
          WHERE ${isUuid ? `"id" = $1::uuid` : `"mould_code" = $1`}
        `, id);
      }

      return res.json({ message: 'Mould deleted successfully.', deleted: true });
    } catch (err) {
      console.error('Failed to delete mould:', err);
      return next(err);
    }
  }
}

module.exports = new MouldMasterController();
