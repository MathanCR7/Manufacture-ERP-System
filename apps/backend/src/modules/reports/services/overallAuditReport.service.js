const { computeRmStockCore } = require('../../rawmaterial/rawmaterial.controller');
const { buildProductAuditReport } = require('./productAuditReport.service');
const {
  isInvoiceOrPosOrder,
  isSampleOrder,
  classifyWaitingOrder,
} = require('../../production/services/productStockQuery.service');
const { ensureCustomerOrderSourceColumn } = require('../../../database/migrations/ensure_customer_portal_schema');
const { buildMergedProductionUsageLines, classifyProductionUsageStatus, resolveNormalizedItemBaseQty } = require('../../../utils/rmProductionUsage');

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

function splitTaxByRatio(totalWithTax, ratioExcl = 1, gstPct = 0) {
  const withTax = round2(totalWithTax);
  let exclTax = withTax;
  if (ratioExcl > 0 && ratioExcl < 1) {
    exclTax = round2(withTax * ratioExcl);
  } else if (gstPct > 0) {
    exclTax = round2(withTax / (1 + gstPct / 100));
  }
  const tax = round2(Math.max(0, withTax - exclTax));
  return { exclTax, tax, withTax };
}

function extractPoLineRateMap(posAll = []) {
  const byPoRm = new Map();
  const byPo = new Map();
  const byRmKey = new Map();

  for (const po of posAll) {
    const isDeleted = Boolean(po.deletedAt) || String(po.status || '').toUpperCase() === 'DELETED';
    const items = Array.isArray(po.items) && po.items.length > 0
      ? po.items
      : [{
          id: po.rmId,
          rmId: po.rmId,
          name: po.name,
          quantity: po.quantity,
          unitPrice: toNum(po.quantity) > 0 ? toNum(po.subtotal) / toNum(po.quantity) : 0,
          subtotal: po.subtotal,
          gstPercentage: 0,
          gstApplicable: false,
        }];

    const poTaxTotal = toNum(po.orderTax) || (toNum(po.cgst) + toNum(po.sgst) + toNum(po.igst));
    const poSub = toNum(po.subtotal);
    const fallbackGstPct = poSub > 0 && poTaxTotal > 0 ? round2((poTaxTotal / poSub) * 100) : 0;

    for (const it of items) {
      const qty = toNum(it.quantity || po.quantity);
      const lineSub = toNum(it.subtotal || (qty * toNum(it.unitPrice)));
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
        poStatus: String(po.status || '').toUpperCase(),
        poDate: toIsoDate(po.createdAt),
        supplierName: po.supplier?.name || 'Supplier',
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

/**
 * Builds the complete enterprise-wide Overall Report payload across:
 * 1. Purchase Orders (active + deleted, all statuses, payment statuses, GST breakdowns)
 * 2. Raw Materials (IN, WIP, Production Used, Wastage, Adjustments, Resale, Current, Available + Lot PO-Rate Audit)
 * 3. Standard Production Batches (`/production/standard` costs, mixes, EB, labour, overheads, yield & efficiency)
 * 4. Finished Product Stock (`/reports/product-stock` reconciled metrics + lots)
 * 5. Sales & Returns (`/sales/list`, Invoices, POS, Quotations, SOs, Sample Orders, Returns, Customers, Cost & Profit)
 */
async function buildOverallAuditReport(
  prisma,
  { fetchedAt = new Date().toISOString(), rmInOutPayload = null } = {}
) {
  await ensureCustomerOrderSourceColumn().catch(() => {});

  const safeQuery = (label, promise, fallback = []) =>
    promise.catch((err) => {
      console.warn(`[overallAuditReport] ${label} failed:`, err?.message || err);
      return fallback;
    });

  // ── Execute Heavy Aggregate Modules + Core Loads in Clean Sequential Waves ──
  const rmInOutRes = rmInOutPayload
    ? rmInOutPayload
    : await safeQuery('computeRmStockCore', computeRmStockCore({ period: 'all' }), {
        summary: {},
        materials: [],
        allTransactions: [],
      });

  const productAudit = await safeQuery(
    'productAudit',
    buildProductAuditReport(prisma, { fetchedAt }),
    null
  );

  const [
    posAllRaw,
    poAuditDeletedRaw,
    rmCategoriesCount,
    rmWasteItemsRaw,
    rmAdjustmentsRaw,
    rmInvBatchesRaw,
    rmResaleItemsRaw,
  ] = await Promise.all([
    prisma.rawMaterialPO.findMany({
      include: {
        supplier: { select: { id: true, name: true, gstin: true, phone: true } },
        uom: { select: { abbreviation: true, name: true } },
        grnReceives: { select: { id: true, referenceNo: true, receivedDate: true } },
        purchaseReturns: { select: { id: true, returnQty: true, referenceNo: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    safeQuery(
      'poAuditDeleted',
      prisma.auditLog.findMany({
        where: {
          OR: [
            { action: { contains: 'PO_DELETE', mode: 'insensitive' } },
            { tableName: 'RawMaterialPO', action: { contains: 'DELETE', mode: 'insensitive' } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      })
    ),
    safeQuery('rmCategoryCount', prisma.rMCategory.count(), 0),
    safeQuery(
      'rmWasteItems',
      prisma.rMWasteItem.findMany({
        include: {
          waste: { select: { id: true, referenceNo: true, date: true, note: true, totalLoss: true } },
          rawMaterial: { select: { id: true, code: true, name: true, unitId: true, ratePerUnit: true } },
        },
        orderBy: { createdAt: 'desc' },
      })
    ),
    safeQuery(
      'rmAdjustments',
      prisma.rMStockAdjustment.findMany({
        include: {
          rawMaterial: { select: { id: true, code: true, name: true, unitId: true, ratePerUnit: true } },
          user: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      })
    ),
    safeQuery(
      'rmInventoryBatches',
      prisma.inventoryBatch.findMany({
        include: {
          po: { select: { id: true, referenceNo: true, createdAt: true, subtotal: true, cgst: true, sgst: true, igst: true, orderTax: true, grandTotal: true, items: true, supplier: { select: { name: true } } } },
          grn: { select: { id: true, referenceNo: true, receivedDate: true } },
          uom: { select: { abbreviation: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      })
    ),
    safeQuery(
      'rmResaleItems',
      prisma.customerOrderItem.findMany({
        where: { rawMaterialId: { not: null } },
        include: {
          order: {
            include: { customer: { select: { id: true, name: true, phone: true } } },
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
        },
        orderBy: { id: 'desc' },
      })
    ),
  ]);

  const [
    prodBatchesRaw,
    prodDayAggRaw,
    prodRmLineAggRaw,
    ordersAllRaw,
    salesReturnsRaw,
    customersRaw,
  ] = await Promise.all([
    safeQuery(
      'prodBatches',
      prisma.$queryRawUnsafe(`
        SELECT
          pb.id, pb.reference_no, pb.batch_no, pb.production_type, pb.status, pb.qc_status,
          pb.start_date, pb.complete_date, pb.created_at, pb.deleted_at, pb.is_finalized,
          pb.quantity::float, pb.good_quantity::float, pb.rejected_quantity::float, pb.scrap_quantity::float,
          pb.actual_output::float, pb.sub_total::float, pb.grand_total::float, pb.cost_per_unit::float,
          pb.labour_total_cost::float, pb.labour_count, pb.eb_total_cost::float, pb.eb_units_kwh::float,
          pb.overhead_amt::float, pb.wastage_amt::float,
          pb.merged_pre_evap_ml::float, pb.evaporation_rate_pct::float, pb.evaporation_loss_ml::float,
          pb.net_post_evap_mix_ml::float, pb.remaining_mix_balance_ml::float,
          p.code AS product_code, p.name AS product_name,
          bm.name AS base_name, pt.name AS template_name,
          u.name AS creator_name
        FROM production_batches pb
        LEFT JOIN products p ON p.id = pb.product_id
        LEFT JOIN base_master bm ON bm.id = pb.base_id
        LEFT JOIN production_templates pt ON pt.id = pb.template_id
        LEFT JOIN "User" u ON u.id = pb.created_by
        ORDER BY pb.start_date DESC, pb.created_at DESC;
      `)
    ),
    safeQuery(
      'prodDayAgg',
      prisma.$queryRawUnsafe(`
        SELECT
          batch_id,
          COUNT(*)::int AS day_count,
          COALESCE(SUM(base_rm_cost), 0)::float AS base_rm_cost,
          COALESCE(SUM(product_rm_cost), 0)::float AS product_rm_cost,
          COALESCE(SUM(eb_total_cost), 0)::float AS eb_total_cost,
          COALESCE(SUM(eb_units_kwh), 0)::float AS eb_units_kwh,
          COALESCE(SUM(labour_total_cost), 0)::float AS labour_total_cost,
          COALESCE(SUM(overhead_amt), 0)::float AS overhead_amt,
          COALESCE(SUM(day_grand_total), 0)::float AS day_grand_total,
          COALESCE(SUM(allocated_mix_ml), 0)::float AS allocated_mix_ml,
          COALESCE(SUM(waste_ml), 0)::float AS waste_ml,
          COALESCE(SUM(total_output_qty), 0)::float AS total_output_qty,
          COALESCE(SUM(total_rejected_qty), 0)::float AS total_rejected_qty
        FROM production_batch_days
        GROUP BY batch_id;
      `)
    ),
    safeQuery(
      'prodRmLineAgg',
      prisma.$queryRawUnsafe(`
        SELECT batch_id, COUNT(*)::int AS base_line_count,
               COALESCE(SUM(total_cost), 0)::float AS base_line_cost
        FROM production_batch_rm_line
        GROUP BY batch_id;
      `)
    ),
    safeQuery(
      'ordersAll',
      prisma.customerOrder.findMany({
        include: {
          customer: { select: { id: true, name: true, phone: true, gstin: true, creditLimit: true } },
          sourceOrder: { select: { id: true, docNo: true, referenceNo: true, type: true } },
          childOrders: {
            where: { deletedAt: null },
            select: { id: true, docNo: true, referenceNo: true, type: true, status: true },
          },
          items: {
            include: {
              product: { select: { id: true, code: true, name: true, salePrice: true, totalCost: true } },
              rawMaterial: { select: { id: true, code: true, name: true, unitId: true, ratePerUnit: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      })
    ),
    safeQuery(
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
    ),
    safeQuery(
      'customers',
      prisma.customer.findMany({
        select: { id: true, name: true, phone: true, gstin: true, creditLimit: true, status: true, createdAt: true },
        orderBy: { name: 'asc' },
      })
    ),
  ]);

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. PURCHASE ORDERS SECTION (Active + Deleted + All Statuses + Payment)
  // ═══════════════════════════════════════════════════════════════════════════
  const seenPoIds = new Set();
  const poRows = [];

  for (const po of posAllRaw || []) {
    seenPoIds.add(po.id);
    const itemsArr = Array.isArray(po.items) ? po.items : [];
    const itemSubtotalSum = itemsArr.reduce((s, it) => s + toNum(it.subtotal || toNum(it.quantity) * toNum(it.unitPrice)), 0);
    const itemTaxSum = itemsArr.reduce((s, it) => {
      const sub = toNum(it.subtotal || toNum(it.quantity) * toNum(it.unitPrice));
      const pct = toNum(it.gstPercentage ?? it.gstPercent ?? 0);
      const explicitTax = toNum(it.taxAmount || it.gstAmount || 0);
      return s + (explicitTax > 0 ? explicitTax : (it.gstApplicable !== false && pct > 0 ? (sub * pct) / 100 : 0));
    }, 0);

    const subtotal = round2(toNum(po.subtotal) > 0 ? toNum(po.subtotal) : itemSubtotalSum);
    const cgst = round2(po.cgst);
    const sgst = round2(po.sgst);
    const igst = round2(po.igst);
    const headerGst = round2(toNum(po.orderTax) > 0 ? toNum(po.orderTax) : (cgst + sgst + igst));
    const otherCharges = round2(toNum(po.otherCharges) + toNum(po.shipping) - toNum(po.discount));
    const grandTotal = round2(toNum(po.grandTotal) > 0 ? toNum(po.grandTotal) : toNum(po.amount));
    const tax = round2(
      headerGst > 0
        ? headerGst
        : (itemTaxSum > 0
            ? itemTaxSum
            : (subtotal > 0 && grandTotal >= subtotal + otherCharges ? grandTotal - subtotal - otherCharges : 0))
    );
    const exclTax = subtotal > 0 ? subtotal : round2(Math.max(0, grandTotal - tax - otherCharges));
    const explicitRoundOff = toNum(po.roundOff, NaN);
    const roundOff = Number.isFinite(explicitRoundOff)
      ? round2(explicitRoundOff)
      : round2(grandTotal - (exclTax + tax + otherCharges));

    const paidAmount = round2(po.paidAmount);
    const cappedPaid = round2(Math.min(paidAmount, grandTotal));
    const overpaid = round2(Math.max(0, paidAmount - grandTotal));
    const dueAmount = round2(Math.max(0, grandTotal - paidAmount));
    const isDeleted = Boolean(po.deletedAt) || String(po.status || '').toUpperCase() === 'DELETED';
    const poStatus = String(po.status || (isDeleted ? 'DELETED' : 'DRAFT')).toUpperCase();
    const paymentStatus = String(
      po.paymentStatus || (dueAmount <= 0.01 && grandTotal > 0 ? 'PAID' : paidAmount > 0 ? 'PARTIALLY_PAID' : 'UNPAID')
    ).toUpperCase();

    const itemNames = itemsArr.length > 0
      ? itemsArr.map((it) => it.name || po.name).filter(Boolean).join(', ')
      : (po.name || 'Raw Material');

    poRows.push({
      id: po.id,
      referenceNo: po.referenceNo || '—',
      date: toIsoDate(po.createdAt),
      expectedDelivery: toIsoDate(po.expectedDelivery),
      deletedAt: toIsoDate(po.deletedAt),
      isDeleted,
      supplierId: po.supplierId || null,
      supplierName: po.supplier?.name || 'Local / Unassigned Vendor',
      rmId: po.rmId,
      rmName: itemNames,
      itemCount: itemsArr.length || 1,
      quantity: round4(po.quantity),
      uom: po.uom?.abbreviation || po.uom?.name || 'unit',
      exclTax,
      cgst,
      sgst,
      igst,
      tax,
      otherCharges,
      roundOff,
      withTax: grandTotal,
      paidAmount,
      cappedPaid,
      overpaid,
      dueAmount,
      poStatus,
      deliveredStatus: String(po.deliveredStatus || 'PENDING').toUpperCase(),
      paymentStatus,
      supplierInvoiceNo: po.supplierInvoiceNo || null,
      grnCount: Array.isArray(po.grnReceives) ? po.grnReceives.length : 0,
      hasAttachment: Boolean(po.paymentImage || po.supplierInvoiceFile),
    });
  }

  // Fallback for hard-deleted POs recorded only in AuditLog
  for (const log of poAuditDeletedRaw || []) {
    if (!log.recordId || seenPoIds.has(log.recordId)) continue;
    const prev = log.oldValue && typeof log.oldValue === 'object' ? log.oldValue : {};
    const grandTotal = round2(prev.grandTotal ?? prev.amount ?? 0);
    const exclTax = round2(prev.subtotal ?? grandTotal);
    const tax = round2(toNum(prev.orderTax) || (toNum(prev.cgst) + toNum(prev.sgst) + toNum(prev.igst)));
    poRows.push({
      id: log.recordId,
      referenceNo: prev.referenceNo || `AUD-${String(log.recordId).slice(0, 8).toUpperCase()}`,
      date: toIsoDate(prev.createdAt || log.createdAt),
      expectedDelivery: null,
      deletedAt: toIsoDate(log.createdAt),
      isDeleted: true,
      supplierId: prev.supplierId || null,
      supplierName: prev.supplierName || 'Deleted PO (Audit Log)',
      rmId: prev.rmId || null,
      rmName: prev.name || 'Deleted PO Item',
      itemCount: Array.isArray(prev.items) ? prev.items.length || 1 : 1,
      quantity: round4(prev.quantity),
      uom: 'unit',
      exclTax,
      cgst: round2(prev.cgst),
      sgst: round2(prev.sgst),
      igst: round2(prev.igst),
      tax,
      otherCharges: round2(prev.otherCharges),
      roundOff: round2(grandTotal - (exclTax + tax + toNum(prev.otherCharges))),
      withTax: grandTotal,
      paidAmount: round2(prev.paidAmount),
      cappedPaid: round2(Math.min(toNum(prev.paidAmount), grandTotal)),
      overpaid: 0,
      dueAmount: round2(Math.max(0, grandTotal - toNum(prev.paidAmount))),
      poStatus: 'DELETED',
      deliveredStatus: 'DELETED',
      paymentStatus: String(prev.paymentStatus || 'UNPAID').toUpperCase(),
      supplierInvoiceNo: prev.supplierInvoiceNo || null,
      grnCount: 0,
      hasAttachment: false,
    });
  }

  const makePoBucket = (rows) => {
    const exclTax = round2(rows.reduce((s, r) => s + r.exclTax, 0));
    const cgst = round2(rows.reduce((s, r) => s + r.cgst, 0));
    const sgst = round2(rows.reduce((s, r) => s + r.sgst, 0));
    const igst = round2(rows.reduce((s, r) => s + r.igst, 0));
    const tax = round2(rows.reduce((s, r) => s + r.tax, 0));
    const otherCharges = round2(rows.reduce((s, r) => s + r.otherCharges, 0));
    const withTax = round2(rows.reduce((s, r) => s + r.withTax, 0));
    const roundOff = round2(withTax - (exclTax + tax + otherCharges));
    const rawPaid = round2(rows.reduce((s, r) => s + r.paidAmount, 0));
    const cappedPaid = round2(rows.reduce((s, r) => s + r.cappedPaid, 0));
    const overpaid = round2(rows.reduce((s, r) => s + r.overpaid, 0));
    const dueAmount = round2(rows.reduce((s, r) => s + r.dueAmount, 0));
    return {
      count: rows.length,
      exclTax,
      cgst,
      sgst,
      igst,
      tax,
      otherCharges,
      roundOff,
      withTax,
      rawPaid,
      cappedPaid,
      overpaid,
      dueAmount,
      paidCount: rows.filter((r) => r.paymentStatus === 'PAID').length,
      partialCount: rows.filter((r) => r.paymentStatus === 'PARTIALLY_PAID' || r.paymentStatus === 'PARTIAL').length,
      unpaidCount: rows.filter((r) => r.paymentStatus === 'UNPAID' || (r.dueAmount > 0.01 && r.paidAmount <= 0)).length,
    };
  };

  const activePoRows = poRows.filter((p) => !p.isDeleted);
  const deletedPoRows = poRows.filter((p) => p.isDeleted);

  const poStatusOrder = ['DRAFT', 'PENDING', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'APPROVED', 'DELETED'];
  const poStatusMap = new Map();
  for (const st of poStatusOrder) {
    poStatusMap.set(st, []);
  }
  for (const p of poRows) {
    const key = p.isDeleted ? 'DELETED' : (p.poStatus || 'PENDING');
    if (!poStatusMap.has(key)) poStatusMap.set(key, []);
    poStatusMap.get(key).push(p);
  }
  const byPoStatus = [...poStatusMap.entries()].map(([status, rows]) => {
    const b = makePoBucket(rows);
    return {
      status,
      count: b.count,
      exclTax: b.exclTax,
      tax: b.tax,
      otherCharges: b.otherCharges,
      withTax: b.withTax,
      paid: b.cappedPaid,
      due: b.dueAmount,
    };
  });

  const payStatusKeys = ['PAID', 'PARTIALLY_PAID', 'UNPAID'];
  const byPaymentStatus = payStatusKeys.map((ps) => {
    const matching = activePoRows.filter((p) => p.paymentStatus === ps);
    const b = makePoBucket(matching);
    const ratio = b.withTax > 0 ? b.exclTax / b.withTax : 1;
    const dueSplit = splitTaxByRatio(b.dueAmount, ratio);
    const paidSplit = splitTaxByRatio(b.cappedPaid, ratio);
    return {
      paymentStatus: ps,
      count: b.count,
      exclTax: b.exclTax,
      tax: b.tax,
      withTax: b.withTax,
      paid: b.cappedPaid,
      paidExclTax: paidSplit.exclTax,
      paidTax: paidSplit.tax,
      due: b.dueAmount,
      dueExclTax: dueSplit.exclTax,
      dueTax: dueSplit.tax,
    };
  });

  const purchaseOrdersSection = {
    summary: {
      activeCount: activePoRows.length,
      deletedCount: deletedPoRows.length,
      totalCount: poRows.length,
      active: makePoBucket(activePoRows),
      deleted: makePoBucket(deletedPoRows),
      combined: makePoBucket(poRows),
      byPoStatus,
      byPaymentStatus,
    },
    orders: poRows,
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. RAW MATERIALS SECTION (IN, WIP, Prod Used, Waste, Adj, Resale, Available, Current + Lot-PO Audit)
  // ═══════════════════════════════════════════════════════════════════════════
  const rmMats = Array.isArray(rmInOutRes?.materials) ? rmInOutRes.materials : [];
  const rmTxns = Array.isArray(rmInOutRes?.allTransactions) ? rmInOutRes.allTransactions : [];
  const rmById = new Map(rmMats.map((m) => [m.id, m]));
  const rmByCode = new Map(rmMats.map((m) => [String(m.code || '').toUpperCase(), m]));
  const { byPoRm, byPo, byRmKey } = extractPoLineRateMap(posAllRaw || []);
  const orderFullById = new Map((ordersAllRaw || []).map((o) => [o.id, o]));

  // Build exact buckets across all RMs using valuationBreakdown & PO-derived tax rates
  let rmInQty = 0; let rmInExcl = 0; let rmInTax = 0; let rmInIncl = 0;
  let rmWipQty = 0; let rmWipExcl = 0; let rmWipTax = 0; let rmWipIncl = 0;
  let rmOutQtyTotal = 0;
  let rmCurrentQty = 0; let rmCurrentExcl = 0; let rmCurrentTax = 0; let rmCurrentIncl = 0;
  let rmAvailQty = 0; let rmAvailExcl = 0; let rmAvailTax = 0; let rmAvailIncl = 0;
  let activeStockRmCount = 0;
  let zeroStockRmCount = 0;
  let lowStockRmCount = 0;

  // Per-RM OUT split map from allTransactions (to separate PROD_USAGE vs WASTE vs ADJ vs RESALE vs PR)
  const rmProdUsedQtyMap = new Map();
  const rmProdUsedBatchMap = new Map(); // rmId -> Set(batchNo)
  for (const tx of rmTxns) {
    const rid = tx.rawMaterialId;
    if (!rid) continue;
    if (tx.type === 'PROD_USAGE') {
      rmProdUsedQtyMap.set(rid, (rmProdUsedQtyMap.get(rid) || 0) + toNum(tx.quantity));
      if (!rmProdUsedBatchMap.has(rid)) rmProdUsedBatchMap.set(rid, new Set());
      if (tx.productionNo || tx.referenceNo) {
        rmProdUsedBatchMap.get(rid).add(tx.productionNo || tx.referenceNo);
      }
    }
  }

  let rmProdUsedQty = 0; let rmProdUsedExcl = 0; let rmProdUsedTax = 0; let rmProdUsedIncl = 0;
  let rmReturnQty = 0; let rmReturnExcl = 0; let rmReturnTax = 0; let rmReturnIncl = 0;

  for (const tx of rmTxns) {
    if (tx.type === 'PURCHASE_RETURN' || tx.type === 'RETURN') {
      const m = rmById.get(tx.rawMaterialId);
      const q = toNum(tx.quantity);
      const unitExcl = toNum(m?.rateWithoutTax ?? m?.masterStandardRate);
      const unitIncl = toNum(m?.rateWithTax ?? unitExcl);
      rmReturnQty = round4(rmReturnQty + q);
      rmReturnExcl = round2(rmReturnExcl + q * unitExcl);
      rmReturnIncl = round2(rmReturnIncl + q * unitIncl);
      rmReturnTax = round2(rmReturnIncl - rmReturnExcl);
    }
  }

  const rmLedgerRows = [];

  for (const m of rmMats) {
    const vb = m.valuationBreakdown || {};
    const cur = round4(m.currentStock);
    const wip = round4(m.inProgressStock);
    const avail = round4(m.availableStock);
    const inQ = round4(m.periodInQty ?? vb.purchased?.qty);
    const outQ = round4(m.periodOutQty ?? vb.consumed?.qty);
    const rateExcl = toNum(m.rateWithoutTax ?? m.baseRate ?? m.masterStandardRate);
    const rateIncl = toNum(m.rateWithTax ?? m.ratePerUnit ?? rateExcl);
    const gstPct = toNum(m.gstPercentage);

    if (cur > 0) activeStockRmCount += 1;
    else zeroStockRmCount += 1;
    if (m.status === 'LOW_STOCK') lowStockRmCount += 1;

    rmInQty = round4(rmInQty + inQ);
    const inEx = round2(vb.purchased?.withoutTax ?? inQ * rateExcl);
    const inInc = round2(vb.purchased?.total ?? inQ * rateIncl);
    const inTx = round2(vb.purchased?.tax ?? Math.max(0, inInc - inEx));
    rmInExcl = round2(rmInExcl + inEx);
    rmInTax = round2(rmInTax + inTx);
    rmInIncl = round2(rmInIncl + inInc);

    rmCurrentQty = round4(rmCurrentQty + cur);
    const cEx = round2(m.valueWithoutTax ?? vb.closing?.withoutTax ?? cur * rateExcl);
    const cInc = round2(m.valueWithTax ?? vb.closing?.total ?? cur * rateIncl);
    const cTx = round2(m.taxValue ?? vb.closing?.tax ?? Math.max(0, cInc - cEx));
    rmCurrentExcl = round2(rmCurrentExcl + cEx);
    rmCurrentTax = round2(rmCurrentTax + cTx);
    rmCurrentIncl = round2(rmCurrentIncl + cInc);

    rmAvailQty = round4(rmAvailQty + avail);
    const aEx = cur > 0 ? round2(vb.available?.withoutTax ?? cEx * Math.min(1, avail / cur)) : 0;
    const aInc = cur > 0 ? round2(vb.available?.total ?? cInc * Math.min(1, avail / cur)) : 0;
    const aTx = cur > 0 ? round2(vb.available?.tax ?? Math.max(0, aInc - aEx)) : 0;
    rmAvailExcl = round2(rmAvailExcl + aEx);
    rmAvailTax = round2(rmAvailTax + aTx);
    rmAvailIncl = round2(rmAvailIncl + aInc);

    rmWipQty = round4(rmWipQty + wip);
    const wEx = wip > 0 ? round2(cur > 0 ? Math.max(0, cEx - aEx) : wip * rateExcl) : 0;
    const wInc = wip > 0 ? round2(cur > 0 ? Math.max(0, cInc - aInc) : wip * rateIncl) : 0;
    const wTx = round2(Math.max(0, wInc - wEx));
    rmWipExcl = round2(rmWipExcl + wEx);
    rmWipTax = round2(rmWipTax + wTx);
    rmWipIncl = round2(rmWipIncl + wInc);

    rmOutQtyTotal = round4(rmOutQtyTotal + outQ);

    const pUsedQ = round4(rmProdUsedQtyMap.get(m.id) || 0);
    const outConsumedExcl = toNum(vb.consumed?.withoutTax);
    const outConsumedIncl = toNum(vb.consumed?.total);
    const pRatio = outQ > 0 && pUsedQ > 0 ? Math.min(1, pUsedQ / outQ) : 0;
    const pEx = pUsedQ > 0
      ? (outConsumedExcl > 0 ? round2(outConsumedExcl * pRatio) : round2(pUsedQ * rateExcl))
      : 0;
    const pInc = pUsedQ > 0
      ? (outConsumedIncl > 0 ? round2(outConsumedIncl * pRatio) : round2(pUsedQ * rateIncl))
      : 0;
    const pTx = round2(Math.max(0, pInc - pEx));

    rmProdUsedQty = round4(rmProdUsedQty + pUsedQ);
    rmProdUsedExcl = round2(rmProdUsedExcl + pEx);
    rmProdUsedTax = round2(rmProdUsedTax + pTx);
    rmProdUsedIncl = round2(rmProdUsedIncl + pInc);

    rmLedgerRows.push({
      id: m.id,
      code: m.code,
      name: m.name,
      category: m.category || 'Uncategorised',
      uom: m.uom,
      inQty: inQ,
      wipQty: wip,
      prodUsedQty: pUsedQ,
      outQty: outQ,
      availableQty: avail,
      currentQty: cur,
      rateExclTax: round2(rateExcl),
      rateWithTax: round2(rateIncl),
      gstPct,
      inExclTax: inEx,
      inTax: inTx,
      inWithTax: inInc,
      currentExclTax: cEx,
      currentTax: cTx,
      currentWithTax: cInc,
      prodExclTax: pEx,
      prodTax: pTx,
      prodWithTax: pInc,
    });
  }

  // Wastage breakdown
  let rmWasteQty = 0; let rmWasteExcl = 0; let rmWasteTax = 0; let rmWasteIncl = 0;
  const rmWasteRows = (rmWasteItemsRaw || []).map((w) => {
    const m = rmById.get(w.rawMaterialId);
    const q = round4(w.quantity);
    const uExcl = toNum(m?.rateWithoutTax ?? w.rawMaterial?.ratePerUnit);
    const uIncl = toNum(m?.rateWithTax ?? uExcl);
    const exclTax = round2(q * uExcl);
    const withTax = round2(q * uIncl);
    const tax = round2(Math.max(0, withTax - exclTax));
    rmWasteQty = round4(rmWasteQty + q);
    rmWasteExcl = round2(rmWasteExcl + exclTax);
    rmWasteTax = round2(rmWasteTax + tax);
    rmWasteIncl = round2(rmWasteIncl + withTax);
    return {
      id: w.id,
      referenceNo: w.waste?.referenceNo || 'WASTE',
      date: toIsoDate(w.waste?.date || w.createdAt),
      rawMaterialId: w.rawMaterialId,
      code: w.rawMaterial?.code || m?.code || '—',
      name: w.rawMaterial?.name || m?.name || 'Raw Material',
      uom: w.rawMaterial?.unitId || m?.uom || 'unit',
      quantity: q,
      exclTax,
      tax,
      withTax,
      remarks: w.remarks || w.waste?.note || '—',
    };
  });

  // Adjustments breakdown (excluding auto invoice resale mirror entries)
  let rmAdjAddQty = 0; let rmAdjSubQty = 0;
  let rmAdjNetQty = 0; let rmAdjExcl = 0; let rmAdjTax = 0; let rmAdjIncl = 0;
  const rmAdjRows = [];
  for (const adj of rmAdjustmentsRaw || []) {
    const notesLower = String(adj.notes || '').toLowerCase();
    if (notesLower.includes('sold / dispatched in') || notesLower.includes('sold/dispatched in')) {
      continue;
    }
    const m = rmById.get(adj.rawMaterialId);
    const q = Math.abs(round4(adj.quantity));
    const isAdd = String(adj.type || '').toUpperCase().includes('ADD');
    const sign = isAdd ? 1 : -1;
    const uExcl = toNum(m?.rateWithoutTax ?? adj.rawMaterial?.ratePerUnit);
    const uIncl = toNum(m?.rateWithTax ?? uExcl);
    const exclTax = round2(q * uExcl);
    const withTax = round2(q * uIncl);
    const tax = round2(Math.max(0, withTax - exclTax));

    if (isAdd) rmAdjAddQty = round4(rmAdjAddQty + q);
    else rmAdjSubQty = round4(rmAdjSubQty + q);

    rmAdjNetQty = round4(rmAdjNetQty + sign * q);
    rmAdjExcl = round2(rmAdjExcl + sign * exclTax);
    rmAdjTax = round2(rmAdjTax + sign * tax);
    rmAdjIncl = round2(rmAdjIncl + sign * withTax);

    rmAdjRows.push({
      id: adj.id,
      date: toIsoDate(adj.createdAt),
      rawMaterialId: adj.rawMaterialId,
      code: adj.rawMaterial?.code || m?.code || '—',
      name: adj.rawMaterial?.name || m?.name || 'Raw Material',
      uom: adj.rawMaterial?.unitId || m?.uom || 'unit',
      type: isAdd ? 'ADDITION' : 'SUBTRACTION',
      quantity: q,
      exclTax,
      tax,
      withTax,
      notes: adj.notes || '—',
      createdBy: adj.user?.name || 'Supervisor',
    });
  }

  // Raw Material Direct Resale / Packing billed via `/sales/order`
  let rmResaleOutQty = 0;
  let rmResaleCostExcl = 0; let rmResaleCostTax = 0; let rmResaleCostIncl = 0;
  let rmResaleSaleExcl = 0; let rmResaleSaleTax = 0; let rmResaleSaleIncl = 0;
  let rmResaleWaitingQty = 0; let rmResaleWaitingWithTax = 0;
  const rmResaleRows = [];

  for (const it of rmResaleItemsRaw || []) {
    const ord = orderFullById.get(it.orderId) || it.order;
    if (!ord || ord.deletedAt) continue;
    const isCancelled = String(ord.status || '').toLowerCase() === 'cancelled';
    const isDraft = String(ord.status || '').toLowerCase() === 'draft';
    if (isCancelled || isDraft) continue;

    const m = rmById.get(it.rawMaterialId);
    const qty = round4(it.quantity);
    const isSample = isSampleOrder(ord);
    const isInv = isInvoiceOrPosOrder(ord) && !isSample;
    const waitStage = (!isInv && !isSample) ? classifyWaitingOrder(ord) : null;
    const stage = isInv ? 'INVOICED' : isSample ? 'SAMPLE_OUT' : (waitStage ? 'WAITING' : 'CONVERTED');

    const saleUnitPrice = toNum(it.unitPrice);
    const saleExcl = isSample ? 0 : round2(toNum(it.subtotal) || qty * saleUnitPrice);
    const gstPct = toNum(it.gstRate ?? it.gstPercentage ?? m?.gstPercentage ?? 0);
    const saleTax = isSample ? 0 : round2(saleExcl * (gstPct / 100));
    const saleIncl = isSample ? 0 : round2(saleExcl + saleTax);

    const poUnitExcl = toNum(m?.rateWithoutTax ?? it.rawMaterial?.ratePerUnit);
    const poUnitIncl = toNum(m?.rateWithTax ?? poUnitExcl);
    const costExcl = round2(qty * poUnitExcl);
    const costIncl = round2(qty * poUnitIncl);
    const costTax = round2(Math.max(0, costIncl - costExcl));

    if (isInv || isSample) {
      rmResaleOutQty = round4(rmResaleOutQty + qty);
      rmResaleCostExcl = round2(rmResaleCostExcl + costExcl);
      rmResaleCostTax = round2(rmResaleCostTax + costTax);
      rmResaleCostIncl = round2(rmResaleCostIncl + costIncl);
      rmResaleSaleExcl = round2(rmResaleSaleExcl + saleExcl);
      rmResaleSaleTax = round2(rmResaleSaleTax + saleTax);
      rmResaleSaleIncl = round2(rmResaleSaleIncl + saleIncl);
    } else if (stage === 'WAITING') {
      rmResaleWaitingQty = round4(rmResaleWaitingQty + qty);
      rmResaleWaitingWithTax = round2(rmResaleWaitingWithTax + saleIncl);
    }

    rmResaleRows.push({
      id: it.id,
      orderId: ord.id,
      docNo: ord.docNo || ord.referenceNo || 'ORD',
      orderType: isSample ? 'Sample Order' : ord.type,
      stage,
      status: ord.status,
      isInvoiced: isInv,
      isSample,
      date: toIsoDate(ord.createdAt),
      customerName: ord.customer?.name || ord.customerName || 'Customer',
      rawMaterialId: it.rawMaterialId,
      code: it.rawMaterial?.code || m?.code || '—',
      name: it.rawMaterial?.name || m?.name || 'Raw Material',
      uom: it.uomName || it.rawMaterial?.unitId || m?.uom || 'unit',
      quantity: qty,
      costExclTax: costExcl,
      costTax,
      costWithTax: costIncl,
      saleExclTax: saleExcl,
      saleTax,
      saleWithTax: saleIncl,
      profit: round2(saleExcl - costExcl),
    });
  }

  // Lot-Wise Used Cost Table fetching Purchased PO Rate (Without Tax, GST Tax, With Tax)
  const lotUsageRows = [];
  const coveredPoLotKeys = new Set();

  for (const ib of rmInvBatchesRaw || []) {
    const m = rmById.get(ib.rawMaterialId);
    if (!m && !ib.rawMaterialName) continue;

    const origQty = round4(ib.receivedQty);
    const remQty = round4(Math.max(0, toNum(ib.netQty)));
    const usedQty = round4(Math.max(0, origQty - remQty));
    if (origQty <= 0 && usedQty <= 0 && remQty <= 0) continue;

    const matchedPoRate = ib.poId
      ? (byPoRm.get(`${ib.poId}::${ib.rawMaterialId}`) ||
         (m?.code ? byPoRm.get(`${ib.poId}::${m.code}`) : null) ||
         byPo.get(ib.poId))
      : null;

    const unitExcl = matchedPoRate ? matchedPoRate.unitExcl : toNum(m?.rateWithoutTax ?? m?.masterStandardRate);
    const gstPct = matchedPoRate ? matchedPoRate.gstPct : toNum(m?.gstPercentage);
    const unitTax = matchedPoRate ? matchedPoRate.unitTax : Math.max(0, toNum(m?.rateWithTax) - unitExcl);
    const unitIncl = matchedPoRate ? matchedPoRate.unitIncl : toNum(m?.rateWithTax ?? unitExcl + unitTax);

    const usedExclTax = round2(usedQty * unitExcl);
    const usedTax = round2(usedQty * unitTax);
    const usedWithTax = round2(usedExclTax + usedTax);

    const remExclTax = round2(remQty * unitExcl);
    const remTax = round2(remQty * unitTax);
    const remWithTax = round2(remExclTax + remTax);

    if (ib.poId && m?.id) coveredPoLotKeys.add(`${ib.poId}::${m.id}`);

    const batchSet = m?.id ? rmProdUsedBatchMap.get(m.id) : null;

    lotUsageRows.push({
      id: ib.id,
      lotNumber: ib.batchNumber || '—',
      rawMaterialId: ib.rawMaterialId,
      code: m?.code || '—',
      name: ib.rawMaterialName || m?.name || 'Raw Material',
      category: m?.category || 'Uncategorised',
      uom: ib.uom?.abbreviation || ib.uom?.name || m?.uom || 'unit',
      poId: ib.poId || null,
      poRef: ib.po?.referenceNo || matchedPoRate?.poRef || 'Direct / Opening',
      poDate: toIsoDate(ib.po?.createdAt || ib.createdAt),
      grnRef: ib.grn?.referenceNo || null,
      supplierName: ib.po?.supplier?.name || matchedPoRate?.supplierName || '—',
      expiryDate: toIsoDate(ib.expiryDate),
      purchasedQty: origQty,
      usedQty,
      remainingQty: remQty,
      unitExclTax: round4(unitExcl),
      unitTax: round4(unitTax),
      unitWithTax: round4(unitIncl),
      gstPct: round2(gstPct),
      usedExclTax,
      usedTax,
      usedWithTax,
      remExclTax,
      remTax,
      remWithTax,
      usedInBatches: batchSet ? [...batchSet].slice(0, 5).join(', ') : '—',
      status: remQty <= 0 ? 'DEPLETED' : (usedQty > 0 ? 'PARTIAL_USED' : 'UNUSED'),
    });
  }

  // Fill any consumed FIFO PO lots that were tracked directly on PO without an InventoryBatch row
  for (const m of rmMats) {
    for (const poLot of Array.isArray(m.allPurchaseOrders) ? m.allPurchaseOrders : []) {
      const k = `${poLot.poId}::${m.id}`;
      if (!poLot.poId || coveredPoLotKeys.has(k)) continue;
      const usedQty = round4(poLot.usedQty);
      const remQty = round4(poLot.allocatedQty);
      const unitExcl = toNum(poLot.unitPrice);
      const unitIncl = toNum(poLot.unitPriceWithGst ?? unitExcl);
      const unitTax = Math.max(0, unitIncl - unitExcl);
      const usedExclTax = round2(usedQty * unitExcl);
      const usedWithTax = round2(usedQty * unitIncl);
      const usedTax = round2(Math.max(0, usedWithTax - usedExclTax));
      const remExclTax = round2(poLot.subtotal ?? remQty * unitExcl);
      const remTax = round2(poLot.tax ?? remQty * unitTax);
      const remWithTax = round2(poLot.totalWithTax ?? remExclTax + remTax);
      lotUsageRows.push({
        id: `po-lot-${poLot.poId}-${m.id}`,
        lotNumber: `PO-LOT (${poLot.poRef})`,
        rawMaterialId: m.id,
        code: m.code,
        name: m.name,
        category: m.category || 'Uncategorised',
        uom: m.uom,
        poId: poLot.poId,
        poRef: poLot.poRef || 'PO',
        poDate: toIsoDate(poLot.poDate),
        grnRef: null,
        supplierName: poLot.supplierName || '—',
        expiryDate: null,
        purchasedQty: round4(poLot.lineQty),
        usedQty,
        remainingQty: remQty,
        unitExclTax: round4(unitExcl),
        unitTax: round4(unitTax),
        unitWithTax: round4(unitIncl),
        gstPct: round2(poLot.gstPercentage),
        usedExclTax,
        usedTax,
        usedWithTax,
        remExclTax,
        remTax,
        remWithTax,
        usedInBatches: rmProdUsedBatchMap.get(m.id) ? [...rmProdUsedBatchMap.get(m.id)].slice(0, 5).join(', ') : '—',
        status: remQty <= 0 ? 'DEPLETED' : (usedQty > 0 ? 'PARTIAL_USED' : 'UNUSED'),
      });
    }
  }

  // Reconcile any unlinked/pending-PO/excess OUT usage (e.g. PO-000014 PENDING or unlinked opening usage)
  const coveredUsedQtyByRm = new Map();
  for (const lr of lotUsageRows) {
    if (lr.rawMaterialId) {
      coveredUsedQtyByRm.set(lr.rawMaterialId, (coveredUsedQtyByRm.get(lr.rawMaterialId) || 0) + lr.usedQty);
    }
  }
  for (const m of rmMats) {
    const outQ = round4(m.periodOutQty);
    const coveredQ = round4(coveredUsedQtyByRm.get(m.id) || 0);
    const unlinkedUsedQty = round4(outQ - coveredQ);
    if (unlinkedUsedQty <= 0.01) continue;

    const poFallback =
      byRmKey.get(String(m.id).toUpperCase()) ||
      (m.code ? byRmKey.get(String(m.code).toUpperCase()) : null) ||
      (m.name ? byRmKey.get(String(m.name).toUpperCase()) : null);
    const unitExcl = poFallback
      ? poFallback.unitExcl
      : toNum(m.rateWithoutTax ?? m.baseRate ?? m.masterStandardRate);
    const unitTax = poFallback
      ? poFallback.unitTax
      : Math.max(0, toNum(m.rateWithTax) - unitExcl);
    const unitIncl = poFallback ? poFallback.unitIncl : toNum(m.rateWithTax ?? unitExcl + unitTax);
    const gstPct = poFallback ? poFallback.gstPct : toNum(m.gstPercentage);
    const usedExclTax = round2(unlinkedUsedQty * unitExcl);
    const usedTax = round2(unlinkedUsedQty * unitTax);
    const usedWithTax = round2(usedExclTax + usedTax);

    lotUsageRows.push({
      id: `unlinked-lot-${m.id}`,
      lotNumber: poFallback ? `PO-LINK (${poFallback.poRef})` : 'FLOOR-UNLINKED',
      rawMaterialId: m.id,
      code: m.code,
      name: m.name,
      category: m.category || 'Uncategorised',
      uom: m.uom,
      poId: poFallback?.poId || null,
      poRef: poFallback ? `${poFallback.poRef}${poFallback.poStatus && poFallback.poStatus !== 'APPROVED' ? ` (${poFallback.poStatus})` : ''}` : 'Master Rate',
      poDate: poFallback?.poDate || toIsoDate(m.createdAt),
      grnRef: null,
      supplierName: poFallback?.supplierName || '—',
      expiryDate: null,
      purchasedQty: unlinkedUsedQty,
      usedQty: unlinkedUsedQty,
      remainingQty: 0,
      unitExclTax: round4(unitExcl),
      unitTax: round4(unitTax),
      unitWithTax: round4(unitIncl),
      gstPct: round2(gstPct),
      usedExclTax,
      usedTax,
      usedWithTax,
      remExclTax: 0,
      remTax: 0,
      remWithTax: 0,
      usedInBatches: rmProdUsedBatchMap.get(m.id) ? [...rmProdUsedBatchMap.get(m.id)].slice(0, 5).join(', ') : '—',
      status: 'UNLINKED_PO_USAGE',
    });
  }

  lotUsageRows.sort((a, b) => (b.usedWithTax - a.usedWithTax) || (b.remWithTax - a.remWithTax));

  const lotTotalsUsedExcl = round2(lotUsageRows.reduce((s, r) => s + r.usedExclTax, 0));
  const lotTotalsUsedTax = round2(lotUsageRows.reduce((s, r) => s + r.usedTax, 0));
  const lotTotalsUsedIncl = round2(lotUsageRows.reduce((s, r) => s + r.usedWithTax, 0));
  const lotTotalsRemExcl = round2(lotUsageRows.reduce((s, r) => s + r.remExclTax, 0));
  const lotTotalsRemTax = round2(lotUsageRows.reduce((s, r) => s + r.remTax, 0));
  const lotTotalsRemIncl = round2(lotUsageRows.reduce((s, r) => s + r.remWithTax, 0));

  const rawMaterialsSection = {
    summary: {
      totalMaterials: rmMats.length,
      categoryCount: rmCategoriesCount,
      activeStockCount: activeStockRmCount,
      zeroStockCount: zeroStockRmCount,
      lowStockCount: lowStockRmCount,
      totalIn: { qty: rmInQty, exclTax: rmInExcl, tax: rmInTax, withTax: rmInIncl },
      wip: { qty: rmWipQty, exclTax: rmWipExcl, tax: rmWipTax, withTax: rmWipIncl },
      productionUsed: { qty: rmProdUsedQty, exclTax: rmProdUsedExcl, tax: rmProdUsedTax, withTax: rmProdUsedIncl },
      wastage: { count: rmWasteRows.length, qty: rmWasteQty, exclTax: rmWasteExcl, tax: rmWasteTax, withTax: rmWasteIncl },
      adjustments: {
        count: rmAdjRows.length,
        addQty: rmAdjAddQty,
        subQty: rmAdjSubQty,
        netQty: rmAdjNetQty,
        exclTax: rmAdjExcl,
        tax: rmAdjTax,
        withTax: rmAdjIncl,
      },
      resale: {
        count: rmResaleRows.filter((r) => r.isInvoiced).length,
        totalDocsCount: rmResaleRows.length,
        qty: rmResaleOutQty,
        waitingQty: rmResaleWaitingQty,
        waitingWithTax: rmResaleWaitingWithTax,
        costExclTax: rmResaleCostExcl,
        costTax: rmResaleCostTax,
        costWithTax: rmResaleCostIncl,
        exclTax: rmResaleSaleExcl,
        tax: rmResaleSaleTax,
        withTax: rmResaleSaleIncl,
        profit: round2(rmResaleSaleExcl - rmResaleCostExcl),
      },
      purchaseReturns: { qty: rmReturnQty, exclTax: rmReturnExcl, tax: rmReturnTax, withTax: rmReturnIncl },
      availableStock: { qty: rmAvailQty, exclTax: rmAvailExcl, tax: rmAvailTax, withTax: rmAvailIncl },
      currentStock: { qty: rmCurrentQty, exclTax: rmCurrentExcl, tax: rmCurrentTax, withTax: rmCurrentIncl },
      lotTotals: {
        lotCount: lotUsageRows.length,
        usedLotCount: lotUsageRows.filter((l) => l.usedQty > 0).length,
        usedExclTax: lotTotalsUsedExcl,
        usedTax: lotTotalsUsedTax,
        usedWithTax: lotTotalsUsedIncl,
        remExclTax: lotTotalsRemExcl,
        remTax: lotTotalsRemTax,
        remWithTax: lotTotalsRemIncl,
      },
    },
    materials: rmLedgerRows,
    lotUsage: lotUsageRows,
    resaleRows: rmResaleRows,
    wasteRows: rmWasteRows,
    adjustmentRows: rmAdjRows,
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. STANDARD PRODUCTION SECTION (`/production/standard`)
  // ═══════════════════════════════════════════════════════════════════════════
  const dayAggByBatch = new Map((prodDayAggRaw || []).map((d) => [d.batch_id, d]));
  const rmLineByBatch = new Map((prodRmLineAggRaw || []).map((r) => [r.batch_id, r]));

  const productionBatches = [];
  for (const pb of prodBatchesRaw || []) {
    if (pb.deleted_at) continue;
    const dAgg = dayAggByBatch.get(pb.id) || {};
    const rmLineAgg = rmLineByBatch.get(pb.id) || {};

    const subTotal = round2(pb.sub_total);
    const formulatedBaseCost = round2(toNum(rmLineAgg.base_line_cost));
    const dayAllocatedBaseCost = round2(toNum(dAgg.base_rm_cost));
    const baseMixCost = formulatedBaseCost > 0
      ? formulatedBaseCost
      : (dayAllocatedBaseCost > 0 ? dayAllocatedBaseCost : subTotal);

    const dayAddedRmCost = round2(toNum(dAgg.product_rm_cost));
    const addedRmCost = dayAddedRmCost > 0
      ? dayAddedRmCost
      : round2(Math.max(0, subTotal - baseMixCost));

    const totalRmCost = subTotal > 0 ? subTotal : round2(baseMixCost + addedRmCost);
    const labourCost = round2(toNum(pb.labour_total_cost) || toNum(dAgg.labour_total_cost));
    const ebCost = round2(toNum(pb.eb_total_cost) || toNum(dAgg.eb_total_cost));
    const ebUnitsKwh = round2(toNum(pb.eb_units_kwh) || toNum(dAgg.eb_units_kwh));
    const overheadCost = round2(toNum(pb.overhead_amt) || toNum(dAgg.overhead_amt));
    const wastageAmt = round2(toNum(pb.wastage_amt));
    const totalCost = round2(toNum(pb.grand_total) || (totalRmCost + labourCost + ebCost + overheadCost));

    const plannedQty = round2(toNum(pb.quantity));
    const goodQty = round2(toNum(pb.good_quantity) || toNum(dAgg.total_output_qty) || toNum(pb.actual_output));
    const rejectedQty = round2(toNum(pb.rejected_quantity) || toNum(dAgg.total_rejected_qty));
    const scrapQty = round2(toNum(pb.scrap_quantity));
    const efficiencyPct = plannedQty > 0 ? round2((goodQty / plannedQty) * 100) : 0;
    const unitCost = toNum(pb.cost_per_unit) > 0
      ? round2(pb.cost_per_unit)
      : (goodQty > 0 ? round2(totalCost / goodQty) : 0);

    productionBatches.push({
      id: pb.id,
      referenceNo: pb.reference_no || pb.batch_no || 'PROD',
      batchNo: pb.batch_no || pb.reference_no || '—',
      productionType: String(pb.production_type || 'STANDARD').toUpperCase(),
      status: pb.status || 'Planned',
      qcStatus: pb.qc_status || 'EXEMPT',
      isFinalized: Boolean(pb.is_finalized || pb.status === 'Completed'),
      startDate: toIsoDate(pb.start_date || pb.created_at),
      completeDate: toIsoDate(pb.complete_date),
      daysCount: toNum(dAgg.day_count),
      baseName: pb.base_name || pb.template_name || 'Standard Formulation',
      productCode: pb.product_code || '—',
      productName: pb.product_name || 'Multi-Product Standard Batch',
      creatorName: pb.creator_name || 'Production',
      preEvapMl: round2(pb.merged_pre_evap_ml),
      evapRatePct: round2(pb.evaporation_rate_pct),
      evapLossMl: round2(pb.evaporation_loss_ml),
      postEvapMixMl: round2(pb.net_post_evap_mix_ml),
      remainingMixMl: round2(pb.remaining_mix_balance_ml),
      baseMixCost,
      allocatedBaseMixCost: dayAllocatedBaseCost,
      unallocatedBaseMixCost: round2(Math.max(0, baseMixCost - dayAllocatedBaseCost)),
      addedRmCost,
      totalRmCost,
      ebCost,
      ebUnitsKwh,
      labourCost,
      labourCount: toNum(pb.labour_count),
      overheadCost,
      wastageAmt,
      conversionCost: round2(labourCost + ebCost + overheadCost),
      totalCost,
      plannedQty,
      goodQty,
      rejectedQty,
      scrapQty,
      efficiencyPct,
      unitCost,
    });
  }

  const standardBatchesOnly = productionBatches.filter((b) => b.productionType === 'STANDARD');
  const activeProdList = standardBatchesOnly.length > 0 ? standardBatchesOnly : productionBatches;

  const prodSum = {
    totalBatches: productionBatches.length,
    standardBatchesCount: standardBatchesOnly.length,
    completedCount: productionBatches.filter((b) => String(b.status).toLowerCase() === 'completed').length,
    inProgressCount: productionBatches.filter((b) => String(b.status).toLowerCase().includes('progress')).length,
    draftCount: productionBatches.filter((b) => ['draft', 'planned', 'pending'].includes(String(b.status).toLowerCase())).length,
    totalDaysCount: productionBatches.reduce((s, b) => s + b.daysCount, 0),
    totalPreEvapLtr: round2(productionBatches.reduce((s, b) => s + b.preEvapMl, 0) / 1000),
    totalEvapLossLtr: round2(productionBatches.reduce((s, b) => s + b.evapLossMl, 0) / 1000),
    totalPostEvapLtr: round2(productionBatches.reduce((s, b) => s + b.postEvapMixMl, 0) / 1000),
    totalBaseMixCost: round2(productionBatches.reduce((s, b) => s + b.baseMixCost, 0)),
    totalAllocatedBaseMixCost: round2(productionBatches.reduce((s, b) => s + b.allocatedBaseMixCost, 0)),
    totalAddedRmCost: round2(productionBatches.reduce((s, b) => s + b.addedRmCost, 0)),
    totalRmSubTotal: round2(productionBatches.reduce((s, b) => s + b.totalRmCost, 0)),
    totalEbCost: round2(productionBatches.reduce((s, b) => s + b.ebCost, 0)),
    totalEbKwh: round2(productionBatches.reduce((s, b) => s + b.ebUnitsKwh, 0)),
    totalLabourCost: round2(productionBatches.reduce((s, b) => s + b.labourCost, 0)),
    totalOverheadCost: round2(productionBatches.reduce((s, b) => s + b.overheadCost, 0)),
    totalWastageAmt: round2(productionBatches.reduce((s, b) => s + b.wastageAmt, 0)),
    totalConversionCost: round2(productionBatches.reduce((s, b) => s + b.conversionCost, 0)),
    totalGrandCost: round2(productionBatches.reduce((s, b) => s + b.totalCost, 0)),
    totalPlannedQty: round2(productionBatches.reduce((s, b) => s + b.plannedQty, 0)),
    totalGoodQty: round2(productionBatches.reduce((s, b) => s + b.goodQty, 0)),
    totalRejectedQty: round2(productionBatches.reduce((s, b) => s + b.rejectedQty, 0)),
    totalScrapQty: round2(productionBatches.reduce((s, b) => s + b.scrapQty, 0)),
  };
  prodSum.overallEfficiencyPct = prodSum.totalPlannedQty > 0
    ? round2((prodSum.totalGoodQty / prodSum.totalPlannedQty) * 100)
    : 0;
  prodSum.avgUnitCost = prodSum.totalGoodQty > 0
    ? round2(prodSum.totalGrandCost / prodSum.totalGoodQty)
    : 0;

  const productionSection = {
    summary: prodSum,
    standardBatchesCount: activeProdList.length,
    batches: productionBatches,
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. PRODUCT STOCK SECTION (`/reports/product-stock` & Sample Impact)
  // ═══════════════════════════════════════════════════════════════════════════
  const prodAuditSummary = productAudit?.summary || {};
  const prodLedger = Array.isArray(productAudit?.products) ? productAudit.products : [];
  const prodCategories = Array.isArray(productAudit?.categories) ? productAudit.categories : [];
  const prodLots = Array.isArray(productAudit?.stockLots) ? productAudit.stockLots : [];
  const prodLowStock = Array.isArray(productAudit?.lowStockAlerts) ? productAudit.lowStockAlerts : [];
  const prodAdjustments = Array.isArray(productAudit?.adjustments) ? productAudit.adjustments : [];
  const prodWastages = Array.isArray(productAudit?.wastages) ? productAudit.wastages : [];
  const prodAuditOrders = Array.isArray(productAudit?.customerOrders) ? productAudit.customerOrders : [];

  // Reconcile per-order FIFO cost map from productAudit so `/sales/list` cost is never artificially zero
  const auditOrderFifoCostMap = new Map();
  for (const ao of prodAuditOrders) {
    auditOrderFifoCostMap.set(ao.id, round2(ao.fifoCost));
  }
  const prodUnitCostById = new Map(prodLedger.map((p) => [p.id, toNum(p.unitCost)]));

  // Sample out calculation
  let sampleOutQty = 0;
  let sampleOutCostVal = 0;
  for (const ord of ordersAllRaw || []) {
    if (ord.deletedAt || !isSampleOrder(ord)) continue;
    for (const it of ord.items || []) {
      const q = round4(it.quantity);
      const uCost = toNum(it.cost) > 0 && q > 0
        ? toNum(it.cost) / q
        : (it.productId ? toNum(prodUnitCostById.get(it.productId) || it.product?.totalCost) : toNum(rmById.get(it.rawMaterialId)?.rateWithoutTax));
      sampleOutQty = round4(sampleOutQty + q);
      sampleOutCostVal = round2(sampleOutCostVal + q * uCost);
    }
  }

  const productStockSection = {
    summary: {
      totalProducts: toNum(prodAuditSummary.totalProducts, prodLedger.length),
      stockedCount: toNum(prodAuditSummary.stockedCount),
      zeroStockCount: toNum(prodAuditSummary.zeroStockCount),
      categoryCount: toNum(prodAuditSummary.categoryCount, prodCategories.length),
      subcategoryCount: toNum(prodAuditSummary.subcategoryCount),
      productionIn: {
        qty: round2(prodAuditSummary.totalProdInQty),
        costTotal: round2(prodAuditSummary.prodInCostTotal),
        exclTax: round2(prodAuditSummary.prodInExclGst),
        tax: round2(prodAuditSummary.prodInGstAmt),
        withTax: round2(prodAuditSummary.prodInInclGst),
      },
      invoiceOut: {
        qty: round2(prodAuditSummary.invoiceOutQty),
        costTotal: round2(prodAuditSummary.invoiceOutFifoCost),
        exclTax: round2(prodAuditSummary.invoiceOutExclGst),
        tax: round2(prodAuditSummary.invoiceOutGstAmt),
        withTax: round2(prodAuditSummary.invoiceOutWithGst),
      },
      sampleOut: {
        qty: sampleOutQty,
        costTotal: sampleOutCostVal,
      },
      waiting: {
        count: toNum(prodAuditSummary.waitingCount),
        qty: round2(prodAuditSummary.waitingQtyTotal),
        exclTax: round2(prodAuditSummary.waitingExclGst),
        tax: round2(prodAuditSummary.waitingGstAmt),
        withTax: round2(prodAuditSummary.waitingWithGst),
      },
      availableStock: {
        qty: round2(prodAuditSummary.totalAvailableStock),
      },
      currentStock: {
        qty: round2(prodAuditSummary.totalCurrentStock),
        costTotal: round2(prodAuditSummary.closingCostValuation),
        exclTax: round2(prodAuditSummary.closingStockExclGst),
        tax: round2(prodAuditSummary.closingStockGstAmt),
        withTax: round2(prodAuditSummary.closingStockInclGst),
      },
      lowStockCount: toNum(prodAuditSummary.lowStockCount, prodLowStock.length),
      criticalAlertsCount: toNum(prodAuditSummary.criticalAlertsCount),
      adjustmentsCount: toNum(prodAuditSummary.adjustmentsCount, prodAdjustments.length),
      adjustmentsNetQty: round2(prodAuditSummary.adjustmentsNetQty),
      wastageCount: toNum(prodAuditSummary.wastageCount, prodWastages.length),
      wastageQty: round2(prodAuditSummary.wastageQty),
      salesReturnsCount: toNum(prodAuditSummary.salesReturnsCount),
      stockLotsCount: toNum(prodAuditSummary.stockLotsCount, prodLots.length),
    },
    products: prodLedger,
    categories: prodCategories,
    lots: prodLots,
    lowStockAlerts: prodLowStock,
    adjustments: prodAdjustments,
    wastages: prodWastages,
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. SALES SECTION (`/sales/list`, `/sales/returns`, Customers, Cost vs Without Cost)
  // ═══════════════════════════════════════════════════════════════════════════
  const salesDocuments = [];
  const customerAggMap = new Map();
  for (const c of customersRaw || []) {
    customerAggMap.set(c.id, {
      id: c.id,
      name: c.name,
      phone: c.phone || '—',
      gstin: c.gstin || 'URP',
      creditLimit: round2(c.creditLimit),
      invoiceCount: 0,
      orderCount: 0,
      quotationCount: 0,
      sampleCount: 0,
      exclTax: 0,
      tax: 0,
      withTax: 0,
      costAmount: 0,
      profitAmount: 0,
      paidAmount: 0,
      dueAmount: 0,
      pendingOrderValue: 0,
      returnCount: 0,
      returnAmount: 0,
    });
  }

  for (const ord of ordersAllRaw || []) {
    const items = Array.isArray(ord.items) ? ord.items : [];
    const totalQty = round4(items.reduce((s, it) => s + toNum(it.quantity), 0));
    const isDeleted = Boolean(ord.deletedAt);
    const isSample = isSampleOrder(ord);
    const isInv = !isDeleted && isInvoiceOrPosOrder(ord) && !isSample;
    const isPos = !isDeleted && String(ord.type || '').trim().toLowerCase() === 'pos' && !isSample;
    const docTypeRaw = isSample ? 'Sample Order' : (ord.type || 'Order');
    const waitStage = (!isDeleted && !isInv && !isSample) ? classifyWaitingOrder(ord) : null;

    const itemSubSum = items.reduce((s, it) => s + toNum(it.subtotal), 0);
    const exclTax = isSample ? 0 : round2(toNum(ord.totalSubtotal) > 0 ? toNum(ord.totalSubtotal) : itemSubSum);
    const cgst = isSample ? 0 : round2(ord.cgst);
    const sgst = isSample ? 0 : round2(ord.sgst);
    const igst = isSample ? 0 : round2(ord.igst);
    const headerGst = round2(cgst + sgst + igst);
    const itemGstSum = items.reduce((s, it) => {
      const pct = toNum(it.gstRate ?? it.gstPercentage ?? 0);
      return s + (toNum(it.subtotal) * pct) / 100;
    }, 0);
    const tax = isSample ? 0 : round2(headerGst > 0 ? headerGst : itemGstSum);
    const freight = isSample ? 0 : round2(ord.freight);
    const roundOff = isSample ? 0 : round2(ord.roundOff);
    const withTax = isSample
      ? 0
      : round2(toNum(ord.grandTotal) > 0 ? toNum(ord.grandTotal) : (exclTax + tax + freight + roundOff));
    const paidAmount = isSample ? 0 : round2(ord.amountPaid);
    const dueAmount = isSample ? 0 : round2(Math.max(0, withTax - paidAmount));

    // Resolve Cost ("With Cost") using FIFO audit / item cost / unit cost fallback
    let resolvedCost = toNum(auditOrderFifoCostMap.get(ord.id));
    if (resolvedCost <= 0 && toNum(ord.totalCost) > 0) {
      resolvedCost = round2(ord.totalCost);
    }
    if (resolvedCost <= 0) {
      let sumItemCost = 0;
      for (const it of items) {
        const q = toNum(it.quantity);
        if (toNum(it.cost) > 0) {
          sumItemCost += toNum(it.cost);
        } else if (it.productId) {
          sumItemCost += q * toNum(prodUnitCostById.get(it.productId) || it.product?.totalCost);
        } else if (it.rawMaterialId) {
          const m = rmById.get(it.rawMaterialId);
          sumItemCost += q * toNum(m?.rateWithoutTax ?? it.rawMaterial?.ratePerUnit);
        }
      }
      resolvedCost = round2(sumItemCost);
    }
    const costAmount = round2(resolvedCost);
    const profitAmount = isSample ? round2(-costAmount) : round2(exclTax - costAmount);
    const marginPct = exclTax > 0 ? round2((profitAmount / exclTax) * 100) : 0;

    const customerName = ord.customer?.name || ord.customerName || 'Walk-in Client';
    const docNo = ord.docNo || ord.referenceNo || 'ORDER';

    salesDocuments.push({
      id: ord.id,
      docNo,
      referenceNo: ord.referenceNo || docNo,
      type: docTypeRaw,
      rawType: ord.type,
      classification: isDeleted
        ? 'DELETED'
        : isInv
          ? (isPos ? 'POS' : 'INVOICE')
          : isSample
            ? 'SAMPLE_ORDER'
            : (waitStage === 'QUOTATION'
                ? 'WAITING_QUOTATION'
                : waitStage === 'SALES_ORDER'
                  ? 'WAITING_SALES_ORDER'
                  : 'CONVERTED'),
      status: ord.status,
      isDeleted,
      deletedAt: toIsoDate(ord.deletedAt),
      isSample,
      isInvoice: isInv,
      date: toIsoDate(ord.createdAt),
      deliveryDate: toIsoDate(ord.deliveryDate),
      customerId: ord.customerId || null,
      customerName,
      customerPhone: ord.customer?.phone || ord.customerPhone || '—',
      taxType: ord.taxType || 'INTRA_STATE',
      itemCount: items.length,
      totalQty,
      exclTax,
      cgst,
      sgst,
      igst,
      tax,
      freight,
      roundOff,
      withTax,
      costAmount,
      profitAmount,
      marginPct,
      paidAmount,
      dueAmount,
      paymentStatus: isSample ? 'FREE_SAMPLE' : String(ord.paymentStatus || (dueAmount <= 0.01 && withTax > 0 ? 'PAID' : 'UNPAID')).toUpperCase(),
      paymentMode: ord.paymentMode || '—',
      sourceDocNo: ord.sourceOrder?.docNo || ord.sourceOrder?.referenceNo || null,
    });

    if (!isDeleted && String(ord.status || '').toLowerCase() !== 'cancelled') {
      const cid = ord.customerId || `walkin::${customerName}`;
      if (!customerAggMap.has(cid)) {
        customerAggMap.set(cid, {
          id: ord.customerId || cid,
          name: customerName,
          phone: ord.customer?.phone || ord.customerPhone || '—',
          gstin: ord.customer?.gstin || ord.taxRegNo || 'URP',
          creditLimit: round2(ord.customer?.creditLimit),
          invoiceCount: 0,
          orderCount: 0,
          quotationCount: 0,
          sampleCount: 0,
          exclTax: 0,
          tax: 0,
          withTax: 0,
          costAmount: 0,
          profitAmount: 0,
          paidAmount: 0,
          dueAmount: 0,
          pendingOrderValue: 0,
          returnCount: 0,
          returnAmount: 0,
        });
      }
      const cAgg = customerAggMap.get(cid);
      const docTypeLower = String(ord.type || '').trim().toLowerCase();
      if (isSample) {
        cAgg.sampleCount += 1;
      } else if (isInv) {
        cAgg.invoiceCount += 1;
        cAgg.exclTax = round2(cAgg.exclTax + exclTax);
        cAgg.tax = round2(cAgg.tax + tax);
        cAgg.withTax = round2(cAgg.withTax + withTax);
        cAgg.costAmount = round2(cAgg.costAmount + costAmount);
        cAgg.profitAmount = round2(cAgg.profitAmount + profitAmount);
        cAgg.paidAmount = round2(cAgg.paidAmount + paidAmount);
        cAgg.dueAmount = round2(cAgg.dueAmount + dueAmount);
      } else if (docTypeLower === 'quotation') {
        cAgg.quotationCount += 1;
        if (waitStage === 'QUOTATION') {
          cAgg.pendingOrderValue = round2(cAgg.pendingOrderValue + withTax);
        }
      } else {
        cAgg.orderCount += 1;
        if (waitStage === 'SALES_ORDER') {
          cAgg.pendingOrderValue = round2(cAgg.pendingOrderValue + withTax);
        }
      }
    }
  }

  // Sales Returns Enrichment (Excl GST / GST / With GST)
  const returnsRows = [];
  let retQty = 0; let retExcl = 0; let retTax = 0; let retIncl = 0;
  let retRestockQty = 0; let retDamagedQty = 0;

  for (const r of salesReturnsRaw || []) {
    const items = Array.isArray(r.items) ? r.items : [];
    let calcExcl = 0;
    let calcTax = 0;
    let qSum = 0;

    for (const it of items) {
      const q = round4(it.quantity);
      const ordItem = r.order?.items?.find((oi) => oi.productId === it.productId);
      const uPrice = toNum(it.unitPrice) > 0
        ? toNum(it.unitPrice)
        : (ordItem ? toNum(ordItem.unitPrice) : 0);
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
      returnNo: r.returnNo,
      orderId: r.invoiceId,
      invoiceDocNo: r.order?.docNo || r.order?.referenceNo || r.invoiceId,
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

  const aggDocs = (list) => {
    const qty = round4(list.reduce((s, d) => s + d.totalQty, 0));
    const exclTax = round2(list.reduce((s, d) => s + d.exclTax, 0));
    const tax = round2(list.reduce((s, d) => s + d.tax, 0));
    const freight = round2(list.reduce((s, d) => s + d.freight, 0));
    const roundOff = round2(list.reduce((s, d) => s + d.roundOff, 0));
    const withTax = round2(list.reduce((s, d) => s + d.withTax, 0));
    const costAmount = round2(list.reduce((s, d) => s + d.costAmount, 0));
    const profitAmount = round2(list.reduce((s, d) => s + d.profitAmount, 0));
    const paidAmount = round2(list.reduce((s, d) => s + d.paidAmount, 0));
    const dueAmount = round2(list.reduce((s, d) => s + d.dueAmount, 0));
    const marginPct = exclTax > 0 ? round2((profitAmount / exclTax) * 100) : 0;
    return {
      count: list.length,
      qty,
      exclTax,
      tax,
      freight,
      roundOff,
      withTax,
      costAmount,
      profitAmount,
      marginPct,
      paidAmount,
      dueAmount,
    };
  };

  const activeSalesDocs = salesDocuments.filter((d) => !d.isDeleted && String(d.status).toLowerCase() !== 'cancelled');
  const deletedOrCancelledDocs = salesDocuments.filter((d) => d.isDeleted || String(d.status).toLowerCase() === 'cancelled');
  const invoiceDocs = activeSalesDocs.filter((d) => d.isInvoice);
  const posDocs = activeSalesDocs.filter((d) => d.classification === 'POS');
  const quotationDocsAll = activeSalesDocs.filter((d) => String(d.rawType || '').trim().toLowerCase() === 'quotation' && !d.isSample);
  const quotationDocsOpen = quotationDocsAll.filter((d) => d.classification === 'WAITING_QUOTATION');
  const quotationDocsConverted = quotationDocsAll.filter((d) => d.classification !== 'WAITING_QUOTATION');
  const soDocsAll = activeSalesDocs.filter((d) => String(d.rawType || '').trim().toLowerCase() === 'sales order' && !d.isSample);
  const soDocsOpen = soDocsAll.filter((d) => d.classification === 'WAITING_SALES_ORDER');
  const soDocsInvoiced = soDocsAll.filter((d) => d.classification !== 'WAITING_SALES_ORDER');
  const sampleDocs = activeSalesDocs.filter((d) => d.isSample);

  const invoiceSummary = aggDocs(invoiceDocs);
  const customerLeaderboard = [...customerAggMap.values()]
    .map((c) => ({
      ...c,
      marginPct: c.exclTax > 0 ? round2((c.profitAmount / c.exclTax) * 100) : 0,
    }))
    .sort((a, b) => (b.withTax - a.withTax) || (b.orderCount + b.quotationCount - (a.orderCount + a.quotationCount)));

  const salesSection = {
    summary: {
      invoices: invoiceSummary,
      pos: aggDocs(posDocs),
      quotations: {
        all: aggDocs(quotationDocsAll),
        open: aggDocs(quotationDocsOpen),
        converted: aggDocs(quotationDocsConverted),
      },
      salesOrders: {
        all: aggDocs(soDocsAll),
        open: aggDocs(soDocsOpen),
        invoiced: aggDocs(soDocsInvoiced),
      },
      sampleOrders: aggDocs(sampleDocs),
      deletedOrCancelled: aggDocs(deletedOrCancelledDocs),
      returns: {
        count: returnsRows.length,
        qty: retQty,
        exclTax: retExcl,
        tax: retTax,
        withTax: retIncl,
        restockableQty: retRestockQty,
        damagedQty: retDamagedQty,
      },
      netRevenue: {
        exclTax: round2(invoiceSummary.exclTax - retExcl),
        tax: round2(invoiceSummary.tax - retTax),
        withTax: round2(invoiceSummary.withTax - retIncl),
        profitAfterReturns: round2(invoiceSummary.profitAmount - retExcl),
      },
      customers: {
        totalRegistered: (customersRaw || []).length,
        activeOrdering: customerLeaderboard.filter((c) => c.invoiceCount + c.orderCount + c.quotationCount + c.sampleCount > 0).length,
        totalDue: round2(customerLeaderboard.reduce((s, c) => s + c.dueAmount, 0)),
      },
    },
    documents: salesDocuments,
    returns: returnsRows,
    customers: customerLeaderboard,
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. COMPREHENSIVE SECTION-WISE & CROSS-MODULE ANALYTICS CHARTS
  // ═══════════════════════════════════════════════════════════════════════════
  const financialFlowComparison = [
    {
      name: 'Active POs',
      exclTax: purchaseOrdersSection.summary.active.exclTax,
      tax: purchaseOrdersSection.summary.active.tax,
      withTax: purchaseOrdersSection.summary.active.withTax,
      count: purchaseOrdersSection.summary.activeCount,
    },
    {
      name: 'RM Stock IN',
      exclTax: rawMaterialsSection.summary.totalIn.exclTax,
      tax: rawMaterialsSection.summary.totalIn.tax,
      withTax: rawMaterialsSection.summary.totalIn.withTax,
      count: rmMats.filter((m) => m.periodInQty > 0).length,
    },
    {
      name: 'RM Lots Used',
      exclTax: rawMaterialsSection.summary.lotTotals.usedExclTax,
      tax: rawMaterialsSection.summary.lotTotals.usedTax,
      withTax: rawMaterialsSection.summary.lotTotals.usedWithTax,
      count: rawMaterialsSection.summary.lotTotals.usedLotCount,
    },
    {
      name: 'RM Closing',
      exclTax: rawMaterialsSection.summary.currentStock.exclTax,
      tax: rawMaterialsSection.summary.currentStock.tax,
      withTax: rawMaterialsSection.summary.currentStock.withTax,
      count: rawMaterialsSection.summary.activeStockCount,
    },
    {
      name: 'Std Production',
      exclTax: prodSum.totalRmSubTotal,
      tax: prodSum.totalConversionCost,
      withTax: prodSum.totalGrandCost,
      count: prodSum.totalBatches,
    },
    {
      name: 'Product Sale Val',
      exclTax: productStockSection.summary.currentStock.exclTax,
      tax: productStockSection.summary.currentStock.tax,
      withTax: productStockSection.summary.currentStock.withTax,
      count: productStockSection.summary.stockedCount,
    },
    {
      name: 'Sales Invoices',
      exclTax: salesSection.summary.invoices.exclTax,
      tax: salesSection.summary.invoices.tax,
      withTax: salesSection.summary.invoices.withTax,
      count: salesSection.summary.invoices.count,
    },
  ];

  // PO Section Charts
  const poStatusBreakdownChart = byPoStatus
    .filter((s) => s.count > 0 || s.status === 'DELETED')
    .map((s) => ({
      name: s.status,
      count: s.count,
      exclTax: s.exclTax,
      tax: s.tax,
      withTax: s.withTax,
      paid: s.paid,
      due: s.due,
      paidPct: s.withTax > 0 ? round2((s.paid / s.withTax) * 100) : 0,
    }));

  const poByPaymentSplitChart = [
    ...byPaymentStatus.map((p) => ({
      name: p.paymentStatus,
      count: p.count,
      exclTax: p.exclTax,
      tax: p.tax,
      withTax: p.withTax,
      paid: p.paid,
      due: p.due,
    })),
    ...(purchaseOrdersSection.summary.deletedCount > 0
      ? [{
          name: 'DELETED',
          count: purchaseOrdersSection.summary.deletedCount,
          exclTax: purchaseOrdersSection.summary.deleted.exclTax,
          tax: purchaseOrdersSection.summary.deleted.tax,
          withTax: purchaseOrdersSection.summary.deleted.withTax,
          paid: purchaseOrdersSection.summary.deleted.cappedPaid,
          due: purchaseOrdersSection.summary.deleted.dueAmount,
        }]
      : []),
  ].filter((x) => x.count > 0 || x.withTax > 0);

  const supplierPoMap = new Map();
  for (const p of activePoRows) {
    const k = p.supplierName || 'Local Vendor';
    const cur = supplierPoMap.get(k) || {
      name: k,
      count: 0,
      exclTax: 0,
      tax: 0,
      withTax: 0,
      paid: 0,
      due: 0,
    };
    cur.count += 1;
    cur.exclTax = round2(cur.exclTax + p.exclTax);
    cur.tax = round2(cur.tax + p.tax);
    cur.withTax = round2(cur.withTax + p.withTax);
    cur.paid = round2(cur.paid + p.cappedPaid);
    cur.due = round2(cur.due + p.dueAmount);
    supplierPoMap.set(k, cur);
  }
  const poBySupplierTop10 = [...supplierPoMap.values()]
    .map((s) => ({
      ...s,
      paidPct: s.withTax > 0 ? round2((s.paid / s.withTax) * 100) : 0,
    }))
    .sort((a, b) => b.withTax - a.withTax)
    .slice(0, 10);

  // Raw Material Section Charts
  const rmLifecycleComparison = [
    { name: 'Total IN Stock', qty: rmInQty, exclTax: rmInExcl, tax: rmInTax, withTax: rmInIncl },
    { name: 'Prod Used Stock', qty: rmProdUsedQty, exclTax: rmProdUsedExcl, tax: rmProdUsedTax, withTax: rmProdUsedIncl },
    { name: 'Lot PO Used', qty: round2(lotUsageRows.reduce((s, r) => s + r.usedQty, 0)), exclTax: lotTotalsUsedExcl, tax: lotTotalsUsedTax, withTax: lotTotalsUsedIncl },
    { name: 'Available Stock', qty: rmAvailQty, exclTax: rmAvailExcl, tax: rmAvailTax, withTax: rmAvailIncl },
    { name: 'Current Stock', qty: rmCurrentQty, exclTax: rmCurrentExcl, tax: rmCurrentTax, withTax: rmCurrentIncl },
    { name: 'WIP Stock', qty: rmWipQty, exclTax: rmWipExcl, tax: rmWipTax, withTax: rmWipIncl },
    { name: 'Adjustments (Abs)', qty: round2(rmAdjAddQty + rmAdjSubQty), exclTax: Math.abs(rmAdjExcl), tax: Math.abs(rmAdjTax), withTax: Math.abs(rmAdjIncl) },
    { name: 'RM Wastage', qty: rmWasteQty, exclTax: rmWasteExcl, tax: rmWasteTax, withTax: rmWasteIncl },
    { name: 'RM Resale', qty: rmResaleOutQty, exclTax: rmResaleSaleExcl, tax: rmResaleSaleTax, withTax: rmResaleSaleIncl },
  ];

  const rmCatMap = new Map();
  for (const r of rmLedgerRows) {
    const k = r.category || 'Uncategorised';
    const cur = rmCatMap.get(k) || {
      name: k,
      rmCount: 0,
      activeCount: 0,
      exclTax: 0,
      tax: 0,
      withTax: 0,
      inWithTax: 0,
      usedWithTax: 0,
    };
    cur.rmCount += 1;
    if (r.currentQty > 0) cur.activeCount += 1;
    cur.exclTax = round2(cur.exclTax + r.currentExclTax);
    cur.tax = round2(cur.tax + r.currentTax);
    cur.withTax = round2(cur.withTax + r.currentWithTax);
    cur.inWithTax = round2(cur.inWithTax + r.inWithTax);
    cur.usedWithTax = round2(cur.usedWithTax + r.prodWithTax);
    rmCatMap.set(k, cur);
  }
  const rmCategoryValuation = [...rmCatMap.values()]
    .filter((c) => c.withTax > 0 || c.inWithTax > 0 || c.usedWithTax > 0)
    .sort((a, b) => (b.withTax - a.withTax) || (b.inWithTax - a.inWithTax))
    .slice(0, 10);

  const rmTopUsedLotsChart = lotUsageRows
    .filter((l) => l.usedWithTax > 0)
    .slice(0, 10)
    .map((l) => ({
      name: `${l.code} (${l.lotNumber})`,
      shortLabel: l.code,
      poRef: l.poRef,
      supplierName: l.supplierName,
      usedQty: l.usedQty,
      usedExclTax: l.usedExclTax,
      usedTax: l.usedTax,
      usedWithTax: l.usedWithTax,
      remWithTax: l.remWithTax,
      gstPct: l.gstPct,
    }));

  // Standard Production Section Charts
  const productionCostCompositionChart = [
    {
      name: 'Base Mix Formulation',
      value: prodSum.totalBaseMixCost,
      sharePct: prodSum.totalGrandCost > 0 ? round2((prodSum.totalBaseMixCost / prodSum.totalGrandCost) * 100) : 0,
      extra: prodSum.totalAllocatedBaseMixCost,
    },
    {
      name: 'Added RMs & Packing',
      value: prodSum.totalAddedRmCost,
      sharePct: prodSum.totalGrandCost > 0 ? round2((prodSum.totalAddedRmCost / prodSum.totalGrandCost) * 100) : 0,
      extra: 0,
    },
    {
      name: 'Direct Labour',
      value: prodSum.totalLabourCost,
      sharePct: prodSum.totalGrandCost > 0 ? round2((prodSum.totalLabourCost / prodSum.totalGrandCost) * 100) : 0,
      extra: 0,
    },
    {
      name: 'Electricity (EB)',
      value: prodSum.totalEbCost,
      sharePct: prodSum.totalGrandCost > 0 ? round2((prodSum.totalEbCost / prodSum.totalGrandCost) * 100) : 0,
      extra: prodSum.totalEbKwh,
    },
    {
      name: 'Factory Overheads',
      value: prodSum.totalOverheadCost,
      sharePct: prodSum.totalGrandCost > 0 ? round2((prodSum.totalOverheadCost / prodSum.totalGrandCost) * 100) : 0,
      extra: 0,
    },
  ];

  const prodBatchComparisonChart = productionBatches.map((b) => ({
    name: b.referenceNo,
    baseMixCost: b.baseMixCost,
    addedRmCost: b.addedRmCost,
    labourCost: b.labourCost,
    ebCost: b.ebCost,
    overheadCost: b.overheadCost,
    totalCost: b.totalCost,
    goodQty: b.goodQty,
    plannedQty: b.plannedQty,
    efficiencyPct: b.efficiencyPct,
    unitCost: b.unitCost,
    preEvapLtr: round2(b.preEvapMl / 1000),
    evapLossLtr: round2(b.evapLossMl / 1000),
    postEvapLtr: round2(b.postEvapMixMl / 1000),
    daysCount: b.daysCount,
  }));

  // Product Stock Section Charts
  const productLifecycleComparison = [
    {
      name: 'Production IN',
      qty: productStockSection.summary.productionIn.qty,
      costVal: productStockSection.summary.productionIn.costTotal,
      exclTax: productStockSection.summary.productionIn.exclTax,
      tax: productStockSection.summary.productionIn.tax,
      withTax: productStockSection.summary.productionIn.withTax,
    },
    {
      name: 'Waiting (QT/SO)',
      qty: productStockSection.summary.waiting.qty,
      costVal: 0,
      exclTax: productStockSection.summary.waiting.exclTax,
      tax: productStockSection.summary.waiting.tax,
      withTax: productStockSection.summary.waiting.withTax,
    },
    {
      name: 'Closing Stock',
      qty: productStockSection.summary.currentStock.qty,
      costVal: productStockSection.summary.currentStock.costTotal,
      exclTax: productStockSection.summary.currentStock.exclTax,
      tax: productStockSection.summary.currentStock.tax,
      withTax: productStockSection.summary.currentStock.withTax,
    },
    {
      name: 'Invoice OUT',
      qty: productStockSection.summary.invoiceOut.qty,
      costVal: productStockSection.summary.invoiceOut.costTotal,
      exclTax: productStockSection.summary.invoiceOut.exclTax,
      tax: productStockSection.summary.invoiceOut.tax,
      withTax: productStockSection.summary.invoiceOut.withTax,
    },
  ];

  const productCategoryComparison = [...prodCategories]
    .filter((c) => toNum(c.stockInclGst) > 0 || toNum(c.prodInQty) > 0)
    .map((c) => ({
      name: c.name || 'General',
      closingStock: toNum(c.closingStock),
      costVal: toNum(c.costVal),
      exclTax: toNum(c.stockExclGst),
      tax: toNum(c.stockGstAmt),
      withTax: toNum(c.stockInclGst),
      prodInQty: toNum(c.prodInQty),
    }))
    .sort((a, b) => b.withTax - a.withTax)
    .slice(0, 10);

  const productTopStockChart = [...prodLedger]
    .filter((p) => toNum(p.stockInclGst) > 0 || toNum(p.costVal) > 0)
    .sort((a, b) => toNum(b.stockInclGst) - toNum(a.stockInclGst))
    .slice(0, 10)
    .map((p) => ({
      name: `${p.code} ${p.name}`,
      currentStock: toNum(p.currentStock),
      costVal: toNum(p.costVal),
      exclTax: toNum(p.stockExclGst),
      tax: toNum(p.stockGstAmt),
      withTax: toNum(p.stockInclGst),
      marginPotential: round2(toNum(p.stockExclGst) - toNum(p.costVal)),
    }));

  // Sales Section Charts
  const salesFunnelChart = [
    {
      name: 'Quotations (All)',
      count: salesSection.summary.quotations.all.count,
      exclTax: salesSection.summary.quotations.all.exclTax,
      tax: salesSection.summary.quotations.all.tax,
      withTax: salesSection.summary.quotations.all.withTax,
      costAmount: salesSection.summary.quotations.all.costAmount,
      profitAmount: salesSection.summary.quotations.all.profitAmount,
      marginPct: salesSection.summary.quotations.all.marginPct,
    },
    {
      name: 'Open Quotations',
      count: salesSection.summary.quotations.open.count,
      exclTax: salesSection.summary.quotations.open.exclTax,
      tax: salesSection.summary.quotations.open.tax,
      withTax: salesSection.summary.quotations.open.withTax,
      costAmount: salesSection.summary.quotations.open.costAmount,
      profitAmount: salesSection.summary.quotations.open.profitAmount,
      marginPct: salesSection.summary.quotations.open.marginPct,
    },
    {
      name: 'Sales Orders (All)',
      count: salesSection.summary.salesOrders.all.count,
      exclTax: salesSection.summary.salesOrders.all.exclTax,
      tax: salesSection.summary.salesOrders.all.tax,
      withTax: salesSection.summary.salesOrders.all.withTax,
      costAmount: salesSection.summary.salesOrders.all.costAmount,
      profitAmount: salesSection.summary.salesOrders.all.profitAmount,
      marginPct: salesSection.summary.salesOrders.all.marginPct,
    },
    {
      name: 'Open Sales Orders',
      count: salesSection.summary.salesOrders.open.count,
      exclTax: salesSection.summary.salesOrders.open.exclTax,
      tax: salesSection.summary.salesOrders.open.tax,
      withTax: salesSection.summary.salesOrders.open.withTax,
      costAmount: salesSection.summary.salesOrders.open.costAmount,
      profitAmount: salesSection.summary.salesOrders.open.profitAmount,
      marginPct: salesSection.summary.salesOrders.open.marginPct,
    },
    {
      name: 'Invoices & POS',
      count: salesSection.summary.invoices.count,
      exclTax: salesSection.summary.invoices.exclTax,
      tax: salesSection.summary.invoices.tax,
      withTax: salesSection.summary.invoices.withTax,
      costAmount: salesSection.summary.invoices.costAmount,
      profitAmount: salesSection.summary.invoices.profitAmount,
      marginPct: salesSection.summary.invoices.marginPct,
    },
    {
      name: 'Sales Returns',
      count: salesSection.summary.returns.count,
      exclTax: salesSection.summary.returns.exclTax,
      tax: salesSection.summary.returns.tax,
      withTax: salesSection.summary.returns.withTax,
      costAmount: 0,
      profitAmount: 0,
      marginPct: 0,
    },
  ];

  const salesCustomerTop10 = customerLeaderboard
    .filter((c) => c.withTax > 0 || c.pendingOrderValue > 0 || c.costAmount > 0)
    .slice(0, 10)
    .map((c) => ({
      name: c.name,
      exclTax: c.exclTax,
      tax: c.tax,
      withTax: c.withTax,
      costAmount: c.costAmount,
      profitAmount: c.profitAmount,
      pendingOrderValue: c.pendingOrderValue,
      dueAmount: c.dueAmount,
      marginPct: c.marginPct,
      totalDocs: c.invoiceCount + c.orderCount + c.quotationCount + c.sampleCount,
    }));

  // Cross-Module GST Position & Working Capital Comparisons
  const gstTaxPositionChart = [
    { name: 'Active PO Input GST', exclTax: purchaseOrdersSection.summary.active.exclTax, tax: purchaseOrdersSection.summary.active.tax, withTax: purchaseOrdersSection.summary.active.withTax },
    { name: 'RM GRN IN GST', exclTax: rawMaterialsSection.summary.totalIn.exclTax, tax: rawMaterialsSection.summary.totalIn.tax, withTax: rawMaterialsSection.summary.totalIn.withTax },
    { name: 'RM Lots Used GST', exclTax: rawMaterialsSection.summary.lotTotals.usedExclTax, tax: rawMaterialsSection.summary.lotTotals.usedTax, withTax: rawMaterialsSection.summary.lotTotals.usedWithTax },
    { name: 'RM Closing Stock GST', exclTax: rawMaterialsSection.summary.currentStock.exclTax, tax: rawMaterialsSection.summary.currentStock.tax, withTax: rawMaterialsSection.summary.currentStock.withTax },
    { name: 'Product Stock GST', exclTax: productStockSection.summary.currentStock.exclTax, tax: productStockSection.summary.currentStock.tax, withTax: productStockSection.summary.currentStock.withTax },
    { name: 'Open SO/QT GST', exclTax: round2(salesSection.summary.salesOrders.open.exclTax + salesSection.summary.quotations.open.exclTax), tax: round2(salesSection.summary.salesOrders.open.tax + salesSection.summary.quotations.open.tax), withTax: round2(salesSection.summary.salesOrders.open.withTax + salesSection.summary.quotations.open.withTax) },
    { name: 'Invoiced Output GST', exclTax: salesSection.summary.invoices.exclTax, tax: salesSection.summary.invoices.tax, withTax: salesSection.summary.invoices.withTax },
  ];

  return {
    snapshotTimestamp: fetchedAt,
    periodLabel: 'All Time',
    periodDateRange: 'Cross-Module Lifetime ERP Audit',
    purchaseOrders: purchaseOrdersSection,
    rawMaterials: rawMaterialsSection,
    production: productionSection,
    productStock: productStockSection,
    sales: salesSection,
    charts: {
      financialFlowComparison,
      poStatusBreakdownChart,
      poByPaymentSplitChart,
      poBySupplierTop10,
      rmLifecycleComparison,
      rmCategoryValuation,
      rmTopUsedLotsChart,
      productionCostCompositionChart,
      prodBatchComparisonChart,
      productLifecycleComparison,
      productCategoryComparison,
      productTopStockChart,
      salesFunnelChart,
      salesCustomerTop10,
      gstTaxPositionChart,
    },
  };
}

module.exports = {
  buildOverallAuditReport,
};
