const prisma = require('./prisma');

function getClientIp(req) {
  if (!req) return null;
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || null;
}

async function logAudit({
  req = null,
  admin = null,
  adminId = null,
  adminUsername = null,
  action,
  entityType,
  entityId = null,
  details = null,
  tx = prisma,
}) {
  try {
    await tx.auditLog.create({
      data: {
        adminId: adminId || admin?.id || req?.admin?.id || null,
        adminUsername: adminUsername || admin?.username || req?.admin?.username || null,
        action,
        entityType,
        entityId: entityId ? String(entityId) : null,
        details: details || undefined,
        ipAddress: getClientIp(req),
        userAgent: req?.headers?.['user-agent'] ? String(req.headers['user-agent']).slice(0, 300) : null,
      },
    });
  } catch (err) {
    // Do not break business operations if audit logging fails unexpectedly, but log to stderr.
    console.error('[AUDIT_LOG_ERROR]', action, entityType, err.message);
  }
}

module.exports = { logAudit, getClientIp };
