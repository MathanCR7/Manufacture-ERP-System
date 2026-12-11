import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFullINR,
  computePoFinancialBreakdown,
  extractPoAttachmentMeta,
  computePoCollectionSummary,
} from '../poListUtils.js';

test('formatFullINR renders full Indian rupee figures without K/L abbreviations', () => {
  assert.equal(formatFullINR(493111), '₹4,93,111.00');
  assert.equal(formatFullINR(541277.35), '₹5,41,277.35');
  assert.equal(formatFullINR(0), '₹0.00');
});

test('computePoFinancialBreakdown reconciles Basic + Tax + Charges/RoundOff = Total cleanly', () => {
  const po1 = {
    subtotal: 5000,
    cgst: 440,
    sgst: 440,
    igst: 0,
    otherCharges: 79,
    shipping: 0,
    discount: 0,
    grandTotal: 5959,
    paidAmount: 0,
    paymentStatus: 'UNPAID',
  };
  const fin = computePoFinancialBreakdown(po1);
  assert.equal(fin.basic, 5000);
  assert.equal(fin.tax, 880);
  assert.equal(fin.charges, 79);
  assert.equal(fin.roundOff, 0);
  assert.equal(fin.total, 5959);
  assert.equal(fin.paid, 0);
  assert.equal(fin.due, 5959);

  // Fallback computation when header subtotal is omitted on item-based PO
  const po2 = {
    cgst: 120,
    sgst: 120,
    grandTotal: 2640,
    paidAmount: 1000,
    items: [{ quantity: 10, unitPrice: 240 }],
  };
  const fin2 = computePoFinancialBreakdown(po2);
  assert.equal(fin2.basic, 2400);
  assert.equal(fin2.tax, 240);
  assert.equal(fin2.total, 2640);
  assert.equal(fin2.due, 1640);
});

test('extractPoAttachmentMeta returns file count and latest uploadedAt timestamp with legacy fallback', () => {
  const poWithTimestamps = {
    referenceNo: 'PO-000037',
    updatedAt: '2026-11-30T10:00:00Z',
    supplierInvoiceFile: JSON.stringify([
      { id: '1', name: 'old.pdf', url: '/uploads/invoices/PO-000037/old.pdf', uploadedAt: '2026-11-28T09:00:00.000Z' },
      { id: '2', name: 'new.pdf', url: '/uploads/invoices/PO-000037/new.pdf', uploadedAt: '2026-12-01T14:30:00.000Z' },
    ]),
    paymentImage: '/uploads/payments/pay-1.jpg',
  };
  const meta1 = extractPoAttachmentMeta(poWithTimestamps);
  assert.equal(meta1.invoiceFileCount, 2);
  assert.equal(meta1.attachmentUpdatedAt, '2026-12-01T14:30:00.000Z');
  assert.equal(meta1.attachmentIsFallback, false);
  assert.equal(meta1.paymentProofCount, 1);

  const poLegacy = {
    referenceNo: 'PO-000010',
    updatedAt: '2026-11-15T11:20:00.000Z',
    supplierInvoiceFile: '/uploads/invoices/legacy.jpg',
  };
  const meta2 = extractPoAttachmentMeta(poLegacy);
  assert.equal(meta2.invoiceFileCount, 1);
  assert.equal(meta2.attachmentUpdatedAt, '2026-11-15T11:20:00.000Z');
  assert.equal(meta2.attachmentIsFallback, true);
});

test('computePoCollectionSummary calculates Due Invoice count, Total Paid, Basic + Tax = Total, and Page-Wise Totals', () => {
  const list = [
    { id: '1', referenceNo: 'PO-1', status: 'APPROVED', subtotal: 1000, cgst: 90, sgst: 90, grandTotal: 1180, paidAmount: 1180, paymentStatus: 'PAID', supplierInvoiceFile: '/uploads/a.pdf', updatedAt: '2026-12-01T00:00:00Z' },
    { id: '2', referenceNo: 'PO-2', status: 'APPROVED', subtotal: 2000, cgst: 180, sgst: 180, grandTotal: 2360, paidAmount: 500, paymentStatus: 'PARTIALLY_PAID' },
    { id: '3', referenceNo: 'PO-3', status: 'PENDING', subtotal: 500, cgst: 0, sgst: 0, grandTotal: 500, paidAmount: 0, paymentStatus: 'UNPAID' },
  ];
  const sum = computePoCollectionSummary(list);
  assert.equal(sum.count, 3);
  assert.equal(sum.basic, 3500);
  assert.equal(sum.tax, 540);
  assert.equal(sum.total, 4040);
  assert.equal(sum.paid, 1680);
  assert.equal(sum.due, 2360);
  assert.equal(sum.paidCount, 1);
  assert.equal(sum.dueCount, 2);
  assert.equal(sum.partialCount, 1);
  assert.equal(sum.unpaidCount, 1);
  assert.equal(sum.pendingDraftCount, 1);
  assert.equal(sum.totalAttachmentFiles, 1);
  assert.equal(sum.posWithAttachment, 1);
});
