const prisma = require('../../database/prisma');

const INDIA_STATE_MAP = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman & Diu',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const STANDARD_SLABS = [0, 0.25, 3, 5, 12, 18, 28, 40];

function num(v) {
  if (v === null || v === undefined || v === '') return 0;
  const parsed = Number(v.toString());
  return Number.isFinite(parsed) ? parsed : 0;
}

function round2(v) {
  return Number((Math.round(num(v) * 100) / 100).toFixed(2));
}

function toIstDateParts(dateInput) {
  if (!dateInput) return null;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [y, m, d] = dateInput.trim().split('-').map(Number);
    return { y, m, d };
  }
  const dt = new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return null;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const iso = formatter.format(dt); // YYYY-MM-DD
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function buildDateMeta(dateInput) {
  const parts = toIstDateParts(dateInput);
  if (!parts) {
    return {
      isoDate: '',
      invoiceDate: '',
      gstrPeriod: '',
      remarks: '',
      monthKey: '',
      monthLabel: '',
      year: null,
      financialYear: '',
    };
  }
  const { y, m, d } = parts;
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  const yy = String(y).slice(-2);
  const fyStart = m >= 4 ? y : y - 1;
  return {
    isoDate: `${y}-${mm}-${dd}`,
    invoiceDate: `${dd}/${mm}/${y}`,
    gstrPeriod: `${SHORT_MONTHS[m - 1]}'${yy}`,
    remarks: `${FULL_MONTHS[m - 1]} ${y}`,
    monthKey: `${y}-${mm}`,
    monthLabel: `${SHORT_MONTHS[m - 1]} ${y}`,
    year: y,
    financialYear: `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`,
  };
}

function resolvePlaceOfSupply(explicit, gstin, fallbackCode) {
  const cleanExplicit = String(explicit || '').trim();
  if (/^\d{2}$/.test(cleanExplicit) && INDIA_STATE_MAP[cleanExplicit]) {
    return INDIA_STATE_MAP[cleanExplicit];
  }
  if (cleanExplicit && !/^\d+$/.test(cleanExplicit)) {
    return cleanExplicit;
  }
  const cleanGstin = String(gstin || '').trim();
  if (cleanGstin.length >= 2) {
    const code = cleanGstin.slice(0, 2);
    if (INDIA_STATE_MAP[code]) return INDIA_STATE_MAP[code];
  }
  const cleanFallback = String(fallbackCode || '').trim();
  if (/^\d{2}$/.test(cleanFallback) && INDIA_STATE_MAP[cleanFallback]) {
    return INDIA_STATE_MAP[cleanFallback];
  }
  return cleanExplicit || '';
}

function inferGstRate(taxable, totalTax, explicitRate = null) {
  if (explicitRate !== null && explicitRate !== undefined && explicitRate !== '') {
    const r = Number(explicitRate);
    if (Number.isFinite(r) && r >= 0) return Number(r.toFixed(2));
  }
  if (taxable <= 0 || totalTax <= 0) return 0;
  const raw = (totalTax / taxable) * 100;
  for (const slab of STANDARD_SLABS) {
    if (Math.abs(raw - slab) <= 0.35) return slab;
  }
  return Number(raw.toFixed(2));
}

function extractDocumentDateFromNote(internalNote) {
  if (!internalNote || typeof internalNote !== 'string') return null;
  const match = internalNote.match(/\[\[DOCUMENT_DATES:(\{[\s\S]*?\})\]\]/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    return parsed?.documentDate || parsed?.postingDate || null;
  } catch {
    return null;
  }
}

function normalizeStatus(paymentStatus, docStatus) {
  const p = String(paymentStatus || '').toUpperCase();
  const s = String(docStatus || '').toUpperCase();
  if (p === 'PAID' || s === 'PAID') return 'Paid';
  if (p === 'PARTIAL' || p === 'PARTIALLY_PAID') return 'Partial';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'Cancelled';
  return 'Unpaid';
}

