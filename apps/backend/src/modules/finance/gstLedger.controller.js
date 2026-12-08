const { z } = require('zod');
const service = require('./gstLedger.service');

const ISO_DATE_OPT = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid YYYY-MM-DD date').optional().or(z.literal(''));

const summaryQuerySchema = z.object({
  financialYear: z.string().max(16).optional(),
  month: z.string().max(16).optional(),
  quickFilter: z.string().max(32).optional(),
  from: ISO_DATE_OPT,
  to: ISO_DATE_OPT,
  salesScope: z.enum(['BILLING_ALL', 'INVOICES_ONLY']).optional(),
});

const transactionsQuerySchema = summaryQuerySchema.extend({
  gstRate: z.string().max(32).optional(),
  type: z.enum(['ALL', 'PURCHASE', 'PURCHASES', 'SALES', 'RETURN', 'RETURNS']).optional(),
  taxComponent: z.enum(['ALL', 'INTRA', 'INTER', 'CGST_SGST', 'CGST', 'SGST', 'IGST']).optional(),
  voucherType: z.string().max(64).optional(),
  search: z.string().max(120).optional(),
  sortBy: z.enum(['date', 'amount', 'invoiceAmount', 'taxableAmount', 'gstAmount', 'debit', 'credit', 'partyName', 'voucherNo']).optional(),
  sortDir: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  exportAll: z.enum(['true', 'false']).optional(),
});

function sanitizeQuery(req) {
  const cleaned = {};
  for (const [k, v] of Object.entries(req.query || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      cleaned[k] = String(v).trim();
    }
  }
  return cleaned;
}

function handleControllerError(res, next, err, fallback = 'Invalid query parameters') {
  if (err instanceof z.ZodError) {
    const issue = err.issues?.[0] || err.errors?.[0];
    return res.status(400).json({ success: false, error: issue?.message || fallback });
  }
  return next(err);
}

exports.getSummary = async (req, res, next) => {
  try {
    const query = summaryQuerySchema.parse(sanitizeQuery(req));
    const data = await service.getGstLedgerSummary(query);
    return res.json({ success: true, data });
  } catch (err) {
    return handleControllerError(res, next, err);
  }
};

exports.getRates = async (req, res, next) => {
  try {
    const query = summaryQuerySchema.parse(sanitizeQuery(req));
    const data = await service.getGstLedgerRates(query);
    return res.json({ success: true, data });
  } catch (err) {
    return handleControllerError(res, next, err);
  }
};

exports.getTransactions = async (req, res, next) => {
  try {
    const query = transactionsQuerySchema.parse(sanitizeQuery(req));
    const data = await service.getGstLedgerTransactions(query);
    return res.json({ success: true, data });
  } catch (err) {
    return handleControllerError(res, next, err);
  }
};

exports.getTransactionDetail = async (req, res, next) => {
  try {
    const { id, sourceType } = req.params;
    const data = await service.getGstLedgerTransactionDetail(id, sourceType || null);
    if (!data) {
      return res.status(404).json({ success: false, error: 'Transaction not found' });
    }
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

exports.exportLedger = async (req, res, next) => {
  try {
    const query = transactionsQuerySchema.parse(sanitizeQuery(req));
    const format = String(req.query.format || 'xlsx').toLowerCase();

    if (format === 'csv') {
      const txnRes = await service.getGstLedgerTransactions({ ...query, exportAll: 'true' });
      const esc = (v) => {
        const s = v === null || v === undefined ? '' : String(v);
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const headers = [
        'Date', 'Voucher No', 'Invoice No', 'Party Name', 'Party GSTIN', 'Voucher Type',
        'GST Rate', 'Classification', 'HSN/SAC', 'Taxable Amount', 'CGST %', 'CGST Amount',
        'SGST %', 'SGST Amount', 'IGST %', 'IGST Amount', 'Total GST', 'Total Invoice Amount',
        'Debit Amount', 'Credit Amount', 'Status',
      ];
      const lines = [
        headers.map(esc).join(','),
        ...txnRes.rows.map((r) => [
          r.date, r.voucherNo, r.invoiceNo, r.partyName, r.partyGstin, r.voucherType,
          r.gstRateLabel, r.classification, r.hsnSac, r.taxableAmount, r.cgstPercent, r.cgstAmount,
          r.sgstPercent, r.sgstAmount, r.igstPercent, r.igstAmount, r.totalGst, r.totalInvoiceAmount,
          r.debitAmount, r.creditAmount, r.status,
        ].map(esc).join(',')),
      ];
      const slug = String(query.gstRate || 'ALL').replace(/[^a-zA-Z0-9_-]/g, '_');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="gst-rate-ledger_${slug}_${new Date().toISOString().slice(0, 10)}.csv"`);
      return res.send(`\uFEFF${lines.join('\r\n')}`);
    }

    const buffer = await service.buildGstLedgerExportWorkbook(query);
    const slug = String(query.gstRate || 'ALL').replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="gst-rate-ledger_${slug}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    return res.send(Buffer.from(buffer));
  } catch (err) {
    return handleControllerError(res, next, err, 'Invalid export parameters');
  }
};
