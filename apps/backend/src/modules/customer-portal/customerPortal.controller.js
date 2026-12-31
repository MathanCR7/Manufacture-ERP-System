const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../../database/prisma');
const env = require('../../config/env');
const { ensureCustomerPortalSchema } = require('../../database/migrations/ensure_customer_portal_schema');
const { ensureCashfreePaymentSchema } = require('../../database/migrations/ensure_cashfree_payment_schema');
const {
  ensureShipmentTrackingSchema,
  fetchTrackingByOrderIds,
  sanitizeTrackingForCustomer
} = require('../../database/migrations/ensure_shipment_tracking_schema');
const cashfreeService = require('./cashfree.service');
const {
  isPaidPaymentStatus,
  assertPaymentStatusNotDowngraded,
  getClientMeta,
  recordPaymentEvent
} = require('./paymentLock.helper');
const {
  resolveEffectiveOrderStatus,
  hasCourierDetails,
  extractYmdIST
} = require('./trackingStage.helper');
const {
  ensurePaymentInvoicePdf,
  buildPaymentInvoiceAttachmentObject,
  attachPaymentInvoiceToErpOrders,
  resolveSafePaymentInvoicePath
} = require('./paymentInvoicePdf.service');
const documentSeriesService = require('../../services/documentSeries.service');
const { emitModuleEvent } = require('../../utils/auditAndNotify');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const {
  getCustomerCodePrefix,
  buildPortalOrderPrefix
} = require('../../utils/customerOrderIdHelper');
const { getTaxSettingsData } = require('../setup/tax.controller');
const { addPortalClient, emitToPortalAccount } = require('./customerPortal.sse');

// Non-blocking startup schema check
ensureCustomerPortalSchema().catch((err) => {
  console.warn('[CustomerPortal] Lazy schema init warning:', err.message);
});
ensureCashfreePaymentSchema().catch((err) => {
  console.warn('[CustomerPortal] Cashfree schema init warning:', err.message);
});

const DEFAULT_ALLOWED_PAYMENT_MODES = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'];
const ALLOWED_PAYMENT_SELECTIONS = new Set(DEFAULT_ALLOWED_PAYMENT_MODES);

function normalizeAllowedPaymentModes(raw, { fallbackToAll = true } = {}) {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) {
    return fallbackToAll ? [...DEFAULT_ALLOWED_PAYMENT_MODES] : [];
  }
  const filtered = [...new Set(list.map((m) => String(m || '').trim().toUpperCase()).filter((m) => ALLOWED_PAYMENT_SELECTIONS.has(m)))];
  if (filtered.length === 0) {
    return fallbackToAll ? [...DEFAULT_ALLOWED_PAYMENT_MODES] : [];
  }
  return filtered;
}

let cachedEncSecret = null;
let cachedEncKey = null;

function getPortalPasswordEncKey() {
  const secret = String(env.PORTAL_PASSWORD_ENC_KEY || env.JWT_SECRET || '').trim();
  if (!secret) return null;
  if (cachedEncSecret === secret && cachedEncKey) return cachedEncKey;
  cachedEncSecret = secret;
  cachedEncKey = crypto.scryptSync(secret, 'vitta-portal-pw-vault-v1', 32);
  return cachedEncKey;
}

