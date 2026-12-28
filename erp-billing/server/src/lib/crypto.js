const crypto = require('crypto');

/**
 * Generates a high-entropy ERP API key with a short human-readable prefix.
 * Only the SHA-256 hash and the display prefix are ever stored in the database.
 */
function generateApiKey(erpCode = 'erp') {
  const safeCode = String(erpCode)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8) || 'erp';
  const secret = crypto.randomBytes(24).toString('base64url');
  const rawKey = `ebk_${safeCode}_${secret}`;
  const prefix = rawKey.slice(0, Math.min(rawKey.length, 16));
  const hash = hashApiKey(rawKey);
  return { rawKey, prefix, hash };
}

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey)).digest('hex');
}

function safeEqualHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(hexA, 'hex'), Buffer.from(hexB, 'hex'));
  } catch (_) {
    return false;
  }
}

/**
 * Generates a cryptographically secure 6-digit numeric OTP string.
 */
function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return '***';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(Math.max(local.length - 3, 2), 6))}${local.slice(-1)}@${domain}`;
}

/**
 * Rejects database reference notes that look like they embed credentials.
 */
function looksLikeDbSecret(note) {
  if (!note) return false;
  const text = String(note);
  if (/postgres(?:ql)?:\/\/[^/\s:@]+:[^/\s@]+@/i.test(text)) return true;
  if (/mysql:\/\/[^/\s:@]+:[^/\s@]+@/i.test(text)) return true;
  if (/mongodb(?:\+srv)?:\/\/[^/\s:@]+:[^/\s@]+@/i.test(text)) return true;
  if (/(?:^|[\s;,&])(?:password|passwd|pwd)\s*[:=]\s*\S+/i.test(text)) return true;
  return false;
}

module.exports = {
  generateApiKey,
  hashApiKey,
  safeEqualHex,
  generateOtpCode,
  maskEmail,
  looksLikeDbSecret,
};
