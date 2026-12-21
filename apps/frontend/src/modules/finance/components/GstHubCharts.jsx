import { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { BarChart3, PieChart as PieChartIcon } from 'lucide-react';

const SLAB_COLORS = ['#1B365D', '#059669', '#F5B400', '#2563EB', '#7C3AED', '#DC2626', '#0891B2', '#EA580C'];

const fmtInr = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const fmtAxis = (val) => {
  const n = Number(val || 0);
  if (Math.abs(n) >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(0)}K`;
  return `₹${n}`;
};

const round2 = (v) => Number((Math.round(Number(v || 0) * 100) / 100).toFixed(2));

const getRowSlabs = (r) => {
  if (Array.isArray(r.gstSlabs) && r.gstSlabs.length > 0) return r.gstSlabs;
  return [
    {
      rate: Number(r.gstRate ?? 0),
      taxableValue: Number(r.taxableValue || 0),
      cgst: Number(r.cgst || 0),
      sgst: Number(r.sgst || 0),
      igst: Number(r.igst || 0),
      cess: Number(r.cess || 0),
      totalTax: Number(r.cgst || 0) + Number(r.sgst || 0) + Number(r.igst || 0) + Number(r.cess || 0),
    },
  ];
};

const CustomBarTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 p-2.5 text-xs shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <div className="mb-1.5 font-bold text-slate-800 dark:text-slate-100">{label}</div>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
            {entry.name}
          </span>
          <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
            {fmtInr(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
};

const CustomPieTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white/95 p-2.5 text-xs shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
      <div className="font-bold text-slate-800 dark:text-slate-100">{item.name}</div>
      <div className="mt-1 font-mono font-bold text-slate-900 dark:text-white">{fmtInr(item.value)}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">
        Taxable {fmtInr(item.taxable)} · Tax {fmtInr(item.tax)}
      </div>
      <div className="text-[10.5px] text-slate-400 dark:text-slate-500">
        {item.count} doc{item.count === 1 ? '' : 's'} include this slab
      </div>
    </div>
  );
};

export default function GstHubCharts({ rows, moduleKey, accentHex, onSelectMonth, onSelectRate }) {
  const monthlyData = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => {
      const k = r.monthKey || 'UNKNOWN';
      if (!map.has(k)) {
        map.set(k, { key: k, name: r.monthLabel || 'Unknown', taxable: 0, tax: 0, total: 0 });
      }
      const g = map.get(k);
      g.taxable = round2(g.taxable + Number(r.taxableValue || 0));
      g.tax = round2(g.tax + Number(r.igst || 0) + Number(r.cgst || 0) + Number(r.sgst || 0));
      g.total = round2(g.total + Number(r.invoiceValue || 0));
    });
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key)).slice(-12);
  }, [rows]);

  const rateData = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => {
      const docKey = `${r.sourceType || 'DOC'}-${r.id}`;
      getRowSlabs(r).forEach((slab) => {
        const rate = Number(slab.rate ?? 0);
        const k = String(rate);
        if (!map.has(k)) {
          map.set(k, {
            rateKey: k,
            name: `GST ${rate}%`,
            taxable: 0,
            tax: 0,
            value: 0,
            docs: new Set(),
          });
        }
        const g = map.get(k);
        const sTaxable = Number(slab.taxableValue || 0);
        const sTax = Number(slab.igst || 0) + Number(slab.cgst || 0) + Number(slab.sgst || 0) + Number(slab.cess || 0);
        g.taxable = round2(g.taxable + sTaxable);
        g.tax = round2(g.tax + sTax);
        g.value = round2(g.value + Math.max(0, sTaxable + sTax));
        g.docs.add(docKey);
      });
    });
    return Array.from(map.values())
      .map((entry) => ({
        rateKey: entry.rateKey,
        name: entry.name,
        taxable: entry.taxable,
        tax: entry.tax,
        value: entry.value,
        count: entry.docs.size,
      }))
      .sort((a, b) => Number(a.rateKey) - Number(b.rateKey));
  }, [rows]);

  if (!rows.length) return null;

  const pieTotal = rateData.reduce((s, d) => s + d.value, 0) || 1;

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      {/* Monthly Taxable vs Tax Bar Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-7 min-w-0">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-[#1B365D] dark:bg-slate-800 dark:text-slate-200">
              <BarChart3 className="h-3.5 w-3.5" />
            </span>
            <h3 className="truncate text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Monthly Taxable vs GST (by Invoice Date)
            </h3>
          </div>
          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
            Click bar to filter month
          </span>
        </div>

        <div className="h-[210px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart
              key={`bar-${moduleKey}`}
              data={monthlyData}
              margin={{ top: 6, right: 8, left: 0, bottom: 2 }}
              onClick={(state) => {
                const payload = state?.activePayload?.[0]?.payload;
                if (payload?.key && onSelectMonth) onSelectMonth(payload.key);
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} opacity={0.6} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 10, fill: '#64748b' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={fmtAxis}
                tick={{ fontSize: 10, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip content={<CustomBarTooltip />} cursor={{ fill: 'rgba(27,54,93,0.06)' }} />
              <Bar
                dataKey="taxable"
                name="Taxable Value"
                fill={accentHex}
                radius={[4, 4, 0, 0]}
                maxBarSize={34}
                className="cursor-pointer"
              />
              <Bar
                dataKey="tax"
                name="Total GST"
                fill="#F5B400"
                radius={[4, 4, 0, 0]}
                maxBarSize={34}
                className="cursor-pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* GST Slab Donut Breakdown (exact per-slab split for multi-rate invoices) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-5 min-w-0">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
              <PieChartIcon className="h-3.5 w-3.5" />
            </span>
            <h3 className="truncate text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              GST Slab Mix
            </h3>
          </div>
          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
            Click slab to filter
          </span>
        </div>

        <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
          <div className="h-[195px] w-full min-w-0 sm:col-span-6">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart key={`pie-${moduleKey}`}>
                <Pie
                  data={rateData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius="52%"
                  outerRadius="82%"
                  paddingAngle={2}
                  onClick={(entry) => {
                    if (entry?.rateKey && onSelectRate) onSelectRate(entry.rateKey);
                  }}
                >
                  {rateData.map((d, idx) => (
                    <Cell
                      key={d.rateKey}
                      fill={SLAB_COLORS[idx % SLAB_COLORS.length]}
                      className="cursor-pointer outline-none"
                    />
                  ))}
                </Pie>
                <Tooltip content={<CustomPieTooltip />} />
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="max-h-[195px] space-y-1.5 overflow-y-auto pr-1 scrollbar-thin sm:col-span-6">
            {rateData.map((d, idx) => {
              const pct = ((d.value / pieTotal) * 100).toFixed(1);
              return (
                <button
                  key={d.rateKey}
                  type="button"
                  onClick={() => onSelectRate && onSelectRate(d.rateKey)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-transparent px-2 py-1 text-left transition-colors hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                      style={{ backgroundColor: SLAB_COLORS[idx % SLAB_COLORS.length] }}
                    />
                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-[11px] font-bold text-slate-700 dark:text-slate-200">
                        {d.name}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {d.count} doc{d.count === 1 ? '' : 's'} · {pct}%
                      </div>
                    </div>
                  </div>
                  <span className="flex-shrink-0 font-mono text-[10.5px] font-bold tabular-nums text-slate-800 dark:text-slate-100">
                    {fmtAxis(d.value)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
