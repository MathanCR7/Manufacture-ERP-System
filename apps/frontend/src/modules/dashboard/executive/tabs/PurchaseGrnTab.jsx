import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import ChartCard from '../ChartCard';
import { CHART_COLORS, exportCsv, formatDateIst, formatInr, formatInrShort, formatMetricValue, formatNumber } from '../formatters';

export default function PurchaseGrnTab({ data, loading, onOpenDrilldown }) {
  const m = data?.metrics || {};
  const nf = data?.notFilteredBy || [];

  const poCols = [
    { key: 'ref', label: 'PO Ref' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'status', label: 'Status' },
    { key: 'orderedQty', label: 'Ordered Qty' },
    { key: 'actualGrnReceivedQty', label: 'GRN Recd Qty' },
    { key: 'staleTotalReceivedQtyCol', label: 'Stale Col' },
    { key: 'uom', label: 'UOM' },
    { key: 'expectedDelivery', label: 'Expected', format: formatDateIst },
    { key: 'grandTotal', label: 'Value', format: (v) => formatInr(v) },
    { key: 'grnCount', label: 'GRNs' },
  ];

  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        {[
          { label: 'Approved POs', text: formatMetricValue(m.approvedPoValue, { currency: true }), sub: `${m.approvedPoValue?.count || 0} POs` },
          { label: 'Pending Approval', text: m.pendingApprovals?.value ?? '—', sub: formatInrShort(m.pendingApprovals?.valueAmount) },
          { label: 'Open / Overdue POs', text: `${m.openPos?.value ?? 0} / ${m.overduePos?.value ?? 0}`, sub: 'From GRN sum' },
          { label: 'GRNs Received', text: m.grnCount?.value ?? 0, sub: m.grnCount?.duplicatePoJoinDiff > 0 ? `Dedup diff: ${formatInr(m.grnCount.duplicatePoJoinDiff, { decimals: 0 })}` : 'Deduplicated' },
          { label: 'Supplier On-Time %', text: formatMetricValue(m.supplierOnTimePct, { suffix: '%' }), sub: `${m.supplierOnTimePct?.onTime ?? 0}/${m.supplierOnTimePct?.total ?? 0} receipts` },
          { label: 'Pending Bills / Rej %', text: `${m.pendingPurchaseBills?.value ?? 0} / ${m.rejectionPct?.value ?? 0}%`, sub: 'Missing inv / rejected' },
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

      {m.openPos?.note && (
        <div className="text-[11px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 rounded-lg px-3 py-2">
          {m.openPos.note}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        <ChartCard
          className="md:col-span-2 lg:col-span-2"
          title="Approved PO Value Trend"
          units="Currency (Rs, by supplier_invoice_date fallback createdAt)"
          loading={loading}
          empty={(data?.poTrend || []).length === 0}
          notFilteredBy={nf}
          onExportCsv={() => exportCsv('purchase-po-trend', [{ key: 'period', label: 'Period' }, { key: 'value', label: 'Value' }, { key: 'count', label: 'Count' }], data?.poTrend || [])}
        >
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.poTrend || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} width={60} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" name="PO Value" fill="#8b5cf6" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="GRN QC Status" units="Count of GRNReceive rows" loading={loading} empty={(data?.qcStatusDonut || []).length === 0}>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie data={data?.qcStatusDonut || []} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} isAnimationActive={false}>
                  {(data?.qcStatusDonut || []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard title="Top 10 Suppliers" units="Rs incl. tax" loading={loading} empty={(data?.top10Suppliers || []).length === 0}
          onExportCsv={() => exportCsv('purchase-top-suppliers', [{ key: 'name', label: 'Supplier' }, { key: 'count', label: 'POs' }, { key: 'value', label: 'Value' }], data?.top10Suppliers || [])}>
          <div className="h-[230px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.top10Suppliers || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={120} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" fill="#0A6ED1" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Top 10 Materials by Purchase Value" units="Rs (quantities never summed across units)" loading={loading} empty={(data?.top10Materials || []).length === 0}
          onExportCsv={() => exportCsv('purchase-top-materials', [{ key: 'name', label: 'Material' }, { key: 'value', label: 'Value' }, { key: 'lineCount', label: 'Lines' }], data?.top10Materials || [])}>
          <div className="h-[230px] sm:h-[260px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.top10Materials || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={120} />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="value" fill="#10b981" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 lg:gap-4">
        <ChartCard title="Price Variance vs Master Rate" units="Rs (PO rate − RawMaterial.ratePerUnit) × qty" note={m.priceVarianceTotal?.note} loading={loading} empty={(data?.priceVarianceChart || []).length === 0}
          onExportCsv={() => exportCsv('purchase-price-variance', [{ key: 'poRef', label: 'PO' }, { key: 'material', label: 'Material' }, { key: 'qty', label: 'Qty' }, { key: 'uom', label: 'UOM' }, { key: 'poRate', label: 'PO Rate' }, { key: 'masterRate', label: 'Master Rate' }, { key: 'variance', label: 'Variance (Rs)' }], data?.priceVarianceChart || [])}>
          <div className="h-[220px] sm:h-[250px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.priceVarianceChart || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" tick={{ fontSize: 9 }} tickFormatter={(v) => formatInrShort(v).replace('Rs ', '')} />
                <YAxis type="category" dataKey="material" tick={{ fontSize: 9 }} width={115} />
                <ReferenceLine x={0} stroke="#64748b" />
                <Tooltip formatter={(v) => formatInr(v)} />
                <Bar dataKey="variance" name="Variance (Rs)" isAnimationActive={false}>
                  {(data?.priceVarianceChart || []).map((entry, idx) => (
                    <Cell key={idx} fill={entry.variance > 0 ? '#ef4444' : '#10b981'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Supplier On-Time Delivery %" units="receivedDate <= expectedDelivery" loading={loading} empty={(data?.supplierOnTime || []).length === 0}>
          <div className="h-[220px] sm:h-[250px]">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data?.supplierOnTime || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 9 }} unit="%" />
                <YAxis type="category" dataKey="supplier" tick={{ fontSize: 9 }} width={120} />
                <Tooltip formatter={(v) => `${v}%`} />
                <Bar dataKey="onTimePct" name="On-Time %" fill="#f59e0b" radius={[0, 4, 4, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Ordered vs Received by Unit (UOM Separated)" units="Never sums across kg/g/L/ml/nos" loading={loading} empty={(data?.orderedVsReceivedByUom || []).length === 0}>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="px-2 py-1.5 font-bold">UOM</th>
                <th className="px-2 py-1.5 font-bold text-right">Ordered</th>
                <th className="px-2 py-1.5 font-bold text-right">GRN Received</th>
                <th className="px-2 py-1.5 font-bold text-right">Pending</th>
              </tr>
            </thead>
            <tbody>
              {(data?.orderedVsReceivedByUom || []).map((r) => (
                <tr key={r.uom} className="border-b border-slate-100 dark:border-slate-800/60">
                  <td className="px-2 py-1.5 font-bold">{r.uom}</td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(r.ordered)}</td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(r.received)}</td>
                  <td className="px-2 py-1.5 text-right">{formatNumber(r.pending)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>

      <ChartCard
        title="Purchase Order Ledger"
        units="Actual GRN receipt vs stale total_received_qty"
        loading={loading}
        empty={(data?.poList || []).length === 0}
        onExportCsv={() => exportCsv('purchase-orders', poCols, data?.poList || [])}
        onDrillDown={() => onOpenDrilldown?.({ title: 'Purchase Order Ledger', columns: poCols, rows: data?.poList || [], pagination: data?.poListPagination })}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                {poCols.map((c) => <th key={c.key} className="px-2 py-1.5 font-bold whitespace-nowrap">{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(data?.poList || []).slice(0, 15).map((r) => (
                <tr key={r.id} className="border-b border-slate-100 dark:border-slate-800/60">
                  {poCols.map((c) => (
                    <td key={c.key} className={`px-2 py-1.5 whitespace-nowrap ${c.key === 'staleTotalReceivedQtyCol' && r.isStaleColumn ? 'text-amber-600 font-bold' : ''}`}>
                      {c.format ? c.format(r[c.key], r) : (r[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
