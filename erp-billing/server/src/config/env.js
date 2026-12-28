const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function toBool(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

function toNumber(value, defaultValue) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const env = {
  NODE_ENV: nodeEnv,
  IS_PRODUCTION: isProduction,
  PORT: toNumber(process.env.PORT, 4000),
  TRUST_PROXY: process.env.TRUST_PROXY === 'false' ? false : toNumber(process.env.TRUST_PROXY, 1),
  DATABASE_URL: process.env.DATABASE_URL || '',
  JWT_SECRET: process.env.JWT_SECRET || '',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '8h',
  COOKIE_NAME: process.env.COOKIE_NAME || 'eb_session',
  COOKIE_SECURE: toBool(process.env.COOKIE_SECURE, isProduction),
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:5173',

  COMPANY_NAME: process.env.COMPANY_NAME || 'ERP Billing Console',
  COMPANY_EMAIL: process.env.COMPANY_EMAIL || 'billing@example.com',
  COMPANY_PHONE: process.env.COMPANY_PHONE || '',
  COMPANY_ADDRESS: process.env.COMPANY_ADDRESS || '',
  COMPANY_GSTIN: process.env.COMPANY_GSTIN || '',
  GST_PERCENT: toNumber(process.env.GST_PERCENT, 18),
  PORTAL_URL: process.env.PORTAL_URL || (process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim(),

  AUTO_INVOICE: toBool(process.env.AUTO_INVOICE, false),
  AUTO_INVOICE_INTERVAL_MS: toNumber(process.env.AUTO_INVOICE_INTERVAL_MS, 3600000),

  ADMIN1_USERNAME: process.env.ADMIN1_USERNAME || '',
  ADMIN1_PASSWORD: process.env.ADMIN1_PASSWORD || '',
  ADMIN1_NAME: process.env.ADMIN1_NAME || 'Primary Admin',
  ADMIN2_USERNAME: process.env.ADMIN2_USERNAME || '',
  ADMIN2_PASSWORD: process.env.ADMIN2_PASSWORD || '',
  ADMIN2_NAME: process.env.ADMIN2_NAME || 'Operations Admin',

  OTP_EMAIL: process.env.OTP_EMAIL || 'mathansethupathy@gmail.com',
  ADMIN1_PHONE: process.env.ADMIN1_PHONE || '9360163523',
  SUPPORT_EMAIL: process.env.SUPPORT_EMAIL || process.env.OTP_EMAIL || 'mathansethupathy@gmail.com',
  SUPPORT_PHONE: process.env.SUPPORT_PHONE || '9360163523',
  SUPPORT_WHATSAPP: process.env.SUPPORT_WHATSAPP || '9360163523',
  REMINDER_DAYS_BEFORE: Math.max(1, toNumber(process.env.REMINDER_DAYS_BEFORE, 7)),
  OTP_TTL_SECONDS: Math.max(30, toNumber(process.env.OTP_TTL_SECONDS, 60)),
  OTP_MAX_ATTEMPTS: Math.max(1, toNumber(process.env.OTP_MAX_ATTEMPTS, 5)),
  OTP_RESEND_COOLDOWN_SECONDS: Math.max(10, toNumber(process.env.OTP_RESEND_COOLDOWN_SECONDS, 30)),

  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: toNumber(process.env.SMTP_PORT, 465),
  SMTP_SECURE: toBool(process.env.SMTP_SECURE, true),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || 'ERP Billing Portal',

  ERP1_URL: process.env.ERP1_URL || 'https://manufacturing-erp.example.com',
  ERP2_URL: process.env.ERP2_URL || 'https://food-erp.example.com',
  ERP3_URL: process.env.ERP3_URL || 'https://retail-erp.example.com',

  SEED_SAMPLE_DATA: toBool(process.env.SEED_SAMPLE_DATA, true),
};

function validateRuntimeEnv() {
  const missing = [];
  if (!env.DATABASE_URL) missing.push('DATABASE_URL');
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 24 || env.JWT_SECRET.includes('replace_with_')) {
    if (isProduction) {
      missing.push('JWT_SECRET (must be at least 24 random characters)');
    } else if (!env.JWT_SECRET) {
      missing.push('JWT_SECRET');
    }
  }
  if (isProduction && !env.SMTP_PASS) {
    missing.push('SMTP_PASS (required in production for OTP delivery)');
  }
  if (isProduction && !env.SMTP_USER) {
    missing.push('SMTP_USER (required in production for OTP delivery)');
  }
  if (missing.length > 0) {
    throw new Error(`Missing or invalid required environment variables:\n  - ${missing.join('\n  - ')}`);
  }
}

module.exports = { env, validateRuntimeEnv };
