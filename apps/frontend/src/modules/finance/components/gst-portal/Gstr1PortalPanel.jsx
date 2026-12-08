import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileJson, AlertTriangle, ExternalLink, FileSpreadsheet } from 'lucide-react';
import { formatINRBank, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';

/**
 * Official GSTN Form GSTR-1 Portal View (Outward Supplies Return).
 * Sections: 4A/4B B2B, 5A B2CL, 7 B2CS, 6A Exports, 8 Nil/Exempt, 9B CDNR/CDNUR, 12 HSN Summary, 13 Docs Issued.
 */
export default function Gstr1PortalPanel({
  gstr1,
  company,
  periodMeta,
  onDownloadJson,
}) {
  const navigate = useNavigate();
  const [activeTile, setActiveTile] = useState('B2B');

  const sec = gstr1?.sections || {};
  const sum = gstr1?.summary || {};
  const hsnRows = gstr1?.hsnSummary || [];
  const docRows = gstr1?.docSeries || [];
  const openOrders = gstr1?.openSalesOrders || [];

  const tiles = [
    { id: 'B2B', code: '4A, 4B, 6B, 6C', title: 'B2B Invoices (Registered)', s: sec.b2b?.summary || {} },
    { id: 'B2CL', code: '5A', title: 'B2C (Large) Invoices (>₹2.5L Inter)', s: sec.b2cl?.summary || {} },
    { id: 'B2CS', code: '7', title: 'B2C (Others / POS Retail)', s: sec.b2cs?.summary || {} },
    { id: 'EXPORTS', code: '6A', title: 'Exports / Zero-Rated (LUT)', s: sec.exports?.summary || {} },
    { id: 'CDNR', code: '9B', title: 'Credit / Debit Notes (Returns)', s: {
      count: (sec.cdnr?.summary?.count || 0) + (sec.cdnur?.summary?.count || 0),
      taxable: Number(((sec.cdnr?.summary?.taxable || 0) + (sec.cdnur?.summary?.taxable || 0)).toFixed(2)),
      totalTax: Number(((sec.cdnr?.summary?.totalTax || 0) + (sec.cdnur?.summary?.totalTax || 0)).toFixed(2)),
      totalValue: Number(((sec.cdnr?.summary?.totalValue || 0) + (sec.cdnur?.summary?.totalValue || 0)).toFixed(2)),
    } },
    { id: 'NIL', code: '8', title: 'Nil Rated / Exempted / Non-GST', s: sec.nilExempt?.summary || {} },
    { id: 'HSN', code: '12', title: 'HSN-Wise Outward Summary', s: { count: hsnRows.length, totalTax: sum.netTotalTax || 0, taxable: sum.netTaxable || 0 } },
    { id: 'DOCS', code: '13', title: 'Documents Issued Series', s: { count: docRows.reduce((a, d) => a + d.netIssued, 0), totalTax: 0, taxable: 0 } },
  ];

  const activeRows = activeTile === 'B2B'
    ? (sec.b2b?.rows || [])
    : activeTile === 'B2CL'
      ? (sec.b2cl?.rows || [])
      : activeTile === 'B2CS'
        ? (sec.b2cs?.rows || [])
        : activeTile === 'EXPORTS'
          ? (sec.exports?.rows || [])
          : activeTile === 'NIL'
            ? (sec.nilExempt?.rows || [])
            : activeTile === 'CDNR'
              ? [...(sec.cdnr?.rows || []), ...(sec.cdnur?.rows || [])]
              : [];

  return (
    <div className="space-y-3">
      {/* Official Return Header Banner */}
      <div className="bg-[#111A36] dark:bg-slate-900 border border-[#1E293B] text-white rounded-[14px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-indigo-500/30 border border-indigo-400/40 text-[10px] font-black uppercase tracking-wider">
              FORM GSTR-1
            </span>
            <h2 className="text-sm font-black">Details of Outward Supplies of Goods or Services</h2>
          </div>
          <div className="text-[11px] text-slate-300 mt-0.5 font-mono flex flex-wrap gap-x-3 gap-y-0.5">
            <span>Legal Name: <strong className="text-white">{company?.companyName || 'ERP'}</strong></span>
            <span>GSTIN: <strong className="text-emerald-300">{company?.companyGstin || 'Not Configured'}</strong></span>
            <span>Period: <strong className="text-white">{periodMeta?.month === 'ALL' ? 'All Months' : periodMeta?.month} FY {periodMeta?.finYear || 'ALL'}</strong></span>
            {periodMeta?.returnPeriodCode && <span>FP: <strong className="text-amber-300">{periodMeta.returnPeriodCode}</strong></span>}
          </div>
        </div>

        <button
          type="button"
          onClick={onDownloadJson}
          className="h-8 px-3 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <FileJson className="w-3.5 h-3.5" />
          <span>Download GSTR-1 JSON</span>
        </button>
      </div>

      {/* Outward Net Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Tax Invoices / Docs</div>
          <div className="text-base font-black font-mono text-[#14213D] dark:text-slate-100">{sum.totalOutwardCount || 0}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Net Taxable Value</div>
          <div className="text-sm font-black font-mono text-[#14213D] dark:text-slate-100">{formatINRBank(sum.netTaxable)}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Output CGST</div>
          <div className="text-sm font-black font-mono text-[#3646C9] dark:text-indigo-400">{formatINRBank(sum.netCgst)}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Output SGST</div>
          <div className="text-sm font-black font-mono text-[#3646C9] dark:text-indigo-400">{formatINRBank(sum.netSgst)}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Output IGST</div>
          <div className="text-sm font-black font-mono text-[#3646C9] dark:text-indigo-400">{formatINRBank(sum.netIgst)}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">Net Outward Tax</div>
          <div className="text-sm font-black font-mono text-[#087A55] dark:text-emerald-400">{formatINRBank(sum.netTotalTax)}</div>
        </div>
      </div>

      {/* GST Portal Section Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {tiles.map((t) => {
          const isActive = activeTile === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTile(t.id)}
              className={`text-left rounded-xl border p-2.5 transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#3646C9] text-white border-[#3646C9] shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-slate-100 border-[#CBD5E1] dark:border-slate-700 hover:border-[#3646C9]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-black font-mono ${
                  isActive ? 'bg-white/20 text-white' : 'bg-[#EEF2F8] dark:bg-slate-800 text-[#3646C9] dark:text-indigo-300'
                }`}>
                  {t.code}
                </span>
                <span className={`text-[11px] font-black font-mono ${isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                  {t.s.count || 0} record(s)
                </span>
              </div>
              <div className="text-xs font-extrabold mt-1.5 truncate">{t.title}</div>
              <div className={`text-[11px] font-mono mt-1 flex items-center justify-between ${isActive ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                <span>Taxable: {formatINRBank(t.s.taxable || 0)}</span>
                {t.id !== 'DOCS' && <strong className={isActive ? 'text-white' : 'text-[#14213D] dark:text-slate-100'}>Tax: {formatINRBank(t.s.totalTax || 0)}</strong>}
              </div>
            </button>
          );
        })}
      </div>

      {/* Section Detail Table */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex items-center justify-between">
          <span className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100 flex items-center gap-1.5">
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400" />
            <span>{tiles.find((x) => x.id === activeTile)?.code} — {tiles.find((x) => x.id === activeTile)?.title}</span>
          </span>
        </div>

        {activeTile === 'HSN' ? (
          <div className="overflow-x-auto max-h-[52vh]">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead className="sticky top-0 bg-[#EEF2F8] dark:bg-slate-800 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-2 px-3">HSN Code</th>
                  <th className="py-2 px-3">Description</th>
                  <th className="py-2 px-2">UQC</th>
                  <th className="py-2 px-2 text-right">Rate %</th>
                  <th className="py-2 px-2 text-right">Total Qty</th>
                  <th className="py-2 px-2 text-right">Taxable Value</th>
                  <th className="py-2 px-2 text-right">CGST</th>
                  <th className="py-2 px-2 text-right">SGST</th>
                  <th className="py-2 px-2 text-right">IGST</th>
                  <th className="py-2 px-3 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                {hsnRows.length === 0 ? (
                  <tr><td colSpan={10} className="py-8 text-center text-slate-400">No HSN outward supply data for selected period.</td></tr>
                ) : (
                  hsnRows.map((h, i) => (
                    <tr key={`${h.hsnCode}-${h.rate}-${i}`} className="hover:bg-[#F3F6FB] dark:hover:bg-slate-800/40">
                      <td className="py-1.5 px-3 font-mono font-bold">{h.hsnCode}</td>
                      <td className="py-1.5 px-3 font-semibold">{h.description}</td>
                      <td className="py-1.5 px-2 font-mono">{h.uqc}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{h.rate}%</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{h.qty}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(h.taxable)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(h.cgst)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(h.sgst)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(h.igst)}</td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold tabular-nums">{formatINRBank(h.totalValue)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeTile === 'DOCS' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-2 px-3">Nature of Document</th>
                  <th className="py-2 px-3">Sr. No. From</th>
                  <th className="py-2 px-3">Sr. No. To</th>
                  <th className="py-2 px-3 text-right">Total Number</th>
                  <th className="py-2 px-3 text-right">Cancelled</th>
                  <th className="py-2 px-3 text-right">Net Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                {docRows.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-400">No documents issued in this period.</td></tr>
                ) : (
                  docRows.map((d, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-bold">{d.docNature}</td>
                      <td className="py-2 px-3 font-mono">{d.srFrom}</td>
                      <td className="py-2 px-3 font-mono">{d.srTo}</td>
                      <td className="py-2 px-3 text-right font-mono">{d.totalIssued}</td>
                      <td className="py-2 px-3 text-right font-mono">{d.cancelled}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold">{d.netIssued}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[52vh]">
            {activeTile === 'B2CS' && (sec.b2cs?.summaryGroups || []).length > 0 && (
              <div className="p-2.5 bg-[#F8FAFC] dark:bg-slate-950/50 border-b border-[#E3E8F0] dark:border-slate-800">
                <div className="text-[10.5px] font-black uppercase text-slate-500 mb-1.5">
                  Table 7 B2C(S) State &amp; Rate Grouping (Official Filing Summary)
                </div>
                <div className="flex flex-wrap gap-2">
                  {(sec.b2cs?.summaryGroups || []).map((g, i) => (
                    <div key={i} className="px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-mono">
                      <strong>{g.pos}</strong> ({g.supplyType} • {g.rate}%) — Taxable: {formatINRBank(g.taxable)} • Tax: <strong>{formatINRBank(g.totalTax)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead className="sticky top-0 bg-[#EEF2F8] dark:bg-slate-800 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-2 px-3">Invoice / Note No</th>
                  <th className="py-2 px-2">Date</th>
                  <th className="py-2 px-3">Receiver Name</th>
                  <th className="py-2 px-2">Customer GSTIN</th>
                  <th className="py-2 px-2">Place of Supply</th>
                  <th className="py-2 px-2 text-right">Taxable</th>
                  <th className="py-2 px-2 text-right">CGST</th>
                  <th className="py-2 px-2 text-right">SGST</th>
                  <th className="py-2 px-2 text-right">IGST</th>
                  <th className="py-2 px-3 text-right">Invoice Value</th>
                  <th className="py-2 px-2.5 text-center">Payment / Installments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                {activeRows.length === 0 ? (
                  <tr><td colSpan={11} className="py-8 text-center text-slate-400">No invoices in this GSTR-1 section for selected period.</td></tr>
                ) : (
                  activeRows.map((r, i) => {
                    const inst = r.installmentMeta;
                    return (
                    <tr key={`${r.id}-${i}`} className="hover:bg-[#F3F6FB] dark:hover:bg-slate-800/40">
                      <td className="py-1.5 px-3 font-mono font-bold">
                        <button
                          type="button"
                          onClick={() => r.drilldownPath && navigate(r.drilldownPath)}
                          className="text-[#3646C9] dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>{r.invoiceNo || r.noteNo}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </td>
                      <td className="py-1.5 px-2 font-mono whitespace-nowrap">{formatBankDisplayDate(r.invoiceDate || r.noteDate)}</td>
                      <td className="py-1.5 px-3 font-semibold">{r.customerName}</td>
                      <td className="py-1.5 px-2 font-mono text-[11px]">
                        {r.customerGstin || <span className="text-slate-400">Unregistered</span>}
                        {r.gstinWarning && (
                          <div className="text-[10px] text-[#8A5300] dark:text-amber-300 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0" /> Check digit
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-[11px]">{r.pos}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(r.taxable)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(r.cgst)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(r.sgst)}</td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(r.igst)}</td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold tabular-nums">{formatINRBank(r.invoiceValue || r.noteValue)}</td>
                      <td className="py-1.5 px-2.5 text-center whitespace-nowrap font-mono text-[10.5px]">
                        {inst ? (
                          <div>
                            <span className={`px-2 py-0.5 rounded-full font-bold ${
                              inst.paymentStatus === 'PAID'
                                ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400'
                                : inst.paymentStatus === 'PARTIAL'
                                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300'
                                  : 'bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400'
                            }`}>
                              {inst.paymentStatus} {inst.installmentCount > 1 ? `(${inst.installmentCount} inst)` : `${inst.paidPercent}%`}
                            </span>
                            {inst.balanceDue > 0 && (
                              <div className="text-[10px] text-[#B4232F] dark:text-rose-400 mt-0.5">
                                Due {formatINRBank(inst.balanceDue)}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span>{r.paymentStatus || '—'}</span>
                        )}
                      </td>
                    </tr>
                  ); })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Un-Invoiced Sales Orders Notice */}
      {openOrders.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
          <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#FEF4E6] dark:bg-amber-950/30 flex items-center justify-between gap-2">
            <span className="text-xs font-black text-[#8A5300] dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Pending Sales Orders Not Yet Converted to Tax Invoices ({openOrders.length})</span>
            </span>
            <button
              type="button"
              onClick={() => navigate('/sales/list')}
              className="text-[11px] font-bold text-[#3646C9] dark:text-indigo-300 hover:underline cursor-pointer"
            >
              Convert to Tax Invoice
            </button>
          </div>
          <div className="overflow-x-auto max-h-48">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-1.5 px-3">Order No</th>
                  <th className="py-1.5 px-2">Date</th>
                  <th className="py-1.5 px-3">Customer</th>
                  <th className="py-1.5 px-2">Status</th>
                  <th className="py-1.5 px-2 text-right">Taxable</th>
                  <th className="py-1.5 px-2 text-right">Tax</th>
                  <th className="py-1.5 px-3 text-right">Order Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                {openOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-1.5 px-3 font-mono font-bold">{o.orderNo}</td>
                    <td className="py-1.5 px-2 font-mono">{formatBankDisplayDate(o.date)}</td>
                    <td className="py-1.5 px-3 font-semibold">{o.customerName}</td>
                    <td className="py-1.5 px-2">{o.status}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{formatINRBank(o.taxable)}</td>
                    <td className="py-1.5 px-2 text-right font-mono">{formatINRBank(o.totalTax)}</td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">{formatINRBank(o.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
