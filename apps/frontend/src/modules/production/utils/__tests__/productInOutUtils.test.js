import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProductInOutMatrix,
  buildCategoryFilterOptions,
  buildSubcategoryFilterOptions,
  filterAndSortProductInOutRows,
  filterAndSortProductTransactions,
} from '../productInOutUtils.js';
import { fuzzyFilterAndSort } from '../../../../utils/fuzzySearch.js';

const sampleProducts = [
  {
    id: 'p1',
    code: 'BG101',
    name: 'VANILLA',
    category: 'Gallon',
    subcategory: 'Classic Cream Gallon',
    uom: 'Ltr',
    currentStock: 77,
    waitingQty: 25,
    availableStock: 52,
    shortfallQty: 0,
    periodInQty: 82,
    periodOutQty: 5,
    salePrice: 350,
    valuation: 26950,
    status: 'OK',
    waitingOrders: [
      { orderId: 'qt1', docNo: 'QT0002262711', orderType: 'Quotation', stageBadge: 'QT', qty: 20, partyName: 'Pasupathi' },
      { orderId: 'so1', docNo: 'SO0003262711', orderType: 'Sales Order', stageBadge: 'SO', qty: 5, partyName: 'BLU GROVES' },
    ],
    transactions: [],
  },
  {
    id: 'p2',
    code: 'K106',
    name: 'CHOCOLATE',
    category: 'Kulfi',
    subcategory: 'Regular',
    uom: 'pcs',
    currentStock: 42,
    waitingQty: 0,
    availableStock: 42,
    shortfallQty: 0,
    periodInQty: 42,
    periodOutQty: 0,
    salePrice: 30,
    valuation: 1260,
    status: 'Low',
    waitingOrders: [],
    transactions: [],
  },
];

const sampleTx = [
  {
    id: 't1',
    productId: 'p1',
    productCode: 'BG101',
    productName: 'VANILLA',
    category: 'Gallon',
    subcategory: 'Classic Cream Gallon',
    flow: 'IN',
    stageBadge: 'PROD',
    docNo: 'MP-0001',
    quantity: 82,
    amount: 28700,
    date: '2026-08-23T10:00:00.000Z',
    partyName: 'Batch MP-0001',
  },
  {
    id: 't2',
    productId: 'p1',
    productCode: 'BG101',
    productName: 'VANILLA',
    category: 'Gallon',
    subcategory: 'Classic Cream Gallon',
    flow: 'OUT',
    stageBadge: 'INV',
    orderId: 'inv1',
    docNo: 'INV0001262712',
    quantity: 5,
    amount: 1750,
    date: '2026-12-05T10:00:00.000Z',
    partyName: 'BOOPATHI',
  },
  {
    id: 't3',
    productId: 'p1',
    productCode: 'BG101',
    productName: 'VANILLA',
    category: 'Gallon',
    subcategory: 'Classic Cream Gallon',
    flow: 'WAITING_LIST',
    stageBadge: 'QT',
    orderId: 'qt1',
    orderType: 'Quotation',
    orderStatus: 'Quotation',
    docNo: 'QT0002262711',
    quantity: 20,
    amount: 7400,
    date: '2026-11-18T10:00:00.000Z',
    partyName: 'Pasupathi',
  },
];

test('buildProductInOutMatrix places IN (Green), Invoice OUT (Red), and Waiting List (Yellow) into chronological date cells', () => {
  const { matrixDates, matrixData } = buildProductInOutMatrix(sampleTx, ['p1'], 'ALL');
  assert.deepEqual(matrixDates, ['23-08-2026', '18-11-2026', '05-12-2026']);

  const prodCell = matrixData.p1['23-08-2026'];
  assert.equal(prodCell.inQty, 82);
  assert.equal(prodCell.outQty, 0);
  assert.equal(prodCell.waitingQty, 0);

  const waitCell = matrixData.p1['18-11-2026'];
  assert.equal(waitCell.waitingQty, 20);
  assert.equal(waitCell.outQty, 0);
  assert.equal(waitCell.waitingDocs[0].stageBadge, 'QT');
  assert.equal(waitCell.waitingDocs[0].docNo, 'QT0002262711');

  const invCell = matrixData.p1['05-12-2026'];
  assert.equal(invCell.outQty, 5);
  assert.equal(invCell.waitingQty, 0);
  assert.equal(invCell.invoiceDocs[0].docNo, 'INV0001262712');
});

