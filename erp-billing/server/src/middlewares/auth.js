const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const { env } = require('../config/env');

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[env.COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    let payload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET);
    } catch (_) {
      return res.status(401).json({ error: 'Session expired or invalid' });
    }

    const admin = await prisma.admin.findUnique({
      where: { id: payload.sub },
      select: { id: true, username: true, displayName: true, isActive: true, lastLoginAt: true },
    });

    if (!admin || !admin.isActive) {
      res.clearCookie(env.COOKIE_NAME, {
        httpOnly: true,
        sameSite: 'strict',
        secure: env.COOKIE_SECURE,
        path: '/',
      });
      return res.status(401).json({ error: 'Admin account is inactive' });
    }

    req.admin = admin;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireAuth };
