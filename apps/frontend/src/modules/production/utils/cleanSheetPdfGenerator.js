import { jsPDF } from 'jspdf';
import {
  round2,
  formatIndian,
  formatCleanUom,
  formatMlWithLtr,
  formatQtyWithLtr,
  computeMilkRawFormulationMap,
  calcRowFormulationPct,
  formatFormulationPct,
} from './productionCalculation.js';
import {
  buildGroupedUniqueRmLedger,
  sortGroupedRmLedger,
  buildGroupedRmPdfTableRows,
  formatProductCodeCategoryLabel,
} from './cleanSheetRmLedgerUtils.js';

const INR_FMT = (val, dec = 2) => {
  const num = Number(val || 0);
  return `Rs. ${formatIndian(num, dec)}`;
};

const DATE_DMY = (val, fallback = '-') => {
  if (!val) return fallback;
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) {
      const s = String(val).split('T')[0];
      const parts = s.split('-');
      if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
      return s || fallback;
    }
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  } catch {
    return fallback;
  }
};

const resolveExpiryDate = (lotOrLine) => {
  if (!lotOrLine) return null;
  if (lotOrLine.expiryDate) return lotOrLine.expiryDate;
  if (lotOrLine.lot_expiry_date) return lotOrLine.lot_expiry_date;
  if (lotOrLine.lotExpiryDate) return lotOrLine.lotExpiryDate;
  if (lotOrLine.mfgDate) {
    const d = new Date(lotOrLine.mfgDate);
    if (!isNaN(d.getTime())) {
      return new Date(d.getTime() + 180 * 86400000);
    }
  }
  return null;
};

const safeText = (val, fallback = '-') => {
  if (val === null || val === undefined || val === '') return fallback;
  return String(val)
    .replace(/₹/g, 'Rs. ')
    .replace(/✓/g, 'OK')
    .replace(/•/g, '|')
    .replace(/→/g, '->')
    .replace(/°/g, ' deg ')
    .replace(/–|—/g, '-');
};

/**
 * Generates an ultra-attractive, perfectly aligned, multi-page A4 Vector PDF
 * for the Standard Production Clean Sheet Report.
 * - Occupies the full printable page (margin: 8mm, width: 194mm)
 * - Guarantees zero text overlap or data interception
 * - Resumes multi-page table splits with table continuation title & column headers
 * - Displays page numbers (Page X of Y) on every page
 * - Preserves all calculations, traceability, unique RM summaries, and sign-offs
 */
