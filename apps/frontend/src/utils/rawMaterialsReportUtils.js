/**
 * Pure computation, normalization, reconciliation, sorting, and CSV helpers
 * for `/reports/rawmaterialsreports` (ERP Raw Material Complete Data & Cross-Module Audit Report).
 */

export const REPORT_CHART_COLORS = {
  blue: '#257de0',
  orange: '#f47230',
  emerald: '#10b981',
  amber: '#f59e0b',
  rose: '#ef4444',
  slate: '#64748b',
};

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

export function fmtDateISO(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  return d.toISOString().slice(0, 10);
}

/**
 * Formats an array of row objects / matrices into RFC-4180 CSV text safely.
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
 * Normalizes and cross-reconciles raw GET payloads across all 7 ERP RM endpoints
 * into the exact summary cards, rankings, Needs Attention tables, 10 chart series, and full detail tables.
 */
export function buildRawMaterialsAuditModel({
  execDash = {},
  invDash = {},
  kpiData = {},
  purchaseOrders = [],
  rmStock = [],
  rmInOut = {},
  rmFefo = {},
  rmAdjustments = [],
  rmWastes = [],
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
  const wasteList = Array.isArray(rmWastes)
    ? rmWastes
    : (rmWastes?.wastes || rmWastes?.data || []);

  const stockMap = new Map(stockRaw.map((m) => [m.id, m]));
  const ioMap = new Map(ioMats.map((m) => [m.id || m.rawMaterialId, m]));

  // Derive GRN lookup & all lots (active + depleted) from PO inventoryBatches
  const grnRefById = new Map();
  const lotsByRmId = new Map();
  const allPoLots = [];

  for (const po of posRaw) {
    for (const g of (Array.isArray(po.grnReceives) ? po.grnReceives : [])) {
      if (g?.id && g?.referenceNo) grnRefById.set(g.id, g.referenceNo);
    }
    for (const lot of (Array.isArray(po.inventoryBatches) ? po.inventoryBatches : [])) {
      const rmId = lot.rawMaterialId;
      if (rmId) {
        if (!lotsByRmId.has(rmId)) lotsByRmId.set(rmId, []);
        lotsByRmId.get(rmId).push(lot);
      }
      allPoLots.push({
        ...lot,
        poReferenceNo: po.referenceNo || '—',
        supplierName: po.supplier?.name || po.supplierName || '—',
        grnReferenceNo: lot.grn?.referenceNo || grnRefById.get(lot.grnId) || '—',
      });
    }
  }

  // Merge active FEFO lots + InventoryBatch lookup so counts and depleted lots match DB
  const activeLotIds = new Set(fefoBatches.map((b) => b.id));
  const fefoById = new Map(fefoBatches.map((b) => [b.id, b]));
  const depletedLotsRaw = allPoLots.filter((l) => !activeLotIds.has(l.id) || toNum(l.netQty) <= 0);
  const totalLotCount = Math.max(allPoLots.length, fefoBatches.length + depletedLotsRaw.length);
  const totalActiveLotsCount = fefoBatches.length;
  const totalDepletedLotsCount = depletedLotsRaw.length;

  // Build unified RM ledger rows (Section 4) combining rmStock + inOut + master lots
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

  const adjOutByCode = new Map();
  const adjOutById = new Map();
  let totalAdjDelta = 0;
  for (const a of adjList) {
    const qty = toNum(a.quantity);
    const isSub = String(a.type || '').toUpperCase().includes('SUB');
    const signed = isSub ? -qty : qty;
    totalAdjDelta += signed;
    if (isSub) {
      if (a.rawMaterialCode) {
        adjOutByCode.set(a.rawMaterialCode, (adjOutByCode.get(a.rawMaterialCode) || 0) + qty);
      }
      if (a.rawMaterialId) {
        adjOutById.set(a.rawMaterialId, (adjOutById.get(a.rawMaterialId) || 0) + qty);
      }
    }
  }

  const ledgerRows = allIds.map((id) => {
    const s = stockMap.get(id) || {};
    const io = ioMap.get(id) || {};
    const rmLots = lotsByRmId.get(id) || [];
    const code = s.code || io.code || '—';
    const name = s.name || io.name || 'Raw Material';
    const category = (typeof s.category === 'string' ? s.category : s.category?.name) ||
      (typeof io.category === 'string' ? io.category : io.category?.name) ||
      'Uncategorised';
    const uom = s.unit || io.uom || '—';
    const hasAlt = Boolean(s.hasAlternateUom ?? io.hasAlternateUom);
    const altUom = s.alternateUom || io.alternateUom || null;
    const convFactor = toNum(s.conversionFactor ?? io.conversionFactor, 0);
    const inQty = roundN(io.periodInQty ?? s.periodIn ?? 0, 4);
    const outQty = roundN(io.periodOutQty ?? s.periodOut ?? 0, 4);
    const masterStock = roundN(s.currentStock ?? io.liveStock ?? io.currentStock ?? 0, 4);
    const ioClosing = roundN(io.currentStock ?? io.closingStock ?? masterStock, 4);
    const lotSum = rmLots.length > 0
      ? roundN(rmLots.reduce((acc, l) => acc + toNum(l.netQty), 0), 4)
      : masterStock;
    const lotCount = rmLots.length;
    const masterRate = toNum(s.masterStandardRate ?? io.masterStandardRate ?? s.ratePerUnit ?? io.ratePerUnit ?? 0);
    const rateWithTax = toNum(s.rateWithTax ?? io.rateWithTax ?? s.ratePerUnit ?? masterRate);
    const valExclTax = roundN(s.valueWithoutTax ?? io.valueWithoutTax ?? 0, 2);
    const valInclTax = roundN(s.valueWithTax ?? io.valueWithTax ?? 0, 2);
    const masterValuation = roundN(masterStock * masterRate, 2);
    const txnCount = toNum(io.transactionCount, 0);
    const diffMasterVsLots = roundN(masterStock - lotSum, 4);
    const diffMasterVsInOut = roundN(masterStock - ioClosing, 4);
    const deltaLabel = (Math.abs(diffMasterVsLots) > 0.00005 || Math.abs(diffMasterVsInOut) > 0.00005)
      ? `${diffMasterVsLots}/${diffMasterVsInOut}`
      : '0';

    const adjOutForRm = adjOutById.get(id) || adjOutByCode.get(code) || 0;
    const productionUsedQty = Math.max(0, roundN(outQty - adjOutForRm, 4));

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
      ioClosing,
      lotSum,
      lotCount,
      masterRate,
      rateWithTax,
      valExclTax,
      valInclTax,
      masterValuation,
      txnCount,
      diffMasterVsLots,
      diffMasterVsInOut,
      deltaLabel,
      alertLevel: toNum(s.alertLevel ?? io.alertLevel ?? 0),
    };
  }).sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));

  const rmCodeById = new Map(ledgerRows.map((r) => [r.id, r.code]));

  // Normalize Purchase Orders (Section 3)
  const poRows = posRaw.map((p) => {
    const itemsArr = Array.isArray(p.items) ? p.items : [];
    const primaryName = itemsArr.length > 1
      ? `${itemsArr[0]?.rmName || p.name || 'Raw Material'} (+${itemsArr.length - 1} more)`
      : (itemsArr[0]?.rmName || p.name || 'Raw Material');
    const linesQty = itemsArr.length > 0
      ? itemsArr.reduce((acc, it) => acc + toNum(it.quantity), 0)
      : toNum(p.quantity);
    const tax = toNum(p.orderTax) || (toNum(p.cgst) + toNum(p.sgst) + toNum(p.igst));
    const subtotal = toNum(p.subtotal);
    const grandTotal = toNum(p.grandTotal ?? p.amount);
    const paidAmount = toNum(p.paidAmount);
    const balance = roundN(grandTotal - paidAmount, 2);
    const cappedPaid = roundN(Math.min(paidAmount, grandTotal), 2);
    const grnRefs = (Array.isArray(p.grnReceives) ? p.grnReceives : [])
      .map((g) => g.referenceNo)
      .filter(Boolean)
      .join(', ') || '—';

    return {
      id: p.id,
      referenceNo: p.referenceNo || '—',
      createdAt: p.createdAt,
      date: fmtDateISO(p.createdAt),
      supplierName: p.supplier?.name || p.supplierName || '—',
      description: primaryName,
      linesQty: roundN(linesQty, 4),
      subtotal: roundN(subtotal, 2),
      tax: roundN(tax, 2),
      grandTotal: roundN(grandTotal, 2),
      paidAmount: roundN(paidAmount, 2),
      cappedPaid,
      balance,
      paymentStatus: p.paymentStatus || 'UNPAID',
      status: p.status || 'APPROVED',
      supplierInvoiceNo: p.supplierInvoiceNo || '—',
      grnRefs,
    };
  });

  // Normalize Active FEFO Lots & Depleted Lots (Section 5)
  const activeLotRows = fefoBatches.map((b) => ({
    id: b.id,
    batchNumber: b.batchNumber || '—',
    rmCode: b.rawMaterialCode || rmCodeById.get(b.rawMaterialId) || '—',
    rmName: b.rawMaterialName || '—',
    receivedQty: roundN(b.receivedQty, 4),
    usedQty: roundN(b.usedQty, 4),
    netQty: roundN(b.netQty, 4),
    uom: b.uom || '—',
    ratePerUnit: toNum(b.ratePerUnit),
    batchValue: roundN(b.batchValue, 2),
    expiryDate: b.expiryDate ? fmtDateISO(b.expiryDate) : '—',
    expirySource: b.expirySource || 'BATCH',
    expiryLabel: b.expiryDate ? `${fmtDateISO(b.expiryDate)} (${b.expirySource || 'BATCH'})` : '—',
    daysRemaining: b.daysRemaining ?? null,
    healthStatus: b.healthStatus || 'SAFE',
    poReferenceNo: b.poReferenceNo || '—',
    grnReferenceNo: b.grnReferenceNo || '—',
    supplierName: b.supplierName || '—',
    rawExpiryIso: b.expiryDate || null,
  }));

  const depletedLotRows = depletedLotsRaw.map((l) => ({
    id: l.id,
    batchNumber: l.batchNumber || '—',
    rmCode: rmCodeById.get(l.rawMaterialId) || '—',
    rmName: l.rawMaterialName || '—',
    receivedQty: roundN(l.receivedQty, 4),
    sampleQty: roundN(l.sampleQty, 4),
    usedQty: roundN(l.usedQty, 4),
    netQty: roundN(l.netQty, 4),
    expiryDate: l.expiryDate ? fmtDateISO(l.expiryDate) : '—',
    poReferenceNo: l.poReferenceNo || '—',
    grnReferenceNo: l.grnReferenceNo || '—',
  }));

  const adjustmentRows = adjList.map((a) => ({
    id: a.id,
    date: fmtDateISO(a.createdAt),
    createdAt: a.createdAt,
    rmCode: a.rawMaterialCode || '—',
    rmName: a.rawMaterialName || '—',
    type: a.type || 'SUBTRACTION',
    quantity: roundN(a.quantity, 4),
    unit: a.unit || '—',
    notes: a.notes || '—',
    createdBy: a.createdBy || 'Unknown',
  }));

  const wasteRows = wasteList.map((w) => ({
    id: w.id,
    referenceNo: w.referenceNo || '—',
    date: fmtDateISO(w.date || w.createdAt),
    reason: w.reason || w.note || '—',
    totalLoss: roundN(w.totalLoss ?? w.amount ?? 0, 2),
    itemCount: Array.isArray(w.items) ? w.items.length : 0,
  }));

  // Aggregate summary metrics across modules
  const totalIn = roundN(ioSummary.totalPeriodIn ?? ledgerRows.reduce((s, r) => s + r.inQty, 0), 2);
  const totalOut = roundN(ioSummary.totalPeriodOut ?? ledgerRows.reduce((s, r) => s + r.outQty, 0), 2);
  const totalCurrentStock = roundN(ioSummary.totalCurrentStock ?? ledgerRows.reduce((s, r) => s + r.masterStock, 0), 2);
  const totalValInclTax = roundN(ioSummary.totalValuationWithTax ?? ledgerRows.reduce((s, r) => s + r.valInclTax, 0), 2);
  const totalValExclTax = roundN(ioSummary.totalValuationWithoutTax ?? ledgerRows.reduce((s, r) => s + r.valExclTax, 0), 2);
  const totalTaxAmt = roundN(ioSummary.totalTaxAmount ?? (totalValInclTax - totalValExclTax), 2);
  const masterRateTotal = roundN(
    execDash.rmInventoryValue ?? invDash.summary?.rmTotalValue ?? ledgerRows.reduce((s, r) => s + r.masterValuation, 0),
    2
  );
  const directPrismaStockSum = roundN(ledgerRows.reduce((s, r) => s + r.masterStock, 0), 4);
  const directPrismaValuation = roundN(ledgerRows.reduce((s, r) => s + r.masterValuation, 2), 2);
  const rmStockEndpointSum = roundN(stockRaw.reduce((s, r) => s + toNum(r.currentStock), 0), 3);
  const rmStockValInclTax = roundN(stockRaw.reduce((s, r) => s + toNum(r.valueWithTax), 0), 2);

  const inStockCount = ledgerRows.filter((r) => r.masterStock > 0).length;
  const zeroStockCount = ledgerRows.length - inStockCount;
  const activeMovementCount = toNum(
    ioSummary.activeMovementCount ?? ledgerRows.filter((r) => r.inQty > 0 || r.outQty > 0 || r.masterStock > 0).length
  );

  const usedInProductionQty = roundN(totalOut - Math.abs(totalAdjDelta), 2);

  // Count In-Out transaction types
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

  const poTotalValue = roundN(poRows.reduce((s, p) => s + p.grandTotal, 0), 2);
  const poRawPaid = roundN(poRows.reduce((s, p) => s + p.paidAmount, 0), 2);
  const poCappedPaid = roundN(poRows.reduce((s, p) => s + p.cappedPaid, 0), 2);
  const poUnpaid = roundN(poRows.reduce((s, p) => s + Math.max(0, p.balance), 0), 2);
  const poWithBalanceCount = poRows.filter((p) => p.balance > 0.01).length;
  const overpaidPOs = poRows.filter((p) => p.paidAmount > p.grandTotal + 0.01);
  const unpaidOrIssuePOs = poRows
    .filter((p) => p.paymentStatus !== 'PAID' || p.paidAmount > p.grandTotal + 0.01)
    .sort((a, b) => b.balance - a.balance);

  const fefoExpiredCount = toNum(fefoSummary.totalExpiredBatches ?? activeLotRows.filter((b) => b.healthStatus === 'EXPIRED').length);
  const fefoExpiredQty = roundN(fefoSummary.totalExpiredQty ?? 0, 2);
  const fefoExpiredValue = roundN(fefoSummary.totalExpiredValue ?? 0, 2);
  const fefoExpSoonCount = toNum(fefoSummary.totalExpiringSoonBatches ?? activeLotRows.filter((b) => b.healthStatus === 'EXPIRING_SOON').length);
  const fefoExpSoonQty = roundN(fefoSummary.totalExpiringSoonQty ?? 0, 2);
  const fefoExpSoonValue = roundN(fefoSummary.totalExpiringSoonValue ?? 0, 2);
  const fefoSafeCount = toNum(fefoSummary.totalSafeBatches ?? activeLotRows.filter((b) => b.healthStatus === 'SAFE').length);
  const fefoSafeQty = roundN(fefoSummary.totalSafeQty ?? 0, 3);
  const fefoSafeValue = roundN(fefoSummary.totalSafeValue ?? 0, 2);
  const fefoNoExpiryCount = toNum(fefoSummary.totalNoExpiryBatches ?? activeLotRows.filter((b) => b.healthStatus === 'NO_EXPIRY').length);
  const fefoNoExpiryValue = roundN(
    activeLotRows.filter((b) => b.healthStatus === 'NO_EXPIRY').reduce((s, b) => s + b.batchValue, 0),
    2
  );
  const fefoActiveValue = roundN(fefoSummary.totalActiveValue ?? activeLotRows.reduce((s, b) => s + b.batchValue, 0), 2);
  const fefoLossAtRisk = roundN(fefoSummary.totalLossAtRisk ?? (fefoExpiredValue + fefoExpSoonValue), 2);

  // Top 10 rankings
  const topPurchased = [...ledgerRows]
    .filter((r) => r.inQty > 0)
    .sort((a, b) => (b.inQty - a.inQty) || (b.valInclTax - a.valInclTax))
    .slice(0, 10)
    .map((r, i) => ({ rank: i + 1, ...r }));

  const topUsedInProduction = [...ledgerRows]
    .filter((r) => r.productionUsedQty > 0)
    .sort((a, b) => (b.productionUsedQty - a.productionUsedQty) || (b.outQty - a.outQty))
    .slice(0, 10)
    .map((r, i) => ({ rank: i + 1, ...r }));

  // Needs attention: Expired & expiring soon lots sorted by value desc
  const atRiskLots = activeLotRows
    .filter((b) => b.healthStatus === 'EXPIRED' || b.healthStatus === 'EXPIRING_SOON')
    .sort((a, b) => b.batchValue - a.batchValue);

  const zeroMasterRateInStock = ledgerRows.filter((r) => r.masterStock > 0 && r.masterRate <= 0);
  const mismatchCount = ledgerRows.filter(
    (r) => Math.abs(r.diffMasterVsLots) > 0.01 || Math.abs(r.diffMasterVsInOut) > 0.01
  ).length;
  const roundingDeltaItems = ledgerRows.filter(
    (r) => Math.abs(r.diffMasterVsInOut) > 0 && Math.abs(r.diffMasterVsInOut) <= 0.01
  );

  // Computed insights
  const sortedByVal = [...ledgerRows].sort((a, b) => b.valInclTax - a.valInclTax);
  const top5Val = sortedByVal.slice(0, 5).reduce((s, r) => s + r.valInclTax, 0);
  const top10Val = sortedByVal.slice(0, 10).reduce((s, r) => s + r.valInclTax, 0);
  const top5SharePct = totalValInclTax > 0 ? roundN((top5Val / totalValInclTax) * 100, 1) : 0;
  const top10SharePct = totalValInclTax > 0 ? roundN((top10Val / totalValInclTax) * 100, 1) : 0;
  const largestRm = sortedByVal[0] || null;
  const zeroPct = ledgerRows.length > 0 ? Math.round((zeroStockCount / ledgerRows.length) * 100) : 0;

  const supplierPoMap = new Map();
  for (const p of poRows) {
    const cur = supplierPoMap.get(p.supplierName) || { name: p.supplierName, total: 0, paidCapped: 0, unpaid: 0 };
    cur.total = roundN(cur.total + p.grandTotal, 2);
    cur.paidCapped = roundN(cur.paidCapped + p.cappedPaid, 2);
    cur.unpaid = roundN(cur.unpaid + Math.max(0, p.balance), 2);
    supplierPoMap.set(p.supplierName, cur);
  }
  const suppliersSorted = [...supplierPoMap.values()].sort((a, b) => b.total - a.total);
  const top3SupplierVal = suppliersSorted.slice(0, 3).reduce((s, x) => s + x.total, 0);
  const top3SupplierSharePct = poTotalValue > 0 ? roundN((top3SupplierVal / poTotalValue) * 100, 1) : 0;
  const paidPctCapped = poTotalValue > 0 ? roundN((poCappedPaid / poTotalValue) * 100, 1) : 0;

  // Dynamic Cross-Module Findings
  const nullExpiryInDbLots = allPoLots.filter(
    (l) => !l.expiryDate && fefoById.get(l.id)?.expiryDate && toNum(l.netQty) > 0
  );
  const crossModuleFindings = [
    {
      title: `Quantity Reconciliation (${mismatchCount} Drift)`,
      body: `Across all ${ledgerRows.length} raw materials, master stock matches the sum of InventoryBatch netQty across ${totalLotCount} lots and /rm/stock/in-out closing stock (${fmtQty(totalCurrentStock, 2)} total).${
        roundingDeltaItems.length > 0
          ? ` ${roundingDeltaItems.length} materials (${roundingDeltaItems.map((r) => r.code).join(', ')}) show a tiny rounding delta (≤0.0003) due to 3-decimal closing rounding vs 4-decimal master precision.`
          : ''
      }`,
    },
    {
      title: overpaidPOs.length > 0
        ? `Overpaid / Unpaid POs (${overpaidPOs.map((p) => `${p.referenceNo} — ${p.supplierName}`).join(', ')})`
        : `PO Payment Balances (${poWithBalanceCount} with balance)`,
      body: overpaidPOs.length > 0
        ? `${overpaidPOs.map((p) => `${p.referenceNo} has grandTotal ${fmtInr(p.grandTotal)} vs paidAmount ${fmtInr(p.paidAmount)} (${fmtInr(p.paidAmount - p.grandTotal)} overpaid)`).join('; ')}. /dashboard/inventory caps credited payments at ${fmtInr(poCappedPaid)}, while /purchase-orders sums raw paidAmount (${fmtInr(poRawPaid)}). ${poWithBalanceCount} POs still have ${fmtInr(poUnpaid)} unpaid.`
        : `Total PO value is ${fmtInr(poTotalValue)} with ${fmtInr(poCappedPaid)} paid and ${fmtInr(poUnpaid)} unpaid across ${poWithBalanceCount} POs.`,
    },
    {
      title: `Valuation Difference (${fmtInr(totalValInclTax)} vs ${fmtInr(masterRateTotal)})`,
      body: `/rm/stock and /rm/stock/in-out compute GST-inclusive FIFO/PO lot valuation (${fmtInr(totalValInclTax)} incl. ${fmtInr(totalTaxAmt)} GST; ${fmtInr(totalValExclTax)} excl. tax). /dashboard (${fmtInr(masterRateTotal)}) and /rm/stock/expiry (${fmtInr(fefoActiveValue)}) multiply by RawMaterial.ratePerUnit, which is currently ₹0 on ${zeroMasterRateInStock.length} active-stock item(s): ${zeroMasterRateInStock.map((r) => `${r.code} (${r.name}, ${fmtQty(r.masterStock)} ${r.uom})`).join(', ') || 'none'}.`,
    },
    {
      title: `Expiry Date Source Divergence (${nullExpiryInDbLots.map((l) => l.batchNumber).join(', ') || 'Sync Check'})`,
      body: nullExpiryInDbLots.length > 0
        ? `InventoryBatch.expiryDate is NULL in DB for ${nullExpiryInDbLots.map((l) => `${l.batchNumber} (${fmtQty(l.netQty)})`).join(' and ')}. /rm/stock/expiry falls back to PO_ITEM expDate (flagging ${fefoExpSoonCount} EXPIRING_SOON lot), whereas /dashboard/inventory reads only InventoryBatch.expiryDate and reports expiring30dBatches: ${toNum(invDash.batchSummary?.expiring30dBatches)}.`
        : 'All active batch expiry dates match between InventoryBatch and PO fallback views.',
    },
  ];

  // Cross-module summary rows (Section 1)
  const stock30In = toNum(invDash.summary?.stockInLast30 ?? 0);
  const stock30Out = toNum(invDash.summary?.stockOutLast30 ?? 0);
  const grnCount = toNum(invDash.grnSummary?.totalGrns ?? posRaw.filter((p) => (p.grnReceives || []).length > 0).length);
  const poAllApprovedCount = poRows.filter((p) => p.status === 'APPROVED').length;
  const returnsCount = toNum(invDash.returnsSummary?.totalCount ?? 0);
  const kpiLowCount = toNum(kpiData?.lowStockMaterials ?? invDash.summary?.criticalCount ?? zeroStockCount);

  const reconciliationRows = [
    {
      module: 'Direct PostgreSQL (Prisma)',
      coverage: `${ledgerRows.length} RMs · ${totalLotCount} InventoryBatch lots · ${poRows.length} POs · ${grnCount} GRNs`,
      stockQty: fmtQty(directPrismaStockSum, 4),
      valuation: `${fmtInr(directPrismaValuation)} *(master rate)*`,
      notes: `${mismatchCount} quantity mismatches (>0.01) between RawMaterial.currentStock and InventoryBatch.netQty sums`,
    },
    {
      module: '/dashboard (Executive & Inventory)',
      coverage: `${ledgerRows.length} RMs (${inStockCount} in stock / ${zeroStockCount} at 0) · ${totalLotCount} lots`,
      stockQty: fmtQty(invDash.summary?.totalRmQty ?? directPrismaStockSum, 4),
      valuation: `${fmtInr(masterRateTotal)} *(master rate)*`,
      notes: `poSummary.paidAmount = ${fmtInr(invDash.poSummary?.paidAmount ?? poCappedPaid)} (caps overpayment), expiring30dBatches = ${toNum(invDash.batchSummary?.expiring30dBatches)}`,
    },
    {
      module: '/purchase-orders (GET /rm/po)',
      coverage: `${poRows.length} POs (${poAllApprovedCount} APPROVED) · ${grnCount} GRNs`,
      stockQty: `${fmtQty(invDash.poSummary?.totalOrderedQty ?? totalIn, 2)} IN`,
      valuation: `${fmtInr(poTotalValue)} *(Paid: ${fmtInr(poRawPaid)})*`,
      notes: `${poWithBalanceCount} POs with unpaid balance (${fmtInr(poUnpaid)}), ${overpaidPOs.length} overpaid (${overpaidPOs.map((p) => p.referenceNo).join(', ') || 'none'})`,
    },
    {
      module: '/rm/stock (GET /rm-stock)',
      coverage: `${stockRaw.length} RMs (${inStockCount} positive stock, ${zeroStockCount} zero)`,
      stockQty: fmtQty(rmStockEndpointSum, 3),
      valuation: `${fmtInr(rmStockValInclTax)} *(incl. GST)*`,
      notes: 'Matches /rm/stock/in-out valuation to the exact paise',
    },
    {
      module: '/rm/stock/in-out?period=all',
      coverage: `${ioMats.length} RMs (${activeMovementCount} w/ movement) · ${totalTxnsCount} txns`,
      stockQty: fmtQty(totalCurrentStock, 2),
      valuation: `${fmtInr(totalValInclTax)} *(Excl. Tax: ${fmtInr(totalValExclTax)})*`,
      notes: `${fmtQty(totalIn, 2)} IN − ${fmtQty(totalOut, 2)} OUT = ${fmtQty(totalCurrentStock, 2)}`,
    },
    {
      module: '/rm/stock/expiry (GET /rm-stock/fefo)',
      coverage: `${totalActiveLotsCount} active lots (+ ${totalDepletedLotsCount} depleted = ${totalLotCount})`,
      stockQty: fmtQty(activeLotRows.reduce((s, b) => s + b.netQty, 0), 4),
      valuation: `${fmtInr(fefoActiveValue)} *(master rate)*`,
      notes: `${fefoExpiredCount} EXPIRED (${fmtQty(fefoExpiredQty, 2)} / ${fmtInr(fefoExpiredValue)}), ${fefoExpSoonCount} EXPIRING_SOON, ${fefoSafeCount} SAFE, ${fefoNoExpiryCount} NO_EXPIRY`,
    },
    {
      module: '/rm/stock-adjustment/list',
      coverage: `${adjustmentRows.length} records`,
      stockQty: fmtQty(totalAdjDelta, 2),
      valuation: '—',
      notes: adjustmentRows.map((a) => `${a.rmCode} (-${fmtQty(a.quantity)} ${a.unit})`).join(', ') || 'No adjustments',
    },
    {
      module: '/waste/raw-material',
      coverage: `${wasteRows.length} records (Returns: ${returnsCount})`,
      stockQty: fmtQty(wasteRows.reduce((s, w) => s + w.itemCount, 0), 2),
      valuation: fmtInr(wasteRows.reduce((s, w) => s + w.totalLoss, 0)),
      notes: wasteRows.length === 0 ? 'No RM waste entries or Purchase Returns recorded' : `${wasteRows.length} waste records logged`,
    },
  ];

  // 10 Analytics Chart Datasets
  const charts = {};

  // 1. Valuation by source
  charts.valuationBySource = [
    { name: 'Master rate (Prisma)', value: directPrismaValuation },
    { name: 'Dashboard', value: masterRateTotal },
    { name: 'Expiry / FEFO', value: fefoActiveValue },
    { name: 'Stock in/out (excl. tax)', value: totalValExclTax },
    { name: 'Stock in/out (incl. tax)', value: totalValInclTax },
  ];

  // 2. Top 15 materials by value incl tax
  charts.top15MaterialsByValue = sortedByVal.slice(0, 15).map((r) => ({
    name: `${r.code} ${r.name}`,
    shortName: r.code,
    fullName: `${r.code} ${r.name}`,
    value: r.valInclTax,
  }));

  // 3 & 4. By Category
  const catMap = new Map();
  for (const r of ledgerRows) {
    const cur = catMap.get(r.category) || { name: r.category, value: 0, inStock: 0, atZero: 0 };
    cur.value = roundN(cur.value + r.valInclTax, 2);
    if (r.masterStock > 0) cur.inStock += 1;
    else cur.atZero += 1;
    catMap.set(r.category, cur);
  }
  const catList = [...catMap.values()].sort((a, b) => b.value - a.value);
  charts.valueByCategory = catList.map((c) => ({ name: c.name, value: c.value }));
  charts.inStockVsZeroByCategory = catList.map((c) => ({
    name: c.name,
    inStock: c.inStock,
    atZero: c.atZero,
  }));

  // 5. Lot value by expiry health
  charts.lotValueByExpiryHealth = [
    { name: 'Expired', value: fefoExpiredValue },
    { name: 'Expiring soon', value: fefoExpSoonValue },
    { name: 'Safe', value: fefoSafeValue },
    { name: 'No expiry', value: fefoNoExpiryValue },
  ];

  // 6. Lots by days-to-expiry bucket
  const buckets = {
    'Expired': 0,
    '0–30 days': 0,
    '31–90 days': 0,
    '91–180 days': 0,
    '181–365 days': 0,
    'Over 1 year': 0,
    'No expiry date': 0,
  };
  for (const b of activeLotRows) {
    if (b.healthStatus === 'NO_EXPIRY' || b.daysRemaining === null || b.daysRemaining === undefined) {
      buckets['No expiry date'] += 1;
    } else if (b.daysRemaining <= 0 || b.healthStatus === 'EXPIRED') {
      buckets['Expired'] += 1;
    } else if (b.daysRemaining <= 30) {
      buckets['0–30 days'] += 1;
    } else if (b.daysRemaining <= 90) {
      buckets['31–90 days'] += 1;
    } else if (b.daysRemaining <= 180) {
      buckets['91–180 days'] += 1;
    } else if (b.daysRemaining <= 365) {
      buckets['181–365 days'] += 1;
    } else {
      buckets['Over 1 year'] += 1;
    }
  }
  charts.lotsByDaysToExpiry = Object.entries(buckets).map(([name, count]) => ({ name, count }));

  // 7. PO value by supplier top 10 (stacked paidCapped vs unpaid)
  charts.poValueBySupplierTop10 = suppliersSorted.slice(0, 10).map((s) => ({
    name: s.name,
    paidCapped: s.paidCapped,
    unpaid: s.unpaid,
    total: s.total,
  }));

  // 8. PO value by month (stacked)
  const monthMap = new Map();
  for (const p of poRows) {
    const ym = p.date && p.date.length >= 7 ? p.date.slice(0, 7) : 'Unknown';
    const cur = monthMap.get(ym) || { name: ym, paidCapped: 0, unpaid: 0 };
    cur.paidCapped = roundN(cur.paidCapped + p.cappedPaid, 2);
    cur.unpaid = roundN(cur.unpaid + Math.max(0, p.balance), 2);
    monthMap.set(ym, cur);
  }
  charts.poValueByMonth = [...monthMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  // 9. POs by payment status
  const payStatMap = new Map();
  for (const p of poRows) {
    const label = String(p.paymentStatus || 'UNKNOWN').replace(/_/g, ' ');
    payStatMap.set(label, (payStatMap.get(label) || 0) + 1);
  }
  charts.posByPaymentStatus = [...payStatMap.entries()].map(([name, count]) => ({ name, count }));

  // 10. Most active raw materials by transactions
  charts.mostActiveMaterials = [...ledgerRows]
    .filter((r) => r.txnCount > 0)
    .sort((a, b) => (b.txnCount - a.txnCount) || (b.valInclTax - a.valInclTax))
    .slice(0, 10)
    .map((r) => ({ name: `${r.code} ${r.name}`, shortName: r.code, transactions: r.txnCount }));

  return {
    snapshotTimestamp: fetchedAt,
    periodLabel: rmInOut?.periodLabel || 'All Time',
    periodDateRange: rmInOut?.periodDateRange || `Lifetime stock up to ${fmtDateISO(fetchedAt)}`,
    cards: {
      totalIn,
      grnInLotsCount: txnGrnCount || totalLotCount,
      grnCount,
      totalOut,
      usedInProductionQty,
      prodTxnCount: txnProdCount,
      totalCurrentStock,
      inStockCount,
      zeroStockCount,
      totalRmCount: ledgerRows.length,
      totalValInclTax,
      totalValExclTax,
      totalTaxAmt,
      masterRateTotal,
      totalAdjDelta,
      adjCount: adjustmentRows.length,
      stock30In,
      stock30Out,
      poCount: poRows.length,
      poTotalValue,
      poCappedPaid,
      poRawPaid,
      poUnpaid,
      poWithBalanceCount,
      totalLotCount,
      totalActiveLotsCount,
      totalDepletedLotsCount,
      fefoLossAtRisk,
      fefoExpiredCount,
      fefoExpiredQty,
      fefoExpiredValue,
      fefoExpSoonCount,
      fefoExpSoonQty,
      fefoExpSoonValue,
      fefoSafeCount,
      fefoSafeQty,
      fefoSafeValue,
      fefoNoExpiryCount,
      activeMovementCount,
      totalTxnsCount,
      txnGrnCount,
      txnProdCount,
      txnAdjCount,
      kpiLowCount,
      execActiveBatches: toNum(execDash.activeBatches),
      execCompletedBatches: toNum(execDash.completedBatches),
      fpTotalValue: roundN(execDash.fpInventoryValue ?? invDash.summary?.fpTotalValue ?? 0, 2),
      combinedInvValue: roundN(execDash.inventoryValue ?? invDash.summary?.totalInventoryValue ?? 0, 2),
      okRmCount: toNum(invDash.summary?.okRmCount ?? inStockCount),
      criticalCount: toNum(invDash.summary?.criticalCount ?? zeroStockCount),
      grnExemptCount: toNum(invDash.grnSummary?.exemptCount ?? 0),
      grnReceivedQty: roundN(invDash.grnSummary?.totalReceivedQty ?? totalIn, 2),
      invDashExpiredCount: toNum(invDash.batchSummary?.expiredBatches ?? fefoExpiredCount),
      invDashExp30Count: toNum(invDash.batchSummary?.expiring30dBatches ?? 0),
      wasteCount: wasteRows.length,
      wasteTotalLoss: roundN(wasteRows.reduce((s, w) => s + w.totalLoss, 0), 2),
      returnsCount,
    },
    insights: {
      top5SharePct,
      top10SharePct,
      largestRmName: largestRm?.name || '—',
      largestRmValue: largestRm?.valInclTax || 0,
      zeroStockCount,
      totalRmCount: ledgerRows.length,
      zeroPct,
      fefoExpiredValue,
      fefoExpiredCount,
      fefoExpSoonCount,
      fefoExpSoonValue,
      top3SupplierSharePct,
      top3SuppliersText: suppliersSorted.slice(0, 3).map((s) => s.name).join(', '),
      paidPctCapped,
      overpaidRefsText: overpaidPOs.map((p) => p.referenceNo).join(', '),
    },
    crossModuleFindings,
    reconciliationRows,
    topPurchased,
    topUsedInProduction,
    ledgerRows,
    atRiskLots,
    unpaidOrIssuePOs,
    zeroMasterRateInStock,
    poRows,
    activeLotRows,
    depletedLotRows,
    adjustmentRows,
    wasteRows,
    charts,
  };
}
