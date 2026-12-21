'use strict';

const assert = require('assert');
const { resolveDateRange, growthPct, parseExecutiveFilters, bucketKey } = require('./executive.filters');
const { normalizeUom, resolveStateLabel, EXEC_ALLOWED_ROLES, HR_PAY_ALLOWED_ROLES } = require('./executive.constants');

console.log('Running Executive Dashboard Unit Tests...');

// 1. Indian FY (Apr-Mar) in Asia/Kolkata
{
  const dec = new Date('2026-12-21T05:00:00Z'); // 10:30 IST
  const fy = resolveDateRange({ preset: 'this_fy' }, dec);
  assert.strictEqual(fy.from, '2026-04-01');
  assert.strictEqual(fy.to, '2027-03-31');
  assert.strictEqual(fy.label, 'FY 2026-27');

  const lastFy = resolveDateRange({ preset: 'last_fy' }, dec);
  assert.strictEqual(lastFy.from, '2025-04-01');
  assert.strictEqual(lastFy.to, '2026-03-31');
  assert.strictEqual(lastFy.label, 'FY 2025-26');

  const feb = new Date('2027-02-10T05:00:00Z');
  const fyFeb = resolveDateRange({ preset: 'this_fy' }, feb);
  assert.strictEqual(fyFeb.from, '2026-04-01');
  assert.strictEqual(fyFeb.to, '2027-03-31');
}

// 2. Custom range swap & presets
{
  const r = resolveDateRange({ preset: 'custom', from: '2026-11-30', to: '2026-11-01', compare: 'previous' });
  assert.strictEqual(r.from, '2026-11-01');
  assert.strictEqual(r.to, '2026-11-30');
  assert.strictEqual(r.days, 30);
  assert.strictEqual(r.prevFrom, '2026-10-02');
  assert.strictEqual(r.prevTo, '2026-10-31');
}

// 3. Quarters (Indian FY Q1=Apr-Jun, Q2=Jul-Sep, Q3=Oct-Dec, Q4=Jan-Mar) & exact previous comparisons
{
  const dec = new Date('2026-12-21T05:00:00Z');
  const q = resolveDateRange({ preset: 'this_quarter' }, dec);
  assert.strictEqual(q.from, '2026-10-01');
  const lq = resolveDateRange({ preset: 'last_quarter', compare: 'previous' }, dec);
  assert.strictEqual(lq.from, '2026-07-01');
  assert.strictEqual(lq.to, '2026-09-30');
  assert.strictEqual(lq.prevFrom, '2026-04-01'); // Exact Q1, NOT Mar 31
  assert.strictEqual(lq.prevTo, '2026-06-30');

  const lm = resolveDateRange({ preset: 'last_month', compare: 'previous' }, dec);
  assert.strictEqual(lm.from, '2026-11-01');
  assert.strictEqual(lm.to, '2026-11-30');
  assert.strictEqual(lm.prevFrom, '2026-10-01'); // Exact Oct 1-31, NOT Oct 2-31
  assert.strictEqual(lm.prevTo, '2026-10-31');

  const fy = resolveDateRange({ preset: 'this_fy', compare: 'previous' }, dec);
  assert.strictEqual(fy.prevFrom, '2025-04-01');
  assert.strictEqual(fy.prevTo, '2026-03-31');

  const allTime = resolveDateRange({ preset: 'all_time', compare: 'previous' }, dec);
  assert.strictEqual(allTime.compare, 'none');
  assert.strictEqual(allTime.prevFrom, null);

  assert.strictEqual(bucketKey('2026-11-10T00:00:00Z', 'quarter'), 'FY26-27 Q3');
  assert.strictEqual(bucketKey('2027-02-10T00:00:00Z', 'quarter'), 'FY26-27 Q4');
}

// 4. Growth % returns null when previous is 0 (no fake Infinity/0%)
assert.strictEqual(growthPct(100, 0), null);
assert.strictEqual(growthPct(150, 100), 50);
assert.strictEqual(growthPct(50, 100), -50);

// 5. UOM normalization
assert.strictEqual(normalizeUom('kg'), 'KG');
assert.strictEqual(normalizeUom('KG'), 'KG');
assert.strictEqual(normalizeUom('GRM'), 'G');
assert.strictEqual(normalizeUom('liter'), 'L');
assert.strictEqual(normalizeUom('pcs'), 'NOS');

// 6. State code labels
assert.strictEqual(resolveStateLabel('33'), '33 - Tamil Nadu');
assert.strictEqual(resolveStateLabel('29'), '29 - Karnataka');

// 7. RBAC rules
assert.ok(EXEC_ALLOWED_ROLES.includes('MAIN_MASTER'));
assert.ok(EXEC_ALLOWED_ROLES.includes('SUPERVISOR'));
assert.ok(!EXEC_ALLOWED_ROLES.includes('SALES_TEAM'));
assert.ok(!EXEC_ALLOWED_ROLES.includes('PRODUCTION_STAFF'));
assert.ok(HR_PAY_ALLOWED_ROLES.includes('MAIN_MASTER'));
assert.ok(!HR_PAY_ALLOWED_ROLES.includes('SUPERVISOR'));

