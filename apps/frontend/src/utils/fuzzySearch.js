/**
 * Shared fuzzy search utilities for ERP ledgers, dropdown filters, and stock tables.
 * Handles exact substrings, separator-agnostic codes (RM-00078 == rm0078 / rm78),
 * unordered multi-word queries, consonant/prefix abbreviations, and partial-word typos.
 */

export function normalizeSearchStr(str) {
  if (str === null || str === undefined) return '';
  return String(str).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Normalizes alphanumeric codes by collapsing leading zeros on numeric runs
 * so e.g. "rm00078" -> "rm78", "po000040" -> "po40".
 */
function compactCodeStr(str) {
  return normalizeSearchStr(str).replace(/([a-z]+)0+(\d+)/g, '$1$2');
}

export function levenshteinDistance(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const rows = b.length + 1;
  const cols = a.length + 1;
  const dp = new Array(cols);
  for (let j = 0; j < cols; j++) dp[j] = j;

  for (let i = 1; i < rows; i++) {
    let prevDiag = dp[0];
    dp[0] = i;
    const bCh = b.charAt(i - 1);
    for (let j = 1; j < cols; j++) {
      const temp = dp[j];
      if (bCh === a.charAt(j - 1)) {
        dp[j] = prevDiag;
      } else {
        dp[j] = 1 + Math.min(prevDiag, dp[j], dp[j - 1]);
      }
      prevDiag = temp;
    }
  }
  return dp[a.length];
}

function isBoundedSubsequence(query, target) {
  if (!query || !target || query.length < 2 || target.length < query.length) return false;
  if (target.charAt(0) !== query.charAt(0)) return false;
  let qi = 0;
  let lastMatch = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti++) {
    if (target.charAt(ti) === query.charAt(qi)) {
      qi++;
      lastMatch = ti;
    }
  }
  if (qi !== query.length) return false;
  // Require characters to stay tightly clustered near the start of the word
  return lastMatch <= query.length + 3;
}

