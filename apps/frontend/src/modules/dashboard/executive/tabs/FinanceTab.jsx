import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { exportCsv, formatDateIst, formatInr, formatInrShort, formatMetricValue } from '../formatters';

export default function FinanceTab({ data, loading }) {
  const m = data?.metrics || {};
  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'Gross Profit', text: formatMetricValue(m.grossProfit, { currency: true }), sub: `Margin: ${formatMetricValue(m.grossMarginPct, { suffix: '%' })}` },
          { label: 'Operating Approx.', text: formatMetricValue(m.operatingApproximation, { currency: true }), sub: 'Gross profit − expenses (NOT net profit)' },
          { label: 'Net Profit (After Tax)', text: 'Not tracked', sub: 'No interest/tax tables' },
          { label: 'Cash & Bank Balance', text: formatMetricValue(m.cashAndBankBalance, { currency: true }), sub: 'Static (= opening balance)' },
          { label: 'AR (Invoices Only)', text: formatMetricValue(m.receivablesInvoicesOnly, { currency: true }), sub: `View drift: ${formatInrShort(data?.liveViewDriftAmount || 0)}` },
          { label: 'DSO (Days)', text: formatMetricValue(m.dsoDays, { suffix: ' d' }), sub: m.dsoDays?.note || 'AR ÷ credit sales × days' },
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

      {/* Payables credit separation notice */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">AP Gross Payables</div>
          {loading ? <div className="h-6 w-28 mt-1 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" /> : <div className="text-lg font-black text-rose-600">{formatInr(m.payablesGross?.value)}</div>}
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">Overpaid / Credit Rows ({loading ? '—' : (m.payablesCredits?.count || 0)})</div>
          {loading ? <div className="h-6 w-28 mt-1 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" /> : <div className="text-lg font-black text-emerald-600">{formatInr(m.payablesCredits?.value)}</div>}
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">AP Net Balance</div>
          {loading ? <div className="h-6 w-28 mt-1 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" /> : <div className="text-lg font-black text-slate-900 dark:text-slate-100">{formatInr(m.payablesNet?.value)}</div>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard title="AR (Invoices Only) & AP Ageing" units="Rs (As of today)" loading={loading} empty={(data?.ageingStacked || []).length === 0}
          onExportCsv={() => exportCsv('finance-ageing', [{ key: 'bucket', label: 'Bucket' }, { key: 'receivablesInvoicesOnly', label: 'AR (Invoices Only)' }, { key: 'payablesGross', label: 'AP Gross' }], data?.ageingStacked || [])}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.ageingStacked || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="bucket" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={60} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="receivablesInvoicesOnly" name="AR (Invoices)" fill="#0A6ED1" stackId="a" isAnimationActive={false} />
                <Bar dataKey="payablesGross" name="AP (Gross)" fill="#ef4444" stackId="b" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Collections vs Payments" units="Rs (payments.pay_date)" loading={loading} empty={(data?.collectionsVsPayments || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.collectionsVsPayments || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={60} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="collections" name="Collections (IN)" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="paymentsOut" name="Payments (OUT)" fill="#f97316" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard title="GST Input (ITC) vs Output Liability" units="Rs (v_gst_register)" loading={loading} empty={(data?.gstRegister || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.gstRegister || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={60} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="inputItc" name="Input ITC" fill="#6366f1" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="outputGst" name="Output GST" fill="#f59e0b" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Cash by Account & Imported Statements" units="bank_accounts vs bank_statement_accounts" status="partial" loading={loading} empty={(data?.cashByAccount || []).length === 0}>
          <div className="space-y-3 text-xs">
            <div>
              <div className="font-bold text-slate-500 uppercase text-[10px] mb-1">ERP bank_accounts (static = opening balance)</div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <tbody>
                    {(data?.cashByAccount || []).map((b) => (
                      <tr key={b.name} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1 pr-2 font-semibold whitespace-nowrap">{b.name}</td>
                        <td className="py-1 pr-2 text-slate-400 whitespace-nowrap">{b.type}</td>
                        <td className="py-1 text-right font-bold whitespace-nowrap">{formatInr(b.currentBalance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <div className="font-bold text-slate-500 uppercase text-[10px] mb-1">Latest imported bank_txn closing balances (separate)</div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <tbody>
                    {(data?.importedStatementBalances || []).map((s) => (
                      <tr key={s.accountName} className="border-b border-slate-100 dark:border-slate-800/60">
                        <td className="py-1 pr-2 font-semibold whitespace-nowrap">{s.accountName}</td>
                        <td className="py-1 pr-2 text-slate-400 whitespace-nowrap">{formatDateIst(s.txnDate)}</td>
                        <td className="py-1 text-right font-bold whitespace-nowrap">{s.balance !== null ? formatInr(s.balance) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Payments Out Reconciliation by Document Type" units="payments JOIN payment_allocations (is_reversed = false)" loading={loading} empty={(data?.paymentReconciliation || []).length === 0}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-2 py-1.5 font-bold">Doc Type</th>
                <th className="px-2 py-1.5 font-bold">Direction</th>
                <th className="px-2 py-1.5 font-bold text-right">Payments</th>
                <th className="px-2 py-1.5 font-bold text-right">Allocated Amount</th>
              </tr>
            </thead>
            <tbody>
              {(data?.paymentReconciliation || []).map((r) => (
                <tr key={`${r.docType}-${r.direction}`} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="px-2 py-1.5 font-bold">{r.docType}</td>
                  <td className="px-2 py-1.5">{r.direction}</td>
                  <td className="px-2 py-1.5 text-right">{r.paymentCount}</td>
                  <td className="px-2 py-1.5 text-right font-bold">{formatInr(r.allocatedAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard title="Overdue Payables" units="Positive balances past due_date" loading={loading} empty={(data?.overduePayables || []).length === 0}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-2 py-1.5 font-bold">Type</th>
                <th className="px-2 py-1.5 font-bold">Doc No</th>
                <th className="px-2 py-1.5 font-bold">Party</th>
                <th className="px-2 py-1.5 font-bold">Due Date</th>
                <th className="px-2 py-1.5 font-bold text-right">Days Over</th>
                <th className="px-2 py-1.5 font-bold text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {(data?.overduePayables || []).map((r, idx) => (
                <tr key={`${r.docNo}-${idx}`} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="px-2 py-1.5">{r.docType}</td>
                  <td className="px-2 py-1.5 font-semibold">{r.docNo}</td>
                  <td className="px-2 py-1.5">{r.party}</td>
                  <td className="px-2 py-1.5">{formatDateIst(r.dueDate)}</td>
                  <td className="px-2 py-1.5 text-right text-rose-600 font-bold">{r.daysOverdue}</td>
                  <td className="px-2 py-1.5 text-right font-bold">{formatInr(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
