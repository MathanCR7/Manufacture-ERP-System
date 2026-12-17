const test = require('node:test');
const assert = require('node:assert/strict');
const { buildOverallAuditReport } = require('./overallAuditReport.service');

test('buildOverallAuditReport reconciles PO (incl. deleted), RM, Production, Product Stock & Sales accurately', async () => {
  const mockRmInOutPayload = {
    summary: { totalMaterials: 1, totalCurrentStock: 10, totalValuationWithTax: 1050 },
    materials: [
      {
        id: 'rm-1',
        code: 'RM-00001',
        name: 'MILK RAW',
        category: 'Pre Mix Ingredients',
        uom: 'liter',
        currentStock: 10,
        inProgressStock: 2,
        availableStock: 8,
        periodInQty: 50,
        periodOutQty: 40,
        rateWithoutTax: 100,
        rateWithTax: 105,
        gstPercentage: 5,
        valueWithoutTax: 1000,
        taxValue: 50,
        valueWithTax: 1050,
        status: 'OPTIMAL',
        valuationBreakdown: {
          purchased: { qty: 50, withoutTax: 5000, tax: 250, total: 5250 },
          consumed: { qty: 40, withoutTax: 4000, tax: 200, total: 4200 },
          available: { qty: 8, withoutTax: 800, tax: 40, total: 840 },
          closing: { qty: 10, withoutTax: 1000, tax: 50, total: 1050 },
        },
        allPurchaseOrders: [],
      },
    ],
    allTransactions: [
      { id: 't1', rawMaterialId: 'rm-1', type: 'PROD_USAGE', quantity: 35, referenceNo: 'PROD20261127-0001' },
    ],
  };

  const mockPrisma = {
    rawMaterialPO: {
      findMany: async () => [
        {
          id: 'po-1',
          referenceNo: 'PO-000001',
          rmId: 'RM-00001',
          name: 'MILK RAW',
          quantity: 50,
          amount: 5250,
          subtotal: 5000,
          orderTax: 0,
          cgst: 125,
          sgst: 125,
          igst: 0,
          otherCharges: 0,
          shipping: 0,
          discount: 0,
          roundOff: 0,
          grandTotal: 5250,
          paidAmount: 5250,
          status: 'APPROVED',
          paymentStatus: 'PAID',
          deliveredStatus: 'RECEIVED',
          deletedAt: null,
          createdAt: new Date('2026-11-01T10:00:00Z'),
          expectedDelivery: new Date('2026-11-02T10:00:00Z'),
          supplier: { id: 'sup-1', name: 'MILK RAVI', gstin: '33AAA', phone: '999' },
          uom: { abbreviation: 'liter', name: 'liter' },
          grnReceives: [{ id: 'g1', referenceNo: 'GRN-000001', receivedDate: new Date('2026-11-01T12:00:00Z') }],
          purchaseReturns: [],
          items: [{ id: 'rm-1', rmId: 'RM-00001', name: 'MILK RAW', quantity: 50, unitPrice: 100, subtotal: 5000, gstPercentage: 5, gstApplicable: true }],
        },
        {
          id: 'po-del',
          referenceNo: 'PO-000002',
          rmId: 'RM-00001',
          name: 'MILK RAW',
          quantity: 20,
          amount: 2000,
          subtotal: 2000,
          orderTax: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          otherCharges: 0,
          shipping: 0,
          discount: 0,
          roundOff: 0,
          grandTotal: 2000,
          paidAmount: 0,
          status: 'DELETED',
          paymentStatus: 'UNPAID',
          deliveredStatus: 'PENDING',
          deletedAt: new Date('2026-11-03T10:00:00Z'),
          createdAt: new Date('2026-11-02T10:00:00Z'),
          expectedDelivery: null,
          supplier: { id: 'sup-1', name: 'MILK RAVI', gstin: '33AAA', phone: '999' },
          uom: { abbreviation: 'liter', name: 'liter' },
          grnReceives: [],
          purchaseReturns: [],
          items: [],
        },
      ],
    },
    auditLog: { findMany: async () => [] },
    rMCategory: { count: async () => 5 },
    rMWasteItem: {
      findMany: async () => [
        {
          id: 'w1',
          rawMaterialId: 'rm-1',
          quantity: 2,
          remarks: 'Spoiled',
          createdAt: new Date('2026-11-05T10:00:00Z'),
          waste: { id: 'hw1', referenceNo: 'WST-001', date: new Date('2026-11-05T10:00:00Z'), note: 'Spill', totalLoss: 210 },
          rawMaterial: { id: 'rm-1', code: 'RM-00001', name: 'MILK RAW', unitId: 'liter', ratePerUnit: 100 },
        },
      ],
    },
    rMStockAdjustment: {
      findMany: async () => [
        {
          id: 'adj-1',
          rawMaterialId: 'rm-1',
          type: 'SUBTRACTION',
          quantity: 3,
          notes: 'Leakage',
          createdAt: new Date('2026-11-06T10:00:00Z'),
          rawMaterial: { id: 'rm-1', code: 'RM-00001', name: 'MILK RAW', unitId: 'liter', ratePerUnit: 100 },
          user: { id: 'u1', name: 'Admin' },
        },
      ],
    },
    inventoryBatch: {
      findMany: async () => [
        {
          id: 'ib-1',
          batchNumber: 'BATCH-MILKRAW-001',
          rawMaterialId: 'rm-1',
          rawMaterialName: 'MILK RAW',
          receivedQty: 50,
          netQty: 10,
          poId: 'po-1',
          expiryDate: null,
          createdAt: new Date('2026-11-01T12:00:00Z'),
          po: { id: 'po-1', referenceNo: 'PO-000001', createdAt: new Date('2026-11-01T10:00:00Z'), supplier: { name: 'MILK RAVI' } },
          grn: { id: 'g1', referenceNo: 'GRN-000001', receivedDate: new Date('2026-11-01T12:00:00Z') },
          uom: { abbreviation: 'liter', name: 'liter' },
        },
      ],
    },
    customerOrderItem: { findMany: async () => [] },
    customerOrder: {
      findMany: async () => [
        {
          id: 'ord-inv',
          docNo: 'INV0001262712',
          referenceNo: 'CO-000001',
          type: 'Invoice',
          status: 'Delivered',
          isSample: false,
          orderMode: 'STANDARD',
          deletedAt: null,
          createdAt: new Date('2026-11-10T10:00:00Z'),
          deliveryDate: new Date('2026-11-10T10:00:00Z'),
          customerId: 'c1',
          customerName: 'SRIDHAR',
          customerPhone: '9876543210',
          totalSubtotal: 1000,
          cgst: 25,
          sgst: 25,
          igst: 0,
          freight: 0,
          roundOff: 0,
          grandTotal: 1050,
          amountPaid: 1050,
          totalCost: 600,
          paymentStatus: 'PAID',
          customer: { id: 'c1', name: 'SRIDHAR', phone: '9876543210', gstin: 'URP', creditLimit: 0 },
          sourceOrder: null,
          childOrders: [],
          items: [{ id: 'i1', productId: 'p1', quantity: 10, unitPrice: 100, subtotal: 1000, gstRate: 5, cost: 600 }],
        },
        {
          id: 'ord-qt',
          docNo: 'QT0001262712',
          referenceNo: 'CO-000002',
          type: 'Quotation',
          status: 'Quotation',
          isSample: false,
          orderMode: 'STANDARD',
          deletedAt: null,
          createdAt: new Date('2026-11-11T10:00:00Z'),
          deliveryDate: null,
          customerId: 'c1',
          customerName: 'SRIDHAR',
          totalSubtotal: 500,
          cgst: 12.5,
          sgst: 12.5,
          igst: 0,
          freight: 0,
          roundOff: 0,
          grandTotal: 525,
          amountPaid: 0,
          totalCost: 300,
          customer: { id: 'c1', name: 'SRIDHAR', phone: '9876543210', gstin: 'URP', creditLimit: 0 },
          sourceOrder: null,
          childOrders: [],
          items: [{ id: 'i2', productId: 'p1', quantity: 5, unitPrice: 100, subtotal: 500, gstRate: 5, cost: 300 }],
        },
      ],
    },
    salesReturn: {
      findMany: async () => [
        {
          id: 'sr-1',
          returnNo: 'SR-000001',
          invoiceId: 'ord-inv',
          reason: 'Melted',
          refundMethod: 'Cash',
          refundAmount: 210,
          status: 'Completed',
          createdAt: new Date('2026-11-12T10:00:00Z'),
          order: {
            id: 'ord-inv',
            docNo: 'INV0001262712',
            customerId: 'c1',
            customerName: 'SRIDHAR',
            customer: { id: 'c1', name: 'SRIDHAR', phone: '9876543210' },
            items: [{ productId: 'p1', unitPrice: 100, gstRate: 5, subtotal: 1000, quantity: 10 }],
          },
          items: [{ id: 'sri-1', productId: 'p1', quantity: 2, condition: 'Damaged', unitPrice: 100 }],
        },
      ],
    },
    customer: {
      findMany: async () => [{ id: 'c1', name: 'SRIDHAR', phone: '9876543210', gstin: 'URP', creditLimit: 0, status: 'ACTIVE', createdAt: new Date() }],
    },
    finishedProduct: { findMany: async () => [] },
    productCategory: { findMany: async () => [] },
    productSubcategory: { findMany: async () => [] },
    productionBatchNew: { findMany: async () => [] },
    productWastage: { findMany: async () => [] },
    productStockMovement: { findMany: async () => [] },
    $queryRawUnsafe: async (sql) => {
      if (String(sql).includes('FROM production_batches pb')) {
        return [
          {
            id: 'b1',
            reference_no: 'PROD20261127-0001',
            batch_no: 'PROD20261127-0001',
            production_type: 'STANDARD',
            status: 'Completed',
            qc_status: 'EXEMPT',
            quantity: 100,
            good_quantity: 90,
            rejected_quantity: 2,
            scrap_quantity: 0,
            sub_total: 3500,
            grand_total: 4200,
            cost_per_unit: 46.67,
            labour_total_cost: 500,
            labour_count: 2,
            eb_total_cost: 200,
            eb_units_kwh: 20,
            overhead_amt: 0,
            wastage_amt: 0,
            merged_pre_evap_ml: 50000,
            evaporation_rate_pct: 10,
            evaporation_loss_ml: 5000,
            net_post_evap_mix_ml: 45000,
            remaining_mix_balance_ml: 0,
            day_count: 1,
          },
        ];
      }
      if (String(sql).includes('FROM production_batch_days')) {
        return [
          {
            batch_id: 'b1',
            day_count: 1,
            base_rm_cost: 2500,
            product_rm_cost: 1000,
            eb_total_cost: 200,
            eb_units_kwh: 20,
            labour_total_cost: 500,
            overhead_amt: 0,
            day_grand_total: 4200,
            total_output_qty: 90,
            total_rejected_qty: 2,
          },
        ];
      }
      if (String(sql).includes('FROM production_batch_rm_line')) {
        return [{ batch_id: 'b1', base_line_count: 1, base_line_cost: 2500 }];
      }
      return [];
    },
    $queryRaw: async () => [],
  };

  const result = await buildOverallAuditReport(mockPrisma, {
    rmInOutPayload: mockRmInOutPayload,
  });

  // 1. Purchase Orders checks
  assert.equal(result.purchaseOrders.summary.activeCount, 1);
  assert.equal(result.purchaseOrders.summary.deletedCount, 1);
  assert.equal(result.purchaseOrders.summary.active.exclTax, 5000);
  assert.equal(result.purchaseOrders.summary.active.tax, 250);
  assert.equal(result.purchaseOrders.summary.active.withTax, 5250);
  assert.equal(result.purchaseOrders.summary.deleted.withTax, 2000);

  // 2. Raw Materials checks
  assert.equal(result.rawMaterials.summary.totalIn.qty, 50);
  assert.equal(result.rawMaterials.summary.wip.qty, 2);
  assert.equal(result.rawMaterials.summary.productionUsed.qty, 35);
  assert.equal(result.rawMaterials.summary.wastage.qty, 2);
  assert.equal(result.rawMaterials.summary.adjustments.netQty, -3);
  assert.equal(result.rawMaterials.summary.lotTotals.usedWithTax, 4200);
  assert.equal(result.rawMaterials.summary.lotTotals.remWithTax, 1050);

  // 3. Standard Production checks
  assert.equal(result.production.summary.totalBatches, 1);
  assert.equal(result.production.summary.totalBaseMixCost, 2500);
  assert.equal(result.production.summary.totalAddedRmCost, 1000);
  assert.equal(result.production.summary.totalEbCost, 200);
  assert.equal(result.production.summary.totalLabourCost, 500);
  assert.equal(result.production.summary.totalGrandCost, 4200);

  // 4 & 5. Sales & Returns checks
  assert.equal(result.sales.summary.invoices.count, 1);
  assert.equal(result.sales.summary.invoices.withTax, 1050);
  assert.equal(result.sales.summary.invoices.costAmount, 600);
  assert.equal(result.sales.summary.invoices.profitAmount, 400);
  assert.equal(result.sales.summary.quotations.open.count, 1);
  assert.equal(result.sales.summary.returns.count, 1);
  assert.equal(result.sales.summary.returns.withTax, 210);
  assert.equal(result.sales.summary.netRevenue.withTax, 840);

  // 6. All section & cross-module chart datasets checks
  assert(Array.isArray(result.charts.poStatusBreakdownChart) && result.charts.poStatusBreakdownChart.length > 0);
  assert(Array.isArray(result.charts.poBySupplierTop10) && result.charts.poBySupplierTop10[0].name === 'MILK RAVI');
  assert(Array.isArray(result.charts.rmLifecycleComparison) && result.charts.rmLifecycleComparison.length >= 6);
  assert(Array.isArray(result.charts.rmTopUsedLotsChart) && result.charts.rmTopUsedLotsChart.length > 0);
  assert(Array.isArray(result.charts.prodBatchComparisonChart) && result.charts.prodBatchComparisonChart.length === 1);
  assert(Array.isArray(result.charts.productionCostCompositionChart) && result.charts.productionCostCompositionChart.length === 5);
  assert(Array.isArray(result.charts.productLifecycleComparison) && result.charts.productLifecycleComparison.length >= 4);
  assert(Array.isArray(result.charts.salesFunnelChart) && result.charts.salesFunnelChart.length >= 4);
  assert(Array.isArray(result.charts.salesCustomerTop10) && result.charts.salesCustomerTop10[0].name === 'SRIDHAR');
  assert(Array.isArray(result.charts.gstTaxPositionChart) && result.charts.gstTaxPositionChart.length >= 6);
});
