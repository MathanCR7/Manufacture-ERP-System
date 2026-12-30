const crypto = require('crypto');
const defaultPrisma = require('../prisma');

let isTrackingEnsured = false;

const COURIER_PRESETS = [
  { name: 'DTDC', trackingUrl: 'https://www.dtdc.in/tracking.asp' },
  { name: 'BlueDart', trackingUrl: 'https://www.bluedart.com/tracking' },
  { name: 'Delhivery', trackingUrl: 'https://www.delhivery.com/tracking' },
  { name: 'India Post', trackingUrl: 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx' },
  { name: 'Professional Couriers', trackingUrl: 'https://www.tpcindia.com/' },
  { name: 'ST Courier', trackingUrl: 'https://stcourier.com/track/shipment' },
  { name: 'Trackon', trackingUrl: 'https://trackon.in/' },
  { name: 'VRL Logistics', trackingUrl: 'https://www.vrlgroup.in/track_consignment.aspx' },
  { name: 'TCI Express', trackingUrl: 'https://www.tciexpress.in/trackingdocket.aspx' },
  { name: 'Porter', trackingUrl: 'https://porter.in/' }
];

const INTERNAL_DOC_REF_RE = /\b(?:SO|INV|QT|PO|CO|SMP|PL)[-\s_#]*\d{4,}\b/gi;
function scrubInternalRefs(val) {
  if (!val) return null;
  const cleaned = String(val).replace(INTERNAL_DOC_REF_RE, '').replace(/\s{2,}/g, ' ').trim();
  return cleaned || null;
}

/**
 * Strictly allows only http:// or https:// tracking website URLs.
 */
function normalizeSafeTrackingUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const candidate = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function validateShipmentTrackingInput(body = {}) {
  const errors = [];
  const courierCompany = String(body.courierCompany ?? '').trim();
  const rawUrl = String(body.trackingUrl ?? '').trim();
  const trackingUrl = normalizeSafeTrackingUrl(rawUrl);
  const awbNumber = String(body.awbNumber ?? '').trim();
  const consignmentId = String(body.consignmentId ?? '').trim() || null;
  const referenceDocNo = String(body.referenceDocNo ?? '').trim() || null;
  const dispatchDate = String(body.dispatchDate ?? '').trim() || null;
  const rawPincode = String(body.destinationPincode ?? '').replace(/\s+/g, '').trim();
  const destinationPincode = rawPincode || null;
  const customerMobile = String(body.customerMobile ?? '').trim() || null;
  const expectedDeliveryDate = String(body.expectedDeliveryDate ?? '').trim() || null;
  const notes = String(body.notes ?? '').trim() || null;
  const shippingMethod = body.shippingMethod !== undefined ? (String(body.shippingMethod || '').trim() || null) : undefined;
  const vehicleNo = body.vehicleNo !== undefined ? (String(body.vehicleNo || '').trim() || null) : undefined;
  const ewayBillNo = body.ewayBillNo !== undefined ? (String(body.ewayBillNo || '').trim() || null) : undefined;

  if (!courierCompany) errors.push('Courier Company is required.');
  if (!rawUrl || !trackingUrl) errors.push('Valid Tracking Website URL (http/https) is required.');
  if (!awbNumber) errors.push('AWB / Tracking Number is required.');
  if (destinationPincode && !/^\d{6}$/.test(destinationPincode)) {
    errors.push('Destination Pincode must be 6 digits.');
  }
  if (customerMobile && customerMobile.replace(/[^\d]/g, '').length < 8) {
    errors.push('Customer Mobile looks invalid.');
  }

  return {
    valid: errors.length === 0,
    errors,
    data: {
      courierCompany,
      trackingUrl,
      awbNumber,
      consignmentId,
      referenceDocNo,
      dispatchDate,
      destinationPincode,
      customerMobile,
      expectedDeliveryDate,
      notes,
      ...(shippingMethod !== undefined ? { shippingMethod } : {}),
      ...(vehicleNo !== undefined ? { vehicleNo } : {}),
      ...(ewayBillNo !== undefined ? { ewayBillNo } : {})
    }
  };
}

function mapTrackingRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderId: row.order_id,
    portalOrderId: row.portal_order_id || null,
    courierCompany: row.courier_company,
    trackingUrl: normalizeSafeTrackingUrl(row.tracking_url) || row.tracking_url,
    awbNumber: row.awb_number,
    consignmentId: row.consignment_id || null,
    referenceDocNo: row.reference_doc_no || null,
    dispatchDate: row.dispatch_date || null,
    destinationPincode: row.destination_pincode || null,
    customerMobile: row.customer_mobile || null,
    expectedDeliveryDate: row.expected_delivery_date || null,
    notes: row.notes || null,
    updatedBy: row.updated_by || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null
  };
}

/**
 * Customer-safe projection: NEVER exposes internal ERP invoice/SO numbers or staff user IDs.
 */
