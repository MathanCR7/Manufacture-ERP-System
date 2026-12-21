const express = require('express');
const router = express.Router();
const dashboardController = require('./dashboard.controller');
const authenticateToken = require('../../middlewares/auth.middleware');
const factoryCommandCenterRoutes = require('./factoryCommandCenter.routes');

// Factory Command Center Endpoints (/api/dashboard/overview, /api/dashboard/production/active-batches, etc.)
router.use('/', factoryCommandCenterRoutes);

// Original dashboard summary
router.get('/summary', authenticateToken, dashboardController.getDashboardSummary);

// Multi-Dashboard Endpoints
router.get('/executive',   authenticateToken, dashboardController.getExecutiveDashboard);
router.use('/executive',   require('./executive/executive.routes'));
router.get('/sales',       authenticateToken, dashboardController.getSalesDashboard);
router.get('/production',  authenticateToken, dashboardController.getProductionDashboard);
router.get('/inventory',   authenticateToken, dashboardController.getInventoryDashboard);
router.get('/finance',     authenticateToken, dashboardController.getFinanceDashboard);
router.get('/hr',          authenticateToken, dashboardController.getHRDashboard);
router.get('/maintenance', authenticateToken, dashboardController.getMaintenanceDashboard);
router.get('/lab',         authenticateToken, dashboardController.getLabDashboard);

module.exports = router;
