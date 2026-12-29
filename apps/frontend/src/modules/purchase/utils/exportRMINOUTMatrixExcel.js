import ExcelJS from 'exceljs';

/**
 * Palette Tokens for Executive ERP Spreadsheet Styling
 */
const COLORS = {
  NAVY_HEADER: 'FF0F172A',      // Slate 900
  INDIGO_BANNER: 'FF1E1B4B',    // Deep Indigo
  LEGEND_BG: 'FFF8FAFC',        // Slate 50
  TABLE_HEADER: 'FF1E293B',     // Slate 800
  DATE_HEADER: 'FF334155',      // Slate 700
  ACCENT_GREEN_HDR: 'FF047857', // Emerald 700

  // Movement Styles: IN = GREEN, OUT = RED, WIP = AMBER
  IN_HDR: 'FF065F46',
  IN_FILL: 'FFDCFCE7',
  IN_TEXT: 'FF15803D',
  IN_BORDER: 'FF86EFAC',

  OUT_HDR: 'FF881337',
  OUT_FILL: 'FFFEE2E2',
  OUT_TEXT: 'FFB91C1C',
  OUT_BORDER: 'FFFCA5A5',

  WIP_HDR: 'FFB45309',
  WIP_FILL: 'FFFEF3C7',
  WIP_TEXT: 'FF92400E',
  WIP_BORDER: 'FFFCD34D',

  BOTH_FILL: 'FFFEF3C7',
  BOTH_TEXT: 'FF92400E',
  BOTH_BORDER: 'FFFCD34D',

  TOTALS_BG: 'FFF1F5F9',
  BORDER_LIGHT: 'FFE2E8F0',
  BORDER_DARK: 'FF94A3B8',
  WHITE: 'FFFFFFFF',
  MUTED_TEXT: 'FF64748B',
  TEXT_MAIN: 'FF0F172A',
  INV_BADGE_FILL: 'FFE0E7FF',
  INV_BADGE_TEXT: 'FF3730A3',
  ALT_UOM_TEXT: 'FF4338CA'
};

const BORDERS = {
  thin: {
    top: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } },
    left: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } },
    bottom: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } },
    right: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } }
  },
  header: {
    top: { style: 'medium', color: { argb: 'FF0F172A' } },
    left: { style: 'thin', color: { argb: 'FF475569' } },
    bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
    right: { style: 'thin', color: { argb: 'FF475569' } }
  },
  totals: {
    top: { style: 'thin', color: { argb: COLORS.BORDER_DARK } },
    bottom: { style: 'double', color: { argb: 'FF0F172A' } },
    left: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } },
    right: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } }
  }
};

export function getFormattedExportFileName(prefix, period, ext = 'xlsx') {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthStr = monthNames[now.getMonth()];
  const year = now.getFullYear();
  let hours = now.getHours();
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hourStr = String(hours).padStart(2, '0');

  const periodClean = (period || 'all').toUpperCase();
  return `${prefix}_${periodClean}_${day}-${monthStr}-${year}_${hourStr}-${minutes}-${seconds}-${ampm}.${ext}`;
}

export function cleanUOM(uom) {
  if (!uom) return 'Nos';
  const str = String(uom).trim();
  if (/^[0-9a-fA-F-]{32,36}$/.test(str)) return 'Nos';
  return str;
}

/**
 * Resolves effective alternate-UOM multiplier from material metadata.
 */
export function resolveMatFactor(mat) {
  if (!mat) return 1;
  let f = Number(mat.conversionFactor || 0);
  if (f > 0 && f < 1) f = Math.round(1 / f);
  return f > 1 ? f : 1;
}

/**
 * Resolves FIFO-backed OUT STK Amount (Consumed, incl. tax) & Available Amount (Free stock, incl. tax)
 * identically to the /rm/stock/in-out Valuation popover & table columns.
 */
export function resolveRmExportAmounts(mat) {
  if (!mat) return { outAmount: 0, availableAmount: 0 };
  const bd = mat.valuationBreakdown;
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  const curStock = Number(mat.currentStock || 0) || 0;
  const wipStock = Number(mat.inProgressStock || 0) || 0;
  const availStock = mat.availableStock !== undefined && mat.availableStock !== null
    ? Number(mat.availableStock || 0) || 0
    : Math.max(0, curStock - wipStock);
  const valIncl = Number(mat.valueWithTax !== undefined && mat.valueWithTax !== null ? mat.valueWithTax : (mat.valuation || 0)) || 0;
  const rateIncl = Number(mat.rateWithTax || mat.ratePerUnit || 0) || 0;
  const outQty = Number(mat.periodOutQty || mat.lifetimeOut || 0) || 0;

  const outAmount = bd?.consumed?.total !== undefined && bd?.consumed?.total !== null
    ? r2(bd.consumed.total)
    : r2(outQty * rateIncl);

  const availableAmount = bd?.available?.total !== undefined && bd?.available?.total !== null
    ? r2(bd.available.total)
    : r2(curStock > 0 ? valIncl * Math.min(1, availStock / curStock) : 0);

  return { outAmount, availableAmount };
}

/**
 * Formats numeric quantity cleanly without dropping small fractional amounts (e.g. 0.3 Kg, 0.015 Kg).
 */
export function formatNum(val, decimals = 3) {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n === 0) return '0';
  return n.toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

/**
 * Returns alternate-UOM string like "300 gm" or "10,000 gm", or null when RM has no alternate UOM.
 */
export function formatAltQty(baseQty, mat) {
  if (!mat || !mat.hasAlternateUom || !mat.alternateUom) return null;
  const factor = resolveMatFactor(mat);
  if (factor <= 1) return null;
  const altVal = Number((Number(baseQty || 0) * factor).toFixed(2));
  return `${altVal.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${cleanUOM(mat.alternateUom)}`;
}

/**
 * Returns combined multiline Base + Alternate UOM string ("10 Kg\n(10,000 gm)").
 */
export function formatBaseWithAlt(baseQty, mat) {
  const baseStr = `${formatNum(baseQty, 4)} ${cleanUOM(mat?.uom)}`;
  const altStr = formatAltQty(baseQty, mat);
  return altStr ? `${baseStr}\n(${altStr})` : baseStr;
}

/**
 * Filters out unstarted Draft/Planned/Cancelled entries while KEEPING active IN_PROGRESS WIP rows
 * so WIP movements appear accurately in amber in both Matrix & Ledger exports.
 */
export function filterOutDraftTransactions(txList, { excludeWip = false } = {}) {
  return (txList || []).filter(tx => {
    const status = String(tx.status || tx.batchStatus || '').toLowerCase();
    const type = String(tx.type || '').toUpperCase();
    if (type.includes('PRODUCTION') || type.includes('USAGE') || type.includes('WIP')) {
      if (['planned', 'draft', 'scheduled', 'pending', 'cancelled'].includes(status)) return false;
      if (excludeWip && (tx.isInProgress || tx.flow === 'IN_PROGRESS')) return false;
    }
    if (type.includes('PO') || type.includes('PURCHASE')) {
      if (['draft', 'pending', 'deleted'].includes(status)) return false;
    }
    return true;
  });
}

function formatShortDate(d) {
  if (!d) return '—';
  try {
    const date = new Date(d);
    if (isNaN(date.getTime())) return String(d);
    return date.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return String(d);
  }
}

function getColumnLetter(colIndex) {
  let letter = '';
  while (colIndex > 0) {
    const mod = (colIndex - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    colIndex = Math.floor((colIndex - mod) / 26);
  }
  return letter || 'A';
}

/**
 * Computes auto column widths safely across multiline strings and applies wrapText + auto row heights
 * so no cell text ever intersects or overflows horizontally or vertically in Excel.
 */
function autoFitAndWrapWorksheet(worksheet, { headerRowIdx = 5, minWidth = 11, maxWidth = 44, minRowHeight = 22 } = {}) {
  worksheet.columns.forEach((column) => {
    let maxLineLen = 0;
    column.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.row < headerRowIdx) return;
      const val = cell.value;
      if (val == null) return;
      const str = typeof val === 'object' && val.text ? val.text : String(val);
      const lines = str.split(/\r?\n/);
      lines.forEach((line) => {
        maxLineLen = Math.max(maxLineLen, line.length);
      });
    });
    const currentW = Number(column.width || minWidth);
    const computedW = Math.max(minWidth, Math.min(maxWidth, maxLineLen + 5));
    column.width = Math.max(currentW, computedW);
  });

  // Dynamically calculate row heights based on wrapped line count & newlines
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber <= headerRowIdx) return;
    let maxVisualLines = 1;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      cell.alignment = {
        ...(cell.alignment || {}),
        vertical: cell.alignment?.vertical || 'middle',
        wrapText: true
      };
      const val = cell.value;
      if (val == null) return;
      const str = typeof val === 'object' && val.text ? val.text : String(val);
      const colW = Math.max(8, Number(worksheet.getColumn(colNumber).width || 14) - 2);
      const explicitLines = str.split(/\r?\n/);
      let visualLines = 0;
      explicitLines.forEach((l) => {
        visualLines += Math.max(1, Math.ceil(l.length / colW));
      });
      maxVisualLines = Math.max(maxVisualLines, visualLines);
    });
    const neededHeight = Math.max(minRowHeight, maxVisualLines * 14 + 8);
    if (!row.height || neededHeight > row.height) {
      row.height = neededHeight;
    }
  });
}

