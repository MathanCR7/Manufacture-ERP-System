jest.mock('../../src/database/prisma', () => ({
  companyDetails: { findFirst: jest.fn() },
  paymentAdvice: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    aggregate: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  paymentAdviceSeries: {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  paymentAdviceAdvance: {
    findMany: jest.fn(),
    aggregate: jest.fn(),
  },
  communicationLog: {
    create: jest.fn(),
  },
  $transaction: jest.fn(),
}));

const {
  computeFyInfo,
  format9DigitAdviceNo,
  resolveAdviceDecisionRule,
  buildValidatedAllocations,
  deriveAdviceTaxSummary,
  peekNextAdviceNumber,
} = require('../../src/modules/finance/paymentAdvice.service');
const {
  generatePaymentAdvicePdfBuffer,
} = require('../../src/modules/finance/paymentAdvicePdf.service');
const prisma = require('../../src/database/prisma');

describe('Payment Advice Module — 9-Digit Running Number, Master Decision Rules & Executive PDF', () => {
  test('computes Indian FY 2627 and exact 9-digit running number 262700001..262799999', () => {
    expect(computeFyInfo('2026-12-09')).toEqual({
      financialYear: '26-27',
      fyDigits: '2627',
      isoDate: '2026-12-09',
    });
    expect(computeFyInfo('2026-03-31').fyDigits).toBe('2526');
    expect(computeFyInfo('2027-01-15').fyDigits).toBe('2627');
    expect(format9DigitAdviceNo('2627', 1)).toBe('262700001');
    expect(format9DigitAdviceNo('2627', 42)).toBe('262700042');
    expect(format9DigitAdviceNo('2627', 1)).toHaveLength(9);
  });

  test('Master Decision Table covers all 10 Supplier & Customer Payment/Receipt/On-Account/Refund/Adjustment flows', () => {
    const c1 = resolveAdviceDecisionRule('SUPPLIER', 'PAY_OUT', 'ADVANCE', 'Mathan and Co', 'HDFC');
    expect(c1.adviceTitle).toBe('PAYMENT ADVICE – ADVANCE');
    expect(c1.voucherPrefix).toBe('PV');
    expect(c1.cashMoves).toBe(true);
    expect(c1.debitAccount).toContain('Advance');

    const c1b = resolveAdviceDecisionRule('SUPPLIER', 'PAY_OUT', 'AGAINST_BILL', 'SICGIL INDIA LIMITED', 'SBI (45131096404)');
    expect(c1b.adviceTitle).toBe('PAYMENT ADVICE – AGAINST BILL');
    expect(c1b.debitAccount).toBe('SICGIL INDIA LIMITED (Supplier Ledger)');
    expect(c1b.creditAccount).toBe('SBI (45131096404)');

    const c1c = resolveAdviceDecisionRule('SUPPLIER', 'PAY_OUT', 'ON_ACCOUNT', 'SICGIL INDIA LIMITED', 'SBI (45131096404)');
    expect(c1c.adviceTitle).toBe('PAYMENT ADVICE – ON ACCOUNT');
    expect(c1c.debitAccount).toContain('On Account');

    const c2 = resolveAdviceDecisionRule('CUSTOMER', 'MONEY_IN', 'ADVANCE', 'Puri Company', 'HDFC');
    expect(c2.adviceTitle).toBe('RECEIPT ADVICE – ADVANCE');
    expect(c2.voucherPrefix).toBe('RV');
    expect(c2.debitAccount).toBe('HDFC');
    expect(c2.creditAccount).toContain('Advance Liability');

    const c2b = resolveAdviceDecisionRule('CUSTOMER', 'MONEY_IN', 'AGAINST_BILL', 'Puri Company', 'HDFC');
    expect(c2b.adviceTitle).toBe('RECEIPT ADVICE – AGAINST INVOICE');

    const c2c = resolveAdviceDecisionRule('CUSTOMER', 'MONEY_IN', 'ON_ACCOUNT', 'Puri Company', 'HDFC');
    expect(c2c.adviceTitle).toBe('RECEIPT ADVICE – ON ACCOUNT');

    const c3a = resolveAdviceDecisionRule('SUPPLIER', 'MONEY_IN', 'REFUND_RECEIVED', 'Mathan and Co', 'HDFC');
    expect(c3a.adviceTitle).toBe('REFUND RECEIVED ADVICE');
    expect(c3a.voucherPrefix).toBe('RV');

    const c3b = resolveAdviceDecisionRule('CUSTOMER', 'PAY_OUT', 'REFUND', 'Puri Company', 'HDFC');
    expect(c3b.adviceTitle).toBe('REFUND PAYMENT ADVICE');
    expect(c3b.voucherPrefix).toBe('PV');

    const c3c = resolveAdviceDecisionRule('CUSTOMER', 'NO_CASH', 'CREDIT_DEBIT_ADJUSTMENT', 'Puri Company');
    expect(c3c.adviceTitle).toBe('ADJUSTMENT ADVICE');
    expect(c3c.voucherPrefix).toBe('JV');
    expect(c3c.cashMoves).toBe(false);
  });

  test('buildValidatedAllocations strictly separates Against Bill, Advance Payment, Excess Advance & On Account', () => {
    // 1. Rejects AGAINST_BILL when zero bills are allocated
    expect(() => buildValidatedAllocations({
      rawAllocations: [],
      grossPaymentInput: 120,
      purpose: 'AGAINST_BILL',
      partyType: 'SUPPLIER',
    })).toThrow(/allocate an amount to one or more invoice\/bill rows/i);

    // 2. AGAINST_BILL Rs. 120 on Rs. 120 bill -> Rs. 0 unallocated advance
    const againstBillExact = buildValidatedAllocations({
      rawAllocations: [{ docType: 'PURCHASE_ORDER', docId: 'po-1', docNo: 'INV-001', docAmount: 120, pendingBefore: 120, allocatedAmount: 120 }],
      grossPaymentInput: 120,
      purpose: 'AGAINST_BILL',
      partyType: 'SUPPLIER',
    });
    expect(againstBillExact.grossAmount).toBe(120);
    expect(againstBillExact.unallocatedAdvance).toBe(0);
    expect(againstBillExact.billLines).toHaveLength(1);

    // 3. AGAINST_BILL excess Rs. 120 paid on Rs. 100 bill -> Rs. 20 EXCESS_ADVANCE
    const againstBillExcess = buildValidatedAllocations({
      rawAllocations: [{ docType: 'PURCHASE_ORDER', docId: 'po-1', docNo: 'INV-001', docAmount: 100, pendingBefore: 100, allocatedAmount: 100 }],
      grossPaymentInput: 120,
      purpose: 'AGAINST_BILL',
      partyType: 'SUPPLIER',
    });
    expect(againstBillExcess.unallocatedAdvance).toBe(20);
    expect(againstBillExcess.billLines.some((b) => b.docType === 'EXCESS_ADVANCE' && b.allocatedAmount === 20)).toBe(true);

    // 4. ADVANCE Rs. 120 -> Rs. 0 bill adjustment, Rs. 120 unallocatedAdvance
    const advOnly = buildValidatedAllocations({
      rawAllocations: [{ docType: 'PURCHASE_ORDER', docId: 'po-1', docNo: 'INV-001', allocatedAmount: 120 }],
      grossPaymentInput: 120,
      purpose: 'ADVANCE',
      partyType: 'SUPPLIER',
    });
    expect(advOnly.unallocatedAdvance).toBe(120);
    expect(advOnly.billLines).toHaveLength(1);
    expect(advOnly.billLines[0].docType).toBe('ADVANCE_DEPOSIT');

    // 5. ON_ACCOUNT Rs. 120 -> Rs. 0 bill adjustment AND Rs. 0 advance created
    const onAccount = buildValidatedAllocations({
      rawAllocations: [],
      grossPaymentInput: 120,
      purpose: 'ON_ACCOUNT',
      partyType: 'SUPPLIER',
    });
    expect(onAccount.unallocatedAdvance).toBe(0);
    expect(onAccount.billLines).toHaveLength(1);
    expect(onAccount.billLines[0].docType).toBe('ON_ACCOUNT');
  });

  test('deriveAdviceTaxSummary fetches invoice GST for AGAINST_BILL & computes inclusive-only split for ADVANCE', async () => {
    const fakeTx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([
        { doc_type: 'PURCHASE_ORDER', doc_id: 'po-1', subtotal: 107.14, tax_cgst: 6.43, tax_sgst: 6.43, tax_igst: 0, grand_total: 120 },
      ]),
    };

    const fullBillTax = await deriveAdviceTaxSummary(fakeTx, {
      purpose: 'AGAINST_BILL',
      billLines: [{ docType: 'PURCHASE_ORDER', docId: 'po-1', allocatedAmount: 120, isDeduction: false }],
      netAmount: 120,
      gstRateInput: 99,
    });
    expect(fullBillTax).toEqual({ taxableAmount: 107.14, gstRate: 12, gstAmount: 12.86 });

    const partialBillTax = await deriveAdviceTaxSummary(fakeTx, {
      purpose: 'AGAINST_BILL',
      billLines: [{ docType: 'PURCHASE_ORDER', docId: 'po-1', allocatedAmount: 60, isDeduction: false }],
      netAmount: 60,
      gstRateInput: 0,
    });
    expect(partialBillTax).toEqual({ taxableAmount: 53.57, gstRate: 12, gstAmount: 6.43 });

    const advInclusive = await deriveAdviceTaxSummary(fakeTx, {
      purpose: 'ADVANCE',
      billLines: [],
      netAmount: 120,
      gstRateInput: 12,
    });
    expect(advInclusive).toEqual({ taxableAmount: 107.14, gstRate: 12, gstAmount: 12.86 });
    expect(advInclusive.taxableAmount + advInclusive.gstAmount).toBe(120);

    const onAcctTax = await deriveAdviceTaxSummary(fakeTx, {
      purpose: 'ON_ACCOUNT',
      billLines: [],
      netAmount: 120,
      gstRateInput: 18,
    });
    expect(onAcctTax).toEqual({ taxableAmount: 0, gstRate: 0, gstAmount: 0 });
  });

  test('peekNextAdviceNumber advances sequence safely past max existing DB runningSeq', async () => {
    prisma.paymentAdviceSeries.findUnique.mockResolvedValue({ lastAdviceSeq: 7, lastPvSeq: 4, lastRvSeq: 2, lastJvSeq: 1 });
    prisma.paymentAdvice.aggregate.mockResolvedValue({ _max: { runningSeq: 12 } });

    const next = await peekNextAdviceNumber('2026-12-09', 'PV', prisma);
    expect(next.adviceNo).toBe('262700013');
    expect(next.voucherNo).toBe('PV-0005');
    expect(next.financialYear).toBe('26-27');
  });

  test('generatePaymentAdvicePdfBuffer renders valid A4 PDF buffer for Original & Duplicate Copy with bill & advance allocations', async () => {
    prisma.companyDetails.findFirst.mockResolvedValue({
      companyName: 'Leonex Foods Pvt Ltd',
      companyAddress: 'Salem, Tamil Nadu',
      companyGstin: '33ABBFV9667J1ZL',
      companyPan: 'ABBFV9667J',
      companyMobile: '9876543210',
      email: 'accounts@leonex.net',
      bankName: 'HDFC Bank',
      bankAccountNo: '502000123456',
      bankIfsc: 'HDFC0000123',
      bankBranch: 'Salem Main',
    });

    const sampleAdvice = {
      adviceNo: '262700007',
      voucherNo: 'PV-0007',
      seriesCode: 'PA',
      financialYear: '26-27',
      adviceDate: '2026-12-20',
      partyType: 'SUPPLIER',
      partyName: 'Mathan and Co',
      partyEmail: 'mathan@supplier.in',
      partyPhone: '9876500000',
      partyGstin: '33AAACD1234E1Z5',
      partyPan: 'AAACD1234E',
      partyAddress: 'Industrial Estate, Salem',
      adviceTitle: 'PAYMENT ADVICE',
      direction: 'PAY_OUT',
      purpose: 'AGAINST_BILL',
      paymentMode: 'NEFT',
      bankAccountName: 'HDFC Current A/c',
      referenceNo: 'UTR9988776655',
      debitAccount: 'Mathan and Co (Supplier Ledger)',
      creditAccount: 'HDFC Current A/c',
      grossAmount: 10000,
      taxableAmount: 8474.58,
      gstRate: 18,
      gstAmount: 1525.42,
      advanceAdjusted: 2000,
      tdsAmount: 0,
      netAmount: 8000,
      unallocatedAdvance: 0,
      partyTotalOpenAdvance: 0,
      customerRefAdviceNo: 'CUST-ADV-22',
      narration: 'Payment against INV-5521 after adjusting advance Rs. 2,000',
      status: 'ISSUED',
      allocations: [
        { docNo: 'INV-5521', docType: 'PURCHASE_ORDER', docDate: '2026-12-15', details: 'Purchase invoice', docAmount: 10000, allocatedAmount: 10000, isDeduction: false },
        { docNo: '262700001', docType: 'ADVANCE_ADJUST', docDate: '2026-12-09', details: 'Less: advance already paid', docAmount: 2000, allocatedAmount: 2000, isDeduction: true },
      ],
    };

    const origBuf = await generatePaymentAdvicePdfBuffer(sampleAdvice, { copyType: 'ORIGINAL' });
    const dupBuf = await generatePaymentAdvicePdfBuffer(sampleAdvice, { copyType: 'DUPLICATE' });

    expect(Buffer.isBuffer(origBuf)).toBe(true);
    expect(origBuf.slice(0, 5).toString('utf8')).toBe('%PDF-');
    expect(origBuf.length).toBeGreaterThan(2500);
    expect(dupBuf.slice(0, 5).toString('utf8')).toBe('%PDF-');
    expect(dupBuf.length).toBeGreaterThan(2500);
  });
});
