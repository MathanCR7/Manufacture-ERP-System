import { FileJson, ShieldCheck, AlertTriangle, ArrowRight } from 'lucide-react';
import { formatINRBank } from '../bank-statement/bankStatementHelpers';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Official Indian GST Portal Form GSTR-3B (Monthly Summary Return & Rule 88A Cross-Utilization Set-Off Engine).
 * Renders Tables 3.1(a)-(e), 3.2, 4(A)-(D), and 6.1 Payment of Tax with live mode toggle.
 */
export default function Gstr3bOfficialPanel({
  gstr3b,
  company,
  periodMeta,
  itcClaimMode,
  canReview,
  onToggleItcMode,
  onDownloadJson,
}) {
  const t31 = gstr3b?.table31 || [];
  const t32 = gstr3b?.table32 || [];
  const t4 = gstr3b?.table4 || { A: [], B: [], C: {}, D: [] };
  const t61 = gstr3b?.table61 || {};
  const acl = gstr3b?.availableCreditLedger || {};
  const matrix = t61.matrix || {};
  const oth = t61.outputRows?.otherThanRcm || {};
  const rcm = t61.outputRows?.rcm || {};
  const totals = t61.totals || {};

  return (
    <div className="space-y-3">
      {/* Official GSTR-3B Header Banner */}
      <div className="bg-[#111A36] dark:bg-slate-900 border border-[#1E293B] text-white rounded-[14px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/40 text-[10px] font-black uppercase tracking-wider text-emerald-200">
              FORM GSTR-3B
            </span>
            <h2 className="text-sm font-black">Monthly Summary Return, Eligible ITC &amp; Rule 88A Tax Offset</h2>
          </div>
          <div className="text-[11px] text-slate-300 mt-0.5 font-mono flex flex-wrap gap-x-3 gap-y-0.5">
            <span>Legal Name: <strong className="text-white">{company?.companyName || 'ERP'}</strong></span>
            <span>GSTIN: <strong className="text-emerald-300">{company?.companyGstin || 'Not Configured'}</strong></span>
            <span>Period: <strong className="text-white">{periodMeta?.month === 'ALL' ? 'All Months' : periodMeta?.month} FY {periodMeta?.finYear || 'ALL'}</strong></span>
            <span>ITC Rule: <strong className="text-amber-300">{t4.modeLabel}</strong></span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canReview && (
            <SearchableSelect
              value={itcClaimMode || t4.mode || 'STRICT_GSTR2B'}
              onChange={(e) => onToggleItcMode?.(e.target.value)}
              className="h-8 px-2.5 rounded-lg bg-white/10 border border-white/20 text-white text-xs font-bold cursor-pointer"
            >
              <option className="text-slate-900" value="STRICT_GSTR2B">Strict GSTR-2B Verified ITC</option>
              <option className="text-slate-900" value="BOOKS_PROVISIONAL">Provisional Books Preview</option>
            </SearchableSelect>
          )}
          <button
            type="button"
            onClick={onDownloadJson}
            className="h-8 px-3 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            <span>Download GSTR-3B JSON</span>
          </button>
        </div>
      </div>

      {/* Table 3.1: Outward Supplies & RCM Inward */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95">
          <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
            3.1 Details of Outward Supplies and Inward Supplies Liable to Reverse Charge
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
              <tr>
                <th className="py-2 px-3">Section</th>
                <th className="py-2 px-3">Nature of Supplies</th>
                <th className="py-2 px-3 text-right">Total Taxable Value</th>
                <th className="py-2 px-3 text-right">Integrated Tax (IGST)</th>
                <th className="py-2 px-3 text-right">Central Tax (CGST)</th>
                <th className="py-2 px-3 text-right">State/UT Tax (SGST)</th>
                <th className="py-2 px-3 text-right">Cess</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
              {t31.map((r) => (
                <tr key={r.code} className={r.code === '3.1(d)' ? 'bg-violet-50/40 dark:bg-violet-950/15' : ''}>
                  <td className="py-2 px-3 font-mono font-bold text-[#3646C9] dark:text-indigo-400">{r.code}</td>
                  <td className="py-2 px-3 font-semibold">{r.nature}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">{formatINRBank(r.taxable)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINRBank(r.igst)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINRBank(r.cgst)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINRBank(r.sgst)}</td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-400">{formatINRBank(r.cess)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 4: Eligible ITC (4A, 4B, 4C, 4D) */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
            4. Eligible ITC (Auto-Drafted from GSTR-2B Reconciliation &amp; RCM)
          </h3>
          <span className="text-[11px] font-bold text-[#087A55] dark:text-emerald-400 inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" /> {t4.modeLabel}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[740px]">
            <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
              <tr>
                <th className="py-2 px-3">Item</th>
                <th className="py-2 px-3">Details</th>
                <th className="py-2 px-3 text-right">IGST</th>
                <th className="py-2 px-3 text-right">CGST</th>
                <th className="py-2 px-3 text-right">SGST/UTGST</th>
                <th className="py-2 px-3 text-right">Cess</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
              <tr className="bg-emerald-50/40 dark:bg-emerald-950/20 font-bold">
                <td colSpan={6} className="py-1.5 px-3 text-[#087A55] dark:text-emerald-400 uppercase text-[10.5px]">
                  (A) ITC Available (whether in full or part)
                </td>
              </tr>
              {(t4.A || []).map((r) => (
                <tr key={r.code}>
                  <td className="py-1.5 px-3 font-mono font-bold">{r.code}</td>
                  <td className="py-1.5 px-3">{r.label}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.igst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.cgst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.sgst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-400">{formatINRBank(r.cess)}</td>
                </tr>
              ))}
              <tr className="bg-amber-50/40 dark:bg-amber-950/20 font-bold">
                <td colSpan={6} className="py-1.5 px-3 text-[#8A5300] dark:text-amber-300 uppercase text-[10.5px]">
                  (B) ITC Reversed (Rules 38/42/43 &amp; Purchase Returns / Debit Notes)
                </td>
              </tr>
              {(t4.B || []).map((r) => (
                <tr key={r.code}>
                  <td className="py-1.5 px-3 font-mono font-bold">{r.code}</td>
                  <td className="py-1.5 px-3">{r.label}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.igst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.cgst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.sgst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-400">{formatINRBank(r.cess)}</td>
                </tr>
              ))}
              <tr className="bg-[#E6F5EF] dark:bg-emerald-950/40 font-black">
                <td className="py-2 px-3 font-mono text-[#087A55] dark:text-emerald-400">{t4.C?.code || '4(C)'}</td>
                <td className="py-2 px-3 text-[#087A55] dark:text-emerald-400">{t4.C?.label || 'Net ITC Available (A) - (B)'}</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINRBank(t4.C?.igst)}</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINRBank(t4.C?.cgst)}</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINRBank(t4.C?.sgst)}</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400">{formatINRBank(t4.C?.total)} Total</td>
              </tr>
              <tr className="bg-rose-50/40 dark:bg-rose-950/20 font-bold">
                <td colSpan={6} className="py-1.5 px-3 text-[#B4232F] dark:text-rose-400 uppercase text-[10.5px]">
                  (D) Other Details / Ineligible ITC &amp; Missing in GSTR-2B (Not Claimed Until Supplier Files GSTR-1)
                </td>
              </tr>
              {(t4.D || []).map((r) => (
                <tr key={r.code}>
                  <td className="py-1.5 px-3 font-mono font-bold text-[#B4232F] dark:text-rose-400">{r.code}</td>
                  <td className="py-1.5 px-3">{r.label}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.igst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.cgst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.sgst)}</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-400">{formatINRBank(r.cess)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 6.1: Payment of Tax & Official Rule 88A Utilization Breakdown */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
            6.1 Payment of Tax — Electronic Credit Ledger Set-Off (Section 49 &amp; Rule 88A)
          </h3>
          <span className="text-[11px] font-mono font-bold text-[#B4232F] dark:text-rose-400">
            Net Cash Payable: {formatINRBank(totals.totalCashPayable)}
          </span>
        </div>

        {/* Rule 88A Cross-Utilization Visual Flow */}
        <div className="p-3 bg-[#F8FAFC] dark:bg-slate-950/60 border-b border-[#E3E8F0] dark:border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-2">
            <div className="text-[10px] font-bold uppercase text-slate-500">Available Electronic Credit Pool</div>
            <div className="font-mono text-[11px] mt-1 space-y-0.5">
              <div>IGST: <strong>{formatINRBank(acl.totalAvailable?.igst)}</strong></div>
              <div>CGST: <strong>{formatINRBank(acl.totalAvailable?.cgst)}</strong></div>
              <div>SGST: <strong>{formatINRBank(acl.totalAvailable?.sgst)}</strong></div>
            </div>
          </div>
          <div className="rounded-lg border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-2">
            <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400">1. IGST Credit Utilization Order</div>
            <div className="font-mono text-[11px] mt-1 space-y-0.5">
              <div className="flex items-center gap-1">IGST <ArrowRight className="w-3 h-3" /> Out IGST: <strong>{formatINRBank(matrix.igstToIgst)}</strong></div>
              <div className="flex items-center gap-1">IGST <ArrowRight className="w-3 h-3" /> Out CGST: <strong>{formatINRBank(matrix.igstToCgst)}</strong></div>
              <div className="flex items-center gap-1">IGST <ArrowRight className="w-3 h-3" /> Out SGST: <strong>{formatINRBank(matrix.igstToSgst)}</strong></div>
            </div>
          </div>
          <div className="rounded-lg border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 p-2">
            <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">2. CGST &amp; SGST Restricted Order</div>
            <div className="font-mono text-[11px] mt-1 space-y-0.5">
              <div>CGST <ArrowRight className="w-3 h-3 inline" /> CGST: <strong>{formatINRBank(matrix.cgstToCgst)}</strong> | IGST: <strong>{formatINRBank(matrix.cgstToIgst)}</strong></div>
              <div>SGST <ArrowRight className="w-3 h-3 inline" /> SGST: <strong>{formatINRBank(matrix.sgstToSgst)}</strong> | IGST: <strong>{formatINRBank(matrix.sgstToIgst)}</strong></div>
              <div className="text-[10px] text-slate-400 font-sans">CGST↔SGST cross-offset strictly blocked.</div>
            </div>
          </div>
          <div className="rounded-lg border border-[#087A55]/30 bg-[#E6F5EF]/60 dark:bg-emerald-950/20 p-2">
            <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">Closing Carry-Forward Credit</div>
            <div className="font-mono text-[11px] mt-1 space-y-0.5">
              <div>IGST C/F: <strong>{formatINRBank(acl.closingBalance?.igst)}</strong></div>
              <div>CGST C/F: <strong>{formatINRBank(acl.closingBalance?.cgst)}</strong></div>
              <div>SGST C/F: <strong>{formatINRBank(acl.closingBalance?.sgst)}</strong></div>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100 border-b border-[#CBD5E1] dark:border-slate-700">
              <tr>
                <th className="py-2 px-3">Description (Section)</th>
                <th className="py-2 px-2 text-right">Tax Payable</th>
                <th className="py-2 px-2 text-right">Paid thru IGST ITC</th>
                <th className="py-2 px-2 text-right">Paid thru CGST ITC</th>
                <th className="py-2 px-2 text-right">Paid thru SGST ITC</th>
                <th className="py-2 px-2 text-right">Total Paid thru ITC</th>
                <th className="py-2 px-3 text-right">Tax Paid in Cash (Net)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
              <tr className="bg-slate-50/70 dark:bg-slate-800/40 font-bold text-[10.5px] uppercase text-slate-600 dark:text-slate-300">
                <td colSpan={7} className="py-1.5 px-3">(A) Other than reverse charge (Table 3.1(a) + 3.1(b))</td>
              </tr>
              {[
                { label: 'Integrated Tax (IGST)', row: oth.igst || {} },
                { label: 'Central Tax (CGST)', row: oth.cgst || {} },
                { label: 'State / UT Tax (SGST)', row: oth.sgst || {} },
              ].map((x) => (
                <tr key={x.label}>
                  <td className="py-1.5 px-3 font-semibold">{x.label}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(x.row.payable)}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(x.row.paidThroughIgstItc)}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(x.row.paidThroughCgstItc)}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(x.row.paidThroughSgstItc)}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400 font-bold">
                    {formatINRBank(x.row.totalPaidThroughItc)}
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums text-[#B4232F] dark:text-rose-400 font-bold">
                    {formatINRBank(x.row.taxPaidInCash)}
                  </td>
                </tr>
              ))}
              <tr className="bg-violet-50/50 dark:bg-violet-950/20 font-bold text-[10.5px] uppercase text-violet-700 dark:text-violet-300">
                <td colSpan={7} className="py-1.5 px-3">(B) Reverse charge (Table 3.1(d) — Cannot use ITC; Cash mandatory)</td>
              </tr>
              {[
                { label: 'IGST (Reverse Charge)', row: rcm.igst || {} },
                { label: 'CGST (Reverse Charge)', row: rcm.cgst || {} },
                { label: 'SGST (Reverse Charge)', row: rcm.sgst || {} },
              ].map((x) => (
                <tr key={x.label}>
                  <td className="py-1.5 px-3 font-semibold">{x.label}</td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(x.row.payable)}</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-400">—</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-400">—</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-400">—</td>
                  <td className="py-1.5 px-2 text-right font-mono text-slate-400">₹0.00</td>
                  <td className="py-1.5 px-3 text-right font-mono tabular-nums font-bold text-[#B4232F] dark:text-rose-400">
                    {formatINRBank(x.row.taxPaidInCash)}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#111A36] text-white font-black">
                <td className="py-2 px-3">TOTAL GST SETTLEMENT SUMMARY</td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(totals.totalTaxLiability)}</td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(t61.itcConsumed?.igst)}</td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(t61.itcConsumed?.cgst)}</td>
                <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(t61.itcConsumed?.sgst)}</td>
                <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-300">{formatINRBank(totals.itcUtilized)}</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-300">{formatINRBank(totals.totalCashPayable)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 3.2 Inter-State Unregistered (Shown whenever rows exist) */}
      {t32.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
          <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95">
            <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
              3.2 Out of 3.1(a), Inter-State Supplies Made to Unregistered Persons
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-1.5 px-3">Place of Supply (State/UT)</th>
                  <th className="py-1.5 px-3 text-right">Total Taxable Value</th>
                  <th className="py-1.5 px-3 text-right">Amount of Integrated Tax (IGST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                {t32.map((r) => (
                  <tr key={r.pos}>
                    <td className="py-1.5 px-3 font-semibold">{r.pos}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums">{formatINRBank(r.taxable)}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums font-bold">{formatINRBank(r.igst)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {totals.totalCashPayable > 0 && t4.mode === 'STRICT_GSTR2B' && (gstr3b?.table4?.D?.[1]?.igst > 0 || gstr3b?.table4?.D?.[1]?.cgst > 0) && (
        <div className="p-2.5 rounded-xl bg-[#FEF4E6] dark:bg-amber-950/30 border border-[#8A5300]/30 text-xs text-[#8A5300] dark:text-amber-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Note: Additional Purchase GST in Table 4(D)(2) is currently held back because matching supplier invoices have not been imported in GSTR-2B yet. Import GSTR-2B or simulate using &ldquo;Provisional Books Preview&rdquo; above.
          </span>
        </div>
      )}
    </div>
  );
}
