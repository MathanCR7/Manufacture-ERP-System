const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const { BASE_UPLOADS_DIR } = require('../../utils/paymentFileStorage');

const PAYMENT_INVOICES_DIR = path.resolve(path.join(BASE_UPLOADS_DIR, 'payment-invoices'));

const INTERNAL_DOC_REF_RE = /\b(?:SO|INV|QT|PO|CO|SMP|PL)[-\s_#]*\d{4,}\b/gi;

function ensurePaymentInvoicesDir(subdir = '') {
  const safeSub = String(subdir || '').replace(/[^0-9a-zA-Z_-]/g, '');
  const target = safeSub ? path.join(PAYMENT_INVOICES_DIR, safeSub) : PAYMENT_INVOICES_DIR;
  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }
  return target;
}

function sanitizeFileSegment(val, fallback = 'DOC') {
  const cleaned = String(val || fallback)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

function scrubInternalRefs(text) {
  if (!text) return '';
  return String(text).replace(INTERNAL_DOC_REF_RE, '').replace(/\s{2,}/g, ' ').trim();
}

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function getYearMonthIST(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit'
    }).formatToParts(valid);
    const y = parts.find((p) => p.type === 'year')?.value || String(valid.getUTCFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(valid.getUTCMonth() + 1).padStart(2, '0');
    return `${y}${m}`;
  } catch {
    return `${valid.getUTCFullYear()}${String(valid.getUTCMonth() + 1).padStart(2, '0')}`;
  }
}

function formatISTDateTime(dateInput) {
  if (!dateInput) return '—';
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  } catch {
    return d.toISOString();
  }
}

let cachedFontSpec = null;
function resolvePdfFonts() {
  if (cachedFontSpec) return cachedFontSpec;
  const candidates = [
    {
      regular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      bold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
      unicodeRupee: true
    },
    {
      regular: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
      bold: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
      unicodeRupee: false
    },
    {
      regular: 'C:\\Windows\\Fonts\\arial.ttf',
      bold: 'C:\\Windows\\Fonts\\arialbd.ttf',
      unicodeRupee: true
    }
  ];
  for (const c of candidates) {
    if (fs.existsSync(c.regular) && fs.existsSync(c.bold)) {
      cachedFontSpec = c;
      return cachedFontSpec;
    }
  }
  cachedFontSpec = { regular: null, bold: null, unicodeRupee: false };
  return cachedFontSpec;
}

function fmtMoney(val, useUnicodeRupee) {
  const n = Number(val || 0);
  const formatted = n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return useUnicodeRupee ? `₹${formatted}` : `Rs. ${formatted}`;
}

function fmtSignedMoney(val, useUnicodeRupee) {
  const n = Number(val || 0);
  const prefix = n >= 0 ? '+' : '-';
  const abs = Math.abs(n).toFixed(2);
  return useUnicodeRupee ? `${prefix}₹${abs}` : `${prefix}Rs. ${abs}`;
}

/**
 * Strictly ensures any Payment Invoice PDF path resolves inside uploads/payment-invoices/.
 */