function wordMatchesToken(sNorm, tNorm) {
  if (!sNorm || !tNorm) return false;
  if (tNorm.includes(sNorm)) return true;

  const sCompact = compactCodeStr(sNorm);
  const tCompact = compactCodeStr(tNorm);
  if (sCompact && tCompact && (tCompact.includes(sCompact) || sCompact === tCompact)) {
    return true;
  }

  if (isBoundedSubsequence(sNorm, tNorm)) return true;

  const maxDist = sNorm.length >= 7 ? 2 : (sNorm.length >= 3 ? 1 : 0);
  if (maxDist === 0) return false;

  // Full word comparison
  if (Math.abs(tNorm.length - sNorm.length) <= maxDist && levenshteinDistance(sNorm, tNorm) <= maxDist) {
    return true;
  }

  // Partial-word misspelled prefix comparison (e.g. "chcol" -> "chocolate", "sugr" -> "sugar")
  if (tNorm.length > sNorm.length && sNorm.length >= 4) {
    const startLen = Math.max(2, sNorm.length - maxDist);
    const endLen = Math.min(tNorm.length, sNorm.length + maxDist);
    for (let len = startLen; len <= endLen; len++) {
      if (levenshteinDistance(sNorm, tNorm.slice(0, len)) <= maxDist) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Returns true if every whitespace-separated token in `searchRaw` matches
 * `targetStrings` via exact substring, normalized code, subsequence, or fuzzy match.
 */
export function fuzzyMatch(targetStrings, searchRaw) {
  if (!searchRaw || !String(searchRaw).trim()) return true;
  const rawTerm = String(searchRaw).toLowerCase().trim();
  const normalizedSearch = normalizeSearchStr(rawTerm);
  if (!normalizedSearch) return true;

  const parts = (Array.isArray(targetStrings) ? targetStrings : [targetStrings])
    .filter((v) => v !== null && v !== undefined && v !== '')
    .map((v) => String(v).toLowerCase());

  if (parts.length === 0) return false;

  const rawJoined = parts.join(' ');
  const normalizedJoined = normalizeSearchStr(rawJoined);

  // Fast exact / separator-stripped / zero-collapsed matches
  if (rawJoined.includes(rawTerm)) return true;
  if (normalizedJoined.includes(normalizedSearch)) return true;

  const compactSearch = compactCodeStr(normalizedSearch);
  if (compactSearch && parts.some((p) => compactCodeStr(p).includes(compactSearch))) {
    return true;
  }

  const searchTokens = rawTerm.split(/\s+/).filter(Boolean);
  if (searchTokens.length === 0) return true;

  // Build candidate word list preserving whole tokens AND delimiter-split fragments (min 2 chars)
  const wordSet = new Set();
  parts.forEach((p) => {
    const wholeNorm = normalizeSearchStr(p);
    if (wholeNorm.length >= 2) wordSet.add(wholeNorm);
    p.split(/[\s\-_/,.#()]+/).forEach((seg) => {
      const segNorm = normalizeSearchStr(seg);
      if (segNorm.length >= 2) wordSet.add(segNorm);
    });
  });
  const targetWords = Array.from(wordSet);

  return searchTokens.every((sTok) => {
    const sNorm = normalizeSearchStr(sTok);
    if (!sNorm) return true;
    if (rawJoined.includes(sTok) || normalizedJoined.includes(sNorm)) return true;

    const tokCompact = compactCodeStr(sNorm);
    if (tokCompact && parts.some((p) => compactCodeStr(p).includes(tokCompact))) {
      return true;
    }

    return targetWords.some((tWord) => wordMatchesToken(sNorm, tWord));
  });
}

function scoreWordToken(sNorm, tNorm) {
  if (!sNorm || !tNorm) return 0;
  if (tNorm === sNorm) return 100;
  if (tNorm.startsWith(sNorm)) return 94;
  if (tNorm.includes(sNorm)) return 88;

  const sCompact = compactCodeStr(sNorm);
  const tCompact = compactCodeStr(tNorm);
  if (sCompact && tCompact) {
    if (tCompact === sCompact) return 96;
    if (tCompact.startsWith(sCompact)) return 91;
    if (tCompact.includes(sCompact)) return 86;
  }

  if (isBoundedSubsequence(sNorm, tNorm)) return 82;

  const maxDist = sNorm.length >= 7 ? 2 : (sNorm.length >= 3 ? 1 : 0);
  if (maxDist === 0) return 0;

  if (Math.abs(tNorm.length - sNorm.length) <= maxDist) {
    const d = levenshteinDistance(sNorm, tNorm);
    if (d <= maxDist) return 80 - d * 12;
  }

  if (tNorm.length > sNorm.length && sNorm.length >= 4) {
    const startLen = Math.max(2, sNorm.length - maxDist);
    const endLen = Math.min(tNorm.length, sNorm.length + maxDist);
    for (let len = startLen; len <= endLen; len++) {
      const d = levenshteinDistance(sNorm, tNorm.slice(0, len));
      if (d <= maxDist) return 76 - d * 12;
    }
  }

  return 0;
}

/**
 * Scores `targetStrings` against `searchRaw`, returning `{ matched, score }` (0..100).
 * Keeps identical matching behavior to `fuzzyMatch`, adding ranking scores for dropdowns & lists.
 */
export function scoreFuzzyMatch(targetStrings, searchRaw) {
  if (!searchRaw || !String(searchRaw).trim()) return { matched: true, score: 100 };
  const rawTerm = String(searchRaw).toLowerCase().trim();
  const normalizedSearch = normalizeSearchStr(rawTerm);
  if (!normalizedSearch) return { matched: true, score: 100 };

  const parts = (Array.isArray(targetStrings) ? targetStrings : [targetStrings])
    .filter((v) => v !== null && v !== undefined && v !== '')
    .map((v) => String(v).toLowerCase());

  if (parts.length === 0) return { matched: false, score: 0 };

  const rawJoined = parts.join(' ');
  const normalizedJoined = normalizeSearchStr(rawJoined);

  if (parts.some((p) => p === rawTerm || normalizeSearchStr(p) === normalizedSearch)) {
    return { matched: true, score: 100 };
  }
  if (parts.some((p) => p.startsWith(rawTerm) || normalizeSearchStr(p).startsWith(normalizedSearch))) {
    return { matched: true, score: 96 };
  }
  if (rawJoined.includes(rawTerm) || normalizedJoined.includes(normalizedSearch)) {
    return { matched: true, score: 92 };
  }

  const compactSearch = compactCodeStr(normalizedSearch);
  if (compactSearch && parts.some((p) => compactCodeStr(p).includes(compactSearch))) {
    return { matched: true, score: 90 };
  }

  const searchTokens = rawTerm.split(/\s+/).filter(Boolean);
  if (searchTokens.length === 0) return { matched: true, score: 100 };

  const wordSet = new Set();
  parts.forEach((p) => {
    const wholeNorm = normalizeSearchStr(p);
    if (wholeNorm.length >= 2) wordSet.add(wholeNorm);
    p.split(/[\s\-_/,.#()]+/).forEach((seg) => {
      const segNorm = normalizeSearchStr(seg);
      if (segNorm.length >= 2) wordSet.add(segNorm);
    });
  });
  const targetWords = Array.from(wordSet);

  let totalScore = 0;
  for (const sTok of searchTokens) {
    const sNorm = normalizeSearchStr(sTok);
    if (!sNorm) {
      totalScore += 100;
      continue;
    }
    const tokCompact = compactCodeStr(sNorm);
    let bestTok = 0;
    if (rawJoined.includes(sTok) || normalizedJoined.includes(sNorm)) {
      bestTok = 90;
    } else if (tokCompact && parts.some((p) => compactCodeStr(p).includes(tokCompact))) {
      bestTok = 88;
    }
    for (const tWord of targetWords) {
      const sc = scoreWordToken(sNorm, tWord);
      if (sc > bestTok) bestTok = sc;
    }
    if (bestTok <= 0) return { matched: false, score: 0 };
    totalScore += bestTok;
  }

  return { matched: true, score: Math.round(totalScore / searchTokens.length) };
}

/**
 * Filters and ranks items by relevance using `scoreFuzzyMatch` while preserving input order on ties.
 */
export function fuzzyFilterAndSort(items = [], searchRaw = '', extractFields = (item) => [item]) {
  const raw = String(searchRaw || '').trim();
  if (!raw) return items;
  const scored = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const res = scoreFuzzyMatch(extractFields(item), raw);
    if (res.matched) {
      scored.push({ item, score: res.score, idx: i });
    }
  }
  scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
  return scored.map((s) => s.item);
}

export const filterAndRankFuzzy = fuzzyFilterAndSort;

const RM_VENDOR_PARTY_TYPES = new Set([
  'GRN',
  'PO_PROCUREMENT',
  'PO_PENDING',
  'PO',
  'RETURN',
  'VENDOR_RETURN',
  'PURCHASE_RETURN',
]);

/**
 * Extracts raw-material search targets for RM-IN-OUT Material & Matrix views.
 * Excludes finished-product names inside production consumption/WIP comments and batch labels
 * so base ingredients (e.g. MILK RAW) do not appear when searching flavor ingredients (e.g. "chocolate").
 */
export function getMaterialSearchableTargets(item) {
  if (!item) return [];
  return [
    item.code,
    item.name,
    item.category,
    item.uom,
    item.poReferenceNo,
    item.lastIn?.ref,
    item.lastIn?.party,
    item.lastOut?.ref,
    ...(item.inProgressBatches || []).flatMap((b) => [
      b.productionNo,
      b.referenceNo,
      b.batchNo,
    ]),
    ...(item.transactions || []).flatMap((t) => [
      t.referenceNo,
      t.productionNo,
      t.batchNo,
      t.poReferenceNo,
      t.poNumber,
      t.grnNumber,
      t.supplierInvoiceNo,
      t.batchNumber,
      t.supplierName,
      RM_VENDOR_PARTY_TYPES.has(String(t.type || '').toUpperCase()) ? t.partyName : null,
    ]),
  ];
}

/**
 * Extracts transaction search targets for RM-IN-OUT Detailed Transaction Stream.
 * Excludes finished-product names on production consumption/WIP rows so keyword searches
 * filter by raw material identity, PO, GRN, invoice, lot/batch, or vendor/customer.
 */
export function getTransactionSearchableTargets(tx) {
  if (!tx) return [];
  const tType = String(tx.type || '').toUpperCase();
  const isProdUsage = tType === 'PROD_USAGE' || tType === 'PROD_WIP' || tx.flow === 'IN_PROGRESS';
  return [
    tx.rawMaterialCode,
    tx.rawMaterialName,
    tx.category,
    tx.uom,
    tx.referenceNo,
    tx.productionNo,
    tx.batchNo,
    tx.poReferenceNo,
    tx.poNumber,
    tx.grnNumber,
    tx.supplierInvoiceNo,
    tx.batchNumber,
    tx.supplierName,
    isProdUsage ? null : tx.partyName,
    isProdUsage ? null : tx.notes,
    isProdUsage ? null : tx.compositeComment,
  ];
}
