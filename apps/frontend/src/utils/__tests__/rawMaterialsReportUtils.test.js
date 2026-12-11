import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toNum,
  roundN,
  fmtQty,
  fmtInr,
  fmtSignedInr,
  fmtDateISO,
  buildCsvString,
  buildRawMaterialsAuditModel,
} from '../rawMaterialsReportUtils.js';

test('formatting and numeric helpers handle edge cases cleanly', () => {
  assert.equal(toNum('42.5'), 42.5);
  assert.equal(toNum('not-a-number', 7), 7);
  assert.equal(toNum(Infinity, 0), 0);

  assert.equal(roundN(1.005, 2), 1.01);
  assert.equal(roundN(204.99934, 4), 204.9993);

  assert.equal(fmtQty(96326.05, 2), '96,326.05');
  assert.equal(fmtInr(423131.95), '₹4,23,131.95');
  assert.equal(fmtInr(-12480), '−₹12,480.00');
  assert.equal(fmtSignedInr(0.32), '+₹0.32');
  assert.equal(fmtSignedInr(-0.45), '−₹0.45');
  assert.equal(fmtSignedInr(0), '₹0.00');

  assert.equal(fmtDateISO('2026-12-11T06:00:01.634Z'), '2026-12-11');
  assert.equal(fmtDateISO(null), '—');
  assert.equal(fmtDateISO('raw-label'), 'raw-label');
});

test('buildCsvString escapes quotes, commas, newlines, and nullish values', () => {
  const csv = buildCsvString(
    ['Code', 'Description', 'Qty'],
    [
      ['RM-001', 'SUGAR, WHITE "FINE"', 12.5],
      ['RM-002', 'LINE1\nLINE2', null],
    ]
  );
  assert.equal(
    csv,
    'Code,Description,Qty\r\nRM-001,"SUGAR, WHITE ""FINE""",12.5\r\nRM-002,"LINE1\nLINE2",'
  );
});

