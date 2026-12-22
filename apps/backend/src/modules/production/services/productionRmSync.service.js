const { parseProductRmsJson } = require('../../../utils/rmProductionUsage');

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;

function matchesRm(item, rmIdOrCode, rmRecord = null) {
  if (!item) return false;
  const needle = String(rmIdOrCode || '').trim().toLowerCase();
  const idStr = String(rmRecord?.id || '').trim().toLowerCase();
  const codeStr = String(rmRecord?.code || '').trim().toUpperCase();

  const itemIds = [item.rmId, item.rawMaterialId]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  const itemCodes = [item.rmCode, item.rawMaterialCode]
    .filter(Boolean)
    .map((v) => String(v).trim().toUpperCase());

  if (needle && (itemIds.includes(needle) || itemCodes.includes(needle.toUpperCase()))) return true;
  if (idStr && itemIds.includes(idStr)) return true;
  if (codeStr && itemCodes.includes(codeStr)) return true;
  return false;
}

function resolveLineBaseQty(prm, conversionFactor = 1000) {
  const baseQty = Number(prm?.baseTakenQty ?? prm?.baseRequiredQty);
  if (Number.isFinite(baseQty) && baseQty > 0) return baseQty;
  const qty = Number(prm?.takenQty ?? prm?.qty ?? 0);
  const mode = String(prm?.activeEntryMode || '').toUpperCase();
  const cf = Number(prm?.conversionFactor || conversionFactor || 1);
  if (mode === 'ALT' && cf > 0) return r3(qty / cf);
  return qty;
}

/**
 * Pure read-only drift checker verifying that a production batch's RM usage matches across:
 * 1. production_batch_allocation (singular — read by /rm/stock/in-out)
 * 2. production_batch_day_outputs (read by production Day Output UI & PDFs)
 * 3. production_batch_rm_usage (read by dashboards & audits)
 */
