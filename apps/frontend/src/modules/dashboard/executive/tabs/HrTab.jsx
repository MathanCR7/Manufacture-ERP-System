import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Lock } from 'lucide-react';
import ChartCard from '../ChartCard';
import { CHART_COLORS, formatInr, formatMetricValue } from '../formatters';

export default function HrTab({ data, loading }) {
  const m = data?.metrics || {};
  const pay = data?.paySummary || { restricted: true };

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5">
        {[
          { label: 'Total Headcount', text: m.headcount?.value ?? '—', sub: `${m.headcount?.active ?? 0} active / ${m.headcount?.inactive ?? 0} inactive` },
          { label: 'Attendance %', text: formatMetricValue(m.attendancePct, { suffix: '%' }), sub: m.attendancePct?.note },
          { label: 'Overtime Hours', text: formatMetricValue(m.overtimeHours, { suffix: ' h' }), sub: m.overtimeHours?.note },
          { label: 'Overtime Cost', text: pay.restricted ? 'Restricted' : formatMetricValue(m.overtimeCost, { currency: true }), sub: m.overtimeCost?.note },
          { label: 'Safety Incidents', text: 'Not tracked', sub: 'No safety incident table' },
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard title="Headcount by Role" units="Active & inactive User records" loading={loading} empty={(data?.headcountByRoleDonut || []).length === 0}>
          <div className="h-[230px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.headcountByRoleDonut || []} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} isAnimationActive={false}>
                  {(data?.headcountByRoleDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Compensation Summary" units="Server-enforced role restriction" status={loading ? undefined : (pay.restricted ? 'missing' : 'available')} loading={loading}>
          {pay.restricted ? (
            <div className="h-[260px] flex flex-col items-center justify-center gap-2 text-center text-slate-500">
              <Lock className="w-6 h-6 text-slate-400" />
              <p className="text-xs font-semibold">Restricted to authorised roles (MAIN_MASTER / ADMIN)</p>
              <p className="text-[11px] text-slate-400">{pay.note}</p>
            </div>
          ) : (
            <div className="space-y-3 py-4">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <div className="text-[10px] font-bold uppercase text-slate-400">Total Monthly Gross Pay</div>
                <div className="text-xl font-black text-slate-900 dark:text-slate-100 mt-1">{formatInr(pay.totalMonthlyGrossPay)}</div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                <div className="text-[10px] font-bold uppercase text-slate-400">Total Yearly CTC</div>
                <div className="text-xl font-black text-slate-900 dark:text-slate-100 mt-1">{formatInr(pay.totalYearlyCtc)}</div>
              </div>
              <p className="text-[11px] text-slate-500">Populated on {pay.populatedCount} employee record(s).</p>
            </div>
          )}
        </ChartCard>
      </div>
    </div>
  );
}
