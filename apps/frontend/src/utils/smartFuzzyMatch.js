/**
 * Typo-tolerant, case-insensitive, space/symbol-agnostic search scorer for UI lists.
 * Handles:
 * - Uppercase/lowercase differences ("satnam" == "SATNAM")
 * - Extra/missing spaces & punctuation ("sat nam" == "satnamprint" == "PO 2026 11" == "PO-2026-11")
 * - Spelling mistakes via bounded Damerau-Levenshtein distance ("satnm" -> "SATNAM", "pakaging" -> "PACKAGING")
 */

import { scoreFuzzyMatch as scoreFuzzyMatchCore } from './fuzzySearch.js';

export function compactNormalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function tokenizeAlphaNum(str) {
  return String(str || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Scores a record's searchable fields against a query string.
 * Delegates to the shared letter-only fuzzy / strict-digit engine so frontend search
 * components behave consistently. Signature order: (query, fields) -> { matched, score }.
 */
export function scoreFuzzyMatch(query, fields = []) {
  return scoreFuzzyMatchCore(fields, query);
}

export function filterAndRankFuzzy(items = [], query = '', extractFields = (x) => [x]) {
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
