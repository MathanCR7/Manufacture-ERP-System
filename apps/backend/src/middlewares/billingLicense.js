/**
 * Billing License Check Helper for Manufacturing ERP backend.
 * Zero external dependencies — uses Node built-in fetch().
 *
 * - If BILLING_URL or BILLING_API_KEY is unset (e.g. local dev), gracefully skips.
 * - Fresh cache: 60 seconds (BILLING_CACHE_TTL_MS=60000).
 * - Outage fallback: up to 15 minutes (BILLING_FALLBACK_TTL_MS=900000) for previously
 *   allowed users if the central billing portal is unreachable.
 */

const DEFAULT_CONTACT = {
  email: process.env.SUPPORT_EMAIL || 'mathansethupathy@gmail.com',
  phone: process.env.SUPPORT_PHONE || '9360163523',
  whatsapp: process.env.SUPPORT_WHATSAPP || '9360163523',
};

const cache = new Map();

function getConfig() {
  return {
    billingUrl: String(process.env.BILLING_URL || '').replace(/\/+$/, ''),
    apiKey: String(process.env.BILLING_API_KEY || ''),
    cacheTtlMs: Math.max(5000, Number(process.env.BILLING_CACHE_TTL_MS || 60000)),
    fallbackTtlMs: Math.max(0, Number(process.env.BILLING_FALLBACK_TTL_MS ?? 900000)),
    timeoutMs: Math.max(1000, Number(process.env.BILLING_TIMEOUT_MS || 3500)),
  };
}

function isConfigured() {
  const { billingUrl, apiKey } = getConfig();
  return Boolean(billingUrl && apiKey);
}

function clearBillingCache(userId) {
  if (userId !== undefined) cache.delete(String(userId));
  else cache.clear();
}

async function checkUserBillingStatus(userId) {
  if (!isConfigured()) return { allowed: true, skipped: true };

  const { billingUrl, apiKey, cacheTtlMs, fallbackTtlMs, timeoutMs } = getConfig();
  const key = String(userId);
  const now = Date.now();
  const cached = cache.get(key);

  if (cached && cached.expiresAt > now) {
    return cached.decision;
  }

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

    const decision = {
      ...data,
      contact: data.contact || DEFAULT_CONTACT,
    };
    if (cache.size > 5000) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
    cache.set(key, { decision, fetchedAt: now, expiresAt: now + cacheTtlMs });
    return decision;
  } catch (err) {
    if (cached && cached.decision?.allowed === true && now - cached.fetchedAt <= fallbackTtlMs) {
      return { ...cached.decision, staleFallback: true };
    }
    // During an unreachable outage with no cache on login/API, avoid hard-bricking unrelated ERP ops
    // unless explicitly configured BILLING_FAIL_CLOSED=true.
    if (String(process.env.BILLING_FAIL_CLOSED || 'false').toLowerCase() === 'true') {
      return {
        allowed: false,
        reason: 'BILLING_UNREACHABLE',
        message: 'Unable to verify subscription status right now. Please try again shortly.',
        contact: DEFAULT_CONTACT,
      };
    }
    console.warn('[BILLING_LICENSE] Unreachable:', err.message);
    return { allowed: true, degraded: true };
  }
}

module.exports = {
  isConfigured,
  clearBillingCache,
  checkUserBillingStatus,
  DEFAULT_CONTACT,
};
