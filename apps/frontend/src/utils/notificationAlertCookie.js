/**
 * Shared cookie-backed notification popup state utility used by both:
 * 1. ERP Admin incoming Customer Store Order alert modal (IncomingPortalOrderModal.jsx)
 * 2. HORECA Customer Store Portal notification popup alert (CustomerPortalNotificationPopup.jsx)
 *
 * Rules:
 * - Once viewed/acknowledged/dismissed, IDs are saved in cookie (`s`) so they never re-appear.
 * - If a newer notification arrives (latest ID not seen and different from `l`), show ONLY the latest immediately.
 * - If an alert was auto-closed without being viewed/acknowledged, keep it out of `s` and re-display it
 *   after `FOUR_HOURS_MS` (4 hours) as a reminder.
 * - Compact JSON keys + capped ID list keep cookie size safely under the ~4KB browser limit.
 */

export const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
export const DEFAULT_MAX_SEEN_IDS = 40;
export const DEFAULT_MAX_AGE_DAYS = 30;
const MAX_COOKIE_VALUE_BYTES = 3500;

export function sanitizeCookieSuffix(raw) {
  const cleaned = String(raw ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 12);
  return cleaned || 'guest';
}

export function buildAlertCookieName(prefix, scopeId) {
  const safePrefix = String(prefix || 'notif_alert').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${safePrefix}_${sanitizeCookieSuffix(scopeId)}_v1`;
}

export function normalizeAlertState(raw) {
  if (!raw || typeof raw !== 'object') {
    return { s: [], l: '', t: 0 };
  }
  const seen = Array.isArray(raw.s)
    ? [...new Set(raw.s.map((v) => String(v ?? '')).filter(Boolean))]
    : [];
  const lastId = raw.l ? String(raw.l) : '';
  const lastAt = Number.isFinite(Number(raw.t)) && Number(raw.t) > 0 ? Number(raw.t) : 0;
  return { s: seen, l: lastId, t: lastAt };
}

function getDefaultDoc() {
  return typeof document !== 'undefined' ? document : null;
}

function encodeTrimmedState(state, maxSeenIds = DEFAULT_MAX_SEEN_IDS) {
  const next = normalizeAlertState(state);
  next.s = next.s.slice(0, Math.max(1, maxSeenIds));

  let encoded = encodeURIComponent(JSON.stringify(next));
  while (encoded.length > MAX_COOKIE_VALUE_BYTES && next.s.length > 1) {
    next.s = next.s.slice(0, next.s.length - 1);
    encoded = encodeURIComponent(JSON.stringify(next));
  }
  if (encoded.length > MAX_COOKIE_VALUE_BYTES) {
    next.s = [];
    encoded = encodeURIComponent(JSON.stringify(next));
  }
  return { state: next, encoded };
}

export function readCookieState(cookieName, doc = getDefaultDoc()) {
  if (!cookieName || !doc || typeof doc.cookie !== 'string' || !doc.cookie) {
    return { s: [], l: '', t: 0 };
  }
  const prefix = `${cookieName}=`;
  const parts = doc.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const rawVal = trimmed.slice(prefix.length);
      try {
        const parsed = JSON.parse(decodeURIComponent(rawVal));
        return normalizeAlertState(parsed);
      } catch {
        return { s: [], l: '', t: 0 };
      }
    }
  }
  return { s: [], l: '', t: 0 };
}

export function writeCookieState(cookieName, nextState, options = {}) {
  const {
    doc = getDefaultDoc(),
    maxAgeDays = DEFAULT_MAX_AGE_DAYS,
    maxSeenIds = DEFAULT_MAX_SEEN_IDS,
    secure = typeof window !== 'undefined' && window.location?.protocol === 'https:'
  } = options;

  const { state, encoded } = encodeTrimmedState(nextState, maxSeenIds);
  if (cookieName && doc) {
    const maxAgeSec = Math.max(60, Math.floor(maxAgeDays * 24 * 60 * 60));
    const secureFlag = secure ? '; Secure' : '';
    try {
      doc.cookie = `${cookieName}=${encoded}; path=/; max-age=${maxAgeSec}; SameSite=Lax${secureFlag}`;
    } catch {
      // ignore cookie write restriction errors
    }
  }
  return state;
}

/**
 * Pure decision helper. `items` must be ordered newest-first.
 */
export function resolvePendingNotificationAlert({
  items,
  state,
  now = Date.now(),
  reminderMs = FOUR_HOURS_MS
}) {
  if (!Array.isArray(items) || items.length === 0) {
    return { shouldShow: false, isReminder: false, latestItem: null, unseenCount: 0 };
  }

  const normalized = normalizeAlertState(state);
  const seenSet = new Set(normalized.s);
  const latestItem = items[0] || null;
  const latestId = String(latestItem?.id ?? '');

  const unseenCount = items.reduce((count, it) => {
    const id = String(it?.id ?? '');
    return id && !seenSet.has(id) ? count + 1 : count;
  }, 0);

  if (!latestId || seenSet.has(latestId)) {
    return { shouldShow: false, isReminder: false, latestItem, unseenCount };
  }

  // Brand-new notification arrived (different from last auto-shown ID)
  if (latestId !== normalized.l) {
    return { shouldShow: true, isReminder: false, latestItem, unseenCount };
  }

  // Same notification still unseen after 4 hours -> gentle reminder
  if (now - normalized.t >= reminderMs) {
    return { shouldShow: true, isReminder: true, latestItem, unseenCount };
  }

  return { shouldShow: false, isReminder: false, latestItem, unseenCount };
}

/**
 * Records that the latest alert was auto-shown (and auto-closed without explicit view).
 * Keeps it out of `s` so it stays quiet for 4 hours, then reminds again if still unseen.
 */
export function markAlertShown(cookieName, latestId, now = Date.now(), options = {}) {
  const { doc = getDefaultDoc() } = options;
  const current = readCookieState(cookieName, doc);
  const cleanId = String(latestId ?? '');
  if (!cleanId) return current;
  return writeCookieState(
    cookieName,
    { s: current.s, l: cleanId, t: Number(now) || Date.now() },
    options
  );
}

/**
 * Marks the provided IDs (ordered newest-first) as viewed/acknowledged in the cookie.
 * Newest IDs are placed first so they are never evicted before older entries.
 */
export function markAlertsSeen(cookieName, itemIds, now = Date.now(), options = {}) {
  const { doc = getDefaultDoc(), maxSeenIds = DEFAULT_MAX_SEEN_IDS } = options;
  const current = readCookieState(cookieName, doc);
  const incoming = Array.isArray(itemIds)
    ? [...new Set(itemIds.map((v) => String(v ?? '')).filter(Boolean))]
    : [];
  const merged = [...new Set([...incoming, ...current.s])].slice(0, maxSeenIds);
  const latestId = incoming[0] || current.l;
  return writeCookieState(
    cookieName,
    { s: merged, l: latestId, t: Number(now) || Date.now() },
    options
  );
}
