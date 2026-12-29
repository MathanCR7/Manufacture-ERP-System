/**
 * Shared deterministic Customer Order ID generator & matcher (CP<CC><FY4><MM><SEQ4>).
 *
 * Guarantees that EVERY Sales Order, Tax Invoice, and POS order displays the
 * exact same Customer Order ID in BOTH:
 * - B2B Customer Store Portal (/customer-portal/orders, /customer-portal/track)
 * - Internal ERP Sales List & Timeline (/sales/list, /api/orders, /document-flow)
 *
 * Rules:
 * - Orders linked to a real `customer_portal_orders` row ALWAYS use its persisted `orderNumber`.
 * - Unlinked legacy ERP orders (type in Sales Order / Invoice / POS) receive a deterministic
 *   chronological `CP<CC><FY4><MM><SEQ4>` sequence per customer + Indian FY + month (IST),
 *   skipping numbers already used by that customer's real `customer_portal_orders` rows.
 * - Converted parent documents (e.g., Sales Order converted to Tax Invoice) inherit their
 *   downstream active document's Customer Order ID cleanly.
 */

const CUSTOMER_FACING_ERP_TYPES = new Set(['Sales Order', 'Invoice', 'POS']);
const CP_SEQUENCE_RE = /^(CP[A-Z]{2}\d{6})(\d{4})$/;

