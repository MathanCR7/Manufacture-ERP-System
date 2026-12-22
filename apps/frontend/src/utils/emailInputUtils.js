/**
 * Shared email input sanitization and space-blocking utilities.
 */

const WHITESPACE_AND_INVISIBLE_REGEX = /[\s\u00A0\u200B-\u200D\uFEFF]+/g;
const WHITESPACE_TEST_REGEX = /[\s\u00A0\u200B-\u200D\uFEFF]/;
const EMAIL_FORMAT_REGEX = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/;

/**
 * Removes all spaces, tabs, newlines, non-breaking spaces, and zero-width chars from an email string.
 * Auto-converts uppercase letters to lowercase.
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeEmailValue(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(WHITESPACE_AND_INVISIBLE_REGEX, '').toLowerCase();
}

/**
 * Live strict email sanitizer enforcing:
 * - Lowercase a-z only (auto-converts uppercase)
 * - Numbers 0-9 allowed
 * - Special chars . _ % + - allowed (local part) and . - (domain)
 * - Spaces completely removed
 * - Exactly one @ max
 * - No consecutive dots (..)
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeStrictEmail(value) {
  if (value === null || value === undefined) return '';
  let str = String(value)
    .replace(WHITESPACE_AND_INVISIBLE_REGEX, '')
    .toLowerCase();

  // Keep only allowed email characters
  str = str.replace(/[^a-z0-9._%+\-@]/g, '');

  // Enforce at most one '@'
  const firstAt = str.indexOf('@');
  if (firstAt !== -1) {
    const local = str
      .slice(0, firstAt)
      .replace(/\.{2,}/g, '.');
    const domain = str
      .slice(firstAt + 1)
      .replace(/@+/g, '')
      .replace(/[^a-z0-9.-]/g, '')
      .replace(/\.{2,}/g, '.');
    str = `${local}@${domain}`;
  } else {
    str = str.replace(/\.{2,}/g, '.');
  }

  return str;
}

/**
 * Evaluates all strict email rules for real-time UI feedback and form submission.
 * @param {unknown} value
 * @returns {{ valid: boolean, error: string, rules: Array<{ id: string, label: string, passed: boolean }> }}
 */
export function validateStrictEmail(value) {
  const raw = String(value ?? '');
  const hasSpace = WHITESPACE_TEST_REGEX.test(raw);
  const str = raw.toLowerCase();
  const atMatches = str.match(/@/g) || [];
  const hasSingleAt = atMatches.length === 1;
  const [localPart = '', domainPart = ''] = hasSingleAt ? str.split('@') : [str, ''];

  const hasValidChars =
    !str ||
    (hasSingleAt
      ? /^[a-z0-9._%+-]*$/.test(localPart) && /^[a-z0-9.-]*$/.test(domainPart)
      : /^[a-z0-9._%+\-@]*$/.test(str));
  const noConsecutiveDots = !str.includes('..');
  const localEdgeDotsOk =
    Boolean(localPart) && !localPart.startsWith('.') && !localPart.endsWith('.');
  const domainParts = domainPart ? domainPart.split('.') : [];
  const hasDomain =
    hasSingleAt &&
    domainParts.length >= 2 &&
    domainParts.slice(0, -1).every((label) => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
  const extension = domainParts.length >= 2 ? domainParts[domainParts.length - 1] : '';
  const hasValidExtension = /^[a-z]{2,}$/.test(extension);

  const rules = [
    { id: 'chars', label: 'a–z, 0–9, . _ % + - only', passed: hasValidChars && Boolean(str) },
    { id: 'noSpace', label: 'No spaces', passed: !hasSpace },
    { id: 'at', label: 'Exactly one @', passed: hasSingleAt },
    { id: 'dots', label: 'No consecutive dots (..)', passed: noConsecutiveDots },
    { id: 'edgeDots', label: 'Local part cannot start/end with dot', passed: localEdgeDotsOk },
    { id: 'domain', label: 'Valid domain required', passed: hasDomain },
    { id: 'tld', label: 'Extension min 2 letters', passed: hasValidExtension },
  ];

  if (!raw) {
    return { valid: false, error: 'Email is required', rules };
  }
  if (hasSpace) {
    return { valid: false, error: 'Spaces are not allowed in email address', rules };
  }
  if (!hasValidChars) {
    return { valid: false, error: 'Only a–z, 0–9, and . _ % + - characters are allowed', rules };
  }
  if (atMatches.length === 0) {
    return { valid: false, error: 'Email must contain exactly one @', rules };
  }
  if (atMatches.length > 1) {
    return { valid: false, error: 'Only one @ is allowed in email address', rules };
  }
  if (!noConsecutiveDots) {
    return { valid: false, error: 'Consecutive dots (..) are not allowed', rules };
  }
  if (!localPart) {
    return { valid: false, error: 'Email username before @ is required', rules };
  }
  if (localPart.startsWith('.') || localPart.endsWith('.')) {
    return { valid: false, error: 'Local part cannot start or end with a dot (.)', rules };
  }
  if (!hasDomain) {
    return { valid: false, error: 'Valid domain name is required after @', rules };
  }
  if (!hasValidExtension) {
    return { valid: false, error: 'Domain extension must be at least 2 letters (e.g. .in, .com)', rules };
  }

  return { valid: true, error: '', rules };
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
 * Validates non-empty strict email syntax with zero spaces.
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidEmailNoSpaces(value) {
  const str = String(value ?? '');
  if (!str || WHITESPACE_TEST_REGEX.test(str)) return false;
  const lowered = str.toLowerCase();
  if (lowered.includes('..')) return false;
  const parts = lowered.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || local.startsWith('.') || local.endsWith('.')) return false;
  if (!domain || !domain.includes('.')) return false;
  return EMAIL_FORMAT_REGEX.test(lowered) && validateStrictEmail(lowered).valid;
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
