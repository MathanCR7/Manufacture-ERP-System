const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const prisma = require('../../database/prisma');

const CRM_UPLOADS_ROOT = path.join(__dirname, '../../../uploads/crm');

const safePathSeg = (v, fallback = 'general') => {
  const clean = String(v || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return clean || fallback;
};

const MODULE_FOLDER_MAP = {
  lead: 'leads',
  leads: 'leads',
  contact: 'contacts',
  contacts: 'contacts',
  account: 'accounts',
  accounts: 'accounts',
  campaign: 'campaigns',
  campaigns: 'campaigns',
  customer: 'customers',
  customers: 'customers',
  task: 'tasks',
  tasks: 'tasks',
  meeting: 'meetings',
  meetings: 'meetings',
  call: 'calls',
  calls: 'calls',
  opportunity: 'opportunities',
  opportunities: 'opportunities',
  enquiry: 'enquiries',
  quotation: 'quotations',
  sample: 'samples',
  salesorder: 'orders',
  complaint: 'complaints',
};

const resolveCrmModuleFolder = (entityType) => {
  const key = String(entityType || '').toLowerCase().replace(/[^a-z]/g, '');
  return MODULE_FOLDER_MAP[key] || safePathSeg(key, 'misc');
};

/**
 * Moves a draft/temp CRM upload (e.g. /uploads/crm/leads/draft/...) into its
 * permanent running-number folder: /uploads/crm/leads/LD-2627120001/LD-2627120001-image-<ts>.<ext>.
 * Returns the final public relative URL (/uploads/crm/...).
 */
const promoteCrmUploadToRecordFolder = (rawUrl, moduleFolder, recordNo, suffix = 'image') => {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl || null;
  if (!rawUrl.startsWith('/uploads/crm/')) return rawUrl;
  const relFromCrm = rawUrl.replace(/^\/uploads\/crm\//, '').split('?')[0];
  const rootResolved = path.resolve(CRM_UPLOADS_ROOT);
  const srcAbs = path.resolve(CRM_UPLOADS_ROOT, relFromCrm);
  if (!srcAbs.startsWith(rootResolved + path.sep)) return rawUrl;
  if (!fs.existsSync(srcAbs) || !fs.statSync(srcAbs).isFile()) return rawUrl;

  const folder = resolveCrmModuleFolder(moduleFolder);
  const safeNo = safePathSeg(recordNo, 'record');
  const targetDir = path.join(CRM_UPLOADS_ROOT, folder, safeNo);
  fs.mkdirSync(targetDir, { recursive: true });

  // Already in target running-number folder
  if (path.resolve(path.dirname(srcAbs)) === path.resolve(targetDir)) {
    return rawUrl;
  }

  const ext = path.extname(srcAbs) || '.bin';
  const safeSuffix = safePathSeg(suffix, 'file');
  const newFilename = `${safeNo}-${safeSuffix}-${Date.now()}${ext}`;
  const destAbs = path.join(targetDir, newFilename);
  try {
    fs.renameSync(srcAbs, destAbs);
  } catch {
    fs.copyFileSync(srcAbs, destAbs);
    try { fs.unlinkSync(srcAbs); } catch { /* ignore cleanup warning */ }
  }
  return `/uploads/crm/${folder}/${safeNo}/${newFilename}`;
};

const escapeHtml = (v) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const formatIcsDate = (dInput) => {
  const d = dInput instanceof Date ? dInput : new Date(dInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
};

/**
 * Generates an RFC 5545 .ics calendar invite so Gmail/Outlook/Apple Mail display RSVP buttons.
 */
const buildIcsInvite = ({ uid, title, description = '', location = '', startAt, endAt, allDay = false, organizerName = 'Manufacturing ERP', organizerEmail = 'noreply@erp.leonex.net', attendees = [] }) => {
  if (!startAt) return null;
  const s = new Date(startAt);
  if (Number.isNaN(s.getTime())) return null;
  const e = endAt ? new Date(endAt) : new Date(s.getTime() + 30 * 60000);
  const esc = (str) => String(str || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Manufacturing ERP//CRM Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${esc(uid || `${Date.now()}@erp.leonex.net`)}`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    allDay ? `DTSTART;VALUE=DATE:${formatIcsDate(s).slice(0, 8)}` : `DTSTART:${formatIcsDate(s)}`,
    allDay ? `DTEND;VALUE=DATE:${formatIcsDate(new Date(e.getTime() + 86400000)).slice(0, 8)}` : `DTEND:${formatIcsDate(e)}`,
    `SUMMARY:${esc(title)}`,
    description ? `DESCRIPTION:${esc(description)}` : '',
    location ? `LOCATION:${esc(location)}` : '',
    `ORGANIZER;CN=${esc(organizerName)}:mailto:${organizerEmail}`,
    ...attendees.map((email) => `ATTENDEE;RSVP=TRUE;ROLE=REQ-PARTICIPANT:mailto:${String(email).trim()}`),
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n');
};

/**
 * Executive responsive HTML invitation email template used across CRM Meetings, Calls & Tasks.
 */
const buildCrmInviteEmailHtml = ({
  badge = 'MEETING INVITATION',
  accent = '#2563eb',
  accentDark = '#1d4ed8',
  docNo = '',
  title = '',
  subtitle = '',
  dateBadgeMonth = '',
  dateBadgeDay = '',
  rows = [],
  participants = [],
  ctaLabel = '',
  ctaUrl = '',
  secondaryLabel = '',
  secondaryUrl = '',
  notes = '',
  footerNote = 'Sent from Manufacturing ERP · CRM Module',
}) => {
  const detailRowsHtml = rows
    .filter((r) => r && r.value)
    .map(
      (r) => `
      <tr>
        <td style="padding:10px 12px;width:136px;vertical-align:top;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #f1f5f9;">${escapeHtml(r.label)}</td>
        <td style="padding:10px 12px;vertical-align:top;font-size:13.5px;color:#0f172a;font-weight:500;border-bottom:1px solid #f1f5f9;">${r.htmlValue || escapeHtml(r.value)}</td>
      </tr>`
    )
    .join('');

  const pillsHtml = participants.length
    ? `<div style="margin-top:16px;">
         <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">Invited Participants (${participants.length})</div>
         <div>${participants
           .map(
             (p) => `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border-radius:999px;background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;font-size:12px;font-weight:600;">${escapeHtml(p)}</span>`
           )
           .join('')}</div>
       </div>`
    : '';

  const ctasHtml = (ctaUrl || secondaryUrl)
    ? `<div style="margin-top:22px;text-align:center;">
         ${ctaUrl ? `<a href="${escapeHtml(ctaUrl)}" target="_blank" style="display:inline-block;padding:12px 26px;background:linear-gradient(135deg,${accent},${accentDark});color:#ffffff;text-decoration:none;font-weight:700;font-size:13.5px;border-radius:8px;box-shadow:0 4px 10px rgba(37,99,235,.22);margin:0 6px 8px;">${escapeHtml(ctaLabel || 'Open Details')}</a>` : ''}
         ${secondaryUrl ? `<a href="${escapeHtml(secondaryUrl)}" target="_blank" style="display:inline-block;padding:11px 20px;background:#f8fafc;border:1px solid #cbd5e1;color:#1e293b;text-decoration:none;font-weight:700;font-size:13px;border-radius:8px;margin:0 6px 8px;">${escapeHtml(secondaryLabel || 'View Location')}</a>` : ''}
       </div>`
    : '';

  const notesHtml = notes
    ? `<div style="margin-top:18px;padding:14px 16px;background:#f8fafc;border-left:4px solid ${accent};border-radius:6px;color:#334155;font-size:13px;line-height:1.6;">
         <div style="font-size:11px;font-weight:800;color:${accentDark};text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px;">Agenda / Notes</div>
         ${escapeHtml(notes).replace(/\r?\n/g, '<br/>')}
       </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,.08);">
    <tr>
      <td style="background:linear-gradient(135deg,${accent},${accentDark});padding:26px 28px;color:#ffffff;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td style="vertical-align:top;">
              <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.18);font-size:10px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;margin-bottom:10px;">${escapeHtml(badge)}${docNo ? ` &nbsp;·&nbsp; ${escapeHtml(docNo)}` : ''}</div>
              <h1 style="margin:0;font-size:21px;line-height:1.3;font-weight:800;color:#ffffff;">${escapeHtml(title)}</h1>
              ${subtitle ? `<p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,.88);">${escapeHtml(subtitle)}</p>` : ''}
            </td>
            ${dateBadgeDay ? `<td style="width:68px;vertical-align:top;padding-left:14px;">
              <div style="width:64px;border-radius:12px;background:#ffffff;text-align:center;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,.18);">
                <div style="background:#ef4444;color:#ffffff;font-size:10px;font-weight:800;letter-spacing:.08em;padding:4px 0;text-transform:uppercase;">${escapeHtml(dateBadgeMonth)}</div>
                <div style="color:#0f172a;font-size:24px;font-weight:900;line-height:1.4;padding:2px 0 4px;">${escapeHtml(dateBadgeDay)}</div>
              </div>
            </td>` : ''}
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 28px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
          ${detailRowsHtml}
        </table>
        ${pillsHtml}
        ${notesHtml}
        ${ctasHtml}
      </td>
    </tr>
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 28px;text-align:center;">
        <p style="margin:0;font-size:11.5px;font-weight:600;color:#475569;">${escapeHtml(footerNote)}</p>
        <p style="margin:4px 0 0;font-size:10.5px;color:#94a3b8;">A calendar invite (.ics) may be attached so you can RSVP with one click.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const sendCrmEmail = async ({ to, subject, html, text, attachments = [], documentType = 'CRM_ACTIVITY', documentNo = 'CRM' }) => {
  const nodemailer = require('nodemailer');
  const { logCommunication } = require('../../utils/communication');
  const recipients = (Array.isArray(to) ? to : String(to || '').split(','))
    .map((e) => String(e || '').trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e));
  const unique = [...new Set(recipients)];
  if (unique.length === 0) return { sent: 0, skipped: 0, logged: 0, recipients: [], status: 'NO_RECIPIENTS' };

  const smtpUser = process.env.SMTP_EMAIL;
  const smtpPass = process.env.SMTP_PASSWORD;
  if (!smtpUser || !smtpPass) {
    await logCommunication({
      documentType,
      documentNo,
      recipient: unique.join(', '),
      channel: 'EMAIL',
      status: 'LOGGED',
      subject,
      content: text || '',
      errorMessage: 'SMTP credentials not configured in environment; invite logged.',
    }).catch(() => {});
    return { sent: 0, logged: unique.length, recipients: unique, status: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: smtpUser, pass: smtpPass },
    });
    await transporter.sendMail({
      from: smtpUser,
      to: unique.join(', '),
      subject,
      text: text || '',
      html: html || undefined,
      attachments: Array.isArray(attachments) && attachments.length ? attachments : undefined,
    });
    await logCommunication({
      documentType,
      documentNo,
      recipient: unique.join(', '),
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: text || '',
    }).catch(() => {});
    return { sent: unique.length, logged: 0, recipients: unique, status: 'SENT' };
  } catch (err) {
    await logCommunication({
      documentType,
      documentNo,
      recipient: unique.join(', '),
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: text || '',
      errorMessage: err.message,
    }).catch(() => {});
    return { sent: 0, logged: unique.length, recipients: unique, status: 'FAILED', error: err.message };
  }
};

