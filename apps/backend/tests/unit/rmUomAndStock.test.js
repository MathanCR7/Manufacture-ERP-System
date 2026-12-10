const {
  resolveEffectiveFactor,
  normalizeQtyToBaseUom,
  resolveAllocatedLotBaseQty,
  resolveProductRmBaseQty,
  resolveUsageQtyToBase
} = require('../../src/utils/rmUomNormalize');

describe('RM UOM Normalization Utilities (rmUomNormalize.js)', () => {
  const kgButterscotchRm = {
    id: 'a113d37a-8841-4fb6-9054-de85ca196603',
    code: 'RM-00109',
    name: 'BUTTERSCOTCH CHIP - BS 871',
    unitId: 'Kg',
    alternateUom: 'gm',
    conversionFactor: 1000
  };

  const mlEssenceRm = {
    id: 'essence-kaju',
    code: 'RM-00050',
    name: 'KAJU KATLI(OSSORO)',
    unitId: 'ML',
    alternateUom: 'liter',
    conversionFactor: 1000
  };

  test('normalizes 300 gm alt-UOM entry to 0.3 Kg even when allocatedBatches stored corrupted allocatedQty=300 with uom="Kg"', () => {
    const corruptedPrm = {
      rmId: kgButterscotchRm.id,
      rmCode: 'RM-00109',
      qty: 300,
      takenQty: 300,
      uom: 'gm',
      primaryUom: 'Kg',
      alternateUom: 'gm',
      baseTakenQty: 0.3,
      conversionFactor: 1000,
      allocatedBatches: [
        {
          batchId: '6741793a-9f97-4b1c-bc40-636a49020be9',
          uom: 'Kg',
          allocatedQty: 300,
          allocatedAltQty: 300,
          availableQty: 10,
          remainingQty: 9.7
        }
      ]
    };

    expect(resolveAllocatedLotBaseQty(corruptedPrm.allocatedBatches[0], corruptedPrm, kgButterscotchRm)).toBeCloseTo(0.3, 6);
    expect(resolveProductRmBaseQty(corruptedPrm, kgButterscotchRm)).toBeCloseTo(0.3, 6);
  });

  test('normalizes small alternate UOM < 50 (e.g. 15 gm -> 0.015 Kg) reliably without >= 50 heuristic', () => {
    const smallPrm = {
      rmId: kgButterscotchRm.id,
      qty: 15,
      takenQty: 15,
      uom: 'gm',
      primaryUom: 'Kg',
      conversionFactor: 1000,
      allocatedBatches: [
        { uom: 'Kg', allocatedQty: 15, allocatedAltQty: 15 }
      ]
    };
    expect(resolveProductRmBaseQty(smallPrm, kgButterscotchRm)).toBeCloseTo(0.015, 6);

    const usageNormalized = { selectedUom: 'gm', inputQty: 15, conversionFactorUsed: 1000 };
    expect(resolveUsageQtyToBase(0.015, usageNormalized, kgButterscotchRm)).toBeCloseTo(0.015, 6);

    const usageUnconverted = { selectedUom: 'gm', inputQty: 15, conversionFactorUsed: 1000 };
    expect(resolveUsageQtyToBase(15, usageUnconverted, kgButterscotchRm)).toBeCloseTo(0.015, 6);
  });

  test('preserves inverse alternate UOM conversion (0.012 liter entered on ML base RM -> 12 ML)', () => {
    const essencePrm = {
      rmId: mlEssenceRm.id,
      qty: 0.012,
      takenQty: 0.012,
      uom: 'liter',
      primaryUom: 'ML',
      baseTakenQty: 12,
      conversionFactor: 1000,
      allocatedBatches: [
        { uom: 'ML', allocatedQty: 12, allocatedAltQty: 0.012 }
      ]
    };
    expect(resolveAllocatedLotBaseQty(essencePrm.allocatedBatches[0], essencePrm, mlEssenceRm)).toBeCloseTo(12, 4);
    expect(resolveProductRmBaseQty(essencePrm, mlEssenceRm)).toBeCloseTo(12, 4);
  });

  test('handles reciprocal conversion factors (0.001 -> 1000) cleanly', () => {
    expect(resolveEffectiveFactor({ conversionFactor: 0.001 })).toBe(1000);
    expect(normalizeQtyToBaseUom(250, 'gm', { unitId: 'kg', conversionFactor: 0.001 })).toBeCloseTo(0.25, 6);
  });
});