test('buildRawMaterialsAuditModel computes full Excl Tax / GST Tax / Incl Tax triplets across cards, ledgers, and charts', () => {
  const model = buildRawMaterialsAuditModel({
    fetchedAt: '2026-12-11T06:00:01.634Z',
    invDash: {
      summary: { stockInLast30: 12, stockOutLast30: 5 },
      grnSummary: { totalGrns: 2 },
    },
    rmStock: [
      {
        id: 'rm-1',
        code: 'RM-00001',
        name: 'BUTTER RAW',
        category: 'Dairy',
        unit: 'kg',
        currentStock: 10.5,
        rateWithoutTax: 100,
        rateWithTax: 105,
        gstPercentage: 5,
        valueWithoutTax: 1050,
        valueWithTax: 1102.5,
        hasAlternateUom: true,
        alternateUom: 'gm',
        conversionFactor: 1000,
      },
      {
        id: 'rm-2',
        code: 'RM-00002',
        name: 'STABLILIZER',
        category: 'Additives',
        unit: 'kg',
        currentStock: 5.3,
        rateWithoutTax: 500,
        rateWithTax: 590,
        gstPercentage: 18,
        valueWithoutTax: 2650,
        valueWithTax: 3127,
      },
      {
        id: 'rm-3',
        code: 'RM-00003',
        name: 'PASSION CRUSH',
        category: 'Additives',
        unit: 'liter',
        currentStock: 0,
        rateWithoutTax: 200,
        rateWithTax: 210,
        gstPercentage: 5,
        valueWithoutTax: 0,
        valueWithTax: 0,
      },
    ],
    rmInOut: {
      periodLabel: 'All Time',
      periodDateRange: 'Lifetime stock up to 11 Dec 2026',
      summary: {
        totalPeriodIn: 25,
        totalPeriodOut: 9.2,
        totalCurrentStock: 15.8,
        totalValuationWithTax: 4229.5,
        totalValuationWithoutTax: 3700,
        totalTaxAmount: 529.5,
      },
      materials: [
        {
          id: 'rm-1',
          code: 'RM-00001',
          name: 'BUTTER RAW',
          category: 'Dairy',
          uom: 'kg',
          periodInQty: 15,
          periodOutQty: 4.5,
          currentStock: 10.5,
          liveStock: 10.5,
          transactionCount: 4,
          valuationBreakdown: {
            purchased: { qty: 15, withoutTax: 1500, tax: 75, total: 1575 },
            consumed: { qty: 4.5, withoutTax: 450, tax: 22.5, total: 472.5 },
            closing: { qty: 10.5, withoutTax: 1050, tax: 52.5, total: 1102.5 },
          },
        },
        {
          id: 'rm-2',
          code: 'RM-00002',
          name: 'STABLILIZER',
          category: 'Additives',
          uom: 'kg',
          periodInQty: 8,
          periodOutQty: 2.7,
          currentStock: 5.3,
          liveStock: 5.3,
          transactionCount: 2,
          valuationBreakdown: {
            purchased: { qty: 8, withoutTax: 4000, tax: 720, total: 4720 },
            consumed: { qty: 2.7, withoutTax: 1350, tax: 243, total: 1593 },
            closing: { qty: 5.3, withoutTax: 2650, tax: 477, total: 3127 },
          },
        },
        {
          id: 'rm-3',
          code: 'RM-00003',
          name: 'PASSION CRUSH',
          category: 'Additives',
          uom: 'liter',
          periodInQty: 2,
          periodOutQty: 2,
          currentStock: 0,
          liveStock: 0,
          transactionCount: 2,
          valuationBreakdown: {
            purchased: { qty: 2, withoutTax: 400, tax: 20, total: 420 },
            consumed: { qty: 2, withoutTax: 400, tax: 20, total: 420 },
            closing: { qty: 0, withoutTax: 0, tax: 0, total: 0 },
          },
        },
      ],
      allTransactions: [
        { id: 't1', flow: 'IN', typeLabel: 'GRN Inward' },
        { id: 't2', flow: 'IN', typeLabel: 'GRN Inward' },
        { id: 't3', flow: 'OUT', typeLabel: 'Production Consumption' },
        { id: 't4', flow: 'OUT', typeLabel: 'Stock Adjustment (-)' },
      ],
    },
    purchaseOrders: [
      {
        id: 'po-1',
        referenceNo: 'PO-000033',
        createdAt: '2026-11-30T10:00:00Z',
        supplier: { name: 'MILK RAVI' },
        subtotal: 1500,
        orderTax: 75,
        grandTotal: 1575,
        paidAmount: 2000,
        paymentStatus: 'PAID',
        inventoryBatches: [
          { id: 'lot-1', rawMaterialId: 'rm-1', netQty: 10.5 },
          { id: 'lot-dep', rawMaterialId: 'rm-3', netQty: 0 },
        ],
      },
      {
        id: 'po-2',
        referenceNo: 'PO-000019',
        createdAt: '2026-09-10T10:00:00Z',
        supplier: { name: 'DEEPAM FOOD' },
        subtotal: 4400,
        orderTax: 740,
        otherCharges: 50,
        grandTotal: 5190,
        paidAmount: 4000,
        paymentStatus: 'PARTIALLY_PAID',
        inventoryBatches: [{ id: 'lot-2', rawMaterialId: 'rm-2', netQty: 5.3 }],
      },
    ],
    rmFefo: {
      summary: {
        totalExpiredBatches: 1,
        totalExpiredValue: 3127,
        totalExpiringSoonBatches: 1,
        totalExpiringSoonValue: 1102.5,
        totalLossAtRisk: 4229.5,
      },
      batches: [
        {
          id: 'lot-1',
          rawMaterialId: 'rm-1',
          batchValue: 1102.5,
          healthStatus: 'EXPIRING_SOON',
        },
        {
          id: 'lot-2',
          rawMaterialId: 'rm-2',
          batchValue: 3127,
          healthStatus: 'EXPIRED',
        },
      ],
    },
    rmAdjustments: [
      {
        id: 'adj-1',
        rawMaterialId: 'rm-3',
        rawMaterialCode: 'RM-00003',
        type: 'SUBTRACTION',
        quantity: 2,
      },
    ],
    rmCategories: [
      { id: 'cat-1', name: 'Dairy' },
      { id: 'cat-2', name: 'Additives' },
      { id: 'cat-3', name: 'Packing Items' },
    ],
    setupRawMaterials: [
      { id: 'rm-1', code: 'RM-00001' },
      { id: 'rm-2', code: 'RM-00002' },
      { id: 'rm-3', code: 'RM-00003' },
      { id: 'rm-4', code: 'RM-00004' },
    ],
  });

  // Quantities & Stock Summary
  assert.equal(model.cards.totalIn, 25);
  assert.equal(model.cards.totalOut, 9.2);
  assert.equal(model.cards.totalCurrentStock, 15.8);
  assert.equal(model.cards.usedInProductionQty, 7.2);
  assert.equal(model.cards.rmCategoryCount, 3);
  assert.equal(model.cards.setupRawMaterialCount, 4);

  // Full Excl Tax / GST Tax / Incl Tax breakdowns
  assert.equal(model.cards.purchasedExclTax, 5900);
  assert.equal(model.cards.purchasedTax, 815);
  assert.equal(model.cards.purchasedInclTax, 6715);

  assert.equal(model.cards.consumedExclTax, 2200);
  assert.equal(model.cards.consumedTax, 285.5);
  assert.equal(model.cards.consumedInclTax, 2485.5);

  assert.equal(model.cards.totalValExclTax, 3700);
  assert.equal(model.cards.totalTaxAmt, 529.5);
  assert.equal(model.cards.totalValInclTax, 4229.5);

  assert.equal(model.cards.poExclTax, 5900);
  assert.equal(model.cards.poTax, 815);
  assert.equal(model.cards.poOtherCharges, 50);
  assert.equal(model.cards.poRoundOff, 0);
  assert.equal(model.cards.poGrandRounding, 0);
  assert.equal(model.cards.poTotalValue, 6765);
  assert.equal(model.cards.poVsInDiff, 50);
  assert.equal(model.cards.poCappedPaid, 5575); // 1575 + 4000
  assert.equal(model.cards.poUnpaid, 1190); // 5190 - 4000

  // Rankings & Chart Series
  assert.deepEqual(
    model.topUsedInProduction.map((r) => [r.code, r.productionUsedQty, r.prodValInclTax]),
    [
      ['RM-00001', 4.5, 472.5],
      ['RM-00002', 2.7, 1593],
    ]
  );

  assert.equal(model.charts.lifecycleTaxComparison.length, 4);
  assert.equal(model.charts.lifecycleTaxComparison[0].withTax, 6715);
  assert.equal(model.charts.lifecycleTaxComparison[2].exclTax, 3700);
  assert.equal(model.charts.lifecycleTaxComparison[3].otherCharges, 50);
  assert.equal(model.charts.lifecycleTaxComparison[3].roundOff, 0);
  assert.equal(model.charts.lifecycleTaxComparison[3].withTax, 6765);
  assert.equal(model.charts.valueByCategory.length, 2);
  assert.equal(model.charts.poValueBySupplierTop10.length, 2);
  assert.equal(model.charts.poValueByMonth.map((m) => m.name).join(','), '2026-09,2026-11');
  assert.equal(model.charts.posByPaymentStatus.length, 2);
  assert.equal(model.charts.mostActiveMaterials.length, 3);
});

