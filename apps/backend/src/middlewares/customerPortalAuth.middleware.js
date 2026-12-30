const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../database/prisma');

const DEFAULT_ALLOWED_PAYMENT_MODES = ['CASHFREE_ONLINE', 'COD', 'BANK_TRANSFER'];
const ALLOWED_MODE_SET = new Set(DEFAULT_ALLOWED_PAYMENT_MODES);

function normalizeAllowedPaymentModes(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      list = null;
    }
  }
  if (!Array.isArray(list)) return [...DEFAULT_ALLOWED_PAYMENT_MODES];
  const filtered = [...new Set(list.map((m) => String(m || '').trim().toUpperCase()).filter((m) => ALLOWED_MODE_SET.has(m)))];
  return filtered.length > 0 ? filtered : [...DEFAULT_ALLOWED_PAYMENT_MODES];
}

/**
 * Isolated JWT middleware for Customer Portal authentication.
 * Never alters or interferes with internal ERP authMiddleware or ERP user roles.
 */
const customerPortalAuth = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  let token = authHeader && authHeader.split(' ')[1];

  if (!token && req.query && req.query.portalToken) {
    token = req.query.portalToken;
  }

  if (!token) {
    return res.status(401).json({ error: 'Customer portal session expired or missing. Please sign in.' });
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (!decoded || decoded.scope !== 'CUSTOMER_PORTAL' || !decoded.portalAccountId) {
      return res.status(403).json({ error: 'Invalid customer portal session token.' });
    }

    const account = await prisma.customerPortalAccount.findUnique({
      where: { id: decoded.portalAccountId },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            address: true,
            gstin: true,
            customerType: true,
            status: true
          }
        }
      }
    });

    if (!account || !account.isActive) {
      return res.status(401).json({ error: 'Your customer portal access has been deactivated. Contact support.' });
    }

    req.customerPortal = {
      portalAccountId: account.id,
      customerId: account.customerId,
      username: account.username,
      allowedPaymentModes: normalizeAllowedPaymentModes(account.allowedPaymentModes),
      customer: account.customer
    };

    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired customer portal token.' });
  }
};

module.exports = customerPortalAuth;