const newId = () => crypto.randomUUID();

const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const round2 = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;

const toIsoDate = (v) => {
  if (!v) return null;
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const getUserId = (req) => req?.user?.id || null;
const getUserName = (req) => req?.user?.name || req?.user?.username || req?.user?.email || req?.user?.role || 'System';
const isSalesHeadOrAdmin = (role) => ['MAIN_MASTER', 'SUPERVISOR', 'ADMIN', 'PURCHASE_ACCOUNTANT'].includes(String(role || '').toUpperCase());
const isAdminRole = (role) => ['MAIN_MASTER', 'ADMIN'].includes(String(role || '').toUpperCase());

const INDIAN_STATES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman & Nicobar', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

function stateNameFromGstin(gstin, fallback = '') {
  const clean = String(gstin || '').trim();
  if (clean.length >= 2 && INDIAN_STATES[clean.slice(0, 2)]) {
    return INDIAN_STATES[clean.slice(0, 2)];
  }
  if (fallback && INDIAN_STATES[String(fallback).trim()]) {
    return INDIAN_STATES[String(fallback).trim()];
  }
  return fallback || 'Unspecified';
}

/**
 * Computes Indian Financial Year (Apr–Mar) last-2-digit pair + 2-digit month in IST.
 * Example (Dec 2026): { fyStart: 2026, fyEnd: 2027, fyCode: '2627', mm: '12', periodStr: '262712', periodKey: 262712 }
 * Example (Jan 2027): { fyStart: 2026, fyEnd: 2027, fyCode: '2627', mm: '01', periodStr: '262701', periodKey: 262701 }
 * Example (Apr 2027): { fyStart: 2027, fyEnd: 2028, fyCode: '2728', mm: '04', periodStr: '272804', periodKey: 272804 }
 */
function getCrmPeriodParts(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  let year = safeDate.getFullYear();
  let monthNum = safeDate.getMonth() + 1;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(safeDate);
    const yPart = parts.find((p) => p.type === 'year')?.value;
    const mPart = parts.find((p) => p.type === 'month')?.value;
    if (yPart && mPart) {
      year = parseInt(yPart, 10);
      monthNum = parseInt(mPart, 10);
    }
  } catch {
    // Fallback to host clock if Intl timezone data is unavailable
  }
  const fyStart = monthNum >= 4 ? year : year - 1;
  const fyEnd = fyStart + 1;
  const fyCode = `${String(fyStart).slice(-2)}${String(fyEnd).slice(-2)}`;
  const mm = String(monthNum).padStart(2, '0');
  const periodStr = `${fyCode}${mm}`;
  const periodKey = Number(periodStr);
  return { fyStart, fyEnd, fyCode, mm, periodStr, periodKey };
}

