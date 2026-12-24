const assert = require('node:assert/strict');
const {
  resolveSmtpConfig,
  getSmtpCredentials,
  createMailTransporter,
  createOrNullMailTransporter,
} = require('./mailer');

// 1. Default Gmail setup (unchanged behavior when SMTP_HOST is omitted)
const gmailCfg = resolveSmtpConfig({
  SMTP_EMAIL: '  sender@gmail.com  ',
  SMTP_PASSWORD: ' abcd efgh ijkl mnop ',
});
assert.equal(gmailCfg.provider, 'gmail');
assert.equal(gmailCfg.configured, true);
assert.deepEqual(gmailCfg.transportOptions, {
  service: 'gmail',
  auth: { user: 'sender@gmail.com', pass: 'abcd efgh ijkl mnop' },
});

// 2. Auto-detect Zoho India (@zoho.in & @zohomail.in)
const zohoInCfg = resolveSmtpConfig({
  SMTP_EMAIL: 'team@zoho.in',
  SMTP_PASSWORD: 'zoho-app-password',
});
assert.equal(zohoInCfg.provider, 'zoho');
assert.equal(zohoInCfg.configured, true);
assert.deepEqual(zohoInCfg.transportOptions, {
  host: 'smtp.zoho.in',
  port: 465,
  secure: true,
  auth: { user: 'team@zoho.in', pass: 'zoho-app-password' },
});

const zohoMailInCfg = resolveSmtpConfig({
  SMTP_EMAIL: 'team@ZOHOMAIL.IN',
  SMTP_PASSWORD: 'zoho-app-password',
});
assert.equal(zohoMailInCfg.provider, 'zoho');
assert.equal(zohoMailInCfg.host, 'smtp.zoho.in');
assert.equal(zohoMailInCfg.port, 465);
assert.equal(zohoMailInCfg.secure, true);

// 3. Auto-detect Zoho Global (@zoho.com) with STARTTLS port 587 override
const zohoComStartTls = resolveSmtpConfig({
  SMTP_EMAIL: 'team@zoho.com',
  SMTP_PASSWORD: 'zoho-app-password',
  SMTP_PORT: '587',
});
assert.equal(zohoComStartTls.provider, 'zoho');
assert.deepEqual(zohoComStartTls.transportOptions, {
  host: 'smtp.zoho.com',
  port: 587,
  secure: false,
  auth: { user: 'team@zoho.com', pass: 'zoho-app-password' },
});

// 4. Auto-detect Zoho EU & CA
assert.equal(resolveSmtpConfig({ SMTP_EMAIL: 'u@zoho.eu', SMTP_PASSWORD: 'p' }).host, 'smtp.zoho.eu');
assert.equal(resolveSmtpConfig({ SMTP_EMAIL: 'u@zohomail.ca', SMTP_PASSWORD: 'p' }).host, 'smtp.zohocloud.ca');

// 5. Custom domain hosted on Zoho Mail via explicit SMTP_HOST
const customZohoCfg = resolveSmtpConfig({
  SMTP_HOST: 'smtp.zoho.in',
  SMTP_PORT: '465',
  SMTP_SECURE: 'true',
  SMTP_EMAIL: 'noreply@leonex.net',
  SMTP_PASSWORD: 'zoho-domain-app-password',
});
assert.equal(customZohoCfg.provider, 'zoho');
assert.deepEqual(customZohoCfg.transportOptions, {
  host: 'smtp.zoho.in',
  port: 465,
  secure: true,
  auth: { user: 'noreply@leonex.net', pass: 'zoho-domain-app-password' },
});

// 6. Explicit SMTP_HOST with SMTP_SECURE=false defaults to port 587
const explicitStartTls = resolveSmtpConfig({
  SMTP_HOST: 'smtp.zoho.com',
  SMTP_SECURE: 'false',
  SMTP_EMAIL: 'ops@leonex.net',
  SMTP_PASSWORD: 'pw',
});
assert.equal(explicitStartTls.provider, 'zoho');
assert.equal(explicitStartTls.port, 587);
assert.equal(explicitStartTls.secure, false);

// 7. Generic custom SMTP provider
const customSmtp = resolveSmtpConfig({
  SMTP_HOST: 'mail.example.org',
  SMTP_PORT: '2525',
  SMTP_EMAIL: 'alerts@example.org',
  SMTP_PASSWORD: 'pw',
});
assert.equal(customSmtp.provider, 'custom');
assert.equal(customSmtp.host, 'mail.example.org');
assert.equal(customSmtp.port, 2525);
assert.equal(customSmtp.secure, false);

// 8. Missing credentials behavior
assert.deepEqual(getSmtpCredentials({}), { user: '', pass: '', configured: false });
assert.equal(createOrNullMailTransporter({ SMTP_EMAIL: 'only@gmail.com' }), null);

// 9. Nodemailer transporter instances expose options.auth.user for legacy communication.js From headers
const gmailTransporter = createMailTransporter({ SMTP_EMAIL: 'a@gmail.com', SMTP_PASSWORD: 'p1' });
assert.equal(gmailTransporter.options.service, 'gmail');
assert.equal(gmailTransporter.options.auth.user, 'a@gmail.com');

const zohoTransporter = createMailTransporter({ SMTP_EMAIL: 'b@zoho.in', SMTP_PASSWORD: 'p2' });
assert.equal(zohoTransporter.options.host, 'smtp.zoho.in');
assert.equal(zohoTransporter.options.port, 465);
assert.equal(zohoTransporter.options.secure, true);
assert.equal(zohoTransporter.options.auth.user, 'b@zoho.in');

console.log('MAILER_CONFIG_TESTS_PASSED');
