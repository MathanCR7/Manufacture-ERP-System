const nodemailer = require('nodemailer');
const { env } = require('../config/env');
const { buildOtpEmail, buildInvoiceEmail, buildRenewalReminderEmail } = require('./emailTemplates');

let cachedTransporter = null;

function isSmtpConfigured() {
  return Boolean(env.SMTP_USER && env.SMTP_PASS);
}

function getTransporter() {
  if (!isSmtpConfigured()) return null;
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return cachedTransporter;
}

function getFromHeader() {
  const name = env.SMTP_FROM_NAME || env.COMPANY_NAME || 'ERP Billing Portal';
  return `"${name.replace(/"/g, '')}" <${env.SMTP_USER || 'no-reply@localhost'}>`;
}

async function sendOtpEmail({
  to,
  adminUsername,
  adminDisplayName,
  otpCode,
  issuedAt,
  expiresAt,
  ipAddress,
  userAgent,
  isResend = false,
}) {
  const message = buildOtpEmail({
    companyName: env.COMPANY_NAME,
    adminUsername,
    adminDisplayName,
    otpCode,
    expiresSeconds: env.OTP_TTL_SECONDS,
    maxAttempts: env.OTP_MAX_ATTEMPTS,
    resendCooldownSeconds: env.OTP_RESEND_COOLDOWN_SECONDS,
    issuedAt,
    expiresAt,
    portalUrl: env.PORTAL_URL,
    ipAddress,
    userAgent,
    isResend,
  });

  if (!isSmtpConfigured()) {
    if (env.IS_PRODUCTION) {
      throw new Error('SMTP credentials are not configured in production; cannot send OTP email.');
    }
    console.log('\n================================================');
    console.log(`🔐 [DEV OTP] Admin: ${adminUsername} | To: ${to}`);
    console.log(`   OTP CODE: ${otpCode}  (valid ${env.OTP_TTL_SECONDS}s)`);
    console.log('================================================\n');
    return { delivered: false, devLogged: true };
  }

  const transporter = getTransporter();
  const info = await transporter.sendMail({
    from: getFromHeader(),
    to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });

  return { delivered: true, devLogged: false, messageId: info.messageId };
}

async function sendInvoiceEmail({ to, invoice, pdfBuffer }) {
  if (!isSmtpConfigured()) {
    if (env.IS_PRODUCTION) {
      throw new Error('SMTP credentials are not configured in production; cannot send invoice email.');
    }
    console.log(`📧 [DEV INVOICE EMAIL] Would send ${invoice.invoiceNumber} to ${to} (${pdfBuffer?.length || 0} byte PDF)`);
    return { delivered: false, devLogged: true };
  }

  const message = buildInvoiceEmail({
    invoice,
    issuer: {
      name: env.COMPANY_NAME,
      email: env.COMPANY_EMAIL,
      phone: env.COMPANY_PHONE,
      address: env.COMPANY_ADDRESS,
      gstin: env.COMPANY_GSTIN,
    },
  });

  const transporter = getTransporter();
  const info = await transporter.sendMail({
    from: getFromHeader(),
    to,
    subject: message.subject,
    text: message.text,
    html: message.html,
    attachments: pdfBuffer
      ? [
          {
            filename: `${invoice.invoiceNumber}.pdf`,
            content: pdfBuffer,
            contentType: 'application/pdf',
          },
        ]
      : [],
  });

  return { delivered: true, devLogged: false, messageId: info.messageId };
}

async function sendRenewalReminderEmail({ to, payload }) {
  const message = buildRenewalReminderEmail({
    issuerName: env.COMPANY_NAME,
    contactEmail: env.SUPPORT_EMAIL,
    contactPhone: env.SUPPORT_PHONE,
    contactWhatsapp: env.SUPPORT_WHATSAPP,
    portalUrl: env.PORTAL_URL,
    ...payload,
  });

  if (!isSmtpConfigured()) {
    if (env.IS_PRODUCTION) {
      throw new Error('SMTP credentials are not configured in production; cannot send renewal reminder.');
    }
    console.log(`📧 [DEV RENEWAL REMINDER] Would send to ${to}: ${message.subject}`);
    return { delivered: false, devLogged: true };
  }

  const transporter = getTransporter();
  const info = await transporter.sendMail({
    from: getFromHeader(),
    to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
  return { delivered: true, devLogged: false, messageId: info.messageId };
}

module.exports = { sendOtpEmail, sendInvoiceEmail, sendRenewalReminderEmail, isSmtpConfigured };
