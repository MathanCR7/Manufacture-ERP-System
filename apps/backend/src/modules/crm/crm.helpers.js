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

const buildGoogleCalendarUrl = ({ title = '', startAt, endAt, allDay = false, location = '', details = '' }) => {
  if (!startAt) return '';
  const s = new Date(startAt);
  if (Number.isNaN(s.getTime())) return '';
  const e = endAt ? new Date(endAt) : new Date(s.getTime() + 30 * 60000);
  const dates = allDay
    ? `${formatIcsDate(s).slice(0, 8)}/${formatIcsDate(new Date(e.getTime() + 86400000)).slice(0, 8)}`
    : `${formatIcsDate(s)}/${formatIcsDate(e)}`;
  const qs = new URLSearchParams({
    action: 'TEMPLATE',
    text: String(title || 'CRM Event'),
    dates,
    details: String(details || ''),
    location: String(location || ''),
    ctz: 'Asia/Kolkata',
  });
  return `https://calendar.google.com/calendar/render?${qs.toString()}`;
};

const getParticipantInitials = (label) => {
  const parts = String(label || 'U').replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

/**
 * Executive responsive HTML invitation email template used across CRM Meetings, Calls & Tasks.
 * Optimized for Gmail, Outlook, Apple Mail & mobile screens (320px–640px).
 */
const buildCrmInviteEmailHtml = ({
  badge = 'MEETING INVITATION',
  statusText = '',
  statusBg = 'rgba(255,255,255,.22)',
  accent = '#2563eb',
  accentDark = '#1e3a8a',
  accentSoft = '#eff6ff',
  accentBorder = '#bfdbfe',
  docNo = '',
  title = '',
  subtitle = '',
  dateBadgeMonth = '',
  dateBadgeDay = '',
  dateBadgeWeekday = '',
  highlights = [],
  rows = [],
  participants = [],
  ctaLabel = '',
  ctaUrl = '',
  calendarUrl = '',
  secondaryLabel = '',
  secondaryUrl = '',
  notesLabel = 'Agenda / Notes',
  notes = '',
  portalUrl = 'https://erp.leonex.net',
  footerNote = 'Sent from Manufacturing ERP · CRM Module',
  footerMeta = '',
}) => {
  const highlightsHtml = highlights.length
    ? `<tr>
         <td style="padding:18px 24px 0;" class="pad-x">
           <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:6px 0;margin:0 -6px;">
             <tr>
               ${highlights
                 .filter((h) => h && h.value)
                 .slice(0, 3)
                 .map(
                   (h) => `<td class="kpi-cell" width="${Math.floor(100 / Math.min(3, highlights.filter((x) => x && x.value).length))}%" style="background:${accentSoft};border:1px solid ${accentBorder};border-radius:12px;padding:11px 12px;vertical-align:top;">
                     <div style="font-size:10px;font-weight:800;letter-spacing:.06em;color:${accentDark};text-transform:uppercase;">${escapeHtml(h.label)}</div>
                     <div style="margin-top:4px;font-size:13px;font-weight:800;color:#0f172a;line-height:1.3;">${escapeHtml(h.value)}</div>
                     ${h.sub ? `<div style="margin-top:2px;font-size:10.5px;color:#64748b;">${escapeHtml(h.sub)}</div>` : ''}
                   </td>`
                 )
                 .join('')}
             </tr>
           </table>
         </td>
       </tr>`
    : '';

  const detailRowsHtml = rows
    .filter((r) => r && (r.value || r.htmlValue))
    .map(
      (r, idx, arr) => {
        const isLast = idx === arr.length - 1;
        const borderCss = isLast ? '' : 'border-bottom:1px solid #eef2f6;';
        return `
      <tr>
        <td class="detail-label" style="padding:10px 14px;width:148px;vertical-align:top;font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.04em;background:#f8fafc;${borderCss}">${escapeHtml(r.label)}</td>
        <td class="detail-val" style="padding:10px 14px;vertical-align:top;font-size:13px;color:#0f172a;font-weight:600;line-height:1.45;word-break:break-word;${borderCss}">${r.htmlValue || escapeHtml(r.value)}</td>
      </tr>`;
      }
    )
    .join('');

  const pillsHtml = participants.length
    ? `<div style="margin-top:18px;">
         <div style="font-size:10.5px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">Invited Participants (${participants.length})</div>
         <div style="font-size:0;">${participants
           .map((p) => {
             const raw = typeof p === 'string' ? { label: p } : p;
             const display = raw.label || [raw.name, raw.email].filter(Boolean).join(' · ');
             const initials = getParticipantInitials(raw.name || raw.label || raw.email);
             return `<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 10px 4px 5px;border-radius:999px;background:#ffffff;border:1px solid #cbd5e1;color:#1e293b;font-size:11.5px;font-weight:600;vertical-align:middle;"><span style="display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:999px;background:${accent};color:#ffffff;font-size:9.5px;font-weight:800;margin-right:6px;vertical-align:middle;">${escapeHtml(initials)}</span><span style="vertical-align:middle;">${escapeHtml(display)}</span></span>`;
           })
           .join('')}</div>
       </div>`
    : '';

  const notesHtml = notes
    ? `<div style="margin-top:18px;padding:14px 16px;background:${accentSoft};border:1px solid ${accentBorder};border-left:4px solid ${accent};border-radius:10px;color:#1e293b;font-size:13px;line-height:1.6;">
         <div style="font-size:10.5px;font-weight:800;color:${accentDark};text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px;">${escapeHtml(notesLabel)}</div>
         ${escapeHtml(notes).replace(/\r?\n/g, '<br/>')}
       </div>`
    : '';

  const buttons = [];
  if (ctaUrl) {
    buttons.push(`<a class="cta-btn" href="${escapeHtml(ctaUrl)}" target="_blank" style="display:inline-block;padding:12px 24px;background:linear-gradient(135deg,${accent},${accentDark});color:#ffffff;text-decoration:none;font-weight:800;font-size:13px;border-radius:10px;box-shadow:0 4px 12px rgba(15,23,42,.18);margin:0 5px 8px;">${escapeHtml(ctaLabel || 'Open Details')}</a>`);
  }
  if (calendarUrl) {
    buttons.push(`<a class="cta-btn" href="${escapeHtml(calendarUrl)}" target="_blank" style="display:inline-block;padding:11px 18px;background:#ffffff;border:1.5px solid ${accent};color:${accentDark};text-decoration:none;font-weight:800;font-size:12.5px;border-radius:10px;margin:0 5px 8px;">+ Google Calendar</a>`);
  }
  if (secondaryUrl) {
    buttons.push(`<a class="cta-btn" href="${escapeHtml(secondaryUrl)}" target="_blank" style="display:inline-block;padding:11px 18px;background:#f8fafc;border:1px solid #cbd5e1;color:#1e293b;text-decoration:none;font-weight:700;font-size:12.5px;border-radius:10px;margin:0 5px 8px;">${escapeHtml(secondaryLabel || 'View Location')}</a>`);
  }
  const ctasHtml = buttons.length
    ? `<div style="margin-top:22px;text-align:center;">${buttons.join('')}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="x-apple-disable-message-reformatting"/>
