import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_COLOR_PALETTE,
  getDayColorTheme,
  normalizeRmGroupKey,
  getMaterialTypeOptions,
  buildGroupedUniqueRmLedger,
  sortGroupedRmLedger,
  buildProductCatalogLookup,
  resolveCleanSheetProductMeta,
  formatProductCodeCategoryLabel,
  buildGroupedRmPdfTableRows,
} from '../cleanSheetRmLedgerUtils.js';
import { exportCleanSheetPdf } from '../cleanSheetPdfGenerator.js';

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

  it('resolves missing product code and category from master catalog lookup', () => {
    const lookup = buildProductCatalogLookup([
      {
        id: 'prod-156',
        code: 'P156',
        name: 'Biscoff',
        category: { id: 'cat-1', name: 'Popsicle' },
        subcategory: { id: 'sub-1', name: 'Popsicle Mini' },
      },
      {
        id: 'prod-121',
        code: 'BG101',
        name: 'VANILLA',
        categoryName: 'Gallon',
        specifications: { category: 'Standard 4L' },
      },
    ]);

    const resolvedMissing = resolveCleanSheetProductMeta(
      { productId: 'prod-156', productName: 'Biscoff', productCode: 'FP' },
      lookup
    );
    assert.equal(resolvedMissing.productCode, 'P156');
    assert.equal(resolvedMissing.productCategory, 'Popsicle');
    assert.equal(resolvedMissing.productSubcategory, 'Popsicle Mini');
    assert.equal(
      formatProductCodeCategoryLabel(resolvedMissing),
      'P156 • Popsicle'
    );

    const resolvedByName = resolveCleanSheetProductMeta(
      { productName: 'VANILLA', productCode: '' },
      lookup
    );
    assert.equal(resolvedByName.productCode, 'BG101');
    assert.equal(resolvedByName.productCategory, 'Gallon');
  });

  it('builds grouped PDF Section 2 rows matching Clean Sheet hierarchy with Day accent colors & Product Code/Category', () => {
    const enrichedRows = sampleRows.map((r) => ({
      ...r,
      productCode: r.usedFor === 'Cookies' ? 'BG105' : (r.usedFor === 'STRAWBERRY' ? 'BG102' : 'BG106'),
      productCategory: 'Gallon',
    }));
    const groups = sortGroupedRmLedger(buildGroupedUniqueRmLedger(enrichedRows), 'rmCode', 'asc');
    const pdfRows = buildGroupedRmPdfTableRows(groups, { canViewCost: true });

    // RM-00074 (1 group header + 1 child) + RM-00121 (1 group header + 3 children) = 6 rows
    assert.equal(pdfRows.length, 6);
    assert.equal(pdfRows[0]._isGroupHeader, true);
    assert.ok(pdfRows[0].rmCodeDay.includes('RM-00074'));
    assert.ok(pdfRows[0].usedFor.includes('Cookies (BG105 • Gallon)'));
    assert.equal(pdfRows[1]._isChildRow, true);
    assert.deepEqual(pdfRows[1]._leftBorderColor, getDayColorTheme(1).accentRgb);
    assert.ok(pdfRows[1].usedFor.includes('BG105 • Gallon'));

    const gallonGroupIdx = pdfRows.findIndex((r) => r._isGroupHeader && r.rmCodeDay.includes('RM-00121'));
    assert.ok(gallonGroupIdx >= 0);
    assert.ok(pdfRows[gallonGroupIdx].rmNameLot.includes('3 Usages'));
    assert.ok(pdfRows[gallonGroupIdx].rmNameLot.includes('2 Lots'));
    assert.ok(pdfRows[gallonGroupIdx].usedFor.includes('3 Target Products'));
    const day2Child = pdfRows[gallonGroupIdx + 3];
    assert.equal(day2Child._isChildRow, true);
    assert.deepEqual(day2Child._leftBorderColor, getDayColorTheme(2).accentRgb);
  });

  it('generates Clean Sheet PDF with grouped Section 2 RM rows and product code/category without throwing', () => {
    const doc = exportCleanSheetPdf({
      skipSave: true,
      batch: { referenceNo: 'PROD20261127-0001', shortBatchCode: '271126', status: 'Completed' },
      summary: {
        statusText: 'COMPLETED',
        plannedOutput: 200,
        totalExpectedOutput: 200,
        actualGood: 190,
        totalRejected: 0,
        yieldEfficiency: 95,
        productUom: 'pcs',
        preEvapMixVolumeMl: 10000,
        netPostEvapMixMl: 9000,
        totalAllocatedMixMl: 9000,
        totalBasePreparedCost: 900,
        totalBaseConsumedCost: 900,
        baseCostPerMl: 0.1,
        totalAddedRmsCost: 350.55,
        totalMaterialCost: 1250.55,
        directLabourCost: 100,
        electricityCost: 0,
        overheadCost: 0,
        totalCost: 1350.55,
        costPerUnit: 7.11,
      },
      baseRmLines: [
        {
          rawMaterialCode: 'RM-00006',
          rawMaterialName: 'BUTTER RAW',
          lotBatchNo: 'BATCH-BUTTER-003',
          takenQty: 17,
          uom: 'kg',
          unitRate: 460,
          totalCost: 7820,
          liquidVolumeMl: 17000,
        },
        {
          rawMaterialCode: 'RM-00001',
          rawMaterialName: 'MILK RAW',
          lotBatchNo: 'BATCH-MILKRAW-004',
          takenQty: 240,
          uom: 'Ltr',
          unitRate: 52,
          totalCost: 12480,
          liquidVolumeMl: 240000,
        },
        {
          rawMaterialCode: 'RM-00004',
          rawMaterialName: 'STABLILIZER',
          lotBatchNo: 'BATCH-STABLILIZER-001',
          takenQty: 1.2,
          uom: 'kg',
          unitRate: 531,
          totalCost: 637.2,
          liquidVolumeMl: 1200,
        },
        {
          rawMaterialCode: 'RM-00005',
          rawMaterialName: 'SMP - SRI KRISHNA',
          lotBatchNo: 'BATCH-SMPSRIKRISHNA-001',
          takenQty: 20,
          uom: 'kg',
          unitRate: 305,
          totalCost: 6100,
          liquidVolumeMl: 20000,
        },
        {
          rawMaterialCode: 'RM-00002',
          rawMaterialName: 'SUGAR WHITE',
          lotBatchNo: 'BATCH-SUGARWHITE-001',
          takenQty: 48,
          uom: 'kg',
          unitRate: 51.81,
          totalCost: 2486.88,
          liquidVolumeMl: 48000,
        },
      ],
      entireProductionRmLines: sampleRows.map((r) => ({
        ...r,
        productCode: r.usedFor === 'Cookies' ? 'BG105' : (r.usedFor === 'STRAWBERRY' ? 'BG102' : 'BG106'),
        productCategory: 'Gallon',
      })),
      dayEntries: [
        {
          dayNo: 1,
          dayLabel: 'Day 1',
          productionDate: '2026-11-27T00:00:00.000Z',
          dayBatchCode: '271126',
          status: 'COMPLETED',
          allocatedMixMl: 9000,
          totalExpectedQty: 200,
          totalOutputQty: 190,
          totalRejectedQty: 0,
          outputs: [
            {
              seq: 1,
              productId: 'prod-cookies',
              productName: 'Cookies',
              productCode: 'BG105',
              productCategory: 'Gallon',
              uom: 'pcs',
              allocatedBaseMl: 9000,
              theoreticalQty: 200,
              actualYield: 190,
              rejectOutput: 0,
              yieldPct: 95,
              totalCost: 1350.55,
              unitCost: 7.11,
              productRms: [
                {
                  rawMaterialCode: 'RM-00121',
                  rawMaterialName: 'GALLON BOX 4LTR',
                  lotBatchNo: 'BATCH-GALLONBOX4LTR-001',
                  takenQty: 3.5,
                  uom: 'pcs',
                  unitRate: 14.7,
                  totalCost: 51.45,
                  addToMix: false,
                },
              ],
            },
          ],
        },
      ],
      yieldRows: [
        {
          productId: 'prod-cookies',
          productName: 'Cookies',
          productCode: 'BG105',
          productCategory: 'Gallon',
          daysLabel: 'D1',
          mixUsedMl: 9000,
          expectedQty: 200,
          actualGood: 190,
          rejectOutput: 0,
          yieldPct: 95,
          totalCost: 1350.55,
          uom: 'pcs',
        },
      ],
    });

    assert.ok(doc);
    assert.ok(doc.internal.getNumberOfPages() >= 1);
    const rawPagesContent = doc.internal.pages.slice(1).map((lines) => lines.join('\n')).join('\n');
    assert.ok(rawPagesContent.includes('RM-00121'));
    assert.ok(rawPagesContent.includes('BG105'));
    assert.ok(rawPagesContent.includes('Gallon'));
    assert.ok(rawPagesContent.includes('2 Unique Materials'));
    assert.ok(rawPagesContent.includes('FORMULATION'));
    assert.ok(rawPagesContent.includes('100.000%'));
    assert.ok(rawPagesContent.includes('7.083%'));
    assert.ok(rawPagesContent.includes('0.500%'));
    assert.ok(rawPagesContent.includes('8.333%'));
    assert.ok(rawPagesContent.includes('20.000%'));
    assert.ok(rawPagesContent.includes('135.917%'));
  });
});
