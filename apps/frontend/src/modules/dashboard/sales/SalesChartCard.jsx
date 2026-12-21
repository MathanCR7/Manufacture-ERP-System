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
  exportSalesCsv,
  fmtInrExact,
  SALES_CHART_COLORS,
  SALES_PIE_PALETTE,
  toNum,
} from './salesFormatters';

/**
 * Executive-styled interactive chart card (Bar | Area | Pie + inline Data table + CSV export).
 * Uses exact INR/quantity labels (never K/L/Cr) and disables mount animations so tab switching
 * always renders crisp, populated visuals immediately.
 */
export default function SalesChartCard({
  title,
  subtitle,
  data = [],
  layout = 'vertical',
  series = [],
  pieKey = null,
  defaultType = 'bar',
  globalSwitch = null,
  valueFormatter = (v) => fmtInrExact(v),
  tableColumns = [],
  csvFileName = '',
  loading = false,
  isDark = false,
  className = '',
}) {
  const uid = useId().replace(/:/g, '');
  const isCompact = useIsCompactScreen();
  const [localType, setLocalType] = useState(defaultType);
  const [lastSeq, setLastSeq] = useState(globalSwitch?.seq ?? 0);
  const [showTable, setShowTable] = useState(false);

  if (globalSwitch?.type && globalSwitch.seq !== lastSeq) {
    setLastSeq(globalSwitch.seq);
    setLocalType(globalSwitch.type);
  }

  const activePieKey = pieKey || series[series.length - 1]?.key || 'withGst';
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
    const maxLen = isCompact ? 13 : 22;
    return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
  };

  const pieData = useMemo(() => {
    const pos = data
      .map((d) => ({ name: d.name, value: toNum(d[activePieKey]) }))
      .filter((d) => d.value > 0);
    if (pos.length <= 8) return pos;
    const top = pos.slice(0, 7);
    const otherSum = pos.slice(7).reduce((acc, x) => acc + x.value, 0);
    return [...top, { name: 'Others', value: Math.round(otherSum * 100) / 100 }];
  }, [data, activePieKey]);

  const hasCsv = Boolean(csvFileName && data.length > 0 && tableColumns.length > 0);

  const renderVisual = () => {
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

    if (localType === 'pie') {
      if (pieData.length === 0) {
        return (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
            No positive values to plot in Pie view
          </div>
        );
      }
      const total = pieData.reduce((s, d) => s + d.value, 0);
      return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(value, name) => {
                const pct = total > 0 ? ((toNum(value) / total) * 100).toFixed(1) : '0.0';
                return [`${valueFormatter(value)} (${pct}%)`, name];
              }}
            />
            <Legend wrapperStyle={{ fontSize: isCompact ? 10 : 11 }} formatter={truncateLabel} />
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy={isCompact ? '40%' : '45%'}
              innerRadius={isCompact ? '36%' : '42%'}
              outerRadius={isCompact ? '64%' : '72%'}
              paddingAngle={2}
              isAnimationActive={false}
            >
              {pieData.map((_, idx) => (
                <Cell key={idx} fill={SALES_PIE_PALETTE[idx % SALES_PIE_PALETTE.length]} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (localType === 'area') {
      return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={data} margin={{ top: 8, right: 12, left: 2, bottom: 20 }}>
            <defs>
              {series.map((s, idx) => {
                const c = s.color || SALES_CHART_COLORS.blue;
                return (
                  <linearGradient key={s.key} id={`sg-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={c} stopOpacity={0.3} />
                    <stop offset="95%" stopColor={c} stopOpacity={0.03} />
                  </linearGradient>
                );
              })}
            </defs>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={truncateLabel}
              interval={0}
              angle={data.length > 4 ? -18 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 42 : 24}
            />
            <YAxis
              width={isCompact ? 76 : 92}
              tick={{ fill: axisTickColor, fontSize: 9.5 }}
              tickFormatter={(v) => valueFormatter(v)}
            />
            <Tooltip contentStyle={tooltipStyle} formatter={(v, name) => [valueFormatter(v), name]} />
            {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {series.map((s, idx) => (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color || SALES_CHART_COLORS.blue}
                strokeWidth={2}
                fill={`url(#sg-${uid}-${idx})`}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    if (layout === 'horizontal') {
      return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} layout="vertical" margin={{ top: 6, right: 14, left: 2, bottom: 6 }}>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fill: axisTickColor, fontSize: 9.5 }}
              tickFormatter={(v) => valueFormatter(v)}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={isCompact ? 92 : 132}
              tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }}
              tickFormatter={truncateLabel}
            />
            <Tooltip
              cursor={{ fill: isDark ? 'rgba(51,65,85,0.3)' : 'rgba(226,232,240,0.45)' }}
              contentStyle={tooltipStyle}
              formatter={(v, name) => [valueFormatter(v), name]}
            />
            {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color || SALES_CHART_COLORS.blue}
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
        <BarChart data={data} margin={{ top: 8, right: 12, left: 2, bottom: 20 }}>
          <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: axisTickColor, fontSize: 10 }}
            tickFormatter={truncateLabel}
            interval={0}
            angle={data.length > 4 ? -16 : 0}
            textAnchor={data.length > 4 ? 'end' : 'middle'}
            height={data.length > 4 ? 42 : 24}
          />
          <YAxis
            width={isCompact ? 76 : 92}
            tick={{ fill: axisTickColor, fontSize: 9.5 }}
            tickFormatter={(v) => valueFormatter(v)}
          />
          <Tooltip
            cursor={{ fill: isDark ? 'rgba(51,65,85,0.3)' : 'rgba(226,232,240,0.45)' }}
            contentStyle={tooltipStyle}
            formatter={(v, name) => [valueFormatter(v), name]}
          />
          {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={s.color || SALES_CHART_COLORS.blue}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <Card className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 overflow-hidden ${className}`}>
      <CardHeader className="p-3 sm:p-4 pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[12.5px] sm:text-[13.5px] font-bold text-slate-900 dark:text-slate-100 leading-snug">
              {title}
            </CardTitle>
            {subtitle && (
              <CardDescription className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                {subtitle}
              </CardDescription>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1 shrink-0">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
              {[
                { key: 'bar', label: 'Bar', Icon: BarChart2 },
                { key: 'area', label: 'Area', Icon: TrendingUp },
                { key: 'pie', label: 'Pie', Icon: PieIcon },
              ].map(({ key, label, Icon }) => {
                const active = localType === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLocalType(key)}
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer transition ${
                      active ? 'bg-[#0A6ED1] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                );
              })}
            </div>
            {tableColumns.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTable((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold cursor-pointer transition ${
                  showTable
                    ? 'border-[#0A6ED1] bg-blue-50 text-[#0A6ED1] dark:bg-blue-950/40 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Table2 className="w-3 h-3" />
                <span>{showTable ? 'Hide' : 'Data'}</span>
              </button>
            )}
            {hasCsv && (
              <button
                type="button"
                onClick={() => exportSalesCsv(csvFileName, tableColumns, data)}
                title="Export CSV"
                className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-3 sm:p-4 pt-1">
        <div className={`${localType === 'pie' ? 'h-[260px] sm:h-[245px]' : 'h-[235px] sm:h-[250px]'} w-full min-w-0`}>
          {renderVisual()}
        </div>

        {showTable && tableColumns.length > 0 && (
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                <tr>
                  {tableColumns.map((c) => (
                    <th key={c.key} className={`px-2 py-1.5 whitespace-nowrap ${c.align === 'right' ? 'text-right' : ''}`}>
                      {c.header ?? c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.length === 0 ? (
                  <tr>
                    <td colSpan={tableColumns.length} className="px-2 py-3 text-center text-slate-400">
                      No data yet
                    </td>
                  </tr>
                ) : (
                  data.map((row, idx) => (
                    <tr key={row.name || idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {tableColumns.map((c) => (
                        <td
                          key={c.key}
                          className={`px-2 py-1.5 whitespace-nowrap ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}
                        >
                          {c.render ? c.render(row) : (row[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
