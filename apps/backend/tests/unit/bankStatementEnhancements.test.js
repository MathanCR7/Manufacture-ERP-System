const prisma = require('../../src/database/prisma');
const bankCtrl = require('../../src/modules/finance/bankStatement.controller');
const {
  normalizeErpPaymentStatus,
  parseErpInvoiceAttachments
} = require('../../src/modules/finance/bankStatement.utils');

describe('Bank Statement & GST Enhancements', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('normalizeErpPaymentStatus', () => {
    it('normalizes PO, Expense, Sales, and Asset payment statuses to PAID / PARTIAL / UNPAID', () => {
      expect(normalizeErpPaymentStatus({ rawStatus: 'PAID' })).toBe('PAID');
      expect(normalizeErpPaymentStatus({ rawStatus: 'Paid' })).toBe('PAID');
      expect(normalizeErpPaymentStatus({ rawStatus: 'PARTIALLY_PAID' })).toBe('PARTIAL');
      expect(normalizeErpPaymentStatus({ rawStatus: 'PARTIAL' })).toBe('PARTIAL');
      expect(normalizeErpPaymentStatus({ rawStatus: 'UNPAID' })).toBe('UNPAID');
      expect(normalizeErpPaymentStatus({ rawStatus: 'Open', paidAmount: 0, totalAmount: 1000 })).toBe('UNPAID');
      expect(normalizeErpPaymentStatus({ rawStatus: 'PENDING', paidAmount: 450, totalAmount: 1000 })).toBe('PARTIAL');
      expect(normalizeErpPaymentStatus({ rawStatus: 'PENDING', paidAmount: 1000, totalAmount: 1000 })).toBe('PAID');
      expect(normalizeErpPaymentStatus({ rawStatus: 'Yes', source: 'GSTR2B' })).toBe('Yes');
    });
  });

  describe('parseErpInvoiceAttachments', () => {
    it('parses PO JSON array, Expense JSON array, Sales attachment_url, and internal_note ATTACHMENT tags', () => {
      const poFiles = parseErpInvoiceAttachments({
        rawAttachment: JSON.stringify([
          { id: 'f1', name: 'PO_Inv.pdf', url: '/uploads/invoices/PO-001/po.pdf', type: 'application/pdf' }
        ])
      });
      expect(poFiles).toHaveLength(1);
      expect(poFiles[0]).toMatchObject({
        name: 'PO_Inv.pdf',
        url: '/uploads/invoices/PO-001/po.pdf',
        type: 'application/pdf'
      });

      const salesFiles = parseErpInvoiceAttachments({
        rawAttachment: '/uploads/orders/inv-101.png',
        extraNote: 'Order note [[ATTACHMENT:[{"id":"att2","url":"/uploads/orders/inv-102.pdf","filename":"inv-102.pdf"}]]]'
      });
      expect(salesFiles).toHaveLength(2);
      expect(salesFiles.map((f) => f.url)).toEqual([
        '/uploads/orders/inv-101.png',
        '/uploads/orders/inv-102.pdf'
      ]);

      expect(parseErpInvoiceAttachments({ rawAttachment: '' })).toEqual([]);
      expect(parseErpInvoiceAttachments({ rawAttachment: '[]' })).toEqual([]);
    });
  });

  describe('createSingleTransaction', () => {
    it('creates a single manual bank transaction, GST row, and TXN_CREATE audit log', async () => {
      const execCalls = [];
      jest.spyOn(prisma, '$queryRawUnsafe').mockImplementation(async (sql) => {
        if (sql.includes('FROM bank_statement_accounts')) {
          return [{ id: '1', account_name: 'ICICI Current', company_id: 'comp-1' }];
        }
        return [];
      });
      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => {
        const fakeTx = {
          $executeRawUnsafe: jest.fn(async (sql, ...args) => {
            execCalls.push({ sql, args });
            return 1;
          }),
          $queryRawUnsafe: jest.fn(async () => [])
        };
        return cb(fakeTx);
      });

      const req = {
        user: { id: 'u1', name: 'Admin', companyId: 'comp-1', role: 'ADMIN' },
        body: {
          bankAccountId: '1',
          txnDate: '2026-12-03',
          description: 'UPI/DR/987654321098/MILK VENDOR',
          debit: 1500,
          credit: 0,
          remarks: 'Manual single test entry'
        }
      };
      const res = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
      };

      await bankCtrl.createSingleTransaction(req, res);

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.debit).toBe('1500.00');
      expect(res.body.data.txnDate).toBe('2026-12-03');
      expect(execCalls.some((c) => c.sql.includes('INSERT INTO bank_txn'))).toBe(true);
      expect(execCalls.some((c) => c.sql.includes('INSERT INTO bank_txn_gst'))).toBe(true);
      expect(execCalls.some((c) => c.sql.includes("'TXN_CREATE'"))).toBe(true);
    });

    it('rejects duplicate single transaction with HTTP 409', async () => {
      jest.spyOn(prisma, '$queryRawUnsafe').mockResolvedValue([
        { id: '1', account_name: 'ICICI Current', company_id: 'comp-1' }
      ]);
      jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => {
        const fakeTx = {
          $executeRawUnsafe: jest.fn().mockResolvedValue(1),
          $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: 'existing-txn' }])
        };
        return cb(fakeTx);
      });

      const req = {
        user: { id: 'u1', name: 'Admin', companyId: 'comp-1', role: 'ADMIN' },
        body: {
          bankAccountId: '1',
          txnDate: '2026-12-03',
          description: 'NEFT/DR/ABC/VENDOR',
          debit: 2500
        }
      };
      const res = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
      };

      await bankCtrl.createSingleTransaction(req, res);

      expect(res.statusCode).toBe(409);
      expect(res.body.success).toBe(false);
    });
  });

  describe('searchErpInvoices payment status & invoice attachments', () => {
    it('returns normalized payment_status and invoice_files across PO, Expense, and Sales', async () => {
      jest.spyOn(prisma, '$queryRawUnsafe').mockResolvedValue([
        {
          invoice_source: 'PURCHASE_ORDER',
          invoice_id: 'po-1',
          invoice_no: 'PO-000040',
          running_ref: 'PO-000040',
          invoice_date: '2026-12-01',
          party_name: 'Dairy Farms',
          party_phone: '9999999999',
          party_gstin: '',
          hsn_sac: '',
          nature: 'Purchase / Input',
          taxable_amount: '1000.00',
          cgst_amount: '0.00',
          sgst_amount: '0.00',
          igst_amount: '0.00',
          invoice_total: '1000.00',
          paid_amount: '400.00',
          payment_status: 'PARTIALLY_PAID',
          raw_attachment: JSON.stringify([{ id: 'f1', name: 'bill.pdf', url: '/uploads/invoices/PO-000040/bill.pdf' }]),
          attachment_note: '',
          search_blob: 'PO-000040 Dairy Farms',
          in_gstr2b: false
        },
        {
          invoice_source: 'EXPENSE',
          invoice_id: 'exp-1',
          invoice_no: 'EXP-0012',
          running_ref: 'EXP-0012',
          invoice_date: '2026-12-02',
          party_name: 'Power Utility',
          party_phone: '',
          party_gstin: '',
          hsn_sac: '9987',
          nature: 'Expense / Input',
          taxable_amount: '500.00',
          cgst_amount: '45.00',
          sgst_amount: '45.00',
          igst_amount: '0.00',
          invoice_total: '590.00',
          paid_amount: '0.00',
          payment_status: 'UNPAID',
          raw_attachment: '',
          attachment_note: '',
          search_blob: 'EXP-0012 Power Utility',
          in_gstr2b: false
        }
      ]);

      const req = {
        user: { id: 'u1', companyId: 'comp-1', role: 'ADMIN' },
        query: { search: '', source: 'ALL' }
      };
      const res = {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
      };

      await bankCtrl.searchErpInvoices(req, res);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data[0]).toMatchObject({
        invoice_no: 'PO-000040',
        payment_status: 'PARTIAL',
        paid_amount: 400,
        due_amount: 600,
        has_invoice_file: true
      });
      expect(res.body.data[0].invoice_files).toHaveLength(1);
      expect(res.body.data[1]).toMatchObject({
        invoice_no: 'EXP-0012',
        payment_status: 'UNPAID',
        has_invoice_file: false,
        invoice_files: []
      });
    });
  });
});
