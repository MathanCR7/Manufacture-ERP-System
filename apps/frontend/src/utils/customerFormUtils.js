import {
  DEFAULT_COUNTRY_CODE,
  getCountryByIsoCode,
  parseStoredPhone,
  sanitizePhoneDigits,
  validatePhoneForCountry,
} from '@/constants/countryPhoneCodes';
import {
  sanitizeStrictEmail,
  validateStrictEmail,
} from '@/utils/emailInputUtils';
import {
  GSTIN_REGEX,
  composeAddressLines,
} from '@/utils/supplierFormUtils';

export { GSTIN_REGEX, composeAddressLines };

/**
 * Returns today's local date formatted as YYYY-MM-DD (timezone-safe for IST).
 */
export function getTodayLocalYmd() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats a Date object or stored date string to YYYY-MM-DD without UTC day shift.
 * - For ISO/date strings beginning with YYYY-MM-DD, preserves the calendar date verbatim.
 * - For Date instances (such as DatePicker selections), reads local year/month/day.
 */
export function formatDateToLocalYmd(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return '';
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(
      parsed.getDate()
    ).padStart(2, '0')}`;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(
      value.getDate()
    ).padStart(2, '0')}`;
  }
  return '';
}

/**
 * Creates a blank customer form state with India (+91) defaults,
 * WhatsApp synced to mobile, 3-line addresses, and today's date in Date of Anniversary.
 * Opening Balance and Credit Limit are intentionally excluded from the UI form.
 */
export function createEmptyCustomerFormState() {
  return {
    name: '',
    phoneCountryIso: DEFAULT_COUNTRY_CODE,
    phoneCountryCode: '+91',
    phone: '',
    whatsappSameAsPhone: true,
    whatsappCountryIso: DEFAULT_COUNTRY_CODE,
    whatsappCountryCode: '+91',
    whatsappNumber: '',
    email: '',
    customerType: 'B2B',
    gstin: '',
    defaultDiscount: '',
    dob: '',
    doa: getTodayLocalYmd(),
    addressLine1: '',
    addressLine2: '',
    addressLine3: '',
    sameAsDeliveryAddress: true,
    deliveryAddressLine1: '',
    deliveryAddressLine2: '',
    deliveryAddressLine3: '',
    note: '',
  };
}

/**
 * Hydrates the customer form state from an existing Customer API record (Edit mode),
 * preserving legacy single-string phone/address data and existing dob/doa dates verbatim.
 */
export function hydrateCustomerFormState(customer) {
  if (!customer) return createEmptyCustomerFormState();

  const parsedPhone = parseStoredPhone(customer.phone, customer.phoneCountryCode || '+91');
  const hasStoredWa = Boolean(String(customer.whatsappNumber || '').trim());
  const parsedWaRaw = hasStoredWa
    ? parseStoredPhone(
        customer.whatsappNumber,
        customer.whatsappCountryCode || parsedPhone.dialCode || '+91'
      )
    : parsedPhone;

  const inferredSameWa =
    customer.whatsappSameAsPhone !== undefined && customer.whatsappSameAsPhone !== null
      ? Boolean(customer.whatsappSameAsPhone)
      : !hasStoredWa ||
        (parsedWaRaw.dialCode === parsedPhone.dialCode &&
          parsedWaRaw.number === parsedPhone.number);

  const parsedWa = inferredSameWa ? parsedPhone : parsedWaRaw;

  const hasStructuredPrimary = Boolean(
    customer.addressLine1 || customer.addressLine2 || customer.addressLine3
  );
  const addressLine1 = hasStructuredPrimary
    ? customer.addressLine1 || ''
    : customer.address || '';
  const addressLine2 = hasStructuredPrimary ? customer.addressLine2 || '' : '';
  const addressLine3 = hasStructuredPrimary ? customer.addressLine3 || '' : '';

  const hasStructuredDelivery = Boolean(
    customer.deliveryAddressLine1 ||
      customer.deliveryAddressLine2 ||
      customer.deliveryAddressLine3
  );
  const sameAsDelivery =
    customer.sameAsDeliveryAddress !== undefined && customer.sameAsDeliveryAddress !== null
      ? Boolean(customer.sameAsDeliveryAddress)
      : !hasStructuredDelivery && !customer.deliveryAddress;

  const deliveryAddressLine1 = sameAsDelivery
    ? addressLine1
    : hasStructuredDelivery
    ? customer.deliveryAddressLine1 || ''
    : customer.deliveryAddress || '';
  const deliveryAddressLine2 = sameAsDelivery
    ? addressLine2
    : hasStructuredDelivery
    ? customer.deliveryAddressLine2 || ''
    : '';
  const deliveryAddressLine3 = sameAsDelivery
    ? addressLine3
    : hasStructuredDelivery
    ? customer.deliveryAddressLine3 || ''
    : '';

  return {
    name: customer.name || '',
    phoneCountryIso: parsedPhone.countryIso,
    phoneCountryCode: parsedPhone.dialCode,
    phone: parsedPhone.number,
    whatsappSameAsPhone: inferredSameWa,
    whatsappCountryIso: parsedWa.countryIso,
    whatsappCountryCode: parsedWa.dialCode,
    whatsappNumber: parsedWa.number,
    email: sanitizeStrictEmail(customer.email || ''),
    customerType: customer.customerType || 'B2B',
    gstin: String(customer.gstin || '').toUpperCase(),
    defaultDiscount:
      customer.defaultDiscount !== undefined && customer.defaultDiscount !== null
        ? String(customer.defaultDiscount)
        : '',
    dob: formatDateToLocalYmd(customer.dob),
    doa: formatDateToLocalYmd(customer.doa),
    addressLine1,
    addressLine2,
    addressLine3,
    sameAsDeliveryAddress: sameAsDelivery,
    deliveryAddressLine1,
    deliveryAddressLine2,
    deliveryAddressLine3,
    note: customer.note || '',
  };
}

