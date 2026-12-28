#!/usr/bin/env bash
set -euo pipefail

# Usage:
#   DATABASE_URL="postgresql://..." BACKUP_DIR="/var/backups/erp-billing" ./deploy/backup.sh
# Cron example (daily at 02:30):
#   30 2 * * * . /opt/erp-billing/server/.env && /opt/erp-billing/deploy/backup.sh >> /var/log/erp-billing-backup.log 2>&1

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y-%m-%d_%H-%M-%S)"
OUT_FILE="${BACKUP_DIR}/erp-billing-${STAMP}.sql.gz"

echo "[$(date -u +%FT%TZ)] Starting backup -> ${OUT_FILE}"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > "$OUT_FILE"
chmod 600 "$OUT_FILE"

echo "[$(date -u +%FT%TZ)] Pruning backups older than ${RETENTION_DAYS} days"
find "$BACKUP_DIR" -name "erp-billing-*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete
echo "[$(date -u +%FT%TZ)] Backup complete: $(du -h "$OUT_FILE" | cut -f1)"
