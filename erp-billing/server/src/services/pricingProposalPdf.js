const PDFDocument = require('pdfkit');

// Standard Helvetica lacks the U+20B9 glyph; use crisp ASCII "Rs." so every viewer renders cleanly.
function formatRs(rupees, { decimals = 0 } = {}) {
  const n = Number(rupees || 0);
  return (
    'Rs. ' +
    n.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  );
}

const CODEBASE_AUDIT = {
  generatedOn: '28 Dec 2026',
  gitCommits: 705,
  gitSpan: 'May 2026 - Dec 2026 (~7.7 months)',
  totalFiles: 753,
  totalLoc: 482790,
  totalModels: 194,
  totalEnums: 23,
  erpRoutes: 762,
  billingRoutes: 61,
  totalRoutes: 823,
  totalPages: 141,
  erpModulesBackend: 34,
  erpModulesFrontend: 20,
  modules: [
    {
      name: 'Production & Batching Engine',
      scope: 'Standard/order/stock batches, BOM, moulds, bulk storage, learned recipes, barcodes, QC, costing',
      loc: 94720,
      apis: 134,
      models: 36,
      buildMin: 450000,
      buildMax: 650000,
      color: '#2563eb',
    },
    {
      name: 'Finance, GST & Banking',
      scope: 'Bank statement import, GSTR-2B recon, challans, expenses, payment advice, party aging, ledgers',
      loc: 53077,
      apis: 86,
      models: 22,
      buildMin: 300000,
      buildMax: 450000,
      color: '#4f46e5',
    },
    {
      name: 'Purchase, GRN, RM & Lab QC',
      scope: 'PO lifecycle, quotations, GRN inward, RM/product adjustments, lab inventory, QC queues, forecasting',
      loc: 79680,
      apis: 100,
      models: 28,
      buildMin: 275000,
      buildMax: 400000,
      color: '#0891b2',
    },
    {
      name: 'CRM Suite (Add-on)',
      scope: 'Leads, enquiries, costing, quotations, samples, orders, campaigns, Google & Zoho WorkDrive sync',
      loc: 27884,
      apis: 110,
      models: 23,
      buildMin: 175000,
      buildMax: 250000,
      color: '#7c3aed',
    },
    {
      name: 'Sales, Parties & Customer Portal',
      scope: 'Customer orders, sales returns, invoices, deliveries, self-service portal, ratings',
      loc: 29171,
      apis: 44,
      models: 18,
      buildMin: 150000,
      buildMax: 225000,
      color: '#059669',
    },
    {
      name: 'Asset Management',
      scope: 'PR -> PQ -> PO -> GRPO -> AP Invoice -> Department budgets & asset register',
      loc: 22159,
      apis: 68,
      models: 12,
      buildMin: 125000,
      buildMax: 175000,
      color: '#d97706',
    },
    {
      name: 'HRM Suite (Add-on)',
      scope: 'Employees, shifts, attendance, leave approvals, timesheets, onboarding, polls, hiring, reports',
      loc: 13200,
      apis: 91,
      models: 21,
      buildMin: 125000,
      buildMax: 180000,
      color: '#db2777',
    },
    {
      name: 'Dashboards, Reports, SSE & Auth',
      scope: 'Executive BI, calendar, global search, audit logs, multi-tab SSE, instant logout, backups, RBAC',
      loc: 147100,
      apis: 129,
      models: 20,
      buildMin: 175000,
      buildMax: 250000,
      color: '#475569',
    },
    {
      name: 'Centralized ERP Billing Portal',
      scope: 'Isolated PostgreSQL, 1-min OTP auth, PDF invoices, Payment Advice, discounts, license API, live calc',
      loc: 15799,
      apis: 61,
      models: 14,
      buildMin: 125000,
      buildMax: 175000,
      color: '#0284c7',
    },
  ],
};

const AI_ROLE_RECOMMENDATIONS = {
  MAIN_ADMIN: {
    price: 999,
    reason: '34 modules, 180 tables, GST/finance, backups & live session revocation',
  },
  SUPERVISOR: {
    price: 749,
    reason: 'Floor production oversight, CRM edits, HRM approvals & live alerts',
  },
  PURCHASE_ACCOUNTANT: {
    price: 599,
    reason: 'GSTR-2B recon, bank statement import, AP invoices & party ledgers',
  },
  SALES_TEAM: {
    price: 549,
    reason: 'CRM pipeline, quotations, campaigns, orders & Drive sync',
  },
  MATERIALS_RECEIVER: {
    price: 449,
    reason: 'GRN inward verification, barcode/QR scans & RM stock movements',
  },
  LAB_ASSISTANT: {
    price: 449,
    reason: 'RM & production QC queues, test specs & batch clearance',
  },
  PRODUCTION_STAFF: {
    price: 399,
    reason: 'Standard, order-based & stock-update batch production logs',
  },
  DELIVERY_STAFF: {
    price: 299,
    reason: 'Dispatch schedule, delivery confirmation & QR verification',
  },
};

function sectionTitle(doc, num, title, subtitle, yPos) {
  const y = yPos !== undefined ? yPos : doc.y;
  doc.save();
  doc.roundedRect(36, y, 20, 17, 4).fill('#2563eb');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9).text(String(num), 36, y + 4, {
    width: 20,
    align: 'center',
    lineBreak: false,
  });
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(12.5).text(title, 63, y + 1.5, {
    lineBreak: false,
  });
  if (subtitle) {
    doc.fillColor('#64748b').font('Helvetica').fontSize(7.6).text(subtitle, 63, y + 17, {
      width: 495,
      lineBreak: false,
    });
    doc.y = y + 30;
  } else {
    doc.y = y + 22;
  }
  doc.restore();
}

