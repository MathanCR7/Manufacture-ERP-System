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

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Joins up to 3 structured address lines cleanly into a single formatted string
 * for backward compatibility with existing PO / Invoice / GST / PDF views.
 */
export function composeAddressLines(line1 = '', line2 = '', line3 = '') {
  return [line1, line2, line3]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');
}

/**
 * Creates a blank supplier form state with India (+91) defaults.
 */
export function createEmptySupplierFormState() {
  return {
    gstin: '',
    name: '',
    contactPerson: '',
    phoneCountryIso: DEFAULT_COUNTRY_CODE,
    phoneCountryCode: '+91',
    phone: '',
    additionalPhones: [],
    email: '',
    pan: '',
    addressLine1: '',
    addressLine2: '',
    addressLine3: '',
    sameAsDeliveryAddress: false,
    deliveryAddressLine1: '',
    deliveryAddressLine2: '',
    deliveryAddressLine3: '',
    deliveryLocations: [],
    note: '',
    signatureImage: null,
    companySealImage: null,
  };
}

/**
 * Hydrates the shared form state from an existing Supplier API record (Edit mode),
 * seamlessly preserving legacy single-string phone/address data.
 */
export function hydrateSupplierFormState(supplier) {
  if (!supplier) return createEmptySupplierFormState();

  const parsedPhone = parseStoredPhone(supplier.phone, supplier.phoneCountryCode || '+91');
  const additionalPhones = Array.isArray(supplier.additionalPhones)
    ? supplier.additionalPhones.slice(0, 1).map((item, idx) => {
        const parsed = parseStoredPhone(item?.number || item?.phone || '', item?.countryCode || '+91');
        return {
          id: item?.id || `alt_${idx}_${Date.now()}`,
          countryIso: parsed.countryIso,
          countryCode: parsed.dialCode,
          number: parsed.number,
        };
      })
    : [];

  const hasStructuredPrimary = Boolean(
    supplier.addressLine1 || supplier.addressLine2 || supplier.addressLine3
  );
  const addressLine1 = hasStructuredPrimary ? supplier.addressLine1 || '' : supplier.address || '';
  const addressLine2 = hasStructuredPrimary ? supplier.addressLine2 || '' : '';
  const addressLine3 = hasStructuredPrimary ? supplier.addressLine3 || '' : '';

  const hasStructuredDelivery = Boolean(
    supplier.deliveryAddressLine1 || supplier.deliveryAddressLine2 || supplier.deliveryAddressLine3
  );
  const sameAsDelivery =
    supplier.sameAsDeliveryAddress !== undefined
      ? Boolean(supplier.sameAsDeliveryAddress)
      : !hasStructuredDelivery && !supplier.deliveryAddress;

  const deliveryAddressLine1 = sameAsDelivery
    ? addressLine1
    : hasStructuredDelivery
    ? supplier.deliveryAddressLine1 || ''
    : supplier.deliveryAddress || '';
  const deliveryAddressLine2 = sameAsDelivery
    ? addressLine2
    : hasStructuredDelivery
    ? supplier.deliveryAddressLine2 || ''
    : '';
  const deliveryAddressLine3 = sameAsDelivery
    ? addressLine3
    : hasStructuredDelivery
    ? supplier.deliveryAddressLine3 || ''
    : '';

  const deliveryLocations = Array.isArray(supplier.deliveryLocations)
    ? supplier.deliveryLocations.slice(0, 1).map((loc, idx) => ({
        id: loc?.id || `loc_${idx}_${Date.now()}`,
        label: loc?.label || '',
        line1: loc?.line1 || '',
        line2: loc?.line2 || '',
        line3: loc?.line3 || '',
      }))
    : [];

  return {
    gstin: String(supplier.gstin || '').toUpperCase(),
    name: supplier.name || '',
    contactPerson: supplier.contactPerson || '',
    phoneCountryIso: parsedPhone.countryIso,
    phoneCountryCode: parsedPhone.dialCode,
    phone: parsedPhone.number,
    additionalPhones,
    email: sanitizeStrictEmail(supplier.email || ''),
    pan: String(supplier.pan || '').toUpperCase(),
    addressLine1,
    addressLine2,
    addressLine3,
    sameAsDeliveryAddress: sameAsDelivery,
    deliveryAddressLine1,
    deliveryAddressLine2,
    deliveryAddressLine3,
    deliveryLocations,
    note: supplier.note || '',
    signatureImage: supplier.signatureImage || null,
    companySealImage: supplier.companySealImage || null,
  };
}

