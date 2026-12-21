import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';

export const GSTR_COLUMNS = [
  { key: 'gstin', label: 'GSTIN of supplier', width: 21, color: 'navy', align: 'left' },
  { key: 'tradeName', label: 'Trade/Legal name', width: 32, color: 'navy', align: 'left' },
  { key: 'mobile', label: 'Mobile / Phone No', width: 17, color: 'amber', align: 'left' },
  { key: 'email', label: 'Email', width: 28, color: 'amber', align: 'left' },
  { key: 'address', label: 'Address', width: 46, color: 'amber', align: 'left' },
  { key: 'invoiceNumber', label: 'Invoice number', width: 20, color: 'navy', align: 'left' },
  { key: 'invoiceType', label: 'Invoice type', width: 14, color: 'navy', align: 'center' },
  { key: 'invoiceDate', label: 'Invoice Date', width: 14, color: 'navy', align: 'center' },
  { key: 'invoiceValue', label: 'Invoice Value(₹)', width: 17, color: 'navy', align: 'right', isNum: true },
  { key: 'placeOfSupply', label: 'Place of supply', width: 18, color: 'navy', align: 'left' },
  { key: 'taxableValue', label: 'Taxable Value (₹)', width: 18, color: 'navy', align: 'right', isNum: true },
  { key: 'igst', label: 'Integrated Tax(₹)', width: 17, color: 'navy', align: 'right', isNum: true },
  { key: 'cgst', label: 'Central Tax(₹)', width: 16, color: 'navy', align: 'right', isNum: true },
  { key: 'sgst', label: 'State/UT Tax(₹)', width: 16, color: 'navy', align: 'right', isNum: true },
  { key: 'cess', label: 'Cess(₹)', width: 12, color: 'navy', align: 'right', isNum: true },
  { key: 'gstrPeriod', label: 'GSTR Period', width: 13, color: 'navy', align: 'center' },
  { key: 'remarks', label: 'Remarks', width: 26, color: 'yellow', align: 'left' },
];

const MODULE_META = {
  sales: { label: 'Sales', title: 'Sales GST Register', partyLabel: 'Customer', rgb: [27, 54, 93], hex: 'FF1B365D' },
  purchase: { label: 'Purchase', title: 'Purchase GST Register', partyLabel: 'Vendor', rgb: [27, 54, 93], hex: 'FF1B365D' },
  expense: { label: 'Expense', title: 'Expense GST Register', partyLabel: 'Vendor', rgb: [27, 54, 93], hex: 'FF1B365D' },
  asset: { label: 'Asset', title: 'Asset GST Register', partyLabel: 'Vendor', rgb: [27, 54, 93], hex: 'FF1B365D' },
};

const EXCEL_HEADER_STYLES = {
  navy: { fill: 'FF1B365D', font: 'FFFFFFFF' },
  amber: { fill: 'FFF5B400', font: 'FF111827' },
  yellow: { fill: 'FFFFFF00', font: 'FFDC2626' },
};

const PDF_HEADER_RGB = {
  navy: { bg: [27, 54, 93], fg: [255, 255, 255] },
  amber: { bg: [245, 180, 0], fg: [17, 24, 39] },
  yellow: { bg: [255, 255, 0], fg: [185, 28, 28] },
};

const fmtNum = (val) =>
  Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtRsPdf = (val) => `Rs. ${fmtNum(val)}`;

const round2 = (v) => Number((Math.round(Number(v || 0) * 100) / 100).toFixed(2));

const getRowSlabs = (r) => {
  if (Array.isArray(r.gstSlabs) && r.gstSlabs.length > 0) return r.gstSlabs;
  return [
    {
      rate: Number(r.gstRate ?? 0),
      taxableValue: Number(r.taxableValue || 0),
      igst: Number(r.igst || 0),
      cgst: Number(r.cgst || 0),
      sgst: Number(r.sgst || 0),
      cess: Number(r.cess || 0),
      totalTax:
        Number(r.igst || 0) + Number(r.cgst || 0) + Number(r.sgst || 0) + Number(r.cess || 0),
      sources: ['Items'],
    },
  ];
};

