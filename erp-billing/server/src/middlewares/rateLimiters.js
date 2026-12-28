const { rateLimit } = require('express-rate-limit');

const isTest = process.env.NODE_ENV === 'test';

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 10000 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again shortly.' },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
});

const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many OTP verification attempts. Please try again later.' },
});

const otpResendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many OTP resend requests. Please wait before trying again.' },
});

const licenseLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isTest ? 10000 : 1200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { allowed: false, reason: 'RATE_LIMITED', message: 'License check rate limit exceeded.' },
});

module.exports = {
  apiLimiter,
  loginLimiter,
  otpVerifyLimiter,
  otpResendLimiter,
  licenseLimiter,
};
