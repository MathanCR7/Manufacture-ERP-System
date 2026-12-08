const express = require('express');
const roleMiddleware = require('../../middlewares/role.middleware');
const controller = require('./gstLedger.controller');

const router = express.Router();

// Restrict financial & GST rate-wise reporting to authorized accounting, report, and leadership roles
const GST_LEDGER_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'ADMIN'];

router.use(roleMiddleware(GST_LEDGER_ROLES));

router.get('/summary', controller.getSummary);
router.get('/rates', controller.getRates);
router.get('/transactions', controller.getTransactions);
router.get('/transactions/:sourceType/:id', controller.getTransactionDetail);
router.get('/transactions/:id', controller.getTransactionDetail);
router.get('/export', controller.exportLedger);

module.exports = router;
