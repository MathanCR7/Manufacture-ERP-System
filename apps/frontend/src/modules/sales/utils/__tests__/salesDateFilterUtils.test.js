import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SALES_DATE_BASIS_OPTIONS,
  calculateDateRangeBounds,
  formatSalesPeriodDisplay,
  getSalesOrderFilterDate,
  isDateWithinBounds,
} from '../salesDateFilterUtils.js';

const fixedNow = new Date(2026, 11, 18, 14, 30, 0); // 18 Dec 2026 (Fri)

test('calculateDateRangeBounds computes preset and custom date ranges accurately', () => {
  const all = calculateDateRangeBounds('all', '', '', fixedNow);
  assert.equal(all.start, null);
  assert.equal(all.end, null);

  const today = calculateDateRangeBounds('today', '', '', fixedNow);
  assert.equal(today.start.getDate(), 18);
  assert.equal(today.start.getMonth(), 11);
  assert.equal(today.end.getHours(), 23);

  const thisWeek = calculateDateRangeBounds('this_week', '', '', fixedNow);
  // 18 Dec 2026 is Friday -> Monday is 14 Dec 2026
  assert.equal(thisWeek.start.getDate(), 14);
  assert.equal(thisWeek.end.getDate(), 18);

  const lastWeek = calculateDateRangeBounds('last_week', '', '', fixedNow);
  // Mon 7 Dec -> Sun 13 Dec 2026
  assert.equal(lastWeek.start.getDate(), 7);
  assert.equal(lastWeek.end.getDate(), 13);

  const lastMonth = calculateDateRangeBounds('last_month', '', '', fixedNow);
  assert.equal(lastMonth.start.getMonth(), 10);
  assert.equal(lastMonth.start.getDate(), 1);
  assert.equal(lastMonth.end.getDate(), 30);

  const custom = calculateDateRangeBounds('custom', '2026-12-01', '2026-12-17', fixedNow);
  assert.equal(isDateWithinBounds('2026-12-17', 'custom', custom), true);
  assert.equal(isDateWithinBounds('2026-12-18', 'custom', custom), false);
});

test('getSalesOrderFilterDate and formatSalesPeriodDisplay resolve order vs delivery bases cleanly', () => {
  assert.equal(SALES_DATE_BASIS_OPTIONS.length, 2);
  const sampleOrder = {
    createdAt: '2026-12-17T13:10:22.562Z',
    deliveryDate: '2026-12-20T00:00:00.000Z',
  };
  assert.equal(getSalesOrderFilterDate(sampleOrder, 'order_date'), '2026-12-17T13:10:22.562Z');
  assert.equal(getSalesOrderFilterDate(sampleOrder, 'delivery_date'), '2026-12-20T00:00:00.000Z');

  const bounds = calculateDateRangeBounds('this_month', '', '', fixedNow);
  const disp = formatSalesPeriodDisplay('this_month', bounds, 'order_date', fixedNow);
  assert.equal(disp.label, 'This Month');
  assert.equal(disp.dateBasisLabel, 'Order / Invoice Date');
});
