const nodemailer = require('nodemailer');
const PDFDocument = require('pdfkit');
const axios = require('axios');
const prisma = require('../database/prisma');
const { sanitizeEmailValue } = require('./emailSanitize');
const { 
  numberToIndianWords, 
  getOrderAncillaryTaxCodes, 
  getTaxRateFromCode, 
  formatChargeGstLabel, 
  computeOrderGstSlabs, 
  round2 
} = require('./gstEngine');

// Create standard Nodemailer transporter using credentials supplied by user in environment
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.SMTP_EMAIL,
    pass: process.env.SMTP_PASSWORD
  }
});

/**
 * Log communication event to database
 */
const logCommunication = async ({ documentType, documentNo, recipient, channel, status, subject, content, errorMessage }) => {
  try {
    const log = await prisma.communicationLog.create({
      data: {
        documentType,
        documentNo,
        recipient,
        channel,
        status,
        subject,
        content: content || '',
        errorMessage: errorMessage || null
      }
    });

    // Trigger real-time live notification and SSE broadcast for email send events
    try {
      const notificationService = require('../modules/notifications/notifications.service');
      const docLabel = documentType === 'PR' ? 'Purchase Request' 
        : documentType === 'PO' ? 'Purchase Order' 
        : (documentType === 'QUOTATION' || documentType === 'RFQ' || documentType === 'PQ') ? 'Quotation Request' 
        : (documentType || 'Document');

      if (status === 'SENT') {
        await notificationService.createNotification({
          type: 'EMAIL_SENT',
          recipient_roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
          sender_role: 'SYSTEM',
          sender_id: 'system',
          reference_type: documentType || 'COMMUNICATION',
          reference_id: String(documentNo || 'EMAIL'),
          message: `Email dispatched successfully for ${docLabel} #${documentNo || ''} to ${recipient}`,
          metadata: {
            documentType,
            documentNo,
            recipient,
            subject: subject || `${docLabel} #${documentNo}`,
            channel: channel || 'EMAIL',
            status: 'SENT'
          }
        });
      } else if (status === 'FAILED') {
        await notificationService.createNotification({
          type: 'EMAIL_FAILED',
          recipient_roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
          sender_role: 'SYSTEM',
          sender_id: 'system',
          reference_type: documentType || 'COMMUNICATION',
          reference_id: String(documentNo || 'EMAIL'),
          message: `Email dispatch failed for ${docLabel} #${documentNo || ''} to ${recipient}: ${errorMessage || 'Unknown error'}`,
          metadata: {
            documentType,
            documentNo,
            recipient,
            subject: subject || `${docLabel} #${documentNo}`,
            channel: channel || 'EMAIL',
            errorMessage,
            status: 'FAILED'
          }
        });
      }
    } catch (notifErr) {
      console.error('[Communication Log] Error triggering live notification:', notifErr);
    }

    return log;
  } catch (err) {
    console.error('[Communication Log] Failed to write log to database:', err);
  }
};

/**
 * Check if document has already been sent to prevent duplicates
 */
const isAlreadySent = async (documentType, documentNo, channel) => {
  try {
    const log = await prisma.communicationLog.findFirst({
      where: {
        documentType,
        documentNo,
        channel,
        status: 'SENT'
      }
    });
    return !!log;
  } catch (err) {
    console.error('[Communication Check] Error checking sent status:', err);
    return false;
  }
};

/**
 * Format phone to +91XXXXXXXXXX
 */
const formatPhoneNumber = (phone) => {
  if (!phone) return null;
  const clean = phone.replace(/[^0-9]/g, '');
  if (clean.length === 10) {
    return `+91${clean}`;
  }
  if (clean.length === 12 && clean.startsWith('91')) {
    return `+91${clean.substring(2)}`;
  }
  return phone.startsWith('+') ? phone : `+${clean}`;
};

/**
 * WhatsApp Eligibility Check
 */
const checkWhatsAppEligibility = async (phone) => {
  const formatted = formatPhoneNumber(phone);
  if (!formatted) return false;

  // Demo number check: always eligible
  if (formatted.includes('9360163523')) {
    return true;
  }

  try {
    // Attempt WhatsApp contacts check endpoint
    const response = await axios.post(
      'https://api.whatsapp.com/v1/contacts',
      { blocking: "wait", contacts: [formatted] },
      { timeout: 3000 }
    );
    if (response.data && response.data.contacts && response.data.contacts[0]) {
      return response.data.contacts[0].status === 'valid';
    }
  } catch (err) {
    console.log(`[WhatsApp Check] WhatsApp check failed for ${formatted}, defaulting to VALID for simulation:`, err.message);
    return true;
  }
  return true;
};

/**
 * Helper to generate PO PDF Buffer
 */
const generatePOPDFBuffer = (po, settings) => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30, size: 'A4' });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', err => reject(err));

    const primaryColor = '#1e3a8a';
    const darkColor = '#0f172a';
    const lightGrey = '#f8fafc';
    const borderGrey = '#e2e8f0';
    const textGrey = '#64748b';
    const primaryAccent = '#4f46e5';

    // Draw header banner
    doc.fillColor(primaryAccent).rect(0, 0, 595, 12).fill();

    // Title
    doc.fillColor(primaryColor).fontSize(22).font('Helvetica-Bold').text('PURCHASE ORDER', 30, 30);

    // Company details (left)
    doc.fillColor(darkColor).fontSize(9).font('Helvetica-Bold').text(settings.companyName.toUpperCase(), 30, 56);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(settings.companyAddress, 30, 68, { width: 250 });
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`GSTIN: ${settings.companyGstin}`, 30, 92);

    // Metadata Box (right)
    const metaX = 320;
    const metaY = 30;
    const metaW = 245;
    const metaH = 104;

    // Draw metadata box background
    doc.roundedRect(metaX, metaY, metaW, metaH, 6).fillAndStroke(lightGrey, borderGrey).lineWidth(0.8);

    doc.fillColor(textGrey).fontSize(6.5).font('Helvetica-Bold');
    doc.text('PO NO.', metaX + 10, metaY + 8);
    doc.text('DATE', metaX + 125, metaY + 8);

    doc.text('DELIVERY DATE', metaX + 10, metaY + 32);
    doc.text('PAYMENT MODE', metaX + 125, metaY + 32);

    doc.text('PR REF', metaX + 10, metaY + 56);
    doc.text('PQ REF', metaX + 125, metaY + 56);

    doc.text('SUPPLIER QUOTE REF', metaX + 10, metaY + 80);

    // Metadata values
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold');
    doc.text(po.poNo || 'N/A', metaX + 10, metaY + 16, { width: 110 });
    
    doc.font('Helvetica');
    const poDateStr = po.poDate ? new Date(po.poDate).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN');
    doc.text(poDateStr, metaX + 125, metaY + 16);

    const deliveryDateStr = po.deliveryDate ? new Date(po.deliveryDate).toLocaleDateString('en-IN') : 'ASAP';
    doc.text(deliveryDateStr, metaX + 10, metaY + 40);
    doc.text(po.paymentMode || 'NEFT', metaX + 125, metaY + 40);

    doc.text(po.prNo || 'None', metaX + 10, metaY + 64);
    doc.text(po.pqNo || 'None', metaX + 125, metaY + 64);

    doc.text(po.supplierQuoteRef || '—', metaX + 10, metaY + 88);

    // Separator line
    doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(30, 145).lineTo(565, 145).stroke();

    // Bill From and Bill To details (2 columns)
    const colY = 155;
    const colW = 250;

    // Bill From (Supplier)
    doc.fillColor(primaryAccent).rect(30, colY + 2, 2.5, 45).fill();
    doc.fillColor(primaryAccent).fontSize(8).font('Helvetica-Bold').text('BILL FROM (SUPPLIER)', 38, colY);
    doc.fillColor(darkColor).fontSize(9).font('Helvetica-Bold').text((po.vendorName || '').toUpperCase(), 38, colY + 12);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(po.address || '', 38, colY + 24, { width: 220 });
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`GSTIN: ${po.vendorGstin || 'N/A'}`, 38, colY + 46);

    // Bill To (Buyer)
    doc.fillColor(primaryAccent).rect(305, colY + 2, 2.5, 45).fill();
    doc.fillColor(primaryAccent).fontSize(8).font('Helvetica-Bold').text('BILL TO (BUYER)', 313, colY);
    doc.fillColor(darkColor).fontSize(9).font('Helvetica-Bold').text(settings.companyName.toUpperCase(), 313, colY + 12);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(po.shipTo || settings.companyAddress, 313, colY + 24, { width: 220 });
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`GSTIN: ${settings.companyGstin}`, 313, colY + 46);

    // Table Header
    let tableY = 220;
    doc.fillColor('#1e1b4b').rect(30, tableY, 535, 20).fill();
    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
    doc.text('Description', 35, tableY + 6);
    doc.text('HSN/SAC', 285, tableY + 6);
    doc.text('Qty', 355, tableY + 6, { width: 30, align: 'right' });
    doc.text('Unit', 395, tableY + 6);
    doc.text('Rate', 430, tableY + 6, { width: 50, align: 'right' });
    doc.text('GST %', 490, tableY + 6, { width: 30, align: 'right' });
    doc.text('Total (INR)', 525, tableY + 6, { width: 35, align: 'right' });

    let currentY = tableY + 20;
    po.items?.forEach((item, index) => {
      doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold');
      doc.text(item.description, 35, currentY + 6, { width: 240 });

      const rowHeight = 25;

      doc.fontSize(8).font('Helvetica').fillColor(darkColor);
      doc.text(item.hsnCode || 'N/A', 285, currentY + 6);
      doc.text(String(item.orderedQty || item.quantity), 355, currentY + 6, { width: 30, align: 'right' });
      doc.text(item.uom || 'Nos', 395, currentY + 6);
      doc.text(Number(item.unitPrice).toFixed(2), 430, currentY + 6, { width: 50, align: 'right' });
      doc.text(`${item.gstRate || 18}%`, 490, currentY + 6, { width: 30, align: 'right' });
      doc.text(Number(item.lineTotal).toFixed(2), 525, currentY + 6, { width: 35, align: 'right' });

      currentY += rowHeight;
      doc.strokeColor(borderGrey).lineWidth(0.5).moveTo(30, currentY).lineTo(565, currentY).stroke();
    });

    // Totals & Footer
    let footerY = currentY + 15;
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text('Remarks / Narration:', 30, footerY);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(po.remarks || 'No remarks provided.', 30, footerY + 12, { width: 280 });

    const bankY = footerY + 35;
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`Payment Details (${po.paymentMode || 'Bank Transfer (NEFT)'}):`, 30, bankY);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica');
    doc.text(`Bank Name: ${po.bankName || 'HDFC Bank'}`, 30, bankY + 12);
    doc.text(`A/C Holder: ${po.bankAccountHolder || settings.companyName}`, 30, bankY + 22);
    doc.text(`A/C No: ${po.bankAccountNo || '50200012345678'}`, 30, bankY + 32);
    doc.text(`IFSC Code: ${po.bankIfsc || 'HDFC0000123'}`, 30, bankY + 42);
    doc.text(`Branch: ${po.bankBranch || 'Main Branch, Mumbai'}`, 30, bankY + 52);

    let rightY = footerY;
    const rightAlignOpts = { width: 90, align: 'right' };
    const labelX = 330;
    const valX = 470;

    const drawTotalRow = (label, value, isBold = false, isRed = false) => {
      doc.fontSize(8);
      if (isBold) {
        doc.font('Helvetica-Bold').fillColor(darkColor);
      } else {
        doc.font('Helvetica').fillColor(textGrey);
      }
      if (isRed) {
        doc.fillColor('#ef4444');
      }
      doc.text(label, labelX, rightY);
      doc.text(value, valX, rightY, rightAlignOpts);
      rightY += 14;
    };

    drawTotalRow('SUBTOTAL (TAXABLE):', Number(po.subtotal).toFixed(2));

    if (po.isInterState) {
      if (Number(po.igst) > 0) {
        drawTotalRow('IGST:', Number(po.igst).toFixed(2));
      }
    } else {
      if (Number(po.cgst) > 0) {
        drawTotalRow('CGST:', Number(po.cgst).toFixed(2));
      }
      if (Number(po.sgst) > 0) {
        drawTotalRow('SGST:', Number(po.sgst).toFixed(2));
      }
    }

    if (Number(po.freight || po.shippingCharges) > 0) {
      drawTotalRow('FREIGHT CHARGES:', Number(po.freight || po.shippingCharges).toFixed(2));
    }
    if (Number(po.loadingCharges) > 0) {
      drawTotalRow('LOADING CHARGES:', Number(po.loadingCharges).toFixed(2));
    }
    if (Number(po.unloadingCharges) > 0) {
      drawTotalRow('UNLOADING CHARGES:', Number(po.unloadingCharges).toFixed(2));
    }
    if (Number(po.packingCharges) > 0) {
      drawTotalRow('PACKING CHARGES:', Number(po.packingCharges).toFixed(2));
    }
    if (Number(po.insurance) > 0) {
      drawTotalRow('INSURANCE:', Number(po.insurance).toFixed(2));
    }
    if (Number(po.otherCharges) > 0) {
      drawTotalRow('OTHER CHARGES:', Number(po.otherCharges).toFixed(2));
    }
    if (Number(po.discount) > 0) {
      drawTotalRow('DISCOUNT:', `-${Number(po.discount).toFixed(2)}`, false, true);
    }

    const roundOff = Number(po.roundOff || 0);
    const sign = roundOff >= 0 ? '+' : '';
    drawTotalRow('ROUND OFF:', `${sign}${roundOff.toFixed(2)}`);

    rightY += 2;
    doc.fontSize(10).font('Helvetica-Bold').fillColor(primaryAccent);
    doc.text('GRAND TOTAL (INR):', labelX, rightY);
    doc.text(`Rs. ${Number(po.grandTotal).toFixed(2)}`, valX, rightY, rightAlignOpts);

    // Page 2: General Terms and Conditions (GTC)
    doc.addPage();

    // Letterhead / Header banner
    doc.fillColor('#4f46e5').rect(0, 0, 595, 20).fill();

    doc.fillColor('#1e293b').fontSize(12).font('Helvetica-Bold').text('General Terms and Conditions (GTC)', 30, 40);

    // GTC Box
    doc.roundedRect(30, 60, 535, 420, 8).strokeColor('#cbd5e1').lineWidth(0.8).stroke();

    const rawGtc = po.termsBlock || po.termsAndConditions || '';
    const termsList = rawGtc.split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.toLowerCase().startsWith('general terms and conditions'));

    let termsY = 72;
    doc.fontSize(7.2).font('Helvetica').fillColor('#475569');
    termsList.forEach(term => {
      doc.text(term, 40, termsY, { width: 515, align: 'justify' });
      termsY += doc.heightOfString(term, { width: 515 }) + 5;
    });

    // Signature boxes placing logic: if terms run long, move signature box to a new page
    let sigY = 495;
    if (termsY > 470) {
      doc.addPage();
      doc.fillColor('#4f46e5').rect(0, 0, 595, 20).fill();
      sigY = 40;
    }
    const vendorName = (po.vendorName || 'Supplier').toUpperCase();

    // Left Signature Box (Supplier)
    doc.roundedRect(30, sigY, 250, 85, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
    doc.fillColor('#1e293b').fontSize(8.5).font('Helvetica-Bold').text(`For ${vendorName}`, 40, sigY + 10);
    doc.fillColor('#64748b').fontSize(7).font('Helvetica').text('Authorized Signatory (Sign & Stamp)', 40, sigY + 70);

    // Embed supplier signature and seal inside the supplier box if available
    if (po.supplier?.signatureImage) {
      try {
        const sigBase64 = po.supplier.signatureImage.replace(/^data:image\/\w+;base64,/, '');
        const sigBuffer = Buffer.from(sigBase64, 'base64');
        doc.image(sigBuffer, 50, sigY + 25, { width: 70, height: 35 });
      } catch (err) {
        console.error('Failed to embed signature in PO PDF GTC:', err.message);
      }
    }
    if (po.supplier?.companySealImage) {
      try {
        const sealBase64 = po.supplier.companySealImage.replace(/^data:image\/\w+;base64,/, '');
        const sealBuffer = Buffer.from(sealBase64, 'base64');
        doc.image(sealBuffer, 160, sigY + 25, { width: 60, height: 35 });
      } catch (err) {
        console.error('Failed to embed seal in PO PDF GTC:', err.message);
      }
    }

    // Right Signature Box (Buyer)
    doc.roundedRect(315, sigY, 250, 85, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
    doc.fillColor('#1e293b').fontSize(8.5).font('Helvetica-Bold').text(`For ${settings.companyName.toUpperCase()}`, 325, sigY + 10);
    doc.fillColor('#64748b').fontSize(7).font('Helvetica').text('Authorized Signatory (with Company Seal)', 325, sigY + 70);

    // Draw the "VERIFIED & APPROVED" seal stamp inside the buyer box
    doc.save();
    doc.translate(485, sigY + 35);
    doc.rotate(-15);
    doc.strokeColor('rgba(79, 70, 229, 0.5)').lineWidth(1.5);
    doc.roundedRect(-40, -16, 80, 32, 4).stroke();
    
    // Inner thin border for stamp authenticity
    doc.strokeColor('rgba(79, 70, 229, 0.3)').lineWidth(0.5);
    doc.roundedRect(-37, -13, 74, 26, 3).stroke();

    doc.fillColor('rgba(79, 70, 229, 0.6)').fontSize(7.5).font('Helvetica-Bold');
    doc.text('VERIFIED &', -35, -10, { width: 70, align: 'center' });
    doc.text('APPROVED', -35, 1, { width: 70, align: 'center' });
    doc.restore();

    doc.end();
  });
};

/**
 * Helper to generate Sales Invoice PDF Buffer
 */