/**
 * Validates the entire supplier form state and builds the clean backend API payload.
 * Returns { ok: true, payload } or { ok: false, errors, firstError }.
 */
export function validateAndBuildSupplierPayload(form) {
  const errors = {};

  const cleanName = String(form.name || '').trim();
  if (!cleanName) {
    errors.name = 'Legal Name as per GST is required';
  }

  const cleanGstin = String(form.gstin || '').trim().toUpperCase();
  if (cleanGstin && !GSTIN_REGEX.test(cleanGstin)) {
    errors.gstin = 'Invalid GSTIN format (15 characters: e.g. 33AABCL0702C1ZG)';
  }

  const primaryCountry = getCountryByIsoCode(form.phoneCountryIso);
  const phoneDigits = sanitizePhoneDigits(form.phone, primaryCountry);
  const phoneCheck = validatePhoneForCountry(phoneDigits, primaryCountry);
  if (!phoneCheck.valid) {
    errors.phone = phoneCheck.error;
  }

  const sanitizedAdditionalPhones = [];
  if (Array.isArray(form.additionalPhones)) {
    const cappedPhones = form.additionalPhones.slice(0, 1);
    for (let i = 0; i < cappedPhones.length; i += 1) {
      const entry = cappedPhones[i];
      const entryCountry = getCountryByIsoCode(entry.countryIso || DEFAULT_COUNTRY_CODE);
      const num = sanitizePhoneDigits(entry.number, entryCountry);
      if (!num) continue;
      const check = validatePhoneForCountry(num, entryCountry);
      if (!check.valid) {
        errors[`additionalPhone_${i}`] = `Alternate phone: ${check.error}`;
      } else {
        sanitizedAdditionalPhones.push({
          id: entry.id,
          countryIso: entryCountry.code,
          countryCode: entryCountry.dialCode,
          number: num,
        });
      }
    }
  }

  const cleanEmail = String(form.email || '');
  const emailCheck = validateStrictEmail(cleanEmail);
  if (!emailCheck.valid) {
    errors.email = emailCheck.error;
  }

  const addr1 = String(form.addressLine1 || '').trim();
  const addr2 = String(form.addressLine2 || '').trim();
  const addr3 = String(form.addressLine3 || '').trim();
  const composedAddress = composeAddressLines(addr1, addr2, addr3);

  const sameAs = Boolean(form.sameAsDeliveryAddress);
  const d1 = sameAs ? addr1 : String(form.deliveryAddressLine1 || '').trim();
  const d2 = sameAs ? addr2 : String(form.deliveryAddressLine2 || '').trim();
  const d3 = sameAs ? addr3 : String(form.deliveryAddressLine3 || '').trim();
  const composedDelivery = composeAddressLines(d1, d2, d3);

  if (composedAddress && !sameAs && !composedDelivery) {
    errors.deliveryAddress = 'Enter Delivery Address or check "Same as Delivery Address"';
  }

  const deliveryLocations = Array.isArray(form.deliveryLocations)
    ? form.deliveryLocations
        .slice(0, 1)
        .map((loc) => {
          const l1 = String(loc.line1 || '').trim();
          const l2 = String(loc.line2 || '').trim();
          const l3 = String(loc.line3 || '').trim();
          const formatted = composeAddressLines(l1, l2, l3);
          return {
            id: loc.id,
            label: String(loc.label || '').trim() || 'Delivery Location',
            line1: l1,
            line2: l2,
            line3: l3,
            formatted,
          };
        })
        .filter((loc) => loc.formatted)
    : [];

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
      contactPerson: String(form.contactPerson || '').trim() || cleanName,
      phoneCountryCode: primaryCountry.dialCode,
      phone: phoneDigits,
      additionalPhones: sanitizedAdditionalPhones,
      email: sanitizeStrictEmail(cleanEmail),
      gstin: cleanGstin,
      pan: String(form.pan || '').trim().toUpperCase(),
      address: composedAddress,
      addressLine1: addr1,
      addressLine2: addr2,
      addressLine3: addr3,
      sameAsDeliveryAddress: sameAs,
      deliveryAddress: composedDelivery,
      deliveryAddressLine1: d1,
      deliveryAddressLine2: d2,
      deliveryAddressLine3: d3,
      deliveryLocations,
      note: String(form.note || '').trim(),
      signatureImage: form.signatureImage || null,
      companySealImage: form.companySealImage || null,
    },
  };
}
