const QTY_EPSILON = 1e-6;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function roundQty(n) {
  return Math.round((Number(n) || 0) * 1e6) / 1e6;
}

function getItemMaterialKey(item) {
  if (!item) return null;
  const isRM = item.itemType === 'RAW_MATERIAL' || (Boolean(item.rawMaterialId) && !item.productId);
  if (isRM) {
    const rmId = item.rawMaterialId || item.productId;
    return rmId ? `RM:${rmId}` : null;
  }
  return item.productId ? `PROD:${item.productId}` : null;
}

function normalizeAllocationEntry(alloc, fallbackItem = null) {
  const qty = Number(alloc?.quantity ?? alloc?.allocatedQty ?? 0);
  if (!(qty > QTY_EPSILON)) return null;
  return {
    lotId: alloc?.lotId || null,
    batchId: alloc?.batchId || alloc?.id || fallbackItem?.batchId || null,
    batchNo: alloc?.batchNo || alloc?.batchNumber || fallbackItem?.batchNo || null,
    productSerialNo: alloc?.productSerialNo || null,
    mfgDate: alloc?.mfgDate || fallbackItem?.mfgDate || null,
    expiryDate: alloc?.expiryDate || fallbackItem?.expiryDate || null,
    quantity: roundQty(qty),
  };
}

function extractItemAllocations(item) {
  const list = [];
  if (Array.isArray(item?.batchAllocationsData) && item.batchAllocationsData.length > 0) {
    for (const alloc of item.batchAllocationsData) {
      const normalized = normalizeAllocationEntry(alloc, item);
      if (normalized) list.push(normalized);
    }
  } else if (Array.isArray(item?.batchAllocations) && item.batchAllocations.length > 0) {
    for (const alloc of item.batchAllocations) {
      const normalized = normalizeAllocationEntry(alloc, item);
      if (normalized) list.push(normalized);
    }
  } else if (item?.batchId || item?.batchNo) {
    const normalized = normalizeAllocationEntry({
      batchId: item.batchId,
      batchNo: item.batchNo,
      mfgDate: item.mfgDate,
      expiryDate: item.expiryDate,
      quantity: Number(item.quantity || 0),
    });
    if (normalized) list.push(normalized);
  }
  return list;
}

function buildAllocSignature(alloc) {
  return `${alloc?.lotId || ''}::${alloc?.batchId || ''}::${alloc?.batchNo || ''}`;
}

function mergeAllocations(baseAllocations = [], extraAllocations = []) {
  const bySig = new Map();
  const ordered = [];
  for (const raw of [...baseAllocations, ...extraAllocations]) {
    const norm = normalizeAllocationEntry(raw);
    if (!norm) continue;
    const sig = buildAllocSignature(norm);
    if (bySig.has(sig)) {
      const existing = bySig.get(sig);
      existing.quantity = roundQty(existing.quantity + norm.quantity);
    } else {
      const clone = { ...norm };
      bySig.set(sig, clone);
      ordered.push(clone);
    }
  }
  return ordered;
}

function subtractFromAllocations(allocations = [], qtyToRestore = 0) {
  let remainingToRestore = roundQty(qtyToRestore);
  const working = allocations.map((a) => ({ ...a }));
  const restoredSlices = [];

  for (let i = working.length - 1; i >= 0 && remainingToRestore > QTY_EPSILON; i -= 1) {
    const entry = working[i];
    const available = roundQty(entry.quantity);
    if (available <= QTY_EPSILON) continue;
    const take = roundQty(Math.min(available, remainingToRestore));
    if (take > QTY_EPSILON) {
      restoredSlices.push({
        lotId: entry.lotId || null,
        batchId: entry.batchId || null,
        batchNo: entry.batchNo || null,
        productSerialNo: entry.productSerialNo || null,
        mfgDate: entry.mfgDate || null,
        expiryDate: entry.expiryDate || null,
        quantity: take,
      });
      entry.quantity = roundQty(available - take);
      remainingToRestore = roundQty(remainingToRestore - take);
    }
  }

  return {
    restoredSlices,
    remainingAllocations: working.filter((a) => a.quantity > QTY_EPSILON),
  };
}

