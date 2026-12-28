const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../database/prisma');
const { checkUserBillingStatus, DEFAULT_CONTACT } = require('./billingLicense');

async function fetchDbUserAuthState(id) {
  try {
    return await prisma.user.findUnique({
      where: { id },
      select: { ipAddress: true, isActive: true, hasAppAccess: true, tokenVersion: true, passwordChangedAt: true }
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (
      err?.code === 'P2022' ||
      /tokenVersion|passwordChangedAt|token_version|password_changed_at|Unknown field/i.test(msg) ||
      /does not exist/i.test(msg)
    ) {
      const baseUser = await prisma.user.findUnique({
        where: { id },
        select: { ipAddress: true, isActive: true }
      });
      if (!baseUser) return null;
      let tokenVersion = 0;
      let passwordChangedAt = null;
      let hasAppAccess = true;
      try {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT token_version AS "tokenVersion", password_changed_at AS "passwordChangedAt", has_app_access AS "hasAppAccess" FROM "User" WHERE id = $1 LIMIT 1`,
          id
        );
        if (Array.isArray(rows) && rows[0]) {
          tokenVersion = Number(rows[0].tokenVersion ?? 0);
          passwordChangedAt = rows[0].passwordChangedAt || null;
          hasAppAccess = rows[0].hasAppAccess !== false;
        }
      } catch {
        try {
          const rows = await prisma.$queryRawUnsafe(
            `SELECT token_version AS "tokenVersion", password_changed_at AS "passwordChangedAt" FROM "User" WHERE id = $1 LIMIT 1`,
            id
          );
          if (Array.isArray(rows) && rows[0]) {
            tokenVersion = Number(rows[0].tokenVersion ?? 0);
            passwordChangedAt = rows[0].passwordChangedAt || null;
          }
        } catch {}
      }
      return { ...baseUser, hasAppAccess, tokenVersion, passwordChangedAt };
    }
    throw err;
  }
}

const authMiddleware = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  let token = authHeader && authHeader.split(' ')[1];

  if (!token && req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    req.user = decoded;
    
    // SUPERVISOR access rules:
    // - HRM: view-only everywhere, EXCEPT self check-in/out, own leave apply/edit/delete, and leave approve/reject
    // - CRM: view all AND create / edit / update (POST/PUT/PATCH)
    // - Other modules: view-only (except own profile/logout/notifications)
    const { id, role } = decoded;
    if (role === 'SUPERVISOR' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const path = req.originalUrl.split('?')[0];
      const isCrmEdit = ['POST', 'PUT', 'PATCH'].includes(req.method) && /^\/api\/crm(\/|$)/.test(path);
      const allowedSupervisorMutations = [
        /^\/api\/auth\/logout$/,
        /^\/api\/attendance\/check-in$/,
        /^\/api\/attendance\/check-out$/,
        /^\/api\/hrm\/attendance\/check-in$/,
        /^\/api\/hrm\/attendance\/check-out$/,
        /^\/api\/hrm\/leave-requests$/,
        /^\/api\/hrm\/leave-requests\/[^/]+$/,
        /^\/api\/hrm\/leave-requests\/[^/]+\/review$/,
        /^\/api\/hrm\/announcements$/,
        /^\/api\/hrm\/announcements\/mark-viewed$/,
        /^\/api\/hrm\/announcements\/[^/]+\/view$/,
        /^\/api\/users\/profile$/,
        /^\/api\/users\/request-password-change$/,
        /^\/api\/notifications\/seen-all$/,
        /^\/api\/notifications\/[^/]+\/seen$/
      ];
      const isAllowed = isCrmEdit || allowedSupervisorMutations.some(regex => regex.test(path));
      if (!isAllowed) {
        return res.status(403).json({ error: 'View-only Mode: Supervisors are not allowed to make edits here.' });
      }
    }

    // Verify user account still exists, is active, and password/session tokenVersion is still current
    const dbUser = await fetchDbUserAuthState(id);

    if (!dbUser || !dbUser.isActive || dbUser.hasAppAccess === false) {
      return res.status(403).json({
        error: 'Your account has been deactivated. Please contact the administrator to renew or reactivate access.',
        code: 'ACCOUNT_DEACTIVATED',
        contact: DEFAULT_CONTACT
      });
    }

    const cleanReqPath = req.originalUrl.split('?')[0];
    if (cleanReqPath !== '/api/auth/logout') {
      const billing = await checkUserBillingStatus(id);
      if (!billing.allowed) {
        return res.status(403).json({
          error: billing.message || 'Subscription renewal required. Please contact the administrator.',
          code: billing.reason === 'USER_INACTIVE' ? 'ACCOUNT_DEACTIVATED' : `BILLING_${billing.reason}`,
          contact: billing.contact || DEFAULT_CONTACT
        });
      }
    }

    const dbTokenVersion = Number(dbUser.tokenVersion ?? 0);
    const hasTokenVersionClaim = decoded.tokenVersion !== undefined && decoded.tokenVersion !== null;
    const isVersionMismatch = hasTokenVersionClaim
      ? Number(decoded.tokenVersion) !== dbTokenVersion
      : dbTokenVersion > 0;
    const isLegacyBeforePasswordChange =
      !hasTokenVersionClaim &&
      dbUser.passwordChangedAt &&
      typeof decoded.iat === 'number' &&
      decoded.iat * 1000 <= new Date(dbUser.passwordChangedAt).getTime();

    if (isVersionMismatch || isLegacyBeforePasswordChange) {
      return res.status(401).json({
        error: 'Your password was updated. Please sign in again with your new password.',
        code: 'PASSWORD_CHANGED_SESSION_REVOKED'
      });
    }

    // MAIN_MASTER and SUPERVISOR bypass IP Lock entirely
    if (role !== 'MAIN_MASTER' && role !== 'SUPERVISOR') {
      // If an IP lock is defined in the database
      if (dbUser.ipAddress && dbUser.ipAddress.trim() !== '') {
        const rawForwarded = req.headers['x-forwarded-for'];
        const requestIp = (typeof rawForwarded === 'string' ? rawForwarded.split(',')[0].trim() : null) || req.socket.remoteAddress || req.ip || '';
        
        // Clean up IP string (IPv6 loopback ::1, IPv4-mapped IPv6 ::ffff:127.0.0.1, etc.)
        const normalizedReqIp = requestIp.replace(/^.*:/, ''); 
        const normalizedDbIp = dbUser.ipAddress.replace(/^.*:/, '');

        if (normalizedReqIp !== normalizedDbIp && requestIp !== dbUser.ipAddress) {
          return res.status(403).json({ 
            error: 'Access denied: Unauthorized IP Address.',
            details: process.env.NODE_ENV === 'development' ? `Expected ${dbUser.ipAddress}, got ${requestIp}` : undefined
          });
        }
      }
    }

    next();
  } catch (ex) {
    if (ex.name === 'JsonWebTokenError' || ex.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }
    console.error('Auth Middleware Error:', ex);
    res.status(500).json({ error: 'Internal server error during authentication.' });
  }
};

module.exports = authMiddleware;
