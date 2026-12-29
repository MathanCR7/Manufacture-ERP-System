import { jsPDF } from 'jspdf';
import {
  cleanUOM,
  resolveMatFactor,
  resolveRmExportAmounts,
  formatNum,
  formatAltQty,
  formatBaseWithAlt,
  filterOutDraftTransactions,
  getFormattedExportFileName
} from './exportRMINOUTMatrixExcel.js';

const PAGE_W = 297; // A4 Landscape mm
const PAGE_H = 210;
const MARGIN = 10;
const CONTENT_W = PAGE_W - MARGIN * 2; // 277mm

const PAL = {
  navy: [15, 23, 42],
  indigo: [30, 27, 75],
  slateHdr: [30, 41, 59],
  slateText: [15, 23, 42],
  muted: [100, 116, 139],
  border: [203, 213, 225],
  zebra: [248, 250, 252],
  totalsBg: [241, 245, 249],
  inBg: [220, 252, 231],
  inTxt: [21, 128, 61],
  outBg: [254, 226, 226],
  outTxt: [185, 28, 28],
  wipBg: [254, 243, 199],
  wipTxt: [146, 64, 14],
  invBg: [224, 231, 255],
  invTxt: [55, 48, 163],
  altTxt: [67, 56, 202]
};

function fmtDateShort(d) {
  if (!d) return '—';
  try {
    const dt = new Date(d);
    if (isNaN(dt.getTime())) return String(d);
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return String(d);
  }
}

