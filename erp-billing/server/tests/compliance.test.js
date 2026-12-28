const {
  determineGstSplit,
  extractStateFromGstin,
  recommendMandateRail,
  calculateProration,
} = require('../src/lib/gstStates');
const { generateCreditNotePdfBuffer } = require('../src/services/invoicePdf');
const { getGatewayStatus } = require('../src/services/paymentGateway');

describe('Indian GST Compliance, Proration, RBI ₹15k Rail & Credit Notes', () => {
  test('extractStateFromGstin parses valid 2-digit Indian state prefix', () => {
    expect(extractStateFromGstin('33AAAAA0000A1Z5')).toBe('33');
    expect(extractStateFromGstin('27BBBBB1111B1Z2')).toBe('27');
    expect(extractStateFromGstin('')).toBeNull();
  });

  test('determineGstSplit applies CGST+SGST for intra-state, IGST for inter-state, 0% for LUT export', () => {
    const intra = determineGstSplit({ subtotalPaise: 100000, gstPercent: 18, issuerStateCode: '33', customerStateCode: '33' });
    expect(intra.supplyType).toBe('INTRA_STATE');
    expect(intra.cgstPaise).toBe(9000);
    expect(intra.sgstPaise).toBe(9000);
    expect(intra.igstPaise).toBe(0);

    const inter = determineGstSplit({ subtotalPaise: 100000, gstPercent: 18, issuerStateCode: '33', customerGstin: '27BBBBB1111B1Z2' });
    expect(inter.supplyType).toBe('INTER_STATE');
    expect(inter.igstPaise).toBe(18000);
    expect(inter.cgstPaise).toBe(0);
    expect(inter.sgstPaise).toBe(0);

    const exp = determineGstSplit({ subtotalPaise: 100000, gstPercent: 18, issuerStateCode: '33', isExport: true });
    expect(exp.supplyType).toBe('EXPORT_ZERO_RATED');
    expect(exp.gstAmountPaise).toBe(0);
  });

  test('recommendMandateRail follows RBI ₹15,000 OTP-free threshold', () => {
    expect(recommendMandateRail(352820)).toBe('UPI_AUTOPAY');
    expect(recommendMandateRail(1500000)).toBe('UPI_AUTOPAY');
    expect(recommendMandateRail(1500001)).toBe('ENACH');
    expect(recommendMandateRail(3115200)).toBe('ENACH');
  });

  test('calculateProration matches worked upgrade example (₹1,000 -> ₹2,500, 20/30 days = ₹1,000 net)', () => {
    const p = calculateProration({
      oldMonthlyPaise: 100000,
      newMonthlyPaise: 250000,
      cycleDays: 30,
      remainingDays: 20,
      gstPercent: 18,
      issuerStateCode: '33',
      customerStateCode: '33',
    });
    expect(p.changeType).toBe('UPGRADE');
    expect(p.creditPaise).toBe(66667);
    expect(p.chargePaise).toBe(166667);
    expect(p.netDeltaPaise).toBe(100000);
    expect(p.gstPaise).toBe(18000);
    expect(p.totalDeltaPaise).toBe(118000);
  });

  test('calculateProration computes negative credit note delta for mid-cycle downgrade', () => {
    const p = calculateProration({
      oldMonthlyPaise: 250000,
      newMonthlyPaise: 100000,
      cycleDays: 30,
      remainingDays: 15,
      gstPercent: 18,
      issuerStateCode: '33',
      customerStateCode: '29',
    });
    expect(p.changeType).toBe('DOWNGRADE');
    expect(p.supplyType).toBe('INTER_STATE');
    expect(p.netDeltaPaise).toBe(-75000);
    expect(p.igstPaise).toBe(-13500);
    expect(p.totalDeltaPaise).toBe(-88500);
  });

  test('generateCreditNotePdfBuffer emits valid PDF binary', async () => {
    const buf = await generateCreditNotePdfBuffer(
      {
        creditNoteNumber: 'CN-202612-0001',
        issueDate: new Date('2026-12-28'),
        reason: 'PRORATION_DOWNGRADE',
        supplyType: 'INTRA_STATE',
        sacCode: '998314',
        subtotalPaise: 50000,
        gstPercent: 18,
        cgstPaise: 4500,
        sgstPaise: 4500,
        igstPaise: 0,
        totalPaise: 59000,
        status: 'APPLIED',
        appliedMode: 'ADVANCE',
      },
      { name: 'VITTA INDUSTRIES', email: 'test@example.com', stateCode: '33' },
      { name: 'ERP Billing Console', stateCode: '33', sacCode: '998314' },
      { invoiceNumber: 'INV-202612-0002' }
    );
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.slice(0, 5).toString('ascii')).toBe('%PDF-');
  });

  test('payment gateway seam reports MANUAL_READY when Razorpay keys are absent', () => {
    const oldId = process.env.RAZORPAY_KEY_ID;
    const oldSecret = process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    const st = getGatewayStatus();
    expect(st.configured).toBe(false);
    expect(st.mode).toBe('MANUAL_READY');
    if (oldId) process.env.RAZORPAY_KEY_ID = oldId;
    if (oldSecret) process.env.RAZORPAY_KEY_SECRET = oldSecret;
  });
});
