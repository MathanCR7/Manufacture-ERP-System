const prisma = require('../../database/prisma');
const { getOrderAncillaryTaxCodes, getTaxRateFromCode } = require('../../utils/gstEngine');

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

function normalizeRate(r) {
  const n = Math.max(0, num(r));
  return Number(n.toFixed(2));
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

function createSlabAccumulator() {
  const map = new Map();

  function add({
    rate = 0,
    taxable = 0,
    cgst = 0,
    sgst = 0,
    igst = 0,
    cess = 0,
    isInterState = false,
    computeTaxFromRate = false,
    source = 'Items',
  }) {
    const cleanRate = normalizeRate(rate);
    const tx = num(taxable);
    let cVal = num(cgst);
    let sVal = num(sgst);
    let iVal = num(igst);
    const csVal = num(cess);

    if (
      Math.abs(tx) < 0.0001 &&
      Math.abs(cVal) < 0.0001 &&
      Math.abs(sVal) < 0.0001 &&
      Math.abs(iVal) < 0.0001 &&
      Math.abs(csVal) < 0.0001
    ) {
      return;
    }

    if (computeTaxFromRate && cleanRate > 0 && cVal === 0 && sVal === 0 && iVal === 0) {
      const lineTax = tx * (cleanRate / 100);
      if (isInterState) {
        iVal = lineTax;
      } else {
        cVal = lineTax / 2;
        sVal = lineTax / 2;
      }
    }

    const key = String(cleanRate);
    if (!map.has(key)) {
      map.set(key, {
        rate: cleanRate,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        cess: 0,
        sources: new Set(),
      });
    }
    const entry = map.get(key);
    entry.taxableValue += tx;
    entry.cgst += cVal;
    entry.sgst += sVal;
    entry.igst += iVal;
    entry.cess += csVal;
    if (source) entry.sources.add(source);
  }

  function finalize({
    targetTaxable = 0,
    targetIgst = 0,
    targetCgst = 0,
    targetSgst = 0,
    targetCess = 0,
    fallbackRate = null,
    defaultSource = 'Items',
  }) {
    const tTaxable = round2(targetTaxable);
    const tIgst = round2(targetIgst);
    const tCgst = round2(targetCgst);
    const tSgst = round2(targetSgst);
    const tCess = round2(targetCess);

    if (map.size === 0) {
      const inferred = inferGstRate(
        Math.abs(tTaxable),
        Math.abs(tIgst + tCgst + tSgst),
        fallbackRate
      );
      return [
        {
          rate: inferred,
          taxableValue: tTaxable,
          cgst: tCgst,
          sgst: tSgst,
          igst: tIgst,
          cess: tCess,
          totalTax: round2(tCgst + tSgst + tIgst + tCess),
          sources: [defaultSource],
        },
      ];
    }

    const slabs = Array.from(map.values())
      .map((s) => ({
        rate: s.rate,
        taxableValue: round2(s.taxableValue),
        cgst: round2(s.cgst),
        sgst: round2(s.sgst),
        igst: round2(s.igst),
        cess: round2(s.cess),
        sources: Array.from(s.sources),
      }))
      .sort((a, b) => a.rate - b.rate);

    const pickTargetIdx = (field) => {
      if (field === 'taxableValue') {
        let bestIdx = 0;
        for (let i = 1; i < slabs.length; i += 1) {
          if (Math.abs(slabs[i].taxableValue) > Math.abs(slabs[bestIdx].taxableValue)) {
            bestIdx = i;
          }
        }
        return bestIdx;
      }
      // Prefer largest positive-rate slab for tax rounding adjustment
      let bestIdx = -1;
      for (let i = 0; i < slabs.length; i += 1) {
        if (slabs[i].rate > 0) {
          if (bestIdx === -1 || Math.abs(slabs[i][field]) > Math.abs(slabs[bestIdx][field])) {
            bestIdx = i;
          }
        }
      }
      if (bestIdx !== -1) return bestIdx;
      let maxIdx = 0;
      for (let i = 1; i < slabs.length; i += 1) {
        if (Math.abs(slabs[i].taxableValue) > Math.abs(slabs[maxIdx].taxableValue)) maxIdx = i;
      }
      return maxIdx;
    };

    const reconcileField = (field, targetVal, maxAutoDelta = 2.0) => {
      const sum = round2(slabs.reduce((acc, s) => acc + s[field], 0));
      const diff = round2(targetVal - sum);
      if (Math.abs(diff) >= 0.005 && Math.abs(diff) <= maxAutoDelta) {
        const idx = pickTargetIdx(field);
        slabs[idx][field] = round2(slabs[idx][field] + diff);
      }
    };

    reconcileField('taxableValue', tTaxable, 2.0);
    reconcileField('igst', tIgst, 2.0);
    reconcileField('cgst', tCgst, 2.0);
    reconcileField('sgst', tSgst, 2.0);
    reconcileField('cess', tCess, 2.0);

    return slabs.map((s) => ({
      ...s,
      totalTax: round2(s.cgst + s.sgst + s.igst + s.cess),
    }));
  }

  return { add, finalize };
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

function formatRateLabel(rates) {
  if (!Array.isArray(rates) || rates.length === 0) return '0%';
  return rates.map((r) => `${Number(Number(r).toFixed(2))}%`).join(', ');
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
  roundOff = 0,
  explicitRate = null,
  gstSlabs = null,
  hasExplicitInvoiceDate = true,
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
  const roundOffVal = round2(roundOff);
  const totalTax = round2(igstVal + cgstVal + sgstVal + cessVal);

  let taxableVal = round2(taxableValue);
  if (taxableVal === 0 && invVal !== 0) {
    taxableVal = round2(invVal - totalTax - roundOffVal);
  }

  let resolvedSlabs;
  if (Array.isArray(gstSlabs) && gstSlabs.length > 0) {
    resolvedSlabs = gstSlabs
      .map((s) => ({
        rate: normalizeRate(s.rate),
        taxableValue: round2(s.taxableValue),
        cgst: round2(s.cgst),
        sgst: round2(s.sgst),
        igst: round2(s.igst),
        cess: round2(s.cess),
        totalTax: round2(s.totalTax !== undefined ? s.totalTax : num(s.cgst) + num(s.sgst) + num(s.igst) + num(s.cess)),
        sources: Array.isArray(s.sources) && s.sources.length ? s.sources : ['Items'],
      }))
      .sort((a, b) => a.rate - b.rate);
  } else {
    const inferredRate = inferGstRate(Math.abs(taxableVal), Math.abs(totalTax - cessVal), explicitRate);
    resolvedSlabs = [
      {
        rate: inferredRate,
        taxableValue: taxableVal,
        cgst: cgstVal,
        sgst: sgstVal,
        igst: igstVal,
        cess: cessVal,
        totalTax,
        sources: ['Items'],
      },
    ];
  }

  const gstRates = [...new Set(resolvedSlabs.map((s) => s.rate))].sort((a, b) => a - b);
  const gstRateLabel = formatRateLabel(gstRates);
  const gstRate = gstRates.length ? gstRates[gstRates.length - 1] : 0;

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
    invoiceIsoDate: dm.isoDate,
    hasExplicitInvoiceDate: Boolean(hasExplicitInvoiceDate),
    invoiceValue: invVal,
    placeOfSupply: placeOfSupply || '',
    taxableValue: taxableVal,
    igst: igstVal,
    cgst: cgstVal,
    sgst: sgstVal,
    cess: cessVal,
    roundOff: roundOffVal,
    totalTax,
    gstRate,
    gstRates,
    gstRateLabel,
    gstSlabs: resolvedSlabs,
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

function buildSalesOrderSlabs(o, taxableTarget, igstVal, cgstVal, sgstVal) {
  const isInterState =
    String(o.taxType || '').toUpperCase().includes('INTER') ||
    (igstVal > 0 && cgstVal === 0 && sgstVal === 0);
  const ancCodes = getOrderAncillaryTaxCodes(o);
  const acc = createSlabAccumulator();

  const items = Array.isArray(o.items) ? o.items : [];
  const productItems = items.filter((it) => !it.isPackingCharge);
  const packItems = items.filter((it) => Boolean(it.isPackingCharge) && Math.abs(num(it.subtotal)) > 0.0001);

  const lineSubOf = (it) => {
    const sub = num(it.subtotal);
    if (Math.abs(sub) > 0.0001) return sub;
    const gross = num(it.quantity) * num(it.unitPrice);
    const discPct = num(it.discountPercent);
    const disc = discPct > 0 ? gross * (discPct / 100) : num(it.discount);
    return Math.max(0, gross - disc);
  };

  // Invoice-level discount allocation across product items (if present)
  const rawProductSum = productItems.reduce((s, it) => s + lineSubOf(it), 0);
  const invoiceDiscount = num(o.discountValue || o.discount);
  const productScale =
    invoiceDiscount > 0 && rawProductSum > 0
      ? Math.max(0, rawProductSum - invoiceDiscount) / rawProductSum
      : 1;

  for (const it of productItems) {
    const tx = lineSubOf(it) * productScale;
    acc.add({
      rate: num(it.gstRate),
      taxable: tx,
      isInterState,
      computeTaxFromRate: true,
      source: 'Items',
    });
  }

  // Packing charges: avoid double counting isPackingCharge line items vs header o.packingCharges
  const headerPacking = num(o.packingCharges);
  const packItemsSum = round2(packItems.reduce((s, it) => s + lineSubOf(it), 0));
  const packDistinctRates = [...new Set(packItems.map((it) => normalizeRate(it.gstRate)))];

  if (packDistinctRates.length > 1) {
    for (const it of packItems) {
      acc.add({
        rate: num(it.gstRate),
        taxable: lineSubOf(it),
        isInterState,
        computeTaxFromRate: true,
        source: 'Packing',
      });
    }
    const extraPacking = round2(headerPacking - packItemsSum);
    if (extraPacking > 0.01) {
      const pRate =
        o.packingGst === false
          ? 0
          : getTaxRateFromCode(ancCodes.packingTaxCode, packDistinctRates[0] ?? 0);
      acc.add({
        rate: pRate,
        taxable: extraPacking,
        isInterState,
        computeTaxFromRate: true,
        source: 'Packing',
      });
    }
  } else if (headerPacking > 0 && headerPacking >= packItemsSum) {
    const pRate =
      o.packingGst === false
        ? 0
        : getTaxRateFromCode(ancCodes.packingTaxCode, packDistinctRates[0] ?? 0);
    acc.add({
      rate: pRate,
      taxable: headerPacking,
      isInterState,
      computeTaxFromRate: true,
      source: 'Packing',
    });
  } else if (packItems.length > 0) {
    for (const it of packItems) {
      acc.add({
        rate: num(it.gstRate),
        taxable: lineSubOf(it),
        isInterState,
        computeTaxFromRate: true,
        source: 'Packing',
      });
    }
  }

  // Ancillary charges (Freight, Loading, Other Charges)
  const ancillarySpecs = [
    { amt: num(o.freight), flag: o.freightGst, code: ancCodes.freightTaxCode, source: 'Freight' },
    { amt: num(o.loadingCharges), flag: o.loadingGst, code: ancCodes.loadingTaxCode, source: 'Loading' },
    { amt: num(o.otherCharges), flag: o.otherGst, code: ancCodes.otherTaxCode, source: 'Other Charges' },
  ];
  for (const ch of ancillarySpecs) {
    if (ch.amt <= 0) continue;
    const rate = ch.flag === false ? 0 : getTaxRateFromCode(ch.code, 0);
    acc.add({
      rate,
      taxable: ch.amt,
      isInterState,
      computeTaxFromRate: true,
      source: ch.source,
    });
  }

  return acc.finalize({
    targetTaxable: taxableTarget,
    targetIgst: igstVal,
    targetCgst: cgstVal,
    targetSgst: sgstVal,
    targetCess: 0,
    defaultSource: 'Items',
  });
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
      items: true,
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
    const extractedDocDate = extractDocumentDateFromNote(o.internalNote);
    const dateVal = extractedDocDate || o.createdAt;
    const pos = resolvePlaceOfSupply(o.placeOfSupply, gstin, o.buyerStateCode || o.sellerStateCode);
    const isPos = String(o.type || '').toUpperCase().includes('POS');
    const gstSlabs = buildSalesOrderSlabs(o, taxable, igst, cgst, sgst);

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
      roundOff,
      gstSlabs,
      hasExplicitInvoiceDate: Boolean(extractedDocDate),
      status: normalizeStatus(o.paymentStatus, o.status),
    });
  });

  // Include Sales Returns dynamically as Credit Notes (negative impact across parent slabs)
  try {
    const returns = await prisma.salesReturn.findMany({
      include: {
        order: {
          include: {
            customer: { select: { name: true, gstin: true, phone: true, email: true, address: true } },
            items: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    for (const r of returns) {
      const o = r.order || {};
      const refund = num(r.refundAmount);
      const gstin = o.taxRegNo || o.customer?.gstin || '';
      const ordCgst = num(o.cgst);
      const ordSgst = num(o.sgst);
      const ordIgst = num(o.igst);
      const ordTax = ordCgst + ordSgst + ordIgst;
      const ordTotal = num(o.grandTotal);
      const ordTaxable =
        ordTotal > 0 ? round2(ordTotal - ordTax - num(o.roundOff)) : num(o.totalSubtotal);
      const taxRatio = ordTotal > 0 ? ordTax / ordTotal : 0;
      const retTax = round2(refund * taxRatio);
      const cgstShare = ordTax > 0 ? ordCgst / ordTax : 0;
      const sgstShare = ordTax > 0 ? ordSgst / ordTax : 0;
      const igstShare = ordTax > 0 ? ordIgst / ordTax : 0;
      const rCgst = -round2(retTax * cgstShare);
      const rSgst = -round2(retTax * sgstShare);
      const rIgst = -round2(retTax * igstShare);
      const rTaxable = -round2(refund - Math.abs(rCgst + rSgst + rIgst));

      let retSlabs = null;
      if (ordTotal > 0 && Array.isArray(o.items) && o.items.length > 0) {
        const parentSlabs = buildSalesOrderSlabs(o, ordTaxable, ordIgst, ordCgst, ordSgst);
        const factor = refund / ordTotal;
        const acc = createSlabAccumulator();
        for (const s of parentSlabs) {
          acc.add({
            rate: s.rate,
            taxable: -(s.taxableValue * factor),
            cgst: -(s.cgst * factor),
            sgst: -(s.sgst * factor),
            igst: -(s.igst * factor),
            cess: 0,
            source: s.sources?.[0] || 'Credit Note',
          });
        }
        retSlabs = acc.finalize({
          targetTaxable: rTaxable,
          targetIgst: rIgst,
          targetCgst: rCgst,
          targetSgst: rSgst,
          targetCess: 0,
          defaultSource: 'Credit Note',
        });
      }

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
          gstSlabs: retSlabs,
          status: r.status || 'Completed',
        })
      );
    }
  } catch {
    // sales_returns optional if empty/unavailable
  }

  return rows.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
}

function buildPurchasePoSlabs(po, taxableTarget, igstVal, cgstVal, sgstVal) {
  const totalTax = round2(igstVal + cgstVal + sgstVal);
  const isInterState = igstVal > 0 && cgstVal === 0 && sgstVal === 0;
  const items = Array.isArray(po.items) ? po.items : [];
  const acc = createSlabAccumulator();

  const itemSub = (it) => {
    const sub = num(it.subtotal);
    if (sub > 0) return sub;
    return Math.max(0, num(it.quantity) * num(it.unitPrice));
  };

  const rawItemsTotal = items.reduce((s, it) => s + itemSub(it), 0);
  const discount = num(po.discount);
  const scale =
    discount > 0 && rawItemsTotal > 0 ? Math.max(0, rawItemsTotal - discount) / rawItemsTotal : 1;

  let itemsComputedTax = 0;
  for (const it of items) {
    const tx = itemSub(it) * scale;
    const rate =
      it.gstApplicable === false ? 0 : normalizeRate(it.gstPercentage ?? it.gstPercent ?? 0);
    if (rate > 0) itemsComputedTax += tx * (rate / 100);
    acc.add({
      rate,
      taxable: tx,
      isInterState,
      computeTaxFromRate: true,
      source: 'Items',
    });
  }

  const shipping = num(po.shipping);
  const otherCharges = num(po.otherCharges);
  const extraTotal = round2(shipping + otherCharges);
  if (extraTotal > 0) {
    const residualTax = round2(totalTax - itemsComputedTax);
    const extraRate = residualTax > 0.05 ? inferGstRate(extraTotal, residualTax) : 0;
    if (shipping > 0) {
      acc.add({
        rate: extraRate,
        taxable: shipping,
        isInterState,
        computeTaxFromRate: true,
        source: 'Shipping',
      });
    }
    if (otherCharges > 0) {
      acc.add({
        rate: extraRate,
        taxable: otherCharges,
        isInterState,
        computeTaxFromRate: true,
        source: 'Other Charges',
      });
    }
  }

  return acc.finalize({
    targetTaxable: taxableTarget,
    targetIgst: igstVal,
    targetCgst: cgstVal,
    targetSgst: sgstVal,
    targetCess: 0,
    defaultSource: 'Items',
  });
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
    const roundOff =
      grandTotal > 0
        ? round2(grandTotal - (round2(num(po.subtotal) + num(po.shipping) + num(po.otherCharges) - num(po.discount)) + totalTax))
        : 0;
    const gstSlabs = buildPurchasePoSlabs(po, taxable, igst, finalCgst, finalSgst);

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
      roundOff: Math.abs(roundOff) <= 1 ? roundOff : 0,
      gstSlabs,
      hasExplicitInvoiceDate: Boolean(po.supplierInvoiceDate),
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

function buildExpenseSlabs(e, taxableTarget, igstVal, cgstVal, sgstVal) {
  const isInterState =
    Boolean(e.isInterState) || (igstVal > 0 && cgstVal === 0 && sgstVal === 0);
  const totalTax = round2(igstVal + cgstVal + sgstVal);
  const totalAmt = num(e.totalAmount) || num(e.amount);
  const roundOff = num(e.roundOff);
  const discount = num(e.discountAmount);
  const netBeforeTax = totalAmt > 0 ? round2(totalAmt - totalTax - roundOff + discount) : taxableTarget;

  const charges = [
    { amt: num(e.shippingAmount), applicable: Boolean(e.shippingGstApplicable), rate: num(e.shippingGstRate), source: 'Shipping' },
    { amt: num(e.packingAmount), applicable: Boolean(e.packingGstApplicable), rate: num(e.packingGstRate), source: 'Packing' },
    { amt: num(e.loadingAmount), applicable: Boolean(e.loadingGstApplicable), rate: num(e.loadingGstRate), source: 'Loading' },
    { amt: num(e.otherCharges), applicable: Boolean(e.otherChargesGstApplicable), rate: num(e.otherChargesGstRate), source: 'Other Charges' },
  ].filter((c) => c.amt > 0);

  if (charges.length === 0) {
    return null; // single-slab fallback via explicitRate
  }

  const ancSum = round2(charges.reduce((s, c) => s + c.amt, 0));
  const rawTaxable = num(e.taxableAmount);
  const separateDiff = Math.abs(rawTaxable + ancSum - netBeforeTax);
  const combinedDiff = Math.abs(rawTaxable - netBeforeTax);
  const baseTaxable =
    rawTaxable > 0
      ? combinedDiff < separateDiff
        ? Math.max(0, round2(rawTaxable - ancSum))
        : rawTaxable
      : Math.max(0, round2(netBeforeTax - ancSum));

  const anyAncTax = charges.some((c) => c.applicable && c.rate > 0);
  const baseRate =
    totalTax === 0 && !anyAncTax ? 0 : normalizeRate(e.gstPercentage ?? 0);

  const acc = createSlabAccumulator();
  if (baseTaxable > 0) {
    acc.add({
      rate: baseRate,
      taxable: baseTaxable,
      isInterState,
      computeTaxFromRate: true,
      source: 'Expense',
    });
  }
  for (const ch of charges) {
    acc.add({
      rate: ch.applicable ? normalizeRate(ch.rate) : 0,
      taxable: ch.amt,
      isInterState,
      computeTaxFromRate: true,
      source: ch.source,
    });
  }

  return acc.finalize({
    targetTaxable: taxableTarget,
    targetIgst: igstVal,
    targetCgst: cgstVal,
    targetSgst: sgstVal,
    targetCess: 0,
    defaultSource: 'Expense',
  });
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
    const gstSlabs = buildExpenseSlabs(e, taxable, igst, cgst, sgst);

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
      roundOff: num(e.roundOff),
      explicitRate: num(e.gstPercentage) > 0 ? num(e.gstPercentage) : (totalTax === 0 ? 0 : null),
      gstSlabs,
      hasExplicitInvoiceDate: Boolean(e.invoiceDate),
      status: normalizeStatus(e.paymentStatus, ''),
    });
  });
}

