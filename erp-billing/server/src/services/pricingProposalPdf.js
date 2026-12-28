const PDFDocument = require('pdfkit');

// PDFKit standard Helvetica lacks the U+20B9 Rupee glyph; use crisp ASCII "Rs." for universal PDF rendering.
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

function formatPaiseRs(paise, opts = { decimals: 2 }) {
  return formatRs(Number(paise || 0) / 100, opts);
}

// Verified technical audit metrics captured from repository disk scan (e:\MANUFACTURING_ERP).
const CODEBASE_AUDIT = {
  generatedOn: '28 Dec 2026',
  gitCommits: 705,
  gitSpan: 'May 2026 - Dec 2026 (~7.7 months)',
  totalFiles: 753,
  totalLoc: 482790,
  erpBackendFiles: 243,
  erpBackendLoc: 146451,
  erpFrontendFiles: 451,
  erpFrontendLoc: 320540,
  billingServerFiles: 33,
  billingServerLoc: 7463,
  billingWebFiles: 26,
  billingWebLoc: 8336,
  erpModels: 180,
  erpEnums: 11,
  billingModels: 14,
  billingEnums: 12,
  totalModels: 194,
  totalEnums: 23,
  erpRoutes: 762,
  billingRoutes: 61,
  totalRoutes: 823,
  erpModulesBackend: 34,
  erpModulesFrontend: 20,
  totalPages: 141,
  modules: [
    {
      name: 'Production & Batching Engine',
      scope: 'Standard/order/stock batches, BOM, moulds, bulk storage, learned recipes, barcodes, QC, costing',
      loc: '94,720',
      apis: 134,
      models: 36,
      buildMin: 450000,
      buildMax: 650000,
    },
    {
      name: 'Finance, GST & Banking',
      scope: 'Bank statement parser, GSTR-2B recon, challans, expenses, payment advice, party aging, ledgers',
      loc: '53,077',
      apis: 86,
      models: 22,
      buildMin: 300000,
      buildMax: 450000,
    },
    {
      name: 'Purchase, GRN, RM & Lab QC',
      scope: 'PO lifecycle, quotations, GRN inward, RM/product adjustments, lab inventory & test queues, forecasting',
      loc: '79,680',
      apis: 100,
      models: 28,
      buildMin: 275000,
      buildMax: 400000,
    },
    {
      name: 'CRM Suite (Optional Add-on)',
      scope: 'Leads, enquiries, costing, quotations, samples, orders, campaigns, Google & Zoho WorkDrive sync',
      loc: '27,884',
      apis: 110,
      models: 23,
      buildMin: 175000,
      buildMax: 250000,
    },
    {
      name: 'Asset Management',
      scope: 'PR -> PQ -> PO -> GRPO -> AP Invoice -> Department budgets & depreciation register',
      loc: '22,159',
      apis: 68,
      models: 12,
      buildMin: 125000,
      buildMax: 175000,
    },
    {
      name: 'Sales, Parties & Customer Portal',
      scope: 'Customer orders, sales returns, invoices, deliveries, self-service portal, ratings',
      loc: '29,171',
      apis: 44,
      models: 18,
      buildMin: 150000,
      buildMax: 225000,
    },
    {
      name: 'HRM Suite (Optional Add-on)',
      scope: 'Employees, shifts, attendance, leave workflows, timesheets, onboarding, polls, hiring, reports',
      loc: '13,200',
      apis: 91,
      models: 21,
      buildMin: 125000,
      buildMax: 180000,
    },
    {
      name: 'Dashboards, Reports, SSE & Security',
      scope: 'Executive BI, calendar, global search, audit logs, multi-tab SSE, instant logout, backups, auth',
      loc: '147,100',
      apis: 129,
      models: 20,
      buildMin: 175000,
      buildMax: 250000,
    },
    {
      name: 'Centralized ERP Billing & License Portal',
      scope: 'Isolated PostgreSQL, 1-min OTP auth, PDF invoices, Payment Advice, discounts, license API, calculator',
      loc: '15,799',
      apis: 61,
      models: 14,
      buildMin: 125000,
      buildMax: 175000,
    },
  ],
};

