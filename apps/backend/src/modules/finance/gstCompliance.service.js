const ExcelJS = require('exceljs');
const prisma = require('../../database/prisma');
const {
  loadUnifiedGstVouchers,
  toPaise,
  fromPaise,
  getIndianFinYear,
  resolveDateFilterWindow,
  matchesDateWindow,
} = require('./gstLedger.service');
const { getStateCodeFromGstin } = require('../../utils/gstEngine');

// Indian Financial Year month sequence (April to March)
const FY_MONTHS = [
  'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December', 'January', 'February', 'March',
];

const CALENDAR_MONTH_INDEX = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

const STATE_NAMES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra',
  '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu',
  '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh',
  '38': 'Ladakh', '97': 'Other Territory',
};

function sanitizeSpreadsheetCell(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/**
 * Normalizes '26-27' or '2026-27' -> { shortFy: '26-27', longFy: '2026-27', startYear: 2026 }.
 */
function normalizeFinYearParam(rawFy) {
  const s = String(rawFy || '').trim();
  if (!s || s.toUpperCase() === 'ALL') {
    return { isAll: true, shortFy: 'ALL', longFy: 'ALL', startYear: null };
  }
  const longMatch = s.match(/^(\d{4})-(\d{2})$/);
  if (longMatch) {
    const startYear = parseInt(longMatch[1], 10);
    return {
      isAll: false,
      shortFy: `${String(startYear).slice(-2)}-${longMatch[2]}`,
      longFy: `${startYear}-${longMatch[2]}`,
      startYear,
    };
  }
  const shortMatch = s.match(/^(\d{2})-(\d{2})$/);
  if (shortMatch) {
    const startYear = 2000 + parseInt(shortMatch[1], 10);
    return {
      isAll: false,
      shortFy: `${shortMatch[1]}-${shortMatch[2]}`,
      longFy: `${startYear}-${shortMatch[2]}`,
      startYear,
    };
  }
  return { isAll: true, shortFy: 'ALL', longFy: 'ALL', startYear: null };
}

function normalizeMonthParam(rawMonth) {
  const s = String(rawMonth || '').trim();
  if (!s || s.toUpperCase() === 'ALL') return 'ALL';
  const exact = FY_MONTHS.find((m) => m.toLowerCase() === s.toLowerCase() || m.slice(0, 3).toLowerCase() === s.toLowerCase());
  return exact || 'ALL';
}

function computeReturnPeriodCode(finYearInfo, monthName) {
  if (finYearInfo.isAll || monthName === 'ALL' || !finYearInfo.startYear) return '';
  const mNum = CALENDAR_MONTH_INDEX[monthName.toLowerCase()];
  if (!mNum) return '';
  const calYear = mNum >= 4 ? finYearInfo.startYear : finYearInfo.startYear + 1;
  return `${String(mNum).padStart(2, '0')}${calYear}`;
}

function validateGstinChecksum(gstin) {
  if (!gstin || !String(gstin).trim()) return { valid: false, formatValid: false, isBlank: true, cleaned: '', error: 'Supplier GSTIN missing' };
  const clean = String(gstin).trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean)) {
    return { valid: false, formatValid: false, isBlank: false, cleaned: clean, error: 'Invalid 15-character GSTIN format' };
  }
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const code = chars.indexOf(clean[i]);
    if (code === -1) return { valid: false, formatValid: false, isBlank: false, cleaned: clean, error: 'Invalid character in GSTIN' };
    const prod = code * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  const expected = chars[(36 - (sum % 36)) % 36];
  if (clean[14] !== expected) {
    return { valid: false, formatValid: true, isBlank: false, cleaned: clean, error: `Checksum mismatch (expected ${expected}, got ${clean[14]})` };
  }
  return { valid: true, formatValid: true, isBlank: false, cleaned: clean, error: '' };
}

