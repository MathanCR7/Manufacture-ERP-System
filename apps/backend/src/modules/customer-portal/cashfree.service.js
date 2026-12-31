const crypto = require('crypto');
const axios = require('axios');
const env = require('../../config/env');

const CASHFREE_SUPPORTED_METHODS = ['UPI', 'QR', 'DEBIT_CARD', 'CREDIT_CARD', 'NET_BANKING'];

const SENSITIVE_KEYS_RE = /(secret|password|cvv|pin|otp|card_number|cardnumber|pan|token|authorization|signature)/i;

const getCashfreeEnv = () => (String(env.CASHFREE_ENV || 'SANDBOX').toUpperCase() === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX');

const getBaseUrl = () => (
  getCashfreeEnv() === 'PRODUCTION'
    ? 'https://api.cashfree.com/pg'
    : 'https://sandbox.cashfree.com/pg'
);

const isCashfreeConfigured = () => Boolean(
  env.CASHFREE_APP_ID &&
  String(env.CASHFREE_APP_ID).trim() !== '' &&
  env.CASHFREE_SECRET_KEY &&
  String(env.CASHFREE_SECRET_KEY).trim() !== ''
);

const getWebhookSecret = () => String(env.CASHFREE_WEBHOOK_SECRET || env.CASHFREE_SECRET_KEY || '').trim();

const toPaise = (amount) => Math.round(Number(amount || 0) * 100);

const amountsMatchExact = (a, b) => {
  const pa = toPaise(a);
  const pb = toPaise(b);
  return Number.isFinite(pa) && Number.isFinite(pb) && pa > 0 && pa === pb;
};

/**
 * Masks UPI VPA or card identifiers and strips sensitive fields before saving JSONB to PostgreSQL.
 */
function sanitizeGatewayPayload(input, depth = 0) {
  if (depth > 6 || input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input.slice(0, 25).map((item) => sanitizeGatewayPayload(item, depth + 1));
  }
  if (typeof input !== 'object') {
    return input;
  }
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (SENSITIVE_KEYS_RE.test(k)) continue;
    out[k] = sanitizeGatewayPayload(v, depth + 1);
  }
  return out;
}

/**
 * Extracts a safe human-readable summary of how the customer paid (never raw PAN/CVV).
 */
function summarizePaymentMethod(payment = {}) {
  const group = String(payment.payment_group || '').toUpperCase();
  const pm = payment.payment_method && typeof payment.payment_method === 'object' ? payment.payment_method : {};

  if (pm.upi) {
    const rawId = String(pm.upi.upi_id || '');
    const masked = rawId.includes('@')
      ? `${rawId.slice(0, Math.min(2, rawId.indexOf('@')))}***@${rawId.split('@')[1]}`
      : 'UPI';
    return {
      group: 'UPI',
      methodCode: 'CASHFREE_UPI',
      summary: rawId ? `UPI (${masked})` : 'UPI / QR'
    };
  }
  if (pm.card) {
    const network = String(pm.card.card_network || 'CARD').toUpperCase();
    const cardType = String(pm.card.card_type || '').toUpperCase().includes('CREDIT') ? 'CREDIT_CARD' : 'DEBIT_CARD';
    const rawNum = String(pm.card.card_number || '');
    const last4 = rawNum ? rawNum.replace(/[^0-9]/g, '').slice(-4) : '';
    const bank = pm.card.card_bank_name ? ` • ${String(pm.card.card_bank_name).slice(0, 24)}` : '';
    return {
      group: cardType,
      methodCode: `CASHFREE_${cardType}`,
      summary: `${network}${last4 ? ` ****${last4}` : ''}${bank}`.trim()
    };
  }
  if (pm.netbanking) {
    const bankName = String(pm.netbanking.netbanking_bank_name || pm.netbanking.netbanking_bank_code || 'NetBanking').slice(0, 40);
    return {
      group: 'NET_BANKING',
      methodCode: 'CASHFREE_NET_BANKING',
      summary: `NetBanking (${bankName})`
    };
  }
  if (pm.app) {
    const provider = String(pm.app.provider || 'Wallet / App').slice(0, 32);
    return {
      group: 'APP',
      methodCode: 'CASHFREE_APP',
      summary: provider
    };
  }
  const normalizedGroup = group || 'ONLINE';
  return {
    group: normalizedGroup,
    methodCode: `CASHFREE_${normalizedGroup.replace(/[^A-Z0-9_]/g, '') || 'ONLINE'}`,
    summary: normalizedGroup.replace(/_/g, ' ')
  };
}

