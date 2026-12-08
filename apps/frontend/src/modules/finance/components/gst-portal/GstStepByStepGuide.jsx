import { useState } from 'react';
import {
  CheckCircle2, AlertTriangle, XCircle, ChevronLeft, ChevronRight,
  Layers, ListChecks, FileJson, Download, FileText, RefreshCw, Upload,
  Plus, Link2, ArrowRight, ShieldCheck, Info, Clock
} from 'lucide-react';
import { formatINRBank, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';

/**
 * Interactive 8-Step Guided GST Filing Wizard + Full-Report Accordion View.
 * Shows plain-English explanations, statutory due dates, pre-filing health checks,
 * and ALL live data (GSTR-1, Purchase Journals, GSTR-2B Mismatches + Manual Match,
 * Installment Rule 37 aging, GSTR-3B Rule 88A offset, PMT Ledgers, and Export/ARN pack)
 * step-by-step without hiding or removing any existing modules.
 */
export default function GstStepByStepGuide({
  complianceData,
  canReview = false,
  reconciling2B = false,
  onSwitchSection,
  onTriggerImport2b,
  onOpenAddGstr2b,
  onReconcileAll,
  onOpenManualMatch,
  onDownloadGstr1Json,
  onDownloadGstr3bJson,
  onDownloadComplianceExcel,
  onExportPdf,
}) {
  const [activeStep, setActiveStep] = useState(1);
  const [showAllSteps, setShowAllSteps] = useState(false);

  const guide = complianceData?.filingGuide || {};
  const guidedSteps = guide.guidedSteps || [];
  const healthChecks = guide.healthChecks || [];
  const dueDates = guide.dueDates || {};

  const company = complianceData?.company || {};
  const state = complianceData?.periodState || {};
  const gstr1 = complianceData?.gstr1 || {};
  const g1Sum = gstr1.summary || {};
  const g1Sec = gstr1.sections || {};
  const recon = complianceData?.gstr2bRecon || {};
  const reconSum = recon.summary || {};
  const gstr3b = complianceData?.gstr3b || {};
  const t31 = gstr3b.table31 || [];
  const t4 = gstr3b.table4 || {};
  const t61 = gstr3b.table61 || {};
  const inst = complianceData?.installmentTracker || {};
  const instSum = inst.summary || {};
  const ledgers = complianceData?.electronicLedgers || {};
  const journals = complianceData?.journalBook || {};

  if (!guidedSteps.length) return null;

  const stepTone = (st) => {
    const s = String(st || '').toUpperCase();
    if (s === 'COMPLETE' || s === 'FILED' || s === 'READY') {
      return {
        badge: 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border-[#087A55]/30',
        dot: 'bg-[#087A55] text-white',
      };
    }
    if (s === 'ACTION_NEEDED') {
      return {
        badge: 'bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border-[#B4232F]/30',
        dot: 'bg-[#B4232F] text-white',
      };
    }
    if (s === 'ATTENTION') {
      return {
        badge: 'bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border-[#8A5300]/30',
        dot: 'bg-[#8A5300] text-white',
      };
    }
    return {
      badge: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700',
      dot: 'bg-slate-500 text-white',
    };
  };

  const renderCheckIcon = (st) => {
    if (st === 'PASS') return <CheckCircle2 className="w-4 h-4 text-[#087A55] dark:text-emerald-400 shrink-0" />;
    if (st === 'FAIL') return <XCircle className="w-4 h-4 text-[#B4232F] dark:text-rose-400 shrink-0" />;
    return <AlertTriangle className="w-4 h-4 text-[#8A5300] dark:text-amber-300 shrink-0" />;
  };

  const renderStepLiveData = (stepNum) => {
    // STEP 1: Setup, Data Hygiene & Open Orders
    if (stepNum === 1) {
      const bStats = guide.bankGstStats || {};
      const openOrders = gstr1.openSalesOrders || [];
      return (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-500">Taxpayer GSTIN</div>
              <div className="font-mono font-black text-xs mt-0.5 truncate">{company.companyGstin || 'Not Configured'}</div>
              <div className="text-[10px] text-slate-500">Home State: {company.stateCode || '33'}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-500">Accounting &amp; ITC Policy</div>
              <div className="font-bold text-xs mt-0.5 text-[#3646C9] dark:text-indigo-400">{state.inventoryAccountingMode || 'PERPETUAL'}</div>
              <div className="text-[10px] text-slate-500">{state.itcClaimMode || 'STRICT_GSTR2B'}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-500">Opening PMT-02 Credit</div>
              <div className="font-mono font-black text-xs mt-0.5 text-[#087A55] dark:text-emerald-400">
                {formatINRBank((state.openingIgstItc || 0) + (state.openingCgstItc || 0) + (state.openingSgstItc || 0))}
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                I:{state.openingIgstItc || 0} C:{state.openingCgstItc || 0} S:{state.openingSgstItc || 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-500">Bank GST Hygiene</div>
              <div className={`font-mono font-black text-xs mt-0.5 ${(bStats.unreviewedCount || 0) > 0 ? 'text-[#8A5300] dark:text-amber-300' : 'text-[#087A55] dark:text-emerald-400'}`}>
                {bStats.unreviewedCount || 0} Unreviewed / {bStats.docsPendingCount || 0} Docs Pending
              </div>
              <div className="text-[10px] text-slate-500">Out of {bStats.totalEntries || 0} bank txns</div>
            </div>
          </div>

          {openOrders.length > 0 && (
            <div className="rounded-xl border border-[#8A5300]/30 bg-[#FEF4E6]/50 dark:bg-amber-950/20 p-2.5">
              <div className="text-[11px] font-black text-[#8A5300] dark:text-amber-300 mb-1.5">
                Un-Invoiced Sales Orders ({openOrders.length}) — Not Included in GSTR-1 Until Tax Invoice Generated
              </div>
              <div className="overflow-x-auto max-h-36">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[10px] uppercase text-slate-500 border-b border-amber-200/60">
                    <tr>
                      <th className="py-1 pr-2">Order No</th>
                      <th className="py-1 pr-2">Date</th>
                      <th className="py-1 pr-2">Customer</th>
                      <th className="py-1 text-right">Order Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-200/40 font-mono">
                    {openOrders.slice(0, 6).map((o) => (
                      <tr key={o.id}>
                        <td className="py-1 pr-2 font-bold">{o.orderNo}</td>
                        <td className="py-1 pr-2">{formatBankDisplayDate(o.date)}</td>
                        <td className="py-1 pr-2 font-sans font-semibold">{o.customerName}</td>
                        <td className="py-1 text-right font-bold">{formatINRBank(o.grandTotal)}</td>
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

    // STEP 2: GSTR-1 Outward Section Table + B2B Warnings
    if (stepNum === 2) {
      const sectionRows = [
        { code: '4A / 4B', name: 'B2B Invoices (Registered Buyers)', s: g1Sec.b2b?.summary || {} },
        { code: '5A', name: 'B2C Large (>₹2.5L Inter-State)', s: g1Sec.b2cl?.summary || {} },
        { code: '7', name: 'B2C Others & Retail POS Sales', s: g1Sec.b2cs?.summary || {} },
        { code: '6A', name: 'Exports / Zero-Rated Supplies', s: g1Sec.exports?.summary || {} },
        { code: '9B', name: 'Credit / Debit Notes (Sales Returns)', s: {
          count: (g1Sec.cdnr?.summary?.count || 0) + (g1Sec.cdnur?.summary?.count || 0),
          taxable: -((g1Sec.cdnr?.summary?.taxable || 0) + (g1Sec.cdnur?.summary?.taxable || 0)),
          cgst: -((g1Sec.cdnr?.summary?.cgst || 0) + (g1Sec.cdnur?.summary?.cgst || 0)),
          sgst: -((g1Sec.cdnr?.summary?.sgst || 0) + (g1Sec.cdnur?.summary?.sgst || 0)),
          igst: -((g1Sec.cdnr?.summary?.igst || 0) + (g1Sec.cdnur?.summary?.igst || 0)),
          totalTax: -((g1Sec.cdnr?.summary?.totalTax || 0) + (g1Sec.cdnur?.summary?.totalTax || 0)),
        } },
        { code: '8', name: 'Nil Rated / Exempted / Non-GST', s: g1Sec.nilExempt?.summary || {} },
      ];
      return (
        <div className="space-y-2.5">
          <div className="overflow-x-auto rounded-xl border border-[#CBD5E1] dark:border-slate-700">
            <table className="w-full text-left border-collapse text-xs min-w-[680px]">
              <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-1.5 px-2.5">GSTR-1 Table</th>
                  <th className="py-1.5 px-2.5">Supply Category</th>
                  <th className="py-1.5 px-2 text-right">Docs</th>
                  <th className="py-1.5 px-2 text-right">Taxable Value</th>
                  <th className="py-1.5 px-2 text-right">CGST</th>
                  <th className="py-1.5 px-2 text-right">SGST</th>
                  <th className="py-1.5 px-2 text-right">IGST</th>
                  <th className="py-1.5 px-2.5 text-right">Output Tax</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 font-mono tabular-nums">
                {sectionRows.map((row) => (
                  <tr key={row.code} className="hover:bg-[#F8FAFC] dark:hover:bg-slate-800/40">
                    <td className="py-1.5 px-2.5 font-bold text-[#3646C9] dark:text-indigo-400">{row.code}</td>
                    <td className="py-1.5 px-2.5 font-sans font-semibold">{row.name}</td>
                    <td className="py-1.5 px-2 text-right">{row.s.count || 0}</td>
                    <td className="py-1.5 px-2 text-right">{formatINRBank(row.s.taxable || 0)}</td>
                    <td className="py-1.5 px-2 text-right">{formatINRBank(row.s.cgst || 0)}</td>
                    <td className="py-1.5 px-2 text-right">{formatINRBank(row.s.sgst || 0)}</td>
                    <td className="py-1.5 px-2 text-right">{formatINRBank(row.s.igst || 0)}</td>
                    <td className="py-1.5 px-2.5 text-right font-bold">{formatINRBank(row.s.totalTax || 0)}</td>
                  </tr>
                ))}
                <tr className="bg-indigo-50/70 dark:bg-indigo-950/35 font-black">
                  <td className="py-2 px-2.5 font-sans" colSpan={2}>Net GSTR-1 Total (HSN Groups: {(gstr1.hsnSummary || []).length})</td>
                  <td className="py-2 px-2 text-right">{g1Sum.totalOutwardCount || 0}</td>
                  <td className="py-2 px-2 text-right">{formatINRBank(g1Sum.netTaxable || 0)}</td>
                  <td className="py-2 px-2 text-right">{formatINRBank(g1Sum.netCgst || 0)}</td>
                  <td className="py-2 px-2 text-right">{formatINRBank(g1Sum.netSgst || 0)}</td>
                  <td className="py-2 px-2 text-right">{formatINRBank(g1Sum.netIgst || 0)}</td>
                  <td className="py-2 px-2.5 text-right text-[#3646C9] dark:text-indigo-300">{formatINRBank(g1Sum.netTotalTax || 0)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {(guide.b2bWarningCount || 0) > 0 && (
            <div className="p-2 rounded-lg bg-[#FEF4E6] dark:bg-amber-950/30 border border-[#8A5300]/30 text-[11px] text-[#8A5300] dark:text-amber-300 font-semibold">
              {guide.b2bWarningCount} B2B invoice(s) have Customer GSTIN checksum issues — fix before uploading GSTR-1 JSON so buyers get GSTR-2B ITC.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDownloadGstr1Json}
              className="h-7.5 px-3 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" /> Download GSTR-1 JSON
            </button>
            <button
              type="button"
              onClick={() => onSwitchSection?.('GSTR1')}
              className="h-7.5 px-3 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Inspect All Invoices &amp; HSN Table 12</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      );
    }

    // STEP 3: Purchase Register + Accounting Journal Preview
    if (stepNum === 3) {
      const sampleJvs = (journals.summaryEntries || []).slice(0, 3);
      return (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="font-sans text-[10px] font-bold uppercase text-slate-500">Purchase Docs</div>
              <div className="font-black text-sm mt-0.5">{reconSum.booksCount || 0}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="font-sans text-[10px] font-bold uppercase text-slate-500">Input CGST</div>
              <div className="font-black text-sm mt-0.5">{formatINRBank(reconSum.booksCgst || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="font-sans text-[10px] font-bold uppercase text-slate-500">Input SGST</div>
              <div className="font-black text-sm mt-0.5">{formatINRBank(reconSum.booksSgst || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="font-sans text-[10px] font-bold uppercase text-slate-500">Input IGST</div>
              <div className="font-black text-sm mt-0.5">{formatINRBank(reconSum.booksIgst || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#087A55]/30 bg-[#E6F5EF]/50 dark:bg-emerald-950/25 p-2">
              <div className="font-sans text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">Books Total Input GST</div>
              <div className="font-black text-sm mt-0.5 text-[#087A55] dark:text-emerald-400">{formatINRBank(reconSum.booksTotalGst || 0)}</div>
            </div>
          </div>

          {sampleJvs.length > 0 && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 overflow-hidden">
              <div className="px-3 py-1.5 bg-[#EEF2F8] dark:bg-slate-800 text-[10.5px] font-black uppercase text-slate-600 dark:text-slate-300">
                Double-Entry Accounting Preview ({journals.inventoryAccountingMode || 'PERPETUAL'} Policy)
              </div>
              <div className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                {sampleJvs.map((jv, idx) => (
                  <div key={idx} className="p-2.5 space-y-1">
                    <div className="font-bold text-[#3646C9] dark:text-indigo-400">{jv.title}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-[11px]">
                      {(jv.lines || []).map((ln, lIdx) => (
                        <div key={lIdx} className="flex justify-between gap-2">
                          <span className="font-sans truncate text-slate-600 dark:text-slate-300">
                            {ln.debit > 0 ? 'Dr' : 'Cr'} {ln.account}
                          </span>
                          <span className="font-bold">
                            {ln.debit > 0 ? formatINRBank(ln.debit) : formatINRBank(ln.credit)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    // STEP 4: GSTR-2B Reconciliation + Direct Manual Match Table
    if (stepNum === 4) {
      const actionRows = (recon.rows || []).filter(
        (r) => !['MATCHED', 'MATCHED_BANK_VERIFIED', 'IMPORT_BOE_IGST', 'NO_GST_APPLICABLE'].includes(r.reconStatus)
      );
      return (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="text-[10px] font-bold uppercase text-slate-500">Books GST</div>
              <div className="font-mono font-black text-sm">{formatINRBank(reconSum.booksTotalGst || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">GSTR-2B Portal GST</div>
              <div className="font-mono font-black text-sm text-[#087A55] dark:text-emerald-400">{formatINRBank(reconSum.gstr2bTotalGst || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">Matched Claimable 4(A)(5)</div>
              <div className="font-mono font-black text-sm text-[#087A55] dark:text-emerald-400">{formatINRBank(reconSum.matchedEligibleGst || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#B4232F]/30 bg-[#FDECEC]/60 dark:bg-rose-950/20 p-2">
              <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">Held in 4(D)(2) / Missing</div>
              <div className="font-mono font-black text-sm text-[#B4232F] dark:text-rose-400">{formatINRBank(reconSum.missingIn2bGst || 0)}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {canReview && (
              <>
                <button
                  type="button"
                  onClick={onTriggerImport2b}
                  className="h-7.5 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Import GSTR-2B File
                </button>
                <button
                  type="button"
                  onClick={onOpenAddGstr2b}
                  className="h-7.5 px-2.5 rounded-lg bg-[#087A55] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> + Add GSTR-2B
                </button>
                <button
                  type="button"
                  disabled={reconciling2B}
                  onClick={onReconcileAll}
                  className="h-7.5 px-2.5 rounded-lg bg-[#3646C9] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reconciling2B ? 'animate-spin' : ''}`} /> Run Auto Cross-Match
                </button>
              </>
            )}
          </div>

          {actionRows.length > 0 && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 overflow-x-auto max-h-52">
              <table className="w-full text-left text-xs min-w-[660px]">
                <thead className="sticky top-0 bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                  <tr>
                    <th className="py-1.5 px-2.5">Invoice</th>
                    <th className="py-1.5 px-2">Supplier</th>
                    <th className="py-1.5 px-2 text-right">Books GST</th>
                    <th className="py-1.5 px-2 text-right">2B GST</th>
                    <th className="py-1.5 px-2">Status</th>
                    <th className="py-1.5 px-2.5 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800">
                  {actionRows.slice(0, 10).map((r) => (
                    <tr key={r.id}>
                      <td className="py-1.5 px-2.5 font-mono font-bold">{r.invoiceNo || r.voucherNo}</td>
                      <td className="py-1.5 px-2 truncate max-w-[160px]">{r.partyName}</td>
                      <td className="py-1.5 px-2 text-right font-mono">{formatINRBank(r.booksTotalGst)}</td>
                      <td className="py-1.5 px-2 text-right font-mono text-[#087A55] dark:text-emerald-400">{formatINRBank(r.gstr2bTotalGst)}</td>
                      <td className="py-1.5 px-2 font-mono text-[10.5px]">{r.reconStatus}</td>
                      <td className="py-1.5 px-2.5 text-center">
                        {canReview ? (
                          <button
                            type="button"
                            onClick={() => onOpenManualMatch?.(r)}
                            className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" /> {r.manualLink ? 'Edit' : 'Manual Match'}
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    }

    // STEP 5: Installments & Rule 37 180-Day Aging
    if (stepNum === 5) {
      const watchRows = (inst.rows || []).filter(
        (r) => r.paymentStatus === 'PARTIAL' || r.rule37Risk === 'OVERDUE_180D' || r.rule37Risk === 'DUE_SOON_150D' || r.balanceDue > 0
      );
      return (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="text-[10px] font-bold uppercase text-slate-500">Paid Till Date</div>
              <div className="font-mono font-black text-sm text-[#087A55] dark:text-emerald-400">{formatINRBank(instSum.totalPaidAmount || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">Balance Due</div>
              <div className="font-mono font-black text-sm text-[#B4232F] dark:text-rose-400">{formatINRBank(instSum.totalBalanceDue || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2">
              <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400">Partial Docs</div>
              <div className="font-mono font-black text-sm text-[#3646C9] dark:text-indigo-400">{instSum.partialCount || 0} doc(s)</div>
            </div>
            <div className="rounded-xl border border-[#8A5300]/30 bg-[#FEF4E6]/60 dark:bg-amber-950/20 p-2">
              <div className="text-[10px] font-bold uppercase text-[#8A5300] dark:text-amber-300">Rule 37 (&gt;180d Risk)</div>
              <div className="font-mono font-black text-sm text-[#B4232F] dark:text-rose-400">
                {instSum.rule37OverdueCount || 0} ({formatINRBank(instSum.rule37ItcAtRisk || 0)})
              </div>
            </div>
          </div>

          {watchRows.length > 0 && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 overflow-x-auto max-h-48">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead className="sticky top-0 bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                  <tr>
                    <th className="py-1.5 px-2.5">Side / Invoice</th>
                    <th className="py-1.5 px-2">Party</th>
                    <th className="py-1.5 px-2 text-right">Inv Total</th>
                    <th className="py-1.5 px-2 text-right">Paid %</th>
                    <th className="py-1.5 px-2 text-right">Due</th>
                    <th className="py-1.5 px-2.5 text-center">Rule 37 Age</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 font-mono">
                  {watchRows.slice(0, 8).map((r) => (
                    <tr key={r.id}>
                      <td className="py-1.5 px-2.5 font-bold">{r.categoryGroup}: {r.invoiceNo || r.voucherNo}</td>
                      <td className="py-1.5 px-2 font-sans truncate max-w-[160px]">{r.partyName}</td>
                      <td className="py-1.5 px-2 text-right">{formatINRBank(r.invoiceTotal)}</td>
                      <td className="py-1.5 px-2 text-right">{r.paidPercent}% ({r.installmentCount} inst)</td>
                      <td className="py-1.5 px-2 text-right font-bold text-[#B4232F] dark:text-rose-400">{formatINRBank(r.balanceDue)}</td>
                      <td className="py-1.5 px-2.5 text-center text-[10.5px]">{r.categoryGroup === 'PURCHASE' ? `${r.daysSinceInvoice}d (${r.rule37Risk})` : 'Sales AR'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    }

    // STEP 6: GSTR-3B Set-Off & Alignment Check
    if (stepNum === 6) {
      const oth = t61.outputRows?.otherThanRcm || {};
      const rows = [
        { head: 'IGST (Regular)', d: oth.igst || {} },
        { head: 'CGST (Regular)', d: oth.cgst || {} },
        { head: 'SGST (Regular)', d: oth.sgst || {} },
      ];
      return (
        <div className="space-y-2.5">
          <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            guide.gstr1Vs3bAligned
              ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 border-[#087A55]/30 text-[#087A55] dark:text-emerald-300'
              : 'bg-[#FDECEC] dark:bg-rose-500/15 border-[#B4232F]/30 text-[#B4232F] dark:text-rose-300'
          }`}>
            <span>
              {guide.gstr1Vs3bAligned
                ? `GSTR-1 Output Tax (${formatINRBank(g1Sum.netTotalTax)}) == GSTR-3B Table 3.1 Liability (Zero Sec 75(12) Mismatch)`
                : `Warning: Liability Difference of ${formatINRBank(guide.gstr1Vs3bDiff)} between GSTR-1 & GSTR-3B!`}
            </span>
          </div>

          <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[640px]">
              <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                <tr>
                  <th className="py-1.5 px-2.5">Tax Head (Rule 88A)</th>
                  <th className="py-1.5 px-2 text-right">Output Liability</th>
                  <th className="py-1.5 px-2 text-right">Via IGST ITC</th>
                  <th className="py-1.5 px-2 text-right">Via CGST ITC</th>
                  <th className="py-1.5 px-2 text-right">Via SGST ITC</th>
                  <th className="py-1.5 px-2.5 text-right">Cash Payable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 font-mono tabular-nums">
                {rows.map((r) => (
                  <tr key={r.head}>
                    <td className="py-1.5 px-2.5 font-sans font-bold">{r.head}</td>
                    <td className="py-1.5 px-2 text-right font-bold">{formatINRBank(r.d.payable || 0)}</td>
                    <td className="py-1.5 px-2 text-right text-[#3646C9] dark:text-indigo-400">{formatINRBank(r.d.paidThroughIgstItc || 0)}</td>
                    <td className="py-1.5 px-2 text-right text-[#087A55] dark:text-emerald-400">{formatINRBank(r.d.paidThroughCgstItc || 0)}</td>
                    <td className="py-1.5 px-2 text-right text-[#087A55] dark:text-emerald-400">{formatINRBank(r.d.paidThroughSgstItc || 0)}</td>
                    <td className="py-1.5 px-2.5 text-right font-black text-[#B4232F] dark:text-rose-400">{formatINRBank(r.d.taxPaidInCash || 0)}</td>
                  </tr>
                ))}
                <tr className="bg-[#F8FAFC] dark:bg-slate-800/60 font-black">
                  <td className="py-2 px-2.5 font-sans">Totals (Inc. RCM 3.1(d) {formatINRBank((t31[3]?.cgst || 0) + (t31[3]?.sgst || 0) + (t31[3]?.igst || 0))} • 4(C) Net ITC {formatINRBank(t4.C?.total || 0)})</td>
                  <td className="py-2 px-2 text-right">{formatINRBank(t61.totals?.totalTaxLiability || 0)}</td>
                  <td className="py-2 px-2 text-right" colSpan={3}>Total ITC Utilized: {formatINRBank(t61.totals?.itcUtilized || 0)}</td>
                  <td className="py-2 px-2.5 text-right text-[#B4232F] dark:text-rose-400">{formatINRBank(t61.totals?.totalCashPayable || 0)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onDownloadGstr3bJson}
              className="h-7.5 px-3 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" /> Download GSTR-3B JSON
            </button>
          </div>
        </div>
      );
    }

    // STEP 7: PMT Ledgers & Late Fee / Interest
    if (stepNum === 7) {
      const cashLed = ledgers.cashLedger || {};
      const credClosing = ledgers.creditLedger?.summary?.closingBalance || {};
      return (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-slate-500">Cash Required (6.1+RCM)</div>
              <div className="font-mono font-black text-sm mt-0.5">{formatINRBank(cashLed.cashTaxRequired || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">PMT-06 Challans Paid</div>
              <div className="font-mono font-black text-sm mt-0.5 text-[#087A55] dark:text-emerald-400">{formatINRBank(cashLed.totalDeposited || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#B4232F]/30 bg-[#FDECEC]/60 dark:bg-rose-950/20 p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">Net Cash Challan Shortfall</div>
              <div className="font-mono font-black text-sm mt-0.5 text-[#B4232F] dark:text-rose-400">{formatINRBank(cashLed.netCashChallanShortfall || 0)}</div>
            </div>
            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-2.5">
              <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400">PMT-02 Closing C/F ITC</div>
              <div className="font-mono font-black text-sm mt-0.5 text-[#3646C9] dark:text-indigo-400">{formatINRBank(credClosing.total || 0)}</div>
            </div>
          </div>

          {dueDates.isSingleMonth && dueDates.estimatedTotalPenalty > 0 && (
            <div className="p-2.5 rounded-xl bg-[#FEF4E6] dark:bg-amber-950/30 border border-[#8A5300]/30 text-xs text-[#8A5300] dark:text-amber-300 font-semibold">
              Estimated Sec 47 Late Fee ({formatINRBank(dueDates.estimatedLateFee)}) + Sec 50 Interest @ 18% p.a. ({formatINRBank(dueDates.estimatedInterest)}) = <strong>{formatINRBank(dueDates.estimatedTotalPenalty)}</strong> (Past due date without FILED ARN).
            </div>
          )}
        </div>
      );
    }

    // STEP 8: Pre-Filing Audit Gate + Return Status + Audit Exports
    return (
      <div className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {healthChecks.map((chk) => (
            <div
              key={chk.code}
              className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 px-3 py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-start gap-2 min-w-0">
                {renderCheckIcon(chk.status)}
                <div className="min-w-0">
                  <div className="font-bold text-[#14213D] dark:text-slate-100">{chk.label}</div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">{chk.detail}</div>
                </div>
              </div>
              {chk.status !== 'PASS' && (
                <button
                  type="button"
                  onClick={() => onSwitchSection?.(chk.fixTab)}
                  className="px-2 py-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 text-[10.5px] font-bold shrink-0 cursor-pointer"
                >
                  Fix
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onDownloadGstr1Json}
            className="h-8 px-3 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" /> GSTR-1 JSON
          </button>
          <button
            type="button"
            onClick={onDownloadGstr3bJson}
            className="h-8 px-3 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" /> GSTR-3B JSON
          </button>
          <button
            type="button"
            onClick={onDownloadComplianceExcel}
            className="h-8 px-3 rounded-lg border border-[#087A55]/35 bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> 6-Sheet Statutory Excel
          </button>
          {onExportPdf && (
            <button
              type="button"
              onClick={onExportPdf}
              className="h-8 px-3 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#3646C9]" /> Export Filing PDF
            </button>
          )}
        </div>
      </div>
    );
  };

  const stepsToRender = showAllSteps
    ? guidedSteps
    : guidedSteps.filter((s) => s.step === activeStep);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
      {/* Header Strip with Statutory Dates & Readiness Score */}
      <div className="px-3.5 py-3 bg-[#111A36] dark:bg-slate-950 text-white border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <ListChecks className="w-4 h-4 text-emerald-300 shrink-0" />
            <h2 className="text-xs sm:text-sm font-black">
              Interactive Step-by-Step GST Filing Process (Steps 1 → 8)
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-black font-mono">
              Readiness: {guide.passCount || 0}/{guide.totalChecks || 8} ({guide.readinessScorePct || 0}%)
            </span>
          </div>
          <div className="text-[11px] text-slate-300 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono">
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3 text-indigo-300" /> GSTR-1 Due: <strong className="text-white">{dueDates.gstr1DueDate || '11th'}</strong></span>
            <span>2B Auto-Draft: <strong className="text-white">{dueDates.gstr2bGenDate || '14th'}</strong></span>
            <span>GSTR-3B Due: <strong className="text-amber-300">{dueDates.gstr3bDueDate || '20th'}</strong></span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAllSteps((v) => !v)}
          className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{showAllSteps ? 'Switch to Guided Single-Step View' : 'Expand All 8 Steps Together'}</span>
        </button>
      </div>

      {/* Horizontal Scrollable Stepper Navigation Rail */}
      {!showAllSteps && (
        <div className="px-3 py-2 bg-[#EEF2F8] dark:bg-slate-800/80 border-b border-[#CBD5E1] dark:border-slate-700 overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max">
            {guidedSteps.map((st) => {
              const isCur = activeStep === st.step;
              const tone = stepTone(st.status);
              return (
                <button
                  key={st.step}
                  type="button"
                  onClick={() => setActiveStep(st.step)}
                  className={`px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                    isCur
                      ? 'bg-[#3646C9] text-white border-[#3646C9] shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-[#14213D] dark:text-slate-100 border-[#CBD5E1] dark:border-slate-700 hover:border-[#3646C9]'
                  }`}
                >
                  <span className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 ${
                    isCur ? 'bg-white text-[#3646C9]' : tone.dot
                  }`}>
                    {st.step}
                  </span>
                  <div className="leading-tight">
                    <div className="text-[10.5px] font-black whitespace-nowrap">{st.phase}</div>
                    <div className={`text-[9.5px] font-mono whitespace-nowrap ${isCur ? 'text-indigo-100' : 'text-slate-500'}`}>
                      {st.summaryMetric}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Step(s) Guided Canvas */}
      <div className="p-3.5 space-y-4">
        {stepsToRender.map((st) => {
          const tone = stepTone(st.status);
          return (
            <section
              key={st.step}
              className="rounded-2xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs"
            >
              {/* Step Title & Law Tag */}
              <div className="px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-slate-950/60 border-b border-[#E3E8F0] dark:border-slate-800 flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className={`w-7 h-7 rounded-full text-xs font-black flex items-center justify-center shrink-0 mt-0.5 ${tone.dot}`}>
                    {st.step}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-black uppercase text-[#3646C9] dark:text-indigo-400">
                        Step {st.step} of 8 • {st.department}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {st.lawSection}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {st.dueDateLabel}
                      </span>
                    </div>
                    <h3 className="text-sm font-black text-[#14213D] dark:text-slate-100 mt-0.5">
                      {st.title}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{st.subtitle}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${tone.badge}`}>
                    {String(st.status || '').replace(/_/g, ' ')}
                  </span>
                  {st.primaryTab && (
                    <button
                      type="button"
                      onClick={() => {
                        if (st.primaryTab === 'WORKFLOW') {
                          document.getElementById('gst-filing-tracker-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        } else {
                          onSwitchSection?.(st.primaryTab);
                        }
                      }}
                      className="h-7 px-2.5 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <span>{st.primaryActionLabel}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="p-3.5 space-y-3">
                {/* Why It Matters + Action Checklist */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 text-xs">
                  <div className="lg:col-span-5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800 p-2.5 flex items-start gap-2">
                    <Info className="w-4 h-4 text-[#3646C9] dark:text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-[10.5px] font-black uppercase text-[#3646C9] dark:text-indigo-300">Why This Step Matters</div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">{st.whyItMatters}</p>
                    </div>
                  </div>
                  <div className="lg:col-span-7 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800 p-2.5">
                    <div className="text-[10.5px] font-black uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1.5 mb-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#087A55] dark:text-emerald-400" />
                      <span>Accountant Checklist for Step {st.step}</span>
                    </div>
                    <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                      {(st.whatToDo || []).map((item, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <span className="font-mono font-bold text-[#3646C9] dark:text-indigo-400">{idx + 1}.</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Live Step Telemetry & Interactive Data */}
                {renderStepLiveData(st.step)}
              </div>
            </section>
          );
        })}

        {/* Prev / Next Navigation Footer in Single-Step Mode */}
        {!showAllSteps && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={activeStep <= 1}
              onClick={() => setActiveStep((p) => Math.max(1, p - 1))}
              className="h-8.5 px-3.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous Step</span>
            </button>
            <div className="text-[11px] font-mono font-bold text-slate-500">
              Step {activeStep} of {guidedSteps.length}
            </div>
            <button
              type="button"
              disabled={activeStep >= guidedSteps.length}
              onClick={() => setActiveStep((p) => Math.min(guidedSteps.length, p + 1))}
              className="h-8.5 px-3.5 rounded-xl bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Next Step</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
