const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildLabReports,
  computeLabInventoryStatus,
  normalizeQcStatus,
} = require('./labReports.service');

test('computeLabInventoryStatus classifies expired, critical, low stock, and sufficient items', () => {
  const refNow = new Date('2026-12-10T00:00:00.000Z');
  assert.equal(
    computeLabInventoryStatus({ expiryDate: '2026-12-01T00:00:00.000Z', currentStock: 50, minimumStockLevel: 10 }, refNow),
    'EXPIRED'
  );
  assert.equal(
    computeLabInventoryStatus({ expiryDate: '2027-12-01T00:00:00.000Z', currentStock: 0, minimumStockLevel: 10 }, refNow),
    'CRITICAL'
  );
  assert.equal(
    computeLabInventoryStatus({ expiryDate: '2027-12-01T00:00:00.000Z', currentStock: 5, minimumStockLevel: 10 }, refNow),
    'LOW_STOCK'
  );
  assert.equal(
    computeLabInventoryStatus({ expiryDate: null, currentStock: 25, minimumStockLevel: 10 }, refNow),
    'SUFFICIENT'
  );
});

test('normalizeQcStatus resolves pass, fail, partial, exempt, and pending states uniformly', () => {
  assert.equal(normalizeQcStatus('Pass', 'approved', null), 'APPROVED');
  assert.equal(normalizeQcStatus('Partial Pass', 'approved', null), 'APPROVED');
  assert.equal(normalizeQcStatus('Partial Pass', '', null), 'PARTIAL');
  assert.equal(normalizeQcStatus('Fail', 'rejected', null), 'REJECTED');
  assert.equal(normalizeQcStatus('', '', 'EXEMPT'), 'EXEMPT');
  assert.equal(normalizeQcStatus('', '', 'PENDING'), 'PENDING');
});

