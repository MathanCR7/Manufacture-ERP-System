import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fuzzyMatch,
  scoreFuzzyMatch,
  fuzzyFilterAndSort,
  getMaterialSearchableTargets,
  getTransactionSearchableTargets,
} from '../fuzzySearch.js';
import {
  scoreFuzzyMatch as smartScoreFuzzyMatch,
  filterAndRankFuzzy as smartFilterAndRankFuzzy,
} from '../smartFuzzyMatch.js';

const sampleMaterials = [
  {
    id: 'rm-1',
    code: 'RM-00001',
    name: 'MILK RAW',
    category: 'Pre Mix Ingredients',
    uom: 'liter',
    poReferenceNo: 'PO-2026-001',
    lastIn: { ref: 'GRN-001', party: 'Dairy Farm Supplies' },
    lastOut: { ref: 'PROD-2026-012', party: 'CHOCOLATE ICE CREAM 500ML' },
    inProgressBatches: [
      {
        productionNo: 'PROD-2026-099',
        referenceNo: 'PROD-2026-099',
        batchNo: 'B-2026-099',
        productName: 'Belgian Chocolate Cone',
      },
    ],
    transactions: [
      {
        type: 'PROD_USAGE',
        flow: 'OUT',
        referenceNo: 'PROD-2026-012',
        productionNo: 'PROD-2026-012',
        batchNumber: 'LOT-MILK-01',
        partyName: 'Production: CHOCOLATE ICE CREAM',
        notes: 'Production Date: 12-08-2026 | Product: CHOCOLATE ICE CREAM',
        compositeComment:
          'Production No: PROD-2026-012 | Taken From RM Lot: LOT-MILK-01 | Product: CHOCOLATE ICE CREAM | Status: Completed',
      },
    ],
  },
  {
    id: 'rm-2',
    code: 'RM-00002',
    name: 'SUGAR WHITE',
    category: 'Pre Mix Ingredients',
    uom: 'kg',
    lastOut: { ref: 'PROD-2026-012', party: 'DARK CHOCOLATE TUB' },
    transactions: [
      {
        type: 'PROD_WIP',
        flow: 'IN_PROGRESS',
        referenceNo: 'PROD-2026-099',
        productionNo: 'PROD-2026-099',
        batchNumber: 'LOT-SUGAR-02',
        partyName: 'In Progress: Chocolate Base Mix',
        compositeComment: 'Product: Chocolate Base Mix | Qty: 10 kg',
      },
    ],
  },
  {
    id: 'rm-65',
    code: 'RM-00065',
    name: 'BELGIAN CHOCOLATE ESSENCE',
    category: 'Essence',
    uom: 'ML',
    lastIn: { ref: '#OS-001089', party: 'Aroma Flavours' },
    transactions: [
      {
        type: 'GRN',
        flow: 'IN',
        referenceNo: '#OS-001089',
        poReferenceNo: 'PO-2026-044',
        grnNumber: 'GRN-044',
        supplierInvoiceNo: 'INV-9988',
        batchNumber: 'BATCH-ESS-65',
        partyName: 'Vendor: Aroma Flavours',
        supplierName: 'Aroma Flavours',
      },
    ],
  },
  {
    id: 'rm-78',
    code: 'RM-00078',
    name: 'CHOCOLATE DARK COVER',
    category: 'COCO / Chips',
    uom: 'kg',
    lastIn: { ref: '#99517', party: 'Cocoa Vendor' },
    transactions: [
      {
        type: 'GRN',
        flow: 'IN',
        referenceNo: '#99517',
        poReferenceNo: 'PO-2026-078',
        grnNumber: 'GRN-078',
        supplierInvoiceNo: '99517',
        batchNumber: 'BATCH-CHOCO-78',
        partyName: 'Vendor: Cocoa Vendor',
        supplierName: 'Cocoa Vendor',
      },
    ],
  },
  {
    id: 'rm-79',
    code: 'RM-00079',
    name: 'DARK CHOCO CHIP',
    category: 'COCO / Chips',
    uom: 'kg',
  },
  {
    id: 'rm-80',
    code: 'RM-00080',
    name: 'CHOCOLATE CHIP',
    category: 'COCO / Chips',
    uom: 'kg',
  },
];

test('searching "chocolate" excludes MILK RAW and SUGAR WHITE consumed in chocolate batches', () => {
  const matchedCodes = sampleMaterials
    .filter((item) => fuzzyMatch(getMaterialSearchableTargets(item), 'chocolate'))
    .map((item) => item.code);

  assert.deepEqual(matchedCodes, ['RM-00065', 'RM-00078', 'RM-00080']);
  assert.equal(matchedCodes.includes('RM-00001'), false);
  assert.equal(matchedCodes.includes('RM-00002'), false);
});

