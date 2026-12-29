const prisma = require('../../src/database/prisma');
const financeCtrl = require('../../src/modules/finance/finance.controller');

describe('Finance Dashboard Live Data (no legacy demo bank_accounts)', () => {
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

  function makeReq(query = {}) {
    return {
      user: { id: 'u1', role: 'ADMIN', companyId: 'comp-1' },
      query,
    };
  }

  test('uses live bank_statement_accounts + latest bank_txn.balance and never queries demo bank_accounts for Treasury', async () => {
    const executedSql = [];
    jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async (sql) => {
      executedSql.push(sql);
      if (sql.includes('FROM bank_statement_accounts a')) {
        return [
          {
            id: '1',
            account_name: 'SBI',
            bank_name: 'State Bank of India',
            account_number: '45131096404',
            ifsc_code: 'SBIN0001234',
            account_type: 'BANK',
            opening_balance: '0.00',
            txn_count: 252,
            total_inward: '4367715.00',
            total_outward: '4357946.74',
            latest_balance: '4671.46',
          },
        ];
      }
      if (sql.includes('FROM v_gst_register')) {
        return [{ itc_balance: '0', output_liability: '0', net_gst_payable: '0', carry_forward_itc: '0' }];
      }
      if (sql.includes('FROM v_finance_documents') && sql.includes('total_billed')) {
        return [{ total_billed: '0', total_paid: '0', total_advance: '0', total_outstanding: '0', overdue_count: 0, overdue_amount: '0' }];
      }
      if (sql.includes('needs_review_count')) {
        return [{ txn_count: 252, total_inward: '4367715.00', total_outward: '4357946.74', needs_review_count: 10, reviewed_count: 242, sales_receipts_total: '0', itc_tax_total: '0' }];
      }
      if (sql.includes('total_parties')) {
        return [{ total_parties: 5, customers: 3, suppliers: 2 }];
      }
      if (sql.includes('ledger_entries')) {
        return [{ ledger_entries: 12 }];
      }
      return [];
    });

    const res = mockRes();
    const next = jest.fn();
    await financeCtrl.getFinanceDashboard(makeReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);

    // Must NEVER query legacy demo bank_accounts table directly for Treasury balances
    const legacyBalanceQuery = executedSql.find((s) => s.includes('FROM bank_accounts'));
    expect(legacyBalanceQuery).toBeUndefined();

    // Must exclude soft-deleted statement accounts and pull latest running balance
    const stmtQuery = executedSql.find((s) => s.includes('FROM bank_statement_accounts a'));
    expect(stmtQuery).toContain('COALESCE(a.is_deleted, false) = false');
    expect(stmtQuery).toContain('latest_balance');

    const { kpi, bankBalances, bankStatementAccounts, bankLedgerSummary } = res.body.data;
    expect(bankBalances).toEqual([
      {
        id: '1',
        name: 'SBI',
        type: 'BANK',
        current_balance: 4671.46,
        account_number: '45131096404',
        ifsc_code: 'SBIN0001234',
        bank_name: 'State Bank of India',
        txn_count: 252,
      },
    ]);
    expect(kpi.totalLiquidCash).toBe(4671.46);
    expect(bankStatementAccounts[0].current_balance).toBe(4671.46);
    expect(bankLedgerSummary.currentLedgerBalance).toBe(4671.46);
  });

  test('falls back to opening + inward - outward only when latest_balance is null', async () => {
    jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async (sql) => {
      if (sql.includes('FROM bank_statement_accounts a')) {
        return [
          {
            id: '2',
            account_name: 'Cash Box',
            bank_name: '',
            account_number: '',
            ifsc_code: '',
            account_type: 'CASH',
            opening_balance: '10000.00',
            txn_count: 2,
            total_inward: '5000.00',
            total_outward: '2500.00',
            latest_balance: null,
          },
        ];
      }
      if (sql.includes('FROM v_gst_register')) return [{}];
      if (sql.includes('total_billed')) return [{}];
      if (sql.includes('needs_review_count')) return [{}];
      if (sql.includes('total_parties')) return [{}];
      if (sql.includes('ledger_entries')) return [{}];
      return [];
    });

    const res = mockRes();
    const next = jest.fn();
    await financeCtrl.getFinanceDashboard(makeReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.data.bankBalances[0].current_balance).toBe(12500);
    expect(res.body.data.kpi.totalLiquidCash).toBe(12500);
  });

  test('returns empty Treasury and 0 liquid cash when no live bank_statement_accounts exist', async () => {
    jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async () => []);

    const res = mockRes();
    const next = jest.fn();
    await financeCtrl.getFinanceDashboard(makeReq(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.data.bankBalances).toEqual([]);
    expect(res.body.data.bankStatementAccounts).toEqual([]);
    expect(res.body.data.kpi.totalLiquidCash).toBe(0);
  });
});