export function exportCleanSheetPdf({
  mode = 'full',
  targetDayNo = null,
  companyDetails = null,
  batch = {},
  summary = {},
  baseRmLines = [],
  entireProductionRmLines = [],
  groupedRmLedger = null,
  rmLedgerSortBy = 'rmCode',
  rmLedgerSortDir = 'asc',
  dayEntries = [],
  yieldRows = [],
  timelineStages = [],
  productStagesMap = {},
  canViewCost = true,
  completionNotes = '',
  labTestRequired = false,
  skipSave = false
}) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const PAGE_W = doc.internal.pageSize.getWidth(); // 210mm
  const PAGE_H = doc.internal.pageSize.getHeight(); // 297mm
  const MARGIN = 8; // Clean, generous margins that occupy full printable width
  const CONTENT_W = PAGE_W - MARGIN * 2; // 194mm exact full-page width
  const BOTTOM_SAFE = PAGE_H - 12; // Leaves room for running footer and page badge

  const COLORS = {
    navy: [15, 23, 42],
    indigo: [67, 56, 202],
    indigoLight: [238, 242, 255],
    indigoBorder: [199, 210, 254],
    emerald: [5, 150, 105],
    emeraldLight: [236, 253, 245],
    emeraldBorder: [167, 243, 208],
    amber: [180, 83, 9],
    amberLight: [255, 251, 235],
    amberBorder: [252, 211, 77],
    rose: [190, 18, 60],
    roseLight: [255, 241, 242],
    slateDark: [30, 41, 59],
    slateMid: [71, 85, 105],
    slateMuted: [100, 116, 139],
    border: [203, 213, 225],
    rowAlt: [248, 250, 252],
    white: [255, 255, 255]
  };

  const PRODUCT_THEME_COLORS = [
    { headerBg: [67, 56, 202], badgeBg: [238, 242, 255], border: [165, 180, 252], text: [67, 56, 202], name: 'Indigo' },
    { headerBg: [5, 150, 105], badgeBg: [236, 253, 245], border: [110, 231, 183], text: [5, 150, 105], name: 'Emerald' },
    { headerBg: [147, 51, 234], badgeBg: [245, 243, 255], border: [216, 180, 254], text: [147, 51, 234], name: 'Purple' },
    { headerBg: [217, 119, 6], badgeBg: [254, 243, 199], border: [252, 211, 77], text: [217, 119, 6], name: 'Amber' },
    { headerBg: [225, 29, 72], badgeBg: [255, 241, 242], border: [253, 164, 175], text: [225, 29, 72], name: 'Rose' },
    { headerBg: [8, 145, 178], badgeBg: [236, 254, 255], border: [103, 232, 249], text: [8, 145, 178], name: 'Cyan' }
  ];

  let y = MARGIN;

  const prodNo = safeText(batch?.referenceNo || batch?.reference_no || batch?.batchNo || batch?.batch_no, 'PROD-BATCH');
  const batchNo = safeText(batch?.batchNo || batch?.batch_no || batch?.referenceNo, prodNo);
  const shortCode = safeText(batch?.shortBatchCode || batch?.short_batch_code, '-');
  const companyName = safeText(companyDetails?.companyName, 'Leonex Manufacturing ERP');

  const drawTopChrome = () => {
    doc.setFillColor(...COLORS.navy);
    doc.rect(0, 0, PAGE_W, 3.5, 'F');
    doc.setFillColor(...COLORS.indigo);
    doc.rect(0, 3.5, PAGE_W, 1.2, 'F');
  };

  const ensureSpace = (neededH = 18) => {
    if (y + neededH > BOTTOM_SAFE) {
      doc.addPage();
      drawTopChrome();
      y = 10;
      // Compact top continuation header
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLORS.indigo);
      doc.text(`${companyName.toUpperCase()} | PRODUCTION CLEAN SHEET & TRACEABILITY REPORT`, MARGIN, y + 3);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...COLORS.slateMuted);
      doc.text(`Prod No: ${prodNo} | Batch: ${shortCode} | Status: ${safeText(summary.statusText, 'ACTIVE')}`, PAGE_W - MARGIN, y + 3, { align: 'right' });
      y += 5.2;
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(0.25);
      doc.line(MARGIN, y, PAGE_W - MARGIN, y);
      y += 3.8;
    }
  };

  const drawSectionHeading = (badge, title, subtitle = '', minFollowSpace = 32) => {
    const titleStr = safeText(title).toUpperCase();
    const subStr = safeText(subtitle, '');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.6);
    const badgeOffset = 8.5;
    const maxTitleW = CONTENT_W - badgeOffset - 2;
    const wrappedTitle = doc.splitTextToSize(titleStr, maxTitleW);

    let subOnNewLine = false;
    if (subStr) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      const subW = (doc.getStringUnitWidth(subStr) * 7.1) / doc.internal.scaleFactor;
      const firstLineW = (doc.getStringUnitWidth(wrappedTitle[0] || '') * 9.6) / doc.internal.scaleFactor;
      if (wrappedTitle.length > 1 || badgeOffset + firstLineW + 6 + subW > CONTENT_W) {
        subOnNewLine = true;
      }
    }

    const headBlockH = (wrappedTitle.length * 4.2) + (subOnNewLine ? 3.8 : 0) + 5.5;
    ensureSpace(Math.max(minFollowSpace, headBlockH + 16));
    y += 1.5;

    doc.setFillColor(...COLORS.indigo);
    doc.roundedRect(MARGIN, y, 5.8, 5.8, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.white);
    doc.text(safeText(badge), MARGIN + 2.9, y + 4.1, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.6);
    doc.setTextColor(...COLORS.navy);
    wrappedTitle.forEach((ln, idx) => {
      doc.text(ln, MARGIN + badgeOffset, y + 4.2 + idx * 4.2);
    });

    if (subStr) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(...COLORS.slateMuted);
      if (subOnNewLine) {
        const subY = y + 4.2 + wrappedTitle.length * 4.0;
        doc.text(subStr, MARGIN + badgeOffset, subY);
        y = subY + 2.2;
      } else {
        doc.text(subStr, PAGE_W - MARGIN, y + 4.2, { align: 'right' });
        y += Math.max(7.2, wrappedTitle.length * 4.2 + 2.5);
      }
    } else {
      y += Math.max(7.2, wrappedTitle.length * 4.2 + 2.5);
    }

    doc.setDrawColor(...COLORS.indigo);
    doc.setLineWidth(0.35);
    doc.line(MARGIN, y, PAGE_W - MARGIN, y);
    y += 3.0;
  };

  /**
   * Reusable perfectly aligned vector table with automatic row wrapping,
   * non-intercepting cells, and automatic page break table header repetition.
   */
  const drawTable = (cols, rows, footerRow = null, options = {}) => {
    const fontSize = options.fontSize || 6.9;
    const headerFontSize = options.headerFontSize || 6.7;
    const cellPadX = 2.0; // Strict cell horizontal breathing space
    const lineH = options.lineH || 3.4;

    const totalConfiguredW = cols.reduce((s, c) => s + c.width, 0);
    const scale = totalConfiguredW > 0 ? CONTENT_W / totalConfiguredW : 1;
    const normCols = cols.map(c => ({ ...c, w: c.width * scale }));

    // Pre-calculate wrapped lines and ensure non-intercepting boundaries for all cells
    const preparedRows = rows.map(r => {
      const wrappedCells = normCols.map((c, cIdx) => {
        const raw = Array.isArray(r) ? r[cIdx] : r[c.key];
        const txt = safeText(raw, '-');
        const cellMeta = (!Array.isArray(r) && r._styles && r._styles[c.key]) || {};
        const isBold = cellMeta.bold || c.bold;
        doc.setFont('helvetica', isBold ? 'bold' : 'normal');

        const maxW = Math.max(3.5, c.w - cellPadX * 2);
        let cellFontSize = fontSize;
        doc.setFontSize(cellFontSize);

        const rawParagraphs = txt.split('\n');
        let lines = [];
        for (const p of rawParagraphs) {
          const splitP = doc.splitTextToSize(p, maxW);
          for (const sp of splitP) {
            lines.push(sp);
          }
        }

        // Auto-scale font if an unbroken long token exceeds column width
        let maxLineWidth = 0;
        for (const ln of lines) {
          const lw = (doc.getStringUnitWidth(ln) * cellFontSize) / doc.internal.scaleFactor;
          if (lw > maxLineWidth) maxLineWidth = lw;
        }

        if (maxLineWidth > maxW && cellFontSize > 5.2) {
          cellFontSize = Math.max(5.2, (cellFontSize * maxW) / maxLineWidth);
          doc.setFontSize(cellFontSize);
          lines = [];
          for (const p of rawParagraphs) {
            const splitP = doc.splitTextToSize(p, maxW);
            for (const sp of splitP) {
              lines.push(sp);
            }
          }
        }

        return { lines, fontSize: cellFontSize };
      });

      const maxLines = Math.max(1, ...wrappedCells.map(wc => wc.lines.length));
      const rowH = Math.max(5.8, maxLines * lineH + 2.5);
      return { wrappedCells, rowH, rawData: r };
    });

    // Responsive footer calculation
    let footWrapped = null;
    let footH = 0;
    if (footerRow) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      footWrapped = normCols.map((c, cIdx) => {
        const val = Array.isArray(footerRow) ? footerRow[cIdx] : footerRow[c.key];
        const text = safeText(val, '');
        if (!text) return { lines: [], fontSize };
        const maxW = Math.max(3.5, c.w - cellPadX * 2);
        let cellFontSize = fontSize;
        const rawParagraphs = text.split('\n');
        let lines = [];
        for (const p of rawParagraphs) {
          for (const sp of doc.splitTextToSize(p, maxW)) {
            lines.push(sp);
          }
        }
        let maxLineWidth = 0;
        for (const ln of lines) {
          const lw = (doc.getStringUnitWidth(ln) * cellFontSize) / doc.internal.scaleFactor;
          if (lw > maxLineWidth) maxLineWidth = lw;
        }
        if (maxLineWidth > maxW && cellFontSize > 5.2) {
          cellFontSize = Math.max(5.2, (cellFontSize * maxW) / maxLineWidth);
          doc.setFontSize(cellFontSize);
          lines = [];
          for (const p of rawParagraphs) {
            for (const sp of doc.splitTextToSize(p, maxW)) {
              lines.push(sp);
            }
          }
        }
        return { lines, fontSize: cellFontSize };
      });
      const maxFootLines = Math.max(1, ...footWrapped.map(fw => fw.lines.length));
      footH = Math.max(6.4, maxFootLines * lineH + 2.5);
    }

    // Wrap table column headers dynamically so multi-word headers never collide across borders
    const preparedHeaders = normCols.map((c) => {
      const labelText = safeText(c.label).toUpperCase();
      const maxW = Math.max(4, c.w - cellPadX * 1.6);
      let colFontSize = headerFontSize;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(colFontSize);
      let lines = doc.splitTextToSize(labelText, maxW);
      let maxWordW = 0;
      lines.forEach((ln) => {
        const w = (doc.getStringUnitWidth(ln) * colFontSize) / doc.internal.scaleFactor;
        if (w > maxWordW) maxWordW = w;
      });
      if (maxWordW > maxW && colFontSize > 5.0) {
        colFontSize = Math.max(5.0, (colFontSize * maxW) / maxWordW);
        doc.setFontSize(colFontSize);
        lines = doc.splitTextToSize(labelText, maxW);
      }
      if (lines.length > 2) {
        colFontSize = Math.max(5.0, colFontSize - 0.6);
        doc.setFontSize(colFontSize);
        lines = doc.splitTextToSize(labelText, maxW).slice(0, 2);
      }
      return { lines, fontSize: colFontSize };
    });
    const maxHeaderLines = Math.max(1, ...preparedHeaders.map((ph) => ph.lines.length));
    const headerH = Math.max(6.8, maxHeaderLines * 2.9 + 2.8);
    const totalTableH = headerH + preparedRows.reduce((s, pr) => s + pr.rowH, 0) + footH + 3;

    // PREVENT BREAK: Keep only compact tables unbroken (<= 85mm) so tall multi-row tables never leave big blank gaps
    const maxCompactBreakH = 85;
    if (options.preventBreak && totalTableH <= maxCompactBreakH) {
      ensureSpace(totalTableH);
    } else {
      const firstRowH = preparedRows[0]?.rowH || 7;
      ensureSpace(headerH + firstRowH + 4);
    }

    const drawHeaderRow = () => {
      doc.setFillColor(...(options.headerBg || COLORS.navy));
      doc.rect(MARGIN, y, CONTENT_W, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...(options.headerText || COLORS.white));
      let cx = MARGIN;
      normCols.forEach((c, cIdx) => {
        const { lines, fontSize: colFontSize } = preparedHeaders[cIdx];
        doc.setFontSize(colFontSize);
        const tx = c.align === 'right' ? cx + c.w - cellPadX : (c.align === 'center' ? cx + c.w / 2 : cx + cellPadX);
        const blockH = lines.length * 2.9;
        const startTextY = y + ((headerH - blockH) / 2) + 2.2;
        lines.forEach((ln, li) => {
          doc.text(ln, tx, startTextY + li * 2.9, { align: c.align || 'left' });
        });
        if (cIdx > 0) {
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(0.12);
          doc.line(cx, y + 0.8, cx, y + headerH - 0.8);
        }
        cx += c.w;
      });
      y += headerH;
    };

    const drawContinuationBanner = (suffixLabel) => {
      doc.addPage();
      drawTopChrome();
      y = 10;

      const tTitle = options.tableName || options.title || 'Table Ledger';
      doc.setFillColor(...(options.continuationBg || COLORS.indigoLight));
      doc.setDrawColor(...(options.continuationBorder || COLORS.indigo));
      doc.setLineWidth(0.28);
      doc.roundedRect(MARGIN, y, CONTENT_W, 6.4, 1, 1, 'FD');

      const rightText = `Prod No: ${prodNo} | Batch: ${shortCode}`;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(...COLORS.slateMuted);
      const rightW = (doc.getStringUnitWidth(rightText) * 6.6) / doc.internal.scaleFactor;
      doc.text(rightText, MARGIN + CONTENT_W - 2.8, y + 4.3, { align: 'right' });

      const maxLeftW = Math.max(40, CONTENT_W - rightW - 10);
      let bannerText = `${tTitle.toUpperCase()} — ${suffixLabel}`;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...(options.continuationText || COLORS.indigo));
      const bannerClipped = doc.splitTextToSize(bannerText, maxLeftW)[0] || bannerText;
      doc.text(bannerClipped, MARGIN + 2.8, y + 4.3);

      y += 8.0;
      drawHeaderRow();
    };

    drawHeaderRow();

    preparedRows.forEach((pr, rIdx) => {
      const { wrappedCells, rowH, rawData: r } = pr;

      // Table Multi-Page Continuation: Resume cleanly with table title & column headers!
      if (y + rowH > BOTTOM_SAFE) {
        drawContinuationBanner('TABLE CONTINUED');
      }

      const customBg = !Array.isArray(r) && Array.isArray(r._rowBg) ? r._rowBg : null;
      if (customBg) {
        doc.setFillColor(...customBg);
        doc.rect(MARGIN, y, CONTENT_W, rowH, 'F');
      } else if (rIdx % 2 === 1) {
        doc.setFillColor(...COLORS.rowAlt);
        doc.rect(MARGIN, y, CONTENT_W, rowH, 'F');
      }
      doc.setDrawColor(...COLORS.border);
      doc.setLineWidth(!Array.isArray(r) && r._isGroupHeader ? 0.25 : 0.15);
      doc.rect(MARGIN, y, CONTENT_W, rowH, 'S');

      if (!Array.isArray(r) && Array.isArray(r._leftBorderColor)) {
        doc.setFillColor(...r._leftBorderColor);
        doc.rect(MARGIN, y, 1.15, rowH, 'F');
      }

      let cx = MARGIN;
      normCols.forEach((c, cIdx) => {
        const { lines, fontSize: cellFontSize } = wrappedCells[cIdx];
        const cellMeta = (!Array.isArray(r) && r._styles && r._styles[c.key]) || {};
        const isBoldCell = Boolean(cellMeta.bold || c.bold || (!Array.isArray(r) && r._isGroupHeader));
        doc.setFont('helvetica', isBoldCell ? 'bold' : 'normal');
        doc.setFontSize(cellFontSize);
        doc.setTextColor(...(cellMeta.color || c.color || COLORS.slateDark));

        const leftPad = (cIdx === 0 && !Array.isArray(r) && Array.isArray(r._leftBorderColor)) ? cellPadX + 1.0 : cellPadX;
        const tx = c.align === 'right' ? cx + c.w - cellPadX : (c.align === 'center' ? cx + c.w / 2 : cx + leftPad);
        lines.forEach((ln, li) => {
          doc.text(ln, tx, y + 3.8 + li * lineH, { align: c.align || 'left' });
        });

        // Vertical hairline between columns
        if (cIdx > 0) {
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.15);
          doc.line(cx, y, cx, y + rowH);
        }
        cx += c.w;
      });
      y += rowH;
    });

    if (footerRow && footWrapped) {
      if (y + footH > BOTTOM_SAFE) {
        drawContinuationBanner('TOTALS / CONTINUED');
      }

      const useDarkFooter = options.darkFooter !== false;
      const footFill = options.footerBg || (useDarkFooter ? COLORS.navy : COLORS.indigoLight);
      const footBorder = useDarkFooter ? COLORS.navy : COLORS.indigo;
      const footText = useDarkFooter ? COLORS.white : COLORS.navy;
      const footHighlight = useDarkFooter ? [110, 231, 183] : COLORS.navy;

      doc.setFillColor(...footFill);
      doc.rect(MARGIN, y, CONTENT_W, footH, 'F');
      doc.setDrawColor(...footBorder);
      doc.setLineWidth(0.3);
      doc.rect(MARGIN, y, CONTENT_W, footH, 'S');

      let cx = MARGIN;
      normCols.forEach((c, cIdx) => {
        const { lines, fontSize: cellFontSize } = footWrapped[cIdx];
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(cellFontSize);
        const isLastColHighlight = cIdx === normCols.length - 1 && c.align === 'right';
        doc.setTextColor(...(isLastColHighlight ? footHighlight : footText));
        const tx = c.align === 'right' ? cx + c.w - cellPadX : (c.align === 'center' ? cx + c.w / 2 : cx + cellPadX);
        lines.forEach((ln, li) => {
          doc.text(ln, tx, y + 3.8 + li * lineH, { align: c.align || 'left' });
        });
        // Vertical divider in footer
        if (cIdx > 0) {
          doc.setDrawColor(...(useDarkFooter ? [51, 65, 85] : [199, 210, 254]));
          doc.setLineWidth(0.2);
          doc.line(cx, y, cx, y + footH);
        }
        cx += c.w;
      });
      y += footH;
    }

    y += 3.2;
  };

  // ── START DOCUMENT ──
  drawTopChrome();
  y = 9.5;

  // Company & Certificate Header Banner (Full 194mm width)
  doc.setFillColor(...COLORS.navy);
  doc.roundedRect(MARGIN, y, CONTENT_W, 25, 2, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.white);
  doc.text(companyName.toUpperCase(), MARGIN + 4, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(165, 180, 252);
  const reportTitle = targetDayNo
    ? `PRODUCTION CLEAN SHEET & TRACEABILITY REPORT - DAY ${targetDayNo} (${mode === 'datewise' ? 'DATE-WISE' : 'SINGLE DAY'})`
    : (mode === 'datewise'
        ? 'DATE-WISE PRODUCTION, CONSUMPTION & YIELD CLEAN SHEET REPORT'
        : 'CONSOLIDATED PRODUCTION CLEAN SHEET, CONSUMPTION & YIELD REPORT');
  doc.text(reportTitle, MARGIN + 4, y + 12.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(203, 213, 225);
  const addrLine = safeText(companyDetails?.companyAddress, 'Manufacturing Plant & Registered Office');
  const taxLine = `GSTIN: ${safeText(companyDetails?.companyGstin || companyDetails?.taxRegNo, '-')}   |   PAN: ${safeText(companyDetails?.companyPan, '-')}   |   Tel: ${safeText(companyDetails?.companyMobile, '-')}`;
  doc.text(addrLine.slice(0, 85), MARGIN + 4, y + 17.5);
  doc.text(taxLine, MARGIN + 4, y + 21.8);

  // Right Badge Box inside dark banner
  const badgeBoxW = 54;
  const badgeBoxX = PAGE_W - MARGIN - badgeBoxW;
  doc.setFillColor(30, 41, 59);
  doc.roundedRect(badgeBoxX, y + 3, badgeBoxW, 19, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(148, 163, 184);
  doc.text('PRODUCTION ORDER NO', badgeBoxX + badgeBoxW / 2, y + 7.2, { align: 'center' });
  doc.setFontSize(9.8);
  doc.setTextColor(110, 231, 183);
  doc.text(prodNo.slice(0, 22), badgeBoxX + badgeBoxW / 2, y + 12.2, { align: 'center' });
  doc.setFontSize(7);
  doc.setTextColor(226, 232, 240);
  doc.text(`Batch Code: ${shortCode}`, badgeBoxX + badgeBoxW / 2, y + 16.5, { align: 'center' });
  doc.text(`Status: ${safeText(summary.statusText, 'ACTIVE')}`, badgeBoxX + badgeBoxW / 2, y + 20.2, { align: 'center' });

  y += 28.5;

  // Batch & Duration Metadata Grid (2 rows x 4 cols, Full 194mm width)
  const metaItems = [
    ['Production No', prodNo],
    ['Batch No / Short Code', `${batchNo} (${shortCode})`],
    ['Duration (Days)', `${summary.durationDaysLabel || '1 Day'}`],
    ['Factory Process Time', `${summary.totalProcessDurationText || '0h 0m'}`],
    ['Start -> End Date', `${summary.dateRangeText || DATE_DMY(batch?.startDate)}`],
    ['Formulation Base', safeText(batch?.baseName || batch?.base_name || batch?.templateName, 'Standard Base')],
    ['Production Line / Shift', `${safeText(batch?.machineLine || batch?.machine_line, 'Main Line')} (${safeText(batch?.shift, 'Morning')})`],
    ['QC / Crew', `${labTestRequired ? 'QC Lab Required' : 'Direct Stock'} | ${batch?.labourCount || batch?.labour_count || 1} Crew`]
  ];

  const metaCellW = CONTENT_W / 4; // 48.5mm
  const metaRowH = 9.2;
  metaItems.forEach((item, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const mx = MARGIN + col * metaCellW;
    const my = y + row * metaRowH;
    doc.setFillColor(...COLORS.rowAlt);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.2);
    doc.rect(mx, my, metaCellW, metaRowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...COLORS.slateMuted);
    doc.text(item[0].toUpperCase(), mx + 2.2, my + 3.4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.navy);
    const clipped = doc.splitTextToSize(safeText(item[1]), metaCellW - 4.4)[0] || '-';
    doc.text(clipped, mx + 2.2, my + 7.4);
  });
  y += metaRowH * 2 + 3.8;

  // Compute scoped completed days & RM/Yield stats upfront for KPI cards & charts
  const completedOnly = (Array.isArray(dayEntries) ? dayEntries : []).filter(
    d => d.status === 'COMPLETED' || d.status === 'Completed' || Boolean(d.pushedToSales) || Boolean(d.is_completed) || Boolean(d.isCompleted)
  );
  const activeDayPool = completedOnly.length > 0 ? completedOnly : (Array.isArray(dayEntries) ? dayEntries : []);
  const filteredDays = targetDayNo
    ? activeDayPool.filter(d => Number(d.dayNo) === Number(targetDayNo))
    : activeDayPool;

  const fmtMlLtr = (mlVal) => formatMlWithLtr(mlVal, 2, true);

  const preMixValMl = Number(summary.preEvapMixVolumeMl ?? summary.totalBeforeEvapMl ?? 0);
  const evapLossValMl = Number(summary.evaporationLossMl ?? 0);
  const evapPctVal = Number(summary.evaporationPct ?? 0);
  const postMixValMl = Number(summary.netPostEvapMixMl ?? 0);
  const preMixCostTotal = Number(summary.totalBasePreparedCost ?? summary.totalBaseConsumedCost ?? 0);
  const resolvedPreCostPerMl = Number(summary.preEvapCostPerMl || 0) > 0
    ? Number(summary.preEvapCostPerMl)
    : (preMixValMl > 0 ? preMixCostTotal / preMixValMl : 0);
  const resolvedPostCostPerMl = Number(summary.baseCostPerMl || 0) > 0
    ? Number(summary.baseCostPerMl)
    : ((postMixValMl || preMixValMl) > 0 ? preMixCostTotal / (postMixValMl || preMixValMl) : 0);
  const resolvedEvapLossValInr = Number(summary.evapLossValue || 0) > 0
    ? Number(summary.evapLossValue)
    : (preMixValMl > 0 && evapLossValMl > 0 ? round2(preMixCostTotal * (evapLossValMl / preMixValMl)) : 0);
  const taxSum = summary.baseTaxSummary || {};
  const taxCard3Line = taxSum.excludedLinesCount > 0
    ? ['GST Status:', `Partial (${taxSum.excludedLinesCount} Excl.)`]
    : Number(taxSum.baseTaxAmount || 0) > 0
      ? ['GST Included (Base):', INR_FMT(taxSum.baseTaxAmount)]
      : ['Tax Coverage:', 'PO / Master Tax-Incl.'];

  // Distinct Raw Material counts: Base, Added RM (Flavour/Mix), Packing Materials
  const baseRmSet = new Set();
  baseRmLines.forEach((b, idx) => {
    baseRmSet.add(b.rawMaterialId || b.rawMaterialCode || b.rawMaterialName || `base-${idx}`);
  });
  const addedRmSet = new Set();
  const packingRmSet = new Set();
  filteredDays.forEach((d) => {
    (d.outputs || []).forEach((out) => {
      (out.productRms || []).forEach((prm, pIdx) => {
        const key = prm.rawMaterialId || prm.rawMaterialCode || prm.rawMaterialName || `prm-${pIdx}`;
        if (prm.addToMix === false) packingRmSet.add(key);
        else addedRmSet.add(key);
      });
    });
  });
  const baseRmCount = summary.baseRmCount ?? baseRmSet.size;
  const addedRmCount = summary.addedRmCount ?? addedRmSet.size;
  const packingRmCount = summary.packingRmCount ?? packingRmSet.size;
  const totalUniqueRmUsed = baseRmCount + addedRmCount + packingRmCount;

  // Executive KPI Grid (3 columns x 2 rows = 6 rich cards, Full 194mm width)
  const kpiGap = 2.5;
  const kpiCardW = (CONTENT_W - kpiGap * 2) / 3; // ~63.0mm each
  const kpiCardH = 26.5;

  const prodUomLabel = safeText(summary.productUom, 'pcs');
  const dayYieldLines = filteredDays.map(d => ({
    label: `Day ${d.dayNo}`,
    val: `${formatIndian(d.totalOutputQty, 0)} ${prodUomLabel}`
  }));

  const card3Data = canViewCost
    ? {
        badge: 'CARD 3 • PRODUCTION COSTING',
        accentBar: COLORS.navy,
        bg: [241, 245, 249],
        titleColor: COLORS.navy,
        headline: INR_FMT(summary.totalCost),
        lines: [
          ['Base Mix Formulation:', INR_FMT(summary.totalBaseConsumedCost)],
          ['Added RMs & Packing:', INR_FMT(summary.totalAddedRmsCost)],
          [`Labour: ${INR_FMT(summary.directLabourCost)}`, `OH: ${INR_FMT(summary.overheadCost)}`],
          ['Electricity & Freezer (EB):', `${INR_FMT(summary.electricityCost)} | ${taxCard3Line[1]}`]
        ]
      }
    : {
        badge: 'CARD 3 • MIX & TARGET STATUS',
        accentBar: COLORS.indigo,
        bg: COLORS.indigoLight,
        titleColor: COLORS.indigo,
        headline: `${summary.yieldEfficiency}% Efficiency`,
        lines: [
          ['Target Planned:', `${formatIndian(summary.plannedOutput, 0)} ${prodUomLabel}`],
          ['Allocated Mix:', fmtMlLtr(summary.totalAllocatedMixMl)],
          ['Remaining Tank:', fmtMlLtr(summary.remainingMixBalanceMl)],
          ['Rejected Output:', `${formatIndian(summary.totalRejected, 0)} ${prodUomLabel}`]
        ]
      };

  const card4Data = canViewCost
    ? {
        badge: 'CARD 4 • YIELD & UNIT COST',
        accentBar: COLORS.emerald,
        bg: COLORS.emeraldLight,
        titleColor: COLORS.emerald,
        headline: `${INR_FMT(summary.costPerUnit)} / ${prodUomLabel}`,
        lines: [
          ['Target Planned:', `${formatIndian(summary.plannedOutput, 0)} ${prodUomLabel}`],
          ['Actual Good / Rej:', `${formatIndian(summary.actualGood, 0)} / ${formatIndian(summary.totalRejected, 0)}`],
          ['Yield Efficiency:', `${summary.yieldEfficiency}% (${summary.yieldEfficiency >= 100 ? 'Met' : 'Variance'})`],
          ['Allocated Pool:', fmtMlLtr(summary.totalAllocatedMixMl)]
        ]
      }
    : {
        badge: 'CARD 4 • PROCESS & QC STATUS',
        accentBar: COLORS.emerald,
        bg: COLORS.emeraldLight,
        titleColor: COLORS.emerald,
        headline: safeText(summary.statusText, 'ACTIVE'),
        lines: [
          ['QC Status:', labTestRequired ? 'QC Lab Hold' : 'Cleared / Grade A'],
          ['Process Duration:', safeText(summary.totalProcessDurationText, '0h 0m')],
          ['Production Line:', safeText(batch?.machineLine || batch?.machine_line, 'Main Line')],
          ['Shift / Crew:', `${safeText(batch?.shift, 'Morning')} • ${batch?.labourCount || batch?.labour_count || 1} Crew`]
        ]
      };

  const kpiCards6 = [
    {
      badge: 'CARD 1 • PRODUCTION DAYS',
      accentBar: COLORS.indigo,
      bg: COLORS.indigoLight,
      titleColor: COLORS.indigo,
      headline: `${filteredDays.length} Day${filteredDays.length !== 1 ? 's' : ''} Production`,
      lines: [
        ['Date Span:', safeText(summary.dateRangeText || DATE_DMY(batch?.startDate))],
        ['Factory Run Time:', safeText(summary.totalProcessDurationText, '0h 0m')],
        ['Day Batch Codes:', filteredDays.map(d => d.dayBatchCode).filter(Boolean).join(', ') || shortCode],
        ['Target Order:', `${formatIndian(summary.plannedOutput, 0)} ${prodUomLabel}`]
      ]
    },
    {
      badge: 'CARD 2 • MIX & EVAPORATION',
      accentBar: COLORS.amber,
      bg: COLORS.amberLight,
      titleColor: COLORS.amber,
      headline: `Evap Loss: ${evapPctVal}%`,
      lines: canViewCost
        ? [
            ['Pre-Mix (Before):', `${fmtMlLtr(preMixValMl)} (${INR_FMT(preMixCostTotal)})`],
            [`Evap (${evapPctVal}% Loss):`, `-${fmtMlLtr(evapLossValMl)} (${INR_FMT(resolvedEvapLossValInr)} abs)`],
            ['Post-Mix (After):', `${fmtMlLtr(postMixValMl)} (${INR_FMT(preMixCostTotal)})`],
            ['Rate Shift (Pre -> Post):', `${INR_FMT(resolvedPreCostPerMl, 4)} -> ${INR_FMT(resolvedPostCostPerMl, 4)}/ml`]
          ]
        : [
            ['Pre-Mix:', fmtMlLtr(preMixValMl)],
            [`Evap (${evapPctVal}%):`, `-${fmtMlLtr(evapLossValMl)}`],
            ['Post-Mix:', fmtMlLtr(postMixValMl)],
            ['Merge Stage:', safeText(summary.mergeStageName, 'After heating')]
          ]
    },
    card3Data,
    card4Data,
    {
      badge: 'CARD 5 • RAW MATERIALS USED',
      accentBar: [147, 51, 234],
      bg: [245, 243, 255],
      titleColor: [126, 34, 206],
      headline: `${totalUniqueRmUsed} Total RMs Used`,
      lines: [
        ['Base Raw Materials:', `${baseRmCount} Material(s)`],
        ['Raw Material Added:', `${addedRmCount} Material(s)`],
        ['Packing Materials:', `${packingRmCount} Material(s)`],
        ['Formulation:', safeText(batch?.baseName || batch?.base_name || batch?.templateName, 'Standard Base')]
      ]
    },
    {
      badge: 'CARD 6 • END PRODUCTION YIELD',
      accentBar: COLORS.emerald,
      bg: COLORS.emeraldLight,
      titleColor: COLORS.emerald,
      headline: `${formatIndian(summary.actualGood, 0)} ${prodUomLabel} Good`,
      lines: [
        ['Rejected / Scrap:', `${formatIndian(summary.totalRejected, 0)} ${prodUomLabel} (${summary.yieldEfficiency}%)`],
        ...(dayYieldLines.slice(0, 3).map(dl => [`${dl.label} Yield:`, dl.val])),
        ...(dayYieldLines.length > 3 ? [['More Days:', dayYieldLines.slice(3).map(d => `${d.label}: ${d.val}`).join(' | ')]] : [])
      ]
    }
  ];

  kpiCards6.forEach((card, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const kx = MARGIN + col * (kpiCardW + kpiGap);
    const ky = y + row * (kpiCardH + 2.5);

    doc.setFillColor(...card.bg);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(kx, ky, kpiCardW, kpiCardH, 1.4, 1.4, 'FD');

    // Top color accent strip
    doc.setFillColor(...card.accentBar);
    doc.rect(kx + 0.3, ky + 0.3, kpiCardW - 0.6, 1.3, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.7);
    doc.setTextColor(...COLORS.slateMuted);
    doc.text(card.badge, kx + 2.4, ky + 4.4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.0);
    doc.setTextColor(...card.titleColor);
    const headClip = doc.splitTextToSize(safeText(card.headline), kpiCardW - 4.8)[0] || '';
    doc.text(headClip, kx + 2.4, ky + 8.6);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.15);
    doc.line(kx + 2.2, ky + 10.1, kx + kpiCardW - 2.2, ky + 10.1);

    card.lines.slice(0, 4).forEach((ln, li) => {
      const ly = ky + 13.5 + li * 3.4;
      const leftStr = safeText(ln[0], '');
      const rightStr = safeText(ln[1], '');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.9);
      doc.setTextColor(...COLORS.slateMid);
      doc.text(doc.splitTextToSize(leftStr, kpiCardW * 0.56)[0] || '', kx + 2.4, ly);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.0);
      doc.setTextColor(...COLORS.navy);
      const maxRightW = kpiCardW * 0.54;
      const rightClipped = doc.splitTextToSize(rightStr, maxRightW)[0] || '';
      doc.text(rightClipped, kx + kpiCardW - 2.4, ly, { align: 'right' });
    });
  });

  y += kpiCardH * 2 + 5.8;

  // Evaporation & Mix Pool Balance Bar (Full 194mm width)
  ensureSpace(13);
  doc.setFillColor(...COLORS.amberLight);
  doc.setDrawColor(...COLORS.amberBorder);
  doc.roundedRect(MARGIN, y, CONTENT_W, 10.5, 1.4, 1.4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.setTextColor(...COLORS.amber);
  doc.text(`THERMAL EVAPORATION & MIX POOL BALANCE (Stage: ${safeText(summary.mergeStageName)})`, MARGIN + 3, y + 4.0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...COLORS.slateDark);
  const mixSummaryText = `Pre-Evap: ${fmtMlLtr(preMixValMl)}  |  Evap Loss (${evapPctVal}%): -${fmtMlLtr(evapLossValMl)}  |  Post-Evap: ${fmtMlLtr(postMixValMl)}  |  Alloc: ${formatMlWithLtr(summary.totalAllocatedMixMl, 0)}  |  Bal: ${formatMlWithLtr(summary.remainingMixBalanceMl, 0)}`;
  const clippedMixLine = doc.splitTextToSize(mixSummaryText, CONTENT_W - 6)[0] || mixSummaryText;
  doc.text(clippedMixLine, MARGIN + 3, y + 8.3);
  y += 13.8;

  // ── SECTION 1: BASE RAW MATERIAL CONSUMPTION ──
  const baseFormulationStats = computeMilkRawFormulationMap(baseRmLines, {
    getQty: (l) => Number(l.takenQty || 0),
    getUom: (l) => formatCleanUom(l.uom, 'kg', l)
  });

  const baseSubtitle = baseFormulationStats.hasMilkRaw
    ? `${baseRmLines.length} Base Materials Used | Milk Raw = 100% Basis (${formatIndian(baseFormulationStats.milkRawBaseQty, 2)} kg/L) | Total: ${safeText(baseFormulationStats.totalFormatted, '-')}`
    : `${baseRmLines.length} Base Materials Used`;

  drawSectionHeading('1', 'Base Raw Material Consumption & Inventory Lot Traceability', baseSubtitle);

  // Section 1 Columns calibrated for exact 194mm width
  const baseCols = canViewCost
    ? [
        { key: 'code', label: 'Code', width: 15 },
        { key: 'name', label: 'Raw Material Name', width: 35, bold: true },
        { key: 'batchNo', label: 'RM Batch / Lot No', width: 28, color: COLORS.indigo, bold: true },
        { key: 'qty', label: 'Consumed Qty', width: 21, align: 'right', bold: true },
        { key: 'formPct', label: 'Formulation %', width: 19, align: 'right', color: COLORS.indigo, bold: true },
        { key: 'expiry', label: 'Expiry Date', width: 16, align: 'center' },
        { key: 'rate', label: 'Unit Rate', width: 16, align: 'right' },
        { key: 'cost', label: 'Total Cost', width: 21, align: 'right', color: COLORS.emerald, bold: true },
        { key: 'evap', label: 'Liquid / Evap', width: 23, align: 'right' }
      ]
    : [
        { key: 'code', label: 'Code', width: 18 },
        { key: 'name', label: 'Raw Material Name', width: 47, bold: true },
        { key: 'batchNo', label: 'RM Batch / Lot No', width: 39, color: COLORS.indigo, bold: true },
        { key: 'qty', label: 'Consumed Qty', width: 25, align: 'right', bold: true },
        { key: 'formPct', label: 'Formulation %', width: 21, align: 'right', color: COLORS.indigo, bold: true },
        { key: 'expiry', label: 'Expiry Date', width: 19, align: 'center' },
        { key: 'evap', label: 'Liquid / Evap', width: 25, align: 'right' }
      ];

  const basePdfRows = [];
  baseRmLines.forEach((line, bIdx) => {
    const lots = Array.isArray(line.lots) && line.lots.length > 0 ? line.lots : null;
    const uomClean = formatCleanUom(line.uom, 'kg', line);
    const rowFormInfo = baseFormulationStats.rowResults[bIdx] || { formatted: '-' };
    if (lots && lots.length > 1) {
      lots.forEach((lot, lIdx) => {
        const lotUomClean = formatCleanUom(lot.uom || uomClean, 'kg', line);
        const lotPctText = formatFormulationPct(
          calcRowFormulationPct(lot.allocatedQty, lotUomClean, baseFormulationStats.milkRawBaseQty),
          3,
          '-'
        );
        basePdfRows.push({
          code: lIdx === 0 ? safeText(line.rawMaterialCode, 'RM') : '  L Lot',
          name: lIdx === 0 ? safeText(line.rawMaterialName) : `Lot ${lIdx + 1} for ${safeText(line.rawMaterialName)}`,
          batchNo: safeText(lot.lotNumber, 'BATCH-DIRECT'),
          qty: formatQtyWithLtr(lot.allocatedQty, lotUomClean, 2),
          formPct: safeText(lotPctText, '-'),
          expiry: DATE_DMY(resolveExpiryDate(lot) || resolveExpiryDate(line), 'N/A'),
          rate: INR_FMT(lot.unitRate ?? line.unitRate),
          cost: INR_FMT(lot.totalCost ?? round2(Number(lot.allocatedQty || 0) * Number(lot.unitRate ?? line.unitRate ?? 0))),
          evap: lIdx === 0 ? formatMlWithLtr(line.liquidVolumeMl, 0) : '-'
        });
      });
    } else {
      const singleLot = lots?.[0];
      basePdfRows.push({
        code: safeText(line.rawMaterialCode, 'RM'),
        name: safeText(line.rawMaterialName),
        batchNo: safeText(singleLot?.lotNumber || line.lotBatchNo, 'BATCH-DIRECT'),
        qty: formatQtyWithLtr(line.takenQty, uomClean, 2),
        formPct: safeText(rowFormInfo.formatted, '-'),
        expiry: DATE_DMY(resolveExpiryDate(singleLot) || resolveExpiryDate(line), 'N/A'),
        rate: INR_FMT(line.unitRate),
        cost: INR_FMT(line.totalCost),
        evap: line.evaporates ? `${formatMlWithLtr(line.liquidVolumeMl, 0)} (Evap)` : formatMlWithLtr(line.liquidVolumeMl, 0)
      });
    }
  });

  if (basePdfRows.length === 0) {
    basePdfRows.push({
      code: '-',
      name: 'No base raw material consumption recorded',
      batchNo: '-',
      qty: '0',
      formPct: '-',
      expiry: '-',
      rate: '-',
      cost: 'Rs. 0.00',
      evap: '0 ml'
    });
  }

  const totalBaseQty = round2(baseRmLines.reduce((s, l) => s + Number(l.takenQty || 0), 0));
  const baseUomMap = {};
  baseRmLines.forEach(l => {
    const u = formatCleanUom(l.uom, 'kg', l);
    baseUomMap[u] = (baseUomMap[u] || 0) + Number(l.takenQty || 0);
  });
  const baseUomEntries = Object.entries(baseUomMap);
  const baseQtyPdf = baseUomEntries.length === 1
    ? formatQtyWithLtr(totalBaseQty, baseUomEntries[0][0], 2)
    : `${formatIndian(totalBaseQty)}`;

  const totalBasePrepared = Number(summary.totalBasePreparedCost || 0) > 0
    ? Number(summary.totalBasePreparedCost)
    : round2(baseRmLines.reduce((s, l) => s + Number(l.totalCost || 0), 0));

  const baseFooter = canViewCost
    ? {
        code: 'TOTAL',
        name: `${baseRmLines.length} Base Materials`,
        batchNo: '',
        qty: baseQtyPdf,
        formPct: safeText(baseFormulationStats.totalFormatted, '-'),
        expiry: '',
        rate: 'Total Base:',
        cost: INR_FMT(totalBasePrepared),
        evap: formatMlWithLtr(summary.totalBaseLiquidVolumeMl, 0)
      }
    : {
        code: 'TOTAL',
        name: `${baseRmLines.length} Base Materials`,
        batchNo: '',
        qty: baseQtyPdf,
        formPct: safeText(baseFormulationStats.totalFormatted, '-'),
        expiry: '',
        evap: formatMlWithLtr(summary.totalBaseLiquidVolumeMl, 0)
      };

  drawTable(baseCols, basePdfRows, baseFooter, {
    fontSize: 6.9,
    tableName: 'Section 1: Base Raw Material Consumption & Traceability'
  });

  // Base mix allocation audit note strip below Section 1 table
  const netMixMl = Number(summary.netPostEvapMixMl || 0);
  const preMixMl = Number(
    summary.preEvapMixVolumeMl ||
    summary.totalBeforeEvapMl ||
    (netMixMl > 0 && Number(summary.evaporationLossMl || 0) > 0 ? (netMixMl + Number(summary.evaporationLossMl)) : 0) ||
    (netMixMl > 0 && Number(summary.evaporationPct || 0) > 0 && Number(summary.evaporationPct || 0) < 100 ? round2(netMixMl / (1 - Number(summary.evaporationPct) / 100)) : 0) ||
    summary.totalBaseLiquidVolumeMl ||
    netMixMl ||
    0
  );
  const effectivePdfPoolMl = netMixMl > 0 ? netMixMl : preMixMl;
  const baseRatePerMl = Number(summary.baseCostPerMl || 0) > 0
    ? Number(summary.baseCostPerMl)
    : (effectivePdfPoolMl > 0 ? totalBasePrepared / effectivePdfPoolMl : 0);
  const allocMixMl = Number(summary.totalAllocatedMixMl || 0);
  const allocBaseCost = Number(summary.totalBaseConsumedCost || 0) > 0
    ? Number(summary.totalBaseConsumedCost)
    : (effectivePdfPoolMl > 0 && Math.abs(allocMixMl - effectivePdfPoolMl) <= 1.0 ? totalBasePrepared : round2(allocMixMl * baseRatePerMl));
  const unallocMixMl = Math.max(0, round2(netMixMl - allocMixMl));
  const unallocCost = Math.max(0, round2(totalBasePrepared - allocBaseCost));

  const baseMixExpiry = (() => {
    const dates = [];
    baseRmLines.forEach(l => {
      const exp = resolveExpiryDate(l);
      if (exp) {
        const d = new Date(exp);
        if (!isNaN(d.getTime())) dates.push(d);
      }
      (l.lots || []).forEach(lot => {
        const lExp = resolveExpiryDate(lot);
        if (lExp) {
          const d = new Date(lExp);
          if (!isNaN(d.getTime())) dates.push(d);
        }
      });
    });
    if (dates.length === 0) return null;
    dates.sort((a, b) => a.getTime() - b.getTime());
    return dates[0];
  })();

  if (netMixMl > 0) {
    const cardH = 15.5;
    ensureSpace(cardH + 3);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(...COLORS.indigo);
    doc.setLineWidth(0.25);
    doc.roundedRect(MARGIN, y, CONTENT_W, cardH, 1.2, 1.2, 'FD');

    doc.setFillColor(...COLORS.indigoLight);
    doc.rect(MARGIN + 0.25, y + 0.25, CONTENT_W - 0.5, 4.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...COLORS.indigo);
    doc.text('BASE MIX ALLOCATION AUDIT & MULTI-DAY TANK ECONOMICS', MARGIN + 2.5, y + 3.2);

    if (canViewCost && baseRatePerMl > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.0);
      doc.setTextColor(...COLORS.slateDark);
      doc.text(`Post-Evap Rate: ${INR_FMT(baseRatePerMl, 4)}/ml (Pre: ${INR_FMT(resolvedPreCostPerMl, 4)}/ml)`, MARGIN + CONTENT_W - 2.5, y + 3.2, { align: 'right' });
    }

    doc.setDrawColor(224, 231, 255);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, y + 4.7, MARGIN + CONTENT_W, y + 4.7);

    const colSpacing = 1.2;
    const colW = (CONTENT_W - 2 - (colSpacing * 2)) / 3;
    const boxY = y + 5.5;
    const boxH = 9;

    // Col 1: Base Mix Prepared (Tank)
    let bx = MARGIN + 1;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(bx, boxY, colW, boxH, 0.8, 0.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(...COLORS.slateMuted);
    doc.text('1. BASE MIX PREPARED (TANK)', bx + 2, boxY + 2.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.navy);
    doc.text(formatMlWithLtr(netMixMl, 0), bx + 2, boxY + 5.5);
    if (canViewCost) {
      doc.setFontSize(5.8);
      doc.setTextColor(...COLORS.emerald);
      doc.text(`${INR_FMT(totalBasePrepared)} total value`, bx + 2, boxY + 8);
    }

    // Col 2: Allocated Mix Consumed
    bx = MARGIN + 1 + colW + colSpacing;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(bx, boxY, colW, boxH, 0.8, 0.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(...COLORS.indigo);
    const allocPct = netMixMl > 0 ? round2((allocMixMl / netMixMl) * 100) : 0;
    doc.text('2. ALLOCATED MIX CONSUMED', bx + 2, boxY + 2.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.indigo);
    doc.text(formatMlWithLtr(allocMixMl, 0), bx + 2, boxY + 5.5);
    if (canViewCost) {
      doc.setFontSize(5.8);
      doc.setTextColor(109, 40, 217);
      doc.text(`${INR_FMT(allocBaseCost)} (${allocPct}% of tank)`, bx + 2, boxY + 8);
    }

    // Col 3: Unallocated Tank Balance
    bx = MARGIN + 1 + (colW + colSpacing) * 2;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(bx, boxY, colW, boxH, 0.8, 0.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(180, 83, 9);
    doc.text('3. UNALLOCATED TANK BALANCE', bx + 2, boxY + 2.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(146, 64, 14);
    doc.text(formatMlWithLtr(unallocMixMl, 0), bx + 2, boxY + 5.5);
    if (canViewCost) {
      doc.setFontSize(5.8);
      doc.setTextColor(...COLORS.slateDark);
      doc.text(`${INR_FMT(unallocCost)} reserve in tank`, bx + 2, boxY + 8);
    }

    y += cardH + 3.0;
  }

  // ── SECTION 2: GROUPED UNIQUE RAW MATERIAL CONSUMPTION & LOT TRACEABILITY LEDGER ──
  const activeEntireRmLines = (Array.isArray(entireProductionRmLines) ? entireProductionRmLines : []).filter((r) => {
    if (r.sourceType === 'BASE') return false;
    if (/base formulation|tank mix/i.test(String(r.usedFor || r.sourceCategory || ''))) return false;
    if (targetDayNo && Number(r.dayNo) !== Number(targetDayNo)) return false;
    return true;
  });

  const pdfGroupedLedger = (Array.isArray(groupedRmLedger) && groupedRmLedger.length > 0 && !targetDayNo)
    ? groupedRmLedger
    : sortGroupedRmLedger(
        buildGroupedUniqueRmLedger(activeEntireRmLines),
        rmLedgerSortBy || 'rmCode',
        rmLedgerSortDir || 'asc'
      );

  const flatGroupedUsageRows = pdfGroupedLedger.flatMap((g) => g.rows || []);
  const scopedSection2Rows = flatGroupedUsageRows.length > 0 ? flatGroupedUsageRows : activeEntireRmLines;

  drawSectionHeading(
    '2',
    'Entire Raw Material Consumption & Lot Traceability — Grouped Unique RM Ledger',
    `${pdfGroupedLedger.length} Unique Material(s) • ${scopedSection2Rows.length} Lot / Product Usage Entries Across Completed Days`
  );

  if (pdfGroupedLedger.length > 0) {
    // Section 2 Columns calibrated for exact 194mm width matching Clean Sheet UI grouped hierarchy
    const entireCols = canViewCost
      ? [
          { key: 'rmCodeDay', label: 'RM Code / Day', width: 28, bold: true },
          { key: 'rmNameLot', label: 'Raw Material / RM Lot No', width: 38 },
          { key: 'usedFor', label: 'Used For / Product (Code • Cat)', width: 38 },
          { key: 'qty', label: 'Consumed Qty', width: 20, align: 'right', bold: true },
          { key: 'expiry', label: 'Lot Expiry', width: 16, align: 'center' },
          { key: 'materialType', label: 'Material Type', width: 20, align: 'center' },
          { key: 'rate', label: 'Unit Rate', width: 16, align: 'right' },
          { key: 'total', label: 'Total Cost', width: 18, align: 'right', bold: true }
        ]
      : [
          { key: 'rmCodeDay', label: 'RM Code / Day', width: 34, bold: true },
          { key: 'rmNameLot', label: 'Raw Material / RM Lot No', width: 48 },
          { key: 'usedFor', label: 'Used For / Product (Code • Cat)', width: 46 },
          { key: 'qty', label: 'Consumed Qty', width: 24, align: 'right', bold: true },
          { key: 'expiry', label: 'Lot Expiry', width: 18, align: 'center' },
          { key: 'materialType', label: 'Material Type', width: 24, align: 'center' }
        ];

    const formatPdfExpiry = (expVal) => {
      if (!expVal) return '-';
      const dmy = DATE_DMY(expVal, '-');
      const dt = new Date(expVal);
      if (isNaN(dt.getTime())) return dmy;
      return dt.getTime() < Date.now() ? `${dmy} (Exp)` : dmy;
    };

    const rawPdfGroupedRows = buildGroupedRmPdfTableRows(pdfGroupedLedger, {
      canViewCost,
      formatQty: (q, u) => formatQtyWithLtr(q, u, 2),
      formatDate: (d) => DATE_DMY(d, '-'),
      formatExpiry: formatPdfExpiry,
      formatIndian: (v, dec = 2) => formatIndian(v, dec),
      safeText,
    });

    const entirePdfRows = rawPdfGroupedRows.map((row) => ({
      ...row,
      rmCodeDay: safeText(row.rmCodeDay, '-'),
      rmNameLot: safeText(row.rmNameLot, '-'),
      usedFor: safeText(row.usedFor, '-'),
      qty: safeText(row.qty, '0'),
      expiry: safeText(row.expiry, '-'),
      materialType: safeText(row.materialType, 'Raw Material'),
      rate: safeText(row.rate, '-'),
      total: safeText(row.total, '-'),
      _styles: row._isGroupHeader
        ? {
            rmCodeDay: { color: COLORS.indigo, bold: true },
            rmNameLot: { color: COLORS.navy, bold: true },
            total: { color: COLORS.emerald, bold: true },
          }
        : {
            rmNameLot: { color: COLORS.indigo, bold: true },
            total: { color: COLORS.emerald, bold: true },
          }
    }));

    const totalEntireCost = round2(scopedSection2Rows.reduce((s, r) => s + Number(r.totalCost || 0), 0));
    const totalEntireQty = round2(scopedSection2Rows.reduce((s, r) => s + Number(r.consumedQty || 0), 0));

    const entireFooter = canViewCost
      ? {
          rmCodeDay: 'TOTAL',
          rmNameLot: `${pdfGroupedLedger.length} Unique Materials • ${scopedSection2Rows.length} Usages`,
          usedFor: 'Grand Total Product-Specific & Packaging Materials',
          qty: `${formatIndian(totalEntireQty)}`,
          expiry: '',
          materialType: '',
          rate: 'Grand Total:',
          total: INR_FMT(totalEntireCost)
        }
      : {
          rmCodeDay: 'TOTAL',
          rmNameLot: `${pdfGroupedLedger.length} Unique Materials • ${scopedSection2Rows.length} Usages`,
          usedFor: 'Grand Total Product-Specific & Packaging Materials',
          qty: `${formatIndian(totalEntireQty)}`,
          expiry: '',
          materialType: ''
        };

    drawTable(entireCols, entirePdfRows, entireFooter, {
      fontSize: 6.5,
      tableName: 'Section 2: Grouped Unique Raw Material Consumption & Lot Traceability Ledger'
    });
  } else {
    ensureSpace(10);
    doc.setFillColor(...COLORS.rowAlt);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(MARGIN, y, CONTENT_W, 8, 1, 1, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7.2);
    doc.setTextColor(...COLORS.slateMuted);
    doc.text('No additional flavours, additives, or packaging materials recorded beyond Base Mix (Section 1).', MARGIN + 3, y + 5.1);
    y += 11;
  }

  // ── SECTION 3: DATE-WISE / DAY-WISE PRODUCT PRODUCTION & PER-PRODUCT RM CONSUMPTION ──
  drawSectionHeading(
    '3',
    mode === 'datewise' || targetDayNo
      ? 'Date-Wise Product Production, Raw Material Lots & Yield Ledger'
      : 'Day-Wise Production Breakdown & Per-Product RM Traceability',
    `${filteredDays.length} Production Date${filteredDays.length !== 1 ? 's' : ''} Recorded`,
    50
  );

  const extractStaffNameOnly = (val) => {
    if (!val) return '';
    if (typeof val === 'object') {
      const name = val.name || val.fullName || val.userName || val.username || '';
      return extractStaffNameOnly(name);
    }
    return String(val)
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const formatDayUsersText = (dayObj) => {
    const users = Array.isArray(dayObj?.assignedUsers) ? dayObj.assignedUsers : [];
    if (users.length > 0) {
      const names = users.map(u => extractStaffNameOnly(u)).filter(Boolean);
      if (names.length > 0) return names.join(', ');
    }
    const fallbackRaw = dayObj?.completedBy || dayObj?.startedBy || batch?.startedBy || batch?.started_by || 'Floor Operator';
    const cleanedFallback = String(fallbackRaw)
      .split(',')
      .map(s => extractStaffNameOnly(s))
      .filter(Boolean)
      .join(', ');
    return safeText(cleanedFallback || fallbackRaw, 'Floor Operator');
  };

  filteredDays.forEach((dayObj) => {
    const outputs = Array.isArray(dayObj.outputs) ? dayObj.outputs : [];

    const dayHeaderH = 20.5;
    // Reserve Day Header + Table Header + first row (~38mm) so multi-product Day tables flow without blank page gaps
    const minDayStartH = dayHeaderH + (outputs.length > 0 ? 18 : 10);
    ensureSpace(minDayStartH);

    // Day Header Strip (Full 194mm width)
    doc.setFillColor(...COLORS.indigoLight);
    doc.setDrawColor(...COLORS.indigo);
    doc.setLineWidth(0.35);
    doc.roundedRect(MARGIN, y, CONTENT_W, 18.8, 1.2, 1.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...COLORS.indigo);
    doc.text(
      `DAY ${dayObj.dayNo}  |  PRODUCTION DATE: ${DATE_DMY(dayObj.productionDate)}  |  DAY BATCH NO: ${safeText(dayObj.dayBatchCode)}`,
      MARGIN + 3,
      y + 4.2
    );

    doc.setFontSize(7.1);
    doc.setTextColor(...COLORS.emerald);
    doc.text(safeText(dayObj.statusLabel, 'COMPLETED'), PAGE_W - MARGIN - 3, y + 4.2, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(...COLORS.navy);
    const staffClipped = doc.splitTextToSize(`ASSIGNED STAFF: ${formatDayUsersText(dayObj)}`, CONTENT_W - 6)[0] || '';
    doc.text(staffClipped, MARGIN + 3, y + 8.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...COLORS.slateDark);
    const dayMixLine = `Mix Flow: Open ${formatMlWithLtr(dayObj.openingMixMl, 0)}  ->  Used ${formatMlWithLtr(dayObj.allocatedMixMl, 0)}  ->  Rem ${formatMlWithLtr(dayObj.remainingMixMl, 0)}`;
    doc.text(doc.splitTextToSize(dayMixLine, CONTENT_W - 6)[0] || dayMixLine, MARGIN + 3, y + 12.8);

    const dayOutMetaLine = canViewCost
      ? `Output: ${formatIndian(dayObj.totalOutputQty, 0)} (Rejects: ${formatIndian(dayObj.totalRejectedQty, 0)})  |  EB: ${INR_FMT(dayObj.ebTotalCost)}  |  Labour: ${INR_FMT(dayObj.labourTotalCost)}  |  OH: ${INR_FMT(dayObj.overheadAmt)}`
      : `Good Output: ${formatIndian(dayObj.totalOutputQty, 0)}  |  Rejects: ${formatIndian(dayObj.totalRejectedQty, 0)}`;
    doc.setFont('helvetica', 'bold');
    doc.text(doc.splitTextToSize(dayOutMetaLine, CONTENT_W - 6)[0] || dayOutMetaLine, MARGIN + 3, y + 16.6);
    y += 20.6;

    // 2A. Products Produced on this Date (194mm total width)
    const prodCols = canViewCost
      ? [
          { key: 'seq', label: '#', width: 8, align: 'center', bold: true },
          { key: 'product', label: 'Product / Batch & Serial No', width: 48, bold: true },
          { key: 'spec', label: 'Mould / Spec', width: 25 },
          { key: 'mix', label: 'Mix Used', width: 22, align: 'right' },
          { key: 'expected', label: 'Planned', width: 18, align: 'right' },
          { key: 'actual', label: 'Actual Good', width: 20, align: 'right', color: COLORS.emerald, bold: true },
          { key: 'reject', label: 'Reject', width: 13, align: 'right', color: COLORS.rose },
          { key: 'yieldPct', label: 'Yield %', width: 16, align: 'right', bold: true },
          { key: 'unitCost', label: 'Cost/Unit', width: 24, align: 'right', color: COLORS.indigo, bold: true }
        ]
      : [
          { key: 'seq', label: '#', width: 8, align: 'center', bold: true },
          { key: 'product', label: 'Product / Batch & Serial No', width: 64, bold: true },
          { key: 'spec', label: 'Mould / Spec', width: 32 },
          { key: 'mix', label: 'Mix Used', width: 26, align: 'right' },
          { key: 'expected', label: 'Planned', width: 20, align: 'right' },
          { key: 'actual', label: 'Actual Good', width: 22, align: 'right', color: COLORS.emerald, bold: true },
          { key: 'reject', label: 'Reject', width: 10, align: 'right', color: COLORS.rose },
          { key: 'yieldPct', label: 'Yield %', width: 12, align: 'right', bold: true }
        ];

    const prodRows = outputs.map((out, idx) => {
      const uom = safeText(out.uom, 'pcs');
      const specText = out.useMould !== false && out.mouldCode
        ? `${out.mouldCode} (${out.trays || 0}T x ${out.cavities || 1}C)`
        : `Bulk (${safeText(out.bulkUom, uom)})`;
      const batchSerialLine = [
        out.productBatchNo ? `B: ${out.productBatchNo}` : '',
        out.productSerialNo ? `S: ${out.productSerialNo}` : ''
      ].filter(Boolean).join(' | ');
      const pStages = (productStagesMap && (productStagesMap[out.productId] || productStagesMap[out.id])) || out.timelineStages || out.stages || [];
      const stagesLine = Array.isArray(pStages) && pStages.length > 0
        ? `Stages: ${pStages.map((s, si) => `${si + 1}.${safeText(s.name)}`).join(' -> ')}`
        : '';
      const outMetaTag = safeText(formatProductCodeCategoryLabel(out), '');
      const outHeading = outMetaTag ? `${safeText(out.productName)} [${outMetaTag}]` : safeText(out.productName);
      const productCell = [outHeading, batchSerialLine, stagesLine].filter(Boolean).join('\n');

      const outMixMl = Number(out.allocatedBaseMl || 0);
      const outBaseCost = round2(outMixMl * baseRatePerMl);
      const mixCell = canViewCost && outBaseCost > 0
        ? `${formatMlWithLtr(outMixMl, 0)}\n(${INR_FMT(outBaseCost)})`
        : formatMlWithLtr(outMixMl, 0);

      return {
        seq: `#${out.seq || idx + 1}`,
        product: productCell,
        spec: specText,
        mix: mixCell,
        expected: formatQtyWithLtr(out.theoreticalQty, uom, 0),
        actual: formatQtyWithLtr(out.actualYield, uom, 0),
        reject: `${formatIndian(out.rejectOutput, 0)}`,
        yieldPct: `${out.yieldPct}%`,
        unitCost: `${INR_FMT(out.unitCost)}\n(Tot ${INR_FMT(out.totalCost)})`
      };
    });

    const totMix = dayObj.allocatedMixMl || outputs.reduce((s, o) => s + Number(o.allocatedBaseMl || 0), 0);
    const totDayBaseCost = round2(totMix * baseRatePerMl);
    const totPlanned = dayObj.totalExpectedQty || outputs.reduce((s, o) => s + Number(o.theoreticalQty || 0), 0);
    const totActual = dayObj.totalOutputQty || outputs.reduce((s, o) => s + Number(o.actualYield || 0), 0);
    const totReject = dayObj.totalRejectedQty || outputs.reduce((s, o) => s + Number(o.rejectOutput || 0), 0);
    const totCost = outputs.reduce((s, o) => s + Number(o.totalCost || 0), 0);
    const avgYield = totPlanned > 0
      ? round2((totActual / totPlanned) * 100)
      : (outputs.length > 0 ? round2(outputs.reduce((s, o) => s + Number(o.yieldPct || 0), 0) / outputs.length) : 100);

    const prodFooter = canViewCost
      ? {
          seq: 'TOTAL',
          product: `Day ${dayObj.dayNo} Output Total`,
          spec: '',
          mix: `${formatMlWithLtr(totMix, 0)}\n(${INR_FMT(totDayBaseCost)})`,
          expected: `${formatIndian(totPlanned, 0)}`,
          actual: `${formatIndian(totActual, 0)}`,
          reject: `${formatIndian(totReject, 0)}`,
          yieldPct: `${avgYield}%`,
          unitCost: INR_FMT(totCost)
        }
      : {
          seq: 'TOTAL',
          product: `Day ${dayObj.dayNo} Output Total`,
          spec: '',
          mix: formatMlWithLtr(totMix, 0),
          expected: `${formatIndian(totPlanned, 0)}`,
          actual: `${formatIndian(totActual, 0)}`,
          reject: `${formatIndian(totReject, 0)}`,
          yieldPct: `${avgYield}%`
        };

    if (prodRows.length > 0) {
      drawTable(prodCols, prodRows, prodFooter, {
        fontSize: 6.8,
        headerBg: COLORS.slateDark,
        preventBreak: outputs.length <= 6,
        tableName: `Day ${dayObj.dayNo}: Finished Goods Allocation & Output Summary`
      });
    } else {
      ensureSpace(8);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.2);
      doc.setTextColor(...COLORS.slateMuted);
      doc.text('No product allocations completed for this day yet.', MARGIN + 2, y + 3);
      y += 6;
    }

    // 2B. Dedicated Unified Per-Product Raw Material Consumption & Traceability Tables
    outputs.forEach((out, oIdx) => {
      const theme = PRODUCT_THEME_COLORS[oIdx % PRODUCT_THEME_COLORS.length];
      const outMixMl = Number(out.allocatedBaseMl || 0);
      const outBaseCost = round2(outMixMl * baseRatePerMl);
      const uom = safeText(out.uom, 'pcs');

      const pRmCols = canViewCost
        ? [
            { key: 'code', label: 'RM Code', width: 18 },
            { key: 'rmName', label: 'Raw Material / Packaging Name', width: 48, bold: true },
            { key: 'lotNo', label: 'RM Batch / Lot No', width: 34, color: theme.headerBg, bold: true },
            { key: 'qty', label: 'Consumed Qty', width: 22, align: 'right', bold: true },
            { key: 'expiry', label: 'Expiry Date', width: 22, align: 'center' },
            { key: 'rate', label: 'Unit Rate', width: 24, align: 'right' },
            { key: 'cost', label: 'Total Cost', width: 26, align: 'right', color: theme.headerBg, bold: true }
          ]
        : [
            { key: 'code', label: 'RM Code', width: 24 },
            { key: 'rmName', label: 'Raw Material / Packaging Name', width: 68, bold: true },
            { key: 'lotNo', label: 'RM Batch / Lot No', width: 46, color: theme.headerBg, bold: true },
            { key: 'qty', label: 'Consumed Qty', width: 28, align: 'right', bold: true },
            { key: 'expiry', label: 'Expiry Date', width: 28, align: 'center' }
          ];

      const pRmRows = [];

      // 1. Allocated Base Mix Line
      pRmRows.push({
        code: 'BASE-MIX',
        rmName: 'Base Mix Formulation (Allocated Share)',
        lotNo: safeText(dayObj.dayBatchCode || shortCode, 'BASE-MIX'),
        qty: formatMlWithLtr(outMixMl, 0),
        expiry: DATE_DMY(baseMixExpiry, 'N/A'),
        rate: `${INR_FMT(baseRatePerMl, 4)}/ml`,
        cost: INR_FMT(outBaseCost),
        _styles: {
          code: { bold: true, color: theme.headerBg },
          rmName: { bold: true, color: theme.headerBg },
          cost: { bold: true, color: theme.headerBg }
        }
      });

      // 2. Product-Specific Added RMs & Packaging
      const prms = Array.isArray(out.productRms) ? out.productRms : [];
      let pAddedCost = 0;
      prms.forEach((prm, pIdx) => {
        const lots = Array.isArray(prm.allocatedBatches) && prm.allocatedBatches.length > 0 ? prm.allocatedBatches : null;
        const pUom = safeText(prm.uom, 'pcs');
        const rate = Number(prm.unitRate ?? prm.rate ?? 0);
        if (lots && lots.length > 0) {
          lots.forEach((lot) => {
            const qtyVal = Number(lot.allocatedQty ?? prm.takenQty ?? prm.qty ?? 0);
            const rCost = round2(qtyVal * Number(lot.unitRate ?? rate));
            pAddedCost += rCost;
            pRmRows.push({
              code: safeText(prm.rawMaterialCode || prm.rmCode, `RM-${pIdx + 1}`),
              rmName: safeText(prm.rawMaterialName || prm.rmName),
              lotNo: safeText(lot.lotNumber || lot.internalBatchNo || prm.lotBatchNo, 'BATCH-DIRECT'),
              qty: formatQtyWithLtr(qtyVal, formatCleanUom(lot.uom || pUom, 'pcs', prm), 2),
              expiry: DATE_DMY(resolveExpiryDate(lot) || resolveExpiryDate(prm), 'N/A'),
              rate: INR_FMT(lot.unitRate ?? rate),
              cost: INR_FMT(rCost)
            });
          });
        } else {
          const qtyVal = Number(prm.takenQty ?? prm.qty ?? 0);
          const rCost = Number(prm.totalCost) > 0 ? Number(prm.totalCost) : round2(qtyVal * rate);
          pAddedCost += rCost;
          pRmRows.push({
            code: safeText(prm.rawMaterialCode || prm.rmCode, `RM-${pIdx + 1}`),
            rmName: safeText(prm.rawMaterialName || prm.rmName),
            lotNo: safeText(prm.lotBatchNo, 'BATCH-DIRECT'),
            qty: formatQtyWithLtr(qtyVal, pUom, 2),
            expiry: DATE_DMY(resolveExpiryDate(prm), 'N/A'),
            rate: INR_FMT(rate),
            cost: INR_FMT(rCost)
          });
        }
      });

      const totalProductMaterials = round2(outBaseCost + pAddedCost);
      const unitMatCost = out.actualYield > 0 ? round2(totalProductMaterials / out.actualYield) : 0;

      const pRmFooter = canViewCost
        ? {
            code: 'TOTAL',
            rmName: `Total Materials for ${safeText(out.productName)}`,
            lotNo: '',
            qty: `${pRmRows.length} Item(s)`,
            expiry: '',
            rate: `Unit: ${INR_FMT(unitMatCost)}/${uom}`,
            cost: INR_FMT(totalProductMaterials)
          }
        : {
            code: 'TOTAL',
            rmName: `Total Materials for ${safeText(out.productName)}`,
            lotNo: '',
            qty: `${pRmRows.length} Item(s)`,
            expiry: ''
          };

      const estimatedTableH = 6.8 + (pRmRows.length * 6.2) + 6.4 + 3;
      const totalProductBlockH = 11 + estimatedTableH;

      if (totalProductBlockH <= 85) {
        ensureSpace(totalProductBlockH);
      } else {
        ensureSpace(26);
      }

      // Product Colored Header Banner (Full 194mm width)
      doc.setFillColor(...theme.badgeBg);
      doc.setDrawColor(...theme.headerBg);
      doc.setLineWidth(0.35);
      doc.roundedRect(MARGIN, y, CONTENT_W, 8.8, 1.2, 1.2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...theme.headerBg);
      const outHeaderMeta = safeText(formatProductCodeCategoryLabel(out), '');
      const prodHeaderTitle = `#${out.seq || oIdx + 1}  ${safeText(out.productName).toUpperCase()}${outHeaderMeta ? ` [${outHeaderMeta}]` : ''} — RAW MATERIAL CONSUMPTION & LOT TRACEABILITY`;
      doc.text(doc.splitTextToSize(prodHeaderTitle, CONTENT_W - 6)[0] || prodHeaderTitle, MARGIN + 3, y + 4.3);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...COLORS.slateDark);
      const specText = out.useMould !== false && out.mouldCode
        ? `${out.mouldCode} (${out.trays || 0}T x ${out.cavities || 1}C)`
        : `Bulk (${safeText(out.bulkUom, uom)})`;
      const prodSubText = canViewCost
        ? `Mould/Spec: ${specText}   |   Allocated Mix: ${formatMlWithLtr(outMixMl, 0)} (${INR_FMT(outBaseCost)})   |   Actual Output: ${formatQtyWithLtr(out.actualYield, uom, 0)}`
        : `Mould/Spec: ${specText}   |   Allocated Mix: ${formatMlWithLtr(outMixMl, 0)}   |   Actual Output: ${formatQtyWithLtr(out.actualYield, uom, 0)}`;
      doc.text(doc.splitTextToSize(prodSubText, CONTENT_W - 6)[0] || prodSubText, MARGIN + 3, y + 7.6);

      y += 10.8;

      drawTable(pRmCols, pRmRows, pRmFooter, {
        fontSize: 6.6,
        headerBg: theme.headerBg,
        headerText: COLORS.white,
        preventBreak: pRmRows.length <= 7,
        tableName: `#${out.seq || oIdx + 1} ${safeText(out.productName)}: Raw Material Consumption`
      });
    });

    // 2C. Day Factory Process Stages Strip
    const dStages = Array.isArray(dayObj.timelineStages) && dayObj.timelineStages.length > 0
      ? dayObj.timelineStages
      : timelineStages;
    if (Array.isArray(dStages) && dStages.length > 0) {
      const stgSummary = dStages.map((s, si) => `${si + 1}. ${safeText(s.name)} (${safeText(s.targetTemp || s.defaultTemp, '-')}, ${s.durationHours || 0}h ${s.durationMinutes || 0}m)`).join('   ->   ');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...COLORS.slateMid);
      const wrappedStg = doc.splitTextToSize(`Stages (Day ${dayObj.dayNo}): ${stgSummary}`, CONTENT_W - 4);
      const stgH = Math.max(6, wrappedStg.length * 3.1 + 2.5);

      ensureSpace(stgH + 4);
      doc.setFillColor(...COLORS.rowAlt);
      doc.setDrawColor(...COLORS.border);
      doc.rect(MARGIN, y, CONTENT_W, stgH, 'FD');
      wrappedStg.forEach((ln, li) => {
        doc.text(ln, MARGIN + 2, y + 3.6 + li * 3.1);
      });
      y += stgH + 3.5;
    }
  });

  // ── CONSOLIDATED OUTPUT & YIELD VARIANCE REPORT (Part of Output Audit / Section 4 for Staff) ──
  if (yieldRows.length > 0) {
    const yieldTableH = 6.8 + (yieldRows.length * 6.5) + 6.4 + 3;
    const totalYieldBlockH = 14 + yieldTableH;
    if (totalYieldBlockH <= 85) {
      ensureSpace(totalYieldBlockH);
    }
    drawSectionHeading(
      canViewCost ? '3B' : '4',
      'Consolidated Output & Yield Variance Report',
      `${yieldRows.length} Output Summary Lines`,
      36
    );

    // Section 4 Columns calibrated for exact 194mm width
    const yCols = canViewCost
      ? [
          { key: 'product', label: 'Product Name', width: 45, bold: true },
          { key: 'days', label: 'Days Run', width: 18, align: 'center' },
          { key: 'mix', label: 'Total Mix (ml / ltr)', width: 29, align: 'right' },
          { key: 'expected', label: 'Planned Qty', width: 20, align: 'right' },
          { key: 'actual', label: 'Actual Good', width: 22, align: 'right', color: COLORS.emerald, bold: true },
          { key: 'reject', label: 'Rejected', width: 16, align: 'right', color: COLORS.rose },
          { key: 'eff', label: 'Yield %', width: 18, align: 'right', bold: true },
          { key: 'totalCost', label: 'Total Cost', width: 26, align: 'right', color: COLORS.indigo, bold: true }
        ]
      : [
          { key: 'product', label: 'Product Name', width: 55, bold: true },
          { key: 'days', label: 'Days Run', width: 24, align: 'center' },
          { key: 'mix', label: 'Total Mix (ml / ltr)', width: 33, align: 'right' },
          { key: 'expected', label: 'Planned Qty', width: 24, align: 'right' },
          { key: 'actual', label: 'Actual Good', width: 26, align: 'right', color: COLORS.emerald, bold: true },
          { key: 'reject', label: 'Rejected', width: 16, align: 'right', color: COLORS.rose },
          { key: 'eff', label: 'Yield %', width: 16, align: 'right', bold: true }
        ];

    const yPdfRows = yieldRows.map((yr) => {
      const yrMeta = safeText(formatProductCodeCategoryLabel(yr), '');
      return {
        product: yrMeta ? `${safeText(yr.productName)}\n(${yrMeta})` : safeText(yr.productName),
        days: safeText(yr.daysLabel, '-'),
        mix: formatMlWithLtr(yr.mixUsedMl, 0),
        expected: formatQtyWithLtr(yr.expectedQty, safeText(yr.uom, 'pcs'), 0),
        actual: formatQtyWithLtr(yr.actualGood, safeText(yr.uom, 'pcs'), 0),
        reject: `${formatIndian(yr.rejectOutput, 0)}`,
        eff: `${yr.yieldPct}%`,
        totalCost: INR_FMT(yr.totalCost)
      };
    });

    const yFooter = {
      product: 'GRAND TOTAL',
      days: `${filteredDays.length} Day(s)`,
      mix: formatMlWithLtr(summary.totalAllocatedMixMl, 0),
      expected: `${formatIndian(summary.totalExpectedOutput, 0)}`,
      actual: `${formatIndian(summary.actualGood, 0)}`,
      reject: `${formatIndian(summary.totalRejected, 0)}`,
      eff: `${summary.yieldEfficiency}%`,
      totalCost: canViewCost ? INR_FMT(summary.totalCost) : ''
    };

    drawTable(yCols, yPdfRows, yFooter, {
      fontSize: 6.9,
      preventBreak: yieldRows.length <= 7,
      tableName: `${canViewCost ? 'Section 3B' : 'Section 4'}: Consolidated Output & Yield Variance Report`
    });
  }

  // ── SECTION 4: COMPREHENSIVE FINANCIAL COST STATEMENT (ADMIN / AUTHORIZED ONLY) ──
  if (canViewCost) {
    const costTableH = 6.8 + (5 * 6.5) + 6.4 + 3;
    const totalCostBlockH = 14 + costTableH;
    if (totalCostBlockH <= (BOTTOM_SAFE - 15)) {
      ensureSpace(totalCostBlockH);
    }
    drawSectionHeading('4', 'Comprehensive Financial Cost Statement', 'Audited Batch Economics');

    // Section 4 Columns calibrated for exact 194mm width
    const costCols = [
      { key: 'head', label: 'Cost Component', width: 94, bold: true },
      { key: 'notes', label: 'Basis / Remarks', width: 60 },
      { key: 'amount', label: 'Amount (INR)', width: 40, align: 'right', color: COLORS.navy, bold: true }
    ];
    const costRows = [
      { head: '1. Base Raw Materials Consumed (Allocated Mix)', notes: `Allocated: ${formatMlWithLtr(summary.totalAllocatedMixMl, 0)} @ post-evap (${INR_FMT(baseRatePerMl, 4)}/ml) | ${taxCard3Line[1]}`, amount: INR_FMT(summary.totalBaseConsumedCost) },
      { head: '2. Product-Specific Added RMs & Packaging', notes: 'Flavours, essences, sticks & poly covers', amount: INR_FMT(summary.totalAddedRmsCost) },
      { head: '3. Direct Production Labour', notes: `Total crew cost across ${filteredDays.length || 1} day(s)`, amount: INR_FMT(summary.directLabourCost) },
      { head: '4. Electricity & Freezer Utilities (EB)', notes: 'Metered chiller / tank / tunnel consumption', amount: INR_FMT(summary.electricityCost) },
      { head: '5. Factory Overheads', notes: 'Allocated plant overhead charges', amount: INR_FMT(summary.overheadCost) }
    ];
    const costFooter = {
      head: 'GRAND TOTAL PRODUCTION COST',
      notes: `Unit Cost = ${INR_FMT(summary.costPerUnit)} / ${safeText(summary.productUom, 'pcs')}`,
      amount: INR_FMT(summary.totalCost)
    };
    drawTable(costCols, costRows, costFooter, {
      fontSize: 7.2,
      preventBreak: true,
      tableName: 'Section 4: Comprehensive Financial Cost Statement'
    });

    // 4B. COMPREHENSIVE FINANCIAL COST STATEMENT FOR EACH FINISHED PRODUCT
    const allFilteredOutputs = filteredDays.flatMap(d => Array.isArray(d.outputs) ? d.outputs : []);
    if (allFilteredOutputs.length > 0) {
      ensureSpace(14);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...COLORS.indigo);
      doc.text('Product-Wise Comprehensive Financial Cost Statements (Audited Unit Economics)', MARGIN, y + 3.5);
      y += 5.5;

      allFilteredOutputs.forEach((p, pIdx) => {
        const theme = PRODUCT_THEME_COLORS[pIdx % PRODUCT_THEME_COLORS.length];
        const pMix = Number(p.allocatedBaseMl || 0);
        const pBaseCost = round2(pMix * baseRatePerMl);
        const pAddedCost = round2((p.productRms || []).reduce((s, r) => s + (Number(r.totalCost) > 0 ? Number(r.totalCost) : Number(r.takenQty || 0) * Number(r.unitRate || 0)), 0));

        const parentDay = filteredDays.find(d => (d.outputs || []).some(o => (o.productId && o.productId === p.productId) || o.id === p.id || o.seq === p.seq)) || filteredDays[0];
        const dayOutputs = parentDay ? (parentDay.outputs || []) : allFilteredOutputs;
        const dayTotalMix = dayOutputs.reduce((s, o) => s + Number(o.allocatedBaseMl || 0), 0);
        const dayStaff = Array.isArray(parentDay?.assignedUsers) ? parentDay.assignedUsers : [];
        const dayStaffLabour = dayStaff.reduce((s, u) => s + Number(u.amount !== undefined ? u.amount : (u.daySalary || 0)), 0);
        const effectiveDayLabour = dayStaffLabour > 0
          ? dayStaffLabour
          : Number(parentDay?.labourTotalCost ?? parentDay?.labourCost ?? summary.directLabourCost ?? 0);

        const pLabour = (p.labourCostOverride !== undefined && Number(p.labourCostOverride) > 0)
          ? round2(Number(p.labourCostOverride))
          : (effectiveDayLabour > 0 && dayTotalMix > 0)
            ? round2(effectiveDayLabour * (pMix / dayTotalMix))
            : Number(p.allocatedLabourCost ?? p.labourAllocatedAmt ?? 0);

        const pEb = Number(p.allocatedEbCost ?? p.ebAllocatedAmt ?? 0);
        const pOverhead = Number(summary.totalAllocatedMixMl || 0) > 0
          ? round2(Number(summary.overheadCost || 0) * (pMix / Number(summary.totalAllocatedMixMl)))
          : 0;
        const pTotalCost = round2(pBaseCost + pAddedCost + pLabour + pEb + pOverhead);
        const pUnit = safeText(p.uom, 'pcs');
        const pUnitCost = p.actualYield > 0 ? round2(pTotalCost / p.actualYield) : 0;
        const pMeta = safeText(formatProductCodeCategoryLabel(p), '');

        const pCostCols = [
          { key: 'head', label: `Cost Component — #${p.seq || pIdx + 1} ${safeText(p.productName).toUpperCase()}${pMeta ? ` [${pMeta}]` : ''} (${formatIndian(p.actualYield, 0)} ${pUnit})`, width: 94, bold: true },
          { key: 'notes', label: 'Basis / Remarks', width: 60 },
          { key: 'amount', label: 'Amount (INR)', width: 40, align: 'right', bold: true }
        ];

        const pCostRows = [
          { head: '1. Base Mix Formulation (Allocated)', notes: `Allocated share: ${formatMlWithLtr(pMix, 0)} @ base mix rate (${INR_FMT(baseRatePerMl, 4)}/ml)`, amount: INR_FMT(pBaseCost) },
          { head: '2. Product-Specific Added RMs & Packaging', notes: `Flavours, essences, packaging & direct additions (${p.productRms?.length || 0} items)`, amount: INR_FMT(pAddedCost) },
          { head: '3. Direct Production Labour', notes: 'Allocated production crew cost', amount: INR_FMT(pLabour) },
          { head: '4. Electricity & Freezer Utilities (EB)', notes: 'Allocated chiller / tank / freezer power', amount: INR_FMT(pEb) },
          { head: '5. Factory Overheads', notes: 'Allocated plant overhead charges', amount: INR_FMT(pOverhead) }
        ];

        const pCostFooter = {
          head: `TOTAL ${safeText(p.productName).toUpperCase()}${pMeta ? ` (${pMeta})` : ''} PRODUCTION COST`,
          notes: `Unit Cost = ${INR_FMT(pUnitCost)} / ${pUnit}`,
          amount: INR_FMT(pTotalCost)
        };

        const singleProductCostH = 6.4 + (5 * 6.2) + 6.4 + 4;
        if (singleProductCostH <= (BOTTOM_SAFE - 15)) {
          ensureSpace(singleProductCostH);
        }

        drawTable(pCostCols, pCostRows, pCostFooter, {
          fontSize: 6.9,
          headerBg: theme.headerBg,
          headerText: COLORS.white,
          preventBreak: true,
          tableName: `#${p.seq || pIdx + 1} ${safeText(p.productName)}: Financial Statement`
        });
      });
    }

    // 4C. DIRECT PRODUCTION LABOUR DAY-WISE CREW BIFURCATION AUDIT
    const labourRows = [];
    let crewShiftCount = 0;
    let computedLabourTotal = 0;

    filteredDays.forEach(d => {
      const dayLabel = `Day ${d.dayNo || 1} • ${DATE_DMY(d.productionDate || batch?.startDate)}`;
      const batchCode = safeText(d.dayBatchCode || d.day_batch_code || batch?.batchCode || batch?.shortCode, '-');
      const staffList = Array.isArray(d.assignedUsers) && d.assignedUsers.length > 0 ? d.assignedUsers : [];

      if (staffList.length > 0) {
        staffList.forEach(u => {
          crewShiftCount++;
          const staffName = extractStaffNameOnly(u?.name || u?.userName || u);
          const empId = u?.empId || u?.userCode || u?.employeeId ? ` (${u?.empId || u?.userCode || u?.employeeId})` : '';
          const role = safeText(u?.role || 'PRODUCTION_STAFF', 'PRODUCTION_STAFF');
          const yearlyCtc = Number(u?.yearlyCtc || 0);
          const grossPay = Number(u?.grossPay || 0);
          const monthlySalary = Number(u?.monthlySalary || (yearlyCtc > 0 ? Math.round((yearlyCtc / 12) * 100) / 100 : (grossPay > 0 ? grossPay : 0)));
          const daySalary = Number(u?.daySalary || (monthlySalary > 0 ? Math.round(monthlySalary / 30) : 0));
          const lineAmt = Number(u?.amount !== undefined ? u.amount : (daySalary > 0 ? daySalary : 0));
          computedLabourTotal += lineAmt;

          let basisText = 'Standard Shift Wage';
          if (yearlyCtc > 0) {
            basisText = `CTC ${INR_FMT(yearlyCtc)}/yr (Mo: ${INR_FMT(monthlySalary)}) / 30`;
          } else if (grossPay > 0) {
            basisText = `Gross ${INR_FMT(grossPay)}/mo / 30`;
          } else if (monthlySalary > 0) {
            basisText = `Mo: ${INR_FMT(monthlySalary)} / 30`;
          } else if (lineAmt > 0) {
            basisText = `Day Rate: ${INR_FMT(lineAmt)}`;
          }

          labourRows.push({
            day: dayLabel,
            batch: batchCode,
            staff: `${staffName}${empId}`,
            role: role,
            basis: basisText,
            amount: INR_FMT(lineAmt)
          });
        });
      } else {
        crewShiftCount++;
        const fallbackName = formatDayUsersText(d);
        const dayLabourAmt = Number(d.labourTotalCost ?? d.labourCost ?? 0);
        computedLabourTotal += dayLabourAmt;
        labourRows.push({
          day: dayLabel,
          batch: batchCode,
          staff: fallbackName,
          role: 'Floor Operator',
          basis: 'Shift Crew Allocation',
          amount: INR_FMT(dayLabourAmt)
        });
      }
    });

    if (labourRows.length > 0) {
      drawSectionHeading(
        '5',
        'Direct Production Labour Day-Wise Crew Bifurcation Audit',
        `${crewShiftCount} Crew Shift(s) • ${filteredDays.length} Day(s)`
      );

      // Direct Labour Columns calibrated for exact 194mm width
      const labourCols = [
        { key: 'day', label: 'Day & Production Date', width: 30, bold: true },
        { key: 'batch', label: 'Day Batch No', width: 22, color: COLORS.indigo, bold: true },
        { key: 'staff', label: 'Assigned Staff Name & ID', width: 44, bold: true },
        { key: 'role', label: 'Role / Designation', width: 26 },
        { key: 'basis', label: 'Salary Basis (User Master / 30)', width: 46 },
        { key: 'amount', label: 'Day Charge (INR)', width: 26, align: 'right', color: COLORS.amber, bold: true }
      ];

      const labourFooter = {
        day: 'TOTAL DIRECT LABOUR',
        batch: `${filteredDays.length} Day(s)`,
        staff: `${crewShiftCount} Assigned Staff Shift(s)`,
        role: '-',
        basis: 'Audited Floor Payroll Cost',
        amount: INR_FMT(summary.directLabourCost > 0 ? summary.directLabourCost : computedLabourTotal)
      };

      const estimatedLabourTableH = 6.8 + (labourRows.length * 6.5) + 6.4 + 3;
      if (estimatedLabourTableH <= 85) {
        ensureSpace(estimatedLabourTableH);
      }

      drawTable(labourCols, labourRows, labourFooter, {
        fontSize: 6.8,
        preventBreak: estimatedLabourTableH <= 85,
        tableName: 'Section 5: Direct Production Crew Labour Audit'
      });
    }
  }

  // ── COMPACT PRODUCTION ANALYTICS CHARTS (BAR, LINE & PIE IN SINGLE BAND) ──
  const chartSectionNo = canViewCost ? '6' : '5';
  const chartBoxH = 49;
  ensureSpace(14 + chartBoxH + 4);
  drawSectionHeading(
    chartSectionNo,
    'Production Analytics & Performance Charts',
    canViewCost ? 'Bar (Yield) • Line (Efficiency) • Pie (Cost Share)' : 'Bar (Yield) • Line (Efficiency) • Pie (Mix Share)',
    14 + chartBoxH + 2
  );

  const chartGap = 2.5;
  const chartPanelW = (CONTENT_W - chartGap * 2) / 3; // ~63.0mm each
  const cy = y;

  const CHART_PALETTE = [
    [67, 56, 202],   // Indigo
    [5, 150, 105],   // Emerald
    [217, 119, 6],   // Amber
    [147, 51, 234],  // Purple
    [225, 29, 72]    // Rose
  ];

  // Panel 1: BAR CHART — Day-Wise Output (or Top Products if 1 day)
  {
    const px = MARGIN;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(px, cy, chartPanelW, chartBoxH, 1.2, 1.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...COLORS.navy);
    const barItems = filteredDays.length > 1
      ? filteredDays.slice(0, 6).map(d => ({
          label: `D${d.dayNo}`,
          planned: Number(d.totalExpectedQty || 0),
          actual: Number(d.totalOutputQty || 0)
        }))
      : (yieldRows.length > 0 ? yieldRows : []).slice(0, 5).map((yr, idx) => ({
          label: safeText(yr.productCode || yr.productName, `P${idx + 1}`).slice(0, 7),
          planned: Number(yr.expectedQty || 0),
          actual: Number(yr.actualGood || 0)
        }));
    const barTitle = filteredDays.length > 1 ? 'BAR: DAY-WISE OUTPUT (PLANNED VS GOOD)' : 'BAR: PRODUCT YIELD (PLANNED VS GOOD)';
    doc.text(barTitle, px + 2.4, cy + 4.0);

    const gx = px + 8.5;
    const gy = cy + 7.5;
    const gw = chartPanelW - 11;
    const gh = 30.5;
    const maxVal = Math.max(1, ...barItems.flatMap(b => [b.planned, b.actual]));

    // Gridlines
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.15);
    for (let g = 0; g <= 2; g++) {
      const ly = gy + gh - (gh * g) / 2;
      doc.line(gx, ly, gx + gw, ly);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.8);
      doc.setTextColor(...COLORS.slateMuted);
      doc.text(`${Math.round((maxVal * g) / 2)}`, gx - 1.2, ly + 1.2, { align: 'right' });
    }
    doc.setDrawColor(...COLORS.slateMid);
    doc.line(gx, gy, gx, gy + gh);
    doc.line(gx, gy + gh, gx + gw, gy + gh);

    if (barItems.length > 0) {
      const slotW = gw / barItems.length;
      const bw = Math.min(5.5, Math.max(2.0, slotW * 0.34));
      barItems.forEach((b, bi) => {
        const cxMid = gx + bi * slotW + slotW / 2;
        const pH = Math.max(0.6, (b.planned / maxVal) * (gh - 3));
        const aH = Math.max(0.6, (b.actual / maxVal) * (gh - 3));

        doc.setFillColor(148, 163, 184);
        doc.rect(cxMid - bw - 0.3, gy + gh - pH, bw, pH, 'F');
        doc.setFillColor(...COLORS.emerald);
        doc.rect(cxMid + 0.3, gy + gh - aH, bw, aH, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.8);
        doc.setTextColor(...COLORS.emerald);
        doc.text(`${Math.round(b.actual)}`, cxMid + 0.3 + bw / 2, gy + gh - aH - 1.0, { align: 'center' });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.0);
        doc.setTextColor(...COLORS.slateDark);
        doc.text(b.label, cxMid, gy + gh + 3.2, { align: 'center' });
      });
    }

    // Mini Legend
    doc.setFillColor(148, 163, 184);
    doc.rect(px + 8.5, cy + chartBoxH - 4.2, 2.2, 2.2, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.0);
    doc.setTextColor(...COLORS.slateMid);
    doc.text('Planned', px + 11.5, cy + chartBoxH - 2.3);
    doc.setFillColor(...COLORS.emerald);
    doc.rect(px + 25.5, cy + chartBoxH - 4.2, 2.2, 2.2, 'F');
    doc.text('Actual Good', px + 28.5, cy + chartBoxH - 2.3);
  }

  // Panel 2: LINE CHART — Yield Efficiency % & Mix Share Trend
  {
    const px = MARGIN + (chartPanelW + chartGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(px, cy, chartPanelW, chartBoxH, 1.2, 1.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...COLORS.navy);
    doc.text('LINE: YIELD EFFICIENCY % TREND', px + 2.4, cy + 4.0);

    const linePts = filteredDays.length > 1
      ? filteredDays.slice(0, 7).map(d => {
          const eff = d.totalExpectedQty > 0 ? round2((Number(d.totalOutputQty || 0) / Number(d.totalExpectedQty)) * 100) : 100;
          return { label: `D${d.dayNo}`, pct: eff };
        })
      : (yieldRows.length > 0 ? yieldRows : []).slice(0, 6).map((yr, idx) => ({
          label: safeText(yr.productCode || yr.productName, `P${idx + 1}`).slice(0, 6),
          pct: Number(yr.yieldPct || 0)
        }));

    const gx = px + 8.5;
    const gy = cy + 7.5;
    const gw = chartPanelW - 11.5;
    const gh = 30.5;
    const maxPct = Math.max(105, ...linePts.map(pt => pt.pct));

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.15);
    [0, 50, 100].forEach((tick) => {
      const ty = gy + gh - (tick / maxPct) * (gh - 2);
      if (tick === 100) {
        doc.setDrawColor(...COLORS.emeraldBorder);
      } else {
        doc.setDrawColor(226, 232, 240);
      }
      doc.line(gx, ty, gx + gw, ty);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.7);
      doc.setTextColor(...COLORS.slateMuted);
      doc.text(`${tick}%`, gx - 1.2, ty + 1.2, { align: 'right' });
    });
    doc.setDrawColor(...COLORS.slateMid);
    doc.line(gx, gy, gx, gy + gh);
    doc.line(gx, gy + gh, gx + gw, gy + gh);

    if (linePts.length > 0) {
      const coords = linePts.map((pt, pi) => {
        const xPos = linePts.length === 1 ? gx + gw / 2 : gx + 4 + (pi * (gw - 8)) / (linePts.length - 1);
        const yPos = gy + gh - Math.min(gh - 2, Math.max(1, (pt.pct / maxPct) * (gh - 2)));
        return { ...pt, x: xPos, y: yPos };
      });
      doc.setDrawColor(...COLORS.indigo);
      doc.setLineWidth(0.55);
      for (let i = 0; i < coords.length - 1; i++) {
        doc.line(coords[i].x, coords[i].y, coords[i + 1].x, coords[i + 1].y);
      }
      coords.forEach((c) => {
        doc.setFillColor(...COLORS.indigo);
        doc.circle(c.x, c.y, 1.15, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.8);
        doc.setTextColor(...COLORS.indigo);
        doc.text(`${round2(c.pct)}%`, c.x, Math.max(gy + 2.5, c.y - 2.0), { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.9);
        doc.setTextColor(...COLORS.slateDark);
        doc.text(c.label, c.x, gy + gh + 3.2, { align: 'center' });
      });
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.0);
    doc.setTextColor(...COLORS.slateMuted);
    doc.text(`Overall Efficiency: ${summary.yieldEfficiency}%`, px + chartPanelW / 2, cy + chartBoxH - 2.3, { align: 'center' });
  }

  // Panel 3: PIE / DONUT CHART — Cost Share (Admin) OR Product Mix Share (PRODUCTION_STAFF)
  {
    const px = MARGIN + (chartPanelW + chartGap) * 2;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(px, cy, chartPanelW, chartBoxH, 1.2, 1.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(...COLORS.navy);
    doc.text(canViewCost ? 'PIE: PRODUCTION COST SHARE' : 'PIE: MIX ALLOCATION SHARE', px + 2.4, cy + 4.0);

    const rawSlices = canViewCost
      ? [
          { label: 'Base Mix', val: Number(summary.totalBaseConsumedCost || 0) },
          { label: 'Added+Pkg', val: Number(summary.totalAddedRmsCost || 0) },
          { label: 'Labour', val: Number(summary.directLabourCost || 0) },
          { label: 'EB Power', val: Number(summary.electricityCost || 0) },
          { label: 'Overheads', val: Number(summary.overheadCost || 0) }
        ].filter(s => s.val > 0)
      : (() => {
          const sorted = [...(yieldRows || [])].sort((a, b) => Number(b.mixUsedMl || 0) - Number(a.mixUsedMl || 0));
          const top = sorted.slice(0, 4).map(r => ({ label: safeText(r.productName).slice(0, 11), val: Number(r.mixUsedMl || 0) }));
          const rest = sorted.slice(4).reduce((s, r) => s + Number(r.mixUsedMl || 0), 0);
          if (rest > 0) top.push({ label: 'Others', val: rest });
          return top.filter(s => s.val > 0);
        })();

    const slices = rawSlices.length > 0 ? rawSlices : [{ label: 'Allocated', val: 100 }];
    const sliceTotal = slices.reduce((s, x) => s + x.val, 0) || 1;

    const pieCx = px + 14.5;
    const pieCy = cy + 25.5;
    const pieR = 11.2;
    let startDeg = -90;

    slices.forEach((sl, sIdx) => {
      const col = CHART_PALETTE[sIdx % CHART_PALETTE.length];
      const sweepDeg = (sl.val / sliceTotal) * 360;
      const steps = Math.max(2, Math.ceil(sweepDeg / 4));
      doc.setFillColor(...col);
      doc.setDrawColor(...col);
      for (let st = 0; st < steps; st++) {
        const a1 = ((startDeg + (sweepDeg * st) / steps) * Math.PI) / 180;
        const a2 = ((startDeg + (sweepDeg * (st + 1)) / steps) * Math.PI) / 180;
        doc.triangle(
          pieCx,
          pieCy,
          pieCx + pieR * Math.cos(a1),
          pieCy + pieR * Math.sin(a1),
          pieCx + pieR * Math.cos(a2),
          pieCy + pieR * Math.sin(a2),
          'F'
        );
      }
      startDeg += sweepDeg;
    });

    // Clean inner donut cut-out
    doc.setFillColor(255, 255, 255);
    doc.circle(pieCx, pieCy, 5.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.0);
    doc.setTextColor(...COLORS.navy);
    doc.text(canViewCost ? 'COST' : 'MIX', pieCx, pieCy + 1.4, { align: 'center' });

    // Compact legend to the right of Donut
    slices.forEach((sl, sIdx) => {
      const col = CHART_PALETTE[sIdx % CHART_PALETTE.length];
      const ly = cy + 12.5 + sIdx * 6.2;
      const lx = px + 28.5;
      const pct = round2((sl.val / sliceTotal) * 100);
      doc.setFillColor(...col);
      doc.roundedRect(lx, ly - 2.0, 2.3, 2.3, 0.4, 0.4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.3);
      doc.setTextColor(...COLORS.slateDark);
      doc.text(sl.label, lx + 3.2, ly);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.0);
      doc.setTextColor(...COLORS.slateMuted);
      const valTxt = canViewCost ? `${pct}% (${INR_FMT(sl.val)})` : `${pct}% (${formatMlWithLtr(sl.val, 0)})`;
      doc.text(doc.splitTextToSize(valTxt, 29)[0] || valTxt, lx + 3.2, ly + 2.5);
    });
  }

  y = cy + chartBoxH + 4.0;

  // ── SECTION 7 / 6: VERIFIED REMARKS & AUTHORIZED PROCESS SIGNATURES (ANCHORED AT BOTTOM) ──
  const signSectionNo = canViewCost ? '7' : '6';
  const remarksStr = safeText(completionNotes, `Day ${filteredDays.length} execution completed by ${formatDayUsersText(filteredDays[filteredDays.length - 1] || {})}`);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  const remarksLines = doc.splitTextToSize(remarksStr, CONTENT_W - 6).slice(0, 2);
  const remarksH = 5.5 + remarksLines.length * 3.4 + 2;
  const sigBoxH = 35;
  const totalSignBlockH = 12.5 + remarksH + 3 + sigBoxH + 2;
  ensureSpace(totalSignBlockH);

  // Anchor Section 7/6 cleanly at the bottom of the final page right above the running footer
  const targetSignTopY = BOTTOM_SAFE - totalSignBlockH - 2;
  if (y < targetSignTopY) {
    y = targetSignTopY;
  }

  drawSectionHeading(
    signSectionNo,
    'Quality Assurance & Verified Authorized Signatures',
    'All Signatories Independently Verified',
    totalSignBlockH
  );

  doc.setFillColor(...COLORS.rowAlt);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(MARGIN, y, CONTENT_W, remarksH, 1.2, 1.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(...COLORS.slateMuted);
  doc.text('OPERATOR & SUPERVISOR REMARKS:', MARGIN + 2.5, y + 3.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(...COLORS.slateDark);
  remarksLines.forEach((ln, li) => {
    doc.text(ln, MARGIN + 2.5, y + 7.6 + li * 3.4);
  });
  y += remarksH + 3.0;

  // 3 Verified Signature boxes calibrated for exact 194mm width (62.67mm each + 3mm gap) with bottom "Signature Here" area
  const sigW = (CONTENT_W - 6) / 3;
  const fullBatchId = safeText(batch?.id, prodNo);
  const sigBoxes = [
    {
      role: 'Production Floor In-Charge',
      badge: 'VERIFIED',
      isVerified: true,
      badgeBg: COLORS.emeraldLight,
      badgeText: COLORS.emerald,
      name: safeText(batch?.completedBy || batch?.completed_by || batch?.startedBy || batch?.started_by, 'PRODUCTION STAFF'),
      meta: '',
      sub: `Ref: ${prodNo}`
    },
    {
      role: 'Quality Assurance Inspector',
      badge: labTestRequired ? 'LAB HOLD' : 'VERIFIED',
      isVerified: !labTestRequired,
      badgeBg: labTestRequired ? COLORS.amberLight : COLORS.emeraldLight,
      badgeText: labTestRequired ? COLORS.amber : COLORS.emerald,
      name: labTestRequired ? 'QC LAB HOLD' : 'QC CLEARED - GRADE A',
      meta: labTestRequired ? 'Pending Lab Release' : 'Inventory & Lots Verified',
      sub: ''
    },
    {
      role: 'Plant Operations Manager',
      badge: 'VERIFIED',
      isVerified: true,
      badgeBg: COLORS.emeraldLight,
      badgeText: COLORS.emerald,
      name: 'Authorized Signatory',
      meta: '',
      sub: `ERP ID: #${fullBatchId}`
    }
  ];
  sigBoxes.forEach((sb, idx) => {
    const sx = MARGIN + idx * (sigW + 3);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(sx, y, sigW, sigBoxH, 1.3, 1.3, 'FD');

    // Top verified header bar
    doc.setFillColor(...COLORS.rowAlt);
    doc.rect(sx + 0.2, y + 0.2, sigW - 0.4, 6.2, 'F');

    const pillW = 17.5;
    const pillX = sx + sigW - pillW - 1.6;
    const pillY = y + 1.3;
    doc.setFillColor(...sb.badgeBg);
    doc.setDrawColor(...sb.badgeText);
    doc.setLineWidth(0.18);
    doc.roundedRect(pillX, pillY, pillW, 4.0, 0.8, 0.8, 'FD');

    // Vector checkmark inside pill when verified (avoids broken Helvetica unicode glyph)
    if (sb.isVerified) {
      doc.setDrawColor(...sb.badgeText);
      doc.setLineWidth(0.35);
      doc.line(pillX + 1.8, pillY + 2.1, pillX + 2.6, pillY + 2.9);
      doc.line(pillX + 2.6, pillY + 2.9, pillX + 4.0, pillY + 1.2);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.2);
    doc.setTextColor(...sb.badgeText);
    doc.text(sb.badge, sb.isVerified ? pillX + 10.6 : pillX + pillW / 2, pillY + 2.75, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(...COLORS.slateMuted);
    const roleClip = doc.splitTextToSize(sb.role.toUpperCase(), sigW - pillW - 5)[0] || sb.role.toUpperCase();
    doc.text(roleClip, sx + 2.2, y + 4.1);

    // Signatory Name + Metadata in upper-middle block
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...COLORS.navy);
    doc.text(doc.splitTextToSize(sb.name, sigW - 5)[0] || sb.name, sx + sigW / 2, y + 10.6, { align: 'center' });

    let nextInfoY = y + 14.0;
    if (sb.meta) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.9);
      doc.setTextColor(...COLORS.slateDark);
      doc.text(doc.splitTextToSize(sb.meta, sigW - 5)[0] || sb.meta, sx + sigW / 2, nextInfoY, { align: 'center' });
      nextInfoY += 3.0;
    }

    if (sb.sub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.2);
      doc.setTextColor(...COLORS.slateMuted);
      const subLines = doc.splitTextToSize(sb.sub, sigW - 5).slice(0, 2);
      subLines.forEach((ln, li) => {
        doc.text(ln, sx + sigW / 2, nextInfoY + li * 2.4, { align: 'center' });
      });
    }

    // Bottom Open Signature Here Box
    const sigBoxZoneY = y + 21.5;
    const sigLineY = y + sigBoxH - 4.6;
    doc.setFillColor(250, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.18);
    doc.roundedRect(sx + 2.2, sigBoxZoneY, sigW - 4.4, sigBoxH - 23.0, 0.8, 0.8, 'FD');

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.line(sx + 7, sigLineY, sx + sigW - 7, sigLineY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.2);
    doc.setTextColor(...COLORS.slateMuted);
    doc.text('SIGNATURE HERE', sx + sigW / 2, y + sigBoxH - 2.1, { align: 'center' });
  });

  // ── PAGE NUMBERS & FOOTER ON ALL PAGES ──
  const pageCount = doc.internal.getNumberOfPages();
  const genTime = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);

    // Full width divider line above footer
    doc.setDrawColor(...COLORS.border);
    doc.setLineWidth(0.25);
    doc.line(MARGIN, PAGE_H - 8.5, PAGE_W - MARGIN, PAGE_H - 8.5);

    // Left info: Company, Prod No, Batch Code, Timestamp (clipped cleanly before Page badge)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...COLORS.navy);
    const compUpper = companyName.toUpperCase();
    doc.text(compUpper, MARGIN, PAGE_H - 4.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(...COLORS.slateMuted);
    const compW = (doc.getStringUnitWidth(compUpper) * 6.6) / doc.internal.scaleFactor;
    const footerMaxW = Math.max(40, CONTENT_W - 29 - compW);
    const footerMeta = ` | Prod No: ${prodNo} | Batch: ${shortCode} | Printed: ${genTime}`;
    doc.text(doc.splitTextToSize(footerMeta, footerMaxW)[0] || footerMeta, MARGIN + compW + 1.5, PAGE_H - 4.8);

    // Right Page X of Y Badge
    doc.setFillColor(...COLORS.indigoLight);
    doc.setDrawColor(...COLORS.indigo);
    doc.setLineWidth(0.2);
    doc.roundedRect(PAGE_W - MARGIN - 26, PAGE_H - 7.5, 26, 4.4, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...COLORS.indigo);
    doc.text(`Page ${i} of ${pageCount}`, PAGE_W - MARGIN - 13, PAGE_H - 4.5, { align: 'center' });
  }

  const sanitizedProd = prodNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const suffix = targetDayNo
    ? `Day${targetDayNo}_${DATE_DMY(filteredDays[0]?.productionDate || batch?.startDate).replace(/-/g, '')}`
    : (mode === 'datewise' ? 'DateWise' : 'CleanSheet');
  if (!skipSave) {
    doc.save(`${sanitizedProd}_${suffix}_Report.pdf`);
  }
  return doc;
}
