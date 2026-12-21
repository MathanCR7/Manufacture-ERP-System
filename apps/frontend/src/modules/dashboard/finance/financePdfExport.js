import { jsPDF } from 'jspdf';
import {
  DOC_TYPE_LABELS,
  fmtDateIst,
  fmtInrFull,
  fmtSignedInrExact,
  toNum,
} from './financeFormatters';

/**
 * Generates an attractive full-page landscape A4 Finance Dashboard PDF report
 * respecting active filters, using exact Indian currency (no K/L/Cr).
 */
export function downloadFinancePdf({
  periodLabel = 'All Time',
  resolvedFrom = '',
  resolvedTo = '',
  finDash = null,
  execFin = null,
  expensesData = null,
  alerts = [],
  ratios = {},
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 0;

  const drawHeader = (pageTitle, subtitle) => {
    doc.setFillColor(10, 110, 209);
    doc.rect(0, 0, pageW, 20, 'F');
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 20, pageW, 2, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(pageTitle, margin, 9.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(subtitle, margin, 15.5);

    const rangeText = resolvedFrom || resolvedTo
      ? `Period: ${resolvedFrom || 'Start'} to ${resolvedTo || 'Today'}`
      : `Period: ${periodLabel}`;
    doc.setFontSize(8.5);
    doc.text(rangeText, pageW - margin, 9.5, { align: 'right' });
    doc.text(`Generated: ${fmtDateIst(new Date())} (IST)`, pageW - margin, 15.5, { align: 'right' });
    y = 28;
  };

  const ensureSpace = (needed, title = 'Finance Dashboard Report (contd.)') => {
    if (y + needed > pageH - 12) {
      doc.addPage();
      drawHeader(title, 'Exact Indian Currency (INR) · Live PostgreSQL Snapshot');
    }
  };

  const drawSectionTitle = (title) => {
    ensureSpace(12);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 6.8, 'F');
    doc.setFillColor(10, 110, 209);
    doc.rect(margin, y, 2, 6.8, 'F');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(title, margin + 4.5, y + 4.7);
    y += 9;
  };

  const drawTable = (headers, rows, colWidths, rightCols = new Set()) => {
    ensureSpace(14);
    const drawRowHeader = () => {
      doc.setFillColor(30, 41, 59);
      doc.rect(margin, y, contentW, 6, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      let x = margin;
      headers.forEach((h, i) => {
        const w = colWidths[i];
        doc.text(String(h), rightCols.has(i) ? x + w - 2 : x + 2, y + 4.1, {
          align: rightCols.has(i) ? 'right' : 'left',
        });
        x += w;
      });
      y += 6;
    };

    drawRowHeader();
    rows.forEach((r, idx) => {
      if (y + 5.8 > pageH - 12) {
        doc.addPage();
        drawHeader('Finance Dashboard Report (contd.)', 'Filtered Live Report · Asia/Kolkata');
        drawRowHeader();
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, 5.4, 'F');
      }
      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      let x = margin;
      r.forEach((cell, i) => {
        const w = colWidths[i];
        const raw = String(cell ?? '—');
        const maxChars = Math.max(8, Math.floor(w / 1.75));
        const text = raw.length > maxChars ? `${raw.slice(0, maxChars - 1)}…` : raw;
        doc.text(text, rightCols.has(i) ? x + w - 2 : x + 2, y + 3.8, {
          align: rightCols.has(i) ? 'right' : 'left',
        });
        x += w;
      });
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + 5.4, margin + contentW, y + 5.4);
      y += 5.4;
    });
    y += 4;
  };

  // Page 1: Header + 10 KPI Cards Grid
  drawHeader('Manufacturing ERP — Finance Dashboard Report', 'Exact Indian Currency (INR) · Live Cash, AR/AP, Bank Statements, GST & Expenses');

  const kpi = finDash?.kpi || {};
  const bankSummary = finDash?.bankLedgerSummary || {};
  const em = execFin?.metrics || {};
  const expM = expensesData?.metrics || {};

  const kpiCards = [
    ['1. Gross Profit', fmtSignedInrExact(em.grossProfit?.value ?? 0), `Margin: ${em.grossMarginPct?.value ?? 0}%`],
    ['2. Operating Approx.', fmtSignedInrExact(em.operatingApproximation?.value ?? 0), 'Gross profit − expenses'],
    ['3. Total Billed', fmtInrFull(kpi.totalBilled), `Settled: ${ratios.settlementRate || 0}%`],
    ['4. Payments Out', fmtInrFull(em.paymentsOutInPeriod?.value ?? kpi.totalPaid), `In: ${fmtInrFull(em.collectionsInPeriod?.value ?? 0)}`],
    ['5. ERP Cash & Bank', fmtInrFull(kpi.totalLiquidCash), 'Static (= opening)'],
    ['6. Bank Stmt Bal.', fmtInrFull(bankSummary.currentLedgerBalance), `${bankSummary.txnCount || 0} txns`],
    ['7. AR (Invoices Only)', fmtInrFull(em.receivablesInvoicesOnly?.value ?? 0), `Drift: ${fmtSignedInrExact(execFin?.liveViewDriftAmount ?? 0)}`],
    ['8. AP Net Payables', fmtInrFull(em.payablesNet?.value ?? ratios.payablesNet), `Gross: ${fmtInrFull(em.payablesGross?.value ?? ratios.payablesGross)}`],
    ['9. Total Expenses', fmtInrFull(expM.totalExpense?.value ?? 0), `${expM.totalExpense?.count || 0} entries`],
    ['10. GST Carry-Fwd ITC', fmtInrFull(kpi.carryForwardItc || kpi.itcBalance), `Net payable: ${fmtInrFull(kpi.netGstPayable)}`],
  ];

  const cardCols = 5;
  const gap = 3;
  const cardW = (contentW - gap * (cardCols - 1)) / cardCols;
  const cardH = 17;
  kpiCards.forEach((c, idx) => {
    const col = idx % cardCols;
    const row = Math.floor(idx / cardCols);
    const cx = margin + col * (cardW + gap);
    const cy = y + row * (cardH + gap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(cx, cy, cardW, cardH, 1.5, 1.5, 'FD');
    doc.setFillColor(10, 110, 209);
    doc.rect(cx, cy, cardW, 1.4, 'F');
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(c[0].toUpperCase(), cx + 2.5, cy + 5.2);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(c[1], cx + 2.5, cy + 10.6);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.text(c[2], cx + 2.5, cy + 14.8);
  });
  y += cardH * 2 + gap + 6;

  // Alerts
  if (alerts.length > 0) {
    drawSectionTitle(`Active Finance Alerts & Data Notes (${alerts.length})`);
    drawTable(
      ['Severity', 'Alert / Finding', 'Notes'],
      alerts.slice(0, 12).map((a) => [a.severity, a.title, a.note || '—']),
      [26, 120, contentW - 146]
    );
  }

  // Doc Type Summary
  const docTypes = Array.isArray(finDash?.docTypeSummary) ? finDash.docTypeSummary : [];
  if (docTypes.length > 0) {
    drawSectionTitle('Document Type Summary (v_finance_documents)');
    drawTable(
      ['Document Type', 'Direction', 'Count', 'Billed (INR)', 'Paid (INR)', 'Balance (INR)'],
      docTypes.map((r) => [
        DOC_TYPE_LABELS[r.doc_type] || r.doc_type,
        r.direction,
        String(r.count || 0),
        fmtInrFull(r.total),
        fmtInrFull(r.paid),
        fmtInrFull(r.balance),
      ]),
      [66, 36, 22, 50, 50, contentW - 224],
      new Set([2, 3, 4, 5])
    );
  }

  // Cash & Bank vs Imported Statements
  const bankRows = Array.isArray(execFin?.cashByAccount) ? execFin.cashByAccount : (finDash?.bankBalances || []);
  if (bankRows.length > 0) {
    drawSectionTitle('Cash & Bank Accounts (ERP) — Static Opening Balance Check');
    drawTable(
      ['Account Name', 'Type', 'Opening Balance', 'Current Balance', 'Status'],
      bankRows.map((b) => [
        b.name,
        b.type || 'BANK',
        fmtInrFull(b.openingBalance ?? b.current_balance ?? 0),
        fmtInrFull(b.currentBalance ?? b.current_balance ?? 0),
        b.isStatic ? 'Static (= opening)' : 'Active',
      ]),
      [90, 32, 52, 52, contentW - 226],
      new Set([2, 3])
    );
  }

  const stmtAccts = Array.isArray(finDash?.bankStatementAccounts) ? finDash.bankStatementAccounts : [];
  if (stmtAccts.length > 0) {
    drawSectionTitle('Imported Bank Statement Accounts (bank_txn Ledger)');
    drawTable(
      ['Account', 'Bank', 'Txns', 'Inward (Cr)', 'Outward (Dr)', 'Calculated Balance'],
      stmtAccts.map((a) => [
        a.account_name,
        a.bank_name || '—',
        String(a.txn_count || 0),
        fmtInrFull(a.total_inward),
        fmtInrFull(a.total_outward),
        fmtInrFull(a.current_balance),
      ]),
      [52, 62, 22, 46, 46, contentW - 228],
      new Set([2, 3, 4, 5])
    );
  }

  // GST Register
  const gstRows = Array.isArray(execFin?.gstRegister) ? execFin.gstRegister : [];
  if (gstRows.length > 0) {
    drawSectionTitle('Monthly GST Register (v_gst_register)');
    drawTable(
      ['Month', 'Input ITC (INR)', 'Output GST (INR)', 'Net Payable (INR)', 'Carry-Forward ITC'],
      gstRows.map((g) => [
        g.month,
        fmtInrFull(g.inputItc),
        fmtInrFull(g.outputGst),
        fmtInrFull(g.netPayable),
        fmtInrFull(g.carryForwardItc),
      ]),
      [42, 58, 58, 58, contentW - 216],
      new Set([1, 2, 3, 4])
    );
  }

  // Overdue Payables
  const overduePay = Array.isArray(execFin?.overduePayables) ? execFin.overduePayables : [];
  if (overduePay.length > 0) {
    drawSectionTitle(`Overdue Payables (Top ${Math.min(25, overduePay.length)} of ${overduePay.length})`);
    drawTable(
      ['Type', 'Doc No', 'Party', 'Due Date', 'Days Over', 'Balance (INR)'],
      overduePay.slice(0, 25).map((p) => [
        DOC_TYPE_LABELS[p.docType] || p.docType,
        p.docNo,
        p.party,
        fmtDateIst(p.dueDate),
        String(p.daysOverdue || 0),
        fmtInrFull(p.balance),
      ]),
      [42, 44, 92, 32, 22, contentW - 232],
      new Set([4, 5])
    );
  }

  // Expense Categories
  const expCats = Array.isArray(finDash?.expenseShares) ? finDash.expenseShares : [];
  if (expCats.length > 0) {
    drawSectionTitle('Operating Expenses by Category');
    drawTable(
      ['Category', 'Entries', 'Total Amount (INR)'],
      expCats.map((e) => [e.category || 'General', String(e.count || 0), fmtInrFull(e.total_amount)]),
      [140, 40, contentW - 180],
      new Set([1, 2])
    );
  }

  // CapEx Budgets
  const budgets = Array.isArray(expensesData?.departmentCapexBudgets) ? expensesData.departmentCapexBudgets : [];
  if (budgets.length > 0) {
    drawSectionTitle('Department CapEx Budgets vs Actual (Asset POs — Not OpEx)');
    drawTable(
      ['Department', 'FY', 'Allocated', 'Utilized', 'Remaining', 'Util %'],
      budgets.map((b) => [
        b.department,
        b.fiscalYear || '—',
        fmtInrFull(b.allocated),
        fmtInrFull(b.utilized),
        fmtInrFull(b.remaining),
        b.utilizationPct !== null && b.utilizationPct !== undefined ? `${toNum(b.utilizationPct).toFixed(2)}%` : '—',
      ]),
      [62, 32, 46, 46, 46, contentW - 232],
      new Set([2, 3, 4, 5])
    );
  }

  // Footer page numbers
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setTextColor(148, 163, 184);
    doc.setFontSize(7.2);
    doc.text(`Manufacturing ERP · Finance Dashboard · Page ${p} of ${totalPages}`, pageW / 2, pageH - 5, { align: 'center' });
  }

  const slug = String(periodLabel || 'all').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  doc.save(`finance-dashboard-${slug}.pdf`);
}