test('buildRawMaterialsAuditModel isolates PO otherCharges, GST header diff, whole-rupee rounding, and fallback category counts', () => {
  const model = buildRawMaterialsAuditModel({
    rmStock: [
      { id: 'rm-1', code: 'RM-00001', name: 'GALLON BOX 4LTR', category: 'Packing Items', unit: 'pcs', currentStock: 10 },
      { id: 'rm-2', code: 'RM-00002', name: 'SUGAR WHITE', category: 'Pre Mix Ingredients', unit: 'kg', currentStock: 0 },
    ],
    rmInOut: {
      summary: { totalPeriodIn: 20, totalPeriodOut: 10, totalCurrentStock: 10 },
      materials: [
        {
          id: 'rm-1',
          code: 'RM-00001',
          name: 'GALLON BOX 4LTR',
          category: 'Packing Items',
          uom: 'pcs',
          periodInQty: 10,
          periodOutQty: 0,
          valuationBreakdown: {
            purchased: { withoutTax: 5600, tax: 280, total: 5880 },
            consumed: { withoutTax: 0, tax: 0, total: 0 },
            closing: { withoutTax: 5600, tax: 280, total: 5880 },
          },
        },
        {
          id: 'rm-2',
          code: 'RM-00002',
          name: 'SUGAR WHITE',
          category: 'Pre Mix Ingredients',
          uom: 'kg',
          periodInQty: 10,
          periodOutQty: 10,
          valuationBreakdown: {
            purchased: { withoutTax: 1000.40, tax: 50.02, total: 1050.42 },
            consumed: { withoutTax: 1000.40, tax: 50.02, total: 1050.42 },
            closing: { withoutTax: 0, tax: 0, total: 0 },
          },
        },
      ],
    },
    purchaseOrders: [
      {
        id: 'po-9',
        referenceNo: 'PO-000009',
        subtotal: 5600,
        cgst: 140,
        sgst: 140,
        otherCharges: 79,
        grandTotal: 5959,
        paidAmount: 5959,
        paymentStatus: 'PAID',
      },
      {
        id: 'po-10',
        referenceNo: 'PO-000010',
        subtotal: 1000.40,
        cgst: 25.00,
        sgst: 25.00,
        otherCharges: 0,
        grandTotal: 1050,
        paidAmount: 0,
        paymentStatus: 'UNPAID',
      },
    ],
  });

  assert.equal(model.cards.rmCategoryCount, 2);
  assert.equal(model.cards.setupRawMaterialCount, 2);
  assert.equal(model.cards.poExclTax, 6600.4);
  assert.equal(model.cards.poTax, 330);
  assert.equal(model.cards.poOtherCharges, 79);
  assert.equal(model.cards.poRoundOff, -0.4);
  assert.equal(model.cards.poGrandRounding, -0.42);
  assert.equal(model.cards.poVsInDiff, 78.58);
});
