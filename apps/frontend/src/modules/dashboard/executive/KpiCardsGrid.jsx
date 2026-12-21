import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Info } from 'lucide-react';
import { formatGrowth, formatInrShort, formatMetricValue, formatNumber } from './formatters';

function KpiCard({ title, metric, valueText, prevValueText, range, subText, accent = '#0A6ED1', sparkline, onClick, loading, notFiltered = false }) {
  const chg = metric?.changePct;
  const hasSpark = Array.isArray(sparkline) && sparkline.length > 1;
  const showCompare = Boolean(!metric?.asOfToday && range?.prevFrom && metric?.previousValue !== null && metric?.previousValue !== undefined);
  const compareTip = showCompare
    ? `Previous (${range.prevFrom} to ${range.prevTo}): ${prevValueText || metric.previousValue}${chg !== null && chg !== undefined ? ` · Change: ${formatGrowth(chg)}` : ''}`
    : '';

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
          {metric?.asOfToday && (
            <span className="text-[8.5px] font-bold uppercase px-1 py-0.5 rounded bg-blue-50 text-[#0A6ED1] dark:bg-blue-950/40 dark:text-blue-300 border border-blue-100 dark:border-blue-800">
              As of today
            </span>
          )}
          {metric?.formula && (
            <span title={metric.formula} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
              <Info className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-7 w-24 rounded bg-slate-100 dark:bg-slate-800 animate-pulse my-1" />
      ) : (
        <div className="text-[14.5px] sm:text-[15.5px] font-black text-slate-900 dark:text-slate-100 tracking-tight leading-tight tabular-nums break-words" title={valueText}>
          {valueText}
        </div>
      )}

      {hasSpark && !loading && (
        <div className="h-7 w-full my-1 opacity-85">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={sparkline} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
              <Area type="monotone" dataKey="value" stroke={accent} fill={accent} fillOpacity={0.14} strokeWidth={1.5} dot={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="flex items-center justify-between gap-1.5 mt-1 pt-1 border-t border-slate-100 dark:border-slate-800/80">
        <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={subText}>
          {subText}
        </span>
        {showCompare && (
          <span
            title={compareTip}
            className={`inline-flex items-center gap-0.5 text-[10px] font-bold shrink-0 ${
              chg === null || chg === undefined
                ? 'text-slate-400'
                : chg >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {chg !== null && chg !== undefined && (chg >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />)}
            {formatGrowth(chg)}
          </span>
        )}
      </div>
      {showCompare && prevValueText && (
        <div className="text-[9.5px] text-slate-400 dark:text-slate-500 mt-0.5 truncate" title={compareTip}>
          Prev: {prevValueText}
        </div>
      )}
      {notFiltered && (
        <span className="mt-1 text-[9px] text-slate-400 italic">Not filtered by selected dimension(s)</span>
      )}
    </button>
  );
}

export default function KpiCardsGrid({ summary, loading, onSelectTab }) {
  const k = summary?.kpis || {};
  const nf = summary?.notFilteredBy || {};

  const cards = [
    {
      title: '1. Net Sales (Excl. Tax)',
      metric: k.netSales,
      valueText: formatMetricValue(k.netSales, { currency: true }),
      prevValueText: k.netSales?.previousValue !== null && k.netSales?.previousValue !== undefined ? formatInrShort(k.netSales.previousValue) : null,
      subText: k.netSales?.status === 'empty' ? '0 invoices posted' : `${k.netSales?.invoiceCount || 0} invoices`,
      accent: '#0A6ED1',
      sparkline: k.netSales?.sparkline,
      tab: 'sales',
      notFiltered: (nf.sales || []).length > 0,
    },
    {
      title: '2. Sales Orders Received',
      metric: k.salesOrdersReceived,
      valueText: formatMetricValue(k.salesOrdersReceived, { currency: true }),
      prevValueText: k.salesOrdersReceived?.previousValue !== null && k.salesOrdersReceived?.previousValue !== undefined ? formatInrShort(k.salesOrdersReceived.previousValue) : null,
      subText: `${k.salesOrdersReceived?.count || 0} orders (incl. tax)`,
      accent: '#6366f1',
      sparkline: k.salesOrdersReceived?.sparkline,
      tab: 'sales',
      notFiltered: (nf.sales || []).length > 0,
    },
    {
      title: '3. Approved RM PO Value',
      metric: k.approvedPoValue,
      valueText: formatMetricValue(k.approvedPoValue, { currency: true }),
      prevValueText: k.approvedPoValue?.previousValue !== null && k.approvedPoValue?.previousValue !== undefined ? formatInrShort(k.approvedPoValue.previousValue) : null,
      subText: `${k.approvedPoValue?.count || 0} approved POs`,
      accent: '#8b5cf6',
      sparkline: k.approvedPoValue?.sparkline,
      tab: 'purchase',
      notFiltered: (nf.purchase || []).length > 0,
    },
    {
      title: '4. GRNs Received',
      metric: k.grnsReceived,
      valueText: k.grnsReceived ? `${formatNumber(k.grnsReceived.value, 0)} GRNs` : '—',
      prevValueText: k.grnsReceived?.previousValue !== null && k.grnsReceived?.previousValue !== undefined ? `${formatNumber(k.grnsReceived.previousValue, 0)} GRNs` : null,
      subText: `QC pend: ${k.grnsReceived?.pendingQc ?? 0} · No bill: ${k.grnsReceived?.missingBills ?? 0}`,
      accent: '#0ea5e9',
      tab: 'purchase',
      notFiltered: (nf.grn || []).length > 0,
    },
    {
      title: '5. RM Stock Value (FIFO)',
      metric: k.rmStockValueFifo,
      valueText: formatMetricValue(k.rmStockValueFifo, { currency: true }),
      subText: `Excl. tax ${formatInrShort(k.rmStockValueFifo?.exclTax)}`,
      accent: '#10b981',
      tab: 'inventory',
      notFiltered: (nf.inventory || []).length > 0,
    },
    {
      title: '6. Finished Goods Value',
      metric: k.fgStockValue,
      valueText: formatMetricValue(k.fgStockValue, { currency: true }),
      subText: `Basis: ${k.fgStockValue?.basis || 'Lot cost'}`,
      accent: '#14b8a6',
      tab: 'inventory',
      notFiltered: (nf.inventory || []).length > 0,
    },
    {
      title: '7. Production Output',
      metric: k.productionOutput,
      valueText: k.productionOutput?.status === 'empty'
        ? 'No data yet'
        : `${formatNumber(k.productionOutput?.goodQty, 6)} units`,
      prevValueText: k.productionOutput?.previousValue !== null && k.productionOutput?.previousValue !== undefined ? `${formatNumber(k.productionOutput.previousValue, 6)} units` : null,
      subText: `Day plan: ${k.productionOutput?.planPctDay ?? '—'}% · Header: ${k.productionOutput?.planPctHeader ?? '—'}%`,
      accent: '#f59e0b',
      sparkline: k.productionOutput?.sparkline,
      tab: 'production',
      notFiltered: (nf.production || []).length > 0,
    },
    {
      title: '8. Total Expenses',
      metric: k.totalExpenses,
      valueText: formatMetricValue(k.totalExpenses, { currency: true }),
      prevValueText: k.totalExpenses?.previousValue !== null && k.totalExpenses?.previousValue !== undefined ? formatInrShort(k.totalExpenses.previousValue) : null,
      subText: `${k.totalExpenses?.count || 0} entries (incl. GST)`,
      accent: '#f97316',
      sparkline: k.totalExpenses?.sparkline,
      tab: 'expenses',
      notFiltered: (nf.expenses || []).length > 0,
    },
    {
      title: '9. Cash & Bank Balance',
      metric: k.cashAndBankBalance,
      valueText: formatMetricValue(k.cashAndBankBalance, { currency: true }),
      subText: k.cashAndBankBalance?.status === 'partial' ? 'Static (= opening balance)' : 'Active bank/cash accounts',
      accent: '#059669',
      tab: 'finance',
      notFiltered: (nf.finance || []).length > 0,
    },
    {
      title: '10. Receivables / Payables',
      metric: k.receivablesAndPayables,
      valueText: k.receivablesAndPayables
        ? `AR ${formatInrShort(k.receivablesAndPayables.receivablesInvoicesOnly)}`
        : '—',
      subText: k.receivablesAndPayables
        ? `AP Gross ${formatInrShort(k.receivablesAndPayables.payablesGross)} · Net ${formatInrShort(k.receivablesAndPayables.payablesNet)}`
        : '',
      accent: '#ef4444',
      tab: 'finance',
      notFiltered: (nf.finance || []).length > 0,
    },
  ];

  return (
    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5">
      {cards.map((c) => (
        <KpiCard
          key={c.title}
          title={c.title}
          metric={c.metric}
          valueText={c.valueText}
          prevValueText={c.prevValueText}
          range={summary?.range}
          subText={c.subText}
          accent={c.accent}
          sparkline={c.sparkline}
          loading={loading}
          notFiltered={c.notFiltered}
          onClick={() => onSelectTab?.(c.tab)}
        />
      ))}
    </div>
  );
}