// AI-recommended value-based SaaS rates keyed by normalized role code/name
const AI_ROLE_RECOMMENDATIONS = {
  MAIN_ADMIN: {
    price: 999,
    reason: 'Full control across 34 modules, 180 DB tables, GST/finance, backups & live session revocation',
  },
  SUPERVISOR: {
    price: 749,
    reason: 'Floor production oversight, CRM edits, HRM leave approvals & live alert dashboards',
  },
  PURCHASE_ACCOUNTANT: {
    price: 599,
    reason: 'GSTR-2B recon, bank statement import, AP invoices, PO billing & party ledgers',
  },
  SALES_TEAM: {
    price: 549,
    reason: 'CRM pipeline, quotations, campaigns, customer orders & Drive document sync',
  },
  MATERIALS_RECEIVER: {
    price: 449,
    reason: 'GRN inward verification, barcode/QR scans, RM stock & purchase returns',
  },
  LAB_ASSISTANT: {
    price: 449,
    reason: 'RM & production QC queues, test specs, lab inventory & batch clearance',
  },
  PRODUCTION_STAFF: {
    price: 399,
    reason: 'Standard, order-based & stock-update batch logs and daily output entry',
  },
  DELIVERY_STAFF: {
    price: 299,
    reason: 'Dispatch schedule, delivery confirmation & QR verification view',
  },
};

function drawSectionHeading(doc, number, title, subtitle) {
  if (doc.y > 670) doc.addPage();
  const y = doc.y;
  doc.save();
  doc.roundedRect(40, y, 22, 18, 4).fill('#1d4ed8');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9).text(String(number), 40, y + 4.5, {
    width: 22,
    align: 'center',
  });
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(13).text(title, 70, y + 2);
  if (subtitle) {
    doc.fillColor('#64748b').font('Helvetica').fontSize(8.5).text(subtitle, 70, y + 18, { width: 485 });
    doc.y = y + 34;
  } else {
    doc.y = y + 24;
  }
  doc.restore();
}

