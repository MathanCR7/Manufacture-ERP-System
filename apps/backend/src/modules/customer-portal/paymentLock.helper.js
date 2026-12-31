const crypto = require('crypto');

const PAID_STATUSES = new Set(['PAID', 'SUCCESS']);

function resolvePaymentLogLevel(eventType) {
  const et = String(eventType || '').toUpperCase();
  if (et.includes('INVALID_SIGNATURE') || et.includes('AMOUNT_MISMATCH')) return 'error';
  if (et.includes('FAILED') || et.includes('DROPPED') || et.includes('BLOCKED') || et.includes('CANCELLED')) return 'warn';
  return 'info';
}

function writePaymentSystemLog(payload) {
  try {
    const logger = require('../../utilities/logger');
    const level = resolvePaymentLogLevel(payload.eventType);
    const amountLabel = payload.amount !== null && payload.amount !== undefined
      ? ` ₹${Number(payload.amount).toFixed(2)}`
      : '';
    const refLabel = payload.reference ? ` [Ref: ${payload.reference}]` : '';
    const orderLabel = payload.orderNumber || payload.portalOrderId || 'unknown';
    const summary = `[PAYMENT:${payload.eventType}] Order ${orderLabel}${amountLabel}${refLabel}${payload.message ? ` — ${payload.message}` : ''}`;
    const meta = {
      portalOrderId: payload.portalOrderId,
      paymentId: payload.paymentId,
      orderNumber: payload.orderNumber,
      eventType: payload.eventType,
      source: payload.source,
      previousStatus: payload.previousStatus,
      nextStatus: payload.nextStatus,
      amount: payload.amount,
      actorId: payload.actorId,
      actorName: payload.actorName,
      ip: payload.ipAddress,
      reference: payload.reference,
      ...(payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {})
    };
    if (level === 'error' && typeof logger.error === 'function') {
      logger.error(summary, meta, 'payments');
    } else if (level === 'warn' && typeof logger.warn === 'function') {
      logger.warn(summary, meta, 'payments');
    } else if (typeof logger.info === 'function') {
      logger.info(summary, meta, 'payments');
    }
  } catch (_) {
    // never disrupt payment flow if file logger is unavailable (e.g. unit tests)
  }
}

function isPaidPaymentStatus(status) {
  return PAID_STATUSES.has(String(status || '').trim().toUpperCase());
}

/**
 * Enforces the permanent PAID immutability rule:
 * Once an order (portal or ERP sale/invoice) is marked PAID / SUCCESS (or paymentLocked === true),
 * it can NEVER be reverted to UNPAID, PENDING, PARTIAL, or FAILED.
 */
function assertPaymentStatusNotDowngraded({ currentStatus, currentLocked = false, nextStatus, currentPaidAmount = 0, nextPaidAmount = undefined }) {
  const locked = Boolean(currentLocked) || isPaidPaymentStatus(currentStatus);
  if (!locked) {
    return { allowed: true };
  }

  if (nextStatus !== undefined && nextStatus !== null && String(nextStatus).trim() !== '' && !isPaidPaymentStatus(nextStatus)) {
    return {
      allowed: false,
      code: 'PAYMENT_LOCKED_PAID',
      reason: 'This order is already PAID and locked. Once payment is received, status cannot be changed back to Unpaid, Pending, or Partial.'
    };
  }

  if (nextPaidAmount !== undefined && nextPaidAmount !== null && nextPaidAmount !== '') {
    const prev = Math.round(Number(currentPaidAmount || 0) * 100);
    const next = Math.round(Number(nextPaidAmount || 0) * 100);
    if (Number.isFinite(prev) && Number.isFinite(next) && next < prev) {
      return {
        allowed: false,
        code: 'PAYMENT_AMOUNT_LOCKED',
        reason: 'Paid amount on a locked PAID order cannot be reduced.'
      };
    }
  }

  return { allowed: true };
}

function getClientMeta(req) {
  if (!req) return { ipAddress: null, userAgent: null };
  const rawIp = req.headers?.['x-forwarded-for'] || req.ip || req.socket?.remoteAddress || '';
  const ipAddress = String(rawIp).split(',')[0].trim().slice(0, 64) || null;
  const userAgent = req.headers?.['user-agent'] ? String(req.headers['user-agent']).slice(0, 250) : null;
  return { ipAddress, userAgent };
}

async function recordPaymentEvent(db, {
  portalOrderId,
  paymentId = null,
  orderNumber = null,
  eventType,
  source = 'SYSTEM',
  previousStatus = null,
  nextStatus = null,
  amount = null,
  actorId = null,
  actorName = null,
  ipAddress = null,
  userAgent = null,
  reference = null,
  message = null,
  metadata = null
}) {
  const logPayload = {
    portalOrderId,
    paymentId,
    orderNumber,
    eventType,
    source,
    previousStatus,
    nextStatus,
    amount: amount !== null && amount !== undefined ? Number(Number(amount).toFixed(2)) : null,
    actorId: actorId ? String(actorId) : null,
    actorName: actorName ? String(actorName).slice(0, 120) : null,
    ipAddress,
    userAgent,
    reference: reference ? String(reference).slice(0, 120) : null,
    message: message ? String(message).slice(0, 500) : null,
    metadata: metadata || undefined
  };

  // Mirror EVERY payment lifecycle event (PAID, FAILED, USER_DROPPED, INVALID_SIGNATURE,
  // AMOUNT_MISMATCH, COD, BANK_TRANSFER, BLOCKED_PAID_TO_UNPAID) into /admin/system-logs -> payments.
  writePaymentSystemLog(logPayload);

  // Pre-order online checkout intents do not have a portalOrderId yet (FK requires an existing order).
  // They are fully audited in customer_portal_checkout_intents + /admin/system-logs -> payments.
  if (!portalOrderId || !db || !db.customerPortalPaymentEvent || typeof db.customerPortalPaymentEvent.create !== 'function') {
    return null;
  }
  try {
    return await db.customerPortalPaymentEvent.create({
      data: {
        id: crypto.randomUUID(),
        ...logPayload
      }
    });
  } catch (err) {
    console.warn('[recordPaymentEvent] Warning:', err?.message || err);
    return null;
  }
}

module.exports = {
  isPaidPaymentStatus,
  assertPaymentStatusNotDowngraded,
  getClientMeta,
  recordPaymentEvent
};
