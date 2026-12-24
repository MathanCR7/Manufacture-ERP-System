const nodemailer = require('nodemailer');
const logger = require('./logger');

const COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes per eventType+IP
const ADMIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_FAIL_THRESHOLD = 3;

const alertCooldowns = new Map();
const adminFailBuckets = new Map();
let cachedMainMasterIds = { at: 0, identifiers: new Set() };

function escapeHtml(val = '') {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pruneMap(map, ttlMs, now) {
  if (map.size < 200) return;
  for (const [k, v] of map.entries()) {
    const ts = typeof v === 'number' ? v : v.windowStart;
    if (now - ts > ttlMs) map.delete(k);
  }
}

function getTransporter() {
  if (!process.env.SMTP_EMAIL || !process.env.SMTP_PASSWORD) return null;
  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.SMTP_EMAIL,
      pass: process.env.SMTP_PASSWORD,
    },
  });
}

async function resolveRecipients() {
  const override = String(process.env.SECURITY_ALERT_EMAIL || '').trim();
  if (override) {
    return override
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s.includes('@'));
  }

  try {
    const prisma = require('../database/prisma');
    const admins = await prisma.user.findMany({
      where: { role: 'MAIN_MASTER', isActive: true },
      select: { email: true },
    });
    return [...new Set(admins.map((u) => String(u.email || '').trim()).filter((e) => e.includes('@')))];
  } catch (err) {
    logger.warn(`Security alert recipient lookup failed: ${err.message}`, {}, 'security');
    return [];
  }
}

async function sendSecurityEmail({ subject, eventType, message, details }) {
  const recipients = await resolveRecipients();
  if (!recipients.length) {
    logger.warn(`Security alert email skipped (no recipient emails): ${eventType}`, {}, 'security');
    return false;
  }

  const transporter = getTransporter();
  if (!transporter) {
    logger.warn(`Security alert email skipped (SMTP not configured): ${eventType}`, {}, 'security');
    return false;
  }

  const rows = Object.entries(details || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px;border:1px solid #e2e8f0;font-weight:600;color:#334155;">${escapeHtml(k)}</td>` +
        `<td style="padding:6px 12px;border:1px solid #e2e8f0;color:#0f172a;font-family:monospace;">${escapeHtml(v)}</td></tr>`
    )
    .join('');

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #fecaca;border-radius:12px;overflow:hidden;">
      <div style="background:#dc2626;color:#fff;padding:16px 20px;">
        <h2 style="margin:0;font-size:18px;">ERP Security Alert — ${escapeHtml(eventType)}</h2>
      </div>
      <div style="padding:20px;background:#fff;">
        <p style="margin:0 0 14px;color:#0f172a;font-size:14px;line-height:1.5;">${escapeHtml(message)}</p>
        <table style="border-collapse:collapse;width:100%;font-size:13px;">${rows}</table>
        <p style="margin:16px 0 0;color:#64748b;font-size:12px;">
          Review full logs at <a href="https://erp.leonex.net/admin/system-logs?folder=security" style="color:#4f46e5;">System Log Report (security)</a>.
          Passwords are never recorded or emailed. Next identical alert from this IP is muted for 15 minutes.
        </p>
      </div>
    </div>`;

  await transporter.sendMail({
    from: `"ERP Security" <${process.env.SMTP_EMAIL}>`,
    to: recipients.join(', '),
    subject,
    text: `${message}\n\n${Object.entries(details || {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k}: ${v}`)
      .join('\n')}\n\nLogs: https://erp.leonex.net/admin/system-logs?folder=security`,
    html,
  });

  logger.info(`Security alert email sent (${eventType}) to ${recipients.length} recipient(s)`, {
    eventType,
    recipients,
  }, 'security');
  return true;
}

function buildSummaryMessage({ eventType, ip, attemptedIdentifier, path }) {
  if (eventType === 'BRUTE_FORCE_LIMIT_HIT') {
    return `Brute-force attack blocked (429) from IP ${ip}${attemptedIdentifier ? ` targeting "${attemptedIdentifier}"` : ''} on ${path}.`;
  }
  if (eventType === 'PATH_TRAVERSAL_BLOCKED') {
    return `Path traversal attack blocked from IP ${ip} on ${path}.`;
  }
  if (eventType === 'ADMIN_FAILED_LOGINS') {
    return `Repeated failed login attempts targeting MAIN_MASTER account "${attemptedIdentifier || 'admin'}" from IP ${ip}.`;
  }
  return `Security alert (${eventType}) from IP ${ip} on ${path || 'ERP'}.`;
}

