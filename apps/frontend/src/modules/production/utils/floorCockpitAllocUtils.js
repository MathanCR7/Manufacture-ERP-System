/**
 * Pure allocation-replacement & state-migration helpers for ProductionFloorCockpitModal.
 * Extracted for deterministic behavior and zero-side-effect unit testing.
 */

/**
 * Replaces ONLY the product identity fields on `allocations[targetIndex]`,
 * preserving all allocatedBaseMl, added productRms (and lot allocations),
 * mould/bulk settings, waste configuration, goodPieces, actualYield, and rejectOutput.
 */
export function replaceAllocationProductOnly(
  allocations = [],
  targetIndex,
  product,
  {
    dayBatchCode = '',
    dayProductionDate = '',
    serialPreviewMap = {},
    buildProductBatchNo = null,
    formatCleanUom = null,
    resolveCategoryName = null,
    resolveSubcategoryName = null,
  } = {}
) {
  if (!Array.isArray(allocations) || targetIndex === null || targetIndex === undefined) {
    return allocations;
  }
  if (targetIndex < 0 || targetIndex >= allocations.length || !product) {
    return allocations;
  }

  const copy = [...allocations];
  const existing = copy[targetIndex];
  if (!existing) return allocations;

  const oldProdId = existing.productId;
  const oldProdName = existing.productName;
  const newProdId = product.id;
  const newProdName = product.name || product.productName || 'Finished Product';
  const newProdCode = product.code || product.systemCode || 'FP';

  const nextCat = resolveCategoryName
    ? (resolveCategoryName(product) || existing.category || '')
    : (product.category?.name || product.category || existing.category || '');
  const nextSubCat = resolveSubcategoryName
    ? (resolveSubcategoryName(product) || existing.subCategory || '')
    : (product.subcategory?.name || product.subcategory || existing.subCategory || '');
  const nextProductCategory = [nextCat, nextSubCat].filter(Boolean).join(' • ');

  const resolvedUnit = formatCleanUom
    ? formatCleanUom(
        product.unit?.abbreviation || product.unit?.name || product.unit || product.consumptionUnit,
        existing.productUom || 'pcs',
        product
      )
    : (existing.productUom || 'pcs');

  const expectedOldAutoBatch = typeof buildProductBatchNo === 'function'
    ? buildProductBatchNo(dayBatchCode, oldProdName, dayProductionDate)
    : '';
  const batchWasAuto = !existing.productBatchNoCustomized && (
    !existing.productBatchNo ||
    existing.productBatchNo === expectedOldAutoBatch
  );

  const productChanged = String(oldProdId || '') !== String(newProdId || '');
  const nextSerialNo = productChanged
    ? (serialPreviewMap?.[newProdId]?.serialNo || '')
    : existing.productSerialNo;

  copy[targetIndex] = {
    ...existing,
    productId: newProdId,
    productName: newProdName,
    productCode: newProdCode,
    category: nextCat,
    subCategory: nextSubCat,
    ...(nextProductCategory ? { productCategory: nextProductCategory } : {}),
    productUom: existing.useMould === false ? (existing.productUom || resolvedUnit) : resolvedUnit,
    productBatchNo: batchWasAuto ? '' : existing.productBatchNo,
    productBatchNoCustomized: batchWasAuto ? false : Boolean(existing.productBatchNoCustomized),
    productSerialNo: nextSerialNo,
  };

  return copy;
}

/**
 * Migrates productId-keyed side maps (`productYields`, `productLabourMap`, `productStagesMap`)
 * when replacing a product inside Floor Cockpit so entered yields, labour overrides,
 * and stage timelines follow the replacement product cleanly.
 */