function makeRow({
  id,
  sourceType,
  docCategory = 'Invoice',
  invoiceType = 'Regular',
  gstin = '',
  tradeName = '',
  mobile = '',
  email = '',
  address = '',
  invoiceNumber = '',
  dateValue = null,
  entryDateValue = null,
  invoiceValue = 0,
  placeOfSupply = '',
  taxableValue = 0,
  igst = 0,
  cgst = 0,
  sgst = 0,
  cess = 0,
  explicitRate = null,
  status = 'Unpaid',
  remarksOverride = '',
}) {
  const dm = buildDateMeta(dateValue);
  const em = buildDateMeta(entryDateValue || dateValue);
  const invVal = round2(invoiceValue);
  const igstVal = round2(igst);
  const cgstVal = round2(cgst);
  const sgstVal = round2(sgst);
  const cessVal = round2(cess);
  const totalTax = round2(igstVal + cgstVal + sgstVal + cessVal);

  let taxableVal = round2(taxableValue);
  if (taxableVal === 0 && invVal !== 0) {
    taxableVal = round2(invVal - totalTax);
  }
  const gstRate = inferGstRate(Math.abs(taxableVal), Math.abs(totalTax - cessVal), explicitRate);

  return {
    id,
    sourceType,
    docCategory,
    gstin: String(gstin || '').trim(),
    tradeName: String(tradeName || '').trim() || '-',
    mobile: String(mobile || '').trim() || '0',
    email: String(email || '').trim() || '0',
    address: String(address || '').trim(),
    invoiceNumber: String(invoiceNumber || '').trim(),
    invoiceType,
    entryDate: em.invoiceDate,
    entryIsoDate: em.isoDate,
    invoiceDate: dm.invoiceDate,
    invoiceValue: invVal,
    placeOfSupply: placeOfSupply || '',
    taxableValue: taxableVal,
    igst: igstVal,
    cgst: cgstVal,
    sgst: sgstVal,
    cess: cessVal,
    totalTax,
    gstRate,
    gstrPeriod: dm.gstrPeriod,
    remarks: remarksOverride || dm.remarks,
    isoDate: dm.isoDate,
    monthKey: dm.monthKey,
    monthLabel: dm.monthLabel,
    year: dm.year,
    financialYear: dm.financialYear,
    status,
  };
}

