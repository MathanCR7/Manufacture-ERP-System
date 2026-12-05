import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import { formatQty } from './productInOutUtils.js';

const COLORS = {
  NAVY_HEADER: 'FF0F172A',
  SUB_BANNER: 'FF1E1B4B',
  HEADER_BG: 'FF1E293B',
  IN_FILL: 'FFDCFCE7',
  IN_TEXT: 'FF15803D',
  OUT_FILL: 'FFFEE2E2',
  OUT_TEXT: 'FFB91C1C',
  WAIT_FILL: 'FFFEF3C7',
  WAIT_TEXT: 'FF92400E',
  ZEBRA: 'FFF8FAFC',
  TOTALS: 'FFE2E8F0',
  BORDER: 'FFCBD5E1',
  WHITE: 'FFFFFFFF',
};

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function getFileStamp() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

/**
 * Exports the Product Date-Wise Movement Matrix (IN = Green, OUT Invoice = Red, Waiting List QT/SO = Yellow).
 */
export async function exportProductMatrixToExcel({ products = [], matrixDates = [], matrixData = {}, periodLabel = 'All Time' }) {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Product IN-OUT Matrix', {
    views: [{ state: 'frozen', xSplit: 4, ySplit: 4 }],
  });

  const baseCols = [
    'Code',
    'Category',
    'Product Name',
    'UOM',
    'TOT STK',
    'AVL STK',
    'WAITING (QT/SO)',
    `IN STK (${periodLabel})`,
    `OUT INV (${periodLabel})`,
    'Valuation (₹)',
  ];
  const allCols = [...baseCols, ...matrixDates];

  ws.mergeCells(1, 1, 1, allCols.length);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `FINISHED PRODUCT IN-OUT & WAITING LIST MATRIX — ${periodLabel.toUpperCase()}`;
  titleCell.font = { bold: true, size: 13, color: { argb: COLORS.WHITE } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.NAVY_HEADER } };
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, allCols.length);
  const subCell = ws.getCell(2, 1);
  subCell.value = `Generated: ${new Date().toLocaleString('en-IN')} | Legend: GREEN (+IN Production/Return) | RED (-OUT Invoice Only) | YELLOW (Waiting List: Quotation / Sales Order)`;
  subCell.font = { bold: true, size: 9, color: { argb: COLORS.WHITE } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.SUB_BANNER } };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8;

  const hdrRow = ws.getRow(4);
  hdrRow.values = allCols;
  hdrRow.height = 24;
  hdrRow.eachCell((cell, colIdx) => {
    cell.font = { bold: true, size: 10, color: { argb: COLORS.WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.HEADER_BG } };
    cell.alignment = { horizontal: colIdx <= 3 ? 'left' : 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.BORDER } },
      bottom: { style: 'thin', color: { argb: COLORS.BORDER } },
      left: { style: 'thin', color: { argb: COLORS.BORDER } },
      right: { style: 'thin', color: { argb: COLORS.BORDER } },
    };
  });

  products.forEach((p, idx) => {
    const rowIdx = idx + 5;
    const vals = [
      p.code || '—',
      p.category || 'General',
      p.name || '—',
      p.uom || 'pcs',
      Number(p.currentStock || 0),
      Number(p.availableStock || 0),
      Number(p.waitingQty || 0),
      Number(p.periodInQty || 0),
      Number(p.periodOutQty || 0),
      Number(p.valuation || 0),
      ...matrixDates.map((dStr) => {
        const cell = matrixData[p.id]?.[dStr];
        if (!cell) return '';
        const parts = [];
        if (cell.inQty > 0) parts.push(`+${formatQty(cell.inQty)}`);
        if (cell.outQty > 0) {
          const invRefs = (cell.invoiceDocs || []).map((d) => `#${d.docNo}`).slice(0, 2).join(',');
          parts.push(`-${formatQty(cell.outQty)}${invRefs ? ` (${invRefs})` : ''}`);
        }
        if (cell.waitingQty > 0) {
          const waitRefs = (cell.waitingDocs || []).map((d) => `${d.stageBadge}:${d.docNo}`).slice(0, 2).join(',');
          parts.push(`WAIT ${formatQty(cell.waitingQty)}${waitRefs ? ` [${waitRefs}]` : ''}`);
        }
        return parts.join('\n');
      }),
    ];

    const row = ws.getRow(rowIdx);
    row.values = vals;
    row.height = 22;

    row.eachCell((cell, colIdx) => {
      cell.border = {
        top: { style: 'thin', color: { argb: COLORS.BORDER } },
        bottom: { style: 'thin', color: { argb: COLORS.BORDER } },
        left: { style: 'thin', color: { argb: COLORS.BORDER } },
        right: { style: 'thin', color: { argb: COLORS.BORDER } },
      };
      cell.alignment = {
        horizontal: colIdx <= 3 ? 'left' : colIdx === 4 ? 'center' : colIdx <= 10 ? 'right' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.font = { size: 9.5 };

      if (idx % 2 === 1 && colIdx <= 10) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.ZEBRA } };
      }

      if (colIdx === 7 && Number(p.waitingQty || 0) > 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WAIT_FILL } };
        cell.font = { bold: true, size: 9.5, color: { argb: COLORS.WAIT_TEXT } };
      } else if (colIdx === 8 && Number(p.periodInQty || 0) > 0) {
        cell.font = { bold: true, size: 9.5, color: { argb: COLORS.IN_TEXT } };
      } else if (colIdx === 9 && Number(p.periodOutQty || 0) > 0) {
        cell.font = { bold: true, size: 9.5, color: { argb: COLORS.OUT_TEXT } };
      } else if (colIdx > 10) {
        const dStr = matrixDates[colIdx - 11];
        const mc = matrixData[p.id]?.[dStr];
        if (mc?.waitingQty > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WAIT_FILL } };
          cell.font = { bold: true, size: 8.5, color: { argb: COLORS.WAIT_TEXT } };
        } else if (mc?.outQty > 0 && mc?.inQty === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
          cell.font = { bold: true, size: 8.5, color: { argb: COLORS.OUT_TEXT } };
        } else if (mc?.inQty > 0 && mc?.outQty === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
          cell.font = { bold: true, size: 8.5, color: { argb: COLORS.IN_TEXT } };
        }
      }
    });
  });

  ws.columns.forEach((col, i) => {
    if (i === 0) col.width = 12;
    else if (i === 1) col.width = 16;
    else if (i === 2) col.width = 24;
    else if (i === 3) col.width = 8;
    else if (i <= 9) col.width = 14;
    else col.width = 16;
  });

  const buf = await workbook.xlsx.writeBuffer();
  const filename = `Product_IN_OUT_Matrix_${getFileStamp()}.xlsx`;
  triggerBlobDownload(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename
  );
  return filename;
}