test('buildLabReports unifies GRN exemptions, pending RM tests, lab categories, lab stock/usage & Production QC Queue', async () => {
  const mockPrisma = {
    gRNReceive: {
      findMany: async () => [
        {
          id: 'grn-exempt-1',
          referenceNo: 'GRN-0001',
          poId: 'po-1',
          receivedDate: new Date('2026-12-01T10:00:00.000Z'),
          createdAt: new Date('2026-12-01T10:00:00.000Z'),
          status: 'LAB_APPROVED',
          inventoryStatus: 'UPLOADED',
          isExempt: true,
          isShortDelivery: false,
          deliveryType: 'FULL',
          invoiceNumber: 'INV-100',
          challanNumber: null,
          receiver: { id: 'u1', name: 'Receiver A' },
          items: [
            { id: 'gi-1', rmId: 'RM-001', rmName: 'Sugar', expectedQty: 100, actualReceivedQty: 100, rejectedQty: 0, returnQty: 0, labTestRequired: false },
          ],
          po: {
            id: 'po-1',
            referenceNo: 'PO-001',
            name: 'Sugar',
            status: 'APPROVED',
            quantity: 100,
            subtotal: 5000,
            orderTax: 250,
            cgst: 125,
            sgst: 125,
            igst: 0,
            otherCharges: 0,
            shipping: 0,
            discount: 0,
            grandTotal: 5250,
            supplier: { id: 's1', name: 'Sweet Co' },
            uom: { name: 'Kilogram', abbreviation: 'kg' },
          },
          inventoryBatches: [{ id: 'ib-1', batchNumber: 'B1', receivedQty: 100, sampleQty: 0, netQty: 100, wastedQty: 0, status: 'AVAILABLE' }],
          purchaseReturns: [],
          labTest: null,
        },
        {
          id: 'grn-pending-2',
          referenceNo: 'GRN-0002',
          poId: 'po-2',
          receivedDate: new Date('2026-12-02T10:00:00.000Z'),
          createdAt: new Date('2020-01-01T00:00:00.000Z'), // >24h old -> urgent
          status: 'PENDING_LAB',
          inventoryStatus: 'NOT_UPLOADED',
          isExempt: false,
          isShortDelivery: false,
          deliveryType: 'FULL',
          invoiceNumber: 'INV-200',
          challanNumber: 'CH-1',
          receiver: { id: 'u1', name: 'Receiver A' },
          items: [
            { id: 'gi-2', rmId: 'RM-002', rmName: 'Milk Raw', expectedQty: 50, actualReceivedQty: 50, rejectedQty: 0, returnQty: 0, labTestRequired: true },
          ],
          po: {
            id: 'po-2',
            referenceNo: 'PO-002',
            name: 'Milk Raw',
            status: 'APPROVED',
            quantity: 50,
            subtotal: 2500,
            orderTax: 0,
            cgst: 0,
            sgst: 0,
            igst: 0,
            otherCharges: 0,
            shipping: 0,
            discount: 0,
            grandTotal: 2500,
            supplier: { id: 's2', name: 'Dairy Farm' },
            uom: { name: 'Liter', abbreviation: 'Ltr' },
          },
          inventoryBatches: [],
          purchaseReturns: [],
          labTest: null,
        },
        {
          id: 'grn-tested-3',
          referenceNo: 'GRN-0003',
          poId: 'po-3',
          receivedDate: new Date('2026-12-03T10:00:00.000Z'),
          createdAt: new Date('2026-12-03T10:00:00.000Z'),
          status: 'LAB_APPROVED',
          inventoryStatus: 'UPLOADED',
          isExempt: false,
          isShortDelivery: false,
          deliveryType: 'FULL',
          invoiceNumber: 'INV-300',
          challanNumber: null,
          receiver: { id: 'u1', name: 'Receiver A' },
          items: [
            { id: 'gi-3', rmId: 'RM-003', rmName: 'Butter Raw', expectedQty: 20, actualReceivedQty: 20, rejectedQty: 0, returnQty: 0, labTestRequired: true },
          ],
          po: {
            id: 'po-3',
            referenceNo: 'PO-003',
            name: 'Butter Raw',
            status: 'APPROVED',
            quantity: 20,
            subtotal: 9000,
            orderTax: 1080,
            cgst: 540,
            sgst: 540,
            igst: 0,
            otherCharges: 0,
            shipping: 0,
            discount: 0,
            grandTotal: 10080,
            supplier: { id: 's2', name: 'Dairy Farm' },
            uom: { name: 'Kilogram', abbreviation: 'kg' },
          },
          inventoryBatches: [{ id: 'ib-3', batchNumber: 'B3', receivedQty: 19.5, sampleQty: 0.5, netQty: 19.5, wastedQty: 0, status: 'AVAILABLE' }],
          purchaseReturns: [],
          labTest: {
            id: 'lt-3',
            status: 'APPROVED',
            overallDecision: 'APPROVED',
            sampleQty: 0.5,
            testedBy: 'u2',
            tester: { id: 'u2', name: 'Lab Analyst' },
            rmLabCategory: { id: 'cat-1', name: 'Fat RM', code: 'FAT_RM' },
            createdAt: new Date('2026-12-03T11:00:00.000Z'),
            approvedAt: new Date('2026-12-03T12:00:00.000Z'),
            labNotes: 'All parameters nominal',
            overrideReason: null,
            labUsages: [{ id: 'u-1', labItem: { id: 'li-1', name: 'H2SO4', uom: 'ml', itemCategory: 'CHEMICAL' } }],
            testResults: [
              {
                id: 'tr-3',
                rmId: 'RM-003',
                rmName: 'Butter Raw',
                needTesting: true,
                passed: true,
                rmLabCategoryId: 'cat-1',
                categoryParams: { 'Fat %': '82%', 'Peroxide': '0' },
                expiryDate: new Date('2027-06-01T00:00:00.000Z'),
                testNotes: 'Passed Gerber fat test',
                createdAt: new Date('2026-12-03T11:00:00.000Z'),
              },
            ],
          },
        },
      ],
    },
    rMLabCategory: {
      findMany: async () => [
        {
          id: 'cat-1',
          code: 'FAT_RM',
          name: 'Fat RM',
          status: 'ACTIVE',
          labTests: ['Fat %', 'FFA', 'Peroxide Value'],
          acceptableResults: 'Fat > 80%',
          rmExamples: 'Butter, Cream',
          requiredResults: [{ id: 'rr-1', paramName: 'Fat %', paramUnit: '%', acceptableMin: 80, acceptableMax: 85 }],
          _count: { grnLabTests: 1 },
          updatedAt: new Date('2026-11-01T00:00:00.000Z'),
        },
      ],
    },
    labInventoryItem: {
      findMany: async () => [
        {
          id: 'li-1',
          name: 'Gerber Sulphuric Acid',
          itemCategory: 'CHEMICAL',
          currentStock: 4,
          minimumStockLevel: 10,
          uom: 'ml',
          supplierName: 'ChemLab Co',
          invoiceNumber: 'CL-12',
          batchLotNumber: 'LOT-A',
          storageCondition: 'ROOM_TEMP',
          expiryDate: new Date('2028-01-01T00:00:00.000Z'),
          adder: { id: 'u2', name: 'Lab Analyst' },
          usages: [{ id: 'lu-1', quantityUsed: 12, dateUsed: new Date('2026-12-03T11:00:00.000Z') }],
          createdAt: new Date('2026-10-01T00:00:00.000Z'),
        },
      ],
    },
    labInventoryUsage: {
      findMany: async () => [
        {
          id: 'lu-1',
          labItemId: 'li-1',
          quantityUsed: 12,
          dateUsed: new Date('2026-12-03T11:00:00.000Z'),
          labItem: { id: 'li-1', name: 'Gerber Sulphuric Acid', uom: 'ml', itemCategory: 'CHEMICAL' },
          user: { id: 'u2', name: 'Lab Analyst' },
          labTest: {
            id: 'lt-3',
            grn: { id: 'grn-tested-3', referenceNo: 'GRN-0003' },
            testResults: [{ rmId: 'RM-003', rmName: 'Butter Raw', passed: true, needTesting: true }],
          },
        },
      ],
    },
    labRMTest: { findMany: async () => [] },
    labProductionTestNew: {
      findMany: async () => [
        {
          id: 'pt-1',
          productionBatchId: 'pb-1',
          result: 'Pass',
          action: 'approved',
          qcNotes: 'Texture and safety approved',
          qcParams: { texture: 'Smooth', taste: 'Rich', safety: 'Pass' },
          expiryDate: new Date('2027-12-05T00:00:00.000Z'),
          createdAt: new Date('2026-12-05T12:00:00.000Z'),
          tester: { id: 'u2', name: 'QC Officer' },
          batch: {
            id: 'pb-1',
            referenceNo: 'PROD-001',
            batchNo: 'B-001',
            status: 'Completed',
            productionType: 'STANDARD',
            quantity: 200,
            goodQuantity: 196,
            rejectedQuantity: 4,
            scrapQuantity: 0,
            qcStatus: 'APPROVED',
            subTotal: 4000,
            cgst: 100,
            sgst: 100,
            igst: 0,
            grandTotal: 4200,
            totalCost: 4000,
            product: { id: 'p-1', code: 'P101', name: 'Vanilla Stick', unit: { abbreviation: 'pcs', name: 'Pieces' } },
          },
        },
      ],
    },
    labProductionTest: { findMany: async () => [] },
    productionBatchNew: {
      findMany: async () => [
        {
          id: 'pb-1',
          referenceNo: 'PROD-001',
          batchNo: 'B-001',
          status: 'Completed',
          productionType: 'STANDARD',
          startDate: new Date('2026-12-05T08:00:00.000Z'),
          completeDate: new Date('2026-12-05T12:00:00.000Z'),
          mfd: new Date('2026-12-05T00:00:00.000Z'),
          expiryDate: new Date('2027-12-05T00:00:00.000Z'),
          quantity: 200,
          goodQuantity: 196,
          rejectedQuantity: 4,
          scrapQuantity: 0,
          qcStatus: 'APPROVED',
          quarantineStock: 0,
          labTestRequired: true,
          subTotal: 4000,
          cgst: 100,
          sgst: 100,
          igst: 0,
          grandTotal: 4200,
          totalCost: 4000,
          updatedAt: new Date('2026-12-05T12:00:00.000Z'),
          createdAt: new Date('2026-12-05T08:00:00.000Z'),
          product: { id: 'p-1', code: 'P101', name: 'Vanilla Stick', unit: { abbreviation: 'pcs', name: 'Pieces' } },
        },
        {
          id: 'pb-2',
          referenceNo: 'PROD-002',
          batchNo: 'B-002',
          status: 'Lab Test In Progress',
          productionType: 'STANDARD',
          startDate: new Date('2026-12-06T08:00:00.000Z'),
          completeDate: null,
          mfd: new Date('2026-12-06T00:00:00.000Z'),
          expiryDate: null,
          quantity: 100,
          goodQuantity: 100,
          rejectedQuantity: 0,
          scrapQuantity: 0,
          qcStatus: 'PENDING',
          quarantineStock: 100,
          labTestRequired: true,
          subTotal: 2000,
          cgst: 0,
          sgst: 0,
          igst: 0,
          grandTotal: 2000,
          totalCost: 2000,
          updatedAt: new Date('2026-12-06T12:00:00.000Z'),
          createdAt: new Date('2026-12-06T08:00:00.000Z'),
          product: { id: 'p-2', code: 'P102', name: 'Mango Bar', unit: { abbreviation: 'pcs', name: 'Pieces' } },
        },
      ],
    },
    $queryRawUnsafe: async (sql) => {
      if (sql.includes('FROM production_batches')) {
        return [
          { id: 'pb-1', qc_status: 'APPROVED', quarantine_stock: 0, lab_test_required: true },
          { id: 'pb-2', qc_status: 'PENDING', quarantine_stock: 100, lab_test_required: true },
        ];
      }
      if (sql.includes('FROM production_batch_days')) {
        return [
          {
            id: 'd-2',
            batch_id: 'pb-2',
            day_no: 1,
            day_label: 'Day 1',
            production_date: '2026-12-06',
            day_batch_code: '061226',
            status: 'COMPLETED',
            qc_status: 'PENDING',
            lab_test_required: true,
            total_output_qty: 100,
            total_rejected_qty: 0,
            base_rm_cost: 1200,
            product_rm_cost: 800,
            day_grand_total: 2000,
          },
        ];
      }
      return [];
    },
  };

  const report = await buildLabReports(mockPrisma, { datePreset: 'all' });

  // GRNs & Tax breakdown
  assert.equal(report.summary.grns.totalGrns, 3);
  assert.equal(report.summary.grns.exemptGrns, 1);
  assert.equal(report.summary.grns.pendingLabGrns, 1);
  assert.equal(report.summary.grns.approvedGrns, 2);
  assert.equal(report.summary.grns.withoutTax, 16500);
  assert.equal(report.summary.grns.gstTax, 1330);
  assert.equal(report.summary.grns.withTax, 17830);
  assert.equal(report.summary.grns.totalSampleQty, 0.5);

  // Pending RM Queue & Urgent flagging
  assert.equal(report.summary.rmLab.pendingQueueCount, 1);
  assert.equal(report.summary.rmLab.urgentPendingCount, 1);
  assert.equal(report.pendingRmTests[0].referenceNo, 'GRN-0002');

  // RM Lab Results
  assert.equal(report.summary.rmLab.completedTestsCount, 1);
  assert.equal(report.summary.rmLab.testedMaterialsCount, 1);
  assert.equal(report.rmLabResultItems[0].rmLabCategoryName, 'Fat RM');
  assert.match(report.rmLabResultItems[0].parametersSummary, /Fat %: 82%/);

  // Lab Categories & Lab Inventory + Usages
  assert.equal(report.summary.categories.totalCategories, 1);
  assert.equal(report.summary.categories.totalParametersDefined, 3);
  assert.equal(report.summary.categories.requiredSpecRulesCount, 1);
  assert.equal(report.summary.labInventory.totalItems, 1);
  assert.equal(report.summary.labInventory.lowStockCount, 1);
  assert.equal(report.summary.labInventory.totalQuantityConsumed, 12);

  // Production QC Queue & Tax breakdown
  assert.equal(report.summary.productionQc.pendingQueueCount, 1);
  assert.equal(report.productionQcQueue[0].referenceNo, 'PROD-002');
  assert.equal(report.summary.productionQc.evaluatedTestsCount, 1);
  assert.equal(report.summary.productionQc.passedCount, 1);
  assert.equal(report.summary.productionQc.quarantineQty, 100);
  assert.equal(report.summary.productionQc.withoutTax, 6000);
  assert.equal(report.summary.productionQc.gstTax, 200);
  assert.equal(report.summary.productionQc.withTax, 6200);
});
