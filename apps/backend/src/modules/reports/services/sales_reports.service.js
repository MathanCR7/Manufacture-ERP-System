const { resolveDateRange } = require('../../../utils/dateRangePresets');
const {
  isInvoiceOrPosOrder,
  isSampleOrder,
  classifyWaitingOrder,
} = require('../../production/services/productStockQuery.service');
const { ensureCustomerOrderSourceColumn, ensureCustomerOrderSampleColumn } = require('../../../database/migrations/ensure_customer_portal_schema');
const { readDeletedOrderAuditRecords } = require('../../../utils/salesDeleteAuditFile');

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

function extractPoLineRateMap(posAll = []) {
  const byPoRm = new Map();
  const byPo = new Map();
  const byRmKey = new Map();

  for (const po of posAll || []) {
    const isDeleted = Boolean(po.deletedAt) || String(po.status || '').toUpperCase() === 'DELETED';
    const items = Array.isArray(po.items) && po.items.length > 0
      ? po.items
      : [
          {
            id: po.rmId,
            rmId: po.rmId,
            name: po.name,
            quantity: po.quantity,
            unitPrice: toNum(po.quantity) > 0 ? toNum(po.subtotal) / toNum(po.quantity) : 0,
            subtotal: po.subtotal,
            gstPercentage: 0,
            gstApplicable: false,
          },
        ];

    const poTaxTotal = toNum(po.orderTax) || (toNum(po.cgst) + toNum(po.sgst) + toNum(po.igst));
    const poSub = toNum(po.subtotal);
    const fallbackGstPct = poSub > 0 && poTaxTotal > 0 ? round2((poTaxTotal / poSub) * 100) : 0;

    for (const it of items) {
      const qty = toNum(it.quantity || po.quantity);
      const lineSub = toNum(it.subtotal || qty * toNum(it.unitPrice));
      const unitExcl = toNum(it.unitPrice) > 0
        ? toNum(it.unitPrice)
        : (qty > 0 && lineSub > 0 ? lineSub / qty : 0);
      const explicitGstPct = toNum(it.gstPercentage ?? it.gstPercent ?? it.taxRate, -1);
      const gstApplicable = it.gstApplicable !== false && (explicitGstPct > 0 || fallbackGstPct > 0);
      const gstPct = explicitGstPct >= 0 ? explicitGstPct : (gstApplicable ? fallbackGstPct : 0);
      const unitTax = gstApplicable ? (unitExcl * gstPct) / 100 : 0;
      const unitIncl = unitExcl + unitTax;

      const rec = {
        poId: po.id,
        poRef: po.referenceNo || 'PO',
        unitExcl: round4(unitExcl),
        unitTax: round4(unitTax),
        unitIncl: round4(unitIncl),
        gstPct: round2(gstPct),
      };

      const keys = [it.rmId, it.rawMaterialId, it.id, it.code, it.name].filter(Boolean);
      for (const k of keys) {
        const cleanK = String(k).trim();
        byPoRm.set(`${po.id}::${cleanK}`, rec);
        if (!isDeleted && !byRmKey.has(cleanK.toUpperCase())) {
          byRmKey.set(cleanK.toUpperCase(), rec);
        }
      }
      if (!byPo.has(po.id)) byPo.set(po.id, rec);
    }
  }
  return { byPoRm, byPo, byRmKey };
}