function encryptAdminPassword(plain) {
  const key = getPortalPasswordEncKey();
  if (!key || plain === undefined || plain === null || String(plain) === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptAdminPassword(stored) {
  if (!stored || typeof stored !== 'string' || !stored.startsWith('v1:')) return null;
  const key = getPortalPasswordEncKey();
  if (!key) return null;
  try {
    const parts = stored.split(':');
    if (parts.length !== 4) return null;
    const iv = Buffer.from(parts[1], 'hex');
    const authTag = Buffer.from(parts[2], 'hex');
    const data = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

async function getBankTransferDetails() {
  const fromEnv = {
    accountName: env.PAYMENT_BANK_ACCOUNT_NAME || '',
    bankName: env.PAYMENT_BANK_NAME || '',
    accountNo: env.PAYMENT_BANK_ACCOUNT_NO || '',
    ifsc: env.PAYMENT_BANK_IFSC || '',
    branch: env.PAYMENT_BANK_BRANCH || '',
    upiVpa: env.PAYMENT_UPI_VPA || ''
  };
  if (fromEnv.accountNo && fromEnv.ifsc) {
    return { ...fromEnv, configured: true };
  }
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT company_name, bank_name, account_number, ifsc_code, bank_branch
      FROM company_details
      ORDER BY updated_at DESC, id DESC
      LIMIT 1
    `).catch(() => []);
    const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
    if (row && (row.account_number || row.ifsc_code)) {
      return {
        accountName: fromEnv.accountName || row.company_name || '',
        bankName: fromEnv.bankName || row.bank_name || '',
        accountNo: fromEnv.accountNo || row.account_number || '',
        ifsc: fromEnv.ifsc || row.ifsc_code || '',
        branch: fromEnv.branch || row.bank_branch || '',
        upiVpa: fromEnv.upiVpa || '',
        configured: Boolean(fromEnv.accountNo || row.account_number)
      };
    }
  } catch (_) {}
  return { ...fromEnv, configured: Boolean(fromEnv.accountNo || fromEnv.upiVpa) };
}

function sanitizePaymentForCustomer(p) {
  if (!p) return null;
  return {
    id: p.id,
    portalOrderId: p.portalOrderId,
    orderNumber: p.orderNumber,
    gateway: p.gateway,
    gatewayEnv: p.gatewayEnv || null,
    cashfreeOrderId: p.cashfreeOrderId || null,
    cfPaymentId: p.cfPaymentId || null,
    bankReference: p.bankReference || null,
    paymentGroup: p.paymentGroup || null,
    paymentMethod: p.paymentMethod || null,
    methodSummary: p.methodSummary || null,
    currency: p.currency || 'INR',
    expectedAmount: Number(p.expectedAmount || 0),
    paidAmount: Number(p.paidAmount || 0),
    convenienceFee: 0,
    status: p.status,
    webhookVerified: Boolean(p.webhookVerified),
    failureReason: p.failureReason || null,
    paidAt: p.paidAt || null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt
  };
}

/**
 * Shared atomic helper that marks a portal order & linked ERP orders permanently PAID
 * once server-side Cashfree verification or webhook confirms PAID + exact amount match.
 */
async function markPortalOrderPaidAtomic({
  order,
  paymentRecord = null,
  verifyResult,
  source,
  webhookVerified = false,
  webhookEventId = null,
  actorId = null,
  actorName = null,
  ipAddress = null,
  userAgent = null,
  req = null
}) {
  const expectedTotal = round2(order.grandTotal || 0);
  const methodCode = verifyResult.paymentMethod || 'CASHFREE_ONLINE';
  const channelLabel = verifyResult.paymentGroup || 'ONLINE';
  const paidAt = verifyResult.paymentTime ? new Date(verifyResult.paymentTime) : (order.paidAt || new Date());
  const validPaidAt = Number.isNaN(paidAt.getTime()) ? new Date() : paidAt;
  const reference = verifyResult.bankReference || verifyResult.cfPaymentId || order.cashfreeOrderId;

  const { updated, alreadyPaid } = await prisma.$transaction(async (tx) => {
    // Row lock serializes concurrent /verify and webhook requests so PAID events never duplicate
    let lockedAlreadyPaid = isPaidPaymentStatus(order.paymentStatus) || Boolean(order.paymentLocked);
    if (typeof tx.$queryRawUnsafe === 'function') {
      const lockRows = await tx.$queryRawUnsafe(
        `SELECT "id", "payment_status", "payment_locked" FROM "customer_portal_orders" WHERE "id" = $1 FOR UPDATE`,
        order.id
      ).catch(() => []);
      if (Array.isArray(lockRows) && lockRows[0]) {
        lockedAlreadyPaid = isPaidPaymentStatus(lockRows[0].payment_status) || Boolean(lockRows[0].payment_locked);
      }
    }

    const updatedOrder = lockedAlreadyPaid
      ? await tx.customerPortalOrder.findUnique({ where: { id: order.id }, include: { items: true } })
      : await tx.customerPortalOrder.update({
          where: { id: order.id },
          data: {
            paymentStatus: 'PAID',
            paymentLocked: true,
            paymentModeSelection: order.paymentModeSelection || 'CASHFREE_ONLINE',
            paidAmount: expectedTotal,
            paymentMethod: methodCode,
            paymentChannel: channelLabel,
            cashfreePaymentId: verifyResult.cfPaymentId || order.cashfreePaymentId,
            paymentReference: reference || order.paymentReference,
            paidAt: validPaidAt,
            paymentMeta: {
              ...(typeof order.paymentMeta === 'object' && order.paymentMeta ? order.paymentMeta : {}),
              verifiedAt: new Date().toISOString(),
              verifiedBy: source,
              webhookVerified: Boolean(webhookVerified || order.paymentMeta?.webhookVerified),
              channel: channelLabel,
              methodSummary: verifyResult.methodSummary || null,
              bankReference: verifyResult.bankReference || null,
              cfPaymentId: verifyResult.cfPaymentId || null,
              gatewayEnv: verifyResult.env || cashfreeService.getCashfreeEnv(),
              convenienceFee: 0,
              amountMatchedExact: true
            }
          },
          include: { items: true }
        });

    let savedPayment = null;
    if (!lockedAlreadyPaid && tx.customerPortalPayment && typeof tx.customerPortalPayment.upsert === 'function') {
      if (paymentRecord?.id) {
        savedPayment = await tx.customerPortalPayment.update({
          where: { id: paymentRecord.id },
          data: {
            status: 'PAID',
            paidAmount: expectedTotal,
            cfOrderId: verifyResult.cfOrderId || paymentRecord.cfOrderId,
            cfPaymentId: verifyResult.cfPaymentId || paymentRecord.cfPaymentId,
            bankReference: verifyResult.bankReference || paymentRecord.bankReference,
            paymentGroup: channelLabel,
            paymentMethod: methodCode,
            methodSummary: verifyResult.methodSummary || paymentRecord.methodSummary,
            gatewayFee: verifyResult.gatewayFee !== null ? verifyResult.gatewayFee : paymentRecord.gatewayFee,
            gatewayTax: verifyResult.gatewayTax !== null ? verifyResult.gatewayTax : paymentRecord.gatewayTax,
            netSettlementAmount: verifyResult.netSettlementAmount !== null ? verifyResult.netSettlementAmount : paymentRecord.netSettlementAmount,
            webhookVerified: Boolean(webhookVerified || paymentRecord.webhookVerified),
            webhookEventId: webhookEventId || paymentRecord.webhookEventId,
            verifiedBy: source,
            verifiedByName: actorName || source,
            verifiedAt: new Date(),
            paidAt: validPaidAt,
            rawGatewayPayload: verifyResult.raw || paymentRecord.rawGatewayPayload
          }
        }).catch(() => null);
      } else if (order.cashfreeOrderId) {
        savedPayment = await tx.customerPortalPayment.updateMany({
          where: { cashfreeOrderId: order.cashfreeOrderId },
          data: {
            status: 'PAID',
            paidAmount: expectedTotal,
            cfPaymentId: verifyResult.cfPaymentId || undefined,
            bankReference: verifyResult.bankReference || undefined,
            paymentGroup: channelLabel,
            paymentMethod: methodCode,
            methodSummary: verifyResult.methodSummary || undefined,
            webhookVerified: webhookVerified ? true : undefined,
            verifiedBy: source,
            verifiedByName: actorName || source,
            verifiedAt: new Date(),
            paidAt: validPaidAt
          }
        }).catch(() => null);
      }
    }

    // Sync PAID permanently into any linked ERP Sales Order & Invoice
    const erpSyncIds = [order.erpSalesOrderId, order.erpInvoiceId].filter(Boolean);
    if (!lockedAlreadyPaid && erpSyncIds.length > 0) {
      await tx.customerOrder.updateMany({
        where: { id: { in: erpSyncIds } },
        data: {
          paymentStatus: 'PAID',
          amountPaid: expectedTotal,
          paymentMode: methodCode,
          paymentTerms: 'PAID'
        }
      });
    }

    await recordPaymentEvent(tx, {
      portalOrderId: order.id,
      paymentId: savedPayment?.id || paymentRecord?.id || null,
      orderNumber: order.orderNumber,
      eventType: lockedAlreadyPaid ? 'CASHFREE_DUPLICATE_PAID_EVENT' : (source === 'CASHFREE_WEBHOOK' ? 'CASHFREE_WEBHOOK_PAID' : 'CASHFREE_VERIFY_PAID'),
      source,
      previousStatus: order.paymentStatus,
      nextStatus: 'PAID',
      amount: expectedTotal,
      actorId,
      actorName: actorName || source,
      ipAddress,
      userAgent,
      reference,
      message: lockedAlreadyPaid
        ? `Duplicate PAID confirmation ignored (already locked PAID) for ${order.orderNumber}.`
        : `Payment of ₹${expectedTotal.toFixed(2)} verified via ${source} (${verifyResult.methodSummary || channelLabel}). Status locked to PAID.`,
      metadata: {
        cfPaymentId: verifyResult.cfPaymentId,
        bankReference: verifyResult.bankReference,
        cashfreeOrderId: order.cashfreeOrderId,
        erpSyncedIds: erpSyncIds,
        webhookVerified
      }
    });

    return { updated: updatedOrder, alreadyPaid: lockedAlreadyPaid };
  });

  if (!alreadyPaid) {
    await emitModuleEvent({
      req,
      action: 'PORTAL_PAYMENT_SUCCESS',
      tableName: 'CustomerPortalOrder',
      recordId: order.id,
      oldValue: { paymentStatus: order.paymentStatus },
      newValue: { paymentStatus: 'PAID', paymentLocked: true, paidAmount: expectedTotal, methodCode, paymentReference: reference },
      notificationType: 'CUSTOMER_PORTAL_PAYMENT_VERIFIED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: order.id,
      message: `Cashfree payment verified & LOCKED PAID for Order ${order.orderNumber} (₹${expectedTotal.toFixed(2)} via ${verifyResult.methodSummary || channelLabel}).`,
      metadata: { orderNo: order.orderNumber, orderNumber: order.orderNumber, paymentStatus: 'PAID', paidAmount: expectedTotal, cfPaymentId: verifyResult.cfPaymentId }
    }).catch(() => {});
  }

  // Generate & archive locked Payment Invoice PDF + attach to linked ERP Sales Order / Invoice
  const fullOrderForPdf = await generateAndAttachPaymentInvoice(updated, paymentRecord, [order.erpSalesOrderId, order.erpInvoiceId]);

  return { order: fullOrderForPdf || updated, alreadyPaid };
}

/**
 * Generates (or reuses existing non-overwritten) Payment Invoice PDF for a PAID portal order,
 * stores metadata in payment_meta.paymentInvoice, and attaches a locked copy onto linked ERP orders.
 */
async function generateAndAttachPaymentInvoice(orderOrId, paymentRecord = null, extraErpIds = []) {
  try {
    const orderId = typeof orderOrId === 'string' ? orderOrId : orderOrId?.id;
    if (!orderId) return null;
    const order = (typeof orderOrId === 'object' && orderOrId?.customer && Array.isArray(orderOrId?.items))
      ? orderOrId
      : await prisma.customerPortalOrder.findUnique({
          where: { id: orderId },
          include: { items: true, customer: true }
        });
    if (!order || !isPaidPaymentStatus(order.paymentStatus)) return order || null;

    const payRow = paymentRecord || (prisma.customerPortalPayment?.findFirst
      ? await prisma.customerPortalPayment.findFirst({
          where: { portalOrderId: order.id, status: { in: ['PAID', 'SUCCESS'] } },
          orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }]
        }).catch(() => null)
      : null);

    const breakdown = buildBillingBreakdown(order, order.items);
    const pdfMeta = await ensurePaymentInvoicePdf({
      db: prisma,
      order,
      payment: payRow,
      breakdown,
      isSandbox: String(cashfreeService.getCashfreeEnv() || '').toUpperCase() === 'SANDBOX'
    });

    const cleanMeta = {
      id: pdfMeta.id,
      invoiceNo: pdfMeta.invoiceNo,
      filename: pdfMeta.filename,
      url: pdfMeta.url,
      sizeBytes: pdfMeta.sizeBytes,
      fileSize: pdfMeta.fileSize,
      mimeType: pdfMeta.mimeType,
      sha256: pdfMeta.sha256,
      generatedAt: pdfMeta.generatedAt,
      locked: true,
      source: pdfMeta.source,
      orderNumber: pdfMeta.orderNumber
    };

    const existingPayMeta = (typeof order.paymentMeta === 'object' && order.paymentMeta) ? order.paymentMeta : {};
    if (existingPayMeta.paymentInvoice?.url !== cleanMeta.url || existingPayMeta.paymentInvoice?.sha256 !== cleanMeta.sha256) {
      await prisma.customerPortalOrder.update({
        where: { id: order.id },
        data: {
          paymentMeta: {
            ...existingPayMeta,
            paymentInvoice: cleanMeta
          }
        }
      }).catch(() => {});
      order.paymentMeta = { ...existingPayMeta, paymentInvoice: cleanMeta };
    }

    const erpTargets = [order.erpSalesOrderId, order.erpInvoiceId, ...(extraErpIds || [])].filter(Boolean);
    if (erpTargets.length > 0) {
      const attObj = buildPaymentInvoiceAttachmentObject(cleanMeta, order.orderNumber);
      await attachPaymentInvoiceToErpOrders(prisma, erpTargets, attObj);
    }

    return order;
  } catch (err) {
    console.warn('[CustomerPortal] Payment invoice PDF generation/attach warning:', err.message);
    return typeof orderOrId === 'object' ? orderOrId : null;
  }
}

function buildPublicPaymentInvoiceMeta(order, { isAdmin = false } = {}) {
  if (!order || !isPaidPaymentStatus(order.paymentStatus)) return null;
  const invMeta = order.paymentMeta?.paymentInvoice || null;
  return {
    available: true,
    invoiceNo: invMeta?.invoiceNo || `PINV-${order.orderNumber}`,
    filename: invMeta?.filename || `${order.orderNumber}-payment-invoice.pdf`,
    fileSize: invMeta?.fileSize || null,
    generatedAt: invMeta?.generatedAt || order.paidAt || null,
    sha256: invMeta?.sha256 || null,
    locked: true,
    downloadUrl: isAdmin
      ? `/api/customer-portal/admin/orders/${order.id}/payment-invoice/pdf`
      : `/api/customer-portal/orders/${order.id}/payment-invoice/pdf`
  };
}

const hashPassword = (plain) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${salt}:${derived}`;
};

const verifyPassword = (plain, stored) => {
  if (!plain || !stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(plain), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
};

const DELIVERY_MODES = [
  'Road Transport',
  'Rail Cargo',
  'Air Cargo',
  'Express Courier',
  'Customer Self-Pickup'
];

const PAYMENT_UNLOCKED_STATUSES = [
  'ORDER_RECEIVED',
  'WAITING_FOR_DISPATCH',
  'ON_PRODUCTION',
  'SALES_ORDER_RAISED',
  'OUT_FOR_DELIVERY',
  'DISPATCHED',
  'DELIVERED',
  'INVOICED'
];

const parseOptionalDate = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  // Support DD-MM-YYYY as well as YYYY-MM-DD / ISO
  const dmy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  const parsed = dmy ? new Date(`${dmy[3]}-${dmy[2]}-${dmy[1]}T00:00:00.000Z`) : new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Checks live FinishedProduct.currentStock against ordered quantity per product line.
 * Aggregates duplicate product lines so multi-line orders don't double-count stock.
 * Returns WAITING_FOR_DISPATCH when every ordered product has enough stock, else ON_PRODUCTION.
 */
async function evaluateOrderStockAvailability(items = [], db = prisma) {
  const validItems = (items || []).filter((it) => it && it.productId);
  const productIds = [...new Set(validItems.map((it) => it.productId))];
  const dbProducts = productIds.length > 0
    ? await db.finishedProduct.findMany({
        where: { id: { in: productIds } },
        select: { id: true, code: true, name: true, productName: true, currentStock: true }
      })
    : [];
  const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

  const cumulativeOrdered = new Map();
  const breakdown = validItems.map((it) => {
    const qty = Math.max(0, Number(it.quantity || 0));
    const prod = prodMap.get(it.productId);
    const availableQty = Number(prod?.currentStock || 0);
    const prevOrdered = cumulativeOrdered.get(it.productId) || 0;
    const totalOrdered = prevOrdered + qty;
    cumulativeOrdered.set(it.productId, totalOrdered);
    const shortfall = Number(Math.max(0, totalOrdered - availableQty).toFixed(3));
    const inStock = shortfall <= 0;
    return {
      productId: it.productId,
      productCode: it.productCode || prod?.code || null,
      productName: it.productName || prod?.productName || prod?.name || 'Product',
      orderedQty: qty,
      cumulativeOrderedQty: totalOrdered,
      availableQty,
      shortfall,
      inStock,
      statusLabel: inStock ? 'In Stock (Waiting for Dispatch)' : `Order is on Production (Short ${shortfall})`
    };
  });

  const shortageCount = breakdown.filter((b) => !b.inStock).length;
  const allInStock = shortageCount === 0;
  return {
    allInStock,
    shortageCount,
    checkedAt: new Date().toISOString(),
    nextSuggestedStatus: allInStock ? 'WAITING_FOR_DISPATCH' : 'ON_PRODUCTION',
    items: breakdown
  };
}

const generatePortalToken = () => crypto.randomBytes(24).toString('hex');

const signPortalJwt = (account) => {
  return jwt.sign(
    {
      scope: 'CUSTOMER_PORTAL',
      portalAccountId: account.id,
      customerId: account.customerId,
      username: account.username
    },
    env.JWT_SECRET,
    { expiresIn: '30d' }
  );
};

const PACKING_DELIVERY_RATE = 0.06; // 6% of total product amount (excl. GST)
const PACKING_GST_RATE = 18; // 18% GST/IGST on packing & delivery charge

const generatePortalOrderNumber = async (tx, customerName = 'CU', dateInput = new Date()) => {
  const prefix = buildPortalOrderPrefix(customerName, dateInput);
  const rows = await tx.$queryRawUnsafe(
    `SELECT order_number FROM customer_portal_orders WHERE order_number LIKE $1 ORDER BY order_number DESC LIMIT 1`,
    `${prefix}%`
  );
  const last = Array.isArray(rows) && rows[0]?.order_number;
  if (!last || !String(last).startsWith(prefix)) return `${prefix}0001`;
  const tail = String(last).slice(prefix.length);
  const num = parseInt(tail, 10) || 0;
  return `${prefix}${String(num + 1).padStart(4, '0')}`;
};

const round2 = (v) => Number(Number(v || 0).toFixed(2));

/**
 * Builds the standardized itemized billing breakdown displayed across
 * Customer Store Cart, My Orders, and Cashfree Checkout.
 */
function buildBillingBreakdown(record = {}, items = null) {
  const lineItems = Array.isArray(items) ? items : (Array.isArray(record.items) ? record.items : []);
  const productAmount = round2(record.subtotal || 0);
  const packingCharges = round2(record.packingCharges || 0);
  const deliveryCharges = round2(record.deliveryCharges || 0);
  const totalPackingDelivery = round2(packingCharges + deliveryCharges);
  const packingGstRate = Number(record.packingGstRate ?? (totalPackingDelivery > 0 ? PACKING_GST_RATE : 0));
  const packingGstAmount = round2(packingCharges * (packingGstRate / 100));
  const deliveryGstRate = Number(record.deliveryGstRate ?? (deliveryCharges > 0 ? PACKING_GST_RATE : 0));
  const deliveryGstAmount = round2(deliveryCharges * (deliveryGstRate / 100));
  const packingAndDeliveryGst = round2(packingGstAmount + deliveryGstAmount);

  // Group product-level GST by rate (e.g. IGST 5%)
  const rateBuckets = new Map();
  let summedItemGst = 0;
  lineItems.forEach((it) => {
    const rate = Number(it.gstRate ?? 0);
    if (rate <= 0) return;
    const taxable = it.taxableAmount !== undefined
      ? Number(it.taxableAmount || 0)
      : Number(it.quantity || 0) * Number(it.unitPrice || 0) * (1 - Number(it.discountPercent || 0) / 100);
    const gstAmt = it.gstAmount !== undefined
      ? Number(it.gstAmount || 0)
      : taxable * (rate / 100);
    rateBuckets.set(rate, round2((rateBuckets.get(rate) || 0) + gstAmt));
    summedItemGst += gstAmt;
  });

  const savedTotalGst = round2(
    record.gstAmount !== undefined
      ? Number(record.gstAmount || 0)
      : (Number(record.cgstAmount || 0) + Number(record.sgstAmount || 0) + Number(record.igstAmount || 0))
  );

  // If line items were missing (e.g. legacy ERP summary), infer product GST from remainder
  if (rateBuckets.size === 0 && savedTotalGst > 0) {
    const inferredProductGst = round2(Math.max(0, savedTotalGst - packingAndDeliveryGst));
    if (inferredProductGst > 0) {
      rateBuckets.set(5, inferredProductGst);
      summedItemGst = inferredProductGst;
    }
  }

  const productGstBreakdown = Array.from(rateBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, amount]) => ({ rate, amount: round2(amount) }));

  const totalGstTax = savedTotalGst > 0 ? savedTotalGst : round2(summedItemGst + packingAndDeliveryGst);
  const packingAndProductAmount = round2(productAmount + totalPackingDelivery);
  const roundOff = round2(record.roundOff || 0);
  const grandTotal = round2(record.grandTotal !== undefined ? record.grandTotal : (packingAndProductAmount + totalGstTax + roundOff));

  return {
    productAmount,
    packingCharges: totalPackingDelivery,
    packingGstRate: totalPackingDelivery > 0 ? (packingCharges > 0 ? packingGstRate : deliveryGstRate) : PACKING_GST_RATE,
    packingAndProductAmount,
    productGstBreakdown,
    packingGstAmount: packingAndDeliveryGst,
    totalGstTax,
    roundOff,
    grandTotal
  };
}

/**
 * Strips internal ERP IDs, SO/INV/QT numbers, and confidential stock quantities
 * before returning an order payload to the customer storefront.
 */
const INTERNAL_DOC_REF_RE = /\b(?:SO|INV|QT|PO|CO|SMP|PL)[-\s_#]*\d{4,}\b/gi;
const scrubInternalDocRefs = (text) => {
  if (!text) return '';
  return String(text).replace(INTERNAL_DOC_REF_RE, '').replace(/\s{2,}/g, ' ').trim();
};

function sanitizeOrderForCustomer(ord, opts = {}) {
  if (!ord) return ord;
  const meta = ord.stockCheckMeta && typeof ord.stockCheckMeta === 'object'
    ? {
        allInStock: Boolean(ord.stockCheckMeta.allInStock),
        nextSuggestedStatus: ord.stockCheckMeta.nextSuggestedStatus,
        items: (ord.stockCheckMeta.items || []).map((it) => ({
          productId: it.productId,
          inStock: Boolean(it.inStock)
        }))
      }
    : null;

  const isPaid = isPaidPaymentStatus(ord.paymentStatus);
  const paymentLocked = Boolean(ord.paymentLocked || isPaid);
  const isErp = opts.source === 'ERP' || ord.source === 'ERP';
  const hasErpSalesOrder = Boolean(ord.erpSalesOrderId);
  const hasErpInvoice = Boolean(ord.erpInvoiceId);
  const canPay = !isErp && !isPaid && !paymentLocked && !['CANCELLED', 'QUOTATION_REJECTED'].includes(ord.status);

  const billingBreakdown = buildBillingBreakdown(ord, ord.items);
  const effectiveStatus = isErp
    ? ord.status
    : resolveEffectiveOrderStatus({
        status: ord.status,
        shipmentTracking: ord.shipmentTracking,
        expectedDeliveryDate: ord.expectedDeliveryDate
      });
  const paymentInvoice = isErp ? null : buildPublicPaymentInvoiceMeta(ord, { isAdmin: false });

  return {
    id: ord.id,
    orderNumber: ord.orderNumber,
    source: isErp ? 'ERP' : 'PORTAL',
    orderType: 'ORDER',
    status: effectiveStatus,
    baseStatus: ord.status,
    paymentStatus: isPaid ? 'PAID' : ord.paymentStatus,
    paymentLocked,
    paymentModeSelection: ord.paymentModeSelection || null,
    paymentMethod: ord.paymentMethod || null,
    paidAt: ord.paidAt || null,
    subtotal: Number(ord.subtotal || 0),
    discountAmount: Number(ord.discountAmount || 0),
    gstAmount: Number(ord.gstAmount || 0),
    cgstAmount: Number(ord.cgstAmount || 0),
    sgstAmount: Number(ord.sgstAmount || 0),
    igstAmount: Number(ord.igstAmount || 0),
    packingCharges: round2(Number(ord.packingCharges || 0) + Number(ord.deliveryCharges || 0)),
    packingGstRate: Number(ord.packingGstRate || PACKING_GST_RATE),
    deliveryCharges: 0,
    deliveryGstRate: 0,
    isInterState: Boolean(ord.isInterState),
    roundOff: round2(ord.roundOff || 0),
    grandTotal: round2(ord.grandTotal || 0),
    paidAmount: round2(ord.paidAmount || 0),
    deliveryAddress: ord.deliveryAddress || '',
    billToAddress: ord.billToAddress || ord.deliveryAddress || '',
    requestedDeliveryDate: ord.requestedDeliveryDate || null,
    expectedDeliveryDate: ord.expectedDeliveryDate || null,
    deliveryMode: ord.deliveryMode || null,
    transporterName: ord.transporterName || null,
    vehicleNo: ord.vehicleNo || null,
    lrNo: ord.lrNo || null,
    ewayBillNo: ord.ewayBillNo || null,
    allocatedLotNo: ord.allocatedLotNo || null,
    adminQuotationNote: scrubInternalDocRefs(ord.adminQuotationNote),
    paymentChannel: ord.paymentChannel || null,
    paymentReference: isErp ? null : (scrubInternalDocRefs(ord.paymentReference) || null),
    createdAt: ord.createdAt,
    updatedAt: ord.updatedAt,
    orderReceivedAt: ord.orderReceivedAt || null,
    salesOrderRaisedAt: ord.salesOrderRaisedAt || null,
    outForDeliveryAt: ord.outForDeliveryAt || null,
    invoicedAt: ord.invoicedAt || null,
    deliveredAt: ord.deliveredAt || null,
    hasErpSalesOrder,
    hasErpInvoice,
    canPay,
    items: (ord.items || []).map((it) => ({
      id: it.id,
      productId: it.productId,
      productCode: it.productCode || null,
      productName: it.productName || 'Item',
      uomName: it.uomName || 'PCS',
      imageUrl: it.imageUrl || null,
      quantity: Number(it.quantity || 0),
      unitPrice: Number(it.unitPrice || 0),
      discountPercent: Number(it.discountPercent || 0),
      gstRate: Number(it.gstRate || 0),
      taxableAmount: Number(it.taxableAmount || 0),
      gstAmount: Number(it.gstAmount || 0),
      lineTotal: Number(it.lineTotal || 0)
    })),
    stockCheckMeta: meta,
    billingBreakdown,
    paymentInvoice,
    shipmentTracking: sanitizeTrackingForCustomer(ord.shipmentTracking, ord.orderNumber),
    // Internal SO/INV/QT numbers are NEVER exposed to customers
    documentHistory: [],
    statusHistory: Array.isArray(ord.statusHistory)
      ? ord.statusHistory.map((ev) => ({
          ...ev,
          label: scrubInternalDocRefs(ev.label),
          detail: scrubInternalDocRefs(ev.detail)
        }))
      : []
  };
}

const generateErpReferenceNo = async (tx) => {
  const rows = await tx.$queryRawUnsafe(`
    SELECT reference_no FROM customer_orders
    WHERE reference_no LIKE 'CO-%'
    ORDER BY reference_no DESC
    LIMIT 1
  `);
  const last = Array.isArray(rows) && rows[0]?.reference_no;
  if (!last) return 'CO-000001';
  const num = parseInt(String(last).split('-')[1] || '0', 10) || 0;
  return `CO-${String(num + 1).padStart(6, '0')}`;
};

/**
 * Shared pure financial calculator for Customer Portal orders, quotations, and invoices.
 */
function computePortalFinancials({
  items = [],
  packingCharges = 0,
  packingGstRate = 0,
  deliveryCharges = 0,
  deliveryGstRate = 0,
  otherCharges = 0,
  discountAmount = 0,
  isInterState = false,
  manualRoundOff = null
}) {
  let subtotal = 0;
  let itemGstTotal = 0;

  const computedItems = items.map((it) => {
    const qty = Math.max(0.001, Number(it.quantity || 1));
    const unitPrice = Math.max(0, Number(it.unitPrice || 0));
    const discPct = Math.max(0, Math.min(100, Number(it.discountPercent || 0)));
    const gstRate = Math.max(0, Number(it.gstRate ?? 18));

    const gross = qty * unitPrice;
    const discVal = gross * (discPct / 100);
    const taxable = Number((gross - discVal).toFixed(2));
    const itemGst = Number((taxable * (gstRate / 100)).toFixed(2));
    const lineTotal = Number((taxable + itemGst).toFixed(2));

    subtotal += taxable;
    itemGstTotal += itemGst;

    return {
      ...it,
      quantity: qty,
      unitPrice,
      discountPercent: discPct,
      gstRate,
      taxableAmount: taxable,
      gstAmount: itemGst,
      lineTotal
    };
  });

  const extraDiscount = Math.max(0, Number(discountAmount || 0));
  const pkg = Math.max(0, Number(packingCharges || 0));
  const pkgGstRateVal = Math.max(0, Number(packingGstRate || 0));
  const pkgGst = Number((pkg * (pkgGstRateVal / 100)).toFixed(2));

  const del = Math.max(0, Number(deliveryCharges || 0));
  const delGstRateVal = Math.max(0, Number(deliveryGstRate || 0));
  const delGst = Number((del * (delGstRateVal / 100)).toFixed(2));

  const other = Math.max(0, Number(otherCharges || 0));

  const totalGst = Number((itemGstTotal + pkgGst + delGst).toFixed(2));
  const cgstAmount = isInterState ? 0 : Number((totalGst / 2).toFixed(2));
  const sgstAmount = isInterState ? 0 : Number((totalGst - cgstAmount).toFixed(2));
  const igstAmount = isInterState ? totalGst : 0;

  const rawTotal = Math.max(0, subtotal - extraDiscount + totalGst + pkg + del + other);
  const roundOff = manualRoundOff !== null && manualRoundOff !== undefined && manualRoundOff !== ''
    ? Number(Number(manualRoundOff).toFixed(2))
    : Number((Math.round(rawTotal) - rawTotal).toFixed(2));
  const grandTotal = Number(Math.max(0, rawTotal + roundOff).toFixed(2));

  const rateBuckets = new Map();
  computedItems.forEach((it) => {
    const r = Number(it.gstRate || 0);
    if (r > 0) rateBuckets.set(r, round2((rateBuckets.get(r) || 0) + Number(it.gstAmount || 0)));
  });

  return {
    items: computedItems,
    subtotal: Number(subtotal.toFixed(2)),
    discountAmount: Number(extraDiscount.toFixed(2)),
    itemGstTotal: round2(itemGstTotal),
    packingGstAmount: round2(pkgGst),
    deliveryGstAmount: round2(delGst),
    productGstBreakdown: Array.from(rateBuckets.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([rate, amount]) => ({ rate, amount: round2(amount) })),
    packingAndProductAmount: round2(subtotal + pkg + del),
    gstAmount: totalGst,
    cgstAmount,
    sgstAmount,
    igstAmount,
    packingCharges: Number(pkg.toFixed(2)),
    packingGstRate: pkgGstRateVal,
    deliveryCharges: Number(del.toFixed(2)),
    deliveryGstRate: delGstRateVal,
    otherCharges: Number(other.toFixed(2)),
    isInterState: Boolean(isInterState),
    roundOff,
    grandTotal
  };
}

const buildPortalLoginUrl = (req, token) => {
  const origin = env.FRONTEND_URL || req.headers.origin || 'http://localhost:5173';
  const cleanOrigin = String(origin).split(',')[0].trim().replace(/\/+$/, '');
  return `${cleanOrigin}/customer-portal/login?token=${encodeURIComponent(token)}`;
};

// ============================================================================
// CUSTOMER-SIDE PUBLIC / PORTAL AUTHENTICATED ENDPOINTS
// ============================================================================

async function portalLogin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { username, password, token } = req.body || {};

    let account = null;
    if (token) {
      account = await prisma.customerPortalAccount.findUnique({
        where: { portalToken: String(token).trim() },
        include: { customer: true }
      });
      if (!account) {
        return res.status(401).json({ error: 'Invalid or expired auto-login link.' });
      }
    } else {
      if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required.' });
      }
      account = await prisma.customerPortalAccount.findUnique({
        where: { username: String(username).trim() },
        include: { customer: true }
      });
      if (!account || !verifyPassword(password, account.passwordHash)) {
        return res.status(401).json({ error: 'Invalid username or password.' });
      }
    }

    if (!account.isActive) {
      return res.status(403).json({ error: 'Your portal account is currently disabled.' });
    }

    await prisma.customerPortalAccount.update({
      where: { id: account.id },
      data: { lastLoginAt: new Date() }
    });

    const jwtToken = signPortalJwt(account);
    res.json({
      token: jwtToken,
      account: {
        id: account.id,
        username: account.username,
        customerId: account.customerId,
        allowedPaymentModes: normalizeAllowedPaymentModes(account.allowedPaymentModes),
        lastLoginAt: new Date().toISOString()
      },
      customer: {
        id: account.customer.id,
        name: account.customer.name,
        email: account.customer.email,
        phone: account.customer.phone,
        address: account.customer.address,
        gstin: account.customer.gstin,
        customerType: account.customer.customerType
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getPortalProfile(req, res, next) {
  try {
    const [company, bankDetails] = await Promise.all([
      prisma.companyDetails.findFirst().catch(() => null),
      getBankTransferDetails()
    ]);
    res.json({
      account: {
        id: req.customerPortal.portalAccountId,
        username: req.customerPortal.username,
        customerId: req.customerPortal.customerId,
        allowedPaymentModes: normalizeAllowedPaymentModes(req.customerPortal.allowedPaymentModes)
      },
      customer: req.customerPortal.customer,
      company: company ? {
        companyName: company.companyName,
        phone: company.companyMobile,
        email: company.email,
        address: company.companyAddress,
        gstin: company.companyGstin,
        logoUrl: company.logoUrl
      } : null,
      bankDetails,
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: env.CASHFREE_ENV || 'SANDBOX'
      }
    });
  } catch (err) {
    next(err);
  }
}

function isDeliveredOrInvoicedErpOrder(erpOrder) {
  const docType = String(erpOrder?.type || '').toLowerCase();
  const rawStatus = String(erpOrder?.status || '').toLowerCase();
  if (rawStatus.includes('cancel') || rawStatus.includes('reject')) return false;
  return (
    docType === 'invoice' ||
    docType === 'pos' ||
    rawStatus.includes('delivered') ||
    rawStatus.includes('invoiced')
  );
}

/**
 * Pure helper: builds strictly customer-scoped repeat-order metrics per productId
 * from THIS customer's delivered / invoice-converted orders (deduplicating portal <-> ERP links).
 */
function buildCustomerOrderedBeforeMap({ portalOrders = [], erpOrders = [] } = {}) {
  const countedPortal = (portalOrders || []).filter((o) => {
    const s = String(o?.status || '').toUpperCase();
    if (s === 'CANCELLED' || s === 'QUOTATION_REJECTED') return false;
    return s === 'DELIVERED' || s === 'INVOICED' || Boolean(o?.erpInvoiceId);
  });

  const linkedErpIds = new Set();
  countedPortal.forEach((o) => {
    if (o.erpInvoiceId) linkedErpIds.add(o.erpInvoiceId);
    if (o.erpSalesOrderId) linkedErpIds.add(o.erpSalesOrderId);
  });

  const convertedParentIds = new Set();
  const allErpIds = new Set((erpOrders || []).map((o) => o.id));
  (erpOrders || []).forEach((o) => {
    if (o.sourceOrderId && allErpIds.has(o.sourceOrderId)) {
      convertedParentIds.add(o.sourceOrderId);
    }
  });

  const unifiedOrders = [];
  for (const o of countedPortal) {
    unifiedOrders.push({
      key: `portal:${o.id}`,
      orderedAt: o.deliveredAt || o.invoicedAt || o.createdAt || null,
      items: o.items || []
    });
  }
  for (const o of erpOrders || []) {
    if (!isDeliveredOrInvoicedErpOrder(o)) continue;
    if (linkedErpIds.has(o.id) || convertedParentIds.has(o.id)) continue;
    unifiedOrders.push({
      key: `erp:${o.id}`,
      orderedAt: o.createdAt || null,
      items: o.items || []
    });
  }

  // Sort newest first so the first time we encounter a productId sets its latest order info
  unifiedOrders.sort((a, b) => new Date(b.orderedAt || 0).getTime() - new Date(a.orderedAt || 0).getTime());

  const stats = new Map();
  for (const ord of unifiedOrders) {
    const qtyInThisOrder = new Map();
    for (const it of ord.items) {
      if (!it?.productId) continue;
      const q = Number(it.quantity || 0);
      if (q <= 0) continue;
      qtyInThisOrder.set(it.productId, (qtyInThisOrder.get(it.productId) || 0) + q);
    }
    for (const [productId, ordQty] of qtyInThisOrder.entries()) {
      let entry = stats.get(productId);
      if (!entry) {
        entry = {
          orderCount: 0,
          totalQty: 0,
          lastQty: ordQty,
          lastOrderedAt: ord.orderedAt ? new Date(ord.orderedAt).toISOString() : null
        };
        stats.set(productId, entry);
      }
      entry.orderCount += 1;
      entry.totalQty = Number((entry.totalQty + ordQty).toFixed(2));
    }
  }
  return stats;
}

function compareByCustomerHistoryThenPopularity(a, b) {
  const countDiff = Number(b.myOrderCount || 0) - Number(a.myOrderCount || 0);
  if (countDiff !== 0) return countDiff;
  const qtyDiff = Number(b.myTotalQty || 0) - Number(a.myTotalQty || 0);
  if (qtyDiff !== 0) return qtyDiff;
  const dateDiff =
    new Date(b.myLastOrderedAt || 0).getTime() - new Date(a.myLastOrderedAt || 0).getTime();
  if (dateDiff !== 0) return dateDiff;
  return (Number(b.unitsSold || 0) - Number(a.unitsSold || 0)) || (Number(b.avgRating || 0) - Number(a.avgRating || 0));
}

async function getPortalCatalog(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const customerId = req.customerPortal.customerId;
    const portalAccountId = req.customerPortal.portalAccountId;
    const {
      search = '',
      categoryId = 'ALL',
      subcategoryId = 'ALL',
      filter = 'all',
      sortBy = 'popular',
      minPrice = '',
      maxPrice = ''
    } = req.query;

    const [
      products,
      categories,
      subcategories,
      erpOrderItems,
      portalOrderItems,
      ratings,
      wishlistRows,
      myErpOrders,
      myPortalOrders
    ] = await Promise.all([
      prisma.finishedProduct.findMany({
        where: { deletedAt: null },
        include: {
          category: { select: { id: true, name: true, code: true } },
          subcategory: { select: { id: true, name: true, code: true, categoryId: true } },
          unit: { select: { id: true, name: true, abbreviation: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.productCategory.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { name: 'asc' }
      }),
      prisma.productSubcategory.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { name: 'asc' }
      }),
      prisma.customerOrderItem.groupBy({
        by: ['productId'],
        where: { productId: { not: null } },
        _sum: { quantity: true }
      }).catch(() => []),
      prisma.customerPortalOrderItem.groupBy({
        by: ['productId'],
        _sum: { quantity: true }
      }).catch(() => []),
      prisma.customerProductRating.findMany({
        select: { productId: true, customerId: true, rating: true }
      }).catch(() => []),
      prisma.customerPortalWishlist.findMany({
        where: { portalAccountId },
        select: { productId: true }
      }).catch(() => []),
      prisma.customerOrder.findMany({
        where: { customerId, deletedAt: null },
        select: {
          id: true,
          type: true,
          status: true,
          sourceOrderId: true,
          createdAt: true,
          items: {
            where: { productId: { not: null }, isPackingCharge: false },
            select: { productId: true, quantity: true }
          }
        },
        orderBy: { createdAt: 'desc' }
      }).catch(() => []),
      prisma.customerPortalOrder.findMany({
        where: { customerId },
        select: {
          id: true,
          status: true,
          erpInvoiceId: true,
          erpSalesOrderId: true,
          deliveredAt: true,
          invoicedAt: true,
          createdAt: true,
          items: {
            select: { productId: true, quantity: true }
          }
        },
        orderBy: { createdAt: 'desc' }
      }).catch(() => [])
    ]);
    const wishlistSet = new Set((wishlistRows || []).map((w) => w.productId));
    const myOrderedBeforeMap = buildCustomerOrderedBeforeMap({
      portalOrders: myPortalOrders,
      erpOrders: myErpOrders
    });

    const soldMap = {};
    for (const row of erpOrderItems) {
      if (row.productId) {
        soldMap[row.productId] = (soldMap[row.productId] || 0) + Number(row._sum?.quantity || 0);
      }
    }
    for (const row of portalOrderItems) {
      if (row.productId) {
        soldMap[row.productId] = (soldMap[row.productId] || 0) + Number(row._sum?.quantity || 0);
      }
    }

    const ratingStatsMap = {};
    const myRatingMap = {};
    for (const r of ratings) {
      if (!ratingStatsMap[r.productId]) {
        ratingStatsMap[r.productId] = { sum: 0, count: 0 };
      }
      ratingStatsMap[r.productId].sum += Number(r.rating || 5);
      ratingStatsMap[r.productId].count += 1;
      if (r.customerId === customerId) {
        myRatingMap[r.productId] = Number(r.rating || 0);
      }
    }

    let enriched = products.map((p) => {
      const stats = ratingStatsMap[p.id];
      const unitsSold = Number(soldMap[p.id] || 0);
      const myHist = myOrderedBeforeMap.get(p.id) || null;
      // Display authentic customer ratings when present; provide clear zero when unrated
      const avgRating = stats && stats.count > 0 ? Number((stats.sum / stats.count).toFixed(1)) : 0;
      const ratingCount = stats?.count || 0;
      const cgst = Number(p.cgst || 0);
      const sgst = Number(p.sgst || 0);
      const igst = Number(p.igst || 0);
      const gstRate = igst > 0 ? igst : (cgst + sgst > 0 ? cgst + sgst : 18);
      const price = Number(p.salePrice || 0);

      return {
        id: p.id,
        code: p.code,
        sku: p.sku,
        name: p.productName || p.name,
        rawName: p.name,
        categoryId: p.categoryId,
        categoryName: p.category?.name || 'Uncategorized',
        subcategoryId: p.subcategoryId,
        subcategoryName: p.subcategory?.name || null,
        unitId: p.unitId,
        uomName: p.unit?.abbreviation || p.unit?.name || 'PCS',
        salePrice: price,
        gstRate,
        cgst,
        sgst,
        igst,
        // Confidential: do NOT expose currentStock to B2B customers; expose MOQ instead
        minOrderQty: Math.max(1, Number(p.minOrderQty || 1)),
        imageUrl: p.imageUrl,
        brand: p.brand,
        description: p.description,
        keyFeatures: p.keyFeatures,
        size: p.size,
        color: p.color,
        weightValue: p.weightValue ? Number(p.weightValue) : null,
        weightUnit: p.weightUnit,
        unitsSold,
        myOrderCount: myHist ? myHist.orderCount : 0,
        myTotalQty: myHist ? myHist.totalQty : 0,
        myLastQty: myHist ? myHist.lastQty : 0,
        myLastOrderedAt: myHist ? myHist.lastOrderedAt : null,
        hasOrderedBefore: Boolean(myHist && myHist.orderCount > 0),
        avgRating,
        ratingCount,
        myRating: myRatingMap[p.id] || 0,
        isWishlisted: wishlistSet.has(p.id),
        createdAt: p.createdAt
      };
    });

    // Apply optional server-side filters (frontend also filters/sorts interactively without extra latency)
    const term = String(search || '').trim();
    if (term) {
      enriched = filterAndRankFuzzy(enriched, term, (p) => [
        p.name,
        p.code,
        p.sku,
        p.categoryName,
        p.subcategoryName,
        p.brand,
      ]);
    }
    if (categoryId && categoryId !== 'ALL') {
      enriched = enriched.filter((p) => p.categoryId === categoryId);
    }
    if (subcategoryId && subcategoryId !== 'ALL') {
      enriched = enriched.filter((p) => p.subcategoryId === subcategoryId);
    }
    if (minPrice !== '' && !isNaN(Number(minPrice))) {
      enriched = enriched.filter((p) => p.salePrice >= Number(minPrice));
    }
    if (maxPrice !== '' && !isNaN(Number(maxPrice))) {
      enriched = enriched.filter((p) => p.salePrice <= Number(maxPrice));
    }
    if (filter === 'ordered_before') {
      enriched = enriched.filter((p) => p.hasOrderedBefore).sort(compareByCustomerHistoryThenPopularity);
    } else if (filter === 'top_selling') {
      enriched = enriched.filter((p) => p.unitsSold > 0).sort((a, b) => b.unitsSold - a.unitsSold);
    } else if (filter === 'top_rated') {
      enriched = enriched.sort((a, b) => (b.avgRating - a.avgRating) || (b.ratingCount - a.ratingCount));
    } else if (filter === 'low_cost') {
      enriched = enriched.sort((a, b) => a.salePrice - b.salePrice);
    }

    if (sortBy === 'price_asc') enriched.sort((a, b) => a.salePrice - b.salePrice);
    else if (sortBy === 'price_desc') enriched.sort((a, b) => b.salePrice - a.salePrice);
    else if (sortBy === 'rating') enriched.sort((a, b) => (b.avgRating - a.avgRating) || (b.unitsSold - a.unitsSold));
    else if (sortBy === 'popular') enriched.sort(compareByCustomerHistoryThenPopularity);
    else if (sortBy === 'name_asc') enriched.sort((a, b) => a.name.localeCompare(b.name));

    res.json({
      products: enriched,
      categories,
      subcategories,
      orderedBeforeCount: myOrderedBeforeMap.size
    });
  } catch (err) {
    next(err);
  }
}

async function ratePortalProduct(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { productId } = req.params;
    const ratingVal = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating || 5))));
    const review = req.body?.review ? String(req.body.review).trim() : null;

    const saved = await prisma.customerProductRating.upsert({
      where: {
        productId_customerId: {
          productId,
          customerId: req.customerPortal.customerId
        }
      },
      update: { rating: ratingVal, review },
      create: {
        productId,
        customerId: req.customerPortal.customerId,
        rating: ratingVal,
        review
      }
    });

    res.json(saved);
  } catch (err) {
    next(err);
  }
}

