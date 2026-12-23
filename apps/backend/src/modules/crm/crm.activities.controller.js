const prisma = require('../../database/prisma');
const { ensureCrmSchema } = require('../../database/migrations/ensure_crm_schema');
const {
  newId,
  num,
  toIsoDate,
  getUserId,
  nextCrmNumber,
  logCrmAudit,
  safeJsonArray,
  escapeHtml,
  buildIcsInvite,
  buildGoogleCalendarUrl,
  buildCrmInviteEmailHtml,
  sendCrmEmail,
} = require('./crm.helpers');

let ready = false;
async function ensureReady() {
  if (!ready) {
    await ensureCrmSchema(prisma, false);
    ready = true;
  }
}

const optStr = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const optInt = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) ? n : null;
};
const optDec = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const safeJsonObj = (v) => {
  if (!v) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
};
const toTimestampIso = (v) => {
  if (!v) return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
};
const formatIstTime = (v) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });
};
const formatIstDateTime = (v, allDay = false) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  if (allDay) return d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
  return `${d.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })} ${formatIstTime(v)} IST`;
};
const parseEmailsList = (raw) => {
  const arr = Array.isArray(raw) ? raw : String(raw || '').split(/[,;\n]+/);
  return [...new Set(
    arr
      .map((e) => String(e || '').trim().toLowerCase())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))
  )];
};

/**
 * Mirrors open/closed Tasks, Meetings, and Calls into crm_activities so existing
 * Lead/Contact activity ribbons and Dashboard follow-up KPIs stay 100% synced.
 */
async function syncUnifiedActivity({
  id,
  actNo,
  activityType,
  relatedType,
  relatedId,
  relatedLabel,
  subject,
  dueAt,
  assignedTo,
  priority,
  status,
  outcomeNotes,
  isActive,
  userId,
}) {
  if (!relatedId || !dueAt) return;
  try {
    const mappedStatus = ['Completed', 'Cancelled'].includes(status) ? 'Done' : 'Open';
    await prisma.$executeRawUnsafe(
      `INSERT INTO crm_activities (
        id, act_no, activity_type, related_type, related_id, related_label,
        subject, due_at, assigned_to, priority, outcome_notes, status,
        completed_at, is_active, created_by, updated_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11,$12,
        CASE WHEN $12 = 'Done' THEN NOW() ELSE NULL END,$13,$14,$14
      )
      ON CONFLICT (id) DO UPDATE SET
        activity_type = EXCLUDED.activity_type,
        related_type = EXCLUDED.related_type,
        related_id = EXCLUDED.related_id,
        related_label = EXCLUDED.related_label,
        subject = EXCLUDED.subject,
        due_at = EXCLUDED.due_at,
        assigned_to = EXCLUDED.assigned_to,
        priority = EXCLUDED.priority,
        outcome_notes = COALESCE(EXCLUDED.outcome_notes, crm_activities.outcome_notes),
        status = EXCLUDED.status,
        completed_at = CASE WHEN EXCLUDED.status = 'Done' THEN COALESCE(crm_activities.completed_at, NOW()) ELSE NULL END,
        is_active = EXCLUDED.is_active,
        updated_by = EXCLUDED.updated_by,
        updated_at = NOW()`,
      id,
      actNo,
      activityType,
      relatedType || 'Account',
      relatedId,
      relatedLabel || null,
      subject,
      dueAt,
      assignedTo || null,
      priority || 'Normal',
      outcomeNotes || null,
      mappedStatus,
      isActive !== false,
      userId || null
    );
  } catch (err) {
    console.warn('[crm.activities.sync] warning:', err.message);
  }
}

async function findOverlaps({ ownerId, startAt, endAt, excludeId = null }) {
  if (!ownerId || !startAt || !endAt) return [];
  const params = [ownerId, startAt, endAt];
  const exClause = excludeId ? `AND id <> $4` : '';
  if (excludeId) params.push(excludeId);

  const [meetings, calls] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT id, meeting_no AS doc_no, title, start_at, end_at, meeting_venue
       FROM crm_meetings
       WHERE is_active = true
         AND status NOT IN ('Cancelled')
         AND host_id = $1
         AND start_at < $3::timestamptz
         AND end_at > $2::timestamptz
         ${exClause}
       ORDER BY start_at ASC
       LIMIT 5`,
      ...params
    ).catch(() => []),
    prisma.$queryRawUnsafe(
      `SELECT id, call_no AS doc_no, subject AS title, start_at,
              (start_at + make_interval(mins => GREATEST(15, COALESCE(duration_minutes, 30)))) AS end_at
       FROM crm_calls
       WHERE is_active = true
         AND call_status NOT IN ('Cancelled', 'Completed')
         AND owner_id = $1
         AND start_at < $3::timestamptz
         AND (start_at + make_interval(mins => GREATEST(15, COALESCE(duration_minutes, 30)))) > $2::timestamptz
         ${exClause}
       ORDER BY start_at ASC
       LIMIT 5`,
      ...params
    ).catch(() => []),
  ]);

  return [
    ...meetings.map((m) => ({
      id: m.id,
      docNo: m.doc_no,
      entityType: 'meeting',
      title: m.title,
      startAt: m.start_at,
      endAt: m.end_at,
      endTimeFormatted: formatIstTime(m.end_at),
      startTimeFormatted: formatIstTime(m.start_at),
      venue: m.meeting_venue,
    })),
    ...calls.map((c) => ({
      id: c.id,
      docNo: c.doc_no,
      entityType: 'call',
      title: c.title,
      startAt: c.start_at,
      endAt: c.end_at,
      endTimeFormatted: formatIstTime(c.end_at),
      startTimeFormatted: formatIstTime(c.start_at),
    })),
  ];
}

function formatDurationLabel(startAt, endAt, allDay = false, explicitMins = null) {
  if (allDay) return 'All Day';
  if (explicitMins !== null && explicitMins !== undefined && Number(explicitMins) > 0) {
    const m = Math.round(Number(explicitMins));
    return m >= 60 ? `${Math.floor(m / 60)} hr${Math.floor(m / 60) > 1 ? 's' : ''}${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
  }
  if (!startAt || !endAt) return '30 min';
  const diffMin = Math.max(1, Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000));
  return diffMin >= 60
    ? `${Math.floor(diffMin / 60)} hr${Math.floor(diffMin / 60) > 1 ? 's' : ''}${diffMin % 60 ? ` ${diffMin % 60} min` : ''}`
    : `${diffMin} min`;
}

function getIstDateBadge(dateInput) {
  if (!dateInput) return { month: '', day: '', weekday: '' };
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return { month: '', day: '', weekday: '' };
  return {
    month: d.toLocaleString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' }).toUpperCase(),
    day: String(d.toLocaleString('en-IN', { day: '2-digit', timeZone: 'Asia/Kolkata' })),
    weekday: d.toLocaleString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' }).toUpperCase(),
  };
}

function formatReminderLabel(mins) {
  if (mins === null || mins === undefined || mins === '') return '';
  const m = Number(mins);
  if (!Number.isFinite(m) || m < 0) return '';
  if (m === 0) return 'At time of event';
  if (m >= 1440) return `${Math.round(m / 1440)} day(s) before`;
  if (m >= 60) return `${Math.round(m / 60)} hour(s) before`;
  return `${m} minute(s) before`;
}

function formatRepeatLabel(enabled, rule) {
  if (!enabled) return '';
  if (!rule) return 'Recurring';
  const r = typeof rule === 'string' ? (() => { try { return JSON.parse(rule); } catch { return {}; } })() : rule;
  return r?.frequency || r?.type || 'Recurring';
}

