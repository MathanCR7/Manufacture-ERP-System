const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const logger = require('../utilities/logger');
const { notifySecurityEvent } = require('../utilities/securityAlert');

function getCleanIdentifier(req) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const raw = body.identifier || body.username || body.email || '';
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/[\r\n]+/g, ' ').slice(0, 120);
}

function getSafeIpKey(req) {
  const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  return ipKeyGenerator(ip);
}

function buildHandler(scopeLabel) {
  return (req, res, _next, options) => {
    const attemptedIdentifier = getCleanIdentifier(req) || undefined;
    const ip = String(req.ip || req.headers?.['x-forwarded-for'] || '127.0.0.1').split(',')[0].trim();
    const userSuffix = attemptedIdentifier ? ` [user: ${attemptedIdentifier}]` : '';
    const msg = `BRUTE_FORCE_LIMIT_HIT (${scopeLabel}) ${req.method} ${req.originalUrl || req.url} 429${userSuffix}`;

    logger.warn(msg, {
      method: req.method,
      path: req.originalUrl || req.url,
      statusCode: 429,
      ip,
      module: 'security',
      scope: scopeLabel,
      attemptedIdentifier,
      userAgent: req.headers?.['user-agent'] ? String(req.headers['user-agent']).slice(0, 180) : undefined,
    }, 'security');

    // Non-blocking SSE + Email alert (15-min cooldown per IP)
    notifySecurityEvent({
      eventType: 'BRUTE_FORCE_LIMIT_HIT',
      ip,
      attemptedIdentifier,
      path: req.originalUrl || req.url,
      userAgent: req.headers?.['user-agent'],
      scope: scopeLabel,
      requestId: req.requestId,
    }).catch(() => {});

    return res.status(options.statusCode || 429).json({
      error: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      message: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      code: 'TOO_MANY_LOGIN_ATTEMPTS',
    });
  };
}

// Per IP + username/email: blocks brute-forcing a specific account without affecting
// other verified users sharing the same office/factory public IP.
// Successful logins (2xx/3xx) are NEVER counted.
const loginAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const id = getCleanIdentifier(req);
    return `${getSafeIpKey(req)}:${id || '__no_user__'}`;
  },
  handler: buildHandler('ip+user'),
});

// Generous per-IP safety net: stops password-spraying across many usernames from one IP
// while keeping shared office networks comfortable. Successful logins are NEVER counted.
const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => getSafeIpKey(req),
  handler: buildHandler('ip'),
});

module.exports = {
  loginAccountLimiter,
  loginIpLimiter,
};