function resolveSafePaymentInvoicePath(relativeUrl) {
  if (!relativeUrl || typeof relativeUrl !== 'string') return null;
  const cleaned = decodeURIComponent(relativeUrl.split('?')[0].trim());
  if (!cleaned || cleaned.includes('\0')) return null;

  let sub = '';
  if (cleaned.startsWith('/uploads/payment-invoices/')) {
    sub = cleaned.slice('/uploads/payment-invoices/'.length);
  } else if (cleaned.startsWith('uploads/payment-invoices/')) {
    sub = cleaned.slice('uploads/payment-invoices/'.length);
  } else if (cleaned.startsWith('/api/uploads/payment-invoices/')) {
    sub = cleaned.slice('/api/uploads/payment-invoices/'.length);
  } else {
    return null;
  }

  if (!sub || !sub.toLowerCase().endsWith('.pdf')) return null;
  const resolved = path.resolve(PAYMENT_INVOICES_DIR, sub);
  if (!resolved.startsWith(PAYMENT_INVOICES_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function fetchSellerCompanyInfo(db) {
  const fallback = {
    name: 'VITTA INDUSTRIES (HORECA)',
    address: '',
    gstin: '',
    phone: '',
    email: ''
  };
  if (!db || typeof db.$queryRawUnsafe !== 'function') return fallback;
  try {
    const rows = await db.$queryRawUnsafe(`
      SELECT company_name, address, gstin, phone, email
      FROM company_details
      ORDER BY updated_at DESC, id DESC
      LIMIT 1
    `).catch(() => []);
    const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (!row) return fallback;
    return {
      name: row.company_name || fallback.name,
      address: row.address || '',
      gstin: row.gstin || '',
      phone: row.phone || '',
      email: row.email || ''
    };
  } catch {
    return fallback;
  }
}

function renderPaymentInvoicePdfBuffer({
  order,
  payment = null,
  company = {},
  breakdown = {},
  invoiceNo,
  generatedAt,
  isSandbox = false
}) {
  const fonts = resolvePdfFonts();
  const useRupee = Boolean(fonts.unicodeRupee);
  const fReg = fonts.regular ? 'BodyReg' : 'Helvetica';
  const fBold = fonts.bold ? 'BodyBold' : 'Helvetica-Bold';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 34,
      bufferPages: true,
      info: {
        Title: `Payment Invoice ${invoiceNo}`,
        Author: company.name || 'VITTA INDUSTRIES',
        Subject: `Customer Order ${order.orderNumber} Payment Receipt (PAID)`
      }
    });

    if (fonts.regular && fonts.bold) {
      doc.registerFont('BodyReg', fonts.regular);
      doc.registerFont('BodyBold', fonts.bold);
    }

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const pageW = doc.page.width;
    const margin = 34;
    const contentW = pageW - margin * 2;
    const money = (v) => fmtMoney(v, useRupee);
    const signedMoney = (v) => fmtSignedMoney(v, useRupee);

    // ── Header Banner ───────────────────────────────────────────────────────
    doc.rect(0, 0, pageW, 88).fill('#064635');
    doc.font(fBold).fontSize(17).fillColor('#FFFFFF')
      .text(company.name || 'VITTA INDUSTRIES (HORECA)', margin, 22, { width: contentW - 150 });
    doc.font(fReg).fontSize(8.2).fillColor('#D1FAE5')
      .text(
        [company.address, company.gstin ? `GSTIN: ${company.gstin}` : '', company.phone ? `Ph: ${company.phone}` : '', company.email || '']
          .filter(Boolean)
          .join('  |  '),
        margin,
        45,
        { width: contentW - 150 }
      );
    doc.font(fBold).fontSize(9.5).fillColor('#6EE7B7')
      .text('PAYMENT INVOICE / RECEIPT', margin, 65, { width: contentW - 150 });

    // Top-right PAID (LOCKED) badge
    doc.roundedRect(pageW - margin - 134, 22, 134, 44, 6).fill('#10B981');
    doc.font(fBold).fontSize(11).fillColor('#FFFFFF')
      .text('PAID • LOCKED', pageW - margin - 134, 31, { width: 134, align: 'center' });
    doc.font(fReg).fontSize(7.5).fillColor('#ECFDF5')
      .text(isSandbox ? 'SANDBOX TEST RECEIPT' : 'PERMANENTLY VERIFIED', pageW - margin - 134, 48, { width: 134, align: 'center' });

    let y = 104;

    // ── Meta & Customer Two-Column Cards ────────────────────────────────────
    const halfW = (contentW - 12) / 2;
    const customer = order.customer || {};
    const custName = customer.name || 'Customer';
    const custAddr = scrubInternalRefs(order.billToAddress || order.deliveryAddress || customer.address || '—');

    doc.roundedRect(margin, y, halfW, 92, 6).fillAndStroke('#F8FAFC', '#CBD5E1');
    doc.roundedRect(margin + halfW + 12, y, halfW, 92, 6).fillAndStroke('#F8FAFC', '#CBD5E1');

    doc.font(fBold).fontSize(7.8).fillColor('#475569').text('RECEIPT DETAILS', margin + 10, y + 9);
    const metaRows = [
      ['Payment Invoice #', invoiceNo],
      ['Customer Order ID', order.orderNumber || '—'],
      ['Order Date (IST)', formatISTDateTime(order.createdAt)],
      ['Paid Date (IST)', formatISTDateTime(order.paidAt || payment?.paidAt || generatedAt)],
      ['Receipt Status', 'PAID (Permanently Locked)']
    ];
    let my = y + 23;
    metaRows.forEach(([k, v]) => {
      doc.font(fReg).fontSize(7.6).fillColor('#64748B').text(k, margin + 10, my, { width: 88, lineBreak: false });
      doc.font(fBold).fontSize(7.7).fillColor('#0F172A').text(String(v), margin + 100, my, { width: halfW - 110, lineBreak: false });
      my += 13;
    });

    const rx = margin + halfW + 12;
    doc.font(fBold).fontSize(7.8).fillColor('#475569').text('BILLED TO (CUSTOMER)', rx + 10, y + 9);
    doc.font(fBold).fontSize(9.5).fillColor('#0F172A').text(custName, rx + 10, y + 23, { width: halfW - 20, lineBreak: false });
    const custLines = [
      customer.phone ? `Phone: ${customer.phone}` : null,
      customer.email ? `Email: ${customer.email}` : null,
      customer.gstin ? `GSTIN: ${customer.gstin}` : null,
      custAddr ? `Address: ${custAddr.slice(0, 120)}` : null
    ].filter(Boolean);
    doc.font(fReg).fontSize(7.6).fillColor('#334155').text(custLines.join('\n'), rx + 10, y + 38, {
      width: halfW - 20,
      height: 48,
      lineGap: 2
    });

    y += 104;

    // ── Verified Payment Transaction Strip ──────────────────────────────────
    doc.roundedRect(margin, y, contentW, 56, 6).fillAndStroke('#ECFDF5', '#6EE7B7');
    const payMeta = (order.paymentMeta && typeof order.paymentMeta === 'object') ? order.paymentMeta : {};
    const methodLabel = scrubInternalRefs(
      payment?.methodSummary || payMeta.methodSummary || order.paymentMethod || order.paymentChannel || 'VERIFIED PAYMENT'
    );
    const refVal = scrubInternalRefs(
      payment?.bankReference || payment?.cfPaymentId || payMeta.bankReference || payMeta.cfPaymentId || order.cashfreePaymentId || order.paymentReference || '—'
    );
    const cfOrdId = payment?.cashfreeOrderId || order.cashfreeOrderId || '—';
    const verifiedFlag = payment?.webhookVerified || payMeta.webhookVerified
      ? 'CASHFREE WEBHOOK VERIFIED'
      : (payMeta.verifiedBy === 'CASHFREE_VERIFY' ? 'CASHFREE API VERIFIED' : 'ACCOUNTS VERIFIED');

    const colW = contentW / 4;
    const payStrip = [
      ['PAYMENT METHOD', methodLabel.slice(0, 32)],
      ['PAYMENT REF / UTR', refVal.slice(0, 28)],
      ['GATEWAY ORDER ID', String(cfOrdId).slice(0, 28)],
      ['VERIFICATION', verifiedFlag]
    ];
    payStrip.forEach(([label, val], idx) => {
      const px = margin + idx * colW + 10;
      doc.font(fBold).fontSize(6.8).fillColor('#047857').text(label, px, y + 12, { width: colW - 14, lineBreak: false });
      doc.font(fBold).fontSize(7.8).fillColor('#064E3B').text(val, px, y + 26, { width: colW - 14, ellipsis: true });
    });

    y += 68;

    // ── Itemized Products Table (No internal SO/INV or stock qty!) ──────────
    const cols = [
      { label: '#', w: 24, align: 'center' },
      { label: 'SKU', w: 62, align: 'left' },
      { label: 'PRODUCT', w: 205, align: 'left' },
      { label: 'QTY', w: 56, align: 'right' },
      { label: 'RATE', w: 66, align: 'right' },
      { label: 'GST %', w: 40, align: 'right' },
      { label: 'AMOUNT', w: contentW - 453, align: 'right' }
    ];

    const drawTableHeader = (topY) => {
      doc.rect(margin, topY, contentW, 21).fill('#0F172A');
      let cx = margin;
      cols.forEach((c) => {
        doc.font(fBold).fontSize(7.2).fillColor('#FFFFFF')
          .text(c.label, cx + 4, topY + 6.5, { width: c.w - 8, align: c.align, lineBreak: false });
        cx += c.w;
      });
      return topY + 21;
    };

    y = drawTableHeader(y);

    const items = Array.isArray(order.items) ? order.items : [];
    items.forEach((it, idx) => {
      if (y > doc.page.height - 205) {
        doc.addPage();
        y = margin;
        y = drawTableHeader(y);
      }
      const rowH = 20;
      if (idx % 2 === 1) {
        doc.rect(margin, y, contentW, rowH).fill('#F8FAFC');
      }
      doc.moveTo(margin, y + rowH).lineTo(margin + contentW, y + rowH).lineWidth(0.4).stroke('#E2E8F0');

      const vals = [
        String(idx + 1),
        String(it.productCode || '—').slice(0, 14),
        scrubInternalRefs(it.productName || 'Product').slice(0, 44),
        `${Number(it.quantity || 0)} ${String(it.uomName || '').trim()}`.trim(),
        money(it.unitPrice || 0),
        `${Number(it.gstRate || 0)}%`,
        money(it.lineTotal || it.taxableAmount || 0)
      ];
      let cx = margin;
      vals.forEach((val, ci) => {
        doc.font(ci === 2 || ci === 6 ? fBold : fReg)
          .fontSize(7.4)
          .fillColor('#0F172A')
          .text(val, cx + 4, y + 6, { width: cols[ci].w - 8, align: cols[ci].align, lineBreak: false });
        cx += cols[ci].w;
      });
      y += rowH;
    });

    if (items.length === 0) {
      doc.rect(margin, y, contentW, 24).fill('#F8FAFC');
      doc.font(fReg).fontSize(8).fillColor('#64748B')
        .text('Order summary payment receipt', margin + 8, y + 8, { width: contentW - 16, align: 'center' });
      y += 24;
    }

    y += 14;

    if (y > doc.page.height - 190) {
      doc.addPage();
      y = margin;
    }

    // ── Exact Billing Summary (Zero "6%" text disclosed!) ───────────────────
    const sumW = 248;
    const sumX = margin + contentW - sumW;
    const noteW = contentW - sumW - 16;

    // Left note box
    doc.roundedRect(margin, y, noteW, 118, 6).fillAndStroke('#F8FAFC', '#E2E8F0');
    doc.font(fBold).fontSize(8).fillColor('#0F172A').text('PAYMENT POLICY & NOTES', margin + 10, y + 10);
    doc.font(fReg).fontSize(7.4).fillColor('#475569').text(
      '• Zero extra payment gateway / convenience fee charged.\n' +
      '• This Payment Invoice is permanently locked as PAID.\n' +
      '• Retain this receipt with your Customer Order ID for shipment tracking and reconciliation.\n' +
      (isSandbox ? '• NOTE: Generated under Cashfree SANDBOX test mode — no real funds settled.\n' : '') +
      (order.deliveryAddress ? `• Delivery To: ${scrubInternalRefs(order.deliveryAddress).slice(0, 120)}` : ''),
      margin + 10,
      y + 26,
      { width: noteW - 20, lineGap: 3 }
    );

    // Right financial summary box
    const prodAmt = Number(breakdown.productAmount ?? order.subtotal ?? 0);
    const pkgAmt = Number(breakdown.packingCharges ?? (Number(order.packingCharges || 0) + Number(order.deliveryCharges || 0)));
    const prodAndPkg = Number(breakdown.packingAndProductAmount ?? (prodAmt + pkgAmt));
    const gstBuckets = Array.isArray(breakdown.productGstBreakdown) ? breakdown.productGstBreakdown : [];
    const pkgGstAmt = Number(breakdown.packingGstAmount ?? 0);
    const pkgGstRate = Number(breakdown.packingGstRate ?? 18);
    const totalGst = Number(breakdown.totalGstTax ?? order.gstAmount ?? 0);
    const roundOff = Number(breakdown.roundOff ?? order.roundOff ?? 0);
    const totalPaid = Number(order.paidAmount || 0) > 0 ? Number(order.paidAmount) : Number(order.grandTotal || 0);
    const balanceDue = Math.max(0, Number(order.grandTotal || 0) - totalPaid);

    const summaryLines = [
      ['Total Product Amount', money(prodAmt), false],
      ['Package & Delivery Charges', money(pkgAmt), false],
      ['Product & Packing Subtotal', money(prodAndPkg), true]
    ];
    gstBuckets.forEach((b) => {
      summaryLines.push([
        `${order.isInterState ? 'Integrated GST (IGST' : 'GST ('} ${Number(b.rate)}%)`,
        money(b.amount),
        false
      ]);
    });
    if (pkgGstAmt > 0) {
      summaryLines.push([
        `Delivery & Packing GST (${pkgGstRate}%)`,
        money(pkgGstAmt),
        false
      ]);
    }
    summaryLines.push(['Total GST Tax', money(totalGst), true]);
    summaryLines.push(['Round-Off Adjustment', signedMoney(roundOff), false]);

    const boxH = summaryLines.length * 14 + 46;
    doc.roundedRect(sumX, y, sumW, boxH, 6).fillAndStroke('#FFFFFF', '#CBD5E1');
    let sy = y + 9;
    summaryLines.forEach(([k, v, bold]) => {
      doc.font(bold ? fBold : fReg).fontSize(7.5).fillColor(bold ? '#0F172A' : '#475569')
        .text(k, sumX + 10, sy, { width: sumW - 96, lineBreak: false });
      doc.font(bold ? fBold : fReg).fontSize(7.6).fillColor('#0F172A')
        .text(v, sumX + sumW - 86, sy, { width: 76, align: 'right', lineBreak: false });
      sy += 14;
    });

    // Total Paid bar
    doc.rect(sumX, sy + 2, sumW, 22).fill('#064635');
    doc.font(fBold).fontSize(8.8).fillColor('#FFFFFF')
      .text('TOTAL PAID', sumX + 10, sy + 8, { width: 100, lineBreak: false });
    doc.font(fBold).fontSize(9.5).fillColor('#6EE7B7')
      .text(money(totalPaid), sumX + sumW - 115, sy + 7.5, { width: 105, align: 'right', lineBreak: false });
    sy += 24;
    doc.font(fBold).fontSize(7.4).fillColor('#047857')
      .text(`Balance Due: ${money(balanceDue)}  •  STATUS: PAID`, sumX + 10, sy + 5, { width: sumW - 20, align: 'right', lineBreak: false });

    // ── Footer across all buffered pages ────────────────────────────────────
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const fy = doc.page.height - 26;
      doc.moveTo(margin, fy - 5).lineTo(margin + contentW, fy - 5).lineWidth(0.5).stroke('#CBD5E1');
      doc.font(fReg).fontSize(6.8).fillColor('#64748B').text(
        `Computer-generated locked Payment Invoice • Order ${order.orderNumber} • Generated ${formatISTDateTime(generatedAt)}`,
        margin,
        fy,
        { width: contentW - 60, lineBreak: false }
      );
      doc.font(fBold).fontSize(6.8).fillColor('#475569').text(
        `Page ${i + 1} of ${range.count}`,
        margin + contentW - 55,
        fy,
        { width: 55, align: 'right', lineBreak: false }
      );
    }

    doc.end();
  });
}