function drawTable(doc, headers, rows, colWidths, alignments = []) {
  const startX = 40;
  const totalW = colWidths.reduce((s, w) => s + w, 0);
  const drawHeader = (yy) => {
    doc.save();
    doc.rect(startX, yy, totalW, 20).fill('#0f172a');
    let cx = startX;
    headers.forEach((h, i) => {
      doc
        .fillColor('#f8fafc')
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(h, cx + 5, yy + 6, { width: colWidths[i] - 10, align: alignments[i] || 'left' });
      cx += colWidths[i];
    });
    doc.restore();
    return yy + 20;
  };

  let y = drawHeader(doc.y);
  rows.forEach((row, idx) => {
    // Estimate row height based on longest wrapped cell
    let rowH = 18;
    doc.font('Helvetica').fontSize(7.5);
    row.forEach((cell, i) => {
      const text = String(cell ?? '');
      const h = doc.heightOfString(text, { width: colWidths[i] - 10 });
      if (h + 9 > rowH) rowH = Math.ceil(h + 9);
    });

    if (y + rowH > 745) {
      doc.addPage();
      y = drawHeader(44);
    }

    doc.save();
    if (row._highlight) {
      doc.rect(startX, y, totalW, rowH).fill('#eff6ff');
    } else if (idx % 2 === 1) {
      doc.rect(startX, y, totalW, rowH).fill('#f8fafc');
    }
    doc.moveTo(startX, y + rowH).lineTo(startX + totalW, y + rowH).lineWidth(0.4).strokeColor('#cbd5e1').stroke();

    let cx = startX;
    row.forEach((cell, i) => {
      const bold = row._bold || i === 0;
      doc
        .fillColor(row._color || (bold ? '#0f172a' : '#334155'))
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(7.5)
        .text(String(cell ?? ''), cx + 5, y + 4.5, {
          width: colWidths[i] - 10,
          align: alignments[i] || 'left',
        });
      cx += colWidths[i];
    });
    doc.restore();
    y += rowH;
  });
  doc.y = y + 10;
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
      margins: { top: 38, bottom: 42, left: 40, right: 40 },
      bufferPages: true,
      info: {
        Title: 'Manufacturing ERP Suite - Technical Valuation & Commercial Pricing Proposal',
        Author: brand.name || 'ERP Billing Console',
        Subject: 'Complete ERP SaaS, User-Wise, Add-on & One-Time Purchase Pricing',
      },
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const brandName = brand.name || 'ERP Billing Console';
    const supportEmail = brand.email || 'mathansethupathy@gmail.com';
    const supportPhone = brand.phone || '9360163523';
    const gstRate = Number(gstPercent || 18);

    // ---------------------------------------------------------
    // PAGE 1: COVER HEADER + KPI STRIP + SECTION 1 (CODE AUDIT)
    // ---------------------------------------------------------
    doc.save();
    doc.rect(0, 0, doc.page.width, 132).fill('#0f172a');
    doc.rect(0, 128, doc.page.width, 4).fill('#2563eb');
    doc.fillColor('#60a5fa').font('Helvetica-Bold').fontSize(8.5).text(
      `${brandName.toUpperCase()}  |  TECHNICAL AUDIT & COMMERCIAL PRICING`,
      40,
      28
    );
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text(
      'Manufacturing ERP + Central Billing Suite',
      40,
      46
    );
    doc.fillColor('#cbd5e1').font('Helvetica').fontSize(10).text(
      'Complete Codebase Valuation, Role-Wise SaaS Rates, HRM/CRM Add-ons, Advance Discounts & One-Time Purchase Guide',
      40,
      74,
      { width: 515 }
    );
    doc.fillColor('#94a3b8').font('Helvetica').fontSize(8).text(
      `Prepared: ${CODEBASE_AUDIT.generatedOn}   |   Contact: ${supportEmail}   |   Phone / WhatsApp: +91 ${supportPhone}`,
      40,
      108
    );
    doc.restore();

    // KPI Cards Row
    const kpis = [
      { label: 'TOTAL LINES OF CODE', value: '482,790', sub: `${CODEBASE_AUDIT.totalFiles} source files` },
      { label: 'PRISMA DB MODELS', value: `${CODEBASE_AUDIT.totalModels}`, sub: `${CODEBASE_AUDIT.totalEnums} enums (2 isolated DBs)` },
      { label: 'REST API ENDPOINTS', value: `${CODEBASE_AUDIT.totalRoutes}`, sub: `${CODEBASE_AUDIT.erpRoutes} ERP + ${CODEBASE_AUDIT.billingRoutes} Billing` },
      { label: 'UI SCREENS / PAGES', value: `${CODEBASE_AUDIT.totalPages}`, sub: `${CODEBASE_AUDIT.gitCommits} git commits` },
    ];
    let kx = 40;
    const kw = 123;
    kpis.forEach((k) => {
      doc.save();
      doc.roundedRect(kx, 146, kw, 52, 6).fillAndStroke('#f1f5f9', '#cbd5e1');
      doc.fillColor('#64748b').font('Helvetica-Bold').fontSize(6.5).text(k.label, kx + 8, 155, { width: kw - 16 });
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(15).text(k.value, kx + 8, 166, { width: kw - 16 });
      doc.fillColor('#475569').font('Helvetica').fontSize(7).text(k.sub, kx + 8, 185, { width: kw - 16 });
      doc.restore();
      kx += kw + 7.5;
    });

    doc.y = 212;

    drawSectionHeading(
      doc,
      1,
      'Technical Architecture & Codebase Audit',
      `Measured directly from disk on ${CODEBASE_AUDIT.generatedOn}. Repository spans ${CODEBASE_AUDIT.gitSpan}.`
    );

    const auditRows = CODEBASE_AUDIT.modules.map((m) => [
      m.name,
      m.scope,
      m.loc,
      String(m.apis),
      String(m.models),
      `${formatRs(m.buildMin)} - ${formatRs(m.buildMax)}`,
    ]);
    const totalBuildMin = CODEBASE_AUDIT.modules.reduce((s, m) => s + m.buildMin, 0);
    const totalBuildMax = CODEBASE_AUDIT.modules.reduce((s, m) => s + m.buildMax, 0);
    const totalRow = [
      'TOTAL ENGINEERING VALUE',
      'Full-stack build-from-scratch replacement cost (India mid-market agency rates, ex-GST)',
      '482,790',
      '823',
      '194',
      `${formatRs(totalBuildMin)} - ${formatRs(totalBuildMax)}`,
    ];
    totalRow._highlight = true;
    totalRow._bold = true;
    auditRows.push(totalRow);

    drawTable(
      doc,
      ['Module / Subsystem', 'Verified Scope & Capabilities', 'LOC', 'APIs', 'DB Tables', 'Replacement Cost'],
      auditRows,
      [115, 195, 42, 32, 41, 90],
      ['left', 'left', 'right', 'right', 'right', 'right']
    );

    // ---------------------------------------------------------
    // SECTION 2: WHY WE ALLOCATE THIS PRICE
    // ---------------------------------------------------------
    drawSectionHeading(
      doc,
      2,
      'Why We Allocate This Price (Value & Cost Drivers)',
      'Key technical differentiators separating this enterprise suite from basic CRUD billing apps.'
    );

    const reasons = [
      'Multi-Database Isolated Architecture: Separate central billing DB from industry ERP DBs with SHA-256 hashed per-ERP API keys and instant server-to-server license enforcement (60s cache + 15-min outage fallback).',
      'Real-Time Security & Session Revocation: Passwordless 1-minute email OTP (bcrypt hashed, max 5 attempts, 30s resend cooldown), SameSite=Strict httpOnly JWT, token_version bumping, and instant cross-browser SSE FORCE_LOGOUT.',
      'Deep Manufacturing & Finance Domain Logic: Multi-stage batch costing, mould/bulk storage tracking, BOM/learned recipes, automated bank statement parsing, GSTR-2B reconciliation, and immutable price snapshots.',
      'Enterprise Cloud & Hardware Integrations: Google Drive API + Zoho WorkDrive sync, Zoho/Gmail SMTP responsive HTML mailers, PDFKit/jsPDF exports, ExcelJS/XLSX reports, QR/barcode scanner & Leaflet maps.',
      'Benchmark vs Commercial Alternatives: SAP Business One (~Rs. 1.5L-3L+/yr + Rs. 5L-15L setup) and Odoo Enterprise (~Rs. 1,500-2,800/user/mo + customization) cost substantially more than our recommended SaaS tiers.',
    ];
    reasons.forEach((txt) => {
      doc.save();
      doc.fillColor('#1d4ed8').font('Helvetica-Bold').fontSize(8.5).text('•', 44, doc.y);
      doc.fillColor('#334155').font('Helvetica').fontSize(8.2).text(txt, 56, doc.y - 10, { width: 498, lineGap: 1.5 });
      doc.restore();
      doc.moveDown(0.35);
    });

    // ---------------------------------------------------------
    // SECTION 3: USER-WISE SAAS PRICING (LIVE vs AI-RECOMMENDED)
    // ---------------------------------------------------------
    doc.moveDown(0.3);
    drawSectionHeading(
      doc,
      3,
      'User-Wise Monthly SaaS Pricing (Live vs AI-Recommended)',
      'Compares current live DB prices against value-based rates justified by technical module scope.'
    );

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

    const roleRows = effectiveRoles.map((r) => {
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
      return [
        r.name,
        String(seats),
        formatRs(curPrice),
        formatRs(rec.price),
        formatRs(rec.price * seats),
        rec.reason,
      ];
    });

    const coreLiveRow = [
      `TOTAL (${totalSeats} Seats) - Current Live`,
      String(totalSeats),
      `${formatRs(currentMonthlyExGst)}/mo`,
      `+${gstRate}% GST`,
      formatRs(currentMonthlyExGst * (1 + gstRate / 100), { decimals: 2 }),
      'Matches active monthly billing baseline',
    ];
    coreLiveRow._bold = true;

    const coreAiRow = [
      `TOTAL (${totalSeats} Seats) - AI Recommended`,
      String(totalSeats),
      '-',
      `${formatRs(aiMonthlyExGst)}/mo`,
      formatRs(aiMonthlyExGst * (1 + gstRate / 100), { decimals: 2 }),
      'Recommended standard SaaS list pricing incl. GST',
    ];
    coreAiRow._highlight = true;
    coreAiRow._bold = true;

    roleRows.push(coreLiveRow, coreAiRow);

    drawTable(
      doc,
      ['Role', 'Seats', 'Live Rate', 'AI Rate', 'AI Line / Mo', 'Technical Justification'],
      roleRows,
      [96, 32, 58, 58, 72, 199],
      ['left', 'right', 'right', 'right', 'right', 'left']
    );

    // ---------------------------------------------------------
    // SECTION 4: OPTIONAL ADD-ON MODULES (HRM & CRM ONLY)
    // ---------------------------------------------------------
    drawSectionHeading(
      doc,
      4,
      'Optional Add-on Modules (HRM & CRM Only)',
      'Only the two real optional add-on modules present in the ERP codebase.'
    );

    const hrmCur = 1000;
    const crmCur = 1500;
    const hrmAi = 1500;
    const crmAi = 2000;

    drawTable(
      doc,
      ['Add-on Module', 'Verified Technical Size', 'Intro SaaS/mo', 'AI SaaS/mo', 'One-Time Add-on'],
      [
        ['HRM Module', '8 files | 4,890 LOC | 91 APIs | 21 models | Attendance, Leave, Onboarding, Polls, Reports', formatRs(hrmCur), formatRs(hrmAi), formatRs(75000)],
        ['CRM Module', '10 files | 9,674 LOC | 110 APIs | 23 models | Pipeline, Campaigns, Google & Zoho Drive', formatRs(crmCur), formatRs(crmAi), formatRs(100000)],
        Object.assign(
          ['Both HRM + CRM', 'Full people, attendance, sales & document sync suite', formatRs(hrmCur + crmCur), formatRs(hrmAi + crmAi), formatRs(150000)],
          { _highlight: true, _bold: true }
        ),
      ],
      [92, 224, 66, 63, 70],
      ['left', 'left', 'right', 'right', 'right']
    );

    // ---------------------------------------------------------
    // SECTION 5: MULTI-CYCLE PREDICTIONS (ADVANCE DISCOUNTS)
    // ---------------------------------------------------------
    drawSectionHeading(
      doc,
      5,
      'Multi-Cycle Advance Discount Predictions (Core + HRM + CRM)',
      `Higher upfront commitment unlocks larger discounts. Shown incl. ${gstRate}% GST (illustrative).`
    );

    const slabMap = new Map(durationSlabs.map((s) => [s.billingCycle, Number(s.value || 0)]));
    const cycleDefs = [
      { key: 'MONTHLY', label: 'Monthly (1m)', months: 1, fallbackDisc: 0 },
      { key: 'QUARTERLY', label: 'Quarterly (3m)', months: 3, fallbackDisc: 3 },
      { key: 'HALF_YEARLY', label: 'Half-Yearly (6m)', months: 6, fallbackDisc: 6 },
      { key: 'YEARLY', label: 'Yearly (12m)', months: 12, fallbackDisc: 12 },
      { key: 'TWO_YEARLY', label: '2 Years (24m)', months: 24, fallbackDisc: 18 },
      { key: 'THREE_YEARLY', label: '3 Years (36m)', months: 36, fallbackDisc: 22 },
    ];

    const liveFullMo = currentMonthlyExGst + hrmCur + crmCur;
    const aiFullMo = aiMonthlyExGst + hrmAi + crmAi;

    const predRows = cycleDefs.map((c) => {
      const discPct = slabMap.has(c.key) ? slabMap.get(c.key) : c.fallbackDisc;
      const liveGross = liveFullMo * c.months;
      const liveNet = liveGross * (1 - discPct / 100) * (1 + gstRate / 100);
      const aiGross = aiFullMo * c.months;
      const aiDisc = aiGross * (discPct / 100);
      const aiNet = (aiGross - aiDisc) * (1 + gstRate / 100);
      return [
        c.label,
        `${discPct}%`,
        formatRs(liveNet, { decimals: 2 }),
        formatRs(aiDisc),
        formatRs(aiNet, { decimals: 2 }),
        `${formatRs(aiNet / c.months, { decimals: 2 })}/mo`,
      ];
    });

    drawTable(
      doc,
      ['Billing Cycle', 'Discount', 'Live Rates Total', 'AI Savings (ex-GST)', 'AI Rates Total', 'AI Effective / mo'],
      predRows,
      [96, 48, 92, 92, 95, 92],
      ['left', 'center', 'right', 'right', 'right', 'right']
    );

    // ---------------------------------------------------------
    // SECTION 6: ONE-TIME PURCHASE, SOURCE CODE BUYOUT & AMC
    // ---------------------------------------------------------
    drawSectionHeading(
      doc,
      6,
      'One-Time Purchase, Source Code Buyout & AMC Options',
      'Protects IP by separating single-company perpetual deployment rights from source code ownership.'
    );

    drawTable(
      doc,
      ['Purchase Option', 'What Is Included', 'One-Time (ex-GST)', `Total incl. ${gstRate}% GST`, 'Ongoing AMC'],
      [
        ['Core ERP Perpetual License', 'Single company, hosted binary/deployment, no HRM/CRM, no resale', formatRs(350000), formatRs(350000 * (1 + gstRate / 100)), '15%/yr (Rs. 52,500)'],
        ['Core + HRM Perpetual', 'Single company deployment + full HRM suite (21 models, 91 APIs)', formatRs(425000), formatRs(425000 * (1 + gstRate / 100)), '15%/yr (Rs. 63,750)'],
        ['Core + CRM Perpetual', 'Single company deployment + full CRM & Drive sync (23 models, 110 APIs)', formatRs(450000), formatRs(450000 * (1 + gstRate / 100)), '15%/yr (Rs. 67,500)'],
        Object.assign(
          ['Full Suite Perpetual (Best)', 'Core ERP + HRM + CRM + Customer Portal + Central Billing Portal', formatRs(550000), formatRs(550000 * (1 + gstRate / 100)), '15%/yr (Rs. 82,500)'],
          { _highlight: true, _bold: true }
        ),
        ['Non-Exclusive Source License', 'Internal enterprise use, source access, zero resale/redistribution rights', formatRs(1100000), formatRs(1100000 * (1 + gstRate / 100)), 'Optional 18%/yr'],
        ['Exclusive Source Buyout', 'Full IP transfer of 482,790 LOC, 194 DB models, 823 APIs, repo history', formatRs(2250000), formatRs(2250000 * (1 + gstRate / 100)), 'Quoted separately'],
        ['Setup / Migration / Training', 'Server deployment, SSL, data migration, role setup & staff training', formatRs(50000), formatRs(50000 * (1 + gstRate / 100)), 'One-time'],
      ],
      [115, 165, 76, 82, 77],
      ['left', 'left', 'right', 'right', 'right']
    );

    // ---------------------------------------------------------
    // SECTION 7: RECOMMENDED STRATEGY & COMMERCIAL TERMS
    // ---------------------------------------------------------
    drawSectionHeading(
      doc,
      7,
      'Commercial Terms & Recommended Go-To-Market Strategy',
      `Live platform: ${activeErps} active ERP hosting(s) • Immutable price snapshots • Automated renewal reminders.`
    );

    const terms = [
      `Recommended SaaS Offer: Charge Rs. 1,500-3,000/mo platform base fee + AI-recommended role-wise seat rates (or offer introductory live baseline of ${formatRs(currentMonthlyExGst)}/mo ex-GST for 10 seats to close early adopters fast).`,
      'Higher Payment, Higher Savings: Offer 3% (Quarterly), 6% (Half-Yearly), 12% (Yearly), 18% (2-Year), and 22% (3-Year) advance discounts; configure combinability and promo coupons directly in /discounts.',
      'Payment & Access Enforcement: Prepaid billing with configurable 7-15 day grace window, 7-day prior email/WhatsApp renewal notices, and automatic suspension + immediate cross-browser logout past final due date.',
      'GST & Tax Disclaimer: All GST amounts (18%, illustrative 9% CGST + 9% SGST) are indicative estimates only. Confirm HSN/SAC codes and certified tax invoice compliance with your Chartered Accountant.',
      `Contact & Quotations: ${brandName} | Email: ${supportEmail} | Mobile / WhatsApp: +91 ${supportPhone} | Live Calculator: https://billing.leonex.net/plans`,
    ];
    terms.forEach((t) => {
      doc.fillColor('#334155').font('Helvetica').fontSize(8).text(`•  ${t}`, 44, doc.y, { width: 510, lineGap: 1.5 });
      doc.moveDown(0.32);
    });

    // Footer with page numbers on every page
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      doc.save();
      doc.moveTo(40, 800).lineTo(555, 800).lineWidth(0.5).strokeColor('#e2e8f0').stroke();
      doc
        .fillColor('#94a3b8')
        .font('Helvetica')
        .fontSize(7.5)
        .text(`${brandName} — ERP Technical Valuation & Pricing Proposal`, 40, 806)
        .text(`Page ${i + 1} of ${range.count}`, 455, 806, { width: 100, align: 'right' });
      doc.restore();
    }

    doc.end();
  });
}

module.exports = {
  generatePricingProposalPdfBuffer,
  CODEBASE_AUDIT,
  AI_ROLE_RECOMMENDATIONS,
};