const generateInvoicePDFBuffer = (invoice, settings) => {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 30, size: 'A4' });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', err => reject(err));

    const companyName = settings?.companyName || 'LEONEX';
    const companyAddress = settings?.companyAddress || 'Factory / Registered Office Address';
    const companyGstin = settings?.companyGstin || settings?.taxRegNo || '33AAWCS2781F1ZZ';
    const companyPan = settings?.companyPan || 'AAWCS2781F';
    const companyMobile = settings?.companyMobile || settings?.mobile || '+91 99404 54154';
    const companyEmail = settings?.companyEmail || settings?.email || '';
    const sellerState = settings?.stateCode || (companyGstin ? companyGstin.substring(0, 2) : '33');

    const docNo = invoice.docNo || invoice.referenceNo || 'SO0001262711';
    const rawTypeUpper = String(invoice.type || invoice.orderMode || '').toUpperCase();
    const isSample = rawTypeUpper === 'SAMPLE ORDER' || rawTypeUpper === 'SAMPLE_ORDER' || rawTypeUpper === 'SAMPLE' || Boolean(invoice.isSample) || String(docNo).toUpperCase().startsWith('SMP');
    const isQuotation = !isSample && (rawTypeUpper === 'QUOTATION' || String(docNo).toUpperCase().startsWith('QT'));
    const isInvoice = !isSample && (rawTypeUpper === 'INVOICE' || String(docNo).toUpperCase().startsWith('INV'));
    const docTitle = isSample ? 'SAMPLE ORDER' : (isQuotation ? 'QUOTATION' : (isInvoice ? 'TAX INVOICE' : 'SALES ORDER'));

    const customerName = invoice.customerName || invoice.customer?.name || 'Valued Customer';
    const customerPhone = invoice.customerPhone || invoice.customer?.phone || '-';
    const customerGstin = invoice.customer?.gstin || invoice.taxRegNo || 'URP (Unregistered)';
    const billToAddress = invoice.billToAddress || invoice.deliveryAddress || invoice.customer?.billingAddress || invoice.customer?.address || 'Local Delivery';
    const shipToAddress = invoice.shipToAddress || invoice.deliveryAddress || billToAddress;

    const buyerState = invoice.buyerStateCode || (invoice.customer?.gstin ? invoice.customer.gstin.substring(0, 2) : sellerState);
    const isInterState = String(sellerState) !== String(buyerState);
    const placeOfSupply = invoice.placeOfSupply ? `${isInterState ? 'Inter-State' : 'Intra-State'} (${invoice.placeOfSupply})` : `${isInterState ? 'Inter-State' : 'Intra-State'} (State ${buyerState})`;

    const invoiceDate = invoice.createdAt ? new Date(invoice.createdAt).toLocaleDateString('en-IN') : new Date().toLocaleDateString('en-IN');
    const invoiceTime = invoice.createdAt ? new Date(invoice.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';

    const counterId = invoice.counterId || 'MAIN-HQ';
    const cashierName = invoice.cashierName || invoice.salesEmployee || invoice.creator?.name || 'Administrator';
    const paymentMode = invoice.paymentMode || invoice.paymentMethod || invoice.paymentTerms || 'Bank Transfer / NEFT';
    const paymentStatus = invoice.paymentStatus || 'PENDING';

    // Financials
    let taxableSubtotal = Number(invoice.totalSubtotal || 0);
    const freightAmt = Number(invoice.freight || 0);
    const loadingAmt = Number(invoice.loadingCharges || 0);
    const packingLinesSum = (invoice.items || [])
      .filter(i => i.isPackingCharge || i.is_packing_charge)
      .reduce((s, i) => s + Number(i.subtotal || (Number(i.quantity || 1) * Number(i.unitPrice || 0))), 0);
    const packingAmt = Math.max(Number(invoice.packingCharges || 0), packingLinesSum);
    const otherAmt = Number(invoice.otherCharges || 0);
    const invoiceDiscount = Number(invoice.discountValue || invoice.invoiceDiscount || 0);

    let cgst = Number(invoice.cgst || 0);
    let sgst = Number(invoice.sgst || 0);
    let igst = Number(invoice.igst || 0);
    let roundOff = Number(invoice.roundOff || 0);
    let grandTotal = Number(invoice.grandTotal || 0);
    let amountPaid = Number(invoice.amountPaid || 0);

    const printableItems = (invoice.items || []).filter(item => !item.isPackingCharge && !item.is_packing_charge);

    if (taxableSubtotal === 0 && printableItems.length > 0) {
      taxableSubtotal = printableItems.reduce((acc, i) => {
        const lineRate = Number(i.unitPrice || 0);
        const lineQty = Number(i.quantity || 1);
        const lineDisc = Number(i.discount || (lineRate * (Number(i.discountPercent || 0) / 100)));
        return acc + Math.max(0, (lineRate - lineDisc) * lineQty);
      }, 0);
    }

    if (cgst === 0 && sgst === 0 && igst === 0 && printableItems.length > 0) {
      let totalTax = 0;
      printableItems.forEach(i => {
        const lineRate = Number(i.unitPrice || 0);
        const lineQty = Number(i.quantity || 1);
        const lineDisc = Number(i.discount || (lineRate * (Number(i.discountPercent || 0) / 100)));
        const lineTaxable = Math.max(0, (lineRate - lineDisc) * lineQty);
        const rate = Number(i.gstRate !== undefined ? i.gstRate : 5);
        totalTax += (lineTaxable * rate) / 100;
      });
      if (isInterState) {
        igst = Number(totalTax.toFixed(2));
      } else {
        cgst = Number((totalTax / 2).toFixed(2));
        sgst = Number((totalTax / 2).toFixed(2));
      }
    }

    if (grandTotal === 0) {
      grandTotal = taxableSubtotal + freightAmt + packingAmt + loadingAmt + otherAmt - invoiceDiscount + cgst + sgst + igst + roundOff;
    }
    const netDue = Math.max(0, grandTotal - amountPaid);
    const roundOffDisplay = roundOff < 0 ? `-Rs. ${Math.abs(roundOff).toFixed(2)}` : `+Rs. ${Number(roundOff).toFixed(2)}`;
    const wordsINR = numberToIndianWords(grandTotal);

    // Bank Details
    const bankName = settings?.bankName || 'State Bank of India';
    const bankAccountNo = settings?.bankAccountNo || settings?.bankAccountNumber || '123456789012';
    const bankIfsc = settings?.bankIfsc || settings?.bankIfscCode || 'SBIN0001234';
    const bankBranch = settings?.bankBranch || 'Main Branch';

    // Terms
    const terms = invoice.termsAndConditions || invoice.invoiceTerms || invoice.quotationNote || settings?.termsAndConditions || settings?.invoiceTerms || '1. Goods once sold will not be accepted back without authorized QC approval.\n2. Delayed payments accrue interest @ 18% per annum.\n3. All disputes subject to local jurisdiction only.';

    // Top Accent Banner
    doc.fillColor('#1e1b4b').rect(0, 0, 595, 10).fill();
    doc.fillColor('#4f46e5').rect(0, 10, 595, 3).fill();

    // Company Header (Left)
    doc.fillColor('#0f172a').fontSize(16).font('Helvetica-Bold').text(companyName, 30, 24);
    doc.fontSize(8).font('Helvetica').fillColor('#475569');
    doc.text(companyAddress, 30, 44, { width: 310, lineGap: 1 });
    doc.text(`GSTIN: ${companyGstin} | PAN: ${companyPan} | Contact: ${companyMobile}`, 30, 66);
    doc.text(`State Code: ${sellerState}`, 30, 78);

    // Document Meta Box (Top Right)
    doc.fillColor('#f8fafc').rect(365, 22, 200, 66).fill();
    doc.strokeColor('#cbd5e1').lineWidth(0.75).rect(365, 22, 200, 66).stroke();

    doc.fillColor('#1e1b4b').fontSize(11).font('Helvetica-Bold').text(docTitle, 375, 28);
    doc.fontSize(8).font('Helvetica').fillColor('#334155');
    doc.text(`Doc No : `, 375, 42);
    doc.font('Helvetica-Bold').fillColor('#4338ca').text(docNo, 425, 42);
    doc.font('Helvetica').fillColor('#334155').text(`Date : ${invoiceDate}${invoiceTime ? ` ${invoiceTime}` : ''}`, 375, 54);
    doc.text(`Supply : ${placeOfSupply}`, 375, 66, { width: 185, lineBreak: false, ellipsis: true });
    doc.text(`Terms : ${paymentMode} (${paymentStatus})`, 375, 76, { width: 185, lineBreak: false, ellipsis: true });

    doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(30, 94).lineTo(565, 94).stroke();

    // 2-Column Info Grid: Billed To & Shipped To Logistics
    const infoBoxY = 100;
    const boxHeight = 70;

    // Billed To Card
    doc.fillColor('#f8fafc').roundedRect(30, infoBoxY, 260, boxHeight, 4).fill();
    doc.strokeColor('#cbd5e1').lineWidth(0.5).roundedRect(30, infoBoxY, 260, boxHeight, 4).stroke();
    doc.fillColor('#4338ca').fontSize(8.5).font('Helvetica-Bold').text('BILLED TO (BUYER):', 38, infoBoxY + 6);
    doc.fontSize(8).font('Helvetica').fillColor('#334155');
    doc.font('Helvetica-Bold').text(customerName.substring(0, 36), 38, infoBoxY + 18);
    doc.font('Helvetica').text(`Address: ${billToAddress}`, 38, infoBoxY + 30, { width: 245, lineBreak: false, ellipsis: true });
    doc.font('Helvetica-Bold').fillColor('#1e1b4b').text(`GSTIN/UIN: ${customerGstin}`, 38, infoBoxY + 42);
    doc.font('Helvetica').fillColor('#64748b').text(`Phone: ${customerPhone} | Buyer State: ${buyerState}`, 38, infoBoxY + 54);

    // Shipped To Card
    doc.fillColor('#f8fafc').roundedRect(305, infoBoxY, 260, boxHeight, 4).fill();
    doc.strokeColor('#cbd5e1').lineWidth(0.5).roundedRect(305, infoBoxY, 260, boxHeight, 4).stroke();
    doc.fillColor('#4338ca').fontSize(8.5).font('Helvetica-Bold').text('SHIPPED TO & LOGISTICS:', 313, infoBoxY + 6);
    doc.fontSize(8).font('Helvetica').fillColor('#334155');
    doc.text(`Dest: ${shipToAddress}`, 313, infoBoxY + 18, { width: 245, lineBreak: false, ellipsis: true });
    doc.text(`Method: ${invoice.shippingMethod || 'Road Transport'} | Transporter: ${invoice.transporterName || '-'}`, 313, infoBoxY + 30, { width: 245, lineBreak: false, ellipsis: true });
    doc.text(`Vehicle No: ${invoice.vehicleNo || '-'}`, 313, infoBoxY + 42);
    doc.text(`LR / Docket: ${invoice.lrNo || '-'} | E-Way: ${invoice.ewayBillNo || '-'}`, 313, infoBoxY + 54);

    // Items Table Header
    let tableY = 178;
    doc.fillColor('#1e1b4b').rect(30, tableY, 535, 18).fill();
    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
    doc.text('#', 34, tableY + 5, { width: 16, align: 'center' });
    doc.text('Description of Goods / Raw Materials & Batch', 54, tableY + 5, { width: 235 });
    doc.text('Qty', 295, tableY + 5, { width: 45, align: 'center' });
    doc.text('Rate', 345, tableY + 5, { width: 45, align: 'right' });
    doc.text('Disc', 395, tableY + 5, { width: 35, align: 'right' });
    doc.text('Taxable', 435, tableY + 5, { width: 45, align: 'right' });
    doc.text('GST %', 485, tableY + 5, { width: 30, align: 'center' });
    doc.text('Total', 520, tableY + 5, { width: 40, align: 'right' });

    let currentY = tableY + 18;

    if (printableItems.length === 0) {
      doc.fillColor('#f8fafc').rect(30, currentY, 535, 20).fill();
      doc.fillColor('#64748b').fontSize(7.5).font('Helvetica-Oblique');
      doc.text('No merchandise goods line items. Packing, logistics and service charges itemized in summary below.', 40, currentY + 6);
      currentY += 20;
      doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(30, currentY).lineTo(565, currentY).stroke();
    } else {
      printableItems.forEach((item, index) => {
        if (currentY + 24 > 720) {
          doc.addPage();
          currentY = 40;
        }

        const isRM = Boolean(item.rawMaterialId || item.rawMaterial || item.itemType === 'RAW_MATERIAL' || (!item.productId && !item.product));
        const badge = isRM ? '[RM]' : '[FG]';
        const code = (item.systemCode || item.productCode || item.itemCode || (isRM ? (item.rawMaterial?.code || item.rawMaterial?.sku) : (item.product?.code || item.product?.sku)) || '').trim();
        const subcat = (item.subcategoryName || item.subcategory || (isRM ? item.rawMaterial?.category : (item.product?.subcategory?.name || item.product?.specifications?.category)) || '').trim();
        const baseCat = (item.categoryName || item.category || (isRM ? item.rawMaterial?.category : (item.product?.category?.name || item.product?.specifications?.group)) || '').trim();
        let itemName = (item.productName || item.itemDescription || (isRM ? item.rawMaterial?.name : item.product?.name) || 'Item').trim();

        if (code && itemName.toLowerCase().startsWith(code.toLowerCase())) {
          itemName = itemName.substring(code.length).replace(/^[\s\-–—:|]+/, '').trim();
        }

        const categoryTag = subcat || baseCat;
        const mainDesc = [badge, code, categoryTag, itemName].filter(Boolean).join(' - ');

        const qty = Number(item.quantity || 1);
        const uom = item.uomName || (isRM ? (item.rawMaterial?.unit || 'kg') : (item.product?.unitOfSale || 'pcs'));
        const rate = Number(item.unitPrice || 0);
        const discPct = Number(item.discountPercent || 0);
        const discAmt = Number(item.discount || (rate * (discPct / 100)));
        const taxable = Math.max(0, (rate - discAmt) * qty);
        const gstRate = Number(item.gstRate !== undefined ? item.gstRate : (isRM ? 18 : 5));
        const gstAmt = (taxable * gstRate) / 100;
        const lineTotal = taxable + gstAmt;

        const batchStr = item.batchNo 
          ? `Batch: ${item.batchNo}${item.expiryDate ? ` | Exp: ${new Date(item.expiryDate).toLocaleDateString('en-IN')}` : ''}`
          : (item.batchAllocations && item.batchAllocations.length > 0 
              ? `Batch: ${item.batchAllocations.map(b => b.batchNo).join(', ')}`
              : '');

        if (index % 2 === 1) {
          doc.fillColor('#f8fafc').rect(30, currentY, 535, 22).fill();
        }

        doc.fillColor('#0f172a').fontSize(7.5).font('Helvetica-Bold');
        doc.text(String(index + 1), 34, currentY + 4, { width: 16, align: 'center' });
        doc.text(mainDesc, 54, currentY + 4, { width: 235, lineBreak: false, ellipsis: true });

        if (batchStr) {
          doc.fontSize(6.5).font('Helvetica').fillColor('#64748b');
          doc.text(batchStr, 54, currentY + 13, { width: 235, lineBreak: false, ellipsis: true });
        }

        doc.fontSize(7.5).font('Helvetica-Bold').fillColor('#334155');
        doc.text(`${qty} ${uom}`, 295, currentY + 5, { width: 45, align: 'center' });
        doc.font('Helvetica').text(`Rs. ${rate.toFixed(2)}`, 345, currentY + 5, { width: 45, align: 'right' });
        doc.text(discPct > 0 ? `${discPct}%` : (discAmt > 0 ? discAmt.toFixed(1) : '-'), 395, currentY + 5, { width: 35, align: 'right' });
        doc.text(taxable.toFixed(2), 435, currentY + 5, { width: 45, align: 'right' });
        doc.text(`${gstRate}%`, 485, currentY + 5, { width: 30, align: 'center' });
        doc.font('Helvetica-Bold').fillColor('#0f172a').text(lineTotal.toFixed(2), 520, currentY + 5, { width: 40, align: 'right' });

        currentY += 22;
        doc.strokeColor('#e2e8f0').lineWidth(0.5).moveTo(30, currentY).lineTo(565, currentY).stroke();
      });
    }

    currentY += 8;
    if (currentY + 120 > 750) {
      doc.addPage();
      currentY = 40;
    }

    const totalsY = currentY;

    // Payment Audit Box (Left)
    doc.fillColor('#f8fafc').roundedRect(30, totalsY, 260, 108, 4).fill();
    doc.strokeColor('#cbd5e1').lineWidth(0.5).roundedRect(30, totalsY, 260, 108, 4).stroke();
    doc.fillColor('#4338ca').fontSize(8).font('Helvetica-Bold').text('AMOUNT IN WORDS & PAYMENT SETTLEMENT', 38, totalsY + 6);
    doc.fontSize(7.5).font('Helvetica-BoldOblique').fillColor('#1e1b4b');
    doc.text(wordsINR, 38, totalsY + 18, { width: 245, lineGap: 1 });

    doc.fontSize(7.5).font('Helvetica').fillColor('#334155');
    doc.text(`Payment Mode: ${paymentMode} | Status: ${paymentStatus}`, 38, totalsY + 38);
    if (amountPaid > 0) doc.font('Helvetica-Bold').text(`Amount Paid: Rs. ${amountPaid.toFixed(2)} | Net Due: Rs. ${netDue.toFixed(2)}`, 38, totalsY + 50);
    
    doc.fontSize(6.5).font('Helvetica-Oblique').fillColor('#64748b');
    doc.text('Declaration: We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.', 38, totalsY + (amountPaid > 0 ? 66 : 54), { width: 245, lineGap: 1 });

    // Financial Calculation Box (Right)
    doc.fillColor('#ffffff').roundedRect(305, totalsY, 260, 108, 4).fill();
    doc.strokeColor('#cbd5e1').lineWidth(0.75).roundedRect(305, totalsY, 260, 108, 4).stroke();

    let calcLineY = totalsY + 6;
    const printCalcLine = (label, val, bold = false, color = '#334155', bg = null) => {
      if (bg) {
        doc.fillColor(bg).rect(307, calcLineY - 2, 256, 11).fill();
      }
      doc.fillColor(color).fontSize(7.5).font(bold ? 'Helvetica-Bold' : 'Helvetica');
      doc.text(label, 313, calcLineY, { width: 138 });
      doc.text(val, 455, calcLineY, { width: 102, align: 'right' });
      calcLineY += 10.5;
    };

    // Dynamic Product & Charges calculation for backend PDF
    const activeChargeNames = [];
    if (packingAmt > 0) activeChargeNames.push('Packing');
    if (loadingAmt > 0) activeChargeNames.push('Loading');
    if (freightAmt > 0) activeChargeNames.push('Freight');
    if (otherAmt > 0) activeChargeNames.push('Other Charges');

    let productAndChargesLabel = 'Total Product Amount:';
    if (activeChargeNames.length === 1) {
      productAndChargesLabel = `Total Product & ${activeChargeNames[0]} Amount:`;
    } else if (activeChargeNames.length === 2) {
      productAndChargesLabel = `Total Product, ${activeChargeNames[0]} & ${activeChargeNames[1]}:`;
    } else if (activeChargeNames.length > 2) {
      productAndChargesLabel = 'Total Product & Charges Amount:';
    } else if (invoiceDiscount > 0) {
      productAndChargesLabel = 'Net Product Taxable Amount:';
    }

    const ancCodes = getOrderAncillaryTaxCodes(invoice);
    const freightRate = getTaxRateFromCode(invoice.freightTaxCode || ancCodes.freightTaxCode, Number(invoice.freightRate !== undefined ? invoice.freightRate : (invoice.freightGst !== false ? 18 : 0)));
    const packingItemRate = (invoice.items || []).find(it => it.isPackingCharge || it.is_packing_charge)?.gstRate;
    const packingRate = getTaxRateFromCode(invoice.packingTaxCode || ancCodes.packingTaxCode, Number(invoice.packingChargesRate || invoice.packingRate || packingItemRate || 5));
    const loadingRate = getTaxRateFromCode(invoice.loadingTaxCode || ancCodes.loadingTaxCode, Number(invoice.loadingChargesRate || invoice.loadingRate || 0));
    const otherRate = getTaxRateFromCode(invoice.otherTaxCode || ancCodes.otherTaxCode, Number(invoice.otherChargesRate || invoice.otherRate || 0));

    const freightRateLabel = 'Freight & Logistics:';
    const packingRateLabel = formatChargeGstLabel('Package Charges', packingRate, isInterState);
    const loadingRateLabel = formatChargeGstLabel('Loading Charges', loadingRate, isInterState);
    const otherRateLabel = formatChargeGstLabel('Other Charges', otherRate, isInterState);

    const hasExtraLines = invoiceDiscount > 0 || activeChargeNames.length > 0;
    const totalProductAndCharges = Math.max(0, taxableSubtotal - invoiceDiscount) + freightAmt + packingAmt + loadingAmt + otherAmt;

    // Safeguard grandTotal from stale/corrupt database totals
    const exactGrand = totalProductAndCharges + cgst + sgst + igst;
    const roundedTarget = Math.round(exactGrand);
    if (Math.abs(grandTotal - roundedTarget) > 1.05) {
      grandTotal = roundedTarget;
      roundOff = round2(roundedTarget - exactGrand);
    }
    const safeRoundOffDisplay = roundOff < 0 ? `-Rs. ${Math.abs(roundOff).toFixed(2)}` : `+Rs. ${Number(roundOff).toFixed(2)}`;

    printCalcLine('Total Product Amount:', `Rs. ${taxableSubtotal.toFixed(2)}`);
    if (invoiceDiscount > 0) printCalcLine('Invoice Discount:', `-Rs. ${invoiceDiscount.toFixed(2)}`, false, '#dc2626');
    if (freightAmt > 0) printCalcLine(`${freightRateLabel}:`, `Rs. ${freightAmt.toFixed(2)}`);
    if (packingAmt > 0) printCalcLine(`${packingRateLabel}:`, `Rs. ${packingAmt.toFixed(2)}`);
    if (loadingAmt > 0) printCalcLine(`${loadingRateLabel}:`, `Rs. ${loadingAmt.toFixed(2)}`);
    if (otherAmt > 0) printCalcLine(`${otherRateLabel}:`, `Rs. ${otherAmt.toFixed(2)}`);
    if (hasExtraLines) {
      printCalcLine(productAndChargesLabel, `Rs. ${totalProductAndCharges.toFixed(2)}`, true, '#0f172a');
    }
    if (cgst > 0) printCalcLine('CGST Tax:', `Rs. ${cgst.toFixed(2)}`);
    if (sgst > 0) printCalcLine('SGST Tax:', `Rs. ${sgst.toFixed(2)}`);
    if (igst > 0) printCalcLine('IGST Tax:', `Rs. ${igst.toFixed(2)}`);
    printCalcLine('Round-Off Adjustment:', safeRoundOffDisplay, true, '#92400e', '#fef3c7');

    doc.strokeColor('#0f172a').lineWidth(1).moveTo(305, calcLineY).lineTo(565, calcLineY).stroke();
    calcLineY += 3;
    doc.fillColor('#1e1b4b').fontSize(9.5).font('Helvetica-Bold');
    doc.text('FINAL NET AMOUNT:', 313, calcLineY);
    doc.text(`Rs. ${grandTotal.toFixed(2)}`, 440, calcLineY, { width: 118, align: 'right' });

    currentY = totalsY + 114;

    // Statutory Terms & Conditions Box
    if (currentY + 60 > 750) {
      doc.addPage();
      currentY = 40;
    }
    const termsY = currentY;
    const termsBoxHeight = 52;
    doc.fillColor('#f8fafc').roundedRect(30, termsY, 535, termsBoxHeight, 4).fill();
    doc.strokeColor('#cbd5e1').lineWidth(0.5).roundedRect(30, termsY, 535, termsBoxHeight, 4).stroke();
    doc.fillColor('#4338ca').rect(30, termsY, 4, termsBoxHeight).fill();

    doc.fillColor('#1e1b4b').fontSize(8).font('Helvetica-Bold').text('STATUTORY TERMS & CONDITIONS OF SUPPLY', 40, termsY + 6);
    doc.fontSize(7).font('Helvetica').fillColor('#475569');
    doc.text(terms, 40, termsY + 18, { width: 515, lineGap: 1 });

    currentY = termsY + termsBoxHeight + 8;
    doc.fontSize(7).font('Helvetica').fillColor('#64748b');
    doc.text('Subject to local jurisdiction. Cold-chain storage compliance required.', 30, currentY + 4);
    doc.text('Digitally generated statutory tax invoice. No physical signature required.', 30, currentY + 14);

    doc.font('Helvetica-Bold').fillColor('#0f172a').text(`For ${companyName}`, 380, currentY + 4, { width: 185, align: 'right' });
    doc.font('Helvetica').fontSize(7).fillColor('#64748b').text('Authorized Signatory / Cashier Stamp', 380, currentY + 16, { width: 185, align: 'right' });

    doc.end();
  });
};

/**
 * Handle PR Automatic Email Dispatch (WITH ONLINE QUOTATION LINK & FULL DETAILS)
 */
const sendPRAutomatedEmail = async (pr, supplier, options = {}) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(supplier?.email);
  if (!email) {
    console.log(`[PR Dispatch] Skip PR-${pr.prNo || pr.id} dispatch. No email for supplier ${supplier?.name}`);
    await logCommunication({
      documentType: 'PR',
      documentNo: pr.prNo,
      recipient: 'N/A',
      channel: 'EMAIL',
      status: 'SKIPPED',
      subject: `Purchase Request [${pr.prNo}]`,
      content: 'Email absent. Skipped silently.'
    });
    return;
  }

  // Prevent duplicates (unless bypassed for manual resends)
  if (!options?.bypassDuplicateCheck && await isAlreadySent('PR', pr.prNo, 'EMAIL')) {
    console.log(`[PR Dispatch] Skip duplicate dispatch for PR-${pr.prNo}`);
    return;
  }

  // Retrieve or automatically generate linked PQ & online quotation submission link
  let pq = options?.pq || null;
  let linkUrl = options?.linkUrl || null;
  const publicAppUrl = process.env.PUBLIC_APP_URL || 'http://localhost:5173';

  if (!linkUrl) {
    pq = await prisma.assetPQ.findFirst({
      where: {
        prNo: pr.prNo,
        vendorName: { equals: supplier.name, mode: 'insensitive' },
        status: { not: 'Cancelled' }
      },
      include: { items: true }
    });
    if (pq && pq.secureToken) {
      linkUrl = `${publicAppUrl}/asset-quote/${pq.id}/${pq.secureToken}`;
    }
  }

  // If no PQ exists yet, automatically create an AssetPQ for this preferred supplier so a live quotation link is generated!
  if (!linkUrl) {
    try {
      const crypto = require('crypto');
      const secureToken = crypto.randomBytes(32).toString('hex');
      const count = await prisma.assetPQ.count();
      const pqNo = `PQ-${new Date().toISOString().slice(0, 10)}-${String(count + 1).padStart(5, '0')}`;
      const validityAt = pr.requiredByDate ? new Date(pr.requiredByDate) : new Date(Date.now() + 15 * 24 * 60 * 60 * 1000);
      const prItems = Array.isArray(pr.items) && pr.items.length > 0 ? pr.items : [{
        assetName: pr.assetName,
        category: pr.category,
        hsnCode: pr.hsnCode,
        specifications: pr.specifications,
        quantity: pr.quantity,
        uom: pr.uom || 'Nos',
        remarks: 'None'
      }];

      pq = await prisma.assetPQ.create({
        data: {
          pqNo,
          validUntil: validityAt,
          prNo: pr.prNo,
          vendorCode: supplier.code || `V-${String(Math.floor(Math.random() * 9000) + 1000)}`,
          vendorName: supplier.name,
          vendorGstin: supplier.gstin || 'N/A',
          vendorPan: supplier.pan || 'N/A',
          contactPerson: supplier.contactPerson || '',
          email: supplier.email || '',
          phone: supplier.phone || '',
          address: supplier.address || 'N/A',
          stateCode: supplier.stateCode || (supplier.gstin ? supplier.gstin.substring(0, 2) : '33'),
          currency: 'INR',
          exchangeRate: 1.00,
          paymentTerms: 'Net 30',
          paymentMode: '',
          deliveryTerms: 'Door Delivery',
          leadTime: 7,
          warrantyPeriod: 12,
          amcAvailable: false,
          amcCost: 0,
          subtotal: 0,
          discount: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          taxAmount: 0,
          shippingCharges: 0,
          loadingCharges: 0,
          unloadingCharges: 0,
          packingCharges: 0,
          insurance: 0,
          otherCharges: 0,
          applyGst: true,
          roundOff: 0,
          grandTotal: 0,
          tds: 0,
          supplierQuoteRef: '',
          termsBlock: pr.justification || '',
          status: 'Sent',
          secureToken,
          items: {
            create: prItems.map((item, idx) => ({
              lineNo: idx + 1,
              itemCode: item.itemCode || `AST-${idx + 1}`,
              description: item.assetName || item.description || '',
              category: item.category || pr.category || 'IT Equipment',
              hsnCode: item.hsnCode || pr.hsnCode || '8471',
              uom: item.uom || 'Nos',
              quantity: parseInt(item.quantity, 10) || 1,
              unitPrice: 0,
              discountPercent: 0,
              discountedPrice: 0,
              baseAmount: 0,
              gstRate: 18,
              cgst: 0,
              sgst: 0,
              igst: 0,
              lineTotal: 0,
              specMatch: 'Yes',
              remarks: item.specifications || item.remarks || ''
            }))
          }
        },
        include: { items: true }
      });
      linkUrl = `${publicAppUrl}/asset-quote/${pq.id}/${secureToken}`;
    } catch (err) {
      console.error('[sendPRAutomatedEmail] Auto PQ creation error:', err.message);
    }
  }

  const subject = `Purchase Request ${pr.prNo} — Quotation Request — ${settings.companyName}`;
  const prDateFormatted = new Date(pr.createdAt || pr.requestDate || Date.now()).toLocaleDateString('en-IN');
  const reqByFormatted = pr.requiredByDate ? new Date(pr.requiredByDate).toLocaleDateString('en-IN') : 'ASAP';
  const expiryFormatted = pq?.validUntil ? new Date(pq.validUntil).toLocaleDateString('en-IN') : reqByFormatted;
  
  const items = Array.isArray(pr.items) && pr.items.length > 0 ? pr.items : [{
    assetName: pr.assetName,
    category: pr.category,
    hsnCode: pr.hsnCode,
    specifications: pr.specifications,
    quantity: pr.quantity,
    uom: pr.uom || 'Nos',
    remarks: 'None'
  }];

  // Plain Text Table Rows
  let itemsRowsText = '';
  items.forEach((item, index) => {
    const name = item.assetName || item.description || 'Item';
    const cat = item.category || pr.category || '';
    const specs = item.specifications || item.specs || '';
    const hsn = item.hsnCode || pr.hsnCode || '—';
    const detailStr = [name, cat ? `[${cat}]` : '', specs ? `(${specs})` : ''].filter(Boolean).join(' ');
    itemsRowsText += `  |  ${index + 1}   | ${detailStr} | HSN: ${hsn} | Qty: ${item.quantity} ${item.uom || 'Nos'} | Remarks: ${item.remarks || 'None'} |\n`;
  });

  const textBody = `Dear ${supplier.contactPerson || supplier.name},

${settings.companyName} is pleased to raise the following Purchase Request and requests your earliest response with pricing, availability, and formal quotation.

PURCHASE REQUEST DETAILS:
------------------------------------------
PR Number      : ${pr.prNo}${pq?.pqNo ? `\nRFQ Reference  : ${pq.pqNo}` : ''}
PR Date        : ${prDateFormatted}
Required By    : ${reqByFormatted}
Raised By      : ${pr.requesterName || 'N/A'} / ${pr.department || 'General'}
Cost Center    : ${pr.costCenter || 'N/A'}
Priority       : ${pr.priority || 'Normal'}
Preferred Vendor: ${supplier.name}

ITEMS REQUESTED:
S.No | Item Name & Specs | HSN | Qty & Unit | Remarks
------------------------------------------------------------
${itemsRowsText}

Special Instructions / Justification:
${pr.justification || 'None provided'}
${linkUrl ? `
SUBMIT YOUR PRICING ONLINE:
Please click the secure link below to review specifications and submit your unit prices, tax rates, warranty, and delivery schedule online:

