import { useEffect, useId, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart2,
  BarChart3,
  ChevronRight,
  Info,
  Layers,
  PieChart as PieIcon,
  Radar as RadarIcon,
  Table2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeChartComparisonInsights,
  fmtInr,
  fmtQty,
  PIE_PALETTE,
  REPORT_CHART_COLORS,
  toNum,
} from '@/utils/overallReportUtils';

function useCompactChartViewport() {
  const [compact, setCompact] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 639px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  return compact;
}

const CHART_MODES = [
  { key: 'bar', label: 'Bar', Icon: BarChart2, title: 'Grouped Bar Comparison' },
  { key: 'stacked', label: 'Stack', Icon: Layers, title: 'Stacked Bar Breakdown' },
  { key: 'combo', label: 'Combo', Icon: BarChart3, title: 'Bar + Trend Line Combo' },
  { key: 'line', label: 'Line', Icon: Activity, title: 'Line Trend Comparison' },
  { key: 'area', label: 'Area', Icon: TrendingUp, title: 'Filled Area Comparison' },
  { key: 'pie', label: 'Donut', Icon: PieIcon, title: 'Share Donut Chart' },
  { key: 'radar', label: 'Radar', Icon: RadarIcon, title: 'Multi-Axis Radar Comparison' },
  { key: 'table', label: 'Data', Icon: Table2, title: 'Structured Table View' },
];