function fmtMoney(v) {
  return `Rs.${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Draws executive top header banner on the current page and returns starting Y coordinate.
 */
function drawPageBanner(doc, title, subtitle, companyName = 'Manufacturing ERP') {
  doc.setFillColor(...PAL.navy);
  doc.rect(0, 0, PAGE_W, 4, 'F');
  doc.setFillColor(67, 56, 202);
  doc.rect(0, 4, PAGE_W, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...PAL.navy);
  doc.text(String(title).toUpperCase(), MARGIN, 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(79, 70, 229);
  doc.text(String(companyName || 'Manufacturing ERP').toUpperCase(), PAGE_W - MARGIN, 11.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...PAL.muted);
  const subLines = doc.splitTextToSize(String(subtitle || ''), CONTENT_W);
  doc.text(subLines, MARGIN, 16.5);

  const afterSubY = 16.5 + subLines.length * 3.2;
  doc.setDrawColor(...PAL.border);
  doc.setLineWidth(0.25);
  doc.line(MARGIN, afterSubY, PAGE_W - MARGIN, afterSubY);

  return afterSubY + 3.5;
}

/**
 * Draws horizontal KPI summary strip without overlapping labels.
 */
function drawKpiStrip(doc, curY, cards = []) {
  if (!cards.length) return curY;
  const gap = 3;
  const cardW = (CONTENT_W - gap * (cards.length - 1)) / cards.length;
  const cardH = 13.5;

  cards.forEach((c, idx) => {
    const x = MARGIN + idx * (cardW + gap);
    doc.setFillColor(...(c.bg || PAL.zebra));
    doc.setDrawColor(...PAL.border);
    doc.setLineWidth(0.2);
    doc.roundedRect(x, curY, cardW, cardH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...PAL.muted);
    doc.text(String(c.label || '').toUpperCase(), x + 2.5, curY + 4.3);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...(c.text || PAL.navy));
    const valLines = doc.splitTextToSize(String(c.value || '0'), cardW - 5);
    doc.text(valLines[0] || '', x + 2.5, curY + 9.8);
  });

  return curY + cardH + 4;
}

/**
 * Draws a section header bar with page-space guard.
 */
function drawSectionHeader(doc, curY, sectionTitle, bannerTitle, bannerSub, companyName) {
  let y = curY;
  if (y + 24 > PAGE_H - 12) {
    doc.addPage();
    y = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  }
  doc.setFillColor(...PAL.indigo);
  doc.rect(MARGIN, y, CONTENT_W, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(String(sectionTitle), MARGIN + 2.5, y + 4.4);
  return y + 7.5;
}

/**
 * Strict Zero-Overlap Vector Table Engine:
 * - Splits every cell text cleanly within `col.width - 2.6mm` BEFORE drawing.
 * - Computes dynamic row height from max wrapped lines so adjacent rows/columns never intersect.
 * - Repeats table column headers cleanly after every automatic page break.
 */
function drawExecutiveTable(doc, startY, { columns = [], rows = [], footerRow = null, bannerTitle, bannerSub, companyName }) {
  const padX = 1.4;
  const padY = 1.4;
  const headerFontSize = 6.8;
  const bodyFontSize = 6.6;
  const lineH = 2.95;

  // Normalize column widths so total equals CONTENT_W (277mm) cleanly
  const rawTotalW = columns.reduce((s, c) => s + Number(c.width || 15), 0);
  const scale = rawTotalW > 0 ? CONTENT_W / rawTotalW : 1;
  const cols = columns.map((c) => ({ ...c, w: Number((Number(c.width || 15) * scale).toFixed(2)) }));

  // Compute wrapped header text & header height once
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(headerFontSize);
  let maxHdrLines = 1;
  const hdrWrapped = cols.map((c) => {
    const lines = doc.splitTextToSize(String(c.title || ''), Math.max(4, c.w - padX * 2));
    maxHdrLines = Math.max(maxHdrLines, lines.length);
    return lines;
  });
  const hdrH = Math.max(7.2, maxHdrLines * 3.0 + padY * 2);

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
      const textBlockH = lines.length * 3.0;
      const baseTextY = yPos + (hdrH - textBlockH) / 2 + 2.3;
      const textX = c.align === 'right' ? x + c.w - padX : (c.align === 'center' ? x + c.w / 2 : x + padX);
      lines.forEach((ln, li) => {
        doc.text(ln, textX, baseTextY + li * 3.0, { align: c.align || 'left' });
      });
      x += c.w;
    });
    return yPos + hdrH;
  };

  let curY = startY;
  if (curY + hdrH + 8 > PAGE_H - 12) {
    doc.addPage();
    curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  }
  curY = renderTableHeader(curY);

  const renderDataRow = (rowCells, rIdx, isFooter = false) => {
    doc.setFont('helvetica', isFooter ? 'bold' : 'normal');
    doc.setFontSize(bodyFontSize);

    let maxLines = 1;
    const wrappedCells = cols.map((c, cIdx) => {
      const cellSpec = rowCells[cIdx];
      const rawText = (cellSpec && typeof cellSpec === 'object' && cellSpec.text !== undefined)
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
      return { lines, spec: (cellSpec && typeof cellSpec === 'object') ? cellSpec : {} };
    });

    const rowH = Math.max(isFooter ? 7.0 : 5.8, maxLines * lineH + padY * 2);

    if (curY + rowH > PAGE_H - 12) {
      doc.addPage();
      curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
      curY = renderTableHeader(curY);
    }

    let x = MARGIN;
    const rowBg = isFooter ? PAL.totalsBg : (rIdx % 2 === 0 ? [255, 255, 255] : PAL.zebra);

    cols.forEach((c, cIdx) => {
      const { lines, spec } = wrappedCells[cIdx];
      const fill = spec.fill || rowBg;
      const textClr = spec.color || PAL.slateText;
      const align = spec.align || c.align || 'left';
      const isBold = isFooter || spec.bold;

      doc.setFillColor(...fill);
      doc.setDrawColor(...PAL.border);
      doc.setLineWidth(isFooter ? 0.25 : 0.15);
      doc.rect(x, curY, c.w, rowH, 'FD');

      doc.setFont('helvetica', isBold ? 'bold' : 'normal');
      doc.setFontSize(bodyFontSize);
      doc.setTextColor(...textClr);

      const blockH = lines.length * lineH;
      const firstLineY = curY + (rowH - blockH) / 2 + 2.2;
      const textX = align === 'right' ? x + c.w - padX : (align === 'center' ? x + c.w / 2 : x + padX);
      lines.forEach((ln, li) => {
        doc.text(ln, textX, firstLineY + li * lineH, { align });
      });

      x += c.w;
    });

    curY += rowH;
  };

  rows.forEach((r, idx) => renderDataRow(r, idx, false));
  if (footerRow) {
    renderDataRow(footerRow, rows.length, true);
  }

  return curY + 4;
}

function finalizeAndSavePdf(doc, prefix, period) {
  const pageCount = doc.internal.getNumberOfPages();
  const stamp = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });

  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(...PAL.border);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, PAGE_H - 9, PAGE_W - MARGIN, PAGE_H - 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...PAL.muted);
    doc.text(`Manufacturing ERP • Raw Material Audit Report • Generated ${stamp}`, MARGIN, PAGE_H - 5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Page ${p} of ${pageCount}`, PAGE_W - MARGIN, PAGE_H - 5, { align: 'right' });
  }

  const fileName = getFormattedExportFileName(prefix, period, 'pdf');
  doc.save(fileName);
  return fileName;
}

function buildMatMap(materials = []) {
  const m = new Map();
  materials.forEach((x) => {
    if (x.id) m.set(x.id, x);
    if (x.code) m.set(String(x.code).toUpperCase(), x);
  });
  return m;
}