function buildAssetSlabs(doc, isPo, taxableTarget, igstVal, cgstVal, sgstVal, cessVal) {
  const isInterState =
    Boolean(doc.isInterState) || (igstVal > 0 && cgstVal === 0 && sgstVal === 0);
  const chargeStates =
    doc.chargeGstStates && typeof doc.chargeGstStates === 'object' ? doc.chargeGstStates : {};
  const acc = createSlabAccumulator();

  for (const it of doc.items || []) {
    const tx = isPo ? num(it.baseAmount) : num(it.taxableValue);
    acc.add({
      rate: normalizeRate(it.gstRate),
      taxable: tx,
      cgst: num(it.cgst),
      sgst: num(it.sgst),
      igst: num(it.igst),
      cess: num(it.cess),
      isInterState,
      source: 'Assets',
    });
  }

  const chargeFields = [
    ['freight', 'Freight'],
    ['insurance', 'Insurance'],
    ['loadingCharges', 'Loading'],
    ['unloadingCharges', 'Unloading'],
    ['packingCharges', 'Packing'],
    ['otherCharges', 'Other Charges'],
  ];

  for (const [field, label] of chargeFields) {
    const amt = num(doc[field]);
    if (amt <= 0) continue;
    const st = chargeStates[field] || {};
    const applied = Boolean(st.applied);
    const rate = applied ? normalizeRate(st.rate ?? 18) : 0;
    acc.add({
      rate,
      taxable: amt,
      isInterState,
      computeTaxFromRate: applied && rate > 0,
      source: label,
    });
  }

  return acc.finalize({
    targetTaxable: taxableTarget,
    targetIgst: igstVal,
    targetCgst: cgstVal,
    targetSgst: sgstVal,
    targetCess: cessVal,
    defaultSource: 'Assets',
  });
}

