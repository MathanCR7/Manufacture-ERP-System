const round2 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
const round4 = (v) => Math.round((Number(v || 0) + Number.EPSILON) * 10000) / 10000;

/**
 * Checks whether a CustomerOrder represents a finalized/billed Invoice or POS sale.
 * Only Invoices and POS bills count as completed OUT deductions on finished goods stock.
 */
function isInvoiceOrPosOrder(order) {
  if (!order || order.deletedAt) return false;
  const type = String(order.type || '').trim().toUpperCase();
  const status = String(order.status || '').trim().toUpperCase();
  if (status === 'CANCELLED' || status === 'DRAFT') return false;
  return ['INVOICE', 'TAX INVOICE', 'TAX_INVOICE', 'POS'].includes(type);
}

/**
 * Checks whether a CustomerOrder is a Free Sample Order (deducts stock like an Invoice, zero amount/GST).
 */
function isSampleOrder(order) {
  if (!order || order.deletedAt) return false;
  const type = String(order.type || '').trim().toUpperCase();
  const mode = String(order.orderMode || '').trim().toUpperCase();
  const status = String(order.status || '').trim().toUpperCase();
  if (status === 'CANCELLED' || status === 'DRAFT') return false;
  return type === 'SAMPLE ORDER' || type === 'SAMPLE_ORDER' || type === 'SAMPLE' || mode === 'SAMPLE' || Boolean(order.isSample);
}

/**
 * Checks whether a CustomerOrder physically deducts finished product stock (Invoices, POS, and Sample Orders).
 */
function isStockOutOrder(order) {
  return isInvoiceOrPosOrder(order) || isSampleOrder(order);
}

/**
 * Classifies an un-invoiced CustomerOrder as Yellow Waiting List ('QUOTATION' | 'SALES_ORDER')
 * or null if cancelled, converted, or already invoiced.
 */
function classifyWaitingOrder(order, childrenBySourceId = null) {
  if (!order || order.deletedAt) return null;
  const type = String(order.type || '').trim();
  const status = String(order.status || '').trim().toUpperCase();
  if (['CANCELLED', 'DRAFT', 'CONVERTED', 'INVOICED'].includes(status)) return null;

  const children = [
    ...(Array.isArray(order.childOrders) ? order.childOrders : []),
    ...(childrenBySourceId && childrenBySourceId.has(order.id) ? childrenBySourceId.get(order.id) : [])
  ].filter(c => c && !c.deletedAt);

  if (type === 'Quotation') {
    const hasDownstreamOrder = children.some(c =>
      ['Sales Order', 'Invoice', 'Tax Invoice', 'POS'].includes(String(c.type || '').trim())
    );
    return hasDownstreamOrder ? null : 'QUOTATION';
  }

  if (type === 'Sales Order') {
    const hasInvoiceChild = children.some(c =>
      ['Invoice', 'Tax Invoice', 'POS'].includes(String(c.type || '').trim())
    );
    return hasInvoiceChild ? null : 'SALES_ORDER';
  }

  return null;
}

/**
 * Computes period bounds matching RM-IN-OUT timeframe options.
 */
function resolvePeriodBounds(queryParams = {}) {
  const { period = 'all', startDate, endDate } = queryParams;
  const now = new Date();
  let rangeStart = null;
  let rangeEnd = null;
  let periodLabel = 'All Time';
  let periodDateRange = 'All Time';

  const fmtDate = (d) => {
    if (!d) return '';
    return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  if (period === 'today') {
    rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    rangeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    periodLabel = 'Today';
    periodDateRange = `${fmtDate(rangeStart)} (00:00 - 23:59)`;
  } else if (period === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    rangeStart = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
    rangeEnd = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
    periodLabel = 'Yesterday';
    periodDateRange = `${fmtDate(rangeStart)} (00:00 - 23:59)`;
  } else if (period === 'this_week') {
    const dayOfWeek = (now.getDay() + 6) % 7;
    const monday = new Date(now);
    monday.setDate(monday.getDate() - dayOfWeek);
    monday.setHours(0, 0, 0, 0);
    rangeStart = monday;
    rangeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    periodLabel = 'This Week';
    periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
  } else if (period === 'last_week') {
    const dayOfWeek = (now.getDay() + 6) % 7;
    const lastMonday = new Date(now);
    lastMonday.setDate(lastMonday.getDate() - dayOfWeek - 7);
    lastMonday.setHours(0, 0, 0, 0);
    const lastSunday = new Date(lastMonday);
    lastSunday.setDate(lastSunday.getDate() + 6);
    lastSunday.setHours(23, 59, 59, 999);
    rangeStart = lastMonday;
    rangeEnd = lastSunday;
    periodLabel = 'Last Week';
    periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
  } else if (period === 'this_month') {
    rangeStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    rangeEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    periodLabel = 'This Month';
    periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
  } else if (period === 'last_month') {
    rangeStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    rangeEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    periodLabel = 'Last Month';
    periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
  } else if (period === 'this_year') {
    rangeStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
    rangeEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
    periodLabel = 'This Year';
    periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
  } else if (period === 'custom' || startDate || endDate) {
    if (startDate) {
      const parts = String(startDate).split('-');
      rangeStart = parts.length === 3
        ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 0, 0, 0, 0)
        : new Date(startDate);
    }
    if (endDate) {
      const parts = String(endDate).split('-');
      rangeEnd = parts.length === 3
        ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 23, 59, 59, 999)
        : new Date(endDate);
    }
    periodLabel = 'Custom Range';
    periodDateRange = `${fmtDate(rangeStart) || 'Start'} to ${fmtDate(rangeEnd) || 'End'}`;
  } else {
    periodLabel = 'All Time';
    periodDateRange = `Lifetime stock up to ${fmtDate(now)}`;
  }

  const inRange = (d) => {
    if (!rangeStart && !rangeEnd) return true;
    if (!d) return false;
    const t = new Date(d).getTime();
    if (Number.isNaN(t)) return false;
    if (rangeStart && t < rangeStart.getTime()) return false;
    if (rangeEnd && t > rangeEnd.getTime()) return false;
    return true;
  };

  return { period, periodLabel, periodDateRange, rangeStart, rangeEnd, inRange, now };
}

/**
 * Resolves live sellable lot stock map and batch-product coverage set
 * from `finished_product_stock_lots` (excluding soft-deleted batches).
 */
