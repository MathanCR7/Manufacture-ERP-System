const defaultPrisma = require('../prisma');

let ensured = false;

/**
 * Idempotently creates `notification_views` table to track per-user notification read/view
 * timeline (first viewed, last viewed, view count, source) without altering existing
 * Notification.seenAt / Notification.seenBy columns.
 */
async function ensureNotificationViewsSchema(prisma = defaultPrisma, force = false) {
  if (ensured && !force) return { applied: 0, errors: [] };
  const errors = [];
  let applied = 0;

  const statements = [
    `CREATE TABLE IF NOT EXISTS notification_views (
      id TEXT PRIMARY KEY,
      notification_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      source VARCHAR(40) NOT NULL DEFAULT 'MARK_READ',
      first_viewed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_viewed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      view_count INTEGER NOT NULL DEFAULT 1,
      CONSTRAINT notification_views_unique_user UNIQUE (notification_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS notification_views_notification_idx ON notification_views (notification_id, first_viewed_at DESC)`,
    `CREATE INDEX IF NOT EXISTS notification_views_user_idx ON notification_views (user_id)`,
    // Backfill legacy Notification.seenBy / seenAt rows safely (never overwrites existing records)
    `INSERT INTO notification_views (id, notification_id, user_id, source, first_viewed_at, last_viewed_at, view_count)
     SELECT 'legacy-' || n.id || '-' || n."seenBy", n.id, n."seenBy", 'LEGACY', n."seenAt", n."seenAt", 1
     FROM "Notification" n
     WHERE n."seenBy" IS NOT NULL AND n."seenAt" IS NOT NULL
     ON CONFLICT (notification_id, user_id) DO NOTHING`,
  ];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push({ message: err.message });
    }
  }

  if (errors.length === 0) ensured = true;
  return { applied, errors };
}

module.exports = { ensureNotificationViewsSchema };
