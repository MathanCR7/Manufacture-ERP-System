const prisma = require('../../../database/prisma');
const stockReservationService = require('../../../services/stockReservation.service');
const batchAllocationService = require('../../../services/batchAllocation.service');
const notificationService = require('../../notifications/notifications.service');
const { emitModuleEvent } = require('../../../utils/auditAndNotify');
const { appendDeletedOrderAuditRecord } = require('../../../utils/salesDeleteAuditFile');

const DELETABLE_TYPES = new Set(['QUOTATION', 'SALES ORDER', 'SALES_ORDER']);
const FORBIDDEN_TYPES = new Set(['INVOICE', 'TAX INVOICE', 'TAX_INVOICE', 'POS']);

function normalizeDocType(type) {
  return String(type || '').trim().toUpperCase();
}

/**
 * Evaluate strict business & relational conflicts before deleting a CustomerOrder.
 * Invoices and POS bills are strictly forbidden. Quotations and Sales Orders must pass
 * conversion, partial billing, production batch, payment, delivery, and return checks.
 */
function evaluateOrderDeleteConflicts(order, deps = {}) {
  if (!order) {
    return {
      allowed: false,
      statusCode: 404,
      code: 'ORDER_NOT_FOUND',
      reason: 'Document not found.',
      conflicts: ['Document record does not exist.'],
    };
  }

  if (order.deletedAt) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'ALREADY_DELETED',
      reason: `Document #${order.docNo || order.referenceNo} has already been deleted.`,
      conflicts: ['Document has already been deleted.'],
    };
  }

  const normType = normalizeDocType(order.type);
  const docLabel = order.docNo || order.referenceNo || order.id;

  if (FORBIDDEN_TYPES.has(normType)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'INVOICE_DELETE_FORBIDDEN',
      reason: `Tax Invoices and POS receipts (${docLabel}) cannot be deleted. Delete is restricted strictly to Quotations and Sales Orders.`,
      conflicts: [`${order.type || 'Invoice'} documents are immutable and cannot be deleted.`],
    };
  }

  if (!DELETABLE_TYPES.has(normType)) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'UNSUPPORTED_DOCUMENT_TYPE',
      reason: `Document type "${order.type}" is not eligible for deletion.`,
      conflicts: [`Unsupported document type: ${order.type || 'Unknown'}`],
    };
  }

  const conflicts = [];
  const activeChildren = (Array.isArray(order.childOrders) ? order.childOrders : []).filter((c) => c && !c.deletedAt);
  const normStatus = String(order.status || '').trim().toUpperCase();

  // 1. Downstream conversion / lifecycle lock
  if (normType === 'QUOTATION') {
    if (normStatus === 'CONVERTED' || activeChildren.length > 0) {
      const childRefs = activeChildren.map((c) => `${c.type} #${c.docNo || c.referenceNo}`).join(', ');
      conflicts.push(
        childRefs
          ? `Quotation #${docLabel} is already converted (${childRefs}).`
          : `Quotation #${docLabel} has already been marked Converted.`
      );
    }
  } else {
    const invoiceChild = activeChildren.find((c) => ['INVOICE', 'TAX INVOICE', 'TAX_INVOICE', 'POS'].includes(normalizeDocType(c.type)));
    if (invoiceChild || normStatus === 'INVOICED' || normStatus === 'DELIVERED') {
      conflicts.push(
        invoiceChild
          ? `Sales Order #${docLabel} has already been converted to Tax Invoice #${invoiceChild.docNo || invoiceChild.referenceNo}.`
          : `Sales Order #${docLabel} is already ${order.status}.`
      );
    }
  }

  // 2. Partial invoicing on any line item
  const items = Array.isArray(order.items) ? order.items : [];
  const invoicedItems = items.filter((it) => Number(it.invoicedQty || 0) > 0);
  if (normStatus === 'PARTLY INVOICED' || invoicedItems.length > 0) {
    conflicts.push(
      `${invoicedItems.length || 'One or more'} item line(s) on #${docLabel} already have billed Invoice quantities.`
    );
  }

  // 3. Linked active production batches
  const activeBatches = (Array.isArray(deps.activeBatches) ? deps.activeBatches : []).filter(
    (b) => b && !b.deletedAt && String(b.status || '').toUpperCase() !== 'CANCELLED'
  );
  if (activeBatches.length > 0) {
    const refs = activeBatches.map((b) => `${b.referenceNo || b.id} (${b.status})`).join(', ');
    conflicts.push(`Linked active production batch(es) exist: ${refs}. Cancel or unlink production first.`);
  }

  // 4. Recorded payments or paid Customer Portal orders
  const amountPaid = Number(order.amountPaid || 0);
  const payStatus = String(order.paymentStatus || '').toUpperCase();
  if (amountPaid > 0 || ['PAID', 'PARTIAL', 'SUCCESS'].includes(payStatus)) {
    conflicts.push(
      `Payment is already recorded on #${docLabel} (Status: ${order.paymentStatus || 'PAID'}, Paid: ₹${amountPaid.toFixed(2)}).`
    );
  }

  const portalOrders = Array.isArray(deps.portalOrders) ? deps.portalOrders : [];
  const paidOrInvoicedPortal = portalOrders.filter(
    (po) => Number(po.paidAmount || 0) > 0 || Boolean(po.erpInvoiceId) || ['PAID', 'PARTIAL', 'SUCCESS'].includes(String(po.paymentStatus || '').toUpperCase())
  );
  if (paidOrInvoicedPortal.length > 0) {
    const portalRefs = paidOrInvoicedPortal.map((po) => po.orderNumber || po.id).join(', ');
    conflicts.push(`Linked customer portal order(s) have payment/invoice records: ${portalRefs}.`);
  }

  // 5. Shipped/Delivered shipments or Sales Returns
  const deliveries = Array.isArray(order.deliveries) ? order.deliveries : [];
  const dispatchedDeliveries = deliveries.filter((d) => ['SHIPPED', 'DELIVERED'].includes(String(d.status || '').toUpperCase()));
  if (dispatchedDeliveries.length > 0) {
    conflicts.push(`Order #${docLabel} already has ${dispatchedDeliveries.length} shipped/delivered dispatch record(s).`);
  }

  const returns = Array.isArray(order.returns) ? order.returns : [];
  if (returns.length > 0) {
    conflicts.push(`Order #${docLabel} is referenced by ${returns.length} sales return record(s).`);
  }

  if (conflicts.length > 0) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'ORDER_DELETE_CONFLICT',
      reason: conflicts[0],
      conflicts,
    };
  }

  return {
    allowed: true,
    statusCode: 200,
    code: 'OK',
    docKind: normType === 'QUOTATION' ? 'QUOTATION' : 'SALES_ORDER',
    conflicts: [],
  };
}