async function getMyWishlist(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const portalAccountId = req.customerPortal.portalAccountId;

    const rows = await prisma.customerPortalWishlist.findMany({
      where: { portalAccountId },
      include: {
        product: {
          include: {
            category: { select: { id: true, name: true } },
            subcategory: { select: { id: true, name: true } },
            unit: { select: { id: true, name: true, abbreviation: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const items = rows
      .filter((r) => r.product && !r.product.deletedAt)
      .map((r) => {
        const p = r.product;
        const cgst = Number(p.cgst || 0);
        const sgst = Number(p.sgst || 0);
        const igst = Number(p.igst || 0);
        const gstRate = igst > 0 ? igst : (cgst + sgst > 0 ? cgst + sgst : 5);
        return {
          wishlistId: r.id,
          createdAt: r.createdAt,
          id: p.id,
          productId: p.id,
          code: p.code,
          sku: p.sku,
          name: p.productName || p.name,
          categoryId: p.categoryId,
          categoryName: p.category?.name || 'Uncategorized',
          subcategoryId: p.subcategoryId,
          subcategoryName: p.subcategory?.name || null,
          uomName: p.unit?.abbreviation || p.unit?.name || 'pcs',
          salePrice: Number(p.salePrice || 0),
          gstRate,
          // Confidential: do NOT expose currentStock to B2B customers; expose MOQ instead
          minOrderQty: Math.max(1, Number(p.minOrderQty || 1)),
          imageUrl: p.imageUrl || null
        };
      });

    res.json({
      count: items.length,
      productIds: items.map((i) => i.productId),
      items
    });
  } catch (err) {
    next(err);
  }
}

async function toggleWishlistItem(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { productId } = req.params;
    const portalAccountId = req.customerPortal.portalAccountId;
    const customerId = req.customerPortal.customerId;

    const product = await prisma.finishedProduct.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true }
    });
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const existing = await prisma.customerPortalWishlist.findUnique({
      where: {
        portalAccountId_productId: { portalAccountId, productId }
      }
    });

    let wishlisted = false;
    if (existing) {
      await prisma.customerPortalWishlist.delete({ where: { id: existing.id } });
      wishlisted = false;
    } else {
      await prisma.customerPortalWishlist.create({
        data: { portalAccountId, customerId, productId }
      });
      wishlisted = true;
    }

    const count = await prisma.customerPortalWishlist.count({
      where: { portalAccountId }
    });

    res.json({ wishlisted, productId, count });
  } catch (err) {
    next(err);
  }
}

async function removeWishlistItem(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { productId } = req.params;
    const portalAccountId = req.customerPortal.portalAccountId;

    await prisma.customerPortalWishlist.deleteMany({
      where: { portalAccountId, productId }
    });

    const count = await prisma.customerPortalWishlist.count({
      where: { portalAccountId }
    });

    res.json({ wishlisted: false, productId, count });
  } catch (err) {
    next(err);
  }
}

function resolveSafeFrontendOrigin(req) {
  const configured = String(env.FRONTEND_URL || '')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const reqOrigin = String(req?.headers?.origin || '').trim().replace(/\/+$/, '');
  if (reqOrigin && configured.includes(reqOrigin)) {
    return reqOrigin;
  }
  return configured[0] || reqOrigin || 'http://localhost:5173';
}

function parseJsonField(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return val;
}

/**
 * Validates cart items strictly against live DB products, prices, GST, and MOQ,
 * returning an authoritative server-computed draft without persisting any order row.
 */
async function preparePortalOrderDraft({
  items = [],
  isInterState = false,
  requestedDeliveryDate = null,
  deliveryMode = null,
  customerNote = '',
  customerPortal
}) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      ok: false,
      statusCode: 400,
      payload: { error: 'Your cart is empty. Please add at least one end product.' }
    };
  }

  // Addresses are managed exclusively by ERP Admin (always read authoritative DB profile)
  const authoritativeAddress = String(customerPortal?.customer?.address || '').trim();
  const cleanDeliveryMode = deliveryMode && DELIVERY_MODES.includes(String(deliveryMode).trim())
    ? String(deliveryMode).trim()
    : (deliveryMode ? String(deliveryMode).trim() : null);
  const parsedReqDeliveryDate = parseOptionalDate(requestedDeliveryDate);

  const productIds = [...new Set(items.map((i) => i.productId).filter(Boolean))];
  const dbProducts = await prisma.finishedProduct.findMany({
    where: { id: { in: productIds }, deletedAt: null },
    include: { unit: true }
  });
  const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

  const resolvedItems = [];
  const qtyByProductId = new Map();
  for (const it of items) {
    const prod = prodMap.get(it.productId);
    if (!prod) {
      return {
        ok: false,
        statusCode: 400,
        payload: { error: `Product ${it.productId} not found.` }
      };
    }
    const rawQty = Number(it.quantity);
    const qty = Number.isFinite(rawQty) ? rawQty : 0;
    if (qty <= 0) {
      const uomName = prod.unit?.abbreviation || prod.unit?.name || 'PCS';
      const minOrderQty = Math.max(1, Number(prod.minOrderQty || 1));
      return {
        ok: false,
        statusCode: 400,
        payload: {
          error: `${prod.productName || prod.name} requires a minimum order quantity of ${minOrderQty} ${uomName}.`,
          code: 'MOQ_NOT_MET',
          violations: [{
            productId: prod.id,
            code: prod.code,
            name: prod.productName || prod.name,
            orderedQty: qty,
            minOrderQty,
            uomName
          }]
        }
      };
    }
    qtyByProductId.set(prod.id, (qtyByProductId.get(prod.id) || 0) + qty);
  }

  const moqViolations = [];
  for (const [productId, totalQty] of qtyByProductId.entries()) {
    const prod = prodMap.get(productId);
    const uomName = prod.unit?.abbreviation || prod.unit?.name || 'PCS';
    const minOrderQty = Math.max(1, Number(prod.minOrderQty || 1));
    if (totalQty < minOrderQty) {
      moqViolations.push({
        productId: prod.id,
        code: prod.code,
        name: prod.productName || prod.name,
        orderedQty: totalQty,
        minOrderQty,
        uomName
      });
    }
  }

  if (moqViolations.length > 0) {
    const first = moqViolations[0];
    const msg = moqViolations.length === 1
      ? `${first.name} requires a minimum order quantity of ${first.minOrderQty} ${first.uomName} (ordered ${first.orderedQty}).`
      : `${moqViolations.length} items are below their minimum order quantity. First: ${first.name} requires at least ${first.minOrderQty} ${first.uomName}.`;
    return {
      ok: false,
      statusCode: 400,
      payload: {
        error: msg,
        code: 'MOQ_NOT_MET',
        violations: moqViolations
      }
    };
  }

  for (const it of items) {
    const prod = prodMap.get(it.productId);
    const cgst = Number(prod.cgst || 0);
    const sgst = Number(prod.sgst || 0);
    const igst = Number(prod.igst || 0);
    const gstRate = igst > 0 ? igst : (cgst + sgst > 0 ? cgst + sgst : 5);
    const uomName = prod.unit?.abbreviation || prod.unit?.name || 'PCS';
    const minOrderQty = Math.max(1, Number(prod.minOrderQty || 1));
    const qty = Number(it.quantity);

    resolvedItems.push({
      productId: prod.id,
      productCode: prod.code,
      productName: prod.productName || prod.name,
      sku: prod.sku || null,
      hsnCode: null,
      uomName,
      imageUrl: prod.imageUrl || null,
      quantity: qty,
      minOrderQty,
      unitPrice: Number(prod.salePrice || 0),
      discountPercent: 0,
      gstRate
    });
  }

  const preSubtotal = resolvedItems.reduce((sum, it) => sum + Number(it.quantity || 0) * Number(it.unitPrice || 0), 0);
  const autoPackingDeliveryCharge = round2(preSubtotal * PACKING_DELIVERY_RATE);

  const financials = computePortalFinancials({
    items: resolvedItems,
    packingCharges: autoPackingDeliveryCharge,
    packingGstRate: PACKING_GST_RATE,
    deliveryCharges: 0,
    deliveryGstRate: 0,
    isInterState: Boolean(isInterState)
  });

  const stockCheckMeta = await evaluateOrderStockAvailability(resolvedItems, prisma);

  return {
    ok: true,
    draft: {
      authoritativeAddress,
      cleanDeliveryMode,
      parsedReqDeliveryDate,
      isInterState: Boolean(isInterState),
      customerNote: customerNote || '',
      financials,
      stockCheckMeta
    }
  };
}

async function createPortalOrder(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const {
      items = [],
      customerNote,
      isInterState = false,
      requestedDeliveryDate = null,
      deliveryMode = null,
      paymentModeSelection = 'COD'
    } = req.body || {};

    const allowedModes = normalizeAllowedPaymentModes(req.customerPortal?.allowedPaymentModes);
    const defaultPayMode = allowedModes[0] || 'COD';
    const rawPaySelection = String(paymentModeSelection || defaultPayMode).trim().toUpperCase();
    const normalizedPaySelection = ALLOWED_PAYMENT_SELECTIONS.has(rawPaySelection) ? rawPaySelection : defaultPayMode;

    // Strictly enforce per-customer admin-configured payment methods
    if (!allowedModes.includes(normalizedPaySelection)) {
      return res.status(403).json({
        error: 'This payment method is not enabled for your account. Please select an allowed payment method.',
        code: 'PAYMENT_MODE_NOT_ALLOWED',
        allowedPaymentModes: allowedModes
      });
    }

    // Online payment orders may ONLY be placed AFTER Cashfree verifies PAID + cf_payment_id + exact amount
    if (normalizedPaySelection === 'CASHFREE_ONLINE') {
      return res.status(400).json({
        error: 'Online payment orders can only be placed after Cashfree payment succeeds and is verified. Please use online checkout.',
        code: 'ONLINE_PAYMENT_REQUIRED'
      });
    }

    const safeCustomerNote = String(customerNote || '').slice(0, 1000);

    const prep = await preparePortalOrderDraft({
      items,
      isInterState,
      requestedDeliveryDate,
      deliveryMode,
      customerNote: safeCustomerNote,
      customerPortal: req.customerPortal
    });
    if (!prep.ok) {
      return res.status(prep.statusCode).json(prep.payload);
    }

    const {
      authoritativeAddress,
      cleanDeliveryMode,
      parsedReqDeliveryDate,
      financials,
      stockCheckMeta
    } = prep.draft;
    const normalizedOrderType = 'ORDER';

    const { ipAddress, userAgent } = getClientMeta(req);
    const created = await prisma.$transaction(async (tx) => {
      const orderNumber = await generatePortalOrderNumber(tx, req.customerPortal.customer?.name);
      const order = await tx.customerPortalOrder.create({
        data: {
          orderNumber,
          customerId: req.customerPortal.customerId,
          portalAccountId: req.customerPortal.portalAccountId,
          status: 'ORDER_PLACED',
          orderType: normalizedOrderType,
          subtotal: financials.subtotal,
          discountAmount: financials.discountAmount,
          gstAmount: financials.gstAmount,
          cgstAmount: financials.cgstAmount,
          sgstAmount: financials.sgstAmount,
          igstAmount: financials.igstAmount,
          packingCharges: financials.packingCharges,
          packingGstRate: financials.packingGstRate,
          deliveryCharges: 0,
          deliveryGstRate: 0,
          roundOff: financials.roundOff,
          grandTotal: financials.grandTotal,
          paymentStatus: 'UNPAID',
          paymentLocked: false,
          paymentModeSelection: normalizedPaySelection,
          paymentMethod: normalizedPaySelection === 'COD' ? 'COD' : (normalizedPaySelection === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'CASHFREE_ONLINE'),
          paymentChannel: normalizedPaySelection === 'COD' ? 'COD' : (normalizedPaySelection === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'ONLINE'),
          paidAmount: 0,
          deliveryAddress: authoritativeAddress,
          billToAddress: authoritativeAddress,
          requestedDeliveryDate: parsedReqDeliveryDate,
          expectedDeliveryDate: parsedReqDeliveryDate,
          deliveryMode: cleanDeliveryMode,
          stockCheckMeta,
          customerNote: customerNote || '',
          items: {
            create: financials.items.map((it) => ({
              productId: it.productId,
              productCode: it.productCode,
              productName: it.productName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              imageUrl: it.imageUrl,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              taxableAmount: it.taxableAmount,
              gstAmount: it.gstAmount,
              lineTotal: it.lineTotal
            }))
          }
        },
        include: { items: true, customer: true }
      });

      let initialPaymentId = null;
      if (tx.customerPortalPayment && typeof tx.customerPortalPayment.create === 'function' && normalizedPaySelection !== 'CASHFREE_ONLINE') {
        const payRow = await tx.customerPortalPayment.create({
          data: {
            id: crypto.randomUUID(),
            portalOrderId: order.id,
            orderNumber: order.orderNumber,
            customerId: order.customerId,
            gateway: normalizedPaySelection === 'COD' ? 'COD' : 'BANK_TRANSFER',
            paymentGroup: normalizedPaySelection === 'COD' ? 'COD' : 'BANK_TRANSFER',
            paymentMethod: normalizedPaySelection === 'COD' ? 'COD' : 'BANK_TRANSFER',
            methodSummary: normalizedPaySelection === 'COD' ? 'Cash on Delivery' : 'Manual Bank Transfer (NEFT/RTGS/IMPS)',
            currency: 'INR',
            expectedAmount: financials.grandTotal,
            paidAmount: 0,
            convenienceFee: 0,
            status: normalizedPaySelection === 'COD' ? 'COD_PENDING' : 'AWAITING_BANK_TRANSFER',
            customerName: req.customerPortal.customer?.name || null,
            customerEmail: req.customerPortal.customer?.email || null,
            customerPhone: req.customerPortal.customer?.phone || null,
            ipAddress,
            userAgent
          }
        }).catch(() => null);
        initialPaymentId = payRow?.id || null;
      }

      await recordPaymentEvent(tx, {
        portalOrderId: order.id,
        paymentId: initialPaymentId,
        orderNumber: order.orderNumber,
        eventType: normalizedPaySelection === 'COD'
          ? 'COD_SELECTED'
          : (normalizedPaySelection === 'BANK_TRANSFER' ? 'BANK_TRANSFER_SELECTED' : 'ORDER_CREATED_ONLINE'),
        source: 'CUSTOMER',
        previousStatus: null,
        nextStatus: 'UNPAID',
        amount: financials.grandTotal,
        actorId: req.customerPortal.portalAccountId,
        actorName: req.customerPortal.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        message: `Order ${order.orderNumber} placed with payment method ${normalizedPaySelection} (₹${Number(financials.grandTotal).toFixed(2)}, ₹0 extra payment charge).`
      });

      return order;
    });

    await emitModuleEvent({
      req,
      action: 'CREATE',
      tableName: 'CustomerPortalOrder',
      recordId: created.id,
      newValue: {
        orderNumber: created.orderNumber,
        orderType: created.orderType,
        customerName: created.customer?.name,
        grandTotal: created.grandTotal,
        status: created.status,
      },
      notificationType: 'CUSTOMER_PORTAL_ORDER_CREATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: created.id,
      message: `New B2B Store Order ${created.orderNumber} placed by ${created.customer?.name || 'Customer'} (₹${Number(created.grandTotal || 0).toFixed(2)}).`,
      metadata: { orderNumber: created.orderNumber, orderNo: created.orderNumber, orderType: created.orderType, customerId: created.customerId, grandTotal: created.grandTotal },
    });

    res.status(201).json(sanitizeOrderForCustomer(created, { source: 'PORTAL' }));
  } catch (err) {
    next(err);
  }
}

function mapErpStatusToPortalStatus(erpOrder) {
  const docType = String(erpOrder?.type || '').toLowerCase();
  const rawStatus = String(erpOrder?.status || '').toLowerCase();
  if (rawStatus.includes('cancel') || rawStatus.includes('reject')) return 'CANCELLED';
  if (docType === 'invoice') return 'INVOICED';
  if (rawStatus.includes('delivered')) return 'DELIVERED';
  if (rawStatus.includes('out for delivery') || rawStatus.includes('dispatched') || rawStatus.includes('shipped') || rawStatus.includes('ready for shipment')) {
    return 'OUT_FOR_DELIVERY';
  }
  if (rawStatus.includes('shortage') || rawStatus.includes('production')) return 'ON_PRODUCTION';
  if (rawStatus.includes('invoiced')) return 'INVOICED';
  if (docType === 'quotation') return 'QUOTATION_SENT';
  if (rawStatus.includes('confirmed') || rawStatus.includes('open') || rawStatus.includes('pending') || rawStatus.includes('waiting')) {
    return 'WAITING_FOR_DISPATCH';
  }
  return 'ORDER_RECEIVED';
}

function normalizeErpPaymentStatus(rawPayment) {
  const p = String(rawPayment || '').toUpperCase();
  if (p === 'PAID' || p === 'SUCCESS') return 'PAID';
  if (p === 'PARTIAL' || p === 'PARTIALLY_PAID') return 'PARTIAL';
  return 'UNPAID';
}

function buildErpDocumentChain(erpOrder, erpById) {
  const chain = [];
  const visited = new Set();
  let cur = erpOrder;
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    chain.unshift({
      id: cur.id,
      type: cur.type || 'Order',
      referenceNo: cur.docNo || cur.referenceNo,
      status: cur.status,
      paymentStatus: cur.paymentStatus,
      date: cur.createdAt,
      deliveryDate: cur.deliveryDate || null,
      grandTotal: Number(cur.grandTotal || 0)
    });
    cur = cur.sourceOrderId ? erpById.get(cur.sourceOrderId) : null;
  }
  return chain;
}

function buildOrderStatusHistory(record) {
  const events = [];
  if (record.createdAt) {
    events.push({
      label: 'Order Placed',
      at: record.createdAt,
      detail: record.orderNumber
    });
  }
  if (record.orderReceivedAt) events.push({ label: 'Order Received', at: record.orderReceivedAt, detail: '' });
  if (record.salesOrderRaisedAt) events.push({ label: 'Order Confirmed for Fulfillment', at: record.salesOrderRaisedAt, detail: '' });
  if (record.status === 'ON_PRODUCTION') {
    events.push({ label: 'Order is on Production', at: record.updatedAt || record.createdAt, detail: 'Production scheduled' });
  } else if (record.status === 'WAITING_FOR_DISPATCH') {
    events.push({ label: 'Waiting for Dispatch', at: record.updatedAt || record.createdAt, detail: 'Awaiting dispatch & lot' });
  }
  if (record.shipmentTracking?.courierCompany && record.shipmentTracking?.awbNumber) {
    const expYmd = extractYmdIST(record.shipmentTracking.expectedDeliveryDate || record.expectedDeliveryDate);
    events.push({
      label: `Courier Assigned • ${record.shipmentTracking.courierCompany}`,
      at: record.shipmentTracking.dispatchDate || record.shipmentTracking.updatedAt || record.updatedAt,
      detail: `AWB: ${record.shipmentTracking.awbNumber}${record.shipmentTracking.consignmentId ? ` • Consignment: ${record.shipmentTracking.consignmentId}` : ''}${expYmd ? ` • Expected Delivery: ${expYmd}` : ''}`
    });
  }
  const effectiveSt = resolveEffectiveOrderStatus({
    status: record.status,
    shipmentTracking: record.shipmentTracking,
    expectedDeliveryDate: record.expectedDeliveryDate
  });
  if (effectiveSt === 'OUT_FOR_DELIVERY' && !record.outForDeliveryAt && hasCourierDetails(record.shipmentTracking)) {
    const expYmd = extractYmdIST(record.shipmentTracking.expectedDeliveryDate || record.expectedDeliveryDate);
    events.push({
      label: 'Out for Delivery',
      at: expYmd ? `${expYmd}T09:00:00+05:30` : (record.shipmentTracking.updatedAt || record.updatedAt),
      detail: `${record.shipmentTracking.courierCompany} • AWB: ${record.shipmentTracking.awbNumber}`
    });
  }
  if (record.outForDeliveryAt) events.push({ label: 'Out for Delivery', at: record.outForDeliveryAt, detail: record.deliveryMode || '' });
  if (record.invoicedAt) events.push({ label: 'Billing Completed', at: record.invoicedAt, detail: '' });
  if (record.deliveredAt) events.push({ label: 'Delivered', at: record.deliveredAt, detail: '' });
  if (Array.isArray(record.deliveryNotes)) {
    record.deliveryNotes.forEach((dn) => {
      events.push({
        label: `Dispatch Update (${dn.status || 'Update'})`,
        at: dn.deliveryDate,
        detail: dn.note || ''
      });
    });
  }
  return events.sort((a, b) => new Date(a.at || 0).getTime() - new Date(b.at || 0).getTime());
}

