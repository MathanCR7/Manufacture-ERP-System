/**
 * Backend shared email sanitization & validation utilities.
 */

const WHITESPACE_AND_INVISIBLE_GLOBAL = /[\s\u00A0\u200B-\u200D\uFEFF]+/g;
const WHITESPACE_TEST = /[\s\u00A0\u200B-\u200D\uFEFF]/;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Strips all whitespace and invisible characters from an email string.
 * @param {unknown} value
 * @returns {string}
 */
function sanitizeEmailValue(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(WHITESPACE_AND_INVISIBLE_GLOBAL, '');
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
 * Validates strict email format without whitespace.
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidEmailNoSpaces(value) {
  const str = String(value ?? '');
  if (!str || WHITESPACE_TEST.test(str)) return false;
  return EMAIL_FORMAT.test(str);
}

module.exports = {
  EMAIL_FORMAT,
  sanitizeEmailValue,
  hasEmailWhitespace,
  isValidEmailNoSpaces,
};
