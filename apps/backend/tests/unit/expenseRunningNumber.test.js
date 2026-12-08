const prisma = require('../../src/database/prisma');
const { backfillMissingExpenseNumbers } = require('../../src/database/migrations/ensure_expense_and_asset_schema');
const financeController = require('../../src/modules/finance/finance.controller');

describe('Expense Running Numbering & Safeguards', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('backfillMissingExpenseNumbers assigns sequential EXP-XXXXXX only to unnumbered rows in creation order', async () => {
    const mockDb = {
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('WHERE "expenseNumber" IS NULL')) {
          return [{ id: '947ba15b-295d-411a-ad7a-c9ae0b150faf' }, { id: 'another-legacy-id' }];
        }
        if (sql.includes('MAX(CAST(SUBSTRING')) {
          return [{ max_num: 171 }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async () => 1),
    };

    const count = await backfillMissingExpenseNumbers(mockDb);
    expect(count).toBe(2);
    expect(mockDb.$executeRawUnsafe).toHaveBeenCalledTimes(2);
    expect(mockDb.$executeRawUnsafe).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('UPDATE "Expense" SET "expenseNumber" = $1'),
      'EXP-000172',
      '947ba15b-295d-411a-ad7a-c9ae0b150faf'
    );
    expect(mockDb.$executeRawUnsafe).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE "Expense" SET "expenseNumber" = $1'),
      'EXP-000173',
      'another-legacy-id'
    );
  });

  test('backfillMissingExpenseNumbers makes zero updates when all expenses already have running numbers', async () => {
    const mockDb = {
      $queryRawUnsafe: jest.fn(async () => []),
      $executeRawUnsafe: jest.fn(async () => 0),
    };
    const count = await backfillMissingExpenseNumbers(mockDb);
    expect(count).toBe(0);
    expect(mockDb.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  test('getNextExpenseNumber uses numeric max and ignores narrower string formats', async () => {
    jest.spyOn(prisma, '$queryRawUnsafe').mockResolvedValueOnce([{ max_num: 171 }]);
    const req = {};
    const res = { json: jest.fn() };
    const next = jest.fn();

    await financeController.getNextExpenseNumber(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ success: true, nextNumber: 'EXP-000172' });
  });

  test('updateExpense auto-assigns next EXP-XXXXXX when editing an unnumbered legacy expense', async () => {
    const legacyRow = {
      id: '947ba15b-295d-411a-ad7a-c9ae0b150faf',
      expenseNumber: null,
      title: 'PEST CONTORL 3MONTH',
      amount: 23010,
      category: 'REPAIR AND MAINTENANCE',
      categoryId: 'cat-1',
      date: new Date('2026-11-04T00:00:00Z'),
      notes: null,
      attachments: null,
      isSupplierExpense: true,
      supplierId: 'sup-1',
      supplierName: 'FREEDOM PEST CONTROL SERVICE',
      supplierGstin: '33IGQPS2778H1ZL',
      invoiceNo: null,
      invoiceDate: null,
      taxableAmount: 19500,
      gstPercentage: 18,
      cgstAmount: 1755,
      sgstAmount: 1755,
      igstAmount: 0,
      totalAmount: 23010,
      isInterState: false,
      hsnSacCode: null,
      paymentMode: 'CASH',
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      paymentRef: null,
      paymentImage: null,
      paymentNotes: null,
      shippingAmount: 0,
      packingAmount: 0,
      loadingAmount: 0,
      otherCharges: 0,
      discountAmount: 0,
    };

    jest.spyOn(prisma.expense, 'findUnique').mockResolvedValueOnce(legacyRow);
    jest.spyOn(prisma.expenseCategory, 'findUnique').mockResolvedValueOnce({ id: 'cat-1', name: 'REPAIR AND MAINTENANCE' });
    jest.spyOn(prisma, '$queryRawUnsafe').mockResolvedValueOnce([{ max_num: 171 }]);
    const updateSpy = jest.spyOn(prisma.expense, 'update').mockImplementation(async ({ data }) => ({
      ...legacyRow,
      ...data,
      expenseCategory: { id: 'cat-1', name: 'REPAIR AND MAINTENANCE' },
      user: { id: 'u1', name: 'Admin', email: 'admin@erp.local' },
    }));
    jest.spyOn(prisma.auditLog, 'create').mockResolvedValueOnce({});
    const notifService = require('../../src/modules/notifications/notifications.service');
    jest.spyOn(notifService, 'createNotification').mockResolvedValueOnce(null);

    const req = {
      params: { id: legacyRow.id },
      user: { id: 'u1', role: 'ACCOUNTANT', name: 'Accountant' },
      headers: {},
      body: {
        expenseNumber: '',
        title: 'PEST CONTORL 3MONTH',
        amount: 23010,
        category: 'REPAIR AND MAINTENANCE',
        categoryId: 'cat-1',
        date: '2026-11-04',
      },
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await financeController.updateExpense(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(updateSpy).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: legacyRow.id },
      data: expect.objectContaining({ expenseNumber: 'EXP-000172' }),
    }));
  });

  test('bankStatement query uses EXPENSE running number cleanly and never falls back to raw UUID e.id', async () => {
    const bankCtrl = require('../../src/modules/finance/bankStatement.controller');
    const spy = jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async (sql) => {
      if (sql.includes("FROM bank_txn_gst")) return [];
      expect(sql).toContain("COALESCE(NULLIF(TRIM(e.\"invoiceNo\"), ''), NULLIF(TRIM(e.\"expenseNumber\"), ''), 'EXP-' || UPPER(LEFT(e.id, 8)))");
      expect(sql).not.toContain('COALESCE(NULLIF(e."invoiceNo", \'\'), NULLIF(e."expenseNumber", \'\'), e.id)');
      return [{
        invoice_source: 'EXPENSE',
        invoice_id: '947ba15b-295d-411a-ad7a-c9ae0b150faf',
        invoice_no: 'EXP-000172',
        running_ref: 'EXP-000172',
        invoice_date: '2026-11-04',
        party_name: 'FREEDOM PEST CONTROL SERVICE',
        party_phone: '4272447523',
        party_gstin: '33IGQPS2778H1ZL',
        hsn_sac: '',
        nature: 'Expense / Input',
        taxable_amount: 19500,
        cgst_amount: 1755,
        sgst_amount: 1755,
        igst_amount: 0,
        invoice_total: 23010,
        paid_amount: 0,
        payment_status: 'UNPAID',
        raw_attachment: '',
        attachment_note: '',
        search_blob: 'EXP-000172 FREEDOM PEST CONTROL SERVICE',
        in_gstr2b: false,
      }];
    });

    const req = { query: { search: 'FREEDOM', source: 'EXPENSE' }, user: { companyId: 'c1' } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await bankCtrl.searchErpInvoices(req, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: [expect.objectContaining({ invoice_no: 'EXP-000172', running_ref: 'EXP-000172', party_name: 'FREEDOM PEST CONTROL SERVICE' })],
    }));
    spy.mockRestore();
  });
});
