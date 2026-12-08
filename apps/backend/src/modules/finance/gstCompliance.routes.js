const express = require('express');
const { requirePermission } = require('./bankStatement.controller');
const ctrl = require('./gstCompliance.controller');

const router = express.Router();

router.get('/overview', requirePermission('view'), ctrl.getOverview);
router.get('/export/gstr1-json', requirePermission('view'), ctrl.exportGstr1Json);
router.get('/export/gstr3b-json', requirePermission('view'), ctrl.exportGstr3bJson);
router.get('/export/compliance-xlsx', requirePermission('view'), ctrl.exportComplianceExcel);

router.put('/period-state', requirePermission('gstReview'), ctrl.upsertPeriodState);
router.post('/challans', requirePermission('gstReview'), ctrl.createCashChallan);
router.delete('/challans/:id', requirePermission('gstReview'), ctrl.deleteCashChallan);
router.post('/manual-match', requirePermission('gstReview'), ctrl.saveManualReconMatch);
router.delete('/manual-match/:sourceType/:sourceId', requirePermission('gstReview'), ctrl.deleteManualReconMatch);

module.exports = router;