function classifySalesDocument(ord, childrenBySourceId = new Map()) {
  const isDeleted = Boolean(ord.deletedAt) || String(ord.status || '').trim().toUpperCase() === 'DELETED';
  const isCancelled = !isDeleted && String(ord.status || '').trim().toLowerCase() === 'cancelled';
  const isSample = isSampleOrder(ord);
  const rawType = String(ord.type || '').trim();
  const typeLower = rawType.toLowerCase();
  const isPos = !isDeleted && !isCancelled && !isSample && typeLower === 'pos';
  const isInvoice = !isDeleted && !isCancelled && !isSample && isInvoiceOrPosOrder(ord);
  const isSalesOrder = !isSample && typeLower === 'sales order';
  const isQuotation = !isSample && typeLower === 'quotation';

  if (isDeleted) {
    return { classification: 'DELETED', stageLabel: 'Deleted', docGroup: 'DELETED', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }
  if (isCancelled) {
    return { classification: 'CANCELLED', stageLabel: 'Cancelled', docGroup: 'CANCELLED', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }
  if (isSample) {
    return { classification: 'SAMPLE_ORDER', stageLabel: 'Sample Order (Free)', docGroup: 'SAMPLE_ORDER', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }
  if (isPos) {
    return { classification: 'POS', stageLabel: 'Retail POS Bill', docGroup: 'POS', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }
  if (isInvoice) {
    return { classification: 'INVOICE', stageLabel: 'Tax Invoice', docGroup: 'INVOICE', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }

  const waitStage = classifyWaitingOrder(ord, childrenBySourceId);
  if (isSalesOrder) {
    if (waitStage === 'SALES_ORDER') {
      return { classification: 'WAITING_SALES_ORDER', stageLabel: ord.status || 'Active Sales Order', docGroup: 'SALES_ORDER_OPEN', isDeleted, isCancelled, isSample, isInvoice, isPos };
    }
    return { classification: 'INVOICED_SO', stageLabel: 'Invoiced / Converted SO', docGroup: 'SALES_ORDER_CONVERTED', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }
  if (isQuotation) {
    if (waitStage === 'QUOTATION') {
      return { classification: 'WAITING_QUOTATION', stageLabel: 'Open Quotation', docGroup: 'QUOTATION_OPEN', isDeleted, isCancelled, isSample, isInvoice, isPos };
    }
    return { classification: 'CONVERTED_QT', stageLabel: 'Converted Quotation', docGroup: 'QUOTATION_CONVERTED', isDeleted, isCancelled, isSample, isInvoice, isPos };
  }

  return { classification: 'OTHER', stageLabel: ord.status || rawType || 'Order', docGroup: 'OTHER', isDeleted, isCancelled, isSample, isInvoice, isPos };
}

function summarizeDocumentGroup(list = []) {
  const rows = Array.isArray(list) ? list : [];
  let qty = 0;
  let exclGst = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  let gstAmt = 0;
  let freight = 0;
  let packingCharges = 0;
  let loadingCharges = 0;
  let otherCharges = 0;
  let discountValue = 0;
  let roundOff = 0;
  let withGst = 0;
  let paidAmount = 0;
  let dueAmount = 0;
  let costExclTax = 0;
  let costTaxAmt = 0;
  let costWithTax = 0;
  let notionalExclGst = 0;
  let notionalGstAmt = 0;
  let notionalWithGst = 0;
  let paidDocs = 0;
  let partialDocs = 0;
  let dueDocs = 0;

  for (const d of rows) {
    qty = round4(qty + toNum(d.totalQty));
    exclGst += toNum(d.exclGst);
    cgst += toNum(d.cgst);
    sgst += toNum(d.sgst);
    igst += toNum(d.igst);
    gstAmt += toNum(d.gstAmt);
    freight += toNum(d.freight);
    packingCharges += toNum(d.packingCharges);
    loadingCharges += toNum(d.loadingCharges);
    otherCharges += toNum(d.otherCharges);
    discountValue += toNum(d.discountValue);
    roundOff += toNum(d.roundOff);
    withGst += toNum(d.withGst);
    paidAmount += toNum(d.paidAmount);
    dueAmount += toNum(d.dueAmount);
    costExclTax += toNum(d.costExclTax);
    costTaxAmt += toNum(d.costTaxAmt);
    costWithTax += toNum(d.costWithTax);
    notionalExclGst += toNum(d.notionalExclGst);
    notionalGstAmt += toNum(d.notionalGstAmt);
    notionalWithGst += toNum(d.notionalWithGst);
    if (d.paymentStatus === 'PAID') paidDocs += 1;
    else if (d.paymentStatus === 'PARTIAL') partialDocs += 1;
    if (!d.isSample && toNum(d.dueAmount) > 0.01) dueDocs += 1;
  }

  exclGst = round2(exclGst);
  cgst = round2(cgst);
  sgst = round2(sgst);
  igst = round2(igst);
  gstAmt = round2(gstAmt);
  freight = round2(freight);
  packingCharges = round2(packingCharges);
  loadingCharges = round2(loadingCharges);
  otherCharges = round2(otherCharges);
  discountValue = round2(discountValue);
  roundOff = round2(roundOff);
  withGst = round2(withGst);
  paidAmount = round2(paidAmount);
  dueAmount = round2(dueAmount);
  costExclTax = round2(costExclTax);
  costTaxAmt = round2(costTaxAmt);
  costWithTax = round2(costWithTax);
  notionalExclGst = round2(notionalExclGst);
  notionalGstAmt = round2(notionalGstAmt);
  notionalWithGst = round2(notionalWithGst);

  const profitExclVsExcl = round2(exclGst - costExclTax);
  const profitAfterLandedCost = round2(exclGst - costWithTax);
  const marginPct = exclGst > 0 ? round2((profitAfterLandedCost / exclGst) * 100) : 0;

  return {
    count: rows.length,
    qty,
    exclGst,
    cgst,
    sgst,
    igst,
    gstAmt,
    freight,
    packingCharges,
    loadingCharges,
    otherCharges,
    discountValue,
    roundOff,
    withGst,
    paidAmount,
    dueAmount,
    paidDocs,
    partialDocs,
    dueDocs,
    costExclTax,
    costTaxAmt,
    costWithTax,
    profitExclVsExcl,
    profitAmount: profitAfterLandedCost,
    marginPct,
    notionalExclGst,
    notionalGstAmt,
    notionalWithGst,
  };
}

/**
 * Complete /reports/sales_reports audit service fetching all `/sales/list` documents
 * (Quotations, Standard Sales Orders, Tax Invoices, Retail POS, Sample Orders, Cancelled & Deleted)
 * with full Sales Without-Tax / Tax / With-Tax AND Cost Without-Tax / Cost-Tax / Cost With-Tax analytics.
 */
async function buildSalesReports(
  prisma,
  {
    fetchedAt = new Date().toISOString(),
    datePreset = 'all',
    startDate = null,
    endDate = null,
    deletedAuditFilePath = null,
    rmInOutPayload = null,
  } = {}
) {
  await ensureCustomerOrderSourceColumn().catch(() => {});
  await ensureCustomerOrderSampleColumn(prisma).catch(() => {});

  const safeQuery = (label, promise, fallback = []) =>
    promise.catch((err) => {
      console.warn(`[sales_reports] ${label} failed:`, err?.message || err);
      return fallback;
    });

  const normalizedPreset = String(datePreset || 'all').trim().toLowerCase() || 'all';
  const dateRange = resolveDateRange(normalizedPreset, startDate, endDate);
  const isAllTime = dateRange.preset === 'all';

  const [
    rmInOutRes,
    ordersAllRaw,
    salesReturnsRaw,
    customersRaw,
    finishedProductsRaw,
    stockLotsRaw,
    dayOutputsRaw,
    prodBatchesRaw,
    prodRmLinesRaw,
    posAllRaw,
    rmInvBatchesRaw,
    allocMovementsRaw,
    deletedFileAuditRes,
  ] = await Promise.all([
    rmInOutPayload
      ? Promise.resolve(rmInOutPayload)
      : (() => {
          const { computeRmStockCore } = require('../../rawmaterial/rawmaterial.controller');
          return safeQuery('computeRmStockCore', computeRmStockCore({ period: 'all' }), { materials: [] });
        })(),
    safeQuery(
      'customerOrders',
      prisma.customerOrder.findMany({
        include: {
          customer: {
            select: { id: true, name: true, phone: true, gstin: true, customerType: true, creditLimit: true },
          },
          sourceOrder: { select: { id: true, docNo: true, referenceNo: true, type: true } },
          childOrders: {
            where: { deletedAt: null },
            select: { id: true, docNo: true, referenceNo: true, type: true, status: true },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  salePrice: true,
                  totalCost: true,
                  cgst: true,
                  sgst: true,
                  igst: true,
                  specifications: true,
                  unit: { select: { abbreviation: true, name: true } },
                  category: { select: { name: true } },
                  subcategory: { select: { name: true } },
                },
              },
              rawMaterial: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  unitId: true,
                  ratePerUnit: true,
                  category: { select: { name: true } },
                },
              },
              batchAllocations: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      })
    ),
    prisma.salesReturn?.findMany
      ? safeQuery(
          'salesReturns',
          prisma.salesReturn.findMany({
            include: {
              order: {
                include: {
                  customer: { select: { id: true, name: true, phone: true } },
                  items: { select: { productId: true, unitPrice: true, gstRate: true, subtotal: true, quantity: true } },
                },
              },
              items: {
                include: { product: { select: { id: true, code: true, name: true, cgst: true, sgst: true, igst: true } } },
              },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.customer?.findMany
      ? safeQuery(
          'customers',
          prisma.customer.findMany({
            select: { id: true, name: true, phone: true, gstin: true, customerType: true, creditLimit: true, status: true },
            orderBy: { name: 'asc' },
          })
        )
      : Promise.resolve([]),
    prisma.finishedProduct?.findMany
      ? safeQuery(
          'finishedProducts',
          prisma.finishedProduct.findMany({
            where: { deletedAt: null },
            select: {
              id: true,
              code: true,
              name: true,
              salePrice: true,
              totalCost: true,
              cgst: true,
              sgst: true,
              igst: true,
              specifications: true,
              unit: { select: { abbreviation: true, name: true } },
              category: { select: { name: true } },
              subcategory: { select: { name: true } },
            },
          })
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'stockLots',
          prisma.$queryRawUnsafe(`
            SELECT id, batch_id, product_id, product_batch_no,
                   initial_qty::float, remaining_qty::float, unit_cost::float
            FROM finished_product_stock_lots
            ORDER BY created_at ASC;
          `)
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'dayOutputs',
          prisma.$queryRawUnsafe(`
            SELECT batch_id, product_id, product_batch_no, actual_yield::float,
                   base_rm_cost::float, product_rm_cost::float,
                   allocated_labour_cost::float, allocated_eb_cost::float,
                   total_cost::float, unit_cost::float, product_rms
            FROM production_batch_day_outputs;
          `)
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'prodBatches',
          prisma.$queryRawUnsafe(`
            SELECT id, reference_no, batch_no, sub_total::float, grand_total::float,
                   labour_total_cost::float, eb_total_cost::float, overhead_amt::float
            FROM production_batches;
          `)
        )
      : Promise.resolve([]),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'prodRmLines',
          prisma.$queryRawUnsafe(`
            SELECT batch_id, raw_material_id, total_cost::float
            FROM production_batch_rm_line;
          `)
        )
      : Promise.resolve([]),
    prisma.rawMaterialPO?.findMany
      ? safeQuery(
          'posAll',
          prisma.rawMaterialPO.findMany({
            include: { supplier: { select: { name: true } } },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.inventoryBatch?.findMany
      ? safeQuery(
          'rmInvBatches',
          prisma.inventoryBatch.findMany({
            select: { id: true, batchNumber: true, poId: true, rawMaterialId: true, rawMaterialName: true },
          })
        )
      : Promise.resolve([]),
    prisma.productStockMovement?.findMany
      ? safeQuery(
          'allocMovements',
          prisma.productStockMovement.findMany({
            where: {
              type: { in: ['order_allocation', 'sale_delivery', 'sample_delivery'] },
              direction: -1,
            },
            select: { orderId: true, productId: true, quantity: true, batchId: true },
          })
        )
      : Promise.resolve([]),
    safeQuery(
      'deletedFileAudit',
      readDeletedOrderAuditRecords({ limit: 500, auditFilePath: deletedAuditFilePath }),
      { records: [], total: 0 }
    ),
  ]);

  // ── 1. RM Cost & Tax Rate Indexes ───────────────────────────────────────────
  const rmById = new Map();
  for (const m of rmInOutRes?.materials || []) {
    rmById.set(m.id, m);
  }
  const { byPoRm, byPo, byRmKey } = extractPoLineRateMap(posAllRaw || []);
  const rmInvBatchById = new Map();
  const rmInvBatchByNo = new Map();
  for (const ib of rmInvBatchesRaw || []) {
    rmInvBatchById.set(ib.id, ib);
    if (ib.batchNumber) rmInvBatchByNo.set(ib.batchNumber, ib);
  }

  const getRmExclRatio = (rmId, fallbackPct = 0) => {
    const m = rmById.get(rmId);
    const rwExcl = toNum(m?.rateWithoutTax);
    const rwIncl = toNum(m?.rateWithTax);
    if (rwExcl > 0 && rwIncl > 0) {
      return Math.min(1, rwExcl / rwIncl);
    }
    const pct = toNum(m?.gstPercentage ?? fallbackPct);
    return pct > 0 ? 1 / (1 + pct / 100) : 1;
  };

  // ── 2. Production Batch Tax Composition (Input RM GST vs Excl-Tax + Conversion Cost) ──
  const batchRmTaxAccumulator = new Map(); // batchId -> { rmWithTax, rmInputTax }
  for (const line of prodRmLinesRaw || []) {
    const bId = line.batch_id;
    if (!bId) continue;
    const costIncl = toNum(line.total_cost);
    if (costIncl <= 0) continue;
    const exclRatio = getRmExclRatio(line.raw_material_id);
    const inputTax = costIncl * (1 - exclRatio);
    const acc = batchRmTaxAccumulator.get(bId) || { rmWithTax: 0, rmInputTax: 0 };
    acc.rmWithTax += costIncl;
    acc.rmInputTax += inputTax;
    batchRmTaxAccumulator.set(bId, acc);
  }
  for (const out of dayOutputsRaw || []) {
    const bId = out.batch_id;
    if (!bId) continue;
    const pRms = Array.isArray(out.product_rms) ? out.product_rms : [];
    const acc = batchRmTaxAccumulator.get(bId) || { rmWithTax: 0, rmInputTax: 0 };
    for (const r of pRms) {
      const rmId = r.rawMaterialId || r.rmId;
      const lineCost = toNum(r.totalCost ?? r.cost);
      if (lineCost <= 0) continue;
      const exclRatio = getRmExclRatio(rmId);
      acc.rmWithTax += lineCost;
      acc.rmInputTax += lineCost * (1 - exclRatio);
    }
    batchRmTaxAccumulator.set(bId, acc);
  }

  const batchExclRatioMap = new Map(); // batchId -> fraction of unit_cost that is excl-GST
  for (const pb of prodBatchesRaw || []) {
    const grand = toNum(pb.grand_total);
    if (grand <= 0) {
      batchExclRatioMap.set(pb.id, 1);
      continue;
    }
    const acc = batchRmTaxAccumulator.get(pb.id);
    const rmInputTax = acc ? Math.min(grand, acc.rmInputTax) : 0;
    const exclPortion = Math.max(0, grand - rmInputTax);
    batchExclRatioMap.set(pb.id, Math.min(1, exclPortion / grand));
  }

  // ── 3. Finished Product Lot & Weighted-Avg Production Cost Indexes ──────────
  const lotById = new Map();
  const lotByBatchProd = new Map();
  const lotByProdBatchNo = new Map();
  const prodLotTotals = new Map(); // productId -> { qty, costWithTax, costExclTax }
  const depletedQueueByProd = new Map();

  for (const l of stockLotsRaw || []) {
    const uCost = toNum(l.unit_cost);
    const batchExclRatio = l.batch_id && batchExclRatioMap.has(l.batch_id) ? batchExclRatioMap.get(l.batch_id) : 1;
    const enrichedLot = { ...l, unit_cost: uCost, exclRatio: batchExclRatio };
    lotById.set(l.id, enrichedLot);
    if (l.batch_id && l.product_id && uCost > 0 && !lotByBatchProd.has(`${l.batch_id}::${l.product_id}`)) {
      lotByBatchProd.set(`${l.batch_id}::${l.product_id}`, enrichedLot);
    }
    if (l.product_batch_no && l.product_id && uCost > 0) {
      lotByProdBatchNo.set(`${l.product_batch_no}::${l.product_id}`, enrichedLot);
    }
    const initQty = toNum(l.initial_qty);
    const remQty = toNum(l.remaining_qty);
    if (l.product_id && initQty > 0 && uCost > 0) {
      const prev = prodLotTotals.get(l.product_id) || { qty: 0, costWithTax: 0, costExclTax: 0 };
      const cWith = initQty * uCost;
      prev.qty += initQty;
      prev.costWithTax += cWith;
      prev.costExclTax += cWith * batchExclRatio;
      prodLotTotals.set(l.product_id, prev);
    }
    const depleted = round4(Math.max(0, initQty - remQty));
    if (l.product_id && depleted > 0 && uCost > 0) {
      if (!depletedQueueByProd.has(l.product_id)) depletedQueueByProd.set(l.product_id, []);
      depletedQueueByProd.get(l.product_id).push({ remaining: depleted, unitCost: uCost, exclRatio: batchExclRatio });
    }
  }

  const dayOutTotals = new Map();
  for (const d of dayOutputsRaw || []) {
    const q = toNum(d.actual_yield);
    const tCost = toNum(d.total_cost);
    if (!d.product_id || q <= 0 || tCost <= 0) continue;
    const ratio = d.batch_id && batchExclRatioMap.has(d.batch_id) ? batchExclRatioMap.get(d.batch_id) : 1;
    const prev = dayOutTotals.get(d.product_id) || { qty: 0, costWithTax: 0, costExclTax: 0 };
    prev.qty += q;
    prev.costWithTax += tCost;
    prev.costExclTax += tCost * ratio;
    dayOutTotals.set(d.product_id, prev);
  }

  const fpById = new Map((finishedProductsRaw || []).map((fp) => [fp.id, fp]));

  const getProductFallbackUnitCost = (productId, fpObj = null) => {
    const lt = prodLotTotals.get(productId);
    if (lt && lt.qty > 0) {
      return {
        unitCostWithTax: lt.costWithTax / lt.qty,
        exclRatio: lt.costWithTax > 0 ? Math.min(1, lt.costExclTax / lt.costWithTax) : 1,
      };
    }
    const dt = dayOutTotals.get(productId);
    if (dt && dt.qty > 0) {
      return {
        unitCostWithTax: dt.costWithTax / dt.qty,
        exclRatio: dt.costWithTax > 0 ? Math.min(1, dt.costExclTax / dt.costWithTax) : 1,
      };
    }
    const masterCost = toNum((fpObj || fpById.get(productId))?.totalCost);
    return { unitCostWithTax: masterCost, exclRatio: 1 };
  };

  // Movement fallback lookup per orderId+productId
  const movAllocByOrderProd = new Map();
  for (const mv of allocMovementsRaw || []) {
    if (!mv.orderId || !mv.productId || !mv.batchId) continue;
    const lot = lotByBatchProd.get(`${mv.batchId}::${mv.productId}`);
    if (!lot || lot.unit_cost <= 0) continue;
    const key = `${mv.orderId}::${mv.productId}`;
    const q = toNum(mv.quantity);
    const prev = movAllocByOrderProd.get(key) || { qty: 0, costWithTax: 0, costExclTax: 0 };
    const cw = q * lot.unit_cost;
    prev.qty += q;
    prev.costWithTax += cw;
    prev.costExclTax += cw * lot.exclRatio;
    movAllocByOrderProd.set(key, prev);
  }

  // Resolve exact cost (costExclTax, costTaxAmt, costWithTax) for one CustomerOrderItem
  const resolveOrderItemCost = (ord, it, qty) => {
    const isRm = Boolean(it.rawMaterialId || it.isPackingCharge || it.itemType === 'RAW_MATERIAL');
    if (isRm) {
      const rmId = it.rawMaterialId;
      const m = rmById.get(rmId);
      const allocs = Array.isArray(it.batchAllocationsData) ? it.batchAllocationsData : [];
      if (allocs.length > 0) {
        let rmExcl = 0;
        let rmIncl = 0;
        let matched = false;
        for (const a of allocs) {
          const aq = toNum(a.quantity ?? a.quantityAllocated, qty);
          if (aq <= 0) continue;
          const ib = (a.batchId && rmInvBatchById.get(a.batchId)) || (a.batchNo && rmInvBatchByNo.get(a.batchNo));
          const targetRmId = rmId || ib?.rawMaterialId;
          const poRec = ib?.poId
            ? (byPoRm.get(`${ib.poId}::${targetRmId}`) || byPoRm.get(`${ib.poId}::${ib.rawMaterialName}`) || byPo.get(ib.poId))
            : null;
          if (poRec && poRec.unitIncl > 0) {
            rmExcl += aq * poRec.unitExcl;
            rmIncl += aq * poRec.unitIncl;
            matched = true;
          }
        }
        if (matched) {
          const cEx = round2(rmExcl);
          const cIn = round2(rmIncl);
          return {
            fifoUnitCost: qty > 0 ? round2(cIn / qty) : 0,
            costExclTax: cEx,
            costTaxAmt: round2(Math.max(0, cIn - cEx)),
            costWithTax: cIn,
          };
        }
      }
      const storedCost = toNum(it.cost);
      const exclRatio = getRmExclRatio(rmId, it.rawMaterial?.gstPercentage);
      if (storedCost > 0) {
        const cIn = round2(storedCost);
        const cEx = round2(cIn * exclRatio);
        return {
          fifoUnitCost: qty > 0 ? round2(cIn / qty) : 0,
          costExclTax: cEx,
          costTaxAmt: round2(Math.max(0, cIn - cEx)),
          costWithTax: cIn,
        };
      }
      const poLookup = rmId ? byRmKey.get(String(rmId).trim().toUpperCase()) : null;
      const uExcl = toNum(m?.rateWithoutTax ?? poLookup?.unitExcl ?? it.rawMaterial?.ratePerUnit);
      const uIncl = toNum(m?.rateWithTax ?? poLookup?.unitIncl ?? it.rawMaterial?.ratePerUnit);
      const cEx = round2(qty * uExcl);
      const cIn = round2(qty * uIncl);
      return {
        fifoUnitCost: round2(uIncl),
        costExclTax: cEx,
        costTaxAmt: round2(Math.max(0, cIn - cEx)),
        costWithTax: cIn,
      };
    }

    // Finished Product Item Cost Resolution
    const pid = it.productId;
    const jsonAllocs = Array.isArray(it.batchAllocationsData) ? it.batchAllocationsData : [];
    const relAllocs = Array.isArray(it.batchAllocations) ? it.batchAllocations : [];

    // Priority 1: Exact Lot/Batch allocation JSON on item
    if (jsonAllocs.length > 0 && pid) {
      let cWith = 0;
      let cExcl = 0;
      let resolvedQty = 0;
      for (const a of jsonAllocs) {
        const aq = toNum(a.quantity ?? a.quantityAllocated);
        if (aq <= 0) continue;
        const lot =
          (a.lotId && lotById.get(a.lotId)) ||
          (a.batchId && lotByBatchProd.get(`${a.batchId}::${pid}`)) ||
          (a.batchNo && lotByProdBatchNo.get(`${a.batchNo}::${pid}`));
        const explicitRate = toNum(a.unitCost ?? a.batchPurchaseRate);
        if (lot && lot.unit_cost > 0) {
          cWith += aq * lot.unit_cost;
          cExcl += aq * lot.unit_cost * lot.exclRatio;
          resolvedQty += aq;
        } else if (explicitRate > 0) {
          const rRatio = a.batchId && batchExclRatioMap.has(a.batchId) ? batchExclRatioMap.get(a.batchId) : 1;
          cWith += aq * explicitRate;
          cExcl += aq * explicitRate * rRatio;
          resolvedQty += aq;
        }
      }
      if (resolvedQty > 0 && cWith > 0) {
        const cIn = round2(cWith);
        const cEx = round2(cExcl);
        return {
          fifoUnitCost: round2(cIn / resolvedQty),
          costExclTax: cEx,
          costTaxAmt: round2(Math.max(0, cIn - cEx)),
          costWithTax: cIn,
        };
      }
    }

    // Priority 2: Relational OrderBatchAllocation records
    if (relAllocs.length > 0 && pid) {
      let cWith = 0;
      let cExcl = 0;
      let resolvedQty = 0;
      for (const a of relAllocs) {
        const aq = toNum(a.quantity);
        if (aq <= 0) continue;
        const lot =
          (a.batchId && lotByBatchProd.get(`${a.batchId}::${pid}`)) ||
          (a.batchNo && lotByProdBatchNo.get(`${a.batchNo}::${pid}`));
        if (lot && lot.unit_cost > 0) {
          cWith += aq * lot.unit_cost;
          cExcl += aq * lot.unit_cost * lot.exclRatio;
          resolvedQty += aq;
        }
      }
      if (resolvedQty > 0 && cWith > 0) {
        const cIn = round2(cWith);
        const cEx = round2(cExcl);
        return {
          fifoUnitCost: round2(cIn / resolvedQty),
          costExclTax: cEx,
          costTaxAmt: round2(Math.max(0, cIn - cEx)),
          costWithTax: cIn,
        };
      }
    }

    // Priority 3: ProductStockMovement allocation ledger
    if (pid) {
      const mvRec = movAllocByOrderProd.get(`${ord.id}::${pid}`);
      if (mvRec && mvRec.costWithTax > 0) {
        const cIn = round2(mvRec.costWithTax);
        const cEx = round2(mvRec.costExclTax);
        return {
          fifoUnitCost: mvRec.qty > 0 ? round2(cIn / mvRec.qty) : 0,
          costExclTax: cEx,
          costTaxAmt: round2(Math.max(0, cIn - cEx)),
          costWithTax: cIn,
        };
      }
    }

    // Priority 4: Explicit item.cost saved on DB row
    const fb = getProductFallbackUnitCost(pid, it.product);
    if (toNum(it.cost) > 0) {
      const cIn = round2(it.cost);
      const cEx = round2(cIn * fb.exclRatio);
      return {
        fifoUnitCost: qty > 0 ? round2(cIn / qty) : 0,
        costExclTax: cEx,
        costTaxAmt: round2(Math.max(0, cIn - cEx)),
        costWithTax: cIn,
      };
    }

    // Priority 5: Product weighted-average production lot / batch output / master cost
    const cIn = round2(qty * fb.unitCostWithTax);
    const cEx = round2(cIn * fb.exclRatio);
    return {
      fifoUnitCost: round2(fb.unitCostWithTax),
      costExclTax: cEx,
      costTaxAmt: round2(Math.max(0, cIn - cEx)),
      costWithTax: cIn,
    };
  };

  // ── 4. Parent -> Children Mapping & Date Filter ─────────────────────────────
  const childrenBySourceId = new Map();
  for (const ord of ordersAllRaw || []) {
    if (ord.sourceOrderId) {
      if (!childrenBySourceId.has(ord.sourceOrderId)) childrenBySourceId.set(ord.sourceOrderId, []);
      childrenBySourceId.get(ord.sourceOrderId).push(ord);
    }
  }

  const inDateScope = (dateInput) => {
    if (isAllTime) return true;
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return false;
    return d >= dateRange.startDate && d <= dateRange.endDate;
  };

  const ordersInScope = (ordersAllRaw || []).filter((ord) => inDateScope(ord.createdAt));

  // ── 5. Process All `/sales/list` Documents & Line Items ───────────────────────
  const documents = [];
  const sampleOrdersDetail = [];
  const lineItems = [];
  const productAggMap = new Map();
  const customerAggMap = new Map();
  const dailyTrendMap = new Map(); // YYYY-MM-DD -> { date, billingWithGst, billingExclGst, gstAmt, costWithTax, sampleCostWithTax, docs }

  for (const c of customersRaw || []) {
    customerAggMap.set(c.id, {
      id: c.id,
      name: c.name,
      phone: c.phone || '—',
      gstin: c.gstin || 'URP',
      customerType: c.customerType || 'RETAIL',
      creditLimit: round2(c.creditLimit),
      invoiceCount: 0,
      posCount: 0,
      salesOrderCount: 0,
      quotationCount: 0,
      sampleCount: 0,
      exclGst: 0,
      gstAmt: 0,
      withGst: 0,
      costExclTax: 0,
      costTaxAmt: 0,
      costWithTax: 0,
      sampleCostWithTax: 0,
      profitAmount: 0,
      marginPct: 0,
      paidAmount: 0,
      dueAmount: 0,
      waitingWithGst: 0,
      returnCount: 0,
      returnAmount: 0,
    });
  }

  for (const ord of ordersInScope) {
    const cls = classifySalesDocument(ord, childrenBySourceId);
    const items = Array.isArray(ord.items) ? ord.items : [];
    const docNo = ord.docNo || ord.referenceNo || 'ORDER';
    const customerName = ord.customer?.name || ord.customerName || (cls.isPos ? 'Walk-in Cash Customer' : 'Unregistered Client');
    const customerType = ord.customer?.customerType || 'RETAIL';
    const isPortal = ord.orderSource === 'CUSTOMER_PORTAL' || ord.orderMode === 'CUSTOMER_PORTAL';
    const parentDocNo = ord.sourceOrder?.docNo || ord.sourceOrder?.referenceNo || null;
    const childDoc = Array.isArray(ord.childOrders) && ord.childOrders.length > 0 ? ord.childOrders[0] : null;
    const childDocNo = childDoc ? (childDoc.docNo || childDoc.referenceNo) : null;

    let totalQty = 0;
    let productLineSubSum = 0;
    let packingLineSubSum = 0;
    let itemGstSum = 0;
    let ordCostExclTax = 0;
    let ordCostTaxAmt = 0;
    let ordCostWithTax = 0;
    let notionalExclGst = 0;
    let notionalGstAmt = 0;

    for (const it of items) {
      const qty = round4(it.quantity);
      const isPack = Boolean(it.isPackingCharge || it.is_packing_charge);
      const isRm = Boolean(it.rawMaterialId || isPack || it.itemType === 'RAW_MATERIAL');
      const fpMeta = it.productId ? (it.product || fpById.get(it.productId)) : null;
      const gstPct = it.gstRate !== undefined && it.gstRate !== null
        ? toNum(it.gstRate)
        : (isRm ? toNum(rmById.get(it.rawMaterialId)?.gstPercentage ?? it.rawMaterial?.gstPercentage ?? 0) : resolveProductGstRate(fpMeta));

      const unitPrice = round2(it.unitPrice);
      const lineSub = cls.isSample ? 0 : round2(toNum(it.subtotal) > 0 ? toNum(it.subtotal) : qty * unitPrice);
      const lineGst = cls.isSample ? 0 : round2(toNum(it.taxAmount) > 0 ? toNum(it.taxAmount) : (lineSub * gstPct) / 100);
      const lineWithGst = round2(lineSub + lineGst);

      if (!isPack) totalQty = round4(totalQty + qty);
      if (isPack) packingLineSubSum = round2(packingLineSubSum + lineSub);
      else productLineSubSum = round2(productLineSubSum + lineSub);
      itemGstSum = round2(itemGstSum + lineGst);

      const costRes = resolveOrderItemCost(ord, it, qty);
      ordCostExclTax = round2(ordCostExclTax + costRes.costExclTax);
      ordCostTaxAmt = round2(ordCostTaxAmt + costRes.costTaxAmt);
      ordCostWithTax = round2(ordCostWithTax + costRes.costWithTax);

      // Notional retail value if Sample Order
      const refRate = toNum(unitPrice > 0 ? unitPrice : (isRm ? rmById.get(it.rawMaterialId)?.ratePerUnit : fpMeta?.salePrice));
      const itemNotionalExcl = cls.isSample ? round2(qty * refRate) : lineSub;
      const itemNotionalGst = cls.isSample ? round2(itemNotionalExcl * (gstPct / 100)) : lineGst;
      notionalExclGst = round2(notionalExclGst + itemNotionalExcl);
      notionalGstAmt = round2(notionalGstAmt + itemNotionalGst);

      const itemCode = isRm
        ? (it.rawMaterial?.code || rmById.get(it.rawMaterialId)?.code || 'RM/PKG')
        : (fpMeta?.code || 'PROD');
      const itemName = it.productName || (isRm ? (it.rawMaterial?.name || 'Packing / RM') : (fpMeta?.name || 'Product'));
      const itemCat = isRm
        ? (it.rawMaterial?.category?.name || rmById.get(it.rawMaterialId)?.category || 'Packing / RM')
        : (fpMeta?.category?.name || 'Finished Product');
      const itemUom = it.uomName || (isRm ? it.rawMaterial?.unitId : (fpMeta?.unit?.abbreviation || fpMeta?.unit?.name || fpMeta?.uom?.abbreviation)) || 'pcs';
      const itemProfit = cls.isSample ? round2(-costRes.costWithTax) : round2(lineSub - costRes.costWithTax);
      const itemMarginPct = lineSub > 0 ? round2((itemProfit / lineSub) * 100) : 0;

      lineItems.push({
        id: it.id,
        orderId: ord.id,
        docNo,
        date: toIsoDate(ord.createdAt),
        type: cls.isSample ? 'Sample Order' : ord.type,
        classification: cls.classification,
        stageLabel: cls.stageLabel,
        status: ord.status,
        isDeleted: cls.isDeleted,
        isCancelled: cls.isCancelled,
        isSample: cls.isSample,
        customerName,
        itemType: isRm ? (isPack ? 'PACKING_RM' : 'RAW_MATERIAL') : 'PRODUCT',
        code: itemCode,
        name: itemName,
        category: itemCat,
        uom: itemUom,
        qty,
        saleRate: cls.isSample ? 0 : unitPrice,
        notionalRate: refRate,
        withoutGst: lineSub,
        gstPct,
        gstAmt: lineGst,
        withGst: lineWithGst,
        fifoUnitCost: costRes.fifoUnitCost,
        costExclTax: costRes.costExclTax,
        costTaxAmt: costRes.costTaxAmt,
        costWithTax: costRes.costWithTax,
        profitAmount: itemProfit,
        marginPct: itemMarginPct,
      });

      // Product & RM ranking aggregation across non-deleted, non-cancelled, non-superseded docs (plus Samples)
      const isSuperseded = cls.classification === 'INVOICED_SO' || cls.classification === 'CONVERTED_QT';
      if (!cls.isDeleted && !cls.isCancelled && !isSuperseded && !isPack) {
        const key = it.productId ? `P::${it.productId}` : `R::${it.rawMaterialId || itemName}`;
        const pAgg = productAggMap.get(key) || {
          id: it.productId || it.rawMaterialId || key,
          itemType: isRm ? 'RAW_MATERIAL' : 'PRODUCT',
          code: itemCode,
          name: itemName,
          category: itemCat,
          uom: itemUom,
          invoicedQty: 0,
          waitingQty: 0,
          sampleQty: 0,
          totalQty: 0,
          exclGst: 0,
          gstAmt: 0,
          withGst: 0,
          costExclTax: 0,
          costTaxAmt: 0,
          costWithTax: 0,
          sampleCostWithTax: 0,
          profitAmount: 0,
          marginPct: 0,
          docsCount: 0,
          _docSet: new Set(),
        };
        if (cls.isSample) {
          pAgg.sampleQty = round4(pAgg.sampleQty + qty);
          pAgg.sampleCostWithTax = round2(pAgg.sampleCostWithTax + costRes.costWithTax);
        } else if (cls.isInvoice) {
          pAgg.invoicedQty = round4(pAgg.invoicedQty + qty);
          pAgg.exclGst = round2(pAgg.exclGst + lineSub);
          pAgg.gstAmt = round2(pAgg.gstAmt + lineGst);
          pAgg.withGst = round2(pAgg.withGst + lineWithGst);
        } else {
          pAgg.waitingQty = round4(pAgg.waitingQty + qty);
        }
        pAgg.totalQty = round4(pAgg.invoicedQty + pAgg.waitingQty + pAgg.sampleQty);
        pAgg.costExclTax = round2(pAgg.costExclTax + (cls.isInvoice ? costRes.costExclTax : 0));
        pAgg.costTaxAmt = round2(pAgg.costTaxAmt + (cls.isInvoice ? costRes.costTaxAmt : 0));
        pAgg.costWithTax = round2(pAgg.costWithTax + (cls.isInvoice ? costRes.costWithTax : 0));
        pAgg.profitAmount = round2(pAgg.exclGst - pAgg.costWithTax - pAgg.sampleCostWithTax);
        pAgg.marginPct = pAgg.exclGst > 0 ? round2((pAgg.profitAmount / pAgg.exclGst) * 100) : 0;
        pAgg._docSet.add(docNo);
        pAgg.docsCount = pAgg._docSet.size;
        productAggMap.set(key, pAgg);
      }
    }

    const freight = cls.isSample ? 0 : round2(ord.freight);
    const headerPacking = cls.isSample ? 0 : round2(ord.packingCharges);
    const packingCharges = cls.isSample ? 0 : round2(Math.max(headerPacking, packingLineSubSum));
    const loadingCharges = cls.isSample ? 0 : round2(ord.loadingCharges);
    const otherCharges = cls.isSample ? 0 : round2(ord.otherCharges);
    const discountValue = cls.isSample ? 0 : round2(ord.discountValue || ord.invoiceDiscount);
    const cgst = cls.isSample ? 0 : round2(ord.cgst);
    const sgst = cls.isSample ? 0 : round2(ord.sgst);
    const igst = cls.isSample ? 0 : round2(ord.igst);
    const headerGst = round2(cgst + sgst + igst);
    const gstAmt = cls.isSample ? 0 : round2(headerGst > 0 ? headerGst : itemGstSum);
    const roundOff = cls.isSample ? 0 : round2(ord.roundOff);

    const extraPacking = Math.max(0, round2(packingCharges - packingLineSubSum));
    const rawSubtotal = round2(
      toNum(ord.totalSubtotal) > 0 ? toNum(ord.totalSubtotal) : round2(productLineSubSum + packingLineSubSum)
    );
    const preTaxCandidate = round2(rawSubtotal + freight + extraPacking + loadingCharges + otherCharges);
    const dbGrandTotal = cls.isSample
      ? 0
      : round2(toNum(ord.grandTotal) > 0 ? toNum(ord.grandTotal) : preTaxCandidate + gstAmt + roundOff);
    const exclGst = cls.isSample
      ? 0
      : (Math.abs(preTaxCandidate + gstAmt + roundOff - dbGrandTotal) <= 1.05
          ? preTaxCandidate
          : round2(Math.max(0, dbGrandTotal - gstAmt - roundOff)));
    const withGst = cls.isSample ? 0 : dbGrandTotal;

    const rawPaid = toNum(ord.amountPaid);
    const paidAmount = cls.isSample
      ? 0
      : (rawPaid > 0 ? round2(Math.min(withGst, rawPaid)) : (ord.paymentStatus === 'PAID' || cls.isPos ? withGst : 0));
    const dueAmount = cls.isSample ? 0 : round2(Math.max(0, withGst - paidAmount));

    const headerCostFallback = toNum(ord.totalCost);
    const costWithTax = ordCostWithTax > 0 ? ordCostWithTax : round2(headerCostFallback);
    const costExclTax = ordCostWithTax > 0 ? ordCostExclTax : round2(headerCostFallback);
    const costTaxAmt = round2(Math.max(0, costWithTax - costExclTax));

    const notionalWithGst = round2(notionalExclGst + notionalGstAmt);
    const profitAmount = cls.isSample ? round2(-costWithTax) : round2(exclGst - costWithTax);
    const marginPct = exclGst > 0 ? round2((profitAmount / exclGst) * 100) : 0;

    const docRow = {
      id: ord.id,
      docNo,
      referenceNo: ord.referenceNo || docNo,
      type: cls.isSample ? 'Sample Order' : ord.type,
      rawType: ord.type,
      classification: cls.classification,
      stageLabel: cls.stageLabel,
      docGroup: cls.docGroup,
      status: ord.status || 'Confirmed',
      orderMode: ord.orderMode || null,
      orderSource: isPortal ? 'CUSTOMER_PORTAL' : 'INTERNAL',
      isDeleted: cls.isDeleted,
      isCancelled: cls.isCancelled,
      isSample: cls.isSample,
      isInvoice: cls.isInvoice,
      isPos: cls.isPos,
      date: toIsoDate(ord.createdAt),
      deletedAt: toIsoDate(ord.deletedAt),
      deliveryDate: toIsoDate(ord.deliveryDate),
      customerId: ord.customerId || null,
      customerName,
      customerPhone: ord.customer?.phone || ord.customerPhone || '—',
      customerType,
      taxType: cls.isSample ? 'FREE_SAMPLE' : (igst > 0 ? 'INTER_STATE' : (gstAmt > 0 ? 'INTRA_STATE' : 'EXEMPT')),
      itemCount: items.length,
      totalQty,
      exclGst,
      cgst,
      sgst,
      igst,
      gstAmt,
      freight,
      packingCharges,
      loadingCharges,
      otherCharges,
      discountValue,
      roundOff,
      withGst,
      paidAmount,
      dueAmount,
      paymentStatus: cls.isSample
        ? 'FREE_SAMPLE'
        : String(ord.paymentStatus || (dueAmount <= 0.01 && withGst > 0 ? 'PAID' : 'PENDING')).toUpperCase(),
      paymentMode: ord.paymentMode || '—',
      costExclTax,
      costTaxAmt,
      costWithTax,
      profitAmount,
      marginPct,
      notionalExclGst: cls.isSample ? notionalExclGst : exclGst,
      notionalGstAmt: cls.isSample ? notionalGstAmt : gstAmt,
      notionalWithGst: cls.isSample ? notionalWithGst : withGst,
      parentDocNo,
      childDocNo,
    };

    documents.push(docRow);
    if (cls.isSample && !cls.isDeleted && !cls.isCancelled) {
      sampleOrdersDetail.push(docRow);
    }

    // Daily trend for active docs (Invoices/POS + Sample Cost)
    if (!cls.isDeleted && !cls.isCancelled && docRow.date) {
      const dayKey = docRow.date.slice(0, 10);
      const t = dailyTrendMap.get(dayKey) || {
        name: dayKey,
        exclGst: 0,
        gstAmt: 0,
        withGst: 0,
        costWithTax: 0,
        sampleCostWithTax: 0,
        docs: 0,
      };
      if (cls.isInvoice) {
        t.exclGst = round2(t.exclGst + exclGst);
        t.gstAmt = round2(t.gstAmt + gstAmt);
        t.withGst = round2(t.withGst + withGst);
        t.costWithTax = round2(t.costWithTax + costWithTax);
        t.docs += 1;
      } else if (cls.isSample) {
        t.sampleCostWithTax = round2(t.sampleCostWithTax + costWithTax);
        t.docs += 1;
      }
      dailyTrendMap.set(dayKey, t);
    }

    // Customer Rollup (Non-deleted, non-cancelled)
    if (!cls.isDeleted && !cls.isCancelled) {
      const cid = ord.customerId || `walkin::${customerName}`;
      if (!customerAggMap.has(cid)) {
        customerAggMap.set(cid, {
          id: ord.customerId || cid,
          name: customerName,
          phone: ord.customer?.phone || ord.customerPhone || '—',
          gstin: ord.customer?.gstin || ord.taxRegNo || 'URP',
          customerType,
          creditLimit: round2(ord.customer?.creditLimit),
          invoiceCount: 0,
          posCount: 0,
          salesOrderCount: 0,
          quotationCount: 0,
          sampleCount: 0,
          exclGst: 0,
          gstAmt: 0,
          withGst: 0,
          costExclTax: 0,
          costTaxAmt: 0,
          costWithTax: 0,
          sampleCostWithTax: 0,
          profitAmount: 0,
          marginPct: 0,
          paidAmount: 0,
          dueAmount: 0,
          waitingWithGst: 0,
          returnCount: 0,
          returnAmount: 0,
        });
      }
      const cAgg = customerAggMap.get(cid);
      if (cls.isSample) {
        cAgg.sampleCount += 1;
        cAgg.sampleCostWithTax = round2(cAgg.sampleCostWithTax + costWithTax);
      } else if (cls.isPos) {
        cAgg.posCount += 1;
        cAgg.exclGst = round2(cAgg.exclGst + exclGst);
        cAgg.gstAmt = round2(cAgg.gstAmt + gstAmt);
        cAgg.withGst = round2(cAgg.withGst + withGst);
        cAgg.costExclTax = round2(cAgg.costExclTax + costExclTax);
        cAgg.costTaxAmt = round2(cAgg.costTaxAmt + costTaxAmt);
        cAgg.costWithTax = round2(cAgg.costWithTax + costWithTax);
        cAgg.paidAmount = round2(cAgg.paidAmount + paidAmount);
        cAgg.dueAmount = round2(cAgg.dueAmount + dueAmount);
      } else if (cls.isInvoice) {
        cAgg.invoiceCount += 1;
        cAgg.exclGst = round2(cAgg.exclGst + exclGst);
        cAgg.gstAmt = round2(cAgg.gstAmt + gstAmt);
        cAgg.withGst = round2(cAgg.withGst + withGst);
        cAgg.costExclTax = round2(cAgg.costExclTax + costExclTax);
        cAgg.costTaxAmt = round2(cAgg.costTaxAmt + costTaxAmt);
        cAgg.costWithTax = round2(cAgg.costWithTax + costWithTax);
        cAgg.paidAmount = round2(cAgg.paidAmount + paidAmount);
        cAgg.dueAmount = round2(cAgg.dueAmount + dueAmount);
      } else if (cls.classification === 'WAITING_SALES_ORDER') {
        cAgg.salesOrderCount += 1;
        cAgg.waitingWithGst = round2(cAgg.waitingWithGst + withGst);
      } else if (cls.classification === 'INVOICED_SO') {
        cAgg.salesOrderCount += 1;
      } else if (cls.classification === 'WAITING_QUOTATION') {
        cAgg.quotationCount += 1;
        cAgg.waitingWithGst = round2(cAgg.waitingWithGst + withGst);
      } else if (cls.classification === 'CONVERTED_QT') {
        cAgg.quotationCount += 1;
      }
      cAgg.profitAmount = round2(cAgg.exclGst - cAgg.costWithTax - cAgg.sampleCostWithTax);
      cAgg.marginPct = cAgg.exclGst > 0 ? round2((cAgg.profitAmount / cAgg.exclGst) * 100) : 0;
    }
  }

  // ── 6. Sales Returns Processing ─────────────────────────────────────────────
  const returnsRows = [];
  let retQty = 0;
  let retExcl = 0;
  let retTax = 0;
  let retIncl = 0;
  let retRestockQty = 0;
  let retDamagedQty = 0;

  for (const r of salesReturnsRaw || []) {
    if (!inDateScope(r.createdAt)) continue;
    const items = Array.isArray(r.items) ? r.items : [];
    let calcExcl = 0;
    let calcTax = 0;
    let qSum = 0;

    for (const it of items) {
      const q = round4(it.quantity);
      const ordItem = r.order?.items?.find((oi) => oi.productId === it.productId);
      const uPrice = toNum(it.unitPrice) > 0 ? toNum(it.unitPrice) : (ordItem ? toNum(ordItem.unitPrice) : 0);
      const gstPct = ordItem
        ? toNum(ordItem.gstRate)
        : (toNum(it.product?.igst) || toNum(it.product?.cgst) + toNum(it.product?.sgst) || 5);
      const sub = round2(q * uPrice);
      const tx = round2(sub * (gstPct / 100));
      calcExcl = round2(calcExcl + sub);
      calcTax = round2(calcTax + tx);
      qSum = round4(qSum + q);
      if (String(it.condition || '').toUpperCase() === 'RESTOCKABLE' || String(it.condition || '').toUpperCase() === 'GOOD') {
        retRestockQty = round4(retRestockQty + q);
      } else {
        retDamagedQty = round4(retDamagedQty + q);
      }
    }

    const totalRefund = toNum(r.refundAmount) > 0 ? round2(r.refundAmount) : round2(calcExcl + calcTax);
    const exclTax = calcExcl > 0 && calcTax > 0 ? calcExcl : totalRefund;
    const tax = calcTax > 0 ? calcTax : round2(Math.max(0, totalRefund - exclTax));

    retQty = round4(retQty + qSum);
    retExcl = round2(retExcl + exclTax);
    retTax = round2(retTax + tax);
    retIncl = round2(retIncl + totalRefund);

    if (r.order?.customerId && customerAggMap.has(r.order.customerId)) {
      const ca = customerAggMap.get(r.order.customerId);
      ca.returnCount += 1;
      ca.returnAmount = round2(ca.returnAmount + totalRefund);
    }

    returnsRows.push({
      id: r.id,
      returnNo: r.returnNo || 'RET',
      orderId: r.invoiceId,
      invoiceDocNo: r.order?.docNo || r.order?.referenceNo || r.invoiceId || '—',
      customerName: r.order?.customer?.name || r.order?.customerName || 'Walk-in Client',
      reason: r.reason || '—',
      refundMethod: r.refundMethod || '—',
      status: r.status || 'Completed',
      quantity: qSum,
      exclTax,
      tax,
      withTax: totalRefund,
      date: toIsoDate(r.createdAt),
    });
  }

  // ── 7. Group Summaries & Deduplicated Active Pipeline Math ──────────────────
  const activeDocs = documents.filter((d) => !d.isDeleted && !d.isCancelled);
  const taxInvoiceDocs = activeDocs.filter((d) => d.classification === 'INVOICE');
  const posDocs = activeDocs.filter((d) => d.classification === 'POS');
  const invoiceAndPosDocs = activeDocs.filter((d) => d.isInvoice);
  const soOpenDocs = activeDocs.filter((d) => d.classification === 'WAITING_SALES_ORDER');
  const soInvoicedDocs = activeDocs.filter((d) => d.classification === 'INVOICED_SO');
  const soAllDocs = [...soOpenDocs, ...soInvoicedDocs];
  const qtOpenDocs = activeDocs.filter((d) => d.classification === 'WAITING_QUOTATION');
  const qtConvertedDocs = activeDocs.filter((d) => d.classification === 'CONVERTED_QT');
  const qtAllDocs = [...qtOpenDocs, ...qtConvertedDocs];
  const sampleDocs = activeDocs.filter((d) => d.isSample);
  const dbDeletedDocs = documents.filter((d) => d.isDeleted);
  const cancelledDocs = documents.filter((d) => d.isCancelled);

  // Deduplicate JSONL deleted records with DB soft-deleted records
  const seenDelIds = new Set(dbDeletedDocs.map((d) => d.id));
  const seenDelDocs = new Set(dbDeletedDocs.map((d) => d.docNo));
  const deletedAuditRecords = [...dbDeletedDocs.map((d) => ({
    auditId: `DB-DEL-${d.id.slice(0, 8)}`,
    source: 'DATABASE_SOFT_DELETE',
    orderId: d.id,
    docNo: d.docNo,
    documentType: d.type,
    customerName: d.customerName,
    date: d.date,
    deletedAt: d.deletedAt,
    qty: d.totalQty,
    exclGst: d.exclGst,
    gstAmt: d.gstAmt,
    withGst: d.withGst,
    costWithTax: d.costWithTax,
    deletedBy: 'Admin / ERP',
    reason: d.status || 'Soft deleted order',
  }))];

  for (const rec of deletedFileAuditRes?.records || []) {
    if (!inDateScope(rec.deletedAtIso || rec.recordSnapshot?.createdAt)) continue;
    if ((rec.orderId && seenDelIds.has(rec.orderId)) || (rec.docNo && seenDelDocs.has(rec.docNo))) continue;
    const snap = rec.recordSnapshot || {};
    const withGst = round2(rec.grandTotal ?? snap.grandTotal ?? 0);
    const gstAmt = round2(toNum(snap.cgst) + toNum(snap.sgst) + toNum(snap.igst));
    const exclGst = round2(Math.max(0, toNum(snap.totalSubtotal) > 0 ? toNum(snap.totalSubtotal) : withGst - gstAmt));
    deletedAuditRecords.push({
      auditId: rec.auditId,
      source: 'AUDIT_JSONL_FILE',
      orderId: rec.orderId,
      docNo: rec.docNo || rec.referenceNo || 'DEL',
      documentType: rec.documentType || snap.type || 'Order',
      customerName: rec.customerName || 'Customer',
      date: toIsoDate(snap.createdAt || rec.deletedAtIso),
      deletedAt: toIsoDate(rec.deletedAtIso),
      qty: toNum(rec.stockImpact?.waitingQtyRemoved),
      exclGst,
      gstAmt,
      withGst,
      costWithTax: round2(snap.totalCost),
      deletedBy: rec.deletedBy?.name || 'Admin',
      reason: rec.reason || 'Deleted via /sales/list',
    });
  }

  const taxInvSum = summarizeDocumentGroup(taxInvoiceDocs);
  const posSum = summarizeDocumentGroup(posDocs);
  const revOutSum = summarizeDocumentGroup(invoiceAndPosDocs);
  const soOpenSum = summarizeDocumentGroup(soOpenDocs);
  const soInvoicedSum = summarizeDocumentGroup(soInvoicedDocs);
  const soAllSum = summarizeDocumentGroup(soAllDocs);
  const qtOpenSum = summarizeDocumentGroup(qtOpenDocs);
  const qtConvertedSum = summarizeDocumentGroup(qtConvertedDocs);
  const qtAllSum = summarizeDocumentGroup(qtAllDocs);
  const sampleSum = summarizeDocumentGroup(sampleDocs);
  const delCancelSum = summarizeDocumentGroup([...dbDeletedDocs, ...cancelledDocs]);
  const activeNonSuperseded = [...invoiceAndPosDocs, ...soOpenDocs, ...qtOpenDocs, ...sampleDocs];
  const nonSupersededSum = summarizeDocumentGroup(activeNonSuperseded);

  const qtConversionRatePct = qtAllDocs.length > 0 ? round2((qtConvertedDocs.length / qtAllDocs.length) * 100) : 0;
  const soInvoicedRatePct = soAllDocs.length > 0 ? round2((soInvoicedDocs.length / soAllDocs.length) * 100) : 0;

  const portalDocs = activeDocs.filter((d) => d.orderSource === 'CUSTOMER_PORTAL');
  const internalDocs = activeDocs.filter((d) => d.orderSource !== 'CUSTOMER_PORTAL');
  const portalSum = summarizeDocumentGroup(portalDocs);
  const internalSum = summarizeDocumentGroup(internalDocs);

  const customerLeaderboard = [...customerAggMap.values()]
    .sort((a, b) => (b.withGst - a.withGst) || (b.waitingWithGst - a.waitingWithGst) || (b.sampleCostWithTax - a.sampleCostWithTax));

  const productSalesRanking = [...productAggMap.values()]
    .map(({ _docSet, ...rest }) => rest)
    .sort((a, b) => (b.withGst - a.withGst) || (b.totalQty - a.totalQty))
    .map((r, idx) => ({ rank: idx + 1, ...r }));

  const documentStageMatrix = [
    { stageKey: 'INVOICE', stageLabel: 'Tax Invoices (Stock OUT)', redirectType: 'Invoice', ...taxInvSum },
    { stageKey: 'POS', stageLabel: 'Retail POS Bills (Stock OUT)', redirectType: 'POS', ...posSum },
    { stageKey: 'SALES_ORDER_OPEN', stageLabel: 'Standard Sales Orders (Active / Waiting)', redirectType: 'Sales Order', ...soOpenSum },
    { stageKey: 'SALES_ORDER_CONVERTED', stageLabel: 'Standard Sales Orders (Invoiced)', redirectType: 'Sales Order', ...soInvoicedSum },
    { stageKey: 'QUOTATION_OPEN', stageLabel: 'Quotations (Open Pipeline)', redirectType: 'Quotation', ...qtOpenSum },
    { stageKey: 'QUOTATION_CONVERTED', stageLabel: 'Quotations (Converted to SO)', redirectType: 'Quotation', ...qtConvertedSum },
    { stageKey: 'SAMPLE_ORDER', stageLabel: 'Sample Orders (Free / Cost Impact)', redirectType: 'Sample Order', ...sampleSum },
    { stageKey: 'DELETED_CANCELLED', stageLabel: 'Deleted / Cancelled Documents', redirectType: 'ALL', ...delCancelSum },
  ];

  // ── 8. 9 Interactive Comparison & Analytics Chart Datasets ─────────────────
  const docTypeComparisonChart = documentStageMatrix
    .filter((m) => m.count > 0 || ['INVOICE', 'POS', 'SALES_ORDER_OPEN', 'QUOTATION_OPEN', 'SAMPLE_ORDER'].includes(m.stageKey))
    .map((m) => ({
      name: m.stageKey === 'INVOICE'
        ? 'Tax Invoice'
        : m.stageKey === 'POS'
          ? 'Retail POS'
          : m.stageKey === 'SALES_ORDER_OPEN'
            ? 'Active SO'
            : m.stageKey === 'SALES_ORDER_CONVERTED'
              ? 'Invoiced SO'
              : m.stageKey === 'QUOTATION_OPEN'
                ? 'Open QT'
                : m.stageKey === 'QUOTATION_CONVERTED'
                  ? 'Conv QT'
                  : m.stageKey === 'SAMPLE_ORDER'
                    ? 'Sample Ord'
                    : 'Deleted/Can',
      docs: m.count,
      exclGst: m.exclGst,
      gstAmt: m.gstAmt,
      withGst: m.withGst,
      costExclTax: m.costExclTax,
      costTaxAmt: m.costTaxAmt,
      costWithTax: m.costWithTax,
      profitAmount: m.profitAmount,
    }));

  const salesVsCostTaxComparison = [
    {
      name: 'Invoices & POS (Sales)',
      exclTax: revOutSum.exclGst,
      taxAmt: revOutSum.gstAmt,
      withTax: revOutSum.withGst,
    },
    {
      name: 'Invoices & POS (Cost)',
      exclTax: revOutSum.costExclTax,
      taxAmt: revOutSum.costTaxAmt,
      withTax: revOutSum.costWithTax,
    },
    {
      name: 'Active SO Pipeline',
      exclTax: soOpenSum.exclGst,
      taxAmt: soOpenSum.gstAmt,
      withTax: soOpenSum.withGst,
    },
    {
      name: 'Active SO Cost',
      exclTax: soOpenSum.costExclTax,
      taxAmt: soOpenSum.costTaxAmt,
      withTax: soOpenSum.costWithTax,
    },
    {
      name: 'Open Quotations',
      exclTax: qtOpenSum.exclGst,
      taxAmt: qtOpenSum.gstAmt,
      withTax: qtOpenSum.withGst,
    },
    {
      name: 'Sample Cost (Free)',
      exclTax: sampleSum.costExclTax,
      taxAmt: sampleSum.costTaxAmt,
      withTax: sampleSum.costWithTax,
    },
  ];

  const dailySalesTrendChart = [...dailyTrendMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  const pipelineFunnelChart = [
    { name: 'Quotations (All)', docs: qtAllSum.count, withGst: qtAllSum.withGst, costWithTax: qtAllSum.costWithTax },
    { name: 'Sales Orders (All)', docs: soAllSum.count, withGst: soAllSum.withGst, costWithTax: soAllSum.costWithTax },
    { name: 'Invoices & POS', docs: revOutSum.count, withGst: revOutSum.withGst, costWithTax: revOutSum.costWithTax },
    { name: 'Sample Orders', docs: sampleSum.count, withGst: sampleSum.notionalWithGst, costWithTax: sampleSum.costWithTax },
  ];

  const topProductsRevenueCostChart = productSalesRanking.slice(0, 12).map((p) => ({
    name: p.code && p.code !== '—' ? `${p.code} ${p.name}` : p.name,
    exclGst: p.exclGst,
    costWithTax: p.costWithTax,
    profitAmount: p.profitAmount,
    withGst: p.withGst,
  }));

  const topCustomersSalesChart = customerLeaderboard
    .filter((c) => c.withGst > 0 || c.waitingWithGst > 0 || c.sampleCostWithTax > 0)
    .slice(0, 12)
    .map((c) => ({
      name: c.name,
      paidAmount: c.paidAmount,
      dueAmount: c.dueAmount,
      costWithTax: c.costWithTax,
      withGst: c.withGst,
    }));

  const sampleItemsList = lineItems.filter((li) => li.isSample && !li.isDeleted && !li.isCancelled);
  const sampleCostByProductMap = new Map();
  for (const li of sampleItemsList) {
    const key = `${li.code}::${li.name}`;
    const prev = sampleCostByProductMap.get(key) || {
      name: li.code && li.code !== 'PROD' ? `${li.code} ${li.name}` : li.name,
      qty: 0,
      costExclTax: 0,
      costTaxAmt: 0,
      costWithTax: 0,
      notionalWithGst: 0,
    };
    prev.qty = round4(prev.qty + li.qty);
    prev.costExclTax = round2(prev.costExclTax + li.costExclTax);
    prev.costTaxAmt = round2(prev.costTaxAmt + li.costTaxAmt);
    prev.costWithTax = round2(prev.costWithTax + li.costWithTax);
    prev.notionalWithGst = round2(prev.notionalWithGst + round2(li.notionalRate * li.qty * (1 + li.gstPct / 100)));
    sampleCostByProductMap.set(key, prev);
  }
  const sampleCostBreakdownChart = [...sampleCostByProductMap.values()];

  const paymentStatusMixChart = ['PAID', 'PARTIAL', 'PENDING', 'FREE_SAMPLE'].map((st) => {
    const matching = activeDocs.filter((d) =>
      st === 'FREE_SAMPLE'
        ? d.isSample
        : (!d.isSample && (st === 'PENDING' ? (d.paymentStatus !== 'PAID' && d.paymentStatus !== 'PARTIAL') : d.paymentStatus === st))
    );
    const agg = summarizeDocumentGroup(matching);
    return {
      name: st === 'FREE_SAMPLE' ? 'Free Sample' : st,
      docs: agg.count,
      withGst: st === 'FREE_SAMPLE' ? agg.costWithTax : agg.withGst,
      paidAmount: agg.paidAmount,
      dueAmount: agg.dueAmount,
    };
  });

  const taxAndChannelMixChart = [
    {
      name: 'Intra-State (CGST+SGST)',
      docs: activeDocs.filter((d) => d.taxType === 'INTRA_STATE').length,
      exclGst: round2(activeDocs.filter((d) => d.taxType === 'INTRA_STATE').reduce((s, d) => s + d.exclGst, 0)),
      gstAmt: round2(activeDocs.filter((d) => d.taxType === 'INTRA_STATE').reduce((s, d) => s + d.gstAmt, 0)),
      withGst: round2(activeDocs.filter((d) => d.taxType === 'INTRA_STATE').reduce((s, d) => s + d.withGst, 0)),
    },
    {
      name: 'Inter-State (IGST)',
      docs: activeDocs.filter((d) => d.taxType === 'INTER_STATE').length,
      exclGst: round2(activeDocs.filter((d) => d.taxType === 'INTER_STATE').reduce((s, d) => s + d.exclGst, 0)),
      gstAmt: round2(activeDocs.filter((d) => d.taxType === 'INTER_STATE').reduce((s, d) => s + d.gstAmt, 0)),
      withGst: round2(activeDocs.filter((d) => d.taxType === 'INTER_STATE').reduce((s, d) => s + d.withGst, 0)),
    },
    {
      name: 'Internal ERP Channel',
      docs: internalSum.count,
      exclGst: internalSum.exclGst,
      gstAmt: internalSum.gstAmt,
      withGst: internalSum.withGst,
    },
    {
      name: 'Customer Portal Channel',
      docs: portalSum.count,
      exclGst: portalSum.exclGst,
      gstAmt: portalSum.gstAmt,
      withGst: portalSum.withGst,
    },
  ];

  const netExclAfterReturns = round2(revOutSum.exclGst - retExcl);
  const netGstAfterReturns = round2(revOutSum.gstAmt - retTax);
  const netWithGstAfterReturns = round2(revOutSum.withGst - retIncl);
  const netProfitAfterSampleAndReturns = round2(revOutSum.profitAmount - retExcl - sampleSum.costWithTax);

  return {
    snapshotTimestamp: fetchedAt,
    periodLabel: dateRange.label,
    periodPreset: dateRange.preset,
    periodDateRange: isAllTime
      ? 'All-Time Lifetime Sales, Cost, GST & Sample Audit'
      : `${dateRange.startDate.toISOString().slice(0, 10)} → ${dateRange.endDate.toISOString().slice(0, 10)}`,
    filterInfo: {
      preset: dateRange.preset,
      label: dateRange.label,
      startDate: dateRange.startDate.toISOString(),
      endDate: dateRange.endDate.toISOString(),
    },
    summary: {
      totalDocsCount: activeDocs.length,
      totalAllIncludingDeleted: documents.length,
      activeNonSuperseded: nonSupersededSum,
      invoices: taxInvSum,
      pos: posSum,
      invoicesAndPos: revOutSum,
      salesOrders: {
        all: soAllSum,
        open: soOpenSum,
        invoiced: soInvoicedSum,
        invoicedRatePct: soInvoicedRatePct,
      },
      quotations: {
        all: qtAllSum,
        open: qtOpenSum,
        converted: qtConvertedSum,
        conversionRatePct: qtConversionRatePct,
      },
      sampleOrders: {
        ...sampleSum,
        lineItemsCount: sampleItemsList.length,
      },
      returns: {
        count: returnsRows.length,
        qty: retQty,
        restockableQty: retRestockQty,
        damagedQty: retDamagedQty,
        exclTax: retExcl,
        tax: retTax,
        withTax: retIncl,
      },
      netRevenueAfterReturns: {
        exclGst: netExclAfterReturns,
        gstAmt: netGstAfterReturns,
        withGst: netWithGstAfterReturns,
        grossMarginPct: netExclAfterReturns > 0 ? round2((revOutSum.profitAmount / netExclAfterReturns) * 100) : 0,
        netProfitAfterSampleAndReturns,
      },
      deletedAndCancelled: {
        ...delCancelSum,
        dbDeletedCount: dbDeletedDocs.length,
        cancelledCount: cancelledDocs.length,
        auditFileRecordsCount: deletedAuditRecords.length,
      },
      portalVsInternal: {
        portal: portalSum,
        internal: internalSum,
      },
      customers: {
        totalRegistered: (customersRaw || []).length,
        activeOrdering: customerLeaderboard.filter(
          (c) => c.invoiceCount + c.posCount + c.salesOrderCount + c.quotationCount + c.sampleCount > 0
        ).length,
        b2bCount: customerLeaderboard.filter((c) => ['B2B', 'DISTRIBUTOR', 'WHOLESALE'].includes(c.customerType)).length,
        totalDue: round2(customerLeaderboard.reduce((s, c) => s + c.dueAmount, 0)),
      },
    },
    documentStageMatrix,
    documents,
    sampleOrdersDetail,
    sampleLineItems: sampleItemsList,
    lineItems,
    productSalesRanking,
    customers: customerLeaderboard,
    returns: returnsRows,
    deletedAuditRecords,
    charts: {
      docTypeComparison: docTypeComparisonChart,
      salesVsCostTaxComparison,
      dailySalesTrend: dailySalesTrendChart,
      pipelineFunnel: pipelineFunnelChart,
      topProductsRevenueCost: topProductsRevenueCostChart,
      topCustomersSales: topCustomersSalesChart,
      sampleCostBreakdown: sampleCostBreakdownChart,
      paymentStatusMix: paymentStatusMixChart,
      taxAndChannelMix: taxAndChannelMixChart,
    },
  };
}

module.exports = {
  buildSalesReports,
  classifySalesDocument,
  summarizeDocumentGroup,
};
