/**
 * Deterministic Customer Portal shipment / delivery lifecycle stage resolver.
 *
 * Adds the intermediate stage `COURIER_SCHEDULED` ("Courier Assigned / Scheduled for Delivery")
 * between `WAITING_FOR_DISPATCH` and `OUT_FOR_DELIVERY`:
 *   - No courier details saved -> keep base status (e.g. WAITING_FOR_DISPATCH / ON_PRODUCTION)
 *   - Courier details saved & expectedDeliveryDate > today (IST) -> COURIER_SCHEDULED
 *   - Courier details saved & expectedDeliveryDate <= today (IST) -> OUT_FOR_DELIVERY
 *   - Courier details saved & no expectedDeliveryDate -> COURIER_SCHEDULED (unless already OUT_FOR_DELIVERY/DISPATCHED)
 *   - Terminal / non-active statuses (DELIVERED, INVOICED, CANCELLED, QUOTATION_REJECTED) are never altered.
 */

const TERMINAL_STATUSES = new Set([
  'DELIVERED',
  'INVOICED',
  'CANCELLED',
  'QUOTATION_REJECTED'
]);

const STAGE_LABELS = {
  ORDER_PLACED: 'Order Placed',
  REQUESTED: 'Order Placed',
  ORDER_RECEIVED: 'Order Received',
  WAITING_FOR_DISPATCH: 'Waiting for Dispatch',
  ON_PRODUCTION: 'Order is on Production',
  SALES_ORDER_RAISED: 'Order Received',
  COURIER_SCHEDULED: 'Courier Assigned • Scheduled for Delivery',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DISPATCHED: 'Out for Delivery',
  DELIVERED: 'Marked as Delivered',
  INVOICED: 'Delivered & Invoiced',
  CANCELLED: 'Cancelled'
};

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST) for any Date or timestamp.
 */
function getTodayISTYmd(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    // Manual IST (+05:30) offset fallback
    const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 10);
  }
}

/**
 * Extracts YYYY-MM-DD safely from YYYY-MM-DD, DD-MM-YYYY, ISO strings, or Date objects.
 * Pure date strings (YYYY-MM-DD / DD-MM-YYYY) are never timezone-shifted.
 */
function extractYmdIST(val) {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : getTodayISTYmd(val);
  }
  const s = String(val).trim();
  if (!s) return null;
  const ymdMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
  const dmyMatch = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return getTodayISTYmd(parsed);
}

/**
 * True when minimum required courier tracking fields are present.
 */
function hasCourierDetails(tracking) {
  if (!tracking || typeof tracking !== 'object') return false;
  const company = String(tracking.courierCompany || tracking.courier_company || '').trim();
  const awb = String(tracking.awbNumber || tracking.awb_number || '').trim();
  return Boolean(company && awb);
}

/**
 * Dynamically computes the effective customer-facing order status based on
 * stored status + courier tracking + expected delivery date (IST).
 * No cron job required: evaluates accurately at write-time and read-time.
 */
function resolveEffectiveOrderStatus({
  status,
  shipmentTracking = null,
  expectedDeliveryDate = null,
  now = new Date()
} = {}) {
  const baseStatus = String(status || 'ORDER_PLACED').trim().toUpperCase();
  if (TERMINAL_STATUSES.has(baseStatus)) return baseStatus;

  if (!hasCourierDetails(shipmentTracking)) {
    return baseStatus;
  }

  const expYmd = extractYmdIST(
    shipmentTracking?.expectedDeliveryDate ||
      shipmentTracking?.expected_delivery_date ||
      expectedDeliveryDate
  );
  const todayYmd = getTodayISTYmd(now);

  if (expYmd) {
    return todayYmd >= expYmd ? 'OUT_FOR_DELIVERY' : 'COURIER_SCHEDULED';
  }

  if (baseStatus === 'OUT_FOR_DELIVERY' || baseStatus === 'DISPATCHED') {
    return 'OUT_FOR_DELIVERY';
  }
  return 'COURIER_SCHEDULED';
}

module.exports = {
  TERMINAL_STATUSES,
  STAGE_LABELS,
  getTodayISTYmd,
  extractYmdIST,
  hasCourierDetails,
  resolveEffectiveOrderStatus
};