async function reconcileProductionBatchRmSync(db, batchIdOrRef) {
  const batches = await db.$queryRawUnsafe(
    `SELECT id::text AS id, batch_no, reference_no, status, total_cost, sub_total, grand_total, cost_per_unit
     FROM production_batches
     WHERE (id::text = $1 OR batch_no = $1 OR reference_no = $1)
       AND deleted_at IS NULL
     LIMIT 1`,
    String(batchIdOrRef || '').trim()
  );
  const batch = batches?.[0];
  if (!batch) {
    const err = new Error(`Production batch not found: ${batchIdOrRef}`);
    err.statusCode = 404;
    throw err;
  }

  const [allocs, dayOutputs, rmUsages] = await Promise.all([
    db.$queryRawUnsafe(
      `SELECT id::text AS id, COALESCE(day_no, 1) AS day_no, seq, product_id::text AS product_id, product_rms
       FROM production_batch_allocation
       WHERE batch_id::text = $1
       ORDER BY COALESCE(day_no, 1), COALESCE(seq, 0)`,
      batch.id
    ),
    db.$queryRawUnsafe(
      `SELECT id::text AS id, COALESCE(day_no, 1) AS day_no, seq, product_id::text AS product_id, product_name, product_rms
       FROM production_batch_day_outputs
       WHERE batch_id::text = $1
       ORDER BY COALESCE(day_no, 1), COALESCE(seq, 0)`,
      batch.id
    ),
    db.$queryRawUnsafe(
      `SELECT id::text AS id, rm_id::text AS rm_id, input_qty, actual_used_qty, required_qty, total_cost, status
       FROM production_batch_rm_usage
       WHERE batch_id::text = $1`,
      batch.id
    ),
  ]);

  const allocMap = new Map();
  for (const a of allocs) {
    for (const prm of parseProductRmsJson(a.product_rms)) {
      const key = `${a.day_no}|${a.seq}|${prm.rmCode || prm.rmId || prm.rawMaterialId}`;
      const prev = allocMap.get(key) || { baseQty: 0, totalCost: 0, allocationId: a.id };
      allocMap.set(key, {
        baseQty: r3(prev.baseQty + resolveLineBaseQty(prm)),
        totalCost: r2(prev.totalCost + Number(prm.totalCost || 0)),
        allocationId: a.id,
        rmId: prm.rmId || prm.rawMaterialId || null,
        rmCode: prm.rmCode || prm.rawMaterialCode || null,
      });
    }
  }

  const dayOutMap = new Map();
  for (const o of dayOutputs) {
    for (const prm of parseProductRmsJson(o.product_rms)) {
      const key = `${o.day_no}|${o.seq}|${prm.rmCode || prm.rmId || prm.rawMaterialId}`;
      const prev = dayOutMap.get(key) || { baseQty: 0, totalCost: 0, dayOutputId: o.id };
      dayOutMap.set(key, {
        baseQty: r3(prev.baseQty + resolveLineBaseQty(prm)),
        totalCost: r2(prev.totalCost + Number(prm.totalCost || 0)),
        dayOutputId: o.id,
        productName: o.product_name,
        rmId: prm.rmId || prm.rawMaterialId || null,
        rmCode: prm.rmCode || prm.rawMaterialCode || null,
      });
    }
  }

  const usageByRm = new Map();
  let step1UsageBaseQtySum = 0;
  for (const u of rmUsages) {
    const qty = Number(u.actual_used_qty || 0);
    // Only compare Step-3 rows (`step3-*`) against `production_batch_allocation`
    // so Step-1 base-mix RM lines (e.g. milk/sugar) are never false-flagged as drift.
    if (!String(u.id || '').startsWith('step3-')) {
      step1UsageBaseQtySum += qty;
      continue;
    }
    const key = String(u.rm_id || '');
    const prev = usageByRm.get(key) || { baseQty: 0, totalCost: 0, rows: 0 };
    usageByRm.set(key, {
      baseQty: r3(prev.baseQty + qty),
      totalCost: r2(prev.totalCost + Number(u.total_cost || 0)),
      rows: prev.rows + 1,
    });
  }

  const allKeys = new Set([...allocMap.keys(), ...dayOutMap.keys()]);
  const drifts = [];
  for (const key of allKeys) {
    const a = allocMap.get(key);
    const d = dayOutMap.get(key);
    if (!a || !d) {
      drifts.push({
        key,
        type: !a ? 'MISSING_IN_ALLOCATION' : 'MISSING_IN_DAY_OUTPUT',
        allocation: a || null,
        dayOutput: d || null,
      });
      continue;
    }
    if (Math.abs(a.baseQty - d.baseQty) > 0.0005 || Math.abs(a.totalCost - d.totalCost) > 0.01) {
      drifts.push({
        key,
        type: 'ALLOCATION_DAY_OUTPUT_MISMATCH',
        allocation: a,
        dayOutput: d,
      });
    }
  }

  // Also compare step3 usage rows vs allocation totals per rm_id
  const allocByRm = new Map();
  for (const a of allocMap.values()) {
    if (!a.rmId) continue;
    const prev = allocByRm.get(a.rmId) || { baseQty: 0, totalCost: 0 };
    allocByRm.set(a.rmId, {
      baseQty: r3(prev.baseQty + a.baseQty),
      totalCost: r2(prev.totalCost + a.totalCost),
    });
  }

  for (const [rmId, aSum] of allocByRm.entries()) {
    const uSum = usageByRm.get(rmId);
    if (!uSum) continue;
    if (Math.abs(aSum.baseQty - uSum.baseQty) > 0.0005) {
      drifts.push({
        key: `usage|${rmId}`,
        type: 'ALLOCATION_RM_USAGE_MISMATCH',
        rmId,
        allocationBaseQty: aSum.baseQty,
        rmUsageBaseQty: uSum.baseQty,
      });
    }
  }

  const allocationBaseQtySum = r3([...allocMap.values()].reduce((s, x) => s + x.baseQty, 0));
  const dayOutputBaseQtySum = r3([...dayOutMap.values()].reduce((s, x) => s + x.baseQty, 0));
  const rmUsageBaseQtySum = r3([...usageByRm.values()].reduce((s, x) => s + x.baseQty, 0));

  return {
    batchId: batch.id,
    batchNo: batch.batch_no,
    status: batch.status,
    inSync: drifts.length === 0,
    drifts,
    totals: {
      allocationBaseQtySum,
      dayOutputBaseQtySum,
      rmUsageBaseQtySum,
      step1UsageBaseQtySum: r3(step1UsageBaseQtySum),
    },
  };
}

/**
 * Atomically updates a single RM usage quantity inside a production batch across ALL 8 linked tables:
 * 1. production_batch_allocation (singular — read by /rm/stock/in-out)
 * 2. production_batch_day_outputs
 * 3. production_batch_rm_usage
 * 4. finished_product_stock_lots
 * 5. production_batch_days
 * 6. production_batches (including product_yields JSON)
 * 7. InventoryBatch
 * 8. RawMaterial
 *
 * Preserves unitRate and every unrelated row/column. Rolls back all 8 tables on any mismatch.
 */