function normInvKey(gstin, invNo) {
  const g = String(gstin || '').trim().toUpperCase();
  const inv = String(invNo || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return { g, inv, composite: `${g}|${inv}` };
}

function inferPosLabel(stateCode, fallbackState = '33') {
  const code = String(stateCode || fallbackState || '33').padStart(2, '0').slice(0, 2);
  const name = STATE_NAMES[code] || 'Tamil Nadu';
  return `${code}-${name}`;
}

// ============================================================================
// 1. OFFICIAL RULE 88A / SECTION 49A-49B STATUTORY TAX SET-OFF ENGINE
// ============================================================================

/**
 * Computes exact GSTR-3B Table 6.1 tax payment & ITC cross-utilization set-off
 * strictly following Section 49 / 49A / 49B & Rule 88A of CGST Rules:
 *  - IGST Credit MUST be exhausted completely before CGST or SGST Credit.
 *    Order: Output IGST -> Output CGST -> Output SGST.
 *  - CGST Credit offsets Output CGST first, then Output IGST (NEVER Output SGST).
 *  - SGST Credit offsets Output SGST first, then Output IGST (NEVER Output CGST).
 *  - Reverse Charge (3.1(d)) liability CANNOT be set off via ITC; paid 100% in Cash.
 */
function computeRule88AOffset(outputTaxP = {}, availableItcP = {}, rcmLiabilityP = {}) {
  let outIgst = Math.max(0, Math.round(Number(outputTaxP.igst || 0)));
  let outCgst = Math.max(0, Math.round(Number(outputTaxP.cgst || 0)));
  let outSgst = Math.max(0, Math.round(Number(outputTaxP.sgst || 0)));

  let itcIgst = Math.max(0, Math.round(Number(availableItcP.igst || 0)));
  let itcCgst = Math.max(0, Math.round(Number(availableItcP.cgst || 0)));
  let itcSgst = Math.max(0, Math.round(Number(availableItcP.sgst || 0)));

  const rcmIgst = Math.max(0, Math.round(Number(rcmLiabilityP.igst || 0)));
  const rcmCgst = Math.max(0, Math.round(Number(rcmLiabilityP.cgst || 0)));
  const rcmSgst = Math.max(0, Math.round(Number(rcmLiabilityP.sgst || 0)));

  // Step 1: Exhaust IGST Credit -> Output IGST, then Output CGST, then Output SGST
  const igstToIgst = Math.min(itcIgst, outIgst);
  itcIgst -= igstToIgst;
  outIgst -= igstToIgst;

  const igstToCgst = Math.min(itcIgst, outCgst);
  itcIgst -= igstToCgst;
  outCgst -= igstToCgst;

  const igstToSgst = Math.min(itcIgst, outSgst);
  itcIgst -= igstToSgst;
  outSgst -= igstToSgst;

  // Step 2: Utilize CGST Credit -> Output CGST, then remaining Output IGST (Never SGST)
  const cgstToCgst = Math.min(itcCgst, outCgst);
  itcCgst -= cgstToCgst;
  outCgst -= cgstToCgst;

  const cgstToIgst = Math.min(itcCgst, outIgst);
  itcCgst -= cgstToIgst;
  outIgst -= cgstToIgst;

  // Step 3: Utilize SGST Credit -> Output SGST, then remaining Output IGST (Never CGST)
  const sgstToSgst = Math.min(itcSgst, outSgst);
  itcSgst -= sgstToSgst;
  outSgst -= sgstToSgst;

  const sgstToIgst = Math.min(itcSgst, outIgst);
  itcSgst -= sgstToIgst;
  outIgst -= sgstToIgst;

  // Aggregate Paid Through ITC per Output Liability Head (GSTR-3B Table 6.1 columns)
  const paidByItcForIgst = igstToIgst + cgstToIgst + sgstToIgst;
  const paidByItcForCgst = igstToCgst + cgstToCgst;
  const paidByItcForSgst = igstToSgst + sgstToSgst;

  // Credit consumed from each Input Head
  const usedItcIgst = igstToIgst + igstToCgst + igstToSgst;
  const usedItcCgst = cgstToCgst + cgstToIgst;
  const usedItcSgst = sgstToSgst + sgstToIgst;

  const totalOutTaxP = Math.max(0, Math.round(Number(outputTaxP.igst || 0)))
    + Math.max(0, Math.round(Number(outputTaxP.cgst || 0)))
    + Math.max(0, Math.round(Number(outputTaxP.sgst || 0)));

  const totalRcmTaxP = rcmIgst + rcmCgst + rcmSgst;
  const totalItcUsedP = usedItcIgst + usedItcCgst + usedItcSgst;
  const regularCashP = outIgst + outCgst + outSgst;
  const totalCashPayableP = regularCashP + totalRcmTaxP;
  const closingItcP = itcIgst + itcCgst + itcSgst;

  return {
    matrixPaise: {
      igstToIgst,
      igstToCgst,
      igstToSgst,
      cgstToCgst,
      cgstToIgst,
      sgstToSgst,
      sgstToIgst,
    },
    matrix: {
      igstToIgst: fromPaise(igstToIgst),
      igstToCgst: fromPaise(igstToCgst),
      igstToSgst: fromPaise(igstToSgst),
      cgstToCgst: fromPaise(cgstToCgst),
      cgstToIgst: fromPaise(cgstToIgst),
      sgstToSgst: fromPaise(sgstToSgst),
      sgstToIgst: fromPaise(sgstToIgst),
    },
    outputRows: {
      otherThanRcm: {
        igst: {
          payable: fromPaise(outputTaxP.igst || 0),
          paidThroughIgstItc: fromPaise(igstToIgst),
          paidThroughCgstItc: fromPaise(cgstToIgst),
          paidThroughSgstItc: fromPaise(sgstToIgst),
          totalPaidThroughItc: fromPaise(paidByItcForIgst),
          taxPaidInCash: fromPaise(outIgst),
        },
        cgst: {
          payable: fromPaise(outputTaxP.cgst || 0),
          paidThroughIgstItc: fromPaise(igstToCgst),
          paidThroughCgstItc: fromPaise(cgstToCgst),
          paidThroughSgstItc: 0,
          totalPaidThroughItc: fromPaise(paidByItcForCgst),
          taxPaidInCash: fromPaise(outCgst),
        },
        sgst: {
          payable: fromPaise(outputTaxP.sgst || 0),
          paidThroughIgstItc: fromPaise(igstToSgst),
          paidThroughCgstItc: 0,
          paidThroughSgstItc: fromPaise(sgstToSgst),
          totalPaidThroughItc: fromPaise(paidByItcForSgst),
          taxPaidInCash: fromPaise(outSgst),
        },
      },
      rcm: {
        igst: { payable: fromPaise(rcmIgst), taxPaidInCash: fromPaise(rcmIgst) },
        cgst: { payable: fromPaise(rcmCgst), taxPaidInCash: fromPaise(rcmCgst) },
        sgst: { payable: fromPaise(rcmSgst), taxPaidInCash: fromPaise(rcmSgst) },
      },
    },
    itcConsumedPaise: { igst: usedItcIgst, cgst: usedItcCgst, sgst: usedItcSgst, total: totalItcUsedP },
    itcConsumed: {
      igst: fromPaise(usedItcIgst),
      cgst: fromPaise(usedItcCgst),
      sgst: fromPaise(usedItcSgst),
      total: fromPaise(totalItcUsedP),
    },
    regularCashPayablePaise: { igst: outIgst, cgst: outCgst, sgst: outSgst, total: regularCashP },
    totalCashPayablePaise: {
      igst: outIgst + rcmIgst,
      cgst: outCgst + rcmCgst,
      sgst: outSgst + rcmSgst,
      total: totalCashPayableP,
    },
    totalCashPayable: {
      igst: fromPaise(outIgst + rcmIgst),
      cgst: fromPaise(outCgst + rcmCgst),
      sgst: fromPaise(outSgst + rcmSgst),
      total: fromPaise(totalCashPayableP),
    },
    closingItcPaise: { igst: itcIgst, cgst: itcCgst, sgst: itcSgst, total: closingItcP },
    closingItc: {
      igst: fromPaise(itcIgst),
      cgst: fromPaise(itcCgst),
      sgst: fromPaise(itcSgst),
      total: fromPaise(closingItcP),
    },
    totals: {
      outputTax: fromPaise(totalOutTaxP),
      rcmTax: fromPaise(totalRcmTaxP),
      totalTaxLiability: fromPaise(totalOutTaxP + totalRcmTaxP),
      itcUtilized: fromPaise(totalItcUsedP),
      regularCashPayable: fromPaise(regularCashP),
      totalCashPayable: fromPaise(totalCashPayableP),
      closingCarryForwardItc: fromPaise(closingItcP),
    },
  };
}

// ============================================================================
// 2. DATA LOADER + BANK REVIEW MERGER (ZERO DOUBLE COUNTING)
// ============================================================================

async function loadComplianceRawInputs(db = prisma, companyId = 'default', companyStateCode = '33') {
  const { vouchers } = await loadUnifiedGstVouchers(db, { salesScope: 'INVOICES_ONLY' });

  let bankGstRows = [];
  let bankAllocRows = [];
  let gstr2bRows = [];
  let periodStates = [];
  let cashChallans = [];
  let manualReconLinks = [];
  let paymentAllocRows = [];
  let bankInvAllocInstallments = [];
  let poPaidSnapshots = [];
  let orderPaidSnapshots = [];
  let expensePaidSnapshots = [];
  const bankTaxPaymentRows = [];

  try {
    bankGstRows = await db.$queryRawUnsafe(`
      SELECT
        t.id::text AS txn_id,
        t.bank_account_id::text AS bank_account_id,
        a.account_name,
        t.txn_date::text AS txn_date,
        t.description,
        t.ref_no,
        t.utr,
        t.party_name,
        t.debit::text AS debit,
        t.credit::text AS credit,
        t.txn_month,
        t.fin_year,
        COALESCE(g.treatment, 'Unreviewed') AS treatment,
        COALESCE(g.invoice_no, '') AS invoice_no,
        g.invoice_date::text AS invoice_date,
        COALESCE(g.gstin, '') AS gstin,
        COALESCE(g.hsn_sac, '') AS hsn_sac,
        COALESCE(g.taxable_amount, 0)::text AS taxable_amount,
        COALESCE(g.cgst_amount, 0)::text AS cgst_amount,
        COALESCE(g.sgst_amount, 0)::text AS sgst_amount,
        COALESCE(g.igst_amount, 0)::text AS igst_amount,
        COALESCE(g.total_tax, 0)::text AS total_tax,
        COALESCE(g.found_in_gstr2b, 'Not Checked') AS found_in_gstr2b,
        COALESCE(g.ims_status, 'Pending') AS ims_status,
        COALESCE(g.is_reviewed, false) AS is_reviewed,
        COALESCE(g.notes, '') AS notes
      FROM bank_txn t
      JOIN bank_statement_accounts a ON a.id = t.bank_account_id
      LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
      WHERE t.company_id = $1 AND t.is_deleted = false
      ORDER BY t.txn_date DESC, t.sort_order DESC;
    `, companyId);
  } catch (_) {}

  try {
    bankAllocRows = await db.$queryRawUnsafe(`
      SELECT
        a.txn_id::text AS txn_id,
        a.invoice_source,
        a.invoice_id,
        a.invoice_no,
        a.party_gstin,
        a.allocated_amount::text AS allocated_amount,
        t.txn_date::text AS txn_date,
        t.mode,
        t.utr,
        t.ref_no,
        t.description,
        acc.account_name
      FROM bank_txn_invoice_allocations a
      JOIN bank_txn t ON t.id = a.txn_id
      LEFT JOIN bank_statement_accounts acc ON acc.id = t.bank_account_id
      WHERE a.company_id = $1 AND a.is_deleted = false AND t.is_deleted = false
      ORDER BY t.txn_date ASC;
    `, companyId);
    bankInvAllocInstallments = bankAllocRows;
  } catch (_) {}

  try {
    gstr2bRows = await db.$queryRawUnsafe(`
      SELECT
        id::text AS id,
        fin_year,
        return_period,
        supplier_gstin,
        supplier_name,
        invoice_no,
        invoice_date::text AS invoice_date,
        taxable_amount::text AS taxable_amount,
        cgst_amount::text AS cgst_amount,
        sgst_amount::text AS sgst_amount,
        igst_amount::text AS igst_amount,
        invoice_value::text AS invoice_value,
        itc_availability,
        ims_status
      FROM bank_gstr2b_entries
      WHERE company_id = $1
      ORDER BY invoice_date DESC NULLS LAST, uploaded_at DESC;
    `, companyId);
  } catch (_) {}

  try {
    manualReconLinks = await db.$queryRawUnsafe(`
      SELECT
        id::text AS id,
        source_type,
        source_id,
        erp_invoice_no,
        gstr2b_entry_id::text AS gstr2b_entry_id,
        match_action,
        notes,
        matched_by,
        matched_by_name,
        matched_at::text AS matched_at
      FROM gst_manual_recon_links
      WHERE company_id = $1;
    `, companyId);
  } catch (_) {}

  try {
    paymentAllocRows = await db.$queryRawUnsafe(`
      SELECT
        pa.doc_type,
        pa.doc_id,
        pa.amount::text AS amount,
        pa.kind,
        p.payment_no,
        p.pay_date::text AS pay_date,
        p.mode,
        p.reference_no,
        p.notes,
        COALESCE(ba.name, '') AS account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN bank_accounts ba ON ba.id = p.bank_account_id
      WHERE COALESCE(p.is_reversed, false) = false
      ORDER BY p.pay_date ASC, pa.id ASC;
    `);
  } catch (_) {}

  try {
    poPaidSnapshots = await db.$queryRawUnsafe(`
      SELECT id, COALESCE(paid_amount, 0)::text AS paid_amount, COALESCE("paymentStatus", 'UNPAID') AS payment_status,
             payment_mode, payment_ref, payment_date::text AS payment_date, payment_history
      FROM "RawMaterialPO"
      WHERE "deletedAt" IS NULL;
    `);
  } catch (_) {}

  try {
    orderPaidSnapshots = await db.$queryRawUnsafe(`
      SELECT id, COALESCE(amount_paid, 0)::text AS amount_paid, COALESCE(payment_status, 'PENDING') AS payment_status,
             payment_mode, due_date::text AS due_date
      FROM customer_orders
      WHERE deleted_at IS NULL
        AND type IN ('Invoice', 'Tax Invoice', 'POS')
        AND COALESCE(is_sample, false) = false
        AND COALESCE(order_mode, '') <> 'SAMPLE'
        AND UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED');
    `);
  } catch (_) {}

  try {
    expensePaidSnapshots = await db.$queryRawUnsafe(`
      SELECT id, COALESCE("paidAmount", 0)::text AS paid_amount, COALESCE("paymentStatus", 'PAID') AS payment_status,
             "paymentMode" AS payment_mode, "paymentRef" AS payment_ref, date::text AS pay_date
      FROM "Expense";
    `);
  } catch (_) {}

  try {
    periodStates = await db.$queryRawUnsafe(`
      SELECT
        fin_year, month,
        opening_igst_itc::text AS opening_igst_itc,
        opening_cgst_itc::text AS opening_cgst_itc,
        opening_sgst_itc::text AS opening_sgst_itc,
        opening_cash_balance::text AS opening_cash_balance,
        inventory_accounting_mode,
        itc_claim_mode,
        gstr1_status, gstr1_arn, gstr1_filed_date::text AS gstr1_filed_date,
        gstr3b_status, gstr3b_arn, gstr3b_filed_date::text AS gstr3b_filed_date,
        notes, updated_at::text AS updated_at
      FROM gst_period_state
      WHERE company_id = $1;
    `, companyId);
  } catch (_) {}

  try {
    cashChallans = await db.$queryRawUnsafe(`
      SELECT
        id::text AS id,
        fin_year,
        month,
        challan_no,
        cpin,
        deposit_date::text AS deposit_date,
        tax_head,
        minor_head,
        amount::text AS amount,
        payment_mode,
        bank_txn_id::text AS bank_txn_id,
        notes,
        created_at::text AS created_at
      FROM gst_cash_challan
      WHERE company_id = $1
      ORDER BY deposit_date DESC, created_at DESC;
    `, companyId);
  } catch (_) {}

  // Map Bank GST metadata back to ERP vouchers by sourceId or invoiceNo
  const erpVoucherById = new Map();
  const erpVoucherByInvNo = new Map();
  for (const v of vouchers) {
    erpVoucherById.set(`${v.sourceType}|${v.sourceId}`, v);
    if (v.invoiceNo) {
      const k = normInvKey('', v.invoiceNo).inv;
      if (k && !erpVoucherByInvNo.has(k)) erpVoucherByInvNo.set(k, v);
    }
    if (v.voucherNo) {
      const k = normInvKey('', v.voucherNo).inv;
      if (k && !erpVoucherByInvNo.has(k)) erpVoucherByInvNo.set(k, v);
    }
  }

  const bankAllocsByTxn = new Map();
  for (const a of bankAllocRows || []) {
    if (!bankAllocsByTxn.has(a.txn_id)) bankAllocsByTxn.set(a.txn_id, []);
    bankAllocsByTxn.get(a.txn_id).push(a);
  }

  const voucherBankEnrichment = new Map(); // voucher.id -> { treatment, foundInGstr2b, imsStatus }
  const syntheticBankVouchers = [];

  for (const b of bankGstRows || []) {
    const txnDate = String(b.txn_date || '').slice(0, 10);
    const debitPaise = toPaise(b.debit);
    const creditPaise = toPaise(b.credit);
    const treatment = String(b.treatment || 'Unreviewed');

    // Auto-detect Statutory Tax Payments (PMT-06 GST Challan / Tax / Govt fee)
    if (
      treatment === 'Government fee / tax'
      && debitPaise > 0
      && /(GST|PMT|CHALLAN|CGST|SGST|IGST|CPIN)/i.test(`${b.description} ${b.notes} ${b.party_name}`)
    ) {
      bankTaxPaymentRows.push({
        id: `BANK_TAX:${b.txn_id}`,
        source: 'BANK_STATEMENT',
        date: txnDate,
        finYear: getIndianFinYear(txnDate),
        month: b.txn_month || '',
        challanNo: b.utr || b.ref_no || b.invoice_no || 'BANK-PMT',
        cpin: b.utr || b.ref_no || '',
        taxHead: 'COMBINED',
        minorHead: 'TAX',
        amountPaise: debitPaise,
        amount: fromPaise(debitPaise),
        paymentMode: `${b.account_name || 'Bank'} (${b.utr || b.ref_no || 'NEFT/RTGS'})`,
        notes: b.notes || b.description,
      });
    }

    const linkedAllocs = bankAllocsByTxn.get(b.txn_id) || [];
    let matchedAnyErp = false;
    for (const al of linkedAllocs) {
      const targetVoucher =
        erpVoucherById.get(`${String(al.invoice_source || '').toUpperCase()}|${al.invoice_id || ''}`)
        || erpVoucherByInvNo.get(normInvKey('', al.invoice_no).inv);
      if (targetVoucher) {
        matchedAnyErp = true;
        voucherBankEnrichment.set(targetVoucher.id, {
          treatment,
          foundInGstr2b: b.found_in_gstr2b,
          imsStatus: b.ims_status,
          bankTxnId: b.txn_id,
        });
      }
    }

    if (!matchedAnyErp && b.invoice_no) {
      const directMatch = erpVoucherByInvNo.get(normInvKey('', b.invoice_no).inv);
      if (directMatch) {
        matchedAnyErp = true;
        voucherBankEnrichment.set(directMatch.id, {
          treatment,
          foundInGstr2b: b.found_in_gstr2b,
          imsStatus: b.ims_status,
          bankTxnId: b.txn_id,
        });
      }
    }

    // Include unlinked standalone Bank GST entries (e.g. RCM, Import BOE IGST, Sec 17(5) Blocked, Direct Vendor Expenses)
    const cgstP = toPaise(b.cgst_amount);
    const sgstP = toPaise(b.sgst_amount);
    const igstP = toPaise(b.igst_amount);
    const taxableP = toPaise(b.taxable_amount);
    const totalGstP = cgstP + sgstP + igstP;
    const isOutwardTreatment = ['Sales receipt', 'Export / Zero-rated receipt (LUT / IGST)', 'Advance received from customer'].includes(treatment);
    const isInwardGstTreatment = [
      'Purchase: ITC to verify',
      'Asset / Capital Goods (ITC to verify)',
      'Import / BOE IGST (ITC to verify)',
      'Reverse charge check',
      'ITC blocked / not eligible',
      'Composition / Unregistered supplier (No ITC)',
    ].includes(treatment);

    if (!matchedAnyErp && b.is_reviewed && (isOutwardTreatment || isInwardGstTreatment) && (totalGstP > 0 || taxableP > 0)) {
      const partyGstin = String(b.gstin || '').trim().toUpperCase();
      const gstState = getStateCodeFromGstin(partyGstin) || companyStateCode;
      const isInterState = igstP > 0 || (gstState && companyStateCode && gstState !== companyStateCode);
      const isRcm = treatment === 'Reverse charge check';
      const isBlocked = treatment === 'ITC blocked / not eligible' || treatment === 'Composition / Unregistered supplier (No ITC)';
      const isZeroRated = treatment === 'Export / Zero-rated receipt (LUT / IGST)';
      const isImport = treatment === 'Import / BOE IGST (ITC to verify)';
      const effTaxableP = taxableP > 0 ? taxableP : (isOutwardTreatment ? creditPaise : debitPaise);
      const effGrandP = isOutwardTreatment ? (creditPaise || effTaxableP + totalGstP) : (debitPaise || effTaxableP + totalGstP);
      const effRate = effTaxableP > 0 && totalGstP > 0 ? Number(((totalGstP / effTaxableP) * 100).toFixed(2)) : 0;

      syntheticBankVouchers.push({
        id: `BANK_GST:${b.txn_id}`,
        sourceType: 'BANK_GST',
        sourceId: b.txn_id,
        categoryGroup: isOutwardTreatment ? 'SALES' : 'PURCHASE',
        voucherType: isRcm
          ? 'Bank RCM Inward'
          : (isImport ? 'Import BOE IGST' : (isOutwardTreatment ? 'Bank Sales Receipt' : 'Bank Purchase/Expense')),
        voucherNo: b.utr || b.ref_no || `BNK-${b.txn_id.slice(0, 6).toUpperCase()}`,
        invoiceNo: b.invoice_no || b.ref_no || b.utr || `BNK-${b.txn_id.slice(0, 6).toUpperCase()}`,
        date: txnDate,
        invoiceDate: b.invoice_date ? String(b.invoice_date).slice(0, 10) : txnDate,
        finYear: getIndianFinYear(txnDate),
        partyId: `BANK-${b.txn_id.slice(0, 8)}`,
        partyName: b.party_name || b.description || 'Bank Party',
        partyGstin,
        placeOfSupply: gstState,
        isInterState,
        isReverseCharge: isRcm,
        isItcBlocked: isBlocked,
        isZeroRated,
        isImportGoods: isImport,
        isCompositionOrUnreg: treatment === 'Composition / Unregistered supplier (No ITC)',
        status: 'POSTED',
        paymentStatus: 'PAID',
        taxablePaise: effTaxableP,
        cgstPaise: cgstP,
        sgstPaise: sgstP,
        igstPaise: igstP,
        totalGstPaise: totalGstP,
        chargesPaise: 0,
        discountPaise: 0,
        roundOffPaise: 0,
        grandTotalPaise: effGrandP,
        debitPaise: isOutwardTreatment ? 0 : effGrandP,
        creditPaise: isOutwardTreatment ? effGrandP : 0,
        bankReviewMeta: {
          treatment,
          foundInGstr2b: b.found_in_gstr2b,
          imsStatus: b.ims_status,
          bankTxnId: b.txn_id,
        },
        drilldownPath: `/finance/gst?txnId=${encodeURIComponent(b.txn_id)}`,
        splits: [{
          bucket: {
            rateKey: isZeroRated ? 'ZERO_RATED' : (effRate > 0 ? `GST_${effRate}` : 'UNAVAILABLE'),
            rate: effRate,
            label: isZeroRated ? 'Zero Rated' : `GST @ ${effRate}%`,
            classification: isZeroRated ? 'Zero Rated' : (effRate > 0 ? 'Taxable GST' : 'Exempt / Unregistered'),
          },
          hsnSet: new Set(b.hsn_sac ? [b.hsn_sac] : []),
          taxablePaise: effTaxableP,
          cgstPaise: cgstP,
          sgstPaise: sgstP,
          igstPaise: igstP,
          totalGstPaise: totalGstP,
          shareTotalPaise: effGrandP,
        }],
        lineItems: [{
          itemName: b.notes || b.description || treatment,
          hsnSac: b.hsn_sac || '',
          quantity: 1,
          uom: 'NOS',
          taxableAmount: fromPaise(effTaxableP),
          gstRate: effRate,
          classification: isZeroRated ? 'Zero Rated' : 'Taxable GST',
          cgstAmount: fromPaise(cgstP),
          sgstAmount: fromPaise(sgstP),
          igstAmount: fromPaise(igstP),
        }],
      });
    }
  }

  // Build Installment / Partial Payment Map across payment_allocations, bank_txn_invoice_allocations & doc headers
  const installmentsByVoucherId = new Map();
  const pushInst = (voucherId, inst) => {
    if (!voucherId) return;
    if (!installmentsByVoucherId.has(voucherId)) installmentsByVoucherId.set(voucherId, []);
    installmentsByVoucherId.get(voucherId).push(inst);
  };

  for (const pa of paymentAllocRows || []) {
    const dt = String(pa.doc_type || '').toUpperCase();
    const mappedType = dt === 'SALES_ORDER' ? 'SALES_INVOICE' : dt;
    const matched = erpVoucherById.get(`${dt}|${pa.doc_id}`) || erpVoucherById.get(`${mappedType}|${pa.doc_id}`);
    if (matched) {
      pushInst(matched.id, {
        id: `PAY-${pa.payment_no}`,
        source: 'FINANCE_PAYMENT',
        date: String(pa.pay_date || '').slice(0, 10),
        refNo: pa.payment_no || pa.reference_no || 'PAY',
        mode: pa.mode || 'BANK',
        accountName: pa.account_name || '',
        kind: pa.kind || 'SETTLEMENT',
        amountPaise: toPaise(pa.amount),
        notes: pa.notes || '',
      });
    }
  }

  for (const bi of bankInvAllocInstallments || []) {
    const src = String(bi.invoice_source || '').toUpperCase();
    const matched =
      erpVoucherById.get(`${src}|${bi.invoice_id || ''}`)
      || (src === 'SALES_ORDER' ? erpVoucherById.get(`SALES_INVOICE|${bi.invoice_id || ''}`) : null)
      || erpVoucherByInvNo.get(normInvKey('', bi.invoice_no).inv);
    if (matched) {
      pushInst(matched.id, {
        id: `BNK-${bi.txn_id.slice(0, 8)}`,
        source: 'BANK_STATEMENT',
        date: String(bi.txn_date || '').slice(0, 10),
        refNo: bi.utr || bi.ref_no || 'BANK',
        mode: bi.mode || 'BANK_TRANSFER',
        accountName: bi.account_name || '',
        kind: 'BANK_ALLOC',
        amountPaise: toPaise(bi.allocated_amount),
        notes: bi.description || '',
      });
    }
  }

  const paidSnapshotByVoucherId = new Map();
  for (const po of poPaidSnapshots || []) {
    const vid = `PURCHASE_ORDER:${po.id}`;
    paidSnapshotByVoucherId.set(vid, {
      paidPaise: toPaise(po.paid_amount),
      status: String(po.payment_status || 'UNPAID').toUpperCase(),
      mode: po.payment_mode || '',
      ref: po.payment_ref || '',
      date: po.payment_date ? String(po.payment_date).slice(0, 10) : '',
      history: Array.isArray(po.payment_history) ? po.payment_history : [],
    });
    if (Array.isArray(po.payment_history)) {
      po.payment_history.forEach((h, hIdx) => {
        const amtP = toPaise(h.amount || h.paidAmount);
        if (amtP > 0) {
          pushInst(vid, {
            id: `POHIST-${hIdx + 1}`,
            source: 'PO_HISTORY',
            date: String(h.date || h.paymentDate || po.payment_date || '').slice(0, 10),
            refNo: h.ref || h.referenceNo || h.mode || `Inst #${hIdx + 1}`,
            mode: h.mode || h.paymentMode || po.payment_mode || 'BANK',
            accountName: '',
            kind: 'INSTALLMENT',
            amountPaise: amtP,
            notes: h.notes || '',
          });
        }
      });
    }
  }
  for (const co of orderPaidSnapshots || []) {
    const invId = erpVoucherById.get(`SALES_INVOICE|${co.id}`) ? `SALES_INVOICE:${co.id}` : `SALES_ORDER:${co.id}`;
    paidSnapshotByVoucherId.set(invId, {
      paidPaise: toPaise(co.amount_paid),
      status: String(co.payment_status || 'UNPAID').toUpperCase(),
      mode: co.payment_mode || '',
      dueDate: co.due_date ? String(co.due_date).slice(0, 10) : '',
    });
  }
  for (const ex of expensePaidSnapshots || []) {
    paidSnapshotByVoucherId.set(`EXPENSE:${ex.id}`, {
      paidPaise: toPaise(ex.paid_amount),
      status: String(ex.payment_status || 'PAID').toUpperCase(),
      mode: ex.payment_mode || 'CASH',
      ref: ex.payment_ref || '',
      date: ex.pay_date ? String(ex.pay_date).slice(0, 10) : '',
    });
  }

  const todayMs = Date.now();
  const buildVoucherInstallmentsMeta = (v, isBankPaid = false) => {
    const absGrandP = Math.abs(v.grandTotalPaise || 0);
    const snap = paidSnapshotByVoucherId.get(v.id);
    const rawList = [...(installmentsByVoucherId.get(v.id) || [])];

    // Deduplicate identical date+amount entries between Bank Alloc & PO History / Payment Voucher
    const dedupedList = [];
    const seenSig = new Set();
    for (const item of rawList) {
      const sig = `${item.date}|${item.amountPaise}|${item.refNo}`;
      if (!seenSig.has(sig)) {
        seenSig.add(sig);
        dedupedList.push(item);
      }
    }

    const trackedSumP = dedupedList.reduce((s, it) => s + it.amountPaise, 0);
    let totalPaidP = Math.max(trackedSumP, snap?.paidPaise || 0);
    if (isBankPaid && absGrandP > 0) totalPaidP = absGrandP;
    if (totalPaidP === 0 && String(v.paymentStatus || '').toUpperCase() === 'PAID') totalPaidP = absGrandP;
    if (totalPaidP > absGrandP && absGrandP > 0) totalPaidP = absGrandP;

    if (totalPaidP > trackedSumP + 50) {
      dedupedList.push({
        id: 'DIRECT-ERP',
        source: 'DIRECT_SETTLEMENT',
        date: snap?.date || v.date || '',
        refNo: snap?.ref || 'ERP Settlement',
        mode: snap?.mode || 'BANK / CASH',
        accountName: '',
        kind: 'DIRECT',
        amountPaise: totalPaidP - trackedSumP,
        notes: 'Recorded directly on invoice / voucher',
      });
    }

    const balanceDueP = Math.max(0, absGrandP - totalPaidP);
    const paidPercent = absGrandP > 0 ? Math.min(100, Math.round((totalPaidP / absGrandP) * 1000) / 10) : 100;
    const derivedStatus = absGrandP <= 0
      ? String(v.paymentStatus || 'PAID').toUpperCase()
      : (balanceDueP <= 100 ? 'PAID' : (totalPaidP > 50 ? 'PARTIAL' : 'UNPAID'));

    const invDateStr = v.invoiceDate || v.date;
    const invTimeMs = invDateStr ? new Date(invDateStr).getTime() : NaN;
    const daysSinceInvoice = Number.isFinite(invTimeMs) ? Math.max(0, Math.floor((todayMs - invTimeMs) / 86400000)) : 0;
    const totalGstP = Math.abs((v.cgstPaise || 0) + (v.sgstPaise || 0) + (v.igstPaise || 0));
    const hasUnpaidPurchaseBalance = v.categoryGroup === 'PURCHASE' && !v.isReturn && balanceDueP > 100 && totalGstP > 0;
    const rule37Risk = !hasUnpaidPurchaseBalance
      ? 'NONE'
      : (daysSinceInvoice > 180 ? 'OVERDUE_180D' : (daysSinceInvoice >= 150 ? 'DUE_SOON_150D' : 'WITHIN_TERM'));
    const rule37ItcAtRiskP = hasUnpaidPurchaseBalance && absGrandP > 0
      ? Math.round((totalGstP * balanceDueP) / absGrandP)
      : 0;

    return {
      invoiceTotal: fromPaise(absGrandP),
      paidAmount: fromPaise(totalPaidP),
      balanceDue: fromPaise(balanceDueP),
      paidPercent,
      paymentStatus: derivedStatus,
      installmentCount: dedupedList.length,
      isPartialInstallment: derivedStatus === 'PARTIAL' || dedupedList.length > 1,
      dueDate: snap?.dueDate || '',
      daysSinceInvoice,
      rule37Risk,
      rule37DaysRemaining: Math.max(0, 180 - daysSinceInvoice),
      rule37ItcAtRisk: fromPaise(rule37ItcAtRiskP),
      installments: dedupedList.map((it, idx) => ({
        srNo: idx + 1,
        id: it.id,
        source: it.source,
        date: it.date,
        refNo: it.refNo,
        mode: it.mode,
        accountName: it.accountName,
        kind: it.kind,
        amount: fromPaise(it.amountPaise),
        notes: it.notes,
      })),
    };
  };

  // Merge Bank review enrichment + Installment metadata onto ERP vouchers cleanly
  const enrichedErpVouchers = vouchers.map((v) => {
    const bankMeta = voucherBankEnrichment.get(v.id) || null;
    const isRcm = Boolean(v.isReverseCharge || bankMeta?.treatment === 'Reverse charge check');
    const isBlocked = Boolean(
      bankMeta?.treatment === 'ITC blocked / not eligible'
      || bankMeta?.treatment === 'Composition / Unregistered supplier (No ITC)'
    );
    const installmentMeta = buildVoucherInstallmentsMeta(v, false);
    return {
      ...v,
      paymentStatus: installmentMeta.paymentStatus,
      installmentMeta,
      isReverseCharge: isRcm,
      isItcBlocked: isBlocked,
      isCompositionOrUnreg: bankMeta?.treatment === 'Composition / Unregistered supplier (No ITC)',
      bankReviewMeta: bankMeta,
    };
  });

  const enrichedBankVouchers = syntheticBankVouchers.map((bv) => ({
    ...bv,
    installmentMeta: buildVoucherInstallmentsMeta(bv, true),
  }));

  return {
    allVouchers: [...enrichedErpVouchers, ...enrichedBankVouchers],
    bankGstRows,
    gstr2bRows,
    manualReconLinks,
    periodStates,
    cashChallans,
    bankTaxPaymentRows,
  };
}

// ============================================================================
// 3. GSTR-1 BUILDER (OUTWARD SUPPLIES RETURN)
// ============================================================================

function buildGstr1Return(periodVouchers, companyInfo = {}, periodMeta = {}) {
  const companyStateCode = String(companyInfo.stateCode || getStateCodeFromGstin(companyInfo.companyGstin) || '33');
  const openSalesOrders = periodVouchers.filter((v) => v.sourceType === 'SALES_ORDER');
  const outwardDocs = periodVouchers.filter(
    (v) => v.categoryGroup === 'SALES' && v.sourceType !== 'SALES_ORDER'
  );

  const b2bInvoices = [];
  const b2clInvoices = [];
  const b2csMap = new Map();
  const b2csInvoices = [];
  const exportsInvoices = [];
  const nilExemptInvoices = [];
  const cdnrNotes = [];
  const cdnurNotes = [];
  const hsnAggMap = new Map();

  const invNumbers = [];
  const posNumbers = [];
  const crNoteNumbers = [];

  for (const v of outwardDocs) {
    const gstinCheck = validateGstinChecksum(v.partyGstin);
    const hasGstin = !gstinCheck.isBlank && gstinCheck.formatValid;
    const gstinWarning = hasGstin && !gstinCheck.valid ? gstinCheck.error : '';
    const posCode = String(v.placeOfSupply || getStateCodeFromGstin(v.partyGstin) || companyStateCode).padStart(2, '0').slice(0, 2);
    const posLabel = inferPosLabel(posCode, companyStateCode);
    const isInter = Boolean(v.isInterState) || posCode !== companyStateCode || v.igstPaise > 0;
    const absTaxableP = Math.abs(v.taxablePaise);
    const absCgstP = Math.abs(v.cgstPaise);
    const absSgstP = Math.abs(v.sgstPaise);
    const absIgstP = Math.abs(v.igstPaise);
    const absGstP = absCgstP + absSgstP + absIgstP;
    const absGrandP = Math.abs(v.grandTotalPaise);

    if (v.isReturn) {
      crNoteNumbers.push(v.voucherNo);
      const row = {
        id: v.id,
        sourceId: v.sourceId,
        noteNo: v.voucherNo,
        noteDate: v.date,
        origInvoiceNo: v.invoiceNo,
        customerName: v.partyName,
        customerGstin: hasGstin ? gstinCheck.cleaned : '',
        pos: posLabel,
        noteType: 'Credit Note',
        taxable: fromPaise(absTaxableP),
        cgst: fromPaise(absCgstP),
        sgst: fromPaise(absSgstP),
        igst: fromPaise(absIgstP),
        totalTax: fromPaise(absGstP),
        noteValue: fromPaise(absGrandP),
        drilldownPath: v.drilldownPath,
      };
      if (hasGstin) cdnrNotes.push(row);
      else cdnurNotes.push(row);
    } else {
      if (v.voucherType.includes('POS')) posNumbers.push(v.voucherNo);
      else invNumbers.push(v.voucherNo);

      const primaryRate = v.splits.reduce((maxR, sp) => (
        sp.bucket.rate !== null && sp.bucket.rate > maxR ? sp.bucket.rate : maxR
      ), 0);

      const allExemptOrNil = v.splits.length > 0 && v.splits.every((sp) => (
        ['EXEMPT', 'NIL_RATED', 'NON_GST'].includes(sp.bucket.rateKey) || (sp.bucket.rate === 0 && absGstP === 0)
      ));

      const baseRow = {
        id: v.id,
        sourceId: v.sourceId,
        sourceType: v.sourceType,
        invoiceNo: v.invoiceNo || v.voucherNo,
        invoiceDate: v.date,
        customerName: v.partyName,
        customerGstin: hasGstin ? gstinCheck.cleaned : (v.partyGstin || ''),
        gstinWarning,
        pos: posLabel,
        supplyType: isInter ? 'Inter-State' : 'Intra-State',
        reverseCharge: v.isReverseCharge ? 'Y' : 'N',
        gstRate: primaryRate,
        taxable: fromPaise(v.taxablePaise),
        cgst: fromPaise(v.cgstPaise),
        sgst: fromPaise(v.sgstPaise),
        igst: fromPaise(v.igstPaise),
        totalTax: fromPaise(v.totalGstPaise),
        invoiceValue: fromPaise(v.grandTotalPaise),
        paymentStatus: v.paymentStatus,
        installmentMeta: v.installmentMeta || null,
        drilldownPath: v.drilldownPath,
      };

      if (v.isZeroRated || v.splits.some((sp) => sp.bucket.rateKey === 'ZERO_RATED')) {
        exportsInvoices.push(baseRow);
      } else if (allExemptOrNil && absGstP === 0) {
        nilExemptInvoices.push(baseRow);
      } else if (hasGstin) {
        b2bInvoices.push(baseRow);
      } else if (isInter && absGrandP > 25000000) {
        // B2C Large > ₹2,50,000
        b2clInvoices.push(baseRow);
      } else {
        b2csInvoices.push(baseRow);
        for (const sp of v.splits) {
          if (['EXEMPT', 'NIL_RATED', 'NON_GST'].includes(sp.bucket.rateKey)) continue;
          const r = sp.bucket.rate ?? 0;
          const bKey = `${isInter ? 'INTER' : 'INTRA'}|${posCode}|${r}`;
          if (!b2csMap.has(bKey)) {
            b2csMap.set(bKey, {
              supplyType: isInter ? 'Inter-State' : 'Intra-State',
              pos: posLabel,
              rate: r,
              invoiceCount: 0,
              taxablePaise: 0,
              cgstPaise: 0,
              sgstPaise: 0,
              igstPaise: 0,
            });
          }
          const agg = b2csMap.get(bKey);
          agg.invoiceCount += 1;
          agg.taxablePaise += sp.taxablePaise;
          agg.cgstPaise += sp.cgstPaise;
          agg.sgstPaise += sp.sgstPaise;
          agg.igstPaise += sp.igstPaise;
        }
      }
    }

    // Table 12 HSN Summary across outward invoices & credit notes (returns subtract cleanly)
    const sign = v.isReturn ? -1 : 1;
    for (const item of v.lineItems || []) {
      const hsn = String(item.hsnSac || '').trim() || 'UNCLASSIFIED';
      const uqc = String(item.uom || 'NOS').toUpperCase();
      const rate = Number(item.gstRate || 0);
      const hKey = `${hsn}|${uqc}|${rate}`;
      if (!hsnAggMap.has(hKey)) {
        hsnAggMap.set(hKey, {
          hsnCode: hsn,
          description: item.itemName || 'Finished Goods',
          uqc,
          rate,
          qty: 0,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
        });
      }
      const hAgg = hsnAggMap.get(hKey);
      hAgg.qty += sign * Number(item.quantity || 0);
      hAgg.taxablePaise += sign * toPaise(item.taxableAmount);
      hAgg.cgstPaise += sign * toPaise(item.cgstAmount);
      hAgg.sgstPaise += sign * toPaise(item.sgstAmount);
      hAgg.igstPaise += sign * toPaise(item.igstAmount);
    }
  }

  const b2csSummary = Array.from(b2csMap.values())
    .sort((a, b) => a.pos.localeCompare(b.pos) || a.rate - b.rate)
    .map((x) => ({
      supplyType: x.supplyType,
      pos: x.pos,
      rate: x.rate,
      invoiceCount: x.invoiceCount,
      taxable: fromPaise(x.taxablePaise),
      cgst: fromPaise(x.cgstPaise),
      sgst: fromPaise(x.sgstPaise),
      igst: fromPaise(x.igstPaise),
      totalTax: fromPaise(x.cgstPaise + x.sgstPaise + x.igstPaise),
    }));

  const hsnSummary = Array.from(hsnAggMap.values())
    .sort((a, b) => a.hsnCode.localeCompare(b.hsnCode) || a.rate - b.rate)
    .map((h) => ({
      hsnCode: h.hsnCode,
      description: h.description,
      uqc: h.uqc,
      rate: h.rate,
      qty: Number(h.qty.toFixed(3)),
      taxable: fromPaise(h.taxablePaise),
      cgst: fromPaise(h.cgstPaise),
      sgst: fromPaise(h.sgstPaise),
      igst: fromPaise(h.igstPaise),
      totalTax: fromPaise(h.cgstPaise + h.sgstPaise + h.igstPaise),
      totalValue: fromPaise(h.taxablePaise + h.cgstPaise + h.sgstPaise + h.igstPaise),
    }));

  // Net outward summary across all tables (Sales minus Credit Notes)
  let netTaxableP = 0;
  let netCgstP = 0;
  let netSgstP = 0;
  let netIgstP = 0;
  let netTotalP = 0;
  for (const v of outwardDocs) {
    netTaxableP += v.taxablePaise;
    netCgstP += v.cgstPaise;
    netSgstP += v.sgstPaise;
    netIgstP += v.igstPaise;
    netTotalP += v.grandTotalPaise;
  }

  const summarizeSection = (arr) => arr.reduce(
    (acc, r) => ({
      count: acc.count + 1,
      taxable: Number((acc.taxable + Number(r.taxable || 0)).toFixed(2)),
      cgst: Number((acc.cgst + Number(r.cgst || 0)).toFixed(2)),
      sgst: Number((acc.sgst + Number(r.sgst || 0)).toFixed(2)),
      igst: Number((acc.igst + Number(r.igst || 0)).toFixed(2)),
      totalTax: Number((acc.totalTax + Number(r.totalTax || 0)).toFixed(2)),
      totalValue: Number((acc.totalValue + Number(r.invoiceValue || r.noteValue || 0)).toFixed(2)),
    }),
    { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, totalValue: 0 }
  );

  const buildSeriesRow = (docNature, nums) => {
    const sorted = [...nums].filter(Boolean).sort();
    return {
      docNature,
      srFrom: sorted[0] || '—',
      srTo: sorted[sorted.length - 1] || '—',
      totalIssued: sorted.length,
      cancelled: 0,
      netIssued: sorted.length,
    };
  };

  const docSeries = [
    buildSeriesRow('Invoices for outward supply', invNumbers),
    buildSeriesRow('Retail / POS Bills', posNumbers),
    buildSeriesRow('Credit Notes (Sales Returns)', crNoteNumbers),
  ].filter((d) => d.totalIssued > 0);

  // Build Official GSTN GSTR-1 Offline JSON Schema
  const b2bByGstin = new Map();
  for (const r of b2bInvoices) {
    if (!b2bByGstin.has(r.customerGstin)) b2bByGstin.set(r.customerGstin, []);
    b2bByGstin.get(r.customerGstin).push({
      inum: r.invoiceNo,
      idt: r.invoiceDate ? r.invoiceDate.split('-').reverse().join('-') : '',
      val: r.invoiceValue,
      pos: String(r.pos || '33').slice(0, 2),
      rchrg: r.reverseCharge,
      inv_typ: 'R',
      itms: [{
        num: 1,
        itm_det: {
          rt: r.gstRate,
          txval: r.taxable,
          iamt: r.igst,
          camt: r.cgst,
          samt: r.sgst,
          csamt: 0,
        },
      }],
    });
  }

  const exportJson = {
    gstin: companyInfo.companyGstin || '',
    fp: periodMeta.returnPeriodCode || '',
    version: 'GST3.1.6',
    hash: 'hash',
    b2b: Array.from(b2bByGstin.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cl: b2clInvoices.map((r) => ({
      pos: String(r.pos || '33').slice(0, 2),
      inv: [{
        inum: r.invoiceNo,
        idt: r.invoiceDate ? r.invoiceDate.split('-').reverse().join('-') : '',
        val: r.invoiceValue,
        itms: [{ num: 1, itm_det: { rt: r.gstRate, txval: r.taxable, iamt: r.igst, csamt: 0 } }],
      }],
    })),
    b2cs: b2csSummary.map((r) => ({
      sply_ty: r.supplyType === 'Inter-State' ? 'INTER' : 'INTRA',
      pos: String(r.pos || '33').slice(0, 2),
      rt: r.rate,
      txval: r.taxable,
      camt: r.cgst,
      samt: r.sgst,
      iamt: r.igst,
      csamt: 0,
      typ: 'OE',
    })),
    cdnr: cdnrNotes.map((r) => ({
      ctin: r.customerGstin,
      nt: [{
        nt_num: r.noteNo,
        nt_dt: r.noteDate ? r.noteDate.split('-').reverse().join('-') : '',
        ntty: 'C',
        val: r.noteValue,
        pos: String(r.pos || '33').slice(0, 2),
        itms: [{ num: 1, itm_det: { rt: 0, txval: r.taxable, iamt: r.igst, camt: r.cgst, samt: r.sgst, csamt: 0 } }],
      }],
    })),
    hsn: {
      data: hsnSummary.map((h, i) => ({
        num: i + 1,
        hsn_sc: h.hsnCode,
        desc: h.description,
        uqc: h.uqc,
        qty: h.qty,
        rt: h.rate,
        txval: h.taxable,
        iamt: h.igst,
        camt: h.cgst,
        samt: h.sgst,
        val: h.totalValue,
      })),
    },
    doc_issue: { doc_det: docSeries },
  };

  return {
    summary: {
      totalOutwardCount: outwardDocs.length,
      netTaxable: fromPaise(netTaxableP),
      netCgst: fromPaise(netCgstP),
      netSgst: fromPaise(netSgstP),
      netIgst: fromPaise(netIgstP),
      netTotalTax: fromPaise(netCgstP + netSgstP + netIgstP),
      netInvoiceValue: fromPaise(netTotalP),
      openSalesOrdersCount: openSalesOrders.length,
      openSalesOrdersValue: fromPaise(openSalesOrders.reduce((s, o) => s + o.grandTotalPaise, 0)),
    },
    sections: {
      b2b: { summary: summarizeSection(b2bInvoices), rows: b2bInvoices },
      b2cl: { summary: summarizeSection(b2clInvoices), rows: b2clInvoices },
      b2cs: { summary: summarizeSection(b2csInvoices), summaryGroups: b2csSummary, rows: b2csInvoices },
      exports: { summary: summarizeSection(exportsInvoices), rows: exportsInvoices },
      nilExempt: { summary: summarizeSection(nilExemptInvoices), rows: nilExemptInvoices },
      cdnr: { summary: summarizeSection(cdnrNotes), rows: cdnrNotes },
      cdnur: { summary: summarizeSection(cdnurNotes), rows: cdnurNotes },
    },
    hsnSummary,
    docSeries,
    openSalesOrders: openSalesOrders.map((o) => ({
      id: o.sourceId,
      orderNo: o.voucherNo,
      date: o.date,
      customerName: o.partyName,
      customerGstin: o.partyGstin || 'Unregistered',
      taxable: fromPaise(o.taxablePaise),
      totalTax: fromPaise(o.totalGstPaise),
      grandTotal: fromPaise(o.grandTotalPaise),
      status: o.status,
      drilldownPath: o.drilldownPath,
    })),
    exportJson,
  };
}

// ============================================================================
// 4. GSTR-2B RECONCILIATION & ACCOUNTANT DISCREPANCY ENGINE
// ============================================================================

function buildGstr2bAndPurchaseRecon(periodVouchers, allGstr2bRows, dateWindow, finYearInfo, monthName, manualReconLinks = []) {
  const purchaseDocs = periodVouchers.filter((v) => v.categoryGroup === 'PURCHASE');

  // Filter GSTR-2B rows belonging to the active FY/Month period
  const periodGstr2b = (allGstr2bRows || []).filter((g) => {
    const gFy = normalizeFinYearParam(g.fin_year);
    const gMonth = normalizeMonthParam(g.return_period);
    if (!finYearInfo.isAll && g.fin_year && gFy.shortFy !== finYearInfo.shortFy) {
      return false;
    }
    if (monthName !== 'ALL' && g.return_period) {
      return gMonth.toLowerCase() === monthName.toLowerCase();
    }
    if (g.invoice_date) {
      return matchesDateWindow(String(g.invoice_date).slice(0, 10), dateWindow);
    }
    return finYearInfo.isAll && monthName === 'ALL';
  });

  // Index ALL GSTR-2B entries by id for manual cross-period linking + period entries by composite key
  const portalById = new Map();
  for (const g of allGstr2bRows || []) portalById.set(String(g.id), g);

  const manualByDocKey = new Map();
  for (const m of manualReconLinks || []) {
    manualByDocKey.set(`${String(m.source_type || '').toUpperCase()}|${m.source_id}`, m);
  }

  const portalByComposite = new Map();
  const portalByInv = new Map();
  const matchedPortalIds = new Set();

  for (const g of periodGstr2b) {
    const k = normInvKey(g.supplier_gstin, g.invoice_no);
    if (k.inv) {
      portalByComposite.set(k.composite, g);
      if (!portalByInv.has(k.inv)) portalByInv.set(k.inv, []);
      portalByInv.get(k.inv).push(g);
    }
  }

  let booksTaxableP = 0;
  let booksCgstP = 0;
  let booksSgstP = 0;
  let booksIgstP = 0;

  let matchedEligibleCgstP = 0;
  let matchedEligibleSgstP = 0;
  let matchedEligibleIgstP = 0;
  let missingIn2bCgstP = 0;
  let missingIn2bSgstP = 0;
  let missingIn2bIgstP = 0;
  let blockedItcCgstP = 0;
  let blockedItcSgstP = 0;
  let blockedItcIgstP = 0;
  let rcmInwardTaxableP = 0;
  let rcmInwardCgstP = 0;
  let rcmInwardSgstP = 0;
  let rcmInwardIgstP = 0;
  let importGoodsIgstP = 0;
  let importServicesIgstP = 0;
  let purchaseReturnCgstP = 0;
  let purchaseReturnSgstP = 0;
  let purchaseReturnIgstP = 0;

  const reconRows = [];
  let matchedCount = 0;
  let mismatchCount = 0;
  let missingIn2bCount = 0;
  let blockedCount = 0;

  for (const v of purchaseDocs) {
    const gstinCheck = validateGstinChecksum(v.partyGstin);
    const manualLink = manualByDocKey.get(`${String(v.sourceType || '').toUpperCase()}|${v.sourceId}`) || null;
    const invKeys = [v.invoiceNo, v.voucherNo]
      .filter(Boolean)
      .map((num) => normInvKey(v.partyGstin, num));

    let portalRow = null;
    if (manualLink?.gstr2b_entry_id) {
      portalRow = portalById.get(String(manualLink.gstr2b_entry_id)) || null;
    }
    if (!portalRow) {
      for (const k of invKeys) {
        portalRow = (k.g ? portalByComposite.get(k.composite) : null) || portalByInv.get(k.inv)?.[0] || null;
        if (portalRow) break;
      }
    }
    if (portalRow) matchedPortalIds.add(portalRow.id);

    if (v.isReturn) {
      purchaseReturnCgstP += Math.abs(v.cgstPaise);
      purchaseReturnSgstP += Math.abs(v.sgstPaise);
      purchaseReturnIgstP += Math.abs(v.igstPaise);
    } else if (v.isReverseCharge) {
      rcmInwardTaxableP += v.taxablePaise;
      rcmInwardCgstP += v.cgstPaise;
      rcmInwardSgstP += v.sgstPaise;
      rcmInwardIgstP += v.igstPaise;
    } else if (v.isImportGoods) {
      importGoodsIgstP += v.igstPaise;
    } else {
      booksTaxableP += v.taxablePaise;
      booksCgstP += v.cgstPaise;
      booksSgstP += v.sgstPaise;
      booksIgstP += v.igstPaise;
    }

    const portalCgstP = portalRow ? toPaise(portalRow.cgst_amount) : 0;
    const portalSgstP = portalRow ? toPaise(portalRow.sgst_amount) : 0;
    const portalIgstP = portalRow ? toPaise(portalRow.igst_amount) : 0;
    const portalTotalTaxP = portalCgstP + portalSgstP + portalIgstP;
    const portalTaxableP = portalRow ? toPaise(portalRow.taxable_amount) : 0;

    const booksTotalTaxP = v.cgstPaise + v.sgstPaise + v.igstPaise;
    const gstDiffP = booksTotalTaxP - portalTotalTaxP;

    const portalGstin = portalRow ? String(portalRow.supplier_gstin || '').trim().toUpperCase() : '';
    const gstinDiffers = Boolean(portalRow && gstinCheck.cleaned && portalGstin && gstinCheck.cleaned !== portalGstin);
    const dateDiffers = Boolean(
      portalRow && portalRow.invoice_date && v.invoiceDate
      && String(portalRow.invoice_date).slice(0, 10) !== String(v.invoiceDate).slice(0, 10)
    );
    const taxDiffers = Boolean(portalRow && Math.abs(booksTotalTaxP - portalTotalTaxP) > 100);
    const imsRejected = Boolean(portalRow && String(portalRow.ims_status || '').toLowerCase() === 'rejected');
    const portalItcNo = Boolean(portalRow && String(portalRow.itc_availability || '').toLowerCase() === 'no');
    const isManuallyMarked2B = v.bankReviewMeta?.foundInGstr2b === 'Yes';

    // Determine Recon Status & 5-Point Accountant Investigation Checks (respecting Manual Recon override!)
    let reconStatus = 'NO_GST';
    let itcEligibleIn3B = false;
    const manualAction = manualLink ? String(manualLink.match_action || 'MANUAL_MATCH').toUpperCase() : '';

    if (manualAction === 'DEFER_TO_NEXT_PERIOD') {
      reconStatus = 'DEFERRED_NEXT_PERIOD';
      missingIn2bCount += 1;
      missingIn2bCgstP += v.cgstPaise;
      missingIn2bSgstP += v.sgstPaise;
      missingIn2bIgstP += v.igstPaise;
    } else if (manualAction === 'MARK_INELIGIBLE') {
      reconStatus = 'INELIGIBLE_MANUAL';
      blockedCount += 1;
      blockedItcCgstP += v.cgstPaise;
      blockedItcSgstP += v.sgstPaise;
      blockedItcIgstP += v.igstPaise;
    } else if (v.isReturn) {
      reconStatus = 'DEBIT_NOTE_REVERSAL';
      blockedCount += 1;
    } else if (v.isItcBlocked || v.isCompositionOrUnreg) {
      reconStatus = 'INELIGIBLE_BLOCKED';
      blockedCount += 1;
      blockedItcCgstP += v.cgstPaise;
      blockedItcSgstP += v.sgstPaise;
      blockedItcIgstP += v.igstPaise;
    } else if (v.isReverseCharge) {
      reconStatus = 'RCM_LIABILITY';
    } else if (v.isImportGoods) {
      reconStatus = 'IMPORT_BOE_IGST';
      itcEligibleIn3B = true;
    } else if (booksTotalTaxP === 0) {
      reconStatus = 'NO_GST';
    } else if (portalRow && (manualAction === 'MANUAL_MATCH' || manualAction === 'FORCE_MISMATCH_ACCEPT')) {
      reconStatus = manualAction === 'FORCE_MISMATCH_ACCEPT' ? 'MANUAL_MISMATCH_ACCEPTED' : 'MATCHED_MANUAL';
      matchedCount += 1;
      matchedEligibleCgstP += manualAction === 'FORCE_MISMATCH_ACCEPT' ? Math.min(v.cgstPaise, portalCgstP) : (v.cgstPaise || portalCgstP);
      matchedEligibleSgstP += manualAction === 'FORCE_MISMATCH_ACCEPT' ? Math.min(v.sgstPaise, portalSgstP) : (v.sgstPaise || portalSgstP);
      matchedEligibleIgstP += manualAction === 'FORCE_MISMATCH_ACCEPT' ? Math.min(v.igstPaise, portalIgstP) : (v.igstPaise || portalIgstP);
      itcEligibleIn3B = true;
    } else if (portalRow) {
      if (gstinDiffers || taxDiffers) {
        reconStatus = gstinDiffers ? 'GSTIN_MISMATCH' : 'AMOUNT_MISMATCH';
        mismatchCount += 1;
        // Claim up to lesser verified GSTR-2B amount unless rejected
        if (!imsRejected && !portalItcNo) {
          matchedEligibleCgstP += Math.min(v.cgstPaise, portalCgstP);
          matchedEligibleSgstP += Math.min(v.sgstPaise, portalSgstP);
          matchedEligibleIgstP += Math.min(v.igstPaise, portalIgstP);
          itcEligibleIn3B = true;
        }
        if (booksTotalTaxP > portalTotalTaxP) {
          missingIn2bCgstP += Math.max(0, v.cgstPaise - portalCgstP);
          missingIn2bSgstP += Math.max(0, v.sgstPaise - portalSgstP);
          missingIn2bIgstP += Math.max(0, v.igstPaise - portalIgstP);
        }
      } else if (portalItcNo || imsRejected) {
        reconStatus = 'INELIGIBLE_IN_2B';
        blockedCount += 1;
        blockedItcCgstP += v.cgstPaise;
        blockedItcSgstP += v.sgstPaise;
        blockedItcIgstP += v.igstPaise;
      } else {
        reconStatus = 'MATCHED';
        matchedCount += 1;
        matchedEligibleCgstP += v.cgstPaise;
        matchedEligibleSgstP += v.sgstPaise;
        matchedEligibleIgstP += v.igstPaise;
        itcEligibleIn3B = true;
      }
    } else if (isManuallyMarked2B) {
      reconStatus = 'MATCHED_BANK_VERIFIED';
      matchedCount += 1;
      matchedEligibleCgstP += v.cgstPaise;
      matchedEligibleSgstP += v.sgstPaise;
      matchedEligibleIgstP += v.igstPaise;
      itcEligibleIn3B = true;
    } else {
      reconStatus = 'MISSING_IN_GSTR2B';
      missingIn2bCount += 1;
      missingIn2bCgstP += v.cgstPaise;
      missingIn2bSgstP += v.sgstPaise;
      missingIn2bIgstP += v.igstPaise;
    }

    const investigationReasons = [];
    if (manualLink) {
      investigationReasons.push(
        `Manual Action (${manualLink.match_action})${portalRow ? ` linked to 2B Inv ${portalRow.invoice_no}` : ''}${manualLink.notes ? `: ${manualLink.notes}` : ''}`
      );
    }
    if (booksTotalTaxP > 0 && !gstinCheck.valid && !manualLink) investigationReasons.push(gstinCheck.error);
    if (gstinDiffers && !manualLink) investigationReasons.push(`GSTIN mismatch: Books (${gstinCheck.cleaned}) vs 2B (${portalGstin})`);
    if (booksTotalTaxP > 0 && !portalRow && !isManuallyMarked2B && !v.isItcBlocked && !v.isReverseCharge && !manualLink) {
      investigationReasons.push('Missing in GSTR-2B — Supplier yet to upload in GSTR-1 (Use Manual Match if uploaded under diff invoice no)');
    }
    if (dateDiffers && !manualLink) investigationReasons.push(`Invoice date mismatch: Books (${v.invoiceDate}) vs 2B (${String(portalRow.invoice_date).slice(0, 10)})`);
    if (taxDiffers && !manualLink) investigationReasons.push(`GST variance of ₹${fromPaise(Math.abs(gstDiffP)).toFixed(2)} (Verify Credit/Debit note or amendment)`);
    if (v.isItcBlocked || imsRejected) investigationReasons.push('Blocked / Rejected under Sec 17(5) or IMS');

    reconRows.push({
      id: v.id,
      sourceType: v.sourceType,
      sourceId: v.sourceId,
      voucherNo: v.voucherNo,
      invoiceNo: v.invoiceNo,
      invoiceDate: v.invoiceDate || v.date,
      partyName: v.partyName,
      supplierGstin: v.partyGstin,
      portalGstin,
      portalEntryId: portalRow?.id || null,
      portalInvoiceNo: portalRow?.invoice_no || '',
      portalInvoiceDate: portalRow?.invoice_date ? String(portalRow.invoice_date).slice(0, 10) : '',
      portalSupplierName: portalRow?.supplier_name || '',
      manualLink: manualLink ? {
        id: manualLink.id,
        action: manualLink.match_action,
        gstr2bEntryId: manualLink.gstr2b_entry_id,
        notes: manualLink.notes,
        matchedByName: manualLink.matched_by_name,
        matchedAt: manualLink.matched_at,
      } : null,
      reconStatus,
      itcEligibleIn3B,
      booksTaxable: fromPaise(v.taxablePaise),
      booksCgst: fromPaise(v.cgstPaise),
      booksSgst: fromPaise(v.sgstPaise),
      booksIgst: fromPaise(v.igstPaise),
      booksTotalGst: fromPaise(booksTotalTaxP),
      gstr2bTaxable: fromPaise(portalTaxableP),
      gstr2bCgst: fromPaise(portalCgstP),
      gstr2bSgst: fromPaise(portalSgstP),
      gstr2bIgst: fromPaise(portalIgstP),
      gstr2bTotalGst: fromPaise(portalTotalTaxP),
      gstDifference: fromPaise(gstDiffP),
      installmentMeta: v.installmentMeta || null,
      checks: {
        gstinValid: booksTotalTaxP === 0 ? 'N/A' : (gstinCheck.valid && !gstinDiffers ? 'PASS' : 'FAIL'),
        supplierUploaded: booksTotalTaxP === 0 ? 'N/A' : (portalRow || isManuallyMarked2B ? 'PASS' : 'MISSING'),
        invoiceNoDateMatch: !portalRow ? 'PENDING' : (dateDiffers ? 'MISMATCH' : 'PASS'),
        creditNoteImpact: v.isReturn ? 'DEBIT_NOTE' : (imsRejected ? 'IMS_REJECTED' : 'NONE'),
        itcEligible: v.isItcBlocked || v.isCompositionOrUnreg || portalItcNo || imsRejected || manualAction === 'MARK_INELIGIBLE'
          ? 'INELIGIBLE'
          : (itcEligibleIn3B ? 'ELIGIBLE' : 'HOLD_4D'),
      },
      investigationReasons,
      drilldownPath: v.drilldownPath,
    });
  }

  // Also include Portal-Only GSTR-2B rows missing in ERP Purchase Register
  let missingInBooksTaxP = 0;
  let missingInBooksCount = 0;
  for (const g of periodGstr2b) {
    if (matchedPortalIds.has(g.id)) continue;
    missingInBooksCount += 1;
    const pTaxableP = toPaise(g.taxable_amount);
    const pCgstP = toPaise(g.cgst_amount);
    const pSgstP = toPaise(g.sgst_amount);
    const pIgstP = toPaise(g.igst_amount);
    const pTotTaxP = pCgstP + pSgstP + pIgstP;
    missingInBooksTaxP += pTotTaxP;

    reconRows.push({
      id: `PORTAL_ONLY:${g.id}`,
      sourceType: 'GSTR2B_PORTAL_ONLY',
      sourceId: g.id,
      voucherNo: 'NOT IN ERP',
      invoiceNo: g.invoice_no,
      invoiceDate: g.invoice_date ? String(g.invoice_date).slice(0, 10) : '',
      partyName: g.supplier_name || g.supplier_gstin,
      supplierGstin: '',
      portalGstin: g.supplier_gstin,
      reconStatus: 'MISSING_IN_BOOKS',
      itcEligibleIn3B: false,
      booksTaxable: 0,
      booksCgst: 0,
      booksSgst: 0,
      booksIgst: 0,
      booksTotalGst: 0,
      gstr2bTaxable: fromPaise(pTaxableP),
      gstr2bCgst: fromPaise(pCgstP),
      gstr2bSgst: fromPaise(pSgstP),
      gstr2bIgst: fromPaise(pIgstP),
      gstr2bTotalGst: fromPaise(pTotTaxP),
      gstDifference: fromPaise(-pTotTaxP),
      checks: {
        gstinValid: 'PORTAL_ONLY',
        supplierUploaded: 'PASS',
        invoiceNoDateMatch: 'MISSING_IN_BOOKS',
        creditNoteImpact: 'NONE',
        itcEligible: 'RECORD_PO_FIRST',
      },
      investigationReasons: ['Uploaded by supplier in GSTR-1/2B, but Purchase PO / Expense missing in ERP Books'],
      drilldownPath: '/purchase/po',
    });
  }

  let portalSumTaxableP = 0;
  let portalSumCgstP = 0;
  let portalSumSgstP = 0;
  let portalSumIgstP = 0;
  for (const g of periodGstr2b) {
    portalSumTaxableP += toPaise(g.taxable_amount);
    portalSumCgstP += toPaise(g.cgst_amount);
    portalSumSgstP += toPaise(g.sgst_amount);
    portalSumIgstP += toPaise(g.igst_amount);
  }

  const booksTotalGstP = booksCgstP + booksSgstP + booksIgstP;
  const gstr2bTotalGstP = portalSumCgstP + portalSumSgstP + portalSumIgstP;
  const missingIn2bTotalP = missingIn2bCgstP + missingIn2bSgstP + missingIn2bIgstP;
  const blockedTotalP = blockedItcCgstP + blockedItcSgstP + blockedItcIgstP;
  const matchedEligibleTotalP = matchedEligibleCgstP + matchedEligibleSgstP + matchedEligibleIgstP;

  return {
    summary: {
      booksCount: purchaseDocs.length,
      booksTaxable: fromPaise(booksTaxableP),
      booksCgst: fromPaise(booksCgstP),
      booksSgst: fromPaise(booksSgstP),
      booksIgst: fromPaise(booksIgstP),
      booksTotalGst: fromPaise(booksTotalGstP),
      gstr2bCount: periodGstr2b.length,
      gstr2bTaxable: fromPaise(portalSumTaxableP),
      gstr2bCgst: fromPaise(portalSumCgstP),
      gstr2bSgst: fromPaise(portalSumSgstP),
      gstr2bIgst: fromPaise(portalSumIgstP),
      gstr2bTotalGst: fromPaise(gstr2bTotalGstP),
      gstDifference: fromPaise(booksTotalGstP - gstr2bTotalGstP),
      matchedCount,
      matchedEligibleGst: fromPaise(matchedEligibleTotalP),
      mismatchCount,
      missingIn2bCount,
      missingIn2bGst: fromPaise(missingIn2bTotalP),
      missingInBooksCount,
      missingInBooksGst: fromPaise(missingInBooksTaxP),
      blockedCount,
      blockedItcGst: fromPaise(blockedTotalP),
      rcmTaxTotal: fromPaise(rcmInwardCgstP + rcmInwardSgstP + rcmInwardIgstP),
      doNotClaimWarning: missingIn2bTotalP > 0 || mismatchCount > 0,
    },
      paiseBuckets: {
      booksEligibleAll: { cgst: booksCgstP, sgst: booksSgstP, igst: booksIgstP },
      matchedEligible: { cgst: matchedEligibleCgstP, sgst: matchedEligibleSgstP, igst: matchedEligibleIgstP },
      missingIn2b: { cgst: missingIn2bCgstP, sgst: missingIn2bSgstP, igst: missingIn2bIgstP },
      blockedItc: { cgst: blockedItcCgstP, sgst: blockedItcSgstP, igst: blockedItcIgstP },
      purchaseReturns: { cgst: purchaseReturnCgstP, sgst: purchaseReturnSgstP, igst: purchaseReturnIgstP },
      rcmInward: { taxable: rcmInwardTaxableP, cgst: rcmInwardCgstP, sgst: rcmInwardSgstP, igst: rcmInwardIgstP },
      importGoods: { igst: importGoodsIgstP },
      importServices: { igst: importServicesIgstP },
    },
    portalCandidates: (allGstr2bRows || []).map((g) => ({
      id: g.id,
      finYear: g.fin_year || '',
      returnPeriod: g.return_period || '',
      supplierGstin: g.supplier_gstin,
      supplierName: g.supplier_name || '',
      invoiceNo: g.invoice_no,
      invoiceDate: g.invoice_date ? String(g.invoice_date).slice(0, 10) : '',
      taxable: Number(g.taxable_amount || 0),
      cgst: Number(g.cgst_amount || 0),
      sgst: Number(g.sgst_amount || 0),
      igst: Number(g.igst_amount || 0),
      totalTax: Number((Number(g.cgst_amount || 0) + Number(g.sgst_amount || 0) + Number(g.igst_amount || 0)).toFixed(2)),
      invoiceValue: Number(g.invoice_value || 0),
      alreadyMatched: matchedPortalIds.has(g.id),
    })),
    rows: reconRows,
  };
}

// ============================================================================
// 5. GSTR-3B BUILDER (TABLES 3.1, 3.2, 4(A)-(D), 6.1)
// ============================================================================

function buildGstr3bReturn(gstr1Data, reconData, openingItcP = {}, itcClaimMode = 'STRICT_GSTR2B', companyInfo = {}, periodMeta = {}) {
  // Table 3.1(a), (b), (c), (d), (e)
  const regularOutSections = [
    ...(gstr1Data.sections.b2b.rows || []),
    ...(gstr1Data.sections.b2cl.rows || []),
    ...(gstr1Data.sections.b2cs.rows || []),
  ];
  const cnRows = [
    ...(gstr1Data.sections.cdnr.rows || []),
    ...(gstr1Data.sections.cdnur.rows || []),
  ];

  let out31aTaxP = 0;
  let out31aIgstP = 0;
  let out31aCgstP = 0;
  let out31aSgstP = 0;
  for (const r of regularOutSections) {
    out31aTaxP += toPaise(r.taxable);
    out31aIgstP += toPaise(r.igst);
    out31aCgstP += toPaise(r.cgst);
    out31aSgstP += toPaise(r.sgst);
  }
  for (const cn of cnRows) {
    out31aTaxP -= toPaise(cn.taxable);
    out31aIgstP -= toPaise(cn.igst);
    out31aCgstP -= toPaise(cn.cgst);
    out31aSgstP -= toPaise(cn.sgst);
  }

  let out31bTaxP = 0;
  let out31bIgstP = 0;
  for (const r of gstr1Data.sections.exports.rows || []) {
    out31bTaxP += toPaise(r.taxable);
    out31bIgstP += toPaise(r.igst);
  }

  let out31cTaxP = 0;
  for (const r of gstr1Data.sections.nilExempt.rows || []) {
    out31cTaxP += toPaise(r.taxable);
  }

  const rcmP = reconData.paiseBuckets.rcmInward;

  const table31 = [
    {
      code: '3.1(a)',
      nature: 'Outward taxable supplies (other than zero rated, nil rated and exempted)',
      taxable: fromPaise(out31aTaxP),
      igst: fromPaise(out31aIgstP),
      cgst: fromPaise(out31aCgstP),
      sgst: fromPaise(out31aSgstP),
      cess: 0,
    },
    {
      code: '3.1(b)',
      nature: 'Outward taxable supplies (zero rated)',
      taxable: fromPaise(out31bTaxP),
      igst: fromPaise(out31bIgstP),
      cgst: 0,
      sgst: 0,
      cess: 0,
    },
    {
      code: '3.1(c)',
      nature: 'Other outward supplies (Nil rated, exempted)',
      taxable: fromPaise(out31cTaxP),
      igst: 0,
      cgst: 0,
      sgst: 0,
      cess: 0,
    },
    {
      code: '3.1(d)',
      nature: 'Inward supplies (liable to reverse charge)',
      taxable: fromPaise(rcmP.taxable),
      igst: fromPaise(rcmP.igst),
      cgst: fromPaise(rcmP.cgst),
      sgst: fromPaise(rcmP.sgst),
      cess: 0,
    },
    {
      code: '3.1(e)',
      nature: 'Non-GST outward supplies',
      taxable: 0,
      igst: 0,
      cgst: 0,
      sgst: 0,
      cess: 0,
    },
  ];

  // Table 3.2 Inter-State Unregistered Supplies
  const interUnregMap = new Map();
  for (const r of [...(gstr1Data.sections.b2cl.rows || []), ...(gstr1Data.sections.b2cs.rows || [])]) {
    if (r.supplyType !== 'Inter-State') continue;
    if (!interUnregMap.has(r.pos)) {
      interUnregMap.set(r.pos, { pos: r.pos, taxableP: 0, igstP: 0 });
    }
    const row = interUnregMap.get(r.pos);
    row.taxableP += toPaise(r.taxable);
    row.igstP += toPaise(r.igst);
  }
  const table32 = Array.from(interUnregMap.values()).map((x) => ({
    pos: x.pos,
    taxable: fromPaise(x.taxableP),
    igst: fromPaise(x.igstP),
  }));

  // Table 4: Eligible ITC
  const useStrict = itcClaimMode === 'STRICT_GSTR2B';
  const pb = reconData.paiseBuckets;
  const allOtherSrc = useStrict ? pb.matchedEligible : {
    cgst: Math.max(0, pb.booksEligibleAll.cgst - pb.blockedItc.cgst),
    sgst: Math.max(0, pb.booksEligibleAll.sgst - pb.blockedItc.sgst),
    igst: Math.max(0, pb.booksEligibleAll.igst - pb.blockedItc.igst),
  };

  const a1IgstP = pb.importGoods.igst;
  const a2IgstP = pb.importServices.igst;
  const a3 = rcmP;
  const a5 = allOtherSrc;

  const total4AIgstP = a1IgstP + a2IgstP + a3.igst + a5.igst;
  const total4ACgstP = a3.cgst + a5.cgst;
  const total4ASgstP = a3.sgst + a5.sgst;

  const b1 = pb.blockedItc;
  const b2 = pb.purchaseReturns;
  const total4BIgstP = b1.igst + b2.igst;
  const total4BCgstP = b1.cgst + b2.cgst;
  const total4BSgstP = b1.sgst + b2.sgst;

  // Net ITC 4(C) = 4(A) - 4(B)
  const net4CIgstP = Math.max(0, total4AIgstP - total4BIgstP);
  const net4CCgstP = Math.max(0, total4ACgstP - total4BCgstP);
  const net4CSgstP = Math.max(0, total4ASgstP - total4BSgstP);

  // Table 4(D): Ineligible / Missing in GSTR-2B
  const d1 = pb.blockedItc;
  const d2 = pb.missingIn2b;

  const table4 = {
    mode: useStrict ? 'STRICT_GSTR2B' : 'BOOKS_PROVISIONAL',
    modeLabel: useStrict
      ? 'Strict GSTR-2B Verified ITC (Official Portal Compliance)'
      : 'Provisional Simulation (Books Purchase Register less Blocked)',
    A: [
      { code: '4(A)(1)', label: 'Import of goods (BOE IGST)', igst: fromPaise(a1IgstP), cgst: 0, sgst: 0, cess: 0 },
      { code: '4(A)(2)', label: 'Import of services (RCM)', igst: fromPaise(a2IgstP), cgst: 0, sgst: 0, cess: 0 },
      { code: '4(A)(3)', label: 'Inward supplies liable to reverse charge (other than 1 & 2)', igst: fromPaise(a3.igst), cgst: fromPaise(a3.cgst), sgst: fromPaise(a3.sgst), cess: 0 },
      { code: '4(A)(4)', label: 'Inward supplies from ISD', igst: 0, cgst: 0, sgst: 0, cess: 0 },
      { code: '4(A)(5)', label: useStrict ? 'All other ITC (Verified in GSTR-2B)' : 'All other ITC (Provisional from Books)', igst: fromPaise(a5.igst), cgst: fromPaise(a5.cgst), sgst: fromPaise(a5.sgst), cess: 0 },
    ],
    B: [
      { code: '4(B)(1)', label: 'As per rules 38, 42 & 43 of CGST Rules and Sec 17(5)', igst: fromPaise(b1.igst), cgst: fromPaise(b1.cgst), sgst: fromPaise(b1.sgst), cess: 0 },
      { code: '4(B)(2)', label: 'Others (Purchase Returns / Debit Notes / Rule 37)', igst: fromPaise(b2.igst), cgst: fromPaise(b2.cgst), sgst: fromPaise(b2.sgst), cess: 0 },
    ],
    C: {
      code: '4(C)',
      label: 'Net ITC Available (A) - (B)',
      igst: fromPaise(net4CIgstP),
      cgst: fromPaise(net4CCgstP),
      sgst: fromPaise(net4CSgstP),
      cess: 0,
      total: fromPaise(net4CIgstP + net4CCgstP + net4CSgstP),
    },
    D: [
      { code: '4(D)(1)', label: 'ITC reclaimed / Restricted Sec 17(5) Blocked Credit', igst: fromPaise(d1.igst), cgst: fromPaise(d1.cgst), sgst: fromPaise(d1.sgst), cess: 0 },
      { code: '4(D)(2)', label: 'Missing in GSTR-2B / Ineligible until supplier files GSTR-1', igst: fromPaise(d2.igst), cgst: fromPaise(d2.cgst), sgst: fromPaise(d2.sgst), cess: 0 },
    ],
    netItcPaise: { igst: net4CIgstP, cgst: net4CCgstP, sgst: net4CSgstP },
  };

  // Total Available Electronic Credit = Opening Balance + 4(C) Net ITC Accrued
  const totalAvailableItcP = {
    igst: Math.max(0, Number(openingItcP.igst || 0)) + net4CIgstP,
    cgst: Math.max(0, Number(openingItcP.cgst || 0)) + net4CCgstP,
    sgst: Math.max(0, Number(openingItcP.sgst || 0)) + net4CSgstP,
  };

  const offsetResult = computeRule88AOffset(
    {
      igst: Math.max(0, out31aIgstP + out31bIgstP),
      cgst: Math.max(0, out31aCgstP),
      sgst: Math.max(0, out31aSgstP),
    },
    totalAvailableItcP,
    { igst: rcmP.igst, cgst: rcmP.cgst, sgst: rcmP.sgst }
  );

  // Official GSTN GSTR-3B JSON Schema
  const exportJson = {
    gstin: companyInfo.companyGstin || '',
    ret_period: periodMeta.returnPeriodCode || '',
    sup_details: {
      osup_det: { txval: table31[0].taxable, iamt: table31[0].igst, camt: table31[0].cgst, samt: table31[0].sgst, csamt: 0 },
      osup_zero: { txval: table31[1].taxable, iamt: table31[1].igst, camt: 0, samt: 0, csamt: 0 },
      osup_nil_exmp: { txval: table31[2].taxable, iamt: 0, camt: 0, samt: 0, csamt: 0 },
      isup_rev: { txval: table31[3].taxable, iamt: table31[3].igst, camt: table31[3].cgst, samt: table31[3].sgst, csamt: 0 },
      osup_nongst: { txval: table31[4].taxable },
    },
    inter_sup: { unreg_details: table32 },
    itc_elg: {
      itc_avl: table4.A.map((r) => ({ ty: r.code, iamt: r.igst, camt: r.cgst, samt: r.sgst, csamt: 0 })),
      itc_rev: table4.B.map((r) => ({ ty: r.code, iamt: r.igst, camt: r.cgst, samt: r.sgst, csamt: 0 })),
      itc_net: { iamt: table4.C.igst, camt: table4.C.cgst, samt: table4.C.sgst, csamt: 0 },
      itc_inelg: table4.D.map((r) => ({ ty: r.code, iamt: r.igst, camt: r.cgst, samt: r.sgst, csamt: 0 })),
    },
    intr_ltfee: { intr_details: { iamt: 0, camt: 0, samt: 0, csamt: 0 }, ltfee_details: { iamt: 0, camt: 0, samt: 0, csamt: 0 } },
    tx_pmt: offsetResult.outputRows,
  };

  return {
    table31,
    table32,
    table4,
    table61: offsetResult,
    availableCreditLedger: {
      opening: {
        igst: fromPaise(openingItcP.igst || 0),
        cgst: fromPaise(openingItcP.cgst || 0),
        sgst: fromPaise(openingItcP.sgst || 0),
        total: fromPaise((openingItcP.igst || 0) + (openingItcP.cgst || 0) + (openingItcP.sgst || 0)),
      },
      accrued4C: {
        igst: fromPaise(net4CIgstP),
        cgst: fromPaise(net4CCgstP),
        sgst: fromPaise(net4CSgstP),
        total: fromPaise(net4CIgstP + net4CCgstP + net4CSgstP),
      },
      totalAvailable: {
        igst: fromPaise(totalAvailableItcP.igst),
        cgst: fromPaise(totalAvailableItcP.cgst),
        sgst: fromPaise(totalAvailableItcP.sgst),
        total: fromPaise(totalAvailableItcP.igst + totalAvailableItcP.cgst + totalAvailableItcP.sgst),
      },
      utilized: offsetResult.itcConsumed,
      closingBalance: offsetResult.closingItc,
    },
    exportJson,
  };
}

// ============================================================================
// 6. THREE ELECTRONIC PORTAL LEDGERS (PMT-01, PMT-02, PMT-05)
// ============================================================================

function buildElectronicLedgers(gstr3bData, periodChallans = [], bankTaxRows = [], openingCashP = 0) {
  const acl = gstr3bData.availableCreditLedger;

  // A. Electronic Credit Ledger (Form GST PMT-02)
  const creditLedgerEntries = [
    {
      date: 'Opening',
      refNo: 'B/F Credit',
      description: 'Opening ITC Carried Forward in Electronic Credit Ledger',
      type: 'OPENING',
      igst: acl.opening.igst,
      cgst: acl.opening.cgst,
      sgst: acl.opening.sgst,
      total: acl.opening.total,
    },
    {
      date: 'Period Accrued',
      refNo: 'GSTR-3B 4(C)',
      description: `Net Eligible ITC Credited from GSTR-3B Table 4(C) (${gstr3bData.table4.modeLabel})`,
      type: 'CREDIT',
      igst: acl.accrued4C.igst,
      cgst: acl.accrued4C.cgst,
      sgst: acl.accrued4C.sgst,
      total: acl.accrued4C.total,
    },
    {
      date: 'Return Set-Off',
      refNo: 'GSTR-3B 6.1',
      description: 'ITC Utilized for Output Tax Offset (Rule 88A Cross-Utilization)',
      type: 'DEBIT',
      igst: -acl.utilized.igst,
      cgst: -acl.utilized.cgst,
      sgst: -acl.utilized.sgst,
      total: -acl.utilized.total,
    },
    {
      date: 'Closing',
      refNo: 'C/F Balance',
      description: 'Closing Electronic Credit Ledger Balance (Carried Forward to Next Period)',
      type: 'CLOSING',
      igst: acl.closingBalance.igst,
      cgst: acl.closingBalance.cgst,
      sgst: acl.closingBalance.sgst,
      total: acl.closingBalance.total,
    },
  ];

  // B. Electronic Cash Ledger (Form GST PMT-05)
  const combinedDeposits = [
    ...(periodChallans || []).map((c) => ({
      id: c.id,
      source: 'MANUAL_CHALLAN',
      date: String(c.deposit_date || '').slice(0, 10),
      challanNo: c.challan_no || c.cpin || 'PMT-06',
      cpin: c.cpin || '',
      taxHead: String(c.tax_head || 'CGST').toUpperCase(),
      minorHead: String(c.minor_head || 'TAX').toUpperCase(),
      amountPaise: toPaise(c.amount),
      amount: Number(c.amount || 0),
      paymentMode: c.payment_mode || 'Bank Challan',
      notes: c.notes || '',
    })),
    ...(bankTaxRows || []).map((b) => ({
      id: b.id,
      source: 'BANK_STATEMENT',
      date: b.date,
      challanNo: b.challanNo,
      cpin: b.cpin,
      taxHead: b.taxHead,
      minorHead: b.minorHead,
      amountPaise: b.amountPaise,
      amount: b.amount,
      paymentMode: b.paymentMode,
      notes: b.notes,
    })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  let depositedP = Math.max(0, openingCashP);
  for (const dep of combinedDeposits) depositedP += dep.amountPaise;

  const cashRequiredP = gstr3bData.table61.totalCashPayablePaise.total;
  const cashShortfallP = Math.max(0, cashRequiredP - depositedP);
  const cashSurplusP = Math.max(0, depositedP - cashRequiredP);

  // C. Electronic Liability Register (Form GST PMT-01)
  const oTax = gstr3bData.table61.totals.outputTax;
  const rcmTax = gstr3bData.table61.totals.rcmTax;
  const totalLiability = gstr3bData.table61.totals.totalTaxLiability;
  const dischargedByCredit = gstr3bData.table61.totals.itcUtilized;
  const paidByDepositedCashP = Math.min(cashRequiredP, depositedP);

  const liabilityEntries = [
    {
      code: 'PMT-01-OUT',
      description: 'Monthly Outward Tax Liability (GSTR-3B Table 3.1(a) + 3.1(b))',
      igst: Number(gstr3bData.table31[0].igst + gstr3bData.table31[1].igst).toFixed(2) * 1,
      cgst: gstr3bData.table31[0].cgst,
      sgst: gstr3bData.table31[0].sgst,
      total: oTax,
    },
    {
      code: 'PMT-01-RCM',
      description: 'Reverse Charge Liability (GSTR-3B Table 3.1(d) — Mandatory Cash)',
      igst: gstr3bData.table31[3].igst,
      cgst: gstr3bData.table31[3].cgst,
      sgst: gstr3bData.table31[3].sgst,
      total: rcmTax,
    },
  ];

  return {
    creditLedger: {
      summary: acl,
      entries: creditLedgerEntries,
    },
    cashLedger: {
      openingBalance: fromPaise(openingCashP),
      totalDeposited: fromPaise(depositedP - Math.max(0, openingCashP)),
      totalAvailableCash: fromPaise(depositedP),
      cashTaxRequired: fromPaise(cashRequiredP),
      cashPaidHeadwise: gstr3bData.table61.totalCashPayable,
      netCashChallanShortfall: fromPaise(cashShortfallP),
      closingSurplusCash: fromPaise(cashSurplusP),
      deposits: combinedDeposits,
    },
    liabilityRegister: {
      totalLiability,
      dischargedByCredit,
      cashRequired: fromPaise(cashRequiredP),
      dischargedByCashDeposited: fromPaise(paidByDepositedCashP),
      pendingUnpaidLiability: fromPaise(cashShortfallP),
      entries: liabilityEntries,
    },
  };
}

// ============================================================================
// 7. DOUBLE-ENTRY ACCOUNTING JOURNAL BOOK (PERPETUAL / PERIODIC SAFE)
// ============================================================================

function buildAccountingJournalBook(periodVouchers, gstr3bData, inventoryMode = 'PERPETUAL') {
  const usePerpetual = String(inventoryMode || 'PERPETUAL').toUpperCase() === 'PERPETUAL';
  const summaryEntries = [];
  const voucherJournals = [];

  let sumRmTaxableP = 0;
  let sumExpTaxableP = 0;
  let sumAssetTaxableP = 0;
  let sumInCgstP = 0;
  let sumInSgstP = 0;
  let sumInIgstP = 0;
  let sumCreditorP = 0;

  let sumDebtorP = 0;
  let sumSalesTaxableP = 0;
  let sumOutCgstP = 0;
  let sumOutSgstP = 0;
  let sumOutIgstP = 0;

  let sumRcmTaxableP = 0;
  let sumRcmCgstP = 0;
  let sumRcmSgstP = 0;
  let sumRcmIgstP = 0;

  for (const v of periodVouchers) {
    if (v.sourceType === 'SALES_ORDER') continue; // Un-invoiced orders do not post to financial books

    const absTaxP = Math.abs(v.taxablePaise);
    const absCgstP = Math.abs(v.cgstPaise);
    const absSgstP = Math.abs(v.sgstPaise);
    const absIgstP = Math.abs(v.igstPaise);
    const absGrandP = Math.abs(v.grandTotalPaise);

    if (v.categoryGroup === 'PURCHASE' && !v.isReturn) {
      if (v.isReverseCharge) {
        sumRcmTaxableP += absTaxP;
        sumRcmCgstP += absCgstP;
        sumRcmSgstP += absSgstP;
        sumRcmIgstP += absIgstP;
      } else {
        if (v.sourceType === 'PURCHASE_ORDER') sumRmTaxableP += absTaxP;
        else if (v.sourceType === 'ASSET_PO' || v.sourceType === 'ASSET_AP_INVOICE') sumAssetTaxableP += absTaxP;
        else sumExpTaxableP += absTaxP;
        sumInCgstP += absCgstP;
        sumInSgstP += absSgstP;
        sumInIgstP += absIgstP;
        sumCreditorP += absGrandP;
      }

      const lines = [];
      const purchaseDebitHead = v.sourceType === 'PURCHASE_ORDER'
        ? (usePerpetual ? 'Raw Material Inventory A/c (Perpetual)' : 'Raw Material Purchase A/c (Periodic)')
        : (v.sourceType.startsWith('ASSET') ? 'Fixed Assets / Capital WIP A/c' : 'Operating Expense A/c');

      const adjP = absGrandP - (absTaxP + absCgstP + absSgstP + absIgstP);
      if (absTaxP > 0) lines.push({ account: purchaseDebitHead, debit: fromPaise(absTaxP), credit: 0 });
      if (!v.isItcBlocked && !v.isReverseCharge) {
        if (absCgstP > 0) lines.push({ account: 'Input CGST A/c', debit: fromPaise(absCgstP), credit: 0 });
        if (absSgstP > 0) lines.push({ account: 'Input SGST A/c', debit: fromPaise(absSgstP), credit: 0 });
        if (absIgstP > 0) lines.push({ account: 'Input IGST A/c', debit: fromPaise(absIgstP), credit: 0 });
      } else if (v.isItcBlocked && (absCgstP + absSgstP + absIgstP) > 0) {
        lines.push({
          account: `${purchaseDebitHead} (Sec 17(5) Tax Capitalized — No ITC)`,
          debit: fromPaise(absCgstP + absSgstP + absIgstP),
          credit: 0,
        });
      }
      if (adjP !== 0) {
        lines.push({
          account: adjP > 0 ? 'Freight / Packing / Round-Off A/c' : 'Discount / Round-Off A/c',
          debit: adjP > 0 ? fromPaise(adjP) : 0,
          credit: adjP < 0 ? fromPaise(-adjP) : 0,
        });
      }
      if (v.isReverseCharge) {
        if (absCgstP > 0) lines.push({ account: 'Deferred RCM Input CGST A/c', debit: fromPaise(absCgstP), credit: 0 });
        if (absSgstP > 0) lines.push({ account: 'Deferred RCM Input SGST A/c', debit: fromPaise(absSgstP), credit: 0 });
        if (absIgstP > 0) lines.push({ account: 'Deferred RCM Input IGST A/c', debit: fromPaise(absIgstP), credit: 0 });
        lines.push({ account: `${v.partyName} A/c (Payable ex-GST)`, debit: 0, credit: fromPaise(absTaxP) });
        if (absCgstP > 0) lines.push({ account: 'RCM Output CGST Payable A/c', debit: 0, credit: fromPaise(absCgstP) });
        if (absSgstP > 0) lines.push({ account: 'RCM Output SGST Payable A/c', debit: 0, credit: fromPaise(absSgstP) });
        if (absIgstP > 0) lines.push({ account: 'RCM Output IGST Payable A/c', debit: 0, credit: fromPaise(absIgstP) });
      } else {
        lines.push({ account: `${v.partyName} A/c`, debit: 0, credit: fromPaise(absGrandP) });
      }
      voucherJournals.push({
        id: v.id,
        date: v.date,
        voucherNo: v.voucherNo,
        invoiceNo: v.invoiceNo,
        type: v.isReverseCharge ? 'Purchase (RCM)' : 'Purchase',
        partyName: v.partyName,
        lines,
        totalDebit: Number(lines.reduce((s, l) => s + l.debit, 0).toFixed(2)),
        totalCredit: Number(lines.reduce((s, l) => s + l.credit, 0).toFixed(2)),
      });
    } else if (v.categoryGroup === 'SALES' && !v.isReturn) {
      sumDebtorP += absGrandP;
      sumSalesTaxableP += absTaxP;
      sumOutCgstP += absCgstP;
      sumOutSgstP += absSgstP;
      sumOutIgstP += absIgstP;

      const adjP = absGrandP - (absTaxP + absCgstP + absSgstP + absIgstP);
      const lines = [
        { account: `${v.partyName} A/c`, debit: fromPaise(absGrandP), credit: 0 },
        { account: 'Sales A/c', debit: 0, credit: fromPaise(absTaxP) },
      ];
      if (absCgstP > 0) lines.push({ account: 'Output CGST A/c', debit: 0, credit: fromPaise(absCgstP) });
      if (absSgstP > 0) lines.push({ account: 'Output SGST A/c', debit: 0, credit: fromPaise(absSgstP) });
      if (absIgstP > 0) lines.push({ account: 'Output IGST A/c', debit: 0, credit: fromPaise(absIgstP) });
      if (adjP !== 0) {
        lines.push({
          account: adjP > 0 ? 'Freight / Charges Recovery A/c' : 'Trade Discount / Round-Off A/c',
          debit: adjP < 0 ? fromPaise(-adjP) : 0,
          credit: adjP > 0 ? fromPaise(adjP) : 0,
        });
      }
      voucherJournals.push({
        id: v.id,
        date: v.date,
        voucherNo: v.voucherNo,
        invoiceNo: v.invoiceNo,
        type: 'Sales',
        partyName: v.partyName,
        lines,
        totalDebit: Number(lines.reduce((s, l) => s + l.debit, 0).toFixed(2)),
        totalCredit: Number(lines.reduce((s, l) => s + l.credit, 0).toFixed(2)),
      });
    } else if (v.isReturn) {
      const lines = v.categoryGroup === 'SALES'
        ? [
            { account: 'Sales Return / Credit Note A/c', debit: fromPaise(absTaxP), credit: 0 },
            ...(absCgstP > 0 ? [{ account: 'Output CGST A/c (Reversal)', debit: fromPaise(absCgstP), credit: 0 }] : []),
            ...(absSgstP > 0 ? [{ account: 'Output SGST A/c (Reversal)', debit: fromPaise(absSgstP), credit: 0 }] : []),
            ...(absIgstP > 0 ? [{ account: 'Output IGST A/c (Reversal)', debit: fromPaise(absIgstP), credit: 0 }] : []),
            { account: `${v.partyName} A/c`, debit: 0, credit: fromPaise(absGrandP) },
          ]
        : [
            { account: `${v.partyName} A/c`, debit: fromPaise(absGrandP), credit: 0 },
            { account: 'Purchase Return / Debit Note A/c', debit: 0, credit: fromPaise(absTaxP) },
            ...(absCgstP > 0 ? [{ account: 'Input CGST A/c (Reversal 4(B))', debit: 0, credit: fromPaise(absCgstP) }] : []),
            ...(absSgstP > 0 ? [{ account: 'Input SGST A/c (Reversal 4(B))', debit: 0, credit: fromPaise(absSgstP) }] : []),
            ...(absIgstP > 0 ? [{ account: 'Input IGST A/c (Reversal 4(B))', debit: 0, credit: fromPaise(absIgstP) }] : []),
          ];
      voucherJournals.push({
        id: v.id,
        date: v.date,
        voucherNo: v.voucherNo,
        invoiceNo: v.invoiceNo,
        type: v.categoryGroup === 'SALES' ? 'Sales Return (Cr Note)' : 'Purchase Return (Dr Note)',
        partyName: v.partyName,
        lines,
        totalDebit: Number(lines.reduce((s, l) => s + l.debit, 0).toFixed(2)),
        totalCredit: Number(lines.reduce((s, l) => s + l.credit, 0).toFixed(2)),
      });
    }
  }

  // Summary Entry 1: Consolidated Purchases & Input ITC
  if (sumCreditorP > 0) {
    const pLines = [];
    if (sumRmTaxableP > 0) {
      pLines.push({
        account: usePerpetual ? 'Raw Material Inventory A/c' : 'Raw Material Purchase A/c',
        debit: fromPaise(sumRmTaxableP),
        credit: 0,
      });
    }
    if (sumExpTaxableP > 0) pLines.push({ account: 'Operating Expenses A/c', debit: fromPaise(sumExpTaxableP), credit: 0 });
    if (sumAssetTaxableP > 0) pLines.push({ account: 'Fixed Assets / Capital Goods A/c', debit: fromPaise(sumAssetTaxableP), credit: 0 });
    if (sumInCgstP > 0) pLines.push({ account: 'Input CGST A/c (Electronic Credit Pool)', debit: fromPaise(sumInCgstP), credit: 0 });
    if (sumInSgstP > 0) pLines.push({ account: 'Input SGST A/c (Electronic Credit Pool)', debit: fromPaise(sumInSgstP), credit: 0 });
    if (sumInIgstP > 0) pLines.push({ account: 'Input IGST A/c (Electronic Credit Pool)', debit: fromPaise(sumInIgstP), credit: 0 });
    const drSumP = sumRmTaxableP + sumExpTaxableP + sumAssetTaxableP + sumInCgstP + sumInSgstP + sumInIgstP;
    const diffP = sumCreditorP - drSumP;
    if (diffP !== 0) {
      pLines.push({
        account: 'Ancillary Charges / Rounding Adjustment A/c',
        debit: diffP > 0 ? fromPaise(diffP) : 0,
        credit: diffP < 0 ? fromPaise(-diffP) : 0,
      });
    }
    pLines.push({ account: 'Sundry Creditors / Suppliers Payable A/c', debit: 0, credit: fromPaise(sumCreditorP) });
    summaryEntries.push({
      key: 'PURCHASE_SUMMARY',
      title: '1. Inward Purchase & Expense Recognition Entry',
      narration: usePerpetual
        ? 'Perpetual inventory active: Debits Raw Material Inventory A/c (not Purchase A/c) + Input GST A/c; Credits Suppliers Payable.'
        : 'Periodic accounting: Debits Raw Material Purchase A/c + Input GST A/c; Credits Suppliers Payable.',
      lines: pLines,
      total: fromPaise(sumCreditorP),
    });
  }

  // Summary Entry 2: Consolidated Sales & Output GST
  if (sumDebtorP > 0) {
    const sLines = [
      { account: 'Sundry Debtors / Customers Receivable A/c', debit: fromPaise(sumDebtorP), credit: 0 },
      { account: 'Sales A/c (Finished Goods)', debit: 0, credit: fromPaise(sumSalesTaxableP) },
    ];
    if (sumOutCgstP > 0) sLines.push({ account: 'Output CGST A/c (Collected)', debit: 0, credit: fromPaise(sumOutCgstP) });
    if (sumOutSgstP > 0) sLines.push({ account: 'Output SGST A/c (Collected)', debit: 0, credit: fromPaise(sumOutSgstP) });
    if (sumOutIgstP > 0) sLines.push({ account: 'Output IGST A/c (Collected)', debit: 0, credit: fromPaise(sumOutIgstP) });
    const crSumP = sumSalesTaxableP + sumOutCgstP + sumOutSgstP + sumOutIgstP;
    const sDiffP = sumDebtorP - crSumP;
    if (sDiffP !== 0) {
      sLines.push({
        account: 'Freight / Trade Discount / Round-Off A/c',
        debit: sDiffP < 0 ? fromPaise(-sDiffP) : 0,
        credit: sDiffP > 0 ? fromPaise(sDiffP) : 0,
      });
    }
    summaryEntries.push({
      key: 'SALES_SUMMARY',
      title: '2. Outward Sales & Output GST Liability Entry',
      narration: 'Records customer receivables, net revenue from finished goods, and statutory Output GST collected.',
      lines: sLines,
      total: fromPaise(sumDebtorP),
    });
  }

  // Summary Entry 3: RCM Entry (if applicable)
  const rcmTotalTaxP = sumRcmCgstP + sumRcmSgstP + sumRcmIgstP;
  if (rcmTotalTaxP > 0 || sumRcmTaxableP > 0) {
    const rLines = [
      { account: 'Inward Services (GTA / Legal / RCM) Expense A/c', debit: fromPaise(sumRcmTaxableP), credit: 0 },
      { account: 'Suppliers Payable A/c', debit: 0, credit: fromPaise(sumRcmTaxableP) },
      ...(sumRcmCgstP > 0 ? [{ account: 'Input CGST A/c (RCM 4(A)(3))', debit: fromPaise(sumRcmCgstP), credit: 0 }] : []),
      ...(sumRcmSgstP > 0 ? [{ account: 'Input SGST A/c (RCM 4(A)(3))', debit: fromPaise(sumRcmSgstP), credit: 0 }] : []),
      ...(sumRcmIgstP > 0 ? [{ account: 'Input IGST A/c (RCM 4(A)(3))', debit: fromPaise(sumRcmIgstP), credit: 0 }] : []),
      ...(sumRcmCgstP > 0 ? [{ account: 'RCM Output CGST Payable A/c (3.1(d) Cash)', debit: 0, credit: fromPaise(sumRcmCgstP) }] : []),
      ...(sumRcmSgstP > 0 ? [{ account: 'RCM Output SGST Payable A/c (3.1(d) Cash)', debit: 0, credit: fromPaise(sumRcmSgstP) }] : []),
      ...(sumRcmIgstP > 0 ? [{ account: 'RCM Output IGST Payable A/c (3.1(d) Cash)', debit: 0, credit: fromPaise(sumRcmIgstP) }] : []),
    ];
    summaryEntries.push({
      key: 'RCM_SUMMARY',
      title: '3. Reverse Charge Mechanism (RCM 9(3)/9(4)) Entry',
      narration: 'RCM liability paid strictly via Cash Ledger first, then claimed as ITC in Table 4(A)(3).',
      lines: rLines,
      total: fromPaise(sumRcmTaxableP + rcmTotalTaxP),
    });
  }

  // Summary Entry 4: Period-End ITC Set-Off Adjustment (Section 49 / Rule 88A)
  const oRows = gstr3bData.table61.outputRows.otherThanRcm;
  const itcUsed = gstr3bData.table61.itcConsumed;
  if (itcUsed.total > 0) {
    const offLines = [];
    if (oRows.igst.totalPaidThroughItc > 0) offLines.push({ account: 'Output IGST A/c', debit: oRows.igst.totalPaidThroughItc, credit: 0 });
    if (oRows.cgst.totalPaidThroughItc > 0) offLines.push({ account: 'Output CGST A/c', debit: oRows.cgst.totalPaidThroughItc, credit: 0 });
    if (oRows.sgst.totalPaidThroughItc > 0) offLines.push({ account: 'Output SGST A/c', debit: oRows.sgst.totalPaidThroughItc, credit: 0 });
    if (itcUsed.igst > 0) offLines.push({ account: 'Input IGST A/c (Credit Ledger)', debit: 0, credit: itcUsed.igst });
    if (itcUsed.cgst > 0) offLines.push({ account: 'Input CGST A/c (Credit Ledger)', debit: 0, credit: itcUsed.cgst });
    if (itcUsed.sgst > 0) offLines.push({ account: 'Input SGST A/c (Credit Ledger)', debit: 0, credit: itcUsed.sgst });
    summaryEntries.push({
      key: 'ITC_OFFSET',
      title: '4. GSTR-3B Period-End ITC Set-Off / Adjustment Entry (Rule 88A)',
      narration: 'Offsets eligible Input Tax Credit against Output GST liability using mandatory IGST -> CGST -> SGST utilization hierarchy.',
      lines: offLines,
      total: itcUsed.total,
    });
  }

  // Summary Entry 5: Net GST Cash Payment via Bank (PMT-06 -> Electronic Cash Ledger)
  const cashPay = gstr3bData.table61.totalCashPayable;
  if (cashPay.total > 0) {
    const payLines = [];
    if (cashPay.igst > 0) payLines.push({ account: 'Output / RCM IGST Payable A/c', debit: cashPay.igst, credit: 0 });
    if (cashPay.cgst > 0) payLines.push({ account: 'Output / RCM CGST Payable A/c', debit: cashPay.cgst, credit: 0 });
    if (cashPay.sgst > 0) payLines.push({ account: 'Output / RCM SGST Payable A/c', debit: cashPay.sgst, credit: 0 });
    payLines.push({ account: 'Bank A/c (via Electronic Cash Ledger PMT-06)', debit: 0, credit: cashPay.total });
    summaryEntries.push({
      key: 'GST_CASH_PAYMENT',
      title: '5. Net GST Cash Payment Entry (GSTR-3B Table 6.1 Settlement)',
      narration: 'Remaining tax liability + 3.1(d) RCM liability discharged through Electronic Cash Ledger via Bank PMT-06 challan.',
      lines: payLines,
      total: cashPay.total,
    });
  }

  return {
    inventoryAccountingMode: usePerpetual ? 'PERPETUAL' : 'PERIODIC',
    summaryEntries,
    voucherJournals,
  };
}

// ============================================================================
// 8. PARTIAL / INSTALLMENT PAYMENT & RULE 37 TRACKER + ORCHESTRATOR
// ============================================================================

function buildInstallmentPaymentTracker(periodVouchers = []) {
  const docs = (periodVouchers || []).filter(
    (v) => v.sourceType !== 'SALES_ORDER' && !v.isReturn
  );

  const rows = [];
  let paidCount = 0;
  let partialCount = 0;
  let unpaidCount = 0;
  let totalInvP = 0;
  let totalPaidP = 0;
  let totalDueP = 0;
  let partialInvP = 0;
  let partialPaidP = 0;
  let partialDueP = 0;
  let unpaidDueP = 0;
  let rule37OverdueCount = 0;
  let rule37WarningCount = 0;
  let rule37ItcAtRiskP = 0;

  for (const v of docs) {
    const inst = v.installmentMeta || {
      invoiceTotal: fromPaise(Math.abs(v.grandTotalPaise || 0)),
      paidAmount: 0,
      balanceDue: fromPaise(Math.abs(v.grandTotalPaise || 0)),
      paidPercent: 0,
      paymentStatus: String(v.paymentStatus || 'UNPAID').toUpperCase(),
      installmentCount: 0,
      isPartialInstallment: false,
      dueDate: '',
      daysSinceInvoice: 0,
      rule37Risk: 'NONE',
      rule37DaysRemaining: 180,
      rule37ItcAtRisk: 0,
      installments: [],
    };

    const invP = toPaise(inst.invoiceTotal);
    const pdP = toPaise(inst.paidAmount);
    const dueP = toPaise(inst.balanceDue);
    totalInvP += invP;
    totalPaidP += pdP;
    totalDueP += dueP;

    if (inst.paymentStatus === 'PAID') {
      paidCount += 1;
    } else if (inst.paymentStatus === 'PARTIAL') {
      partialCount += 1;
      partialInvP += invP;
      partialPaidP += pdP;
      partialDueP += dueP;
    } else {
      unpaidCount += 1;
      unpaidDueP += dueP;
    }

    if (inst.rule37Risk === 'OVERDUE_180D') {
      rule37OverdueCount += 1;
      rule37ItcAtRiskP += toPaise(inst.rule37ItcAtRisk);
    } else if (inst.rule37Risk === 'DUE_SOON_150D') {
      rule37WarningCount += 1;
      rule37ItcAtRiskP += toPaise(inst.rule37ItcAtRisk);
    }

    rows.push({
      id: v.id,
      sourceType: v.sourceType,
      sourceId: v.sourceId,
      categoryGroup: v.categoryGroup,
      voucherNo: v.voucherNo,
      invoiceNo: v.invoiceNo,
      date: v.invoiceDate || v.date,
      partyName: v.partyName,
      partyGstin: v.partyGstin || '',
      taxable: fromPaise(Math.abs(v.taxablePaise || 0)),
      cgst: fromPaise(Math.abs(v.cgstPaise || 0)),
      sgst: fromPaise(Math.abs(v.sgstPaise || 0)),
      igst: fromPaise(Math.abs(v.igstPaise || 0)),
      totalGst: fromPaise(Math.abs((v.cgstPaise || 0) + (v.sgstPaise || 0) + (v.igstPaise || 0))),
      invoiceTotal: inst.invoiceTotal,
      paidAmount: inst.paidAmount,
      balanceDue: inst.balanceDue,
      paidPercent: inst.paidPercent,
      paymentStatus: inst.paymentStatus,
      installmentCount: inst.installmentCount,
      isPartialInstallment: inst.isPartialInstallment,
      dueDate: inst.dueDate,
      daysSinceInvoice: inst.daysSinceInvoice,
      rule37Risk: inst.rule37Risk,
      rule37DaysRemaining: inst.rule37DaysRemaining,
      rule37ItcAtRisk: inst.rule37ItcAtRisk,
      installments: inst.installments,
      drilldownPath: v.drilldownPath,
    });
  }

  // Sort: Rule 37 overdue -> Partial installments -> Unpaid -> Paid (newest first inside tie)
  const rankRow = (r) => {
    if (r.rule37Risk === 'OVERDUE_180D') return 0;
    if (r.paymentStatus === 'PARTIAL') return 1;
    if (r.paymentStatus === 'UNPAID') return 2;
    return 3;
  };
  rows.sort((a, b) => rankRow(a) - rankRow(b) || String(b.date).localeCompare(String(a.date)));

  return {
    summary: {
      totalDocuments: docs.length,
      paidCount,
      partialCount,
      unpaidCount,
      totalInvoiceAmount: fromPaise(totalInvP),
      totalPaidAmount: fromPaise(totalPaidP),
      totalBalanceDue: fromPaise(totalDueP),
      partialInvoiceTotal: fromPaise(partialInvP),
      partialPaidAmount: fromPaise(partialPaidP),
      partialBalanceDue: fromPaise(partialDueP),
      unpaidBalanceTotal: fromPaise(unpaidDueP),
      rule37OverdueCount,
      rule37WarningCount,
      rule37ItcAtRisk: fromPaise(rule37ItcAtRiskP),
    },
    rows,
  };
}

// ============================================================================
// 8.5 STATUTORY STEP-BY-STEP FILING GUIDE, DUE DATES & HEALTH VALIDATIONS
// ============================================================================

function computePeriodDueDatesAndPenalties({
  finYearInfo,
  monthName,
  gstr1Status = 'DRAFT',
  gstr3bStatus = 'DRAFT',
  isNilReturn = false,
  cashPayable = 0,
  referenceDateStr = '',
}) {
  const refDate = referenceDateStr ? new Date(`${referenceDateStr}T00:00:00Z`) : new Date();
  const singlePeriod = Boolean(!finYearInfo?.isAll && monthName && monthName !== 'ALL' && finYearInfo?.startYear);

  if (!singlePeriod) {
    return {
      isSingleMonth: false,
      gstr1DueDate: '11th of following month',
      gstr2bGenDate: '14th of following month',
      gstr3bDueDate: '20th of following month',
      daysPastGstr1Due: 0,
      daysPastGstr3bDue: 0,
      isNilReturn,
      estimatedLateFee: 0,
      estimatedInterest: 0,
      estimatedTotalPenalty: 0,
    };
  }

  const mNum = CALENDAR_MONTH_INDEX[monthName.toLowerCase()] || 4;
  const calYear = mNum >= 4 ? finYearInfo.startYear : finYearInfo.startYear + 1;
  const nextMonth = mNum === 12 ? 1 : mNum + 1;
  const nextYear = mNum === 12 ? calYear + 1 : calYear;
  const ym = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;

  const gstr1DueDate = `${ym}-11`;
  const gstr2bGenDate = `${ym}-14`;
  const gstr3bDueDate = `${ym}-20`;

  const dayDiff = (dueIso) => {
    const dMs = new Date(`${dueIso}T00:00:00Z`).getTime();
    if (!Number.isFinite(dMs)) return 0;
    return Math.max(0, Math.floor((refDate.getTime() - dMs) / 86400000));
  };

  const daysPastGstr1Due = gstr1Status === 'FILED' ? 0 : dayDiff(gstr1DueDate);
  const daysPastGstr3bDue = gstr3bStatus === 'FILED' ? 0 : dayDiff(gstr3bDueDate);

  // Sec 47 CGST Act: ₹50/day regular (₹25 CGST + ₹25 SGST), ₹20/day Nil return
  const maxDaysLate = Math.max(daysPastGstr1Due, daysPastGstr3bDue);
  const dailyLateFee = isNilReturn ? 20 : 50;
  const capLateFee = isNilReturn ? 500 : 10000;
  const estimatedLateFee = maxDaysLate > 0 ? Math.min(capLateFee, maxDaysLate * dailyLateFee) : 0;

  // Sec 50 CGST Act: 18% p.a. simple interest on net cash tax component
  const estimatedInterest = daysPastGstr3bDue > 0 && cashPayable > 0
    ? Number((((cashPayable * 0.18) / 365) * daysPastGstr3bDue).toFixed(2))
    : 0;

  return {
    isSingleMonth: true,
    gstr1DueDate,
    gstr2bGenDate,
    gstr3bDueDate,
    daysPastGstr1Due,
    daysPastGstr3bDue,
    isNilReturn,
    estimatedLateFee,
    estimatedInterest,
    estimatedTotalPenalty: Number((estimatedLateFee + estimatedInterest).toFixed(2)),
  };
}

function buildStatutoryFilingGuide({
  companyInfo = {},
  periodState = {},
  finYearInfo = {},
  monthName = 'ALL',
  gstr1 = {},
  gstr2bRecon = {},
  gstr3b = {},
  installmentTracker = {},
  electronicLedgers = {},
  journalBook = {},
  bankGstStats = {},
  referenceDateStr = '',
}) {
  const companyGstinCheck = validateGstinChecksum(companyInfo.companyGstin || '');
  const g1Sum = gstr1.summary || {};
  const reconSum = gstr2bRecon.summary || {};
  const instSum = installmentTracker.summary || {};
  const t31 = gstr3b.table31 || [];
  const t4 = gstr3b.table4 || {};
  const t61 = gstr3b.table61?.totals || {};
  const cashLed = electronicLedgers.cashLedger || {};
  const credLed = electronicLedgers.creditLedger?.summary || {};

  const outward3bTax = Number(
    ((t31[0]?.igst || 0) + (t31[0]?.cgst || 0) + (t31[0]?.sgst || 0) + (t31[1]?.igst || 0)).toFixed(2)
  );
  const gstr1Vs3bDiff = Number(((g1Sum.netTotalTax || 0) - outward3bTax).toFixed(2));
  const gstr1Vs3bAligned = Math.abs(gstr1Vs3bDiff) <= 2;

  const b2bWarningRows = [...(gstr1.sections?.b2b?.rows || []), ...(gstr1.sections?.cdnr?.rows || [])]
    .filter((r) => Boolean(r.gstinWarning));
  const missingHsnAlert = (g1Sum.totalOutwardCount || 0) > 0 && (gstr1.hsnSummary || []).length === 0;

  const isNilReturn = (g1Sum.totalOutwardCount || 0) === 0 && (t61.outputTax || 0) === 0;
  const dueDates = computePeriodDueDatesAndPenalties({
    finYearInfo,
    monthName,
    gstr1Status: periodState.gstr1Status || 'DRAFT',
    gstr3bStatus: periodState.gstr3bStatus || 'DRAFT',
    isNilReturn,
    cashPayable: t61.totalCashPayable || 0,
    referenceDateStr,
  });

  const bankUnreviewed = Number(bankGstStats.unreviewedCount || 0);
  const bankDocsPending = Number(bankGstStats.docsPendingCount || 0);

  const healthChecks = [
    {
      code: 'COMPANY_GSTIN',
      label: 'Registered Company GSTIN Validated',
      status: companyGstinCheck.valid ? 'PASS' : 'FAIL',
      detail: companyGstinCheck.valid
        ? `${companyGstinCheck.cleaned} (State ${companyInfo.stateCode || '33'}) verified`
        : (companyInfo.companyGstin ? `Check GSTIN (${companyGstinCheck.error})` : 'Company GSTIN missing in Settings'),
      fixTab: 'WORKFLOW',
      count: companyGstinCheck.valid ? 0 : 1,
    },
    {
      code: 'BANK_REVIEW',
      label: 'Bank Statement GST Treatments Reviewed',
      status: bankUnreviewed === 0 && bankDocsPending === 0 ? 'PASS' : 'WARN',
      detail: bankUnreviewed === 0 && bankDocsPending === 0
        ? `${bankGstStats.totalEntries || 0} bank entries classified & documented`
        : `${bankUnreviewed} unreviewed bank txns • ${bankDocsPending} ITC invoices pending`,
      fixTab: 'REVIEW',
      count: bankUnreviewed + bankDocsPending,
    },
    {
      code: 'OUTWARD_GSTIN',
      label: 'GSTR-1 Customer B2B GSTINs & HSN Summary',
      status: b2bWarningRows.length === 0 && !missingHsnAlert ? 'PASS' : 'WARN',
      detail: b2bWarningRows.length === 0 && !missingHsnAlert
        ? `${g1Sum.totalOutwardCount || 0} outward docs • ${(gstr1.hsnSummary || []).length} HSN rows ready`
        : `${b2bWarningRows.length} GSTIN warning(s)${missingHsnAlert ? ' • HSN summary empty' : ''}`,
      fixTab: 'GSTR1',
      count: b2bWarningRows.length + (missingHsnAlert ? 1 : 0),
    },
    {
      code: 'OPEN_SALES_ORDERS',
      label: 'Approved Sales Orders Converted to Tax Invoices',
      status: (g1Sum.openSalesOrdersCount || 0) === 0 ? 'PASS' : 'WARN',
      detail: (g1Sum.openSalesOrdersCount || 0) === 0
        ? 'All dispatched sales orders converted to GST Tax Invoices'
        : `${g1Sum.openSalesOrdersCount} un-invoiced Sales Orders worth ₹${Number(g1Sum.openSalesOrdersValue || 0).toLocaleString('en-IN')}`,
      fixTab: 'GSTR1',
      count: g1Sum.openSalesOrdersCount || 0,
    },
    {
      code: 'GSTR2B_IMPORT_MATCH',
      label: 'GSTR-2B Imported & Purchase ITC Reconciled',
      status: (reconSum.gstr2bCount || 0) > 0 && (reconSum.missingIn2bCount || 0) === 0 && (reconSum.mismatchCount || 0) === 0
        ? 'PASS'
        : ((reconSum.gstr2bCount || 0) === 0 && (reconSum.booksCount || 0) > 0 ? 'FAIL' : 'WARN'),
      detail: (reconSum.gstr2bCount || 0) === 0 && (reconSum.booksCount || 0) > 0
        ? `No GSTR-2B rows imported yet for ${reconSum.booksCount} purchase bills (₹${Number(reconSum.booksTotalGst || 0).toLocaleString('en-IN')} ITC at hold)`
        : `${reconSum.matchedCount || 0} matched • ${reconSum.mismatchCount || 0} mismatch • ${reconSum.missingIn2bCount || 0} missing in 2B`,
      fixTab: 'GSTR2B_RECON',
      count: (reconSum.missingIn2bCount || 0) + (reconSum.mismatchCount || 0),
    },
    {
      code: 'RULE37_180D',
      label: 'Section 16(2) Rule 37 (180-Day Supplier Payment Aging)',
      status: (instSum.rule37OverdueCount || 0) > 0 ? 'FAIL' : ((instSum.rule37WarningCount || 0) > 0 ? 'WARN' : 'PASS'),
      detail: (instSum.rule37OverdueCount || 0) > 0
        ? `${instSum.rule37OverdueCount} purchase bill(s) >180d overdue — ITC at risk ₹${Number(instSum.rule37ItcAtRisk || 0).toLocaleString('en-IN')}`
        : ((instSum.rule37WarningCount || 0) > 0
          ? `${instSum.rule37WarningCount} purchase bill(s) approaching 180d limit (150-180d)`
          : 'No vendor bills exceeding 180-day payment limit'),
      fixTab: 'INSTALLMENTS',
      count: (instSum.rule37OverdueCount || 0) + (instSum.rule37WarningCount || 0),
    },
    {
      code: 'GSTR1_VS_3B',
      label: 'GSTR-1 Output Liability == GSTR-3B Table 3.1 Liability',
      status: gstr1Vs3bAligned ? 'PASS' : 'FAIL',
      detail: gstr1Vs3bAligned
        ? `Zero Liability Drift (₹${Number(g1Sum.netTotalTax || 0).toLocaleString('en-IN')} aligned)`
        : `Drift detected: ₹${gstr1Vs3bDiff.toLocaleString('en-IN')} between GSTR-1 and 3B`,
      fixTab: 'GSTR3B',
      count: gstr1Vs3bAligned ? 0 : 1,
    },
    {
      code: 'CASH_CHALLAN_PAID',
      label: 'PMT-06 Cash Challan Covers Net Cash Tax Payable',
      status: (cashLed.netCashChallanShortfall || 0) <= 1 ? 'PASS' : 'WARN',
      detail: (cashLed.netCashChallanShortfall || 0) <= 1
        ? `Fully funded (Deposited ₹${Number(cashLed.totalDeposited || 0).toLocaleString('en-IN')})`
        : `Cash Shortfall ₹${Number(cashLed.netCashChallanShortfall || 0).toLocaleString('en-IN')} due via PMT-06`,
      fixTab: 'LEDGERS',
      count: (cashLed.netCashChallanShortfall || 0) > 1 ? 1 : 0,
    },
  ];

  const passCount = healthChecks.filter((h) => h.status === 'PASS').length;
  const readinessScorePct = Math.round((passCount / healthChecks.length) * 100);

  const guidedSteps = [
    {
      step: 1,
      phase: 'Data Hygiene & Opening Setup',
      department: 'Admin & Accounts',
      title: 'Verify GSTIN, Opening ITC & Pending Bank Classifications',
      subtitle: 'Ensure taxpayer GSTIN, accounting policy, and bank GST entries are clean before computing returns.',
      lawSection: 'Sec 22 / Sec 49 PMT-02',
      dueDateLabel: 'Before 5th of Month',
      status: companyGstinCheck.valid && bankUnreviewed === 0 ? 'COMPLETE' : 'ATTENTION',
      summaryMetric: `GSTIN ${companyGstinCheck.valid ? 'OK' : 'Check'} • ${bankUnreviewed} Bank Unreviewed`,
      whyItMatters: 'Errors in company GSTIN, unreviewed bank transactions, or unconverted Sales Orders distort your outward tax and leave eligible vendor expenses out of ITC.',
      whatToDo: [
        'Confirm 15-digit Company GSTIN and Home State Code so CGST/SGST vs IGST auto-splits accurately.',
        'Keep GSTR-3B Mode set to Strict GSTR-2B (claims only supplier-uploaded ITC) and Perpetual Inventory to avoid double-debiting purchases.',
        'Classify any remaining Bank Statement GST entries and verify opening PMT-02 Credit Ledger balance.',
      ],
      primaryTab: 'REVIEW',
      primaryActionLabel: 'Review Bank GST Entries',
    },
    {
      step: 2,
      phase: 'Outward Supplies Return',
      department: 'Sales & Billing',
      title: 'Verify Sales Invoices, HSN & Export GSTR-1 Return',
      subtitle: 'Categorize B2B, B2C Large (>₹2.5L Inter-State), B2CS Retail/POS, Credit Notes (9B), and HSN Table 12.',
      lawSection: 'Sec 37 / Rule 59 (Form GSTR-1)',
      dueDateLabel: `Due: ${dueDates.gstr1DueDate}`,
      status: periodState.gstr1Status === 'FILED' ? 'FILED' : ((g1Sum.totalOutwardCount || 0) > 0 && b2bWarningRows.length === 0 ? 'READY' : 'ATTENTION'),
      summaryMetric: `${g1Sum.totalOutwardCount || 0} Docs • Output GST ₹${Number(g1Sum.netTotalTax || 0).toLocaleString('en-IN')}`,
      whyItMatters: 'Your GSTR-1 upload creates GSTR-2B for your B2B customers. Under Sec 75(12), Output Tax declared in GSTR-1 automatically becomes recoverable unless matched in GSTR-3B.',
      whatToDo: [
        'Review B2B Customer GSTIN checksum warnings so customers do not lose ITC due to typo GSTINs.',
        'Verify Credit/Debit Notes (9B) and HSN Summary Table 12 quantities and rates match your Sales Register.',
        'Download official GSTN GSTR-1 JSON, upload to GST Portal by 11th, and record the GSTR-1 ARN.',
      ],
      primaryTab: 'GSTR1',
      primaryActionLabel: 'Open GSTR-1 Return',
    },
    {
      step: 3,
      phase: 'Inward Purchase & Accounting',
      department: 'Purchase & Stores',
      title: 'Audit Purchase Register, Expenses, Assets & Double-Entry JVs',
      subtitle: 'Verify Raw Material POs, GST Expenses, Fixed Assets, Reverse Charge (RCM 3.1(d)), and Inventory JVs.',
      lawSection: 'Sec 16(1) / Tally Double-Entry',
      dueDateLabel: 'Continuous / Before 14th',
      status: (reconSum.booksCount || 0) > 0 ? 'COMPLETE' : 'INFO',
      summaryMetric: `${reconSum.booksCount || 0} Docs • Books GST ₹${Number(reconSum.booksTotalGst || 0).toLocaleString('en-IN')}`,
      whyItMatters: 'ERP perpetual inventory debits Raw Material Inventory A/c + Input CGST/SGST/IGST and credits Supplier A/c without double-booking Purchase A/c.',
      whatToDo: [
        'Verify every GST purchase bill and expense carries a valid Supplier GSTIN and tax breakup.',
        'Check Reverse Charge (RCM) inward supplies — RCM must be paid in Cash in Table 3.1(d) before claiming ITC in 4(A)(3).',
        'Inspect auto-generated Debit/Credit Double-Entry Journals before closing the period books.',
      ],
      primaryTab: 'LEDGERS',
      primaryActionLabel: 'Inspect Double-Entry Journals',
    },
    {
      step: 4,
      phase: 'GSTR-2B Reconciliation',
      department: 'Finance & Tax Team',
      title: 'Import GSTR-2B (14th Cut-Off) & Auto/Manual Cross-Match',
      subtitle: 'Reconcile ERP Purchase Register against Portal GSTR-2B; manually pair mismatches or defer missing ITC to 4(D)(2).',
      lawSection: 'Sec 16(2)(aa) / Rule 36(4)',
      dueDateLabel: `2B Cut-off: ${dueDates.gstr2bGenDate}`,
      status: (reconSum.gstr2bCount || 0) > 0 && (reconSum.missingIn2bCount || 0) === 0 && (reconSum.mismatchCount || 0) === 0
        ? 'COMPLETE'
        : ((reconSum.gstr2bCount || 0) === 0 && (reconSum.booksCount || 0) > 0 ? 'ACTION_NEEDED' : 'ATTENTION'),
      summaryMetric: `Matched ₹${Number(reconSum.matchedEligibleGst || 0).toLocaleString('en-IN')} • Hold 4(D): ₹${Number(reconSum.missingIn2bGst || 0).toLocaleString('en-IN')}`,
      whyItMatters: 'You can ONLY claim ITC appearing in your Form GSTR-2B. Missing invoices must wait in Table 4(D)(2) until the vendor files GSTR-1—never claim blindly.',
      whatToDo: [
        'Import GSTR-2B Excel/CSV/JSON downloaded from GST Portal after 14th (or add single entries manually).',
        'Run Auto Cross-Match, then click "Manual Match" on any differing invoice format or tax rounding to link or Defer to Next Period.',
        'Follow up with suppliers on Missing-in-2B invoices using the 5-point GSTIN/Invoice verification checklist.',
      ],
      primaryTab: 'GSTR2B_RECON',
      primaryActionLabel: 'Open 2B Recon & Manual Match',
    },
    {
      step: 5,
      phase: 'Installment & Creditor Aging',
      department: 'Payables & Treasury',
      title: 'Check Partial Installments & Rule 37 (180-Day Payment Limit)',
      subtitle: 'Track multi-installment invoice settlements without double GST and prevent Sec 16(2) ITC reversal.',
      lawSection: '2nd Proviso Sec 16(2) & Rule 37',
      dueDateLabel: '180 Days from Invoice Date',
      status: (instSum.rule37OverdueCount || 0) > 0 ? 'ACTION_NEEDED' : ((instSum.rule37WarningCount || 0) > 0 ? 'ATTENTION' : 'COMPLETE'),
      summaryMetric: `${instSum.partialCount || 0} Partial • ${instSum.rule37OverdueCount || 0} Rule 37 >180d`,
      whyItMatters: 'Partial payments never duplicate GST in GSTR-1/3B, but if a supplier invoice with Input ITC stays unpaid beyond 180 days, Rule 37 mandates reversing that unpaid ITC with interest.',
      whatToDo: [
        'Review Purchase invoices marked Overdue (>180d) or Warning (150-180d) and release vendor payment before filing.',
        'Verify partial payments made via multiple bank transactions or PO installments reflect accurate Balance Due.',
      ],
      primaryTab: 'INSTALLMENTS',
      primaryActionLabel: 'Open Installments & Rule 37',
    },
    {
      step: 6,
      phase: 'GSTR-3B Return & Rule 88A Set-Off',
      department: 'Accounts / Tax Accountant',
      title: 'Compute Table 3.1, Table 4(A)-(D) & Rule 88A Tax Offset',
      subtitle: 'Exhaust IGST ITC first across IGST/CGST/SGST, then CGST ITC & SGST ITC strictly per Section 49 / Rule 88A.',
      lawSection: 'Sec 39 / Sec 49 / Rule 88A',
      dueDateLabel: `Due: ${dueDates.gstr3bDueDate}`,
      status: gstr1Vs3bAligned ? (periodState.gstr3bStatus === 'FILED' ? 'FILED' : 'READY') : 'ATTENTION',
      summaryMetric: `Net ITC ₹${Number(t4.C?.total || 0).toLocaleString('en-IN')} • Cash Due ₹${Number(t61.totalCashPayable || 0).toLocaleString('en-IN')}`,
      whyItMatters: 'Rule 88A prohibits using CGST credit for SGST liability (and vice-versa) and mandates exhausting IGST ITC completely first. Table 3.1 must match GSTR-1 to avoid scrutiny notices.',
      whatToDo: [
        'Confirm GSTR-1 Output Tax aligns 100% with GSTR-3B Table 3.1(a)-(c).',
        'Verify Table 4(C) Net ITC equals 4(A) Eligible minus 4(B) Reversed, and Blocked/Missing stay in 4(D).',
        'Inspect Table 6.1 Cash Payable (Output shortfall after Rule 88A + 100% Cash RCM 3.1(d)).',
      ],
      primaryTab: 'GSTR3B',
      primaryActionLabel: 'Inspect GSTR-3B & Offset Matrix',
    },
    {
      step: 7,
      phase: 'Challan PMT-06 & Portal Ledgers',
      department: 'Finance / Treasury',
      title: 'Deposit PMT-06 Cash Challan & Balance PMT-01 / 02 / 05 Ledgers',
      subtitle: 'Settle net cash GST shortfall (+ any Sec 47 late fee / Sec 50 interest) and tally electronic ledgers.',
      lawSection: 'Sec 47, Sec 49, Sec 50 (PMT-01/02/05/06)',
      dueDateLabel: `Before ${dueDates.gstr3bDueDate}`,
      status: (cashLed.netCashChallanShortfall || 0) <= 1 && dueDates.estimatedTotalPenalty === 0 ? 'COMPLETE' : 'ACTION_NEEDED',
      summaryMetric: `Shortfall ₹${Number(cashLed.netCashChallanShortfall || 0).toLocaleString('en-IN')} • C/F ₹${Number(credLed.closingBalance?.total || 0).toLocaleString('en-IN')}`,
      whyItMatters: 'GSTR-3B cannot be submitted on the GST Portal unless Electronic Cash Ledger (PMT-05) covers Net Cash Tax Payable, RCM tax, and any applicable interest/late fee.',
      whatToDo: [
        'Generate CPIN / PMT-06 challan on GST Portal for Net Cash Shortfall and pay via NEFT/RTGS/NetBanking.',
        'Record the paid PMT-06 Challan No. & CPIN in Ledgers & Journals so Cash Ledger shortfall becomes ₹0.',
        'Verify Closing Credit Ledger (PMT-02) carry-forward matches next month Opening ITC.',
      ],
      primaryTab: 'LEDGERS',
      primaryActionLabel: 'Open Ledgers & PMT-06 Challans',
    },
    {
      step: 8,
      phase: 'Final Sign-Off, ARN & Audit Pack',
      department: 'Finance Manager / CA',
      title: 'Run Final Pre-Filing Gate, Lock Return ARNs & Archive Reports',
      subtitle: 'Verify zero blockers, download GSTR-1/3B JSON + 6-Sheet Excel + PDF Working Paper, and save Portal ARNs.',
      lawSection: 'Sec 39(1) Final Return Filing',
      dueDateLabel: `Deadline: ${dueDates.gstr3bDueDate}`,
      status: periodState.gstr1Status === 'FILED' && periodState.gstr3bStatus === 'FILED' ? 'FILED' : (passCount >= 6 ? 'READY' : 'ATTENTION'),
      summaryMetric: `${passCount}/${healthChecks.length} Gates Passed (${readinessScorePct}%)`,
      whyItMatters: 'Recording the filed GSTR-1 and GSTR-3B ARNs and exporting the 6-sheet audit workbook creates a permanent statutory trail for GST audits, GSTR-9 annual returns, and departmental scrutiny.',
      whatToDo: [
        'Check all 8 Pre-Filing Health Gates below; resolve or document any amber warnings before portal submission.',
        'Upload GSTR-1 JSON (by 11th) & GSTR-3B JSON (by 20th) on gst.gov.in and complete EVC/DSC filing.',
        'Enter GSTR-1 & GSTR-3B ARN numbers, mark returns as FILED, and archive the 6-Sheet Excel & PDF package.',
      ],
      primaryTab: 'WORKFLOW',
      primaryActionLabel: 'Complete Final Filing Sign-Off',
    },
  ];

  return {
    dueDates,
    gstr1Vs3bDiff,
    gstr1Vs3bAligned,
    b2bWarningCount: b2bWarningRows.length,
    b2bWarningRows: b2bWarningRows.slice(0, 20),
    missingHsnAlert,
    bankGstStats,
    healthChecks,
    passCount,
    totalChecks: healthChecks.length,
    readinessScorePct,
    guidedSteps,
    voucherCount: journalBook?.voucherJournals?.length || 0,
  };
}

async function getCompleteGstComplianceOverview(companyId = 'default', query = {}, db = prisma) {
  let companyInfo = {
    companyName: 'MANUFACTURING ERP',
    companyGstin: '',
    stateCode: '33',
    companyPan: '',
    companyAddress: '',
  };
  try {
    const co = await db.companyDetails?.findFirst?.();
    if (co) {
      companyInfo = {
        companyName: co.companyName || 'MANUFACTURING ERP',
        companyGstin: co.companyGstin || '',
        stateCode: co.stateCode || getStateCodeFromGstin(co.companyGstin) || '33',
        companyPan: co.companyPan || '',
        companyAddress: co.companyAddress || '',
      };
    }
  } catch (_) {}

  const finYearInfo = normalizeFinYearParam(query.finYear || query.financialYear || 'ALL');
  const monthName = normalizeMonthParam(query.month || 'ALL');
  const requestedMode = query.itcClaimMode ? String(query.itcClaimMode).toUpperCase() : null;
  const requestedInvMode = query.inventoryMode ? String(query.inventoryMode).toUpperCase() : null;

  const {
    allVouchers,
    bankGstRows,
    gstr2bRows,
    manualReconLinks,
    periodStates,
    cashChallans,
    bankTaxPaymentRows,
  } = await loadComplianceRawInputs(db, companyId, companyInfo.stateCode);

  const fySet = new Set(['25-26', '26-27']);
  for (const v of allVouchers) {
    if (v.finYear) fySet.add(normalizeFinYearParam(v.finYear).shortFy);
  }
  const availableFinYears = Array.from(fySet).filter((f) => f && f !== 'ALL').sort((a, b) => b.localeCompare(a));

  const stateMap = new Map();
  for (const st of periodStates || []) {
    stateMap.set(`${normalizeFinYearParam(st.fin_year).shortFy}|${normalizeMonthParam(st.month)}`, st);
  }
  const activeState = stateMap.get(`${finYearInfo.shortFy}|${monthName}`) || null;

  const inventoryMode = requestedInvMode
    || activeState?.inventory_accounting_mode
    || 'PERPETUAL';

  // Auto-resolve chronological Opening ITC when filtering a single month in a specific Financial Year
  const dateWindow = resolveDateFilterWindow({
    financialYear: finYearInfo.isAll ? 'ALL' : finYearInfo.longFy,
    month: monthName === 'ALL' ? 'ALL' : monthName,
    quickFilter: finYearInfo.isAll && monthName === 'ALL' ? 'ALL_TIME' : 'CUSTOM',
  });

  const periodVouchers = allVouchers.filter((v) => matchesDateWindow(v.date, dateWindow));

  const reconTmp = buildGstr2bAndPurchaseRecon(periodVouchers, gstr2bRows, dateWindow, finYearInfo, monthName, manualReconLinks);
  // Default ITC mode: STRICT_GSTR2B whenever saved state specifies or GSTR-2B rows exist; otherwise allow preview toggle
  const itcClaimMode = requestedMode
    || activeState?.itc_claim_mode
    || (reconTmp.summary.gstr2bCount > 0 ? 'STRICT_GSTR2B' : 'STRICT_GSTR2B');

  let openingItcP = {
    igst: toPaise(activeState?.opening_igst_itc || 0),
    cgst: toPaise(activeState?.opening_cgst_itc || 0),
    sgst: toPaise(activeState?.opening_sgst_itc || 0),
  };

  // If single month within an FY is selected and user did NOT enter a custom opening ITC override, roll closing ITC from April..(month-1)!
  if (!finYearInfo.isAll && monthName !== 'ALL' && !activeState) {
    const mIdx = FY_MONTHS.indexOf(monthName);
    let carryP = { igst: 0, cgst: 0, sgst: 0 };
    for (let i = 0; i < mIdx; i++) {
      const prevMonth = FY_MONTHS[i];
      const prevWin = resolveDateFilterWindow({ financialYear: finYearInfo.longFy, month: prevMonth });
      const prevVouchers = allVouchers.filter((v) => matchesDateWindow(v.date, prevWin));
      const prevGstr1 = buildGstr1Return(prevVouchers, companyInfo, {});
      const prevRecon = buildGstr2bAndPurchaseRecon(prevVouchers, gstr2bRows, prevWin, finYearInfo, prevMonth, manualReconLinks);
      const prevState = stateMap.get(`${finYearInfo.shortFy}|${prevMonth}`);
      if (prevState && (Number(prevState.opening_igst_itc) > 0 || Number(prevState.opening_cgst_itc) > 0 || Number(prevState.opening_sgst_itc) > 0)) {
        carryP = {
          igst: toPaise(prevState.opening_igst_itc),
          cgst: toPaise(prevState.opening_cgst_itc),
          sgst: toPaise(prevState.opening_sgst_itc),
        };
      }
      const prevMode = prevState?.itc_claim_mode || 'STRICT_GSTR2B';
      const prev3B = buildGstr3bReturn(prevGstr1, prevRecon, carryP, prevMode, companyInfo, {});
      carryP = prev3B.table61.closingItcPaise;
    }
    openingItcP = carryP;
  }

  const returnPeriodCode = computeReturnPeriodCode(finYearInfo, monthName);
  const periodMeta = { finYear: finYearInfo.shortFy, finYearLong: finYearInfo.longFy, month: monthName, returnPeriodCode };

  const gstr1 = buildGstr1Return(periodVouchers, companyInfo, periodMeta);
  const gstr2bRecon = buildGstr2bAndPurchaseRecon(periodVouchers, gstr2bRows, dateWindow, finYearInfo, monthName, manualReconLinks);
  const gstr3b = buildGstr3bReturn(gstr1, gstr2bRecon, openingItcP, itcClaimMode, companyInfo, periodMeta);
  const installmentTracker = buildInstallmentPaymentTracker(periodVouchers);

  const periodChallans = (cashChallans || []).filter((c) => (
    (finYearInfo.isAll || normalizeFinYearParam(c.fin_year).shortFy === finYearInfo.shortFy)
    && (monthName === 'ALL' || normalizeMonthParam(c.month).toLowerCase() === monthName.toLowerCase())
  ));
  const periodBankTax = (bankTaxPaymentRows || []).filter((b) => (
    matchesDateWindow(b.date, dateWindow)
  ));
  const openingCashP = toPaise(activeState?.opening_cash_balance || 0);
  const electronicLedgers = buildElectronicLedgers(gstr3b, periodChallans, periodBankTax, openingCashP);
  const journalBook = buildAccountingJournalBook(periodVouchers, gstr3b, inventoryMode);

  const periodBankGstRows = (bankGstRows || []).filter((r) => matchesDateWindow(r.txn_date, dateWindow));
  const bankGstStats = {
    totalEntries: periodBankGstRows.length,
    unreviewedCount: periodBankGstRows.filter((r) => !r.is_reviewed && r.treatment !== 'Not GST').length,
    docsPendingCount: periodBankGstRows.filter((r) => r.treatment === 'ITC Eligible' && !String(r.invoice_no || '').trim()).length,
  };

  const resolvedPeriodState = {
    finYear: finYearInfo.shortFy,
    month: monthName,
    inventoryAccountingMode: inventoryMode,
    itcClaimMode,
    openingIgstItc: fromPaise(openingItcP.igst),
    openingCgstItc: fromPaise(openingItcP.cgst),
    openingSgstItc: fromPaise(openingItcP.sgst),
    openingCashBalance: fromPaise(openingCashP),
    gstr1Status: activeState?.gstr1_status || 'DRAFT',
    gstr1Arn: activeState?.gstr1_arn || '',
    gstr1FiledDate: activeState?.gstr1_filed_date ? String(activeState.gstr1_filed_date).slice(0, 10) : '',
    gstr3bStatus: activeState?.gstr3b_status || 'DRAFT',
    gstr3bArn: activeState?.gstr3b_arn || '',
    gstr3bFiledDate: activeState?.gstr3b_filed_date ? String(activeState.gstr3b_filed_date).slice(0, 10) : '',
    notes: activeState?.notes || '',
  };

  const filingGuide = buildStatutoryFilingGuide({
    companyInfo,
    periodState: resolvedPeriodState,
    finYearInfo,
    monthName,
    gstr1,
    gstr2bRecon,
    gstr3b,
    installmentTracker,
    electronicLedgers,
    journalBook,
    bankGstStats,
  });

  // 8-Step Complete GST Workflow Pipeline
  const workflowSteps = [
    {
      step: 1,
      department: 'Purchase Department',
      title: 'Purchase Materials & Supplier Invoices',
      status: gstr2bRecon.summary.booksCount > 0 ? 'ACTIVE' : 'PENDING',
      metric: `${gstr2bRecon.summary.booksCount} purchase/expense docs`,
      tabTarget: 'GSTR2B_RECON',
    },
    {
      step: 2,
      department: 'Accounts Department',
      title: 'Post Purchase & Input GST Ledgers',
      status: gstr2bRecon.summary.booksTotalGst > 0 ? 'COMPLETE' : 'INFO',
      metric: `Input GST: ₹${gstr2bRecon.summary.booksTotalGst.toLocaleString('en-IN')}`,
      tabTarget: 'JOURNALS',
    },
    {
      step: 3,
      department: 'Supplier',
      title: 'Supplier Files GSTR-1 (Outward)',
      status: gstr2bRecon.summary.gstr2bCount > 0 ? 'COMPLETE' : 'ACTION_NEEDED',
      metric: `${gstr2bRecon.summary.gstr2bCount} GSTR-2B portal rows loaded`,
      tabTarget: 'GSTR2B_RECON',
    },
    {
      step: 4,
      department: 'GST Portal',
      title: 'GSTR-2B Generated & Imported',
      status: gstr2bRecon.summary.gstr2bCount > 0 ? 'COMPLETE' : 'ACTION_NEEDED',
      metric: `2B Tax: ₹${gstr2bRecon.summary.gstr2bTotalGst.toLocaleString('en-IN')}`,
      tabTarget: 'GSTR2B_RECON',
    },
    {
      step: 5,
      department: 'Finance Department',
      title: 'Reconcile Purchase Register vs GSTR-2B',
      status: gstr2bRecon.summary.missingIn2bCount === 0 && gstr2bRecon.summary.mismatchCount === 0 && gstr2bRecon.summary.gstr2bCount > 0
        ? 'COMPLETE'
        : 'ATTENTION',
      metric: `Diff: ₹${gstr2bRecon.summary.gstDifference.toLocaleString('en-IN')} • ${gstr2bRecon.summary.matchedCount} matched`,
      tabTarget: 'GSTR2B_RECON',
    },
    {
      step: 6,
      department: 'Sales Department',
      title: 'Record Tax Invoices & Output GST',
      status: gstr1.summary.totalOutwardCount > 0 ? 'COMPLETE' : 'PENDING',
      metric: `${gstr1.summary.totalOutwardCount} invoices • Output: ₹${gstr1.summary.netTotalTax.toLocaleString('en-IN')}`,
      tabTarget: 'GSTR1',
    },
    {
      step: 7,
      department: 'Accounts Department',
      title: 'Prepare GSTR-1 & Rule 88A GSTR-3B',
      status: activeState?.gstr3b_status === 'FILED' ? 'FILED' : 'READY',
      metric: `Net Cash Payable: ₹${gstr3b.table61.totals.totalCashPayable.toLocaleString('en-IN')}`,
      tabTarget: 'GSTR3B',
    },
    {
      step: 8,
      department: 'Finance Manager / CA',
      title: 'Set-Off ITC, Deposit Cash Challan & File',
      status: activeState?.gstr3b_status === 'FILED' ? 'FILED' : (electronicLedgers.cashLedger.netCashChallanShortfall === 0 ? 'READY' : 'ACTION_NEEDED'),
      metric: activeState?.gstr3b_status === 'FILED'
        ? `Filed (ARN: ${activeState.gstr3b_arn || 'Saved'})`
        : `Cash Shortfall: ₹${electronicLedgers.cashLedger.netCashChallanShortfall.toLocaleString('en-IN')}`,
      tabTarget: 'LEDGERS',
    },
  ];

  // Method Coverage Matrix verifying all 11 core Indian GST concepts
  const coverageMatrix = [
    { key: 'INPUT_GST', concept: 'Input GST (Purchases / Assets / Expenses)', covered: true, source: 'RawMaterialPO, Expense, Asset AP/PO, Bank Review', value: `₹${gstr2bRecon.summary.booksTotalGst.toLocaleString('en-IN')}`, tab: 'GSTR2B_RECON' },
    { key: 'OUTPUT_GST', concept: 'Output GST (B2B / B2CS / POS Sales Tax Invoices)', covered: true, source: 'customer_orders (Invoice/POS), Sales Returns', value: `₹${gstr1.summary.netTotalTax.toLocaleString('en-IN')}`, tab: 'GSTR1' },
    { key: 'ITC', concept: 'Eligible ITC & Sec 17(5) Blocked Split (Table 4)', covered: true, source: 'GSTR-3B 4(A) Eligible vs 4(B) Reversed vs 4(D) Hold', value: `₹${gstr3b.table4.C.total.toLocaleString('en-IN')}`, tab: 'GSTR3B' },
    { key: 'GST_PAYABLE', concept: 'GST Payable & Rule 88A Cross-Utilization Set-Off', covered: true, source: 'IGST -> CGST -> SGST Priority Matrix (Table 6.1)', value: `₹${gstr3b.table61.totals.totalCashPayable.toLocaleString('en-IN')}`, tab: 'GSTR3B' },
    { key: 'GSTR1', concept: 'GSTR-1 (4A/B B2B, 5 B2CL, 7 B2CS, 9B CDNR, 12 HSN, 13 Docs + JSON)', covered: true, source: 'Official GSTN GSTR-1 Offline JSON & Tables', value: `${gstr1.summary.totalOutwardCount} returns/inv`, tab: 'GSTR1' },
    { key: 'GSTR2B', concept: 'GSTR-2B Import, CRUD & 5-Check Discrepancy Investigation', covered: true, source: 'Purchase Register vs bank_gstr2b_entries', value: `${gstr2bRecon.summary.matchedCount}/${gstr2bRecon.summary.booksCount} matched`, tab: 'GSTR2B_RECON' },
    { key: 'GSTR3B', concept: 'GSTR-3B (Tables 3.1(a)-(e), 3.2, 4(A)-(D), 6.1 + JSON)', covered: true, source: 'Official GSTR-3B Computation & JSON', value: `Out ₹${gstr3b.table61.totals.outputTax.toLocaleString('en-IN')}`, tab: 'GSTR3B' },
    { key: 'RCM', concept: 'Reverse Charge Mechanism (RCM 3.1(d) Cash + 4(A)(3) ITC)', covered: true, source: 'Bank Review & Purchase RCM flags', value: `₹${gstr2bRecon.summary.rcmTaxTotal.toLocaleString('en-IN')}`, tab: 'GSTR3B' },
    { key: 'CREDIT_LEDGER', concept: 'Electronic Credit Ledger (PMT-02 Opening / 4(C) / Offset / C/F)', covered: true, source: 'gst_period_state + Sequential FY Carry-Forward', value: `C/F ₹${electronicLedgers.creditLedger.summary.closingBalance.total.toLocaleString('en-IN')}`, tab: 'LEDGERS' },
    { key: 'CASH_LEDGER', concept: 'Electronic Cash Ledger (PMT-05 / PMT-06 Bank Challans)', covered: true, source: 'gst_cash_challan + Bank Tax/Govt Fees', value: `Dep ₹${electronicLedgers.cashLedger.totalDeposited.toLocaleString('en-IN')}`, tab: 'LEDGERS' },
    { key: 'LIABILITY_LEDGER', concept: 'Electronic Liability Register (PMT-01) & Double-Entry Journals', covered: true, source: 'Purchase, Sales, ITC Offset & Cash Payment JVs', value: `${journalBook.voucherJournals.length} vouchers`, tab: 'JOURNALS' },
  ];

  return {
    company: companyInfo,
    periodMeta,
    availableFinYears,
    availableMonths: FY_MONTHS,
    periodState: resolvedPeriodState,
    workflowSteps,
    coverageMatrix,
    filingGuide,
    gstr1,
    gstr2bRecon,
    gstr3b,
    installmentTracker,
    electronicLedgers,
    journalBook,
  };
}

// ============================================================================
// 9. MULTI-SHEET STATUTORY COMPLIANCE EXCEL EXPORT
// ============================================================================

async function buildComplianceExcelWorkbook(companyId = 'default', query = {}, db = prisma) {
  const data = await getCompleteGstComplianceOverview(companyId, query, db);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Manufacturing ERP - GST Statutory Return Engine';

  const headerStyle = (row) => {
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111A36' } };
  };

  // Sheet 1: GSTR-3B Official Return Summary
  const s3b = wb.addWorksheet('GSTR-3B Summary');
  s3b.addRow([`GSTR-3B STATUTORY RETURN SUMMARY | ${data.company.companyName} | GSTIN: ${data.company.companyGstin || 'N/A'} | Period: ${data.periodMeta.month} FY ${data.periodMeta.finYear}`]).font = { bold: true, size: 12 };
  s3b.addRow(['3.1 Details of Outward Supplies & Inward Supplies Liable to Reverse Charge']).font = { bold: true };
  headerStyle(s3b.addRow(['Table', 'Nature of Supplies', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Cess']));
  for (const r of data.gstr3b.table31) {
    s3b.addRow([r.code, sanitizeSpreadsheetCell(r.nature), r.taxable, r.igst, r.cgst, r.sgst, r.cess]);
  }
  s3b.addRow([]);
  s3b.addRow([`4. Eligible ITC (${data.gstr3b.table4.modeLabel})`]).font = { bold: true };
  headerStyle(s3b.addRow(['Section', 'Details', 'IGST', 'CGST', 'SGST', 'Cess']));
  for (const r of [...data.gstr3b.table4.A, ...data.gstr3b.table4.B, data.gstr3b.table4.C, ...data.gstr3b.table4.D]) {
    s3b.addRow([r.code, sanitizeSpreadsheetCell(r.label), r.igst, r.cgst, r.sgst, r.cess || 0]);
  }
  s3b.addRow([]);
  s3b.addRow(['6.1 Payment of Tax (Rule 88A Official Set-Off)']).font = { bold: true };
  headerStyle(s3b.addRow(['Tax Head', 'Tax Payable', 'Paid via IGST ITC', 'Paid via CGST ITC', 'Paid via SGST ITC', 'Paid in Cash']));
  const oth = data.gstr3b.table61.outputRows.otherThanRcm;
  for (const [label, row] of [['IGST (Regular)', oth.igst], ['CGST (Regular)', oth.cgst], ['SGST (Regular)', oth.sgst]]) {
    s3b.addRow([label, row.payable, row.paidThroughIgstItc, row.paidThroughCgstItc, row.paidThroughSgstItc, row.taxPaidInCash]);
  }
  const rcm = data.gstr3b.table61.outputRows.rcm;
  for (const [label, row] of [['IGST (Reverse Charge 3.1(d))', rcm.igst], ['CGST (Reverse Charge 3.1(d))', rcm.cgst], ['SGST (Reverse Charge 3.1(d))', rcm.sgst]]) {
    s3b.addRow([label, row.payable, 0, 0, 0, row.taxPaidInCash]);
  }
  s3b.columns.forEach((c, idx) => { c.width = idx === 1 ? 48 : 18; });

  // Sheet 2: GSTR-1 Outward B2B & B2CS
  const s1 = wb.addWorksheet('GSTR-1 Outward');
  headerStyle(s1.addRow(['Table', 'Invoice No', 'Date', 'Customer Name', 'GSTIN', 'POS', 'Rate %', 'Taxable', 'CGST', 'SGST', 'IGST', 'Invoice Value']));
  for (const r of data.gstr1.sections.b2b.rows) {
    s1.addRow(['4A/B B2B', sanitizeSpreadsheetCell(r.invoiceNo), r.invoiceDate, sanitizeSpreadsheetCell(r.customerName), sanitizeSpreadsheetCell(r.customerGstin), sanitizeSpreadsheetCell(r.pos), r.gstRate, r.taxable, r.cgst, r.sgst, r.igst, r.invoiceValue]);
  }
  for (const r of data.gstr1.sections.b2cs.rows) {
    s1.addRow(['7 B2CS', sanitizeSpreadsheetCell(r.invoiceNo), r.invoiceDate, sanitizeSpreadsheetCell(r.customerName), sanitizeSpreadsheetCell(r.customerGstin), sanitizeSpreadsheetCell(r.pos), r.gstRate, r.taxable, r.cgst, r.sgst, r.igst, r.invoiceValue]);
  }
  s1.columns.forEach((c) => { c.width = 18; });

  // Sheet 3: GSTR-1 HSN Summary
  const shsn = wb.addWorksheet('GSTR-1 HSN Summary');
  headerStyle(shsn.addRow(['HSN Code', 'Description', 'UQC', 'Rate %', 'Total Qty', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Total Value']));
  for (const h of data.gstr1.hsnSummary) {
    shsn.addRow([sanitizeSpreadsheetCell(h.hsnCode), sanitizeSpreadsheetCell(h.description), h.uqc, h.rate, h.qty, h.taxable, h.igst, h.cgst, h.sgst, h.totalValue]);
  }
  shsn.columns.forEach((c) => { c.width = 18; });

  // Sheet 4: Purchase Register vs GSTR-2B Reconciliation
  const s2b = wb.addWorksheet('GSTR-2B Reconciliation');
  headerStyle(s2b.addRow([
    'Status', 'Invoice No', 'Date', 'Supplier', 'Books GSTIN', '2B GSTIN',
    'Books Taxable', 'Books GST', '2B GST', 'Difference', 'ITC Eligible 3B?', 'Investigation Finding',
  ]));
  for (const r of data.gstr2bRecon.rows) {
    s2b.addRow([
      r.reconStatus, sanitizeSpreadsheetCell(r.invoiceNo), r.invoiceDate, sanitizeSpreadsheetCell(r.partyName),
      sanitizeSpreadsheetCell(r.supplierGstin), sanitizeSpreadsheetCell(r.portalGstin),
      r.booksTaxable, r.booksTotalGst, r.gstr2bTotalGst, r.gstDifference,
      r.itcEligibleIn3B ? 'Yes' : 'No / Hold', sanitizeSpreadsheetCell(r.investigationReasons.join('; ')),
    ]);
  }
  s2b.columns.forEach((c, idx) => { c.width = idx === 11 ? 45 : 18; });

  // Sheet 5: Electronic Ledgers & Accounting Journals
  const sled = wb.addWorksheet('Electronic Ledgers & JVs');
  sled.addRow(['Electronic Credit Ledger (PMT-02)']).font = { bold: true };
  headerStyle(sled.addRow(['Stage', 'Reference', 'Description', 'IGST', 'CGST', 'SGST', 'Total']));
  for (const e of data.electronicLedgers.creditLedger.entries) {
    sled.addRow([e.date, e.refNo, sanitizeSpreadsheetCell(e.description), e.igst, e.cgst, e.sgst, e.total]);
  }
  sled.addRow([]);
  sled.addRow([`Summary Accounting Journal Entries (${data.journalBook.inventoryAccountingMode} Inventory Policy)`]).font = { bold: true };
  headerStyle(sled.addRow(['Voucher Group', 'Account', 'Debit (₹)', 'Credit (₹)']));
  for (const jv of data.journalBook.summaryEntries) {
    for (const l of jv.lines) {
      sled.addRow([sanitizeSpreadsheetCell(jv.title), sanitizeSpreadsheetCell(l.account), l.debit || 0, l.credit || 0]);
    }
  }
  sled.columns.forEach((c, idx) => { c.width = idx <= 1 ? 34 : 18; });

  // Sheet 6: Partial & Installment Payment + Rule 37 Tracker
  const sinst = wb.addWorksheet('Installments & Rule 37');
  headerStyle(sinst.addRow([
    'Side', 'Invoice / Voucher', 'Date', 'Party Name', 'GSTIN',
    'Invoice Total', 'Paid Till Date', 'Balance Due', 'Paid %',
    'Status', 'Installments Count', 'Total GST', 'Days Aged', 'Rule 37 Status',
  ]));
  for (const r of data.installmentTracker?.rows || []) {
    sinst.addRow([
      r.categoryGroup, sanitizeSpreadsheetCell(r.invoiceNo || r.voucherNo), r.date,
      sanitizeSpreadsheetCell(r.partyName), sanitizeSpreadsheetCell(r.partyGstin),
      r.invoiceTotal, r.paidAmount, r.balanceDue, `${r.paidPercent}%`,
      r.paymentStatus, r.installmentCount, r.totalGst, r.daysSinceInvoice, r.rule37Risk,
    ]);
  }
  sinst.columns.forEach((c) => { c.width = 18; });

  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, data };
}

module.exports = {
  FY_MONTHS,
  normalizeFinYearParam,
  normalizeMonthParam,
  validateGstinChecksum,
  computeRule88AOffset,
  buildGstr1Return,
  buildGstr2bAndPurchaseRecon,
  buildGstr3bReturn,
  buildElectronicLedgers,
  buildAccountingJournalBook,
  buildInstallmentPaymentTracker,
  buildStatutoryFilingGuide,
  computePeriodDueDatesAndPenalties,
  getCompleteGstComplianceOverview,
  buildComplianceExcelWorkbook,
};
