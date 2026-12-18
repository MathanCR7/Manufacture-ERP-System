/**
 * Resolves quotation response line items against live Raw Material & Non-Inventory
 * catalog items and system UOMs when converting an RFQ response to a Direct Purchase Order.
 */

export function buildInitBatchName(name) {
  const clean = String(name || 'RM')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 24);
  return `BATCH-${clean || 'RM'}-001`;
}

export function findCatalogItemForQuotedItem(quotedItem = {}, purchasableItems = []) {
  if (!Array.isArray(purchasableItems) || purchasableItems.length === 0) return null;

  const targetId = String(quotedItem.materialId || quotedItem.rmId || quotedItem.id || '').trim();
  const targetCode = String(quotedItem.materialCode || quotedItem.rmCode || quotedItem.code || '')
    .trim()
    .toLowerCase();
  const targetName = String(quotedItem.materialName || quotedItem.rmName || quotedItem.name || '')
    .trim()
    .toLowerCase();
  const targetType = quotedItem.itemType ? String(quotedItem.itemType).toUpperCase() : '';

  const typeMatches = (candidate) =>
    !targetType || String(candidate.itemType || 'RAW_MATERIAL').toUpperCase() === targetType;

  // 1. Exact ID match
  if (targetId) {
    const byId = purchasableItems.find((p) => String(p.id) === targetId);
    if (byId) return byId;
  }

  // 2. Exact code match (prefer matching itemType first)
  if (targetCode) {
    const byCodeTyped = purchasableItems.find(
      (p) => typeMatches(p) && String(p.code || '').trim().toLowerCase() === targetCode
    );
    if (byCodeTyped) return byCodeTyped;

    const byCodeAny = purchasableItems.find(
      (p) => String(p.code || '').trim().toLowerCase() === targetCode
    );
    if (byCodeAny) return byCodeAny;
  }

  // 3. Exact name match (prefer matching itemType first)
  if (targetName) {
    const byNameTyped = purchasableItems.find(
      (p) => typeMatches(p) && String(p.name || '').trim().toLowerCase() === targetName
    );
    if (byNameTyped) return byNameTyped;

    const byNameAny = purchasableItems.find(
      (p) => String(p.name || '').trim().toLowerCase() === targetName
    );
    if (byNameAny) return byNameAny;
  }

  return null;
}

export function resolveUomForQuotedItem(quotedItem = {}, catalogItem = null, allUoms = []) {
  const candidates = [
    quotedItem.uomId,
    quotedItem.unit,
    quotedItem.uom,
    quotedItem.displayUom,
    catalogItem?.unitId,
    catalogItem?.displayUom,
    catalogItem?.consumptionUnit,
  ].filter((v) => v !== undefined && v !== null && String(v).trim() !== '');

  const uomList = Array.isArray(allUoms) ? allUoms : [];

  for (const cand of candidates) {
    const norm = String(cand).trim().toLowerCase();
    const byId = uomList.find((u) => String(u.id) === String(cand));
    if (byId) {
      return {
        uomId: byId.id,
        uomLabel: String(byId.abbreviation || byId.name || norm).toUpperCase(),
      };
    }
    const exactMatch = uomList.find(
      (u) =>
        String(u.abbreviation || '').trim().toLowerCase() === norm ||
        String(u.name || '').trim().toLowerCase() === norm
    );
    if (exactMatch) {
      return {
        uomId: exactMatch.id,
        uomLabel: String(exactMatch.abbreviation || exactMatch.name || norm).toUpperCase(),
      };
    }
  }

  for (const cand of candidates) {
    const norm = String(cand).trim().toLowerCase();
    const partial = uomList.find((u) => {
      const abbr = String(u.abbreviation || '').trim().toLowerCase();
      const nm = String(u.name || '').trim().toLowerCase();
      return (abbr && (abbr.includes(norm) || norm.includes(abbr))) || (nm && (nm.includes(norm) || norm.includes(nm)));
    });
    if (partial) {
      return {
        uomId: partial.id,
        uomLabel: String(partial.abbreviation || partial.name || norm).toUpperCase(),
      };
    }
  }

  const fallbackLabel = String(candidates[0] || 'units').trim().toUpperCase();
  return {
    uomId: '',
    uomLabel: fallbackLabel || 'UNITS',
  };
}