function getAuthHeaders() {
  return {
    'Content-Type': 'application/json',
    'x-api-version': env.CASHFREE_API_VERSION || '2023-08-01',
    'x-client-id': String(env.CASHFREE_APP_ID).trim(),
    'x-client-secret': String(env.CASHFREE_SECRET_KEY).trim()
  };
}

function buildNotConfiguredError() {
  const err = new Error('Cashfree online payment is not configured yet. Please add CASHFREE_APP_ID and CASHFREE_SECRET_KEY in backend .env, or use Cash on Delivery / Bank Transfer.');
  err.statusCode = 503;
  err.code = 'CASHFREE_NOT_CONFIGURED';
  return err;
}

/**
 * Verifies Cashfree Webhook HMAC-SHA256 signature over timestamp + rawBody.
 * Official spec: base64(HMAC-SHA256(x-webhook-timestamp + rawBody, secretKey))
 */
function verifyWebhookSignature({ rawBody, signature, timestamp }) {
  const secret = getWebhookSecret();
  if (!secret || !rawBody || !signature || !timestamp) {
    return { valid: false, reason: 'MISSING_SIGNATURE_OR_SECRET' };
  }
  try {
    const signedPayload = `${String(timestamp)}${typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8')}`;
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(signedPayload)
      .digest('base64');
    const a = Buffer.from(expectedSig, 'utf8');
    const b = Buffer.from(String(signature).trim(), 'utf8');
    if (a.length !== b.length) {
      return { valid: false, reason: 'SIGNATURE_LENGTH_MISMATCH' };
    }
    const ok = crypto.timingSafeEqual(a, b);
    return { valid: ok, reason: ok ? null : 'SIGNATURE_MISMATCH' };
  } catch (err) {
    return { valid: false, reason: err.message || 'VERIFY_ERROR' };
  }
}

/**
 * Creates a Cashfree PG order strictly using the server-calculated amount (no convenience fee).
 */
async function createCashfreeOrder({
  orderId,
  amount,
  customerId,
  customerName,
  customerEmail,
  customerPhone,
  returnUrl,
  notifyUrl,
  orderNote
}) {
  if (!isCashfreeConfigured()) {
    throw buildNotConfiguredError();
  }

  const numericAmount = Number(Number(amount || 0).toFixed(2));
  if (!(numericAmount > 0)) {
    const err = new Error('Payable amount must be greater than zero.');
    err.statusCode = 400;
    throw err;
  }

  const cleanPhone = String(customerPhone || '').replace(/\D/g, '').slice(-10);
  const sanitizedPhone = cleanPhone.length === 10 ? cleanPhone : '9999999999';
  const sanitizedEmail = customerEmail && String(customerEmail).includes('@')
    ? String(customerEmail).trim()
    : 'customer@leonex.net';

  const orderMeta = {
    return_url: returnUrl,
    payment_methods: 'upi,cc,dc,nb,app'
  };
  if (notifyUrl && /^https:\/\//i.test(notifyUrl)) {
    orderMeta.notify_url = notifyUrl;
  }

  const payload = {
    order_id: String(orderId).slice(0, 45),
    order_amount: numericAmount,
    order_currency: 'INR',
    customer_details: {
      customer_id: String(customerId || 'CUST').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 45) || 'CUST_PORTAL',
      customer_name: String(customerName || 'Portal Customer').slice(0, 80),
      customer_email: sanitizedEmail,
      customer_phone: sanitizedPhone
    },
    order_meta: orderMeta,
    order_note: String(orderNote || `HORECA Order ${orderId}`).slice(0, 200)
  };

  try {
    const response = await axios.post(`${getBaseUrl()}/orders`, payload, {
      headers: getAuthHeaders(),
      timeout: 15000
    });

    const data = response.data || {};
    if (!data.payment_session_id) {
      throw new Error('Cashfree did not return a payment_session_id.');
    }

    return {
      configured: true,
      mode: getCashfreeEnv(),
      env: getCashfreeEnv(),
      cashfreeOrderId: data.order_id || payload.order_id,
      paymentSessionId: data.payment_session_id,
      cfOrderId: data.cf_order_id ? String(data.cf_order_id) : null,
      orderAmount: numericAmount,
      orderCurrency: data.order_currency || 'INR',
      supportedMethods: CASHFREE_SUPPORTED_METHODS,
      raw: sanitizeGatewayPayload(data)
    };
  } catch (err) {
    if (err.statusCode) throw err;
    const cfMsg = err?.response?.data?.message || err.message || 'Cashfree API error';
    const out = new Error(`Cashfree order creation failed: ${cfMsg}`);
    out.statusCode = 502;
    throw out;
  }
}

/**
 * Verifies a Cashfree order and its payment attempts via Cashfree PG REST APIs.
 * Marks paid ONLY when order_status === 'PAID' AND exact amount matches expectedAmount (if provided).
 */