test('filterAndSortProductInOutRows supports WAITING_LIST, OUT_ONLY (Invoices), and fuzzy search by docNo', () => {
  const waitingOnly = filterAndSortProductInOutRows(sampleProducts, { movementFilter: 'WAITING_LIST' });
  assert.deepEqual(waitingOnly.map((p) => p.code), ['BG101']);

  const outOnly = filterAndSortProductInOutRows(sampleProducts, { movementFilter: 'OUT_ONLY' });
  assert.deepEqual(outOnly.map((p) => p.code), ['BG101']);

  const bySoFuzzy = filterAndSortProductInOutRows(sampleProducts, { searchTerm: 'SO0003262711' });
  assert.deepEqual(bySoFuzzy.map((p) => p.code), ['BG101']);

  const byNameTypo = filterAndSortProductInOutRows(sampleProducts, { searchTerm: 'choclate' });
  assert.deepEqual(byNameTypo.map((p) => p.code), ['K106']);
});

test('filterAndSortProductTransactions filters stream strictly by flow status', () => {
  assert.equal(filterAndSortProductTransactions(sampleTx, { movementFilter: 'OUT_ONLY' }).length, 1);
  assert.equal(filterAndSortProductTransactions(sampleTx, { movementFilter: 'WAITING_LIST' }).length, 1);
  assert.equal(filterAndSortProductTransactions(sampleTx, { movementFilter: 'IN_ONLY' }).length, 1);
});

test('buildCategoryFilterOptions and buildSubcategoryFilterOptions support fuzzy dropdown search', () => {
  const catOptions = buildCategoryFilterOptions(sampleProducts);
  assert.equal(catOptions[0].value, 'ALL');
  assert.equal(catOptions[0].label, 'All Categories (2)');
  assert.deepEqual(
    catOptions.slice(1).map((o) => o.value),
    ['Gallon', 'Kulfi']
  );

  // Fuzzy match on category option (with typo / partial string) just like SearchSelect does
  const fuzzyCat = fuzzyFilterAndSort(catOptions, 'glon', (opt) => [opt.label, opt.subLabel, opt.value]);
  assert.deepEqual(fuzzyCat.map((o) => o.value), ['Gallon']);

  const allSubOptions = buildSubcategoryFilterOptions(sampleProducts, 'ALL');
  assert.equal(allSubOptions[0].value, 'ALL');
  assert.equal(allSubOptions[0].label, 'All Subcategories (2)');

  const gallonSubOptions = buildSubcategoryFilterOptions(sampleProducts, 'Gallon');
  assert.deepEqual(
    gallonSubOptions.map((o) => o.value),
    ['ALL', 'Classic Cream Gallon']
  );

  const fuzzySub = fuzzyFilterAndSort(allSubOptions, 'clsc crm', (opt) => [opt.label, opt.subLabel, opt.value]);
  assert.deepEqual(fuzzySub.map((o) => o.value), ['Classic Cream Gallon']);
});

test('filterAndSortProductInOutRows filters DEVIATION mismatches cleanly', () => {
  const rows = [
    { ...sampleProducts[0], hasStockDeviation: false, hasMovementDeviation: false, stockDeviation: 0 },
    { ...sampleProducts[1], hasStockDeviation: true, hasMovementDeviation: false, stockDeviation: 102 },
  ];
  const mismatches = filterAndSortProductInOutRows(rows, { movementFilter: 'DEVIATION', sortBy: 'deviation_desc' });
  assert.deepEqual(mismatches.map((r) => r.code), ['K106']);
});
