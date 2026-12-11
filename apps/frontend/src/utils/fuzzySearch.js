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

function boundedDamerauLevenshtein(a, b, maxDist) {
  const alen = a.length;
  const blen = b.length;
  if (Math.abs(alen - blen) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (alen === 0) return blen;
  if (blen === 0) return alen;

  const dp = Array.from({ length: alen + 1 }, () => new Array(blen + 1).fill(0));
  for (let i = 0; i <= alen; i += 1) dp[i][0] = i;
  for (let j = 0; j <= blen; j += 1) dp[0][j] = j;

  for (let i = 1; i <= alen; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= blen; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[alen][blen];
}

/**
 * Checks whether all numeric digit runs in `qNorm` appear strictly (zero edit distance or
 * subsequence skipping across digits) inside `tNorm`. Leading-zero padding equivalence applies
 * only when the query explicitly starts with zeros (e.g. "0078" vs "00078").
 */
function digitsMatchStrict(qNorm, tNorm) {
  const qRuns = qNorm.match(/\d+/g);
  if (!qRuns || qRuns.length === 0) return true;
  const tRuns = tNorm.match(/\d+/g);
  if (!tRuns || tRuns.length === 0) return false;
  const tJoined = tRuns.join('');

  if (qRuns.length === 1) {
    const qd = qRuns[0];
    if (tJoined.includes(qd)) return true;
    if (/^0+\d+$/.test(qd)) {
      const qStripped = qd.replace(/^0+/, '');
      return qStripped.length > 0 && tRuns.some((tr) => tr.replace(/^0+/, '') === qStripped);
    }
    return false;
  }

  if (tJoined.includes(qRuns.join(''))) return true;
  let ti = 0;
  for (const qd of qRuns) {
    let matched = false;
    while (ti < tRuns.length) {
      const tr = tRuns[ti];
      ti += 1;
      if (tr.includes(qd) || (/^0+\d+$/.test(qd) && tr.replace(/^0+/, '') === qd.replace(/^0+/, ''))) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

/**
 * Scores purely alphabetic strings (`a-z` only). When `isCodePrefix` is true (letter part of a
 * mixed code like "ps" from "ps81" vs "p" from "P1781"), single-letter-to-single-letter flips
 * ("p" vs "k") and cross-prefix substitutions ("rm" vs "pm") are blocked while extra/missing keys
 * with matching initial letter ("ps" -> "p") or 2-char transpositions ("sp" -> "ps") still match.
 */
function scoreLettersOnly(qLetters, tLetters, isCodePrefix = false) {
  if (!qLetters) return tLetters ? 88 : 96;
  if (!tLetters) return 0;
  if (tLetters === qLetters) return 96;
  if (tLetters.startsWith(qLetters)) return 91;
  if (qLetters.length >= 2 && tLetters.includes(qLetters)) return 86;

  const maxLen = Math.max(qLetters.length, tLetters.length);
  const minLen = Math.min(qLetters.length, tLetters.length);

  if (isCodePrefix) {
    if (maxLen <= 1) return 0;
    if (minLen === 1) {
      if (
        (qLetters.length <= 2 || tLetters.length <= 2) &&
        qLetters.charAt(0) === tLetters.charAt(0) &&
        boundedDamerauLevenshtein(qLetters, tLetters, 1) <= 1
      ) {
        return 78;
      }
      return 0;
    }
    if (maxLen === 2) {
      if (qLetters.charAt(0) === tLetters.charAt(0) && boundedDamerauLevenshtein(qLetters, tLetters, 1) <= 1) {
        return 76;
      }
      if (qLetters.charAt(0) === tLetters.charAt(1) && qLetters.charAt(1) === tLetters.charAt(0)) {
        return 76;
      }
      return 0;
    }
  } else {
    if (minLen < 2 && qLetters.length <= 2) return 0;
  }

  if (isBoundedSubsequence(qLetters, tLetters)) return 86;

  const maxDist = isCodePrefix
    ? (maxLen <= 4 ? 1 : maxLen <= 7 ? 2 : 3)
    : (qLetters.length >= 7 ? 2 : (qLetters.length >= 3 ? 1 : 0));
  if (maxDist === 0) return 0;

  let best = 0;
  if (Math.abs(tLetters.length - qLetters.length) <= maxDist) {
    const d = boundedDamerauLevenshtein(qLetters, tLetters, maxDist);
    if (d <= maxDist) {
      best = Math.max(best, 80 - d * 12);
    }
  }

  const minPrefixQueryLen = isCodePrefix ? 3 : 4;
  if (tLetters.length > qLetters.length && qLetters.length >= minPrefixQueryLen) {
    const startLen = Math.max(2, qLetters.length - maxDist);
    const endLen = Math.min(tLetters.length, qLetters.length + maxDist);
    for (let len = startLen; len <= endLen; len += 1) {
      const d = boundedDamerauLevenshtein(qLetters, tLetters.slice(0, len), maxDist);
      if (d <= maxDist) {
        best = Math.max(best, 76 - d * 12);
      }
    }
  }

  return best;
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

/**
 * Scores a normalized query token (`[a-z0-9]+`) against a normalized candidate token.
 * Fuzzy logic runs strictly on letters; digits must always match accurately without typos.
 */
function scoreWordToken(sNorm, tNorm) {
  if (!sNorm || !tNorm) return 0;
  if (tNorm === sNorm) return 100;
  if (tNorm.startsWith(sNorm)) return 94;
  if (tNorm.includes(sNorm)) return 88;

  const qHasDigit = /\d/.test(sNorm);
  const qHasLetter = /[a-z]/.test(sNorm);

  const sCompact = compactCodeStr(sNorm);
  const tCompact = compactCodeStr(tNorm);
  if (qHasDigit && sCompact && tCompact && digitsMatchStrict(sNorm, tNorm)) {
    if (tCompact === sCompact) return 93;
    if (tCompact.startsWith(sCompact)) return 91;
    if (tCompact.includes(sCompact)) return 88;
  }

  // Pure digit token: strictly match numbers only (no Levenshtein/subsequence on digits)
  if (qHasDigit && !qHasLetter) {
    return digitsMatchStrict(sNorm, tNorm) ? 88 : 0;
  }

  // Mixed alphanumeric token (e.g. "p187", "ps81", "rm78"): strict digits + fuzzy letters
  if (qHasDigit && qHasLetter) {
    if (!/\d/.test(tNorm) || !/[a-z]/.test(tNorm)) return 0;
    const sameLeadingClass = (/^[a-z]/.test(sNorm) && /^[a-z]/.test(tNorm)) || (/^\d/.test(sNorm) && /^\d/.test(tNorm));
    if (!sameLeadingClass) return 0;
    if (!digitsMatchStrict(sNorm, tNorm)) return 0;

    const qLetters = sNorm.replace(/[^a-z]+/g, '');
    const tLetters = tNorm.replace(/[^a-z]+/g, '');
    const letterScore = scoreLettersOnly(qLetters, tLetters, true);
    if (letterScore <= 0) return 0;

    const qDigits = sNorm.replace(/[^0-9]+/g, '');
    const tDigits = tNorm.replace(/[^0-9]+/g, '');
    const exactDigitsBonus = qDigits === tDigits ? 4 : 0;
    return Math.min(89, letterScore - 8 + exactDigitsBonus);
  }

  // Pure letter token: allow full letter-only typo tolerance
  const tHasDigit = /\d/.test(tNorm);
  const tLetters = tNorm.replace(/[^a-z]+/g, '');
  if (tHasDigit && tLetters.length < 2) return 0;
  return scoreLettersOnly(sNorm, tLetters, false);
}

/**
 * Returns true if every whitespace-separated token in `searchRaw` matches
 * `targetStrings` via exact substring, zero-collapsed code, strict digits, or letter-only fuzzy match.
 */
export function fuzzyMatch(targetStrings, searchRaw) {
  return scoreFuzzyMatch(targetStrings, searchRaw).matched;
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

  const normalizedFields = parts.map((p) => normalizeSearchStr(p));
  const queryHasDigits = /\d/.test(normalizedSearch);

  if (parts.some((p) => p === rawTerm) || normalizedFields.some((nf) => nf === normalizedSearch)) {
    return { matched: true, score: 100 };
  }
  if (parts.some((p) => p.startsWith(rawTerm)) || normalizedFields.some((nf) => nf.startsWith(normalizedSearch))) {
    return { matched: true, score: 96 };
  }

  if (queryHasDigits) {
    // Keep mixed/numeric queries strictly scoped to individual fields so adjacent columns never bleed together
    if (parts.some((p) => p.includes(rawTerm)) || normalizedFields.some((nf) => nf.includes(normalizedSearch))) {
      return { matched: true, score: 92 };
    }
  } else {
    const rawJoined = parts.join(' ');
    const normalizedJoined = normalizeSearchStr(rawJoined);
    if (rawJoined.includes(rawTerm) || normalizedJoined.includes(normalizedSearch)) {
      return { matched: true, score: 92 };
    }
  }

  const compactSearch = compactCodeStr(normalizedSearch);
  if (
    compactSearch &&
    normalizedFields.some((nf) => (!queryHasDigits || digitsMatchStrict(normalizedSearch, nf)) && compactCodeStr(nf).includes(compactSearch))
  ) {
    return { matched: true, score: 90 };
  }

  const searchTokens = rawTerm.split(/\s+/).filter(Boolean);
  if (searchTokens.length === 0) return { matched: true, score: 100 };

  const wordSet = new Set();
  parts.forEach((p) => {
    const wholeNorm = normalizeSearchStr(p);
    if (wholeNorm.length >= 2 || /\d/.test(wholeNorm)) wordSet.add(wholeNorm);
    p.split(/[\s\-_/,.#()]+/).forEach((seg) => {
      const segNorm = normalizeSearchStr(seg);
      if (segNorm.length >= 2 || /\d/.test(segNorm)) wordSet.add(segNorm);
    });
  });
  const targetWords = Array.from(wordSet);

  const rawJoinedForPureText = queryHasDigits ? '' : parts.join(' ');
  const normJoinedForPureText = queryHasDigits ? '' : normalizeSearchStr(rawJoinedForPureText);

  let totalScore = 0;
  let failed = false;
  for (const sTok of searchTokens) {
    const sNorm = normalizeSearchStr(sTok);
    if (!sNorm) {
      totalScore += 100;
      continue;
    }
    const sHasDigit = /\d/.test(sNorm);
    const tokCompact = compactCodeStr(sNorm);
    let bestTok = 0;
    if (sHasDigit) {
      if (parts.some((p) => p.includes(sTok)) || normalizedFields.some((nf) => nf.includes(sNorm))) {
        bestTok = 90;
      } else if (
        tokCompact &&
        normalizedFields.some((nf) => digitsMatchStrict(sNorm, nf) && compactCodeStr(nf).includes(tokCompact))
      ) {
        bestTok = 88;
      }
    } else if (rawJoinedForPureText.includes(sTok) || normJoinedForPureText.includes(sNorm)) {
      bestTok = 90;
    }
    for (const tWord of targetWords) {
      const sc = scoreWordToken(sNorm, tWord);
      if (sc > bestTok) bestTok = sc;
    }
    if (bestTok <= 0) {
      failed = true;
      break;
    }
    totalScore += bestTok;
  }

  if (!failed) {
    return { matched: true, score: Math.round(totalScore / searchTokens.length) };
  }

  // Fallback for spaced/hyphenated mixed codes (e.g. "ps 81" matching "P1781")
  if (searchTokens.length > 1 && /[a-z]/.test(normalizedSearch) && /\d/.test(normalizedSearch)) {
    let bestCompact = 0;
    for (const tWord of targetWords) {
      const sc = scoreWordToken(normalizedSearch, tWord);
      if (sc > bestCompact) bestCompact = sc;
    }
    if (bestCompact > 0) {
      return { matched: true, score: bestCompact };
    }
  }

  return { matched: false, score: 0 };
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
