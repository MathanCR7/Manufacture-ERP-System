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
    accentRgb: [79, 70, 229],
    tintRgb: [238, 242, 255],
    badgeBgRgb: [224, 231, 255],
    badgeTextRgb: [55, 48, 163],
  },
  {
    name: 'amber',
    badgeCls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/60 dark:text-amber-200 dark:border-amber-700',
    pillCls: 'bg-amber-600 text-white border-amber-700',
    dotCls: 'bg-amber-500',
    leftBorderCls: 'border-l-4 border-l-amber-500',
    rowTintCls: 'bg-amber-50/25 dark:bg-amber-950/20',
    accentRgb: [217, 119, 6],
    tintRgb: [255, 251, 235],
    badgeBgRgb: [254, 243, 199],
    badgeTextRgb: [146, 64, 14],
  },
  {
    name: 'emerald',
    badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/60 dark:text-emerald-200 dark:border-emerald-700',
    pillCls: 'bg-emerald-600 text-white border-emerald-700',
    dotCls: 'bg-emerald-600',
    leftBorderCls: 'border-l-4 border-l-emerald-500',
    rowTintCls: 'bg-emerald-50/25 dark:bg-emerald-950/20',
    accentRgb: [5, 150, 105],
    tintRgb: [236, 253, 245],
    badgeBgRgb: [209, 250, 229],
    badgeTextRgb: [6, 95, 70],
  },
  {
    name: 'purple',
    badgeCls: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-900/60 dark:text-purple-200 dark:border-purple-700',
    pillCls: 'bg-purple-600 text-white border-purple-700',
    dotCls: 'bg-purple-600',
    leftBorderCls: 'border-l-4 border-l-purple-500',
    rowTintCls: 'bg-purple-50/25 dark:bg-purple-950/20',
    accentRgb: [147, 51, 234],
    tintRgb: [250, 245, 255],
    badgeBgRgb: [243, 232, 255],
    badgeTextRgb: [107, 33, 168],
  },
  {
    name: 'rose',
    badgeCls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-900/60 dark:text-rose-200 dark:border-rose-700',
    pillCls: 'bg-rose-600 text-white border-rose-700',
    dotCls: 'bg-rose-600',
    leftBorderCls: 'border-l-4 border-l-rose-500',
    rowTintCls: 'bg-rose-50/25 dark:bg-rose-950/20',
    accentRgb: [225, 29, 72],
    tintRgb: [255, 241, 242],
    badgeBgRgb: [255, 228, 230],
    badgeTextRgb: [159, 18, 57],
  },
  {
    name: 'cyan',
    badgeCls: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-900/60 dark:text-cyan-200 dark:border-cyan-700',
    pillCls: 'bg-cyan-600 text-white border-cyan-700',
    dotCls: 'bg-cyan-600',
    leftBorderCls: 'border-l-4 border-l-cyan-500',
    rowTintCls: 'bg-cyan-50/25 dark:bg-cyan-950/20',
    accentRgb: [8, 145, 178],
    tintRgb: [236, 254, 255],
    badgeBgRgb: [207, 250, 254],
    badgeTextRgb: [21, 94, 117],
  },
];

const PLACEHOLDER_CODES = new Set(['', 'FP', '-', '—', 'N/A', 'NULL', 'UNDEFINED']);

export function isPlaceholderProductCode(code) {
  const normalized = String(code ?? '').trim().toUpperCase();
  return PLACEHOLDER_CODES.has(normalized);
}

const cleanText = (val) => {
  if (val === null || val === undefined) return '';
  const str = String(val).trim();
  if (!str || str === '-' || str === '—' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') {
    return '';
  }
  return str;
};

/**
 * Extract normalized product code, category, and subcategory from any catalog, batch, or output record.
 */
