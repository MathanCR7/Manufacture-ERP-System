/**
 * Finished Product Stock Reconciliation Script
 *
 * Usage:
 *   node apps/backend/src/scripts/reconcile_finished_product_stock.js          # Dry-run audit (read-only)
 *   node apps/backend/src/scripts/reconcile_finished_product_stock.js --apply  # Apply reconciliation to DB
 */
const { PrismaClient } = require('@prisma/client');

const args = process.argv.slice(2);
const applyChanges = args.includes('--apply');
const urlArg = args.find(a => a.startsWith('postgresql://'));
const targetUrl = urlArg || process.env.DATABASE_URL;

const prisma = targetUrl
  ? new PrismaClient({ datasources: { db: { url: targetUrl } } })
  : new PrismaClient();

async function main() {
  console.log(`Finished Product Stock Reconciliation (${applyChanges ? 'APPLY MODE' : 'DRY-RUN MODE'})`);

  const rows = await prisma.$queryRawUnsafe(`
    SELECT p.id, p.code, p.name, p.current_stock::float AS current_stock,
           COALESCE(l.lot_remaining, 0)::float AS lot_remaining
    FROM products p
    LEFT JOIN (
      SELECT product_id, SUM(remaining_qty) AS lot_remaining
      FROM finished_product_stock_lots
      WHERE is_sellable = TRUE
      GROUP BY product_id
    ) l ON l.product_id = p.id
    WHERE p.deleted_at IS NULL
      AND COALESCE(l.lot_remaining, 0) > 0
      AND ABS(COALESCE(p.current_stock, 0) - COALESCE(l.lot_remaining, 0)) > 0.001
    ORDER BY p.code ASC;
  `);

  console.log(`Found ${rows.length} product(s) where products.current_stock differs from active sellable lots:`);
  for (const r of rows) {
    console.log(`  - [${r.code}] ${r.name}: current_stock=${r.current_stock} -> lot_remaining=${r.lot_remaining}`);
  }

  const missingMovements = await prisma.$queryRawUnsafe(`
    SELECT o.id, o.batch_id, o.day_id, o.day_no, o.product_id, p.code, o.product_name,
           o.actual_yield::float AS actual_yield, o.product_batch_no, o.product_serial_no,
           pb.reference_no, o.created_at
    FROM production_batch_day_outputs o
    JOIN products p ON p.id = o.product_id
    JOIN production_batches pb ON pb.id = o.batch_id
    WHERE o.pushed_to_sales = TRUE
      AND o.actual_yield > 0
      AND pb.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM product_stock_movements m
        WHERE m.product_id = o.product_id
          AND m.batch_id = o.batch_id
          AND (m.product_batch_no = o.product_batch_no OR m.day_id = o.day_id)
      )
    ORDER BY o.created_at ASC;
  `);

  console.log(`Found ${missingMovements.length} pushed day output(s) missing a product_stock_movements row.`);
  for (const m of missingMovements) {
    console.log(`  - [${m.code}] ${m.product_name}: +${m.actual_yield} (${m.reference_no} Day ${m.day_no}, ${m.product_batch_no})`);
  }

  if (!applyChanges) {
    console.log('\nDry-run complete. Re-run with --apply to persist changes.');
    await prisma.$disconnect();
    return;
  }

  const fallbackUser = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });

  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      await tx.$executeRawUnsafe(
        `UPDATE products SET current_stock = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
        r.lot_remaining,
        r.id
      );
    }
    if (fallbackUser) {
      for (const m of missingMovements) {
        await tx.$executeRawUnsafe(`
          INSERT INTO product_stock_movements (
            id, product_id, batch_id, day_id, type, quantity, direction,
            product_batch_no, product_serial_no, note, created_by, created_at
          ) VALUES (
            gen_random_uuid()::text, $1, $2, $3::uuid, 'production_in', $4, 1,
            $5, $6, $7, $8, $9
          );
        `,
          m.product_id, m.batch_id, m.day_id, m.actual_yield,
          m.product_batch_no, m.product_serial_no,
          `Day ${m.day_no} Output Released to Sales | Batch: ${m.product_batch_no} | Serial: ${m.product_serial_no} | Ref: ${m.reference_no}`,
          fallbackUser.id, m.created_at
        );
      }
    }
  });

  console.log('\nReconciliation applied successfully.');
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Reconciliation error:', err);
  await prisma.$disconnect();
  process.exit(1);
});
