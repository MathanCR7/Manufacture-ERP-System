import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSalesOrderTaxBreakdown,
  computeSalesPageTotals,
  isSampleSalesOrder,
} from '../salesListTotals.js';

test('isSampleSalesOrder identifies Sample Orders across type, orderMode, and isSample flag', () => {
  assert.equal(isSampleSalesOrder({ type: 'Sample Order' }), true);
  assert.equal(isSampleSalesOrder({ type: 'Sales Order', orderMode: 'SAMPLE' }), true);
  assert.equal(isSampleSalesOrder({ type: 'Invoice', isSample: true }), true);
  assert.equal(isSampleSalesOrder({ type: 'Invoice', isSample: false }), false);
  assert.equal(isSampleSalesOrder(null), false);
});

test('computeSalesOrderTaxBreakdown computes Without GST, GST Amount, Paid and Due accurately', () => {
  // Intra-state Tax Invoice (PAID in full)
  const invPaid = computeSalesOrderTaxBreakdown({
    type: 'Invoice',
    totalSubtotal: 1000,
    cgst: 90,
    sgst: 90,
    igst: 0,
    grandTotal: 1180,
    paymentStatus: 'PAID',
    amountPaid: 1180,
  });
  assert.deepEqual(invPaid, {
    isSample: false,
    withoutGst: 1000,
    gstAmount: 180,
    taxTypeLabel: 'CGST+SGST',
    grandTotal: 1180,
    paidAmount: 1180,
    dueAmount: 0,
    hasDue: false,
  });

  // Inter-state Sales Order with PARTIAL payment and freight included in grandTotal
  const soPartial = computeSalesOrderTaxBreakdown({
    type: 'Sales Order',
    totalSubtotal: 2000,
    igst: 396,
    grandTotal: 2596,
    paymentStatus: 'PARTIAL',
    amountPaid: 1000,
  });
  assert.equal(soPartial.withoutGst, 2200);
  assert.equal(soPartial.gstAmount, 396);
  assert.equal(soPartial.taxTypeLabel, 'IGST');
  assert.equal(soPartial.grandTotal, 2596);
  assert.equal(soPartial.paidAmount, 1000);
  assert.equal(soPartial.dueAmount, 1596);
  assert.equal(soPartial.hasDue, true);

  // POS bill with paymentStatus PAID and omitted amountPaid defaults to full paid
  const posBill = computeSalesOrderTaxBreakdown({
    type: 'POS',
    grandTotal: 350,
    cgst: 0,
    sgst: 0,
    paymentStatus: 'PAID',
  });
  assert.equal(posBill.withoutGst, 350);
  assert.equal(posBill.gstAmount, 0);
  assert.equal(posBill.taxTypeLabel, 'No GST');
  assert.equal(posBill.paidAmount, 350);
  assert.equal(posBill.dueAmount, 0);

  // Sample Order zeros out all monetary & tax amounts
  const sampleRow = computeSalesOrderTaxBreakdown({
    type: 'Sample Order',
    orderMode: 'SAMPLE',
    grandTotal: 500,
    cgst: 25,
    sgst: 25,
  });
  assert.deepEqual(sampleRow, {
    isSample: true,
    withoutGst: 0,
    gstAmount: 0,
    taxTypeLabel: '—',
    grandTotal: 0,
    paidAmount: 0,
    dueAmount: 0,
    hasDue: false,
  });
});

test('computeSalesPageTotals sums visible rows accurately including mixed GST, partial due, and sample orders', () => {
  const summary = computeSalesPageTotals([
    {
      type: 'Invoice',
      cgst: 90,
      sgst: 90,
      grandTotal: 1180,
      paymentStatus: 'PAID',
      amountPaid: 1180,
    },
    {
      type: 'Sales Order',
      igst: 396,
      grandTotal: 2596,
      paymentStatus: 'PARTIAL',
      amountPaid: 1000,
    },
    {
      type: 'Quotation',
      cgst: 25,
      sgst: 25,
      grandTotal: 1050,
      paymentStatus: 'PENDING',
      amountPaid: 0,
    },
    {
      type: 'Sample Order',
      orderMode: 'SAMPLE',
      grandTotal: 999,
      cgst: 50,
    },
  ]);

  assert.deepEqual(summary, {
    count: 4,
    sampleCount: 1,
    withoutGst: 4200,
    gstAmount: 626,
    grandTotal: 4826,
    paidAmount: 2180,
    dueAmount: 2646,
    dueCount: 2,
  });
});