const formatRemarksWithSlabs = (r) => {
  const base = String(r.remarks || '').trim();
  const slabs = getRowSlabs(r);
  if (slabs.length <= 1) return base;
  const parts = slabs.map((s) => `${s.rate}%: ${fmtNum(s.totalTax)}`).join(', ');
  return base ? `${base} | GST ${parts}` : `GST ${parts}`;
};

const buildSlabBreakdownRows = (rows) => {
  const out = [];
  rows.forEach((r) => {
    getRowSlabs(r).forEach((s) => {
      out.push({
        invoiceNumber: r.invoiceNumber || '',
        invoiceDate: r.invoiceDate || '',
        tradeName: r.tradeName || '-',
        gstin: r.gstin || '',
        rateLabel: `${s.rate}%`,
        rate: Number(s.rate || 0),
        sources: Array.isArray(s.sources) && s.sources.length ? s.sources.join(', ') : 'Items',
        taxableValue: round2(s.taxableValue),
        igst: round2(s.igst),
        cgst: round2(s.cgst),
        sgst: round2(s.sgst),
        cess: round2(s.cess),
        totalTax: round2(
          s.totalTax !== undefined ? s.totalTax : Number(s.igst || 0) + Number(s.cgst || 0) + Number(s.sgst || 0) + Number(s.cess || 0)
        ),
      });
    });
  });
  return out;
};

const safeFileSlug = (s) =>
  String(s || 'export')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const triggerDownload = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const thinBorder = {
  top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
  right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
};

function populateGstrSheet(ws, rows, totals) {
  ws.columns = GSTR_COLUMNS.map((c) => ({ header: c.label, key: c.key, width: c.width }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: GSTR_COLUMNS.length } };

  const headerRow = ws.getRow(1);
  headerRow.height = 28;
  GSTR_COLUMNS.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    const style = EXCEL_HEADER_STYLES[col.color];
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: style.fill } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: style.font } };
    cell.alignment = { vertical: 'middle', horizontal: col.align === 'right' ? 'right' : 'center', wrapText: true };
    cell.border = thinBorder;
  });

  rows.forEach((r, idx) => {
    const rowValues = GSTR_COLUMNS.map((col) => {
      if (col.key === 'remarks') return formatRemarksWithSlabs(r);
      const v = r[col.key];
      if (col.isNum) return Number(v || 0);
      return v === null || v === undefined ? '' : String(v);
    });
    const exRow = ws.addRow(rowValues);
    const isAlt = idx % 2 === 1;
    exRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const col = GSTR_COLUMNS[colNumber - 1];
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
      if (isAlt) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: col.align,
        wrapText: col.key === 'address' || col.key === 'tradeName' || col.key === 'remarks',
      };
      if (col.isNum) cell.numFmt = '#,##0.00';
      cell.border = thinBorder;
    });
  });

  const totalRowValues = GSTR_COLUMNS.map((col) => {
    if (col.key === 'tradeName') return `TOTAL (${rows.length} records)`;
    if (col.key === 'invoiceValue') return Number(totals.total || 0);
    if (col.key === 'taxableValue') return Number(totals.taxableValue || 0);
    if (col.key === 'igst') return Number(totals.igst || 0);
    if (col.key === 'cgst') return Number(totals.cgst || 0);
    if (col.key === 'sgst') return Number(totals.sgst || 0);
    if (col.key === 'cess') return Number(totals.cess || 0);
    return '';
  });
  const totalRow = ws.addRow(totalRowValues);
  totalRow.height = 22;
  totalRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    const col = GSTR_COLUMNS[colNumber - 1];
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1B365D' } };
    cell.alignment = { vertical: 'middle', horizontal: col.align };
    if (col.isNum) cell.numFmt = '#,##0.00';
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF1B365D' } },
      bottom: { style: 'double', color: { argb: 'FF1B365D' } },
      left: thinBorder.left,
      right: thinBorder.right,
    };
  });
}

