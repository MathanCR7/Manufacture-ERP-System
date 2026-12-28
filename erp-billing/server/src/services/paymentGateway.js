const crypto = require('crypto');
const { recommendMandateRail } = require('../lib/gstStates');

/**
 * Payment gateway abstraction seam.
 * Currently runs in MANUAL collection mode — add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET,
 * and RAZORPAY_WEBHOOK_SECRET to .env later to activate automated UPI AutoPay / eNACH debits.
 */
function getGatewayStatus() {
  const configured = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
  return {
    provider: 'razorpay',
    configured,
    mode: configured ? 'LIVE_OR_SANDBOX' : 'MANUAL_READY',
    webhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
    supportedRails: ['UPI_AUTOPAY', 'ENACH', 'CARD_EMANDATE', 'MANUAL'],
    upiAutopayLimitRupees: 15000,
    note: configured
      ? 'Razorpay credentials detected.'
      : 'Razorpay is not connected yet. Manual payments, Credit Notes, 24h Pre-Debit alerts, and Dunning are fully active.',
  };
}

function verifyRazorpayWebhookSignature(rawBody, signatureHeader) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(String(signatureHeader), 'hex'));
  } catch {
    return false;
  }
}

async function createSubscriptionOrder({ amountPaise, currency = 'INR', receipt }) {
  const status = getGatewayStatus();
  if (!status.configured) {
    const err = new Error('Razorpay is not configured yet. Record payment manually or add RAZORPAY_KEY_ID/SECRET later.');
    err.status = 501;
    err.code = 'GATEWAY_NOT_CONFIGURED';
    throw err;
  }
  return {
    ready: true,
    provider: 'razorpay',
    recommendedRail: recommendMandateRail(amountPaise),
    amountPaise,
    currency,
    receipt,
  };
}

module.exports = {
  getGatewayStatus,
  verifyRazorpayWebhookSignature,
  createSubscriptionOrder,
  recommendMandateRail,
};