function renderMatrixSection(doc, curY, { materials = [], matrixDates = [], matrixData = {}, period = 'all', bannerTitle, bannerSub, companyName }) {
  const showIndividualDates = matrixDates.length > 0 && matrixDates.length <= 4;

  const baseCols = [
    { title: 'RM Code', width: 17, align: 'center' },
    { title: 'Material Name & Category', width: 39, align: 'left' },
    { title: 'Base / Alt UOM', width: 18, align: 'center' },
    { title: 'Total Stock\n(Base + Alt)', width: 22, align: 'right' },
    { title: 'Floor WIP\n(Base + Alt)', width: 22, align: 'right', hdrBg: [180, 83, 9] },
    { title: 'Available\n(Base + Alt)', width: 22, align: 'right', hdrBg: [4, 120, 87] },
    { title: 'IN STK', width: 16, align: 'right', hdrBg: [6, 95, 70] },
    { title: 'OUT STK', width: 16, align: 'right', hdrBg: [136, 19, 55] },
    { title: 'OUT STK Amt\n(Rs.)', width: 21, align: 'right', hdrBg: [136, 19, 55] },
    { title: 'Avail Amt\n(Rs.)', width: 21, align: 'right', hdrBg: [4, 120, 87] },
    { title: 'Valuation\n(Rs.)', width: 21, align: 'right' }
  ];

  const dateCols = showIndividualDates
    ? matrixDates.map((d) => ({ title: d, width: Math.max(10, Math.floor(42 / matrixDates.length)), align: 'center', hdrBg: [51, 65, 85] }))
    : [{ title: `Date Movements (${matrixDates.length} Dates)`, width: 42, align: 'left', hdrBg: [51, 65, 85] }];

  const columns = [...baseCols, ...dateCols];

  let sumTot = 0;
  let sumWip = 0;
  let sumAvl = 0;
  let sumIn = 0;
  let sumOut = 0;
  let sumOutAmt = 0;
  let sumAvailAmt = 0;
  let sumVal = 0;

  const rows = materials.map((mat) => {
    const cur = Number(mat.currentStock || 0);
    const wip = Number(mat.inProgressStock || 0);
    const free = mat.availableStock !== undefined ? Number(mat.availableStock) : Math.max(0, cur - wip);
    const pIn = Number(mat.periodInQty || 0);
    const pOut = Number(mat.periodOutQty || 0);
    const { outAmount, availableAmount } = resolveRmExportAmounts(mat);
    const val = Number(mat.valuation !== undefined ? mat.valuation : (mat.valueWithTax || 0));
    const uomStr = cleanUOM(mat.uom);
    const factor = resolveMatFactor(mat);
    const uomLabel = (mat.hasAlternateUom && mat.alternateUom && factor > 1)
      ? `${uomStr}\n(1=${factor} ${cleanUOM(mat.alternateUom)})`
      : uomStr;

    sumTot += cur;
    sumWip += wip;
    sumAvl += free;
    sumIn += pIn;
    sumOut += pOut;
    sumOutAmt += outAmount;
    sumAvailAmt += availableAmount;
    sumVal += val;

    const baseCells = [
      { text: mat.code || '—', bold: true, color: [2, 132, 199] },
      { text: `${mat.name || '—'}\n${mat.category || ''}`, bold: true },
      { text: uomLabel, bold: true, color: PAL.altTxt },
      { text: formatBaseWithAlt(cur, mat), bold: true },
      wip > 0
        ? { text: formatBaseWithAlt(wip, mat), bold: true, fill: PAL.wipBg, color: PAL.wipTxt }
        : { text: '0', color: PAL.muted },
      { text: formatBaseWithAlt(free, mat), bold: true, color: PAL.inTxt },
      pIn > 0
        ? { text: `${formatNum(pIn, 3)} ${uomStr}`, bold: true, fill: PAL.inBg, color: PAL.inTxt }
        : { text: '0', color: PAL.muted },
      pOut > 0
        ? { text: `${formatNum(pOut, 3)} ${uomStr}`, bold: true, fill: PAL.outBg, color: PAL.outTxt }
        : { text: '0', color: PAL.muted },
      outAmount > 0
        ? { text: fmtMoney(outAmount), bold: true, fill: PAL.outBg, color: PAL.outTxt }
        : { text: fmtMoney(0), color: PAL.muted },
      availableAmount > 0
        ? { text: fmtMoney(availableAmount), bold: true, fill: PAL.inBg, color: PAL.inTxt }
        : { text: fmtMoney(0), color: PAL.muted },
      { text: fmtMoney(val), bold: true }
    ];

    const formatCellParts = (cData) => {
      const parts = [];
      if (cData.inQty > 0) {
        const altIn = formatAltQty(cData.inQty, mat);
        parts.push(`+${formatNum(cData.inQty, 3)}${altIn ? ` (${altIn})` : ''} IN`);
      }
      if (cData.outQty > 0) {
        const altOut = formatAltQty(cData.outQty, mat);
        parts.push(`-${formatNum(cData.outQty, 3)}${altOut ? ` (${altOut})` : ''} OUT`);
      }
      if ((cData.wipQty || 0) > 0) {
        const altWip = formatAltQty(cData.wipQty, mat);
        const pNos = Array.isArray(cData.wipProductionNos) && cData.wipProductionNos.length > 0
          ? ` [${cData.wipProductionNos.join(',')}]`
          : '';
        parts.push(`WIP ${altWip || `${formatNum(cData.wipQty, 3)} ${uomStr}`}${pNos}`);
      }
      return parts;
    };

    if (showIndividualDates) {
      const dCells = matrixDates.map((dStr) => {
        const cData = matrixData[mat.id]?.[dStr] || { inQty: 0, outQty: 0, wipQty: 0, wipProductionNos: [] };
        const parts = formatCellParts(cData);
        if (!parts.length) return { text: '—', color: PAL.muted };
        const hasIn = cData.inQty > 0;
        const hasOut = cData.outQty > 0;
        const hasWip = (cData.wipQty || 0) > 0;
        if (hasWip && !hasIn && !hasOut) return { text: parts.join('\n'), bold: true, fill: PAL.wipBg, color: PAL.wipTxt };
        if (hasIn && !hasOut && !hasWip) return { text: parts.join('\n'), bold: true, fill: PAL.inBg, color: PAL.inTxt };
        if (hasOut && !hasIn && !hasWip) return { text: parts.join('\n'), bold: true, fill: PAL.outBg, color: PAL.outTxt };
        return { text: parts.join('\n'), bold: true, fill: PAL.wipBg, color: PAL.wipTxt };
      });
      return [...baseCells, ...dCells];
    }

    const summaryLines = [];
    matrixDates.forEach((dStr) => {
      const cData = matrixData[mat.id]?.[dStr];
      if (!cData) return;
      const parts = formatCellParts(cData);
      if (parts.length > 0) summaryLines.push(`${dStr}: ${parts.join(' | ')}`);
    });
    return [
      ...baseCells,
      summaryLines.length > 0
        ? { text: summaryLines.join('\n'), bold: true, fill: summaryLines.some((s) => s.includes('WIP')) ? PAL.wipBg : PAL.zebra }
        : { text: '—', color: PAL.muted }
    ];
  });

  const footerRow = [
    { text: 'TOTAL' },
    { text: `${materials.length} Materials (${String(period).toUpperCase()})` },
    { text: '—' },
    { text: formatNum(sumTot, 3) },
    { text: formatNum(sumWip, 3), color: PAL.wipTxt, fill: PAL.wipBg },
    { text: formatNum(sumAvl, 3), color: PAL.inTxt },
    { text: formatNum(sumIn, 3), color: PAL.inTxt, fill: PAL.inBg },
    { text: formatNum(sumOut, 3), color: PAL.outTxt, fill: PAL.outBg },
    { text: fmtMoney(sumOutAmt), color: PAL.outTxt, fill: PAL.outBg },
    { text: fmtMoney(sumAvailAmt), color: PAL.inTxt, fill: PAL.inBg },
    { text: fmtMoney(sumVal) },
    ...dateCols.map(() => ({ text: '—' }))
  ];

  return drawExecutiveTable(doc, curY, { columns, rows, footerRow, bannerTitle, bannerSub, companyName });
}

