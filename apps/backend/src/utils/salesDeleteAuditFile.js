const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_AUDIT_DIR = path.join(__dirname, '../../audit');
const DEFAULT_AUDIT_FILE = path.join(DEFAULT_AUDIT_DIR, 'deleted-sales-orders.jsonl');

function getAuditFilePath(customPath = null) {
  if (customPath) return customPath;
  if (process.env.SALES_DELETE_AUDIT_FILE) {
    return path.resolve(process.env.SALES_DELETE_AUDIT_FILE);
  }
  return DEFAULT_AUDIT_FILE;
}

function formatIstTimestamp(dateInput = new Date()) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

/**
 * Append a structured deleted Quotation / Sales Order record to the persistent JSONL audit file.
 */
async function appendDeletedOrderAuditRecord(entry = {}, customPath = null) {
  const filePath = getAuditFilePath(customPath);
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });

  const now = entry.deletedAtIso ? new Date(entry.deletedAtIso) : new Date();
  const payload = {
    auditId: entry.auditId || `DEL-ORD-${crypto.randomUUID()}`,
    deletedAtIso: now.toISOString(),
    deletedAtIst: entry.deletedAtIst || formatIstTimestamp(now),
    documentType: entry.documentType || entry.recordSnapshot?.type || 'Sales Order',
    orderId: entry.orderId || entry.recordSnapshot?.id || null,
    docNo: entry.docNo || entry.recordSnapshot?.docNo || entry.recordSnapshot?.referenceNo || null,
    referenceNo: entry.referenceNo || entry.recordSnapshot?.referenceNo || null,
    customerId: entry.customerId || entry.recordSnapshot?.customerId || null,
    customerName: entry.customerName || entry.recordSnapshot?.customerName || 'Customer',
    grandTotal: Number(entry.grandTotal ?? entry.recordSnapshot?.grandTotal ?? 0),
    deletedBy: entry.deletedBy || { id: null, name: 'System', email: null, role: 'SYSTEM' },
    ipAddress: entry.ipAddress || '127.0.0.1',
    reason: entry.reason ? String(entry.reason).trim() : '',
    conflictChecks: entry.conflictChecks || { passed: true },
    stockImpact: entry.stockImpact || { waitingQtyRemoved: 0, reservedQtyReleased: 0, affectedProducts: [] },
    recordSnapshot: entry.recordSnapshot || null,
  };

  await fs.promises.appendFile(filePath, `${JSON.stringify(payload)}\n`, 'utf8');
  return { filePath, record: payload };
}

/**
 * Read deleted Quotation / Sales Order records from the persistent audit file (newest first).
 */
async function readDeletedOrderAuditRecords({
  limit = 200,
  type = 'ALL',
  search = '',
  auditFilePath = null,
} = {}) {
  const filePath = getAuditFilePath(auditFilePath);
  let raw = '';
  try {
    raw = await fs.promises.readFile(filePath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { records: [], total: 0, auditFilePath: filePath };
    }
    throw err;
  }

  const lines = raw
    .split(/\r?\n/)
    .map((ln) => ln.trim())
    .filter(Boolean);

  const parsed = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const obj = JSON.parse(lines[i]);
      if (obj && typeof obj === 'object') {
        parsed.push(obj);
      }
    } catch (_) {
      // Skip malformed legacy lines cleanly
    }
  }

  const normalizedType = String(type || 'ALL').trim().toUpperCase();
  const q = String(search || '').trim().toLowerCase();

  const filtered = parsed.filter((rec) => {
    if (normalizedType !== 'ALL') {
      const recType = String(rec.documentType || '').trim().toUpperCase();
      if (normalizedType === 'QUOTATION' && recType !== 'QUOTATION') return false;
      if ((normalizedType === 'SALES ORDER' || normalizedType === 'SALES_ORDER') && recType !== 'SALES ORDER') return false;
    }
    if (q) {
      const haystack = [
        rec.docNo,
        rec.referenceNo,
        rec.customerName,
        rec.documentType,
        rec.reason,
        rec.deletedBy?.name,
        rec.deletedBy?.email,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));
  return {
    records: filtered.slice(0, safeLimit),
    total: filtered.length,
    auditFilePath: filePath,
  };
}

module.exports = {
  getAuditFilePath,
  formatIstTimestamp,
  appendDeletedOrderAuditRecord,
  readDeletedOrderAuditRecords,
};
