import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMouldBulkExportSheets,
  normalizeMouldBulkPayload,
  rankMouldsByMetric,
  sliceBulkDetailData,
  sliceMouldDetailData,
} from '../mouldBulkReportUtils.js';

test('normalizeMouldBulkPayload safely handles null/empty input', () => {
  const norm = normalizeMouldBulkPayload(null);
  assert.equal(norm.summary.totalRuns, 0);
  assert.equal(norm.summary.mouldTotals.goodQty, 0);
  assert.equal(norm.summary.bulkTotals.goodQty, 0);
  assert.deepEqual(norm.mouldSummary, []);
  assert.deepEqual(norm.bulkSummary, []);
  assert.deepEqual(norm.charts.topMouldsRanking, []);
});

test('rankMouldsByMetric re-ranks active moulds by chosen metric while keeping zero-run moulds at bottom', () => {
  const moulds = [
    { mouldCode: 'SG-8115', runsCount: 0, goodQty: 0, totalCost: 0, stickAndPackingCost: 0 },
    { mouldCode: 'SG-3006', runsCount: 8, goodQty: 1245, totalCost: 8339.51, stickAndPackingCost: 877.55 },
    { mouldCode: 'SG-8112', runsCount: 16, goodQty: 2215, totalCost: 25239.54, stickAndPackingCost: 1633.69 },
    { mouldCode: 'SG-2006', runsCount: 4, goodQty: 500, totalCost: 1525.6, stickAndPackingCost: 105 },
  ];

  const byCost = rankMouldsByMetric(moulds, 'totalCost');
  assert.deepEqual(byCost.map((m) => m.mouldCode), ['SG-8112', 'SG-3006', 'SG-2006', 'SG-8115']);
  assert.equal(byCost[0].dynamicRank, 1);
  assert.equal(byCost[3].dynamicRank, 4);

  const byRuns = rankMouldsByMetric(moulds, 'runsCount');
  assert.equal(byRuns[0].mouldCode, 'SG-8112');
  assert.equal(byRuns[3].mouldCode, 'SG-8115');
});

test('sliceMouldDetailData and sliceBulkDetailData isolate matching format runs, products and stick/packing lines', () => {
  const mouldRow = {
    mouldCode: 'SG-6016',
    mouldName: 'Large Flat Stick',
    mouldCategory: 'Silicone Stick',
    capacityMl: 60,
    cavities: 16,
    nominalTrayMl: 960,
    runsCount: 7,
    batchesCount: 1,
    goodQty: 324,
    totalCost: 3620.04,
    productsBreakdown: [{ id: 'p1', productCode: 'P133', productName: 'Biscoff', goodQty: 44 }],
    batchHistory: [{ id: 'b1', referenceNo: 'PROD20261127-0001' }],
  };
  const bulkRow = {
    id: 'BULK-GALLON',
    bulkCode: 'BULK-GAL-4L',
    bulkName: 'Bulk Gallon (2,000 ml Mix / 4L Box)',
    uom: 'Gallon',
    packSizeMl: 2000,
    runsCount: 35,
    batchesCount: 4,
    goodQty: 371.8,
    totalCost: 94750.36,
  };
  const runs = [
    { id: 'r1', isMould: true, formatKey: 'SG-6016', batchId: 'b1', referenceNo: 'PROD1', productionDate: '2026-11-27', mixLtr: 2, goodQty: 44, totalCost: 300 },
    { id: 'r2', isMould: false, formatKey: 'BULK-GALLON', batchId: 'b2', referenceNo: 'PROD2', productionDate: '2026-11-27', mixLtr: 140, goodQty: 84, packingCost: 1211.7, totalCost: 20657.9 },
  ];
  const stickPackMatrix = [
    { id: 'sp1', isMould: true, formatKey: 'SG-6016', rmCode: 'RM-00120', roleType: 'STICK', bookedCost: 74.52 },
    { id: 'sp2', isMould: false, formatKey: 'BULK-GALLON', rmCode: 'RM-00121', roleType: 'PACKING', bookedCost: 5377.68 },
  ];
  const topBulkProducts = [
    { id: 'bp1', code: 'BG102', name: 'STRAWBERRY', bulkCode: 'BULK-GAL-4L', goodQty: 84 },
    { id: 'bp2', code: 'BD101', name: 'DIRECT', bulkCode: 'BULK-LTR', goodQty: 17 },
  ];

  const mDetail = sliceMouldDetailData(mouldRow, runs, stickPackMatrix);
  assert.equal(mDetail.type, 'MOULD');
  assert.equal(mDetail.runs.length, 1);
  assert.equal(mDetail.stickPackLines.length, 1);
  assert.equal(mDetail.products.length, 1);

  const bDetail = sliceBulkDetailData(bulkRow, runs, topBulkProducts, stickPackMatrix);
  assert.equal(bDetail.type, 'BULK');
  assert.equal(bDetail.runs.length, 1);
  assert.equal(bDetail.products.length, 1);
  assert.equal(bDetail.products[0].code, 'BG102');
  assert.equal(bDetail.stickPackLines.length, 1);
  assert.equal(bDetail.batches.length, 1);
});

test('buildMouldBulkExportSheets emits 7 structured worksheets', () => {
  const sheets = buildMouldBulkExportSheets({
    summary: { totalRuns: 1, combinedMixLtr: 2, combinedCost: 300, mouldTotals: { runs: 1 }, bulkTotals: { runs: 0 } },
    mouldSummary: [{ rank: 1, mouldCode: 'SG-6016', mouldName: 'Flat', productsBreakdown: [{ productCode: 'P1', productName: 'Biscoff' }] }],
    bulkSummary: [{ rank: 1, bulkCode: 'BULK-GAL-4L', bulkName: 'Gallon' }],
    topBulkProducts: [{ rank: 1, code: 'BG102', name: 'Strawberry' }],
    stickAndPackingMaterials: [{ rmCode: 'RM-00120', rmName: 'Stick', roleType: 'STICK' }],
    runs: [{ productionDate: '2026-11-27', referenceNo: 'PROD1', mode: 'MOULD', mouldCode: 'SG-6016' }],
  });

  assert.equal(sheets.length, 7);
  assert.deepEqual(sheets.map((s) => s.name), [
    'Summary_Overview',
    'Mould_Wise_Report',
    'Mould_Product_Matrix',
    'Bulk_Wise_Report',
    'Top_Bulk_Products',
    'Stick_And_Packing',
    'All_Production_Runs',
  ]);
  assert.equal(sheets[1].rows[0].Mould_Code, 'SG-6016');
  assert.equal(sheets[2].rows[0].Product_Code, 'P1');
});