async function getSellableLotStockMaps(prisma, productIds = null) {
  const lotStockMap = {};
  const lotCoveredBatchProduct = new Set();
  const lotCoveredBatchIds = new Set();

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
      if (lr.batch_id) {
        lotCoveredBatchProduct.add(`${lr.batch_id}::${lr.product_id}`);
        lotCoveredBatchIds.add(lr.batch_id);
      }
    }
  } catch (_) {
    // Graceful fallback if finished_product_stock_lots is absent in minimal test DBs
  }

  return { lotStockMap, lotCoveredBatchProduct, lotCoveredBatchIds };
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

  const { lotStockMap, lotCoveredBatchProduct, lotCoveredBatchIds } = await getSellableLotStockMaps(prisma);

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
    if (legacyBatches && legacyBatches.length > 0) {
      // Multi-day or lot-managed batches track per-product stock in finished_product_stock_lots,
      // not on the parent production_batches header product_id.
      const legacyIds = legacyBatches.map(b => b.id);
      try {
        const coveredRows = await prisma.$queryRawUnsafe(`
          SELECT DISTINCT batch_id FROM (
            SELECT batch_id FROM finished_product_stock_lots WHERE batch_id = ANY($1::text[])
            UNION
            SELECT batch_id FROM production_batch_days WHERE batch_id = ANY($1::text[])
            UNION
            SELECT batch_id FROM production_batch_day_outputs WHERE batch_id = ANY($1::text[])
          ) sub WHERE batch_id IS NOT NULL;
        `, legacyIds);
        for (const cr of coveredRows || []) {
          if (cr.batch_id) lotCoveredBatchIds.add(cr.batch_id);
        }
      } catch (_) {}
    }
    for (const b of legacyBatches || []) {
      if (lotCoveredBatchProduct.has(`${b.id}::${b.productId}`) || lotCoveredBatchIds.has(b.id)) continue;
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
    const stockDeviation = rawCurrentStock !== null && !isNaN(rawCurrentStock)
      ? round4(rawCurrentStock - currentStock)
      : 0;
    const stockDeviationValue = round2(stockDeviation * salePrice);
    const hasStockDeviation = Math.abs(stockDeviation) > 0.001;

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
      stockDeviation,
      stockDeviationValue,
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

  const combinedRawMovements = rawMovements
    .filter(m => {
      // Only real production batches contribute production_in; ignore unlinked test/orphan rows
      if (m.type === 'production_in' && !m.batchId) {
        return false;
      }
      // Only treat order allocations tied to actual Invoices / POS / Sample Orders (or manual orphan allocations) as OUT stock movements
      if (m.direction === -1 && m.type === 'order_allocation' && m.order && !isStockOutOrder(m.order)) {
        return false;
      }
      return true;
    })
    .map(m => {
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
      referenceNo: ex?.product_batch_no || m.batch?.referenceNo || m.batch?.batchNo || m.order?.docNo || m.order?.referenceNo || 'MANUAL',
      batchId: m.batchId,
      orderId: m.orderId,
      batchNo: ex?.product_batch_no || m.batch?.batchNo || m.batch?.referenceNo || null,
      serialNo: ex?.product_serial_no || null,
      orderNo: m.order?.docNo || m.order?.referenceNo || null,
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

  // 4. Customer Orders (split strictly: Invoices = Red OUT Dispatches, Quotations/Sales Orders = Yellow Waiting List)
  const orderItems = await prisma.customerOrderItem.findMany({
    where: {
      productId: product.id,
      order: { deletedAt: null }
    },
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
          deletedAt: true,
          sourceOrderId: true,
          customer: { select: { id: true, name: true, phone: true, email: true } },
          childOrders: {
            where: { deletedAt: null },
            select: { id: true, docNo: true, type: true, status: true, deletedAt: true }
          }
        }
      }
    },
    orderBy: { order: { deliveryDate: 'desc' } }
  });

  const formattedOrders = [];
  const formattedWaitingOrders = [];

  for (const item of orderItems || []) {
    const ord = item.order;
    if (!ord || ord.deletedAt) continue;

    const unitAbbr = product.unit?.abbreviation || 'pcs';
    const qty = Number(item.quantity || 0);
    const invoicedQty = Number(item.invoicedQty || 0);
    const rate = Number(item.unitPrice || 0);
    const gstRate = Number(item.gstRate !== undefined ? item.gstRate : (product.specifications?.gstPercent || 5));

    const baseRow = {
      id: item.id,
      orderId: ord.id,
      referenceNo: ord.docNo || ord.referenceNo || 'N/A',
      docNo: ord.docNo || ord.referenceNo || 'N/A',
      customerName: ord.customer?.name || ord.customerName || 'Walk-in Customer',
      customerContact: ord.customer?.phone || ord.customer?.email || 'N/A',
      orderDate: ord.createdAt,
      deliveryDate: item.deliveryDate || ord.deliveryDate,
      orderedQty: qty,
      invoicedQty,
      reservedQty: Number(item.reservedQty || 0),
      shortfallQty: Number(item.shortfallQty || 0),
      unitPrice: rate,
      hsnCode: item.hsnCode || product.hsnCode || product.specifications?.hsnCode || '21050000',
      gstRate,
      discountPercent: Number(item.discountPercent || 0),
      subtotal: Number(item.subtotal || (qty * rate)),
      profit: Number(item.profit || 0),
      unit: unitAbbr,
      status: ord.status || 'Completed',
      orderType: ord.type || 'Sales Order',
      sourceStock: '✓ Direct Warehouse Stock'
    };

    if (isStockOutOrder(ord)) {
      const sampleFlag = isSampleOrder(ord);
      formattedOrders.push({
        ...baseRow,
        unitPrice: sampleFlag ? 0 : baseRow.unitPrice,
        subtotal: sampleFlag ? 0 : baseRow.subtotal,
        flow: 'OUT',
        stageLabel: sampleFlag ? 'Sample Order (Free Issue)' : (ord.type === 'POS' ? 'POS Invoice' : 'Tax Invoice')
      });
    } else {
      const waitStage = classifyWaitingOrder(ord);
      if (waitStage) {
        const waitingQty = waitStage === 'SALES_ORDER' ? Math.max(0, qty - invoicedQty) : qty;
        if (waitingQty > 0) {
          formattedWaitingOrders.push({
            ...baseRow,
            orderedQty: waitingQty,
            subtotal: round2(waitingQty * rate),
            flow: 'WAITING_LIST',
            stageBadge: waitStage === 'QUOTATION' ? 'QT' : 'SO',
            stageLabel: waitStage === 'QUOTATION' ? 'Quotation (Waiting)' : 'Sales Order (Waiting)'
          });
        }
      }
    }
  }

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
      totalOrdersCount: formattedOrders.length,
      totalWaitingQty: round4(formattedWaitingOrders.reduce((s, o) => s + Number(o.orderedQty || 0), 0)),
      waitingOrdersCount: formattedWaitingOrders.length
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
    waitingOrders: formattedWaitingOrders,
    bom: effectiveBOM,
    actualRawMaterials: aggregatedActualRM,
    batchWiseRM: batchWiseRMUsages,
    wastages: formattedWastages,
    returns: formattedReturns,
    timeline: timelineEvents
  };
}

