import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toNum,
  roundN,
  fmtQty,
  fmtInr,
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

test('buildRawMaterialsAuditModel reconciles modules, rankings, POs, lots, adjustments, and charts', () => {
  const model = buildRawMaterialsAuditModel({
    fetchedAt: '2026-12-11T06:00:01.634Z',
    execDash: {
      rmInventoryValue: 1000,
      fpInventoryValue: 2000,
      inventoryValue: 3000,
      activeBatches: 1,
      completedBatches: 5,
    },
    invDash: {
      summary: {
        totalRmQty: 15.8,
        rmTotalValue: 1000,
        stockInLast30: 12,
        stockOutLast30: 5,
        okRmCount: 2,
        criticalCount: 1,
      },
      poSummary: {
        paidAmount: 28637,
        totalOrderedQty: 25,
      },
      grnSummary: {
        totalGrns: 2,
        exemptCount: 1,
        totalReceivedQty: 25,
      },
      batchSummary: {
        expiredBatches: 1,
        expiring30dBatches: 0,
      },
      returnsSummary: {
        totalCount: 0,
      },
    },
    kpiData: {
      lowStockMaterials: 1,
    },
    rmStock: [
      {
        id: 'rm-1',
        code: 'RM-00001',
        name: 'BUTTER RAW',
        category: 'Dairy',
        unit: 'kg',
        currentStock: 10.5,
        masterStandardRate: 95,
        ratePerUnit: 100,
        rateWithTax: 105,
        valueWithoutTax: 1050,
        valueWithTax: 1102.5,
        hasAlternateUom: true,
        alternateUom: 'gm',
        conversionFactor: 1000,
        alertLevel: 2,
      },
      {
        id: 'rm-2',
        code: 'RM-00002',
        name: 'STABLILIZER',
        category: 'Additives',
        unit: 'kg',
        currentStock: 5.3,
        masterStandardRate: 0,
        ratePerUnit: 0,
        rateWithTax: 500,
        valueWithoutTax: 2500,
        valueWithTax: 2950,
        hasAlternateUom: false,
        alertLevel: 1,
      },
      {
        id: 'rm-3',
        code: 'RM-00003',
        name: 'PASSION CRUSH',
        category: 'Additives',
        unit: 'liter',
        currentStock: 0,
        ratePerUnit: 200,
        rateWithTax: 210,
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
        totalValuationWithTax: 4052.5,
        totalValuationWithoutTax: 3550,
        totalTaxAmount: 502.5,
        activeMovementCount: 3,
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
          valueWithoutTax: 1050,
          valueWithTax: 1102.5,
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
          valueWithoutTax: 2500,
          valueWithTax: 2950,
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
          valueWithoutTax: 0,
          valueWithTax: 0,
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
        items: [{ rmName: 'BUTTER RAW', quantity: 15 }],
        subtotal: 11885.71,
        orderTax: 594.29,
        grandTotal: 12480,
        paidAmount: 24960,
        paymentStatus: 'PAID',
        status: 'APPROVED',
        supplierInvoiceNo: 'INV-33',
        grnReceives: [{ id: 'g1', referenceNo: 'GRN-000049' }],
        inventoryBatches: [
          {
            id: 'lot-1',
            batchNumber: 'BATCH-BUTTER-003',
            rawMaterialId: 'rm-1',
            rawMaterialName: 'BUTTER RAW',
            receivedQty: 15,
            usedQty: 4.5,
            netQty: 10.5,
            expiryDate: null,
            grnId: 'g1',
          },
          {
            id: 'lot-dep',
            batchNumber: 'BATCH-PASSION-001',
            rawMaterialId: 'rm-3',
            rawMaterialName: 'PASSION CRUSH',
            receivedQty: 2,
            sampleQty: 0,
            usedQty: 2,
            netQty: 0,
            expiryDate: '2026-08-01T00:00:00Z',
            grnId: 'g1',
          },
        ],
      },
      {
        id: 'po-2',
        referenceNo: 'PO-000019',
        createdAt: '2026-09-10T10:00:00Z',
        supplier: { name: 'DEEPAM FOOD PRODUCTS' },
        items: [
          { rmName: 'STABLILIZER', quantity: 8 },
          { rmName: 'PASSION CRUSH', quantity: 2 },
        ],
        subtotal: 13693.22,
        orderTax: 2464.78,
        grandTotal: 16158,
        paidAmount: 16157,
        paymentStatus: 'PARTIALLY_PAID',
        status: 'APPROVED',
        grnReceives: [{ id: 'g2', referenceNo: 'GRN-000020' }],
        inventoryBatches: [
          {
            id: 'lot-2',
            batchNumber: 'BATCH-STAB-001',
            rawMaterialId: 'rm-2',
            rawMaterialName: 'STABLILIZER',
            receivedQty: 8,
            usedQty: 2.7,
            netQty: 5.3,
            expiryDate: '2026-04-01T00:00:00Z',
            grnId: 'g2',
          },
        ],
      },
    ],
    rmFefo: {
      summary: {
        totalExpiredBatches: 1,
        totalExpiredQty: 5.3,
        totalExpiredValue: 2650,
        totalExpiringSoonBatches: 1,
        totalExpiringSoonQty: 10.5,
        totalExpiringSoonValue: 1050,
        totalSafeBatches: 0,
        totalSafeQty: 0,
        totalSafeValue: 0,
        totalNoExpiryBatches: 0,
        totalActiveValue: 3700,
        totalLossAtRisk: 3700,
      },
      batches: [
        {
          id: 'lot-1',
          batchNumber: 'BATCH-BUTTER-003',
          rawMaterialId: 'rm-1',
          rawMaterialCode: 'RM-00001',
          rawMaterialName: 'BUTTER RAW',
          receivedQty: 15,
          usedQty: 4.5,
          netQty: 10.5,
          uom: 'kg',
          ratePerUnit: 100,
          batchValue: 1050,
          expiryDate: '2027-01-08T00:00:00Z',
          expirySource: 'PO_ITEM',
          daysRemaining: 28,
          healthStatus: 'EXPIRING_SOON',
          poReferenceNo: 'PO-000033',
          grnReferenceNo: 'GRN-000049',
          supplierName: 'MILK RAVI',
        },
        {
          id: 'lot-2',
          batchNumber: 'BATCH-STAB-001',
          rawMaterialId: 'rm-2',
          rawMaterialCode: 'RM-00002',
          rawMaterialName: 'STABLILIZER',
          receivedQty: 8,
          usedQty: 2.7,
          netQty: 5.3,
          uom: 'kg',
          ratePerUnit: 500,
          batchValue: 2650,
          expiryDate: '2026-04-01T00:00:00Z',
          expirySource: 'BATCH',
          daysRemaining: -254,
          healthStatus: 'EXPIRED',
          poReferenceNo: 'PO-000019',
          grnReferenceNo: 'GRN-000020',
          supplierName: 'DEEPAM FOOD PRODUCTS',
        },
      ],
    },
    rmAdjustments: [
      {
        id: 'adj-1',
        createdAt: '2026-10-01T00:00:00Z',
        rawMaterialId: 'rm-3',
        rawMaterialCode: 'RM-00003',
        rawMaterialName: 'PASSION CRUSH',
        type: 'SUBTRACTION',
        quantity: 2,
        unit: 'liter',
        notes: 'Expired sample writeoff',
        createdBy: 'Admin',
      },
    ],
    rmWastes: [],
  });

  // Cards & reconciliations
  assert.equal(model.cards.totalIn, 25);
  assert.equal(model.cards.totalOut, 9.2);
  assert.equal(model.cards.totalCurrentStock, 15.8);
  assert.equal(model.cards.usedInProductionQty, 7.2); // 9.2 OUT - 2 adjustment
  assert.equal(model.cards.totalAdjDelta, -2);
  assert.equal(model.cards.totalRmCount, 3);
  assert.equal(model.cards.inStockCount, 2);
  assert.equal(model.cards.zeroStockCount, 1);

  // PO calculations (overpaid PO capped vs raw)
  assert.equal(model.cards.poCount, 2);
  assert.equal(model.cards.poTotalValue, 28638);
  assert.equal(model.cards.poRawPaid, 41117);
  assert.equal(model.cards.poCappedPaid, 28637);
  assert.equal(model.cards.poUnpaid, 1);
  assert.equal(model.unpaidOrIssuePOs.length, 2);
  assert.equal(model.unpaidOrIssuePOs[0].referenceNo, 'PO-000019'); // balance 1 first
  assert.equal(model.unpaidOrIssuePOs[1].referenceNo, 'PO-000033'); // overpaid -12480

  // Lots (active vs depleted)
  assert.equal(model.cards.totalLotCount, 3);
  assert.equal(model.cards.totalActiveLotsCount, 2);
  assert.equal(model.cards.totalDepletedLotsCount, 1);
  assert.equal(model.depletedLotRows[0].batchNumber, 'BATCH-PASSION-001');
  assert.equal(model.atRiskLots.length, 2);

  // Zero master rate & cross-module findings
  assert.equal(model.zeroMasterRateInStock.length, 1);
  assert.equal(model.zeroMasterRateInStock[0].code, 'RM-00002');
  assert.equal(model.crossModuleFindings.length, 4);
  assert.match(model.crossModuleFindings[3].body, /BATCH-BUTTER-003/);

  // Rankings exclude pure adjustment RM-00003 from productionUsedQty
  assert.deepEqual(
    model.topUsedInProduction.map((r) => [r.code, r.productionUsedQty]),
    [
      ['RM-00001', 4.5],
      ['RM-00002', 2.7],
    ]
  );

  // 10 charts present
  assert.equal(model.charts.valuationBySource.length, 5);
  assert.equal(model.charts.poValueBySupplierTop10.length, 2);
  assert.equal(model.charts.poValueByMonth.map((m) => m.name).join(','), '2026-09,2026-11');
  assert.equal(model.charts.lotsByDaysToExpiry.find((b) => b.name === '0–30 days').count, 1);
  assert.equal(model.charts.lotsByDaysToExpiry.find((b) => b.name === 'Expired').count, 1);
});
