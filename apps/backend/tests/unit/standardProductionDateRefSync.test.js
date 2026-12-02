const prisma = require('../../src/database/prisma');
const {
  generateNextBatchReferenceForDate,
  syncBatchReferenceForDay1Date
} = require('../../src/modules/production/services/standardProductionDay.service');

describe('Day 1 Date -> PRODYYYYMMDD-XXXX Running Reference Sync', () => {
  it('generates PRODYYYYMMDD-0001 when no batches exist for the date', async () => {
    const fakeTx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([])
    };

    const res = await generateNextBatchReferenceForDate(fakeTx, '2026-09-19', null);
    expect(res).toEqual({
      isoDate: '2026-09-19',
      datePrefix: 'PROD20260919',
      referenceNo: 'PROD20260919-0001'
    });
  });

  it('finds highest numeric sequence among existing rows for that date (excluding current batch)', async () => {
    const fakeTx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([
        { reference_no: 'PROD20260919-0001', batch_no: 'PROD20260919-0001' },
        { reference_no: 'PROD20260919-0002', batch_no: 'PROD20260919-0002' },
        { reference_no: 'PROD20260919-0010', batch_no: 'PROD20260919-0010' }
      ])
    };

    const res = await generateNextBatchReferenceForDate(fakeTx, '2026-09-19', 'batch-1');
    expect(res.referenceNo).toBe('PROD20260919-0011');
    expect(fakeTx.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('FROM production_batches'),
      'PROD20260919-%',
      'batch-1'
    );
  });

  it('updates reference_no, batch_no, start_date and downstream tables without deleting data when Day 1 date changes', async () => {
    const queryCalls = [];
    const execCalls = [];
    const fakeTx = {
      $queryRawUnsafe: jest.fn(async (sql, ...args) => {
        queryCalls.push({ sql, args });
        if (sql.includes('WHERE id = $1')) {
          return [{
            id: 'batch-1',
            reference_no: 'PROD20261201-0001',
            batch_no: 'PROD20261201-0001',
            start_date: new Date('2026-12-01T00:00:00Z'),
            expiry_days: 365
          }];
        }
        return [];
      }),
      $executeRawUnsafe: jest.fn(async (sql, ...args) => {
        execCalls.push({ sql, args });
        return 1;
      })
    };

    const synced = await syncBatchReferenceForDay1Date(fakeTx, 'batch-1', '2026-09-19');
    expect(synced).toEqual({
      oldRef: 'PROD20261201-0001',
      referenceNo: 'PROD20260919-0001',
      batchNo: 'PROD20260919-0001',
      startDate: '2026-09-19',
      changed: true
    });

    const sqlTexts = execCalls.map(c => c.sql);
    expect(sqlTexts.some(s => s.includes('UPDATE production_batches'))).toBe(true);
    expect(sqlTexts.some(s => s.includes('UPDATE finished_product_stock_lots'))).toBe(true);
    expect(sqlTexts.some(s => s.includes('UPDATE product_stock_movements'))).toBe(true);
    expect(sqlTexts.some(s => s.includes('UPDATE production_barcode_labels'))).toBe(true);
    expect(sqlTexts.some(s => /\bDELETE\b/i.test(s))).toBe(false);
  });

  it('preserves existing running number when Day 1 stays on the same YYYYMMDD prefix', async () => {
    const fakeTx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{
        id: 'batch-1',
        reference_no: 'PROD20260919-0002',
        batch_no: 'PROD20260919-0002',
        start_date: new Date('2026-09-19T00:00:00Z'),
        expiry_days: 180
      }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1)
    };

    const synced = await syncBatchReferenceForDay1Date(fakeTx, 'batch-1', '2026-09-19');
    expect(synced).toEqual({
      oldRef: 'PROD20260919-0002',
      referenceNo: 'PROD20260919-0002',
      batchNo: 'PROD20260919-0002',
      startDate: '2026-09-19',
      changed: false
    });
    expect(fakeTx.$executeRawUnsafe).toHaveBeenCalledTimes(1);
  });

  afterAll(async () => {
    await prisma.$disconnect().catch(() => {});
  });
});
