/**
 * Drop-in License Check Middleware for isolated ERP Express backends (Node 20.11+).
 * Zero external dependencies — uses built-in fetch() and AbortSignal.timeout().
 *
 * Environment variables required on EACH ERP backend:
 *   BILLING_URL=https://billing.yourdomain.com
 *   BILLING_API_KEY=ebk_...
 *   BILLING_CACHE_TTL_MS=60000          (optional, default 60s)
 *   BILLING_TIMEOUT_MS=4000             (optional, default 4s)
 *   BILLING_MAX_CACHE_ENTRIES=5000      (optional, bounded memory)
 *   BILLING_FAIL_OPEN=false             (optional, default false = fail-closed)
 *
 * Usage:
 *   const { requireLicense } = require('./license');
 *   app.use('/api', yourExistingAuthMiddleware, requireLicense, yourErpRoutes);
 */

const CACHE_TTL_MS = Math.max(5000, Number(process.env.BILLING_CACHE_TTL_MS || 60000));
const REQUEST_TIMEOUT_MS = Math.max(1000, Number(process.env.BILLING_TIMEOUT_MS || 4000));
const MAX_CACHE_ENTRIES = Math.max(100, Number(process.env.BILLING_MAX_CACHE_ENTRIES || 5000));
const FAIL_OPEN = ['true', '1', 'yes'].includes(String(process.env.BILLING_FAIL_OPEN || 'false').toLowerCase());

const cache = new Map();

function pruneCacheIfNeeded() {
  if (cache.size <= MAX_CACHE_ENTRIES) return;
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

function defaultExtractUserId(req) {
  return req.user?.id ?? req.user?.userId ?? req.user?._id ?? req.auth?.userId ?? null;
}

function clearLicenseCache(externalUserId) {
  if (externalUserId !== undefined) {
    cache.delete(String(externalUserId));
  } else {
    cache.clear();
  }
}

async function checkLicenseRemote(externalUserId) {
  const billingUrl = String(process.env.BILLING_URL || '').replace(/\/+$/, '');
  const apiKey = String(process.env.BILLING_API_KEY || '');

  if (!billingUrl || !apiKey) {
    throw new Error('BILLING_URL or BILLING_API_KEY is not configured in this ERP backend .env');
  }

  const response = await fetch(`${billingUrl}/api/license/check`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({ externalUserId: String(externalUserId) }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data.allowed !== 'boolean') {
    const reason = data?.reason || `HTTP_${response.status}`;
    const err = new Error(data?.message || `License server returned HTTP ${response.status}`);
    err.reason = reason;
    err.status = response.status;
    throw err;
  }

  return data;
}

function createLicenseMiddleware({ extractUserId = defaultExtractUserId } = {}) {
  return async function requireLicense(req, res, next) {
    const rawUserId = extractUserId(req);
    if (rawUserId === null || rawUserId === undefined || String(rawUserId).trim() === '') {
      return res.status(401).json({
        allowed: false,
        reason: 'UNAUTHENTICATED',
        message: 'User identity missing before license check.',
      });
    }

    const externalUserId = String(rawUserId).trim();
    const now = Date.now();
    const cached = cache.get(externalUserId);

    if (cached && cached.expiresAt > now) {
      if (!cached.decision.allowed) {
        return res.status(403).json(cached.decision);
      }
      req.license = cached.decision;
      return next();
    }

    try {
      const decision = await checkLicenseRemote(externalUserId);
      pruneCacheIfNeeded();
      cache.set(externalUserId, {
        decision,
        expiresAt: now + CACHE_TTL_MS,
      });

      if (!decision.allowed) {
        return res.status(403).json(decision);
      }
      req.license = decision;
      return next();
    } catch (err) {
      // Central billing server is unreachable, timed out, or returned an invalid API key error.
      if (err.status === 401 || err.reason === 'INVALID_API_KEY') {
        console.error('[LICENSE] Invalid BILLING_API_KEY or unauthorized request:', err.message);
        return res.status(503).json({
          allowed: false,
          reason: 'BILLING_AUTH_FAILED',
          message: 'License verification failed due to billing service configuration error.',
        });
      }

      if (FAIL_OPEN) {
        console.warn(`[LICENSE] Billing server unreachable (${err.message}); BILLING_FAIL_OPEN=true -> allowing user ${externalUserId}`);
        req.license = { allowed: true, reason: 'FAIL_OPEN_OUTAGE', degraded: true };
        return next();
      }

      console.error(`[LICENSE] Billing server unreachable (${err.message}); denying user ${externalUserId} (fail-closed).`);
      return res.status(503).json({
        allowed: false,
        reason: 'BILLING_UNREACHABLE',
        message: 'Unable to verify subscription license right now. Please try again shortly.',
      });
    }
  };
}

const requireLicense = createLicenseMiddleware();

module.exports = {
  requireLicense,
  createLicenseMiddleware,
  clearLicenseCache,
  checkLicenseRemote,
};
