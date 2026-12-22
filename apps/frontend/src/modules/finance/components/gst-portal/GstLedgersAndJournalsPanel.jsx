import { useState } from 'react';
import {
  Landmark, BookOpenCheck, ShieldCheck, Plus, Trash2, Search, CheckCircle2
} from 'lucide-react';
import { formatINRBank, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Displays:
 *  A) Official GST Electronic Ledgers:
 *     1. Electronic Credit Ledger (Form GST PMT-02)
 *     2. Electronic Cash Ledger (Form GST PMT-05) with PMT-06 Bank Challan entry
 *     3. Electronic Liability Register (Form GST PMT-01)
 *  B) Complete Double-Entry Accounting Journal Book (Summary Entries + Itemized Invoice Vouchers)
 */
export default function GstLedgersAndJournalsPanel({
  electronicLedgers,
  journalBook,
  canReview,
  defaultSubView = 'LEDGERS',
  onCreateChallan,
  onDeleteChallan,
}) {
  const [subView, setSubView] = useState(defaultSubView === 'JOURNALS' ? 'JOURNALS' : 'LEDGERS'); // 'LEDGERS' | 'JOURNALS'
  const [jvSearch, setJvSearch] = useState('');
  const [showAddChallan, setShowAddChallan] = useState(false);
  const [challanForm, setChallanForm] = useState({
    challanNo: '',
    cpin: '',
    depositDate: new Date().toISOString().slice(0, 10),
    taxHead: 'CGST',
    minorHead: 'TAX',
    amount: '',
    paymentMode: 'E-PAYMENT / NET BANKING',
    notes: '',
  });
  const [savingChallan, setSavingChallan] = useState(false);

  const creditLed = electronicLedgers?.creditLedger || { summary: {}, entries: [] };
  const cashLed = electronicLedgers?.cashLedger || { deposits: [] };
  const liabLed = electronicLedgers?.liabilityRegister || { entries: [] };

  const summaryEntries = journalBook?.summaryEntries || [];
  const voucherJournals = journalBook?.voucherJournals || [];

  const filteredVoucherJournals = voucherJournals.filter((jv) => {
    if (!jvSearch.trim()) return true;
    return fuzzyMatch([jv.voucherNo, jv.invoiceNo, jv.partyName, jv.type], jvSearch);
  });

  const handleSaveChallan = async (e) => {
    e.preventDefault();
    if (!challanForm.amount || Number(challanForm.amount) <= 0 || savingChallan) return;
    try {
      setSavingChallan(true);
      await onCreateChallan?.(challanForm);
      setShowAddChallan(false);
      setChallanForm((prev) => ({ ...prev, challanNo: '', cpin: '', amount: '', notes: '' }));
    } finally {
      setSavingChallan(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Sub-navigation Pill Switcher */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-[#F4F6FA] dark:bg-slate-800 p-0.5">
          <button
            type="button"
            onClick={() => setSubView('LEDGERS')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              subView === 'LEDGERS'
                ? 'bg-[#3646C9] text-white'
                : 'text-[#14213D] dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900'
            }`}
          >
            <Landmark className="w-3.5 h-3.5" />
            <span>3 Electronic Portal Ledgers (PMT-01 / 02 / 05)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('JOURNALS')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              subView === 'JOURNALS'
                ? 'bg-[#3646C9] text-white'
                : 'text-[#14213D] dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900'
            }`}
          >
            <BookOpenCheck className="w-3.5 h-3.5" />
            <span>Double-Entry Accounting Journal Book ({summaryEntries.length + voucherJournals.length})</span>
          </button>
        </div>

        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
          Inventory Mode: <strong className="text-[#14213D] dark:text-slate-100">{journalBook?.inventoryAccountingMode || 'PERPETUAL'}</strong>
        </span>
      </div>

      {subView === 'LEDGERS' ? (
        <div className="space-y-3">
          {/* 1. Electronic Credit Ledger (PMT-02) */}
          <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
            <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#087A55] dark:text-emerald-400" />
                <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
                  Electronic Credit Ledger (Form GST PMT-02 — Input Tax Credit Pool)
                </h3>
              </div>
              <span className="text-xs font-mono font-bold text-[#087A55] dark:text-emerald-400">
                Closing Carry-Forward: {formatINRBank(creditLed.summary?.closingBalance?.total)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[700px]">
                <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                  <tr>
                    <th className="py-2 px-3">Stage</th>
                    <th className="py-2 px-2">Ref No</th>
                    <th className="py-2 px-3">Description</th>
                    <th className="py-2 px-2 text-right">IGST</th>
                    <th className="py-2 px-2 text-right">CGST</th>
                    <th className="py-2 px-2 text-right">SGST</th>
                    <th className="py-2 px-3 text-right">Total Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                  {(creditLed.entries || []).map((e, i) => (
                    <tr
                      key={i}
                      className={e.type === 'CLOSING' ? 'bg-[#E6F5EF] dark:bg-emerald-950/30 font-black' : ''}
                    >
                      <td className="py-2 px-3 font-mono font-bold">{e.date}</td>
                      <td className="py-2 px-2 font-mono">{e.refNo}</td>
                      <td className="py-2 px-3 font-semibold">{e.description}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(e.igst)}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(e.cgst)}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{formatINRBank(e.sgst)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold">{formatINRBank(e.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 2. Electronic Cash Ledger (PMT-05) & PMT-06 Bank Challan Entry */}
          <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
            <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
                Electronic Cash Ledger (Form GST PMT-05 — Cash / PMT-06 Challan Deposits)
              </h3>
              {canReview && (
                <button
                  type="button"
                  onClick={() => setShowAddChallan((v) => !v)}
                  className="h-7 px-2.5 rounded-lg bg-[#087A55] hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{showAddChallan ? 'Close Challan Form' : 'Record PMT-06 Cash Challan'}</span>
                </button>
              )}
            </div>

            <div className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 border-b border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 text-xs">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Deposited via Challan / Bank</div>
                <div className="font-mono font-black text-sm text-[#087A55] dark:text-emerald-400">{formatINRBank(cashLed.totalDeposited)}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Cash Required (6.1 + RCM)</div>
                <div className="font-mono font-black text-sm text-[#14213D] dark:text-slate-100">{formatINRBank(cashLed.cashTaxRequired)}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400">Net Challan Shortfall Due</div>
                <div className="font-mono font-black text-sm text-[#B4232F] dark:text-rose-400">{formatINRBank(cashLed.netCashChallanShortfall)}</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">Surplus Cash Balance</div>
                <div className="font-mono font-black text-sm text-[#3646C9] dark:text-indigo-400">{formatINRBank(cashLed.closingSurplusCash)}</div>
              </div>
            </div>

            {showAddChallan && canReview && (
              <form onSubmit={handleSaveChallan} className="p-3 bg-indigo-50/50 dark:bg-indigo-950/20 border-b border-[#CBD5E1] dark:border-slate-700 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs items-end">
                <div>
                  <label className="block font-bold text-[10.5px] mb-1">Deposit Date</label>
                  <input
                    required
                    type="date"
                    value={challanForm.depositDate}
                    onChange={(e) => setChallanForm({ ...challanForm, depositDate: e.target.value })}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[10.5px] mb-1">Challan / CPIN No</label>
                  <input
                    type="text"
                    value={challanForm.challanNo}
                    onChange={(e) => setChallanForm({ ...challanForm, challanNo: e.target.value })}
                    placeholder="PMT06-2612..."
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[10.5px] mb-1">Tax Head</label>
                  <SearchableSelect
                    value={challanForm.taxHead}
                    onChange={(e) => setChallanForm({ ...challanForm, taxHead: e.target.value })}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                  >
                    <option value="CGST">CGST</option>
                    <option value="SGST">SGST</option>
                    <option value="IGST">IGST</option>
                    <option value="COMBINED">Combined Challan</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="block font-bold text-[10.5px] mb-1">Amount (₹)</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={challanForm.amount}
                    onChange={(e) => setChallanForm({ ...challanForm, amount: e.target.value })}
                    placeholder="31000.00"
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-right"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[10.5px] mb-1">Payment Mode</label>
                  <input
                    type="text"
                    value={challanForm.paymentMode}
                    onChange={(e) => setChallanForm({ ...challanForm, paymentMode: e.target.value })}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingChallan}
                  className="h-8 px-3 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white font-bold cursor-pointer"
                >
                  {savingChallan ? 'Saving...' : 'Save Deposit'}
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead className="bg-[#F8FAFC] dark:bg-slate-800/70 text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300 border-b border-[#CBD5E1] dark:border-slate-700">
                  <tr>
                    <th className="py-1.5 px-3">Date</th>
                    <th className="py-1.5 px-2">Challan / CPIN</th>
                    <th className="py-1.5 px-2">Source</th>
                    <th className="py-1.5 px-2">Head</th>
                    <th className="py-1.5 px-3">Payment Mode / Notes</th>
                    <th className="py-1.5 px-3 text-right">Amount Deposited</th>
                    <th className="py-1.5 px-2 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
                  {(cashLed.deposits || []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        No PMT-06 challan deposits recorded for this period yet. Bank transactions classified as &ldquo;Government fee / tax&rdquo; (GST) appear automatically too.
                      </td>
                    </tr>
                  ) : (
                    (cashLed.deposits || []).map((d) => (
                      <tr key={d.id}>
                        <td className="py-1.5 px-3 font-mono">{formatBankDisplayDate(d.date)}</td>
                        <td className="py-1.5 px-2 font-mono font-bold">{d.challanNo}</td>
                        <td className="py-1.5 px-2 text-[11px]">{d.source === 'BANK_STATEMENT' ? 'Auto Bank Sync' : 'PMT-06 Challan'}</td>
                        <td className="py-1.5 px-2 font-mono font-bold">{d.taxHead} ({d.minorHead})</td>
                        <td className="py-1.5 px-3 text-[11px] text-slate-500">{d.paymentMode} {d.notes ? `• ${d.notes}` : ''}</td>
                        <td className="py-1.5 px-3 text-right font-mono font-bold text-[#087A55] dark:text-emerald-400">{formatINRBank(d.amount)}</td>
                        <td className="py-1.5 px-2 text-center">
                          {d.source === 'MANUAL_CHALLAN' && canReview ? (
                            <button
                              type="button"
                              onClick={() => onDeleteChallan?.(d.id)}
                              className="p-1 text-[#B4232F] hover:bg-rose-50 rounded cursor-pointer"
                              title="Delete manual challan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Electronic Liability Register (PMT-01) */}
          <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
            <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
                Electronic Liability Register (Form GST PMT-01)
              </h3>
              <span className="text-xs font-mono font-bold text-[#B4232F] dark:text-rose-400">
                Pending Unpaid Liability: {formatINRBank(liabLed.pendingUnpaidLiability)}
              </span>
            </div>
            <div className="p-3 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-500">Total Return Liability</div>
                <div className="font-mono font-black text-sm">{formatINRBank(liabLed.totalLiability)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-[#087A55]">Discharged by Credit (4C)</div>
                <div className="font-mono font-black text-sm text-[#087A55]">{formatINRBank(liabLed.dischargedByCredit)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-slate-500">Cash Liability Required</div>
                <div className="font-mono font-black text-sm">{formatINRBank(liabLed.cashRequired)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800">
                <div className="text-[10px] font-bold uppercase text-[#3646C9]">Deposited Cash Paid</div>
                <div className="font-mono font-black text-sm text-[#3646C9]">{formatINRBank(liabLed.dischargedByCashDeposited)}</div>
              </div>
              <div className="p-2 rounded-lg bg-[#FDECEC]/60 dark:bg-rose-950/25 border border-[#B4232F]/25">
                <div className="text-[10px] font-bold uppercase text-[#B4232F]">Balance Unpaid</div>
                <div className="font-mono font-black text-sm text-[#B4232F]">{formatINRBank(liabLed.pendingUnpaidLiability)}</div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* B. DOUBLE-ENTRY ACCOUNTING JOURNAL BOOK */
        <div className="space-y-3">
          {/* Summary Statutory Journal Vouchers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {summaryEntries.map((jv) => (
              <div
                key={jv.key}
                className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs"
              >
                <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-black text-[#14213D] dark:text-slate-100">{jv.title}</h3>
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-mono font-bold text-[#087A55] dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> Dr = Cr ({formatINRBank(jv.total)})
                    </span>
                  </div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">{jv.narration}</p>
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#F8FAFC] dark:bg-slate-950/50 text-[10px] uppercase font-bold text-slate-500 border-b border-[#E3E8F0] dark:border-slate-800">
                    <tr>
                      <th className="py-1.5 px-3">Account / Ledger</th>
                      <th className="py-1.5 px-2 text-right">Debit (₹)</th>
                      <th className="py-1.5 px-3 text-right">Credit (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800">
                    {jv.lines.map((l, idx) => (
                      <tr key={idx}>
                        <td className={`py-1.5 px-3 ${l.credit > 0 ? 'pl-6 text-slate-600 dark:text-slate-300' : 'font-semibold'}`}>
                          {l.account}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {l.debit > 0 ? formatINRBank(l.debit) : '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono tabular-nums">
                          {l.credit > 0 ? formatINRBank(l.credit) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          {/* Itemized Voucher-Level Journal Entries */}
          <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
            <div className="px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black uppercase text-[#14213D] dark:text-slate-100">
                Voucher-Wise Double-Entry Journal Register ({filteredVoucherJournals.length})
              </span>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={jvSearch}
                  onChange={(e) => setJvSearch(e.target.value)}
                  placeholder="Search party, voucher, invoice..."
                  className="w-full h-7.5 pl-8 pr-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
              </div>
            </div>

            <div className="divide-y divide-[#CBD5E1] dark:divide-slate-700 max-h-[55vh] overflow-y-auto">
              {filteredVoucherJournals.slice(0, 60).map((vjv) => (
                <div key={vjv.id} className="p-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 text-[10px] font-bold">
                        {vjv.type}
                      </span>
                      <span className="font-mono font-bold">{vjv.voucherNo}</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">{vjv.partyName}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      {formatBankDisplayDate(vjv.date)} • Dr: {formatINRBank(vjv.totalDebit)} | Cr: {formatINRBank(vjv.totalCredit)}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#E3E8F0] dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-left text-[11px]">
                      <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800">
                        {vjv.lines.map((l, idx) => (
                          <tr key={idx}>
                            <td className={`py-1 px-2.5 ${l.credit > 0 ? 'pl-6 text-slate-500 dark:text-slate-400' : 'font-semibold'}`}>
                              {l.account}
                            </td>
                            <td className="py-1 px-2 text-right font-mono w-28">{l.debit > 0 ? formatINRBank(l.debit) : '—'}</td>
                            <td className="py-1 px-2.5 text-right font-mono w-28">{l.credit > 0 ? formatINRBank(l.credit) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
