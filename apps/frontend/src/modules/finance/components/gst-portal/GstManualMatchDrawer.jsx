import { useMemo, useState } from 'react';
import {
  X, Search, CheckCircle2, AlertTriangle, Link2, Unlink,
  Clock, ShieldAlert, Loader2, ArrowLeftRight
} from 'lucide-react';
import { formatINRBank, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';

/**
 * Right Slide-Over SAP/Tally Manual GSTR-2B Reconciliation Drawer.
 * Works bidirectionally:
 *  - From an ERP Purchase/Expense row -> search & link to any Portal GSTR-2B invoice (or Defer / Mark Ineligible).
 *  - From a Portal-Only GSTR-2B row -> search & pair to an unmatched ERP Purchase/Expense row.
 */
export default function GstManualMatchDrawer({
  targetRow,
  portalCandidates = [],
  bookPurchaseRows = [],
  saving = false,
  error = '',
  onClose,
  onSaveMatch,
  onRemoveMatch,
}) {
  const isPortalSideStart = targetRow?.sourceType === 'GSTR2B_PORTAL_ONLY';
  const existingAction = targetRow?.manualLink?.action || 'MANUAL_MATCH';

  const [matchAction, setMatchAction] = useState(existingAction);
  const [selectedPortalId, setSelectedPortalId] = useState(
    targetRow?.manualLink?.gstr2bEntryId || targetRow?.portalEntryId || ''
  );
  const [selectedBookKey, setSelectedBookKey] = useState('');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [notes, setNotes] = useState(targetRow?.manualLink?.notes || '');

  // Ranked candidate Portal GSTR-2B rows (when matching from ERP Books side)
  const rankedPortalCandidates = useMemo(() => {
    if (isPortalSideStart || !targetRow) return [];
    const partyLower = String(targetRow.partyName || '').toLowerCase();
    const gstinUpper = String(targetRow.supplierGstin || '').toUpperCase();
    const booksGst = Number(targetRow.booksTotalGst || 0);
    const q = candidateSearch.trim().toLowerCase();

    return [...portalCandidates]
      .filter((p) => {
        if (!q) return true;
        return `${p.invoiceNo} ${p.supplierName} ${p.supplierGstin} ${p.totalTax} ${p.returnPeriod}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        // Score closeness: same GSTIN, unmatched first, same supplier words, close tax amount
        const score = (p) => {
          let s = 0;
          if (!p.alreadyMatched) s += 50;
          if (gstinUpper && p.supplierGstin === gstinUpper) s += 120;
          if (partyLower && p.supplierName.toLowerCase().includes(partyLower.slice(0, 6))) s += 40;
          if (booksGst > 0 && Math.abs(p.totalTax - booksGst) <= 2) s += 80;
          else if (booksGst > 0) s += Math.max(0, 30 - Math.abs(p.totalTax - booksGst) / 100);
          if (String(p.id) === String(selectedPortalId)) s += 200;
          return s;
        };
        return score(b) - score(a);
      });
  }, [isPortalSideStart, targetRow, portalCandidates, candidateSearch, selectedPortalId]);

  // Ranked candidate ERP Book rows (when starting from Portal-Only 2B row)
  const rankedBookCandidates = useMemo(() => {
    if (!isPortalSideStart || !targetRow) return [];
    const q = candidateSearch.trim().toLowerCase();
    const portalGst = Number(targetRow.gstr2bTotalGst || 0);
    const gstinUpper = String(targetRow.portalGstin || '').toUpperCase();

    return [...bookPurchaseRows]
      .filter((r) => r.sourceType !== 'GSTR2B_PORTAL_ONLY')
      .filter((r) => {
        if (!q) return true;
        return `${r.invoiceNo} ${r.voucherNo} ${r.partyName} ${r.supplierGstin} ${r.booksTotalGst}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const score = (r) => {
          let s = 0;
          if (!r.portalEntryId) s += 60;
          if (gstinUpper && r.supplierGstin === gstinUpper) s += 120;
          if (portalGst > 0 && Math.abs(r.booksTotalGst - portalGst) <= 2) s += 80;
          return s;
        };
        return score(b) - score(a);
      });
  }, [isPortalSideStart, targetRow, bookPurchaseRows, candidateSearch]);

  if (!targetRow) return null;

  const selectedPortalObj = isPortalSideStart
    ? {
        id: targetRow.sourceId,
        invoiceNo: targetRow.invoiceNo,
        invoiceDate: targetRow.invoiceDate,
        supplierName: targetRow.partyName,
        supplierGstin: targetRow.portalGstin,
        taxable: targetRow.gstr2bTaxable,
        cgst: targetRow.gstr2bCgst,
        sgst: targetRow.gstr2bSgst,
        igst: targetRow.gstr2bIgst,
        totalTax: targetRow.gstr2bTotalGst,
      }
    : portalCandidates.find((p) => String(p.id) === String(selectedPortalId)) || null;

  const selectedBookObj = isPortalSideStart
    ? (bookPurchaseRows.find((r) => `${r.sourceType}|${r.sourceId}` === selectedBookKey) || null)
    : targetRow;

  const booksTax = Number(selectedBookObj?.booksTotalGst || 0);
  const portalTax = Number(selectedPortalObj?.totalTax || 0);
  const previewDiff = Number((booksTax - portalTax).toFixed(2));

  const needsPortalSelection = !isPortalSideStart && (matchAction === 'MANUAL_MATCH' || matchAction === 'FORCE_MISMATCH_ACCEPT');
  const canSubmit = isPortalSideStart
    ? Boolean(selectedBookObj)
    : (needsPortalSelection ? Boolean(selectedPortalObj) : true);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit || saving) return;
    if (isPortalSideStart && selectedBookObj) {
      onSaveMatch?.({
        sourceType: selectedBookObj.sourceType,
        sourceId: selectedBookObj.sourceId,
        erpInvoiceNo: selectedBookObj.invoiceNo || selectedBookObj.voucherNo,
        gstr2bEntryId: targetRow.sourceId,
        matchAction: Math.abs(previewDiff) > 1 ? 'FORCE_MISMATCH_ACCEPT' : 'MANUAL_MATCH',
        notes: notes || `Manually linked to Portal GSTR-2B invoice ${targetRow.invoiceNo}`,
      });
      return;
    }
    onSaveMatch?.({
      sourceType: targetRow.sourceType,
      sourceId: targetRow.sourceId,
      erpInvoiceNo: targetRow.invoiceNo || targetRow.voucherNo,
      gstr2bEntryId: needsPortalSelection ? selectedPortalObj?.id : null,
      matchAction,
      notes,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-2xs flex justify-end"
      onClick={() => !saving && onClose?.()}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-[#CBD5E1] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <header className="px-4 py-3 bg-[#111A36] dark:bg-slate-950 text-white border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-emerald-300 shrink-0" />
              <h3 className="text-sm font-black truncate">
                Manual GSTR-2B Reconciliation &amp; Override
              </h3>
            </div>
            <p className="text-[11px] text-slate-300 truncate mt-0.5">
              {isPortalSideStart
                ? `Link GSTR-2B Invoice ${targetRow.invoiceNo} to ERP Purchase PO / Expense`
                : `Reconcile Books Doc ${targetRow.invoiceNo || targetRow.voucherNo} (${targetRow.partyName})`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
            aria-label="Close manual match drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
            {error && (
              <div className="p-2.5 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 text-[#B4232F] dark:text-rose-300 font-semibold">
                {error}
              </div>
            )}

            {/* Side-by-Side Comparison Preview Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/60 p-3 space-y-1">
                <div className="text-[10px] font-black uppercase text-[#3646C9] dark:text-indigo-400">
                  ERP Books Record
                </div>
                {selectedBookObj ? (
                  <>
                    <div className="font-mono font-black text-xs text-[#14213D] dark:text-slate-100">
                      {selectedBookObj.invoiceNo || selectedBookObj.voucherNo}
                    </div>
                    <div className="font-semibold truncate">{selectedBookObj.partyName}</div>
                    <div className="font-mono text-[10.5px] text-slate-500">
                      {formatBankDisplayDate(selectedBookObj.invoiceDate)} • GSTIN: {selectedBookObj.supplierGstin || 'Missing'}
                    </div>
                    <div className="pt-1 flex items-center justify-between font-mono font-bold text-[#14213D] dark:text-slate-100 border-t border-[#E3E8F0] dark:border-slate-800">
                      <span>Taxable: {formatINRBank(selectedBookObj.booksTaxable)}</span>
                      <span>GST: {formatINRBank(selectedBookObj.booksTotalGst)}</span>
                    </div>
                  </>
                ) : (
                  <div className="text-slate-400 py-3 italic">Select an ERP Purchase / Expense below...</div>
                )}
              </div>

              <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/60 p-3 space-y-1">
                <div className="text-[10px] font-black uppercase text-[#087A55] dark:text-emerald-400">
                  Portal GSTR-2B Record
                </div>
                {selectedPortalObj ? (
                  <>
                    <div className="font-mono font-black text-xs text-[#14213D] dark:text-slate-100">
                      {selectedPortalObj.invoiceNo}
                    </div>
                    <div className="font-semibold truncate">{selectedPortalObj.supplierName || 'Vendor Name Empty'}</div>
                    <div className="font-mono text-[10.5px] text-slate-500">
                      {formatBankDisplayDate(selectedPortalObj.invoiceDate)} • GSTIN: {selectedPortalObj.supplierGstin}
                    </div>
                    <div className="pt-1 flex items-center justify-between font-mono font-bold text-[#087A55] dark:text-emerald-400 border-t border-[#E3E8F0] dark:border-slate-800">
                      <span>Taxable: {formatINRBank(selectedPortalObj.taxable)}</span>
                      <span>GST: {formatINRBank(selectedPortalObj.totalTax)}</span>
                    </div>
                  </>
                ) : (
                  <div className="text-slate-400 py-3 italic">
                    {needsPortalSelection ? 'Select a GSTR-2B entry below...' : 'No 2B link needed for this disposition.'}
                  </div>
                )}
              </div>
            </div>

            {/* Variance Indicator */}
            {selectedBookObj && selectedPortalObj && (
              <div className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
                Math.abs(previewDiff) <= 1
                  ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 border-[#087A55]/30 text-[#087A55] dark:text-emerald-300'
                  : 'bg-[#FEF4E6] dark:bg-amber-500/15 border-[#8A5300]/30 text-[#8A5300] dark:text-amber-300'
              }`}>
                <span className="flex items-center gap-1.5">
                  {Math.abs(previewDiff) <= 1 ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                  <span>
                    {Math.abs(previewDiff) <= 1
                      ? 'Exact GST Tax Match (Zero Variance)'
                      : `GST Tax Variance: ${formatINRBank(previewDiff)} (Choose Accept Variance to claim lesser 2B amount safely)`}
                  </span>
                </span>
              </div>
            )}

            {/* Statutory Disposition Mode (When starting from Books row) */}
            {!isPortalSideStart && (
              <div className="space-y-1.5">
                <label className="block font-black text-[11px] uppercase text-slate-600 dark:text-slate-300">
                  Statutory Disposition Action
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { id: 'MANUAL_MATCH', title: 'Manual Match to GSTR-2B', desc: 'Pair invoice & claim verified ITC in Table 4(A)(5)', icon: Link2 },
                    { id: 'FORCE_MISMATCH_ACCEPT', title: 'Accept Partial Variance & Link', desc: 'Claim lower of Books vs 2B tax in Table 4(A)(5)', icon: CheckCircle2 },
                    { id: 'DEFER_TO_NEXT_PERIOD', title: 'Defer to Next Return Period', desc: 'Hold ITC in Table 4(D)(2) until supplier uploads', icon: Clock },
                    { id: 'MARK_INELIGIBLE', title: 'Mark Ineligible (Sec 17(5))', desc: 'Disallow credit & report in Table 4(B)(1) / 4(D)(1)', icon: ShieldAlert },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = matchAction === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMatchAction(opt.id)}
                        className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer flex items-start gap-2 ${
                          active
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-[#3646C9] dark:border-indigo-400 ring-1 ring-[#3646C9]/30'
                            : 'bg-white dark:bg-slate-900 border-[#CBD5E1] dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${active ? 'text-[#3646C9] dark:text-indigo-300' : 'text-slate-400'}`} />
                        <div>
                          <div className="font-bold text-[#14213D] dark:text-slate-100">{opt.title}</div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">{opt.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Searchable Candidate Selector */}
            {(isPortalSideStart || needsPortalSelection) && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-black text-[11px] uppercase text-slate-600 dark:text-slate-300">
                    {isPortalSideStart
                      ? `Select Matching ERP Purchase Invoice (${rankedBookCandidates.length})`
                      : `Select Portal GSTR-2B Invoice (${rankedPortalCandidates.length})`}
                  </label>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={candidateSearch}
                    onChange={(e) => setCandidateSearch(e.target.value)}
                    placeholder="Search invoice no, supplier name, GSTIN, or tax amount..."
                    className="w-full h-8.5 pl-8 pr-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  />
                </div>

                <div className="max-h-60 overflow-y-auto rounded-xl border border-[#CBD5E1] dark:border-slate-700 divide-y divide-[#E3E8F0] dark:divide-slate-800">
                  {isPortalSideStart ? (
                    rankedBookCandidates.length === 0 ? (
                      <div className="p-6 text-center text-slate-400">No ERP Purchase / Expense records available for linking.</div>
                    ) : (
                      rankedBookCandidates.slice(0, 60).map((r) => {
                        const k = `${r.sourceType}|${r.sourceId}`;
                        const isSel = selectedBookKey === k;
                        return (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setSelectedBookKey(k)}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isSel ? 'bg-indigo-50 dark:bg-indigo-950/60' : 'hover:bg-[#F3F6FB] dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-[#14213D] dark:text-slate-100 flex items-center gap-1.5">
                                <span>{r.invoiceNo || r.voucherNo}</span>
                                <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">{r.sourceType}</span>
                              </div>
                              <div className="text-[11px] font-semibold truncate">{r.partyName}</div>
                              <div className="font-mono text-[10px] text-slate-500">
                                {formatBankDisplayDate(r.invoiceDate)} • {r.supplierGstin || 'No GSTIN'}
                              </div>
                            </div>
                            <div className="text-right font-mono shrink-0">
                              <div className="font-bold text-[#3646C9] dark:text-indigo-400">{formatINRBank(r.booksTotalGst)}</div>
                              <div className="text-[10px] text-slate-400">Taxable {formatINRBank(r.booksTaxable)}</div>
                            </div>
                          </button>
                        );
                      })
                    )
                  ) : rankedPortalCandidates.length === 0 ? (
                    <div className="p-6 text-center text-slate-400">
                      No GSTR-2B rows imported yet. Use &ldquo;+ Add GSTR-2B&rdquo; or &ldquo;Import GSTR-2B&rdquo; first, or choose &ldquo;Defer to Next Period&rdquo;.
                    </div>
                  ) : (
                    rankedPortalCandidates.slice(0, 60).map((p) => {
                      const isSel = String(selectedPortalId) === String(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedPortalId(p.id)}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            isSel ? 'bg-indigo-50 dark:bg-indigo-950/60' : 'hover:bg-[#F3F6FB] dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-[#14213D] dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                              <span>{p.invoiceNo}</span>
                              {p.returnPeriod && (
                                <span className="text-[9.5px] px-1.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                                  {p.returnPeriod} {p.finYear}
                                </span>
                              )}
                              {p.alreadyMatched && (
                                <span className="text-[9.5px] px-1.5 rounded bg-amber-50 dark:bg-amber-950/40 text-[#8A5300] dark:text-amber-300 font-bold">
                                  Already linked
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-semibold truncate">{p.supplierName || 'Vendor Name Blank'}</div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {formatBankDisplayDate(p.invoiceDate)} • {p.supplierGstin}
                            </div>
                          </div>
                          <div className="text-right font-mono shrink-0">
                            <div className="font-bold text-[#087A55] dark:text-emerald-400">{formatINRBank(p.totalTax)}</div>
                            <div className="text-[10px] text-slate-400">Taxable {formatINRBank(p.taxable)}</div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Auditor Notes */}
            <div>
              <label className="block font-black text-[11px] uppercase text-slate-600 dark:text-slate-300 mb-1">
                Accountant Audit Note / Reconciliation Reason
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Matched against supplier short invoice format INV/099, confirmed via GSTR-1 copy"
                className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
          </div>

          {/* Sticky Footer Actions */}
          <footer className="px-4 py-3 bg-[#F8FAFC] dark:bg-slate-950 border-t border-[#CBD5E1] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div>
              {targetRow.manualLink && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onRemoveMatch?.(targetRow.sourceType, targetRow.sourceId)}
                  className="h-8.5 px-3 rounded-xl border border-[#B4232F]/35 bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Unlink Manual Match</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="h-8.5 px-4 rounded-xl border border-[#CBD5E1] dark:border-slate-700 text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit || saving}
                className="h-8.5 px-4 rounded-xl bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                <span>Save Manual Reconciliation</span>
              </button>
            </div>
          </footer>
        </form>
      </aside>
    </div>
  );
}