async function listMyPortalOrders(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureShipmentTrackingSchema(prisma);
    const customerId = req.customerPortal.customerId;
    const customerName = req.customerPortal.customer?.name || 'Customer';
    const [orders, erpOrders] = await Promise.all([
      prisma.customerPortalOrder.findMany({
        where: { customerId },
        include: {
          items: true,
          customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.customerOrder.findMany({
        where: {
          customerId,
          deletedAt: null,
          type: { in: ['Sales Order', 'Invoice', 'POS'] }
        },
        include: {
          items: {
            where: { isPackingCharge: false },
            include: { product: { select: { id: true, code: true, name: true, imageUrl: true } } }
          },
          deliveries: { orderBy: { deliveryDate: 'asc' } }
        },
        orderBy: { createdAt: 'desc' }
      })
    ]);

    const erpById = new Map((erpOrders || []).map((o) => [o.id, o]));
    const invoiceBySourceOrderId = new Map();
    (erpOrders || []).forEach((o) => {
      if (o.sourceOrderId && String(o.type || '').trim().toLowerCase() === 'invoice') {
        if (!invoiceBySourceOrderId.has(o.sourceOrderId)) {
          invoiceBySourceOrderId.set(o.sourceOrderId, o);
        }
      }
    });

    const resolvedInvoiceByPortalId = new Map();
    const linkedErpIds = new Set();
    orders.forEach((ord) => {
      if (ord.erpSalesOrderId) linkedErpIds.add(ord.erpSalesOrderId);
      if (ord.erpQuotationId) linkedErpIds.add(ord.erpQuotationId);
      const resolvedInvoiceId =
        ord.erpInvoiceId ||
        (ord.erpSalesOrderId ? invoiceBySourceOrderId.get(ord.erpSalesOrderId)?.id : null) ||
        null;
      if (resolvedInvoiceId) {
        resolvedInvoiceByPortalId.set(ord.id, resolvedInvoiceId);
        linkedErpIds.add(resolvedInvoiceId);
      }
    });

    const convertedParentIds = new Set();
    (erpOrders || []).forEach((o) => {
      if (o.sourceOrderId && erpById.has(o.sourceOrderId)) {
        convertedParentIds.add(o.sourceOrderId);
      }
    });

    // Track sequence counters per CP<CC><FY4><MM> prefix so legacy ERP orders
    // also receive unique customer-facing tracking IDs without exposing SO/INV numbers.
    const seqByPrefix = new Map();
    const recordPrefixSeq = (numStr) => {
      const m = String(numStr || '').match(/^(CP[A-Z]{2}\d{6})(\d{4})$/);
      if (!m) return;
      const val = parseInt(m[2], 10) || 0;
      if (val > (seqByPrefix.get(m[1]) || 0)) seqByPrefix.set(m[1], val);
    };
    orders.forEach((o) => recordPrefixSeq(o.orderNumber));

    const trackingRows = await fetchTrackingByOrderIds(
      prisma,
      [...erpById.keys()],
      orders.map((o) => o.id)
    ).catch(() => []);
    const trackingByOrderId = new Map();
    const trackingByPortalId = new Map();
    trackingRows.forEach((t) => {
      if (t.orderId && !trackingByOrderId.has(t.orderId)) trackingByOrderId.set(t.orderId, t);
      if (t.portalOrderId && !trackingByPortalId.has(t.portalOrderId)) trackingByPortalId.set(t.portalOrderId, t);
    });

    const sanitizedPortal = orders.map((ord) => {
      const resolvedErpInvoiceId = resolvedInvoiceByPortalId.get(ord.id) || ord.erpInvoiceId || null;
      const latestLinkedErpId = resolvedErpInvoiceId || ord.erpSalesOrderId || ord.erpQuotationId;
      const linkedErp = latestLinkedErpId ? erpById.get(latestLinkedErpId) : null;
      const shipmentTracking =
        trackingByPortalId.get(ord.id) ||
        (resolvedErpInvoiceId ? trackingByOrderId.get(resolvedErpInvoiceId) : null) ||
        (ord.erpSalesOrderId ? trackingByOrderId.get(ord.erpSalesOrderId) : null) ||
        (ord.erpQuotationId ? trackingByOrderId.get(ord.erpQuotationId) : null) ||
        null;
      const statusHistory = buildOrderStatusHistory({
        ...ord,
        source: 'PORTAL',
        shipmentTracking,
        deliveryNotes: (linkedErp?.deliveries || []).map((d) => ({
          deliveryDate: d.deliveryDate,
          status: d.status,
          note: d.note
        }))
      });
      return sanitizeOrderForCustomer(
        { ...ord, erpInvoiceId: resolvedErpInvoiceId, statusHistory, shipmentTracking },
        { source: 'PORTAL' }
      );
    });

    const unlinkedErp = (erpOrders || [])
      .filter((o) => !linkedErpIds.has(o.id) && !convertedParentIds.has(o.id))
      .sort((a, b) => {
        const tDiff = new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
        if (tDiff !== 0) return tDiff;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

    const mappedErpOrders = unlinkedErp.map((o) => {
      const prefix = buildPortalOrderPrefix(customerName, o.createdAt || new Date());
      const nextSeq = (seqByPrefix.get(prefix) || 0) + 1;
      seqByPrefix.set(prefix, nextSeq);
      const customerOrderNo = `${prefix}${String(nextSeq).padStart(4, '0')}`;

      const mappedStatus = mapErpStatusToPortalStatus(o);
      const paymentStatus = normalizeErpPaymentStatus(o.paymentStatus);
      const gstAmount = round2(Number(o.cgst || 0) + Number(o.sgst || 0) + Number(o.igst || 0));
      const combinedPacking = round2(
        Number(o.packingCharges || 0) +
        Number(o.freight || 0) +
        Number(o.loadingCharges || 0) +
        Number(o.insurance || 0) +
        Number(o.otherCharges || 0)
      );
      const isInvoice = String(o.type || '').toLowerCase() === 'invoice';
      const isSalesOrder = String(o.type || '').toLowerCase() === 'sales order';
      const rawRow = {
        id: `erp-${o.id}`,
        source: 'ERP',
        erpSalesOrderId: isSalesOrder ? o.id : null,
        erpInvoiceId: isInvoice ? o.id : null,
        orderNumber: customerOrderNo,
        orderType: 'ORDER',
        status: mappedStatus,
        paymentStatus,
        subtotal: Number(o.totalSubtotal || 0),
        discountAmount: Number(o.discountValue || 0) + Number(o.invoiceDiscount || 0),
        gstAmount,
        cgstAmount: Number(o.cgst || 0),
        sgstAmount: Number(o.sgst || 0),
        igstAmount: Number(o.igst || 0),
        packingCharges: combinedPacking,
        packingGstRate: combinedPacking > 0 ? PACKING_GST_RATE : 0,
        deliveryCharges: 0,
        deliveryGstRate: 0,
        isInterState: Number(o.igst || 0) > 0,
        roundOff: Number(o.roundOff || 0),
        grandTotal: Number(o.grandTotal || 0),
        paidAmount: Number(o.amountPaid || 0),
        deliveryAddress: o.deliveryAddress || '',
        billToAddress: o.billToAddress || o.deliveryAddress || '',
        requestedDeliveryDate: null,
        expectedDeliveryDate: o.deliveryDate || null,
        deliveryMode: o.shippingMethod || null,
        transporterName: o.transporterName || null,
        vehicleNo: o.vehicleNo || null,
        lrNo: o.lrNo || null,
        ewayBillNo: o.ewayBillNo || null,
        allocatedLotNo: null,
        adminQuotationNote: o.quotationNote || '',
        paymentChannel: o.paymentMode || null,
        paymentReference: o.customerRefNo || null,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        orderReceivedAt: (isSalesOrder || isInvoice) ? o.createdAt : null,
        salesOrderRaisedAt: isSalesOrder ? o.createdAt : null,
        invoicedAt: isInvoice ? o.createdAt : null,
        deliveredAt: (isInvoice || String(o.status || '').toLowerCase().includes('delivered'))
          ? (o.deliveryDate || o.updatedAt || o.createdAt)
          : null,
        deliveryNotes: (o.deliveries || []).map((d) => ({
          deliveryDate: d.deliveryDate,
          status: d.status,
          note: d.note
        })),
        items: (o.items || []).map((it) => {
          const qty = Number(it.quantity || 0);
          const unitPrice = Number(it.unitPrice || 0);
          const gstRate = Number(it.gstRate || 0);
          const taxable = Number(it.subtotal || (qty * unitPrice));
          const gstAmt = round2(taxable * (gstRate / 100));
          return {
            id: it.id,
            productId: it.productId,
            productCode: it.product?.code || null,
            productName: it.productName || it.product?.name || 'Item',
            uomName: it.uomName || 'PCS',
            quantity: qty,
            unitPrice,
            gstRate,
            taxableAmount: taxable,
            gstAmount: gstAmt,
            lineTotal: round2(taxable + gstAmt)
          };
        }),
        stockCheckMeta: null,
        shipmentTracking: trackingByOrderId.get(o.id) || null
      };
      rawRow.statusHistory = buildOrderStatusHistory(rawRow);
      return sanitizeOrderForCustomer(rawRow, { source: 'ERP' });
    });

    const combined = [...sanitizedPortal, ...mappedErpOrders].sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    res.json(combined);
  } catch (err) {
    next(err);
  }
}

async function respondToQuotation(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { action, note } = req.body || {};

    if (!['ACCEPT', 'REJECT'].includes(action)) {
      return res.status(400).json({ error: 'Action must be ACCEPT or REJECT.' });
    }

    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId }
    });
    if (!order) {
      return res.status(404).json({ error: 'Portal order not found.' });
    }
    if (order.status !== 'QUOTATION_SENT') {
      return res.status(400).json({ error: `Quotation cannot be ${action.toLowerCase()}ed from status ${order.status}.` });
    }

    const nextStatus = action === 'ACCEPT' ? 'QUOTATION_ACCEPTED' : 'QUOTATION_REJECTED';
    const updated = await prisma.customerPortalOrder.update({
      where: { id: order.id },
      data: {
        status: nextStatus,
        quotationAcceptedAt: action === 'ACCEPT' ? new Date() : null,
        customerNote: note ? `${order.customerNote ? `${order.customerNote}\n` : ''}[Customer ${action}]: ${note}` : order.customerNote
      },
      include: { items: true }
    });

    if (order.erpQuotationId) {
      await prisma.customerOrder.update({
        where: { id: order.erpQuotationId },
        data: {
          status: action === 'ACCEPT' ? 'Confirmed' : 'Cancelled',
          quotationNote: note ? `Customer ${action}: ${note}` : undefined
        }
      }).catch(() => {});
    }

    await emitModuleEvent({
      req,
      action: `QUOTATION_${action}`,
      tableName: 'CustomerPortalOrder',
      recordId: order.id,
      oldValue: { status: order.status },
      newValue: { status: nextStatus, action, note },
      notificationType: 'CUSTOMER_PORTAL_QUOTATION_RESPONDED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: order.id,
      message: `Customer ${action === 'ACCEPT' ? 'accepted' : 'rejected'} quotation for Portal Order ${updated.orderNo || order.id}.`,
      metadata: { orderNo: updated.orderNo, action, status: nextStatus },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function getPaymentConfig(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const bankDetails = await getBankTransferDetails();
    const allowedPaymentModes = normalizeAllowedPaymentModes(req.customerPortal?.allowedPaymentModes);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: cashfreeService.getCashfreeEnv(),
        apiVersion: env.CASHFREE_API_VERSION || '2023-08-01',
        supportedMethods: cashfreeService.CASHFREE_SUPPORTED_METHODS
      },
      allowedPaymentModes,
      bankDetails,
      convenienceFee: 0,
      checkoutMessage: 'Pay by UPI, QR, debit card, credit card or net banking. No extra payment charges.'
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Authenticated per-account SSE stream so admin changes (e.g. allowed payment methods)
 * reflect instantaneously on open customer storefront tabs/devices without page refresh.
 */
function connectPortalStream(req, res) {
  const portalAccountId = req.customerPortal?.portalAccountId;
  const customerId = req.customerPortal?.customerId;
  const allowedPaymentModes = normalizeAllowedPaymentModes(req.customerPortal?.allowedPaymentModes);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  res.write(`event: connected\n`);
  res.write(`data: ${JSON.stringify({
    connected: true,
    portalAccountId,
    customerId,
    allowedPaymentModes,
    timestamp: new Date().toISOString()
  })}\n\n`);
  if (typeof res.flush === 'function') {
    res.flush();
  }

  addPortalClient(portalAccountId, res);
}

async function listMyPortalPayments(req, res, next) {
  try {
    await ensureCashfreePaymentSchema();
    if (!prisma.customerPortalPayment || typeof prisma.customerPortalPayment.findMany !== 'function') {
      return res.json([]);
    }
    const rows = await prisma.customerPortalPayment.findMany({
      where: { customerId: req.customerPortal.customerId },
      orderBy: { createdAt: 'desc' },
      take: 200
    });
    res.json(rows.map(sanitizePaymentForCustomer));
  } catch (err) {
    next(err);
  }
}

async function getPortalOrderPaymentsAdmin(req, res, next) {
  try {
    await ensureCashfreePaymentSchema();
    const { id } = req.params;
    const [payments, events] = await Promise.all([
      prisma.customerPortalPayment?.findMany
        ? prisma.customerPortalPayment.findMany({ where: { portalOrderId: id }, orderBy: { createdAt: 'desc' } })
        : [],
      prisma.customerPortalPaymentEvent?.findMany
        ? prisma.customerPortalPaymentEvent.findMany({ where: { portalOrderId: id }, orderBy: { createdAt: 'desc' } })
        : []
    ]);
    res.json({ payments, events });
  } catch (err) {
    next(err);
  }
}

/**
 * Atomically converts a verified PAID checkout intent into a real CustomerPortalOrder
 * (permanently locked PAID) + CustomerPortalPayment + audit event + PDF receipt.
 * Uses PostgreSQL FOR UPDATE row lock so concurrent /verify and webhook calls NEVER duplicate orders.
 */
async function finalizePaidCheckoutIntentAtomic({
  intentId,
  verifyResult,
  source,
  webhookVerified = false,
  webhookEventId = null,
  actorId = null,
  actorName = null,
  ipAddress = null,
  userAgent = null,
  req = null
}) {
  if (!verifyResult?.cfPaymentId) {
    const err = new Error('Verified Cashfree payment ID (cf_payment_id) is required before placing an order.');
    err.statusCode = 409;
    err.code = 'MISSING_PAYMENT_ID';
    throw err;
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRawUnsafe(
      `SELECT * FROM "customer_portal_checkout_intents" WHERE "id" = $1 FOR UPDATE`,
      intentId
    );
    const intent = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!intent) {
      const err = new Error('Checkout session not found.');
      err.statusCode = 404;
      throw err;
    }

    // Idempotent guard: already converted into an order
    if (intent.portal_order_id) {
      const existingOrder = await tx.customerPortalOrder.findUnique({
        where: { id: intent.portal_order_id },
        include: { items: true, customer: true }
      });
      if (existingOrder) {
        return { order: existingOrder, paymentRecord: null, alreadyPlaced: true };
      }
    }

    const expectedTotal = round2(intent.grand_total || 0);
    const itemsSnapshot = parseJsonField(intent.items_json, []);
    const stockCheckMeta = parseJsonField(intent.stock_check_meta, null);
    const customerRow = tx.customer?.findUnique
      ? await tx.customer.findUnique({
          where: { id: intent.customer_id },
          select: { id: true, name: true, email: true, phone: true, gstin: true, address: true }
        }).catch(() => null)
      : null;

    const methodCode = verifyResult.paymentMethod || 'CASHFREE_ONLINE';
    const channelLabel = verifyResult.paymentGroup || 'ONLINE';
    const paidAtRaw = verifyResult.paymentTime ? new Date(verifyResult.paymentTime) : new Date();
    const validPaidAt = Number.isNaN(paidAtRaw.getTime()) ? new Date() : paidAtRaw;
    const reference = verifyResult.bankReference || verifyResult.cfPaymentId || intent.cashfree_order_id;
    const orderNumber = await generatePortalOrderNumber(tx, customerRow?.name || 'Customer');

    const createdOrder = await tx.customerPortalOrder.create({
      data: {
        orderNumber,
        customerId: intent.customer_id,
        portalAccountId: intent.portal_account_id,
        status: 'ORDER_PLACED',
        orderType: 'ORDER',
        subtotal: round2(intent.subtotal || 0),
        discountAmount: round2(intent.discount_amount || 0),
        gstAmount: round2(intent.gst_amount || 0),
        cgstAmount: round2(intent.cgst_amount || 0),
        sgstAmount: round2(intent.sgst_amount || 0),
        igstAmount: round2(intent.igst_amount || 0),
        packingCharges: round2(intent.packing_charges || 0),
        packingGstRate: Number(intent.packing_gst_rate || PACKING_GST_RATE),
        deliveryCharges: 0,
        deliveryGstRate: 0,
        roundOff: round2(intent.round_off || 0),
        grandTotal: expectedTotal,
        paymentStatus: 'PAID',
        paymentLocked: true,
        paymentModeSelection: 'CASHFREE_ONLINE',
        paymentMethod: methodCode,
        paymentChannel: channelLabel,
        cashfreeOrderId: intent.cashfree_order_id,
        cashfreePaymentSessionId: intent.payment_session_id || null,
        cashfreePaymentId: verifyResult.cfPaymentId,
        paymentReference: reference,
        paidAt: validPaidAt,
        paidAmount: expectedTotal,
        deliveryAddress: intent.delivery_address || '',
        billToAddress: intent.bill_to_address || intent.delivery_address || '',
        requestedDeliveryDate: intent.requested_delivery_date || null,
        expectedDeliveryDate: intent.requested_delivery_date || null,
        deliveryMode: intent.delivery_mode || null,
        stockCheckMeta,
        customerNote: intent.customer_note || '',
        paymentMeta: {
          checkoutIntentId: intent.id,
          verifiedAt: new Date().toISOString(),
          verifiedBy: source,
          webhookVerified: Boolean(webhookVerified),
          webhookEventId: webhookEventId || null,
          channel: channelLabel,
          methodSummary: verifyResult.methodSummary || null,
          bankReference: verifyResult.bankReference || null,
          cfPaymentId: verifyResult.cfPaymentId,
          gatewayEnv: verifyResult.env || cashfreeService.getCashfreeEnv(),
          convenienceFee: 0,
          amountMatchedExact: true
        },
        items: {
          create: itemsSnapshot.map((it) => ({
            productId: it.productId,
            productCode: it.productCode,
            productName: it.productName,
            sku: it.sku || null,
            hsnCode: it.hsnCode || null,
            uomName: it.uomName || 'PCS',
            imageUrl: it.imageUrl || null,
            quantity: Number(it.quantity || 0),
            unitPrice: Number(it.unitPrice || 0),
            discountPercent: Number(it.discountPercent || 0),
            gstRate: Number(it.gstRate || 0),
            taxableAmount: Number(it.taxableAmount || 0),
            gstAmount: Number(it.gstAmount || 0),
            lineTotal: Number(it.lineTotal || 0)
          }))
        }
      },
      include: { items: true, customer: true }
    });

    let paymentRecord = null;
    if (tx.customerPortalPayment && typeof tx.customerPortalPayment.create === 'function') {
      paymentRecord = await tx.customerPortalPayment.create({
        data: {
          id: crypto.randomUUID(),
          portalOrderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
          customerId: createdOrder.customerId,
          gateway: 'CASHFREE',
          gatewayEnv: verifyResult.env || cashfreeService.getCashfreeEnv(),
          cashfreeOrderId: intent.cashfree_order_id,
          cfOrderId: verifyResult.cfOrderId || intent.cf_order_id || null,
          paymentSessionId: intent.payment_session_id || null,
          cfPaymentId: verifyResult.cfPaymentId,
          bankReference: verifyResult.bankReference || null,
          paymentGroup: channelLabel,
          paymentMethod: methodCode,
          methodSummary: verifyResult.methodSummary || null,
          currency: 'INR',
          expectedAmount: expectedTotal,
          paidAmount: expectedTotal,
          convenienceFee: 0,
          gatewayFee: verifyResult.gatewayFee !== null && verifyResult.gatewayFee !== undefined ? verifyResult.gatewayFee : null,
          gatewayTax: verifyResult.gatewayTax !== null && verifyResult.gatewayTax !== undefined ? verifyResult.gatewayTax : null,
          netSettlementAmount: verifyResult.netSettlementAmount !== null && verifyResult.netSettlementAmount !== undefined ? verifyResult.netSettlementAmount : null,
          status: 'PAID',
          webhookVerified: Boolean(webhookVerified),
          webhookEventId: webhookEventId || null,
          customerName: customerRow?.name || null,
          customerEmail: customerRow?.email || null,
          customerPhone: customerRow?.phone || null,
          verifiedBy: source,
          verifiedByName: actorName || source,
          verifiedAt: new Date(),
          paidAt: validPaidAt,
          ipAddress: ipAddress || intent.ip_address || null,
          userAgent: userAgent || intent.user_agent || null,
          rawGatewayPayload: verifyResult.raw || null
        }
      });
    }

    await recordPaymentEvent(tx, {
      portalOrderId: createdOrder.id,
      paymentId: paymentRecord?.id || null,
      orderNumber: createdOrder.orderNumber,
      eventType: 'ONLINE_PAYMENT_PAID_ORDER_CREATED',
      source,
      previousStatus: 'CHECKOUT_INITIATED',
      nextStatus: 'PAID',
      amount: expectedTotal,
      actorId: actorId || intent.portal_account_id,
      actorName: actorName || customerRow?.name || 'Customer',
      ipAddress: ipAddress || intent.ip_address || null,
      userAgent: userAgent || intent.user_agent || null,
      reference: verifyResult.cfPaymentId,
      message: `Cashfree payment ${verifyResult.cfPaymentId} verified & synchronized; Order ${createdOrder.orderNumber} placed and LOCKED PAID (₹${expectedTotal.toFixed(2)}).`,
      metadata: {
        checkoutIntentId: intent.id,
        cashfreeOrderId: intent.cashfree_order_id,
        cfPaymentId: verifyResult.cfPaymentId,
        bankReference: verifyResult.bankReference || null,
        methodSummary: verifyResult.methodSummary || null,
        webhookVerified: Boolean(webhookVerified)
      }
    });

    await tx.$executeRawUnsafe(
      `UPDATE "customer_portal_checkout_intents"
       SET "status" = 'PAID',
           "cf_order_id" = COALESCE($2, "cf_order_id"),
           "cf_payment_id" = $3,
           "bank_reference" = $4,
           "payment_group" = $5,
           "payment_method" = $6,
           "method_summary" = $7,
           "portal_order_id" = $8,
           "order_number" = $9,
           "webhook_verified" = ($10 OR "webhook_verified"),
           "webhook_event_id" = COALESCE($11, "webhook_event_id"),
           "gateway_fee" = $12,
           "gateway_tax" = $13,
           "net_settlement_amount" = $14,
           "paid_at" = $15,
           "raw_gateway_payload" = COALESCE($16::jsonb, "raw_gateway_payload"),
           "failure_code" = NULL,
           "failure_reason" = NULL,
           "updated_at" = NOW()
       WHERE "id" = $1`,
      intent.id,
      verifyResult.cfOrderId || null,
      verifyResult.cfPaymentId,
      verifyResult.bankReference || null,
      channelLabel,
      methodCode,
      verifyResult.methodSummary || null,
      createdOrder.id,
      createdOrder.orderNumber,
      Boolean(webhookVerified),
      webhookEventId || null,
      verifyResult.gatewayFee !== null && verifyResult.gatewayFee !== undefined ? verifyResult.gatewayFee : null,
      verifyResult.gatewayTax !== null && verifyResult.gatewayTax !== undefined ? verifyResult.gatewayTax : null,
      verifyResult.netSettlementAmount !== null && verifyResult.netSettlementAmount !== undefined ? verifyResult.netSettlementAmount : null,
      validPaidAt,
      verifyResult.raw ? JSON.stringify(verifyResult.raw) : null
    );

    return { order: createdOrder, paymentRecord, alreadyPlaced: false };
  });

  if (!txResult.alreadyPlaced) {
    const created = txResult.order;
    await emitModuleEvent({
      req,
      action: 'CREATE',
      tableName: 'CustomerPortalOrder',
      recordId: created.id,
      newValue: {
        orderNumber: created.orderNumber,
        orderType: created.orderType,
        customerName: created.customer?.name,
        grandTotal: created.grandTotal,
        status: created.status,
        paymentStatus: 'PAID',
        paymentLocked: true,
        cfPaymentId: verifyResult.cfPaymentId
      },
      notificationType: 'CUSTOMER_PORTAL_ORDER_CREATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: created.id,
      message: `New PAID Online Store Order ${created.orderNumber} placed by ${created.customer?.name || 'Customer'} (₹${Number(created.grandTotal || 0).toFixed(2)}, Payment ID: ${verifyResult.cfPaymentId}).`,
      metadata: {
        orderNumber: created.orderNumber,
        orderNo: created.orderNumber,
        orderType: created.orderType,
        customerId: created.customerId,
        grandTotal: created.grandTotal,
        paymentStatus: 'PAID',
        cfPaymentId: verifyResult.cfPaymentId
      }
    }).catch(() => {});

    const fullOrderForPdf = await generateAndAttachPaymentInvoice(created, txResult.paymentRecord, []);
    return { order: fullOrderForPdf || created, alreadyPlaced: false };
  }

  return { order: txResult.order, alreadyPlaced: true };
}

/**
 * Initiates a Cashfree online checkout session WITHOUT placing a CustomerPortalOrder yet.
 * An order row is created ONLY after Cashfree verifies PAID + cf_payment_id + exact amount match.
 */
async function initiateOnlineCheckout(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const {
      items = [],
      customerNote = '',
      isInterState = false,
      requestedDeliveryDate = null,
      deliveryMode = null,
      preferredChannel = 'UPI'
    } = req.body || {};

    const allowedModes = normalizeAllowedPaymentModes(req.customerPortal?.allowedPaymentModes);
    if (!allowedModes.includes('CASHFREE_ONLINE')) {
      return res.status(403).json({
        error: 'Online payment is not enabled for your account. Please use your enabled payment method or contact admin.',
        code: 'PAYMENT_MODE_NOT_ALLOWED',
        allowedPaymentModes: allowedModes
      });
    }

    if (!cashfreeService.isCashfreeConfigured()) {
      return res.status(503).json({
        error: 'Cashfree online payment is not configured yet. Please add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in backend .env, or choose Cash on Delivery / Bank Transfer.',
        code: 'CASHFREE_NOT_CONFIGURED'
      });
    }

    const ALLOWED_CHANNELS = new Set(['UPI', 'QR', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING', 'APP', 'ONLINE']);
    const rawChannel = String(preferredChannel || 'UPI').trim().toUpperCase();
    const safePreferredChannel = ALLOWED_CHANNELS.has(rawChannel) ? rawChannel : 'ONLINE';
    const safeCustomerNote = String(customerNote || '').slice(0, 1000);

    const prep = await preparePortalOrderDraft({
      items,
      isInterState,
      requestedDeliveryDate,
      deliveryMode,
      customerNote: safeCustomerNote,
      customerPortal: req.customerPortal
    });
    if (!prep.ok) {
      return res.status(prep.statusCode).json(prep.payload);
    }

    const {
      authoritativeAddress,
      cleanDeliveryMode,
      parsedReqDeliveryDate,
      financials,
      stockCheckMeta
    } = prep.draft;
    const expectedTotal = round2(financials.grandTotal || 0);
    if (!(expectedTotal > 0)) {
      return res.status(400).json({ error: 'Payable amount must be greater than zero.' });
    }

    const intentId = crypto.randomUUID();
    const prefix = getCustomerCodePrefix(req.customerPortal.customer?.name);
    const shortTs = Date.now().toString(36).toUpperCase();
    const randHex = crypto.randomBytes(3).toString('hex').toUpperCase();
    const cfOrderId = `CFCHK_${prefix}_${shortTs}_${randHex}`.slice(0, 45);
    const frontendOrigin = resolveSafeFrontendOrigin(req);
    const returnUrl = `${frontendOrigin}/customer-portal/add-order?cf_checkout_id=${encodeURIComponent(intentId)}&cf_order_id={order_id}`;
    const notifyUrl = `${env.PUBLIC_API_URL}/api/customer-portal/payments/cashfree/webhook`;

    const session = await cashfreeService.createCashfreeOrder({
      orderId: cfOrderId,
      amount: expectedTotal,
      customerId: req.customerPortal.customerId,
      customerName: req.customerPortal.customer?.name,
      customerEmail: req.customerPortal.customer?.email,
      customerPhone: req.customerPortal.customer?.phone,
      returnUrl,
      notifyUrl,
      orderNote: `HORECA Online Checkout ${prefix} (order created after payment)`
    });

    const { ipAddress, userAgent } = getClientMeta(req);
    await prisma.$executeRawUnsafe(
      `INSERT INTO "customer_portal_checkout_intents" (
        "id", "customer_id", "portal_account_id", "cashfree_order_id", "cf_order_id",
        "payment_session_id", "gateway_env", "preferred_channel", "currency",
        "subtotal", "discount_amount", "gst_amount", "cgst_amount", "sgst_amount", "igst_amount",
        "packing_charges", "packing_gst_rate", "round_off", "grand_total", "is_inter_state",
        "delivery_address", "bill_to_address", "requested_delivery_date", "delivery_mode",
        "customer_note", "items_json", "stock_check_meta", "status",
        "ip_address", "user_agent", "raw_gateway_payload", "created_at", "updated_at"
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, 'INR',
        $9, $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19,
        $20, $21, $22, $23,
        $24, $25::jsonb, $26::jsonb, 'INITIATED',
        $27, $28, $29::jsonb, NOW(), NOW()
      )`,
      intentId,
      req.customerPortal.customerId,
      req.customerPortal.portalAccountId,
      session.cashfreeOrderId,
      session.cfOrderId || null,
      session.paymentSessionId,
      session.env,
      safePreferredChannel,
      financials.subtotal,
      financials.discountAmount,
      financials.gstAmount,
      financials.cgstAmount,
      financials.sgstAmount,
      financials.igstAmount,
      financials.packingCharges,
      financials.packingGstRate,
      financials.roundOff,
      expectedTotal,
      Boolean(isInterState),
      authoritativeAddress,
      authoritativeAddress,
      parsedReqDeliveryDate,
      cleanDeliveryMode,
      safeCustomerNote,
      JSON.stringify(financials.items),
      stockCheckMeta ? JSON.stringify(stockCheckMeta) : null,
      ipAddress,
      userAgent,
      session.raw ? JSON.stringify(session.raw) : null
    );

    await recordPaymentEvent(prisma, {
      portalOrderId: null,
      orderNumber: session.cashfreeOrderId,
      eventType: 'ONLINE_CHECKOUT_INITIATED',
      source: 'CUSTOMER',
      previousStatus: null,
      nextStatus: 'INITIATED',
      amount: expectedTotal,
      actorId: req.customerPortal.portalAccountId,
      actorName: req.customerPortal.customer?.name || 'Customer',
      ipAddress,
      userAgent,
      reference: session.cashfreeOrderId,
      message: `Pre-order Cashfree ${session.env} checkout initiated for ₹${expectedTotal.toFixed(2)}. No order placed until payment is verified PAID.`,
      metadata: { checkoutIntentId: intentId, cfOrderId: session.cfOrderId, itemCount: financials.items.length }
    });

    return res.json({
      intentId,
      payableAmount: expectedTotal,
      convenienceFee: 0,
      breakdown: buildBillingBreakdown({
        subtotal: financials.subtotal,
        packingCharges: financials.packingCharges,
        packingGstRate: financials.packingGstRate,
        deliveryCharges: 0,
        deliveryGstRate: 0,
        gstAmount: financials.gstAmount,
        roundOff: financials.roundOff,
        grandTotal: expectedTotal
      }, financials.items),
      ...session
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    next(err);
  }
}

/**
 * Verifies a pre-order Cashfree checkout intent directly against Cashfree PG APIs.
 * Creates the CustomerPortalOrder ONLY when order_status === 'PAID', cf_payment_id exists,
 * AND exact paise amount matches the server-locked grand_total.
 * Otherwise keeps zero order rows and returns CANCELLED / USER_DROPPED / FAILED / PENDING.
 */
async function verifyOnlineCheckout(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const {
      intentId,
      cashfreeOrderId: requestedCfOrderId,
      clientCancelled = false,
      clientError = null
    } = req.body || {};

    if (!intentId) {
      return res.status(400).json({ error: 'Checkout intentId is required.' });
    }

    const rows = await prisma.$queryRawUnsafe(
      `SELECT * FROM "customer_portal_checkout_intents" WHERE "id" = $1 AND "customer_id" = $2 LIMIT 1`,
      String(intentId),
      req.customerPortal.customerId
    );
    const intent = Array.isArray(rows) ? rows[0] : null;
    if (!intent) {
      return res.status(404).json({ error: 'Online checkout session not found.' });
    }

    // Already placed & synchronized cleanly (idempotent)
    if (intent.portal_order_id) {
      const existingOrder = await prisma.customerPortalOrder.findUnique({
        where: { id: intent.portal_order_id },
        include: { items: true, customer: true }
      });
      if (existingOrder) {
        return res.json({
          success: true,
          alreadyPlaced: true,
          orderPlaced: true,
          status: 'PAID',
          cfPaymentId: intent.cf_payment_id || existingOrder.cashfreePaymentId || null,
          bankReference: intent.bank_reference || existingOrder.paymentReference || null,
          methodSummary: intent.method_summary || existingOrder.paymentMethod || 'Cashfree Online',
          order: sanitizeOrderForCustomer(existingOrder, { source: 'PORTAL' })
        });
      }
    }

    if (requestedCfOrderId && String(requestedCfOrderId) !== String(intent.cashfree_order_id)) {
      return res.status(403).json({ error: 'Payment session does not match this checkout intent.' });
    }

    if (!cashfreeService.isCashfreeConfigured()) {
      return res.status(503).json({
        error: 'Cashfree online payment is not configured yet.',
        code: 'CASHFREE_NOT_CONFIGURED'
      });
    }

    const expectedTotal = round2(intent.grand_total || 0);
    const result = await cashfreeService.verifyCashfreeOrder(intent.cashfree_order_id, expectedTotal);
    const { ipAddress, userAgent } = getClientMeta(req);

    if (result.amountMismatch) {
      await prisma.$executeRawUnsafe(
        `UPDATE "customer_portal_checkout_intents"
         SET "status" = 'AMOUNT_MISMATCH',
             "cf_payment_id" = COALESCE($2, "cf_payment_id"),
             "failure_code" = 'AMOUNT_MISMATCH',
             "failure_reason" = $3,
             "raw_gateway_payload" = COALESCE($4::jsonb, "raw_gateway_payload"),
             "updated_at" = NOW()
         WHERE "id" = $1`,
        intent.id,
        result.cfPaymentId || null,
        `Paid ₹${result.paymentAmount} != Expected ₹${expectedTotal}`,
        result.raw ? JSON.stringify(result.raw) : null
      );
      await recordPaymentEvent(prisma, {
        portalOrderId: null,
        orderNumber: intent.cashfree_order_id,
        eventType: 'AMOUNT_MISMATCH_BLOCKED',
        source: 'SYSTEM',
        previousStatus: intent.status,
        nextStatus: 'AMOUNT_MISMATCH',
        amount: result.paymentAmount,
        actorId: req.customerPortal.portalAccountId,
        actorName: req.customerPortal.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        reference: result.cfPaymentId || intent.cashfree_order_id,
        message: `Blocked creating order: Cashfree returned ₹${result.paymentAmount} but server expected ₹${expectedTotal}.`
      });
      return res.status(409).json({
        success: false,
        orderPlaced: false,
        code: 'AMOUNT_MISMATCH',
        status: 'AMOUNT_MISMATCH',
        error: `Payment amount mismatch (received ₹${result.paymentAmount.toFixed(2)}, expected ₹${expectedTotal.toFixed(2)}). No order was placed.`
      });
    }

    // Strict check: BOTH Cashfree order PAID AND a real cfPaymentId must be present before placing order
    if (result.paid && result.cfPaymentId) {
      const { order: paidOrder, alreadyPlaced } = await finalizePaidCheckoutIntentAtomic({
        intentId: intent.id,
        verifyResult: result,
        source: 'CASHFREE_API_VERIFY',
        actorId: req.customerPortal.portalAccountId,
        actorName: req.customerPortal.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        req
      });
      return res.json({
        success: true,
        alreadyPlaced,
        orderPlaced: true,
        status: 'PAID',
        cfPaymentId: result.cfPaymentId,
        bankReference: result.bankReference,
        methodSummary: result.methodSummary,
        order: sanitizeOrderForCustomer(paidOrder, { source: 'PORTAL' })
      });
    }

    // Rare lag or transient /payments fetch failure where order_status is PAID before cf_payment_id is verified
    if (result.pendingPaymentId || (result.paid && !result.cfPaymentId)) {
      await recordPaymentEvent(prisma, {
        portalOrderId: null,
        orderNumber: intent.cashfree_order_id,
        eventType: 'ONLINE_CHECKOUT_SYNC_PENDING',
        source: 'SYSTEM',
        previousStatus: intent.status,
        nextStatus: 'PENDING',
        amount: expectedTotal,
        actorId: req.customerPortal.portalAccountId,
        actorName: req.customerPortal.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        reference: intent.cashfree_order_id,
        message: 'Cashfree order shows PAID but cf_payment_id is not yet synced. Holding order creation until payment ID is verified.'
      });
      return res.json({
        success: false,
        orderPlaced: false,
        status: 'PENDING',
        orderStatus: result.orderStatus,
        failureReason: 'Payment confirmation is still synchronizing with Cashfree. Click Re-Check Payment Status shortly — no duplicate order will be created.'
      });
    }

    const mappedStatus = ['FAILED', 'CANCELLED', 'USER_DROPPED'].includes(result.latestPaymentStatus)
      ? result.latestPaymentStatus
      : (['EXPIRED', 'TERMINATED'].includes(result.orderStatus)
          ? 'CANCELLED'
          : (clientCancelled ? 'CANCELLED' : 'PENDING'));

    const failReason = result.failureReason || (clientCancelled ? (clientError || 'Payment was cancelled before completion.') : null);
    await prisma.$executeRawUnsafe(
      `UPDATE "customer_portal_checkout_intents"
       SET "status" = $2,
           "failure_code" = COALESCE($3, "failure_code"),
           "failure_reason" = COALESCE($4, "failure_reason"),
           "raw_gateway_payload" = COALESCE($5::jsonb, "raw_gateway_payload"),
           "updated_at" = NOW()
       WHERE "id" = $1 AND "portal_order_id" IS NULL`,
      intent.id,
      mappedStatus,
      result.failureCode || (clientCancelled ? 'CLIENT_CANCELLED' : null),
      failReason,
      result.raw ? JSON.stringify(result.raw) : null
    );

    const logType = mappedStatus === 'CANCELLED'
      ? 'ONLINE_CHECKOUT_CANCELLED'
      : (mappedStatus === 'USER_DROPPED'
          ? 'ONLINE_CHECKOUT_DROPPED'
          : (mappedStatus === 'FAILED' ? 'ONLINE_CHECKOUT_FAILED' : 'ONLINE_CHECKOUT_PENDING'));

    await recordPaymentEvent(prisma, {
      portalOrderId: null,
      orderNumber: intent.cashfree_order_id,
      eventType: logType,
      source: 'CUSTOMER',
      previousStatus: intent.status,
      nextStatus: mappedStatus,
      amount: expectedTotal,
      actorId: req.customerPortal.portalAccountId,
      actorName: req.customerPortal.customer?.name || 'Customer',
      ipAddress,
      userAgent,
      reference: intent.cashfree_order_id,
      message: `No order placed (${mappedStatus}): Cashfree status ${result.orderStatus}${failReason ? ` — ${failReason}` : ''}. Cart preserved.`
    });

    return res.json({
      success: false,
      orderPlaced: false,
      status: mappedStatus,
      orderStatus: result.orderStatus,
      failureReason: failReason
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    next(err);
  }
}

async function initiatePortalPayment(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const { id } = req.params;
    const { preferredChannel = 'UPI' } = req.body || {};

    const allowedModes = normalizeAllowedPaymentModes(req.customerPortal?.allowedPaymentModes);
    if (!allowedModes.includes('CASHFREE_ONLINE')) {
      return res.status(403).json({
        error: 'Online payment is not enabled for your account. Please use your enabled payment method or contact admin.',
        code: 'PAYMENT_MODE_NOT_ALLOWED',
        allowedPaymentModes: allowedModes
      });
    }

    if (!cashfreeService.isCashfreeConfigured()) {
      return res.status(503).json({
        error: 'Cashfree online payment is not configured yet. Please add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in backend .env, or choose Cash on Delivery / Bank Transfer.',
        code: 'CASHFREE_NOT_CONFIGURED'
      });
    }

    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId },
      include: { customer: true }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    if (['CANCELLED', 'QUOTATION_REJECTED'].includes(order.status)) {
      return res.status(400).json({ error: 'Cancelled or declined orders cannot be paid.' });
    }

    const total = round2(order.grandTotal || 0);
    const alreadyPaid = round2(order.paidAmount || 0);
    const balanceDue = round2(Math.max(0, total - alreadyPaid));
    if (balanceDue <= 0 || isPaidPaymentStatus(order.paymentStatus) || order.paymentLocked) {
      return res.status(409).json({
        error: 'This order is already PAID and locked.',
        code: 'PAYMENT_LOCKED_PAID'
      });
    }

    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const cfOrderId = `CF_${String(order.orderNumber).replace(/[^a-zA-Z0-9_-]/g, '')}_${suffix}`.slice(0, 45);
    const frontendOrigin = String(env.FRONTEND_URL || req.headers.origin || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '');
    const returnUrl = `${frontendOrigin}/customer-portal/payments?cf_order_id={order_id}&portal_order_id=${encodeURIComponent(order.id)}`;
    const notifyUrl = `${env.PUBLIC_API_URL}/api/customer-portal/payments/cashfree/webhook`;

    const session = await cashfreeService.createCashfreeOrder({
      orderId: cfOrderId,
      amount: balanceDue,
      customerId: order.customerId,
      customerName: order.customer?.name,
      customerEmail: order.customer?.email,
      customerPhone: order.customer?.phone,
      returnUrl,
      notifyUrl,
      orderNote: `HORECA Order ${order.orderNumber} (no extra payment charges)`
    });

    const { ipAddress, userAgent } = getClientMeta(req);
    await prisma.$transaction(async (tx) => {
      await tx.customerPortalOrder.update({
        where: { id: order.id },
        data: {
          paymentStatus: 'PENDING',
          paymentModeSelection: 'CASHFREE_ONLINE',
          paymentChannel: String(preferredChannel || 'ONLINE').toUpperCase(),
          cashfreeOrderId: session.cashfreeOrderId,
          cashfreePaymentSessionId: session.paymentSessionId,
          paymentMeta: {
            ...(typeof order.paymentMeta === 'object' && order.paymentMeta ? order.paymentMeta : {}),
            initiatedAt: new Date().toISOString(),
            preferredChannel,
            mode: session.mode,
            env: session.env,
            payableAmount: balanceDue,
            convenienceFee: 0
          }
        }
      });

      let paymentId = null;
      if (tx.customerPortalPayment && typeof tx.customerPortalPayment.create === 'function') {
        const paymentRow = await tx.customerPortalPayment.create({
          data: {
            id: crypto.randomUUID(),
            portalOrderId: order.id,
            orderNumber: order.orderNumber,
            customerId: order.customerId,
            erpSalesOrderId: order.erpSalesOrderId || null,
            erpInvoiceId: order.erpInvoiceId || null,
            gateway: 'CASHFREE',
            gatewayEnv: session.env,
            cashfreeOrderId: session.cashfreeOrderId,
            cfOrderId: session.cfOrderId || null,
            paymentSessionId: session.paymentSessionId,
            currency: 'INR',
            expectedAmount: balanceDue,
            paidAmount: 0,
            convenienceFee: 0,
            status: 'PENDING',
            customerName: order.customer?.name || null,
            customerEmail: order.customer?.email || null,
            customerPhone: order.customer?.phone || null,
            ipAddress,
            userAgent,
            rawGatewayPayload: session.raw || null
          }
        }).catch(() => null);
        paymentId = paymentRow?.id || null;
      }

      await recordPaymentEvent(tx, {
        portalOrderId: order.id,
        paymentId,
        orderNumber: order.orderNumber,
        eventType: 'CASHFREE_SESSION_CREATED',
        source: 'CUSTOMER',
        previousStatus: order.paymentStatus,
        nextStatus: 'PENDING',
        amount: balanceDue,
        actorId: req.customerPortal.portalAccountId,
        actorName: order.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        reference: session.cashfreeOrderId,
        message: `Cashfree ${session.env} session created for ₹${balanceDue.toFixed(2)} (no convenience fee).`,
        metadata: { cfOrderId: session.cfOrderId, env: session.env }
      });
    });

    res.json({
      portalOrderId: order.id,
      orderNumber: order.orderNumber,
      payableAmount: balanceDue,
      convenienceFee: 0,
      ...session
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    next(err);
  }
}

async function verifyPortalPayment(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const { id } = req.params;
    const { cashfreeOrderId: requestedCfOrderId } = req.body || {};

    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId },
      include: { customer: true }
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    if (isPaidPaymentStatus(order.paymentStatus) || order.paymentLocked) {
      return res.json({ success: true, alreadyPaid: true, order: sanitizeOrderForCustomer(order, { source: 'PORTAL' }) });
    }

    if (!cashfreeService.isCashfreeConfigured()) {
      return res.status(503).json({
        error: 'Cashfree online payment is not configured yet.',
        code: 'CASHFREE_NOT_CONFIGURED'
      });
    }

    const cfOrderIdToCheck = requestedCfOrderId || order.cashfreeOrderId;
    if (!cfOrderIdToCheck) {
      return res.status(400).json({ error: 'No Cashfree payment session found for this order.' });
    }

    // Security: ensure requestedCfOrderId belongs to THIS order
    let paymentRecord = null;
    if (prisma.customerPortalPayment && typeof prisma.customerPortalPayment.findFirst === 'function') {
      paymentRecord = await prisma.customerPortalPayment.findFirst({
        where: { portalOrderId: order.id, cashfreeOrderId: cfOrderIdToCheck }
      });
    }
    if (!paymentRecord && cfOrderIdToCheck !== order.cashfreeOrderId) {
      return res.status(403).json({ error: 'Payment session does not match this order.' });
    }

    const expectedTotal = round2(order.grandTotal || 0);
    const result = await cashfreeService.verifyCashfreeOrder(cfOrderIdToCheck, expectedTotal);
    const { ipAddress, userAgent } = getClientMeta(req);

    if (result.amountMismatch) {
      if (paymentRecord && prisma.customerPortalPayment?.update) {
        await prisma.customerPortalPayment.update({
          where: { id: paymentRecord.id },
          data: {
            status: 'AMOUNT_MISMATCH',
            cfPaymentId: result.cfPaymentId || undefined,
            failureReason: `Paid ₹${result.paymentAmount} != Expected ₹${expectedTotal}`,
            rawGatewayPayload: result.raw || undefined
          }
        }).catch(() => {});
      }
      await recordPaymentEvent(prisma, {
        portalOrderId: order.id,
        paymentId: paymentRecord?.id || null,
        orderNumber: order.orderNumber,
        eventType: 'AMOUNT_MISMATCH_BLOCKED',
        source: 'SYSTEM',
        previousStatus: order.paymentStatus,
        nextStatus: 'AMOUNT_MISMATCH',
        amount: result.paymentAmount,
        actorId: req.customerPortal.portalAccountId,
        actorName: order.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        reference: result.cfPaymentId || cfOrderIdToCheck,
        message: `Blocked marking PAID: Cashfree returned ₹${result.paymentAmount} but server expected ₹${expectedTotal}.`
      });
      return res.status(409).json({
        success: false,
        code: 'AMOUNT_MISMATCH',
        error: `Payment amount mismatch (received ₹${result.paymentAmount.toFixed(2)}, expected ₹${expectedTotal.toFixed(2)}). Contact accounts team.`
      });
    }

    if (result.paid && result.cfPaymentId) {
      const { order: paidOrder } = await markPortalOrderPaidAtomic({
        order,
        paymentRecord,
        verifyResult: result,
        source: 'CASHFREE_API_VERIFY',
        actorId: req.customerPortal.portalAccountId,
        actorName: order.customer?.name || 'Customer',
        ipAddress,
        userAgent,
        req
      });
      return res.json({
        success: true,
        order: sanitizeOrderForCustomer(paidOrder, { source: 'PORTAL' }),
        cfPaymentId: result.cfPaymentId,
        bankReference: result.bankReference,
        methodSummary: result.methodSummary
      });
    }

    if (result.pendingPaymentId || (result.paid && !result.cfPaymentId)) {
      return res.json({
        success: false,
        status: 'PENDING',
        orderStatus: result.orderStatus,
        failureReason: 'Payment confirmation is still synchronizing with Cashfree. Please click Re-Check Payment Status shortly.',
        order: sanitizeOrderForCustomer(order, { source: 'PORTAL' })
      });
    }

    const mappedFailStatus = ['FAILED', 'CANCELLED', 'USER_DROPPED'].includes(result.latestPaymentStatus)
      ? result.latestPaymentStatus
      : 'PENDING';

    if (paymentRecord && prisma.customerPortalPayment?.update) {
      await prisma.customerPortalPayment.update({
        where: { id: paymentRecord.id },
        data: {
          status: mappedFailStatus,
          failureCode: result.failureCode || null,
          failureReason: result.failureReason || null,
          rawGatewayPayload: result.raw || undefined
        }
      }).catch(() => {});
    }

    await recordPaymentEvent(prisma, {
      portalOrderId: order.id,
      paymentId: paymentRecord?.id || null,
      orderNumber: order.orderNumber,
      eventType: mappedFailStatus === 'PENDING' ? 'CASHFREE_VERIFY_PENDING' : 'CASHFREE_VERIFY_FAILED',
      source: 'CUSTOMER',
      previousStatus: order.paymentStatus,
      nextStatus: mappedFailStatus,
      amount: expectedTotal,
      actorId: req.customerPortal.portalAccountId,
      actorName: order.customer?.name || 'Customer',
      ipAddress,
      userAgent,
      reference: cfOrderIdToCheck,
      message: `Cashfree order status is ${result.orderStatus}${result.failureReason ? ` (${result.failureReason})` : ''}.`
    });

    res.json({
      success: false,
      status: mappedFailStatus,
      orderStatus: result.orderStatus,
      failureReason: result.failureReason || null,
      order: sanitizeOrderForCustomer(order, { source: 'PORTAL' })
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message, code: err.code });
    }
    next(err);
  }
}

/**
 * Public Cashfree Webhook endpoint.
 * Verifies HMAC-SHA256 signature over (x-webhook-timestamp + rawBody), verifies exact amount,
 * and marks orders PAID atomically & idempotently.
 */
async function handleCashfreeWebhook(req, res) {
  await ensureCustomerPortalSchema().catch(() => {});
  await ensureCashfreePaymentSchema().catch(() => {});

  const signature = req.headers['x-webhook-signature'];
  const timestamp = req.headers['x-webhook-timestamp'];
  if (typeof req.rawBody !== 'string' || !req.rawBody) {
    return res.status(401).json({ error: 'Invalid webhook signature', reason: 'MISSING_RAW_BODY' });
  }
  const rawBody = req.rawBody;
  const { ipAddress, userAgent } = getClientMeta(req);

  const sigCheck = cashfreeService.verifyWebhookSignature({ rawBody, signature, timestamp });
  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  const eventType = String(payload.type || 'UNKNOWN').toUpperCase();
  const cfOrderData = payload.data?.order || {};
  const cfPayData = payload.data?.payment || {};
  const cfOrderId = cfOrderData.order_id || null;
  const webhookEventId = req.headers['x-idempotency-key'] || `${eventType}_${cfOrderId}_${cfPayData.cf_payment_id || timestamp || ''}`;

  let paymentRecord = null;
  let order = null;
  let checkoutIntent = null;
  if (cfOrderId && prisma.customerPortalPayment?.findUnique) {
    paymentRecord = await prisma.customerPortalPayment.findUnique({ where: { cashfreeOrderId: cfOrderId } }).catch(() => null);
  }
  if (paymentRecord?.portalOrderId) {
    order = await prisma.customerPortalOrder.findUnique({ where: { id: paymentRecord.portalOrderId } }).catch(() => null);
  } else if (cfOrderId) {
    order = await prisma.customerPortalOrder.findFirst({ where: { cashfreeOrderId: cfOrderId } }).catch(() => null);
  }
  if (!order && cfOrderId && typeof prisma.$queryRawUnsafe === 'function') {
    const intentRows = await prisma.$queryRawUnsafe(
      `SELECT * FROM "customer_portal_checkout_intents" WHERE "cashfree_order_id" = $1 LIMIT 1`,
      cfOrderId
    ).catch(() => []);
    checkoutIntent = Array.isArray(intentRows) && intentRows[0] ? intentRows[0] : null;
  }

  if (!sigCheck.valid) {
    await recordPaymentEvent(prisma, {
      portalOrderId: order?.id || null,
      paymentId: paymentRecord?.id || null,
      orderNumber: order?.orderNumber || checkoutIntent?.cashfree_order_id || cfOrderId,
      eventType: 'CASHFREE_WEBHOOK_INVALID_SIGNATURE',
      source: 'CASHFREE_WEBHOOK',
      ipAddress,
      userAgent,
      reference: cfOrderId,
      message: `Rejected webhook with invalid signature (${sigCheck.reason}).`
    });
    return res.status(401).json({ error: 'Invalid webhook signature', reason: sigCheck.reason });
  }

  // Branch 1: Pre-order online checkout intent (order created ONLY on verified PAID + cfPaymentId + exact amount)
  if (!order && checkoutIntent) {
    const sanitizedWebhook = cashfreeService.sanitizeGatewayPayload(payload);
    if (checkoutIntent.portal_order_id) {
      return res.status(200).json({ received: true, alreadyPlaced: true });
    }
    const paymentStatus = String(cfPayData.payment_status || '').toUpperCase();
    const isSuccessWebhook = eventType === 'PAYMENT_SUCCESS_WEBHOOK' || paymentStatus === 'SUCCESS';
    const expectedTotal = round2(checkoutIntent.grand_total || 0);

    await recordPaymentEvent(prisma, {
      portalOrderId: null,
      orderNumber: checkoutIntent.cashfree_order_id,
      eventType: 'CASHFREE_WEBHOOK_RECEIVED',
      source: 'CASHFREE_WEBHOOK',
      previousStatus: checkoutIntent.status,
      nextStatus: String(cfPayData.payment_status || eventType),
      amount: Number(cfPayData.payment_amount || cfOrderData.order_amount || 0),
      ipAddress,
      userAgent,
      reference: cfPayData.cf_payment_id ? String(cfPayData.cf_payment_id) : cfOrderId,
      message: `Pre-order checkout webhook ${eventType} received for ${cfOrderId}.`,
      metadata: { checkoutIntentId: checkoutIntent.id, webhookEventId, paymentStatus: cfPayData.payment_status }
    });

    if (isSuccessWebhook) {
      let verifyResult = null;
      try {
        verifyResult = await cashfreeService.verifyCashfreeOrder(cfOrderId, expectedTotal);
      } catch (_) {
        const methodInfo = cashfreeService.summarizePaymentMethod(cfPayData);
        const paidAmount = Number(cfPayData.payment_amount ?? cfOrderData.order_amount ?? 0);
        const mismatch = !cashfreeService.amountsMatchExact(paidAmount, expectedTotal);
        verifyResult = {
          env: cashfreeService.getCashfreeEnv(),
          paid: !mismatch && Boolean(cfPayData.cf_payment_id),
          amountMismatch: mismatch,
          orderStatus: 'PAID',
          cfOrderId: cfOrderData.cf_order_id ? String(cfOrderData.cf_order_id) : null,
          cfPaymentId: cfPayData.cf_payment_id ? String(cfPayData.cf_payment_id) : null,
          bankReference: cfPayData.bank_reference ? String(cfPayData.bank_reference) : null,
          paymentGroup: methodInfo.group,
          paymentMethod: methodInfo.methodCode,
          methodSummary: methodInfo.summary,
          paymentAmount: paidAmount,
          paymentTime: cfPayData.payment_time || null,
          gatewayFee: null,
          gatewayTax: null,
          netSettlementAmount: null,
          raw: sanitizedWebhook
        };
      }

      if (verifyResult.amountMismatch) {
        await prisma.$executeRawUnsafe(
          `UPDATE "customer_portal_checkout_intents"
           SET "status" = 'AMOUNT_MISMATCH',
               "webhook_verified" = true,
               "webhook_event_id" = $2,
               "failure_code" = 'AMOUNT_MISMATCH',
               "failure_reason" = $3,
               "raw_gateway_payload" = $4::jsonb,
               "updated_at" = NOW()
           WHERE "id" = $1 AND "portal_order_id" IS NULL`,
          checkoutIntent.id,
          webhookEventId,
          `Webhook amount ₹${verifyResult.paymentAmount} != Expected ₹${expectedTotal}`,
          JSON.stringify(sanitizedWebhook)
        ).catch(() => {});
        await recordPaymentEvent(prisma, {
          portalOrderId: null,
          orderNumber: checkoutIntent.cashfree_order_id,
          eventType: 'AMOUNT_MISMATCH_BLOCKED',
          source: 'CASHFREE_WEBHOOK',
          previousStatus: checkoutIntent.status,
          nextStatus: 'AMOUNT_MISMATCH',
          amount: verifyResult.paymentAmount,
          ipAddress,
          userAgent,
          reference: verifyResult.cfPaymentId || cfOrderId,
          message: `Webhook blocked order creation: ₹${verifyResult.paymentAmount} != expected ₹${expectedTotal}.`
        });
        return res.status(200).json({ received: true, amountMismatch: true, orderPlaced: false });
      }

      if (verifyResult.paid && verifyResult.cfPaymentId) {
        await finalizePaidCheckoutIntentAtomic({
          intentId: checkoutIntent.id,
          verifyResult: { ...verifyResult, raw: sanitizedWebhook },
          source: 'CASHFREE_WEBHOOK',
          webhookVerified: true,
          webhookEventId,
          actorName: 'Cashfree Webhook',
          ipAddress,
          userAgent,
          req
        });
        return res.status(200).json({ received: true, orderPlaced: true, markedPaid: true });
      }
      return res.status(200).json({ received: true, orderPlaced: false, pendingPaymentId: true });
    }

    if (['PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK'].includes(eventType)) {
      const nextSt = eventType === 'PAYMENT_USER_DROPPED_WEBHOOK' ? 'USER_DROPPED' : 'FAILED';
      const reason = cfPayData.error_details?.error_description || cfPayData.payment_message || null;
      await prisma.$executeRawUnsafe(
        `UPDATE "customer_portal_checkout_intents"
         SET "status" = $2,
             "webhook_verified" = true,
             "webhook_event_id" = $3,
             "failure_code" = $4,
             "failure_reason" = $5,
             "raw_gateway_payload" = $6::jsonb,
             "updated_at" = NOW()
         WHERE "id" = $1 AND "portal_order_id" IS NULL`,
        checkoutIntent.id,
        nextSt,
        webhookEventId,
        cfPayData.error_details?.error_code || null,
        reason,
        JSON.stringify(sanitizedWebhook)
      ).catch(() => {});
      await recordPaymentEvent(prisma, {
        portalOrderId: null,
        orderNumber: checkoutIntent.cashfree_order_id,
        eventType: nextSt === 'USER_DROPPED' ? 'ONLINE_CHECKOUT_DROPPED' : 'ONLINE_CHECKOUT_FAILED',
        source: 'CASHFREE_WEBHOOK',
        previousStatus: checkoutIntent.status,
        nextStatus: nextSt,
        amount: expectedTotal,
        ipAddress,
        userAgent,
        reference: cfOrderId,
        message: `Webhook recorded ${nextSt} on pre-order checkout; no order placed.${reason ? ` (${reason})` : ''}`
      });
    }
    return res.status(200).json({ received: true, orderPlaced: false });
  }

  if (!order) {
    return res.status(200).json({ received: true, matched: false });
  }

  const sanitizedWebhook = cashfreeService.sanitizeGatewayPayload(payload);
  await recordPaymentEvent(prisma, {
    portalOrderId: order.id,
    paymentId: paymentRecord?.id || null,
    orderNumber: order.orderNumber,
    eventType: 'CASHFREE_WEBHOOK_RECEIVED',
    source: 'CASHFREE_WEBHOOK',
    previousStatus: order.paymentStatus,
    nextStatus: String(cfPayData.payment_status || eventType),
    amount: Number(cfPayData.payment_amount || cfOrderData.order_amount || 0),
    ipAddress,
    userAgent,
    reference: cfPayData.cf_payment_id ? String(cfPayData.cf_payment_id) : cfOrderId,
    message: `Cashfree webhook ${eventType} received for ${cfOrderId}.`,
    metadata: { webhookEventId, paymentStatus: cfPayData.payment_status }
  });

  if (isPaidPaymentStatus(order.paymentStatus) || order.paymentLocked) {
    return res.status(200).json({ received: true, alreadyPaid: true });
  }

  const paymentStatus = String(cfPayData.payment_status || '').toUpperCase();
  const isSuccessWebhook = eventType === 'PAYMENT_SUCCESS_WEBHOOK' || paymentStatus === 'SUCCESS';

  if (isSuccessWebhook) {
    const expectedTotal = round2(order.grandTotal || 0);
    let verifyResult = null;
    try {
      // Double-check against Cashfree REST API (defense in depth)
      verifyResult = await cashfreeService.verifyCashfreeOrder(cfOrderId, expectedTotal);
    } catch (_) {
      const methodInfo = cashfreeService.summarizePaymentMethod(cfPayData);
      const paidAmount = Number(cfPayData.payment_amount ?? cfOrderData.order_amount ?? 0);
      const mismatch = !cashfreeService.amountsMatchExact(paidAmount, expectedTotal);
      verifyResult = {
        env: cashfreeService.getCashfreeEnv(),
        paid: !mismatch && Boolean(cfPayData.cf_payment_id),
        amountMismatch: mismatch,
        orderStatus: 'PAID',
        cfOrderId: cfOrderData.cf_order_id ? String(cfOrderData.cf_order_id) : null,
        cfPaymentId: cfPayData.cf_payment_id ? String(cfPayData.cf_payment_id) : null,
        bankReference: cfPayData.bank_reference ? String(cfPayData.bank_reference) : null,
        paymentGroup: methodInfo.group,
        paymentMethod: methodInfo.methodCode,
        methodSummary: methodInfo.summary,
        paymentAmount: paidAmount,
        paymentTime: cfPayData.payment_time || null,
        gatewayFee: null,
        gatewayTax: null,
        netSettlementAmount: null,
        raw: sanitizedWebhook
      };
    }

    if (verifyResult.amountMismatch) {
      if (paymentRecord && prisma.customerPortalPayment?.update) {
        await prisma.customerPortalPayment.update({
          where: { id: paymentRecord.id },
          data: {
            status: 'AMOUNT_MISMATCH',
            webhookVerified: true,
            webhookEventId,
            failureReason: `Webhook amount ₹${verifyResult.paymentAmount} != Expected ₹${expectedTotal}`,
            rawGatewayPayload: sanitizedWebhook
          }
        }).catch(() => {});
      }
      await recordPaymentEvent(prisma, {
        portalOrderId: order.id,
        paymentId: paymentRecord?.id || null,
        orderNumber: order.orderNumber,
        eventType: 'AMOUNT_MISMATCH_BLOCKED',
        source: 'CASHFREE_WEBHOOK',
        previousStatus: order.paymentStatus,
        nextStatus: 'AMOUNT_MISMATCH',
        amount: verifyResult.paymentAmount,
        ipAddress,
        userAgent,
        reference: verifyResult.cfPaymentId || cfOrderId,
        message: `Webhook blocked: ₹${verifyResult.paymentAmount} does not match expected ₹${expectedTotal}.`
      });
      return res.status(200).json({ received: true, amountMismatch: true });
    }

    if (verifyResult.paid && verifyResult.cfPaymentId) {
      await markPortalOrderPaidAtomic({
        order,
        paymentRecord,
        verifyResult: { ...verifyResult, raw: sanitizedWebhook },
        source: 'CASHFREE_WEBHOOK',
        webhookVerified: true,
        webhookEventId,
        actorName: 'Cashfree Webhook',
        ipAddress,
        userAgent,
        req
      });
      return res.status(200).json({ received: true, markedPaid: true });
    }
  } else if (['PAYMENT_FAILED_WEBHOOK', 'PAYMENT_USER_DROPPED_WEBHOOK'].includes(eventType)) {
    const nextSt = eventType === 'PAYMENT_USER_DROPPED_WEBHOOK' ? 'USER_DROPPED' : 'FAILED';
    if (paymentRecord && prisma.customerPortalPayment?.update) {
      await prisma.customerPortalPayment.update({
        where: { id: paymentRecord.id },
        data: {
          status: nextSt,
          webhookVerified: true,
          webhookEventId,
          failureCode: cfPayData.error_details?.error_code || null,
          failureReason: cfPayData.error_details?.error_description || cfPayData.payment_message || null,
          rawGatewayPayload: sanitizedWebhook
        }
      }).catch(() => {});
    }
  }

  return res.status(200).json({ received: true });
}

// ============================================================================
// ADMIN ERP MANAGEMENT ENDPOINTS (Protected by ERP authMiddleware + RoleMiddleware)
// ============================================================================

async function listPortalAccountsAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const [customers, bankDetails] = await Promise.all([
      prisma.customer.findMany({
        include: {
          portalAccount: true,
          _count: { select: { portalOrders: true } }
        },
        orderBy: { name: 'asc' }
      }),
      getBankTransferDetails()
    ]);

    const mapped = customers.map((c) => ({
      customerId: c.id,
      name: c.name,
      contactPerson: c.contactPerson,
      email: c.email,
      phone: c.phone,
      address: c.address,
      gstin: c.gstin,
      customerType: c.customerType,
      customerStatus: c.status,
      portalOrdersCount: c._count?.portalOrders || 0,
      portalAccount: c.portalAccount ? {
        id: c.portalAccount.id,
        username: c.portalAccount.username,
        password: decryptAdminPassword(c.portalAccount.passwordEncrypted),
        hasSavedPassword: Boolean(c.portalAccount.passwordEncrypted),
        allowedPaymentModes: normalizeAllowedPaymentModes(c.portalAccount.allowedPaymentModes),
        portalToken: c.portalAccount.portalToken,
        loginUrl: buildPortalLoginUrl(req, c.portalAccount.portalToken),
        isActive: c.portalAccount.isActive,
        lastLoginAt: c.portalAccount.lastLoginAt,
        createdAt: c.portalAccount.createdAt
      } : null
    }));

    res.json({
      accounts: mapped,
      bankDetails,
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: env.CASHFREE_ENV || 'SANDBOX'
      }
    });
  } catch (err) {
    next(err);
  }
}

async function createOrUpdatePortalAccountAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const {
      customerId,
      createNewCustomer = false,
      createOnly = false,
      customerData = {},
      username,
      password,
      allowedPaymentModes,
      regenerateLink = false
    } = req.body || {};

    if (!username || String(username).trim().length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }

    const cleanUsername = String(username).trim();

    let validatedModes = [...DEFAULT_ALLOWED_PAYMENT_MODES];
    if (allowedPaymentModes !== undefined) {
      validatedModes = normalizeAllowedPaymentModes(allowedPaymentModes, { fallbackToAll: false });
      if (validatedModes.length === 0) {
        return res.status(400).json({ error: 'Please enable at least one payment method (Online, COD, or Bank Transfer).' });
      }
    }

    let targetCustomerId = customerId;
    if (createNewCustomer || !targetCustomerId) {
      if (!customerData.name || !String(customerData.name).trim()) {
        return res.status(400).json({ error: 'Customer name is required when creating a new customer.' });
      }
      const createdCustomer = await prisma.customer.create({
        data: {
          name: String(customerData.name).trim(),
          contactPerson: customerData.contactPerson || null,
          email: customerData.email || null,
          phone: customerData.phone || null,
          address: customerData.address || null,
          gstin: customerData.gstin || null,
          customerType: customerData.customerType || 'RETAIL',
          addedBy: req.user?.id || null
        }
      });
      targetCustomerId = createdCustomer.id;
    }

    const existingForCustomer = await prisma.customerPortalAccount.findUnique({
      where: { customerId: targetCustomerId }
    });

    if (existingForCustomer && createOnly) {
      return res.status(409).json({
        error: 'Portal login has already been created for this customer (locked). Use Edit to update settings or Disable to pause access.'
      });
    }

    const conflictingUsername = await prisma.customerPortalAccount.findFirst({
      where: {
        username: cleanUsername,
        NOT: existingForCustomer ? { id: existingForCustomer.id } : undefined
      }
    });
    if (conflictingUsername) {
      return res.status(409).json({ error: `Username "${cleanUsername}" is already assigned to another customer.` });
    }

    if (!existingForCustomer && (!password || String(password).length < 4)) {
      return res.status(400).json({ error: 'Password (min 4 characters) is required for a new portal account.' });
    }

    let account;
    if (existingForCustomer) {
      const updatePayload = {
        username: cleanUsername,
        allowedPaymentModes: validatedModes
      };
      if (password && String(password).trim() !== '') {
        if (String(password).length < 4) {
          return res.status(400).json({ error: 'Password must be at least 4 characters.' });
        }
        updatePayload.passwordHash = hashPassword(password);
        updatePayload.passwordEncrypted = encryptAdminPassword(password);
      }
      if (regenerateLink) {
        updatePayload.portalToken = generatePortalToken();
      }
      account = await prisma.customerPortalAccount.update({
        where: { id: existingForCustomer.id },
        data: updatePayload,
        include: { customer: true }
      });
    } else {
      account = await prisma.customerPortalAccount.create({
        data: {
          customerId: targetCustomerId,
          username: cleanUsername,
          passwordHash: hashPassword(password),
          passwordEncrypted: encryptAdminPassword(password),
          allowedPaymentModes: validatedModes,
          portalToken: generatePortalToken(),
          isActive: true,
          createdBy: req.user?.id || null
        },
        include: { customer: true }
      });
    }

    const normalizedModes = normalizeAllowedPaymentModes(account.allowedPaymentModes);

    // Push instantly (<10ms) to any open storefront tab/device for this customer before audit DB writes.
    try {
      emitToPortalAccount(account.id, 'payment-modes-updated', {
        portalAccountId: account.id,
        customerId: account.customerId,
        allowedPaymentModes: normalizedModes,
        updatedAt: new Date().toISOString()
      });
    } catch {
      // non-blocking real-time push
    }

    await emitModuleEvent({
      req,
      action: existingForCustomer ? 'UPDATE' : 'CREATE',
      tableName: 'CustomerPortalAccount',
      recordId: account.id,
      newValue: {
        customerId: account.customerId,
        customerName: account.customer.name,
        username: account.username,
        allowedPaymentModes: normalizedModes,
        isActive: account.isActive
      },
      notificationType: 'CUSTOMER_PORTAL_ACCOUNT_UPDATED',
      referenceType: 'CUSTOMER_PORTAL_ACCOUNT',
      referenceId: account.id,
      message: `Customer Portal account ${existingForCustomer ? 'updated' : 'created'} for ${account.customer.name} (@${account.username}).`,
      metadata: { customerId: account.customerId, customerName: account.customer.name, username: account.username },
    });

    res.status(existingForCustomer ? 200 : 201).json({
      id: account.id,
      customerId: account.customerId,
      customerName: account.customer.name,
      username: account.username,
      password: decryptAdminPassword(account.passwordEncrypted),
      hasSavedPassword: Boolean(account.passwordEncrypted),
      allowedPaymentModes: normalizedModes,
      portalToken: account.portalToken,
      loginUrl: buildPortalLoginUrl(req, account.portalToken),
      isActive: account.isActive
    });
  } catch (err) {
    next(err);
  }
}

