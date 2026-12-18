import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REPORT_PAGE_SIZE,
  extractDefaultSearchValues,
  matchesReportFilterRow,
  normalizeReportFilterOption,
  paginateReportRows,
} from '../reportTablePagination.js';

test('normalizeReportFilterOption and matchesReportFilterRow support scalar and {value,label} filters cleanly', () => {
  assert.deepEqual(normalizeReportFilterOption('APPROVED'), { value: 'APPROVED', label: 'APPROVED' });
  assert.deepEqual(normalizeReportFilterOption({ value: 'EXEMPT', label: 'Exempt Only' }), {
    value: 'EXEMPT',
    label: 'Exempt Only',
  });
  assert.deepEqual(normalizeReportFilterOption(null), { value: '', label: '' });

  const exemptFilter = {
    key: 'labMode',
    label: 'Lab Mode',
    options: [{ value: 'EXEMPT', label: 'Exempt Only' }],
    match: (r, val) => (val === 'EXEMPT' ? r.isExempt : !r.isExempt),
  };
  assert.equal(matchesReportFilterRow(exemptFilter, { isExempt: true }, 'ALL'), true);
  assert.equal(matchesReportFilterRow(exemptFilter, { isExempt: true }, 'EXEMPT'), true);
  assert.equal(matchesReportFilterRow(exemptFilter, { isExempt: false }, 'EXEMPT'), false);

  const statusFilter = {
    key: 'poStatus',
    label: 'PO Status',
    getValue: (r) => r.poStatus,
  };
  assert.equal(matchesReportFilterRow(statusFilter, { poStatus: 'APPROVED' }, 'APPROVED'), true);
  assert.equal(matchesReportFilterRow(statusFilter, { poStatus: 'DRAFT' }, 'APPROVED'), false);
});

test('extractDefaultSearchValues builds fallback scalar search values from columns and object fields', () => {
  const cols = [
    { key: 'code' },
    { key: 'name' },
    { key: 'qty', sortValue: (r) => r.qty },
    { key: 'amount', csvValue: (r) => `${r.amount} INR` },
  ];
  const row = { code: 'RM-001', name: 'MILK RAW', qty: 100, amount: 5200 };
  assert.deepEqual(extractDefaultSearchValues(row, cols), ['RM-001', 'MILK RAW', 100, '5200 INR']);
  assert.deepEqual(extractDefaultSearchValues({ docNo: 'INV-1', total: 420 }, []), ['INV-1', 420]);
  assert.deepEqual(extractDefaultSearchValues(null, cols), []);
});

test('paginateReportRows disables pagination at or below 15 rows and paginates above 15 rows', () => {
  assert.equal(DEFAULT_REPORT_PAGE_SIZE, 15);

  const fifteenRows = Array.from({ length: 15 }, (_, i) => ({ id: i + 1 }));
  const exact15 = paginateReportRows(fifteenRows, { page: 2 });
  assert.equal(exact15.showPagination, false);
  assert.equal(exact15.visibleRows.length, 15);
  assert.equal(exact15.currentPage, 1);
  assert.equal(exact15.totalPages, 1);

  const fortyNineRows = Array.from({ length: 49 }, (_, i) => ({ id: i + 1 }));
  const p1 = paginateReportRows(fortyNineRows, { page: 1 });
  assert.equal(p1.showPagination, true);
  assert.equal(p1.totalPages, 4);
  assert.equal(p1.totalRecords, 49);
  assert.equal(p1.visibleRows.length, 15);
  assert.equal(p1.visibleRows[0].id, 1);
  assert.equal(p1.visibleRows[14].id, 15);

  const p4 = paginateReportRows(fortyNineRows, { page: 9 });
  assert.equal(p4.currentPage, 4);
  assert.equal(p4.visibleRows.length, 4);
  assert.equal(p4.visibleRows[0].id, 46);
  assert.equal(p4.visibleRows[3].id, 49);

  const allMode = paginateReportRows(fortyNineRows, { page: 1, pageSize: 'ALL' });
  assert.equal(allMode.showPagination, true);
  assert.equal(allMode.totalPages, 1);
  assert.equal(allMode.visibleRows.length, 49);
});
