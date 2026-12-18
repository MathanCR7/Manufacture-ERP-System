const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSalesReports } = require('./sales_reports.service');

function makeMockPrisma() {
  const orders = [
    // 1. Tax Invoice (with batchAllocationsData lot link + GST)
    {
      id: 'ord-inv-1',
      docNo: 'INV0001',
      referenceNo: 'INV0001',
      type: 'Invoice',
      status: 'Delivered',
      orderMode: 'INVOICE',
      orderSource: 'INTERNAL',
      isSample: false,
      createdAt: '2026-12-10T10:00:00.000Z',
      customerId: 'cust-1',
      customer: { id: 'cust-1', name: 'Alpha Foods', phone: '9999999999', gstin: '33AAA', customerType: 'B2B', creditLimit: 50000 },
      totalSubtotal: 1000,
      cgst: 25,
      sgst: 25,
      igst: 0,
      freight: 0,
      packingCharges: 0,
      loadingCharges: 0,
      otherCharges: 0,
      discountValue: 0,
      roundOff: 0,
      grandTotal: 1050,
      amountPaid: 600,
      paymentStatus: 'PARTIAL',
      childOrders: [],
      items: [
        {
          id: 'it-1',
          productId: 'prod-1',
          productName: 'Kesar Malai',
          quantity: 50,
          unitPrice: 20,
          subtotal: 1000,
          gstRate: 5,
          cost: 0,
          batchAllocationsData: [{ lotId: 'lot-1', batchId: 'pb-1', quantity: 50 }],
          batchAllocations: [],
          product: { id: 'prod-1', code: 'P101', name: 'Kesar Malai', salePrice: 20, totalCost: 10, category: { name: 'Kulfi' }, uom: { abbreviation: 'pcs' } },
        },
      ],
    },
    // 2. Sample Order (₹0 billing, real production cost ₹500 incl tax -> ₹475 excl tax + ₹25 tax)
    {
      id: 'ord-smp-1',
      docNo: 'SMP0001',
      referenceNo: 'SMP0001',
      type: 'Sample Order',
      status: 'Delivered',
      orderMode: 'SAMPLE',
      orderSource: 'INTERNAL',
      isSample: true,
      createdAt: '2026-12-11T10:00:00.000Z',
      customerId: 'cust-1',
      customer: { id: 'cust-1', name: 'Alpha Foods', phone: '9999999999', customerType: 'B2B' },
      totalSubtotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: 0,
      totalCost: 0,
      amountPaid: 0,
      paymentStatus: 'NOT_APPLICABLE',
      childOrders: [],
      items: [
        {
          id: 'it-smp-1',
          productId: 'prod-1',
          productName: 'Kesar Malai',
          quantity: 25,
          unitPrice: 0,
          subtotal: 0,
          gstRate: 5,
          cost: 0,
          batchAllocationsData: [{ lotId: 'lot-1', batchId: 'pb-1', quantity: 25 }],
          batchAllocations: [],
          product: { id: 'prod-1', code: 'P101', name: 'Kesar Malai', salePrice: 20, totalCost: 10, category: { name: 'Kulfi' }, uom: { abbreviation: 'pcs' } },
        },
      ],
    },
    // 3. Standard Sales Order (Open / Ready to Invoice with RM Packing Item)
    {
      id: 'ord-so-1',
      docNo: 'SO0001',
      referenceNo: 'SO0001',
      type: 'Sales Order',
      status: 'Ready to Invoice',
      orderMode: 'STANDARD',
      orderSource: 'CUSTOMER_PORTAL',
      isSample: false,
      createdAt: '2026-12-12T10:00:00.000Z',
      customerId: 'cust-2',
      customer: { id: 'cust-2', name: 'Beta Retail', customerType: 'RETAIL' },
      totalSubtotal: 600,
      cgst: 27,
      sgst: 27,
      igst: 0,
      packingCharges: 100,
      roundOff: 0,
      grandTotal: 654,
      amountPaid: 0,
      paymentStatus: 'PENDING',
      childOrders: [],
      items: [
        {
          id: 'it-so-1',
          productId: 'prod-1',
          productName: 'Kesar Malai',
          quantity: 20,
          unitPrice: 25,
          subtotal: 500,
          gstRate: 5,
          cost: 0,
          batchAllocationsData: [],
          batchAllocations: [],
          product: { id: 'prod-1', code: 'P101', name: 'Kesar Malai', salePrice: 25, totalCost: 10, category: { name: 'Kulfi' }, uom: { abbreviation: 'pcs' } },
        },
        {
          id: 'it-so-pkg',
          rawMaterialId: 'rm-pkg-1',
          productName: 'THERMOCOL BOX',
          isPackingCharge: true,
          quantity: 1,
          unitPrice: 100,
          subtotal: 100,
          gstRate: 18,
          cost: 118,
          batchAllocationsData: [{ batchId: 'ib-1', quantity: 1 }],
          batchAllocations: [],
          rawMaterial: { id: 'rm-pkg-1', code: 'RM-99', name: 'THERMOCOL BOX', unitId: 'pcs', gstPercentage: 18, ratePerUnit: 118 },
        },
      ],
    },
    // 4. Open Quotation
    {
      id: 'ord-qt-1',
      docNo: 'QT0001',
      referenceNo: 'QT0001',
      type: 'Quotation',
      status: 'Quotation',
      orderMode: 'QUOTATION',
      isSample: false,
      createdAt: '2026-12-09T10:00:00.000Z',
      customerId: 'cust-2',
      customer: { id: 'cust-2', name: 'Beta Retail', customerType: 'RETAIL' },
      totalSubtotal: 400,
      cgst: 10,
      sgst: 10,
      igst: 0,
      roundOff: 0,
      grandTotal: 420,
      amountPaid: 0,
      paymentStatus: 'PENDING',
      childOrders: [],
      items: [
        {
          id: 'it-qt-1',
          productId: 'prod-1',
          productName: 'Kesar Malai',
          quantity: 20,
          unitPrice: 20,
          subtotal: 400,
          gstRate: 5,
          cost: 0,
          batchAllocationsData: [],
          batchAllocations: [],
          product: { id: 'prod-1', code: 'P101', name: 'Kesar Malai', salePrice: 20, totalCost: 10, uom: { abbreviation: 'pcs' } },
        },
      ],
    },
    // 5. Converted Quotation (Superseded by SO0001)
    {
      id: 'ord-qt-conv',
      docNo: 'QT0000',
      referenceNo: 'QT0000',
      type: 'Quotation',
      status: 'Converted',
      isSample: false,
      createdAt: '2026-12-08T10:00:00.000Z',
      customerId: 'cust-2',
      customer: { id: 'cust-2', name: 'Beta Retail', customerType: 'RETAIL' },
      totalSubtotal: 500,
      cgst: 12.5,
      sgst: 12.5,
      grandTotal: 525,
      amountPaid: 0,
      paymentStatus: 'PENDING',
      childOrders: [{ id: 'ord-so-1', docNo: 'SO0001', type: 'Sales Order', status: 'Ready to Invoice' }],
      items: [],
    },
    // 6. POS Bill
    {
      id: 'ord-pos-1',
      docNo: 'POS0001',
      referenceNo: 'POS0001',
      type: 'POS',
      status: 'Delivered',
      isSample: false,
      createdAt: '2026-12-13T10:00:00.000Z',
      customerName: 'Walk-in',
      totalSubtotal: 200,
      cgst: 5,
      sgst: 5,
      grandTotal: 210,
      amountPaid: 210,
      paymentStatus: 'PAID',
      childOrders: [],
      items: [
        {
          id: 'it-pos-1',
          productId: 'prod-1',
          productName: 'Kesar Malai',
          quantity: 10,
          unitPrice: 20,
          subtotal: 200,
          gstRate: 5,
          cost: 0,
          batchAllocationsData: [{ lotId: 'lot-1', batchId: 'pb-1', quantity: 10 }],
          batchAllocations: [],
          product: { id: 'prod-1', code: 'P101', name: 'Kesar Malai', salePrice: 20, totalCost: 10, uom: { abbreviation: 'pcs' } },
        },
      ],
    },
  ];

  return {
    customerOrder: { findMany: async () => orders },
    salesReturn: {
      findMany: async () => [
        {
          id: 'ret-1',
          returnNo: 'RET-01',
          invoiceId: 'ord-inv-1',
          status: 'Completed',
          refundAmount: 105,
          reason: 'Damaged pack',
          refundMethod: 'Cash',
          createdAt: '2026-12-14T10:00:00.000Z',
          order: { docNo: 'INV0001', customerId: 'cust-1', customer: { id: 'cust-1', name: 'Alpha Foods' }, items: [{ productId: 'prod-1', unitPrice: 20, gstRate: 5 }] },
          items: [{ productId: 'prod-1', quantity: 5, unitPrice: 20, condition: 'DAMAGED', product: { id: 'prod-1', code: 'P101', name: 'Kesar Malai' } }],
        },
      ],
    },
    customer: {
      findMany: async () => [
        { id: 'cust-1', name: 'Alpha Foods', phone: '9999999999', gstin: '33AAA', customerType: 'B2B', creditLimit: 50000 },
        { id: 'cust-2', name: 'Beta Retail', phone: '8888888888', gstin: null, customerType: 'RETAIL', creditLimit: 0 },
      ],
    },
    finishedProduct: {
      findMany: async () => [
        { id: 'prod-1', code: 'P101', name: 'Kesar Malai', salePrice: 20, totalCost: 10, cgst: 2.5, sgst: 2.5, igst: 0, category: { name: 'Kulfi' }, uom: { abbreviation: 'pcs' } },
      ],
    },
    rawMaterialPO: {
      findMany: async () => [
        {
          id: 'po-pkg-1',
          referenceNo: 'PO-0009',
          status: 'APPROVED',
          quantity: 1,
          subtotal: 100,
          cgst: 9,
          sgst: 9,
          grandTotal: 118,
          items: [{ id: 'rm-pkg-1', rmId: 'rm-pkg-1', quantity: 1, unitPrice: 100, subtotal: 100, gstPercentage: 18, gstApplicable: true }],
        },
      ],
    },
    inventoryBatch: {
      findMany: async () => [
        { id: 'ib-1', batchNumber: 'BATCH-PKG-1', poId: 'po-pkg-1', rmId: 'rm-pkg-1', rawMaterialName: 'THERMOCOL BOX' },
      ],
    },
    productStockMovement: { findMany: async () => [] },
    $queryRawUnsafe: async (sql) => {
      if (sql.includes('finished_product_stock_lots')) {
        return [{ id: 'lot-1', batch_id: 'pb-1', product_id: 'prod-1', product_batch_no: 'B1', initial_qty: 200, remaining_qty: 115, unit_cost: 10 }];
      }
      if (sql.includes('production_batch_day_outputs')) {
        return [{ batch_id: 'pb-1', product_id: 'prod-1', product_batch_no: 'B1', actual_yield: 200, total_cost: 2000, unit_cost: 10, product_rms: [] }];
      }
      if (sql.includes('production_batches')) {
        return [{ id: 'pb-1', reference_no: 'PROD-1', sub_total: 1500, grand_total: 2000, labour_total_cost: 500, eb_total_cost: 0, overhead_amt: 0 }];
      }
      if (sql.includes('production_batch_rm_line')) {
        // RM input cost 1500 includes ₹100 RM GST -> batch exclRatio = (2000 - 100) / 2000 = 0.95 (so ₹10/pc = ₹9.50 excl + ₹0.50 tax!)
        return [{ batch_id: 'pb-1', raw_material_id: 'rm-base-1', total_cost: 1500 }];
      }
      return [];
    },
  };
}

