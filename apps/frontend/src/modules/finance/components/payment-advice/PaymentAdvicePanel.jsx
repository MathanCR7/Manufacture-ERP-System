import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus, Search, FileText, Copy, Edit3, Trash2, Mail,
  ChevronDown, ChevronRight, CheckCircle2, Clock, Send,
  Loader2, RefreshCw, AlertTriangle, Printer, Download,
  MessageCircle, Paperclip
} from 'lucide-react';
import { api } from '@/lib/axios';
import { formatINR } from '@/utils/financeFormatters';
import { downloadAuthenticatedFile, formatBankDisplayDate } from '../bank-statement/bankStatementHelpers';
import BankStatementPagination from '../bank-statement/BankStatementPagination';
import PaymentAdviceFormDrawer from './PaymentAdviceFormDrawer';
import PaymentAdviceEmailModal from './PaymentAdviceEmailModal';
import SearchableSelect from '@/components/ui/SearchableSelect';

function normalizeFallbackParty(p) {
  return {
    id: p.id,
    partyType: String(p.type || p.partyType || '').toUpperCase() === 'CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER',
    isExpenseParty: String(p.id || '').startsWith('EXP-PARTY-'),
    name: p.name,
    email: p.email || '',
    phone: p.phone || '',
    gstin: p.gstin || '',
    pan: p.pan || (p.gstin && p.gstin.length >= 12 ? p.gstin.slice(2, 12) : ''),
    address: p.address || '',
    txnsCount: Number(p.txns_count ?? p.txnsCount ?? 0),
    closingBalance: Number(p.closing_balance ?? p.closingBalance ?? 0),
    openAdvanceBalance: Number(p.openAdvanceBalance || 0),
    billRefs: Array.isArray(p.bill_refs) ? p.bill_refs : (Array.isArray(p.billRefs) ? p.billRefs : []),
  };
}

function escapeCsvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Payment & Receipt Advice Register + Complete 9-Digit FY26-27 CRUD Workspace
 * Embedded inside `/finance/ledger` (Party Ledger & Aging Analysis).
 */
function computeCurrentIndianFy() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

function normalizeLiveBankAccount(b) {
  return {
    id: String(b.legacy_bank_account_id || b.id),
    statement_account_id: String(b.statement_account_id || b.id),
    name: b.name || b.account_name || 'Bank Account',
    bank_name: b.bank_name || '',
    account_number: b.account_number || '',
    ifsc_code: b.ifsc_code || '',
    branch_name: b.branch_name || '',
    type: b.type || b.account_type || 'BANK',
    is_default: Boolean(b.is_default),
    current_balance: Number(b.current_balance ?? b.latest_balance ?? b.opening_balance ?? 0),
  };
}