/**
 * Exports chronological Transaction Stream (Green IN, Red Invoice OUT, Yellow Waiting List QT/SO).
 */
export async function exportProductStreamToExcel({ transactions = [], periodLabel = 'All Time' }) {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Product Ledger Stream');

  const cols = [
    'Date & Time',
    'Flow Status',
    'Stage',
    'Transaction Type',
    'Code',
    'Product Name',
    'Document Ref',
    'Batch / Lot',
    'Party / Source',
    'Qty',
    'UOM',
    'Rate (₹)',
    'Amount (₹)',
    'Notes',
  ];

  ws.mergeCells(1, 1, 1, cols.length);
  const tCell = ws.getCell(1, 1);
  tCell.value = `FINISHED PRODUCT TRANSACTION STREAM — ${periodLabel.toUpperCase()}`;
  tCell.font = { bold: true, size: 12, color: { argb: COLORS.WHITE } };
  tCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.NAVY_HEADER } };
  ws.getRow(1).height = 26;

  const hdr = ws.getRow(2);
  hdr.values = cols;
  hdr.height = 22;
  hdr.eachCell((cell) => {
    cell.font = { bold: true, size: 9.5, color: { argb: COLORS.WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.HEADER_BG } };
  });

  transactions.forEach((tx, idx) => {
    const flowText = tx.flow === 'IN' ? 'INWARD (+)' : tx.flow === 'OUT' ? 'OUTWARD INVOICE (-)' : 'WAITING LIST (QT/SO)';
    const row = ws.getRow(idx + 3);
    row.values = [
      tx.date ? new Date(tx.date).toLocaleString('en-IN') : '—',
      flowText,
      tx.stageBadge || tx.flow,
      tx.typeLabel || 'Movement',
      tx.productCode || '—',
      tx.productName || '—',
      tx.docNo || tx.referenceNo || '—',
      tx.batchNo || '—',
      tx.partyName || '—',
      Number(tx.quantity || 0),
      tx.uom || 'pcs',
      Number(tx.rate || 0),
      Number(tx.amount || 0),
      tx.notes || '',
    ];

    const flowCell = row.getCell(2);
    if (tx.flow === 'IN') {
      flowCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
      flowCell.font = { bold: true, color: { argb: COLORS.IN_TEXT }, size: 9 };
    } else if (tx.flow === 'OUT') {
      flowCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
      flowCell.font = { bold: true, color: { argb: COLORS.OUT_TEXT }, size: 9 };
    } else {
      flowCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WAIT_FILL } };
      flowCell.font = { bold: true, color: { argb: COLORS.WAIT_TEXT }, size: 9 };
    }
  });

  ws.columns.forEach((col, i) => {
    col.width = i === 0 ? 20 : i === 5 || i === 13 ? 26 : 16;
  });

  const buf = await workbook.xlsx.writeBuffer();
  const filename = `Product_IN_OUT_Stream_${getFileStamp()}.xlsx`;
  triggerBlobDownload(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename
  );
  return filename;
}