function renderSummarySection(doc, curY, { materials = [], period = 'all', bannerTitle, bannerSub, companyName }) {
  const columns = [
    { title: 'Code', width: 16, align: 'center' },
    { title: 'Raw Material Name & Category', width: 38, align: 'left' },
    { title: 'UOM Config', width: 18, align: 'center' },
    { title: 'Total Stock\n(Base / Alt)', width: 22, align: 'right' },
    { title: 'Floor WIP\n(Base / Alt)', width: 22, align: 'right', hdrBg: [180, 83, 9] },
    { title: 'Available\n(Base / Alt)', width: 22, align: 'right', hdrBg: [4, 120, 87] },
    { title: `IN / OUT\n(${String(period).toUpperCase()})`, width: 21, align: 'right', hdrBg: [6, 95, 70] },
    { title: 'OUT STK Amt\n(Rs.)', width: 21, align: 'right', hdrBg: [136, 19, 55] },
    { title: 'Avail Amt\n(Rs.)', width: 21, align: 'right', hdrBg: [4, 120, 87] },
    { title: 'Rate & Valuation', width: 26, align: 'right' },
    { title: 'Latest PO & Batch Lot', width: 30, align: 'left' },
    { title: 'QC Status', width: 20, align: 'center' }
  ];

  let sumTot = 0;
  let sumWip = 0;
  let sumAvl = 0;
  let sumOutAmt = 0;
  let sumAvailAmt = 0;
  let sumVal = 0;

  const rows = materials.map((mat) => {
    const cur = Number(mat.currentStock || 0);
    const wip = Number(mat.inProgressStock || 0);
    const free = mat.availableStock !== undefined ? Number(mat.availableStock) : Math.max(0, cur - wip);
    const pIn = Number(mat.periodInQty || 0);
    const pOut = Number(mat.periodOutQty || 0);
    const { outAmount, availableAmount } = resolveRmExportAmounts(mat);
    const val = Number(mat.valuation !== undefined ? mat.valuation : (mat.valueWithTax || 0));
    const uomStr = cleanUOM(mat.uom);
    const factor = resolveMatFactor(mat);
    const uomCfg = (mat.hasAlternateUom && mat.alternateUom && factor > 1)
      ? `${uomStr} -> ${cleanUOM(mat.alternateUom)}\n(1:${factor})`
      : uomStr;

    sumTot += cur;
    sumWip += wip;
    sumAvl += free;
    sumOutAmt += outAmount;
    sumAvailAmt += availableAmount;
    sumVal += val;

    return [
      { text: mat.code || '—', bold: true, color: [2, 132, 199] },
      { text: `${mat.name || '—'}\n${mat.category || ''}`, bold: true },
      { text: uomCfg, bold: true, color: PAL.altTxt },
      { text: formatBaseWithAlt(cur, mat), bold: true },
      wip > 0 ? { text: formatBaseWithAlt(wip, mat), bold: true, fill: PAL.wipBg, color: PAL.wipTxt } : { text: '0', color: PAL.muted },
      { text: formatBaseWithAlt(free, mat), bold: true, color: PAL.inTxt },
      { text: `IN: +${formatNum(pIn, 3)}\nOUT: -${formatNum(pOut, 3)}`, bold: true },
      outAmount > 0 ? { text: fmtMoney(outAmount), bold: true, fill: PAL.outBg, color: PAL.outTxt } : { text: fmtMoney(0), color: PAL.muted },
      availableAmount > 0 ? { text: fmtMoney(availableAmount), bold: true, fill: PAL.inBg, color: PAL.inTxt } : { text: fmtMoney(0), color: PAL.muted },
      { text: `@ ${fmtMoney(mat.ratePerUnit || 0)}\nVal: ${fmtMoney(val)}`, bold: true },
      { text: `PO: ${mat.poReferenceNo || '—'}\nLot: ${mat.lastIn?.batch || mat.lastOut?.ref || '—'}` },
      mat.hasLabRejection
        ? { text: 'LAB REJECTED', bold: true, fill: PAL.outBg, color: PAL.outTxt }
        : { text: wip > 0 ? 'PASSED\n(WIP)' : 'QC PASSED', bold: true, fill: PAL.inBg, color: PAL.inTxt }
    ];
  });

  const footerRow = [
    { text: 'TOTAL' },
    { text: `${materials.length} Raw Materials` },
    { text: '—' },
    { text: formatNum(sumTot, 3) },
    { text: formatNum(sumWip, 3), fill: PAL.wipBg, color: PAL.wipTxt },
    { text: formatNum(sumAvl, 3), color: PAL.inTxt },
    { text: '—' },
    { text: fmtMoney(sumOutAmt), fill: PAL.outBg, color: PAL.outTxt },
    { text: fmtMoney(sumAvailAmt), fill: PAL.inBg, color: PAL.inTxt },
    { text: fmtMoney(sumVal) },
    { text: '—' },
    { text: '—' }
  ];

  return drawExecutiveTable(doc, curY, { columns, rows, footerRow, bannerTitle, bannerSub, companyName });
}

