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

function normalizeLinkedRawMaterials(list) {
  if (!Array.isArray(list)) return [];
  return list.map(rm => {
    if (!rm || typeof rm !== 'object') return rm;
    const rawQpu = Number(rm.qtyPerUnit ?? rm.quantityPerUnit ?? 1);
    const qpu = Number.isFinite(rawQpu) && rawQpu > 0 ? rawQpu : 1;
    const code = rm.code || rm.rmCode || '';
    const name = rm.name || rm.rmName || '';
    const { quantityPerUnit: _legacyQpu, ...rest } = rm;
    return {
      ...rest,
      code,
      rmCode: code,
      name,
      rmName: name,
      qtyPerUnit: qpu,
      quantityPerUnit: qpu,
      autoSyncQty: rm.autoSyncQty !== false
    };
  });
}

function serializeBulkUnit(row) {
  if (!row) return null;
  const rawLinked = row.linkedRawMaterials ?? row.linked_raw_materials;
  const parsedLinked = Array.isArray(rawLinked)
    ? rawLinked
    : (typeof rawLinked === 'string' ? (() => { try { return JSON.parse(rawLinked || '[]'); } catch { return []; } })() : []);
  return {
    id: row.id,
    unitCode: row.unitCode ?? row.unit_code,
    unitName: row.unitName ?? row.unit_name,
    unitType: row.unitType ?? row.unit_type ?? 'Gallon',
    capacityMl: Number(row.capacityMl ?? row.capacity_ml ?? 0),
    nominalVolumeLtr: Number(row.nominalVolumeLtr ?? row.nominal_volume_ltr ?? 0),
    tareWeightKg: row.tareWeightKg !== null && row.tareWeightKg !== undefined
      ? Number(row.tareWeightKg)
      : (row.tare_weight_kg !== null && row.tare_weight_kg !== undefined ? Number(row.tare_weight_kg) : 0),
    material: row.material ?? 'Food Grade Plastic PP',
    standardWastePercent: row.standardWastePercent !== null && row.standardWastePercent !== undefined
      ? Number(row.standardWastePercent)
      : (row.standard_waste_percent !== null && row.standard_waste_percent !== undefined ? Number(row.standard_waste_percent) : 0.5),
    description: row.description ?? null,
    status: row.status ?? 'ACTIVE',
    linkedRawMaterials: normalizeLinkedRawMaterials(parsedLinked),
    createdAt: row.createdAt ?? row.created_at,
    updatedAt: row.updatedAt ?? row.updated_at
  };
}

const REQUIRED_BULK_COLUMNS = ['linked_raw_materials'];

