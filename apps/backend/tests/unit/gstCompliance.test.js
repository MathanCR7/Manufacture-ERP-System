jest.mock('../../src/database/prisma', () => ({
  companyDetails: { findFirst: jest.fn() },
  rawMaterial: { findMany: jest.fn() },
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn(),
}));

const {
  computeRule88AOffset,
  buildGstr1Return,
  buildGstr2bAndPurchaseRecon,
  buildGstr3bReturn,
  buildElectronicLedgers,
  buildAccountingJournalBook,
  getCompleteGstComplianceOverview,
} = require('../../src/modules/finance/gstCompliance.service');

describe('Complete Official GST Compliance, GSTR-1/2B/3B, Rule 88A, Electronic Ledgers & Journals', () => {
  test('computeRule88AOffset enforces IGST-first hierarchy, blocks CGST<->SGST cross-use, and requires 100% Cash for 3.1(d) RCM', () => {
    // Output: IGST 10000, CGST 20000, SGST 20000 (in paise -> *100)
    // Available ITC: IGST 25000, CGST 18000, SGST 5000
    // RCM 3.1(d): CGST 1500, SGST 1500
    const res = computeRule88AOffset(
      { igst: 1000000, cgst: 2000000, sgst: 2000000 },
      { igst: 2500000, cgst: 1800000, sgst: 500000 },
      { igst: 0, cgst: 150000, sgst: 150000 }
    );

    // Step 1: IGST ITC (25k) -> 10k Output IGST (rem 15k) -> 15k Output CGST (rem 0 IGST)
    expect(res.matrix.igstToIgst).toBe(10000);
    expect(res.matrix.igstToCgst).toBe(15000);
    expect(res.matrix.igstToSgst).toBe(0);

    // Step 2: CGST ITC (18k) -> rem 5k Output CGST -> 0 Output IGST left -> 13k CGST carry-forward (NEVER to SGST!)
    expect(res.matrix.cgstToCgst).toBe(5000);
    expect(res.matrix.cgstToIgst).toBe(0);

    // Step 3: SGST ITC (5k) -> 5k Output SGST -> leaving 15k SGST cash + 1500 RCM CGST + 1500 RCM SGST
    expect(res.matrix.sgstToSgst).toBe(5000);
    expect(res.outputRows.otherThanRcm.sgst.paidThroughCgstItc).toBe(0);
    expect(res.outputRows.otherThanRcm.cgst.taxPaidInCash).toBe(0);
    expect(res.outputRows.otherThanRcm.sgst.taxPaidInCash).toBe(15000);

    // RCM must always be 100% cash
    expect(res.outputRows.rcm.cgst.taxPaidInCash).toBe(1500);
    expect(res.outputRows.rcm.sgst.taxPaidInCash).toBe(1500);
    expect(res.totalCashPayable.cgst).toBe(1500);
    expect(res.totalCashPayable.sgst).toBe(16500);
    expect(res.totalCashPayable.total).toBe(18000);

    // Closing unused CGST credit carries forward intact
    expect(res.closingItc.cgst).toBe(13000);
    expect(res.closingItc.igst).toBe(0);
    expect(res.closingItc.sgst).toBe(0);
  });

  test('Ice Cream Manufacturer End-to-End Scenario: Purchase ₹1,00,000 (5% GST = ₹5,000) + Sales ₹2,00,000 (18% GST = ₹36,000) -> Net Cash ₹31,000', async () => {
    const mockDb = {
      companyDetails: {
        findFirst: jest.fn().mockResolvedValue({
          companyName: 'VITTA ICE CREAMS',
          companyGstin: '33ABBFV9667J1ZL',
          stateCode: '33',
          companyPan: 'ABBFV9667J',
          companyAddress: 'Salem, Tamil Nadu',
        }),
      },
      rawMaterial: { findMany: jest.fn().mockResolvedValue([{ id: 'rm-smp', code: 'RM-001', hsnCode: '0402' }]) },
      $queryRawUnsafe: jest.fn().mockImplementation(async (sql) => {
        if (sql.includes('FROM "RawMaterialPO"')) {
          return [{
            id: 'po-1',
            referenceNo: 'PO-000101',
            rmId: 'rm-smp',
            name: 'Skimmed Milk Powder',
            quantity: 200,
            amount: 105000,
            status: 'COMPLETED',
            createdAt: new Date('2026-12-05T10:00:00Z'),
            supplierId: 'sup-abc',
            supplier_invoice_no: 'INV-001',
            supplier_invoice_date: new Date('2026-12-05T00:00:00Z'),
            subtotal: 100000,
            cgst: 2500,
            sgst: 2500,
            igst: 0,
            grand_total: 105000,
            items: [{ rmId: 'rm-smp', name: 'Skimmed Milk Powder', hsnCode: '0402', quantity: 200, subtotal: 100000, gstPercent: 5, gstApplicable: true }],
            paymentStatus: 'UNPAID',
            party_name: 'ABC Dairy Suppliers',
            party_gstin: '33AAACD1234E1Z5',
            party_state_code: '33',
          }];
        }
        if (sql.includes('FROM customer_orders')) {
          return [{
            id: 'inv-sales-1',
            type: 'Invoice',
            doc_no: 'SALES-001',
            reference_no: 'SALES-001',
            status: 'Delivered',
            payment_status: 'UNPAID',
            created_at: new Date('2026-12-10T12:00:00Z'),
            customer_id: 'cust-xyz',
            customer_name: 'XYZ Supermarket',
            tax_reg_no: '33AAACX9876M1Z2',
            buyer_state_code: '33',
            seller_state_code: '33',
            total_subtotal: 200000,
            cgst: 18000,
            sgst: 18000,
            igst: 0,
            grand_total: 236000,
          }];
        }
        if (sql.includes('FROM customer_order_items')) {
          return [{
            id: 'coi-1',
            order_id: 'inv-sales-1',
            product_id: 'prod-ic',
            product_name: 'Vanilla Ice Cream Bulk',
            hsn_code: '21050000',
            quantity: 100,
            uom_name: 'TUB',
            unit_price: 2000,
            subtotal: 200000,
            gst_rate: 18,
          }];
        }
        if (sql.includes('FROM bank_gstr2b_entries')) {
          return [{
            id: '2b-1',
            fin_year: '26-27',
            return_period: 'December',
            supplier_gstin: '33AAACD1234E1Z5',
            supplier_name: 'ABC Dairy Suppliers',
            invoice_no: 'INV-001',
            invoice_date: '2026-12-05',
            taxable_amount: '100000.00',
            cgst_amount: '2500.00',
            sgst_amount: '2500.00',
            igst_amount: '0.00',
            invoice_value: '105000.00',
            itc_availability: 'Yes',
            ims_status: 'Accepted',
          }];
        }
        return [];
      }),
    };

    const overview = await getCompleteGstComplianceOverview('comp-1', { finYear: '26-27', month: 'December' }, mockDb);

    // GSTR-1 Verification
    expect(overview.gstr1.sections.b2b.rows).toHaveLength(1);
    expect(overview.gstr1.sections.b2b.rows[0].invoiceNo).toBe('SALES-001');
    expect(overview.gstr1.hsnSummary).toHaveLength(1);
    expect(overview.gstr1.hsnSummary[0].hsnCode).toBe('21050000');

    // GSTR-2B Reconciliation Verification
    expect(overview.gstr2bRecon.summary.booksTotalGst).toBe(5000);
    expect(overview.gstr2bRecon.summary.gstr2bTotalGst).toBe(5000);
    expect(overview.gstr2bRecon.summary.gstDifference).toBe(0);
    expect(overview.gstr2bRecon.summary.matchedCount).toBe(1);

    // GSTR-3B Verification (Table 3.1(a), 4(A)(5), 4(C), 6.1)
    expect(overview.gstr3b.table31[0].taxable).toBe(200000);
    expect(overview.gstr3b.table31[0].cgst).toBe(18000);
    expect(overview.gstr3b.table31[0].sgst).toBe(18000);
    expect(overview.gstr3b.table4.C.cgst).toBe(2500);
    expect(overview.gstr3b.table4.C.sgst).toBe(2500);
    expect(overview.gstr3b.table4.C.total).toBe(5000);
    expect(overview.gstr3b.table61.totalCashPayable.cgst).toBe(15500);
    expect(overview.gstr3b.table61.totalCashPayable.sgst).toBe(15500);
    expect(overview.gstr3b.table61.totalCashPayable.total).toBe(31000);

    // Journal Entries Verification (Perpetual Inventory default + Offset + Cash Payment balanced Dr = Cr)
    const purchaseJv = overview.journalBook.summaryEntries.find((j) => j.key === 'PURCHASE_SUMMARY');
    const rmInvLine = purchaseJv.lines.find((l) => l.account.includes('Raw Material Inventory A/c'));
    expect(rmInvLine.debit).toBe(100000);
    expect(purchaseJv.lines.find((l) => l.account.includes('Raw Material Purchase A/c'))).toBeUndefined();

    const offsetJv = overview.journalBook.summaryEntries.find((j) => j.key === 'ITC_OFFSET');
    expect(offsetJv.total).toBe(5000);

    const cashJv = overview.journalBook.summaryEntries.find((j) => j.key === 'GST_CASH_PAYMENT');
    expect(cashJv.total).toBe(31000);

    // Individual voucher Dr === Cr check
    for (const vjv of overview.journalBook.voucherJournals) {
      expect(vjv.totalDebit).toBeCloseTo(vjv.totalCredit, 2);
    }

    // Electronic Ledgers Check
    expect(overview.electronicLedgers.creditLedger.summary.accrued4C.total).toBe(5000);
    expect(overview.electronicLedgers.creditLedger.summary.utilized.total).toBe(5000);
    expect(overview.electronicLedgers.creditLedger.summary.closingBalance.total).toBe(0);
    expect(overview.electronicLedgers.cashLedger.netCashChallanShortfall).toBe(31000);
  });

  test('GSTR-2B Discrepancy Rule: Purchase ₹5,000 vs GSTR-2B ₹3,000 = ₹2,000 Diff held in Table 4(D)(2) & never auto-claimed in Strict mode', () => {
    const mockVouchers = [
      {
        id: 'PO:1', sourceType: 'PURCHASE_ORDER', sourceId: '1', categoryGroup: 'PURCHASE',
        voucherNo: 'PO-1', invoiceNo: 'INV-A', date: '2026-12-05', invoiceDate: '2026-12-05',
        partyName: 'Supplier A', partyGstin: '33AAACD1234E1Z5',
        taxablePaise: 6000000, cgstPaise: 150000, sgstPaise: 150000, igstPaise: 0, totalGstPaise: 300000, grandTotalPaise: 6300000,
      },
      {
        id: 'PO:2', sourceType: 'PURCHASE_ORDER', sourceId: '2', categoryGroup: 'PURCHASE',
        voucherNo: 'PO-2', invoiceNo: 'INV-MISSING', date: '2026-12-08', invoiceDate: '2026-12-08',
        partyName: 'Supplier B', partyGstin: '33AAACB5678K1Z1',
        taxablePaise: 4000000, cgstPaise: 100000, sgstPaise: 100000, igstPaise: 0, totalGstPaise: 200000, grandTotalPaise: 4200000,
      },
    ];
    const mock2B = [
      {
        id: 'g2-1', fin_year: '26-27', return_period: 'December', supplier_gstin: '33AAACD1234E1Z5',
        supplier_name: 'Supplier A', invoice_no: 'INV-A', invoice_date: '2026-12-05',
        taxable_amount: '60000', cgst_amount: '1500', sgst_amount: '1500', igst_amount: '0',
        invoice_value: '63000', itc_availability: 'Yes', ims_status: 'Pending',
      },
    ];

    const recon = buildGstr2bAndPurchaseRecon(
      mockVouchers,
      mock2B,
      { from: '2026-12-01', to: '2026-12-31' },
      { isAll: false, shortFy: '26-27', longFy: '2026-27', startYear: 2026 },
      'December'
    );

    expect(recon.summary.booksTotalGst).toBe(5000);
    expect(recon.summary.gstr2bTotalGst).toBe(3000);
    expect(recon.summary.gstDifference).toBe(2000);
    expect(recon.summary.matchedEligibleGst).toBe(3000);
    expect(recon.summary.missingIn2bGst).toBe(2000);
    expect(recon.summary.doNotClaimWarning).toBe(true);

    const gstr1Empty = buildGstr1Return([], {}, {});
    const gstr3bStrict = buildGstr3bReturn(gstr1Empty, recon, { igst: 0, cgst: 0, sgst: 0 }, 'STRICT_GSTR2B', {}, {});
    expect(gstr3bStrict.table4.C.total).toBe(3000); // Missing ₹2,000 NOT claimed!
    expect(gstr3bStrict.table4.D[1].cgst).toBe(1000);
    expect(gstr3bStrict.table4.D[1].sgst).toBe(1000);
  });
});