async function sendMeetingInviteEmails(meeting, hostName = 'CRM Team') {
  const participantRows = safeJsonArray(meeting.participants);
  const participantEmails = participantRows
    .map((p) => String(p?.email || '').trim().toLowerCase())
    .filter(Boolean);
  const extraEmails = parseEmailsList(meeting.invite_emails);
  const allRecipients = [...new Set([...participantEmails, ...extraEmails])];
  if (allRecipients.length === 0) {
    return { sent: 0, logged: 0, recipients: [], status: 'NO_RECIPIENTS' };
  }

  const startStr = formatIstDateTime(meeting.start_at, meeting.all_day);
  const whenStr = startStr + (meeting.all_day ? ' (All Day)' : ` – ${formatIstTime(meeting.end_at)} IST`);
  const durationLabel = formatDurationLabel(meeting.start_at, meeting.end_at, meeting.all_day);
  const badgeDate = getIstDateBadge(meeting.start_at);
  const venueLine = meeting.meeting_venue || 'Client location';
  const hasCoords = meeting.latitude !== null && meeting.latitude !== undefined && meeting.longitude !== null && meeting.longitude !== undefined;
  const mapHref = hasCoords
    ? `https://www.google.com/maps?q=${meeting.latitude},${meeting.longitude}`
    : (meeting.location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meeting.location)}` : '');
  const joinUrl = meeting.meeting_url || '';
  const locDisplay = joinUrl || meeting.location || 'To be confirmed';
  const hostDisplay = meeting.host_email ? `${hostName} (${meeting.host_email})` : hostName;
  const reminderLabel = formatReminderLabel(meeting.reminder_minutes);
  const repeatLabel = formatRepeatLabel(meeting.repeat_enabled, meeting.repeat_rule);
  const participantItems = [
    ...participantRows.map((p) => ({ name: p?.name || '', email: p?.email || '', label: p?.name ? `${p.name}${p.email ? ` · ${p.email}` : ''}` : (p?.email || '') })).filter((p) => p.label),
    ...extraEmails.filter((e) => !participantEmails.includes(e)).map((e) => ({ name: e.split('@')[0], email: e, label: e })),
  ];

  const subject = `Meeting Invitation: ${meeting.title} | ${whenStr} [${meeting.meeting_no}]`;
  const text = [
    `MEETING INVITATION — ${meeting.meeting_no}`,
    `Title: ${meeting.title}`,
    `Status: ${meeting.status || 'Scheduled'}`,
    `When: ${whenStr}`,
    `Duration: ${durationLabel}`,
    `Venue: ${venueLine}`,
    `Location / Link: ${locDisplay}`,
    hasCoords ? `GPS Coordinates: ${meeting.latitude}, ${meeting.longitude}` : '',
    `Organizer: ${hostDisplay}`,
    meeting.name_label ? `Contact / Lead: ${meeting.name_type || 'Contact'}: ${meeting.name_label}` : '',
    meeting.related_label ? `Related To: ${meeting.related_type || 'Record'}: ${meeting.related_label}` : '',
    reminderLabel ? `Reminder: ${reminderLabel}` : '',
    repeatLabel ? `Repeat: ${repeatLabel}` : '',
    joinUrl ? `Join Meeting: ${joinUrl}` : '',
    mapHref ? `Google Maps: ${mapHref}` : '',
    `Participants: ${participantItems.map((p) => p.label).join(', ')}`,
    meeting.description ? `\nAgenda / Notes:\n${meeting.description}` : '',
  ].filter(Boolean).join('\n');

  const calendarUrl = buildGoogleCalendarUrl({
    title: `${meeting.title} (${meeting.meeting_no})`,
    startAt: meeting.start_at,
    endAt: meeting.end_at,
    allDay: Boolean(meeting.all_day),
    location: joinUrl || meeting.location || venueLine,
    details: text,
  });

  const html = buildCrmInviteEmailHtml({
    badge: 'MEETING INVITATION',
    statusText: meeting.status || 'Scheduled',
    accent: '#2563eb',
    accentDark: '#1e3a8a',
    accentSoft: '#eff6ff',
    accentBorder: '#bfdbfe',
    docNo: meeting.meeting_no,
    title: meeting.title,
    subtitle: `Hosted by ${hostName} · ${venueLine}`,
    dateBadgeMonth: badgeDate.month,
    dateBadgeDay: badgeDate.day,
    dateBadgeWeekday: badgeDate.weekday,
    highlights: [
      { label: 'When (IST)', value: startStr, sub: meeting.all_day ? 'All Day' : `Ends ${formatIstTime(meeting.end_at)} IST` },
      { label: 'Duration', value: durationLabel, sub: repeatLabel || 'One-time event' },
      { label: 'Venue / Mode', value: venueLine, sub: joinUrl ? 'Online link ready' : (mapHref ? 'Map pin attached' : 'Confirmed') },
    ],
    rows: [
      { label: 'Meeting No.', value: meeting.meeting_no },
      { label: 'Status', value: meeting.status || 'Scheduled' },
      { label: 'Date & Time', value: whenStr },
      { label: 'Duration', value: durationLabel },
      { label: 'Venue / Mode', value: venueLine },
      joinUrl ? {
        label: 'Meeting Link',
        value: joinUrl,
        htmlValue: `<a href="${escapeHtml(joinUrl)}" target="_blank" style="color:#2563eb;font-weight:700;text-decoration:none;word-break:break-all;">${escapeHtml(joinUrl)}</a>`,
      } : null,
      meeting.location ? {
        label: 'Location',
        value: meeting.location,
        htmlValue: mapHref
          ? `<a href="${escapeHtml(mapHref)}" target="_blank" style="color:#2563eb;font-weight:700;text-decoration:none;">${escapeHtml(meeting.location)} &nbsp;&rarr;</a>`
          : escapeHtml(meeting.location),
      } : null,
      hasCoords ? { label: 'GPS Coordinates', value: `${meeting.latitude}, ${meeting.longitude}` } : null,
      {
        label: 'Organizer',
        value: hostDisplay,
        htmlValue: meeting.host_email
          ? `${escapeHtml(hostName)} &nbsp;<a href="mailto:${escapeHtml(meeting.host_email)}" style="color:#2563eb;text-decoration:none;">(${escapeHtml(meeting.host_email)})</a>`
          : escapeHtml(hostName),
      },
      meeting.name_label ? { label: meeting.name_type || 'Contact / Lead', value: meeting.name_label } : null,
      meeting.related_label ? { label: 'Related To', value: `${meeting.related_type || 'Record'} — ${meeting.related_label}` } : null,
      reminderLabel ? { label: 'Reminder', value: reminderLabel } : null,
      repeatLabel ? { label: 'Recurrence', value: repeatLabel } : null,
    ].filter(Boolean),
    participants: participantItems,
    ctaLabel: joinUrl ? 'Join Meeting Now' : (mapHref ? 'Open in Google Maps' : ''),
    ctaUrl: joinUrl || mapHref || '',
    calendarUrl,
    secondaryLabel: joinUrl && mapHref ? 'View on Google Maps' : '',
    secondaryUrl: joinUrl && mapHref ? mapHref : '',
    notesLabel: 'Agenda / Discussion Notes',
    notes: meeting.description || '',
    footerNote: `Manufacturing ERP · CRM Meeting ${meeting.meeting_no}`,
    footerMeta: `Generated ${formatIstDateTime(new Date(), false)} IST`,
  });

  const ics = buildIcsInvite({
    uid: `meeting-${meeting.id}@erp.leonex.net`,
    title: meeting.title,
    description: text,
    location: joinUrl || meeting.location || venueLine,
    startAt: meeting.start_at,
    endAt: meeting.end_at,
    allDay: Boolean(meeting.all_day),
    organizerName: hostName,
    organizerEmail: meeting.host_email || process.env.SMTP_EMAIL || 'noreply@erp.leonex.net',
    attendees: allRecipients,
  });

  return sendCrmEmail({
    to: allRecipients,
    subject,
    text,
    html,
    attachments: ics ? [{ filename: `${meeting.meeting_no || 'meeting'}-invite.ics`, content: ics, contentType: 'text/calendar; charset=utf-8; method=REQUEST' }] : [],
    documentType: 'CRM_MEETING',
    documentNo: meeting.meeting_no,
  });
}

async function sendCallInviteEmails(call, hostName = 'CRM Team', extraEmails = [], contactInfo = null) {
  const recipients = [...new Set(parseEmailsList(extraEmails))];
  if (recipients.length === 0) return { sent: 0, logged: 0, recipients: [], status: 'NO_RECIPIENTS' };
  const startStr = formatIstDateTime(call.start_at, false);
  const durationLabel = formatDurationLabel(call.start_at, null, false, call.duration_minutes || 30);
  const whenStr = `${startStr} (${durationLabel})`;
  const badgeDate = getIstDateBadge(call.start_at);
  const startDt = call.start_at ? new Date(call.start_at) : null;
  const endDt = startDt && !Number.isNaN(startDt.getTime())
    ? new Date(startDt.getTime() + Math.max(1, Number(call.duration_minutes || 30)) * 60000)
    : null;
  const hostDisplay = call.owner_email ? `${hostName} (${call.owner_email})` : hostName;
  const reminderLabel = formatReminderLabel(call.reminder_minutes);
  const contactPhone = contactInfo?.phone || contactInfo?.mobile || '';

  const subject = `Call Scheduled: ${call.subject} | ${whenStr} [${call.call_no}]`;
  const text = [
    `CALL INVITATION — ${call.call_no}`,
    `Subject: ${call.subject}`,
    `Status: ${call.call_status || 'Scheduled'}`,
    `Call Type: ${call.call_type || 'Outbound'}`,
    `When: ${whenStr}`,
    `Duration: ${durationLabel}`,
    `Host: ${hostDisplay}`,
    call.call_for_label ? `Call For: ${call.call_for_type || 'Contact'} — ${call.call_for_label}` : '',
    contactPhone ? `Phone: ${contactPhone}` : '',
    call.call_purpose ? `Purpose: ${call.call_purpose}` : '',
    call.related_label ? `Related To: ${call.related_type || 'Account'} — ${call.related_label}` : '',
    reminderLabel ? `Reminder: ${reminderLabel}` : '',
    call.call_agenda ? `\nAgenda:\n${call.call_agenda}` : '',
    call.call_result ? `\nResult:\n${call.call_result}` : '',
    call.description ? `\nNotes:\n${call.description}` : '',
  ].filter(Boolean).join('\n');

  const calendarUrl = buildGoogleCalendarUrl({
    title: `Call: ${call.subject} (${call.call_no})`,
    startAt: call.start_at,
    endAt: endDt,
    location: contactPhone ? `Phone: ${contactPhone}` : 'Phone / Call',
    details: text,
  });

  const html = buildCrmInviteEmailHtml({
    badge: 'CALL INVITATION',
    statusText: call.call_status || 'Scheduled',
    accent: '#059669',
    accentDark: '#065f46',
    accentSoft: '#ecfdf5',
    accentBorder: '#a7f3d0',
    docNo: call.call_no,
    title: call.subject,
    subtitle: `${call.call_type || 'Outbound'} Call · Hosted by ${hostName}`,
    dateBadgeMonth: badgeDate.month,
    dateBadgeDay: badgeDate.day,
    dateBadgeWeekday: badgeDate.weekday,
    highlights: [
      { label: 'When (IST)', value: startStr, sub: 'Indian Standard Time' },
      { label: 'Duration', value: durationLabel, sub: call.call_status || 'Scheduled' },
      { label: 'Call Type', value: call.call_type || 'Outbound', sub: call.call_purpose || 'CRM Follow-up' },
    ],
    rows: [
      { label: 'Call No.', value: call.call_no },
      { label: 'Status', value: call.call_status || 'Scheduled' },
      { label: 'Date & Time', value: whenStr },
      { label: 'Duration', value: durationLabel },
      { label: 'Call Type', value: call.call_type || 'Outbound' },
      call.call_for_label ? { label: call.call_for_type || 'Call For', value: call.call_for_label } : null,
      contactPhone ? {
        label: 'Phone Number',
        value: contactPhone,
        htmlValue: `<a href="tel:${escapeHtml(contactPhone)}" style="color:#059669;font-weight:700;text-decoration:none;">${escapeHtml(contactPhone)}</a>`,
      } : null,
      call.call_purpose ? { label: 'Purpose', value: call.call_purpose } : null,
      call.related_label ? { label: 'Related To', value: `${call.related_type || 'Account'} — ${call.related_label}` } : null,
      {
        label: 'Host / Owner',
        value: hostDisplay,
        htmlValue: call.owner_email
          ? `${escapeHtml(hostName)} &nbsp;<a href="mailto:${escapeHtml(call.owner_email)}" style="color:#059669;text-decoration:none;">(${escapeHtml(call.owner_email)})</a>`
          : escapeHtml(hostName),
      },
      reminderLabel ? { label: 'Reminder', value: reminderLabel } : null,
      call.call_result ? { label: 'Call Result', value: call.call_result } : null,
    ].filter(Boolean),
    participants: recipients.map((e) => ({ name: e.split('@')[0], email: e, label: e })),
    ctaLabel: contactPhone ? `Call ${contactPhone}` : '',
    ctaUrl: contactPhone ? `tel:${contactPhone}` : '',
    calendarUrl,
    notesLabel: 'Call Agenda & Notes',
    notes: [call.call_agenda, call.description].filter(Boolean).join('\n\n'),
    footerNote: `Manufacturing ERP · CRM Call ${call.call_no}`,
    footerMeta: `Generated ${formatIstDateTime(new Date(), false)} IST`,
  });

  const ics = buildIcsInvite({
    uid: `call-${call.id}@erp.leonex.net`,
    title: `Call: ${call.subject}`,
    description: text,
    location: contactPhone ? `Phone: ${contactPhone}` : 'Phone / Call',
    startAt: call.start_at,
    endAt: endDt,
    organizerName: hostName,
    organizerEmail: call.owner_email || process.env.SMTP_EMAIL || 'noreply@erp.leonex.net',
    attendees: recipients,
  });

  return sendCrmEmail({
    to: recipients,
    subject,
    text,
    html,
    attachments: ics ? [{ filename: `${call.call_no || 'call'}-invite.ics`, content: ics, contentType: 'text/calendar; charset=utf-8; method=REQUEST' }] : [],
    documentType: 'CRM_CALL',
    documentNo: call.call_no,
  });
}

class CrmActivitiesController {
  // ─────────────────────── UNIFIED RELATED-TO & NAME LOOKUP ───────────────────────
  async lookupRelatedRecords(req, res, next) {
    try {
      await ensureReady();
      const type = String(req.query.type || 'Account').trim();
      const search = String(req.query.search || '').trim().toLowerCase();
      let items = [];

      if (type === 'Account') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, account_name AS label, COALESCE(account_number, account_no) AS sub, phone FROM crm_accounts WHERE is_active = true ORDER BY account_name ASC LIMIT 250`);
        items = rows;
      } else if (type === 'Customer' || type === 'Distributors') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, name AS label, COALESCE(gstin, phone, '') AS sub, email FROM "Customer" ORDER BY name ASC LIMIT 250`);
        items = rows;
      } else if (type === 'Vendor') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, name AS label, COALESCE(gstin, phone, '') AS sub, email FROM "Supplier" ORDER BY name ASC LIMIT 250`);
        items = rows;
      } else if (type === 'Contact' || type === 'Contacts') {
        const rows = await prisma.$queryRawUnsafe(`
          SELECT ct.id,
                 ct.name AS label,
                 CASE
                   WHEN l.id IS NOT NULL AND l.updated_at > ct.updated_at AND NULLIF(l.email,'') IS NOT NULL THEN l.email
                   ELSE COALESCE(NULLIF(ct.email,''), l.email, '')
                 END AS email,
                 COALESCE(ct.title, ct.phone, l.company_name, '') AS sub
          FROM crm_contacts ct
          LEFT JOIN crm_leads l ON (l.id = ct.lead_id OR l.converted_contact_id = ct.id)
          WHERE ct.is_active = true
          ORDER BY ct.name ASC LIMIT 300
        `);
        items = rows;
      } else if (type === 'Lead' || type === 'Leads') {
        const rows = await prisma.$queryRawUnsafe(`
          SELECT l.id,
                 l.contact_person AS label,
                 CASE
                   WHEN ct.id IS NOT NULL AND ct.updated_at > l.updated_at AND NULLIF(ct.email,'') IS NOT NULL THEN ct.email
                   ELSE COALESCE(NULLIF(l.email,''), ct.email, '')
                 END AS email,
                 COALESCE(l.company_name, l.phone, '') AS sub
          FROM crm_leads l
          LEFT JOIN crm_contacts ct ON (ct.id = l.converted_contact_id OR ct.lead_id = l.id)
          WHERE l.is_active = true
          ORDER BY l.created_at DESC LIMIT 300
        `);
        items = rows;
      } else if (type === 'Users') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, name AS label, COALESCE(email, '') AS email, role::text AS sub FROM "User" WHERE "isActive" = true ORDER BY name ASC LIMIT 200`);
        items = rows;
      } else if (type === 'Opportunity') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, title AS label, opp_no || ' · ' || stage AS sub FROM crm_opportunities WHERE is_active = true ORDER BY created_at DESC LIMIT 200`);
        items = rows;
      } else if (type === 'Enquiry') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, enq_no AS label, status AS sub FROM crm_enquiries WHERE is_active = true ORDER BY created_at DESC LIMIT 200`);
        items = rows;
      } else if (type === 'Quotation') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, quote_no AS label, status AS sub FROM crm_quotations WHERE is_active = true ORDER BY created_at DESC LIMIT 200`);
        items = rows;
      } else if (type === 'Sales Order') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, COALESCE(doc_no, reference_no) AS label, status AS sub FROM customer_orders WHERE deleted_at IS NULL AND type IN ('Sales Order','Invoice','Tax Invoice') ORDER BY created_at DESC LIMIT 200`).catch(() => []);
        items = rows;
      } else if (type === 'Case') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, cmp_no || ' · ' || COALESCE(product_name, 'Complaint') AS label, status AS sub FROM crm_complaints WHERE is_active = true ORDER BY created_at DESC LIMIT 200`);
        items = rows;
      } else if (type === 'Production Orders' || type === 'Production Batches') {
        const rows = await prisma.$queryRawUnsafe(`SELECT b.id, COALESCE(b.batch_no, b.reference_no) AS label, COALESCE(p.name, '') || ' · ' || COALESCE(b.status, '') AS sub FROM production_batches b LEFT JOIN products p ON p.id = b.product_id WHERE b.deleted_at IS NULL ORDER BY b.created_at DESC LIMIT 200`).catch(() => []);
        items = rows;
      } else if (type === 'Bill of Materials') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, name AS label, COALESCE(code, '') AS sub FROM products WHERE deleted_at IS NULL ORDER BY name ASC LIMIT 200`).catch(() => []);
        items = rows;
      } else if (type === 'Quality Checks') {
        const rows = await prisma.$queryRawUnsafe(`SELECT id, COALESCE(batch_no, reference_no) AS label, COALESCE(qc_status, status, '') AS sub FROM production_batches WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 200`).catch(() => []);
        items = rows;
      }

      if (search) {
        items = items.filter((it) => `${it.label || ''} ${it.sub || ''} ${it.email || ''}`.toLowerCase().includes(search));
      }
      res.json(items);
    } catch (err) { next(err); }
  }

  // ─────────────────────── TASKS CRUD ───────────────────────
  async listTasks(req, res, next) {
    try {
      await ensureReady();
      const { search, status, priority, ownerId, relatedType, systemFilter, today, myTasks, sort, includeInactive } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('t.is_active = true');
      if (status) { params.push(status); where.push(`t.status = $${params.length}`); }
      if (priority) { params.push(priority); where.push(`t.priority = $${params.length}`); }
      if (ownerId) { params.push(ownerId); where.push(`t.owner_id = $${params.length}`); }
      if (relatedType) { params.push(relatedType); where.push(`t.related_type = $${params.length}`); }
      if (today === 'true') where.push(`t.due_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`);
      if (myTasks === 'true' && getUserId(req)) { params.push(getUserId(req)); where.push(`t.owner_id = $${params.length}`); }
      if (systemFilter === 'overdue') where.push(`t.due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND t.status <> 'Completed'`);
      if (systemFilter === 'today') where.push(`t.due_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`);
      if (systemFilter === 'my_tasks' && getUserId(req)) { params.push(getUserId(req)); where.push(`t.owner_id = $${params.length}`); }
      if (systemFilter === 'recurring') where.push(`t.repeat_enabled = true`);
      if (systemFilter === 'with_reminder') where.push(`t.reminder_enabled = true`);
      if (systemFilter === 'closed') where.push(`t.status = 'Completed'`);
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(t.task_no ILIKE $${idx} OR t.subject ILIKE $${idx} OR COALESCE(t.name_label,'') ILIKE $${idx} OR COALESCE(t.related_label,'') ILIKE $${idx} OR COALESCE(t.description,'') ILIKE $${idx})`);
      }
      const sortMap = {
        due_asc: 't.due_date ASC NULLS LAST, t.created_at DESC',
        newest: 't.created_at DESC',
        oldest: 't.created_at ASC',
        subject_asc: 'LOWER(t.subject) ASC',
        priority_desc: `CASE t.priority WHEN 'Highest' THEN 1 WHEN 'High' THEN 2 WHEN 'Normal' THEN 3 WHEN 'Low' THEN 4 ELSE 5 END ASC, t.due_date ASC NULLS LAST`,
      };
      const orderBy = sortMap[sort] || 't.due_date ASC NULLS LAST, t.created_at DESC';
      const rows = await prisma.$queryRawUnsafe(`
        SELECT t.*, u.name AS owner_name, u.email AS owner_email, cu.name AS created_by_name
        FROM crm_tasks t
        LEFT JOIN "User" u ON u.id = t.owner_id
        LEFT JOIN "User" cu ON cu.id = t.created_by
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `, ...params);
      res.json(rows);
    } catch (err) { next(err); }
  }

  async getTaskById(req, res, next) {
    try {
      await ensureReady();
      const [row] = await prisma.$queryRawUnsafe(`
        SELECT t.*, u.name AS owner_name, u.email AS owner_email
        FROM crm_tasks t LEFT JOIN "User" u ON u.id = t.owner_id
        WHERE t.id = $1
      `, req.params.id);
      if (!row) return res.status(404).json({ message: 'Task not found.' });
      res.json(row);
    } catch (err) { next(err); }
  }

  async createTask(req, res, next) {
    try {
      await ensureReady();
      const b = req.body;
      if (!optStr(b.subject)) return res.status(400).json({ message: 'Subject is required.' });
      const id = newId();
      const taskNo = await nextCrmNumber('TSK');
      const ownerId = optStr(b.ownerId) || getUserId(req);
      const status = optStr(b.status) || 'Not Started';
      const priority = optStr(b.priority) || 'High';
      const dueDate = toIsoDate(b.dueDate);
      const reminderAt = b.reminderEnabled ? toTimestampIso(b.reminderAt) : null;
      const repeatRule = b.repeatEnabled ? safeJsonObj(b.repeatRule) : null;

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_tasks (
          id, task_no, owner_id, send_notification_email, subject, due_date,
          name_type, name_id, name_label, related_type, related_id, related_label,
          status, priority, repeat_enabled, repeat_rule,
          reminder_enabled, reminder_at, reminder_type, description,
          closed_at, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6::date,
          $7,$8,$9,$10,$11,$12,
          $13,$14,$15,$16::jsonb,
          $17,$18::timestamptz,$19,$20,
          CASE WHEN $13 = 'Completed' THEN NOW() ELSE NULL END,$21,$21
        )`,
        id, taskNo, ownerId, Boolean(b.sendNotificationEmail), optStr(b.subject), dueDate,
        optStr(b.nameType) || 'Contact', optStr(b.nameId), optStr(b.nameLabel),
        optStr(b.relatedType) || 'Account', optStr(b.relatedId), optStr(b.relatedLabel),
        status, priority, Boolean(b.repeatEnabled), repeatRule ? JSON.stringify(repeatRule) : null,
        Boolean(b.reminderEnabled), reminderAt, optStr(b.reminderType) || 'Pop-up',
        optStr(b.description), getUserId(req)
      );

      if (dueDate && (optStr(b.nameId) || optStr(b.relatedId))) {
        await syncUnifiedActivity({
          id, actNo: taskNo, activityType: 'Task',
          relatedType: optStr(b.nameId) ? (optStr(b.nameType) || 'Contact') : (optStr(b.relatedType) || 'Account'),
          relatedId: optStr(b.nameId) || optStr(b.relatedId),
          relatedLabel: optStr(b.nameLabel) || optStr(b.relatedLabel),
          subject: optStr(b.subject),
          dueAt: `${dueDate}T10:00:00+05:30`,
          assignedTo: ownerId, priority, status, outcomeNotes: optStr(b.description), isActive: true, userId: getUserId(req),
        });
      }

      let emailResult = null;
      if (b.sendNotificationEmail && ownerId) {
        const [owner] = await prisma.$queryRawUnsafe(`SELECT name, email FROM "User" WHERE id = $1 LIMIT 1`, ownerId);
        if (owner?.email) {
          const taskBadge = getIstDateBadge(dueDate ? `${dueDate}T10:00:00+05:30` : null);
          const taskHtml = buildCrmInviteEmailHtml({
            badge: 'TASK ASSIGNED',
            statusText: status,
            accent: '#7c3aed',
            accentDark: '#4c1d95',
            accentSoft: '#f5f3ff',
            accentBorder: '#ddd6fe',
            docNo: taskNo,
            title: optStr(b.subject),
            subtitle: `Assigned to ${owner.name || 'Team Member'}`,
            dateBadgeMonth: taskBadge.month,
            dateBadgeDay: taskBadge.day,
            dateBadgeWeekday: taskBadge.weekday,
            highlights: [
              { label: 'Due Date', value: dueDate || 'Not set', sub: 'Target completion' },
              { label: 'Priority', value: priority, sub: status },
              { label: 'Assignee', value: owner.name || 'Team Member', sub: owner.email },
            ],
            rows: [
              { label: 'Task No.', value: taskNo },
              { label: 'Status', value: status },
              { label: 'Priority', value: priority },
              { label: 'Due Date', value: dueDate || 'Not set' },
              {
                label: 'Assigned To',
                value: `${owner.name || ''} (${owner.email})`,
                htmlValue: `${escapeHtml(owner.name || '')} &nbsp;<a href="mailto:${escapeHtml(owner.email)}" style="color:#7c3aed;text-decoration:none;">(${escapeHtml(owner.email)})</a>`,
              },
              optStr(b.nameLabel) ? { label: optStr(b.nameType) || 'Contact / Lead', value: optStr(b.nameLabel) } : null,
              optStr(b.relatedLabel) ? { label: 'Related To', value: `${optStr(b.relatedType) || 'Record'} — ${optStr(b.relatedLabel)}` } : null,
              reminderAt ? { label: 'Reminder', value: formatIstDateTime(reminderAt, false) } : null,
              b.repeatEnabled ? { label: 'Recurrence', value: formatRepeatLabel(true, b.repeatRule) } : null,
            ].filter(Boolean),
            ctaLabel: 'Open CRM Tasks',
            ctaUrl: 'https://erp.leonex.net/crm/tasks',
            notesLabel: 'Task Description & Instructions',
            notes: b.description || '',
            footerNote: `Manufacturing ERP · CRM Task ${taskNo}`,
            footerMeta: `Generated ${formatIstDateTime(new Date(), false)} IST`,
          });
          emailResult = await sendCrmEmail({
            to: [owner.email],
            subject: `Task Assigned: ${optStr(b.subject)} (${taskNo})`,
            text: `Hello ${owner.name || ''},\nA task has been assigned to you:\nSubject: ${optStr(b.subject)}\nDue Date: ${dueDate || 'Not set'}\nPriority: ${priority}\nStatus: ${status}\n${b.description ? `Notes: ${b.description}` : ''}`,
            html: taskHtml,
            documentType: 'CRM_TASK',
            documentNo: taskNo,
          });
          await prisma.$executeRawUnsafe(`UPDATE crm_tasks SET notification_sent_at = NOW() WHERE id = $1`, id);
        }
      }

      await logCrmAudit(req, 'Task', id, 'CREATE', `Created task ${taskNo}: ${optStr(b.subject)}`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT t.*, u.name AS owner_name FROM crm_tasks t LEFT JOIN "User" u ON u.id = t.owner_id WHERE t.id = $1`, id);
      res.status(201).json({ ...created, emailResult });
    } catch (err) { next(err); }
  }

  async updateTask(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_tasks WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Task not found.' });

      const b = req.body;
      const nextStatus = b.status !== undefined ? (optStr(b.status) || existing.status) : existing.status;
      const nextDue = b.dueDate !== undefined ? toIsoDate(b.dueDate) : toIsoDate(existing.due_date);
      const nextOwner = b.ownerId !== undefined ? optStr(b.ownerId) : existing.owner_id;
      const nextNameId = b.nameId !== undefined ? optStr(b.nameId) : existing.name_id;
      const nextNameType = b.nameType !== undefined ? (optStr(b.nameType) || 'Contact') : existing.name_type;
      const nextRelId = b.relatedId !== undefined ? optStr(b.relatedId) : existing.related_id;
      const nextRelType = b.relatedType !== undefined ? (optStr(b.relatedType) || 'Account') : existing.related_type;
      const nextSubject = b.subject !== undefined ? (optStr(b.subject) || existing.subject) : existing.subject;
      const nextPriority = b.priority !== undefined ? (optStr(b.priority) || existing.priority) : existing.priority;
      const nextRepeat = b.repeatEnabled !== undefined ? Boolean(b.repeatEnabled) : existing.repeat_enabled;
      const nextRule = b.repeatRule !== undefined ? safeJsonObj(b.repeatRule) : existing.repeat_rule;
      const nextRem = b.reminderEnabled !== undefined ? Boolean(b.reminderEnabled) : existing.reminder_enabled;
      const nextRemAt = b.reminderAt !== undefined ? toTimestampIso(b.reminderAt) : existing.reminder_at;
      const nextActive = b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active;

      await prisma.$executeRawUnsafe(
        `UPDATE crm_tasks SET
          owner_id = $2, send_notification_email = $3, subject = $4, due_date = $5::date,
          name_type = $6, name_id = $7, name_label = $8,
          related_type = $9, related_id = $10, related_label = $11,
          status = $12, priority = $13, repeat_enabled = $14, repeat_rule = $15::jsonb,
          reminder_enabled = $16, reminder_at = $17::timestamptz, reminder_type = $18,
          description = $19, closed_at = CASE WHEN $12 = 'Completed' THEN COALESCE(closed_at, NOW()) ELSE NULL END,
          is_active = $20, updated_by = $21, updated_at = NOW()
         WHERE id = $1`,
        id, nextOwner,
        b.sendNotificationEmail !== undefined ? Boolean(b.sendNotificationEmail) : existing.send_notification_email,
        nextSubject, nextDue,
        nextNameType, nextNameId, b.nameLabel !== undefined ? optStr(b.nameLabel) : existing.name_label,
        nextRelType, nextRelId, b.relatedLabel !== undefined ? optStr(b.relatedLabel) : existing.related_label,
        nextStatus, nextPriority, nextRepeat, nextRule ? JSON.stringify(nextRule) : null,
        nextRem, nextRemAt, b.reminderType !== undefined ? optStr(b.reminderType) : existing.reminder_type,
        b.description !== undefined ? optStr(b.description) : existing.description,
        nextActive, getUserId(req)
      );

      if (nextDue && (nextNameId || nextRelId)) {
        await syncUnifiedActivity({
          id, actNo: existing.task_no, activityType: 'Task',
          relatedType: nextNameId ? nextNameType : nextRelType,
          relatedId: nextNameId || nextRelId,
          relatedLabel: b.nameLabel || existing.name_label || b.relatedLabel || existing.related_label,
          subject: nextSubject, dueAt: `${nextDue}T10:00:00+05:30`,
          assignedTo: nextOwner, priority: nextPriority, status: nextStatus,
          outcomeNotes: b.description !== undefined ? optStr(b.description) : existing.description,
          isActive: nextActive, userId: getUserId(req),
        });
      }

      await logCrmAudit(req, 'Task', id, 'UPDATE', `Updated task ${existing.task_no} (${nextStatus})`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT t.*, u.name AS owner_name FROM crm_tasks t LEFT JOIN "User" u ON u.id = t.owner_id WHERE t.id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }

  async deactivateTask(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(`UPDATE crm_tasks SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, req.params.id, getUserId(req));
      await prisma.$executeRawUnsafe(`UPDATE crm_activities SET is_active = false, updated_at = NOW() WHERE id = $1`, req.params.id).catch(() => {});
      await logCrmAudit(req, 'Task', req.params.id, 'DELETE', 'Soft-deleted task');
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  // ─────────────────────── MEETINGS CRUD + OVERLAP + EMAIL INVITES ───────────────────────
  async checkMeetingOverlap(req, res, next) {
    try {
      await ensureReady();
      const { hostId, from, to, excludeId } = req.query;
      const startIso = toTimestampIso(from);
      const endIso = toTimestampIso(to);
      if (!hostId || !startIso || !endIso) return res.json({ overlaps: [] });
      const overlaps = await findOverlaps({ ownerId: hostId, startAt: startIso, endAt: endIso, excludeId: excludeId || null });
      res.json({ overlaps });
    } catch (err) { next(err); }
  }

  async listMeetings(req, res, next) {
    try {
      await ensureReady();
      const { search, venue, hostId, status, systemFilter, today, withParticipants, sort, includeInactive } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('m.is_active = true');
      if (venue) { params.push(venue); where.push(`m.meeting_venue = $${params.length}`); }
      if (hostId) { params.push(hostId); where.push(`m.host_id = $${params.length}`); }
      if (status) { params.push(status); where.push(`m.status = $${params.length}`); }
      if (today === 'true') where.push(`(m.start_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`);
      if (withParticipants === 'true') where.push(`(jsonb_array_length(COALESCE(m.participants,'[]'::jsonb)) > 0 OR jsonb_array_length(COALESCE(m.invite_emails,'[]'::jsonb)) > 0)`);
      if (systemFilter === 'online') where.push(`m.meeting_venue = 'Online'`);
      if (systemFilter === 'offline') where.push(`m.meeting_venue IN ('Offline','In-office')`);
      if (systemFilter === 'client_location') where.push(`m.meeting_venue = 'Client location'`);
      if (systemFilter === 'all_day') where.push(`m.all_day = true`);
      if (systemFilter === 'upcoming') where.push(`m.end_at >= NOW() AND m.status = 'Scheduled'`);
      if (systemFilter === 'past') where.push(`m.end_at < NOW()`);
      if (systemFilter === 'with_participants') where.push(`(jsonb_array_length(COALESCE(m.participants,'[]'::jsonb)) > 0 OR jsonb_array_length(COALESCE(m.invite_emails,'[]'::jsonb)) > 0)`);
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(m.meeting_no ILIKE $${idx} OR m.title ILIKE $${idx} OR COALESCE(m.location,'') ILIKE $${idx} OR COALESCE(m.name_label,'') ILIKE $${idx} OR COALESCE(m.related_label,'') ILIKE $${idx})`);
      }
      const sortMap = {
        start_desc: 'm.start_at DESC',
        start_asc: 'm.start_at ASC',
        title_asc: 'LOWER(m.title) ASC',
        newest: 'm.created_at DESC',
      };
      const orderBy = sortMap[sort] || 'm.start_at DESC';
      const rows = await prisma.$queryRawUnsafe(`
        SELECT m.*, m.latitude::float AS latitude, m.longitude::float AS longitude, u.name AS host_name, u.email AS host_email
        FROM crm_meetings m
        LEFT JOIN "User" u ON u.id = m.host_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `, ...params);
      res.json(rows);
    } catch (err) { next(err); }
  }

  async getMeetingById(req, res, next) {
    try {
      await ensureReady();
      const [row] = await prisma.$queryRawUnsafe(`
        SELECT m.*, m.latitude::float AS latitude, m.longitude::float AS longitude, u.name AS host_name, u.email AS host_email
        FROM crm_meetings m LEFT JOIN "User" u ON u.id = m.host_id WHERE m.id = $1
      `, req.params.id);
      if (!row) return res.status(404).json({ message: 'Meeting not found.' });
      res.json(row);
    } catch (err) { next(err); }
  }

  async createMeeting(req, res, next) {
    try {
      await ensureReady();
      const b = req.body;
      if (!optStr(b.title)) return res.status(400).json({ message: 'Meeting Title is required.' });
      const startIso = toTimestampIso(b.startAt);
      const endIso = toTimestampIso(b.endAt);
      if (!startIso || !endIso) return res.status(400).json({ message: 'Valid From and To date/time are required.' });
      if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
        return res.status(400).json({ message: 'End time must be after start time.' });
      }

      const id = newId();
      const meetingNo = await nextCrmNumber('MTG');
      const hostId = optStr(b.hostId) || getUserId(req);
      const participants = safeJsonArray(b.participants);
      const inviteEmails = parseEmailsList(b.inviteEmails);
      const overlaps = await findOverlaps({ ownerId: hostId, startAt: startIso, endAt: endIso });

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_meetings (
          id, meeting_no, title, meeting_venue, location, meeting_url, latitude, longitude,
          all_day, start_at, end_at, host_id, participants, invite_emails, send_invite_email,
          name_type, name_id, name_label, related_type, related_id, related_label,
          repeat_enabled, repeat_rule, reminder_minutes, status, description, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,
          $9,$10::timestamptz,$11::timestamptz,$12,$13::jsonb,$14::jsonb,$15,
          $16,$17,$18,$19,$20,$21,
          $22,$23::jsonb,$24,$25,$26,$27,$27
        )`,
        id, meetingNo, optStr(b.title), optStr(b.meetingVenue) || 'Client location',
        optStr(b.location), optStr(b.meetingUrl), optDec(b.latitude), optDec(b.longitude),
        Boolean(b.allDay), startIso, endIso, hostId,
        JSON.stringify(participants), JSON.stringify(inviteEmails), b.sendInviteEmail !== false,
        optStr(b.nameType) || 'Contact', optStr(b.nameId), optStr(b.nameLabel),
        optStr(b.relatedType) || 'Account', optStr(b.relatedId), optStr(b.relatedLabel),
        Boolean(b.repeatEnabled), b.repeatRule ? JSON.stringify(safeJsonObj(b.repeatRule)) : null,
        optInt(b.reminderMinutes), optStr(b.status) || 'Scheduled', optStr(b.description),
        getUserId(req)
      );

      if (optStr(b.nameId) || optStr(b.relatedId)) {
        await syncUnifiedActivity({
          id, actNo: meetingNo, activityType: 'Meeting',
          relatedType: optStr(b.nameId) ? (optStr(b.nameType) || 'Contact') : (optStr(b.relatedType) || 'Account'),
          relatedId: optStr(b.nameId) || optStr(b.relatedId),
          relatedLabel: optStr(b.nameLabel) || optStr(b.relatedLabel),
          subject: optStr(b.title), dueAt: startIso,
          assignedTo: hostId, priority: 'Normal', status: optStr(b.status) || 'Scheduled',
          outcomeNotes: optStr(b.description), isActive: true, userId: getUserId(req),
        });
      }

      const [created] = await prisma.$queryRawUnsafe(`
        SELECT m.*, m.latitude::float AS latitude, m.longitude::float AS longitude, u.name AS host_name, u.email AS host_email
        FROM crm_meetings m LEFT JOIN "User" u ON u.id = m.host_id WHERE m.id = $1
      `, id);

      let inviteResult = null;
      if (b.sendInviteEmail !== false && (participants.length > 0 || inviteEmails.length > 0)) {
        inviteResult = await sendMeetingInviteEmails(created, created.host_name || 'CRM Host');
        await prisma.$executeRawUnsafe(
          `UPDATE crm_meetings SET invites_sent_at = NOW(), invite_results = $2::jsonb WHERE id = $1`,
          id, JSON.stringify(inviteResult)
        );
      }

      await logCrmAudit(req, 'Meeting', id, 'CREATE', `Scheduled meeting ${meetingNo}: ${optStr(b.title)}`);
      res.status(201).json({ ...created, overlaps, inviteResult });
    } catch (err) { next(err); }
  }

  async updateMeeting(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_meetings WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Meeting not found.' });

      const b = req.body;
      const startIso = b.startAt !== undefined ? toTimestampIso(b.startAt) : toTimestampIso(existing.start_at);
      const endIso = b.endAt !== undefined ? toTimestampIso(b.endAt) : toTimestampIso(existing.end_at);
      if (!startIso || !endIso || new Date(endIso).getTime() <= new Date(startIso).getTime()) {
        return res.status(400).json({ message: 'End time must be after start time.' });
      }
      const nextParticipants = b.participants !== undefined ? safeJsonArray(b.participants) : safeJsonArray(existing.participants);
      const nextInviteEmails = b.inviteEmails !== undefined ? parseEmailsList(b.inviteEmails) : safeJsonArray(existing.invite_emails);
      const nextHost = b.hostId !== undefined ? optStr(b.hostId) : existing.host_id;
      const nextTitle = b.title !== undefined ? (optStr(b.title) || existing.title) : existing.title;
      const nextStatus = b.status !== undefined ? (optStr(b.status) || existing.status) : existing.status;
      const nextActive = b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active;

      await prisma.$executeRawUnsafe(
        `UPDATE crm_meetings SET
          title = $2, meeting_venue = $3, location = $4, meeting_url = $5,
          latitude = $6, longitude = $7, all_day = $8,
          start_at = $9::timestamptz, end_at = $10::timestamptz, host_id = $11,
          participants = $12::jsonb, invite_emails = $13::jsonb, send_invite_email = $14,
          name_type = $15, name_id = $16, name_label = $17,
          related_type = $18, related_id = $19, related_label = $20,
          repeat_enabled = $21, repeat_rule = $22::jsonb, reminder_minutes = $23,
          status = $24, description = $25, is_active = $26, updated_by = $27, updated_at = NOW()
         WHERE id = $1`,
        id, nextTitle,
        b.meetingVenue !== undefined ? optStr(b.meetingVenue) : existing.meeting_venue,
        b.location !== undefined ? optStr(b.location) : existing.location,
        b.meetingUrl !== undefined ? optStr(b.meetingUrl) : existing.meeting_url,
        b.latitude !== undefined ? optDec(b.latitude) : (existing.latitude !== null ? num(existing.latitude) : null),
        b.longitude !== undefined ? optDec(b.longitude) : (existing.longitude !== null ? num(existing.longitude) : null),
        b.allDay !== undefined ? Boolean(b.allDay) : existing.all_day,
        startIso, endIso, nextHost,
        JSON.stringify(nextParticipants), JSON.stringify(nextInviteEmails),
        b.sendInviteEmail !== undefined ? Boolean(b.sendInviteEmail) : existing.send_invite_email,
        b.nameType !== undefined ? optStr(b.nameType) : existing.name_type,
        b.nameId !== undefined ? optStr(b.nameId) : existing.name_id,
        b.nameLabel !== undefined ? optStr(b.nameLabel) : existing.name_label,
        b.relatedType !== undefined ? optStr(b.relatedType) : existing.related_type,
        b.relatedId !== undefined ? optStr(b.relatedId) : existing.related_id,
        b.relatedLabel !== undefined ? optStr(b.relatedLabel) : existing.related_label,
        b.repeatEnabled !== undefined ? Boolean(b.repeatEnabled) : existing.repeat_enabled,
        b.repeatRule !== undefined ? (b.repeatRule ? JSON.stringify(safeJsonObj(b.repeatRule)) : null) : (existing.repeat_rule ? JSON.stringify(existing.repeat_rule) : null),
        b.reminderMinutes !== undefined ? optInt(b.reminderMinutes) : existing.reminder_minutes,
        nextStatus, b.description !== undefined ? optStr(b.description) : existing.description,
        nextActive, getUserId(req)
      );

      const [updated] = await prisma.$queryRawUnsafe(`
        SELECT m.*, m.latitude::float AS latitude, m.longitude::float AS longitude, u.name AS host_name, u.email AS host_email
        FROM crm_meetings m LEFT JOIN "User" u ON u.id = m.host_id WHERE m.id = $1
      `, id);

      let inviteResult = null;
      if (b.sendInviteEmail === true && (nextParticipants.length > 0 || nextInviteEmails.length > 0)) {
        inviteResult = await sendMeetingInviteEmails(updated, updated.host_name || 'CRM Host');
        await prisma.$executeRawUnsafe(
          `UPDATE crm_meetings SET invites_sent_at = NOW(), invite_results = $2::jsonb WHERE id = $1`,
          id, JSON.stringify(inviteResult)
        );
      }

      if (updated.name_id || updated.related_id) {
        await syncUnifiedActivity({
          id, actNo: updated.meeting_no, activityType: 'Meeting',
          relatedType: updated.name_id ? updated.name_type : updated.related_type,
          relatedId: updated.name_id || updated.related_id,
          relatedLabel: updated.name_label || updated.related_label,
          subject: updated.title, dueAt: startIso,
          assignedTo: nextHost, priority: 'Normal', status: nextStatus,
          outcomeNotes: updated.description, isActive: nextActive, userId: getUserId(req),
        });
      }

      await logCrmAudit(req, 'Meeting', id, 'UPDATE', `Updated meeting ${existing.meeting_no}`);
      res.json({ ...updated, inviteResult });
    } catch (err) { next(err); }
  }

  async sendMeetingInvites(req, res, next) {
    try {
      await ensureReady();
      const [meeting] = await prisma.$queryRawUnsafe(`
        SELECT m.*, m.latitude::float AS latitude, m.longitude::float AS longitude, u.name AS host_name, u.email AS host_email
        FROM crm_meetings m LEFT JOIN "User" u ON u.id = m.host_id WHERE m.id = $1
      `, req.params.id);
      if (!meeting) return res.status(404).json({ message: 'Meeting not found.' });
      const result = await sendMeetingInviteEmails(meeting, meeting.host_name || 'CRM Host');
      await prisma.$executeRawUnsafe(
        `UPDATE crm_meetings SET invites_sent_at = NOW(), invite_results = $2::jsonb WHERE id = $1`,
        meeting.id, JSON.stringify(result)
      );
      await logCrmAudit(req, 'Meeting', meeting.id, 'INVITE', `Dispatched invite emails for ${meeting.meeting_no} (${result.recipients?.length || 0} recipients)`);
      res.json(result);
    } catch (err) { next(err); }
  }

  async deactivateMeeting(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(`UPDATE crm_meetings SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, req.params.id, getUserId(req));
      await prisma.$executeRawUnsafe(`UPDATE crm_activities SET is_active = false, updated_at = NOW() WHERE id = $1`, req.params.id).catch(() => {});
      await logCrmAudit(req, 'Meeting', req.params.id, 'DELETE', 'Soft-deleted meeting');
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  // ─────────────────────── CALLS CRUD + OVERLAP CHECK ───────────────────────
  async checkCallOverlap(req, res, next) {
    try {
      await ensureReady();
      const { ownerId, startAt, durationMinutes, excludeId } = req.query;
      const startIso = toTimestampIso(startAt);
      if (!ownerId || !startIso) return res.json({ overlaps: [] });
      const dur = Math.max(15, num(durationMinutes, 30));
      const endIso = new Date(new Date(startIso).getTime() + dur * 60000).toISOString();
      const overlaps = await findOverlaps({ ownerId, startAt: startIso, endAt: endIso, excludeId: excludeId || null });
      res.json({ overlaps });
    } catch (err) { next(err); }
  }

  async listCalls(req, res, next) {
    try {
      await ensureReady();
      const { search, callType, callStatus, ownerId, callPurpose, systemFilter, today, sort, includeInactive } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('c.is_active = true');
      if (callType) { params.push(callType); where.push(`c.call_type = $${params.length}`); }
      if (callStatus) { params.push(callStatus); where.push(`c.call_status = $${params.length}`); }
      if (ownerId) { params.push(ownerId); where.push(`c.owner_id = $${params.length}`); }
      if (callPurpose) { params.push(callPurpose); where.push(`c.call_purpose = $${params.length}`); }
      if (today === 'true') where.push(`(c.start_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`);
      if (systemFilter === 'scheduled') where.push(`c.call_status = 'Scheduled'`);
      if (systemFilter === 'completed') where.push(`c.call_status = 'Completed'`);
      if (systemFilter === 'outbound') where.push(`c.call_type = 'Outbound'`);
      if (systemFilter === 'inbound') where.push(`c.call_type = 'Inbound'`);
      if (systemFilter === 'missed') where.push(`(c.call_type = 'Missed' OR c.call_status = 'Missed')`);
      if (systemFilter === 'today') where.push(`(c.start_at AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`);
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(c.call_no ILIKE $${idx} OR c.subject ILIKE $${idx} OR COALESCE(c.call_for_label,'') ILIKE $${idx} OR COALESCE(c.related_label,'') ILIKE $${idx} OR COALESCE(c.call_agenda,'') ILIKE $${idx})`);
      }
      const sortMap = {
        start_desc: 'c.start_at DESC',
        start_asc: 'c.start_at ASC',
        newest: 'c.created_at DESC',
        subject_asc: 'LOWER(c.subject) ASC',
      };
      const orderBy = sortMap[sort] || 'c.start_at DESC';
      const rows = await prisma.$queryRawUnsafe(`
        SELECT c.*, u.name AS owner_name, u.email AS owner_email
        FROM crm_calls c
        LEFT JOIN "User" u ON u.id = c.owner_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `, ...params);
      res.json(rows);
    } catch (err) { next(err); }
  }

  async getCallById(req, res, next) {
    try {
      await ensureReady();
      const [row] = await prisma.$queryRawUnsafe(`
        SELECT c.*, u.name AS owner_name FROM crm_calls c LEFT JOIN "User" u ON u.id = c.owner_id WHERE c.id = $1
      `, req.params.id);
      if (!row) return res.status(404).json({ message: 'Call not found.' });
      res.json(row);
    } catch (err) { next(err); }
  }

  async createCall(req, res, next) {
    try {
      await ensureReady();
      const b = req.body;
      const startIso = toTimestampIso(b.startAt);
      if (!startIso) return res.status(400).json({ message: 'Call Start Time is required.' });
      const subject = optStr(b.subject) || `Call scheduled with ${optStr(b.callForLabel) || 'Unknown'}`;
      const id = newId();
      const callNo = await nextCrmNumber('CAL');
      const ownerId = optStr(b.ownerId) || getUserId(req);
      const callStatus = optStr(b.callStatus) || 'Scheduled';
      const durationMinutes = Math.max(1, optInt(b.durationMinutes) || 30);
      const endIso = new Date(new Date(startIso).getTime() + durationMinutes * 60000).toISOString();
      const overlaps = await findOverlaps({ ownerId, startAt: startIso, endAt: endIso });

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_calls (
          id, call_no, call_for_type, call_for_id, call_for_label,
          related_type, related_id, related_label, call_type, call_status,
          start_at, duration_minutes, owner_id, subject, reminder_minutes,
          call_purpose, call_agenda, call_result, description,
          completed_at, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,
          $6,$7,$8,$9,$10,
          $11::timestamptz,$12,$13,$14,$15,
          $16,$17,$18,$19,
          CASE WHEN $10 = 'Completed' THEN NOW() ELSE NULL END,$20,$20
        )`,
        id, callNo,
        optStr(b.callForType) || 'Contact', optStr(b.callForId), optStr(b.callForLabel),
        optStr(b.relatedType) || 'Account', optStr(b.relatedId), optStr(b.relatedLabel),
        optStr(b.callType) || 'Outbound', callStatus,
        startIso, durationMinutes, ownerId, subject, optInt(b.reminderMinutes),
        b.callPurpose && b.callPurpose !== '-None-' ? optStr(b.callPurpose) : null,
        optStr(b.callAgenda), optStr(b.callResult), optStr(b.description), getUserId(req)
      );

      if (optStr(b.callForId) || optStr(b.relatedId)) {
        await syncUnifiedActivity({
          id, actNo: callNo, activityType: 'Call',
          relatedType: optStr(b.callForId) ? (optStr(b.callForType) || 'Contact') : (optStr(b.relatedType) || 'Account'),
          relatedId: optStr(b.callForId) || optStr(b.relatedId),
          relatedLabel: optStr(b.callForLabel) || optStr(b.relatedLabel),
          subject, dueAt: startIso, assignedTo: ownerId, priority: 'Normal',
          status: callStatus, outcomeNotes: optStr(b.callResult) || optStr(b.callAgenda),
          isActive: true, userId: getUserId(req),
        });
      }

      await logCrmAudit(req, 'Call', id, 'CREATE', `Scheduled call ${callNo}: ${subject}`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT c.*, u.name AS owner_name, u.email AS owner_email FROM crm_calls c LEFT JOIN "User" u ON u.id = c.owner_id WHERE c.id = $1`, id);
      let inviteResult = null;
      if (b.sendInviteEmail && created) {
        const extraEmails = parseEmailsList(b.inviteEmails || b.invite_emails || []);
        let contactInfo = null;
        if (optStr(b.callForId)) {
          const cfType = String(b.callForType || 'Contact').toLowerCase();
          const tbl = cfType.startsWith('lead') ? 'crm_leads' : 'crm_contacts';
          const [cfRow] = await prisma.$queryRawUnsafe(`SELECT email, phone, mobile FROM ${tbl} WHERE id = $1 LIMIT 1`, optStr(b.callForId)).catch(() => []);
          contactInfo = cfRow || null;
          if (!extraEmails.length && cfRow?.email) extraEmails.push(cfRow.email);
        }
        if (extraEmails.length) {
          inviteResult = await sendCallInviteEmails(created, created.owner_name || 'CRM Host', extraEmails, contactInfo);
        }
      }
      res.status(201).json({ ...created, overlaps, inviteResult });
    } catch (err) { next(err); }
  }

  async updateCall(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_calls WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Call not found.' });

      const b = req.body;
      const startIso = b.startAt !== undefined ? toTimestampIso(b.startAt) : toTimestampIso(existing.start_at);
      const nextStatus = b.callStatus !== undefined ? (optStr(b.callStatus) || existing.call_status) : existing.call_status;
      const nextActive = b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active;

      await prisma.$executeRawUnsafe(
        `UPDATE crm_calls SET
          call_for_type = $2, call_for_id = $3, call_for_label = $4,
          related_type = $5, related_id = $6, related_label = $7,
          call_type = $8, call_status = $9, start_at = $10::timestamptz,
          duration_minutes = $11, owner_id = $12, subject = $13, reminder_minutes = $14,
          call_purpose = $15, call_agenda = $16, call_result = $17, description = $18,
          completed_at = CASE WHEN $9 = 'Completed' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
          is_active = $19, updated_by = $20, updated_at = NOW()
         WHERE id = $1`,
        id,
        b.callForType !== undefined ? optStr(b.callForType) : existing.call_for_type,
        b.callForId !== undefined ? optStr(b.callForId) : existing.call_for_id,
        b.callForLabel !== undefined ? optStr(b.callForLabel) : existing.call_for_label,
        b.relatedType !== undefined ? optStr(b.relatedType) : existing.related_type,
        b.relatedId !== undefined ? optStr(b.relatedId) : existing.related_id,
        b.relatedLabel !== undefined ? optStr(b.relatedLabel) : existing.related_label,
        b.callType !== undefined ? optStr(b.callType) : existing.call_type,
        nextStatus, startIso,
        b.durationMinutes !== undefined ? Math.max(1, optInt(b.durationMinutes) || 30) : existing.duration_minutes,
        b.ownerId !== undefined ? optStr(b.ownerId) : existing.owner_id,
        b.subject !== undefined ? (optStr(b.subject) || existing.subject) : existing.subject,
        b.reminderMinutes !== undefined ? optInt(b.reminderMinutes) : existing.reminder_minutes,
        b.callPurpose !== undefined ? (b.callPurpose && b.callPurpose !== '-None-' ? optStr(b.callPurpose) : null) : existing.call_purpose,
        b.callAgenda !== undefined ? optStr(b.callAgenda) : existing.call_agenda,
        b.callResult !== undefined ? optStr(b.callResult) : existing.call_result,
        b.description !== undefined ? optStr(b.description) : existing.description,
        nextActive, getUserId(req)
      );

      const [updated] = await prisma.$queryRawUnsafe(`SELECT c.*, u.name AS owner_name FROM crm_calls c LEFT JOIN "User" u ON u.id = c.owner_id WHERE c.id = $1`, id);
      if (updated.call_for_id || updated.related_id) {
        await syncUnifiedActivity({
          id, actNo: updated.call_no, activityType: 'Call',
          relatedType: updated.call_for_id ? updated.call_for_type : updated.related_type,
          relatedId: updated.call_for_id || updated.related_id,
          relatedLabel: updated.call_for_label || updated.related_label,
          subject: updated.subject, dueAt: startIso, assignedTo: updated.owner_id, priority: 'Normal',
          status: nextStatus, outcomeNotes: updated.call_result || updated.call_agenda,
          isActive: nextActive, userId: getUserId(req),
        });
      }

      await logCrmAudit(req, 'Call', id, 'UPDATE', `Updated call ${existing.call_no} (${nextStatus})`);
      res.json(updated);
    } catch (err) { next(err); }
  }

  async deactivateCall(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(`UPDATE crm_calls SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, req.params.id, getUserId(req));
      await prisma.$executeRawUnsafe(`UPDATE crm_activities SET is_active = false, updated_at = NOW() WHERE id = $1`, req.params.id).catch(() => {});
      await logCrmAudit(req, 'Call', req.params.id, 'DELETE', 'Soft-deleted call');
      res.json({ ok: true });
    } catch (err) { next(err); }
  }
}

module.exports = new CrmActivitiesController();
