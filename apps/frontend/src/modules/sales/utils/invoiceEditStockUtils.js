/**
 * Pure stock feasibility & delta helpers for Sales Order / Tax Invoice / Sample Order studio lines.
 * Preserves existing stock-out quantities during Invoice / POS / Sample edits so unchanged lines
 * never block on post-deduction stock, reductions return stock, and increases validate only delta.
 */

export const getProductLiveStockValue = (p) =>
  Number(p?.stock !== undefined ? p.stock : (p?.currentStock !== undefined ? p.currentStock : (p?.batchStock || 0)));

export function getLineMaterialKey(line) {
  if (!line) return null;
  const isRM =
    line.itemType === 'RAW_MATERIAL' ||
    (Boolean(line.rawMaterialId) && !line.productId && !line.product) ||
    (Boolean(line.rawMaterial) && !line.productId && !line.product);
  if (isRM) {
    const rmId = line.rawMaterialId || line.rawMaterial?.id;
    return rmId ? `RM:${rmId}` : null;
  }
  const prodId = line.productId || line.product?.id;
  return prodId ? `PROD:${prodId}` : null;
}

export function isStockOutDocumentEdit(editOrderId, loadedOrderData) {
  if (!editOrderId || !loadedOrderData) return false;
  if (String(loadedOrderData.status || '') === 'Cancelled') return false;
  const docType = String(loadedOrderData.type || '');
  const mode = String(loadedOrderData.orderMode || '').toUpperCase();
  return Boolean(
    loadedOrderData.isSample ||
    docType === 'Invoice' ||
    docType === 'POS' ||
    docType === 'Sample Order' ||
    mode === 'INVOICE' ||
    mode === 'SAMPLE'
  );
}

export function buildPrevStockOutMap(loadedOrderData) {
  const map = new Map();
  const items = Array.isArray(loadedOrderData?.items) ? loadedOrderData.items : [];
  for (const it of items) {
    if (it.isStockItem === false) continue;
    const key = getLineMaterialKey(it);
    if (!key) continue;
    const qty = Number(it.quantity || 0);
    if (qty > 0) {
      map.set(key, (map.get(key) || 0) + qty);
    }
  }
  return map;
}

