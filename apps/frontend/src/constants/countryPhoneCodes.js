/**
 * International country calling codes with expected national mobile digit length.
 * Default country is India (IN, +91, 10 digits).
 * Keyed uniquely by ISO-3166 alpha-2 code so shared dial codes (e.g. US/CA +1) remain distinct.
 */
export const COUNTRY_PHONE_CODES = [
  { code: 'IN', name: 'India', dialCode: '+91', flag: '🇮🇳', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'US', name: 'United States', dialCode: '+1', flag: '🇺🇸', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'CA', name: 'Canada', dialCode: '+1', flag: '🇨🇦', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'GB', name: 'United Kingdom', dialCode: '+44', flag: '🇬🇧', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'AE', name: 'United Arab Emirates', dialCode: '+971', flag: '🇦🇪', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'SA', name: 'Saudi Arabia', dialCode: '+966', flag: '🇸🇦', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'QA', name: 'Qatar', dialCode: '+974', flag: '🇶🇦', digits: 8, minDigits: 8, maxDigits: 8 },
  { code: 'KW', name: 'Kuwait', dialCode: '+965', flag: '🇰🇼', digits: 8, minDigits: 8, maxDigits: 8 },
  { code: 'OM', name: 'Oman', dialCode: '+968', flag: '🇴🇲', digits: 8, minDigits: 8, maxDigits: 8 },
  { code: 'BH', name: 'Bahrain', dialCode: '+973', flag: '🇧🇭', digits: 8, minDigits: 8, maxDigits: 8 },
  { code: 'SG', name: 'Singapore', dialCode: '+65', flag: '🇸🇬', digits: 8, minDigits: 8, maxDigits: 8 },
  { code: 'MY', name: 'Malaysia', dialCode: '+60', flag: '🇲🇾', digits: 9, minDigits: 9, maxDigits: 10 },
  { code: 'LK', name: 'Sri Lanka', dialCode: '+94', flag: '🇱🇰', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'BD', name: 'Bangladesh', dialCode: '+880', flag: '🇧🇩', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'NP', name: 'Nepal', dialCode: '+977', flag: '🇳🇵', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'PK', name: 'Pakistan', dialCode: '+92', flag: '🇵🇰', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'CN', name: 'China', dialCode: '+86', flag: '🇨🇳', digits: 11, minDigits: 11, maxDigits: 11 },
  { code: 'JP', name: 'Japan', dialCode: '+81', flag: '🇯🇵', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'KR', name: 'South Korea', dialCode: '+82', flag: '🇰🇷', digits: 10, minDigits: 9, maxDigits: 10 },
  { code: 'HK', name: 'Hong Kong', dialCode: '+852', flag: '🇭🇰', digits: 8, minDigits: 8, maxDigits: 8 },
  { code: 'TW', name: 'Taiwan', dialCode: '+886', flag: '🇹🇼', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'AU', name: 'Australia', dialCode: '+61', flag: '🇦🇺', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'NZ', name: 'New Zealand', dialCode: '+64', flag: '🇳🇿', digits: 9, minDigits: 8, maxDigits: 10 },
  { code: 'DE', name: 'Germany', dialCode: '+49', flag: '🇩🇪', digits: 11, minDigits: 10, maxDigits: 11 },
  { code: 'FR', name: 'France', dialCode: '+33', flag: '🇫🇷', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'IT', name: 'Italy', dialCode: '+39', flag: '🇮🇹', digits: 10, minDigits: 9, maxDigits: 10 },
  { code: 'ES', name: 'Spain', dialCode: '+34', flag: '🇪🇸', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'NL', name: 'Netherlands', dialCode: '+31', flag: '🇳🇱', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'CH', name: 'Switzerland', dialCode: '+41', flag: '🇨🇭', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'SE', name: 'Sweden', dialCode: '+46', flag: '🇸🇪', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'RU', name: 'Russia', dialCode: '+7', flag: '🇷🇺', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'TR', name: 'Turkey', dialCode: '+90', flag: '🇹🇷', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'ID', name: 'Indonesia', dialCode: '+62', flag: '🇮🇩', digits: 10, minDigits: 9, maxDigits: 12 },
  { code: 'TH', name: 'Thailand', dialCode: '+66', flag: '🇹🇭', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'VN', name: 'Vietnam', dialCode: '+84', flag: '🇻🇳', digits: 9, minDigits: 9, maxDigits: 10 },
  { code: 'PH', name: 'Philippines', dialCode: '+63', flag: '🇵🇭', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'ZA', name: 'South Africa', dialCode: '+27', flag: '🇿🇦', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'EG', name: 'Egypt', dialCode: '+20', flag: '🇪🇬', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'NG', name: 'Nigeria', dialCode: '+234', flag: '🇳🇬', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'KE', name: 'Kenya', dialCode: '+254', flag: '🇰🇪', digits: 9, minDigits: 9, maxDigits: 9 },
  { code: 'BR', name: 'Brazil', dialCode: '+55', flag: '🇧🇷', digits: 11, minDigits: 10, maxDigits: 11 },
  { code: 'MX', name: 'Mexico', dialCode: '+52', flag: '🇲🇽', digits: 10, minDigits: 10, maxDigits: 10 },
  { code: 'IL', name: 'Israel', dialCode: '+972', flag: '🇮🇱', digits: 9, minDigits: 9, maxDigits: 9 },
];

