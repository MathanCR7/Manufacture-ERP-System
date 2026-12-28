const express = require('express');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { generateOtpCode, hashApiKey, safeEqualHex } = require('../lib/crypto');
const { getEffectiveUserStatus } = require('../lib/dates');
const { recommendMandateRail } = require('../lib/gstStates');
const { generateInvoicePdfBuffer, generateCreditNotePdfBuffer } = require('../services/invoicePdf');
const { sendOtpEmail } = require('../services/mailer');
const { loginLimiter, otpVerifyLimiter } = require('../middlewares/rateLimiters');
const { validate } = require('../middlewares/validate');

const router = express.Router();
const PORTAL_COOKIE = 'customer_portal_token';
const PORTAL_AUD = 'customer-portal';

const requestOtpSchema = z.object({
  email: z.string().trim().email('Enter a valid billing email'),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP code'),
});

function portalCookieOpts() {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure: env.IS_PRODUCTION,
    path: '/',
    maxAge: 8 * 60 * 60 * 1000,
  };
}

function requirePortalAuth(req, res, next) {
  const token = req.cookies?.[PORTAL_COOKIE];
  if (!token) return res.status(401).json({ error: 'Customer portal login required' });
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET, { audience: PORTAL_AUD });
    req.portalCustomerId = decoded.sub;
    req.portalEmail = decoded.email;
    return next();
  } catch {
    return res.status(401).json({ error: 'Portal session expired. Please sign in again.' });
  }
}

