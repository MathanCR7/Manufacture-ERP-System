/**
 * Utilities for grouping, color-coding, filtering, and sorting the Clean Sheet
 * Section 2 Detailed Raw Material Consumption & Lot Traceability Ledger.
 */

export const DAY_COLOR_PALETTE = [
  {
    name: 'indigo',
    badgeCls: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-900/60 dark:text-indigo-200 dark:border-indigo-700',
    pillCls: 'bg-indigo-600 text-white border-indigo-700',
    dotCls: 'bg-indigo-600',
    leftBorderCls: 'border-l-4 border-l-indigo-500',
    rowTintCls: 'bg-indigo-50/25 dark:bg-indigo-950/20',
  },
  {
    name: 'amber',
    badgeCls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/60 dark:text-amber-200 dark:border-amber-700',
    pillCls: 'bg-amber-600 text-white border-amber-700',
    dotCls: 'bg-amber-500',
    leftBorderCls: 'border-l-4 border-l-amber-500',
    rowTintCls: 'bg-amber-50/25 dark:bg-amber-950/20',
  },
  {
    name: 'emerald',
    badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/60 dark:text-emerald-200 dark:border-emerald-700',
    pillCls: 'bg-emerald-600 text-white border-emerald-700',
    dotCls: 'bg-emerald-600',
    leftBorderCls: 'border-l-4 border-l-emerald-500',
    rowTintCls: 'bg-emerald-50/25 dark:bg-emerald-950/20',
  },
  {
    name: 'purple',
    badgeCls: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-900/60 dark:text-purple-200 dark:border-purple-700',
    pillCls: 'bg-purple-600 text-white border-purple-700',
    dotCls: 'bg-purple-600',
    leftBorderCls: 'border-l-4 border-l-purple-500',
    rowTintCls: 'bg-purple-50/25 dark:bg-purple-950/20',
  },
  {
    name: 'rose',
    badgeCls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-900/60 dark:text-rose-200 dark:border-rose-700',
    pillCls: 'bg-rose-600 text-white border-rose-700',
    dotCls: 'bg-rose-600',
    leftBorderCls: 'border-l-4 border-l-rose-500',
    rowTintCls: 'bg-rose-50/25 dark:bg-rose-950/20',
  },
  {
    name: 'cyan',
    badgeCls: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-900/60 dark:text-cyan-200 dark:border-cyan-700',
    pillCls: 'bg-cyan-600 text-white border-cyan-700',
    dotCls: 'bg-cyan-600',
    leftBorderCls: 'border-l-4 border-l-cyan-500',
    rowTintCls: 'bg-cyan-50/25 dark:bg-cyan-950/20',
  },
];

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const round4 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;

/**
 * Return a consistent visual color theme for a production day number (1-indexed).
 */
export function getDayColorTheme(dayNo) {
  const idx = Math.max(0, (Math.floor(Number(dayNo) || 1) - 1)) % DAY_COLOR_PALETTE.length;
  return DAY_COLOR_PALETTE[idx];
}

/**
 * Derive a deterministic key identifying a unique raw material across days and products.
 */
export function normalizeRmGroupKey(row = {}) {
  const rawId = row.rawMaterialId ? `ID:${String(row.rawMaterialId).trim()}` : '';
  if (rawId) return rawId;
  const code = String(row.rawMaterialCode || '').trim().toUpperCase();
  const name = String(row.rawMaterialName || '').trim().toUpperCase();
  if (code || name) return `RM:${code}::${name}`;
  return `ROW:${String(row.id || '')}`;
}

