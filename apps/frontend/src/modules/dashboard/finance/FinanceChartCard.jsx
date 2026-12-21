import { useId, useMemo, useState } from 'react';
import {
  BarChart2, Download, PieChart as PieIcon, Table2, TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useIsCompactScreen } from '@/hooks/useIsCompactScreen';
import {
  exportFinanceCsv,
  FINANCE_CHART_COLORS,
  FINANCE_PIE_PALETTE,
  fmtInrExact,
  toNum,
} from './financeFormatters';

/**
 * Executive-styled interactive chart card for Finance Dashboard.
 * Supports Bar | Area | Pie + inline Table + CSV export.
 * Uses exact INR values (no K/L/Cr) and disables mount animations for instant tab switching.
 */
export default function FinanceChartCard({
  title,
  subtitle,
  data = [],
  xKey = 'name',
  series = [],
  pieKey = null,
  defaultType = 'bar',
  stacked = false,
  horizontal = false,
  valueFormatter = (v) => fmtInrExact(v),
  tableColumns = [],
  csvFileName = '',
  loading = false,
  isDark = false,
  badge = null,
  heightClass = 'h-[250px] sm:h-[270px]',
  className = '',
  children = null,
}) {
  const uid = useId().replace(/:/g, '');
  const isCompact = useIsCompactScreen();
  const [chartType, setChartType] = useState(defaultType);
  const [showTable, setShowTable] = useState(false);

  const activePieKey = pieKey || series[0]?.key || 'value';
  const axisTickColor = isDark ? '#cbd5e1' : '#475569';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#cbd5e1',
    borderRadius: '0.6rem',
    fontSize: '11.5px',
    color: isDark ? '#f8fafc' : '#0f172a',
  };

  const truncateLabel = (v) => {
    const s = String(v ?? '');
    const maxLen = isCompact ? 12 : 20;
    return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
  };

  const pieData = useMemo(() => {
    const pos = (Array.isArray(data) ? data : [])
      .map((d) => ({ name: String(d[xKey] ?? '—'), value: Math.max(0, toNum(d[activePieKey])) }))
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value);
    if (pos.length <= 8) return pos;
    const top = pos.slice(0, 7);
    const otherSum = pos.slice(7).reduce((acc, x) => acc + x.value, 0);
    return [...top, { name: 'Others', value: Math.round(otherSum * 100) / 100 }];
  }, [data, xKey, activePieKey]);

  const effectiveCols = tableColumns.length > 0
    ? tableColumns
    : [
        { key: xKey, label: 'Category' },
        ...series.map((s) => ({ key: s.key, label: s.label, align: 'right', format: (r) => valueFormatter(r[s.key]) })),
      ];

  const hasCsv = Boolean(csvFileName && Array.isArray(data) && data.length > 0);

  const renderVisual = () => {
    if (children) return children;
    if (loading) {
      return <Skeleton className="h-full w-full rounded-lg" />;
    }
    if (!Array.isArray(data) || data.length === 0) {
      return (
        <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 text-xs font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-950/40 dark:text-slate-400">
          No data yet
        </div>
      );
    }

    if (showTable) {
      return (
        <div className="h-full overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                {effectiveCols.map((c) => (
                  <th
                    key={c.key}
                    className={`px-2.5 py-2 font-bold whitespace-nowrap ${c.align === 'right' ? 'text-right' : ''}`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((row, idx) => (
                <tr key={`${row[xKey] ?? idx}-${idx}`} className="border-b border-slate-100 dark:border-slate-800/60 hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  {effectiveCols.map((c) => (
                    <td
                      key={c.key}
                      className={`px-2.5 py-1.5 whitespace-nowrap ${c.align === 'right' ? 'text-right tabular-nums font-medium' : 'font-semibold text-slate-800 dark:text-slate-100'}`}
                    >
                      {c.format ? c.format(row) : (row[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (chartType === 'pie') {
      if (pieData.length === 0) {
        return (
          <div className="flex h-full items-center justify-center text-xs text-slate-400">
            No positive values to display in pie chart
          </div>
        );
      }
      return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart>
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={isCompact ? 42 : 52}
              outerRadius={isCompact ? 76 : 92}
              paddingAngle={2}
              isAnimationActive={false}
            >
              {pieData.map((_, i) => (
                <Cell key={i} fill={FINANCE_PIE_PALETTE[i % FINANCE_PIE_PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => valueFormatter(v)} />
            <Legend wrapperStyle={{ fontSize: '11px', color: axisTickColor }} />
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'area') {
      return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
            <defs>
              {series.map((s, idx) => (
                <linearGradient key={s.key} id={`finArea-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={s.color || FINANCE_PIE_PALETTE[idx % FINANCE_PIE_PALETTE.length]} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={s.color || FINANCE_PIE_PALETTE[idx % FINANCE_PIE_PALETTE.length]} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
            <XAxis dataKey={xKey} tick={{ fontSize: 10.5, fill: axisTickColor }} tickFormatter={truncateLabel} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 10, fill: axisTickColor }} tickFormatter={(v) => valueFormatter(v).replace('Rs ', '')} width={isCompact ? 68 : 92} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => [valueFormatter(v), name]} />
            <Legend wrapperStyle={{ fontSize: '11px', color: axisTickColor }} />
            {series.map((s, idx) => {
              const color = s.color || FINANCE_PIE_PALETTE[idx % FINANCE_PIE_PALETTE.length];
              return (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={color}
                  fill={`url(#finArea-${uid}-${idx})`}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    if (horizontal) {
      return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} layout="vertical" margin={{ top: 6, right: 14, left: 6, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
            <XAxis type="number" tick={{ fontSize: 10, fill: axisTickColor }} tickFormatter={(v) => valueFormatter(v).replace('Rs ', '')} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey={xKey} width={isCompact ? 86 : 128} tick={{ fontSize: 10.5, fill: axisTickColor }} tickFormatter={truncateLabel} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => [valueFormatter(v), name]} />
            <Legend wrapperStyle={{ fontSize: '11px', color: axisTickColor }} />
            {series.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color || FINANCE_PIE_PALETTE[idx % FINANCE_PIE_PALETTE.length]}
                stackId={stacked ? (s.stackId || 's') : undefined}
                radius={[0, 4, 4, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      );
    }

    return (
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
          <XAxis dataKey={xKey} tick={{ fontSize: 10.5, fill: axisTickColor }} tickFormatter={truncateLabel} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 10, fill: axisTickColor }} tickFormatter={(v) => valueFormatter(v).replace('Rs ', '')} width={isCompact ? 68 : 92} axisLine={false} tickLine={false} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => [valueFormatter(v), name]} />
          <Legend wrapperStyle={{ fontSize: '11px', color: axisTickColor }} />
          {series.map((s, idx) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={s.color || FINANCE_CHART_COLORS.primary || FINANCE_PIE_PALETTE[idx % FINANCE_PIE_PALETTE.length]}
              stackId={stacked ? (s.stackId || 's') : undefined}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <Card className={`border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden min-w-0 ${className}`}>
      <CardHeader className="p-3 sm:p-4 pb-2 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <CardTitle className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
              {title}
            </CardTitle>
            {badge && (
              <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wide bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <CardDescription className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {subtitle}
            </CardDescription>
          )}
        </div>

        {!children && (
          <div className="flex items-center gap-1 shrink-0">
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-0.5">
              {[
                { key: 'bar', icon: BarChart2, label: 'Bar' },
                { key: 'area', icon: TrendingUp, label: 'Area' },
                { key: 'pie', icon: PieIcon, label: 'Pie' },
              ].map((t) => {
                const Icon = t.icon;
                const active = !showTable && chartType === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    title={t.label}
                    onClick={() => { setShowTable(false); setChartType(t.key); }}
                    className={`p-1 rounded transition cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-[#0A6ED1] shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
              <button
                type="button"
                title="Table view"
                onClick={() => setShowTable((v) => !v)}
                className={`p-1 rounded transition cursor-pointer ${
                  showTable
                    ? 'bg-white dark:bg-slate-800 text-[#0A6ED1] shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
              </button>
            </div>
            {hasCsv && (
              <button
                type="button"
                title="Export CSV"
                onClick={() => exportFinanceCsv(csvFileName, effectiveCols.map((c) => ({
                  key: c.key,
                  label: c.label,
                  csvValue: c.csvValue || c.format || ((r) => r[c.key]),
                })), data)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className={`p-3 sm:p-4 pt-3 ${children ? '' : heightClass}`}>
        {renderVisual()}
      </CardContent>
    </Card>
  );
}
