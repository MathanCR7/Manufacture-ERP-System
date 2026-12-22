/**
 * Backend shared email sanitization & validation utilities.
 */

const WHITESPACE_AND_INVISIBLE_GLOBAL = /[\s\u00A0\u200B-\u200D\uFEFF]+/g;
const WHITESPACE_TEST = /[\s\u00A0\u200B-\u200D\uFEFF]/;
const EMAIL_FORMAT = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;

/**
 * Strips all whitespace and invisible characters from an email string and auto-lowercases letters.
 * @param {unknown} value
 * @returns {string}
 */
function sanitizeEmailValue(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(WHITESPACE_AND_INVISIBLE_GLOBAL, '').toLowerCase();
}

/**
 * Returns true if the string contains any space, tab, newline, NBSP, or zero-width character.
 * @param {unknown} value
 * @returns {boolean}
 */
function hasEmailWhitespace(value) {
  if (value === null || value === undefined) return false;
  return WHITESPACE_TEST.test(String(value));
}

/**
 * Validates strict email format without whitespace:
 * - Letters a-z (uppercase auto-lowercased for validation)
 * - Numbers 0-9, special chars . _ % + -
 * - Exactly one @
 * - No consecutive dots (..)
 * - Local part cannot start/end with dot (.)
 * - Valid domain and extension min 2 letters
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidEmailNoSpaces(value) {
  const str = String(value ?? '');
  if (!str || WHITESPACE_TEST.test(str)) return false;
  const lowered = str.toLowerCase();
  if (lowered.includes('..')) return false;
  const parts = lowered.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.startsWith('.') || local.endsWith('.')) return false;
  if (!domain || !domain.includes('.')) return false;
  return EMAIL_FORMAT.test(lowered);
}

module.exports = {
  EMAIL_FORMAT,
  sanitizeEmailValue,
  hasEmailWhitespace,
  isValidEmailNoSpaces,
};
