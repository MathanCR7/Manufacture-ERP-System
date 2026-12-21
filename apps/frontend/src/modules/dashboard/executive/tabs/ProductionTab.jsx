import {
  Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { CHART_COLORS, exportCsv, formatDateIst, formatInr, formatMetricValue, formatNumber } from '../formatters';

export default function ProductionTab({ data, loading, onOpenDrilldown }) {
  const m = data?.metrics || {};
  const batchCols = [
    { key: 'referenceNo', label: 'Ref No' },
    { key: 'productName', label: 'Product' },
    { key: 'machineLine', label: 'Line' },
    { key: 'status', label: 'Status' },
    { key: 'startDate', label: 'Start Date', format: formatDateIst },
    { key: 'headerPlannedQty', label: 'Header Plan' },
    { key: 'goodOutputQty', label: 'Good Output' },
    { key: 'progressPct', label: 'Progress %', format: (v) => (v === null ? '—' : `${v}%`) },
    { key: 'batchHeaderCost', label: 'Header Cost', format: (v) => formatInr(v) },
    { key: 'dayOutputCost', label: 'Day-Output Cost', format: (v) => formatInr(v) },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'Plan % (Day Outputs)', text: formatMetricValue(m.planAchievementDayOutputPct, { suffix: '%' }), sub: m.planAchievementDayOutputPct?.note },
          { label: 'Plan % (Batch Header)', text: formatMetricValue(m.planAchievementBatchHeaderPct, { suffix: '%' }), sub: 'In-progress runs' },
          { label: 'Yield %', text: formatMetricValue(m.yieldPct, { suffix: '%' }), sub: 'Day output basis' },
          { label: 'Scrap % (Legacy)', text: formatMetricValue(m.scrapPctLegacy, { suffix: '%' }), sub: '3 output_details rows' },
          { label: 'Cost/Unit (Header)', text: formatMetricValue(m.costPerUnitBatchHeader, { currency: true, short: false }), sub: 'Batch header cost' },
          { label: 'Cost/Unit (Day Out)', text: formatMetricValue(m.costPerUnitDayOutput, { currency: true, short: false }), sub: 'Day output cost' },
        ].map((c) => (
          <div key={c.label} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3 min-w-0">
            <div className="text-[10px] font-bold uppercase text-slate-400 truncate">{c.label}</div>
            {loading ? (
              <div className="space-y-1.5 mt-1.5 animate-pulse">
                <div className="h-5 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-2.5 w-24 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
            ) : (
              <>
                <div className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 mt-1 truncate" title={String(c.text)}>{c.text}</div>
                <div className="text-[10px] text-slate-500 truncate" title={c.sub}>{c.sub}</div>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard
          className="md:col-span-2 lg:col-span-2"
          title="Planned vs Actual Output & Cost/Unit"
          units="Units (bars) & Yield % (line)"
          loading={loading}
          empty={(data?.plannedVsActual || []).length === 0}
          onExportCsv={() => exportCsv('production-trend', [
            { key: 'period', label: 'Period' },
            { key: 'planned', label: 'Planned' },
            { key: 'actual', label: 'Actual' },
            { key: 'yieldPct', label: 'Yield %' },
            { key: 'costPerUnit', label: 'Cost/Unit' },
          ], data?.plannedVsActual || [])}
        >
          <div className="h-[220px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart data={data?.plannedVsActual || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis yAxisId="left" tick={{ fontSize: 10 }} width={50} />
                <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" width={40} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar yAxisId="left" dataKey="planned" name="Planned" fill="#cbd5e1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar yAxisId="left" dataKey="actual" name="Actual Good" fill="#0A6ED1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line yAxisId="right" type="monotone" dataKey="yieldPct" name="Yield %" stroke="#10b981" strokeWidth={2} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Batches by Status" units="Count" loading={loading} empty={(data?.batchesByStatusDonut || []).length === 0}>
          <div className="h-[220px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.batchesByStatusDonut || []} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} isAnimationActive={false}>
                  {(data?.batchesByStatusDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Standard vs Actual RM Consumption (by UOM)" units="Never sums across different units" loading={loading} empty={(data?.standardVsActualConsumptionByUom || []).length === 0}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-2 py-1.5 font-bold">UOM</th>
                <th className="px-2 py-1.5 font-bold text-right">Standard (Required)</th>
                <th className="px-2 py-1.5 font-bold text-right">Actual Used</th>
                <th className="px-2 py-1.5 font-bold text-right">Variance</th>
                <th className="px-2 py-1.5 font-bold text-right">Total Cost</th>
              </tr>
            </thead>
            <tbody>
              {(data?.standardVsActualConsumptionByUom || []).map((r) => (
                <tr key={r.uom} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="px-2 py-1.5 font-bold">{r.uom}</td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(r.required)}</td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(r.actual)}</td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(r.actual - r.required)}</td>
                  <td className="px-2 py-1.5 text-right">{formatInr(r.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Production Batches"
        units="Shows both batch header cost and day-output cost"
        loading={loading}
        empty={(data?.batchList || []).length === 0}
        onExportCsv={() => exportCsv('production-batches', batchCols, data?.batchList || [])}
        onDrillDown={() => onOpenDrilldown?.({ title: 'Production Batches', columns: batchCols, rows: data?.batchList || [], pagination: data?.batchListPagination })}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                {batchCols.map((c) => <th key={c.key} className="px-2 py-1.5 font-bold whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(data?.batchList || []).map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  {batchCols.map((c) => <td key={c.key} className="px-2 py-1.5 whitespace-nowrap">{c.format ? c.format(r[c.key], r) : (r[c.key] ?? '—')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
