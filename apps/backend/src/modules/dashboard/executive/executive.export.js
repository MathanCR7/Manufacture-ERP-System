'use strict';

const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

// ─────────────────────────── PDF DESIGN TOKENS ───────────────────────────
const PAGE_W = 595.28; // A4 portrait width (pt)
const PAGE_H = 841.89; // A4 portrait height (pt)
const ML = 26;
const MR = 26;
const CONTENT_W = PAGE_W - ML - MR; // 543.28 pt (~91% full page width)
const TOP_SAFE = 40; // Space reserved for running header on pages 2+
const BOTTOM_SAFE = PAGE_H - 34; // Space reserved for running footer

const COLORS = {
  navy: '#0F172A',
  navySoft: '#1E293B',
  blue: '#0A6ED1',
  blueDark: '#0854A0',
  blueTint: '#EFF6FF',
  blueBorder: '#BFDBFE',
  slate900: '#0F172A',
  slate800: '#1E293B',
  slate700: '#334155',
  slate600: '#475569',
  slate500: '#64748B',
  slate400: '#94A3B8',
  slate200: '#E2E8F0',
  slate100: '#F1F5F9',
  slate50: '#F8FAFC',
  white: '#FFFFFF',
  emerald: '#059669',
  emeraldBg: '#ECFDF5',
  emeraldText: '#065F46',
  amber: '#D97706',
  amberBg: '#FFFBEB',
  amberText: '#92400E',
  rose: '#DC2626',
  roseBg: '#FEF2F2',
  roseText: '#991B1B',
  violet: '#7C3AED',
  violetBg: '#F5F3FF',
  violetText: '#5B21B6',
  teal: '#0D9488',
  cyan: '#0284C7',
};

const KPI_LABELS = {
  netSales: 'Net Sales (Excl. Tax)',
  salesOrdersReceived: 'Sales Orders Received',
  approvedPoValue: 'Approved RM Purchase (PO)',
  grnsReceived: 'GRNs Received',
  rmStockValueFifo: 'RM Stock Value (FIFO)',
  fgStockValue: 'Finished Goods Stock Value',
  productionOutput: 'Production Good Output',
  totalExpenses: 'Total Expenses',
  cashAndBankBalance: 'Cash & Bank Balance',
  receivablesAndPayables: 'Receivables & Payables',
};

const COMPARE_LABELS = {
  previous: 'vs Previous Period',
  last_year: 'vs Same Period Last Year',
  none: 'No Comparison',
};

const STATUS_STYLE = {
  available: { bar: COLORS.emerald, bg: COLORS.emeraldBg, text: COLORS.emeraldText, label: 'AVAILABLE' },
  partial: { bar: COLORS.amber, bg: COLORS.amberBg, text: COLORS.amberText, label: 'PARTIAL' },
  empty: { bar: COLORS.slate400, bg: COLORS.slate100, text: COLORS.slate600, label: 'NO DATA' },
  missing: { bar: COLORS.violet, bg: COLORS.violetBg, text: COLORS.violetText, label: 'NOT TRACKED' },
};

// ─────────────────────────── SAFE TEXT & FORMATTERS ───────────────────────────
// PDFKit's built-in Helvetica only supports WinAnsi glyphs.
// Replace unsupported glyphs like Rupee sign (U+20B9 -> broken "¹") and math minus (U+2212).
function pdfText(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/\u20B9/g, 'Rs ')
    .replace(/\u2212/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u00A0\u200B\uFEFF]/g, ' ')
    .replace(/[\u00AD\uFFFD]/g, ' - ')
    .replace(/Rs\s+/g, 'Rs ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xB0\xB7\xD7\xF7]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtInr(v, decimals = 2) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return 'Not tracked';
  const n = Number(v);
  const abs = Math.abs(n);
  const str = abs.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return `${n < 0 ? '-' : ''}Rs ${str}`;
}

function fmtInrShort(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '-';
  const n = Number(v);
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return `${sign}Rs ${(abs / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${sign}Rs ${(abs / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${sign}Rs ${(abs / 1e3).toFixed(1)}K`;
  return `${sign}Rs ${abs.toFixed(0)}`;
}

function fmtNum(v, decimals = 2) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '-';
  const n = Number(v);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : Math.min(decimals, 2),
    maximumFractionDigits: decimals,
  });
}

function fmtPct(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '-';
  return `${Number(v).toFixed(2)}%`;
}

function fmtIstDateTime(iso) {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return pdfText(iso);
  const s = dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return `${s.replace(/\bam\b/i, 'AM').replace(/\bpm\b/i, 'PM')} IST`;
}

