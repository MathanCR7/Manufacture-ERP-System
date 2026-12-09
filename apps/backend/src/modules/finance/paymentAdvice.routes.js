const express = require('express');
const multer = require('multer');
const { requirePermission } = require('./bankStatement.controller');
const ctrl = require('./paymentAdvice.controller');

const router = express.Router();
const MAX_UPLOAD_MB = 50;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 }, // 50 MB max customer remittance advice attachment
});

function handleAttachmentUpload(req, res, next) {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        error: `Uploaded file is too large. Maximum allowed size is ${MAX_UPLOAD_MB} MB.`,
      });
    }
    return res.status(400).json({
      success: false,
      error: err.message || 'Invalid attachment upload.',
    });
  });
}

router.get('/next-number', requirePermission('view'), ctrl.peekNextNumber);
router.get('/parties', requirePermission('view'), ctrl.listParties);
router.get('/bank-accounts', requirePermission('view'), ctrl.listBankAccounts);
router.get('/parties/:partyId/open-context', requirePermission('view'), ctrl.getPartyOpenContext);
router.post('/upload-attachment', requirePermission('edit'), handleAttachmentUpload, ctrl.uploadAttachment);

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
