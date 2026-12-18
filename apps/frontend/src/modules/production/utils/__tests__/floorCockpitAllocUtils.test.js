import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatExactQty,
  formatQtyWithLtr,
  formatMlWithLtr,
} from '../productionCalculation.js';
import { formatQty } from '../productInOutUtils.js';
import {
  replaceAllocationProductOnly,
  migrateProductKeyedStateForSwap,
  resolveLinkedRmQtyPerUnit,
  rescaleAllocatedBatchesForManualQty,
} from '../floorCockpitAllocUtils.js';

describe('Exact unrounded quantity formatting', () => {
  it('displays fractional production and stock quantities without rounding off', () => {
    assert.equal(formatExactQty(3.5), '3.5');
    assert.equal(formatExactQty(3.25), '3.25');
    assert.equal(formatExactQty(1.125), '1.125');
    assert.equal(formatExactQty(126), '126');
    assert.equal(formatExactQty(126.0), '126');

    assert.equal(formatQtyWithLtr(3.5, 'Gallon'), '3.5 Gallon');
    assert.equal(formatQtyWithLtr(126, 'pcs'), '126 pcs');
    assert.equal(formatMlWithLtr(1555, 0), '1,555 ml / 1.555 ltr');

    assert.equal(formatQty(3.5), '3.5');
    assert.equal(formatQty(3.375), '3.375');
    assert.equal(formatQty(4), '4');
  });
});

describe('Floor Cockpit click-to-replace product helper', () => {
  const baseAlloc = {
    seq: 1,
    productId: 'prod-mango',
    productName: 'Mango',
    productCode: 'BG105',
    category: 'Gallon',
    subCategory: 'Classic Cream Gallon',
    productCategory: 'Gallon • Classic Cream Gallon',
    productUom: 'Gallon',
    useMould: false,
    bulkUom: 'Gallon',
    allocatedBaseMl: 10000,
    mouldId: null,
    mouldCode: '',
    mouldName: '',
    capacityMl: 2000,
    cavities: 1,
    trays: 0,
    wasteMode: 'PERCENT',
    wasteValue: 0,
    goodPieces: 6,
    actualYield: 5,
    rejectOutput: 0.5,
    productBatchNo: '260826-MANGO-260826',
    productBatchNoCustomized: false,
    productSerialNo: 'VITTAINDUSTRIES-MANGO-00000001',
    productRms: [
      {
        rmId: 'rm-box',
        rmCode: 'RM-00121',
        rmName: 'GALLON BOX 4LTR',
        uom: 'NOS',
        takenQty: 5,
        unitRate: 14.7,
        totalCost: 73.5,
        allocatedBatches: [
          { batchId: 'lot-box-1', lotNumber: 'BATCH-GALLONBOX4LTR-001', allocatedQty: 5 },
        ],
      },
      {
        rmId: 'rm-mango',
        rmCode: 'RM-00034',
        rmName: 'MANGO',
        uom: 'LITER',
        takenQty: 2,
        unitRate: 217,
        totalCost: 434,
        allocatedBatches: [
          { batchId: 'lot-mango-1', lotNumber: 'BATCH-MANGO-001', allocatedQty: 2 },
        ],
      },
    ],
  };

  it('replaces ONLY product identity fields and preserves all added RMs, batches, mix, and quantities', () => {
    const newProduct = {
      id: 'prod-alphonso',
      name: 'Alphonso Mango',
      code: 'BG301',
      category: { name: 'Gallon' },
      subcategory: { name: 'Premium Bulk' },
      unit: { abbreviation: 'Gallon' },
    };

    const updated = replaceAllocationProductOnly([baseAlloc], 0, newProduct, {
      dayBatchCode: '260826',
      dayProductionDate: '2026-08-26',
      serialPreviewMap: {
        'prod-alphonso': { serialNo: 'VITTAINDUSTRIES-ALPHONSOMANGO-00000002' },
      },
      buildProductBatchNo: (dc, name, dt) => `${dc}-${String(name).toUpperCase().replace(/[^A-Z0-9]/g, '')}-${String(dt).slice(8, 10)}${String(dt).slice(5, 7)}${String(dt).slice(2, 4)}`,
      formatCleanUom: (u, fb) => u || fb,
      resolveCategoryName: (p) => p?.category?.name || p?.category || '',
      resolveSubcategoryName: (p) => p?.subcategory?.name || p?.subcategory || '',
    });

    assert.equal(updated.length, 1);
    const swapped = updated[0];

    // Product identity replaced
    assert.equal(swapped.productId, 'prod-alphonso');
    assert.equal(swapped.productName, 'Alphonso Mango');
    assert.equal(swapped.productCode, 'BG301');
    assert.equal(swapped.category, 'Gallon');
    assert.equal(swapped.subCategory, 'Premium Bulk');
    assert.equal(swapped.productBatchNo, '');
    assert.equal(swapped.productBatchNoCustomized, false);
    assert.equal(swapped.productSerialNo, 'VITTAINDUSTRIES-ALPHONSOMANGO-00000002');

    // Added raw materials, lots, mix volume, and yields remain completely unchanged
    assert.equal(swapped.allocatedBaseMl, 10000);
    assert.equal(swapped.bulkUom, 'Gallon');
    assert.equal(swapped.useMould, false);
    assert.equal(swapped.actualYield, 5);
    assert.equal(swapped.rejectOutput, 0.5);
    assert.equal(swapped.goodPieces, 6);
    assert.deepEqual(swapped.productRms, baseAlloc.productRms);
  });

  it('preserves manually customized batch code during product swap', () => {
    const customAlloc = {
      ...baseAlloc,
      productBatchNo: 'CUSTOM-LOT-99',
      productBatchNoCustomized: true,
    };
    const [swapped] = replaceAllocationProductOnly([customAlloc], 0, {
      id: 'prod-kulfi',
      name: 'Malai Kulfi',
      code: 'K101',
    });
    assert.equal(swapped.productBatchNo, 'CUSTOM-LOT-99');
    assert.equal(swapped.productBatchNoCustomized, true);
    assert.deepEqual(swapped.productRms, customAlloc.productRms);
  });

  it('migrates productId-keyed yield, labour, and stage maps cleanly on product replacement', () => {
    const migrated = migrateProductKeyedStateForSwap(
      'prod-mango',
      { id: 'prod-alphonso', name: 'Alphonso Mango', code: 'BG301' },
      {
        productYields: [{ productId: 'prod-mango', productName: 'Mango', actualGoodOutput: 5 }],
        productLabourMap: { 'prod-mango': 250 },
        productStagesMap: { 'prod-mango': [{ id: 'cf', name: 'CF' }] },
      }
    );

    assert.equal(migrated.productYields[0].productId, 'prod-alphonso');
    assert.equal(migrated.productYields[0].productName, 'Alphonso Mango');
    assert.equal(migrated.productYields[0].actualGoodOutput, 5);
    assert.equal(migrated.productLabourMap['prod-alphonso'], 250);
    assert.equal(migrated.productLabourMap['prod-mango'], undefined);
    assert.equal(migrated.productStagesMap['prod-alphonso'].length, 1);
  });
});