function populateSlabBreakdownSheet(ws, slabRows, accentHex) {
  const cols = [
    { header: 'Invoice Number', key: 'invoiceNumber', width: 20, align: 'left' },
    { header: 'Invoice Date', key: 'invoiceDate', width: 14, align: 'center' },
    { header: 'Party Name', key: 'tradeName', width: 30, align: 'left' },
    { header: 'GSTIN', key: 'gstin', width: 20, align: 'left' },
    { header: 'GST Rate', key: 'rateLabel', width: 11, align: 'center' },
    { header: 'Applied On', key: 'sources', width: 20, align: 'left' },
    { header: 'Taxable Value (₹)', key: 'taxableValue', width: 18, align: 'right', isNum: true },
    { header: 'IGST (₹)', key: 'igst', width: 16, align: 'right', isNum: true },
    { header: 'CGST (₹)', key: 'cgst', width: 16, align: 'right', isNum: true },
    { header: 'SGST (₹)', key: 'sgst', width: 16, align: 'right', isNum: true },
    { header: 'Cess (₹)', key: 'cess', width: 12, align: 'right', isNum: true },
    { header: 'Total Tax (₹)', key: 'totalTax', width: 16, align: 'right', isNum: true },
  ];
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };

  const hr = ws.getRow(1);
  hr.height = 24;
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentHex } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: c.align === 'right' ? 'right' : 'center' };
    cell.border = thinBorder;
  });

  const totals = { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, totalTax: 0 };
  slabRows.forEach((sr, idx) => {
    totals.taxableValue = round2(totals.taxableValue + sr.taxableValue);
    totals.igst = round2(totals.igst + sr.igst);
    totals.cgst = round2(totals.cgst + sr.cgst);
    totals.sgst = round2(totals.sgst + sr.sgst);
    totals.cess = round2(totals.cess + sr.cess);
    totals.totalTax = round2(totals.totalTax + sr.totalTax);

    const row = ws.addRow(cols.map((c) => (c.isNum ? Number(sr[c.key] || 0) : sr[c.key])));
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const c = cols[colNumber - 1];
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      cell.alignment = { vertical: 'middle', horizontal: c.align };
      if (c.isNum) cell.numFmt = '#,##0.00';
      cell.border = thinBorder;
    });
  });

  const tr = ws.addRow([
    `TOTAL (${slabRows.length} slab lines)`,
    '', '', '', '', '',
    totals.taxableValue,
    totals.igst,
    totals.cgst,
    totals.sgst,
    totals.cess,
    totals.totalTax,
  ]);
  tr.height = 22;
  tr.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    const c = cols[colNumber - 1];
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1B365D' } };
    cell.alignment = { vertical: 'middle', horizontal: c.align };
    if (c.isNum) cell.numFmt = '#,##0.00';
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF1B365D' } },
      bottom: { style: 'double', color: { argb: 'FF1B365D' } },
      left: thinBorder.left,
      right: thinBorder.right,
    };
  });
}

function populateSummarySheet(ws, dimLabel, summaryRows, totals, accentHex) {
  const cols = [
    { header: dimLabel, key: 'label', width: 30, align: 'left' },
    { header: 'Invoices', key: 'invoices', width: 12, align: 'right', isInt: true },
    { header: 'Credit Notes', key: 'creditNotes', width: 14, align: 'right', isInt: true },
    { header: 'Debit Notes', key: 'debitNotes', width: 13, align: 'right', isInt: true },
    { header: 'Taxable Value (₹)', key: 'taxableValue', width: 18, align: 'right', isNum: true },
    { header: 'IGST (₹)', key: 'igst', width: 16, align: 'right', isNum: true },
    { header: 'CGST (₹)', key: 'cgst', width: 16, align: 'right', isNum: true },
    { header: 'SGST (₹)', key: 'sgst', width: 16, align: 'right', isNum: true },
    { header: 'Total (₹)', key: 'total', width: 18, align: 'right', isNum: true },
  ];
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const hr = ws.getRow(1);
  hr.height = 24;
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentHex } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', horizontal: c.align };
    cell.border = thinBorder;
  });

  summaryRows.forEach((sr, idx) => {
    const row = ws.addRow(cols.map((c) => (c.isNum || c.isInt ? Number(sr[c.key] || 0) : sr[c.key])));
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const c = cols[colNumber - 1];
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1F2937' } };
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      cell.alignment = { vertical: 'middle', horizontal: c.align };
      if (c.isNum) cell.numFmt = '#,##0.00';
      if (c.isInt) cell.numFmt = '#,##0';
      cell.border = thinBorder;
    });
  });

  const tr = ws.addRow([
    'Total',
    totals.invoices,
    totals.creditNotes,
    totals.debitNotes,
    totals.taxableValue,
    totals.igst,
    totals.cgst,
    totals.sgst,
    totals.total,
  ]);
  tr.height = 22;
  tr.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    const c = cols[colNumber - 1];
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1B365D' } };
    cell.alignment = { vertical: 'middle', horizontal: c.align };
    if (c.isNum) cell.numFmt = '#,##0.00';
    if (c.isInt) cell.numFmt = '#,##0';
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF1B365D' } },
      bottom: { style: 'double', color: { argb: 'FF1B365D' } },
      left: thinBorder.left,
      right: thinBorder.right,
    };
  });
}

