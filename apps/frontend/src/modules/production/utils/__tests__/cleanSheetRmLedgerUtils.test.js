import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_COLOR_PALETTE,
  getDayColorTheme,
  normalizeRmGroupKey,
  getMaterialTypeOptions,
  buildGroupedUniqueRmLedger,
  sortGroupedRmLedger,
} from '../cleanSheetRmLedgerUtils.js';

describe('cleanSheetRmLedgerUtils', () => {
  const sampleRows = [
    {
      id: 'r1',
      seq: 1,
      dayNo: 1,
      dayLabel: 'Day 1',
      productionDate: '2026-11-27T00:00:00.000Z',
      dayBatchCode: '271126',
      rawMaterialId: 'rm-121',
      rawMaterialCode: 'RM-00121',
      rawMaterialName: 'GALLON BOX 4LTR',
      usedFor: 'Cookies',
      productBatchNo: '271126-COOKIES-271126',
      lotBatchNo: 'BATCH-GALLONBOX4LTR-001',
      consumedQty: 3.5,
      uom: 'pcs',
      expiryDate: null,
      unitRate: 14.7,
      totalCost: 51.45,
      isMix: false,
      sourceCategory: 'Packaging & Assembly',
    },
    {
      id: 'r2',
      seq: 2,
      dayNo: 1,
      dayLabel: 'Day 1',
      productionDate: '2026-11-27T00:00:00.000Z',
      dayBatchCode: '271126',
      rawMaterialId: 'rm-121',
      rawMaterialCode: 'RM-00121',
      rawMaterialName: 'GALLON BOX 4LTR',
      usedFor: 'Mixed Berry',
      productBatchNo: '271126-MIXEDBERRY-271126',
      lotBatchNo: 'BATCH-GALLONBOX4LTR-001',
      consumedQty: 5.0,
      uom: 'pcs',
      expiryDate: null,
      unitRate: 14.7,
      totalCost: 73.5,
      isMix: false,
      sourceCategory: 'Packaging & Assembly',
    },
    {
      id: 'r3',
      seq: 3,
      dayNo: 2,
      dayLabel: 'Day 2',
      productionDate: '2026-11-30T00:00:00.000Z',
      dayBatchCode: '271126',
      rawMaterialId: 'rm-121',
      rawMaterialCode: 'RM-00121',
      rawMaterialName: 'GALLON BOX 4LTR',
      usedFor: 'STRAWBERRY',
      productBatchNo: '271126-STRAWBERRY-301126',
      lotBatchNo: 'BATCH-GALLONBOX4LTR-002',
      consumedQty: 12.0,
      uom: 'pcs',
      expiryDate: null,
      unitRate: 15.0,
      totalCost: 180.0,
      isMix: false,
      sourceCategory: 'Packaging & Assembly',
    },
    {
      id: 'r4',
      seq: 4,
      dayNo: 1,
      dayLabel: 'Day 1',
      productionDate: '2026-11-27T00:00:00.000Z',
      dayBatchCode: '271126',
      rawMaterialId: 'rm-074',
      rawMaterialCode: 'RM-00074',
      rawMaterialName: 'COOKIES CREAM ESSENCE',
      usedFor: 'Cookies',
      productBatchNo: '271126-COOKIES-271126',
      lotBatchNo: 'BATCH-COOKIESCREAM-001',
      consumedQty: 20,
      uom: 'ml',
      expiryDate: '2027-07-26T00:00:00.000Z',
      unitRate: 2.28,
      totalCost: 45.6,
      isMix: true,
      sourceCategory: 'Product Additive',
    },
  ];

  it('assigns consistent distinct color themes across days and cycles palette cleanly', () => {
    const d1 = getDayColorTheme(1);
    const d2 = getDayColorTheme(2);
    const d7 = getDayColorTheme(1 + DAY_COLOR_PALETTE.length);
    assert.notEqual(d1.name, d2.name);
    assert.equal(d1.name, d7.name);
  });

  it('normalizes unique raw material keys using id or code+name fallback', () => {
    assert.equal(normalizeRmGroupKey({ rawMaterialId: 'rm-121' }), 'ID:rm-121');
    assert.equal(
      normalizeRmGroupKey({ rawMaterialCode: 'rm-00156', rawMaterialName: 'Packing Roll' }),
      'RM:RM-00156::PACKING ROLL'
    );
  });

  it('groups repeated raw materials across multiple days & products without duplication', () => {
    const groups = buildGroupedUniqueRmLedger(sampleRows);
    assert.equal(groups.length, 2);

    const gallonGroup = groups.find((g) => g.rawMaterialCode === 'RM-00121');
    assert.ok(gallonGroup);
    assert.equal(gallonGroup.usageCount, 3);
    assert.equal(gallonGroup.primaryQty, 20.5);
    assert.equal(gallonGroup.primaryUom, 'pcs');
    assert.equal(gallonGroup.totalCost, 304.95);
    assert.equal(gallonGroup.lotCount, 2);
    assert.equal(gallonGroup.productCount, 3);
    assert.equal(gallonGroup.daySummaries.length, 2);
    assert.equal(gallonGroup.daySummaries[0].colorTheme.name, getDayColorTheme(1).name);
    assert.equal(gallonGroup.daySummaries[1].colorTheme.name, getDayColorTheme(2).name);
    assert.equal(gallonGroup.effectiveRate.isWeighted, true);
    assert.equal(gallonGroup.effectiveRate.rate, 14.88);
  });

  it('derives Material Type filter counts accurately', () => {
    const opts = getMaterialTypeOptions(sampleRows);
    assert.deepEqual(
      opts.map((o) => [o.id, o.count]),
      [
        ['ALL', 4],
        ['ADDED', 1],
        ['PACKING', 3],
      ]
    );
  });

  it('sorts groups and child rows by totalCost, consumedQty, rmCode, and dayDate', () => {
    const groups = buildGroupedUniqueRmLedger(sampleRows);

    const byCostDesc = sortGroupedRmLedger(groups, 'totalCost', 'desc');
    assert.equal(byCostDesc[0].rawMaterialCode, 'RM-00121');
    assert.equal(byCostDesc[0].rows[0].consumedQty, 12);

    const byCodeAsc = sortGroupedRmLedger(groups, 'rmCode', 'asc');
    assert.equal(byCodeAsc[0].rawMaterialCode, 'RM-00074');

    const byNameDesc = sortGroupedRmLedger(groups, 'rmName', 'desc');
    assert.equal(byNameDesc[0].rawMaterialCode, 'RM-00121');
  });
});