/**
 * Compute Waiting List & Reservation stock impact for the document being deleted.
 */
function computeStockImpactSummary(order = {}) {
  const normType = normalizeDocType(order.type);
  const items = Array.isArray(order.items) ? order.items : [];
  let waitingQtyRemoved = 0;
  let reservedQtyReleased = 0;
  const affectedProducts = [];

  items.forEach((it) => {
    const qty = Number(it.quantity || 0);
    const invoicedQty = Number(it.invoicedQty || 0);
    const reservedQty = Number(it.reservedQty || 0);
    const waitingQty = normType === 'QUOTATION' ? qty : Math.max(0, qty - invoicedQty);

    if (waitingQty > 0 || reservedQty > 0) {
      waitingQtyRemoved += waitingQty;
      reservedQtyReleased += reservedQty;
      affectedProducts.push({
        orderItemId: it.id,
        productId: it.productId || null,
        rawMaterialId: it.rawMaterialId || null,
        productCode: it.product?.code || it.rawMaterial?.code || null,
        productName: it.product?.name || it.rawMaterial?.name || it.productName || 'Item',
        uom: it.uomName || it.product?.unit?.abbreviation || it.rawMaterial?.consumptionUnit || 'pcs',
        orderedQty: qty,
        waitingQtyRemoved: waitingQty,
        reservedQtyReleased: reservedQty,
      });
    }
  });

  return {
    waitingQtyRemoved: Number(waitingQtyRemoved.toFixed(4)),
    reservedQtyReleased: Number(reservedQtyReleased.toFixed(4)),
    affectedProducts,
  };
}

