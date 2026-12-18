const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSupplierVendorReport } = require('./supplierVendorReport.service');

function makeMockPrisma() {
  const suppliers = [
    { id: 'sup-1', name: 'Deepam Food Products', phone: '9999999991', gstin: '33AAACD1111A1Z1', status: 'ACTIVE', openingBalance: 0, creditLimit: 100000 },
    { id: 'sup-2', name: 'Dairy Man Engineering', phone: '9999999992', gstin: '33AAACD2222A1Z2', status: 'ACTIVE', openingBalance: 0, creditLimit: 500000 },
    { id: 'sup-3', name: 'Shree Mansarovar', phone: '9999999993', gstin: '33AAACS3333A1Z3', status: 'ACTIVE', openingBalance: 0, creditLimit: 50000 },
    { id: 'sup-4', name: 'Idle Supplier', phone: '9999999994', gstin: '', status: 'ACTIVE', openingBalance: 0, creditLimit: 0 },
  ];

  const rmPOs = [
    {
      id: 'po-1',
      referenceNo: 'PO-0001',
      supplierId: 'sup-1',
      supplier: { id: 'sup-1', name: 'Deepam Food Products', gstin: '33AAACD1111A1Z1', phone: '9999999991' },
      status: 'APPROVED',
      createdAt: '2026-12-01T10:00:00.000Z',
      quantity: 100,
      subtotal: 10000,
      cgst: 250,
      sgst: 250,
      igst: 0,
      otherCharges: 0,
      grandTotal: 10500,
      paidAmount: 6000,
      paymentStatus: 'PARTIALLY_PAID',
      grnReceives: [{ id: 'g1', referenceNo: 'GRN-1' }],
      uom: { abbreviation: 'kg' },
      items: [{ id: 'rm-1', name: 'SMP', quantity: 100, unitPrice: 100, subtotal: 10000, gstPercentage: 5 }],
    },
    {
      id: 'po-2',
      referenceNo: 'PO-0002',
      supplierId: 'sup-3',
      supplier: { id: 'sup-3', name: 'Shree Mansarovar', gstin: '33AAACS3333A1Z3', phone: '9999999993' },
      status: 'APPROVED',
      createdAt: '2026-12-02T10:00:00.000Z',
      quantity: 10,
      subtotal: 4000,
      cgst: 100,
      sgst: 100,
      grandTotal: 4200,
      paidAmount: 4200,
      paymentStatus: 'PAID',
      grnReceives: [{ id: 'g2', referenceNo: 'GRN-2' }],
      uom: { abbreviation: 'kg' },
      items: [{ id: 'rm-2', name: 'Spread', quantity: 10, unitPrice: 400, subtotal: 4000, gstPercentage: 5 }],
    },
  ];

  const assetPOs = [
    {
      id: 'apo-1',
      poNo: 'PO-2026-01',
      poDate: '2026-12-03T10:00:00.000Z',
      vendorCode: 'V-1001',
      vendorName: 'DAIRY MAN ENGINEERING', // Matches sup-2 by normalized name!
      vendorGstin: '33AAACD2222A1Z2',
      vendorPan: 'AAACD2222A',
      subtotal: 100000,
      taxAmount: 18000,
      grandTotal: 118000,
      status: 'Closed',
      items: [{ description: 'Ice Cream Pasteurizer' }],
    },
  ];

  const assets = [
    {
      id: 'ast-1',
      assetId: 'AST-001',
      assetName: 'Pasteurizer 500L',
      category: 'Machinery',
      vendorCode: 'V-1001',
      vendorName: 'Dairy Man Engineering',
      poNo: 'PO-2026-01',
      purchaseDate: '2026-12-05T10:00:00.000Z',
      purchaseCost: 100000,
      capitalizedCost: 100000,
      bookValue: 100000,
      status: 'Active',
    },
  ];

  const expenses = [
    {
      id: 'exp-1',
      expenseNumber: 'EXP-101',
      title: 'Pest Control AMC',
      category: 'MAINTENANCE',
      date: '2026-12-06T10:00:00.000Z',
      isSupplierExpense: true,
      supplierName: 'Freedom Pest Control',
      supplierGstin: '33AAAFP4444A1Z4',
      taxableAmount: 5000,
      cgstAmount: 450,
      sgstAmount: 450,
      igstAmount: 0,
      totalAmount: 5900,
      paidAmount: 0,
      paymentStatus: 'UNPAID',
    },
    {
      id: 'exp-2',
      expenseNumber: 'EXP-102',
      title: 'Tea & Snacks',
      category: 'WELFARE',
      date: '2026-12-07T10:00:00.000Z',
      isSupplierExpense: false,
      taxableAmount: 300,
      totalAmount: 300,
      paidAmount: 300,
      paymentStatus: 'PAID',
    },
  ];

  const invBatches = [
    {
      id: 'ib-1',
      batchNumber: 'BATCH-SPREAD-01',
      rawMaterialId: 'rm-2',
      rawMaterialName: 'Spread',
      supplierId: 'sup-3',
      poId: 'po-2',
      po: { id: 'po-2', referenceNo: 'PO-0002', supplierId: 'sup-3', supplier: { id: 'sup-3', name: 'Shree Mansarovar' } },
      grn: { id: 'g2', referenceNo: 'GRN-2' },
      receivedQty: 10,
      netQty: 7,
      expiryDate: '2025-01-01T00:00:00.000Z', // expired lot!
      uom: { abbreviation: 'kg' },
      createdAt: '2026-12-02T10:00:00.000Z',
    },
  ];

  const rmAdjustments = [
    {
      id: 'adj-1',
      rawMaterialId: 'rm-2',
      type: 'SUBTRACTION',
      quantity: 3,
      notes: 'Damaged in warehouse',
      batches: null,
      createdAt: '2026-12-08T10:00:00.000Z',
      rawMaterial: { id: 'rm-2', code: 'RM-002', name: 'Spread', unitId: 'kg', ratePerUnit: 420 },
      user: { name: 'Admin' },
    },
  ];

  const prodAdjustments = [
    {
      id: 'padj-1',
      productId: 'p-1',
      type: 'SUBTRACTION',
      quantity: 5,
      notes: 'Freezer melt',
      createdAt: '2026-12-09T10:00:00.000Z',
      product: { id: 'p-1', code: 'P101', name: 'Vanilla Bar', salePrice: 20, totalCost: 10 },
      user: { name: 'Supervisor' },
    },
  ];

  return {
    supplier: { findMany: async () => suppliers },
    rawMaterialPO: { findMany: async () => rmPOs },
    auditLog: { findMany: async () => [] },
    assetPO: { findMany: async () => assetPOs },
    assetGRPO: { findMany: async () => [] },
    assetAPInvoice: { findMany: async () => [] },
    asset: { findMany: async () => assets },
    expense: { findMany: async () => expenses },
    rMStockAdjustment: { findMany: async () => rmAdjustments },
    productStockAdjustment: { findMany: async () => prodAdjustments },
    rMWasteItem: { findMany: async () => [] },
    productWastage: { findMany: async () => [] },
    purchaseReturn: { findMany: async () => [] },
    inventoryBatch: { findMany: async () => invBatches },
    rMQuotation: { findMany: async () => [] },
  };
}

