import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDIAN_FY_MONTHS,
  DEFAULT_GST_LEDGER_FILTERS,
  getRateBadgeTone,
  getIndianFyForDate,
  formatTallyDate,
  buildGstLedgerQueryParams,
  parseGstLedgerUrlState,
  resolveFilterPeriodLabel,
  sanitizeCsvCell,
} from '../gstRateLedgerUtils.js';

test('INDIAN_FY_MONTHS orders April to March per Indian Financial Year convention', () => {
  const monthCodes = INDIAN_FY_MONTHS.filter((m) => m.value !== 'ALL').map((m) => m.value);
  assert.deepEqual(monthCodes, ['4', '5', '6', '7', '8', '9', '10', '11', '12', '1', '2', '3']);
});

test('getIndianFyForDate classifies Apr-Dec and Jan-Mar into exact Indian FY', () => {
  assert.equal(getIndianFyForDate('2026-04-01'), '2026-27');
  assert.equal(getIndianFyForDate('2026-11-15'), '2026-27');
  assert.equal(getIndianFyForDate('2027-03-31'), '2026-27');
  assert.equal(getIndianFyForDate('2026-03-31'), '2025-26');
});

test('URL state serialization and deserialization roundtrips cleanly', () => {
  const filters = {
    ...DEFAULT_GST_LEDGER_FILTERS,
    financialYear: '2026-27',
    month: '11',
    type: 'PURCHASE',
    taxComponent: 'INTRA',
    salesScope: 'INVOICES_ONLY',
    search: 'PO-000016',
    page: 2,
  };
  const params = buildGstLedgerQueryParams(filters, 'GST_5');
  const qs = new URLSearchParams(params).toString();
  const parsed = parseGstLedgerUrlState(qs);

  assert.equal(parsed.selectedRateKey, 'GST_5');
  assert.equal(parsed.filters.financialYear, '2026-27');
  assert.equal(parsed.filters.month, '11');
  assert.equal(parsed.filters.type, 'PURCHASE');
  assert.equal(parsed.filters.taxComponent, 'INTRA');
  assert.equal(parsed.filters.salesScope, 'INVOICES_ONLY');
  assert.equal(parsed.filters.search, 'PO-000016');
  assert.equal(parsed.filters.page, 2);
});

test('formatTallyDate, resolveFilterPeriodLabel, getRateBadgeTone & sanitizeCsvCell', () => {
  assert.equal(formatTallyDate('2026-11-05'), '05-Nov-26');
  assert.equal(resolveFilterPeriodLabel({ financialYear: '2026-27', month: '11' }), 'FY 2026-27 · Nov');
  assert.equal(resolveFilterPeriodLabel({ from: '2026-04-01', to: '2026-06-30' }), '01-Apr-26 to 30-Jun-26');
  assert.ok(getRateBadgeTone('UNAVAILABLE').pill.includes('slate'));
  assert.ok(getRateBadgeTone('EXEMPT').pill.includes('amber'));
  assert.equal(sanitizeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(sanitizeCsvCell('PO-000016'), 'PO-000016');
});
