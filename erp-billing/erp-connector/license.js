/**
 * Drop-in License Check Middleware for isolated ERP Express backends (Node 20.11+).
 * Zero external dependencies — uses built-in fetch() and AbortSignal.timeout().
 *
 * Caching & Outage Behavior:
 *   - Fresh cache: 60 seconds (BILLING_CACHE_TTL_MS=60000).
 *   - Fallback cache: up to 15 minutes (BILLING_FALLBACK_TTL_MS=900000) if the central
 *     billing server is unreachable or times out AND the user's last known decision
 *     was allowed: true. After 15 minutes (or with no cached allow), denies access (503).
 *   - Invalid API key (401): ALWAYS fails closed (503 BILLING_AUTH_FAILED).
 *
 * Environment variables required on EACH ERP backend:
 *   BILLING_URL=https://billing.leonex.net
 *   BILLING_API_KEY=ebk_...
 *   BILLING_CACHE_TTL_MS=60000          (optional, default 60s)
 *   BILLING_FALLBACK_TTL_MS=900000      (optional, default 15 min)
 *   BILLING_TIMEOUT_MS=4000             (optional, default 4s)
 *   BILLING_MAX_CACHE_ENTRIES=5000      (optional, bounded memory)
 */

function getConfig() {
  return {
    cacheTtlMs: Math.max(5000, Number(process.env.BILLING_CACHE_TTL_MS || 60000)),
    fallbackTtlMs: Math.max(0, Number(process.env.BILLING_FALLBACK_TTL_MS ?? 900000)),
    timeoutMs: Math.max(1000, Number(process.env.BILLING_TIMEOUT_MS || 4000)),
    maxCacheEntries: Math.max(100, Number(process.env.BILLING_MAX_CACHE_ENTRIES || 5000)),
  };
}

const cache = new Map();

function pruneCacheIfNeeded(maxEntries, fallbackTtlMs) {
  if (cache.size <= maxEntries) return;
  const now = Date.now();
  for (const [key, entry] of cache.entries()) {
    const staleDeadline = entry.fetchedAt + Math.max(entry.ttlMs, fallbackTtlMs);
    if (staleDeadline <= now) cache.delete(key);
  }
  while (cache.size > maxEntries) {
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
  const { timeoutMs } = getConfig();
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
    signal: AbortSignal.timeout(timeoutMs),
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

    const { cacheTtlMs, fallbackTtlMs, maxCacheEntries } = getConfig();
    const externalUserId = String(rawUserId).trim();
    const now = Date.now();
    const cached = cache.get(externalUserId);

    // 1. Fresh 60-second cache hit
    if (cached && cached.expiresAt > now) {
      if (!cached.decision.allowed) {
        return res.status(403).json(cached.decision);
      }
      req.license = cached.decision;
      return next();
    }

    // 2. Call central billing API
    try {
      const decision = await checkLicenseRemote(externalUserId);
      pruneCacheIfNeeded(maxCacheEntries, fallbackTtlMs);
      cache.set(externalUserId, {
        decision,
        fetchedAt: now,
        ttlMs: cacheTtlMs,
        expiresAt: now + cacheTtlMs,
      });

      if (!decision.allowed) {
        return res.status(403).json(decision);
      }
      req.license = decision;
      return next();
    } catch (err) {
      // Invalid API key always fails closed immediately
      if (err.status === 401 || err.reason === 'INVALID_API_KEY') {
        console.error('[LICENSE] Invalid BILLING_API_KEY:', err.message);
        return res.status(503).json({
          allowed: false,
          reason: 'BILLING_AUTH_FAILED',
          message: 'License verification failed due to billing service configuration error.',
        });
      }

      // 3. 15-minute stale-allow fallback when central billing server is unreachable
      if (
        cached &&
        cached.decision?.allowed === true &&
        fallbackTtlMs > 0 &&
        now - cached.fetchedAt <= fallbackTtlMs
      ) {
        console.warn(
          `[LICENSE] Billing server unreachable (${err.message}); serving cached allow for user ${externalUserId} (within ${Math.round(
            fallbackTtlMs / 60000
          )}m fallback window).`
        );
        req.license = { ...cached.decision, staleFallback: true };
        return next();
      }

      console.error(`[LICENSE] Billing server unreachable (${err.message}); denying user ${externalUserId}.`);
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
