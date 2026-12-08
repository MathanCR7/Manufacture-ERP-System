import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, Clock, RefreshCw, Plus, Upload,
  ExternalLink, Search, ShieldAlert, ListFilter, Link2, Unlink
} from 'lucide-react';
import { formatINRBank, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';

/**
 * Purchase Register vs GSTR-2B Reconciliation, Manual Linking & 5-Point Discrepancy Inspector.
 */
export default function Gstr2bReconPanel({
  reconData,
  canReview,
  reconciling,
  onOpenAddGstr2b,
  onTriggerImport2b,
  onReconcileAll,
  onOpen2bRegister,
  onOpenManualMatch,
  onUnlinkManualMatch,
}) {
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  const s = reconData?.summary || {};
  const allRows = useMemo(() => reconData?.rows || [], [reconData?.rows]);

  const counts = useMemo(() => {
    const out = { ALL: allRows.length, MATCHED: 0, MANUAL: 0, MISMATCH: 0, MISSING_2B: 0, MISSING_BOOKS: 0, BLOCKED_RCM: 0 };
    for (const r of allRows) {
      if (['MATCHED', 'MATCHED_BANK_VERIFIED', 'IMPORT_BOE_IGST', 'MATCHED_MANUAL', 'MANUAL_MISMATCH_ACCEPTED'].includes(r.reconStatus)) out.MATCHED += 1;
      else if (r.reconStatus === 'GSTIN_MISMATCH' || r.reconStatus === 'AMOUNT_MISMATCH') out.MISMATCH += 1;
      else if (r.reconStatus === 'MISSING_IN_GSTR2B' || r.reconStatus === 'DEFERRED_NEXT_PERIOD') out.MISSING_2B += 1;
      else if (r.reconStatus === 'MISSING_IN_BOOKS') out.MISSING_BOOKS += 1;
      else if (['INELIGIBLE_BLOCKED', 'INELIGIBLE_IN_2B', 'INELIGIBLE_MANUAL', 'RCM_LIABILITY', 'DEBIT_NOTE_REVERSAL'].includes(r.reconStatus)) out.BLOCKED_RCM += 1;
      if (r.manualLink) out.MANUAL += 1;
    }
    return out;
  }, [allRows]);

  const filteredRows = useMemo(() => {
    return allRows.filter((r) => {
      if (statusFilter === 'MATCHED' && !['MATCHED', 'MATCHED_BANK_VERIFIED', 'IMPORT_BOE_IGST', 'MATCHED_MANUAL', 'MANUAL_MISMATCH_ACCEPTED'].includes(r.reconStatus)) return false;
      if (statusFilter === 'MANUAL' && !r.manualLink) return false;
      if (statusFilter === 'MISMATCH' && !['GSTIN_MISMATCH', 'AMOUNT_MISMATCH'].includes(r.reconStatus)) return false;
      if (statusFilter === 'MISSING_2B' && r.reconStatus !== 'MISSING_IN_GSTR2B' && r.reconStatus !== 'DEFERRED_NEXT_PERIOD') return false;
      if (statusFilter === 'MISSING_BOOKS' && r.reconStatus !== 'MISSING_IN_BOOKS') return false;
      if (statusFilter === 'BLOCKED_RCM' && !['INELIGIBLE_BLOCKED', 'INELIGIBLE_IN_2B', 'INELIGIBLE_MANUAL', 'RCM_LIABILITY', 'DEBIT_NOTE_REVERSAL'].includes(r.reconStatus)) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const blob = `${r.invoiceNo} ${r.voucherNo} ${r.partyName} ${r.supplierGstin} ${r.portalGstin} ${r.reconStatus}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, statusFilter, query]);

  const badgeForStatus = (st) => {
    if (st === 'MATCHED_MANUAL' || st === 'MANUAL_MISMATCH_ACCEPTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/30">
          <Link2 className="w-3 h-3" /> {st === 'MANUAL_MISMATCH_ACCEPTED' ? 'Manual (Var. Accepted)' : 'Matched Manually'}
        </span>
      );
    }
    if (st === 'DEFERRED_NEXT_PERIOD') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          <Clock className="w-3 h-3" /> Deferred Next Period
        </span>
      );
    }
    if (['MATCHED', 'MATCHED_BANK_VERIFIED', 'IMPORT_BOE_IGST'].includes(st)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25">
          <CheckCircle2 className="w-3 h-3" /> Matched Eligible
        </span>
      );
    }
    if (st === 'GSTIN_MISMATCH' || st === 'AMOUNT_MISMATCH') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border border-[#8A5300]/30">
          <AlertTriangle className="w-3 h-3" /> {st === 'GSTIN_MISMATCH' ? 'GSTIN Diff' : 'Tax Variance'}
        </span>
      );
    }
    if (st === 'MISSING_IN_GSTR2B') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25">
          <Clock className="w-3 h-3" /> Missing in 2B (Hold 4D)
        </span>
      );
    }
    if (st === 'MISSING_IN_BOOKS') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          In 2B Only
        </span>
      );
    }
    if (st === 'RCM_LIABILITY') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
          RCM 3.1(d)
        </span>
      );
    }
    if (['INELIGIBLE_BLOCKED', 'INELIGIBLE_IN_2B', 'INELIGIBLE_MANUAL', 'DEBIT_NOTE_REVERSAL'].includes(st)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          {st === 'INELIGIBLE_MANUAL' ? 'Ineligible (Manual)' : 'Blocked / Reversal'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
        No GST / Unreg
      </span>
    );
  };

  const renderInstallmentCell = (inst) => {
    if (!inst) return <span className="text-[10px] text-slate-400">—</span>;
    return (
      <div className="space-y-0.5 text-[10.5px] font-mono">
        <div className="flex items-center justify-between gap-1">
          <span className={`font-bold ${
            inst.paymentStatus === 'PAID'
              ? 'text-[#087A55] dark:text-emerald-400'
              : inst.paymentStatus === 'PARTIAL'
                ? 'text-[#3646C9] dark:text-indigo-300'
                : 'text-[#B4232F] dark:text-rose-400'
          }`}>
            {inst.paymentStatus} {inst.installmentCount > 1 ? `(${inst.installmentCount})` : ''}
          </span>
          <span className="text-slate-500">{inst.paidPercent}%</span>
        </div>
        {inst.balanceDue > 0 && (
          <div className="text-[10px] text-[#B4232F] dark:text-rose-400">Due: {formatINRBank(inst.balanceDue)}</div>
        )}
        {inst.rule37Risk === 'OVERDUE_180D' && (
          <div className="text-[9.5px] font-sans font-bold text-[#B4232F] dark:text-rose-300">&gt;180d Rule 37 Risk!</div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Purchase Register vs GSTR-2B Difference Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#111A36] dark:bg-slate-800 text-white flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs sm:text-sm font-black">
              Purchase Register vs GSTR-2B Reconciliation &amp; ITC Discrepancy Audit
            </h2>
            <p className="text-[11px] text-slate-300">
              Compares ERP Purchases, Expenses &amp; Assets against Portal GSTR-2B (Cut-off 14th of following month)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canReview && (
              <>
                <button
                  type="button"
                  onClick={onTriggerImport2b}
                  className="h-7 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import 2B File</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAddGstr2b}
                  className="h-7 px-2.5 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add GSTR-2B</span>
                </button>
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={onReconcileAll}
                  className="h-7 px-2.5 rounded-lg bg-[#3646C9] hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reconciling ? 'animate-spin' : ''}`} />
                  <span>Auto Cross-Match</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpen2bRegister}
              className="h-7 px-2.5 rounded-lg bg-white text-[#111A36] hover:bg-slate-100 text-[11px] font-black cursor-pointer"
            >
              Manage 2B CRUD
            </button>
          </div>
        </div>

        {/* Reconciliation Variance Summary Matrix */}
        <div className="p-3 grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-3">
            <div className="text-[10.5px] font-bold uppercase text-slate-500">Purchase Register (ERP Books)</div>
            <div className="text-lg font-black font-mono text-[#14213D] dark:text-slate-100 mt-0.5">
              {formatINRBank(s.booksTotalGst)}
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 flex flex-wrap gap-x-3">
              <span>CGST: {formatINRBank(s.booksCgst)}</span>
              <span>SGST: {formatINRBank(s.booksSgst)}</span>
              <span>IGST: {formatINRBank(s.booksIgst)}</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 p-3">
            <div className="text-[10.5px] font-bold uppercase text-[#087A55] dark:text-emerald-400">GSTR-2B Statement (GST Portal)</div>
            <div className="text-lg font-black font-mono text-[#087A55] dark:text-emerald-400 mt-0.5">
              {formatINRBank(s.gstr2bTotalGst)}
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-1 flex flex-wrap gap-x-3">
              <span>CGST: {formatINRBank(s.gstr2bCgst)}</span>
              <span>SGST: {formatINRBank(s.gstr2bSgst)}</span>
              <span>IGST: {formatINRBank(s.gstr2bIgst)}</span>
            </div>
          </div>

          <div className={`rounded-xl border p-3 ${
            Math.abs(s.gstDifference || 0) > 1
              ? 'border-[#B4232F]/40 bg-[#FDECEC]/60 dark:bg-rose-950/25'
              : 'border-[#087A55]/30 bg-[#E6F5EF]/60 dark:bg-emerald-950/20'
          }`}>
            <div className="text-[10.5px] font-bold uppercase text-[#B4232F] dark:text-rose-400">
              Difference (Books - GSTR-2B)
            </div>
            <div className="text-lg font-black font-mono text-[#B4232F] dark:text-rose-400 mt-0.5">
              {formatINRBank(s.gstDifference)}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
              Eligible in 4(A)(5): <strong className="font-mono text-[#087A55] dark:text-emerald-400">{formatINRBank(s.matchedEligibleGst)}</strong> • Held in 4(D)(2): <strong className="font-mono text-[#B4232F] dark:text-rose-400">{formatINRBank(s.missingIn2bGst)}</strong>
            </div>
          </div>
        </div>

        {/* Accountant 5-Point Discrepancy Protocol Alert */}
        {s.doNotClaimWarning && (
          <div className="mx-3 mb-3 p-3 rounded-xl bg-[#FEF4E6] dark:bg-amber-950/35 border border-[#8A5300]/30 dark:border-amber-500/30 text-xs text-[#8A5300] dark:text-amber-200 space-y-1.5">
            <div className="font-black flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                Action Required: Do NOT claim missing {formatINRBank(s.missingIn2bGst)} merely because purchase invoices exist!
              </span>
            </div>
            <div className="text-[11px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-1.5 text-slate-700 dark:text-slate-300">
              <div className="bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded">1. Check Supplier GSTIN validity &amp; checksum</div>
              <div className="bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded">2. Confirm supplier uploaded invoice in GSTR-1</div>
              <div className="bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded">3. Verify exact Invoice No &amp; Invoice Date</div>
              <div className="bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded">4. Check for Credit Note / Amendment / IMS</div>
              <div className="bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded">5. Verify legal Sec 16 &amp; Sec 17(5) eligibility</div>
            </div>
          </div>
        )}
      </div>

      {/* Filter Bar + Invoice-by-Invoice Discrepancy List */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <ListFilter className="w-3.5 h-3.5 text-slate-500 mr-0.5" />
            {[
              { id: 'ALL', label: `All (${counts.ALL})` },
              { id: 'MATCHED', label: `Matched (${counts.MATCHED})` },
              { id: 'MANUAL', label: `Manual Linked (${counts.MANUAL})` },
              { id: 'MISMATCH', label: `Mismatch (${counts.MISMATCH})` },
              { id: 'MISSING_2B', label: `Missing in 2B (${counts.MISSING_2B})` },
              { id: 'MISSING_BOOKS', label: `In 2B Only (${counts.MISSING_BOOKS})` },
              { id: 'BLOCKED_RCM', label: `Blocked / RCM (${counts.BLOCKED_RCM})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#3646C9] text-white border-[#3646C9]'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter invoice, supplier, GSTIN..."
              className="w-full h-7.5 pl-8 pr-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        {/* Mobile Cards (< lg) */}
        <div className="lg:hidden divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[60vh] overflow-y-auto">
          {filteredRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No purchase / GSTR-2B reconciliation records match filter.</div>
          ) : (
            filteredRows.slice(0, 80).map((r) => (
              <div key={r.id} className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-xs text-[#14213D] dark:text-slate-100">{r.invoiceNo || r.voucherNo}</div>
                    <div className="text-xs font-semibold truncate">{r.partyName}</div>
                    <div className="text-[10.5px] font-mono text-slate-500">
                      {formatBankDisplayDate(r.invoiceDate)} • GSTIN: {r.supplierGstin || r.portalGstin || 'Missing'}
                    </div>
                  </div>
                  {badgeForStatus(r.reconStatus)}
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F4F6FA] dark:bg-slate-800/70 p-2 text-[11px] font-mono tabular-nums">
                  <div><span className="block text-[9px] font-sans text-slate-400 uppercase">Books GST</span><strong>{formatINRBank(r.booksTotalGst)}</strong></div>
                  <div><span className="block text-[9px] font-sans text-slate-400 uppercase">2B GST</span><strong className="text-[#087A55] dark:text-emerald-400">{formatINRBank(r.gstr2bTotalGst)}</strong></div>
                  <div className="text-right"><span className="block text-[9px] font-sans text-slate-400 uppercase">Diff</span><strong className="text-[#B4232F] dark:text-rose-400">{formatINRBank(r.gstDifference)}</strong></div>
                </div>
                {r.investigationReasons.length > 0 && (
                  <div className="text-[10.5px] text-[#8A5300] dark:text-amber-300 bg-[#FEF4E6]/70 dark:bg-amber-950/30 px-2 py-1 rounded">
                    {r.investigationReasons.join(' | ')}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div>{renderInstallmentCell(r.installmentMeta)}</div>
                  {canReview && (
                    <div className="flex items-center gap-1.5">
                      {r.manualLink && (
                        <button
                          type="button"
                          onClick={() => onUnlinkManualMatch?.(r.sourceType, r.sourceId)}
                          className="h-7 px-2 rounded-lg bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-300 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Unlink className="w-3 h-3" /> Unlink
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenManualMatch?.(r)}
                        className="h-7 px-2.5 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Link2 className="w-3 h-3" /> {r.manualLink ? 'Edit Match' : 'Manual Match'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto max-h-[58vh]">
          <table className="w-full text-left border-collapse min-w-[1200px]">
            <thead className="sticky top-0 bg-[#EEF2F8] dark:bg-slate-800 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100 border-b border-[#CBD5E1] dark:border-slate-700">
              <tr>
                <th className="py-2 px-2.5">Invoice / Voucher</th>
                <th className="py-2 px-2">Date</th>
                <th className="py-2 px-2.5">Supplier &amp; GSTIN</th>
                <th className="py-2 px-2 text-right">Books GST</th>
                <th className="py-2 px-2 text-right">GSTR-2B GST</th>
                <th className="py-2 px-2 text-right">Difference</th>
                <th className="py-2 px-2">Installments / Due</th>
                <th className="py-2 px-2 text-center">Recon Status</th>
                <th className="py-2 px-2.5">Accountant Investigation Findings</th>
                <th className="py-2 px-2.5 text-center">Manual Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
              {filteredRows.length === 0 ? (
                <tr><td colSpan={10} className="py-8 text-center text-slate-400">No reconciliation rows match this filter.</td></tr>
              ) : (
                filteredRows.slice(0, 150).map((r) => (
                  <tr key={r.id} className="hover:bg-[#F3F6FB] dark:hover:bg-slate-800/40">
                    <td className="py-1.5 px-2.5 font-mono font-bold">
                      <button
                        type="button"
                        onClick={() => r.drilldownPath && navigate(r.drilldownPath)}
                        className="text-[#3646C9] dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{r.invoiceNo || r.voucherNo}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                      <div className="text-[10px] text-slate-400 font-normal">{r.sourceType}</div>
                    </td>
                    <td className="py-1.5 px-2 font-mono whitespace-nowrap">{formatBankDisplayDate(r.invoiceDate)}</td>
                    <td className="py-1.5 px-2.5">
                      <div className="font-semibold max-w-[200px] truncate">{r.partyName}</div>
                      <div className="font-mono text-[10.5px] text-slate-500">
                        Books: {r.supplierGstin || '—'} {r.portalGstin && r.portalGstin !== r.supplierGstin ? `| 2B: ${r.portalGstin}` : ''}
                      </div>
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums">{formatINRBank(r.booksTotalGst)}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400">{formatINRBank(r.gstr2bTotalGst)}</td>
                    <td className={`py-1.5 px-2 text-right font-mono tabular-nums font-bold ${
                      Math.abs(r.gstDifference) > 1 ? 'text-[#B4232F] dark:text-rose-400' : 'text-slate-500'
                    }`}>
                      {formatINRBank(r.gstDifference)}
                    </td>
                    <td className="py-1.5 px-2 whitespace-nowrap">{renderInstallmentCell(r.installmentMeta)}</td>
                    <td className="py-1.5 px-2 text-center whitespace-nowrap">{badgeForStatus(r.reconStatus)}</td>
                    <td className="py-1.5 px-2.5 text-[11px]">
                      {r.investigationReasons.length > 0 ? (
                        <ul className="space-y-0.5 text-[#8A5300] dark:text-amber-300">
                          {r.investigationReasons.map((msg, idx) => <li key={idx}>• {msg}</li>)}
                        </ul>
                      ) : (
                        <span className="text-[#087A55] dark:text-emerald-400 font-semibold">
                          {r.itcEligibleIn3B ? '✓ Verified eligible ITC' : 'No ITC applicable'}
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                      {canReview ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenManualMatch?.(r)}
                            className="h-7 px-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Manually link to Portal GSTR-2B or set override disposition"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>{r.manualLink ? 'Edit' : 'Match'}</span>
                          </button>
                          {r.manualLink && (
                            <button
                              type="button"
                              onClick={() => onUnlinkManualMatch?.(r.sourceType, r.sourceId)}
                              className="p-1.5 rounded-lg bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-300 cursor-pointer"
                              title="Remove manual link"
                            >
                              <Unlink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
