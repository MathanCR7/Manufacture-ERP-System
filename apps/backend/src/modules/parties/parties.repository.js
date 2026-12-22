const prisma = require('../../database/prisma');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
class PartiesRepository {
  async createCustomer(data) {
    return prisma.customer.create({ data });
  }

  async getAllCustomers() {
    return prisma.customer.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { name: true } }
      }
    });
  }

  async getCustomerById(id) {
    return prisma.customer.findUnique({
      where: { id },
      include: { user: { select: { name: true } } }
    });
  }

  async updateCustomer(id, data) {
    return prisma.customer.update({
      where: { id },
      data
    });
  }

  async deleteCustomer(id) {
    return prisma.customer.delete({ where: { id } });
  }

  async lookupCustomers(query = '') {
    const q = query ? query.trim() : '';
    const customerSelect = {
      id: true,
      name: true,
      contactPerson: true,
      phone: true,
      phoneCountryCode: true,
      whatsappSameAsPhone: true,
      whatsappCountryCode: true,
      whatsappNumber: true,
      email: true,
      gstin: true,
      customerType: true,
      creditLimit: true,
      openingBalance: true,
      balanceType: true,
      defaultDiscount: true,
      address: true,
      addressLine1: true,
      addressLine2: true,
      addressLine3: true,
      sameAsDeliveryAddress: true,
      deliveryAddress: true,
      deliveryAddressLine1: true,
      deliveryAddressLine2: true,
      deliveryAddressLine3: true,
    };

    if (!q) {
      return prisma.customer.findMany({
        take: 25,
        orderBy: { name: 'asc' },
        select: customerSelect
      });
    }

    const [exactMatches, candidates] = await Promise.all([
      prisma.customer.findMany({
        take: 25,
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { contactPerson: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { gstin: { contains: q, mode: 'insensitive' } },
          ]
        },
        orderBy: { name: 'asc' },
        select: customerSelect
      }),
      prisma.customer.findMany({
        take: 300,
        orderBy: { name: 'asc' },
        select: customerSelect
      })
    ]);

    const seen = new Set();
    const merged = [];
    for (const c of [...exactMatches, ...candidates]) {
      if (c && !seen.has(c.id)) {
        seen.add(c.id);
        merged.push(c);
      }
    }

    return filterAndRankFuzzy(merged, q, (c) => [
      c.name,
      c.contactPerson,
      c.phone,
      c.email,
      c.gstin
    ]).slice(0, 25);
  }

  async createSupplier(data) {
    return prisma.supplier.create({ data });
  }

  async getAllSuppliers() {
    return prisma.supplier.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { name: true } }
      }
    });
  }

  async lookupSuppliers(query = '') {
    const q = query ? query.trim() : '';
    const supplierSelect = {
      id: true,
      name: true,
      contactPerson: true,
      phone: true,
      phoneCountryCode: true,
      additionalPhones: true,
      email: true,
      gstin: true,
      pan: true,
      creditLimit: true,
      openingBalance: true,
      balanceType: true,
      address: true,
      addressLine1: true,
      addressLine2: true,
      addressLine3: true,
      sameAsDeliveryAddress: true,
      deliveryAddress: true,
      deliveryAddressLine1: true,
      deliveryAddressLine2: true,
      deliveryAddressLine3: true,
      deliveryLocations: true,
    };

    if (!q) {
      return prisma.supplier.findMany({
        take: 25,
        orderBy: { name: 'asc' },
        select: supplierSelect
      });
    }

    const [exactMatches, candidates] = await Promise.all([
      prisma.supplier.findMany({
        take: 25,
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { contactPerson: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { gstin: { contains: q, mode: 'insensitive' } },
          ]
        },
        orderBy: { name: 'asc' },
        select: supplierSelect
      }),
      prisma.supplier.findMany({
        take: 300,
        orderBy: { name: 'asc' },
        select: supplierSelect
      })
    ]);

    const seen = new Set();
    const merged = [];
    for (const s of [...exactMatches, ...candidates]) {
      if (s && !seen.has(s.id)) {
        seen.add(s.id);
        merged.push(s);
      }
    }

    return filterAndRankFuzzy(merged, q, (s) => [
      s.name,
      s.contactPerson,
      s.phone,
      s.email,
      s.gstin
    ]).slice(0, 25);
  }

  async getSupplierById(id) {
    return prisma.supplier.findUnique({
      where: { id },
      include: { user: { select: { name: true } } }
    });
  }

  async updateSupplier(id, data) {
    return prisma.supplier.update({
      where: { id },
      data
    });
  }

  async deleteSupplier(id) {
    return prisma.supplier.delete({ where: { id } });
  }
}

module.exports = new PartiesRepository();