function sliceAllocationsFromPool(poolAllocations = [], requestedQty = 0) {
  let need = roundQty(requestedQty);
  const taken = [];
  for (const entry of poolAllocations) {
    if (need <= QTY_EPSILON) break;
    const avail = roundQty(entry.quantity);
    if (avail <= QTY_EPSILON) continue;
    const take = roundQty(Math.min(avail, need));
    if (take > QTY_EPSILON) {
      taken.push({ ...entry, quantity: take });
      entry.quantity = roundQty(avail - take);
      need = roundQty(need - take);
    }
  }
  return taken;
}

function buildPrevAllocationsByKey(existingOrder) {
  const map = new Map();
  if (!existingOrder || String(existingOrder.status || '') === 'Cancelled') {
    return map;
  }
  const items = Array.isArray(existingOrder.items) ? existingOrder.items : [];
  for (const item of items) {
    if (item.isStockItem === false) continue;
    const key = getItemMaterialKey(item);
    if (!key) continue;
    const isRM = key.startsWith('RM:');
    const entityId = isRM ? (item.rawMaterialId || item.productId) : item.productId;
    const qty = roundQty(item.quantity || 0);
    const allocs = extractItemAllocations(item);
    const cur = map.get(key) || {
      key,
      isRM,
      entityId,
      prevQty: 0,
      prevAllocations: [],
      productName: item.productName || '',
    };
    cur.prevQty = roundQty(cur.prevQty + qty);
    cur.prevAllocations = mergeAllocations(cur.prevAllocations, allocs);
    if (!cur.productName && item.productName) cur.productName = item.productName;
    map.set(key, cur);
  }
  return map;
}

function planOrderStockDeltas(prevByKey, nextItems = [], { willBeActive = true } = {}) {
  const nextByKey = new Map();
  if (willBeActive) {
    for (const item of nextItems) {
      if (item.isStockItem === false) continue;
      const key = getItemMaterialKey(item);
      if (!key) continue;
      const isRM = key.startsWith('RM:');
      const entityId = isRM ? (item.rawMaterialId || item.productId) : item.productId;
      const qty = roundQty(item.quantity || 0);
      if (qty <= QTY_EPSILON) continue;
      const cur = nextByKey.get(key) || {
        key,
        isRM,
        entityId,
        newQty: 0,
        productName: item.productName || '',
      };
      cur.newQty = roundQty(cur.newQty + qty);
      if (!cur.productName && item.productName) cur.productName = item.productName;
      nextByKey.set(key, cur);
    }
  }

  const allKeys = new Set([...prevByKey.keys(), ...nextByKey.keys()]);
  const plans = [];
  for (const key of allKeys) {
    const prev = prevByKey.get(key);
    const next = nextByKey.get(key);
    const prevQty = prev ? prev.prevQty : 0;
    const newQty = next ? next.newQty : 0;
    const rawDelta = roundQty(newQty - prevQty);
    const delta = Math.abs(rawDelta) <= QTY_EPSILON ? 0 : rawDelta;
    plans.push({
      key,
      isRM: prev ? prev.isRM : next.isRM,
      entityId: prev ? prev.entityId : next.entityId,
      prevQty,
      newQty,
      delta,
      action: delta === 0 ? 'UNCHANGED' : delta < 0 ? 'RESTORE' : 'INCREASE',
      prevAllocations: prev ? prev.prevAllocations.map((a) => ({ ...a })) : [],
      productName: next?.productName || prev?.productName || '',
    });
  }
  return plans;
}

