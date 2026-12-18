import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrevStockOutMap,
  evaluateSalesOrderLinesStock,
  isStockOutDocumentEdit,
} from '../invoiceEditStockUtils.js';

const prodMap = new Map([
  ['p-k103', { id: 'p-k103', code: 'K103', name: 'Kesar Malai', currentStock: 2, totalReserved: 0 }],
  ['p-k101', { id: 'p-k101', code: 'K101', name: 'DESI MALAI', currentStock: 854, totalReserved: 0 }],
]);

const invOrderData = {
  id: '86b18660-c947-4ff0-a4de-ad261909fa22',
  type: 'Invoice',
  orderMode: 'INVOICE',
  status: 'Delivered',
  isSample: false,
  items: [
    { productId: 'p-k103', itemType: 'PRODUCT', isStockItem: true, quantity: 124 },
    { productId: 'p-k101', itemType: 'PRODUCT', isStockItem: true, quantity: 76 },
  ],
};

test('isStockOutDocumentEdit and buildPrevStockOutMap identify active stock-out edits accurately', () => {
  assert.equal(isStockOutDocumentEdit('inv-1', invOrderData), true);
  assert.equal(isStockOutDocumentEdit(null, invOrderData), false);
  assert.equal(isStockOutDocumentEdit('inv-1', { ...invOrderData, status: 'Cancelled' }), false);
  assert.equal(isStockOutDocumentEdit('so-1', { id: 'so-1', type: 'Sales Order', orderMode: 'STANDARD', status: 'Ready to Invoice' }), false);

  const prevMap = buildPrevStockOutMap(invOrderData);
  assert.equal(prevMap.get('PROD:p-k103'), 124);
  assert.equal(prevMap.get('PROD:p-k101'), 76);
});

test('editing an already stock-out Invoice without changing qty (e.g. Date edit) never blocks even when warehouse stock is low or 0', () => {
  const result = evaluateSalesOrderLinesStock({
    lines: [
      { id: '1', productId: 'p-k103', itemType: 'PRODUCT', quantity: 124, unitPrice: 22, discountPercent: 0 },
      { id: '2', productId: 'p-k101', itemType: 'PRODUCT', quantity: 76, unitPrice: 20, discountPercent: 0 },
    ],
    productMap: prodMap,
    orderMode: 'INVOICE',
    isSampleMode: false,
    editOrderId: invOrderData.id,
    loadedOrderData: invOrderData,
  });

  assert.equal(result[0].isSufficient, true);
  assert.equal(result[0].shortfallQty, 0);
  assert.equal(result[0].additionalQty, 0);
  assert.equal(result[0].inStock, 2);
  assert.equal(result[0].remainingStock, 2);
  assert.equal(result[1].isSufficient, true);
  assert.equal(result[1].remainingStock, 854);
});

test('reducing qty on edited Invoice restores remainingStock and passes without deficit even if currentStock is 0', () => {
  const zeroProdMap = new Map([
    ['p-k103', { id: 'p-k103', code: 'K103', currentStock: 0, totalReserved: 0 }],
    ['p-k101', { id: 'p-k101', code: 'K101', currentStock: 854, totalReserved: 0 }],
  ]);

  const result = evaluateSalesOrderLinesStock({
    lines: [
      { id: '1', productId: 'p-k103', itemType: 'PRODUCT', quantity: 100, unitPrice: 22, discountPercent: 0 },
      { id: '2', productId: 'p-k101', itemType: 'PRODUCT', quantity: 76, unitPrice: 20, discountPercent: 0 },
    ],
    productMap: zeroProdMap,
    orderMode: 'INVOICE',
    editOrderId: invOrderData.id,
    loadedOrderData: invOrderData,
  });

  assert.equal(result[0].isSufficient, true);
  assert.equal(result[0].shortfallQty, 0);
  assert.equal(result[0].remainingStock, 24);
});

test('increasing qty on edited Invoice checks only additional qty against freeStock', () => {
  const okIncrease = evaluateSalesOrderLinesStock({
    lines: [
      { id: '1', productId: 'p-k103', itemType: 'PRODUCT', quantity: 126, unitPrice: 22 },
    ],
    productMap: prodMap,
    orderMode: 'INVOICE',
    editOrderId: invOrderData.id,
    loadedOrderData: invOrderData,
  });
  assert.equal(okIncrease[0].isSufficient, true);
  assert.equal(okIncrease[0].additionalQty, 2);
  assert.equal(okIncrease[0].shortfallQty, 0);
  assert.equal(okIncrease[0].remainingStock, 0);

  const overIncrease = evaluateSalesOrderLinesStock({
    lines: [
      { id: '1', productId: 'p-k103', itemType: 'PRODUCT', quantity: 130, unitPrice: 22 },
    ],
    productMap: prodMap,
    orderMode: 'INVOICE',
    editOrderId: invOrderData.id,
    loadedOrderData: invOrderData,
  });
  assert.equal(overIncrease[0].isSufficient, false);
  assert.equal(overIncrease[0].additionalQty, 6);
  assert.equal(overIncrease[0].shortfallQty, 4);
  assert.equal(overIncrease[0].effectiveAvailable, 126);
});

test('splitting same product across two rows on edited Invoice does not double-count prevOut or freeStock', () => {
  const splitRows = evaluateSalesOrderLinesStock({
    lines: [
      { id: '1', productId: 'p-k103', itemType: 'PRODUCT', quantity: 124, unitPrice: 22 },
      { id: '2', productId: 'p-k103', itemType: 'PRODUCT', quantity: 5, unitPrice: 22 },
    ],
    productMap: prodMap,
    orderMode: 'INVOICE',
    editOrderId: invOrderData.id,
    loadedOrderData: invOrderData,
  });
  assert.equal(splitRows[0].isSufficient, true);
  assert.equal(splitRows[1].isSufficient, false);
  assert.equal(splitRows[1].additionalQty, 5);
  assert.equal(splitRows[1].shortfallQty, 3);
});

test('new Invoice (non-edit) continues to check full quantity against warehouse available stock', () => {
  const newInv = evaluateSalesOrderLinesStock({
    lines: [
      { id: '1', productId: 'p-k103', itemType: 'PRODUCT', quantity: 124, unitPrice: 22 },
    ],
    productMap: prodMap,
    orderMode: 'INVOICE',
    editOrderId: null,
    loadedOrderData: null,
  });
  assert.equal(newInv[0].isSufficient, false);
  assert.equal(newInv[0].shortfallQty, 122);
});
