const express = require('express');
const router = express.Router();
const authController = require('./auth.controller');
const authMiddleware = require('../../middlewares/auth.middleware');
const { loginIpLimiter, loginAccountLimiter } = require('../../middlewares/loginRateLimit.middleware');

router.post('/login', loginIpLimiter, loginAccountLimiter, authController.login);
router.get('/session-check', authMiddleware, authController.sessionCheck);
router.post('/logout', authMiddleware, authController.logout);

module.exports = router;