export async function exportGstHubExcel({
  moduleKey,
  periodLabel,
  viewTab,
  dimLabel,
  rows,
  summaryRows,
  totals,
}) {
  const meta = MODULE_META[moduleKey] || MODULE_META.sales;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Manufacturing ERP';
  wb.created = new Date();

  if (viewTab !== 'invoices' && Array.isArray(summaryRows) && summaryRows.length > 0) {
    const sumSheet = wb.addWorksheet(`${meta.label} ${dimLabel} Summary`.slice(0, 31));
    populateSummarySheet(sumSheet, dimLabel, summaryRows, totals, meta.hex);
  }

  const gstrSheet = wb.addWorksheet(`${meta.label} GSTR Register`.slice(0, 31));
  populateGstrSheet(gstrSheet, rows, totals);

  const hasMultiSlab = rows.some((r) => getRowSlabs(r).length > 1);
  if (hasMultiSlab) {
    const slabRows = buildSlabBreakdownRows(rows);
    const slabSheet = wb.addWorksheet(`${meta.label} GST Slabs`.slice(0, 31));
    populateSlabBreakdownSheet(slabSheet, slabRows, meta.hex);
  }

  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(blob, `gst_${safeFileSlug(moduleKey)}_${safeFileSlug(periodLabel)}_${stamp}.xlsx`);
}

function drawPdfHeader(doc, meta, periodLabel, viewLabel, recordCount, pageW, margin) {
  const [r, g, b] = meta.rgb;
  doc.setFillColor(r, g, b);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setFillColor(245, 180, 0);
  doc.rect(0, 24, pageW, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(meta.title.toUpperCase(), margin, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text(`Period (Invoice Date): ${periodLabel}   |   View: ${viewLabel}   |   Records: ${recordCount}`, margin, 18.5);

  const istNow = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date());
  doc.setFontSize(7.6);
  doc.text(`Generated: ${istNow} IST`, pageW - margin, 11.5, { align: 'right' });
  doc.text('Manufacturing ERP · Finance & GST Hub', pageW - margin, 18.5, { align: 'right' });
}

function drawPdfKpiStrip(doc, totals, meta, y, pageW, margin) {
  const cards = [
    { label: 'INVOICES', val: String(totals.invoices + totals.creditNotes + totals.debitNotes), accent: meta.rgb },
    { label: 'TAXABLE VALUE', val: fmtRsPdf(totals.taxableValue), accent: [27, 54, 93] },
    { label: 'CGST', val: fmtRsPdf(totals.cgst), accent: [13, 148, 136] },
    { label: 'SGST', val: fmtRsPdf(totals.sgst), accent: [37, 99, 235] },
    { label: 'IGST', val: fmtRsPdf(totals.igst), accent: [124, 58, 237] },
    { label: 'GRAND TOTAL', val: fmtRsPdf(totals.total), accent: [245, 180, 0] },
  ];
  const gap = 3;
  const usable = pageW - margin * 2;
  const cw = (usable - gap * (cards.length - 1)) / cards.length;
  const ch = 15;

  cards.forEach((c, idx) => {
    const x = margin + idx * (cw + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, cw, ch, 1.5, 1.5, 'FD');

    doc.setFillColor(...c.accent);
    doc.rect(x, y, cw, 1.3, 'F');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6);
    doc.text(c.label, x + 2.5, y + 5.5);

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.text(c.val, x + 2.5, y + 11.8);
  });

  return y + ch + 5;
}

