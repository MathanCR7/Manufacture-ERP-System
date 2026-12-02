const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
const round4 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 10000) / 10000;

/**
 * Resolves live sellable lot stock map and batch-product coverage set
 * from `finished_product_stock_lots` (excluding soft-deleted batches).
 */
async function getSellableLotStockMaps(prisma, productIds = null) {
  const lotStockMap = {};
  const lotCoveredBatchProduct = new Set();

  try {
    const lotRows = productIds && productIds.length > 0
      ? await prisma.$queryRawUnsafe(`
          SELECT l.product_id, l.batch_id, SUM(l.remaining_qty)::float AS remaining_qty
          FROM finished_product_stock_lots l
          LEFT JOIN production_batches pb ON pb.id = l.batch_id
          WHERE l.product_id = ANY($1::text[])
            AND l.is_sellable = TRUE
            AND l.remaining_qty > 0
            AND (pb.id IS NULL OR pb.deleted_at IS NULL)
          GROUP BY l.product_id, l.batch_id;
        `, productIds)
      : await prisma.$queryRawUnsafe(`
          SELECT l.product_id, l.batch_id, SUM(l.remaining_qty)::float AS remaining_qty
          FROM finished_product_stock_lots l
          LEFT JOIN production_batches pb ON pb.id = l.batch_id
          WHERE l.is_sellable = TRUE
            AND l.remaining_qty > 0
            AND (pb.id IS NULL OR pb.deleted_at IS NULL)
          GROUP BY l.product_id, l.batch_id;
        `);

    for (const lr of lotRows || []) {
      lotStockMap[lr.product_id] = (lotStockMap[lr.product_id] || 0) + Number(lr.remaining_qty || 0);
      if (lr.batch_id) lotCoveredBatchProduct.add(`${lr.batch_id}::${lr.product_id}`);
    }
  } catch (_) {
    // Graceful fallback if finished_product_stock_lots is absent in minimal test DBs
  }

  return { lotStockMap, lotCoveredBatchProduct };
}

/**
 * Resolves live stock summary for all active finished products.
 * Precedence: active sellable lots + uncovered legacy completed batches -> products.current_stock -> opening_stock + netMovement.
 */
async function resolveProductStockSummary(prisma) {
  const subcategoryMap = {};
  try {
    const subs = await prisma.productSubcategory.findMany({ select: { id: true, name: true } });
    subs.forEach(s => { subcategoryMap[s.id] = s.name; });
  } catch (_) {}

  const productsData = await prisma.$queryRaw`
    SELECT 
      p.id, 
      p.code, 
      p.name, 
      p.subcategory_id AS "subcategoryId",
      p.opening_stock AS "openingStock", 
      p.current_stock AS "currentStock",
      p.sale_price AS "salePrice", 
      p.alert_level AS "alertLevel",
      p.unit_id AS "unitId",
      p.specifications,
      p.created_at AS "createdAt",
      c.name AS "categoryName",
      u.abbreviation AS "unitAbbr", 
      u.name AS "unitName",
      psl.min_level AS "minLevel", 
      psl.max_level AS "maxLevel", 
      psl.reorder_point AS "reorderPoint",
      COALESCE(sm.net_movement, 0)::float AS "netMovement"
    FROM products p
    LEFT JOIN "ProductCategory" c ON p.category_id = c.id
    LEFT JOIN "UOM" u ON p.unit_id = u.id
    LEFT JOIN product_stock_levels psl ON p.id = psl.product_id
    LEFT JOIN (
      SELECT product_id, SUM(direction * quantity) AS net_movement
      FROM product_stock_movements
      GROUP BY product_id
    ) sm ON p.id = sm.product_id
    WHERE p.deleted_at IS NULL
    ORDER BY p.code ASC
  `;

  const { lotStockMap, lotCoveredBatchProduct } = await getSellableLotStockMaps(prisma);

  const legacyBatchStockMap = {};
  try {
    const legacyBatches = await prisma.productionBatchNew.findMany({
      where: {
        status: { in: ['Completed', 'qc_passed'] },
        remainingQty: { gt: 0 },
        deletedAt: null
      },
      select: { id: true, productId: true, remainingQty: true }
    });
    for (const b of legacyBatches || []) {
      if (lotCoveredBatchProduct.has(`${b.id}::${b.productId}`)) continue;
      legacyBatchStockMap[b.productId] = (legacyBatchStockMap[b.productId] || 0) + Number(b.remainingQty || 0);
    }
  } catch (_) {}

  const result = [];
  for (const row of productsData || []) {
    const ledgerMovementStock = Number(row.openingStock || 0) + Number(row.netMovement || 0);
    const rawCurrentStock = row.currentStock !== null && row.currentStock !== undefined ? Number(row.currentStock) : null;
    const batchStock = (lotStockMap[row.id] || 0) + (legacyBatchStockMap[row.id] || 0);

    let currentStock = 0;
    if (batchStock > 0) {
      currentStock = batchStock;
    } else if (rawCurrentStock !== null && !isNaN(rawCurrentStock)) {
      currentStock = rawCurrentStock;
    } else {
      currentStock = ledgerMovementStock;
    }

    const minLevel = row.minLevel !== null && row.minLevel !== undefined ? Number(row.minLevel) : Number(row.alertLevel || 0) * 0.5;
    const maxLevel = row.maxLevel !== null && row.maxLevel !== undefined ? Number(row.maxLevel) : 0;
    const reorderPoint = row.reorderPoint !== null && row.reorderPoint !== undefined ? Number(row.reorderPoint) : Number(row.alertLevel || 0);

    let status = 'OK';
    if (currentStock <= minLevel && minLevel > 0) {
      status = 'Critical';
    } else if (currentStock <= reorderPoint && reorderPoint > 0) {
      status = 'Low';
    }

    const categoryName = row.categoryName || row.specifications?.group || 'General';
    const subcategoryName = subcategoryMap[row.subcategoryId] || row.specifications?.category || row.specifications?.series || '-';
    const unitName = row.unitAbbr || row.unitName || row.unitId || 'pcs';
    const salePrice = Number(row.salePrice || 0);
    const hasStockDeviation = rawCurrentStock !== null && !isNaN(rawCurrentStock) && Math.abs(rawCurrentStock - currentStock) > 0.001;

    result.push({
      id: row.id,
      code: row.code,
      systemCode: row.code,
      name: row.name,
      productName: row.name,
      category: categoryName,
      baseCategory: categoryName,
      subcategory: subcategoryName,
      unit: unitName,
      unitOfSale: unitName,
      currentStock,
      stock: currentStock,
      batchStock,
      ledgerStock: ledgerMovementStock,
      directStock: rawCurrentStock,
      hasStockDeviation,
      minLevel,
      maxLevel,
      reorderPoint,
      unitValue: salePrice,
      totalValue: currentStock * salePrice,
      status,
      salePrice,
      createdAt: row.createdAt || null
    });
  }

  return result;
}

