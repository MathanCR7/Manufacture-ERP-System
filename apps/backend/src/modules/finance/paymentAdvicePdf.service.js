const PDFDocument = require('pdfkit');
const nodemailer = require('nodemailer');
const prisma = require('../../database/prisma');
const { numberToIndianWords } = require('../../utils/gstEngine');
const { logCommunication } = require('../../utils/communication');
const { isValidEmailNoSpaces, sanitizeEmailValue } = require('../../utils/emailSanitize');

function fmtInr(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 'Rs. 0.00';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  return `${sign}Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs)}`;
}

function fmtDate(val) {
  if (!val) return '-';
  const s = String(val).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${m[3]}-${months[parseInt(m[2], 10) - 1] || m[2]}-${m[1]}`;
}

function accentForAdvice(advice) {
  const title = String(advice.adviceTitle || '').toUpperCase();
  if (title.includes('RECEIPT')) return '#087A55'; // Emerald
  if (title.includes('REFUND')) return '#B4232F';  // Rose
  if (title.includes('ADJUSTMENT')) return '#6D28D9'; // Violet
  return '#3646C9'; // Indigo/Sapphire
}

/**
 * Loads Company Profile from Prisma `companyDetails` + falls back to live
 * `bank_statement_accounts` when company bank fields are blank.
 */
async function loadCompanyProfile(db = prisma, adviceBankAccountId = null) {
  let profile = {
    companyName: 'MANUFACTURING ERP',
    companyAddress: '',
    companyGstin: '',
    companyPan: '',
    companyMobile: '',
    email: process.env.SMTP_EMAIL || '',
    bankName: '',
    bankAccountNo: '',
    bankIfsc: '',
    bankBranch: '',
  };

  try {
    const co = await db.companyDetails?.findFirst?.();
    if (co) {
      profile = {
        companyName: co.companyName || 'MANUFACTURING ERP',
        companyAddress: co.companyAddress || '',
        companyGstin: co.companyGstin || '',
        companyPan: co.companyPan || '',
        companyMobile: co.companyMobile || '',
        email: co.email || process.env.SMTP_EMAIL || '',
        bankName: co.bankName || '',
        bankAccountNo: co.bankAccountNo || '',
        bankIfsc: co.bankIfsc || '',
        bankBranch: co.bankBranch || '',
      };
    }
  } catch (_) {}

  if ((!profile.bankName || !profile.bankAccountNo) && typeof db.$queryRawUnsafe === 'function') {
    try {
      let liveBank = null;
      if (adviceBankAccountId) {
        const matched = await db.$queryRawUnsafe(`
          SELECT account_name, bank_name, account_number, ifsc_code, branch_name
          FROM bank_statement_accounts
          WHERE (legacy_bank_account_id = $1::bigint OR id = $1::bigint)
            AND COALESCE(is_deleted, false) = false
          LIMIT 1;
        `, Number(adviceBankAccountId)).catch(() => []);
        if (matched?.[0]) liveBank = matched[0];
      }
      if (!liveBank) {
        const firstActive = await db.$queryRawUnsafe(`
          SELECT account_name, bank_name, account_number, ifsc_code, branch_name
          FROM bank_statement_accounts
          WHERE COALESCE(is_deleted, false) = false AND COALESCE(is_active, true) = true
          ORDER BY COALESCE(is_default, false) DESC, id ASC
          LIMIT 1;
        `).catch(() => []);
        if (firstActive?.[0]) liveBank = firstActive[0];
      }
      if (liveBank) {
        profile.bankName = profile.bankName || liveBank.bank_name || liveBank.account_name || '';
        profile.bankAccountNo = profile.bankAccountNo || liveBank.account_number || '';
        profile.bankIfsc = profile.bankIfsc || liveBank.ifsc_code || '';
        profile.bankBranch = profile.bankBranch || liveBank.branch_name || '';
      }
    } catch (_) {}
  }

  return profile;
}

/**
 * Generates an executive, print-ready A4 PDF Buffer for a Payment / Receipt / Refund / Adjustment Advice.
 */
async function generatePaymentAdvicePdfBuffer(advice, { copyType = 'ORIGINAL' } = {}) {
  const company = await loadCompanyProfile(prisma, advice?.bankAccountId);
  const accent = accentForAdvice(advice);
  const isDuplicate = String(copyType || '').toUpperCase() === 'DUPLICATE';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 32, size: 'A4' });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err) => reject(err));

    const pageW = doc.page.width;   // 595.28pt
    const pageH = doc.page.height;  // 841.89pt
    const margin = 32;
    const usableW = pageW - margin * 2; // 531.28pt

    // 1. Dark Navy Executive Banner + Colored Bottom Accent Rule
    doc.fillColor('#111A36').rect(0, 0, pageW, 74).fill();
    doc.fillColor(accent).rect(0, 74, pageW, 4).fill();

    // Left: Company Identity
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text(company.companyName.toUpperCase(), margin, 14, { width: 315 });
    doc.fillColor('#CBD5E1').font('Helvetica').fontSize(7.5);
    if (company.companyAddress) {
      doc.text(company.companyAddress.replace(/\r?\n/g, ', '), margin, 32, { width: 315, ellipsis: true });
    }
    const taxMeta = [
      company.companyGstin ? `GSTIN: ${company.companyGstin}` : '',
      company.companyPan ? `PAN: ${company.companyPan}` : '',
      company.companyMobile ? `Ph: ${company.companyMobile}` : '',
    ].filter(Boolean).join('  |  ');
    if (taxMeta) {
      doc.text(taxMeta, margin, 46, { width: 315 });
    }
    if (company.email) {
      doc.fillColor('#93C5FD').text(`Email: ${company.email}`, margin, 57, { width: 315 });
    }

    // Right: Document Title + Copy Badge
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(
      String(advice.adviceTitle || 'PAYMENT ADVICE').toUpperCase(),
      pageW - margin - 210,
      15,
      { width: 210, align: 'right' }
    );

    const copyLabel = isDuplicate ? 'DUPLICATE COPY' : 'ORIGINAL FOR RECIPIENT';
    const badgeW = isDuplicate ? 105 : 132;
    const badgeX = pageW - margin - badgeW;
    doc.fillColor(isDuplicate ? '#FEF3C7' : '#D1FAE5').roundedRect(badgeX, 37, badgeW, 15, 3).fill();
    doc.fillColor(isDuplicate ? '#92400E' : '#065F46').font('Helvetica-Bold').fontSize(7.2).text(copyLabel, badgeX, 41.2, {
      width: badgeW,
      align: 'center',
    });

    doc.fillColor('#E2E8F0').font('Helvetica').fontSize(7.5).text(
      `9-Digit Advice No: ${advice.adviceNo}   |   FY ${advice.financialYear}`,
      pageW - margin - 230,
      57,
      { width: 230, align: 'right' }
    );

    let y = 90;

    // 2. Dual Info Grid: Party Details (Left) & Remittance Metadata (Right)
    const boxH = 104;
    const leftW = 262;
    const rightW = usableW - leftW - 10;
    const rightX = margin + leftW + 10;

    // Left Box: Supplier / Customer
    doc.fillColor('#F8FAFC').strokeColor('#CBD5E1').lineWidth(0.8).roundedRect(margin, y, leftW, boxH, 6).fillAndStroke();
    doc.fillColor(accent).rect(margin, y, 4, boxH).fill();

    const partyHeader = advice.partyType === 'CUSTOMER' ? 'CUSTOMER / PAYER DETAILS' : 'BENEFICIARY / SUPPLIER DETAILS';
    doc.fillColor(accent).font('Helvetica-Bold').fontSize(7.2).text(partyHeader, margin + 12, y + 8);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(10).text(advice.partyName || '-', margin + 12, y + 19, {
      width: leftW - 20,
      ellipsis: true,
    });

    doc.fillColor('#475569').font('Helvetica').fontSize(7.5);
    if (advice.partyAddress) {
      doc.text(String(advice.partyAddress).replace(/\r?\n/g, ', '), margin + 12, y + 34, { width: leftW - 20, height: 22, ellipsis: true });
    }
    doc.text(`GSTIN: ${advice.partyGstin || 'Unregistered'}   |   PAN: ${advice.partyPan || '-'}`, margin + 12, y + 60, { width: leftW - 20 });
    doc.text(`Phone: ${advice.partyPhone || 'N/A'}`, margin + 12, y + 72, { width: leftW - 20 });
    doc.fillColor('#1D4ED8').text(`Email: ${advice.partyEmail || 'N/A'}`, margin + 12, y + 84, { width: leftW - 20, ellipsis: true });

    // Right Box: Advice & Remittance Metadata
    doc.fillColor('#F8FAFC').strokeColor('#CBD5E1').lineWidth(0.8).roundedRect(rightX, y, rightW, boxH, 6).fillAndStroke();
    const metaFields = [
      ['ADVICE NO (9-DIGIT)', advice.adviceNo, 'ADVICE DATE', fmtDate(advice.adviceDate)],
      ['VOUCHER NO', `${advice.voucherNo} (${advice.seriesCode})`, 'PAYMENT MODE', advice.paymentMode || 'NEFT'],
      ['UTR / REF / CHQ', advice.referenceNo || 'N/A', 'STATUS', advice.status || 'ISSUED'],
      ['BANK ACCOUNT', advice.bankAccountName || 'Bank / Cash A/c', 'PURPOSE', String(advice.purpose || '').replace(/_/g, ' ')],
    ];
    let my = y + 9;
    metaFields.forEach(([l1, v1, l2, v2]) => {
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(6.5);
      doc.text(l1, rightX + 10, my, { width: 120 });
      doc.text(l2, rightX + 138, my, { width: 115 });
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(7.8);
      doc.text(String(v1 || '-'), rightX + 10, my + 8, { width: 122, ellipsis: true });
      doc.font('Helvetica').text(String(v2 || '-'), rightX + 138, my + 8, { width: 115, ellipsis: true });
      my += 23.5;
    });

    y += boxH + 10;

    // 3. Double-Entry Accounting Impact Strip (Concept Guide Section 2)
    doc.fillColor('#EEF2FF').strokeColor('#C7D2FE').lineWidth(0.7).roundedRect(margin, y, usableW, 28, 5).fillAndStroke();
    doc.fillColor('#3730A3').font('Helvetica-Bold').fontSize(7.2).text('ACCOUNTING VOUCHER ENTRY (DOUBLE-ENTRY)', margin + 10, y + 5);
    doc.fillColor('#1E293B').font('Helvetica').fontSize(7.6).text(
      `Dr: ${advice.debitAccount}    |    Cr: ${advice.creditAccount}    |    Net: ${fmtInr(advice.netAmount)}`,
      margin + 10,
      y + 15,
      { width: usableW - 20, ellipsis: true }
    );

    y += 38;

    // 4. Document Allocation / Remittance Breakdown Table
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8.5).text(
      'DOCUMENT / BILL SETTLEMENT SCHEDULE',
      margin,
      y
    );
    y += 13;

    const cols = [
      { label: '#', x: margin, w: 22, align: 'center' },
      { label: 'DOCUMENT NO', x: margin + 22, w: 92, align: 'left' },
      { label: 'TYPE / REF', x: margin + 114, w: 72, align: 'left' },
      { label: 'DATE', x: margin + 186, w: 60, align: 'left' },
      { label: 'PARTICULARS', x: margin + 246, w: 125, align: 'left' },
      { label: 'DOC AMT', x: margin + 371, w: 76, align: 'right' },
      { label: 'SETTLED / ADJ', x: margin + 447, w: 84, align: 'right' },
    ];

    const drawTableHeader = (topY) => {
      doc.fillColor('#111A36').rect(margin, topY, usableW, 20).fill();
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(6.8);
      cols.forEach((c) => {
        doc.text(c.label, c.x + 3, topY + 6.5, { width: c.w - 6, align: c.align });
      });
    };

    drawTableHeader(y);
    y += 20;

    const allocRows = Array.isArray(advice.allocations) && advice.allocations.length > 0
      ? advice.allocations
      : [{
          docNo: advice.purpose === 'ADVANCE' ? 'ADVANCE' : (advice.purpose === 'ON_ACCOUNT' ? 'ON-ACCOUNT' : (advice.referenceNo || 'SETTLEMENT')),
          docType: advice.purpose,
          docDate: advice.adviceDate,
          details: advice.narration || 'Direct settlement / advance',
          docAmount: advice.grossAmount,
          allocatedAmount: advice.netAmount,
          isDeduction: false,
        }];

    const billAdjustedTotal = (Array.isArray(advice.allocations) ? advice.allocations : []).reduce((s, r) => {
      if (r.isDeduction) return s;
      if (['ON_ACCOUNT', 'ADVANCE_DEPOSIT', 'EXCESS_ADVANCE'].includes(String(r.docType || '').toUpperCase())) return s;
      return s + Number(r.allocatedAmount || 0);
    }, 0);

    allocRows.forEach((row, idx) => {
      if (y > pageH - 180) {
        doc.addPage();
        y = 36;
        drawTableHeader(y);
        y += 20;
      }

      const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      const rowH = 20;
      doc.fillColor(bg).rect(margin, y, usableW, rowH).fill();
      doc.strokeColor('#E2E8F0').lineWidth(0.5).moveTo(margin, y + rowH).lineTo(margin + usableW, y + rowH).stroke();

      const isDed = Boolean(row.isDeduction);
      const settledTxt = isDed ? `(${fmtInr(row.allocatedAmount)})` : fmtInr(row.allocatedAmount);
      const docAmtTxt = Number(row.docAmount || 0) > 0 ? fmtInr(row.docAmount) : '-';

      doc.fillColor('#334155').font('Helvetica').fontSize(7.4);
      doc.text(String(idx + 1), cols[0].x + 2, y + 6, { width: cols[0].w - 4, align: 'center' });
      doc.font('Helvetica-Bold').fillColor('#0F172A').text(String(row.docNo || '-'), cols[1].x + 3, y + 6, { width: cols[1].w - 6, ellipsis: true });
      doc.font('Helvetica').fillColor('#475569').text(String(row.docType || '-').replace(/_/g, ' '), cols[2].x + 3, y + 6, { width: cols[2].w - 6, ellipsis: true });
      doc.text(row.docDate ? fmtDate(row.docDate) : '-', cols[3].x + 3, y + 6, { width: cols[3].w - 6 });
      doc.text(String(row.details || '-'), cols[4].x + 3, y + 6, { width: cols[4].w - 6, ellipsis: true });
      doc.text(docAmtTxt, cols[5].x + 3, y + 6, { width: cols[5].w - 6, align: 'right' });
      doc.font('Helvetica-Bold').fillColor(isDed ? '#B4232F' : '#087A55').text(settledTxt, cols[6].x + 3, y + 6, { width: cols[6].w - 8, align: 'right' });

      y += rowH;
    });

    y += 12;
    if (y > pageH - 180) {
      doc.addPage();
      y = 36;
    }

    // 5. Left: Amount in Words + Narration + Advance Balance | Right: Clear Reconciled Totals Box
    const isReceipt = String(advice.direction || '').toUpperCase() === 'MONEY_IN';
    const isAdjustment = String(advice.direction || '').toUpperCase() === 'NO_CASH';
    const amtLabel = isAdjustment ? 'Adjustment Value' : (isReceipt ? 'Receipt Amount' : 'Payment Amount');
    const netBannerLabel = isAdjustment ? 'NET ADJUSTMENT' : (isReceipt ? 'NET RECEIPT' : 'NET PAYMENT');

    const sumLines = [
      [amtLabel, fmtInr(advice.netAmount), '#1E293B'],
      ['Bill / Invoice Adjusted', fmtInr(billAdjustedTotal), '#087A55'],
    ];

    if (Number(advice.advanceAdjusted || 0) > 0) {
      sumLines.push(['Less: Prior Adv. Adjusted', `(${fmtInr(advice.advanceAdjusted)})`, '#B4232F']);
    }
    if (Number(advice.tdsAmount || 0) > 0) {
      sumLines.push(['Less: TDS Deducted', `(${fmtInr(advice.tdsAmount)})`, '#8A5300']);
    }

    sumLines.push([
      'Advance Created',
      fmtInr(advice.unallocatedAdvance || 0),
      Number(advice.unallocatedAdvance || 0) > 0 ? '#3646C9' : '#64748B',
    ]);

    // Only show GST split in Totals Box when ADVANCE voucher explicitly records a reconciled GST-inclusive split
    const taxMatchesNet = advice.purpose === 'ADVANCE'
      && Number(advice.gstAmount || 0) > 0
      && Math.abs(Number(advice.taxableAmount || 0) + Number(advice.gstAmount || 0) - Number(advice.netAmount || 0)) <= 0.05;
    if (taxMatchesNet) {
      sumLines.push(['Adv. Taxable Base', fmtInr(advice.taxableAmount), '#475569']);
      sumLines.push([`Adv. GST (${Number(advice.gstRate || 0)}%)`, fmtInr(advice.gstAmount), '#3646C9']);
    }

    const hasInvoiceRefTax = advice.purpose === 'AGAINST_BILL' && Number(advice.gstAmount || 0) > 0;
    const summaryCardH = Math.max(hasInvoiceRefTax ? 104 : 96, sumLines.length * 14.5 + 38);
    if (y + summaryCardH > pageH - 120) {
      doc.addPage();
      y = 36;
    }

    const sumW = 215;
    const notesW = usableW - sumW - 12;
    const sumX = margin + notesW + 12;

    const wordsText = numberToIndianWords(Number(advice.netAmount || 0));
    doc.fillColor('#F8FAFC').strokeColor('#CBD5E1').lineWidth(0.7).roundedRect(margin, y, notesW, summaryCardH, 6).fillAndStroke();
    doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.8).text('AMOUNT IN WORDS', margin + 10, y + 8);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text(wordsText, margin + 10, y + 18, { width: notesW - 20, height: 22 });

    doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.8).text('NARRATION & REMARKS', margin + 10, y + 43);
    const extraRef = advice.customerRefAdviceNo ? ` (Cust Ref: ${advice.customerRefAdviceNo})` : '';
    doc.fillColor('#334155').font('Helvetica').fontSize(7.4).text(`${advice.narration || '-'}${extraRef}`, margin + 10, y + 53, {
      width: notesW - 20,
      height: hasInvoiceRefTax ? 18 : 26,
      ellipsis: true,
    });

    if (hasInvoiceRefTax) {
      const invRefY = Number(advice.partyTotalOpenAdvance || 0) > 0 ? (y + summaryCardH - 28) : (y + summaryCardH - 16);
      doc.fillColor('#475569').font('Helvetica').fontSize(6.9).text(
        `Invoice Ref Tax (from Bills): Taxable ${fmtInr(advice.taxableAmount || 0)} + GST ${fmtInr(advice.gstAmount || 0)}`,
        margin + 10,
        invRefY,
        { width: notesW - 20 }
      );
    }

    if (Number(advice.partyTotalOpenAdvance || 0) > 0) {
      doc.fillColor(accent).font('Helvetica-Bold').fontSize(7.2).text(
        `Open Unadjusted Advance Balance with Party: ${fmtInr(advice.partyTotalOpenAdvance)}`,
        margin + 10,
        y + summaryCardH - 15,
        { width: notesW - 20 }
      );
    }

    // Totals Card
    doc.fillColor('#FFFFFF').strokeColor('#CBD5E1').lineWidth(0.8).roundedRect(sumX, y, sumW, summaryCardH, 6).fillAndStroke();
    let sy = y + 9;
    sumLines.forEach(([lbl, val, color]) => {
      doc.fillColor('#64748B').font('Helvetica').fontSize(7.4).text(lbl, sumX + 10, sy, { width: 112 });
      doc.fillColor(color).font('Helvetica-Bold').fontSize(7.9).text(val, sumX + 122, sy, { width: 83, align: 'right' });
      sy += 14.5;
    });

    const netBarY = y + summaryCardH - 27;
    doc.fillColor(accent).roundedRect(sumX + 6, netBarY, sumW - 12, 21, 4).fill();
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.2).text(netBannerLabel, sumX + 12, netBarY + 6.5, { width: 95 });
    doc.fontSize(9.5).text(fmtInr(advice.netAmount), sumX + 105, netBarY + 5.5, { width: 98, align: 'right' });

    y += summaryCardH + 12;

    // 6. Bank Details & Signature Footer
    if (company.bankName || company.bankAccountNo) {
      doc.fillColor('#F1F5F9').roundedRect(margin, y, usableW, 30, 5).fill();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(7).text('COMPANY BANK ACCOUNT DETAILS', margin + 10, y + 5);
      doc.font('Helvetica').fontSize(7.4).text(
        `Bank: ${company.bankName || '-'}   |   A/c No: ${company.bankAccountNo || '-'}   |   IFSC: ${company.bankIfsc || '-'}   |   Branch: ${company.bankBranch || '-'}`,
        margin + 10,
        y + 16,
        { width: usableW - 20 }
      );
      y += 40;
    }

    doc.strokeColor('#CBD5E1').lineWidth(0.5).moveTo(margin, pageH - 64).lineTo(pageW - margin, pageH - 64).stroke();
    doc.fillColor('#64748B').font('Helvetica').fontSize(7).text(
      `This is a system-generated ${String(advice.adviceTitle || 'Payment Advice').toLowerCase()}. Please verify allocations and report discrepancies within 7 days.`,
      margin,
      pageH - 54,
      { width: 320 }
    );
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(8).text(
      `For ${company.companyName}`,
      pageW - margin - 190,
      pageH - 54,
      { width: 190, align: 'right' }
    );
    doc.fillColor('#64748B').font('Helvetica').fontSize(7).text(
      'Authorized Signatory / Accounts Department',
      pageW - margin - 190,
      pageH - 38,
      { width: 190, align: 'right' }
    );

    doc.end();
  });
}

/**
 * Generates HTML + attaches Executive Payment Advice PDF Buffer and emails Supplier / Customer.
 */
async function sendPaymentAdviceEmail({
  advice,
  toEmail,
  ccEmails = '',
  subject,
  customMessage = '',
  copyType = 'ORIGINAL',
  user = {},
}) {
  const company = await loadCompanyProfile(prisma, advice?.bankAccountId);
  const recipient = sanitizeEmailValue(toEmail || advice.partyEmail || '');
  if (!isValidEmailNoSpaces(recipient)) {
    throw new Error(`Valid recipient email address is required for ${advice.partyName}. Update email in Supplier/Customer master or enter below.`);
  }

  const smtpUser = process.env.SMTP_EMAIL;
  const smtpPass = process.env.SMTP_PASSWORD;
  if (!smtpUser || !smtpPass) {
    throw new Error('SMTP email credentials (SMTP_EMAIL / SMTP_PASSWORD) are not configured on the backend server.');
  }

  const pdfBuffer = await generatePaymentAdvicePdfBuffer(advice, { copyType });
  const emailSubject = subject || `${advice.adviceTitle} #${advice.adviceNo} (${fmtInr(advice.netAmount)}) — ${company.companyName}`;
  const accent = accentForAdvice(advice);

  const allocRowsHtml = (advice.allocations || []).map((r, i) => `
    <tr style="border-bottom:1px solid #e2e8f0;background:${i % 2 === 1 ? '#f8fafc' : '#ffffff'};font-size:13px;">
      <td style="padding:9px 10px;font-family:monospace;font-weight:700;color:#0f172a;">${r.docNo}</td>
      <td style="padding:9px 10px;color:#475569;">${String(r.docType || '').replace(/_/g, ' ')}</td>
      <td style="padding:9px 10px;color:#64748b;">${r.details || '-'}</td>
      <td style="padding:9px 10px;text-align:right;font-family:monospace;font-weight:700;color:${r.isDeduction ? '#b4232f' : '#087a55'};">
        ${r.isDeduction ? `(${fmtInr(r.allocatedAmount)})` : fmtInr(r.allocatedAmount)}
      </td>
    </tr>
  `).join('');

  const html = `<!DOCTYPE html>
  <html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:'Segoe UI',Arial,sans-serif;">
    <table width="100%" cellspacing="0" cellpadding="0" style="max-width:650px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #cbd5e1;">
      <tr><td style="background:#111a36;padding:26px 28px;border-bottom:4px solid ${accent};color:#ffffff;">
        <div style="font-size:11px;letter-spacing:1.2px;font-weight:700;color:#93c5fd;text-transform:uppercase;">${company.companyName}</div>
        <h1 style="margin:6px 0 4px 0;font-size:22px;color:#ffffff;">${advice.adviceTitle}</h1>
        <div style="font-size:13px;color:#cbd5e1;font-family:monospace;">
          Advice No: <strong style="color:#ffffff;">${advice.adviceNo}</strong> &bull;
          Voucher: <strong style="color:#ffffff;">${advice.voucherNo}</strong> &bull;
          Date: ${fmtDate(advice.adviceDate)}
        </div>
      </td></tr>
      <tr><td style="padding:26px 28px;color:#1e293b;font-size:14px;line-height:1.6;">
        <p style="margin-top:0;">Dear <strong>${advice.partyName}</strong>,</p>
        <p>${customMessage || `Please find attached our official <strong>${advice.adviceTitle}</strong> (#${advice.adviceNo}) with full remittance &amp; document allocation details.`}</p>
        <table width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:14px 16px;margin:18px 0;font-size:13px;">
          <tr>
            <td width="50%" style="padding:4px 0;"><strong>Amount:</strong> <span style="font-family:monospace;font-size:15px;font-weight:800;color:${accent};">${fmtInr(advice.netAmount)}</span></td>
            <td width="50%" style="padding:4px 0;"><strong>Mode / Ref:</strong> ${advice.paymentMode} / ${advice.referenceNo || 'N/A'}</td>
          </tr>
          <tr>
            <td width="50%" style="padding:4px 0;"><strong>Purpose:</strong> ${String(advice.purpose || '').replace(/_/g, ' ')}</td>
            <td width="50%" style="padding:4px 0;"><strong>Bank:</strong> ${advice.bankAccountName || '-'}</td>
          </tr>
        </table>
        ${allocRowsHtml ? `
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e2e8f0;margin-bottom:18px;">
          <thead><tr style="background:#111a36;color:#ffffff;font-size:11px;text-transform:uppercase;">
            <th style="padding:9px 10px;text-align:left;">Document</th>
            <th style="padding:9px 10px;text-align:left;">Type</th>
            <th style="padding:9px 10px;text-align:left;">Details</th>
            <th style="padding:9px 10px;text-align:right;">Settled</th>
          </tr></thead>
          <tbody>${allocRowsHtml}</tbody>
        </table>` : ''}
        <p style="font-size:12.5px;color:#475569;margin-bottom:0;">Narration: ${advice.narration || '-'}</p>
      </td></tr>
      <tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 28px;text-align:center;font-size:12px;color:#64748b;">
        <strong>${company.companyName}</strong><br/>${company.companyAddress || ''} ${company.companyGstin ? `| GSTIN: ${company.companyGstin}` : ''}
      </td></tr>
    </table>
  </body></html>`;

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: smtpUser, pass: smtpPass },
  });

  const safeSlug = String(advice.partyName || 'Party').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24);
  const filename = `${advice.seriesCode}_${advice.adviceNo}_${safeSlug}.pdf`;

  try {
    await transporter.sendMail({
      from: `"${company.companyName}" <${smtpUser}>`,
      to: recipient,
      ...(ccEmails && String(ccEmails).trim() ? { cc: String(ccEmails).trim() } : {}),
      subject: emailSubject,
      text: `${advice.adviceTitle} #${advice.adviceNo} | Party: ${advice.partyName} | Net Amount: ${fmtInr(advice.netAmount)} | Mode: ${advice.paymentMode} Ref: ${advice.referenceNo || '-'}`,
      html,
      attachments: [{ filename, content: pdfBuffer }],
    });

    await logCommunication({
      documentType: 'PAYMENT_ADVICE',
      documentNo: advice.adviceNo,
      recipient,
      channel: 'EMAIL',
      status: 'SENT',
      subject: emailSubject,
      content: `Sent ${advice.adviceTitle} #${advice.adviceNo} (${fmtInr(advice.netAmount)}) to ${recipient}. By: ${user?.name || user?.id || 'SYSTEM'}`,
    });

    const nextStatus = advice.status === 'ACKNOWLEDGED' ? 'ACKNOWLEDGED' : 'SENT';
    const updated = await prisma.paymentAdvice.update({
      where: { id: advice.id },
      data: {
        sentVia: 'EMAIL',
        sentStatus: 'SENT',
        lastEmailTo: recipient,
        lastSentAt: new Date(),
        status: nextStatus,
      },
      include: { allocations: { orderBy: { sortOrder: 'asc' } }, advances: true },
    });

    return { sent: true, recipient, filename, advice: updated };
  } catch (err) {
    await logCommunication({
      documentType: 'PAYMENT_ADVICE',
      documentNo: advice.adviceNo,
      recipient,
      channel: 'EMAIL',
      status: 'FAILED',
      subject: emailSubject,
      content: err.message,
      errorMessage: err.message,
    });

    await prisma.paymentAdvice.update({
      where: { id: advice.id },
      data: { sentStatus: 'FAILED', lastEmailTo: recipient },
    });

    throw new Error(`Email delivery failed for ${recipient}: ${err.message}`);
  }
}

module.exports = {
  generatePaymentAdvicePdfBuffer,
  sendPaymentAdviceEmail,
};