export function extractProductMeta(item = {}) {
  if (!item || typeof item !== 'object') {
    return {
      productId: '',
      productName: '',
      productCode: '',
      productCategory: '',
      productSubcategory: '',
    };
  }
  const nestedProd = (item.product && typeof item.product === 'object') ? item.product : null;
  const specs = (item.specifications && typeof item.specifications === 'object')
    ? item.specifications
    : ((item.product_specifications && typeof item.product_specifications === 'object')
        ? item.product_specifications
        : ((nestedProd?.specifications && typeof nestedProd.specifications === 'object') ? nestedProd.specifications : {}));

  const productId = cleanText(item.productId || item.product_id || nestedProd?.id || (!item.rawMaterialId && item.id));
  const productName = cleanText(
    item.productName || item.product_name || item.usedFor || item.name || nestedProd?.name || nestedProd?.productName
  );
  const rawCode = cleanText(
    item.productCode || item.product_code || item.code || nestedProd?.code || nestedProd?.productCode
  );
  const productCode = isPlaceholderProductCode(rawCode) ? '' : rawCode;

  const productCategory = cleanText(
    item.productCategory ||
    item.product_category ||
    item.categoryName ||
    item.category_name ||
    (typeof item.category === 'string' ? item.category : item.category?.name) ||
    nestedProd?.categoryName ||
    (typeof nestedProd?.category === 'string' ? nestedProd.category : nestedProd?.category?.name) ||
    specs.group ||
    item.categoryPathText ||
    item.category_path_text ||
    item.product_category_path
  );

  const productSubcategory = cleanText(
    item.productSubcategory ||
    item.product_subcategory ||
    item.subCategoryName ||
    item.subcategoryName ||
    item.subcategory_name ||
    (typeof item.subcategory === 'string' ? item.subcategory : item.subcategory?.name) ||
    (typeof item.subCategory === 'string' ? item.subCategory : item.subCategory?.name) ||
    nestedProd?.subcategoryName ||
    nestedProd?.subCategoryName ||
    (typeof nestedProd?.subcategory === 'string' ? nestedProd.subcategory : nestedProd?.subcategory?.name) ||
    specs.category ||
    specs.series
  );

  return {
    productId,
    productName,
    productCode,
    productCategory,
    productSubcategory,
  };
}

/**
 * Build a fast ID / Code / Name lookup index from finished product catalogs and batch records.
 */
export function buildProductCatalogLookup(sources = []) {
  const byId = new Map();
  const byCode = new Map();
  const byName = new Map();

  const mergeEntry = (existing, incoming) => ({
    productId: existing?.productId || incoming.productId,
    productName: existing?.productName || incoming.productName,
    productCode: !isPlaceholderProductCode(existing?.productCode) ? existing.productCode : incoming.productCode,
    productCategory: existing?.productCategory || incoming.productCategory,
    productSubcategory: existing?.productSubcategory || incoming.productSubcategory,
  });

  const register = (raw) => {
    if (!raw || typeof raw !== 'object') return;
    const meta = extractProductMeta(raw);
    if (!meta.productId && !meta.productCode && !meta.productName) return;

    if (meta.productId) {
      byId.set(meta.productId, mergeEntry(byId.get(meta.productId), meta));
    }
    if (!isPlaceholderProductCode(meta.productCode)) {
      const codeKey = meta.productCode.toUpperCase();
      byCode.set(codeKey, mergeEntry(byCode.get(codeKey), meta));
    }
    if (meta.productName) {
      const nameKey = meta.productName.toLowerCase();
      byName.set(nameKey, mergeEntry(byName.get(nameKey), meta));
    }
  };

  (Array.isArray(sources) ? sources : [sources]).forEach((src) => {
    if (Array.isArray(src)) src.forEach(register);
    else register(src);
  });

  return { byId, byCode, byName };
}

/**
 * Resolve productCode, productCategory, and productSubcategory for any output or RM row.
 */
export function resolveCleanSheetProductMeta(item = {}, lookup = null) {
  const own = extractProductMeta(item);
  const byIdHit = (lookup?.byId && own.productId) ? lookup.byId.get(own.productId) : null;
  const byCodeHit = (lookup?.byCode && own.productCode) ? lookup.byCode.get(own.productCode.toUpperCase()) : null;
  const byNameHit = (lookup?.byName && own.productName) ? lookup.byName.get(own.productName.toLowerCase()) : null;
  const matched = byIdHit || byCodeHit || byNameHit || null;

  const productCode = !isPlaceholderProductCode(own.productCode)
    ? own.productCode
    : (!isPlaceholderProductCode(matched?.productCode) ? matched.productCode : '');
  const productCategory = own.productCategory || matched?.productCategory || '';
  const productSubcategory = own.productSubcategory || matched?.productSubcategory || '';
  const categoryDisplay = (
    productCategory &&
    productSubcategory &&
    productSubcategory.toLowerCase() !== productCategory.toLowerCase()
  )
    ? `${productCategory} • ${productSubcategory}`
    : (productCategory || productSubcategory);

  return {
    productCode,
    productCategory,
    productSubcategory,
    categoryDisplay,
  };
}

/**
 * Format compact "CODE • Category" string for subtitles, badges, and PDF cells.
 */
export function formatProductCodeCategoryLabel(meta = {}) {
  const code = !isPlaceholderProductCode(meta.productCode) ? String(meta.productCode).trim() : '';
  const cat = cleanText(meta.productCategory || meta.categoryDisplay);
  if (code && cat) return `${code} • ${cat}`;
  return code || cat || '';
}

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
    const productMetaMap = new Map();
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
        const pMetaKey = String(r.productId || r.productCode || r.usedFor).trim().toLowerCase();
        if (!productMetaMap.has(pMetaKey)) {
          productMetaMap.set(pMetaKey, {
            productId: r.productId || null,
            productName: r.usedFor,
            productCode: !isPlaceholderProductCode(r.productCode) ? r.productCode : '',
            productCategory: r.productCategory || '',
            productSubcategory: r.productSubcategory || '',
          });
        }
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
      productsSummary: Array.from(productMetaMap.values()),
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

