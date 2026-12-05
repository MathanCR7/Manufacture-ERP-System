import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isQuotationConvertedToSO,
  isSalesOrderConvertedToInvoice,
  getActiveSalesListOrders,
  computeSalesTabCounts,
  hasConversionHistory,
} from '../salesListFlowUtils.js';

const openQuote = {
  id: 'qt-open',
  docNo: 'QT0002262711',
  type: 'Quotation',
  status: 'Quotation',
  documentChain: [{ id: 'qt-open', docNo: 'QT0002262711', type: 'Quotation' }],
};

const convertedQuote = {
  id: 'qt-1',
  docNo: 'QT0001262710',
  type: 'Quotation',
  status: 'Converted',
  isConvertedQuote: true,
  convertedToOrder: { id: 'so-1', docNo: 'SO0001262712', type: 'Sales Order' },
  documentChain: [
    { id: 'qt-1', docNo: 'QT0001262710', type: 'Quotation' },
    { id: 'so-1', docNo: 'SO0001262712', type: 'Sales Order' },
  ],
};

const convertedSalesOrder = {
  id: 'so-1',
  docNo: 'SO0001262712',
  type: 'Sales Order',
  status: 'Confirmed',
  sourceOrderId: 'qt-1',
  documentChain: [
    { id: 'qt-1', docNo: 'QT0001262710', type: 'Quotation' },
    { id: 'so-1', docNo: 'SO0001262712', type: 'Sales Order' },
  ],
};

const invoicedSalesOrder = {
  id: 'so-2',
  docNo: 'SO0002262712',
  type: 'Sales Order',
  status: 'Delivered',
  sourceOrderId: 'qt-2',
  isInvoicedOrder: true,
  invoicedToOrder: { id: 'inv-2', docNo: 'INV0001262712', type: 'Invoice' },
  childOrders: [{ id: 'inv-2', docNo: 'INV0001262712', type: 'Invoice' }],
  documentChain: [
    { id: 'qt-2', docNo: 'QT0002262710', type: 'Quotation' },
    { id: 'so-2', docNo: 'SO0002262712', type: 'Sales Order' },
    { id: 'inv-2', docNo: 'INV0001262712', type: 'Invoice' },
  ],
};

const convertedInvoice = {
  id: 'inv-2',
  docNo: 'INV0001262712',
  type: 'Invoice',
  status: 'Delivered',
  sourceOrderId: 'so-2',
  documentChain: [
    { id: 'qt-2', docNo: 'QT0002262710', type: 'Quotation' },
    { id: 'so-2', docNo: 'SO0002262712', type: 'Sales Order' },
    { id: 'inv-2', docNo: 'INV0001262712', type: 'Invoice' },
  ],
};

const deliveredButNotInvoicedSO = {
  id: 'so-3',
  docNo: 'SO0003262712',
  type: 'Sales Order',
  status: 'Delivered',
  documentChain: [{ id: 'so-3', docNo: 'SO0003262712', type: 'Sales Order' }],
};

test('converted Quotations and invoiced Sales Orders are suppressed so only the downstream active stage appears', () => {
  assert.equal(isQuotationConvertedToSO(openQuote), false);
  assert.equal(isQuotationConvertedToSO(convertedQuote), true);
  assert.equal(isSalesOrderConvertedToInvoice(convertedSalesOrder), false);
  assert.equal(isSalesOrderConvertedToInvoice(invoicedSalesOrder), true);
  assert.equal(isSalesOrderConvertedToInvoice(deliveredButNotInvoicedSO), false);

  const active = getActiveSalesListOrders([
    openQuote,
    convertedQuote,
    convertedSalesOrder,
    invoicedSalesOrder,
    convertedInvoice,
    deliveredButNotInvoicedSO,
  ]);

  assert.deepEqual(
    active.map((o) => o.id),
    ['qt-open', 'so-1', 'inv-2', 'so-3']
  );

  const counts = computeSalesTabCounts(active);
  assert.deepEqual(counts, {
    all: 4,
    pos: 0,
    invoices: 1,
    salesOrders: 2,
    needProduction: 2,
    quotations: 1,
  });
});

test('hasConversionHistory flags converted Sales Orders and Invoices while keeping standalone docs false', () => {
  assert.equal(hasConversionHistory(openQuote), false);
  assert.equal(hasConversionHistory(deliveredButNotInvoicedSO), false);
  assert.equal(hasConversionHistory(convertedSalesOrder), true);
  assert.equal(hasConversionHistory(convertedInvoice), true);
});
