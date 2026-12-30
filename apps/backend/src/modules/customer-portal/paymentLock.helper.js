const crypto = require('crypto');

const PAID_STATUSES = new Set(['PAID', 'SUCCESS']);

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
  if (!db || !db.customerPortalPaymentEvent || typeof db.customerPortalPaymentEvent.create !== 'function') {
    return null;
  }
  try {
    return await db.customerPortalPaymentEvent.create({
      data: {
        id: crypto.randomUUID(),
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
