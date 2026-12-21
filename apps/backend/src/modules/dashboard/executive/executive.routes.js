'use strict';

const express = require('express');
const router = express.Router();
const authenticateToken = require('../../../middlewares/auth.middleware');
const roleMiddleware = require('../../../middlewares/role.middleware');
const { EXEC_ALLOWED_ROLES } = require('./executive.constants');
const controller = require('./executive.controller');

// Strict server-side authorization: only Admin / management roles
router.use(authenticateToken, roleMiddleware(EXEC_ALLOWED_ROLES));

router.get('/filters', controller.getFilters);
router.get('/summary', controller.getSummary);
router.get('/sales', controller.getSales);
router.get('/purchase', controller.getPurchase);
router.get('/inventory', controller.getInventory);
router.get('/production', controller.getProduction);
router.get('/quality', controller.getQuality);
router.get('/expenses', controller.getExpenses);
router.get('/finance', controller.getFinance);
router.get('/hr', controller.getHr);
router.get('/alerts', controller.getAlerts);
router.get('/export', controller.exportDashboard);

module.exports = router;