test('buildSalesReports computes complete document stages, Sample Orders Cost, and Excl/GST/With-Tax Cost & Sales', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sales-rep-'));
  const auditFile = path.join(tmpDir, 'deleted.jsonl');
  fs.writeFileSync(
    auditFile,
    JSON.stringify({
      auditId: 'DEL-AUDIT-1',
      deletedAtIso: '2026-12-13T12:00:00.000Z',
      documentType: 'Quotation',
      orderId: 'ord-del-99',
      docNo: 'QT9999',
      customerName: 'Gamma Stores',
      grandTotal: 315,
      deletedBy: { name: 'Admin' },
      reason: 'Customer cancelled',
      stockImpact: { waitingQtyRemoved: 15 },
      recordSnapshot: { createdAt: '2026-12-10T09:00:00.000Z', totalSubtotal: 300, cgst: 7.5, sgst: 7.5, grandTotal: 315, totalCost: 150 },
    }) + '\n',
    'utf8'
  );

  const mockRmPayload = {
    materials: [
      { id: 'rm-base-1', rateWithoutTax: 140, rateWithTax: 150, gstPercentage: 7.14 }, // tax ratio = 10/150 -> on 1500 RM = 100 tax!
      { id: 'rm-pkg-1', code: 'RM-99', name: 'THERMOCOL BOX', rateWithoutTax: 100, rateWithTax: 118, gstPercentage: 18 },
    ],
  };

  try {
    const report = await buildSalesReports(makeMockPrisma(), {
      datePreset: 'all',
      deletedAuditFilePath: auditFile,
      rmInOutPayload: mockRmPayload,
    });

    // 1. Invoices + POS Revenue OUT (INV0001 ₹1050 + POS0001 ₹210 = ₹1260; Qty 60; Cost = 60 * 10 = ₹600 with tax, ₹570 excl tax, ₹30 tax)
    assert.equal(report.summary.invoicesAndPos.count, 2);
    assert.equal(report.summary.invoicesAndPos.exclGst, 1200);
    assert.equal(report.summary.invoicesAndPos.gstAmt, 60);
    assert.equal(report.summary.invoicesAndPos.withGst, 1260);
    assert.equal(report.summary.invoicesAndPos.paidAmount, 810);
    assert.equal(report.summary.invoicesAndPos.dueAmount, 450);
    assert.equal(report.summary.invoicesAndPos.costWithTax, 600);
    assert.equal(report.summary.invoicesAndPos.costExclTax, 570);
    assert.equal(report.summary.invoicesAndPos.costTaxAmt, 30);
    assert.equal(report.summary.invoicesAndPos.profitAmount, 600); // 1200 exclGst - 600 costWithTax

    // 2. Sample Orders (SMP0001: ₹0 billing, 25 pcs -> Cost = ₹250 with tax, ₹237.50 excl tax, ₹12.50 tax; Notional MRP = 25*20=500 excl, 525 incl)
    assert.equal(report.summary.sampleOrders.count, 1);
    assert.equal(report.summary.sampleOrders.qty, 25);
    assert.equal(report.summary.sampleOrders.withGst, 0);
    assert.equal(report.summary.sampleOrders.exclGst, 0);
    assert.equal(report.summary.sampleOrders.costWithTax, 250);
    assert.equal(report.summary.sampleOrders.costExclTax, 237.5);
    assert.equal(report.summary.sampleOrders.costTaxAmt, 12.5);
    assert.equal(report.summary.sampleOrders.notionalExclGst, 500);
    assert.equal(report.summary.sampleOrders.notionalWithGst, 525);

    // 3. Standard Sales Order SO0001 (Chocolate ₹500 + Thermocol RM ₹100 = ₹600 excl, ₹54 GST = ₹654; Cost = 20*10=200 + 118 = 318 with tax, 190+100=290 excl, 10+18=28 tax)
    assert.equal(report.summary.salesOrders.open.count, 1);
    assert.equal(report.summary.salesOrders.open.exclGst, 600);
    assert.equal(report.summary.salesOrders.open.gstAmt, 54);
    assert.equal(report.summary.salesOrders.open.withGst, 654);
    assert.equal(report.summary.salesOrders.open.costWithTax, 318);
    assert.equal(report.summary.salesOrders.open.costExclTax, 290);
    assert.equal(report.summary.salesOrders.open.costTaxAmt, 28);

    // 4. Quotations (1 open ₹420, 1 converted ₹525 -> 50% conversion)
    assert.equal(report.summary.quotations.open.count, 1);
    assert.equal(report.summary.quotations.converted.count, 1);
    assert.equal(report.summary.quotations.conversionRatePct, 50);

    // 5. Deleted audit file & Sales Returns & Net Revenue
    assert.equal(report.deletedAuditRecords.length, 1);
    assert.equal(report.deletedAuditRecords[0].docNo, 'QT9999');
    assert.equal(report.summary.returns.count, 1);
    assert.equal(report.summary.returns.withTax, 105);
    assert.equal(report.summary.netRevenueAfterReturns.withGst, 1155); // 1260 - 105
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
