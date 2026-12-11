/**
 * Typo-tolerant, case-insensitive, space/symbol-agnostic search scorer.
 * Handles:
 * - Uppercase/lowercase differences ("satnam" == "SATNAM")
 * - Extra/missing spaces & punctuation ("sat nam" == "satnamprint" == "PO 2026 11" == "PO-2026-11")
 * - Spelling mistakes via bounded Damerau-Levenshtein distance ("satnm" -> "SATNAM", "pakaging" -> "PACKAGING")
 */

function compactNormalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function compactCodeNormalize(str) {
  return compactNormalize(str).replace(/([a-z]+)0+(\d+)/g, '$1$2');
}

function tokenizeAlphaNum(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function isBoundedSubsequence(query, target) {
  if (!query || !target || query.length < 3 || target.length < query.length) return false;
  if (target[0] !== query[0]) return false;
  let qi = 0;
  let lastMatch = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti += 1) {
    if (target[ti] === query[qi]) {
      qi += 1;
      lastMatch = ti;
    }
  }
  return qi === query.length && lastMatch <= query.length + 3;
}

/**
 * Optimal String Alignment / Damerau-Levenshtein distance with early cutoff.
 */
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

function maxAllowedEdits(len) {
  if (len <= 2) return 0;
  if (len <= 4) return 1;
  if (len <= 7) return 2;
  return 3;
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
 * Scores purely alphabetic strings (`a-z` only). Keeps letter-only typo tolerance while blocking
 * arbitrary 1-letter flips ("p" vs "k") and cross-prefix substitutions ("rm" vs "pm") in codes.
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
        qLetters[0] === tLetters[0] &&
        boundedDamerauLevenshtein(qLetters, tLetters, 1) <= 1
      ) {
        return 78;
      }
      return 0;
    }
    if (maxLen === 2) {
      if (qLetters[0] === tLetters[0] && boundedDamerauLevenshtein(qLetters, tLetters, 1) <= 1) {
        return 76;
      }
      if (qLetters[0] === tLetters[1] && qLetters[1] === tLetters[0]) {
        return 76;
      }
      return 0;
    }
  } else {
    if (minLen < 2 && qLetters.length <= 2) return 0;
  }

  if (isBoundedSubsequence(qLetters, tLetters)) return 82;

  const maxDist = maxAllowedEdits(isCodePrefix ? maxLen : qLetters.length);
  if (maxDist === 0) return 0;

  let best = 0;
  const dFull = boundedDamerauLevenshtein(qLetters, tLetters, maxDist);
  if (dFull <= maxDist) {
    best = Math.max(best, 84 - dFull * 12);
  }
  if (tLetters.length > qLetters.length && qLetters.length >= 3) {
    const pref1 = tLetters.slice(0, qLetters.length);
    const pref2 = tLetters.slice(0, qLetters.length + 1);
    const d1 = boundedDamerauLevenshtein(qLetters, pref1, maxDist);
    const d2 = boundedDamerauLevenshtein(qLetters, pref2, maxDist);
    const dpMin = Math.min(d1, d2);
    if (dpMin <= maxDist) {
      best = Math.max(best, 80 - dpMin * 12);
    }
  }
  return best;
}

function scoreSingleToken(qt, candidates, fieldCompacts, joinedCompact) {
  if (!qt) return 100;
  const qtHasDigit = /\d/.test(qt);
  const qtHasLetter = /[a-z]/.test(qt);
  const qtCode = compactCodeNormalize(qt);

  if (qtHasDigit) {
    if (fieldCompacts.some((fc) => fc.includes(qt))) {
      for (const c of candidates) {
        if (c === qt) return 100;
        if (c.startsWith(qt)) return 94;
      }
      return 88;
    }
    if (
      qtCode &&
      fieldCompacts.some((fc) => digitsMatchStrict(qt, fc) && compactCodeNormalize(fc).includes(qtCode))
    ) {
      return 87;
    }
  } else if (joinedCompact.includes(qt)) {
    for (const c of candidates) {
      if (c === qt) return 100;
      if (c.startsWith(qt)) return 94;
    }
    return 88;
  }

  // Pure digit token: strictly numbers only (no fuzzy edits on digits)
  if (qtHasDigit && !qtHasLetter) {
    for (const cand of candidates) {
      if (digitsMatchStrict(qt, cand)) return 88;
    }
    return 0;
  }

  let best = 0;
  if (qtHasDigit && qtHasLetter) {
    const qLetters = qt.replace(/[^a-z]+/g, '');
    const qDigits = qt.replace(/[^0-9]+/g, '');
    for (const cand of candidates) {
      if (!cand || !/\d/.test(cand) || !/[a-z]/.test(cand)) continue;
      const sameLeadingClass = (/^[a-z]/.test(qt) && /^[a-z]/.test(cand)) || (/^\d/.test(qt) && /^\d/.test(cand));
      if (!sameLeadingClass) continue;
      if (!digitsMatchStrict(qt, cand)) continue;

      const tLetters = cand.replace(/[^a-z]+/g, '');
      const lScore = scoreLettersOnly(qLetters, tLetters, true);
      if (lScore <= 0) continue;
      const tDigits = cand.replace(/[^0-9]+/g, '');
      const exactBonus = qDigits === tDigits ? 4 : 0;
      best = Math.max(best, Math.min(89, lScore - 8 + exactBonus));
    }
    return best;
  }

  // Pure letter token: allow full letter-only fuzzy matching
  for (const cand of candidates) {
    if (!cand) continue;
    const candHasDigit = /\d/.test(cand);
    const tLetters = cand.replace(/[^a-z]+/g, '');
    if (candHasDigit && tLetters.length < 2) continue;
    const sc = scoreLettersOnly(qt, tLetters, false);
    if (sc > best) best = sc;
  }
  return best;
}