/**
 * Returns products in Critical or Low stock status using unified live stock.
 */
async function resolveLowStockProducts(prisma) {
  const all = await resolveProductStockSummary(prisma);
  return all.filter(item => item.status === 'Critical' || item.status === 'Low');
}

/**
 * Fetches global stock ledger movements enriched with product code/category/subcategory
 * and per-product batch lot numbers.
 */
async function resolveProductStockMovements(prisma) {
  const movements = await prisma.productStockMovement.findMany({
    include: {
      product: {
        include: {
          category: { select: { id: true, name: true } },
          subcategory: { select: { id: true, name: true } },
          unit: { select: { id: true, abbreviation: true, name: true } }
        }
      },
      batch: { select: { id: true, referenceNo: true, batchNo: true } },
      order: { select: { id: true, referenceNo: true, docNo: true } }
    },
    orderBy: { createdAt: 'desc' }
  });

  // Also load extra columns (product_batch_no, product_serial_no, day_id) if present in DB
  let extraMap = new Map();
  try {
    const extraRows = await prisma.$queryRawUnsafe(`
      SELECT m.id, m.product_batch_no, m.product_serial_no, m.day_id, d.day_no
      FROM product_stock_movements m
      LEFT JOIN production_batch_days d ON d.id = m.day_id;
    `);
    for (const r of extraRows || []) {
      extraMap.set(r.id, r);
    }
  } catch (_) {}

  return movements.map(m => {
    const extra = extraMap.get(m.id);
    return {
      ...m,
      quantity: Number(m.quantity || 0),
      productBatchNo: extra?.product_batch_no || null,
      productSerialNo: extra?.product_serial_no || null,
      dayNo: extra?.day_no ? Number(extra.day_no) : null,
      product: m.product ? {
        ...m.product,
        categoryName: m.product.category?.name || m.product.specifications?.group || 'General',
        subcategoryName: m.product.subcategory?.name || m.product.specifications?.category || '-',
        unitAbbr: m.product.unit?.abbreviation || m.product.unit?.name || 'pcs'
      } : null
    };
  });
}

/**
 * Builds respective-item RM consumption list from a product's day outputs
 * (per-product Added RMs + proportional Base Mix RM share), falling back to batch RM usages for legacy single-product runs.
 */