/**
 * Build an immutable, serializable snapshot of the document before deletion for DB & file audits.
 */
function buildOrderDeleteSnapshot(order = {}) {
  return {
    id: order.id,
    referenceNo: order.referenceNo,
    docNo: order.docNo || order.referenceNo,
    type: order.type,
    status: order.status,
    orderMode: order.orderMode || null,
    orderSource: order.orderSource || 'INTERNAL',
    sourceOrderId: order.sourceOrderId || null,
    customerId: order.customerId,
    customerName: order.customerName || order.customer?.name || null,
    customerPhone: order.customerPhone || order.customer?.phone || null,
    deliveryDate: order.deliveryDate ? new Date(order.deliveryDate).toISOString() : null,
    createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : null,
    totalSubtotal: Number(order.totalSubtotal || 0),
    totalCost: Number(order.totalCost || 0),
    cgst: Number(order.cgst || 0),
    sgst: Number(order.sgst || 0),
    igst: Number(order.igst || 0),
    grandTotal: Number(order.grandTotal || 0),
    paymentStatus: order.paymentStatus || 'UNPAID',
    amountPaid: Number(order.amountPaid || 0),
    quotationNote: order.quotationNote || null,
    internalNote: order.internalNote || null,
    items: (Array.isArray(order.items) ? order.items : []).map((it) => ({
      id: it.id,
      productId: it.productId || null,
      rawMaterialId: it.rawMaterialId || null,
      itemType: it.itemType || 'PRODUCT',
      productCode: it.product?.code || it.rawMaterial?.code || null,
      productName: it.product?.name || it.rawMaterial?.name || it.productName || null,
      quantity: Number(it.quantity || 0),
      invoicedQty: Number(it.invoicedQty || 0),
      reservedQty: Number(it.reservedQty || 0),
      shortfallQty: Number(it.shortfallQty || 0),
      unitPrice: Number(it.unitPrice || 0),
      gstRate: Number(it.gstRate || 0),
      subtotal: Number(it.subtotal || 0),
      uomName: it.uomName || null,
      batchNo: it.batchNo || null,
    })),
  };
}

async function loadOrderForDeletion(orderId, db = prisma) {
  const order = await db.customerOrder.findUnique({
    where: { id: orderId },
    include: {
      customer: { select: { id: true, name: true, phone: true, email: true } },
      items: {
        include: {
          product: { select: { id: true, code: true, name: true, unit: { select: { abbreviation: true, name: true } } } },
          rawMaterial: { select: { id: true, code: true, name: true, consumptionUnit: true } },
        },
      },
      childOrders: {
        where: { deletedAt: null },
        select: { id: true, docNo: true, referenceNo: true, type: true, status: true, deletedAt: true },
      },
      deliveries: true,
      returns: true,
    },
  });

  if (!order) return { order: null, activeBatches: [], portalOrders: [] };

  const activeBatches = typeof db.productionBatchNew?.findMany === 'function'
    ? await db.productionBatchNew.findMany({
        where: { orderId, deletedAt: null, status: { not: 'Cancelled' } },
        select: { id: true, referenceNo: true, status: true, deletedAt: true },
      }).catch(() => [])
    : [];

  const portalOrders = typeof db.customerPortalOrder?.findMany === 'function'
    ? await db.customerPortalOrder.findMany({
        where: { OR: [{ erpQuotationId: orderId }, { erpSalesOrderId: orderId }] },
        select: { id: true, orderNumber: true, paidAmount: true, paymentStatus: true, erpInvoiceId: true },
      }).catch(() => [])
    : [];

  return { order, activeBatches, portalOrders };
}

