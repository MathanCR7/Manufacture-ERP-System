import { Fragment, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  SplitSquareVertical, AlertTriangle, CheckCircle2, Clock,
  Search, ChevronDown, ChevronRight, ExternalLink, Info, ShieldAlert
} from 'lucide-react';
import { formatINRBank, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';

/**
 * Displays Partial & Installment Payment Schedules alongside Invoice GST Status
 * and Section 16(2) Rule 37 (180-Day Supplier Payment Aging & Credit Reversal Alert).
 */
export default function GstInstallmentTrackerPanel({ installmentTracker }) {
  const navigate = useNavigate();
  const [filterMode, setFilterMode] = useState('ALL');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  const s = installmentTracker?.summary || {};
  const allRows = useMemo(() => installmentTracker?.rows || [], [installmentTracker?.rows]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredRows = useMemo(() => {
    return allRows.filter((r) => {
      if (filterMode === 'PARTIAL' && r.paymentStatus !== 'PARTIAL' && !r.isPartialInstallment) return false;
      if (filterMode === 'UNPAID' && r.paymentStatus !== 'UNPAID') return false;
      if (filterMode === 'PAID' && r.paymentStatus !== 'PAID') return false;
      if (filterMode === 'RULE37' && r.rule37Risk !== 'OVERDUE_180D' && r.rule37Risk !== 'DUE_SOON_150D') return false;
      if (filterMode === 'PURCHASE' && r.categoryGroup !== 'PURCHASE') return false;
      if (filterMode === 'SALES' && r.categoryGroup !== 'SALES') return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const blob = `${r.invoiceNo} ${r.voucherNo} ${r.partyName} ${r.partyGstin} ${r.paymentStatus}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [allRows, filterMode, search]);

  const renderStatusBadge = (st, instCount) => {
    if (st === 'PAID') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25">
          <CheckCircle2 className="w-3 h-3" /> Paid {instCount > 1 ? `(${instCount} inst.)` : ''}
        </span>
      );
    }
    if (st === 'PARTIAL') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          <SplitSquareVertical className="w-3 h-3" /> Partial {instCount > 0 ? `(${instCount} paid)` : ''}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25">
        <Clock className="w-3 h-3" /> Unpaid
      </span>
    );
  };

  const renderRule37Badge = (r) => {
    if (r.categoryGroup !== 'PURCHASE' || r.balanceDue <= 1) return <span className="text-[10px] text-slate-400">—</span>;
    if (r.rule37Risk === 'OVERDUE_180D') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-300 border border-[#B4232F]/30">
          <ShieldAlert className="w-3 h-3" /> {r.daysSinceInvoice}d (&gt;180d Reverse ITC!)
        </span>
      );
    }
    if (r.rule37Risk === 'DUE_SOON_150D') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border border-[#8A5300]/30">
          <AlertTriangle className="w-3 h-3" /> {r.daysSinceInvoice}d ({r.rule37DaysRemaining}d left)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
        {r.daysSinceInvoice}d ({r.rule37DaysRemaining}d to Rule 37)
      </span>
    );
  };

  return (
    <div className="space-y-3">
      {/* SAP / Tally Installment Accounting Notice */}
      <div className="px-3.5 py-2.5 rounded-[14px] bg-indigo-50/80 dark:bg-indigo-950/35 border border-indigo-200 dark:border-indigo-800 text-xs text-[#14213D] dark:text-slate-100 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-[#3646C9] dark:text-indigo-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="font-black">
            How Partial &amp; Installment Payments Work Under Indian GST (Time of Supply &amp; Section 16(2) Rule 37)
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            1) Tax liability (GSTR-1/3B) and eligible Input ITC are accounted <strong>once in full on the Tax Invoice date</strong>—multiple partial installments settle the Party Ledger balance without double-counting GST. 2) For Purchase ITC invoices remaining Unpaid/Partial beyond <strong>180 days</strong>, Section 16(2) Rule 37 requires reversing proportionate unpaid ITC until settled.
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Tracked Docs</div>
          <div className="text-base font-black font-mono text-[#14213D] dark:text-slate-100">{s.totalDocuments || 0}</div>
          <div className="text-[10px] text-slate-400">{s.paidCount || 0} Paid • {s.unpaidCount || 0} Unpaid</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400">Partial Installments</div>
          <div className="text-base font-black font-mono text-[#3646C9] dark:text-indigo-400">{s.partialCount || 0}</div>
          <div className="text-[10px] text-slate-400">Due: {formatINRBank(s.partialBalanceDue)}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">Paid Till Date</div>
          <div className="text-sm font-black font-mono text-[#087A55] dark:text-emerald-400">{formatINRBank(s.totalPaidAmount)}</div>
          <div className="text-[10px] text-slate-400">Of {formatINRBank(s.totalInvoiceAmount)}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">Total Balance Due</div>
          <div className="text-sm font-black font-mono text-[#B4232F] dark:text-rose-400">{formatINRBank(s.totalBalanceDue)}</div>
          <div className="text-[10px] text-slate-400">Unpaid + Partial balance</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#8A5300] dark:text-amber-300">Rule 37 (&gt;180d Overdue)</div>
          <div className="text-base font-black font-mono text-[#8A5300] dark:text-amber-300">{s.rule37OverdueCount || 0}</div>
          <div className="text-[10px] text-slate-400">Warn (&ge;150d): {s.rule37WarningCount || 0}</div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">Rule 37 ITC at Risk</div>
          <div className="text-sm font-black font-mono text-[#B4232F] dark:text-rose-400">{formatINRBank(s.rule37ItcAtRisk)}</div>
          <div className="text-[10px] text-slate-400">Pay vendor to protect ITC</div>
        </div>
      </div>

      {/* Filters & Table Card */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="px-3.5 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'ALL', label: `All (${allRows.length})` },
              { id: 'PARTIAL', label: `Partial (${allRows.filter((r) => r.paymentStatus === 'PARTIAL' || r.isPartialInstallment).length})` },
              { id: 'UNPAID', label: `Unpaid (${allRows.filter((r) => r.paymentStatus === 'UNPAID').length})` },
              { id: 'PAID', label: `Paid (${allRows.filter((r) => r.paymentStatus === 'PAID').length})` },
              { id: 'RULE37', label: `Rule 37 Watch (${allRows.filter((r) => r.rule37Risk === 'OVERDUE_180D' || r.rule37Risk === 'DUE_SOON_150D').length})` },
              { id: 'PURCHASE', label: 'Purchases Only' },
              { id: 'SALES', label: 'Sales Only' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                  filterMode === f.id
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
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, party, GSTIN..."
              className="w-full h-7.5 pl-8 pr-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
            />
          </div>
        </div>

        {/* Mobile Cards (< lg) */}
        <div className="lg:hidden divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[62vh] overflow-y-auto">
          {filteredRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">No invoices match this filter.</div>
          ) : (
            filteredRows.slice(0, 80).map((r) => {
              const isExp = expandedIds.has(r.id);
              return (
                <div key={r.id} className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-black uppercase ${
                          r.categoryGroup === 'SALES'
                            ? 'bg-indigo-50 text-[#3646C9] dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'bg-emerald-50 text-[#087A55] dark:bg-emerald-950/50 dark:text-emerald-400'
                        }`}>
                          {r.categoryGroup}
                        </span>
                        <span className="font-mono font-bold text-xs">{r.invoiceNo || r.voucherNo}</span>
                      </div>
                      <div className="font-semibold text-xs truncate mt-0.5">{r.partyName}</div>
                      <div className="font-mono text-[10.5px] text-slate-500">{formatBankDisplayDate(r.date)} • GST: {formatINRBank(r.totalGst)}</div>
                    </div>
                    {renderStatusBadge(r.paymentStatus, r.installmentCount)}
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] font-mono mb-1">
                      <span>Paid: <strong className="text-[#087A55] dark:text-emerald-400">{formatINRBank(r.paidAmount)}</strong> ({r.paidPercent}%)</span>
                      <span>Due: <strong className="text-[#B4232F] dark:text-rose-400">{formatINRBank(r.balanceDue)}</strong></span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div className="h-full bg-[#3646C9] dark:bg-indigo-400 rounded-full" style={{ width: `${r.paidPercent}%` }} />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {renderRule37Badge(r)}
                    {r.installments.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(r.id)}
                        className="text-[11px] font-bold text-[#3646C9] dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        {isExp ? 'Hide' : `View ${r.installments.length} Installment(s)`}
                      </button>
                    )}
                  </div>

                  {isExp && r.installments.length > 0 && (
                    <div className="rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800 p-2 space-y-1 text-[11px]">
                      {r.installments.map((inst) => (
                        <div key={inst.srNo} className="flex items-center justify-between gap-2 font-mono">
                          <span>#{inst.srNo} {formatBankDisplayDate(inst.date)} • {inst.refNo} ({inst.mode})</span>
                          <strong className="text-[#087A55] dark:text-emerald-400">{formatINRBank(inst.amount)}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto max-h-[60vh]">
          <table className="w-full text-left border-collapse min-w-[1060px]">
            <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100">
              <tr>
                <th className="py-2 px-2 w-8"></th>
                <th className="py-2 px-2">Side</th>
                <th className="py-2 px-2.5">Invoice / Date</th>
                <th className="py-2 px-2.5">Party &amp; GSTIN</th>
                <th className="py-2 px-2 text-right">Invoice Total</th>
                <th className="py-2 px-2 text-right">GST (Full Inv)</th>
                <th className="py-2 px-2.5 min-w-[175px]">Installment Progress</th>
                <th className="py-2 px-2 text-right">Balance Due</th>
                <th className="py-2 px-2 text-center">Status</th>
                <th className="py-2 px-2.5 text-center">Rule 37 (180d)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
              {filteredRows.length === 0 ? (
                <tr><td colSpan={10} className="py-8 text-center text-slate-400">No invoices match this filter.</td></tr>
              ) : (
                filteredRows.slice(0, 150).map((r) => {
                  const isExp = expandedIds.has(r.id);
                  return (
                    <Fragment key={r.id}>
                      <tr className="hover:bg-[#F3F6FB] dark:hover:bg-slate-800/40">
                        <td className="py-1.5 px-2 text-center">
                          {r.installments.length > 0 ? (
                            <button
                              type="button"
                              onClick={() => toggleExpand(r.id)}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                              title="Show payment installments"
                            >
                              {isExp ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            </button>
                          ) : null}
                        </td>
                        <td className="py-1.5 px-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                            r.categoryGroup === 'SALES'
                              ? 'bg-indigo-50 text-[#3646C9] dark:bg-indigo-950/60 dark:text-indigo-300'
                              : 'bg-emerald-50 text-[#087A55] dark:bg-emerald-950/50 dark:text-emerald-400'
                          }`}>
                            {r.categoryGroup}
                          </span>
                        </td>
                        <td className="py-1.5 px-2.5">
                          <button
                            type="button"
                            onClick={() => r.drilldownPath && navigate(r.drilldownPath)}
                            className="font-mono font-bold text-[#3646C9] dark:text-indigo-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>{r.invoiceNo || r.voucherNo}</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                          <div className="font-mono text-[10.5px] text-slate-500">{formatBankDisplayDate(r.date)}</div>
                        </td>
                        <td className="py-1.5 px-2.5">
                          <div className="font-semibold max-w-[190px] truncate" title={r.partyName}>{r.partyName}</div>
                          <div className="font-mono text-[10px] text-slate-500">{r.partyGstin || 'Unregistered'}</div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums font-bold">{formatINRBank(r.invoiceTotal)}</td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">{formatINRBank(r.totalGst)}</td>
                        <td className="py-1.5 px-2.5">
                          <div className="flex items-center justify-between text-[10.5px] font-mono mb-0.5">
                            <span className="font-bold text-[#087A55] dark:text-emerald-400">{formatINRBank(r.paidAmount)}</span>
                            <span className="text-slate-500">{r.paidPercent}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${r.paidPercent >= 99.9 ? 'bg-[#087A55]' : r.paidPercent > 0 ? 'bg-[#3646C9]' : 'bg-rose-400'}`}
                              style={{ width: `${r.paidPercent}%` }}
                            />
                          </div>
                        </td>
                        <td className={`py-1.5 px-2 text-right font-mono tabular-nums font-bold ${
                          r.balanceDue > 0 ? 'text-[#B4232F] dark:text-rose-400' : 'text-slate-400'
                        }`}>
                          {formatINRBank(r.balanceDue)}
                        </td>
                        <td className="py-1.5 px-2 text-center whitespace-nowrap">{renderStatusBadge(r.paymentStatus, r.installmentCount)}</td>
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap">{renderRule37Badge(r)}</td>
                      </tr>
                      {isExp && r.installments.length > 0 && (
                        <tr className="bg-[#F8FAFC] dark:bg-slate-950/60">
                          <td colSpan={10} className="px-6 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700">
                            <div className="text-[10.5px] font-black uppercase text-slate-500 mb-1.5">
                              Installment Payment Breakdown for {r.invoiceNo || r.voucherNo} ({r.installments.length} transaction(s))
                            </div>
                            <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                              <table className="w-full text-left text-[11px]">
                                <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                                  <tr>
                                    <th className="py-1.5 px-2.5">#</th>
                                    <th className="py-1.5 px-2.5">Payment Date</th>
                                    <th className="py-1.5 px-2.5">Voucher / UTR Ref</th>
                                    <th className="py-1.5 px-2.5">Source</th>
                                    <th className="py-1.5 px-2.5">Mode / Bank</th>
                                    <th className="py-1.5 px-2.5">Notes</th>
                                    <th className="py-1.5 px-3 text-right">Amount Paid</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 font-mono">
                                  {r.installments.map((inst) => (
                                    <tr key={inst.srNo}>
                                      <td className="py-1.5 px-2.5">{inst.srNo}</td>
                                      <td className="py-1.5 px-2.5">{formatBankDisplayDate(inst.date)}</td>
                                      <td className="py-1.5 px-2.5 font-bold">{inst.refNo}</td>
                                      <td className="py-1.5 px-2.5 font-sans text-[10.5px]">{inst.source}</td>
                                      <td className="py-1.5 px-2.5 font-sans text-[10.5px]">{[inst.mode, inst.accountName].filter(Boolean).join(' • ')}</td>
                                      <td className="py-1.5 px-2.5 font-sans text-[10.5px] text-slate-500 max-w-[240px] truncate">{inst.notes || '—'}</td>
                                      <td className="py-1.5 px-3 text-right font-bold text-[#087A55] dark:text-emerald-400">{formatINRBank(inst.amount)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