function sanitizeTrackingForCustomer(tracking, customerOrderNumber) {
  if (!tracking) return null;
  const safeUrl = normalizeSafeTrackingUrl(tracking.trackingUrl || tracking.tracking_url);
  return {
    courierCompany: tracking.courierCompany || tracking.courier_company || '',
    trackingUrl: safeUrl,
    awbNumber: tracking.awbNumber || tracking.awb_number || '',
    consignmentId: tracking.consignmentId || tracking.consignment_id || null,
    orderNumber: customerOrderNumber || null,
    dispatchDate: tracking.dispatchDate || tracking.dispatch_date || null,
    destinationPincode: tracking.destinationPincode || tracking.destination_pincode || null,
    customerMobile: tracking.customerMobile || tracking.customer_mobile || null,
    expectedDeliveryDate: tracking.expectedDeliveryDate || tracking.expected_delivery_date || null,
    notes: scrubInternalRefs(tracking.notes),
    updatedAt: tracking.updatedAt || tracking.updated_at || null
  };
}

async function ensureShipmentTrackingSchema(prisma = defaultPrisma, force = false) {
  if (isTrackingEnsured && !force) return true;
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "shipment_tracking_details" (
        "id" TEXT NOT NULL,
        "order_id" TEXT NOT NULL,
        "portal_order_id" TEXT,
        "courier_company" TEXT NOT NULL,
        "tracking_url" TEXT NOT NULL,
        "awb_number" TEXT NOT NULL,
        "consignment_id" TEXT,
        "reference_doc_no" TEXT,
        "dispatch_date" TEXT,
        "destination_pincode" TEXT,
        "customer_mobile" TEXT,
        "expected_delivery_date" TEXT,
        "notes" TEXT,
        "updated_by" TEXT,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "shipment_tracking_details_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "shipment_tracking_details_order_id_key" UNIQUE ("order_id")
      );
    `);
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "shipment_tracking_portal_order_idx" ON "shipment_tracking_details"("portal_order_id");`
    ).catch(() => {});
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "shipment_tracking_awb_idx" ON "shipment_tracking_details"("awb_number");`
    ).catch(() => {});
    isTrackingEnsured = true;
    return true;
  } catch (err) {
    console.warn('[ensureShipmentTrackingSchema] Warning:', err?.message || err);
    return false;
  }
}

async function fetchTrackingByOrderIds(prisma, orderIds = [], portalOrderIds = []) {
  await ensureShipmentTrackingSchema(prisma);
  const cleanOrderIds = [...new Set((orderIds || []).filter(Boolean).map(String))];
  const cleanPortalIds = [...new Set((portalOrderIds || []).filter(Boolean).map(String))];
  if (cleanOrderIds.length === 0 && cleanPortalIds.length === 0) return [];

  const rows = await prisma.$queryRawUnsafe(
    `SELECT * FROM "shipment_tracking_details"
     WHERE ("order_id" = ANY($1::text[]))
        OR (CARDINALITY($2::text[]) > 0 AND "portal_order_id" = ANY($2::text[]))
     ORDER BY "updated_at" DESC`,
    cleanOrderIds,
    cleanPortalIds
  ).catch(() => []);

  return Array.isArray(rows) ? rows.map(mapTrackingRow) : [];
}

async function upsertShipmentTracking(prisma, { orderId, portalOrderId = null, payload, updatedBy = null }) {
  await ensureShipmentTrackingSchema(prisma);
  const id = crypto.randomUUID();
  const rows = await prisma.$queryRawUnsafe(
    `INSERT INTO "shipment_tracking_details" (
      "id", "order_id", "portal_order_id", "courier_company", "tracking_url",
      "awb_number", "consignment_id", "reference_doc_no", "dispatch_date",
      "destination_pincode", "customer_mobile", "expected_delivery_date",
      "notes", "updated_by", "created_at", "updated_at"
    ) VALUES (
      $1, $2, $3, $4, $5,
      $6, $7, $8, $9,
      $10, $11, $12,
      $13, $14, NOW(), NOW()
    )
    ON CONFLICT ("order_id") DO UPDATE SET
      "portal_order_id" = COALESCE(EXCLUDED."portal_order_id", "shipment_tracking_details"."portal_order_id"),
      "courier_company" = EXCLUDED."courier_company",
      "tracking_url" = EXCLUDED."tracking_url",
      "awb_number" = EXCLUDED."awb_number",
      "consignment_id" = EXCLUDED."consignment_id",
      "reference_doc_no" = EXCLUDED."reference_doc_no",
      "dispatch_date" = EXCLUDED."dispatch_date",
      "destination_pincode" = EXCLUDED."destination_pincode",
      "customer_mobile" = EXCLUDED."customer_mobile",
      "expected_delivery_date" = EXCLUDED."expected_delivery_date",
      "notes" = EXCLUDED."notes",
      "updated_by" = EXCLUDED."updated_by",
      "updated_at" = NOW()
    RETURNING *`,
    id,
    String(orderId),
    portalOrderId ? String(portalOrderId) : null,
    payload.courierCompany,
    payload.trackingUrl,
    payload.awbNumber,
    payload.consignmentId,
    payload.referenceDocNo,
    payload.dispatchDate,
    payload.destinationPincode,
    payload.customerMobile,
    payload.expectedDeliveryDate,
    payload.notes,
    updatedBy ? String(updatedBy) : null
  );
  return Array.isArray(rows) && rows[0] ? mapTrackingRow(rows[0]) : null;
}

module.exports = {
  COURIER_PRESETS,
  ensureShipmentTrackingSchema,
  normalizeSafeTrackingUrl,
  validateShipmentTrackingInput,
  mapTrackingRow,
  sanitizeTrackingForCustomer,
  fetchTrackingByOrderIds,
  upsertShipmentTracking
};