async function buildRespectiveProductRMs(prisma, product, dayOutputRows, batches, legacyBatches = batches) {
  const actualRawMaterialsMap = new Map();
  const batchWiseRMUsages = [];

  // Load live RM metadata for stock display & base RM lines for batches
  const batchIds = [...new Set((dayOutputRows || []).map(o => o.batch_id).filter(Boolean))];
  const baseLinesByBatch = new Map();
  const baseTotalCostByBatch = new Map();

  if (batchIds.length > 0) {
    try {
      const rmLines = await prisma.$queryRawUnsafe(`
        SELECT pbl.batch_id, pbl.raw_material_id, pbl.uom,
               COALESCE(pbl.taken_qty, pbl.required_qty, 0)::float AS qty,
               COALESCE(NULLIF(pbl.unit_rate, 0), rm."ratePerUnit", 0)::float AS unit_rate,
               rm.code AS rm_code, rm.name AS rm_name, rm."unitId" AS rm_unit,
               rm."currentStock"::float AS current_stock
        FROM production_batch_rm_line pbl
        LEFT JOIN "RawMaterial" rm ON rm.id = pbl.raw_material_id
        WHERE pbl.batch_id = ANY($1::text[]);
      `, batchIds);

      for (const line of rmLines || []) {
        if (!baseLinesByBatch.has(line.batch_id)) baseLinesByBatch.set(line.batch_id, []);
        const lineCost = Number(line.qty || 0) * Number(line.unit_rate || 0);
        baseLinesByBatch.get(line.batch_id).push({ ...line, lineCost });
        baseTotalCostByBatch.set(line.batch_id, (baseTotalCostByBatch.get(line.batch_id) || 0) + lineCost);
      }
    } catch (_) {}
  }

  // Collect all RM IDs from product_rms across day outputs to fetch fresh currentStock
  const addedRmIds = new Set();
  for (const o of dayOutputRows || []) {
    const prms = Array.isArray(o.product_rms) ? o.product_rms : [];
    for (const prm of prms) {
      const rmId = prm.rmId || prm.rawMaterialId;
      if (rmId) addedRmIds.add(rmId);
    }
  }
  const liveRmMap = new Map();
  if (addedRmIds.size > 0) {
    try {
      const rms = await prisma.rawMaterial.findMany({
        where: { id: { in: [...addedRmIds] } },
        select: { id: true, code: true, name: true, unitId: true, currentStock: true }
      });
      rms.forEach(r => liveRmMap.set(r.id, r));
    } catch (_) {}
  }

  const batchLookup = new Map((batches || []).map(b => [b.id, b]));
  const addAggRM = ({ rmId, rmCode, rmName, rmUnit, currentStock, qty, unitCost, totalCost }) => {
    if (!rmId) return;
    if (!actualRawMaterialsMap.has(rmId)) {
      actualRawMaterialsMap.set(rmId, {
        id: rmId,
        rmId,
        rmCode: rmCode || 'RM',
        rmName: rmName || 'Raw Material',
        rmUnit: rmUnit || 'kg',
        currentStock: Number(currentStock || 0),
        totalConsumedQty: 0,
        totalCost: 0,
        batchesCount: 0,
        unitPrice: Number(unitCost || 0)
      });
    }
    const agg = actualRawMaterialsMap.get(rmId);
    agg.totalConsumedQty = round4(agg.totalConsumedQty + Number(qty || 0));
    agg.totalCost = round2(agg.totalCost + Number(totalCost || 0));
    agg.batchesCount += 1;
    if (Number(unitCost || 0) > 0) agg.unitPrice = Number(unitCost);
  };

  if (dayOutputRows && dayOutputRows.length > 0) {
    for (const o of dayOutputRows) {
      const b = batchLookup.get(o.batch_id) || {};
      const oYield = Number(o.actual_yield || 0);
      const oPlanned = Number(o.theoretical_qty || oYield || 0);
      const oDate = o.production_date || o.created_at || b.startDate || b.createdAt;
      const oRef = o.product_batch_no || b.referenceNo || b.batchNo || 'N/A';

      // 1) Proportional share of Base Mix Formulation RMs (scaled strictly to this item's base_rm_cost)
      const baseLines = baseLinesByBatch.get(o.batch_id) || [];
      const batchBaseCost = baseTotalCostByBatch.get(o.batch_id) || 0;
      const itemBaseRmCost = Number(o.base_rm_cost || 0);
      const shareRatio = batchBaseCost > 0 && itemBaseRmCost > 0 ? (itemBaseRmCost / batchBaseCost) : 0;

      if (shareRatio > 0) {
        for (const bl of baseLines) {
          const shareQty = round4(Number(bl.qty || 0) * shareRatio);
          const shareCost = round2(Number(bl.lineCost || 0) * shareRatio);
          if (shareQty <= 0 && shareCost <= 0) continue;

          batchWiseRMUsages.push({
            id: `${o.id}-base-${bl.raw_material_id}`,
            batchId: o.batch_id,
            batchNo: oRef,
            referenceNo: b.referenceNo || oRef,
            dayNo: Number(o.day_no || 1),
            batchDate: oDate,
            shift: b.shift || 'Morning',
            machineLine: b.machineLine || 'Main Processing Line',
            batchStatus: o.day_status || b.status || 'COMPLETED',
            productionType: b.productionType || 'STANDARD',
            plannedQuantity: oPlanned,
            actualOutput: oYield,
            rmId: bl.raw_material_id,
            rmCode: bl.rm_code || 'RM',
            rmName: `${bl.rm_name || 'Base RM'} (Base Share)`,
            consumedQty: shareQty,
            rmUnit: bl.uom || bl.rm_unit || 'kg',
            unitPrice: Number(bl.unit_rate || 0),
            totalCost: shareCost,
            currentStock: Number(bl.current_stock || 0)
          });

          addAggRM({
            rmId: bl.raw_material_id,
            rmCode: bl.rm_code,
            rmName: `${bl.rm_name || 'Base RM'} (Base Share)`,
            rmUnit: bl.uom || bl.rm_unit,
            currentStock: bl.current_stock,
            qty: shareQty,
            unitCost: bl.unit_rate,
            totalCost: shareCost
          });
        }
      }

      // 2) Per-product Added RMs & Packaging from production_batch_day_outputs.product_rms
      const prms = Array.isArray(o.product_rms) ? o.product_rms : [];
      for (let idx = 0; idx < prms.length; idx++) {
        const prm = prms[idx];
        const rmId = prm.rmId || prm.rawMaterialId;
        const liveRm = liveRmMap.get(rmId);
        const qty = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
        const unitCost = Number(prm.unitRate ?? prm.rate ?? prm.baseRate ?? 0);
        const totalCost = round2(prm.totalCost !== undefined ? Number(prm.totalCost) : (qty * unitCost));
        const rmUnit = prm.uom || prm.primaryUom || liveRm?.unitId || 'kg';
        const rmCode = prm.rmCode || prm.rawMaterialCode || liveRm?.code || 'RM';
        const rmName = prm.rmName || prm.rawMaterialName || liveRm?.name || 'Raw Material';
        const currentStock = liveRm ? Number(liveRm.currentStock || 0) : Number(prm.currentStock || 0);

        batchWiseRMUsages.push({
          id: `${o.id}-prm-${rmId || idx}`,
          batchId: o.batch_id,
          batchNo: oRef,
          referenceNo: b.referenceNo || oRef,
          dayNo: Number(o.day_no || 1),
          batchDate: oDate,
          shift: b.shift || 'Morning',
          machineLine: b.machineLine || 'Main Processing Line',
          batchStatus: o.day_status || b.status || 'COMPLETED',
          productionType: b.productionType || 'STANDARD',
          plannedQuantity: oPlanned,
          actualOutput: oYield,
          rmId: rmId || `prm-${idx}`,
          rmCode,
          rmName,
          consumedQty: qty,
          rmUnit,
          unitPrice: unitCost,
          totalCost,
          currentStock
        });

        addAggRM({ rmId: rmId || `prm-${idx}`, rmCode, rmName, rmUnit, currentStock, qty, unitCost, totalCost });
      }
    }
  } else {
    // Legacy single-product batches without day outputs
    for (const b of legacyBatches || []) {
      const bPlanned = Number(b.quantity || b.plannedQuantity || 0);
      const bOutput = Number(b.actualOutput !== null && b.actualOutput !== undefined ? b.actualOutput : (b.quantity || 0));
      for (const u of b.rmUsages || []) {
        const rm = u.rawMaterial;
        if (!rm) continue;
        const usedQty = Number(u.actualUsedQty || u.requiredQty || u.inputQty || 0);
        const unitCost = Number(u.unitCost || 0);
        const totalCost = round2(u.totalCost || (usedQty * unitCost));
        const uom = u.selectedUom || rm.uoms?.[0]?.uom?.abbreviation || rm.unitId || 'kg';

        batchWiseRMUsages.push({
          id: u.id,
          batchId: b.id,
          batchNo: b.batchNo || b.referenceNo || 'N/A',
          referenceNo: b.referenceNo || 'N/A',
          batchDate: b.startDate || b.createdAt,
          shift: b.shift || 'Morning',
          machineLine: b.machineLine || 'Main Processing Line',
          batchStatus: b.status,
          productionType: b.productionType || (b.orderId ? 'Order-Based' : 'STANDARD'),
          plannedQuantity: bPlanned,
          actualOutput: bOutput,
          rmId: rm.id,
          rmCode: rm.code,
          rmName: rm.name,
          consumedQty: usedQty,
          rmUnit: uom,
          unitPrice: unitCost,
          totalCost,
          currentStock: Number(rm.currentStock || 0)
        });

        addAggRM({
          rmId: rm.id,
          rmCode: rm.code,
          rmName: rm.name,
          rmUnit: uom,
          currentStock: rm.currentStock,
          qty: usedQty,
          unitCost,
          totalCost
        });
      }
    }
  }

  return { actualRawMaterialsMap, batchWiseRMUsages };
}