async function getSalesRows() {
  const orders = await prisma.customerOrder.findMany({
    where: {
      deletedAt: null,
      type: { in: ['Invoice', 'Tax Invoice', 'POS', 'POS Bill'] },
    },
    include: {
      customer: {
        select: { name: true, gstin: true, phone: true, email: true, address: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const rows = orders.map((o) => {
    const cgst = num(o.cgst);
    const sgst = num(o.sgst);
    const igst = num(o.igst);
    const grandTotal = num(o.grandTotal);
    const totalTax = cgst + sgst + igst;
    const roundOff = num(o.roundOff);
    const taxable = grandTotal > 0 ? round2(grandTotal - totalTax - roundOff) : num(o.totalSubtotal);
    const gstin = o.taxRegNo || o.customer?.gstin || '';
    const dateVal = extractDocumentDateFromNote(o.internalNote) || o.createdAt;
    const pos = resolvePlaceOfSupply(o.placeOfSupply, gstin, o.buyerStateCode || o.sellerStateCode);
    const isPos = String(o.type || '').toUpperCase().includes('POS');
    return makeRow({
      id: o.id,
      sourceType: isPos ? 'POS' : 'SALES_INVOICE',
      docCategory: 'Invoice',
      invoiceType: isPos ? 'POS' : 'Regular',
      gstin,
      tradeName: o.customerName || o.customer?.name || 'Walk-in Customer',
      mobile: o.customerPhone || o.customer?.phone || '0',
      email: o.customer?.email || '0',
      address: o.customer?.address || o.billToAddress || o.deliveryAddress || '',
      invoiceNumber: o.docNo || o.referenceNo || '',
      dateValue: dateVal,
      entryDateValue: o.createdAt,
      invoiceValue: grandTotal,
      placeOfSupply: pos,
      taxableValue: taxable,
      igst,
      cgst,
      sgst,
      cess: 0,
      status: normalizeStatus(o.paymentStatus, o.status),
    });
  });

  // Include Sales Returns dynamically as Credit Notes (negative impact in totals)
  try {
    const returns = await prisma.salesReturn.findMany({
      include: {
        order: {
          include: {
            customer: { select: { name: true, gstin: true, phone: true, email: true, address: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    for (const r of returns) {
      const o = r.order || {};
      const refund = num(r.refundAmount);
      const gstin = o.taxRegNo || o.customer?.gstin || '';
      const ordTax = num(o.cgst) + num(o.sgst) + num(o.igst);
      const ordTotal = num(o.grandTotal);
      const taxRatio = ordTotal > 0 ? ordTax / ordTotal : 0;
      const retTax = round2(refund * taxRatio);
      const cgstShare = ordTax > 0 ? num(o.cgst) / ordTax : 0;
      const sgstShare = ordTax > 0 ? num(o.sgst) / ordTax : 0;
      const igstShare = ordTax > 0 ? num(o.igst) / ordTax : 0;
      const rCgst = -round2(retTax * cgstShare);
      const rSgst = -round2(retTax * sgstShare);
      const rIgst = -round2(retTax * igstShare);
      const rTaxable = -round2(refund - Math.abs(rCgst + rSgst + rIgst));
      rows.push(
        makeRow({
          id: r.id,
          sourceType: 'SALES_RETURN',
          docCategory: 'Credit Note',
          invoiceType: 'Credit Note',
          gstin,
          tradeName: o.customerName || o.customer?.name || 'Customer',
          mobile: o.customerPhone || o.customer?.phone || '0',
          email: o.customer?.email || '0',
          address: o.customer?.address || o.deliveryAddress || '',
          invoiceNumber: r.returnNo || '',
          dateValue: r.createdAt,
          invoiceValue: -round2(refund),
          placeOfSupply: resolvePlaceOfSupply(o.placeOfSupply, gstin, o.buyerStateCode),
          taxableValue: rTaxable,
          igst: rIgst,
          cgst: rCgst,
          sgst: rSgst,
          cess: 0,
          status: r.status || 'Completed',
        })
      );
    }
  } catch {
    // sales_returns optional if empty/unavailable
  }

  return rows.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
}

async function getPurchaseRows() {
  const posList = await prisma.rawMaterialPO.findMany({
    where: { deletedAt: null },
    include: {
      supplier: {
        select: { name: true, gstin: true, phone: true, email: true, address: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const rows = posList.map((po) => {
    const cgst = num(po.cgst);
    const sgst = num(po.sgst);
    const igst = num(po.igst);
    const totalTax = cgst + sgst + igst || num(po.orderTax);
    const grandTotal = num(po.grandTotal) || num(po.amount);
    const taxable = grandTotal > 0 ? round2(grandTotal - totalTax) : num(po.subtotal);
    const gstin = po.supplier?.gstin || '';
    const dateVal = po.supplierInvoiceDate || po.createdAt;
    const finalCgst = cgst + sgst + igst > 0 ? cgst : (totalTax > 0 ? round2(totalTax / 2) : 0);
    const finalSgst = cgst + sgst + igst > 0 ? sgst : (totalTax > 0 ? round2(totalTax - finalCgst) : 0);
    return makeRow({
      id: po.id,
      sourceType: 'PURCHASE_PO',
      docCategory: 'Invoice',
      invoiceType: 'Regular',
      gstin,
      tradeName: po.supplier?.name || po.name || 'Supplier',
      mobile: po.supplier?.phone || '0',
      email: po.supplier?.email || '0',
      address: po.supplier?.address || '',
      invoiceNumber: po.supplierInvoiceNo || po.referenceNo || '',
      dateValue: dateVal,
      entryDateValue: po.createdAt,
      invoiceValue: grandTotal,
      placeOfSupply: resolvePlaceOfSupply('', gstin, '33'),
      taxableValue: taxable,
      igst,
      cgst: finalCgst,
      sgst: finalSgst,
      cess: 0,
      status: normalizeStatus(po.paymentStatus, po.status),
    });
  });

  // Include Purchase Returns dynamically as Debit Notes
  try {
    const pReturns = await prisma.purchaseReturn.findMany({
      include: {
        supplier: { select: { name: true, gstin: true, phone: true, email: true, address: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    for (const pr of pReturns) {
      const amt = num(pr.totalAmount || pr.amount || 0);
      if (amt === 0) continue;
      const gstin = pr.supplier?.gstin || '';
      rows.push(
        makeRow({
          id: pr.id,
          sourceType: 'PURCHASE_RETURN',
          docCategory: 'Debit Note',
          invoiceType: 'Debit Note',
          gstin,
          tradeName: pr.supplier?.name || 'Supplier',
          mobile: pr.supplier?.phone || '0',
          email: pr.supplier?.email || '0',
          address: pr.supplier?.address || '',
          invoiceNumber: pr.returnNo || pr.referenceNo || '',
          dateValue: pr.createdAt,
          invoiceValue: -round2(amt),
          placeOfSupply: resolvePlaceOfSupply('', gstin, '33'),
          taxableValue: -round2(amt),
          igst: 0,
          cgst: 0,
          sgst: 0,
          cess: 0,
          status: pr.status || 'Completed',
        })
      );
    }
  } catch {
    // PurchaseReturn optional
  }

  return rows.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
}

async function getExpenseRows() {
  const [expenses, suppliers] = await Promise.all([
    prisma.expense.findMany({ orderBy: { date: 'desc' } }),
    prisma.supplier.findMany({
      select: { id: true, name: true, gstin: true, phone: true, email: true, address: true },
    }),
  ]);

  const byId = new Map();
  const byGstin = new Map();
  const byName = new Map();
  for (const s of suppliers) {
    byId.set(s.id, s);
    if (s.gstin) byGstin.set(String(s.gstin).trim().toUpperCase(), s);
    if (s.name) byName.set(String(s.name).trim().toUpperCase(), s);
  }

  return expenses.map((e) => {
    const matchedSupplier =
      (e.supplierId && byId.get(e.supplierId)) ||
      (e.supplierGstin && byGstin.get(String(e.supplierGstin).trim().toUpperCase())) ||
      (e.supplierName && byName.get(String(e.supplierName).trim().toUpperCase())) ||
      null;

    const cgst = num(e.cgstAmount);
    const sgst = num(e.sgstAmount);
    const igst = num(e.igstAmount);
    const totalTax = cgst + sgst + igst;
    const totalAmt = num(e.totalAmount) || num(e.amount);
    const taxable = num(e.taxableAmount) || (totalAmt > 0 ? round2(totalAmt - totalTax) : num(e.amount));
    const gstin = e.supplierGstin || matchedSupplier?.gstin || '';
    const dateVal = e.invoiceDate || e.date || e.createdAt;
    return makeRow({
      id: e.id,
      sourceType: 'EXPENSE',
      docCategory: 'Invoice',
      invoiceType: 'Regular',
      gstin,
      tradeName: e.supplierName || matchedSupplier?.name || e.category || e.title || 'Expense',
      mobile: matchedSupplier?.phone || '0',
      email: matchedSupplier?.email || '0',
      address: matchedSupplier?.address || '',
      invoiceNumber: e.invoiceNo || e.expenseNumber || '',
      dateValue: dateVal,
      entryDateValue: e.date || e.createdAt,
      invoiceValue: totalAmt,
      placeOfSupply: resolvePlaceOfSupply('', gstin, '33'),
      taxableValue: taxable,
      igst,
      cgst,
      sgst,
      cess: 0,
      explicitRate: num(e.gstPercentage) > 0 ? num(e.gstPercentage) : (totalTax === 0 ? 0 : null),
      status: normalizeStatus(e.paymentStatus, ''),
    });
  });
}

async function getAssetRows() {
  const [assetPos, assetApInvoices, suppliers] = await Promise.all([
    prisma.assetPO.findMany({ orderBy: { poDate: 'desc' } }),
    prisma.assetAPInvoice.findMany({ orderBy: { vendorInvoiceDate: 'desc' } }),
    prisma.supplier.findMany({
      select: { name: true, gstin: true, phone: true, email: true, address: true },
    }),
  ]);

  const byGstin = new Map();
  const byName = new Map();
  for (const s of suppliers) {
    if (s.gstin) byGstin.set(String(s.gstin).trim().toUpperCase(), s);
    if (s.name) byName.set(String(s.name).trim().toUpperCase(), s);
  }

  const billedPoNos = new Set(assetApInvoices.map((inv) => inv.poNo).filter(Boolean));
  const rows = [];

  for (const inv of assetApInvoices) {
    const matched =
      (inv.vendorGstin && byGstin.get(String(inv.vendorGstin).trim().toUpperCase())) ||
      (inv.vendorName && byName.get(String(inv.vendorName).trim().toUpperCase())) ||
      null;
    const gstin = inv.vendorGstin || matched?.gstin || '';
    const igst = num(inv.totalIgst);
    const cgst = num(inv.totalCgst);
    const sgst = num(inv.totalSgst);
    const cess = num(inv.totalCess);
    const totalTax = igst + cgst + sgst + cess;
    const invVal = round2(num(inv.taxableAmount) + totalTax + num(inv.freight) + num(inv.otherCharges) + num(inv.loadingCharges) + num(inv.unloadingCharges) + num(inv.packingCharges) + num(inv.insurance) - num(inv.discount));
    rows.push(
      makeRow({
        id: inv.id,
        sourceType: 'ASSET_AP_INVOICE',
        docCategory: 'Invoice',
        invoiceType: 'Regular',
        gstin,
        tradeName: inv.vendorName || matched?.name || 'Asset Vendor',
        mobile: matched?.phone || '0',
        email: matched?.email || '0',
        address: inv.address || matched?.address || '',
        invoiceNumber: inv.vendorInvoiceNo || inv.invoiceNo || '',
        dateValue: inv.vendorInvoiceDate || inv.postingDate,
        entryDateValue: inv.postingDate || inv.vendorInvoiceDate,
        invoiceValue: invVal,
        placeOfSupply: resolvePlaceOfSupply(inv.placeOfSupply, gstin, '33'),
        taxableValue: num(inv.taxableAmount),
        igst,
        cgst,
        sgst,
        cess,
        status: 'Unpaid',
      })
    );
  }

  for (const po of assetPos) {
    if (billedPoNos.has(po.poNo)) continue;
    const matched =
      (po.vendorGstin && byGstin.get(String(po.vendorGstin).trim().toUpperCase())) ||
      (po.vendorName && byName.get(String(po.vendorName).trim().toUpperCase())) ||
      null;
    const gstin = po.vendorGstin || matched?.gstin || '';
    const igst = num(po.igst);
    const cgst = num(po.cgst);
    const sgst = num(po.sgst);
    const cess = num(po.cess);
    const grandTotal = num(po.grandTotal);
    const totalTax = igst + cgst + sgst + cess;
    const taxable = grandTotal > 0 ? round2(grandTotal - totalTax - num(po.roundOff)) : num(po.subtotal);
    const status = String(po.status || '').toUpperCase() === 'CLOSED' ? 'Paid' : 'Unpaid';
    rows.push(
      makeRow({
        id: po.id,
        sourceType: 'ASSET_PO',
        docCategory: 'Invoice',
        invoiceType: 'Regular',
        gstin,
        tradeName: po.vendorName || matched?.name || 'Asset Vendor',
        mobile: matched?.phone || '0',
        email: matched?.email || '0',
        address: po.address || matched?.address || '',
        invoiceNumber: po.supplierQuoteRef || po.poNo || '',
        dateValue: po.poDate || po.createdAt,
        entryDateValue: po.createdAt || po.poDate,
        invoiceValue: grandTotal,
        placeOfSupply: resolvePlaceOfSupply(po.placeOfSupply, gstin, '33'),
        taxableValue: taxable,
        igst,
        cgst,
        sgst,
        cess,
        status,
      })
    );
  }

  return rows.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
}

async function getGstHubModule(moduleKey = 'sales') {
  const key = String(moduleKey || 'sales').trim().toLowerCase();
  let rows = [];
  if (key === 'sales') rows = await getSalesRows();
  else if (key === 'purchase') rows = await getPurchaseRows();
  else if (key === 'expense') rows = await getExpenseRows();
  else if (key === 'asset') rows = await getAssetRows();
  else throw new Error(`Unsupported GST hub module: ${key}`);

  const totals = rows.reduce(
    (acc, r) => {
      if (r.docCategory === 'Credit Note') acc.creditNotes += 1;
      else if (r.docCategory === 'Debit Note') acc.debitNotes += 1;
      else acc.invoices += 1;
      acc.taxableValue = round2(acc.taxableValue + r.taxableValue);
      acc.igst = round2(acc.igst + r.igst);
      acc.cgst = round2(acc.cgst + r.cgst);
      acc.sgst = round2(acc.sgst + r.sgst);
      acc.cess = round2(acc.cess + r.cess);
      acc.total = round2(acc.total + r.invoiceValue);
      return acc;
    },
    { invoices: 0, creditNotes: 0, debitNotes: 0, taxableValue: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 }
  );

  return {
    module: key,
    generatedAt: new Date().toISOString(),
    count: rows.length,
    totals,
    rows,
  };
}

module.exports = {
  getGstHubModule,
  INDIA_STATE_MAP,
  buildDateMeta,
  resolvePlaceOfSupply,
};
