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

// Precomputed dummy hash for constant-time comparison when username does not exist.
const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.uoJ5K0qM5F0n5t8l2pY8k1r8rG6lG8K';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(100),
  password: z.string().min(1, 'Password is required').max(200),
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
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000,
    path: '/',
  });
}

async function createAndDispatchOtp(admin, req) {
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
    otpCode,
    ipAddress: getClientIp(req),
  });

  return record;
}

router.post('/login', loginLimiter, validate(loginSchema), async (req, res, next) => {
  try {
    const username = req.validated.body.username.toLowerCase();
    const { password } = req.validated.body;

    const admin = await prisma.admin.findUnique({ where: { username } });
    const hashToCheck = admin ? admin.passwordHash : DUMMY_HASH;
    const passwordMatches = await bcrypt.compare(password, hashToCheck);

    if (!admin || !admin.isActive || !passwordMatches) {
      await logAudit({
        req,
        adminUsername: username,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'Admin',
        entityId: admin?.id || null,
        details: { reason: !admin ? 'USER_NOT_FOUND' : !admin.isActive ? 'INACTIVE' : 'BAD_PASSWORD' },
      });
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const challenge = await createAndDispatchOtp(admin, req);

    await logAudit({
      req,
      admin,
      action: 'AUTH_OTP_SENT',
      entityType: 'Otp',
      entityId: challenge.id,
      details: { maskedEmail: maskEmail(env.OTP_EMAIL) },
    });

    return res.json({
      challengeId: challenge.id,
      maskedEmail: maskEmail(env.OTP_EMAIL),
      expiresInSeconds: env.OTP_TTL_SECONDS,
      resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
      message: `A 6-digit verification code has been sent to ${maskEmail(env.OTP_EMAIL)}.`,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/resend-otp', otpResendLimiter, validate(resendOtpSchema), async (req, res, next) => {
  try {
    const { challengeId } = req.validated.body;
    const existing = await prisma.otp.findUnique({
      where: { id: challengeId },
      include: { admin: true },
    });

    if (!existing || !existing.admin || !existing.admin.isActive) {
      return res.status(400).json({ error: 'OTP challenge not found. Please sign in again.' });
    }

    if (existing.usedAt) {
      return res.status(400).json({ error: 'This verification session has expired. Please sign in again.' });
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

    const nextChallenge = await createAndDispatchOtp(existing.admin, req);

    await logAudit({
      req,
      admin: existing.admin,
      action: 'AUTH_OTP_RESENT',
      entityType: 'Otp',
      entityId: nextChallenge.id,
      details: { previousChallengeId: existing.id },
    });

    return res.json({
      challengeId: nextChallenge.id,
      maskedEmail: maskEmail(env.OTP_EMAIL),
      expiresInSeconds: env.OTP_TTL_SECONDS,
      resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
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
      return res.status(401).json({ error: 'This OTP has already been used. Please sign in again.' });
    }

    if (record.expiresAt.getTime() < Date.now()) {
      return res.status(401).json({ error: 'OTP has expired. Please request a new code or sign in again.' });
    }

    if (record.attempts >= record.maxAttempts) {
      return res.status(429).json({ error: 'Maximum OTP attempts exceeded. Please sign in again.' });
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
        return res.status(429).json({ error: 'Maximum OTP attempts reached. Please sign in again.' });
      }
      return res.status(401).json({
        error: `Invalid OTP code. ${remaining} attempt(s) remaining.`,
        attemptsRemaining: remaining,
      });
    }

    // Atomic single-use claim to block concurrent replay attacks.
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
      sameSite: 'lax',
      path: '/',
    });
  }
  return res.json({ message: 'Signed out' });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ admin: req.admin });
});

module.exports = router;