async function getAssetRows() {
  const [assetPos, assetApInvoices, suppliers] = await Promise.all([
    prisma.assetPO.findMany({
      include: { items: true },
      orderBy: { poDate: 'desc' },
    }),
    prisma.assetAPInvoice.findMany({
      include: { items: true },
      orderBy: { vendorInvoiceDate: 'desc' },
    }),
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
    const invVal = round2(
      num(inv.taxableAmount) +
        totalTax +
        num(inv.freight) +
        num(inv.otherCharges) +
        num(inv.loadingCharges) +
        num(inv.unloadingCharges) +
        num(inv.packingCharges) +
        num(inv.insurance) -
        num(inv.discount) +
        num(inv.roundOff)
    );
    const taxable = invVal > 0 ? round2(invVal - totalTax - num(inv.roundOff)) : num(inv.taxableAmount);
    const gstSlabs = buildAssetSlabs(inv, false, taxable, igst, cgst, sgst, cess);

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
        taxableValue: taxable,
        igst,
        cgst,
        sgst,
        cess,
        roundOff: num(inv.roundOff),
        gstSlabs,
        hasExplicitInvoiceDate: Boolean(inv.vendorInvoiceDate),
        status: normalizeStatus(
          inv.paymentStatus || (num(inv.paidAmount) > 0 && num(inv.paidAmount) < invVal - 1 ? 'PARTIAL' : ''),
          inv.status
        ),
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
    const gstSlabs = buildAssetSlabs(po, true, taxable, igst, cgst, sgst, cess);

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
        roundOff: num(po.roundOff),
        gstSlabs,
        hasExplicitInvoiceDate: Boolean(po.poDate),
        status,
      })
    );
  }

  return rows.sort((a, b) => (b.isoDate || '').localeCompare(a.isoDate || ''));
}