router.post('/auth/request-otp', loginLimiter, validate(requestOtpSchema), async (req, res, next) => {
  try {
    const email = req.validated.body.email.toLowerCase();
    const customer = await prisma.customer.findFirst({
      where: {
        portalEnabled: true,
        OR: [
          { portalEmail: { equals: email, mode: 'insensitive' } },
          { email: { equals: email, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, email: true, portalEmail: true },
    });

    if (!customer) {
      // Same neutral message to prevent email enumeration
      return res.json({
        message: 'If this billing email is registered for the customer portal, a 6-digit code has been sent.',
      });
    }

    const code = generateOtpCode();
    const codeHash = hashApiKey(code);
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + 5 * 60 * 1000);

    await prisma.customerPortalOtp.create({
      data: {
        customerId: customer.id,
        email,
        codeHash,
        expiresAt,
      },
    });

    await sendOtpEmail({
      to: email,
      adminUsername: email,
      adminDisplayName: `${customer.name} (Customer Portal)`,
      otpCode: code,
      issuedAt,
      expiresAt,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
    });

    return res.json({
      message: 'Verification code sent to your billing email.',
      expiresInSeconds: 300,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/verify-otp', otpVerifyLimiter, validate(verifyOtpSchema), async (req, res, next) => {
  try {
    const email = req.validated.body.email.toLowerCase();
    const code = req.validated.body.code;
    const now = new Date();

    const otp = await prisma.customerPortalOtp.findFirst({
      where: { email, usedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { id: true, name: true, portalEnabled: true } } },
    });

    if (!otp || !otp.customer?.portalEnabled) {
      return res.status(401).json({ error: 'Invalid or expired code' });
    }
    if (otp.expiresAt.getTime() < now.getTime()) {
      return res.status(401).json({ error: 'Code expired. Please request a new OTP.' });
    }
    if (otp.attempts >= otp.maxAttempts) {
      return res.status(429).json({ error: 'Maximum verification attempts exceeded.' });
    }

    const ok = safeEqualHex(otp.codeHash, hashApiKey(code));
    if (!ok) {
      await prisma.customerPortalOtp.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      return res.status(401).json({ error: 'Incorrect code. Please try again.' });
    }

    await prisma.customerPortalOtp.update({ where: { id: otp.id }, data: { usedAt: now } });

    const token = jwt.sign(
      { sub: otp.customerId, email, role: 'customer' },
      env.JWT_SECRET,
      { expiresIn: '8h', audience: PORTAL_AUD }
    );
    res.cookie(PORTAL_COOKIE, token, portalCookieOpts());
    return res.json({
      customer: { id: otp.customerId, name: otp.customer.name, email },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/logout', (_req, res) => {
  res.clearCookie(PORTAL_COOKIE, { path: '/' });
  return res.json({ ok: true });
});

router.get('/me', requirePortalAuth, async (req, res, next) => {
  try {
    const customer = await prisma.customer.findUnique({
      where: { id: req.portalCustomerId },
      select: { id: true, name: true, email: true, status: true },
    });
    if (!customer) return res.status(404).json({ error: 'Account not found' });
    return res.json({ customer });
  } catch (err) {
    return next(err);
  }
});

router.get('/overview', requirePortalAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const [customer, settings] = await Promise.all([
      prisma.customer.findUnique({
        where: { id: req.portalCustomerId },
        include: {
          users: { select: { id: true, fullName: true, isActive: true, inactiveFrom: true } },
          invoices: {
            where: { status: { not: 'VOID' } },
            orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
          },
          creditNotes: {
            include: { invoice: { select: { invoiceNumber: true } } },
            orderBy: { issueDate: 'desc' },
          },
          payments: {
            include: { invoice: { select: { invoiceNumber: true } } },
            orderBy: { paymentDate: 'desc' },
          },
        },
      }),
      prisma.billingSettings.findUnique({ where: { id: 'default' } }),
    ]);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const activeUsers = customer.users.filter((u) => getEffectiveUserStatus(u, now) !== 'INACTIVE').length;
    const outstandingPaise = customer.invoices
      .filter((i) => i.status === 'UNPAID' || i.status === 'PARTIAL')
      .reduce((s, i) => s + Math.max(0, i.totalPaise - i.paidPaise), 0);
    const limitPaise = Number(settings?.upiAutopayLimitPaise ?? 1500000);

    return res.json({
      company: {
        id: customer.id,
        name: customer.name,
        email: customer.email,
        gstin: customer.gstin,
        stateCode: customer.stateCode,
        isExport: customer.isExport,
        billingCycle: customer.billingCycle,
        status: customer.status,
        userLimit: customer.userLimit,
        activeUsers,
        paidThroughDate: customer.paidThroughDate,
        nextBillingDate: customer.nextBillingDate,
        graceDays: customer.graceDays,
        advanceBalancePaise: customer.advanceBalancePaise,
        preferredMandateRail: customer.preferredMandateRail,
        mandateStatus: customer.mandateStatus,
        recommendedRail: recommendMandateRail(outstandingPaise, limitPaise),
        outstandingPaise,
      },
      support: {
        brand: env.COMPANY_NAME,
        email: env.SUPPORT_EMAIL || 'mathansethupathy@gmail.com',
        phone: env.SUPPORT_PHONE || '9360163523',
        whatsapp: env.SUPPORT_WHATSAPP || '9360163523',
      },
      invoices: customer.invoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        periodStart: i.periodStart,
        periodEnd: i.periodEnd,
        dueDate: i.dueDate,
        subtotalPaise: i.subtotalPaise,
        gstAmountPaise: i.gstAmountPaise,
        totalPaise: i.totalPaise,
        paidPaise: i.paidPaise,
        balancePaise: Math.max(0, i.totalPaise - i.paidPaise),
        status: i.status,
        recommendedRail: i.recommendedRail,
      })),
      creditNotes: customer.creditNotes.map((cn) => ({
        id: cn.id,
        creditNoteNumber: cn.creditNoteNumber,
        invoiceNumber: cn.invoice?.invoiceNumber || '-',
        issueDate: cn.issueDate,
        reason: cn.reason,
        totalPaise: cn.totalPaise,
        status: cn.status,
      })),
      payments: customer.payments.map((p) => ({
        id: p.id,
        invoiceNumber: p.invoice?.invoiceNumber || '-',
        amountPaise: p.amountPaise,
        method: p.method,
        referenceNo: p.referenceNo,
        paymentDate: p.paymentDate,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/invoices/:id/pdf', requirePortalAuth, async (req, res, next) => {
  try {
    const inv = await prisma.invoice.findFirst({
      where: { id: req.params.id, customerId: req.portalCustomerId },
      include: { customer: true },
    });
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });
    const pdf = await generateInvoicePdfBuffer(inv);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoiceNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
});

router.get('/credit-notes/:id/pdf', requirePortalAuth, async (req, res, next) => {
  try {
    const cn = await prisma.creditNote.findFirst({
      where: { id: req.params.id, customerId: req.portalCustomerId },
      include: { customer: true, invoice: true },
    });
    if (!cn) return res.status(404).json({ error: 'Credit note not found' });
    const settings = await prisma.billingSettings.findUnique({ where: { id: 'default' } });
    const pdf = await generateCreditNotePdfBuffer(
      cn,
      cn.customer,
      {
        name: env.COMPANY_NAME,
        gstin: settings?.issuerGstin || env.COMPANY_GSTIN || '',
        stateCode: settings?.issuerStateCode || '33',
        sacCode: settings?.defaultSacCode || '998314',
      },
      cn.invoice
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${cn.creditNoteNumber}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
