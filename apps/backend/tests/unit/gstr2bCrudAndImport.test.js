const prisma = require('../../src/database/prisma');
const bankCtrl = require('../../src/modules/finance/bankStatement.controller');

describe('GSTR-2B CRUD, Right Sidebar Support, Parser Bugfixes & Cross-Match', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function mockRes() {
    return {
      statusCode: 200,
      headers: {},
      body: null,
      status: jest.fn(function status(code) { this.statusCode = code; return this; }),
      setHeader: jest.fn(function setHeader(k, v) { this.headers[k] = v; }),
      json: jest.fn(function json(payload) { this.body = payload; return this; }),
      send: jest.fn(function send(payload) { this.body = payload; return this; }),
    };
  }

  test('importGstr2b CSV excludes Supplier GSTIN from supplier_name and reads multi-row portal headers', async () => {
    const csvSample = [
      'GSTR-2B Auto-Drafted ITC Statement',
      'Period: November 2026',
      'Supplier GSTIN,Supplier Name,Invoice Number,Invoice Date,Taxable Value,Central Tax (CGST),State/UT Tax (SGST),Integrated Tax (IGST),Invoice Value',
      '33AAACC1206D1ZB,ACME INGREDIENTS PVT LTD,INV-2026-001,05-Nov-2026,10000,900,900,0,11800',
      '29AABCB5512K1Z4,BENGALURU PACKAGING,BL/26-27/104,12-Nov-2026,10000,0,0,1800,11800',
    ].join('\n');

    const insertedCalls = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('INSERT INTO bank_gstr2b_entries')) {
          insertedCalls.push(args);
        }
        return 1;
      }),
    }));

    const req = {
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1', name: 'CA' },
      file: { originalname: 'gstr2b.csv', buffer: Buffer.from(csvSample, 'utf8') },
      body: {},
    };
    const res = mockRes();

    await bankCtrl.importGstr2b(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, importedCount: 2 });
    expect(insertedCalls[0][3]).toBe('33AAACC1206D1ZB'); // supplier_gstin
    expect(insertedCalls[0][4]).toBe('ACME INGREDIENTS PVT LTD'); // NOT 33AAACC1206D1ZB!
    expect(insertedCalls[0][5]).toBe('INV-2026-001');
    expect(insertedCalls[0][6]).toBe('2026-11-05');
    expect(insertedCalls[0][7]).toBe('10000.00');
    expect(insertedCalls[0][8]).toBe('900.00');
    expect(insertedCalls[1][4]).toBe('BENGALURU PACKAGING');
    expect(insertedCalls[1][10]).toBe('1800.00');
  });

  test('importGstr2b parses official GST Portal GSTR-2B JSON format cleanly', async () => {
    const portalJson = {
      data: {
        rtnprd: '112026',
        docdata: {
          b2b: [
            {
              ctin: '33AAACC1206D1ZB',
              trdnm: 'SOUTH INDIA DAIRIES',
              inv: [
                {
                  inum: 'SID/26/99',
                  dt: '18-11-2026',
                  val: 11800,
                  itcavl: 'Y',
                  items: [{ txval: 10000, cgst: 900, sgst: 900, igst: 0 }],
                },
              ],
            },
          ],
        },
      },
    };

    const insertedCalls = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('INSERT INTO bank_gstr2b_entries')) insertedCalls.push(args);
        return 1;
      }),
    }));

    const req = {
      user: { id: 'u1', role: 'MAIN_MASTER', companyId: 'comp-1' },
      file: { originalname: 'gstr2b_nov.json', buffer: Buffer.from(JSON.stringify(portalJson), 'utf8') },
      body: {},
    };
    const res = mockRes();

    await bankCtrl.importGstr2b(req, res);
    expect(res.body).toEqual({ success: true, importedCount: 1 });
    expect(insertedCalls[0][4]).toBe('SOUTH INDIA DAIRIES');
    expect(insertedCalls[0][5]).toBe('SID/26/99');
    expect(insertedCalls[0][6]).toBe('2026-11-18');
    expect(insertedCalls[0][8]).toBe('900.00');
  });

  test('createGstr2bEntry, updateGstr2bEntry & deleteGstr2bEntry validate fields & write audit log', async () => {
    const reqBad = {
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1' },
      body: { supplierGstin: 'BADGSTIN', invoiceNo: 'INV-1' },
    };
    const resBad = mockRes();
    await bankCtrl.createGstr2bEntry(reqBad, resBad);
    expect(resBad.statusCode).toBe(400);

    // Mutually exclusive IGST vs CGST+SGST
    const reqTaxConflict = {
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1' },
      body: { supplierGstin: '33AAACC1206D1ZB', invoiceNo: 'INV-1', cgstAmount: 900, sgstAmount: 900, igstAmount: 1800 },
    };
    const resConflict = mockRes();
    await bankCtrl.createGstr2bEntry(reqTaxConflict, resConflict);
    expect(resConflict.statusCode).toBe(400);

    // Create + Update + Delete happy paths
    const auditLogs = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('INSERT INTO bank_gstr2b_entries')) {
          return [{ id: 'g2b-1', supplier_gstin: '33AAACC1206D1ZB', supplier_name: 'ACME FOODS', invoice_no: 'INV-100', invoice_value: '11800.00' }];
        }
        if (sql.includes('SELECT id::text as id')) {
          return [{ id: 'g2b-1', supplier_gstin: '33AAACC1206D1ZB', supplier_name: '33AAACC1206D1ZB', invoice_no: 'INV-100', invoice_value: '11800.00' }];
        }
        if (sql.includes('UPDATE bank_gstr2b_entries')) {
          return [{ id: 'g2b-1', supplier_gstin: '33AAACC1206D1ZB', supplier_name: 'ACME FOODS PVT LTD', invoice_no: 'INV-100', invoice_value: '11800.00' }];
        }
        if (sql.includes('DELETE FROM bank_gstr2b_entries')) {
          return [{ id: 'g2b-1', supplier_gstin: '33AAACC1206D1ZB', supplier_name: 'ACME FOODS PVT LTD', invoice_no: 'INV-100', invoice_value: '11800.00' }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (_sql, ...args) => {
        auditLogs.push(args);
        return 1;
      }),
    }));

    const resCreate = mockRes();
    await bankCtrl.createGstr2bEntry({
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1' },
      body: {
        supplierGstin: '33AAACC1206D1ZB',
        supplierName: 'ACME FOODS',
        invoiceNo: 'INV-100',
        invoiceDate: '2026-11-10',
        taxableAmount: 10000,
        cgstAmount: 900,
        sgstAmount: 900,
      },
    }, resCreate);
    expect(resCreate.statusCode).toBe(201);
    expect(resCreate.body.data.invoice_no).toBe('INV-100');

    const resUpdate = mockRes();
    await bankCtrl.updateGstr2bEntry({
      params: { id: 'g2b-1' },
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1' },
      body: {
        supplierGstin: '33AAACC1206D1ZB',
        supplierName: 'ACME FOODS PVT LTD',
        invoiceNo: 'INV-100',
        taxableAmount: 10000,
        cgstAmount: 900,
        sgstAmount: 900,
      },
    }, resUpdate);
    expect(resUpdate.statusCode).toBe(200);
    expect(resUpdate.body.data.supplier_name).toBe('ACME FOODS PVT LTD');

    const resDel = mockRes();
    await bankCtrl.deleteGstr2bEntry({
      params: { id: 'g2b-1' },
      user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1' },
    }, resDel);
    expect(resDel.statusCode).toBe(200);
    expect(auditLogs.length).toBe(3);
  });

  test('reconcileGstr2b auto-marks matched Yes and tax mismatches across bank GST reviews', async () => {
    const updates = [];
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb) => cb({
      $queryRawUnsafe: jest.fn(async (sql) => {
        if (sql.includes('FROM bank_gstr2b_entries')) {
          return [
            {
              id: 'g1', supplier_gstin: '33AAACC1206D1ZB', invoice_no: 'INV-2026-001',
              taxable_amount: '10000', cgst_amount: '900', sgst_amount: '900', igst_amount: '0', itc_availability: 'Yes',
            },
            {
              id: 'g2', supplier_gstin: '29AABCB5512K1Z4', invoice_no: 'BL/26-27/104',
              taxable_amount: '10000', cgst_amount: '0', sgst_amount: '0', igst_amount: '1800', itc_availability: 'Yes',
            },
          ];
        }
        if (sql.includes('FROM bank_txn_gst')) {
          return [
            {
              txn_id: 'txn-1', invoice_no: 'INV-2026-001', gstin: '33AAACC1206D1ZB',
              taxable_amount: '10000', cgst_amount: '900', sgst_amount: '900', igst_amount: '0', found_in_gstr2b: 'Not Checked',
            },
            {
              txn_id: 'txn-2', invoice_no: 'BL/26-27/104', gstin: '29AABCB5512K1Z4',
              taxable_amount: '10000', cgst_amount: '0', sgst_amount: '0', igst_amount: '900', found_in_gstr2b: 'Not Checked',
            },
          ];
        }
        if (sql.includes('FROM bank_txn_invoice_allocations')) {
          return [];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        if (sql.includes('UPDATE bank_txn_gst')) updates.push(args);
        return 1;
      }),
    }));

    const res = mockRes();
    await bankCtrl.reconcileGstr2b({ user: { id: 'u1', role: 'ACCOUNTANT', companyId: 'comp-1' } }, res);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toEqual({ gstrCount: 2, checkedReviews: 2, matchedCount: 1, mismatchCount: 1 });
    expect(updates).toEqual([
      ['Yes', 'txn-1', 'comp-1'],
      ['Mismatch (Amt / GSTIN)', 'txn-2', 'comp-1'],
    ]);
  });

  test('downloadGstr2bTemplate sends valid xlsx attachment', async () => {
    const res = mockRes();
    await bankCtrl.downloadGstr2bTemplate({}, res);
    expect(res.headers['Content-Type']).toMatch(/spreadsheetml\.sheet/);
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(1000);
  });
});