/**
 * Generates (or returns existing non-overwritten) Payment Invoice PDF for a PAID portal order.
 * Stored under: apps/backend/uploads/payment-invoices/<YYYYMM>/<orderNumber>-<ref>-<hash>.pdf
 */
async function ensurePaymentInvoicePdf({
  db,
  order,
  payment = null,
  breakdown = {},
  isSandbox = false
}) {
  if (!order || !order.orderNumber) {
    throw new Error('Cannot generate Payment Invoice PDF without a valid order.');
  }

  // Idempotency: return existing valid archived PDF if already saved on disk
  const existingMeta = order.paymentMeta?.paymentInvoice;
  if (existingMeta?.url) {
    const existingAbs = resolveSafePaymentInvoicePath(existingMeta.url);
    if (existingAbs && fs.existsSync(existingAbs)) {
      return {
        ...existingMeta,
        absolutePath: existingAbs,
        reused: true
      };
    }
  }

  const paidDate = order.paidAt || payment?.paidAt || new Date();
  const ym = getYearMonthIST(paidDate);
  const folder = ensurePaymentInvoicesDir(ym);
  const refPart = sanitizeFileSegment(
    payment?.cfPaymentId || payment?.bankReference || order.cashfreePaymentId || order.paymentReference || 'PAID',
    'PAID'
  );
  const orderPart = sanitizeFileSegment(order.orderNumber, 'ORDER');
  const invoiceNo = `PINV-${orderPart}`;
  const generatedAt = new Date().toISOString();
  const company = await fetchSellerCompanyInfo(db);

  const pdfBuffer = await renderPaymentInvoicePdfBuffer({
    order,
    payment,
    company,
    breakdown,
    invoiceNo,
    generatedAt,
    isSandbox
  });

  const sha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  const shortHash = sha256.slice(0, 8);
  const filename = `${orderPart}-${refPart}-${shortHash}.pdf`;
  const absolutePath = path.join(folder, filename);
  const relativeUrl = `/uploads/payment-invoices/${ym}/${filename}`;

  // Never overwrite an existing distinct archive file
  if (!fs.existsSync(absolutePath)) {
    fs.writeFileSync(absolutePath, pdfBuffer);
  }

  const meta = {
    id: `pay-inv-${order.id}`,
    invoiceNo,
    filename,
    url: relativeUrl,
    sizeBytes: pdfBuffer.length,
    fileSize: formatFileSize(pdfBuffer.length),
    mimeType: 'application/pdf',
    sha256,
    generatedAt,
    locked: true,
    source: 'CASHFREE_PAYMENT_INVOICE',
    orderNumber: order.orderNumber
  };

  return {
    ...meta,
    absolutePath,
    reused: false
  };
}

