const express = require('express');
const router = express.Router();
const logsController = require('./logs.controller');
const roleMiddleware = require('../../middlewares/role.middleware');

// Strictly MASTER ADMIN (MAIN_MASTER) only for ALL system log report operations
router.use(roleMiddleware(['MAIN_MASTER']));

router.get('/summary', logsController.getSummary);
router.get('/folders', logsController.getFolders);
router.get('/export', logsController.exportLogs);
router.get('/', logsController.getLogs);
router.delete('/clear', logsController.clearLogs);

module.exports = router;
