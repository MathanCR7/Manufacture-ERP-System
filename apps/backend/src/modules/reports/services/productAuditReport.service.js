const {
  resolveProductInOutStock,
  resolveLowStockProducts,
  isInvoiceOrPosOrder,
  isSampleOrder,
  classifyWaitingOrder,
} = require('../../production/services/productStockQuery.service');
const { ensureCustomerOrderSourceColumn } = require('../../../database/migrations/ensure_customer_portal_schema');

const toNum = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const roundN = (v, decimals = 2) => {
  const f = 10 ** decimals;
  return Math.round((toNum(v) + Number.EPSILON) * f) / f;
};

const round2 = (v) => roundN(v, 2);
const round4 = (v) => roundN(v, 4);

function toIsoDate(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Matches `/api/products` (`GET /products`) GST resolution rule so report
 * GST amounts align identically with product setup & invoicing.
 */
function resolveProductGstRate(fp) {
  const specPct = fp?.specifications?.gstPercent;
  if (specPct !== undefined && specPct !== null && specPct !== '') {
    return toNum(specPct, 5);
  }
  const igst = toNum(fp?.igst);
  if (igst > 0) return igst;
  const cgstSgst = toNum(fp?.cgst) + toNum(fp?.sgst);
  if (cgstSgst > 0) return cgstSgst;
  return 5;
}

/**
 * Builds the complete read-only Finished Products Audit payload for `/reports/product-stock`,
 * strictly scoped to Finished Products (zero Raw Material stock/ledger rows).
 */
async function buildProductAuditReport(prisma, { fetchedAt = new Date().toISOString() } = {}) {
  await ensureCustomerOrderSourceColumn().catch(() => {});

  const safeQuery = (label, promise, fallback = []) =>
    promise.catch((err) => {
      console.warn(`[productAuditReport] ${label} failed:`, err?.message || err);
      return fallback;
    });

  const [
    inOutRes,
    lowStockRaw,
    categoriesRaw,
    subcategoriesRaw,
    finishedProductsRaw,
    productionBatchesRaw,
    dayOutputsRaw,
    stockLotsRaw,
    customerOrdersRaw,
    adjustmentsRaw,
    wastagesRaw,
    salesReturnsRaw,
    allocationMovementsRaw,
  ] = await Promise.all([
    resolveProductInOutStock(prisma, { period: 'all' }),
    resolveLowStockProducts(prisma),
    prisma.productCategory?.findMany
      ? safeQuery(
          'productCategory',
          prisma.productCategory.findMany({
            include: { subcategories: { select: { id: true } } },
            orderBy: { name: 'asc' },
          })
        )
      : Promise.resolve([]),
    prisma.productSubcategory?.findMany
      ? safeQuery(
          'productSubcategory',
          prisma.productSubcategory.findMany({
            include: {
              category: { select: { id: true, name: true } },
              defaultUom: { select: { abbreviation: true, name: true } },
            },
            orderBy: { name: 'asc' },
          })
        )
      : Promise.resolve([]),
    prisma.finishedProduct?.findMany
      ? safeQuery(
          'finishedProduct',
          prisma.finishedProduct.findMany({
            where: { deletedAt: null },
            select: {
              id: true,
              code: true,
              name: true,
              categoryId: true,
              subcategoryId: true,
              specifications: true,
              cgst: true,
              sgst: true,
              igst: true,
              salePrice: true,
              totalCost: true,
              currentStock: true,
              openingStock: true,
              alertLevel: true,
              category: { select: { id: true, name: true } },
              subcategory: { select: { id: true, name: true } },
              unit: { select: { abbreviation: true, name: true } },
              stockLevels: { select: { minLevel: true, maxLevel: true, reorderPoint: true } },
            },
            orderBy: { code: 'asc' },
          })
        )
      : Promise.resolve([]),
    prisma.productionBatchNew?.findMany
      ? safeQuery(
          'productionBatchNew',
          prisma.productionBatchNew.findMany({
            where: { deletedAt: null },
            orderBy: { startDate: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'dayOutputs',
          prisma.$queryRawUnsafe(`
            SELECT o.id, o.batch_id, o.day_id, o.day_no, o.seq, o.product_id,
                   COALESCE(p.code, '') AS product_code,
                   COALESCE(p.name, o.product_name, '') AS product_name,
                   COALESCE(c.name, 'General') AS category_name,
                   COALESCE(sc.name, '-') AS subcategory_name,
                   o.product_batch_no, o.product_serial_no,
                   o.actual_yield::float AS actual_yield,
                   o.theoretical_qty::float AS theoretical_qty,
                   o.unit_cost::float AS unit_cost,
                   o.total_cost::float AS total_cost,
                   COALESCE(o.uom, u.abbreviation, u.name, 'pcs') AS uom,
                   o.qc_status, o.pushed_to_sales,
                   d.production_date, d.status AS day_status,
                   pb.reference_no AS prod_no, pb.status AS batch_status, pb.deleted_at AS batch_deleted_at
            FROM production_batch_day_outputs o
            LEFT JOIN production_batch_days d ON d.id = o.day_id
            LEFT JOIN production_batches pb ON pb.id = o.batch_id
            LEFT JOIN products p ON p.id = o.product_id
            LEFT JOIN "ProductCategory" c ON c.id = p.category_id
            LEFT JOIN product_subcategories sc ON sc.id = p.subcategory_id
            LEFT JOIN "UOM" u ON u.id = p.unit_id
            WHERE pb.id IS NULL OR pb.deleted_at IS NULL
            ORDER BY d.production_date DESC NULLS LAST, pb.reference_no DESC, o.day_no DESC, o.seq ASC;
          `)
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'stockLots',
          prisma.$queryRawUnsafe(`
            SELECT l.id, l.product_id, l.batch_id, l.day_output_id, l.day_no,
                   COALESCE(p.code, '') AS product_code,
                   COALESCE(p.name, '') AS product_name,
                   COALESCE(c.name, 'General') AS category_name,
                   COALESCE(u.abbreviation, u.name, 'pcs') AS uom,
                   l.product_batch_no, l.product_serial_no, l.reference_no,
                   l.initial_qty::float AS initial_qty,
                   l.remaining_qty::float AS remaining_qty,
                   l.unit_cost::float AS unit_cost,
                   l.mfg_date, l.expiry_date, l.qc_status, l.is_sellable, l.created_at,
                   pb.reference_no AS prod_no, pb.deleted_at AS batch_deleted_at
            FROM finished_product_stock_lots l
            LEFT JOIN products p ON p.id = l.product_id
            LEFT JOIN "ProductCategory" c ON c.id = p.category_id
            LEFT JOIN "UOM" u ON u.id = p.unit_id
            LEFT JOIN production_batches pb ON pb.id = l.batch_id
            WHERE pb.id IS NULL OR pb.deleted_at IS NULL
            ORDER BY l.created_at DESC, l.product_batch_no ASC;
          `)
        )
      : Promise.resolve([]),
    prisma.customerOrder?.findMany
      ? safeQuery(
          'customerOrder',
          prisma.customerOrder.findMany({
            where: { deletedAt: null },
            include: {
              customer: { select: { id: true, name: true, phone: true } },
              sourceOrder: { select: { id: true, docNo: true, referenceNo: true, type: true } },
              childOrders: {
                where: { deletedAt: null },
                select: { id: true, docNo: true, referenceNo: true, type: true, status: true },
              },
              items: {
                where: { productId: { not: null } },
                include: {
                  product: {
                    select: {
                      id: true,
                      code: true,
                      name: true,
                      salePrice: true,
                      specifications: true,
                      cgst: true,
                      sgst: true,
                      igst: true,
                      category: { select: { id: true, name: true } },
                      subcategory: { select: { id: true, name: true } },
                      unit: { select: { abbreviation: true, name: true } },
                    },
                  },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'adjustments',
          prisma.$queryRawUnsafe(`
            SELECT psa.id, psa.product_id AS "productId",
                   p.code AS "productCode", p.name AS "productName",
                   c.name AS "categoryName",
                   COALESCE(u.abbreviation, u.name, 'pcs') AS "uom",
                   psa.type, psa.quantity::float AS "quantity",
                   psa.notes, psa.created_at AS "createdAt",
                   usr.name AS "createdBy"
            FROM product_stock_adjustments psa
            JOIN products p ON psa.product_id = p.id
            LEFT JOIN "ProductCategory" c ON p.category_id = c.id
            LEFT JOIN "UOM" u ON p.unit_id = u.id
            LEFT JOIN "User" usr ON psa.created_by = usr.id
            WHERE p.deleted_at IS NULL
            ORDER BY psa.created_at DESC;
          `)
        )
      : Promise.resolve([]),
    prisma.productWastage?.findMany
      ? safeQuery(
          'wastages',
          prisma.productWastage.findMany({
            include: {
              product: { select: { id: true, code: true, name: true } },
              creator: { select: { id: true, name: true } },
            },
            orderBy: { date: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.salesReturn?.findMany
      ? safeQuery(
          'salesReturns',
          prisma.salesReturn.findMany({
            include: {
              order: { select: { id: true, docNo: true, referenceNo: true, customerName: true } },
              items: {
                include: { product: { select: { id: true, code: true, name: true } } },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.productStockMovement?.findMany
      ? safeQuery(
          'allocationMovements',
          prisma.productStockMovement.findMany({
            where: { type: 'order_allocation', direction: -1 },
            select: { id: true, orderId: true, productId: true, quantity: true, batchId: true, createdAt: true },
          })
        )
      : Promise.resolve([]),
  ]);

  const fpById = new Map((finishedProductsRaw || []).map((fp) => [fp.id, fp]));
  const inOutProducts = Array.isArray(inOutRes?.products) ? inOutRes.products : [];
  const inOutSummary = inOutRes?.summary || {};

  // Index batch/product lot cost & depleted FIFO lot cost lookup for accurate Invoice COGS
  const lotCostByBatchProd = new Map();
  const depletedLotsByProd = new Map();
  for (const lot of stockLotsRaw || []) {
    if (!lot.product_id) continue;
    const c = toNum(lot.unit_cost);
    if (lot.batch_id && c > 0 && !lotCostByBatchProd.has(`${lot.batch_id}::${lot.product_id}`)) {
      lotCostByBatchProd.set(`${lot.batch_id}::${lot.product_id}`, c);
    }
    const depleted = round4(Math.max(0, toNum(lot.initial_qty) - toNum(lot.remaining_qty)));
    if (depleted > 0 && c > 0) {
      if (!depletedLotsByProd.has(lot.product_id)) depletedLotsByProd.set(lot.product_id, []);
      depletedLotsByProd.get(lot.product_id).push({ remainingToMatch: depleted, unitCost: c });
    }
  }
  const allocCostByOrderProd = new Map();
  for (const mv of allocationMovementsRaw || []) {
    if (!mv.orderId || !mv.productId) continue;
    const key = `${mv.orderId}::${mv.productId}`;
    const batchCost = mv.batchId ? lotCostByBatchProd.get(`${mv.batchId}::${mv.productId}`) : 0;
    const qty = toNum(mv.quantity);
    if (qty > 0 && batchCost > 0) {
      const prev = allocCostByOrderProd.get(key) || { qty: 0, cost: 0 };
      prev.qty += qty;
      prev.cost += qty * batchCost;
      allocCostByOrderProd.set(key, prev);
    }
  }

  const consumeDepletedLotCost = (productId, qty) => {
    const queue = depletedLotsByProd.get(productId);
    if (!queue || queue.length === 0 || qty <= 0) return 0;
    let rem = qty;
    let cost = 0;
    for (const lot of queue) {
      if (rem <= 0) break;
      if (lot.remainingToMatch <= 0) continue;
      const take = Math.min(lot.remainingToMatch, rem);
      cost += take * lot.unitCost;
      lot.remainingToMatch = round4(lot.remainingToMatch - take);
      rem = round4(rem - take);
    }
    return rem <= 0.001 ? round2(cost) : 0;
  };

  // 1. Complete Product Catalog & IN-OUT Ledger (with Excl GST, GST Amt, With GST)
  const productLedger = [];
  const productById = new Map();
  let closingStockExclGst = 0;
  let closingStockGstAmt = 0;
  let closingStockInclGst = 0;
  let closingCostValuation = 0;
  let prodInExclGst = 0;
  let prodInGstAmt = 0;
  let prodInInclGst = 0;
  let prodInCostTotal = 0;
  let stockedCount = 0;
  let zeroStockCount = 0;

  for (const p of inOutProducts) {
    const fp = fpById.get(p.id);
    const gstPct = resolveProductGstRate(fp);
    const hsnCode = p.hsnCode || fp?.specifications?.hsnCode || fp?.hsnCode || '21050000';
    const currentStock = round4(p.currentStock);
    const prodInQty = round4(p.endProductionQty || p.periodInQty);
    const invOutQty = round4(p.periodOutQty);
    const waitingQty = round4(p.waitingQty);
    const qtWaitingQty = round4(p.quotationWaitingQty);
    const soWaitingQty = round4(p.salesOrderWaitingQty);
    const availStock = round4(p.availableStock);
    const shortfallQty = round4(p.shortfallQty);
    const unitCost = round2(p.unitCost);
    const costVal = round2(p.costValuation);
    const prodCostVal = round2(p.endProductionCostValue);
    const salePrice = round2(p.salePrice);

    const stockExclGst = round2(p.valuation ?? (currentStock * salePrice));
    const stockGstAmt = round2(stockExclGst * (gstPct / 100));
    const stockInclGst = round2(stockExclGst + stockGstAmt);

    const pExclGst = round2(p.endProductionSaleValue ?? (prodInQty * salePrice));
    const pGstAmt = round2(pExclGst * (gstPct / 100));
    const pInclGst = round2(pExclGst + pGstAmt);

    if (currentStock > 0) stockedCount += 1;
    else zeroStockCount += 1;

    closingStockExclGst = round2(closingStockExclGst + stockExclGst);
    closingStockGstAmt = round2(closingStockGstAmt + stockGstAmt);
    closingStockInclGst = round2(closingStockInclGst + stockInclGst);
    closingCostValuation = round2(closingCostValuation + costVal);

    prodInExclGst = round2(prodInExclGst + pExclGst);
    prodInGstAmt = round2(prodInGstAmt + pGstAmt);
    prodInInclGst = round2(prodInInclGst + pInclGst);
    prodInCostTotal = round2(prodInCostTotal + prodCostVal);

    const row = {
      id: p.id,
      code: p.code,
      name: p.name,
      category: p.category || fp?.category?.name || 'General',
      categoryId: fp?.categoryId || null,
      subcategory: p.subcategory || fp?.subcategory?.name || '-',
      subcategoryId: fp?.subcategoryId || null,
      uom: p.uom || 'pcs',
      hsnCode,
      gstPct,
      prodInQty,
      invOutQty,
      waitingQty,
      qtWaitingQty,
      soWaitingQty,
      currentStock,
      availStock,
      shortfallQty,
      unitCost,
      costVal,
      prodCostVal,
      masterCostCol: round2(fp?.totalCost),
      salePrice,
      stockExclGst,
      stockGstAmt,
      stockInclGst,
      prodExclGst: pExclGst,
      prodGstAmt: pGstAmt,
      prodInclGst: pInclGst,
      status: p.status || (currentStock <= 0 ? 'Critical' : 'OK'),
      minLevel: toNum(p.minLevel),
      maxLevel: toNum(p.maxLevel),
      reorderPoint: toNum(p.reorderPoint),
      txnCount: toNum(p.transactionCount),
    };
    productLedger.push(row);
    productById.set(row.id, row);
  }

  // 2. Category & Subcategory Rollups
  const catRollupMap = new Map();
  for (const cat of categoriesRaw || []) {
    catRollupMap.set(cat.name, {
      id: cat.id,
      code: cat.code || '—',
      name: cat.name,
      status: cat.status || 'ACTIVE',
      subcategoryCount: (cat.subcategories || []).length,
      productsCount: 0,
      stockedCount: 0,
      prodInQty: 0,
      invOutQty: 0,
      waitingQty: 0,
      closingStock: 0,
      costVal: 0,
      stockExclGst: 0,
      stockGstAmt: 0,
      stockInclGst: 0,
    });
  }

  const subcatRollupMap = new Map();
  for (const sc of subcategoriesRaw || []) {
    subcatRollupMap.set(sc.id, {
      id: sc.id,
      code: sc.code || '—',
      name: sc.name,
      category: sc.category?.name || 'General',
      defaultUom: sc.defaultUom?.abbreviation || sc.defaultUom?.name || 'pcs',
      hsnCode: sc.hsnCodeDefault || '21050000',
      status: sc.status || 'ACTIVE',
      productsCount: 0,
      stockedCount: 0,
      prodInQty: 0,
      invOutQty: 0,
      closingStock: 0,
      costVal: 0,
      stockExclGst: 0,
      stockGstAmt: 0,
      stockInclGst: 0,
    });
  }

  for (const row of productLedger) {
    const cEntry = catRollupMap.get(row.category) || {
      id: row.categoryId || row.category,
      code: '—',
      name: row.category,
      status: 'ACTIVE',
      subcategoryCount: 0,
      productsCount: 0,
      stockedCount: 0,
      prodInQty: 0,
      invOutQty: 0,
      waitingQty: 0,
      closingStock: 0,
      costVal: 0,
      stockExclGst: 0,
      stockGstAmt: 0,
      stockInclGst: 0,
    };
    cEntry.productsCount += 1;
    if (row.currentStock > 0) cEntry.stockedCount += 1;
    cEntry.prodInQty = round4(cEntry.prodInQty + row.prodInQty);
    cEntry.invOutQty = round4(cEntry.invOutQty + row.invOutQty);
    cEntry.waitingQty = round4(cEntry.waitingQty + row.waitingQty);
    cEntry.closingStock = round4(cEntry.closingStock + row.currentStock);
    cEntry.costVal = round2(cEntry.costVal + row.costVal);
    cEntry.stockExclGst = round2(cEntry.stockExclGst + row.stockExclGst);
    cEntry.stockGstAmt = round2(cEntry.stockGstAmt + row.stockGstAmt);
    cEntry.stockInclGst = round2(cEntry.stockInclGst + row.stockInclGst);
    catRollupMap.set(row.category, cEntry);

    if (row.subcategoryId && subcatRollupMap.has(row.subcategoryId)) {
      const sEntry = subcatRollupMap.get(row.subcategoryId);
      sEntry.productsCount += 1;
      if (row.currentStock > 0) sEntry.stockedCount += 1;
      sEntry.prodInQty = round4(sEntry.prodInQty + row.prodInQty);
      sEntry.invOutQty = round4(sEntry.invOutQty + row.invOutQty);
      sEntry.closingStock = round4(sEntry.closingStock + row.currentStock);
      sEntry.costVal = round2(sEntry.costVal + row.costVal);
      sEntry.stockExclGst = round2(sEntry.stockExclGst + row.stockExclGst);
      sEntry.stockGstAmt = round2(sEntry.stockGstAmt + row.stockGstAmt);
      sEntry.stockInclGst = round2(sEntry.stockInclGst + row.stockInclGst);
    }
  }

  const categories = [...catRollupMap.values()].sort((a, b) => a.name.localeCompare(b.name));
  const subcategories = [...subcatRollupMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  // 3. Customer Orders, Finalized Invoice Sales (OUT Only) & Waiting Lines
  const childrenBySourceId = new Map();
  for (const ord of customerOrdersRaw || []) {
    if (ord.sourceOrderId) {
      if (!childrenBySourceId.has(ord.sourceOrderId)) childrenBySourceId.set(ord.sourceOrderId, []);
      childrenBySourceId.get(ord.sourceOrderId).push(ord);
    }
  }

  const customerOrders = [];
  const invoices = [];
  const invoiceLineItems = [];
  const waitingOrderLines = [];
  const orderedProductMap = new Map();

  let invoiceOutQty = 0;
  let invoiceOutExclGst = 0;
  let invoiceOutGstAmt = 0;
  let invoiceOutWithGst = 0;
  let invoiceOutPaid = 0;
  let invoiceOutBalance = 0;
  let invoiceOutFifoCost = 0;

  let waitingSoCount = 0;
  let waitingSoQty = 0;
  let waitingSoExclGst = 0;
  let waitingSoFreight = 0;
  let waitingSoGstAmt = 0;
  let waitingSoRoundOff = 0;
  let waitingSoWithGst = 0;

  let waitingQtCount = 0;
  let waitingQtQty = 0;
  let waitingQtExclGst = 0;
  let waitingQtFreight = 0;
  let waitingQtGstAmt = 0;
  let waitingQtRoundOff = 0;
  let waitingQtWithGst = 0;

  for (const ord of customerOrdersRaw || []) {
    const isInv = isInvoiceOrPosOrder(ord);
    const isSample = isSampleOrder(ord);
    const waitStage = (isInv || isSample) ? null : classifyWaitingOrder(ord, childrenBySourceId);
    const classification = isInv
      ? 'INVOICE_OUT'
      : isSample
        ? 'SAMPLE_ORDER'
        : waitStage === 'SALES_ORDER'
          ? 'WAITING_SALES_ORDER'
          : waitStage === 'QUOTATION'
            ? 'WAITING_QUOTATION'
            : 'CONVERTED_OR_INVOICED';

    const docNo = ord.docNo || ord.referenceNo || 'ORDER';
    const customerName = ord.customer?.name || ord.customerName || 'Walk-in Client';
    const parentDocNo = ord.sourceOrder?.docNo || ord.sourceOrder?.referenceNo || '—';
    const prodItems = Array.isArray(ord.items) ? ord.items.filter((it) => it.productId) : [];

    let ordProductQty = 0;
    let ordProductExcl = 0;
    let ordProductGst = 0;
    let ordFifoCost = 0;

    for (const it of prodItems) {
      const pMeta = productById.get(it.productId);
      const qty = round4(it.quantity);
      const rate = round2(it.unitPrice || pMeta?.salePrice || 0);
      const subtotal = round2(it.subtotal || (qty * rate));
      const gstPct = it.gstRate !== undefined && it.gstRate !== null
        ? toNum(it.gstRate)
        : (pMeta?.gstPct ?? 5);
      const gstAmt = round2(subtotal * (gstPct / 100));
      const withGst = round2(subtotal + gstAmt);

      const allocRec = allocCostByOrderProd.get(`${ord.id}::${it.productId}`);
      const itemStoredCost = toNum(it.cost);
      let fifoLineCost = 0;
      if (itemStoredCost > 0) {
        fifoLineCost = round2(itemStoredCost);
      } else if (allocRec?.cost > 0) {
        fifoLineCost = round2(allocRec.cost);
      } else if (isInv && qty > 0) {
        fifoLineCost = consumeDepletedLotCost(it.productId, qty) || round2(qty * toNum(pMeta?.unitCost));
      } else {
        fifoLineCost = round2(qty * toNum(pMeta?.unitCost));
      }

      ordProductQty = round4(ordProductQty + qty);
      ordProductExcl = round2(ordProductExcl + subtotal);
      ordProductGst = round2(ordProductGst + gstAmt);
      ordFifoCost = round2(ordFifoCost + fifoLineCost);

      if (isInv && qty > 0) {
        invoiceLineItems.push({
          id: it.id,
          orderId: ord.id,
          docNo,
          date: toIsoDate(ord.createdAt),
          customerName,
          productId: it.productId,
          code: it.product?.code || pMeta?.code || '—',
          name: it.product?.name || it.productName || pMeta?.name || 'Product',
          category: it.product?.category?.name || pMeta?.category || 'General',
          uom: it.uomName || pMeta?.uom || 'pcs',
          qty,
          rate,
          withoutGst: subtotal,
          gstPct,
          gstAmt,
          withGst,
          fifoCost: fifoLineCost,
        });
      }

      if (classification === 'WAITING_SALES_ORDER' || classification === 'WAITING_QUOTATION') {
        const invoicedQty = toNum(it.invoicedQty);
        const waitQty = classification === 'WAITING_SALES_ORDER'
          ? round4(Math.max(0, qty - invoicedQty))
          : qty;
        if (waitQty > 0) {
          const wSubtotal = round2(waitQty === qty ? subtotal : waitQty * rate);
          const wGstAmt = round2(wSubtotal * (gstPct / 100));
          const wWithGst = round2(wSubtotal + wGstAmt);
          waitingOrderLines.push({
            id: it.id,
            orderId: ord.id,
            docNo,
            type: ord.type,
            classification,
            status: ord.status,
            date: toIsoDate(ord.createdAt),
            customerName,
            productId: it.productId,
            code: it.product?.code || pMeta?.code || '—',
            name: it.product?.name || it.productName || pMeta?.name || 'Product',
            category: it.product?.category?.name || pMeta?.category || 'General',
            uom: it.uomName || pMeta?.uom || 'pcs',
            qty: waitQty,
            rate,
            withoutGst: wSubtotal,
            gstPct,
            gstAmt: wGstAmt,
            withGst: wWithGst,
          });
        }
      }

      // Top Ordered aggregation uses ONLY non-superseded active commercial orders (Invoice + Waiting SO + Waiting QT)
      if (!isSample && classification !== 'CONVERTED_OR_INVOICED' && qty > 0) {
        const effectiveQty = classification === 'WAITING_SALES_ORDER'
          ? round4(Math.max(0, qty - toNum(it.invoicedQty)))
          : qty;
        if (effectiveQty > 0) {
          const effSub = round2(effectiveQty === qty ? subtotal : effectiveQty * rate);
          const effGst = round2(effSub * (gstPct / 100));
          const effWith = round2(effSub + effGst);
          const cur = orderedProductMap.get(it.productId) || {
            productId: it.productId,
            code: it.product?.code || pMeta?.code || '—',
            name: it.product?.name || it.productName || pMeta?.name || 'Product',
            category: it.product?.category?.name || pMeta?.category || 'General',
            subcategory: it.product?.subcategory?.name || pMeta?.subcategory || '-',
            uom: it.uomName || pMeta?.uom || 'pcs',
            totalOrderedQty: 0,
            invoicedQty: 0,
            waitingQty: 0,
            withoutGst: 0,
            gstAmt: 0,
            withGst: 0,
            docs: [],
          };
          cur.totalOrderedQty = round4(cur.totalOrderedQty + effectiveQty);
          if (isInv) cur.invoicedQty = round4(cur.invoicedQty + effectiveQty);
          else cur.waitingQty = round4(cur.waitingQty + effectiveQty);
          cur.withoutGst = round2(cur.withoutGst + effSub);
          cur.gstAmt = round2(cur.gstAmt + effGst);
          cur.withGst = round2(cur.withGst + effWith);
          if (!cur.docs.some((d) => d.docNo === docNo)) {
            cur.docs.push({ orderId: ord.id, docNo, type: ord.type });
          }
          orderedProductMap.set(it.productId, cur);
        }
      }
    }

    const freight = round2(ord.freight);
    const cgst = round2(ord.cgst);
    const sgst = round2(ord.sgst);
    const igst = round2(ord.igst);
    const headerGst = round2(cgst + sgst + igst);
    const gstAmt = headerGst > 0 ? headerGst : ordProductGst;
    const withoutGst = round2(ordProductExcl || ord.totalSubtotal);
    const roundOff = round2(ord.roundOff);
    const withGst = round2(ord.grandTotal || (withoutGst + freight + gstAmt + roundOff));
    const paid = round2(ord.amountPaid);
    const balance = round2(Math.max(0, withGst - paid));

    const orderSummaryRow = {
      id: ord.id,
      docNo,
      referenceNo: ord.referenceNo,
      type: ord.type,
      classification,
      status: ord.status,
      parentDocNo,
      date: toIsoDate(ord.createdAt),
      deliveryDate: toIsoDate(ord.deliveryDate),
      customerName,
      taxMode: ord.taxType || 'INTRA_STATE',
      productQty: ordProductQty,
      withoutGst,
      freight,
      cgst,
      sgst,
      igst,
      gstAmt,
      roundOff,
      withGst,
      paid,
      balance,
      paymentStatus: ord.paymentStatus || 'PENDING',
      fifoCost: ordFifoCost,
    };
    customerOrders.push(orderSummaryRow);

    if (isInv) {
      invoices.push(orderSummaryRow);
      invoiceOutQty = round4(invoiceOutQty + ordProductQty);
      invoiceOutExclGst = round2(invoiceOutExclGst + withoutGst);
      invoiceOutGstAmt = round2(invoiceOutGstAmt + gstAmt);
      invoiceOutWithGst = round2(invoiceOutWithGst + withGst);
      invoiceOutPaid = round2(invoiceOutPaid + paid);
      invoiceOutBalance = round2(invoiceOutBalance + balance);
      invoiceOutFifoCost = round2(invoiceOutFifoCost + ordFifoCost);
    } else if (classification === 'WAITING_SALES_ORDER') {
      waitingSoCount += 1;
      waitingSoQty = round4(waitingSoQty + ordProductQty);
      waitingSoExclGst = round2(waitingSoExclGst + withoutGst);
      waitingSoFreight = round2(waitingSoFreight + freight);
      waitingSoGstAmt = round2(waitingSoGstAmt + gstAmt);
      waitingSoRoundOff = round2(waitingSoRoundOff + roundOff);
      waitingSoWithGst = round2(waitingSoWithGst + withGst);
    } else if (classification === 'WAITING_QUOTATION') {
      waitingQtCount += 1;
      waitingQtQty = round4(waitingQtQty + ordProductQty);
      waitingQtExclGst = round2(waitingQtExclGst + withoutGst);
      waitingQtFreight = round2(waitingQtFreight + freight);
      waitingQtGstAmt = round2(waitingQtGstAmt + gstAmt);
      waitingQtRoundOff = round2(waitingQtRoundOff + roundOff);
      waitingQtWithGst = round2(waitingQtWithGst + withGst);
    }
  }

  // 4. Top Ordered & Top Production Rankings
  const topOrdered = [...orderedProductMap.values()]
    .sort((a, b) => (b.totalOrderedQty - a.totalOrderedQty) || (b.withGst - a.withGst))
    .map((r, idx) => ({
      rank: idx + 1,
      ...r,
      docsLabel: r.docs.map((d) => d.docNo).join(', '),
    }));

  const topProduction = productLedger
    .filter((r) => r.prodInQty > 0)
    .sort((a, b) => (b.prodInQty - a.prodInQty) || (b.prodInclGst - a.prodInclGst))
    .map((r, idx) => ({
      rank: idx + 1,
      ...r,
    }));

  // 5. Production Batches, Day Outputs & Stock Lots
  const productionBatches = (productionBatchesRaw || []).map((b) => {
    const labourCost = round2(b.labourTotalCost);
    const ebCost = round2(b.ebTotalCost);
    const overheadCost = round2(b.overheadAmt);
    const conversionCost = round2(labourCost + ebCost + overheadCost);
    return {
      id: b.id,
      prodNo: b.referenceNo,
      batchCode: b.batchNo || b.referenceNo,
      type: b.productionType || 'STANDARD',
      status: b.status || 'Completed',
      qcStatus: b.qcStatus || 'EXEMPT',
      productionDate: toIsoDate(b.startDate),
      goodQty: round4(b.goodQuantity || b.quantity),
      subTotalRm: round2(b.subTotal),
      labourCost,
      ebCost,
      overheadCost,
      conversionCost,
      grandTotal: round2(b.grandTotal),
      unitCost: round2(b.costPerUnit),
    };
  });

  const batchHeaderGrandTotal = round2(productionBatches.reduce((s, b) => s + b.grandTotal, 0));

  const productionDayOutputs = (dayOutputsRaw || []).map((o) => {
    const pMeta = productById.get(o.product_id);
    const yieldQty = round4(o.actual_yield);
    const salePrice = round2(pMeta?.salePrice);
    const gstPct = pMeta?.gstPct ?? 5;
    const saleExclGst = round2(yieldQty * salePrice);
    const saleGstAmt = round2(saleExclGst * (gstPct / 100));
    const saleInclGst = round2(saleExclGst + saleGstAmt);
    return {
      id: o.id,
      batchId: o.batch_id,
      prodNo: o.prod_no || '—',
      dayNo: toNum(o.day_no, 1),
      dayLabel: `D${toNum(o.day_no, 1)}`,
      productionDate: toIsoDate(o.production_date || o.created_at),
      seq: toNum(o.seq, 1),
      productId: o.product_id,
      code: o.product_code || pMeta?.code || '—',
      name: o.product_name || pMeta?.name || 'Product',
      category: o.category_name || pMeta?.category || 'General',
      subcategory: o.subcategory_name || pMeta?.subcategory || '-',
      productBatchNo: o.product_batch_no || '—',
      productSerialNo: o.product_serial_no || '—',
      goodYield: yieldQty,
      uom: o.uom || pMeta?.uom || 'pcs',
      unitCost: round2(o.unit_cost),
      totalCost: round2(o.total_cost),
      saleExclGst,
      saleGstAmt,
      saleInclGst,
      qcStatus: o.qc_status || 'EXEMPT',
    };
  });

  const stockLots = (stockLotsRaw || []).map((l) => {
    const pMeta = productById.get(l.product_id);
    const initQty = round4(l.initial_qty);
    const remQty = round4(l.remaining_qty);
    const uCost = round2(l.unit_cost);
    const salePrice = round2(pMeta?.salePrice);
    const gstPct = pMeta?.gstPct ?? 5;
    const remExclGst = round2(remQty * salePrice);
    const remGstAmt = round2(remExclGst * (gstPct / 100));
    const remInclGst = round2(remExclGst + remGstAmt);
    return {
      id: l.id,
      productId: l.product_id,
      batchId: l.batch_id,
      prodNo: l.prod_no || '—',
      dayNo: toNum(l.day_no, 1),
      dayLabel: `D${toNum(l.day_no, 1)}`,
      code: l.product_code || pMeta?.code || '—',
      name: l.product_name || pMeta?.name || 'Product',
      category: l.category_name || pMeta?.category || 'General',
      uom: l.uom || pMeta?.uom || 'pcs',
      productBatchNo: l.product_batch_no || '—',
      productSerialNo: l.product_serial_no || '—',
      initialQty: initQty,
      remainingQty: remQty,
      unitCost: uCost,
      costValue: round2(remQty * uCost),
      remExclGst,
      remGstAmt,
      remInclGst,
      mfgDate: toIsoDate(l.mfg_date || l.created_at),
      expiryDate: toIsoDate(l.expiry_date),
      qcStatus: l.qc_status || 'EXEMPT',
      isSellable: l.is_sellable !== false,
    };
  });

  // 6. Low Stock Alerts (enriched with Excl/GST/Incl valuation)
  let lowStockExclGst = 0;
  let lowStockGstAmt = 0;
  let lowStockInclGst = 0;
  let lowStockTotalQty = 0;
  let criticalAlertsCount = 0;
  let lowAlertsCount = 0;

  const lowStockAlerts = (lowStockRaw || []).map((item) => {
    const pMeta = productById.get(item.id);
    const curQty = round4(item.currentStock);
    const minLevel = toNum(item.minLevel);
    const reorderPoint = toNum(item.reorderPoint);
    const salePrice = round2(item.salePrice || pMeta?.salePrice);
    const gstPct = pMeta?.gstPct ?? 5;
    const valExclGst = round2(curQty * salePrice);
    const gstAmt = round2(valExclGst * (gstPct / 100));
    const valInclGst = round2(valExclGst + gstAmt);
    const shortfallToReorder = round4(Math.max(0, reorderPoint - curQty));
    if (item.status === 'Critical') criticalAlertsCount += 1;
    else if (item.status === 'Low') lowAlertsCount += 1;
    lowStockTotalQty = round4(lowStockTotalQty + curQty);
    lowStockExclGst = round2(lowStockExclGst + valExclGst);
    lowStockGstAmt = round2(lowStockGstAmt + gstAmt);
    lowStockInclGst = round2(lowStockInclGst + valInclGst);
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      category: item.category || pMeta?.category || 'General',
      subcategory: item.subcategory || pMeta?.subcategory || '-',
      uom: item.unit || pMeta?.uom || 'pcs',
      currentStock: curQty,
      minLevel,
      reorderPoint,
      shortfallToReorder,
      salePrice,
      gstPct,
      valExclGst,
      gstAmt,
      valInclGst,
      status: item.status,
    };
  });

  const adjustments = (adjustmentsRaw || []).map((a) => ({
    id: a.id,
    productId: a.productId,
    code: a.productCode,
    name: a.productName,
    category: a.categoryName || 'General',
    uom: a.uom || 'pcs',
    type: a.type,
    quantity: round4(a.quantity),
    notes: a.notes || '—',
    createdAt: toIsoDate(a.createdAt),
    createdBy: a.createdBy || 'System',
  }));

  const wastages = (wastagesRaw || []).map((w) => ({
    id: w.id,
    referenceNo: w.referenceNo,
    productId: w.productId,
    code: w.product?.code || '—',
    name: w.product?.name || 'Product',
    quantity: round4(w.quantity),
    reason: w.reason || w.note || '—',
    date: toIsoDate(w.date || w.createdAt),
    createdBy: w.creator?.name || 'Supervisor',
  }));

  const salesReturns = (salesReturnsRaw || []).map((r) => ({
    id: r.id,
    returnNo: r.returnNo,
    orderNo: r.order?.docNo || r.order?.referenceNo || '—',
    customerName: r.order?.customerName || '—',
    totalAmount: round2(r.totalAmount),
    status: r.status,
    date: toIsoDate(r.createdAt),
  }));

  // Waiting combined totals
  const waitingCount = waitingSoCount + waitingQtCount;
  const waitingQtyTotal = round4(waitingSoQty + waitingQtQty);
  const waitingExclGst = round2(waitingSoExclGst + waitingQtExclGst);
  const waitingFreight = round2(waitingSoFreight + waitingQtFreight);
  const waitingGstAmt = round2(waitingSoGstAmt + waitingQtGstAmt);
  const waitingRoundOff = round2(waitingSoRoundOff + waitingQtRoundOff);
  const waitingWithGst = round2(waitingSoWithGst + waitingQtWithGst);

  const waitingItemGst = round2(waitingOrderLines.reduce((s, l) => s + l.gstAmt, 0));
  const waitingFreightGst = round2(Math.max(0, waitingGstAmt - waitingItemGst));

  // Detect stock lot gap (e.g., day outputs vs stock lots)
  const dayOutTotalQty = round4(productionDayOutputs.reduce((s, o) => s + o.goodYield, 0));
  const stockLotInitTotalQty = round4(stockLots.reduce((s, l) => s + l.initialQty, 0));
  const lotDayDiffQty = round4(dayOutTotalQty - stockLotInitTotalQty);

  // 7. 9 Comparison & Analytics Charts (all using { name, ... } compatible with ChartWithTableCard)
  const lifecycleTaxComparison = [
    {
      name: 'Production IN',
      qty: round2(inOutSummary.totalEndProductionQty ?? inOutSummary.totalPeriodIn),
      exclTax: prodInExclGst,
      tax: prodInGstAmt,
      withTax: prodInInclGst,
      costVal: prodInCostTotal,
    },
    {
      name: 'Closing Stock',
      qty: round2(inOutSummary.totalCurrentStock),
      exclTax: closingStockExclGst,
      tax: closingStockGstAmt,
      withTax: closingStockInclGst,
      costVal: closingCostValuation,
    },
    {
      name: 'Waiting Orders',
      qty: round2(waitingQtyTotal),
      exclTax: waitingExclGst,
      tax: waitingGstAmt,
      withTax: waitingWithGst,
      costVal: 0,
    },
    {
      name: 'Invoice Sales (OUT)',
      qty: round2(invoiceOutQty),
      exclTax: invoiceOutExclGst,
      tax: invoiceOutGstAmt,
      withTax: invoiceOutWithGst,
      costVal: invoiceOutFifoCost,
    },
  ];

  const categoryValueComparison = [...categories]
    .filter((c) => c.stockInclGst > 0 || c.prodInQty > 0)
    .sort((a, b) => b.stockInclGst - a.stockInclGst)
    .map((c) => ({
      name: c.name,
      exclTax: c.stockExclGst,
      tax: c.stockGstAmt,
      withTax: c.stockInclGst,
      costVal: c.costVal,
      closingStock: c.closingStock,
    }));

  const topProductsByStockValue = [...productLedger]
    .filter((p) => p.stockInclGst > 0)
    .sort((a, b) => b.stockInclGst - a.stockInclGst)
    .slice(0, 12)
    .map((p) => ({
      name: `${p.code} ${p.name}`,
      exclTax: p.stockExclGst,
      tax: p.stockGstAmt,
      withTax: p.stockInclGst,
      costVal: p.costVal,
    }));

  const topOrderedChart = topOrdered.slice(0, 10).map((r) => ({
    name: `${r.code} ${r.name}`,
    exclTax: r.withoutGst,
    tax: r.gstAmt,
    withTax: r.withGst,
    orderedQty: r.totalOrderedQty,
  }));

  const topProductionChart = topProduction.slice(0, 10).map((r) => ({
    name: `${r.code} ${r.name}`,
    producedQty: r.prodInQty,
    closingStock: r.currentStock,
    exclTax: r.prodExclGst,
    tax: r.prodGstAmt,
    withTax: r.prodInclGst,
  }));

  const subcategoryValueComparison = [...subcategories]
    .filter((s) => s.stockInclGst > 0)
    .sort((a, b) => b.stockInclGst - a.stockInclGst)
    .slice(0, 12)
    .map((s) => ({
      name: s.name,
      exclTax: s.stockExclGst,
      tax: s.stockGstAmt,
      withTax: s.stockInclGst,
      costVal: s.costVal,
    }));

  const stockHealthByCategory = categories.map((c) => {
    const items = productLedger.filter((p) => p.category === c.name);
    let okCount = 0;
    let lowCount = 0;
    let critCount = 0;
    for (const it of items) {
      if (it.status === 'Low') lowCount += 1;
      else if (it.status === 'Critical') critCount += 1;
      else okCount += 1;
    }
    return {
      name: c.name,
      okCount,
      lowCount,
      critCount,
      totalSkus: items.length,
    };
  });

  const orderStagesMap = new Map([
    ['INVOICE_OUT', { name: 'Invoice Sales (OUT)', docs: 0, qty: 0, exclTax: 0, tax: 0, withTax: 0 }],
    ['WAITING_SALES_ORDER', { name: 'Waiting Sales Orders', docs: 0, qty: 0, exclTax: 0, tax: 0, withTax: 0 }],
    ['WAITING_QUOTATION', { name: 'Waiting Quotations', docs: 0, qty: 0, exclTax: 0, tax: 0, withTax: 0 }],
    ['CONVERTED_OR_INVOICED', { name: 'Converted / Historical', docs: 0, qty: 0, exclTax: 0, tax: 0, withTax: 0 }],
  ]);
  for (const o of customerOrders) {
    const bucket = orderStagesMap.get(o.classification);
    if (!bucket) continue;
    bucket.docs += 1;
    bucket.qty = round4(bucket.qty + o.productQty);
    bucket.exclTax = round2(bucket.exclTax + o.withoutGst);
    bucket.tax = round2(bucket.tax + o.gstAmt);
    bucket.withTax = round2(bucket.withTax + o.withGst);
  }
  const ordersByDocClassification = [...orderStagesMap.values()];

  const gstSlabMap = new Map();
  for (const r of productLedger) {
    const label = `${r.gstPct}% GST`;
    const cur = gstSlabMap.get(label) || {
      name: label,
      gstPct: r.gstPct,
      skuCount: 0,
      stockedSkus: 0,
      qty: 0,
      exclTax: 0,
      tax: 0,
      withTax: 0,
    };
    cur.skuCount += 1;
    if (r.currentStock > 0) cur.stockedSkus += 1;
    cur.qty = round4(cur.qty + r.currentStock);
    cur.exclTax = round2(cur.exclTax + r.stockExclGst);
    cur.tax = round2(cur.tax + r.stockGstAmt);
    cur.withTax = round2(cur.withTax + r.stockInclGst);
    gstSlabMap.set(label, cur);
  }
  const gstSlabDistribution = [...gstSlabMap.values()].sort((a, b) => a.gstPct - b.gstPct);

  const zeroSalePriceStockedSkus = productLedger.filter((p) => p.currentStock > 0 && p.salePrice <= 0);
  const totalTxnsCount = (inOutRes?.allTransactions || []).length;

  return {
    snapshotTimestamp: fetchedAt,
    periodLabel: inOutRes?.periodLabel || 'All Time',
    periodDateRange: inOutRes?.periodDateRange || 'Lifetime All Stock Movements',
    summary: {
      totalProducts: productLedger.length,
      stockedCount,
      zeroStockCount,
      categoryCount: categories.length,
      subcategoryCount: subcategories.length,
      totalCurrentStock: round4(inOutSummary.totalCurrentStock ?? productLedger.reduce((s, r) => s + r.currentStock, 0)),
      totalDirectDbStock: round4(inOutSummary.totalDirectDbStock),
      stockDriftQty: round4(inOutSummary.totalStockDeviationQty),
      totalAvailableStock: round4(inOutSummary.totalAvailableStock),
      totalShortfallQty: round4(inOutSummary.totalShortfallQty),
      totalProdInQty: round4(inOutSummary.totalEndProductionQty ?? inOutSummary.totalPeriodIn),
      prodInCostTotal,
      batchHeaderGrandTotal,
      prodInExclGst,
      prodInGstAmt,
      prodInInclGst,
      prodBatchesCount: productionBatches.length,
      prodDayOutputsCount: productionDayOutputs.length,
      stockLotsCount: stockLots.length,
      lotDayDiffQty,
      invoiceOutQty,
      invoiceDocsCount: invoices.length,
      invoiceOutFifoCost,
      invoiceOutExclGst,
      invoiceOutGstAmt,
      invoiceOutWithGst,
      invoiceOutPaid,
      invoiceOutBalance,
      closingCostValuation,
      closingStockExclGst,
      closingStockGstAmt,
      closingStockInclGst,
      grossMarginExclGst: round2(closingStockExclGst - closingCostValuation),
      waitingCount,
      waitingQtyTotal,
      waitingExclGst,
      waitingFreight,
      waitingItemGst,
      waitingFreightGst,
      waitingGstAmt,
      waitingRoundOff,
      waitingWithGst,
      waitingSoCount,
      waitingSoQty,
      waitingSoExclGst,
      waitingSoFreight,
      waitingSoGstAmt,
      waitingSoRoundOff,
      waitingSoWithGst,
      waitingQtCount,
      waitingQtQty,
      waitingQtExclGst,
      waitingQtFreight,
      waitingQtGstAmt,
      waitingQtRoundOff,
      waitingQtWithGst,
      lowStockCount: lowStockAlerts.length,
      criticalAlertsCount,
      lowAlertsCount,
      lowStockTotalQty,
      lowStockExclGst,
      lowStockGstAmt,
      lowStockInclGst,
      adjustmentsCount: adjustments.length,
      wastagesCount: wastages.length,
      salesReturnsCount: salesReturns.length,
      totalOrdersCount: customerOrders.length,
      totalTxnsCount,
      zeroSalePriceStockedCount: zeroSalePriceStockedSkus.length,
    },
    categories,
    subcategories,
    products: productLedger,
    topOrdered,
    topProduction,
    customerOrders,
    invoices,
    invoiceLineItems,
    waitingOrderLines,
    productionBatches,
    productionDayOutputs,
    stockLots,
    lowStockAlerts,
    adjustments,
    wastages,
    salesReturns,
    charts: {
      lifecycleTaxComparison,
      categoryValueComparison,
      topProductsByStockValue,
      topOrderedChart,
      topProductionChart,
      subcategoryValueComparison,
      stockHealthByCategory,
      ordersByDocClassification,
      gstSlabDistribution,
    },
  };
}

module.exports = {
  buildProductAuditReport,
  resolveProductGstRate,
};
