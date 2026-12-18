import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock, Download, Upload, Search, Plus, Trash2,
  X, Loader2, FileCheck2, Link2, FileText, Eye, PanelRightClose
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import { InvoiceViewerToolModal } from '@/modules/purchase/components/SupplierInvoiceManager';
import {
  GST_TREATMENT_OPTIONS,
  GSTR2B_OPTION_ITEMS,
  IMS_STATUS_OPTION_ITEMS,
  MONTHS_LIST,
  formatINRBank,
  formatBankDisplayDate,
  validateGstinClient,
  downloadAuthenticatedFile,
  downloadAuthenticatedExcel
} from './bankStatementHelpers';
import { exportGstFilingPdf } from '../../utils/gstFilingPdfGenerator';
import BankStatementPagination from './BankStatementPagination';
import ResponsiveSearchDropdown from './ResponsiveSearchDropdown';
import { Gstr2bTableContent, Gstr2bRightSidebar, Gstr2bDeleteModal } from './Gstr2bPanel';
import GstWorkflowOverviewPanel from '../gst-portal/GstWorkflowOverviewPanel';
import Gstr1PortalPanel from '../gst-portal/Gstr1PortalPanel';
import Gstr2bReconPanel from '../gst-portal/Gstr2bReconPanel';
import Gstr3bOfficialPanel from '../gst-portal/Gstr3bOfficialPanel';
import GstLedgersAndJournalsPanel from '../gst-portal/GstLedgersAndJournalsPanel';
import GstInstallmentTrackerPanel from '../gst-portal/GstInstallmentTrackerPanel';
import GstManualMatchDrawer from '../gst-portal/GstManualMatchDrawer';
import { filterAndRankFuzzy } from '@/utils/smartFuzzyMatch';

const FY_MONTHS_ORDER = [...MONTHS_LIST.slice(3), ...MONTHS_LIST.slice(0, 3)];