export default function PaymentAdvicePanel({
  preselectedPartyId = '',
  preselectedPartyName = '',
  fallbackParties = [],
  initialOpenComposer = false,
  onLedgerDataChanged,
}) {
  const [advices, setAdvices] = useState([]);
  const [summary, setSummary] = useState({});
  const [availableFys, setAvailableFys] = useState(() => [computeCurrentIndianFy()]);
  const [unifiedParties, setUnifiedParties] = useState([]);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Register filters
  const [search, setSearch] = useState('');
  const [partyTypeFilter, setPartyTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [finYearFilter, setFinYearFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [meta, setMeta] = useState({ total: 0, page: 1, totalPages: 1 });
  const [expandedIds, setExpandedIds] = useState(() => new Set());

  // Drawer & Modals
  const [drawerState, setDrawerState] = useState(() => (
    initialOpenComposer
      ? { mode: 'create', editingAdvice: null, initialPartyId: preselectedPartyId || '' }
      : null
  ));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [emailTarget, setEmailTarget] = useState(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const effectiveParties = useMemo(() => {
    if (unifiedParties.length > 0) return unifiedParties;
    return (fallbackParties || []).map(normalizeFallbackParty);
  }, [unifiedParties, fallbackParties]);

  const loadMasterOptions = useCallback(async () => {
    try {
      const [paPartiesRes, genPartiesRes, paBanksRes, stmtBanksRes] = await Promise.allSettled([
        api.get('/finance/payment-advices/parties'),
        api.get('/finance/parties'),
        api.get('/finance/payment-advices/bank-accounts'),
        api.get('/finance/bank-statement/accounts'),
      ]);

      if (paBanksRes.status === 'fulfilled' && paBanksRes.value?.data?.success) {
        setBankAccounts((paBanksRes.value.data.data || []).map(normalizeLiveBankAccount));
      } else if (stmtBanksRes.status === 'fulfilled' && stmtBanksRes.value?.data?.success) {
        setBankAccounts((stmtBanksRes.value.data.data || []).map(normalizeLiveBankAccount));
      }

      if (paPartiesRes.status === 'fulfilled' && paPartiesRes.value?.data?.success) {
        setUnifiedParties(paPartiesRes.value.data.data || []);
        setBackendUnavailable(false);
      } else {
        if (paPartiesRes.status === 'rejected' && paPartiesRes.reason?.response?.status === 404) {
          setBackendUnavailable(true);
        }
        if (genPartiesRes.status === 'fulfilled' && genPartiesRes.value?.data?.success) {
          setUnifiedParties((genPartiesRes.value.data.data || []).map(normalizeFallbackParty));
        }
      }
    } catch (err) {
      console.error('Failed to load payment advice master options:', err);
    }
  }, []);

  const loadAdvices = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/finance/payment-advices', {
        params: {
          search: search.trim() || undefined,
          partyType: partyTypeFilter,
          status: statusFilter,
          finYear: finYearFilter,
          from: fromDate || undefined,
          to: toDate || undefined,
          page,
          limit: pageSize,
        },
      });
      if (res.data?.success) {
        setBackendUnavailable(false);
        setAdvices(res.data.rows || []);
        setSummary(res.data.summary || {});
        if (Array.isArray(res.data.availableFinYears) && res.data.availableFinYears.length > 0) {
          setAvailableFys((prev) => Array.from(new Set([computeCurrentIndianFy(), ...res.data.availableFinYears, ...prev])));
        }
        setMeta(res.data.meta || { total: 0, page: 1, totalPages: 1 });
      }
    } catch (err) {
      if (err.response?.status === 404) {
        setBackendUnavailable(true);
      } else {
        setErrorMsg(err.response?.data?.error || 'Failed to load payment advices.');
      }
    } finally {
      setLoading(false);
    }
  }, [search, partyTypeFilter, statusFilter, finYearFilter, fromDate, toDate, page, pageSize]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadMasterOptions();
    }, 0);
    return () => clearTimeout(t);
  }, [loadMasterOptions]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadAdvices();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAdvices]);

  const toggleExpand = (id) => {
    setExpandedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const handleDownloadPdf = async (row, copyType = 'ORIGINAL') => {
    try {
      const slug = String(row.partyName || 'Party').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24);
      const suffix = copyType === 'DUPLICATE' ? '_DUPLICATE' : '';
      await downloadAuthenticatedFile(
        `/finance/payment-advices/${encodeURIComponent(row.id)}/pdf?copyType=${copyType}`,
        `${row.seriesCode || 'PA'}_${row.adviceNo}_${slug}${suffix}.pdf`,
        'application/pdf'
      );
      loadAdvices();
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to download Payment Advice PDF.');
    }
  };

  const handlePrintPreview = async (row, copyType = 'ORIGINAL') => {
    try {
      const res = await api.get(
        `/finance/payment-advices/${encodeURIComponent(row.id)}/pdf?copyType=${copyType}&inline=1`,
        { responseType: 'blob' }
      );
      const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const win = window.open(blobUrl, '_blank');
      if (win) {
        win.addEventListener('load', () => win.print?.(), { once: true });
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      loadAdvices();
    } catch {
      setErrorMsg('Failed to open PDF print preview.');
    }
  };

  const handleWhatsAppShare = async (row) => {
    const billsTxt = (row.allocations || [])
      .map((a) => `• ${a.docNo}: ${a.isDeduction ? `(${formatINR(a.allocatedAmount)})` : formatINR(a.allocatedAmount)}`)
      .join('\n');
    const text = [
      `*${row.adviceTitle}* #${row.adviceNo} (${row.voucherNo})`,
      `Party: ${row.partyName}`,
      `Date: ${formatBankDisplayDate(row.adviceDate)}`,
      `Net Amount: *${formatINR(row.netAmount)}*`,
      `Mode / Ref: ${row.paymentMode} / ${row.referenceNo || 'N/A'}`,
      billsTxt ? `\nDetails:\n${billsTxt}` : '',
    ].filter(Boolean).join('\n');

    const digits = String(row.partyPhone || '').replace(/[^0-9]/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    if (waPhone.length >= 10) {
      window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      setSuccessMsg(`WhatsApp message for #${row.adviceNo} copied to clipboard (no party phone saved).`);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      '9-Digit Advice No', 'Voucher No', 'Series', 'FY', 'Date', 'Party Name', 'Party Type',
      'Email', 'Phone', 'GSTIN', 'Advice Title', 'Purpose', 'Mode', 'Reference', 'Bank Account',
      'Gross Amount', 'Taxable Amount', 'GST Amount', 'Advance Adjusted', 'TDS Amount',
      'Net Amount', 'Unallocated Advance', 'Status', 'Sent Status',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...advices.map((r) => [
        r.adviceNo, r.voucherNo, r.seriesCode, r.financialYear, r.adviceDate,
        r.partyName, r.partyType, r.partyEmail, r.partyPhone, r.partyGstin,
        r.adviceTitle, r.purpose, r.paymentMode, r.referenceNo, r.bankAccountName,
        r.grossAmount, r.taxableAmount, r.gstAmount, r.advanceAdjusted, r.tdsAmount,
        r.netAmount, r.unallocatedAdvance, r.status, r.sentStatus,
      ].map(escapeCsvCell).join(',')),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payment_advices_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveAdvice = async (payload, downloadPdfAfter = false) => {
    try {
      setSaving(true);
      setFormError('');
      const isEdit = drawerState?.mode === 'edit' && drawerState?.editingAdvice?.id;
      const res = isEdit
        ? await api.put(`/finance/payment-advices/${encodeURIComponent(drawerState.editingAdvice.id)}`, payload)
        : await api.post('/finance/payment-advices', payload);

      if (res.data?.success) {
        const saved = res.data.data;
        setDrawerState(null);
        setSuccessMsg(res.data.message || `Payment Advice #${saved?.adviceNo} saved.`);
        await Promise.all([loadAdvices(), loadMasterOptions()]);
        onLedgerDataChanged?.();
        if (downloadPdfAfter && saved) {
          await handleDownloadPdf(saved, 'ORIGINAL');
        }
      }
    } catch (err) {
      if (err.response?.status === 404) {
        setFormError('Payment Advice API routes are not yet active on this running server — restart your backend server / run deploy/update.sh.');
      } else {
        setFormError(err.response?.data?.error || 'Failed to save Payment Advice.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateRecord = async (row) => {
    try {
      const res = await api.post(`/finance/payment-advices/${encodeURIComponent(row.id)}/duplicate`);
      if (res.data?.success) {
        setSuccessMsg(res.data.message);
        await loadAdvices();
        setFormError('');
        setDrawerState({ mode: 'edit', editingAdvice: res.data.data, initialPartyId: res.data.data.partyId });
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to duplicate Payment Advice.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    try {
      setDeleting(true);
      const res = await api.delete(`/finance/payment-advices/${encodeURIComponent(deleteTarget.id)}`);
      if (res.data?.success) {
        setSuccessMsg(res.data.message);
        setDeleteTarget(null);
        await loadAdvices();
        onLedgerDataChanged?.();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to delete Payment Advice.');
    } finally {
      setDeleting(false);
    }
  };

  const handleUpdateStatus = async (row, nextStatus) => {
    try {
      const res = await api.patch(`/finance/payment-advices/${encodeURIComponent(row.id)}/status`, { status: nextStatus });
      if (res.data?.success) {
        setSuccessMsg(res.data.message);
        loadAdvices();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to update status.');
    }
  };

  const handleSendEmail = async ({ adviceId, toEmail, ccEmails, subject, message, copyType }) => {
    try {
      setSendingEmail(true);
      setEmailError('');
      const res = await api.post(`/finance/payment-advices/${encodeURIComponent(adviceId)}/send-email`, {
        toEmail,
        ccEmails,
        subject,
        message,
        copyType,
      });
      if (res.data?.success) {
        setEmailTarget(null);
        setSuccessMsg(res.data.message);
        loadAdvices();
      }
    } catch (err) {
      setEmailError(err.response?.data?.error || 'Failed to email Payment Advice PDF.');
    } finally {
      setSendingEmail(false);
    }
  };

  const statusBadge = (st) => {
    const s = String(st || '').toUpperCase();
    if (s === 'ACKNOWLEDGED' || s === 'SENT') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25">
          <CheckCircle2 className="w-3 h-3" /> {s}
        </span>
      );
    }
    if (s === 'ISSUED' || s === 'POSTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
          {s}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border border-[#8A5300]/25">
        <Clock className="w-3 h-3" /> {s || 'DRAFT'}
      </span>
    );
  };

  return (
    <div className="space-y-2.5">
      {backendUnavailable && (
        <div className="px-3 py-2 rounded-xl bg-[#FEF4E6] dark:bg-amber-950/30 border border-[#8A5300]/30 text-[#8A5300] dark:text-amber-300 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          <span>
            Payment Advice backend endpoints await server restart / deployment (`bash /var/www/manufacture-erp/deploy/update.sh`). Party master data is still searchable in the dropdown!
          </span>
          <button type="button" onClick={() => { loadMasterOptions(); loadAdvices(); }} className="underline font-bold cursor-pointer">
            Retry Connection
          </button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-slate-500">Total Advices</div>
          <div className="text-base font-black font-mono mt-0.5">{summary.totalCount || 0}</div>
          <div className="text-[10px] text-slate-400">{summary.draftCount || 0} Draft</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400">Supplier Paid Out</div>
          <div className="text-sm font-black font-mono text-[#3646C9] dark:text-indigo-400 mt-0.5">{formatINR(summary.totalSupplierPaid || 0)}</div>
          <div className="text-[10px] text-slate-400">PA Series Remittance</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400">Customer Received</div>
          <div className="text-sm font-black font-mono text-[#087A55] dark:text-emerald-400 mt-0.5">{formatINR(summary.totalCustomerReceived || 0)}</div>
          <div className="text-[10px] text-slate-400">RA Series Receipts</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 px-3 py-2">
          <div className="text-[10px] font-bold uppercase text-[#8A5300] dark:text-amber-300">Open Unadjusted Adv.</div>
          <div className="text-sm font-black font-mono text-[#8A5300] dark:text-amber-300 mt-0.5">{formatINR(summary.totalUnadjustedAdvance || 0)}</div>
          <div className="text-[10px] text-slate-400">Pending Bill Adjustment</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 px-3 py-2 col-span-2 sm:col-span-1">
          <div className="text-[10px] font-bold uppercase text-slate-500">Emailed / Delivered</div>
          <div className="text-base font-black font-mono text-[#087A55] dark:text-emerald-400 mt-0.5">{summary.emailedCount || 0}</div>
          <div className="text-[10px] text-slate-400">Sent with PDF attached</div>
        </div>
      </div>

      {errorMsg && (
        <div className="px-3 py-2 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 text-[#B4232F] dark:text-rose-300 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="underline font-bold cursor-pointer">Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div className="px-3 py-2 rounded-xl bg-[#E6F5EF] dark:bg-emerald-500/15 border border-[#087A55]/30 text-[#087A55] dark:text-emerald-300 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg('')} className="underline font-bold cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Register Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'ALL', label: 'All Parties' },
              { id: 'SUPPLIER', label: 'Suppliers (Pay)' },
              { id: 'CUSTOMER', label: 'Customers (Receipt)' },
            ].map((pt) => (
              <button
                key={pt.id}
                type="button"
                onClick={() => { setPartyTypeFilter(pt.id); setPage(1); }}
                className={`h-7.5 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                  partyTypeFilter === pt.id
                    ? 'bg-[#3646C9] text-white border-[#3646C9]'
                    : 'bg-[#F8FAFC] dark:bg-slate-950 border-[#CBD5E1] dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {pt.label}
              </button>
            ))}

            <SearchableSelect
              value={finYearFilter}
              onChange={(e) => { setFinYearFilter(e.target.value); setPage(1); }}
              className="h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[11px] font-bold"
            >
              <option value="ALL">All FY</option>
              {availableFys.map((fy) => (
                <option key={fy} value={fy}>FY {fy}</option>
              ))}
            </SearchableSelect>

            <SearchableSelect
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[11px] font-bold"
            >
              <option value="ALL">All Status</option>
              <option value="DRAFT">Draft</option>
              <option value="ISSUED">Issued</option>
              <option value="SENT">Sent / Emailed</option>
              <option value="ACKNOWLEDGED">Acknowledged</option>
            </SearchableSelect>

            <input
              type="date"
              value={fromDate}
              onChange={(e) => { setFromDate(e.target.value); setPage(1); }}
              title="From Date"
              className="h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[11px] font-mono"
            />
            <input
              type="date"
              value={toDate}
              onChange={(e) => { setToDate(e.target.value); setPage(1); }}
              title="To Date"
              className="h-7.5 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[11px] font-mono"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search 9-digit No, Party, UTR..."
                className="w-full h-7.5 pl-8 pr-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
              />
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={advices.length === 0}
              className="h-7.5 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={loadAdvices}
              className="h-7.5 px-2.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                setFormError('');
                setDrawerState({
                  mode: 'create',
                  editingAdvice: null,
                  initialPartyId: preselectedPartyId || '',
                });
              }}
              className="h-8 px-3 rounded-xl bg-[#087A55] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>New Advice{preselectedPartyName ? ` (${preselectedPartyName.slice(0, 14)})` : ''}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Advice Register Table & Responsive Cards */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        {/* Mobile Cards (< lg) */}
        <div className="lg:hidden divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[64vh] overflow-y-auto">
          {loading ? (
            <div className="py-10 text-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1 text-[#3646C9]" /> Loading Payment Advices...
            </div>
          ) : advices.length === 0 ? (
            <div className="py-10 text-center text-slate-400">
              No Payment / Receipt Advices created yet. Click <strong>+ New Advice</strong> above.
            </div>
          ) : (
            advices.map((row) => (
              <div key={row.id} className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-black text-xs text-[#3646C9] dark:text-indigo-400">#{row.adviceNo}</span>
                      <span className="text-[10px] font-mono text-slate-500">{row.voucherNo}</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 font-bold">{row.adviceTitle}</span>
                    </div>
                    <div className="font-bold text-xs mt-0.5 truncate">{row.partyName}</div>
                    <div className="text-[10.5px] font-mono text-slate-500">
                      {formatBankDisplayDate(row.adviceDate)} • {row.paymentMode} {row.referenceNo ? `• ${row.referenceNo}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-black text-sm text-[#087A55] dark:text-emerald-400">{formatINR(row.netAmount)}</div>
                    {statusBadge(row.status)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button type="button" onClick={() => handleDownloadPdf(row, 'ORIGINAL')} className="h-7 px-2 rounded-lg bg-[#3646C9] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <FileText className="w-3 h-3" /> PDF
                  </button>
                  <button type="button" onClick={() => handlePrintPreview(row, 'ORIGINAL')} className="h-7 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <Printer className="w-3 h-3" /> Print
                  </button>
                  <button type="button" onClick={() => { setEmailError(''); setEmailTarget(row); }} className="h-7 px-2 rounded-lg bg-[#087A55] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <Mail className="w-3 h-3" /> Email
                  </button>
                  <button type="button" onClick={() => handleWhatsAppShare(row)} className="h-7 px-2 rounded-lg bg-emerald-50 text-[#087A55] border border-emerald-200 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <MessageCircle className="w-3 h-3" /> WhatsApp
                  </button>
                  <button type="button" onClick={() => { setFormError(''); setDrawerState({ mode: 'edit', editingAdvice: row, initialPartyId: row.partyId }); }} className="h-7 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <Edit3 className="w-3 h-3" /> Edit
                  </button>
                  <button type="button" onClick={() => handleDuplicateRecord(row)} className="h-7 px-2 rounded-lg border border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <Copy className="w-3 h-3" /> Clone
                  </button>
                  <button type="button" onClick={() => setDeleteTarget(row)} className="h-7 px-2 rounded-lg bg-[#FDECEC] text-[#B4232F] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer">
                    <Trash2 className="w-3 h-3" /> Del
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto max-h-[60vh]">
          <table className="w-full text-left border-collapse min-w-[1160px]">
            <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100">
              <tr>
                <th className="py-2 px-2 w-8"></th>
                <th className="py-2 px-2.5">9-Digit Advice No</th>
                <th className="py-2 px-2">Date / Voucher</th>
                <th className="py-2 px-2.5">Party (Supplier / Customer)</th>
                <th className="py-2 px-2">Title &amp; Purpose</th>
                <th className="py-2 px-2">Mode / Bank / Ref</th>
                <th className="py-2 px-2 text-right">Net Amount</th>
                <th className="py-2 px-2 text-center">Status / Email</th>
                <th className="py-2 px-2.5 text-center">Actions (PDF / Print / Email / WA / CRUD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs">
              {loading ? (
                <tr><td colSpan={9} className="py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin inline mr-1.5" /> Loading Payment Advices...</td></tr>
              ) : advices.length === 0 ? (
                <tr><td colSpan={9} className="py-10 text-center text-slate-400">No Payment / Receipt Advices found. Click <strong>+ New Advice</strong> to create your first 9-digit (262700001) record.</td></tr>
              ) : (
                advices.map((row) => {
                  const isExp = expandedIds.has(row.id);
                  return (
                    <Fragment key={row.id}>
                      <tr className="hover:bg-[#F3F6FB] dark:hover:bg-slate-800/40">
                        <td className="py-2 px-2 text-center">
                          <button type="button" onClick={() => toggleExpand(row.id)} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer">
                            {isExp ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                        <td className="py-2 px-2.5 font-mono font-black text-[#3646C9] dark:text-indigo-400 whitespace-nowrap">
                          #{row.adviceNo}
                          <div className="text-[10px] text-slate-400 font-normal">FY {row.financialYear}</div>
                        </td>
                        <td className="py-2 px-2 font-mono whitespace-nowrap">
                          <div>{formatBankDisplayDate(row.adviceDate)}</div>
                          <div className="text-[10.5px] text-slate-500">{row.voucherNo} ({row.seriesCode})</div>
                        </td>
                        <td className="py-2 px-2.5">
                          <div className="font-bold max-w-[200px] truncate" title={row.partyName}>{row.partyName}</div>
                          <div className="text-[10px] font-mono text-slate-500 truncate max-w-[200px]">
                            <span className={row.partyType === 'CUSTOMER' ? 'text-[#087A55] font-bold' : 'text-[#3646C9] font-bold'}>{row.partyType}</span>
                            {row.partyEmail ? ` • ${row.partyEmail}` : ' • No email'}
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <div className="font-bold text-[11px]">{row.adviceTitle}</div>
                          <div className="text-[10px] text-slate-500 flex items-center gap-1">
                            <span>{String(row.purpose || '').replace(/_/g, ' ')}</span>
                            {row.customerAdviceFileUrl && (
                              <a href={row.customerAdviceFileUrl} target="_blank" rel="noreferrer" className="text-[#3646C9] inline-flex items-center gap-0.5 hover:underline" title="View Customer Advice Attachment">
                                <Paperclip className="w-3 h-3" /> File
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px]">
                          <div className="font-bold">{row.paymentMode}</div>
                          <div className="text-[10px] text-slate-500 truncate max-w-[150px]">{row.referenceNo || row.bankAccountName || '-'}</div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-black text-[#087A55] dark:text-emerald-400">{formatINR(row.netAmount)}</div>
                          {row.advanceAdjusted > 0 && (
                            <div className="text-[10px] text-[#8A5300]">Adv Adj: {formatINR(row.advanceAdjusted)}</div>
                          )}
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          {statusBadge(row.status)}
                          {row.sentStatus === 'SENT' && (
                            <div className="text-[9.5px] font-mono text-[#087A55] mt-0.5 truncate max-w-[130px] mx-auto" title={row.lastEmailTo}>
                              Emailed ✓
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(row, 'ORIGINAL')}
                              title="Download Official PDF (Original)"
                              className="h-7 px-2 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="w-3 h-3" /> PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(row, 'DUPLICATE')}
                              title="Re-print Duplicate Copy PDF (same Advice No)"
                              className="h-7 px-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              Dup
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePrintPreview(row, 'ORIGINAL')}
                              title="Print PDF"
                              className="p-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                            </button>
                            <button
                              type="button"
                              onClick={() => { setEmailError(''); setEmailTarget(row); }}
                              title="Email PDF to Supplier / Customer"
                              className="h-7 px-2 rounded-lg bg-[#087A55] hover:bg-emerald-700 text-white text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Send className="w-3 h-3" /> Email
                            </button>
                            <button
                              type="button"
                              onClick={() => handleWhatsAppShare(row)}
                              title="Share via WhatsApp"
                              className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-[#087A55] cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => { setFormError(''); setDrawerState({ mode: 'edit', editingAdvice: row, initialPartyId: row.partyId }); }}
                              title="Edit Payment Advice"
                              className="p-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[#3646C9]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicateRecord(row)}
                              title="Duplicate into new record (next 9-digit number)"
                              className="p-1.5 rounded-lg border border-[#CBD5E1] dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row)}
                              title="Delete & Reverse Ledger"
                              className="p-1.5 rounded-lg bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExp && (
                        <tr className="bg-[#F8FAFC] dark:bg-slate-950/60">
                          <td colSpan={9} className="px-6 py-2.5 border-b border-[#CBD5E1] dark:border-slate-700">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mb-2">
                              <span className="font-mono">
                                <strong>Dr:</strong> {row.debitAccount} &nbsp;|&nbsp; <strong>Cr:</strong> {row.creditAccount}
                                {row.purpose === 'AGAINST_BILL' && row.gstAmount > 0 && ` | Invoice Ref Tax: Taxable ${formatINR(row.taxableAmount)} + GST ${formatINR(row.gstAmount)}`}
                                {row.purpose === 'ADVANCE' && row.gstAmount > 0 && Math.abs((row.taxableAmount || 0) + (row.gstAmount || 0) - (row.netAmount || 0)) <= 0.05 && ` | Adv. GST Split (${row.gstRate}%): Taxable ${formatINR(row.taxableAmount)} + GST ${formatINR(row.gstAmount)}`}
                              </span>
                              <div className="flex items-center gap-1.5">
                                {row.status === 'DRAFT' && (
                                  <button type="button" onClick={() => handleUpdateStatus(row, 'ISSUED')} className="px-2 py-0.5 rounded bg-[#3646C9] text-white font-bold cursor-pointer">
                                    Mark Issued
                                  </button>
                                )}
                                {row.status !== 'ACKNOWLEDGED' && row.status !== 'DRAFT' && (
                                  <button type="button" onClick={() => handleUpdateStatus(row, 'ACKNOWLEDGED')} className="px-2 py-0.5 rounded bg-[#087A55] text-white font-bold cursor-pointer">
                                    Mark Acknowledged
                                  </button>
                                )}
                              </div>
                            </div>
                            {(row.allocations || []).length > 0 && (
                              <div className="rounded-lg border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
                                <table className="w-full text-left text-[11px]">
                                  <thead className="bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600">
                                    <tr>
                                      <th className="py-1 px-2.5">Document No</th>
                                      <th className="py-1 px-2">Type</th>
                                      <th className="py-1 px-2">Details</th>
                                      <th className="py-1 px-2 text-right">Doc Amt</th>
                                      <th className="py-1 px-2.5 text-right">Settled</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 font-mono">
                                    {row.allocations.map((a) => (
                                      <tr key={a.id}>
                                        <td className="py-1 px-2.5 font-bold">{a.docNo}</td>
                                        <td className="py-1 px-2">{a.docType}</td>
                                        <td className="py-1 px-2 font-sans">{a.details}</td>
                                        <td className="py-1 px-2 text-right">{a.docAmount > 0 ? formatINR(a.docAmount) : '-'}</td>
                                        <td className={`py-1 px-2.5 text-right font-bold ${a.isDeduction ? 'text-[#B4232F]' : 'text-[#087A55]'}`}>
                                          {a.isDeduction ? `(${formatINR(a.allocatedAmount)})` : formatINR(a.allocatedAmount)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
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

        <BankStatementPagination
          page={meta.page || page}
          totalPages={meta.totalPages || 1}
          totalItems={meta.total || 0}
          pageSize={pageSize}
          onPageChange={(next) => setPage(next)}
          onPageSizeChange={(nextSize) => { setPageSize(nextSize); setPage(1); }}
          itemLabel="advices"
        />
      </div>

      {/* Create / Edit Drawer */}
      {drawerState && (
        <PaymentAdviceFormDrawer
          key={drawerState.editingAdvice?.id || `new-${drawerState.initialPartyId}`}
          mode={drawerState.mode}
          editingAdvice={drawerState.editingAdvice}
          initialPartyId={drawerState.initialPartyId}
          parties={effectiveParties}
          bankAccounts={bankAccounts}
          saving={saving}
          error={formError}
          onClose={() => !saving && setDrawerState(null)}
          onSubmit={handleSaveAdvice}
        />
      )}

      {/* Email Modal */}
      {emailTarget && (
        <PaymentAdviceEmailModal
          advice={emailTarget}
          sending={sendingEmail}
          error={emailError}
          onClose={() => !sendingEmail && setEmailTarget(null)}
          onSend={handleSendEmail}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-2xs flex items-center justify-center p-3"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 p-4 space-y-3 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#B4232F] shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-black text-[#14213D] dark:text-slate-100">
                  Delete Payment Advice #{deleteTarget.adviceNo}?
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  This will cancel <strong>{deleteTarget.adviceTitle}</strong> ({formatINR(deleteTarget.netAmount)}) for <strong>{deleteTarget.partyName}</strong>, reverse its linked Party Ledger &amp; Bank balance entry, and restore any adjusted advances.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E3E8F0] dark:border-slate-800">
              <button type="button" disabled={deleting} onClick={() => setDeleteTarget(null)} className="h-8 px-3 rounded-xl border border-[#CBD5E1] dark:border-slate-700 text-xs font-bold cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={deleting} onClick={handleConfirmDelete} className="h-8 px-3.5 rounded-xl bg-[#B4232F] hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Delete &amp; Reverse</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