async function syncProductionBatchRmUsageAtomic(
  prisma,
  {
    batchIdOrRef,
    dayNo = 1,
    dayOutputId = null,
    allocationId = null,
    rmIdOrCode,
    newQty,
    unitMode = 'ALT', // 'ALT' (e.g. gm) | 'BASE' (e.g. Kg)
  }
) {
  const numericNewQty = Number(newQty);
  if (!Number.isFinite(numericNewQty) || numericNewQty <= 0) {
    const err = new Error('newQty must be a positive number');
    err.statusCode = 400;
    throw err;
  }
  if (!rmIdOrCode) {
    const err = new Error('rmIdOrCode is required');
    err.statusCode = 400;
    throw err;
  }

  return prisma.$transaction(async (tx) => {
    const [batch] = await tx.$queryRawUnsafe(
      `SELECT * FROM production_batches WHERE (id::text = $1 OR batch_no = $1 OR reference_no = $1) AND deleted_at IS NULL LIMIT 1`,
      String(batchIdOrRef || '').trim()
    );
    if (!batch) {
      const err = new Error(`Production batch not found: ${batchIdOrRef}`);
      err.statusCode = 404;
      throw err;
    }

    const [rm] = await tx.$queryRawUnsafe(
      `SELECT * FROM "RawMaterial" WHERE id::text = $1 OR code = $1 LIMIT 1`,
      String(rmIdOrCode).trim()
    );
    if (!rm) {
      const err = new Error(`Raw material not found: ${rmIdOrCode}`);
      err.statusCode = 404;
      throw err;
    }

    const dayOutputs = await tx.$queryRawUnsafe(
      dayOutputId
        ? `SELECT * FROM production_batch_day_outputs WHERE id::text = $1 AND batch_id::text = $2`
        : `SELECT * FROM production_batch_day_outputs WHERE batch_id::text = $1 AND COALESCE(day_no, 1) = $2`,
      ...(dayOutputId ? [String(dayOutputId), batch.id] : [batch.id, Number(dayNo || 1)])
    );
    const matchingDayOutputs = dayOutputs.filter((o) =>
      parseProductRmsJson(o.product_rms).some((item) => matchesRm(item, rmIdOrCode, rm))
    );
    if (matchingDayOutputs.length !== 1) {
      const err = new Error(
        `Expected exactly 1 matching day output row for ${rm.code} in ${batch.batch_no} Day ${dayNo}, found ${matchingDayOutputs.length}. Specify dayOutputId.`
      );
      err.statusCode = 409;
      throw err;
    }
    const dayOut = matchingDayOutputs[0];

    const allocs = await tx.$queryRawUnsafe(
      allocationId
        ? `SELECT * FROM production_batch_allocation WHERE id::text = $1 AND batch_id::text = $2`
        : `SELECT * FROM production_batch_allocation WHERE batch_id::text = $1 AND COALESCE(day_no, 1) = $2 AND seq = $3`,
      ...(allocationId ? [String(allocationId), batch.id] : [batch.id, Number(dayOut.day_no || 1), dayOut.seq])
    );
    if (allocs.length !== 1) {
      const err = new Error(`Expected exactly 1 matching production_batch_allocation row, found ${allocs.length}`);
      err.statusCode = 409;
      throw err;
    }
    const alloc = allocs[0];

    const [day] = await tx.$queryRawUnsafe(
      `SELECT * FROM production_batch_days WHERE id::text = $1 AND batch_id::text = $2`,
      String(dayOut.day_id), batch.id
    );
    if (!day) {
      const err = new Error('Linked production_batch_days row not found');
      err.statusCode = 404;
      throw err;
    }

    const oldRmEntry = parseProductRmsJson(dayOut.product_rms).find((item) => matchesRm(item, rmIdOrCode, rm));
    const cf = Number(oldRmEntry?.conversionFactor || rm.conversionFactor || 1);
    const mode = String(unitMode || oldRmEntry?.activeEntryMode || 'BASE').toUpperCase();
    const isAltMode = mode === 'ALT' && cf > 1;

    const newInputQty = isAltMode ? numericNewQty : r3(numericNewQty * (oldRmEntry?.activeEntryMode === 'ALT' ? cf : 1));
    const newBaseQty = isAltMode ? r3(numericNewQty / cf) : r3(numericNewQty);
    const oldBaseQty = resolveLineBaseQty(oldRmEntry, cf);
    const deltaBaseQty = r3(newBaseQty - oldBaseQty);

    const oldAllocatedLot = (oldRmEntry?.allocatedBatches || [])[0] || null;
    const lotId = oldAllocatedLot?.batchId || null;
    const lineUnitRate = Number(oldRmEntry?.unitRate || 0);
    const oldCost = r2(oldRmEntry?.totalCost || 0);
    const newCost = r2(
      oldAllocatedLot?.unitRate
        ? newBaseQty * Number(oldAllocatedLot.unitRate)
        : newInputQty * lineUnitRate
    );
    const deltaCost = r2(newCost - oldCost);

    const applyEntryPatch = (list) =>
      parseProductRmsJson(list).map((item) => {
        if (!matchesRm(item, rmIdOrCode, rm)) return item;
        const nextAllocated = (item.allocatedBatches || []).map((ab) => {
          if (lotId && ab.batchId !== lotId) return ab;
          const avail = Number(ab.availableQty ?? 0);
          return {
            ...ab,
            allocatedQty: newBaseQty,
            allocatedAltQty: isAltMode ? numericNewQty : (ab.allocatedAltQty !== undefined ? r3(newBaseQty * cf) : undefined),
            allocatedAmount: newCost,
            remainingQty: avail > 0 ? r3(avail - newBaseQty) : ab.remainingQty,
          };
        });
        return {
          ...item,
          qty: isAltMode ? numericNewQty : newBaseQty,
          takenQty: isAltMode ? numericNewQty : newBaseQty,
          requiredQty: isAltMode ? numericNewQty : newBaseQty,
          altTakenQty: isAltMode ? numericNewQty : (item.altTakenQty !== undefined ? r3(newBaseQty * cf) : undefined),
          altRequiredQty: isAltMode ? numericNewQty : (item.altRequiredQty !== undefined ? r3(newBaseQty * cf) : undefined),
          baseTakenQty: newBaseQty,
          baseRequiredQty: newBaseQty,
          totalCost: newCost,
          allocatedBatches: nextAllocated,
        };
      });

    const nextDayOutRms = applyEntryPatch(dayOut.product_rms);
    const nextAllocRms = applyEntryPatch(alloc.product_rms);

    const newProductRmCost = r2(nextDayOutRms.reduce((s, r) => s + Number(r.totalCost || 0), 0));
    const newDayOutTotalCost = r2(
      Number(dayOut.base_rm_cost || 0) +
        newProductRmCost +
        Number(dayOut.allocated_eb_cost || 0) +
        Number(dayOut.allocated_labour_cost || 0)
    );
    const actualYield = Number(dayOut.actual_yield || 0);
    const newDayOutUnitCost = actualYield > 0 ? r2(newDayOutTotalCost / actualYield) : Number(dayOut.unit_cost || 0);

    const newDayProductRmCost = r2(Number(day.product_rm_cost || 0) + deltaCost);
    const newDayGrandTotal = r2(Number(day.day_grand_total || 0) + deltaCost);

    const newBatchSubTotal = r2(Number(batch.sub_total || 0) + deltaCost);
    const newBatchTotalCost = r2(Number(batch.total_cost || 0) + deltaCost);
    const newBatchGrandTotal = r2(Number(batch.grand_total || 0) + deltaCost);
    const goodQty = Number(batch.good_quantity || 0);
    const newBatchCostPerUnit = goodQty > 0 ? r2(newBatchTotalCost / goodQty) : Number(batch.cost_per_unit || 0);

    const nextProductYields = (Array.isArray(batch.product_yields) ? batch.product_yields : []).map((py) =>
      py.dayOutputId === dayOut.id ? { ...py, totalCost: newDayOutTotalCost, unitCost: newDayOutUnitCost } : py
    );

    const newRmStock = r3(Number(rm.currentStock || 0) - deltaBaseQty);
    if (newRmStock < 0) {
      const err = new Error(`Insufficient stock for ${rm.code}: current=${rm.currentStock}, delta=${deltaBaseQty}`);
      err.statusCode = 409;
      throw err;
    }

    // 1. Update production_batch_allocation (singular)
    const cAlloc = await tx.$executeRawUnsafe(
      `UPDATE production_batch_allocation SET product_rms = $1::jsonb, updated_at = NOW() WHERE id::text = $2 AND batch_id::text = $3`,
      JSON.stringify(nextAllocRms), alloc.id, batch.id
    );
    if (cAlloc !== 1) throw new Error('Failed to update production_batch_allocation');

    // 2. Update production_batch_day_outputs
    const cDayOut = await tx.$executeRawUnsafe(
      `UPDATE production_batch_day_outputs SET product_rms = $1::jsonb, product_rm_cost = $2, total_cost = $3, unit_cost = $4, updated_at = NOW() WHERE id::text = $5 AND batch_id::text = $6`,
      JSON.stringify(nextDayOutRms), newProductRmCost, newDayOutTotalCost, newDayOutUnitCost, dayOut.id, batch.id
    );
    if (cDayOut !== 1) throw new Error('Failed to update production_batch_day_outputs');

    // 3. Update production_batch_rm_usage (step3 row linked to allocation id)
    const rmUsageIdPrefix = `step3-${alloc.id}-%`;
    const cUsage = await tx.$executeRawUnsafe(
      `UPDATE production_batch_rm_usage
       SET input_qty = $1, required_qty = $2, available_qty_at_time = $2, actual_used_qty = $2, total_cost = $3
       WHERE batch_id::text = $4 AND rm_id::text = $5 AND id::text LIKE $6`,
      newInputQty, newBaseQty, newCost, batch.id, rm.id, rmUsageIdPrefix
    );

    // 4. Update finished_product_stock_lots (if lot exists for this day output)
    const cFg = await tx.$executeRawUnsafe(
      `UPDATE finished_product_stock_lots SET unit_cost = $1, updated_at = NOW() WHERE day_output_id::text = $2`,
      newDayOutUnitCost, dayOut.id
    );

    // 5. Update production_batch_days
    const cDay = await tx.$executeRawUnsafe(
      `UPDATE production_batch_days SET product_rm_cost = $1, day_grand_total = $2, updated_at = NOW() WHERE id::text = $3 AND batch_id::text = $4`,
      newDayProductRmCost, newDayGrandTotal, day.id, batch.id
    );
    if (cDay !== 1) throw new Error('Failed to update production_batch_days');

    // 6. Update production_batches
    const cBatch = await tx.$executeRawUnsafe(
      `UPDATE production_batches SET sub_total = $1, total_cost = $2, grand_total = $3, cost_per_unit = $4, product_yields = $5::jsonb, updated_at = NOW() WHERE id::text = $6`,
      newBatchSubTotal, newBatchTotalCost, newBatchGrandTotal, newBatchCostPerUnit, JSON.stringify(nextProductYields), batch.id
    );
    if (cBatch !== 1) throw new Error('Failed to update production_batches');

    // 7. Update InventoryBatch lot (if tracked)
    let cLot = 0;
    let newLotNetQty = null;
    if (lotId) {
      const [lot] = await tx.$queryRawUnsafe(`SELECT "netQty" FROM "InventoryBatch" WHERE id::text = $1`, String(lotId));
      if (lot) {
        newLotNetQty = r3(Number(lot.netQty || 0) - deltaBaseQty);
        if (newLotNetQty < 0) {
          const err = new Error(`Insufficient lot stock for ${lotId}: netQty=${lot.netQty}, delta=${deltaBaseQty}`);
          err.statusCode = 409;
          throw err;
        }
        cLot = await tx.$executeRawUnsafe(
          `UPDATE "InventoryBatch" SET "netQty" = $1, "updatedAt" = NOW() WHERE id::text = $2`,
          newLotNetQty, String(lotId)
        );
      }
    }

    // 8. Update RawMaterial currentStock
    const cRm = await tx.$executeRawUnsafe(
      `UPDATE "RawMaterial" SET "currentStock" = $1, "updatedAt" = NOW() WHERE id::text = $2`,
      newRmStock, rm.id
    );
    if (cRm !== 1) throw new Error('Failed to update RawMaterial');

    return {
      success: true,
      batchNo: batch.batch_no,
      rmCode: rm.code,
      deltaBaseQty,
      deltaCost,
      oldBaseQty,
      newBaseQty,
      newInputQty,
      oldCost,
      newCost,
      newRmStock,
      newLotNetQty,
      updatedRowCounts: {
        production_batch_allocation: cAlloc,
        production_batch_day_outputs: cDayOut,
        production_batch_rm_usage: cUsage,
        finished_product_stock_lots: cFg,
        production_batch_days: cDay,
        production_batches: cBatch,
        InventoryBatch: cLot,
        RawMaterial: cRm,
      },
      totals: {
        dayOutputProductRmCost: newProductRmCost,
        dayOutputTotalCost: newDayOutTotalCost,
        dayOutputUnitCost: newDayOutUnitCost,
        dayGrandTotal: newDayGrandTotal,
        batchSubTotal: newBatchSubTotal,
        batchTotalCost: newBatchTotalCost,
        batchCostPerUnit: newBatchCostPerUnit,
      },
    };
  });
}

module.exports = {
  reconcileProductionBatchRmSync,
  syncProductionBatchRmUsageAtomic,
};
