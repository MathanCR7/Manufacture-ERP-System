const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');
const { generateOtpCode, maskEmail } = require('../lib/crypto');
const { sendOtpEmail } = require('../services/mailer');
const { logAudit, getClientIp } = require('../lib/audit');
const { validate } = require('../middlewares/validate');
const { requireAuth } = require('../middlewares/auth');
const { loginLimiter, otpVerifyLimiter, otpResendLimiter } = require('../middlewares/rateLimiters');

const router = express.Router();

const requestOtpSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(100),
});

const verifyOtpSchema = z.object({
  challengeId: z.string().min(1, 'Challenge ID is required'),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit numeric OTP code'),
});

const resendOtpSchema = z.object({
  challengeId: z.string().min(1, 'Challenge ID is required'),
});

function setSessionCookie(res, token) {
  res.cookie(env.COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'strict',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });
}

async function createAndDispatchOtp(admin, req, { isResend = false } = {}) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.OTP_TTL_SECONDS * 1000);
  const resendAvailableAt = new Date(now.getTime() + env.OTP_RESEND_COOLDOWN_SECONDS * 1000);
  const otpCode = generateOtpCode();
  const codeHash = await bcrypt.hash(otpCode, 10);

  // Invalidate any previous unused login OTPs for this admin.
  await prisma.otp.updateMany({
    where: { adminId: admin.id, purpose: 'LOGIN', usedAt: null },
    data: { usedAt: now },
  });

  const record = await prisma.otp.create({
    data: {
      adminId: admin.id,
      purpose: 'LOGIN',
      codeHash,
      attempts: 0,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      expiresAt,
      resendAvailableAt,
      requestIp: getClientIp(req),
    },
  });

  await sendOtpEmail({
    to: env.OTP_EMAIL,
    adminUsername: admin.username,
    adminDisplayName: admin.displayName,
    otpCode,
    issuedAt: now,
    expiresAt,
    ipAddress: getClientIp(req),
    userAgent: req.headers?.['user-agent'] || '',
    isResend,
  });

  return record;
}

async function handleRequestOtp(req, res, next) {
  try {
    const rawIdentifier = req.validated.body.username.trim();
    const identifier = rawIdentifier.toLowerCase();
    const digitsOnly = rawIdentifier.replace(/\D/g, '');
    const normalizedPhone = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '';
    const adminPhoneDigits = String(env.ADMIN1_PHONE || env.SUPPORT_PHONE || '').replace(/\D/g, '').slice(-10);

    let admin = await prisma.admin.findUnique({ where: { username: identifier } });

    // Also allow entering registered OTP_EMAIL OR primary admin mobile/WhatsApp number.
    const matchesPrimaryEmail = env.OTP_EMAIL && identifier === env.OTP_EMAIL.trim().toLowerCase();
    const matchesPrimaryPhone = adminPhoneDigits && normalizedPhone && normalizedPhone === adminPhoneDigits;

    if (!admin && (matchesPrimaryEmail || matchesPrimaryPhone)) {
      const primaryUsername = (env.ADMIN1_USERNAME || '').trim().toLowerCase();
      if (primaryUsername) {
        admin = await prisma.admin.findUnique({ where: { username: primaryUsername } });
      }
      if (!admin) {
        admin = await prisma.admin.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
      }
    }

    if (!admin || !admin.isActive) {
      await logAudit({
        req,
        adminUsername: identifier,
        action: 'AUTH_OTP_REQUEST_FAILED',
        entityType: 'Admin',
        entityId: admin?.id || null,
        details: { reason: !admin ? 'USER_NOT_FOUND' : 'INACTIVE' },
      });
      return res.status(401).json({ error: 'Admin account not found or inactive.' });
    }

    // Enforce per-admin cooldown so repeated /login calls cannot flood the OTP inbox.
    const latestOtp = await prisma.otp.findFirst({
      where: { adminId: admin.id, purpose: 'LOGIN' },
      orderBy: { createdAt: 'desc' },
    });
    if (latestOtp && latestOtp.resendAvailableAt.getTime() > Date.now()) {
      const waitSec = Math.ceil((latestOtp.resendAvailableAt.getTime() - Date.now()) / 1000);
      return res.status(429).json({
        error: `Please wait ${waitSec} second(s) before requesting a new OTP.`,
        retryAfterSeconds: waitSec,
      });
    }

    const challenge = await createAndDispatchOtp(admin, req, { isResend: false });

    await logAudit({
      req,
      admin,
      action: 'AUTH_OTP_SENT',
      entityType: 'Otp',
      entityId: challenge.id,
      details: { maskedEmail: maskEmail(env.OTP_EMAIL), ttlSeconds: env.OTP_TTL_SECONDS },
    });

    return res.json({
      challengeId: challenge.id,
      username: admin.username,
      displayName: admin.displayName,
      maskedEmail: maskEmail(env.OTP_EMAIL),
      expiresInSeconds: env.OTP_TTL_SECONDS,
      resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      message: `A 6-digit verification code has been sent to ${maskEmail(env.OTP_EMAIL)}.`,
    });
  } catch (err) {
    return next(err);
  }
}

// Passwordless OTP request routes (both /request-otp and /login supported)
router.post('/request-otp', loginLimiter, validate(requestOtpSchema), handleRequestOtp);
router.post('/login', loginLimiter, validate(requestOtpSchema), handleRequestOtp);