export function evaluateSalesOrderLinesStock({
  lines = [],
  productMap = new Map(),
  rmMap = new Map(),
  orderMode = 'STANDARD',
  isSampleMode = false,
  editOrderId = null,
  loadedOrderData = null,
}) {
  const isStockOutEdit = isStockOutDocumentEdit(editOrderId, loadedOrderData);
  const prevTotalsMap = isStockOutEdit ? buildPrevStockOutMap(loadedOrderData) : new Map();
  const prevRemainingPool = new Map(prevTotalsMap);
  const freeUsedPool = new Map();

  const newTotalsMap = new Map();
  if (isStockOutEdit) {
    for (const line of lines) {
      const key = getLineMaterialKey(line);
      const qty = Number(line?.quantity) || 0;
      if (key && qty > 0) {
        newTotalsMap.set(key, (newTotalsMap.get(key) || 0) + qty);
      }
    }
  }

  return lines.map((line) => {
    const qty = Number(line.quantity) || 0;
    const price = isSampleMode ? 0 : (Number(line.unitPrice) || 0);
    const discPct = isSampleMode ? 0 : (Number(line.discountPercent) || 0);
    const gross = isSampleMode ? 0 : (qty * price);
    const discAmt = isSampleMode ? 0 : (gross * (discPct / 100));
    const lineTotal = isSampleMode ? 0 : Math.max(0, gross - discAmt);

    const isRM = line.itemType === 'RAW_MATERIAL' || (Boolean(line.rawMaterialId) && !line.productId);
    const matchedProd = line.productId ? productMap.get(line.productId) : null;
    const matchedRM = line.rawMaterialId ? rmMap.get(line.rawMaterialId) : null;
    const itemKey = getLineMaterialKey(line);

    const onHand = isRM
      ? (matchedRM
          ? Number(
              matchedRM.currentStock !== undefined
                ? matchedRM.currentStock
                : (matchedRM.availableQuantity !== undefined ? matchedRM.availableQuantity : (matchedRM.stock || 0))
            )
          : Number(line.stock !== undefined ? line.stock : (line.rawMaterial?.currentStock || 0)))
      : (matchedProd
          ? getProductLiveStockValue(matchedProd)
          : Number(line.stock !== undefined ? line.stock : (line.rawProduct ? getProductLiveStockValue(line.rawProduct) : 0)));

    const freeStock = isRM
      ? onHand
      : Math.max(0, onHand - Number(matchedProd?.totalReserved || 0));

    const lineReserved = isStockOutEdit ? 0 : Number(line.sourceReservedQty || 0);
    const warehouseAvailable = isRM ? onHand : (freeStock + lineReserved);
    const freeAlreadyConsumed = itemKey ? (freeUsedPool.get(itemKey) || 0) : 0;
    const remainingFreeForLine = Math.max(0, (isRM ? onHand : freeStock) - freeAlreadyConsumed);
    const availableForInvoice = remainingFreeForLine + lineReserved;

    let coveredByPrevOut = 0;
    if (isStockOutEdit && itemKey && qty > 0) {
      const remPrev = prevRemainingPool.get(itemKey) || 0;
      coveredByPrevOut = Math.min(qty, remPrev);
      prevRemainingPool.set(itemKey, remPrev - coveredByPrevOut);
    }
    const additionalQty = Math.max(0, qty - coveredByPrevOut);
    const prevTotalForItem = isStockOutEdit && itemKey ? (prevTotalsMap.get(itemKey) || 0) : 0;
    const newTotalForItem = isStockOutEdit && itemKey ? (newTotalsMap.get(itemKey) || 0) : qty;

    const remainingStock = isStockOutEdit
      ? Math.max(0, (isRM ? onHand : freeStock) + prevTotalForItem - newTotalForItem)
      : Math.max(0, (isRM ? onHand : freeStock) - qty);

    let reservedQty = 0;
    let shortfallQty = 0;
    let isSufficient = true;

    if (isRM) {
      if (orderMode === 'SAMPLE') {
        if (isStockOutEdit) {
          if (additionalQty === 0) {
            reservedQty = qty;
            shortfallQty = 0;
            isSufficient = true;
          } else {
            const take = Math.min(additionalQty, availableForInvoice);
            if (itemKey && take > 0) {
              freeUsedPool.set(itemKey, freeAlreadyConsumed + take);
            }
            shortfallQty = Math.max(0, additionalQty - take);
            reservedQty = coveredByPrevOut + take;
            isSufficient = shortfallQty === 0;
          }
        } else {
          reservedQty = Math.min(qty, remainingFreeForLine);
          if (itemKey && reservedQty > 0) {
            freeUsedPool.set(itemKey, freeAlreadyConsumed + reservedQty);
          }
          shortfallQty = Math.max(0, qty - reservedQty);
          isSufficient = remainingFreeForLine >= qty;
        }
      } else {
        // Raw Materials on commercial orders/invoices never trigger production back-order blocking here
        reservedQty = Math.min(qty, freeStock);
        shortfallQty = 0;
        isSufficient = true;
      }
    } else if (orderMode === 'QUOTATION') {
      reservedQty = 0;
      shortfallQty = 0;
      isSufficient = true;
    } else if (orderMode === 'INVOICE' || orderMode === 'SAMPLE') {
      if (isStockOutEdit) {
        if (additionalQty === 0) {
          reservedQty = qty;
          shortfallQty = 0;
          isSufficient = true;
        } else {
          const take = Math.min(additionalQty, availableForInvoice);
          const sharedUsed = Math.max(0, take - lineReserved);
          if (itemKey && sharedUsed > 0) {
            freeUsedPool.set(itemKey, freeAlreadyConsumed + sharedUsed);
          }
          shortfallQty = Math.max(0, additionalQty - take);
          reservedQty = coveredByPrevOut + take;
          isSufficient = shortfallQty === 0;
        }
      } else {
        reservedQty = Math.min(qty, availableForInvoice);
        const sharedUsed = Math.max(0, reservedQty - lineReserved);
        if (itemKey && sharedUsed > 0) {
          freeUsedPool.set(itemKey, freeAlreadyConsumed + sharedUsed);
        }
        shortfallQty = Math.max(0, qty - availableForInvoice);
        isSufficient = availableForInvoice >= qty;
      }
    } else {
      // Standard Order for finished products
      reservedQty = Math.min(qty, freeStock);
      shortfallQty = Math.max(0, qty - reservedQty);
      isSufficient = freeStock >= qty;
    }

    const deficit = shortfallQty;
    const allocatedFromStock = reservedQty;

    return {
      ...line,
      stock: onHand,
      onHand,
      inStock: onHand,
      freeStock,
      remainingStock,
      reservedQty,
      shortfallQty,
      isSufficient,
      deficit,
      allocatedFromStock,
      prevBilledQty: coveredByPrevOut,
      additionalQty,
      warehouseAvailable,
      effectiveAvailable: isStockOutEdit ? (prevTotalForItem + warehouseAvailable) : warehouseAvailable,
      lineGross: gross,
      lineDiscount: discAmt,
      lineTotal,
    };
  });
}