test('buildSupplierVendorReport unifies Suppliers, RM POs, Asset POs, Vendor Expenses & traced Adjustments cleanly', async () => {
  const report = await buildSupplierVendorReport(makeMockPrisma(), {
    datePreset: 'all',
    rmInOutPayload: {
      materials: [
        { id: 'rm-1', code: 'RM-001', name: 'SMP', uom: 'kg', rateWithoutTax: 100, rateWithTax: 105 },
        { id: 'rm-2', code: 'RM-002', name: 'Spread', uom: 'kg', rateWithoutTax: 400, rateWithTax: 420 },
      ],
    },
  });

  // 4 master suppliers + 1 virtual expense-only vendor ('Freedom Pest Control') = 5 unified rows!
  assert.equal(report.summary.suppliers.totalRegistered, 4);
  assert.equal(report.summary.suppliers.totalUnifiedVendors, 5);
  assert.equal(report.summary.suppliers.activeTransactingVendors, 4);

  // Combined spend: RM (10500+4200=14700) + Asset (118000) + VendorExp (5900) = 138600
  assert.equal(report.summary.combinedSpend.withTax, 138600);
  assert.equal(report.summary.combinedSpend.topVendor.name, 'Dairy Man Engineering');

  // Top vendor per stream
  assert.equal(report.summary.rawMaterials.topVendor.name, 'Deepam Food Products');
  assert.equal(report.summary.rawMaterials.topVendor.amount, 10500);
  assert.equal(report.summary.rawMaterials.dueAmount, 4500);

  assert.equal(report.summary.assetManagement.topVendor.name, 'Dairy Man Engineering');
  assert.equal(report.summary.assetManagement.topVendor.amount, 118000);
  assert.equal(report.summary.assetManagement.capitalizedCost, 100000);

  assert.equal(report.summary.vendorExpenses.topVendor.name, 'Freedom Pest Control');
  assert.equal(report.summary.vendorExpenses.topVendor.amount, 5900);
  assert.equal(report.summary.allExpenses.withTax, 6200);

  // RM Adjustment traced to Shree Mansarovar via PO-0002 batch + Expired lot value traced
  assert.equal(report.rmAdjustments.length, 1);
  assert.equal(report.rmAdjustments[0].supplierName, 'Shree Mansarovar');
  assert.equal(report.rmAdjustments[0].sourcePoRef, 'PO-0002');
  assert.equal(report.rmAdjustments[0].withTax, 1260);
  assert.equal(report.summary.adjustmentsAndStock.rmLotsExpiredWithTax, 2940); // 7 * 420

  // Product adjustment captured
  assert.equal(report.productAdjustments.length, 1);
  assert.equal(report.productAdjustments[0].costValue, 50);
});