async function restoreProductLotSlice(productId, slice, tx) {
  const qty = roundQty(slice.quantity);
  if (!(qty > QTY_EPSILON)) return;

  let lotRows = [];
  try {
    if (slice.lotId && UUID_REGEX.test(String(slice.lotId))) {
      lotRows = await tx.$queryRawUnsafe(
        `SELECT id, batch_id FROM finished_product_stock_lots WHERE id = $1::uuid LIMIT 1;`,
        slice.lotId
      );
    } else if (slice.batchId && slice.batchNo) {
      lotRows = await tx.$queryRawUnsafe(
        `SELECT id, batch_id FROM finished_product_stock_lots WHERE batch_id = $1 AND product_id = $2 AND product_batch_no = $3 ORDER BY created_at ASC LIMIT 1;`,
        slice.batchId,
        productId,
        slice.batchNo
      );
    }
  } catch (_) {
    lotRows = [];
  }

  if (lotRows && lotRows.length > 0) {
    const lot = lotRows[0];
    await tx.$executeRawUnsafe(
      `UPDATE finished_product_stock_lots SET remaining_qty = remaining_qty + $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2::uuid;`,
      qty,
      lot.id
    );

    if (lot.batch_id) {
      await tx.$executeRawUnsafe(
        `UPDATE production_batches SET remaining_quantity = COALESCE(remaining_quantity, 0) + $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
        qty,
        lot.batch_id
      );
    }
  } else if (slice.batchId) {
    await tx.productionBatchNew.updateMany({
      where: { id: slice.batchId },
      data: { remainingQty: { increment: qty } },
    });
  }
}

async function decrementProductLotSlice(productId, alloc, tx) {
  const qty = roundQty(alloc.quantity);
  if (!(qty > QTY_EPSILON)) return;
  let decrementedViaLot = false;

  if ((alloc.lotId && UUID_REGEX.test(String(alloc.lotId))) || (alloc.batchId && alloc.batchNo && productId)) {
    const lotRows = alloc.lotId && UUID_REGEX.test(String(alloc.lotId))
      ? await tx.$queryRawUnsafe(
          `SELECT * FROM finished_product_stock_lots WHERE id = $1::uuid LIMIT 1;`,
          alloc.lotId
        )
      : await tx.$queryRawUnsafe(
          `SELECT * FROM finished_product_stock_lots WHERE batch_id = $1 AND product_id = $2 AND product_batch_no = $3 AND is_sellable = TRUE ORDER BY created_at ASC LIMIT 1;`,
          alloc.batchId,
          productId,
          alloc.batchNo
        );

    if (lotRows && lotRows.length > 0) {
      const lot = lotRows[0];
      if (Number(lot.remaining_qty || 0) + QTY_EPSILON < qty) {
        const err = new Error(`Insufficient stock in Lot ${lot.product_batch_no}. Available: ${lot.remaining_qty}, Requested: ${qty}`);
        err.statusCode = 400;
        throw err;
      }
      await tx.$executeRawUnsafe(
        `UPDATE finished_product_stock_lots SET remaining_qty = GREATEST(0, remaining_qty - $1), updated_at = CURRENT_TIMESTAMP WHERE id = $2::uuid;`,
        qty,
        lot.id
      );
      if (lot.batch_id) {
        await tx.$executeRawUnsafe(
          `UPDATE production_batches SET remaining_quantity = GREATEST(0, COALESCE(remaining_quantity, 0) - $1), updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
          qty,
          lot.batch_id
        );
      }
      decrementedViaLot = true;
    }
  }

  if (!decrementedViaLot && alloc.batchId) {
    const batch = await tx.productionBatchNew.findUnique({
      where: { id: alloc.batchId },
    });
    if (!batch || Number(batch.remainingQty || 0) + QTY_EPSILON < qty) {
      const err = new Error(
        `Insufficient batch stock for Batch ${alloc.batchNo || alloc.batchId}. Available: ${batch?.remainingQty || 0}, Requested: ${qty}`
      );
      err.statusCode = 400;
      throw err;
    }
    await tx.productionBatchNew.update({
      where: { id: alloc.batchId },
      data: { remainingQty: { decrement: qty } },
    });
  }
}