function renderLedgerSection(doc, curY, { transactions = [], materials = [], bannerTitle, bannerSub, companyName }) {
  const matMap = buildMatMap(materials);
  const validTxs = filterOutDraftTransactions(transactions, { excludeWip: false });

  const columns = [
    { title: 'Date', width: 20, align: 'center' },
    { title: 'Flow', width: 14, align: 'center' },
    { title: 'RM Code & Material', width: 44, align: 'left' },
    { title: 'Movement Type', width: 29, align: 'left' },
    { title: 'Qty (Base + Alt UOM)', width: 30, align: 'right' },
    { title: 'Rate & Amount', width: 26, align: 'right' },
    { title: 'Doc Ref / PO / Inv Date', width: 34, align: 'left', hdrBg: [55, 48, 163] },
    { title: 'Batch / Lot & QC', width: 34, align: 'left' },
    { title: 'Party & Audit Comment', width: 46, align: 'left' }
  ];

  let sumIn = 0;
  let sumOut = 0;
  let sumWip = 0;
  let sumAmt = 0;

  const rows = validTxs.map((tx) => {
    const isIN = tx.flow === 'IN';
    const isWIP = tx.isInProgress || tx.flow === 'IN_PROGRESS';
    const q = Number(tx.quantity || 0);
    const amt = Number(tx.amount || 0);
    if (isIN) sumIn += q;
    else if (isWIP) sumWip += q;
    else sumOut += q;
    sumAmt += amt;

    const mat = matMap.get(tx.rawMaterialId) || matMap.get(String(tx.rawMaterialCode || '').toUpperCase());
    const uomStr = cleanUOM(tx.uom || mat?.uom);
    const altStr = formatAltQty(q, mat);
    const qtyLabel = `${isIN ? '+' : (isWIP ? 'WIP ' : '-')}${formatNum(q, 4)} ${uomStr}${altStr ? `\n(${altStr})` : ''}`;

    const refLines = [`Doc: ${tx.referenceNo || '—'}`];
    if (tx.poReferenceNo && tx.poReferenceNo !== '—') refLines.push(`PO: ${tx.poReferenceNo}`);
    if (tx.supplierInvoiceDate) refLines.push(`InvDt: ${fmtDateShort(tx.supplierInvoiceDate)}`);
    else if (tx.productionDate) refLines.push(`ProdDt: ${fmtDateShort(tx.productionDate)}`);

    return [
      { text: fmtDateShort(tx.date) },
      isIN
        ? { text: 'IN', bold: true, fill: PAL.inBg, color: PAL.inTxt }
        : (isWIP
          ? { text: 'WIP', bold: true, fill: PAL.wipBg, color: PAL.wipTxt }
          : { text: 'OUT', bold: true, fill: PAL.outBg, color: PAL.outTxt }),
      { text: `${tx.rawMaterialCode || '—'}\n${tx.rawMaterialName || '—'}`, bold: true },
      { text: tx.typeLabel || tx.type || '—' },
      {
        text: qtyLabel,
        bold: true,
        fill: isIN ? PAL.inBg : (isWIP ? PAL.wipBg : PAL.outBg),
        color: isIN ? PAL.inTxt : (isWIP ? PAL.wipTxt : PAL.outTxt)
      },
      { text: `@ ${fmtMoney(tx.rate || 0)}\n${fmtMoney(amt)}`, bold: true },
      { text: refLines.join('\n'), fill: tx.supplierInvoiceDate ? PAL.invBg : undefined, color: tx.supplierInvoiceDate ? PAL.invTxt : undefined },
      { text: `${tx.batchNumber || '—'}\n${tx.isLabRejected ? 'LAB REJECTED' : (tx.labStatus || 'PASSED')}` },
      { text: `${tx.partyName || '—'}\n${tx.notes || ''}` }
    ];
  });

  const footerRow = [
    { text: 'TOTALS' },
    { text: `${validTxs.length}` },
    { text: 'Movement Ledger Summary' },
    { text: '—' },
    { text: `IN +${formatNum(sumIn, 3)}\nOUT -${formatNum(sumOut, 3)} | WIP ${formatNum(sumWip, 3)}` },
    { text: fmtMoney(sumAmt) },
    { text: '—' },
    { text: '—' },
    { text: '—' }
  ];

  return drawExecutiveTable(doc, curY, { columns, rows, footerRow, bannerTitle, bannerSub, companyName });
}

