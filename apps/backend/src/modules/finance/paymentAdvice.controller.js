const service = require('./paymentAdvice.service');
const pdfService = require('./paymentAdvicePdf.service');
const prisma = require('../../database/prisma');

async function peekNextNumber(req, res) {
  try {
    const { adviceDate, partyType = 'SUPPLIER', direction = 'PAY_OUT', purpose = 'AGAINST_BILL' } = req.query;
    const rule = service.resolveAdviceDecisionRule(partyType, direction, purpose);
    const seq = await service.peekNextAdviceNumber(adviceDate || new Date(), rule.voucherPrefix);
    return res.json({
      success: true,
      data: {
        ...seq,
        rule,
      },
    });
  } catch (err) {
    console.error('[paymentAdvice.peekNextNumber]', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function listParties(req, res) {
  try {
    const data = await service.listUnifiedAdviceParties(req.query.search || '');
    return res.json({ success: true, data });
  } catch (err) {
    console.error('[paymentAdvice.listParties]', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getPartyOpenContext(req, res) {
  try {
    const { partyId } = req.params;
    const data = await service.getPartyOpenContext(partyId, req.query.partyType || '');
    return res.json({ success: true, data });
  } catch (err) {
    console.error('[paymentAdvice.getPartyOpenContext]', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function listAdvices(req, res) {
  try {
    const data = await service.listPaymentAdvices(req.query || {});
    return res.json({ success: true, ...data });
  } catch (err) {
    console.error('[paymentAdvice.listAdvices]', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function getAdviceDetail(req, res) {
  try {
    const row = await service.getPaymentAdviceById(req.params.id);
    if (!row) return res.status(404).json({ success: false, error: 'Payment Advice not found.' });
    return res.json({ success: true, data: row });
  } catch (err) {
    console.error('[paymentAdvice.getAdviceDetail]', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
}

async function createAdvice(req, res) {
  try {
    const created = await service.createPaymentAdvice(req.body || {}, req.user || {});
    return res.status(201).json({
      success: true,
      message: `${created.adviceTitle} #${created.adviceNo} created successfully.`,
      data: created,
    });
  } catch (err) {
    console.error('[paymentAdvice.createAdvice]', err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function updateAdvice(req, res) {
  try {
    const updated = await service.updatePaymentAdvice(req.params.id, req.body || {}, req.user || {});
    return res.json({
      success: true,
      message: `Payment Advice #${updated.adviceNo} updated successfully.`,
      data: updated,
    });
  } catch (err) {
    console.error('[paymentAdvice.updateAdvice]', err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function duplicateAdvice(req, res) {
  try {
    const cloned = await service.duplicatePaymentAdvice(req.params.id, req.user || {});
    return res.status(201).json({
      success: true,
      message: `Duplicated into new advice #${cloned.adviceNo}.`,
      data: cloned,
    });
  } catch (err) {
    console.error('[paymentAdvice.duplicateAdvice]', err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function updateAdviceStatus(req, res) {
  try {
    const allowed = new Set(['DRAFT', 'POSTED', 'ISSUED', 'SENT', 'ACKNOWLEDGED']);
    const nextStatus = String(req.body?.status || '').toUpperCase();
    if (!allowed.has(nextStatus)) {
      return res.status(400).json({ success: false, error: 'Invalid status transition.' });
    }
    const existing = await service.getPaymentAdviceById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, error: 'Payment Advice not found.' });

    const data = { status: nextStatus };
    if (nextStatus === 'ACKNOWLEDGED') data.acknowledgedAt = new Date();
    await prisma.paymentAdvice.update({ where: { id: req.params.id }, data });

    const fresh = await service.getPaymentAdviceById(req.params.id);
    return res.json({ success: true, message: `Status updated to ${nextStatus}.`, data: fresh });
  } catch (err) {
    console.error('[paymentAdvice.updateAdviceStatus]', err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function deleteAdvice(req, res) {
  try {
    const result = await service.deletePaymentAdvice(req.params.id, req.user || {});
    return res.json({
      success: true,
      message: `Payment Advice #${result.adviceNo} deleted.`,
      data: result,
    });
  } catch (err) {
    console.error('[paymentAdvice.deleteAdvice]', err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
}

async function downloadAdvicePdf(req, res) {
  try {
    const advice = await service.getPaymentAdviceById(req.params.id);
    if (!advice) return res.status(404).json({ success: false, error: 'Payment Advice not found.' });

    const copyType = String(req.query.copyType || (advice.printCount > 0 ? 'DUPLICATE' : 'ORIGINAL')).toUpperCase();
    const pdfBuffer = await pdfService.generatePaymentAdvicePdfBuffer(advice, { copyType });

    await prisma.paymentAdvice.update({
      where: { id: advice.id },
      data: { printCount: { increment: 1 } },
    });

    const slug = String(advice.partyName || 'Party').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24);
    const suffix = copyType === 'DUPLICATE' ? '_DUPLICATE' : '';
    const filename = `${advice.seriesCode}_${advice.adviceNo}_${slug}${suffix}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.send(pdfBuffer);
  } catch (err) {
    console.error('[paymentAdvice.downloadAdvicePdf]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to generate Payment Advice PDF.' });
  }
}

async function emailAdvice(req, res) {
  try {
    const advice = await service.getPaymentAdviceById(req.params.id);
    if (!advice) return res.status(404).json({ success: false, error: 'Payment Advice not found.' });

    const result = await pdfService.sendPaymentAdviceEmail({
      advice,
      toEmail: req.body?.toEmail || advice.partyEmail,
      ccEmails: req.body?.ccEmails || '',
      subject: req.body?.subject || '',
      customMessage: req.body?.message || '',
      copyType: req.body?.copyType || 'ORIGINAL',
      user: req.user || {},
    });

    const fresh = await service.getPaymentAdviceById(req.params.id);
    return res.json({
      success: true,
      message: `Payment Advice #${advice.adviceNo} emailed to ${result.recipient} with PDF attached.`,
      data: fresh,
    });
  } catch (err) {
    console.error('[paymentAdvice.emailAdvice]', err.message);
    return res.status(400).json({ success: false, error: err.message });
  }
}

module.exports = {
  peekNextNumber,
  listParties,
  getPartyOpenContext,
  listAdvices,
  getAdviceDetail,
  createAdvice,
  updateAdvice,
  duplicateAdvice,
  updateAdviceStatus,
  deleteAdvice,
  downloadAdvicePdf,
  emailAdvice,
};