/**
 * Formats any CRM running number as <PREFIX>-<FY><MM><SEQ>.
 * Example: formatCrmNumber('CUS', 1, 4, new Date('2026-12-23')) -> 'CUS-2627120001'
 */
function formatCrmNumber(prefix, seqNum = 1, padding = 4, dateInput = new Date()) {
  const cleanPrefix = String(prefix || 'CRM').trim().toUpperCase();
  const { periodStr } = getCrmPeriodParts(dateInput);
  const pad = Math.max(3, Math.min(8, Number(padding || 4)));
  const n = Math.max(1, Number(seqNum || 1));
  return `${cleanPrefix}-${periodStr}${String(n).padStart(pad, '0')}`;
}

/**
 * Generates the next automatic CRM document number in format <PREFIX>-<FY><MM><SEQ4>
 * (e.g. CUS-2627120001, LD-2627120001, CNT-2627120001, ACC-2627120001, OPP-2627120001).
 * Atomically increments crm_sequences inside PostgreSQL using INSERT ... ON CONFLICT DO UPDATE.
 */
async function nextCrmNumber(prefix, dateInput = new Date()) {
  const cleanPrefix = String(prefix || 'CRM').trim().toUpperCase();
  const { periodStr, periodKey } = getCrmPeriodParts(dateInput);
  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO crm_sequences (prefix, label, next_num, padding, yearly_reset, last_year, updated_at)
     VALUES ($1, $1, 2, 4, true, $2, NOW())
     ON CONFLICT (prefix) DO UPDATE SET
       next_num = CASE
         WHEN crm_sequences.yearly_reset AND crm_sequences.last_year <> $2 THEN 2
         ELSE crm_sequences.next_num + 1
       END,
       last_year = $2,
       updated_at = NOW()
     RETURNING (crm_sequences.next_num - 1) AS issued_num, crm_sequences.padding AS padding`,
    cleanPrefix,
    periodKey
  );
  const row = rows && rows[0] ? rows[0] : { issued_num: 1, padding: 4 };
  const padding = Math.max(3, Math.min(8, Number(row.padding || 4)));
  const issuedNum = Math.max(1, Number(row.issued_num || 1));
  return `${cleanPrefix}-${periodStr}${String(issuedNum).padStart(padding, '0')}`;
}

async function getSetting(key, fallback = null) {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT value_json FROM crm_settings WHERE key = $1 LIMIT 1`,
    key
  );
  return rows && rows[0] ? rows[0].value_json : fallback;
}