function renderSupplierInvoiceSection(doc, curY, { transactions = [], materials = [], bannerTitle, bannerSub, companyName }) {
  const matMap = buildMatMap(materials);
  const inwardTxs = filterOutDraftTransactions(transactions, { excludeWip: false }).filter((t) => t.flow === 'IN');

  const columns = [
    { title: 'Move Date', width: 22, align: 'center' },
    { title: 'Supplier Inv Date & No', width: 34, align: 'left', hdrBg: [55, 48, 163] },
    { title: 'RM Code & Material', width: 52, align: 'left' },
    { title: 'Inward Qty (Base + Alt)', width: 32, align: 'right', hdrBg: [6, 95, 70] },
    { title: 'PO & GRN Ref', width: 34, align: 'left' },
    { title: 'Batch / Lot No', width: 38, align: 'left' },
    { title: 'Rate & Total', width: 30, align: 'right' },
    { title: 'Supplier & QC', width: 35, align: 'left' }
  ];

  let sumQty = 0;
  let sumVal = 0;

  const rows = inwardTxs.map((tx) => {
    const q = Number(tx.quantity || 0);
    const a = Number(tx.amount || 0);
    sumQty += q;
    sumVal += a;
    const mat = matMap.get(tx.rawMaterialId) || matMap.get(String(tx.rawMaterialCode || '').toUpperCase());
    return [
      { text: fmtDateShort(tx.date) },
      { text: `${fmtDateShort(tx.supplierInvoiceDate || tx.date)}\nInv: ${tx.supplierInvoiceNo || '—'}`, bold: true, fill: PAL.invBg, color: PAL.invTxt },
      { text: `${tx.rawMaterialCode || '—'} • ${tx.rawMaterialName || '—'}\n${tx.category || ''}`, bold: true },
      { text: formatBaseWithAlt(q, mat), bold: true, fill: PAL.inBg, color: PAL.inTxt },
      { text: `PO: ${tx.poReferenceNo || '—'}\nDoc: ${tx.referenceNo || '—'}` },
      { text: tx.batchNumber || '—' },
      { text: `@ ${fmtMoney(tx.rate || 0)}\n${fmtMoney(a)}`, bold: true },
      { text: `${tx.partyName || '—'}\n${tx.isLabRejected ? 'LAB REJECTED' : (tx.labStatus || 'QC PASSED')}` }
    ];
  });

  const footerRow = [
    { text: 'TOTAL' },
    { text: `${inwardTxs.length} Receipts` },
    { text: 'Inward PO & GRN Audit' },
    { text: formatNum(sumQty, 3), fill: PAL.inBg, color: PAL.inTxt },
    { text: '—' },
    { text: '—' },
    { text: fmtMoney(sumVal) },
    { text: '—' }
  ];

  return drawExecutiveTable(doc, curY, { columns, rows, footerRow, bannerTitle, bannerSub, companyName });
}

function renderFloorWipSection(doc, curY, { transactions = [], materials = [], bannerTitle, bannerSub, companyName }) {
  const matMap = buildMatMap(materials);
  const wipTxs = (transactions || []).filter((t) => t.isInProgress || t.flow === 'IN_PROGRESS');

  const columns = [
    { title: 'Start Date', width: 22, align: 'center' },
    { title: 'Production No', width: 32, align: 'center', hdrBg: [180, 83, 9] },
    { title: 'RM Code & Name', width: 52, align: 'left' },
    { title: 'WIP Qty (Base + Alt UOM)', width: 36, align: 'right', hdrBg: [180, 83, 9] },
    { title: 'RM Lot / Batch', width: 42, align: 'left' },
    { title: 'Product / Stage', width: 46, align: 'left' },
    { title: 'Rate & Value', width: 27, align: 'right' },
    { title: 'Operator', width: 20, align: 'center' }
  ];

  let sumQty = 0;
  let sumVal = 0;

  const rows = wipTxs.map((tx) => {
    const q = Number(tx.quantity || 0);
    const val = Number(tx.amount || 0);
    sumQty += q;
    sumVal += val;
    const mat = matMap.get(tx.rawMaterialId) || matMap.get(String(tx.rawMaterialCode || '').toUpperCase());
    return [
      { text: fmtDateShort(tx.date) },
      { text: tx.productionNo || tx.referenceNo || '—', bold: true, fill: PAL.wipBg, color: PAL.wipTxt },
      { text: `${tx.rawMaterialCode || '—'} • ${tx.rawMaterialName || '—'}`, bold: true },
      { text: formatBaseWithAlt(q, mat), bold: true, fill: PAL.wipBg, color: PAL.wipTxt },
      { text: tx.batchNumber || 'Floor Allocation' },
      { text: tx.partyName || '—' },
      { text: `@ ${fmtMoney(tx.rate || 0)}\n${fmtMoney(val)}`, bold: true },
      { text: tx.user || 'Operator' }
    ];
  });

  const footerRow = [
    { text: 'TOTAL WIP' },
    { text: `${wipTxs.length} Active` },
    { text: 'Active Floor WIP Summary' },
    { text: formatNum(sumQty, 3), fill: PAL.wipBg, color: PAL.wipTxt },
    { text: '—' },
    { text: '—' },
    { text: fmtMoney(sumVal) },
    { text: '—' }
  ];

  return drawExecutiveTable(doc, curY, { columns, rows, footerRow, bannerTitle, bannerSub, companyName });
}

