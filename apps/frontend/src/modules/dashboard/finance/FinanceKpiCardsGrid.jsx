import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { Info } from 'lucide-react';
import {
  calcDeltaPct,
  fmtInrExact,
  fmtSignedInrExact,
  toNum,
} from './financeFormatters';

function FinanceKpiCard({
  title,
  valueText,
  subText,
  prevText,
  deltaPct = null,
  tooltipText,
  asOfToday = false,
  accent = '#0A6ED1',
  sparkline,
  loading,
  onClick,
}) {
  const hasSpark = Array.isArray(sparkline) && sparkline.length > 1;
  const deltaBadge = deltaPct !== null && Number.isFinite(deltaPct)
    ? `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%`
    : null;

  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left w-full bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3.5 hover:border-[#0A6ED1] hover:shadow-md transition-all relative overflow-hidden group cursor-pointer flex flex-col justify-between min-w-0"
    >
      <div className="absolute top-0 left-0 right-0 h-0.5" style={{ background: accent }} />
      <div className="flex items-start justify-between gap-1.5 mb-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight">
          {title}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {asOfToday && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[8.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 whitespace-nowrap">
              As of today
            </span>
          )}
          {tooltipText && (
            <span
              title={tooltipText}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <Info className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-7 w-24 rounded bg-slate-100 dark:bg-slate-800 animate-pulse my-1" />
      ) : (
        <div
          className="text-[14.5px] sm:text-[15.5px] font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight tabular-nums break-words"
          title={valueText}
        >
          {valueText}
        </div>
      )}

      {hasSpark && !loading && (
        <div className="h-7 w-full my-1 opacity-85">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={sparkline} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
              <Area
                type="monotone"
                dataKey="value"
                stroke={accent}
                fill={accent}
                fillOpacity={0.14}
                strokeWidth={1.5}
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-1 pt-1 border-t border-slate-100 dark:border-slate-800/80 space-y-0.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={subText}>
            {subText}
          </span>
          {deltaBadge && (
            <span
              className={`text-[10px] font-bold tabular-nums shrink-0 ${
                deltaPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {deltaBadge}
            </span>
          )}
        </div>
        {prevText && (
          <div className="text-[9.5px] text-slate-400 dark:text-slate-500 truncate tabular-nums">
            {prevText}
          </div>
        )}
      </div>
    </button>
  );
}

/**
 * 10 sleek Executive-style Finance KPI cards (2 rows x 5 cols on desktop).
 * Uses exact Indian currency (no K/L/Cr) with full breakdowns in tooltips & tabs.
 */
export default function FinanceKpiCardsGrid({
  finDash = null,
  execFin = null,
  expensesData = null,
  fallbackDash = null,
  ratios = {},
  sparklines = {},
  loading = false,
  onSelectTab,
}) {
  const kpi = finDash?.kpi || {};
  const bankSummary = finDash?.bankLedgerSummary || {};
  const em = execFin?.metrics || {};
  const expM = expensesData?.metrics || {};

  const grossProfit = em.grossProfit?.value ?? fallbackDash?.profit?.total ?? null;
  const grossMargin = em.grossMarginPct?.value ?? fallbackDash?.profit?.margin ?? null;
  const opApprox = em.operatingApproximation?.value ?? null;
  const paymentsOutVal = em.paymentsOutInPeriod?.value ?? kpi.totalPaid ?? 0;
  const collectionsVal = em.collectionsInPeriod?.value ?? 0;
  const arInvVal = em.receivablesInvoicesOnly?.value ?? fallbackDash?.accountsReceivable?.total ?? 0;
  const apNetVal = em.payablesNet?.value ?? ratios.payablesNet ?? 0;
  const apGrossVal = em.payablesGross?.value ?? ratios.payablesGross ?? 0;
  const apCreditsVal = em.payablesCredits?.value ?? 0;
  const apCreditsCnt = em.payablesCredits?.count ?? 0;
  const liveDrift = toNum(execFin?.liveViewDriftAmount);
  const totalExpVal = expM.totalExpense?.value
    ?? (finDash?.expenseShares || []).reduce((s, r) => s + toNum(r.total_amount), 0);
  const expCount = expM.totalExpense?.count
    ?? (finDash?.expenseShares || []).reduce((s, r) => s + toNum(r.count), 0);
  const itcBalance = toNum(kpi.carryForwardItc || kpi.itcBalance);
  const dsoVal = em.dsoDays?.value ?? null;

  const cards = [
    {
      title: '1. Gross Profit',
      valueText: grossProfit === null ? 'No data yet' : fmtSignedInrExact(grossProfit),
      subText: grossMargin !== null ? `Margin: ${Number(grossMargin).toFixed(2)}%` : 'Invoices excl. tax − COGS',
      prevText: em.grossProfit?.previousValue !== null && em.grossProfit?.previousValue !== undefined
        ? `Prev: ${fmtInrExact(em.grossProfit.previousValue)}`
        : null,
      deltaPct: calcDeltaPct(em.grossProfit?.value, em.grossProfit?.previousValue),
      tooltipText: 'Gross Profit = Net Sales (Invoice/Tax Invoice/POS excl. tax minus returns) minus COGS. Excludes Quotations & Sales Orders.',
      accent: '#0A6ED1',
      tab: 'overview',
    },
    {
      title: '2. Operating Approx.',
      valueText: opApprox === null ? 'Not tracked' : fmtSignedInrExact(opApprox),
      subText: 'Gross profit − expenses (NOT net profit)',
      tooltipText: 'Approximation only: excludes interest expense, depreciation, and income tax. No CoA / tax P&L tables exist yet.',
      accent: '#6366f1',
      tab: 'overview',
    },
    {
      title: '3. Total Billed Commitments',
      valueText: fmtInrExact(kpi.totalBilled),
      subText: `Settled: ${ratios.settlementRate || 0}% · Overdue: ${kpi.overdueCount || 0}`,
      tooltipText: `All v_finance_documents grand totals in selected period. Paid: ${fmtInrExact(kpi.totalPaid)} · Advance: ${fmtInrExact(kpi.totalAdvance)} · Outstanding: ${fmtInrExact(kpi.totalOutstanding)}.`,
      accent: '#8b5cf6',
      sparkline: sparklines.billed,
      tab: 'documents',
    },
    {
      title: '4. Payments Out / In',
      valueText: fmtInrExact(paymentsOutVal),
      subText: `Collections (IN): ${fmtInrExact(collectionsVal)}`,
      prevText: em.paymentsOutInPeriod?.previousValue !== null && em.paymentsOutInPeriod?.previousValue !== undefined
        ? `Prev OUT: ${fmtInrExact(em.paymentsOutInPeriod.previousValue)}`
        : null,
      deltaPct: calcDeltaPct(em.paymentsOutInPeriod?.value, em.paymentsOutInPeriod?.previousValue),
      tooltipText: 'Realized non-reversed payments from the payments table by pay_date.',
      accent: '#f97316',
      sparkline: sparklines.paymentsOut,
      tab: 'payments',
    },
    {
      title: '5. ERP Cash & Bank',
      valueText: fmtInrExact(kpi.totalLiquidCash ?? em.cashAndBankBalance?.value ?? 0),
      subText: 'Static (= opening balance)',
      tooltipText: 'Sum of active bank_accounts.current_balance. Payments do not currently update bank_accounts; check Bank Statement Balance separately.',
      asOfToday: true,
      accent: '#10b981',
      tab: 'cashbank',
    },
    {
      title: '6. Bank Statement Bal.',
      valueText: bankSummary.accountCount > 0 ? fmtInrExact(bankSummary.currentLedgerBalance) : 'No data yet',
      subText: `${bankSummary.txnCount || 0} txns · Cr ${fmtInrExact(bankSummary.totalInward || 0)}`,
      tooltipText: `Derived from uploaded bank_txn rows (${bankSummary.accountCount || 0} account(s)). Inward: ${fmtInrExact(bankSummary.totalInward || 0)} · Outward: ${fmtInrExact(bankSummary.totalOutward || 0)} · Net: ${fmtSignedInrExact(bankSummary.netCashflow || 0)}.`,
      asOfToday: true,
      accent: '#14b8a6',
      sparkline: sparklines.bankInflow,
      tab: 'cashbank',
    },
    {
      title: '7. AR (Invoices Only)',
      valueText: fmtInrExact(arInvVal),
      subText: Math.abs(liveDrift) > 1 ? `View drift: ${fmtSignedInrExact(liveDrift)}` : 'Strict Tax Invoice / POS AR',
      tooltipText: `Receivables strictly from posted Tax Invoices & POS bills. Live v_finance_documents view currently reports ${fmtInrExact(ratios.arLiveView || 0)} (includes SALES_ORDER).`,
      asOfToday: true,
      accent: '#0ea5e9',
      tab: 'aging',
    },
    {
      title: '8. AP Net Payables',
      valueText: fmtInrExact(apNetVal),
      subText: apCreditsCnt > 0
        ? `Gross ${fmtInrExact(apGrossVal)} · Credits ${fmtInrExact(apCreditsVal)}`
        : `Gross ${fmtInrExact(apGrossVal)}`,
      tooltipText: `Positive payable balances (${fmtInrExact(apGrossVal)}) net of ${apCreditsCnt} overpaid credit row(s) (${fmtInrExact(apCreditsVal)}).`,
      asOfToday: true,
      accent: '#ef4444',
      sparkline: sparklines.outstanding,
      tab: 'aging',
    },
    {
      title: '9. Total Expenses',
      valueText: fmtInrExact(totalExpVal),
      subText: `${expCount} entries · Unpaid: ${fmtInrExact(expM.unpaidAmount?.value ?? 0)}`,
      prevText: expM.totalExpense?.previousValue !== null && expM.totalExpense?.previousValue !== undefined
        ? `Prev: ${fmtInrExact(expM.totalExpense.previousValue)}`
        : null,
      deltaPct: calcDeltaPct(expM.totalExpense?.value, expM.totalExpense?.previousValue),
      tooltipText: `Operating expenses incl. GST. Excl. tax: ${fmtInrExact(expM.totalExpenseExclTax?.value ?? 0)} · GST: ${fmtInrExact(expM.totalGst?.value ?? 0)}. Department budgets are CapEx (Asset POs) only.`,
      accent: '#f59e0b',
      tab: 'expenses',
    },
    {
      title: '10. GST ITC & DSO',
      valueText: fmtInrExact(itcBalance),
      subText: `Out GST: ${fmtInrExact(kpi.outputGst || (execFin?.gstRegister || []).reduce((s, r) => s + toNum(r.outputGst), 0))} · DSO: ${dsoVal !== null ? `${dsoVal}d` : '—'}`,
      tooltipText: `Carry-forward Input Tax Credit from v_gst_register (Net payable: ${fmtInrExact(kpi.netGstPayable || 0)}). DSO = AR ÷ credit sales × days in period.`,
      asOfToday: true,
      accent: '#4f46e5',
      sparkline: sparklines.itc,
      tab: 'gst',
    },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5 lg:gap-3">
      {cards.map((c) => (
        <FinanceKpiCard key={c.title} {...c} loading={loading} onClick={() => onSelectTab?.(c.tab)} />
      ))}
    </div>
  );
}
