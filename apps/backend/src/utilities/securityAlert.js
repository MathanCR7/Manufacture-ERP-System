const crypto = require('crypto');
const os = require('os');
const nodemailer = require('nodemailer');
const logger = require('./logger');

const COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes per eventType+IP
const ADMIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const ADMIN_FAIL_THRESHOLD = 3;
const ERP_BASE_URL = String(process.env.ERP_PUBLIC_URL || 'https://erp.leonex.net').replace(/\/+$/, '');
const SECURITY_LOGS_URL = `${ERP_BASE_URL}/admin/system-logs?folder=security`;

const alertCooldowns = new Map();
const adminFailBuckets = new Map();
let cachedMainMasterIds = { at: 0, identifiers: new Set() };

const EVENT_PROFILES = {
  BRUTE_FORCE_LIMIT_HIT: {
    severity: 'CRITICAL',
    actionBadge: 'BLOCKED (HTTP 429)',
    title: 'Brute-Force Login Attack Blocked',
    bannerColor: '#b91c1c',
    badgeBg: '#fee2e2',
    badgeText: '#991b1b',
    steps: [
      'Open System Log Report (security folder) and verify whether the source IP belongs to your office or factory.',
      'If the IP is unknown, consider blocking it permanently at the server firewall (iptables) or Nginx.',
      'If the targeted username belongs to a real employee, confirm they did not forget their password and advise a strong password.',
      'No action is needed for verified coworkers sharing the same office IP — successful logins are unaffected.',
    ],
  },
  PATH_TRAVERSAL_BLOCKED: {
    severity: 'CRITICAL',
    actionBadge: 'BLOCKED (HTTP 403 / 400)',
    title: 'Path Traversal Exploit Attempt Blocked',
    bannerColor: '#991b1b',
    badgeBg: '#fee2e2',
    badgeText: '#7f1d1d',
    steps: [
      'Inspect the targeted path in System Log Report to see what file the attacker attempted to access.',
      'The server blocked the request before reading any file outside uploads/.',
      'If repeated attempts come from the same IP, block it in Nginx or iptables.',
      'Confirm production .env and server credentials remain secure.',
    ],
  },
  ADMIN_FAILED_LOGINS: {
    severity: 'HIGH',
    actionBadge: 'MONITORED (3+ FAILED)',
    title: 'Repeated Failed MAIN_MASTER Login Attempts',
    bannerColor: '#dc2626',
    badgeBg: '#ffedd5',
    badgeText: '#9a3412',
    steps: [
      'Check if an authorized Master Admin mistyped their password or if the IP is unfamiliar.',
      'Verify the targeted username/email and browser user-agent shown below.',
      'At 10 failed attempts from the same IP + username, login will automatically lock for 15 minutes (HTTP 429).',
      'If this attempt was unauthorized, rotate the MAIN_MASTER password immediately.',
    ],
  },
  SECURITY_ALERT_TEST: {
    severity: 'TEST',
    actionBadge: 'TEST VERIFICATION',
    title: 'ERP Security Alert System — Test Email',
    bannerColor: '#b91c1c',
    badgeBg: '#fee2e2',
    badgeText: '#991b1b',
    steps: [
      'No real attack occurred — this is a verification test triggered to confirm email delivery.',
      'Primary recipient mathansethupathy@gmail.com is configured FIRST in SECURITY_ALERT_EMAIL.',
      'Real attacks (429 brute-force lockouts, /uploads traversal attempts, and 3+ failed MAIN_MASTER logins) will arrive in this exact format.',
      'Use the Mute/Unmute icon in the ERP Notification Bell to control the single in-app alert chime.',
    ],
  },
};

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

