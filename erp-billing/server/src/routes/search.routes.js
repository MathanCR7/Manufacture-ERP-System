const express = require('express');
const prisma = require('../lib/prisma');
const { getEffectiveUserStatus } = require('../lib/dates');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.json({ companies: [], users: [], erps: [], roles: [], invoices: [] });
    }

    const [companies, users, erps, roles, invoices] = await Promise.all([
      prisma.customer.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, email: true, status: true, billingMethod: true },
        take: 6,
      }),
      prisma.user.findMany({
        where: {
          OR: [
            { fullName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
            { userAccesses: { some: { externalUserId: { contains: q, mode: 'insensitive' } } } },
          ],
        },
        include: {
          customer: { select: { id: true, name: true } },
          userAccesses: {
            select: { role: { select: { name: true } }, erpInstance: { select: { name: true } } },
            take: 2,
          },
        },
        take: 8,
      }),
      prisma.erpInstance.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
            { hostingUrl: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, code: true, hostingUrl: true, status: true },
        take: 5,
      }),
      prisma.role.findMany({
        where: {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { code: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, name: true, code: true, monthlyPricePaise: true },
        take: 5,
      }),
      prisma.invoice.findMany({
        where: {
          OR: [
            { invoiceNumber: { contains: q, mode: 'insensitive' } },
            { customer: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          totalPaise: true,
          customer: { select: { name: true } },
        },
        orderBy: { issueDate: 'desc' },
        take: 6,
      }),
    ]);

    const now = new Date();
    return res.json({
      companies,
      users: users.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        companyName: u.customer?.name || '',
        status: getEffectiveUserStatus(u, now),
        roles: u.userAccesses.map((a) => `${a.erpInstance.name}: ${a.role.name}`),
      })),
      erps,
      roles,
      invoices,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