function CustomComparisonTooltip({ active, payload, label, valueFormatter, metricTotal, primaryMetricKey, isDark }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload || {};
  const primaryVal = toNum(row[primaryMetricKey]);
  const share = metricTotal > 0 && primaryVal > 0 ? ((primaryVal / metricTotal) * 100).toFixed(1) : null;

  return (
    <div
      className={`max-w-[260px] rounded-xl border px-3 py-2 text-xs shadow-lg backdrop-blur-sm ${
        isDark
          ? 'border-slate-700 bg-slate-900/95 text-slate-100'
          : 'border-slate-200 bg-white/95 text-slate-900'
      }`}
    >
      <div className="mb-1 border-b border-slate-200/70 pb-1 font-bold dark:border-slate-700">
        {label || row.name}
        {row.count !== undefined ? (
          <span className="ml-1.5 text-[10px] font-semibold text-slate-400">({row.count} recs)</span>
        ) : null}
      </div>
      <div className="space-y-0.5">
        {payload.map((entry) => (
          <div key={entry.dataKey || entry.name} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: entry.color }} />
              <span className="truncate">{entry.name}</span>
            </span>
            <span className="font-bold tabular-nums">{valueFormatter(entry.value, false)}</span>
          </div>
        ))}
        {share !== null ? (
          <div className="mt-1 flex items-center justify-between border-t border-slate-100 pt-1 text-[10px] font-semibold text-indigo-600 dark:border-slate-800 dark:text-indigo-300">
            <span>Share of Total</span>
            <span>{share}%</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Interactive Multi-Type Chart Card supporting Grouped Bar, Stacked Bar, Combo (Bar + Line),
 * Line, Area, Donut Pie, Radar, Data Table, and an expandable Comparison Details Inspector.
 */
export function MultiTypeChartCard({
  title,
  subtitle,
  data = [],
  series = [],
  stackedKeys = null,
  comboBarKeys = null,
  comboLineKey = null,
  comboLineLabel = 'Total Trend',
  pieKey = null,
  primaryMetricKey = null,
  valueFormatter = (v) => fmtInr(v),
  orientation = 'vertical', // 'vertical' | 'horizontal'
  defaultType = 'bar',
  globalSwitch = null,
  tableColumns = [],
  isDark = false,
  onDrillDown = null,
  drillDownLabel = 'Open Module',
}) {
  const uid = useId().replace(/:/g, '');
  const isCompact = useCompactChartViewport();
  const [chartType, setChartType] = useState(defaultType);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedItemName, setSelectedItemName] = useState(null);

  useEffect(() => {
    if (globalSwitch?.seq > 0 && globalSwitch?.type) {
      setChartType(globalSwitch.type);
    }
  }, [globalSwitch]);

  const activePieKey = pieKey || primaryMetricKey || series[series.length - 1]?.key || series[0]?.key;
  const activePrimaryKey = primaryMetricKey || activePieKey || series[0]?.key;

  const stackSeries = useMemo(() => {
    if (Array.isArray(stackedKeys) && stackedKeys.length > 0) {
      return series.filter((s) => stackedKeys.includes(s.key));
    }
    return series.length >= 2 ? series.slice(0, 2) : series;
  }, [series, stackedKeys]);

  const insights = useMemo(
    () => computeChartComparisonInsights(data, activePrimaryKey, series),
    [data, activePrimaryKey, series]
  );

  const selectedInsightItem = useMemo(() => {
    if (!insights.items.length) return null;
    if (selectedItemName) {
      return insights.items.find((i) => i.name === selectedItemName) || insights.leader;
    }
    return insights.leader;
  }, [insights, selectedItemName]);

  const pieData = useMemo(() => {
    if (!activePieKey || !Array.isArray(data)) return [];
    const positives = data
      .map((d) => ({ ...d, value: Math.max(0, toNum(d?.[activePieKey])) }))
      .filter((d) => d.value > 0)
      .sort((a, b) => b.value - a.value);
    if (positives.length <= 7) return positives;
    const top = positives.slice(0, 6);
    const othersVal = positives.slice(6).reduce((s, r) => s + r.value, 0);
    return [...top, { name: 'Others', value: Math.round(othersVal * 100) / 100 }];
  }, [data, activePieKey]);

  const radarData = useMemo(() => {
    const clean = (Array.isArray(data) ? data : []).slice(0, 8);
    return clean.map((d) => ({
      ...d,
      subject: String(d.shortLabel || d.name || '').slice(0, isCompact ? 8 : 14),
    }));
  }, [data, isCompact]);

  const axisTickColor = isDark ? '#94a3b8' : '#475569';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';

  const truncateLabel = (val) => {
    const str = String(val ?? '');
    const maxLen = isCompact ? 9 : 16;
    return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
  };

  const handlePointClick = (entry) => {
    const itemName = entry?.name || entry?.activeLabel || entry?.payload?.name;
    if (itemName) {
      setSelectedItemName(itemName);
      setDetailsOpen(true);
    }
  };

  const renderChartCanvas = () => {
    if (!Array.isArray(data) || data.length === 0) {
      return (
        <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          No records available for comparison
        </div>
      );
    }

    if (chartType === 'table') {
      const cols =
        tableColumns.length > 0
          ? tableColumns
          : [
              { key: 'name', header: 'Item' },
              ...series.map((s) => ({
                key: s.key,
                header: s.label,
                align: 'right',
                render: (r) => valueFormatter(r[s.key], false),
              })),
            ];
      return (
        <div className="h-full overflow-auto rounded-lg border border-slate-200/80 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-[11px]">
            <thead className="sticky top-0 bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <tr>
                {cols.map((c) => (
                  <th key={c.key} className={`px-2 py-1.5 whitespace-nowrap ${c.align === 'right' ? 'text-right' : ''}`}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.map((r, i) => (
                <tr
                  key={r.name || i}
                  onClick={() => handlePointClick(r)}
                  className="cursor-pointer hover:bg-blue-50/50 dark:hover:bg-slate-800/60"
                >
                  {cols.map((c) => (
                    <td
                      key={c.key}
                      className={`px-2 py-1.5 ${c.align === 'right' ? 'text-right tabular-nums' : 'font-medium'}`}
                    >
                      {c.render ? c.render(r) : r[c.key] ?? '—'}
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
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Zero values only — switch to Bar or Data view
          </div>
        );
      }
      const total = pieData.reduce((s, x) => s + x.value, 0);
      return (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              content={
                <CustomComparisonTooltip
                  valueFormatter={valueFormatter}
                  metricTotal={total}
                  primaryMetricKey="value"
                  isDark={isDark}
                />
              }
            />
            <Legend
              wrapperStyle={{ fontSize: isCompact ? '10px' : '11px', paddingTop: '4px' }}
              formatter={(v) => truncateLabel(v)}
            />
            <Pie
              data={pieData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy={isCompact ? '42%' : '46%'}
              innerRadius={isCompact ? '38%' : '45%'}
              outerRadius={isCompact ? '66%' : '76%'}
              paddingAngle={2}
              isAnimationActive={false}
              onClick={handlePointClick}
            >
              {pieData.map((_, idx) => (
                <Cell key={idx} fill={PIE_PALETTE[idx % PIE_PALETTE.length]} className="cursor-pointer" />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'radar') {
      const radarSeries = series.slice(0, 3);
      return (
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart cx="50%" cy="50%" outerRadius={isCompact ? '62%' : '72%'} data={radarData}>
            <PolarGrid stroke={gridColor} />
            <PolarAngleAxis dataKey="subject" tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }} />
            <PolarRadiusAxis
              tick={{ fill: axisTickColor, fontSize: 9 }}
              tickFormatter={(v) => valueFormatter(v, true)}
            />
            <Tooltip
              content={
                <CustomComparisonTooltip
                  valueFormatter={valueFormatter}
                  metricTotal={insights.total}
                  primaryMetricKey={activePrimaryKey}
                  isDark={isDark}
                />
              }
            />
            <Legend wrapperStyle={{ fontSize: isCompact ? '10px' : '11px' }} />
            {radarSeries.map((s, idx) => {
              const color = s.color || PIE_PALETTE[idx % PIE_PALETTE.length];
              return (
                <Radar
                  key={s.key}
                  name={s.label}
                  dataKey={s.key}
                  stroke={color}
                  fill={color}
                  fillOpacity={0.22}
                  dot={{ r: 3.5 }}
                  isAnimationActive={false}
                />
              );
            })}
          </RadarChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'line') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 8, right: 12, left: isCompact ? 0 : 4, bottom: 20 }}
            onClick={handlePointClick}
          >
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }}
              tickFormatter={truncateLabel}
              interval={0}
              angle={data.length > 4 ? -18 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 40 : 24}
            />
            <YAxis
              width={isCompact ? 46 : 60}
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={(v) => valueFormatter(v, true)}
            />
            <Tooltip
              content={
                <CustomComparisonTooltip
                  valueFormatter={valueFormatter}
                  metricTotal={insights.total}
                  primaryMetricKey={activePrimaryKey}
                  isDark={isDark}
                />
              }
            />
            <Legend wrapperStyle={{ fontSize: isCompact ? '10px' : '11px', paddingTop: '4px' }} />
            {series.map((s, idx) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color || PIE_PALETTE[idx % PIE_PALETTE.length]}
                strokeWidth={2.25}
                dot={{ r: 3.5 }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'area') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            margin={{ top: 8, right: 12, left: isCompact ? 0 : 4, bottom: 20 }}
            onClick={handlePointClick}
          >
            <defs>
              {series.map((s, idx) => {
                const c = s.color || PIE_PALETTE[idx % PIE_PALETTE.length];
                return (
                  <linearGradient key={s.key} id={`o-grad-${uid}-${idx}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={c} stopOpacity={0.32} />
                    <stop offset="95%" stopColor={c} stopOpacity={0.03} />
                  </linearGradient>
                );
              })}
            </defs>
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }}
              tickFormatter={truncateLabel}
              interval={0}
              angle={data.length > 4 ? -18 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 40 : 24}
            />
            <YAxis
              width={isCompact ? 46 : 60}
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={(v) => valueFormatter(v, true)}
            />
            <Tooltip
              content={
                <CustomComparisonTooltip
                  valueFormatter={valueFormatter}
                  metricTotal={insights.total}
                  primaryMetricKey={activePrimaryKey}
                  isDark={isDark}
                />
              }
            />
            <Legend wrapperStyle={{ fontSize: isCompact ? '10px' : '11px', paddingTop: '4px' }} />
            {series.map((s, idx) => {
              const c = s.color || PIE_PALETTE[idx % PIE_PALETTE.length];
              return (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={c}
                  fill={`url(#o-grad-${uid}-${idx})`}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              );
            })}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'combo') {
      const bars = comboBarKeys
        ? series.filter((s) => comboBarKeys.includes(s.key))
        : series.slice(0, Math.max(1, series.length - 1));
      const lineKey = comboLineKey || activePrimaryKey;
      return (
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 12, left: isCompact ? 0 : 4, bottom: 20 }}
            onClick={handlePointClick}
          >
            <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }}
              tickFormatter={truncateLabel}
              interval={0}
              angle={data.length > 4 ? -18 : 0}
              textAnchor={data.length > 4 ? 'end' : 'middle'}
              height={data.length > 4 ? 40 : 24}
            />
            <YAxis
              width={isCompact ? 46 : 60}
              tick={{ fill: axisTickColor, fontSize: 10 }}
              tickFormatter={(v) => valueFormatter(v, true)}
            />
            <Tooltip
              content={
                <CustomComparisonTooltip
                  valueFormatter={valueFormatter}
                  metricTotal={insights.total}
                  primaryMetricKey={activePrimaryKey}
                  isDark={isDark}
                />
              }
            />
            <Legend wrapperStyle={{ fontSize: isCompact ? '10px' : '11px', paddingTop: '4px' }} />
            {bars.map((s, idx) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color || PIE_PALETTE[idx % PIE_PALETTE.length]}
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
                className="cursor-pointer"
              />
            ))}
            <Line
              type="monotone"
              dataKey={lineKey}
              name={comboLineLabel}
              stroke={REPORT_CHART_COLORS.rose}
              strokeWidth={2.5}
              dot={{ r: 4, fill: REPORT_CHART_COLORS.rose }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      );
    }

    // Grouped Bar or Stacked Bar (supports horizontal or vertical layout cleanly)
    const isStacked = chartType === 'stacked';
    const isHoriz = orientation === 'horizontal';
    const barSeries = isStacked ? stackSeries : series;

    return (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          layout={isHoriz ? 'vertical' : 'horizontal'}
          margin={
            isHoriz
              ? { top: 6, right: 16, left: 4, bottom: 6 }
              : { top: 8, right: 12, left: isCompact ? 0 : 4, bottom: 20 }
          }
          onClick={handlePointClick}
        >
          <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={isHoriz} horizontal={!isHoriz} />
          {isHoriz ? (
            <>
              <XAxis
                type="number"
                tick={{ fill: axisTickColor, fontSize: 10 }}
                tickFormatter={(v) => valueFormatter(v, true)}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={isCompact ? 82 : 122}
                tick={{ fill: axisTickColor, fontSize: isCompact ? 9.5 : 10.5 }}
                tickFormatter={truncateLabel}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey="name"
                tick={{ fill: axisTickColor, fontSize: isCompact ? 9 : 10 }}
                tickFormatter={truncateLabel}
                interval={0}
                angle={data.length > 4 ? -18 : 0}
                textAnchor={data.length > 4 ? 'end' : 'middle'}
                height={data.length > 4 ? 40 : 24}
              />
              <YAxis
                width={isCompact ? 46 : 60}
                tick={{ fill: axisTickColor, fontSize: 10 }}
                tickFormatter={(v) => valueFormatter(v, true)}
              />
            </>
          )}
          <Tooltip
            content={
              <CustomComparisonTooltip
                valueFormatter={valueFormatter}
                metricTotal={insights.total}
                primaryMetricKey={activePrimaryKey}
                isDark={isDark}
              />
            }
          />
          <Legend wrapperStyle={{ fontSize: isCompact ? '10px' : '11px', paddingTop: '4px' }} />
          {barSeries.map((s, idx) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              stackId={isStacked ? 'stack' : undefined}
              fill={s.color || PIE_PALETTE[idx % PIE_PALETTE.length]}
              radius={
                isStacked
                  ? (idx === barSeries.length - 1 ? (isHoriz ? [0, 4, 4, 0] : [4, 4, 0, 0]) : [0, 0, 0, 0])
                  : isHoriz
                    ? [0, 4, 4, 0]
                    : [4, 4, 0, 0]
              }
              maxBarSize={26}
              isAnimationActive={false}
              className="cursor-pointer"
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-2.5 sm:p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900/95">
      {/* Header + All-Type Switcher + Details Button */}
      <div className="mb-2 flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-extrabold tracking-tight text-slate-900 sm:text-[13px] dark:text-slate-100">
            {title}
          </h3>
          {subtitle ? (
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <div className="inline-flex flex-wrap items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            {CHART_MODES.map(({ key, label, Icon, title: modeTitle }) => {
              const active = chartType === key;
              return (
                <button
                  key={key}
                  type="button"
                  title={modeTitle}
                  onClick={() => setChartType(key)}
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setDetailsOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
              detailsOpen
                ? 'border-indigo-600 bg-indigo-600 text-white shadow-2xs'
                : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
            }`}
          >
            <Info className="h-3 w-3" aria-hidden="true" />
            <span>{detailsOpen ? 'Hide Details' : 'Details View'}</span>
          </button>
        </div>
      </div>

      {/* Responsive Chart Viewport */}
      <div className="h-60 w-full min-w-0 sm:h-72">{renderChartCanvas()}</div>

      {/* Quick Comparison Micro-Strip */}
      {insights.count > 0 ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-2.5 py-1.5 text-[10.5px] dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <strong className="text-slate-500 dark:text-slate-400">Leader:</strong>{' '}
              <span className="font-bold text-slate-900 dark:text-white">
                {insights.leader?.name}
              </span>{' '}
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                ({valueFormatter(insights.leader?._metricValue, false)} · {insights.leader?._sharePct}%)
              </span>
            </span>
            <span>
              <strong className="text-slate-500 dark:text-slate-400">Avg:</strong>{' '}
              <span className="font-semibold">{valueFormatter(insights.average, false)}</span>
            </span>
            <span>
              <strong className="text-slate-500 dark:text-slate-400">Total:</strong>{' '}
              <span className="font-bold text-emerald-700 dark:text-emerald-300">{valueFormatter(insights.total, false)}</span>
            </span>
          </div>
          {onDrillDown ? (
            <button
              type="button"
              onClick={onDrillDown}
              className="inline-flex items-center gap-0.5 text-[10.5px] font-bold text-blue-600 hover:underline dark:text-blue-400"
            >
              <span>{drillDownLabel}</span>
              <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Expandable Comparison Intelligence & Details View */}
      {detailsOpen && insights.count > 0 ? (
        <div className="mt-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/35 p-2.5 sm:p-3 dark:border-indigo-900/60 dark:bg-indigo-950/25">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200/60 pb-1.5 dark:border-indigo-900/60">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-900 dark:text-indigo-200">
              <BarChart3 className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <span>Detailed Comparison & Analytical Breakdown ({insights.count} items)</span>
            </div>
            <button
              type="button"
              onClick={() => setDetailsOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-slate-800"
              aria-label="Close details view"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* 4 Analytical Highlight Cards */}
          <div className="mb-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="rounded-lg border border-white bg-white p-2 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-[9px] font-bold uppercase text-slate-400">Combined Total</div>
              <div className="text-xs font-extrabold tabular-nums text-slate-900 sm:text-sm dark:text-white">
                {valueFormatter(insights.total, false)}
              </div>
            </div>
            <div className="rounded-lg border border-white bg-white p-2 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-[9px] font-bold uppercase text-slate-400">Average / Entry</div>
              <div className="text-xs font-extrabold tabular-nums text-blue-700 sm:text-sm dark:text-blue-300">
                {valueFormatter(insights.average, false)}
              </div>
            </div>
            <div className="rounded-lg border border-white bg-white p-2 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-[9px] font-bold uppercase text-slate-400">Highest Share</div>
              <div className="truncate text-xs font-extrabold text-emerald-700 dark:text-emerald-300" title={insights.leader?.name}>
                {insights.leader?.name} ({insights.leader?._sharePct}%)
              </div>
            </div>
            <div className="rounded-lg border border-white bg-white p-2 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="text-[9px] font-bold uppercase text-slate-400">Selected Focus</div>
              <div className="truncate text-xs font-extrabold text-indigo-700 dark:text-indigo-300" title={selectedInsightItem?.name}>
                {selectedInsightItem?.name || '—'}
              </div>
            </div>
          </div>

          {/* Selected Item Deep Comparison Card */}
          {selectedInsightItem ? (
            <div className="mb-2.5 rounded-lg border border-indigo-200 bg-white p-2.5 dark:border-indigo-900 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Inspected Entry
                  </span>
                  <div className="text-xs font-extrabold text-slate-900 sm:text-sm dark:text-white">
                    {selectedInsightItem.name}
                    {selectedInsightItem.count !== undefined ? (
                      <span className="ml-2 text-[11px] font-semibold text-slate-500">
                        ({fmtQty(selectedInsightItem.count, 0)} records)
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                    Share: {selectedInsightItem._sharePct}%
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      selectedInsightItem._vsAvgPct >= 0
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {selectedInsightItem._vsAvgPct >= 0 ? `+${selectedInsightItem._vsAvgPct}%` : `${selectedInsightItem._vsAvgPct}%`} vs Avg
                  </span>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {selectedInsightItem._breakdown.map((b) => (
                  <div key={b.key} className="rounded border border-slate-100 bg-slate-50/70 px-2 py-1 dark:border-slate-800 dark:bg-slate-800/50">
                    <div className="flex items-center gap-1 text-[9.5px] font-semibold text-slate-500 dark:text-slate-400">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: b.color }} />
                      <span className="truncate">{b.label}</span>
                    </div>
                    <div className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-slate-100">
                      {valueFormatter(b.value, false)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Side-by-Side Comparison List (Mobile-friendly Cards + Desktop Table) */}
          <div className="space-y-1.5 sm:hidden">
            {insights.items.map((item) => {
              const isSelected = selectedInsightItem?.name === item.name;
              return (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => setSelectedItemName(item.name)}
                  className={`w-full rounded-lg border p-2 text-left transition-colors ${
                    isSelected
                      ? 'border-indigo-500 bg-white shadow-2xs dark:bg-slate-900'
                      : 'border-slate-200 bg-white/80 dark:border-slate-800 dark:bg-slate-900/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="truncate">{item.name}</span>
                    <span className="tabular-nums text-blue-700 dark:text-blue-300">
                      {valueFormatter(item._metricValue, false)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500"
                      style={{ width: `${Math.min(100, item._sharePct)}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                    <span>Share: {item._sharePct}%</span>
                    <span>{item._vsAvgPct >= 0 ? `+${item._vsAvgPct}%` : `${item._vsAvgPct}%`} vs avg</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="hidden overflow-x-auto rounded-lg border border-slate-200 bg-white sm:block dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="px-2.5 py-1.5">Item / Stage</th>
                  {series.map((s) => (
                    <th key={s.key} className="px-2.5 py-1.5 text-right whitespace-nowrap">
                      {s.label}
                    </th>
                  ))}
                  <th className="px-2.5 py-1.5 text-right whitespace-nowrap">Share %</th>
                  <th className="px-2.5 py-1.5 text-right whitespace-nowrap">vs Average</th>
                  <th className="px-2 py-1.5 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {insights.items.map((item) => {
                  const isSelected = selectedInsightItem?.name === item.name;
                  return (
                    <tr
                      key={item.name}
                      onClick={() => setSelectedItemName(item.name)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/50'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="px-2.5 py-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </td>
                      {series.map((s) => (
                        <td key={s.key} className="px-2.5 py-1.5 text-right tabular-nums">
                          {valueFormatter(item[s.key], false)}
                        </td>
                      ))}
                      <td className="px-2.5 py-1.5 text-right tabular-nums">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <span
                              className="block h-full bg-indigo-500"
                              style={{ width: `${Math.min(100, item._sharePct)}%` }}
                            />
                          </span>
                          <span className="font-semibold">{item._sharePct}%</span>
                        </div>
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right font-bold tabular-nums ${
                          item._vsAvgPct >= 0
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {item._vsAvgPct >= 0 ? `+${item._vsAvgPct}%` : `${item._vsAvgPct}%`}
                      </td>
                      <td className="px-2 py-1.5 text-slate-400">
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
