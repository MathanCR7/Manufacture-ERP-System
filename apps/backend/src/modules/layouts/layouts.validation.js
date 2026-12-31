const MAX_SAVED_LAYOUTS = 3;
const MAX_LAYOUT_NAME_LENGTH = 10;
const MAX_LABEL_LENGTH = 60;
const MAX_ID_LENGTH = 160;
const MAX_ARRAY_ITEMS = 250;
const MAX_MAP_KEYS = 300;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function isSafeString(val, maxLen = MAX_ID_LENGTH) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return false;
  if (FORBIDDEN_KEYS.has(trimmed)) return false;
  // Disallow ASCII control characters
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

function validateStringArray(arr, fieldName) {
  if (arr === undefined) return { ok: true, value: [] };
  if (!Array.isArray(arr)) {
    return { ok: false, error: `${fieldName} must be an array of strings.` };
  }
  if (arr.length > MAX_ARRAY_ITEMS) {
    return { ok: false, error: `${fieldName} exceeds maximum allowed items (${MAX_ARRAY_ITEMS}).` };
  }
  const seen = new Set();
  const clean = [];
  for (const raw of arr) {
    if (!isSafeString(raw, MAX_ID_LENGTH)) {
      return { ok: false, error: `${fieldName} contains an invalid identifier.` };
    }
    const id = raw.trim();
    if (!seen.has(id)) {
      seen.add(id);
      clean.push(id);
    }
  }
  return { ok: true, value: clean };
}

function validateOrderMap(obj, fieldName) {
  if (obj === undefined) return { ok: true, value: {} };
  if (!isPlainObject(obj)) {
    return { ok: false, error: `${fieldName} must be an object.` };
  }
  const entries = Object.entries(obj);
  if (entries.length > MAX_MAP_KEYS) {
    return { ok: false, error: `${fieldName} exceeds maximum allowed groups (${MAX_MAP_KEYS}).` };
  }
  const clean = {};
  for (const [key, val] of entries) {
    if (!isSafeString(key, MAX_ID_LENGTH)) {
      return { ok: false, error: `${fieldName} contains an invalid key.` };
    }
    const res = validateStringArray(val, `${fieldName}.${key}`);
    if (!res.ok) return res;
    clean[key.trim()] = res.value;
  }
  return { ok: true, value: clean };
}

function validateLabelsMap(obj) {
  if (obj === undefined) return { ok: true, value: {} };
  if (!isPlainObject(obj)) {
    return { ok: false, error: 'labels must be an object.' };
  }
  const entries = Object.entries(obj);
  if (entries.length > MAX_MAP_KEYS) {
    return { ok: false, error: `labels exceeds maximum allowed entries (${MAX_MAP_KEYS}).` };
  }
  const clean = {};
  for (const [key, val] of entries) {
    if (!isSafeString(key, MAX_ID_LENGTH)) {
      return { ok: false, error: 'labels contains an invalid key.' };
    }
    if (!isSafeString(val, MAX_LABEL_LENGTH)) {
      return { ok: false, error: `Label for "${key}" must be 1 to ${MAX_LABEL_LENGTH} characters.` };
    }
    clean[key.trim()] = val.trim();
  }
  return { ok: true, value: clean };
}

/**
 * Validates and normalizes the sidebar layout JSON strictly before saving.
 * Enforces one submenu level only (sections -> sectionItemOrders -> groupChildOrders -> nestedChildOrders)
 * and strips any unsafe keys.
 */
function validateLayoutPayload(raw) {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Layout payload must be a JSON object.' };
  }

  const sectionOrderRes = validateStringArray(raw.sectionOrder, 'sectionOrder');
  if (!sectionOrderRes.ok) return sectionOrderRes;

  const sectionItemOrdersRes = validateOrderMap(raw.sectionItemOrders, 'sectionItemOrders');
  if (!sectionItemOrdersRes.ok) return sectionItemOrdersRes;

  const groupChildOrdersRes = validateOrderMap(raw.groupChildOrders, 'groupChildOrders');
  if (!groupChildOrdersRes.ok) return groupChildOrdersRes;

  const nestedChildOrdersRes = validateOrderMap(raw.nestedChildOrders, 'nestedChildOrders');
  if (!nestedChildOrdersRes.ok) return nestedChildOrdersRes;

  const labelsRes = validateLabelsMap(raw.labels);
  if (!labelsRes.ok) return labelsRes;

  let archived = { sections: [], entries: [], items: [] };
  if (raw.archived !== undefined) {
    if (!isPlainObject(raw.archived)) {
      return { ok: false, error: 'archived must be an object.' };
    }
    const secArch = validateStringArray(raw.archived.sections, 'archived.sections');
    if (!secArch.ok) return secArch;
    const entArch = validateStringArray(raw.archived.entries, 'archived.entries');
    if (!entArch.ok) return entArch;
    const itmArch = validateStringArray(raw.archived.items, 'archived.items');
    if (!itmArch.ok) return itmArch;
    archived = {
      sections: secArch.value,
      entries: entArch.value,
      items: itmArch.value
    };
  }

  const normalized = {
    version: 1,
    sectionOrder: sectionOrderRes.value,
    sectionItemOrders: sectionItemOrdersRes.value,
    groupChildOrders: groupChildOrdersRes.value,
    nestedChildOrders: nestedChildOrdersRes.value,
    labels: labelsRes.value,
    archived
  };

  if (JSON.stringify(normalized).length > 100_000) {
    return { ok: false, error: 'Layout JSON is too large.' };
  }

  return { ok: true, value: normalized };
}

function pickDefaultLayoutName(existingNames = []) {
  const taken = new Set(existingNames.map((n) => String(n || '').trim().toLowerCase()));
  for (let i = 1; i <= 99; i += 1) {
    const candidate = `Layout ${i}`;
    if (candidate.length <= MAX_LAYOUT_NAME_LENGTH && !taken.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return 'Layout';
}

function normalizeLayoutName(rawName, existingNames = [], { allowAuto = true } = {}) {
  const cleaned = String(rawName ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    if (!allowAuto) {
      return { ok: false, error: 'Layout name cannot be empty.' };
    }
    return { ok: true, value: pickDefaultLayoutName(existingNames) };
  }

  for (let i = 0; i < cleaned.length; i += 1) {
    const code = cleaned.charCodeAt(i);
    if (code < 32 || code === 127) {
      return { ok: false, error: 'Layout name contains invalid characters.' };
    }
  }

  if (cleaned.length > MAX_LAYOUT_NAME_LENGTH) {
    return {
      ok: false,
      error: `Layout name must be ${MAX_LAYOUT_NAME_LENGTH} characters or fewer.`
    };
  }

  if (cleaned.toLowerCase() === 'default') {
    return {
      ok: false,
      error: '"Default" is reserved. Please choose another layout name.'
    };
  }

  return { ok: true, value: cleaned };
}

module.exports = {
  MAX_SAVED_LAYOUTS,
  MAX_LAYOUT_NAME_LENGTH,
  MAX_LABEL_LENGTH,
  validateLayoutPayload,
  normalizeLayoutName,
  pickDefaultLayoutName
};
