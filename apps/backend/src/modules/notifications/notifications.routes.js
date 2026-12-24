const express = require('express');
const router = express.Router();
const notificationsController = require('./notifications.controller');
const authMiddleware = require('../../middlewares/auth.middleware');

router.use(authMiddleware);

router.get('/stream', notificationsController.connectSSE);
router.get('/facets', notificationsController.getFacets);
router.get('/audit', notificationsController.getAuditLogs);
router.get('/', notificationsController.getNotifications);
router.patch('/seen-all', notificationsController.markAllAsSeen);
router.get('/:id/views', notificationsController.getNotificationViews);
router.patch('/:id/seen', notificationsController.markAsSeen);

module.exports = router;