async function verifyCashfreeOrder(cashfreeOrderId, expectedAmount = null) {
  if (!isCashfreeConfigured()) {
    throw buildNotConfiguredError();
  }
  if (!cashfreeOrderId) {
    const err = new Error('cashfreeOrderId is required for verification.');
    err.statusCode = 400;
    throw err;
  }

  try {
    let paymentsFetchFailed = false;
    const [orderRes, paymentsRes] = await Promise.all([
      axios.get(`${getBaseUrl()}/orders/${encodeURIComponent(cashfreeOrderId)}`, {
        headers: getAuthHeaders(),
        timeout: 15000
      }),
      axios.get(`${getBaseUrl()}/orders/${encodeURIComponent(cashfreeOrderId)}/payments`, {
        headers: getAuthHeaders(),
        timeout: 15000
      }).catch(() => {
        paymentsFetchFailed = true;
        return { data: [] };
      })
    ]);

    const orderData = orderRes.data || {};
    const paymentsList = Array.isArray(paymentsRes.data) ? paymentsRes.data : [];
    const successPayment = paymentsList.find(
      (p) => String(p?.payment_status || '').toUpperCase() === 'SUCCESS' && Boolean(p?.cf_payment_id)
    );
    const latestPayment = successPayment || paymentsList[0] || null;

    const orderStatus = String(orderData.order_status || 'ACTIVE').toUpperCase();
    const reportedAmount = successPayment?.payment_amount ?? orderData.order_amount ?? 0;
    const hasVerifiedPaymentId = Boolean(successPayment?.cf_payment_id);
    const statusIsPaid = orderStatus === 'PAID' && hasVerifiedPaymentId && !paymentsFetchFailed;
    const amountMismatch = expectedAmount !== null && statusIsPaid && !amountsMatchExact(reportedAmount, expectedAmount);

    const methodInfo = summarizePaymentMethod(latestPayment || {});
    const gatewayFee = successPayment?.payment_gateway_details?.gateway_service_charge ?? successPayment?.service_charge ?? null;
    const gatewayTax = successPayment?.payment_gateway_details?.gateway_service_tax ?? successPayment?.service_tax ?? null;
    const settlementAmount = successPayment?.payment_gateway_details?.gateway_settlement_amount ?? null;

    return {
      configured: true,
      env: getCashfreeEnv(),
      paid: statusIsPaid && !amountMismatch,
      pendingPaymentId: orderStatus === 'PAID' && (!hasVerifiedPaymentId || paymentsFetchFailed),
      amountMismatch,
      expectedAmount: expectedAmount !== null ? Number(Number(expectedAmount).toFixed(2)) : null,
      orderStatus,
      cfOrderId: orderData.cf_order_id ? String(orderData.cf_order_id) : null,
      cfPaymentId: successPayment?.cf_payment_id ? String(successPayment.cf_payment_id) : null,
      bankReference: successPayment?.bank_reference ? String(successPayment.bank_reference) : null,
      paymentGroup: methodInfo.group,
      paymentMethod: methodInfo.methodCode,
      methodSummary: methodInfo.summary,
      paymentAmount: Number(Number(reportedAmount || 0).toFixed(2)),
      paymentTime: successPayment?.payment_time || null,
      gatewayFee: gatewayFee !== null && gatewayFee !== undefined ? Number(gatewayFee) : null,
      gatewayTax: gatewayTax !== null && gatewayTax !== undefined ? Number(gatewayTax) : null,
      netSettlementAmount: settlementAmount !== null && settlementAmount !== undefined ? Number(settlementAmount) : null,
      failureCode: latestPayment?.error_details?.error_code || null,
      failureReason: latestPayment?.error_details?.error_description || latestPayment?.payment_message || null,
      latestPaymentStatus: latestPayment?.payment_status ? String(latestPayment.payment_status).toUpperCase() : null,
      raw: sanitizeGatewayPayload({ order: orderData, payment: latestPayment })
    };
  } catch (err) {
    if (err.statusCode) throw err;
    const cfMsg = err?.response?.data?.message || err.message || 'Cashfree verification failed';
    const out = new Error(`Cashfree verification error: ${cfMsg}`);
    out.statusCode = 502;
    throw out;
  }
}

module.exports = {
  CASHFREE_SUPPORTED_METHODS,
  getCashfreeEnv,
  getBaseUrl,
  isCashfreeConfigured,
  toPaise,
  amountsMatchExact,
  sanitizeGatewayPayload,
  summarizePaymentMethod,
  verifyWebhookSignature,
  createCashfreeOrder,
  verifyCashfreeOrder
};
