import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { CHART_COLORS, exportCsv, formatDateIst, formatMetricValue } from '../formatters';

export default function QualityDispatchTab({ data, loading }) {
  const m = data?.metrics || {};
  const maintCols = [
    { key: 'assetId', label: 'Asset ID' },
    { key: 'assetName', label: 'Asset Name' },
    { key: 'department', label: 'Department' },
    { key: 'status', label: 'Status' },
    { key: 'nextMaintenance', label: 'Next PM Date', format: formatDateIst },
    { key: 'isOverdue', label: 'Overdue', format: (v) => (v ? 'YES' : 'Upcoming') },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'Production FPY %', text: formatMetricValue(m.productionFpyPct, { suffix: '%' }), sub: m.productionFpyPct?.note },
          { label: 'GRN Lab Pass %', text: formatMetricValue(m.grnLabPassPct, { suffix: '%' }), sub: m.grnLabPassPct?.note },
          { label: 'Rework / Rejected', text: `${m.reworkQty?.value ?? '—'} / ${m.rejectedQty?.value ?? '—'}`, sub: 'output_details rows' },
          { label: 'Machine Downtime', text: formatMetricValue(m.machineDowntimeHours, { suffix: ' h' }), sub: m.machineDowntimeHours?.note },
          { label: 'OEE', text: formatMetricValue(m.oee, { suffix: '%' }), sub: m.oee?.note },
          { label: 'Customer Complaints', text: 'Not tracked', sub: 'No complaints table' },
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
        <ChartCard title="QC Pass vs Fail" units="Production QC & GRN Lab kept separate" loading={loading} empty={(data?.passVsFail || []).every((x) => x.pass === 0 && x.fail === 0)}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.passVsFail || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="source" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 10 }} width={40} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="pass" name="Pass" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="fail" name="Fail" fill="#ef4444" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Dispatch Status (Sales Orders)" units="Excludes Quotations" note={m.onTimeDispatchPct?.note} loading={loading} empty={(data?.dispatchStatusDonut || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.dispatchStatusDonut || []} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} isAnimationActive={false}>
                  {(data?.dispatchStatusDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="On-Time Dispatch Trend" units="% Delivered on or before promised date" loading={loading} empty={(data?.onTimeTrend || []).length === 0} emptyText="No delivered Sales Orders yet">
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={data?.onTimeTrend || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 10 }} width={45} />
                <Tooltip />
                <Line type="monotone" dataKey="onTimePct" name="On-Time %" stroke="#0A6ED1" strokeWidth={2.5} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard title="Machine Downtime & OEE" units="Requires production_machine_logs & lab_production_test" status="empty" empty emptyText="No data yet — log machine run/downtime hours in production_machine_logs (hardcoded 92.4 × 88.0 × 98.2 removed)." />

        <ChartCard
          title={`Asset Maintenance Due (${data?.totalActiveAssets ?? 0} Active Assets)`}
          units="Overdue or due within 30 days"
          loading={loading}
          empty={(data?.maintenanceDue || []).length === 0}
          emptyText="No assets overdue or due within 30 days"
          onExportCsv={() => exportCsv('asset-maintenance-due', maintCols, data?.maintenanceDue || [])}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  {maintCols.map((c) => <th key={c.key} className="px-2 py-1.5 font-bold whitespace-nowrap">{c.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {(data?.maintenanceDue || []).map((r) => (
                  <tr key={r.assetId} className="border-b border-slate-100 dark:border-slate-800/60">
                    {maintCols.map((c) => <td key={c.key} className="px-2 py-1.5 whitespace-nowrap">{c.format ? c.format(r[c.key], r) : (r[c.key] ?? '—')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
