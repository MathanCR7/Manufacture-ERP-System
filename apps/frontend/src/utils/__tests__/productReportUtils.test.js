import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCompactInrAxis,
  formatOrderClassificationLabel,
  normalizeProductAuditPayload,
} from '../productReportUtils.js';

test('formatCompactInrAxis formats full and compact rupee ticks consistently', () => {
  assert.equal(formatCompactInrAxis(316046.28, false), '₹3,16,046.28');
  assert.equal(formatCompactInrAxis(316046.28, true), '₹3.2L');
  assert.equal(formatCompactInrAxis(4410, true), '₹4k');
  assert.equal(formatCompactInrAxis(840, true), '₹840');
});

test('formatOrderClassificationLabel maps ERP classification keys cleanly', () => {
  assert.equal(formatOrderClassificationLabel('INVOICE_OUT'), 'Invoice (OUT)');
  assert.equal(formatOrderClassificationLabel('WAITING_SALES_ORDER'), 'Waiting SO');
  assert.equal(formatOrderClassificationLabel('WAITING_QUOTATION'), 'Waiting QT');
  assert.equal(formatOrderClassificationLabel('CONVERTED_OR_INVOICED'), 'Converted');
  assert.equal(formatOrderClassificationLabel(''), '—');
});

test('normalizeProductAuditPayload safely handles empty payloads and preserves exact GST triplets', () => {
  const empty = normalizeProductAuditPayload(null);
  assert.equal(empty.summary.totalProducts, 0);
  assert.equal(empty.products.length, 0);
  assert.equal(empty.charts.lifecycleTaxComparison.length, 0);

  const normalized = normalizeProductAuditPayload({
    snapshotTimestamp: '2026-12-11T09:00:00.000Z',
    periodLabel: 'All Time',
    summary: {
      totalProducts: '213',
      stockedCount: 49,
      zeroStockCount: 164,
      closingStockExclGst: 294759.5,
      closingStockGstAmt: 21286.78,
      closingStockInclGst: 316046.28,
      invoiceOutExclGst: 4200,
      invoiceOutGstAmt: 210,
      invoiceOutWithGst: 4410,
    },
    products: [{ id: 'p-1', code: 'BG101', name: 'VANILLA' }],
  });

  assert.equal(normalized.summary.totalProducts, 213);
  assert.equal(normalized.summary.closingStockExclGst, 294759.5);
  assert.equal(normalized.summary.closingStockGstAmt, 21286.78);
  assert.equal(normalized.summary.closingStockInclGst, 316046.28);
  assert.equal(normalized.summary.invoiceOutWithGst, 4410);
  assert.equal(normalized.products[0].code, 'BG101');
});
