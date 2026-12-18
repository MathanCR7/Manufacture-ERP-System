const test = require('node:test');
const assert = require('node:assert/strict');
const {
  serializeRMQuotationLogContent,
  parseRMQuotationLogContent,
  buildRMQuotationEmailContent,
  summarizeSupplierEmailDelivery,
  summarizeQuotationEmailDelivery,
  resolvePublicBaseUrl,
} = require('./rmQuotationEmailTemplate');

test('serializeRMQuotationLogContent & parseRMQuotationLogContent round-trip SMTP metadata cleanly', () => {
  const serialized = serializeRMQuotationLogContent('Dear Supplier\nLine 2', {
    messageId: '<msg-123@gmail.com>',
    smtpResponse: '250 2.0.0 OK',
    accepted: ['accounts@viraly.in'],
    rejected: [],
    triggerType: 'INITIAL_REQUEST',
    supplierId: 'sup-1',
  });
  const parsed = parseRMQuotationLogContent(serialized);
  assert.equal(parsed.textBody, 'Dear Supplier\nLine 2');
  assert.equal(parsed.meta.messageId, '<msg-123@gmail.com>');
  assert.equal(parsed.meta.smtpResponse, '250 2.0.0 OK');
  assert.deepEqual(parsed.meta.accepted, ['accounts@viraly.in']);
  assert.equal(parsed.meta.triggerType, 'INITIAL_REQUEST');

  // Legacy plain content without metadata parses safely
  const legacy = parseRMQuotationLogContent('Plain legacy text body');
  assert.equal(legacy.textBody, 'Plain legacy text body');
  assert.deepEqual(legacy.meta, {});
});

test('buildRMQuotationEmailContent renders escaped luxury HTML, items, GST pills, and CTA link', () => {
  const { subject, textBody, htmlBody } = buildRMQuotationEmailContent({
    quotation: {
      quotationNo: 'RMQ-20261218-0001',
      quotationDate: '2026-12-18T00:00:00.000Z',
      expiryAt: '2026-12-25T18:00:00.000Z',
      note: 'Ref <script>alert(1)</script> urgent',
      items: [
        {
          materialName: 'MILK RAW',
          materialCode: 'RM-00001',
          itemType: 'RAW_MATERIAL',
          category: 'Dairy',
          quantity: 100,
          unit: 'liter',
          gstApplicable: true,
        },
        {
          materialName: 'STICK 144 MM',
          materialCode: 'RM-00120',
          itemType: 'NON_INVENTORY',
          category: 'Packing',
          quantity: 5000,
          unit: 'pcs',
          gstApplicable: false,
        },
      ],
    },
    supplier: { name: 'DEEPAM & CO', supplierEmail: 'accounts@viraly.in' },
    settings: {
      companyName: 'VITTA INDUSTRIES',
      companyGstin: '33AAWCS2781F1ZZ',
      companyMobile: '9940454154',
      companyAddress: 'Salem, TN',
    },
    linkUrl: 'https://erp.leonex.net/quote/q1/tok1',
  });

  assert.equal(subject, 'Request for Quotation RMQ-20261218-0001 — VITTA INDUSTRIES');
  assert.ok(htmlBody.includes('Request for Quotation'));
  assert.ok(htmlBody.includes('RMQ-20261218-0001'));
  assert.ok(htmlBody.includes('DEEPAM &amp; CO'));
  assert.ok(htmlBody.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.equal(htmlBody.includes('<script>'), false);
  assert.ok(htmlBody.includes('https://erp.leonex.net/quote/q1/tok1'));
  assert.ok(htmlBody.includes('GST Yes'));
  assert.ok(htmlBody.includes('Non-GST'));
  assert.ok(textBody.includes('https://erp.leonex.net/quote/q1/tok1'));
});

test('summarizeSupplierEmailDelivery & summarizeQuotationEmailDelivery reflect SENT, FAILED, and NOT_LOGGED accurately', () => {
  const s1 = { id: 'r1', supplierId: 'sup1', supplierEmail: 'a@b.com', sentAt: '2026-12-17T12:21:13.000Z' };
  const s2 = { id: 'r2', supplierId: 'sup2', supplierEmail: 'c@d.com', sentAt: '2026-12-17T12:21:13.000Z' };
  const s3 = { id: 'r3', supplierId: 'sup3', supplierEmail: 'e@f.com', sentAt: '2026-12-17T12:21:13.000Z' };

  const logs = [
    {
      id: 'log-sent-1',
      recipient: 'a@b.com',
      channel: 'EMAIL',
      status: 'SENT',
      subject: 'RFQ',
      createdAt: '2026-12-18T10:00:00.000Z',
      content: serializeRMQuotationLogContent('Body', {
        messageId: '<ok-1@gmail.com>',
        smtpResponse: '250 2.0.0 OK',
        triggerType: 'RESEND_LINK',
        supplierId: 'sup1',
      }),
    },
    {
      id: 'log-fail-2',
      recipient: 'c@d.com',
      channel: 'EMAIL',
      status: 'FAILED',
      subject: 'RFQ',
      errorMessage: 'SMTP auth failed',
      createdAt: '2026-12-18T10:01:00.000Z',
      content: serializeRMQuotationLogContent('Body', { supplierId: 'sup2' }),
    },
  ];

  const del1 = summarizeSupplierEmailDelivery(s1, logs);
  assert.equal(del1.status, 'SENT');
  assert.equal(del1.messageId, '<ok-1@gmail.com>');
  assert.equal(del1.logId, 'log-sent-1');
  assert.equal(del1.sentCount, 1);

  const del2 = summarizeSupplierEmailDelivery(s2, logs);
  assert.equal(del2.status, 'FAILED');
  assert.equal(del2.sentAt, null);
  assert.equal(del2.errorMessage, 'SMTP auth failed');

  const del3 = summarizeSupplierEmailDelivery(s3, logs);
  assert.equal(del3.status, 'NOT_LOGGED');
  assert.equal(del3.hasEmailLog, false);

  const summary = summarizeQuotationEmailDelivery([
    { ...s1, emailDelivery: del1 },
    { ...s2, emailDelivery: del2 },
    { ...s3, emailDelivery: del3 },
  ]);
  assert.equal(summary.overallStatus, 'PARTIAL_SENT');
  assert.equal(summary.sentCount, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.notLoggedCount, 1);
  assert.equal(summary.latestMessageId, '<ok-1@gmail.com>');
});

test('resolvePublicBaseUrl splits comma-separated CORS lists cleanly and reads request origin fallback', () => {
  const prevPub = process.env.PUBLIC_APP_URL;
  const prevFront = process.env.FRONTEND_URL;
  try {
    process.env.PUBLIC_APP_URL = '';
    process.env.FRONTEND_URL = 'https://erp.leonex.net/, http://localhost:5173';
    assert.equal(resolvePublicBaseUrl(), 'https://erp.leonex.net');

    process.env.FRONTEND_URL = 'http://localhost:5173';
    assert.equal(
      resolvePublicBaseUrl({ headers: { origin: 'https://erp.leonex.net' } }),
      'https://erp.leonex.net'
    );
  } finally {
    process.env.PUBLIC_APP_URL = prevPub;
    process.env.FRONTEND_URL = prevFront;
  }
});