/**
 * Preflight check (non-mutating) used by /sales/list before confirming deletion.
 */
async function checkOrderDeleteEligibility(orderId, db = prisma) {
  const { order, activeBatches, portalOrders } = await loadOrderForDeletion(orderId, db);
  const verdict = evaluateOrderDeleteConflicts(order, { activeBatches, portalOrders });
  const stockImpact = order ? computeStockImpactSummary(order) : { waitingQtyRemoved: 0, reservedQtyReleased: 0, affectedProducts: [] };
  return {
    ...verdict,
    order: order
      ? {
          id: order.id,
          docNo: order.docNo || order.referenceNo,
          referenceNo: order.referenceNo,
          type: order.type,
          status: order.status,
          customerName: order.customerName || order.customer?.name || 'Customer',
          grandTotal: Number(order.grandTotal || 0),
        }
      : null,
    stockImpact,
  };
}

/**
 * Safely deletes an un-converted Quotation or open Sales Order after strict conflict checks:
 *  - Rejects Invoices & POS bills
 *  - Releases stock reservations & Waiting List demand so IN/OUT Product Stock updates immediately
 *  - Restores any pre-allocated stock movements cleanly
 *  - Persists full record snapshot in BOTH DB AuditLog and disk JSONL Audit File
 */
async function deleteQuotationOrSalesOrder({
  orderId,
  reason = '',
  user = null,
  ipAddress = '127.0.0.1',
  req = null,
  prismaClient = prisma,
  auditFilePath = null,
} = {}) {
  const { order, activeBatches, portalOrders } = await loadOrderForDeletion(orderId, prismaClient);
  const verdict = evaluateOrderDeleteConflicts(order, { activeBatches, portalOrders });

  if (!verdict.allowed) {
    const err = new Error(verdict.reason);
    err.statusCode = verdict.statusCode;
    err.code = verdict.code;
    err.conflicts = verdict.conflicts;
    throw err;
  }

  const orderSnapshot = buildOrderDeleteSnapshot(order);
  const stockImpact = computeStockImpactSummary(order);
  const deletedAt = new Date();
  const docLabel = orderSnapshot.docNo || orderSnapshot.referenceNo;
  const actorUserId = user?.id || order.createdBy;
  const deletedByMeta = {
    id: user?.id || null,
    name: user?.name || user?.username || user?.email || 'Admin User',
    email: user?.email || null,
    role: user?.role || 'SYSTEM',
  };

  let auditFileResult = null;

  await prismaClient.$transaction(async (tx) => {
    // 1. Mark order soft-deleted FIRST so waiting-list / FIFO stock reallocation never re-targets it
    await tx.customerOrder.update({
      where: { id: orderId },
      data: { deletedAt },
    });

    // 2. Release reserved inventory for any open Sales Order lines & reallocate to next FIFO waiting orders
    if (typeof stockReservationService?.releaseReservationForOrder === 'function') {
      await stockReservationService.releaseReservationForOrder(orderId, tx);
    }

    // Ensure deleted order items retain zero reservation/shortfall
    if (typeof tx.customerOrderItem?.updateMany === 'function') {
      await tx.customerOrderItem.updateMany({
        where: { orderId },
        data: { reservedQty: 0, shortfallQty: 0 },
      });
    }

    // 3. Clean up / restore any batch allocations or stock movements tied to this order
    const batchAllocCount = typeof tx.batchAllocation?.count === 'function'
      ? await tx.batchAllocation.count({ where: { orderItem: { orderId } } }).catch(() => 0)
      : 0;

    if (batchAllocCount > 0 && typeof batchAllocationService?.restoreStock === 'function') {
      await batchAllocationService.restoreStock(orderId, actorUserId, tx);
      await tx.batchAllocation.deleteMany({ where: { orderItem: { orderId } } }).catch(() => {});
    }

    if (typeof tx.productStockMovement?.deleteMany === 'function') {
      await tx.productStockMovement.deleteMany({
        where: { orderId },
      });
    }

    // 4. Detach un-invoiced CustomerPortalOrder pointers safely
    if (typeof tx.customerPortalOrder?.updateMany === 'function') {
      await tx.customerPortalOrder.updateMany({
        where: { erpQuotationId: orderId },
        data: { erpQuotationId: null },
      }).catch(() => {});
      await tx.customerPortalOrder.updateMany({
        where: { erpSalesOrderId: orderId, erpInvoiceId: null },
        data: { erpSalesOrderId: null },
      }).catch(() => {});
    }

    // 5. Recalculate product low-stock alerts
    const seenProducts = new Set();
    for (const it of order.items || []) {
      if (it.productId && !seenProducts.has(it.productId)) {
        seenProducts.add(it.productId);
        if (typeof notificationService?.checkProductStockAlerts === 'function') {
          await notificationService.checkProductStockAlerts(it.productId, tx);
        }
      }
    }

    // 6. Persist structured AuditLog in database
    if (typeof tx.auditLog?.create === 'function') {
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: verdict.docKind === 'QUOTATION' ? 'DELETE_QUOTATION' : 'DELETE_SALES_ORDER',
          tableName: 'customer_orders',
          recordId: orderId,
          oldValue: orderSnapshot,
          newValue: {
            deleted: true,
            deletedAt: deletedAt.toISOString(),
            reason: reason ? String(reason).trim() : null,
            deletedBy: deletedByMeta,
            stockImpact,
          },
          ip: ipAddress || '127.0.0.1',
        },
      });
    }

    // 7. Persist immutable deleted record in JSONL audit file before transaction commits
    auditFileResult = await appendDeletedOrderAuditRecord(
      {
        deletedAtIso: deletedAt.toISOString(),
        documentType: order.type,
        orderId: order.id,
        docNo: docLabel,
        referenceNo: order.referenceNo,
        customerId: order.customerId,
        customerName: orderSnapshot.customerName,
        grandTotal: orderSnapshot.grandTotal,
        deletedBy: deletedByMeta,
        ipAddress: ipAddress || '127.0.0.1',
        reason,
        conflictChecks: { passed: true, checkedAt: deletedAt.toISOString() },
        stockImpact,
        recordSnapshot: orderSnapshot,
      },
      auditFilePath
    );
  });

  if (req && typeof emitModuleEvent === 'function') {
    await emitModuleEvent({
      req,
      action: verdict.docKind === 'QUOTATION' ? 'DELETE_QUOTATION' : 'DELETE_SALES_ORDER',
      tableName: 'customer_orders',
      recordId: orderId,
      oldValue: orderSnapshot,
      newValue: { deleted: true, deletedAt: deletedAt.toISOString(), reason },
      notificationType: 'SALES_ORDER_DELETED',
      referenceType: verdict.docKind === 'QUOTATION' ? 'QUOTATION' : 'SALES_ORDER',
      referenceId: orderId,
      message: `${order.type} #${docLabel} deleted and removed from product Waiting List & stock reservations.`,
      metadata: { orderId, docNo: docLabel, type: order.type, stockImpact },
    }).catch(() => {});
  }

  return {
    success: true,
    message: `${order.type} #${docLabel} deleted cleanly. Product Waiting List & IN/OUT stock updated and audit record saved.`,
    deletedOrder: {
      id: order.id,
      docNo: docLabel,
      referenceNo: order.referenceNo,
      type: order.type,
    },
    stockImpact,
    auditRecord: auditFileResult?.record || null,
    auditFilePath: auditFileResult?.filePath || null,
  };
}

module.exports = {
  evaluateOrderDeleteConflicts,
  computeStockImpactSummary,
  buildOrderDeleteSnapshot,
  checkOrderDeleteEligibility,
  deleteQuotationOrSalesOrder,
};