async function syncProductOrderAllocationMovement({ order, productId, newQty, allocations, userId, tx }) {
  await tx.productStockMovement.deleteMany({
    where: { orderId: order.id, productId, type: 'order_allocation' },
  });

  if (newQty > QTY_EPSILON) {
    const batchLabel = allocations?.[0]?.batchNo || 'N/A';
    const docPrefix = order.type === 'Sample Order' ? 'Sample issued in' : 'Billed in';
    await tx.productStockMovement.create({
      data: {
        productId,
        orderId: order.id,
        type: 'order_allocation',
        quantity: roundQty(newQty),
        direction: -1,
        note: `${docPrefix} ${order.type} #${order.docNo || order.referenceNo} (Batch: ${batchLabel})`,
        createdBy: userId,
      },
    });
  }
}

/**
 * Reconciles warehouse stock, FEFO/LIFO batch lots, and movements cleanly by per-material net delta
 * whenever an already stock-out Invoice, POS bill, or Sample Order is edited.
 * - `delta === 0`: skips stock checks & leaves lots, stock counts, and movements untouched.
 * - `delta < 0`: restores only the reduced quantity back to prior lots & stock without availability block.
 * - `delta > 0`: checks availability strictly for the additional quantity and deducts only `delta`.
 */
async function reconcileStockOnOrderEdit({
  existingOrder,
  nextItems = [],
  nextStatus,
  userId,
  tx,
  stockReservationService,
  batchAllocationService,
}) {
  const isSample = Boolean(
    existingOrder?.isSample ||
    existingOrder?.type === 'Sample Order' ||
    String(existingOrder?.orderMode || '').toUpperCase() === 'SAMPLE'
  );
  const wasActive =
    String(existingOrder?.status || '') !== 'Cancelled' &&
    (isSample || existingOrder?.type === 'Invoice' || existingOrder?.type === 'POS');
  const willBeActive =
    String(nextStatus || '') !== 'Cancelled' &&
    (isSample || existingOrder?.type === 'Invoice' || existingOrder?.type === 'POS');

  const prevByKey = wasActive ? buildPrevAllocationsByKey(existingOrder) : new Map();
  const plans = planOrderStockDeltas(prevByKey, nextItems, { willBeActive });
  const finalAllocationsByKey = new Map();
  const docRef = existingOrder.docNo || existingOrder.referenceNo || existingOrder.id;
  const docLabel = existingOrder.type || (isSample ? 'Sample Order' : 'Invoice');

  for (const plan of plans) {
    if (plan.action === 'UNCHANGED') {
      finalAllocationsByKey.set(plan.key, plan.prevAllocations);
      continue;
    }

    if (plan.action === 'RESTORE') {
      const restoreQty = roundQty(plan.prevQty - plan.newQty);
      const { restoredSlices, remainingAllocations } = subtractFromAllocations(plan.prevAllocations, restoreQty);

      if (plan.isRM) {
        for (const slice of restoredSlices) {
          const lotId = slice.id || slice.batchId || slice.lotId;
          if (lotId && slice.quantity > QTY_EPSILON) {
            await tx.inventoryBatch.updateMany({
              where: { id: lotId },
              data: { netQty: { increment: slice.quantity } },
            });
          }
        }
        await tx.rawMaterial.update({
          where: { id: plan.entityId },
          data: { currentStock: { increment: restoreQty } },
        });
        await tx.rMStockAdjustment.create({
          data: {
            rawMaterialId: plan.entityId,
            type: 'ADDITION',
            quantity: restoreQty,
            notes: `Reduced/Reverted during ${docLabel} edit #${docRef}`,
            batches: restoredSlices.length > 0 ? restoredSlices : null,
            createdBy: userId,
          },
        });
      } else {
        for (const slice of restoredSlices) {
          await restoreProductLotSlice(plan.entityId, slice, tx);
        }
        await tx.finishedProduct.update({
          where: { id: plan.entityId },
          data: { currentStock: { increment: restoreQty } },
        });
        await syncProductOrderAllocationMovement({
          order: existingOrder,
          productId: plan.entityId,
          newQty: plan.newQty,
          allocations: remainingAllocations,
          userId,
          tx,
        });
      }

      finalAllocationsByKey.set(plan.key, remainingAllocations);
      continue;
    }

    // plan.action === 'INCREASE'
    const addQty = roundQty(plan.delta);
    if (plan.isRM) {
      const freshRm = await tx.rawMaterial.findUnique({
        where: { id: plan.entityId },
        select: { id: true, name: true, code: true, currentStock: true },
      });
      const rmAvail = Number(freshRm?.currentStock || 0);
      if (addQty > rmAvail + QTY_EPSILON) {
        const err = new Error(
          `Insufficient stock for Raw Material "${freshRm?.name || plan.productName}": Previously billed ${plan.prevQty}, Requested ${plan.newQty} (Additional needed: ${addQty}), Available in stock: ${rmAvail}, Short: ${roundQty(addQty - rmAvail)}.`
        );
        err.statusCode = 400;
        throw err;
      }

      const rmFefo = await batchAllocationService.allocateRMFEFO(plan.entityId, addQty, tx);
      const addAllocs = (rmFefo?.allocations || []).map((a) => normalizeAllocationEntry(a)).filter(Boolean);
      for (const alloc of addAllocs) {
        const lotId = alloc.id || alloc.batchId;
        if (lotId && alloc.quantity > QTY_EPSILON) {
          await tx.inventoryBatch.updateMany({
            where: { id: lotId },
            data: { netQty: { decrement: alloc.quantity } },
          });
        }
      }

      await tx.rawMaterial.update({
        where: { id: plan.entityId },
        data: { currentStock: { decrement: addQty } },
      });
      await tx.rMStockAdjustment.create({
        data: {
          rawMaterialId: plan.entityId,
          type: 'SUBTRACTION',
          quantity: addQty,
          notes: `Additional issued during ${docLabel} edit #${docRef}`,
          batches: addAllocs.length > 0 ? addAllocs : null,
          createdBy: userId,
        },
      });

      finalAllocationsByKey.set(plan.key, mergeAllocations(plan.prevAllocations, addAllocs));
    } else {
      let activeSourceItemId = null;
      if (!isSample && existingOrder.sourceOrderId) {
        const openSourceItem = await tx.customerOrderItem.findFirst({
          where: {
            orderId: existingOrder.sourceOrderId,
            productId: plan.entityId,
            reservedQty: { gt: 0 },
            order: {
              status: { notIn: ['Invoiced', 'Delivered', 'Cancelled', 'Quotation'] },
              deletedAt: null,
            },
          },
        });
        if (openSourceItem) activeSourceItemId = openSourceItem.id;
      }

      const availCheck = await stockReservationService.getAvailableForInvoice(
        plan.entityId,
        activeSourceItemId,
        tx
      );
      if (addQty > Number(availCheck.available || 0) + QTY_EPSILON) {
        const short = roundQty(addQty - Number(availCheck.available || 0));
        const prodMeta = await tx.finishedProduct.findUnique({
          where: { id: plan.entityId },
          select: { name: true, code: true },
        });
        const label = prodMeta?.name || plan.productName || plan.entityId;
        const codeSuffix = prodMeta?.code ? ` (${prodMeta.code})` : '';
        const err = new Error(
          `Insufficient stock for "${label}"${codeSuffix}: Previously billed ${plan.prevQty}, Requested ${plan.newQty} (Additional needed: ${addQty}), Available in stock: ${availCheck.available}, Short: ${short}.`
        );
        err.statusCode = 400;
        throw err;
      }

      const fefo = await batchAllocationService.allocateFEFO(plan.entityId, addQty, tx);
      const addAllocs = (fefo?.allocations || []).map((a) => normalizeAllocationEntry(a)).filter(Boolean);
      for (const alloc of addAllocs) {
        await decrementProductLotSlice(plan.entityId, alloc, tx);
      }

      await tx.finishedProduct.update({
        where: { id: plan.entityId },
        data: { currentStock: { decrement: addQty } },
      });

      if (activeSourceItemId) {
        const sourceItem = await tx.customerOrderItem.findUnique({ where: { id: activeSourceItemId } });
        if (sourceItem) {
          const consumedRes = Math.min(addQty, Number(sourceItem.reservedQty || 0));
          const newInvoiced = Number(sourceItem.invoicedQty || 0) + addQty;
          const remainingBal = Math.max(0, Number(sourceItem.quantity) - newInvoiced);
          const remainingRes = Math.max(0, Number(sourceItem.reservedQty || 0) - consumedRes);
          const newShort = Math.max(0, remainingBal - remainingRes);
          await tx.customerOrderItem.update({
            where: { id: sourceItem.id },
            data: {
              reservedQty: remainingRes,
              invoicedQty: newInvoiced,
              shortfallQty: newShort,
            },
          });
          if (typeof stockReservationService.checkAndUpdateOrderStatus === 'function') {
            await stockReservationService.checkAndUpdateOrderStatus(existingOrder.sourceOrderId, tx);
          }
        }
      }

      const merged = mergeAllocations(plan.prevAllocations, addAllocs);
      await syncProductOrderAllocationMovement({
        order: existingOrder,
        productId: plan.entityId,
        newQty: plan.newQty,
        allocations: merged,
        userId,
        tx,
      });

      finalAllocationsByKey.set(plan.key, merged);
    }
  }

  return {
    wasActive,
    willBeActive,
    plans,
    finalAllocationsByKey,
  };
}

