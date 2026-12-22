/**
 * Shared Raw Material production usage merging & status classification utilities.
 * Used identically by `getMaterialHistory` (/api/rm-stock/:id/history) and
 * `computeRmStockCore` (/api/rm-stock & /api/rm-stock/in-out) so lifetime stock,
 * audit history, drawer metrics, and Excel exports stay 100% consistent.
 */

const {
  resolveProductRmBaseQty,
  resolveUsageQtyToBase,
  normalizeQtyToBaseUom
} = require('./rmUomNormalize');

/**
 * Parses `product_rms` JSONB/array safely into an array.
 */
function parseProductRmsJson(rawProductRms) {
  if (Array.isArray(rawProductRms)) return rawProductRms;
  if (typeof rawProductRms === 'string') {
    try {
      const parsed = JSON.parse(rawProductRms || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }
  return [];
}

/**
 * Classifies a production usage item into mutually exclusive lifecycle states:
 * cancelled, completed (stock deducted), inProgress (WIP allocated), or notStarted.
 */
function classifyProductionUsageStatus({
  batchStatus = '',
  approvalStatus = '',
  isDraft = false,
  cancelledAt = null,
  usageStatus = '',
  completedAt = null,
  completeDate = null,
  isDayCompleted = false
}) {
  const statusLower = String(batchStatus || '').trim().toLowerCase();
  const approvalLower = String(approvalStatus || '').trim().toLowerCase();
  const usageUpper = String(usageStatus || '').trim().toUpperCase();
  const usageLower = String(usageStatus || '').trim().toLowerCase();

  const isCancelled = Boolean(
    cancelledAt ||
    statusLower === 'cancelled' ||
    usageLower === 'cancelled'
  );

  const isCompletedBatch =
    statusLower.includes('complete') ||
    statusLower.includes('done') ||
    statusLower.includes('passed') ||
    statusLower.includes('closed') ||
    statusLower === 'qc_exempt' ||
    statusLower === 'yield completed' ||
    statusLower === 'yielded' ||
    Boolean(completedAt || completeDate);

  const isCompleted = !isCancelled && (
    usageUpper === 'CONSUMED' ||
    Boolean(isDayCompleted) ||
    isCompletedBatch
  );

  const isInProgress = !isCancelled && !isCompleted && (
    statusLower.includes('progress') ||
    statusLower.includes('running') ||
    statusLower.includes('paused') ||
    statusLower.includes('active') ||
    statusLower.includes('hold')
  );

  const isNotStarted = !isCancelled && !isCompleted && !isInProgress && (
    statusLower === 'draft' ||
    statusLower === 'planned' ||
    statusLower === 'scheduled' ||
    statusLower === 'pending' ||
    approvalLower === 'draft' ||
    Boolean(isDraft)
  );

  return { isCancelled, isCompleted, isInProgress, isNotStarted };
}

/**
 * Extracts cost & lot metadata from a Step-3 `product_rms` allocation item.
 */
function extractAllocPrmCostAndLot(prm, canonicalBaseQty) {
  const allocatedBatches = Array.isArray(prm?.allocatedBatches) ? prm.allocatedBatches : [];
  const firstLot = allocatedBatches[0] || null;
  const lotNo = firstLot?.internalBatchNo ||
    firstLot?.lotNumber ||
    firstLot?.batchNumber ||
    firstLot?.batchNo ||
    prm?.lotBatchNo ||
    'Floor Allocation';
  const allocLotCost = allocatedBatches.reduce((sum, ab) => sum + Number(ab?.allocatedAmount || 0), 0);
  const rawUnitRate = Number(prm?.baseRate || firstLot?.unitRate || prm?.unitRate || prm?.rate || 0);
  const qtyForCost = canonicalBaseQty > 0 ? canonicalBaseQty : Number(prm?.takenQty ?? prm?.qty ?? 0);
  const prmTotalCost = allocLotCost > 0
    ? Number(allocLotCost.toFixed(2))
    : Number((prm?.totalCost || (qtyForCost * rawUnitRate) || 0).toFixed(2));
  const effUnitCost = allocLotCost > 0 && canonicalBaseQty > 0
    ? Number((allocLotCost / canonicalBaseQty).toFixed(2))
    : rawUnitRate;

  return {
    lotNo,
    internalBatchNo: firstLot?.internalBatchNo || firstLot?.lotNumber || firstLot?.batchNumber || null,
    supplierBatchNo: firstLot?.supplierBatchNo || null,
    unitCost: effUnitCost,
    totalCost: prmTotalCost
  };
}

/**
 * Normalizes a merged usage item quantity to the RawMaterial's canonical base UOM.
 */
function resolveNormalizedItemBaseQty(item, rm) {
  if (!item || !rm) return 0;
  if (item.canonicalBaseQty && Number(item.canonicalBaseQty) > 0) {
    return Number(item.canonicalBaseQty);
  }
  const qty = Number(item.actualUsedQty || item.requiredQty || 0);
  if (qty <= 0) return 0;
  if (item.sourceType === 'usage') {
    const normReq = normalizeQtyToBaseUom(item.requiredQty, item.uom, rm, item.conversionFactorUsed);
    return resolveUsageQtyToBase(qty, {
      selectedUom: item.uom,
      inputQty: item.inputQty,
      conversionFactorUsed: item.conversionFactorUsed
    }, rm, normReq);
  }
  if (item.uom && rm.unitId) {
    return normalizeQtyToBaseUom(qty, item.uom, rm);
  }
  return qty;
}

/**
 * Merges `production_batch_rm_usage`, `production_batch_rm_line`, and
 * `production_batch_allocation` without collapsing multi-product/multi-day rows
 * by batchId and without double-counting Step-1 or Step-3 consumption.
 */
function buildMergedProductionUsageLines({
  usages = [],
  rmLines = [],
  batchProductAllocs = [],
  resolveRm
}) {
  const rmLineIdSet = new Set();
  const rmLineBatchRmSet = new Set();
  for (const rl of (rmLines || [])) {
    if (rl.deleted_at) continue;
    rmLineIdSet.add(String(rl.id));
    const matchedRm = resolveRm([rl.raw_material_id]);
    if (matchedRm && rl.batch_id) {
      rmLineBatchRmSet.add(`${rl.batch_id}_${matchedRm.id}`);
    }
  }

  const rmLineIdMatchedBatchRmSet = new Set();
  for (const u of (usages || [])) {
    if (u.batch?.deletedAt) continue;
    const bId = u.batch?.id || u.batchId || null;
    const matchedRm = resolveRm([u.rmId, u.rawMaterial?.id, u.rawMaterial?.code, u.rawMaterial?.name]);
    if (!bId || !matchedRm) continue;
    if (rmLineIdSet.has(String(u.id))) {
      rmLineIdMatchedBatchRmSet.add(`${bId}_${matchedRm.id}`);
    }
  }

  // Prioritize CONSUMED / Completed rows if duplicates exist inside production_batch_rm_usage
  const sortedUsages = [...(usages || [])].sort((a, b) => {
    const aConsumed = String(a.status || '').toUpperCase() === 'CONSUMED' || String(a.batch?.status || '').toLowerCase().includes('complete');
    const bConsumed = String(b.status || '').toUpperCase() === 'CONSUMED' || String(b.batch?.status || '').toLowerCase().includes('complete');
    return (bConsumed ? 1 : 0) - (aConsumed ? 1 : 0);
  });

  const rawLines = [];
  for (const u of sortedUsages) {
    if (u.batch?.deletedAt) continue;
    const rm = resolveRm([u.rmId, u.rawMaterial?.id, u.rawMaterial?.code, u.rawMaterial?.name]);
    if (!rm) continue;

    rawLines.push({
      sourceType: 'usage',
      rawUsageId: String(u.id),
      sourceId: `usage-${u.id}`,
      rm,
      batchId: u.batch?.id || u.batchId || null,
      batchNo: u.batch?.batchNo || null,
      referenceNo: u.batch?.referenceNo || null,
      batchStatus: u.batch?.status || u.batch?.approvalStatus || 'Completed',
      approvalStatus: u.batch?.approvalStatus || '',
      isDraft: Boolean(u.batch?.isDraft),
      cancelledAt: u.batch?.cancelledAt || null,
      deletedAt: u.batch?.deletedAt || null,
      usageStatus: u.status || '',
      uom: u.selectedUom || null,
      inputQty: u.inputQty || null,
      conversionFactorUsed: u.conversionFactorUsed || null,
      requiredQty: Number(u.requiredQty || 0),
      availableQtyAtTime: Number(u.availableQtyAtTime || 0),
      actualUsedQty: Number(u.actualUsedQty || 0),
      unitCost: Number(u.unitCost || 0),
      totalCost: Number(u.totalCost || 0),
      startDate: u.batch?.startDate || u.batch?.startedAt || u.batch?.createdAt || new Date(),
      startedAt: u.batch?.startedAt || null,
      createdAt: u.batch?.createdAt || null,
      completeDate: u.batch?.completeDate || null,
      completedAt: u.batch?.completedAt || null,
      startedBy: u.batch?.startedBy || 'Operator',
      productName: u.batch?.product?.name || 'Manufactured Item',
      productCode: u.batch?.product?.code || u.batch?.product?.sku || '',
      rmBatchTaken: u.internalBatchNo || u.supplierBatchNo || null,
      internalBatchNo: u.internalBatchNo || null,
      supplierBatchNo: u.supplierBatchNo || null,
      dayNo: null,
      dayLabel: null,
      isDayCompleted: false,
      isWipAllocation: false
    });
  }

  for (const rl of (rmLines || [])) {
    if (rl.deleted_at) continue;
    const rm = resolveRm([rl.raw_material_id]);
    if (!rm) continue;
    rawLines.push({
      sourceType: 'rmline',
      sourceId: `rmline-${rl.id}`,
      rm,
      batchId: rl.batch_id,
      batchNo: rl.batch_no || null,
      referenceNo: rl.reference_no || null,
      batchStatus: rl.batch_status || rl.approval_status || 'In Progress',
      approvalStatus: rl.approval_status || '',
      isDraft: false,
      cancelledAt: rl.cancelled_at || null,
      deletedAt: rl.deleted_at || null,
      usageStatus: 'ALLOCATED',
      uom: rl.uom || null,
      requiredQty: Number(rl.required_qty || 0),
      availableQtyAtTime: Number(rm.currentStock || 0),
      actualUsedQty: Number(rl.taken_qty || rl.required_qty || 0),
      unitCost: Number(rl.unit_rate || 0),
      totalCost: Number(rl.total_cost || 0),
      startDate: rl.start_date || rl.started_at || rl.created_at || new Date(),
      startedAt: rl.started_at || null,
      createdAt: rl.created_at || null,
      completeDate: rl.complete_date || null,
      completedAt: rl.completed_at || null,
      startedBy: rl.started_by || 'Operator',
      productName: rl.product_name || 'Manufactured Item',
      productCode: rl.product_code || rl.product_sku || '',
      rmBatchTaken: 'Floor Allocation',
      internalBatchNo: null,
      supplierBatchNo: null,
      dayNo: null,
      dayLabel: null,
      isDayCompleted: false,
      isWipAllocation: false
    });
  }

  const allocCompletedBatchRmSet = new Set();
  const seenSource3RowSet = new Set();

  for (const pa of (batchProductAllocs || [])) {
    if (pa.deleted_at) continue;
    const prmList = parseProductRmsJson(pa.product_rms);
    const dayStatusUpper = String(pa.day_status || '').trim().toUpperCase();
    const paBatchStatusLower = String(pa.batch_status || pa.approval_status || '').trim().toLowerCase();
    const isParentCompleted =
      paBatchStatusLower.includes('complete') ||
      paBatchStatusLower === 'qc_exempt' ||
      paBatchStatusLower === 'closed' ||
      Boolean(pa.completed_at || pa.complete_date);
    const isDayCompleted = Boolean(
      (dayStatusUpper && dayStatusUpper !== 'IN_PROGRESS') ||
      (!dayStatusUpper && isParentCompleted)
    );

    for (let idx = 0; idx < prmList.length; idx++) {
      const prm = prmList[idx];
      const rm = resolveRm([
        prm?.rmId, prm?.rawMaterialId,
        prm?.rmCode, prm?.rawMaterialCode,
        prm?.rmName, prm?.rawMaterialName
      ]);
      if (!rm) continue;

      const canonicalBaseQty = resolveProductRmBaseQty(prm, rm);
      const prmQty = Number(prm?.takenQty ?? prm?.qty ?? prm?.quantity ?? 0);
      if (canonicalBaseQty <= 0 && prmQty <= 0) continue;

      const rowKey = `${pa.id}_${idx}_${rm.id}`;
      if (seenSource3RowSet.has(rowKey)) continue;
      seenSource3RowSet.add(rowKey);

      if (isDayCompleted && pa.batch_id) {
        allocCompletedBatchRmSet.add(`${pa.batch_id}_${rm.id}`);
      }

      const costLot = extractAllocPrmCostAndLot(prm, canonicalBaseQty);
      const dayNoNum = pa.day_no ? Number(pa.day_no) : null;

      rawLines.push({
        sourceType: 'alloc',
        allocKey: `${pa.id}_${idx}`,
        sourceId: `alloc-${pa.id}-${idx}`,
        rm,
        batchId: pa.batch_id,
        batchNo: pa.batch_no || null,
        referenceNo: pa.reference_no || null,
        batchStatus: pa.batch_status || pa.approval_status || 'In Progress',
        approvalStatus: pa.approval_status || '',
        isDraft: false,
        cancelledAt: pa.cancelled_at || null,
        deletedAt: pa.deleted_at || null,
        usageStatus: isDayCompleted ? 'CONSUMED' : 'ALLOCATED',
        uom: prm.uom || prm.selectedUom || rm.unitId || null,
        inputQty: prmQty,
        conversionFactorUsed: prm.conversionFactor || null,
        canonicalBaseQty,
        requiredQty: prmQty > 0 ? prmQty : canonicalBaseQty,
        availableQtyAtTime: Number(rm.currentStock || 0),
        actualUsedQty: prmQty > 0 ? prmQty : canonicalBaseQty,
        unitCost: costLot.unitCost,
        totalCost: costLot.totalCost,
        startDate: (isDayCompleted ? pa.day_production_date : null) || pa.start_date || pa.started_at || pa.created_at || new Date(),
        startedAt: pa.started_at || null,
        createdAt: pa.created_at || null,
        completeDate: pa.complete_date || null,
        completedAt: pa.completed_at || null,
        startedBy: pa.started_by || 'Operator',
        productId: pa.product_id || null,
        productName: pa.product_name || 'Manufactured Item',
        productCode: pa.product_code || pa.product_sku || '',
        rmBatchTaken: costLot.lotNo,
        internalBatchNo: costLot.internalBatchNo,
        supplierBatchNo: costLot.supplierBatchNo,
        dayNo: dayNoNum,
        dayLabel: pa.day_label || (dayNoNum ? `Day ${dayNoNum}` : null),
        isDayCompleted,
        isWipAllocation: !isDayCompleted
      });
    }
  }

  const step1UsageBatchRmSet = new Set();
  const seenRmLineBatchRmSet = new Set();
  const legacyStep1ClaimedSet = new Set();
  const deduped = [];

  for (const item of rawLines) {
    const batchKey = `${item.batchId || 'batch'}_${item.rm.id}`;
    if (item.sourceType === 'usage') {
      const isMatchedRmLineId = rmLineIdSet.has(item.rawUsageId);
      const isLegacyStep1 =
        !isMatchedRmLineId &&
        rmLineBatchRmSet.has(batchKey) &&
        !rmLineIdMatchedBatchRmSet.has(batchKey) &&
        !legacyStep1ClaimedSet.has(batchKey);

      if (isMatchedRmLineId || isLegacyStep1) {
        if (isLegacyStep1) legacyStep1ClaimedSet.add(batchKey);
        step1UsageBatchRmSet.add(batchKey);
      } else {
        // Step-3 allocations are tracked cleanly per-day/product in production_batch_allocation;
        // skip overlapping Step-3 production_batch_rm_usage rows when alloc has completed day data.
        if (allocCompletedBatchRmSet.has(batchKey)) continue;
      }
    } else if (item.sourceType === 'rmline') {
      if (step1UsageBatchRmSet.has(batchKey) || seenRmLineBatchRmSet.has(batchKey)) continue;
      seenRmLineBatchRmSet.add(batchKey);
    }

    deduped.push(item);
  }

  return deduped;
}

/**
 * Checks whether an `InventoryBatch` record belongs to the target `RawMaterial` (`rm`).
 * Strictly prevents sibling items' batches inside multi-item POs or GRNs from leaking into `rm`.
 */
function isBatchForRawMaterial(batch, rm, { allowUnattributedSingleItem = false } = {}) {
  if (!batch || !rm) return false;
  const rmId = String(rm.id || '').trim().toLowerCase();
  const rmCode = String(rm.code || '').trim().toUpperCase();
  const rmName = String(rm.name || '').trim().toLowerCase();
  const batchRmId = String(batch.rawMaterialId || '').trim();

  if (batchRmId) {
    if (batchRmId.toLowerCase() === rmId) return true;
    if (rmCode && batchRmId.toUpperCase() === rmCode) return true;
    return false;
  }

  if (batch.rawMaterialName && rmName) {
    return String(batch.rawMaterialName).trim().toLowerCase() === rmName;
  }

  return Boolean(allowUnattributedSingleItem);
}

/**
 * Selects the matching `InventoryBatch` for `rm` from a GRN's `inventoryBatches` array
 * (avoiding grabbing index 0 from a multi-item GRN belonging to a different item).
 */
function pickMatchingGrnBatch(grnBatches, rm) {
  if (!Array.isArray(grnBatches) || grnBatches.length === 0) return null;
  const exact = grnBatches.find(b => isBatchForRawMaterial(b, rm));
  if (exact) return exact;
  if (grnBatches.length === 1 && !grnBatches[0]?.rawMaterialId && !grnBatches[0]?.rawMaterialName) {
    return grnBatches[0];
  }
  return null;
}

/**
 * Identifies auto-generated RMStockAdjustment rows created during Invoice / Tax Invoice / POS
 * creation or editing so ledgers & reports do not double-count them alongside customer_order_items.
 * Sample Order edits remain included because Sample Orders are excluded from invoice resale queries.
 */
function isAutoInvoiceRmAdjustmentNote(notes) {
  const s = String(notes || '').toLowerCase();
  if (!s) return false;
  if (s.includes('sold / dispatched in') || s.includes('sold/dispatched in')) return true;
  if (
    (s.includes('additional issued during ') || s.includes('reduced/reverted during ')) &&
    /\b(invoice|tax invoice|pos)\s+edit\b/.test(s)
  ) {
    return true;
  }
  return false;
}

module.exports = {
  parseProductRmsJson,
  classifyProductionUsageStatus,
  extractAllocPrmCostAndLot,
  resolveNormalizedItemBaseQty,
  buildMergedProductionUsageLines,
  isBatchForRawMaterial,
  pickMatchingGrnBatch,
  isAutoInvoiceRmAdjustmentNote
};
