/**
 * Backfills/synchronizes Step-3 `production_batch_rm_usage` CONSUMED rows
 * from `production_batch_allocation` for all completed Standard Production days.
 *
 * Usage:
 *   node src/scripts/sync_step3_rm_usage_audit.js [--dry-run]
 */
require('../config/env');
const prisma = require('../database/prisma');
const { syncCompletedStep3RmUsageForBatch } = require('../modules/production/services/standardProductionDay.service');

async function syncAllCompletedStep3RmUsage(db = prisma, { dryRun = false } = {}) {
  const batches = await db.$queryRawUnsafe(`
    SELECT DISTINCT pb.id, pb.reference_no
    FROM production_batches pb
    JOIN production_batch_allocation pa ON pa.batch_id = pb.id
    WHERE pb.deleted_at IS NULL
      AND pb.cancelled_at IS NULL
    ORDER BY pb.reference_no ASC;
  `);

  let syncedBatches = 0;
  for (const b of (batches || [])) {
    if (!dryRun) {
      await db.$transaction(async (tx) => {
        await syncCompletedStep3RmUsageForBatch(tx, b.id);
      });
    }
    syncedBatches++;
  }
  return { totalBatchesScanned: (batches || []).length, syncedBatches, dryRun };
}

if (require.main === module) {
  const dryRun = process.argv.includes('--dry-run');
  syncAllCompletedStep3RmUsage(prisma, { dryRun })
    .then((summary) => {
      console.log('[sync_step3_rm_usage_audit]', JSON.stringify(summary));
      process.exit(0);
    })
    .catch((err) => {
      console.error('[sync_step3_rm_usage_audit] Failed:', err);
      process.exit(1);
    });
}

module.exports = { syncAllCompletedStep3RmUsage };
