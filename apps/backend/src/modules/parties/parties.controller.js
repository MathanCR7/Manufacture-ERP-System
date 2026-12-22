const PartiesRepository = require('./parties.repository');
const { checkWhatsAppEligibility } = require('../../utils/communication');
const { emitActivityNotification } = require('../../utils/auditAndNotify');
const { hasEmailWhitespace, isValidEmailNoSpaces } = require('../../utils/emailSanitize');

const COUNTRY_DIGIT_RULES = {
  '+91': [10, 10],
  '+1': [10, 10],
  '+44': [10, 10],
  '+971': [9, 9],
  '+966': [9, 9],
  '+974': [8, 8],
  '+965': [8, 8],
  '+968': [8, 8],
  '+973': [8, 8],
  '+65': [8, 8],
  '+60': [9, 10],
  '+94': [9, 9],
  '+880': [10, 10],
  '+977': [10, 10],
  '+92': [10, 10],
  '+86': [11, 11],
  '+81': [10, 10],
  '+82': [9, 10],
  '+852': [8, 8],
  '+886': [9, 9],
  '+61': [9, 9],
  '+64': [8, 10],
  '+49': [10, 11],
  '+33': [9, 9],
  '+39': [9, 10],
  '+34': [9, 9],
  '+31': [9, 9],
  '+41': [9, 9],
  '+46': [9, 9],
  '+7': [10, 10],
  '+90': [10, 10],
  '+62': [9, 12],
  '+66': [9, 9],
  '+84': [9, 10],
  '+63': [10, 10],
  '+27': [9, 9],
  '+20': [10, 10],
  '+234': [10, 10],
  '+254': [9, 9],
  '+55': [10, 11],
  '+52': [10, 10],
  '+972': [9, 9],
};

function normalizeCountryCode(rawCode) {
  const clean = String(rawCode || '+91').trim().replace(/\s+/g, '');
  if (!clean) return '+91';
  const normalized = clean.startsWith('+') ? clean : `+${clean}`;
  return /^\+\d{1,4}$/.test(normalized) ? normalized : '+91';
}

function validateAndCleanSupplierPhone(phone, phoneCountryCode = '+91') {
  const raw = String(phone || '').replace(/\s+/g, '');
  let countryCode = normalizeCountryCode(phoneCountryCode);
  let digits = raw;

  if (raw.startsWith('+91')) {
    countryCode = '+91';
    digits = raw.substring(3);
  } else if (raw.startsWith(countryCode)) {
    digits = raw.substring(countryCode.length);
  } else if (countryCode === '+91' && raw.startsWith('91') && raw.length === 12) {
    digits = raw.substring(2);
  }

  digits = digits.replace(/[^0-9]/g, '');
  const [minDigits, maxDigits] = COUNTRY_DIGIT_RULES[countryCode] || [6, 15];
  if (digits.length < minDigits || digits.length > maxDigits) {
    const msg =
      countryCode === '+91'
        ? 'Phone must be a valid 10-digit number'
        : `Phone for ${countryCode} must be ${minDigits === maxDigits ? `${minDigits}` : `${minDigits}–${maxDigits}`} digits`;
    return { valid: false, message: msg };
  }
  return { valid: true, countryCode, digits };
}

function composeAddress(line1, line2, line3, fallback = '') {
  const joined = [line1, line2, line3]
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .join(', ');
  return joined || String(fallback || '').trim();
}

function sanitizeAdditionalPhones(list) {
  if (!Array.isArray(list)) return { valid: true, phones: [] };
  const nonEmpty = list.filter((entry) => String(entry?.number ?? entry?.phone ?? '').trim());
  if (nonEmpty.length > 1) {
    return { valid: false, message: 'Only 1 alternate phone number is allowed per supplier' };
  }
  const phones = [];
  for (let i = 0; i < nonEmpty.length; i += 1) {
    const entry = nonEmpty[i];
    const numRaw = entry?.number ?? entry?.phone ?? '';
    const check = validateAndCleanSupplierPhone(numRaw, entry?.countryCode || '+91');
    if (!check.valid) {
      return { valid: false, message: `Alternate phone: ${check.message}` };
    }
    phones.push({
      id: entry?.id || `alt_${i + 1}`,
      countryIso: entry?.countryIso || 'IN',
      countryCode: check.countryCode,
      number: check.digits,
    });
  }
  return { valid: true, phones };
}

