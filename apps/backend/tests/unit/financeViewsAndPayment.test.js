const { FINANCE_VIEW_DEFINITIONS, ensureFinanceViews } = require('../../src/database/migrations/ensure_finance_views');

jest.mock('../../src/database/prisma', () => ({
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn(),
  $transaction: jest.fn(),
}));

jest.mock('../../src/utils/auditAndNotify', () => ({
  emitModuleEvent: jest.fn(async () => null),
}));

const prisma = require('../../src/database/prisma');
const paymentController = require('../../src/modules/finance/payment.controller');

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = jest.fn((code) => { res.statusCode = code; return res; });
  res.json = jest.fn((payload) => { res.body = payload; return res; });
  return res;
}

describe('Finance SQL Views & Invoice-Only Payment Enforcement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('FINANCE_VIEW_DEFINITIONS restricts v_finance_documents receivables strictly to Tax Invoices & POS bills', async () => {
    const finDocDef = FINANCE_VIEW_DEFINITIONS.find((d) => d.name === 'v_finance_documents');
    expect(finDocDef).toBeDefined();
    expect(finDocDef.sql).toContain("'SALES_INVOICE'::text AS doc_type");
    expect(finDocDef.sql).toContain("co.type IN ('Invoice', 'Tax Invoice', 'POS')");
    expect(finDocDef.sql).toContain('co.deleted_at IS NULL');
    expect(finDocDef.sql).toContain('COALESCE(co.is_sample, false) = false');
    expect(finDocDef.sql).toContain("COALESCE(co.order_mode, '') <> 'SAMPLE'");
    expect(finDocDef.sql).not.toContain("WHERE co.type = 'Sales Order'");

    const mockDb = { $executeRawUnsafe: jest.fn(async () => 0) };
    const result = await ensureFinanceViews(mockDb, true);
    expect(result.applied).toBe(FINANCE_VIEW_DEFINITIONS.length);
    expect(result.errors).toEqual([]);
  });

  test('createPayment normalizes SALES_INVOICE allocations, rejects non-invoice IDs, and syncs Tax Invoice amount_paid', async () => {
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ id: 'cust-1', name: 'GK ASSOCIATES' }]) // Party exists
      .mockResolvedValueOnce([{ payment_no: 'RCT-000010' }]); // Latest receipt seq

    // Reject un-invoiced SO / Quotation / missing invoice
    prisma.$transaction.mockImplementationOnce(async (cb) => {
      const tx = {
        $queryRawUnsafe: jest.fn(async (sql) => {
          if (sql.includes('FROM v_finance_documents')) return [];
          return [];
        }),
        $executeRawUnsafe: jest.fn(async () => 1),
      };
      return cb(tx);
    });

    const reqReject = {
      user: { id: 'u-1' },
      body: {
        direction: 'IN',
        party_id: 'cust-1',
        amount: 1000,
        mode: 'BANK',
        allocations: [{ doc_type: 'SALES_ORDER', doc_id: 'so-unconverted', amount: 1000 }],
      },
    };
    const resReject = makeRes();
    await paymentController.createPayment(reqReject, resReject);
    expect(resReject.statusCode).toBe(400);
    expect(resReject.body.error).toMatch(/Tax Invoices or POS bills/i);

    // Accept valid Tax Invoice and update customer_orders.amount_paid & payment_status
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ id: 'cust-1', name: 'GK ASSOCIATES' }])
      .mockResolvedValueOnce([{ payment_no: 'RCT-000010' }]);

    const executedUpdates = [];
    const insertedAllocs = [];
    prisma.$transaction.mockImplementationOnce(async (cb) => {
      const tx = {
        $queryRawUnsafe: jest.fn(async (sql, ...args) => {
          if (sql.includes('FROM v_finance_documents')) return [{ doc_id: 'inv-1' }];
          if (sql.includes('INSERT INTO payments')) return [{ id: 101 }];
          if (sql.includes('INSERT INTO payment_allocations')) {
            insertedAllocs.push(args);
            return [];
          }
          if (sql.includes('FROM customer_orders')) return [{ id: 'inv-1', grand_total: 1000, amount_paid: 0 }];
          return [];
        }),
        $executeRawUnsafe: jest.fn(async (sql, ...args) => {
          executedUpdates.push({ sql, args });
          return 1;
        }),
      };
      return cb(tx);
    });

    const reqAccept = {
      user: { id: 'u-1' },
      body: {
        direction: 'IN',
        party_id: 'cust-1',
        amount: 1000,
        mode: 'NEFT',
        allocations: [{ doc_type: 'SALES_ORDER', doc_id: 'inv-1', amount: 1000 }],
      },
    };
    const resAccept = makeRes();
    await paymentController.createPayment(reqAccept, resAccept);
    expect(resAccept.statusCode).toBe(201);
    expect(insertedAllocs[0][1]).toBe('SALES_INVOICE');
    expect(executedUpdates).toHaveLength(1);
    expect(executedUpdates[0].args).toEqual([1000, 'PAID', 'inv-1']);
  });
});
