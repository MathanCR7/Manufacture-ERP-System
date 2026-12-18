import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatVendorStreamsLabel,
  normalizeSupplierVendorPayload,
} from '../supplierVendorReportUtils.js';

test('formatVendorStreamsLabel formats unified stream keys cleanly', () => {
  assert.equal(formatVendorStreamsLabel([]), 'Master Only');
  assert.equal(formatVendorStreamsLabel(['RM_PO', 'ASSET', 'EXPENSE', 'RM_ADJ']), 'RM PO · Asset · Expense · RM Adj');
});

test('normalizeSupplierVendorPayload handles empty and hydrated payloads safely', () => {
  const empty = normalizeSupplierVendorPayload(null);
  assert.equal(empty.periodLabel, 'All Time');
  assert.equal(empty.summary.suppliers.totalRegistered, 0);
  assert.equal(empty.summary.combinedSpend.withTax, 0);
  assert.deepEqual(empty.vendors, []);

  const hydrated = normalizeSupplierVendorPayload({
    periodLabel: 'This Month',
    summary: {
      suppliers: { totalRegistered: 92, activeTransactingVendors: 41, totalUnifiedVendors: 92 },
      combinedSpend: { exclTax: 4495706.51, taxAmt: 783125.72, withTax: 5389912, topVendor: { name: 'DAIRY MAN ENGINEERING', amount: 1888000 } },
      rawMaterials: { activeCount: 43, withTax: 541277, topVendor: { name: 'DEEPAM FOOD PRODUCTS', amount: 77280 } },
      assetManagement: { poCount: 5, assetsCount: 33, withTax: 4805963 },
      vendorExpenses: { count: 17, withTax: 42672 },
    },
    vendors: [{ key: '1', name: 'DAIRY MAN ENGINEERING', combinedWithTax: 1888000 }],
  });

  assert.equal(hydrated.summary.suppliers.totalRegistered, 92);
  assert.equal(hydrated.summary.combinedSpend.topVendor.name, 'DAIRY MAN ENGINEERING');
  assert.equal(hydrated.summary.rawMaterials.topVendor.name, 'DEEPAM FOOD PRODUCTS');
  assert.equal(hydrated.summary.assetManagement.assetsCount, 33);
  assert.equal(hydrated.summary.vendorExpenses.count, 17);
  assert.equal(hydrated.vendors.length, 1);
});
