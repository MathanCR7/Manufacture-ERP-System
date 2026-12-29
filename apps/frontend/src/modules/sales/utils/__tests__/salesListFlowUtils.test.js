import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isQuotationConvertedToSO,
  isSalesOrderConvertedToInvoice,
  getActiveSalesListOrders,
  computeSalesTabCounts,
  getCustomerOrderId,
  hasConversionHistory,
  canDeleteSalesDocument,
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

  const sampleOrder = {
    id: 'smp-1',
    docNo: 'SMP0001262712',
    type: 'Sample Order',
    isSample: true,
    status: 'Delivered',
    documentChain: [{ id: 'smp-1', docNo: 'SMP0001262712', type: 'Sample Order', isSample: true }],
  };

  const active = getActiveSalesListOrders([
    openQuote,
    convertedQuote,
    convertedSalesOrder,
    invoicedSalesOrder,
    convertedInvoice,
    deliveredButNotInvoicedSO,
    sampleOrder,
  ]);

  assert.deepEqual(
    active.map((o) => o.id),
    ['qt-open', 'so-1', 'inv-2', 'so-3', 'smp-1']
  );

  const counts = computeSalesTabCounts(active);
  assert.deepEqual(counts, {
    all: 5,
    pos: 0,
    invoices: 1,
    salesOrders: 2,
    needProduction: 2,
    quotations: 1,
    sampleOrders: 1,
    portalOrders: 0,
  });
});

test('getCustomerOrderId extracts linked portal order IDs from portalOrderNumber, nested portalOrder, or CP customerRefNo', () => {
  assert.equal(getCustomerOrderId({ portalOrderNumber: 'CPGK2627120002' }), 'CPGK2627120002');
  assert.equal(getCustomerOrderId({ portalOrder: { orderNumber: 'CPGU2627120001' } }), 'CPGU2627120001');
  assert.equal(getCustomerOrderId({ customerRefNo: 'CPGK2627120009' }), 'CPGK2627120009');
  assert.equal(getCustomerOrderId({ customerRefNo: 'PO-12345' }), '');
  assert.equal(getCustomerOrderId(null), '');

  const counts = computeSalesTabCounts([
    { id: '1', type: 'Sales Order', portalOrderNumber: 'CPGK2627120002' },
    { id: '2', type: 'Invoice', portalOrder: { orderNumber: 'CPGU2627120001' } },
    { id: '3', type: 'POS' },
  ]);
  assert.equal(counts.portalOrders, 2);
});

test('hasConversionHistory flags converted Sales Orders and Invoices while keeping standalone docs false', () => {
  assert.equal(hasConversionHistory(openQuote), false);
  assert.equal(hasConversionHistory(deliveredButNotInvoicedSO), false);
  assert.equal(hasConversionHistory(convertedSalesOrder), true);
  assert.equal(hasConversionHistory(convertedInvoice), true);
});

test('canDeleteSalesDocument allows open Quotations and Sales Orders only, never Invoices, POS, or Sample Orders', () => {
  const posBill = { id: 'pos-1', docNo: 'POS001', type: 'POS', status: 'Delivered' };
  const standaloneInvoice = { id: 'inv-1', docNo: 'INV001', type: 'Invoice', status: 'Delivered' };
  const sampleOrderDoc = { id: 'smp-2', docNo: 'SMP002', type: 'Sample Order', isSample: true, status: 'Delivered' };
  const waitingSO = {
    id: 'so-wait',
    docNo: 'SO0004',
    type: 'Sales Order',
    status: 'Waiting for Production',
    documentChain: [{ id: 'so-wait', docNo: 'SO0004', type: 'Sales Order' }],
  };

  assert.equal(canDeleteSalesDocument(openQuote), true);
  assert.equal(canDeleteSalesDocument(convertedSalesOrder), true);
  assert.equal(canDeleteSalesDocument(waitingSO), true);

  // Never allowed for Invoices, POS, or stock-deducted Sample Orders
  assert.equal(canDeleteSalesDocument(convertedInvoice), false);
  assert.equal(canDeleteSalesDocument(standaloneInvoice), false);
  assert.equal(canDeleteSalesDocument(posBill), false);
  assert.equal(canDeleteSalesDocument(sampleOrderDoc), false);

  // Blocked for converted / invoiced / delivered or read-only users
  assert.equal(canDeleteSalesDocument(convertedQuote), false);
  assert.equal(canDeleteSalesDocument(invoicedSalesOrder), false);
  assert.equal(canDeleteSalesDocument(deliveredButNotInvoicedSO), false);
  assert.equal(canDeleteSalesDocument(openQuote, { isReadOnly: true }), false);
  assert.equal(canDeleteSalesDocument(null), false);
});
