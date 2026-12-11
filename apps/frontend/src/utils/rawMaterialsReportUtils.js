/**
 * Pure computation, normalization, sorting, tax breakdown, and CSV helpers
 * for `/reports/rawmaterialsreports`.
 */

export const REPORT_CHART_COLORS = {
  blue: '#257de0',
  orange: '#f47230',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#ef4444',
  indigo: '#6366f1',
  cyan: '#06b6d4',
  slate: '#64748b',
};

export const PIE_PALETTE = [
  '#257de0',
  '#f47230',
  '#10b981',
  '#6366f1',
  '#f59e0b',
  '#06b6d4',
  '#ef4444',
  '#8b5cf6',
  '#64748b',
];

export function toNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function roundN(val, decimals = 4) {
  const f = 10 ** decimals;
  return Math.round((toNum(val) + Number.EPSILON) * f) / f;
}

export function fmtQty(val, decimals = 4) {
  const n = roundN(val, decimals);
  return n.toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

export function fmtInr(val, decimals = 2) {
  const n = toNum(val);
  const abs = Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return n < 0 ? `−₹${abs}` : `₹${abs}`;
}

export function fmtSignedInr(val, decimals = 2) {
  const n = toNum(val);
  if (Math.abs(n) < 10 ** -(decimals + 1)) return fmtInr(0, decimals);
  return n > 0 ? `+${fmtInr(n, decimals)}` : fmtInr(n, decimals);
}

export function fmtDateISO(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().slice(0, 10);
}

/**
 * Splits a tax-inclusive value into `{ exclTax, tax, withTax }` given a reference GST% or ratio.
 */
function splitTaxAmount(withTaxVal, ratioExcl = 1, gstPct = 0) {
  const withTax = roundN(toNum(withTaxVal), 2);
  let exclTax = withTax;
  if (ratioExcl > 0 && ratioExcl < 1) {
    exclTax = roundN(withTax * ratioExcl, 2);
  } else if (gstPct > 0) {
    exclTax = roundN(withTax / (1 + gstPct / 100), 2);
  }
  const tax = roundN(Math.max(0, withTax - exclTax), 2);
  return { exclTax, tax, withTax };
}

/**
 * Formats an array of headers and row arrays into RFC-4180 CSV text safely.
 */
export function buildCsvString(headers = [], rows = []) {
  const escCell = (v) => {
    const str = v === null || v === undefined ? '' : String(v);
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [headers.map(escCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escCell).join(','));
  }
  return lines.join('\r\n');
}

/**
 * Normalizes and aggregates raw GET payloads across ERP RM endpoints into
 * KPI cards (all financial amounts split into Excl. Tax, GST Tax, and Incl. Tax),
 * Top-10 rankings, the complete RM Stock & In-Out ledger, and 9 analytics chart datasets.
 */
export function buildRawMaterialsAuditModel({
  invDash = {},
  purchaseOrders = [],
  rmStock = [],
  rmInOut = {},
  rmFefo = {},
  rmAdjustments = [],
  rmCategories = [],
  setupRawMaterials = [],
  fetchedAt = new Date().toISOString(),
}) {
  const posRaw = Array.isArray(purchaseOrders)
    ? purchaseOrders
    : (purchaseOrders?.purchaseOrders || purchaseOrders?.pos || purchaseOrders?.data || []);
  const stockRaw = Array.isArray(rmStock)
    ? rmStock
    : (rmStock?.materials || rmStock?.rawMaterials || rmStock?.data || []);
  const ioSummary = rmInOut?.summary || {};
  const ioMats = Array.isArray(rmInOut?.materials) ? rmInOut.materials : [];
  const ioTxns = Array.isArray(rmInOut?.allTransactions) ? rmInOut.allTransactions : [];
  const fefoSummary = rmFefo?.summary || {};
  const fefoBatches = Array.isArray(rmFefo?.batches) ? rmFefo.batches : [];
  const adjList = Array.isArray(rmAdjustments)
    ? rmAdjustments
    : (rmAdjustments?.data || rmAdjustments?.adjustments || []);
  const catsRaw = Array.isArray(rmCategories)
    ? rmCategories
    : (rmCategories?.data || rmCategories?.categories || []);
  const setupRmsRaw = Array.isArray(setupRawMaterials)
    ? setupRawMaterials
    : (setupRawMaterials?.data || setupRawMaterials?.materials || setupRawMaterials?.rawMaterials || []);

  const stockMap = new Map(stockRaw.map((m) => [m.id, m]));
  const ioMap = new Map(ioMats.map((m) => [m.id || m.rawMaterialId, m]));

  // Derive active + depleted lot counts per RM from PO inventoryBatches
  const lotsByRmId = new Map();
  const allPoLots = [];
  for (const po of posRaw) {
    for (const lot of (Array.isArray(po.inventoryBatches) ? po.inventoryBatches : [])) {
      if (lot.rawMaterialId) {
        if (!lotsByRmId.has(lot.rawMaterialId)) lotsByRmId.set(lot.rawMaterialId, []);
        lotsByRmId.get(lot.rawMaterialId).push(lot);
      }
      allPoLots.push(lot);
    }
  }

  const activeLotIds = new Set(fefoBatches.map((b) => b.id));
  const depletedLotsRaw = allPoLots.filter((l) => !activeLotIds.has(l.id) || toNum(l.netQty) <= 0);
  const totalLotCount = Math.max(allPoLots.length, fefoBatches.length + depletedLotsRaw.length);

  // Union of all RM IDs preserving order
  const allIds = [];
  const seenIds = new Set();
  for (const row of stockRaw) {
    if (row?.id && !seenIds.has(row.id)) {
      seenIds.add(row.id);
      allIds.push(row.id);
    }
  }
  for (const row of ioMats) {
    const rid = row?.id || row?.rawMaterialId;
    if (rid && !seenIds.has(rid)) {
      seenIds.add(rid);
      allIds.push(rid);
    }
  }

  // Track manual adjustments to isolate pure production consumption
  const adjOutByCode = new Map();
  const adjOutById = new Map();
  let totalAdjDelta = 0;
  for (const a of adjList) {
    const qty = toNum(a.quantity);
    const isSub = String(a.type || '').toUpperCase().includes('SUB');
    totalAdjDelta += isSub ? -qty : qty;
    if (isSub) {
      if (a.rawMaterialCode) {
        adjOutByCode.set(a.rawMaterialCode, (adjOutByCode.get(a.rawMaterialCode) || 0) + qty);
      }
      if (a.rawMaterialId) {
        adjOutById.set(a.rawMaterialId, (adjOutById.get(a.rawMaterialId) || 0) + qty);
      }
    }
  }

  const ledgerRows = allIds
    .map((id) => {
      const s = stockMap.get(id) || {};
      const io = ioMap.get(id) || {};
      const vb = io.valuationBreakdown || {};
      const rmLots = lotsByRmId.get(id) || [];

      const code = s.code || io.code || '—';
      const name = s.name || io.name || 'Raw Material';
      const category =
        (typeof s.category === 'string' ? s.category : s.category?.name) ||
        (typeof io.category === 'string' ? io.category : io.category?.name) ||
        'Uncategorised';
      const uom = s.unit || io.uom || '—';
      const hasAlt = Boolean(s.hasAlternateUom ?? io.hasAlternateUom);
      const altUom = s.alternateUom || io.alternateUom || null;
      const convFactor = toNum(s.conversionFactor ?? io.conversionFactor, 0);

      const inQty = roundN(io.periodInQty ?? s.periodIn ?? 0, 4);
      const outQty = roundN(io.periodOutQty ?? s.periodOut ?? 0, 4);
      const masterStock = roundN(s.currentStock ?? io.liveStock ?? io.currentStock ?? 0, 4);

      const rateWithoutTax = roundN(s.rateWithoutTax ?? io.rateWithoutTax ?? s.ratePerUnit ?? io.ratePerUnit ?? 0, 2);
      const rateWithTax = roundN(s.rateWithTax ?? io.rateWithTax ?? s.ratePerUnit ?? io.ratePerUnit ?? rateWithoutTax, 2);
      const rateTax = roundN(Math.max(0, rateWithTax - rateWithoutTax), 2);
      const gstPercentage = toNum(s.gstPercentage ?? io.gstPercentage ?? 0);

      // Closing Stock Value Breakdown
      const valExclTax = roundN(s.valueWithoutTax ?? io.valueWithoutTax ?? vb.closing?.withoutTax ?? 0, 2);
      const valInclTax = roundN(s.valueWithTax ?? io.valueWithTax ?? vb.closing?.total ?? 0, 2);
      const taxAmt = roundN(
        s.taxValue ?? io.taxValue ?? vb.closing?.tax ?? Math.max(0, valInclTax - valExclTax),
        2
      );

      // Fallback ratio when valuationBreakdown isn't present (e.g., compact test fixtures)
      const ratioExcl = rateWithTax > 0 ? rateWithoutTax / rateWithTax : 1;

      // Purchased (IN) Value Breakdown
      const fallbackIn = splitTaxAmount(roundN(inQty * rateWithTax, 2), ratioExcl, gstPercentage);
      const inValExclTax = roundN(vb.purchased?.withoutTax ?? fallbackIn.exclTax, 2);
      const inValInclTax = roundN(vb.purchased?.total ?? fallbackIn.withTax, 2);
      const inTaxAmt = roundN(vb.purchased?.tax ?? Math.max(0, inValInclTax - inValExclTax), 2);

      // Consumed (OUT) Value Breakdown
      const fallbackOut = splitTaxAmount(roundN(outQty * rateWithTax, 2), ratioExcl, gstPercentage);
      const outValExclTax = roundN(vb.consumed?.withoutTax ?? fallbackOut.exclTax, 2);
      const outValInclTax = roundN(vb.consumed?.total ?? fallbackOut.withTax, 2);
      const outTaxAmt = roundN(vb.consumed?.tax ?? Math.max(0, outValInclTax - outValExclTax), 2);

      const adjOutForRm = adjOutById.get(id) || adjOutByCode.get(code) || 0;
      const productionUsedQty = Math.max(0, roundN(outQty - adjOutForRm, 4));
      const prodRatio = outQty > 0 ? productionUsedQty / outQty : 1;
      const prodValExclTax = roundN(outValExclTax * prodRatio, 2);
      const prodTaxAmt = roundN(outTaxAmt * prodRatio, 2);
      const prodValInclTax = roundN(outValInclTax * prodRatio, 2);

      return {
        id,
        code,
        name,
        category,
        uom,
        altUomLabel: hasAlt && altUom ? `${altUom} (1:${fmtQty(convFactor, 2)})` : '—',
        inQty,
        outQty,
        productionUsedQty,
        masterStock,
        lotCount: rmLots.length,
        gstPercentage,
        ratioExcl,
        rateWithoutTax,
        rateTax,
        rateWithTax,
        valExclTax,
        taxAmt,
        valInclTax,
        inValExclTax,
        inTaxAmt,
        inValInclTax,
        outValExclTax,
        outTaxAmt,
        outValInclTax,
        prodValExclTax,
        prodTaxAmt,
        prodValInclTax,
        txnCount: toNum(io.transactionCount, 0),
      };
    })
    .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));

  const rmTaxLookup = new Map(ledgerRows.map((r) => [r.id, r]));

  // Normalize Purchase Orders with exact Excl. Tax, GST Tax, Other Charges, and Incl. Tax
  const poRows = posRaw.map((p) => {
    const subtotal = roundN(toNum(p.subtotal), 2);
    const grandTotal = roundN(toNum(p.grandTotal ?? p.amount), 2);
    const otherCharges = roundN(toNum(p.otherCharges) + toNum(p.shipping) - toNum(p.discount), 2);
    const headerTax = roundN(toNum(p.orderTax) || (toNum(p.cgst) + toNum(p.sgst) + toNum(p.igst)), 2);
    const tax = roundN(
      headerTax > 0
        ? headerTax
        : (subtotal > 0 && grandTotal >= subtotal + otherCharges
            ? grandTotal - subtotal - otherCharges
            : 0),
      2
    );
    const exclTax = subtotal > 0 ? subtotal : roundN(Math.max(0, grandTotal - tax - otherCharges), 2);
    const roundOff = roundN(grandTotal - (exclTax + tax + otherCharges), 2);
    const paidAmount = roundN(toNum(p.paidAmount), 2);
    const balance = roundN(grandTotal - paidAmount, 2);
    const cappedPaid = roundN(Math.min(paidAmount, grandTotal), 2);

    return {
      id: p.id,
      referenceNo: p.referenceNo || '—',
      date: fmtDateISO(p.createdAt),
      supplierName: p.supplier?.name || p.supplierName || '—',
      exclTax,
      tax,
      otherCharges,
      roundOff,
      grandTotal,
      paidAmount,
      cappedPaid,
      balance,
      paymentStatus: p.paymentStatus || 'UNPAID',
    };
  });

  // Aggregate metrics (Qty + Full Tax Breakdowns)
  const totalIn = roundN(ioSummary.totalPeriodIn ?? ledgerRows.reduce((s, r) => s + r.inQty, 0), 2);
  const totalOut = roundN(ioSummary.totalPeriodOut ?? ledgerRows.reduce((s, r) => s + r.outQty, 0), 2);
  const totalCurrentStock = roundN(ioSummary.totalCurrentStock ?? ledgerRows.reduce((s, r) => s + r.masterStock, 0), 2);

  // Closing Stock Tax Triplet
  const totalValInclTax = roundN(ioSummary.totalValuationWithTax ?? ledgerRows.reduce((s, r) => s + r.valInclTax, 0), 2);
  const totalValExclTax = roundN(ioSummary.totalValuationWithoutTax ?? ledgerRows.reduce((s, r) => s + r.valExclTax, 0), 2);
  const totalTaxAmt = roundN(ioSummary.totalTaxAmount ?? Math.max(0, totalValInclTax - totalValExclTax), 2);

  // Purchased (IN) Tax Triplet
  const purchasedExclTax = roundN(ledgerRows.reduce((s, r) => s + r.inValExclTax, 0), 2);
  const purchasedInclTax = roundN(ledgerRows.reduce((s, r) => s + r.inValInclTax, 0), 2);
  const purchasedTax = roundN(ledgerRows.reduce((s, r) => s + r.inTaxAmt, 0), 2);

  // Consumed (OUT / Production) Tax Triplet
  const consumedExclTax = roundN(ledgerRows.reduce((s, r) => s + r.outValExclTax, 0), 2);
  const consumedInclTax = roundN(ledgerRows.reduce((s, r) => s + r.outValInclTax, 0), 2);
  const consumedTax = roundN(ledgerRows.reduce((s, r) => s + r.outTaxAmt, 0), 2);

  const inStockCount = ledgerRows.filter((r) => r.masterStock > 0).length;
  const zeroStockCount = ledgerRows.length - inStockCount;
  const usedInProductionQty = roundN(totalOut - Math.abs(totalAdjDelta), 2);

  let txnGrnCount = 0;
  let txnProdCount = 0;
  let txnAdjCount = 0;
  for (const t of ioTxns) {
    const lbl = String(t.typeLabel || t.source || t.flow || '').toLowerCase();
    if (lbl.includes('grn') || t.flow === 'IN') txnGrnCount += 1;
    else if (lbl.includes('adjust')) txnAdjCount += 1;
    else txnProdCount += 1;
  }
  const totalTxnsCount = ioTxns.length || ledgerRows.reduce((s, r) => s + r.txnCount, 0);

  // Purchase Order Financials (separating item subtotal, GST tax, otherCharges & roundOff)
  const poExclTax = roundN(poRows.reduce((s, p) => s + p.exclTax, 0), 2);
  const poTax = roundN(poRows.reduce((s, p) => s + p.tax, 0), 2);
  const poOtherCharges = roundN(poRows.reduce((s, p) => s + p.otherCharges, 0), 2);
  const poTotalValue = roundN(poRows.reduce((s, p) => s + p.grandTotal, 0), 2);
  const poRoundOff = roundN(poTotalValue - (poExclTax + poTax + poOtherCharges), 2);
  const poVsInDiff = roundN(poTotalValue - purchasedInclTax, 2);
  const poGrandRounding = roundN(poTotalValue - purchasedInclTax - poOtherCharges, 2);
  const poRawPaid = roundN(poRows.reduce((s, p) => s + p.paidAmount, 0), 2);
  const poCappedPaid = roundN(poRows.reduce((s, p) => s + p.cappedPaid, 0), 2);
  const poUnpaid = roundN(poRows.reduce((s, p) => s + Math.max(0, p.balance), 0), 2);
  const poWithBalanceCount = poRows.filter((p) => p.balance > 0.01).length;
  const poRatio = poTotalValue > 0 ? poExclTax / poTotalValue : 1;
  const poPaidTaxSplit = splitTaxAmount(poCappedPaid, poRatio);
  const poUnpaidTaxSplit = splitTaxAmount(poUnpaid, poRatio);

  // Expiry Health Tax Splits
  const lotGroups = {
    Safe: { exclTax: 0, tax: 0, withTax: 0, count: 0 },
    'Expiring soon': { exclTax: 0, tax: 0, withTax: 0, count: 0 },
    Expired: { exclTax: 0, tax: 0, withTax: 0, count: 0 },
    'No expiry': { exclTax: 0, tax: 0, withTax: 0, count: 0 },
  };
  for (const b of fefoBatches) {
    const rm = rmTaxLookup.get(b.rawMaterialId);
    const val = toNum(b.batchValue);
    const split = splitTaxAmount(val, rm?.ratioExcl ?? 1, rm?.gstPercentage ?? 0);
    const hs = String(b.healthStatus || 'SAFE').toUpperCase();
    const key =
      hs === 'EXPIRED'
        ? 'Expired'
        : hs === 'EXPIRING_SOON'
          ? 'Expiring soon'
          : hs === 'NO_EXPIRY'
            ? 'No expiry'
            : 'Safe';
    lotGroups[key].exclTax = roundN(lotGroups[key].exclTax + split.exclTax, 2);
    lotGroups[key].tax = roundN(lotGroups[key].tax + split.tax, 2);
    lotGroups[key].withTax = roundN(lotGroups[key].withTax + split.withTax, 2);
    lotGroups[key].count += 1;
  }

  const fefoExpiredCount = toNum(fefoSummary.totalExpiredBatches ?? lotGroups.Expired.count);
  const fefoExpSoonCount = toNum(fefoSummary.totalExpiringSoonBatches ?? lotGroups['Expiring soon'].count);
  const fefoExpiredValue = roundN(fefoSummary.totalExpiredValue ?? lotGroups.Expired.withTax, 2);
  const fefoExpSoonValue = roundN(fefoSummary.totalExpiringSoonValue ?? lotGroups['Expiring soon'].withTax, 2);
  const fefoLossAtRisk = roundN(fefoSummary.totalLossAtRisk ?? (fefoExpiredValue + fefoExpSoonValue), 2);
  const atRiskExclTax = roundN(lotGroups.Expired.exclTax + lotGroups['Expiring soon'].exclTax, 2);
  const atRiskTax = roundN(Math.max(0, fefoLossAtRisk - atRiskExclTax), 2);

  // Top 10 Rankings
  const topPurchased = [...ledgerRows]
    .filter((r) => r.inQty > 0)
    .sort((a, b) => (b.inQty - a.inQty) || (b.inValInclTax - a.inValInclTax))
    .slice(0, 10)
    .map((r, i) => ({ rank: i + 1, ...r }));

  const topUsedInProduction = [...ledgerRows]
    .filter((r) => r.productionUsedQty > 0)
    .sort((a, b) => (b.productionUsedQty - a.productionUsedQty) || (b.prodValInclTax - a.prodValInclTax))
    .slice(0, 10)
    .map((r, i) => ({ rank: i + 1, ...r }));

  // Analytics Chart Datasets (9 interactive charts with full tax breakdown)
  const charts = {};

  // 1. Primary Comparison Chart: Stock Lifecycle & Procurement Value Comparison (Excl Tax vs GST Tax vs Incl Tax)
  charts.lifecycleTaxComparison = [
    { name: 'Purchased (IN)', exclTax: purchasedExclTax, tax: purchasedTax, otherCharges: 0, roundOff: 0, withTax: purchasedInclTax },
    { name: 'Consumed (OUT)', exclTax: consumedExclTax, tax: consumedTax, otherCharges: 0, roundOff: 0, withTax: consumedInclTax },
    { name: 'Closing Stock', exclTax: totalValExclTax, tax: totalTaxAmt, otherCharges: 0, roundOff: 0, withTax: totalValInclTax },
    { name: 'PO Billed Total', exclTax: poExclTax, tax: poTax, otherCharges: poOtherCharges, roundOff: poRoundOff, withTax: poTotalValue },
  ];

  // 2. Top 12 Raw Materials by Closing Stock Value (Excl Tax, GST Tax, Incl Tax)
  const sortedByVal = [...ledgerRows].sort((a, b) => b.valInclTax - a.valInclTax);
  charts.topMaterialsByValue = sortedByVal.slice(0, 12).map((r) => ({
    name: `${r.code} ${r.name}`,
    exclTax: r.valExclTax,
    tax: r.taxAmt,
    withTax: r.valInclTax,
  }));

  // 3 & 4. By Category
  const catMap = new Map();
  for (const r of ledgerRows) {
    const cur = catMap.get(r.category) || {
      name: r.category,
      exclTax: 0,
      tax: 0,
      withTax: 0,
      inStock: 0,
      atZero: 0,
    };
    cur.exclTax = roundN(cur.exclTax + r.valExclTax, 2);
    cur.tax = roundN(cur.tax + r.taxAmt, 2);
    cur.withTax = roundN(cur.withTax + r.valInclTax, 2);
    if (r.masterStock > 0) cur.inStock += 1;
    else cur.atZero += 1;
    catMap.set(r.category, cur);
  }
  const catList = [...catMap.values()].sort((a, b) => b.withTax - a.withTax);
  charts.valueByCategory = catList.map(({ name, exclTax, tax, withTax }) => ({
    name,
    exclTax,
    tax,
    withTax,
  }));
  charts.inStockVsZeroByCategory = catList.map((c) => ({
    name: c.name,
    inStock: c.inStock,
    atZero: c.atZero,
    total: c.inStock + c.atZero,
  }));

  // 5. Supplier PO Spend Comparison (Top 10 — Excl Tax, GST Tax, Incl Tax, Paid/Unpaid)
  const supplierPoMap = new Map();
  for (const p of poRows) {
    const cur = supplierPoMap.get(p.supplierName) || {
      name: p.supplierName,
      exclTax: 0,
      tax: 0,
      withTax: 0,
      paidCapped: 0,
      unpaid: 0,
    };
    cur.exclTax = roundN(cur.exclTax + p.exclTax, 2);
    cur.tax = roundN(cur.tax + p.tax, 2);
    cur.withTax = roundN(cur.withTax + p.grandTotal, 2);
    cur.paidCapped = roundN(cur.paidCapped + p.cappedPaid, 2);
    cur.unpaid = roundN(cur.unpaid + Math.max(0, p.balance), 2);
    supplierPoMap.set(p.supplierName, cur);
  }
  charts.poValueBySupplierTop10 = [...supplierPoMap.values()]
    .sort((a, b) => b.withTax - a.withTax)
    .slice(0, 10);

  // 6. Monthly PO Spend Trend (Excl Tax, GST Tax, Incl Tax, Paid/Unpaid)
  const monthMap = new Map();
  for (const p of poRows) {
    const ym = p.date && p.date.length >= 7 ? p.date.slice(0, 7) : 'Unknown';
    const cur = monthMap.get(ym) || { name: ym, exclTax: 0, tax: 0, withTax: 0, paidCapped: 0, unpaid: 0 };
    cur.exclTax = roundN(cur.exclTax + p.exclTax, 2);
    cur.tax = roundN(cur.tax + p.tax, 2);
    cur.withTax = roundN(cur.withTax + p.grandTotal, 2);
    cur.paidCapped = roundN(cur.paidCapped + p.cappedPaid, 2);
    cur.unpaid = roundN(cur.unpaid + Math.max(0, p.balance), 2);
    monthMap.set(ym, cur);
  }
  charts.poValueByMonth = [...monthMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  // 7. Active Lot Value by Shelf-Life Health (Excl Tax, GST Tax, Incl Tax)
  charts.lotValueByExpiryHealth = Object.entries(lotGroups).map(([name, g]) => ({
    name,
    exclTax: g.exclTax,
    tax: g.tax,
    withTax: g.withTax,
    count: g.count,
  }));

  // 8. Purchase Orders by Payment Status (with Excl Tax, Tax, With Tax & PO Count)
  const payStatMap = new Map();
  for (const p of poRows) {
    const label = String(p.paymentStatus || 'UNKNOWN').replace(/_/g, ' ');
    const cur = payStatMap.get(label) || { name: label, count: 0, exclTax: 0, tax: 0, withTax: 0 };
    cur.count += 1;
    cur.exclTax = roundN(cur.exclTax + p.exclTax, 2);
    cur.tax = roundN(cur.tax + p.tax, 2);
    cur.withTax = roundN(cur.withTax + p.grandTotal, 2);
    payStatMap.set(label, cur);
  }
  charts.posByPaymentStatus = [...payStatMap.values()].sort((a, b) => b.withTax - a.withTax);

  // 9. Most Active Raw Materials (Transaction Count + Purchased Value Incl Tax)
  charts.mostActiveMaterials = [...ledgerRows]
    .filter((r) => r.txnCount > 0)
    .sort((a, b) => (b.txnCount - a.txnCount) || (b.inValInclTax - a.inValInclTax))
    .slice(0, 10)
    .map((r) => ({
      name: `${r.code} ${r.name}`,
      transactions: r.txnCount,
      inQty: r.inQty,
      outQty: r.outQty,
      withTax: r.inValInclTax,
    }));

  const rmCategoryCount = catsRaw.length > 0
    ? catsRaw.length
    : new Set(ledgerRows.map((r) => r.category).filter((cat) => cat && cat !== 'Uncategorised')).size;
  const setupRawMaterialCount = setupRmsRaw.length > 0 ? setupRmsRaw.length : ledgerRows.length;

  return {
    snapshotTimestamp: fetchedAt,
    periodLabel: rmInOut?.periodLabel || 'All Time',
    periodDateRange: rmInOut?.periodDateRange || `Lifetime stock up to ${fmtDateISO(fetchedAt)}`,
    cards: {
      totalIn,
      grnInLotsCount: txnGrnCount || totalLotCount,
      grnCount: toNum(invDash.grnSummary?.totalGrns ?? posRaw.filter((p) => (p.grnReceives || []).length > 0).length),
      purchasedExclTax,
      purchasedTax,
      purchasedInclTax,
      totalOut,
      usedInProductionQty,
      prodTxnCount: txnProdCount,
      consumedExclTax,
      consumedTax,
      consumedInclTax,
      totalCurrentStock,
      inStockCount,
      zeroStockCount,
      totalRmCount: ledgerRows.length,
      rmCategoryCount,
      setupRawMaterialCount,
      totalValExclTax,
      totalTaxAmt,
      totalValInclTax,
      totalAdjDelta,
      adjCount: adjList.length,
      stock30In: toNum(invDash.summary?.stockInLast30 ?? 0),
      stock30Out: toNum(invDash.summary?.stockOutLast30 ?? 0),
      poCount: poRows.length,
      poExclTax,
      poTax,
      poOtherCharges,
      poRoundOff,
      poVsInDiff,
      poGrandRounding,
      poTotalValue,
      poCappedPaid,
      poPaidExclTax: poPaidTaxSplit.exclTax,
      poPaidTax: poPaidTaxSplit.tax,
      poRawPaid,
      poUnpaid,
      poUnpaidExclTax: poUnpaidTaxSplit.exclTax,
      poUnpaidTax: poUnpaidTaxSplit.tax,
      poWithBalanceCount,
      totalLotCount,
      totalActiveLotsCount: fefoBatches.length,
      totalDepletedLotsCount: depletedLotsRaw.length,
      fefoLossAtRisk,
      atRiskExclTax,
      atRiskTax,
      fefoExpiredCount,
      fefoExpSoonCount,
      totalTxnsCount,
      txnGrnCount,
      txnProdCount,
      txnAdjCount,
    },
    topPurchased,
    topUsedInProduction,
    ledgerRows,
    charts,
  };
}
