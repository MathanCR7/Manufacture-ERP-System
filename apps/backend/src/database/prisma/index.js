const { PrismaClient } = require('@prisma/client');
const { requestContext } = require('../../lib/context');
const logger = require('../../utilities/logger');

const prisma = new PrismaClient();

const excludedTables = ['AuditLog', 'UserSessionLog', 'Notification'];
const SENSITIVE_FIELDS = new Set([
  'password',
  'passwordHash',
  'newPassword',
  'oldPassword',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'pin',
  'otp',
]);

let cachedAdminUserId = null;

function redactObject(obj, depth = 0) {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'function' || typeof obj === 'symbol') return undefined;
  if (typeof obj === 'bigint') return obj.toString();
  if (depth > 4) return '[Truncated]';
  if (obj instanceof Date) return obj.toISOString();
  if (typeof obj === 'object' && typeof obj.toJSON === 'function') {
    const jsonVal = obj.toJSON();
    return typeof jsonVal === 'object' && jsonVal !== null ? redactObject(jsonVal, depth + 1) : jsonVal;
  }
  if (Array.isArray(obj)) {
    return obj.slice(0, 40).map((v) => redactObject(v, depth + 1)).filter((v) => v !== undefined);
  }
  if (typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE_FIELDS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        const cleaned = redactObject(v, depth + 1);
        if (cleaned !== undefined) {
          out[k] = cleaned;
        }
      }
    }
    return out;
  }
  return obj;
}

async function resolveAuditUserId(req) {
  if (req?.user?.id) return req.user.id;
  if (!req?.customer && !req?.customerPortal) return null;
  if (cachedAdminUserId) return cachedAdminUserId;
  try {
    const admin = await prisma.user.findFirst({
      where: { role: 'MAIN_MASTER', isActive: true },
      select: { id: true },
    }) || await prisma.user.findFirst({ select: { id: true } });
    cachedAdminUserId = admin?.id || null;
  } catch (_) {
    cachedAdminUserId = null;
  }
  return cachedAdminUserId;
}

const extendedPrisma = prisma.$extends({
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        const store = requestContext.getStore();

        // Track explicit AuditLog / Notification writes so fallback middleware does not duplicate
        if (model === 'AuditLog' && operation === 'create') {
          if (store) store.auditLogged = true;
          return query(args);
        }
        if (model === 'Notification' && operation === 'create') {
          if (store) store.notifLogged = true;
          return query(args);
        }

        if (excludedTables.includes(model)) return query(args);

        const req = store?.req;
        const userId = await resolveAuditUserId(req);
        const ip = String(req?.ip || req?.headers?.['x-forwarded-for'] || '127.0.0.1').slice(0, 64);

        if (['create', 'update', 'delete', 'upsert'].includes(operation) && userId) {
          let oldValue = null;

          if (operation === 'update' || operation === 'delete' || operation === 'upsert') {
            try {
              const camelModel = model.charAt(0).toLowerCase() + model.slice(1);
              if (prisma[camelModel]?.findUnique && args?.where) {
                oldValue = await prisma[camelModel].findUnique({ where: args.where });
              }
            } catch (_) {
              oldValue = null;
            }
          }

          const result = await query(args);

          try {
            const actionName = operation === 'upsert'
              ? (oldValue ? 'UPDATE' : 'CREATE')
              : operation.toUpperCase();
            const recordId = String(result?.id || args?.where?.id || 'UNKNOWN').slice(0, 120);
            const portalActor = req?.customer || req?.customerPortal?.customer || req?.customerPortal;
            const portalMeta = portalActor ? {
              _actorType: 'CUSTOMER',
              _actorName: portalActor.name || portalActor.companyName || portalActor.contactPerson || req?.customerPortal?.username || portalActor.username || 'Customer',
              _customerId: req?.customerPortal?.customerId || portalActor.id || null,
            } : {};
            const cleanNew = operation === 'delete'
              ? {
                  deleted: true,
                  ...portalMeta,
                }
              : {
                  ...redactObject(result || {}),
                  ...portalMeta,
                };

            await prisma.auditLog.create({
              data: {
                userId,
                action: actionName,
                tableName: model,
                recordId,
                oldValue: oldValue ? redactObject(oldValue) : undefined,
                newValue: cleanNew,
                ip,
              }
            });

            if (store) store.auditLogged = true;
            logger.info(`DB ${actionName} ${model} (${recordId})`, { model, action: actionName, recordId }, 'database');
          } catch (err) {
            logger.warn(`AuditLog insertion failed for ${model}: ${err.message}`, { model, operation, error: err }, 'database');
            console.error('AuditLog insertion failed:', err.message);
          }

          return result;
        }

        return query(args);
      }
    }
  }
});

module.exports = extendedPrisma;