describe('Bulk storage qtyPerUnit precedence and manual quantity override', () => {
  it('prefers edited qtyPerUnit (1) over stale legacy quantityPerUnit (0.5)', () => {
    const blk2000LinkedRm = {
      uom: 'Nos',
      code: 'RM-00121',
      name: 'GALLON BOX 4LTR',
      qtyPerUnit: 1,
      quantityPerUnit: 0.5,
      rawMaterialId: '4f823044-38ac-4d48-8761-de9bcb3caf5e',
    };
    assert.equal(resolveLinkedRmQtyPerUnit(blk2000LinkedRm), 1);
    assert.equal(resolveLinkedRmQtyPerUnit({ quantityPerUnit: 0.5 }), 0.5);
    assert.equal(resolveLinkedRmQtyPerUnit({}), 1);
  });

  it('rescales single-lot allocated batch cleanly when manually changing 2.5 -> 5', () => {
    const existingLots = [
      {
        batchId: 'lot-box-2',
        lotNumber: 'BATCH-GALLONBOX4LTR-002',
        allocatedQty: 2.5,
        availableQty: 428,
        remainingQty: 425.5,
        unitRate: 14.89,
        allocatedAmount: 37.23,
        uom: 'Nos',
      },
    ];
    const scaled = rescaleAllocatedBatchesForManualQty(existingLots, 5, 5, {
      baseUom: 'Nos',
      isAlt: false,
      baseRate: 14.89,
    });
    assert.equal(scaled.length, 1);
    assert.equal(scaled[0].allocatedQty, 5);
    assert.equal(scaled[0].remainingQty, 423);
    assert.equal(scaled[0].allocatedAmount, 74.45);
  });
});
