const ExcelJS = require('exceljs');
const prisma = require('../../database/prisma');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const {
  getStateCodeFromGstin,
  getOrderAncillaryTaxCodes,
  getTaxRateFromCode,
} = require('../../utils/gstEngine');

// ============================================================================
// DECIMAL PAISE ARITHMETIC HELPERS (ZERO FLOATING-POINT DRIFT)
// ============================================================================

function toPaise(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

function fromPaise(paise) {
  return Number((Math.round(Number(paise || 0)) / 100).toFixed(2));
}

function normalizeRateNum(rate) {
  if (rate === null || rate === undefined || rate === '') return null;
  const num = Number(rate);
  if (!Number.isFinite(num) || num < 0) return null;
  return Number(num.toFixed(2));
}

function formatRateSlug(rate) {
  const clean = Number(rate.toFixed(2));
  return Number.isInteger(clean) ? String(clean) : String(clean);
}

function formatIsoDate(dateVal) {
  if (!dateVal) return '';
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  }
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  // Format using UTC date components when stored as date or midnight ISO, else IST shift for timestamps
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getIndianFinYear(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const year = parseInt(isoDate.slice(0, 4), 10);
  const month = parseInt(isoDate.slice(5, 7), 10); // 1-12
  const startYr = month >= 4 ? year : year - 1;
  return `${startYr}-${String((startYr + 1) % 100).padStart(2, '0')}`;
}

function parseFinYearStart(fy) {
  if (!fy || fy === 'ALL') return null;
  const m = String(fy).trim().match(/^(\d{4})-(\d{2})$/);
  if (m) return parseInt(m[1], 10);
  const mShort = String(fy).trim().match(/^(\d{2})-(\d{2})$/);
  if (mShort) return 2000 + parseInt(mShort[1], 10);
  return null;
}

const MONTH_NAMES = [
  '', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function parseMonthFilter(month) {
  if (!month || String(month).toUpperCase() === 'ALL') return null;
  const trimmed = String(month).trim();
  const num = parseInt(trimmed, 10);
  if (!Number.isNaN(num) && num >= 1 && num <= 12) return num;
  const idx = MONTH_NAMES.findIndex((name) => name.toLowerCase() === trimmed.toLowerCase());
  return idx >= 1 ? idx : null;
}

/**
 * Resolve India Financial Year (Apr 1 - Mar 31), Month, Quick Filter, and Custom Date Range.
 */
function resolveDateFilterWindow(filters = {}, nowInput = null) {
  const now = nowInput ? new Date(nowInput) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const toIso = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;

  const financialYear = String(filters.financialYear || 'ALL').trim();
  const monthNum = parseMonthFilter(filters.month);
  const quickFilter = String(filters.quickFilter || 'ALL_TIME').toUpperCase();
  const customFrom = filters.from && /^\d{4}-\d{2}-\d{2}$/.test(String(filters.from).trim()) ? String(filters.from).trim() : '';
  const customTo = filters.to && /^\d{4}-\d{2}-\d{2}$/.test(String(filters.to).trim()) ? String(filters.to).trim() : '';

  let rangeFrom = customFrom;
  let rangeTo = customTo;
  let filterMonthOnly = null;

  if (!rangeFrom && !rangeTo) {
    if (quickFilter === 'TODAY') {
      const t = toIso(now);
      rangeFrom = t;
      rangeTo = t;
    } else if (quickFilter === 'THIS_MONTH') {
      rangeFrom = toIso(new Date(now.getFullYear(), now.getMonth(), 1));
      rangeTo = toIso(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    } else if (quickFilter === 'PREVIOUS_MONTH') {
      rangeFrom = toIso(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      rangeTo = toIso(new Date(now.getFullYear(), now.getMonth(), 0));
    } else if (quickFilter === 'THIS_QUARTER') {
      const qIdx = Math.floor(now.getMonth() / 3);
      rangeFrom = toIso(new Date(now.getFullYear(), qIdx * 3, 1));
      rangeTo = toIso(new Date(now.getFullYear(), (qIdx + 1) * 3, 0));
    } else if (quickFilter === 'THIS_FY') {
      const fyStart = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      rangeFrom = `${fyStart}-04-01`;
      rangeTo = `${fyStart + 1}-03-31`;
    } else if (quickFilter === 'PREVIOUS_FY') {
      const fyStart = (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1) - 1;
      rangeFrom = `${fyStart}-04-01`;
      rangeTo = `${fyStart + 1}-03-31`;
    }
  }

  // Apply explicit Financial Year & Month when present (overriding only when FY/Month specified without custom override)
  const fyStart = parseFinYearStart(financialYear);
  if (fyStart !== null) {
    if (monthNum !== null) {
      const calYear = monthNum >= 4 ? fyStart : fyStart + 1;
      const lastDay = new Date(Date.UTC(calYear, monthNum, 0)).getUTCDate();
      rangeFrom = `${calYear}-${pad(monthNum)}-01`;
      rangeTo = `${calYear}-${pad(monthNum)}-${pad(lastDay)}`;
    } else if (!customFrom && !customTo && (quickFilter === 'ALL_TIME' || quickFilter === 'CUSTOM' || quickFilter === 'THIS_FY' || quickFilter === 'PREVIOUS_FY')) {
      rangeFrom = `${fyStart}-04-01`;
      rangeTo = `${fyStart + 1}-03-31`;
    }
  } else if (monthNum !== null && !rangeFrom && !rangeTo) {
    filterMonthOnly = monthNum;
  }

  return {
    financialYear,
    month: monthNum || 'ALL',
    quickFilter,
    from: rangeFrom || '',
    to: rangeTo || '',
    filterMonthOnly,
  };
}

function matchesDateWindow(isoDate, dateWindow) {
  if (!isoDate) return !dateWindow.from && !dateWindow.to && !dateWindow.filterMonthOnly;
  if (dateWindow.from && isoDate < dateWindow.from) return false;
  if (dateWindow.to && isoDate > dateWindow.to) return false;
  if (dateWindow.filterMonthOnly) {
    const m = parseInt(isoDate.slice(5, 7), 10);
    if (m !== dateWindow.filterMonthOnly) return false;
  }
  return true;
}

// ============================================================================
// DYNAMIC GST CLASSIFICATION ENGINE
// ============================================================================

const SPECIAL_BUCKETS = {
  EXEMPT: {
    rateKey: 'EXEMPT',
    rate: null,
    label: 'Exempted',
    shortLabel: 'Exempt',
    classification: 'Exempted',
    cgstRate: 0,
    sgstRate: 0,
    igstRate: 0,
    sortOrder: 910,
  },
  NIL_RATED: {
    rateKey: 'NIL_RATED',
    rate: 0,
    label: 'Nil Rated',
    shortLabel: 'Nil Rated',
    classification: 'Nil Rated',
    cgstRate: 0,
    sgstRate: 0,
    igstRate: 0,
    sortOrder: 920,
  },
  ZERO_RATED: {
    rateKey: 'ZERO_RATED',
    rate: 0,
    label: 'Zero Rated',
    shortLabel: 'Zero Rated',
    classification: 'Zero Rated',
    cgstRate: 0,
    sgstRate: 0,
    igstRate: 0,
    sortOrder: 930,
  },
  NON_GST: {
    rateKey: 'NON_GST',
    rate: null,
    label: 'Non-GST',
    shortLabel: 'Non-GST',
    classification: 'Non-GST',
    cgstRate: 0,
    sgstRate: 0,
    igstRate: 0,
    sortOrder: 940,
  },
  UNAVAILABLE: {
    rateKey: 'UNAVAILABLE',
    rate: null,
    label: 'GST Unavailable',
    shortLabel: 'Unavailable',
    classification: 'GST Unavailable',
    cgstRate: 0,
    sgstRate: 0,
    igstRate: 0,
    sortOrder: 950,
  },
};

function makeRateBucketMeta(rateKey, explicitRate = null) {
  if (SPECIAL_BUCKETS[rateKey]) {
    return { ...SPECIAL_BUCKETS[rateKey] };
  }
  const num = normalizeRateNum(explicitRate !== null ? explicitRate : String(rateKey).replace(/^GST_/i, ''));
  const r = num !== null ? num : 0;
  const slug = formatRateSlug(r);
  const half = Number((r / 2).toFixed(2));
  return {
    rateKey: `GST_${slug}`,
    rate: r,
    label: `GST @ ${slug}%`,
    shortLabel: `${slug}%`,
    classification: r === 0 ? 'Taxable @ 0%' : 'Taxable GST',
    cgstRate: half,
    sgstRate: half,
    igstRate: r,
    sortOrder: r,
  };
}

/**
 * Classifies an item / transaction split into its exact GST bucket without ever conflating
 * "GST Unavailable" with "0% GST", "Exempted", "Nil Rated", or "Non-GST".
 */
function classifyTaxBucket({
  explicitTaxability = null,
  gstApplicable = undefined,
  rawRate = undefined,
  taxPaise = 0,
  hasValidGstinOrInvoice = false,
  isInterState = false,
  isReverseCharge = false,
}) {
  const taxFlag = String(explicitTaxability || '').trim().toUpperCase().replace(/[\s-]+/g, '_');

  if (taxFlag) {
    if (taxFlag.includes('EXEMPT')) return { ...makeRateBucketMeta('EXEMPT'), isInterState, isReverseCharge, reason: 'Explicit Exempted classification' };
    if (taxFlag.includes('NIL')) return { ...makeRateBucketMeta('NIL_RATED'), isInterState, isReverseCharge, reason: 'Explicit Nil Rated classification' };
    if (taxFlag.includes('NON_GST') || taxFlag === 'NONGST') return { ...makeRateBucketMeta('NON_GST'), isInterState, isReverseCharge, reason: 'Explicit Non-GST classification' };
    if (taxFlag.includes('ZERO')) return { ...makeRateBucketMeta('ZERO_RATED'), isInterState, isReverseCharge, reason: 'Explicit Zero Rated classification' };
    if (taxFlag.includes('UNAVAIL') || taxFlag.includes('MISSING')) {
      return { ...makeRateBucketMeta('UNAVAILABLE'), isInterState, isReverseCharge, reason: 'GST details missing / unavailable' };
    }
  }

  const normalizedRate = normalizeRateNum(rawRate);

  // If actual non-zero tax was posted, derive rate either from configured rate or infer closest standard slab
  if (taxPaise > 0) {
    const effectiveRate = normalizedRate && normalizedRate > 0 ? normalizedRate : 0;
    if (effectiveRate > 0) {
      return {
        ...makeRateBucketMeta(`GST_${formatRateSlug(effectiveRate)}`, effectiveRate),
        isInterState,
        isReverseCharge,
        reason: isReverseCharge ? 'Taxable GST (Reverse Charge)' : 'Taxable GST from transaction record',
      };
    }
  }

  // Explicitly flagged gstApplicable === false (not taxable via GST in PO/asset/charge)
  if (gstApplicable === false) {
    if (hasValidGstinOrInvoice) {
      return {
        ...makeRateBucketMeta('EXEMPT'),
        isInterState,
        isReverseCharge,
        reason: 'GST marked Not Applicable on billed supplier document',
      };
    }
    return {
      ...makeRateBucketMeta('UNAVAILABLE'),
      isInterState,
      isReverseCharge,
      reason: 'GST not configured / missing tax invoice details',
    };
  }

  // No rate configured or explicitly null/empty
  if (normalizedRate === null) {
    return {
      ...makeRateBucketMeta('UNAVAILABLE'),
      isInterState,
      isReverseCharge,
      reason: 'GST rate not specified in transaction',
    };
  }

  // Zero percent rate vs missing GST metadata
  if (normalizedRate === 0) {
    if (gstApplicable === true || taxFlag.includes('TAXABLE') || taxFlag === '0%' || hasValidGstinOrInvoice) {
      return {
        ...makeRateBucketMeta('GST_0', 0),
        isInterState,
        isReverseCharge,
        reason: 'Explicit 0% GST rate in record',
      };
    }
    return {
      ...makeRateBucketMeta('UNAVAILABLE'),
      isInterState,
      isReverseCharge,
      reason: 'No GST % or HSN/tax metadata recorded',
    };
  }

  return {
    ...makeRateBucketMeta(`GST_${formatRateSlug(normalizedRate)}`, normalizedRate),
    isInterState,
    isReverseCharge,
    reason: isReverseCharge ? 'Taxable GST (Reverse Charge)' : 'Taxable GST from transaction record',
  };
}

function normalizeGstRateFilter(rawFilter) {
  if (!rawFilter || String(rawFilter).toUpperCase() === 'ALL') return 'ALL';
  const upper = String(rawFilter).trim().toUpperCase();
  if (SPECIAL_BUCKETS[upper]) return upper;
  if (upper === 'GST_UNAVAILABLE' || upper === 'UNAVAILABLE') return 'UNAVAILABLE';
  if (upper === 'EXEMPTED' || upper === 'EXEMPT') return 'EXEMPT';
  if (upper === 'NIL' || upper === 'NIL_RATED') return 'NIL_RATED';
  if (upper === 'NONGST' || upper === 'NON_GST') return 'NON_GST';
  if (upper === 'ZERO' || upper === 'ZERO_RATED') return 'ZERO_RATED';

  // Extract numeric value from e.g. "5", "5%", "GST @ 5%", "GST_5", "CGST_2.5" -> if GST_X or numeric
  const stripped = upper.replace(/^GST[@_\s]*/i, '').replace(/%$/, '').trim();
  const num = normalizeRateNum(stripped);
  if (num !== null) return `GST_${formatRateSlug(num)}`;
  return upper;
}

/**
 * Distributes exact stored CGST, SGST, IGST paise across item buckets proportionally by each bucket's
 * theoretical tax weight, preserving exact paisa sums (never double-calculating GST).
 */
function allocateStoredTaxAcrossSplits(splits, storedCgstPaise, storedSgstPaise, storedIgstPaise) {
  if (!splits.length) return;
  const totalStored = storedCgstPaise + storedSgstPaise + storedIgstPaise;
  if (totalStored <= 0) return;

  const expectedWeights = splits.map((s) => {
    if (s.bucket.rate && s.bucket.rate > 0 && s.taxablePaise > 0) {
      return Math.round((s.taxablePaise * s.bucket.rate) / 100);
    }
    return 0;
  });
  const totalWeight = expectedWeights.reduce((a, b) => a + b, 0);

  if (totalWeight <= 0) {
    // Fallback proportional to taxablePaise
    const totalTaxable = splits.reduce((a, b) => a + Math.max(0, b.taxablePaise), 0);
    if (totalTaxable <= 0) {
      splits[0].cgstPaise = storedCgstPaise;
      splits[0].sgstPaise = storedSgstPaise;
      splits[0].igstPaise = storedIgstPaise;
      splits[0].totalGstPaise = totalStored;
      return;
    }
    distributeProportional(splits, splits.map((s) => Math.max(0, s.taxablePaise)), storedCgstPaise, storedSgstPaise, storedIgstPaise);
    return;
  }

  distributeProportional(splits, expectedWeights, storedCgstPaise, storedSgstPaise, storedIgstPaise);
}

function distributeProportional(splits, weights, totalCgst, totalSgst, totalIgst) {
  const totalW = weights.reduce((a, b) => a + b, 0);
  if (totalW <= 0) return;

  let maxIdx = 0;
  weights.forEach((w, i) => {
    if (w > weights[maxIdx]) maxIdx = i;
  });

  const allocField = (field, totalAmount) => {
    let rem = totalAmount;
    splits.forEach((s, idx) => {
      if (idx === maxIdx) return;
      const share = Math.round((totalAmount * weights[idx]) / totalW);
      s[field] = share;
      rem -= share;
    });
    splits[maxIdx][field] = rem;
  };

  allocField('cgstPaise', totalCgst);
  allocField('sgstPaise', totalSgst);
  allocField('igstPaise', totalIgst);
  splits.forEach((s) => {
    s.totalGstPaise = s.cgstPaise + s.sgstPaise + s.igstPaise;
  });
}

function isInvoiceMeaningful(invNo) {
  const s = String(invNo || '').trim();
  if (!s) return false;
  if (/^0+$/.test(s)) return false;
  if (s.toUpperCase() === 'N/A' || s.toUpperCase() === 'NA' || s === '-') return false;
  return true;
}

function isValidGstinString(gstin) {
  const s = String(gstin || '').trim().toUpperCase();
  return s.length >= 15;
}

// ============================================================================
// DATABASE EXTRACTORS & NORMALIZERS (REUSING EXISTING TABLES ONLY)
// ============================================================================

async function loadUnifiedGstVouchers(db = prisma, options = {}) {
  // GST ledgers and compliance strictly include Tax Invoices & POS bills only (never Quotations or Sales Orders)
  const includeSalesOrders = options.includeOpenSalesOrders === true;

  // 1. Company profile (state code & GSTIN)
  let companyStateCode = '33';
  try {
    const companyRows = await db.$queryRawUnsafe(`
      SELECT company_gstin, state_code
      FROM company_details
      ORDER BY updated_at DESC, id DESC
      LIMIT 1;
    `);
    if (companyRows?.[0]) {
      companyStateCode = companyRows[0].state_code || getStateCodeFromGstin(companyRows[0].company_gstin) || '33';
    }
  } catch (_) {}

  // 2. RawMaterial HSN fallback map
  const rmHsnMap = new Map();
  try {
    const rms = await db.rawMaterial.findMany({ select: { id: true, code: true, hsnCode: true } });
    for (const r of rms || []) {
      if (r.id) rmHsnMap.set(r.id, r.hsnCode || '');
      if (r.code) rmHsnMap.set(r.code, r.hsnCode || '');
    }
  } catch (_) {}

  const vouchers = [];

  // --------------------------------------------------------------------------
  // SOURCE A: Raw Material Purchase Orders ("RawMaterialPO")
  // --------------------------------------------------------------------------
  try {
    const rmPos = await db.$queryRawUnsafe(`
      SELECT po.id, po."referenceNo", po."rmId", po.name, po.quantity, po.amount, po.status::text AS status,
             po."deletedAt", po."createdAt", po."supplierId",
             po.supplier_invoice_no, po.supplier_invoice_date,
             po.subtotal, po.order_tax, po.discount, po.shipping, po.other_charges,
             po.cgst, po.sgst, po.igst, po.grand_total, po.items, po."paymentStatus",
             COALESCE(s.name, p.name, 'LOCAL PURCHASE') AS party_name,
             COALESCE(s.gstin, p.gstin, '') AS party_gstin,
             COALESCE(s.phone, p.phone, '') AS party_phone,
             COALESCE(s.address, p.address, '') AS party_address,
             p.state_code AS party_state_code
      FROM "RawMaterialPO" po
      LEFT JOIN "Supplier" s ON s.id = po."supplierId"
      LEFT JOIN parties p ON p.id = po."supplierId"
      WHERE po."deletedAt" IS NULL
        AND UPPER(COALESCE(po.status::text, '')) NOT IN ('CANCELLED', 'DELETED', 'VOID')
      ORDER BY po."createdAt" DESC;
    `);

    for (const po of rmPos || []) {
      const voucherDate = formatIsoDate(po.createdAt);
      const invoiceDate = formatIsoDate(po.supplier_invoice_date) || voucherDate;
      const finYear = getIndianFinYear(voucherDate);
      const partyGstin = String(po.party_gstin || '').trim().toUpperCase();
      const supplierState = po.party_state_code || getStateCodeFromGstin(partyGstin);
      const storedCgst = toPaise(po.cgst);
      const storedSgst = toPaise(po.sgst);
      const storedIgst = toPaise(po.igst);
      const isInterState = storedIgst > 0 || (supplierState && companyStateCode && supplierState !== companyStateCode);
      const hasValidInvOrGstin = isValidGstinString(partyGstin) || isInvoiceMeaningful(po.supplier_invoice_no);

      const rawItems = Array.isArray(po.items) ? po.items : [];
      const itemList = rawItems.length > 0
        ? rawItems
        : [{
            name: po.name || po.rmId || 'Raw Material Item',
            rmId: po.rmId,
            quantity: Number(po.quantity || 1),
            subtotal: Number(po.subtotal || po.amount || 0),
            gstApplicable: storedCgst + storedSgst + storedIgst > 0 ? true : undefined,
            gstPercentage: storedCgst + storedSgst + storedIgst > 0 && Number(po.subtotal) > 0
              ? Number((((storedCgst + storedSgst + storedIgst) / 100) / Number(po.subtotal) * 100).toFixed(2))
              : undefined,
          }];

      const splitMap = new Map();
      const lineItems = [];

      for (const it of itemList) {
        const lineSubPaise = toPaise(it.subtotal !== undefined ? it.subtotal : (Number(it.quantity || 0) * Number(it.unitPrice || 0)));
        const rawRate = it.gstPercent !== undefined
          ? it.gstPercent
          : (it.gstPercentage !== undefined ? it.gstPercentage : it.gstRate);
        const hsn = String(it.hsnCode || it.hsn || rmHsnMap.get(it.rmId) || rmHsnMap.get(po.rmId) || '').trim();
        const explicitTaxability = it.taxability || null;

        // Rough expected tax for weight/classification
        const approxTaxPaise = (it.gstApplicable !== false && Number(rawRate || 0) > 0)
          ? Math.round((lineSubPaise * Number(rawRate || 0)) / 100)
          : 0;

        const bucket = classifyTaxBucket({
          explicitTaxability,
          gstApplicable: it.gstApplicable,
          rawRate,
          taxPaise: approxTaxPaise || (storedCgst + storedSgst + storedIgst > 0 && Number(rawRate) > 0 ? 1 : 0),
          hasValidGstinOrInvoice: hasValidInvOrGstin || Boolean(hsn),
          isInterState,
          isReverseCharge: Boolean(it.isReverseCharge),
        });

        lineItems.push({
          itemName: it.name || it.materialName || po.name || 'Raw Material',
          itemCode: it.rmId || po.rmId || '',
          hsnSac: hsn,
          quantity: Number(it.quantity || 0),
          uom: it.uomLabel || '',
          unitPrice: Number(it.unitPrice || 0),
          discount: Number(it.discount || 0),
          taxableAmount: fromPaise(lineSubPaise),
          rateKey: bucket.rateKey,
          rateLabel: bucket.label,
          gstRate: bucket.rate !== null ? bucket.rate : 0,
          classification: bucket.classification,
          classificationReason: bucket.reason,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          bucket,
          taxablePaise: lineSubPaise,
        });

        if (!splitMap.has(bucket.rateKey)) {
          splitMap.set(bucket.rateKey, {
            bucket,
            hsnSet: new Set(),
            itemNames: [],
            taxablePaise: 0,
            cgstPaise: 0,
            sgstPaise: 0,
            igstPaise: 0,
            totalGstPaise: 0,
            lineCount: 0,
          });
        }
        const entry = splitMap.get(bucket.rateKey);
        if (hsn) entry.hsnSet.add(hsn);
        if (it.name || it.materialName) entry.itemNames.push(it.name || it.materialName);
        entry.taxablePaise += lineSubPaise;
        entry.lineCount += 1;
      }

      const splits = Array.from(splitMap.values());
      allocateStoredTaxAcrossSplits(splits, storedCgst, storedSgst, storedIgst);
      // Also populate per-line item GST proportionally for drilldown view
      allocateStoredTaxAcrossSplits(lineItems, storedCgst, storedSgst, storedIgst);

      const headerTaxablePaise = toPaise(po.subtotal);
      const headerGrandPaise = toPaise(po.grand_total || po.amount);
      const shippingPaise = toPaise(po.shipping);
      const otherPaise = toPaise(po.other_charges);
      const discountPaise = toPaise(po.discount);
      const orderTaxPaise = toPaise(po.order_tax);
      const totalGstPaise = storedCgst + storedSgst + storedIgst + orderTaxPaise;
      const computedGrandFromParts = splits.reduce((s, sp) => s + sp.taxablePaise + sp.totalGstPaise, 0) + shippingPaise + otherPaise - discountPaise;
      const roundOffPaise = headerGrandPaise - computedGrandFromParts;

      // Distribute document total across rate splits so sum of splits === grandTotal when non-zero
      assignDocumentTotalsToSplits(splits, headerGrandPaise);

      vouchers.push({
        id: `PURCHASE_ORDER:${po.id}`,
        sourceType: 'PURCHASE_ORDER',
        sourceId: po.id,
        categoryGroup: 'PURCHASE',
        voucherType: 'Purchase (RM PO)',
        voucherNo: po.referenceNo || po.id.slice(0, 8),
        invoiceNo: po.supplier_invoice_no || po.referenceNo || '',
        date: voucherDate,
        invoiceDate,
        finYear,
        partyId: po.supplierId || 'LOCAL-PURCHASE',
        partyName: po.party_name || 'LOCAL PURCHASE',
        partyGstin,
        partyPhone: po.party_phone || '',
        partyAddress: po.party_address || '',
        placeOfSupply: supplierState ? `${supplierState}` : `${companyStateCode}`,
        isInterState,
        isReverseCharge: false,
        status: po.status || 'APPROVED',
        paymentStatus: po.paymentStatus || 'UNPAID',
        taxablePaise: headerTaxablePaise || splits.reduce((a, b) => a + b.taxablePaise, 0),
        cgstPaise: storedCgst,
        sgstPaise: storedSgst,
        igstPaise: storedIgst,
        totalGstPaise,
        chargesPaise: shippingPaise + otherPaise,
        discountPaise,
        roundOffPaise,
        grandTotalPaise: headerGrandPaise,
        debitPaise: headerGrandPaise, // Nominal Ledger: Purchase A/c + Input GST Dr
        creditPaise: 0,
        drilldownPath: `/purchase-orders/${po.id}`,
        splits,
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading RawMaterialPO:', err.message);
  }

  // --------------------------------------------------------------------------
  // SOURCE B: Asset AP Invoices (asset_ap_invoices) & Asset POs (asset_pos)
  // --------------------------------------------------------------------------
  const billedAssetPoNos = new Set();
  try {
    const apInvoices = await db.$queryRawUnsafe(`
      SELECT * FROM asset_ap_invoices
      WHERE UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')
      ORDER BY posting_date DESC;
    `);
    const apItemsAll = apInvoices.length > 0
      ? await db.$queryRawUnsafe(`SELECT * FROM asset_ap_invoice_items ORDER BY line_no ASC;`)
      : [];
    const apItemsByInv = new Map();
    for (const it of apItemsAll || []) {
      if (!apItemsByInv.has(it.invoice_id)) apItemsByInv.set(it.invoice_id, []);
      apItemsByInv.get(it.invoice_id).push(it);
    }

    for (const inv of apInvoices || []) {
      if (inv.po_no) billedAssetPoNos.add(inv.po_no);
      const voucherDate = formatIsoDate(inv.posting_date || inv.vendor_invoice_date || inv.created_at);
      const invoiceDate = formatIsoDate(inv.vendor_invoice_date) || voucherDate;
      const finYear = getIndianFinYear(voucherDate);
      const isInterState = Boolean(inv.is_inter_state) || toPaise(inv.total_igst) > 0;
      const storedCgst = toPaise(inv.total_cgst);
      const storedSgst = toPaise(inv.total_sgst);
      const storedIgst = toPaise(inv.total_igst);
      const items = apItemsByInv.get(inv.id) || [];

      const splitMap = new Map();
      const lineItems = [];

      for (const it of items) {
        const lineTaxablePaise = toPaise(it.taxable_value);
        const lCgst = toPaise(it.cgst);
        const lSgst = toPaise(it.sgst);
        const lIgst = toPaise(it.igst);
        const bucket = classifyTaxBucket({
          gstApplicable: inv.apply_gst !== false,
          rawRate: it.gst_rate,
          taxPaise: lCgst + lSgst + lIgst,
          hasValidGstinOrInvoice: isValidGstinString(inv.vendor_gstin) || isInvoiceMeaningful(inv.vendor_invoice_no),
          isInterState,
        });
        lineItems.push({
          itemName: it.description || it.item_code,
          itemCode: it.item_code || '',
          hsnSac: String(it.hsn_code || ''),
          quantity: Number(it.quantity || 1),
          uom: it.uom || '',
          unitPrice: Number(it.unit_price || 0),
          discount: Number(it.discount_percent || 0),
          taxableAmount: fromPaise(lineTaxablePaise),
          rateKey: bucket.rateKey,
          rateLabel: bucket.label,
          gstRate: bucket.rate !== null ? bucket.rate : 0,
          classification: bucket.classification,
          classificationReason: bucket.reason,
          cgstPaise: lCgst,
          sgstPaise: lSgst,
          igstPaise: lIgst,
          bucket,
          taxablePaise: lineTaxablePaise,
        });
        addToSplitMap(splitMap, bucket, {
          hsn: String(it.hsn_code || ''),
          itemName: it.description,
          taxablePaise: lineTaxablePaise,
          cgstPaise: lCgst,
          sgstPaise: lSgst,
          igstPaise: lIgst,
        });
      }

      // Include charge GST if any
      addAssetChargeSplits(inv, inv.charge_gst_states, splitMap, lineItems, isInterState, true);

      const splits = Array.from(splitMap.values());
      const headerGrandPaise = toPaise(inv.invoice_total || inv.net_payable);
      const headerTaxablePaise = toPaise(inv.taxable_amount);
      assignDocumentTotalsToSplits(splits, headerGrandPaise);

      vouchers.push({
        id: `ASSET_AP_INVOICE:${inv.id}`,
        sourceType: 'ASSET_AP_INVOICE',
        sourceId: inv.id,
        categoryGroup: 'PURCHASE',
        voucherType: 'Purchase (Asset Invoice)',
        voucherNo: inv.invoice_no,
        invoiceNo: inv.vendor_invoice_no || inv.invoice_no,
        date: voucherDate,
        invoiceDate,
        finYear,
        partyId: inv.vendor_code || inv.vendor_name,
        partyName: inv.vendor_name,
        partyGstin: String(inv.vendor_gstin || '').toUpperCase(),
        partyPhone: '',
        partyAddress: inv.address || '',
        placeOfSupply: inv.place_of_supply || '',
        isInterState,
        isReverseCharge: false,
        status: inv.status || 'Open',
        paymentStatus: (() => {
          const ps = String(inv.payment_status || '').toUpperCase();
          if (ps === 'PAID' || String(inv.status || '').toUpperCase() === 'PAID') return 'PAID';
          if (ps === 'PARTIALLY_PAID' || ps === 'PARTIAL' || Number(inv.paid_amount || 0) > 0) return 'PARTIALLY_PAID';
          return 'UNPAID';
        })(),
        taxablePaise: headerTaxablePaise || splits.reduce((a, b) => a + b.taxablePaise, 0),
        cgstPaise: storedCgst,
        sgstPaise: storedSgst,
        igstPaise: storedIgst,
        totalGstPaise: storedCgst + storedSgst + storedIgst,
        chargesPaise: toPaise(inv.freight) + toPaise(inv.packing_charges) + toPaise(inv.loading_charges) + toPaise(inv.unloading_charges) + toPaise(inv.insurance) + toPaise(inv.other_charges),
        discountPaise: toPaise(inv.discount),
        roundOffPaise: toPaise(inv.round_off),
        grandTotalPaise: headerGrandPaise,
        debitPaise: headerGrandPaise,
        creditPaise: 0,
        drilldownPath: `/asset-management/invoice?id=${inv.id}`,
        splits,
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading AssetAPInvoice:', err.message);
  }

  try {
    const assetPos = await db.$queryRawUnsafe(`
      SELECT * FROM asset_pos
      WHERE UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')
      ORDER BY po_date DESC;
    `);
    const apoItemsAll = assetPos.length > 0
      ? await db.$queryRawUnsafe(`SELECT * FROM asset_po_items ORDER BY line_no ASC;`)
      : [];
    const apoItemsByPo = new Map();
    for (const it of apoItemsAll || []) {
      if (!apoItemsByPo.has(it.po_id)) apoItemsByPo.set(it.po_id, []);
      apoItemsByPo.get(it.po_id).push(it);
    }

    for (const apo of assetPos || []) {
      if (billedAssetPoNos.has(apo.po_no)) continue;
      const voucherDate = formatIsoDate(apo.po_date || apo.created_at);
      const finYear = getIndianFinYear(voucherDate);
      const isInterState = Boolean(apo.is_inter_state) || toPaise(apo.igst) > 0;
      const storedCgst = toPaise(apo.cgst);
      const storedSgst = toPaise(apo.sgst);
      const storedIgst = toPaise(apo.igst);
      const items = apoItemsByPo.get(apo.id) || [];

      const splitMap = new Map();
      const lineItems = [];

      for (const it of items) {
        const lineTaxablePaise = toPaise(it.base_amount);
        const lCgst = toPaise(it.cgst);
        const lSgst = toPaise(it.sgst);
        const lIgst = toPaise(it.igst);
        const bucket = classifyTaxBucket({
          gstApplicable: apo.apply_gst !== false,
          rawRate: it.gst_rate,
          taxPaise: lCgst + lSgst + lIgst,
          hasValidGstinOrInvoice: isValidGstinString(apo.vendor_gstin),
          isInterState,
        });
        lineItems.push({
          itemName: it.description || it.item_code,
          itemCode: it.item_code || '',
          hsnSac: String(it.hsn_code || ''),
          quantity: Number(it.ordered_qty || 1),
          uom: it.uom || '',
          unitPrice: Number(it.unit_price || 0),
          discount: Number(it.discount_percent || 0),
          taxableAmount: fromPaise(lineTaxablePaise),
          rateKey: bucket.rateKey,
          rateLabel: bucket.label,
          gstRate: bucket.rate !== null ? bucket.rate : 0,
          classification: bucket.classification,
          classificationReason: bucket.reason,
          cgstPaise: lCgst,
          sgstPaise: lSgst,
          igstPaise: lIgst,
          bucket,
          taxablePaise: lineTaxablePaise,
        });
        addToSplitMap(splitMap, bucket, {
          hsn: String(it.hsn_code || ''),
          itemName: it.description,
          taxablePaise: lineTaxablePaise,
          cgstPaise: lCgst,
          sgstPaise: lSgst,
          igstPaise: lIgst,
        });
      }

      addAssetChargeSplits(apo, apo.charge_gst_states, splitMap, lineItems, isInterState, apo.apply_gst !== false);

      const splits = Array.from(splitMap.values());
      // Reconcile split sums if stored header tax differs marginally due to header rounding
      const sumSplitTax = splits.reduce((a, b) => a + b.totalGstPaise, 0);
      const headerTotalTax = storedCgst + storedSgst + storedIgst;
      if (headerTotalTax > 0 && Math.abs(sumSplitTax - headerTotalTax) > 0) {
        allocateStoredTaxAcrossSplits(splits, storedCgst, storedSgst, storedIgst);
      }

      const headerGrandPaise = toPaise(apo.grand_total);
      const headerTaxablePaise = splits.reduce((a, b) => a + b.taxablePaise, 0);
      assignDocumentTotalsToSplits(splits, headerGrandPaise);

      vouchers.push({
        id: `ASSET_PO:${apo.id}`,
        sourceType: 'ASSET_PO',
        sourceId: apo.id,
        categoryGroup: 'PURCHASE',
        voucherType: 'Purchase (Asset PO)',
        voucherNo: apo.po_no,
        invoiceNo: apo.supplier_quote_ref || apo.po_no,
        date: voucherDate,
        invoiceDate: voucherDate,
        finYear,
        partyId: apo.vendor_code || apo.vendor_name,
        partyName: apo.vendor_name,
        partyGstin: String(apo.vendor_gstin || '').toUpperCase(),
        partyPhone: '',
        partyAddress: apo.address || '',
        placeOfSupply: apo.place_of_supply || '',
        isInterState,
        isReverseCharge: false,
        status: apo.status || 'Approved',
        paymentStatus: apo.status === 'Closed' ? 'PAID' : 'UNPAID',
        taxablePaise: headerTaxablePaise || toPaise(apo.subtotal),
        cgstPaise: storedCgst,
        sgstPaise: storedSgst,
        igstPaise: storedIgst,
        totalGstPaise: headerTotalTax,
        chargesPaise: toPaise(apo.freight) + toPaise(apo.packing_charges) + toPaise(apo.loading_charges) + toPaise(apo.unloading_charges) + toPaise(apo.insurance) + toPaise(apo.other_charges),
        discountPaise: toPaise(apo.discount),
        roundOffPaise: toPaise(apo.round_off),
        grandTotalPaise: headerGrandPaise,
        debitPaise: headerGrandPaise,
        creditPaise: 0,
        drilldownPath: `/asset-management/orders?id=${apo.id}`,
        splits,
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading AssetPO:', err.message);
  }

  // --------------------------------------------------------------------------
  // SOURCE C: Operating & Supplier Expenses ("Expense")
  // --------------------------------------------------------------------------
  try {
    const expenses = await db.$queryRawUnsafe(`
      SELECT * FROM "Expense"
      ORDER BY date DESC, "createdAt" DESC;
    `);

    for (const exp of expenses || []) {
      const voucherDate = formatIsoDate(exp.date || exp.createdAt);
      const invoiceDate = formatIsoDate(exp.invoiceDate) || voucherDate;
      const finYear = getIndianFinYear(voucherDate);
      const cgstPaise = toPaise(exp.cgstAmount);
      const sgstPaise = toPaise(exp.sgstAmount);
      const igstPaise = toPaise(exp.igstAmount);
      const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
      const isInterState = Boolean(exp.isInterState) || igstPaise > 0;
      const taxablePaise = toPaise(exp.taxableAmount !== null && exp.taxableAmount !== undefined ? exp.taxableAmount : exp.amount);
      const grandTotalPaise = toPaise(exp.totalAmount !== null && exp.totalAmount !== undefined ? exp.totalAmount : exp.amount);
      const partyGstin = String(exp.supplierGstin || '').trim().toUpperCase();
      const hsn = String(exp.hsnSacCode || '').trim();
      const hasValidInv = isInvoiceMeaningful(exp.invoiceNo);
      const rawRate = exp.gstPercentage !== null && exp.gstPercentage !== undefined ? Number(exp.gstPercentage) : null;

      // In Expense, rawRate === 0 with no HSN and 0 tax is GST Unavailable (e.g. cash voucher / non-registered vendor / no GST metadata)
      const hasExplicitZeroTax = rawRate === 0 && totalTaxPaise === 0 && Boolean(hsn) && isValidGstinString(partyGstin);
      const bucket = classifyTaxBucket({
        gstApplicable: totalTaxPaise > 0 || (rawRate !== null && rawRate > 0) || hasExplicitZeroTax,
        rawRate: totalTaxPaise > 0 || (rawRate !== null && rawRate > 0) || hasExplicitZeroTax ? rawRate : null,
        taxPaise: totalTaxPaise,
        hasValidGstinOrInvoice: isValidGstinString(partyGstin) || (hasValidInv && Boolean(hsn)),
        isInterState,
      });

      const lineItems = [{
        itemName: exp.title || exp.category || 'Operating Expense',
        itemCode: exp.category || '',
        hsnSac: hsn,
        quantity: 1,
        uom: 'NOS',
        unitPrice: fromPaise(taxablePaise),
        discount: Number(exp.discountAmount || 0),
        taxableAmount: fromPaise(taxablePaise),
        rateKey: bucket.rateKey,
        rateLabel: bucket.label,
        gstRate: bucket.rate !== null ? bucket.rate : 0,
        classification: bucket.classification,
        classificationReason: bucket.reason,
        cgstPaise,
        sgstPaise,
        igstPaise,
      }];

      const splitMap = new Map();
      addToSplitMap(splitMap, bucket, {
        hsn,
        itemName: exp.title || exp.category,
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
      });

      // Handle ancillary expense charges if GST-enabled
      const expCharges = [
        { label: 'Shipping Charges', amt: exp.shippingAmount, gstApp: exp.shippingGstApplicable, rate: exp.shippingGstRate },
        { label: 'Packing Charges', amt: exp.packingAmount, gstApp: exp.packingGstApplicable, rate: exp.packingGstRate },
        { label: 'Loading Charges', amt: exp.loadingAmount, gstApp: exp.loadingGstApplicable, rate: exp.loadingGstRate },
        { label: exp.otherChargesLabel || 'Other Charges', amt: exp.otherCharges, gstApp: exp.otherChargesGstApplicable, rate: exp.otherChargesGstRate },
      ];
      let chargesPaise = 0;
      for (const ch of expCharges) {
        const chPaise = toPaise(ch.amt);
        if (chPaise <= 0) continue;
        chargesPaise += chPaise;
        if (ch.gstApp && Number(ch.rate || 0) > 0) {
          const r = Number(ch.rate);
          const chBucket = makeRateBucketMeta(`GST_${formatRateSlug(r)}`, r);
          const chTax = Math.round((chPaise * r) / 100);
          const chCgst = isInterState ? 0 : Math.floor(chTax / 2);
          const chSgst = isInterState ? 0 : chTax - chCgst;
          const chIgst = isInterState ? chTax : 0;
          addToSplitMap(splitMap, chBucket, {
            hsn,
            itemName: ch.label,
            taxablePaise: chPaise,
            cgstPaise: chCgst,
            sgstPaise: chSgst,
            igstPaise: chIgst,
          });
          lineItems.push({
            itemName: ch.label,
            itemCode: 'CHARGE',
            hsnSac: hsn,
            quantity: 1,
            uom: 'NOS',
            unitPrice: fromPaise(chPaise),
            discount: 0,
            taxableAmount: fromPaise(chPaise),
            rateKey: chBucket.rateKey,
            rateLabel: chBucket.label,
            gstRate: r,
            classification: chBucket.classification,
            classificationReason: 'GST on expense ancillary charge',
            cgstPaise: chCgst,
            sgstPaise: chSgst,
            igstPaise: chIgst,
          });
        }
      }

      const splits = Array.from(splitMap.values());
      assignDocumentTotalsToSplits(splits, grandTotalPaise);

      vouchers.push({
        id: `EXPENSE:${exp.id}`,
        sourceType: 'EXPENSE',
        sourceId: exp.id,
        categoryGroup: 'PURCHASE',
        voucherType: exp.isSupplierExpense ? 'Purchase (Supplier Expense)' : 'Expense Voucher',
        voucherNo: exp.expenseNumber || `EXP-${exp.id.slice(0, 8)}`,
        invoiceNo: exp.invoiceNo || exp.expenseNumber || '',
        date: voucherDate,
        invoiceDate,
        finYear,
        partyId: exp.supplierId || `EXP-PARTY-${exp.id.slice(0, 8)}`,
        partyName: exp.supplierName || exp.title || exp.category || 'General Expense',
        partyGstin,
        partyPhone: '',
        partyAddress: '',
        placeOfSupply: getStateCodeFromGstin(partyGstin) || companyStateCode,
        isInterState,
        isReverseCharge: false,
        status: exp.paymentStatus || 'PAID',
        paymentStatus: exp.paymentStatus || 'PAID',
        taxablePaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        totalGstPaise: totalTaxPaise,
        chargesPaise,
        discountPaise: toPaise(exp.discountAmount),
        roundOffPaise: toPaise(exp.roundOff),
        grandTotalPaise,
        debitPaise: grandTotalPaise,
        creditPaise: 0,
        drilldownPath: `/finance/expenses?search=${encodeURIComponent(exp.expenseNumber || exp.title || '')}`,
        splits,
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading Expense:', err.message);
  }

  // --------------------------------------------------------------------------
  // SOURCE D: Purchase Returns / Debit Notes ("PurchaseReturn")
  // --------------------------------------------------------------------------
  try {
    const purchaseReturns = await db.$queryRawUnsafe(`
      SELECT pr.*, po."referenceNo" AS po_ref, po.subtotal AS po_sub, po.cgst AS po_cgst, po.sgst AS po_sgst, po.igst AS po_igst,
             po.grand_total AS po_grand, po.items AS po_items, po.supplier_invoice_no,
             COALESCE(s.name, 'Supplier') AS party_name, COALESCE(s.gstin, '') AS party_gstin
      FROM "PurchaseReturn" pr
      LEFT JOIN "RawMaterialPO" po ON po.id = pr."poId"
      LEFT JOIN "Supplier" s ON s.id = po."supplierId"
      WHERE UPPER(COALESCE(pr.status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')
      ORDER BY pr."returnDate" DESC;
    `);

    for (const pr of purchaseReturns || []) {
      const voucherDate = formatIsoDate(pr.returnDate || pr.createdAt);
      const finYear = getIndianFinYear(voucherDate);
      const prItems = Array.isArray(pr.items) ? pr.items : [];
      const splitMap = new Map();
      const lineItems = [];
      let totTaxable = 0;
      let totCgst = 0;
      let totSgst = 0;
      let totIgst = 0;
      const isInterState = toPaise(pr.po_igst) > 0 || (getStateCodeFromGstin(pr.party_gstin) && getStateCodeFromGstin(pr.party_gstin) !== companyStateCode);

      if (prItems.length > 0) {
        for (const it of prItems) {
          const lineSub = toPaise(it.subtotal !== undefined ? it.subtotal : (Number(it.returnQty || it.quantity || 0) * Number(it.unitPrice || 0)));
          const rate = it.gstPercentage ?? it.gstPercent ?? it.gstRate ?? null;
          const bucket = classifyTaxBucket({
            explicitTaxability: it.taxability,
            gstApplicable: it.gstApplicable,
            rawRate: rate,
            taxPaise: rate ? Math.round((lineSub * Number(rate)) / 100) : 0,
            hasValidGstinOrInvoice: isValidGstinString(pr.party_gstin) || isInvoiceMeaningful(pr.debitNoteNumber),
            isInterState,
          });
          const taxP = bucket.rate ? Math.round((lineSub * bucket.rate) / 100) : 0;
          const cP = isInterState ? 0 : Math.floor(taxP / 2);
          const sP = isInterState ? 0 : taxP - cP;
          const iP = isInterState ? taxP : 0;
          totTaxable += lineSub;
          totCgst += cP;
          totSgst += sP;
          totIgst += iP;
          addToSplitMap(splitMap, bucket, {
            hsn: String(it.hsnCode || ''),
            itemName: it.name || 'Returned Material',
            taxablePaise: lineSub,
            cgstPaise: cP,
            sgstPaise: sP,
            igstPaise: iP,
          });
          lineItems.push({
            itemName: it.name || 'Returned Material',
            itemCode: it.rmId || '',
            hsnSac: String(it.hsnCode || ''),
            quantity: Number(it.returnQty || it.quantity || pr.returnQty || 0),
            uom: it.uomLabel || pr.uom || '',
            unitPrice: Number(it.unitPrice || 0),
            discount: 0,
            taxableAmount: fromPaise(lineSub),
            rateKey: bucket.rateKey,
            rateLabel: bucket.label,
            gstRate: bucket.rate !== null ? bucket.rate : 0,
            classification: bucket.classification,
            classificationReason: bucket.reason,
            cgstPaise: cP,
            sgstPaise: sP,
            igstPaise: iP,
          });
        }
      } else {
        const ratio = Number(pr.po_grand) > 0 && Number(pr.returnQty) > 0 ? Math.min(1, Number(pr.returnQty)) : 1;
        const poSubP = toPaise(Number(pr.po_sub || 0));
        totTaxable = poSubP;
        totCgst = toPaise(pr.po_cgst);
        totSgst = toPaise(pr.po_sgst);
        totIgst = toPaise(pr.po_igst);
        const effRate = poSubP > 0 && (totCgst + totSgst + totIgst) > 0
          ? Number((((totCgst + totSgst + totIgst) / poSubP) * 100).toFixed(2))
          : null;
        const bucket = classifyTaxBucket({
          rawRate: effRate,
          taxPaise: totCgst + totSgst + totIgst,
          hasValidGstinOrInvoice: isValidGstinString(pr.party_gstin),
          isInterState,
        });
        addToSplitMap(splitMap, bucket, {
          hsn: '',
          itemName: `Purchase Return (${pr.returnReason || 'Return'})`,
          taxablePaise: totTaxable,
          cgstPaise: totCgst,
          sgstPaise: totSgst,
          igstPaise: totIgst,
        });
        void ratio;
      }

      const splits = Array.from(splitMap.values());
      const grandTotalPaise = totTaxable + totCgst + totSgst + totIgst;
      assignDocumentTotalsToSplits(splits, grandTotalPaise);

      vouchers.push({
        id: `PURCHASE_RETURN:${pr.id}`,
        sourceType: 'PURCHASE_RETURN',
        sourceId: pr.id,
        categoryGroup: 'PURCHASE',
        isReturn: true,
        voucherType: pr.debitNoteNumber ? 'Debit Note' : 'Purchase Return',
        voucherNo: pr.debitNoteNumber || pr.referenceNo,
        invoiceNo: pr.po_ref || pr.supplier_invoice_no || pr.referenceNo,
        date: voucherDate,
        invoiceDate: voucherDate,
        finYear,
        partyId: pr.poId,
        partyName: pr.party_name,
        partyGstin: String(pr.party_gstin || '').toUpperCase(),
        partyPhone: '',
        partyAddress: '',
        placeOfSupply: getStateCodeFromGstin(pr.party_gstin) || companyStateCode,
        isInterState,
        isReverseCharge: false,
        status: pr.status || 'PENDING',
        paymentStatus: pr.status || 'PENDING',
        taxablePaise: -totTaxable,
        cgstPaise: -totCgst,
        sgstPaise: -totSgst,
        igstPaise: -totIgst,
        totalGstPaise: -(totCgst + totSgst + totIgst),
        chargesPaise: 0,
        discountPaise: 0,
        roundOffPaise: 0,
        grandTotalPaise: -grandTotalPaise,
        debitPaise: 0,
        creditPaise: grandTotalPaise, // Reverses Purchase Debit
        drilldownPath: `/purchase-return/list?search=${encodeURIComponent(pr.referenceNo)}`,
        splits: splits.map((sp) => ({
          ...sp,
          taxablePaise: -sp.taxablePaise,
          cgstPaise: -sp.cgstPaise,
          sgstPaise: -sp.sgstPaise,
          igstPaise: -sp.igstPaise,
          totalGstPaise: -sp.totalGstPaise,
          shareTotalPaise: -sp.shareTotalPaise,
        })),
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading PurchaseReturn:', err.message);
  }

  // --------------------------------------------------------------------------
  // SOURCE E: Sales Tax Invoices & POS Bills ONLY (customer_orders)
  // Excludes Quotations, Sales Orders, Sample Orders, Cancelled & Soft-Deleted
  // --------------------------------------------------------------------------
  try {
    const orders = await db.$queryRawUnsafe(`
      SELECT co.*,
             c.name AS cust_master_name, c.gstin AS cust_master_gstin, c.phone AS cust_master_phone, c.address AS cust_master_address
      FROM customer_orders co
      LEFT JOIN "Customer" c ON c.id = co.customer_id
      WHERE co.deleted_at IS NULL
        AND UPPER(COALESCE(co.status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')
        AND co.type IN ('Invoice', 'Tax Invoice', 'POS')
        AND COALESCE(co.order_mode, '') <> 'SAMPLE'
        AND COALESCE(co.is_sample, false) = false
      ORDER BY co.created_at DESC;
    `);

    const orderItemsAll = orders.length > 0
      ? await db.$queryRawUnsafe(`SELECT * FROM customer_order_items ORDER BY order_id, id;`)
      : [];
    const itemsByOrder = new Map();
    for (const it of orderItemsAll || []) {
      if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
      itemsByOrder.get(it.order_id).push(it);
    }

    for (const co of orders || []) {
      const normalizedCoType = String(co.type || '').trim().toUpperCase();
      const isInvoice = normalizedCoType === 'INVOICE' || normalizedCoType === 'TAX INVOICE' || normalizedCoType === 'POS';
      if (!isInvoice) {
        if (!includeSalesOrders) continue;
        if (String(co.status || '').toUpperCase() === 'INVOICED') continue;
      }
      if (co.deleted_at || co.is_sample || String(co.order_mode || '').toUpperCase() === 'SAMPLE') continue;

      const voucherDate = formatIsoDate(co.created_at);
      const finYear = getIndianFinYear(voucherDate);
      const partyGstin = String(co.tax_reg_no || co.cust_master_gstin || '').trim().toUpperCase();
      const buyerState = co.buyer_state_code || getStateCodeFromGstin(partyGstin) || co.place_of_supply || companyStateCode;
      const storedCgst = toPaise(co.cgst);
      const storedSgst = toPaise(co.sgst);
      const storedIgst = toPaise(co.igst);
      const isInterState = storedIgst > 0
        || String(co.tax_type || '').toUpperCase().includes('INTER')
        || (buyerState && companyStateCode && buyerState !== companyStateCode);

      const items = itemsByOrder.get(co.id) || [];
      const splitMap = new Map();
      const lineItems = [];
      const orderDiscountPaise = toPaise(co.discount_value || co.invoice_discount);

      for (const it of items) {
        const subPaise = toPaise(it.subtotal);
        const isZeroFreePacking = Boolean(it.is_packing_charge) && subPaise === 0;
        const hsn = String(it.hsn_code || '').trim();
        const rateNum = it.gst_rate !== null && it.gst_rate !== undefined ? Number(it.gst_rate) : null;
        const taxApprox = rateNum && rateNum > 0 ? Math.round((subPaise * rateNum) / 100) : 0;

        const bucket = classifyTaxBucket({
          gstApplicable: co.collect_tax === false ? false : (rateNum !== null ? true : undefined),
          rawRate: rateNum,
          taxPaise: taxApprox,
          hasValidGstinOrInvoice: isValidGstinString(partyGstin) || Boolean(hsn) || isInvoice,
          isInterState,
        });

        lineItems.push({
          itemName: it.product_name || 'Product',
          itemCode: it.product_id || it.raw_material_id || '',
          hsnSac: hsn,
          quantity: Number(it.quantity || 0),
          uom: it.uom_name || '',
          unitPrice: Number(it.unit_price || 0),
          discount: Number(it.discount || 0),
          taxableAmount: fromPaise(subPaise),
          rateKey: bucket.rateKey,
          rateLabel: bucket.label,
          gstRate: bucket.rate !== null ? bucket.rate : 0,
          classification: bucket.classification,
          classificationReason: bucket.reason,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          bucket,
          taxablePaise: subPaise,
        });

        if (isZeroFreePacking && items.some((x) => !x.is_packing_charge)) {
          continue; // Don't create spurious ₹0.00 packing rate row when real invoice products exist
        }

        addToSplitMap(splitMap, bucket, {
          hsn,
          itemName: it.product_name,
          taxablePaise: subPaise,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
        });
      }

      // Apply invoice-level discount proportionally across item splits before adding ancillary charges
      if (orderDiscountPaise > 0) {
        const preDiscTotal = Array.from(splitMap.values()).reduce((s, sp) => s + sp.taxablePaise, 0);
        if (preDiscTotal > 0) {
          let discRem = Math.min(orderDiscountPaise, preDiscTotal);
          const arr = Array.from(splitMap.values());
          arr.forEach((sp, idx) => {
            if (idx === arr.length - 1) {
              sp.taxablePaise = Math.max(0, sp.taxablePaise - discRem);
            } else {
              const dShare = Math.round((orderDiscountPaise * sp.taxablePaise) / preDiscTotal);
              sp.taxablePaise = Math.max(0, sp.taxablePaise - dShare);
              discRem -= dShare;
            }
          });
        }
      }

      // Ancillary charges (Freight, Extra Packing, Loading, Insurance, Other) via internal_note tax codes
      const ancCodes = getOrderAncillaryTaxCodes({ internalNote: co.internal_note });
      const packingLinesSumPaise = items.filter((it) => it.is_packing_charge).reduce((s, it) => s + toPaise(it.subtotal), 0);
      const extraPackingPaise = Math.max(0, toPaise(co.packing_charges) - packingLinesSumPaise);
      const chargeDefs = [
        { label: 'Freight Charges', amtPaise: toPaise(co.freight), gstFlag: co.freight_gst !== false, code: ancCodes.freightTaxCode, fallbackRate: co.freight_gst ? 18 : 0 },
        { label: 'Packing Charges', amtPaise: extraPackingPaise, gstFlag: co.packing_gst !== false, code: ancCodes.packingTaxCode, fallbackRate: co.packing_gst ? 18 : 0 },
        { label: 'Loading Charges', amtPaise: toPaise(co.loading_charges), gstFlag: co.loading_gst !== false, code: ancCodes.loadingTaxCode, fallbackRate: co.loading_gst ? 18 : 0 },
        { label: 'Insurance', amtPaise: toPaise(co.insurance), gstFlag: Boolean(co.insurance_gst), code: ancCodes.insuranceTaxCode, fallbackRate: co.insurance_gst ? 18 : 0 },
        { label: 'Other Charges', amtPaise: toPaise(co.other_charges), gstFlag: co.other_gst !== false, code: ancCodes.otherTaxCode, fallbackRate: co.other_gst ? 18 : 0 },
      ];
      let chargesPaise = 0;
      for (const ch of chargeDefs) {
        if (ch.amtPaise <= 0) continue;
        chargesPaise += ch.amtPaise;
        const cRate = ch.gstFlag ? getTaxRateFromCode(ch.code, ch.fallbackRate) : 0;
        const explicitTaxability = String(ch.code || '').toUpperCase() === 'EXEMPT' ? 'EXEMPT' : null;
        const cBucket = classifyTaxBucket({
          explicitTaxability,
          gstApplicable: ch.gstFlag && cRate > 0,
          rawRate: cRate,
          taxPaise: cRate > 0 ? Math.round((ch.amtPaise * cRate) / 100) : 0,
          hasValidGstinOrInvoice: true,
          isInterState,
        });
        addToSplitMap(splitMap, cBucket, {
          hsn: '9965',
          itemName: ch.label,
          taxablePaise: ch.amtPaise,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
        });
        lineItems.push({
          itemName: ch.label,
          itemCode: 'ANCILLARY',
          hsnSac: '9965',
          quantity: 1,
          uom: 'JOB',
          unitPrice: fromPaise(ch.amtPaise),
          discount: 0,
          taxableAmount: fromPaise(ch.amtPaise),
          rateKey: cBucket.rateKey,
          rateLabel: cBucket.label,
          gstRate: cBucket.rate !== null ? cBucket.rate : 0,
          classification: cBucket.classification,
          classificationReason: 'Ancillary service charge on sales document',
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          bucket: cBucket,
          taxablePaise: ch.amtPaise,
        });
      }

      const splits = Array.from(splitMap.values());
      allocateStoredTaxAcrossSplits(splits, storedCgst, storedSgst, storedIgst);
      allocateStoredTaxAcrossSplits(lineItems, storedCgst, storedSgst, storedIgst);

      const headerGrandPaise = toPaise(co.grand_total);
      const totalTaxablePaise = splits.reduce((a, b) => a + b.taxablePaise, 0);
      assignDocumentTotalsToSplits(splits, headerGrandPaise);

      const docNo = co.doc_no || co.reference_no;
      vouchers.push({
        id: `${isInvoice ? 'SALES_INVOICE' : 'SALES_ORDER'}:${co.id}`,
        sourceType: isInvoice ? 'SALES_INVOICE' : 'SALES_ORDER',
        sourceId: co.id,
        categoryGroup: 'SALES',
        voucherType: co.type === 'POS' ? 'Sales (POS Bill)' : (isInvoice ? 'Sales (Tax Invoice)' : 'Sales Order'),
        voucherNo: docNo,
        invoiceNo: docNo,
        date: voucherDate,
        invoiceDate: voucherDate,
        finYear,
        partyId: co.customer_id,
        partyName: co.customer_name || co.cust_master_name || 'Customer',
        partyGstin,
        partyPhone: co.customer_phone || co.cust_master_phone || '',
        partyAddress: co.bill_to_address || co.delivery_address || co.cust_master_address || '',
        placeOfSupply: co.place_of_supply || buyerState || companyStateCode,
        isInterState,
        isReverseCharge: false,
        status: co.status || 'Delivered',
        paymentStatus: co.payment_status || 'UNPAID',
        taxablePaise: totalTaxablePaise || toPaise(co.total_subtotal),
        cgstPaise: storedCgst,
        sgstPaise: storedSgst,
        igstPaise: storedIgst,
        totalGstPaise: storedCgst + storedSgst + storedIgst,
        chargesPaise,
        discountPaise: orderDiscountPaise,
        roundOffPaise: toPaise(co.round_off),
        grandTotalPaise: headerGrandPaise,
        debitPaise: 0,
        creditPaise: headerGrandPaise, // Nominal Ledger: Sales A/c + Output GST Cr
        drilldownPath: `/sales/list?id=${encodeURIComponent(co.id)}&search=${encodeURIComponent(docNo || '')}`,
        splits,
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading CustomerOrder:', err.message);
  }

  // --------------------------------------------------------------------------
  // SOURCE F: Sales Returns / Credit Notes (sales_returns)
  // --------------------------------------------------------------------------
  try {
    const salesReturns = await db.$queryRawUnsafe(`
      SELECT sr.*, co.doc_no AS inv_doc_no, co.reference_no AS inv_ref, co.tax_type, co.tax_reg_no,
             co.buyer_state_code, co.seller_state_code, COALESCE(co.customer_name, c.name, 'Customer') AS party_name,
             COALESCE(co.tax_reg_no, c.gstin, '') AS party_gstin, co.customer_id
      FROM sales_returns sr
      JOIN customer_orders co ON co.id = sr.invoice_id
      LEFT JOIN "Customer" c ON c.id = co.customer_id
      WHERE UPPER(COALESCE(sr.status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')
      ORDER BY sr.created_at DESC;
    `);
    const srItemsAll = salesReturns.length > 0
      ? await db.$queryRawUnsafe(`
          SELECT sri.*, p.name AS prod_name, p.code AS prod_code,
                 coi.gst_rate, coi.hsn_code, coi.uom_name
          FROM sales_return_items sri
          JOIN sales_returns sr ON sr.id = sri.return_id
          LEFT JOIN products p ON p.id = sri.product_id
          LEFT JOIN customer_order_items coi ON coi.order_id = sr.invoice_id AND coi.product_id = sri.product_id
        `)
      : [];
    const srItemsById = new Map();
    for (const it of srItemsAll || []) {
      if (!srItemsById.has(it.return_id)) srItemsById.set(it.return_id, []);
      srItemsById.get(it.return_id).push(it);
    }

    for (const sr of salesReturns || []) {
      const voucherDate = formatIsoDate(sr.created_at);
      const finYear = getIndianFinYear(voucherDate);
      const isInterState = String(sr.tax_type || '').toUpperCase().includes('INTER')
        || (sr.buyer_state_code && sr.seller_state_code && sr.buyer_state_code !== sr.seller_state_code);
      const items = srItemsById.get(sr.id) || [];
      const splitMap = new Map();
      const lineItems = [];
      let totTaxable = 0;
      let totCgst = 0;
      let totSgst = 0;
      let totIgst = 0;

      for (const it of items) {
        const grossP = toPaise(Number(it.quantity || 0) * Number(it.unit_price || 0));
        const refundP = toPaise(it.refund_amount || 0);
        const rate = it.gst_rate !== null && it.gst_rate !== undefined ? Number(it.gst_rate) : 0;
        const taxableP = grossP > 0 ? grossP : (rate > 0 ? Math.round((refundP * 100) / (100 + rate)) : refundP);
        const taxP = rate > 0 ? Math.round((taxableP * rate) / 100) : 0;
        const cP = isInterState ? 0 : Math.floor(taxP / 2);
        const sP = isInterState ? 0 : taxP - cP;
        const iP = isInterState ? taxP : 0;
        const bucket = classifyTaxBucket({
          gstApplicable: rate > 0,
          rawRate: rate,
          taxPaise: taxP,
          hasValidGstinOrInvoice: true,
          isInterState,
        });
        totTaxable += taxableP;
        totCgst += cP;
        totSgst += sP;
        totIgst += iP;
        addToSplitMap(splitMap, bucket, {
          hsn: String(it.hsn_code || '21050000'),
          itemName: it.prod_name || 'Returned Product',
          taxablePaise: taxableP,
          cgstPaise: cP,
          sgstPaise: sP,
          igstPaise: iP,
        });
        lineItems.push({
          itemName: it.prod_name || 'Returned Product',
          itemCode: it.prod_code || '',
          hsnSac: String(it.hsn_code || '21050000'),
          quantity: Number(it.quantity || 0),
          uom: it.uom_name || '',
          unitPrice: Number(it.unit_price || 0),
          discount: 0,
          taxableAmount: fromPaise(taxableP),
          rateKey: bucket.rateKey,
          rateLabel: bucket.label,
          gstRate: bucket.rate !== null ? bucket.rate : 0,
          classification: bucket.classification,
          classificationReason: bucket.reason,
          cgstPaise: cP,
          sgstPaise: sP,
          igstPaise: iP,
        });
      }

      const splits = Array.from(splitMap.values());
      const grandTotalPaise = toPaise(sr.refund_amount) || (totTaxable + totCgst + totSgst + totIgst);
      assignDocumentTotalsToSplits(splits, grandTotalPaise);

      vouchers.push({
        id: `SALES_RETURN:${sr.id}`,
        sourceType: 'SALES_RETURN',
        sourceId: sr.id,
        categoryGroup: 'SALES',
        isReturn: true,
        voucherType: String(sr.refund_method || '').toLowerCase().includes('credit') ? 'Credit Note' : 'Sales Return',
        voucherNo: sr.return_no,
        invoiceNo: sr.inv_doc_no || sr.inv_ref || sr.return_no,
        date: voucherDate,
        invoiceDate: voucherDate,
        finYear,
        partyId: sr.customer_id,
        partyName: sr.party_name,
        partyGstin: String(sr.party_gstin || '').toUpperCase(),
        partyPhone: '',
        partyAddress: '',
        placeOfSupply: sr.buyer_state_code || companyStateCode,
        isInterState,
        isReverseCharge: false,
        status: sr.status || 'Completed',
        paymentStatus: sr.refund_method || 'Refunded',
        taxablePaise: -totTaxable,
        cgstPaise: -totCgst,
        sgstPaise: -totSgst,
        igstPaise: -totIgst,
        totalGstPaise: -(totCgst + totSgst + totIgst),
        chargesPaise: 0,
        discountPaise: 0,
        roundOffPaise: 0,
        grandTotalPaise: -grandTotalPaise,
        debitPaise: grandTotalPaise, // Reverses Sales Credit
        creditPaise: 0,
        drilldownPath: `/sales/return?search=${encodeURIComponent(sr.return_no)}`,
        splits: splits.map((sp) => ({
          ...sp,
          taxablePaise: -sp.taxablePaise,
          cgstPaise: -sp.cgstPaise,
          sgstPaise: -sp.sgstPaise,
          igstPaise: -sp.igstPaise,
          totalGstPaise: -sp.totalGstPaise,
          shareTotalPaise: -sp.shareTotalPaise,
        })),
        lineItems: lineItems.map(formatDrilldownLineItem),
      });
    }
  } catch (err) {
    console.error('[gstLedger] Error loading SalesReturn:', err.message);
  }

  return { vouchers, companyStateCode };
}

function addToSplitMap(splitMap, bucket, { hsn, itemName, taxablePaise, cgstPaise, sgstPaise, igstPaise }) {
  if (!splitMap.has(bucket.rateKey)) {
    splitMap.set(bucket.rateKey, {
      bucket,
      hsnSet: new Set(),
      itemNames: [],
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalGstPaise: 0,
      shareTotalPaise: 0,
      lineCount: 0,
    });
  }
  const entry = splitMap.get(bucket.rateKey);
  if (hsn) entry.hsnSet.add(hsn);
  if (itemName) entry.itemNames.push(itemName);
  entry.taxablePaise += taxablePaise;
  entry.cgstPaise += cgstPaise;
  entry.sgstPaise += sgstPaise;
  entry.igstPaise += igstPaise;
  entry.totalGstPaise += cgstPaise + sgstPaise + igstPaise;
  entry.lineCount += 1;
}

function addAssetChargeSplits(doc, chargeStates, splitMap, lineItems, isInterState, applyGst) {
  if (!chargeStates || typeof chargeStates !== 'object') return;
  const defs = [
    { key: 'freight', label: 'Freight Charges', val: doc.freight },
    { key: 'packingCharges', label: 'Packing Charges', val: doc.packing_charges },
    { key: 'loadingCharges', label: 'Loading Charges', val: doc.loading_charges },
    { key: 'unloadingCharges', label: 'Unloading Charges', val: doc.unloading_charges },
    { key: 'insurance', label: 'Insurance Charges', val: doc.insurance },
    { key: 'otherCharges', label: 'Other Charges', val: doc.other_charges },
  ];
  for (const d of defs) {
    const amtPaise = toPaise(d.val);
    const st = chargeStates[d.key];
    if (amtPaise <= 0 || !st || !st.applied || !applyGst) continue;
    const rate = Number(st.rate || 18);
    const bucket = makeRateBucketMeta(`GST_${formatRateSlug(rate)}`, rate);
    const taxP = Math.round((amtPaise * rate) / 100);
    const cP = isInterState ? 0 : Math.floor(taxP / 2);
    const sP = isInterState ? 0 : taxP - cP;
    const iP = isInterState ? taxP : 0;
    addToSplitMap(splitMap, bucket, {
      hsn: '9965',
      itemName: d.label,
      taxablePaise: amtPaise,
      cgstPaise: cP,
      sgstPaise: sP,
      igstPaise: iP,
    });
    lineItems.push({
      itemName: d.label,
      itemCode: 'CHARGE',
      hsnSac: '9965',
      quantity: 1,
      uom: 'JOB',
      unitPrice: fromPaise(amtPaise),
      discount: 0,
      taxableAmount: fromPaise(amtPaise),
      rateKey: bucket.rateKey,
      rateLabel: bucket.label,
      gstRate: rate,
      classification: bucket.classification,
      classificationReason: 'GST on Asset PO ancillary charge',
      cgstPaise: cP,
      sgstPaise: sP,
      igstPaise: iP,
    });
  }
}

function assignDocumentTotalsToSplits(splits, headerGrandPaise) {
  if (!splits.length) return;
  const rawSums = splits.map((s) => s.taxablePaise + s.totalGstPaise);
  const sumAll = rawSums.reduce((a, b) => a + b, 0);
  if (splits.length === 1) {
    splits[0].shareTotalPaise = headerGrandPaise;
    return;
  }
  if (sumAll <= 0 || headerGrandPaise <= 0) {
    splits.forEach((s, idx) => {
      s.shareTotalPaise = rawSums[idx];
    });
    return;
  }
  let rem = headerGrandPaise;
  splits.forEach((s, idx) => {
    if (idx === splits.length - 1) {
      s.shareTotalPaise = rem;
    } else {
      const share = Math.round((headerGrandPaise * rawSums[idx]) / sumAll);
      s.shareTotalPaise = share;
      rem -= share;
    }
  });
}

function formatDrilldownLineItem(it) {
  const cgstPaise = Math.round(Number(it.cgstPaise || 0));
  const sgstPaise = Math.round(Number(it.sgstPaise || 0));
  const igstPaise = Math.round(Number(it.igstPaise || 0));
  const taxablePaise = toPaise(it.taxableAmount);
  const totalGstPaise = cgstPaise + sgstPaise + igstPaise;
  return {
    itemName: it.itemName,
    itemCode: it.itemCode || '',
    hsnSac: it.hsnSac || '-',
    quantity: it.quantity,
    uom: it.uom || '',
    unitPrice: it.unitPrice,
    discount: it.discount || 0,
    taxableAmount: fromPaise(taxablePaise),
    rateKey: it.rateKey,
    rateLabel: it.rateLabel,
    gstRate: it.gstRate,
    classification: it.classification,
    classificationReason: it.classificationReason || '',
    cgstAmount: fromPaise(cgstPaise),
    sgstAmount: fromPaise(sgstPaise),
    igstAmount: fromPaise(igstPaise),
    totalGst: fromPaise(totalGstPaise),
    lineTotal: fromPaise(taxablePaise + totalGstPaise),
  };
}

// ============================================================================
// PUBLIC SERVICE METHODS (SUMMARY, RATES, TRANSACTIONS, DRILLDOWN, EXPORT)
// ============================================================================

async function getGstLedgerSummary(query = {}, db = prisma) {
  const { vouchers } = await loadUnifiedGstVouchers(db, { salesScope: 'INVOICES_ONLY' });
  const dateWindow = resolveDateFilterWindow(query);

  // Dynamically build available financial years from all vouchers + standard FYs
  const fySet = new Set(['2024-25', '2025-26', '2026-27']);
  for (const v of vouchers) {
    if (v.finYear) fySet.add(v.finYear);
  }
  const availableFinYears = Array.from(fySet).sort((a, b) => b.localeCompare(a));

  const filtered = vouchers.filter((v) => matchesDateWindow(v.date, dateWindow));

  const bucketMap = new Map();
  let totalPurchaseAmountPaise = 0;
  let totalSalesAmountPaise = 0;
  let totalPurchaseTaxablePaise = 0;
  let totalSalesTaxablePaise = 0;
  let totalPurchaseCgstPaise = 0;
  let totalPurchaseSgstPaise = 0;
  let totalPurchaseIgstPaise = 0;
  let totalSalesCgstPaise = 0;
  let totalSalesSgstPaise = 0;
  let totalSalesIgstPaise = 0;
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;
  let invoicesOnlySalesPaise = 0;
  let openOrdersSalesPaise = 0;
  let multiRateVouchersCount = 0;
  let purchaseVoucherCount = 0;
  let salesVoucherCount = 0;

  for (const v of filtered) {
    if (v.splits.length > 1) multiRateVouchersCount += 1;
    totalDebitPaise += v.debitPaise;
    totalCreditPaise += v.creditPaise;

    if (v.categoryGroup === 'PURCHASE') {
      purchaseVoucherCount += 1;
      totalPurchaseAmountPaise += v.grandTotalPaise;
      totalPurchaseTaxablePaise += v.taxablePaise;
      totalPurchaseCgstPaise += v.cgstPaise;
      totalPurchaseSgstPaise += v.sgstPaise;
      totalPurchaseIgstPaise += v.igstPaise;
    } else {
      salesVoucherCount += 1;
      totalSalesAmountPaise += v.grandTotalPaise;
      totalSalesTaxablePaise += v.taxablePaise;
      totalSalesCgstPaise += v.cgstPaise;
      totalSalesSgstPaise += v.sgstPaise;
      totalSalesIgstPaise += v.igstPaise;
      if (v.sourceType === 'SALES_INVOICE') invoicesOnlySalesPaise += v.grandTotalPaise;
      else if (v.sourceType === 'SALES_ORDER') openOrdersSalesPaise += v.grandTotalPaise;
    }

    for (const sp of v.splits) {
      const bMeta = sp.bucket;
      if (!bucketMap.has(bMeta.rateKey)) {
        bucketMap.set(bMeta.rateKey, {
          rateKey: bMeta.rateKey,
          rate: bMeta.rate,
          label: bMeta.label,
          shortLabel: bMeta.shortLabel,
          classification: bMeta.classification,
          cgstRate: bMeta.cgstRate,
          sgstRate: bMeta.sgstRate,
          igstRate: bMeta.igstRate,
          sortOrder: bMeta.sortOrder,
          purchaseVoucherIds: new Set(),
          salesVoucherIds: new Set(),
          intrastateVoucherIds: new Set(),
          interstateVoucherIds: new Set(),
          purchaseTaxablePaise: 0,
          salesTaxablePaise: 0,
          purchaseCgstPaise: 0,
          purchaseSgstPaise: 0,
          purchaseIgstPaise: 0,
          salesCgstPaise: 0,
          salesSgstPaise: 0,
          salesIgstPaise: 0,
          purchaseTotalPaise: 0,
          salesTotalPaise: 0,
          debitPaise: 0,
          creditPaise: 0,
        });
      }
      const agg = bucketMap.get(bMeta.rateKey);
      if (v.isInterState) agg.interstateVoucherIds.add(v.id);
      else agg.intrastateVoucherIds.add(v.id);

      if (v.categoryGroup === 'PURCHASE') {
        agg.purchaseVoucherIds.add(v.id);
        agg.purchaseTaxablePaise += sp.taxablePaise;
        agg.purchaseCgstPaise += sp.cgstPaise;
        agg.purchaseSgstPaise += sp.sgstPaise;
        agg.purchaseIgstPaise += sp.igstPaise;
        agg.purchaseTotalPaise += sp.shareTotalPaise;
        if (v.isReturn) agg.creditPaise += Math.abs(sp.shareTotalPaise);
        else agg.debitPaise += sp.shareTotalPaise;
      } else {
        agg.salesVoucherIds.add(v.id);
        agg.salesTaxablePaise += sp.taxablePaise;
        agg.salesCgstPaise += sp.cgstPaise;
        agg.salesSgstPaise += sp.sgstPaise;
        agg.salesIgstPaise += sp.igstPaise;
        agg.salesTotalPaise += sp.shareTotalPaise;
        if (v.isReturn) agg.debitPaise += Math.abs(sp.shareTotalPaise);
        else agg.creditPaise += sp.shareTotalPaise;
      }
    }
  }

  const classifications = Array.from(bucketMap.values())
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((agg) => {
      const purchaseGstPaise = agg.purchaseCgstPaise + agg.purchaseSgstPaise + agg.purchaseIgstPaise;
      const salesGstPaise = agg.salesCgstPaise + agg.salesSgstPaise + agg.salesIgstPaise;
      const pCount = agg.purchaseVoucherIds.size;
      const sCount = agg.salesVoucherIds.size;
      return {
        rateKey: agg.rateKey,
        rate: agg.rate,
        label: agg.label,
        shortLabel: agg.shortLabel,
        classification: agg.classification,
        cgstRate: agg.cgstRate,
        sgstRate: agg.sgstRate,
        igstRate: agg.igstRate,
        purchaseCount: pCount,
        salesCount: sCount,
        totalTransactions: pCount + sCount,
        intrastateCount: agg.intrastateVoucherIds.size,
        interstateCount: agg.interstateVoucherIds.size,
        purchaseTaxableAmount: fromPaise(agg.purchaseTaxablePaise),
        salesTaxableAmount: fromPaise(agg.salesTaxablePaise),
        totalTaxableAmount: fromPaise(agg.purchaseTaxablePaise + agg.salesTaxablePaise),
        purchaseCgstAmount: fromPaise(agg.purchaseCgstPaise),
        purchaseSgstAmount: fromPaise(agg.purchaseSgstPaise),
        purchaseIgstAmount: fromPaise(agg.purchaseIgstPaise),
        purchaseGstAmount: fromPaise(purchaseGstPaise),
        salesCgstAmount: fromPaise(agg.salesCgstPaise),
        salesSgstAmount: fromPaise(agg.salesSgstPaise),
        salesIgstAmount: fromPaise(agg.salesIgstPaise),
        salesGstAmount: fromPaise(salesGstPaise),
        totalCgstAmount: fromPaise(agg.purchaseCgstPaise + agg.salesCgstPaise),
        totalSgstAmount: fromPaise(agg.purchaseSgstPaise + agg.salesSgstPaise),
        totalIgstAmount: fromPaise(agg.purchaseIgstPaise + agg.salesIgstPaise),
        totalTaxAmount: fromPaise(purchaseGstPaise + salesGstPaise),
        purchaseTotalAmount: fromPaise(agg.purchaseTotalPaise),
        salesTotalAmount: fromPaise(agg.salesTotalPaise),
        debitAmount: fromPaise(agg.debitPaise),
        creditAmount: fromPaise(agg.creditPaise),
      };
    });

  const totalPurchaseGstPaise = totalPurchaseCgstPaise + totalPurchaseSgstPaise + totalPurchaseIgstPaise;
  const totalSalesGstPaise = totalSalesCgstPaise + totalSalesSgstPaise + totalSalesIgstPaise;
  const netGstLiabilityPaise = totalSalesGstPaise - totalPurchaseGstPaise;

  // Separate Virtual Tax Ledger Breakdown (CGST, SGST, IGST) so consolidated rate table is never double-counted
  const taxLedgerSummary = [
    {
      component: 'CGST',
      label: 'Central GST (CGST)',
      inputItc: fromPaise(totalPurchaseCgstPaise),
      outputTax: fromPaise(totalSalesCgstPaise),
      netPayable: fromPaise(Math.max(0, totalSalesCgstPaise - totalPurchaseCgstPaise)),
      itcCarryForward: fromPaise(Math.max(0, totalPurchaseCgstPaise - totalSalesCgstPaise)),
    },
    {
      component: 'SGST',
      label: 'State GST (SGST)',
      inputItc: fromPaise(totalPurchaseSgstPaise),
      outputTax: fromPaise(totalSalesSgstPaise),
      netPayable: fromPaise(Math.max(0, totalSalesSgstPaise - totalPurchaseSgstPaise)),
      itcCarryForward: fromPaise(Math.max(0, totalPurchaseSgstPaise - totalSalesSgstPaise)),
    },
    {
      component: 'IGST',
      label: 'Integrated GST (IGST)',
      inputItc: fromPaise(totalPurchaseIgstPaise),
      outputTax: fromPaise(totalSalesIgstPaise),
      netPayable: fromPaise(Math.max(0, totalSalesIgstPaise - totalPurchaseIgstPaise)),
      itcCarryForward: fromPaise(Math.max(0, totalPurchaseIgstPaise - totalSalesIgstPaise)),
    },
  ];

  return {
    filtersApplied: {
      ...dateWindow,
      salesScope: 'INVOICES_ONLY',
    },
    availableFinYears,
    summary: {
      totalPurchaseAmount: fromPaise(totalPurchaseAmountPaise),
      totalSalesAmount: fromPaise(totalSalesAmountPaise),
      totalPurchaseTaxable: fromPaise(totalPurchaseTaxablePaise),
      totalSalesTaxable: fromPaise(totalSalesTaxablePaise),
      totalTaxableAmount: fromPaise(totalPurchaseTaxablePaise + totalSalesTaxablePaise),
      totalPurchaseGst: fromPaise(totalPurchaseGstPaise),
      totalSalesGst: fromPaise(totalSalesGstPaise),
      totalGstAmount: fromPaise(totalPurchaseGstPaise + totalSalesGstPaise),
      totalTransactions: purchaseVoucherCount + salesVoucherCount,
      purchaseTransactions: purchaseVoucherCount,
      salesTransactions: salesVoucherCount,
      totalDebit: fromPaise(totalDebitPaise),
      totalCredit: fromPaise(totalCreditPaise),
      netDifference: fromPaise(totalCreditPaise - totalDebitPaise),
      netGstPayable: fromPaise(Math.max(0, netGstLiabilityPaise)),
      itcCreditBalance: fromPaise(Math.max(0, -netGstLiabilityPaise)),
      invoicesOnlySalesAmount: fromPaise(invoicesOnlySalesPaise),
      openOrdersSalesAmount: fromPaise(openOrdersSalesPaise),
      multiRateVouchersCount,
    },
    classifications,
    taxLedgerSummary,
  };
}

async function getGstLedgerRates(query = {}, db = prisma) {
  const res = await getGstLedgerSummary(query, db);
  return {
    availableFinYears: res.availableFinYears,
    rates: res.classifications.map((c) => ({
      rateKey: c.rateKey,
      rate: c.rate,
      label: c.label,
      shortLabel: c.shortLabel,
      classification: c.classification,
      cgstRate: c.cgstRate,
      sgstRate: c.sgstRate,
      igstRate: c.igstRate,
      totalTransactions: c.totalTransactions,
      totalTaxAmount: c.totalTaxAmount,
    })),
  };
}

async function getGstLedgerTransactions(query = {}, db = prisma) {
  const { vouchers } = await loadUnifiedGstVouchers(db, { salesScope: 'INVOICES_ONLY' });
  const dateWindow = resolveDateFilterWindow(query);
  const rateKey = normalizeGstRateFilter(query.gstRate);
  const tabType = String(query.type || 'ALL').toUpperCase(); // ALL | PURCHASE | SALES | RETURN
  const taxComponent = String(query.taxComponent || 'ALL').toUpperCase(); // ALL | INTRA | INTER | CGST_SGST | IGST
  const voucherTypeFilter = String(query.voucherType || 'ALL').trim();
  const search = String(query.search || '').trim();
  const sortBy = String(query.sortBy || 'date');
  const sortDir = String(query.sortDir || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = query.exportAll === 'true'
    ? 5000
    : Math.min(200, Math.max(1, parseInt(query.limit, 10) || 25));

  // Build voucher rows matching the selected GST rate & date range BEFORE tab/search filters (for accurate tab counts)
  const dateAndRateMatched = [];

  for (const v of vouchers) {
    if (!matchesDateWindow(v.date, dateWindow)) continue;

    let matchingSplits = v.splits;
    if (rateKey !== 'ALL') {
      matchingSplits = v.splits.filter((sp) => sp.bucket.rateKey === rateKey);
      if (matchingSplits.length === 0) continue;
    }

    if (taxComponent === 'INTRA' || taxComponent === 'CGST_SGST' || taxComponent === 'CGST' || taxComponent === 'SGST') {
      if (v.isInterState) continue;
    } else if (taxComponent === 'INTER' || taxComponent === 'IGST') {
      if (!v.isInterState) continue;
    }

    // Aggregate only the matched splits so one invoice is NEVER duplicated as two rows in this table!
    const matchedTaxableP = matchingSplits.reduce((a, b) => a + b.taxablePaise, 0);
    const matchedCgstP = matchingSplits.reduce((a, b) => a + b.cgstPaise, 0);
    const matchedSgstP = matchingSplits.reduce((a, b) => a + b.sgstPaise, 0);
    const matchedIgstP = matchingSplits.reduce((a, b) => a + b.igstPaise, 0);
    const matchedTotalGstP = matchingSplits.reduce((a, b) => a + b.totalGstPaise, 0);
    const matchedTotalP = matchingSplits.reduce((a, b) => a + b.shareTotalPaise, 0);

    const hsnList = Array.from(new Set(matchingSplits.flatMap((s) => Array.from(s.hsnSet)).filter(Boolean)));
    const itemNames = Array.from(new Set(matchingSplits.flatMap((s) => s.itemNames).filter(Boolean)));
    const allRateLabels = Array.from(new Set(v.splits.map((s) => s.bucket.label)));
    const matchedMeta = matchingSplits[0].bucket;

    const cgstRatePct = v.isInterState ? 0 : (matchedMeta.cgstRate || 0);
    const sgstRatePct = v.isInterState ? 0 : (matchedMeta.sgstRate || 0);
    const igstRatePct = v.isInterState ? (matchedMeta.igstRate || 0) : 0;

    // Tally Nominal/GST Ledger Debit & Credit on matched rate share
    let debitPaise = 0;
    let creditPaise = 0;
    if (v.categoryGroup === 'PURCHASE') {
      if (v.isReturn) creditPaise = Math.abs(matchedTotalP);
      else debitPaise = matchedTotalP;
    } else {
      if (v.isReturn) debitPaise = Math.abs(matchedTotalP);
      else creditPaise = matchedTotalP;
    }

    dateAndRateMatched.push({
      id: v.id,
      sourceType: v.sourceType,
      sourceId: v.sourceId,
      categoryGroup: v.categoryGroup,
      isReturn: Boolean(v.isReturn),
      date: v.date,
      invoiceDate: v.invoiceDate,
      finYear: v.finYear,
      voucherNo: v.voucherNo,
      invoiceNo: v.invoiceNo,
      partyId: v.partyId,
      partyName: v.partyName,
      partyGstin: v.partyGstin,
      voucherType: v.voucherType,
      rateKey: rateKey === 'ALL' && v.splits.length > 1 ? 'MIXED' : matchedMeta.rateKey,
      gstRateLabel: rateKey === 'ALL' ? allRateLabels.join(' + ') : matchedMeta.label,
      gstRate: rateKey === 'ALL' && v.splits.length > 1 ? null : matchedMeta.rate,
      classification: matchedMeta.classification,
      isMultiRate: v.splits.length > 1,
      allRateLabels,
      hsnSac: hsnList.length > 0 ? hsnList.join(', ') : '-',
      itemNames,
      isInterState: v.isInterState,
      isReverseCharge: v.isReverseCharge,
      cgstPercent: cgstRatePct,
      cgstAmount: fromPaise(matchedCgstP),
      sgstPercent: sgstRatePct,
      sgstAmount: fromPaise(matchedSgstP),
      igstPercent: igstRatePct,
      igstAmount: fromPaise(matchedIgstP),
      taxableAmount: fromPaise(matchedTaxableP),
      totalGst: fromPaise(matchedTotalGstP),
      totalInvoiceAmount: fromPaise(v.grandTotalPaise),
      matchedInvoiceShare: fromPaise(matchedTotalP),
      debitAmount: fromPaise(debitPaise),
      creditAmount: fromPaise(creditPaise),
      status: v.status,
      paymentStatus: v.paymentStatus,
      drilldownPath: v.drilldownPath,
      _taxablePaise: matchedTaxableP,
      _gstPaise: matchedTotalGstP,
      _cgstPaise: matchedCgstP,
      _sgstPaise: matchedSgstP,
      _igstPaise: matchedIgstP,
      _debitPaise: debitPaise,
      _creditPaise: creditPaise,
      _invoiceTotalPaise: v.grandTotalPaise,
    });
  }

  // Available voucher types dropdown & tab counts
  const voucherTypesSet = new Set();
  const tabCounts = { ALL: dateAndRateMatched.length, PURCHASE: 0, SALES: 0, RETURN: 0 };
  for (const r of dateAndRateMatched) {
    voucherTypesSet.add(r.voucherType);
    if (r.isReturn) tabCounts.RETURN += 1;
    if (r.categoryGroup === 'PURCHASE') tabCounts.PURCHASE += 1;
    else tabCounts.SALES += 1;
  }

  // Apply Tab (ALL / PURCHASE / SALES) and VoucherType filter
  let narrowed = dateAndRateMatched.filter((r) => {
    if (tabType === 'PURCHASE' || tabType === 'PURCHASES') {
      if (r.categoryGroup !== 'PURCHASE') return false;
    } else if (tabType === 'SALES') {
      if (r.categoryGroup !== 'SALES') return false;
    } else if (tabType === 'RETURN' || tabType === 'RETURNS') {
      if (!r.isReturn) return false;
    }
    if (voucherTypeFilter !== 'ALL' && r.voucherType !== voucherTypeFilter) {
      return false;
    }
    return true;
  });

  // Apply Search (exact/compact substring first + typo-tolerant fuzzy only for alphabetic terms, preventing "PO-000016" from matching "PO-000044")
  let fuzzyRankApplied = false;
  if (search) {
    const qTokens = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const hasNumericToken = qTokens.some((t) => /\d/.test(t));

    const rowSearchText = (r) => [
      r.voucherNo,
      r.invoiceNo,
      r.partyName,
      r.partyGstin,
      r.hsnSac,
      r.voucherType,
      r.gstRateLabel,
      ...r.itemNames,
    ];

    const compactText = (r) => rowSearchText(r).map((f) => String(f || '').toLowerCase().replace(/[^a-z0-9]+/g, '')).join(' ');
    const exactSubMatches = narrowed.filter((r) => {
      const joinedRaw = rowSearchText(r).map((f) => String(f || '').toLowerCase()).join(' ');
      const joinedCompact = compactText(r);
      return qTokens.every((tok) => {
        const tokCompact = tok.replace(/[^a-z0-9]+/g, '');
        return joinedRaw.includes(tok) || (tokCompact && joinedCompact.includes(tokCompact));
      });
    });

    if (exactSubMatches.length > 0 || hasNumericToken) {
      narrowed = exactSubMatches;
    } else {
      narrowed = filterAndRankFuzzy(narrowed, search, rowSearchText);
      fuzzyRankApplied = true;
    }
  }

  // Preserve fuzzy relevance order unless user explicitly clicked a column sort
  if (!fuzzyRankApplied || query.sortBy) {
    narrowed.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'amount':
        case 'invoiceAmount':
          cmp = a._invoiceTotalPaise - b._invoiceTotalPaise;
          break;
        case 'taxableAmount':
          cmp = a._taxablePaise - b._taxablePaise;
          break;
        case 'gstAmount':
          cmp = a._gstPaise - b._gstPaise;
          break;
        case 'debit':
          cmp = a._debitPaise - b._debitPaise;
          break;
        case 'credit':
          cmp = a._creditPaise - b._creditPaise;
          break;
        case 'partyName':
          cmp = String(a.partyName).localeCompare(String(b.partyName));
          break;
        case 'voucherNo':
          cmp = String(a.voucherNo).localeCompare(String(b.voucherNo));
          break;
        case 'date':
        default:
          cmp = String(a.date).localeCompare(String(b.date));
          if (cmp === 0) cmp = String(a.voucherNo).localeCompare(String(b.voucherNo));
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }

  // Summary Totals across all narrowed rows (before pagination!)
  let taxableTotalP = 0;
  let cgstTotalP = 0;
  let sgstTotalP = 0;
  let igstTotalP = 0;
  let gstTotalP = 0;
  let debitTotalP = 0;
  let creditTotalP = 0;
  let purchaseTotalP = 0;
  let salesTotalP = 0;
  let intraCount = 0;
  let interCount = 0;

  for (const r of narrowed) {
    taxableTotalP += r._taxablePaise;
    cgstTotalP += r._cgstPaise;
    sgstTotalP += r._sgstPaise;
    igstTotalP += r._igstPaise;
    gstTotalP += r._gstPaise;
    debitTotalP += r._debitPaise;
    creditTotalP += r._creditPaise;
    if (r.categoryGroup === 'PURCHASE') purchaseTotalP += (r.isReturn ? -Math.abs(r._creditPaise) : r._debitPaise);
    else salesTotalP += (r.isReturn ? -Math.abs(r._debitPaise) : r._creditPaise);
    if (r.isInterState) interCount += 1;
    else intraCount += 1;
  }

  const total = narrowed.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * limit;
  const pagedRows = narrowed.slice(startIdx, startIdx + limit).map((r) => {
    const clean = { ...r };
    delete clean._taxablePaise;
    delete clean._gstPaise;
    delete clean._cgstPaise;
    delete clean._sgstPaise;
    delete clean._igstPaise;
    delete clean._debitPaise;
    delete clean._creditPaise;
    delete clean._invoiceTotalPaise;
    return clean;
  });

  const selectedMeta = rateKey === 'ALL'
    ? { rateKey: 'ALL', rate: null, label: 'All GST Rates', classification: 'All Classifications', cgstRate: null, sgstRate: null, igstRate: null }
    : makeRateBucketMeta(rateKey);

  return {
    selectedRateInfo: {
      ...selectedMeta,
      transactions: total,
      intrastateCount: intraCount,
      interstateCount: interCount,
    },
    filtersApplied: {
      ...dateWindow,
      gstRate: rateKey,
      type: tabType,
      taxComponent,
      voucherType: voucherTypeFilter,
      salesScope: 'INVOICES_ONLY',
      search,
      sortBy,
      sortDir,
    },
    tabCounts,
    voucherTypes: Array.from(voucherTypesSet).sort(),
    summary: {
      totalTransactions: total,
      taxableAmount: fromPaise(taxableTotalP),
      cgstAmount: fromPaise(cgstTotalP),
      sgstAmount: fromPaise(sgstTotalP),
      igstAmount: fromPaise(igstTotalP),
      totalGstAmount: fromPaise(gstTotalP),
      debitAmount: fromPaise(debitTotalP),
      creditAmount: fromPaise(creditTotalP),
      purchaseTotal: fromPaise(purchaseTotalP),
      salesTotal: fromPaise(salesTotalP),
      netDifference: fromPaise(creditTotalP - debitTotalP),
    },
    rows: pagedRows,
    meta: {
      total,
      page: safePage,
      limit,
      totalPages,
    },
  };
}

/**
 * Full transaction drill-down + Tally double-entry accounting voucher + payment settlements.
 */
async function getGstLedgerTransactionDetail(compositeOrSourceId, sourceTypeParam = null, db = prisma) {
  let sourceType = sourceTypeParam ? String(sourceTypeParam).toUpperCase() : '';
  let sourceId = String(compositeOrSourceId || '').trim();
  if (!sourceType && sourceId.includes(':')) {
    const idx = sourceId.indexOf(':');
    sourceType = sourceId.slice(0, idx).toUpperCase();
    sourceId = sourceId.slice(idx + 1);
  }

  const { vouchers } = await loadUnifiedGstVouchers(db, { salesScope: 'INVOICES_ONLY' });
  const voucher = vouchers.find((v) =>
    (sourceType && v.sourceType === sourceType && v.sourceId === sourceId)
    || v.id === compositeOrSourceId
    || v.sourceId === sourceId
  );

  if (!voucher) return null;

  // Fetch linked payment allocations if table exists
  let paymentAllocations = [];
  try {
    const financeDocType = voucher.sourceType === 'SALES_INVOICE' ? 'SALES_ORDER' : voucher.sourceType;
    paymentAllocations = await db.$queryRawUnsafe(`
      SELECT pa.id::text AS allocation_id, pa.amount::numeric(14,2) AS allocated_amount,
             pa.kind AS allocation_kind, p.payment_no, p.pay_date::text AS pay_date,
             p.mode AS payment_mode, p.reference_no, p.notes, b.name AS account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN bank_accounts b ON b.id = p.bank_account_id
      WHERE pa.doc_id = $1 AND (pa.doc_type = $2 OR pa.doc_type = $3) AND p.is_reversed = false
      ORDER BY p.pay_date DESC, pa.id DESC;
    `, voucher.sourceId, voucher.sourceType, financeDocType);
  } catch (_) {
    paymentAllocations = [];
  }

  // Construct exact Double-Entry Accounting Voucher Journal Lines
  // Always reconcile against rateBreakdown splits so Dr === Cr never double-counts taxed ancillary charges
  const accountingVoucher = [];
  const splitsTaxablePaise = voucher.splits.reduce((s, sp) => s + sp.taxablePaise, 0);
  const effectiveTaxablePaise = splitsTaxablePaise || voucher.taxablePaise;
  const absTaxable = Math.abs(fromPaise(effectiveTaxablePaise));
  const absCgst = Math.abs(fromPaise(voucher.cgstPaise));
  const absSgst = Math.abs(fromPaise(voucher.sgstPaise));
  const absIgst = Math.abs(fromPaise(voucher.igstPaise));
  const chargesAmt = fromPaise(voucher.chargesPaise);
  const absGrand = Math.abs(fromPaise(voucher.grandTotalPaise));

  // Residual between Grand Total and (Taxable Splits + Tax) covers untaxed charges, discounts, or round-off
  const residualPaise = Math.abs(voucher.grandTotalPaise)
    - Math.abs(effectiveTaxablePaise)
    - Math.abs(voucher.cgstPaise)
    - Math.abs(voucher.sgstPaise)
    - Math.abs(voucher.igstPaise);
  const residualAmt = fromPaise(residualPaise);
  const roundAmt = Math.abs(residualAmt) <= 5 ? residualAmt : 0;
  const untaxedAdjAmt = Math.abs(residualAmt) > 5 ? residualAmt : 0;

  if (voucher.categoryGroup === 'PURCHASE' && !voucher.isReturn) {
    accountingVoucher.push({ ledger: `${voucher.voucherType} — Taxable Value A/c`, debit: absTaxable, credit: 0 });
    if (absCgst > 0) accountingVoucher.push({ ledger: 'Input CGST A/c (ITC)', debit: absCgst, credit: 0 });
    if (absSgst > 0) accountingVoucher.push({ ledger: 'Input SGST A/c (ITC)', debit: absSgst, credit: 0 });
    if (absIgst > 0) accountingVoucher.push({ ledger: 'Input IGST A/c (ITC)', debit: absIgst, credit: 0 });
    if (untaxedAdjAmt > 0) accountingVoucher.push({ ledger: 'Non-GST Charges / Freight A/c', debit: untaxedAdjAmt, credit: 0 });
    if (untaxedAdjAmt < 0) accountingVoucher.push({ ledger: 'Trade Discount Received A/c', debit: 0, credit: Math.abs(untaxedAdjAmt) });
    if (roundAmt !== 0) {
      accountingVoucher.push({
        ledger: 'Rounding Off A/c',
        debit: roundAmt > 0 ? roundAmt : 0,
        credit: roundAmt < 0 ? Math.abs(roundAmt) : 0,
      });
    }
    accountingVoucher.push({ ledger: `${voucher.partyName} (Creditor / Party A/c)`, debit: 0, credit: absGrand });
  } else if (voucher.categoryGroup === 'SALES' && !voucher.isReturn) {
    accountingVoucher.push({ ledger: `${voucher.partyName} (Debtor / Party A/c)`, debit: absGrand, credit: 0 });
    accountingVoucher.push({ ledger: 'Sales Account — Taxable Value', debit: 0, credit: absTaxable });
    if (absCgst > 0) accountingVoucher.push({ ledger: 'Output CGST A/c', debit: 0, credit: absCgst });
    if (absSgst > 0) accountingVoucher.push({ ledger: 'Output SGST A/c', debit: 0, credit: absSgst });
    if (absIgst > 0) accountingVoucher.push({ ledger: 'Output IGST A/c', debit: 0, credit: absIgst });
    if (untaxedAdjAmt > 0) accountingVoucher.push({ ledger: 'Non-GST Freight / Charges Recovery A/c', debit: 0, credit: untaxedAdjAmt });
    if (untaxedAdjAmt < 0) accountingVoucher.push({ ledger: 'Trade Discount Allowed A/c', debit: Math.abs(untaxedAdjAmt), credit: 0 });
    if (roundAmt !== 0) {
      accountingVoucher.push({
        ledger: 'Rounding Off A/c',
        debit: roundAmt < 0 ? Math.abs(roundAmt) : 0,
        credit: roundAmt > 0 ? roundAmt : 0,
      });
    }
  } else if (voucher.isReturn && voucher.categoryGroup === 'PURCHASE') {
    accountingVoucher.push({ ledger: `${voucher.partyName} (Debited on Return)`, debit: absGrand, credit: 0 });
    accountingVoucher.push({ ledger: 'Purchase Return / Debit Note A/c', debit: 0, credit: absTaxable });
    if (absCgst > 0) accountingVoucher.push({ ledger: 'Input CGST Reversal A/c', debit: 0, credit: absCgst });
    if (absSgst > 0) accountingVoucher.push({ ledger: 'Input SGST Reversal A/c', debit: 0, credit: absSgst });
    if (absIgst > 0) accountingVoucher.push({ ledger: 'Input IGST Reversal A/c', debit: 0, credit: absIgst });
    if (residualAmt !== 0) {
      accountingVoucher.push({
        ledger: 'Rounding / Return Adjustment A/c',
        debit: residualAmt < 0 ? Math.abs(residualAmt) : 0,
        credit: residualAmt > 0 ? residualAmt : 0,
      });
    }
  } else if (voucher.isReturn && voucher.categoryGroup === 'SALES') {
    accountingVoucher.push({ ledger: 'Sales Return / Credit Note A/c', debit: absTaxable, credit: 0 });
    if (absCgst > 0) accountingVoucher.push({ ledger: 'Output CGST Reversal A/c', debit: absCgst, credit: 0 });
    if (absSgst > 0) accountingVoucher.push({ ledger: 'Output SGST Reversal A/c', debit: absSgst, credit: 0 });
    if (absIgst > 0) accountingVoucher.push({ ledger: 'Output IGST Reversal A/c', debit: absIgst, credit: 0 });
    if (residualAmt !== 0) {
      accountingVoucher.push({
        ledger: 'Rounding / Return Adjustment A/c',
        debit: residualAmt > 0 ? residualAmt : 0,
        credit: residualAmt < 0 ? Math.abs(residualAmt) : 0,
      });
    }
    accountingVoucher.push({ ledger: `${voucher.partyName} (Credited on Return)`, debit: 0, credit: absGrand });
  }

  return {
    id: voucher.id,
    sourceType: voucher.sourceType,
    sourceId: voucher.sourceId,
    categoryGroup: voucher.categoryGroup,
    voucherType: voucher.voucherType,
    voucherNo: voucher.voucherNo,
    invoiceNo: voucher.invoiceNo,
    date: voucher.date,
    invoiceDate: voucher.invoiceDate,
    finYear: voucher.finYear,
    party: {
      id: voucher.partyId,
      name: voucher.partyName,
      gstin: voucher.partyGstin || '-',
      phone: voucher.partyPhone || '-',
      address: voucher.partyAddress || '-',
      placeOfSupply: voucher.placeOfSupply || '-',
    },
    taxTerritory: voucher.isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)',
    isInterState: voucher.isInterState,
    isReverseCharge: voucher.isReverseCharge,
    status: voucher.status,
    paymentStatus: voucher.paymentStatus,
    taxableAmount: fromPaise(voucher.taxablePaise),
    cgstAmount: fromPaise(voucher.cgstPaise),
    sgstAmount: fromPaise(voucher.sgstPaise),
    igstAmount: fromPaise(voucher.igstPaise),
    totalGst: fromPaise(voucher.totalGstPaise),
    chargesAmount: chargesAmt,
    discountAmount: fromPaise(voucher.discountPaise),
    roundOffAmount: roundAmt,
    grandTotal: fromPaise(voucher.grandTotalPaise),
    debitAmount: fromPaise(voucher.debitPaise),
    creditAmount: fromPaise(voucher.creditPaise),
    drilldownPath: voucher.drilldownPath,
    rateBreakdown: voucher.splits.map((sp) => ({
      rateKey: sp.bucket.rateKey,
      rateLabel: sp.bucket.label,
      classification: sp.bucket.classification,
      taxableAmount: fromPaise(sp.taxablePaise),
      cgstAmount: fromPaise(sp.cgstPaise),
      sgstAmount: fromPaise(sp.sgstPaise),
      igstAmount: fromPaise(sp.igstPaise),
      totalGst: fromPaise(sp.totalGstPaise),
      shareTotal: fromPaise(sp.shareTotalPaise),
    })),
    lineItems: voucher.lineItems,
    accountingVoucher,
    paymentAllocations: paymentAllocations.map((p) => ({
      ...p,
      allocated_amount: Number(p.allocated_amount || 0),
    })),
  };
}

/**
 * Generates an Excel (.xlsx) workbook buffer respecting active rate, FY, month, date range, and type filters.
 */
async function buildGstLedgerExportWorkbook(query = {}, db = prisma) {
  const [summaryRes, txnRes] = await Promise.all([
    getGstLedgerSummary(query, db),
    getGstLedgerTransactions({ ...query, exportAll: 'true' }, db),
  ]);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Manufacturing ERP - GST Rate Ledger';
  wb.created = new Date();

  const sanitizeCell = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  };

  // Sheet 1: GST Rate Classification Summary
  const wsSummary = wb.addWorksheet('GST Rate Summary');
  wsSummary.addRow([`GST Rate-Wise Ledger Display — Classification Summary`]).font = { bold: true, size: 13 };
  wsSummary.addRow([
    `FY: ${summaryRes.filtersApplied.financialYear} | Month: ${summaryRes.filtersApplied.month} | Range: ${summaryRes.filtersApplied.from || 'Start'} to ${summaryRes.filtersApplied.to || 'Latest'}`,
  ]);
  wsSummary.addRow([]);

  const sHeader = wsSummary.addRow([
    'GST Rate',
    'Classification',
    'Purchase Count',
    'Sales Count',
    'Total Transactions',
    'Purchase Taxable (INR)',
    'Sales Taxable (INR)',
    'Purchase GST (INR)',
    'Sales GST (INR)',
    'Total CGST (INR)',
    'Total SGST (INR)',
    'Total IGST (INR)',
    'Total Tax (INR)',
  ]);
  sHeader.font = { bold: true };
  for (const c of summaryRes.classifications) {
    wsSummary.addRow([
      sanitizeCell(c.label),
      sanitizeCell(c.classification),
      c.purchaseCount,
      c.salesCount,
      c.totalTransactions,
      c.purchaseTaxableAmount,
      c.salesTaxableAmount,
      c.purchaseGstAmount,
      c.salesGstAmount,
      c.totalCgstAmount,
      c.totalSgstAmount,
      c.totalIgstAmount,
      c.totalTaxAmount,
    ]);
  }
  wsSummary.addRow([]);
  const sTotals = wsSummary.addRow([
    'GRAND TOTAL',
    '',
    summaryRes.summary.purchaseTransactions,
    summaryRes.summary.salesTransactions,
    summaryRes.summary.totalTransactions,
    summaryRes.summary.totalPurchaseTaxable,
    summaryRes.summary.totalSalesTaxable,
    summaryRes.summary.totalPurchaseGst,
    summaryRes.summary.totalSalesGst,
    summaryRes.taxLedgerSummary[0].inputItc + summaryRes.taxLedgerSummary[0].outputTax,
    summaryRes.taxLedgerSummary[1].inputItc + summaryRes.taxLedgerSummary[1].outputTax,
    summaryRes.taxLedgerSummary[2].inputItc + summaryRes.taxLedgerSummary[2].outputTax,
    summaryRes.summary.totalGstAmount,
  ]);
  sTotals.font = { bold: true };
  wsSummary.columns.forEach((col) => { col.width = 18; });

  // Sheet 2: Transaction Register
  const wsTxns = wb.addWorksheet('Transaction Register');
  wsTxns.addRow([`GST Rate Details — ${txnRes.selectedRateInfo.label} (${txnRes.rows.length} Transactions)`]).font = { bold: true, size: 13 };
  wsTxns.addRow([
    `Filter Type: ${txnRes.filtersApplied.type} | FY: ${txnRes.filtersApplied.financialYear} | Month: ${txnRes.filtersApplied.month} | Debit Total: ${txnRes.summary.debitAmount} | Credit Total: ${txnRes.summary.creditAmount}`,
  ]);
  wsTxns.addRow([]);

  const tHeader = wsTxns.addRow([
    'Date',
    'Voucher No',
    'Invoice No',
    'Party / Supplier / Customer',
    'Party GSTIN',
    'Voucher Type',
    'GST Rate',
    'Classification',
    'HSN/SAC',
    'Taxable Amount',
    'CGST %',
    'CGST Amount',
    'SGST %',
    'SGST Amount',
    'IGST %',
    'IGST Amount',
    'Total GST',
    'Total Invoice Amount',
    'Debit Amount',
    'Credit Amount',
    'Status',
  ]);
  tHeader.font = { bold: true };

  for (const r of txnRes.rows) {
    wsTxns.addRow([
      sanitizeCell(r.date),
      sanitizeCell(r.voucherNo),
      sanitizeCell(r.invoiceNo),
      sanitizeCell(r.partyName),
      sanitizeCell(r.partyGstin),
      sanitizeCell(r.voucherType),
      sanitizeCell(r.gstRateLabel),
      sanitizeCell(r.classification),
      sanitizeCell(r.hsnSac),
      r.taxableAmount,
      r.cgstPercent,
      r.cgstAmount,
      r.sgstPercent,
      r.sgstAmount,
      r.igstPercent,
      r.igstAmount,
      r.totalGst,
      r.totalInvoiceAmount,
      r.debitAmount,
      r.creditAmount,
      sanitizeCell(r.status),
    ]);
  }

  wsTxns.addRow([]);
  const tTot = wsTxns.addRow([
    'TOTAL',
    '',
    '',
    `${txnRes.summary.totalTransactions} Vouchers`,
    '',
    '',
    '',
    '',
    '',
    txnRes.summary.taxableAmount,
    '',
    txnRes.summary.cgstAmount,
    '',
    txnRes.summary.sgstAmount,
    '',
    txnRes.summary.igstAmount,
    txnRes.summary.totalGstAmount,
    '',
    txnRes.summary.debitAmount,
    txnRes.summary.creditAmount,
    `Net Diff: ${txnRes.summary.netDifference}`,
  ]);
  tTot.font = { bold: true };
  wsTxns.columns.forEach((col) => { col.width = 16; });

  return wb.xlsx.writeBuffer();
}

module.exports = {
  // Pure helpers exported for comprehensive unit testing
  toPaise,
  fromPaise,
  getIndianFinYear,
  resolveDateFilterWindow,
  matchesDateWindow,
  classifyTaxBucket,
  normalizeGstRateFilter,
  allocateStoredTaxAcrossSplits,
  // Main API operations
  loadUnifiedGstVouchers,
  getGstLedgerSummary,
  getGstLedgerRates,
  getGstLedgerTransactions,
  getGstLedgerTransactionDetail,
  buildGstLedgerExportWorkbook,
};