/**
 * Distributes reconciled per-material lot allocations across recreated order items.
 */
function applyAllocationsToOrderItems(orderItemsData = [], finalAllocationsByKey = new Map()) {
  const pools = new Map();
  for (const [k, list] of finalAllocationsByKey.entries()) {
    pools.set(k, (list || []).map((a) => ({ ...a })));
  }

  return orderItemsData.map((it) => {
    if (it.isStockItem === false) return it;
    const key = getItemMaterialKey(it);
    const pool = key ? pools.get(key) : null;
    if (!pool || pool.length === 0) {
      return {
        ...it,
        batchAllocationsData: null,
        batchId: null,
        batchNo: null,
        mfgDate: null,
        expiryDate: null,
      };
    }

    const slices = sliceAllocationsFromPool(pool, it.quantity);
    if (slices.length === 0) {
      return {
        ...it,
        batchAllocationsData: null,
        batchId: null,
        batchNo: null,
        mfgDate: null,
        expiryDate: null,
      };
    }

    return {
      ...it,
      batchAllocationsData: slices,
      batchId: slices[0]?.batchId || it.batchId || null,
      batchNo: slices[0]?.batchNo || it.batchNo || null,
      mfgDate: slices[0]?.mfgDate ? new Date(slices[0].mfgDate) : it.mfgDate || null,
      expiryDate: slices[0]?.expiryDate ? new Date(slices[0].expiryDate) : it.expiryDate || null,
    };
  });
}

module.exports = {
  getItemMaterialKey,
  normalizeAllocationEntry,
  extractItemAllocations,
  mergeAllocations,
  subtractFromAllocations,
  sliceAllocationsFromPool,
  buildPrevAllocationsByKey,
  planOrderStockDeltas,
  reconcileStockOnOrderEdit,
  applyAllocationsToOrderItems,
};
