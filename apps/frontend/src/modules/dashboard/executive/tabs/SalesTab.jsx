import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { CHART_COLORS, exportCsv, formatDateIst, formatGrowth, formatInr, formatInrShort, formatMetricValue } from '../formatters';

export default function SalesTab({ data, loading, onOpenDrilldown }) {
  const m = data?.metrics || {};
  const nf = data?.notFilteredBy || [];
  const hasInvoices = (data?.top10Customers || []).length > 0;
  const custRows = hasInvoices ? data.top10Customers : (data?.top10CustomersFromSo || []);
  const prodRows = hasInvoices ? data.top10Products : (data?.top10ProductsFromSo || []);
  const stateRows = hasInvoices ? data.salesByState : (data?.ordersByState || []);

  const pendingCols = [
    { key: 'ref', label: 'Order No' },
    { key: 'customer', label: 'Customer' },
    { key: 'status', label: 'Status' },
    { key: 'state', label: 'State' },
    { key: 'deliveryDate', label: 'Promised Date', format: formatDateIst },
    { key: 'orderedQty', label: 'Ordered' },
    { key: 'deliveredQty', label: 'Delivered' },
    { key: 'pendingQty', label: 'Pending' },
    { key: 'grandTotal', label: 'Value', format: (v) => formatInr(v) },
    { key: 'isOverdue', label: 'Overdue', format: (v) => (v ? 'YES' : 'No') },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'Net Sales (Excl Tax)', text: formatMetricValue(m.netSales, { currency: true }), sub: `Growth: ${formatGrowth(m.netSales?.changePct)}` },
          { label: 'Sales Orders', text: m.salesOrdersReceived?.count ?? '—', sub: formatInrShort(m.salesOrdersReceived?.value) },
          { label: 'Pending SOs', text: m.pendingOrdersCount?.value ?? '—', sub: 'Excl. Quotations' },
          { label: 'Overdue SOs', text: m.overdueOrdersCount?.value ?? '—', sub: 'Past delivery date' },
          { label: 'Sales Returns %', text: formatMetricValue(m.returnsPct, { suffix: '%' }), sub: m.returnsPct?.note || 'Returns ÷ Invoices' },
          { label: 'Target Achievement', text: 'Not tracked', sub: 'No target table' },
        ].map((card) => (
          <div key={card.label} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5 sm:p-3 min-w-0">
            <div className="text-[10px] font-bold uppercase text-slate-400 truncate">{card.label}</div>
            {loading ? (
              <div className="space-y-1.5 mt-1.5 animate-pulse">
                <div className="h-5 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-2.5 w-24 bg-slate-100 dark:bg-slate-800/70 rounded" />
              </div>
            ) : (
              <>
                <div className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 mt-1 truncate" title={String(card.text)}>{card.text}</div>
                <div className="text-[10px] text-slate-500 truncate" title={String(card.sub)}>{card.sub}</div>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard
          className="md:col-span-2 lg:col-span-2"
          title="Net Sales & Sales Order Trend"
          units="Currency (Rs, Net Sales excl. tax vs Sales Orders incl. tax)"
          loading={loading}
          empty={(data?.trend || []).length === 0}
          notFilteredBy={nf}
          onExportCsv={() => exportCsv('sales-trend', [
            { key: 'period', label: 'Period' },
            { key: 'netSales', label: 'Net Sales (Invoices)' },
            { key: 'orderValue', label: 'Sales Order Value' },
            { key: 'orderCount', label: 'Order Count' },
          ], data?.trend || [])}
        >
          <div className="h-[220px] sm:h-[250px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart data={data?.trend || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={60} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="orderValue" name="Sales Orders" fill="#93c5fd" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line type="monotone" dataKey="netSales" name="Net Sales (Invoices)" stroke="#0A6ED1" strokeWidth={2.5} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Sales Order Status"
          units={`Active SOs (${data?.quotationsExcluded || 0} Quotations excluded)`}
          loading={loading}
          empty={(data?.orderStatusDonut || []).length === 0}
          notFilteredBy={nf}
        >
          <div className="h-[220px] sm:h-[250px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.orderStatusDonut || []} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={2} isAnimationActive={false}>
                  {(data?.orderStatusDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard
          title={hasInvoices ? 'Top 10 Customers (Invoices)' : 'Top 10 Customers (Sales Orders Pipeline)'}
          units={hasInvoices ? 'Rs excl. tax' : 'No invoices posted — showing SOs incl. tax'}
          status={hasInvoices ? 'available' : 'partial'}
          loading={loading}
          empty={custRows.length === 0}
          onExportCsv={() => exportCsv('sales-top-customers', [{ key: 'name', label: 'Customer' }, { key: 'count', label: 'Count' }, { key: 'value', label: 'Value' }], custRows)}
        >
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={custRows} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={95} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" fill="#0A6ED1" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title={hasInvoices ? 'Top 10 Products (Invoices)' : 'Top 10 Products (Sales Orders Pipeline)'}
          units={hasInvoices ? 'Rs excl. tax' : 'No invoices posted — showing SO items'}
          status={hasInvoices ? 'available' : 'partial'}
          loading={loading}
          empty={prodRows.length === 0}
          onExportCsv={() => exportCsv('sales-top-products', [{ key: 'name', label: 'Product' }, { key: 'count', label: 'Lines' }, { key: 'value', label: 'Value' }], prodRows)}
        >
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={prodRows} layout="vertical" margin={{ left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={95} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" fill="#10b981" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title={hasInvoices ? 'Sales by State (Invoices)' : 'Sales Orders by State'}
          units="GST place_of_supply / buyer_state_code"
          status={hasInvoices ? 'available' : 'partial'}
          loading={loading}
          empty={stateRows.length === 0}
          onExportCsv={() => exportCsv('sales-by-state', [{ key: 'name', label: 'State' }, { key: 'value', label: 'Value' }], stateRows)}
        >
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={stateRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                <YAxis tick={{ fontSize: 9 }} width={55} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" fill="#6366f1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Pending & Overdue Sales Orders"
        units="Excludes Quotations"
        note={m.pendingOrdersCount?.note}
        loading={loading}
        empty={(data?.pendingOrders || []).length === 0}
        onExportCsv={() => exportCsv('pending-sales-orders', pendingCols, data?.pendingOrders || [])}
        onDrillDown={() => onOpenDrilldown?.({ title: 'Pending & Overdue Sales Orders', columns: pendingCols, rows: data?.pendingOrders || [], pagination: data?.pendingOrdersPagination })}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                {pendingCols.map((c) => <th key={c.key} className="px-2 py-2 font-bold whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(data?.pendingOrders || []).map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  {pendingCols.map((c) => (
                    <td key={c.key} className={`px-2 py-2 whitespace-nowrap ${c.key === 'isOverdue' && r.isOverdue ? 'text-rose-600 font-bold' : 'text-slate-700 dark:text-slate-200'}`}>
                      {c.format ? c.format(r[c.key], r) : (r[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Salesperson Ranking (Invoices)"
        units="Rs excl. tax"
        loading={loading}
        empty={(data?.salespersonRanking || []).length === 0}
        emptyText="No data yet (no Tax Invoices posted)"
      />
    </div>
  );
}