export default function BankStatementGstTab({
  accounts = [],
  permissions = {},
  refreshTrigger = 0,
  onDataMutated,
  initialAccountId = 'ALL',
  initialFinYear = 'ALL',
  initialMonth = 'ALL',
  initialPendingOnly = false,
  initialTxnId = ''
}) {
  const { company, fetchCompany } = useCompanyStore();
  const [finYear, setFinYear] = useState(initialFinYear || 'ALL');
  const [month, setMonth] = useState(initialMonth || 'ALL');
  const [accountId, setAccountId] = useState(initialAccountId || 'ALL');
  const [pendingOnly, setPendingOnly] = useState(Boolean(initialPendingOnly));
  const [treatmentFilter, setTreatmentFilter] = useState('ALL');
  const [gstSearch, setGstSearch] = useState('');
  const [gstViewSection, setGstViewSection] = useState(initialTxnId ? 'REVIEW' : 'WORKFLOW');
  const [ledgerDefaultSubView, setLedgerDefaultSubView] = useState('LEDGERS');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Statutory Compliance Portal State (Workflow, GSTR-1, GSTR-2B Recon, GSTR-3B, Electronic Ledgers, Journals)
  const [complianceData, setComplianceData] = useState(null);
  const [loadingCompliance, setLoadingCompliance] = useState(false);
  const [savingPeriodState, setSavingPeriodState] = useState(false);
  const [itcClaimModeOverride, setItcClaimModeOverride] = useState('');

  // Manual GSTR-2B Match Drawer State
  const [manualMatchTarget, setManualMatchTarget] = useState(null);
  const [savingManualMatch, setSavingManualMatch] = useState(false);
  const [manualMatchError, setManualMatchError] = useState('');

  // GSTR-2B Register + Right Sidebar Drawer State
  const [gstr2bEntries, setGstr2bEntries] = useState([]);
  const [gstr2bSummary, setGstr2bSummary] = useState({
    count: 0, matchedCount: 0, unmatchedCount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, invoiceValue: 0
  });
  const [gstr2bMatchFilter, setGstr2bMatchFilter] = useState('ALL');
  const [loading2B, setLoading2B] = useState(false);
  const [reconciling2B, setReconciling2B] = useState(false);
  const [gstrSidebarMode, setGstrSidebarMode] = useState(null); // null | 'add' | 'edit'
  const [editingGstr2b, setEditingGstr2b] = useState(null);
  const [gstrSaving, setGstrSaving] = useState(false);
  const [gstrError, setGstrError] = useState('');
  const [deletingGstr2b, setDeletingGstr2b] = useState(null);
  const [gstrDeleting, setGstrDeleting] = useState(false);

  const [kpis, setKpis] = useState({
    entries: 0,
    needsReview: 0,
    docsPending: 0,
    itcDocsComplete: 0,
    itcDocsPending: 0,
    salesReceipts: 0
  });
  const [taxBreakup, setTaxBreakup] = useState({
    cgst: 0,
    sgst: 0,
    igst: 0,
    totalTax: 0,
    itcCompleteTax: 0,
    itcPendingTax: 0
  });
  const [monthlySummary, setMonthlySummary] = useState([]);
  const [entries, setEntries] = useState([]);
  const [allEntries, setAllEntries] = useState([]);
  const [itcRegister, setItcRegister] = useState([]);
  const [availableFinYears, setAvailableFinYears] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingTxns, setExportingTxns] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [importing2B, setImporting2B] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const gstr2bInputRef = useRef(null);
  const autoOpenedTxnRef = useRef('');

  // Review Popup State
  const [reviewingEntry, setReviewingEntry] = useState(null);
  const [savingReview, setSavingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [erpInvoiceQuery, setErpInvoiceQuery] = useState('');
  const [erpInvoiceSource, setErpInvoiceSource] = useState('ALL');
  const [erpPaymentFilter, setErpPaymentFilter] = useState('ALL');
  const [erpInvoices, setErpInvoices] = useState([]);
  const [erpInvoiceMeta, setErpInvoiceMeta] = useState({ totalRecords: 0, totalMatched: 0, sourceCounts: {} });
  const [showAllInvoices, setShowAllInvoices] = useState(false);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [highlightedTxnId, setHighlightedTxnId] = useState(initialTxnId || '');
  const [previewInvoiceData, setPreviewInvoiceData] = useState(null);

  const canReview = Boolean(permissions.gstReview);

  const fetchGstData = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      const params = new URLSearchParams({
        finYear,
        month,
        accountId,
        pendingOnly: String(pendingOnly)
      });
      const res = await api.get(`/finance/bank-statement/gst-review?${params.toString()}`);
      if (res.data?.success) {
        const d = res.data.data;
        setKpis(d.kpis || {});
        setTaxBreakup(d.taxBreakup || {
          cgst: 0, sgst: 0, igst: 0, totalTax: 0, itcCompleteTax: 0, itcPendingTax: 0
        });
        setMonthlySummary(d.monthlySummary || []);
        setEntries(d.entries || []);
        setAllEntries(d.allEntries || d.entries || []);
        setItcRegister(d.itcRegister || []);
        setAvailableFinYears(d.availableFinYears || []);
        setAvailableMonths(d.availableMonths || []);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to load GST working paper.');
    } finally {
      setLoading(false);
    }
  }, [finYear, month, accountId, pendingOnly]);

  const fetchGstr2bData = useCallback(async () => {
    try {
      setLoading2B(true);
      const params = new URLSearchParams({
        finYear,
        matchStatus: gstr2bMatchFilter,
        search: '',
      });
      const res = await api.get(`/finance/bank-statement/gstr2b?${params.toString()}`);
      if (res.data?.success && res.data.data) {
        setGstr2bEntries(res.data.data.entries || []);
        setGstr2bSummary(res.data.data.summary || {
          count: 0, matchedCount: 0, unmatchedCount: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, invoiceValue: 0
        });
      }
    } catch (err) {
      console.error('[fetchGstr2bData]', err);
    } finally {
      setLoading2B(false);
    }
  }, [finYear, gstr2bMatchFilter]);

  const fetchComplianceData = useCallback(async (modeOverride = itcClaimModeOverride) => {
    try {
      setLoadingCompliance(true);
      const params = new URLSearchParams({ finYear, month });
      if (modeOverride) params.set('itcClaimMode', modeOverride);
      const res = await api.get(`/finance/gst-compliance/overview?${params.toString()}`);
      if (res.data?.success && res.data.data) {
        setComplianceData(res.data.data);
      }
    } catch (err) {
      console.error('[fetchComplianceData]', err);
    } finally {
      setLoadingCompliance(false);
    }
  }, [finYear, month, itcClaimModeOverride]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchGstData();
      fetchGstr2bData();
      fetchComplianceData();
      if (!company?.companyName) fetchCompany?.();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchGstData, fetchGstr2bData, fetchComplianceData, fetchCompany, company?.companyName, refreshTrigger]);

  const handleExportGstExcel = async () => {
    try {
      setExporting(true);
      const params = new URLSearchParams({ finYear, month, accountId });
      const monthSlug = month && month !== 'ALL' ? `_${month}` : '';
      await downloadAuthenticatedExcel(
        `/finance/bank-statement/export/gst?${params.toString()}`,
        `gst-working-paper_${finYear}${monthSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to export GST Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleExportTxnsExcel = async () => {
    try {
      setExportingTxns(true);
      const params = new URLSearchParams({ accountId });
      if (finYear && finYear !== 'ALL' && /^\d{2}-\d{2}$/.test(finYear)) {
        const startYr = 2000 + parseInt(finYear.slice(0, 2), 10);
        if (month && month !== 'ALL') {
          const mIdx = MONTHS_LIST.findIndex((m) => m.toLowerCase() === month.toLowerCase());
          if (mIdx !== -1) {
            const calYr = mIdx >= 3 ? startYr : startYr + 1;
            const mNum = String(mIdx + 1).padStart(2, '0');
            const lastDay = new Date(Date.UTC(calYr, mIdx + 1, 0)).getUTCDate();
            params.set('preset', 'custom');
            params.set('from', `${calYr}-${mNum}-01`);
            params.set('to', `${calYr}-${mNum}-${String(lastDay).padStart(2, '0')}`);
          } else {
            params.set('preset', 'custom');
            params.set('from', `${startYr}-04-01`);
            params.set('to', `${startYr + 1}-03-31`);
          }
        } else {
          params.set('preset', 'custom');
          params.set('from', `${startYr}-04-01`);
          params.set('to', `${startYr + 1}-03-31`);
        }
      } else {
        params.set('preset', 'all');
      }
      const monthSlug = month && month !== 'ALL' ? `_${month}` : '';
      await downloadAuthenticatedExcel(
        `/finance/bank-statement/export/transactions?${params.toString()}`,
        `bank-transactions_FY-${finYear}${monthSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to export Bank Transactions Excel.');
    } finally {
      setExportingTxns(false);
    }
  };

  const handleExportGstPdf = async () => {
    try {
      setExportingPdf(true);
      const acctObj = accounts.find((a) => String(a.id) === String(accountId));
      const accountLabel = acctObj ? `${acctObj.account_name} (${acctObj.account_number || acctObj.account_type})` : 'All Bank Accounts';

      exportGstFilingPdf({
        company,
        finYear,
        month,
        accountLabel,
        kpis,
        taxBreakup,
        monthlySummary,
        itcRegister,
        allEntries
      });
    } catch (err) {
      setErrorMsg(err.message || 'Failed to generate GST Filing PDF Report.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleGstr2bUpload = async (file) => {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      setImporting2B(true);
      const res = await api.post('/finance/bank-statement/gstr2b/import', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success) {
        setSuccessMsg(`Imported ${res.data.importedCount} GSTR-2B record(s) for cross-matching.`);
        setGstViewSection('GSTR2B_RECON');
        setPage(1);
        fetchGstData();
        fetchGstr2bData();
        fetchComplianceData();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to import GSTR-2B file.');
    } finally {
      setImporting2B(false);
      if (gstr2bInputRef.current) gstr2bInputRef.current.value = '';
    }
  };

  const buildEmptyGstr2bRow = useCallback(() => ({
    supplierGstin: '',
    supplierName: '',
    invoiceNo: '',
    invoiceDate: '',
    taxableAmount: '',
    cgstAmount: '0',
    sgstAmount: '0',
    igstAmount: '0',
    invoiceValue: '',
    returnPeriod: month && month !== 'ALL' ? month : '',
    finYear: finYear && finYear !== 'ALL' ? finYear : '',
    itcAvailability: 'Yes',
    imsStatus: 'Pending',
  }), [finYear, month]);

  const openAddGstr2bSidebar = () => {
    setGstrError('');
    setGstrSidebarMode('add');
    setEditingGstr2b(buildEmptyGstr2bRow());
  };

  const openEditGstr2bSidebar = (row) => {
    setGstrError('');
    setGstrSidebarMode('edit');
    setEditingGstr2b({
      id: row.id,
      supplierGstin: row.supplier_gstin || '',
      supplierName: row.supplier_name || '',
      invoiceNo: row.invoice_no || '',
      invoiceDate: row.invoice_date || '',
      taxableAmount: String(row.taxable_amount ?? ''),
      cgstAmount: String(row.cgst_amount ?? '0'),
      sgstAmount: String(row.sgst_amount ?? '0'),
      igstAmount: String(row.igst_amount ?? '0'),
      invoiceValue: String(row.invoice_value ?? ''),
      returnPeriod: row.return_period || '',
      finYear: row.fin_year || '',
      itcAvailability: row.itc_availability || 'Yes',
      imsStatus: row.ims_status || 'Pending',
    });
  };

  const closeGstr2bSidebar = () => {
    setGstrSidebarMode(null);
    setEditingGstr2b(null);
    setGstrError('');
  };

  const handleSaveGstr2b = async (e, keepOpenForNext = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!editingGstr2b || gstrSaving) return;

    const cleanGstin = String(editingGstr2b.supplierGstin || '').trim().toUpperCase();
    if (!cleanGstin) {
      setGstrError('Supplier GSTIN is required.');
      return;
    }
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
      setGstrError('Invalid Supplier GSTIN format (expected 15 alphanumeric characters like 33AAJCK2896G1ZA).');
      return;
    }
    if (!String(editingGstr2b.invoiceNo || '').trim()) {
      setGstrError('Invoice No is required.');
      return;
    }

    try {
      setGstrSaving(true);
      setGstrError('');
      if (gstrSidebarMode === 'add') {
        await api.post('/finance/bank-statement/gstr2b', editingGstr2b);
        setSuccessMsg(`Added GSTR-2B invoice ${editingGstr2b.invoiceNo}.`);
        if (keepOpenForNext) {
          setEditingGstr2b(buildEmptyGstr2bRow());
        } else {
          closeGstr2bSidebar();
          setGstViewSection('GSTR2B');
        }
      } else {
        await api.put(`/finance/bank-statement/gstr2b/${editingGstr2b.id}`, editingGstr2b);
        setSuccessMsg(`Updated GSTR-2B invoice ${editingGstr2b.invoiceNo}.`);
        closeGstr2bSidebar();
      }
      fetchGstr2bData();
      fetchGstData();
      fetchComplianceData();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setGstrError(err.response?.data?.error || 'Failed to save GSTR-2B entry.');
    } finally {
      setGstrSaving(false);
    }
  };

  const handleConfirmDeleteGstr2b = async () => {
    if (!deletingGstr2b || gstrDeleting) return;
    try {
      setGstrDeleting(true);
      await api.delete(`/finance/bank-statement/gstr2b/${deletingGstr2b.id}`);
      setSuccessMsg(`Deleted GSTR-2B invoice ${deletingGstr2b.invoice_no}.`);
      setDeletingGstr2b(null);
      fetchGstr2bData();
      fetchGstData();
      fetchComplianceData();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to delete GSTR-2B entry.');
    } finally {
      setGstrDeleting(false);
    }
  };

  const handleReconcileGstr2b = async () => {
    try {
      setReconciling2B(true);
      setErrorMsg('');
      const res = await api.post('/finance/bank-statement/gstr2b/reconcile');
      if (res.data?.success) {
        const d = res.data.data || {};
        setSuccessMsg(
          `Cross-match complete: ${d.matchedCount || 0} matched, ${d.mismatchCount || 0} mismatch(es) across ${d.checkedReviews || 0} bank entries.`
        );
        fetchGstData();
        fetchGstr2bData();
        fetchComplianceData();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to cross-match GSTR-2B entries.');
    } finally {
      setReconciling2B(false);
    }
  };

  const handleSavePeriodState = async (payload) => {
    try {
      setSavingPeriodState(true);
      setErrorMsg('');
      const res = await api.put('/finance/gst-compliance/period-state', {
        finYear,
        month,
        ...payload
      });
      if (res.data?.success) {
        setComplianceData(res.data.data);
        setItcClaimModeOverride(payload.itcClaimMode || '');
        setSuccessMsg('Saved period accounting policy, opening ITC & return status.');
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to save GST period configuration.');
    } finally {
      setSavingPeriodState(false);
    }
  };

  const handleToggleItcMode = (nextMode) => {
    setItcClaimModeOverride(nextMode);
    fetchComplianceData(nextMode);
  };

  const handleCreateChallan = async (form) => {
    try {
      await api.post('/finance/gst-compliance/challans', {
        finYear,
        month,
        ...form
      });
      setSuccessMsg('Saved Electronic Cash Ledger PMT-06 challan.');
      fetchComplianceData();
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to save PMT-06 challan.');
    }
  };

  const handleDeleteChallan = async (id) => {
    try {
      await api.delete(`/finance/gst-compliance/challans/${id}`);
      setSuccessMsg('Deleted PMT-06 challan record.');
      fetchComplianceData();
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to delete challan.');
    }
  };

  const handleSaveManualMatch = async (payload) => {
    try {
      setSavingManualMatch(true);
      setManualMatchError('');
      const res = await api.post('/finance/gst-compliance/manual-match', {
        ...payload,
        finYear,
        month,
        ...(itcClaimModeOverride ? { itcClaimMode: itcClaimModeOverride } : {})
      });
      if (res.data?.success) {
        setComplianceData(res.data.data);
        setManualMatchTarget(null);
        setSuccessMsg(`Saved manual GSTR-2B reconciliation for ${payload.erpInvoiceNo || payload.sourceId}.`);
        fetchGstData();
        fetchGstr2bData();
        onDataMutated?.();
      }
    } catch (err) {
      setManualMatchError(err.response?.data?.error || 'Failed to save manual GSTR-2B match.');
    } finally {
      setSavingManualMatch(false);
    }
  };

  const handleRemoveManualMatch = async (sourceType, sourceId) => {
    try {
      setSavingManualMatch(true);
      setManualMatchError('');
      const p = new URLSearchParams({ finYear, month });
      if (itcClaimModeOverride) p.set('itcClaimMode', itcClaimModeOverride);
      const res = await api.delete(
        `/finance/gst-compliance/manual-match/${encodeURIComponent(sourceType)}/${encodeURIComponent(sourceId)}?${p.toString()}`
      );
      if (res.data?.success) {
        setComplianceData(res.data.data);
        setManualMatchTarget(null);
        setSuccessMsg('Removed manual GSTR-2B override & restored automatic matching.');
        fetchGstData();
        fetchGstr2bData();
        onDataMutated?.();
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to unlink manual match.');
    } finally {
      setSavingManualMatch(false);
    }
  };

  const handleDownloadGstr1Json = async () => {
    try {
      const p = new URLSearchParams({ finYear, month });
      await downloadAuthenticatedFile(`/finance/gst-compliance/export/gstr1-json?${p.toString()}`, `GSTR1_${finYear}_${month}.json`, 'application/json');
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to export GSTR-1 JSON.');
    }
  };

  const handleDownloadGstr3bJson = async () => {
    try {
      const p = new URLSearchParams({ finYear, month });
      if (itcClaimModeOverride) p.set('itcClaimMode', itcClaimModeOverride);
      await downloadAuthenticatedFile(`/finance/gst-compliance/export/gstr3b-json?${p.toString()}`, `GSTR3B_${finYear}_${month}.json`, 'application/json');
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to export GSTR-3B JSON.');
    }
  };

  const handleDownloadComplianceExcel = async () => {
    try {
      const p = new URLSearchParams({ finYear, month });
      if (itcClaimModeOverride) p.set('itcClaimMode', itcClaimModeOverride);
      await downloadAuthenticatedExcel(`/finance/gst-compliance/export/compliance-xlsx?${p.toString()}`, `gst-statutory-returns_${finYear}_${month}.xlsx`);
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to export Statutory Returns Excel.');
    }
  };

  const handleDownloadGstr2bTemplate = async () => {
    try {
      await downloadAuthenticatedExcel('/finance/bank-statement/gstr2b/template', 'gstr2b-import-template.xlsx');
    } catch (err) {
      setErrorMsg(err.response?.data?.error || 'Failed to download GSTR-2B template.');
    }
  };

  const fetchMatchingErpInvoices = useCallback(async (q = '', src = 'ALL') => {
    try {
      setLoadingInvoices(true);
      const res = await api.get(
        `/finance/bank-statement/erp-invoices?search=${encodeURIComponent(q)}&source=${encodeURIComponent(src || 'ALL')}`
      );
      if (res.data?.success) {
        setErpInvoices(res.data.data || []);
        setErpInvoiceMeta({
          totalRecords: Number(res.data.totalRecords || 0),
          totalMatched: Number(res.data.totalMatched || (res.data.data || []).length),
          sourceCounts: res.data.sourceCounts || {}
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingInvoices(false);
    }
  }, []);

  const openReviewModal = useCallback((entry) => {
    setReviewError('');
    setErpInvoiceQuery('');
    setErpInvoiceSource('ALL');
    setErpPaymentFilter('ALL');
    setShowAllInvoices(false);
    setHighlightedTxnId(entry.id);
    setReviewingEntry({
      txnId: entry.id,
      txnDateDisplay: entry.txn_date_display,
      description: entry.description,
      remarks: entry.remarks,
      debit: entry.debit,
      credit: entry.credit,
      suggestedTreatment: entry.suggested_treatment,
      suggestionReason: entry.suggestion_reason,
      treatment: entry.treatment === 'Unreviewed' && entry.suggested_treatment !== 'Unreviewed'
        ? entry.suggested_treatment
        : entry.treatment,
      invoiceNo: entry.invoice_no || '',
      invoiceDate: entry.invoice_date || '',
      gstin: entry.gstin || '',
      hsnSac: entry.hsn_sac || '',
      taxableAmount: entry.taxable_amount || '',
      cgstAmount: entry.cgst_amount || '',
      sgstAmount: entry.sgst_amount || '',
      igstAmount: entry.igst_amount || '',
      foundInGstr2b: entry.found_in_gstr2b || 'Not Checked',
      imsStatus: entry.ims_status || 'Pending',
      notes: entry.notes || '',
      allocations: Array.isArray(entry.allocations) ? entry.allocations.map((a) => ({
        invoiceSource: a.invoice_source,
        invoiceId: a.invoice_id,
        invoiceNo: a.invoice_no,
        invoiceDate: a.invoice_date,
        partyName: a.party_name,
        partyGstin: a.party_gstin,
        invoiceTaxable: a.invoice_taxable,
        invoiceCgst: a.invoice_cgst,
        invoiceSgst: a.invoice_sgst,
        invoiceIgst: a.invoice_igst,
        invoiceTotal: a.invoice_total,
        allocatedAmount: a.allocated_amount,
        paymentStatus: a.payment_status || null,
        paidAmount: a.paid_amount ?? null,
        dueAmount: a.due_amount ?? null,
        invoiceFiles: Array.isArray(a.invoice_files) ? a.invoice_files : []
      })) : []
    });
    fetchMatchingErpInvoices('', 'ALL');
  }, [fetchMatchingErpInvoices]);

  // Automatically focus & open the clicked transaction when redirected from /finance/bank-statement
  useEffect(() => {
    if (!initialTxnId || autoOpenedTxnRef.current === initialTxnId) return;
    const pool = allEntries.length > 0 ? allEntries : entries;
    if (pool.length === 0) return;
    const target = pool.find((item) => String(item.id) === String(initialTxnId));
    if (!target) return;
    autoOpenedTxnRef.current = initialTxnId;
    const t = setTimeout(() => {
      setGstViewSection('REVIEW');
      const idxInEntries = entries.findIndex((item) => String(item.id) === String(initialTxnId));
      if (idxInEntries >= 0) {
        setPage(Math.floor(idxInEntries / pageSize) + 1);
      }
      openReviewModal(target);
    }, 0);
    return () => clearTimeout(t);
  }, [initialTxnId, allEntries, entries, pageSize, openReviewModal]);

  const linkErpInvoiceToReview = (inv) => {
    if (!reviewingEntry) return;
    const bankAmount = reviewingEntry.debit > 0 ? reviewingEntry.debit : reviewingEntry.credit;
    const alreadyLinked = reviewingEntry.allocations.some(
      (a) => a.invoiceSource === inv.invoice_source && a.invoiceNo === inv.invoice_no
    );
    if (alreadyLinked) return;

    const newAlloc = {
      invoiceSource: inv.invoice_source,
      invoiceId: inv.invoice_id,
      invoiceNo: inv.invoice_no,
      invoiceDate: inv.invoice_date,
      partyName: inv.party_name,
      partyGstin: inv.party_gstin,
      invoiceTaxable: inv.taxable_amount,
      invoiceCgst: inv.cgst_amount,
      invoiceSgst: inv.sgst_amount,
      invoiceIgst: inv.igst_amount,
      invoiceTotal: inv.invoice_total,
      allocatedAmount: Math.min(bankAmount, inv.invoice_total || bankAmount),
      paymentStatus: inv.payment_status || null,
      paidAmount: inv.paid_amount ?? null,
      dueAmount: inv.due_amount ?? null,
      invoiceFiles: Array.isArray(inv.invoice_files) ? inv.invoice_files : []
    };

    const nextAllocs = [...reviewingEntry.allocations, newAlloc];
    const first = nextAllocs[0];
    let inferredTreatment = reviewingEntry.treatment;
    if (!inferredTreatment || inferredTreatment === 'Unreviewed') {
      if (inv.invoice_source === 'ASSET_PO' || inv.invoice_source === 'ASSET_AP_INVOICE') {
        inferredTreatment = 'Asset / Capital Goods (ITC to verify)';
      } else if (inv.invoice_source === 'SALES_INVOICE' || inv.invoice_source === 'SALES_ORDER') {
        inferredTreatment = 'Sales receipt';
      } else if (inv.invoice_source === 'SALES_RETURN') {
        inferredTreatment = 'Customer refund / Sales return (Cr Note)';
      } else if (inv.invoice_source === 'PURCHASE_RETURN') {
        inferredTreatment = 'Supplier refund / Purchase return (Dr Note)';
      } else if (inv.invoice_source === 'PURCHASE_ORDER' || inv.invoice_source === 'EXPENSE' || inv.invoice_source === 'GSTR2B') {
        inferredTreatment = 'Purchase: ITC to verify';
      }
    }
    setReviewingEntry({
      ...reviewingEntry,
      treatment: inferredTreatment,
      invoiceNo: reviewingEntry.invoiceNo || first.invoiceNo,
      invoiceDate: reviewingEntry.invoiceDate || first.invoiceDate,
      gstin: reviewingEntry.gstin || first.partyGstin || '',
      hsnSac: reviewingEntry.hsnSac || inv.hsn_sac || '',
      taxableAmount: reviewingEntry.taxableAmount || String(first.invoiceTaxable || ''),
      cgstAmount: reviewingEntry.cgstAmount || String(first.invoiceCgst || ''),
      sgstAmount: reviewingEntry.sgstAmount || String(first.invoiceSgst || ''),
      igstAmount: reviewingEntry.igstAmount || String(first.invoiceIgst || ''),
      foundInGstr2b: inv.in_gstr2b ? 'Yes' : reviewingEntry.foundInGstr2b,
      allocations: nextAllocs
    });
  };

  const removeAllocation = (idx) => {
    if (!reviewingEntry) return;
    setReviewingEntry({
      ...reviewingEntry,
      allocations: reviewingEntry.allocations.filter((_, i) => i !== idx)
    });
  };

  const updateAllocationAmount = (idx, val) => {
    if (!reviewingEntry) return;
    setReviewingEntry({
      ...reviewingEntry,
      allocations: reviewingEntry.allocations.map((a, i) => (i === idx ? { ...a, allocatedAmount: val } : a))
    });
  };

  const gstinCheck = reviewingEntry ? validateGstinClient(reviewingEntry.gstin) : { valid: true };
  const paymentAmount = reviewingEntry ? (reviewingEntry.debit > 0 ? reviewingEntry.debit : reviewingEntry.credit) : 0;
  const linkedInvoiceTotal = reviewingEntry
    ? reviewingEntry.allocations.reduce((s, a) => s + Number(a.invoiceTotal || 0), 0)
    : 0;
  const invoiceExceedsPaymentWarning =
    reviewingEntry && linkedInvoiceTotal > 0 && linkedInvoiceTotal > paymentAmount + 0.01;

  const handleSaveReview = async (e) => {
    e.preventDefault();
    if (!reviewingEntry || savingReview) return;
    if (!gstinCheck.valid) {
      setReviewError(gstinCheck.error);
      return;
    }

    const cgst = Number(reviewingEntry.cgstAmount || 0);
    const sgst = Number(reviewingEntry.sgstAmount || 0);
    const igst = Number(reviewingEntry.igstAmount || 0);
    if (igst > 0 && (cgst > 0 || sgst > 0)) {
      setReviewError('Use either IGST OR CGST + SGST, not both.');
      return;
    }
    if (Math.abs(cgst - sgst) > 0.001) {
      setReviewError('CGST must equal SGST.');
      return;
    }

    try {
      setSavingReview(true);
      setReviewError('');
      const res = await api.put(`/finance/bank-statement/gst-review/${reviewingEntry.txnId}`, {
        treatment: reviewingEntry.treatment,
        invoiceNo: reviewingEntry.invoiceNo,
        invoiceDate: reviewingEntry.invoiceDate,
        gstin: reviewingEntry.gstin,
        hsnSac: reviewingEntry.hsnSac,
        taxableAmount: reviewingEntry.taxableAmount || 0,
        cgstAmount: reviewingEntry.cgstAmount || 0,
        sgstAmount: reviewingEntry.sgstAmount || 0,
        igstAmount: reviewingEntry.igstAmount || 0,
        foundInGstr2b: reviewingEntry.foundInGstr2b,
        imsStatus: reviewingEntry.imsStatus,
        notes: reviewingEntry.notes,
        allocations: reviewingEntry.allocations
      });
      if (res.data?.success) {
        setReviewingEntry(null);
        setSuccessMsg('GST review saved to working paper.');
        await fetchGstData();
        fetchComplianceData();
        onDataMutated?.();
      }
    } catch (err) {
      setReviewError(err.response?.data?.error || 'Failed to save GST review.');
    } finally {
      setSavingReview(false);
    }
  };

  const filteredReviewEntries = useMemo(() => {
    const byTreatment = entries.filter(
      (e) => treatmentFilter === 'ALL' || e.treatment === treatmentFilter
    );
    if (!gstSearch.trim()) return byTreatment;
    return filterAndRankFuzzy(byTreatment, gstSearch, (e) => [
      e.remarks,
      e.description,
      e.party_name,
      e.invoice_no,
      e.gstin,
      e.utr,
      e.ref_no,
      e.hsn_sac,
      e.debit,
      e.credit
    ]);
  }, [entries, treatmentFilter, gstSearch]);

  const filteredItcRegister = useMemo(() => {
    if (!gstSearch.trim()) return itcRegister;
    return filterAndRankFuzzy(itcRegister, gstSearch, (inv) => [
      inv.invoice_no,
      inv.party_name,
      inv.gstin,
      inv.hsn_sac,
      inv.invoice_source,
      inv.total_tax
    ]);
  }, [itcRegister, gstSearch]);

  const filteredGstr2bRows = useMemo(() => {
    if (!gstSearch.trim()) return gstr2bEntries;
    return filterAndRankFuzzy(gstr2bEntries, gstSearch, (r) => [
      r.invoice_no,
      r.supplier_gstin,
      r.supplier_name,
      r.return_period,
      r.fin_year,
      r.match_status,
      r.invoice_value
    ]);
  }, [gstr2bEntries, gstSearch]);

  const activeRows = gstViewSection === 'REVIEW'
    ? filteredReviewEntries
    : gstViewSection === 'ITC_REGISTER'
      ? filteredItcRegister
      : filteredGstr2bRows;
  const totalItems = activeRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return activeRows.slice(start, start + pageSize);
  }, [activeRows, safePage, pageSize]);

  const monthOptions = useMemo(() => {
    const availableSet = new Set(availableMonths.map((m) => String(m).toLowerCase()));
    return FY_MONTHS_ORDER.map((m) => ({
      value: m,
      hasData: availableSet.has(m.toLowerCase())
    }));
  }, [availableMonths]);

  const finYearSelectOptions = useMemo(() => {
    const merged = Array.from(new Set([...(availableFinYears || []), ...(complianceData?.availableFinYears || [])])).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'ALL', label: 'All Financial Years', tone: 'slate' },
      ...merged.map((fy) => ({
        value: fy,
        label: `FY ${fy}`,
        badge: 'FY',
        tone: 'indigo'
      }))
    ];
  }, [availableFinYears, complianceData?.availableFinYears]);

  const monthSelectOptions = useMemo(() => [
    { value: 'ALL', label: 'All Months', tone: 'slate' },
    ...monthOptions.map((mo) => ({
      value: mo.value,
      label: mo.value,
      badge: mo.hasData ? 'Has data' : '',
      tone: mo.hasData ? 'emerald' : 'slate'
    }))
  ], [monthOptions]);

  const accountSelectOptions = useMemo(() => [
    { value: 'ALL', label: 'All Bank Accounts', tone: 'slate' },
    ...accounts.map((a) => ({
      value: String(a.id),
      label: a.account_name,
      subLabel: [a.bank_name, a.account_number ? `••••${String(a.account_number).slice(-4)}` : ''].filter(Boolean).join(' • '),
      tone: 'indigo'
    }))
  ], [accounts]);

  const treatmentFilterOptions = useMemo(() => [
    { value: 'ALL', label: 'All Treatments', badge: 'All', category: 'Filter', tone: 'slate', subLabel: 'Show every GST classification' },
    ...GST_TREATMENT_OPTIONS
  ], []);

  const filteredErpInvoices = useMemo(() => {
    if (erpPaymentFilter === 'ALL') return erpInvoices;
    return erpInvoices.filter((inv) => String(inv.payment_status || '').toUpperCase() === erpPaymentFilter);
  }, [erpInvoices, erpPaymentFilter]);

  const openInvoicePreview = ({ files = [], invoiceNo = '', partyName = '' }) => {
    if (!Array.isArray(files) || files.length === 0) return;
    setPreviewInvoiceData({
      files,
      invoiceNo: invoiceNo || '',
      poReference: invoiceNo || 'ERP',
      title: partyName ? `${partyName} — ${invoiceNo || 'Invoice'}` : (invoiceNo || 'Invoice Document')
    });
  };

  const renderPaymentStatusBadge = (status) => {
    const st = String(status || '').trim().toUpperCase();
    if (!st) return null;
    if (st === 'PAID') {
      return (
        <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30 uppercase tracking-wide">
          Paid
        </span>
      );
    }
    if (st === 'PARTIAL' || st === 'PARTIALLY_PAID') {
      return (
        <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 uppercase tracking-wide">
          Partial
        </span>
      );
    }
    if (st === 'UNPAID') {
      return (
        <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25 dark:border-rose-500/30 uppercase tracking-wide">
          Unpaid
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 uppercase tracking-wide">
        {st}
      </span>
    );
  };

  const renderInvoiceEyeOrMissing = ({ files = [], invoiceNo = '', partyName = '', showMissing = true }) => {
    const hasFiles = Array.isArray(files) && files.length > 0;
    if (hasFiles) {
      return (
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            openInvoicePreview({ files, invoiceNo, partyName });
          }}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-[#3646C9] dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold cursor-pointer shrink-0"
          title={`View uploaded invoice (${files.length} file${files.length > 1 ? 's' : ''})`}
        >
          <Eye className="w-3 h-3" />
          <span>View{files.length > 1 ? ` (${files.length})` : ''}</span>
        </button>
      );
    }
    if (!showMissing) return null;
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold shrink-0">
        Not Uploaded
      </span>
    );
  };

  const reviewedCount = Math.max(0, Number(kpis.entries || 0) - Number(kpis.needsReview || 0));
  const readinessPct = Number(kpis.entries || 0) > 0
    ? Math.round((reviewedCount / Number(kpis.entries || 0)) * 100)
    : 0;

  return (
    <div className="space-y-2.5">
      {/* Unified Edge-to-Edge Filters & Exports Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 p-2 sm:p-2.5 flex flex-wrap items-center gap-2 shadow-2xs">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full lg:w-auto">
          <div className="sm:w-[155px]">
            <ResponsiveSearchDropdown
              options={finYearSelectOptions}
              value={finYear}
              onChange={(val) => { setFinYear(val || 'ALL'); setPage(1); }}
              title="Financial Year"
              ariaLabel="Filter by Financial Year"
              placeholder="All Financial Years"
              searchPlaceholder="Search financial year..."
              showSearch={availableFinYears.length > 5}
              clearable
              clearValue="ALL"
              size="sm"
              minMenuWidth={210}
            />
          </div>

          <div className="sm:w-[140px]">
            <ResponsiveSearchDropdown
              options={monthSelectOptions}
              value={month}
              onChange={(val) => { setMonth(val || 'ALL'); setPage(1); }}
              title="Month"
              ariaLabel="Filter by Month"
              placeholder="All Months"
              searchPlaceholder="Search month (Apr, Nov)..."
              clearable
              clearValue="ALL"
              size="sm"
              minMenuWidth={220}
            />
          </div>

          <div className="sm:w-[175px]">
            <ResponsiveSearchDropdown
              options={accountSelectOptions}
              value={String(accountId)}
              onChange={(val) => { setAccountId(val || 'ALL'); setPage(1); }}
              title="Bank Account"
              ariaLabel="Filter by Account"
              placeholder="All Bank Accounts"
              searchPlaceholder="Search bank or account..."
              clearable
              clearValue="ALL"
              size="sm"
              minMenuWidth={260}
            />
          </div>

          <div className="sm:w-[195px]">
            <ResponsiveSearchDropdown
              options={treatmentFilterOptions}
              value={treatmentFilter}
              onChange={(val) => { setTreatmentFilter(val || 'ALL'); setPage(1); }}
              title="Filter by GST Treatment"
              ariaLabel="Filter by GST Treatment"
              placeholder="All Treatments"
              searchPlaceholder="Search treatment (ITC, RCM, asset, salary)..."
              groupByCategory
              clearable
              clearValue="ALL"
              size="sm"
              minMenuWidth={330}
            />
          </div>
        </div>

        <label className="h-8 inline-flex items-center gap-1.5 text-xs font-bold text-[#14213D] dark:text-slate-100 cursor-pointer px-2.5 rounded-lg border border-[#E3E8F0] dark:border-slate-700 bg-[#F4F6FA] dark:bg-slate-800 shrink-0 whitespace-nowrap">
          <input
            type="checkbox"
            checked={pendingOnly}
            onChange={(e) => { setPendingOnly(e.target.checked); setPage(1); }}
            className="rounded border-slate-300 text-[#3646C9] dark:text-indigo-400"
          />
          <span>Pending only</span>
        </label>

        <div className="relative w-full sm:flex-1 sm:min-w-[180px] min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={gstSearch}
            onChange={(e) => { setGstSearch(e.target.value); setPage(1); }}
            placeholder="Search party, invoice, GSTIN..."
            aria-label="Search GST entries"
            className="h-8 w-full pl-8 pr-2.5 rounded-lg border border-[#E3E8F0] dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-[#14213D] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#3646C9]/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:ml-auto shrink-0">
          {canReview && (
            <>
              <button
                type="button"
                onClick={gstrSidebarMode === 'add' ? closeGstr2bSidebar : openAddGstr2bSidebar}
                className={`h-8 px-2 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  gstrSidebarMode === 'add'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-[#087A55] hover:bg-emerald-800 text-white'
                }`}
                title={gstrSidebarMode === 'add' ? 'Close GSTR-2B right sidebar' : 'Add single GSTR-2B record in right sidebar'}
              >
                {gstrSidebarMode === 'add' ? <PanelRightClose className="w-3.5 h-3.5 shrink-0" /> : <Plus className="w-3.5 h-3.5 shrink-0" />}
                <span>{gstrSidebarMode === 'add' ? 'Close Sidebar' : '+ Add GSTR-2B'}</span>
              </button>
              <input
                ref={gstr2bInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,.json"
                onChange={(e) => handleGstr2bUpload(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                disabled={importing2B}
                onClick={() => gstr2bInputRef.current?.click()}
                className="h-8 px-2 sm:px-2.5 rounded-lg border border-[#E3E8F0] dark:border-slate-700 hover:bg-[#F4F6FA] dark:hover:bg-slate-800 text-[11px] sm:text-xs font-bold text-[#14213D] dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                title="Import GSTR-2B Excel, CSV, or GST Portal JSON"
              >
                {importing2B ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Upload className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400 shrink-0" />}
                <span>Import GSTR-2B</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={exportingTxns || kpis.entries === 0}
            onClick={handleExportTxnsExcel}
            className="h-8 px-2 sm:px-2.5 rounded-lg border border-[#E3E8F0] dark:border-slate-700 hover:bg-[#F4F6FA] dark:hover:bg-slate-800 disabled:opacity-50 text-[11px] sm:text-xs font-bold text-[#14213D] dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {exportingTxns ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Download className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />}
            <span>Txns Excel</span>
          </button>

          <button
            type="button"
            disabled={exporting || kpis.entries === 0}
            onClick={handleExportGstExcel}
            className="h-8 px-2 sm:px-2.5 rounded-lg border border-[#087A55]/30 dark:border-emerald-500/30 bg-[#E6F5EF] dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 disabled:opacity-50 text-[#087A55] dark:text-emerald-400 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Download className="w-3.5 h-3.5 shrink-0" />}
            <span>GST Working Paper Excel (6 Sheets)</span>
          </button>

          <button
            type="button"
            disabled={exportingPdf || kpis.entries === 0}
            onClick={handleExportGstPdf}
            className="h-8 px-2.5 sm:px-3 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] disabled:opacity-50 text-white text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <FileText className="w-3.5 h-3.5 shrink-0" />}
            <span>Export GST Filing PDF</span>
          </button>
        </div>
      </div>

      <div className="px-3 py-1.5 rounded-xl bg-[#FEF4E6] dark:bg-amber-500/15 border border-[#8A5300]/25 dark:border-amber-500/30 text-[#8A5300] dark:text-amber-300 text-[11px] font-bold flex items-center gap-1.5">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>Working paper only — verify invoices &amp; GSTR-2B with your accountant before filing.</span>
      </div>

      {errorMsg && (
        <div role="alert" className="px-3 py-2 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 dark:border-rose-500/30 text-[#B4232F] dark:text-rose-400 flex items-center justify-between gap-2 text-xs font-semibold">
          <span>{errorMsg}</span>
          <button onClick={() => setErrorMsg('')} className="underline font-bold">Dismiss</button>
        </div>
      )}

      {successMsg && (
        <div role="status" className="px-3 py-2 rounded-xl bg-[#E6F5EF] dark:bg-emerald-500/15 border border-[#087A55]/30 dark:border-emerald-500/30 text-[#087A55] dark:text-emerald-400 flex items-center justify-between gap-2 text-xs font-semibold">
          <span>{successMsg}</span>
          <button onClick={() => setSuccessMsg('')} className="underline font-bold">Dismiss</button>
        </div>
      )}

      {/* Executive SAP / Tally Taxpayer Ribbon & 9-Module Workspace Navigation */}
      <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
        {complianceData?.company && (
          <div className="px-3.5 py-2 border-b border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-black text-[#14213D] dark:text-slate-100 truncate">
                {complianceData.company.companyName}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-mono font-bold text-[#3646C9] dark:text-indigo-300">
                GSTIN: {complianceData.company.companyGstin || 'Unset'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-mono text-slate-600 dark:text-slate-300">
                State: {complianceData.company.stateCode || '33'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#087A55] dark:text-emerald-400 font-bold">
                GSTR-1: {complianceData.periodState?.gstr1Status || 'DRAFT'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#087A55] dark:text-emerald-400 font-bold">
                GSTR-3B: {complianceData.periodState?.gstr3bStatus || 'DRAFT'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
              <span>Output Tax: <strong className="text-[#3646C9] dark:text-indigo-400">{formatINRBank(complianceData.gstr1?.summary?.netTotalTax)}</strong></span>
              <span>4(C) ITC: <strong className="text-[#087A55] dark:text-emerald-400">{formatINRBank(complianceData.gstr3b?.table4?.C?.total)}</strong></span>
              <span>Net Cash: <strong className="text-[#B4232F] dark:text-rose-400">{formatINRBank(complianceData.gstr3b?.table61?.totals?.totalCashPayable)}</strong></span>
              <span>Balance Due: <strong className="text-[#8A5300] dark:text-amber-300">{formatINRBank(complianceData.installmentTracker?.summary?.totalBalanceDue)}</strong></span>
            </div>
          </div>
        )}

        <div className="p-1.5 overflow-x-auto">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            {[
              { id: 'WORKFLOW', label: 'Step-by-Step Filing & Audit' },
              { id: 'GSTR1', label: `GSTR-1 (${complianceData?.gstr1?.summary?.totalOutwardCount ?? 0})` },
              { id: 'GSTR2B_RECON', label: `2B Recon & Manual Match (${complianceData?.gstr2bRecon?.summary?.booksCount ?? 0})` },
              { id: 'INSTALLMENTS', label: `Installments & Rule 37 (${complianceData?.installmentTracker?.summary?.partialCount ?? 0} Part / ${complianceData?.installmentTracker?.summary?.unpaidCount ?? 0} Due)` },
              { id: 'GSTR3B', label: 'GSTR-3B & Set-Off' },
              { id: 'LEDGERS', label: 'Ledgers & Journals' },
              { id: 'REVIEW', label: `Bank Review (${filteredReviewEntries.length})` },
              { id: 'ITC_REGISTER', label: `ITC Register (${filteredItcRegister.length})` },
              { id: 'GSTR2B', label: `GSTR-2B Register (${filteredGstr2bRows.length})` }
            ].map((tab) => {
              const active = gstViewSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setGstViewSection(tab.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#3646C9] text-white shadow-xs'
                      : 'text-[#14213D] dark:text-slate-200 hover:bg-[#F3F6FB] dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {gstViewSection === 'WORKFLOW' && (
        <GstWorkflowOverviewPanel
          key={`${complianceData?.periodState?.finYear || 'ALL'}|${complianceData?.periodState?.month || 'ALL'}|${complianceData?.periodState?.itcClaimMode || ''}|${complianceData?.periodState?.inventoryAccountingMode || ''}|${complianceData?.periodState?.gstr1Status || ''}|${complianceData?.periodState?.gstr3bStatus || ''}`}
          complianceData={complianceData}
          loading={loadingCompliance}
          canReview={canReview}
          savingState={savingPeriodState}
          reconciling2B={reconciling2B}
          onSavePeriodState={handleSavePeriodState}
          onSwitchSection={(nextSec) => {
            if (nextSec === 'JOURNALS') {
              setLedgerDefaultSubView('JOURNALS');
              setGstViewSection('LEDGERS');
            } else {
              if (nextSec === 'LEDGERS') setLedgerDefaultSubView('LEDGERS');
              setGstViewSection(nextSec);
            }
            setPage(1);
          }}
          onTriggerImport2b={() => gstr2bInputRef.current?.click()}
          onOpenAddGstr2b={openAddGstr2bSidebar}
          onReconcileAll={handleReconcileGstr2b}
          onOpenManualMatch={(row) => {
            setManualMatchError('');
            setManualMatchTarget(row);
          }}
          onDownloadGstr1Json={handleDownloadGstr1Json}
          onDownloadGstr3bJson={handleDownloadGstr3bJson}
          onDownloadComplianceExcel={handleDownloadComplianceExcel}
          onExportPdf={handleExportGstPdf}
        />
      )}

      {gstViewSection === 'GSTR1' && (
        <Gstr1PortalPanel
          gstr1={complianceData?.gstr1}
          company={complianceData?.company || company}
          periodMeta={complianceData?.periodMeta}
          onDownloadJson={handleDownloadGstr1Json}
        />
      )}

      {gstViewSection === 'GSTR2B_RECON' && (
        <Gstr2bReconPanel
          reconData={complianceData?.gstr2bRecon}
          canReview={canReview}
          reconciling={reconciling2B}
          onOpenAddGstr2b={openAddGstr2bSidebar}
          onTriggerImport2b={() => gstr2bInputRef.current?.click()}
          onReconcileAll={handleReconcileGstr2b}
          onOpen2bRegister={() => {
            setGstViewSection('GSTR2B');
            setPage(1);
          }}
          onOpenManualMatch={(row) => {
            setManualMatchError('');
            setManualMatchTarget(row);
          }}
          onUnlinkManualMatch={handleRemoveManualMatch}
        />
      )}

      {gstViewSection === 'INSTALLMENTS' && (
        <GstInstallmentTrackerPanel installmentTracker={complianceData?.installmentTracker} />
      )}

      {gstViewSection === 'GSTR3B' && (
        <Gstr3bOfficialPanel
          gstr3b={complianceData?.gstr3b}
          company={complianceData?.company || company}
          periodMeta={complianceData?.periodMeta}
          itcClaimMode={itcClaimModeOverride || complianceData?.periodState?.itcClaimMode}
          canReview={canReview}
          onToggleItcMode={handleToggleItcMode}
          onDownloadJson={handleDownloadGstr3bJson}
        />
      )}

      {gstViewSection === 'LEDGERS' && (
        <GstLedgersAndJournalsPanel
          key={ledgerDefaultSubView}
          defaultSubView={ledgerDefaultSubView}
          electronicLedgers={complianceData?.electronicLedgers}
          journalBook={complianceData?.journalBook}
          canReview={canReview}
          onCreateChallan={handleCreateChallan}
          onDeleteChallan={handleDeleteChallan}
        />
      )}

      {(gstViewSection === 'REVIEW' || gstViewSection === 'ITC_REGISTER' || gstViewSection === 'GSTR2B') && (
      <>
      {/* Compact 6 KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-2.5">
            <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 px-2.5 sm:px-3 py-2 min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">Entries</div>
              <div className="text-base sm:text-lg font-black text-[#14213D] dark:text-slate-100 tabular-nums truncate">{kpis.entries}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 px-2.5 sm:px-3 py-2 min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#8A5300] dark:text-amber-300 truncate">Needs Review</div>
              <div className="text-base sm:text-lg font-black text-[#8A5300] dark:text-amber-300 tabular-nums truncate">{kpis.needsReview}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 px-2.5 sm:px-3 py-2 min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#B4232F] dark:text-rose-400 truncate">Docs Pending</div>
              <div className="text-base sm:text-lg font-black text-[#B4232F] dark:text-rose-400 tabular-nums truncate">{kpis.docsPending}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 px-2.5 sm:px-3 py-2 min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400 truncate">ITC Docs Complete</div>
              <div className="text-sm sm:text-base font-black text-[#087A55] dark:text-emerald-400 tabular-nums truncate">{formatINRBank(kpis.itcDocsComplete)}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 px-2.5 sm:px-3 py-2 min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#8A5300] dark:text-amber-300 truncate">ITC Docs Pending</div>
              <div className="text-sm sm:text-base font-black text-[#8A5300] dark:text-amber-300 tabular-nums truncate">{formatINRBank(kpis.itcDocsPending)}</div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 px-2.5 sm:px-3 py-2 min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400 truncate">Sales Receipts</div>
              <div className="text-sm sm:text-base font-black text-[#3646C9] dark:text-indigo-400 tabular-nums truncate">{formatINRBank(kpis.salesReceipts)}</div>
            </div>
          </div>

          {/* Tax-Head Breakup & Filing Readiness Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 px-3 sm:px-3.5 py-2.5 shadow-2xs">
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">CGST (Unique ITC)</div>
              <div className="text-sm font-black text-[#14213D] dark:text-slate-100 font-mono tabular-nums truncate">{formatINRBank(taxBreakup.cgst)}</div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">SGST (Unique ITC)</div>
              <div className="text-sm font-black text-[#14213D] dark:text-slate-100 font-mono tabular-nums truncate">{formatINRBank(taxBreakup.sgst)}</div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 truncate">IGST (Unique ITC)</div>
              <div className="text-sm font-black text-[#14213D] dark:text-slate-100 font-mono tabular-nums truncate">{formatINRBank(taxBreakup.igst)}</div>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#087A55] dark:text-emerald-400 truncate">Total Registered ITC</div>
              <div className="text-sm font-black text-[#087A55] dark:text-emerald-400 font-mono tabular-nums truncate">{formatINRBank(taxBreakup.totalTax)}</div>
            </div>
            <div className="col-span-2 sm:col-span-1 min-w-0">
              <div className="text-[10px] font-bold uppercase text-[#3646C9] dark:text-indigo-400 truncate">Review Readiness</div>
              <div className="flex items-center gap-2 mt-0.5">
                <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div className="h-full rounded-full bg-[#3646C9] dark:bg-indigo-400 transition-all" style={{ width: `${readinessPct}%` }} />
                </div>
                <span className="text-xs font-black text-[#3646C9] dark:text-indigo-400 tabular-nums">{readinessPct}%</span>
              </div>
            </div>
          </div>

          {/* Month Summary Table + Mobile Cards */}
          <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
            <div className="px-3 sm:px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex items-center justify-between gap-2">
              <span className="text-[11px] font-black text-[#14213D] dark:text-slate-100 uppercase tracking-wide">
                Month Summary {month !== 'ALL' ? `— ${month}` : ''}
              </span>
              {month !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => { setMonth('ALL'); setPage(1); }}
                  className="text-[11px] font-bold text-[#3646C9] dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Show all months
                </button>
              )}
            </div>

            {/* Mobile / Tablet Month Summary Cards (< lg) */}
            <div className="lg:hidden divide-y divide-[#E3E8F0] dark:divide-slate-800">
              {monthlySummary.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">No monthly data for selected filter.</div>
              ) : (
                monthlySummary.map((m, idx) => (
                  <div
                    key={`${m.month}-${m.finYear}`}
                    onClick={() => {
                      setFinYear(m.finYear || 'ALL');
                      setMonth(month === m.month ? 'ALL' : m.month);
                      setPage(1);
                    }}
                    className={`p-3 space-y-2 cursor-pointer transition-colors ${
                      idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB]/70 dark:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-[#14213D] dark:text-slate-100">{m.month} ({m.finYear})</span>
                      <div className="flex items-center gap-2 text-[10.5px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold">
                          {m.entries} txns
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-[#8A5300] dark:text-amber-300 font-bold">
                          {m.needsReviewCount} pend
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-[10.5px] font-mono tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans uppercase text-slate-400">Credit</div>
                        <div className="font-semibold text-[#087A55] dark:text-emerald-400 truncate">{formatINRBank(m.credit)}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans uppercase text-slate-400">Debit</div>
                        <div className="font-semibold text-[#B4232F] dark:text-rose-400 truncate">{formatINRBank(m.debit)}</div>
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[9px] font-sans uppercase text-slate-400">Sales</div>
                        <div className="font-semibold text-[#3646C9] dark:text-indigo-400 truncate">{formatINRBank(m.salesReceipts)}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans uppercase text-slate-400">ITC Complete</div>
                        <div className="font-semibold text-[#087A55] dark:text-emerald-400 truncate">{formatINRBank(m.itcComplete)}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans uppercase text-slate-400">ITC Pending</div>
                        <div className="font-semibold text-[#8A5300] dark:text-amber-300 truncate">{formatINRBank(m.itcPending)}</div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Month Summary Table (UNCHANGED) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[780px] [&_th]:border-r [&_th]:border-[#CBD5E1] dark:border-slate-700 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-[#E2E8F0] dark:border-slate-800 [&_td:last-child]:border-r-0">
                <thead className="bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100">
                  <tr>
                    <th className="py-2 px-2.5">Month</th>
                    <th className="py-2 px-2.5 text-right">Entries</th>
                    <th className="py-2 px-2.5 text-right">Credit</th>
                    <th className="py-2 px-2.5 text-right">Debit</th>
                    <th className="py-2 px-2.5 text-right">Sales Receipts</th>
                    <th className="py-2 px-2.5 text-right">ITC Complete</th>
                    <th className="py-2 px-2.5 text-right">ITC Pending</th>
                    <th className="py-2 px-2.5 text-right">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs text-[#14213D] dark:text-slate-100">
                  {monthlySummary.length === 0 ? (
                    <tr><td colSpan={8} className="py-6 text-center text-slate-400 dark:text-slate-400">No monthly data for selected filter.</td></tr>
                  ) : (
                    monthlySummary.map((m, idx) => (
                      <tr
                        key={`${m.month}-${m.finYear}`}
                        onClick={() => {
                          setFinYear(m.finYear || 'ALL');
                          setMonth(month === m.month ? 'ALL' : m.month);
                          setPage(1);
                        }}
                        title="Click to filter working paper by this month"
                        className={`cursor-pointer transition-colors hover:bg-[#E8EEFA]/75 dark:hover:bg-slate-800/90 ${
                          idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB] dark:bg-slate-800/45'
                        }`}
                      >
                        <td className="py-1.5 px-2.5 font-bold">{m.month} ({m.finYear})</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{m.entries}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400 font-semibold">{formatINRBank(m.credit)}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#B4232F] dark:text-rose-400 font-semibold">{formatINRBank(m.debit)}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#3646C9] dark:text-indigo-400 font-semibold">{formatINRBank(m.salesReceipts)}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#087A55] dark:text-emerald-400 font-semibold">{formatINRBank(m.itcComplete)}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#8A5300] dark:text-amber-300 font-semibold">{formatINRBank(m.itcPending)}</td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold">{m.needsReviewCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Interactive Entry Review vs Verified ITC Invoice Register Table */}
          <div className="bg-white dark:bg-slate-900 rounded-[14px] border border-[#CBD5E1] dark:border-slate-700 overflow-hidden shadow-xs">
            <div className="px-3 sm:px-3.5 py-2 border-b border-[#CBD5E1] dark:border-slate-700 bg-[#EEF2F8] dark:bg-slate-800/95 flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                <button
                  type="button"
                  onClick={() => { setGstViewSection('REVIEW'); setPage(1); }}
                  className={`px-2 sm:px-3 py-1 rounded-lg text-[10.5px] sm:text-[11px] font-black transition-colors cursor-pointer text-center ${
                    gstViewSection === 'REVIEW'
                      ? 'bg-[#3646C9] text-white shadow-2xs'
                      : 'text-[#14213D] dark:text-slate-200 hover:bg-[#F3F6FB] dark:hover:bg-slate-800'
                  }`}
                >
                  Entry Review ({filteredReviewEntries.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setGstViewSection('ITC_REGISTER'); setPage(1); }}
                  className={`px-2 sm:px-3 py-1 rounded-lg text-[10.5px] sm:text-[11px] font-black transition-colors cursor-pointer text-center ${
                    gstViewSection === 'ITC_REGISTER'
                      ? 'bg-[#3646C9] text-white shadow-2xs'
                      : 'text-[#14213D] dark:text-slate-200 hover:bg-[#F3F6FB] dark:hover:bg-slate-800'
                  }`}
                >
                  ITC Invoice Register ({filteredItcRegister.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setGstViewSection('GSTR2B'); setPage(1); }}
                  className={`px-2 sm:px-3 py-1 rounded-lg text-[10.5px] sm:text-[11px] font-black transition-colors cursor-pointer text-center ${
                    gstViewSection === 'GSTR2B'
                      ? 'bg-[#3646C9] text-white shadow-2xs'
                      : 'text-[#14213D] dark:text-slate-200 hover:bg-[#F3F6FB] dark:hover:bg-slate-800'
                  }`}
                >
                  GSTR-2B Register ({filteredGstr2bRows.length})
                </button>
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {gstViewSection === 'REVIEW'
                  ? `Showing ${filteredReviewEntries.length} of ${entries.length} total entries`
                  : gstViewSection === 'ITC_REGISTER'
                    ? `Showing ${filteredItcRegister.length} of ${itcRegister.length} unique invoice(s)`
                    : `Showing ${filteredGstr2bRows.length} of ${gstr2bSummary.count} GSTR-2B portal invoice(s)`}
              </span>
            </div>

            {gstViewSection === 'GSTR2B' ? (
              <Gstr2bTableContent
                loading={loading2B}
                rows={paginatedRows}
                summary={gstr2bSummary}
                matchFilter={gstr2bMatchFilter}
                onMatchFilterChange={(nextFilter) => {
                  setGstr2bMatchFilter(nextFilter);
                  setPage(1);
                }}
                canReview={canReview}
                reconciling={reconciling2B}
                onOpenAdd={openAddGstr2bSidebar}
                onOpenEdit={openEditGstr2bSidebar}
                onOpenDelete={(row) => setDeletingGstr2b(row)}
                onReconcileAll={handleReconcileGstr2b}
                onDownloadTemplate={handleDownloadGstr2bTemplate}
              />
            ) : (
            <>
            {/* MOBILE & TABLET GST ENTRY / ITC CARDS (< lg) */}
            <div className="lg:hidden divide-y divide-[#E3E8F0] dark:divide-slate-800 max-h-[60vh] overflow-y-auto">
              {loading ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  {gstViewSection === 'REVIEW' ? 'Loading GST entries...' : 'Loading ITC register...'}
                </div>
              ) : paginatedRows.length === 0 ? (
                <div className="py-8 px-4 text-center text-xs text-slate-400">
                  {gstViewSection === 'REVIEW'
                    ? 'No entries match this filter.'
                    : 'No ITC invoices linked or entered for this period.'}
                </div>
              ) : gstViewSection === 'REVIEW' ? (
                paginatedRows.map((e, idx) => (
                  <div
                    key={e.id}
                    className={`p-3 space-y-2 ${
                      highlightedTxnId === e.id
                        ? 'bg-indigo-100/75 dark:bg-indigo-950/60 ring-1 ring-inset ring-[#3646C9]/40'
                        : idx % 2 === 0
                          ? 'bg-white dark:bg-slate-900'
                          : 'bg-[#F3F6FB]/70 dark:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200">{e.txn_date_display}</span>
                          {e.needs_review ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border border-[#8A5300]/25 dark:border-amber-500/30">
                              <Clock className="w-2.5 h-2.5" /> {e.needs_recheck ? 'Re-check' : 'Needs review'}
                            </span>
                          ) : e.docs_complete ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Docs complete
                            </span>
                          ) : e.docs_pending ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25 dark:border-rose-500/30">
                              <AlertTriangle className="w-2.5 h-2.5" /> Docs pending
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
                              <FileCheck2 className="w-2.5 h-2.5" /> Reviewed
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-xs text-[#14213D] dark:text-slate-100 break-words">
                          {e.remarks || e.party_name || '—'}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 break-words">{e.description}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openReviewModal(e)}
                        className="px-2.5 py-1 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        {canReview ? 'Review' : 'View'}
                      </button>
                    </div>

                    <div className="text-[11px] space-y-0.5">
                      <div className="font-bold text-[#14213D] dark:text-slate-100">{e.treatment}</div>
                      {e.suggested_treatment && e.suggested_treatment !== 'Unreviewed' && e.treatment === 'Unreviewed' && (
                        <div className="text-[10px] font-semibold text-[#8A5300] dark:text-amber-300">
                          Suggested: {e.suggested_treatment}
                        </div>
                      )}
                      {(e.invoice_no || e.allocations?.length > 0 || e.gstin || e.has_linked_erp_invoice) && (
                        <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                          <span>Inv: {e.invoice_no || (e.allocations?.length > 0 ? `${e.allocations.length} linked` : '—')}</span>
                          {e.gstin && <span>GSTIN: {e.gstin}</span>}
                          {renderPaymentStatusBadge(e.linked_payment_status)}
                          {renderInvoiceEyeOrMissing({
                            files: e.linked_invoice_files,
                            invoiceNo: e.invoice_no,
                            partyName: e.party_name,
                            showMissing: Boolean(e.has_linked_erp_invoice)
                          })}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 rounded-xl p-2 font-mono tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans font-bold uppercase text-slate-400">Debit</div>
                        <div className="font-bold text-[#B4232F] dark:text-rose-400 truncate">{e.debit > 0 ? formatINRBank(e.debit) : '—'}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans font-bold uppercase text-slate-400">Credit</div>
                        <div className="font-bold text-[#087A55] dark:text-emerald-400 truncate">{e.credit > 0 ? formatINRBank(e.credit) : '—'}</div>
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[9px] font-sans font-bold uppercase text-slate-400">GST</div>
                        <div className="font-bold text-[#14213D] dark:text-slate-100 truncate">{e.total_tax > 0 ? formatINRBank(e.total_tax) : '—'}</div>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                paginatedRows.map((inv, idx) => (
                  <div
                    key={`${inv.invoice_source}-${inv.invoice_no}-${idx}`}
                    className={`p-3 space-y-2 ${idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB]/70 dark:bg-slate-800/35'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-xs text-[#14213D] dark:text-slate-100">
                          {inv.invoice_no || '—'}
                        </div>
                        <div className="font-semibold text-xs text-slate-700 dark:text-slate-200 break-words">
                          {inv.party_name || '—'}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2">
                          <span>{inv.invoice_date ? formatBankDisplayDate(inv.invoice_date) : '—'}</span>
                          {inv.gstin && <span>GSTIN: {inv.gstin}</span>}
                          {inv.hsn_sac && <span>HSN: {inv.hsn_sac}</span>}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {renderPaymentStatusBadge(inv.payment_status)}
                        {renderInvoiceEyeOrMissing({
                          files: inv.invoice_files,
                          invoiceNo: inv.invoice_no,
                          partyName: inv.party_name,
                          showMissing: Boolean(inv.invoice_id || (inv.invoice_source && inv.invoice_source !== 'DIRECT' && inv.invoice_source !== 'GSTR2B'))
                        })}
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${
                          inv.found_in_gstr2b === 'Yes'
                            ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border-[#087A55]/25 dark:border-emerald-500/30'
                            : inv.found_in_gstr2b === 'No'
                              ? 'bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border-[#B4232F]/25 dark:border-rose-500/30'
                              : 'bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border-[#8A5300]/25 dark:border-amber-500/30'
                        }`}>
                          2B: {inv.found_in_gstr2b || 'Not Checked'}
                        </span>
                        {inv.docs_complete ? (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
                            Complete
                          </span>
                        ) : (
                          <span className="inline-flex px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25 dark:border-rose-500/30">
                            Docs Pending
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[10.5px] bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 rounded-xl p-2 font-mono tabular-nums">
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans uppercase text-slate-400">Taxable</div>
                        <div className="font-semibold truncate">{formatINRBank(inv.taxable)}</div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] font-sans uppercase text-slate-400">CGST/SGST</div>
                        <div className="font-semibold truncate">{formatINRBank((inv.cgst || 0) + (inv.sgst || 0))}</div>
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[9px] font-sans uppercase text-slate-400">IGST / Total Tax</div>
                        <div className="font-bold text-[#087A55] dark:text-emerald-400 truncate">{formatINRBank(inv.total_tax)}</div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* DESKTOP TABLE (UNCHANGED) */}
            <div className="hidden lg:block overflow-x-auto max-h-[55vh]">
              {gstViewSection === 'REVIEW' ? (
                <table className="w-full text-left border-collapse min-w-[1050px] [&_th]:border-r [&_th]:border-[#CBD5E1] dark:border-slate-700 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-[#E2E8F0] dark:border-slate-800 [&_td:last-child]:border-r-0">
                  <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100">
                    <tr>
                      <th className="py-2 px-2.5 w-20">Action</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">Date</th>
                      <th className="py-2 px-2.5 min-w-[200px]">Remarks / Description</th>
                      <th className="py-2 px-2.5 text-right">Debit</th>
                      <th className="py-2 px-2.5 text-right">Credit</th>
                      <th className="py-2 px-2.5">Treatment</th>
                      <th className="py-2 px-2.5">Invoice</th>
                      <th className="py-2 px-2.5 text-right">GST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs text-[#14213D] dark:text-slate-100">
                    {loading ? (
                      <tr><td colSpan={9} className="py-8 text-center text-slate-400 dark:text-slate-400">Loading GST entries...</td></tr>
                    ) : paginatedRows.length === 0 ? (
                      <tr><td colSpan={9} className="py-8 text-center text-slate-400 dark:text-slate-400">No entries match this filter.</td></tr>
                    ) : (
                      paginatedRows.map((e, idx) => (
                        <tr
                          key={e.id}
                          className={`align-top transition-colors hover:bg-[#E8EEFA]/75 dark:hover:bg-slate-800/90 ${
                            highlightedTxnId === e.id
                              ? 'bg-indigo-100/75 dark:bg-indigo-950/60 ring-1 ring-inset ring-[#3646C9]/40'
                              : idx % 2 === 0
                                ? 'bg-white dark:bg-slate-900'
                                : 'bg-[#F3F6FB] dark:bg-slate-800/45'
                          }`}
                        >
                          <td className="py-1.5 px-2.5">
                            <button
                              type="button"
                              onClick={() => openReviewModal(e)}
                              className="px-2.5 py-1 rounded-lg bg-[#3646C9] hover:bg-[#2b39ab] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                            >
                              {canReview ? 'Review' : 'View'}
                            </button>
                          </td>
                          <td className="py-1.5 px-2.5 whitespace-nowrap">
                            {e.needs_review ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border border-[#8A5300]/25 dark:border-amber-500/30">
                                <Clock className="w-3 h-3" /> {e.needs_recheck ? 'Re-check' : 'Needs review'}
                              </span>
                            ) : e.docs_complete ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3" /> Docs complete
                              </span>
                            ) : e.docs_pending ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25 dark:border-rose-500/30">
                                <AlertTriangle className="w-3 h-3" /> Docs pending
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
                                <FileCheck2 className="w-3 h-3" /> Reviewed
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono whitespace-nowrap text-[11.5px]">{e.txn_date_display}</td>
                          <td className="py-1.5 px-2.5 max-w-[260px]">
                            <div className="font-semibold text-[#14213D] dark:text-slate-100 break-words text-[11.5px]">{e.remarks || e.party_name || '—'}</div>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate" title={e.description}>{e.description}</div>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold text-[#B4232F] dark:text-rose-400 whitespace-nowrap">
                            {e.debit > 0 ? formatINRBank(e.debit) : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold text-[#087A55] dark:text-emerald-400 whitespace-nowrap">
                            {e.credit > 0 ? formatINRBank(e.credit) : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-[11.5px]">
                            <div className="font-bold text-[#14213D] dark:text-slate-100">{e.treatment}</div>
                            {e.suggested_treatment && e.suggested_treatment !== 'Unreviewed' && e.treatment === 'Unreviewed' && (
                              <div className="text-[10px] font-semibold text-[#8A5300] dark:text-amber-300">
                                Suggested: {e.suggested_treatment}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 font-mono text-[11px] space-y-1">
                            <div>{e.invoice_no || (e.allocations?.length > 0 ? `${e.allocations.length} linked` : '—')}</div>
                            {e.gstin && <div className="text-[10px] text-slate-500 dark:text-slate-400">{e.gstin}</div>}
                            {(e.linked_payment_status || e.has_linked_erp_invoice) && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {renderPaymentStatusBadge(e.linked_payment_status)}
                                {renderInvoiceEyeOrMissing({
                                  files: e.linked_invoice_files,
                                  invoiceNo: e.invoice_no,
                                  partyName: e.party_name,
                                  showMissing: Boolean(e.has_linked_erp_invoice)
                                })}
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                            {e.total_tax > 0 ? formatINRBank(e.total_tax) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left border-collapse min-w-[1120px] [&_th]:border-r [&_th]:border-[#CBD5E1] dark:border-slate-700 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-[#E2E8F0] dark:border-slate-800 [&_td:last-child]:border-r-0">
                  <thead className="sticky top-0 z-10 bg-[#EEF2F8] dark:bg-slate-800/95 border-b-2 border-[#CBD5E1] dark:border-slate-700 text-[10.5px] font-bold uppercase text-[#14213D] dark:text-slate-100">
                    <tr>
                      <th className="py-2 px-2.5">Invoice No</th>
                      <th className="py-2 px-2.5">Inv Date</th>
                      <th className="py-2 px-2.5">Party / Vendor</th>
                      <th className="py-2 px-2.5">GSTIN</th>
                      <th className="py-2 px-2.5">HSN/SAC</th>
                      <th className="py-2 px-2.5 text-right">Taxable</th>
                      <th className="py-2 px-2.5 text-right">CGST</th>
                      <th className="py-2 px-2.5 text-right">SGST</th>
                      <th className="py-2 px-2.5 text-right">IGST</th>
                      <th className="py-2 px-2.5 text-right">Total Tax</th>
                      <th className="py-2 px-2.5 text-center">GSTR-2B</th>
                      <th className="py-2 px-2.5 text-center">Payment</th>
                      <th className="py-2 px-2.5 text-center">Invoice Doc</th>
                      <th className="py-2 px-2.5 text-center">Docs Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E8F0] dark:divide-slate-800 text-xs text-[#14213D] dark:text-slate-100">
                    {loading ? (
                      <tr><td colSpan={14} className="py-8 text-center text-slate-400 dark:text-slate-400">Loading ITC register...</td></tr>
                    ) : paginatedRows.length === 0 ? (
                      <tr><td colSpan={14} className="py-8 text-center text-slate-400 dark:text-slate-400">No ITC invoices linked or entered for this period.</td></tr>
                    ) : (
                      paginatedRows.map((inv, idx) => (
                        <tr
                          key={`${inv.invoice_source}-${inv.invoice_no}-${idx}`}
                          className={`transition-colors hover:bg-[#E8EEFA]/75 dark:hover:bg-slate-800/90 ${
                            idx % 2 === 0 ? 'bg-white dark:bg-slate-900' : 'bg-[#F3F6FB] dark:bg-slate-800/45'
                          }`}
                        >
                          <td className="py-1.5 px-2.5 font-mono font-bold whitespace-nowrap">{inv.invoice_no || '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono whitespace-nowrap text-[11.5px]">
                            {inv.invoice_date ? formatBankDisplayDate(inv.invoice_date) : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 font-semibold max-w-[200px] truncate" title={inv.party_name}>{inv.party_name || '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono text-[11px]">{inv.gstin || '—'}</td>
                          <td className="py-1.5 px-2.5 font-mono text-[11px]">{inv.hsn_sac || '—'}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(inv.taxable)}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(inv.cgst)}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(inv.sgst)}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums">{formatINRBank(inv.igst)}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold text-[#087A55] dark:text-emerald-400">{formatINRBank(inv.total_tax)}</td>
                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${
                              inv.found_in_gstr2b === 'Yes'
                                ? 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border-[#087A55]/25 dark:border-emerald-500/30'
                                : inv.found_in_gstr2b === 'No'
                                  ? 'bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border-[#B4232F]/25 dark:border-rose-500/30'
                                  : 'bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border-[#8A5300]/25 dark:border-amber-500/30'
                            }`}>
                              {inv.found_in_gstr2b || 'Not Checked'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                            {renderPaymentStatusBadge(inv.payment_status) || <span className="text-slate-400">—</span>}
                          </td>
                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                            {renderInvoiceEyeOrMissing({
                              files: inv.invoice_files,
                              invoiceNo: inv.invoice_no,
                              partyName: inv.party_name,
                              showMissing: Boolean(inv.invoice_id || (inv.invoice_source && inv.invoice_source !== 'DIRECT' && inv.invoice_source !== 'GSTR2B'))
                            }) || <span className="text-slate-400 text-[10px]">Not Uploaded</span>}
                          </td>
                          <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                            {inv.docs_complete ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-400 border border-[#087A55]/25 dark:border-emerald-500/30">
                                Complete
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-400 border border-[#B4232F]/25 dark:border-rose-500/30">
                                Docs Pending
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
            </>
            )}

            <BankStatementPagination
              page={safePage}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={pageSize}
              onPageChange={(nextPage) => setPage(nextPage)}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              itemLabel={gstViewSection === 'REVIEW' ? 'entries' : gstViewSection === 'ITC_REGISTER' ? 'invoices' : 'GSTR-2B rows'}
            />
          </div>
      </>
      )}

      {/* Review Popup Modal */}
      {reviewingEntry && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => !savingReview && setReviewingEntry(null)}>
          <form
            onSubmit={handleSaveReview}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-[14px] border border-[#E3E8F0] dark:border-slate-800 w-full max-w-3xl p-3.5 sm:p-5 space-y-3.5 shadow-xl max-h-[94dvh] sm:max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between border-b border-[#E3E8F0] dark:border-slate-800 pb-2.5 gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-black text-[#14213D] dark:text-slate-100">GST Entry Review (Working Paper)</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  {reviewingEntry.txnDateDisplay} • {reviewingEntry.debit > 0 ? `Debit ${formatINRBank(reviewingEntry.debit)}` : `Credit ${formatINRBank(reviewingEntry.credit)}`} • {reviewingEntry.description}
                </p>
              </div>
              <button type="button" onClick={() => setReviewingEntry(null)} className="p-1.5 rounded-lg hover:bg-[#F4F6FA] dark:hover:bg-slate-800 shrink-0 cursor-pointer" aria-label="Close modal">
                <X className="w-4 h-4" />
              </button>
            </div>

            {reviewingEntry.suggestedTreatment && reviewingEntry.suggestedTreatment !== 'Unreviewed' && (
              <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-xs text-[#3646C9] dark:text-indigo-400 font-semibold flex flex-wrap items-center justify-between gap-2">
                <span>
                  Suggestion: <strong>{reviewingEntry.suggestedTreatment}</strong> — {reviewingEntry.suggestionReason}
                </span>
                {canReview && reviewingEntry.treatment !== reviewingEntry.suggestedTreatment && (
                  <button
                    type="button"
                    onClick={() => setReviewingEntry({ ...reviewingEntry, treatment: reviewingEntry.suggestedTreatment })}
                    className="px-2 py-0.5 rounded-lg bg-[#3646C9] text-white text-[10.5px] font-bold cursor-pointer shrink-0"
                  >
                    Apply Suggestion
                  </button>
                )}
              </div>
            )}

            {invoiceExceedsPaymentWarning && (
              <div className="p-2 rounded-xl bg-[#FEF4E6] dark:bg-amber-500/15 border border-[#8A5300]/30 dark:border-amber-500/30 text-[#8A5300] dark:text-amber-300 text-xs font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Warning: Linked invoice total ({formatINRBank(linkedInvoiceTotal)}) is higher than this payment ({formatINRBank(paymentAmount)}).</span>
              </div>
            )}

            {reviewError && (
              <div className="p-2 rounded-xl bg-[#FDECEC] dark:bg-rose-500/15 border border-[#B4232F]/30 dark:border-rose-500/30 text-[#B4232F] dark:text-rose-400 text-xs font-semibold">
                {reviewError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Treatment</label>
                <ResponsiveSearchDropdown
                  disabled={!canReview}
                  options={GST_TREATMENT_OPTIONS}
                  value={reviewingEntry.treatment}
                  onChange={(val) => setReviewingEntry({ ...reviewingEntry, treatment: val })}
                  title="Select GST Treatment"
                  ariaLabel="Select GST Treatment"
                  placeholder="Select treatment..."
                  searchPlaceholder="Search treatment, ITC, asset, RCM, salary..."
                  groupByCategory
                  minMenuWidth={360}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Invoice No</label>
                <input
                  disabled={!canReview}
                  type="text"
                  value={reviewingEntry.invoiceNo}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, invoiceNo: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 font-mono dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Invoice Date</label>
                <input
                  disabled={!canReview}
                  type="date"
                  value={reviewingEntry.invoiceDate}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, invoiceDate: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 font-mono dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">GSTIN (15-char checked)</label>
                <input
                  disabled={!canReview}
                  type="text"
                  maxLength={15}
                  value={reviewingEntry.gstin}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, gstin: e.target.value.toUpperCase() })}
                  placeholder="33AABCU9603R1ZM"
                  className={`w-full h-9 px-2.5 rounded-xl border font-mono ${!gstinCheck.valid ? 'border-[#B4232F] bg-[#FDECEC]/30 dark:bg-rose-500/15' : 'border-[#E3E8F0] dark:border-slate-800'}`}
                />
                {!gstinCheck.valid && <div className="text-[10px] text-[#B4232F] dark:text-rose-400 font-semibold mt-0.5">{gstinCheck.error}</div>}
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">HSN / SAC</label>
                <input
                  disabled={!canReview}
                  type="text"
                  value={reviewingEntry.hsnSac}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, hsnSac: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 font-mono dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Taxable Amount (₹)</label>
                <input
                  disabled={!canReview}
                  type="number"
                  step="0.01"
                  min="0"
                  value={reviewingEntry.taxableAmount}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, taxableAmount: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">CGST (₹)</label>
                <input
                  disabled={!canReview}
                  type="number"
                  step="0.01"
                  min="0"
                  value={reviewingEntry.cgstAmount}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, cgstAmount: e.target.value, sgstAmount: e.target.value, igstAmount: '0' })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">SGST (₹ — equals CGST)</label>
                <input
                  disabled={!canReview}
                  type="number"
                  step="0.01"
                  min="0"
                  value={reviewingEntry.sgstAmount}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, sgstAmount: e.target.value, igstAmount: '0' })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">IGST (₹ — or CGST+SGST)</label>
                <input
                  disabled={!canReview}
                  type="number"
                  step="0.01"
                  min="0"
                  value={reviewingEntry.igstAmount}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, igstAmount: e.target.value, cgstAmount: '0', sgstAmount: '0' })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Found in GSTR-2B</label>
                <ResponsiveSearchDropdown
                  disabled={!canReview}
                  options={GSTR2B_OPTION_ITEMS}
                  value={reviewingEntry.foundInGstr2b}
                  onChange={(val) => setReviewingEntry({ ...reviewingEntry, foundInGstr2b: val })}
                  title="Found in GSTR-2B"
                  ariaLabel="Found in GSTR-2B"
                  placeholder="Select status..."
                  searchPlaceholder="Search 2B match status..."
                  minMenuWidth={280}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">IMS Status</label>
                <ResponsiveSearchDropdown
                  disabled={!canReview}
                  options={IMS_STATUS_OPTION_ITEMS}
                  value={reviewingEntry.imsStatus}
                  onChange={(val) => setReviewingEntry({ ...reviewingEntry, imsStatus: val })}
                  title="IMS Status"
                  ariaLabel="IMS Status"
                  placeholder="Select IMS status..."
                  searchPlaceholder="Search IMS action..."
                  minMenuWidth={260}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">Notes</label>
                <input
                  disabled={!canReview}
                  type="text"
                  value={reviewingEntry.notes}
                  onChange={(e) => setReviewingEntry({ ...reviewingEntry, notes: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#E3E8F0] dark:border-slate-800 bg-[#F4F6FA] dark:bg-slate-800 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-[#14213D] dark:text-slate-100 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400" /> Linked ERP Invoices &amp; GSTR-2B (Tax counted once per invoice)
                </span>
              </div>

              {reviewingEntry.allocations.length > 0 && (
                <div className="space-y-1.5">
                  {reviewingEntry.allocations.map((al, i) => (
                    <div key={i} className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-[#E3E8F0] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-[#3646C9] dark:text-indigo-400">{al.invoiceSource}</span> • <span className="font-mono font-bold">{al.invoiceNo}</span>
                          {al.partyName && <span className="text-slate-600 dark:text-slate-300">({al.partyName})</span>}
                          {renderPaymentStatusBadge(al.paymentStatus)}
                          {renderInvoiceEyeOrMissing({
                            files: al.invoiceFiles,
                            invoiceNo: al.invoiceNo,
                            partyName: al.partyName,
                            showMissing: al.invoiceSource !== 'GSTR2B'
                          })}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Inv Total: {formatINRBank(al.invoiceTotal)} • Tax: {formatINRBank((al.invoiceCgst || 0) + (al.invoiceSgst || 0) + (al.invoiceIgst || 0))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">Allocated ₹</span>
                        <input
                          disabled={!canReview}
                          type="number"
                          step="0.01"
                          value={al.allocatedAmount}
                          onChange={(e) => updateAllocationAmount(i, e.target.value)}
                          className="w-24 h-7 px-2 rounded border border-[#E3E8F0] dark:border-slate-800 text-right font-mono tabular-nums text-xs"
                        />
                        {canReview && (
                          <button type="button" onClick={() => removeAllocation(i)} className="text-[#B4232F] dark:text-rose-400 p-1">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {canReview && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {[
                        { id: 'ALL', label: 'All Sources' },
                        { id: 'PURCHASE_ORDER', label: 'Purchase PO' },
                        { id: 'EXPENSE', label: 'Expense' },
                        { id: 'SALES_INVOICE', label: 'Sales Invoices' },
                        { id: 'ASSET', label: 'Asset PO / AP' },
                        { id: 'GSTR2B', label: 'GSTR-2B' }
                      ].map((srcTab) => {
                        const cnt = erpInvoiceMeta.sourceCounts?.[srcTab.id];
                        return (
                          <button
                            key={srcTab.id}
                            type="button"
                            onClick={() => {
                              setErpInvoiceSource(srcTab.id);
                              setShowAllInvoices(false);
                              fetchMatchingErpInvoices(erpInvoiceQuery, srcTab.id);
                            }}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors inline-flex items-center gap-1 cursor-pointer ${
                              erpInvoiceSource === srcTab.id
                                ? 'bg-[#3646C9] text-white'
                                : 'bg-white dark:bg-slate-900 border border-[#E3E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span>{srcTab.label}</span>
                            {cnt !== undefined && (
                              <span className={`px-1 rounded text-[9.5px] tabular-nums ${
                                erpInvoiceSource === srcTab.id
                                  ? 'bg-white/20 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                              }`}>
                                {cnt}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <span className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      Showing <strong className="text-[#14213D] dark:text-slate-100">{filteredErpInvoices.length}</strong>
                      {erpInvoiceMeta.totalRecords > 0 && erpInvoiceMeta.totalRecords !== filteredErpInvoices.length
                        ? ` of ${erpInvoiceMeta.totalRecords}`
                        : ''}{' '}
                      record(s)
                    </span>
                  </div>

                  {/* Quick Payment Status Filter (Paid / Partial / Unpaid) */}
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mr-1">Payment:</span>
                    {[
                      { id: 'ALL', label: 'All' },
                      { id: 'UNPAID', label: 'Unpaid' },
                      { id: 'PARTIAL', label: 'Partial' },
                      { id: 'PAID', label: 'Paid' }
                    ].map((pOpt) => (
                      <button
                        key={pOpt.id}
                        type="button"
                        onClick={() => {
                          setErpPaymentFilter(pOpt.id);
                          setShowAllInvoices(false);
                        }}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                          erpPaymentFilter === pOpt.id
                            ? 'bg-[#111A36] dark:bg-indigo-600 text-white border-transparent'
                            : 'bg-white dark:bg-slate-900 border-[#E3E8F0] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {pOpt.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={erpInvoiceQuery}
                      onChange={(e) => {
                        setErpInvoiceQuery(e.target.value);
                        fetchMatchingErpInvoices(e.target.value, erpInvoiceSource);
                      }}
                      placeholder="Search supplier/customer name, phone, PO / Asset / Expense / Sales running no, GSTIN, or amount (typo tolerant)..."
                      className="w-full h-8 pl-8 pr-8 rounded-lg border border-[#E3E8F0] dark:border-slate-800 bg-white dark:bg-slate-950 text-xs dark:text-slate-100"
                    />
                    {erpInvoiceQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setErpInvoiceQuery('');
                          fetchMatchingErpInvoices('', erpInvoiceSource);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {loadingInvoices ? (
                      <div className="text-[11px] text-slate-400 dark:text-slate-400 py-2">Searching ERP invoices...</div>
                    ) : filteredErpInvoices.length === 0 ? (
                      <div className="text-[11px] text-slate-400 dark:text-slate-400 py-2 text-center">No matching invoices found.</div>
                    ) : (
                      (showAllInvoices ? filteredErpInvoices : filteredErpInvoices.slice(0, 40)).map((inv, idx) => (
                        <div key={`${inv.invoice_source}-${inv.invoice_id}-${idx}`} className="bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-[#E3E8F0] dark:border-slate-800 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-[11px]">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[#14213D] dark:text-slate-100">{inv.invoice_no}</span>
                              <span className="text-slate-600 dark:text-slate-300 truncate max-w-[180px]">{inv.party_name}</span>
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">{inv.nature}</span>
                              {renderPaymentStatusBadge(inv.payment_status)}
                              {inv.in_gstr2b && <span className="text-[10px] font-bold text-[#087A55] dark:text-emerald-400">GSTR-2B ✓</span>}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate font-mono mt-0.5">
                              {[
                                inv.running_ref && inv.running_ref !== inv.invoice_no ? `Ref: ${inv.running_ref}` : '',
                                inv.party_phone ? `Ph: ${inv.party_phone}` : '',
                                inv.party_gstin ? `GSTIN: ${inv.party_gstin}` : '',
                                inv.invoice_date ? inv.invoice_date : '',
                                inv.payment_status === 'PARTIAL' && inv.due_amount > 0 ? `Due: ${formatINRBank(inv.due_amount)}` : ''
                              ].filter(Boolean).join(' • ')}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {renderInvoiceEyeOrMissing({
                              files: inv.invoice_files,
                              invoiceNo: inv.invoice_no,
                              partyName: inv.party_name,
                              showMissing: inv.invoice_source !== 'GSTR2B'
                            })}
                            <span className="font-mono font-bold tabular-nums">{formatINRBank(inv.invoice_total)}</span>
                            <button
                              type="button"
                              onClick={() => linkErpInvoiceToReview(inv)}
                              className="px-2 py-0.5 rounded bg-[#3646C9] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" /> Link
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                    {!loadingInvoices && filteredErpInvoices.length > 40 && !showAllInvoices && (
                      <button
                        type="button"
                        onClick={() => setShowAllInvoices(true)}
                        className="w-full py-1.5 rounded-lg border border-dashed border-[#CBD5E1] dark:border-slate-700 text-[11px] font-bold text-[#3646C9] dark:text-indigo-400 hover:bg-white dark:hover:bg-slate-900 cursor-pointer"
                      >
                        Show all {filteredErpInvoices.length} matching records
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2.5 border-t border-[#E3E8F0] dark:border-slate-800">
              <button
                type="button"
                disabled={savingReview}
                onClick={() => setReviewingEntry(null)}
                className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-xl border border-[#E3E8F0] dark:border-slate-800 text-xs font-bold text-[#14213D] dark:text-slate-100 text-center cursor-pointer"
              >
                Cancel
              </button>
              {canReview && (
                <button
                  type="submit"
                  disabled={savingReview}
                  className="w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-xl bg-[#3646C9] hover:bg-[#2b39ab] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {savingReview && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save review</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Right Slide-Over Drawer — Manual GSTR-2B Match & Override */}
      <GstManualMatchDrawer
        key={manualMatchTarget ? `${manualMatchTarget.sourceType}|${manualMatchTarget.sourceId}` : 'closed'}
        targetRow={manualMatchTarget}
        portalCandidates={complianceData?.gstr2bRecon?.portalCandidates || []}
        bookPurchaseRows={complianceData?.gstr2bRecon?.rows || []}
        saving={savingManualMatch}
        error={manualMatchError}
        onClose={() => setManualMatchTarget(null)}
        onSaveMatch={handleSaveManualMatch}
        onRemoveMatch={handleRemoveManualMatch}
      />

      {/* Right Sidebar Drawer — Add Single GSTR-2B OR Edit GSTR-2B Row */}
      <Gstr2bRightSidebar
        sidebarMode={gstrSidebarMode}
        editingRow={editingGstr2b}
        setEditingRow={setEditingGstr2b}
        saving={gstrSaving}
        error={gstrError}
        onClose={closeGstr2bSidebar}
        onSave={handleSaveGstr2b}
      />

      {/* Delete Confirmation Modal for GSTR-2B Row */}
      <Gstr2bDeleteModal
        deletingRow={deletingGstr2b}
        deleting={gstrDeleting}
        onCancel={() => setDeletingGstr2b(null)}
        onConfirm={handleConfirmDeleteGstr2b}
      />

      {/* Invoice Document Preview Modal (Image / PDF) */}
      {previewInvoiceData && (
        <InvoiceViewerToolModal
          files={previewInvoiceData.files}
          title={previewInvoiceData.title}
          poReference={previewInvoiceData.poReference}
          invoiceNo={previewInvoiceData.invoiceNo}
          onClose={() => setPreviewInvoiceData(null)}
        />
      )}
    </div>
  );
}