async function getGstHubModule(moduleKey = 'sales', filters = {}) {
  const key = String(moduleKey || 'sales').trim().toLowerCase();
  let rows = [];
  if (key === 'sales') rows = await getSalesRows();
  else if (key === 'purchase') rows = await getPurchaseRows();
  else if (key === 'expense') rows = await getExpenseRows();
  else if (key === 'asset') rows = await getAssetRows();
  else throw new Error(`Unsupported GST hub module: ${key}`);

  // Optional server-side filtering strictly by Invoice Date (never entryDate)
  const fyFilter = String(filters.fy || '').trim();
  const yearFilter = String(filters.year || '').trim();
  const monthFilter = String(filters.month || '').trim();
  const dayFilter = String(filters.day || '').trim();
  const fromFilter = String(filters.from || '').trim();
  const toFilter = String(filters.to || '').trim();

  if (fyFilter || yearFilter || monthFilter || dayFilter || fromFilter || toFilter) {
    rows = rows.filter((r) => {
      const invIso = r.invoiceIsoDate || r.isoDate || '';
      if (fyFilter && r.financialYear !== fyFilter) return false;
      if (yearFilter && String(r.year) !== yearFilter) return false;
      if (monthFilter && r.monthKey !== monthFilter) return false;
      if (dayFilter && invIso !== dayFilter) return false;
      if (fromFilter && (!invIso || invIso < fromFilter)) return false;
      if (toFilter && (!invIso || invIso > toFilter)) return false;
      return true;
    });
  }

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
    dateFilterBasis: 'invoiceDate',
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
