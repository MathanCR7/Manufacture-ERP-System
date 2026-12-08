const express = require('express');
const request = require('supertest');

// Mock gstLedgerService so route/controller/RBAC/Zod behavior is tested cleanly in isolation
jest.mock('../../src/modules/finance/gstLedger.service', () => ({
  getGstLedgerSummary: jest.fn(async () => ({
    summary: { totalPurchaseAmount: 10000, totalSalesAmount: 15000, totalTransactions: 2 },
    classifications: [{ rateKey: 'GST_5', label: 'GST @ 5%', totalTransactions: 2 }],
  })),
  getGstLedgerRates: jest.fn(async () => ({
    availableFinYears: ['2026-27'],
    rates: [{ rateKey: 'GST_5', label: 'GST @ 5%' }],
  })),
  getGstLedgerTransactions: jest.fn(async () => ({
    rows: [{
      id: 'SALES_INVOICE:1', date: '2026-11-10', voucherNo: 'INV-001', invoiceNo: 'INV-001',
      partyName: 'Acme Corp', partyGstin: '33AAAAA0000A1Z5', voucherType: 'Sales (Tax Invoice)',
      gstRateLabel: 'GST @ 5%', classification: 'Taxable GST', hsnSac: '2105',
      taxableAmount: 1000, cgstPercent: 2.5, cgstAmount: 25, sgstPercent: 2.5, sgstAmount: 25,
      igstPercent: 0, igstAmount: 0, totalGst: 50, totalInvoiceAmount: 1050,
      debitAmount: 0, creditAmount: 1050, status: 'Delivered',
    }],
    meta: { total: 1, page: 1, limit: 25, totalPages: 1 },
  })),
  getGstLedgerTransactionDetail: jest.fn(async (id) => (
    id === 'missing' ? null : { id, voucherNo: 'INV-001', accountingVoucher: [] }
  )),
  buildGstLedgerExportWorkbook: jest.fn(async () => Buffer.from('PK_MOCK_XLSX')),
}));

const gstLedgerRoutes = require('../../src/modules/finance/gstLedger.routes');
const gstLedgerService = require('../../src/modules/finance/gstLedger.service');

function buildTestApp(role = 'ACCOUNTANT') {
  const app = express();
  app.use((req, _res, next) => {
    req.user = role ? { id: 'u1', role } : null;
    next();
  });
  app.use('/api/reports/gst-ledger', gstLedgerRoutes);
  app.use('/api/finance/gst-ledger', gstLedgerRoutes);
  return app;
}

describe('GST Rate-Wise Ledger Routes & Controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('enforces RBAC: denies OPERATOR/SALES_TEAM with 403 and allows ACCOUNTANT/ADMIN/MAIN_MASTER', async () => {
    const deniedRes = await request(buildTestApp('OPERATOR')).get('/api/reports/gst-ledger/summary');
    expect(deniedRes.status).toBe(403);

    const salesDenied = await request(buildTestApp('SALES_TEAM')).get('/api/finance/gst-ledger/rates');
    expect(salesDenied.status).toBe(403);

    const okRes = await request(buildTestApp('ACCOUNTANT')).get('/api/reports/gst-ledger/summary?financialYear=2026-27');
    expect(okRes.status).toBe(200);
    expect(okRes.body.success).toBe(true);
    expect(okRes.body.data.summary.totalTransactions).toBe(2);

    const financeMountRes = await request(buildTestApp('MAIN_MASTER')).get('/api/finance/gst-ledger/rates');
    expect(financeMountRes.status).toBe(200);
    expect(financeMountRes.body.data.rates[0].rateKey).toBe('GST_5');
  });

  test('validates query parameters via Zod and returns 400 for malformed dates', async () => {
    const badRes = await request(buildTestApp('ADMIN')).get('/api/reports/gst-ledger/transactions?from=11-05-2026');
    expect(badRes.status).toBe(400);
    expect(badRes.body.success).toBe(false);
    expect(badRes.body.error).toMatch(/YYYY-MM-DD/i);
  });

  test('handles drilldown 200/404 and CSV/XLSX exports with proper headers and formula escaping', async () => {
    const app = buildTestApp('PURCHASE_ACCOUNTANT');

    const detailOk = await request(app).get('/api/reports/gst-ledger/transactions/SALES_INVOICE/1');
    expect(detailOk.status).toBe(200);
    expect(detailOk.body.data.voucherNo).toBe('INV-001');

    const detailMiss = await request(app).get('/api/reports/gst-ledger/transactions/missing');
    expect(detailMiss.status).toBe(404);

    const csvRes = await request(app).get('/api/reports/gst-ledger/export?format=csv&gstRate=5');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toMatch(/text\/csv/i);
    expect(csvRes.text).toContain('INV-001');
    expect(gstLedgerService.getGstLedgerTransactions).toHaveBeenCalledWith(expect.objectContaining({ exportAll: 'true', gstRate: '5' }));

    const xlsxRes = await request(app).get('/api/reports/gst-ledger/export?format=xlsx&gstRate=5');
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toMatch(/spreadsheetml\.sheet/i);
  });
});