/**
 * Formats archived Payment Invoice metadata into the exact attachment object
 * parsed by ERP SalesOrderSAPPage.jsx (`[[ATTACHMENT:...]]`).
 */
function buildPaymentInvoiceAttachmentObject(invoiceMeta, orderNumber) {
  return {
    id: invoiceMeta.id || `pay-inv-${sanitizeFileSegment(orderNumber, 'ORDER')}`,
    filename: invoiceMeta.filename,
    url: invoiceMeta.url,
    orderId: orderNumber || invoiceMeta.orderNumber || 'PORTAL',
    fileSize: invoiceMeta.fileSize || formatFileSize(invoiceMeta.sizeBytes || 0),
    uploadedAt: formatISTDateTime(invoiceMeta.generatedAt || new Date()),
    mimeType: 'application/pdf',
    locked: true,
    source: 'CASHFREE_PAYMENT_INVOICE',
    invoiceNo: invoiceMeta.invoiceNo,
    sha256: invoiceMeta.sha256
  };
}

/**
 * Extracts a `[[ATTACHMENT:[...]]]` JSON tag accurately (even with trailing `]]]` triple brackets
 * or nested arrays/strings inside filenames).
 */
function extractAttachmentTag(note) {
  const str = String(note || '');
  const startToken = '[[ATTACHMENT:';
  const startIdx = str.indexOf(startToken);
  if (startIdx === -1) return null;
  const jsonStart = startIdx + startToken.length;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = jsonStart; i < str.length; i += 1) {
    const ch = str[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[' || ch === '{') depth += 1;
    else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth === 0 && str.slice(i + 1, i + 3) === ']]') {
        return {
          startIdx,
          endIdx: i + 3,
          jsonText: str.slice(jsonStart, i + 1)
        };
      }
    }
  }
  return null;
}

