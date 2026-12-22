import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2, AlertTriangle, Clock, ArrowRight, ShieldCheck,
  FileJson, Download, Save, Loader2, ExternalLink, Layers, BookOpen
} from 'lucide-react';
import { formatINRBank } from '../bank-statement/bankStatementHelpers';
import GstStepByStepGuide from './GstStepByStepGuide';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Displays the interactive Step-by-Step Guided GST Filing Process,
 * complete 8-step Manufacturing GST Accountant Workflow,
 * the 11-concept Official GST Method Coverage Matrix (showing what is covered / pending),
 * and interactive Period Policy & Filing Status Controls (Perpetual vs Periodic, Strict GSTR-2B vs Provisional, Opening Credit).
 */
export default function GstWorkflowOverviewPanel({
  complianceData,
  loading,
  canReview,
  savingState,
  reconciling2B,
  onSavePeriodState,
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
  const navigate = useNavigate();

  const state = complianceData?.periodState || {};
  const steps = complianceData?.workflowSteps || [];
  const coverage = complianceData?.coverageMatrix || [];
  const gstr1Sum = complianceData?.gstr1?.summary || {};
  const reconSum = complianceData?.gstr2bRecon?.summary || {};
  const t61 = complianceData?.gstr3b?.table61?.totals || {};
  const cashLed = complianceData?.electronicLedgers?.cashLedger || {};

  const [invMode, setInvMode] = useState(state.inventoryAccountingMode || 'PERPETUAL');
  const [itcMode, setItcMode] = useState(state.itcClaimMode || 'STRICT_GSTR2B');
  const [openIgst, setOpenIgst] = useState(String(state.openingIgstItc ?? 0));
  const [openCgst, setOpenCgst] = useState(String(state.openingCgstItc ?? 0));
  const [openSgst, setOpenSgst] = useState(String(state.openingSgstItc ?? 0));
  const [g1Status, setG1Status] = useState(state.gstr1Status || 'DRAFT');
  const [g1Arn, setG1Arn] = useState(state.gstr1Arn || '');
  const [g3Status, setG3Status] = useState(state.gstr3bStatus || 'DRAFT');
  const [g3Arn, setG3Arn] = useState(state.gstr3bArn || '');

  const handleSaveConfig = (e) => {
    e.preventDefault();
    onSavePeriodState?.({
      inventoryAccountingMode: invMode,
      itcClaimMode: itcMode,
      openingIgstItc: Number(openIgst || 0),
      openingCgstItc: Number(openCgst || 0),
      openingSgstItc: Number(openSgst || 0),
      gstr1Status: g1Status,
      gstr1Arn: g1Arn,
      gstr3bStatus: g3Status,
      gstr3bArn: g3Arn,
    });
  };

  const statusPill = (status) => {
    const s = String(status || '').toUpperCase();
    if (s === 'COMPLETE' || s === 'FILED' || s === 'READY') {
      return 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border-[#087A55]/25 dark:border-emerald-500/30';
    }
    if (s === 'ATTENTION' || s === 'ACTION_NEEDED') {
      return 'bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border-[#8A5300]/25 dark:border-amber-500/30';
    }
    return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  };

  if (loading && !complianceData) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 p-10 text-center">
        <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#3646C9] dark:text-indigo-400" />
        <p className="mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          Computing GSTR-1, GSTR-2B Reconciliation, GSTR-3B Set-Off &amp; Electronic Ledgers...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Executive Statutory Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => onSwitchSection?.('GSTR1')}
          className="text-left bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 hover:border-[#3646C9] px-3 py-2.5 transition-colors cursor-pointer"
        >
          <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400">GSTR-1 Output GST</div>
          <div className="text-base font-black text-[#14213D] dark:text-slate-100 font-mono tabular-nums mt-0.5 truncate">
            {formatINRBank(gstr1Sum.netTotalTax)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {gstr1Sum.totalOutwardCount || 0} outward docs
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchSection?.('GSTR2B_RECON')}
          className="text-left bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 hover:border-[#087A55] px-3 py-2.5 transition-colors cursor-pointer"
        >
          <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">Purchase Reg GST</div>
          <div className="text-base font-black text-[#14213D] dark:text-slate-100 font-mono tabular-nums mt-0.5 truncate">
            {formatINRBank(reconSum.booksTotalGst)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {reconSum.booksCount || 0} purchase/exp docs
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchSection?.('GSTR2B_RECON')}
          className="text-left bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 hover:border-[#087A55] px-3 py-2.5 transition-colors cursor-pointer"
        >
          <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">GSTR-2B Portal ITC</div>
          <div className="text-base font-black text-[#087A55] dark:text-emerald-400 font-mono tabular-nums mt-0.5 truncate">
            {formatINRBank(reconSum.gstr2bTotalGst)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            Diff: {formatINRBank(reconSum.gstDifference)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchSection?.('GSTR3B')}
          className="text-left bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 hover:border-[#3646C9] px-3 py-2.5 transition-colors cursor-pointer"
        >
          <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">4(C) Net Claimable ITC</div>
          <div className="text-base font-black text-[#087A55] dark:text-emerald-400 font-mono tabular-nums mt-0.5 truncate">
            {formatINRBank(complianceData?.gstr3b?.table4?.C?.total)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {itcMode === 'STRICT_GSTR2B' ? 'Strict GSTR-2B Mode' : 'Provisional Books'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchSection?.('GSTR3B')}
          className="text-left bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 hover:border-[#B4232F] px-3 py-2.5 transition-colors cursor-pointer"
        >
          <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">6.1 Net Cash Payable</div>
          <div className="text-base font-black text-[#B4232F] dark:text-rose-400 font-mono tabular-nums mt-0.5 truncate">
            {formatINRBank(t61.totalCashPayable)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            Offset by ITC: {formatINRBank(t61.itcUtilized)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onSwitchSection?.('LEDGERS')}
          className="text-left bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 hover:border-[#3646C9] px-3 py-2.5 transition-colors cursor-pointer"
        >
          <div className="text-[10px] font-bold uppercase text-[#8A5300] dark:text-amber-300">C/F Credit &amp; Cash Gap</div>
          <div className="text-base font-black text-[#14213D] dark:text-slate-100 font-mono tabular-nums mt-0.5 truncate">
            {formatINRBank(t61.closingCarryForwardItc)}
          </div>
          <div className="text-[10px] text-[#B4232F] dark:text-rose-400 font-semibold truncate">
            Challan Due: {formatINRBank(cashLed.netCashChallanShortfall)}
          </div>
        </button>
      </div>

      {/* Warning for Open Un-Invoiced Sales Orders or Missing 2B */}
      {gstr1Sum.openSalesOrdersCount > 0 && (
        <div className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#14213D] dark:text-slate-100">
            <Clock className="w-4 h-4 text-[#3646C9] dark:text-indigo-400 shrink-0" />
            <span>
              <strong>{gstr1Sum.openSalesOrdersCount} un-invoiced Sales Order(s)</strong> worth{' '}
              <strong className="font-mono">{formatINRBank(gstr1Sum.openSalesOrdersValue)}</strong> are excluded from GSTR-1 / 3B until converted into Tax Invoices.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/sales/list')}
            className="text-[11px] font-bold text-[#3646C9] dark:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Open Sales Orders</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Interactive Guided Step-by-Step GST Filing Process (Steps 1 -> 8 with Live Data) */}
      <GstStepByStepGuide
        complianceData={complianceData}
        canReview={canReview}
        reconciling2B={reconciling2B}
        onSwitchSection={onSwitchSection}
        onTriggerImport2b={onTriggerImport2b}
        onOpenAddGstr2b={onOpenAddGstr2b}
        onReconcileAll={onReconcileAll}
        onOpenManualMatch={onOpenManualMatch}
        onDownloadGstr1Json={onDownloadGstr1Json}
        onDownloadGstr3bJson={onDownloadGstr3bJson}
        onDownloadComplianceExcel={onDownloadComplianceExcel}
        onExportPdf={onExportPdf}
      />

      {/* 8-Step End-to-End GST Department Workflow */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#3646C9] dark:text-indigo-400" />
            <h2 className="text-xs font-black uppercase tracking-wide text-[#14213D] dark:text-slate-100">
              Complete 8-Step GST Filing &amp; Accounting Workflow (Live ERP Telemetry)
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onDownloadGstr1Json}
              className="h-7 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-[#14213D] dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400" />
              <span>GSTR-1 JSON</span>
            </button>
            <button
              type="button"
              onClick={onDownloadGstr3bJson}
              className="h-7 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-[#14213D] dark:text-slate-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5 text-[#087A55] dark:text-emerald-400" />
              <span>GSTR-3B JSON</span>
            </button>
            <button
              type="button"
              onClick={onDownloadComplianceExcel}
              className="h-7 px-2.5 rounded-lg bg-[#087A55] hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Statutory Returns Excel</span>
            </button>
          </div>
        </div>

        <div className="p-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {steps.map((st) => (
            <button
              key={st.step}
              type="button"
              onClick={() => onSwitchSection?.(st.tabTarget)}
              className="text-left rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 hover:border-[#3646C9] dark:hover:border-indigo-500 p-2.5 transition-all cursor-pointer group flex flex-col justify-between gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-5 h-5 rounded-full bg-[#111A36] dark:bg-indigo-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
                    {st.step}
                  </span>
                  <span className="text-[10.5px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">
                    {st.department}
                  </span>
                </div>
                <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border uppercase shrink-0 ${statusPill(st.status)}`}>
                  {String(st.status || '').replace(/_/g, ' ')}
                </span>
              </div>
              <div>
                <div className="text-xs font-extrabold text-[#14213D] dark:text-slate-100 leading-snug">
                  {st.title}
                </div>
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-1 flex items-center justify-between gap-1">
                  <span className="truncate">{st.metric}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Period Accounting Policy & Return Filing Status Form + 11-Method Coverage Checklist */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Coverage Audit Matrix (7 cols on XL) */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
          <div className="px-3.5 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#087A55] dark:text-emerald-400" />
              <h3 className="text-xs font-black uppercase tracking-wide text-[#14213D] dark:text-slate-100">
                Statutory GST Method Coverage Audit (All 11 Modules Active)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => navigate('/finance/gst-ledger')}
              className="text-[11px] font-bold text-[#3646C9] dark:text-indigo-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Rate Ledger</span>
            </button>
          </div>

          <div className="divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[420px] overflow-y-auto">
            {coverage.map((item) => (
              <div
                key={item.key}
                className="px-3.5 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 hover:bg-[#F3F6FB] dark:hover:bg-slate-800/50 text-xs"
              >
                <div className="min-w-0 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#087A55] dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-bold text-[#14213D] dark:text-slate-100">{item.concept}</div>
                    <div className="text-[10.5px] text-slate-500 dark:text-slate-400">{item.source}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-6 sm:ml-0">
                  <span className="font-mono font-bold text-[11px] text-[#14213D] dark:text-slate-100 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                    {item.value}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSwitchSection?.(item.tab)}
                    className="px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900 text-[#3646C9] dark:text-indigo-300 text-[10.5px] font-bold cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Accounting Policy, Opening ITC & Return Filing Status Form (5 cols on XL) */}
        <form
          id="gst-filing-tracker-form"
          onSubmit={handleSaveConfig}
          className="xl:col-span-5 bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs flex flex-col justify-between"
        >
          <div className="px-3.5 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95">
            <h3 className="text-xs font-black uppercase tracking-wide text-[#14213D] dark:text-slate-100">
              Accounting Policy, Opening Credit &amp; Filing Tracker
            </h3>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
              Period: {state.month === 'ALL' ? 'All Months' : state.month} • FY {state.finYear || 'ALL'}
            </p>
          </div>

          <div className="p-3.5 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Inventory Accounting Policy
                </label>
                <SearchableSelect
                  disabled={!canReview}
                  value={invMode}
                  onChange={(e) => setInvMode(e.target.value)}
                  className="w-full h-8.5 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-xs"
                >
                  <option value="PERPETUAL">Perpetual (Dr Raw Material Inventory A/c)</option>
                  <option value="PERIODIC">Periodic (Dr Raw Material Purchase A/c)</option>
                </SearchableSelect>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Prevents recording both Inventory &amp; Purchase A/c twice.
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  GSTR-3B ITC Claim Mode
                </label>
                <SearchableSelect
                  disabled={!canReview}
                  value={itcMode}
                  onChange={(e) => setItcMode(e.target.value)}
                  className="w-full h-8.5 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-xs"
                >
                  <option value="STRICT_GSTR2B">Strict GSTR-2B Verified Only (Law Compliant)</option>
                  <option value="BOOKS_PROVISIONAL">Provisional Books Simulation (Preview Only)</option>
                </SearchableSelect>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Strict mode holds missing-in-2B tax in Table 4(D)(2).
                </p>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                Opening Electronic Credit Ledger Balance (₹)
              </label>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <span className="block text-[10px] text-slate-400 mb-0.5">IGST Opening</span>
                  <input
                    disabled={!canReview}
                    type="number"
                    step="0.01"
                    min="0"
                    value={openIgst}
                    onChange={(e) => setOpenIgst(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 font-mono text-right dark:bg-slate-950"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400 mb-0.5">CGST Opening</span>
                  <input
                    disabled={!canReview}
                    type="number"
                    step="0.01"
                    min="0"
                    value={openCgst}
                    onChange={(e) => setOpenCgst(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 font-mono text-right dark:bg-slate-950"
                  />
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400 mb-0.5">SGST Opening</span>
                  <input
                    disabled={!canReview}
                    type="number"
                    step="0.01"
                    min="0"
                    value={openSgst}
                    onChange={(e) => setOpenSgst(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 font-mono text-right dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-[#E3E8F0] dark:border-slate-800">
              <div className="space-y-1.5">
                <label className="block font-bold text-slate-600 dark:text-slate-300">GSTR-1 Return Status</label>
                <SearchableSelect
                  disabled={!canReview}
                  value={g1Status}
                  onChange={(e) => setG1Status(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                >
                  <option value="DRAFT">Draft / Working Paper</option>
                  <option value="VERIFIED">Accountant Verified</option>
                  <option value="FILED">Filed on GST Portal</option>
                </SearchableSelect>
                <input
                  disabled={!canReview}
                  type="text"
                  value={g1Arn}
                  onChange={(e) => setG1Arn(e.target.value)}
                  placeholder="GSTR-1 ARN (e.g. AA331226...)"
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 font-mono text-[11px] dark:bg-slate-950"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-600 dark:text-slate-300">GSTR-3B Return Status</label>
                <SearchableSelect
                  disabled={!canReview}
                  value={g3Status}
                  onChange={(e) => setG3Status(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                >
                  <option value="DRAFT">Draft / Working Paper</option>
                  <option value="VERIFIED">Accountant Verified</option>
                  <option value="FILED">Filed &amp; Offset Paid</option>
                </SearchableSelect>
                <input
                  disabled={!canReview}
                  type="text"
                  value={g3Arn}
                  onChange={(e) => setG3Arn(e.target.value)}
                  placeholder="GSTR-3B ARN (e.g. AA331226...)"
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 font-mono text-[11px] dark:bg-slate-950"
                />
              </div>
            </div>

            {itcMode === 'BOOKS_PROVISIONAL' && reconSum.missingIn2bGst > 0 && (
              <div className="p-2 rounded-lg bg-[#FEF4E6] dark:bg-amber-500/15 border border-[#8A5300]/25 text-[#8A5300] dark:text-amber-300 text-[11px] font-semibold flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Provisional preview includes {formatINRBank(reconSum.missingIn2bGst)} not yet in GSTR-2B. Switch to Strict GSTR-2B before filing.
                </span>
              </div>
            )}
          </div>

          {canReview && (
            <div className="px-3.5 py-2.5 border-t border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 flex justify-end">
              <button
                type="submit"
                disabled={savingState}
                className="h-8 px-3.5 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {savingState ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Apply &amp; Save Period Policy</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