function getCustomerCodePrefix(customerName = 'CU') {
  const letters = String(customerName || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  if (letters.length >= 2) return letters.slice(0, 2);
  if (letters.length === 1) return `${letters}X`;
  return 'CU';
}

function buildPortalOrderPrefix(customerName = 'CU', dateInput = new Date()) {
  const d = dateInput instanceof Date && !Number.isNaN(dateInput.getTime())
    ? dateInput
    : new Date(dateInput || Date.now());
  // Convert to IST (+05:30) so financial year & month align with Indian business calendar
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  const yy = year % 100;
  const fyStart = month >= 4 ? yy : (yy + 99) % 100;
  const fyEnd = (fyStart + 1) % 100;
  const fyCode = `${String(fyStart).padStart(2, '0')}${String(fyEnd).padStart(2, '0')}`;
  const mmCode = String(month).padStart(2, '0');
  const cc = getCustomerCodePrefix(customerName);
  return `CP${cc}${fyCode}${mmCode}`;
}

function mapErpStatusLabel(order = {}) {
  const s = String(order.status || '').trim().toLowerCase();
  const t = String(order.type || '').trim().toLowerCase();
  if (t === 'invoice' || t === 'pos') return 'DELIVERED_INVOICED';
  if (s.includes('deliver')) return 'DELIVERED';
  if (s.includes('dispatch') || s.includes('out for delivery')) return 'OUT_FOR_DELIVERY';
  if (s.includes('production')) return 'ON_PRODUCTION';
  if (s.includes('waiting') || s.includes('ready')) return 'WAITING_FOR_DISPATCH';
  return 'ORDER_RECEIVED';
}

/**
 * Computes a Map<erpOrderId, { orderNumber, source, portalOrderId, portalOrder }>
 * covering both real linked portal orders and deterministic legacy ERP orders.
 */
function assignCustomerOrderNumbers({
  erpOrders = [],
  portalOrders = [],
  fallbackCustomerName = 'Customer'
} = {}) {
  const result = new Map();

  // 1. Group portal orders by customerId
  const portalByCustomer = new Map();
  const portalByErpId = new Map();
  for (const p of portalOrders || []) {
    if (!p) continue;
    const cid = String(p.customerId || '__unknown__');
    if (!portalByCustomer.has(cid)) portalByCustomer.set(cid, []);
    portalByCustomer.get(cid).push(p);

    if (p.erpQuotationId) portalByErpId.set(p.erpQuotationId, p);
    if (p.erpSalesOrderId) portalByErpId.set(p.erpSalesOrderId, p);
    if (p.erpInvoiceId) portalByErpId.set(p.erpInvoiceId, p);
  }

  // 2. Group customer-facing active ERP orders by customerId
  const erpByCustomer = new Map();
  const allErpById = new Map();
  for (const o of erpOrders || []) {
    if (!o || o.deletedAt) continue;
    allErpById.set(o.id, o);
    if (!CUSTOMER_FACING_ERP_TYPES.has(o.type)) continue;
    const cid = String(o.customerId || '__unknown__');
    if (!erpByCustomer.has(cid)) erpByCustomer.set(cid, []);
    erpByCustomer.get(cid).push(o);
  }

  // 3. Assign per customer chronologically (EXACT match with listMyPortalOrders)
  for (const [cid, custErpOrders] of erpByCustomer.entries()) {
    const custPortalOrders = portalByCustomer.get(cid) || [];
    const custErpById = new Map(custErpOrders.map((o) => [o.id, o]));

    const linkedErpIds = new Set();
    const seqByPrefix = new Map();
    for (const p of custPortalOrders) {
      if (p.erpSalesOrderId) linkedErpIds.add(p.erpSalesOrderId);
      if (p.erpInvoiceId) linkedErpIds.add(p.erpInvoiceId);
      if (p.erpQuotationId) linkedErpIds.add(p.erpQuotationId);

      const m = String(p.orderNumber || '').match(CP_SEQUENCE_RE);
      if (m) {
        const val = parseInt(m[2], 10) || 0;
        if (val > (seqByPrefix.get(m[1]) || 0)) seqByPrefix.set(m[1], val);
      }
    }

    // Track converted parent IDs inside this customer's customer-facing ERP docs
    const convertedParentIds = new Set();
    for (const o of custErpOrders) {
      if (o.sourceOrderId && custErpById.has(o.sourceOrderId)) {
        convertedParentIds.add(o.sourceOrderId);
      }
    }

    // Mark real linked portal orders first
    for (const o of custErpOrders) {
      const realPortal = portalByErpId.get(o.id);
      if (realPortal) {
        result.set(o.id, {
          orderNumber: realPortal.orderNumber,
          source: 'PORTAL',
          portalOrderId: realPortal.id,
          portalOrder: {
            id: realPortal.id,
            orderNumber: realPortal.orderNumber,
            status: realPortal.status,
            paymentStatus: realPortal.paymentStatus,
            createdAt: realPortal.createdAt,
            source: 'PORTAL'
          }
        });
      }
    }

    // Deterministic chronological assignment for unlinked leaf ERP orders
    const unlinkedLeaves = custErpOrders
      .filter((o) => !linkedErpIds.has(o.id) && !convertedParentIds.has(o.id))
      .sort((a, b) => {
        const tDiff = new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
        if (tDiff !== 0) return tDiff;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

    for (const o of unlinkedLeaves) {
      const custName = o.customer?.name || o.customerName || fallbackCustomerName;
      const prefix = buildPortalOrderPrefix(custName, o.createdAt || new Date());
      const nextSeq = (seqByPrefix.get(prefix) || 0) + 1;
      seqByPrefix.set(prefix, nextSeq);
      const orderNumber = `${prefix}${String(nextSeq).padStart(4, '0')}`;

      const entry = {
        orderNumber,
        source: 'ERP',
        portalOrderId: null,
        portalOrder: {
          id: `erp-${o.id}`,
          orderNumber,
          status: mapErpStatusLabel(o),
          paymentStatus: String(o.paymentStatus || 'UNPAID').toUpperCase(),
          createdAt: o.createdAt,
          source: 'ERP'
        }
      };
      result.set(o.id, entry);

      // Propagate back to parent SO / QT in the same chain
      let cursorParentId = o.sourceOrderId;
      let hops = 0;
      while (cursorParentId && !result.has(cursorParentId) && hops < 10) {
        result.set(cursorParentId, entry);
        const parentDoc = allErpById.get(cursorParentId);
        cursorParentId = parentDoc?.sourceOrderId || null;
        hops += 1;
      }
    }
  }

  return result;
}

module.exports = {
  CUSTOMER_FACING_ERP_TYPES,
  getCustomerCodePrefix,
  buildPortalOrderPrefix,
  assignCustomerOrderNumbers
};
