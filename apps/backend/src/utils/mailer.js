const nodemailer = require('nodemailer');

const ZOHO_DOMAIN_HOST_MAP = {
  'zoho.in': 'smtp.zoho.in',
  'zohomail.in': 'smtp.zoho.in',
  'zoho.com': 'smtp.zoho.com',
  'zohomail.com': 'smtp.zoho.com',
  'zoho.eu': 'smtp.zoho.eu',
  'zohomail.eu': 'smtp.zoho.eu',
  'zoho.com.au': 'smtp.zoho.com.au',
  'zohomail.com.au': 'smtp.zoho.com.au',
  'zoho.jp': 'smtp.zoho.jp',
  'zohomail.jp': 'smtp.zoho.jp',
  'zoho.sa': 'smtp.zoho.sa',
  'zohomail.sa': 'smtp.zoho.sa',
  'zoho.ca': 'smtp.zohocloud.ca',
  'zohomail.ca': 'smtp.zohocloud.ca',
};

function parseBooleanEnv(val) {
  const normalized = String(val ?? '').trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return undefined;
}

function getSmtpCredentials(env = process.env) {
  const user = String(env.SMTP_EMAIL || '').trim();
  const pass = String(env.SMTP_PASSWORD || '').trim();
  return {
    user,
    pass,
    configured: Boolean(user && pass),
  };
}

function getEmailDomain(email = '') {
  const atIndex = String(email).lastIndexOf('@');
  if (atIndex === -1) return '';
  return String(email).slice(atIndex + 1).trim().toLowerCase();
}

/**
 * Resolves Nodemailer SMTP transport configuration from environment variables.
 * Priority:
 *  1. Explicit SMTP_HOST (required for custom-domain Zoho Mail e.g. info@leonex.net, or any custom SMTP)
 *  2. Auto-detect Zoho Mail for @zoho.* / @zohomail.* domains
 *  3. Default fallback to Gmail (service: 'gmail')
 */
function resolveSmtpConfig(env = process.env) {
  const { user, pass, configured } = getSmtpCredentials(env);
  const explicitHost = String(env.SMTP_HOST || '').trim();
  const explicitPortRaw = String(env.SMTP_PORT || '').trim();
  const explicitPort = explicitPortRaw ? Number(explicitPortRaw) : NaN;
  const explicitSecure = parseBooleanEnv(env.SMTP_SECURE);

  if (explicitHost) {
    const port = Number.isFinite(explicitPort) && explicitPort > 0
      ? explicitPort
      : (explicitSecure === false ? 587 : 465);
    const secure = explicitSecure !== undefined ? explicitSecure : port === 465;
    const lowerHost = explicitHost.toLowerCase();
    const provider = lowerHost.includes('zoho')
      ? 'zoho'
      : lowerHost.includes('gmail')
        ? 'gmail'
        : 'custom';
    return {
      provider,
      configured,
      host: explicitHost,
      port,
      secure,
      auth: { user, pass },
      transportOptions: {
        host: explicitHost,
        port,
        secure,
        auth: { user, pass },
      },
    };
  }

  const domain = getEmailDomain(user);
  const zohoHost = ZOHO_DOMAIN_HOST_MAP[domain];
  if (zohoHost) {
    const port = Number.isFinite(explicitPort) && explicitPort > 0
      ? explicitPort
      : (explicitSecure === false ? 587 : 465);
    const secure = explicitSecure !== undefined ? explicitSecure : port === 465;
    return {
      provider: 'zoho',
      configured,
      host: zohoHost,
      port,
      secure,
      auth: { user, pass },
      transportOptions: {
        host: zohoHost,
        port,
        secure,
        auth: { user, pass },
      },
    };
  }

  return {
    provider: 'gmail',
    configured,
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user, pass },
    transportOptions: {
      service: 'gmail',
      auth: { user, pass },
    },
  };
}

function createMailTransporter(env = process.env) {
  const config = resolveSmtpConfig(env);
  return nodemailer.createTransport(config.transportOptions);
}

function createOrNullMailTransporter(env = process.env) {
  const { configured } = getSmtpCredentials(env);
  if (!configured) return null;
  return createMailTransporter(env);
}

module.exports = {
  ZOHO_DOMAIN_HOST_MAP,
  getSmtpCredentials,
  resolveSmtpConfig,
  createMailTransporter,
  createOrNullMailTransporter,
};