function fmtDateShort(val) {
  if (!val) return '-';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return pdfText(val);
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function metricValueText(m, kind = 'inr') {
  if (!m) return 'Not tracked';
  if (m.status === 'missing') return 'Not tracked';
  if (m.value === null || m.value === undefined) return m.status === 'empty' ? 'No data yet' : '-';
  if (kind === 'inr') return fmtInr(m.value, 2);
  if (kind === 'pct') return fmtPct(m.value);
  if (kind === 'count') return fmtNum(m.value, 0);
  if (kind === 'qty') return fmtNum(m.value, 2);
  return pdfText(m.value);
}

function buildPdfFilename(bundle) {
  const r = bundle.range || {};
  const base = r.preset === 'custom' && r.from && r.to
    ? `executive-dashboard-${r.from}-to-${r.to}`
    : `executive-dashboard-${r.preset || 'this_fy'}`;
  const filteredSuffix = (bundle.appliedFilters || []).length > 0 ? '-filtered' : '';
  return `${base}${filteredSuffix}.pdf`.replace(/[^a-zA-Z0-9._-]/g, '-');
}

// ─────────────────────────── EXCEL EXPORT (API COMPAT) ───────────────────────────
async function exportExcel(bundle, res) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Manufacturing ERP Executive Dashboard';
  wb.created = new Date();

  const summarySheet = wb.addWorksheet('Executive Summary');
  summarySheet.columns = [
    { header: 'KPI', key: 'kpi', width: 34 },
    { header: 'Current Value', key: 'value', width: 22 },
    { header: 'Previous Period', key: 'prev', width: 20 },
    { header: 'Change %', key: 'chg', width: 14 },
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Notes', key: 'note', width: 60 },
  ];
  summarySheet.addRow({
    kpi: 'Period',
    value: bundle.range.label,
    prev: bundle.range.prevFrom ? `${bundle.range.prevFrom} to ${bundle.range.prevTo}` : '-',
    status: 'info',
    note: `Generated ${fmtIstDateTime(bundle.generatedAt)}`,
  });
  for (const [key, m] of Object.entries(bundle.summary.kpis || {})) {
    summarySheet.addRow({
      kpi: key,
      value: m.value ?? (m.status === 'missing' ? 'Not tracked' : 'No data yet'),
      prev: m.previousValue ?? '-',
      chg: m.changePct !== null && m.changePct !== undefined ? `${m.changePct}%` : '-',
      status: m.status,
      note: pdfText(m.note || ''),
    });
  }

  const alertsSheet = wb.addWorksheet('Alerts');
  alertsSheet.columns = [
    { header: 'Severity', key: 'severity', width: 14 },
    { header: 'Title', key: 'title', width: 52 },
    { header: 'Count', key: 'count', width: 12 },
    { header: 'Route', key: 'route', width: 28 },
    { header: 'Note', key: 'note', width: 42 },
  ];
  for (const a of bundle.alerts.items || []) alertsSheet.addRow(a);

  const poSheet = wb.addWorksheet('Purchase Orders');
  poSheet.columns = [
    { header: 'Ref', key: 'ref', width: 16 },
    { header: 'Supplier', key: 'supplier', width: 32 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Ordered Qty', key: 'orderedQty', width: 14 },
    { header: 'GRN Received Qty', key: 'actualGrnReceivedQty', width: 18 },
    { header: 'UOM', key: 'uom', width: 10 },
    { header: 'Grand Total', key: 'grandTotal', width: 16 },
    { header: 'Paid', key: 'paidAmount', width: 16 },
  ];
  for (const p of bundle.purchase.poList || []) poSheet.addRow(p);

  const expSheet = wb.addWorksheet('Expenses');
  expSheet.columns = [
    { header: 'No', key: 'expenseNumber', width: 16 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Category', key: 'category', width: 28 },
    { header: 'Title', key: 'title', width: 32 },
    { header: 'Status', key: 'paymentStatus', width: 14 },
    { header: 'Total Amount', key: 'totalAmount', width: 16 },
  ];
  for (const e of bundle.expenses.expenseList || []) expSheet.addRow(e);

  const finSheet = wb.addWorksheet('Finance Ageing');
  finSheet.columns = [
    { header: 'Party', key: 'partyName', width: 34 },
    { header: 'Total', key: 'totalOutstanding', width: 16 },
    { header: 'Current', key: 'currentDue', width: 14 },
    { header: '0-30', key: 'b0_30', width: 14 },
    { header: '31-60', key: 'b31_60', width: 14 },
    { header: '61-90', key: 'b61_90', width: 14 },
    { header: '90+', key: 'b90Plus', width: 14 },
  ];
  for (const r of bundle.finance.apAgeingByParty || []) finSheet.addRow(r);

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="executive-dashboard-${bundle.range.preset}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}

// ─────────────────────────── PDF DRAWING ENGINE ───────────────────────────
function createPdfEngine(doc, bundle) {
  let y = 0;

  const newPage = () => {
    doc.addPage({ size: 'A4', margins: { top: TOP_SAFE, bottom: 0, left: ML, right: MR } });
    y = TOP_SAFE;
  };

  const ensureSpace = (needed) => {
    if (y + needed > BOTTOM_SAFE) newPage();
  };

  // Truncates string cleanly using actual PDFKit font width so single-line cells NEVER wrap or overlap
  const fitText = (str, maxWidth) => {
    const clean = pdfText(str);
    if (!maxWidth || doc.widthOfString(clean) <= maxWidth) return clean;
    const ell = '...';
    const ellW = doc.widthOfString(ell);
    if (ellW >= maxWidth) return '';
    let lo = 0;
    let hi = clean.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (doc.widthOfString(clean.slice(0, mid)) + ellW <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return `${clean.slice(0, lo).trimEnd()}${ell}`;
  };

  const textLine = (str, x, ty, opts = {}) => {
    const content = opts.width ? fitText(str, opts.width) : pdfText(str);
    const { width, align, ...rest } = opts;
    doc.text(content, x, ty, { ...(width ? { width } : {}), ...(align ? { align } : {}), ...rest, lineBreak: false });
  };

  const textWrapped = (str, x, ty, opts = {}) => {
    doc.text(pdfText(str), x, ty, opts);
  };

  const drawSectionHeader = (numStr, title, subtitle = '', tag = null, tagColor = COLORS.blue, minContentBelow = 42) => {
    const barH = 20;
    ensureSpace(barH + 5 + minContentBelow);
    doc.roundedRect(ML, y, CONTENT_W, barH, 3.5).fill(COLORS.navySoft);
    doc.rect(ML, y, 4, barH).fill(COLORS.blue);

    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#60A5FA');
    textLine(numStr, ML + 10, y + 6.5);

    doc.font('Helvetica-Bold').fontSize(9).fillColor(COLORS.white);
    textLine(title.toUpperCase(), ML + 26, y + 6, { width: 320 });

    if (tag) {
      doc.font('Helvetica-Bold').fontSize(6);
      const tw = doc.widthOfString(pdfText(tag)) + 10;
      doc.roundedRect(ML + CONTENT_W - tw - 6, y + 4.5, tw, 11, 2.5).fill(tagColor);
      doc.fillColor(COLORS.white);
      textLine(tag, ML + CONTENT_W - tw - 6, y + 7.2, { width: tw, align: 'center' });
    } else if (subtitle) {
      doc.font('Helvetica').fontSize(6.6).fillColor('#CBD5E1');
      textLine(subtitle, ML + 220, y + 7, { width: CONTENT_W - 228, align: 'right' });
    }

    y += barH + 5;
  };

  const drawNoteStrip = (msg, tint = COLORS.slate50, border = COLORS.slate200, fg = COLORS.slate600) => {
    if (!msg) return;
    const clean = pdfText(msg);
    doc.font('Helvetica').fontSize(6.3);
    const h = Math.max(15, doc.heightOfString(clean, { width: CONTENT_W - 14 }) + 6);
    ensureSpace(h + 4);
    doc.roundedRect(ML, y, CONTENT_W, h, 3).fillAndStroke(tint, border);
    doc.fillColor(fg).text(clean, ML + 7, y + 3.5, { width: CONTENT_W - 14 });
    y += h + 4;
  };

  const drawMiniKpiRow = (items, gap = 5) => {
    const n = items.length;
    const cardW = (CONTENT_W - gap * (n - 1)) / n;
    const cardH = 38;
    ensureSpace(cardH + 5);
    items.forEach((it, idx) => {
      const cx = ML + idx * (cardW + gap);
      const st = STATUS_STYLE[it.status] || STATUS_STYLE.available;
      doc.roundedRect(cx, y, cardW, cardH, 3.5).fillAndStroke(COLORS.white, COLORS.slate200);
      doc.rect(cx, y + 3, 2.5, cardH - 6).fill(st.bar);

      doc.font('Helvetica-Bold').fontSize(5.4).fillColor(COLORS.slate500);
      textLine(String(it.label || '').toUpperCase(), cx + 6.5, y + 5.5, { width: cardW - 10 });

      doc.font('Helvetica-Bold').fontSize(it.smallVal ? 8.3 : 9.6).fillColor(COLORS.slate900);
      textLine(it.value, cx + 6.5, y + 14.5, { width: cardW - 10 });

      if (it.sub) {
        doc.font('Helvetica').fontSize(5.4).fillColor(COLORS.slate500);
        textLine(it.sub, cx + 6.5, y + 27.5, { width: cardW - 10 });
      }
    });
    y += cardH + 5;
  };

  const drawHorizontalBarCard = ({ title, subtitle, rows, x, cy, w, h, valueFmt = fmtInrShort, barColor = COLORS.blue, maxRows = 7 }) => {
    doc.roundedRect(x, cy, w, h, 3.5).fillAndStroke(COLORS.white, COLORS.slate200);
    doc.font('Helvetica-Bold').fontSize(7.2).fillColor(COLORS.slate900);
    textLine(title, x + 8, cy + 6.5, { width: w - 16 });
    if (subtitle) {
      doc.font('Helvetica').fontSize(5.6).fillColor(COLORS.slate500);
      textLine(subtitle, x + 8, cy + 16, { width: w - 16 });
    }

    const startY = cy + (subtitle ? 25 : 20);
    const usableH = h - (startY - cy) - 6;
    const list = (rows || []).slice(0, maxRows);
    if (list.length === 0) {
      doc.font('Helvetica').fontSize(6.8).fillColor(COLORS.slate400);
      textLine('No data yet for selected filters', x + 10, startY + usableH / 2 - 4, { width: w - 20, align: 'center' });
      return;
    }

    const maxVal = Math.max(...list.map((r) => Math.abs(Number(r.value) || 0)), 1);
    const rowStep = Math.min(13.5, usableH / list.length);
    const labelW = Math.min(118, w * 0.44);
    const valW = 50;
    const barMaxW = Math.max(30, w - labelW - valW - 22);

    list.forEach((r, idx) => {
      const ry = startY + idx * rowStep;
      const val = Number(r.value) || 0;
      const bw = Math.max(val > 0 ? 2 : 0, (Math.abs(val) / maxVal) * barMaxW);

      doc.font('Helvetica').fontSize(5.8).fillColor(COLORS.slate700);
      textLine(r.label || '-', x + 8, ry + 2, { width: labelW });

      const bx = x + 12 + labelW;
      doc.roundedRect(bx, ry + 2.2, barMaxW, 5.5, 1.8).fill(COLORS.slate100);
      if (bw > 0) doc.roundedRect(bx, ry + 2.2, bw, 5.5, 1.8).fill(r.color || barColor);

      doc.font('Helvetica-Bold').fontSize(5.7).fillColor(COLORS.slate800);
      textLine(valueFmt(val), bx + barMaxW + 3, ry + 2, { width: valW, align: 'right' });
    });
  };

  const drawGroupedColumnChart = ({ title, subtitle, series, keys, labels, colors, x, cy, w, h, valueFmt = fmtInrShort }) => {
    doc.roundedRect(x, cy, w, h, 3.5).fillAndStroke(COLORS.white, COLORS.slate200);
    doc.font('Helvetica-Bold').fontSize(7.2).fillColor(COLORS.slate900);
    textLine(title, x + 8, cy + 6.5, { width: w - 16 });
    if (subtitle) {
      doc.font('Helvetica').fontSize(5.6).fillColor(COLORS.slate500);
      textLine(subtitle, x + 8, cy + 16, { width: w - 16 });
    }

    let lx = x + 8;
    const ly = cy + (subtitle ? 25 : 19);
    keys.forEach((k, i) => {
      doc.rect(lx, ly + 1.2, 5.5, 4.5).fill(colors[i]);
      doc.font('Helvetica').fontSize(5.5).fillColor(COLORS.slate600);
      textLine(labels[i], lx + 7.5, ly);
      lx += doc.widthOfString(pdfText(labels[i])) + 14;
    });

    const plotX = x + 41;
    const plotY = ly + 10;
    const plotW = w - 48;
    const plotH = h - (plotY - cy) - 15;
    const data = (series || []).slice(-8);

    if (data.length === 0) {
      doc.font('Helvetica').fontSize(6.8).fillColor(COLORS.slate400);
      textLine('No trend records for selected filters', x + 10, plotY + plotH / 2 - 4, { width: w - 20, align: 'center' });
      return;
    }

    let maxVal = 0;
    for (const row of data) {
      for (const k of keys) maxVal = Math.max(maxVal, Number(row[k]) || 0);
    }
    if (maxVal <= 0) maxVal = 1;

    doc.lineWidth(0.35);
    for (let t = 0; t <= 3; t++) {
      const gv = (maxVal * t) / 3;
      const gy = plotY + plotH - (t / 3) * plotH;
      doc.moveTo(plotX, gy).lineTo(plotX + plotW, gy).strokeColor(t === 0 ? COLORS.slate400 : COLORS.slate200).stroke();
      doc.font('Helvetica').fontSize(5.2).fillColor(COLORS.slate400);
      textLine(valueFmt(gv), x + 3, gy - 2.2, { width: 35, align: 'right' });
    }

    const slotW = plotW / data.length;
    const groupW = Math.min(slotW * 0.76, 34);
    const barW = Math.max(3, (groupW - (keys.length - 1) * 1.4) / keys.length);

    data.forEach((row, i) => {
      const gx = plotX + i * slotW + (slotW - groupW) / 2;
      keys.forEach((k, ki) => {
        const val = Number(row[k]) || 0;
        const bh = Math.max(val > 0 ? 1.5 : 0, (val / maxVal) * plotH);
        if (bh > 0) {
          doc.rect(gx + ki * (barW + 1.4), plotY + plotH - bh, barW, bh).fill(colors[ki]);
        }
      });
      doc.font('Helvetica').fontSize(5.1).fillColor(COLORS.slate500);
      const lbl = String(row.period || row.bucket || '').slice(-7);
      textLine(lbl, plotX + i * slotW, plotY + plotH + 2.5, { width: slotW, align: 'center' });
    });
  };

  const drawTable = ({ title, subtitle, columns, rows, maxRows = 15, rowH = 12.8, totalAvailable = null, emptyMsg = 'No records matching the selected filters.' }) => {
    const shown = (rows || []).slice(0, maxRows);
    const headerH = 14.5;
    const titleH = title ? 12 : 0;
    ensureSpace(titleH + headerH + (shown.length > 0 ? Math.min(shown.length, 3) * rowH : 22) + 5);

    if (title) {
      doc.font('Helvetica-Bold').fontSize(7.1).fillColor(COLORS.slate800);
      textLine(title, ML, y, { width: 220 });
      if (subtitle) {
        const tw = Math.min(220, doc.widthOfString(pdfText(title)));
        doc.font('Helvetica').fontSize(5.9).fillColor(COLORS.slate500);
        textLine(subtitle, ML + tw + 8, y + 0.8, { width: CONTENT_W - tw - 145 });
      }
      if (totalAvailable !== null && totalAvailable > shown.length) {
        doc.font('Helvetica').fontSize(5.8).fillColor(COLORS.slate500);
        textLine(`Showing ${shown.length} of ${totalAvailable} filtered rows`, ML + CONTENT_W - 138, y + 0.8, { width: 138, align: 'right' });
      }
      y += titleH;
    }

    const totalWeight = columns.reduce((s, c) => s + (c.w || 1), 0);
    const colWidths = columns.map((c) => (CONTENT_W * (c.w || 1)) / totalWeight);

    const drawHeaderRow = () => {
      doc.rect(ML, y, CONTENT_W, headerH).fill(COLORS.slate100);
      doc.moveTo(ML, y + headerH).lineTo(ML + CONTENT_W, y + headerH).lineWidth(0.7).strokeColor(COLORS.blue).stroke();
      let cx = ML;
      columns.forEach((c, idx) => {
        doc.font('Helvetica-Bold').fontSize(5.7).fillColor(COLORS.slate700);
        textLine(c.label.toUpperCase(), cx + 3.5, y + 4.3, { width: colWidths[idx] - 7, align: c.align || 'left' });
        cx += colWidths[idx];
      });
      y += headerH;
    };

    if (shown.length === 0) {
      drawHeaderRow();
      doc.rect(ML, y, CONTENT_W, 20).fillAndStroke(COLORS.slate50, COLORS.slate200);
      doc.font('Helvetica').fontSize(6.3).fillColor(COLORS.slate500);
      textLine(emptyMsg, ML, y + 6.5, { width: CONTENT_W, align: 'center' });
      y += 25;
      return;
    }

    drawHeaderRow();
    shown.forEach((row, rIdx) => {
      if (y + rowH > BOTTOM_SAFE) {
        newPage();
        drawHeaderRow();
      }
      if (rIdx % 2 === 1) {
        doc.rect(ML, y, CONTENT_W, rowH).fill(COLORS.slate50);
      }
      doc.moveTo(ML, y + rowH).lineTo(ML + CONTENT_W, y + rowH).lineWidth(0.28).strokeColor(COLORS.slate200).stroke();

      let cx = ML;
      columns.forEach((c, cIdx) => {
        const raw = typeof c.val === 'function' ? c.val(row) : row[c.key];
        const txt = raw === null || raw === undefined || raw === '' ? '-' : String(raw);
        const fg = typeof c.color === 'function' ? c.color(row) : (c.color || COLORS.slate800);
        doc.font(c.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(5.9).fillColor(fg);
        textLine(txt, cx + 3.5, y + (rowH - 5.9) / 2, { width: colWidths[cIdx] - 7, align: c.align || 'left' });
        cx += colWidths[cIdx];
      });
      y += rowH;
    });

    y += 6;
  };

  const applyRunningHeadersAndFooters = () => {
    const range = doc.bufferedPageRange();
    const total = range.count;
    const genStr = fmtIstDateTime(bundle.generatedAt);
    const hasFilters = (bundle.appliedFilters || []).length > 0;
    const scopeLabel = `${bundle.range?.label || 'Period'}${hasFilters ? '  |  FILTERED VIEW' : ''}`;

    for (let i = 0; i < total; i++) {
      doc.switchToPage(range.start + i);
      doc.page.margins.bottom = 0;

      // Subtle running header on pages 2..N
      if (i > 0) {
        doc.rect(0, 0, PAGE_W, 25).fill(COLORS.navy);
        doc.rect(0, 25, PAGE_W, 2).fill(COLORS.blue);
        doc.font('Helvetica-Bold').fontSize(7.2).fillColor(COLORS.white);
        textLine('MANUFACTURING ERP  |  EXECUTIVE DASHBOARD REPORT', ML, 9);
        doc.font('Helvetica').fontSize(6.6).fillColor('#93C5FD');
        textLine(scopeLabel, ML + 260, 9.2, { width: CONTENT_W - 260, align: 'right' });
      }

      // Running footer on every page
      doc.moveTo(ML, PAGE_H - 26).lineTo(PAGE_W - MR, PAGE_H - 26).lineWidth(0.5).strokeColor(COLORS.slate200).stroke();
      doc.font('Helvetica').fontSize(6.1).fillColor(COLORS.slate500);
      textLine(`Generated ${genStr}  |  Asia/Kolkata (Apr-Mar FY)  |  Confidential - Management Only`, ML, PAGE_H - 19, { width: CONTENT_W - 90 });
      doc.font('Helvetica-Bold').fontSize(6.3).fillColor(COLORS.slate700);
      textLine(`Page ${i + 1} of ${total}`, PAGE_W - MR - 80, PAGE_H - 19, { width: 80, align: 'right' });
    }
  };

  return {
    getY: () => y,
    setY: (nv) => { y = nv; },
    addY: (delta) => { y += delta; },
    newPage,
    ensureSpace,
    textLine,
    textWrapped,
    drawSectionHeader,
    drawNoteStrip,
    drawMiniKpiRow,
    drawHorizontalBarCard,
    drawGroupedColumnChart,
    drawTable,
    applyRunningHeadersAndFooters,
  };
}

// ─────────────────────────── FULL-PAGE EXECUTIVE PDF ───────────────────────────
async function exportPdf(bundle, res) {
  const filename = buildPdfFilename(bundle);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 0, bottom: 0, left: ML, right: MR },
    bufferPages: true,
    info: {
      Title: `Executive Dashboard Report - ${bundle.range?.label || 'Period'}`,
      Author: 'Manufacturing ERP',
      Subject: 'Executive Management Intelligence Report',
      Keywords: 'ERP, Manufacturing, Executive, KPI, Sales, Purchase, Inventory, Production, Finance',
    },
  });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  doc.pipe(res);

  const pdf = createPdfEngine(doc, bundle);
  const r = bundle.range || {};
  const applied = bundle.appliedFilters || [];
  const kpis = bundle.summary?.kpis || {};
  const ov = bundle.summary?.overview || {};
  const alerts = bundle.alerts || { counts: {}, items: [] };
  const sales = bundle.sales || {};
  const purchase = bundle.purchase || {};
  const inv = bundle.inventory || {};
  const prod = bundle.production || {};
  const qual = bundle.quality || {};
  const exp = bundle.expenses || {};
  const fin = bundle.finance || {};
  const hr = bundle.hr || {};
  const halfW = (CONTENT_W - 8) / 2;

  // ═══════════════════ PAGE 1: EXECUTIVE HERO SNAPSHOT ═══════════════════
  const bannerH = 82;
  doc.rect(0, 0, PAGE_W, bannerH).fill(COLORS.navy);
  doc.rect(0, bannerH - 3.5, PAGE_W, 3.5).fill(COLORS.blue);
  doc.save().opacity(0.08).circle(PAGE_W - 40, 18, 86).fill(COLORS.blue).restore();
  doc.save().opacity(0.06).circle(PAGE_W - 115, 80, 56).fill('#38BDF8').restore();

  doc.font('Helvetica-Bold').fontSize(6.6).fillColor('#60A5FA');
  pdf.textLine('MANUFACTURING ERP  |  LIVE EXECUTIVE INTELLIGENCE', ML, 15);

  doc.font('Helvetica-Bold').fontSize(21).fillColor(COLORS.white);
  pdf.textLine('Executive Dashboard Report', ML, 26);

  doc.font('Helvetica').fontSize(7.6).fillColor('#CBD5E1');
  const rangeSpan = r.from && r.to ? `${r.from} to ${r.to}` : 'All Available History';
  pdf.textLine(
    `Period: ${r.label || 'This FY'} (${rangeSpan})  |  Grouped by: ${String(r.groupBy || 'month').toUpperCase()}  |  ${COMPARE_LABELS[r.compare] || 'vs Previous Period'}`,
    ML,
    54,
    { width: 356 }
  );

  // Metadata card inside banner
  const metaW = 166;
  const metaX = PAGE_W - MR - metaW;
  doc.roundedRect(metaX, 13, metaW, 54, 4.5).fill('#172554').strokeOpacity(0.35).strokeColor('#3B82F6').stroke();
  doc.strokeOpacity(1);
  doc.font('Helvetica-Bold').fontSize(5.7).fillColor('#93C5FD');
  pdf.textLine('REPORT GENERATED', metaX + 8, 19);
  doc.font('Helvetica-Bold').fontSize(7.2).fillColor(COLORS.white);
  pdf.textLine(fmtIstDateTime(bundle.generatedAt), metaX + 8, 28, { width: metaW - 16 });
  doc.font('Helvetica').fontSize(6).fillColor('#CBD5E1');
  const byName = bundle.generatedBy?.name || 'Management User';
  const byRole = bundle.generatedBy?.role ? ` (${bundle.generatedBy.role})` : '';
  pdf.textLine(`By: ${byName}${byRole}`, metaX + 8, 41, { width: metaW - 16 });
  pdf.textLine(`Timezone: ${r.timezone || 'Asia/Kolkata'}`, metaX + 8, 52, { width: metaW - 16 });

  pdf.setY(bannerH + 6);

  // Applied Filters Strip
  const filterStripText = applied.length > 0
    ? `APPLIED FILTERS (${applied.length}):  ${applied.map((f) => `${f.label}: ${f.values.join(', ')}`).join('  |  ')}`
    : `FILTER SCOPE:  ${r.label || 'All'} (${rangeSpan})  |  No extra dimension filters applied (full business scope)`;
  const prevNote = r.prevFrom && r.prevTo ? `  |  Comparison: ${r.prevFrom} to ${r.prevTo}` : '';
  pdf.drawNoteStrip(
    filterStripText + prevNote,
    applied.length > 0 ? COLORS.blueTint : COLORS.slate50,
    applied.length > 0 ? COLORS.blueBorder : COLORS.slate200,
    applied.length > 0 ? COLORS.blueDark : COLORS.slate600
  );

  // 10 Key KPIs (2 cols x 5 rows)
  pdf.drawSectionHeader('01', '10 Key Performance Indicators', 'Live PostgreSQL Data · Indian Currency Format', applied.length > 0 ? 'FILTERED' : null, COLORS.blue, 240);

  const kpiOrder = [
    { key: 'netSales', kind: 'inr' },
    { key: 'salesOrdersReceived', kind: 'inr' },
    { key: 'approvedPoValue', kind: 'inr' },
    { key: 'grnsReceived', kind: 'count', suffix: ' GRNs' },
    { key: 'rmStockValueFifo', kind: 'inr' },
    { key: 'fgStockValue', kind: 'inr' },
    { key: 'productionOutput', kind: 'qty', suffix: ' units' },
    { key: 'totalExpenses', kind: 'inr' },
    { key: 'cashAndBankBalance', kind: 'inr' },
    { key: 'receivablesAndPayables', kind: 'inr', customLabel: 'Receivables & Payables (AP Gross)' },
  ];

  const kpiGapX = 7;
  const kpiGapY = 5;
  const kpiW = (CONTENT_W - kpiGapX) / 2;
  const kpiH = 48;

  for (let i = 0; i < kpiOrder.length; i += 2) {
    const rowY = pdf.getY();
    for (let col = 0; col < 2; col++) {
      const def = kpiOrder[i + col];
      if (!def) continue;
      const m = kpis[def.key] || { value: null, status: 'missing', note: '' };
      const st = STATUS_STYLE[m.status] || STATUS_STYLE.available;
      const cx = ML + col * (kpiW + kpiGapX);

      doc.roundedRect(cx, rowY, kpiW, kpiH, 3.5).fillAndStroke(COLORS.white, COLORS.slate200);
      doc.rect(cx, rowY + 3, 3.2, kpiH - 6).fill(st.bar);

      doc.font('Helvetica-Bold').fontSize(6.2).fillColor(COLORS.slate500);
      pdf.textLine((def.customLabel || KPI_LABELS[def.key] || def.key).toUpperCase(), cx + 9, rowY + 5.5, { width: kpiW - 78 });

      doc.font('Helvetica-Bold').fontSize(5.2);
      const pillW = doc.widthOfString(st.label) + 8;
      doc.roundedRect(cx + kpiW - pillW - 6, rowY + 4.8, pillW, 9.5, 2.5).fill(st.bg);
      doc.fillColor(st.text);
      pdf.textLine(st.label, cx + kpiW - pillW - 6, rowY + 7, { width: pillW, align: 'center' });

      const rawVal = metricValueText(m, def.kind);
      const heroVal = (m.status === 'available' || m.status === 'partial') && m.value !== null && def.suffix
        ? `${rawVal}${def.suffix}`
        : rawVal;
      doc.font('Helvetica-Bold').fontSize(12.2).fillColor(COLORS.slate900);
      pdf.textLine(heroVal, cx + 9, rowY + 15.5, { width: kpiW - 82 });

      if (m.asOfToday) {
        doc.font('Helvetica-Bold').fontSize(5.2);
        const tw = doc.widthOfString('AS OF TODAY') + 7;
        doc.roundedRect(cx + kpiW - tw - 6, rowY + 17.5, tw, 10, 2.5).fill(COLORS.blueTint);
        doc.fillColor(COLORS.blueDark);
        pdf.textLine('AS OF TODAY', cx + kpiW - tw - 6, rowY + 19.8, { width: tw, align: 'center' });
      } else if (m.changePct !== null && m.changePct !== undefined) {
        const up = m.changePct >= 0;
        const chgTxt = `${up ? '+' : ''}${Number(m.changePct).toFixed(1)}%`;
        doc.font('Helvetica-Bold').fontSize(5.6);
        const tw = doc.widthOfString(chgTxt) + 8;
        doc.roundedRect(cx + kpiW - tw - 6, rowY + 17.5, tw, 10, 2.5).fill(up ? COLORS.emeraldBg : COLORS.roseBg);
        doc.fillColor(up ? COLORS.emeraldText : COLORS.roseText);
        pdf.textLine(chgTxt, cx + kpiW - tw - 6, rowY + 19.8, { width: tw, align: 'center' });
      }

      doc.font('Helvetica').fontSize(5.5).fillColor(COLORS.slate600);
      pdf.textWrapped(m.note || '-', cx + 9, rowY + 31.5, { width: kpiW - 15, height: 14, ellipsis: true });
    }
    pdf.addY(kpiH + kpiGapY);
  }

  // Overview Charts (Side by Side)
  const p1ChartH = 112;
  const p1ChartY = pdf.getY() + 1;
  pdf.drawGroupedColumnChart({
    title: 'Sales vs Orders vs Purchase vs Expense',
    subtitle: `Trend grouped by ${r.groupBy || 'month'}`,
    series: ov.salesVsPurchaseVsExpense || [],
    keys: ['sales', 'salesOrders', 'purchase', 'expense'],
    labels: ['Net Sales', 'SO Value', 'PO Value', 'Expense'],
    colors: [COLORS.emerald, COLORS.blue, COLORS.violet, COLORS.amber],
    x: ML,
    cy: p1ChartY,
    w: halfW,
    h: p1ChartH,
  });
  pdf.drawGroupedColumnChart({
    title: 'Cash In vs Cash Out',
    subtitle: `Payment flows grouped by ${r.groupBy || 'month'}`,
    series: ov.cashInVsOut || [],
    keys: ['cashIn', 'cashOut'],
    labels: ['Cash In', 'Cash Out'],
    colors: [COLORS.emerald, COLORS.rose],
    x: ML + halfW + 8,
    cy: p1ChartY,
    w: halfW,
    h: p1ChartH,
  });
  pdf.setY(p1ChartY + p1ChartH + 7);

  // Active Alerts Panel (All alerts fit cleanly on Page 1!)
  const ac = alerts.counts || {};
  pdf.drawSectionHeader(
    '!',
    `Active Alerts & Exceptions (${(alerts.items || []).length})`,
    `Critical: ${ac.critical || 0}  |  Warning: ${ac.warning || 0}  |  Info: ${ac.info || 0}`,
    (ac.critical || 0) > 0 ? `${ac.critical} CRITICAL` : 'ALL CLEAR',
    (ac.critical || 0) > 0 ? COLORS.rose : COLORS.emerald,
    180
  );

  const pillW = (CONTENT_W - 14) / 3;
  const pillY = pdf.getY();
  [
    { label: 'CRITICAL ALERTS', count: ac.critical || 0, bg: COLORS.roseBg, border: '#FECACA', fg: COLORS.roseText },
    { label: 'WARNING ALERTS', count: ac.warning || 0, bg: COLORS.amberBg, border: '#FDE68A', fg: COLORS.amberText },
    { label: 'INFO & DATA GAPS', count: ac.info || 0, bg: COLORS.blueTint, border: COLORS.blueBorder, fg: COLORS.blueDark },
  ].forEach((p, idx) => {
    const px = ML + idx * (pillW + 7);
    doc.roundedRect(px, pillY, pillW, 21, 3.5).fillAndStroke(p.bg, p.border);
    doc.font('Helvetica-Bold').fontSize(6.2).fillColor(p.fg);
    pdf.textLine(p.label, px + 8, pillY + 7.5);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(p.fg);
    pdf.textLine(String(p.count), px + pillW - 40, pillY + 5, { width: 32, align: 'right' });
  });
  pdf.addY(26);

  pdf.drawTable({
    rowH: 13,
    columns: [
      {
        label: 'Severity',
        w: 1.25,
        bold: true,
        val: (a) => a.severity,
        color: (a) => (a.severity === 'CRITICAL' ? COLORS.roseText : a.severity === 'WARNING' ? COLORS.amberText : COLORS.blueDark),
      },
      { label: 'Alert Details', w: 5.55, val: (a) => a.title },
      { label: 'Count', w: 0.9, align: 'right', bold: true, val: (a) => (a.count !== null && a.count !== undefined ? fmtNum(a.count, 0) : '-') },
      { label: 'Module / Route', w: 2.3, color: COLORS.slate500, val: (a) => a.route || a.targetTab || '-' },
    ],
    rows: alerts.items || [],
    maxRows: 18,
    emptyMsg: 'No active alerts.',
  });

  // ═══════════════════ PAGE 2: SALES, PURCHASE & GRN ═══════════════════
  pdf.newPage();

  const sm = sales.metrics || {};
  pdf.drawSectionHeader('02', 'Sales Performance', `Quotations Excluded: ${sales.quotationsExcluded || 0}`, (sales.notFilteredBy || []).length ? 'PARTIAL FILTER' : null, COLORS.amber, 160);
  pdf.drawMiniKpiRow([
    { label: 'Net Sales (Excl. Tax)', value: metricValueText(sm.netSales, 'inr'), status: sm.netSales?.status, sub: sm.netSales?.note || '' },
    { label: 'Sales Orders', value: metricValueText(sm.salesOrdersReceived, 'inr'), status: sm.salesOrdersReceived?.status, sub: `${sm.salesOrdersReceived?.count || 0} order(s)` },
    { label: 'Pending Orders', value: metricValueText(sm.pendingOrdersCount, 'count'), status: sm.pendingOrdersCount?.status, sub: 'Ordered minus delivered' },
    { label: 'Overdue Orders', value: metricValueText(sm.overdueOrdersCount, 'count'), status: (sm.overdueOrdersCount?.value || 0) > 0 ? 'partial' : 'available', sub: 'Excludes Quotations' },
    { label: 'Returns % / Target', value: sm.returnsPct?.value !== null && sm.returnsPct?.value !== undefined ? fmtPct(sm.returnsPct.value) : 'No data', status: sm.returnsPct?.status, sub: 'Target: Not tracked' },
  ]);

  const useSalesInv = (sales.top10Customers || []).length > 0;
  const custRows = (useSalesInv ? sales.top10Customers : sales.top10CustomersFromSo) || [];
  const stateRows = (useSalesInv ? sales.salesByState : sales.ordersByState) || [];

  const sChartH = 104;
  const sChartY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: useSalesInv ? 'Top Customers (Tax Invoices)' : 'Top Customers (SO Pipeline)',
    subtitle: useSalesInv ? 'Excl. tax basis' : '0 invoices posted; showing Sales Orders incl. tax',
    rows: custRows.map((c) => ({ label: c.name, value: c.value })),
    x: ML,
    cy: sChartY,
    w: halfW,
    h: sChartH,
    barColor: COLORS.blue,
    maxRows: 5,
  });
  pdf.drawHorizontalBarCard({
    title: useSalesInv ? 'Sales by State (GST Code)' : 'Orders by State (SO Pipeline)',
    subtitle: 'Place of supply / buyer state code',
    rows: stateRows.map((c) => ({ label: c.name, value: c.value })),
    x: ML + halfW + 8,
    cy: sChartY,
    w: halfW,
    h: sChartH,
    barColor: COLORS.teal,
    maxRows: 5,
  });
  pdf.addY(sChartH + 7);

  pdf.drawTable({
    title: 'Pending & Overdue Sales Orders',
    subtitle: 'Strictly excludes Quotations',
    totalAvailable: sales.pendingOrdersPagination?.total || null,
    rowH: 12.5,
    columns: [
      { label: 'Order Ref', w: 1.5, bold: true, key: 'ref' },
      { label: 'Customer', w: 2.3, key: 'customer' },
      { label: 'Status', w: 2.0, key: 'status' },
      { label: 'Due Date', w: 1.1, val: (o) => fmtDateShort(o.deliveryDate), color: (o) => (o.isOverdue ? COLORS.roseText : COLORS.slate700) },
      { label: 'Ord Qty', w: 0.85, align: 'right', val: (o) => fmtNum(o.orderedQty, 1) },
      { label: 'Pend Qty', w: 0.85, align: 'right', val: (o) => fmtNum(o.pendingQty, 1) },
      { label: 'Value (Incl.)', w: 1.4, align: 'right', bold: true, val: (o) => fmtInr(o.grandTotal, 0) },
    ],
    rows: sales.pendingOrders || [],
    maxRows: 10,
  });

  // Purchase & GRN
  const pm = purchase.metrics || {};
  pdf.drawSectionHeader('03', 'Raw Material Purchase & GRN', 'GRN receipt qty from GRNReceiveItem (stale col ignored)', (purchase.notFilteredBy || []).length ? 'PARTIAL FILTER' : null, COLORS.amber, 160);
  pdf.drawMiniKpiRow([
    { label: 'Approved PO Value', value: metricValueText(pm.approvedPoValue, 'inr'), status: pm.approvedPoValue?.status, sub: `${pm.approvedPoValue?.count || 0} PO(s)` },
    { label: 'Open / Overdue POs', value: `${pm.openPos?.value || 0} / ${pm.overduePos?.value || 0}`, status: (pm.overduePos?.value || 0) > 0 ? 'partial' : 'available', sub: `Pending appr: ${pm.pendingApprovals?.value || 0}` },
    { label: 'GRNs / Pending Bills', value: `${pm.grnCount?.value || 0} / ${pm.pendingPurchaseBills?.value || 0}`, status: pm.grnCount?.status, sub: `Dedup PO: ${fmtInrShort(pm.grnCount?.dedupPoValue)}` },
    { label: 'Supplier On-Time %', value: metricValueText(pm.supplierOnTimePct, 'pct'), status: pm.supplierOnTimePct?.status, sub: `${pm.supplierOnTimePct?.onTime || 0}/${pm.supplierOnTimePct?.total || 0} on time` },
    { label: 'Price Variance', value: metricValueText(pm.priceVarianceTotal, 'inr'), status: pm.priceVarianceTotal?.status, sub: `Rejection: ${metricValueText(pm.rejectionPct, 'pct')}`, smallVal: true },
  ]);

  const pChartH = 122;
  const pChartY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: 'Top 10 Suppliers by PO Value',
    subtitle: 'Approved POs in selected period',
    rows: (purchase.top10Suppliers || []).map((s) => ({ label: s.name, value: s.value })),
    x: ML,
    cy: pChartY,
    w: halfW,
    h: pChartH,
    barColor: COLORS.violet,
    maxRows: 7,
  });
  pdf.drawHorizontalBarCard({
    title: 'Top Raw Materials by PO Value',
    subtitle: 'Line value excl. mixed UOM addition',
    rows: (purchase.top10Materials || []).map((m) => ({ label: m.name, value: m.value })),
    x: ML + halfW + 8,
    cy: pChartY,
    w: halfW,
    h: pChartH,
    barColor: COLORS.cyan,
    maxRows: 7,
  });
  pdf.addY(pChartH + 6);

  if (pm.openPos?.note) {
    pdf.drawNoteStrip(pm.openPos.note, COLORS.amberBg, '#FDE68A', COLORS.amberText);
  }

  pdf.drawTable({
    title: 'Purchase Orders Register',
    subtitle: 'Ordered vs actual SUM(GRNReceiveItem.actualReceivedQty)',
    totalAvailable: purchase.poListPagination?.total || null,
    rowH: 12.2,
    columns: [
      { label: 'PO Ref', w: 1.25, bold: true, key: 'ref' },
      { label: 'Supplier', w: 2.55, key: 'supplier' },
      { label: 'Status', w: 1.2, key: 'status' },
      { label: 'Ord Qty', w: 0.95, align: 'right', val: (p) => `${fmtNum(p.orderedQty, 1)} ${p.uom || ''}`.trim() },
      { label: 'GRN Recd', w: 0.85, align: 'right', val: (p) => fmtNum(p.actualGrnReceivedQty, 1) },
      { label: 'Total (Incl.)', w: 1.3, align: 'right', bold: true, val: (p) => fmtInr(p.grandTotal, 0) },
      { label: 'Paid', w: 1.2, align: 'right', val: (p) => fmtInr(p.paidAmount, 0) },
      { label: 'Bill', w: 0.7, align: 'center', val: (p) => (p.hasBill ? 'Yes' : 'No'), color: (p) => (p.hasBill ? COLORS.emeraldText : COLORS.roseText) },
    ],
    rows: purchase.poList || [],
    maxRows: 15,
  });

  // ═══════════════════ PAGE 3: INVENTORY, PRODUCTION & QUALITY ═══════════════════
  pdf.newPage();

  const im = inv.metrics || {};
  pdf.drawSectionHeader('04', 'Inventory & Stock Position', 'As of today (FIFO RM + Lot-cost FG)', 'AS OF TODAY', COLORS.blueDark, 150);
  pdf.drawMiniKpiRow([
    { label: 'RM Value (FIFO Incl.)', value: metricValueText(im.rmValueFifoInclTax, 'inr'), status: im.rmValueFifoInclTax?.status, sub: `Excl: ${fmtInrShort(im.rmValueFifoExclTax?.value)}` },
    { label: 'FG Value (Lot Cost)', value: metricValueText(im.fgValueAtLotCost, 'inr'), status: im.fgValueAtLotCost?.status, sub: 'Stores/spares: Not tracked' },
    { label: 'RM Out / No Alert', value: `${im.rmOutOfStock?.value || 0} / ${im.rmNoAlertLevelCount || 0}`, status: 'partial', sub: `Below reorder: ${im.rmBelowReorder?.value || 0}` },
    { label: 'FG Out / Below ROP', value: `${im.fgOutOfStock?.value || 0} / ${im.fgBelowReorder?.value || 0}`, status: 'partial', sub: `Non-moving 90d: ${im.nonMovingFg90d?.value || 0}` },
    { label: 'Expired RM Lots', value: metricValueText(im.expiredRmLots, 'count'), status: (im.expiredRmLots?.value || 0) > 0 ? 'partial' : 'available', sub: `Non-moving RM: ${im.nonMovingRm90d?.value || 0}` },
  ]);

  const iChartH = 86;
  const iChartY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: 'RM Stock Ageing (Lot Count)',
    subtitle: 'Lot age buckets (0-30 / 31-60 / 61-90 / 90+ days)',
    rows: (inv.rmAgeingSeries || []).map((a) => ({ label: `${a.bucket} days`, value: a.lotCount, color: a.bucket === '90+' ? COLORS.rose : COLORS.blue })),
    x: ML,
    cy: iChartY,
    w: halfW,
    h: iChartH,
    valueFmt: (v) => `${fmtNum(v, 0)} lots`,
    maxRows: 4,
  });
  pdf.drawHorizontalBarCard({
    title: 'FG Stock Ageing (Lot Cost)',
    subtitle: 'Remaining lot value by age bucket',
    rows: (inv.fgAgeingSeries || []).map((a) => ({ label: `${a.bucket} days`, value: a.valueAtCost, color: COLORS.emerald })),
    x: ML + halfW + 8,
    cy: iChartY,
    w: halfW,
    h: iChartH,
    maxRows: 4,
  });
  pdf.addY(iChartH + 6);

  pdf.drawTable({
    title: 'Top Raw Materials by FIFO Valuation',
    subtitle: 'Per-item stock days avoid mixing units',
    totalAvailable: inv.rmItemsPagination?.total || null,
    rowH: 12.2,
    columns: [
      { label: 'Code', w: 1.2, key: 'code' },
      { label: 'Raw Material', w: 3.1, bold: true, key: 'name' },
      { label: 'UOM', w: 0.75, align: 'center', key: 'uom' },
      { label: 'Stock', w: 1.0, align: 'right', val: (x) => fmtNum(x.currentStock, 2) },
      { label: 'Avail', w: 1.0, align: 'right', val: (x) => fmtNum(x.availableStock, 2) },
      { label: 'Alert', w: 0.75, align: 'right', val: (x) => fmtNum(x.alertLevel, 1) },
      { label: 'FIFO Value', w: 1.3, align: 'right', bold: true, val: (x) => fmtInr(x.valuationFifo, 0) },
      { label: 'Stock Days', w: 0.9, align: 'right', val: (x) => (x.stockDays !== null ? `${fmtNum(x.stockDays, 0)}d` : '-') },
    ],
    rows: inv.rmItems || [],
    maxRows: 10,
  });

  // Production
  const prm = prod.metrics || {};
  pdf.drawSectionHeader('05', 'Production Performance', `BOM rows: ${prm.bomRowsCount || 0}  |  Capacity: Not tracked`, null, COLORS.blue, 140);
  pdf.drawMiniKpiRow([
    { label: 'Day-Output Plan %', value: metricValueText(prm.planAchievementDayOutputPct, 'pct'), status: prm.planAchievementDayOutputPct?.status, sub: 'Actual vs theoretical' },
    { label: 'Batch Header Plan %', value: metricValueText(prm.planAchievementBatchHeaderPct, 'pct'), status: prm.planAchievementBatchHeaderPct?.status, sub: 'Incl. in-progress batches' },
    { label: 'Yield %', value: metricValueText(prm.yieldPct, 'pct'), status: prm.yieldPct?.status, sub: `Legacy scrap: ${metricValueText(prm.scrapPctLegacy, 'pct')}` },
    { label: 'Cost / Unit (Header)', value: metricValueText(prm.costPerUnitBatchHeader, 'inr'), status: prm.costPerUnitBatchHeader?.status, sub: 'Batch header total cost' },
    { label: 'Cost / Unit (Day Out)', value: metricValueText(prm.costPerUnitDayOutput, 'inr'), status: prm.costPerUnitDayOutput?.status, sub: 'Day-output total cost' },
  ]);

  pdf.drawTable({
    title: 'Production Batches',
    subtitle: 'Both header cost and day-output cost shown transparently',
    totalAvailable: prod.batchListPagination?.total || null,
    rowH: 12.2,
    columns: [
      { label: 'Batch / Ref', w: 1.6, bold: true, val: (b) => b.batchNo || b.referenceNo },
      { label: 'Product', w: 2.2, key: 'productName' },
      { label: 'Line', w: 1.4, key: 'machineLine' },
      { label: 'Status', w: 1.1, key: 'status' },
      { label: 'Planned', w: 0.9, align: 'right', val: (b) => fmtNum(b.headerPlannedQty, 1) },
      { label: 'Good Out', w: 0.9, align: 'right', val: (b) => fmtNum(b.goodOutputQty, 1) },
      { label: 'Prog %', w: 0.8, align: 'right', val: (b) => (b.progressPct !== null ? `${fmtNum(b.progressPct, 1)}%` : '-') },
      { label: 'Hdr Cost', w: 1.1, align: 'right', bold: true, val: (b) => fmtInr(b.batchHeaderCost, 0) },
    ],
    rows: prod.batchList || [],
    maxRows: 10,
  });

  // Quality & Dispatch
  const qm = qual.metrics || {};
  pdf.drawSectionHeader('06', 'Quality, Maintenance & Dispatch', `Active Assets: ${qual.totalActiveAssets || 0}`, null, COLORS.blue, 115);
  pdf.drawMiniKpiRow([
    { label: 'Production FPY %', value: metricValueText(qm.productionFpyPct, 'pct'), status: qm.productionFpyPct?.status, sub: 'lab_production_test' },
    { label: 'GRN Lab Pass %', value: metricValueText(qm.grnLabPassPct, 'pct'), status: qm.grnLabPassPct?.status, sub: qm.grnLabPassPct?.note || '' },
    { label: 'Rework / Rejected', value: `${qm.reworkQty?.value ?? '-'} / ${qm.rejectedQty?.value ?? '-'}`, status: qm.rejectedQty?.status || 'empty', sub: 'Cost: No data yet' },
    { label: 'Downtime / OEE', value: metricValueText(qm.machineDowntimeHours, 'qty'), status: qm.oee?.status || 'empty', sub: 'No hardcoded OEE' },
    { label: 'On-Time Dispatch %', value: metricValueText(qm.onTimeDispatchPct, 'pct'), status: qm.onTimeDispatchPct?.status, sub: 'Complaints: Not tracked' },
  ]);

  const qBoxesH = 60;
  pdf.ensureSpace(qBoxesH + 6);
  const qbY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: 'QC Pass vs Fail',
    rows: (qual.passVsFail || []).map((x) => ({ label: x.source, value: x.pass, color: COLORS.emerald })),
    x: ML,
    cy: qbY,
    w: halfW,
    h: qBoxesH,
    valueFmt: (v) => `${fmtNum(v, 0)} pass`,
    maxRows: 2,
  });
  pdf.drawHorizontalBarCard({
    title: 'SO Dispatch Status',
    rows: (qual.dispatchStatusDonut || []).map((x) => ({ label: x.name, value: x.value, color: COLORS.cyan })),
    x: ML + halfW + 8,
    cy: qbY,
    w: halfW,
    h: qBoxesH,
    valueFmt: (v) => `${fmtNum(v, 0)}`,
    maxRows: 3,
  });
  pdf.addY(qBoxesH + 6);

  if ((qual.maintenanceDue || []).length > 0) {
    pdf.drawTable({
      title: 'Asset Maintenance Due (Next 30 Days / Overdue)',
      rowH: 12.2,
      columns: [
        { label: 'Asset ID', w: 1.4, bold: true, key: 'assetId' },
        { label: 'Asset Name', w: 3.1, key: 'assetName' },
        { label: 'Department', w: 1.8, key: 'department' },
        { label: 'Next Maint.', w: 1.4, val: (a) => fmtDateShort(a.nextMaintenance) },
        { label: 'Flag', w: 1.1, align: 'center', bold: true, val: (a) => (a.isOverdue ? 'OVERDUE' : 'DUE'), color: (a) => (a.isOverdue ? COLORS.roseText : COLORS.amberText) },
      ],
      rows: qual.maintenanceDue,
      maxRows: 5,
    });
  }

  // ═══════════════════ PAGE 4: EXPENSES & FINANCE ═══════════════════
  pdf.newPage();

  const em = exp.metrics || {};
  pdf.drawSectionHeader('07', 'Expenses & Department CapEx Budgets', 'CapEx budgets tracked separately from OpEx', null, COLORS.blue, 160);
  pdf.drawMiniKpiRow([
    { label: 'Total Expense (Incl.)', value: metricValueText(em.totalExpense, 'inr'), status: em.totalExpense?.status, sub: `${em.totalExpense?.count || 0} entries` },
    { label: 'Excl. GST', value: metricValueText(em.totalExpenseExclTax, 'inr'), status: em.totalExpenseExclTax?.status, sub: 'Taxable base' },
    { label: 'GST Input', value: metricValueText(em.totalGst, 'inr'), status: em.totalGst?.status, sub: 'CGST + SGST + IGST' },
    { label: 'Paid', value: metricValueText(em.paidAmount, 'inr'), status: 'available', sub: `${em.paidAmount?.count || 0} entries` },
    { label: 'Unpaid', value: metricValueText(em.unpaidAmount, 'inr'), status: (em.unpaidAmount?.value || 0) > 0 ? 'partial' : 'available', sub: `${em.unpaidAmount?.count || 0} entries · Appr: Not tracked` },
  ]);

  const eChartH = 96;
  const eChartY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: 'Top Expense Categories',
    subtitle: 'Operating expense head breakdown',
    rows: (exp.topCategories || []).map((c) => ({ label: c.name, value: c.value })),
    x: ML,
    cy: eChartY,
    w: halfW,
    h: eChartH,
    barColor: COLORS.amber,
    maxRows: 6,
  });
  pdf.drawHorizontalBarCard({
    title: 'CapEx Budget Utilization (Asset POs)',
    subtitle: 'Not comparable with operating expenses',
    rows: (exp.departmentCapexBudgets || []).map((b) => ({ label: b.department, value: b.utilized, color: COLORS.violet })),
    x: ML + halfW + 8,
    cy: eChartY,
    w: halfW,
    h: eChartH,
    maxRows: 7,
  });
  pdf.addY(eChartH + 6);

  pdf.drawTable({
    title: 'Expense Register (Filtered)',
    totalAvailable: exp.expenseListPagination?.total || null,
    rowH: 12.2,
    columns: [
      { label: 'Exp No', w: 1.25, bold: true, key: 'expenseNumber' },
      { label: 'Date', w: 1.0, val: (e) => fmtDateShort(e.date) },
      { label: 'Category', w: 2.0, key: 'category' },
      { label: 'Title', w: 2.65, key: 'title' },
      { label: 'Status', w: 0.9, align: 'center', val: (e) => e.paymentStatus, color: (e) => (String(e.paymentStatus).toUpperCase() === 'PAID' ? COLORS.emeraldText : COLORS.amberText) },
      { label: 'GST', w: 0.95, align: 'right', val: (e) => fmtInr(e.gstAmount, 0) },
      { label: 'Total', w: 1.25, align: 'right', bold: true, val: (e) => fmtInr(e.totalAmount, 0) },
    ],
    rows: exp.expenseList || [],
    maxRows: 10,
  });

  // Finance
  const fm = fin.metrics || {};
  pdf.drawSectionHeader('08', 'Finance, Liquidity & Ageing', 'Operating approx. is NOT net profit', null, COLORS.blue, 160);
  pdf.drawMiniKpiRow([
    { label: 'Gross Profit / Margin', value: metricValueText(fm.grossProfit, 'inr'), status: fm.grossProfit?.status, sub: `Margin: ${metricValueText(fm.grossMarginPct, 'pct')}`, smallVal: true },
    { label: 'Operating Approx.', value: metricValueText(fm.operatingApproximation, 'inr'), status: 'partial', sub: 'Excl. interest & tax', smallVal: true },
    { label: 'Cash & Bank Balance', value: metricValueText(fm.cashAndBankBalance, 'inr'), status: fm.cashAndBankBalance?.status, sub: 'As of today', smallVal: true },
    { label: 'AR (Invoices Only)', value: metricValueText(fm.receivablesInvoicesOnly, 'inr'), status: fm.receivablesInvoicesOnly?.status, sub: `DSO: ${fm.dsoDays?.value !== null && fm.dsoDays?.value !== undefined ? `${fmtNum(fm.dsoDays.value, 1)}d` : '-'}`, smallVal: true },
    { label: 'AP Gross / Net', value: fmtInrShort(fm.payablesGross?.value), status: 'available', sub: `Net: ${fmtInrShort(fm.payablesNet?.value)} | Cr: ${fmtInrShort(fm.payablesCredits?.value)}`, smallVal: true },
    { label: 'Payments Out (Period)', value: fmtInrShort(fm.paymentsOutInPeriod?.value), status: 'available', sub: `Collections In: ${fmtInrShort(fm.collectionsInPeriod?.value)}`, smallVal: true },
  ]);

  const fChartH = 92;
  const fChartY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: 'Cash & Bank Accounts (ERP Ledger)',
    subtitle: 'Static balance check vs imported bank statements',
    rows: (fin.cashByAccount || []).map((b) => ({ label: b.name, value: b.currentBalance, color: b.isStatic ? COLORS.amber : COLORS.emerald })),
    x: ML,
    cy: fChartY,
    w: halfW,
    h: fChartH,
    maxRows: 6,
  });
  pdf.drawGroupedColumnChart({
    title: 'AR vs AP Ageing Buckets',
    subtitle: 'AR invoices only · AP gross positive balances',
    series: fin.ageingStacked || [],
    keys: ['receivablesInvoicesOnly', 'payablesGross'],
    labels: ['AR (Inv Only)', 'AP (Gross)'],
    colors: [COLORS.blue, COLORS.rose],
    x: ML + halfW + 8,
    cy: fChartY,
    w: halfW,
    h: fChartH,
  });
  pdf.addY(fChartH + 6);

  if ((fin.importedStatementBalances || []).length > 0) {
    const stmtSummary = fin.importedStatementBalances
      .filter((s) => s.balance !== null)
      .map((s) => `${s.accountName}: ${fmtInr(s.balance, 2)} (${fmtDateShort(s.txnDate)})`)
      .join('  |  ');
    if (stmtSummary) {
      pdf.drawNoteStrip(`Imported Bank Statement Closing Balances:  ${stmtSummary}`, COLORS.blueTint, COLORS.blueBorder, COLORS.blueDark);
    }
  }

  pdf.drawTable({
    title: 'GST Register (Monthly)',
    rowH: 12.2,
    columns: [
      { label: 'Month', w: 1.5, bold: true, key: 'month' },
      { label: 'Input ITC', w: 2.1, align: 'right', val: (g) => fmtInr(g.inputItc, 2) },
      { label: 'Output GST', w: 2.1, align: 'right', val: (g) => fmtInr(g.outputGst, 2) },
      { label: 'Net Payable', w: 2.1, align: 'right', val: (g) => fmtInr(g.netPayable, 2) },
      { label: 'Carry-Fwd ITC', w: 2.2, align: 'right', bold: true, val: (g) => fmtInr(g.carryForwardItc, 2) },
    ],
    rows: fin.gstRegister || [],
    maxRows: 8,
  });

  pdf.drawTable({
    title: 'Top Payables Ageing by Party (AP)',
    rowH: 12.2,
    columns: [
      { label: 'Party Name', w: 3.1, bold: true, key: 'partyName' },
      { label: 'Total Out.', w: 1.4, align: 'right', bold: true, val: (p) => fmtInr(p.totalOutstanding, 0) },
      { label: 'Current', w: 1.1, align: 'right', val: (p) => fmtInr(p.currentDue, 0) },
      { label: '0-30d', w: 1.1, align: 'right', val: (p) => fmtInr(p.b0_30, 0) },
      { label: '31-60d', w: 1.1, align: 'right', val: (p) => fmtInr(p.b31_60, 0) },
      { label: '61-90d', w: 1.1, align: 'right', val: (p) => fmtInr(p.b61_90, 0) },
      { label: '90+d', w: 1.1, align: 'right', val: (p) => fmtInr(p.b90Plus, 0) },
    ],
    rows: fin.apAgeingByParty || [],
    maxRows: 10,
  });

  // ═══════════════════ PAGE 5: RECONCILIATION, HR & GOVERNANCE ═══════════════════
  pdf.newPage();

  pdf.drawSectionHeader('09', 'Overdue Payables & Payment Reconciliation', 'Positive balances separated from credits', null, COLORS.blue, 140);
  pdf.drawTable({
    title: 'Overdue Payable Documents',
    subtitle: 'Sorted by longest overdue days',
    rowH: 12.5,
    columns: [
      { label: 'Doc Type', w: 1.4, key: 'docType' },
      { label: 'Doc No', w: 1.5, bold: true, key: 'docNo' },
      { label: 'Party', w: 2.7, key: 'party' },
      { label: 'Due Date', w: 1.1, val: (d) => fmtDateShort(d.dueDate) },
      { label: 'Days Over', w: 0.9, align: 'right', bold: true, color: COLORS.roseText, val: (d) => `${fmtNum(d.daysOverdue, 0)}d` },
      { label: 'Grand Total', w: 1.2, align: 'right', val: (d) => fmtInr(d.grandTotal, 0) },
      { label: 'Balance', w: 1.2, align: 'right', bold: true, color: COLORS.roseText, val: (d) => fmtInr(d.balance, 0) },
    ],
    rows: fin.overduePayables || [],
    maxRows: 10,
    emptyMsg: 'No overdue payable documents.',
  });

  pdf.drawTable({
    title: 'Payment Reconciliation by Document Type',
    subtitle: 'Non-reversed payments allocated to ERP modules',
    rowH: 12.5,
    columns: [
      { label: 'Direction', w: 1.3, bold: true, key: 'direction', color: (p) => (p.direction === 'IN' ? COLORS.emeraldText : COLORS.roseText) },
      { label: 'Document Type', w: 3.4, key: 'docType' },
      { label: 'Payment Count', w: 2.0, align: 'right', val: (p) => fmtNum(p.paymentCount, 0) },
      { label: 'Allocated Amount', w: 3.3, align: 'right', bold: true, val: (p) => fmtInr(p.allocatedAmount, 2) },
    ],
    rows: fin.paymentReconciliation || [],
    maxRows: 8,
  });

  // HR
  const hrm = hr.metrics || {};
  pdf.drawSectionHeader('10', 'Human Resources', 'Safety Incidents: Not tracked', hr.paySummary?.restricted ? 'PAY RESTRICTED' : null, COLORS.violet, 140);
  pdf.drawMiniKpiRow([
    { label: 'Total Headcount', value: metricValueText(hrm.headcount, 'count'), status: hrm.headcount?.status, sub: `${hrm.headcount?.active || 0} active · ${hrm.headcount?.inactive || 0} inactive` },
    { label: 'Attendance %', value: metricValueText(hrm.attendancePct, 'pct'), status: hrm.attendancePct?.status, sub: hrm.attendancePct?.note || '' },
    { label: 'Overtime Hours', value: metricValueText(hrm.overtimeHours, 'qty'), status: hrm.overtimeHours?.status, sub: 'production_labour_logs' },
    {
      label: 'Monthly Gross Pay',
      value: hr.paySummary?.restricted ? 'Restricted' : fmtInr(hr.paySummary?.totalMonthlyGrossPay, 0),
      status: hr.paySummary?.restricted ? 'missing' : 'available',
      sub: hr.paySummary?.restricted ? 'MAIN_MASTER / ADMIN only' : `${hr.paySummary?.populatedCount || 0} staff · CTC: ${fmtInrShort(hr.paySummary?.totalYearlyCtc)}`,
      smallVal: true,
    },
  ]);

  const hrH = 124;
  const hrY = pdf.getY();
  pdf.drawHorizontalBarCard({
    title: 'Headcount by Role',
    subtitle: 'Active & inactive ERP user accounts',
    rows: (hr.headcountByRoleDonut || []).map((x) => ({ label: x.name, value: x.value, color: COLORS.blue })),
    x: ML,
    cy: hrY,
    w: CONTENT_W,
    h: hrH,
    valueFmt: (v) => `${fmtNum(v, 0)} staff`,
    maxRows: 8,
  });
  pdf.addY(hrH + 8);

  // Governance / Accounting Basis & Data Transparency Footer Box
  pdf.drawSectionHeader('11', 'Methodology & Data Transparency Notes', 'Strict no-hardcoding & live-DB policy', null, COLORS.slate600, 70);
  const notes = [
    'Net Sales = Invoice, Tax Invoice & POS only (excl. tax, excl. samples/cancelled) minus Sales Returns. Quotations & Sales Orders are strictly excluded.',
    'Receivables (AR) come strictly from Invoices/POS; Sales Orders are excluded even if present in live DB views.',
    'PO received quantities are summed from GRNReceiveItem.actualReceivedQty rather than RawMaterialPO.total_received_qty.',
    'Stock, Cash/Bank, Receivables, Payables, and Alerts reflect live positions "As of today" and ignore the selected date preset.',
    'No hardcoded sales targets (15k/day, 450k/month) or hardcoded OEE (92.4 x 88.0 x 98.2) are used anywhere in this report.',
    'Department budgets track Capital Expenditure (Asset POs) only and are not compared with Operating Expenses.',
    'Operating approximation (Gross Profit - Expenses) excludes interest & income tax and is not reported as Net Profit.',
    'Mixed units (KG, G, L, ML, NOS) are never added together; quantities are grouped by normalized UOM or shown per SKU.',
  ];
  const boxH = notes.length * 12 + 12;
  pdf.ensureSpace(boxH + 4);
  const bx = ML;
  const by = pdf.getY();
  doc.roundedRect(bx, by, CONTENT_W, boxH, 4).fillAndStroke(COLORS.slate50, COLORS.slate200);
  notes.forEach((n, idx) => {
    doc.font('Helvetica-Bold').fontSize(6).fillColor(COLORS.blue);
    pdf.textLine(`${idx + 1}.`, bx + 8, by + 7 + idx * 12);
    doc.font('Helvetica').fontSize(6).fillColor(COLORS.slate700);
    pdf.textLine(n, bx + 20, by + 7 + idx * 12, { width: CONTENT_W - 28 });
  });

  // Stamp running headers & footers across ALL pages with accurate Page X of Y
  pdf.applyRunningHeadersAndFooters();
  doc.end();
}

module.exports = { exportExcel, exportPdf, pdfText, fmtIstDateTime, buildPdfFilename };
