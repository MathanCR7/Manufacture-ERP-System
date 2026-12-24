const express = require('express');
const router = express.Router();
const auditController = require('./audit.controller');
const roleMiddleware = require('../../middlewares/role.middleware');

// Only MAIN_MASTER and SUPERVISOR can view audit logs
const allowed = roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']);
router.get('/facets', allowed, auditController.getFacets);
router.get('/export', allowed, auditController.exportAll);
router.get('/', allowed, auditController.getAll);

module.exports = router;