function sanitizeHeaderName(name = '') {
  return String(name || '')
    .replace(/["\r\n<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

async function getCompanyBranding() {
  try {
    const { getTaxSettingsData } = require('../modules/setup/tax.controller');
    const settings = await getTaxSettingsData();
    const companyName = sanitizeHeaderName(settings?.companyName) || 'Manufacturing ERP';
    const companyEmail = String(settings?.email || '').trim();
    return {
      companyName,
      companyEmail: companyEmail.includes('@') ? companyEmail : '',
    };
  } catch (err) {
    logger.warn(`Failed to load company branding from tax settings: ${err.message}`, {}, 'security');
    return { companyName: 'Manufacturing ERP', companyEmail: '' };
  }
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

function buildSecurityEmailHtml({ eventType, message, details, recipients, alertId, isTest = false, companyName = 'Manufacturing ERP' }) {
  const safeBrand = sanitizeHeaderName(companyName) || 'Manufacturing ERP';
  const profile = EVENT_PROFILES[eventType] || {
    severity: 'HIGH',
    actionBadge: 'ALERT TRIGGERED',
    title: `Security Alert — ${eventType}`,
    bannerColor: '#b91c1c',
    badgeBg: '#fee2e2',
    badgeText: '#991b1b',
    steps: [
      'Review the event details below and open System Log Report to inspect surrounding requests.',
      'Block suspicious external IPs at the firewall or Nginx if needed.',
    ],
  };
  const resolvedTitle = eventType === 'SECURITY_ALERT_TEST'
    ? `${safeBrand} — Security Alert Test Email`
    : profile.title;

  const detailEntries = Object.entries(details || {}).filter(
    ([, v]) => v !== undefined && v !== null && v !== ''
  );

  const detailRowsHtml = detailEntries
    .map(([label, value], idx) => {
      const bg = idx % 2 === 0 ? '#ffffff' : '#fef2f2';
      const isMono = /IP|Path|Alert_ID|Request_ID|UTC|User|Browser/i.test(label);
      return `
        <tr>
          <td class="detail-label" style="width:36%;padding:10px 14px;background:${bg};border-bottom:1px solid #fecaca;color:#7f1d1d;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;vertical-align:top;">
            ${escapeHtml(label.replace(/_/g, ' '))}
          </td>
          <td class="detail-value" style="width:64%;padding:10px 14px;background:${bg};border-bottom:1px solid #fecaca;color:#0f172a;font-size:13px;font-weight:600;vertical-align:top;word-break:break-word;overflow-wrap:anywhere;${isMono ? 'font-family:Consolas,Menlo,Monaco,monospace;' : ''}">
            ${escapeHtml(value)}
          </td>
        </tr>`;
    })
    .join('');

  const stepsHtml = profile.steps
    .map(
      (step, i) => `
        <tr>
          <td style="padding:5px 8px 5px 0;vertical-align:top;width:24px;">
            <span style="display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:999px;background:#dc2626;color:#ffffff;font-size:11px;font-weight:700;">${i + 1}</span>
          </td>
          <td style="padding:5px 0;color:#450a0a;font-size:13px;line-height:1.5;">${escapeHtml(step)}</td>
        </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${escapeHtml(resolvedTitle)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .outer-pad { padding: 12px 8px !important; }
      .email-card { width: 100% !important; border-radius: 10px !important; }
      .hero-pad { padding: 20px 16px !important; }
      .body-pad { padding: 18px 16px !important; }
      .hero-title { font-size: 19px !important; line-height: 1.3 !important; }
      .stat-cell { display: block !important; width: 100% !important; padding: 6px 0 !important; border-right: none !important; border-bottom: 1px solid #fecaca !important; }
      .stat-cell:last-child { border-bottom: none !important; }
      .detail-label, .detail-value { display: block !important; width: 100% !important; box-sizing: border-box !important; }
      .detail-label { padding: 8px 12px 2px !important; border-bottom: none !important; }
      .detail-value { padding: 0 12px 10px !important; }
      .cta-btn { display: block !important; width: 100% !important; text-align: center !important; box-sizing: border-box !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#fef2f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;-webkit-text-size-adjust:100%;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#fef2f2;">
    <tr>
      <td class="outer-pad" align="center" style="padding:28px 14px;">
        <table role="presentation" class="email-card" width="620" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background:#ffffff;border:2px solid #dc2626;border-radius:14px;overflow:hidden;box-shadow:0 10px 28px rgba(185,28,28,0.14);">

          <!-- Top Red Alert Header -->
          <tr>
            <td class="hero-pad" style="background-color:${profile.bannerColor};background-image:linear-gradient(135deg,#7f1d1d 0%,#dc2626 100%);padding:24px 26px;color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td>
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#ffffff;color:#991b1b;font-size:11px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;">
                      &#9888; ${escapeHtml(profile.severity)}
                    </span>
                    <span style="display:inline-block;margin-left:6px;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,0.2);color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;">
                      ${escapeHtml(profile.actionBadge)}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:12px;">
                    <h1 class="hero-title" style="margin:0;font-size:22px;font-weight:800;line-height:1.25;color:#ffffff;">
                      ${escapeHtml(resolvedTitle)}
                    </h1>
                    <p style="margin:6px 0 0;font-size:12px;color:#fee2e2;letter-spacing:0.3px;">
                      ${escapeHtml(safeBrand)} &bull; Security Shield &bull; ${escapeHtml(ERP_BASE_URL)} &bull; Ref: ${escapeHtml(alertId)}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Status Banner Strip -->
          <tr>
            <td style="background:${profile.badgeBg};padding:12px 26px;border-bottom:1px solid #fecaca;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td class="stat-cell" style="width:33.3%;padding-right:10px;border-right:1px solid #fca5a5;">
                    <div style="font-size:10px;font-weight:700;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;">Source IP</div>
                    <div style="font-size:14px;font-weight:800;color:#7f1d1d;font-family:Consolas,Menlo,monospace;word-break:break-all;">${escapeHtml(details.Source_IP || 'N/A')}</div>
                  </td>
                  <td class="stat-cell" style="width:33.3%;padding:0 10px;border-right:1px solid #fca5a5;">
                    <div style="font-size:10px;font-weight:700;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;">Status</div>
                    <div style="font-size:13px;font-weight:800;color:${profile.badgeText};">${escapeHtml(profile.actionBadge)}</div>
                  </td>
                  <td class="stat-cell" style="width:33.3%;padding-left:10px;">
                    <div style="font-size:10px;font-weight:700;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;">Time (IST)</div>
                    <div style="font-size:12px;font-weight:700;color:#7f1d1d;">${escapeHtml(details.Time_IST || 'N/A')}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="body-pad" style="padding:22px 26px;">
              <!-- Summary Box -->
              <div style="padding:14px 16px;background:#fef2f2;border-left:4px solid #dc2626;border-radius:6px;margin-bottom:20px;">
                <div style="font-size:11px;font-weight:800;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">
                  ${isTest ? 'Verification Notice' : 'Incident Summary'}
                </div>
                <p style="margin:0;font-size:14px;line-height:1.55;color:#1e293b;font-weight:600;word-break:break-word;">
                  ${escapeHtml(message)}
                </p>
              </div>

              <!-- Full Details Table -->
              <div style="font-size:12px;font-weight:800;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">
                Full Incident &amp; Forensic Details
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;border:1px solid #fecaca;border-radius:8px;overflow:hidden;margin-bottom:22px;">
                ${detailRowsHtml}
              </table>

              <!-- Recommended Actions -->
              <div style="padding:14px 16px;background:#fff5f5;border:1px solid #fecaca;border-radius:10px;margin-bottom:22px;">
                <div style="font-size:12px;font-weight:800;color:#991b1b;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">
                  Recommended Actions
                </div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                  ${stepsHtml}
                </table>
              </div>

              <!-- Primary CTA -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center" style="padding:4px 0 8px;">
                    <a href="${SECURITY_LOGS_URL}" class="cta-btn" style="display:inline-block;padding:13px 26px;background-color:#dc2626;color:#ffffff;font-size:14px;font-weight:800;text-decoration:none;border-radius:8px;letter-spacing:0.2px;">
                      Open Security Logs Dashboard &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Security Footer -->
          <tr>
            <td style="background:#fef2f2;padding:16px 26px;border-top:1px solid #fecaca;color:#7f1d1d;font-size:11.5px;line-height:1.55;">
              <p style="margin:0 0 6px;">
                <strong>&#128274; Privacy &amp; Safety:</strong> Passwords and secret tokens are <strong>never</strong> logged or sent by email.
              </p>
              <p style="margin:0 0 6px;">
                <strong>Recipients:</strong> ${escapeHtml((recipients || []).join(', '))}
              </p>
              <p style="margin:0;color:#991b1b;">
                Alert cooldown: 15 minutes per Event Type + IP &bull; Automated alert from ${escapeHtml(safeBrand)} Security Shield.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendSecurityEmail({ subject, eventType, message, details, isTest = false }) {
  const recipients = await resolveRecipients();
  if (!recipients.length) {
    logger.warn(`Security alert email skipped (no recipient emails): ${eventType}`, {}, 'security');
    return { sent: false, recipients: [] };
  }

  const transporter = getTransporter();
  if (!transporter) {
    logger.warn(`Security alert email skipped (SMTP not configured): ${eventType}`, {}, 'security');
    return { sent: false, recipients };
  }

  const { companyName, companyEmail } = await getCompanyBranding();
  const alertId = details.Alert_ID || `SEC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const enrichedDetails = { Alert_ID: alertId, Company: companyName, ...details };
  const resolvedSubject = subject || (
    isTest
      ? `[TEST] ${companyName} Security Alert: System Verification`
      : `[${EVENT_PROFILES[eventType]?.severity || 'HIGH'}] ${companyName} Security Alert: ${eventType} from ${details.Source_IP || 'unknown'}`
  );
  const html = buildSecurityEmailHtml({
    eventType,
    message,
    details: enrichedDetails,
    recipients,
    alertId,
    isTest,
    companyName,
  });

  const text = [
    `${companyName} — ${resolvedSubject}`,
    '',
    message,
    '',
    ...Object.entries(enrichedDetails)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`),
    '',
    `Security Logs: ${SECURITY_LOGS_URL}`,
    'Passwords are never logged or sent by email.',
    `Recipients: ${recipients.join(', ')}`,
  ].join('\n');

  const mailOptions = {
    from: `"${companyName}" <${process.env.SMTP_EMAIL}>`,
    to: recipients.join(', '),
    subject: resolvedSubject,
    text,
    html,
  };
  if (companyEmail) mailOptions.replyTo = companyEmail;

  const info = await transporter.sendMail(mailOptions);

  logger.info(`Security alert email sent (${eventType}) to ${recipients.length} recipient(s)`, {
    eventType,
    companyName,
    recipients,
    alertId,
    messageId: info?.messageId,
  }, 'security');

  return { sent: true, companyName, recipients, alertId, messageId: info?.messageId, accepted: info?.accepted || [] };
}

function buildSummaryMessage({ eventType, ip, attemptedIdentifier, path }) {
  if (eventType === 'BRUTE_FORCE_LIMIT_HIT') {
    return `Brute-force attack blocked (HTTP 429) from IP ${ip}${attemptedIdentifier ? ` targeting "${attemptedIdentifier}"` : ''} on ${path}.`;
  }
  if (eventType === 'PATH_TRAVERSAL_BLOCKED') {
    return `Path traversal exploit attempt blocked from IP ${ip} targeting ${path}.`;
  }
  if (eventType === 'ADMIN_FAILED_LOGINS') {
    return `Repeated failed login attempts targeting MAIN_MASTER account "${attemptedIdentifier || 'admin'}" from IP ${ip}.`;
  }
  return `Security alert (${eventType}) from IP ${ip} on ${path || 'ERP'}.`;
}

async function notifySecurityEvent({ eventType, ip = 'unknown', attemptedIdentifier, path = '', userAgent, scope, count, requestId }) {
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

  const alertId = `SEC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const profile = EVENT_PROFILES[eventType] || { severity: 'HIGH', actionBadge: 'ALERT TRIGGERED' };
  const message = buildSummaryMessage({ eventType, ip: safeIp, attemptedIdentifier: safeId, path: safePath });
  const nowDate = new Date();
  const details = {
    Alert_ID: alertId,
    Event_Type: eventType,
    Severity: profile.severity,
    Action_Taken: profile.actionBadge,
    Source_IP: safeIp,
    Target_Path: safePath || 'N/A',
    Attempted_User: safeId || 'Not supplied',
    Detection_Scope: scope || 'security-monitor',
    Failed_Attempts: count !== undefined ? String(count) : undefined,
    Request_ID: requestId || undefined,
    User_Agent: userAgent ? String(userAgent).slice(0, 180) : 'Unknown',
    Time_IST: logger.getIstTimestamp ? logger.getIstTimestamp(nowDate) : nowDate.toISOString(),
    Time_UTC: nowDate.toISOString(),
    Server_Host: `${ERP_BASE_URL} (${os.hostname()})`,
    Alert_Cooldown: '15 minutes per Event Type + IP',
  };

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
        alertId,
        eventType,
        severity: profile.severity,
        actionTaken: profile.actionBadge,
        ip: safeIp,
        path: safePath,
        attemptedIdentifier: safeId,
        scope,
        count,
        requestId,
      },
    });
    notifiedInApp = true;
  } catch (err) {
    logger.warn(`Security in-app notification failed: ${err.message}`, { eventType, ip: safeIp }, 'security');
  }

  let emailed = false;
  try {
    const mailRes = await sendSecurityEmail({
      eventType,
      message,
      details,
    });
    emailed = Boolean(mailRes.sent);
  } catch (err) {
    logger.warn(`Security alert email failed: ${err.message}`, { eventType, ip: safeIp }, 'security');
  }

  return { skipped: false, alertId, notifiedInApp, emailed };
}

async function sendTestSecurityEmail() {
  const nowDate = new Date();
  const alertId = `TEST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const details = {
    Alert_ID: alertId,
    Event_Type: 'SECURITY_ALERT_TEST',
    Severity: 'TEST',
    Action_Taken: 'TEST VERIFICATION (No Real Attack)',
    Source_IP: '127.0.0.1 (Server Self-Test)',
    Target_Path: '/api/auth/login (Simulated)',
    Attempted_User: 'test_verification@erp.local',
    Detection_Scope: 'production-email-test',
    Failed_Attempts: '0 (Verification Only)',
    User_Agent: 'ERP Security Shield Self-Test',
    Time_IST: logger.getIstTimestamp ? logger.getIstTimestamp(nowDate) : nowDate.toISOString(),
    Time_UTC: nowDate.toISOString(),
    Server_Host: `${ERP_BASE_URL} (${os.hostname()})`,
    Alert_Cooldown: '15 minutes per Event Type + IP',
  };

  return sendSecurityEmail({
    eventType: 'SECURITY_ALERT_TEST',
    message: 'This is a live test alert confirming that your red-coded, mobile-responsive security alert email system is active and dynamically using your Company Name from /setup/tax.',
    details,
    isTest: true,
  });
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

async function recordFailedLogin({ identifier, ip, path, userAgent, requestId }) {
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
        scope: 'admin-login-monitor',
        count: bucket.count,
        requestId,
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
  getCompanyBranding,
  sendTestSecurityEmail,
  buildSecurityEmailHtml,
  __resetForTest,
};
