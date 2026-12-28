const { looksLikeDbSecret, generateApiKey, hashApiKey } = require('../src/lib/crypto');
const { formatINR, rupeesToPaise, percentOfPaise } = require('../src/lib/money');
const { buildOtpEmail, buildInvoiceEmail, buildRenewalReminderEmail } = require('../src/services/emailTemplates');
const { generateInvoicePdfBuffer } = require('../src/services/invoicePdf');
const { generatePricingProposalPdfBuffer } = require('../src/services/pricingProposalPdf');

describe('Security, Money & Email Template Helpers', () => {
  test('looksLikeDbSecret catches credentialed URLs and passwords but allows plain notes', () => {
    expect(looksLikeDbSecret('postgresql://user:secret@host:5432/db')).toBe(true);
    expect(looksLikeDbSecret('host=db1 password=mysecret')).toBe(true);
    expect(looksLikeDbSecret('Isolated Postgres DB on hostinger-vps-2 (no credentials)')).toBe(false);
  });

  test('generateApiKey returns prefixed key matching SHA-256 hash', () => {
    const { rawKey, prefix, hash } = generateApiKey('MFG_ERP');
    expect(rawKey.startsWith('ebk_mfgerp_')).toBe(true);
    expect(rawKey.startsWith(prefix)).toBe(true);
    expect(hashApiKey(rawKey)).toBe(hash);
  });

  test('money helpers convert INR and calculate percentages cleanly', () => {
    expect(rupeesToPaise(800)).toBe(80000);
    expect(rupeesToPaise(499.99)).toBe(49999);
    expect(percentOfPaise(180000, 18)).toBe(32400);
    expect(formatINR(212400)).toContain('2,124');
  });

  test('OTP and Invoice emails escape HTML and include full responsive request details', () => {
    const issuedAt = new Date('2026-12-28T07:00:00.000Z');
    const expiresAt = new Date('2026-12-28T07:01:00.000Z');
    const otpMail = buildOtpEmail({
      companyName: 'Test <Co>',
      adminUsername: 'mathan',
      adminDisplayName: 'Mathan',
      otpCode: '123456',
      expiresSeconds: 60,
      maxAttempts: 5,
      resendCooldownSeconds: 30,
      issuedAt,
      expiresAt,
      portalUrl: 'https://billing.leonex.net',
      ipAddress: '127.0.0.1',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1',
      isResend: true,
    });
    expect(otpMail.subject).toContain('1 minute');
    expect(otpMail.html).toContain('123456');
    expect(otpMail.html).toContain('Test &lt;Co&gt;');
    expect(otpMail.html).toContain('Mathan');
    expect(otpMail.html).toContain('https://billing.leonex.net');
    expect(otpMail.html).toContain('Expires in 1 minute');
    expect(otpMail.html).toContain('IST');
    expect(otpMail.html).toContain('iPhone');
    expect(otpMail.html).toContain('Resent OTP');
    expect(otpMail.html).toContain('<!--[if mso]>');
    expect(otpMail.text).toContain('123456');
    expect(otpMail.text).toContain('1 minute');

    const invMail = buildInvoiceEmail({
      issuer: { name: 'Billing Co', email: 'b@co.com' },
      invoice: {
        invoiceNumber: 'INV-202612-0001',
        status: 'UNPAID',
        issueDate: new Date('2026-12-01T00:00:00.000Z'),
        dueDate: new Date('2026-12-01T00:00:00.000Z'),
        periodStart: new Date('2026-12-01T00:00:00.000Z'),
        periodEnd: new Date('2026-12-31T00:00:00.000Z'),
        billingCycle: 'MONTHLY',
        billingMethod: 'GLOBAL',
        baseFeePaise: 0,
        userChargesPaise: 180000,
        discountPaise: 0,
        subtotalPaise: 180000,
        gstPercent: 18,
        gstAmountPaise: 32400,
        totalPaise: 212400,
        paidPaise: 0,
        customer: { name: 'ABC <Mfg>', email: 'a@b.com', graceDays: 7 },
        priceSnapshot: {
          counts: { billableUsers: 3 },
          roleSummary: [{ roleName: 'Supervisor', count: 1, periodUnitPricePaise: 60000, amountPaise: 60000 }],
          userLines: [
            {
              fullName: 'Arun',
              periodPricePaise: 60000,
              assignedAccesses: [{ erpName: 'Manufacturing ERP', roleName: 'Supervisor', isCharged: true }],
            },
          ],
        },
      },
    });
    expect(invMail.html).toContain('INV-202612-0001');
    expect(invMail.html).toContain('ABC &lt;Mfg&gt;');
    expect(invMail.html).toContain('Role-wise Summary');
    expect(invMail.html).toContain('User-wise Breakdown');
  });

  test('buildRenewalReminderEmail renders 7-day notice and overdue notice with users, dates, WhatsApp & escaped HTML', () => {
    const reminder = buildRenewalReminderEmail({
      companyName: 'VITTA <INDUSTRIES>',
      issuerName: 'ERP Billing Console',
      invoiceNumber: 'INV-202612-0009',
      dueDate: new Date('2026-12-30T00:00:00.000Z'),
      finalDate: new Date('2027-01-06T00:00:00.000Z'),
      daysRemaining: 7,
      amountPaise: 590000,
      graceDays: 7,
      users: [
        { fullName: 'Arun <S>', email: 'arun@example.com', roleName: 'Supervisor', erpName: 'Manufacturing ERP' },
        { fullName: 'Priya', email: 'priya@example.com', roleName: 'Main Admin', erpName: 'Manufacturing ERP' },
      ],
      contactEmail: 'mathansethupathy@gmail.com',
      contactPhone: '9360163523',
      contactWhatsapp: '9360163523',
      portalUrl: 'https://billing.leonex.net',
    });

    expect(reminder.subject).toContain('Renewal Notice');
    expect(reminder.subject).toContain('VITTA <INDUSTRIES>');
    expect(reminder.html).toContain('VITTA &lt;INDUSTRIES&gt;');
    expect(reminder.html).toContain('Arun &lt;S&gt;');
    expect(reminder.html).toContain('Supervisor');
    expect(reminder.html).toContain('Manufacturing ERP');
    expect(reminder.html).toContain('7 day(s) remaining');
    expect(reminder.html).toContain('30 Dec 2026');
    expect(reminder.html).toContain('06 Jan 2027');
    expect(reminder.html).toContain('mathansethupathy@gmail.com');
    expect(reminder.html).toContain('9360163523');
    expect(reminder.html).toContain('https://wa.me/919360163523?text=');
    expect(reminder.html).toContain('Account%20Renewal%20Request');
    expect(reminder.text).toContain('Arun <S> | Supervisor | Manufacturing ERP');

    const overdue = buildRenewalReminderEmail({
      companyName: 'VITTA INDUSTRIES',
      dueDate: new Date('2026-12-20T00:00:00.000Z'),
      finalDate: new Date('2026-12-27T00:00:00.000Z'),
      daysRemaining: -3,
      amountPaise: 590000,
    });
    expect(overdue.subject).toContain('OVERDUE');
    expect(overdue.html).toContain('Overdue by 3 day(s)');
  });

  test('generateInvoicePdfBuffer emits a valid PDF binary', async () => {
    const buffer = await generateInvoicePdfBuffer({
      invoiceNumber: 'INV-202612-0001',
      status: 'UNPAID',
      issueDate: new Date('2026-12-01T00:00:00.000Z'),
      dueDate: new Date('2026-12-01T00:00:00.000Z'),
      periodStart: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-31T00:00:00.000Z'),
      billingCycle: 'MONTHLY',
      billingMethod: 'GLOBAL',
      baseFeePaise: 0,
      userChargesPaise: 180000,
      discountPaise: 0,
      subtotalPaise: 180000,
      gstPercent: 18,
      gstAmountPaise: 32400,
      totalPaise: 212400,
      paidPaise: 0,
      customer: { name: 'ABC Manufacturing Pvt Ltd', email: 'a@b.com', graceDays: 7 },
      priceSnapshot: {
        issuer: { name: 'Billing Co', gstin: '33AAAAA0000A1Z5' },
        customer: { name: 'ABC Manufacturing Pvt Ltd', email: 'a@b.com', graceDays: 7 },
        terms: { yearlyDiscountPercent: 0 },
        roleSummary: [{ roleName: 'Supervisor', count: 1, periodUnitPricePaise: 60000, amountPaise: 60000 }],
        userLines: [
          {
            fullName: 'Arun',
            periodPricePaise: 60000,
            assignedAccesses: [{ erpName: 'Manufacturing ERP', roleName: 'Supervisor', externalUserId: '101', isCharged: true }],
          },
        ],
      },
    });
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 4).toString('ascii')).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(1000);
  });

  test('generatePricingProposalPdfBuffer emits a valid multi-page pricing PDF', async () => {
    const buffer = await generatePricingProposalPdfBuffer({
      brand: { name: 'VITTA ERP Suite', email: 'mathansethupathy@gmail.com', phone: '9360163523' },
      gstPercent: 18,
      activeErps: 1,
    });
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 4).toString('ascii')).toBe('%PDF');
    expect(buffer.length).toBeGreaterThan(5000);
    // Verify EXACTLY 4 pages — zero blank overflow pages!
    const pageMatches = buffer.toString('latin1').match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(4);
  });
});
