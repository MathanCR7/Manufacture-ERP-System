import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSalesDocClassification,
  normalizeSalesReportsPayload,
} from '../salesReportsUtils.js';

test('formatSalesDocClassification formats every lifecycle stage cleanly', () => {
  assert.equal(formatSalesDocClassification('INVOICE'), 'Tax Invoice');
  assert.equal(formatSalesDocClassification('POS'), 'Retail POS');
  assert.equal(formatSalesDocClassification('WAITING_SALES_ORDER'), 'Active Sales Order');
  assert.equal(formatSalesDocClassification('INVOICED_SO'), 'Invoiced SO');
  assert.equal(formatSalesDocClassification('WAITING_QUOTATION'), 'Open Quotation');
  assert.equal(formatSalesDocClassification('CONVERTED_QT'), 'Converted QT');
  assert.equal(formatSalesDocClassification('SAMPLE_ORDER'), 'Free Sample');
  assert.equal(formatSalesDocClassification('CANCELLED'), 'Cancelled');
  assert.equal(formatSalesDocClassification('DELETED'), 'Deleted');
});

test('normalizeSalesReportsPayload provides safe zeroed defaults and preserves sample & cost metrics', () => {
  const empty = normalizeSalesReportsPayload(null);
  assert.equal(empty.periodLabel, 'All Time');
  assert.equal(empty.summary.invoicesAndPos.withGst, 0);
  assert.equal(empty.summary.sampleOrders.costWithTax, 0);
  assert.deepEqual(empty.documents, []);

  const hydrated = normalizeSalesReportsPayload({
    periodLabel: 'This Month',
    summary: {
      totalDocsCount: 12,
      invoicesAndPos: {
        count: 5,
        exclGst: 15000,
        gstAmt: 750,
        withGst: 15750,
        costExclTax: 8200,
        costTaxAmt: 410,
        costWithTax: 8610,
        profitAmount: 6390,
        marginPct: 42.6,
      },
      sampleOrders: {
        count: 2,
        qty: 40,
        costExclTax: 380,
        costTaxAmt: 20,
        costWithTax: 400,
        notionalExclGst: 900,
        notionalWithGst: 945,
      },
    },
    documents: [{ id: '1', docNo: 'INV001' }],
    sampleOrdersDetail: [{ id: 's1', docNo: 'SMP001' }],
  });

  assert.equal(hydrated.periodLabel, 'This Month');
  assert.equal(hydrated.summary.totalDocsCount, 12);
  assert.equal(hydrated.summary.invoicesAndPos.costExclTax, 8200);
  assert.equal(hydrated.summary.invoicesAndPos.costTaxAmt, 410);
  assert.equal(hydrated.summary.invoicesAndPos.costWithTax, 8610);
  assert.equal(hydrated.summary.sampleOrders.count, 2);
  assert.equal(hydrated.summary.sampleOrders.costWithTax, 400);
  assert.equal(hydrated.summary.sampleOrders.notionalWithGst, 945);
  assert.equal(hydrated.documents.length, 1);
  assert.equal(hydrated.sampleOrdersDetail.length, 1);
});
