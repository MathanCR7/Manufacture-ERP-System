const svc = require('../../src/modules/finance/gstLedger.service');

function buildMockDb(fixtures = {}) {
  const {
    rmPos = [],
    assetPos = [],
    assetPoItems = [],
    assetApInvoices = [],
    assetApItems = [],
    expenses = [],
    purchaseReturns = [],
    orders = [],
    orderItems = [],
    salesReturns = [],
    salesReturnItems = [],
    paymentAllocations = [],
    rawMaterials = [],
  } = fixtures;

  return {
    rawMaterial: {
      findMany: jest.fn(async () => rawMaterials),
    },
    $queryRawUnsafe: jest.fn(async (sql) => {
      const q = String(sql);
      if (q.includes('FROM company_details')) return [{ company_gstin: '33ABBFV9667J1ZL', state_code: '33' }];
      if (q.includes('FROM "RawMaterialPO"')) return rmPos;
      if (q.includes('FROM asset_ap_invoices')) return assetApInvoices;
      if (q.includes('FROM asset_ap_invoice_items')) return assetApItems;
      if (q.includes('FROM asset_pos')) return assetPos;
      if (q.includes('FROM asset_po_items')) return assetPoItems;
      if (q.includes('FROM "Expense"')) return expenses;
      if (q.includes('FROM "PurchaseReturn"')) return purchaseReturns;
      if (q.includes('FROM customer_orders co')) return orders;
      if (q.includes('FROM customer_order_items')) return orderItems;
      if (q.includes('FROM sales_returns sr')) return salesReturns;
      if (q.includes('FROM sales_return_items')) return salesReturnItems;
      if (q.includes('FROM payment_allocations')) return paymentAllocations;
      return [];
    }),
  };
}

