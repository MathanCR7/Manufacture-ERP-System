import { useEffect, useMemo, useState } from 'react';
import {
  X, Search, Loader2, ArrowLeftRight, Plus, Trash2,
  AlertCircle, FileDown, CheckCircle2, Mail, Building2
} from 'lucide-react';
import { api } from '@/lib/axios';
import { formatINR } from '@/utils/financeFormatters';
import { formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function previewRule(partyType, direction, purpose, partyName, bankName) {
  const pt = partyType === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER';
  const dir = direction || (pt === 'CUSTOMER' ? 'MONEY_IN' : 'PAY_OUT');
  const purp = purpose || 'AGAINST_BILL';
  const bank = bankName || 'Bank / Cash A/c';

  if (pt === 'SUPPLIER') {
    if (dir === 'NO_CASH' || purp === 'CREDIT_DEBIT_ADJUSTMENT') {
      return { title: 'ADJUSTMENT ADVICE', vPrefix: 'JV', cashMoves: false, dr: `${partyName || 'Supplier'} Ledger`, cr: 'Purchase Return / Credit Note' };
    }
    if (dir === 'MONEY_IN' || purp === 'REFUND_RECEIVED') {
      return { title: 'REFUND RECEIVED ADVICE', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Supplier'} (Refund)` };
    }
    if (purp === 'ADVANCE') {
      return { title: 'PAYMENT ADVICE', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Supplier'} (Advance)`, cr: bank };
    }
    return { title: 'PAYMENT ADVICE', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Supplier'} Ledger`, cr: bank };
  }

  if (dir === 'NO_CASH' || purp === 'CREDIT_DEBIT_ADJUSTMENT') {
    return { title: 'ADJUSTMENT ADVICE', vPrefix: 'JV', cashMoves: false, dr: 'Sales Return / Credit Note', cr: `${partyName || 'Customer'} Ledger` };
  }
  if (dir === 'PAY_OUT' || purp === 'REFUND') {
    return { title: 'REFUND PAYMENT ADVICE', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Customer'} (Refund)`, cr: bank };
  }
  if (purp === 'ADVANCE') {
    return { title: 'RECEIPT ADVICE', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Customer'} (Advance)` };
  }
  return { title: 'RECEIPT ADVICE', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Customer'} Ledger` };
}

/**
 * Single-Screen Payment / Receipt / Refund / Adjustment Advice Builder Drawer.
 * Implements Concept Guide Screens A & B + Exact 9-Digit FY26-27 Running Numbering.
 */
export default function PaymentAdviceFormDrawer({
  mode = 'create', // 'create' | 'edit'
  editingAdvice = null,
  initialPartyId = '',
  parties = [],
  bankAccounts = [],
  saving = false,
  error = '',
  onClose,
  onSubmit,
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const initialParty = useMemo(
    () => parties.find((p) => p.id === (editingAdvice?.partyId || initialPartyId)) || null,
    [parties, editingAdvice, initialPartyId]
  );

  const [adviceNo, setAdviceNo] = useState(editingAdvice?.adviceNo || '');
  const [voucherNo, setVoucherNo] = useState(editingAdvice?.voucherNo || '');
  const [finYearLabel, setFinYearLabel] = useState(editingAdvice?.financialYear || '26-27');
  const [adviceDate, setAdviceDate] = useState(editingAdvice?.adviceDate || todayIso);

  const [partyType, setPartyType] = useState(editingAdvice?.partyType || initialParty?.partyType || 'SUPPLIER');
  const [partyId, setPartyId] = useState(editingAdvice?.partyId || initialPartyId || '');
  const [partyQuery, setPartyQuery] = useState('');
  const [partyEmail, setPartyEmail] = useState(editingAdvice?.partyEmail || initialParty?.email || '');
  const [partyPhone, setPartyPhone] = useState(editingAdvice?.partyPhone || initialParty?.phone || '');

  const [direction, setDirection] = useState(
    editingAdvice?.direction || ((initialParty?.partyType || 'SUPPLIER') === 'CUSTOMER' ? 'MONEY_IN' : 'PAY_OUT')
  );
  const [purpose, setPurpose] = useState(editingAdvice?.purpose || 'AGAINST_BILL');
  const [paymentMode, setPaymentMode] = useState(editingAdvice?.paymentMode || 'NEFT');
  const [bankAccountId, setBankAccountId] = useState(editingAdvice?.bankAccountId || (bankAccounts[0]?.id ? String(bankAccounts[0].id) : ''));
  const [referenceNo, setReferenceNo] = useState(editingAdvice?.referenceNo || '');
  const [customerRefAdviceNo, setCustomerRefAdviceNo] = useState(editingAdvice?.customerRefAdviceNo || '');
  const [amount, setAmount] = useState(editingAdvice ? String(editingAdvice.netAmount) : '');
  const [tdsAmount, setTdsAmount] = useState(editingAdvice ? String(editingAdvice.tdsAmount || 0) : '0');
  const [narration, setNarration] = useState(editingAdvice?.narration || '');
  const [internalNotes, setInternalNotes] = useState(editingAdvice?.internalNotes || '');
  const [syncToLedger, setSyncToLedger] = useState(editingAdvice ? Boolean(editingAdvice.syncToLedger) : true);

  const [loadingContext, setLoadingContext] = useState(false);
  const [allocRows, setAllocRows] = useState(() => {
    if (editingAdvice?.allocations?.length) {
      return editingAdvice.allocations
        .filter((a) => a.docType !== 'ADVANCE_ADJUST' && a.docType !== 'ON_ACCOUNT')
        .map((a) => ({
          docType: a.docType,
          docId: a.docId,
          docNo: a.docNo,
          docDate: a.docDate || '',
          details: a.details || '',
          docAmount: Number(a.docAmount || 0),
          pendingBefore: Number(a.pendingBefore || 0),
          allocatedAmount: String(a.allocatedAmount || ''),
          isDeduction: Boolean(a.isDeduction),
        }));
    }
    return [];
  });
  const [openAdvances, setOpenAdvances] = useState([]);
  const [advanceUseMap, setAdvanceUseMap] = useState({}); // { advId: 'amount' }

  const selectedPartyObj = useMemo(
    () => parties.find((p) => p.id === partyId) || null,
    [parties, partyId]
  );

  const selectedBankObj = useMemo(
    () => bankAccounts.find((b) => String(b.id) === String(bankAccountId)) || null,
    [bankAccounts, bankAccountId]
  );

  const rulePreview = previewRule(partyType, direction, purpose, selectedPartyObj?.name, selectedBankObj?.name || paymentMode);

  // Peek next 9-digit running number whenever creating & date/type changes
  useEffect(() => {
    if (mode !== 'create') return undefined;
    let active = true;
    const t = setTimeout(async () => {
      try {
        const res = await api.get('/finance/payment-advices/next-number', {
          params: { adviceDate, partyType, direction, purpose },
        });
        if (active && res.data?.success && res.data.data) {
          setAdviceNo(res.data.data.adviceNo);
          setVoucherNo(res.data.data.voucherNo);
          setFinYearLabel(res.data.data.financialYear);
        }
      } catch (err) {
        console.error('Failed to peek next advice number:', err);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [mode, adviceDate, partyType, direction, purpose]);

  // Fetch party pending bills, return notes & open advances when party changes
  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      if (!partyId) {
        if (active) setOpenAdvances([]);
        return;
      }
      try {
        if (active) setLoadingContext(true);
        const res = await api.get(`/finance/payment-advices/parties/${encodeURIComponent(partyId)}/open-context`, {
          params: { partyType },
        });
        if (!active || !res.data?.success) return;
        const ctx = res.data.data;
        setOpenAdvances(ctx.openAdvances || []);

        if (mode === 'create' || (editingAdvice && partyId !== editingAdvice.partyId)) {
          const merged = [
            ...(ctx.pendingDocuments || []),
            ...(ctx.returnNotes || []),
          ].map((d) => ({
            docType: d.docType,
            docId: d.docId,
            docNo: d.docNo,
            docDate: d.docDate || '',
            details: d.details || '',
            docAmount: d.docAmount,
            pendingBefore: d.pendingBefore,
            allocatedAmount: '',
            isDeduction: Boolean(d.isReturnNote && purpose === 'CREDIT_DEBIT_ADJUSTMENT'),
          }));
          setAllocRows(merged);
        }
      } catch (err) {
        console.error('Failed to load party open context:', err);
      } finally {
        if (active) setLoadingContext(false);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [partyId, partyType, mode, editingAdvice, purpose]);

  const filteredParties = useMemo(() => {
    const q = partyQuery.trim().toLowerCase();
    return parties
      .filter((p) => p.partyType === partyType || !partyType)
      .filter((p) => {
        if (!q) return true;
        return `${p.name} ${p.email} ${p.phone} ${p.gstin}`.toLowerCase().includes(q);
      })
      .slice(0, 80);
  }, [parties, partyType, partyQuery]);

  const handleSelectParty = (p) => {
    setPartyId(p.id);
    setPartyType(p.partyType);
    setPartyEmail(p.email || '');
    setPartyPhone(p.phone || '');
    if (mode === 'create') {
      setDirection(p.partyType === 'CUSTOMER' ? 'MONEY_IN' : 'PAY_OUT');
    }
  };

  const handlePartyTypeSwitch = (nextType) => {
    setPartyType(nextType);
    if (nextType === 'SUPPLIER') {
      setDirection('PAY_OUT');
      if (purpose === 'REFUND') setPurpose('AGAINST_BILL');
    } else {
      setDirection('MONEY_IN');
      if (purpose === 'REFUND_RECEIVED') setPurpose('AGAINST_BILL');
    }
    if (selectedPartyObj && selectedPartyObj.partyType !== nextType) {
      setPartyId('');
      setPartyEmail('');
      setPartyPhone('');
      setAllocRows([]);
    }
  };

  const totalAllocatedBills = round2(
    allocRows.reduce((s, r) => s + (r.isDeduction ? 0 : (Number(r.allocatedAmount) || 0)), 0)
  );
  const totalAdvUsed = round2(
    Object.values(advanceUseMap).reduce((s, v) => s + (Number(v) || 0), 0)
  );
  const totalOpenAdvAvailable = round2(
    openAdvances.reduce((s, a) => s + Number(a.balanceAmount || 0), 0)
  );
  const netCashNum = round2(amount);
  const tdsNum = round2(tdsAmount);
  const poolTotal = round2(netCashNum + totalAdvUsed + tdsNum);
  const excessOnAccount = round2(Math.max(0, netCashNum - Math.max(0, totalAllocatedBills - totalAdvUsed)));

  const handleSubmit = (targetStatus, downloadAfter = false) => {
    if (!partyId || saving) return;
    const advanceAdjustIds = openAdvances
      .map((adv) => ({
        advanceId: adv.id,
        adviceNo: adv.adviceNo,
        advanceDate: adv.advanceDate,
        balanceAmount: adv.balanceAmount,
        amount: round2(advanceUseMap[adv.id] || 0),
      }))
      .filter((a) => a.amount > 0);

    onSubmit?.({
      adviceNo,
      adviceDate,
      partyId,
      partyType,
      partyEmail,
      partyPhone,
      direction,
      purpose,
      paymentMode: rulePreview.cashMoves ? paymentMode : 'ADJUSTMENT',
      bankAccountId: rulePreview.cashMoves ? bankAccountId : null,
      bankAccountName: selectedBankObj?.name || '',
      referenceNo,
      customerRefAdviceNo,
      amount: netCashNum,
      tdsAmount: tdsNum,
      narration,
      internalNotes,
      status: targetStatus,
      syncToLedger,
      allocations: allocRows
        .filter((r) => round2(r.allocatedAmount) > 0)
        .map((r) => ({
          docType: r.docType,
          docId: r.docId,
          docNo: r.docNo,
          docDate: r.docDate,
          details: r.details,
          docAmount: round2(r.docAmount),
          pendingBefore: round2(r.pendingBefore),
          allocatedAmount: round2(r.allocatedAmount),
          isDeduction: Boolean(r.isDeduction),
        })),
      advanceAdjustIds,
    }, downloadAfter);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-2xs flex justify-end"
      onClick={() => !saving && onClose?.()}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-full bg-white dark:bg-slate-900 border-l border-[#CBD5E1] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
      >
        <header className="px-4 py-3 bg-[#111A36] dark:bg-slate-950 text-white border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <ArrowLeftRight className="w-4 h-4 text-emerald-300 shrink-0" />
              <h3 className="text-sm font-black">
                {mode === 'edit' ? `Edit Payment Advice #${editingAdvice?.adviceNo}` : 'Create Payment / Receipt Advice'}
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-mono font-bold">
                9-Digit #{adviceNo || '262700001'} • {voucherNo || 'PV-0001'} • FY {finYearLabel}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
          {error && (
            <div className="p-2.5 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 text-[#B4232F] dark:text-rose-300 font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 1. Concept Guide 3-Question Decision Matrix */}
          <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950/60 p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">1. Who is the Party?</label>
                <div className="grid grid-cols-2 gap-1">
                  {[
                    { id: 'SUPPLIER', label: 'Supplier' },
                    { id: 'CUSTOMER', label: 'Customer (B2B)' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handlePartyTypeSwitch(opt.id)}
                      className={`h-8 rounded-lg font-bold border text-[11px] cursor-pointer ${
                        partyType === opt.id
                          ? 'bg-[#3646C9] text-white border-[#3646C9]'
                          : 'bg-white dark:bg-slate-900 border-[#CBD5E1] dark:border-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">2. Money Flow Direction</label>
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                >
                  <option value="PAY_OUT">Pay Out (Payment Dr Party)</option>
                  <option value="MONEY_IN">Money In (Receipt Cr Party)</option>
                  <option value="NO_CASH">No Cash (CN / DN Set-Off)</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">3. Purpose</label>
                <select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                >
                  <option value="AGAINST_BILL">Against Pending Bills / Invoices</option>
                  <option value="ADVANCE">Advance (On Account)</option>
                  {partyType === 'CUSTOMER' ? (
                    <option value="REFUND">Refund Paid to Customer</option>
                  ) : (
                    <option value="REFUND_RECEIVED">Refund Received from Supplier</option>
                  )}
                  <option value="CREDIT_DEBIT_ADJUSTMENT">Credit / Debit Note Adjustment</option>
                </select>
              </div>
            </div>

            <div className="px-3 py-2 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div>
                <span className="font-black text-[#3646C9] dark:text-indigo-300">Auto-Title: {rulePreview.title}</span>
                <span className="ml-2 text-slate-600 dark:text-slate-300 font-mono">
                  Dr: <strong>{rulePreview.dr}</strong> | Cr: <strong>{rulePreview.cr}</strong>
                </span>
              </div>
              <span className="font-mono font-bold text-[#087A55] dark:text-emerald-400">
                {rulePreview.cashMoves ? 'Moves Cash / Bank' : 'Ledger Adjustment Only'}
              </span>
            </div>
          </div>

          {/* 2. Party Picker (Supplier / Customer Data) & Running No */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7 space-y-2 rounded-xl border border-[#CBD5E1] dark:border-slate-700 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="font-black text-[11px] uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-[#3646C9]" />
                  <span>Select {partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} *</span>
                </label>
                {selectedPartyObj && (
                  <button
                    type="button"
                    onClick={() => { setPartyId(''); setAllocRows([]); }}
                    className="text-[10.5px] font-bold text-[#3646C9] hover:underline cursor-pointer"
                  >
                    Change Party
                  </button>
                )}
              </div>

              {selectedPartyObj ? (
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800 space-y-1">
                  <div className="font-black text-sm text-[#14213D] dark:text-slate-100">{selectedPartyObj.name}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    GSTIN: {selectedPartyObj.gstin || 'Unregistered'} • PAN: {selectedPartyObj.pan || '-'}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5">
                    <div>
                      <span className="block text-[10px] font-bold text-slate-400 uppercase">Email (from Master Data)</span>
                      <input
                        type="email"
                        value={partyEmail}
                        onChange={(e) => setPartyEmail(e.target.value)}
                        placeholder="Enter email for Advice"
                        className="w-full h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold text-slate-400 uppercase">Phone</span>
                      <input
                        type="text"
                        value={partyPhone}
                        onChange={(e) => setPartyPhone(e.target.value)}
                        className="w-full h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={partyQuery}
                      onChange={(e) => setPartyQuery(e.target.value)}
                      placeholder={`Search ${partyType.toLowerCase()} by name, email, phone, GSTIN...`}
                      className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-[#CBD5E1] dark:border-slate-700 divide-y divide-[#E3E8F0] dark:divide-slate-800">
                    {filteredParties.length === 0 ? (
                      <div className="p-3 text-center text-slate-400">No active {partyType.toLowerCase()} found.</div>
                    ) : (
                      filteredParties.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectParty(p)}
                          className="w-full text-left px-2.5 py-1.5 hover:bg-indigo-50/70 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold truncate">{p.name}</div>
                            <div className="text-[10px] font-mono text-slate-500 truncate">
                              {[p.email, p.phone, p.gstin].filter(Boolean).join(' • ') || 'No contact saved'}
                            </div>
                          </div>
                          {p.email && <Mail className="w-3.5 h-3.5 text-[#087A55] shrink-0" title="Email available" />}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 p-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-0.5">9-Digit Advice No *</label>
                  <input
                    required
                    type="text"
                    maxLength={9}
                    disabled={mode === 'edit'}
                    value={adviceNo}
                    onChange={(e) => setAdviceNo(e.target.value.replace(/[^0-9]/g, '').slice(0, 9))}
                    className="w-full h-8 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono font-black text-[#3646C9] dark:text-indigo-400"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-0.5">Advice Date *</label>
                  <input
                    required
                    type="date"
                    value={adviceDate}
                    onChange={(e) => setAdviceDate(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-0.5">Mode</label>
                  <select
                    disabled={!rulePreview.cashMoves}
                    value={rulePreview.cashMoves ? paymentMode : 'ADJUSTMENT'}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-bold"
                  >
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="UPI">UPI</option>
                    <option value="IMPS">IMPS</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="BANK">Bank Transfer</option>
                    <option value="CASH">Cash</option>
                    <option value="ADJUSTMENT">Adjustment</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-0.5">UTR / Ref / Chq No</label>
                  <input
                    type="text"
                    value={referenceNo}
                    onChange={(e) => setReferenceNo(e.target.value)}
                    placeholder="e.g., UTR9988776655"
                    className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-0.5">Bank / Cash Account</label>
                <select
                  disabled={!rulePreview.cashMoves}
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                >
                  <option value="">Default Bank / Cash Account</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name} {b.account_number ? `(${b.account_number})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 3. Amount, TDS, Customer Ref Advice & Ledger Sync */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block font-bold text-[10.5px] uppercase text-[#087A55] dark:text-emerald-400 mb-1">
                {rulePreview.cashMoves ? 'Net Paid / Received (₹) *' : 'Adjustment Value (₹)'}
              </label>
              <input
                required={rulePreview.cashMoves}
                type="number"
                step="0.01"
                min="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full h-9 px-3 rounded-xl border-2 border-[#3646C9]/40 dark:border-indigo-500/40 bg-white dark:bg-slate-950 font-mono font-black text-sm text-right"
              />
            </div>
            <div>
              <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">TDS Deducted (Opt.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={tdsAmount}
                onChange={(e) => setTdsAmount(e.target.value)}
                className="w-full h-9 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-right"
              />
            </div>
            <div>
              <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">Customer Advice Ref</label>
              <input
                type="text"
                value={customerRefAdviceNo}
                onChange={(e) => setCustomerRefAdviceNo(e.target.value)}
                placeholder="Cust Ref / Email ID"
                className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] font-bold">
                <input
                  type="checkbox"
                  checked={syncToLedger}
                  onChange={(e) => setSyncToLedger(e.target.checked)}
                  className="rounded accent-[#3646C9]"
                />
                <span>Post to Party Ledger &amp; Bank</span>
              </label>
            </div>
          </div>

          {/* 4. Unadjusted Advance Banner (Concept Guide Page 5 Screen B) */}
          {totalOpenAdvAvailable > 0 && (
            <div className="rounded-xl border border-[#8A5300]/35 bg-[#FEF4E6]/70 dark:bg-amber-950/30 p-3 space-y-2">
              <div className="font-black text-[#8A5300] dark:text-amber-300 flex items-center justify-between gap-2">
                <span>
                  {selectedPartyObj?.name} has {formatINR(totalOpenAdvAvailable)} unadjusted advance — apply against bills?
                </span>
                <span className="font-mono text-[11px]">Using: {formatINR(totalAdvUsed)}</span>
              </div>
              <div className="space-y-1">
                {openAdvances.map((adv) => (
                  <div key={adv.id} className="bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                    <div>
                      <strong>#{adv.adviceNo}</strong> ({adv.voucherNo}) • {formatBankDisplayDate(adv.advanceDate)} • Balance: <strong>{formatINR(adv.balanceAmount)}</strong>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAdvanceUseMap((p) => ({ ...p, [adv.id]: String(adv.balanceAmount) }))}
                        className="px-2 py-0.5 rounded bg-indigo-50 text-[#3646C9] font-sans font-bold cursor-pointer"
                      >
                        Apply Full
                      </button>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={adv.balanceAmount}
                        value={advanceUseMap[adv.id] || ''}
                        onChange={(e) => setAdvanceUseMap((p) => ({ ...p, [adv.id]: e.target.value }))}
                        placeholder="0.00"
                        className="w-24 h-7 px-2 rounded border border-[#CBD5E1] dark:border-slate-700 text-right dark:bg-slate-950"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. Pending Bills / Invoices / Return Notes Allocation Grid */}
          <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 overflow-hidden">
            <div className="px-3 py-2 bg-[#EEF2F8] dark:bg-slate-800 border-b border-[#CBD5E1] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span className="font-black text-[11px] uppercase">
                Pending Documents &amp; Allocation Grid {loadingContext && <Loader2 className="w-3.5 h-3.5 inline animate-spin ml-1" />}
              </span>
              <button
                type="button"
                onClick={() => setAllocRows((p) => ([
                  ...p,
                  {
                    docType: partyType === 'CUSTOMER' ? 'SALES_ORDER' : 'PURCHASE_ORDER',
                    docId: null,
                    docNo: '',
                    docDate: adviceDate,
                    details: 'Manual Bill / Note Entry',
                    docAmount: 0,
                    pendingBefore: 0,
                    allocatedAmount: '',
                    isDeduction: false,
                  },
                ]))}
                className="h-6.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Custom Row
              </button>
            </div>

            <div className="overflow-x-auto max-h-56">
              <table className="w-full text-left text-[11.5px] min-w-[600px]">
                <thead className="bg-[#F8FAFC] dark:bg-slate-900 text-[10px] font-bold uppercase text-slate-500 border-b border-[#E3E8F0] dark:border-slate-800">
                  <tr>
                    <th className="py-1.5 px-2.5">Document No</th>
                    <th className="py-1.5 px-2">Date</th>
                    <th className="py-1.5 px-2">Details</th>
                    <th className="py-1.5 px-2 text-right">Pending (₹)</th>
                    <th className="py-1.5 px-2 text-right">Allocate (₹)</th>
                    <th className="py-1.5 px-2 text-center w-8"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800">
                  {allocRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-400">
                        {purpose === 'ADVANCE'
                          ? 'Advance / On-Account payment — no bill allocation needed.'
                          : 'No open pending bills found for this party. Click "+ Add Custom Row" to link manually.'}
                      </td>
                    </tr>
                  ) : (
                    allocRows.map((r, idx) => (
                      <tr key={idx}>
                        <td className="py-1 px-2.5">
                          <input
                            type="text"
                            value={r.docNo}
                            onChange={(e) => setAllocRows((p) => p.map((x, i) => i === idx ? { ...x, docNo: e.target.value } : x))}
                            placeholder="INV-001"
                            className="w-28 h-7 px-1.5 rounded border border-[#CBD5E1] dark:border-slate-700 font-mono font-bold dark:bg-slate-950"
                          />
                        </td>
                        <td className="py-1 px-2 font-mono">{r.docDate ? formatBankDisplayDate(r.docDate) : '-'}</td>
                        <td className="py-1 px-2 max-w-[170px] truncate">{r.details}</td>
                        <td className="py-1 px-2 text-right font-mono">{formatINR(r.pendingBefore || r.docAmount)}</td>
                        <td className="py-1 px-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            {r.pendingBefore > 0 && (
                              <button
                                type="button"
                                onClick={() => setAllocRows((p) => p.map((x, i) => i === idx ? { ...x, allocatedAmount: String(r.pendingBefore) } : x))}
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold cursor-pointer"
                              >
                                Full
                              </button>
                            )}
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={r.allocatedAmount}
                              onChange={(e) => setAllocRows((p) => p.map((x, i) => i === idx ? { ...x, allocatedAmount: e.target.value } : x))}
                              placeholder="0.00"
                              className="w-24 h-7 px-1.5 rounded border border-[#CBD5E1] dark:border-slate-700 text-right font-mono font-bold dark:bg-slate-950"
                            />
                          </div>
                        </td>
                        <td className="py-1 px-2 text-center">
                          <button
                            type="button"
                            onClick={() => setAllocRows((p) => p.filter((_, i) => i !== idx))}
                            className="p-1 text-slate-400 hover:text-[#B4232F] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-3 py-2 bg-[#F8FAFC] dark:bg-slate-950/60 border-t border-[#E3E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
              <span>Allocated to Bills: <strong>{formatINR(totalAllocatedBills)}</strong></span>
              <span>Pool (Net + Adv + TDS): <strong>{formatINR(poolTotal)}</strong></span>
              <span className="text-[#3646C9] dark:text-indigo-400 font-bold">
                On-Account Advance Retained: {formatINR(excessOnAccount)}
              </span>
            </div>
          </div>

          {/* 6. Narration & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">Narration (Printed on Advice PDF)</label>
              <input
                type="text"
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
                placeholder="Auto-generated if left blank..."
                className="w-full h-8.5 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">Internal Audit Notes (Hidden from PDF)</label>
              <input
                type="text"
                value={internalNotes}
                onChange={(e) => setInternalNotes(e.target.value)}
                placeholder="Internal remarks..."
                className="w-full h-8.5 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </div>

        {/* Sticky Footer Actions */}
        <footer className="px-4 py-3 bg-[#F8FAFC] dark:bg-slate-950 border-t border-[#CBD5E1] dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-8.5 px-3.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={!partyId || saving}
              onClick={() => handleSubmit('DRAFT', false)}
              className="h-8.5 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50 text-xs font-bold cursor-pointer"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={!partyId || saving}
              onClick={() => handleSubmit('ISSUED', false)}
              className="h-8.5 px-3.5 rounded-xl bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{mode === 'edit' ? 'Update Advice' : 'Save & Issue Advice'}</span>
            </button>
            <button
              type="button"
              disabled={!partyId || saving}
              onClick={() => handleSubmit('ISSUED', true)}
              className="h-8.5 px-3.5 rounded-xl bg-[#087A55] hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>Save &amp; Download PDF</span>
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}