export function migrateProductKeyedStateForSwap(
  oldProdId,
  newProduct,
  { productYields = [], productLabourMap = {}, productStagesMap = {} } = {}
) {
  if (!oldProdId || !newProduct?.id || String(oldProdId) === String(newProduct.id)) {
    return { productYields, productLabourMap, productStagesMap };
  }

  const newId = newProduct.id;
  const newName = newProduct.name || newProduct.productName || 'Finished Product';
  const newCode = newProduct.code || newProduct.systemCode || 'FP';

  const nextYields = Array.isArray(productYields)
    ? productYields.map((y) =>
        String(y?.productId) === String(oldProdId)
          ? { ...y, productId: newId, productName: newName, productCode: newCode }
          : y
      )
    : productYields;

  let nextLabourMap = productLabourMap;
  if (productLabourMap && productLabourMap[oldProdId] !== undefined) {
    nextLabourMap = { ...productLabourMap };
    if (nextLabourMap[newId] === undefined) {
      nextLabourMap[newId] = nextLabourMap[oldProdId];
    }
    delete nextLabourMap[oldProdId];
  }

  let nextStagesMap = productStagesMap;
  if (productStagesMap && productStagesMap[oldProdId] !== undefined) {
    nextStagesMap = { ...productStagesMap };
    if (nextStagesMap[newId] === undefined) {
      nextStagesMap[newId] = nextStagesMap[oldProdId];
    }
    delete nextStagesMap[oldProdId];
  }

  return {
    productYields: nextYields,
    productLabourMap: nextLabourMap,
    productStagesMap: nextStagesMap,
  };
}

/**
 * Resolves the authoritative per-output packaging quantity multiplier (`qtyPerUnit`),
 * always giving precedence to explicit `qtyPerUnit` edited in Bulk/Mould Master
 * over legacy `quantityPerUnit`.
 */
export function resolveLinkedRmQtyPerUnit(drm, fallback = 1) {
  if (!drm || typeof drm !== 'object') return fallback;
  const raw = drm.qtyPerUnit ?? drm.quantityPerUnit ?? fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Rescales a RM item's allocated batch lots when the user manually edits quantity,
 * keeping single-lot allocations synced cleanly within available stock while marking manual override.
 */
export function rescaleAllocatedBatchesForManualQty(existingBatches = [], nextBaseQty = 0, nextAltQty = 0, {
  baseUom = 'kg',
  isAlt = false,
  baseRate = 0,
} = {}) {
  if (!Array.isArray(existingBatches) || existingBatches.length === 0) return existingBatches;
  const qtyBase = Math.max(0, Number(nextBaseQty || 0));
  if (existingBatches.length === 1) {
    const lot = existingBatches[0];
    const avail = Number(lot?.availableQty ?? lot?.remainingQty ?? 0);
    // Keep within known availableQty if capped (0 means uncapped/unknown)
    const takeBase = (avail > 0 && qtyBase > avail) ? Number(avail.toFixed(6)) : Number(qtyBase.toFixed(6));
    const ratio = qtyBase > 0 ? (takeBase / qtyBase) : 0;
    const takeAlt = isAlt ? Number((Number(nextAltQty || 0) * ratio).toFixed(3)) : undefined;
    const rate = Number(lot?.unitRate || baseRate || 0);
    return [{
      ...lot,
      uom: baseUom,
      allocatedQty: takeBase,
      ...(isAlt ? { allocatedAltQty: takeAlt } : {}),
      ...(avail > 0 ? { remainingQty: Math.max(0, Number((avail - takeBase).toFixed(6))) } : {}),
      allocatedAmount: Number((rate * takeBase).toFixed(2)),
    }];
  }
  const oldSum = existingBatches.reduce((s, b) => s + Number(b?.allocatedQty || 0), 0);
  if (oldSum > 0 && qtyBase <= oldSum + 0.0001) {
    return existingBatches.map((lot) => {
      const share = Number(lot?.allocatedQty || 0) / oldSum;
      const takeBase = Number((qtyBase * share).toFixed(6));
      const takeAlt = isAlt ? Number((Number(nextAltQty || 0) * share).toFixed(3)) : undefined;
      const rate = Number(lot?.unitRate || baseRate || 0);
      return {
        ...lot,
        uom: baseUom,
        allocatedQty: takeBase,
        ...(isAlt ? { allocatedAltQty: takeAlt } : {}),
        allocatedAmount: Number((rate * takeBase).toFixed(2)),
      };
    });
  }
  return existingBatches;
}