export function resolveGstForQuotedItem(quotedItem = {}, catalogItem = null) {
  if (quotedItem.gstApplicable === false) {
    return { gstApplicable: false, gstPercentage: 0 };
  }

  const candidateRates = [
    quotedItem.gstPercentage,
    quotedItem.gstRate,
    quotedItem.gstPercent,
    quotedItem.taxRate,
    catalogItem?.gstPercentage,
    catalogItem?.gstRate,
    catalogItem?.taxRate,
  ];

  for (const raw of candidateRates) {
    if (raw !== undefined && raw !== null && raw !== '') {
      const num = Number(raw);
      if (Number.isFinite(num) && num >= 0) {
        return { gstApplicable: true, gstPercentage: num };
      }
    }
  }

  return { gstApplicable: true, gstPercentage: 18 };
}

export function resolveQuotationPrefillItems(qItems = [], purchasableItems = [], allUoms = []) {
  if (!Array.isArray(qItems) || qItems.length === 0) return [];

  return qItems.map((item, idx) => {
    const catalogItem = findCatalogItemForQuotedItem(item, purchasableItems);

    const resolvedId =
      catalogItem?.id ||
      item.materialId ||
      item.rmId ||
      item.id ||
      `qitem-${idx}`;

    const resolvedCode =
      catalogItem?.code ||
      item.materialCode ||
      item.rmCode ||
      item.code ||
      'ITEM';

    const resolvedName =
      catalogItem?.name ||
      item.materialName ||
      item.rmName ||
      item.name ||
      'Quoted Item';

    const resolvedItemType =
      catalogItem?.itemType ||
      item.itemType ||
      'RAW_MATERIAL';

    const resolvedCategory =
      catalogItem?.categoryName ||
      catalogItem?.category?.name ||
      (typeof catalogItem?.category === 'string' ? catalogItem.category : '') ||
      item.category ||
      (resolvedItemType === 'NON_INVENTORY' ? 'Non-Inventory' : 'General');

    const { uomId, uomLabel } = resolveUomForQuotedItem(item, catalogItem, allUoms);
    const { gstApplicable, gstPercentage } = resolveGstForQuotedItem(item, catalogItem);

    const qty = Number(item.quantity || 1);
    const price = Number(item.unitPrice ?? item.rate ?? 0);
    const baseBatch = buildInitBatchName(resolvedName);
    const hasExplicitBatches = Array.isArray(item.batches) && item.batches.length > 0;

    const batches = hasExplicitBatches
      ? item.batches
      : [
          {
            id: `b-${resolvedId}-${idx + 1}`,
            batchNumber: baseBatch,
            quantity: qty,
            batchQuantity: qty,
            weight: item.weight || '',
            mfgBatchNo: item.mfgBatchNo || '',
            mfgDate: item.mfgDate || '',
            expDate: item.expDate || '',
          },
        ];

    return {
      id: resolvedId,
      rmId: resolvedCode,
      name: resolvedName,
      itemType: resolvedItemType,
      category: resolvedCategory,
      baseBatchNumber: baseBatch,
      batchNumber: batches[0]?.batchNumber || baseBatch,
      batchQuantity: qty,
      weight: item.weight || '',
      mfgBatchNo: item.mfgBatchNo || '',
      mfgDate: item.mfgDate || '',
      expDate: item.expDate || '',
      batches,
      hasExplicitBatches,
      quantity: qty,
      unitPrice: price,
      subtotal: Math.round(qty * price * 100) / 100,
      uomLabel,
      uomId,
      gstApplicable,
      gstPercentage,
      gstPercent: gstPercentage,
      labTestRequired: item.labTestRequired !== undefined ? Boolean(item.labTestRequired) : false,
    };
  });
}