async function getAllSettingsMap() {
  const rows = await prisma.$queryRawUnsafe(`SELECT key, value_json, updated_by, updated_at FROM crm_settings`);
  const map = {};
  for (const r of rows || []) map[r.key] = r.value_json;
  return map;
}

async function logCrmAudit(req, entityType, entityId, action, summary, beforeJson = null, afterJson = null) {
  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO crm_audit_logs (id, entity_type, entity_id, action, summary, before_json, after_json, user_id, user_name)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)`,
      newId(),
      entityType,
      entityId || null,
      action,
      summary || null,
      beforeJson ? JSON.stringify(beforeJson) : null,
      afterJson ? JSON.stringify(afterJson) : null,
      getUserId(req),
      getUserName(req)
    );
  } catch (err) {
    console.warn('[crm.audit] warning:', err.message);
  }
}

function normAuditVal(v) {
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (typeof v.toNumber === 'function') return String(v.toNumber());
    if (typeof v.toString === 'function' && v.toString !== Object.prototype.toString) {
      return v.toString().trim();
    }
    return JSON.stringify(v);
  }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  return s;
}

function isSameAuditVal(a, b) {
  if (a === b) return true;
  if (a !== '' && b !== '' && /^-?\d+(\.\d+)?$/.test(a) && /^-?\d+(\.\d+)?$/.test(b)) {
    return Number(a) === Number(b);
  }
  return false;
}

/**
 * Compares beforeRow & afterRow column-by-column for human-friendly field labels
 * and inserts granular timeline entries in crm_audit_logs for every changed field.
 */
async function logFieldChanges(req, entityType, entityId, beforeRow, afterRow, fieldLabels = {}) {
  if (!beforeRow || !afterRow) return 0;
  const changes = [];
  for (const [col, label] of Object.entries(fieldLabels)) {
    const oldVal = normAuditVal(beforeRow[col]);
    const newVal = normAuditVal(afterRow[col]);
    if (isSameAuditVal(oldVal, newVal)) continue;
    changes.push({ col, label, from: oldVal || '—', to: newVal || '—' });
  }
  for (const ch of changes) {
    await logCrmAudit(
      req,
      entityType,
      entityId,
      'FIELD_UPDATE',
      `${ch.label} was updated from ${ch.from} to ${ch.to}`,
      { field: ch.col, label: ch.label, value: ch.from },
      { field: ch.col, label: ch.label, value: ch.to }
    );
  }
  return changes.length;
}

async function getStageProbability(stageName) {
  const key = String(stageName || '').trim().toLowerCase();
  const dealDefaults = {
    qualification: 10,
    'needs analysis': 20,
    feasibility: 25,
    'value proposition': 40,
    'quotation sent': 50,
    'identify decision makers': 60,
    'proposal/price quote': 75,
    negotiation: 75,
    'negotiation/review': 90,
    won: 100,
    'closed won': 100,
    lost: 0,
    'closed lost': 0,
    'closed lost to competition': 0,
  };
  if (Object.prototype.hasOwnProperty.call(dealDefaults, key)) {
    return dealDefaults[key];
  }
  const stages = await getSetting('stages', []);
  const found = (Array.isArray(stages) ? stages : []).find(
    (s) => String(s.key || s.label).toLowerCase() === key
  );
  if (found) return num(found.probability, 10);
  return 10;
}

async function resolveMarginApprover(marginPct) {
  const rules = await getSetting('margin_rules', [
    { minMargin: 18, maxMargin: null, approver: 'None' },
    { minMargin: 12, maxMargin: 18, approver: 'Sales head' },
    { minMargin: null, maxMargin: 12, approver: 'Director' },
  ]);
  const m = num(marginPct, 0);
  for (const r of Array.isArray(rules) ? rules : []) {
    const geMin = r.minMargin === null || r.minMargin === undefined || m >= num(r.minMargin);
    const ltMax = r.maxMargin === null || r.maxMargin === undefined || m < num(r.maxMargin);
    if (geMin && ltMax) return r.approver || 'None';
  }
  if (m >= 18) return 'None';
  if (m >= 12) return 'Sales head';
  return 'Director';
}

function safeJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function buildDateRange(from, to) {
  const start = toIsoDate(from);
  const end = toIsoDate(to);
  return { start, end };
}

function parsePeriodDays(start, end) {
  if (!start || !end) return 30;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

async function fetchLiveCustomerMap() {
  const rows = await prisma.$queryRawUnsafe(`
    SELECT c.id, c.name, c."contactPerson", c.email, c.phone, c.phone_country_code,
           c.whatsapp_number, c.whatsapp_country_code, c.address, c.delivery_address,
           c.gstin, c."creditLimit"::float AS credit_limit, c."openingBalance"::float AS opening_balance,
           c."balanceType" AS balance_type, c."customerType" AS customer_type,
           c.payment_terms_days, c.status AS erp_status, c."createdAt", c."updatedAt",
           p.customer_code, p.pan, p.payment_terms AS crm_payment_terms,
           p.crm_status, p.price_list_id, p.region, p.industry, p.owner_id,
           COALESCE(ar.total_outstanding, 0)::float AS outstanding
    FROM "Customer" c
    LEFT JOIN crm_customer_profiles p ON p.customer_id = c.id
    LEFT JOIN v_aging_receivables ar ON UPPER(TRIM(ar.party_name)) = UPPER(TRIM(c.name))
    ORDER BY c.name ASC
  `).catch(async () => {
    return prisma.$queryRawUnsafe(`
      SELECT c.id, c.name, c."contactPerson", c.email, c.phone, c.address,
             c.gstin, c."creditLimit"::float AS credit_limit, c."openingBalance"::float AS opening_balance,
             c."balanceType" AS balance_type, c."customerType" AS customer_type,
             c.status AS erp_status, c."createdAt", c."updatedAt",
             p.customer_code, p.pan, p.payment_terms AS crm_payment_terms,
             p.crm_status, p.price_list_id, p.region, p.industry, p.owner_id,
             0::float AS outstanding
      FROM "Customer" c
      LEFT JOIN crm_customer_profiles p ON p.customer_id = c.id
      ORDER BY c.name ASC
    `);
  });
  const map = new Map();
  for (const r of rows || []) {
    const creditLimit = num(r.credit_limit, 0);
    const outstanding = num(r.outstanding, 0);
    map.set(r.id, {
      ...r,
      credit_limit: creditLimit,
      outstanding,
      available_credit: round2(creditLimit - outstanding),
      effective_status: r.crm_status || (String(r.erp_status || 'ACTIVE').toUpperCase() === 'ACTIVE' ? 'Active' : 'Inactive'),
      state: r.region || stateNameFromGstin(r.gstin),
    });
  }
  return map;
}

module.exports = {
  newId,
  num,
  round2,
  toIsoDate,
  getUserId,
  getUserName,
  isSalesHeadOrAdmin,
  isAdminRole,
  INDIAN_STATES,
  stateNameFromGstin,
  getCrmPeriodParts,
  formatCrmNumber,
  nextCrmNumber,
  getSetting,
  getAllSettingsMap,
  logCrmAudit,
  logFieldChanges,
  getStageProbability,
  resolveMarginApprover,
  safeJsonArray,
  buildDateRange,
  parsePeriodDays,
  fetchLiveCustomerMap,
  escapeHtml,
  buildIcsInvite,
  buildCrmInviteEmailHtml,
  sendCrmEmail,
  CRM_UPLOADS_ROOT,
  safePathSeg,
  resolveCrmModuleFolder,
  promoteCrmUploadToRecordFolder,
};
