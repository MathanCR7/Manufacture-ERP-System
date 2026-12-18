import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findCatalogItemForQuotedItem,
  resolveUomForQuotedItem,
  resolveGstForQuotedItem,
  resolveQuotationPrefillItems,
} from '../../modules/purchase/utils/quotationPoPrefillUtils.js';

const MOCK_CATALOG = [
  {
    id: 'a521934e-6fda-4af6-abab-1d190701d7c0',
    code: 'RM-00006',
    name: 'BUTTER RAW',
    itemType: 'RAW_MATERIAL',
    categoryName: 'Pre Mix Ingredients',
    unitId: 'kg',
    displayUom: 'kg',
  },
  {
    id: 'ni-001',
    code: 'NI-001',
    name: 'COOLING FAN BLOWER',
    itemType: 'NON_INVENTORY',
    categoryName: 'Spares',
    unitId: 'pcs',
    displayUom: 'pcs',
  },
];

const MOCK_UOMS = [
  { id: 'uom-kg', name: 'KG', abbreviation: 'KG' },
  { id: 'uom-pcs', name: 'pcs', abbreviation: 'pcs' },
  { id: 'uom-ltr', name: 'liter', abbreviation: 'liter' },
];

test('resolveQuotationPrefillItems resolves BUTTER RAW from RM catalog and preserves 5% GST -> Rs 48,300 total', () => {
  // Simulate exact legacy RMQuotationPage prefill object (materialId, materialCode, materialName, unit, gstRate)
  const quotedItems = [
    {
      materialId: 'a521934e-6fda-4af6-abab-1d190701d7c0',
      materialName: 'BUTTER RAW',
      materialCode: 'RM-00006',
      itemType: 'RAW_MATERIAL',
      category: 'Pre Mix Ingredients',
      quantity: 100,
      unit: 'kg',
      unitPrice: 460,
      gstApplicable: true,
      gstRate: 5,
      lineTotal: 46000,
    },
  ];

  const resolved = resolveQuotationPrefillItems(quotedItems, MOCK_CATALOG, MOCK_UOMS);
  assert.equal(resolved.length, 1);
  const item = resolved[0];

  assert.equal(item.id, 'a521934e-6fda-4af6-abab-1d190701d7c0');
  assert.equal(item.rmId, 'RM-00006');
  assert.equal(item.name, 'BUTTER RAW');
  assert.equal(item.itemType, 'RAW_MATERIAL');
  assert.equal(item.category, 'Pre Mix Ingredients');
  assert.equal(item.uomId, 'uom-kg');
  assert.equal(item.uomLabel, 'KG');
  assert.equal(item.quantity, 100);
  assert.equal(item.unitPrice, 460);
  assert.equal(item.subtotal, 46000);
  assert.equal(item.gstApplicable, true);
  assert.equal(item.gstPercentage, 5);
  assert.equal(item.gstPercent, 5);
  assert.equal(item.batches[0].batchNumber, 'BATCH-BUTTERRAW-001');
  assert.equal(item.batches[0].quantity, 100);

  // Financial math check: 46000 + 5% (2300 = 1150 CGST + 1150 SGST) = 48300
  const gstAmount = item.subtotal * (item.gstPercentage / 100);
  const cgst = gstAmount / 2;
  const sgst = gstAmount / 2;
  const grandTotal = Math.round(item.subtotal + gstAmount);
  assert.equal(cgst, 1150);
  assert.equal(sgst, 1150);
  assert.equal(grandTotal, 48300);
});

test('resolveQuotationPrefillItems resolves Non-Inventory items, code fallback, and 0% GST cleanly', () => {
  const quotedItems = [
    {
      materialId: 'non-existent-id',
      materialCode: 'NI-001',
      materialName: 'Old Name',
      itemType: 'NON_INVENTORY',
      quantity: 2,
      unit: 'pcs',
      unitPrice: 1500,
      gstApplicable: true,
      gstRate: 0,
    },
  ];

  const resolved = resolveQuotationPrefillItems(quotedItems, MOCK_CATALOG, MOCK_UOMS);
  assert.equal(resolved[0].id, 'ni-001');
  assert.equal(resolved[0].rmId, 'NI-001');
  assert.equal(resolved[0].name, 'COOLING FAN BLOWER');
  assert.equal(resolved[0].itemType, 'NON_INVENTORY');
  assert.equal(resolved[0].uomId, 'uom-pcs');
  assert.equal(resolved[0].uomLabel, 'PCS');
  assert.equal(resolved[0].gstApplicable, true);
  assert.equal(resolved[0].gstPercentage, 0);
  assert.equal(resolved[0].subtotal, 3000);
});

test('findCatalogItemForQuotedItem and resolveUomForQuotedItem handle name fallback & gstApplicable=false', () => {
  const matched = findCatalogItemForQuotedItem({ materialName: 'butter raw' }, MOCK_CATALOG);
  assert.equal(matched?.code, 'RM-00006');

  const uom = resolveUomForQuotedItem({}, matched, MOCK_UOMS);
  assert.equal(uom.uomId, 'uom-kg');
  assert.equal(uom.uomLabel, 'KG');

  const gstExempt = resolveGstForQuotedItem({ gstApplicable: false, gstRate: 18 }, matched);
  assert.deepEqual(gstExempt, { gstApplicable: false, gstPercentage: 0 });
});
