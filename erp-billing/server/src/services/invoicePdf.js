const PDFDocument = require('pdfkit');
const { paiseToRupees } = require('../lib/money');
const { formatDateDisplay } = require('../lib/dates');

function pdfMoney(paise) {
  const num = paiseToRupees(paise);
  return `INR ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function generateInvoicePdfBuffer(invoice) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const snap = invoice.priceSnapshot || {};
    const issuer = snap.issuer || {};
    const customer = snap.customer || invoice.customer || {};
    const terms = snap.terms || {};
    const roleSummary = Array.isArray(snap.roleSummary) ? snap.roleSummary : [];
    const userLines = Array.isArray(snap.userLines) ? snap.userLines : [];
    const balancePaise = Math.max(0, Number(invoice.totalPaise || 0) - Number(invoice.paidPaise || 0));

    // Header band
    doc.rect(0, 0, doc.page.width, 96).fill('#0f172a');
    doc.fillColor('#93c5fd').fontSize(9).font('Helvetica-Bold').text('SUBSCRIPTION BILLING INVOICE', 40, 26);
    doc.fillColor('#ffffff').fontSize(19).font('Helvetica-Bold').text(issuer.name || 'ERP Billing Portal', 40, 42);
    if (issuer.gstin) {
      doc.fillColor('#cbd5e1').fontSize(8.5).font('Helvetica').text(`GSTIN: ${issuer.gstin}`, 40, 68);
    }

    doc.fillColor('#ffffff').fontSize(13).font('Helvetica-Bold').text(invoice.invoiceNumber, 360, 32, { align: 'right', width: 195 });
    doc.fillColor('#cbd5e1').fontSize(9).font('Helvetica').text(`Status: ${invoice.status}`, 360, 52, { align: 'right', width: 195 });
    doc.fillColor('#93c5fd').fontSize(9).font('Helvetica').text(`Due: ${formatDateDisplay(invoice.dueDate)}`, 360, 67, { align: 'right', width: 195 });

    if (invoice.status === 'VOID') {
      doc.save();
      doc.rotate(-30, { origin: [297, 420] });
      doc.fillColor('#ef4444').opacity(0.14).fontSize(90).font('Helvetica-Bold').text('VOID', 140, 380);
      doc.restore();
      doc.opacity(1);
    }

    // Addresses & metadata
    let y = 118;
    doc.fillColor('#64748b').fontSize(8).font('Helvetica-Bold').text('BILLED TO', 40, y);
    doc.fillColor('#64748b').fontSize(8).font('Helvetica-Bold').text('INVOICE DETAILS', 330, y);
    y += 14;

    doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold').text(customer.name || '-', 40, y, { width: 260 });
    doc.fillColor('#334155').fontSize(8.8).font('Helvetica');
    let leftY = y + 16;
    if (customer.address) {
      doc.text(customer.address, 40, leftY, { width: 260 });
      leftY = doc.y + 3;
    }
    if (customer.email) {
      doc.text(`Email: ${customer.email}`, 40, leftY);
      leftY += 12;
    }
    if (customer.phone) {
      doc.text(`Phone: ${customer.phone}`, 40, leftY);
      leftY += 12;
    }
    if (customer.gstin) {
      doc.text(`GSTIN: ${customer.gstin}`, 40, leftY);
      leftY += 12;
    }

    let rightY = y;
    const details = [
      ['Issue Date', formatDateDisplay(invoice.issueDate)],
      ['Billing Period', `${formatDateDisplay(invoice.periodStart)} to ${formatDateDisplay(invoice.periodEnd)}`],
      ['Due Date', formatDateDisplay(invoice.dueDate)],
      ['Billing Cycle', invoice.billingCycle],
      ['Billing Method', invoice.billingMethod === 'PER_ERP' ? 'Per ERP' : 'Global (Highest Role)'],
      ['Grace Period', `${customer.graceDays ?? 7} days`],
    ];
    for (const [label, value] of details) {
      doc.fillColor('#64748b').fontSize(8.5).font('Helvetica').text(`${label}:`, 330, rightY, { width: 90 });
      doc.fillColor('#0f172a').fontSize(8.5).font('Helvetica-Bold').text(String(value), 420, rightY, { width: 135, align: 'right' });
      rightY += 13;
    }

    y = Math.max(leftY, rightY) + 18;

    const ensureSpace = (needed = 40) => {
      if (y + needed > doc.page.height - 60) {
        doc.addPage();
        y = 40;
      }
    };

    // Role-wise summary table
    doc.fillColor('#0f172a').fontSize(10).font('Helvetica-Bold').text('Role-wise Summary', 40, y);
    y += 16;

    doc.rect(40, y, 515, 22).fill('#f1f5f9');
    doc.fillColor('#475569').fontSize(8).font('Helvetica-Bold');
    doc.text('ROLE', 48, y + 7, { width: 220 });
    doc.text('QTY', 275, y + 7, { width: 55, align: 'center' });
    doc.text('UNIT RATE', 335, y + 7, { width: 100, align: 'right' });
    doc.text('AMOUNT', 445, y + 7, { width: 102, align: 'right' });
    y += 22;

    for (const role of roleSummary) {
      ensureSpace(22);
      doc.fillColor('#0f172a').fontSize(8.8).font('Helvetica');
      doc.text(role.roleName || '-', 48, y + 6, { width: 220 });
      doc.text(String(role.count || 0), 275, y + 6, { width: 55, align: 'center' });
      doc.text(pdfMoney(role.periodUnitPricePaise ?? role.monthlyUnitPricePaise ?? 0), 335, y + 6, { width: 100, align: 'right' });
      doc.font('Helvetica-Bold').text(pdfMoney(role.amountPaise || 0), 445, y + 6, { width: 102, align: 'right' });
      y += 21;
      doc.moveTo(40, y).lineTo(555, y).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
    }

    y += 18;
    ensureSpace(60);

    // User-wise schedule
    doc.fillColor('#0f172a').fontSize(10).font('Helvetica-Bold').text('User-wise Breakdown', 40, y);
    y += 16;

    doc.rect(40, y, 515, 22).fill('#f1f5f9');
    doc.fillColor('#475569').fontSize(8).font('Helvetica-Bold');
    doc.text('USER', 48, y + 7, { width: 140 });
    doc.text('ERP ACCESS / ROLE', 195, y + 7, { width: 245 });
    doc.text('CHARGE', 445, y + 7, { width: 102, align: 'right' });
    y += 22;

    for (const line of userLines) {
      const accessText = (line.assignedAccesses || [])
        .map((a) => `${a.erpName} (${a.roleName}, ID: ${a.externalUserId})${a.isCharged ? ' *' : ''}`)
        .join('\n');
      doc.fontSize(8);
      const textHeight = Math.max(18, doc.heightOfString(accessText || '-', { width: 245 }) + 8);
      ensureSpace(textHeight + 6);

      doc.fillColor('#0f172a').fontSize(8.8).font('Helvetica-Bold').text(line.fullName || '-', 48, y + 5, { width: 140 });
      doc.fillColor('#475569').fontSize(8).font('Helvetica').text(accessText || '-', 195, y + 5, { width: 245 });
      doc.fillColor('#0f172a').fontSize(8.8).font('Helvetica-Bold').text(pdfMoney(line.periodPricePaise || 0), 445, y + 5, { width: 102, align: 'right' });
      y += textHeight;
      doc.moveTo(40, y).lineTo(555, y).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
    }

    doc.fillColor('#64748b').fontSize(7.5).font('Helvetica').text('* Indicates the billed ERP role assignment under the selected billing method.', 40, y + 6);
    y += 24;
    ensureSpace(130);

    // Totals box
    const boxX = 325;
    const labelW = 120;
    const valW = 100;
    const drawRow = (label, value, bold = false, color = '#0f172a') => {
      doc.fillColor(bold ? color : '#475569').fontSize(bold ? 10 : 8.8).font(bold ? 'Helvetica-Bold' : 'Helvetica');
      doc.text(label, boxX, y, { width: labelW });
      doc.fillColor(color).text(value, boxX + labelW, y, { width: valW, align: 'right' });
      y += bold ? 18 : 15;
    };

    drawRow('Base Platform Fee', pdfMoney(invoice.baseFeePaise));
    drawRow('User Charges', pdfMoney(invoice.userChargesPaise));
    if (Number(invoice.discountPaise || 0) > 0) {
      drawRow(`Yearly Discount (${terms.yearlyDiscountPercent || 0}%)`, `-${pdfMoney(invoice.discountPaise)}`, false, '#059669');
    }
    doc.moveTo(boxX, y - 2).lineTo(555, y - 2).lineWidth(0.5).strokeColor('#cbd5e1').stroke();
    y += 4;
    drawRow('Subtotal', pdfMoney(invoice.subtotalPaise));
    drawRow(`GST (${invoice.gstPercent}%)`, pdfMoney(invoice.gstAmountPaise));
    doc.moveTo(boxX, y - 2).lineTo(555, y - 2).lineWidth(1.2).strokeColor('#0f172a').stroke();
    y += 5;
    drawRow('Total Payable', pdfMoney(invoice.totalPaise), true, '#0f172a');
    drawRow('Paid to Date', pdfMoney(invoice.paidPaise), false, '#059669');
    drawRow('Balance Due', pdfMoney(balancePaise), true, balancePaise > 0 ? '#dc2626' : '#059669');

    if (invoice.voidReason) {
      y += 10;
      ensureSpace(30);
      doc.fillColor('#dc2626').fontSize(8.5).font('Helvetica-Bold').text(`Void Reason: ${invoice.voidReason}`, 40, y);
    }

    // Footer disclaimer
    doc.fillColor('#94a3b8').fontSize(7.5).font('Helvetica').text(
      `Generated by ${issuer.name || 'ERP Billing Portal'}. Billing summary statement — not a certified GST tax invoice (no HSN/SAC or CGST/SGST split). Consult your accountant for statutory filing.`,
      40,
      doc.page.height - 42,
      { width: 515, align: 'center' }
    );

    doc.end();
  });
}

module.exports = { generateInvoicePdfBuffer };
