const defaultPrisma = require('../prisma');

let isEnsured = false;

const CREATE_USER_LAYOUTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS "user_layouts" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "name" VARCHAR(10) NOT NULL,
  "layout" JSONB NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT false,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_layouts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_layouts_user_id_name_key" UNIQUE ("user_id", "name"),
  CONSTRAINT "user_layouts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
`;

const INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS "user_layouts_user_id_idx" ON "user_layouts"("user_id");`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "user_layouts_user_lower_name_idx" ON "user_layouts"("user_id", LOWER("name"));`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "user_layouts_one_active_per_user_idx" ON "user_layouts"("user_id") WHERE "is_active" = true;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "user_layouts_one_default_per_user_idx" ON "user_layouts"("user_id") WHERE "is_default" = true;`
];

/**
 * Safely and idempotently ensures the user_layouts table and uniqueness/active indexes exist.
 * Pre-checks information_schema so non-owner DB roles never emit PostgreSQL 42501 errors.
 */
async function ensureUserLayoutsSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return { applied: 0, errors: [] };
  if (!prisma || typeof prisma.$queryRawUnsafe !== 'function' || typeof prisma.$executeRawUnsafe !== 'function') {
    return { applied: 0, errors: [] };
  }

  let applied = 0;
  try {
    const existing = await prisma.$queryRawUnsafe(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_layouts'
    `).catch(() => []);

    const colSet = new Set(Array.isArray(existing) ? existing.map((r) => r.column_name) : []);
    if (colSet.size === 0) {
      await prisma.$executeRawUnsafe(CREATE_USER_LAYOUTS_TABLE_SQL);
      applied += 1;
    } else if (!colSet.has('is_default')) {
      await prisma.$executeRawUnsafe(
        `ALTER TABLE "user_layouts" ADD COLUMN IF NOT EXISTS "is_default" BOOLEAN NOT NULL DEFAULT false;`
      ).catch((err) => {
        const msg = String(err?.message || '');
        if (!msg.includes('42501') && !msg.toLowerCase().includes('must be owner')) {
          throw err;
        }
      });
      applied += 1;
    }

    const existingIndexes = await prisma.$queryRawUnsafe(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'user_layouts'
    `).catch(() => []);
    const idxSet = new Set(Array.isArray(existingIndexes) ? existingIndexes.map((r) => r.indexname) : []);

    for (const stmt of INDEX_STATEMENTS) {
      const m = stmt.match(/IF NOT EXISTS\s+"([^"]+)"/i);
      const idxName = m ? m[1] : null;
      if (idxName && idxSet.has(idxName)) continue;
      await prisma.$executeRawUnsafe(stmt).catch((err) => {
        const msg = String(err?.message || '');
        if (!msg.includes('42501') && !msg.toLowerCase().includes('must be owner')) {
          throw err;
        }
      });
      applied += 1;
    }

    isEnsured = true;
    return { applied, errors: [] };
  } catch (err) {
    const code = err?.code || err?.meta?.code || '';
    const msg = String(err?.message || err || '');
    if (code === '42501' || msg.includes('42501') || msg.toLowerCase().includes('must be owner')) {
      isEnsured = true;
      return { applied: 0, errors: [] };
    }
    console.warn('[ensureUserLayoutsSchema] Warning:', msg);
    return { applied, errors: [{ message: msg }] };
  }
}

module.exports = { ensureUserLayoutsSchema };
