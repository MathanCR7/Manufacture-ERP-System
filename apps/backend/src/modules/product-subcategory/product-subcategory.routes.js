const express = require('express');
const router = express.Router();
const controller = require('./product-subcategory.controller');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');

router.use(authMiddleware);

const readRoles = [
  'MAIN_MASTER',
  'SUPERVISOR',
  'PURCHASE_ACCOUNTANT',
  'SALES_TEAM',
  'PRODUCTION_STAFF',
  'LAB_ASSISTANT',
  'MATERIALS_RECEIVER',
  'DELIVERY_STAFF'
];
const writeRoles = ['MAIN_MASTER', 'SUPERVISOR'];

router.get('/', roleMiddleware(readRoles), controller.getAll);
router.get('/:id', roleMiddleware(readRoles), controller.getById);
router.post('/', roleMiddleware(writeRoles), controller.create);
router.put('/:id', roleMiddleware(writeRoles), controller.update);
router.delete('/:id', roleMiddleware(['MAIN_MASTER']), controller.delete);

module.exports = router;