describe('GST Rate-Wise Ledger Service (TallyPrime Model)', () => {
  test('classifies Exempted, Nil Rated, Non-GST, 0% GST, and GST Unavailable without conflation', () => {
    expect(svc.classifyTaxBucket({ rawRate: null, taxPaise: 0 }).rateKey).toBe('UNAVAILABLE');
    expect(svc.classifyTaxBucket({ gstApplicable: false, rawRate: 18, hasValidGstinOrInvoice: false }).rateKey).toBe('UNAVAILABLE');
    expect(svc.classifyTaxBucket({ gstApplicable: false, rawRate: 0, hasValidGstinOrInvoice: true }).rateKey).toBe('EXEMPT');
    expect(svc.classifyTaxBucket({ explicitTaxability: 'NIL_RATED', rawRate: 0 }).rateKey).toBe('NIL_RATED');
    expect(svc.classifyTaxBucket({ explicitTaxability: 'NON_GST', rawRate: 0 }).rateKey).toBe('NON_GST');
    expect(svc.classifyTaxBucket({ gstApplicable: true, rawRate: 0, hasValidGstinOrInvoice: true }).rateKey).toBe('GST_0');
    expect(svc.classifyTaxBucket({ explicitTaxability: 'ZERO_RATED', rawRate: 0 }).rateKey).toBe('ZERO_RATED');

    const slab5 = svc.classifyTaxBucket({ gstApplicable: true, rawRate: 5, taxPaise: 500, isInterState: false });
    expect(slab5.rateKey).toBe('GST_5');
    expect(slab5.cgstRate).toBe(2.5);
    expect(slab5.sgstRate).toBe(2.5);
    expect(slab5.igstRate).toBe(5);
  });

  test('resolves Indian Financial Year (April 1 to March 31), Month, and Custom Date ranges accurately', () => {
    expect(svc.getIndianFinYear('2026-04-01')).toBe('2026-27');
    expect(svc.getIndianFinYear('2027-02-15')).toBe('2026-27');
    expect(svc.getIndianFinYear('2026-03-31')).toBe('2025-26');

    const nov26 = svc.resolveDateFilterWindow({ financialYear: '2026-27', month: '11' });
    expect(nov26.from).toBe('2026-11-01');
    expect(nov26.to).toBe('2026-11-30');

    const feb27 = svc.resolveDateFilterWindow({ financialYear: '2026-27', month: '2' });
    expect(feb27.from).toBe('2027-02-01');
    expect(feb27.to).toBe('2027-02-28');

    const fyAll = svc.resolveDateFilterWindow({ financialYear: '2025-26', month: 'ALL' });
    expect(fyAll.from).toBe('2025-04-01');
    expect(fyAll.to).toBe('2026-03-31');

    const custom = svc.resolveDateFilterWindow({ quickFilter: 'CUSTOM', from: '2026-08-01', to: '2026-08-31' });
    expect(custom.from).toBe('2026-08-01');
    expect(custom.to).toBe('2026-08-31');
  });

  test('consolidates Intrastate (CGST+SGST) and Interstate (IGST) under single GST rate & separates classifications', async () => {
    const db = buildMockDb({
      rmPos: [
        // 1. Local purchase 5% (CGST 2.5% + SGST 2.5%)
        {
          id: 'po-1', referenceNo: 'PO-001', rmId: 'RM-1', name: 'Sugar', quantity: 10, amount: 10500,
          status: 'APPROVED', deletedAt: null, createdAt: '2026-11-05T10:00:00Z', supplierId: 's1',
          supplier_invoice_no: 'SUP-1', supplier_invoice_date: '2026-11-05T00:00:00Z',
          subtotal: 10000, order_tax: 0, discount: 0, shipping: 0, other_charges: 0,
          cgst: 250, sgst: 250, igst: 0, grand_total: 10500, paymentStatus: 'PAID',
          party_name: 'Local Vendor', party_gstin: '33AAAAA0000A1Z5', party_state_code: '33',
          items: [{ name: 'Sugar', hsnCode: '1701', quantity: 10, subtotal: 10000, gstApplicable: true, gstPercentage: 5 }],
        },
        // 2. Interstate purchase 5% IGST
        {
          id: 'po-2', referenceNo: 'PO-002', rmId: 'RM-2', name: 'Sticks', quantity: 10, amount: 10500,
          status: 'APPROVED', deletedAt: null, createdAt: '2026-11-10T10:00:00Z', supplierId: 's2',
          supplier_invoice_no: 'SUP-2', supplier_invoice_date: '2026-11-10T00:00:00Z',
          subtotal: 10000, order_tax: 0, discount: 0, shipping: 0, other_charges: 0,
          cgst: 0, sgst: 0, igst: 500, grand_total: 10500, paymentStatus: 'UNPAID',
          party_name: 'Karnataka Vendor', party_gstin: '29BBBBB0000B1Z5', party_state_code: '29',
          items: [{ name: 'Sticks', hsnCode: '4421', quantity: 10, subtotal: 10000, gstApplicable: true, gstPercentage: 5 }],
        },
        // 3. Multi-rate PO (18% + 5% in same voucher)
        {
          id: 'po-3', referenceNo: 'PO-003', rmId: 'RM-3', name: 'Mixed Supply', quantity: 2, amount: 2230,
          status: 'APPROVED', deletedAt: null, createdAt: '2026-11-12T10:00:00Z', supplierId: 's1',
          supplier_invoice_no: 'SUP-3', supplier_invoice_date: '2026-11-12T00:00:00Z',
          subtotal: 2000, order_tax: 0, discount: 0, shipping: 0, other_charges: 0,
          cgst: 115, sgst: 115, igst: 0, grand_total: 2230, paymentStatus: 'PAID',
          party_name: 'Local Vendor', party_gstin: '33AAAAA0000A1Z5', party_state_code: '33',
          items: [
            { name: 'Essence', hsnCode: '3302', quantity: 1, subtotal: 1000, gstApplicable: true, gstPercentage: 18 },
            { name: 'Jelly', hsnCode: '2106', quantity: 1, subtotal: 1000, gstApplicable: true, gstPercentage: 5 },
          ],
        },
        // 4. Exempted PO + Nil Rated PO + Non-GST PO + 0% PO
        {
          id: 'po-4', referenceNo: 'PO-004', rmId: 'RM-4', name: 'Special Tax', quantity: 4, amount: 4000,
          status: 'APPROVED', deletedAt: null, createdAt: '2026-11-14T10:00:00Z', supplierId: 's1',
          supplier_invoice_no: 'SUP-4', supplier_invoice_date: '2026-11-14T00:00:00Z',
          subtotal: 4000, order_tax: 0, discount: 0, shipping: 0, other_charges: 0,
          cgst: 0, sgst: 0, igst: 0, grand_total: 4000, paymentStatus: 'PAID',
          party_name: 'Local Vendor', party_gstin: '33AAAAA0000A1Z5', party_state_code: '33',
          items: [
            { name: 'Exempt Item', quantity: 1, subtotal: 1000, taxability: 'EXEMPTED', gstPercentage: 0 },
            { name: 'Nil Item', quantity: 1, subtotal: 1000, taxability: 'NIL_RATED', gstPercentage: 0 },
            { name: 'Petrol', quantity: 1, subtotal: 1000, taxability: 'NON_GST', gstPercentage: 0 },
            { name: 'Zero Slab', quantity: 1, subtotal: 1000, gstApplicable: true, gstPercentage: 0 },
          ],
        },
      ],
      expenses: [
        // 5. GST Unavailable expense (missing GST info)
        {
          id: 'exp-1', expenseNumber: 'EXP-001', title: 'Petty Cash Tea', amount: 500, category: 'Welfare',
          date: '2026-11-15T00:00:00Z', isSupplierExpense: false, taxableAmount: 500, gstPercentage: 0,
          cgstAmount: 0, sgstAmount: 0, igstAmount: 0, totalAmount: 500, isInterState: false, hsnSacCode: null,
          paymentStatus: 'PAID',
        },
        // 6. 18% Supplier Expense
        {
          id: 'exp-2', expenseNumber: 'EXP-002', title: 'Repair Service', amount: 1180, category: 'Maintenance',
          date: '2026-11-16T00:00:00Z', isSupplierExpense: true, supplierName: 'Tech Fix', supplierGstin: '33CCCCC0000C1Z5',
          invoiceNo: 'TF-9', taxableAmount: 1000, gstPercentage: 18, cgstAmount: 90, sgstAmount: 90, igstAmount: 0,
          totalAmount: 1180, isInterState: false, hsnSacCode: '9987', paymentStatus: 'PAID',
        },
      ],
      orders: [
        // 7. Local Sale 5% (Invoice)
        {
          id: 'ord-inv-1', reference_no: 'INV-001', doc_no: 'INV-001', type: 'Invoice', status: 'Delivered',
          created_at: '2026-11-08T10:00:00Z', customer_id: 'c1', customer_name: 'TN Buyer',
          tax_reg_no: '33DDDDD0000D1Z5', tax_type: 'Intra-State', seller_state_code: '33', buyer_state_code: '33',
          total_subtotal: 15000, cgst: 375, sgst: 375, igst: 0, grand_total: 15750, collect_tax: true, payment_status: 'PAID',
        },
        // 8. Interstate Sale 5% + 18% Freight (Invoice)
        {
          id: 'ord-inv-2', reference_no: 'INV-002', doc_no: 'INV-002', type: 'Invoice', status: 'Delivered',
          created_at: '2026-11-18T10:00:00Z', customer_id: 'c2', customer_name: 'KA Buyer',
          tax_reg_no: '29EEEEE0000E1Z5', tax_type: 'Inter-State', seller_state_code: '33', buyer_state_code: '29',
          total_subtotal: 10000, freight: 1000, freight_gst: true,
          internal_note: '[[ANCILLARY_TAX_CODES:{"freightTaxCode":"IGST18"}]]',
          cgst: 0, sgst: 0, igst: 680, grand_total: 11680, collect_tax: true, payment_status: 'PENDING',
        },
        // 9. Converted Sales Order (must NOT duplicate INV-001!) + Cancelled Sales Order + Quotation (must be excluded)
        {
          id: 'ord-so-conv', reference_no: 'SO-CONV', doc_no: 'SO-CONV', type: 'Sales Order', status: 'Invoiced',
          created_at: '2026-11-01T10:00:00Z', customer_id: 'c1', customer_name: 'TN Buyer',
          total_subtotal: 15000, cgst: 375, sgst: 375, igst: 0, grand_total: 15750,
        },
      ],
      orderItems: [
        { id: 'oi-1', order_id: 'ord-inv-1', product_name: 'Vanilla 4L', hsn_code: '2105', gst_rate: 5, quantity: 30, unit_price: 500, subtotal: 15000 },
        { id: 'oi-2', order_id: 'ord-inv-2', product_name: 'Strawberry 4L', hsn_code: '2105', gst_rate: 5, quantity: 20, unit_price: 500, subtotal: 10000 },
        { id: 'oi-3', order_id: 'ord-so-conv', product_name: 'Vanilla 4L', hsn_code: '2105', gst_rate: 5, quantity: 30, unit_price: 500, subtotal: 15000 },
      ],
      purchaseReturns: [
        {
          id: 'pr-1', referenceNo: 'PR-001', poId: 'po-1', grnId: 'grn-1', returnQty: 2, uom: 'KG',
          returnReason: 'DAMAGE', returnDate: '2026-11-20T00:00:00Z', debitNoteNumber: 'DN-001',
          status: 'ACKNOWLEDGED', po_ref: 'PO-001', po_igst: 0, party_name: 'Local Vendor', party_gstin: '33AAAAA0000A1Z5',
          items: [{ name: 'Sugar', hsnCode: '1701', returnQty: 2, unitPrice: 1000, subtotal: 2000, gstApplicable: true, gstPercentage: 5 }],
        },
      ],
      salesReturns: [
        {
          id: 'sr-1', return_no: 'CN-001', invoice_id: 'ord-inv-1', reason: 'Spoilage', refund_method: 'Credit Note',
          refund_amount: 1050, status: 'Completed', created_at: '2026-11-22T00:00:00Z',
          inv_doc_no: 'INV-001', tax_type: 'Intra-State', buyer_state_code: '33', seller_state_code: '33',
          party_name: 'TN Buyer', party_gstin: '33DDDDD0000D1Z5', customer_id: 'c1',
        },
      ],
      salesReturnItems: [
        {
          id: 'sri-1', return_id: 'sr-1', product_id: 'p1', quantity: 2, unit_price: 500, refund_amount: 1050,
          prod_name: 'Vanilla 4L', gst_rate: 5, hsn_code: '2105', uom_name: 'Ltr',
        },
      ],
    });

    const summary = await svc.getGstLedgerSummary({ financialYear: '2026-27', month: '11' }, db);

    // Must consolidate intrastate & interstate 5% into ONE "GST @ 5%" bucket without duplicate categories
    const gst5 = summary.classifications.find((c) => c.rateKey === 'GST_5');
    expect(gst5).toBeDefined();
    expect(gst5.cgstRate).toBe(2.5);
    expect(gst5.sgstRate).toBe(2.5);
    expect(gst5.igstRate).toBe(5);
    // Purchase side: PO-001 (10000) + PO-002 (10000) + PO-003 5% split (1000) - PR-001 (2000) = 19000 taxable
    expect(gst5.purchaseTaxableAmount).toBe(19000);
    // Sales side: INV-001 (15000) + INV-002 5% split (10000) - CN-001 (1000) = 24000 taxable
    expect(gst5.salesTaxableAmount).toBe(24000);

    // Distinct non-taxable buckets must NOT be merged into GST_0
    expect(summary.classifications.find((c) => c.rateKey === 'GST_0').totalTaxableAmount).toBe(1000);
    expect(summary.classifications.find((c) => c.rateKey === 'EXEMPT').totalTaxableAmount).toBe(1000);
    expect(summary.classifications.find((c) => c.rateKey === 'NIL_RATED').totalTaxableAmount).toBe(1000);
    expect(summary.classifications.find((c) => c.rateKey === 'NON_GST').totalTaxableAmount).toBe(1000);
    expect(summary.classifications.find((c) => c.rateKey === 'UNAVAILABLE').totalTaxableAmount).toBe(500);

    // Transaction listing for 5%: checks multi-rate non-duplication, Dr/Cr returns, search & pagination
    const txns5 = await svc.getGstLedgerTransactions({ gstRate: '5', financialYear: '2026-27', month: '11', page: 1, limit: 25 }, db);
    // PO-001, PO-002, PO-003, PR-001 (4 purchase/return) + INV-001, INV-002, CN-001 (3 sales/return) -> SO-CONV excluded!
    expect(txns5.tabCounts.PURCHASE).toBe(4);
    expect(txns5.tabCounts.SALES).toBe(3);
    expect(txns5.meta.total).toBe(7);

    // Debit Note (PR-001) credits (reverses) Purchase Debit; Credit Note (CN-001) debits (reverses) Sales Credit
    const dnRow = txns5.rows.find((r) => r.voucherNo === 'DN-001');
    expect(dnRow.debitAmount).toBe(0);
    expect(dnRow.creditAmount).toBe(2100);
    const cnRow = txns5.rows.find((r) => r.voucherNo === 'CN-001');
    expect(cnRow.debitAmount).toBe(1050);
    expect(cnRow.creditAmount).toBe(0);

    // All rates view must NOT duplicate multi-rate invoices (PO-003 & INV-002 appear ONCE each!)
    const txnsAll = await svc.getGstLedgerTransactions({ gstRate: 'ALL', financialYear: '2026-27', month: '11' }, db);
    expect(txnsAll.rows.filter((r) => r.voucherNo === 'PO-003').length).toBe(1);
    expect(txnsAll.rows.filter((r) => r.voucherNo === 'INV-002').length).toBe(1);

    // Numeric search must isolate exact code without false-positive fuzzy digit matches
    // Searching PO-002 must return ONLY PO-002 (must NOT fuzzy-match PO-001 or PO-003)
    const searchPo2 = await svc.getGstLedgerTransactions({ gstRate: 'ALL', search: 'PO-002' }, db);
    expect(searchPo2.rows.map((r) => r.voucherNo)).toEqual(['PO-002']);
    // Searching PO-001 finds PO-001 and its linked return DN-001 (referencing PO-001), never PO-002/PO-003
    const searchPo1 = await svc.getGstLedgerTransactions({ gstRate: 'ALL', search: 'PO-001' }, db);
    expect(searchPo1.rows.map((r) => r.voucherNo).sort()).toEqual(['DN-001', 'PO-001']);

    // Drill-down on multi-rate INV-002 reconciles double-entry Dr === Cr
    const inv2Detail = await svc.getGstLedgerTransactionDetail('SALES_INVOICE:ord-inv-2', null, db);
    expect(inv2Detail.rateBreakdown.length).toBe(2);
    const drSum = inv2Detail.accountingVoucher.reduce((s, l) => s + l.debit, 0);
    const crSum = inv2Detail.accountingVoucher.reduce((s, l) => s + l.credit, 0);
    expect(Number(drSum.toFixed(2))).toBe(Number(crSum.toFixed(2)));
    expect(Number(drSum.toFixed(2))).toBe(11680);

    // Excel export buffer check
    const xlsxBuf = await svc.buildGstLedgerExportWorkbook({ gstRate: '5', financialYear: '2026-27', month: '11' }, db);
    expect(Buffer.isBuffer(xlsxBuf) || xlsxBuf instanceof Uint8Array).toBe(true);
    expect(xlsxBuf.byteLength).toBeGreaterThan(1000);
  });

  test('strictly includes only Tax Invoices and POS bills in GST Ledger even when BILLING_ALL is requested (excludes Open SO, Quotation, Sample)', async () => {
    const db = buildMockDb({
      orders: [
        {
          id: 'ord-inv-ok', reference_no: 'INV-100', doc_no: 'INV-100', type: 'Invoice', status: 'Delivered',
          created_at: '2026-12-05T10:00:00Z', customer_id: 'c1', customer_name: 'Invoice Buyer',
          tax_reg_no: '33DDDDD0000D1Z5', tax_type: 'Intra-State', seller_state_code: '33', buyer_state_code: '33',
          total_subtotal: 1000, cgst: 25, sgst: 25, igst: 0, grand_total: 1050, collect_tax: true, payment_status: 'PENDING',
        },
        {
          id: 'ord-pos-ok', reference_no: 'POS-100', doc_no: 'POS-100', type: 'POS', status: 'Delivered',
          created_at: '2026-12-06T10:00:00Z', customer_id: 'c2', customer_name: 'Walkin Retail',
          tax_type: 'Intra-State', seller_state_code: '33', buyer_state_code: '33',
          total_subtotal: 200, cgst: 5, sgst: 5, igst: 0, grand_total: 210, collect_tax: true, payment_status: 'PAID',
        },
        {
          id: 'ord-so-open', reference_no: 'SO-OPEN', doc_no: 'SO-OPEN', type: 'Sales Order', status: 'Ready to Invoice',
          created_at: '2026-12-07T10:00:00Z', customer_id: 'c1', customer_name: 'Open SO Buyer',
          total_subtotal: 5000, cgst: 125, sgst: 125, igst: 0, grand_total: 5250, collect_tax: true, payment_status: 'PENDING',
        },
        {
          id: 'ord-qt-1', reference_no: 'QT-100', doc_no: 'QT-100', type: 'Quotation', status: 'Quotation',
          created_at: '2026-12-08T10:00:00Z', customer_id: 'c1', customer_name: 'Quote Buyer',
          total_subtotal: 3000, cgst: 75, sgst: 75, igst: 0, grand_total: 3150, collect_tax: true,
        },
        {
          id: 'ord-sample-1', reference_no: 'SMP-100', doc_no: 'SMP-100', type: 'Invoice', status: 'Delivered',
          is_sample: true, order_mode: 'SAMPLE',
          created_at: '2026-12-09T10:00:00Z', customer_id: 'c1', customer_name: 'Sample Buyer',
          total_subtotal: 0, cgst: 0, sgst: 0, igst: 0, grand_total: 0, collect_tax: false,
        },
      ],
      orderItems: [
        { id: 'i1', order_id: 'ord-inv-ok', product_name: 'Kulfi', hsn_code: '2105', gst_rate: 5, quantity: 10, unit_price: 100, subtotal: 1000 },
        { id: 'i2', order_id: 'ord-pos-ok', product_name: 'Cup', hsn_code: '2105', gst_rate: 5, quantity: 2, unit_price: 100, subtotal: 200 },
        { id: 'i3', order_id: 'ord-so-open', product_name: 'Family Pack', hsn_code: '2105', gst_rate: 5, quantity: 50, unit_price: 100, subtotal: 5000 },
        { id: 'i4', order_id: 'ord-qt-1', product_name: 'Quote Item', hsn_code: '2105', gst_rate: 5, quantity: 30, unit_price: 100, subtotal: 3000 },
        { id: 'i5', order_id: 'ord-sample-1', product_name: 'Sample Item', hsn_code: '2105', gst_rate: 0, quantity: 5, unit_price: 0, subtotal: 0 },
      ],
    });

    const summary = await svc.getGstLedgerSummary({ salesScope: 'BILLING_ALL', financialYear: '2026-27', month: '12' }, db);
    expect(summary.filtersApplied.salesScope).toBe('INVOICES_ONLY');
    expect(summary.summary.salesTransactions).toBe(2);
    expect(summary.summary.totalSalesAmount).toBe(1260);
    expect(summary.summary.openOrdersSalesAmount).toBe(0);

    const txns = await svc.getGstLedgerTransactions({ gstRate: 'GST_5', type: 'SALES', salesScope: 'BILLING_ALL' }, db);
    expect(txns.rows.map((r) => r.voucherNo).sort()).toEqual(['INV-100', 'POS-100']);
  });
});