/**
 * Generates clean Landscape A4 PDF summary + matrix snapshot for /products/stock.
 */
export function exportProductMatrixToPdf({ products = [], summary = {}, periodLabel = 'All Time' }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;
  const pageH = 210;
  const margin = 10;

  const drawHeader = (pageNum) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, 8, pageW - margin * 2, 14, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(`FINISHED PRODUCT IN-OUT & WAITING LIST REPORT (${periodLabel})`, margin + 4, 15);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `TOT: ${formatQty(summary.totalCurrentStock)} | AVL: ${formatQty(summary.totalAvailableStock)} | WAITING (QT/SO): ${formatQty(summary.totalWaitingQty)} | IN: +${formatQty(summary.totalPeriodIn)} | OUT (Invoice): -${formatQty(summary.totalPeriodOut)} | Page ${pageNum}`,
      margin + 4,
      20
    );
  };

  const cols = [
    { label: 'Code', x: margin, w: 20 },
    { label: 'Product Name', x: margin + 20, w: 58 },
    { label: 'Category', x: margin + 78, w: 34 },
    { label: 'UOM', x: margin + 112, w: 14 },
    { label: 'TOT STK', x: margin + 126, w: 20, align: 'right' },
    { label: 'AVL STK', x: margin + 146, w: 20, align: 'right' },
    { label: 'WAIT (QT/SO)', x: margin + 166, w: 24, align: 'right' },
    { label: 'IN (+)', x: margin + 190, w: 20, align: 'right' },
    { label: 'OUT INV (-)', x: margin + 210, w: 22, align: 'right' },
    { label: 'Valuation (Rs)', x: margin + 232, w: 25, align: 'right' },
    { label: 'Pending Docs', x: margin + 257, w: 20 },
  ];

  const drawTableHead = (y) => {
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, y, pageW - margin * 2, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    cols.forEach((c) => {
      const tx = c.align === 'right' ? c.x + c.w - 2 : c.x + 2;
      doc.text(c.label, tx, y + 4.8, { align: c.align || 'left' });
    });
    return y + 7;
  };

  let page = 1;
  drawHeader(page);
  let y = drawTableHead(25);

  products.forEach((p, idx) => {
    if (y > pageH - 14) {
      doc.addPage();
      page += 1;
      drawHeader(page);
      y = drawTableHead(25);
    }

    const isWaiting = Number(p.waitingQty || 0) > 0;
    if (isWaiting) {
      doc.setFillColor(254, 243, 199);
      doc.rect(margin, y, pageW - margin * 2, 6.5, 'F');
    } else if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, pageW - margin * 2, 6.5, 'F');
    }

    doc.setFontSize(7.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(String(p.code || '').slice(0, 10), cols[0].x + 2, y + 4.5);
    doc.text(String(p.name || '').slice(0, 30), cols[1].x + 2, y + 4.5);
    doc.text(String(p.category || '').slice(0, 18), cols[2].x + 2, y + 4.5);
    doc.text(String(p.uom || ''), cols[3].x + 2, y + 4.5);
    doc.text(formatQty(p.currentStock), cols[4].x + cols[4].w - 2, y + 4.5, { align: 'right' });

    doc.setTextColor(21, 128, 61);
    doc.text(formatQty(p.availableStock), cols[5].x + cols[5].w - 2, y + 4.5, { align: 'right' });

    doc.setTextColor(isWaiting ? 146 : 100, isWaiting ? 64 : 116, isWaiting ? 14 : 139);
    doc.text(isWaiting ? `${formatQty(p.waitingQty)}` : '0', cols[6].x + cols[6].w - 2, y + 4.5, { align: 'right' });

    doc.setTextColor(21, 128, 61);
    doc.text(`+${formatQty(p.periodInQty)}`, cols[7].x + cols[7].w - 2, y + 4.5, { align: 'right' });

    doc.setTextColor(185, 28, 28);
    doc.text(`-${formatQty(p.periodOutQty)}`, cols[8].x + cols[8].w - 2, y + 4.5, { align: 'right' });

    doc.setTextColor(15, 23, 42);
    doc.text(formatQty(p.valuation, 0), cols[9].x + cols[9].w - 2, y + 4.5, { align: 'right' });

    const waitDocNames = (p.waitingOrders || []).map((w) => w.docNo).slice(0, 2).join(',');
    doc.setTextColor(146, 64, 14);
    doc.text(waitDocNames.slice(0, 14) || '—', cols[10].x + 2, y + 4.5);

    y += 6.5;
  });

  const filename = `Product_IN_OUT_Matrix_${getFileStamp()}.pdf`;
  doc.save(filename);
  return filename;
}
