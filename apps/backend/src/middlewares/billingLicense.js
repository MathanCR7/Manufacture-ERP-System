/**
 * Billing License Check Helper for Manufacturing ERP backend.
 * Zero external dependencies — uses Node built-in fetch().
 *
 * - If BILLING_URL or BILLING_API_KEY is unset (e.g. local dev), gracefully skips.
 * - Fresh cache: 60 seconds (BILLING_CACHE_TTL_MS=60000).
 * - Outage fallback: up to 15 minutes (BILLING_FALLBACK_TTL_MS=900000) for previously
 *   allowed users if the central billing portal is unreachable.
 * - Stale-while-revalidate: previously allowed users get instant (<1ms) responses
 *   within the fallback window while a single deduplicated background refresh runs.
 * - Outage backoff (circuit breaker): after a timeout/failure, skips blocking calls
 *   for BILLING_OUTAGE_BACKOFF_MS (default 60000ms) so endpoints don't stall 3.5s.
 */

const DEFAULT_CONTACT = {
  email: process.env.SUPPORT_EMAIL || 'mathansethupathy@gmail.com',
  phone: process.env.SUPPORT_PHONE || '9360163523',
  whatsapp: process.env.SUPPORT_WHATSAPP || '9360163523',
};

const cache = new Map();
const inFlight = new Map();
const keyEpochs = new Map();
let globalEpoch = 0;
let outageUntil = 0;
let lastBillingUrl = '';

function getConfig() {
  return {
    billingUrl: String(process.env.BILLING_URL || '').replace(/\/+$/, ''),
    apiKey: String(process.env.BILLING_API_KEY || ''),
    cacheTtlMs: Math.max(5000, Number(process.env.BILLING_CACHE_TTL_MS || 60000)),
    fallbackTtlMs: Math.max(0, Number(process.env.BILLING_FALLBACK_TTL_MS ?? 900000)),
    timeoutMs: Math.max(1000, Number(process.env.BILLING_TIMEOUT_MS || 3500)),
    outageBackoffMs: Math.max(5000, Number(process.env.BILLING_OUTAGE_BACKOFF_MS ?? 60000)),
  };
}

function isConfigured() {
  const { billingUrl, apiKey } = getConfig();
  return Boolean(billingUrl && apiKey);
}

function getKeyEpoch(key) {
  return (keyEpochs.get(key) || 0) + globalEpoch;
}

function clearBillingCache(userId) {
  if (userId !== undefined) {
    const key = String(userId);
    cache.delete(key);
    inFlight.delete(key);
    keyEpochs.set(key, (keyEpochs.get(key) || 0) + 1);
  } else {
    cache.clear();
    inFlight.clear();
    keyEpochs.clear();
    globalEpoch += 1;
    outageUntil = 0;
  }
}

function buildFallbackOrDegraded(cached, now, fallbackTtlMs) {
  if (cached && cached.decision?.allowed === true && now - cached.fetchedAt <= fallbackTtlMs) {
    return { ...cached.decision, staleFallback: true };
  }
  if (String(process.env.BILLING_FAIL_CLOSED || 'false').toLowerCase() === 'true') {
    return {
      allowed: false,
      reason: 'BILLING_UNREACHABLE',
      message: 'Unable to verify subscription status right now. Please try again shortly.',
      contact: DEFAULT_CONTACT,
    };
  }
  return { allowed: true, degraded: true };
}

function fetchAndCache(key, cached, config) {
  if (inFlight.has(key)) return inFlight.get(key);

  const { billingUrl, apiKey, cacheTtlMs, fallbackTtlMs, timeoutMs, outageBackoffMs } = config;
  const startEpoch = getKeyEpoch(key);

  const promise = (async () => {
    try {
      const res = await fetch(`${billingUrl}/api/license/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
        body: JSON.stringify({ externalUserId: key }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data.allowed !== 'boolean') {
        throw new Error(data?.message || `License server HTTP ${res.status}`);
      }

      outageUntil = 0;

      const decision = {
        ...data,
        contact: data.contact || DEFAULT_CONTACT,
      };
      // Only populate cache if clearBillingCache() was not invoked while this fetch was in flight.
      if (getKeyEpoch(key) === startEpoch) {
        if (cache.size > 5000) {
          const oldest = cache.keys().next().value;
          cache.delete(oldest);
          keyEpochs.delete(oldest);
        }
        const now = Date.now();
        cache.set(key, { decision, fetchedAt: now, expiresAt: now + cacheTtlMs });
      }
      return decision;
    } catch (err) {
      const now = Date.now();
      const wasInOutage = now < outageUntil;
      outageUntil = now + outageBackoffMs;
      const safeCached = getKeyEpoch(key) === startEpoch ? cached : null;
      const fallback = buildFallbackOrDegraded(safeCached, now, fallbackTtlMs);
      if (fallback.degraded && !wasInOutage) {
        console.warn('[BILLING_LICENSE] Unreachable:', err.message);
      }
      return fallback;
    } finally {
      if (inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

async function checkUserBillingStatus(userId, options = {}) {
  if (!isConfigured()) return { allowed: true, skipped: true };

  const config = getConfig();
  if (config.billingUrl !== lastBillingUrl) {
    lastBillingUrl = config.billingUrl;
    outageUntil = 0;
  }

  const allowStale = options.allowStale !== false;
  const key = String(userId);
  const now = Date.now();
  const cached = cache.get(key);

  if (cached && cached.expiresAt > now) {
    return cached.decision;
  }

  // Circuit breaker: avoid blocking every request for timeoutMs while billing server is unreachable.
  if (now < outageUntil) {
    return buildFallbackOrDegraded(cached, now, config.fallbackTtlMs);
  }

  // Stale-while-revalidate: keep previously allowed users fast (<1ms) and refresh silently in background.
  if (allowStale && cached && cached.decision?.allowed === true && now - cached.fetchedAt <= config.fallbackTtlMs) {
    void fetchAndCache(key, cached, config);
    return { ...cached.decision, staleRevalidating: true };
  }

  return fetchAndCache(key, cached, config);
}

module.exports = {
  isConfigured,
  clearBillingCache,
  checkUserBillingStatus,
  DEFAULT_CONTACT,
};
