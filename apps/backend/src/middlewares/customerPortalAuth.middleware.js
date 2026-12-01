const jwt = require('jsonwebtoken');
const env = require('../config/env');
const prisma = require('../database/prisma');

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
      customer: account.customer
    };

    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired customer portal token.' });
  }
};

module.exports = customerPortalAuth;
