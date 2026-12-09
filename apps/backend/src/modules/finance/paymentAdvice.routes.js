const express = require('express');
const multer = require('multer');
const { requirePermission } = require('./bankStatement.controller');
const ctrl = require('./paymentAdvice.controller');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max customer remittance advice attachment
});

router.get('/next-number', requirePermission('view'), ctrl.peekNextNumber);
router.get('/parties', requirePermission('view'), ctrl.listParties);
router.get('/bank-accounts', requirePermission('view'), ctrl.listBankAccounts);
router.get('/parties/:partyId/open-context', requirePermission('view'), ctrl.getPartyOpenContext);
router.post('/upload-attachment', requirePermission('edit'), upload.single('file'), ctrl.uploadAttachment);

router.get('/', requirePermission('view'), ctrl.listAdvices);
router.get('/:id', requirePermission('view'), ctrl.getAdviceDetail);
router.get('/:id/pdf', requirePermission('view'), ctrl.downloadAdvicePdf);

router.post('/', requirePermission('edit'), ctrl.createAdvice);
router.put('/:id', requirePermission('edit'), ctrl.updateAdvice);
router.post('/:id/duplicate', requirePermission('edit'), ctrl.duplicateAdvice);
router.patch('/:id/status', requirePermission('edit'), ctrl.updateAdviceStatus);
router.post('/:id/send-email', requirePermission('edit'), ctrl.emailAdvice);
router.delete('/:id', requirePermission('delete'), ctrl.deleteAdvice);

module.exports = router;