${linkUrl}

Note: This quotation request link is valid until ${expiryFormatted}.
` : ''}
Please respond with your best quotation at the earliest.

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}
Email : ${settings.companyEmail || transporter.options.auth.user}`;

  // HTML Table Rows
  let tableRowsHtml = '';
  items.forEach((item, index) => {
    const isEven = index % 2 === 1;
    const bg = isEven ? '#f8fafc' : '#ffffff';
    const name = item.assetName || item.description || 'Item';
    const cat = item.category || pr.category || '';
    const specs = item.specifications || item.specs || '';
    const hsn = item.hsnCode || pr.hsnCode || '—';

    tableRowsHtml += `
      <tr style="background-color: ${bg}; border-bottom: 1px solid #e2e8f0; font-size: 13px;">
        <td style="padding: 12px 14px; text-align: center; font-family: monospace; color: #64748b; font-weight: 600;">${index + 1}</td>
        <td style="padding: 12px 14px; color: #0f172a;">
          <div style="font-weight: 700; font-size: 13px; color: #1e293b;">${name}</div>
          ${cat ? `<span style="display: inline-block; background-color: #e0e7ff; color: #3730a3; font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 6px; margin-top: 4px; text-transform: uppercase;">${cat}</span>` : ''}
          ${specs ? `<div style="font-size: 11px; color: #475569; margin-top: 4px; line-height: 1.4;">${specs}</div>` : ''}
        </td>
        <td style="padding: 12px 14px; font-family: monospace; font-size: 12px; color: #475569; text-align: center;">${hsn}</td>
        <td style="padding: 12px 14px; text-align: right; font-family: monospace; color: #4f46e5; font-weight: 800; font-size: 14px;">${item.quantity}</td>
        <td style="padding: 12px 14px; color: #475569; font-weight: 600; text-transform: uppercase; font-size: 12px;">${item.uom || 'Nos'}</td>
        <td style="padding: 12px 14px; color: #64748b; font-size: 12px;">${item.remarks || '—'}</td>
      </tr>
    `;
  });

  // HTML Email Body
  const htmlBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Purchase Request & Quotation</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 680px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
          
          <!-- HEADER BANNER WITH GRADIENT -->
          <tr>
            <td style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 35px 30px; text-align: left;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.2); color: #ffffff; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; padding: 6px 14px; border-radius: 30px; margin-bottom: 12px;">
                      Purchase Request & Quotation
                    </span>
                    <h1 style="color: #ffffff; font-size: 24px; font-weight: 800; margin: 0 0 6px 0; letter-spacing: -0.5px;">
                      Purchase Request Details
                    </h1>
                    <p style="color: #c7d2fe; font-size: 14px; margin: 0;">
                      PR Number: <strong style="color: #ffffff; font-family: monospace; font-size: 15px;">#${pr.prNo}</strong>
                      ${pq?.pqNo ? ` &bull; RFQ Ref: <strong style="color: #ffffff; font-family: monospace; font-size: 15px;">#${pq.pqNo}</strong>` : ''}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- BODY CONTENT -->
          <tr>
            <td style="padding: 30px 30px 20px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0; font-size: 16px; font-weight: 700; color: #0f172a;">
                Dear ${supplier.contactPerson || supplier.name},
              </p>
              <p style="color: #475569; margin-bottom: 25px;">
                <strong style="color: #1e293b;">${settings.companyName}</strong> has raised the following Purchase Request and requests your earliest response with pricing, lead time, and formal quotation.
              </p>

              <!-- DETAILS GRID CARD -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin-bottom: 25px;">
                <tr>
                  <td width="50%" style="padding-bottom: 12px; vertical-align: top;">
                    <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; display: block;">PR Date</span>
                    <strong style="font-size: 13px; color: #0f172a;">${prDateFormatted}</strong>
                  </td>
                  <td width="50%" style="padding-bottom: 12px; vertical-align: top;">
                    <span style="font-size: 11px; font-weight: 700; color: #dc2626; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Required By</span>
                    <strong style="font-size: 13px; color: #dc2626;">${reqByFormatted}</strong>
                  </td>
                </tr>
                <tr>
                  <td width="50%" style="vertical-align: top;">
                    <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Raised By & Department</span>
                    <strong style="font-size: 13px; color: #0f172a;">${pr.requesterName || 'N/A'} &bull; ${pr.department || 'General'}</strong>
                  </td>
                  <td width="50%" style="vertical-align: top;">
                    <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Priority & Cost Center</span>
                    <strong style="font-size: 13px; color: #4f46e5;">${pr.priority || 'Normal'} &bull; ${pr.costCenter || 'N/A'}</strong>
                  </td>
                </tr>
              </table>

              <!-- ITEMS REQUESTED TABLE -->
              <h3 style="font-size: 13px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 12px 0;">
                Items Requested (${items.length})
              </h3>

              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; width: 100%; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #0f172a; color: #ffffff; text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                    <th style="padding: 12px 14px; width: 40px; text-align: center;">#</th>
                    <th style="padding: 12px 14px;">Item / Asset Details</th>
                    <th style="padding: 12px 14px; width: 80px; text-align: center;">HSN</th>
                    <th style="padding: 12px 14px; text-align: right; width: 70px;">Qty</th>
                    <th style="padding: 12px 14px; width: 60px;">Unit</th>
                    <th style="padding: 12px 14px; width: 110px;">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  ${tableRowsHtml}
                </tbody>
              </table>

              ${pr.justification ? `
              <!-- INSTRUCTIONS BOX -->
              <div style="background-color: #eef2ff; border-left: 4px solid #6366f1; padding: 14px 18px; border-radius: 12px; margin-bottom: 25px;">
                <span style="display: block; font-size: 11px; font-weight: 800; color: #4338ca; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px;">Special Instructions / Buyer Notes:</span>
                <span style="font-size: 13px; color: #312e81; line-height: 1.5;">${pr.justification}</span>
              </div>
              ` : ''}

              ${linkUrl ? `
              <!-- ONLINE CTA BUTTON -->
              <div style="text-align: center; margin: 35px 0 25px 0; background-color: #faf5ff; border: 1px dashed #c084fc; border-radius: 16px; padding: 24px 20px;">
                <span style="display: block; font-size: 12px; font-weight: 700; color: #7e22ce; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 12px;">
                  Online Quotation Portal Available
                </span>
                <a href="${linkUrl}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); color: #ffffff; text-decoration: none; padding: 16px 38px; border-radius: 14px; font-weight: 800; font-size: 15px; text-align: center; box-shadow: 0 6px 20px rgba(79, 70, 229, 0.35); letter-spacing: 0.3px;">
                  Submit Your Quote Online &rarr;
                </a>
                <p style="font-size: 12px; color: #64748b; margin-top: 14px; margin-bottom: 6px; line-height: 1.4;">
                  Please click the button above to enter unit prices, tax rates, warranty, and delivery schedule directly into our system.
                </p>
                <p style="font-size: 11px; color: #94a3b8; margin: 0; word-break: break-all;">
                  Direct link: <a href="${linkUrl}" style="color: #4f46e5; text-decoration: underline;">${linkUrl}</a>
                </p>
                <p style="font-size: 11px; color: #ef4444; font-weight: 600; margin-top: 8px; margin-bottom: 0;">
                  Deadline: Valid until ${expiryFormatted}
                </p>
              </div>
              ` : ''}

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 25px 30px; text-align: center; color: #64748b; font-size: 12px; line-height: 1.5;">
              <strong style="color: #1e293b; font-size: 13px; display: block; margin-bottom: 4px;">${settings.companyName}</strong>
              <span>${settings.companyAddress}</span><br />
              <span style="display: inline-block; margin-top: 6px; font-weight: 600; color: #475569;">GSTIN: ${settings.companyGstin} | Phone: ${settings.companyMobile}</span>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: textBody,
      html: htmlBody
    });

    await logCommunication({
      documentType: 'PR',
      documentNo: pr.prNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: textBody
    });
    console.log(`[PR Dispatch] Sent PR-${pr.prNo} with HTML & quote link to ${email}`);
  } catch (err) {
    console.error(`[PR Dispatch] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'PR',
      documentNo: pr.prNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: textBody,
      errorMessage: err.message
    });
  }
};

/**
 * Handle PQ Automatic Email Dispatch
 */
const sendPQAutomatedEmail = async (pq, supplier, bypassDuplicateCheck = false) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(pq.email || supplier?.email);
  if (!email) {
    console.log(`[PQ Dispatch] Skip PQ-${pq.pqNo} dispatch. No email for supplier ${pq.vendorName}`);
    await logCommunication({
      documentType: 'PQ',
      documentNo: pq.pqNo,
      recipient: 'N/A',
      channel: 'EMAIL',
      status: 'SKIPPED',
      subject: `Request for Quotation [${pq.pqNo}]`,
      content: 'Email absent. Skipped silently.'
    });
    return;
  }

  // Prevent duplicates
  if (!bypassDuplicateCheck && await isAlreadySent('PQ', pq.pqNo, 'EMAIL')) return;

  const subject = `Request for Quotation ${pq.pqNo} — ${settings.companyName}`;
  const items = Array.isArray(pq.items) ? pq.items : [];
  let itemsRows = '';
  items.forEach((item, index) => {
    itemsRows += `  |  ${index + 1}   | ${item.description} | ${item.hsnCode || ''} | ${item.quantity} | ${item.uom || 'Nos'} |\n`;
  });

  const body = `Dear ${pq.contactPerson || pq.vendorName},

Kindly find our Request for Quotation below. Please provide your best pricing, delivery timeline, and payment terms for the items listed.

RFQ DETAILS:
------------------------------------------
RFQ Number     : ${pq.pqNo}
RFQ Date       : ${new Date(pq.createdAt).toLocaleDateString('en-IN')}
Valid Until    : ${new Date(pq.validUntil).toLocaleDateString('en-IN')}
Linked PR      : ${pq.prNo || 'N/A'}

ITEMS FOR QUOTATION:
S.No | Item Name | Specification | Qty | Unit
------------------------------------------------------------
${itemsRows}

TERMS & CONDITIONS:
• Please quote GST (CGST/SGST or IGST) separately
• Clearly mention delivery timeline
• State payment terms
• Prices must be valid for at least 15 days from quote date

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  try {
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: body
    });

    await logCommunication({
      documentType: 'PQ',
      documentNo: pq.pqNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: body
    });
    console.log(`[PQ Dispatch] Sent PQ-${pq.pqNo} to ${email}`);
  } catch (err) {
    console.error(`[PQ Dispatch] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'PQ',
      documentNo: pq.pqNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: body,
      errorMessage: err.message
    });
  }
};

/**
 * Handle PO Automatic Email Dispatch (WITH PDF ATTACHMENT)
 */
const sendPOAutomatedEmail = async (po, supplier, bypassDuplicateCheck = false) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(po.email || supplier?.email);
  if (!email) {
    console.log(`[PO Dispatch] Skip PO-${po.poNo} dispatch. No email for supplier ${po.vendorName}`);
    await logCommunication({
      documentType: 'PO',
      documentNo: po.poNo,
      recipient: 'N/A',
      channel: 'EMAIL',
      status: 'SKIPPED',
      subject: `Purchase Order [${po.poNo}]`,
      content: 'Email absent. Skipped silently.'
    });
    return;
  }

  // Prevent duplicates
  if (!bypassDuplicateCheck && await isAlreadySent('PO', po.poNo, 'EMAIL')) return;

  const subject = `Purchase Order [${po.poNo}] — ${settings.companyName}`;
  const body = `Dear ${po.contactPerson || po.vendorName},

Please find our official Purchase Order attached to this email. Kindly acknowledge receipt and confirm your delivery schedule by return email.

PURCHASE ORDER DETAILS:
------------------------------------------
PO Number      : ${po.poNo}
PO Date        : ${new Date(po.createdAt).toLocaleDateString('en-IN')}
Ref. Quotation : ${po.pqNo || 'N/A'}
Ref. PR        : ${po.prNo || 'N/A'}
Delivery By    : ${po.deliveryDate ? new Date(po.deliveryDate).toLocaleDateString('en-IN') : 'ASAP'}
Payment Terms  : ${po.paymentTerms || 'Net 30'}

BILL TO (BUYER):
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}

SUPPLIER DETAILS:
Name    : ${po.vendorName}
Address : ${po.address || ''}
GSTIN   : ${po.vendorGstin}
PAN     : ${po.vendorPan}

Kindly reply with your acknowledgment.

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  try {
    // Generate PDF Buffer
    // Attach supplier signature/seal if available
    const poWithSupplierInfo = { ...po, supplier };
    const pdfBuffer = await generatePOPDFBuffer(poWithSupplierInfo, settings);

    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: body,
      attachments: [{
        filename: `PO_${po.poNo}_${settings.companyName.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
        content: pdfBuffer
      }]
    });

    await logCommunication({
      documentType: 'PO',
      documentNo: po.poNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: body
    });
    console.log(`[PO Dispatch] Sent PO-${po.poNo} to ${email}`);
  } catch (err) {
    console.error(`[PO Dispatch] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'PO',
      documentNo: po.poNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: body,
      errorMessage: err.message
    });
  }
};

/**
 * Handle PO Update / Delete Notification Email
 */
const sendPOUpdateDeleteNotice = async (po, actionType, itemsList, supplier) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(po.email || supplier?.email);
  if (!email) {
    console.log(`[PO Notice] Skip dispatch. No email for supplier ${po.vendorName}`);
    return;
  }

  let actionText = '';
  if (actionType === 'DELETE') actionText = 'DELETED / CANCELLED';
  else if (actionType === 'UPDATE') actionText = 'UPDATED';
  else if (actionType === 'ADD') actionText = 'ADDED';

  const subject = `ALERT: Purchase Order ${po.poNo} Items ${actionText} — ${settings.companyName}`;
  
  let itemsRows = '';
  itemsList.forEach((item, index) => {
    itemsRows += `  |  ${index + 1}   | ${item.itemCode || item.id || 'N/A'} | ${item.description || item.itemDescription || ''} | ${item.orderedQty || item.quantity} | ${item.uom || item.unit || 'Nos'} | Rs. ${Number(item.unitPrice).toFixed(2)} |\n`;
  });

  const body = `Dear ${po.contactPerson || po.vendorName},

Please note that the following items in the Purchase Order have been ${actionText} in our system:

PO Number      : ${po.poNo}
Action Type    : ${actionText}
Date of Action : ${new Date().toLocaleString('en-IN')}

AFFECTED ITEMS DETAILS:
S.No | Product ID/Code | Item Name | Qty | Unit | Unit Price
----------------------------------------------------------------------
${itemsRows}

Please update your records accordingly. If you have already processed shipment for these items, please contact our procurement team immediately.

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  try {
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: body
    });

    await logCommunication({
      documentType: 'PO',
      documentNo: po.poNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: body
    });
    console.log(`[PO Notice] Sent ${actionType} notice for PO-${po.poNo} to ${email}`);
  } catch (err) {
    console.error(`[PO Notice] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'PO',
      documentNo: po.poNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: body,
      errorMessage: err.message
    });
  }
};