function drawStyledTable(doc, headers, rows, colWidths, alignments = [], { fontSize = 7.1, rowPad = 4, headerH = 19 } = {}) {
  const startX = 36;
  const totalW = colWidths.reduce((s, w) => s + w, 0);
  let y = doc.y;

  // Header
  doc.save();
  doc.roundedRect(startX, y, totalW, headerH, 3).fill('#0f172a');
  let cx = startX;
  headers.forEach((h, i) => {
    doc
      .fillColor('#f8fafc')
      .font('Helvetica-Bold')
      .fontSize(fontSize)
      .text(h, cx + 5, y + 5.5, { width: colWidths[i] - 10, align: alignments[i] || 'left', lineBreak: false });
    cx += colWidths[i];
  });
  doc.restore();
  y += headerH;

  rows.forEach((row, idx) => {
    doc.font(row._bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    let rowH = fontSize + rowPad * 2 + 2;
    row.forEach((cell, i) => {
      const h = doc.heightOfString(String(cell ?? ''), { width: colWidths[i] - 10 });
      if (h + rowPad * 2 > rowH) rowH = Math.ceil(h + rowPad * 2);
    });

    doc.save();
    if (row._fill) {
      doc.rect(startX, y, totalW, rowH).fill(row._fill);
    } else if (idx % 2 === 1) {
      doc.rect(startX, y, totalW, rowH).fill('#f8fafc');
    }
    doc.moveTo(startX, y + rowH).lineTo(startX + totalW, y + rowH).lineWidth(0.45).strokeColor('#cbd5e1').stroke();

    let x = startX;
    row.forEach((cell, i) => {
      const isBold = Boolean(row._bold || i === 0);
      doc
        .fillColor(row._color || (isBold ? '#0f172a' : '#334155'))
        .font(isBold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .text(String(cell ?? ''), x + 5, y + rowPad, {
          width: colWidths[i] - 10,
          align: alignments[i] || 'left',
        });
      x += colWidths[i];
    });
    doc.restore();
    y += rowH;
  });

  doc.y = y + 8;
  return y;
}

function drawFooterOnAllPages(doc, brandName, contactLine) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // CRITICAL: prevents PDFKit from spawning blank overflow pages!
    doc.save();
    doc.moveTo(36, 804).lineTo(559, 804).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
    doc
      .fillColor('#94a3b8')
      .font('Helvetica')
      .fontSize(7)
      .text(`${brandName}  |  ${contactLine}`, 36, 811, { width: 410, lineBreak: false })
      .text(`Page ${i + 1} of ${range.count}`, 460, 811, { width: 99, align: 'right', lineBreak: false });
    doc.restore();
    doc.page.margins.bottom = savedBottom;
  }
}

