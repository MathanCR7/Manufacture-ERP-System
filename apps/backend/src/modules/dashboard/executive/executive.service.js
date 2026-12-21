'use strict';

const prisma = require('../../../database/prisma');
const { computeRmStockCore } = require('../../rawmaterial/rawmaterial.controller');
const {
  HR_PAY_ALLOWED_ROLES,
  KPI_FORMULAS,
  resolveStateLabel,
  normalizeUom,
} = require('./executive.constants');
const {
  num,
  r2,
  makeMetric,
  inDateRange,
  bucketKey,
  getNotFilteredKeys,
  paginate,
} = require('./executive.filters');

// Cap concurrent Prisma queries so local PostgreSQL never hits connection saturation (P1001)
async function runBatched(fns, concurrency = 5) {
  const results = new Array(fns.length);
  let idx = 0;
  async function worker() {
    while (idx < fns.length) {
      const cur = idx++;
      results[cur] = await fns[cur]();
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, fns.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

// Short memo strictly for lifetime FIFO RM valuation so parallel requests stay <3s
let rmCoreMemo = { at: 0, promise: null, data: null };
async function getRmCoreAllTime() {
  const now = Date.now();
  if (rmCoreMemo.data && now - rmCoreMemo.at < 15000) return rmCoreMemo.data;
  if (rmCoreMemo.promise) return rmCoreMemo.promise;
  rmCoreMemo.promise = computeRmStockCore({ period: 'all' })
    .then((res) => {
      rmCoreMemo = { at: Date.now(), promise: null, data: res || { summary: {}, materials: [] } };
      return rmCoreMemo.data;
    })
    .catch((err) => {
      rmCoreMemo.promise = null;
      throw err;
    });
  return rmCoreMemo.promise;
}

const isInvoiceDoc = (o) =>
  ['Invoice', 'Tax Invoice', 'POS'].includes(String(o.type || '').trim()) &&
  !o.is_sample &&
  String(o.order_mode || '').toUpperCase() !== 'SAMPLE' &&
  !['CANCELLED', 'VOID', 'DELETED'].includes(String(o.status || '').toUpperCase());

const isSalesOrderDoc = (o) =>
  String(o.type || '').trim() === 'Sales Order' &&
  !o.is_sample &&
  String(o.order_mode || '').toUpperCase() !== 'SAMPLE' &&
  !['CANCELLED', 'VOID', 'DELETED'].includes(String(o.status || '').toUpperCase());

const isApprovedPoStatus = (st) =>
  ['APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(String(st || '').toUpperCase());

function matchSet(filterArr, value) {
  if (!filterArr || filterArr.length === 0) return true;
  if (value === null || value === undefined) return false;
  const v = String(value).trim().toLowerCase();
  return filterArr.some((f) => f.toLowerCase() === v);
}

function matchIdOrName(filterArr, id, name) {
  if (!filterArr || filterArr.length === 0) return true;
  return matchSet(filterArr, id) || matchSet(filterArr, name);
}

function groupQtyByUom(entries = []) {
  const map = {};
  for (const e of entries) {
    const uom = normalizeUom(e.uom);
    map[uom] = r2((map[uom] || 0) + num(e.qty));
  }
  return Object.entries(map)
    .map(([uom, qty]) => ({ uom, qty }))
    .sort((a, b) => b.qty - a.qty);
}

function toSortedTrend(bucketMap, keys = []) {
  return Object.entries(bucketMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, val]) => {
      const row = { period };
      if (keys.length) {
        for (const k of keys) row[k] = r2(val[k] || 0);
      } else {
        Object.assign(row, val);
      }
      return row;
    });
}

function ageBucket(refDate, now = new Date()) {
  if (!refDate) return '90+';
  const days = Math.max(0, Math.floor((now.getTime() - new Date(refDate).getTime()) / 86400000));
  if (days > 90) return '90+';
  if (days > 60) return '61-90';
  if (days > 30) return '31-60';
  return '0-30';
}

function safeSearchMatch(textFields = [], q = '') {
  if (!q) return true;
  const needle = q.toLowerCase();
  return textFields.some((f) => String(f || '').toLowerCase().includes(needle));
}

function parsePoLines(po) {
  if (Array.isArray(po.items) && po.items.length > 0) return po.items;
  const qty = num(po.quantity);
  const sub = num(po.subtotal) || num(po.amount);
  return [{
    rmId: po.rmId,
    name: po.name,
    quantity: qty,
    unitPrice: qty > 0 ? sub / qty : 0,
    subtotal: sub,
    uom: po.uom_abbr || 'UNSPECIFIED',
  }];
}

function buildPoValue(po) {
  const gt = num(po.grand_total);
  const amt = num(po.amount);
  return gt > 0 ? gt : amt;
}

class ExecutiveService {
  // ─────────────────────────── FILTER OPTIONS ───────────────────────────
  async getFilterOptions() {
    const [
      customers, products, categories, suppliers, rawMaterials,
      lines, batchStatuses, orderStatuses, poStatuses, grnStatuses,
      expenseCategories, budgets, salesEmps, states,
    ] = await Promise.all([
      prisma.customer.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.finishedProduct.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true, categoryId: true }, orderBy: { name: 'asc' } }),
      prisma.productCategory.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.supplier.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.rawMaterial.findMany({ select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.$queryRawUnsafe(`SELECT DISTINCT COALESCE(machine_line, 'Unassigned') AS val FROM production_batches WHERE deleted_at IS NULL ORDER BY val`),
      prisma.$queryRawUnsafe(`SELECT DISTINCT status AS val FROM production_batches WHERE deleted_at IS NULL AND status IS NOT NULL ORDER BY val`),
      prisma.$queryRawUnsafe(`SELECT DISTINCT status AS val FROM customer_orders WHERE deleted_at IS NULL AND status IS NOT NULL ORDER BY val`),
      prisma.$queryRawUnsafe(`SELECT DISTINCT status::text AS val FROM "RawMaterialPO" WHERE "deletedAt" IS NULL ORDER BY val`),
      prisma.$queryRawUnsafe(`SELECT DISTINCT status AS val FROM "GRNReceive" WHERE status IS NOT NULL ORDER BY val`),
      prisma.expenseCategory.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.departmentBudget.findMany({ select: { department: true }, orderBy: { department: 'asc' } }),
      prisma.$queryRawUnsafe(`SELECT DISTINCT sales_employee AS val FROM customer_orders WHERE deleted_at IS NULL AND sales_employee IS NOT NULL ORDER BY val`),
      prisma.$queryRawUnsafe(`SELECT DISTINCT COALESCE(NULLIF(place_of_supply, ''), buyer_state_code) AS val FROM customer_orders WHERE deleted_at IS NULL ORDER BY val`),
    ]);

    return {
      customer: customers.map((c) => ({ value: c.id, label: c.name })),
      product: products.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}` })),
      productCategory: categories.map((c) => ({ value: c.id, label: c.name })),
      supplier: suppliers.map((s) => ({ value: s.id, label: s.name })),
      rawMaterial: rawMaterials.map((r) => ({ value: r.id, label: `${r.code} — ${r.name}` })),
      warehouse: { available: false, options: [], note: 'Not tracked in schema (no warehouse/plant table)' },
      productionLine: lines.map((r) => ({ value: r.val, label: r.val })),
      batchStatus: batchStatuses.map((r) => ({ value: r.val, label: r.val })),
      orderStatus: orderStatuses.map((r) => ({ value: r.val, label: r.val })),
      poStatus: poStatuses.map((r) => ({ value: r.val, label: r.val })),
      grnQcStatus: grnStatuses.map((r) => ({ value: r.val, label: r.val })),
      paymentStatus: [
        { value: 'PAID', label: 'PAID' },
        { value: 'PARTIAL', label: 'PARTIAL / PARTIALLY_PAID' },
        { value: 'UNPAID', label: 'UNPAID / PENDING' },
      ],
      expenseCategory: expenseCategories.map((c) => ({ value: c.name, label: c.name })),
      department: budgets.map((b) => ({ value: b.department, label: b.department })),
      salesEmployee: salesEmps.map((r) => ({ value: r.val, label: r.val })),
      stateCode: states
        .map((r) => r.val)
        .filter(Boolean)
        .map((code) => ({ value: String(code), label: resolveStateLabel(code) })),
    };
  }

  // ─────────────────────────── INTERNAL FETCHERS ───────────────────────────
  async _fetchOrdersAndItems() {
    const [orders, items, deliveries, returns] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT co.id, co.reference_no, co.doc_no, co.type, co.order_mode, co.is_sample,
               co.status, co.payment_status, co.payment_mode, co.customer_id,
               COALESCE(c.name, co.customer_name, 'Unknown') AS customer_name,
               co.sales_employee,
               COALESCE(NULLIF(co.place_of_supply, ''), co.buyer_state_code) AS state_code,
               co.total_subtotal, co.total_cost, co.cgst, co.sgst, co.igst,
               co.grand_total, co.amount_paid, co.delivery_date, co.due_date, co.created_at
        FROM customer_orders co
        LEFT JOIN "Customer" c ON c.id = co.customer_id
        WHERE co.deleted_at IS NULL
        ORDER BY co.created_at DESC
      `),
      prisma.$queryRawUnsafe(`
        SELECT i.order_id, i.product_id, i.raw_material_id, i.item_type,
               COALESCE(p.name, i.product_name, rm.name, 'Unknown') AS item_name,
               p.code AS product_code, p.category_id AS product_category_id,
               COALESCE(i.uom_name, u.abbreviation, 'NOS') AS uom,
               i.quantity, i.invoiced_qty, i.subtotal, i.cost, i.unit_price, i.discount
        FROM customer_order_items i
        LEFT JOIN products p ON p.id = i.product_id
        LEFT JOIN "UOM" u ON u.id = p.unit_id
        LEFT JOIN "RawMaterial" rm ON rm.id = i.raw_material_id
      `),
      prisma.$queryRawUnsafe(`
        SELECT d.id, d.order_id, d.delivery_date, d.quantity, d.status, d.note,
               co.doc_no, co.reference_no, co.type, co.status AS order_status,
               co.delivery_date AS promised_date, co.customer_id,
               COALESCE(c.name, co.customer_name, 'Unknown') AS customer_name
        FROM customer_order_deliveries d
        JOIN customer_orders co ON co.id = d.order_id
        LEFT JOIN "Customer" c ON c.id = co.customer_id
        WHERE co.deleted_at IS NULL
        ORDER BY d.delivery_date DESC
      `),
      prisma.salesReturn.findMany({
        select: { id: true, returnNo: true, invoiceId: true, refundAmount: true, refundMethod: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const itemsByOrder = new Map();
    for (const it of items) {
      if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
      itemsByOrder.get(it.order_id).push(it);
    }

    return { orders, items, itemsByOrder, deliveries, returns };
  }

  _filterOrders(orders, itemsByOrder, dims) {
    return orders.filter((o) => {
      if (!matchIdOrName(dims.customer, o.customer_id, o.customer_name)) return false;
      if (!matchSet(dims.orderStatus, o.status)) return false;
      if (dims.paymentStatus.length > 0) {
        const ps = String(o.payment_status || 'UNPAID').toUpperCase();
        const normPs = ps.includes('PARTIAL') ? 'PARTIAL' : ps === 'PAID' ? 'PAID' : 'UNPAID';
        if (!matchSet(dims.paymentStatus, normPs) && !matchSet(dims.paymentStatus, ps)) return false;
      }
      if (!matchSet(dims.salesEmployee, o.sales_employee)) return false;
      if (!matchSet(dims.stateCode, o.state_code)) return false;
      if (dims.product.length > 0 || dims.productCategory.length > 0) {
        const ordItems = itemsByOrder.get(o.id) || [];
        const hasMatch = ordItems.some((it) =>
          matchIdOrName(dims.product, it.product_id, it.item_name) &&
          matchSet(dims.productCategory, it.product_category_id)
        );
        if (!hasMatch) return false;
      }
      return true;
    });
  }

  async _fetchPosAndGrns() {
    const [pos, grns, grnItems, grnLabTests, grnLabResults, rawMaterials, purchaseReturnsCount] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT po.id, po."referenceNo", po."rmId", po.name, po.quantity, po.amount,
               po.subtotal, po.cgst, po.sgst, po.igst, po.grand_total, po.paid_amount,
               po."paymentStatus", po.status::text AS status, po.delivered_status, po.total_received_qty,
               po."expectedDelivery", po.supplier_invoice_no, po.supplier_invoice_date,
               po."supplierId", COALESCE(s.name, 'Unknown') AS supplier_name,
               u.abbreviation AS uom_abbr, po.items, po."createdAt"
        FROM "RawMaterialPO" po
        LEFT JOIN "Supplier" s ON s.id = po."supplierId"
        LEFT JOIN "UOM" u ON u.id = po."uomId"
        WHERE po."deletedAt" IS NULL AND po.status::text <> 'DELETED'
        ORDER BY COALESCE(po.supplier_invoice_date, po."createdAt") DESC
      `),
      prisma.$queryRawUnsafe(`
        SELECT g.id, g."referenceNo", g."poId", g."receivedDate", g."createdAt",
               g."amountPaid", g."refundAmount", g."invoiceNumber", g."isShortDelivery",
               g.status, g."isExempt", g."inventoryStatus",
               po."referenceNo" AS po_ref, po."supplierId",
               COALESCE(s.name, 'Unknown') AS supplier_name,
               po."expectedDelivery" AS po_expected_delivery,
               po.supplier_invoice_no AS po_invoice_no,
               po.grand_total AS po_grand_total,
               po.amount AS po_amount,
               po.status::text AS po_status
        FROM "GRNReceive" g
        LEFT JOIN "RawMaterialPO" po ON po.id = g."poId"
        LEFT JOIN "Supplier" s ON s.id = po."supplierId"
        ORDER BY COALESCE(g."receivedDate", g."createdAt") DESC
      `),
      prisma.$queryRawUnsafe(`
        SELECT gi."grnId", gi."rmId", gi."rmName", gi."expectedQty", gi."actualReceivedQty",
               gi."returnQty", gi."rejectedQty", gi."inspectionStatus",
               g."poId", u.abbreviation AS po_uom
        FROM "GRNReceiveItem" gi
        JOIN "GRNReceive" g ON g.id = gi."grnId"
        LEFT JOIN "RawMaterialPO" po ON po.id = g."poId"
        LEFT JOIN "UOM" u ON u.id = po."uomId"
      `),
      prisma.$queryRawUnsafe(`SELECT id, "grnId", status, "overallDecision", "sampleQty", "createdAt" FROM "GRNLabTest"`),
      prisma.$queryRawUnsafe(`SELECT "labTestId", "rmId", "rmName", passed, need_testing, "createdAt" FROM "GRNLabTestResult"`),
      prisma.rawMaterial.findMany({
        select: { id: true, code: true, name: true, currentStock: true, alertLevel: true, ratePerUnit: true, unitId: true },
      }),
      prisma.purchaseReturn.count(),
    ]);

    const grnReceivedByPo = new Map();
    const grnItemsByGrn = new Map();
    const grnsByPo = new Map();
    for (const g of grns) {
      if (!grnsByPo.has(g.poId)) grnsByPo.set(g.poId, []);
      grnsByPo.get(g.poId).push(g);
    }
    for (const gi of grnItems) {
      grnReceivedByPo.set(gi.poId, r2((grnReceivedByPo.get(gi.poId) || 0) + num(gi.actualReceivedQty)));
      if (!grnItemsByGrn.has(gi.grnId)) grnItemsByGrn.set(gi.grnId, []);
      grnItemsByGrn.get(gi.grnId).push(gi);
    }

    const rmByKey = new Map();
    for (const rm of rawMaterials) {
      rmByKey.set(rm.id, rm);
      rmByKey.set(rm.code, rm);
      rmByKey.set(rm.name.toUpperCase(), rm);
    }

    return { pos, grns, grnItems, grnLabTests, grnLabResults, rawMaterials, rmByKey, grnReceivedByPo, grnItemsByGrn, grnsByPo, purchaseReturnsCount };
  }

  _filterPos(pos, dims, rmByKey) {
    return pos.filter((po) => {
      if (!matchIdOrName(dims.supplier, po.supplierId, po.supplier_name)) return false;
      if (!matchSet(dims.poStatus, po.status)) return false;
      if (dims.paymentStatus.length > 0) {
        const ps = String(po.paymentStatus || 'UNPAID').toUpperCase();
        const normPs = ps.includes('PARTIAL') ? 'PARTIAL' : ps === 'PAID' ? 'PAID' : 'UNPAID';
        if (!matchSet(dims.paymentStatus, normPs) && !matchSet(dims.paymentStatus, ps)) return false;
      }
      if (dims.rawMaterial.length > 0) {
        const lines = parsePoLines(po);
        const matchRm = lines.some((it) => {
          const rm = rmByKey.get(it.rmId) || rmByKey.get(it.rawMaterialId) || rmByKey.get(it.code) || rmByKey.get(String(it.name || '').toUpperCase());
          return matchIdOrName(dims.rawMaterial, rm?.id || it.rmId, rm?.name || it.name);
        });
        if (!matchRm) return false;
      }
      return true;
    });
  }

  _filterGrns(grns, grnItemsByGrn, dims, rmByKey) {
    return grns.filter((g) => {
      if (!matchIdOrName(dims.supplier, g.supplierId, g.supplier_name)) return false;
      if (!matchSet(dims.poStatus, g.po_status)) return false;
      if (!matchSet(dims.grnQcStatus, g.status)) return false;
      if (dims.rawMaterial.length > 0) {
        const items = grnItemsByGrn.get(g.id) || [];
        const matchRm = items.some((it) => {
          const rm = rmByKey.get(it.rmId) || rmByKey.get(String(it.rmName || '').toUpperCase());
          return matchIdOrName(dims.rawMaterial, rm?.id || it.rmId, rm?.name || it.rmName);
        });
        if (!matchRm) return false;
      }
      return true;
    });
  }

  async _computeArFromInvoicesOnly(orders, dims, itemsByOrder) {
    // Rule 5: Receivables strictly from Invoice / Tax Invoice / POS — never Sales Orders or Quotations
    const invAll = this._filterOrders(orders, itemsByOrder, dims).filter(isInvoiceDoc);
    let total = 0;
    let overdue = 0;
    let overdueCount = 0;
    const now = new Date();
    const ageing = { Current: 0, '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    const overdueDocs = [];

    for (const inv of invAll) {
      const bal = r2(num(inv.grand_total) - num(inv.amount_paid));
      if (bal <= 1) continue;
      total += bal;
      const due = inv.due_date ? new Date(inv.due_date) : new Date(new Date(inv.created_at).getTime() + 30 * 86400000);
      if (due < now) {
        overdue += bal;
        overdueCount += 1;
        const daysOver = Math.max(1, Math.floor((now - due) / 86400000));
        const b = daysOver <= 30 ? '0-30' : daysOver <= 60 ? '31-60' : daysOver <= 90 ? '61-90' : '90+';
        ageing[b] = r2(ageing[b] + bal);
        overdueDocs.push({
          docNo: inv.doc_no || inv.reference_no,
          customer: inv.customer_name,
          dueDate: due.toISOString(),
          daysOverdue: daysOver,
          grandTotal: r2(inv.grand_total),
          balance: bal,
        });
      } else {
        ageing.Current = r2(ageing.Current + bal);
      }
    }
    return { total: r2(total), overdue: r2(overdue), overdueCount, ageing, overdueDocs, invoiceCount: invAll.length };
  }

  // ─────────────────────────── 1. SUMMARY & OVERVIEW ───────────────────────────
  async getSummary(filters, user) {
    const { range, dims, activeDimKeys } = filters;
    const { start, end, prevStart, prevEnd, groupBy } = range;
    const t0 = Date.now();

    const rmCore = await getRmCoreAllTime();
    const [
      ordersBundle, poBundle,
      finishedProducts, fgLots, stockLevels,
      batches, batchDays, batchDayOutputs,
      expenses, bankAccounts, payments, financeDocs,
      liveArView, rmBatches, budgets, assets, unseenNotifications, machineLogsCount,
    ] = await runBatched([
      () => this._fetchOrdersAndItems(),
      () => this._fetchPosAndGrns(),
      () => prisma.finishedProduct.findMany({ where: { deletedAt: null }, select: { id: true, currentStock: true, totalCost: true, salePrice: true, alertLevel: true } }),
      () => prisma.$queryRawUnsafe(`SELECT product_id, remaining_qty, unit_cost FROM finished_product_stock_lots WHERE remaining_qty > 0`),
      () => prisma.productStockLevel.findMany({ select: { productId: true, reorderPoint: true } }),
      () => prisma.$queryRawUnsafe(`SELECT id, status, machine_line, start_date, quantity, good_quantity, actual_output, partially_done_quantity, total_cost, grand_total FROM production_batches WHERE deleted_at IS NULL`),
      () => prisma.$queryRawUnsafe(`SELECT id, batch_id, production_date, total_output_qty, total_rejected_qty, day_grand_total FROM production_batch_days`),
      () => prisma.$queryRawUnsafe(`SELECT batch_id, day_id, product_id, theoretical_qty, actual_yield, reject_output, total_cost, created_at FROM production_batch_day_outputs`),
      () => prisma.expense.findMany({ select: { category: true, amount: true, taxableAmount: true, totalAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, paymentStatus: true, supplierId: true, date: true } }),
      () => prisma.$queryRawUnsafe(`SELECT name, type, opening_balance, current_balance FROM bank_accounts WHERE is_active = true`),
      () => prisma.$queryRawUnsafe(`SELECT direction, pay_date, amount FROM payments WHERE COALESCE(is_reversed, false) = false`),
      () => prisma.$queryRawUnsafe(`SELECT doc_type, direction, balance, is_overdue FROM v_finance_documents`),
      () => prisma.$queryRawUnsafe(`SELECT COALESCE(SUM(total_outstanding), 0)::numeric(14,2) AS total FROM v_aging_receivables`),
      () => prisma.inventoryBatch.findMany({ select: { netQty: true, expiryDate: true } }),
      () => prisma.departmentBudget.findMany({ select: { department: true, allocated: true, utilized: true } }),
      () => prisma.asset.findMany({ select: { nextMaintenance: true } }),
      () => prisma.notification.count({ where: { seenAt: null } }),
      () => prisma.productionMachineLog.count(),
    ], 4);

    const { orders, itemsByOrder, returns } = ordersBundle;
    const filteredOrders = this._filterOrders(orders, itemsByOrder, dims);
    const invCur = filteredOrders.filter((o) => isInvoiceDoc(o) && inDateRange(o.created_at, start, end));
    const invPrev = prevStart ? filteredOrders.filter((o) => isInvoiceDoc(o) && inDateRange(o.created_at, prevStart, prevEnd)) : [];
    const soCur = filteredOrders.filter((o) => isSalesOrderDoc(o) && inDateRange(o.created_at, start, end));
    const soPrev = prevStart ? filteredOrders.filter((o) => isSalesOrderDoc(o) && inDateRange(o.created_at, prevStart, prevEnd)) : [];
    const retCur = returns.filter((r) => inDateRange(r.createdAt, start, end));
    const retPrev = prevStart ? returns.filter((r) => inDateRange(r.createdAt, prevStart, prevEnd)) : [];

    const netSalesCur = r2(invCur.reduce((s, o) => s + num(o.total_subtotal), 0) - retCur.reduce((s, x) => s + num(x.refundAmount), 0));
    const netSalesPrev = prevStart ? r2(invPrev.reduce((s, o) => s + num(o.total_subtotal), 0) - retPrev.reduce((s, x) => s + num(x.refundAmount), 0)) : null;

    const soValCur = r2(soCur.reduce((s, o) => s + num(o.grand_total), 0));
    const soValExclCur = r2(soCur.reduce((s, o) => s + num(o.total_subtotal), 0));
    const soValPrev = prevStart ? r2(soPrev.reduce((s, o) => s + num(o.grand_total), 0)) : null;

    // Purchase (business date = supplier_invoice_date ?? createdAt)
    const filteredPos = this._filterPos(poBundle.pos, dims, poBundle.rmByKey);
    const poCur = filteredPos.filter((p) => isApprovedPoStatus(p.status) && inDateRange(p.supplier_invoice_date || p.createdAt, start, end));
    const poPrev = prevStart ? filteredPos.filter((p) => isApprovedPoStatus(p.status) && inDateRange(p.supplier_invoice_date || p.createdAt, prevStart, prevEnd)) : [];
    const poValCur = r2(poCur.reduce((s, p) => s + buildPoValue(p), 0));
    const poValExclCur = r2(poCur.reduce((s, p) => s + num(p.subtotal), 0));
    const poValPrev = prevStart ? r2(poPrev.reduce((s, p) => s + buildPoValue(p), 0)) : null;

    // GRN (business date = receivedDate ?? createdAt)
    const filteredGrns = this._filterGrns(poBundle.grns, poBundle.grnItemsByGrn, dims, poBundle.rmByKey);
    const grnCur = filteredGrns.filter((g) => inDateRange(g.receivedDate || g.createdAt, start, end));
    const grnPrev = prevStart ? filteredGrns.filter((g) => inDateRange(g.receivedDate || g.createdAt, prevStart, prevEnd)) : [];
    const pendingQcAll = filteredGrns.filter((g) => g.status === 'PENDING_LAB').length;
    const missingBillsAll = filteredGrns.filter((g) => !g.invoiceNumber && !g.po_invoice_no).length;

    // RM FIFO (As of today — ignores date range)
    const rmSum = rmCore.summary || {};
    const rmFifoWithTax = r2(num(rmSum.totalValuationWithTax));
    const rmFifoExclTax = r2(num(rmSum.totalValuationWithoutTax));

    // FG Stock (As of today)
    const fgLotCostValue = r2(fgLots.reduce((s, l) => s + num(l.remaining_qty) * num(l.unit_cost), 0));
    const fgSalePriceValue = r2(finishedProducts.reduce((s, p) => s + num(p.currentStock) * num(p.salePrice), 0));
    const fgMasterCostValue = r2(finishedProducts.reduce((s, p) => s + num(p.currentStock) * num(p.totalCost), 0));

    // Production — map by day_id (production_batch_days.id), NOT batch_id, so multi-day batches filter accurately
    const batchMap = new Map(batches.map((b) => [b.id, b]));
    const dayDateByDayId = new Map(batchDays.map((bd) => [bd.id, bd.production_date]));
    const batchesCur = batches.filter((b) =>
      matchSet(dims.productionLine, b.machine_line || 'Unassigned') &&
      matchSet(dims.batchStatus, b.status) &&
      inDateRange(b.start_date, start, end)
    );
    const matchOutputDims = (o) => {
      const b = batchMap.get(o.batch_id);
      if (!b) return false;
      if (!matchSet(dims.productionLine, b.machine_line || 'Unassigned')) return false;
      if (!matchSet(dims.batchStatus, b.status)) return false;
      return true;
    };
    const outputsCur = batchDayOutputs.filter((o) =>
      matchOutputDims(o) && inDateRange(dayDateByDayId.get(o.day_id) || o.created_at, start, end)
    );
    const outputsPrev = prevStart
      ? batchDayOutputs.filter((o) =>
          matchOutputDims(o) && inDateRange(dayDateByDayId.get(o.day_id) || o.created_at, prevStart, prevEnd)
        )
      : [];
    const outGoodCur = r2(outputsCur.reduce((s, o) => s + num(o.actual_yield), 0));
    const outGoodPrev = prevStart ? r2(outputsPrev.reduce((s, o) => s + num(o.actual_yield), 0)) : null;
    const outPlanCur = r2(outputsCur.reduce((s, o) => s + num(o.theoretical_qty), 0));
    const batchPlanCur = r2(batchesCur.reduce((s, b) => s + num(b.quantity), 0));
    const planPctDay = outPlanCur > 0 ? r2((outGoodCur / outPlanCur) * 100) : null;
    const planPctHeader = batchPlanCur > 0 ? r2((outGoodCur / batchPlanCur) * 100) : null;

    // Expenses (business date = date)
    const expFiltered = expenses.filter((e) => {
      if (!matchSet(dims.expenseCategory, e.category)) return false;
      if (!matchIdOrName(dims.supplier, e.supplierId, null)) return false;
      if (dims.paymentStatus.length > 0) {
        const ps = String(e.paymentStatus || 'PAID').toUpperCase();
        const normPs = ps.includes('PARTIAL') ? 'PARTIAL' : ps === 'PAID' ? 'PAID' : 'UNPAID';
        if (!matchSet(dims.paymentStatus, normPs) && !matchSet(dims.paymentStatus, ps)) return false;
      }
      return true;
    });
    const expCur = expFiltered.filter((e) => inDateRange(e.date, start, end));
    const expPrev = prevStart ? expFiltered.filter((e) => inDateRange(e.date, prevStart, prevEnd)) : [];
    const expValCur = r2(expCur.reduce((s, e) => s + (num(e.totalAmount) || num(e.amount)), 0));
    const expExclCur = r2(expCur.reduce((s, e) => s + (num(e.taxableAmount) || num(e.amount)), 0));
    const expValPrev = prevStart ? r2(expPrev.reduce((s, e) => s + (num(e.totalAmount) || num(e.amount)), 0)) : null;

    // Cash & Bank (As of today)
    const cashBalance = r2(bankAccounts.reduce((s, b) => s + num(b.current_balance), 0));
    const bankStatic = bankAccounts.every((b) => r2(b.current_balance) === r2(b.opening_balance));

    // AR (invoices ONLY) & AP (positive vs negative credits separated)
    const ar = await this._computeArFromInvoicesOnly(orders, dims, itemsByOrder);
    const liveViewArTotal = r2(num(liveArView[0]?.total));
    const apPositive = r2(financeDocs.filter((d) => d.direction === 'PAYABLE' && num(d.balance) > 1).reduce((s, d) => s + num(d.balance), 0));
    const apCredits = r2(financeDocs.filter((d) => d.direction === 'PAYABLE' && num(d.balance) < -1).reduce((s, d) => s + num(d.balance), 0));
    const apNet = r2(apPositive + apCredits);

    // Overview Trends (sales vs purchase vs expense, cash in vs out, production planned vs actual)
    const speBuckets = {};
    const ensureSpe = (k) => { if (!speBuckets[k]) speBuckets[k] = { sales: 0, salesOrders: 0, purchase: 0, expense: 0 }; };
    for (const o of invCur) { const k = bucketKey(o.created_at, groupBy); if (k) { ensureSpe(k); speBuckets[k].sales += num(o.total_subtotal); } }
    for (const o of soCur) { const k = bucketKey(o.created_at, groupBy); if (k) { ensureSpe(k); speBuckets[k].salesOrders += num(o.grand_total); } }
    for (const p of poCur) { const k = bucketKey(p.supplier_invoice_date || p.createdAt, groupBy); if (k) { ensureSpe(k); speBuckets[k].purchase += buildPoValue(p); } }
    for (const e of expCur) { const k = bucketKey(e.date, groupBy); if (k) { ensureSpe(k); speBuckets[k].expense += num(e.totalAmount) || num(e.amount); } }
    const salesVsPurchaseVsExpense = toSortedTrend(speBuckets, ['sales', 'salesOrders', 'purchase', 'expense']);

    const cashBuckets = {};
    for (const p of payments.filter((x) => inDateRange(x.pay_date, start, end))) {
      const k = bucketKey(p.pay_date, groupBy);
      if (!k) continue;
      if (!cashBuckets[k]) cashBuckets[k] = { cashIn: 0, cashOut: 0 };
      if (p.direction === 'IN') cashBuckets[k].cashIn += num(p.amount);
      else cashBuckets[k].cashOut += num(p.amount);
    }
    const cashInVsOut = toSortedTrend(cashBuckets, ['cashIn', 'cashOut']);

    const prodBuckets = {};
    for (const bd of batchDays) {
      const b = batchMap.get(bd.batch_id);
      if (!b) continue;
      if (!matchSet(dims.productionLine, b.machine_line || 'Unassigned')) continue;
      if (!matchSet(dims.batchStatus, b.status)) continue;
      if (!inDateRange(bd.production_date, start, end)) continue;
      const k = bucketKey(bd.production_date, groupBy);
      if (!k) continue;
      if (!prodBuckets[k]) prodBuckets[k] = { planned: 0, actual: 0 };
      prodBuckets[k].actual += num(bd.total_output_qty);
    }
    for (const o of outputsCur) {
      const k = bucketKey(dayDateByDayId.get(o.day_id) || o.created_at, groupBy);
      if (!k) continue;
      if (!prodBuckets[k]) prodBuckets[k] = { planned: 0, actual: 0 };
      prodBuckets[k].planned += num(o.theoretical_qty);
    }
    const productionPlannedVsActual = toSortedTrend(prodBuckets, ['planned', 'actual']);

    // Top 5 Customers (from invoices if present, else clearly labelled SO pipeline)
    const custSource = invCur.length > 0 ? invCur : soCur;
    const custMap = {};
    for (const o of custSource) {
      const k = o.customer_name || 'Unknown';
      custMap[k] = custMap[k] || { name: k, count: 0, value: 0 };
      custMap[k].count += 1;
      custMap[k].value = r2(custMap[k].value + (invCur.length > 0 ? num(o.total_subtotal) : num(o.grand_total)));
    }
    const top5Customers = Object.values(custMap).sort((a, b) => b.value - a.value).slice(0, 5);

    const supMap = {};
    for (const p of poCur) {
      const k = p.supplier_name || 'Unknown';
      supMap[k] = supMap[k] || { name: k, count: 0, value: 0 };
      supMap[k].count += 1;
      supMap[k].value = r2(supMap[k].value + buildPoValue(p));
    }
    const top5Suppliers = Object.values(supMap).sort((a, b) => b.value - a.value).slice(0, 5);

    const alerts = this._buildAlertsFromData({
      rawMaterials: poBundle.rawMaterials,
      rmBatches,
      finishedProducts,
      stockLevels,
      orders,
      pos: poBundle.pos,
      grnReceivedByPo: poBundle.grnReceivedByPo,
      grns: poBundle.grns,
      financeDocs,
      budgets,
      assets,
      unseenNotifications,
      machineLogsCount,
      activeDimKeys,
    });

    // Compact sparklines from trend arrays
    const spark = (arr, field) => arr.slice(-12).map((x) => ({ period: x.period, value: r2(x[field] || 0) }));

    return {
      generatedAt: new Date().toISOString(),
      queryMs: Date.now() - t0,
      range,
      notFilteredBy: {
        sales: getNotFilteredKeys('sales', activeDimKeys),
        purchase: getNotFilteredKeys('purchase', activeDimKeys),
        grn: getNotFilteredKeys('grn', activeDimKeys),
        inventory: getNotFilteredKeys('inventory', activeDimKeys),
        production: getNotFilteredKeys('production', activeDimKeys),
        expenses: getNotFilteredKeys('expenses', activeDimKeys),
        finance: getNotFilteredKeys('finance', activeDimKeys),
      },
      kpis: {
        netSales: makeMetric({
          value: netSalesCur,
          previousValue: netSalesPrev,
          status: invCur.length > 0 ? 'available' : 'empty',
          note: invCur.length > 0 ? 'Tax Invoices & POS excl. tax minus sales returns' : 'No data yet (0 Tax Invoices / POS posted in period)',
          invoiceCount: invCur.length,
          returnsValue: r2(retCur.reduce((s, x) => s + num(x.refundAmount), 0)),
          formula: KPI_FORMULAS.netSales,
          sparkline: spark(salesVsPurchaseVsExpense, 'sales'),
        }),
        salesOrdersReceived: makeMetric({
          value: soValCur,
          previousValue: soValPrev,
          status: soCur.length > 0 ? 'available' : 'empty',
          note: `${soCur.length} Sales Order(s); excl. tax ₹${soValExclCur.toLocaleString('en-IN')}`,
          count: soCur.length,
          valueExclTax: soValExclCur,
          valueWithTax: soValCur,
          formula: KPI_FORMULAS.salesOrdersReceived,
          sparkline: spark(salesVsPurchaseVsExpense, 'salesOrders'),
        }),
        approvedPoValue: makeMetric({
          value: poValCur,
          previousValue: poValPrev,
          status: poCur.length > 0 ? 'available' : 'empty',
          note: `${poCur.length} PO(s); excl. tax ₹${poValExclCur.toLocaleString('en-IN')}`,
          count: poCur.length,
          valueExclTax: poValExclCur,
          valueWithTax: poValCur,
          formula: KPI_FORMULAS.approvedPoValue,
          sparkline: spark(salesVsPurchaseVsExpense, 'purchase'),
        }),
        grnsReceived: makeMetric({
          value: grnCur.length,
          previousValue: prevStart ? grnPrev.length : null,
          status: grnCur.length > 0 ? 'available' : 'empty',
          note: `Pending QC: ${pendingQcAll} · Missing bills: ${missingBillsAll} (as of today)`,
          pendingQc: pendingQcAll,
          missingBills: missingBillsAll,
          formula: KPI_FORMULAS.grnsReceived,
        }),
        rmStockValueFifo: makeMetric({
          value: rmFifoWithTax,
          previousValue: null,
          status: num(rmSum.totalMaterials) > 0 ? 'available' : 'empty',
          note: `As of today · Excl. tax ₹${rmFifoExclTax.toLocaleString('en-IN')} · Tax ₹${r2(rmSum.totalTaxAmount).toLocaleString('en-IN')}`,
          asOfToday: true,
          exclTax: rmFifoExclTax,
          taxAmount: r2(rmSum.totalTaxAmount),
          inProgressWipQty: r2(rmSum.totalInProgressStock),
          formula: KPI_FORMULAS.rmStockValueFifo,
        }),
        fgStockValue: makeMetric({
          value: fgLotCostValue > 0 ? fgLotCostValue : fgSalePriceValue,
          previousValue: null,
          status: fgLotCostValue > 0 ? 'partial' : fgSalePriceValue > 0 ? 'partial' : 'empty',
          note: `As of today · Basis: ${fgLotCostValue > 0 ? 'Lot unit_cost' : 'Sale price'} (Sale price ₹${fgSalePriceValue.toLocaleString('en-IN')}, Master cost ₹${fgMasterCostValue.toLocaleString('en-IN')})`,
          asOfToday: true,
          basis: fgLotCostValue > 0 ? 'Lot unit_cost' : 'Sale price',
          atLotCost: fgLotCostValue,
          atSalePrice: fgSalePriceValue,
          atMasterCost: fgMasterCostValue,
          formula: KPI_FORMULAS.fgStockValue,
        }),
        productionOutput: makeMetric({
          value: outGoodCur,
          previousValue: outGoodPrev,
          status: outputsCur.length > 0 ? 'available' : 'empty',
          note: `Day-output plan: ${planPctDay !== null ? `${planPctDay}%` : '—'} · Batch header plan: ${planPctHeader !== null ? `${planPctHeader}%` : '—'} (${batchesCur.filter((b) => String(b.status).toLowerCase().includes('progress')).length} in progress)`,
          goodQty: outGoodCur,
          dayOutputPlannedQty: outPlanCur,
          batchHeaderPlannedQty: batchPlanCur,
          planPctDay,
          planPctHeader,
          batchesInProgress: batchesCur.filter((b) => String(b.status).toLowerCase().includes('progress')).length,
          formula: KPI_FORMULAS.productionOutput,
          sparkline: spark(productionPlannedVsActual, 'actual'),
        }),
        totalExpenses: makeMetric({
          value: expValCur,
          previousValue: expValPrev,
          status: expCur.length > 0 ? 'available' : 'empty',
          note: `${expCur.length} entries · Excl. tax ₹${expExclCur.toLocaleString('en-IN')}`,
          count: expCur.length,
          valueExclTax: expExclCur,
          valueWithTax: expValCur,
          formula: KPI_FORMULAS.totalExpenses,
          sparkline: spark(salesVsPurchaseVsExpense, 'expense'),
        }),
        cashAndBankBalance: makeMetric({
          value: cashBalance,
          previousValue: null,
          status: bankAccounts.length > 0 ? (bankStatic ? 'partial' : 'available') : 'empty',
          note: bankStatic
            ? 'As of today · Static: current_balance equals opening_balance on all accounts (payments do not update it)'
            : 'As of today · Sum of active bank_accounts',
          asOfToday: true,
          formula: KPI_FORMULAS.cashAndBankBalance,
        }),
        receivablesAndPayables: makeMetric({
          value: apPositive,
          previousValue: null,
          status: 'partial',
          note: `As of today · AR (invoices only): ₹${ar.total.toLocaleString('en-IN')} (live view has ₹${liveViewArTotal.toLocaleString('en-IN')} incl. SOs) · AP Gross: ₹${apPositive.toLocaleString('en-IN')}, Credits: ₹${apCredits.toLocaleString('en-IN')}, Net: ₹${apNet.toLocaleString('en-IN')}`,
          asOfToday: true,
          receivablesInvoicesOnly: ar.total,
          receivablesLiveView: liveViewArTotal,
          payablesGross: apPositive,
          payablesCredits: apCredits,
          payablesNet: apNet,
          formula: KPI_FORMULAS.receivablesAndPayables,
        }),
      },
      overview: {
        salesVsPurchaseVsExpense,
        cashInVsOut,
        productionPlannedVsActual,
        top5Customers,
        top5CustomersBasis: invCur.length > 0 ? 'Tax Invoices (excl. tax)' : 'Sales Orders (incl. tax, no invoices posted)',
        top5Suppliers,
      },
      alertsSummary: alerts.counts,
      topAlerts: alerts.items.slice(0, 12),
    };
  }

  // ─────────────────────────── 2. SALES TAB ───────────────────────────
  async getSales(filters) {
    const { range, dims, activeDimKeys, page, pageSize, search } = filters;
    const { start, end, prevStart, prevEnd, groupBy } = range;
    const { orders, itemsByOrder, deliveries, returns } = await this._fetchOrdersAndItems();
    const filtered = this._filterOrders(orders, itemsByOrder, dims);

    const invCur = filtered.filter((o) => isInvoiceDoc(o) && inDateRange(o.created_at, start, end));
    const invPrev = prevStart ? filtered.filter((o) => isInvoiceDoc(o) && inDateRange(o.created_at, prevStart, prevEnd)) : [];
    const soCur = filtered.filter((o) => isSalesOrderDoc(o) && inDateRange(o.created_at, start, end));
    const soPrev = prevStart ? filtered.filter((o) => isSalesOrderDoc(o) && inDateRange(o.created_at, prevStart, prevEnd)) : [];
    const retCur = returns.filter((r) => inDateRange(r.createdAt, start, end));
    const retPrev = prevStart ? returns.filter((r) => inDateRange(r.createdAt, prevStart, prevEnd)) : [];

    const invoiceExclTax = r2(invCur.reduce((s, o) => s + num(o.total_subtotal), 0));
    const invoiceWithTax = r2(invCur.reduce((s, o) => s + num(o.grand_total), 0));
    const returnsValue = r2(retCur.reduce((s, r) => s + num(r.refundAmount), 0));
    const netSales = r2(invoiceExclTax - returnsValue);
    const prevNetSales = prevStart
      ? r2(invPrev.reduce((s, o) => s + num(o.total_subtotal), 0) - retPrev.reduce((s, r) => s + num(r.refundAmount), 0))
      : null;
    const prevSoValue = prevStart ? r2(soPrev.reduce((s, o) => s + num(o.grand_total), 0)) : null;

    // Trend (net sales excl tax + Sales Order value bar)
    const trendMap = {};
    const ensure = (k) => { if (!trendMap[k]) trendMap[k] = { netSales: 0, orderValue: 0, orderCount: 0, invoiceCount: 0 }; };
    for (const o of invCur) { const k = bucketKey(o.created_at, groupBy); if (k) { ensure(k); trendMap[k].netSales += num(o.total_subtotal); trendMap[k].invoiceCount += 1; } }
    for (const o of soCur) { const k = bucketKey(o.created_at, groupBy); if (k) { ensure(k); trendMap[k].orderValue += num(o.grand_total); trendMap[k].orderCount += 1; } }
    const trend = toSortedTrend(trendMap, ['netSales', 'orderValue', 'orderCount', 'invoiceCount']);

    // Use invoices when present for breakdown charts; flag clearly when falling back to SOs?
    // Strict rule 4: Net Sales KPI is strictly Invoices/POS. Top charts show Invoices with explicit basis, plus separate SO pipeline breakdown!
    const buildTop = (list, keyFn, valFn) => {
      const m = {};
      for (const row of list) {
        const k = keyFn(row) || 'Unspecified';
        m[k] = m[k] || { name: k, count: 0, value: 0 };
        m[k].count += 1;
        m[k].value = r2(m[k].value + valFn(row));
      }
      return Object.values(m).sort((a, b) => b.value - a.value).slice(0, 10);
    };

    const invIds = new Set(invCur.map((o) => o.id));
    const soIds = new Set(soCur.map((o) => o.id));
    const invItems = [];
    const soItems = [];
    for (const [oid, arr] of itemsByOrder.entries()) {
      if (invIds.has(oid)) invItems.push(...arr);
      if (soIds.has(oid)) soItems.push(...arr);
    }

    const orderBasis = invCur.length > 0 ? invCur : [];
    const top10Customers = buildTop(orderBasis, (o) => o.customer_name, (o) => num(o.total_subtotal));
    const top10CustomersFromSo = buildTop(soCur, (o) => o.customer_name, (o) => num(o.grand_total));
    const top10Products = buildTop(invItems, (i) => i.item_name, (i) => num(i.subtotal));
    const top10ProductsFromSo = buildTop(soItems, (i) => i.item_name, (i) => num(i.subtotal));
    const salesByState = buildTop(invCur, (o) => resolveStateLabel(o.state_code), (o) => num(o.total_subtotal));
    const ordersByState = buildTop(soCur, (o) => resolveStateLabel(o.state_code), (o) => num(o.grand_total));
    const salespersonRanking = buildTop(invCur, (o) => o.sales_employee || '-No Sales Employee-', (o) => num(o.total_subtotal));

    // Order status donut (all active Sales Orders in period; Quotations separated)
    const statusMap = {};
    for (const o of soCur) {
      statusMap[o.status] = (statusMap[o.status] || 0) + 1;
    }
    const orderStatusDonut = Object.entries(statusMap).map(([name, value]) => ({ name, value }));

    // Pending & overdue Sales Orders (Rule 7: NEVER include Quotations!)
    const deliveredByOrder = {};
    for (const d of deliveries) {
      if (String(d.type || '') === 'Quotation') continue;
      if (['delivered', 'shipped'].includes(String(d.status || '').toLowerCase())) {
        deliveredByOrder[d.order_id] = (deliveredByOrder[d.order_id] || 0) + num(d.quantity);
      }
    }
    const now = new Date();
    const pendingAll = filtered
      .filter((o) => isSalesOrderDoc(o) && !['Delivered', 'Completed'].includes(o.status))
      .map((o) => {
        const items = itemsByOrder.get(o.id) || [];
        const orderedByUom = groupQtyByUom(items.map((it) => ({ uom: it.uom, qty: it.quantity })));
        const deliveredQty = r2(deliveredByOrder[o.id] || 0);
        const totalOrdered = r2(items.reduce((s, it) => s + num(it.quantity), 0));
        const isOverdue = Boolean(o.delivery_date && new Date(o.delivery_date) < now);
        return {
          id: o.id,
          ref: o.doc_no || o.reference_no,
          type: o.type,
          status: o.status,
          customer: o.customer_name,
          state: resolveStateLabel(o.state_code),
          salesEmployee: o.sales_employee || '-No Sales Employee-',
          deliveryDate: o.delivery_date,
          createdAt: o.created_at,
          orderedByUom,
          orderedQty: totalOrdered,
          deliveredQty,
          pendingQty: r2(Math.max(0, totalOrdered - deliveredQty)),
          valueExclTax: r2(o.total_subtotal),
          grandTotal: r2(o.grand_total),
          isOverdue,
        };
      })
      .filter((o) => safeSearchMatch([o.ref, o.customer, o.status, o.state], search));

    const overdueOrders = pendingAll.filter((o) => o.isOverdue);
    const pagedPending = paginate(pendingAll, page, pageSize);

    // Note the Quotation delivery row for data problem #10 transparency
    const quotationDeliveredCount = deliveries.filter((d) => String(d.type) === 'Quotation' && String(d.status).toLowerCase() === 'delivered').length;

    return {
      range,
      notFilteredBy: getNotFilteredKeys('sales', activeDimKeys),
      metrics: {
        netSales: makeMetric({ value: netSales, previousValue: prevNetSales, status: invCur.length > 0 ? 'available' : 'empty', note: invCur.length > 0 ? 'Invoice/Tax Invoice/POS excl. tax minus returns' : 'No data yet (0 invoices posted)' }),
        salesOrdersReceived: makeMetric({ value: r2(soCur.reduce((s, o) => s + num(o.grand_total), 0)), previousValue: prevSoValue, status: soCur.length > 0 ? 'available' : 'empty', count: soCur.length, valueExclTax: r2(soCur.reduce((s, o) => s + num(o.total_subtotal), 0)) }),
        returnsPct: makeMetric({ value: invoiceWithTax > 0 ? r2((returnsValue / invoiceWithTax) * 100) : null, status: returns.length > 0 ? 'available' : 'empty', note: returns.length === 0 ? 'No data yet (sales_returns table has 0 rows)' : null }),
        creditNotes: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no standalone credit note table)' }),
        salesTarget: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no sales target table; hardcoded 15k/450k removed)' }),
        pendingOrdersCount: makeMetric({ value: pendingAll.length, status: 'available', note: quotationDeliveredCount > 0 ? `Note: ${quotationDeliveredCount} Delivered delivery row(s) belong to Quotation(s), excluded from SO counts` : null }),
        overdueOrdersCount: makeMetric({ value: overdueOrders.length, status: 'available', note: 'Excludes Quotations' }),
      },
      quotationsExcluded: filtered.filter((o) => o.type === 'Quotation' && inDateRange(o.created_at, start, end)).length,
      trend,
      top10Customers,
      top10CustomersFromSo,
      top10Products,
      top10ProductsFromSo,
      salesByState,
      ordersByState,
      orderStatusDonut,
      salespersonRanking,
      pendingOrders: pagedPending.rows,
      pendingOrdersPagination: pagedPending.pagination,
    };
  }

  // ─────────────────────────── 3. PURCHASE & GRN TAB ───────────────────────────
  async getPurchase(filters) {
    const { range, dims, activeDimKeys, page, pageSize, search } = filters;
    const { start, end, prevStart, prevEnd, groupBy } = range;
    const poBundle = await this._fetchPosAndGrns();
    const { pos, grns, grnItemsByGrn, grnReceivedByPo, grnsByPo, grnLabResults, rmByKey, purchaseReturnsCount } = poBundle;

    const filteredPos = this._filterPos(pos, dims, rmByKey);
    const filteredGrns = this._filterGrns(grns, grnItemsByGrn, dims, rmByKey);
    const poCur = filteredPos.filter((p) => isApprovedPoStatus(p.status) && inDateRange(p.supplier_invoice_date || p.createdAt, start, end));
    const poPrev = prevStart ? filteredPos.filter((p) => isApprovedPoStatus(p.status) && inDateRange(p.supplier_invoice_date || p.createdAt, prevStart, prevEnd)) : [];
    const grnCur = filteredGrns.filter((g) => inDateRange(g.receivedDate || g.createdAt, start, end));
    const grnPrev = prevStart ? filteredGrns.filter((g) => inDateRange(g.receivedDate || g.createdAt, prevStart, prevEnd)) : [];

    const trendMap = {};
    for (const p of poCur) {
      const k = bucketKey(p.supplier_invoice_date || p.createdAt, groupBy);
      if (!k) continue;
      if (!trendMap[k]) trendMap[k] = { value: 0, count: 0 };
      trendMap[k].value += buildPoValue(p);
      trendMap[k].count += 1;
    }
    const poTrend = toSortedTrend(trendMap, ['value', 'count']);

    // Top 10 suppliers & materials
    const supMap = {};
    const matMap = {};
    const priceVariances = [];
    let totalPriceVariance = 0;
    let linesWithMasterRate = 0;
    let totalLines = 0;

    for (const p of poCur) {
      const val = buildPoValue(p);
      supMap[p.supplier_name] = supMap[p.supplier_name] || { name: p.supplier_name, count: 0, value: 0 };
      supMap[p.supplier_name].count += 1;
      supMap[p.supplier_name].value = r2(supMap[p.supplier_name].value + val);

      for (const it of parsePoLines(p)) {
        totalLines += 1;
        const rm = rmByKey.get(it.rmId) || rmByKey.get(it.rawMaterialId) || rmByKey.get(it.code) || rmByKey.get(String(it.name || '').toUpperCase());
        const mName = it.materialName || it.name || rm?.name || p.name || 'Unknown';
        const qty = num(it.quantity);
        const lineSub = num(it.subtotal || it.amount || qty * num(it.unitPrice));
        const poRate = num(it.unitPrice) || (qty > 0 ? lineSub / qty : 0);
        const uom = normalizeUom(it.uom || it.uomLabel || p.uom_abbr);
        if (!matMap[mName]) matMap[mName] = { name: mName, value: 0, lineCount: 0, qtyByUom: {} };
        matMap[mName].value = r2(matMap[mName].value + lineSub);
        matMap[mName].lineCount += 1;
        matMap[mName].qtyByUom[uom] = r2((matMap[mName].qtyByUom[uom] || 0) + qty);

        const stdRate = num(rm?.ratePerUnit);
        if (stdRate > 0 && poRate > 0) {
          linesWithMasterRate += 1;
          const v = r2((poRate - stdRate) * qty);
          totalPriceVariance += v;
          priceVariances.push({
            poRef: p.referenceNo,
            material: mName,
            supplier: p.supplier_name,
            qty,
            uom,
            poRate: r2(poRate),
            masterRate: r2(stdRate),
            variance: v,
          });
        }
      }
    }

    const top10Suppliers = Object.values(supMap).sort((a, b) => b.value - a.value).slice(0, 10);
    const top10Materials = Object.values(matMap)
      .sort((a, b) => b.value - a.value)
      .slice(0, 10)
      .map((m) => ({
        name: m.name,
        value: m.value,
        lineCount: m.lineCount,
        qtyByUom: Object.entries(m.qtyByUom).map(([uom, qty]) => ({ uom, qty })),
      }));

    // Ordered vs Received strictly grouped by normalized UOM (Rule 6 & Rule 8)
    const ordUomMap = {};
    const recUomMap = {};
    for (const p of poCur) {
      const u = normalizeUom(p.uom_abbr);
      ordUomMap[u] = r2((ordUomMap[u] || 0) + num(p.quantity));
      recUomMap[u] = r2((recUomMap[u] || 0) + num(grnReceivedByPo.get(p.id) || 0));
    }
    const orderedVsReceivedByUom = Array.from(new Set([...Object.keys(ordUomMap), ...Object.keys(recUomMap)]))
      .map((uom) => ({
        uom,
        ordered: ordUomMap[uom] || 0,
        received: recUomMap[uom] || 0,
        pending: r2(Math.max(0, (ordUomMap[uom] || 0) - (recUomMap[uom] || 0))),
      }));

    // True open & overdue POs (using SUM(GRNReceiveItem.actualReceivedQty), NEVER stale total_received_qty!)
    const now = new Date();
    const staleColumnPos = [];
    const allPoRows = filteredPos.map((p) => {
      const grnSum = num(grnReceivedByPo.get(p.id) || 0);
      const qty = num(p.quantity);
      const staleCol = num(p.total_received_qty);
      const isStale = staleCol === 0 && grnSum > 0;
      if (isStale) staleColumnPos.push(p.referenceNo);
      const isFullyReceived = String(p.delivered_status || '').toUpperCase() === 'FULLY_DELIVERED' || grnSum >= qty - 0.001;
      const isOverdue = !isFullyReceived && Boolean(p.expectedDelivery && new Date(p.expectedDelivery) < now);
      return {
        id: p.id,
        ref: p.referenceNo,
        supplier: p.supplier_name,
        material: p.name,
        status: p.status,
        deliveredStatus: p.delivered_status,
        uom: normalizeUom(p.uom_abbr),
        orderedQty: r2(qty),
        actualGrnReceivedQty: r2(grnSum),
        staleTotalReceivedQtyCol: r2(staleCol),
        isStaleColumn: isStale,
        pendingQty: r2(Math.max(0, qty - grnSum)),
        expectedDelivery: p.expectedDelivery,
        invoiceDate: p.supplier_invoice_date || p.createdAt,
        grandTotal: r2(buildPoValue(p)),
        paidAmount: r2(p.paid_amount),
        hasBill: Boolean(p.supplier_invoice_no),
        grnCount: (grnsByPo.get(p.id) || []).length,
        isFullyReceived,
        isOverdue,
      };
    });

    // Open / overdue PO counts are current operational status (as of today); Register table respects the selected date range
    const openPos = allPoRows.filter((p) => !p.isFullyReceived);
    const overduePos = openPos.filter((p) => p.isOverdue);
    const poRows = allPoRows
      .filter((row) => inDateRange(row.invoiceDate, start, end))
      .filter((row) => safeSearchMatch([row.ref, row.supplier, row.material, row.status], search));
    const pendingApprovalPos = filteredPos.filter((p) => String(p.status).toUpperCase() === 'PENDING');

    // GRN QC status donut & supplier on-time %
    const qcMap = {};
    const supOtd = {};
    const seenPoIdsForDedup = new Set();
    let dedupLinkedPoValue = 0;
    let rawLinkedPoValueSum = 0;
    let totalReceivedGrn = 0;
    let totalRejectedGrn = 0;
    let grnOnTime = 0;
    let grnWithExpected = 0;

    for (const g of grnCur) {
      qcMap[g.status] = (qcMap[g.status] || 0) + 1;
      const poVal = num(g.po_grand_total) || num(g.po_amount);
      rawLinkedPoValueSum += poVal;
      if (!seenPoIdsForDedup.has(g.poId)) {
        seenPoIdsForDedup.add(g.poId);
        dedupLinkedPoValue += poVal;
      }
      const gItems = grnItemsByGrn.get(g.id) || [];
      for (const gi of gItems) {
        totalReceivedGrn += num(gi.actualReceivedQty);
        totalRejectedGrn += num(gi.rejectedQty);
      }
      if (g.po_expected_delivery && g.receivedDate) {
        grnWithExpected += 1;
        const onTime = new Date(g.receivedDate) <= new Date(g.po_expected_delivery);
        if (onTime) grnOnTime += 1;
        const sn = g.supplier_name || 'Unknown';
        supOtd[sn] = supOtd[sn] || { supplier: sn, total: 0, onTime: 0 };
        supOtd[sn].total += 1;
        if (onTime) supOtd[sn].onTime += 1;
      }
    }
    const supplierOnTime = Object.values(supOtd)
      .map((s) => ({ supplier: s.supplier, total: s.total, onTime: s.onTime, onTimePct: r2((s.onTime / s.total) * 100) }))
      .sort((a, b) => a.onTimePct - b.onTimePct || b.total - a.total)
      .slice(0, 15);

    const pendingBills = filteredGrns.filter((g) => !g.invoiceNumber && !g.po_invoice_no).length;
    const labResCur = grnLabResults.filter((r) => inDateRange(r.createdAt, start, end));
    const pagedPos = paginate(poRows, page, pageSize);

    return {
      range,
      notFilteredBy: getNotFilteredKeys('purchase', activeDimKeys),
      metrics: {
        approvedPoValue: makeMetric({ value: r2(poCur.reduce((s, p) => s + buildPoValue(p), 0)), previousValue: prevStart ? r2(poPrev.reduce((s, p) => s + buildPoValue(p), 0)) : null, status: poCur.length > 0 ? 'available' : 'empty', count: poCur.length }),
        pendingApprovals: makeMetric({ value: pendingApprovalPos.length, status: 'available', valueAmount: r2(pendingApprovalPos.reduce((s, p) => s + buildPoValue(p), 0)) }),
        openPos: makeMetric({ value: openPos.length, status: 'available', note: staleColumnPos.length ? `${staleColumnPos.length} PO(s) have stale total_received_qty=0 (${staleColumnPos.slice(0, 10).join(', ')}); computed using SUM(GRNReceiveItem.actualReceivedQty)` : null }),
        overduePos: makeMetric({ value: overduePos.length, status: 'available' }),
        grnCount: makeMetric({ value: grnCur.length, previousValue: prevStart ? grnPrev.length : null, status: grnCur.length > 0 ? 'available' : 'empty', dedupPoValue: r2(dedupLinkedPoValue), rawJoinedPoValue: r2(rawLinkedPoValueSum), duplicatePoJoinDiff: r2(rawLinkedPoValueSum - dedupLinkedPoValue) }),
        pendingPurchaseBills: makeMetric({ value: pendingBills, status: 'available' }),
        rejectionPct: makeMetric({ value: totalReceivedGrn > 0 ? r2((totalRejectedGrn / totalReceivedGrn) * 100) : null, status: grnCur.length > 0 ? 'available' : 'empty', note: `Lab item tests failed: ${labResCur.filter((x) => !x.passed).length}/${labResCur.length}` }),
        supplierOnTimePct: makeMetric({ value: grnWithExpected > 0 ? r2((grnOnTime / grnWithExpected) * 100) : null, status: grnWithExpected > 0 ? 'available' : 'empty', onTime: grnOnTime, total: grnWithExpected }),
        priceVarianceTotal: makeMetric({ value: r2(totalPriceVariance), status: linesWithMasterRate > 0 ? 'available' : 'empty', note: `${linesWithMasterRate}/${totalLines} lines matched non-zero RawMaterial.ratePerUnit` }),
        purchaseReturns: makeMetric({ value: purchaseReturnsCount, status: purchaseReturnsCount > 0 ? 'available' : 'empty', note: purchaseReturnsCount === 0 ? 'No data yet (PurchaseReturn table has 0 rows)' : null }),
      },
      poTrend,
      top10Suppliers,
      top10Materials,
      orderedVsReceivedByUom,
      qcStatusDonut: Object.entries(qcMap).map(([name, value]) => ({ name, value })),
      supplierOnTime,
      priceVarianceChart: priceVariances.sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance)).slice(0, 15),
      poList: pagedPos.rows,
      poListPagination: pagedPos.pagination,
    };
  }

  // ─────────────────────────── 4. INVENTORY TAB ───────────────────────────
  async getInventory(filters) {
    const { range, dims, activeDimKeys, page, pageSize, search } = filters;
    const { start, end, days, groupBy } = range;
    const now = new Date();
    const d90 = new Date(now.getTime() - 90 * 86400000);

    const [
      rmCore, rawMaterials, rmBatches,
      finishedProducts, stockLevels, fgLots, fpMovements,
      rmUsages, invoicedCogsAgg, labInvCount, nonInvCount,
    ] = await Promise.all([
      getRmCoreAllTime(),
      prisma.rawMaterial.findMany({ include: { uoms: true } }),
      prisma.inventoryBatch.findMany({ include: { uom: true } }),
      prisma.finishedProduct.findMany({ where: { deletedAt: null }, include: { unit: true, category: true } }),
      prisma.productStockLevel.findMany(),
      prisma.$queryRawUnsafe(`
        SELECT l.product_id, l.product_batch_no, l.remaining_qty, l.unit_cost, l.created_at, l.expiry_date,
               p.code, p.name, p.category_id, u.abbreviation AS uom
        FROM finished_product_stock_lots l
        JOIN products p ON p.id = l.product_id
        LEFT JOIN "UOM" u ON u.id = p.unit_id
        WHERE l.remaining_qty > 0
      `),
      prisma.productStockMovement.findMany({ select: { productId: true, direction: true, quantity: true, createdAt: true } }),
      prisma.$queryRawUnsafe(`
        SELECT u.rm_id, u.actual_used_qty, u.total_cost, u.selected_uom,
               pb.start_date, rm.name AS rm_name, rm.code AS rm_code
        FROM production_batch_rm_usage u
        JOIN production_batches pb ON pb.id = u.batch_id
        JOIN "RawMaterial" rm ON rm.id = u.rm_id
        WHERE pb.deleted_at IS NULL
      `),
      prisma.$queryRawUnsafe(`
        SELECT COALESCE(SUM(total_cost), 0)::numeric(14,2) AS cogs
        FROM customer_orders
        WHERE deleted_at IS NULL
          AND type IN ('Invoice', 'Tax Invoice', 'POS')
          AND COALESCE(is_sample, false) = false
          AND UPPER(COALESCE(status, '')) NOT IN ('CANCELLED', 'VOID', 'DELETED')
      `),
      prisma.labInventoryItem.count(),
      prisma.nonInventoryItem.count(),
    ]);

    const rmFiltered = rawMaterials.filter((r) => matchIdOrName(dims.rawMaterial, r.id, r.name));
    const rmIdSet = new Set(rmFiltered.map((r) => r.id));
    const fpFiltered = finishedProducts.filter((p) =>
      matchIdOrName(dims.product, p.id, p.name) &&
      matchSet(dims.productCategory, p.categoryId)
    );
    const fpIdSet = new Set(fpFiltered.map((p) => p.id));
    const ropMap = Object.fromEntries(stockLevels.map((s) => [s.productId, num(s.reorderPoint)]));

    const rmMaterialsCore = (rmCore.materials || []).filter((m) => rmIdSet.has(m.id));
    const rmValueFifoIncl = r2(rmMaterialsCore.reduce((s, m) => s + num(m.valuation), 0));
    const rmValueFifoExcl = r2(rmMaterialsCore.reduce((s, m) => s + num(m.valuationBreakdown?.availableExclTax ?? m.valueWithoutTax ?? 0), 0));
    const rmSum = rmCore.summary || {};

    const fgLotsFiltered = fgLots.filter((l) => fpIdSet.has(l.product_id));
    const fgAtLotCost = r2(fgLotsFiltered.reduce((s, l) => s + num(l.remaining_qty) * num(l.unit_cost), 0));
    const fgAtSalePrice = r2(fpFiltered.reduce((s, p) => s + num(p.currentStock) * num(p.salePrice), 0));
    const fgAtMasterCost = r2(fpFiltered.reduce((s, p) => s + num(p.currentStock) * num(p.totalCost), 0));

    // RM ageing (lot count + qty grouped by UOM; NOT mixed units or fake money)
    const rmAge = { '0-30': { count: 0, byUom: {} }, '31-60': { count: 0, byUom: {} }, '61-90': { count: 0, byUom: {} }, '90+': { count: 0, byUom: {} } };
    let expiredRmLots = 0;
    for (const b of rmBatches) {
      if (!rmIdSet.has(b.rawMaterialId) || num(b.netQty) <= 0) continue;
      const bk = ageBucket(b.createdAt, now);
      const u = normalizeUom(b.uom?.abbreviation);
      rmAge[bk].count += 1;
      rmAge[bk].byUom[u] = r2((rmAge[bk].byUom[u] || 0) + num(b.netQty));
      if (b.expiryDate && new Date(b.expiryDate) <= now) expiredRmLots += 1;
    }
    const rmAgeingSeries = Object.entries(rmAge).map(([bucket, d]) => ({
      bucket,
      lotCount: d.count,
      byUom: Object.entries(d.byUom).map(([uom, qty]) => ({ uom, qty })),
      kgQty: d.byUom.KG || 0,
      gQty: d.byUom.G || 0,
      lQty: d.byUom.L || 0,
      mlQty: d.byUom.ML || 0,
      nosQty: d.byUom.NOS || 0,
    }));

    // FG ageing at lot unit_cost
    const fgAgeMap = { '0-30': { count: 0, valueAtCost: 0 }, '31-60': { count: 0, valueAtCost: 0 }, '61-90': { count: 0, valueAtCost: 0 }, '90+': { count: 0, valueAtCost: 0 } };
    for (const l of fgLotsFiltered) {
      const bk = ageBucket(l.created_at, now);
      fgAgeMap[bk].count += 1;
      fgAgeMap[bk].valueAtCost = r2(fgAgeMap[bk].valueAtCost + num(l.remaining_qty) * num(l.unit_cost));
    }
    const fgAgeingSeries = Object.entries(fgAgeMap).map(([bucket, d]) => ({ bucket, lotCount: d.count, valueAtCost: d.valueAtCost }));

    // Consumption trend (monetary cost + grouped qty by period)
    const consBuckets = {};
    const consByRm = {};
    for (const u of rmUsages) {
      if (!rmIdSet.has(u.rm_id) || !inDateRange(u.start_date, start, end)) continue;
      const k = bucketKey(u.start_date, groupBy);
      if (k) {
        if (!consBuckets[k]) consBuckets[k] = { cost: 0, lines: 0 };
        consBuckets[k].cost += num(u.total_cost);
        consBuckets[k].lines += 1;
      }
      consByRm[u.rm_id] = (consByRm[u.rm_id] || 0) + num(u.actual_used_qty);
    }
    const consumptionTrend = toSortedTrend(consBuckets, ['cost', 'lines']);

    // Per-item stock days (never summing mixed UOMs!)
    const periodDays = days || 90;
    const activeRm90 = new Set(rmUsages.filter((u) => new Date(u.start_date) >= d90).map((u) => u.rm_id));
    const activeFp90 = new Set(fpMovements.filter((m) => new Date(m.createdAt) >= d90).map((m) => m.productId));

    const rmRows = rmFiltered
      .map((rm) => {
        const cons = consByRm[rm.id] || 0;
        const avgDaily = cons / periodDays;
        const stock = num(rm.currentStock);
        const coreRow = rmMaterialsCore.find((m) => m.id === rm.id);
        return {
          id: rm.id,
          code: rm.code,
          name: rm.name,
          uom: normalizeUom(coreRow?.uom || rm.consumptionUnit || rm.uoms?.[0]?.abbreviation),
          currentStock: r2(stock),
          availableStock: r2(num(coreRow?.availableStock ?? stock)),
          alertLevel: r2(rm.alertLevel),
          valuationFifo: r2(num(coreRow?.valuation)),
          avgDailyConsumption: r2(avgDaily),
          stockDays: avgDaily > 0 ? r2(stock / avgDaily) : null,
          nonMoving90d: stock > 0 && !activeRm90.has(rm.id),
        };
      })
      .filter((r) => safeSearchMatch([r.code, r.name], search))
      .sort((a, b) => b.valuationFifo - a.valuationFifo);

    const rmNoAlertCount = rmFiltered.filter((r) => num(r.alertLevel) <= 0).length;
    const rmOutOfStock = rmFiltered.filter((r) => num(r.currentStock) <= 0).length;
    const rmBelowReorder = rmFiltered.filter((r) => num(r.alertLevel) > 0 && num(r.currentStock) < num(r.alertLevel)).length;
    const fgOutOfStock = fpFiltered.filter((p) => num(p.currentStock) <= 0).length;
    const fgBelowReorder = fpFiltered.filter((p) => {
      const rop = ropMap[p.id] ?? num(p.alertLevel);
      return rop > 0 && num(p.currentStock) < rop;
    }).length;
    const cogs = num(invoicedCogsAgg[0]?.cogs);
    const invTotalCost = rmValueFifoIncl + fgAtLotCost;
    const pagedRm = paginate(rmRows, page, pageSize);

    return {
      range,
      asOfToday: true,
      notFilteredBy: getNotFilteredKeys('inventory', activeDimKeys),
      metrics: {
        rmValueFifoInclTax: makeMetric({ value: rmValueFifoIncl, status: rmFiltered.length > 0 ? 'available' : 'empty', note: 'As of today · FIFO PO lots via computeRmStockCore' }),
        rmValueFifoExclTax: makeMetric({ value: rmValueFifoExcl, status: 'available' }),
        wipQty: makeMetric({ value: r2(num(rmSum.totalInProgressStock)), status: 'partial', note: 'Quantity only (no monetary WIP valuation column in schema)' }),
        fgValueAtLotCost: makeMetric({ value: fgAtLotCost, status: fgLotsFiltered.length > 0 ? 'partial' : 'empty', note: `Sale price value: ₹${fgAtSalePrice.toLocaleString('en-IN')} · Master total_cost: ₹${fgAtMasterCost.toLocaleString('en-IN')}` }),
        storesAndSpares: makeMetric({ value: null, status: 'missing', note: `Not tracked (NonInventoryItem has ${nonInvCount} row without stock qty; LabInventoryItem has ${labInvCount} rows)` }),
        rmOutOfStock: makeMetric({ value: rmOutOfStock, status: 'available' }),
        rmBelowReorder: makeMetric({ value: rmBelowReorder, status: rmNoAlertCount === rmFiltered.length ? 'partial' : 'available', note: `${rmNoAlertCount}/${rmFiltered.length} raw materials have no alertLevel set` }),
        rmNoAlertLevelCount: rmNoAlertCount,
        fgOutOfStock: makeMetric({ value: fgOutOfStock, status: 'available' }),
        fgBelowReorder: makeMetric({ value: fgBelowReorder, status: 'available' }),
        expiredRmLots: makeMetric({ value: expiredRmLots, status: 'available' }),
        nonMovingRm90d: makeMetric({ value: rmFiltered.filter((r) => num(r.currentStock) > 0 && !activeRm90.has(r.id)).length, status: 'available' }),
        nonMovingFg90d: makeMetric({ value: fpFiltered.filter((p) => num(p.currentStock) > 0 && !activeFp90.has(p.id)).length, status: 'available' }),
        inventoryTurnover: makeMetric({ value: cogs > 0 && invTotalCost > 0 ? r2(cogs / invTotalCost) : null, status: cogs > 0 ? 'available' : 'empty', note: cogs === 0 ? 'No data yet (0 invoiced COGS)' : 'COGS ÷ current inventory (RM FIFO + FG lot cost)' }),
      },
      valueByTypeDonut: [
        { name: 'Raw Material (FIFO incl. GST)', value: rmValueFifoIncl },
        { name: 'Finished Goods (Lot Cost)', value: fgAtLotCost },
      ].filter((x) => x.value > 0),
      rmAgeingNote: 'RM ageing is shown as lot count & quantities grouped by normalized UOM (not monetary sum — InventoryBatch has no unitCost column).',
      rmAgeingSeries,
      fgAgeingSeries,
      consumptionTrend,
      rmItems: pagedRm.rows,
      rmItemsPagination: pagedRm.pagination,
    };
  }

  // ─────────────────────────── 5. PRODUCTION TAB ───────────────────────────
  async getProduction(filters) {
    const { range, dims, activeDimKeys, page, pageSize, search } = filters;
    const { start, end, groupBy } = range;

    const [batches, batchDays, batchDayOutputs, rmUsages, outputDetails, productBomCount, prodLossCount] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT pb.id, pb.reference_no, pb.batch_no, pb.status, pb.machine_line, pb.shift,
               pb.start_date, pb.complete_date, pb.quantity, pb.partially_done_quantity,
               pb.actual_output, pb.good_quantity, pb.rejected_quantity, pb.scrap_quantity,
               pb.total_cost, pb.grand_total, pb.cost_per_unit, pb.eb_total_cost,
               pb.labour_total_cost, pb.overhead_amt, pb.product_id,
               p.name AS product_name, p.category_id
        FROM production_batches pb
        LEFT JOIN products p ON p.id = pb.product_id
        WHERE pb.deleted_at IS NULL
        ORDER BY pb.start_date DESC
      `),
      prisma.$queryRawUnsafe(`SELECT id, batch_id, production_date, status, total_output_qty, total_rejected_qty, opening_mix_ml, allocated_mix_ml, waste_ml, remaining_mix_ml, day_grand_total FROM production_batch_days`),
      prisma.$queryRawUnsafe(`SELECT batch_id, day_id, product_id, product_name, theoretical_qty, actual_yield, reject_output, total_cost, unit_cost, created_at FROM production_batch_day_outputs`),
      prisma.$queryRawUnsafe(`
        SELECT u.batch_id, u.rm_id, u.required_qty, u.actual_used_qty, u.total_cost, u.selected_uom,
               rm.name AS rm_name
        FROM production_batch_rm_usage u
        JOIN "RawMaterial" rm ON rm.id = u.rm_id
      `),
      prisma.$queryRawUnsafe(`SELECT batch_id, good_qty, rejected_qty, rework_qty, scrap_qty, yield_percentage, created_at FROM production_output_details`),
      prisma.productBOM.count(),
      prisma.productionLoss.count(),
    ]);

    const filteredBatches = batches.filter((b) => {
      if (!matchSet(dims.productionLine, b.machine_line || 'Unassigned')) return false;
      if (!matchSet(dims.batchStatus, b.status)) return false;
      if (!matchIdOrName(dims.product, b.product_id, b.product_name)) return false;
      if (!matchSet(dims.productCategory, b.category_id)) return false;
      if (dims.rawMaterial.length > 0) {
        const used = rmUsages.some((u) => u.batch_id === b.id && matchIdOrName(dims.rawMaterial, u.rm_id, u.rm_name));
        if (!used) return false;
      }
      return inDateRange(b.start_date, start, end);
    });

    const bIds = new Set(filteredBatches.map((b) => b.id));
    const daysByBatch = new Map();
    for (const bd of batchDays) {
      if (!daysByBatch.has(bd.batch_id)) daysByBatch.set(bd.batch_id, []);
      daysByBatch.get(bd.batch_id).push(bd);
    }
    const dayDateByDayId = new Map(batchDays.map((d) => [d.id, d.production_date]));
    const outputsFiltered = batchDayOutputs.filter((o) => bIds.has(o.batch_id));
    const usagesFiltered = rmUsages.filter((u) => bIds.has(u.batch_id));
    const outDetFiltered = outputDetails.filter((o) => bIds.has(o.batch_id));

    const headerPlannedTotal = r2(filteredBatches.reduce((s, b) => s + num(b.quantity), 0));
    const dayOutputPlanned = r2(outputsFiltered.reduce((s, o) => s + num(o.theoretical_qty), 0));
    const dayOutputGood = r2(outputsFiltered.reduce((s, o) => s + num(o.actual_yield), 0));
    const dayOutputReject = r2(outputsFiltered.reduce((s, o) => s + num(o.reject_output), 0));
    const batchHeaderCost = r2(filteredBatches.reduce((s, b) => s + (num(b.total_cost) || num(b.grand_total)), 0));
    const dayOutputCost = r2(outputsFiltered.reduce((s, o) => s + num(o.total_cost), 0));

    // Daily / period combo & cost-per-unit trend
    const dailyMap = {};
    for (const bd of batchDays.filter((d) => bIds.has(d.batch_id))) {
      const k = bucketKey(bd.production_date, groupBy);
      if (!k) continue;
      if (!dailyMap[k]) dailyMap[k] = { planned: 0, actual: 0, rejected: 0, cost: 0 };
      dailyMap[k].actual += num(bd.total_output_qty);
      dailyMap[k].rejected += num(bd.total_rejected_qty);
      dailyMap[k].cost += num(bd.day_grand_total);
    }
    for (const o of outputsFiltered) {
      const dt = dayDateByDayId.get(o.day_id) || o.created_at;
      const k = bucketKey(dt, groupBy);
      if (!k) continue;
      if (!dailyMap[k]) dailyMap[k] = { planned: 0, actual: 0, rejected: 0, cost: 0 };
      dailyMap[k].planned += num(o.theoretical_qty);
    }
    const plannedVsActual = toSortedTrend(dailyMap, ['planned', 'actual', 'rejected', 'cost']).map((r) => ({
      ...r,
      yieldPct: r.actual + r.rejected > 0 ? r2((r.actual / (r.actual + r.rejected)) * 100) : null,
      costPerUnit: r.actual > 0 && r.cost > 0 ? r2(r.cost / r.actual) : null,
    }));

    // Batches by status donut
    const stMap = {};
    for (const b of filteredBatches) stMap[b.status] = (stMap[b.status] || 0) + 1;

    // Standard vs actual RM consumption grouped by UOM
    const consUom = {};
    for (const u of usagesFiltered) {
      const uom = normalizeUom(u.selected_uom);
      if (!consUom[uom]) consUom[uom] = { uom, required: 0, actual: 0, cost: 0 };
      consUom[uom].required = r2(consUom[uom].required + num(u.required_qty));
      consUom[uom].actual = r2(consUom[uom].actual + num(u.actual_used_qty));
      consUom[uom].cost = r2(consUom[uom].cost + num(u.total_cost));
    }

    // Legacy production_output_details scrap summary
    const legacyGood = r2(outDetFiltered.reduce((s, o) => s + num(o.good_qty), 0));
    const legacyRej = r2(outDetFiltered.reduce((s, o) => s + num(o.rejected_qty), 0));
    const legacyRework = r2(outDetFiltered.reduce((s, o) => s + num(o.rework_qty), 0));
    const legacyScrap = r2(outDetFiltered.reduce((s, o) => s + num(o.scrap_qty), 0));
    const legacyTotal = legacyGood + legacyRej + legacyRework + legacyScrap;

    // Batch table
    const batchRows = filteredBatches.map((b) => {
      const bDays = daysByBatch.get(b.id) || [];
      const bOuts = outputsFiltered.filter((o) => o.batch_id === b.id);
      const bGood = r2(bOuts.reduce((s, o) => s + num(o.actual_yield), 0));
      const bOutCost = r2(bOuts.reduce((s, o) => s + num(o.total_cost), 0));
      const bHeadCost = r2(num(b.total_cost) || num(b.grand_total));
      return {
        id: b.id,
        referenceNo: b.reference_no,
        batchNo: b.batch_no,
        productName: b.product_name || 'Multi-Product Batch',
        machineLine: b.machine_line || 'Unassigned',
        shift: b.shift || '—',
        status: b.status,
        startDate: b.start_date,
        headerPlannedQty: r2(b.quantity),
        goodOutputQty: bGood,
        progressPct: num(b.quantity) > 0 ? r2(Math.min(100, (bGood / num(b.quantity)) * 100)) : null,
        daysLogged: bDays.length,
        batchHeaderCost: bHeadCost,
        dayOutputCost: bOutCost,
        costPerUnitHeaderBasis: bGood > 0 ? r2(bHeadCost / bGood) : null,
        costPerUnitDayOutputBasis: bGood > 0 ? r2(bOutCost / bGood) : null,
      };
    }).filter((r) => safeSearchMatch([r.referenceNo, r.batchNo, r.productName, r.status, r.machineLine], search));
    const pagedBatches = paginate(batchRows, page, pageSize);

    return {
      range,
      notFilteredBy: getNotFilteredKeys('production', activeDimKeys),
      metrics: {
        planAchievementDayOutputPct: makeMetric({ value: dayOutputPlanned > 0 ? r2((dayOutputGood / dayOutputPlanned) * 100) : null, status: outputsFiltered.length > 0 ? 'available' : 'empty', note: `${dayOutputGood} good ÷ ${dayOutputPlanned} day-output theoretical` }),
        planAchievementBatchHeaderPct: makeMetric({ value: headerPlannedTotal > 0 ? r2((dayOutputGood / headerPlannedTotal) * 100) : null, status: filteredBatches.length > 0 ? 'partial' : 'empty', note: `${dayOutputGood} good ÷ ${headerPlannedTotal} batch header planned (batches still in progress)` }),
        yieldPct: makeMetric({ value: dayOutputGood + dayOutputReject > 0 ? r2((dayOutputGood / (dayOutputGood + dayOutputReject)) * 100) : null, status: outputsFiltered.length > 0 ? 'available' : 'empty' }),
        scrapPctLegacy: makeMetric({ value: legacyTotal > 0 ? r2((legacyScrap / legacyTotal) * 100) : null, status: outDetFiltered.length > 0 ? 'partial' : 'empty', note: `${outDetFiltered.length} production_output_details rows (scrap ${legacyScrap} / ${legacyTotal}); production_loss has ${prodLossCount} rows` }),
        costPerUnitBatchHeader: makeMetric({ value: dayOutputGood > 0 ? r2(batchHeaderCost / dayOutputGood) : null, status: 'partial', note: `Batch header total cost ₹${batchHeaderCost.toLocaleString('en-IN')} ÷ ${dayOutputGood} good units` }),
        costPerUnitDayOutput: makeMetric({ value: dayOutputGood > 0 ? r2(dayOutputCost / dayOutputGood) : null, status: 'partial', note: `Day output total cost ₹${dayOutputCost.toLocaleString('en-IN')} ÷ ${dayOutputGood} good units` }),
        capacityUtilisationPct: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no line/machine available capacity table)' }),
        bomRowsCount: productBomCount,
      },
      plannedVsActual,
      batchesByStatusDonut: Object.entries(stMap).map(([name, value]) => ({ name, value })),
      standardVsActualConsumptionByUom: Object.values(consUom),
      batchList: pagedBatches.rows,
      batchListPagination: pagedBatches.pagination,
    };
  }

  // ─────────────────────────── 6. QUALITY & DISPATCH TAB ───────────────────────────
  async getQuality(filters) {
    const { range, dims, activeDimKeys } = filters;
    const { start, end, groupBy } = range;
    const now = new Date();
    const plus30 = new Date(now.getTime() + 30 * 86400000);

    const [
      labProdTests, grnLabResults, outputDetails, machineLogs, prodLosses,
      assets, deliveries,
    ] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT result, action, created_at FROM lab_production_test`),
      prisma.$queryRawUnsafe(`
        SELECT lr.passed, lr."createdAt", lt."grnId", g.status AS grn_status,
               po."supplierId", COALESCE(s.name, 'Unknown') AS supplier_name
        FROM "GRNLabTestResult" lr
        JOIN "GRNLabTest" lt ON lt.id = lr."labTestId"
        JOIN "GRNReceive" g ON g.id = lt."grnId"
        LEFT JOIN "RawMaterialPO" po ON po.id = g."poId"
        LEFT JOIN "Supplier" s ON s.id = po."supplierId"
      `),
      prisma.$queryRawUnsafe(`SELECT good_qty, rejected_qty, rework_qty, scrap_qty, created_at FROM production_output_details`),
      prisma.$queryRawUnsafe(`SELECT machine_id, run_hours, downtime_hours, downtime_reason, created_at FROM production_machine_logs`),
      prisma.$queryRawUnsafe(`SELECT date, total_loss FROM production_loss`),
      prisma.asset.findMany({ select: { assetId: true, assetName: true, department: true, status: true, nextMaintenance: true, warrantyExpiry: true } }),
      prisma.$queryRawUnsafe(`
        SELECT d.id, d.order_id, d.delivery_date, d.quantity, d.status,
               co.doc_no, co.type, co.delivery_date AS promised_date
        FROM customer_order_deliveries d
        JOIN customer_orders co ON co.id = d.order_id
        WHERE co.deleted_at IS NULL
      `),
    ]);

    const lpCur = labProdTests.filter((t) => inDateRange(t.created_at, start, end));
    const grnLabCur = grnLabResults.filter((r) =>
      matchIdOrName(dims.supplier, r.supplierId, r.supplier_name) &&
      matchSet(dims.grnQcStatus, r.grn_status) &&
      inDateRange(r.createdAt, start, end)
    );
    const grnPass = grnLabCur.filter((x) => x.passed).length;
    const grnFail = grnLabCur.filter((x) => !x.passed).length;
    const lpPass = lpCur.filter((x) => String(x.result || '').toLowerCase() === 'pass').length;
    const lpFail = lpCur.filter((x) => String(x.result || '').toLowerCase() === 'fail').length;

    // Exclude Quotations from dispatch status & on-time calculation (Problem #10)
    const soDeliveries = deliveries.filter((d) => String(d.type) !== 'Quotation' && inDateRange(d.delivery_date, start, end));
    const quotationDeliveries = deliveries.filter((d) => String(d.type) === 'Quotation');
    const dispatchStatusMap = {};
    const onTimeTrendMap = {};
    let onTimeCount = 0;
    let deliveredCount = 0;
    for (const d of soDeliveries) {
      dispatchStatusMap[d.status] = (dispatchStatusMap[d.status] || 0) + 1;
      if (String(d.status).toLowerCase() === 'delivered') {
        deliveredCount += 1;
        const ok = d.promised_date && new Date(d.delivery_date) <= new Date(d.promised_date);
        if (ok) onTimeCount += 1;
        const k = bucketKey(d.delivery_date, groupBy);
        if (k) {
          if (!onTimeTrendMap[k]) onTimeTrendMap[k] = { total: 0, onTime: 0 };
          onTimeTrendMap[k].total += 1;
          if (ok) onTimeTrendMap[k].onTime += 1;
        }
      }
    }
    const onTimeTrend = toSortedTrend(onTimeTrendMap, ['total', 'onTime']).map((r) => ({
      ...r,
      onTimePct: r.total > 0 ? r2((r.onTime / r.total) * 100) : null,
    }));

    const outCur = outputDetails.filter((o) => inDateRange(o.created_at, start, end));
    const mlCur = machineLogs.filter((l) => inDateRange(l.created_at, start, end));
    const runHrs = mlCur.reduce((s, l) => s + num(l.run_hours), 0);
    const downHrs = mlCur.reduce((s, l) => s + num(l.downtime_hours), 0);

    const assetsFiltered = assets.filter((a) => matchSet(dims.department, a.department));
    const maintOverdue = assetsFiltered.filter((a) => a.nextMaintenance && new Date(a.nextMaintenance) < now);
    const maintDue30 = assetsFiltered.filter((a) => a.nextMaintenance && new Date(a.nextMaintenance) >= now && new Date(a.nextMaintenance) <= plus30);

    return {
      range,
      notFilteredBy: getNotFilteredKeys('quality', activeDimKeys),
      metrics: {
        productionFpyPct: makeMetric({ value: lpCur.length > 0 ? r2((lpPass / lpCur.length) * 100) : null, status: lpCur.length > 0 ? 'available' : 'empty', note: lpCur.length === 0 ? 'No data yet (lab_production_test has 0 rows)' : `${lpPass}/${lpCur.length} passed` }),
        grnLabPassPct: makeMetric({ value: grnLabCur.length > 0 ? r2((grnPass / grnLabCur.length) * 100) : null, status: grnLabCur.length > 0 ? 'available' : 'empty', note: `${grnPass} passed / ${grnFail} failed` }),
        reworkQty: makeMetric({ value: outCur.length > 0 ? r2(outCur.reduce((s, o) => s + num(o.rework_qty), 0)) : null, status: outCur.length > 0 ? 'partial' : 'empty' }),
        rejectedQty: makeMetric({ value: outCur.length > 0 ? r2(outCur.reduce((s, o) => s + num(o.rejected_qty), 0)) : null, status: outCur.length > 0 ? 'partial' : 'empty' }),
        rejectionCost: makeMetric({ value: prodLosses.length > 0 ? r2(prodLosses.filter((l) => inDateRange(l.date, start, end)).reduce((s, l) => s + num(l.total_loss), 0)) : null, status: prodLosses.length > 0 ? 'available' : 'empty', note: prodLosses.length === 0 ? 'No data yet (production_loss has 0 rows)' : null }),
        customerComplaints: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no customer complaints table)' }),
        machineDowntimeHours: makeMetric({ value: mlCur.length > 0 ? r2(downHrs) : null, status: mlCur.length > 0 ? 'available' : 'empty', note: mlCur.length === 0 ? 'No data yet (production_machine_logs has 0 rows)' : `${r2(runHrs)} run hrs` }),
        oee: makeMetric({ value: null, status: 'empty', note: mlCur.length === 0 ? 'No data yet (production_machine_logs has 0 rows; hardcoded 92.4×88×98.2 removed)' : 'Requires ideal cycle time & production FPY' }),
        onTimeDispatchPct: makeMetric({ value: deliveredCount > 0 ? r2((onTimeCount / deliveredCount) * 100) : null, status: deliveredCount > 0 ? 'available' : 'empty', note: quotationDeliveries.length > 0 ? `${quotationDeliveries.length} Quotation delivery row(s) excluded from SO dispatch metrics` : null }),
      },
      passVsFail: [
        { source: 'Production QC (lab_production_test)', pass: lpPass, fail: lpFail },
        { source: 'GRN Lab Tests (GRNLabTestResult)', pass: grnPass, fail: grnFail },
      ],
      dispatchStatusDonut: Object.entries(dispatchStatusMap).map(([name, value]) => ({ name, value })),
      onTimeTrend,
      maintenanceDue: [...maintOverdue, ...maintDue30].map((a) => ({
        assetId: a.assetId,
        assetName: a.assetName,
        department: a.department,
        status: a.status,
        nextMaintenance: a.nextMaintenance,
        isOverdue: Boolean(a.nextMaintenance && new Date(a.nextMaintenance) < now),
      })),
      totalActiveAssets: assetsFiltered.filter((a) => a.status === 'Active').length,
    };
  }

  // ─────────────────────────── 7. EXPENSES TAB ───────────────────────────
  async getExpenses(filters) {
    const { range, dims, activeDimKeys, page, pageSize, search } = filters;
    const { start, end, prevStart, prevEnd, groupBy } = range;

    const [expenses, budgets] = await Promise.all([
      prisma.expense.findMany({
        select: {
          id: true, expenseNumber: true, title: true, category: true, date: true,
          amount: true, taxableAmount: true, totalAmount: true,
          cgstAmount: true, sgstAmount: true, igstAmount: true,
          paymentStatus: true, paidAmount: true, paymentMode: true,
          supplierId: true, supplierName: true, invoiceNo: true,
        },
        orderBy: { date: 'desc' },
      }),
      prisma.departmentBudget.findMany({ orderBy: { department: 'asc' } }),
    ]);

    const filtered = expenses.filter((e) => {
      if (!matchSet(dims.expenseCategory, e.category)) return false;
      if (!matchIdOrName(dims.supplier, e.supplierId, e.supplierName)) return false;
      if (dims.paymentStatus.length > 0) {
        const ps = String(e.paymentStatus || 'PAID').toUpperCase();
        const normPs = ps.includes('PARTIAL') ? 'PARTIAL' : ps === 'PAID' ? 'PAID' : 'UNPAID';
        if (!matchSet(dims.paymentStatus, normPs) && !matchSet(dims.paymentStatus, ps)) return false;
      }
      return true;
    });

    const cur = filtered.filter((e) => inDateRange(e.date, start, end));
    const prev = prevStart ? filtered.filter((e) => inDateRange(e.date, prevStart, prevEnd)) : [];
    const totalWithTax = r2(cur.reduce((s, e) => s + (num(e.totalAmount) || num(e.amount)), 0));
    const prevTotal = prevStart ? r2(prev.reduce((s, e) => s + (num(e.totalAmount) || num(e.amount)), 0)) : null;
    const totalGst = r2(cur.reduce((s, e) => s + num(e.cgstAmount) + num(e.sgstAmount) + num(e.igstAmount), 0));
    const totalExcl = r2(cur.reduce((s, e) => s + (num(e.taxableAmount) || ((num(e.totalAmount) || num(e.amount)) - num(e.cgstAmount) - num(e.sgstAmount) - num(e.igstAmount))), 0));

    const trendMap = {};
    const catMap = {};
    let paidAmt = 0;
    let unpaidAmt = 0;
    let paidCount = 0;
    let unpaidCount = 0;

    for (const e of cur) {
      const tot = num(e.totalAmount) || num(e.amount);
      const k = bucketKey(e.date, groupBy);
      if (k) {
        if (!trendMap[k]) trendMap[k] = { total: 0, gst: 0 };
        trendMap[k].total += tot;
        trendMap[k].gst += num(e.cgstAmount) + num(e.sgstAmount) + num(e.igstAmount);
      }
      const cat = e.category || 'Uncategorized';
      catMap[cat] = catMap[cat] || { name: cat, count: 0, value: 0 };
      catMap[cat].count += 1;
      catMap[cat].value = r2(catMap[cat].value + tot);

      if (String(e.paymentStatus || '').toUpperCase() === 'PAID') {
        paidAmt += tot;
        paidCount += 1;
      } else {
        unpaidAmt += tot;
        unpaidCount += 1;
      }
    }

    const categoriesSorted = Object.values(catMap).sort((a, b) => b.value - a.value);
    const listRows = cur
      .map((e) => ({
        id: e.id,
        expenseNumber: e.expenseNumber || '—',
        date: e.date,
        title: e.title,
        category: e.category,
        supplierName: e.supplierName || '—',
        invoiceNo: e.invoiceNo || '—',
        paymentStatus: e.paymentStatus || 'PAID',
        paymentMode: e.paymentMode || '—',
        taxableAmount: r2(num(e.taxableAmount) || num(e.amount)),
        gstAmount: r2(num(e.cgstAmount) + num(e.sgstAmount) + num(e.igstAmount)),
        totalAmount: r2(num(e.totalAmount) || num(e.amount)),
      }))
      .filter((r) => safeSearchMatch([r.expenseNumber, r.title, r.category, r.supplierName, r.invoiceNo], search));
    const paged = paginate(listRows, page, pageSize);

    const budgetRows = budgets
      .filter((b) => matchSet(dims.department, b.department))
      .map((b) => ({
        department: b.department,
        fiscalYear: b.fiscalYear,
        allocated: r2(b.allocated),
        utilized: r2(b.utilized),
        remaining: r2(b.remaining),
        variance: r2(num(b.utilized) - num(b.allocated)),
        utilizationPct: num(b.allocated) > 0 ? r2((num(b.utilized) / num(b.allocated)) * 100) : null,
      }));

    return {
      range,
      notFilteredBy: getNotFilteredKeys('expenses', activeDimKeys),
      metrics: {
        totalExpense: makeMetric({ value: totalWithTax, previousValue: prevTotal, status: cur.length > 0 ? 'available' : 'empty', count: cur.length }),
        totalExpenseExclTax: makeMetric({ value: totalExcl, status: cur.length > 0 ? 'available' : 'empty' }),
        totalGst: makeMetric({ value: totalGst, status: cur.length > 0 ? 'available' : 'empty' }),
        paidAmount: makeMetric({ value: r2(paidAmt), status: 'available', count: paidCount }),
        unpaidAmount: makeMetric({ value: r2(unpaidAmt), status: 'available', count: unpaidCount }),
        pendingApprovals: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no approval column on Expense)' }),
        opExBudgetVariance: makeMetric({ value: null, status: 'missing', note: 'Not tracked (department_budgets are CapEx budgets for Asset POs, not OpEx)' }),
      },
      trend: toSortedTrend(trendMap, ['total', 'gst']),
      categorySplitDonut: categoriesSorted,
      topCategories: categoriesSorted.slice(0, 10),
      departmentCapexBudgets: budgetRows,
      capexNote: 'Department budgets track Capital Expenditure (Asset POs). Do not compare with Operating Expenses above.',
      expenseList: paged.rows,
      expenseListPagination: paged.pagination,
    };
  }

  // ─────────────────────────── 8. FINANCE TAB ───────────────────────────
  async getFinance(filters) {
    const { range, dims, activeDimKeys } = filters;
    const { start, end, prevStart, prevEnd, days, groupBy } = range;
    const [
      ordersBundle, expenses, bankAccounts, stmtBalances,
      payments, payRecon, financeDocs, apAgingRows, liveArRows, gstRows,
    ] = await Promise.all([
      this._fetchOrdersAndItems(),
      prisma.expense.findMany({ select: { category: true, supplierId: true, supplierName: true, paymentStatus: true, amount: true, totalAmount: true, date: true } }),
      prisma.$queryRawUnsafe(`SELECT name, type, opening_balance, current_balance, is_active FROM bank_accounts WHERE is_active = true ORDER BY type, name`),
      prisma.$queryRawUnsafe(`
        SELECT a.account_name, a.bank_name, t.txn_date, t.balance
        FROM bank_statement_accounts a
        LEFT JOIN LATERAL (
          SELECT txn_date, balance FROM bank_txn bt
          WHERE bt.bank_account_id = a.id AND bt.is_deleted = false AND bt.balance IS NOT NULL
          ORDER BY bt.txn_date DESC, bt.sort_order DESC, bt.created_at DESC
          LIMIT 1
        ) t ON true
        ORDER BY a.id
      `),
      prisma.$queryRawUnsafe(`SELECT direction, pay_date, amount, mode FROM payments WHERE COALESCE(is_reversed, false) = false ORDER BY pay_date DESC`),
      prisma.$queryRawUnsafe(`
        SELECT COALESCE(pa.doc_type, 'UNALLOCATED') AS doc_type, p.direction,
               COUNT(DISTINCT p.id)::int AS payment_count,
               ROUND(SUM(COALESCE(pa.amount, p.amount)), 2) AS allocated_amount
        FROM payments p
        LEFT JOIN payment_allocations pa ON pa.payment_id = p.id
        WHERE COALESCE(p.is_reversed, false) = false
        GROUP BY COALESCE(pa.doc_type, 'UNALLOCATED'), p.direction
        ORDER BY p.direction, doc_type
      `),
      prisma.$queryRawUnsafe(`
        SELECT doc_type, doc_no, party_name, direction, due_date, grand_total, paid_amount, balance, is_overdue, overdue_days, age_bucket
        FROM v_finance_documents
      `),
      prisma.$queryRawUnsafe(`SELECT * FROM v_aging_payables ORDER BY total_outstanding DESC`),
      prisma.$queryRawUnsafe(`SELECT * FROM v_aging_receivables ORDER BY total_outstanding DESC`),
      prisma.$queryRawUnsafe(`SELECT * FROM v_gst_register ORDER BY month_key ASC`),
    ]);

    const filteredOrders = this._filterOrders(ordersBundle.orders, ordersBundle.itemsByOrder, dims);
    const invCur = filteredOrders.filter((o) => isInvoiceDoc(o) && inDateRange(o.created_at, start, end));
    const invPrev = prevStart ? filteredOrders.filter((o) => isInvoiceDoc(o) && inDateRange(o.created_at, prevStart, prevEnd)) : [];
    const retCur = ordersBundle.returns.filter((r) => inDateRange(r.createdAt, start, end));
    const retPrev = prevStart ? ordersBundle.returns.filter((r) => inDateRange(r.createdAt, prevStart, prevEnd)) : [];
    const netSales = r2(invCur.reduce((s, o) => s + num(o.total_subtotal), 0) - retCur.reduce((s, x) => s + num(x.refundAmount), 0));
    const prevNetSales = prevStart ? r2(invPrev.reduce((s, o) => s + num(o.total_subtotal), 0) - retPrev.reduce((s, x) => s + num(x.refundAmount), 0)) : null;
    const cogs = r2(invCur.reduce((s, o) => s + num(o.total_cost), 0));
    const prevCogs = prevStart ? r2(invPrev.reduce((s, o) => s + num(o.total_cost), 0)) : null;
    const grossProfit = r2(netSales - cogs);
    const prevGrossProfit = prevStart ? r2(prevNetSales - prevCogs) : null;
    const expFiltered = expenses.filter((e) => {
      if (!matchSet(dims.expenseCategory, e.category)) return false;
      if (!matchIdOrName(dims.supplier, e.supplierId, e.supplierName)) return false;
      if (dims.paymentStatus.length > 0) {
        const ps = String(e.paymentStatus || 'PAID').toUpperCase();
        const normPs = ps.includes('PARTIAL') ? 'PARTIAL' : ps === 'PAID' ? 'PAID' : 'UNPAID';
        if (!matchSet(dims.paymentStatus, normPs) && !matchSet(dims.paymentStatus, ps)) return false;
      }
      return true;
    });
    const totalExp = r2(expFiltered.filter((e) => inDateRange(e.date, start, end)).reduce((s, e) => s + (num(e.totalAmount) || num(e.amount)), 0));
    const creditSales = r2(invCur.filter((o) => String(o.payment_mode || '').toUpperCase() === 'CREDIT' || num(o.amount_paid) < num(o.grand_total)).reduce((s, o) => s + num(o.grand_total), 0));

    // AR (Invoices ONLY) vs Live DB view drift
    const ar = await this._computeArFromInvoicesOnly(ordersBundle.orders, dims, ordersBundle.itemsByOrder);
    const liveViewArTotal = r2(liveArRows.reduce((s, r) => s + num(r.total_outstanding), 0));

    // AP positive vs overpaid credits separated (Problem #3)
    const apDocs = financeDocs.filter((d) => d.direction === 'PAYABLE');
    const apPositive = apDocs.filter((d) => num(d.balance) > 1);
    const apCredits = apDocs.filter((d) => num(d.balance) < -1);
    const apGrossTotal = r2(apPositive.reduce((s, d) => s + num(d.balance), 0));
    const apCreditsTotal = r2(apCredits.reduce((s, d) => s + num(d.balance), 0));
    const apNetTotal = r2(apGrossTotal + apCreditsTotal);

    const apBucketTotals = { Current: 0, '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
    for (const d of apPositive) {
      const b = d.age_bucket || 'Current';
      apBucketTotals[b] = r2((apBucketTotals[b] || 0) + num(d.balance));
    }

    const ageingStacked = ['Current', '0-30', '31-60', '61-90', '90+'].map((bucket) => ({
      bucket,
      receivablesInvoicesOnly: ar.ageing[bucket] || 0,
      payablesGross: apBucketTotals[bucket] || 0,
    }));

    const cashBuckets = {};
    let collections = 0;
    let payouts = 0;
    let prevCollections = prevStart ? 0 : null;
    let prevPayouts = prevStart ? 0 : null;
    for (const p of payments) {
      if (inDateRange(p.pay_date, start, end)) {
        const k = bucketKey(p.pay_date, groupBy);
        if (k) {
          if (!cashBuckets[k]) cashBuckets[k] = { collections: 0, paymentsOut: 0 };
          if (p.direction === 'IN') cashBuckets[k].collections += num(p.amount);
          else cashBuckets[k].paymentsOut += num(p.amount);
        }
        if (p.direction === 'IN') collections += num(p.amount);
        else payouts += num(p.amount);
      } else if (prevStart && inDateRange(p.pay_date, prevStart, prevEnd)) {
        if (p.direction === 'IN') prevCollections += num(p.amount);
        else prevPayouts += num(p.amount);
      }
    }

    const cashByAccount = bankAccounts.map((b) => ({
      name: b.name,
      type: b.type,
      openingBalance: r2(b.opening_balance),
      currentBalance: r2(b.current_balance),
      isStatic: r2(b.opening_balance) === r2(b.current_balance),
    }));

    const overduePayables = apPositive
      .filter((d) => d.is_overdue)
      .sort((a, b) => num(b.overdue_days) - num(a.overdue_days))
      .slice(0, 50)
      .map((d) => ({
        docType: d.doc_type,
        docNo: d.doc_no,
        party: d.party_name,
        dueDate: d.due_date,
        daysOverdue: num(d.overdue_days),
        grandTotal: r2(d.grand_total),
        balance: r2(d.balance),
      }));

    const totalCash = r2(bankAccounts.reduce((s, b) => s + num(b.current_balance), 0));

    return {
      range,
      notFilteredBy: getNotFilteredKeys('finance', activeDimKeys),
      metrics: {
        grossProfit: makeMetric({ value: grossProfit, previousValue: prevGrossProfit, status: invCur.length > 0 ? 'available' : 'empty' }),
        grossMarginPct: makeMetric({ value: netSales > 0 ? r2((grossProfit / netSales) * 100) : null, status: netSales > 0 ? 'available' : 'empty' }),
        operatingApproximation: makeMetric({ value: r2(grossProfit - totalExp), status: 'partial', note: 'Operating approximation only (gross profit − expenses). NOT net profit (excludes interest & income tax).' }),
        netProfit: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no chart of accounts, interest, or income tax tables)' }),
        cashAndBankBalance: makeMetric({ value: totalCash, status: cashByAccount.every((b) => b.isStatic) ? 'partial' : 'available', note: 'As of today · bank_accounts.current_balance equals opening_balance on all accounts; see importedStatementBalances separately' }),
        receivablesInvoicesOnly: makeMetric({ value: ar.total, status: ar.invoiceCount > 0 ? 'available' : 'empty', note: `Live v_finance_documents view currently reports ₹${liveViewArTotal.toLocaleString('en-IN')} because it still includes SALES_ORDER` }),
        payablesGross: makeMetric({ value: apGrossTotal, status: 'available', note: `Overpaid credits: ₹${apCreditsTotal.toLocaleString('en-IN')} (${apCredits.length} row(s)) · Net AP: ₹${apNetTotal.toLocaleString('en-IN')}` }),
        payablesCredits: makeMetric({ value: apCreditsTotal, status: 'available', count: apCredits.length }),
        payablesNet: makeMetric({ value: apNetTotal, status: 'available' }),
        collectionsInPeriod: makeMetric({ value: r2(collections), previousValue: prevCollections !== null ? r2(prevCollections) : null, status: 'available' }),
        paymentsOutInPeriod: makeMetric({ value: r2(payouts), previousValue: prevPayouts !== null ? r2(prevPayouts) : null, status: 'available' }),
        dsoDays: makeMetric({ value: days && creditSales > 0 ? r2((ar.total / creditSales) * days) : null, status: creditSales > 0 ? 'available' : 'empty', note: creditSales === 0 ? 'No data yet (0 credit sales invoices)' : null }),
      },
      cashByAccount,
      importedStatementBalances: stmtBalances.map((s) => ({ accountName: s.account_name, bankName: s.bank_name, txnDate: s.txn_date, balance: s.balance !== null ? r2(s.balance) : null })),
      ageingStacked,
      collectionsVsPayments: toSortedTrend(cashBuckets, ['collections', 'paymentsOut']),
      paymentReconciliation: payRecon.map((r) => ({ docType: r.doc_type, direction: r.direction, paymentCount: num(r.payment_count), allocatedAmount: r2(r.allocated_amount) })),
      gstRegister: gstRows.map((g) => ({
        month: g.month_key,
        inputItc: r2(g.total_itc),
        outputGst: r2(g.total_output),
        netPayable: r2(g.net_gst_payable),
        carryForwardItc: r2(g.carry_forward_itc),
      })),
      overdueReceivables: ar.overdueDocs,
      overduePayables,
      apAgeingByParty: apAgingRows.slice(0, 20).map((r) => ({
        partyName: r.party_name,
        totalOutstanding: r2(r.total_outstanding),
        currentDue: r2(r.current_due),
        b0_30: r2(r.bucket_0_30),
        b31_60: r2(r.bucket_31_60),
        b61_90: r2(r.bucket_61_90),
        b90Plus: r2(r.bucket_90_plus),
      })),
      liveViewDriftAmount: r2(liveViewArTotal - ar.total),
    };
  }

  // ─────────────────────────── 9. HR TAB ───────────────────────────
  async getHr(filters, user) {
    const { range, activeDimKeys } = filters;
    const { start, end, days } = range;
    const canViewPay = HR_PAY_ALLOWED_ROLES.includes(String(user?.role || '').toUpperCase());

    const [users, attendanceLogs, labourLogs] = await Promise.all([
      prisma.user.findMany({
        select: { id: true, role: true, isActive: true, workingHours: true, ...(canViewPay ? { grossPay: true, yearlyCtc: true } : {}) },
      }),
      prisma.attendanceLog.findMany({ select: { userId: true, checkIn: true, checkOut: true, duration: true } }),
      prisma.$queryRawUnsafe(`SELECT normal_hours, ot_hours, rate_per_hour, total_cost, created_at FROM production_labour_logs`),
    ]);

    const roleMap = {};
    for (const u of users) roleMap[u.role] = (roleMap[u.role] || 0) + 1;
    const activeCount = users.filter((u) => u.isActive).length;
    const attCur = attendanceLogs.filter((a) => inDateRange(a.checkIn, start, end));
    const labCur = labourLogs.filter((l) => inDateRange(l.created_at, start, end));

    const paySummary = canViewPay
      ? {
          restricted: false,
          totalMonthlyGrossPay: r2(users.reduce((s, u) => s + num(u.grossPay), 0)),
          totalYearlyCtc: r2(users.reduce((s, u) => s + num(u.yearlyCtc), 0)),
          populatedCount: users.filter((u) => num(u.grossPay) > 0 || num(u.yearlyCtc) > 0).length,
        }
      : {
          restricted: true,
          note: 'Compensation figures restricted to MAIN_MASTER / ADMIN roles.',
        };

    return {
      range,
      notFilteredBy: getNotFilteredKeys('hr', activeDimKeys),
      metrics: {
        headcount: makeMetric({ value: users.length, status: users.length > 0 ? 'available' : 'empty', active: activeCount, inactive: users.length - activeCount }),
        attendancePct: makeMetric({ value: days && activeCount > 0 && attCur.length > 0 ? r2(Math.min(100, (attCur.length / (activeCount * days)) * 100)) : null, status: attCur.length > 0 ? 'partial' : 'empty', note: `Only ${attendanceLogs.length} AttendanceLog rows recorded across all time` }),
        overtimeHours: makeMetric({ value: labCur.length > 0 ? r2(labCur.reduce((s, l) => s + num(l.ot_hours), 0)) : null, status: labCur.length > 0 ? 'available' : 'empty', note: labCur.length === 0 ? 'No data yet (production_labour_logs has 0 rows)' : null }),
        overtimeCost: makeMetric({ value: canViewPay && labCur.length > 0 ? r2(labCur.reduce((s, l) => s + num(l.ot_hours) * num(l.rate_per_hour), 0)) : null, status: !canViewPay ? 'missing' : labCur.length > 0 ? 'available' : 'empty', note: !canViewPay ? 'Restricted' : labCur.length === 0 ? 'No data yet' : null }),
        safetyIncidents: makeMetric({ value: null, status: 'missing', note: 'Not tracked (no safety incident table)' }),
      },
      headcountByRoleDonut: Object.entries(roleMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      paySummary,
    };
  }

  // ─────────────────────────── 10. ALERTS ───────────────────────────
  _buildAlertsFromData({
    rawMaterials, rmBatches, finishedProducts, stockLevels,
    orders, pos, grnReceivedByPo, grns, financeDocs,
    budgets, assets, unseenNotifications, machineLogsCount, activeDimKeys = [],
  }) {
    const now = new Date();
    const ropMap = Object.fromEntries(stockLevels.map((s) => [s.productId, num(s.reorderPoint)]));
    const getGrnQty = (poId) => (grnReceivedByPo instanceof Map ? num(grnReceivedByPo.get(poId)) : 0);

    const rmOutOfStock = rawMaterials.filter((r) => num(r.currentStock) <= 0).length;
    const rmBelowReorder = rawMaterials.filter((r) => num(r.alertLevel) > 0 && num(r.currentStock) < num(r.alertLevel)).length;
    const rmNoAlertLevel = rawMaterials.filter((r) => num(r.alertLevel) <= 0).length;
    const expiredRmLots = rmBatches.filter((b) => num(b.netQty) > 0 && b.expiryDate && new Date(b.expiryDate) <= now).length;
    const fgOutOfStock = finishedProducts.filter((p) => num(p.currentStock) <= 0).length;
    const fgBelowReorder = finishedProducts.filter((p) => { const rop = ropMap[p.id] ?? num(p.alertLevel); return rop > 0 && num(p.currentStock) < rop; }).length;
    const overdueSalesOrders = orders.filter((o) => isSalesOrderDoc(o) && !['Delivered', 'Completed'].includes(o.status) && o.delivery_date && new Date(o.delivery_date) < now).length;
    const overdueInvoices = orders.filter((o) => isInvoiceDoc(o) && o.delivery_date && new Date(o.delivery_date) < now).length;
    const overduePayables = financeDocs.filter((d) => d.direction === 'PAYABLE' && num(d.balance) > 1 && d.is_overdue).length;
    const overdueReceivablesLiveView = financeDocs.filter((d) => d.direction === 'RECEIVABLE' && num(d.balance) > 1 && d.is_overdue).length;
    const pendingPoApprovals = pos.filter((p) => p.status === 'PENDING').length;
    const overduePos = pos.filter((p) => {
      const fully = String(p.delivered_status || '').toUpperCase() === 'FULLY_DELIVERED' || getGrnQty(p.id) >= num(p.quantity) - 0.001;
      return !fully && p.expectedDelivery && new Date(p.expectedDelivery) < now;
    }).length;
    const pendingGrnQc = grns.filter((g) => g.status === 'PENDING_LAB').length;
    const pendingBills = grns.filter((g) => !g.invoiceNumber && !(g.po_inv || g.po_invoice_no)).length;
    const budgetOverruns = budgets.filter((b) => num(b.utilized) > num(b.allocated)).length;
    const maintOverdue = assets.filter((a) => a.nextMaintenance && new Date(a.nextMaintenance) < now).length;

    const items = [];
    const push = (severity, key, title, count, targetTab, route, note = null) => {
      if (count !== null && count <= 0) return;
      items.push({ severity, key, title, count, targetTab, route, note });
    };

    push('CRITICAL', 'rm_out_of_stock', `${rmOutOfStock} Raw Materials out of stock`, rmOutOfStock, 'inventory', '/rm/stock/low');
    push('CRITICAL', 'fg_out_of_stock', `${fgOutOfStock} Finished Goods out of stock`, fgOutOfStock, 'inventory', '/products/stock');
    push('CRITICAL', 'expired_rm_lots', `${expiredRmLots} Expired Raw Material lots`, expiredRmLots, 'inventory', '/rm/stock/expiry');
    push('CRITICAL', 'overdue_sales_orders', `${overdueSalesOrders} Overdue Sales Orders (excl. Quotations)`, overdueSalesOrders, 'sales', '/sales/order');
    push('CRITICAL', 'overdue_payables', `${overduePayables} Overdue Payable documents`, overduePayables, 'finance', '/dashboard/finance');

    push('WARNING', 'rm_no_alert_level', `${rmNoAlertLevel} Raw Materials have no alert level set`, rmNoAlertLevel, 'inventory', '/rm/stock');
    push('WARNING', 'rm_below_reorder', `${rmBelowReorder} Raw Materials below reorder level`, rmBelowReorder, 'inventory', '/rm/stock/low');
    push('WARNING', 'fg_below_reorder', `${fgBelowReorder} Finished Goods below reorder level`, fgBelowReorder, 'inventory', '/products/stock');
    push('WARNING', 'overdue_receivables', `${overdueInvoices} Overdue Invoice Receivables${overdueReceivablesLiveView > overdueInvoices ? ` (live view shows ${overdueReceivablesLiveView} incl. SOs)` : ''}`, overdueReceivablesLiveView, 'finance', '/dashboard/finance');
    push('WARNING', 'overdue_pos', `${overduePos} Overdue Purchase Orders`, overduePos, 'purchase', '/purchase-orders');
    push('WARNING', 'pending_bills', `${pendingBills} GRNs missing supplier invoice bill`, pendingBills, 'purchase', '/grn/list');
    push('WARNING', 'budget_overruns', `${budgetOverruns} Department CapEx budget overruns`, budgetOverruns, 'expenses', '/asset-management');
    push('WARNING', 'maint_overdue', `${maintOverdue} Assets with overdue maintenance`, maintOverdue, 'quality', '/asset-management');

    push('INFO', 'pending_po_approvals', `${pendingPoApprovals} POs awaiting approval`, pendingPoApprovals, 'purchase', '/purchase-orders');
    push('INFO', 'pending_grn_qc', `${pendingGrnQc} GRNs awaiting quality inspection`, pendingGrnQc, 'purchase', '/lab/pending');
    push('INFO', 'unseen_notifications', `${unseenNotifications} Unseen ERP notifications`, unseenNotifications, null, '/notifications');
    if (machineLogsCount === 0) {
      items.push({ severity: 'INFO', key: 'machine_logs_empty', title: 'Machine breakdowns / downtime: No data yet', count: null, targetTab: 'quality', route: '/production/batches', note: 'production_machine_logs table is empty' });
    }
    items.push({ severity: 'INFO', key: 'expense_approvals_missing', title: 'Pending expense approvals: Not tracked', count: null, targetTab: 'expenses', route: '/finance/expenses', note: 'No approval column on Expense' });

    const severityRank = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    items.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

    return {
      notFilteredBy: getNotFilteredKeys('alerts', activeDimKeys),
      counts: {
        critical: items.filter((i) => i.severity === 'CRITICAL').length,
        warning: items.filter((i) => i.severity === 'WARNING').length,
        info: items.filter((i) => i.severity === 'INFO').length,
        rmNoAlertLevel,
      },
      items,
    };
  }

  async getAlerts(filters) {
    const { activeDimKeys } = filters;
    const [
      rawMaterials, rmBatches, finishedProducts, stockLevels,
      orders, pos, grnReceivedRows, grns, financeDocs,
      budgets, assets, unseenNotifications, machineLogsCount,
    ] = await Promise.all([
      prisma.rawMaterial.findMany({ select: { id: true, currentStock: true, alertLevel: true } }),
      prisma.inventoryBatch.findMany({ select: { netQty: true, expiryDate: true } }),
      prisma.finishedProduct.findMany({ where: { deletedAt: null }, select: { id: true, currentStock: true, alertLevel: true } }),
      prisma.productStockLevel.findMany({ select: { productId: true, reorderPoint: true } }),
      prisma.$queryRawUnsafe(`SELECT id, type, status, is_sample, order_mode, delivery_date FROM customer_orders WHERE deleted_at IS NULL`),
      prisma.$queryRawUnsafe(`SELECT id, status::text AS status, quantity, delivered_status, "expectedDelivery" FROM "RawMaterialPO" WHERE "deletedAt" IS NULL AND status::text <> 'DELETED'`),
      prisma.$queryRawUnsafe(`SELECT g."poId", COALESCE(SUM(gi."actualReceivedQty"), 0)::float AS qty FROM "GRNReceive" g LEFT JOIN "GRNReceiveItem" gi ON gi."grnId" = g.id GROUP BY g."poId"`),
      prisma.$queryRawUnsafe(`SELECT g.status, g."invoiceNumber", po.supplier_invoice_no AS po_inv FROM "GRNReceive" g LEFT JOIN "RawMaterialPO" po ON po.id = g."poId"`),
      prisma.$queryRawUnsafe(`SELECT direction, balance, is_overdue FROM v_finance_documents`),
      prisma.departmentBudget.findMany({ select: { department: true, allocated: true, utilized: true } }),
      prisma.asset.findMany({ select: { nextMaintenance: true } }),
      prisma.notification.count({ where: { seenAt: null } }),
      prisma.productionMachineLog.count(),
    ]);
    const grnReceivedByPo = new Map(grnReceivedRows.map((r) => [r.poId, num(r.qty)]));
    return this._buildAlertsFromData({
      rawMaterials, rmBatches, finishedProducts, stockLevels,
      orders, pos, grnReceivedByPo, grns, financeDocs,
      budgets, assets, unseenNotifications, machineLogsCount, activeDimKeys,
    });
  }
}

module.exports = new ExecutiveService();