async function togglePortalAccountAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { isActive, regenerateLink = false } = req.body || {};

    const existing = await prisma.customerPortalAccount.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Portal account not found.' });

    const updated = await prisma.customerPortalAccount.update({
      where: { id },
      data: {
        isActive: typeof isActive === 'boolean' ? isActive : !existing.isActive,
        portalToken: regenerateLink ? generatePortalToken() : existing.portalToken
      }
    });

    await emitModuleEvent({
      req,
      action: 'UPDATE',
      tableName: 'CustomerPortalAccount',
      recordId: id,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: updated.isActive, regenerateLink },
      notificationType: 'CUSTOMER_PORTAL_ACCOUNT_UPDATED',
      referenceType: 'CUSTOMER_PORTAL_ACCOUNT',
      referenceId: id,
      message: `Customer Portal account ${existing.username} ${updated.isActive ? 'activated' : 'deactivated'}.`,
      metadata: { username: existing.username, isActive: updated.isActive },
    });

    res.json({
      ...updated,
      loginUrl: buildPortalLoginUrl(req, updated.portalToken)
    });
  } catch (err) {
    next(err);
  }
}

async function getPendingPortalOrderAlertsAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const pending = await prisma.customerPortalOrder.findMany({
      where: {
        status: { in: ['ORDER_PLACED', 'REQUESTED'] }
      },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true, customerType: true } },
        portalAccount: { select: { id: true, username: true } },
        items: {
          include: {
            product: { select: { id: true, code: true, name: true, productName: true, currentStock: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: 25
    });

    const enriched = await Promise.all(
      pending.map(async (ord) => {
        const stockCheckMeta = await evaluateOrderStockAvailability(ord.items || [], prisma);
        return {
          ...ord,
          stockCheckMeta
        };
      })
    );

    res.json({
      count: enriched.length,
      orders: enriched,
      deliveryModes: DELIVERY_MODES
    });
  } catch (err) {
    next(err);
  }
}