/**
 * Idempotently appends a locked Payment Invoice PDF attachment to one or more
 * ERP CustomerOrder rows (`attachmentUrl` + `[[ATTACHMENT:...]]` in `internalNote`),
 * preserving all existing attachments.
 */
async function attachPaymentInvoiceToErpOrders(db, erpOrderIds = [], attachmentObj) {
  const uniqueIds = [...new Set((erpOrderIds || []).filter(Boolean))];
  if (!db || uniqueIds.length === 0 || !attachmentObj?.url) return 0;

  let attachedCount = 0;
  for (const orderId of uniqueIds) {
    try {
      const existing = await db.customerOrder.findUnique({
        where: { id: orderId },
        select: { id: true, attachmentUrl: true, internalNote: true }
      });
      if (!existing) continue;

      const note = String(existing.internalNote || '');
      let attList = [];
      const tag = extractAttachmentTag(note);
      if (tag?.jsonText) {
        try {
          const parsed = JSON.parse(tag.jsonText);
          if (Array.isArray(parsed)) attList = parsed;
        } catch {
          attList = [];
        }
      } else if (existing.attachmentUrl) {
        const urls = String(existing.attachmentUrl)
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean);
        attList = urls.map((u, idx) => ({
          id: `legacy-${idx}`,
          filename: path.basename(u.split('?')[0]),
          url: u,
          orderId: attachmentObj.orderId,
          fileSize: 'Uploaded',
          uploadedAt: ''
        }));
      }

      const alreadyLinked = attList.some(
        (a) => a && (a.id === attachmentObj.id || a.url === attachmentObj.url)
      );
      if (!alreadyLinked) {
        attList.push(attachmentObj);
      }

      const cleanNote = tag
        ? `${note.slice(0, tag.startIdx)} ${note.slice(tag.endIdx)}`.replace(/\s{2,}/g, ' ').trim()
        : note.trim();
      const nextNote = [cleanNote, `[[ATTACHMENT:${JSON.stringify(attList)}]]`].filter(Boolean).join(' ');
      const nextUrls = attList.map((a) => a.url).filter(Boolean).join(', ');

      await db.customerOrder.update({
        where: { id: orderId },
        data: {
          attachmentUrl: nextUrls || attachmentObj.url,
          internalNote: nextNote
        }
      });
      attachedCount += 1;
    } catch (err) {
      console.warn(`[PaymentInvoicePdf] Failed attaching to ERP order ${orderId}:`, err.message);
    }
  }
  return attachedCount;
}

module.exports = {
  PAYMENT_INVOICES_DIR,
  ensurePaymentInvoicesDir,
  resolveSafePaymentInvoicePath,
  ensurePaymentInvoicePdf,
  renderPaymentInvoicePdfBuffer,
  buildPaymentInvoiceAttachmentObject,
  extractAttachmentTag,
  attachPaymentInvoiceToErpOrders
};