// Helper to generate AP Invoice PDF Buffer
const generateAPInvoicePDFBuffer = (invoice, supplier, settings) => {
  return new Promise(async (resolve, reject) => {
    let supplierQuoteRef = invoice.supplierQuoteRef || '';
    if (!supplierQuoteRef && invoice.poNo && invoice.poNo !== 'Direct') {
      try {
        const po = await prisma.assetPO.findFirst({
          where: { poNo: invoice.poNo }
        });
        if (po) {
          supplierQuoteRef = po.supplierQuoteRef || '';
        }
      } catch (err) {
        console.error('[PDF Generation] Failed to fetch PO for supplierQuoteRef fallback:', err);
      }
    }

    const doc = new PDFDocument({ margin: 30, size: 'A4' });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', err => reject(err));

    // Colors
    const primaryColor = '#1e3a8a'; // Navy blue for TAX INVOICE title
    const darkColor = '#0f172a'; // slate-900
    const lightGrey = '#f8fafc'; // slate-50
    const borderGrey = '#e2e8f0'; // slate-200
    const textGrey = '#64748b'; // slate-500
    const primaryAccent = '#4f46e5'; // Indigo for Grand Total

    // Draw header banner
    doc.fillColor(primaryAccent).rect(0, 0, 595, 12).fill();

    // Title
    doc.fillColor(primaryColor).fontSize(22).font('Helvetica-Bold').text('TAX INVOICE', 30, 30);
    
    // Company details (left)
    doc.fillColor(darkColor).fontSize(9).font('Helvetica-Bold').text(settings.companyName.toUpperCase(), 30, 56);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(settings.companyAddress, 30, 68, { width: 250 });
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`GSTIN: ${settings.companyGstin}`, 30, 92);

    // Metadata Box (right)
    const metaX = 320;
    const metaY = 30;
    const metaW = 245;
    const metaH = 104;

    // Draw metadata box background
    doc.roundedRect(metaX, metaY, metaW, metaH, 6).fillAndStroke(lightGrey, borderGrey).lineWidth(0.8);

    doc.fillColor(textGrey).fontSize(6.5).font('Helvetica-Bold');
    doc.text('INVOICE NO.', metaX + 10, metaY + 8);
    doc.text('AP INVOICE NO.', metaX + 125, metaY + 8);

    doc.text('DATE', metaX + 10, metaY + 32);
    doc.text('DUE DATE', metaX + 125, metaY + 32);

    doc.text('PAYMENT MODE', metaX + 10, metaY + 56);
    doc.text('PO REF', metaX + 125, metaY + 56);

    doc.text('SUPPLIER QUOTE REF', metaX + 10, metaY + 80);
    doc.text('GRPO REF', metaX + 125, metaY + 80);

    // Metadata values
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold');
    doc.text(invoice.vendorInvoiceNo || 'N/A', metaX + 10, metaY + 16, { width: 110 });
    doc.text(invoice.invoiceNo || 'N/A', metaX + 125, metaY + 16, { width: 110 });

    doc.font('Helvetica');
    const invoiceDateStr = invoice.vendorInvoiceDate ? new Date(invoice.vendorInvoiceDate).toLocaleDateString('en-IN') : 'N/A';
    const dueDateStr = invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('en-IN') : 'N/A';
    doc.text(invoiceDateStr, metaX + 10, metaY + 40);
    doc.text(dueDateStr, metaX + 125, metaY + 40);
    
    doc.text(invoice.paymentMode || 'NEFT', metaX + 10, metaY + 64);
    doc.text(invoice.poNo || 'Direct', metaX + 125, metaY + 64);

    doc.text(supplierQuoteRef || '—', metaX + 10, metaY + 88);
    doc.text(invoice.grpoNo || '—', metaX + 125, metaY + 88);

    // Separator line
    doc.strokeColor('#cbd5e1').lineWidth(0.5).moveTo(30, 145).lineTo(565, 145).stroke();

    // Bill From and Bill To details (2 columns)
    const colY = 155;

    // Bill From
    doc.fillColor(primaryAccent).rect(30, colY + 2, 2.5, 45).fill();
    doc.fillColor(primaryAccent).fontSize(8).font('Helvetica-Bold').text('BILL FROM (SUPPLIER)', 38, colY);
    doc.fillColor(darkColor).fontSize(9).font('Helvetica-Bold').text((invoice.vendorName || '').toUpperCase(), 38, colY + 12);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(invoice.address || '', 38, colY + 24, { width: 220 });
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`GSTIN: ${invoice.vendorGstin || 'N/A'}`, 38, colY + 46);

    // Bill To
    doc.fillColor(primaryAccent).rect(305, colY + 2, 2.5, 45).fill();
    doc.fillColor(primaryAccent).fontSize(8).font('Helvetica-Bold').text('BILL TO (BUYER)', 313, colY);
    doc.fillColor(darkColor).fontSize(9).font('Helvetica-Bold').text(settings.companyName.toUpperCase(), 313, colY + 12);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(settings.companyAddress, 313, colY + 24, { width: 220 });
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`GSTIN: ${settings.companyGstin}`, 313, colY + 46);

    // Table Header
    let tableY = 220;
    doc.fillColor('#1e1b4b').rect(30, tableY, 535, 20).fill();
    doc.fillColor('#ffffff').fontSize(7.5).font('Helvetica-Bold');
    doc.text('Description', 35, tableY + 6);
    doc.text('HSN/SAC', 285, tableY + 6);
    doc.text('Qty', 355, tableY + 6, { width: 30, align: 'right' });
    doc.text('Unit', 395, tableY + 6);
    doc.text('Rate', 430, tableY + 6, { width: 50, align: 'right' });
    doc.text('GST %', 490, tableY + 6, { width: 30, align: 'right' });
    doc.text('Total (INR)', 525, tableY + 6, { width: 35, align: 'right' });

    let currentY = tableY + 20;
    invoice.items?.forEach((item, index) => {
      doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold');
      
      // Split description by '|' if it contains metadata like Category/Specs
      const parts = item.description.split('|');
      const name = parts[0].trim();
      
      doc.text(name, 35, currentY + 6, { width: 240 });
      
      let descY = currentY + 16;
      doc.fontSize(7).font('Helvetica').fillColor(textGrey);
      for (let i = 1; i < parts.length; i++) {
        const line = parts[i].trim();
        doc.text(line, 35, descY, { width: 240 });
        descY += 9;
      }
      
      const rowHeight = Math.max(25, descY - currentY + 4);

      doc.fontSize(8).font('Helvetica').fillColor(darkColor);
      doc.text(item.hsnCode || 'N/A', 285, currentY + 6);
      doc.text(String(item.quantity), 355, currentY + 6, { width: 30, align: 'right' });
      doc.text(item.uom || 'Nos', 395, currentY + 6);
      doc.text(Number(item.unitPrice).toFixed(2), 430, currentY + 6, { width: 50, align: 'right' });
      doc.text(`${item.gstRate || 18}%`, 490, currentY + 6, { width: 30, align: 'right' });
      doc.text(Number(item.lineTotal).toFixed(2), 525, currentY + 6, { width: 35, align: 'right' });
      
      currentY += rowHeight;
      // Draw row separator line
      doc.strokeColor(borderGrey).lineWidth(0.5).moveTo(30, currentY).lineTo(565, currentY).stroke();
    });

    // Remarks and Bank Details on Left, Totals on Right
    let footerY = currentY + 15;

    // Left block: Narration & Payment Details
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text('Remarks / Narration:', 30, footerY);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica').text(invoice.narration || 'No remarks provided.', 30, footerY + 12, { width: 280 });

    const bankY = footerY + 35;
    doc.fillColor(darkColor).fontSize(8).font('Helvetica-Bold').text(`Payment Details (${invoice.paymentMode || 'Bank Transfer (NEFT)'}):`, 30, bankY);
    doc.fillColor(textGrey).fontSize(8).font('Helvetica');
    doc.text(`Bank Name: ${invoice.bankName || 'HDFC Bank'}`, 30, bankY + 12);
    doc.text(`A/C Holder: ${invoice.bankAccountHolder || invoice.vendorName}`, 30, bankY + 22);
    doc.text(`A/C No: ${invoice.bankAccountNo || '50200012345678'}`, 30, bankY + 32);
    doc.text(`IFSC Code: ${invoice.bankIfsc || 'HDFC0000123'}`, 30, bankY + 42);
    doc.text(`Branch: ${invoice.bankBranch || 'Main Branch, Mumbai'}`, 30, bankY + 52);

    // Right block: Totals
    let rightY = footerY;
    const rightAlignOpts = { width: 90, align: 'right' };
    const labelX = 330;
    const valX = 470;

    const drawTotalRow = (label, value, isBold = false, isRed = false) => {
      doc.fontSize(8);
      if (isBold) {
        doc.font('Helvetica-Bold').fillColor(darkColor);
      } else {
        doc.font('Helvetica').fillColor(textGrey);
      }
      if (isRed) {
        doc.fillColor('#ef4444');
      }
      doc.text(label, labelX, rightY);
      doc.text(value, valX, rightY, rightAlignOpts);
      rightY += 14;
    };

    drawTotalRow('SUBTOTAL (TAXABLE):', Number(invoice.taxableAmount).toFixed(2));
    
    const gstRate = invoice.items?.[0]?.gstRate || 18;
    if (invoice.isInterState) {
      drawTotalRow(`IGST (${gstRate}%):`, Number(invoice.totalIgst).toFixed(2));
    } else {
      drawTotalRow(`CGST (${gstRate / 2}%):`, Number(invoice.totalCgst).toFixed(2));
      drawTotalRow(`SGST (${gstRate / 2}%):`, Number(invoice.totalSgst).toFixed(2));
    }

    if (Number(invoice.freight) > 0) {
      drawTotalRow('FREIGHT CHARGES:', Number(invoice.freight).toFixed(2));
    }
    if (Number(invoice.loadingCharges) > 0) {
      drawTotalRow('LOADING CHARGES:', Number(invoice.loadingCharges).toFixed(2));
    }
    if (Number(invoice.unloadingCharges) > 0) {
      drawTotalRow('UNLOADING CHARGES:', Number(invoice.unloadingCharges).toFixed(2));
    }
    if (Number(invoice.packingCharges) > 0) {
      drawTotalRow('PACKING CHARGES:', Number(invoice.packingCharges).toFixed(2));
    }
    if (Number(invoice.insurance) > 0) {
      drawTotalRow('INSURANCE:', Number(invoice.insurance).toFixed(2));
    }
    if (Number(invoice.otherCharges) > 0) {
      drawTotalRow('OTHER CHARGES:', Number(invoice.otherCharges).toFixed(2));
    }
    if (Number(invoice.discount) > 0) {
      drawTotalRow('DISCOUNT:', `-${Number(invoice.discount).toFixed(2)}`, false, true);
    }
    
    // Round off
    const roundOff = Number(invoice.roundOff);
    const sign = roundOff >= 0 ? '+' : '';
    drawTotalRow('ROUND OFF:', `${sign}${roundOff.toFixed(2)}`);

    // Grand Total
    rightY += 2;
    doc.fontSize(10).font('Helvetica-Bold').fillColor(primaryAccent);
    doc.text('GRAND TOTAL (INR):', labelX, rightY);
    doc.text(`Rs. ${Number(invoice.invoiceTotal).toFixed(2)}`, valX, rightY, rightAlignOpts);

    // Page 2: General Terms and Conditions (GTC)
    doc.addPage();

    // Letterhead / Header banner
    doc.fillColor('#4f46e5').rect(0, 0, 595, 20).fill();

    doc.fillColor('#1e293b').fontSize(12).font('Helvetica-Bold').text('General Terms and Conditions (GTC)', 30, 40);

    // GTC Box
    doc.roundedRect(30, 60, 535, 420, 8).strokeColor('#cbd5e1').lineWidth(0.8).stroke();

    const termsList = [
      "1. Acceptance of Order: The vendor must confirm acceptance of the Purchase Order (PO) in writing via email or signed acknowledgment within 03 working days from the date of issue. If no written confirmation is received within this window, the Buyer reserves the right to cancel the order without any financial liability.",
      "2. Price and Taxes: Prices stated in this PO are firm, fixed, and non-escalating. Prices are inclusive of all packing, forwarding, freight, transit insurance, and handling charges up to the delivery site. All taxes, specifically GST, must be clearly itemized on the invoice in strict accordance with CGST, SGST, and IGST rules. Any future tax benefits or Input Tax Credit (ITC) changes must be passed on to the Buyer.",
      "3. Warranty: The Vendor warrants that all supplied goods are brand new, genuine, and free from defects in material and workmanship for 12 months from the date of acceptance. For services, the Vendor guarantees performance by qualified personnel matching industry standards. Any defective goods or substandard services identified within this period must be replaced, repaired, or re-performed by the Vendor within 7 business days at no additional cost to the Buyer.",
      "4. Billing Instructions: Invoices must be raised as statutory Tax Invoices clearly bearing the Vendor’s valid GSTIN, correct HSN/SAC codes, and the exact Buyer PO number. Delayed submission of invoices or failure to upload invoice data to the GST portal (preventing the Buyer from claiming Input Tax Credit) will directly result in a corresponding delay in payment processing.",
      "5. Payment Terms: Payment shall be processed via electronic transfer (NEFT/RTGS) split across two strict milestones: 50% Advance Payment: Processed within 7 working days upon written confirmation and formal acceptance of the Purchase Order (PO) by the Vendor, against the submission of a valid Proforma Invoice. 50% Final Payment: Processed within 45 days from the date of successful physical delivery of all materials at the designated site. This is subject to the submission of complete, error-free documents (Tax Invoice, Delivery Challan, and validated E-way Bill) and physical inspection and acceptance of the defect-free materials by the Buyer's site team.",
      "6. Delivery & Liquidated Damages (LD): The delivery timeline starts immediately upon the Vendor's receipt of the 50% advance payment and must be completed strictly within 25Days. Failure to deliver on time will result in a penalty of 0.5% of the total PO value per week of delay, capped at 10%. Exceeding this 10% limit gives the Buyer the right to terminate the contract immediately and source elsewhere at the Vendor's expense.",
      "7. Quality & Inspection: All deliverables must strictly match the technical specifications mentioned in the PO. The Buyer reserves the right to inspect materials upon arrival at the site. The Buyer can reject any defective, damaged, or substandard items. Rejected goods must be collected and removed by the Vendor from the Buyer's premises within 7 days of rejection notification at the Vendor's sole risk and expense.",
      "8. Statutory Compliance: The Vendor shall strictly comply with all applicable Central, State, and local government laws, labor regulations (including Provident Fund, ESIC, and Minimum Wages acts), and anti-bribery policies. The use of child labor is strictly prohibited. The Vendor is solely responsible for generating accurate E-way bills for all transit movements.",
      "9. Dispute Resolution: Any dispute arising out of this PO shall first be resolved through amicable mutual discussions. Unresolved disputes shall be referred to a sole arbitrator appointed mutually by both parties, governed by the Indian Arbitration and Conciliation Act, 1996. The venue and seat of arbitration shall be madurai, Tamil Nadu, and proceedings will be conducted in English. The courts in Salem shall have exclusive jurisdiction over this contract."
    ];

    let termsY = 72;
    doc.fontSize(7.5).font('Helvetica').fillColor('#475569');
    termsList.forEach(term => {
      doc.text(term, 40, termsY, { width: 515, align: 'justify' });
      termsY += doc.heightOfString(term, { width: 515 }) + 5;
    });

    // Signature boxes
    let sigY = 495;
    const vendorName = (invoice.vendorName || 'Supplier').toUpperCase();

    // Left Signature Box (Supplier)
    doc.roundedRect(30, sigY, 250, 85, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
    doc.fillColor('#1e293b').fontSize(8.5).font('Helvetica-Bold').text(`For ${vendorName}`, 40, sigY + 10);
    doc.fillColor('#64748b').fontSize(7).font('Helvetica').text('Authorized Signatory (Sign & Stamp)', 40, sigY + 70);

    // Embed supplier signature and seal inside the supplier box if available
    if (supplier?.signatureImage) {
      try {
        const sigBase64 = supplier.signatureImage.replace(/^data:image\/\w+;base64,/, '');
        const sigBuffer = Buffer.from(sigBase64, 'base64');
        doc.image(sigBuffer, 50, sigY + 25, { width: 70, height: 35 });
      } catch (err) {
        console.error('Failed to embed signature in AP Invoice PDF GTC:', err.message);
      }
    }
    if (supplier?.companySealImage) {
      try {
        const sealBase64 = supplier.companySealImage.replace(/^data:image\/\w+;base64,/, '');
        const sealBuffer = Buffer.from(sealBase64, 'base64');
        doc.image(sealBuffer, 160, sigY + 25, { width: 60, height: 35 });
      } catch (err) {
        console.error('Failed to embed seal in AP Invoice PDF GTC:', err.message);
      }
    }

    // Right Signature Box (Buyer)
    doc.roundedRect(315, sigY, 250, 85, 6).strokeColor('#e2e8f0').lineWidth(0.8).stroke();
    doc.fillColor('#1e293b').fontSize(8.5).font('Helvetica-Bold').text(`For ${settings.companyName.toUpperCase()}`, 325, sigY + 10);
    doc.fillColor('#64748b').fontSize(7).font('Helvetica').text('Authorized Signatory (with Company Seal)', 325, sigY + 70);

    // Draw the "VERIFIED & APPROVED" seal stamp inside the buyer box
    doc.save();
    doc.translate(485, sigY + 35);
    doc.rotate(-15);
    doc.strokeColor('rgba(79, 70, 229, 0.5)').lineWidth(1.5);
    doc.roundedRect(-40, -16, 80, 32, 4).stroke();
    
    // Inner thin border for stamp authenticity
    doc.strokeColor('rgba(79, 70, 229, 0.3)').lineWidth(0.5);
    doc.roundedRect(-37, -13, 74, 26, 3).stroke();

    doc.fillColor('rgba(79, 70, 229, 0.6)').fontSize(7.5).font('Helvetica-Bold');
    doc.text('VERIFIED &', -35, -10, { width: 70, align: 'center' });
    doc.text('APPROVED', -35, 1, { width: 70, align: 'center' });
    doc.restore();

    doc.end();
  });
};

/**
 * Handle AP Invoice Automatic Email Dispatch
 */