function buildValuationCellNote(mat, cur, val, uomStr) {
  const valWithoutTax = Number(mat.valueWithoutTax !== undefined ? mat.valueWithoutTax : val);
  const taxVal = Number(mat.taxValue || 0);
  const altTotalStr = formatAltQty(cur, mat);
  const noteTexts = [
    { font: { bold: true, name: 'Segoe UI', size: 9.5 }, text: `Valuation Breakdown - ${mat.name} (${mat.code})\n` },
    { text: `Total Stock: ${formatNum(cur, 4)} ${uomStr}${altTotalStr ? ` (${altTotalStr})` : ''}\n` },
    { text: `Total Excl. Tax: ₹${valWithoutTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n` },
    { text: `Tax Amount (GST): ₹${taxVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n` },
    { font: { bold: true }, text: `Total + Tax: ₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n` }
  ];
  if (Array.isArray(mat.contributingPOs) && mat.contributingPOs.length > 0) {
    noteTexts.push({ font: { bold: true }, text: `Contributing PO Lots (${mat.contributingPOs.length}):\n` });
    mat.contributingPOs.forEach(p => {
      const dt = p.poDate ? new Date(p.poDate).toLocaleDateString('en-GB') : '';
      noteTexts.push({
        text: `• ${p.poRef}${dt ? ` (${dt})` : ''}: ${p.allocatedQty} ${uomStr} @ ₹${Number(p.unitPrice).toFixed(2)} = ₹${Number(p.totalWithTax || (p.subtotal + (p.tax || 0))).toLocaleString('en-IN')}\n`
      });
    });
  }
  return { texts: noteTexts };
}

function addStandardHeaderBanners(ws, totalCols, title, subtitle, legendText = null) {
  const colLetter = getColumnLetter(totalCols);

  ws.mergeCells(`A1:${colLetter}1`);
  const r1 = ws.getCell('A1');
  r1.value = title;
  r1.font = { name: 'Segoe UI', size: 13.5, bold: true, color: { argb: COLORS.WHITE } };
  r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.NAVY_HEADER } };
  r1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  ws.getRow(1).height = 30;

  ws.mergeCells(`A2:${colLetter}2`);
  const r2 = ws.getCell('A2');
  r2.value = subtitle;
  r2.font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFE2E8F0' } };
  r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.INDIGO_BANNER } };
  r2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  ws.getRow(2).height = 24;

  ws.mergeCells(`A3:${colLetter}3`);
  const r3 = ws.getCell('A3');
  r3.value = legendText || 'COLOR GUIDE:  [GREEN] INWARD (IN)  |  [RED] OUTWARD (OUT)  |  [AMBER] IN-PROGRESS FLOOR WIP (Canonical Base & Alt UOM Normalized)  |  [INDIGO] PO SUPPLIER INVOICE DATE';
  r3.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: 'FF1E293B' } };
  r3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.LEGEND_BG } };
  r3.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  r3.border = {
    top: { style: 'thin', color: { argb: COLORS.BORDER_LIGHT } },
    bottom: { style: 'thin', color: { argb: COLORS.BORDER_DARK } }
  };
  ws.getRow(3).height = 24;

  ws.getRow(4).height = 8;
}

function triggerWorkbookDownload(workbook, prefix, period) {
  return workbook.xlsx.writeBuffer().then((buffer) => {
    const fileName = getFormattedExportFileName(prefix, period, 'xlsx');
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
    return fileName;
  });
}

function buildMatLookupMap(materials = []) {
  const map = new Map();
  materials.forEach((m) => {
    if (m.id) map.set(m.id, m);
    if (m.code) map.set(String(m.code).toUpperCase(), m);
  });
  return map;
}

/**
 * ──────────────────────────────────────────────────────────────────────────────
 * SHARED SHEET BUILDER 1: STOCK IN-OUT MATRIX (Base + Alt UOM + Green IN / Red OUT / Amber WIP)
 * ──────────────────────────────────────────────────────────────────────────────
 */