test('searching "choco" matches all chocolate and choco raw materials without leaking MILK RAW', () => {
  const matchedCodes = sampleMaterials
    .filter((item) => fuzzyMatch(getMaterialSearchableTargets(item), 'choco'))
    .map((item) => item.code);

  assert.deepEqual(matchedCodes, ['RM-00065', 'RM-00078', 'RM-00079', 'RM-00080']);
});

test('material search still matches RM code, PO/GRN/Invoice numbers, RM lot/batch, Production No., and Vendor name', () => {
  const byCompactCode = sampleMaterials.filter((m) => fuzzyMatch(getMaterialSearchableTargets(m), 'rm78'));
  assert.deepEqual(byCompactCode.map((m) => m.code), ['RM-00078']);

  const byPoRef = sampleMaterials.filter((m) => fuzzyMatch(getMaterialSearchableTargets(m), '99517'));
  assert.deepEqual(byPoRef.map((m) => m.code), ['RM-00078']);

  const byVendor = sampleMaterials.filter((m) => fuzzyMatch(getMaterialSearchableTargets(m), 'aroma flavours'));
  assert.deepEqual(byVendor.map((m) => m.code), ['RM-00065']);

  const byRmLot = sampleMaterials.filter((m) => fuzzyMatch(getMaterialSearchableTargets(m), 'BATCH-CHOCO-78'));
  assert.deepEqual(byRmLot.map((m) => m.code), ['RM-00078']);

  const byProdNo = sampleMaterials.filter((m) => fuzzyMatch(getMaterialSearchableTargets(m), 'PROD-2026-012'));
  assert.deepEqual(byProdNo.map((m) => m.code), ['RM-00001', 'RM-00002']);

  const byRmName = sampleMaterials.filter((m) => fuzzyMatch(getMaterialSearchableTargets(m), 'milk raw'));
  assert.deepEqual(byRmName.map((m) => m.code), ['RM-00001']);
});

test('Detailed Transaction Stream excludes MILK RAW production comments when searching "chocolate" while matching Chocolate RM rows', () => {
  const milkProdTx = {
    type: 'PROD_USAGE',
    flow: 'OUT',
    rawMaterialCode: 'RM-00001',
    rawMaterialName: 'MILK RAW',
    category: 'Pre Mix Ingredients',
    uom: 'liter',
    referenceNo: 'PROD-2026-012',
    productionNo: 'PROD-2026-012',
    batchNumber: 'LOT-MILK-01',
    partyName: 'Production: CHOCOLATE ICE CREAM',
    notes: 'Product: CHOCOLATE ICE CREAM',
    compositeComment: 'Production No: PROD-2026-012 | Product: CHOCOLATE ICE CREAM',
  };

  const chocoGrnTx = {
    type: 'GRN',
    flow: 'IN',
    rawMaterialCode: 'RM-00078',
    rawMaterialName: 'CHOCOLATE DARK COVER',
    category: 'COCO / Chips',
    uom: 'kg',
    referenceNo: 'GRN-078',
    poReferenceNo: 'PO-2026-078',
    supplierInvoiceNo: '99517',
    batchNumber: 'BATCH-CHOCO-78',
    partyName: 'Vendor: Cocoa Vendor',
    supplierName: 'Cocoa Vendor',
  };

  assert.equal(fuzzyMatch(getTransactionSearchableTargets(milkProdTx), 'chocolate'), false);
  assert.equal(fuzzyMatch(getTransactionSearchableTargets(milkProdTx), 'PROD-2026-012'), true);
  assert.equal(fuzzyMatch(getTransactionSearchableTargets(chocoGrnTx), 'chocolate'), true);
  assert.equal(fuzzyMatch(getTransactionSearchableTargets(chocoGrnTx), '99517'), true);
});