function drawPdfTable(doc, { cols, bodyRows, totalRow, startY, pageW, pageH, margin, meta, periodLabel, viewLabel, recordCount }) {
  const headerH = 9.5;
  const lineH = 3.1;
  const padX = 1.2;
  const padY = 1.5;

  const drawHeaderRow = (yPos) => {
    let x = margin;
    cols.forEach((col) => {
      const style = PDF_HEADER_RGB[col.color] || { bg: meta.rgb, fg: [255, 255, 255] };
      doc.setFillColor(...style.bg);
      doc.rect(x, yPos, col.w, headerH, 'F');
      doc.setDrawColor(209, 213, 219);
      doc.setLineWidth(0.15);
      doc.rect(x, yPos, col.w, headerH, 'S');
      doc.setTextColor(...style.fg);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(col.headerSize || 5.4);
      const lines = doc.splitTextToSize(col.label, col.w - padX * 1.4).slice(0, 2);
      const totalTextH = lines.length * 2.5;
      let ty = yPos + (headerH - totalTextH) / 2 + 2.1;
      lines.forEach((ln) => {
        const tx = col.align === 'right' ? x + col.w - padX : col.align === 'center' ? x + col.w / 2 : x + padX;
        doc.text(ln, tx, ty, { align: col.align });
        ty += 2.5;
      });
      x += col.w;
    });
    return yPos + headerH;
  };

  let y = drawHeaderRow(startY);

  bodyRows.forEach((rowObj, idx) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(colFontSize(cols));

    const wrappedCols = cols.map((col) => {
      const raw = rowObj[col.key];
      const text = col.isNum ? fmtNum(raw) : String(raw ?? '');
      const lines = doc.splitTextToSize(text, col.w - padX * 1.5).slice(0, col.maxLines || 3);
      return lines;
    });
    const maxLines = Math.max(1, ...wrappedCols.map((l) => l.length));
    const rowH = Math.max(5.8, maxLines * lineH + padY * 1.4);

    if (y + rowH > pageH - 12) {
      doc.addPage('a4', 'landscape');
      drawPdfHeader(doc, meta, periodLabel, viewLabel, recordCount, pageW, margin);
      y = drawHeaderRow(29);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, cols.reduce((s, c) => s + c.w, 0), rowH, 'F');
    }

    let x = margin;
    cols.forEach((col, cIdx) => {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.12);
      doc.rect(x, y, col.w, rowH, 'S');
      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', col.bold ? 'bold' : 'normal');
      doc.setFontSize(col.fontSize || colFontSize(cols));
      const lines = wrappedCols[cIdx];
      let ty = y + padY + 2.1;
      lines.forEach((ln) => {
        const tx = col.align === 'right' ? x + col.w - padX : col.align === 'center' ? x + col.w / 2 : x + padX;
        doc.text(ln, tx, ty, { align: col.align });
        ty += lineH;
      });
      x += col.w;
    });

    y += rowH;
  });

  if (totalRow) {
    const trH = 7.4;
    if (y + trH > pageH - 12) {
      doc.addPage('a4', 'landscape');
      drawPdfHeader(doc, meta, periodLabel, viewLabel, recordCount, pageW, margin);
      y = drawHeaderRow(29);
    }
    const tableW = cols.reduce((s, c) => s + c.w, 0);
    doc.setFillColor(219, 234, 254);
    doc.rect(margin, y, tableW, trH, 'F');
    doc.setDrawColor(27, 54, 93);
    doc.setLineWidth(0.35);
    doc.line(margin, y, margin + tableW, y);
    doc.line(margin, y + trH, margin + tableW, y + trH);

    let x = margin;
    cols.forEach((col) => {
      const val = totalRow[col.key];
      const text = col.isNum && val !== '' && val !== undefined ? fmtNum(val) : String(val ?? '');
      doc.setTextColor(27, 54, 93);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(col.fontSize ? col.fontSize + 0.3 : colFontSize(cols) + 0.2);
      const tx = col.align === 'right' ? x + col.w - padX : col.align === 'center' ? x + col.w / 2 : x + padX;
      if (text) doc.text(text, tx, y + 4.9, { align: col.align });
      x += col.w;
    });
    y += trH;
  }

  return y;
}

function colFontSize(cols) {
  return cols.length > 12 ? 5.0 : 7.0;
}

