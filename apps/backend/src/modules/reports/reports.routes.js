const express = require('express');
const router = express.Router();
const reportsController = require('./reports.controller');
const roleMiddleware = require('../../middlewares/role.middleware');

const STANDARD_REPORT_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'];
const OPERATOR_REPORT_ROLES = ['MAIN_MASTER', 'SUPERVISOR'];
const PROFITABILITY_REPORT_ROLES = ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'];

// 0. Enterprise Overall Report (PO, Raw Materials, Production, Product Stock, Sales)
router.get('/overall', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getOverallReport(req, res, next);
});

// 1. Raw Material Consumption
router.get('/rm-consumption', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getRMConsumptionReport(req, res, next);
});

// 2. Production Reports (also preserves /production-batches alias)
router.get('/production-reports', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getProductionBatchesReport(req, res, next);
});

router.get('/production-batches', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getProductionBatchesReport(req, res, next);
});

// 3. Product Stock
router.get('/product-stock', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getProductStockReport(req, res, next);
});

// 4. Complete Sales Reports (also preserves /sales-summary alias)
router.get('/sales_reports', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getSalesReports(req, res, next);
});

router.get('/sales-summary', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getSalesReports(req, res, next);
});

// 5. Mould & Bulk Production Report (also preserves /product-performance route)
router.get('/product-performance', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getMouldBulkReport(req, res, next);
});

router.get('/mould-bulk', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getMouldBulkReport(req, res, next);
});

// 6. Supplier / Vendor Reports (also preserves /supplier-vendor alias)
router.get('/purchase-vendor', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getPurchaseVendorReport(req, res, next);
});

router.get('/supplier-vendor', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getPurchaseVendorReport(req, res, next);
});

// 7. Lab Reports (unified GRN, RM Lab, Categories, Lab Inventory & Production QC; preserves /qc-lab alias)
router.get('/lab-reports', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getLabReports(req, res, next);
});

router.get('/qc-lab', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getLabReports(req, res, next);
});

// 8. Wastage & Loss
router.get('/wastage-loss', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getWastageLossReport(req, res, next);
});

// 9. Stock Aging
router.get('/stock-aging', roleMiddleware(STANDARD_REPORT_ROLES), (req, res, next) => {
  reportsController.getStockAgingReport(req, res, next);
});

// 10. Operator Productivity (Admin & Supervisor only)
router.get('/operator-productivity', roleMiddleware(OPERATOR_REPORT_ROLES), (req, res, next) => {
  reportsController.getOperatorProductivityReport(req, res, next);
});

// 11. Profitability (Admin & Accountant only)
router.get('/profitability', roleMiddleware(PROFITABILITY_REPORT_ROLES), (req, res, next) => {
  reportsController.getProfitabilityReport(req, res, next);
});

module.exports = router;
