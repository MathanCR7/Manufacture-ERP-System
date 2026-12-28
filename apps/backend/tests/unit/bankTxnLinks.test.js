const prisma = require('../../src/database/prisma');
const bankCtrl = require('../../src/modules/finance/bankStatement.controller');

describe('Bank Statement <-> /finance/gst Multi-Select Linking & Tally', () => {
  const TXN_ID = '11111111-1111-4111-8111-111111111111';

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function mockRes() {
    return {
      statusCode: 200,
      body: null,
      status: jest.fn(function status(code) { this.statusCode = code; return this; }),
      json: jest.fn(function json(payload) { this.body = payload; return this; }),
    };
  }

  function makeReq({ params = {}, body = {}, query = {} } = {}) {
    return {
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1', name: 'CA Test' },
      params: { id: TXN_ID, ...params },
      body,
      query,
    };
  }

  test('CREDIT transaction allows Sales links and returns TALLIED when matched exactly', async () => {
    const inserted = [];
    const gstUpserts = [];

    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM bank_txn t')) {
          return [{ id: TXN_ID, debit: '0.00', credit: '11800.00', description: 'NEFT Customer', ref_no: 'REF1', utr: 'UTR1' }];
        }
        if (sql.includes('FROM bank_txn_invoice_allocations')) return [];
        if (sql.includes('FROM bank_txn_gst')) return [];
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('INSERT INTO bank_txn_invoice_allocations')) inserted.push(args);
        if (sql.includes('INSERT INTO bank_txn_gst')) gstUpserts.push(args);
        return 1;
      }),
    }));

    const res = mockRes();
    await bankCtrl.saveTransactionLinks(makeReq({
      body: {
        links: [
          {
            sourceType: 'POS',
            invoiceId: 's1',
            invoiceNo: 'POS-001',
            partyName: 'ABC Mart',
            taxableValue: 5000,
            cgst: 450,
            sgst: 450,
            igst: 0,
            invoiceTotal: 5900,
            allocatedAmount: 5900,
          },
          {
            sourceType: 'SALES_INVOICE',
            invoiceId: 's2',
            invoiceNo: 'INV-002',
            partyName: 'XYZ Mart',
            taxableValue: 5000,
            cgst: 450,
            sgst: 450,
            igst: 0,
            invoiceTotal: 5900,
            allocatedAmount: 5900,
          },
        ],
      },
    }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tally).toEqual({
      bankAmount: 11800,
      linkedTotal: 11800,
      deviation: 0,
      remainingAmount: 0,
      overAmount: 0,
      status: 'TALLIED',
      count: 2,
    });
    expect(res.body.data.needsRecheck).toBe(false);
    expect(inserted).toHaveLength(2);
    expect(inserted[0][2]).toBe('SALES_INVOICE'); // POS canonicalized
    expect(gstUpserts[0][2]).toBe('Sales receipt');
  });

  test('CREDIT transaction also allows Purchase, Expense, and Asset links (e.g. refunds / returns)', async () => {
    const inserted = [];
    const gstUpserts = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM bank_txn t')) {
          return [{ id: TXN_ID, debit: '0.00', credit: '5000.00', description: 'Vendor refund' }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('INSERT INTO bank_txn_invoice_allocations')) inserted.push(args);
        if (sql.includes('INSERT INTO bank_txn_gst')) gstUpserts.push(args);
        return 1;
      }),
    }));

    const res = mockRes();
    await bankCtrl.saveTransactionLinks(makeReq({
      body: {
        links: [
          { sourceType: 'EXPENSE', invoiceId: 'e1', invoiceNo: 'EXP-1', allocatedAmount: 2000, invoiceTotal: 2000 },
          { sourceType: 'PURCHASE_PO', invoiceId: 'p1', invoiceNo: 'PO-1', allocatedAmount: 1500, invoiceTotal: 1500 },
          { sourceType: 'ASSET_PO', invoiceId: 'a1', invoiceNo: 'APO-1', allocatedAmount: 1500, invoiceTotal: 1500 },
        ],
      },
    }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(inserted.map((r) => r[2])).toEqual(['EXPENSE', 'PURCHASE_ORDER', 'ASSET_PO']);
    expect(res.body.data.tally.status).toBe('TALLIED');
    expect(gstUpserts[0][2]).toBe('Supplier refund / Purchase return (Dr Note)');
  });

  test('DEBIT transaction also allows Sales links (e.g. customer refund / sales return)', async () => {
    const gstUpserts = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM bank_txn t')) {
          return [{ id: TXN_ID, debit: '5000.00', credit: '0.00', description: 'Customer refund' }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('INSERT INTO bank_txn_gst')) gstUpserts.push(args);
        return 1;
      }),
    }));

    const res = mockRes();
    await bankCtrl.saveTransactionLinks(makeReq({
      body: {
        links: [{ sourceType: 'SALES_INVOICE', invoiceId: 's1', invoiceNo: 'INV-1', allocatedAmount: 5000, invoiceTotal: 5000 }],
      },
    }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tally.status).toBe('TALLIED');
    expect(gstUpserts[0][2]).toBe('Customer refund / Sales return (Cr Note)');
  });

  test('DEBIT multi-select Purchase + Expense + Asset saves PARTIAL state with deviation and needsRecheck=true', async () => {
    const inserted = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM bank_txn t')) {
          return [{ id: TXN_ID, debit: '10000.00', credit: '0.00', description: 'Bulk payout' }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('INSERT INTO bank_txn_invoice_allocations')) inserted.push(args);
        return 1;
      }),
    }));

    const res = mockRes();
    await bankCtrl.saveTransactionLinks(makeReq({
      body: {
        links: [
          { sourceType: 'PURCHASE_PO', invoiceId: 'p1', invoiceNo: 'PO-1', allocatedAmount: 3000, invoiceTotal: 3000 },
          { sourceType: 'EXPENSE', invoiceId: 'e1', invoiceNo: 'EXP-1', allocatedAmount: 2000, invoiceTotal: 2000 },
          { sourceType: 'ASSET_AP_INVOICE', invoiceId: 'a1', invoiceNo: 'AP-1', allocatedAmount: 2500, invoiceTotal: 2500 },
        ],
        notes: 'Remaining ₹2,500 invoice pending from vendor',
      },
    }), res);

    expect(res.statusCode).toBe(200);
    expect(inserted.map((r) => r[2])).toEqual(['PURCHASE_ORDER', 'EXPENSE', 'ASSET_AP_INVOICE']);
    expect(res.body.data.tally).toEqual({
      bankAmount: 10000,
      linkedTotal: 7500,
      deviation: -2500,
      remainingAmount: 2500,
      overAmount: 0,
      status: 'PARTIAL',
      count: 3,
    });
    expect(res.body.data.needsRecheck).toBe(true);
    expect(res.body.data.isReviewed).toBe(true);
  });

  test('DEBIT returns OVER_ALLOCATED when linked total exceeds bank debit', async () => {
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM bank_txn t')) {
          return [{ id: TXN_ID, debit: '4000.00', credit: '0.00', description: 'Short payout' }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async () => 1),
    }));

    const res = mockRes();
    await bankCtrl.saveTransactionLinks(makeReq({
      body: {
        links: [
          { sourceType: 'PURCHASE_ORDER', invoiceId: 'p1', invoiceNo: 'PO-9', allocatedAmount: 4500, invoiceTotal: 4500 },
        ],
      },
    }), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.tally.status).toBe('OVER_ALLOCATED');
    expect(res.body.data.tally.overAmount).toBe(500);
    expect(res.body.data.needsRecheck).toBe(true);
  });

  test('getTransactionLinks loads transaction direction, allowedModules, saved links & tally', async () => {
    jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async (sql) => {
      if (sql.includes('FROM bank_txn t')) {
        return [{
          id: TXN_ID,
          bank_account_id: '1',
          account_name: 'ICICI Main',
          account_number: '1234',
          txn_date: '2026-12-10',
          value_date: '2026-12-10',
          description: 'Vendor batch',
          debit: '10000.00',
          credit: '0.00',
          balance: '50000.00',
          gst_treatment: 'Purchase: ITC to verify',
          gst_reviewed: true,
          gst_needs_recheck: true,
          gst_notes: 'Partial',
        }];
      }
      if (sql.includes('FROM bank_txn_invoice_allocations')) {
        return [{
          id: 'al-1',
          invoice_source: 'PURCHASE_ORDER',
          invoice_id: 'p1',
          invoice_no: 'PO-1',
          invoice_date: '2026-12-08',
          party_name: 'Milk Vendor',
          party_gstin: '33AAAAA0000A1Z5',
          invoice_taxable: '5000.00',
          invoice_cgst: '450.00',
          invoice_sgst: '450.00',
          invoice_igst: '0.00',
          invoice_total: '5900.00',
          allocated_amount: '5900.00',
          needs_recheck: false,
        }];
      }
      return [];
    });

    const res = mockRes();
    await bankCtrl.getTransactionLinks(makeReq(), res);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.transaction.direction).toBe('DEBIT');
    expect(res.body.data.transaction.allowedModules).toEqual(['sales', 'purchase', 'expense', 'asset']);
    expect(res.body.data.tally.status).toBe('PARTIAL');
    expect(res.body.data.tally.remainingAmount).toBe(4100);
    expect(res.body.data.links[0].module).toBe('purchase');
  });

  test('listTransactions enriches rows with link_tally_status, linked_count & deviation', async () => {
    jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async (sql) => {
      if (sql.includes('COUNT(*)::int as total_count')) {
        return [{ total_count: 1, total_debit: '10000.00', total_credit: '0.00' }];
      }
      if (sql.includes('FROM bank_txn_invoice_allocations')) {
        return [
          { txn_id: TXN_ID, id: 'a1', invoice_source: 'PURCHASE_ORDER', invoice_id: 'p1', invoice_no: 'PO-1', party_name: 'V1', invoice_total: '6000.00', allocated_amount: '6000.00' },
          { txn_id: TXN_ID, id: 'a2', invoice_source: 'EXPENSE', invoice_id: 'e1', invoice_no: 'EXP-1', party_name: 'V2', invoice_total: '4000.00', allocated_amount: '4000.00' },
        ];
      }
      if (sql.includes('SELECT DISTINCT txn_type')) return [];
      return [{
        id: TXN_ID,
        bank_account_id: '1',
        account_name: 'ICICI',
        txn_date: '2026-12-10',
        debit: '10000.00',
        credit: '0.00',
        balance: '50000.00',
        gst_treatment: 'Purchase: ITC to verify',
        gst_reviewed: true,
        gst_needs_recheck: false,
      }];
    });

    const res = mockRes();
    await bankCtrl.listTransactions(makeReq({ query: {} }), res);

    expect(res.statusCode).toBe(200);
    const row = res.body.data.rows[0];
    expect(row.link_direction).toBe('DEBIT');
    expect(row.linked_count).toBe(2);
    expect(row.linked_total).toBe(10000);
    expect(row.link_deviation).toBe(0);
    expect(row.link_tally_status).toBe('TALLIED');
  });
});