export const DEFAULT_COUNTRY_CODE = 'IN';

export function getCountryByIsoCode(code) {
  return COUNTRY_PHONE_CODES.find((c) => c.code === code) || COUNTRY_PHONE_CODES[0];
}

export function getCountryByDialCode(dialCode) {
  const norm = String(dialCode || '+91').trim();
  const formatted = norm.startsWith('+') ? norm : `+${norm}`;
  return COUNTRY_PHONE_CODES.find((c) => c.dialCode === formatted) || COUNTRY_PHONE_CODES[0];
}

/**
 * Strips everything except 0-9 and clamps to maxDigits for the selected country.
 */
export function sanitizePhoneDigits(value, country = COUNTRY_PHONE_CODES[0]) {
  const max = country?.maxDigits || country?.digits || 10;
  return String(value ?? '').replace(/[^0-9]/g, '').slice(0, max);
}

/**
 * Validates phone digits for the selected country.
 */
export function validatePhoneForCountry(value, country = COUNTRY_PHONE_CODES[0]) {
  const digitsOnly = String(value ?? '').replace(/[^0-9]/g, '');
  const min = country?.minDigits || country?.digits || 10;
  const max = country?.maxDigits || country?.digits || 10;
  if (!digitsOnly) {
    return { valid: false, error: 'Phone number is required' };
  }
  if (digitsOnly.length < min || digitsOnly.length > max) {
    const reqText = min === max ? `${min} digits` : `${min}–${max} digits`;
    return {
      valid: false,
      error: `${country?.name || 'Phone'} (${country?.dialCode || '+91'}) requires ${reqText} (entered ${digitsOnly.length})`,
    };
  }
  return { valid: true, error: '' };
}

/**
 * Parses a legacy stored phone string (e.g. "9876543210", "+919876543210", "+971501234567")
 * plus an optional stored phoneCountryCode into { countryIso, dialCode, number }.
 */
export function parseStoredPhone(phone, storedCountryCode = '+91') {
  const raw = String(phone || '').trim();
  if (!raw) {
    const c = getCountryByDialCode(storedCountryCode || '+91');
    return { countryIso: c.code, dialCode: c.dialCode, number: '' };
  }

  // Prefer explicit storedCountryCode when phone is digits-only
  if (storedCountryCode && !raw.startsWith('+')) {
    const c = getCountryByDialCode(storedCountryCode);
    let num = raw.replace(/[^0-9]/g, '');
    const dialDigits = c.dialCode.replace('+', '');
    if (c.code === 'IN' && num.length === 12 && num.startsWith('91')) {
      num = num.slice(2);
    } else if (num.length > c.maxDigits && num.startsWith(dialDigits)) {
      num = num.slice(dialDigits.length);
    }
    return { countryIso: c.code, dialCode: c.dialCode, number: num.slice(0, c.maxDigits) };
  }

  if (raw.startsWith('+')) {
    const cleaned = raw.replace(/\s+/g, '');
    // Match longest dial code first so +971 matches before +97
    const sorted = [...COUNTRY_PHONE_CODES].sort((a, b) => b.dialCode.length - a.dialCode.length);
    const match = sorted.find((c) => cleaned.startsWith(c.dialCode));
    if (match) {
      return {
        countryIso: match.code,
        dialCode: match.dialCode,
        number: cleaned.slice(match.dialCode.length).replace(/[^0-9]/g, '').slice(0, match.maxDigits),
      };
    }
  }

  const india = COUNTRY_PHONE_CODES[0];
  let digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  return { countryIso: india.code, dialCode: india.dialCode, number: digits.slice(0, india.maxDigits) };
}
