import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Search, Loader2, ArrowLeftRight, Plus, Trash2,
  AlertCircle, FileDown, CheckCircle2, Mail, Building2,
  ChevronDown, Check, Upload, Paperclip, Sparkles, History, ExternalLink
} from 'lucide-react';
import { api } from '@/lib/axios';
import { formatINR } from '@/utils/financeFormatters';
import { filterAndRankFuzzy } from '@/utils/smartFuzzyMatch';
import { formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';
import SearchableSelect from '@/components/ui/SearchableSelect';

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
      return { title: 'REFUND RECEIVED ADVICE', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Supplier'} (Refund Receivable)` };
    }
    if (purp === 'ADVANCE') {
      return { title: 'PAYMENT ADVICE – ADVANCE', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Supplier'} Advance Ledger`, cr: bank };
    }
    if (purp === 'ON_ACCOUNT') {
      return { title: 'PAYMENT ADVICE – ON ACCOUNT', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Supplier'} Ledger (On Account)`, cr: bank };
    }
    return { title: 'PAYMENT ADVICE – AGAINST BILL', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Supplier'} Ledger`, cr: bank };
  }

  if (dir === 'NO_CASH' || purp === 'CREDIT_DEBIT_ADJUSTMENT') {
    return { title: 'ADJUSTMENT ADVICE', vPrefix: 'JV', cashMoves: false, dr: 'Sales Return / Credit Note', cr: `${partyName || 'Customer'} Ledger` };
  }
  if (dir === 'PAY_OUT' || purp === 'REFUND') {
    return { title: 'REFUND PAYMENT ADVICE', vPrefix: 'PV', cashMoves: true, dr: `${partyName || 'Customer'} (Refund Payable)`, cr: bank };
  }
  if (purp === 'ADVANCE') {
    return { title: 'RECEIPT ADVICE – ADVANCE', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Customer'} Advance Liability` };
  }
  if (purp === 'ON_ACCOUNT') {
    return { title: 'RECEIPT ADVICE – ON ACCOUNT', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Customer'} Ledger (On Account)` };
  }
  return { title: 'RECEIPT ADVICE – AGAINST INVOICE', vPrefix: 'RV', cashMoves: true, dr: bank, cr: `${partyName || 'Customer'} Ledger` };
}

/**
 * Single-Screen Payment / Receipt / Refund / Adjustment Advice Builder Drawer.
 * Implements Concept Guide Screens A & B + Exact 9-Digit FY26-27 Running Numbering +
 * Attractive Searchable Party Dropdown + Customer Attachment Upload + GST/TDS Breakdown.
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
  const [partyEmail, setPartyEmail] = useState(editingAdvice?.partyEmail || initialParty?.email || '');
  const [partyPhone, setPartyPhone] = useState(editingAdvice?.partyPhone || initialParty?.phone || '');

  // Executive Searchable Dropdown State
  const [partyDropdownOpen, setPartyDropdownOpen] = useState(false);
  const [partySearch, setPartySearch] = useState('');
  const [dropdownScope, setDropdownScope] = useState(editingAdvice?.partyType || initialParty?.partyType || 'SUPPLIER');
  const dropdownRef = useRef(null);
  const searchInputRef = useRef(null);

  const [direction, setDirection] = useState(
    editingAdvice?.direction || ((initialParty?.partyType || 'SUPPLIER') === 'CUSTOMER' ? 'MONEY_IN' : 'PAY_OUT')
  );
  const [purpose, setPurpose] = useState(editingAdvice?.purpose || 'AGAINST_BILL');
  const [paymentMode, setPaymentMode] = useState(editingAdvice?.paymentMode || 'NEFT');
  const [bankAccountId, setBankAccountId] = useState(
    editingAdvice ? (editingAdvice.bankAccountId ? String(editingAdvice.bankAccountId) : '') : null
  );
  const [referenceNo, setReferenceNo] = useState(editingAdvice?.referenceNo || '');
  const [customerRefAdviceNo, setCustomerRefAdviceNo] = useState(editingAdvice?.customerRefAdviceNo || '');
  const [customerAdviceFileUrl, setCustomerAdviceFileUrl] = useState(editingAdvice?.customerAdviceFileUrl || '');
  const [customerAdviceFileName, setCustomerAdviceFileName] = useState(editingAdvice?.customerAdviceFileName || '');
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');

  const [amount, setAmount] = useState(editingAdvice ? String(editingAdvice.netAmount) : '');
  const [tdsAmount, setTdsAmount] = useState(editingAdvice ? String(editingAdvice.tdsAmount || 0) : '0');
  const [showTaxFields, setShowTaxFields] = useState(
    Boolean(editingAdvice?.purpose === 'ADVANCE' && Number(editingAdvice?.gstRate || 0) > 0)
  );
  const [gstRate, setGstRate] = useState(editingAdvice?.purpose === 'ADVANCE' ? String(editingAdvice.gstRate || 0) : '0');
  const [localError, setLocalError] = useState('');

  const [narration, setNarration] = useState(editingAdvice?.narration || '');
  const [internalNotes, setInternalNotes] = useState(editingAdvice?.internalNotes || '');
  const [syncToLedger, setSyncToLedger] = useState(editingAdvice ? Boolean(editingAdvice.syncToLedger) : true);

  const [loadingContext, setLoadingContext] = useState(false);
  const [allocRows, setAllocRows] = useState(() => {
    if (editingAdvice?.allocations?.length) {
      return editingAdvice.allocations
        .filter((a) => !['ADVANCE_ADJUST', 'ON_ACCOUNT', 'ADVANCE_DEPOSIT', 'EXCESS_ADVANCE'].includes(a.docType))
        .map((a) => ({
          docType: a.docType,
          docId: a.docId,
          docNo: a.docNo,
          docDate: a.docDate || '',
          details: a.details || '',
          docAmount: Number(a.docAmount || 0),
          pendingBefore: Number(a.pendingBefore || 0),
          taxableAmount: 0,
          gstAmount: 0,
          taxSummary: '',
          allocatedAmount: String(a.allocatedAmount || ''),
          isDeduction: Boolean(a.isDeduction),
          isReturnNote: a.docType === 'SALES_RETURN' || a.docType === 'PURCHASE_RETURN',
        }));
    }
    return [];
  });
  const [openAdvances, setOpenAdvances] = useState([]);
  const [advanceUseMap, setAdvanceUseMap] = useState(() => {
    if (editingAdvice?.allocations?.length) {
      const map = {};
      editingAdvice.allocations
        .filter((a) => a.docType === 'ADVANCE_ADJUST' && a.docId)
        .forEach((a) => {
          map[a.docId] = String(a.allocatedAmount || 0);
        });
      return map;
    }
    return {};
  });
  const [ledgerPreview, setLedgerPreview] = useState([]);
  const [showLedgerPreview, setShowLedgerPreview] = useState(false);

  const selectedPartyObj = useMemo(
    () => parties.find((p) => p.id === partyId) || null,
    [parties, partyId]
  );

  const resolvedBankAccountId = useMemo(() => {
    if (bankAccountId !== null) return bankAccountId;
    if (paymentMode === 'CASH') return '';
    return bankAccounts[0]?.id ? String(bankAccounts[0].id) : '';
  }, [bankAccountId, paymentMode, bankAccounts]);

  const selectedBankObj = useMemo(
    () => bankAccounts.find((b) => String(b.id) === String(resolvedBankAccountId)) || null,
    [bankAccounts, resolvedBankAccountId]
  );

  const liveBankDisplayName = selectedBankObj
    ? `${selectedBankObj.name}${selectedBankObj.account_number ? ` (${selectedBankObj.account_number})` : ''}`
    : paymentMode;

  const rulePreview = previewRule(partyType, direction, purpose, selectedPartyObj?.name, liveBankDisplayName);

  // Close floating searchable party dropdown on click outside / Escape + auto-focus search
  useEffect(() => {
    if (!partyDropdownOpen) return undefined;
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setPartyDropdownOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setPartyDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    const focusTimer = setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [partyDropdownOpen]);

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
      } catch {
        // Ignore if new endpoints await backend restart
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [mode, adviceDate, partyType, direction, purpose]);

  // Fetch party pending bills, return notes, open advances & ledger timeline when party changes
  useEffect(() => {
    let active = true;
    const t = setTimeout(async () => {
      if (!partyId) {
        if (active) {
          setOpenAdvances([]);
          setLedgerPreview([]);
        }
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
        setLedgerPreview(ctx.ledgerPreview || []);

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
            taxableAmount: Number(d.taxableAmount || 0),
            gstAmount: Number(d.gstAmount || 0),
            taxSummary: d.taxSummary || '',
            allocatedAmount: '',
            isDeduction: Boolean(d.isReturnNote),
            isReturnNote: Boolean(d.isReturnNote),
          }));
          setAllocRows(merged);
        } else if (mode === 'edit' && ctx.pendingDocuments?.length) {
          // Enrich existing edit rows with live DB invoice taxable/GST metadata
          const docLookup = new Map(ctx.pendingDocuments.map((d) => [`${d.docType}::${d.docId}`, d]));
          setAllocRows((prev) => prev.map((r) => {
            const match = docLookup.get(`${r.docType}::${r.docId}`);
            return match
              ? { ...r, taxableAmount: Number(match.taxableAmount || 0), gstAmount: Number(match.gstAmount || 0), taxSummary: match.taxSummary || '' }
              : r;
          }));
        }
      } catch {
        // Fallback smoothly using ledger endpoint if open-context awaits restart
        if (active) {
          setOpenAdvances([]);
          setLedgerPreview([]);
        }
      } finally {
        if (active) setLoadingContext(false);
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [partyId, partyType, mode, editingAdvice]);

  const handlePurposeChange = (nextPurpose) => {
    setPurpose(nextPurpose);
    setLocalError('');
    if (nextPurpose !== 'ADVANCE') {
      setShowTaxFields(false);
      setGstRate('0');
    }
    setAllocRows((prev) => prev.map((r) => {
      const isRet = r.isReturnNote || r.docType === 'SALES_RETURN' || r.docType === 'PURCHASE_RETURN';
      if (!isRet) return r;
      return { ...r, isDeduction: nextPurpose === 'CREDIT_DEBIT_ADJUSTMENT' };
    }));
  };

  const dropdownCounts = useMemo(() => ({
    all: parties.length,
    suppliers: parties.filter((p) => p.partyType === 'SUPPLIER').length,
    customers: parties.filter((p) => p.partyType === 'CUSTOMER').length,
    withEmail: parties.filter((p) => Boolean(p.email)).length,
    active: parties.filter((p) => (p.txnsCount || 0) > 0 || Math.abs(p.closingBalance || 0) >= 0.01 || (p.openAdvanceBalance || 0) > 0).length,
  }), [parties]);

  const filteredDropdownParties = useMemo(() => {
    const scoped = parties.filter((p) => {
      if (dropdownScope === 'SUPPLIER') return p.partyType === 'SUPPLIER';
      if (dropdownScope === 'CUSTOMER') return p.partyType === 'CUSTOMER';
      if (dropdownScope === 'EMAIL') return Boolean(p.email);
      if (dropdownScope === 'ACTIVE') return (p.txnsCount || 0) > 0 || Math.abs(p.closingBalance || 0) >= 0.01 || (p.openAdvanceBalance || 0) > 0;
      return true;
    });
    if (!partySearch.trim()) return scoped;
    return filterAndRankFuzzy(scoped, partySearch, (p) => [
      p.name,
      p.partyType,
      p.email,
      p.phone,
      p.gstin,
      p.pan,
      p.address,
      p.id,
      Array.isArray(p.billRefs) ? p.billRefs.join(' ') : '',
    ]);
  }, [parties, dropdownScope, partySearch]);

  const handleSelectParty = (p) => {
    setPartyId(p.id);
    setPartyType(p.partyType);
    setDropdownScope(p.partyType);
    setPartyEmail(p.email || '');
    setPartyPhone(p.phone || '');
    setPartyDropdownOpen(false);
    setPartySearch('');
    if (mode === 'create') {
      setDirection(p.partyType === 'CUSTOMER' ? 'MONEY_IN' : 'PAY_OUT');
    }
  };

  const handlePartyTypeSwitch = (nextType) => {
    setPartyType(nextType);
    setDropdownScope(nextType);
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
      setPartyDropdownOpen(true);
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

  const billAdjustedSummary = (purpose === 'ADVANCE' || purpose === 'ON_ACCOUNT') ? 0 : totalAllocatedBills;
  const advanceCreatedSummary = useMemo(() => {
    if (purpose === 'ADVANCE') return netCashNum;
    if (purpose === 'AGAINST_BILL') {
      return round2(Math.max(0, netCashNum - Math.max(0, totalAllocatedBills - totalAdvUsed)));
    }
    return 0;
  }, [purpose, netCashNum, totalAllocatedBills, totalAdvUsed]);

  // Real GST breakdown fetched from underlying invoice(s) — pro-rated to allocated amounts
  const allocatedInvoiceTaxSummary = useMemo(() => {
    if (purpose !== 'AGAINST_BILL') return { taxableAmount: 0, gstAmount: 0 };
    let taxableSum = 0;
    let gstSum = 0;
    allocRows.forEach((r) => {
      const alloc = round2(r.allocatedAmount);
      if (alloc <= 0 || r.isDeduction) return;
      const docGrand = round2(r.docAmount);
      const docTax = round2(r.gstAmount);
      const docTaxable = round2(r.taxableAmount);
      if (docGrand > 0 && docTax > 0) {
        const ratio = Math.min(1, alloc / docGrand);
        taxableSum = round2(taxableSum + docTaxable * ratio);
        gstSum = round2(gstSum + docTax * ratio);
      }
    });
    return { taxableAmount: taxableSum, gstAmount: gstSum };
  }, [purpose, allocRows]);

  // Inclusive-only GST split strictly for ADVANCE vouchers (Taxable + GST === Net Payment)
  const advanceTaxSplit = useMemo(() => {
    if (purpose !== 'ADVANCE' || !showTaxFields) {
      return { taxableAmount: 0, gstRate: 0, gstAmount: 0 };
    }
    const rate = round2(gstRate);
    if (rate <= 0 || netCashNum <= 0) {
      return { taxableAmount: 0, gstRate: 0, gstAmount: 0 };
    }
    const taxable = round2(netCashNum / (1 + rate / 100));
    const gst = round2(netCashNum - taxable);
    return { taxableAmount: taxable, gstRate: rate, gstAmount: gst };
  }, [purpose, showTaxFields, gstRate, netCashNum]);

  const againstBillMissingAlloc = purpose === 'AGAINST_BILL' && totalAllocatedBills <= 0;

  const handleAutoAllocateFifo = () => {
    let remainingPool = round2(netCashNum + totalAdvUsed + tdsNum);
    if (remainingPool <= 0) return;
    setLocalError('');
    setAllocRows((prev) => prev.map((r) => {
      if (r.isDeduction) return r;
      const cap = round2(r.pendingBefore || r.docAmount || 0);
      if (cap <= 0 || remainingPool <= 0) return { ...r, allocatedAmount: '' };
      const take = round2(Math.min(cap, remainingPool));
      remainingPool = round2(remainingPool - take);
      return { ...r, allocatedAmount: String(take) };
    }));
  };

  const handleToggleTaxFields = () => {
    setShowTaxFields((prev) => {
      const next = !prev;
      if (!next) setGstRate('0');
      else if (Number(gstRate) <= 0) setGstRate('5');
      return next;
    });
  };

  const handleAttachmentUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const maxBytes = 25 * 1024 * 1024;
    const fileMb = (file.size / (1024 * 1024)).toFixed(2);
    if (file.size > maxBytes) {
      setAttachmentError(`File "${file.name}" (${fileMb} MB) is too large. Maximum allowed upload size is 25 MB.`);
      return;
    }

    try {
      setUploadingAttachment(true);
      setAttachmentError('');
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.post('/finance/payment-advices/upload-attachment', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data?.success && res.data.data) {
        setCustomerAdviceFileUrl(res.data.data.url);
        setCustomerAdviceFileName(res.data.data.fileName);
      }
    } catch (err) {
      const status = err.response?.status;
      const serverMsg = err.response?.data?.error || err.response?.data?.message || '';
      if (status === 413 || /too large|LIMIT_FILE_SIZE|Entity Too Large/i.test(serverMsg || err.message || '')) {
        setAttachmentError(
          `File "${file.name}" (${fileMb} MB) is too large for the server limit (413 Request Entity Too Large). Please compress the file or upload a smaller PDF/image.`
        );
      } else {
        setAttachmentError(serverMsg || 'Failed to upload attachment.');
      }
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleSubmit = (targetStatus, downloadAfter = false) => {
    if (!partyId || saving) return;
    if (purpose === 'AGAINST_BILL' && totalAllocatedBills <= 0) {
      setLocalError('For Against Bill settlement, allocate an amount to one or more invoice/bill rows — or change Purpose to Advance Payment or On Account.');
      return;
    }
    setLocalError('');
    const advanceAdjustIds = purpose === 'ADVANCE'
      ? []
      : openAdvances
          .map((adv) => ({
            advanceId: adv.id,
            adviceNo: adv.adviceNo,
            advanceDate: adv.advanceDate,
            balanceAmount: adv.balanceAmount,
            amount: round2(advanceUseMap[adv.id] || 0),
          }))
          .filter((a) => a.amount > 0);

    const submitTaxable = purpose === 'AGAINST_BILL'
      ? allocatedInvoiceTaxSummary.taxableAmount
      : (purpose === 'ADVANCE' ? advanceTaxSplit.taxableAmount : 0);
    const submitGstRate = purpose === 'ADVANCE' ? advanceTaxSplit.gstRate : 0;
    const submitGstAmount = purpose === 'AGAINST_BILL'
      ? allocatedInvoiceTaxSummary.gstAmount
      : (purpose === 'ADVANCE' ? advanceTaxSplit.gstAmount : 0);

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
      bankAccountId: rulePreview.cashMoves && resolvedBankAccountId ? resolvedBankAccountId : null,
      bankAccountName: selectedBankObj ? liveBankDisplayName : '',
      referenceNo,
      customerRefAdviceNo,
      customerAdviceFileUrl: customerAdviceFileUrl || null,
      customerAdviceFileName: customerAdviceFileName || null,
      amount: netCashNum,
      taxableAmount: submitTaxable,
      gstRate: submitGstRate,
      gstAmount: submitGstAmount,
      tdsAmount: tdsNum,
      narration,
      internalNotes,
      status: targetStatus,
      syncToLedger,
      allocations: (purpose === 'ADVANCE' || purpose === 'ON_ACCOUNT')
        ? []
        : allocRows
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
                9-Digit #{adviceNo || '...'} • {voucherNo || '...'} • FY {finYearLabel}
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
          {(error || localError) && (
            <div className="p-2.5 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 text-[#B4232F] dark:text-rose-300 font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{localError || error}</span>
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
                <SearchableSelect
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                >
                  <option value="PAY_OUT">Pay Out (Payment Dr Party)</option>
                  <option value="MONEY_IN">Money In (Receipt Cr Party)</option>
                  <option value="NO_CASH">No Cash (CN / DN Set-Off)</option>
                </SearchableSelect>
              </div>

              <div>
                <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-1">3. Purpose</label>
                <SearchableSelect
                  value={purpose}
                  onChange={(e) => handlePurposeChange(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                >
                  <option value="AGAINST_BILL">Against Bill (Settle Existing Invoices)</option>
                  <option value="ADVANCE">Advance Payment (Pre-Invoice Deposit)</option>
                  <option value="ON_ACCOUNT">On Account (General Ledger Settlement - No Invoice Link)</option>
                  {partyType === 'CUSTOMER' ? (
                    <option value="REFUND">Refund Paid to Customer</option>
                  ) : (
                    <option value="REFUND_RECEIVED">Refund Received from Supplier</option>
                  )}
                  <option value="CREDIT_DEBIT_ADJUSTMENT">Credit / Debit Note Adjustment</option>
                </SearchableSelect>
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

          {/* 2. Executive Floating Searchable Party Dropdown + Running No & Date */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7 space-y-2 rounded-xl border border-[#CBD5E1] dark:border-slate-700 p-3 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2">
                <label className="font-black text-[11px] uppercase text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#3646C9]" />
                  <span>Select {partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} *</span>
                </label>
                <span className="text-[10px] font-mono text-slate-400">
                  {dropdownCounts.suppliers} Sup • {dropdownCounts.customers} Cust
                </span>
              </div>

              {/* Searchable Dropdown Combobox Container */}
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setPartyDropdownOpen((o) => !o)}
                  className={`w-full min-h-[42px] px-3 py-1.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer shadow-2xs ${
                    partyDropdownOpen
                      ? 'border-[#3646C9] ring-2 ring-[#3646C9]/20 bg-indigo-50/30 dark:bg-slate-950'
                      : 'border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 hover:border-[#3646C9]/60'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    {selectedPartyObj ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="w-6 h-6 rounded-full bg-[#3646C9]/10 text-[#3646C9] dark:text-indigo-300 font-black text-[10.5px] inline-flex items-center justify-center shrink-0">
                          {selectedPartyObj.name?.slice(0, 2).toUpperCase() || 'PT'}
                        </span>
                        <span className="font-black text-[#14213D] dark:text-slate-100 truncate max-w-[190px]">
                          {selectedPartyObj.name}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-black border ${
                          selectedPartyObj.partyType === 'CUSTOMER'
                            ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border-[#087A55]/25'
                            : 'bg-indigo-50 dark:bg-indigo-500/15 text-[#3646C9] dark:text-indigo-400 border-[#3646C9]/25'
                        }`}>
                          {selectedPartyObj.partyType}
                        </span>
                        {(selectedPartyObj.openAdvanceBalance || 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FEF4E6] text-[#8A5300] text-[9.5px] font-mono font-bold">
                            Adv {formatINR(selectedPartyObj.openAdvanceBalance)}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-400 font-semibold flex items-center gap-1.5">
                        <Search className="w-3.5 h-3.5 text-[#3646C9]" />
                        <span>Click to search &amp; choose {partyType === 'CUSTOMER' ? 'customer' : 'supplier'}...</span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedPartyObj && Math.abs(selectedPartyObj.closingBalance || 0) >= 0.01 && (
                      <span className={`text-[10.5px] font-mono font-black hidden sm:inline ${
                        selectedPartyObj.closingBalance > 0
                          ? 'text-[#B4232F] dark:text-rose-400'
                          : 'text-[#087A55] dark:text-emerald-400'
                      }`}>
                        {formatINR(Math.abs(selectedPartyObj.closingBalance))} {selectedPartyObj.closingBalance >= 0 ? 'Dr' : 'Cr'}
                      </span>
                    )}
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${partyDropdownOpen ? 'rotate-180 text-[#3646C9]' : ''}`} />
                  </div>
                </button>

                {partyDropdownOpen && (
                  <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-2xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                    {/* Sticky Search Bar inside Dropdown */}
                    <div className="p-2.5 border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/90 space-y-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-[#3646C9] dark:text-indigo-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          ref={searchInputRef}
                          type="text"
                          value={partySearch}
                          onChange={(e) => setPartySearch(e.target.value)}
                          placeholder="Search name, email, phone, GSTIN, PAN, bill/PO ref..."
                          className="w-full h-9 pl-9 pr-8 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#14213D] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#3646C9]/30"
                        />
                        {partySearch && (
                          <button
                            type="button"
                            onClick={() => setPartySearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="flex flex-wrap items-center gap-1">
                          {[
                            { id: 'SUPPLIER', label: `Suppliers (${dropdownCounts.suppliers})` },
                            { id: 'CUSTOMER', label: `Customers (${dropdownCounts.customers})` },
                            { id: 'EMAIL', label: `With Email (${dropdownCounts.withEmail})` },
                            { id: 'ACTIVE', label: `With Bal/Txn (${dropdownCounts.active})` },
                            { id: 'ALL', label: `All (${dropdownCounts.all})` },
                          ].map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setDropdownScope(tab.id)}
                              className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                                dropdownScope === tab.id
                                  ? 'bg-[#3646C9] text-white'
                                  : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-[#EEF2F8] dark:hover:bg-slate-800'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                        <span className="text-[10px] font-mono font-bold text-slate-400">
                          {filteredDropdownParties.length} match(es)
                        </span>
                      </div>
                    </div>

                    {/* Dropdown Option Cards */}
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800">
                      {filteredDropdownParties.length === 0 ? (
                        <div className="py-8 px-4 text-center text-slate-400 space-y-1">
                          <div className="font-bold">No matching parties found.</div>
                          {parties.length === 0 && (
                            <div className="text-[11px]">Check if your backend server is running to load Supplier &amp; Customer master data.</div>
                          )}
                        </div>
                      ) : (
                        filteredDropdownParties.slice(0, 100).map((p) => {
                          const isSelected = p.id === partyId;
                          const bills = Array.isArray(p.billRefs) ? p.billRefs : [];
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectParty(p)}
                              className={`w-full px-3 py-2 text-left transition-colors flex items-start justify-between gap-2.5 cursor-pointer ${
                                isSelected
                                  ? 'bg-indigo-50/90 dark:bg-indigo-950/60'
                                  : 'hover:bg-[#F3F6FB] dark:hover:bg-slate-800/80'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isSelected && <Check className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400 shrink-0" />}
                                  <span className="font-black text-[#14213D] dark:text-slate-100 text-xs">{p.name}</span>
                                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-black border ${
                                    p.partyType === 'CUSTOMER'
                                      ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border-[#087A55]/25'
                                      : 'bg-indigo-50 dark:bg-indigo-500/15 text-[#3646C9] dark:text-indigo-400 border-[#3646C9]/25'
                                  }`}>
                                    {p.partyType}
                                  </span>
                                  {p.isExpenseParty && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-bold text-slate-500">Service Vendor</span>
                                  )}
                                  {p.txnsCount > 0 && (
                                    <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-[9px] font-bold text-slate-600 dark:text-slate-300">
                                      {p.txnsCount} txn
                                    </span>
                                  )}
                                  {(p.openAdvanceBalance || 0) > 0 && (
                                    <span className="px-1.5 py-0.2 rounded bg-[#FEF4E6] text-[#8A5300] text-[9px] font-mono font-bold">
                                      Adv: {formatINR(p.openAdvanceBalance)}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 font-mono">
                                  {p.email && (
                                    <span className="text-[#087A55] dark:text-emerald-400 inline-flex items-center gap-0.5">
                                      <Mail className="w-3 h-3" /> {p.email}
                                    </span>
                                  )}
                                  {p.phone && <span>Ph: {p.phone}</span>}
                                  {p.gstin && <span>GSTIN: {p.gstin}</span>}
                                </div>

                                {bills.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                    {bills.slice(0, 4).map((b) => (
                                      <span key={b} className="px-1.5 py-0.2 rounded bg-white dark:bg-slate-800 border border-[#CBD5E1] dark:border-slate-700 font-mono text-[9px] font-bold">
                                        {b}
                                      </span>
                                    ))}
                                    {bills.length > 4 && <span className="text-[9px] font-bold text-[#3646C9]">+{bills.length - 4}</span>}
                                  </div>
                                )}
                              </div>

                              <div className="text-right shrink-0">
                                <div className={`font-mono font-black text-[11.5px] tabular-nums ${
                                  (p.closingBalance || 0) > 0
                                    ? 'text-[#B4232F] dark:text-rose-400'
                                    : (p.closingBalance || 0) < 0
                                      ? 'text-[#087A55] dark:text-emerald-400'
                                      : 'text-slate-400'
                                }`}>
                                  {formatINR(Math.abs(p.closingBalance || 0))}
                                </div>
                                <div className="text-[9px] font-bold text-slate-400">
                                  {(p.closingBalance || 0) >= 0 ? 'Dr' : 'Cr'}
                                </div>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {selectedPartyObj && (
                <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-slate-500">
                    <span>GSTIN: <strong>{selectedPartyObj.gstin || 'Unregistered'}</strong> • PAN: <strong>{selectedPartyObj.pan || '-'}</strong></span>
                    {selectedPartyObj.contactPerson && <span>Contact: {selectedPartyObj.contactPerson}</span>}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[9.5px] font-bold text-slate-400 uppercase">Email (from Master Data)</span>
                      <input
                        type="email"
                        value={partyEmail}
                        onChange={(e) => setPartyEmail(e.target.value)}
                        placeholder="Enter email for Advice & Auto-Save"
                        className="w-full h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <span className="block text-[9.5px] font-bold text-slate-400 uppercase">Phone / WhatsApp</span>
                      <input
                        type="text"
                        value={partyPhone}
                        onChange={(e) => setPartyPhone(e.target.value)}
                        className="w-full h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                      />
                    </div>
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
                  <SearchableSelect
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
                  </SearchableSelect>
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
                <label className="block font-bold text-[10.5px] uppercase text-slate-500 mb-0.5">Live Bank / Cash Account</label>
                <SearchableSelect
                  disabled={!rulePreview.cashMoves}
                  value={resolvedBankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                >
                  {bankAccounts.length === 0 ? (
                    <option value="">No live Bank Master accounts found (Cash / Ledger)</option>
                  ) : (
                    <>
                      <option value="">
                        {paymentMode === 'CASH' ? 'Cash-in-Hand (No Bank Transfer)' : 'Select Live Bank Account'}
                      </option>
                      {bankAccounts.map((b) => (
                        <option key={b.id} value={String(b.id)}>
                          {b.name}{b.bank_name ? ` — ${b.bank_name}` : ''}{b.account_number ? ` (${b.account_number})` : ''}
                        </option>
                      ))}
                    </>
                  )}
                </SearchableSelect>
              </div>
            </div>
          </div>

          {/* 3. Amount, TDS, Optional GST Advance Breakdown, Customer Advice Attachment & Ledger Sync */}
          <div className="space-y-2.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 p-3 bg-white dark:bg-slate-900">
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
                  onChange={(e) => {
                    setAmount(e.target.value);
                    setLocalError('');
                  }}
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
                  placeholder="Cust Ref / Advice No"
                  className="w-full h-9 px-2.5 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="flex flex-col justify-end gap-1 pb-1">
                <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] font-bold">
                  <input
                    type="checkbox"
                    checked={syncToLedger}
                    onChange={(e) => setSyncToLedger(e.target.checked)}
                    className="rounded accent-[#3646C9]"
                  />
                  <span>Post to Party Ledger &amp; Bank</span>
                </label>
                {purpose === 'ADVANCE' ? (
                  <button
                    type="button"
                    onClick={handleToggleTaxFields}
                    className="text-left text-[10.5px] font-bold text-[#3646C9] hover:underline cursor-pointer"
                  >
                    {showTaxFields ? '− Hide Advance GST Split' : '+ Record GST on Advance (Incl. Split)'}
                  </button>
                ) : (
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {purpose === 'AGAINST_BILL'
                      ? 'GST fetched from linked invoice(s)'
                      : 'No GST calculated on payment'}
                  </span>
                )}
              </div>
            </div>

            {purpose === 'AGAINST_BILL' && allocatedInvoiceTaxSummary.gstAmount > 0 && (
              <div className="px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#CBD5E1] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                <span className="font-bold text-slate-600 dark:text-slate-300">
                  Invoice GST Reference (Derived from Linked Bills — Not Added to Payment):
                </span>
                <span className="font-mono font-bold text-[#087A55] dark:text-emerald-400">
                  Taxable {formatINR(allocatedInvoiceTaxSummary.taxableAmount)} + GST {formatINR(allocatedInvoiceTaxSummary.gstAmount)} = {formatINR(round2(allocatedInvoiceTaxSummary.taxableAmount + allocatedInvoiceTaxSummary.gstAmount))}
                </span>
              </div>
            )}

            {purpose === 'ADVANCE' && showTaxFields && (
              <div className="p-2.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E3E8F0] dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
                    Advance GST Voucher Split (Tax-Inclusive Inside Net Payment)
                  </span>
                  <span className="font-mono text-[10.5px] font-bold text-[#087A55] dark:text-emerald-400">
                    Taxable {formatINR(advanceTaxSplit.taxableAmount)} + GST {advanceTaxSplit.gstRate}% ({formatINR(advanceTaxSplit.gstAmount)}) = {formatINR(netCashNum)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-bold text-[10px] uppercase text-slate-500 mb-0.5">Taxable Base (Auto Incl.)</label>
                    <input
                      type="text"
                      readOnly
                      value={formatINR(advanceTaxSplit.taxableAmount)}
                      className="w-full h-8 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-slate-100 dark:bg-slate-900 font-mono text-right text-slate-700 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-[10px] uppercase text-slate-500 mb-0.5">Advance GST Rate (%)</label>
                    <SearchableSelect
                      value={gstRate}
                      onChange={(e) => setGstRate(e.target.value)}
                      className="w-full h-8 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold"
                    >
                      <option value="0">0% (No Advance GST)</option>
                      <option value="5">5% GST</option>
                      <option value="12">12% GST</option>
                      <option value="18">18% GST</option>
                      <option value="28">28% GST</option>
                    </SearchableSelect>
                  </div>
                  <div>
                    <label className="block font-bold text-[10px] uppercase text-slate-500 mb-0.5">GST Included in Payment</label>
                    <input
                      type="text"
                      readOnly
                      value={formatINR(advanceTaxSplit.gstAmount)}
                      className="w-full h-8 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-slate-100 dark:bg-slate-900 font-mono text-right font-bold text-[#3646C9] dark:text-indigo-300"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Customer / Party Advice Attachment Upload (Concept Guide Page 3) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3E8F0] dark:border-slate-800">
              <div className="flex items-center gap-2 text-[11px]">
                <Paperclip className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="font-bold text-slate-600 dark:text-slate-300">Party / Customer Advice Copy (Optional):</span>
                {customerAdviceFileUrl ? (
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 font-bold">
                    <a href={customerAdviceFileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                      <span>{customerAdviceFileName || 'Attached File'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => { setCustomerAdviceFileUrl(''); setCustomerAdviceFileName(''); }}
                      className="text-[#B4232F] hover:underline ml-1 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <span className="text-slate-400">Attach customer remittance PDF / payment screenshot</span>
                )}
              </div>

              <label className="h-7.5 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 hover:bg-indigo-50 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer">
                {uploadingAttachment ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3646C9]" /> : <Upload className="w-3.5 h-3.5 text-[#3646C9]" />}
                <span>{uploadingAttachment ? 'Uploading...' : 'Attach File'}</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx"
                  className="hidden"
                  onChange={handleAttachmentUpload}
                />
              </label>
            </div>
            {attachmentError && (
              <div className="p-2.5 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/40 text-[#B4232F] dark:text-rose-300 text-[11px] font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{attachmentError}</span>
              </div>
            )}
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
                {purpose === 'ADVANCE'
                  ? 'Advance Deposit (Pre-Invoice — No Bill Allocation)'
                  : purpose === 'ON_ACCOUNT'
                    ? 'On-Account General Settlement (No Invoice Link)'
                    : 'Pending Documents & Allocation Grid'} {loadingContext && <Loader2 className="w-3.5 h-3.5 inline animate-spin ml-1" />}
              </span>
              {purpose !== 'ADVANCE' && purpose !== 'ON_ACCOUNT' && (
                <div className="flex items-center gap-1.5">
                  {allocRows.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAutoAllocateFifo}
                      disabled={poolTotal <= 0}
                      className="h-6.5 px-2 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-40 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" /> Auto-Allocate (FIFO)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAllocRows((p) => ([
                      ...p,
                      {
                        docType: partyType === 'CUSTOMER' ? 'SALES_INVOICE' : 'PURCHASE_ORDER',
                        docId: null,
                        docNo: '',
                        docDate: adviceDate,
                        details: 'Manual Bill / Note Entry',
                        docAmount: 0,
                        pendingBefore: 0,
                        taxableAmount: 0,
                        gstAmount: 0,
                        taxSummary: '',
                        allocatedAmount: '',
                        isDeduction: false,
                      },
                    ]))}
                    className="h-6.5 px-2 rounded-lg bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Custom Row
                  </button>
                </div>
              )}
            </div>

            {againstBillMissingAlloc && (
              <div className="px-3 py-2 bg-[#FEF4E6] dark:bg-amber-950/30 border-b border-[#8A5300]/25 text-[#8A5300] dark:text-amber-300 text-[11px] font-semibold flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Purpose is <strong>Against Bill</strong>: allocate an amount to at least one invoice below (or click <strong>Full</strong> / <strong>Auto-Allocate</strong>), or switch Purpose to <strong>Advance Payment</strong> / <strong>On Account</strong>.
                </span>
              </div>
            )}

            {(purpose === 'ADVANCE' || purpose === 'ON_ACCOUNT') ? (
              <div className="px-4 py-5 text-center text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900">
                {purpose === 'ADVANCE' ? (
                  <span>
                    Recording <strong>{formatINR(netCashNum)}</strong> as an open pre-invoice Advance in{' '}
                    <strong>{rulePreview.dr}</strong>. It will be available to offset future invoices once booked.
                  </span>
                ) : (
                  <span>
                    Recording <strong>{formatINR(netCashNum)}</strong> directly to <strong>{partyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} Ledger (On Account)</strong>{' '}
                    with <strong>₹0.00</strong> bill allocation and <strong>₹0.00</strong> unadjusted advance created.
                  </span>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto max-h-56">
                <table className="w-full text-left text-[11.5px] min-w-[600px]">
                  <thead className="bg-[#F8FAFC] dark:bg-slate-900 text-[10px] font-bold uppercase text-slate-500 border-b border-[#E3E8F0] dark:border-slate-800">
                    <tr>
                      <th className="py-1.5 px-2.5">Document No</th>
                      <th className="py-1.5 px-2">Date</th>
                      <th className="py-1.5 px-2">Details &amp; Invoice Tax Ref</th>
                      <th className="py-1.5 px-2 text-right">Pending (₹)</th>
                      <th className="py-1.5 px-2 text-right">Allocate (₹)</th>
                      <th className="py-1.5 px-2 text-center w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800">
                    {allocRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-slate-400">
                          No open pending bills found for this party. Click &quot;+ Add Custom Row&quot; to link manually, or switch Purpose to Advance / On Account.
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
                          <td className="py-1 px-2 max-w-[190px]">
                            <div className="truncate">{r.details}</div>
                            {r.taxSummary && (
                              <div className="text-[9.5px] font-mono text-slate-400 truncate">{r.taxSummary}</div>
                            )}
                          </td>
                          <td className="py-1 px-2 text-right font-mono">{formatINR(r.pendingBefore || r.docAmount)}</td>
                          <td className="py-1 px-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              {r.pendingBefore > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLocalError('');
                                    setAllocRows((p) => p.map((x, i) => i === idx ? { ...x, allocatedAmount: String(r.pendingBefore) } : x));
                                  }}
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
                                onChange={(e) => {
                                  setLocalError('');
                                  setAllocRows((p) => p.map((x, i) => i === idx ? { ...x, allocatedAmount: e.target.value } : x));
                                }}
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
            )}

            <div className="px-3 py-2 bg-[#F8FAFC] dark:bg-slate-950/60 border-t border-[#E3E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
              <span>Payment / Receipt: <strong>{formatINR(netCashNum)}</strong></span>
              <span>Bill Adjusted: <strong className="text-[#087A55] dark:text-emerald-400">{formatINR(billAdjustedSummary)}</strong></span>
              <span className={advanceCreatedSummary > 0 ? 'text-[#3646C9] dark:text-indigo-400 font-bold' : 'text-slate-500'}>
                Advance Created: <strong>{formatINR(advanceCreatedSummary)}</strong>
              </span>
            </div>
          </div>

          {/* 6. Collapsible Party Ledger & Advance Travel Timeline (Concept Guide Page 6 Section 8) */}
          {ledgerPreview.length > 0 && (
            <div className="rounded-xl border border-[#CBD5E1] dark:border-slate-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowLedgerPreview((s) => !s)}
                className="w-full px-3 py-2 bg-[#F8FAFC] dark:bg-slate-950/60 flex items-center justify-between text-[11px] font-bold cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 text-[#14213D] dark:text-slate-200">
                  <History className="w-3.5 h-3.5 text-[#3646C9]" />
                  <span>Party Ledger &amp; Advance Travel Preview ({ledgerPreview.length} recent entries)</span>
                </span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showLedgerPreview ? 'rotate-180' : ''}`} />
              </button>
              {showLedgerPreview && (
                <div className="overflow-x-auto max-h-40 border-t border-[#E3E8F0] dark:border-slate-800">
                  <table className="w-full text-left text-[11px] font-mono">
                    <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[9.5px] uppercase text-slate-600">
                      <tr>
                        <th className="py-1 px-2.5">Date</th>
                        <th className="py-1 px-2">Ref / Entry</th>
                        <th className="py-1 px-2 text-right">Dr (₹)</th>
                        <th className="py-1 px-2.5 text-right">Cr (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800">
                      {ledgerPreview.map((l, idx) => (
                        <tr key={idx}>
                          <td className="py-1 px-2.5">{formatBankDisplayDate(l.txnDate)}</td>
                          <td className="py-1 px-2 font-sans truncate max-w-[260px]">{l.refNo} — {l.description}</td>
                          <td className="py-1 px-2 text-right text-[#3646C9]">{l.debit > 0 ? formatINR(l.debit) : '-'}</td>
                          <td className="py-1 px-2.5 text-right text-[#087A55]">{l.credit > 0 ? formatINR(l.credit) : '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* 7. Narration & Notes */}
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
              disabled={!partyId || saving || againstBillMissingAlloc}
              title={againstBillMissingAlloc ? 'Allocate at least 1 invoice row or change Purpose' : ''}
              onClick={() => handleSubmit('DRAFT', false)}
              className="h-8.5 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50 text-xs font-bold cursor-pointer"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={!partyId || saving || againstBillMissingAlloc}
              title={againstBillMissingAlloc ? 'Allocate at least 1 invoice row or change Purpose' : ''}
              onClick={() => handleSubmit('ISSUED', false)}
              className="h-8.5 px-3.5 rounded-xl bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>{mode === 'edit' ? 'Update Advice' : 'Save & Issue Advice'}</span>
            </button>
            <button
              type="button"
              disabled={!partyId || saving || againstBillMissingAlloc}
              title={againstBillMissingAlloc ? 'Allocate at least 1 invoice row or change Purpose' : ''}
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
