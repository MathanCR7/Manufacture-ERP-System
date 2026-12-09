import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import { formatQty } from './productInOutUtils.js';

const EXCEL_COLORS = {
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

const PAGE_W = 297; // A4 Landscape mm
const PAGE_H = 210;
const MARGIN = 9;
const CONTENT_W = PAGE_W - MARGIN * 2; // 279mm

const PAL = {
  navy: [15, 23, 42],
  indigoDark: [30, 27, 75],
  indigo: [67, 56, 202],
  emeraldHdr: [6, 95, 70],
  tealHdr: [15, 118, 110],
  slateHdr: [30, 41, 59],
  amberHdr: [180, 83, 9],
  roseHdr: [159, 18, 57],
  slateText: [15, 23, 42],
  muted: [100, 116, 139],
  border: [203, 213, 225],
  borderLight: [226, 232, 240],
  zebra: [248, 250, 252],
  totalsBg: [226, 232, 240],
  cyanBg: [236, 254, 255],
  cyanTxt: [14, 116, 144],
  blueBg: [239, 246, 255],
  blueTxt: [29, 78, 216],
  inBg: [220, 252, 231],
  inTxt: [21, 128, 61],
  outBg: [254, 226, 226],
  outTxt: [185, 28, 28],
  waitBg: [254, 243, 199],
  waitTxt: [146, 64, 14],
  critBg: [255, 228, 230],
  critTxt: [190, 18, 60],
  white: [255, 255, 255],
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

/**
 * Formats an export filename containing sanitized report prefix, period label,
 * exact export date, and exact export time (e.g. 09-Dec-2026_05-20-15-PM).
 */
export function getFormattedProductExportFileName(prefix, periodLabel = 'All_Time', ext = 'pdf', dateObj = new Date()) {
  const now = dateObj instanceof Date && !Number.isNaN(dateObj.getTime()) ? dateObj : new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mmm = months[now.getMonth()];
  const yyyy = now.getFullYear();

  let hrs = now.getHours();
  const mins = String(now.getMinutes()).padStart(2, '0');
  const secs = String(now.getSeconds()).padStart(2, '0');
  const ampm = hrs >= 12 ? 'PM' : 'AM';
  hrs = hrs % 12 || 12;
  const hh = String(hrs).padStart(2, '0');

  const safePeriod = String(periodLabel || 'All_Time')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'All_Time';

  return `${prefix}_${safePeriod}_${dd}-${mmm}-${yyyy}_${hh}-${mins}-${secs}-${ampm}.${ext}`;
}

function fmtRs(val, decimals = 2) {
  const num = Number(val || 0);
  return `Rs.${num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtDateShort(d) {
  if (!d) return '—';
  try {
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return String(d);
    return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
  } catch {
    return String(d);
  }
}

function formatFullTimestamp(dt = new Date()) {
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

/**
 * Exports the Product Date-Wise Movement Matrix (IN = Green, OUT Invoice = Red, Waiting List QT/SO = Yellow).
 */
export async function exportProductMatrixToExcel({
  products = [],
  matrixDates = [],
  matrixData = {},
  periodLabel = 'All Time',
}) {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Product IN-OUT Matrix', {
    views: [{ state: 'frozen', xSplit: 4, ySplit: 4 }],
  });

  const baseCols = [
    'Code',
    'Category',
    'Subcategory',
    'Product Name',
    'UOM',
    'Health',
    'TOT STK',
    'AVL STK',
    'WAITING (QT/SO)',
    `IN STK (${periodLabel})`,
    `OUT INV (${periodLabel})`,
    'Sale Price (₹)',
    'Total Value (₹)',
  ];
  const allCols = [...baseCols, ...matrixDates];

  ws.mergeCells(1, 1, 1, allCols.length);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = `FINISHED PRODUCT IN-OUT & WAITING LIST MATRIX — ${periodLabel.toUpperCase()}`;
  titleCell.font = { bold: true, size: 13, color: { argb: EXCEL_COLORS.WHITE } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.NAVY_HEADER } };
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(1).height = 28;

  ws.mergeCells(2, 1, 2, allCols.length);
  const subCell = ws.getCell(2, 1);
  subCell.value = `Generated: ${formatFullTimestamp()} | Legend: GREEN (+IN Production/Return) | RED (-OUT Invoice Only) | YELLOW (Waiting List: Quotation / Sales Order)`;
  subCell.font = { bold: true, size: 9, color: { argb: EXCEL_COLORS.WHITE } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.SUB_BANNER } };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8;

  const hdrRow = ws.getRow(4);
  hdrRow.values = allCols;
  hdrRow.height = 24;
  hdrRow.eachCell((cell, colIdx) => {
    cell.font = { bold: true, size: 10, color: { argb: EXCEL_COLORS.WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.HEADER_BG } };
    cell.alignment = { horizontal: colIdx <= 4 ? 'left' : 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
      bottom: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
      left: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
      right: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
    };
  });

  products.forEach((p, idx) => {
    const rowIdx = idx + 5;
    const vals = [
      p.code || '—',
      p.category || 'General',
      p.subcategory || '-',
      p.name || '—',
      p.uom || 'pcs',
      p.status === 'OK' ? 'Optimal' : p.status || 'Optimal',
      Number(p.currentStock || 0),
      Number(p.availableStock || 0),
      Number(p.waitingQty || 0),
      Number(p.periodInQty || 0),
      Number(p.periodOutQty || 0),
      Number(p.salePrice || 0),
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
        top: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
        bottom: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
        left: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
        right: { style: 'thin', color: { argb: EXCEL_COLORS.BORDER } },
      };
      cell.alignment = {
        horizontal: colIdx <= 4 ? 'left' : colIdx <= 6 ? 'center' : colIdx <= 13 ? 'right' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      cell.font = { size: 9.5 };

      if (idx % 2 === 1 && colIdx <= 13) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.ZEBRA } };
      }

      if (colIdx === 9 && Number(p.waitingQty || 0) > 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.WAIT_FILL } };
        cell.font = { bold: true, size: 9.5, color: { argb: EXCEL_COLORS.WAIT_TEXT } };
      } else if (colIdx === 10 && Number(p.periodInQty || 0) > 0) {
        cell.font = { bold: true, size: 9.5, color: { argb: EXCEL_COLORS.IN_TEXT } };
      } else if (colIdx === 11 && Number(p.periodOutQty || 0) > 0) {
        cell.font = { bold: true, size: 9.5, color: { argb: EXCEL_COLORS.OUT_TEXT } };
      } else if (colIdx > 13) {
        const dStr = matrixDates[colIdx - 14];
        const mc = matrixData[p.id]?.[dStr];
        if (mc?.waitingQty > 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.WAIT_FILL } };
          cell.font = { bold: true, size: 8.5, color: { argb: EXCEL_COLORS.WAIT_TEXT } };
        } else if (mc?.outQty > 0 && mc?.inQty === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.OUT_FILL } };
          cell.font = { bold: true, size: 8.5, color: { argb: EXCEL_COLORS.OUT_TEXT } };
        } else if (mc?.inQty > 0 && mc?.outQty === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: EXCEL_COLORS.IN_FILL } };
          cell.font = { bold: true, size: 8.5, color: { argb: EXCEL_COLORS.IN_TEXT } };
        }
      }
    });
  });

  ws.columns.forEach((col, i) => {
    if (i === 0) col.width = 12;
    else if (i === 1 || i === 2) col.width = 16;
    else if (i === 3) col.width = 24;
    else if (i <= 5) col.width = 10;
    else if (i <= 12) col.width = 14;
    else col.width = 16;
  });

  const buf = await workbook.xlsx.writeBuffer();
  const filename = getFormattedProductExportFileName('Product_IN_OUT_Matrix', periodLabel, 'xlsx');
  triggerBlobDownload(
    new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename
  );
  return filename;
}

/* ============================================================================
   EXECUTIVE LANDSCAPE PDF ENGINE (ZERO OVERLAP, FULL DATA COVERAGE)
============================================================================ */

function drawPageBanner(doc, { title, subtitle, companyName, generatedAtStr, periodLabel, filterSummary }) {
  // Multi-tone top ribbon
  doc.setFillColor(...PAL.navy);
  doc.rect(0, 0, PAGE_W, 4.2, 'F');
  doc.setFillColor(16, 185, 129); // Emerald accent bar
  doc.rect(0, 4.2, PAGE_W * 0.6, 1.4, 'F');
  doc.setFillColor(...PAL.indigo); // Indigo accent bar
  doc.rect(PAGE_W * 0.6, 4.2, PAGE_W * 0.4, 1.4, 'F');

  // Header panel box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...PAL.borderLight);
  doc.setLineWidth(0.25);
  doc.rect(MARGIN, 7, CONTENT_W, 14.5, 'FD');

  // Left: Company & Report Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...PAL.emeraldHdr);
  doc.text(`${String(companyName || 'MANUFACTURING ERP').toUpperCase()}  •  FINISHED GOODS AUDIT`, MARGIN + 3, 11.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...PAL.navy);
  doc.text(String(title).toUpperCase(), MARGIN + 3, 16.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...PAL.muted);
  doc.text(String(subtitle || ''), MARGIN + 3, 20.1);

  // Right: Export Date/Time + Period Badge
  const badgeText = `EXPORTED: ${generatedAtStr}`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...PAL.indigoDark);
  doc.text(badgeText, PAGE_W - MARGIN - 3, 11.4, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 118, 110);
  doc.text(`PERIOD: ${String(periodLabel || 'All Time').toUpperCase()}`, PAGE_W - MARGIN - 3, 15.8, { align: 'right' });

  if (filterSummary) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...PAL.waitTxt);
    doc.text(filterSummary, PAGE_W - MARGIN - 3, 19.9, { align: 'right' });
  }

  return 24;
}

function drawKpiCardsStrip(doc, curY, cards = []) {
  if (!cards.length) return curY;
  const gap = 2.5;
  const cardW = (CONTENT_W - gap * (cards.length - 1)) / cards.length;
  const cardH = 16;

  cards.forEach((c, idx) => {
    const x = MARGIN + idx * (cardW + gap);
    doc.setFillColor(...(c.bg || PAL.zebra));
    doc.setDrawColor(...(c.border || PAL.border));
    doc.setLineWidth(0.25);
    doc.roundedRect(x, curY, cardW, cardH, 1.8, 1.8, 'FD');

    // Top color accent strip inside card
    doc.setFillColor(...(c.accent || PAL.indigo));
    doc.rect(x + 0.6, curY + 0.5, cardW - 1.2, 1.1, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...PAL.muted);
    doc.text(String(c.label || '').toUpperCase(), x + 2.2, curY + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...(c.text || PAL.navy));
    const valLines = doc.splitTextToSize(String(c.value || '0'), cardW - 4.4);
    doc.text(valLines[0] || '', x + 2.2, curY + 10.2);

    if (c.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.0);
      doc.setTextColor(...PAL.muted);
      const subLines = doc.splitTextToSize(String(c.sub), cardW - 4.4);
      doc.text(subLines[0] || '', x + 2.2, curY + 14.2);
    }
  });

  return curY + cardH + 3.5;
}

function drawSectionHeader(doc, curY, sectionTitle, sectionSub, bannerCtx, accent = PAL.indigoDark) {
  let y = curY;
  if (y + 22 > PAGE_H - 12) {
    doc.addPage();
    y = drawPageBanner(doc, bannerCtx);
  }
  doc.setFillColor(...accent);
  doc.roundedRect(MARGIN, y, CONTENT_W, 6.8, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(String(sectionTitle).toUpperCase(), MARGIN + 2.8, y + 4.5);

  if (sectionSub) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(226, 232, 240);
    doc.text(String(sectionSub), PAGE_W - MARGIN - 2.8, y + 4.5, { align: 'right' });
  }
  return y + 7.8;
}

function drawExecutiveTable(doc, startY, { columns = [], rows = [], footerRow = null, bannerCtx, bodyFontSize = 6.5 }) {
  const padX = 1.4;
  const padY = 1.3;
  const headerFontSize = 6.5;
  const lineH = 2.85;

  const rawTotalW = columns.reduce((s, c) => s + Number(c.width || 15), 0);
  const scale = rawTotalW > 0 ? CONTENT_W / rawTotalW : 1;
  const cols = columns.map((c) => ({ ...c, w: Number((Number(c.width || 15) * scale).toFixed(2)) }));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(headerFontSize);
  let maxHdrLines = 1;
  const hdrWrapped = cols.map((c) => {
    const lines = doc.splitTextToSize(String(c.title || ''), Math.max(4, c.w - padX * 2));
    maxHdrLines = Math.max(maxHdrLines, lines.length);
    return lines;
  });
  const hdrH = Math.max(6.8, maxHdrLines * 2.9 + padY * 2);

  const renderTableHeader = (yPos) => {
    let x = MARGIN;
    cols.forEach((c, idx) => {
      doc.setFillColor(...(c.hdrBg || PAL.slateHdr));
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.2);
      doc.rect(x, yPos, c.w, hdrH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(headerFontSize);
      doc.setTextColor(255, 255, 255);

      const lines = hdrWrapped[idx];
      const textBlockH = lines.length * 2.9;
      const baseTextY = yPos + (hdrH - textBlockH) / 2 + 2.2;
      const textX = c.align === 'right' ? x + c.w - padX : c.align === 'center' ? x + c.w / 2 : x + padX;
      lines.forEach((ln, li) => {
        doc.text(ln, textX, baseTextY + li * 2.9, { align: c.align || 'left' });
      });
      x += c.w;
    });
    return yPos + hdrH;
  };

  let curY = startY;
  if (curY + hdrH + 8 > PAGE_H - 12) {
    doc.addPage();
    curY = drawPageBanner(doc, bannerCtx);
  }
  curY = renderTableHeader(curY);

  const renderRow = (rowCells, rIdx, isFooter = false, defaultBg = null) => {
    doc.setFont('helvetica', isFooter ? 'bold' : 'normal');
    doc.setFontSize(bodyFontSize);

    let maxLines = 1;
    const wrappedCells = cols.map((c, cIdx) => {
      const cellSpec = rowCells[cIdx];
      const rawText =
        cellSpec && typeof cellSpec === 'object' && cellSpec.text !== undefined
          ? String(cellSpec.text)
          : String(cellSpec ?? '—');
      const isBoldCell = isFooter || (cellSpec && typeof cellSpec === 'object' && cellSpec.bold);
      doc.setFont('helvetica', isBoldCell ? 'bold' : 'normal');
      const paragraphs = rawText.split(/\r?\n/);
      const lines = [];
      paragraphs.forEach((p) => {
        const splitP = doc.splitTextToSize(p || ' ', Math.max(4, c.w - padX * 2));
        lines.push(...splitP);
      });
      maxLines = Math.max(maxLines, lines.length);
      return { lines, spec: cellSpec && typeof cellSpec === 'object' ? cellSpec : {} };
    });

    const rowH = Math.max(isFooter ? 6.8 : 5.4, maxLines * lineH + padY * 2);

    if (curY + rowH > PAGE_H - 12) {
      doc.addPage();
      curY = drawPageBanner(doc, bannerCtx);
      curY = renderTableHeader(curY);
    }

    let x = MARGIN;
    const rowBg = isFooter ? PAL.totalsBg : defaultBg || (rIdx % 2 === 0 ? PAL.white : PAL.zebra);

    cols.forEach((c, cIdx) => {
      const { lines, spec } = wrappedCells[cIdx];
      const fill = spec.fill || rowBg;
      const textClr = spec.color || PAL.slateText;
      const align = spec.align || c.align || 'left';
      const isBold = isFooter || spec.bold;

      doc.setFillColor(...fill);
      doc.setDrawColor(...PAL.borderLight);
      doc.setLineWidth(isFooter ? 0.28 : 0.15);
      doc.rect(x, curY, c.w, rowH, 'FD');

      doc.setFont('helvetica', isBold ? 'bold' : 'normal');
      doc.setFontSize(bodyFontSize);
      doc.setTextColor(...textClr);

      const blockH = lines.length * lineH;
      const firstLineY = curY + (rowH - blockH) / 2 + 2.15;
      const textX = align === 'right' ? x + c.w - padX : align === 'center' ? x + c.w / 2 : x + padX;
      lines.forEach((ln, li) => {
        doc.text(ln, textX, firstLineY + li * lineH, { align });
      });

      x += c.w;
    });

    curY += rowH;
  };

  rows.forEach((r, idx) => {
    const rowMeta = r?._rowBg ? r._rowBg : null;
    const cells = Array.isArray(r) ? r : r.cells;
    renderRow(cells, idx, false, rowMeta);
  });
  if (footerRow) {
    renderRow(footerRow, rows.length, true);
  }

  return curY + 4;
}

function buildInventorySection({ products = [], periodLabel = 'All Time' }) {
  const columns = [
    { title: '#', width: 7, align: 'center' },
    { title: 'Code', width: 15, align: 'left' },
    { title: 'Product Name & Subcategory', width: 39, align: 'left' },
    { title: 'Category', width: 20, align: 'left' },
    { title: 'UOM', width: 10, align: 'center' },
    { title: 'Health', width: 13, align: 'center' },
    { title: 'TOT STK', width: 15, align: 'right' },
    { title: 'AVL STK', width: 15, align: 'right', hdrBg: PAL.emeraldHdr },
    { title: 'WAIT\n(QT/SO)', width: 15, align: 'right', hdrBg: PAL.amberHdr },
    { title: 'IN (+)', width: 15, align: 'right', hdrBg: PAL.tealHdr },
    { title: 'OUT\nINV (-)', width: 15, align: 'right', hdrBg: PAL.roseHdr },
    { title: 'Sale Price\n(Rs)', width: 17, align: 'right' },
    { title: 'Total Value\n(Rs)', width: 20, align: 'right' },
    { title: 'Pending Docs (QT/SO) & Last Activity', width: 63, align: 'left', hdrBg: [51, 65, 85] },
  ];

  let sumTot = 0;
  let sumAvl = 0;
  let sumWait = 0;
  let sumIn = 0;
  let sumOut = 0;
  let sumVal = 0;

  const rows = products.map((p, idx) => {
    const cur = Number(p.currentStock || 0);
    const avl = Number(p.availableStock || 0);
    const wait = Number(p.waitingQty || 0);
    const pIn = Number(p.periodInQty || 0);
    const pOut = Number(p.periodOutQty || 0);
    const rate = Number(p.salePrice || 0);
    const val = Number(p.valuation || 0);
    const shortQty = Number(p.shortfallQty || 0);

    sumTot += cur;
    sumAvl += avl;
    sumWait += wait;
    sumIn += pIn;
    sumOut += pOut;
    sumVal += val;

    const health = p.status === 'OK' ? 'Optimal' : p.status || 'Optimal';
    const healthCell =
      health === 'Critical'
        ? { text: 'CRITICAL', bold: true, fill: PAL.critBg, color: PAL.critTxt }
        : health === 'Low'
          ? { text: 'Low', bold: true, fill: PAL.waitBg, color: PAL.waitTxt }
          : { text: 'Optimal', bold: true, fill: PAL.inBg, color: PAL.inTxt };

    const subText = p.subcategory && p.subcategory !== '-' ? `\n${p.subcategory}` : '';
    const totText = p.hasStockDeviation
      ? `${formatQty(cur)}\nDB:${formatQty(p.directStock)}`
      : formatQty(cur);
    const avlText = shortQty > 0 ? `${formatQty(avl)}\n(-${formatQty(shortQty)} Short)` : formatQty(avl);

    const waitDocsList = (p.waitingOrders || []).map((w) => {
      const tag = w.orderType === 'Quotation' ? 'QT' : 'SO';
      return `${tag}:${w.docNo} (${formatQty(w.orderedQty)})`;
    });
    const activityLines = [];
    if (waitDocsList.length > 0) {
      activityLines.push(`Pending: ${waitDocsList.join(', ')}`);
    }
    if (p.lastIn?.ref) {
      activityLines.push(`Last IN: +${formatQty(p.lastIn.qty)} [${p.lastIn.ref}]`);
    }
    if (p.lastOut?.ref) {
      activityLines.push(`Last OUT: -${formatQty(p.lastOut.qty)} [${p.lastOut.ref}]`);
    }

    const rowBg = wait > 0 ? [255, 251, 235] : undefined;

    return {
      _rowBg: rowBg,
      cells: [
        { text: String(idx + 1), color: PAL.muted },
        { text: p.code || '—', bold: true, color: PAL.blueTxt },
        { text: `${p.name || '—'}${subText}`, bold: true },
        { text: p.category || 'Uncategorised' },
        { text: p.uom || 'pcs', bold: true },
        healthCell,
        { text: totText, bold: true },
        shortQty > 0
          ? { text: avlText, bold: true, fill: PAL.critBg, color: PAL.critTxt }
          : { text: avlText, bold: true, color: PAL.inTxt },
        wait > 0
          ? { text: formatQty(wait), bold: true, fill: PAL.waitBg, color: PAL.waitTxt }
          : { text: '0', color: PAL.muted },
        pIn > 0
          ? { text: `+${formatQty(pIn)}`, bold: true, fill: PAL.inBg, color: PAL.inTxt }
          : { text: '+0', color: PAL.muted },
        pOut > 0
          ? { text: `-${formatQty(pOut)}`, bold: true, fill: PAL.outBg, color: PAL.outTxt }
          : { text: '-0', color: PAL.muted },
        { text: fmtRs(rate, 2) },
        { text: fmtRs(val, 0), bold: true },
        activityLines.length > 0
          ? { text: activityLines.join('\n'), color: waitDocsList.length > 0 ? PAL.waitTxt : PAL.slateText }
          : { text: '—', color: PAL.muted },
      ],
    };
  });

  const footerRow = [
    { text: '' },
    { text: 'TOTAL' },
    { text: `${products.length} Finished Products (${periodLabel})` },
    { text: '—' },
    { text: '—' },
    { text: '—' },
    { text: formatQty(sumTot) },
    { text: formatQty(sumAvl), color: PAL.inTxt },
    { text: formatQty(sumWait), fill: PAL.waitBg, color: PAL.waitTxt },
    { text: `+${formatQty(sumIn)}`, fill: PAL.inBg, color: PAL.inTxt },
    { text: `-${formatQty(sumOut)}`, fill: PAL.outBg, color: PAL.outTxt },
    { text: '—' },
    { text: fmtRs(sumVal, 0) },
    { text: 'Strict Invoice OUT & Active QT/SO Waiting Ledger' },
  ];

  return { columns, rows, footerRow };
}

function buildCategorySummarySection(products = []) {
  const catMap = new Map();
  let totalPortfolioVal = 0;

  for (const p of products) {
    const cat = p.category || 'Uncategorised';
    const cur = Number(p.currentStock || 0);
    const avl = Number(p.availableStock || 0);
    const wait = Number(p.waitingQty || 0);
    const pIn = Number(p.periodInQty || 0);
    const pOut = Number(p.periodOutQty || 0);
    const val = Number(p.valuation || 0);
    totalPortfolioVal += val;

    if (!catMap.has(cat)) {
      catMap.set(cat, {
        category: cat,
        skus: 0,
        activeSkus: 0,
        lowCrit: 0,
        tot: 0,
        avl: 0,
        wait: 0,
        inQty: 0,
        outQty: 0,
        val: 0,
      });
    }
    const entry = catMap.get(cat);
    entry.skus += 1;
    if (cur > 0) entry.activeSkus += 1;
    if (p.status === 'Low' || p.status === 'Critical') entry.lowCrit += 1;
    entry.tot += cur;
    entry.avl += avl;
    entry.wait += wait;
    entry.inQty += pIn;
    entry.outQty += pOut;
    entry.val += val;
  }

  const list = Array.from(catMap.values()).sort((a, b) => b.val - a.val || a.category.localeCompare(b.category));

  const columns = [
    { title: '#', width: 10, align: 'center' },
    { title: 'Product Category / Group', width: 58, align: 'left' },
    { title: 'Total SKUs', width: 20, align: 'right' },
    { title: 'In-Stock SKUs', width: 22, align: 'right' },
    { title: 'Low / Critical', width: 22, align: 'right', hdrBg: PAL.roseHdr },
    { title: 'TOT STK', width: 24, align: 'right' },
    { title: 'AVL STK', width: 24, align: 'right', hdrBg: PAL.emeraldHdr },
    { title: 'WAIT (QT/SO)', width: 24, align: 'right', hdrBg: PAL.amberHdr },
    { title: 'IN (+)', width: 22, align: 'right', hdrBg: PAL.tealHdr },
    { title: 'OUT INV (-)', width: 22, align: 'right', hdrBg: PAL.roseHdr },
    { title: 'Category Value (Rs)', width: 31, align: 'right' },
    { title: 'Share %', width: 18, align: 'right' },
  ];

  const rows = list.map((c, idx) => {
    const share = totalPortfolioVal > 0 ? ((c.val / totalPortfolioVal) * 100).toFixed(1) : '0.0';
    return {
      cells: [
        { text: String(idx + 1), color: PAL.muted },
        { text: c.category, bold: true },
        { text: String(c.skus) },
        { text: String(c.activeSkus), bold: true, color: PAL.inTxt },
        c.lowCrit > 0
          ? { text: String(c.lowCrit), bold: true, fill: PAL.waitBg, color: PAL.waitTxt }
          : { text: '0', color: PAL.muted },
        { text: formatQty(c.tot), bold: true },
        { text: formatQty(c.avl), bold: true, color: PAL.inTxt },
        c.wait > 0
          ? { text: formatQty(c.wait), bold: true, fill: PAL.waitBg, color: PAL.waitTxt }
          : { text: '0', color: PAL.muted },
        { text: `+${formatQty(c.inQty)}`, bold: true, color: PAL.inTxt },
        { text: `-${formatQty(c.outQty)}`, bold: true, color: PAL.outTxt },
        { text: fmtRs(c.val, 0), bold: true },
        { text: `${share}%`, bold: true, color: PAL.indigo },
      ],
    };
  });

  const footerRow = [
    { text: '' },
    { text: `TOTAL (${list.length} Categories)` },
    { text: String(products.length) },
    { text: String(products.filter((p) => Number(p.currentStock || 0) > 0).length) },
    { text: String(products.filter((p) => p.status === 'Low' || p.status === 'Critical').length) },
    { text: formatQty(list.reduce((s, c) => s + c.tot, 0)) },
    { text: formatQty(list.reduce((s, c) => s + c.avl, 0)), color: PAL.inTxt },
    { text: formatQty(list.reduce((s, c) => s + c.wait, 0)), fill: PAL.waitBg, color: PAL.waitTxt },
    { text: `+${formatQty(list.reduce((s, c) => s + c.inQty, 0))}`, fill: PAL.inBg, color: PAL.inTxt },
    { text: `-${formatQty(list.reduce((s, c) => s + c.outQty, 0))}`, fill: PAL.outBg, color: PAL.outTxt },
    { text: fmtRs(totalPortfolioVal, 0) },
    { text: '100.0%' },
  ];

  return { columns, rows, footerRow };
}

function buildDateMovementSection({ products = [], matrixDates = [], matrixData = {} }) {
  const activeProducts = products.filter((p) => {
    const byDate = matrixData[p.id];
    if (!byDate) return false;
    return matrixDates.some((d) => byDate[d] && (byDate[d].inQty > 0 || byDate[d].outQty > 0 || byDate[d].waitingQty > 0));
  });
  if (activeProducts.length === 0 || matrixDates.length === 0) return null;

  const showIndividualCols = matrixDates.length <= 5;
  const fixedCols = [
    { title: 'Code', width: 16, align: 'left' },
    { title: 'Product Name', width: 42, align: 'left' },
    { title: 'UOM', width: 11, align: 'center' },
    { title: 'IN (+)', width: 18, align: 'right', hdrBg: PAL.tealHdr },
    { title: 'OUT (-)', width: 18, align: 'right', hdrBg: PAL.roseHdr },
    { title: 'WAIT', width: 18, align: 'right', hdrBg: PAL.amberHdr },
  ];

  const remainingW = 156;
  const dateCols = showIndividualCols
    ? matrixDates.map((dStr) => ({
        title: dStr,
        width: Math.max(24, Math.floor(remainingW / matrixDates.length)),
        align: 'center',
        hdrBg: [51, 65, 85],
      }))
    : [{ title: `Date-Wise Movements (${matrixDates.length} Active Dates)`, width: remainingW, align: 'left', hdrBg: [51, 65, 85] }];

  const formatCellParts = (cData) => {
    const parts = [];
    if (cData.inQty > 0) parts.push(`+${formatQty(cData.inQty)} IN`);
    if (cData.outQty > 0) {
      const invRefs = (cData.invoiceDocs || []).map((d) => d.docNo).slice(0, 2).join(',');
      parts.push(`-${formatQty(cData.outQty)} OUT${invRefs ? ` (${invRefs})` : ''}`);
    }
    if (cData.waitingQty > 0) {
      const waitRefs = (cData.waitingDocs || []).map((d) => `${d.stageBadge}:${d.docNo}`).slice(0, 2).join(',');
      parts.push(`WAIT ${formatQty(cData.waitingQty)}${waitRefs ? ` [${waitRefs}]` : ''}`);
    }
    return parts;
  };

  const rows = activeProducts.map((p) => {
    const base = [
      { text: p.code || '—', bold: true, color: PAL.blueTxt },
      { text: `${p.name || '—'} (${p.category || ''})`, bold: true },
      { text: p.uom || 'pcs', bold: true },
      { text: `+${formatQty(p.periodInQty)}`, bold: true, color: PAL.inTxt },
      { text: `-${formatQty(p.periodOutQty)}`, bold: true, color: PAL.outTxt },
      Number(p.waitingQty || 0) > 0
        ? { text: formatQty(p.waitingQty), bold: true, fill: PAL.waitBg, color: PAL.waitTxt }
        : { text: '0', color: PAL.muted },
    ];

    if (showIndividualCols) {
      const dCells = matrixDates.map((dStr) => {
        const c = matrixData[p.id]?.[dStr];
        if (!c) return { text: '—', color: PAL.muted };
        const parts = formatCellParts(c);
        if (!parts.length) return { text: '—', color: PAL.muted };
        const fill =
          c.waitingQty > 0 ? PAL.waitBg : c.outQty > 0 && c.inQty === 0 ? PAL.outBg : c.inQty > 0 && c.outQty === 0 ? PAL.inBg : PAL.zebra;
        const color = c.waitingQty > 0 ? PAL.waitTxt : c.outQty > 0 && c.inQty === 0 ? PAL.outTxt : PAL.inTxt;
        return { text: parts.join('\n'), bold: true, fill, color };
      });
      return { cells: [...base, ...dCells] };
    }

    const lines = [];
    matrixDates.forEach((dStr) => {
      const c = matrixData[p.id]?.[dStr];
      if (!c) return;
      const parts = formatCellParts(c);
      if (parts.length > 0) lines.push(`${dStr}: ${parts.join(' | ')}`);
    });
    return {
      cells: [
        ...base,
        lines.length > 0
          ? { text: lines.join('\n'), bold: false, fill: lines.some((l) => l.includes('WAIT')) ? [255, 251, 235] : PAL.zebra }
          : { text: '—', color: PAL.muted },
      ],
    };
  });

  return { columns: [...fixedCols, ...dateCols], rows, activeCount: activeProducts.length };
}

function buildWaitingListDetailsSection(products = []) {
  const waitingRows = [];
  let sumWait = 0;

  products.forEach((p) => {
    const shortQty = Number(p.shortfallQty || 0);
    (p.waitingOrders || []).forEach((w) => {
      const q = Number(w.orderedQty || 0);
      sumWait += q;
      waitingRows.push({
        productCode: p.code,
        productName: p.name,
        uom: p.uom || 'pcs',
        avlStock: Number(p.availableStock || 0),
        shortQty,
        docNo: w.docNo || '—',
        orderType: w.orderType || 'Order',
        partyName: w.partyName || 'Customer',
        qty: q,
        deliveryDate: w.deliveryDate,
        status: w.orderStatus || 'Pending',
      });
    });
  });

  if (waitingRows.length === 0) return null;

  const columns = [
    { title: '#', width: 9, align: 'center' },
    { title: 'Code', width: 17, align: 'left' },
    { title: 'Finished Product', width: 46, align: 'left' },
    { title: 'Document Ref', width: 28, align: 'left', hdrBg: PAL.amberHdr },
    { title: 'Stage / Type', width: 24, align: 'center', hdrBg: PAL.amberHdr },
    { title: 'Customer / Party Name', width: 52, align: 'left' },
    { title: 'Waiting Qty', width: 22, align: 'right', hdrBg: PAL.amberHdr },
    { title: 'Net Avl / Shortfall', width: 27, align: 'right' },
    { title: 'Delivery Date', width: 24, align: 'center' },
    { title: 'Status', width: 30, align: 'center' },
  ];

  const rows = waitingRows.map((r, idx) => ({
    _rowBg: r.shortQty > 0 ? [255, 241, 242] : [255, 251, 235],
    cells: [
      { text: String(idx + 1), color: PAL.muted },
      { text: r.productCode, bold: true, color: PAL.blueTxt },
      { text: r.productName, bold: true },
      { text: r.docNo, bold: true, color: PAL.waitTxt },
      { text: r.orderType, bold: true, fill: PAL.waitBg, color: PAL.waitTxt },
      { text: r.partyName, bold: true },
      { text: `${formatQty(r.qty)} ${r.uom}`, bold: true, fill: PAL.waitBg, color: PAL.waitTxt },
      r.shortQty > 0
        ? { text: `Short: -${formatQty(r.shortQty)}`, bold: true, fill: PAL.critBg, color: PAL.critTxt }
        : { text: `Covered (${formatQty(r.avlStock)})`, bold: true, color: PAL.inTxt },
      { text: fmtDateShort(r.deliveryDate) },
      { text: String(r.status).toUpperCase(), bold: true },
    ],
  }));

  const footerRow = [
    { text: '' },
    { text: 'TOTAL' },
    { text: `${waitingRows.length} Open Quotations / Un-Invoiced Sales Orders` },
    { text: '—' },
    { text: '—' },
    { text: '—' },
    { text: formatQty(sumWait), fill: PAL.waitBg, color: PAL.waitTxt },
    { text: '—' },
    { text: '—' },
    { text: '—' },
  ];

  return { columns, rows, footerRow, docCount: waitingRows.length };
}

/**
 * Pure builder for the Landscape Executive PDF so tests & browser downloads share exact rendering.
 */
export function buildProductReportPdfDoc({
  products = [],
  summary = {},
  matrixDates = [],
  matrixData = {},
  periodLabel = 'All Time',
  companyName = 'MANUFACTURING ERP',
  filterSummary = '',
  generatedAt = new Date(),
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const generatedAtStr = formatFullTimestamp(generatedAt);

  const bannerCtx = {
    title: 'Finished Product Stock, IN-OUT & Waiting List Executive Report',
    subtitle: `${products.length} Products • ${matrixDates.length} Movement Dates • Production IN (+), Converted Invoice OUT (-) & Active QT/SO Waiting Queue`,
    companyName,
    generatedAtStr,
    periodLabel,
    filterSummary,
  };

  let curY = drawPageBanner(doc, bannerCtx);

  const activeSkus = products.filter((p) => Number(p.currentStock || 0) > 0).length;
  const kpiCards = [
    {
      label: 'Portfolio Stock Value',
      value: fmtRs(summary.totalValuation || products.reduce((s, p) => s + Number(p.valuation || 0), 0), 0),
      sub: `Cost Value: ${fmtRs(summary.totalCostValuation || 0, 0)}`,
      bg: PAL.cyanBg,
      text: PAL.cyanTxt,
      accent: [8, 145, 178],
    },
    {
      label: 'Total Physical Stock',
      value: `${formatQty(summary.totalCurrentStock ?? products.reduce((s, p) => s + Number(p.currentStock || 0), 0))}`,
      sub: `${products.length} SKUs (${activeSkus} In Stock)`,
      bg: PAL.blueBg,
      text: PAL.blueTxt,
      accent: [37, 99, 235],
    },
    {
      label: 'Available Net Stock',
      value: `${formatQty(summary.totalAvailableStock ?? products.reduce((s, p) => s + Number(p.availableStock || 0), 0))}`,
      sub:
        Number(summary.totalShortfallQty || 0) > 0
          ? `Shortfall: -${formatQty(summary.totalShortfallQty)}`
          : 'After Waiting List',
      bg: PAL.inBg,
      text: PAL.inTxt,
      accent: [22, 163, 74],
    },
    {
      label: 'Waiting List (QT/SO)',
      value: `${formatQty(summary.totalWaitingQty ?? products.reduce((s, p) => s + Number(p.waitingQty || 0), 0))}`,
      sub: `${summary.waitingDocsCount || 0} Docs • ${fmtRs(summary.totalWaitingValue || 0, 0)}`,
      bg: PAL.waitBg,
      text: PAL.waitTxt,
      accent: [217, 119, 6],
    },
    {
      label: 'Period IN (+) Prod/Ret',
      value: `+${formatQty(summary.totalPeriodIn ?? products.reduce((s, p) => s + Number(p.periodInQty || 0), 0))}`,
      sub: `End-Prod: ${formatQty(summary.totalEndProductionQty ?? summary.totalPeriodIn ?? 0)}`,
      bg: PAL.inBg,
      text: PAL.inTxt,
      accent: [16, 185, 129],
    },
    {
      label: 'Period OUT (-) Invoices',
      value: `-${formatQty(summary.totalPeriodOut ?? products.reduce((s, p) => s + Number(p.periodOutQty || 0), 0))}`,
      sub: `${summary.invoicedDocsCount || 0} Invoices • ${fmtRs(summary.totalInvoiceSalesValue || 0, 0)}`,
      bg: PAL.outBg,
      text: PAL.outTxt,
      accent: [225, 29, 72],
    },
  ];
  curY = drawKpiCardsStrip(doc, curY, kpiCards);

  // SECTION 1: Complete Product Inventory, Health & IN-OUT Table
  curY = drawSectionHeader(
    doc,
    curY,
    'Section 1: Complete Finished Product Inventory, Health, IN-OUT & Valuation Ledger',
    `${products.length} Items Covered`,
    bannerCtx,
    PAL.navy
  );
  const invSec = buildInventorySection({ products, periodLabel });
  curY = drawExecutiveTable(doc, curY, {
    ...invSec,
    bannerCtx,
    bodyFontSize: 6.2,
  });

  // SECTION 2: Category-Wise Stock & Valuation Breakdown
  curY = drawSectionHeader(
    doc,
    curY,
    'Section 2: Category-Wise Stock, Waiting & Valuation Summary',
    'Portfolio Distribution by Category',
    bannerCtx,
    PAL.indigoDark
  );
  const catSec = buildCategorySummarySection(products);
  curY = drawExecutiveTable(doc, curY, {
    ...catSec,
    bannerCtx,
    bodyFontSize: 6.6,
  });

  // SECTION 3: Date-Wise Movement Activity Schedule
  const dateSec = buildDateMovementSection({ products, matrixDates, matrixData });
  if (dateSec) {
    curY = drawSectionHeader(
      doc,
      curY,
      'Section 3: Date-Wise Stock Movement Matrix (IN Production / Invoice OUT / Waiting QT-SO)',
      `${dateSec.activeCount} Products with Movements across ${matrixDates.length} Date(s)`,
      bannerCtx,
      PAL.tealHdr
    );
    curY = drawExecutiveTable(doc, curY, {
      columns: dateSec.columns,
      rows: dateSec.rows,
      bannerCtx,
      bodyFontSize: 6.3,
    });
  }

  // SECTION 4: Active Waiting List (Quotations & Sales Orders)
  const waitSec = buildWaitingListDetailsSection(products);
  if (waitSec) {
    curY = drawSectionHeader(
      doc,
      curY,
      'Section 4: Pending Waiting List — Open Quotations & Un-Invoiced Sales Orders',
      `${waitSec.docCount} Active Pending Document Line(s)`,
      bannerCtx,
      PAL.amberHdr
    );
    drawExecutiveTable(doc, curY, {
      columns: waitSec.columns,
      rows: waitSec.rows,
      footerRow: waitSec.footerRow,
      bannerCtx,
      bodyFontSize: 6.4,
    });
  }

  // Footers across all pages
  const pageCount = doc.internal.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(...PAL.border);
    doc.setLineWidth(0.25);
    doc.line(MARGIN, PAGE_H - 9, PAGE_W - MARGIN, PAGE_H - 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...PAL.muted);
    doc.text(
      `${String(companyName || 'Manufacturing ERP').toUpperCase()}  •  Finished Product IN-OUT & Waiting List Report  •  Generated: ${generatedAtStr}`,
      MARGIN,
      PAGE_H - 5
    );
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...PAL.navy);
    doc.text(`Page ${p} of ${pageCount}`, PAGE_W - MARGIN, PAGE_H - 5, { align: 'right' });
  }

  const filename = getFormattedProductExportFileName('Product_IN_OUT_Report', periodLabel, 'pdf', generatedAt);
  return { doc, filename, pageCount };
}

/**
 * Generates & downloads Landscape A4 Executive PDF covering KPIs, Complete Inventory Table,
 * Category Breakdown, Date-Wise Movements & Active Waiting List with Date-Time Filename.
 */
export function exportProductMatrixToPdf(params = {}) {
  const { doc, filename } = buildProductReportPdfDoc(params);
  doc.save(filename);
  return filename;
}