function sanitizeDeliveryLocations(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((loc, idx) => {
      const line1 = String(loc?.line1 || '').trim();
      const line2 = String(loc?.line2 || '').trim();
      const line3 = String(loc?.line3 || '').trim();
      const formatted = composeAddress(line1, line2, line3, loc?.formatted || '');
      return {
        id: loc?.id || `loc_${idx + 1}`,
        label: String(loc?.label || '').trim() || 'Delivery Location 2',
        line1,
        line2,
        line3,
        formatted,
      };
    })
    .filter((loc) => loc.formatted)
    .slice(0, 1);
}

class PartiesController {
  async createCustomer(req, res, next) {
    try {
      const {
        name,
        contactPerson,
        phone,
        phoneCountryCode,
        whatsappSameAsPhone,
        whatsappCountryCode,
        whatsappNumber,
        email,
        openingBalance,
        balanceType,
        creditLimit,
        defaultDiscount,
        customerType,
        dob,
        doa,
        address,
        addressLine1,
        addressLine2,
        addressLine3,
        sameAsDeliveryAddress,
        deliveryAddress,
        deliveryAddressLine1,
        deliveryAddressLine2,
        deliveryAddressLine3,
        note,
        gstin,
      } = req.body;

      if (!name || !String(name).trim() || !phone) {
        return res.status(400).json({ message: 'Name and Phone are required' });
      }

      const phoneCheck = validateAndCleanSupplierPhone(phone, phoneCountryCode);
      if (!phoneCheck.valid) {
        return res.status(400).json({ message: phoneCheck.message });
      }

      const isWhatsappSame = whatsappSameAsPhone !== undefined ? Boolean(whatsappSameAsPhone) : true;
      let finalWaCountryCode = phoneCheck.countryCode;
      let finalWaNumber = phoneCheck.digits;
      if (!isWhatsappSame) {
        const rawWa = String(whatsappNumber || '').trim();
        if (!rawWa) {
          finalWaCountryCode = normalizeCountryCode(whatsappCountryCode);
          finalWaNumber = null;
        } else {
          const waCheck = validateAndCleanSupplierPhone(rawWa, whatsappCountryCode);
          if (!waCheck.valid) {
            return res.status(400).json({ message: `WhatsApp: ${waCheck.message}` });
          }
          finalWaCountryCode = waCheck.countryCode;
          finalWaNumber = waCheck.digits;
        }
      }

      let cleanEmail = null;
      if (email !== undefined && email !== null && String(email).trim() !== '') {
        if (hasEmailWhitespace(email)) {
          return res.status(400).json({ message: 'Spaces are not allowed in email address' });
        }
        if (!isValidEmailNoSpaces(email)) {
          return res.status(400).json({ message: 'Invalid email format' });
        }
        cleanEmail = String(email).toLowerCase();
      }

      const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : null;
      if (cleanGstin) {
        const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstinRegex.test(cleanGstin)) {
          return res.status(400).json({ message: 'Invalid GSTIN format' });
        }
      }

      const cleanAddr1 = String(addressLine1 || '').trim();
      const cleanAddr2 = String(addressLine2 || '').trim();
      const cleanAddr3 = String(addressLine3 || '').trim();
      const composedAddress = composeAddress(cleanAddr1, cleanAddr2, cleanAddr3, address);
      const isSameDelivery = sameAsDeliveryAddress !== undefined ? Boolean(sameAsDeliveryAddress) : true;
      const cleanDel1 = isSameDelivery ? cleanAddr1 : String(deliveryAddressLine1 || '').trim();
      const cleanDel2 = isSameDelivery ? cleanAddr2 : String(deliveryAddressLine2 || '').trim();
      const cleanDel3 = isSameDelivery ? cleanAddr3 : String(deliveryAddressLine3 || '').trim();
      const composedDelivery = isSameDelivery
        ? composedAddress
        : composeAddress(cleanDel1, cleanDel2, cleanDel3, deliveryAddress);

      const cleanName = String(name).trim();
      const customer = await PartiesRepository.createCustomer({
        name: cleanName,
        contactPerson: String(contactPerson || '').trim() || cleanName,
        phone: phoneCheck.digits,
        phoneCountryCode: phoneCheck.countryCode,
        whatsappSameAsPhone: isWhatsappSame,
        whatsappCountryCode: finalWaCountryCode,
        whatsappNumber: finalWaNumber,
        email: cleanEmail,
        openingBalance: openingBalance ? parseFloat(openingBalance) : 0,
        balanceType: balanceType || 'DEBIT',
        creditLimit: creditLimit ? parseFloat(creditLimit) : 0,
        defaultDiscount: defaultDiscount ? parseFloat(defaultDiscount) : 0,
        customerType: customerType || 'RETAIL',
        dob: dob ? new Date(dob) : null,
        doa: doa ? new Date(doa) : null,
        address: composedAddress || null,
        addressLine1: cleanAddr1 || null,
        addressLine2: cleanAddr2 || null,
        addressLine3: cleanAddr3 || null,
        sameAsDeliveryAddress: isSameDelivery,
        deliveryAddress: composedDelivery || null,
        deliveryAddressLine1: cleanDel1 || null,
        deliveryAddressLine2: cleanDel2 || null,
        deliveryAddressLine3: cleanDel3 || null,
        note: note ? String(note).trim() : null,
        gstin: cleanGstin,
        addedBy: req.user.id
      });

      await emitActivityNotification({
        type: 'PARTY_CUSTOMER_CREATED',
        req,
        referenceType: 'CUSTOMER',
        referenceId: customer.id,
        message: `Customer "${customer.name}" added (${customer.customerType || 'RETAIL'}).`,
        metadata: { customerId: customer.id, name: customer.name, phone: customer.phone },
      });

      res.status(201).json(customer);
    } catch (error) {
      next(error);
    }
  }

  async getCustomers(req, res, next) {
    try {
      const customers = await PartiesRepository.getAllCustomers();
      res.json(customers);
    } catch (error) {
      next(error);
    }
  }

  async lookupCustomers(req, res, next) {
    try {
      const q = req.query.q || '';
      const customers = await PartiesRepository.lookupCustomers(q);
      res.json(customers);
    } catch (error) {
      next(error);
    }
  }

  async getCustomerById(req, res, next) {
    try {
      const customer = await PartiesRepository.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ message: 'Customer not found' });
      res.json(customer);
    } catch (error) {
      next(error);
    }
  }

  async updateCustomer(req, res, next) {
    try {
      const {
        name,
        contactPerson,
        phone,
        phoneCountryCode,
        whatsappSameAsPhone,
        whatsappCountryCode,
        whatsappNumber,
        email,
        openingBalance,
        balanceType,
        creditLimit,
        defaultDiscount,
        customerType,
        dob,
        doa,
        address,
        addressLine1,
        addressLine2,
        addressLine3,
        sameAsDeliveryAddress,
        deliveryAddress,
        deliveryAddressLine1,
        deliveryAddressLine2,
        deliveryAddressLine3,
        note,
        gstin,
      } = req.body;

      if (!name || !String(name).trim() || !phone) {
        return res.status(400).json({ message: 'Name and Phone are required' });
      }

      const phoneCheck = validateAndCleanSupplierPhone(phone, phoneCountryCode);
      if (!phoneCheck.valid) {
        return res.status(400).json({ message: phoneCheck.message });
      }

      const isWhatsappSame = whatsappSameAsPhone !== undefined ? Boolean(whatsappSameAsPhone) : true;
      let finalWaCountryCode = phoneCheck.countryCode;
      let finalWaNumber = phoneCheck.digits;
      if (!isWhatsappSame) {
        const rawWa = String(whatsappNumber || '').trim();
        if (!rawWa) {
          finalWaCountryCode = normalizeCountryCode(whatsappCountryCode);
          finalWaNumber = null;
        } else {
          const waCheck = validateAndCleanSupplierPhone(rawWa, whatsappCountryCode);
          if (!waCheck.valid) {
            return res.status(400).json({ message: `WhatsApp: ${waCheck.message}` });
          }
          finalWaCountryCode = waCheck.countryCode;
          finalWaNumber = waCheck.digits;
        }
      }

      let cleanEmail = null;
      if (email !== undefined && email !== null && String(email).trim() !== '') {
        if (hasEmailWhitespace(email)) {
          return res.status(400).json({ message: 'Spaces are not allowed in email address' });
        }
        if (!isValidEmailNoSpaces(email)) {
          return res.status(400).json({ message: 'Invalid email format' });
        }
        cleanEmail = String(email).toLowerCase();
      }

      const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : null;
      if (cleanGstin) {
        const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstinRegex.test(cleanGstin)) {
          return res.status(400).json({ message: 'Invalid GSTIN format' });
        }
      }

      const cleanAddr1 = String(addressLine1 || '').trim();
      const cleanAddr2 = String(addressLine2 || '').trim();
      const cleanAddr3 = String(addressLine3 || '').trim();
      const composedAddress = composeAddress(cleanAddr1, cleanAddr2, cleanAddr3, address);
      const isSameDelivery = sameAsDeliveryAddress !== undefined ? Boolean(sameAsDeliveryAddress) : true;
      const cleanDel1 = isSameDelivery ? cleanAddr1 : String(deliveryAddressLine1 || '').trim();
      const cleanDel2 = isSameDelivery ? cleanAddr2 : String(deliveryAddressLine2 || '').trim();
      const cleanDel3 = isSameDelivery ? cleanAddr3 : String(deliveryAddressLine3 || '').trim();
      const composedDelivery = isSameDelivery
        ? composedAddress
        : composeAddress(cleanDel1, cleanDel2, cleanDel3, deliveryAddress);

      const cleanName = String(name).trim();
      const updatedData = {
        name: cleanName,
        contactPerson: String(contactPerson || '').trim() || cleanName,
        phone: phoneCheck.digits,
        phoneCountryCode: phoneCheck.countryCode,
        whatsappSameAsPhone: isWhatsappSame,
        whatsappCountryCode: finalWaCountryCode,
        whatsappNumber: finalWaNumber,
        email: cleanEmail,
        ...(openingBalance !== undefined ? { openingBalance: openingBalance ? parseFloat(openingBalance) : 0 } : {}),
        ...(balanceType !== undefined ? { balanceType: balanceType || 'DEBIT' } : {}),
        ...(creditLimit !== undefined ? { creditLimit: creditLimit ? parseFloat(creditLimit) : 0 } : {}),
        defaultDiscount: defaultDiscount ? parseFloat(defaultDiscount) : 0,
        customerType: customerType || 'RETAIL',
        dob: dob ? new Date(dob) : null,
        doa: doa ? new Date(doa) : null,
        address: composedAddress || null,
        addressLine1: cleanAddr1 || null,
        addressLine2: cleanAddr2 || null,
        addressLine3: cleanAddr3 || null,
        sameAsDeliveryAddress: isSameDelivery,
        deliveryAddress: composedDelivery || null,
        deliveryAddressLine1: cleanDel1 || null,
        deliveryAddressLine2: cleanDel2 || null,
        deliveryAddressLine3: cleanDel3 || null,
        note: note ? String(note).trim() : null,
        gstin: cleanGstin
      };

      const customer = await PartiesRepository.updateCustomer(req.params.id, updatedData);
      await emitActivityNotification({
        type: 'PARTY_CUSTOMER_UPDATED',
        req,
        referenceType: 'CUSTOMER',
        referenceId: customer.id || req.params.id,
        message: `Customer "${customer.name || name}" updated.`,
        metadata: { customerId: customer.id || req.params.id, name: customer.name || name },
      });
      res.json(customer);
    } catch (error) {
      next(error);
    }
  }

  async deleteCustomer(req, res, next) {
    try {
      await PartiesRepository.deleteCustomer(req.params.id);
      await emitActivityNotification({
        type: 'PARTY_CUSTOMER_DELETED',
        req,
        referenceType: 'CUSTOMER',
        referenceId: req.params.id,
        message: `Customer record (${req.params.id}) deleted.`,
        metadata: { customerId: req.params.id },
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  async createSupplier(req, res, next) {
    try {
      const { 
        name, 
        contactPerson, 
        phone,
        phoneCountryCode,
        additionalPhones,
        email, 
        gstin, 
        pan, 
        openingBalance, 
        balanceType, 
        creditLimit, 
        address,
        addressLine1,
        addressLine2,
        addressLine3,
        sameAsDeliveryAddress,
        deliveryAddress,
        deliveryAddressLine1,
        deliveryAddressLine2,
        deliveryAddressLine3,
        deliveryLocations,
        note,
        signatureImage,
        companySealImage
      } = req.body;

      if (!name || !email || !phone) {
        return res.status(400).json({ message: 'Name, Email, and Phone are required' });
      }

      if (hasEmailWhitespace(email)) {
        return res.status(400).json({ message: 'Spaces are not allowed in email address' });
      }
      if (!isValidEmailNoSpaces(email)) {
        return res.status(400).json({ message: 'Invalid email format' });
      }
      const cleanEmail = String(email).toLowerCase();

      const phoneCheck = validateAndCleanSupplierPhone(phone, phoneCountryCode);
      if (!phoneCheck.valid) {
        return res.status(400).json({ message: phoneCheck.message });
      }
      const altCheck = sanitizeAdditionalPhones(additionalPhones);
      if (!altCheck.valid) {
        return res.status(400).json({ message: altCheck.message });
      }

      const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : gstin;
      if (cleanGstin) {
        const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstinRegex.test(cleanGstin)) {
          return res.status(400).json({ message: 'Invalid GSTIN format' });
        }
      }

      const cleanAddr1 = String(addressLine1 || '').trim();
      const cleanAddr2 = String(addressLine2 || '').trim();
      const cleanAddr3 = String(addressLine3 || '').trim();
      const composedAddress = composeAddress(cleanAddr1, cleanAddr2, cleanAddr3, address);
      const isSameDelivery = sameAsDeliveryAddress !== undefined ? Boolean(sameAsDeliveryAddress) : true;
      const cleanDel1 = isSameDelivery ? cleanAddr1 : String(deliveryAddressLine1 || '').trim();
      const cleanDel2 = isSameDelivery ? cleanAddr2 : String(deliveryAddressLine2 || '').trim();
      const cleanDel3 = isSameDelivery ? cleanAddr3 : String(deliveryAddressLine3 || '').trim();
      const composedDelivery = isSameDelivery
        ? composedAddress
        : composeAddress(cleanDel1, cleanDel2, cleanDel3, deliveryAddress);

      const whatsappTarget = phoneCheck.countryCode === '+91' ? phoneCheck.digits : `${phoneCheck.countryCode}${phoneCheck.digits}`;
      const whatsappAvailable = await checkWhatsAppEligibility(whatsappTarget);

      const supplier = await PartiesRepository.createSupplier({
        name: String(name).trim(),
        contactPerson,
        phone: phoneCheck.digits,
        phoneCountryCode: phoneCheck.countryCode,
        additionalPhones: altCheck.phones,
        email: cleanEmail,
        gstin: cleanGstin,
        pan: pan ? String(pan).trim().toUpperCase() : pan,
        openingBalance: openingBalance ? parseFloat(openingBalance) : 0,
        balanceType: balanceType || 'CREDIT',
        creditLimit: creditLimit ? parseFloat(creditLimit) : 0,
        address: composedAddress,
        addressLine1: cleanAddr1 || null,
        addressLine2: cleanAddr2 || null,
        addressLine3: cleanAddr3 || null,
        sameAsDeliveryAddress: isSameDelivery,
        deliveryAddress: composedDelivery || null,
        deliveryAddressLine1: cleanDel1 || null,
        deliveryAddressLine2: cleanDel2 || null,
        deliveryAddressLine3: cleanDel3 || null,
        deliveryLocations: sanitizeDeliveryLocations(deliveryLocations),
        note,
        signatureImage,
        companySealImage,
        whatsappAvailable,
        addedBy: req.user.id
      });

      await emitActivityNotification({
        type: 'PARTY_SUPPLIER_CREATED',
        req,
        referenceType: 'SUPPLIER',
        referenceId: supplier.id,
        message: `Supplier "${supplier.name}" added.`,
        metadata: { supplierId: supplier.id, name: supplier.name, phone: supplier.phone },
      });

      res.status(201).json(supplier);
    } catch (error) {
      next(error);
    }
  }

  async getSuppliers(req, res, next) {
    try {
      const suppliers = await PartiesRepository.getAllSuppliers();
      res.json(suppliers);
    } catch (error) {
      next(error);
    }
  }

  async lookupSuppliers(req, res, next) {
    try {
      const q = req.query.q || '';
      const suppliers = await PartiesRepository.lookupSuppliers(q);
      res.json(suppliers);
    } catch (error) {
      next(error);
    }
  }

  async getSupplierById(req, res, next) {
    try {
      const supplier = await PartiesRepository.getSupplierById(req.params.id);
      if (!supplier) return res.status(404).json({ message: 'Supplier not found' });
      res.json(supplier);
    } catch (error) {
      next(error);
    }
  }

  async updateSupplier(req, res, next) {
    try {
      const { 
        name, 
        contactPerson, 
        phone,
        phoneCountryCode,
        additionalPhones,
        email, 
        gstin, 
        pan, 
        openingBalance, 
        balanceType, 
        creditLimit, 
        address,
        addressLine1,
        addressLine2,
        addressLine3,
        sameAsDeliveryAddress,
        deliveryAddress,
        deliveryAddressLine1,
        deliveryAddressLine2,
        deliveryAddressLine3,
        deliveryLocations,
        note,
        signatureImage,
        companySealImage
      } = req.body;

      if (!name || !email || !phone) {
        return res.status(400).json({ message: 'Name, Email, and Phone are required' });
      }

      if (hasEmailWhitespace(email)) {
        return res.status(400).json({ message: 'Spaces are not allowed in email address' });
      }
      if (!isValidEmailNoSpaces(email)) {
        return res.status(400).json({ message: 'Invalid email format' });
      }
      const cleanEmail = String(email).toLowerCase();

      const phoneCheck = validateAndCleanSupplierPhone(phone, phoneCountryCode);
      if (!phoneCheck.valid) {
        return res.status(400).json({ message: phoneCheck.message });
      }
      const altCheck = sanitizeAdditionalPhones(additionalPhones);
      if (!altCheck.valid) {
        return res.status(400).json({ message: altCheck.message });
      }

      const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : gstin;
      if (cleanGstin) {
        const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstinRegex.test(cleanGstin)) {
          return res.status(400).json({ message: 'Invalid GSTIN format' });
        }
      }

      const cleanAddr1 = String(addressLine1 || '').trim();
      const cleanAddr2 = String(addressLine2 || '').trim();
      const cleanAddr3 = String(addressLine3 || '').trim();
      const composedAddress = composeAddress(cleanAddr1, cleanAddr2, cleanAddr3, address);
      const isSameDelivery = sameAsDeliveryAddress !== undefined ? Boolean(sameAsDeliveryAddress) : true;
      const cleanDel1 = isSameDelivery ? cleanAddr1 : String(deliveryAddressLine1 || '').trim();
      const cleanDel2 = isSameDelivery ? cleanAddr2 : String(deliveryAddressLine2 || '').trim();
      const cleanDel3 = isSameDelivery ? cleanAddr3 : String(deliveryAddressLine3 || '').trim();
      const composedDelivery = isSameDelivery
        ? composedAddress
        : composeAddress(cleanDel1, cleanDel2, cleanDel3, deliveryAddress);

      const whatsappTarget = phoneCheck.countryCode === '+91' ? phoneCheck.digits : `${phoneCheck.countryCode}${phoneCheck.digits}`;
      const whatsappAvailable = await checkWhatsAppEligibility(whatsappTarget);

      const updatedData = {
        name: String(name).trim(),
        contactPerson,
        phone: phoneCheck.digits,
        phoneCountryCode: phoneCheck.countryCode,
        additionalPhones: altCheck.phones,
        email: cleanEmail,
        gstin: cleanGstin,
        pan: pan ? String(pan).trim().toUpperCase() : pan,
        ...(openingBalance !== undefined ? { openingBalance: openingBalance ? parseFloat(openingBalance) : 0 } : {}),
        ...(balanceType !== undefined ? { balanceType: balanceType || 'CREDIT' } : {}),
        ...(creditLimit !== undefined ? { creditLimit: creditLimit ? parseFloat(creditLimit) : 0 } : {}),
        address: composedAddress,
        addressLine1: cleanAddr1 || null,
        addressLine2: cleanAddr2 || null,
        addressLine3: cleanAddr3 || null,
        sameAsDeliveryAddress: isSameDelivery,
        deliveryAddress: composedDelivery || null,
        deliveryAddressLine1: cleanDel1 || null,
        deliveryAddressLine2: cleanDel2 || null,
        deliveryAddressLine3: cleanDel3 || null,
        deliveryLocations: sanitizeDeliveryLocations(deliveryLocations),
        note,
        signatureImage,
        companySealImage,
        whatsappAvailable
      };

      const supplier = await PartiesRepository.updateSupplier(req.params.id, updatedData);
      await emitActivityNotification({
        type: 'PARTY_SUPPLIER_UPDATED',
        req,
        referenceType: 'SUPPLIER',
        referenceId: supplier.id || req.params.id,
        message: `Supplier "${supplier.name || name}" updated.`,
        metadata: { supplierId: supplier.id || req.params.id, name: supplier.name || name },
      });
      res.json(supplier);
    } catch (error) {
      next(error);
    }
  }

  async deleteSupplier(req, res, next) {
    try {
      await PartiesRepository.deleteSupplier(req.params.id);
      await emitActivityNotification({
        type: 'PARTY_SUPPLIER_DELETED',
        req,
        referenceType: 'SUPPLIER',
        referenceId: req.params.id,
        message: `Supplier record (${req.params.id}) deleted.`,
        metadata: { supplierId: req.params.id },
      });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new PartiesController();
