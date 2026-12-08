const prisma = require('../../database/prisma');
const { resolveCompanyId } = require('./bankStatement.controller');
const service = require('./gstCompliance.service');

async function getOverview(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const data = await service.getCompleteGstComplianceOverview(companyId, req.query || {}, prisma);
    return res.json({ success: true, data });
  } catch (err) {
    console.error('[gstCompliance.getOverview]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to compute GST compliance workspace.' });
  }
}

async function exportGstr1Json(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const data = await service.getCompleteGstComplianceOverview(companyId, req.query || {}, prisma);
    const gstin = data.company?.companyGstin || 'UNREGISTERED';
    const fp = data.periodMeta?.returnPeriodCode || `${data.periodMeta?.finYear || 'ALL'}`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="GSTR1_${gstin}_${fp}.json"`);
    return res.send(JSON.stringify(data.gstr1.exportJson, null, 2));
  } catch (err) {
    console.error('[gstCompliance.exportGstr1Json]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export GSTR-1 JSON.' });
  }
}

async function exportGstr3bJson(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const data = await service.getCompleteGstComplianceOverview(companyId, req.query || {}, prisma);
    const gstin = data.company?.companyGstin || 'UNREGISTERED';
    const fp = data.periodMeta?.returnPeriodCode || `${data.periodMeta?.finYear || 'ALL'}`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="GSTR3B_${gstin}_${fp}.json"`);
    return res.send(JSON.stringify(data.gstr3b.exportJson, null, 2));
  } catch (err) {
    console.error('[gstCompliance.exportGstr3bJson]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export GSTR-3B JSON.' });
  }
}

async function exportComplianceExcel(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { buffer, data } = await service.buildComplianceExcelWorkbook(companyId, req.query || {}, prisma);
    const slug = `${data.periodMeta?.finYear || 'ALL'}_${data.periodMeta?.month || 'ALL'}`.replace(/[^A-Za-z0-9_-]/g, '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="gst-statutory-returns_${slug}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('[gstCompliance.exportComplianceExcel]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to export GST statutory workbook.' });
  }
}

async function upsertPeriodState(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const body = req.body || {};
    const finYear = service.normalizeFinYearParam(body.finYear || 'ALL').shortFy;
    const month = service.normalizeMonthParam(body.month || 'ALL');
    const userId = String(req.user?.id || 'SYSTEM');

    const invMode = String(body.inventoryAccountingMode || 'PERPETUAL').toUpperCase() === 'PERIODIC'
      ? 'PERIODIC'
      : 'PERPETUAL';
    const itcMode = String(body.itcClaimMode || 'STRICT_GSTR2B').toUpperCase() === 'BOOKS_PROVISIONAL'
      ? 'BOOKS_PROVISIONAL'
      : 'STRICT_GSTR2B';

    const g1Date = body.gstr1FiledDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.gstr1FiledDate)) ? String(body.gstr1FiledDate) : null;
    const g3Date = body.gstr3bFiledDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.gstr3bFiledDate)) ? String(body.gstr3bFiledDate) : null;

    await prisma.$executeRawUnsafe(`
      INSERT INTO gst_period_state (
        company_id, fin_year, month,
        opening_igst_itc, opening_cgst_itc, opening_sgst_itc, opening_cash_balance,
        inventory_accounting_mode, itc_claim_mode,
        gstr1_status, gstr1_arn, gstr1_filed_date,
        gstr3b_status, gstr3b_arn, gstr3b_filed_date,
        notes, updated_by, updated_at
      ) VALUES (
        $1, $2, $3,
        $4::decimal, $5::decimal, $6::decimal, $7::decimal,
        $8, $9,
        $10, $11, $12::date,
        $13, $14, $15::date,
        $16, $17, now()
      )
      ON CONFLICT (company_id, fin_year, month) DO UPDATE SET
        opening_igst_itc = EXCLUDED.opening_igst_itc,
        opening_cgst_itc = EXCLUDED.opening_cgst_itc,
        opening_sgst_itc = EXCLUDED.opening_sgst_itc,
        opening_cash_balance = EXCLUDED.opening_cash_balance,
        inventory_accounting_mode = EXCLUDED.inventory_accounting_mode,
        itc_claim_mode = EXCLUDED.itc_claim_mode,
        gstr1_status = EXCLUDED.gstr1_status,
        gstr1_arn = EXCLUDED.gstr1_arn,
        gstr1_filed_date = EXCLUDED.gstr1_filed_date,
        gstr3b_status = EXCLUDED.gstr3b_status,
        gstr3b_arn = EXCLUDED.gstr3b_arn,
        gstr3b_filed_date = EXCLUDED.gstr3b_filed_date,
        notes = EXCLUDED.notes,
        updated_by = EXCLUDED.updated_by,
        updated_at = now();
    `,
    companyId,
    finYear,
    month,
    Number(body.openingIgstItc || 0),
    Number(body.openingCgstItc || 0),
    Number(body.openingSgstItc || 0),
    Number(body.openingCashBalance || 0),
    invMode,
    itcMode,
    String(body.gstr1Status || 'DRAFT').toUpperCase(),
    String(body.gstr1Arn || '').trim(),
    g1Date,
    String(body.gstr3bStatus || 'DRAFT').toUpperCase(),
    String(body.gstr3bArn || '').trim(),
    g3Date,
    String(body.notes || '').trim(),
    userId
    );

    const overview = await service.getCompleteGstComplianceOverview(
      companyId,
      { finYear, month, itcClaimMode: itcMode, inventoryMode: invMode },
      prisma
    );
    return res.json({ success: true, data: overview });
  } catch (err) {
    console.error('[gstCompliance.upsertPeriodState]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to save GST period filing configuration.' });
  }
}

