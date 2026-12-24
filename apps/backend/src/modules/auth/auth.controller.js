const authService = require('./auth.service');
const { recordFailedLogin } = require('../../utilities/securityAlert');

class AuthController {
  async login(req, res, next) {
    try {
      const { email, username, identifier, password } = req.body;
      const loginId = identifier || username || email;
      if (typeof loginId === 'string' && loginId.trim()) {
        req._attemptedLoginId = loginId.trim().replace(/[\r\n]+/g, ' ').slice(0, 120);
      }
      const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || req.ip || '127.0.0.1';
      const result = await authService.login(loginId, password, ip);
      res.json({ message: 'Login successful', ...result });
    } catch (error) {
      if (error?.status === 401 && req._attemptedLoginId) {
        recordFailedLogin({
          identifier: req._attemptedLoginId,
          ip: req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
          path: req.originalUrl || req.url,
          userAgent: req.headers?.['user-agent'],
          requestId: req.requestId,
        }).catch(() => {});
      }
      next(error);
    }
  }

  async sessionCheck(req, res) {
    res.json({
      valid: true,
      userId: req.user?.id,
      role: req.user?.role,
      tokenVersion: Number(req.user?.tokenVersion ?? 0)
    });
  }

  async logout(req, res, next) {
    try {
      const userId = req.user?.id;
      if (userId) {
        const prisma = require('../../database/prisma');
        const now = new Date();
        const lastSession = await prisma.userSessionLog.findFirst({
          where: { userId, logoutAt: null },
          orderBy: { loginAt: 'desc' }
        });
        if (lastSession) {
          const durationSeconds = Math.round((now - new Date(lastSession.loginAt)) / 1000);
          await prisma.userSessionLog.update({
            where: { id: lastSession.id },
            data: { logoutAt: now, durationSeconds }
          });
        }
      }
      res.json({ message: 'Logout successful.' });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new AuthController();
