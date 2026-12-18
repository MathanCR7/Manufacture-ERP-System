import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSupplierMailBadgeMeta,
  getQuotationMailSummaryMeta,
  formatCompactAckId,
  escapeHtmlText,
  formatTriggerLabel,
} from '../rmQuotationMailUtils.js';

test('getSupplierMailBadgeMeta & getQuotationMailSummaryMeta return clear sent/failed/not-sent labels', () => {
  assert.equal(getSupplierMailBadgeMeta({ status: 'SENT' }).label, 'Mail Sent');
  assert.equal(getSupplierMailBadgeMeta({ status: 'FAILED' }).label, 'Send Failed');
  assert.equal(getSupplierMailBadgeMeta({ status: 'SKIPPED' }).label, 'Skipped (No Email)');
  assert.equal(getSupplierMailBadgeMeta({ status: 'NOT_LOGGED' }).label, 'Not Sent / Unlogged');

  assert.equal(getQuotationMailSummaryMeta({ totalSuppliers: 2, sentCount: 2, overallStatus: 'ALL_SENT' }).label, '2/2 Mail Sent');
  assert.equal(getQuotationMailSummaryMeta({ totalSuppliers: 3, sentCount: 1, overallStatus: 'PARTIAL_SENT' }).label, '1/3 Sent');
  assert.equal(getQuotationMailSummaryMeta({ totalSuppliers: 1, failedCount: 1, overallStatus: 'FAILED' }).label, '1/1 Failed');
  assert.equal(getQuotationMailSummaryMeta({ totalSuppliers: 1, overallStatus: 'NOT_LOGGED' }).label, '0/1 Not Sent');
});

test('formatCompactAckId strips angle brackets and truncates long IDs cleanly', () => {
  assert.equal(formatCompactAckId('<abc@gmail.com>', 'log-1'), 'abc@gmail.com');
  assert.equal(
    formatCompactAckId('<e8a4f23b1234567890ab@gmail.com>', 'log-1'),
    'e8a4f23b12…il.com'
  );
  assert.equal(formatCompactAckId(null, null), '—');
});

test('escapeHtmlText prevents angle brackets in SMTP Message-IDs from breaking Swal HTML', () => {
  assert.equal(escapeHtmlText('<abc@gmail.com>'), '&lt;abc@gmail.com&gt;');
  assert.equal(formatTriggerLabel('APPROVE_RESUBMISSION'), 'Resubmission Approved');
});
