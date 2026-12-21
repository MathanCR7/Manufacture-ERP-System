import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { CHART_COLORS, exportCsv, formatDateIst, formatInr, formatInrShort, formatMetricValue } from '../formatters';

export default function ExpensesTab({ data, loading, onOpenDrilldown }) {
  const m = data?.metrics || {};
  const expCols = [
    { key: 'expenseNumber', label: 'No' },
    { key: 'date', label: 'Date', format: formatDateIst },
    { key: 'category', label: 'Category' },
    { key: 'title', label: 'Title' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'paymentStatus', label: 'Status' },
    { key: 'gstAmount', label: 'GST', format: (v) => formatInr(v) },
    { key: 'totalAmount', label: 'Total', format: (v) => formatInr(v) },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'Total Expense (Incl GST)', text: formatMetricValue(m.totalExpense, { currency: true }), sub: `${m.totalExpense?.count || 0} entries` },
          { label: 'Excl. GST', text: formatMetricValue(m.totalExpenseExclTax, { currency: true }), sub: 'Taxable amount' },
          { label: 'GST Amount', text: formatMetricValue(m.totalGst, { currency: true }), sub: 'CGST + SGST + IGST' },
          { label: 'Paid', text: formatMetricValue(m.paidAmount, { currency: true }), sub: `${m.paidAmount?.count || 0} entries` },
          { label: 'Unpaid', text: formatMetricValue(m.unpaidAmount, { currency: true }), sub: `${m.unpaidAmount?.count || 0} entries` },
          { label: 'Pending Approvals', text: 'Not tracked', sub: 'No approval column' },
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard title="Expense Trend" units="Rs (by Expense.date)" loading={loading} empty={(data?.trend || []).length === 0}
          onExportCsv={() => exportCsv('expenses-trend', [{ key: 'period', label: 'Period' }, { key: 'total', label: 'Total' }, { key: 'gst', label: 'GST' }], data?.trend || [])}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={data?.trend || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={55} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Line type="monotone" dataKey="total" name="Total (Incl GST)" stroke="#f97316" strokeWidth={2.5} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Category Split" units="Rs incl. GST" loading={loading} empty={(data?.categorySplitDonut || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.categorySplitDonut || []} dataKey="value" nameKey="name" innerRadius={45} outerRadius={78} isAnimationActive={false}>
                  {(data?.categorySplitDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 9 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Top Categories" units="Rs incl. GST" loading={loading} empty={(data?.topCategories || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.topCategories || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 8.5 }} width={115} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" fill="#f97316" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard
        title="Department CapEx Budget vs Utilized (Asset POs Only)"
        units="Separate from Operating Expenses above"
        note={data?.capexNote}
        loading={loading}
        empty={(data?.departmentCapexBudgets || []).length === 0}
        onExportCsv={() => exportCsv('department-capex-budgets', [
          { key: 'department', label: 'Department' },
          { key: 'fiscalYear', label: 'FY' },
          { key: 'allocated', label: 'Allocated' },
          { key: 'utilized', label: 'Utilized' },
          { key: 'remaining', label: 'Remaining' },
        ], data?.departmentCapexBudgets || [])}
      >
        <div className="h-[220px] sm:h-[240px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={data?.departmentCapexBudgets || []}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
              <XAxis dataKey="department" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={60} />
              <Tooltip formatter={(v) => formatInr(v)} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="allocated" name="Allocated CapEx" fill="#cbd5e1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="utilized" name="Utilized (Asset POs)" fill="#0A6ED1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <ChartCard
        title="Expense Ledger"
        units="Filtered by Expense.date"
        loading={loading}
        empty={(data?.expenseList || []).length === 0}
        onExportCsv={() => exportCsv('expenses-list', expCols, data?.expenseList || [])}
        onDrillDown={() => onOpenDrilldown?.({ title: 'Expense Ledger', columns: expCols, rows: data?.expenseList || [], pagination: data?.expenseListPagination })}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                {expCols.map((c) => <th key={c.key} className="px-2 py-1.5 font-bold whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(data?.expenseList || []).slice(0, 15).map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  {expCols.map((c) => <td key={c.key} className="px-2 py-1.5 whitespace-nowrap">{c.format ? c.format(r[c.key], r) : (r[c.key] ?? '—')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