function buildStockInOutMatrixSheet(workbook, sheetName, { materials = [], matrixDates = [], matrixData = {}, period = 'all' }) {
  const wsMatrix = workbook.addWorksheet(sheetName, {
    views: [
      {
        state: 'frozen',
        xSplit: 4,
        ySplit: 5,
        topLeftCell: 'E6',
        showGridLines: true
      }
    ]
  });

  const totalCols = 13 + Math.max(1, matrixDates.length);
  const now = new Date();
  const subtitle = `Manufacturing Inventory Matrix (Base & Alternate UOM Synchronized) • Period: ${(period || 'all').toUpperCase()} • Items: ${materials.length} • Dates: ${matrixDates.length} • Generated: ${now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}`;
  addStandardHeaderBanners(wsMatrix, totalCols, 'RAW MATERIAL STOCK IN-OUT MOVEMENT MATRIX REPORT', subtitle);

  const headerRow = wsMatrix.getRow(5);
  headerRow.height = 32;

  const staticHeaders = [
    { title: 'RM Code', width: 13, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Category', width: 20, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Raw Material Name', width: 28, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Base / Alt UOM', width: 15, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Total Stock\n(Base + Alt)', width: 17, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Floor WIP\n(Base + Alt)', width: 17, align: 'right', hdrColor: COLORS.WIP_HDR },
    { title: 'Available Stock\n(Base + Alt)', width: 17, align: 'right', hdrColor: COLORS.ACCENT_GREEN_HDR },
    { title: `IN STK\n(${String(period).toUpperCase()})`, width: 15, align: 'right', hdrColor: COLORS.IN_HDR },
    { title: `OUT STK\n(${String(period).toUpperCase()})`, width: 15, align: 'right', hdrColor: COLORS.OUT_HDR },
    { title: 'OUT STK Amt\n(Incl. Tax ₹)', width: 16, align: 'right', hdrColor: COLORS.OUT_HDR },
    { title: 'Available Amt\n(Incl. Tax ₹)', width: 16, align: 'right', hdrColor: COLORS.ACCENT_GREEN_HDR },
    { title: 'Total Valuation\n(Incl. Tax ₹)', width: 18, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Latest Batch / PO', width: 24, align: 'left', hdrColor: COLORS.TABLE_HEADER }
  ];

  staticHeaders.forEach((h, idx) => {
    const colNum = idx + 1;
    const cell = headerRow.getCell(colNum);
    cell.value = h.title;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: h.hdrColor } };
    cell.alignment = { vertical: 'middle', horizontal: h.align, wrapText: true };
    cell.border = BORDERS.header;
    wsMatrix.getColumn(colNum).width = h.width;
  });

  matrixDates.forEach((dateStr, dIdx) => {
    const colNum = 14 + dIdx;
    const cell = headerRow.getCell(colNum);
    cell.value = dateStr;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.DATE_HEADER } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = BORDERS.header;
    wsMatrix.getColumn(colNum).width = 22;
  });

  let curRowIdx = 6;
  let sumTotalStock = 0;
  let sumWipStock = 0;
  let sumAvailableStock = 0;
  let sumPeriodIn = 0;
  let sumPeriodOut = 0;
  let sumOutAmt = 0;
  let sumAvailAmt = 0;
  let sumValuation = 0;
  let sumValuationWithoutTax = 0;
  const dateInSums = new Array(matrixDates.length).fill(0);
  const dateOutSums = new Array(matrixDates.length).fill(0);
  const dateWipSums = new Array(matrixDates.length).fill(0);

  materials.forEach((mat, mIdx) => {
    const row = wsMatrix.getRow(curRowIdx);
    const cur = Number(mat.currentStock || 0);
    const wip = Number(mat.inProgressStock || 0);
    const free = mat.availableStock !== undefined ? Number(mat.availableStock) : Math.max(0, cur - wip);
    const pIn = Number(mat.periodInQty || 0);
    const pOut = Number(mat.periodOutQty || 0);
    const { outAmount, availableAmount } = resolveRmExportAmounts(mat);
    const val = Number(mat.valuation !== undefined ? mat.valuation : (mat.valueWithTax || 0));
    const valWithoutTax = Number(mat.valueWithoutTax !== undefined ? mat.valueWithoutTax : val);
    const uomStr = cleanUOM(mat.uom);
    const factor = resolveMatFactor(mat);
    const uomLabel = (mat.hasAlternateUom && mat.alternateUom && factor > 1)
      ? `${uomStr}\n(1=${factor} ${cleanUOM(mat.alternateUom)})`
      : uomStr;

    sumTotalStock += cur;
    sumWipStock += wip;
    sumAvailableStock += free;
    sumPeriodIn += pIn;
    sumPeriodOut += pOut;
    sumOutAmt += outAmount;
    sumAvailAmt += availableAmount;
    sumValuation += val;
    sumValuationWithoutTax += valWithoutTax;

    const isEven = mIdx % 2 === 0;
    const defaultBg = isEven ? 'FFFFFFFF' : 'FFF8FAFC';

    const cCode = row.getCell(1);
    cCode.value = mat.code || '—';
    cCode.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0284C7' } };
    cCode.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    const cCat = row.getCell(2);
    cCat.value = mat.category || '—';
    cCat.font = { name: 'Segoe UI', size: 9, color: { argb: 'FF334155' } };
    cCat.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    const cName = row.getCell(3);
    cName.value = mat.name || '—';
    cName.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.TEXT_MAIN } };
    cName.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    const cUom = row.getCell(4);
    cUom.value = uomLabel;
    cUom.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.ALT_UOM_TEXT } };
    cUom.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    const cTot = row.getCell(5);
    cTot.value = formatBaseWithAlt(cur, mat);
    cTot.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.TEXT_MAIN } };
    cTot.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };

    const cWip = row.getCell(6);
    cWip.value = wip > 0 ? formatBaseWithAlt(wip, mat) : '0';
    cWip.font = { name: 'Segoe UI', size: 9.5, bold: wip > 0, color: { argb: wip > 0 ? COLORS.WIP_TEXT : COLORS.MUTED_TEXT } };
    if (wip > 0) cWip.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
    cWip.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };

    const cAvail = row.getCell(7);
    cAvail.value = formatBaseWithAlt(free, mat);
    cAvail.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
    cAvail.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };

    const cIn = row.getCell(8);
    cIn.value = pIn > 0 ? formatBaseWithAlt(pIn, mat) : '0';
    cIn.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    if (pIn > 0) {
      cIn.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
      cIn.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
    } else {
      cIn.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }

    const cOut = row.getCell(9);
    cOut.value = pOut > 0 ? formatBaseWithAlt(pOut, mat) : '0';
    cOut.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    if (pOut > 0) {
      cOut.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.OUT_TEXT } };
      cOut.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
    } else {
      cOut.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }

    const cOutAmt = row.getCell(10);
    cOutAmt.value = outAmount;
    cOutAmt.numFmt = '₹#,##0.00';
    cOutAmt.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    if (outAmount > 0) {
      cOutAmt.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.OUT_TEXT } };
      cOutAmt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
    } else {
      cOutAmt.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }

    const cAvailAmt = row.getCell(11);
    cAvailAmt.value = availableAmount;
    cAvailAmt.numFmt = '₹#,##0.00';
    cAvailAmt.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    if (availableAmount > 0) {
      cAvailAmt.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
      cAvailAmt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
    } else {
      cAvailAmt.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }

    const cVal = row.getCell(12);
    cVal.value = val;
    cVal.numFmt = '₹#,##0.00';
    cVal.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.TEXT_MAIN } };
    cVal.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    cVal.note = buildValuationCellNote(mat, cur, val, uomStr);

    const refParts = [];
    if (mat.poReferenceNo) refParts.push(`PO: ${mat.poReferenceNo}`);
    if (mat.lastIn?.batch) refParts.push(`Lot: ${mat.lastIn.batch}`);
    const cRef = row.getCell(13);
    cRef.value = refParts.length > 0 ? refParts.join('\n') : '—';
    cRef.font = { name: 'Segoe UI', size: 8.5, color: { argb: 'FF334155' } };
    cRef.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    matrixDates.forEach((dStr, dIdx) => {
      const colNum = 14 + dIdx;
      const cell = row.getCell(colNum);
      const cData = matrixData[mat.id]?.[dStr] || { inQty: 0, outQty: 0, wipQty: 0, wipProductionNos: [], transactions: [] };
      const hasIn = cData.inQty > 0;
      const hasOut = cData.outQty > 0;
      const hasWip = (cData.wipQty || 0) > 0;

      dateInSums[dIdx] += cData.inQty || 0;
      dateOutSums[dIdx] += cData.outQty || 0;
      dateWipSums[dIdx] += cData.wipQty || 0;

      const cellLines = [];
      if (hasIn) {
        const altIn = formatAltQty(cData.inQty, mat);
        cellLines.push(`+${formatNum(cData.inQty, 4)} ${uomStr}${altIn ? ` (${altIn})` : ''} IN`);
      }
      if (hasOut) {
        const altOut = formatAltQty(cData.outQty, mat);
        cellLines.push(`-${formatNum(cData.outQty, 4)} ${uomStr}${altOut ? ` (${altOut})` : ''} OUT`);
      }
      if (hasWip) {
        const altWip = formatAltQty(cData.wipQty, mat);
        const wipNos = Array.isArray(cData.wipProductionNos) && cData.wipProductionNos.length > 0
          ? ` [${cData.wipProductionNos.join(', ')}]`
          : '';
        cellLines.push(`WIP: ${altWip || `${formatNum(cData.wipQty, 4)} ${uomStr}`}${altWip ? ` (${formatNum(cData.wipQty, 4)} ${uomStr})` : ''}${wipNos}`);
      }

      if (cellLines.length > 0) {
        cell.value = cellLines.join('\n');
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        if (hasWip && !hasIn && !hasOut) {
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.WIP_TEXT } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
        } else if (hasIn && !hasOut && !hasWip) {
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.IN_TEXT } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
        } else if (hasOut && !hasIn && !hasWip) {
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.OUT_TEXT } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
        } else {
          cell.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.BOTH_TEXT } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.BOTH_FILL } };
        }
      } else {
        cell.value = '—';
        cell.font = { name: 'Segoe UI', size: 9, color: { argb: 'FFCBD5E1' } };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }

      if (cData.transactions && cData.transactions.length > 0) {
        const noteLines = cData.transactions.map(t => {
          const parts = [];
          const flowSym = t.flow === 'IN' ? '+' : (t.flow === 'IN_PROGRESS' ? 'WIP ' : '-');
          const altTx = formatAltQty(t.quantity, mat);
          parts.push(`${flowSym}${formatNum(t.quantity, 4)} ${uomStr}${altTx ? ` (${altTx})` : ''} (${t.typeLabel || t.type})`);
          const poNo = t.poReferenceNo || t.poNumber || (t.type === 'PO_PROCUREMENT' ? t.referenceNo : null);
          if (poNo && poNo !== '—') parts.push(`PO: ${poNo}`);
          if (t.supplierInvoiceNo) parts.push(`Inv: ${t.supplierInvoiceNo}`);
          if (t.supplierInvoiceDate) parts.push(`InvDate: ${formatShortDate(t.supplierInvoiceDate)}`);
          if (t.batchNumber && t.batchNumber !== '—') parts.push(`Lot: ${t.batchNumber}`);
          return parts.join(' | ');
        });
        cell.note = noteLines.join('\n');
      }
    });

    row.eachCell({ includeEmpty: true }, (c, idx) => {
      c.border = BORDERS.thin;
      if (!c.fill && idx <= totalCols) {
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: defaultBg } };
      }
    });

    curRowIdx++;
  });

  // Totals Row
  const totRow = wsMatrix.getRow(curRowIdx);
  totRow.height = 28;
  wsMatrix.mergeCells(`A${curRowIdx}:D${curRowIdx}`);
  totRow.getCell(1).value = `GRAND TOTALS (${materials.length} RAW MATERIALS)`;
  totRow.getCell(1).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };

  totRow.getCell(5).value = Number(sumTotalStock.toFixed(3));
  totRow.getCell(5).numFmt = '#,##0.###';
  totRow.getCell(5).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(6).value = Number(sumWipStock.toFixed(3));
  totRow.getCell(6).numFmt = '#,##0.###';
  totRow.getCell(6).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.WIP_TEXT } };
  totRow.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
  totRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(7).value = Number(sumAvailableStock.toFixed(3));
  totRow.getCell(7).numFmt = '#,##0.###';
  totRow.getCell(7).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.IN_TEXT } };
  totRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(8).value = Number(sumPeriodIn.toFixed(3));
  totRow.getCell(8).numFmt = '#,##0.###';
  totRow.getCell(8).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.IN_TEXT } };
  totRow.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
  totRow.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(9).value = Number(sumPeriodOut.toFixed(3));
  totRow.getCell(9).numFmt = '#,##0.###';
  totRow.getCell(9).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.OUT_TEXT } };
  totRow.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
  totRow.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(10).value = Number(sumOutAmt.toFixed(2));
  totRow.getCell(10).numFmt = '₹#,##0.00';
  totRow.getCell(10).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.OUT_TEXT } };
  totRow.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
  totRow.getCell(10).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(11).value = Number(sumAvailAmt.toFixed(2));
  totRow.getCell(11).numFmt = '₹#,##0.00';
  totRow.getCell(11).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.IN_TEXT } };
  totRow.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
  totRow.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(12).value = sumValuation;
  totRow.getCell(12).numFmt = '₹#,##0.00';
  totRow.getCell(12).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(12).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(13).value = `Excl.Tax ₹${sumValuationWithoutTax.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  totRow.getCell(13).font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.MUTED_TEXT } };
  totRow.getCell(13).alignment = { vertical: 'middle', horizontal: 'left' };

  matrixDates.forEach((_, dIdx) => {
    const c = totRow.getCell(14 + dIdx);
    const parts = [];
    if (dateInSums[dIdx] > 0) parts.push(`+${formatNum(dateInSums[dIdx], 3)} IN`);
    if (dateOutSums[dIdx] > 0) parts.push(`-${formatNum(dateOutSums[dIdx], 3)} OUT`);
    if (dateWipSums[dIdx] > 0) parts.push(`WIP ${formatNum(dateWipSums[dIdx], 3)}`);
    c.value = parts.length > 0 ? parts.join('\n') : '—';
    c.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.NAVY_HEADER } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });

  totRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = BORDERS.totals;
    if (!cell.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TOTALS_BG } };
  });

  autoFitAndWrapWorksheet(wsMatrix, { headerRowIdx: 5, minWidth: 11, maxWidth: 36, minRowHeight: 24 });
}

/**
 * ──────────────────────────────────────────────────────────────────────────────
 * SHARED SHEET BUILDER 2: RM MASTER SUMMARY (Includes Alternate UOM + WIP Columns)
 * ──────────────────────────────────────────────────────────────────────────────
 */
function buildMasterSummarySheet(workbook, sheetName, { materials = [], period = 'all' }) {
  const ws = workbook.addWorksheet(sheetName, {
    views: [
      {
        state: 'frozen',
        xSplit: 4,
        ySplit: 5,
        topLeftCell: 'E6',
        showGridLines: true
      }
    ]
  });

  const now = new Date();
  const subtitle = `Master RM Summary (Base + Alternate UOM & WIP Synced) • Period: ${(period || 'all').toUpperCase()} • Items: ${materials.length} • Generated: ${now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}`;
  addStandardHeaderBanners(ws, 20, 'RAW MATERIAL MASTER STOCK SUMMARY REPORT', subtitle);

  const headerRow = ws.getRow(5);
  headerRow.height = 30;
  const headers = [
    { title: 'RM Code', width: 13, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Raw Material Name', width: 28, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Category', width: 20, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Base / Alt UOM', width: 15, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Total Stock\n(Base)', width: 14, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Total Stock\n(Alt UOM)', width: 16, align: 'right', hdrColor: COLORS.INDIGO_BANNER },
    { title: 'Floor WIP\n(Base)', width: 14, align: 'right', hdrColor: COLORS.WIP_HDR },
    { title: 'Floor WIP\n(Alt UOM)', width: 16, align: 'right', hdrColor: COLORS.WIP_HDR },
    { title: 'Available Stock\n(Base)', width: 15, align: 'right', hdrColor: COLORS.ACCENT_GREEN_HDR },
    { title: 'Available Stock\n(Alt UOM)', width: 16, align: 'right', hdrColor: COLORS.ACCENT_GREEN_HDR },
    { title: `IN STK\n(${String(period).toUpperCase()})`, width: 14, align: 'right', hdrColor: COLORS.IN_HDR },
    { title: `OUT STK\n(${String(period).toUpperCase()})`, width: 14, align: 'right', hdrColor: COLORS.OUT_HDR },
    { title: 'OUT STK Amt\n(Incl. Tax ₹)', width: 16, align: 'right', hdrColor: COLORS.OUT_HDR },
    { title: 'Available Amt\n(Incl. Tax ₹)', width: 16, align: 'right', hdrColor: COLORS.ACCENT_GREEN_HDR },
    { title: 'Net Flow', width: 13, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Std Rate (₹)', width: 14, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Total Valuation (₹)', width: 18, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Latest PO Ref', width: 16, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Latest Batch / Ref', width: 24, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Quality Decision & Audit', width: 20, align: 'center', hdrColor: COLORS.TABLE_HEADER }
  ];

  headers.forEach((h, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = h.title;
    c.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: h.hdrColor } };
    c.alignment = { vertical: 'middle', horizontal: h.align, wrapText: true };
    c.border = BORDERS.header;
    ws.getColumn(idx + 1).width = h.width;
  });

  let curRowIdx = 6;
  let sumTotal = 0;
  let sumWip = 0;
  let sumAvail = 0;
  let sumIn = 0;
  let sumOut = 0;
  let sumOutAmt = 0;
  let sumAvailAmt = 0;
  let sumVal = 0;

  materials.forEach((mat, mIdx) => {
    const row = ws.getRow(curRowIdx);
    const cur = Number(mat.currentStock || 0);
    const wip = Number(mat.inProgressStock || 0);
    const free = mat.availableStock !== undefined ? Number(mat.availableStock) : Math.max(0, cur - wip);
    const pIn = Number(mat.periodInQty || 0);
    const pOut = Number(mat.periodOutQty || 0);
    const { outAmount, availableAmount } = resolveRmExportAmounts(mat);
    const net = pIn - pOut;
    const val = Number(mat.valuation !== undefined ? mat.valuation : (mat.valueWithTax || 0));
    const uomStr = cleanUOM(mat.uom);
    const factor = resolveMatFactor(mat);
    const uomLabel = (mat.hasAlternateUom && mat.alternateUom && factor > 1)
      ? `${uomStr} / ${cleanUOM(mat.alternateUom)} (${factor})`
      : uomStr;

    sumTotal += cur;
    sumWip += wip;
    sumAvail += free;
    sumIn += pIn;
    sumOut += pOut;
    sumOutAmt += outAmount;
    sumAvailAmt += availableAmount;
    sumVal += val;

    const isEven = mIdx % 2 === 0;
    const defaultBg = isEven ? 'FFFFFFFF' : 'FFF8FAFC';

    row.getCell(1).value = mat.code || '—';
    row.getCell(1).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0284C7' } };
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(2).value = mat.name || '—';
    row.getCell(2).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.TEXT_MAIN } };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.getCell(3).value = mat.category || '—';
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.getCell(4).value = uomLabel;
    row.getCell(4).font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.ALT_UOM_TEXT } };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    row.getCell(5).value = cur;
    row.getCell(5).numFmt = '#,##0.###';
    row.getCell(5).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(6).value = formatAltQty(cur, mat) || '—';
    row.getCell(6).font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.ALT_UOM_TEXT } };
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

    const cWip = row.getCell(7);
    cWip.value = wip;
    cWip.numFmt = '#,##0.###';
    cWip.font = { name: 'Segoe UI', size: 9.5, bold: wip > 0, color: { argb: wip > 0 ? COLORS.WIP_TEXT : COLORS.MUTED_TEXT } };
    if (wip > 0) cWip.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
    cWip.alignment = { vertical: 'middle', horizontal: 'right' };

    const cWipAlt = row.getCell(8);
    cWipAlt.value = wip > 0 ? (formatAltQty(wip, mat) || `${formatNum(wip, 4)} ${uomStr}`) : '—';
    cWipAlt.font = { name: 'Segoe UI', size: 9, bold: wip > 0, color: { argb: wip > 0 ? COLORS.WIP_TEXT : COLORS.MUTED_TEXT } };
    if (wip > 0) cWipAlt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
    cWipAlt.alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(9).value = free;
    row.getCell(9).numFmt = '#,##0.###';
    row.getCell(9).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(10).value = formatAltQty(free, mat) || '—';
    row.getCell(10).font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.IN_TEXT } };
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'right' };

    const cIn = row.getCell(11);
    cIn.value = pIn;
    cIn.numFmt = '#,##0.###';
    cIn.alignment = { vertical: 'middle', horizontal: 'right' };
    if (pIn > 0) {
      cIn.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
      cIn.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
    }

    const cOut = row.getCell(12);
    cOut.value = pOut;
    cOut.numFmt = '#,##0.###';
    cOut.alignment = { vertical: 'middle', horizontal: 'right' };
    if (pOut > 0) {
      cOut.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.OUT_TEXT } };
      cOut.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
    }

    const cOutAmt = row.getCell(13);
    cOutAmt.value = outAmount;
    cOutAmt.numFmt = '₹#,##0.00';
    cOutAmt.alignment = { vertical: 'middle', horizontal: 'right' };
    if (outAmount > 0) {
      cOutAmt.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.OUT_TEXT } };
      cOutAmt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
    } else {
      cOutAmt.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }

    const cAvailAmt = row.getCell(14);
    cAvailAmt.value = availableAmount;
    cAvailAmt.numFmt = '₹#,##0.00';
    cAvailAmt.alignment = { vertical: 'middle', horizontal: 'right' };
    if (availableAmount > 0) {
      cAvailAmt.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
      cAvailAmt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
    } else {
      cAvailAmt.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }

    const cNet = row.getCell(15);
    cNet.value = net;
    cNet.numFmt = '+#,##0.###;-#,##0.###;0';
    cNet.alignment = { vertical: 'middle', horizontal: 'right' };
    if (net > 0) cNet.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
    else if (net < 0) cNet.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.OUT_TEXT } };

    row.getCell(16).value = Number(mat.ratePerUnit || 0);
    row.getCell(16).numFmt = '₹#,##0.00';
    row.getCell(16).alignment = { vertical: 'middle', horizontal: 'right' };

    const cVal = row.getCell(17);
    cVal.value = val;
    cVal.numFmt = '₹#,##0.00';
    cVal.font = { name: 'Segoe UI', size: 9.5, bold: true };
    cVal.alignment = { vertical: 'middle', horizontal: 'right' };
    cVal.note = buildValuationCellNote(mat, cur, val, uomStr);

    row.getCell(18).value = mat.poReferenceNo || '—';
    row.getCell(18).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(19).value = mat.lastIn?.batch || mat.lastOut?.ref || '—';
    row.getCell(19).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    const cQc = row.getCell(20);
    cQc.value = mat.hasLabRejection ? `LAB REJECTED (${mat.labRejectedQty || 0})` : (wip > 0 ? 'QC PASSED • WIP ACTIVE' : 'QC PASSED');
    cQc.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: mat.hasLabRejection ? COLORS.OUT_TEXT : COLORS.IN_TEXT } };
    cQc.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = BORDERS.thin;
      if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: defaultBg } };
    });

    curRowIdx++;
  });

  // Summary Totals Row
  const totRow = ws.getRow(curRowIdx);
  totRow.height = 26;
  ws.mergeCells(`A${curRowIdx}:D${curRowIdx}`);
  totRow.getCell(1).value = `GRAND TOTALS (${materials.length} RAW MATERIALS)`;
  totRow.getCell(1).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };

  [
    [5, sumTotal, COLORS.NAVY_HEADER, null],
    [7, sumWip, COLORS.WIP_TEXT, COLORS.WIP_FILL],
    [9, sumAvail, COLORS.IN_TEXT, null],
    [11, sumIn, COLORS.IN_TEXT, COLORS.IN_FILL],
    [12, sumOut, COLORS.OUT_TEXT, COLORS.OUT_FILL]
  ].forEach(([colIdx, num, txtClr, bgClr]) => {
    const c = totRow.getCell(colIdx);
    c.value = Number(num.toFixed(3));
    c.numFmt = '#,##0.###';
    c.font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: txtClr } };
    if (bgClr) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgClr } };
    c.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  totRow.getCell(13).value = Number(sumOutAmt.toFixed(2));
  totRow.getCell(13).numFmt = '₹#,##0.00';
  totRow.getCell(13).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.OUT_TEXT } };
  totRow.getCell(13).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
  totRow.getCell(13).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(14).value = Number(sumAvailAmt.toFixed(2));
  totRow.getCell(14).numFmt = '₹#,##0.00';
  totRow.getCell(14).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.IN_TEXT } };
  totRow.getCell(14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
  totRow.getCell(14).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(17).value = sumVal;
  totRow.getCell(17).numFmt = '₹#,##0.00';
  totRow.getCell(17).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(17).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.eachCell({ includeEmpty: true }, (c) => {
    c.border = BORDERS.totals;
    if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TOTALS_BG } };
  });

  autoFitAndWrapWorksheet(ws, { headerRowIdx: 5, minWidth: 11, maxWidth: 34, minRowHeight: 22 });
}

/**
 * ──────────────────────────────────────────────────────────────────────────────
 * SHARED SHEET BUILDER 3: CHRONOLOGICAL DATE-WISE LEDGER (Includes WIP & Alt UOM)
 * ──────────────────────────────────────────────────────────────────────────────
 */
function buildChronologicalLedgerSheet(workbook, sheetName, { transactions = [], materials = [], period = 'all' }) {
  const matMap = buildMatLookupMap(materials);
  const validTransactions = filterOutDraftTransactions(transactions, { excludeWip: false });

  const ws = workbook.addWorksheet(sheetName, {
    views: [
      {
        state: 'frozen',
        xSplit: 0,
        ySplit: 5,
        topLeftCell: 'A6',
        showGridLines: true
      }
    ]
  });

  const now = new Date();
  const subtitle = `Chronological Raw Material Movement Audit (IN / OUT / WIP + Alt UOM) • Period: ${(period || 'all').toUpperCase()} • Entries: ${validTransactions.length} • Generated: ${now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}`;
  addStandardHeaderBanners(ws, 18, 'CHRONOLOGICAL RAW MATERIAL IN-OUT & WIP AUDIT LEDGER', subtitle);

  const headerRow = ws.getRow(5);
  headerRow.height = 30;
  const headers = [
    { title: 'Date', width: 13, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Flow', width: 13, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Movement Type', width: 22, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'RM Code', width: 13, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Raw Material Name', width: 28, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Inward (IN)', width: 14, align: 'right', hdrColor: COLORS.IN_HDR },
    { title: 'Out / WIP Qty', width: 15, align: 'right', hdrColor: COLORS.OUT_HDR },
    { title: 'UOM', width: 9, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Alt UOM Equiv', width: 16, align: 'right', hdrColor: COLORS.INDIGO_BANNER },
    { title: 'Unit Rate (₹)', width: 13, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Amount (₹)', width: 15, align: 'right', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Document Ref', width: 18, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'PO Reference', width: 15, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Supplier Inv / Prod Date', width: 18, align: 'center', hdrColor: 'FF3730A3' },
    { title: 'Batch / Lot No', width: 24, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Quality Decision', width: 16, align: 'center', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Party / Supplier / Product', width: 26, align: 'left', hdrColor: COLORS.TABLE_HEADER },
    { title: 'Audit Notes', width: 32, align: 'left', hdrColor: COLORS.TABLE_HEADER }
  ];

  headers.forEach((h, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = h.title;
    c.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: h.hdrColor } };
    c.alignment = { vertical: 'middle', horizontal: h.align, wrapText: true };
    c.border = BORDERS.header;
    ws.getColumn(idx + 1).width = h.width;
  });

  let curRowIdx = 6;
  let sumInQty = 0;
  let sumOutQty = 0;
  let sumWipQty = 0;
  let sumAmount = 0;

  validTransactions.forEach((tx, tIdx) => {
    const row = ws.getRow(curRowIdx);
    const isIN = tx.flow === 'IN';
    const isWIP = tx.isInProgress || tx.flow === 'IN_PROGRESS';
    const q = Number(tx.quantity || 0);
    const amt = Number(tx.amount || 0);
    if (isIN) sumInQty += q;
    else if (isWIP) sumWipQty += q;
    else sumOutQty += q;
    sumAmount += amt;

    const mat = matMap.get(tx.rawMaterialId) || matMap.get(String(tx.rawMaterialCode || '').toUpperCase());
    const altEquiv = formatAltQty(q, mat);
    const isEven = tIdx % 2 === 0;
    const defaultBg = isEven ? 'FFFFFFFF' : 'FFF8FAFC';

    row.getCell(1).value = formatShortDate(tx.date);
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };

    const cFlow = row.getCell(2);
    cFlow.value = isWIP ? 'WIP' : (tx.flow || '—');
    cFlow.font = {
      name: 'Segoe UI',
      size: 9.5,
      bold: true,
      color: { argb: isIN ? COLORS.IN_TEXT : (isWIP ? COLORS.WIP_TEXT : COLORS.OUT_TEXT) }
    };
    cFlow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isIN ? COLORS.IN_FILL : (isWIP ? COLORS.WIP_FILL : COLORS.OUT_FILL) }
    };
    cFlow.alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(3).value = tx.typeLabel || tx.type || '—';
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.getCell(4).value = tx.rawMaterialCode || '—';
    row.getCell(4).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0284C7' } };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(5).value = tx.rawMaterialName || '—';
    row.getCell(5).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    const cInQ = row.getCell(6);
    if (isIN) {
      cInQ.value = q;
      cInQ.numFmt = '#,##0.###';
      cInQ.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
      cInQ.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
    } else {
      cInQ.value = '—';
      cInQ.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }
    cInQ.alignment = { vertical: 'middle', horizontal: 'right' };

    const cOutQ = row.getCell(7);
    if (!isIN) {
      cOutQ.value = q;
      cOutQ.numFmt = '#,##0.###';
      cOutQ.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: isWIP ? COLORS.WIP_TEXT : COLORS.OUT_TEXT } };
      cOutQ.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isWIP ? COLORS.WIP_FILL : COLORS.OUT_FILL } };
    } else {
      cOutQ.value = '—';
      cOutQ.font = { name: 'Segoe UI', size: 9, color: { argb: COLORS.MUTED_TEXT } };
    }
    cOutQ.alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(8).value = cleanUOM(tx.uom);
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(9).value = altEquiv ? `${altEquiv}${isWIP ? ' WIP' : ''}` : '—';
    row.getCell(9).font = { name: 'Segoe UI', size: 9, bold: Boolean(altEquiv), color: { argb: isWIP ? COLORS.WIP_TEXT : COLORS.ALT_UOM_TEXT } };
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(10).value = Number(tx.rate || 0);
    row.getCell(10).numFmt = '₹#,##0.00';
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(11).value = amt;
    row.getCell(11).numFmt = '₹#,##0.00';
    row.getCell(11).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(12).value = tx.referenceNo || '—';
    row.getCell(12).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    row.getCell(13).value = tx.poReferenceNo || '—';
    row.getCell(13).alignment = { vertical: 'middle', horizontal: 'center' };

    const cInv = row.getCell(14);
    const dispDate = tx.supplierInvoiceDate || tx.productionDate;
    cInv.value = dispDate ? formatShortDate(dispDate) : '—';
    if (tx.productionDate && !tx.supplierInvoiceDate) {
      cInv.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.WIP_TEXT } };
      cInv.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
    } else if (tx.supplierInvoiceDate) {
      cInv.font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.INV_BADGE_TEXT } };
      cInv.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.INV_BADGE_FILL } };
    }
    cInv.alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(15).value = tx.batchNumber || '—';
    row.getCell(15).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    row.getCell(16).value = tx.isLabRejected ? 'LAB REJECTED' : (tx.labStatus || 'PASSED');
    row.getCell(16).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    row.getCell(17).value = tx.partyName || '—';
    row.getCell(17).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.getCell(18).value = tx.compositeComment || tx.notes || '—';
    row.getCell(18).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = BORDERS.thin;
      if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: defaultBg } };
    });

    curRowIdx++;
  });

  const totRow = ws.getRow(curRowIdx);
  totRow.height = 26;
  ws.mergeCells(`A${curRowIdx}:E${curRowIdx}`);
  totRow.getCell(1).value = `GRAND TOTALS (${validTransactions.length} MOVEMENTS • WIP: ${formatNum(sumWipQty, 3)})`;
  totRow.getCell(1).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };

  totRow.getCell(6).value = Number(sumInQty.toFixed(3));
  totRow.getCell(6).numFmt = '#,##0.###';
  totRow.getCell(6).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.IN_TEXT } };
  totRow.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
  totRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(7).value = Number((sumOutQty + sumWipQty).toFixed(3));
  totRow.getCell(7).numFmt = '#,##0.###';
  totRow.getCell(7).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.OUT_TEXT } };
  totRow.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.OUT_FILL } };
  totRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.getCell(11).value = sumAmount;
  totRow.getCell(11).numFmt = '₹#,##0.00';
  totRow.getCell(11).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.eachCell({ includeEmpty: true }, (c) => {
    c.border = BORDERS.totals;
    if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TOTALS_BG } };
  });

  autoFitAndWrapWorksheet(ws, { headerRowIdx: 5, minWidth: 10, maxWidth: 38, minRowHeight: 22 });
}

/**
 * ──────────────────────────────────────────────────────────────────────────────
 * SHARED SHEET BUILDER 4: PO SUPPLIER INVOICE AUDIT SHEET (Base + Alt UOM)
 * ──────────────────────────────────────────────────────────────────────────────
 */
function buildSupplierInvoiceAuditSheet(workbook, sheetName, { transactions = [], materials = [] }) {
  const matMap = buildMatLookupMap(materials);
  const validAll = filterOutDraftTransactions(transactions, { excludeWip: false });
  const inwardTxs = validAll.filter((t) => t.flow === 'IN');

  const wsInv = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }]
  });

  wsInv.mergeCells('A1:Q1');
  wsInv.getCell('A1').value = 'PO SUPPLIER INVOICE AUDIT & INWARD RECONCILIATION';
  wsInv.getCell('A1').font = { name: 'Segoe UI', size: 13.5, bold: true, color: { argb: COLORS.WHITE } };
  wsInv.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.NAVY_HEADER } };
  wsInv.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsInv.getRow(1).height = 28;

  wsInv.mergeCells('A2:Q2');
  wsInv.getCell('A2').value = `Tracking PO Supplier Invoice Dates, Gate GRN Receipts & Vendor Compliance (Base + Alt UOM) • Receipts: ${inwardTxs.length}`;
  wsInv.getCell('A2').font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFE2E8F0' } };
  wsInv.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.INDIGO_BANNER } };
  wsInv.getCell('A2').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsInv.getRow(2).height = 22;
  wsInv.getRow(3).height = 8;

  const invHdrRow = wsInv.getRow(4);
  invHdrRow.height = 28;
  const invCols = [
    { title: 'Movement Date', width: 14, align: 'center' },
    { title: 'Supplier Inv Date', width: 18, align: 'center' },
    { title: 'Supplier Inv No', width: 18, align: 'left' },
    { title: 'RM Code', width: 13, align: 'center' },
    { title: 'Raw Material Name', width: 28, align: 'left' },
    { title: 'Category', width: 20, align: 'left' },
    { title: 'Inward Qty (Base)', width: 15, align: 'right' },
    { title: 'Alt UOM Equiv', width: 16, align: 'right' },
    { title: 'UOM', width: 9, align: 'center' },
    { title: 'PO Reference', width: 15, align: 'center' },
    { title: 'GRN / Ref No', width: 18, align: 'center' },
    { title: 'Batch / Lot No', width: 24, align: 'center' },
    { title: 'Unit Rate (₹)', width: 13, align: 'right' },
    { title: 'Item Total (₹)', width: 15, align: 'right' },
    { title: 'Quality Status', width: 16, align: 'center' },
    { title: 'Supplier / Vendor', width: 24, align: 'left' },
    { title: 'Received By', width: 16, align: 'left' }
  ];

  invCols.forEach((col, cIdx) => {
    const cell = invHdrRow.getCell(cIdx + 1);
    cell.value = col.title;
    cell.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TABLE_HEADER } };
    cell.alignment = { vertical: 'middle', horizontal: col.align, wrapText: true };
    cell.border = BORDERS.header;
    wsInv.getColumn(cIdx + 1).width = col.width;
  });

  let invRowIdx = 5;
  let sumInQty = 0;
  let sumInVal = 0;

  inwardTxs.forEach((tx, tIdx) => {
    const row = wsInv.getRow(invRowIdx);
    const defaultBg = tIdx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    const q = Number(tx.quantity || 0);
    const a = Number(tx.amount || 0);
    sumInQty += q;
    sumInVal += a;

    const mat = matMap.get(tx.rawMaterialId) || matMap.get(String(tx.rawMaterialCode || '').toUpperCase());
    const altEquiv = formatAltQty(q, mat);

    row.getCell(1).value = formatShortDate(tx.date);
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };

    const cInvDate = row.getCell(2);
    cInvDate.value = tx.supplierInvoiceDate ? formatShortDate(tx.supplierInvoiceDate) : (tx.date ? formatShortDate(tx.date) : '—');
    cInvDate.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.INV_BADGE_TEXT } };
    cInvDate.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.INV_BADGE_FILL } };
    cInvDate.alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(3).value = tx.supplierInvoiceNo || '—';
    row.getCell(4).value = tx.rawMaterialCode || '—';
    row.getCell(4).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0284C7' } };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(5).value = tx.rawMaterialName || '—';
    row.getCell(5).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(6).value = tx.category || '—';

    const cQty = row.getCell(7);
    cQty.value = q;
    cQty.numFmt = '#,##0.###';
    cQty.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.IN_TEXT } };
    cQty.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
    cQty.alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(8).value = altEquiv || '—';
    row.getCell(8).font = { name: 'Segoe UI', size: 9, bold: Boolean(altEquiv), color: { argb: COLORS.ALT_UOM_TEXT } };
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(9).value = cleanUOM(tx.uom);
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(10).value = tx.poReferenceNo || tx.referenceNo || '—';
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(11).value = tx.referenceNo || tx.grnId || '—';
    row.getCell(11).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(12).value = tx.batchNumber || '—';
    row.getCell(12).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    row.getCell(13).value = Number(tx.rate || 0);
    row.getCell(13).numFmt = '₹#,##0.00';
    row.getCell(13).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(14).value = a;
    row.getCell(14).numFmt = '₹#,##0.00';
    row.getCell(14).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(14).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(15).value = tx.isLabRejected ? 'LAB REJECTED' : (tx.labStatus || 'PASSED');
    row.getCell(15).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(16).value = tx.partyName || '—';
    row.getCell(17).value = tx.user || '—';

    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = BORDERS.thin;
      if (!cell.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: defaultBg } };
    });

    invRowIdx++;
  });

  const invTotRow = wsInv.getRow(invRowIdx);
  invTotRow.height = 24;
  wsInv.mergeCells(`A${invRowIdx}:F${invRowIdx}`);
  invTotRow.getCell(1).value = `TOTAL INWARD RECEIPTS (${inwardTxs.length})`;
  invTotRow.getCell(1).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  invTotRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };

  invTotRow.getCell(7).value = Number(sumInQty.toFixed(3));
  invTotRow.getCell(7).numFmt = '#,##0.###';
  invTotRow.getCell(7).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.IN_TEXT } };
  invTotRow.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.IN_FILL } };
  invTotRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };

  invTotRow.getCell(14).value = sumInVal;
  invTotRow.getCell(14).numFmt = '₹#,##0.00';
  invTotRow.getCell(14).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  invTotRow.getCell(14).alignment = { vertical: 'middle', horizontal: 'right' };

  invTotRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = BORDERS.totals;
    if (!cell.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TOTALS_BG } };
  });

  autoFitAndWrapWorksheet(wsInv, { headerRowIdx: 4, minWidth: 10, maxWidth: 36, minRowHeight: 22 });
}

/**
 * ──────────────────────────────────────────────────────────────────────────────
 * SHARED SHEET BUILDER 5: FLOOR WIP ALLOCATIONS (Dedicated In-Progress WIP Sheet)
 * ──────────────────────────────────────────────────────────────────────────────
 */
function buildFloorWipSheet(workbook, sheetName, { materials = [], transactions = [] }) {
  const matMap = buildMatLookupMap(materials);
  const wipTxs = (transactions || []).filter((t) => t.isInProgress || t.flow === 'IN_PROGRESS');

  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }]
  });

  ws.mergeCells('A1:L1');
  ws.getCell('A1').value = 'FLOOR WORK-IN-PROGRESS (WIP) RAW MATERIAL ALLOCATIONS';
  ws.getCell('A1').font = { name: 'Segoe UI', size: 13.5, bold: true, color: { argb: COLORS.WHITE } };
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_HDR } };
  ws.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:L2');
  ws.getCell('A2').value = `Active Production Allocations Normalized to Canonical Base + Alternate UOM (e.g. 0.3 Kg = 300 gm) • WIP Lines: ${wipTxs.length}`;
  ws.getCell('A2').font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: COLORS.TEXT_MAIN } };
  ws.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
  ws.getCell('A2').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;
  ws.getRow(3).height = 8;

  const hdrRow = ws.getRow(4);
  hdrRow.height = 28;
  const cols = [
    { title: 'Start Date', width: 13, align: 'center' },
    { title: 'Production No', width: 20, align: 'center' },
    { title: 'RM Code', width: 13, align: 'center' },
    { title: 'Raw Material Name', width: 28, align: 'left' },
    { title: 'Base UOM', width: 10, align: 'center' },
    { title: 'WIP Qty (Base)', width: 15, align: 'right' },
    { title: 'WIP Qty (Alt UOM)', width: 18, align: 'right' },
    { title: 'RM Lot / Batch', width: 26, align: 'center' },
    { title: 'Target Product / Stage', width: 28, align: 'left' },
    { title: 'Rate (₹)', width: 13, align: 'right' },
    { title: 'WIP Value (₹)', width: 15, align: 'right' },
    { title: 'Audit Comment', width: 34, align: 'left' }
  ];

  cols.forEach((col, idx) => {
    const c = hdrRow.getCell(idx + 1);
    c.value = col.title;
    c.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TABLE_HEADER } };
    c.alignment = { vertical: 'middle', horizontal: col.align, wrapText: true };
    c.border = BORDERS.header;
    ws.getColumn(idx + 1).width = col.width;
  });

  let rIdx = 5;
  let sumBaseWip = 0;
  let sumWipVal = 0;

  wipTxs.forEach((tx, idx) => {
    const row = ws.getRow(rIdx);
    const defaultBg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFFFFBEB';
    const mat = matMap.get(tx.rawMaterialId) || matMap.get(String(tx.rawMaterialCode || '').toUpperCase());
    const q = Number(tx.quantity || 0);
    const val = Number(tx.amount || 0);
    sumBaseWip += q;
    sumWipVal += val;
    const altStr = formatAltQty(q, mat);

    row.getCell(1).value = formatShortDate(tx.date);
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(2).value = tx.productionNo || tx.referenceNo || '—';
    row.getCell(2).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WIP_TEXT } };
    row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(3).value = tx.rawMaterialCode || '—';
    row.getCell(3).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0284C7' } };
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(4).value = tx.rawMaterialName || '—';
    row.getCell(4).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(5).value = cleanUOM(tx.uom || mat?.uom);
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(6).value = q;
    row.getCell(6).numFmt = '#,##0.###';
    row.getCell(6).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(7).value = altStr || '—';
    row.getCell(7).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.ALT_UOM_TEXT } };
    row.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(8).value = tx.batchNumber || 'Floor Allocation';
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    row.getCell(9).value = tx.partyName || '—';
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.getCell(10).value = Number(tx.rate || 0);
    row.getCell(10).numFmt = '₹#,##0.00';
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(11).value = val;
    row.getCell(11).numFmt = '₹#,##0.00';
    row.getCell(11).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };

    row.getCell(12).value = tx.compositeComment || tx.notes || '—';
    row.getCell(12).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = BORDERS.thin;
      if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: defaultBg } };
    });
    rIdx++;
  });

  const totRow = ws.getRow(rIdx);
  totRow.height = 24;
  ws.mergeCells(`A${rIdx}:E${rIdx}`);
  totRow.getCell(1).value = `TOTAL FLOOR WIP ALLOCATIONS (${wipTxs.length})`;
  totRow.getCell(1).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.NAVY_HEADER } };
  totRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'right' };
  totRow.getCell(6).value = Number(sumBaseWip.toFixed(3));
  totRow.getCell(6).numFmt = '#,##0.###';
  totRow.getCell(6).font = { name: 'Segoe UI', size: 10, bold: true, color: { argb: COLORS.WIP_TEXT } };
  totRow.getCell(6).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.WIP_FILL } };
  totRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
  totRow.getCell(11).value = sumWipVal;
  totRow.getCell(11).numFmt = '₹#,##0.00';
  totRow.getCell(11).font = { name: 'Segoe UI', size: 10, bold: true };
  totRow.getCell(11).alignment = { vertical: 'middle', horizontal: 'right' };

  totRow.eachCell({ includeEmpty: true }, (c) => {
    c.border = BORDERS.totals;
    if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TOTALS_BG } };
  });

  autoFitAndWrapWorksheet(ws, { headerRowIdx: 4, minWidth: 10, maxWidth: 40, minRowHeight: 22 });
}

/**
 * ──────────────────────────────────────────────────────────────────────────────
 * SHARED SHEET BUILDER 6: QC & LAB AUDITS + UOM INTEGRITY VERIFICATION
 * ──────────────────────────────────────────────────────────────────────────────
 */
function buildQcAndAuditSheet(workbook, sheetName, { materials = [], transactions = [] }) {
  const ws = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', xSplit: 0, ySplit: 4, topLeftCell: 'A5', showGridLines: true }]
  });

  ws.mergeCells('A1:J1');
  ws.getCell('A1').value = 'QC & LAB INSPECTION AUDIT + UOM RECONCILIATION STATUS';
  ws.getCell('A1').font = { name: 'Segoe UI', size: 13.5, bold: true, color: { argb: COLORS.WHITE } };
  ws.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.NAVY_HEADER } };
  ws.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:J2');
  ws.getCell('A2').value = `Quality Status, Lab Rejections & Stock Reconciliation Across ${materials.length} Raw Materials (${transactions.length} Logged Events)`;
  ws.getCell('A2').font = { name: 'Segoe UI', size: 9.5, italic: true, color: { argb: 'FFE2E8F0' } };
  ws.getCell('A2').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.INDIGO_BANNER } };
  ws.getCell('A2').alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;
  ws.getRow(3).height = 8;

  const hdr = ws.getRow(4);
  hdr.height = 28;
  const cols = [
    { title: 'RM Code', width: 13, align: 'center' },
    { title: 'Raw Material Name', width: 28, align: 'left' },
    { title: 'Category', width: 20, align: 'left' },
    { title: 'UOM Config (Base -> Alt)', width: 22, align: 'center' },
    { title: 'QC / Lab Status', width: 18, align: 'center' },
    { title: 'Lab Rejected Qty', width: 16, align: 'right' },
    { title: 'Reject Count', width: 13, align: 'center' },
    { title: 'Stock Balance Check', width: 24, align: 'left' },
    { title: 'Latest PO / GRN Ref', width: 20, align: 'center' },
    { title: 'Audit Verification Note', width: 36, align: 'left' }
  ];

  cols.forEach((col, i) => {
    const c = hdr.getCell(i + 1);
    c.value = col.title;
    c.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: COLORS.WHITE } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.TABLE_HEADER } };
    c.alignment = { vertical: 'middle', horizontal: col.align, wrapText: true };
    c.border = BORDERS.header;
    ws.getColumn(i + 1).width = col.width;
  });

  let rIdx = 5;
  materials.forEach((mat, idx) => {
    const row = ws.getRow(rIdx);
    const defaultBg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    const cur = Number(mat.currentStock || 0);
    const wip = Number(mat.inProgressStock || 0);
    const free = mat.availableStock !== undefined ? Number(mat.availableStock) : Math.max(0, cur - wip);
    const factor = resolveMatFactor(mat);
    const uomCfg = (mat.hasAlternateUom && mat.alternateUom && factor > 1)
      ? `1 ${cleanUOM(mat.uom)} = ${factor} ${cleanUOM(mat.alternateUom)}`
      : `${cleanUOM(mat.uom)} (Single UOM)`;

    row.getCell(1).value = mat.code || '—';
    row.getCell(1).font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: 'FF0284C7' } };
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(2).value = mat.name || '—';
    row.getCell(2).font = { name: 'Segoe UI', size: 9.5, bold: true };
    row.getCell(3).value = mat.category || '—';
    row.getCell(4).value = uomCfg;
    row.getCell(4).font = { name: 'Segoe UI', size: 9, bold: true, color: { argb: COLORS.ALT_UOM_TEXT } };
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };

    const cStatus = row.getCell(5);
    cStatus.value = mat.hasLabRejection ? 'LAB REJECTED' : 'QC PASSED';
    cStatus.font = { name: 'Segoe UI', size: 9.5, bold: true, color: { argb: mat.hasLabRejection ? COLORS.OUT_TEXT : COLORS.IN_TEXT } };
    cStatus.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: mat.hasLabRejection ? COLORS.OUT_FILL : COLORS.IN_FILL } };
    cStatus.alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(6).value = Number(mat.labRejectedQty || 0);
    row.getCell(6).numFmt = '#,##0.###';
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
    row.getCell(7).value = Number(mat.labRejectedCount || 0);
    row.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };

    const altFree = formatAltQty(free, mat);
    row.getCell(8).value = `Total ${formatNum(cur, 3)} | WIP ${formatNum(wip, 3)} | Avl ${formatNum(free, 3)}${altFree ? ` (${altFree})` : ''}`;
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.getCell(9).value = mat.poReferenceNo || mat.lastIn?.ref || '—';
    row.getCell(9).alignment = { vertical: 'middle', horizontal: 'center' };

    row.getCell(10).value = mat.hasLabRejection
      ? 'Flagged in Lab QC Queue — verify rejection replacement.'
      : (wip > 0 ? `Canonical UOM synced (${formatAltQty(wip, mat) || `${formatNum(wip, 3)} ${cleanUOM(mat.uom)}`} active Floor WIP).` : 'Stock reconciled and QC cleared.');
    row.getCell(10).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    row.eachCell({ includeEmpty: true }, (c) => {
      c.border = BORDERS.thin;
      if (!c.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: defaultBg } };
    });
    rIdx++;
  });

  autoFitAndWrapWorksheet(ws, { headerRowIdx: 4, minWidth: 11, maxWidth: 40, minRowHeight: 22 });
}

/**
 * ══════════════════════════════════════════════════════════════════════════════
 * 1. EXPORT STOCK IN-OUT MATRIX TO EXCEL
 * ══════════════════════════════════════════════════════════════════════════════
 */
export async function exportStockInOutMatrixToExcel({
  materials = [],
  matrixDates = [],
  matrixData = {},
  period = 'all',
  allTransactions = []
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Manufacturing ERP System';
  workbook.created = new Date();
  workbook.modified = new Date();

  buildStockInOutMatrixSheet(workbook, '1. Stock In-Out Matrix', { materials, matrixDates, matrixData, period });
  buildSupplierInvoiceAuditSheet(workbook, '2. PO Supplier Invoice Audit', { transactions: allTransactions, materials });

  return triggerWorkbookDownload(workbook, 'RM_Stock_InOut_Matrix', period);
}

/**
 * ══════════════════════════════════════════════════════════════════════════════
 * 2. EXPORT COMPLETE 6-SHEET ENTERPRISE MASTER WORKBOOK TO EXCEL
 * ══════════════════════════════════════════════════════════════════════════════
 */
export async function exportCompleteEnterpriseWorkbookToExcel({
  materials = [],
  matrixDates = [],
  matrixData = {},
  period = 'all',
  allTransactions = []
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Manufacturing ERP System';
  workbook.created = new Date();
  workbook.modified = new Date();

  buildStockInOutMatrixSheet(workbook, '1. Stock In-Out Matrix', { materials, matrixDates, matrixData, period });
  buildMasterSummarySheet(workbook, '2. RM Stock Summary', { materials, period });
  buildChronologicalLedgerSheet(workbook, '3. Chronological Ledger', { transactions: allTransactions, materials, period });
  buildSupplierInvoiceAuditSheet(workbook, '4. PO Invoice Audit', { transactions: allTransactions, materials });
  buildFloorWipSheet(workbook, '5. Floor WIP Allocations', { materials, transactions: allTransactions });
  buildQcAndAuditSheet(workbook, '6. QC & Lab Audits', { materials, transactions: allTransactions });

  return triggerWorkbookDownload(workbook, 'RM_InOut_Enterprise_Master_6Sheets', period);
}

/**
 * ══════════════════════════════════════════════════════════════════════════════
 * 3. EXPORT RAW MATERIAL MASTER SUMMARY TO EXCEL
 * ══════════════════════════════════════════════════════════════════════════════
 */
export async function exportMasterSummaryToExcel({
  materials = [],
  period = 'all'
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Manufacturing ERP System';
  workbook.created = new Date();
  workbook.modified = new Date();

  buildMasterSummarySheet(workbook, 'RM Stock Summary', { materials, period });

  return triggerWorkbookDownload(workbook, 'RM_Master_Summary', period);
}

/**
 * ══════════════════════════════════════════════════════════════════════════════
 * 4. EXPORT CHRONOLOGICAL DATE-WISE LEDGER TO EXCEL
 * ══════════════════════════════════════════════════════════════════════════════
 */
export async function exportDateWiseLedgerToExcel({
  transactions = [],
  materials = [],
  period = 'all'
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Manufacturing ERP System';
  workbook.created = new Date();
  workbook.modified = new Date();

  buildChronologicalLedgerSheet(workbook, 'Chronological Ledger', { transactions, materials, period });

  return triggerWorkbookDownload(workbook, 'RM_Date_InOut_Ledger', period);
}
