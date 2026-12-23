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
 * permanent running-number folder: /uploads/crm/leads/LD-0001/LD-0001-image-<ts>.<ext>.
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

const sendCrmEmail = async ({ to, subject, html, text, documentType = 'CRM_ACTIVITY', documentNo = 'CRM' }) => {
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
 * Generates the next automatic CRM document number (e.g. LD-0001, QT-0001, SO-0001).
 * Atomically increments crm_sequences inside PostgreSQL.
 */
async function nextCrmNumber(prefix) {
  const currentYear = new Date().getFullYear();
  const rows = await prisma.$queryRawUnsafe(
    `SELECT prefix, next_num, padding, yearly_reset, last_year FROM crm_sequences WHERE prefix = $1`,
    prefix
  );
  if (!rows || rows.length === 0) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO crm_sequences (prefix, label, next_num, padding, yearly_reset, last_year)
       VALUES ($1, $1, 2, 4, true, $2) ON CONFLICT (prefix) DO NOTHING`,
      prefix, currentYear
    );
    return `${prefix}-0001`;
  }
  const seq = rows[0];
  let issuedNum = Number(seq.next_num || 1);
  if (seq.yearly_reset && Number(seq.last_year) !== currentYear) {
    issuedNum = 1;
  }
  const padding = Math.max(3, Math.min(8, Number(seq.padding || 4)));
  await prisma.$executeRawUnsafe(
    `UPDATE crm_sequences SET next_num = $2, last_year = $3, updated_at = NOW() WHERE prefix = $1`,
    prefix, issuedNum + 1, currentYear
  );
  return `${prefix}-${String(issuedNum).padStart(padding, '0')}`;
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
  sendCrmEmail,
  CRM_UPLOADS_ROOT,
  safePathSeg,
  resolveCrmModuleFolder,
  promoteCrmUploadToRecordFolder,
};
