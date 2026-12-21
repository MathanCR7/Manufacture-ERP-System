import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { CHART_COLORS, exportCsv, formatInr, formatInrShort, formatMetricValue, formatNumber } from '../formatters';

export default function InventoryTab({ data, loading, onOpenDrilldown }) {
  const m = data?.metrics || {};
  const rmCols = [
    { key: 'code', label: 'Code' },
    { key: 'name', label: 'Raw Material' },
    { key: 'uom', label: 'UOM' },
    { key: 'currentStock', label: 'Current Stock', format: (v) => formatNumber(v) },
    { key: 'availableStock', label: 'Available', format: (v) => formatNumber(v) },
    { key: 'alertLevel', label: 'Alert Level', format: (v) => formatNumber(v) },
    { key: 'valuationFifo', label: 'FIFO Value', format: (v) => formatInr(v) },
    { key: 'avgDailyConsumption', label: 'Avg/Day' },
    { key: 'stockDays', label: 'Stock Days', format: (v) => (v === null ? '—' : `${v} d`) },
    { key: 'nonMoving90d', label: 'Non-Moving >90d', format: (v) => (v ? 'YES' : 'No') },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'RM Value (FIFO)', text: formatMetricValue(m.rmValueFifoInclTax, { currency: true }), sub: 'As of today · incl. GST' },
          { label: 'FG Value (Lot Cost)', text: formatMetricValue(m.fgValueAtLotCost, { currency: true }), sub: 'As of today' },
          { label: 'Stores & Spares', text: 'Not tracked', sub: 'No stock qty column' },
          { label: 'Out of Stock (RM/FG)', text: `${m.rmOutOfStock?.value ?? 0} / ${m.fgOutOfStock?.value ?? 0}`, sub: 'Zero stock SKUs' },
          { label: 'Expired RM Lots', text: m.expiredRmLots?.value ?? 0, sub: 'Active lots past expiry' },
          { label: 'Inv. Turnover', text: formatMetricValue(m.inventoryTurnover), sub: m.inventoryTurnover?.note || 'COGS ÷ Avg Inv' },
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
                <div className="text-[10px] text-slate-500 truncate" title={String(c.sub)}>{c.sub}</div>
              </>
            )}
          </div>
        ))}
      </div>

      {m.rmNoAlertLevelCount > 0 && (
        <div className="text-[11px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 rounded-lg px-3 py-2">
          {m.rmNoAlertLevelCount} raw materials have no alertLevel set — below-reorder alert count ({m.rmBelowReorder?.value ?? 0}) only covers configured SKUs.
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard title="Stock Value by Type" units="Rs (As of today · WIP qty only)" status="partial" loading={loading} empty={(data?.valueByTypeDonut || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.valueByTypeDonut || []} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} isAnimationActive={false}>
                  {(data?.valueByTypeDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="RM Lot Ageing (Count)" units="Lot counts · 0-30 / 31-60 / 61-90 / 90+ days" note={data?.rmAgeingNote} loading={loading} empty={(data?.rmAgeingSeries || []).length === 0}
          onExportCsv={() => exportCsv('inventory-rm-ageing', [{ key: 'bucket', label: 'Bucket' }, { key: 'lotCount', label: 'Lots' }, { key: 'kgQty', label: 'KG' }, { key: 'gQty', label: 'G' }, { key: 'lQty', label: 'L' }, { key: 'mlQty', label: 'ML' }, { key: 'nosQty', label: 'NOS' }], data?.rmAgeingSeries || [])}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.rmAgeingSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={40} />
                <Tooltip />
                <Bar dataKey="lotCount" name="Active RM Lots" fill="#0A6ED1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="FG Lot Ageing (Value at Cost)" units="Rs (finished_product_stock_lots.unit_cost)" loading={loading} empty={(data?.fgAgeingSeries || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.fgAgeingSeries || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={55} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="valueAtCost" name="FG Cost Value" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="RM Consumption Cost Trend" units="Rs (production_batch_rm_usage.total_cost)" loading={loading} empty={(data?.consumptionTrend || []).length === 0}>
        <div className="h-[200px] sm:h-[220px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={data?.consumptionTrend || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
              <XAxis dataKey="period" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} width={55} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
              <Tooltip formatter={(v) => formatInr(v)} />
              <Line type="monotone" dataKey="cost" name="Consumption Cost" stroke="#6366f1" strokeWidth={2.5} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <ChartCard
        title="Raw Material Stock Days & Non-Moving Items"
        units="Per-item stock days (never sums across units)"
        loading={loading}
        empty={(data?.rmItems || []).length === 0}
        onExportCsv={() => exportCsv('inventory-rm-items', rmCols, data?.rmItems || [])}
        onDrillDown={() => onOpenDrilldown?.({ title: 'Raw Material Inventory', columns: rmCols, rows: data?.rmItems || [], pagination: data?.rmItemsPagination })}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                {rmCols.map((c) => <th key={c.key} className="px-2 py-1.5 font-bold whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(data?.rmItems || []).slice(0, 15).map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  {rmCols.map((c) => <td key={c.key} className="px-2 py-1.5 whitespace-nowrap">{c.format ? c.format(r[c.key], r) : (r[c.key] ?? '—')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