function compareText(a, b, dir = 'asc') {
  const cmp = String(a || '').localeCompare(String(b || ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  return dir === 'desc' ? -cmp : cmp;
}

function compareNum(a, b, dir = 'asc') {
  const diff = Number(a || 0) - Number(b || 0);
  return dir === 'desc' ? -diff : diff;
}

function parseSortableTimestamp(dateVal) {
  if (!dateVal) return Number.MAX_SAFE_INTEGER;
  const ms = new Date(dateVal).getTime();
  return Number.isNaN(ms) ? Number.MAX_SAFE_INTEGER : ms;
}

/**
 * Extract unique Material Type options present in the ledger lines plus defaults.
 */
export function getMaterialTypeOptions(rows = []) {
  const mixCount = rows.filter((r) => r?.isMix).length;
  const packingCount = rows.filter((r) => !r?.isMix).length;
  return [
    { id: 'ALL', label: 'All Material Types', count: rows.length },
    { id: 'ADDED', label: 'Product Additive / Flavor', count: mixCount },
    { id: 'PACKING', label: 'Packaging & Assembly', count: packingCount },
  ];
}

/**
 * Group Detailed Ledger rows by unique Raw Material, aggregating quantities (per UOM),
 * cost, distinct lots, target products, and color-coded multi-day spans.
 */
export function buildGroupedUniqueRmLedger(rows = []) {
  const groupMap = new Map();

  rows.forEach((row, idx) => {
    const groupKey = normalizeRmGroupKey(row);
    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        groupKey,
        rawMaterialId: row.rawMaterialId || null,
        rawMaterialCode: row.rawMaterialCode || '—',
        rawMaterialName: row.rawMaterialName || 'Raw Material',
        rows: [],
      });
    }
    groupMap.get(groupKey).rows.push({
      ...row,
      _origIdx: idx,
      dayTheme: getDayColorTheme(row.dayNo),
    });
  });

  const groups = [];
  groupMap.forEach((entry) => {
    const sortedRows = [...entry.rows].sort((a, b) => {
      const dayDiff = Number(a.dayNo || 0) - Number(b.dayNo || 0);
      if (dayDiff !== 0) return dayDiff;
      const seqDiff = Number(a.seq ?? a._origIdx) - Number(b.seq ?? b._origIdx);
      if (seqDiff !== 0) return seqDiff;
      return compareText(a.usedFor, b.usedFor, 'asc');
    });

    const uomMap = new Map();
    const dayMap = new Map();
    const lotSet = new Set();
    const productSet = new Set();
    const typeSet = new Set();
    let totalCost = 0;
    let earliestExpiry = null;
    let earliestExpiryTs = Number.MAX_SAFE_INTEGER;
    let firstDayNo = Number.MAX_SAFE_INTEGER;
    let firstDateTs = Number.MAX_SAFE_INTEGER;

    sortedRows.forEach((r) => {
      const qty = Number(r.consumedQty || 0);
      const uomKey = String(r.uom || 'unit').trim();
      const normUomKey = uomKey.toLowerCase();
      if (!uomMap.has(normUomKey)) {
        uomMap.set(normUomKey, { uom: uomKey, qty: 0 });
      }
      uomMap.get(normUomKey).qty = round4(uomMap.get(normUomKey).qty + qty);

      totalCost += Number(r.totalCost || 0);

      const dNo = Number(r.dayNo || 1);
      if (dNo < firstDayNo) firstDayNo = dNo;
      const dTs = parseSortableTimestamp(r.productionDate);
      if (dTs < firstDateTs) firstDateTs = dTs;

      if (!dayMap.has(dNo)) {
        dayMap.set(dNo, {
          dayNo: dNo,
          dayLabel: r.dayLabel || `Day ${dNo}`,
          productionDate: r.productionDate || null,
          dayBatchCode: r.dayBatchCode || '—',
          count: 0,
          colorTheme: getDayColorTheme(dNo),
        });
      }
      dayMap.get(dNo).count += 1;

      if (r.lotBatchNo) lotSet.add(String(r.lotBatchNo).trim());
      if (r.usedFor) {
        productSet.add(`${r.usedFor}::${r.productBatchNo || ''}`);
      }
      if (r.sourceCategory) typeSet.add(r.sourceCategory);

      if (r.expiryDate) {
        const expTs = parseSortableTimestamp(r.expiryDate);
        if (expTs < earliestExpiryTs) {
          earliestExpiryTs = expTs;
          earliestExpiry = r.expiryDate;
        }
      }
    });

    const uomTotals = Array.from(uomMap.values());
    const hasMixedUom = uomTotals.length > 1;
    const primaryQty = uomTotals.length > 0 ? uomTotals[0].qty : 0;
    const primaryUom = uomTotals.length > 0 ? uomTotals[0].uom : '';
    const roundedTotalCost = round2(totalCost);

    let effectiveRate = null;
    if (!hasMixedUom) {
      const rates = sortedRows.map((r) => Number(r.unitRate || 0));
      const allSameRate = rates.length > 0 && rates.every((v) => Math.abs(v - rates[0]) < 0.005);
      if (allSameRate) {
        effectiveRate = { rate: round2(rates[0]), uom: primaryUom, isWeighted: false };
      } else if (primaryQty > 0) {
        effectiveRate = { rate: round2(roundedTotalCost / primaryQty), uom: primaryUom, isWeighted: true };
      }
    }

    const materialTypes = Array.from(typeSet);
    const hasMix = sortedRows.some((r) => Boolean(r.isMix));
    const hasPacking = sortedRows.some((r) => !r.isMix);
    const primaryMaterialType = materialTypes.length === 1
      ? materialTypes[0]
      : (hasMix && hasPacking ? 'Mixed (Additive + Packing)' : (materialTypes[0] || 'Raw Material'));

    groups.push({
      groupKey: entry.groupKey,
      rawMaterialId: entry.rawMaterialId,
      rawMaterialCode: entry.rawMaterialCode,
      rawMaterialName: entry.rawMaterialName,
      rows: sortedRows,
      usageCount: sortedRows.length,
      uomTotals,
      hasMixedUom,
      primaryQty,
      primaryUom,
      totalCost: roundedTotalCost,
      effectiveRate,
      daySummaries: Array.from(dayMap.values()).sort((a, b) => a.dayNo - b.dayNo),
      firstDayNo: firstDayNo === Number.MAX_SAFE_INTEGER ? 1 : firstDayNo,
      firstDateTs,
      lotCount: lotSet.size,
      uniqueLots: Array.from(lotSet),
      productCount: productSet.size,
      materialTypes,
      hasMix,
      hasPacking,
      primaryMaterialType,
      earliestExpiry,
    });
  });

  return groups;
}

