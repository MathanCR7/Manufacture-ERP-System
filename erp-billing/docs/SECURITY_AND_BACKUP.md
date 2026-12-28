# Database Backups & Security Checklist

## Database Backups
1. Manual compressed backup:
   ```bash
   pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > billing-$(date -u +%F).sql.gz
   ```
2. Automated daily backup script (with 30-day retention):
   ```bash
   chmod +x /opt/erp-billing/deploy/backup.sh
   crontab -e
   # Daily at 02:30 UTC
   30 2 * * * set -a && . /opt/erp-billing/server/.env && set +a && BACKUP_DIR=/var/backups/erp-billing /opt/erp-billing/deploy/backup.sh >> /var/log/erp-billing-backup.log 2>&1
   ```
3. Copy backups off-site (encrypted S3 / Backblaze B2 / remote host) and **test a restore quarterly**:
   ```bash
   createdb erp_billing_restore_test
   gunzip -c billing-2026-12-28.sql.gz | psql "postgresql://.../erp_billing_restore_test"
   ```

## Security Checklist
- [ ] `server/.env` is excluded by `.gitignore` and has restrictive permissions (`chmod 600 server/.env`).
- [ ] `JWT_SECRET` is a unique random 48+ byte hex string.
- [ ] `ADMIN1_PASSWORD` and `ADMIN2_PASSWORD` are strong, unique, and stored only as bcrypt hashes (cost 12).
- [ ] `NODE_ENV=production` and `COOKIE_SECURE=true` behind HTTPS (Certbot / TLS 1.2+).
- [ ] `SMTP_PASS` is a dedicated Gmail **App Password** (not your primary Google password) with 2-Step Verification enabled.
- [ ] PostgreSQL port (`5432`/`5433`) is bound to `127.0.0.1` / private network only — never exposed publicly.
- [ ] Each ERP uses its own unique `x-api-key` (SHA-256 hashed in DB, rotated promptly if exposed).
- [ ] ERP hosting `dbRefNote` fields contain **no passwords or credentialed URLs** (enforced both in UI and API validation).
- [ ] Review Audit Logs periodically for `AUTH_LOGIN_FAILED`, `AUTH_OTP_FAILED`, `ERP_API_KEY_ROTATED`, and `INVOICE_VOIDED`.
- [ ] Keep Node, OS, Nginx, and npm dependencies updated (`npm audit`).
- [ ] Do not enable `AUTO_INVOICE=true` until all customer billing cycles, user counts, and role prices are double-checked.
- [ ] Verify invoice statutory/GST tax invoice compliance (HSN/SAC, CGST/SGST/IGST split) with your accountant.
