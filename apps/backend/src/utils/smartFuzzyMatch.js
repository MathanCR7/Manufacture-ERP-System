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

function tokenizeAlphaNum(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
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

function scoreSingleToken(qt, candidates, tCompact) {
  if (!qt) return 100;
  if (tCompact.includes(qt)) {
    for (const c of candidates) {
      if (c === qt) return 100;
      if (c.startsWith(qt)) return 94;
    }
    return 88;
  }

  const maxDist = maxAllowedEdits(qt.length);
  if (maxDist === 0) return 0;

  let best = 0;
  for (const cand of candidates) {
    if (!cand) continue;
    const dFull = boundedDamerauLevenshtein(qt, cand, maxDist);
    if (dFull <= maxDist) {
      best = Math.max(best, 84 - dFull * 12);
    }
    // Check fuzzy prefix when cand is longer (e.g. typed misspelled start of long word)
    if (cand.length > qt.length) {
      const pref1 = cand.slice(0, qt.length);
      const pref2 = cand.slice(0, qt.length + 1);
      const d1 = boundedDamerauLevenshtein(qt, pref1, maxDist);
      const d2 = boundedDamerauLevenshtein(qt, pref2, maxDist);
      const dpMin = Math.min(d1, d2);
      if (dpMin <= maxDist) {
        best = Math.max(best, 80 - dpMin * 12);
      }
    }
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

  const joined = fields
    .filter((f) => f !== null && f !== undefined && f !== '')
    .map((f) => String(f))
    .join(' ');
  if (!joined) return { matched: false, score: 0 };

  const qCompact = compactNormalize(rawQ);
  const tCompact = compactNormalize(joined);

  if (qCompact && tCompact.includes(qCompact)) {
    return { matched: true, score: 100 };
  }

  const qTokens = tokenizeAlphaNum(rawQ);
  if (qTokens.length === 0) return { matched: true, score: 100 };

  const baseTokens = tokenizeAlphaNum(joined);
  const candidates = [...baseTokens];
  for (let i = 0; i < baseTokens.length - 1; i += 1) {
    candidates.push(baseTokens[i] + baseTokens[i + 1]);
  }
  for (let i = 0; i < baseTokens.length - 2; i += 1) {
    candidates.push(baseTokens[i] + baseTokens[i + 1] + baseTokens[i + 2]);
  }

  let totalScore = 0;
  for (const qt of qTokens) {
    const s = scoreSingleToken(qt, candidates, tCompact);
    if (s <= 0) {
      // Fallback: check merged compact string if multi-word query was typed without spaces AND misspelled
      if (qTokens.length === 1 && qCompact.length >= 5) {
        const compactScore = scoreSingleToken(qCompact, candidates, tCompact);
        if (compactScore > 0) return { matched: true, score: compactScore };
      }
      return { matched: false, score: 0 };
    }
    totalScore += s;
  }

  return {
    matched: true,
    score: Math.round(totalScore / qTokens.length)
  };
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

module.exports = {
  compactNormalize,
  tokenizeAlphaNum,
  scoreFuzzyMatch,
  filterAndRankFuzzy
};