router.post('/resend-otp', otpResendLimiter, validate(resendOtpSchema), async (req, res, next) => {
  try {
    const { challengeId } = req.validated.body;
    const existing = await prisma.otp.findUnique({
      where: { id: challengeId },
      include: { admin: true },
    });

    if (!existing || !existing.admin || !existing.admin.isActive) {
      return res.status(400).json({ error: 'OTP session not found. Enter your username again.' });
    }

    // Allow resending if expired (usedAt === null) or locked out after max attempts,
    // while blocking replay of a challenge that already succeeded in signing in.
    if (existing.usedAt && existing.attempts < existing.maxAttempts) {
      return res.status(400).json({ error: 'This verification session has ended. Enter your username again.' });
    }
    const now = Date.now();
    const waitMs = existing.resendAvailableAt.getTime() - now;
    if (waitMs > 0) {
      const waitSec = Math.ceil(waitMs / 1000);
      return res.status(429).json({
        error: `Please wait ${waitSec} second(s) before requesting another OTP.`,
        retryAfterSeconds: waitSec,
      });
    }

    // Reject resend only if a newer challenge has already replaced this one and is still used/active.
    const latest = await prisma.otp.findFirst({
      where: { adminId: existing.admin.id, purpose: 'LOGIN' },
      orderBy: { createdAt: 'desc' },
    });
    if (latest && latest.id !== existing.id) {
      return res.status(400).json({ error: 'A newer OTP has already been issued. Please use the latest code.' });
    }

    const nextChallenge = await createAndDispatchOtp(existing.admin, req, { isResend: true });

    await logAudit({
      req,
      admin: existing.admin,
      action: 'AUTH_OTP_RESENT',
      entityType: 'Otp',
      entityId: nextChallenge.id,
      details: { previousChallengeId: existing.id, ttlSeconds: env.OTP_TTL_SECONDS },
    });

    return res.json({
      challengeId: nextChallenge.id,
      username: existing.admin.username,
      displayName: existing.admin.displayName,
      maskedEmail: maskEmail(env.OTP_EMAIL),
      expiresInSeconds: env.OTP_TTL_SECONDS,
      resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      message: `A new 6-digit code has been sent to ${maskEmail(env.OTP_EMAIL)}.`,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/verify-otp', otpVerifyLimiter, validate(verifyOtpSchema), async (req, res, next) => {
  try {
    const { challengeId, otp } = req.validated.body;
    const record = await prisma.otp.findUnique({
      where: { id: challengeId },
      include: { admin: true },
    });

    if (!record || !record.admin || !record.admin.isActive) {
      return res.status(401).json({ error: 'Invalid or expired verification session.' });
    }

    if (record.usedAt) {
      return res.status(401).json({ error: 'This OTP has already been used. Please click Resend OTP or sign in again.' });
    }

    if (record.expiresAt.getTime() < Date.now()) {
      return res.status(401).json({
        error: 'This OTP has expired (1-minute limit). Click Resend OTP to receive a new code.',
        expired: true,
      });
    }

    if (record.attempts >= record.maxAttempts) {
      return res.status(429).json({ error: 'Maximum OTP attempts exceeded. Please request a new code.' });
    }

    const matches = await bcrypt.compare(otp, record.codeHash);
    if (!matches) {
      const updated = await prisma.otp.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      });
      const remaining = Math.max(0, record.maxAttempts - updated.attempts);

      await logAudit({
        req,
        admin: record.admin,
        action: 'AUTH_OTP_FAILED',
        entityType: 'Otp',
        entityId: record.id,
        details: { attempts: updated.attempts, remaining },
      });

      if (remaining === 0) {
        await prisma.otp.update({ where: { id: record.id }, data: { usedAt: new Date() } });
        return res.status(429).json({ error: 'Maximum OTP attempts reached. Click Resend OTP for a new code.' });
      }
      return res.status(401).json({
        error: `Invalid OTP code. ${remaining} attempt(s) remaining.`,
        attemptsRemaining: remaining,
      });
    }

    // Atomic single-use claim to prevent concurrent replay attacks.
    const claimed = await prisma.otp.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) {
      return res.status(401).json({ error: 'This OTP has already been used.' });
    }

    await prisma.admin.update({
      where: { id: record.admin.id },
      data: { lastLoginAt: new Date() },
    });

    const token = jwt.sign(
      {
        sub: record.admin.id,
        username: record.admin.username,
        displayName: record.admin.displayName,
      },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN }
    );

    setSessionCookie(res, token);

    await logAudit({
      req,
      admin: record.admin,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'Admin',
      entityId: record.admin.id,
      details: { method: 'EMAIL_OTP' },
    });

    return res.json({
      admin: {
        id: record.admin.id,
        username: record.admin.username,
        displayName: record.admin.displayName,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.[env.COOKIE_NAME];
    if (token && env.JWT_SECRET) {
      try {
        const decoded = jwt.verify(token, env.JWT_SECRET);
        await logAudit({
          req,
          adminId: decoded.sub,
          adminUsername: decoded.username,
          action: 'AUTH_LOGOUT',
          entityType: 'Admin',
          entityId: decoded.sub,
        });
      } catch (_) {
        // Ignore invalid tokens on logout.
      }
    }
  } finally {
    res.clearCookie(env.COOKIE_NAME, {
      httpOnly: true,
      secure: env.COOKIE_SECURE,
      sameSite: 'strict',
      path: '/',
    });
  }
  return res.json({ message: 'Signed out' });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ admin: req.admin });
});

module.exports = router;