async function listPortalOrdersAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureShipmentTrackingSchema(prisma).catch(() => {});
    const { status = 'ALL', paymentStatus = 'ALL', search = '' } = req.query;

    const where = {};
    if (paymentStatus && paymentStatus !== 'ALL') {
      if (paymentStatus === 'PAID') {
        where.paymentStatus = { in: ['PAID', 'SUCCESS'] };
      } else {
        where.paymentStatus = paymentStatus;
      }
    }

    const ordersRaw = await prisma.customerPortalOrder.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true } },
        portalAccount: { select: { id: true, username: true } },
        items: {
          include: {
            product: { select: { id: true, code: true, name: true, productName: true, currentStock: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const erpIds = [];
    const portalIds = [];
    ordersRaw.forEach((o) => {
      portalIds.push(o.id);
      if (o.erpInvoiceId) erpIds.push(o.erpInvoiceId);
      if (o.erpSalesOrderId) erpIds.push(o.erpSalesOrderId);
      if (o.erpQuotationId) erpIds.push(o.erpQuotationId);
    });
    const trackingRows = await fetchTrackingByOrderIds(prisma, erpIds, portalIds).catch(() => []);
    const trackingByOrderId = new Map();
    const trackingByPortalId = new Map();
    trackingRows.forEach((t) => {
      if (t.orderId && !trackingByOrderId.has(t.orderId)) trackingByOrderId.set(t.orderId, t);
      if (t.portalOrderId && !trackingByPortalId.has(t.portalOrderId)) trackingByPortalId.set(t.portalOrderId, t);
    });

    const enriched = ordersRaw.map((o) => {
      const shipmentTracking =
        trackingByPortalId.get(o.id) ||
        (o.erpInvoiceId ? trackingByOrderId.get(o.erpInvoiceId) : null) ||
        (o.erpSalesOrderId ? trackingByOrderId.get(o.erpSalesOrderId) : null) ||
        (o.erpQuotationId ? trackingByOrderId.get(o.erpQuotationId) : null) ||
        null;
      const effectiveStatus = resolveEffectiveOrderStatus({
        status: o.status,
        shipmentTracking,
        expectedDeliveryDate: o.expectedDeliveryDate
      });
      return {
        ...o,
        baseStatus: o.status,
        status: effectiveStatus,
        shipmentTracking,
        paymentInvoice: buildPublicPaymentInvoiceMeta(o, { isAdmin: true })
      };
    });

    const orders = status && status !== 'ALL'
      ? enriched.filter((o) => {
          if (status === 'ORDER_PLACED' || status === 'REQUESTED') {
            return ['ORDER_PLACED', 'REQUESTED'].includes(o.status);
          }
          if (status === 'OUT_FOR_DELIVERY') {
            return ['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(o.status);
          }
          return o.status === status;
        })
      : enriched;

    const term = String(search || '').trim();
    const filtered = term
      ? filterAndRankFuzzy(orders, term, (o) => [
          o.orderNumber,
          o.customer?.name,
          o.customer?.phone,
          o.portalAccount?.username,
          o.paymentReference,
          o.vehicleNo,
          o.lrNo,
          o.allocatedLotNo,
          o.shipmentTracking?.awbNumber,
          o.shipmentTracking?.courierCompany
        ])
      : orders;

    const summary = filtered.reduce(
      (acc, o) => {
        const total = Number(o.grandTotal || 0);
        const paid = Number(o.paidAmount || 0);
        acc.totalOrders += 1;
        acc.totalValue += total;
        acc.totalPaid += paid;
        if (['ORDER_PLACED', 'REQUESTED'].includes(o.status)) {
          acc.requestedCount += 1;
          acc.orderPlacedCount += 1;
        }
        if (o.status === 'QUOTATION_SENT') acc.quotationSentCount += 1;
        if (o.status === 'QUOTATION_ACCEPTED') acc.acceptedCount += 1;
        if (o.status === 'ORDER_RECEIVED') acc.orderReceivedCount += 1;
        if (o.status === 'WAITING_FOR_DISPATCH') acc.waitingDispatchCount += 1;
        if (o.status === 'ON_PRODUCTION') acc.onProductionCount += 1;
        if (o.status === 'COURIER_SCHEDULED') acc.courierScheduledCount += 1;
        if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(o.status)) acc.outForDeliveryCount += 1;
        if (o.status === 'DELIVERED') acc.deliveredCount += 1;
        if (PAYMENT_UNLOCKED_STATUSES.includes(o.status) || o.status === 'COURIER_SCHEDULED') acc.salesOrderCount += 1;
        if (['PAID', 'SUCCESS'].includes(o.paymentStatus)) acc.paidOrdersCount += 1;
        return acc;
      },
      {
        totalOrders: 0,
        totalValue: 0,
        totalPaid: 0,
        requestedCount: 0,
        orderPlacedCount: 0,
        quotationSentCount: 0,
        acceptedCount: 0,
        orderReceivedCount: 0,
        waitingDispatchCount: 0,
        onProductionCount: 0,
        courierScheduledCount: 0,
        outForDeliveryCount: 0,
        deliveredCount: 0,
        salesOrderCount: 0,
        paidOrdersCount: 0
      }
    );

    res.json({
      orders: filtered,
      summary,
      deliveryModes: DELIVERY_MODES,
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: env.CASHFREE_ENV || 'SANDBOX'
      }
    });
  } catch (err) {
    next(err);
  }
}

async function sendQuotationAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const {
      items,
      packingCharges = 0,
      packingGstRate = 0,
      deliveryCharges = 0,
      deliveryGstRate = 0,
      otherCharges = 0,
      discountAmount = 0,
      isInterState = false,
      roundOff = null,
      adminQuotationNote = '',
      expectedDeliveryDate = null,
      deliveryMode = null,
      billToAddress = null
    } = req.body || {};

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Customer portal order not found.' });

    const parsedExpDate = parseOptionalDate(expectedDeliveryDate) || portalOrder.expectedDeliveryDate || portalOrder.requestedDeliveryDate || new Date(Date.now() + 7 * 86400000);
    const cleanDeliveryMode = deliveryMode ? String(deliveryMode).trim() : (portalOrder.deliveryMode || 'Road Transport');
    const cleanBillTo = billToAddress !== null && billToAddress !== undefined
      ? String(billToAddress)
      : (portalOrder.billToAddress || portalOrder.deliveryAddress || '');

    const incomingItems = Array.isArray(items) && items.length > 0 ? items : portalOrder.items;
    const mergedItems = incomingItems.map((it) => {
      const existingItem = portalOrder.items.find((ei) => ei.id === it.id || ei.productId === it.productId);
      return {
        productId: it.productId || existingItem?.productId,
        productCode: existingItem?.productCode || it.productCode || null,
        productName: existingItem?.productName || it.productName || 'Product',
        sku: existingItem?.sku || it.sku || null,
        hsnCode: existingItem?.hsnCode || it.hsnCode || null,
        uomName: existingItem?.uomName || it.uomName || 'PCS',
        imageUrl: existingItem?.imageUrl || it.imageUrl || null,
        quantity: Number(it.quantity ?? existingItem?.quantity ?? 1),
        unitPrice: Number(it.unitPrice ?? existingItem?.unitPrice ?? 0),
        discountPercent: Number(it.discountPercent ?? existingItem?.discountPercent ?? 0),
        gstRate: Number(it.gstRate ?? existingItem?.gstRate ?? 18)
      };
    });

    const financials = computePortalFinancials({
      items: mergedItems,
      packingCharges,
      packingGstRate,
      deliveryCharges,
      deliveryGstRate,
      otherCharges,
      discountAmount,
      isInterState,
      manualRoundOff: roundOff
    });

    const stockCheckMeta = await evaluateOrderStockAvailability(mergedItems, prisma);

    const updated = await prisma.$transaction(async (tx) => {
      let erpQuotationId = portalOrder.erpQuotationId;
      const actorId = req.user?.id;

      // Create/update authentic ERP CustomerOrder (Quotation) tagged CUSTOMER_PORTAL
      if (!erpQuotationId && actorId) {
        const referenceNo = await generateErpReferenceNo(tx);
        let docNo = referenceNo;
        try {
          const seq = await documentSeriesService.getNextDocumentNumber('Quotation', tx);
          if (seq?.docNo) docNo = seq.docNo;
        } catch (_) {}

        const erpQuot = await tx.customerOrder.create({
          data: {
            referenceNo,
            docNo,
            documentSeries: 'QUOTATION',
            customerId: portalOrder.customerId,
            type: 'Quotation',
            deliveryDate: parsedExpDate,
            deliveryAddress: portalOrder.deliveryAddress,
            billToAddress: cleanBillTo || undefined,
            shippingMethod: cleanDeliveryMode,
            quotationNote: adminQuotationNote || `Customer Portal Quotation (${portalOrder.orderNumber})`,
            status: 'Quotation',
            orderMode: 'CUSTOMER_PORTAL',
            orderSource: 'CUSTOMER_PORTAL',
            customerName: portalOrder.customer?.name,
            customerPhone: portalOrder.customer?.phone,
            totalSubtotal: financials.subtotal,
            discountValue: financials.discountAmount,
            packingCharges: financials.packingCharges,
            packingGst: financials.packingGstRate > 0,
            freight: financials.deliveryCharges,
            freightGst: financials.deliveryGstRate > 0,
            otherCharges: financials.otherCharges,
            collectTax: financials.gstAmount > 0,
            taxType: financials.isInterState ? 'IGST' : 'CGST_SGST',
            cgst: financials.cgstAmount,
            sgst: financials.sgstAmount,
            igst: financials.igstAmount,
            roundOff: financials.roundOff,
            grandTotal: financials.grandTotal,
            paymentStatus: 'UNPAID',
            amountPaid: 0,
            createdBy: actorId,
            items: {
              create: financials.items.map((it) => ({
                productId: it.productId,
                productName: it.productName,
                hsnCode: it.hsnCode,
                uomName: it.uomName,
                itemType: 'PRODUCT',
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                discount: Number(((it.quantity * it.unitPrice) * (it.discountPercent / 100)).toFixed(2)),
                discountPercent: it.discountPercent,
                gstRate: it.gstRate,
                subtotal: it.taxableAmount,
                cost: 0,
                profit: it.taxableAmount,
                deliveryDate: parsedExpDate
              }))
            }
          }
        });
        erpQuotationId = erpQuot.id;
      } else if (erpQuotationId) {
        await tx.customerOrder.update({
          where: { id: erpQuotationId },
          data: {
            deliveryDate: parsedExpDate,
            shippingMethod: cleanDeliveryMode,
            billToAddress: cleanBillTo || undefined,
            totalSubtotal: financials.subtotal,
            discountValue: financials.discountAmount,
            packingCharges: financials.packingCharges,
            packingGst: financials.packingGstRate > 0,
            freight: financials.deliveryCharges,
            freightGst: financials.deliveryGstRate > 0,
            otherCharges: financials.otherCharges,
            cgst: financials.cgstAmount,
            sgst: financials.sgstAmount,
            igst: financials.igstAmount,
            roundOff: financials.roundOff,
            grandTotal: financials.grandTotal,
            quotationNote: adminQuotationNote || undefined
          }
        });
      }

      await tx.customerPortalOrderItem.deleteMany({ where: { portalOrderId: portalOrder.id } });

      return tx.customerPortalOrder.update({
        where: { id: portalOrder.id },
        data: {
          status: 'QUOTATION_SENT',
          erpQuotationId,
          subtotal: financials.subtotal,
          discountAmount: financials.discountAmount,
          gstAmount: financials.gstAmount,
          cgstAmount: financials.cgstAmount,
          sgstAmount: financials.sgstAmount,
          igstAmount: financials.igstAmount,
          packingCharges: financials.packingCharges,
          packingGstRate: financials.packingGstRate,
          deliveryCharges: financials.deliveryCharges,
          deliveryGstRate: financials.deliveryGstRate,
          otherCharges: financials.otherCharges,
          isInterState: financials.isInterState,
          roundOff: financials.roundOff,
          grandTotal: financials.grandTotal,
          expectedDeliveryDate: parsedExpDate,
          deliveryMode: cleanDeliveryMode,
          billToAddress: cleanBillTo,
          stockCheckMeta,
          adminQuotationNote: adminQuotationNote || portalOrder.adminQuotationNote,
          quotationSentAt: new Date(),
          items: {
            create: financials.items.map((it) => ({
              productId: it.productId,
              productCode: it.productCode,
              productName: it.productName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              imageUrl: it.imageUrl,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              taxableAmount: it.taxableAmount,
              gstAmount: it.gstAmount,
              lineTotal: it.lineTotal
            }))
          }
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'SEND_PORTAL_QUOTATION',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNumber: updated.orderNumber, status: updated.status, grandTotal: updated.grandTotal, expectedDeliveryDate: updated.expectedDeliveryDate, deliveryMode: updated.deliveryMode },
      notificationType: 'CUSTOMER_PORTAL_QUOTATION_SENT',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Quotation sent for Portal Order ${updated.orderNumber} (₹${Number(updated.grandTotal || 0).toFixed(2)} • ${cleanDeliveryMode}).`,
      metadata: { orderNumber: updated.orderNumber, orderNo: updated.orderNumber, grandTotal: updated.grandTotal },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function convertToSalesOrderAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Customer portal order not found.' });

    const convertibleStatuses = ['ORDER_PLACED', 'REQUESTED', 'QUOTATION_SENT', 'QUOTATION_ACCEPTED'];
    if (portalOrder.erpSalesOrderId && !convertibleStatuses.includes(portalOrder.status)) {
      return res.status(400).json({ error: 'Sales Order has already been raised for this portal order.' });
    }
    if (!convertibleStatuses.includes(portalOrder.status)) {
      return res.status(400).json({
        error: `Cannot convert order from status ${portalOrder.status}.`
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const referenceNo = await generateErpReferenceNo(tx);
      let docNo = referenceNo;
      try {
        const seq = await documentSeriesService.getNextDocumentNumber('Sales Order', tx);
        if (seq?.docNo) docNo = seq.docNo;
      } catch (_) {}

      const stockCheckMeta = await evaluateOrderStockAvailability(portalOrder.items, tx);
      const nextStatus = stockCheckMeta.nextSuggestedStatus; // WAITING_FOR_DISPATCH | ON_PRODUCTION
      const targetDeliveryDate = portalOrder.expectedDeliveryDate || portalOrder.requestedDeliveryDate || new Date(Date.now() + 5 * 86400000);
      const targetDeliveryMode = portalOrder.deliveryMode || 'Road Transport';
      const now = new Date();

      const salesOrder = await tx.customerOrder.create({
        data: {
          referenceNo,
          docNo,
          documentSeries: 'SALES_ORDER',
          sourceOrderId: portalOrder.erpQuotationId || null,
          customerId: portalOrder.customerId,
          type: 'Sales Order',
          deliveryDate: targetDeliveryDate,
          deliveryAddress: portalOrder.deliveryAddress,
          billToAddress: portalOrder.billToAddress || portalOrder.deliveryAddress || undefined,
          shippingMethod: targetDeliveryMode,
          quotationNote: portalOrder.adminQuotationNote || `Portal SO for ${portalOrder.orderNumber}`,
          internalNote: `Customer Portal Order #${portalOrder.orderNumber}`,
          status: stockCheckMeta.allInStock ? 'Confirmed' : 'Shortage (Production Required)',
          orderMode: 'CUSTOMER_PORTAL',
          orderSource: 'CUSTOMER_PORTAL',
          customerName: portalOrder.customer?.name,
          customerPhone: portalOrder.customer?.phone,
          totalSubtotal: portalOrder.subtotal,
          discountValue: portalOrder.discountAmount,
          packingCharges: portalOrder.packingCharges,
          packingGst: Number(portalOrder.packingGstRate || 0) > 0,
          freight: portalOrder.deliveryCharges,
          freightGst: Number(portalOrder.deliveryGstRate || 0) > 0,
          otherCharges: portalOrder.otherCharges,
          collectTax: Number(portalOrder.gstAmount || 0) > 0,
          taxType: portalOrder.isInterState ? 'IGST' : 'CGST_SGST',
          cgst: portalOrder.cgstAmount,
          sgst: portalOrder.sgstAmount,
          igst: portalOrder.igstAmount,
          roundOff: portalOrder.roundOff,
          grandTotal: portalOrder.grandTotal,
          paymentStatus: isPaidPaymentStatus(portalOrder.paymentStatus) ? 'PAID' : 'UNPAID',
          amountPaid: isPaidPaymentStatus(portalOrder.paymentStatus) ? (Number(portalOrder.paidAmount || 0) || Number(portalOrder.grandTotal || 0)) : portalOrder.paidAmount,
          paymentMode: portalOrder.paymentMethod || undefined,
          paymentTerms: isPaidPaymentStatus(portalOrder.paymentStatus) ? 'PAID' : undefined,
          createdBy: req.user.id,
          items: {
            create: portalOrder.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              itemType: 'PRODUCT',
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discount: Number(((Number(it.quantity) * Number(it.unitPrice)) * (Number(it.discountPercent) / 100)).toFixed(2)),
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              subtotal: it.taxableAmount,
              cost: 0,
              profit: it.taxableAmount,
              deliveryDate: targetDeliveryDate
            }))
          }
        }
      });

      if (portalOrder.erpQuotationId) {
        await tx.customerOrder.update({
          where: { id: portalOrder.erpQuotationId },
          data: { status: 'Converted' }
        }).catch(() => {});
      }

      return tx.customerPortalOrder.update({
        where: { id: portalOrder.id },
        data: {
          status: nextStatus,
          erpSalesOrderId: salesOrder.id,
          orderReceivedAt: portalOrder.orderReceivedAt || now,
          salesOrderRaisedAt: now,
          expectedDeliveryDate: targetDeliveryDate,
          deliveryMode: targetDeliveryMode,
          stockCheckMeta
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'CONVERT_TO_SALES_ORDER',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNumber: updated.orderNumber, status: updated.status, erpSalesOrderId: updated.erpSalesOrderId, stockCheckMeta: updated.stockCheckMeta },
      notificationType: 'CUSTOMER_PORTAL_ORDER_CONVERTED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Portal Order ${updated.orderNumber} received & converted to Sales Order → ${updated.status === 'WAITING_FOR_DISPATCH' ? 'Waiting for Dispatch' : 'Order is on Production'}.`,
      metadata: { orderNumber: updated.orderNumber, orderNo: updated.orderNumber, erpSalesOrderId: updated.erpSalesOrderId, status: updated.status },
    });

    const finalUpdated = isPaidPaymentStatus(updated.paymentStatus)
      ? (await generateAndAttachPaymentInvoice(updated, null, [updated.erpSalesOrderId])) || updated
      : updated;

    res.status(201).json({
      ...finalUpdated,
      paymentInvoice: buildPublicPaymentInvoiceMeta(finalUpdated, { isAdmin: true })
    });
  } catch (err) {
    next(err);
  }
}

async function updateManualPaymentAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const { id } = req.params;
    const {
      paymentStatus = 'PAID',
      paidAmount,
      paymentMethod = 'UPI',
      paymentChannel = 'MANUAL',
      paymentReference = '',
      bankStatementConfirmed = false,
      note = ''
    } = req.body || {};

    const portalOrder = await prisma.customerPortalOrder.findUnique({ where: { id } });
    if (!portalOrder) return res.status(404).json({ error: 'Order not found.' });

    const { ipAddress, userAgent } = getClientMeta(req);
    const total = Number(portalOrder.grandTotal || 0);
    const ALLOWED_MANUAL_STATUSES = new Set(['PAID', 'PARTIAL', 'UNPAID', 'PENDING', 'FAILED']);
    const normalizedStatus = String(paymentStatus || '').trim().toUpperCase();
    if (!ALLOWED_MANUAL_STATUSES.has(normalizedStatus)) {
      return res.status(400).json({ error: 'Invalid payment status. Allowed: PAID, PARTIAL, UNPAID, PENDING, FAILED.' });
    }
    const isPaid = isPaidPaymentStatus(normalizedStatus);
    if (paidAmount !== undefined && paidAmount !== '' && paidAmount !== null) {
      const parsedPaid = Number(paidAmount);
      if (!Number.isFinite(parsedPaid) || parsedPaid < 0) {
        return res.status(400).json({ error: 'Paid amount must be a valid non-negative number.' });
      }
    }
    const nextPaidAmount = paidAmount !== undefined && paidAmount !== '' && paidAmount !== null
      ? Number(paidAmount)
      : (isPaid ? total : (normalizedStatus === 'UNPAID' || normalizedStatus === 'FAILED' ? 0 : Number(portalOrder.paidAmount || 0)));

    // Permanent PAID Lock: once PAID / SUCCESS (or paymentLocked), never allow reverting to UNPAID/PARTIAL/PENDING/FAILED
    const lockCheck = assertPaymentStatusNotDowngraded({
      currentStatus: portalOrder.paymentStatus,
      currentLocked: portalOrder.paymentLocked,
      nextStatus: normalizedStatus,
      currentPaidAmount: portalOrder.paidAmount,
      nextPaidAmount
    });
    if (!lockCheck.allowed) {
      await recordPaymentEvent(prisma, {
        portalOrderId: id,
        orderNumber: portalOrder.orderNumber,
        eventType: 'BLOCKED_PAID_TO_UNPAID',
        source: 'ADMIN',
        previousStatus: portalOrder.paymentStatus,
        nextStatus: normalizedStatus,
        amount: nextPaidAmount,
        actorId: req.user?.id,
        actorName: req.user?.name || req.user?.email || 'Admin',
        ipAddress,
        userAgent,
        message: lockCheck.reason
      });
      return res.status(409).json({ error: lockCheck.reason, code: lockCheck.code });
    }

    const cleanRef = String(paymentReference || '').trim();
    if (isPaid && String(paymentChannel).toUpperCase() === 'BANK_TRANSFER' && !cleanRef && !portalOrder.paymentReference) {
      return res.status(400).json({
        error: 'UTR / Bank Reference Number is required before marking a Bank Transfer order as PAID.'
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const savedOrder = await tx.customerPortalOrder.update({
        where: { id },
        data: {
          paymentStatus: isPaid ? 'PAID' : normalizedStatus,
          paymentLocked: isPaid ? true : Boolean(portalOrder.paymentLocked),
          paidAmount: isPaid ? Math.max(nextPaidAmount, total) : nextPaidAmount,
          paymentMethod,
          paymentChannel,
          paymentReference: cleanRef || portalOrder.paymentReference,
          paidAt: isPaid ? (portalOrder.paidAt || new Date()) : null,
          paymentMeta: {
            ...(typeof portalOrder.paymentMeta === 'object' && portalOrder.paymentMeta ? portalOrder.paymentMeta : {}),
            manualUpdatedAt: new Date().toISOString(),
            manualUpdatedBy: req.user?.name || req.user?.id,
            bankStatementConfirmed: Boolean(bankStatementConfirmed),
            manualNote: note
          }
        },
        include: { items: true, customer: true }
      });

      let paymentRowId = null;
      if (tx.customerPortalPayment && typeof tx.customerPortalPayment.create === 'function') {
        const payRow = await tx.customerPortalPayment.create({
          data: {
            id: crypto.randomUUID(),
            portalOrderId: id,
            orderNumber: portalOrder.orderNumber,
            customerId: portalOrder.customerId,
            erpSalesOrderId: portalOrder.erpSalesOrderId || null,
            erpInvoiceId: portalOrder.erpInvoiceId || null,
            gateway: String(paymentChannel).toUpperCase() === 'COD' ? 'COD' : (String(paymentChannel).toUpperCase() === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'MANUAL'),
            bankReference: cleanRef || null,
            paymentGroup: String(paymentChannel || 'MANUAL').toUpperCase(),
            paymentMethod: String(paymentMethod || paymentChannel || 'MANUAL').toUpperCase(),
            methodSummary: `${String(paymentChannel || 'MANUAL').replace(/_/g, ' ')}${cleanRef ? ` (Ref: ${cleanRef})` : ''}`,
            currency: 'INR',
            expectedAmount: total,
            paidAmount: isPaid ? Math.max(nextPaidAmount, total) : nextPaidAmount,
            convenienceFee: 0,
            status: isPaid ? 'PAID' : normalizedStatus,
            verifiedBy: req.user?.id || 'ADMIN',
            verifiedByName: req.user?.name || req.user?.email || 'Admin',
            verifiedAt: new Date(),
            paidAt: isPaid ? (portalOrder.paidAt || new Date()) : null,
            ipAddress,
            userAgent,
            notes: note || (bankStatementConfirmed ? 'Verified against bank statement' : null)
          }
        }).catch(() => null);
        paymentRowId = payRow?.id || null;
      }

      await recordPaymentEvent(tx, {
        portalOrderId: id,
        paymentId: paymentRowId,
        orderNumber: portalOrder.orderNumber,
        eventType: isPaid ? 'ADMIN_MARKED_PAID' : 'ADMIN_PAYMENT_UPDATED',
        source: 'ADMIN',
        previousStatus: portalOrder.paymentStatus,
        nextStatus: isPaid ? 'PAID' : normalizedStatus,
        amount: isPaid ? Math.max(nextPaidAmount, total) : nextPaidAmount,
        actorId: req.user?.id,
        actorName: req.user?.name || req.user?.email || 'Admin',
        ipAddress,
        userAgent,
        reference: cleanRef || null,
        message: `Admin marked payment ${isPaid ? 'PAID (locked)' : normalizedStatus} via ${paymentChannel}${cleanRef ? ` (Ref: ${cleanRef})` : ''}.`
      });

      const erpSyncIds = [portalOrder.erpSalesOrderId, portalOrder.erpInvoiceId].filter(Boolean);
      if (erpSyncIds.length > 0) {
        await tx.customerOrder.updateMany({
          where: { id: { in: erpSyncIds } },
          data: {
            paymentStatus: isPaid ? 'PAID' : (normalizedStatus === 'PARTIAL' ? 'PARTIALLY_PAID' : 'UNPAID'),
            amountPaid: isPaid ? Math.max(nextPaidAmount, total) : nextPaidAmount,
            paymentMode: paymentMethod,
            paymentTerms: isPaid ? 'PAID' : undefined
          }
        });
      }

      return savedOrder;
    });

    await emitModuleEvent({
      req,
      action: 'MANUAL_PORTAL_PAYMENT_UPDATE',
      tableName: 'CustomerPortalOrder',
      recordId: id,
      oldValue: { paymentStatus: portalOrder.paymentStatus, paidAmount: portalOrder.paidAmount },
      newValue: { paymentStatus: updated.paymentStatus, paymentLocked: updated.paymentLocked, paidAmount: updated.paidAmount, paymentMethod, paymentReference: cleanRef },
      notificationType: 'CUSTOMER_PORTAL_PAYMENT_VERIFIED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: id,
      message: `Portal Order ${updated.orderNumber || id} payment marked ${updated.paymentStatus}${isPaid ? ' (LOCKED)' : ''} (₹${Number(updated.paidAmount || 0).toFixed(2)}).`,
      metadata: { orderNo: updated.orderNumber, paymentStatus: updated.paymentStatus, paidAmount: updated.paidAmount },
    });

    const finalUpdated = isPaid
      ? (await generateAndAttachPaymentInvoice(updated, null, [updated.erpSalesOrderId, updated.erpInvoiceId])) || updated
      : updated;

    res.json({
      ...finalUpdated,
      paymentInvoice: buildPublicPaymentInvoiceMeta(finalUpdated, { isAdmin: true })
    });
  } catch (err) {
    next(err);
  }
}

async function updatePortalOrderStatusAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const {
      status,
      transporterName,
      vehicleNo,
      lrNo,
      ewayBillNo,
      allocatedLotNo,
      expectedDeliveryDate,
      deliveryMode,
      deliveryAddress,
      billToAddress
    } = req.body || {};

    const allowed = [
      'ORDER_PLACED',
      'ORDER_RECEIVED',
      'WAITING_FOR_DISPATCH',
      'ON_PRODUCTION',
      'SALES_ORDER_RAISED',
      'COURIER_SCHEDULED',
      'OUT_FOR_DELIVERY',
      'DISPATCHED',
      'DELIVERED',
      'CANCELLED'
    ];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `Invalid status transition: ${status}` });
    }

    const portalOrder = await prisma.customerPortalOrder.findUnique({ where: { id } });
    if (!portalOrder) return res.status(404).json({ error: 'Order not found.' });

    const now = new Date();
    const data = { status };
    if (['ORDER_RECEIVED', 'WAITING_FOR_DISPATCH', 'ON_PRODUCTION', 'COURIER_SCHEDULED'].includes(status) && !portalOrder.orderReceivedAt) {
      data.orderReceivedAt = now;
    }
    if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(status)) {
      data.outForDeliveryAt = now;
    }
    if (status === 'DELIVERED') {
      data.deliveredAt = now;
    }
    if (transporterName !== undefined) data.transporterName = transporterName ? String(transporterName).trim() : null;
    if (vehicleNo !== undefined) data.vehicleNo = vehicleNo ? String(vehicleNo).trim() : null;
    if (lrNo !== undefined) data.lrNo = lrNo ? String(lrNo).trim() : null;
    if (ewayBillNo !== undefined) data.ewayBillNo = ewayBillNo ? String(ewayBillNo).trim() : null;
    if (allocatedLotNo !== undefined) data.allocatedLotNo = allocatedLotNo ? String(allocatedLotNo).trim() : null;
    if (deliveryMode !== undefined && deliveryMode) data.deliveryMode = String(deliveryMode).trim();
    if (deliveryAddress !== undefined) data.deliveryAddress = deliveryAddress ? String(deliveryAddress) : portalOrder.deliveryAddress;
    if (billToAddress !== undefined) data.billToAddress = billToAddress ? String(billToAddress) : portalOrder.billToAddress;
    const parsedExpDate = parseOptionalDate(expectedDeliveryDate);
    if (parsedExpDate) data.expectedDeliveryDate = parsedExpDate;

    const updated = await prisma.customerPortalOrder.update({
      where: { id },
      data,
      include: { items: true, customer: true }
    });

    if (portalOrder.erpSalesOrderId) {
      const erpStatus = status === 'DELIVERED'
        ? 'Delivered'
        : (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(status)
            ? 'Ready for Shipment'
            : (status === 'ON_PRODUCTION'
                ? 'Shortage (Production Required)'
                : (status === 'CANCELLED' ? 'Cancelled' : 'Confirmed')));
      const erpData = { status: erpStatus };
      if (data.transporterName !== undefined) erpData.transporterName = data.transporterName;
      if (data.vehicleNo !== undefined) erpData.vehicleNo = data.vehicleNo;
      if (data.lrNo !== undefined) erpData.lrNo = data.lrNo;
      if (data.ewayBillNo !== undefined) erpData.ewayBillNo = data.ewayBillNo;
      if (data.deliveryMode !== undefined) erpData.shippingMethod = data.deliveryMode;
      if (parsedExpDate) erpData.deliveryDate = parsedExpDate;
      await prisma.customerOrder.update({
        where: { id: portalOrder.erpSalesOrderId },
        data: erpData
      }).catch(() => {});
    }

    await emitModuleEvent({
      req,
      action: 'PORTAL_ORDER_STATUS_CHANGE',
      tableName: 'CustomerPortalOrder',
      recordId: id,
      oldValue: { status: portalOrder.status },
      newValue: { status, transporterName: data.transporterName, vehicleNo: data.vehicleNo, lrNo: data.lrNo, allocatedLotNo: data.allocatedLotNo },
      notificationType: 'CUSTOMER_PORTAL_STATUS_UPDATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: id,
      message: `Portal Order ${updated.orderNumber} status updated to ${status.replace(/_/g, ' ')}.`,
      metadata: { orderNumber: updated.orderNumber, orderNo: updated.orderNumber, status },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function raiseInvoiceAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Order not found.' });
    if (portalOrder.erpInvoiceId) {
      return res.status(400).json({ error: 'Tax Invoice has already been raised for this order.' });
    }
    if (!portalOrder.erpSalesOrderId) {
      return res.status(400).json({ error: 'Please convert the accepted quotation to a Sales Order first.' });
    }

    const isPaid = ['PAID', 'SUCCESS'].includes(portalOrder.paymentStatus);

    const updated = await prisma.$transaction(async (tx) => {
      const referenceNo = await generateErpReferenceNo(tx);
      let docNo = referenceNo;
      try {
        const seq = await documentSeriesService.getNextDocumentNumber('Invoice', tx);
        if (seq?.docNo) docNo = seq.docNo;
      } catch (_) {}

      const erpInvoice = await tx.customerOrder.create({
        data: {
          referenceNo,
          docNo,
          documentSeries: 'INVOICE',
          sourceOrderId: portalOrder.erpSalesOrderId,
          customerId: portalOrder.customerId,
          type: 'Invoice',
          deliveryDate: portalOrder.deliveredAt || new Date(),
          deliveryAddress: portalOrder.deliveryAddress,
          quotationNote: `Tax Invoice for Customer Portal Order ${portalOrder.orderNumber}`,
          internalNote: `Customer Side Portal Order (${portalOrder.orderNumber})`,
          status: 'Delivered',
          orderMode: 'CUSTOMER_PORTAL',
          orderSource: 'CUSTOMER_PORTAL',
          customerName: portalOrder.customer?.name,
          customerPhone: portalOrder.customer?.phone,
          totalSubtotal: portalOrder.subtotal,
          discountValue: portalOrder.discountAmount,
          packingCharges: portalOrder.packingCharges,
          packingGst: Number(portalOrder.packingGstRate || 0) > 0,
          freight: portalOrder.deliveryCharges,
          freightGst: Number(portalOrder.deliveryGstRate || 0) > 0,
          otherCharges: portalOrder.otherCharges,
          collectTax: Number(portalOrder.gstAmount || 0) > 0,
          taxType: portalOrder.isInterState ? 'IGST' : 'CGST_SGST',
          cgst: portalOrder.cgstAmount,
          sgst: portalOrder.sgstAmount,
          igst: portalOrder.igstAmount,
          roundOff: portalOrder.roundOff,
          grandTotal: portalOrder.grandTotal,
          paymentStatus: isPaid ? 'PAID' : 'UNPAID',
          amountPaid: isPaid ? (Number(portalOrder.paidAmount || 0) || Number(portalOrder.grandTotal || 0)) : portalOrder.paidAmount,
          paymentMode: portalOrder.paymentMethod,
          paymentTerms: isPaid ? 'PAID' : undefined,
          createdBy: req.user.id,
          items: {
            create: portalOrder.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              itemType: 'PRODUCT',
              quantity: it.quantity,
              invoicedQty: it.quantity,
              unitPrice: it.unitPrice,
              discount: Number(((Number(it.quantity) * Number(it.unitPrice)) * (Number(it.discountPercent) / 100)).toFixed(2)),
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              subtotal: it.taxableAmount,
              cost: 0,
              profit: it.taxableAmount,
              deliveryDate: portalOrder.deliveredAt || new Date()
            }))
          }
        }
      });

      await tx.customerOrder.update({
        where: { id: portalOrder.erpSalesOrderId },
        data: { status: 'Delivered' }
      }).catch(() => {});

      return tx.customerPortalOrder.update({
        where: { id: portalOrder.id },
        data: {
          status: 'INVOICED',
          erpInvoiceId: erpInvoice.id,
          deliveredAt: portalOrder.deliveredAt || new Date(),
          invoicedAt: new Date()
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'RAISE_PORTAL_INVOICE',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNo: updated.orderNo, status: updated.status, erpInvoiceId: updated.erpInvoiceId },
      notificationType: 'CUSTOMER_PORTAL_INVOICE_RAISED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Invoice raised for Customer Portal Order ${updated.orderNo || updated.id}.`,
      metadata: { orderNo: updated.orderNo, erpInvoiceId: updated.erpInvoiceId },
    });

    const finalUpdated = isPaid
      ? (await generateAndAttachPaymentInvoice(updated, null, [updated.erpSalesOrderId, updated.erpInvoiceId])) || updated
      : updated;

    res.status(201).json({
      ...finalUpdated,
      paymentInvoice: buildPublicPaymentInvoiceMeta(finalUpdated, { isAdmin: true })
    });
  } catch (err) {
    next(err);
  }
}