let bulkTableEnsured = false;
async function ensureBulkTable() {
  if (bulkTableEnsured) return;
  try {
    // Check information_schema first so non-owner DB roles (e.g. leonex_web_user)
    // never trigger PostgreSQL 42501 ("must be owner of table") on already-migrated tables.
    const existingCols = await prisma.$queryRawUnsafe(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'bulk_storage_units'
    `).catch(() => []);

    const colSet = new Set(Array.isArray(existingCols) ? existingCols.map((c) => c.column_name) : []);
    if (colSet.size > 0 && REQUIRED_BULK_COLUMNS.every((col) => colSet.has(col))) {
      bulkTableEnsured = true;
      return;
    }

    if (colSet.size === 0) {
      await prisma.$executeRawUnsafe(`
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
        )
      `);
    } else if (!colSet.has('linked_raw_materials')) {
      await prisma.$executeRawUnsafe(`ALTER TABLE "bulk_storage_units" ADD COLUMN IF NOT EXISTS "linked_raw_materials" JSONB DEFAULT '[]'::jsonb`);
    }

    bulkTableEnsured = true;
  } catch (err) {
    const code = err?.code || err?.meta?.code || '';
    const msg = String(err?.message || err || '');
    if (code === '42501' || msg.includes('42501') || msg.toLowerCase().includes('must be owner')) {
      bulkTableEnsured = true;
      return;
    }
    console.error('[BulkStorageUnitController] ensureBulkTable error:', msg);
  }
}

class BulkStorageUnitController {
  // GET /api/item-setup/bulk-storage-unit/next-code
  async getNextCode(req, res) {
    try {
      await ensureBulkTable();
      const dateStr = getDDMMYY();
      const prefix = `BLK${dateStr}-`;

      let lastCode = '';
      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
        const last = await prisma.bulkStorageUnit.findFirst({
          where: { unitCode: { startsWith: prefix } },
          orderBy: { unitCode: 'desc' },
          select: { unitCode: true }
        });
        lastCode = last?.unitCode || '';
      } else {
        const result = await prisma.$queryRawUnsafe(`
          SELECT "unit_code" FROM "bulk_storage_units"
          WHERE "unit_code" LIKE $1
          ORDER BY "unit_code" DESC
          LIMIT 1
        `, `${prefix}%`).catch(() => []);
        lastCode = result?.[0]?.unit_code || '';
      }

      let nextSeq = 1;
      if (lastCode) {
        const match = lastCode.match(/(\d+)$/);
        if (match) nextSeq = parseInt(match[1], 10) + 1;
      }

      return res.json({ nextCode: `${prefix}${String(nextSeq).padStart(4, '0')}` });
    } catch (err) {
      console.error('Failed to get next bulk unit code:', err);
      return res.json({ nextCode: `BLK${getDDMMYY()}-0001` });
    }
  }

  // GET /api/item-setup/bulk-storage-unit
  async getAll(req, res) {
    try {
      await ensureBulkTable();
      const { search, unitType, status, all } = req.query;

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findMany === 'function') {
        const where = {};
        if (unitType && unitType !== 'ALL') where.unitType = unitType;
        if (status && status !== 'ALL') {
          where.status = status;
        } else if (all !== '1' && all !== 'true') {
          where.status = { not: 'INACTIVE' };
        }

        const prismaRows = await prisma.bulkStorageUnit.findMany({
          where,
          orderBy: [{ capacityMl: 'asc' }, { createdAt: 'desc' }]
        });
        const sorted = [...prismaRows].sort((a, b) => {
          const rankA = a.status === 'ACTIVE' ? 1 : 2;
          const rankB = b.status === 'ACTIVE' ? 1 : 2;
          if (rankA !== rankB) return rankA - rankB;
          const capDiff = Number(a.capacityMl || 0) - Number(b.capacityMl || 0);
          if (capDiff !== 0) return capDiff;
          return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        });
        const serialized = sorted.map(serializeBulkUnit);
        return res.json(
          search && search.trim()
            ? filterAndRankFuzzy(serialized, search, (u) => [
                u.unitCode,
                u.unitName,
                u.unitType,
                u.material,
                u.description
              ])
            : serialized
        );
      }

      let whereClause = `WHERE 1=1`;
      const params = [];
      let paramIdx = 1;

      if (unitType && unitType !== 'ALL') {
        whereClause += ` AND "unit_type" = $${paramIdx++}`;
        params.push(unitType);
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
          "unit_code" AS "unitCode",
          "unit_name" AS "unitName",
          "unit_type" AS "unitType",
          "capacity_ml"::FLOAT AS "capacityMl",
          "nominal_volume_ltr"::FLOAT AS "nominalVolumeLtr",
          "tare_weight_kg"::FLOAT AS "tareWeightKg",
          "material",
          "standard_waste_percent"::FLOAT AS "standardWastePercent",
          "description",
          "status",
          COALESCE("linked_raw_materials", '[]'::jsonb) AS "linkedRawMaterials",
          "created_at" AS "createdAt",
          "updated_at" AS "updatedAt"
        FROM "bulk_storage_units"
        ${whereClause}
        ORDER BY 
          CASE WHEN "status" = 'ACTIVE' THEN 1 ELSE 2 END,
          "capacity_ml" ASC,
          "created_at" DESC
      `;

      const rows = await prisma.$queryRawUnsafe(sql, ...params).catch(() => []);
      const serializedRows = Array.isArray(rows) ? rows.map(serializeBulkUnit) : [];
      return res.json(
        search && search.trim()
          ? filterAndRankFuzzy(serializedRows, search, (u) => [
              u.unitCode,
              u.unitName,
              u.unitType,
              u.material,
              u.description
            ])
          : serializedRows
      );
    } catch (err) {
      console.error('Failed to get bulk storage units:', err);
      return res.json([]);
    }
  }

  // GET /api/item-setup/bulk-storage-unit/:id
  async getById(req, res) {
    try {
      await ensureBulkTable();
      const { id } = req.params;
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
        const found = await prisma.bulkStorageUnit.findFirst({
          where: isUuid ? { id } : { unitCode: id }
        });
        if (!found) return res.status(404).json({ error: 'Bulk storage unit not found' });
        return res.json(serializeBulkUnit(found));
      }

      const rows = await prisma.$queryRawUnsafe(`
        SELECT 
          "id", "unit_code" AS "unitCode", "unit_name" AS "unitName", "unit_type" AS "unitType",
          "capacity_ml"::FLOAT AS "capacityMl", "nominal_volume_ltr"::FLOAT AS "nominalVolumeLtr",
          "tare_weight_kg"::FLOAT AS "tareWeightKg", "material",
          "standard_waste_percent"::FLOAT AS "standardWastePercent",
          "description", "status",
          COALESCE("linked_raw_materials", '[]'::jsonb) AS "linkedRawMaterials",
          "created_at" AS "createdAt", "updated_at" AS "updatedAt"
        FROM "bulk_storage_units"
        WHERE ${isUuid ? `"id" = $1::uuid` : `"unit_code" = $1`}
        LIMIT 1
      `, id).catch(() => []);

      if (!rows || rows.length === 0) {
        return res.status(404).json({ error: 'Bulk storage unit not found' });
      }
      return res.json(serializeBulkUnit(rows[0]));
    } catch (err) {
      console.error('Failed to get bulk unit by id:', err);
      return res.status(404).json({ error: 'Bulk unit not found' });
    }
  }

  // POST /api/item-setup/bulk-storage-unit
  async create(req, res, next) {
    try {
      await ensureBulkTable();
      const body = req.body || {};

      let code = (body.unitCode || body.unit_code || '').trim();
      if (!code) {
        const prefix = `BLK${getDDMMYY()}-`;
        let lastCode = '';
        if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
          const last = await prisma.bulkStorageUnit.findFirst({
            where: { unitCode: { startsWith: prefix } },
            orderBy: { unitCode: 'desc' },
            select: { unitCode: true }
          });
          lastCode = last?.unitCode || '';
        } else {
          const result = await prisma.$queryRawUnsafe(`
            SELECT "unit_code" FROM "bulk_storage_units" WHERE "unit_code" LIKE $1 ORDER BY "unit_code" DESC LIMIT 1
          `, `${prefix}%`).catch(() => []);
          lastCode = result?.[0]?.unit_code || '';
        }
        let seq = 1;
        if (lastCode) {
          const match = lastCode.match(/(\d+)$/);
          if (match) seq = parseInt(match[1], 10) + 1;
        }
        code = `${prefix}${String(seq).padStart(4, '0')}`;
      }

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
        const dup = await prisma.bulkStorageUnit.findFirst({
          where: { unitCode: { equals: code, mode: 'insensitive' } },
          select: { id: true }
        });
        if (dup) {
          return res.status(400).json({ error: `Bulk storage unit with code '${code}' already exists.` });
        }
      } else {
        const dup = await prisma.$queryRawUnsafe(
          `SELECT "id" FROM "bulk_storage_units" WHERE LOWER("unit_code") = LOWER($1) LIMIT 1`,
          code
        ).catch(() => []);
        if (Array.isArray(dup) && dup.length > 0) {
          return res.status(400).json({ error: `Bulk storage unit with code '${code}' already exists.` });
        }
      }

      const name = (body.unitName || body.unit_name || '').trim();
      if (!name) {
        return res.status(400).json({ error: 'Unit name is required.' });
      }

      const unitType = body.unitType || body.unit_type || 'Gallon';
      const capacityMl = Number(body.capacityMl ?? body.capacity_ml ?? 2000);
      const nominalVolumeLtr = Number(body.nominalVolumeLtr ?? body.nominal_volume_ltr ?? (capacityMl / 1000));
      const tareWeightKg = body.tareWeightKg !== undefined ? Number(body.tareWeightKg) : (body.tare_weight_kg !== undefined ? Number(body.tare_weight_kg) : 0.08);
      const material = body.material || 'Food Grade Polypropylene';
      const standardWastePercent = Number(body.standardWastePercent ?? body.standard_waste_percent ?? 0.5);
      const description = body.description || null;
      const status = body.status || 'ACTIVE';
      const linkedRawMaterials = normalizeLinkedRawMaterials(
        Array.isArray(body.linkedRawMaterials || body.linked_raw_materials)
          ? (body.linkedRawMaterials || body.linked_raw_materials)
          : []
      );

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.create === 'function') {
        const created = await prisma.bulkStorageUnit.create({
          data: {
            unitCode: code,
            unitName: name,
            unitType,
            capacityMl,
            nominalVolumeLtr,
            tareWeightKg,
            material,
            standardWastePercent,
            description,
            status,
            linkedRawMaterials
          }
        });
        return res.status(201).json(serializeBulkUnit(created));
      }

      const result = await prisma.$queryRawUnsafe(`
        INSERT INTO "bulk_storage_units" (
          "unit_code", "unit_name", "unit_type",
          "capacity_ml", "nominal_volume_ltr", "tare_weight_kg",
          "material", "standard_waste_percent", "description",
          "status", "linked_raw_materials"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb
        )
        RETURNING 
          "id", "unit_code" AS "unitCode", "unit_name" AS "unitName",
          "unit_type" AS "unitType", "capacity_ml"::FLOAT AS "capacityMl",
          "nominal_volume_ltr"::FLOAT AS "nominalVolumeLtr", "status",
          "linked_raw_materials" AS "linkedRawMaterials", "created_at" AS "createdAt"
      `,
      code, name, unitType,
      capacityMl, nominalVolumeLtr, tareWeightKg,
      material, standardWastePercent, description,
      status, JSON.stringify(linkedRawMaterials));

      return res.status(201).json(serializeBulkUnit(result[0]));
    } catch (err) {
      console.error('Failed to create bulk storage unit:', err);
      return next(err);
    }
  }

  // PUT /api/item-setup/bulk-storage-unit/:id
  async update(req, res, next) {
    try {
      await ensureBulkTable();
      const { id } = req.params;
      const b = req.body || {};
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      const normalizedLinked = b.linkedRawMaterials !== undefined
        ? normalizeLinkedRawMaterials(b.linkedRawMaterials)
        : undefined;

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
        const existing = await prisma.bulkStorageUnit.findFirst({
          where: isUuid ? { id } : { unitCode: id }
        });
        if (!existing) return res.status(404).json({ error: 'Bulk storage unit not found' });

        const updated = await prisma.bulkStorageUnit.update({
          where: { id: existing.id },
          data: {
            ...(b.unitName || b.unit_name ? { unitName: b.unitName || b.unit_name } : {}),
            ...(b.unitType || b.unit_type ? { unitType: b.unitType || b.unit_type } : {}),
            ...(b.capacityMl !== undefined ? { capacityMl: Number(b.capacityMl) } : {}),
            ...(b.nominalVolumeLtr !== undefined ? { nominalVolumeLtr: Number(b.nominalVolumeLtr) } : {}),
            ...(b.tareWeightKg !== undefined ? { tareWeightKg: Number(b.tareWeightKg) } : {}),
            ...(b.material !== undefined ? { material: b.material } : {}),
            ...(b.standardWastePercent !== undefined ? { standardWastePercent: Number(b.standardWastePercent) } : {}),
            ...(b.description !== undefined ? { description: b.description } : {}),
            ...(b.status !== undefined ? { status: b.status } : {}),
            ...(normalizedLinked !== undefined ? { linkedRawMaterials: normalizedLinked } : {})
          }
        });
        return res.json(serializeBulkUnit(updated));
      }

      const linkedJson = normalizedLinked !== undefined ? JSON.stringify(normalizedLinked) : null;
      const result = await prisma.$queryRawUnsafe(`
        UPDATE "bulk_storage_units" SET
          "unit_name" = COALESCE($2, "unit_name"),
          "unit_type" = COALESCE($3, "unit_type"),
          "capacity_ml" = COALESCE($4, "capacity_ml"),
          "nominal_volume_ltr" = COALESCE($5, "nominal_volume_ltr"),
          "tare_weight_kg" = COALESCE($6, "tare_weight_kg"),
          "material" = COALESCE($7, "material"),
          "standard_waste_percent" = COALESCE($8, "standard_waste_percent"),
          "description" = COALESCE($9, "description"),
          "status" = COALESCE($10, "status"),
          "linked_raw_materials" = COALESCE($11::jsonb, "linked_raw_materials"),
          "updated_at" = CURRENT_TIMESTAMP
        WHERE ${isUuid ? `"id" = $1::uuid` : `"unit_code" = $1`}
        RETURNING 
          "id", "unit_code" AS "unitCode", "unit_name" AS "unitName",
          "unit_type" AS "unitType", "capacity_ml"::FLOAT AS "capacityMl",
          "nominal_volume_ltr"::FLOAT AS "nominalVolumeLtr", "status",
          "linked_raw_materials" AS "linkedRawMaterials", "updated_at" AS "updatedAt"
      `,
      id,
      b.unitName || b.unit_name || null,
      b.unitType || b.unit_type || null,
      b.capacityMl !== undefined ? Number(b.capacityMl) : null,
      b.nominalVolumeLtr !== undefined ? Number(b.nominalVolumeLtr) : null,
      b.tareWeightKg !== undefined ? Number(b.tareWeightKg) : null,
      b.material || null,
      b.standardWastePercent !== undefined ? Number(b.standardWastePercent) : null,
      b.description !== undefined ? b.description : null,
      b.status || null,
      linkedJson);

      if (!result || result.length === 0) {
        return res.status(404).json({ error: 'Bulk storage unit not found' });
      }
      return res.json(serializeBulkUnit(result[0]));
    } catch (err) {
      console.error('Failed to update bulk storage unit:', err);
      return next(err);
    }
  }

  // PATCH /api/item-setup/bulk-storage-unit/:id/status
  async toggleStatus(req, res, next) {
    try {
      await ensureBulkTable();
      const { id } = req.params;
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
        const existing = await prisma.bulkStorageUnit.findFirst({
          where: isUuid ? { id } : { unitCode: id }
        });
        if (!existing) return res.status(404).json({ error: 'Bulk storage unit not found' });
        const nextStatus = existing.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
        const updated = await prisma.bulkStorageUnit.update({
          where: { id: existing.id },
          data: { status: nextStatus },
          select: { id: true, unitCode: true, status: true, updatedAt: true }
        });
        return res.json(updated);
      }

      const result = await prisma.$queryRawUnsafe(`
        UPDATE "bulk_storage_units"
        SET 
          "status" = CASE WHEN "status" = 'ACTIVE' THEN 'INACTIVE' ELSE 'ACTIVE' END,
          "updated_at" = CURRENT_TIMESTAMP
        WHERE ${isUuid ? `"id" = $1::uuid` : `"unit_code" = $1`}
        RETURNING "id", "unit_code" AS "unitCode", "status", "updated_at" AS "updatedAt"
      `, id);
      if (!result || result.length === 0) {
        return res.status(404).json({ error: 'Bulk storage unit not found' });
      }
      return res.json(result[0]);
    } catch (err) {
      console.error('Failed to toggle bulk unit status:', err);
      return next(err);
    }
  }

  // DELETE /api/item-setup/bulk-storage-unit/:id
  async delete(req, res, next) {
    try {
      await ensureBulkTable();
      const { id } = req.params;
      const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);

      if (prisma.bulkStorageUnit && typeof prisma.bulkStorageUnit.findFirst === 'function') {
        const existing = await prisma.bulkStorageUnit.findFirst({
          where: isUuid ? { id } : { unitCode: id },
          select: { id: true }
        });
        if (!existing) return res.status(404).json({ error: 'Bulk storage unit not found' });
        await prisma.bulkStorageUnit.delete({ where: { id: existing.id } });
      } else {
        await prisma.$queryRawUnsafe(`
          DELETE FROM "bulk_storage_units" 
          WHERE ${isUuid ? `"id" = $1::uuid` : `"unit_code" = $1`}
        `, id);
      }

      return res.json({ message: 'Bulk storage unit deleted successfully.', deleted: true });
    } catch (err) {
      console.error('Failed to delete bulk unit:', err);
      return next(err);
    }
  }
}

module.exports = new BulkStorageUnitController();