/**
 * Resolves full Finished Product IN-OUT + Yellow Waiting List Ledger mirroring /rm/stock/in-out:
 * - IN (Green): Production outputs pushed to sales, positive adjustments, sales returns
 * - OUT (Red): ONLY billed Invoices / POS (never Quotations or un-invoiced Sales Orders) + wastage/outward adjustments
 * - WAITING LIST (Yellow): Open non-converted Quotations & un-invoiced Sales Orders
 */
async function resolveProductInOutStock(prisma, queryParams = {}) {
  const { period = 'all', periodLabel, periodDateRange, inRange } = resolvePeriodBounds(queryParams);
  const isPeriodFiltered = Boolean(period && period !== 'all');

  const [
    baseProducts,
    extraProductMeta,
    rawMovements,
    dayOutputRows,
    orderItems,
    wastages,
    returnItems,
    stockLots
  ] = await Promise.all([
    resolveProductStockSummary(prisma),
    prisma.finishedProduct?.findMany
      ? prisma.finishedProduct.findMany({
          where: { deletedAt: null },
          select: { id: true, totalCost: true, hsnCode: true, specifications: true }
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.productStockMovement?.findMany
      ? prisma.productStockMovement.findMany({
          include: {
            batch: { select: { id: true, referenceNo: true, batchNo: true, deletedAt: true } },
            order: {
              select: {
                id: true,
                docNo: true,
                referenceNo: true,
                type: true,
                status: true,
                deletedAt: true,
                customerName: true,
                customer: { select: { id: true, name: true } }
              }
            },
            creator: { select: { id: true, name: true, role: true } }
          },
          orderBy: { createdAt: 'desc' }
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.$queryRawUnsafe(`
      SELECT o.id, o.batch_id, o.day_id, o.day_no, o.product_id, o.product_batch_no, o.product_serial_no,
             o.actual_yield::float AS actual_yield, o.theoretical_qty::float AS theoretical_qty,
             o.unit_cost::float AS unit_cost, o.total_cost::float AS total_cost, o.pushed_to_sales,
             o.uom, d.status AS day_status, o.created_at, o.updated_at,
             d.production_date, d.status AS batch_day_status,
             pb.reference_no AS parent_reference_no, pb.production_type, pb.status AS batch_status, pb.deleted_at AS batch_deleted_at
      FROM production_batch_day_outputs o
      LEFT JOIN production_batch_days d ON d.id = o.day_id
      LEFT JOIN production_batches pb ON pb.id = o.batch_id
      WHERE pb.id IS NULL OR pb.deleted_at IS NULL
      ORDER BY o.created_at DESC;
    `).catch(() => []),
    prisma.customerOrderItem?.findMany
      ? prisma.customerOrderItem.findMany({
          where: {
            productId: { not: null },
            order: { deletedAt: null }
          },
          include: {
            order: {
              select: {
                id: true,
                docNo: true,
                referenceNo: true,
                type: true,
                status: true,
                sourceOrderId: true,
                deletedAt: true,
                createdAt: true,
                deliveryDate: true,
                grandTotal: true,
                paymentStatus: true,
                customerName: true,
                customerPhone: true,
                customer: { select: { id: true, name: true, phone: true } },
                childOrders: {
                  where: { deletedAt: null },
                  select: { id: true, docNo: true, type: true, status: true, deletedAt: true }
                }
              }
            }
          },
          orderBy: { order: { createdAt: 'desc' } }
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.productWastage?.findMany
      ? prisma.productWastage.findMany({
          include: { creator: { select: { id: true, name: true } } },
          orderBy: { date: 'desc' }
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.salesReturnItem?.findMany
      ? prisma.salesReturnItem.findMany({
          include: {
            return: {
              include: {
                order: {
                  select: {
                    id: true,
                    docNo: true,
                    referenceNo: true,
                    customerName: true,
                    customer: { select: { id: true, name: true } }
                  }
                }
              }
            }
          },
          orderBy: { return: { createdAt: 'desc' } }
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.$queryRawUnsafe(`
      SELECT l.id, l.product_id, l.batch_id, l.day_output_id, l.product_batch_no, l.product_serial_no,
             l.initial_qty::float AS initial_qty, l.remaining_qty::float AS remaining_qty,
             l.unit_cost::float AS unit_cost, l.created_at,
             pb.reference_no AS batch_ref, pb.deleted_at AS batch_deleted_at
      FROM finished_product_stock_lots l
      LEFT JOIN production_batches pb ON pb.id = l.batch_id
      WHERE l.is_sellable = TRUE AND (pb.id IS NULL OR pb.deleted_at IS NULL)
      ORDER BY l.created_at DESC;
    `).catch(() => [])
  ]);

  // Extra movement columns (product_batch_no / product_serial_no)
  const movExtraMap = new Map();
  try {
    const extraMovRows = await prisma.$queryRawUnsafe(`
      SELECT id, product_batch_no, product_serial_no, day_id
      FROM product_stock_movements;
    `);
    for (const r of extraMovRows || []) movExtraMap.set(r.id, r);
  } catch (_) {}

  const metaMap = new Map((extraProductMeta || []).map(p => [p.id, p]));
  const productMap = new Map();
  const txBuckets = new Map();

  for (const prod of baseProducts || []) {
    const meta = metaMap.get(prod.id);
    const enrichedProd = {
      ...prod,
      costPrice: Number(meta?.totalCost || 0),
      hsnCode: meta?.hsnCode || meta?.specifications?.hsnCode || '21050000'
    };
    productMap.set(prod.id, enrichedProd);
    txBuckets.set(prod.id, {
      periodIn: 0,
      periodOut: 0,
      periodWaiting: 0,
      lifetimeWaiting: 0,
      quotationWaitingQty: 0,
      salesOrderWaitingQty: 0,
      invoiceOutValue: 0,
      waitingValue: 0,
      waitingOrders: [],
      transactions: [],
      lastIn: null,
      lastOut: null,
      lastWaiting: null,
      latestBatchCost: 0,
      endProductionQty: 0,
      lifetimeEndProductionQty: 0,
      endProductionCostValue: 0,
      endProductionSaleValue: 0,
      rawMovementInQty: 0,
      lifetimeRawMovementInQty: 0,
      orphanInQty: 0,
      lotRemainingQty: 0,
      lotCostValue: 0,
      lotInitialQty: 0
    });
  }

  // Build parent -> children map across all seen orders to avoid duplicating QT -> SO chains
  const childrenBySourceId = new Map();
  for (const item of orderItems || []) {
    const ord = item.order;
    if (!ord || ord.deletedAt || !ord.sourceOrderId) continue;
    if (!childrenBySourceId.has(ord.sourceOrderId)) childrenBySourceId.set(ord.sourceOrderId, []);
    const arr = childrenBySourceId.get(ord.sourceOrderId);
    if (!arr.some(c => c.id === ord.id)) {
      arr.push({ id: ord.id, docNo: ord.docNo, type: ord.type, status: ord.status, deletedAt: ord.deletedAt });
    }
  }

  const allTransactions = [];
  const emittedBatchLotQty = new Map();
  const emittedBatchProdQty = new Map();
  const emittedUnlabeledProdQty = new Map();
  const invoicedOrderProductSet = new Set();
  const invoiceDocsSet = new Set();
  const waitingDocsSet = new Set();

  const pushTx = (prodId, tx) => {
    const bucket = txBuckets.get(prodId);
    if (!bucket) return;

    const isPeriod = inRange(tx.date);
    if (tx.flow === 'IN') {
      if (!bucket.lastIn || new Date(tx.date) > new Date(bucket.lastIn.date)) {
        bucket.lastIn = { date: tx.date, ref: tx.docNo || tx.referenceNo, qty: tx.quantity };
      }
      if (isPeriod) {
        bucket.periodIn += Number(tx.quantity || 0);
        bucket.transactions.push(tx);
        allTransactions.push(tx);
      }
    } else if (tx.flow === 'OUT') {
      if (!bucket.lastOut || new Date(tx.date) > new Date(bucket.lastOut.date)) {
        bucket.lastOut = { date: tx.date, ref: tx.docNo || tx.referenceNo, qty: tx.quantity, party: tx.partyName };
      }
      if (isPeriod) {
        bucket.periodOut += Number(tx.quantity || 0);
        if (tx.type === 'SALES_INVOICE' || tx.type === 'POS_INVOICE') {
          bucket.invoiceOutValue += Number(tx.amount || 0);
          if (tx.orderId) invoiceDocsSet.add(tx.orderId);
        }
        bucket.transactions.push(tx);
        allTransactions.push(tx);
      }
    } else if (tx.flow === 'WAITING_LIST') {
      bucket.lifetimeWaiting += Number(tx.quantity || 0);
      if (tx.stageBadge === 'QT') bucket.quotationWaitingQty += Number(tx.quantity || 0);
      else bucket.salesOrderWaitingQty += Number(tx.quantity || 0);
      bucket.waitingOrders.push({
        orderId: tx.orderId,
        docNo: tx.docNo || tx.referenceNo,
        orderType: tx.orderType,
        stageBadge: tx.stageBadge,
        qty: tx.quantity,
        partyName: tx.partyName,
        date: tx.date,
        deliveryDate: tx.deliveryDate,
        orderStatus: tx.orderStatus,
        amount: tx.amount
      });
      if (!bucket.lastWaiting || new Date(tx.date) > new Date(bucket.lastWaiting.date)) {
        bucket.lastWaiting = { date: tx.date, ref: tx.docNo || tx.referenceNo, qty: tx.quantity, stageBadge: tx.stageBadge };
      }
      if (isPeriod) {
        bucket.periodWaiting += Number(tx.quantity || 0);
        bucket.waitingValue += Number(tx.amount || 0);
        if (tx.orderId) waitingDocsSet.add(tx.orderId);
        bucket.transactions.push(tx);
        allTransactions.push(tx);
      }
    }
  };

  // 1. Completed Invoices & POS (RED OUT) + Un-invoiced Quotations & Sales Orders (YELLOW WAITING LIST)
  for (const item of orderItems || []) {
    const ord = item.order;
    const prod = productMap.get(item.productId);
    if (!ord || ord.deletedAt || !prod) continue;

    const docNo = ord.docNo || ord.referenceNo || 'ORDER';
    const qty = Number(item.quantity || 0);
    const invoicedQty = Number(item.invoicedQty || 0);
    const rate = Number(item.unitPrice || prod.salePrice || 0);
    const partyName = ord.customer?.name || ord.customerName || 'Walk-in Client';
    const batchNo = item.batchNo || item.batchAllocationsData?.[0]?.batchNo || '—';

    if (isStockOutOrder(ord)) {
      if (qty <= 0) continue;
      invoicedOrderProductSet.add(`${ord.id}::${prod.id}`);
      const isSample = isSampleOrder(ord);
      const isPos = !isSample && String(ord.type || '').trim().toUpperCase() === 'POS';
      pushTx(prod.id, {
        id: `inv-${item.id}`,
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        category: prod.category,
        subcategory: prod.subcategory,
        uom: prod.unit,
        date: ord.createdAt,
        flow: 'OUT',
        type: isSample ? 'SAMPLE_ORDER_OUT' : (isPos ? 'POS_INVOICE' : 'SALES_INVOICE'),
        typeLabel: isSample ? 'Sample Order (Free Issue)' : (isPos ? 'POS Invoice Outward' : 'Tax Invoice Outward'),
        stageBadge: isSample ? 'SMP' : (isPos ? 'POS' : 'INV'),
        quantity: round4(qty),
        rate: isSample ? 0 : round2(rate),
        amount: isSample ? 0 : round2(item.subtotal || (qty * rate)),
        referenceNo: docNo,
        docNo,
        orderId: ord.id,
        orderType: ord.type,
        orderStatus: ord.status,
        batchNo,
        partyName,
        user: isSample ? 'Sample Dispatch' : 'Sales Billing',
        notes: `${isSample ? 'Sample Order (Free)' : (isPos ? 'POS Bill' : 'Tax Invoice')} #${docNo} • ${partyName}`
      });
    } else {
      const waitStage = classifyWaitingOrder(ord, childrenBySourceId);
      if (!waitStage) continue;
      const waitingQty = waitStage === 'SALES_ORDER' ? Math.max(0, qty - invoicedQty) : qty;
      if (waitingQty <= 0) continue;

      pushTx(prod.id, {
        id: `wait-${item.id}`,
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        category: prod.category,
        subcategory: prod.subcategory,
        uom: prod.unit,
        date: ord.createdAt,
        deliveryDate: item.deliveryDate || ord.deliveryDate,
        flow: 'WAITING_LIST',
        type: waitStage === 'QUOTATION' ? 'WAITING_QUOTATION' : 'WAITING_SALES_ORDER',
        typeLabel: waitStage === 'QUOTATION' ? 'Waiting List (Quotation)' : 'Waiting List (Sales Order)',
        stageBadge: waitStage === 'QUOTATION' ? 'QT' : 'SO',
        quantity: round4(waitingQty),
        rate: round2(rate),
        amount: round2(waitingQty * rate),
        referenceNo: docNo,
        docNo,
        orderId: ord.id,
        orderType: ord.type,
        orderStatus: ord.status,
        reservedQty: Number(item.reservedQty || 0),
        shortfallQty: Number(item.shortfallQty || 0),
        batchNo: 'Pending Invoice',
        partyName,
        user: 'Sales Desk',
        notes: `${ord.type} #${docNo} (${ord.status}) waiting to convert to Invoice • ${partyName}`
      });
    }
  }

  // Index authoritative End-Production day outputs, reversals & sellable stock lot costs BEFORE movement reconciliation
  const dayOutByLotKey = new Map();
  const dayOutByBatchProd = new Map();
  const reversalByLotKey = new Map();
  const reversalByBatchProd = new Map();

  for (const m of rawMovements || []) {
    if (m.batch?.deletedAt) continue;
    const dir = Number(m.direction || 1);
    const qty = Number(m.quantity || 0);
    if (dir === -1 && m.type === 'production_reversal' && m.batchId && m.productId && qty > 0) {
      const bpKey = `${m.productId}::${m.batchId}`;
      reversalByBatchProd.set(bpKey, (reversalByBatchProd.get(bpKey) || 0) + qty);
      const ex = movExtraMap.get(m.id);
      if (ex?.product_batch_no) {
        const lk = `${bpKey}::${ex.product_batch_no}`;
        reversalByLotKey.set(lk, (reversalByLotKey.get(lk) || 0) + qty);
      }
    }
  }

  for (const o of dayOutputRows || []) {
    const prod = productMap.get(o.product_id);
    if (!prod || o.batch_deleted_at) continue;
    const bucket = txBuckets.get(prod.id);
    const yieldQty = Number(o.actual_yield || 0);
    const unitCostVal = Number(o.unit_cost || 0);
    const totalCostVal = o.total_cost !== null && o.total_cost !== undefined
      ? Number(o.total_cost)
      : round2(yieldQty * unitCostVal);

    if (unitCostVal > 0 && bucket && !bucket.latestBatchCost) {
      bucket.latestBatchCost = unitCostVal;
    }

    const isReleasedOutcome = Boolean(o.pushed_to_sales) ||
      ['COMPLETED', 'Completed'].includes(String(o.day_status || o.batch_day_status || '').trim());
    if (!isReleasedOutcome) continue;

    if (bucket) {
      bucket.lifetimeEndProductionQty += yieldQty;
      const outDate = o.production_date || o.created_at;
      if (inRange(outDate)) {
        bucket.endProductionQty += yieldQty;
        bucket.endProductionCostValue += totalCostVal;
        bucket.endProductionSaleValue += yieldQty * Number(prod.salePrice || 0);
      }
    }

    const bpKey = `${prod.id}::${o.batch_id}`;
    dayOutByBatchProd.set(bpKey, (dayOutByBatchProd.get(bpKey) || 0) + yieldQty);
    if (o.product_batch_no) {
      const lotKey = `${bpKey}::${o.product_batch_no}`;
      dayOutByLotKey.set(lotKey, (dayOutByLotKey.get(lotKey) || 0) + yieldQty);
    }
  }

  for (const lot of stockLots || []) {
    const prod = productMap.get(lot.product_id);
    if (!prod || lot.batch_deleted_at) continue;
    const bucket = txBuckets.get(prod.id);
    if (!bucket) continue;
    const rem = Number(lot.remaining_qty || 0);
    const init = Number(lot.initial_qty || 0);
    const cost = Number(lot.unit_cost || 0);
    bucket.lotRemainingQty += rem;
    bucket.lotInitialQty += init;
    bucket.lotCostValue += rem * cost;
    if (cost > 0 && !bucket.latestBatchCost) bucket.latestBatchCost = cost;
  }

  // 2. Physical Stock Movements (Production IN synced to End-Production, Adjustments, Returns — ignoring un-invoiced order_allocation)
  for (const m of rawMovements || []) {
    const prod = productMap.get(m.productId);
    if (!prod) continue;
    if (m.batch?.deletedAt) continue; // Ignore orphaned movements from deleted batches

    const ex = movExtraMap.get(m.id);
    const qty = Number(m.quantity || 0);
    if (qty <= 0) continue;
    const dir = Number(m.direction || 1);
    const batchRef = ex?.product_batch_no || m.batch?.batchNo || m.batch?.referenceNo || null;
    const bucket = txBuckets.get(prod.id);

    if (dir === -1) {
      if (m.type === 'production_reversal') {
        if (bucket) {
          bucket.lifetimeRawMovementInQty = Math.max(0, round4(bucket.lifetimeRawMovementInQty - qty));
          if (inRange(m.createdAt)) {
            bucket.rawMovementInQty = Math.max(0, round4(bucket.rawMovementInQty - qty));
          }
        }
        continue; // Completed-batch edits & swaps net against PRODUCTION_IN rather than appearing as Warehouse Outward sales
      }
      if (m.type === 'order_allocation') {
        if (m.orderId && invoicedOrderProductSet.has(`${m.orderId}::${prod.id}`)) continue; // Already emitted via Invoice / Sample line
        if (m.order && !isStockOutOrder(m.order)) continue; // Exclude Quotation / Sales Order allocations from Red OUT
        if (m.order?.deletedAt) continue;
      }

      const refNo = m.order?.docNo || m.order?.referenceNo || batchRef || 'ADJ-OUT';
      const isAdj = m.type === 'adjustment';
      pushTx(prod.id, {
        id: `mov-${m.id}`,
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        category: prod.category,
        subcategory: prod.subcategory,
        uom: prod.unit,
        date: m.createdAt,
        flow: 'OUT',
        type: isAdj ? 'STOCK_ADJUSTMENT_OUT' : 'STOCK_OUT',
        typeLabel: isAdj ? 'Stock Adjustment (-)' : 'Direct Warehouse Outward',
        stageBadge: isAdj ? 'ADJ' : 'OUT',
        quantity: round4(qty),
        rate: round2(prod.salePrice),
        amount: round2(qty * Number(prod.salePrice || 0)),
        referenceNo: refNo,
        docNo: refNo,
        orderId: m.orderId || null,
        batchNo: batchRef || '—',
        partyName: m.order?.customer?.name || m.order?.customerName || 'Warehouse Deduction',
        user: m.creator?.name || 'Supervisor',
        notes: m.note || 'Stock deduction'
      });
    } else {
      const isProd = m.type === 'production_in';
      const isReturn = m.type === 'order_return';
      if (isProd && bucket) {
        bucket.lifetimeRawMovementInQty += qty;
        if (inRange(m.createdAt)) bucket.rawMovementInQty += qty;
        if (!m.batchId && inRange(m.createdAt)) bucket.orphanInQty += qty;
      }
      // Strictly count actual_yield from valid production batches in IN STK; exclude orphan production_in without batchId
      if (isProd && !m.batchId) continue;

      let effectiveQty = qty;
      let syncNoteSuffix = '';
      if (isProd && m.batchId) {
        const bpKey = `${prod.id}::${m.batchId}`;
        const lotKey = ex?.product_batch_no ? `${bpKey}::${ex.product_batch_no}` : null;
        const authoritativeLimit = lotKey && dayOutByLotKey.has(lotKey)
          ? dayOutByLotKey.get(lotKey)
          : (dayOutByBatchProd.has(bpKey)
              ? dayOutByBatchProd.get(bpKey)
              : ((lotKey && reversalByLotKey.has(lotKey)) || reversalByBatchProd.has(bpKey)
                  ? 0
                  : undefined));

        if (authoritativeLimit !== undefined) {
          const alreadyEmitted = lotKey
            ? (emittedBatchLotQty.get(lotKey) || 0)
            : (emittedBatchProdQty.get(bpKey) || 0);
          const remainingCap = Math.max(0, round4(authoritativeLimit - alreadyEmitted));
          if (remainingCap <= 0.0001) continue;
          effectiveQty = round4(Math.min(qty, remainingCap));
          if (effectiveQty < qty - 0.0001) {
            syncNoteSuffix = ` [Synced from mov ${qty} -> End-Prod ${effectiveQty}]`;
          }
        }

        emittedBatchProdQty.set(bpKey, (emittedBatchProdQty.get(bpKey) || 0) + effectiveQty);
        if (lotKey) {
          emittedBatchLotQty.set(lotKey, (emittedBatchLotQty.get(lotKey) || 0) + effectiveQty);
        } else {
          emittedUnlabeledProdQty.set(bpKey, (emittedUnlabeledProdQty.get(bpKey) || 0) + effectiveQty);
        }
      }

      const refNo = batchRef || m.order?.docNo || m.order?.referenceNo || 'ADJ-IN';
      pushTx(prod.id, {
        id: `mov-${m.id}`,
        productId: prod.id,
        productCode: prod.code,
        productName: prod.name,
        category: prod.category,
        subcategory: prod.subcategory,
        uom: prod.unit,
        date: m.createdAt,
        flow: 'IN',
        type: isProd ? 'PRODUCTION_IN' : isReturn ? 'SALES_RETURN_IN' : 'STOCK_ADJUSTMENT_IN',
        typeLabel: isProd ? 'Production Release (IN)' : isReturn ? 'Sales Return Restock' : 'Stock Adjustment (+)',
        stageBadge: isProd ? 'PROD' : isReturn ? 'RET' : 'ADJ',
        quantity: round4(effectiveQty),
        originalMovementQty: round4(qty),
        rate: round2(prod.costPrice || prod.salePrice),
        amount: round2(effectiveQty * Number(prod.salePrice || 0)),
        referenceNo: refNo,
        docNo: refNo,
        batchId: m.batchId || null,
        batchNo: batchRef || '—',
        serialNo: ex?.product_serial_no || null,
        partyName: isProd ? `Batch ${m.batch?.referenceNo || refNo}` : (m.order?.customer?.name || 'Warehouse Addition'),
        user: m.creator?.name || 'Production Floor',
        notes: `${m.note || 'Inward stock entry'}${syncNoteSuffix}`
      });
    }
  }

  // 3. Synthesize missing or upward-edited End-Production IN from day outputs & uncovered sellable lots
  const coveredBatchLots = new Set();
  for (const o of dayOutputRows || []) {
    const prod = productMap.get(o.product_id);
    if (!prod || o.batch_deleted_at) continue;
    const isReleasedOutcome = Boolean(o.pushed_to_sales) ||
      ['COMPLETED', 'Completed'].includes(String(o.day_status || o.batch_day_status || '').trim());
    if (!isReleasedOutcome || Number(o.actual_yield || 0) <= 0) continue;

    if (o.id) coveredBatchLots.add(o.id);
    const bpKey = `${prod.id}::${o.batch_id}`;
    const lotKey = o.product_batch_no ? `${bpKey}::${o.product_batch_no}` : null;
    const useBatchLevelFallback = !lotKey || (emittedUnlabeledProdQty.get(bpKey) || 0) > 0;
    const targetYield = useBatchLevelFallback
      ? (dayOutByBatchProd.get(bpKey) || Number(o.actual_yield || 0))
      : (dayOutByLotKey.get(lotKey) || Number(o.actual_yield || 0));
    const alreadyEmitted = useBatchLevelFallback
      ? (emittedBatchProdQty.get(bpKey) || 0)
      : (emittedBatchLotQty.get(lotKey) || 0);
    const delta = round4(targetYield - alreadyEmitted);
    if (delta <= 0.001) continue;

    if (lotKey) {
      emittedBatchLotQty.set(lotKey, (emittedBatchLotQty.get(lotKey) || 0) + delta);
    }
    emittedBatchProdQty.set(bpKey, (emittedBatchProdQty.get(bpKey) || 0) + delta);

    const refNo = o.product_batch_no || o.parent_reference_no || 'PROD';
    pushTx(prod.id, {
      id: `dayout-${o.id}`,
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      category: prod.category,
      subcategory: prod.subcategory,
      uom: o.uom || prod.unit,
      date: o.production_date || o.created_at || new Date(),
      flow: 'IN',
      type: 'PRODUCTION_IN',
      typeLabel: alreadyEmitted > 0
        ? `End-Production Sync Day ${o.day_no || 1} (+${delta})`
        : `Production Release Day ${o.day_no || 1}`,
      stageBadge: 'PROD',
      quantity: delta,
      rate: round2(Number(o.unit_cost || prod.salePrice || 0)),
      amount: round2(delta * Number(prod.salePrice || 0)),
      referenceNo: refNo,
      docNo: refNo,
      batchId: o.batch_id,
      batchNo: o.product_batch_no || o.parent_reference_no || '—',
      serialNo: o.product_serial_no || null,
      partyName: `Batch ${o.parent_reference_no || refNo}`,
      user: 'Production Floor',
      notes: alreadyEmitted > 0
        ? `Day ${o.day_no || 1} End-Production yield sync (+${delta} over recorded movement ${alreadyEmitted})`
        : `Day ${o.day_no || 1} output pushed to finished goods stock`
    });
  }

  for (const lot of stockLots || []) {
    const prod = productMap.get(lot.product_id);
    if (!prod || lot.batch_deleted_at) continue;
    if (lot.day_output_id && coveredBatchLots.has(lot.day_output_id)) continue;
    const bpKey = `${prod.id}::${lot.batch_id}`;
    const lotKey = lot.product_batch_no ? `${bpKey}::${lot.product_batch_no}` : null;
    if ((lotKey && (emittedBatchLotQty.get(lotKey) || 0) > 0) || (emittedBatchProdQty.get(bpKey) || 0) > 0) continue;

    const initQty = Number(lot.initial_qty || 0);
    if (initQty <= 0) continue;
    const refNo = lot.product_batch_no || lot.batch_ref || 'LOT';
    pushTx(prod.id, {
      id: `lot-${lot.id}`,
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      category: prod.category,
      subcategory: prod.subcategory,
      uom: prod.unit,
      date: lot.created_at || new Date(),
      flow: 'IN',
      type: 'PRODUCTION_IN',
      typeLabel: 'Production Lot Inward',
      stageBadge: 'PROD',
      quantity: round4(initQty),
      rate: round2(Number(lot.unit_cost || prod.salePrice || 0)),
      amount: round2(initQty * Number(prod.salePrice || 0)),
      referenceNo: refNo,
      docNo: refNo,
      batchId: lot.batch_id,
      batchNo: lot.product_batch_no || lot.batch_ref || '—',
      serialNo: lot.product_serial_no || null,
      partyName: `Batch ${lot.batch_ref || refNo}`,
      user: 'Production Floor',
      notes: `Sellable Finished Product Lot #${refNo}`
    });
  }

  // 4. Physical Product Wastages (Red OUT)
  for (const w of wastages || []) {
    const prod = productMap.get(w.productId);
    if (!prod) continue;
    const qty = Number(w.quantity || 0);
    if (qty <= 0) continue;
    const refNo = w.referenceNo || 'WASTE';
    pushTx(prod.id, {
      id: `waste-${w.id}`,
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      category: prod.category,
      subcategory: prod.subcategory,
      uom: prod.unit,
      date: w.date || w.createdAt,
      flow: 'OUT',
      type: 'PRODUCT_WASTAGE',
      typeLabel: 'Finished Product Wastage',
      stageBadge: 'WASTE',
      quantity: round4(qty),
      rate: round2(prod.salePrice),
      amount: round2(qty * Number(prod.salePrice || 0)),
      referenceNo: refNo,
      docNo: refNo,
      batchNo: 'Wastage',
      partyName: 'Wastage Discarded',
      user: w.creator?.name || 'Supervisor',
      notes: w.note || 'Product wastage recorded'
    });
  }

  // 5. Sales Returns Restock (Green IN) if not already captured by order_return movement
  const existingReturnOrderIds = new Set(
    (rawMovements || []).filter(m => m.type === 'order_return' && m.orderId).map(m => `${m.orderId}::${m.productId}`)
  );
  for (const ri of returnItems || []) {
    const prod = productMap.get(ri.productId);
    if (!prod) continue;
    if (ri.return?.orderId && existingReturnOrderIds.has(`${ri.return.orderId}::${prod.id}`)) continue;
    const qty = Number(ri.quantity || 0);
    if (qty <= 0) continue;
    const refNo = ri.return?.returnNo || 'RETURN';
    pushTx(prod.id, {
      id: `ret-${ri.id}`,
      productId: prod.id,
      productCode: prod.code,
      productName: prod.name,
      category: prod.category,
      subcategory: prod.subcategory,
      uom: prod.unit,
      date: ri.return?.createdAt || new Date(),
      flow: 'IN',
      type: 'SALES_RETURN',
      typeLabel: 'Sales Return Restock',
      stageBadge: 'RET',
      quantity: round4(qty),
      rate: round2(Number(ri.unitPrice || prod.salePrice || 0)),
      amount: round2(qty * Number(ri.unitPrice || prod.salePrice || 0)),
      referenceNo: refNo,
      docNo: refNo,
      batchNo: ri.condition || 'Restocked',
      partyName: ri.return?.order?.customer?.name || ri.return?.order?.customerName || 'Customer Return',
      user: 'Sales Desk',
      notes: ri.return?.reason || 'Sales return restocked'
    });
  }

  allTransactions.sort((a, b) => new Date(b.date) - new Date(a.date));

  let totalCurrentStock = 0;
  let totalDirectDbStock = 0;
  let totalStockDeviationQty = 0;
  let totalStockDeviationValue = 0;
  let deviationProductsCount = 0;
  let totalWaitingQty = 0;
  let totalQuotationWaitingQty = 0;
  let totalSalesOrderWaitingQty = 0;
  let totalAvailableStock = 0;
  let totalShortfallQty = 0;
  let totalPeriodIn = 0;
  let totalPeriodOut = 0;
  let totalValuation = 0;
  let totalDirectDbValue = 0;
  let totalCostValuation = 0;
  let totalInvoiceSalesValue = 0;
  let totalWaitingValue = 0;
  let totalEndProductionQty = 0;
  let totalEndProductionCostValue = 0;
  let totalEndProductionSaleValue = 0;
  let totalRawMovementInQty = 0;
  let totalOrphanInQty = 0;
  let totalMovementDeviationQty = 0;
  let movementDeviationProductsCount = 0;
  let lowStockCount = 0;
  let criticalStockCount = 0;
  let activeMovementCount = 0;
  let waitingProductsCount = 0;

  const products = (baseProducts || []).map(bp => {
    const prod = productMap.get(bp.id);
    const bucket = txBuckets.get(bp.id);
    bucket.transactions.sort((a, b) => new Date(b.date) - new Date(a.date));

    const curStock = round4(prod.currentStock || 0);
    const directDbStock = prod.directStock !== null && prod.directStock !== undefined ? round4(prod.directStock) : curStock;
    const stockDeviation = round4(directDbStock - curStock);
    const hasStockDeviation = Math.abs(stockDeviation) > 0.001;
    const waitingQty = round4(isPeriodFiltered ? bucket.periodWaiting : bucket.lifetimeWaiting);
    const availableStock = round4(Math.max(0, curStock - waitingQty));
    const shortfallQty = round4(Math.max(0, waitingQty - curStock));
    const periodInQty = round4(bucket.periodIn);
    const periodOutQty = round4(bucket.periodOut);
    const unitPrice = round2(prod.salePrice || 0);
    const hasLotCost = bucket.lotRemainingQty > 0 && bucket.lotCostValue > 0;
    const unitCost = hasLotCost
      ? round2(bucket.lotCostValue / bucket.lotRemainingQty)
      : round2(bucket.latestBatchCost || prod.costPrice || 0);
    const valuation = round2(curStock * unitPrice);
    const directDbValue = round2(directDbStock * unitPrice);
    const stockDeviationValue = round2(stockDeviation * unitPrice);
    const costValuation = hasLotCost
      ? round2(bucket.lotCostValue)
      : round2(curStock * unitCost);

    const endProductionQty = round4(bucket.endProductionQty);
    const endProductionCostValue = round2(bucket.endProductionCostValue);
    const endProductionSaleValue = round2(bucket.endProductionSaleValue);
    const rawMovementInQty = round4(bucket.rawMovementInQty);
    const orphanInQty = round4(bucket.orphanInQty);
    const movementDeviation = round4(bucket.lifetimeRawMovementInQty - bucket.lifetimeEndProductionQty);
    const hasMovementDeviation = Math.abs(movementDeviation) > 0.001 || orphanInQty > 0.001;

    const hasMovementInPeriod =
      periodInQty > 0 ||
      periodOutQty > 0 ||
      bucket.periodWaiting > 0 ||
      endProductionQty > 0;

    if (!isPeriodFiltered || hasMovementInPeriod) {
      totalCurrentStock += curStock;
      totalDirectDbStock += directDbStock;
      totalStockDeviationQty += stockDeviation;
      totalStockDeviationValue += stockDeviationValue;
      if (hasStockDeviation) deviationProductsCount++;
      totalWaitingQty += waitingQty;
      totalQuotationWaitingQty += bucket.quotationWaitingQty;
      totalSalesOrderWaitingQty += bucket.salesOrderWaitingQty;
      totalAvailableStock += availableStock;
      totalShortfallQty += shortfallQty;
      totalValuation += valuation;
      totalDirectDbValue += directDbValue;
      totalCostValuation += costValuation;
      if (prod.status === 'Critical') criticalStockCount++;
      else if (prod.status === 'Low') lowStockCount++;
      if (waitingQty > 0) waitingProductsCount++;
    }
    totalPeriodIn += periodInQty;
    totalPeriodOut += periodOutQty;
    totalInvoiceSalesValue += bucket.invoiceOutValue;
    totalWaitingValue += bucket.waitingValue;
    totalEndProductionQty += endProductionQty;
    totalEndProductionCostValue += endProductionCostValue;
    totalEndProductionSaleValue += endProductionSaleValue;
    totalRawMovementInQty += rawMovementInQty;
    totalOrphanInQty += orphanInQty;
    totalMovementDeviationQty += movementDeviation;
    if (hasMovementDeviation) movementDeviationProductsCount++;
    if (hasMovementInPeriod) activeMovementCount++;

    return {
      id: prod.id,
      code: prod.code,
      name: prod.name,
      category: prod.category,
      subcategory: prod.subcategory,
      uom: prod.unit,
      hsnCode: prod.hsnCode,
      createdAt: prod.createdAt,
      currentStock: curStock,
      waitingQty,
      quotationWaitingQty: round4(bucket.quotationWaitingQty),
      salesOrderWaitingQty: round4(bucket.salesOrderWaitingQty),
      availableStock,
      shortfallQty,
      periodInQty,
      periodOutQty,
      periodWaitingQty: round4(bucket.periodWaiting),
      netMovement: round4(periodInQty - periodOutQty),
      salePrice: unitPrice,
      unitValue: unitPrice,
      unitCost,
      valuation,
      totalValue: valuation,
      costValuation,
      directDbValue,
      endProductionQty,
      lifetimeEndProductionQty: round4(bucket.lifetimeEndProductionQty),
      endProductionCostValue,
      endProductionSaleValue,
      rawMovementInQty,
      orphanInQty,
      movementDeviation,
      hasMovementDeviation,
      stockDeviation,
      stockDeviationValue,
      invoiceOutValue: round2(bucket.invoiceOutValue),
      waitingValue: round2(bucket.waitingValue),
      minLevel: prod.minLevel,
      maxLevel: prod.maxLevel,
      reorderPoint: prod.reorderPoint,
      status: prod.status,
      hasStockDeviation,
      batchStock: prod.batchStock,
      directStock: directDbStock,
      waitingOrders: bucket.waitingOrders,
      transactionCount: bucket.transactions.length,
      transactions: bucket.transactions,
      lastIn: bucket.lastIn,
      lastOut: bucket.lastOut,
      lastWaiting: bucket.lastWaiting
    };
  });

  const returnedProducts = isPeriodFiltered
    ? products.filter(p => p.periodInQty > 0 || p.periodOutQty > 0 || p.periodWaitingQty > 0 || p.endProductionQty > 0)
    : products;

  return {
    period,
    periodLabel,
    periodDateRange,
    isPeriodFiltered,
    summary: {
      totalProducts: returnedProducts.length,
      totalCurrentStock: round2(totalCurrentStock),
      totalDirectDbStock: round2(totalDirectDbStock),
      totalStockDeviationQty: round2(totalStockDeviationQty),
      totalStockDeviationValue: round2(totalStockDeviationValue),
      deviationProductsCount,
      totalWaitingQty: round2(totalWaitingQty),
      totalQuotationWaitingQty: round2(totalQuotationWaitingQty),
      totalSalesOrderWaitingQty: round2(totalSalesOrderWaitingQty),
      totalAvailableStock: round2(totalAvailableStock),
      totalShortfallQty: round2(totalShortfallQty),
      totalPeriodIn: round2(totalPeriodIn),
      totalPeriodOut: round2(totalPeriodOut),
      netMovement: round2(totalPeriodIn - totalPeriodOut),
      totalValuation: round2(totalValuation),
      totalDirectDbValue: round2(totalDirectDbValue),
      totalCostValuation: round2(totalCostValuation),
      totalInvoiceSalesValue: round2(totalInvoiceSalesValue),
      totalWaitingValue: round2(totalWaitingValue),
      totalEndProductionQty: round2(totalEndProductionQty),
      totalEndProductionCostValue: round2(totalEndProductionCostValue),
      totalEndProductionSaleValue: round2(totalEndProductionSaleValue),
      totalRawMovementInQty: round2(totalRawMovementInQty),
      totalOrphanInQty: round2(totalOrphanInQty),
      totalMovementDeviationQty: round2(totalMovementDeviationQty),
      movementDeviationProductsCount,
      lowStockCount,
      criticalStockCount,
      activeMovementCount,
      waitingProductsCount,
      invoicedDocsCount: invoiceDocsSet.size,
      waitingDocsCount: waitingDocsSet.size,
      periodLabel,
      periodDateRange,
      isPeriodFiltered
    },
    products: returnedProducts,
    allTransactions
  };
}

module.exports = {
  getSellableLotStockMaps,
  resolveProductStockSummary,
  resolveLowStockProducts,
  resolveProductStockMovements,
  resolveProductStockHistory,
  resolveProductInOutStock,
  buildRespectiveProductRMs,
  isInvoiceOrPosOrder,
  isSampleOrder,
  isStockOutOrder,
  classifyWaitingOrder,
  resolvePeriodBounds
};