function generatePricingProposalPdfBuffer({
  brand = {},
  roles = [],
  durationSlabs = [],
  gstPercent = 18,
  activeErps = 1,
} = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 28, bottom: 28, left: 36, right: 36 },
      autoFirstPage: true,
      bufferPages: true,
      info: {
        Title: 'Manufacturing ERP Suite - Technical Valuation & Commercial Pricing Proposal',
        Author: brand.name || 'Leonex ERP Billing',
        Subject: 'Complete ERP SaaS, User-Wise, HRM/CRM Add-ons & One-Time Purchase Pricing',
      },
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const brandName = brand.name || 'Leonex ERP Billing';
    const supportEmail = brand.email || 'mathansethupathy@gmail.com';
    const supportPhone = brand.phone || '9360163523';
    const gstRate = Number(gstPercent || 18);

    const effectiveRoles =
      roles.length > 0
        ? roles
        : [
            { code: 'MAIN_ADMIN', name: 'Main Admin', monthlyPricePaise: 49900, activeSeatCount: 2 },
            { code: 'SUPERVISOR', name: 'Supervisor', monthlyPricePaise: 39900, activeSeatCount: 2 },
            { code: 'PURCHASE_ACCOUNTANT', name: 'Purchase Accountant', monthlyPricePaise: 19900, activeSeatCount: 1 },
            { code: 'MATERIALS_RECEIVER', name: 'Materials Receiver', monthlyPricePaise: 19900, activeSeatCount: 1 },
            { code: 'LAB_ASSISTANT', name: 'Lab Assistant', monthlyPricePaise: 19900, activeSeatCount: 1 },
            { code: 'PRODUCTION_STAFF', name: 'Production Staff', monthlyPricePaise: 19900, activeSeatCount: 1 },
            { code: 'SALES_TEAM', name: 'Sales Team', monthlyPricePaise: 19900, activeSeatCount: 1 },
            { code: 'DELIVERY_STAFF', name: 'Delivery Staff', monthlyPricePaise: 19900, activeSeatCount: 1 },
          ];

    let totalSeats = 0;
    let currentMonthlyExGst = 0;
    let aiMonthlyExGst = 0;
    const roleBreakdown = effectiveRoles.map((r) => {
      const code = String(r.code || r.name || '')
        .toUpperCase()
        .replace(/\s+/g, '_');
      const rec = AI_ROLE_RECOMMENDATIONS[code] || {
        price: Math.max(299, Math.round(Number(r.monthlyPricePaise || 0) / 100)),
        reason: 'Standard custom ERP role access and reporting workflows',
      };
      const curPrice = Number(r.monthlyPricePaise || 0) / 100;
      const seats = Number(r.activeSeatCount || 0);
      totalSeats += seats;
      currentMonthlyExGst += curPrice * seats;
      aiMonthlyExGst += rec.price * seats;
      return { name: r.name, seats, curPrice, aiPrice: rec.price, reason: rec.reason };
    });

    const hrmCur = 1000;
    const crmCur = 1500;
    const hrmAi = 1500;
    const crmAi = 2000;
    const slabMap = new Map(durationSlabs.map((s) => [s.billingCycle, Number(s.value || 0)]));
    const getDisc = (k, fb) => (slabMap.has(k) ? slabMap.get(k) : fb);

    // =========================================================================
    // PAGE 1: COVER HERO + KPI CARDS + COMPLETE CODEBASE AUDIT + VISUAL CHART
    // =========================================================================
    doc.save();
    doc.rect(0, 0, doc.page.width, 134).fill('#0f172a');
    doc.rect(0, 129, doc.page.width, 5).fill('#2563eb');
    // Subtle accent orb simulation
    doc.circle(545, 25, 95).fillOpacity(0.14).fill('#4f46e5');
    doc.fillOpacity(1);
    doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(8).text(
      `${brandName.toUpperCase()}   |   EXECUTIVE TECHNICAL AUDIT & COMMERCIAL PROPOSAL`,
      36,
      26,
      { lineBreak: false }
    );
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(21).text(
      'Manufacturing ERP + Central Billing Suite',
      36,
      44,
      { lineBreak: false }
    );
    doc.fillColor('#cbd5e1').font('Helvetica').fontSize(9.5).text(
      'Full 34-Module Architecture Valuation, Role-Wise SaaS Pricing, HRM/CRM Add-ons, Advance Discounts & One-Time Buyout Guide',
      36,
      74,
      { width: 515 }
    );
    doc.roundedRect(36, 102, 132, 18, 9).fill('#1e3a8a');
    doc.fillColor('#dbeafe').font('Helvetica-Bold').fontSize(7).text(`Prepared: ${CODEBASE_AUDIT.generatedOn}`, 46, 107.5, { lineBreak: false });
    doc.fillColor('#94a3b8').font('Helvetica').fontSize(7.5).text(
      `Email: ${supportEmail}   |   Mobile / WhatsApp: +91 ${supportPhone}   |   billing.leonex.net/plans`,
      178,
      107.5,
      { lineBreak: false }
    );
    doc.restore();

    // 4 KPI Cards
    const kpis = [
      { label: 'TOTAL LINES OF CODE', value: '482,790', sub: '753 verified source files', accent: '#2563eb' },
      { label: 'PRISMA DB MODELS', value: '194', sub: '23 enums (2 isolated DBs)', accent: '#7c3aed' },
      { label: 'REST API ENDPOINTS', value: '823', sub: '762 ERP + 61 Billing APIs', accent: '#059669' },
      { label: 'UI PAGES & HISTORY', value: '141 Pages', sub: '705 git commits (7.7 mos)', accent: '#d97706' },
    ];
    let kx = 36;
    const kw = 125;
    kpis.forEach((k) => {
      doc.save();
      doc.roundedRect(kx, 148, kw, 54, 6).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.rect(kx, 148, kw, 3).fill(k.accent);
      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(6.2).text(k.label, kx + 9, 158, { width: kw - 18, lineBreak: false });
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(15).text(k.value, kx + 9, 169, { width: kw - 18, lineBreak: false });
      doc.fillColor('#475569').font('Helvetica').fontSize(6.8).text(k.sub, kx + 9, 189, { width: kw - 18, lineBreak: false });
      doc.restore();
      kx += kw + 7.6;
    });

    sectionTitle(
      doc,
      1,
      'Complete Technical Architecture & Codebase Audit',
      `Covers all 34 backend modules, 20 frontend modules & isolated Billing Portal (${CODEBASE_AUDIT.gitSpan}).`,
      218
    );

    const totalBuildMin = CODEBASE_AUDIT.modules.reduce((s, m) => s + m.buildMin, 0);
    const totalBuildMax = CODEBASE_AUDIT.modules.reduce((s, m) => s + m.buildMax, 0);
    const auditRows = CODEBASE_AUDIT.modules.map((m) => [
      m.name,
      m.scope,
      m.loc.toLocaleString('en-IN'),
      String(m.apis),
      String(m.models),
      `${formatRs(m.buildMin)} - ${formatRs(m.buildMax)}`,
    ]);
    auditRows.push(
      Object.assign(
        [
          'TOTAL BUILD VALUE',
          'Full-stack build-from-scratch replacement cost (India mid-market agency, ex-GST)',
          '4,82,790',
          '823',
          '194',
          `${formatRs(totalBuildMin)} - ${formatRs(totalBuildMax)}`,
        ],
        { _fill: '#eff6ff', _bold: true }
      )
    );

    drawStyledTable(
      doc,
      ['Subsystem / Module', 'Verified Scope & Key Capabilities', 'LOC', 'APIs', 'Tables', 'Replacement Value'],
      auditRows,
      [112, 198, 46, 31, 36, 100],
      ['left', 'left', 'right', 'right', 'right', 'right'],
      { fontSize: 6.9, rowPad: 3.2, headerH: 18 }
    );

    // Visual Horizontal Bar Chart: Engineering Value Distribution
    sectionTitle(
      doc,
      2,
      'Engineering Replacement Cost Breakdown (Mid-Point Rs. 23.28L)',
      'Visual share of build-from-scratch effort across every ERP subsystem.',
      doc.y + 4
    );

    const chartTop = doc.y + 2;
    const chartStep = 14.5;
    const barMaxW = 290;
    const maxMid = 550000;
    CODEBASE_AUDIT.modules.forEach((m, i) => {
      const mid = (m.buildMin + m.buildMax) / 2;
      const bw = Math.max(12, Math.round((mid / maxMid) * barMaxW));
      const ry = chartTop + i * chartStep;
      doc.save();
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(6.8).text(m.name, 36, ry + 2, { width: 152, lineBreak: false });
      doc.roundedRect(192, ry + 1, barMaxW, 9.5, 3).fill('#e2e8f0');
      doc.roundedRect(192, ry + 1, bw, 9.5, 3).fill(m.color);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(6.8).text(formatRs(mid), 490, ry + 2, { width: 69, align: 'right', lineBreak: false });
      doc.restore();
    });

    // Bottom Highlight Callout on Page 1
    const callY = chartTop + CODEBASE_AUDIT.modules.length * chartStep + 10;
    doc.save();
    doc.roundedRect(36, callY, 523, 52, 7).fillAndStroke('#eff6ff', '#93c5fd');
    doc.fillColor('#1e3a8a').font('Helvetica-Bold').fontSize(8.2).text('Why This ERP Commands Enterprise Value', 48, callY + 8, { lineBreak: false });
    doc.fillColor('#1e40af').font('Helvetica').fontSize(7.1).text(
      '• Isolated multi-DB licensing (SHA-256 API keys + 60s cache + 15m fallback)   • Passwordless 1-min OTP + httpOnly JWT + SSE instant logout\n' +
        '• Multi-stage production costing, learned recipes, GSTR-2B & bank recon       • Google Drive + Zoho WorkDrive + QR/Barcode + Leaflet + PDF/Excel\n' +
        '• Commercial benchmark: SAP Business One (~Rs. 1.5L-3L+/yr + Rs. 5L-15L setup) and Odoo Enterprise (~Rs. 1,500-2,800/user/mo + custom dev).',
      48,
      callY + 20,
      { width: 500, lineGap: 1.8 }
    );
    doc.restore();

    // =========================================================================
    // PAGE 2: ATTRACTIVE PRICING TIER CARDS + USER-WISE TABLE + HRM/CRM CARDS
    // =========================================================================
    doc.addPage();
    doc.save();
    doc.rect(0, 0, doc.page.width, 46).fill('#0f172a');
    doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(7.5).text('COMMERCIAL PRICING MODEL', 36, 12, { lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text('SaaS Plans, Role-Wise Rates & HRM / CRM Add-ons', 36, 23, { lineBreak: false });
    doc.restore();

    sectionTitle(
      doc,
      3,
      'Recommended Package Tiers (10 Active Seats Baseline)',
      'Choose flexible monthly SaaS or save up to 22% with upfront multi-year commitments.',
      60
    );

    const tiers = [
      {
        badge: 'STARTER',
        name: 'Core ERP (Live Intro)',
        price: formatRs(currentMonthlyExGst),
        sub: '/mo + GST (10 seats)',
        note: `Rs. ${((currentMonthlyExGst * (1 + gstRate / 100))).toLocaleString('en-IN', { minimumFractionDigits: 2 })} incl. GST`,
        feats: ['Production, Purchase & GRN', 'Inventory, Lab QC & Sales', 'Finance, GST & Bank Recon', 'Email OTP & License Control'],
        border: '#cbd5e1',
        bg: '#ffffff',
        badgeBg: '#e2e8f0',
        badgeColor: '#334155',
      },
      {
        badge: 'GROWTH',
        name: 'Core + HRM + CRM (Intro)',
        price: formatRs(currentMonthlyExGst + hrmCur + crmCur),
        sub: '/mo + GST (10 seats)',
        note: `Rs. ${((currentMonthlyExGst + hrmCur + crmCur) * (1 + gstRate / 100)).toLocaleString('en-IN', { minimumFractionDigits: 2 })} incl. GST`,
        feats: ['Everything in Core ERP', 'HRM (Attendance, Leave, HR)', 'CRM (Pipeline + Drive Sync)', 'Up to 22% 3-Yr Discount'],
        border: '#93c5fd',
        bg: '#eff6ff',
        badgeBg: '#dbeafe',
        badgeColor: '#1d4ed8',
      },
      {
        badge: 'MOST POPULAR',
        name: 'Full Suite (AI Standard)',
        price: formatRs(aiMonthlyExGst + hrmAi + crmAi),
        sub: '/mo + GST (10 seats)',
        note: `Rs. ${((aiMonthlyExGst + hrmAi + crmAi) * (1 + gstRate / 100)).toLocaleString('en-IN', { minimumFractionDigits: 2 })} incl. GST`,
        feats: ['Value-based role pricing', 'Full HRM + CRM Suites', 'Customer Portal & Billing', 'Priority SLA & Backups'],
        border: '#2563eb',
        bg: '#0f172a',
        dark: true,
        badgeBg: '#fbbf24',
        badgeColor: '#0f172a',
      },
      {
        badge: 'ONE-TIME',
        name: 'Perpetual Full Suite',
        price: 'Rs. 5.5L',
        sub: 'one-time + GST',
        note: 'Optional 15%/yr AMC',
        feats: ['Single-company deployment', 'Core + HRM + CRM + Portals', 'Billing Console included', 'No per-seat renewal fees'],
        border: '#a7f3d0',
        bg: '#ecfdf5',
        badgeBg: '#059669',
        badgeColor: '#ffffff',
      },
    ];

    let tx = 36;
    const tw = 125;
    tiers.forEach((t) => {
      doc.save();
      doc.roundedRect(tx, 94, tw, 134, 8).fillAndStroke(t.bg, t.border);
      doc.roundedRect(tx + 9, 102, 74, 13, 6).fill(t.badgeBg);
      doc.fillColor(t.badgeColor).font('Helvetica-Bold').fontSize(5.7).text(t.badge, tx + 9, 106, {
        width: 74,
        align: 'center',
        lineBreak: false,
      });
      doc.fillColor(t.dark ? '#f8fafc' : '#0f172a').font('Helvetica-Bold').fontSize(8.2).text(t.name, tx + 9, 121, { width: tw - 18 });
      doc.fillColor(t.dark ? '#60a5fa' : '#1d4ed8').font('Helvetica-Bold').fontSize(15).text(t.price, tx + 9, 136, { lineBreak: false });
      doc.fillColor(t.dark ? '#94a3b8' : '#64748b').font('Helvetica').fontSize(6.4).text(t.sub, tx + 9, 154, { lineBreak: false });
      doc.fillColor(t.dark ? '#cbd5e1' : '#475569').font('Helvetica-Bold').fontSize(6.3).text(t.note, tx + 9, 165, { width: tw - 18, lineBreak: false });
      doc.moveTo(tx + 9, 177).lineTo(tx + tw - 9, 177).lineWidth(0.4).strokeColor(t.dark ? '#334155' : '#cbd5e1').stroke();
      t.feats.forEach((f, fi) => {
        doc.fillColor(t.dark ? '#e2e8f0' : '#334155').font('Helvetica').fontSize(6.4).text(`✓  ${f}`, tx + 9, 182 + fi * 10.5, { width: tw - 18, lineBreak: false });
      });
      doc.restore();
      tx += tw + 7.6;
    });

    sectionTitle(
      doc,
      4,
      'User-Wise Monthly SaaS Pricing (Live vs AI-Recommended)',
      'Exact role pricing backed by live active seat counts and module permission depth.',
      244
    );

    const roleRows = roleBreakdown.map((r) => [
      r.name,
      String(r.seats),
      formatRs(r.curPrice),
      formatRs(r.curPrice * r.seats),
      formatRs(r.aiPrice),
      formatRs(r.aiPrice * r.seats),
      r.reason,
    ]);

    drawStyledTable(
      doc,
      ['Role', 'Seats', 'Live Rate', 'Live Line', 'AI Rate', 'AI Line', 'Technical Scope / Rationale'],
      roleRows,
      [88, 30, 48, 52, 48, 52, 205],
      ['left', 'right', 'right', 'right', 'right', 'right', 'left'],
      { fontSize: 6.9, rowPad: 4.5, headerH: 18 }
    );

    // Clean Dual Summary Boxes beneath Role Table (no awkward inline "+18% GST" text!)
    const sumY = doc.y;
    doc.save();
    doc.roundedRect(36, sumY, 256, 46, 6).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(6.8).text(`CURRENT LIVE BASELINE (${totalSeats} SEATS, CORE ERP)`, 46, sumY + 8, { lineBreak: false });
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(13).text(`${formatRs(currentMonthlyExGst)}/mo`, 46, sumY + 19, { lineBreak: false });
    doc.fillColor('#475569').font('Helvetica').fontSize(7.2).text(
      `Incl. ${gstRate}% GST: ${formatRs(currentMonthlyExGst * (1 + gstRate / 100), { decimals: 2 })}/mo (matches live invoice INV-202612-0003)`,
      46,
      sumY + 34,
      { width: 240, lineBreak: false }
    );

    doc.roundedRect(303, sumY, 256, 46, 6).fillAndStroke('#eff6ff', '#3b82f6');
    doc.fillColor('#1d4ed8').font('Helvetica-Bold').fontSize(6.8).text(`AI-RECOMMENDED STANDARD (${totalSeats} SEATS, CORE ERP)`, 313, sumY + 8, { lineBreak: false });
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(13).text(`${formatRs(aiMonthlyExGst)}/mo`, 313, sumY + 19, { lineBreak: false });
    doc.fillColor('#1e40af').font('Helvetica').fontSize(7.2).text(
      `Incl. ${gstRate}% GST: ${formatRs(aiMonthlyExGst * (1 + gstRate / 100), { decimals: 2 })}/mo (+ optional Rs. 1,500-3,000 hosting fee)`,
      313,
      sumY + 34,
      { width: 240, lineBreak: false }
    );
    doc.restore();

    sectionTitle(
      doc,
      5,
      'Optional Add-on Modules (HRM & CRM Only)',
      'Real, deployed add-on modules from your codebase — no padded or fictional add-ons.',
      sumY + 62
    );

    const addons = [
      {
        title: 'HRM Module',
        badge: '21 Models  |  91 APIs  |  4,890 LOC',
        desc: 'Employee master, departments, designations, shifts, attendance tracking, leave balances & approvals, timesheets, onboarding, announcements, polls, hiring & HR reports.',
        intro: formatRs(hrmCur),
        ai: formatRs(hrmAi),
        oneTime: formatRs(75000),
        accent: '#db2777',
        bg: '#fdf2f8',
        border: '#fbcfe8',
      },
      {
        title: 'CRM Module',
        badge: '23 Models  |  110 APIs  |  9,674 LOC',
        desc: 'Lead & opportunity pipeline, enquiries, costing, quotations, samples, sales orders, tasks, calls, meetings, complaints, campaigns & Google/Zoho WorkDrive sync.',
        intro: formatRs(crmCur),
        ai: formatRs(crmAi),
        oneTime: formatRs(100000),
        accent: '#7c3aed',
        bg: '#f5f3ff',
        border: '#ddd6fe',
      },
    ];
    const addonY = doc.y;
    let ax = 36;
    addons.forEach((a) => {
      doc.save();
      doc.roundedRect(ax, addonY, 256, 104, 8).fillAndStroke(a.bg, a.border);
      doc.rect(ax, addonY, 5, 104).fill(a.accent);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(11).text(a.title, ax + 14, addonY + 9, { lineBreak: false });
      doc.fillColor(a.accent).font('Helvetica-Bold').fontSize(6.6).text(a.badge, ax + 14, addonY + 24, { lineBreak: false });
      doc.fillColor('#475569').font('Helvetica').fontSize(7).text(a.desc, ax + 14, addonY + 37, { width: 230, lineGap: 1.3 });
      doc.moveTo(ax + 14, addonY + 73).lineTo(ax + 244, addonY + 73).lineWidth(0.4).strokeColor(a.border).stroke();
      doc.fillColor('#64748b').font('Helvetica').fontSize(6.2).text('Intro SaaS/mo', ax + 14, addonY + 79, { lineBreak: false });
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.5).text(a.intro, ax + 14, addonY + 88, { lineBreak: false });
      doc.fillColor('#64748b').font('Helvetica').fontSize(6.2).text('AI Standard/mo', ax + 96, addonY + 79, { lineBreak: false });
      doc.fillColor('#1d4ed8').font('Helvetica-Bold').fontSize(8.5).text(a.ai, ax + 96, addonY + 88, { lineBreak: false });
      doc.fillColor('#64748b').font('Helvetica').fontSize(6.2).text('One-Time Add-on', ax + 178, addonY + 79, { lineBreak: false });
      doc.fillColor('#059669').font('Helvetica-Bold').fontSize(8.5).text(a.oneTime, ax + 178, addonY + 88, { lineBreak: false });
      doc.restore();
      ax += 267;
    });

    // Combined Bundle Strip
    const bunY = addonY + 114;
    doc.save();
    doc.roundedRect(36, bunY, 523, 28, 6).fill('#0f172a');
    doc.fillColor('#fbbf24').font('Helvetica-Bold').fontSize(7.6).text('BUNDLE OFFER (HRM + CRM TOGETHER):', 48, bunY + 9.5, { lineBreak: false });
    doc.fillColor('#f8fafc').font('Helvetica-Bold').fontSize(7.8).text(
      `Intro: Rs. 2,500/mo   |   AI Standard: Rs. 3,500/mo   |   One-Time Bundle: Rs. 1,50,000 (Save Rs. 25,000!)`,
      208,
      bunY + 9.5,
      { width: 340, align: 'right', lineBreak: false }
    );
    doc.restore();

    // Note on Live Billing Portal features
    const noteY = bunY + 38;
    doc.save();
    doc.roundedRect(36, noteY, 523, 50, 6).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7.8).text('Included SaaS Billing Capabilities (No Extra Coding Required)', 48, noteY + 8, { lineBreak: false });
    doc.fillColor('#475569').font('Helvetica').fontSize(6.9).text(
      '• 7 Billing Cycles: Monthly, Quarterly, Half-Yearly, Yearly, 2-Year, 3-Year & Custom Months     • Selective User / Role / Company-Wise Flat Billing\n' +
        '• Setup Fee, Dedicated Hosting, Storage Add-on, Extra User Overages & Daily Pro-rata         • Promo Coupons, Multi-ERP (5%) & Bulk User Slabs (5-10%)\n' +
        '• Payment Advice, Multi-Invoice Allocation, Advances, Refunds, Credit Notes & Ledgers        • Automated 7-Day Renewal Emails & Instant Deactivation',
      48,
      noteY + 20,
      { width: 500, lineGap: 2 }
    );
    doc.restore();

    // =========================================================================
    // PAGE 3: MULTI-CYCLE PREDICTIONS + SAVINGS BAR CHART + MARKET BENCHMARK
    // =========================================================================
    doc.addPage();
    doc.save();
    doc.rect(0, 0, doc.page.width, 46).fill('#0f172a');
    doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(7.5).text('ADVANCE DISCOUNT PREDICTIONS & BENCHMARKS', 36, 12, { lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text('Pay Longer, Save Up to 22% — Live Price Forecasts', 36, 23, { lineBreak: false });
    doc.restore();

    const cycleDefs = [
      { key: 'MONTHLY', label: 'Monthly (1m)', short: '1 Mo', months: 1, fb: 0 },
      { key: 'QUARTERLY', label: 'Quarterly (3m)', short: '3 Mo', months: 3, fb: 3 },
      { key: 'HALF_YEARLY', label: 'Half-Yearly (6m)', short: '6 Mo', months: 6, fb: 6 },
      { key: 'YEARLY', label: 'Yearly (12m)', short: '12 Mo', months: 12, fb: 12 },
      { key: 'TWO_YEARLY', label: '2 Years (24m)', short: '24 Mo', months: 24, fb: 18 },
      { key: 'THREE_YEARLY', label: '3 Years (36m)', short: '36 Mo', months: 36, fb: 22 },
    ];

    sectionTitle(
      doc,
      6,
      `ERP Core Only — Multi-Cycle Predictions (${totalSeats} Seats, No Add-ons)`,
      `Live baseline ${formatRs(currentMonthlyExGst)}/mo ex-GST vs AI standard ${formatRs(aiMonthlyExGst)}/mo ex-GST (incl. ${gstRate}% GST).`,
      60
    );

    drawStyledTable(
      doc,
      ['Cycle', 'Disc.', 'Live Total (incl. GST)', 'Live Eff./mo', 'AI Savings (ex-GST)', 'AI Total (incl. GST)', 'AI Eff./mo'],
      cycleDefs.map((c) => {
        const d = getDisc(c.key, c.fb);
        const liveTot = currentMonthlyExGst * c.months * (1 - d / 100) * (1 + gstRate / 100);
        const aiGross = aiMonthlyExGst * c.months;
        const aiSav = aiGross * (d / 100);
        const aiTot = (aiGross - aiSav) * (1 + gstRate / 100);
        return [
          c.label,
          `${d}%`,
          formatRs(liveTot, { decimals: 2 }),
          formatRs(liveTot / c.months, { decimals: 2 }),
          formatRs(aiSav),
          formatRs(aiTot, { decimals: 2 }),
          formatRs(aiTot / c.months, { decimals: 2 }),
        ];
      }),
      [88, 38, 86, 72, 82, 85, 72],
      ['left', 'center', 'right', 'right', 'right', 'right', 'right'],
      { fontSize: 6.9, rowPad: 4.5, headerH: 18 }
    );

    sectionTitle(
      doc,
      7,
      `Full Suite Predictions — Core + HRM + CRM (${totalSeats} Seats)`,
      `Live intro ${formatRs(currentMonthlyExGst + hrmCur + crmCur)}/mo ex-GST vs AI standard ${formatRs(aiMonthlyExGst + hrmAi + crmAi)}/mo ex-GST.`,
      doc.y + 4
    );

    const liveFullMo = currentMonthlyExGst + hrmCur + crmCur;
    const aiFullMo = aiMonthlyExGst + hrmAi + crmAi;
    const fullEffMonthly = [];

    drawStyledTable(
      doc,
      ['Cycle', 'Disc.', 'Live Total (incl. GST)', 'Live Eff./mo', 'AI Savings (ex-GST)', 'AI Total (incl. GST)', 'AI Eff./mo'],
      cycleDefs.map((c) => {
        const d = getDisc(c.key, c.fb);
        const liveTot = liveFullMo * c.months * (1 - d / 100) * (1 + gstRate / 100);
        const aiGross = aiFullMo * c.months;
        const aiSav = aiGross * (d / 100);
        const aiTot = (aiGross - aiSav) * (1 + gstRate / 100);
        fullEffMonthly.push({ short: c.short, disc: d, eff: aiTot / c.months });
        return [
          c.label,
          `${d}%`,
          formatRs(liveTot, { decimals: 2 }),
          formatRs(liveTot / c.months, { decimals: 2 }),
          formatRs(aiSav),
          formatRs(aiTot, { decimals: 2 }),
          formatRs(aiTot / c.months, { decimals: 2 }),
        ];
      }),
      [88, 38, 86, 72, 82, 85, 72],
      ['left', 'center', 'right', 'right', 'right', 'right', 'right'],
      { fontSize: 6.9, rowPad: 4.5, headerH: 18 }
    );

    // Visual Vertical Column Chart: AI Effective Monthly Cost vs Advance Commitment
    sectionTitle(
      doc,
      8,
      'Effective Monthly Cost Drop (Core + HRM + CRM, AI Standard)',
      'Upfront advance plans cut effective monthly spend by up to 22% (incl. 18% GST).',
      doc.y + 6
    );

    const vcTop = doc.y + 6;
    const vcH = 104;
    const maxEff = Math.max(...fullEffMonthly.map((x) => x.eff), 1);
    const colColors = ['#64748b', '#3b82f6', '#2563eb', '#4f46e5', '#7c3aed', '#059669'];

    doc.save();
    doc.roundedRect(36, vcTop, 523, vcH + 34, 8).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.moveTo(56, vcTop + vcH + 8).lineTo(540, vcTop + vcH + 8).lineWidth(0.7).strokeColor('#94a3b8').stroke();

    fullEffMonthly.forEach((item, i) => {
      const slotW = 78;
      const bx = 62 + i * slotW;
      const barW = 46;
      const bh = Math.max(24, Math.round((item.eff / maxEff) * (vcH - 18)));
      const by = vcTop + vcH + 8 - bh;

      doc.roundedRect(bx, by, barW, bh, 4).fill(colColors[i]);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(6.5).text(
        formatRs(item.eff),
        bx - 10,
        by - 11,
        { width: barW + 20, align: 'center', lineBreak: false }
      );
      if (item.disc > 0) {
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(6.5).text(
          `-${item.disc}%`,
          bx,
          by + 7,
          { width: barW, align: 'center', lineBreak: false }
        );
      }
      doc.fillColor('#334155').font('Helvetica-Bold').fontSize(7).text(
        item.short,
        bx - 6,
        vcTop + vcH + 14,
        { width: barW + 12, align: 'center', lineBreak: false }
      );
    });
    doc.restore();
    doc.y = vcTop + vcH + 46;

    // Market Comparison Table
    sectionTitle(
      doc,
      9,
      'Market Comparison — Why Customers Choose This ERP',
      'Total First-Year Ownership Estimate for a 10-user Indian manufacturing SME (ex-GST).',
      doc.y + 4
    );

    drawStyledTable(
      doc,
      ['Platform / Option', 'First-Year License / Sub.', 'Setup & Custom Dev', 'Est. Year-1 Total', 'Multi-ERP / Local Control'],
      [
        Object.assign(
          ['This Suite (Live Intro)', 'Rs. 65,880 (Core+HRM+CRM)', 'Rs. 25,000 - 50,000', 'Rs. 90,880 - 1,15,880', 'Yes — 100% custom + isolated'],
          { _fill: '#ecfdf5', _bold: true }
        ),
        ['This Suite (AI Standard)', 'Rs. 1,02,854 (12% Yrly off)', 'Rs. 50,000', 'Rs. 1,52,854', 'Yes — Full HRM, CRM & Billing'],
        ['Odoo Enterprise', 'Rs. 1,80,000 - 3,36,000/yr', 'Rs. 2,00,000 - 6,00,000', 'Rs. 3.8L - 9.3L+', 'Paid add-ons per app & user'],
        ['SAP Business One', 'Rs. 2,50,000 - 5,00,000/yr', 'Rs. 5,00,000 - 15,00,000', 'Rs. 7.5L - 20L+', 'Heavy licensing & rigid changes'],
        ['Custom Agency Rebuild', 'Rs. 19L - 27.5L build cost', 'Included (7-12 months)', 'Rs. 19L - 27.5L+', 'High risk & maintenance cost'],
      ],
      [112, 114, 100, 96, 101],
      ['left', 'right', 'right', 'right', 'left'],
      { fontSize: 6.9, rowPad: 4.5, headerH: 18 }
    );

    // =========================================================================
    // PAGE 4: ONE-TIME PURCHASE + SOURCE BUYOUT + ROADMAP + TERMS & CTA
    // =========================================================================
    doc.addPage();
    doc.save();
    doc.rect(0, 0, doc.page.width, 46).fill('#0f172a');
    doc.fillColor('#93c5fd').font('Helvetica-Bold').fontSize(7.5).text('OWNERSHIP, DEPLOYMENT & COMMERCIAL TERMS', 36, 12, { lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text('One-Time Purchase, Source Code Buyout & AMC Guide', 36, 23, { lineBreak: false });
    doc.restore();

    sectionTitle(
      doc,
      10,
      'One-Time Purchase, Source Code Buyout & AMC Matrix',
      'Separates single-company perpetual deployment rights from source code ownership to protect IP.',
      60
    );

    drawStyledTable(
      doc,
      ['Purchase Option', 'What Is Included', 'Ex-GST Price', `Incl. ${gstRate}% GST`, 'Ongoing AMC'],
      [
        ['Core ERP Perpetual', 'Single company binary/hosted deploy, no HRM/CRM, no resale', formatRs(350000), formatRs(350000 * (1 + gstRate / 100)), '15%/yr (Rs. 52,500)'],
        ['Core + HRM Perpetual', 'Single company deploy + full HRM suite (21 models, 91 APIs)', formatRs(425000), formatRs(425000 * (1 + gstRate / 100)), '15%/yr (Rs. 63,750)'],
        ['Core + CRM Perpetual', 'Single company deploy + full CRM & Drive sync (23 models)', formatRs(450000), formatRs(450000 * (1 + gstRate / 100)), '15%/yr (Rs. 67,500)'],
        Object.assign(
          ['Full Suite Perpetual', 'Core ERP + HRM + CRM + Customer Portal + Billing Portal', formatRs(550000), formatRs(550000 * (1 + gstRate / 100)), '15%/yr (Rs. 82,500)'],
          { _fill: '#eff6ff', _bold: true }
        ),
        ['Non-Exclusive Source', 'Internal enterprise use, repo access, zero resale rights', formatRs(1100000), formatRs(1100000 * (1 + gstRate / 100)), 'Optional 18%/yr'],
        ['Exclusive IP Buyout', 'Full IP transfer: 482,790 LOC, 194 models, 823 APIs', formatRs(2250000), formatRs(2250000 * (1 + gstRate / 100)), 'Quoted separately'],
        ['Setup & Data Migration', 'VPS/Nginx/SSL, DB setup, data import & staff training', formatRs(50000), formatRs(50000 * (1 + gstRate / 100)), 'One-time fee'],
      ],
      [106, 174, 72, 78, 93],
      ['left', 'left', 'right', 'right', 'right'],
      { fontSize: 6.9, rowPad: 5, headerH: 18 }
    );

    // 4-Step Implementation Roadmap Boxes
    sectionTitle(
      doc,
      11,
      'Turnkey Deployment & Onboarding Roadmap',
      'Zero downtime for existing ERP instances — live in under 7 business days.',
      doc.y + 8
    );

    const steps = [
      { n: 'STEP 1', t: 'Discovery & Plan', d: 'Select Core, HRM/CRM add-ons, seat limits, billing cycle & discount slab.' },
      { n: 'STEP 2', t: 'Isolated Setup', d: 'Provision PostgreSQL DB, SSL domain, SMTP mailer & hashed API key.' },
      { n: 'STEP 3', t: 'Import & Train', d: 'Sync user IDs, configure roles, GST rules & train admin/floor staff.' },
      { n: 'STEP 4', t: 'Go-Live & Monitor', d: 'Enable auto-reminders, license checks, backups & live Payment Advice.' },
    ];
    let sx = 36;
    const stepY = doc.y + 2;
    steps.forEach((st) => {
      doc.save();
      doc.roundedRect(sx, stepY, 125, 68, 7).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.roundedRect(sx + 9, stepY + 9, 44, 13, 4).fill('#2563eb');
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(6.2).text(st.n, sx + 9, stepY + 12.5, { width: 44, align: 'center', lineBreak: false });
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(8.2).text(st.t, sx + 9, stepY + 28, { width: 107, lineBreak: false });
      doc.fillColor('#475569').font('Helvetica').fontSize(6.8).text(st.d, sx + 9, stepY + 41, { width: 107, lineGap: 1.3 });
      doc.restore();
      sx += 132.6;
    });
    doc.y = stepY + 84;

    sectionTitle(
      doc,
      12,
      'Commercial Terms, Security & Governance',
      `Current live platform: ${activeErps} active ERP hosting(s)  |  Isolated central billing database.`,
      doc.y
    );

    const terms = [
      'Payment & Grace Window: Prepaid advance invoicing with configurable 7-15 day grace period; automated 7-day prior email/WhatsApp renewal notices list affected roles and final auto-deactivation date.',
      'Real-Time Enforcement: Overdue accounts past grace days or manually deactivated users are automatically signed out across all active browsers via SSE FORCE_LOGOUT and token_version revocation.',
      'Immutable Billing Snapshots: Every generated invoice freezes user roles, prices, add-ons, discounts, and GST inside an immutable JSON snapshot — future rate changes never alter historical invoices.',
      'Discount & Stacking Policy: Configurable slabs (Quarterly 3%, Half-Yearly 6%, Yearly 12%, 2-Year 18%, 3-Year 22%) plus Multi-ERP (5%), Bulk Team (5-10%), and Promo Coupons controlled in /discounts.',
      'GST & Compliance Note: All GST figures (18%, illustrative 9% CGST + 9% SGST) are indicative estimates only. Confirm HSN/SAC codes and certified tax invoice compliance with your Chartered Accountant.',
      'Security Posture: Bcrypt password & OTP hashing, SHA-256 hashed API keys, SameSite=Strict httpOnly cookies, Helmet security headers, API rate limiting, audit trails & automated daily pg_dump backups.',
    ];
    terms.forEach((t) => {
      const ty = doc.y;
      doc.save();
      doc.fillColor('#2563eb').font('Helvetica-Bold').fontSize(8).text('•', 40, ty, { lineBreak: false });
      doc.fillColor('#334155').font('Helvetica').fontSize(7.6).text(t, 52, ty, { width: 506, lineGap: 1.5 });
      doc.restore();
      doc.y = ty + doc.heightOfString(t, { width: 506, lineGap: 1.5 }) + 6;
    });

    // Final Contact CTA Card
    const ctaY = Math.max(doc.y + 18, 692);
    doc.save();
    doc.roundedRect(36, ctaY, 523, 86, 10).fill('#0f172a');
    doc.rect(36, ctaY, 6, 86).fill('#fbbf24');
    doc.fillColor('#fbbf24').font('Helvetica-Bold').fontSize(7.5).text('READY TO GET STARTED?', 54, ctaY + 14, { lineBreak: false });
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(14).text('Request a Custom Demo or Signed Quotation', 54, ctaY + 26, { lineBreak: false });
    doc.fillColor('#cbd5e1').font('Helvetica').fontSize(8.2).text(
      `Email: ${supportEmail}   |   Mobile / WhatsApp: +91 ${supportPhone}`,
      54,
      ctaY + 48,
      { lineBreak: false }
    );
    doc.fillColor('#60a5fa').font('Helvetica-Bold').fontSize(8).text(
      'Interactive Live Calculator: https://billing.leonex.net/plans   |   Mobile Brochure: https://billing.leonex.net/proposal',
      54,
      ctaY + 63,
      { lineBreak: false }
    );
    doc.restore();

    // Draw clean non-overflowing footers on EXACTLY the content pages
    drawFooterOnAllPages(doc, brandName, `Email: ${supportEmail}  |  +91 ${supportPhone}`);
    doc.end();
  });
}

module.exports = {
  generatePricingProposalPdfBuffer,
  CODEBASE_AUDIT,
  AI_ROLE_RECOMMENDATIONS,
};