async function getPortalOrderAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    await ensureCashfreePaymentSchema();
    const { id } = req.params;
    const order = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true, customerType: true } },
        portalAccount: { select: { id: true, username: true } },
        items: {
          include: {
            product: { select: { id: true, code: true, name: true, productName: true, sku: true, salePrice: true, cgst: true, sgst: true, igst: true, unitId: true, currentStock: true } }
          }
        }
      }
    });
    if (!order) return res.status(404).json({ error: 'Customer portal order not found.' });

    const latestPayment = prisma.customerPortalPayment?.findFirst
      ? await prisma.customerPortalPayment.findFirst({
          where: { portalOrderId: id },
          orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            gateway: true,
            gatewayEnv: true,
            cashfreeOrderId: true,
            cfOrderId: true,
            cfPaymentId: true,
            bankReference: true,
            paymentGroup: true,
            paymentMethod: true,
            methodSummary: true,
            expectedAmount: true,
            paidAmount: true,
            status: true,
            webhookVerified: true,
            verifiedBy: true,
            verifiedByName: true,
            paidAt: true,
            failureReason: true
          }
        }).catch(() => null)
      : null;

    await ensureShipmentTrackingSchema(prisma).catch(() => {});
    const trackingRows = await fetchTrackingByOrderIds(
      prisma,
      [order.erpInvoiceId, order.erpSalesOrderId, order.erpQuotationId].filter(Boolean),
      [id]
    ).catch(() => []);
    const shipmentTracking = trackingRows[0] || null;
    const effectiveStatus = resolveEffectiveOrderStatus({
      status: order.status,
      shipmentTracking,
      expectedDeliveryDate: order.expectedDeliveryDate
    });

    res.json({
      ...order,
      baseStatus: order.status,
      status: effectiveStatus,
      shipmentTracking,
      paymentInvoice: buildPublicPaymentInvoiceMeta(order, { isAdmin: true }),
      paymentLocked: Boolean(order.paymentLocked || isPaidPaymentStatus(order.paymentStatus)),
      latestPayment
    });
  } catch (err) {
    next(err);
  }
}

async function syncFromSalesOrderAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const {
      erpOrderId,
      orderMode = 'QUOTATION',
      subtotal,
      discountAmount = 0,
      cgstAmount = 0,
      sgstAmount = 0,
      igstAmount = 0,
      totalTax,
      packingCharges = 0,
      packingGstRate = 0,
      deliveryCharges = 0,
      deliveryGstRate = 0,
      otherCharges = 0,
      isInterState = false,
      roundOff = 0,
      grandTotal,
      adminQuotationNote,
      deliveryDate,
      shippingMethod,
      billToAddress,
      shipToAddress,
      transporterName,
      vehicleNo,
      lrNo,
      ewayBillNo,
      allocatedLotNo,
      items
    } = req.body || {};

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Customer portal order not found.' });

    const mode = String(orderMode || 'QUOTATION').toUpperCase();
    const gstSum = totalTax !== undefined
      ? Number(totalTax)
      : Number(cgstAmount || 0) + Number(sgstAmount || 0) + Number(igstAmount || 0);

    const parsedDeliveryDate = parseOptionalDate(deliveryDate);
    const itemsForStock = Array.isArray(items) && items.length > 0
      ? items.filter((it) => it && it.productId)
      : portalOrder.items;
    const stockCheckMeta = await evaluateOrderStockAvailability(itemsForStock, prisma);

    const updated = await prisma.$transaction(async (tx) => {
      if (erpOrderId) {
        const isPortalPaid = ['PAID', 'SUCCESS'].includes(String(portalOrder.paymentStatus || '').toUpperCase());
        const portalPaidAmt = Number(portalOrder.paidAmount || 0);
        const erpUpdateData = { orderSource: 'CUSTOMER_PORTAL' };
        if (isPortalPaid || portalPaidAmt > 0) {
          const finalTotal = Number(grandTotal !== undefined ? grandTotal : portalOrder.grandTotal || 0);
          erpUpdateData.paymentStatus = isPortalPaid ? 'PAID' : 'PARTIALLY_PAID';
          erpUpdateData.amountPaid = portalPaidAmt > 0 ? portalPaidAmt : finalTotal;
          erpUpdateData.paymentTerms = isPortalPaid ? 'PAID' : 'Advance Received';
          erpUpdateData.paymentMode = portalOrder.paymentMethod || portalOrder.paymentChannel || 'Cashfree';
        }
        await tx.customerOrder.update({
          where: { id: erpOrderId },
          data: erpUpdateData
        }).catch(() => {});
      }

      if (mode === 'STANDARD' && portalOrder.erpQuotationId) {
        await tx.customerOrder.update({
          where: { id: portalOrder.erpQuotationId },
          data: { status: 'Converted', orderSource: 'CUSTOMER_PORTAL' }
        }).catch(() => {});
      } else if (mode === 'INVOICE' && portalOrder.erpSalesOrderId) {
        await tx.customerOrder.update({
          where: { id: portalOrder.erpSalesOrderId },
          data: { status: 'Invoiced', orderSource: 'CUSTOMER_PORTAL' }
        }).catch(() => {});
      }

      if (Array.isArray(items) && items.length > 0) {
        await tx.customerPortalOrderItem.deleteMany({ where: { portalOrderId: id } });
        const validProductItems = items.filter((it) => it.productId);
        if (validProductItems.length > 0) {
          await tx.customerPortalOrderItem.createMany({
            data: validProductItems.map((it) => {
              const existingItem = portalOrder.items.find((ei) => ei.productId === it.productId);
              const qty = Math.max(0.001, Number(it.quantity || 1));
              const unitPrice = Math.max(0, Number(it.unitPrice || 0));
              const discPct = Math.max(0, Number(it.discountPercent || 0));
              const gstRate = Math.max(0, Number(it.gstRate ?? 0));
              const taxable = Number((qty * unitPrice * (1 - discPct / 100)).toFixed(2));
              const gstAmt = Number((taxable * (gstRate / 100)).toFixed(2));
              return {
                portalOrderId: id,
                productId: it.productId,
                productCode: it.productCode || existingItem?.productCode || null,
                productName: it.productName || existingItem?.productName || 'Product',
                sku: existingItem?.sku || null,
                hsnCode: it.hsnCode || existingItem?.hsnCode || null,
                uomName: it.uomName || existingItem?.uomName || 'pcs',
                imageUrl: existingItem?.imageUrl || null,
                quantity: qty,
                unitPrice,
                discountPercent: discPct,
                gstRate,
                taxableAmount: taxable,
                gstAmount: gstAmt,
                lineTotal: Number((taxable + gstAmt).toFixed(2))
              };
            })
          });
        }
      }

      const nextData = {
        subtotal: subtotal !== undefined ? Number(subtotal) : portalOrder.subtotal,
        discountAmount: Number(discountAmount || 0),
        cgstAmount: Number(cgstAmount || 0),
        sgstAmount: Number(sgstAmount || 0),
        igstAmount: Number(igstAmount || 0),
        gstAmount: gstSum,
        packingCharges: Number(packingCharges || 0),
        packingGstRate: Number(packingGstRate || 0),
        deliveryCharges: Number(deliveryCharges || 0),
        deliveryGstRate: Number(deliveryGstRate || 0),
        otherCharges: Number(otherCharges || 0),
        isInterState: Boolean(isInterState),
        roundOff: Number(roundOff || 0),
        grandTotal: grandTotal !== undefined ? Number(grandTotal) : portalOrder.grandTotal,
        adminQuotationNote: adminQuotationNote !== undefined ? adminQuotationNote : portalOrder.adminQuotationNote,
        stockCheckMeta
      };
      if (parsedDeliveryDate) nextData.expectedDeliveryDate = parsedDeliveryDate;
      if (shippingMethod) nextData.deliveryMode = String(shippingMethod).trim();
      if (billToAddress !== undefined && billToAddress !== '') nextData.billToAddress = String(billToAddress);
      if (shipToAddress !== undefined && shipToAddress !== '') nextData.deliveryAddress = String(shipToAddress);
      if (transporterName !== undefined && transporterName !== '') nextData.transporterName = String(transporterName).trim();
      if (vehicleNo !== undefined && vehicleNo !== '') nextData.vehicleNo = String(vehicleNo).trim();
      if (lrNo !== undefined && lrNo !== '') nextData.lrNo = String(lrNo).trim();
      if (ewayBillNo !== undefined && ewayBillNo !== '') nextData.ewayBillNo = String(ewayBillNo).trim();
      if (allocatedLotNo !== undefined && allocatedLotNo !== '') nextData.allocatedLotNo = String(allocatedLotNo).trim();

      const preserveAdvancedStatuses = ['OUT_FOR_DELIVERY', 'DISPATCHED', 'DELIVERED', 'INVOICED'];

      if (mode === 'QUOTATION') {
        nextData.status = 'QUOTATION_SENT';
        if (erpOrderId) nextData.erpQuotationId = erpOrderId;
        nextData.quotationSentAt = new Date();
      } else if (mode === 'STANDARD' || mode === 'SALES_ORDER') {
        // Order Received -> automatic live stock check:
        // all products available => WAITING_FOR_DISPATCH, any shortage => ON_PRODUCTION
        const now = new Date();
        if (!portalOrder.orderReceivedAt) nextData.orderReceivedAt = now;
        nextData.salesOrderRaisedAt = now;
        if (erpOrderId) nextData.erpSalesOrderId = erpOrderId;
        if (!preserveAdvancedStatuses.includes(portalOrder.status)) {
          nextData.status = stockCheckMeta.nextSuggestedStatus;
        }
      } else if (mode === 'INVOICE') {
        if (erpOrderId) nextData.erpInvoiceId = erpOrderId;
        nextData.invoicedAt = new Date();
        // Do NOT mark delivered prematurely when invoicing before dispatch!
        if (portalOrder.status === 'DELIVERED' || portalOrder.status === 'INVOICED') {
          nextData.status = 'INVOICED';
        }
      }

      return tx.customerPortalOrder.update({
        where: { id },
        data: nextData,
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'SYNC_PORTAL_FROM_ERP',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNumber: updated.orderNumber, status: updated.status, grandTotal: updated.grandTotal, erpOrderId, stockCheckMeta },
      notificationType: 'CUSTOMER_PORTAL_STATUS_UPDATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Portal Order ${updated.orderNumber} synced from ERP → ${String(updated.status || portalOrder.status || '').replace(/_/g, ' ')}.`,
      metadata: { orderNumber: updated.orderNumber, orderNo: updated.orderNumber, erpOrderId, status: updated.status },
    });

    const finalUpdated = isPaidPaymentStatus(updated.paymentStatus)
      ? (await generateAndAttachPaymentInvoice(updated, null, [erpOrderId, updated.erpSalesOrderId, updated.erpInvoiceId])) || updated
      : updated;

    res.json({
      ...finalUpdated,
      paymentInvoice: buildPublicPaymentInvoiceMeta(finalUpdated, { isAdmin: true })
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Streams the archived locked Payment Invoice PDF for a PAID portal order.
 * Lazily generates & archives the PDF on first download if missing.
 */
async function streamPaymentInvoicePdf(req, res, order) {
  if (!order) {
    return res.status(404).json({ error: 'Order not found.' });
  }
  if (!isPaidPaymentStatus(order.paymentStatus) && !order.paymentLocked) {
    return res.status(409).json({
      error: 'Payment Invoice PDF is only available after the order is verified PAID.',
      code: 'PAYMENT_NOT_PAID'
    });
  }
  const enriched = await generateAndAttachPaymentInvoice(order);
  const invMeta = enriched?.paymentMeta?.paymentInvoice;
  if (!invMeta?.url) {
    return res.status(500).json({ error: 'Unable to generate Payment Invoice PDF right now.' });
  }
  const safeAbs = resolveSafePaymentInvoicePath(invMeta.url);
  if (!safeAbs || !require('fs').existsSync(safeAbs)) {
    return res.status(404).json({ error: 'Archived Payment Invoice PDF not found on disk.' });
  }
  const safeDownloadName = String(invMeta.filename || `${order.orderNumber}-payment-invoice.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.sendFile(safeAbs);
}

async function downloadMyPaymentInvoicePdf(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId },
      include: { items: true, customer: true }
    });
    return await streamPaymentInvoicePdf(req, res, order);
  } catch (err) {
    next(err);
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Customer-authenticated endpoint returning the official ERP Tax Invoice payload
 * strictly when an order belongs to the signed-in customer AND has been converted
 * into a non-deleted ERP Invoice (NEVER allowed for Sales Orders, Quotations, or POS).
 */
async function getMyTaxInvoiceData(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const rawId = String(req.params.id || '').trim();
    const customerId = req.customerPortal?.customerId;
    if (!customerId) {
      return res.status(401).json({ error: 'Customer portal authentication required.' });
    }
    if (!rawId) {
      return res.status(400).json({ error: 'Order identifier is required.' });
    }

    let targetErpInvoiceId = null;

    if (rawId.startsWith('erp-')) {
      const stripped = rawId.slice(4);
      if (!UUID_PATTERN.test(stripped)) {
        return res.status(400).json({ error: 'Invalid invoice identifier.' });
      }
      targetErpInvoiceId = stripped;
    } else {
      if (!UUID_PATTERN.test(rawId)) {
        return res.status(400).json({ error: 'Invalid order identifier.' });
      }
      const portalOrder = await prisma.customerPortalOrder.findFirst({
        where: { id: rawId, customerId },
        select: { id: true, orderNumber: true, erpInvoiceId: true, erpSalesOrderId: true }
      });
      if (!portalOrder) {
        return res.status(404).json({ error: 'Order not found.' });
      }
      targetErpInvoiceId = portalOrder.erpInvoiceId || null;
      if (!targetErpInvoiceId && portalOrder.erpSalesOrderId) {
        const childInvoice = await prisma.customerOrder.findFirst({
          where: {
            sourceOrderId: portalOrder.erpSalesOrderId,
            customerId,
            deletedAt: null,
            type: 'Invoice'
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true }
        });
        targetErpInvoiceId = childInvoice?.id || null;
      }
      if (!targetErpInvoiceId) {
        return res.status(403).json({
          error: 'Tax Invoice is available only after this order is converted into an Invoice.',
          code: 'INVOICE_NOT_GENERATED'
        });
      }
    }

    const erpOrder = await prisma.customerOrder.findFirst({
      where: {
        id: targetErpInvoiceId,
        customerId,
        deletedAt: null
      },
      include: {
        customer: true,
        items: {
          include: {
            product: {
              include: {
                unit: true,
                category: true,
                subcategory: true
              }
            },
            rawMaterial: {
              include: {
                category: true
              }
            },
            batchAllocations: true
          }
        },
        deliveries: true,
        creator: {
          select: { id: true, name: true, role: true }
        }
      }
    });

    if (!erpOrder) {
      return res.status(404).json({ error: 'Tax Invoice not found for this account.' });
    }

    if (String(erpOrder.type || '').trim().toLowerCase() !== 'invoice') {
      return res.status(403).json({
        error: 'Tax Invoice is available only after the order is converted into an Invoice.',
        code: 'NOT_AN_INVOICE'
      });
    }

    let company = null;
    try {
      if (prisma.companyDetails?.findFirst) {
        company = await prisma.companyDetails.findFirst({
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }]
        });
      }
    } catch (_) {
      company = null;
    }
    const taxSettings = await getTaxSettingsData().catch(() => ({}));

    const mergedSettings = {
      companyName: company?.companyName || taxSettings?.companyName || 'VITTA INDUSTRIES',
      companyAddress: company?.companyAddress || taxSettings?.companyAddress || 'Factory / Registered Office Address',
      companyGstin: company?.companyGstin || taxSettings?.companyGstin || '',
      companyPan: company?.companyPan || taxSettings?.companyPan || '',
      companyMobile: company?.companyMobile || taxSettings?.companyMobile || '',
      companyEmail: company?.email || company?.companyEmail || taxSettings?.email || taxSettings?.companyEmail || '',
      stateCode: company?.stateCode || taxSettings?.stateCode || '33',
      logoUrl: company?.logoUrl || taxSettings?.logoUrl || '',
      bankName: company?.bankName || taxSettings?.bankName || '',
      bankAccountNo: company?.bankAccountNo || company?.bankAccountNumber || taxSettings?.bankAccountNo || '',
      bankIfsc: company?.bankIfsc || company?.bankIfscCode || taxSettings?.bankIfsc || '',
      bankBranch: company?.bankBranch || taxSettings?.bankBranch || '',
      termsAndConditions: company?.termsAndConditions || company?.invoiceTerms || taxSettings?.termsAndConditions || taxSettings?.invoiceTerms || undefined,
      invoiceTerms: company?.invoiceTerms || company?.termsAndConditions || taxSettings?.invoiceTerms || taxSettings?.termsAndConditions || undefined
    };

    // Extract ONLY safe structured invoice metadata tags needed by the official Tax Invoice PDF
    // (mirroring GET /api/orders/:id hydration without ever exposing raw internalNote/staff comments).
    const safeOrder = { ...erpOrder };
    const rawInternalNote = String(erpOrder.internalNote || '');
    let parsedAnc = null;
    if (rawInternalNote.includes('[[ANCILLARY_TAX_CODES:')) {
      const ancMatch = rawInternalNote.match(/\[\[ANCILLARY_TAX_CODES:(.*?)\]\]/s);
      if (ancMatch && ancMatch[1]) {
        try {
          const parsed = JSON.parse(ancMatch[1]);
          if (parsed && typeof parsed === 'object') {
            parsedAnc = parsed;
          }
        } catch (_) {}
      }
    }
    const buyerStateCode = String(erpOrder.placeOfSupply || erpOrder.buyerStateCode || (erpOrder.customer?.gstin ? String(erpOrder.customer.gstin).slice(0, 2) : '') || '33');
    const sellerStateCode = String(erpOrder.sellerStateCode || mergedSettings.stateCode || '33');
    const isInterStateInvoice =
      sellerStateCode !== buyerStateCode ||
      erpOrder.taxType === 'Inter-State' ||
      erpOrder.taxType === 'INTER_STATE' ||
      (Number(erpOrder.igst || 0) > 0 && Number(erpOrder.cgst || 0) === 0);
    const defaultAncTaxCode = isInterStateInvoice ? 'IGST18' : 'SCG18';

    const freightTaxCode = parsedAnc?.freightTaxCode || (erpOrder.freightGst ? defaultAncTaxCode : 'EXEMPT');
    const loadingTaxCode = parsedAnc?.loadingTaxCode || (erpOrder.loadingGst ? defaultAncTaxCode : 'EXEMPT');
    const packingTaxCode = parsedAnc?.packingTaxCode || (erpOrder.packingGst ? defaultAncTaxCode : 'EXEMPT');
    const otherTaxCode = parsedAnc?.otherTaxCode || (erpOrder.otherGst ? defaultAncTaxCode : 'EXEMPT');

    safeOrder.freightTaxCode = freightTaxCode;
    safeOrder.loadingTaxCode = loadingTaxCode;
    safeOrder.packingTaxCode = packingTaxCode;
    safeOrder.otherTaxCode = otherTaxCode;
    safeOrder.ancillaryTaxCodes = {
      ...(parsedAnc || {}),
      freightTaxCode,
      loadingTaxCode,
      packingTaxCode,
      otherTaxCode
    };

    if (rawInternalNote.includes('[[PAYMENT_DETAILS:')) {
      const payMatch = rawInternalNote.match(/\[\[PAYMENT_DETAILS:(.*?)\]\]/s);
      if (payMatch && payMatch[1]) {
        try {
          const parsedPay = JSON.parse(payMatch[1]);
          if (parsedPay && typeof parsedPay === 'object') {
            safeOrder.paymentDetails = parsedPay;
          }
        } catch (_) {}
      }
    }
    if (rawInternalNote.includes('[[TERMS_AND_CONDITIONS:')) {
      const termsMatch = rawInternalNote.match(/\[\[TERMS_AND_CONDITIONS:(.*?)\]\]/s);
      if (termsMatch && termsMatch[1]) {
        try {
          safeOrder.termsAndConditions = decodeURIComponent(termsMatch[1]);
        } catch (_) {
          safeOrder.termsAndConditions = termsMatch[1];
        }
      }
    }
    delete safeOrder.internalNote;

    res.setHeader('Cache-Control', 'no-store');
    return res.json({ order: safeOrder, companyDetails: mergedSettings });
  } catch (err) {
    next(err);
  }
}

async function downloadPaymentInvoicePdfAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const order = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    return await streamPaymentInvoicePdf(req, res, order);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  // Customer Portal Endpoints
  portalLogin,
  getPortalProfile,
  getPortalCatalog,
  ratePortalProduct,
  getMyWishlist,
  toggleWishlistItem,
  removeWishlistItem,
  createPortalOrder,
  initiateOnlineCheckout,
  verifyOnlineCheckout,
  listMyPortalOrders,
  respondToQuotation,
  initiatePortalPayment,
  verifyPortalPayment,
  downloadMyPaymentInvoicePdf,
  getMyTaxInvoiceData,
  getPaymentConfig,
  connectPortalStream,
  listMyPortalPayments,
  handleCashfreeWebhook,

  // Admin ERP Endpoints
  listPortalAccountsAdmin,
  createOrUpdatePortalAccountAdmin,
  togglePortalAccountAdmin,
  getPendingPortalOrderAlertsAdmin,
  listPortalOrdersAdmin,
  getPortalOrderAdmin,
  getPortalOrderPaymentsAdmin,
  downloadPaymentInvoicePdfAdmin,
  syncFromSalesOrderAdmin,
  sendQuotationAdmin,
  convertToSalesOrderAdmin,
  updateManualPaymentAdmin,
  updatePortalOrderStatusAdmin,
  raiseInvoiceAdmin,

  // Pure helpers (for unit tests)
  DELIVERY_MODES,
  PAYMENT_UNLOCKED_STATUSES,
  PACKING_DELIVERY_RATE,
  PACKING_GST_RATE,
  getCustomerCodePrefix,
  buildPortalOrderPrefix,
  computePortalFinancials,
  buildBillingBreakdown,
  sanitizeOrderForCustomer,
  evaluateOrderStockAvailability,
  parseOptionalDate,
  isDeliveredOrInvoicedErpOrder,
  buildCustomerOrderedBeforeMap,
  compareByCustomerHistoryThenPopularity,
  preparePortalOrderDraft,
  finalizePaidCheckoutIntentAtomic
};
