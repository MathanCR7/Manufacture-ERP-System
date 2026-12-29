import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUR_HOURS_MS,
  buildAlertCookieName,
  readCookieState,
  resolvePendingNotificationAlert,
  markAlertShown,
  markAlertsSeen
} from '../notificationAlertCookie.js';

function createCookieDoc() {
  const store = new Map();
  return {
    get cookie() {
      return [...store.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(raw) {
      const firstPair = String(raw).split(';')[0];
      const eq = firstPair.indexOf('=');
      if (eq > 0) {
        const key = firstPair.slice(0, eq).trim();
        const val = firstPair.slice(eq + 1).trim();
        store.set(key, val);
      }
    },
    rawFor(key) {
      return store.get(key) || '';
    }
  };
}

test('buildAlertCookieName sanitizes unsafe characters and scopes per user', () => {
  assert.equal(buildAlertCookieName('horeca_cp_notif', 'user:123/abc'), 'horeca_cp_notif_user123abc_v1');
  assert.equal(buildAlertCookieName('erp_portal_order_alert', ''), 'erp_portal_order_alert_guest_v1');
});

test('shows latest notification immediately when new, suppresses after viewed', () => {
  const doc = createCookieDoc();
  const name = buildAlertCookieName('horeca_cp_notif', 'u1');
  const items = [{ id: 'n3' }, { id: 'n2' }, { id: 'n1' }];
  const t0 = 1_700_000_000_000;

  const first = resolvePendingNotificationAlert({
    items,
    state: readCookieState(name, doc),
    now: t0
  });
  assert.equal(first.shouldShow, true);
  assert.equal(first.isReminder, false);
  assert.equal(first.latestItem.id, 'n3');
  assert.equal(first.unseenCount, 3);

  // User clicks/views -> once seen, stays quiet even after 24 hours
  markAlertsSeen(name, items.map((i) => i.id), t0, { doc, secure: false });
  const afterView = resolvePendingNotificationAlert({
    items,
    state: readCookieState(name, doc),
    now: t0 + 24 * 60 * 60 * 1000
  });
  assert.equal(afterView.shouldShow, false);
  assert.equal(afterView.unseenCount, 0);

  // New notification arrives -> displays ONLY the latest immediately
  const withNew = [{ id: 'n4' }, ...items];
  const onNew = resolvePendingNotificationAlert({
    items: withNew,
    state: readCookieState(name, doc),
    now: t0 + 5_000
  });
  assert.equal(onNew.shouldShow, true);
  assert.equal(onNew.isReminder, false);
  assert.equal(onNew.latestItem.id, 'n4');
  assert.equal(onNew.unseenCount, 1);
});

test('auto-closed unseen alert stays quiet before 4 hours and reminds at >= 4 hours', () => {
  const doc = createCookieDoc();
  const name = buildAlertCookieName('erp_portal_order_alert', 'admin1');
  const items = [{ id: 'ord-2' }, { id: 'ord-1' }];
  const t0 = 1_700_000_000_000;

  // Auto-closed after 3s without user clicking/marking seen
  markAlertShown(name, 'ord-2', t0, { doc, secure: false });

  // 3h59m later -> still suppressed
  const before4h = resolvePendingNotificationAlert({
    items,
    state: readCookieState(name, doc),
    now: t0 + FOUR_HOURS_MS - 1_000
  });
  assert.equal(before4h.shouldShow, false);
  assert.equal(before4h.unseenCount, 2);

  // Exactly 4h later -> triggers reminder for the latest unseen order
  const at4h = resolvePendingNotificationAlert({
    items,
    state: readCookieState(name, doc),
    now: t0 + FOUR_HOURS_MS
  });
  assert.equal(at4h.shouldShow, true);
  assert.equal(at4h.isReminder, true);
  assert.equal(at4h.latestItem.id, 'ord-2');

  // If a newer order arrives during the 4h window, it pops immediately without waiting
  const withNewest = [{ id: 'ord-3' }, ...items];
  const newerArrived = resolvePendingNotificationAlert({
    items: withNewest,
    state: readCookieState(name, doc),
    now: t0 + 10_000
  });
  assert.equal(newerArrived.shouldShow, true);
  assert.equal(newerArrived.isReminder, false);
  assert.equal(newerArrived.latestItem.id, 'ord-3');
});

test('caps cookie payload safely under 4KB and retains newest seen IDs', () => {
  const doc = createCookieDoc();
  const name = buildAlertCookieName('horeca_cp_notif', 'big');
  const hugeIds = Array.from({ length: 120 }, (_, i) => `notif-uuid-0000-0000-0000-${String(i).padStart(12, '0')}`);

  const written = markAlertsSeen(name, hugeIds, 1_700_000_000_000, { doc, secure: false });
  assert.ok(doc.rawFor(name).length <= 3600, `Expected cookie <= 3600 chars, got ${doc.rawFor(name).length}`);
  assert.equal(written.s[0], hugeIds[0]);

  // Even though oldest IDs were trimmed, latest ID remains seen so no spurious re-alert fires
  const check = resolvePendingNotificationAlert({
    items: hugeIds.map((id) => ({ id })),
    state: readCookieState(name, doc),
    now: 1_700_000_000_000 + FOUR_HOURS_MS * 2
  });
  assert.equal(check.shouldShow, false);
});