function renderQcAuditSection(doc, curY, { materials = [], bannerTitle, bannerSub, companyName }) {
  const columns = [
    { title: 'RM Code', width: 20, align: 'center' },
    { title: 'Raw Material Name & Category', width: 52, align: 'left' },
    { title: 'Base / Alt UOM Config', width: 32, align: 'center', hdrBg: [55, 48, 163] },
    { title: 'QC / Lab Status', width: 28, align: 'center' },
    { title: 'Reject Qty / Cnt', width: 26, align: 'right' },
    { title: 'Reconciled Balance (Tot / WIP / Avl)', width: 54, align: 'left' },
    { title: 'Audit Verification Note', width: 65, align: 'left' }
  ];

  const rows = materials.map((mat) => {
    const cur = Number(mat.currentStock || 0);
    const wip = Number(mat.inProgressStock || 0);
    const free = mat.availableStock !== undefined ? Number(mat.availableStock) : Math.max(0, cur - wip);
    const factor = resolveMatFactor(mat);
    const uomStr = cleanUOM(mat.uom);
    const uomCfg = (mat.hasAlternateUom && mat.alternateUom && factor > 1)
      ? `1 ${uomStr} = ${factor} ${cleanUOM(mat.alternateUom)}`
      : `${uomStr} (Single UOM)`;
    const altFree = formatAltQty(free, mat);
    const altWip = formatAltQty(wip, mat);

    return [
      { text: mat.code || '—', bold: true, color: [2, 132, 199] },
      { text: `${mat.name || '—'}\n${mat.category || ''}`, bold: true },
      { text: uomCfg, bold: true, color: PAL.altTxt },
      mat.hasLabRejection
        ? { text: 'LAB REJECTED', bold: true, fill: PAL.outBg, color: PAL.outTxt }
        : { text: 'QC PASSED', bold: true, fill: PAL.inBg, color: PAL.inTxt },
      { text: `${formatNum(mat.labRejectedQty || 0, 3)} / ${mat.labRejectedCount || 0}` },
      { text: `Tot: ${formatNum(cur, 3)} | WIP: ${formatNum(wip, 3)}${altWip ? ` (${altWip})` : ''} | Avl: ${formatNum(free, 3)}${altFree ? ` (${altFree})` : ''}`, bold: true },
      {
        text: mat.hasLabRejection
          ? 'Flagged in Lab QC Queue — verify rejection lot.'
          : (wip > 0 ? `Canonical UOM synced (${altWip || `${formatNum(wip, 3)} ${uomStr}`} Floor WIP).` : 'Stock reconciled and QC cleared.')
      }
    ];
  });

  return drawExecutiveTable(doc, curY, { columns, rows, footerRow: null, bannerTitle, bannerSub, companyName });
}

function buildOverviewKpis(materials = [], transactions = []) {
  const sumTot = materials.reduce((s, m) => s + Number(m.currentStock || 0), 0);
  const sumWip = materials.reduce((s, m) => s + Number(m.inProgressStock || 0), 0);
  const sumAvl = materials.reduce((s, m) => s + Number(m.availableStock ?? Math.max(0, Number(m.currentStock || 0) - Number(m.inProgressStock || 0))), 0);
  const sumVal = materials.reduce((s, m) => s + Number(m.valuation ?? m.valueWithTax ?? 0), 0);
  const validTxs = filterOutDraftTransactions(transactions, { excludeWip: false });

  return [
    { label: 'Total Materials', value: `${materials.length} Items`, bg: PAL.zebra, text: PAL.navy },
    { label: 'Total Stock / Avl', value: `${formatNum(sumTot, 2)} / ${formatNum(sumAvl, 2)}`, bg: PAL.inBg, text: PAL.inTxt },
    { label: 'Floor WIP Active', value: `${formatNum(sumWip, 3)} Base`, bg: PAL.wipBg, text: PAL.wipTxt },
    { label: 'Audit Movements', value: `${validTxs.length} Logs`, bg: PAL.invBg, text: PAL.invTxt },
    { label: 'Portfolio Valuation', value: fmtMoney(sumVal), bg: PAL.zebra, text: PAL.navy }
  ];
}

