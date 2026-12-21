import { useMemo, useState } from 'react';
import {
  BarChart2,
  PieChart as PieIcon,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import SalesChartCard from './SalesChartCard';
import SalesDataTable from './SalesDataTable';
import {
  DOC_BADGE_MAP,
  fmtDateISO,
  fmtInrExact,
  fmtQtyExact,
  fmtSignedInrExact,
  formatSalesStageLabel,
  PAY_BADGE_MAP,
  SALES_CHART_COLORS,
  SALES_PIE_PALETTE,
  toNum,
} from './salesFormatters';

function SubTabBar({ tabs, activeKey, onChange }) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800">
      {tabs.map((tab) => {
        const active = activeKey === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition ${
              active
                ? 'border-[#0A6ED1] bg-[#0A6ED1] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Executive Dashboard-style Overview tab:
 * Clean charts + Top 5 Customers & Top 5 Products (no bulky report boxes).
 */
export function OverviewSalesTab({ model, loading, isDark, onNavigate, onSelectTab }) {
  const charts = model?.charts || {};
  const top5Customers = (model?.customers || [])
    .filter((c) => toNum(c.withGst) > 0 || toNum(c.waitingWithGst) > 0 || toNum(c.sampleCostWithTax) > 0)
    .slice(0, 5);
  const top5Products = (model?.productSalesRanking || []).slice(0, 5);

  return (
    <div className="space-y-3 lg:space-y-4">
      {/* Row 1: Two primary trend/comparison charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <SalesChartCard
          title="Sales Billing vs Cost vs Sample Trend"
          subtitle="Daily billed value (With GST) vs landed COGS & free sample cost (exact Rs)"
          data={charts.dailySalesTrend || []}
          defaultType="area"
          pieKey="withGst"
          series={[
            { key: 'withGst', label: 'Billing With GST', color: SALES_CHART_COLORS.emerald },
            { key: 'costWithTax', label: 'COGS Cost', color: SALES_CHART_COLORS.indigo },
            { key: 'sampleCostWithTax', label: 'Sample Cost', color: SALES_CHART_COLORS.rose },
          ]}
          csvFileName="overview-sales-daily-trend.csv"
          tableColumns={[
            { key: 'name', header: 'Date' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'withGst', header: 'Billing With GST', align: 'right', render: (r) => fmtInrExact(r.withGst) },
            { key: 'costWithTax', header: 'COGS Cost', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', render: (r) => fmtInrExact(r.sampleCostWithTax) },
          ]}
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="Document Stage Value vs Cost"
          subtitle="Tax Invoices, POS, Active SO, Quotations, Samples & Deleted (exact Rs)"
          data={charts.docTypeComparison || []}
          pieKey="withGst"
          series={[
            { key: 'exclGst', label: 'Sales Excl GST', color: SALES_CHART_COLORS.blue },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.indigo },
            { key: 'withGst', label: 'Sales With GST', color: SALES_CHART_COLORS.emerald },
          ]}
          csvFileName="overview-doc-stage-comparison.csv"
          tableColumns={[
            { key: 'name', header: 'Stage' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInrExact(r.exclGst) },
            { key: 'costWithTax', header: 'Cost Total', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'withGst', header: 'Sales With', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          loading={loading}
          isDark={isDark}
        />
      </div>

      {/* Row 2: Funnel + Top 5 Customers + Top 5 Products (mirrors Executive OverviewTab) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <SalesChartCard
          title="Commercial Funnel"
          subtitle="Quotation → Sales Order → Invoice & POS → Sample"
          data={charts.pipelineFunnel || []}
          pieKey="withGst"
          series={[
            { key: 'withGst', label: 'Value / MRP', color: SALES_CHART_COLORS.blue },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.orange },
          ]}
          csvFileName="overview-commercial-funnel.csv"
          tableColumns={[
            { key: 'name', header: 'Stage' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'withGst', header: 'Value With Tax', align: 'right', render: (r) => fmtInrExact(r.withGst) },
            { key: 'costWithTax', header: 'Cost With Tax', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
          ]}
          loading={loading}
          isDark={isDark}
        />

        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 overflow-hidden">
          <CardHeader className="p-3 sm:p-4 pb-2 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                Top 5 Customers
              </CardTitle>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Billed sales & open SO/QT pipeline</p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('products')}
              className="text-[11px] font-semibold text-[#0A6ED1] hover:underline cursor-pointer shrink-0"
            >
              View all
            </button>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            {loading ? (
              <div className="space-y-2 py-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full rounded" />)}
              </div>
            ) : top5Customers.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
                No data yet
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {top5Customers.map((c, i) => (
                  <button
                    key={c.id || c.name || i}
                    type="button"
                    onClick={() => onNavigate(`/sales/list?search=${encodeURIComponent(c.name)}`)}
                    className="w-full text-left flex items-center justify-between gap-2 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded px-1 transition cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-[#0A6ED1] dark:text-blue-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{c.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {c.invoiceCount + c.posCount} bill(s) · {c.salesOrderCount} SO · {c.quotationCount} QT
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {toNum(c.withGst) > 0 ? fmtInrExact(c.withGst) : fmtInrExact(c.waitingWithGst)}
                      </div>
                      <div className={`text-[10px] ${toNum(c.dueAmount) > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}`}>
                        {toNum(c.withGst) > 0 ? `Due ${fmtInrExact(c.dueAmount)}` : 'Open pipeline'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 overflow-hidden md:col-span-2 lg:col-span-1">
          <CardHeader className="p-3 sm:p-4 pb-2 flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                Top 5 Products
              </CardTitle>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Invoiced, open SO/QT & free sample qty</p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('products')}
              className="text-[11px] font-semibold text-[#0A6ED1] hover:underline cursor-pointer shrink-0"
            >
              View all
            </button>
          </CardHeader>
          <CardContent className="p-3 sm:p-4 pt-1">
            {loading ? (
              <div className="space-y-2 py-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-9 w-full rounded" />)}
              </div>
            ) : top5Products.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-xs text-slate-400 rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
                No data yet
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {top5Products.map((p, i) => (
                  <div
                    key={`${p.code}-${i}`}
                    className="flex items-center justify-between gap-2 py-2.5 px-1"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                        {p.rank || i + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{p.name}</div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          Inv {fmtQtyExact(p.invoicedQty)} · Open {fmtQtyExact(p.waitingQty)} · Sample {fmtQtyExact(p.sampleQty)} {p.uom || ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {toNum(p.withGst) > 0 ? fmtInrExact(p.withGst) : fmtInrExact(p.sampleCostWithTax)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {toNum(p.withGst) > 0 ? 'Billed' : 'Sample cost'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Payment Settlement Donut + GST & Channel Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <SalesChartCard
          title="Payment Settlement & Sample Mix"
          subtitle="Paid vs Partial vs Pending receivables vs Free Sample cost"
          data={charts.paymentStatusMix || []}
          defaultType="pie"
          pieKey="withGst"
          series={[
            { key: 'paidAmount', label: 'Paid', color: SALES_CHART_COLORS.emerald },
            { key: 'dueAmount', label: 'Due', color: SALES_CHART_COLORS.rose },
            { key: 'withGst', label: 'Total / Sample Cost', color: SALES_CHART_COLORS.blue },
          ]}
          csvFileName="overview-payment-mix.csv"
          tableColumns={[
            { key: 'name', header: 'Status' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'paidAmount', header: 'Paid', align: 'right', render: (r) => fmtInrExact(r.paidAmount) },
            { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInrExact(r.dueAmount) },
            { key: 'withGst', header: 'Total / Cost', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="GST Tax Mode & Sales Channel Split"
          subtitle="Intra-State (CGST+SGST), Inter-State (IGST), Internal ERP & Customer Portal"
          data={charts.taxAndChannelMix || []}
          layout="horizontal"
          pieKey="withGst"
          series={[
            { key: 'exclGst', label: 'Without GST', color: SALES_CHART_COLORS.blue },
            { key: 'gstAmt', label: 'GST Amount', color: SALES_CHART_COLORS.amber },
            { key: 'withGst', label: 'With GST', color: SALES_CHART_COLORS.indigo },
          ]}
          csvFileName="overview-tax-channel-mix.csv"
          tableColumns={[
            { key: 'name', header: 'Bucket' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'exclGst', header: 'Without GST', align: 'right', render: (r) => fmtInrExact(r.exclGst) },
            { key: 'gstAmt', header: 'GST Amt', align: 'right', render: (r) => fmtInrExact(r.gstAmt) },
            { key: 'withGst', header: 'With GST', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          loading={loading}
          isDark={isDark}
        />
      </div>
    </div>
  );
}

export function StagesTab({ model, loading, isDark, onNavigate }) {
  const columns = useMemo(
    () => [
      { key: 'stageLabel', header: 'Document Stage', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.stageLabel}</span> },
      { key: 'count', header: 'Docs', align: 'right', sortValue: (r) => toNum(r.count) },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => toNum(r.qty), render: (r) => fmtQtyExact(r.qty) },
      { key: 'exclGst', header: 'Sales Excl GST', align: 'right', sortValue: (r) => toNum(r.exclGst), render: (r) => fmtInrExact(r.exclGst) },
      { key: 'gstAmt', header: 'Sales GST', align: 'right', sortValue: (r) => toNum(r.gstAmt), render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInrExact(r.gstAmt)}</span> },
      { key: 'withGst', header: 'Sales With GST', align: 'right', sortValue: (r) => toNum(r.withGst), render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInrExact(r.withGst)}</span> },
      { key: 'costExclTax', header: 'Cost Excl Tax', align: 'right', sortValue: (r) => toNum(r.costExclTax), render: (r) => fmtInrExact(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => toNum(r.costTaxAmt), render: (r) => <span className="text-cyan-700 dark:text-cyan-300">{fmtInrExact(r.costTaxAmt)}</span> },
      { key: 'costWithTax', header: 'Cost With Tax', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => <span className="font-bold text-indigo-700 dark:text-indigo-300">{fmtInrExact(r.costWithTax)}</span> },
      { key: 'profitAmount', header: 'Profit', align: 'right', sortValue: (r) => toNum(r.profitAmount), render: (r) => <span className={toNum(r.profitAmount) < 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInrExact(r.profitAmount)}</span> },
      { key: 'marginPct', header: 'Margin %', align: 'right', sortValue: (r) => toNum(r.marginPct), render: (r) => `${r.marginPct}%` },
      { key: 'dueAmount', header: 'Due Balance', align: 'right', sortValue: (r) => toNum(r.dueAmount), render: (r) => <span className={toNum(r.dueAmount) > 0 ? 'font-semibold text-rose-600' : 'text-emerald-600'}>{fmtInrExact(r.dueAmount)}</span> },
    ],
    []
  );

  const s = model?.summary || {};

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <SalesChartCard
          title="Sales Billing vs Cost Breakdown (Excl / Tax / With Tax)"
          subtitle="Side-by-side Excl Tax, GST Tax & With Tax across Invoices, COGS, SOs & Samples"
          data={model?.charts?.salesVsCostTaxComparison || []}
          layout="horizontal"
          pieKey="withTax"
          series={[
            { key: 'exclTax', label: 'Without Tax', color: SALES_CHART_COLORS.blue },
            { key: 'taxAmt', label: 'Tax Amount', color: SALES_CHART_COLORS.amber },
            { key: 'withTax', label: 'With Tax', color: SALES_CHART_COLORS.orange },
          ]}
          csvFileName="sales-vs-cost-tax-split.csv"
          loading={loading}
          isDark={isDark}
        />

        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 sm:p-4">
          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 mb-2">
            Active Pipeline Charges & Tax Split
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs tabular-nums">
            {[
              { label: 'CGST', val: fmtInrExact(s.activeNonSuperseded?.cgst) },
              { label: 'SGST', val: fmtInrExact(s.activeNonSuperseded?.sgst) },
              { label: 'IGST', val: fmtInrExact(s.activeNonSuperseded?.igst) },
              { label: 'Freight', val: fmtInrExact(s.activeNonSuperseded?.freight) },
              { label: 'Packing', val: fmtInrExact(s.activeNonSuperseded?.packingCharges) },
              { label: 'Loading', val: fmtInrExact(s.activeNonSuperseded?.loadingCharges) },
              { label: 'Other Charges', val: fmtInrExact(s.activeNonSuperseded?.otherCharges) },
              { label: 'Discounts', val: fmtInrExact(s.activeNonSuperseded?.discountValue) },
              { label: 'Round Off', val: fmtSignedInrExact(s.activeNonSuperseded?.roundOff) },
              { label: 'Internal ERP', val: fmtInrExact(s.portalVsInternal?.internal?.withGst) },
              { label: 'Customer Portal', val: fmtInrExact(s.portalVsInternal?.portal?.withGst) },
              { label: 'Total Billed GST', val: fmtInrExact(s.invoicesAndPos?.gstAmt) },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-2.5 py-2">
                <div className="text-[9.5px] font-bold uppercase text-slate-400">{item.label}</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 break-words">{item.val}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <SalesDataTable
        rows={model?.documentStageMatrix || []}
        columns={columns}
        searchFields={(r) => [r.stageLabel, r.stageKey]}
        searchPlaceholder="Filter stage..."
        stickyFirstCol
        loading={loading}
        initialSortKey="withGst"
        initialSortDir="desc"
        csvFileName="sales-document-stage-cost-matrix.csv"
        onRowClick={(r) => {
          const t = r?.redirectType;
          onNavigate(!t || t === 'ALL' ? '/sales/list' : `/sales/list?type=${encodeURIComponent(t)}`);
        }}
      />
    </div>
  );
}

export function LedgerTab({ model, loading, onOpenOrder }) {
  const [sub, setSub] = useState('all');

  const groups = useMemo(() => {
    const docs = model?.documents || [];
    return {
      all: docs,
      invoices: docs.filter((d) => !d.isDeleted && !d.isCancelled && (d.classification === 'INVOICE' || d.classification === 'POS')),
      so: docs.filter((d) => !d.isDeleted && !d.isCancelled && (d.classification === 'WAITING_SALES_ORDER' || d.classification === 'INVOICED_SO')),
      qt: docs.filter((d) => !d.isDeleted && !d.isCancelled && (d.classification === 'WAITING_QUOTATION' || d.classification === 'CONVERTED_QT')),
      samples: docs.filter((d) => !d.isDeleted && !d.isCancelled && d.isSample),
    };
  }, [model]);

  const activeRows = groups[sub] || groups.all;
  const stageOpts = useMemo(
    () => [...new Set(activeRows.map((r) => formatSalesStageLabel(r.classification)).filter(Boolean))],
    [activeRows]
  );

  const columns = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'docNo', header: 'Doc Ref', nowrap: true, render: (r) => <span className="font-mono font-bold text-[#0A6ED1] dark:text-blue-300">{r.docNo}</span> },
      {
        key: 'classification',
        header: 'Stage',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${DOC_BADGE_MAP[r.classification] || ''}`}>
            {formatSalesStageLabel(r.classification)}
          </span>
        ),
      },
      {
        key: 'customerName',
        header: 'Customer & Flow',
        render: (r) => (
          <div className="min-w-[140px] max-w-[220px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.customerName}>{r.customerName}</div>
            <div className="truncate text-[10px] text-slate-400">
              {r.status}{r.parentDocNo ? ` · From ${r.parentDocNo}` : ''}{r.childDocNo ? ` → ${r.childDocNo}` : ''}
            </div>
          </div>
        ),
      },
      { key: 'totalQty', header: 'Qty', align: 'right', sortValue: (r) => toNum(r.totalQty), render: (r) => fmtQtyExact(r.totalQty) },
      { key: 'exclGst', header: 'Without GST', align: 'right', sortValue: (r) => toNum(r.exclGst), render: (r) => fmtInrExact(r.exclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => toNum(r.gstAmt), render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInrExact(r.gstAmt)}</span> },
      {
        key: 'withGst',
        header: 'With GST',
        align: 'right',
        sortValue: (r) => toNum(r.withGst),
        render: (r) => r.isSample
          ? <span className="font-bold text-teal-700 dark:text-teal-300">Free Rs 0</span>
          : <span className="font-bold text-slate-900 dark:text-white">{fmtInrExact(r.withGst)}</span>,
      },
      { key: 'costExclTax', header: 'Cost Excl', align: 'right', sortValue: (r) => toNum(r.costExclTax), render: (r) => fmtInrExact(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => toNum(r.costTaxAmt), render: (r) => fmtInrExact(r.costTaxAmt) },
      { key: 'costWithTax', header: 'Cost Total', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => <span className="font-semibold text-indigo-700 dark:text-indigo-300">{fmtInrExact(r.costWithTax)}</span> },
      { key: 'profitAmount', header: 'Profit', align: 'right', sortValue: (r) => toNum(r.profitAmount), render: (r) => <span className={toNum(r.profitAmount) < 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInrExact(r.profitAmount)}</span> },
      { key: 'paidAmount', header: 'Paid', align: 'right', sortValue: (r) => toNum(r.paidAmount), render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInrExact(r.paidAmount)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => toNum(r.dueAmount), render: (r) => <span className={toNum(r.dueAmount) > 0 ? 'font-semibold text-rose-600' : 'text-emerald-600'}>{fmtInrExact(r.dueAmount)}</span> },
      {
        key: 'paymentStatus',
        header: 'Pay',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold ${PAY_BADGE_MAP[r.paymentStatus] || PAY_BADGE_MAP.PENDING}`}>
            {r.paymentStatus === 'FREE_SAMPLE' ? 'SAMPLE' : r.paymentStatus}
          </span>
        ),
      },
    ],
    []
  );

  const csvCols = useMemo(
    () => [
      { key: 'date', header: 'Date', csvValue: (r) => fmtDateISO(r.date) },
      { key: 'docNo', header: 'Doc No' },
      { key: 'type', header: 'Document Type' },
      { key: 'classification', header: 'Stage', csvValue: (r) => formatSalesStageLabel(r.classification) },
      { key: 'status', header: 'Status' },
      { key: 'orderSource', header: 'Channel' },
      { key: 'customerName', header: 'Customer' },
      { key: 'totalQty', header: 'Total Qty' },
      { key: 'exclGst', header: 'Sales Without GST' },
      { key: 'cgst', header: 'CGST' },
      { key: 'sgst', header: 'SGST' },
      { key: 'igst', header: 'IGST' },
      { key: 'gstAmt', header: 'Sales GST Total' },
      { key: 'freight', header: 'Freight' },
      { key: 'packingCharges', header: 'Packing Charges' },
      { key: 'discountValue', header: 'Discount' },
      { key: 'roundOff', header: 'Round Off' },
      { key: 'withGst', header: 'Sales With GST' },
      { key: 'costExclTax', header: 'Cost Without Tax' },
      { key: 'costTaxAmt', header: 'Cost Tax' },
      { key: 'costWithTax', header: 'Cost With Tax' },
      { key: 'profitAmount', header: 'Profit' },
      { key: 'marginPct', header: 'Margin %' },
      { key: 'paidAmount', header: 'Paid' },
      { key: 'dueAmount', header: 'Due Balance' },
      { key: 'notionalWithGst', header: 'Notional Retail Value' },
    ],
    []
  );

  return (
    <div className="space-y-3">
      <SubTabBar
        activeKey={sub}
        onChange={setSub}
        tabs={[
          { key: 'all', label: 'All Documents', count: groups.all.length },
          { key: 'invoices', label: 'Invoices & POS', count: groups.invoices.length },
          { key: 'so', label: 'Sales Orders', count: groups.so.length },
          { key: 'qt', label: 'Quotations', count: groups.qt.length },
          { key: 'samples', label: 'Samples', count: groups.samples.length },
        ]}
      />
      <SalesDataTable
        rows={activeRows}
        columns={columns}
        extraCsvColumns={csvCols}
        searchFields={(r) => [r.docNo, r.referenceNo, r.customerName, r.type, r.status, r.parentDocNo, r.childDocNo]}
        searchPlaceholder="Search doc no, customer, type, status..."
        stickyFirstCol
        loading={loading}
        onRowClick={onOpenOrder}
        filters={[
          { key: 'stage', label: 'All Stages', options: stageOpts, getValue: (r) => formatSalesStageLabel(r.classification) },
          { key: 'payment', label: 'All Payments', options: ['PAID', 'PARTIAL', 'PENDING', 'FREE_SAMPLE'], getValue: (r) => r.paymentStatus },
          { key: 'source', label: 'All Channels', options: ['INTERNAL', 'CUSTOMER_PORTAL'], getValue: (r) => r.orderSource },
        ]}
        dimRowPredicate={(r) => r.isDeleted || r.isCancelled || r.classification === 'CONVERTED_QT' || r.classification === 'INVOICED_SO'}
        initialSortKey="date"
        initialSortDir="desc"
        csvFileName={`sales-dashboard-${sub}-ledger.csv`}
      />
    </div>
  );
}

export function ItemsCustomersTab({ model, loading, isDark, onOpenOrder, onNavigate }) {
  const [sub, setSub] = useState('customers');

  const lineCols = useMemo(
    () => [
      { key: 'docNo', header: 'Doc No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-[#0A6ED1] dark:text-blue-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'type', header: 'Type', nowrap: true },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Item', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => toNum(r.qty), render: (r) => `${fmtQtyExact(r.qty)} ${r.uom || ''}` },
      { key: 'withoutGst', header: 'Sales Excl', align: 'right', sortValue: (r) => toNum(r.withoutGst), render: (r) => fmtInrExact(r.withoutGst) },
      { key: 'gstAmt', header: 'Sales GST', align: 'right', sortValue: (r) => toNum(r.gstAmt), render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInrExact(r.gstAmt)}</span> },
      { key: 'withGst', header: 'Sales With', align: 'right', sortValue: (r) => toNum(r.withGst), render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInrExact(r.withGst)}</span> },
      { key: 'costExclTax', header: 'Cost Excl', align: 'right', sortValue: (r) => toNum(r.costExclTax), render: (r) => fmtInrExact(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => toNum(r.costTaxAmt), render: (r) => fmtInrExact(r.costTaxAmt) },
      { key: 'costWithTax', header: 'Cost Total', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => fmtInrExact(r.costWithTax) },
      { key: 'profitAmount', header: 'Profit', align: 'right', sortValue: (r) => toNum(r.profitAmount), render: (r) => <span className={toNum(r.profitAmount) < 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInrExact(r.profitAmount)}</span> },
    ],
    []
  );

  const productCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => toNum(r.rank), render: (r) => <span className="font-semibold text-slate-400">{r.rank}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product / Item', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'invoicedQty', header: 'Inv Qty', align: 'right', sortValue: (r) => toNum(r.invoicedQty), render: (r) => fmtQtyExact(r.invoicedQty) },
      { key: 'waitingQty', header: 'Open SO/QT', align: 'right', sortValue: (r) => toNum(r.waitingQty), render: (r) => fmtQtyExact(r.waitingQty) },
      { key: 'sampleQty', header: 'Sample Qty', align: 'right', sortValue: (r) => toNum(r.sampleQty), render: (r) => <span className="font-semibold text-teal-700 dark:text-teal-300">{fmtQtyExact(r.sampleQty)}</span> },
      { key: 'exclGst', header: 'Without GST', align: 'right', sortValue: (r) => toNum(r.exclGst), render: (r) => fmtInrExact(r.exclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => toNum(r.gstAmt), render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInrExact(r.gstAmt)}</span> },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => toNum(r.withGst), render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInrExact(r.withGst)}</span> },
      { key: 'costWithTax', header: 'Inv Cost', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => fmtInrExact(r.costWithTax) },
      { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', sortValue: (r) => toNum(r.sampleCostWithTax), render: (r) => fmtInrExact(r.sampleCostWithTax) },
      { key: 'profitAmount', header: 'Net Profit', align: 'right', sortValue: (r) => toNum(r.profitAmount), render: (r) => <span className={toNum(r.profitAmount) < 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInrExact(r.profitAmount)}</span> },
    ],
    []
  );

  const custCols = useMemo(
    () => [
      { key: 'name', header: 'Customer', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'customerType', header: 'Type', nowrap: true },
      { key: 'invoiceCount', header: 'Inv+POS', align: 'right', sortValue: (r) => toNum(r.invoiceCount) + toNum(r.posCount), render: (r) => toNum(r.invoiceCount) + toNum(r.posCount) },
      { key: 'salesOrderCount', header: 'SO / QT', align: 'right', sortValue: (r) => toNum(r.salesOrderCount) + toNum(r.quotationCount), render: (r) => `${r.salesOrderCount} / ${r.quotationCount}` },
      { key: 'sampleCount', header: 'Samples', align: 'right', sortValue: (r) => toNum(r.sampleCount) },
      { key: 'exclGst', header: 'Sales Excl', align: 'right', sortValue: (r) => toNum(r.exclGst), render: (r) => fmtInrExact(r.exclGst) },
      { key: 'gstAmt', header: 'Sales GST', align: 'right', sortValue: (r) => toNum(r.gstAmt), render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInrExact(r.gstAmt)}</span> },
      { key: 'withGst', header: 'Sales With', align: 'right', sortValue: (r) => toNum(r.withGst), render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInrExact(r.withGst)}</span> },
      { key: 'costWithTax', header: 'COGS Cost', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => fmtInrExact(r.costWithTax) },
      { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', sortValue: (r) => toNum(r.sampleCostWithTax), render: (r) => fmtInrExact(r.sampleCostWithTax) },
      { key: 'paidAmount', header: 'Paid', align: 'right', sortValue: (r) => toNum(r.paidAmount), render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInrExact(r.paidAmount)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => toNum(r.dueAmount), render: (r) => <span className={toNum(r.dueAmount) > 0 ? 'font-bold text-rose-600' : 'text-emerald-600'}>{fmtInrExact(r.dueAmount)}</span> },
      { key: 'waitingWithGst', header: 'Open SO/QT', align: 'right', sortValue: (r) => toNum(r.waitingWithGst), render: (r) => fmtInrExact(r.waitingWithGst) },
    ],
    []
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <SalesChartCard
          title="Top 12 Products: Revenue vs Cost vs Profit"
          subtitle="Billed sales revenue vs production FIFO cost & net profit (exact Rs)"
          data={model?.charts?.topProductsRevenueCost || []}
          layout="horizontal"
          pieKey="withGst"
          series={[
            { key: 'exclGst', label: 'Sales Excl GST', color: SALES_CHART_COLORS.blue },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.rose },
            { key: 'profitAmount', label: 'Net Profit', color: SALES_CHART_COLORS.emerald },
          ]}
          csvFileName="top-12-products.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="Top 12 Customers: Paid vs Due vs COGS"
          subtitle="Collections, pending receivables & COGS exposure per customer (exact Rs)"
          data={model?.charts?.topCustomersSales || []}
          layout="horizontal"
          pieKey="withGst"
          series={[
            { key: 'paidAmount', label: 'Paid', color: SALES_CHART_COLORS.emerald },
            { key: 'dueAmount', label: 'Due', color: SALES_CHART_COLORS.rose },
            { key: 'costWithTax', label: 'COGS Cost', color: SALES_CHART_COLORS.indigo },
          ]}
          csvFileName="top-12-customers.csv"
          loading={loading}
          isDark={isDark}
        />
      </div>

      <SubTabBar
        activeKey={sub}
        onChange={setSub}
        tabs={[
          { key: 'customers', label: 'Customer Ledger', count: model?.customers?.length || 0 },
          { key: 'products', label: 'Product Ranking', count: model?.productSalesRanking?.length || 0 },
          { key: 'line_items', label: 'All Line Items', count: model?.lineItems?.length || 0 },
        ]}
      />
      {sub === 'line_items' ? (
        <SalesDataTable
          rows={model?.lineItems || []}
          columns={lineCols}
          searchFields={(r) => [r.docNo, r.code, r.name, r.category, r.customerName, r.type]}
          searchPlaceholder="Search item, doc no, customer..."
          stickyFirstCol
          loading={loading}
          onRowClick={onOpenOrder}
          initialSortKey="date"
          initialSortDir="desc"
          csvFileName="sales-line-items-cost-gst-ledger.csv"
        />
      ) : sub === 'products' ? (
        <SalesDataTable
          rows={model?.productSalesRanking || []}
          columns={productCols}
          searchFields={(r) => [r.code, r.name, r.category]}
          searchPlaceholder="Search sold or sample product..."
          stickyFirstCol
          loading={loading}
          initialSortKey="rank"
          initialSortDir="asc"
          csvFileName="sales-product-ranking-cost-gst.csv"
        />
      ) : (
        <SalesDataTable
          rows={model?.customers || []}
          columns={custCols}
          searchFields={(r) => [r.name, r.phone, r.gstin, r.customerType]}
          searchPlaceholder="Search customer, phone, GSTIN..."
          stickyFirstCol
          loading={loading}
          onRowClick={(r) => onNavigate(`/sales/list?search=${encodeURIComponent(r.name)}`)}
          initialSortKey="withGst"
          initialSortDir="desc"
          csvFileName="sales-customers-ledger-due-cost.csv"
        />
      )}
    </div>
  );
}

export function SamplesReturnsTab({ model, loading, isDark, onOpenOrder }) {
  const [sub, setSub] = useState('sample_docs');

  const sampleDocCols = useMemo(
    () => [
      { key: 'docNo', header: 'Sample No', nowrap: true, render: (r) => <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'customerName', header: 'Recipient / Customer', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.customerName}</span> },
      { key: 'totalQty', header: 'Sample Qty', align: 'right', sortValue: (r) => toNum(r.totalQty), render: (r) => <span className="font-bold text-teal-700 dark:text-teal-300">{fmtQtyExact(r.totalQty)}</span> },
      { key: 'costExclTax', header: 'Cost Excl Tax', align: 'right', sortValue: (r) => toNum(r.costExclTax), render: (r) => fmtInrExact(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost GST Tax', align: 'right', sortValue: (r) => toNum(r.costTaxAmt), render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInrExact(r.costTaxAmt)}</span> },
      { key: 'costWithTax', header: 'Cost With Tax', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInrExact(r.costWithTax)}</span> },
      { key: 'notionalWithGst', header: 'MRP (Incl)', align: 'right', sortValue: (r) => toNum(r.notionalWithGst), render: (r) => fmtInrExact(r.notionalWithGst) },
    ],
    []
  );

  const sampleLineCols = useMemo(
    () => [
      { key: 'docNo', header: 'Sample No', nowrap: true, render: (r) => <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'customerName', header: 'Customer' },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product / Item', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => toNum(r.qty), render: (r) => `${fmtQtyExact(r.qty)} ${r.uom || ''}` },
      { key: 'fifoUnitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => toNum(r.fifoUnitCost), render: (r) => fmtInrExact(r.fifoUnitCost) },
      { key: 'costExclTax', header: 'Cost Excl', align: 'right', sortValue: (r) => toNum(r.costExclTax), render: (r) => fmtInrExact(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => toNum(r.costTaxAmt), render: (r) => fmtInrExact(r.costTaxAmt) },
      { key: 'costWithTax', header: 'Cost Total', align: 'right', sortValue: (r) => toNum(r.costWithTax), render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInrExact(r.costWithTax)}</span> },
    ],
    []
  );

  const deletedCols = useMemo(
    () => [
      { key: 'docNo', header: 'Doc No', nowrap: true, render: (r) => <span className="font-mono font-bold text-rose-700 dark:text-rose-300">{r.docNo}</span> },
      { key: 'documentType', header: 'Type', nowrap: true },
      { key: 'source', header: 'Audit Source', nowrap: true },
      { key: 'customerName', header: 'Customer' },
      { key: 'deletedAt', header: 'Deleted At', nowrap: true, render: (r) => fmtDateISO(r.deletedAt) },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => toNum(r.qty), render: (r) => fmtQtyExact(r.qty) },
      { key: 'exclGst', header: 'Without GST', align: 'right', sortValue: (r) => toNum(r.exclGst), render: (r) => fmtInrExact(r.exclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => toNum(r.gstAmt), render: (r) => fmtInrExact(r.gstAmt) },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => toNum(r.withGst), render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInrExact(r.withGst)}</span> },
      { key: 'deletedBy', header: 'Deleted By' },
      { key: 'reason', header: 'Reason / Status' },
    ],
    []
  );

  const returnCols = useMemo(
    () => [
      { key: 'returnNo', header: 'Return No', nowrap: true, render: (r) => <span className="font-mono font-bold text-rose-700 dark:text-rose-300">{r.returnNo}</span> },
      { key: 'invoiceDocNo', header: 'Invoice No', nowrap: true },
      { key: 'customerName', header: 'Customer' },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'quantity', header: 'Qty', align: 'right', sortValue: (r) => toNum(r.quantity), render: (r) => fmtQtyExact(r.quantity) },
      { key: 'exclTax', header: 'Without GST', align: 'right', sortValue: (r) => toNum(r.exclTax), render: (r) => fmtInrExact(r.exclTax) },
      { key: 'tax', header: 'GST Amt', align: 'right', sortValue: (r) => toNum(r.tax), render: (r) => fmtInrExact(r.tax) },
      { key: 'withTax', header: 'Refund With GST', align: 'right', sortValue: (r) => toNum(r.withTax), render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInrExact(r.withTax)}</span> },
      { key: 'refundMethod', header: 'Method' },
      { key: 'status', header: 'Status' },
    ],
    []
  );

  return (
    <div className="space-y-3">
      <SalesChartCard
        title="Sample Orders Product Cost vs Notional MRP Value"
        subtitle="Cost Excl Tax, Cost GST Tax, Cost With Tax vs retail price of free samples (exact Rs)"
        data={model?.charts?.sampleCostBreakdown || []}
        layout="horizontal"
        pieKey="costWithTax"
        series={[
          { key: 'costExclTax', label: 'Sample Cost Excl', color: SALES_CHART_COLORS.cyan },
          { key: 'costTaxAmt', label: 'Cost Tax', color: SALES_CHART_COLORS.amber },
          { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.rose },
          { key: 'notionalWithGst', label: 'MRP Value', color: SALES_CHART_COLORS.indigo },
        ]}
        csvFileName="sample-cost-breakdown.csv"
        loading={loading}
        isDark={isDark}
      />

      <SubTabBar
        activeKey={sub}
        onChange={setSub}
        tabs={[
          { key: 'sample_docs', label: 'Sample Orders', count: model?.sampleOrdersDetail?.length || 0 },
          { key: 'sample_lines', label: 'Sample Line Items', count: model?.sampleLineItems?.length || 0 },
          { key: 'returns', label: 'Sales Returns', count: model?.returns?.length || 0 },
          { key: 'deleted', label: 'Deleted / Cancelled', count: model?.deletedAuditRecords?.length || 0 },
        ]}
      />

      {sub === 'sample_docs' ? (
        <SalesDataTable
          rows={model?.sampleOrdersDetail || []}
          columns={sampleDocCols}
          searchFields={(r) => [r.docNo, r.customerName, r.status]}
          searchPlaceholder="Search sample doc no, customer..."
          stickyFirstCol
          loading={loading}
          onRowClick={onOpenOrder}
          initialSortKey="date"
          initialSortDir="desc"
          csvFileName="sample-orders-cost-audit.csv"
        />
      ) : sub === 'sample_lines' ? (
        <SalesDataTable
          rows={model?.sampleLineItems || []}
          columns={sampleLineCols}
          searchFields={(r) => [r.docNo, r.code, r.name, r.customerName]}
          searchPlaceholder="Search sample item or customer..."
          stickyFirstCol
          loading={loading}
          onRowClick={onOpenOrder}
          initialSortKey="costWithTax"
          initialSortDir="desc"
          csvFileName="sample-line-items-cost-audit.csv"
        />
      ) : sub === 'returns' ? (
        <SalesDataTable
          rows={model?.returns || []}
          columns={returnCols}
          searchFields={(r) => [r.returnNo, r.invoiceDocNo, r.customerName, r.reason]}
          searchPlaceholder="Search return no, invoice, customer..."
          stickyFirstCol
          loading={loading}
          initialSortKey="date"
          initialSortDir="desc"
          csvFileName="sales-returns-refunds-audit.csv"
        />
      ) : (
        <SalesDataTable
          rows={model?.deletedAuditRecords || []}
          columns={deletedCols}
          searchFields={(r) => [r.docNo, r.customerName, r.documentType, r.deletedBy, r.reason]}
          searchPlaceholder="Search deleted doc, customer, reason..."
          stickyFirstCol
          loading={loading}
          initialSortKey="deletedAt"
          initialSortDir="desc"
          csvFileName="sales-deleted-cancelled-audit.csv"
        />
      )}
    </div>
  );
}

export function Analytics9Tab({ model, loading, isDark }) {
  const [globalSwitch, setGlobalSwitch] = useState({ type: 'bar', seq: 0 });
  const c = model?.charts || {};

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
          9 Interactive Sales Charts (Exact Amounts & Quantities)
        </span>
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
          {[
            { key: 'bar', label: 'All Bar', Icon: BarChart2 },
            { key: 'area', label: 'All Area', Icon: TrendingUp },
            { key: 'pie', label: 'All Pie', Icon: PieIcon },
          ].map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setGlobalSwitch((prev) => ({ type: key, seq: prev.seq + 1 }))}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                globalSwitch.type === key ? 'bg-[#0A6ED1] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <SalesChartCard
          title="1. Document Types Comparison"
          subtitle="Tax Invoices, POS, Active SO, Quotations, Sample Orders & Deleted"
          data={c.docTypeComparison || []}
          globalSwitch={globalSwitch}
          pieKey="withGst"
          series={[
            { key: 'exclGst', label: 'Sales Excl GST', color: SALES_CHART_COLORS.blue },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.indigo },
            { key: 'withGst', label: 'Sales With GST', color: SALES_CHART_COLORS.emerald },
          ]}
          tableColumns={[
            { key: 'name', header: 'Stage' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInrExact(r.exclGst) },
            { key: 'costWithTax', header: 'Cost Total', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'withGst', header: 'Sales With', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          csvFileName="chart-1-doc-type-comparison.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="2. Sales Billing vs Cost (Tax Split)"
          subtitle="Excl Tax, GST Tax & With Tax across Invoices, COGS, SOs & Samples"
          data={c.salesVsCostTaxComparison || []}
          layout="horizontal"
          globalSwitch={globalSwitch}
          pieKey="withTax"
          series={[
            { key: 'exclTax', label: 'Without Tax', color: SALES_CHART_COLORS.blue },
            { key: 'taxAmt', label: 'Tax Amount', color: SALES_CHART_COLORS.amber },
            { key: 'withTax', label: 'With Tax', color: SALES_CHART_COLORS.orange },
          ]}
          tableColumns={[
            { key: 'name', header: 'Category' },
            { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInrExact(r.exclTax) },
            { key: 'taxAmt', header: 'Tax Amt', align: 'right', render: (r) => fmtInrExact(r.taxAmt) },
            { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInrExact(r.withTax) },
          ]}
          csvFileName="chart-2-sales-vs-cost-tax.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="3. Daily Billing, COGS & Sample Cost Trend"
          subtitle="Daily billed value With GST compared with COGS & Sample Cost"
          data={c.dailySalesTrend || []}
          defaultType="area"
          globalSwitch={globalSwitch}
          pieKey="withGst"
          series={[
            { key: 'withGst', label: 'Billing With GST', color: SALES_CHART_COLORS.emerald },
            { key: 'costWithTax', label: 'COGS Cost', color: SALES_CHART_COLORS.indigo },
            { key: 'sampleCostWithTax', label: 'Sample Cost', color: SALES_CHART_COLORS.rose },
          ]}
          tableColumns={[
            { key: 'name', header: 'Date' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInrExact(r.exclGst) },
            { key: 'withGst', header: 'Sales With', align: 'right', render: (r) => fmtInrExact(r.withGst) },
            { key: 'costWithTax', header: 'COGS Cost', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', render: (r) => fmtInrExact(r.sampleCostWithTax) },
          ]}
          csvFileName="chart-3-daily-sales-trend.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="4. Commercial Funnel"
          subtitle="Quotation → Sales Order → Invoice & POS → Sample"
          data={c.pipelineFunnel || []}
          globalSwitch={globalSwitch}
          pieKey="withGst"
          series={[
            { key: 'withGst', label: 'Value / Retail MRP', color: SALES_CHART_COLORS.blue },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.orange },
          ]}
          tableColumns={[
            { key: 'name', header: 'Stage' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'withGst', header: 'Value With Tax', align: 'right', render: (r) => fmtInrExact(r.withGst) },
            { key: 'costWithTax', header: 'Cost With Tax', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
          ]}
          csvFileName="chart-4-commercial-funnel.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="5. Top 12 Products: Revenue vs Cost vs Profit"
          subtitle="Billed sales revenue vs production FIFO cost & net profit"
          data={c.topProductsRevenueCost || []}
          layout="horizontal"
          globalSwitch={globalSwitch}
          pieKey="withGst"
          series={[
            { key: 'exclGst', label: 'Sales Excl GST', color: SALES_CHART_COLORS.blue },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.rose },
            { key: 'profitAmount', label: 'Net Profit', color: SALES_CHART_COLORS.emerald },
          ]}
          tableColumns={[
            { key: 'name', header: 'Product' },
            { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInrExact(r.exclGst) },
            { key: 'costWithTax', header: 'Cost', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'profitAmount', header: 'Profit', align: 'right', render: (r) => fmtSignedInrExact(r.profitAmount) },
          ]}
          csvFileName="chart-5-top-products.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="6. Top 12 Customers: Paid vs Due vs COGS"
          subtitle="Receivables, settled billing & cost exposure per customer"
          data={c.topCustomersSales || []}
          layout="horizontal"
          globalSwitch={globalSwitch}
          pieKey="withGst"
          series={[
            { key: 'paidAmount', label: 'Paid', color: SALES_CHART_COLORS.emerald },
            { key: 'dueAmount', label: 'Due', color: SALES_CHART_COLORS.rose },
            { key: 'costWithTax', label: 'COGS Cost', color: SALES_CHART_COLORS.indigo },
          ]}
          tableColumns={[
            { key: 'name', header: 'Customer' },
            { key: 'paidAmount', header: 'Paid', align: 'right', render: (r) => fmtInrExact(r.paidAmount) },
            { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInrExact(r.dueAmount) },
            { key: 'costWithTax', header: 'Cost', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'withGst', header: 'Total Billed', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          csvFileName="chart-6-top-customers.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="7. Sample Product Cost vs MRP"
          subtitle="Cost Excl Tax, Cost GST Tax, Cost With Tax vs notional retail MRP"
          data={c.sampleCostBreakdown || []}
          layout="horizontal"
          globalSwitch={globalSwitch}
          pieKey="costWithTax"
          series={[
            { key: 'costExclTax', label: 'Sample Cost Excl', color: SALES_CHART_COLORS.cyan },
            { key: 'costTaxAmt', label: 'Cost Tax', color: SALES_CHART_COLORS.amber },
            { key: 'costWithTax', label: 'Cost With Tax', color: SALES_CHART_COLORS.rose },
            { key: 'notionalWithGst', label: 'MRP Value', color: SALES_CHART_COLORS.indigo },
          ]}
          tableColumns={[
            { key: 'name', header: 'Product' },
            { key: 'qty', header: 'Sample Qty', align: 'right', render: (r) => fmtQtyExact(r.qty) },
            { key: 'costExclTax', header: 'Cost Excl', align: 'right', render: (r) => fmtInrExact(r.costExclTax) },
            { key: 'costWithTax', header: 'Cost With', align: 'right', render: (r) => fmtInrExact(r.costWithTax) },
            { key: 'notionalWithGst', header: 'MRP Value', align: 'right', render: (r) => fmtInrExact(r.notionalWithGst) },
          ]}
          csvFileName="chart-7-sample-cost.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="8. Payment Settlement & Sample Mix"
          subtitle="Paid vs Partial vs Pending receivables vs Free Sample cost"
          data={c.paymentStatusMix || []}
          defaultType="pie"
          globalSwitch={globalSwitch}
          pieKey="withGst"
          series={[
            { key: 'paidAmount', label: 'Paid', color: SALES_CHART_COLORS.emerald },
            { key: 'dueAmount', label: 'Due', color: SALES_CHART_COLORS.rose },
            { key: 'withGst', label: 'Total / Sample Cost', color: SALES_CHART_COLORS.blue },
          ]}
          tableColumns={[
            { key: 'name', header: 'Payment Status' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'paidAmount', header: 'Paid', align: 'right', render: (r) => fmtInrExact(r.paidAmount) },
            { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInrExact(r.dueAmount) },
            { key: 'withGst', header: 'Total / Cost', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          csvFileName="chart-8-payment-status.csv"
          loading={loading}
          isDark={isDark}
        />

        <SalesChartCard
          title="9. GST Tax Mode & Sales Channel Split"
          subtitle="Intra-State (CGST+SGST) vs Inter-State (IGST) & Internal vs Portal"
          data={c.taxAndChannelMix || []}
          layout="horizontal"
          globalSwitch={globalSwitch}
          pieKey="withGst"
          className="lg:col-span-2"
          series={[
            { key: 'exclGst', label: 'Without GST', color: SALES_CHART_COLORS.blue },
            { key: 'gstAmt', label: 'GST Amount', color: SALES_CHART_COLORS.amber },
            { key: 'withGst', label: 'With GST', color: SALES_CHART_COLORS.indigo },
          ]}
          tableColumns={[
            { key: 'name', header: 'Bucket' },
            { key: 'docs', header: 'Docs', align: 'right' },
            { key: 'exclGst', header: 'Without GST', align: 'right', render: (r) => fmtInrExact(r.exclGst) },
            { key: 'gstAmt', header: 'GST Amt', align: 'right', render: (r) => fmtInrExact(r.gstAmt) },
            { key: 'withGst', header: 'With GST', align: 'right', render: (r) => fmtInrExact(r.withGst) },
          ]}
          csvFileName="chart-9-tax-channel-mix.csv"
          loading={loading}
          isDark={isDark}
        />
      </div>
    </div>
  );
}

/**
 * Operational fallback view for roles without access to `/api/reports/sales_reports` (e.g., SALES_TEAM).
 */
export function SalesRoleFallbackView({ fallbackData, loading, onNavigate }) {
  const d = fallbackData || {};
  const statusPie = Object.entries(d.orderStatusBreakdown || {}).map(([name, val]) => ({
    name,
    value: typeof val === 'object' && val !== null ? toNum(val.count ?? val.value) : toNum(val),
  }));

  const recentCols = useMemo(
    () => [
      { key: 'referenceNo', header: 'Reference', nowrap: true, render: (r) => <span className="font-mono font-bold text-[#0A6ED1] dark:text-blue-300">{r.referenceNo || r.id?.slice(0, 8)}</span> },
      { key: 'customerName', header: 'Customer' },
      { key: 'productNames', header: 'Products' },
      { key: 'grandTotal', header: 'Amount', align: 'right', sortValue: (r) => toNum(r.grandTotal || r.totalSubtotal), render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtInrExact(r.grandTotal || r.totalSubtotal)}</span> },
      { key: 'status', header: 'Status' },
      { key: 'createdAt', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.createdAt) },
    ],
    []
  );

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
        Showing operational Sales view for your role. Full cost breakdown, GST audit, sample order cost, and deleted order audit require Admin, Supervisor, or Accountant access.
      </div>

      <div className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5">
        {[
          { label: "Today's Revenue", val: fmtInrExact(d.todaySales?.revenue), sub: `${d.todaySales?.orders || 0} orders`, accent: '#0A6ED1' },
          { label: 'Month Revenue', val: fmtInrExact(d.monthSales?.revenue), sub: `${d.monthSales?.orders || 0} orders`, accent: '#6366f1' },
          { label: 'Year Revenue', val: fmtInrExact(d.yearSales?.revenue), sub: `${d.yearSales?.orders || 0} orders`, accent: '#10b981' },
          { label: 'Conversion Rate', val: `${d.conversionRate || 0}%`, sub: 'Quote → Confirmed', accent: '#f59e0b' },
          { label: 'Customers', val: `${d.newCustomers || 0} new`, sub: `of ${d.totalCustomers || 0} total`, accent: '#ef4444' },
        ].map((card) => (
          <div key={card.label} className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
            <div className="absolute inset-x-0 top-0 h-0.5" style={{ background: card.accent }} />
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{card.label}</div>
            <div className="mt-1 text-[15px] font-black text-slate-900 dark:text-slate-100 tabular-nums break-words">
              {loading ? <Skeleton className="h-6 w-20" /> : card.val}
            </div>
            <div className="mt-1 pt-1 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400">{card.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <Card className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 mb-2">Daily Revenue (Last 14 Days)</div>
          <div className="h-[240px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={Array.isArray(d.dailySales) ? d.dailySales : []} margin={{ top: 8, right: 12, left: 2, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} />
                <YAxis width={86} tick={{ fill: '#64748b', fontSize: 9.5 }} tickFormatter={(v) => fmtInrExact(v)} />
                <Tooltip formatter={(v) => fmtInrExact(v)} />
                <Area type="monotone" dataKey="revenue" stroke="#10b981" fill="#10b981" fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 mb-2">Order Status Breakdown</div>
          <div className="h-[240px] w-full min-w-0">
            {statusPie.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No data yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie data={statusPie} dataKey="value" nameKey="name" cx="50%" cy="44%" innerRadius="38%" outerRadius="68%" paddingAngle={2} isAnimationActive={false}>
                    {statusPie.map((_, i) => <Cell key={i} fill={SALES_PIE_PALETTE[i % SALES_PIE_PALETTE.length]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <SalesDataTable
        rows={d.recentOrders || []}
        columns={recentCols}
        searchFields={(r) => [r.referenceNo, r.customerName, r.productNames, r.status]}
        searchPlaceholder="Search recent orders..."
        loading={loading}
        onRowClick={(r) => onNavigate(`/sales/list?id=${encodeURIComponent(r.id)}&from=sales`)}
        csvFileName="sales-recent-orders.csv"
      />
    </div>
  );
}
