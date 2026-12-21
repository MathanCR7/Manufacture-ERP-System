import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { exportCsv, formatInr, formatInrShort, formatNumber } from '../formatters';

export default function OverviewTab({ summary, loading, onSelectTab }) {
  const ov = summary?.overview || {};
  const nf = summary?.notFilteredBy || {};

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard
          title="Sales vs Purchase vs Expense Trend"
          units="Currency (Rs, IST business date)"
          loading={loading}
          empty={(ov.salesVsPurchaseVsExpense || []).length === 0}
          notFilteredBy={nf.sales}
          onExportCsv={() => exportCsv('overview-sales-purchase-expense', [
            { key: 'period', label: 'Period' },
            { key: 'sales', label: 'Net Sales (Excl Tax)' },
            { key: 'salesOrders', label: 'Sales Orders (Incl Tax)' },
            { key: 'purchase', label: 'Approved POs' },
            { key: 'expense', label: 'Expenses' },
          ], ov.salesVsPurchaseVsExpense || [])}
        >
          <div className="h-[220px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <LineChart data={ov.salesVsPurchaseVsExpense || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={78} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="sales" name="Net Sales (Invoices)" stroke="#0A6ED1" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="salesOrders" name="Sales Orders" stroke="#6366f1" strokeWidth={2} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="purchase" name="Approved POs" stroke="#8b5cf6" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="expense" name="Expenses" stroke="#f97316" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Cash In vs Cash Out"
          units="Currency (Rs, payments.pay_date)"
          loading={loading}
          empty={(ov.cashInVsOut || []).length === 0}
          notFilteredBy={nf.finance}
          onDrillDown={() => onSelectTab?.('finance')}
          onExportCsv={() => exportCsv('overview-cash-in-out', [
            { key: 'period', label: 'Period' },
            { key: 'cashIn', label: 'Collections (IN)' },
            { key: 'cashOut', label: 'Payments (OUT)' },
          ], ov.cashInVsOut || [])}
        >
          <div className="h-[220px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={ov.cashInVsOut || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={78} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="cashIn" name="Cash In" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="cashOut" name="Cash Out" fill="#ef4444" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard
          title="Production Planned vs Actual"
          units="Units (day outputs theoretical vs actual)"
          loading={loading}
          empty={(ov.productionPlannedVsActual || []).length === 0}
          notFilteredBy={nf.production}
          onDrillDown={() => onSelectTab?.('production')}
          onExportCsv={() => exportCsv('overview-production-planned-actual', [
            { key: 'period', label: 'Period' },
            { key: 'planned', label: 'Planned' },
            { key: 'actual', label: 'Actual' },
          ], ov.productionPlannedVsActual || [])}
        >
          <div className="h-[210px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={ov.productionPlannedVsActual || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} width={50} />
                <Tooltip formatter={(v) => formatNumber(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="planned" name="Planned" fill="#94a3b8" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="actual" name="Actual" fill="#0A6ED1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard
          title="Top 5 Customers"
          units={`Basis: ${ov.top5CustomersBasis || 'Tax Invoices'}`}
          loading={loading}
          empty={(ov.top5Customers || []).length === 0}
          onDrillDown={() => onSelectTab?.('sales')}
          onExportCsv={() => exportCsv('overview-top5-customers', [
            { key: 'name', label: 'Customer' },
            { key: 'count', label: 'Orders' },
            { key: 'value', label: 'Value (Rs)' },
          ], ov.top5Customers || [])}
        >
          <div className="space-y-2">
            {(ov.top5Customers || []).map((c, i) => (
              <div key={c.name} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-blue-50 text-[#0A6ED1] text-[10px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                  <span className="truncate font-semibold text-slate-800 dark:text-slate-200">{c.name}</span>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <div className="font-bold text-slate-900 dark:text-slate-100">{formatInr(c.value, { decimals: 0 })}</div>
                  <div className="text-[10px] text-slate-400">{c.count} doc(s)</div>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>

        <ChartCard
          title="Top 5 Suppliers"
          units="Approved RM POs (Rs incl. tax)"
          loading={loading}
          empty={(ov.top5Suppliers || []).length === 0}
          onDrillDown={() => onSelectTab?.('purchase')}
          onExportCsv={() => exportCsv('overview-top5-suppliers', [
            { key: 'name', label: 'Supplier' },
            { key: 'count', label: 'POs' },
            { key: 'value', label: 'Value (Rs)' },
          ], ov.top5Suppliers || [])}
        >
          <div className="space-y-2">
            {(ov.top5Suppliers || []).map((s, i) => (
              <div key={s.name} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-violet-50 text-violet-700 text-[10px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                  <span className="truncate font-semibold text-slate-800 dark:text-slate-200">{s.name}</span>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <div className="font-bold text-slate-900 dark:text-slate-100">{formatInr(s.value, { decimals: 0 })}</div>
                  <div className="text-[10px] text-slate-400">{s.count} PO(s)</div>
                </div>
              </div>
            ))}
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