export function exportGstHubPdf({
  moduleKey,
  periodLabel,
  viewTab,
  viewLabel,
  dimLabel,
  rows,
  summaryRows,
  totals,
}) {
  const meta = MODULE_META[moduleKey] || MODULE_META.sales;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 6;
  const usable = pageW - margin * 2; // 285mm

  drawPdfHeader(doc, meta, periodLabel, viewLabel, rows.length, pageW, margin);
  const afterKpiY = drawPdfKpiStrip(doc, totals, meta, 29, pageW, margin);

  if (viewTab !== 'invoices' && Array.isArray(summaryRows)) {
    const sumCols = [
      { key: 'label', label: dimLabel, w: 69, align: 'left', bold: true },
      { key: 'invoices', label: 'Invoices', w: 22, align: 'right' },
      { key: 'creditNotes', label: 'Credit Notes', w: 24, align: 'right' },
      { key: 'debitNotes', label: 'Debit Notes', w: 24, align: 'right' },
      { key: 'taxableValue', label: 'Taxable Value (Rs.)', w: 32, align: 'right', isNum: true },
      { key: 'igst', label: 'IGST (Rs.)', w: 27, align: 'right', isNum: true },
      { key: 'cgst', label: 'CGST (Rs.)', w: 27, align: 'right', isNum: true },
      { key: 'sgst', label: 'SGST (Rs.)', w: 27, align: 'right', isNum: true },
      { key: 'total', label: 'Total (Rs.)', w: 33, align: 'right', isNum: true, bold: true },
    ];
    const sumTotalVal =
      viewTab === 'gst'
        ? round2(summaryRows.reduce((s, sr) => s + Number(sr.total || 0), 0))
        : totals.total;
    const afterY = drawPdfTable(doc, {
      cols: sumCols,
      bodyRows: summaryRows,
      totalRow: {
        label: 'TOTAL',
        invoices: totals.invoices,
        creditNotes: totals.creditNotes,
        debitNotes: totals.debitNotes,
        taxableValue: totals.taxableValue,
        igst: totals.igst,
        cgst: totals.cgst,
        sgst: totals.sgst,
        total: sumTotalVal,
      },
      startY: afterKpiY,
      pageW,
      pageH,
      margin,
      meta,
      periodLabel,
      viewLabel,
      recordCount: rows.length,
    });
    if (viewTab === 'gst' && Math.abs(sumTotalVal - totals.total) >= 0.01) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Note: Multi-rate invoices appear under each applicable GST slab; counts in Total reflect unique documents. Round-off adjustment: ${fmtRsPdf(round2(totals.total - sumTotalVal))} (Invoice Grand Total: ${fmtRsPdf(totals.total)}).`,
        margin,
        Math.min(pageH - 12, afterY + 5.5)
      );
    }
  } else {
    // Full 17-column GSTR Register (total widths = 285mm)
    const gstrPdfRows = rows.map((r) => ({ ...r, remarks: formatRemarksWithSlabs(r) }));
    const gstrPdfCols = [
      { key: 'gstin', label: 'GSTIN of supplier', w: 21, color: 'navy', align: 'left' },
      { key: 'tradeName', label: 'Trade/Legal name', w: 26, color: 'navy', align: 'left', bold: true },
      { key: 'mobile', label: 'Mobile / Phone No', w: 15, color: 'amber', align: 'left' },
      { key: 'email', label: 'Email', w: 20, color: 'amber', align: 'left' },
      { key: 'address', label: 'Address', w: 32, color: 'amber', align: 'left', maxLines: 4 },
      { key: 'invoiceNumber', label: 'Invoice number', w: 18, color: 'navy', align: 'left' },
      { key: 'invoiceType', label: 'Invoice type', w: 11, color: 'navy', align: 'center' },
      { key: 'invoiceDate', label: 'Invoice Date', w: 13, color: 'navy', align: 'center' },
      { key: 'invoiceValue', label: 'Invoice Value (Rs.)', w: 16, color: 'navy', align: 'right', isNum: true, bold: true },
      { key: 'placeOfSupply', label: 'Place of supply', w: 15, color: 'navy', align: 'left' },
      { key: 'taxableValue', label: 'Taxable Value (Rs.)', w: 16, color: 'navy', align: 'right', isNum: true },
      { key: 'igst', label: 'Integrated Tax (Rs.)', w: 14, color: 'navy', align: 'right', isNum: true },
      { key: 'cgst', label: 'Central Tax (Rs.)', w: 13.5, color: 'navy', align: 'right', isNum: true },
      { key: 'sgst', label: 'State/UT Tax (Rs.)', w: 13.5, color: 'navy', align: 'right', isNum: true },
      { key: 'cess', label: 'Cess (Rs.)', w: 9, color: 'navy', align: 'right', isNum: true },
      { key: 'gstrPeriod', label: 'GSTR Period', w: 10, color: 'navy', align: 'center' },
      { key: 'remarks', label: 'Remarks', w: usable - 263, color: 'yellow', align: 'left', maxLines: 4 },
    ];
    drawPdfTable(doc, {
      cols: gstrPdfCols,
      bodyRows: gstrPdfRows,
      totalRow: {
        tradeName: `TOTAL (${rows.length})`,
        invoiceValue: totals.total,
        taxableValue: totals.taxableValue,
        igst: totals.igst,
        cgst: totals.cgst,
        sgst: totals.sgst,
        cess: totals.cess,
      },
      startY: afterKpiY,
      pageW,
      pageH,
      margin,
      meta,
      periodLabel,
      viewLabel,
      recordCount: rows.length,
    });

    // Append dedicated multi-rate GST slab breakdown section whenever any invoice has 2+ GST rates
    const multiRateDocs = rows.filter((r) => getRowSlabs(r).length > 1);
    if (multiRateDocs.length > 0) {
      const slabDetailRows = buildSlabBreakdownRows(multiRateDocs);
      const slabTotals = slabDetailRows.reduce(
        (acc, sr) => {
          acc.taxableValue = round2(acc.taxableValue + sr.taxableValue);
          acc.igst = round2(acc.igst + sr.igst);
          acc.cgst = round2(acc.cgst + sr.cgst);
          acc.sgst = round2(acc.sgst + sr.sgst);
          acc.totalTax = round2(acc.totalTax + sr.totalTax);
          return acc;
        },
        { taxableValue: 0, igst: 0, cgst: 0, sgst: 0, totalTax: 0 }
      );
      doc.addPage('a4', 'landscape');
      drawPdfHeader(doc, meta, periodLabel, 'Multi-Rate GST Slab Breakup', multiRateDocs.length, pageW, margin);
      const slabCols = [
        { key: 'invoiceNumber', label: 'Invoice #', w: 30, align: 'left', bold: true },
        { key: 'invoiceDate', label: 'Invoice Date', w: 22, align: 'center' },
        { key: 'tradeName', label: 'Party Name', w: 58, align: 'left' },
        { key: 'rateLabel', label: 'GST Rate', w: 18, align: 'center', bold: true },
        { key: 'sources', label: 'Applied On', w: 32, align: 'left' },
        { key: 'taxableValue', label: 'Taxable Value (Rs.)', w: 28, align: 'right', isNum: true },
        { key: 'igst', label: 'IGST (Rs.)', w: 24, align: 'right', isNum: true },
        { key: 'cgst', label: 'CGST (Rs.)', w: 24, align: 'right', isNum: true },
        { key: 'sgst', label: 'SGST (Rs.)', w: 24, align: 'right', isNum: true },
        { key: 'totalTax', label: 'Total Tax (Rs.)', w: 25, align: 'right', isNum: true, bold: true },
      ];
      drawPdfTable(doc, {
        cols: slabCols,
        bodyRows: slabDetailRows,
        totalRow: {
          invoiceNumber: `TOTAL (${multiRateDocs.length} multi-rate)`,
          taxableValue: slabTotals.taxableValue,
          igst: slabTotals.igst,
          cgst: slabTotals.cgst,
          sgst: slabTotals.sgst,
          totalTax: slabTotals.totalTax,
        },
        startY: 30,
        pageW,
        pageH,
        margin,
        meta,
        periodLabel,
        viewLabel: 'Multi-Rate GST Slab Breakup',
        recordCount: multiRateDocs.length,
      });
    }
  }

  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, pageH - 8, pageW - margin, pageH - 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(`${meta.title} · ${periodLabel} · All amounts in INR (Rs.)`, margin, pageH - 4.2);
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 4.2, { align: 'right' });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`gst_${safeFileSlug(moduleKey)}_${safeFileSlug(periodLabel)}_${stamp}.pdf`);
}