test('fuzzyMatch, scoreFuzzyMatch, and fuzzyFilterAndSort handle typos, space-less terms, zero-collapsed codes, and ranking', () => {
  // Typo tolerance & partial-word misspelled prefixes
  assert.equal(fuzzyMatch(['BELGIAN CHOCOLATE ESSENCE', 'RM-00065'], 'chcolte'), true);
  assert.equal(fuzzyMatch(['BELGIAN CHOCOLATE ESSENCE', 'RM-00065'], 'belgan'), true);
  assert.equal(fuzzyMatch(['SUGAR WHITE', 'RM-00002'], 'sugr whte'), true);

  // Zero-collapsed codes & missing delimiters
  assert.equal(fuzzyMatch(['RM-00078', 'CHOCOLATE DARK COVER'], 'rm78'), true);
  assert.equal(fuzzyMatch(['RM-00078', 'CHOCOLATE DARK COVER'], 'rm0078'), true);
  assert.equal(fuzzyMatch(['PO-2026-001', 'Dairy Farm Supplies'], 'po2026001'), true);

  // Score ranking puts exact/prefix matches ahead of fuzzy matches
  const docs = [
    { id: 1, name: 'Choco Drizzle Sauce' },
    { id: 2, name: 'Chocolate Dark Cover' },
    { id: 3, name: 'Chocolate' },
    { id: 4, name: 'Milk Raw' },
  ];
  const ranked = fuzzyFilterAndSort(docs, 'chocolate', (d) => [d.name]);
  assert.equal(ranked[0].id, 3);
  assert.equal(ranked[1].id, 2);
  assert.equal(ranked.some((d) => d.id === 4), false);

  const exactRes = scoreFuzzyMatch(['Chocolate', 'RM-00080'], 'chocolate');
  const typoRes = scoreFuzzyMatch(['Chocolate', 'RM-00080'], 'choclte');
  const missRes = scoreFuzzyMatch(['Milk Raw', 'RM-00001'], 'choclte');
  assert.equal(exactRes.matched, true);
  assert.equal(typoRes.matched, true);
  assert.ok(exactRes.score > typoRes.score);
  assert.equal(missRes.matched, false);
  assert.equal(missRes.score, 0);
});

test('fuzzy logic applies only to letters: strict numeric codes (p187), letter-fuzzy + digit-strict (ps81 -> p1781), and pure text fuzzy', () => {
  const catalog = [
    { code: 'P107', name: 'Semiya Rose Milk', category: 'Popsicle' },
    { code: 'P117', name: 'Blueberry', category: 'Popsicle' },
    { code: 'K117', name: 'Kulfi Blueberry', category: 'Kulfi' },
    { code: 'P127', name: 'Kiwi', category: 'Popsicle' },
    { code: 'P157', name: 'Brownie Choco', category: 'Popsicle' },
    { code: 'P186', name: 'Vanilla Special', category: 'Popsicle' },
    { code: 'P187', name: 'Special Biscoff', category: 'Popsicle' },
    { code: 'P-0187', name: 'Popsicle Promo', category: 'Popsicle' },
    { code: 'P1781', name: 'Classic Treat', category: 'Popsicle' },
    { code: 'P1782', name: 'Other Treat', category: 'Popsicle' },
    { code: 'K1781', name: 'Kulfi Treat', category: 'Kulfi' },
    { code: 'P11', name: '7Up Mint', category: 'Soda' },
    { code: 'RM-00078', name: 'Chocolate Dark Cover', category: 'Raw Material' },
  ];

  const matchCodes = (query) =>
    fuzzyFilterAndSort(catalog, query, (item) => [item.code, item.name, item.category]).map((item) => item.code);

  // p187 must match ONLY exact 187 items (no digit edit distance onto 107/117/127/157/186)
  assert.deepEqual(matchCodes('p187'), ['P187', 'P-0187']);
  assert.deepEqual(matchCodes('187'), ['P187', 'P-0187']);

  // ps81 must match P1781 (81 exact + 'ps' letter-fuzzy onto 'p') while rejecting 1782 and K1781
  assert.deepEqual(matchCodes('ps81'), ['P1781']);
  assert.deepEqual(matchCodes('ps 81'), ['P1781']);

  // p117 must NOT leak onto K117 or P107/P127/P11
  assert.deepEqual(matchCodes('p117'), ['P117']);

  // Zero-padded code equivalence & pure-letter fuzzy still intact
  assert.deepEqual(matchCodes('rm78'), ['RM-00078']);
  assert.deepEqual(matchCodes('chcolte'), ['RM-00078']);
  assert.deepEqual(matchCodes('blubrry'), ['P117', 'K117']);

  // smartFuzzyMatch frontend wrapper must behave identically
  const smartP187 = smartFilterAndRankFuzzy(catalog, 'p187', (i) => [i.code, i.name, i.category]).map((i) => i.code);
  const smartPs81 = smartFilterAndRankFuzzy(catalog, 'ps81', (i) => [i.code, i.name, i.category]).map((i) => i.code);
  assert.deepEqual(smartP187, ['P187', 'P-0187']);
  assert.deepEqual(smartPs81, ['P1781']);
  assert.equal(smartScoreFuzzyMatch('p187', ['P107']).matched, false);
  assert.equal(smartScoreFuzzyMatch('ps81', ['P1781']).matched, true);
  assert.equal(smartScoreFuzzyMatch('p117', ['K117']).matched, false);
});