/**
 * Flatten grouped unique RM ledger into Section 2 PDF rows matching the Clean Sheet UI hierarchy:
 *  - Group header row per unique Raw Material (summary qty, rate, cost, days, target products w/ code & category)
 *  - Indented child usage rows color-coded by production Day
 */
export function buildGroupedRmPdfTableRows(groupedRmLedger = [], options = {}) {
  const {
    canViewCost = true,
    formatQty = (qty, uom) => `${Number(qty || 0).toFixed(2)} ${uom || ''}`.trim(),
    formatDate = (d) => (d ? String(d).slice(0, 10) : '-'),
    formatExpiry = (d) => (d ? formatDate(d) : '-'),
    formatIndian = (v, dec = 2) => Number(v || 0).toFixed(dec),
    safeText = (v, fb = '-') => (cleanText(v) || fb),
  } = options;

  const pdfRows = [];

  (Array.isArray(groupedRmLedger) ? groupedRmLedger : []).forEach((group) => {
    const dayBadgesText = (group.daySummaries || [])
      .map((ds) => `Day ${ds.dayNo}`)
      .join(', ');

    const qtySummaryText = group.hasMixedUom
      ? (group.uomTotals || []).map((ut) => formatQty(ut.qty, ut.uom)).join('\n')
      : formatQty(group.primaryQty, group.primaryUom);

    const productNamesPreview = (group.productsSummary || [])
      .map((p) => {
        const metaTag = formatProductCodeCategoryLabel(p);
        return metaTag ? `${p.productName} (${metaTag})` : p.productName;
      })
      .join(', ');

    const groupRateText = group.effectiveRate
      ? `Rs.${formatIndian(group.effectiveRate.rate, 2)} / ${group.effectiveRate.uom}${group.effectiveRate.isWeighted ? ' (Avg)' : ''}`
      : 'Mixed';

    const primaryDayAccent = group.daySummaries?.[0]?.colorTheme?.accentRgb || [79, 70, 229];

    pdfRows.push({
      _isGroupHeader: true,
      _rowBg: [241, 245, 249],
      _leftBorderColor: primaryDayAccent,
      rmCodeDay: `${safeText(group.rawMaterialCode, '-')}\n${dayBadgesText || '-'}`,
      rmNameLot: `${safeText(group.rawMaterialName, 'Raw Material')}\n${group.usageCount} Usage${group.usageCount !== 1 ? 's' : ''} • ${group.lotCount} Lot${group.lotCount !== 1 ? 's' : ''}`,
      usedFor: `${group.productCount} Target Product${group.productCount !== 1 ? 's' : ''}\n${safeText(productNamesPreview, '-')}`,
      qty: qtySummaryText,
      expiry: group.earliestExpiry ? formatExpiry(group.earliestExpiry) : '-',
      materialType: safeText(group.primaryMaterialType, 'Raw Material'),
      rate: canViewCost ? groupRateText : '-',
      total: canViewCost ? `Rs.${formatIndian(group.totalCost, 2)}` : '-',
    });

    (group.rows || []).forEach((row) => {
      const dayTheme = row.dayTheme || getDayColorTheme(row.dayNo);
      const codeAndCat = formatProductCodeCategoryLabel(row);
      const batchLine = `Batch: ${safeText(row.productBatchNo || row.dayBatchCode, '-')}`;
      const productSub = codeAndCat ? `${codeAndCat} | ${batchLine}` : batchLine;
      const dayText = `${safeText(row.dayLabel, `Day ${row.dayNo || 1}`)} • ${formatDate(row.productionDate)}\nDay Batch: ${safeText(row.dayBatchCode, '-')}`;

      pdfRows.push({
        _isChildRow: true,
        _rowBg: dayTheme.tintRgb,
        _leftBorderColor: dayTheme.accentRgb,
        rmCodeDay: dayText,
        rmNameLot: `-> ${safeText(row.lotBatchNo, 'BATCH-DIRECT')}`,
        usedFor: `${safeText(row.usedFor, 'Finished Product')}\n${productSub}`,
        qty: formatQty(row.consumedQty, row.uom),
        expiry: row.expiryDate ? formatExpiry(row.expiryDate) : '-',
        materialType: safeText(row.sourceCategory, row.isMix ? 'Product Additive' : 'Packaging & Assembly'),
        rate: canViewCost ? `Rs.${formatIndian(row.unitRate, 2)} / ${safeText(row.uom, 'pcs')}` : '-',
        total: canViewCost ? `Rs.${formatIndian(row.totalCost, 2)}` : '-',
      });
    });
  });

  return pdfRows;
}