/**
 * Resolves full Tally-style stock query & audit trail for one finished product.
 */
async function resolveProductStockHistory(prisma, productId) {
  const product = await prisma.finishedProduct.findFirst({
    where: {
      OR: [{ id: productId }, { code: productId }],
      deletedAt: null
    },
    include: {
      category: true,
      subcategory: true,
      unit: true,
      creator: { select: { id: true, name: true, email: true, role: true } },
      stockLevels: true,
      bom: {
        include: {
          rawMaterial: { include: { uoms: true } }
        }
      },
      nonInventoryCosts: { include: { item: true } },
      stages: { include: { stage: true } }
    }
  });

  if (!product) return null;

  // 1. Stock Movements from ledger table (explicit order select avoids missing-column errors across DB versions)
  const rawMovements = await prisma.productStockMovement.findMany({
    where: { productId: product.id },
    include: {
      batch: { include: { qcTests: true } },
      order: {
        select: {
          id: true,
          docNo: true,
          referenceNo: true,
          customerName: true,
          createdAt: true,
          deliveryDate: true,
          status: true,
          type: true,
          customer: { select: { id: true, name: true, phone: true, email: true } }
        }
      },
      creator: { select: { id: true, name: true, email: true, role: true } }
    },
    orderBy: { createdAt: 'asc' }
  });

  // Load extra movement columns (product_batch_no, product_serial_no)
  const movExtraMap = new Map();
  try {
    const extraMovRows = await prisma.$queryRawUnsafe(`
      SELECT id, product_batch_no, product_serial_no, day_id
      FROM product_stock_movements
      WHERE product_id = $1;
    `, product.id);
    for (const r of extraMovRows || []) movExtraMap.set(r.id, r);
  } catch (_) {}

  // 2. Per-product day outputs & sellable lots
  const dayOutputRows = await prisma.$queryRawUnsafe(`
    SELECT o.*, d.production_date, d.status AS day_status, d.day_batch_code,
           pb.reference_no AS parent_reference_no, pb.base_id, pb.template_id,
           bm.name AS base_name, pt.name AS template_name,
           l.remaining_qty AS lot_remaining_qty
    FROM production_batch_day_outputs o
    LEFT JOIN production_batch_days d ON d.id = o.day_id
    LEFT JOIN production_batches pb ON pb.id = o.batch_id
    LEFT JOIN base_master bm ON bm.id = pb.base_id
    LEFT JOIN production_templates pt ON pt.id = pb.template_id
    LEFT JOIN finished_product_stock_lots l ON l.day_output_id = o.id
    WHERE o.product_id = $1
      AND (pb.id IS NULL OR pb.deleted_at IS NULL)
    ORDER BY o.day_no DESC, o.created_at DESC;
  `, product.id).catch(() => []);

  const { lotStockMap } = await getSellableLotStockMaps(prisma, [product.id]);
  const lotStock = Number(lotStockMap[product.id] || 0);

  // Synthesize missing or delta-drifted production_in entries for pushed_to_sales day outputs
  const recordedQtyByLotKey = new Map();
  const recordedQtyByBatchId = new Map();

  const combinedRawMovements = rawMovements.map(m => {
    const ex = movExtraMap.get(m.id);
    const qty = Number(m.quantity || 0);
    const dir = m.direction || 1;
    if (m.batchId) {
      recordedQtyByBatchId.set(m.batchId, (recordedQtyByBatchId.get(m.batchId) || 0) + (dir * qty));
      if (ex?.product_batch_no) {
        const key = `${m.batchId}::${ex.product_batch_no}`;
        recordedQtyByLotKey.set(key, (recordedQtyByLotKey.get(key) || 0) + (dir * qty));
      }
    }
    return {
      id: m.id,
      type: m.type,
      direction: dir,
      quantity: qty,
      referenceNo: ex?.product_batch_no || m.batch?.referenceNo || m.batch?.batchNo || m.order?.referenceNo || 'MANUAL',
      batchId: m.batchId,
      orderId: m.orderId,
      batchNo: ex?.product_batch_no || m.batch?.batchNo || m.batch?.referenceNo || null,
      serialNo: ex?.product_serial_no || null,
      orderNo: m.order?.referenceNo || null,
      note: m.note || '',
      actorName: m.creator?.name || 'System User',
      actorRole: m.creator?.role || 'OPERATOR',
      createdAt: m.createdAt
    };
  });

  // Group day outputs by (batch_id, product_batch_no) in case same product has multiple runs
  const dayOutByBatchId = new Map();
  for (const o of dayOutputRows || []) {
    if (!o.pushed_to_sales || Number(o.actual_yield || 0) <= 0) continue;
    dayOutByBatchId.set(o.batch_id, (dayOutByBatchId.get(o.batch_id) || 0) + Number(o.actual_yield || 0));
  }

  for (const o of dayOutputRows || []) {
    if (!o.pushed_to_sales || Number(o.actual_yield || 0) <= 0) continue;
    const yieldQty = Number(o.actual_yield || 0);
    const key = o.product_batch_no ? `${o.batch_id}::${o.product_batch_no}` : null;
    const recordedForLot = key && recordedQtyByLotKey.has(key)
      ? recordedQtyByLotKey.get(key)
      : (!key && recordedQtyByBatchId.has(o.batch_id) ? recordedQtyByBatchId.get(o.batch_id) : 0);

    // If movements exist for the batch without product_batch_no stored, compare at batch-product aggregate level
    const delta = key && recordedQtyByLotKey.has(key)
      ? round2(yieldQty - recordedForLot)
      : (!recordedQtyByBatchId.has(o.batch_id) ? yieldQty : 0);

    if (Math.abs(delta) <= 0.001) continue;

    const isInitialSync = Math.abs(recordedForLot) <= 0.001;
    combinedRawMovements.push({
      id: `lot-sync-${o.id}`,
      type: delta > 0 ? 'production_in' : 'production_reversal',
      direction: delta > 0 ? 1 : -1,
      quantity: Math.abs(delta),
      referenceNo: o.product_batch_no || o.parent_reference_no || 'PROD',
      batchId: o.batch_id,
      orderId: null,
      batchNo: o.product_batch_no || o.parent_reference_no || null,
      serialNo: o.product_serial_no || null,
      orderNo: null,
      note: isInitialSync
        ? `Day ${o.day_no || 1} Output Released to Sales | Batch: ${o.product_batch_no || '-'} | Serial: ${o.product_serial_no || '-'} | Ref: ${o.parent_reference_no || '-'}`
        : `Day ${o.day_no || 1} Edit Sync (${delta > 0 ? '+' : ''}${delta}) | Batch: ${o.product_batch_no || '-'} | Ref: ${o.parent_reference_no || '-'}`,
      actorName: 'Production Floor',
      actorRole: 'PRODUCTION_STAFF',
      createdAt: isInitialSync ? (o.created_at || o.production_date || new Date()) : (o.updated_at || o.created_at || new Date())
    });
  }

  combinedRawMovements.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  let runningBalance = Number(product.openingStock || 0);
  const chronologicalMovements = combinedRawMovements.map(m => {
    runningBalance += (m.direction || 1) * Number(m.quantity || 0);
    return {
      ...m,
      balanceAfter: runningBalance
    };
  });

  const ledgerMovements = [...chronologicalMovements].reverse();

  // Authoritative current stock: active sellable lots > product.currentStock > ledger running balance
  const rawCurrentStock = product.currentStock !== null && product.currentStock !== undefined ? Number(product.currentStock) : null;
  const currentBalance = lotStock > 0
    ? lotStock
    : (rawCurrentStock !== null && !isNaN(rawCurrentStock) ? rawCurrentStock : runningBalance);

  // 3. Production Batches (STRICTLY respective item planned/yield/cost — never combined whole-tank 2000/1613!)
  const movementBatchIds = rawMovements.map(m => m.batchId).filter(Boolean);
  const relatedBatchIdRows = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT batch_id FROM (
      SELECT batch_id FROM production_batch_items WHERE product_id = $1
      UNION
      SELECT batch_id FROM production_batch_day_outputs WHERE product_id = $1
      UNION
      SELECT batch_id FROM finished_product_stock_lots WHERE product_id = $1
    ) sub WHERE batch_id IS NOT NULL;
  `, product.id).catch(() => []);

  const allBatchIds = Array.from(new Set([
    ...movementBatchIds,
    ...relatedBatchIdRows.map(r => r.batch_id)
  ]));

  const batchesWhere = allBatchIds.length > 0
    ? { OR: [{ productId: product.id }, { id: { in: allBatchIds } }], deletedAt: null }
    : { productId: product.id, deletedAt: null };

  const batches = await prisma.productionBatchNew.findMany({
    where: batchesWhere,
    include: {
      creator: { select: { name: true } },
      order: { select: { id: true, docNo: true, referenceNo: true, type: true } },
      rmUsages: { include: { rawMaterial: { include: { uoms: true } } } },
      qcTests: { include: { tester: { select: { name: true } } } }
    },
    orderBy: { createdAt: 'desc' }
  });

  const batchLookup = new Map(batches.map(b => [b.id, b]));
  const batchesCoveredByDayOutputs = new Set();
  const multiDayBatchIds = new Set();
  const batchIdsList = batches.map(b => b.id);
  if (batchIdsList.length > 0) {
    try {
      const mdRows = await prisma.$queryRawUnsafe(`
        SELECT DISTINCT batch_id FROM (
          SELECT batch_id FROM production_batch_days WHERE batch_id = ANY($1::text[])
          UNION
          SELECT batch_id FROM production_batch_day_outputs WHERE batch_id = ANY($1::text[])
        ) sub;
      `, batchIdsList);
      for (const r of mdRows || []) multiDayBatchIds.add(r.batch_id);
    } catch (_) {}
  }

  const formattedBatches = [];

  for (const o of dayOutputRows || []) {
    batchesCoveredByDayOutputs.add(o.batch_id);
    const b = batchLookup.get(o.batch_id) || {};
    const planned = Number(o.theoretical_qty || o.actual_yield || 0);
    const actual = Number(o.actual_yield || 0);
    const yieldPct = planned > 0 ? ((actual / planned) * 100).toFixed(1) : (actual > 0 ? '100.0' : '0.0');
    const unitCostVal = Number(o.unit_cost || 0);
    const grandTotalVal = round2(o.total_cost !== null && o.total_cost !== undefined ? Number(o.total_cost) : (actual * unitCostVal));
    const latestQc = b.qcTests && b.qcTests.length > 0 ? b.qcTests[b.qcTests.length - 1] : null;
    const itemStatus = o.day_status || b.status || 'Completed';

    formattedBatches.push({
      id: o.batch_id,
      dayOutputId: o.id,
      dayNo: Number(o.day_no || 1),
      batchNo: o.product_batch_no || b.batchNo || b.referenceNo || 'N/A',
      serialNo: o.product_serial_no || null,
      referenceNo: `${o.parent_reference_no || b.referenceNo || 'PROD'} • Day ${o.day_no || 1}`,
      rawReferenceNo: o.parent_reference_no || b.referenceNo || 'PROD',
      productionType: b.productionType || (b.orderId ? 'Order-Based' : 'STANDARD'),
      orderId: b.order?.id || null,
      orderDocNo: b.order?.docNo || b.order?.referenceNo || null,
      shift: b.shift || 'Morning',
      machineLine: b.machineLine || 'Main Processing Line',
      baseName: o.base_name || product.specifications?.baseName || product.category?.name || 'Base Mix',
      templateName: o.template_name || product.specifications?.templateName || 'Standard Formula',
      targetProduct: product.name,
      targetProductCode: product.code,
      plannedQuantity: planned,
      actualOutput: actual,
      remainingQty: Number(o.lot_remaining_qty ?? actual),
      unit: o.uom || product.unit?.abbreviation || 'pcs',
      yieldPercent: yieldPct,
      unitCost: unitCostVal,
      grandTotal: grandTotalVal,
      totalCost: grandTotalVal,
      baseRmCost: Number(o.base_rm_cost || 0),
      productRmCost: Number(o.product_rm_cost || 0),
      allocatedLabourCost: Number(o.allocated_labour_cost || 0),
      allocatedEbCost: Number(o.allocated_eb_cost || 0),
      status: itemStatus,
      stage: itemStatus === 'COMPLETED' ? 'Completed' : itemStatus,
      startDate: o.production_date || b.startDate || o.created_at,
      completeDate: o.updated_at || o.created_at || b.completeDate || b.completedAt || b.updatedAt,
      qcStatus: latestQc
        ? (latestQc.action === 'approved' ? 'APPROVED' : (latestQc.action === 'rejected' ? 'REJECTED' : 'PENDING'))
        : (o.qc_status || b.qcStatus || 'EXEMPT'),
      qcResult: latestQc?.result || 'N/A',
      qcTester: latestQc?.tester?.name || 'Lab Staff',
      supervisorName: b.completedBy || b.creator?.name || 'Supervisor',
      createdAt: o.created_at || b.createdAt
    });
  }

  // Legacy single-product batches (exclude multi-day base-mix batches where pb.product_id is only a placeholder)
  const legacyBatches = batches.filter(b => !batchesCoveredByDayOutputs.has(b.id) && !multiDayBatchIds.has(b.id));
  for (const b of legacyBatches) {
    let planned = Number(b.quantity || b.plannedQuantity || 0);
    let actual = Number(b.actualOutput !== null && b.actualOutput !== undefined ? b.actualOutput : (b.quantity || 0));
    const productMovementsForBatch = rawMovements.filter(m => m.batchId === b.id && m.direction === 1);
    if (productMovementsForBatch.length > 0) {
      const movSum = productMovementsForBatch.reduce((sum, m) => sum + Number(m.quantity || 0), 0);
      if (movSum > 0) actual = movSum;
    }
    const yieldPct = planned > 0 ? ((actual / planned) * 100).toFixed(1) : (actual > 0 ? '100.0' : '0.0');
    const latestQc = b.qcTests && b.qcTests.length > 0 ? b.qcTests[b.qcTests.length - 1] : null;
    const unitCostVal = Number(b.costPerUnit || b.unitCost || (planned > 0 ? Number(b.totalCost || b.grandTotal || 0) / planned : 0));
    const grandTotalVal = Number(b.grandTotal || b.totalCost || (actual * unitCostVal));

    formattedBatches.push({
      id: b.id,
      batchNo: b.batchNo || b.referenceNo || 'N/A',
      referenceNo: b.referenceNo || 'MP-000001',
      rawReferenceNo: b.referenceNo || 'MP-000001',
      productionType: b.productionType || (b.orderId ? 'Order-Based' : 'STANDARD'),
      orderId: b.order?.id || null,
      orderDocNo: b.order?.docNo || b.order?.referenceNo || null,
      shift: b.shift || 'Morning',
      machineLine: b.machineLine || 'Main Processing Line',
      baseName: b.baseName || product.specifications?.baseName || product.category?.name || 'Base Mix',
      templateName: product.specifications?.templateName || 'Standard Formula',
      targetProduct: product.name,
      targetProductCode: product.code,
      plannedQuantity: planned,
      actualOutput: actual,
      unit: product.unit?.abbreviation || 'pcs',
      yieldPercent: yieldPct,
      unitCost: unitCostVal,
      grandTotal: grandTotalVal,
      totalCost: grandTotalVal,
      status: b.status || 'Completed',
      stage: b.currentStage?.name || b.stage || 'Completed',
      startDate: b.startDate || b.createdAt,
      completeDate: b.completeDate || b.completedAt || b.updatedAt,
      qcStatus: latestQc ? (latestQc.action === 'approved' ? 'APPROVED' : (latestQc.action === 'rejected' ? 'REJECTED' : 'PENDING')) : (b.qcStatus || 'EXEMPT'),
      qcResult: latestQc?.result || 'N/A',
      qcTester: latestQc?.tester?.name || 'Lab Staff',
      supervisorName: b.completedBy || b.creator?.name || 'Supervisor',
      createdAt: b.createdAt
    });
  }

  // 4. Customer Orders (explicit order select avoids missing-column errors across DB versions)
  const orderItems = await prisma.customerOrderItem.findMany({
    where: { productId: product.id },
    include: {
      order: {
        select: {
          id: true,
          docNo: true,
          referenceNo: true,
          customerName: true,
          createdAt: true,
          deliveryDate: true,
          status: true,
          type: true,
          customer: { select: { id: true, name: true, phone: true, email: true } }
        }
      }
    },
    orderBy: { order: { deliveryDate: 'desc' } }
  });

  const formattedOrders = orderItems.map(item => ({
    id: item.id,
    orderId: item.order?.id,
    referenceNo: item.order?.docNo || item.order?.referenceNo || 'N/A',
    docNo: item.order?.docNo || item.order?.referenceNo || 'N/A',
    customerName: item.order?.customer?.name || item.order?.customerName || 'Walk-in Customer',
    customerContact: item.order?.customer?.phone || item.order?.customer?.email || 'N/A',
    orderDate: item.order?.createdAt,
    deliveryDate: item.deliveryDate || item.order?.deliveryDate,
    orderedQty: Number(item.quantity || 0),
    unitPrice: Number(item.unitPrice || 0),
    hsnCode: item.hsnCode || product.hsnCode || product.specifications?.hsnCode || '21050000',
    gstRate: Number(item.gstRate !== undefined ? item.gstRate : (product.specifications?.gstPercent || 5)),
    discountPercent: Number(item.discountPercent || 0),
    subtotal: Number(item.subtotal || (Number(item.quantity || 0) * Number(item.unitPrice || 0))),
    profit: Number(item.profit || 0),
    unit: product.unit?.abbreviation || 'pcs',
    status: item.order?.status || 'Completed',
    orderType: item.order?.type || 'Sales Order',
    sourceStock: '✓ Direct Warehouse Stock'
  }));

  // 5. Wastage
  const wastages = await prisma.productWastage.findMany({
    where: { productId: product.id },
    include: { creator: { select: { name: true, role: true } } },
    orderBy: { date: 'desc' }
  });

  const formattedWastages = wastages.map(w => ({
    id: w.id,
    referenceNo: w.referenceNo || 'N/A',
    date: w.date,
    quantity: Number(w.quantity || 0),
    unit: product.unit?.abbreviation || 'pcs',
    lossAmount: Number(w.quantity || 0) * Number(product.salePrice || 0),
    note: w.note || 'No notes provided',
    createdBy: w.creator?.name || 'Supervisor'
  }));

  // 6. Sales Returns
  const returnItems = await prisma.salesReturnItem.findMany({
    where: { productId: product.id },
    include: {
      return: {
        include: {
          order: {
            select: {
              id: true,
              docNo: true,
              referenceNo: true,
              customer: { select: { id: true, name: true } }
            }
          }
        }
      }
    },
    orderBy: { return: { createdAt: 'desc' } }
  });

  const formattedReturns = returnItems.map(ri => ({
    id: ri.id,
    returnId: ri.return?.id,
    referenceNo: ri.return?.returnNo || 'N/A',
    orderDocNo: ri.return?.order?.docNo || ri.return?.order?.referenceNo || 'N/A',
    returnDate: ri.return?.createdAt,
    customerName: ri.return?.order?.customer?.name || ri.return?.customerName || 'Customer Return',
    quantity: Number(ri.quantity || 0),
    condition: ri.condition || 'Restocked',
    unitPrice: Number(ri.unitPrice || product.salePrice || 0),
    refundAmount: Number(ri.refundAmount || 0),
    unit: product.unit?.abbreviation || 'pcs',
    reason: ri.return?.reason || 'Customer Return',
    status: ri.return?.status || 'Completed',
    action: 'RESTOCK'
  }));

  // 7. Respective Item RM Consumption (Static BOM + Respective Item Actual RMs)
  const formattedBOM = (product.bom || []).map(b => ({
    id: b.id,
    rmId: b.rmId,
    rmName: b.rawMaterial?.name || 'Raw Material',
    rmCode: b.rawMaterial?.code || 'RM',
    rmUnit: b.rawMaterial?.unitId || b.rawMaterial?.uoms?.[0]?.uom?.abbreviation || 'kg',
    currentStock: Number(b.rawMaterial?.currentStock || 0),
    consumptionPerUnit: Number(b.consumptionPerUnit || 0),
    unitPrice: Number(b.unitPrice || 0),
    totalCost: Number(b.totalCost || 0)
  }));

  const { actualRawMaterialsMap, batchWiseRMUsages } = await buildRespectiveProductRMs(
    prisma,
    product,
    dayOutputRows,
    batches,
    legacyBatches
  );

  const totalBatchInflowQty = formattedBatches.reduce((sum, b) => sum + Number(b.actualOutput || 0), 0);
  const aggregatedActualRM = Array.from(actualRawMaterialsMap.values()).map(item => ({
    ...item,
    consumptionPerUnit: totalBatchInflowQty > 0 ? Number((item.totalConsumedQty / totalBatchInflowQty).toFixed(4)) : item.totalConsumedQty,
    avgCost: item.totalConsumedQty > 0 ? Number((item.totalCost / item.totalConsumedQty).toFixed(2)) : item.unitPrice
  }));
  const effectiveBOM = formattedBOM.length > 0 ? formattedBOM : aggregatedActualRM;

  // 8. Unified Chronological Timeline
  const timelineEvents = [];
  chronologicalMovements.forEach(m => {
    const isAdd = m.direction === 1;
    const isProd = m.type === 'production_in';
    const isSales = m.type === 'order_allocation';
    timelineEvents.push({
      id: `mov-${m.id}`,
      type: isProd ? 'PRODUCTION_INFLOW' : (isSales ? 'SALES_ALLOCATION' : 'STOCK_MOVEMENT'),
      title: isProd
        ? `Finished Product Produced: +${m.quantity} ${product.unit?.abbreviation || 'pcs'}`
        : (isSales
            ? `Stock Allocated to Order: -${m.quantity} ${product.unit?.abbreviation || 'pcs'}`
            : `Stock Movement: ${isAdd ? '+' : '-'}${m.quantity} ${product.unit?.abbreviation || 'pcs'}`),
      subtitle: m.note || `Ref: ${m.referenceNo}`,
      timestamp: m.createdAt,
      status: m.type.replace(/_/g, ' ').toUpperCase(),
      badgeColor: isAdd ? 'emerald' : 'rose',
      user: m.actorName,
      metadata: {
        batchId: m.batchId,
        orderId: m.orderId,
        referenceNo: m.referenceNo,
        quantity: m.quantity,
        direction: m.direction,
        balanceAfter: m.balanceAfter
      }
    });
  });

  formattedWastages.forEach(w => {
    timelineEvents.push({
      id: `waste-${w.id}`,
      type: 'PRODUCT_WASTAGE',
      title: `Product Wastage Discarded: -${w.quantity} ${w.unit}`,
      subtitle: `Ref: ${w.referenceNo} • Loss: ₹${w.lossAmount.toLocaleString('en-IN')}`,
      timestamp: w.date,
      status: 'WASTED',
      badgeColor: 'rose',
      user: w.createdBy,
      metadata: { referenceNo: w.referenceNo, quantity: w.quantity, lossAmount: w.lossAmount, note: w.note }
    });
  });

  formattedReturns.forEach(r => {
    timelineEvents.push({
      id: `return-${r.id}`,
      type: 'SALES_RETURN',
      title: `Customer Return Received: +${r.quantity} ${r.unit}`,
      subtitle: `Customer: ${r.customerName} • Ref: ${r.referenceNo}`,
      timestamp: r.returnDate,
      status: r.status,
      badgeColor: 'teal',
      user: 'Sales Desk',
      metadata: { returnId: r.returnId, referenceNo: r.referenceNo, quantity: r.quantity, reason: r.reason }
    });
  });

  timelineEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  // 9. Aggregate Metrics
  const stockLevel = product.stockLevels?.[0] || null;
  const minLevel = stockLevel?.minLevel !== undefined ? Number(stockLevel.minLevel) : Number(product.alertLevel || 0) * 0.5;
  const maxLevel = stockLevel?.maxLevel !== undefined ? Number(stockLevel.maxLevel) : 0;
  const reorderPoint = stockLevel?.reorderPoint !== undefined ? Number(stockLevel.reorderPoint) : Number(product.alertLevel || 0);

  const totalProducedIn = chronologicalMovements.filter(m => m.direction === 1).reduce((sum, m) => sum + m.quantity, 0);
  const totalAllocatedOut = chronologicalMovements.filter(m => m.direction === -1).reduce((sum, m) => sum + m.quantity, 0);
  const totalWasted = formattedWastages.reduce((sum, w) => sum + w.quantity, 0);
  const totalWastedLoss = formattedWastages.reduce((sum, w) => sum + w.lossAmount, 0);

  let stockHealth = 'OPTIMAL';
  if (currentBalance <= minLevel && minLevel > 0) {
    stockHealth = 'CRITICAL';
  } else if (currentBalance <= reorderPoint && reorderPoint > 0) {
    stockHealth = 'LOW';
  }

  // 10. Items of same category using live lot/current stock (sorted by stock desc)
  let categoryProducts = [];
  if (product.categoryId) {
    const sameCategoryItems = await prisma.finishedProduct.findMany({
      where: { categoryId: product.categoryId, id: { not: product.id }, deletedAt: null },
      include: { unit: true, subcategory: true },
      orderBy: { name: 'asc' }
    });
    const catIds = sameCategoryItems.map(p => p.id);
    const { lotStockMap: catLotMap } = await getSellableLotStockMaps(prisma, catIds);

    categoryProducts = sameCategoryItems
      .map(p => {
        const lStock = Number(catLotMap[p.id] || 0);
        const live = lStock > 0 ? lStock : Number(p.currentStock ?? p.openingStock ?? 0);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          subcategory: p.subcategory?.name || p.specifications?.category || '-',
          currentStock: live,
          salePrice: Number(p.salePrice || 0),
          unit: p.unit?.abbreviation || 'pcs'
        };
      })
      .sort((a, b) => (b.currentStock - a.currentStock) || a.name.localeCompare(b.name))
      .slice(0, 20);
  }

  // 11. Unit Costing Summary (prefer actual produced unit cost over raw BOM sum)
  const totalProducedCost = formattedBatches.reduce((sum, b) => sum + Number(b.totalCost || 0), 0);
  const weightedBatchUnitCost = totalBatchInflowQty > 0
    ? round2(totalProducedCost / totalBatchInflowQty)
    : Number(formattedBatches[0]?.unitCost || 0);
  const totalStaticBomPerUnit = formattedBOM.reduce((sum, b) => sum + Number(b.totalCost || 0), 0);
  const avgCostPrice = weightedBatchUnitCost > 0
    ? weightedBatchUnitCost
    : (totalStaticBomPerUnit > 0 ? round2(totalStaticBomPerUnit) : round2(Number(product.salePrice || 0) * 0.7));
  const closingValue = round2(currentBalance * avgCostPrice);

  return {
    product: {
      id: product.id,
      code: product.code,
      name: product.name,
      category: product.category?.name || product.specifications?.group || 'N/A',
      subcategory: product.subcategory?.name || product.specifications?.category || '-',
      hsnCode: product.hsnCode || product.specifications?.hsnCode || '21050000',
      unit: product.unit?.abbreviation || product.unit?.name || 'pcs',
      salePrice: Number(product.salePrice || 0),
      gstPercent: Number(product.specifications?.gstPercent || 5),
      openingStock: Number(product.openingStock || 0),
      currentStock: currentBalance,
      minLevel,
      maxLevel,
      reorderPoint,
      stockHealth,
      totalValue: round2(currentBalance * Number(product.salePrice || 0)),
      imageUrl: product.imageUrl,
      createdAt: product.createdAt
    },
    metrics: {
      currentStock: currentBalance,
      totalGoodsValue: round2(currentBalance * Number(product.salePrice || 0)),
      totalProducedIn,
      totalAllocatedOut,
      totalWasted,
      totalWastedLoss,
      completedBatchesCount: formattedBatches.filter(b => String(b.status).toUpperCase() === 'COMPLETED').length,
      pendingBatchesCount: formattedBatches.filter(b => String(b.status).toUpperCase() !== 'COMPLETED').length,
      totalOrdersCount: formattedOrders.length
    },
    costingSummary: {
      avgCostPrice,
      standardCost: weightedBatchUnitCost || totalStaticBomPerUnit || round2(Number(product.salePrice || 0) * 0.7),
      closingValue,
      salePrice: Number(product.salePrice || 0),
      lastProduction: formattedBatches[0] || null,
      lastSale: formattedOrders[0] || null
    },
    categoryProducts,
    ledger: ledgerMovements,
    batches: formattedBatches,
    orders: formattedOrders,
    bom: effectiveBOM,
    actualRawMaterials: aggregatedActualRM,
    batchWiseRM: batchWiseRMUsages,
    wastages: formattedWastages,
    returns: formattedReturns,
    timeline: timelineEvents
  };
}

module.exports = {
  getSellableLotStockMaps,
  resolveProductStockSummary,
  resolveLowStockProducts,
  resolveProductStockMovements,
  resolveProductStockHistory,
  buildRespectiveProductRMs
};