async function createCashChallan(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const body = req.body || {};
    const finYear = service.normalizeFinYearParam(body.finYear || 'ALL').shortFy;
    const month = service.normalizeMonthParam(body.month || 'ALL');
    const amount = Number(body.amount || 0);
    const depositDate = String(body.depositDate || '').slice(0, 10);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(depositDate)) {
      return res.status(400).json({ success: false, error: 'Valid deposit date (YYYY-MM-DD) is required.' });
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, error: 'Challan amount must be greater than zero.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const rows = await prisma.$queryRawUnsafe(`
      INSERT INTO gst_cash_challan (
        company_id, fin_year, month, challan_no, cpin, deposit_date,
        tax_head, minor_head, amount, payment_mode, notes, created_by
      ) VALUES (
        $1, $2, $3, $4, $5, $6::date, $7, $8, $9::decimal, $10, $11, $12
      )
      RETURNING id::text AS id, fin_year, month, challan_no, cpin, deposit_date::text AS deposit_date, tax_head, minor_head, amount::text AS amount, payment_mode, notes;
    `,
    companyId,
    finYear,
    month,
    String(body.challanNo || '').trim() || `PMT06-${Date.now().toString().slice(-6)}`,
    String(body.cpin || '').trim(),
    depositDate,
    String(body.taxHead || 'CGST').toUpperCase(),
    String(body.minorHead || 'TAX').toUpperCase(),
    amount,
    String(body.paymentMode || 'E-PAYMENT / NET BANKING').trim(),
    String(body.notes || '').trim(),
    userId
    );

    return res.status(201).json({ success: true, data: rows?.[0] || null });
  } catch (err) {
    console.error('[gstCompliance.createCashChallan]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to save Electronic Cash Ledger challan.' });
  }
}

async function deleteCashChallan(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const { id } = req.params;
    const deleted = await prisma.$executeRawUnsafe(`
      DELETE FROM gst_cash_challan
      WHERE id = $1::uuid AND company_id = $2;
    `, id, companyId);

    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Challan record not found.' });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('[gstCompliance.deleteCashChallan]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to delete challan record.' });
  }
}

const VALID_MANUAL_ACTIONS = new Set([
  'MANUAL_MATCH',
  'FORCE_MISMATCH_ACCEPT',
  'DEFER_TO_NEXT_PERIOD',
  'MARK_INELIGIBLE',
]);

async function saveManualReconMatch(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const body = req.body || {};
    const sourceType = String(body.sourceType || '').trim().toUpperCase();
    const sourceId = String(body.sourceId || '').trim();
    const erpInvoiceNo = String(body.erpInvoiceNo || '').trim();
    const gstr2bEntryId = body.gstr2bEntryId ? String(body.gstr2bEntryId).trim() : null;
    const matchAction = String(body.matchAction || 'MANUAL_MATCH').trim().toUpperCase();
    const notes = String(body.notes || '').trim();
    const finYear = service.normalizeFinYearParam(body.finYear || 'ALL').shortFy;
    const month = service.normalizeMonthParam(body.month || 'ALL');
    const itcClaimMode = body.itcClaimMode ? String(body.itcClaimMode).toUpperCase() : undefined;

    if (!sourceType || !sourceId) {
      return res.status(400).json({ success: false, error: 'sourceType and sourceId are required.' });
    }
    if (!VALID_MANUAL_ACTIONS.has(matchAction)) {
      return res.status(400).json({ success: false, error: 'Invalid manual match action.' });
    }
    if ((matchAction === 'MANUAL_MATCH' || matchAction === 'FORCE_MISMATCH_ACCEPT') && !gstr2bEntryId) {
      return res.status(400).json({ success: false, error: 'Select a GSTR-2B entry to link manually.' });
    }

    const userId = String(req.user?.id || 'SYSTEM');
    const userName = String(req.user?.name || req.user?.email || 'User');

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO gst_manual_recon_links (
          company_id, source_type, source_id, erp_invoice_no, gstr2b_entry_id,
          match_action, notes, matched_by, matched_by_name, matched_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5::uuid, $6, $7, $8, $9, now(), now()
        )
        ON CONFLICT (company_id, source_type, source_id) DO UPDATE SET
          erp_invoice_no = EXCLUDED.erp_invoice_no,
          gstr2b_entry_id = EXCLUDED.gstr2b_entry_id,
          match_action = EXCLUDED.match_action,
          notes = EXCLUDED.notes,
          matched_by = EXCLUDED.matched_by,
          matched_by_name = EXCLUDED.matched_by_name,
          updated_at = now();
      `, companyId, sourceType, sourceId, erpInvoiceNo, gstr2bEntryId, matchAction, notes, userId, userName);

      // Sync bank_txn_gst flag automatically if matching bank review rows share this invoice
      if (erpInvoiceNo && (matchAction === 'MANUAL_MATCH' || matchAction === 'FORCE_MISMATCH_ACCEPT')) {
        const nextFlag = matchAction === 'MANUAL_MATCH' ? 'Yes' : 'Mismatch (Amt / GSTIN)';
        await tx.$executeRawUnsafe(`
          UPDATE bank_txn_gst
          SET found_in_gstr2b = $1, updated_at = now()
          WHERE company_id = $2 AND UPPER(TRIM(invoice_no)) = UPPER(TRIM($3));
        `, nextFlag, companyId, erpInvoiceNo);
      } else if (erpInvoiceNo && matchAction === 'DEFER_TO_NEXT_PERIOD') {
        await tx.$executeRawUnsafe(`
          UPDATE bank_txn_gst
          SET found_in_gstr2b = 'Deferred to Next Period', updated_at = now()
          WHERE company_id = $1 AND UPPER(TRIM(invoice_no)) = UPPER(TRIM($2));
        `, companyId, erpInvoiceNo);
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO bank_audit_log (
          company_id, action, entity_type, entity_id, after_data, changed_by, changed_by_name
        ) VALUES ($1, 'GSTR2B_MANUAL_MATCH', 'gst_manual_recon_links', $2, $3::jsonb, $4, $5);
      `, companyId, `${sourceType}:${sourceId}`, JSON.stringify({ sourceType, sourceId, erpInvoiceNo, gstr2bEntryId, matchAction, notes }), userId, userName);
    });

    const overview = await service.getCompleteGstComplianceOverview(
      companyId,
      { finYear, month, ...(itcClaimMode ? { itcClaimMode } : {}) },
      prisma
    );
    return res.json({ success: true, data: overview });
  } catch (err) {
    console.error('[gstCompliance.saveManualReconMatch]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to save manual GSTR-2B match.' });
  }
}

async function deleteManualReconMatch(req, res) {
  try {
    const companyId = await resolveCompanyId(req);
    const sourceType = String(req.params.sourceType || '').trim().toUpperCase();
    const sourceId = String(req.params.sourceId || '').trim();
    const finYear = service.normalizeFinYearParam(req.query.finYear || 'ALL').shortFy;
    const month = service.normalizeMonthParam(req.query.month || 'ALL');
    const itcClaimMode = req.query.itcClaimMode ? String(req.query.itcClaimMode).toUpperCase() : undefined;

    await prisma.$executeRawUnsafe(`
      DELETE FROM gst_manual_recon_links
      WHERE company_id = $1 AND source_type = $2 AND source_id = $3;
    `, companyId, sourceType, sourceId);

    const overview = await service.getCompleteGstComplianceOverview(
      companyId,
      { finYear, month, ...(itcClaimMode ? { itcClaimMode } : {}) },
      prisma
    );
    return res.json({ success: true, data: overview });
  } catch (err) {
    console.error('[gstCompliance.deleteManualReconMatch]', err.message);
    return res.status(500).json({ success: false, error: 'Failed to remove manual GSTR-2B match.' });
  }
}

module.exports = {
  getOverview,
  exportGstr1Json,
  exportGstr3bJson,
  exportComplianceExcel,
  upsertPeriodState,
  createCashChallan,
  deleteCashChallan,
  saveManualReconMatch,
  deleteManualReconMatch,
};