/**
 * Sort grouped unique RM entries and optionally reorder child usage rows inside each group.
 */
export function sortGroupedRmLedger(groups = [], sortBy = 'rmCode', sortDir = 'asc') {
  const dir = sortDir === 'desc' ? 'desc' : 'asc';

  return [...groups]
    .map((g) => {
      let sortedChildRows = g.rows;
      if (sortBy === 'consumedQty') {
        sortedChildRows = [...g.rows].sort((a, b) => compareNum(a.consumedQty, b.consumedQty, dir));
      } else if (sortBy === 'totalCost') {
        sortedChildRows = [...g.rows].sort((a, b) => compareNum(a.totalCost, b.totalCost, dir));
      } else if (sortBy === 'dayDate') {
        sortedChildRows = [...g.rows].sort((a, b) => {
          const dDiff = compareNum(a.dayNo, b.dayNo, dir);
          if (dDiff !== 0) return dDiff;
          return compareNum(a.seq ?? a._origIdx, b.seq ?? b._origIdx, dir);
        });
      } else if (sortBy === 'materialType') {
        sortedChildRows = [...g.rows].sort((a, b) => compareText(a.sourceCategory, b.sourceCategory, dir));
      }
      return sortedChildRows === g.rows ? g : { ...g, rows: sortedChildRows };
    })
    .sort((a, b) => {
      let cmp;
      switch (sortBy) {
        case 'rmName':
          cmp = compareText(a.rawMaterialName, b.rawMaterialName, dir);
          break;
        case 'consumedQty':
          cmp = compareNum(a.primaryQty, b.primaryQty, dir);
          break;
        case 'totalCost':
          cmp = compareNum(a.totalCost, b.totalCost, dir);
          break;
        case 'materialType':
          cmp = compareText(a.primaryMaterialType, b.primaryMaterialType, dir);
          break;
        case 'usageCount':
          cmp = compareNum(a.usageCount, b.usageCount, dir);
          break;
        case 'dayDate':
          cmp = compareNum(a.firstDayNo, b.firstDayNo, dir) || compareNum(a.firstDateTs, b.firstDateTs, dir);
          break;
        case 'rmCode':
        default:
          cmp = compareText(a.rawMaterialCode, b.rawMaterialCode, dir);
          break;
      }
      if (cmp !== 0) return cmp;
      return compareText(a.rawMaterialCode, b.rawMaterialCode, 'asc');
    });
}