// 8. Multi-select parser
const parsed = parseExecutiveFilters({ preset: 'all_time', customer: 'a,b,a', stateCode: '33,29' });
assert.deepStrictEqual(parsed.dims.customer, ['a', 'b']);
assert.deepStrictEqual(parsed.dims.stateCode, ['33', '29']);

console.log('ALL UNIT TESTS PASSED.');

// Optional live DB verification when --live flag is passed
if (process.argv.includes('--live')) {
  require('dotenv').config();
  const prisma = require('../../../database/prisma');
  const svc = require('./executive.service');
  (async () => {
    try {
      const filters = parseExecutiveFilters({ preset: 'all_time' });
      const t0 = Date.now();
      const summary = await svc.getSummary(filters, { role: 'MAIN_MASTER' });
      const elapsed = Date.now() - t0;
      const sales = await svc.getSales(filters);
      const purchase = await svc.getPurchase(filters);
      const inventory = await svc.getInventory(filters);
      const production = await svc.getProduction(filters);
      const quality = await svc.getQuality(filters);
      const expenses = await svc.getExpenses(filters);
      const finance = await svc.getFinance(filters);
      const hrSup = await svc.getHr(filters, { role: 'SUPERVISOR' });
      const hrAdmin = await svc.getHr(filters, { role: 'MAIN_MASTER' });
      const alerts = await svc.getAlerts(filters);

      // Verify Appendix A/B consistency & business rules
      assert.strictEqual(summary.kpis.netSales.value, 0);
      assert.strictEqual(summary.kpis.salesOrdersReceived.count, 6);
      assert.strictEqual(summary.kpis.approvedPoValue.count, 33);
      assert.strictEqual(summary.kpis.approvedPoValue.value, 495935);
      assert.strictEqual(summary.kpis.grnsReceived.value, 34);
      assert.strictEqual(summary.kpis.rmStockValueFifo.value, 446644.61);
      assert.strictEqual(summary.kpis.totalExpenses.value, 100577);
      assert.strictEqual(summary.kpis.cashAndBankBalance.value, 825000);
      assert.strictEqual(summary.kpis.receivablesAndPayables.receivablesInvoicesOnly, 0); // Invoices only!
      assert.strictEqual(summary.kpis.receivablesAndPayables.receivablesLiveView, 134896); // Live view drift visible!
      assert.strictEqual(sales.metrics.overdueOrdersCount.value, 6); // Excludes Quotations!
      assert.strictEqual(purchase.metrics.overduePos.value, 0); // Uses GRN sum, NOT stale column!
      assert.strictEqual(purchase.metrics.grnCount.duplicatePoJoinDiff, 4177); // PO-000033 double-count caught!
      assert.strictEqual(quality.metrics.oee.value, null); // No fake 92.4*88*98.2!
      assert.strictEqual(quality.metrics.oee.status, 'empty');
      assert.strictEqual(hrSup.paySummary.restricted, true);
      assert.strictEqual(hrAdmin.paySummary.restricted, false);
      assert.strictEqual(alerts.counts.rmNoAlertLevel, 157);
      assert.strictEqual(finance.metrics.payablesCredits.value, -8731);

      console.log(JSON.stringify({
        status: 'LIVE_VERIFICATION_PASSED',
        summaryLatencyMs: elapsed,
        under3s: elapsed < 3000,
        checks: {
          netSalesExclTax: summary.kpis.netSales.value,
          salesOrders: summary.kpis.salesOrdersReceived.count,
          approvedPoValue: summary.kpis.approvedPoValue.value,
          grns: summary.kpis.grnsReceived.value,
          rmFifo: summary.kpis.rmStockValueFifo.value,
          fgLotCost: summary.kpis.fgStockValue.atLotCost,
          fgSalePrice: summary.kpis.fgStockValue.atSalePrice,
          prodGoodQty: summary.kpis.productionOutput.goodQty,
          planPctDay: summary.kpis.productionOutput.planPctDay,
          planPctHeader: summary.kpis.productionOutput.planPctHeader,
          totalExpenses: summary.kpis.totalExpenses.value,
          cashBalance: summary.kpis.cashAndBankBalance.value,
          arInvoicesOnly: summary.kpis.receivablesAndPayables.receivablesInvoicesOnly,
          arLiveViewDrift: finance.liveViewDriftAmount,
          apGross: finance.metrics.payablesGross.value,
          apCredits: finance.metrics.payablesCredits.value,
          apNet: finance.metrics.payablesNet.value,
          grnDupPoDiff: purchase.metrics.grnCount.duplicatePoJoinDiff,
          overduePosTrue: purchase.metrics.overduePos.value,
          rmNoAlertLevel: alerts.counts.rmNoAlertLevel,
          oeeStatus: quality.metrics.oee.status,
          hrPayRestrictedForSupervisor: hrSup.paySummary.restricted,
          hrPayVisibleForAdmin: !hrAdmin.paySummary.restricted,
          alertsCount: alerts.items.length,
        },
      }, null, 2));
    } finally {
      await prisma.$disconnect();
    }
  })().catch((err) => {
    console.error('LIVE_TEST_FAILED:', err);
    process.exit(1);
  });
}