<title>${escapeHtml(title || badge)}</title>
<style>
  @media only screen and (max-width:560px) {
    .email-wrap { padding:12px 6px !important; }
    .hero-pad { padding:20px 16px !important; }
    .pad-x { padding-left:16px !important; padding-right:16px !important; }
    .hero-date-cell { display:block !important; width:auto !important; padding:14px 0 0 0 !important; }
    .hero-title { font-size:18px !important; }
    .kpi-cell { display:block !important; width:100% !important; margin-bottom:8px !important; box-sizing:border-box !important; }
    .detail-label { display:block !important; width:100% !important; padding:8px 12px 2px !important; border-bottom:none !important; }
    .detail-val { display:block !important; width:100% !important; padding:2px 12px 10px !important; }
    .cta-btn { display:block !important; width:100% !important; box-sizing:border-box !important; margin:0 0 8px 0 !important; text-align:center !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(title)} — ${escapeHtml(subtitle || badge)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="email-wrap" style="background:linear-gradient(180deg,#e2e8f0 0%,#f1f5f9 100%);padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #cbd5e1;box-shadow:0 16px 40px rgba(15,23,42,.12);">
          <tr>
            <td style="background:${accentDark};padding:9px 24px;color:rgba(255,255,255,.88);font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>MANUFACTURING ERP &nbsp;·&nbsp; CRM</td>
                  <td align="right" style="color:rgba(255,255,255,.85);">${escapeHtml(docNo || '')}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="hero-pad" style="background:linear-gradient(135deg,${accent} 0%,${accentDark} 100%);padding:26px 24px;color:#ffffff;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:top;">
                    <div style="margin-bottom:10px;">
                      <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.2);font-size:10px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:#ffffff;">${escapeHtml(badge)}</span>
                      ${statusText ? `<span style="display:inline-block;margin-left:6px;padding:4px 10px;border-radius:999px;background:${escapeHtml(statusBg)};font-size:10px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#ffffff;">${escapeHtml(statusText)}</span>` : ''}
                    </div>
                    <h1 class="hero-title" style="margin:0;font-size:22px;line-height:1.3;font-weight:800;color:#ffffff;">${escapeHtml(title)}</h1>
                    ${subtitle ? `<p style="margin:7px 0 0;font-size:13px;line-height:1.45;color:rgba(255,255,255,.9);">${escapeHtml(subtitle)}</p>` : ''}
                  </td>
                  ${dateBadgeDay ? `<td class="hero-date-cell" style="width:82px;vertical-align:top;padding-left:16px;" align="right">
                    <div style="width:74px;border-radius:14px;background:#ffffff;text-align:center;overflow:hidden;box-shadow:0 6px 16px rgba(0,0,0,.22);">
                      <div style="background:#e11d48;color:#ffffff;font-size:10px;font-weight:800;letter-spacing:.1em;padding:4px 0;text-transform:uppercase;">${escapeHtml(dateBadgeMonth)}</div>
                      <div style="color:#0f172a;font-size:27px;font-weight:900;line-height:1.15;padding:5px 0 1px;">${escapeHtml(dateBadgeDay)}</div>
                      ${dateBadgeWeekday ? `<div style="color:#64748b;font-size:9.5px;font-weight:800;letter-spacing:.08em;padding-bottom:6px;text-transform:uppercase;">${escapeHtml(dateBadgeWeekday)}</div>` : '<div style="height:5px;"></div>'}
                    </div>
                  </td>` : ''}
                </tr>
              </table>
            </td>
          </tr>
          ${highlightsHtml}
          <tr>
            <td class="pad-x" style="padding:18px 24px 24px;">
              <div style="font-size:10.5px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">Complete Event Details</div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;border-collapse:separate;border-spacing:0;">
                ${detailRowsHtml}
              </table>
              ${pillsHtml}
              ${notesHtml}
              ${ctasHtml}
            </td>
          </tr>
          <tr>
            <td class="pad-x" style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 24px;text-align:center;">
              <p style="margin:0;font-size:12px;font-weight:700;color:#334155;">${escapeHtml(footerNote)}</p>
              <p style="margin:5px 0 0;font-size:11px;color:#64748b;">An RSVP calendar invite (<strong>.ics</strong>) is attached for Outlook, Gmail &amp; Apple Mail.</p>
              ${portalUrl ? `<p style="margin:8px 0 0;font-size:11px;"><a href="${escapeHtml(portalUrl)}" target="_blank" style="color:${accent};font-weight:700;text-decoration:none;">Open Manufacturing ERP Portal &rarr;</a></p>` : ''}
              ${footerMeta ? `<p style="margin:6px 0 0;font-size:10px;color:#94a3b8;">${escapeHtml(footerMeta)}</p>` : ''}
            </td>
          </tr>
        </table>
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
const isSalesHeadOrAdmin = (role) => ['MAIN_MASTER', 'SUPERVISOR', 'ADMIN', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM'].includes(String(role || '').toUpperCase());
const isAdminRole = (role) => ['MAIN_MASTER', 'ADMIN', 'SALES_TEAM'].includes(String(role || '').toUpperCase());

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
  buildGoogleCalendarUrl,
  buildCrmInviteEmailHtml,
  sendCrmEmail,
  CRM_UPLOADS_ROOT,
  safePathSeg,
  resolveCrmModuleFolder,
  promoteCrmUploadToRecordFolder,
};