export function exportStockInOutMatrixToPDF({ materials = [], matrixDates = [], matrixData = {}, period = 'all', allTransactions = [], companyName = 'Manufacturing ERP' }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const bannerTitle = 'Raw Material Stock In-Out Movement Matrix (PDF)';
  const bannerSub = `Period: ${String(period).toUpperCase()} • ${materials.length} Items • ${matrixDates.length} Movement Dates • Base & Alternate UOM Synchronized`;

  let curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawKpiStrip(doc, curY, buildOverviewKpis(materials, allTransactions));
  curY = renderMatrixSection(doc, curY, { materials, matrixDates, matrixData, period, bannerTitle, bannerSub, companyName });

  const inwardTxs = filterOutDraftTransactions(allTransactions, { excludeWip: false }).filter((t) => t.flow === 'IN');
  if (inwardTxs.length > 0) {
    curY = drawSectionHeader(doc, curY, 'SHEET 2 AUDIT: PO SUPPLIER INVOICE DATE & GATE GRN RECEIPTS', bannerTitle, bannerSub, companyName);
    renderSupplierInvoiceSection(doc, curY, { transactions: allTransactions, materials, bannerTitle, bannerSub, companyName });
  }

  return finalizeAndSavePdf(doc, 'RM_Stock_InOut_Matrix', period);
}

export function exportMasterSummaryToPDF({ materials = [], period = 'all', companyName = 'Manufacturing ERP' }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const bannerTitle = 'Raw Material Master Stock Summary Report (PDF)';
  const bannerSub = `Period: ${String(period).toUpperCase()} • ${materials.length} Materials • Complete Base & Alternate UOM Valuation Summary`;

  let curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawKpiStrip(doc, curY, buildOverviewKpis(materials, []));
  renderSummarySection(doc, curY, { materials, period, bannerTitle, bannerSub, companyName });

  return finalizeAndSavePdf(doc, 'RM_Master_Summary', period);
}

export function exportDateWiseLedgerToPDF({ transactions = [], materials = [], period = 'all', companyName = 'Manufacturing ERP' }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const validTxs = filterOutDraftTransactions(transactions, { excludeWip: false });
  const bannerTitle = 'Chronological Date-Wise In-Out & WIP Audit Ledger (PDF)';
  const bannerSub = `Period: ${String(period).toUpperCase()} • ${validTxs.length} Logged Movements (Green IN / Red OUT / Amber WIP)`;

  const curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  renderLedgerSection(doc, curY, { transactions, materials, bannerTitle, bannerSub, companyName });

  return finalizeAndSavePdf(doc, 'RM_Date_InOut_Ledger', period);
}

export function exportCompleteEnterpriseWorkbookToPDF({ materials = [], matrixDates = [], matrixData = {}, period = 'all', allTransactions = [], companyName = 'Manufacturing ERP' }) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const bannerTitle = 'Enterprise Master Raw Material In-Out Audit Book (6 Sections)';
  const bannerSub = `Period: ${String(period).toUpperCase()} • Matrix • Master Summary • Chronological Ledger • PO Invoice Audit • Floor WIP • QC Verification`;

  let curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawKpiStrip(doc, curY, buildOverviewKpis(materials, allTransactions));

  curY = drawSectionHeader(doc, curY, 'SECTION 1: DATE-WISE STOCK IN-OUT MATRIX (BASE + ALT UOM & WIP)', bannerTitle, bannerSub, companyName);
  renderMatrixSection(doc, curY, { materials, matrixDates, matrixData, period, bannerTitle, bannerSub, companyName });

  doc.addPage();
  curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawSectionHeader(doc, curY, 'SECTION 2: RAW MATERIAL MASTER SUMMARY (28+ ITEMS WITH ALT UOM)', bannerTitle, bannerSub, companyName);
  renderSummarySection(doc, curY, { materials, period, bannerTitle, bannerSub, companyName });

  doc.addPage();
  curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawSectionHeader(doc, curY, 'SECTION 3: CHRONOLOGICAL IN-OUT & WIP AUDIT LEDGER', bannerTitle, bannerSub, companyName);
  renderLedgerSection(doc, curY, { transactions: allTransactions, materials, bannerTitle, bannerSub, companyName });

  doc.addPage();
  curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawSectionHeader(doc, curY, 'SECTION 4: PO SUPPLIER INVOICE DATE AUDIT', bannerTitle, bannerSub, companyName);
  renderSupplierInvoiceSection(doc, curY, { transactions: allTransactions, materials, bannerTitle, bannerSub, companyName });

  doc.addPage();
  curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawSectionHeader(doc, curY, 'SECTION 5: ACTIVE FLOOR WIP ALLOCATIONS (CANONICAL ALT UOM)', bannerTitle, bannerSub, companyName);
  renderFloorWipSection(doc, curY, { transactions: allTransactions, materials, bannerTitle, bannerSub, companyName });

  doc.addPage();
  curY = drawPageBanner(doc, bannerTitle, bannerSub, companyName);
  curY = drawSectionHeader(doc, curY, 'SECTION 6: QC & LAB INSPECTION + UOM RECONCILIATION AUDIT', bannerTitle, bannerSub, companyName);
  renderQcAuditSection(doc, curY, { materials, bannerTitle, bannerSub, companyName });

  return finalizeAndSavePdf(doc, 'RM_InOut_Enterprise_Master_6Sections', period);
}
