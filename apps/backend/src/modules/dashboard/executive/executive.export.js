'use strict';

const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');

function fmtInr(v) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return 'Not tracked';
  return `Rs ${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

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
  summarySheet.addRow({ kpi: 'Period', value: bundle.range.label, prev: bundle.range.prevFrom ? `${bundle.range.prevFrom} to ${bundle.range.prevTo}` : '—', status: 'info', note: `Generated ${bundle.generatedAt} (${bundle.range.timezone})` });
  for (const [key, m] of Object.entries(bundle.summary.kpis || {})) {
    summarySheet.addRow({
      kpi: key,
      value: m.value ?? (m.status === 'missing' ? 'Not tracked' : 'No data yet'),
      prev: m.previousValue ?? '—',
      chg: m.changePct !== null && m.changePct !== undefined ? `${m.changePct}%` : '—',
      status: m.status,
      note: m.note || '',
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

async function exportPdf(bundle, res) {
  const doc = new PDFDocument({ margin: 36, size: 'A4' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="executive-dashboard-${bundle.range.preset}.pdf"`);
  doc.pipe(res);

  doc.fontSize(18).font('Helvetica-Bold').text('Executive Dashboard Report');
  doc.fontSize(9).font('Helvetica').fillColor('#475569').text(`Period: ${bundle.range.label}  |  Generated: ${bundle.generatedAt} (${bundle.range.timezone})`);
  doc.moveDown(1);

  doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text('10 Key KPIs');
  doc.moveDown(0.3);
  for (const [key, m] of Object.entries(bundle.summary.kpis || {})) {
    const valStr = typeof m.value === 'number' && !['grnsReceived', 'productionOutput'].includes(key)
      ? fmtInr(m.value)
      : (m.value ?? (m.status === 'missing' ? 'Not tracked' : 'No data yet'));
    doc.fontSize(9).font('Helvetica-Bold').fillColor('#1e293b').text(`${key}: ${valStr}`, { continued: true });
    doc.font('Helvetica').fillColor('#64748b').text(`  [${m.status}] ${m.note || ''}`);
  }

  doc.moveDown(1);
  doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a').text(`Active Alerts (${bundle.alerts.items.length})`);
  doc.moveDown(0.3);
  for (const a of (bundle.alerts.items || []).slice(0, 25)) {
    doc.fontSize(8.5).font('Helvetica').fillColor(a.severity === 'CRITICAL' ? '#dc2626' : a.severity === 'WARNING' ? '#b45309' : '#334155')
      .text(`[${a.severity}] ${a.title}`);
  }

  doc.end();
}

module.exports = { exportExcel, exportPdf };
