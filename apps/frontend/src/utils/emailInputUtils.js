/**
 * Shared email input sanitization and space-blocking utilities.
 */

const WHITESPACE_AND_INVISIBLE_REGEX = /[\s\u00A0\u200B-\u200D\uFEFF]+/g;
const WHITESPACE_TEST_REGEX = /[\s\u00A0\u200B-\u200D\uFEFF]/;
const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Removes all spaces, tabs, newlines, non-breaking spaces, and zero-width chars from an email string.
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeEmailValue(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(WHITESPACE_AND_INVISIBLE_REGEX, '');
}

/**
 * Checks whether a value contains any space or whitespace character.
 * @param {unknown} value
 * @returns {boolean}
 */
export function hasEmailWhitespace(value) {
  if (value === null || value === undefined) return false;
  return WHITESPACE_TEST_REGEX.test(String(value));
}

/**
 * Validates non-empty email syntax with zero spaces.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidEmailNoSpaces(value) {
  const str = String(value ?? '');
  if (!str || WHITESPACE_TEST_REGEX.test(str)) return false;
  return EMAIL_FORMAT_REGEX.test(str);
}

/**
 * Prevents Spacebar input on email fields.
 * @param {KeyboardEvent} e
 */
export function blockEmailSpaceKeyDown(e) {
  if (!e) return;
  if (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space') {
    e.preventDefault();
  }
}

/**
 * Blocks standalone space insertion (including mobile virtual keyboards via beforeinput)
 * while still allowing multi-character paste so onChange can strip pasted spaces.
 * @param {InputEvent} e
 */
export function blockEmailSpaceBeforeInput(e) {
  if (!e || typeof e.data !== 'string') return;
  if (WHITESPACE_TEST_REGEX.test(e.data) && !sanitizeEmailValue(e.data)) {
    e.preventDefault();
  }
}

/**
 * Creates a react-hook-form `onChange` handler that strips spaces immediately
 * on paste, autofill, or mobile input while keeping validation synced.
 * @param {string} fieldName
 * @param {(name: string, val: string, opts?: object) => void} setValue
 * @returns {(e: Event) => void}
 */
export function createRhfEmailChangeHandler(fieldName, setValue) {
  return (e) => {
    const raw = e?.target?.value ?? '';
    const cleaned = sanitizeEmailValue(raw);
    if (cleaned !== raw) {
      if (e?.target) e.target.value = cleaned;
      if (typeof setValue === 'function') {
        setValue(fieldName, cleaned, { shouldValidate: true, shouldDirty: true });
      }
    }
  };
}
