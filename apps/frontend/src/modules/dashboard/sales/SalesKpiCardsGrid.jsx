import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { Info } from 'lucide-react';
import {
  fmtInrExact,
  fmtQtyExact,
  fmtSignedInrExact,
  toNum,
} from './salesFormatters';

function SalesKpiCard({ title, valueText, subText, tooltipText, accent = '#0A6ED1', sparkline, loading, onClick }) {
  const hasSpark = Array.isArray(sparkline) && sparkline.length > 1;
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
        {tooltipText && (
          <span
            title={tooltipText}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <Info className="w-3 h-3" />
          </span>
        )}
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

      <div className="mt-1 pt-1 border-t border-slate-100 dark:border-slate-800/80">
        <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate" title={subText}>
          {subText}
        </span>
      </div>
    </button>
  );
}

/**
 * 10 sleek Executive-style Sales KPI cards (2 rows x 5 cols on desktop).
 * Exact Indian currency & quantities; full tax/cost breakdown lives inside tooltips & tabs.
 */
export default function SalesKpiCardsGrid({ model, sparklines = {}, loading = false, onSelectTab }) {
  const s = model?.summary || {};
  const invPosCount = toNum(s.invoicesAndPos?.count);
  const netSalesVal = toNum(s.netRevenueAfterReturns?.exclGst);
  const netSalesText = invPosCount === 0 && netSalesVal === 0 ? 'No data yet' : fmtInrExact(netSalesVal);

  const cards = [
    {
      title: '1. Net Sales (Excl. Tax)',
      valueText: netSalesText,
      subText: invPosCount === 0
        ? '0 invoices / POS posted'
        : `${invPosCount} bill(s) · Incl GST ${fmtInrExact(s.netRevenueAfterReturns?.withGst)}`,
      tooltipText: `Net Sales = Invoices (${s.invoices?.count || 0}) + POS (${s.pos?.count || 0}) excl. GST minus Returns (${fmtInrExact(s.returns?.exclTax)}). Gross GST: ${fmtInrExact(s.invoicesAndPos?.gstAmt)}.`,
      accent: '#0A6ED1',
      sparkline: sparklines.netSales,
      tab: 'stages',
    },
    {
      title: '2. Sales Orders (Total)',
      valueText: fmtInrExact(s.salesOrders?.all?.withGst),
      subText: `${s.salesOrders?.open?.count || 0} active · ${s.salesOrders?.invoiced?.count || 0} invoiced`,
      tooltipText: `Excl GST: ${fmtInrExact(s.salesOrders?.all?.exclGst)} · GST: ${fmtInrExact(s.salesOrders?.all?.gstAmt)} · Active SO: ${fmtInrExact(s.salesOrders?.open?.withGst)} · Costing: Rs 0 (invoice sales bills only).`,
      accent: '#6366f1',
      sparkline: sparklines.salesOrders,
      tab: 'ledger',
    },
    {
      title: '3. Quotations Pipeline',
      valueText: fmtInrExact(s.quotations?.all?.withGst),
      subText: `${s.quotations?.open?.count || 0} open · ${s.quotations?.conversionRatePct || 0}% converted`,
      tooltipText: `Excl GST: ${fmtInrExact(s.quotations?.all?.exclGst)} · GST: ${fmtInrExact(s.quotations?.all?.gstAmt)} · Open QT: ${fmtInrExact(s.quotations?.open?.withGst)} · Costing: Rs 0 (invoice sales bills only).`,
      accent: '#8b5cf6',
      sparkline: sparklines.quotations,
      tab: 'ledger',
    },
    {
      title: '4. Active Pipeline (Net)',
      valueText: fmtInrExact(s.activeNonSuperseded?.withGst),
      subText: `${s.activeNonSuperseded?.count || 0} deduplicated docs`,
      tooltipText: `Invoices + POS + Open SO + Open QT + Samples (excludes converted QT/SO & deleted). Excl GST: ${fmtInrExact(s.activeNonSuperseded?.exclGst)} · GST: ${fmtInrExact(s.activeNonSuperseded?.gstAmt)} · Costing (Invoices/POS only): ${fmtInrExact(s.invoicesAndPos?.costWithTax)}.`,
      accent: '#0ea5e9',
      tab: 'stages',
    },
    {
      title: '5. Invoice Costing (COGS)',
      valueText: invPosCount === 0 ? 'No data yet' : fmtInrExact(s.invoicesAndPos?.costWithTax),
      subText: invPosCount === 0 ? 'Invoice sales bills only' : `${invPosCount} bill(s) · Excl tax ${fmtInrExact(s.invoicesAndPos?.costExclTax)}`,
      tooltipText: `Costing applies ONLY to Tax Invoice / Retail POS sales bills. Excl Tax: ${fmtInrExact(s.invoicesAndPos?.costExclTax)} · Cost Tax: ${fmtInrExact(s.invoicesAndPos?.costTaxAmt)} · With Tax: ${fmtInrExact(s.invoicesAndPos?.costWithTax)}.`,
      accent: '#10b981',
      sparkline: sparklines.cogs,
      tab: 'stages',
    },
    {
      title: '6. Gross Profit & Margin',
      valueText: invPosCount === 0 ? 'No data yet' : fmtSignedInrExact(s.invoicesAndPos?.profitAmount),
      subText: invPosCount === 0 ? 'Invoice bills only' : `Margin: ${s.netRevenueAfterReturns?.grossMarginPct || 0}% (after returns: ${fmtSignedInrExact(s.netRevenueAfterReturns?.netProfitAfterSampleAndReturns)})`,
      tooltipText: `Gross Profit = Invoice/POS Excl GST minus Invoice/POS Landed COGS. Non-invoice documents carry Rs 0 costing.`,
      accent: '#14b8a6',
      tab: 'stages',
    },
    {
      title: '7. Credit (Paid Only) / Due',
      valueText: fmtInrExact(s.activeNonSuperseded?.paidAmount),
      subText: `Not PAID / due: ${fmtInrExact(s.customers?.totalDue)}`,
      tooltipText: `Full document amount is counted as credit ONLY when paymentStatus = PAID. PARTIAL and PENDING contribute Rs 0 credit.`,
      accent: '#f59e0b',
      sparkline: sparklines.collected,
      tab: 'products',
    },
    {
      title: '8. Sample Orders (Free)',
      valueText: toNum(s.sampleOrders?.count) === 0 ? 'No data yet' : `${s.sampleOrders?.count} orders`,
      subText: `${fmtQtyExact(s.sampleOrders?.qty || 0)} units · No costing (non-invoice)`,
      tooltipText: `Billed Rs 0. Costing Rs 0 (non-invoice sales bill). Notional MRP (Incl): ${fmtInrExact(s.sampleOrders?.notionalWithGst)}.`,
      accent: '#f97316',
      sparkline: sparklines.samples,
      tab: 'samples',
    },
    {
      title: '9. Sales Returns',
      valueText: toNum(s.returns?.count) === 0 ? 'No data yet' : fmtInrExact(s.returns?.withTax),
      subText: `${s.returns?.count || 0} return(s) · Qty ${fmtQtyExact(s.returns?.qty || 0)}`,
      tooltipText: `Excl Tax: ${fmtInrExact(s.returns?.exclTax)} · GST: ${fmtInrExact(s.returns?.tax)} · Restockable: ${fmtQtyExact(s.returns?.restockableQty || 0)} · Damaged: ${fmtQtyExact(s.returns?.damagedQty || 0)}.`,
      accent: '#059669',
      tab: 'samples',
    },
    {
      title: '10. Active Customers',
      valueText: `${s.customers?.activeOrdering || 0} / ${s.customers?.totalRegistered || 0}`,
      subText: `B2B: ${s.customers?.b2bCount || 0} · ${model?.productSalesRanking?.length || 0} products`,
      tooltipText: `Active ordering customers out of registered total. Total line items in period: ${model?.lineItems?.length || 0}. Deleted/Cancelled audit rows: ${s.deletedAndCancelled?.auditFileRecordsCount || 0}.`,
      accent: '#ef4444',
      tab: 'products',
    },
  ];

  return (
    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5">
      {cards.map((c) => (
        <SalesKpiCard
          key={c.title}
          title={c.title}
          valueText={c.valueText}
          subText={c.subText}
          tooltipText={c.tooltipText}
          accent={c.accent}
          sparkline={c.sparkline}
          loading={loading}
          onClick={() => onSelectTab?.(c.tab)}
        />
      ))}
    </div>
  );
}
