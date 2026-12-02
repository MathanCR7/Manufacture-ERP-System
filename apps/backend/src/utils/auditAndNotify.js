const prisma = require('../database/prisma');
const { requestContext } = require('../lib/context');
const notificationService = require('../modules/notifications/notifications.service');
const { NOTIFICATION_ROLE_MAP } = require('../modules/notifications/notifications.config');

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'newpassword',
  'oldpassword',
  'confirmpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'secret',
  'pin',
  'otp',
]);

let cachedSystemUserId = null;

/**
 * Recursively redact sensitive credentials or oversized binary/base64 payloads
 * before persisting audit snapshots or notification metadata.
 */
function scrubSensitive(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (typeof value === 'bigint') return value.toString();
  if (depth > 4) return '[Truncated]';
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > 256) {
      return `[DataURL length=${value.length}]`;
    }
    return value.length > 2000 ? `${value.slice(0, 2000)}...` : value;
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && typeof value.toJSON === 'function') {
    const jsonVal = value.toJSON();
    return typeof jsonVal === 'object' && jsonVal !== null ? scrubSensitive(jsonVal, depth + 1) : jsonVal;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => scrubSensitive(item, depth + 1)).filter((v) => v !== undefined);
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        const cleaned = scrubSensitive(v, depth + 1);
        if (cleaned !== undefined) {
          out[k] = cleaned;
        }
      }
    }
    return out;
  }
  return value;
}

/**
 * Resolve a valid AuditLog.userId (FK -> users.id) plus human-readable actor metadata.
 */
async function resolveActor(req, prismaClient = prisma) {
  const user = req?.user;
  if (user?.id) {
    return {
      userId: user.id,
      actorName: user.name || user.username || user.email || 'Staff',
      actorRole: user.role || 'SYSTEM',
      actorType: 'STAFF',
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || '127.0.0.1',
    };
  }

  const customer = req?.customer || req?.customerPortal?.customer || req?.customerPortal;
  if (!cachedSystemUserId) {
    try {
      const admin = await prismaClient.user.findFirst({
        where: { role: 'MAIN_MASTER', isActive: true },
        select: { id: true },
      }) || await prismaClient.user.findFirst({ select: { id: true } });
      cachedSystemUserId = admin?.id || null;
    } catch (_) {
      cachedSystemUserId = null;
    }
  }

  if (customer) {
    return {
      userId: cachedSystemUserId,
      actorName: customer.name || customer.companyName || customer.contactPerson || customer.customerName || req?.customerPortal?.username || customer.username || 'Customer',
      actorRole: 'CUSTOMER_PORTAL',
      actorType: 'CUSTOMER',
      customerId: req?.customerPortal?.customerId || customer.id || customer.customerId || null,
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || '127.0.0.1',
    };
  }

  return {
    userId: cachedSystemUserId,
    actorName: 'System',
    actorRole: 'SYSTEM',
    actorType: 'SYSTEM',
    ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || '127.0.0.1',
  };
}

/**
 * Persist an AuditLog entry safely without breaking the caller's transaction/response.
 */
async function recordAudit({
  req,
  action,
  tableName,
  recordId,
  oldValue = null,
  newValue = null,
  prismaClient = prisma,
  markContext = true,
}) {
  try {
    const actor = await resolveActor(req, prismaClient);
    if (!actor.userId) return null;

    const enrichedNew = newValue && typeof newValue === 'object' && !Array.isArray(newValue)
      ? {
          ...scrubSensitive(newValue),
          ...(actor.actorType === 'CUSTOMER' ? { _actorType: 'CUSTOMER', _actorName: actor.actorName, _customerId: actor.customerId } : {}),
        }
      : scrubSensitive(newValue);

    const created = await prismaClient.auditLog.create({
      data: {
        userId: actor.userId,
        action: String(action || 'UPDATE').slice(0, 80),
        tableName: String(tableName || 'System').slice(0, 80),
        recordId: String(recordId || 'N/A').slice(0, 120),
        oldValue: oldValue !== null && oldValue !== undefined ? scrubSensitive(oldValue) : undefined,
        newValue: enrichedNew !== null && enrichedNew !== undefined ? enrichedNew : undefined,
        ip: String(actor.ipAddress || '127.0.0.1').slice(0, 64),
      },
    });

    if (markContext) {
      const store = requestContext.getStore();
      if (store) store.auditLogged = true;
    }
    return created;
  } catch (err) {
    console.error('[AuditAndNotify] recordAudit error:', err.message);
    return null;
  }
}

/**
 * Persist and SSE-broadcast an operational Notification safely.
 */
async function emitActivityNotification({
  type,
  req,
  referenceType,
  referenceId,
  message,
  metadata = {},
  recipientRoles,
  senderRole,
  prismaClient = prisma,
  markContext = true,
}) {
  try {
    const actor = await resolveActor(req, prismaClient);
    const roles = recipientRoles || NOTIFICATION_ROLE_MAP[type] || ['MAIN_MASTER', 'SUPERVISOR'];

    const notif = await notificationService.createNotification({
      type,
      recipient_roles: roles,
      sender_role: senderRole || actor.actorRole || 'SYSTEM',
      sender_id: actor.userId || 'system',
      reference_type: referenceType || type,
      reference_id: String(referenceId || 'SYSTEM'),
      message,
      metadata: scrubSensitive({
        ...metadata,
        actorName: metadata?.actorName || actor.actorName,
        actorRole: metadata?.actorRole || actor.actorRole,
      }),
    }, prismaClient);

    if (markContext) {
      const store = requestContext.getStore();
      if (store) store.notifLogged = true;
    }
    return notif;
  } catch (err) {
    console.error(`[AuditAndNotify] emitActivityNotification(${type}) error:`, err.message);
    return null;
  }
}

/**
 * Convenience helper to record BOTH an AuditLog entry and a live Notification together.
 */
async function emitModuleEvent({
  req,
  action,
  tableName,
  recordId,
  oldValue = null,
  newValue = null,
  notificationType,
  referenceType,
  referenceId,
  message,
  metadata = {},
  recipientRoles,
  prismaClient = prisma,
  skipAudit = false,
}) {
  const results = { audit: null, notification: null };
  if (!skipAudit && action && tableName) {
    results.audit = await recordAudit({
      req,
      action,
      tableName,
      recordId: recordId || referenceId,
      oldValue,
      newValue,
      prismaClient,
    });
  }
  if (notificationType && message) {
    results.notification = await emitActivityNotification({
      type: notificationType,
      req,
      referenceType: referenceType || tableName,
      referenceId: referenceId || recordId,
      message,
      metadata,
      recipientRoles,
      prismaClient,
    });
  }
  return results;
}

module.exports = {
  scrubSensitive,
  resolveActor,
  recordAudit,
  emitActivityNotification,
  emitModuleEvent,
};