describe('computeRmStockCore & Reports Alternate-UOM Reconciliation (Mocked Prisma)', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  test('computeRmStockCore displays 10kg Total, 10kg GRN In, 0.3kg (300gm) WIP, and 9.7kg Available for corrupted RM-00109 & RM-00009 and sums multi-product RM-00078 (200gm + 100gm)', async () => {
    const rm109Id = 'a113d37a-8841-4fb6-9054-de85ca196603';
    const rm009Id = 'accfdd60-aa33-4e90-a81f-f19e8bf37f20';
    const rm078Id = 'aa4b9bc9-4893-4ff9-95bb-3a446426af9e';
    const grnDate = new Date('2026-10-26T11:10:00.000Z');
    const prodDate = new Date('2026-08-23T06:00:00.000Z');

    const mockPrisma = {
      rawMaterial: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: rm109Id,
            code: 'RM-00109',
            name: 'BUTTERSCOTCH CHIP - BS 871',
            unitId: 'Kg',
            hasAlternateUom: true,
            alternateUom: 'gm',
            conversionFactor: 1000,
            currentStock: 9.7,
            openingStock: 0,
            ratePerUnit: 223.8,
            alertLevel: 2,
            category: { id: 'cat-1', name: 'COCO / Chips' },
            uoms: []
          },
          {
            id: rm009Id,
            code: 'RM-00009',
            name: 'ALMOUND DRY',
            unitId: 'kg',
            hasAlternateUom: true,
            alternateUom: 'gm',
            conversionFactor: 1000,
            currentStock: 9.7,
            openingStock: 0,
            ratePerUnit: 950,
            alertLevel: 2,
            category: { id: 'cat-2', name: 'Dry Fruits & Nuts' },
            uoms: []
          },
          {
            id: rm078Id,
            code: 'RM-00078',
            name: 'CHOCOLATE DARK COVER / DIP',
            unitId: 'kg',
            hasAlternateUom: true,
            alternateUom: 'gm',
            conversionFactor: 1000,
            currentStock: 99.7,
            openingStock: 0,
            ratePerUnit: 300,
            alertLevel: 5,
            category: { id: 'cat-1', name: 'COCO / Chips' },
            uoms: []
          }
        ])
      },
      rawMaterialPO: {
        findMany: jest.fn().mockResolvedValue([])
      },
      gRNReceiveItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'grn-109',
            rmId: rm109Id,
            actualReceivedQty: 10,
            expectedQty: 10,
            grn: {
              id: 'g1',
              referenceNo: 'GRN-000038',
              receivedDate: grnDate,
              createdAt: grnDate,
              po: { id: 'po-7', referenceNo: 'PO-000007', supplier: { name: 'Supplier A' } },
              receiver: { name: 'Officer' },
              inventoryBatches: [{ id: 'lot-109', batchNumber: 'BATCH-BUTTERSCOTCHCHIPBS871-001' }]
            }
          },
          {
            id: 'grn-009',
            rmId: rm009Id,
            actualReceivedQty: 10,
            expectedQty: 10,
            grn: {
              id: 'g2',
              referenceNo: 'GRN-000034',
              receivedDate: grnDate,
              createdAt: grnDate,
              po: { id: 'po-18', referenceNo: 'PO-000018', supplier: { name: 'Supplier B' } },
              receiver: { name: 'Officer' },
              inventoryBatches: [{ id: 'lot-009', batchNumber: 'BATCH-ALMOUND-001' }]
            }
          },
          {
            id: 'grn-078',
            rmId: rm078Id,
            actualReceivedQty: 100,
            expectedQty: 100,
            grn: {
              id: 'g3',
              referenceNo: 'GRN-000040',
              receivedDate: grnDate,
              createdAt: grnDate,
              po: { id: 'po-20', referenceNo: 'PO-000020', supplier: { name: 'Supplier C' } },
              receiver: { name: 'Officer' },
              inventoryBatches: [{ id: 'lot-078', batchNumber: 'BATCH-CHOCO-001' }]
            }
          }
        ])
      },
      productionBatchRMUsage: { findMany: jest.fn().mockResolvedValue([]) },
      rMStockAdjustment: { findMany: jest.fn().mockResolvedValue([]) },
      rMWasteItem: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseReturn: { findMany: jest.fn().mockResolvedValue([]) },
      customerOrderItem: { findMany: jest.fn().mockResolvedValue([]) },
      $queryRawUnsafe: jest.fn()
        .mockResolvedValueOnce([]) // rmLines
        .mockResolvedValueOnce([   // batchProductAllocs
          {
            id: 'alloc-butterscotch',
            batch_id: 'batch-prod-2',
            product_id: 'prod-bs',
            reference_no: 'PROD20260823-0002',
            batch_no: 'PROD20260823-0002',
            batch_status: 'In Progress',
            approval_status: 'In Progress',
            start_date: prodDate,
            product_name: 'Butterscotch Ice Cream',
            product_rms: [
              {
                rmId: rm109Id,
                rmCode: 'RM-00109',
                qty: 300,
                takenQty: 300,
                uom: 'gm',
                primaryUom: 'Kg',
                baseTakenQty: 0.3,
                conversionFactor: 1000,
                allocatedBatches: [
                  { uom: 'Kg', allocatedQty: 300, allocatedAltQty: 300, internalBatchNo: 'BATCH-BUTTERSCOTCHCHIPBS871-001' }
                ]
              }
            ]
          },
          {
            id: 'alloc-almond',
            batch_id: 'batch-prod-2',
            product_id: 'prod-mb',
            reference_no: 'PROD20260823-0002',
            batch_no: 'PROD20260823-0002',
            batch_status: 'In Progress',
            approval_status: 'In Progress',
            start_date: prodDate,
            product_name: 'Malai Badam',
            product_rms: [
              {
                rmId: rm009Id,
                rmCode: 'RM-00009',
                qty: 300,
                takenQty: 300,
                uom: 'gm',
                primaryUom: 'kg',
                baseTakenQty: 0.3,
                conversionFactor: 1000,
                allocatedBatches: [
                  { uom: 'kg', allocatedQty: 300, allocatedAltQty: 300, internalBatchNo: 'BATCH-ALMOUND-001' }
                ]
              }
            ]
          },
          {
            id: 'alloc-choco-1',
            batch_id: 'batch-prod-2',
            product_id: 'prod-c1',
            reference_no: 'PROD20260823-0002',
            batch_no: 'PROD20260823-0002',
            batch_status: 'In Progress',
            approval_status: 'In Progress',
            start_date: prodDate,
            product_name: 'Choco Dip 1',
            product_rms: [
              { rmId: rm078Id, rmCode: 'RM-00078', qty: 200, takenQty: 200, uom: 'gm', primaryUom: 'kg', baseTakenQty: 0.2, conversionFactor: 1000 }
            ]
          },
          {
            id: 'alloc-choco-2',
            batch_id: 'batch-prod-2',
            product_id: 'prod-c2',
            reference_no: 'PROD20260823-0002',
            batch_no: 'PROD20260823-0002',
            batch_status: 'In Progress',
            approval_status: 'In Progress',
            start_date: prodDate,
            product_name: 'Choco Dip 2',
            product_rms: [
              { rmId: rm078Id, rmCode: 'RM-00078', qty: 100, takenQty: 100, uom: 'gm', primaryUom: 'kg', baseTakenQty: 0.1, conversionFactor: 1000 }
            ]
          }
        ])
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    const { computeRmStockCore } = require('../../src/modules/rawmaterial/rawmaterial.controller');
    const result = await computeRmStockCore({ period: 'all' });

    const rm109 = result.materials.find(m => m.code === 'RM-00109');
    const rm009 = result.materials.find(m => m.code === 'RM-00009');
    const rm078 = result.materials.find(m => m.code === 'RM-00078');

    expect(rm109.currentStock).toBe(10);
    expect(rm109.periodInQty).toBe(10);
    expect(rm109.periodOutQty).toBe(0);
    expect(rm109.inProgressStock).toBe(0.3);
    expect(rm109.availableStock).toBe(9.7);

    expect(rm009.currentStock).toBe(10);
    expect(rm009.periodInQty).toBe(10);
    expect(rm009.inProgressStock).toBe(0.3);
    expect(rm009.availableStock).toBe(9.7);

    expect(rm078.inProgressStock).toBe(0.3);
    expect(rm078.availableStock).toBe(99.7);
    expect(result.summary.totalInProgressStock).toBeCloseTo(0.9, 2);
  });

  test('reportsController.getRMConsumptionReport normalizes alternate-UOM quantities (300 gm & 15 gm)', async () => {
    const mockPrisma = {
      productionBatchRMUsage: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn()
          .mockResolvedValueOnce([
            {
              id: 'u1',
              requiredQty: 0.3,
              actualUsedQty: 0.3,
              selectedUom: 'gm',
              inputQty: 300,
              conversionFactorUsed: 1000,
              totalCost: 67.14,
              unitCost: 223.8,
              rawMaterial: { id: 'rm1', unitId: 'Kg', alternateUom: 'gm', conversionFactor: 1000, category: { name: 'Chips' } },
              batch: { id: 'b1', referenceNo: 'PROD-1', startDate: new Date(), status: 'Completed', product: { name: 'Item 1' } }
            },
            {
              id: 'u2',
              requiredQty: 0.015,
              actualUsedQty: 15, // legacy unconverted alt-UOM < 50
              selectedUom: 'gm',
              inputQty: 15,
              conversionFactorUsed: 1000,
              totalCost: 3.36,
              unitCost: 223.8,
              rawMaterial: { id: 'rm1', unitId: 'Kg', alternateUom: 'gm', conversionFactor: 1000, category: { name: 'Chips' } },
              batch: { id: 'b2', referenceNo: 'PROD-2', startDate: new Date(), status: 'Completed', product: { name: 'Item 2' } }
            }
          ])
          .mockResolvedValueOnce([
            {
              actualUsedQty: 0.3,
              requiredQty: 0.3,
              selectedUom: 'gm',
              inputQty: 300,
              conversionFactorUsed: 1000,
              totalCost: 67.14,
              unitCost: 223.8,
              rawMaterial: { id: 'rm1', unitId: 'Kg', alternateUom: 'gm', conversionFactor: 1000 }
            },
            {
              actualUsedQty: 15,
              requiredQty: 0.015,
              selectedUom: 'gm',
              inputQty: 15,
              conversionFactorUsed: 1000,
              totalCost: 3.36,
              unitCost: 223.8,
              rawMaterial: { id: 'rm1', unitId: 'Kg', alternateUom: 'gm', conversionFactor: 1000 }
            }
          ])
      },
      productionLossMaterial: {
        findMany: jest.fn().mockResolvedValue([])
      }
    };

    jest.doMock('../../src/database/prisma', () => mockPrisma);
    const reportsController = require('../../src/modules/reports/reports.controller');
    const req = { query: { datePreset: 'all' } };
    const res = { json: jest.fn() };
    const next = jest.fn();

    await reportsController.getRMConsumptionReport(req, res, next);
    expect(next).not.toHaveBeenCalled();
    const payload = res.json.mock.calls[0][0];
    expect(payload.aggregates.totalQuantityConsumed).toBe('0.32');
    expect(payload.data[1].actualUsedQty).toBeCloseTo(0.015, 6);
  });

  test('rmUomNormalize converts non-metric kg<->pcs (factor 600), repairs corrupted lot scales, and enriches with live RM master', () => {
    const {
      normalizeQtyToBaseUom,
      resolveProductRmBaseQty,
      resolveConversionFactorForPair,
      enrichProductRmWithMaster
    } = require('../../src/utils/rmUomNormalize');

    const master170 = {
      id: '4cd1ffe2-f466-4e27-b47e-d78715a11b8c',
      code: 'RM-00156',
      name: 'PACKING ROLL 170MM',
      unitId: 'kg',
      hasAlternateUom: true,
      alternateUom: 'pcs',
      conversionFactor: 600,
      baseUomQty: 1,
      alternateUomQty: 600,
      ratePerUnit: 295
    };

    expect(normalizeQtyToBaseUom(44, 'pcs', master170)).toBeCloseTo(0.073333, 6);
    expect(resolveConversionFactorForPair(master170, 'pcs')).toBe(600);
    expect(resolveConversionFactorForPair({ unitId: 'pcs', conversionFactor: 1 }, 'Nos')).toBe(1);

    // Guard against legacy corruption where allocatedQty = 44 was saved in 'kg' on a 'pcs' line
    const corruptPrm = {
      rawMaterialId: master170.id,
      rawMaterialCode: 'RM-00156',
      takenQty: 44,
      uom: 'pcs',
      primaryUom: 'kg',
      alternateUom: 'pcs',
      conversionFactor: 600,
      unitRate: 295,
      allocatedBatches: [{ batchId: 'lot-1', allocatedQty: 44, allocatedAltQty: 44, uom: 'kg' }]
    };
    expect(resolveProductRmBaseQty(corruptPrm, master170)).toBeCloseTo(0.073333, 6);

    const enriched = enrichProductRmWithMaster(corruptPrm, master170);
    expect(enriched.uom).toBe('pcs');
    expect(enriched.primaryUom).toBe('kg');
    expect(enriched.alternateUom).toBe('pcs');
    expect(enriched.hasAlternateUom).toBe(true);
    expect(enriched.conversionFactor).toBe(600);
    expect(enriched.activeEntryMode).toBe('ALT');
    expect(enriched.baseTakenQty).toBeCloseTo(0.073333, 6);
    expect(enriched.unitRate).toBeCloseTo(0.4917, 4);
    expect(enriched.totalCost).toBeCloseTo(21.63, 2);
  });

  test('enrichProductRmWithMaster preserves base kg decimals and heals legacy gm->kg corruption when hasAlternateUom is false', () => {
    const { enrichProductRmWithMaster } = require('../../src/utils/rmUomNormalize');

    const sugarMaster = {
      id: '8dcb12bc-44fe-42f3-b8d5-87496094a071',
      code: 'RM-00002',
      name: 'SUGAR WHITE',
      unitId: 'kg',
      hasAlternateUom: false,
      alternateUom: null,
      conversionFactor: 1,
      ratePerUnit: 60
    };

    const cleanSugar = enrichProductRmWithMaster({
      rawMaterialId: sugarMaster.id,
      rawMaterialCode: 'RM-00002',
      takenQty: 0.2,
      uom: 'kg',
      unitRate: 51.8,
      allocatedBatches: [{ batchId: 'sugar-lot-1', allocatedQty: 0.2, uom: 'kg', unitRate: 51.8 }]
    }, sugarMaster);
    expect(cleanSugar.uom).toBe('kg');
    expect(cleanSugar.takenQty).toBeCloseTo(0.2, 6);
    expect(cleanSugar.hasAlternateUom).toBe(false);
    expect(cleanSugar.unitRate).toBeCloseTo(51.8, 4);
    expect(cleanSugar.totalCost).toBeCloseTo(10.36, 2);

    const legacyGmSugar = enrichProductRmWithMaster({
      rawMaterialId: sugarMaster.id,
      rawMaterialCode: 'RM-00002',
      takenQty: 200,
      uom: 'gm',
      unitRate: 0.0518,
      allocatedBatches: [{ batchId: 'sugar-lot-1', allocatedQty: 0.2, uom: 'kg', unitRate: 51.8 }]
    }, sugarMaster);
    expect(legacyGmSugar.uom).toBe('kg');
    expect(legacyGmSugar.takenQty).toBeCloseTo(0.2, 6);
    expect(legacyGmSugar.activeEntryMode).toBe('BASE');
    expect(legacyGmSugar.unitRate).toBeCloseTo(51.8, 4);
    expect(legacyGmSugar.totalCost).toBeCloseTo(10.36, 2);

    const corruptKgSugar = enrichProductRmWithMaster({
      rawMaterialId: sugarMaster.id,
      rawMaterialCode: 'RM-00002',
      takenQty: 200,
      uom: 'kg',
      unitRate: 0.0518,
      allocatedBatches: [{ batchId: 'sugar-lot-1', allocatedQty: 0.2, allocatedAltQty: 200, uom: 'kg', unitRate: 51.8 }]
    }, sugarMaster);
    expect(corruptKgSugar.uom).toBe('kg');
    expect(corruptKgSugar.takenQty).toBeCloseTo(0.2, 6);
    expect(corruptKgSugar.baseTakenQty).toBeCloseTo(0.2, 6);
    expect(corruptKgSugar.unitRate).toBeCloseTo(51.8, 4);
    expect(corruptKgSugar.totalCost).toBeCloseTo(10.36, 2);
  });

  test('enrichProductRmWithMaster preserves 0.2 kg base entry when hasAlternateUom is enabled (kg<->gm)', () => {
    const { enrichProductRmWithMaster, resolveProductRmBaseQty } = require('../../src/utils/rmUomNormalize');

    const altEnabledSugar = {
      id: '8dcb12bc-44fe-42f3-b8d5-87496094a071',
      code: 'RM-00002',
      name: 'SUGAR WHITE',
      unitId: 'kg',
      hasAlternateUom: true,
      alternateUom: 'gm',
      conversionFactor: 1000,
      baseUomQty: 1,
      alternateUomQty: 1000,
      ratePerUnit: 60
    };

    const baseEnteredSugar = enrichProductRmWithMaster({
      rawMaterialId: altEnabledSugar.id,
      rawMaterialCode: 'RM-00002',
      takenQty: 0.2,
      qty: 0.2,
      requiredQty: 0.2,
      uom: 'kg',
      unitRate: 51.8,
      allocatedBatches: [{ batchId: 'sugar-lot-1', allocatedQty: 0.2, allocatedAltQty: 200, uom: 'kg', unitRate: 51.8 }]
    }, altEnabledSugar);

    expect(baseEnteredSugar.uom).toBe('kg');
    expect(baseEnteredSugar.activeEntryMode).toBe('BASE');
    expect(baseEnteredSugar.takenQty).toBeCloseTo(0.2, 6);
    expect(baseEnteredSugar.baseTakenQty).toBeCloseTo(0.2, 6);
    expect(baseEnteredSugar.unitRate).toBeCloseTo(51.8, 4);
    expect(baseEnteredSugar.totalCost).toBeCloseTo(10.36, 2);
    expect(resolveProductRmBaseQty(baseEnteredSugar, altEnabledSugar)).toBeCloseTo(0.2, 6);

    const altEnteredRaisin = enrichProductRmWithMaster({
      rawMaterialId: 'raisin-id',
      rawMaterialCode: 'RM-00012',
      takenQty: 83.3,
      uom: 'gm',
      unitRate: 0.47,
      allocatedBatches: [{ batchId: 'raisin-lot-1', allocatedQty: 0.0833, allocatedAltQty: 83.3, uom: 'kg', unitRate: 469.95 }]
    }, {
      ...altEnabledSugar,
      id: 'raisin-id',
      code: 'RM-00012',
      name: 'RAISIN NORMAL DRY',
      ratePerUnit: 469.95
    });

    expect(altEnteredRaisin.uom).toBe('gm');
    expect(altEnteredRaisin.activeEntryMode).toBe('ALT');
    expect(altEnteredRaisin.takenQty).toBeCloseTo(83.3, 3);
    expect(altEnteredRaisin.baseTakenQty).toBeCloseTo(0.0833, 6);
  });
});
