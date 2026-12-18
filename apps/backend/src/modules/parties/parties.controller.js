const PartiesRepository = require('./parties.repository');
const { checkWhatsAppEligibility } = require('../../utils/communication');
const { emitActivityNotification } = require('../../utils/auditAndNotify');
const { hasEmailWhitespace, isValidEmailNoSpaces } = require('../../utils/emailSanitize');

class PartiesController {
  async createCustomer(req, res, next) {
    try {
      const { name, phone, email, openingBalance, balanceType, creditLimit, defaultDiscount, customerType, dob, doa, address, note, gstin } = req.body;

      if (!name || !phone) {
        return res.status(400).json({ message: 'Name and Phone are required' });
      }

      const customer = await PartiesRepository.createCustomer({
        name,
        contactPerson: name,
        phone,
        email,
        openingBalance: openingBalance ? parseFloat(openingBalance) : 0,
        balanceType: balanceType || 'DEBIT',
        creditLimit: creditLimit ? parseFloat(creditLimit) : 0,
        defaultDiscount: defaultDiscount ? parseFloat(defaultDiscount) : 0,
        customerType: customerType || 'RETAIL',
        dob: dob ? new Date(dob) : null,
        doa: doa ? new Date(doa) : null,
        address,
        note,
        gstin,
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
      const { name, phone, email, openingBalance, balanceType, creditLimit, defaultDiscount, customerType, dob, doa, address, note, gstin } = req.body;
      
      const updatedData = {
        name,
        contactPerson: name,
        phone,
        email,
        openingBalance: openingBalance ? parseFloat(openingBalance) : 0,
        balanceType: balanceType || 'DEBIT',
        creditLimit: creditLimit ? parseFloat(creditLimit) : 0,
        defaultDiscount: defaultDiscount ? parseFloat(defaultDiscount) : 0,
        customerType: customerType || 'RETAIL',
        dob: dob ? new Date(dob) : null,
        doa: doa ? new Date(doa) : null,
        address,
        note,
        gstin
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
        email, 
        gstin, 
        pan, 
        openingBalance, 
        balanceType, 
        creditLimit, 
        address, 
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

      let cleanPhone = phone.replace(/\s+/g, '');
      if (cleanPhone.startsWith('+91')) {
        cleanPhone = cleanPhone.substring(3);
      } else if (cleanPhone.startsWith('91') && cleanPhone.length === 12) {
        cleanPhone = cleanPhone.substring(2);
      }

      if (!/^\d{10}$/.test(cleanPhone)) {
        return res.status(400).json({ message: 'Phone must be a valid 10-digit number' });
      }

      if (gstin) {
        const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstinRegex.test(gstin)) {
          return res.status(400).json({ message: 'Invalid GSTIN format' });
        }
      }

      const whatsappAvailable = await checkWhatsAppEligibility(cleanPhone);

      const supplier = await PartiesRepository.createSupplier({
        name,
        contactPerson,
        phone: cleanPhone,
        email,
        gstin,
        pan,
        openingBalance: openingBalance ? parseFloat(openingBalance) : 0,
        balanceType: balanceType || 'CREDIT',
        creditLimit: creditLimit ? parseFloat(creditLimit) : 0,
        address,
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
        email, 
        gstin, 
        pan, 
        openingBalance, 
        balanceType, 
        creditLimit, 
        address, 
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

      let cleanPhone = phone.replace(/\s+/g, '');
      if (cleanPhone.startsWith('+91')) {
        cleanPhone = cleanPhone.substring(3);
      } else if (cleanPhone.startsWith('91') && cleanPhone.length === 12) {
        cleanPhone = cleanPhone.substring(2);
      }

      if (!/^\d{10}$/.test(cleanPhone)) {
        return res.status(400).json({ message: 'Phone must be a valid 10-digit number' });
      }

      if (gstin) {
        const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
        if (!gstinRegex.test(gstin)) {
          return res.status(400).json({ message: 'Invalid GSTIN format' });
        }
      }

      const whatsappAvailable = await checkWhatsAppEligibility(cleanPhone);

      const updatedData = {
        name,
        contactPerson,
        phone: cleanPhone,
        email,
        gstin,
        pan,
        openingBalance: openingBalance ? parseFloat(openingBalance) : 0,
        balanceType: balanceType || 'CREDIT',
        creditLimit: creditLimit ? parseFloat(creditLimit) : 0,
        address,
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