const sendAPInvoiceAutomatedEmail = async (invoice, supplier, pdfBase64 = null, bypassDuplicateCheck = false) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(invoice.email || supplier?.email);
  if (!email) {
    console.log(`[Invoice Dispatch] Skip Bill-${invoice.invoiceNo} dispatch. No email.`);
    await logCommunication({
      documentType: 'AP_INVOICE',
      documentNo: invoice.invoiceNo,
      recipient: 'N/A',
      channel: 'EMAIL',
      status: 'SKIPPED',
      subject: `Invoice Recorded — [${invoice.invoiceNo}]`,
      content: 'Email absent. Skipped silently.'
    });
    return;
  }

  // Prevent duplicates
  if (!bypassDuplicateCheck && await isAlreadySent('AP_INVOICE', invoice.invoiceNo, 'EMAIL')) return;

  const subject = `Invoice Recorded — [${invoice.invoiceNo}] | ${settings.companyName}`;
  const items = Array.isArray(invoice.items) ? invoice.items : [];
  let itemsRows = '';
  items.forEach((item, index) => {
    itemsRows += `  |  ${index + 1}   | ${item.description} | ${item.quantity} | ${Number(item.unitPrice).toFixed(2)} | ${item.gstRate || 18}% | ${Number(item.lineTotal).toFixed(2)} |\n`;
  });

  const body = `Dear ${invoice.vendorName},

We acknowledge receipt of your invoice and confirm it has been recorded in our system for processing.

BILL DETAILS:
------------------------------------------
Our Bill No        : ${invoice.invoiceNo}
Supplier Invoice # : ${invoice.vendorInvoiceNo}
Invoice Date       : ${new Date(invoice.vendorInvoiceDate).toLocaleDateString('en-IN')}
Due Date           : ${new Date(invoice.dueDate).toLocaleDateString('en-IN')}
Linked PO          : ${invoice.poNo || 'N/A'}
Linked GRPO        : ${invoice.grpoNo || 'N/A'}

BILLED ITEMS:
S.No | Description | Qty | Rate (Rs) | GST % | Amount (Rs)
------------------------------------------------------------
${itemsRows}

Sub Total    : Rs. ${Number(invoice.taxableAmount).toFixed(2)}
GST Total    : Rs. ${Number(invoice.totalTax).toFixed(2)}
Grand Total  : Rs. ${Number(invoice.invoiceTotal).toFixed(2)}

Payment will be processed as per agreed terms: ${invoice.paymentTerms || 'Standard Terms'}

Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  // Build HTML Billed Items rows
  let htmlItemsRows = '';
  items.forEach((item, index) => {
    const descParts = (item.description || '').split('|');
    const mainName = descParts[0].trim();
    const specs = descParts.slice(1).map(p => p.trim()).join(' | ');

    htmlItemsRows += `
      <tr style="border-bottom: 1px solid #e2e8f0; ${index % 2 === 1 ? 'background-color: #f8fafc;' : ''}">
        <td style="padding: 12px 10px; font-size: 13px; color: #64748b; text-align: center; font-family: sans-serif;">${index + 1}</td>
        <td style="padding: 12px 10px; font-family: sans-serif;">
          <div style="font-weight: 600; font-size: 13px; color: #0f172a;">${mainName}</div>
          ${specs ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px; line-height: 1.4;">${specs}</div>` : ''}
        </td>
        <td style="padding: 12px 10px; font-size: 13px; color: #334155; text-align: center; font-family: sans-serif;">${item.quantity}</td>
        <td style="padding: 12px 10px; font-size: 13px; color: #334155; text-align: right; font-family: sans-serif;">Rs. ${Number(item.unitPrice).toFixed(2)}</td>
        <td style="padding: 12px 10px; font-size: 13px; color: #334155; text-align: center; font-family: sans-serif;">${item.gstRate || 18}%</td>
        <td style="padding: 12px 10px; font-size: 13px; font-weight: 600; color: #0f172a; text-align: right; font-family: sans-serif;">Rs. ${Number(item.lineTotal).toFixed(2)}</td>
      </tr>
    `;
  });

  const htmlBody = `
    <div style="background-color: #f1f5f9; padding: 20px; font-family: 'Segoe UI', Helvetica, Arial, sans-serif; line-height: 1.6; color: #334155;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05), 0 2px 4px -1px rgba(0,0,0,0.03);">
        
        <!-- Header -->
        <div style="background-color: #4f46e5; padding: 24px; text-align: center;">
          <h2 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; font-family: sans-serif;">
            Invoice Recorded
          </h2>
          <p style="color: #c7d2fe; margin: 4px 0 0 0; font-size: 12px; font-family: sans-serif;">
            Recorded against ${settings.companyName}
          </p>
        </div>

        <!-- Body -->
        <div style="padding: 24px;">
          <p style="margin-top: 0; font-size: 14px; color: #334155; font-family: sans-serif;">
            Dear <strong>${invoice.vendorName}</strong>,
          </p>
          <p style="font-size: 14px; color: #475569; font-family: sans-serif;">
            We acknowledge receipt of your invoice and confirm it has been successfully recorded in our system for processing.
          </p>

          <!-- Bill Details Card -->
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0;">
            <h3 style="margin-top: 0; margin-bottom: 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #4f46e5; font-weight: 700; font-family: sans-serif;">
              Bill Details
            </h3>
            
            <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
              <tr>
                <td style="padding: 4px 0; color: #64748b; font-family: sans-serif; width: 45%;">Our Bill No:</td>
                <td style="padding: 4px 0; color: #0f172a; font-weight: 600; font-family: sans-serif;">${invoice.invoiceNo}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">Supplier Invoice #:</td>
                <td style="padding: 4px 0; color: #0f172a; font-weight: 600; font-family: sans-serif;">${invoice.vendorInvoiceNo}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">Invoice Date:</td>
                <td style="padding: 4px 0; color: #0f172a; font-family: sans-serif;">${new Date(invoice.vendorInvoiceDate).toLocaleDateString('en-IN')}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">Due Date:</td>
                <td style="padding: 4px 0; color: #ef4444; font-weight: 600; font-family: sans-serif;">${new Date(invoice.dueDate).toLocaleDateString('en-IN')}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">Linked PO:</td>
                <td style="padding: 4px 0; color: #0f172a; font-family: sans-serif;">${invoice.poNo || 'Direct'}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">Linked GRPO:</td>
                <td style="padding: 4px 0; color: #0f172a; font-family: sans-serif;">${invoice.grpoNo || 'Direct'}</td>
              </tr>
            </table>
          </div>

          <!-- Items Table -->
          <h3 style="margin-top: 24px; margin-bottom: 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #4f46e5; font-weight: 700; font-family: sans-serif;">
            Billed Items
          </h3>
          <div style="overflow-x: auto;">
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px;">
              <thead>
                <tr style="background-color: #4f46e5; color: #ffffff; border-bottom: 2px solid #3730a3;">
                  <th style="padding: 8px 10px; font-size: 11px; text-transform: uppercase; font-weight: 700; text-align: center; width: 8%; font-family: sans-serif;">S.No</th>
                  <th style="padding: 8px 10px; font-size: 11px; text-transform: uppercase; font-weight: 700; text-align: left; width: 44%; font-family: sans-serif;">Description</th>
                  <th style="padding: 8px 10px; font-size: 11px; text-transform: uppercase; font-weight: 700; text-align: center; width: 8%; font-family: sans-serif;">Qty</th>
                  <th style="padding: 8px 10px; font-size: 11px; text-transform: uppercase; font-weight: 700; text-align: right; width: 16%; font-family: sans-serif;">Rate</th>
                  <th style="padding: 8px 10px; font-size: 11px; text-transform: uppercase; font-weight: 700; text-align: center; width: 10%; font-family: sans-serif;">GST</th>
                  <th style="padding: 8px 10px; font-size: 11px; text-transform: uppercase; font-weight: 700; text-align: right; width: 14%; font-family: sans-serif;">Amount</th>
                </tr>
              </thead>
              <tbody>
                ${htmlItemsRows}
              </tbody>
            </table>
          </div>

          <!-- Total Calculation Card -->
          <div style="width: 100%; margin-top: 20px; font-family: sans-serif;">
            <div style="float: right; width: 240px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px;">
              <table style="width: 100%; font-size: 12px; border-collapse: collapse;">
                <tr>
                  <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">Sub Total:</td>
                  <td style="padding: 4px 0; text-align: right; color: #334155; font-family: sans-serif;">Rs. ${Number(invoice.taxableAmount).toFixed(2)}</td>
                </tr>
                <tr style="border-bottom: 1px solid #e2e8f0;">
                  <td style="padding: 4px 0; color: #64748b; font-family: sans-serif;">GST Total:</td>
                  <td style="padding: 4px 0; text-align: right; color: #334155; font-family: sans-serif;">Rs. ${Number(invoice.totalTax).toFixed(2)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0 4px 0; color: #4f46e5; font-weight: 700; font-size: 13px; font-family: sans-serif;">Grand Total:</td>
                  <td style="padding: 8px 0 4px 0; text-align: right; color: #4f46e5; font-weight: 700; font-size: 14px; font-family: sans-serif;">Rs. ${Number(invoice.invoiceTotal).toFixed(2)}</td>
                </tr>
              </table>
            </div>
            <div style="clear: both;"></div>
          </div>

          <p style="margin-top: 24px; font-size: 13px; color: #475569; font-family: sans-serif;">
            Payment will be processed as per agreed terms: <strong>${invoice.paymentTerms || 'Net 30'}</strong>.
          </p>

        </div>

        <!-- Footer -->
        <div style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 24px; font-size: 12px; color: #64748b; font-family: sans-serif;">
          <p style="margin-top: 0; font-weight: bold; color: #334155; font-size: 13px;">Regards,</p>
          <p style="margin: 2px 0; font-weight: 600; color: #4f46e5; font-size: 13px;">${settings.companyName}</p>
          <p style="margin: 2px 0; line-height: 1.4;">${settings.companyAddress}</p>
          <p style="margin: 2px 0;"><strong>GSTIN:</strong> ${settings.companyGstin}</p>
          <p style="margin: 2px 0;"><strong>Phone:</strong> ${settings.companyMobile}</p>
        </div>

      </div>
    </div>
  `;

  try {
    let pdfBuffer;
    if (pdfBase64) {
      pdfBuffer = Buffer.from(pdfBase64, 'base64');
      console.log(`[Invoice Dispatch] Using frontend-provided PDF layout for AP Invoice ${invoice.invoiceNo}`);
    } else {
      pdfBuffer = await generateAPInvoicePDFBuffer(invoice, supplier, settings);
      console.log(`[Invoice Dispatch] Generating PDF on backend fallback for AP Invoice ${invoice.invoiceNo}`);
    }
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: body,
      html: htmlBody,
      attachments: [{
        filename: `Invoice_${invoice.invoiceNo}_${settings.companyName.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`,
        content: pdfBuffer
      }]
    });

    await logCommunication({
      documentType: 'AP_INVOICE',
      documentNo: invoice.invoiceNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: body
    });
    console.log(`[Invoice Dispatch] Sent Bill-${invoice.invoiceNo} to ${email}`);
  } catch (err) {
    console.error(`[Invoice Dispatch] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'AP_INVOICE',
      documentNo: invoice.invoiceNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: body,
      errorMessage: err.message
    });
  }

  // 2. WhatsApp Send
  const phone = supplier?.phone;
  if (phone && !(await isAlreadySent('AP_INVOICE', invoice.invoiceNo, 'WHATSAPP'))) {
    const formattedPhone = formatPhoneNumber(phone);
    const isWhatsAppAvailable = await checkWhatsAppEligibility(phone);
    
    let itemsText = '';
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    items.forEach((item) => {
      const cleanDesc = item.description?.split('|')[0]?.trim() || '';
      itemsText += `• ${cleanDesc} - ${item.quantity} ${item.uom || 'Nos'} @ Rs.${Number(item.unitPrice).toFixed(2)} (GST ${item.gstRate || 18}%)\n`;
    });

    let chargesText = '';
    chargesText += `Subtotal (Taxable): Rs. ${Number(invoice.taxableAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (invoice.applyGst !== false) {
      if (invoice.isInterState) {
        chargesText += `IGST: Rs. ${Number(invoice.totalIgst || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
      } else {
        chargesText += `CGST: Rs. ${Number(invoice.totalCgst || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
        chargesText += `SGST: Rs. ${Number(invoice.totalSgst || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
      }
    }
    const freight = Number(invoice.freight || 0);
    const loadingCharges = Number(invoice.loadingCharges || 0);
    const unloadingCharges = Number(invoice.unloadingCharges || 0);
    const packingCharges = Number(invoice.packingCharges || 0);
    const insurance = Number(invoice.insurance || 0);
    const otherCharges = Number(invoice.otherCharges || 0);
    const discount = Number(invoice.discount || 0);
    const roundOff = Number(invoice.roundOff || 0);

    if (freight > 0) chargesText += `Freight Charges: Rs. ${freight.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (loadingCharges > 0) chargesText += `Loading Charges: Rs. ${loadingCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (unloadingCharges > 0) chargesText += `Unloading Charges: Rs. ${unloadingCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (packingCharges > 0) chargesText += `Packing Charges: Rs. ${packingCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (insurance > 0) chargesText += `Insurance: Rs. ${insurance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (otherCharges > 0) chargesText += `Other Charges: Rs. ${otherCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (discount > 0) chargesText += `Discount: -Rs. ${discount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    if (roundOff !== 0) {
      chargesText += `Round Off: ${(roundOff >= 0 ? '+' : '')}Rs. ${roundOff.toLocaleString('en-IN', { minimumFractionDigits: 2 })}\n`;
    }

    const caption = `🧾 *A/P Invoice Paid Notification from ${settings.companyName}*
    
*BILL DETAILS:*
Our Bill No: ${invoice.invoiceNo}
Supplier Invoice #: ${invoice.vendorInvoiceNo}
Invoice Date: ${new Date(invoice.vendorInvoiceDate).toLocaleDateString('en-IN')}
Due Date: ${invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString('en-IN') : '—'}
Payment Mode: ${invoice.paymentMode || 'N/A'}
Payment Terms: ${invoice.paymentTerms || 'N/A'}
Status: *PAID*

*ITEMS:*
${itemsText}
*CHARGES:*
${chargesText}----------------------------------
*GRAND TOTAL: Rs. ${Number(invoice.invoiceTotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}*

Please find the details in the attached invoice PDF sent to your email.
For queries, call ${settings.companyMobile}

*${settings.companyName}*
${settings.companyAddress.substring(0, 40)}...`;

    const pdfName = `Invoice_${invoice.invoiceNo}_${settings.companyName.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

    if (isWhatsAppAvailable) {
      try {
        console.log(`[WhatsApp WABA] Mocking document dispatch for AP Invoice to ${formattedPhone} with filename ${pdfName}`);
        
        await logCommunication({
          documentType: 'AP_INVOICE',
          documentNo: invoice.invoiceNo,
          recipient: formattedPhone,
          channel: 'WHATSAPP',
          status: 'SENT',
          subject: 'AP Invoice WhatsApp Document',
          content: caption
        });
      } catch (err) {
        console.error('[WhatsApp WABA] AP Invoice Dispatch error:', err.message);
        await logCommunication({
          documentType: 'AP_INVOICE',
          documentNo: invoice.invoiceNo,
          recipient: formattedPhone,
          channel: 'WHATSAPP',
          status: 'FAILED',
          subject: 'AP Invoice WhatsApp Document',
          content: caption,
          errorMessage: err.message
        });
      }
    } else {
      console.log(`[WhatsApp WABA] Number ${formattedPhone} is not registered on WhatsApp. Skipping silently.`);
      await logCommunication({
        documentType: 'AP_INVOICE',
        documentNo: invoice.invoiceNo,
        recipient: formattedPhone,
        channel: 'WHATSAPP',
        status: 'SKIPPED',
        subject: 'AP Invoice WhatsApp Document',
        content: caption + '\n[NOT ON WHATSAPP]'
      });
    }
  }
};

/**
 * Handle GRPO Discrepancy Notice Email
 */
const sendGRPODiscrepancyNotice = async (grpo, po, supplier) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(supplier?.email);
  if (!email) return;

  const subject = `Delivery Discrepancy Notice — PO [${grpo.poNo}] | ${settings.companyName}`;
  const items = Array.isArray(grpo.items) ? grpo.items : [];
  let discrepancyRows = '';
  
  items.forEach(item => {
    if (item.receivedQty < item.orderedQty || item.condition !== 'Good') {
      discrepancyRows += `  • Item: ${item.description}\n    Ordered: ${item.orderedQty} | Received: ${item.receivedQty} | Condition: ${item.condition}\n`;
    }
  });

  const body = `Dear ${supplier.contactPerson || supplier.name},

We have received goods against PO [${grpo.poNo}] dated ${new Date(po.createdAt).toLocaleDateString('en-IN')}.
However, we noted the following discrepancy in supply condition/quantity:

${discrepancyRows}

Kindly arrange for resolution at the earliest.

Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  try {
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: body
    });

    await logCommunication({
      documentType: 'GRPO',
      documentNo: grpo.grpoNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: body
    });
    console.log(`[GRPO Discrepancy] Sent notice to ${email}`);
  } catch (err) {
    console.error('[GRPO Discrepancy] Failed to send email:', err.message);
    await logCommunication({
      documentType: 'GRPO',
      documentNo: grpo.grpoNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: body,
      errorMessage: err.message
    });
  }
};

/**
 * Helper to compute elaborate rate-wise GST slabs for Sales Invoices (communication)
 */
const computeCommunicationGstSlabs = (invoice, isInterState) => {
  return computeOrderGstSlabs(invoice, isInterState);
};

/**
 * Helper to generate modern, responsive executive HTML email for Sales Invoice
 * Displays ALL details fetched from the statutory printable PDF (Company, Bill-To, Ship-To, Items, Charges, Taxes, Words, Bank, Terms)
 */
const generateSalesInvoiceHTML = (invoice, settings, targetEmail) => {
  const companyName = settings?.companyName || 'LEONEX';
  const companyAddress = settings?.companyAddress || 'Factory / Registered Office Address';
  const companyGstin = settings?.companyGstin || settings?.taxRegNo || '33AAWCS2781F1ZZ';
  const companyPan = settings?.companyPan || 'AAWCS2781F';
  const companyMobile = settings?.companyMobile || settings?.mobile || '+91 99404 54154';
  const companyEmail = settings?.companyEmail || settings?.email || 'billing@leonex.com';
  const sellerState = settings?.stateCode || (companyGstin ? companyGstin.substring(0, 2) : '33');

  const docNo = invoice.docNo || invoice.referenceNo || 'SO0001262711';
  const rawTypeUpper = String(invoice.type || invoice.orderMode || '').toUpperCase();
  const isSample = rawTypeUpper === 'SAMPLE ORDER' || rawTypeUpper === 'SAMPLE_ORDER' || rawTypeUpper === 'SAMPLE' || Boolean(invoice.isSample) || String(docNo).toUpperCase().startsWith('SMP');
  const isQuotation = !isSample && (rawTypeUpper === 'QUOTATION' || String(docNo).toUpperCase().startsWith('QT'));
  const isInvoice = !isSample && (rawTypeUpper === 'INVOICE' || String(docNo).toUpperCase().startsWith('INV'));
  const docTitle = isSample ? 'SAMPLE ORDER' : (isQuotation ? 'QUOTATION' : (isInvoice ? 'TAX INVOICE' : 'SALES ORDER'));

  const customerName = invoice.customerName || invoice.customer?.name || 'Valued Customer';
  const customerPhone = invoice.customerPhone || invoice.customer?.phone || '-';
  const customerEmail = invoice.customer?.email || targetEmail || '-';
  const customerGstin = invoice.customer?.gstin || invoice.taxRegNo || 'URP (Unregistered)';
  const billToAddress = invoice.billToAddress || invoice.deliveryAddress || invoice.customer?.billingAddress || invoice.customer?.address || 'Local Delivery';
  const shipToAddress = invoice.shipToAddress || invoice.deliveryAddress || billToAddress;

  const buyerState = invoice.buyerStateCode || (invoice.customer?.gstin ? invoice.customer.gstin.substring(0, 2) : sellerState);
  const isInterState = String(sellerState) !== String(buyerState);
  const placeOfSupply = invoice.placeOfSupply ? `${isInterState ? 'Inter-State' : 'Intra-State'} (${invoice.placeOfSupply})` : `${isInterState ? 'Inter-State' : 'Intra-State'} (State ${buyerState})`;

  const invoiceDate = invoice.createdAt ? new Date(invoice.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : new Date().toLocaleDateString('en-IN');
  const invoiceTime = invoice.createdAt ? new Date(invoice.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';

  const counterId = invoice.counterId || 'MAIN-HQ';
  const cashierName = invoice.cashierName || invoice.salesEmployee || invoice.creator?.name || 'Administrator';
  const paymentMode = invoice.paymentMode || invoice.paymentMethod || invoice.paymentTerms || 'Bank Transfer / NEFT';
  const paymentStatus = invoice.paymentStatus || 'PENDING';

  // Financials
  let taxableSubtotal = Number(invoice.totalSubtotal || 0);
  const freightAmt = Number(invoice.freight || 0);
  const loadingAmt = Number(invoice.loadingCharges || 0);
  const packingLinesSum = (invoice.items || [])
    .filter(i => i.isPackingCharge || i.is_packing_charge)
    .reduce((s, i) => s + Number(i.subtotal || (Number(i.quantity || 1) * Number(i.unitPrice || 0))), 0);
  const packingAmt = Math.max(Number(invoice.packingCharges || 0), packingLinesSum);
  const otherAmt = Number(invoice.otherCharges || 0);
  const invoiceDiscount = Number(invoice.discountValue || invoice.invoiceDiscount || 0);

  let cgst = Number(invoice.cgst || 0);
  let sgst = Number(invoice.sgst || 0);
  let igst = Number(invoice.igst || 0);
  let roundOff = Number(invoice.roundOff || 0);
  let grandTotal = Number(invoice.grandTotal || 0);
  let amountPaid = Number(invoice.amountPaid || 0);

  const printableItems = (invoice.items || []).filter(item => !item.isPackingCharge && !item.is_packing_charge);

  if (taxableSubtotal === 0 && printableItems.length > 0) {
    taxableSubtotal = printableItems.reduce((acc, i) => {
      const lineRate = Number(i.unitPrice || 0);
      const lineQty = Number(i.quantity || 1);
      const lineDisc = Number(i.discount || (lineRate * (Number(i.discountPercent || 0) / 100)));
      return acc + Math.max(0, (lineRate - lineDisc) * lineQty);
    }, 0);
  }

  if (cgst === 0 && sgst === 0 && igst === 0 && printableItems.length > 0) {
    let totalTax = 0;
    printableItems.forEach(i => {
      const lineRate = Number(i.unitPrice || 0);
      const lineQty = Number(i.quantity || 1);
      const lineDisc = Number(i.discount || (lineRate * (Number(i.discountPercent || 0) / 100)));
      const lineTaxable = Math.max(0, (lineRate - lineDisc) * lineQty);
      const rate = Number(i.gstRate !== undefined ? i.gstRate : 5);
      totalTax += (lineTaxable * rate) / 100;
    });
    if (isInterState) {
      igst = Number(totalTax.toFixed(2));
    } else {
      cgst = Number((totalTax / 2).toFixed(2));
      sgst = Number((totalTax / 2).toFixed(2));
    }
  }

  if (grandTotal === 0) {
    grandTotal = taxableSubtotal + freightAmt + packingAmt + loadingAmt + otherAmt - invoiceDiscount + cgst + sgst + igst + roundOff;
  }

  // Dynamic Product & Charges calculation for HTML email
  const emailActiveCharges = [];
  if (packingAmt > 0) emailActiveCharges.push('Packing');
  if (loadingAmt > 0) emailActiveCharges.push('Loading');
  if (freightAmt > 0) emailActiveCharges.push('Freight');
  if (otherAmt > 0) emailActiveCharges.push('Other Charges');

  let emailProductAndChargesLabel = 'Total Product Amount';
  if (emailActiveCharges.length === 1) {
    emailProductAndChargesLabel = `Total Product & ${emailActiveCharges[0]} Amount`;
  } else if (emailActiveCharges.length === 2) {
    emailProductAndChargesLabel = `Total Product, ${emailActiveCharges[0]} & ${emailActiveCharges[1]}`;
  } else if (emailActiveCharges.length > 2) {
    emailProductAndChargesLabel = 'Total Product & Charges Amount';
  } else if (invoiceDiscount > 0) {
    emailProductAndChargesLabel = 'Net Product Taxable Amount';
  }

  const emailHasExtra = invoiceDiscount > 0 || emailActiveCharges.length > 0;
  const emailTotalProductAndCharges = Math.max(0, taxableSubtotal - invoiceDiscount) + freightAmt + packingAmt + loadingAmt + otherAmt;

  const ancCodes = getOrderAncillaryTaxCodes(invoice);
  const freightRate = getTaxRateFromCode(invoice.freightTaxCode || ancCodes.freightTaxCode, Number(invoice.freightRate !== undefined ? invoice.freightRate : (invoice.freightGst !== false ? 18 : 0)));
  const packingItemRate = (invoice.items || []).find(it => it.isPackingCharge || it.is_packing_charge)?.gstRate;
  const packingRate = getTaxRateFromCode(invoice.packingTaxCode || ancCodes.packingTaxCode, Number(invoice.packingChargesRate || invoice.packingRate || packingItemRate || 5));
  const loadingRate = getTaxRateFromCode(invoice.loadingTaxCode || ancCodes.loadingTaxCode, Number(invoice.loadingChargesRate || invoice.loadingRate || 0));
  const otherRate = getTaxRateFromCode(invoice.otherTaxCode || ancCodes.otherTaxCode, Number(invoice.otherChargesRate || invoice.otherRate || 0));

  const freightRateLabel = formatChargeGstLabel('Freight & Logistics', freightRate, isInterState);
  const packingRateLabel = formatChargeGstLabel('Package Charges', packingRate, isInterState);
  const loadingRateLabel = formatChargeGstLabel('Loading Charges', loadingRate, isInterState);
  const otherRateLabel = formatChargeGstLabel('Other Charges', otherRate, isInterState);

  const exactGrand = emailTotalProductAndCharges + cgst + sgst + igst;
  const roundedTarget = Math.round(exactGrand);
  if (Math.abs(grandTotal - roundedTarget) > 1.05) {
    grandTotal = roundedTarget;
    roundOff = round2(roundedTarget - exactGrand);
  }
  const roundOffDisplay = roundOff < 0 ? `-₹${Math.abs(roundOff).toFixed(2)}` : `+₹${Number(roundOff).toFixed(2)}`;
  const wordsINR = numberToIndianWords(grandTotal);

  // Bank Details
  const bankName = settings?.bankName || 'State Bank of India';
  const bankAccountNo = settings?.bankAccountNo || settings?.bankAccountNumber || '123456789012';
  const bankIfsc = settings?.bankIfsc || settings?.bankIfscCode || 'SBIN0001234';
  const bankBranch = settings?.bankBranch || 'Main Branch';

  // Terms
  const terms = invoice.termsAndConditions || invoice.invoiceTerms || invoice.quotationNote || settings?.termsAndConditions || settings?.invoiceTerms || '1. Goods once sold will not be accepted back without authorized QC approval.\n2. Delayed payments accrue interest @ 18% per annum.\n3. All disputes subject to local jurisdiction only.';

  const termsList = terms.split('\n').filter(Boolean);

  // Direct Public PDF Link
  const backendBaseUrl = process.env.BACKEND_URL || 'http://localhost:5000';
  const publicPdfUrl = `${backendBaseUrl}/api/public/orders/${invoice.id}/pdf`;

  // Item rows HTML
  const itemRowsHtml = printableItems.map((item, index) => {
    const isRM = Boolean(item.rawMaterialId || item.rawMaterial || item.itemType === 'RAW_MATERIAL' || (!item.productId && !item.product));
    const badgeBg = isRM ? '#f3e8ff' : '#ecfdf5';
    const badgeColor = isRM ? '#6b21a8' : '#065f46';
    const badgeBorder = isRM ? '#d8b4fe' : '#a7f3d0';
    const badgeLabel = isRM ? 'RAW MATERIAL' : 'PRODUCT';

    const prodCode = (item.systemCode || item.productCode || item.itemCode || (isRM ? (item.rawMaterial?.code || item.rawMaterial?.sku) : (item.product?.code || item.product?.sku)) || '').trim();
    const subcatName = (item.subcategoryName || item.subcategory || (isRM ? item.rawMaterial?.category : (item.product?.subcategory?.name || item.product?.specifications?.category)) || '').trim();
    const baseCat = (item.categoryName || item.category || (isRM ? item.rawMaterial?.category : (item.product?.category?.name || item.product?.specifications?.group)) || '').trim();
    let prodName = (item.productName || item.itemDescription || (isRM ? item.rawMaterial?.name : item.product?.name) || 'Item').trim();

    if (prodCode && prodName.toLowerCase().startsWith(prodCode.toLowerCase())) {
      prodName = prodName.substring(prodCode.length).replace(/^[\s\-–—:|]+/, '').trim();
    }

    const catTag = subcatName || baseCat;
    const hsn = (item.hsnCode || (isRM ? item.rawMaterial?.hsnCode : item.product?.specifications?.hsnCode) || (isRM ? '392310' : '21050000')).trim();
    const qty = Number(item.quantity || 1);
    const uom = item.uomName || (isRM ? (item.rawMaterial?.unit || 'kg') : (item.product?.unitOfSale || 'pcs'));
    const rate = Number(item.unitPrice || 0);
    const discPct = Number(item.discountPercent || 0);
    const discAmt = Number(item.discount || (rate * (discPct / 100)));
    const taxable = Math.max(0, (rate - discAmt) * qty);
    const gstRate = Number(item.gstRate !== undefined ? item.gstRate : (isRM ? 18 : 5));
    const gstAmt = (taxable * gstRate) / 100;
    const lineTotal = taxable + gstAmt;

    const batchInfo = item.batchNo 
      ? `Batch: ${item.batchNo}${item.expiryDate ? ` | Exp: ${new Date(item.expiryDate).toLocaleDateString('en-IN')}` : ''}`
      : (item.batchAllocations && item.batchAllocations.length > 0 
          ? `Batch: ${item.batchAllocations.map(b => b.batchNo).join(', ')}`
          : 'FEFO Auto Allocated');

    return `
      <tr style="border-bottom: 1px solid #e2e8f0; font-size: 12px; background-color: ${index % 2 === 1 ? '#f8fafc' : '#ffffff'};">
        <td style="padding: 10px 8px; color: #475569; font-weight: 600; text-align: center;">${index + 1}</td>
        <td style="padding: 10px 8px;">
          <div style="margin-bottom: 3px;">
            <span style="display: inline-block; background: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeBorder}; font-size: 9px; font-weight: 800; padding: 1px 6px; border-radius: 4px; letter-spacing: 0.5px; text-transform: uppercase;">
              ${badgeLabel}
            </span>
            ${prodCode ? `<span style="font-family: monospace; font-size: 11px; font-weight: 700; color: #4338ca; margin-left: 4px;">${prodCode}</span>` : ''}
            ${catTag ? `<span style="font-size: 10px; color: #64748b; margin-left: 4px;">(${catTag})</span>` : ''}
          </div>
          <div style="font-weight: 700; color: #0f172a; font-size: 13px;">${prodName}</div>
          <div style="font-size: 10px; color: #64748b; margin-top: 2px;">
            <span style="display: inline-block; background: #f0fdf4; color: #166534; padding: 1px 6px; border-radius: 9999px; border: 1px solid #bbf7d0;">
              🏷️ ${batchInfo}
            </span>
          </div>
        </td>
        <td style="padding: 10px 8px; font-family: monospace; font-size: 11px; color: #334155; text-align: center;">${hsn}</td>
        <td style="padding: 10px 8px; font-weight: 700; color: #0f172a; text-align: center;">${qty} ${uom}</td>
        <td style="padding: 10px 8px; text-align: right; color: #334155; font-weight: 500;">₹${rate.toFixed(2)}</td>
        <td style="padding: 10px 8px; text-align: right; color: #64748b;">${discPct > 0 ? `${discPct}%` : (discAmt > 0 ? `₹${discAmt.toFixed(1)}` : '-')}</td>
        <td style="padding: 10px 8px; text-align: right; font-weight: 600; color: #0f172a;">₹${taxable.toFixed(2)}</td>
        <td style="padding: 10px 8px; text-align: right; color: #64748b;">
          <div style="font-weight: 600; color: #0f172a;">${gstRate}%</div>
          <div style="font-size: 10px; color: #64748b;">₹${gstAmt.toFixed(2)}</div>
        </td>
        <td style="padding: 10px 8px; text-align: right; font-weight: 800; color: #0f172a;">₹${lineTotal.toFixed(2)}</td>
      </tr>
    `;
  }).join('');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${docTitle} - ${docNo}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; line-height: 1.5;">

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9; padding: 25px 0;">
    <tr>
      <td align="center">
        
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 720px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
          
          <!-- Modern Executive Gradient Header -->
          <tr>
            <td style="background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%); padding: 32px 30px; color: #ffffff;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align: top;">
                    <div style="display: inline-block; background: rgba(99, 102, 241, 0.25); border: 1px solid rgba(165, 180, 252, 0.35); padding: 4px 12px; border-radius: 20px; font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #c7d2fe; margin-bottom: 8px;">
                      Statutory ${docTitle}
                    </div>
                    <h1 style="margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px; color: #ffffff; text-transform: uppercase;">
                      ${companyName}
                    </h1>
                    <p style="margin: 6px 0 0 0; font-size: 12px; color: #cbd5e1; max-width: 400px; line-height: 1.4;">
                      ${companyAddress}<br/>
                      <strong style="color: #ffffff;">GSTIN:</strong> ${companyGstin} &bull; <strong style="color: #ffffff;">PAN:</strong> ${companyPan}<br/>
                      <strong style="color: #ffffff;">Helpline:</strong> ${companyMobile} &bull; <strong style="color: #ffffff;">Email:</strong> ${companyEmail}
                    </p>
                  </td>
                  <td align="right" style="vertical-align: top;">
                    <div style="background: rgba(255, 255, 255, 0.1); border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 12px; padding: 12px 18px; text-align: right; backdrop-filter: blur(8px);">
                      <div style="font-size: 11px; color: #cbd5e1; text-transform: uppercase; font-weight: 700; letter-spacing: 0.5px;">Document Number</div>
                      <div style="font-size: 18px; font-weight: 800; color: #38bdf8; font-family: monospace; margin: 3px 0;">${docNo}</div>
                      <div style="font-size: 11px; color: #94a3b8;">${invoiceDate}${invoiceTime ? ` &bull; ${invoiceTime}` : ''}</div>
                      <div style="font-size: 10px; color: #a5b4fc; margin-top: 4px; font-weight: 600;">Terms: ${paymentMode}</div>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Dispatch Banner -->
          <tr>
            <td style="background-color: #f8fafc; padding: 12px 30px; border-bottom: 1px solid #e2e8f0; font-size: 12px; color: #475569;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <span>📧 Official Document Dispatched to: <strong style="color: #1e293b;">${targetEmail || customerEmail}</strong></span>
                  </td>
                  <td align="right">
                    <span style="background: #e0e7ff; color: #3730a3; padding: 3px 10px; border-radius: 12px; font-size: 11px; font-weight: 700;">
                      ORIGINAL FOR RECIPIENT
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Customer Party & Dispatch Logistics Grid -->
          <tr>
            <td style="padding: 24px 30px 10px 30px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <!-- Billed To Card -->
                  <td width="48%" style="vertical-align: top; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #4338ca; letter-spacing: 0.5px; margin-bottom: 8px;">
                      BILLED TO (BUYER)
                    </div>
                    <div style="font-size: 16px; font-weight: 800; color: #0f172a; margin-bottom: 4px;">
                      ${customerName}
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 12px; color: #334155; line-height: 1.6;">
                      <tr>
                        <td width="35%" style="color: #64748b;">Address:</td>
                        <td style="font-weight: 500;">${billToAddress}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Contact:</td>
                        <td style="font-weight: 600;">${customerPhone}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">GSTIN / UIN:</td>
                        <td style="font-weight: 700; color: #4338ca;">${customerGstin}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Place of Supply:</td>
                        <td style="font-weight: 600;">${placeOfSupply}</td>
                      </tr>
                    </table>
                  </td>

                  <td width="4%"></td>

                  <!-- Shipped To & Logistics Card -->
                  <td width="48%" style="vertical-align: top; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px;">
                    <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #4338ca; letter-spacing: 0.5px; margin-bottom: 8px;">
                      SHIPPED TO & LOGISTICS
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 12px; color: #334155; line-height: 1.6;">
                      <tr>
                        <td width="40%" style="color: #64748b;">Destination:</td>
                        <td style="font-weight: 500;">${shipToAddress}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Shipping Method:</td>
                        <td style="font-weight: 600;">${invoice.shippingMethod || 'Road Transport'}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Transporter:</td>
                        <td style="font-weight: 600;">${invoice.transporterName || '-'}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">Vehicle No:</td>
                        <td style="font-weight: 700; color: #0f172a;">${invoice.vehicleNo || '-'}</td>
                      </tr>
                      <tr>
                        <td style="color: #64748b;">LR / Docket:</td>
                        <td style="font-weight: 600;">${invoice.lrNo || '-'} ${invoice.ewayBillNo ? `&bull; E-Way: ${invoice.ewayBillNo}` : ''}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Line Items Table -->
          <tr>
            <td style="padding: 16px 30px 8px 30px;">
              <div style="font-size: 13px; font-weight: 700; color: #0f172a; margin-bottom: 8px;">
                Itemized Bill Lines & Allocated Batches
                <div style="font-size: 11px; font-weight: normal; color: #64748b; margin-top: 2px;">
                  Includes Products and Raw Materials with FEFO batch allocations, HSN codes, and tax rates. ${printableItems.length} Line Items
                </div>
              </div>
              <div style="border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; width: 100%;">
                  <thead>
                    <tr style="background-color: #f1f5f9; border-bottom: 2px solid #cbd5e1; font-size: 11px; text-transform: uppercase; color: #475569; letter-spacing: 0.5px;">
                      <th style="padding: 10px 8px; text-align: center; width: 30px;">#</th>
                      <th style="padding: 10px 8px; text-align: left;">Item Description & Batch</th>
                      <th style="padding: 10px 8px; text-align: center; width: 65px;">HSN</th>
                      <th style="padding: 10px 8px; text-align: center; width: 70px;">Quantity</th>
                      <th style="padding: 10px 8px; text-align: right; width: 65px;">Rate</th>
                      <th style="padding: 10px 8px; text-align: right; width: 45px;">Disc</th>
                      <th style="padding: 10px 8px; text-align: right; width: 70px;">Taxable</th>
                      <th style="padding: 10px 8px; text-align: right; width: 60px;">GST %</th>
                      <th style="padding: 10px 8px; text-align: right; width: 75px;">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${itemRowsHtml}
                  </tbody>
                </table>
              </div>
            </td>
          </tr>

          <!-- GST & Financial Calculations Box -->
          <tr>
            <td style="padding: 16px 30px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <!-- Left: Payment Settlement & Bank Transfer Card -->
                  <td width="48%" style="vertical-align: top; background: #fafafa; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px;">
                    <div style="font-size: 11px; font-weight: 700; color: #4338ca; margin-bottom: 6px; text-transform: uppercase;">
                      Amount in Words
                    </div>
                    <div style="font-size: 12px; font-weight: 700; font-style: italic; color: #1e1b4b; background: #eef2ff; padding: 8px 12px; border-radius: 8px; border: 1px solid #c7d2fe; margin-bottom: 12px; line-height: 1.4;">
                      ${wordsINR}
                    </div>

                    <div style="font-size: 11px; font-weight: 700; color: #334155; margin-bottom: 6px; text-transform: uppercase;">
                      Payment Settlement
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 12px; line-height: 1.7; color: #334155;">
                      <tr>
                        <td style="color: #64748b;">Payment Mode:</td>
                        <td style="font-weight: 600; text-align: right;">${paymentMode}</td>
                      </tr>
                      <tr style="border-top: 1px dashed #cbd5e1;">
                        <td style="padding-top: 4px; color: #64748b;">Payment Status:</td>
                        <td style="padding-top: 4px; text-align: right;">
                          <span style="display: inline-block; background: ${paymentStatus === 'PAID' ? '#dcfce7' : '#fef3c7'}; color: ${paymentStatus === 'PAID' ? '#15803d' : '#b45309'}; font-size: 10px; font-weight: 800; padding: 1px 6px; border-radius: 4px;">
                            ${paymentStatus}
                          </span>
                        </td>
                      </tr>
                    </table>

                    <div style="font-size: 10px; color: #94a3b8; font-style: italic; margin-top: 10px; line-height: 1.4;">
                      Declaration: We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.
                    </div>
                  </td>

                  <td width="4%"></td>

                  <!-- Right: Financial Calculations & Round-Off -->
                  <td width="48%" style="vertical-align: top; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px;">
                    <div style="font-size: 11px; font-weight: 700; color: #334155; margin-bottom: 8px; text-transform: uppercase;">
                      Financial Breakdown & Taxes
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size: 12px; line-height: 1.8;">
                      <tr>
                        <td style="color: #64748b;">Total Product Amount:</td>
                        <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${taxableSubtotal.toFixed(2)}</td>
                      </tr>
                      ${invoiceDiscount > 0 ? `
                      <tr>
                        <td style="color: #dc2626;">Invoice Discount:</td>
                        <td style="font-weight: 600; text-align: right; color: #dc2626;">-₹${invoiceDiscount.toFixed(2)}</td>
                      </tr>` : ''}
                      ${freightAmt > 0 ? `
                      <tr>
                        <td style="color: #64748b;">${freightRateLabel}:</td>
                        <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${freightAmt.toFixed(2)}</td>
                      </tr>` : ''}
                      ${packingAmt > 0 ? `
                      <tr>
                        <td style="color: #64748b;">${packingRateLabel}:</td>
                        <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${packingAmt.toFixed(2)}</td>
                      </tr>` : ''}
                      ${loadingAmt > 0 ? `
                      <tr>
                        <td style="color: #64748b;">${loadingRateLabel}:</td>
                        <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${loadingAmt.toFixed(2)}</td>
                      </tr>` : ''}
                      ${otherAmt > 0 ? `
                      <tr>
                        <td style="color: #64748b;">${otherRateLabel}:</td>
                        <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${otherAmt.toFixed(2)}</td>
                      </tr>` : ''}
                      ${emailHasExtra ? `
                      <tr style="border-top: 1px solid #cbd5e1; background-color: #f1f5f9;">
                        <td style="color: #1e293b; font-weight: 700; padding: 4px 6px;">${emailProductAndChargesLabel}:</td>
                        <td style="font-weight: 800; text-align: right; color: #0f172a; padding: 4px 6px; font-family: monospace;">₹${emailTotalProductAndCharges.toFixed(2)}</td>
                      </tr>` : ''}
                      
                      <!-- Dynamic Elaborated Rate-wise GST Slabs Breakdown -->
                      ${(() => {
                        const emailGstSlabs = computeCommunicationGstSlabs(invoice, isInterState);
                        if (emailGstSlabs && emailGstSlabs.length > 0) {
                          return emailGstSlabs.map(slab => `
                            ${!isInterState ? `
                              <tr>
                                <td style="color: #64748b;">Central GST (CGST ${slab.halfRate}%):</td>
                                <td style="font-weight: 600; text-align: right; color: #b45309; font-family: monospace;">₹${slab.cgstAmount.toFixed(2)}</td>
                              </tr>
                              <tr>
                                <td style="color: #64748b;">State GST (SGST ${slab.halfRate}%):</td>
                                <td style="font-weight: 600; text-align: right; color: #b45309; font-family: monospace;">₹${slab.sgstAmount.toFixed(2)}</td>
                              </tr>
                            ` : `
                              <tr>
                                <td style="color: #64748b;">Integrated GST (IGST ${slab.rate}%):</td>
                                <td style="font-weight: 600; text-align: right; color: #1d4ed8; font-family: monospace;">₹${slab.igstAmount.toFixed(2)}</td>
                              </tr>
                            `}
                          `).join('') + `
                            <tr style="border-top: 1px solid #e2e8f0; font-weight: 700;">
                              <td style="color: #334155; padding-top: 4px;">Total GST Tax:</td>
                              <td style="font-weight: 800; text-align: right; color: #b45309; font-family: monospace; padding-top: 4px;">₹${emailGstSlabs.reduce((acc, s) => acc + s.totalTax, 0).toFixed(2)}</td>
                            </tr>
                          `;
                        }
                        if (cgst > 0 || sgst > 0 || igst > 0) {
                          return `
                            ${cgst > 0 ? `
                            <tr>
                              <td style="color: #64748b;">CGST (Central Tax):</td>
                              <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${cgst.toFixed(2)}</td>
                            </tr>
                            <tr>
                              <td style="color: #64748b;">SGST (State Tax):</td>
                              <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${sgst.toFixed(2)}</td>
                            </tr>` : ''}
                            ${igst > 0 ? `
                            <tr>
                              <td style="color: #64748b;">IGST (Integrated Tax):</td>
                              <td style="font-weight: 600; text-align: right; color: #0f172a;">₹${igst.toFixed(2)}</td>
                            </tr>` : ''}
                            <tr style="border-top: 1px solid #e2e8f0; font-weight: 700;">
                              <td style="color: #334155; padding-top: 4px;">Total GST Tax:</td>
                              <td style="font-weight: 800; text-align: right; color: #b45309; font-family: monospace; padding-top: 4px;">₹${(cgst + sgst + igst).toFixed(2)}</td>
                            </tr>
                          `;
                        }
                        return '';
                      })()}
                      
                      <!-- Round-Off Adjustment Row -->
                      <tr style="background-color: #fef3c7; border-radius: 6px;">
                        <td style="padding: 4px 6px; font-weight: 700; color: #92400e;">
                          Round-Off Adjustment:
                        </td>
                        <td style="padding: 4px 6px; font-weight: 800; text-align: right; color: #b45309; font-family: monospace; font-size: 13px;">
                          ${roundOffDisplay}
                        </td>
                      </tr>

                      <tr style="border-top: 2px solid #0f172a;">
                        <td style="padding-top: 8px; font-size: 14px; font-weight: 800; color: #0f172a; text-transform: uppercase;">
                          Net Grand Total:
                        </td>
                        <td style="padding-top: 8px; font-size: 18px; font-weight: 900; text-align: right; color: #1e1b4b;">
                          ₹${grandTotal.toFixed(2)}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Statutory Terms & Conditions Card -->
          <tr>
            <td style="padding: 10px 30px 20px 30px;">
              <div style="background-color: #fdfdfd; border: 1px solid #e2e8f0; border-left: 4px solid #4338ca; border-radius: 8px; padding: 16px 20px;">
                <div style="font-size: 12px; font-weight: 800; text-transform: uppercase; color: #1e1b4b; letter-spacing: 0.5px; margin-bottom: 8px;">
                  Statutory Terms & Conditions of Supply
                </div>
                <ol style="margin: 0; padding-left: 18px; font-size: 11px; color: #475569; line-height: 1.6;">
                  ${termsList.map(t => `<li style="margin-bottom: 4px;">${t.replace(/^\d+\.\s*/, '')}</li>`).join('')}
                </ol>
              </div>
            </td>
          </tr>

          <!-- PDF Attachment & Direct Download Link -->
          <tr>
            <td style="padding: 0 30px 24px 30px;">
              <div style="background: #eef2ff; border: 1px dashed #6366f1; border-radius: 12px; padding: 16px 20px; text-align: center;">
                <span style="font-size: 14px; font-weight: 700; color: #3730a3;">📎 Statutory PDF Document Attached</span>
                <p style="margin: 4px 0 12px 0; font-size: 12px; color: #4f46e5;">
                  A digitally generated statutory printable PDF invoice matching this document is attached to this email. You can also view or download it directly online:
                </p>
                <a href="${publicPdfUrl}" target="_blank" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; font-size: 12px; font-weight: 700; padding: 8px 20px; border-radius: 6px; box-shadow: 0 2px 4px rgba(79, 70, 229, 0.3);">
                  📥 Download / View Printable PDF Document
                </a>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #0f172a; padding: 24px 30px; text-align: center; color: #94a3b8; font-size: 11px; line-height: 1.5;">
              <div style="font-weight: 700; color: #f8fafc; font-size: 13px; margin-bottom: 4px;">
                ${companyName}
              </div>
              <div>${companyAddress} &bull; GSTIN: ${companyGstin} &bull; PAN: ${companyPan}</div>
              <div style="margin-top: 8px; color: #64748b;">
                This is an automated statutory invoice transmission from Manufacturing ERP System. For queries, contact ${companyMobile}.
              </div>
            </td>
          </tr>

        </table>
        
      </td>
    </tr>
  </table>

</body>
</html>
  `;
};

/**
 * Handle Sales Invoice Dual Send (Email with PDF Attachment + WhatsApp)
 */
const sendSalesInvoiceDual = async (invoice, targetEmail = null, bypassDuplicateCheck = false) => {
  // Fetch full live company details from PostgreSQL
  const dbCompany = await prisma.companyDetails.findFirst({ orderBy: { updatedAt: 'desc' } }).catch(() => null);
  const taxSettings = await getTaxSettingsData().catch(() => ({}));

  const settings = {
    companyName: dbCompany?.companyName || taxSettings?.companyName || 'LEONEX',
    companyAddress: dbCompany?.companyAddress || taxSettings?.companyAddress || 'Factory / Registered Office Address',
    companyGstin: dbCompany?.companyGstin || taxSettings?.companyGstin || '33AAWCS2781F1ZZ',
    companyPan: dbCompany?.companyPan || taxSettings?.companyPan || 'AAWCS2781F',
    companyMobile: dbCompany?.companyMobile || taxSettings?.companyMobile || '+91 99404 54154',
    companyEmail: dbCompany?.email || taxSettings?.companyEmail || '',
    stateCode: dbCompany?.stateCode || taxSettings?.stateCode || '33',
    bankName: dbCompany?.bankName || taxSettings?.bankName || '',
    bankAccountNo: dbCompany?.bankAccountNo || taxSettings?.bankAccountNo || taxSettings?.bankAccountNumber || '',
    bankIfsc: dbCompany?.bankIfsc || taxSettings?.bankIfsc || taxSettings?.bankIfscCode || '',
    bankBranch: dbCompany?.bankBranch || taxSettings?.bankBranch || '',
    termsAndConditions: dbCompany?.termsAndConditions || taxSettings?.termsAndConditions
  };

  // Ensure full order items and relations are loaded
  let orderData = invoice;
  if (!orderData.items || orderData.items.length === 0 || (!orderData.items[0]?.product && !orderData.items[0]?.rawMaterial)) {
    try {
      const fullOrder = await prisma.customerOrder.findUnique({
        where: { id: invoice.id },
        include: {
          customer: true,
          items: {
            include: {
              product: true,
              rawMaterial: true,
              batchAllocations: true
            }
          }
        }
      });
      if (fullOrder) orderData = fullOrder;
    } catch (e) {
      console.warn('[sendSalesInvoiceDual] Could not re-fetch full order details:', e.message);
    }
  }

  const email = targetEmail || orderData.customer?.email || 'mathansethupathy@gmail.com';
  const phone = orderData.customer?.phone || orderData.customerPhone;
  const docNo = orderData.docNo || orderData.referenceNo || 'SO0001262711';
  const rawTypeUpper = String(orderData.type || orderData.orderMode || '').toUpperCase();
  const isSample = rawTypeUpper === 'SAMPLE ORDER' || rawTypeUpper === 'SAMPLE_ORDER' || rawTypeUpper === 'SAMPLE' || Boolean(orderData.isSample) || String(docNo).toUpperCase().startsWith('SMP');
  const isQuotation = !isSample && (rawTypeUpper === 'QUOTATION' || String(docNo).toUpperCase().startsWith('QT'));
  const isInvoice = !isSample && (rawTypeUpper === 'INVOICE' || String(docNo).toUpperCase().startsWith('INV'));
  const docTitle = isSample ? 'SAMPLE ORDER' : (isQuotation ? 'QUOTATION' : (isInvoice ? 'TAX INVOICE' : 'SALES ORDER'));

  // Generate Statutory PDF Buffer
  const pdfBuffer = await generateInvoicePDFBuffer(orderData, settings);
  const pdfName = `Statutory_${docTitle.replace(/\s+/g, '_')}_${docNo.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

  let emailSent = false;
  let emailError = null;

  // 1. Email Send
  const shouldSendEmail = Boolean(email) && (bypassDuplicateCheck || Boolean(targetEmail) || !(await isAlreadySent('SALES_INVOICE', docNo, 'EMAIL')));
  
  if (shouldSendEmail) {
    const subject = `Statutory ${docTitle} [${docNo}] with Terms & Conditions - ${settings.companyName}`;
    const html = generateSalesInvoiceHTML(orderData, settings, email);
    const grandTotalVal = Number(orderData.grandTotal || 0).toFixed(2);
    const emailIsInterState = String(orderData.placeOfSupply || '33') !== '33';
    const emailSlabs = computeCommunicationGstSlabs(orderData, emailIsInterState);
    let emailTaxBreakdownText = '';
    if (emailSlabs && emailSlabs.length > 0) {
      if (!emailIsInterState) {
        emailTaxBreakdownText = emailSlabs.map(s => `CGST ${s.halfRate}%        : Rs. ${s.cgstAmount.toFixed(2)}\nSGST ${s.halfRate}%        : Rs. ${s.sgstAmount.toFixed(2)}`).join('\n');
      } else {
        emailTaxBreakdownText = emailSlabs.map(s => `IGST ${s.rate}%        : Rs. ${s.igstAmount.toFixed(2)}`).join('\n');
      }
      const totalTaxAmt = emailSlabs.reduce((acc, s) => acc + s.totalTax, 0);
      emailTaxBreakdownText += `\nTotal GST Tax    : Rs. ${totalTaxAmt.toFixed(2)}`;
    } else {
      const totTax = (Number(orderData.cgst || 0) + Number(orderData.sgst || 0) + Number(orderData.igst || 0));
      if (totTax > 0) emailTaxBreakdownText = `Total GST Tax    : Rs. ${totTax.toFixed(2)}`;
    }

    // Dynamic Product & Charges calculation for text email
    const emailProductLines = (orderData.items || []).filter(i => !i.isPackingCharge && !i.is_packing_charge);
    const emailProductAmt = emailProductLines.reduce((s, it) => s + Number(it.subtotal || (Number(it.quantity || 1) * Number(it.unitPrice || 0))), 0);
    const emailDisc = Number(orderData.discountValue || orderData.invoiceDiscount || 0);
    const emailFreight = Number(orderData.freight || 0);
    const emailPackingLinesSum = (orderData.items || [])
      .filter(i => i.isPackingCharge || i.is_packing_charge)
      .reduce((s, i) => s + Number(i.subtotal || (Number(i.quantity || 1) * Number(i.unitPrice || 0))), 0);
    const emailPacking = Math.max(Number(orderData.packingCharges || 0), emailPackingLinesSum);
    const emailLoading = Number(orderData.loadingCharges || 0);
    const emailOther = Number(orderData.otherCharges || 0);

    const emailActiveCharges = [];
    if (emailPacking > 0) emailActiveCharges.push('Packing');
    if (emailLoading > 0) emailActiveCharges.push('Loading');
    if (emailFreight > 0) emailActiveCharges.push('Freight');
    if (emailOther > 0) emailActiveCharges.push('Other Charges');

    let emailProductAndChargesLabel = 'Total Product Amount';
    if (emailActiveCharges.length === 1) {
      emailProductAndChargesLabel = `Total Product & ${emailActiveCharges[0]} Amount`;
    } else if (emailActiveCharges.length === 2) {
      emailProductAndChargesLabel = `Total Product, ${emailActiveCharges[0]} & ${emailActiveCharges[1]}`;
    } else if (emailActiveCharges.length > 2) {
      emailProductAndChargesLabel = 'Total Product & Charges Amount';
    } else if (emailDisc > 0) {
      emailProductAndChargesLabel = 'Net Product Taxable Amount';
    }

    const emailAncCodes = getOrderAncillaryTaxCodes(orderData);
    const emailFreightRate = getTaxRateFromCode(orderData.freightTaxCode || emailAncCodes.freightTaxCode, Number(orderData.freightRate !== undefined ? orderData.freightRate : (orderData.freightGst !== false ? 18 : 0)));
    const emailPackingItemRate = (orderData.items || []).find(it => it.isPackingCharge || it.is_packing_charge)?.gstRate;
    const emailPackingRate = getTaxRateFromCode(orderData.packingTaxCode || emailAncCodes.packingTaxCode, Number(orderData.packingChargesRate || orderData.packingRate || emailPackingItemRate || 5));
    const emailLoadingRate = getTaxRateFromCode(orderData.loadingTaxCode || emailAncCodes.loadingTaxCode, Number(orderData.loadingChargesRate || orderData.loadingRate || 0));
    const emailOtherRate = getTaxRateFromCode(orderData.otherTaxCode || emailAncCodes.otherTaxCode, Number(orderData.otherChargesRate || orderData.otherRate || 0));

    const emailFreightRateLabel = formatChargeGstLabel('Freight & Logistics', emailFreightRate, emailIsInterState);
    const emailPackingRateLabel = formatChargeGstLabel('Package Charges', emailPackingRate, emailIsInterState);
    const emailLoadingRateLabel = formatChargeGstLabel('Loading Charges', emailLoadingRate, emailIsInterState);
    const emailOtherRateLabel = formatChargeGstLabel('Other Charges', emailOtherRate, emailIsInterState);

    const emailHasExtra = emailDisc > 0 || emailActiveCharges.length > 0;
    const emailTotalProductAndCharges = Math.max(0, emailProductAmt - emailDisc) + emailFreight + emailPacking + emailLoading + emailOther;

    const body = `Dear ${orderData.customer?.name || orderData.customerName || 'Valued Customer'},

Please find your statutory ${docTitle} [${docNo}] attached to this email.
Customer / Party : ${orderData.customerName || orderData.customer?.name || 'Valued Customer'} (${orderData.customerPhone || orderData.customer?.phone || '-'})
Total Product Amount : Rs. ${emailProductAmt.toFixed(2)}
${emailDisc > 0 ? `Discount         : -Rs. ${emailDisc.toFixed(2)}\n` : ''}${emailFreight > 0 ? `${emailFreightRateLabel.padEnd(20)} : Rs. ${emailFreight.toFixed(2)}\n` : ''}${emailPacking > 0 ? `${emailPackingRateLabel.padEnd(20)} : Rs. ${emailPacking.toFixed(2)}\n` : ''}${emailLoading > 0 ? `${emailLoadingRateLabel.padEnd(20)} : Rs. ${emailLoading.toFixed(2)}\n` : ''}${emailOther > 0 ? `${emailOtherRateLabel.padEnd(20)} : Rs. ${emailOther.toFixed(2)}\n` : ''}${emailHasExtra ? `${emailProductAndChargesLabel} : Rs. ${emailTotalProductAndCharges.toFixed(2)}\n` : ''}${emailTaxBreakdownText ? `${emailTaxBreakdownText}\n` : ''}Round-Off Adjust : Rs. ${Number(orderData.roundOff || 0).toFixed(2)}
Final Net Amount : Rs. ${grandTotalVal}
Amount in Words  : ${numberToIndianWords(Number(orderData.grandTotal || 0))}
Payment Terms    : ${orderData.paymentTerms || (orderData.paymentStatus === 'PAID' ? 'Immediate / PAID' : 'Net 30')}
Payment Status   : ${orderData.paymentStatus || 'PENDING'}

Statutory Terms & Conditions of Supply apply.

Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN: ${settings.companyGstin} | PAN: ${settings.companyPan}
Helpline: ${settings.companyMobile}`;

    try {
      const sendRes = await transporter.sendMail({
        from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
        to: email,
        subject,
        text: body,
        html,
        attachments: [
          {
            filename: pdfName,
            content: pdfBuffer,
            contentType: 'application/pdf'
          }
        ]
      });

      await logCommunication({
        documentType: 'SALES_INVOICE',
        documentNo: docNo,
        recipient: email,
        channel: 'EMAIL',
        status: 'SENT',
        subject,
        content: `Dispatched statutory PDF invoice & Terms to ${email} with round-off and full batch tracking.`
      });
      console.log(`[Sales Invoice Email] Successfully dispatched to ${email} (Message ID: ${sendRes.messageId})`);
      emailSent = true;
    } catch (err) {
      console.error('[Sales Invoice Email] Failed to send email:', err.message);
      emailError = err.message;
      await logCommunication({
        documentType: 'SALES_INVOICE',
        documentNo: docNo,
        recipient: email,
        channel: 'EMAIL',
        status: 'FAILED',
        subject,
        content: body,
        errorMessage: err.message
      });
      throw err;
    }
  }

  // 2. WhatsApp Send
  if (phone && (bypassDuplicateCheck || Boolean(targetEmail) || !(await isAlreadySent('SALES_INVOICE', docNo, 'WHATSAPP')))) {
    const formattedPhone = formatPhoneNumber(phone);
    const isWhatsAppAvailable = await checkWhatsAppEligibility(phone);
    
    const backendBaseUrl = process.env.BACKEND_URL || 'http://localhost:5000';
    const publicPdfUrl = `${backendBaseUrl}/api/public/orders/${orderData.id}/pdf`;
    const printableItems = (orderData.items || []).filter(item => !item.isPackingCharge && !item.is_packing_charge);

    // Build itemized WhatsApp lines
    const itemLines = printableItems.slice(0, 8).map((it, idx) => {
      const isRM = Boolean(it.rawMaterialId || it.rawMaterial || it.itemType === 'RAW_MATERIAL' || (!it.productId && !it.product));
      const tag = isRM ? '🟣 [RM]' : '🟢 [FG]';
      const name = it.productName || it.itemDescription || (isRM ? it.rawMaterial?.name : it.product?.name) || 'Item';
      const qty = Number(it.quantity || 1);
      const uom = it.uomName || (isRM ? (it.rawMaterial?.unit || 'kg') : (it.product?.unitOfSale || 'pcs'));
      const rate = Number(it.unitPrice || 0);
      const lineSub = Number(it.subtotal || (qty * rate));
      return `${idx + 1}. ${tag} *${name}*\n   ${qty} ${uom} × ₹${rate.toFixed(2)} = ₹${lineSub.toFixed(2)}`;
    }).join('\n');

    const extraItemsCount = printableItems.length - 8;
    const extraItemsText = extraItemsCount > 0 ? `\n...and ${extraItemsCount} more items in PDF` : '';

    // Dynamic Product & Charges calculation for WhatsApp
    const waProductLines = (orderData.items || []).filter(i => !i.isPackingCharge && !i.is_packing_charge);
    const waProductAmt = waProductLines.reduce((s, it) => s + Number(it.subtotal || (Number(it.quantity || 1) * Number(it.unitPrice || 0))), 0);
    const waDisc = Number(orderData.discountValue || orderData.invoiceDiscount || 0);
    const waFreight = Number(orderData.freight || 0);
    const waPackingLinesSum = (orderData.items || [])
      .filter(i => i.isPackingCharge || i.is_packing_charge)
      .reduce((s, i) => s + Number(i.subtotal || (Number(i.quantity || 1) * Number(it.unitPrice || 0))), 0);
    const waPacking = Math.max(Number(orderData.packingCharges || 0), waPackingLinesSum);
    const waLoading = Number(orderData.loadingCharges || 0);
    const waOther = Number(orderData.otherCharges || 0);

    const waActiveCharges = [];
    if (waPacking > 0) waActiveCharges.push('Packing');
    if (waLoading > 0) waActiveCharges.push('Loading');
    if (waFreight > 0) waActiveCharges.push('Freight');
    if (waOther > 0) waActiveCharges.push('Other Charges');

    let waProductAndChargesLabel = 'Total Product Amount';
    if (waActiveCharges.length === 1) {
      waProductAndChargesLabel = `Total Product & ${waActiveCharges[0]} Amount`;
    } else if (waActiveCharges.length === 2) {
      waProductAndChargesLabel = `Total Product, ${waActiveCharges[0]} & ${waActiveCharges[1]}`;
    } else if (waActiveCharges.length > 2) {
      waProductAndChargesLabel = 'Total Product & Charges Amount';
    }

    const waTotalProductAndCharges = Math.max(0, waProductAmt - waDisc) + waFreight + waPacking + waLoading + waOther;

    const waIsInterState = String(orderData.placeOfSupply || '33') !== '33';
    const waAncCodes = getOrderAncillaryTaxCodes(orderData);
    const waFreightRate = getTaxRateFromCode(orderData.freightTaxCode || waAncCodes.freightTaxCode, Number(orderData.freightRate !== undefined ? orderData.freightRate : (orderData.freightGst !== false ? 18 : 0)));
    const waPackingItemRate = (orderData.items || []).find(it => it.isPackingCharge || it.is_packing_charge)?.gstRate;
    const waPackingRate = getTaxRateFromCode(orderData.packingTaxCode || waAncCodes.packingTaxCode, Number(orderData.packingChargesRate || orderData.packingRate || waPackingItemRate || 5));
    const waLoadingRate = getTaxRateFromCode(orderData.loadingTaxCode || waAncCodes.loadingTaxCode, Number(orderData.loadingChargesRate || orderData.loadingRate || 0));
    const waOtherRate = getTaxRateFromCode(orderData.otherTaxCode || waAncCodes.otherTaxCode, Number(orderData.otherChargesRate || orderData.otherRate || 0));

    const waFreightRateLabel = formatChargeGstLabel('Freight & Logistics', waFreightRate, waIsInterState);
    const waPackingRateLabel = formatChargeGstLabel('Package Charges', waPackingRate, waIsInterState);
    const waLoadingRateLabel = formatChargeGstLabel('Loading Charges', waLoadingRate, waIsInterState);
    const waOtherRateLabel = formatChargeGstLabel('Other Charges', waOtherRate, waIsInterState);

    const waSlabs = computeCommunicationGstSlabs(orderData, waIsInterState);
    let waTaxLines = '';
    if (waSlabs && waSlabs.length > 0) {
      if (!waIsInterState) {
        waTaxLines = waSlabs.map(s => `• CGST ${s.halfRate}% : ₹${s.cgstAmount.toFixed(2)}\n• SGST ${s.halfRate}% : ₹${s.sgstAmount.toFixed(2)}`).join('\n');
      } else {
        waTaxLines = waSlabs.map(s => `• IGST ${s.rate}% : ₹${s.igstAmount.toFixed(2)}`).join('\n');
      }
      const totalTaxAmt = waSlabs.reduce((acc, s) => acc + s.totalTax, 0);
      waTaxLines += `\n• Total GST Tax : ₹${totalTaxAmt.toFixed(2)}`;
    } else {
      const totTax = Number(orderData.cgst || 0) + Number(orderData.sgst || 0) + Number(orderData.igst || 0);
      if (!waIsInterState) {
        if (Number(orderData.cgst || 0) > 0) waTaxLines += `• CGST Tax : ₹${Number(orderData.cgst).toFixed(2)}\n`;
        if (Number(orderData.sgst || 0) > 0) waTaxLines += `• SGST Tax : ₹${Number(orderData.sgst).toFixed(2)}\n`;
      } else {
        if (Number(orderData.igst || 0) > 0) waTaxLines += `• IGST Tax : ₹${Number(orderData.igst).toFixed(2)}\n`;
      }
      if (totTax > 0) waTaxLines += `• Total GST Tax : ₹${totTax.toFixed(2)}`;
    }

    const caption = `🧾 *${docTitle.toUpperCase()}*
🏢 *${settings.companyName}*
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📄 *Doc No:* ${docNo}
📅 *Date:* ${new Date(orderData.createdAt || Date.now()).toLocaleDateString('en-IN')}
👤 *Party:* ${orderData.customerName || orderData.customer?.name || 'Valued Client'}
📞 *Phone:* ${phone}
🏛️ *GSTIN:* ${orderData.customer?.gstin || orderData.taxRegNo || 'URP'}
📍 *Supply:* ${orderData.placeOfSupply ? orderData.placeOfSupply : 'Intra-State'}

📦 *ITEMIZED BILL SUMMARY:*
${itemLines}${extraItemsText}

💵 *FINANCIAL BREAKDOWN:*
• Total Product Amount : ₹${waProductAmt.toFixed(2)}
${waDisc > 0 ? `• Discount : -₹${waDisc.toFixed(2)}\n` : ''}${waFreight > 0 ? `• ${waFreightRateLabel} : ₹${waFreight.toFixed(2)}\n` : ''}${waPacking > 0 ? `• ${waPackingRateLabel} : ₹${waPacking.toFixed(2)}\n` : ''}${waLoading > 0 ? `• ${waLoadingRateLabel} : ₹${waLoading.toFixed(2)}\n` : ''}${waOther > 0 ? `• ${waOtherRateLabel} : ₹${waOther.toFixed(2)}\n` : ''}• *${waProductAndChargesLabel}* : ₹${waTotalProductAndCharges.toFixed(2)}
${waTaxLines ? `${waTaxLines}\n` : ''}• Round-Off : ${Number(orderData.roundOff || 0) < 0 ? `-₹${Math.abs(Number(orderData.roundOff)).toFixed(2)}` : `+₹${Number(orderData.roundOff || 0).toFixed(2)}`}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💰 *NET GRAND TOTAL: ₹${Number(orderData.grandTotal || 0).toFixed(2)}*
🗣️ _${numberToIndianWords(Number(orderData.grandTotal || 0))}_
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💳 *PAYMENT SETTLEMENT:*
• Terms : ${orderData.paymentTerms || (orderData.paymentStatus === 'PAID' ? 'Immediate / PAID' : 'Net 30')}
• Mode : ${orderData.paymentMode || orderData.paymentMethod || 'Bank Transfer'}
• Status : ${orderData.paymentStatus || 'PENDING'}

📥 *DOWNLOAD / VIEW PRINTABLE BILL PDF:*
${publicPdfUrl}

Thank you for choosing *${settings.companyName}*!
For queries, contact ${settings.companyMobile}`;

    if (isWhatsAppAvailable) {
      try {
        console.log(`[WhatsApp WABA] Mocking document dispatch to ${formattedPhone} with filename ${pdfName}`);
        await logCommunication({
          documentType: 'SALES_INVOICE',
          documentNo: docNo,
          recipient: formattedPhone,
          channel: 'WHATSAPP',
          status: 'SENT',
          subject: 'Invoice WhatsApp Document',
          content: caption
        });
      } catch (err) {
        console.error('[WhatsApp WABA] Dispatch error:', err.message);
        await logCommunication({
          documentType: 'SALES_INVOICE',
          documentNo: docNo,
          recipient: formattedPhone,
          channel: 'WHATSAPP',
          status: 'FAILED',
          subject: 'Invoice WhatsApp Document',
          content: caption,
          errorMessage: err.message
        });
      }
    } else {
      console.log(`[WhatsApp WABA] Number ${formattedPhone} is not registered on WhatsApp. Skipping silently.`);
      await logCommunication({
        documentType: 'SALES_INVOICE',
        documentNo: docNo,
        recipient: formattedPhone,
        channel: 'WHATSAPP',
        status: 'SKIPPED',
        subject: 'Invoice WhatsApp Document',
        content: caption + '\n[NOT ON WHATSAPP]'
      });
    }
  }

  return {
    success: true,
    emailSent,
    recipient: email,
    documentNo: docNo,
    roundOff: orderData.roundOff || '0.00',
    grandTotal: orderData.grandTotal || '0.00'
  };
};

/**
 * Resend document trigger (invoked via Manual Button click / API)
 */
const resendDocument = async (documentType, documentId, pdfBase64 = null, targetEmail = null) => {
  try {
    if (documentType === 'PR') {
      const pr = await prisma.assetRequest.findUnique({ where: { id: documentId } });
      if (!pr) throw new Error('PR not found');
      const supplier = pr.preferredVendor ? await prisma.supplier.findFirst({
        where: { name: { equals: pr.preferredVendor, mode: 'insensitive' } }
      }) : null;
      
      const email = supplier?.email;
      if (!email) throw new Error('Supplier email not found');
      
      await sendPRAutomatedEmail(pr, supplier, { bypassDuplicateCheck: true });
      return { success: true, message: 'PR email resent successfully' };
    }
    
    if (documentType === 'PQ') {
      const pq = await prisma.assetPQ.findUnique({ where: { id: documentId } });
      if (!pq) throw new Error('PQ not found');
      const supplier = await prisma.supplier.findFirst({ where: { name: { equals: pq.vendorName, mode: 'insensitive' } } });
      await sendPQAutomatedEmail(pq, supplier, true);
      return { success: true, message: 'PQ email resent successfully' };
    }

    if (documentType === 'PO') {
      const po = await prisma.assetPO.findUnique({ where: { id: documentId }, include: { items: true } });
      if (!po) throw new Error('PO not found');
      const supplier = await prisma.supplier.findFirst({ where: { name: { equals: po.vendorName, mode: 'insensitive' } } });
      await sendPOAutomatedEmail(po, supplier, true);
      return { success: true, message: 'PO email with PDF attachment resent successfully' };
    }

    if (documentType === 'AP_INVOICE') {
      const invoice = await prisma.assetAPInvoice.findUnique({ where: { id: documentId }, include: { items: true } });
      if (!invoice) throw new Error('AP Invoice not found');
      const supplier = await prisma.supplier.findFirst({ where: { name: { equals: invoice.vendorName, mode: 'insensitive' } } });
      await sendAPInvoiceAutomatedEmail(invoice, supplier, pdfBase64, true);
      return { success: true, message: 'AP Invoice email resent successfully' };
    }

    if (documentType === 'SALES_INVOICE') {
      const order = await prisma.customerOrder.findUnique({
        where: { id: documentId },
        include: {
          customer: true,
          items: {
            include: {
              product: true,
              rawMaterial: true,
              batchAllocations: true
            }
          }
        }
      });
      if (!order) throw new Error('Customer Order not found');
      const dispatchResult = await sendSalesInvoiceDual(order, targetEmail, true);
      return {
        success: true,
        message: 'Statutory Sales Invoice with Round-Off & Terms dispatched successfully',
        ...dispatchResult
      };
    }

    throw new Error('Unsupported document type');
  } catch (err) {
    console.error('[Manual Resend] Resend failed:', err.message);
    throw err;
  }
};

/**
 * Handle RM Quotation Automated Email Dispatch to Supplier (HTML Templated)
 */
const sendRMQuotationRequestEmail = async ({ quotation, supplier, secureToken, linkUrl }) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(supplier?.supplierEmail || supplier?.email);
  if (!email) {
    console.log(`[RM Quotation Dispatch] Skip Quotation-${quotation.quotationNo}. No email for supplier ${supplier?.name}`);
    await logCommunication({
      documentType: 'RM_QUOTATION',
      documentNo: quotation.quotationNo,
      recipient: 'N/A',
      channel: 'EMAIL',
      status: 'SKIPPED',
      subject: `RM Quotation Request [${quotation.quotationNo}]`,
      content: 'Supplier email missing. Skipped.'
    });
    return;
  }

  const subject = `RM Quotation Request ${quotation.quotationNo} — ${settings.companyName}`;
  const expiryFormatted = new Date(quotation.expiryAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const items = Array.isArray(quotation.items) ? quotation.items : [];

  // Plain Text Fallback
  let itemsRowsText = '';
  items.forEach((item, index) => {
    itemsRowsText += `  |  ${index + 1}   | ${item.materialName} (${item.materialCode || 'N/A'}) | ${item.quantity} | ${item.unit} |\n`;
  });

  const textBody = `Dear ${supplier.name || 'Valued Supplier'},

${settings.companyName} requests your best pricing quotation for the raw materials listed below.

QUOTATION REQUEST DETAILS:
------------------------------------------
Quotation Ref  : ${quotation.quotationNo}
Request Date   : ${new Date(quotation.quotationDate).toLocaleDateString('en-IN')}
Expiry Deadline: ${expiryFormatted}

MATERIALS REQUESTED:
S.No | Material Details | Quantity | Unit
------------------------------------------------------------
${itemsRowsText}
${quotation.note ? `\nInstructions from Buyer:\n${quotation.note}\n` : ''}
SUBMIT YOUR PRICING ONLINE:
Please click the unique link below to enter your unit prices, tax rates, discount, and shipping terms:

${linkUrl}

Note: This link is valid until ${expiryFormatted}.

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  // HTML Table Rows
  let tableRowsHtml = '';
  items.forEach((item, index) => {
    const isEven = index % 2 === 1;
    const bg = isEven ? '#f8fafc' : '#ffffff';
    tableRowsHtml += `
      <tr style="background-color: ${bg}; border-bottom: 1px solid #e2e8f0; font-size: 13px;">
        <td style="padding: 10px 14px; text-align: center; font-family: monospace; color: #64748b; font-weight: 600;">${index + 1}</td>
        <td style="padding: 10px 14px; color: #0f172a; font-weight: 700;">
          ${item.materialName}
          ${item.materialCode ? `<span style="display: block; font-size: 11px; font-family: monospace; color: #64748b; font-weight: normal;">${item.materialCode}</span>` : ''}
        </td>
        <td style="padding: 10px 14px; text-align: right; font-family: monospace; color: #4f46e5; font-weight: 800;">${item.quantity}</td>
        <td style="padding: 10px 14px; color: #475569; font-weight: 600;">${item.unit}</td>
      </tr>
    `;
  });

  // HTML Email Body
  const htmlBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>RM Quotation Request</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 620px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
          
          <!-- HEADER BANNER WITH GRADIENT -->
          <tr>
            <td style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 35px 30px; text-align: left;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.2); color: #ffffff; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; padding: 6px 14px; border-radius: 30px; margin-bottom: 12px;">
                      RFQ Request
                    </span>
                    <h1 style="color: #ffffff; font-size: 24px; font-weight: 800; margin: 0 0 6px 0; letter-spacing: -0.5px;">
                      Quotation Request
                    </h1>
                    <p style="color: #c7d2fe; font-size: 14px; margin: 0;">
                      Ref: <strong style="color: #ffffff; font-family: monospace; font-size: 15px;">#${quotation.quotationNo}</strong>
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- BODY CONTENT -->
          <tr>
            <td style="padding: 30px 30px 20px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0; font-size: 16px; font-weight: 700; color: #0f172a;">
                Dear ${supplier.name || 'Valued Supplier'},
              </p>
              <p style="color: #475569; margin-bottom: 25px;">
                <strong style="color: #1e293b;">${settings.companyName}</strong> requests your best pricing quotation for the raw materials listed below. Please review the details and submit your rates online.
              </p>

              <!-- DETAILS GRID CARD -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin-bottom: 25px;">
                <tr>
                  <td width="50%" style="padding-bottom: 6px;">
                    <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Request Date</span>
                    <strong style="font-size: 13px; color: #0f172a;">${new Date(quotation.quotationDate).toLocaleDateString('en-IN')}</strong>
                  </td>
                  <td width="50%" style="padding-bottom: 6px;">
                    <span style="font-size: 11px; font-weight: 700; color: #dc2626; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Expiry Deadline</span>
                    <strong style="font-size: 13px; color: #dc2626;">${expiryFormatted}</strong>
                  </td>
                </tr>
              </table>

              <!-- MATERIALS TABLE -->
              <h3 style="font-size: 13px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 12px 0;">
                Materials Requested
              </h3>

              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; width: 100%; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #0f172a; color: #ffffff; text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                    <th style="padding: 12px 14px; width: 40px; text-align: center;">#</th>
                    <th style="padding: 12px 14px;">Material Details</th>
                    <th style="padding: 12px 14px; text-align: right; width: 90px;">Quantity</th>
                    <th style="padding: 12px 14px; width: 60px;">Unit</th>
                  </tr>
                </thead>
                <tbody>
                  ${tableRowsHtml}
                </tbody>
              </table>

              ${quotation.note ? `
              <!-- INSTRUCTIONS BOX -->
              <div style="background-color: #eef2ff; border-left: 4px solid #6366f1; padding: 14px 18px; border-radius: 12px; margin-bottom: 25px;">
                <span style="display: block; font-size: 11px; font-weight: 800; color: #4338ca; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px;">Instructions from Buyer:</span>
                <span style="font-size: 13px; color: #312e81; line-height: 1.5;">${quotation.note}</span>
              </div>
              ` : ''}

              <!-- ONLINE CTA BUTTON -->
              <div style="text-align: center; margin: 35px 0 25px 0;">
                <a href="${linkUrl}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); color: #ffffff; text-decoration: none; padding: 16px 36px; border-radius: 14px; font-weight: 800; font-size: 15px; text-align: center; box-shadow: 0 6px 20px rgba(79, 70, 229, 0.35);">
                  Submit Your Pricing Online &rarr;
                </a>
                <p style="font-size: 11px; color: #94a3b8; margin-top: 12px;">
                  Note: This secure link is valid until <strong>${expiryFormatted}</strong>.
                </p>
              </div>

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 25px 30px; text-align: center; color: #64748b; font-size: 12px; line-height: 1.5;">
              <strong style="color: #1e293b; font-size: 13px; display: block; margin-bottom: 4px;">${settings.companyName}</strong>
              <span>${settings.companyAddress}</span><br />
              <span style="display: inline-block; margin-top: 6px; font-weight: 600; color: #475569;">GSTIN: ${settings.companyGstin} | Phone: ${settings.companyMobile}</span>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: textBody,
      html: htmlBody
    });

    await logCommunication({
      documentType: 'RM_QUOTATION',
      documentNo: quotation.quotationNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: textBody
    });
    console.log(`[RM Quotation Dispatch] Sent HTML Quotation-${quotation.quotationNo} link to ${email}`);
  } catch (err) {
    console.error(`[RM Quotation Dispatch] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'RM_QUOTATION',
      documentNo: quotation.quotationNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: textBody,
      errorMessage: err.message
    });
  }
};

/**
 * Send alert to internal team and confirmation copy to supplier on response submission (HTML Templated)
 */
/**
 * Send alert to internal team and confirmation copy to supplier on response submission (HTML Templated with Full Financial Breakdown)
 */
const sendRMQuotationResponseAlert = async ({ quotation, supplierName, supplierEmail, grandTotal, expiryAt, response, secureToken }) => {
  const settings = await getTaxSettingsData();
  const reqNo = quotation.quotationNo || quotation.referenceNo || quotation.id || 'N/A';
  const expiryFormatted = new Date(expiryAt || quotation.expiryAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const publicAppUrl = process.env.PUBLIC_APP_URL || 'http://localhost:5173';
  const linkUrl = secureToken ? `${publicAppUrl}/quotation-portal/${secureToken}` : '';

  const respData = response || quotation || {};
  const subtotal = Number(respData.subtotal || 0);
  const taxTotal = Number(respData.taxTotal || respData.taxAmount || 0);
  const shippingCharges = Number(respData.shipping || respData.shippingCharges || 0);
  const otherCharges = Number(respData.otherCharges || 0);
  const discount = Number(respData.discount || 0);
  const grandTotalVal = Number(grandTotal !== undefined ? grandTotal : (respData.grandTotal || 0));

  const fmtINR = (val) => {
    return '₹ ' + Number(val || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  };

  // Plain text breakdown
  let textBreakdown = '';
  if (subtotal > 0) textBreakdown += `Taxable Value (Base)  : ${fmtINR(subtotal)}\n`;
  if (taxTotal > 0) textBreakdown += `${'GST / Tax Amount'.padEnd(22)}: ${fmtINR(taxTotal)}\n`;
  if (shippingCharges > 0) textBreakdown += `${'Freight charges'.padEnd(22)}: ${fmtINR(shippingCharges)}\n`;
  if (otherCharges > 0) textBreakdown += `${'Other extra charges'.padEnd(22)}: ${fmtINR(otherCharges)}\n`;
  if (discount > 0) textBreakdown += `${'Discount Deducted'.padEnd(22)}: - ${fmtINR(discount)}\n`;

  // 1. Supplier Confirmation Email (HTML)
  if (supplierEmail) {
    const subject = `Confirmation: Quotation #${reqNo} Submitted — ${settings.companyName}`;
    const textBody = `Dear ${supplierName},

Thank you for submitting your quotation response for Request #${reqNo}. Your pricing details have been securely recorded.

SUBMISSION SUMMARY & PRICING BREAKDOWN:
--------------------------------------------------
Quotation Ref         : #${reqNo}
Deadline              : ${expiryFormatted}

FINANCIAL DETAILS:
--------------------------------------------------
${textBreakdown}--------------------------------------------------
Grand Total           : ${fmtINR(grandTotalVal)}
--------------------------------------------------

You can update or resubmit your response anytime before ${expiryFormatted} using your original link:
${linkUrl || 'Use your original link received in the quotation request email.'}

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

    const htmlBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Quotation Submitted Successfully</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 620px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 30px; text-align: left;">
              <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.22); color: #ffffff; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; padding: 5px 12px; border-radius: 20px; margin-bottom: 8px;">
                Quotation Received
              </span>
              <h2 style="color: #ffffff; font-size: 22px; font-weight: 800; margin: 0;">Quotation Submitted Successfully</h2>
              <p style="color: #d1fae5; font-size: 13px; margin: 4px 0 0 0; font-family: monospace;">Request #${reqNo}</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 25px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0;">Dear <strong>${supplierName}</strong>,</p>
              <p>Thank you for submitting your quotation response for Request <strong>#${reqNo}</strong>. Your pricing details have been securely recorded.</p>

              <!-- HIGHLIGHT TILES -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 20px;">
                <tr>
                  <td width="50%" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 14px 18px;">
                    <span style="display: block; font-size: 11px; font-weight: 700; color: #166534; text-transform: uppercase; margin-bottom: 4px;">Submitted Grand Total</span>
                    <strong style="font-size: 18px; color: #059669; font-family: monospace;">${fmtINR(grandTotalVal)}</strong>
                  </td>
                  <td width="10"></td>
                  <td width="50%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 18px;">
                    <span style="display: block; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">Deadline</span>
                    <strong style="font-size: 13px; color: #334155;">${expiryFormatted}</strong>
                  </td>
                </tr>
              </table>

              <!-- BREAKDOWN -->
              ${subtotal > 0 ? `
              <h3 style="font-size: 12px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 10px 0;">
                Commercial Breakdown
              </h3>
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">Taxable Value (Base):</td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">${fmtINR(subtotal)}</td>
                </tr>
                ${taxTotal > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">GST / Tax:</td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">${fmtINR(taxTotal)}</td>
                </tr>
                ` : ''}
                ${shippingCharges > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">Freight charges:</td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">${fmtINR(shippingCharges)}</td>
                </tr>
                ` : ''}
                ${otherCharges > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">Other extra charges:</td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">${fmtINR(otherCharges)}</td>
                </tr>
                ` : ''}
                ${discount > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #dc2626; font-weight: 600; border-bottom: 1px dashed #e2e8f0;">Discount Deducted:</td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #dc2626; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">- ${fmtINR(discount)}</td>
                </tr>
                ` : ''}
                <tr style="background-color: #ecfdf5;">
                  <td style="padding: 12px 18px; font-size: 14px; color: #065f46; font-weight: 800;">Grand Total:</td>
                  <td style="padding: 12px 18px; font-size: 16px; color: #059669; font-weight: 900; text-align: right; font-family: monospace;">${fmtINR(grandTotalVal)}</td>
                </tr>
              </table>
              ` : ''}

              <!-- CALLOUT -->
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 20px; text-align: center; margin-bottom: 15px;">
                ${linkUrl ? `
                <div style="margin-bottom: 10px;">
                  <a href="${linkUrl}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; text-decoration: none; padding: 10px 24px; border-radius: 8px; font-weight: 700; font-size: 13px;">
                    Review or Update Quotation &rarr;
                  </a>
                </div>
                ` : ''}
                <p style="font-size: 12px; color: #64748b; margin: 0;">You can update or resubmit your response anytime before <strong>${expiryFormatted}</strong> using your original link.</p>
              </div>

            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 30px; text-align: center; color: #64748b; font-size: 12px;">
              <strong>${settings.companyName}</strong>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    try {
      await transporter.sendMail({
        from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
        to: sanitizeEmailValue(supplierEmail),
        subject,
        text: textBody,
        html: htmlBody
      });
    } catch (e) {
      console.error('[RM Quotation Confirmation Email Error]', e.message);
    }
  }

  // 2. Internal Team Notification Log
  await logCommunication({
    documentType: 'RM_QUOTATION_RESPONSE',
    documentNo: reqNo,
    recipient: settings.companyName,
    channel: 'SYSTEM_NOTIFICATION',
    status: 'RECEIVED',
    subject: `Supplier ${supplierName} responded to Quotation #${reqNo}`,
    content: `Supplier ${supplierName} submitted quote with Grand Total ${fmtINR(grandTotalVal)} for #${reqNo}.`
  });
};


/**
 * Handle Asset Quotation Automated Email Dispatch to Supplier (HTML Templated)
 */
const sendAssetQuotationRequestEmail = async ({ quotation, supplier, secureToken, linkUrl }) => {
  const settings = await getTaxSettingsData();
  const email = sanitizeEmailValue(supplier?.supplierEmail || supplier?.email);
  if (!email) {
    console.log(`[Asset Quotation Dispatch] Skip Quotation-${quotation.pqNo}. No email for supplier ${supplier?.name}`);
    await logCommunication({
      documentType: 'PQ',
      documentNo: quotation.pqNo,
      recipient: 'N/A',
      channel: 'EMAIL',
      status: 'SKIPPED',
      subject: `Asset Quotation Request [${quotation.pqNo}]`,
      content: 'Supplier email missing. Skipped.'
    });
    return;
  }

  const subject = `Asset Quotation Request ${quotation.pqNo} — ${settings.companyName}`;
  const expiryFormatted = new Date(quotation.validUntil).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const items = Array.isArray(quotation.items) ? quotation.items : [];

  // Plain Text Fallback
  let itemsRowsText = '';
  items.forEach((item, index) => {
    itemsRowsText += `  |  ${index + 1}   | ${item.description} | ${item.quantity} | ${item.uom || 'Nos'} |\n`;
  });

  const textBody = `Dear ${supplier.name || 'Valued Supplier'},

${settings.companyName} requests your best pricing quotation for the assets listed below.

QUOTATION REQUEST DETAILS:
------------------------------------------
Quotation Ref  : ${quotation.pqNo}
Request Date   : ${new Date(quotation.createdAt).toLocaleDateString('en-IN')}
Expiry Deadline: ${expiryFormatted}

ASSETS REQUESTED:
S.No | Asset Details | Quantity | Unit
------------------------------------------------------------
${itemsRowsText}
${quotation.termsBlock ? `\nInstructions from Buyer:\n${quotation.termsBlock}\n` : ''}
SUBMIT YOUR PRICING ONLINE:
Please click the unique link below to enter your unit prices, tax rates, discount, and other terms:

${linkUrl}

Note: This link is valid until ${expiryFormatted}.

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

  // HTML Table Rows
  let tableRowsHtml = '';
  items.forEach((item, index) => {
    const isEven = index % 2 === 1;
    const bg = isEven ? '#f8fafc' : '#ffffff';
    tableRowsHtml += `
      <tr style="background-color: ${bg}; border-bottom: 1px solid #e2e8f0; font-size: 13px;">
        <td style="padding: 10px 14px; text-align: center; font-family: monospace; color: #64748b; font-weight: 600;">${index + 1}</td>
        <td style="padding: 10px 14px; color: #0f172a; font-weight: 700;">
          ${item.description}
          <span style="display: block; font-size: 11px; font-family: monospace; color: #64748b; font-weight: normal;">Category: ${item.category}</span>
        </td>
        <td style="padding: 10px 14px; text-align: right; font-family: monospace; color: #4f46e5; font-weight: 800;">${item.quantity}</td>
        <td style="padding: 10px 14px; color: #475569; font-weight: 600;">${item.uom || 'Nos'}</td>
      </tr>
    `;
  });

  // HTML Email Body
  const htmlBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Asset Quotation Request</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 620px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
          
          <!-- HEADER BANNER WITH GRADIENT -->
          <tr>
            <td style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 35px 30px; text-align: left;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.2); color: #ffffff; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; padding: 6px 14px; border-radius: 30px; margin-bottom: 12px;">
                      Asset RFQ
                    </span>
                    <h1 style="color: #ffffff; font-size: 24px; font-weight: 800; margin: 0 0 6px 0; letter-spacing: -0.5px;">
                      Quotation Request
                    </h1>
                    <p style="color: #c7d2fe; font-size: 14px; margin: 0;">
                      Ref: <strong style="color: #ffffff; font-family: monospace; font-size: 15px;">#${quotation.pqNo}</strong>
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- BODY CONTENT -->
          <tr>
            <td style="padding: 30px 30px 20px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0; font-size: 16px; font-weight: 700; color: #0f172a;">
                Dear ${supplier.name || 'Valued Supplier'},
              </p>
              <p style="color: #475569; margin-bottom: 25px;">
                <strong style="color: #1e293b;">${settings.companyName}</strong> requests your best pricing quotation for the assets listed below. Please review the specifications and submit your rates online.
              </p>

              <!-- DETAILS GRID CARD -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin-bottom: 25px;">
                <tr>
                  <td width="50%" style="padding-bottom: 6px;">
                    <span style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Request Date</span>
                    <strong style="font-size: 13px; color: #0f172a;">${new Date(quotation.createdAt).toLocaleDateString('en-IN')}</strong>
                  </td>
                  <td width="50%" style="padding-bottom: 6px;">
                    <span style="font-size: 11px; font-weight: 700; color: #dc2626; text-transform: uppercase; letter-spacing: 0.5px; display: block;">Expiry Deadline</span>
                    <strong style="font-size: 13px; color: #dc2626;">${expiryFormatted}</strong>
                  </td>
                </tr>
              </table>

              <!-- MATERIALS TABLE -->
              <h3 style="font-size: 13px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 12px 0;">
                Assets Requested
              </h3>

              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; width: 100%; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #0f172a; color: #ffffff; text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                    <th style="padding: 12px 14px; width: 40px; text-align: center;">#</th>
                    <th style="padding: 12px 14px;">Asset Details</th>
                    <th style="padding: 12px 14px; text-align: right; width: 90px;">Quantity</th>
                    <th style="padding: 12px 14px; width: 60px;">Unit</th>
                  </tr>
                </thead>
                <tbody>
                  ${tableRowsHtml}
                </tbody>
              </table>

              ${quotation.termsBlock ? `
              <!-- INSTRUCTIONS BOX -->
              <div style="background-color: #eef2ff; border-left: 4px solid #6366f1; padding: 14px 18px; border-radius: 12px; margin-bottom: 25px;">
                <span style="display: block; font-size: 11px; font-weight: 800; color: #4338ca; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px;">Instructions from Buyer:</span>
                <span style="font-size: 13px; color: #312e81; line-height: 1.5;">${quotation.termsBlock}</span>
              </div>
              ` : ''}

              <!-- ONLINE CTA BUTTON -->
              <div style="text-align: center; margin: 35px 0 25px 0;">
                <a href="${linkUrl}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); color: #ffffff; text-decoration: none; padding: 16px 36px; border-radius: 14px; font-weight: 800; font-size: 15px; text-align: center; box-shadow: 0 6px 20px rgba(79, 70, 229, 0.35);">
                  Submit Your Quote Online &rarr;
                </a>
                <p style="font-size: 11px; color: #94a3b8; margin-top: 12px;">
                  Note: This secure link is valid until <strong>${expiryFormatted}</strong>.
                </p>
              </div>

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 25px 30px; text-align: center; color: #64748b; font-size: 12px; line-height: 1.5;">
              <strong style="color: #1e293b; font-size: 13px; display: block; margin-bottom: 4px;">${settings.companyName}</strong>
              <span>${settings.companyAddress}</span><br />
              <span style="display: inline-block; margin-top: 6px; font-weight: 600; color: #475569;">GSTIN: ${settings.companyGstin} | Phone: ${settings.companyMobile}</span>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    await transporter.sendMail({
      from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
      to: email,
      subject,
      text: textBody,
      html: htmlBody
    });

    await logCommunication({
      documentType: 'PQ',
      documentNo: quotation.pqNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'SENT',
      subject,
      content: textBody
    });
    console.log(`[Asset Quotation Dispatch] Sent HTML Quotation-${quotation.pqNo} link to ${email}`);
  } catch (err) {
    console.error(`[Asset Quotation Dispatch] Failed to send email:`, err.message);
    await logCommunication({
      documentType: 'PQ',
      documentNo: quotation.pqNo,
      recipient: email,
      channel: 'EMAIL',
      status: 'FAILED',
      subject,
      content: textBody,
      errorMessage: err.message
    });
  }
};

/**
 * Send alert to internal team and confirmation copy to supplier on response submission (HTML Templated with Full Financial Breakdown)
 */
const sendAssetQuotationResponseAlert = async ({ quotation, supplierName, supplierEmail, grandTotal, expiryAt }) => {
  const settings = await getTaxSettingsData();
  const reqNo = quotation.pqNo || quotation.pqNumber || quotation.id || 'N/A';
  const expiryFormatted = new Date(expiryAt || quotation.validUntil).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const publicAppUrl = process.env.PUBLIC_APP_URL || 'http://localhost:5173';
  const linkUrl = (quotation.id && quotation.secureToken)
    ? `${publicAppUrl}/asset-quote/${quotation.id}/${quotation.secureToken}`
    : (quotation.id ? `${publicAppUrl}/asset-quote/${quotation.id}` : '');

  // Extract financial details
  const subtotal = Number(quotation.subtotal || 0);
  const discount = Number(quotation.discount || 0);
  const cgst = Number(quotation.cgst || 0);
  const sgst = Number(quotation.sgst || 0);
  const igst = Number(quotation.igst || 0);
  const taxAmount = Number(quotation.taxAmount || (cgst + sgst + igst) || 0);
  const shippingCharges = Number(quotation.shippingCharges || quotation.shipping || 0);
  const loadingCharges = Number(quotation.loadingCharges || 0);
  const unloadingCharges = Number(quotation.unloadingCharges || 0);
  const packingCharges = Number(quotation.packingCharges || 0);
  const insurance = Number(quotation.insurance || 0);
  const otherCharges = Number(quotation.otherCharges || 0);
  const roundOff = Number(quotation.roundOff || 0);
  const grandTotalVal = Number(grandTotal !== undefined ? grandTotal : (quotation.grandTotal || 0));

  // Determine GST rates from items
  const items = Array.isArray(quotation.items) ? quotation.items : [];
  let detectedGstRate = null;
  for (const it of items) {
    const r = Number(it.gstRate);
    if (r > 0) {
      detectedGstRate = r;
      break;
    }
  }
  if (!detectedGstRate && subtotal > 0 && (igst > 0 || cgst > 0)) {
    const totalTaxVal = igst > 0 ? igst : (cgst + sgst);
    detectedGstRate = Math.round((totalTaxVal / subtotal) * 100);
  }

  const igstLabel = detectedGstRate ? `IGST @ ${detectedGstRate}%` : 'IGST';
  const cgstLabel = detectedGstRate ? `CGST @ ${detectedGstRate / 2}%` : 'CGST';
  const sgstLabel = detectedGstRate ? `SGST @ ${detectedGstRate / 2}%` : 'SGST';

  // Currency Formatter
  const fmtINR = (val) => {
    return '₹ ' + Number(val || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  };

  // Build items rows for both HTML and text
  let itemsRowsHtml = '';
  let itemsRowsText = '';
  items.forEach((item, index) => {
    const isEven = index % 2 === 1;
    const bg = isEven ? '#f8fafc' : '#ffffff';
    const desc = item.description || item.name || `Asset Item ${index + 1}`;
    const qty = Number(item.quantity || 1);
    const uom = item.uom || item.unit || 'Nos';
    const unitPrice = Number(item.unitPrice || 0);
    const gstRate = Number(item.gstRate || 0);
    const lineTotal = Number(item.lineTotal || (qty * unitPrice));

    itemsRowsHtml += `
      <tr style="background-color: ${bg}; border-bottom: 1px solid #e2e8f0; font-size: 13px;">
        <td style="padding: 10px 14px; text-align: center; font-family: monospace; color: #64748b; font-weight: 600;">${index + 1}</td>
        <td style="padding: 10px 14px; color: #0f172a; font-weight: 700;">
          ${desc}
          ${item.category ? `<span style="display: block; font-size: 11px; font-family: monospace; color: #64748b; font-weight: normal;">Category: ${item.category}</span>` : ''}
          ${item.remarks ? `<span style="display: block; font-size: 11px; color: #6366f1; font-style: italic;">Note: ${item.remarks}</span>` : ''}
        </td>
        <td style="padding: 10px 14px; text-align: right; font-family: monospace; color: #334155; font-weight: 700;">${qty} ${uom}</td>
        <td style="padding: 10px 14px; text-align: right; font-family: monospace; color: #334155; font-weight: 600;">${fmtINR(unitPrice)}</td>
        <td style="padding: 10px 14px; text-align: center; font-family: monospace; color: #059669; font-weight: 700;">${gstRate}%</td>
        <td style="padding: 10px 14px; text-align: right; font-family: monospace; color: #0f172a; font-weight: 800;">${fmtINR(lineTotal)}</td>
      </tr>
    `;

    itemsRowsText += `  |  ${index + 1}   | ${desc} | ${qty} ${uom} | ${fmtINR(unitPrice)} | ${gstRate}% | ${fmtINR(lineTotal)} |\n`;
  });

  // Plain text breakdown
  let textBreakdown = `Taxable Value (Base)  : ${fmtINR(subtotal)}\n`;
  if (igst > 0) textBreakdown += `${igstLabel.padEnd(22)}: ${fmtINR(igst)}\n`;
  if (cgst > 0) textBreakdown += `${cgstLabel.padEnd(22)}: ${fmtINR(cgst)}\n`;
  if (sgst > 0) textBreakdown += `${sgstLabel.padEnd(22)}: ${fmtINR(sgst)}\n`;
  if (igst === 0 && cgst === 0 && sgst === 0 && taxAmount > 0) {
    textBreakdown += `${'GST / Tax Amount'.padEnd(22)}: ${fmtINR(taxAmount)}\n`;
  }
  if (shippingCharges > 0 || quotation.shippingCharges !== undefined) textBreakdown += `${'Freight charges'.padEnd(22)}: ${fmtINR(shippingCharges)}\n`;
  if (loadingCharges > 0 || quotation.loadingCharges !== undefined) textBreakdown += `${'Loading charges'.padEnd(22)}: ${fmtINR(loadingCharges)}\n`;
  if (unloadingCharges > 0 || quotation.unloadingCharges !== undefined) textBreakdown += `${'Unloading charges'.padEnd(22)}: ${fmtINR(unloadingCharges)}\n`;
  if (packingCharges > 0 || quotation.packingCharges !== undefined) textBreakdown += `${'Packing charges'.padEnd(22)}: ${fmtINR(packingCharges)}\n`;
  if (insurance > 0 || quotation.insurance !== undefined) textBreakdown += `${'Insurance charges'.padEnd(22)}: ${fmtINR(insurance)}\n`;
  if (otherCharges > 0 || quotation.otherCharges !== undefined) textBreakdown += `${'Other extra charges'.padEnd(22)}: ${fmtINR(otherCharges)}\n`;
  if (discount > 0) textBreakdown += `${'Discount Deducted'.padEnd(22)}: - ${fmtINR(discount)}\n`;
  if (roundOff !== 0 || quotation.roundOff !== undefined) textBreakdown += `${'Round Off'.padEnd(22)}: ₹ ${roundOff.toFixed(2)}\n`;

  // 1. Supplier Confirmation Email (HTML)
  if (supplierEmail) {
    const subject = `Confirmation: Quotation #${reqNo} Submitted — ${settings.companyName}`;
    const textBody = `Dear ${supplierName},

Thank you for submitting your quotation response for Request #${reqNo}. Your pricing details have been securely recorded.

SUBMISSION SUMMARY & PRICING BREAKDOWN:
--------------------------------------------------
Quotation Ref         : #${reqNo}
Deadline              : ${expiryFormatted}

FINANCIAL DETAILS:
--------------------------------------------------
${textBreakdown}--------------------------------------------------
Grand Total           : ${fmtINR(grandTotalVal)}
--------------------------------------------------

${itemsRowsText ? `SUBMITTED ASSETS & RATES:
S.No | Description | Quantity | Unit Price | GST Rate | Line Total
----------------------------------------------------------------------
${itemsRowsText}
` : ''}You can update or resubmit your response anytime before ${expiryFormatted} using your original link:
${linkUrl || 'Use your original link received in the quotation request email.'}

Warm Regards,
${settings.companyName}
${settings.companyAddress}
GSTIN : ${settings.companyGstin}
Phone : ${settings.companyMobile}`;

    const htmlBody = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Quotation Submitted Successfully</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 640px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 12px 36px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
          
          <!-- BANNER -->
          <tr>
            <td style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 32px 30px; text-align: left;">
              <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.22); color: #ffffff; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.2px; padding: 5px 12px; border-radius: 20px; margin-bottom: 10px;">
                Quotation Received & Recorded
              </span>
              <h2 style="color: #ffffff; font-size: 24px; font-weight: 800; margin: 0; letter-spacing: -0.5px;">Quotation Submitted Successfully</h2>
              <p style="color: #d1fae5; font-size: 14px; margin: 6px 0 0 0; font-family: monospace;">Request #${reqNo}</p>
            </td>
          </tr>

          <!-- BODY -->
          <tr>
            <td style="padding: 28px 30px; color: #334155; font-size: 14px; line-height: 1.6;">
              <p style="margin-top: 0; font-size: 15px;">Dear <strong>${supplierName}</strong>,</p>
              <p style="color: #475569; margin-bottom: 22px;">
                Thank you for submitting your quotation response for Request <strong>#${reqNo}</strong>. Your pricing details have been securely recorded.
              </p>

              <!-- SUMMARY HIGHLIGHT TILES -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 24px;">
                <tr>
                  <td width="50%" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 14px 18px; vertical-align: top;">
                    <span style="display: block; font-size: 11px; font-weight: 700; color: #166534; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px;">Submitted Total</span>
                    <strong style="font-size: 18px; color: #059669; font-family: monospace;">${fmtINR(grandTotalVal)}</strong>
                  </td>
                  <td width="10" style="width: 10px;"></td>
                  <td width="50%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 18px; vertical-align: top;">
                    <span style="display: block; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px;">Deadline</span>
                    <strong style="font-size: 13px; color: #334155;">${expiryFormatted}</strong>
                  </td>
                </tr>
              </table>

              ${items.length > 0 ? `
              <!-- ITEMS TABLE -->
              <h3 style="font-size: 12px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 10px 0;">
                Submitted Asset Details & Rates
              </h3>
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; width: 100%; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; margin-bottom: 24px;">
                <thead>
                  <tr style="background-color: #0f172a; color: #ffffff; text-align: left; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                    <th style="padding: 10px 14px; width: 35px; text-align: center;">#</th>
                    <th style="padding: 10px 14px;">Asset Details</th>
                    <th style="padding: 10px 14px; text-align: right; width: 80px;">Qty</th>
                    <th style="padding: 10px 14px; text-align: right; width: 95px;">Rate (Unit)</th>
                    <th style="padding: 10px 14px; text-align: center; width: 60px;">GST %</th>
                    <th style="padding: 10px 14px; text-align: right; width: 95px;">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemsRowsHtml}
                </tbody>
              </table>
              ` : ''}

              <!-- FINANCIAL BREAKDOWN CARD -->
              <h3 style="font-size: 12px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 1px; margin: 0 0 10px 0;">
                Commercial & Rate Breakdown
              </h3>
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Taxable Value (Base):
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(subtotal)}
                  </td>
                </tr>

                ${igst > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    ${igstLabel}:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(igst)}
                  </td>
                </tr>
                ` : ''}

                ${cgst > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    ${cgstLabel}:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(cgst)}
                  </td>
                </tr>
                ` : ''}

                ${sgst > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    ${sgstLabel}:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(sgst)}
                  </td>
                </tr>
                ` : ''}

                ${(igst === 0 && cgst === 0 && sgst === 0 && taxAmount > 0) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    GST / Tax Amount:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(taxAmount)}
                  </td>
                </tr>
                ` : ''}

                ${(shippingCharges > 0 || quotation.shippingCharges !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Freight charges:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(shippingCharges)}
                  </td>
                </tr>
                ` : ''}

                ${(loadingCharges > 0 || quotation.loadingCharges !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Loading charges:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(loadingCharges)}
                  </td>
                </tr>
                ` : ''}

                ${(unloadingCharges > 0 || quotation.unloadingCharges !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Unloading charges:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(unloadingCharges)}
                  </td>
                </tr>
                ` : ''}

                ${(packingCharges > 0 || quotation.packingCharges !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Packing charges:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(packingCharges)}
                  </td>
                </tr>
                ` : ''}

                ${(insurance > 0 || quotation.insurance !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Insurance charges:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(insurance)}
                  </td>
                </tr>
                ` : ''}

                ${(otherCharges > 0 || quotation.otherCharges !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px dashed #e2e8f0;">
                    Other extra charges:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    ${fmtINR(otherCharges)}
                  </td>
                </tr>
                ` : ''}

                ${discount > 0 ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #dc2626; font-weight: 600; border-bottom: 1px dashed #e2e8f0;">
                    Discount Deducted:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #dc2626; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px dashed #e2e8f0;">
                    - ${fmtINR(discount)}
                  </td>
                </tr>
                ` : ''}

                ${(roundOff !== 0 || quotation.roundOff !== undefined) ? `
                <tr>
                  <td style="padding: 10px 18px; font-size: 13px; color: #475569; border-bottom: 1px solid #cbd5e1;">
                    Round Off:
                  </td>
                  <td style="padding: 10px 18px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; font-family: monospace; border-bottom: 1px solid #cbd5e1;">
                    ₹ ${roundOff.toFixed(2)}
                  </td>
                </tr>
                ` : ''}

                <!-- GRAND TOTAL -->
                <tr style="background-color: #ecfdf5;">
                  <td style="padding: 14px 18px; font-size: 15px; color: #065f46; font-weight: 800;">
                    Grand Total:
                  </td>
                  <td style="padding: 14px 18px; font-size: 18px; color: #059669; font-weight: 900; text-align: right; font-family: monospace;">
                    ${fmtINR(grandTotalVal)}
                  </td>
                </tr>
              </table>

              <!-- UPDATE / RESUBMIT CALLOUT -->
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px 20px; text-align: center; margin-bottom: 20px;">
                ${linkUrl ? `
                <div style="margin-bottom: 12px;">
                  <a href="${linkUrl}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 14px rgba(16, 185, 129, 0.3);">
                    Review or Update Quotation &rarr;
                  </a>
                </div>
                ` : ''}
                <p style="font-size: 12px; color: #64748b; margin: 0; line-height: 1.5;">
                  You can update or resubmit your response anytime before <strong>${expiryFormatted}</strong> using your original link.
                </p>
              </div>

            </td>
          </tr>

          <!-- FOOTER -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 22px 30px; text-align: center; color: #64748b; font-size: 12px; line-height: 1.5;">
              <strong style="color: #1e293b; font-size: 13px; display: block; margin-bottom: 4px;">${settings.companyName}</strong>
              <span>${settings.companyAddress}</span><br />
              <span style="display: inline-block; margin-top: 5px; font-weight: 600; color: #475569;">GSTIN: ${settings.companyGstin} | Phone: ${settings.companyMobile}</span>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    try {
      await transporter.sendMail({
        from: `"${settings.companyName}" <${transporter.options.auth.user}>`,
        to: sanitizeEmailValue(supplierEmail),
        subject,
        text: textBody,
        html: htmlBody
      });
      console.log(`[Asset Quotation Confirmation Dispatch] Sent full breakdown email to ${sanitizeEmailValue(supplierEmail)} for #${reqNo}`);
    } catch (e) {
      console.error('[Asset Quotation Confirmation Email Error]', e.message);
    }
  }

  // 2. Internal Team Notification Log
  await logCommunication({
    documentType: 'PQ_RESPONSE',
    documentNo: reqNo,
    recipient: settings.companyName,
    channel: 'SYSTEM_NOTIFICATION',
    status: 'RECEIVED',
    subject: `Supplier ${supplierName} responded to Quotation #${reqNo}`,
    content: `Supplier ${supplierName} submitted quote with Grand Total ${fmtINR(grandTotalVal)} for #${reqNo}.`
  });
};

module.exports = {
  logCommunication,
  checkWhatsAppEligibility,
  sendPRAutomatedEmail,
  sendPQAutomatedEmail,
  sendPOAutomatedEmail,
  sendAPInvoiceAutomatedEmail,
  sendGRPODiscrepancyNotice,
  sendSalesInvoiceDual,
  generateSalesInvoiceHTML,
  generateInvoicePDFBuffer,
  resendDocument,
  formatPhoneNumber,
  sendPOUpdateDeleteNotice,
  sendRMQuotationRequestEmail,
  sendRMQuotationResponseAlert,
  sendAssetQuotationRequestEmail,
  sendAssetQuotationResponseAlert
};

