const express = require('express');
const controller = require('./layouts.controller');

const router = express.Router();

// Note: router is mounted behind authMiddleware at /api/layouts
// Put /active BEFORE /:id so Express never treats "active" as a layout id
router.get('/', controller.listLayouts);
router.post('/', controller.createLayout);
router.put('/active', controller.setActiveLayout);
router.put('/:id', controller.updateLayout);
router.delete('/:id', controller.deleteLayout);

module.exports = router;