/**
 * Scores a record's searchable fields against a query string.
 * Returns { matched: boolean, score: number } (score 0..100).
 */
function scoreFuzzyMatch(query, fields = []) {
  const rawQ = String(query || '').trim();
  if (!rawQ) return { matched: true, score: 100 };

  const cleanFields = fields
    .filter((f) => f !== null && f !== undefined && f !== '')
    .map((f) => String(f));
  if (cleanFields.length === 0) return { matched: false, score: 0 };

  const fieldCompacts = cleanFields.map((f) => compactNormalize(f));
  const qCompact = compactNormalize(rawQ);
  const queryHasDigits = /\d/.test(qCompact);

  if (qCompact && fieldCompacts.some((fc) => fc === qCompact)) {
    return { matched: true, score: 100 };
  }
  if (qCompact) {
    let minPrefixDiff = Infinity;
    for (const fComp of fieldCompacts) {
      if (fComp.startsWith(qCompact)) {
        const diff = fComp.length - qCompact.length;
        if (diff < minPrefixDiff) minPrefixDiff = diff;
      }
    }
    if (minPrefixDiff !== Infinity) {
      return {
        matched: true,
        score: 99 - Math.min(4, Math.floor(minPrefixDiff / 3))
      };
    }
  }

  const joinedCompact = compactNormalize(cleanFields.join(' '));
  const qCodeCompact = compactCodeNormalize(rawQ);

  if (queryHasDigits) {
    if (qCompact && fieldCompacts.some((fc) => fc.includes(qCompact))) {
      return { matched: true, score: 94 };
    }
    if (
      qCodeCompact &&
      fieldCompacts.some((fc) => digitsMatchStrict(qCompact, fc) && compactCodeNormalize(fc).includes(qCodeCompact))
    ) {
      return { matched: true, score: 92 };
    }
  } else {
    const tCodeCompact = compactCodeNormalize(cleanFields.join(' '));
    if (qCompact && joinedCompact.includes(qCompact)) {
      return { matched: true, score: 94 };
    }
    if (qCodeCompact && tCodeCompact && tCodeCompact.includes(qCodeCompact)) {
      return { matched: true, score: 92 };
    }
  }

  const qTokens = tokenizeAlphaNum(rawQ);
  if (qTokens.length === 0) return { matched: true, score: 100 };

  // Build candidate tokens within each individual field so numbers from one field never merge with letters of another
  const candSet = new Set();
  for (const f of cleanFields) {
    const fTokens = tokenizeAlphaNum(f);
    for (let i = 0; i < fTokens.length; i += 1) {
      candSet.add(fTokens[i]);
      if (i + 1 < fTokens.length) candSet.add(fTokens[i] + fTokens[i + 1]);
      if (i + 2 < fTokens.length) candSet.add(fTokens[i] + fTokens[i + 1] + fTokens[i + 2]);
    }
  }
  const candidates = Array.from(candSet);

  let totalScore = 0;
  let failed = false;
  for (const qt of qTokens) {
    const s = scoreSingleToken(qt, candidates, fieldCompacts, joinedCompact);
    if (s <= 0) {
      failed = true;
      break;
    }
    totalScore += s;
  }

  if (!failed) {
    return {
      matched: true,
      score: Math.round(totalScore / qTokens.length)
    };
  }

  // Fallback for collapsed single long word or spaced/hyphenated mixed code (e.g. "ps 81" -> "P1781")
  if (
    (qTokens.length === 1 && qCompact.length >= 5) ||
    (qTokens.length > 1 && /[a-z]/.test(qCompact) && /\d/.test(qCompact))
  ) {
    const compactScore = scoreSingleToken(qCompact, candidates, fieldCompacts, joinedCompact);
    if (compactScore > 0) return { matched: true, score: compactScore };
  }

  return { matched: false, score: 0 };
}

/**
 * Filters & ranks items by fuzzy match score (preserving input order on ties).
 */
function filterAndRankFuzzy(items = [], query = '', extractFields = (x) => [x]) {
  const rawQ = String(query || '').trim();
  if (!rawQ) return items;

  const scored = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const res = scoreFuzzyMatch(rawQ, extractFields(item));
    if (res.matched) {
      scored.push({ item, score: res.score, idx: i });
    }
  }
  scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
  return scored.map((s) => s.item);
}

/**
 * Fast bigram pre-filter for huge catalogs (e.g. 22k+ HSN codes) before running Damerau-Levenshtein ranking.
 */
function preFilterFuzzyCandidates(items = [], query = '', extractText, maxCandidates = 250) {
  const qCompact = compactNormalize(query);
  if (qCompact.length < 2) return items.slice(0, maxCandidates);

  const bigrams = new Set();
  for (let i = 0; i < qCompact.length - 1; i += 1) {
    bigrams.add(qCompact.slice(i, i + 2));
  }

  const scored = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const text = compactNormalize(extractText ? extractText(item) : item);
    if (!text) continue;
    let hits = 0;
    for (const bg of bigrams) {
      if (text.includes(bg)) hits += 1;
    }
    if (hits > 0) {
      scored.push({ item, hits });
    }
  }
  scored.sort((a, b) => b.hits - a.hits);
  return scored.slice(0, maxCandidates).map((entry) => entry.item);
}

module.exports = {
  compactNormalize,
  tokenizeAlphaNum,
  scoreFuzzyMatch,
  filterAndRankFuzzy,
  preFilterFuzzyCandidates
};