async function notifySecurityEvent({ eventType, ip = 'unknown', attemptedIdentifier, path = '', userAgent, scope, count }) {
  const now = Date.now();
  pruneMap(alertCooldowns, COOLDOWN_MS, now);

  const safeIp = String(ip || 'unknown').split(',')[0].trim() || 'unknown';
  const safeId = attemptedIdentifier ? String(attemptedIdentifier).trim().replace(/[\r\n]+/g, ' ').slice(0, 120) : undefined;
  const safePath = String(path || '').replace(/[\r\n]+/g, ' ').slice(0, 200);
  const cooldownKey = `${eventType}:${safeIp}`;

  const lastSent = alertCooldowns.get(cooldownKey);
  if (lastSent && now - lastSent < COOLDOWN_MS) {
    return { skipped: true, reason: 'cooldown' };
  }
  alertCooldowns.set(cooldownKey, now);

  const message = buildSummaryMessage({ eventType, ip: safeIp, attemptedIdentifier: safeId, path: safePath });
  const details = {
    Event: eventType,
    Time_IST: logger.getIstTimestamp ? logger.getIstTimestamp() : new Date().toISOString(),
    IP: safeIp,
    Path: safePath,
    Attempted_User: safeId || undefined,
    Scope: scope || undefined,
    Failed_Count: count || undefined,
    Browser: userAgent ? String(userAgent).slice(0, 140) : undefined,
  };

  // 1. In-app SSE Notification Bell + DB persistence (MAIN_MASTER only)
  let notifiedInApp = false;
  try {
    const notificationService = require('../modules/notifications/notifications.service');
    await notificationService.createNotification({
      type: 'SECURITY_ALERT',
      recipient_roles: ['MAIN_MASTER'],
      sender_role: 'SYSTEM',
      sender_id: 'system',
      reference_type: 'SECURITY',
      reference_id: safeIp,
      message,
      metadata: {
        eventType,
        ip: safeIp,
        path: safePath,
        attemptedIdentifier: safeId,
        scope,
        count,
      },
    });
    notifiedInApp = true;
  } catch (err) {
    logger.warn(`Security in-app notification failed: ${err.message}`, { eventType, ip: safeIp }, 'security');
  }

  // 2. Email alert (never throws / never blocks request)
  let emailed = false;
  try {
    emailed = await sendSecurityEmail({
      subject: `[ERP SECURITY ALERT] ${eventType} from ${safeIp}`,
      eventType,
      message,
      details,
    });
  } catch (err) {
    logger.warn(`Security alert email failed: ${err.message}`, { eventType, ip: safeIp }, 'security');
  }

  return { skipped: false, notifiedInApp, emailed };
}

async function getMainMasterIdentifiers() {
  const now = Date.now();
  if (now - cachedMainMasterIds.at < 5 * 60 * 1000 && cachedMainMasterIds.identifiers.size > 0) {
    return cachedMainMasterIds.identifiers;
  }
  try {
    const prisma = require('../database/prisma');
    const admins = await prisma.user.findMany({
      where: { role: 'MAIN_MASTER', isActive: true },
      select: { email: true, username: true },
    });
    const set = new Set();
    for (const a of admins) {
      if (a.email) set.add(String(a.email).trim().toLowerCase());
      if (a.username) set.add(String(a.username).trim().toLowerCase());
    }
    cachedMainMasterIds = { at: now, identifiers: set };
    return set;
  } catch (_) {
    return cachedMainMasterIds.identifiers;
  }
}

async function recordFailedLogin({ identifier, ip, path, userAgent }) {
  try {
    const cleanId = String(identifier || '').trim().toLowerCase();
    if (!cleanId) return;
    const adminIds = await getMainMasterIdentifiers();
    if (!adminIds.has(cleanId)) return;

    const now = Date.now();
    pruneMap(adminFailBuckets, ADMIN_FAIL_WINDOW_MS, now);

    const safeIp = String(ip || 'unknown').split(',')[0].trim() || 'unknown';
    const key = `${safeIp}:${cleanId}`;
    const existing = adminFailBuckets.get(key);
    const bucket = !existing || now - existing.windowStart > ADMIN_FAIL_WINDOW_MS
      ? { count: 0, windowStart: now }
      : existing;
    bucket.count += 1;
    adminFailBuckets.set(key, bucket);

    if (bucket.count >= ADMIN_FAIL_THRESHOLD) {
      await notifySecurityEvent({
        eventType: 'ADMIN_FAILED_LOGINS',
        ip: safeIp,
        attemptedIdentifier: identifier,
        path,
        userAgent,
        count: bucket.count,
      });
    }
  } catch (_) {}
}

function __resetForTest() {
  alertCooldowns.clear();
  adminFailBuckets.clear();
  cachedMainMasterIds = { at: 0, identifiers: new Set() };
}

module.exports = {
  notifySecurityEvent,
  recordFailedLogin,
  resolveRecipients,
  __resetForTest,
};