/**
 * Validates the customer form state and builds the clean backend API payload.
 * Opening Balance and Credit Limit are intentionally omitted so edits preserve existing DB values.
 */
export function validateAndBuildCustomerPayload(form) {
  const errors = {};

  const cleanName = String(form.name || '').trim();
  if (!cleanName) {
    errors.name = 'Customer Name is required';
  }

  const primaryCountry = getCountryByIsoCode(form.phoneCountryIso);
  const phoneDigits = sanitizePhoneDigits(form.phone, primaryCountry);
  const phoneCheck = validatePhoneForCountry(phoneDigits, primaryCountry);
  if (!phoneCheck.valid) {
    errors.phone = phoneCheck.error;
  }

  const whatsappSameAsPhone = Boolean(form.whatsappSameAsPhone);
  let waCountryCode = primaryCountry.dialCode;
  let waDigits = phoneDigits;

  if (!whatsappSameAsPhone) {
    const waCountry = getCountryByIsoCode(form.whatsappCountryIso || DEFAULT_COUNTRY_CODE);
    const cleanedWa = sanitizePhoneDigits(form.whatsappNumber, waCountry);
    waCountryCode = waCountry.dialCode;
    if (cleanedWa) {
      const waCheck = validatePhoneForCountry(cleanedWa, waCountry);
      if (!waCheck.valid) {
        errors.whatsappNumber = `WhatsApp: ${waCheck.error}`;
      } else {
        waDigits = cleanedWa;
      }
    } else {
      waDigits = null;
    }
  }

  const rawEmail = String(form.email || '');
  let cleanEmail = '';
  if (rawEmail.trim() !== '') {
    const emailCheck = validateStrictEmail(rawEmail);
    if (!emailCheck.valid) {
      errors.email = emailCheck.error;
    } else {
      cleanEmail = sanitizeStrictEmail(rawEmail);
    }
  }

  const cleanGstin = String(form.gstin || '').trim().toUpperCase();
  if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
    errors.gstin = 'Invalid GSTIN format (15 characters: e.g. 33AABCL0702C1ZG)';
  }

  let defaultDiscount = 0;
  const rawDiscount = String(form.defaultDiscount ?? '').trim();
  if (rawDiscount !== '') {
    const parsedDisc = Number(rawDiscount);
    if (!Number.isFinite(parsedDisc) || parsedDisc < 0 || parsedDisc > 100) {
      errors.defaultDiscount = 'Default discount must be between 0 and 100%';
    } else {
      defaultDiscount = parsedDisc;
    }
  }

  const addr1 = String(form.addressLine1 || '').trim();
  const addr2 = String(form.addressLine2 || '').trim();
  const addr3 = String(form.addressLine3 || '').trim();
  const composedAddress = composeAddressLines(addr1, addr2, addr3);

  const sameAsDeliveryAddress = Boolean(form.sameAsDeliveryAddress);
  const d1 = sameAsDeliveryAddress ? addr1 : String(form.deliveryAddressLine1 || '').trim();
  const d2 = sameAsDeliveryAddress ? addr2 : String(form.deliveryAddressLine2 || '').trim();
  const d3 = sameAsDeliveryAddress ? addr3 : String(form.deliveryAddressLine3 || '').trim();
  const composedDelivery = composeAddressLines(d1, d2, d3);

  if (composedAddress && !sameAsDeliveryAddress && !composedDelivery) {
    errors.deliveryAddress = 'Enter Delivery Address or check "Same as Delivery Address"';
  }

  const errorKeys = Object.keys(errors);
  if (errorKeys.length > 0) {
    return {
      ok: false,
      errors,
      firstError: errors[errorKeys[0]],
    };
  }

  return {
    ok: true,
    errors: {},
    payload: {
      name: cleanName,
      contactPerson: cleanName,
      phoneCountryCode: primaryCountry.dialCode,
      phone: phoneDigits,
      whatsappSameAsPhone,
      whatsappCountryCode: waCountryCode,
      whatsappNumber: waDigits,
      email: cleanEmail || null,
      customerType: form.customerType || 'B2B',
      gstin: cleanGstin || null,
      defaultDiscount,
      dob: formatDateToLocalYmd(form.dob) || null,
      doa: formatDateToLocalYmd(form.doa) || null,
      address: composedAddress || null,
      addressLine1: addr1 || null,
      addressLine2: addr2 || null,
      addressLine3: addr3 || null,
      sameAsDeliveryAddress,
      deliveryAddress: composedDelivery || null,
      deliveryAddressLine1: d1 || null,
      deliveryAddressLine2: d2 || null,
      deliveryAddressLine3: d3 || null,
      note: String(form.note || '').trim() || null,
    },
  };
}
