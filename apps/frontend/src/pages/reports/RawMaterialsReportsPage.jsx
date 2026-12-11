import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  Layers,
  Moon,
  Printer,
  RefreshCw,
  ShieldAlert,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import {
  buildRawMaterialsAuditModel,
  fmtDateISO,
  fmtInr,
  fmtQty,
  REPORT_CHART_COLORS,
} from '@/utils/rawMaterialsReportUtils';
import {
  AuditSectionCard,
  ChartWithTableCard,
  KpiJumpCard,
  ReportDataTable,
  StatusBadge,
} from '@/components/reports/RawMaterialsReportParts';

const THEME_STORAGE_KEY = 'erp_rm_audit_theme';

function getInitialTheme() {
  if (typeof window === 'undefined') return false;
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'dark') return true;
  if (saved === 'light') return false;
  if (document.documentElement.classList.contains('dark')) return true;
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches || false;
}

function formatInrAxis(v, compact = false) {
  const num = Number(v || 0);
  if (!compact) return fmtInr(num);
  if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
  if (Math.abs(num) >= 1000) return `₹${(num / 1000).toFixed(0)}k`;
  return `₹${num}`;
}

export default function RawMaterialsReportsPage() {
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';
  const topRef = useRef(null);

  const [isDark, setIsDark] = useState(getInitialTheme);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState([]);
  const [rawPayloads, setRawPayloads] = useState(null);

  // Part 2 collapsible detail sections (open by default for complete visibility, toggleable)
  const [openSections, setOpenSections] = useState({
    s1: true,
    s2: true,
    s3: false,
    s5: false,
    s6: true,
    s7: true,
  });

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
      } catch {
        // ignore storage quota failures
      }
      return next;
    });
  };

  const scrollToSection = useCallback((id) => {
    if (['s1', 's2', 's3', 's5', 's6', 's7'].includes(id)) {
      setOpenSections((prev) => ({ ...prev, [id]: true }));
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const behavior = reduced ? 'auto' : 'smooth';
    window.requestAnimationFrame(() => {
      if (id === 'top') {
        topRef.current?.scrollIntoView({ behavior, block: 'start' });
        return;
      }
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior, block: 'start' });
    });
  }, []);

  const fetchAuditPayloads = useCallback(async () => {
    const endpoints = [
      { key: 'execDash', url: '/dashboard/executive', params: { period: 'all_time' } },
      { key: 'invDash', url: '/dashboard/inventory', params: { period: 'all_time' } },
      { key: 'kpiData', url: '/dashboard/kpis' },
      { key: 'purchaseOrders', url: '/rm/po' },
      { key: 'rmStock', url: '/rm-stock' },
      { key: 'rmInOut', url: '/rm-stock/in-out', params: { period: 'all' } },
      { key: 'rmFefo', url: '/rm-stock/fefo', params: { status: 'ALL' } },
      { key: 'rmAdjustments', url: '/rm-stock-adjustment' },
      { key: 'rmWastes', url: '/rm-waste' },
    ];

    const settled = await Promise.allSettled(
      endpoints.map((ep) => api.get(ep.url, ep.params ? { params: ep.params } : undefined))
    );

    const nextPayloads = { fetchedAt: new Date().toISOString() };
    const errs = [];
    settled.forEach((res, idx) => {
      const ep = endpoints[idx];
      if (res.status === 'fulfilled') {
        nextPayloads[ep.key] = res.value?.data;
      } else {
        errs.push(`${ep.url}: ${res.reason?.response?.data?.message || res.reason?.message || 'Failed'}`);
      }
    });

    return { nextPayloads, errs };
  }, []);

  const handleManualRefresh = useCallback(async () => {
    setRefreshing(true);
    const { nextPayloads, errs } = await fetchAuditPayloads();
    setRawPayloads(nextPayloads);
    setLoadErrors(errs);
    setLoading(false);
    setRefreshing(false);
  }, [fetchAuditPayloads]);

  useEffect(() => {
    let cancelled = false;
    fetchAuditPayloads().then(({ nextPayloads, errs }) => {
      if (cancelled) return;
      setRawPayloads(nextPayloads);
      setLoadErrors(errs);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchAuditPayloads]);

  const model = useMemo(() => {
    if (!rawPayloads) return null;
    return buildRawMaterialsAuditModel(rawPayloads);
  }, [rawPayloads]);

  // Unique dropdown option lists for tables
  const categories = useMemo(() => {
    if (!model) return [];
    return [...new Set(model.ledgerRows.map((r) => r.category).filter(Boolean))].sort();
  }, [model]);

  const poSuppliers = useMemo(() => {
    if (!model) return [];
    return [...new Set(model.poRows.map((p) => p.supplierName).filter(Boolean))].sort();
  }, [model]);

  const poPaymentStatuses = useMemo(() => {
    if (!model) return [];
    return [...new Set(model.poRows.map((p) => p.paymentStatus).filter(Boolean))].sort();
  }, [model]);

  // Column configurations
  const topPurchasedCols = useMemo(
    () => [
      { key: 'rank', header: '#', sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-500">{r.rank}</span> },
      { key: 'code', header: 'Code', render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'uom', header: 'UOM' },
      { key: 'inQty', header: 'Purchased (IN)', align: 'right', sortValue: (r) => r.inQty, render: (r) => <span className="font-semibold text-blue-700 dark:text-blue-300">{fmtQty(r.inQty, 4)}</span> },
      { key: 'masterStock', header: 'Current Stock', align: 'right', sortValue: (r) => r.masterStock, render: (r) => fmtQty(r.masterStock, 4) },
      { key: 'valInclTax', header: 'Value (Incl. Tax)', align: 'right', sortValue: (r) => r.valInclTax, render: (r) => fmtInr(r.valInclTax) },
    ],
    []
  );

  const topUsedCols = useMemo(
    () => [
      { key: 'rank', header: '#', sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-500">{r.rank}</span> },
      { key: 'code', header: 'Code', render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'uom', header: 'UOM' },
      { key: 'productionUsedQty', header: 'Production Used', align: 'right', sortValue: (r) => r.productionUsedQty, render: (r) => <span className="font-semibold text-orange-700 dark:text-orange-300">{fmtQty(r.productionUsedQty, 4)}</span> },
      { key: 'masterStock', header: 'Current Stock', align: 'right', sortValue: (r) => r.masterStock, render: (r) => fmtQty(r.masterStock, 4) },
      { key: 'valInclTax', header: 'Value (Incl. Tax)', align: 'right', sortValue: (r) => r.valInclTax, render: (r) => fmtInr(r.valInclTax) },
    ],
    []
  );

  const ledgerCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono text-xs font-semibold">{r.code}</span> },
      { key: 'name', header: 'Raw Material Name', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'category', header: 'Category', nowrap: true },
      { key: 'uom', header: 'UOM', nowrap: true },
      { key: 'altUomLabel', header: 'Alt UOM', nowrap: true },
      { key: 'inQty', header: 'IN Qty', align: 'right', sortValue: (r) => r.inQty, render: (r) => fmtQty(r.inQty, 4) },
      { key: 'outQty', header: 'OUT Qty', align: 'right', sortValue: (r) => r.outQty, render: (r) => fmtQty(r.outQty, 4) },
      {
        key: 'masterStock',
        header: 'Closing / Master Stock',
        align: 'right',
        sortValue: (r) => r.masterStock,
        render: (r) => (
          <span className={`font-bold ${r.masterStock > 0 ? 'text-slate-900 dark:text-white' : 'text-slate-400'}`}>
            {fmtQty(r.masterStock, 4)}
          </span>
        ),
      },
      {
        key: 'lotSum',
        header: 'Lot Sum (Lots)',
        align: 'right',
        sortValue: (r) => r.lotSum,
        render: (r) => `${fmtQty(r.lotSum, 4)} (${r.lotCount})`,
        csvValue: (r) => `${r.lotSum} (${r.lotCount})`,
      },
      {
        key: 'masterRate',
        header: 'Master Rate',
        align: 'right',
        sortValue: (r) => r.masterRate,
        render: (r) => (
          <span className={r.masterStock > 0 && r.masterRate <= 0 ? 'font-bold text-rose-600 dark:text-rose-400' : ''}>
            {fmtInr(r.masterRate)}
          </span>
        ),
      },
      { key: 'rateWithTax', header: 'Rate w/ Tax', align: 'right', sortValue: (r) => r.rateWithTax, render: (r) => fmtInr(r.rateWithTax) },
      { key: 'valExclTax', header: 'Value (Excl. Tax)', align: 'right', sortValue: (r) => r.valExclTax, render: (r) => fmtInr(r.valExclTax) },
      { key: 'valInclTax', header: 'Value (Incl. Tax)', align: 'right', sortValue: (r) => r.valInclTax, render: (r) => <span className="font-semibold">{fmtInr(r.valInclTax)}</span> },
      { key: 'txnCount', header: 'Txns', align: 'right', sortValue: (r) => r.txnCount },
      {
        key: 'deltaLabel',
        header: 'Delta',
        align: 'right',
        render: (r) => (
          <span className={r.deltaLabel !== '0' ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-slate-400'}>
            {r.deltaLabel}
          </span>
        ),
      },
    ],
    []
  );

  const atRiskCols = useMemo(
    () => [
      { key: 'batchNumber', header: 'Lot / Batch No', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.batchNumber}</span> },
      { key: 'rmCode', header: 'RM Code', nowrap: true, render: (r) => <span className="font-mono">{r.rmCode}</span> },
      { key: 'rmName', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.rmName}</span> },
      { key: 'netQty', header: 'Net Qty', align: 'right', sortValue: (r) => r.netQty, render: (r) => <span className="font-bold">{fmtQty(r.netQty, 4)}</span> },
      { key: 'uom', header: 'UOM', nowrap: true },
      { key: 'batchValue', header: 'Lot Value', align: 'right', sortValue: (r) => r.batchValue, render: (r) => <span className="font-semibold">{fmtInr(r.batchValue)}</span> },
      { key: 'expiryLabel', header: 'Expiry Date (Source)', nowrap: true },
      {
        key: 'daysRemaining',
        header: 'Days Left',
        align: 'right',
        sortValue: (r) => r.daysRemaining ?? 999999,
        render: (r) => (
          <span className={`font-semibold ${r.daysRemaining < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300'}`}>
            {r.daysRemaining ?? '—'}
          </span>
        ),
      },
      { key: 'healthStatus', header: 'Health', nowrap: true, render: (r) => <StatusBadge status={r.healthStatus} /> },
      { key: 'supplierName', header: 'Supplier' },
    ],
    []
  );

  const poActionCols = useMemo(
    () => [
      { key: 'referenceNo', header: 'PO Ref', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.referenceNo}</span> },
      { key: 'date', header: 'Date', nowrap: true },
      { key: 'supplierName', header: 'Supplier', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.supplierName}</span> },
      { key: 'description', header: 'Items' },
      { key: 'grandTotal', header: 'Grand Total', align: 'right', sortValue: (r) => r.grandTotal, render: (r) => fmtInr(r.grandTotal) },
      { key: 'paidAmount', header: 'Paid Amount', align: 'right', sortValue: (r) => r.paidAmount, render: (r) => fmtInr(r.paidAmount) },
      {
        key: 'balance',
        header: 'Balance Due',
        align: 'right',
        sortValue: (r) => r.balance,
        render: (r) => (
          <span className={`font-bold ${r.balance < -0.01 ? 'text-orange-700 dark:text-orange-300' : r.balance > 0.01 ? 'text-rose-700 dark:text-rose-300' : ''}`}>
            {fmtInr(r.balance)}
          </span>
        ),
      },
      {
        key: 'paymentStatus',
        header: 'Status',
        nowrap: true,
        render: (r) => (
          <StatusBadge status={r.paidAmount > r.grandTotal + 0.01 ? 'OVERPAID' : r.paymentStatus} />
        ),
      },
      { key: 'supplierInvoiceNo', header: 'Invoice No', nowrap: true },
    ],
    []
  );

  const zeroRateCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'category', header: 'Category' },
      { key: 'masterStock', header: 'Current Stock', align: 'right', sortValue: (r) => r.masterStock, render: (r) => <span className="font-semibold">{fmtQty(r.masterStock, 4)} {r.uom}</span> },
      { key: 'masterRate', header: 'Master Rate', align: 'right', sortValue: (r) => r.masterRate, render: (r) => <span className="font-bold text-rose-600 dark:text-rose-400">{fmtInr(r.masterRate)}</span> },
      { key: 'rateWithTax', header: 'FIFO Rate w/ Tax', align: 'right', sortValue: (r) => r.rateWithTax, render: (r) => fmtInr(r.rateWithTax) },
      { key: 'valInclTax', header: 'Lot Value (Incl. Tax)', align: 'right', sortValue: (r) => r.valInclTax, render: (r) => <span className="font-semibold">{fmtInr(r.valInclTax)}</span> },
    ],
    []
  );

  const poAllCols = useMemo(
    () => [
      { key: 'referenceNo', header: 'PO Ref', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.referenceNo}</span> },
      { key: 'date', header: 'Date', nowrap: true },
      { key: 'supplierName', header: 'Supplier', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.supplierName}</span> },
      { key: 'description', header: 'Material(s)' },
      { key: 'linesQty', header: 'Ordered Qty', align: 'right', sortValue: (r) => r.linesQty, render: (r) => fmtQty(r.linesQty, 4) },
      { key: 'subtotal', header: 'Subtotal', align: 'right', sortValue: (r) => r.subtotal, render: (r) => fmtInr(r.subtotal) },
      { key: 'tax', header: 'Tax', align: 'right', sortValue: (r) => r.tax, render: (r) => fmtInr(r.tax) },
      { key: 'grandTotal', header: 'Grand Total', align: 'right', sortValue: (r) => r.grandTotal, render: (r) => <span className="font-semibold">{fmtInr(r.grandTotal)}</span> },
      { key: 'paidAmount', header: 'Paid Amount', align: 'right', sortValue: (r) => r.paidAmount, render: (r) => fmtInr(r.paidAmount) },
      { key: 'paymentStatus', header: 'Payment', nowrap: true, render: (r) => <StatusBadge status={r.paidAmount > r.grandTotal + 0.01 ? 'OVERPAID' : r.paymentStatus} /> },
      { key: 'grnRefs', header: 'GRN(s)', nowrap: true },
      { key: 'supplierInvoiceNo', header: 'Supplier Inv', nowrap: true },
    ],
    []
  );

  const activeLotAllCols = useMemo(
    () => [
      { key: 'batchNumber', header: 'Batch No', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.batchNumber}</span> },
      { key: 'rmCode', header: 'RM Code', nowrap: true },
      { key: 'rmName', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.rmName}</span> },
      { key: 'receivedQty', header: 'Received', align: 'right', sortValue: (r) => r.receivedQty, render: (r) => fmtQty(r.receivedQty, 4) },
      { key: 'usedQty', header: 'Used', align: 'right', sortValue: (r) => r.usedQty, render: (r) => fmtQty(r.usedQty, 4) },
      { key: 'netQty', header: 'Remaining', align: 'right', sortValue: (r) => r.netQty, render: (r) => <span className="font-bold">{fmtQty(r.netQty, 4)} {r.uom}</span> },
      { key: 'batchValue', header: 'Value', align: 'right', sortValue: (r) => r.batchValue, render: (r) => fmtInr(r.batchValue) },
      { key: 'expiryLabel', header: 'Expiry (Source)', nowrap: true },
      { key: 'daysRemaining', header: 'Days Left', align: 'right', sortValue: (r) => r.daysRemaining ?? 999999, render: (r) => r.daysRemaining ?? '—' },
      { key: 'healthStatus', header: 'Health', nowrap: true, render: (r) => <StatusBadge status={r.healthStatus} /> },
      { key: 'poReferenceNo', header: 'PO Ref', nowrap: true },
      { key: 'supplierName', header: 'Supplier' },
    ],
    []
  );

  const depletedLotCols = useMemo(
    () => [
      { key: 'batchNumber', header: 'Batch No', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.batchNumber}</span> },
      { key: 'rmCode', header: 'RM Code', nowrap: true },
      { key: 'rmName', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.rmName}</span> },
      { key: 'receivedQty', header: 'Received', align: 'right', sortValue: (r) => r.receivedQty, render: (r) => fmtQty(r.receivedQty, 4) },
      { key: 'sampleQty', header: 'Sample', align: 'right', sortValue: (r) => r.sampleQty, render: (r) => fmtQty(r.sampleQty, 4) },
      { key: 'usedQty', header: 'Used', align: 'right', sortValue: (r) => r.usedQty, render: (r) => fmtQty(r.usedQty, 4) },
      { key: 'netQty', header: 'Remaining', align: 'right', sortValue: (r) => r.netQty, render: (r) => fmtQty(r.netQty, 4) },
      { key: 'expiryDate', header: 'Expiry', nowrap: true },
      { key: 'poReferenceNo', header: 'PO Ref', nowrap: true },
      { key: 'grnReferenceNo', header: 'GRN Ref', nowrap: true },
    ],
    []
  );

  const adjustmentCols = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true },
      { key: 'rmCode', header: 'RM Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.rmCode}</span> },
      { key: 'rmName', header: 'Raw Material', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.rmName}</span> },
      { key: 'type', header: 'Type', nowrap: true, render: (r) => <StatusBadge status={r.type} /> },
      { key: 'quantity', header: 'Quantity', align: 'right', sortValue: (r) => r.quantity, render: (r) => <span className="font-semibold">{fmtQty(r.quantity, 4)} {r.unit}</span> },
      { key: 'notes', header: 'Notes' },
      { key: 'createdBy', header: 'Created By', nowrap: true },
    ],
    []
  );

  const reconCols = useMemo(
    () => [
      { key: 'module', header: 'Module / Source', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.module}</span> },
      { key: 'coverage', header: 'Scope & Record Count' },
      { key: 'stockQty', header: 'Stock Qty', align: 'right' },
      { key: 'valuation', header: 'Valuation', align: 'right' },
      { key: 'notes', header: 'Audit Notes' },
    ],
    []
  );

  const expandAllPart2 = () => setOpenSections({ s1: true, s2: true, s3: true, s5: true, s6: true, s7: true });
  const collapseAllPart2 = () => setOpenSections({ s1: false, s2: false, s3: false, s5: false, s6: false, s7: false });

  if (loading && !model) {
    return (
      <div className={isDark ? 'dark' : ''}>
        <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[1320px] space-y-6">
            <div className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
              ))}
            </div>
            <div className="h-96 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
      </div>
    );
  }

  const c = model?.cards || {};
  const ins = model?.insights || {};

  return (
    <div ref={topRef} id="top" className={isDark ? 'dark' : ''}>
      <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100 print:bg-white print:text-black">
        <div className="mx-auto max-w-[1320px] space-y-6 px-3 py-5 sm:px-6 lg:px-8">
          {/* Header Hero */}
          <header className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-0.5 text-xs font-semibold text-blue-700 dark:border-blue-900/70 dark:bg-blue-950/60 dark:text-blue-300">
                  <Database className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{companyName} · Live Cross-Module Audit</span>
                </div>
                <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl lg:text-3xl dark:text-white">
                  ERP Raw Material Complete Data & Cross-Module Audit Report
                </h1>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  <span>
                    <strong className="text-slate-800 dark:text-slate-200">Period:</strong> {model?.periodLabel} ({model?.periodDateRange})
                  </span>
                  <span>·</span>
                  <span>
                    <strong className="text-slate-800 dark:text-slate-200">Synced:</strong>{' '}
                    <span className="font-mono">{fmtDateISO(model?.snapshotTimestamp)} {String(model?.snapshotTimestamp || '').slice(11, 19)}Z</span>
                  </span>
                </p>
              </div>

              {/* Action Toolbar */}
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={handleManualRefresh}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{refreshing ? 'Syncing...' : 'Refresh Live Data'}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle color theme"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {isDark ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-slate-600" />}
                  <span>{isDark ? 'Light' : 'Dark'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            {/* Section Quick Jump Navigation */}
            <nav aria-label="Audit report sections" className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3.5 dark:border-slate-800 print:hidden">
              {[
                { id: 'summary', label: 'Part 1: Summary' },
                { id: 'rankings', label: 'Top 10 Purchased & Used' },
                { id: 's4', label: `Full Ledger (${c.totalRmCount || 0})` },
                { id: 'attention', label: `Needs Attention (${model?.atRiskLots?.length || 0} lots)` },
                { id: 'charts', label: '10 Analytics Charts' },
                { id: 's1', label: 'Module Reconciliation' },
                { id: 's2', label: 'Dashboard Check' },
                { id: 's3', label: `Purchase Orders (${c.poCount || 0})` },
                { id: 's5', label: `Inventory Lots (${c.totalLotCount || 0})` },
                { id: 's6', label: `Adjustments & Waste (${c.adjCount || 0})` },
              ].map((nav) => (
                <button
                  key={nav.id}
                  type="button"
                  onClick={() => scrollToSection(nav.id)}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-blue-100 hover:text-blue-800 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-blue-950 dark:hover:text-blue-300"
                >
                  {nav.label}
                </button>
              ))}
            </nav>

            {loadErrors.length > 0 && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">Partial endpoint warning — some optional audit feeds returned errors:</p>
                  <ul className="mt-1 list-disc pl-4 space-y-0.5">
                    {loadErrors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </header>

          {/* PART 1 · STOCK SUMMARY */}
          <AuditSectionCard
            id="summary"
            title="Part 1 · Stock Summary"
            subtitle="Cross-module stock, production consumption, valuation, purchasing, and shelf-life snapshot. Click any card to jump to its detailed table."
            badge={`${c.totalRmCount || 0} materials`}
          >
            <div className="space-y-6">
              {/* Group 1 */}
              <div>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Stock: in, out, current and value
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <KpiJumpCard
                    title="Total stock IN"
                    value={fmtQty(c.totalIn, 2)}
                    subtitle={`${c.grnInLotsCount} GRN inward lots · ${c.grnCount} GRNs`}
                    tone="blue"
                    onClick={() => scrollToSection('s4')}
                  />
                  <KpiJumpCard
                    title="Total stock OUT"
                    value={fmtQty(c.totalOut, 2)}
                    subtitle={`Production ${fmtQty(c.usedInProductionQty, 2)} + adjustments ${fmtQty(Math.abs(c.totalAdjDelta || 0), 2)}`}
                    tone="orange"
                    onClick={() => scrollToSection('s4')}
                  />
                  <KpiJumpCard
                    title="Current stock"
                    value={fmtQty(c.totalCurrentStock, 2)}
                    subtitle={`${c.inStockCount} of ${c.totalRmCount} materials in stock`}
                    tone="emerald"
                    onClick={() => scrollToSection('s4')}
                  />
                  <KpiJumpCard
                    title="Stock value (incl. tax)"
                    value={fmtInr(c.totalValInclTax)}
                    subtitle={`Excl. tax ${fmtInr(c.totalValExclTax)} · GST ${fmtInr(c.totalTaxAmt)}`}
                    tone="blue"
                    onClick={() => scrollToSection('s4')}
                  />
                  <KpiJumpCard
                    title="Stock value (master rate)"
                    value={fmtInr(c.masterRateTotal)}
                    subtitle="Dashboard and expiry views"
                    tone="neutral"
                    onClick={() => scrollToSection('s2')}
                  />
                </div>
              </div>

              {/* Group 2 */}
              <div>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Production and movement
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <KpiJumpCard
                    title="Used in production"
                    value={fmtQty(c.usedInProductionQty, 2)}
                    subtitle={`${c.prodTxnCount} production consumption transactions`}
                    tone="orange"
                    onClick={() => scrollToSection('rankings')}
                  />
                  <KpiJumpCard
                    title="Stock adjustments"
                    value={c.totalAdjDelta <= 0 ? `−${fmtQty(Math.abs(c.totalAdjDelta || 0), 2)}` : `+${fmtQty(c.totalAdjDelta, 2)}`}
                    subtitle={`${c.adjCount} records · subtractions & additions`}
                    tone="neutral"
                    onClick={() => scrollToSection('s6')}
                  />
                  <KpiJumpCard
                    title="Stock IN, last 30 days"
                    value={fmtQty(c.stock30In, 2)}
                    subtitle="Dashboard 30-day window"
                    tone="blue"
                    onClick={() => scrollToSection('s2')}
                  />
                  <KpiJumpCard
                    title="Stock OUT, last 30 days"
                    value={fmtQty(c.stock30Out, 2)}
                    subtitle="Dashboard 30-day window"
                    tone="orange"
                    onClick={() => scrollToSection('s2')}
                  />
                  <KpiJumpCard
                    title="Raw materials"
                    value={String(c.totalRmCount ?? 0)}
                    subtitle={`${c.inStockCount} in stock · ${c.zeroStockCount} at zero`}
                    tone="neutral"
                    onClick={() => scrollToSection('s4')}
                  />
                </div>
              </div>

              {/* Group 3 */}
              <div>
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Purchasing and lots
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <KpiJumpCard
                    title="Purchase orders"
                    value={String(c.poCount ?? 0)}
                    subtitle={`${fmtInr(c.poTotalValue)} total value`}
                    tone="blue"
                    onClick={() => scrollToSection('s3')}
                  />
                  <KpiJumpCard
                    title="Paid (capped to PO total)"
                    value={fmtInr(c.poCappedPaid)}
                    subtitle={`Raw paid ${fmtInr(c.poRawPaid)}`}
                    tone="emerald"
                    onClick={() => scrollToSection('s3')}
                  />
                  <KpiJumpCard
                    title="Unpaid on POs"
                    value={fmtInr(c.poUnpaid)}
                    subtitle={`${c.poWithBalanceCount} POs with a balance`}
                    tone={c.poUnpaid > 0 ? 'orange' : 'emerald'}
                    onClick={() => scrollToSection('s3')}
                  />
                  <KpiJumpCard
                    title="Inventory lots"
                    value={String(c.totalLotCount ?? 0)}
                    subtitle={`${c.totalActiveLotsCount} active · ${c.totalDepletedLotsCount} depleted`}
                    tone="neutral"
                    onClick={() => scrollToSection('s5')}
                  />
                  <KpiJumpCard
                    title="Expired + expiring stock"
                    value={fmtInr(c.fefoLossAtRisk)}
                    subtitle={`${c.fefoExpiredCount} expired · ${c.fefoExpSoonCount} expiring soon`}
                    tone={c.fefoLossAtRisk > 0 ? 'rose' : 'emerald'}
                    onClick={() => scrollToSection('attention')}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                <strong className="text-slate-800 dark:text-slate-200">Note on mixed units &amp; derived figures:</strong>{' '}
                Quantity totals add different units (<code className="font-mono">kg</code>, <code className="font-mono">liter</code>, <code className="font-mono">ml</code>, <code className="font-mono">nos</code>) the same way the source report does.
                {' '}<em>Used in production</em> is derived as <code className="font-mono">Total OUT − |Stock adjustments|</code>;{' '}
                <em>Paid (capped)</em> clamps overpaid PO receipts (e.g., PO-000033) to each PO&apos;s grand total.
              </div>
            </div>
          </AuditSectionCard>

          {/* MOST PURCHASED & MOST USED IN PRODUCTION */}
          <AuditSectionCard
            id="rankings"
            title="Most Purchased & Most Used in Production"
            subtitle="Ranked by quantity in each material's primary stock UOM, so ml, nos, and kg rows are not directly comparable across units. Full breakdown in Section 4."
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Most purchased stock (top 10 by IN quantity)
                  </h3>
                </div>
                <ReportDataTable
                  rows={model?.topPurchased || []}
                  columns={topPurchasedCols}
                  forceSearch={false}
                  initialSortKey="rank"
                  initialSortDir="asc"
                  maxHeightClass="max-h-[420px]"
                  csvFileName="top-10-most-purchased-rm.csv"
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Most used in production (top 10 by quantity)
                  </h3>
                </div>
                <ReportDataTable
                  rows={model?.topUsedInProduction || []}
                  columns={topUsedCols}
                  forceSearch={false}
                  initialSortKey="rank"
                  initialSortDir="asc"
                  maxHeightClass="max-h-[420px]"
                  csvFileName="top-10-most-used-production-rm.csv"
                />
              </div>
            </div>
          </AuditSectionCard>

          {/* SECTION 4 · COMPLETE LEDGER */}
          <AuditSectionCard
            id="s4"
            title="Section 4 · Complete Raw Material Stock & All-Time IN-OUT Ledger"
            subtitle="Live synchronization across /rm/stock, /rm/stock/in-out?period=all, and InventoryBatch netQty sums across all raw material masters."
            badge={`${c.totalRmCount || 0} rows`}
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="mb-4 flex flex-wrap gap-2 text-xs">
              {[
                `Period: ${model?.periodLabel}`,
                `Total IN: ${fmtQty(c.totalIn, 2)}`,
                `Total OUT: ${fmtQty(c.totalOut, 2)}`,
                `Closing Stock: ${fmtQty(c.totalCurrentStock, 2)}`,
                `Valuation (Excl. Tax): ${fmtInr(c.totalValExclTax)}`,
                `GST Tax: ${fmtInr(c.totalTaxAmt)}`,
                `Valuation (Incl. Tax): ${fmtInr(c.totalValInclTax)}`,
                `Transactions: ${c.totalTxnsCount} (${c.txnGrnCount} GRN · ${c.txnProdCount} Prod · ${c.txnAdjCount} Adj)`,
              ].map((pill) => (
                <span
                  key={pill}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium tabular-nums text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300"
                >
                  {pill}
                </span>
              ))}
            </div>

            <ReportDataTable
              rows={model?.ledgerRows || []}
              columns={ledgerCols}
              searchFields={(r) => [r.code, r.name, r.category, r.uom, r.altUomLabel]}
              searchPlaceholder="Search RM code, name, category..."
              forceSearch
              stickyFirstCol
              filters={[
                { key: 'category', label: 'Categories', options: categories, getValue: (r) => r.category },
              ]}
              hideZeroPredicate={(r) => r.masterStock <= 0}
              hideZeroLabel="Hide zero stock"
              dimRowPredicate={(r) => r.masterStock <= 0}
              initialSortKey="code"
              initialSortDir="asc"
              maxHeightClass="max-h-[580px]"
              csvFileName="complete-rm-stock-inout-ledger.csv"
            />
          </AuditSectionCard>

          {/* NEEDS ATTENTION & ANALYTICS */}
          <AuditSectionCard
            id="attention"
            title="Needs Attention & Cross-Module Audit Findings"
            subtitle="Automated variance checks, shelf-life exposure, payment anomalies, and zero-master-rate materials requiring review."
            badge={`${model?.atRiskLots?.length || 0} expiry risks`}
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="space-y-6">
              {/* Computed Insights + Cross-Module Findings */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <BarChart3 className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                    <span>Needs Attention &amp; Analytics Summary</span>
                  </h3>
                  <ul className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                    <li>
                      • The top 5 raw materials hold <strong className="tabular-nums">{ins.top5SharePct}%</strong> of stock value and the top 10 hold{' '}
                      <strong className="tabular-nums">{ins.top10SharePct}%</strong>; largest is{' '}
                      <strong>{ins.largestRmName}</strong> at <strong className="tabular-nums">{fmtInr(ins.largestRmValue)}</strong>.
                    </li>
                    <li>
                      • <strong className="tabular-nums">{ins.zeroStockCount} of {ins.totalRmCount}</strong> raw materials ({ins.zeroPct}%) have zero stock.
                    </li>
                    <li>
                      • Expired lots carry <strong className="tabular-nums text-rose-700 dark:text-rose-300">{fmtInr(ins.fefoExpiredValue)}</strong> across{' '}
                      <strong>{ins.fefoExpiredCount}</strong> lots;{' '}
                      <strong>{ins.fefoExpSoonCount}</strong> more lot(s) expire within 30 days (<strong className="tabular-nums">{fmtInr(ins.fefoExpSoonValue)}</strong>).
                    </li>
                    <li>
                      • The top 3 suppliers account for <strong className="tabular-nums">{ins.top3SupplierSharePct}%</strong> of PO value:{' '}
                      <span className="font-medium">{ins.top3SuppliersText || '—'}</span>.
                    </li>
                    <li>
                      • Paid is <strong className="tabular-nums">{ins.paidPctCapped}%</strong> of PO value after capping overpaid POs
                      {ins.overpaidRefsText ? ` (${ins.overpaidRefsText} overpaid)` : ''}.
                    </li>
                  </ul>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <h3 className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    <ShieldAlert className="h-4 w-4 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                    <span>Key Cross-Module Findings</span>
                  </h3>
                  <div className="space-y-2.5 text-xs">
                    {(model?.crossModuleFindings || []).map((f, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-200/80 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {idx + 1}. {f.title}
                        </p>
                        <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">{f.body}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Expired & Expiring Soon Lots */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Expired and Expiring-Soon Lots ({model?.atRiskLots?.length || 0})
                </h3>
                <ReportDataTable
                  rows={model?.atRiskLots || []}
                  columns={atRiskCols}
                  searchFields={(r) => [r.batchNumber, r.rmCode, r.rmName, r.supplierName, r.expiryLabel]}
                  searchPlaceholder="Search at-risk lots, code, supplier..."
                  filters={[
                    { key: 'healthStatus', label: 'Health Status', options: ['EXPIRED', 'EXPIRING_SOON'], getValue: (r) => r.healthStatus },
                  ]}
                  initialSortKey="batchValue"
                  initialSortDir="desc"
                  maxHeightClass="max-h-[420px]"
                  csvFileName="expired-and-expiring-rm-lots.csv"
                />
              </div>

              {/* POs Needing Payment Action + Zero Master Rate + Manual Adjustments */}
              <div className="space-y-6">
                <div className="space-y-2.5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Purchase Orders Needing Payment Action ({model?.unpaidOrIssuePOs?.length || 0})
                  </h3>
                  <ReportDataTable
                    rows={model?.unpaidOrIssuePOs || []}
                    columns={poActionCols}
                    searchFields={(r) => [r.referenceNo, r.supplierName, r.description, r.supplierInvoiceNo]}
                    searchPlaceholder="Search PO ref, supplier, item..."
                    initialSortKey="balance"
                    initialSortDir="desc"
                    maxHeightClass="max-h-[380px]"
                    csvFileName="pos-needing-payment-action.csv"
                  />
                </div>

                <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Active-Stock Raw Materials with Master Rate = ₹0 ({model?.zeroMasterRateInStock?.length || 0})
                    </h3>
                    <ReportDataTable
                      rows={model?.zeroMasterRateInStock || []}
                      columns={zeroRateCols}
                      searchFields={(r) => [r.code, r.name, r.category]}
                      hideZeroPredicate={(r) => r.masterStock <= 0}
                      maxHeightClass="max-h-[320px]"
                      csvFileName="zero-master-rate-active-rm.csv"
                      emptyMessage="All in-stock raw materials have a positive master ratePerUnit."
                    />
                  </div>

                  <div className="space-y-2.5">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Manual Stock Adjustments Summary ({model?.adjustmentRows?.length || 0})
                    </h3>
                    <ReportDataTable
                      rows={model?.adjustmentRows || []}
                      columns={adjustmentCols}
                      searchFields={(r) => [r.rmCode, r.rmName, r.notes, r.createdBy]}
                      maxHeightClass="max-h-[320px]"
                      csvFileName="rm-stock-adjustments-summary.csv"
                    />
                  </div>
                </div>
              </div>
            </div>
          </AuditSectionCard>

          {/* 10 ANALYTICS CHARTS */}
          <AuditSectionCard
            id="charts"
            title="Visual Analytics & Cross-Module Charts"
            subtitle="Interactive 10-chart visual audit using consistent palette (#257de0 Blue & #f47230 Orange) with accessible underlying data tables."
            badge="10 charts"
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <ChartWithTableCard
                title="1. Stock Valuation by Audit Source (INR)"
                subtitle="Compares Prisma/Dashboard/FEFO master-rate valuation vs GST-inclusive & GST-exclusive lot valuation."
                data={model?.charts?.valuationBySource || []}
                layout="vertical"
                series={[{ key: 'value', label: 'Valuation (₹)', color: REPORT_CHART_COLORS.blue }]}
                valueFormatter={formatInrAxis}
                yLabel="INR"
                tableColumns={[
                  { key: 'name', header: 'Source' },
                  { key: 'value', header: 'Valuation', align: 'right', render: (r) => fmtInr(r.value) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="2. Top 15 Raw Materials by Stock Value (Incl. Tax)"
                subtitle="Highest current inventory holdings at GST-inclusive lot value."
                data={model?.charts?.top15MaterialsByValue || []}
                layout="horizontal"
                series={[{ key: 'value', label: 'Value Incl. Tax', color: REPORT_CHART_COLORS.blue }]}
                valueFormatter={formatInrAxis}
                xLabel="Value (INR)"
                tableColumns={[
                  { key: 'name', header: 'Raw Material' },
                  { key: 'value', header: 'Value (Incl. Tax)', align: 'right', render: (r) => fmtInr(r.value) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="3. Stock Value by Category (Incl. Tax)"
                subtitle="Total GST-inclusive valuation concentrated by raw material category."
                data={model?.charts?.valueByCategory || []}
                layout="horizontal"
                series={[{ key: 'value', label: 'Category Value', color: REPORT_CHART_COLORS.blue }]}
                valueFormatter={formatInrAxis}
                xLabel="Value (INR)"
                tableColumns={[
                  { key: 'name', header: 'Category' },
                  { key: 'value', header: 'Value (Incl. Tax)', align: 'right', render: (r) => fmtInr(r.value) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="4. Materials In Stock vs Zero Stock by Category"
                subtitle="Count of active-stock vs zero-stock items per category."
                data={model?.charts?.inStockVsZeroByCategory || []}
                layout="horizontal"
                series={[
                  { key: 'inStock', label: 'In Stock', stackId: 'cat', color: REPORT_CHART_COLORS.blue },
                  { key: 'atZero', label: 'At Zero', stackId: 'cat', color: REPORT_CHART_COLORS.orange },
                ]}
                valueFormatter={(v) => String(v)}
                xLabel="Material Count"
                tableColumns={[
                  { key: 'name', header: 'Category' },
                  { key: 'inStock', header: 'In Stock', align: 'right' },
                  { key: 'atZero', header: 'Zero Stock', align: 'right' },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="5. Active Lot Value by Expiry Health"
                subtitle="Shelf-life risk distribution across all active InventoryBatch lots."
                data={model?.charts?.lotValueByExpiryHealth || []}
                layout="vertical"
                series={[
                  {
                    key: 'value',
                    label: 'Lot Value (₹)',
                    colorByItem: (entry) => {
                      if (entry.name === 'Expired') return REPORT_CHART_COLORS.rose;
                      if (entry.name === 'Expiring soon') return REPORT_CHART_COLORS.orange;
                      if (entry.name === 'Safe') return REPORT_CHART_COLORS.blue;
                      return REPORT_CHART_COLORS.slate;
                    },
                  },
                ]}
                valueFormatter={formatInrAxis}
                yLabel="Lot Value (INR)"
                tableColumns={[
                  { key: 'name', header: 'Health Group' },
                  { key: 'value', header: 'Value', align: 'right', render: (r) => fmtInr(r.value) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="6. Active Lots by Days to Expiry"
                subtitle="Lot count across shelf-life horizon buckets (FEFO view)."
                data={model?.charts?.lotsByDaysToExpiry || []}
                layout="vertical"
                series={[{ key: 'count', label: 'Lot Count', color: REPORT_CHART_COLORS.blue }]}
                valueFormatter={(v) => `${v} lots`}
                yLabel="Lots"
                tableColumns={[
                  { key: 'name', header: 'Bucket' },
                  { key: 'count', header: 'Lots', align: 'right' },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="7. Purchase Order Value by Supplier — Top 10"
                subtitle="Stacked Paid (capped per PO) vs Unpaid balance for top 10 vendors."
                data={model?.charts?.poValueBySupplierTop10 || []}
                layout="horizontal"
                series={[
                  { key: 'paidCapped', label: 'Paid (Capped)', stackId: 'po', color: REPORT_CHART_COLORS.blue },
                  { key: 'unpaid', label: 'Unpaid', stackId: 'po', color: REPORT_CHART_COLORS.orange },
                ]}
                valueFormatter={formatInrAxis}
                xLabel="PO Value (INR)"
                tableColumns={[
                  { key: 'name', header: 'Supplier' },
                  { key: 'paidCapped', header: 'Paid (Capped)', align: 'right', render: (r) => fmtInr(r.paidCapped) },
                  { key: 'unpaid', header: 'Unpaid', align: 'right', render: (r) => fmtInr(r.unpaid) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="8. Monthly Purchase Order Spend"
                subtitle="Month-by-month procurement spend broken down into Paid vs Unpaid."
                data={model?.charts?.poValueByMonth || []}
                layout="vertical"
                series={[
                  { key: 'paidCapped', label: 'Paid (Capped)', stackId: 'mo', color: REPORT_CHART_COLORS.blue },
                  { key: 'unpaid', label: 'Unpaid', stackId: 'mo', color: REPORT_CHART_COLORS.orange },
                ]}
                valueFormatter={formatInrAxis}
                yLabel="INR"
                tableColumns={[
                  { key: 'name', header: 'Month' },
                  { key: 'paidCapped', header: 'Paid (Capped)', align: 'right', render: (r) => fmtInr(r.paidCapped) },
                  { key: 'unpaid', header: 'Unpaid', align: 'right', render: (r) => fmtInr(r.unpaid) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="9. Purchase Orders by Payment Status"
                subtitle="Count of purchase orders grouped by current payment status."
                data={model?.charts?.posByPaymentStatus || []}
                layout="vertical"
                series={[{ key: 'count', label: 'PO Count', color: REPORT_CHART_COLORS.orange }]}
                valueFormatter={(v) => `${v} POs`}
                yLabel="PO Count"
                tableColumns={[
                  { key: 'name', header: 'Payment Status' },
                  { key: 'count', header: 'POs', align: 'right' },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="10. Most Active Raw Materials (Transaction Count)"
                subtitle="Materials with highest combined GRN inward, production issue, and adjustment events."
                data={model?.charts?.mostActiveMaterials || []}
                layout="horizontal"
                series={[{ key: 'transactions', label: 'Transactions', color: REPORT_CHART_COLORS.orange }]}
                valueFormatter={(v) => `${v} txns`}
                xLabel="Transactions"
                tableColumns={[
                  { key: 'name', header: 'Raw Material' },
                  { key: 'transactions', header: 'Transactions', align: 'right' },
                ]}
                isDark={isDark}
              />
            </div>
          </AuditSectionCard>

          {/* PART 2 · DETAILED MODULE LEDGERS */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl dark:text-white">
                Part 2 · Cross-Module Detailed Audit Ledgers
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                Inspect every underlying ERP module dataset. Expand all or collapse sections as needed.
              </p>
            </div>
            <div className="flex items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={expandAllPart2}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAllPart2}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Collapse All
              </button>
            </div>
          </div>

          {/* Section 1: Cross-Module Data Reconciliation Matrix */}
          <AuditSectionCard
            id="s1"
            title="Section 1 · Cross-Module Data Reconciliation Matrix"
            subtitle="Side-by-side comparison across Prisma, Dashboard, Purchase Orders, /rm/stock, /rm/stock/in-out, FEFO Expiry, Stock Adjustments, and Waste."
            badge={`${model?.reconciliationRows?.length || 0} modules`}
            collapsible
            isOpen={openSections.s1}
            onToggle={() => setOpenSections((p) => ({ ...p, s1: !p.s1 }))}
            onBackToTop={() => scrollToSection('top')}
          >
            <ReportDataTable
              rows={model?.reconciliationRows || []}
              columns={reconCols}
              csvFileName="cross-module-reconciliation-matrix.csv"
            />
          </AuditSectionCard>

          {/* Section 2: Dashboard Cross-Check */}
          <AuditSectionCard
            id="s2"
            title="Section 2 · Executive & Inventory Dashboard Cross-Check"
            subtitle="Direct comparison of /dashboard/executive, /dashboard/inventory, and /dashboard/kpis counters."
            badge={`RM: ${fmtInr(c.masterRateTotal)}`}
            collapsible
            isOpen={openSections.s2}
            onToggle={() => setOpenSections((p) => ({ ...p, s2: !p.s2 }))}
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'Executive RM Inventory (Master Rate)', value: fmtInr(c.masterRateTotal), note: `${c.inStockCount} OK / ${c.zeroStockCount} Critical` },
                { label: 'Finished Product Stock Value', value: fmtInr(c.fpTotalValue), note: `Combined Inv: ${fmtInr(c.combinedInvValue)}` },
                { label: '30-Day Movement (IN / OUT)', value: `${fmtQty(c.stock30In, 2)} / ${fmtQty(c.stock30Out, 2)}`, note: `Active batches: ${c.execActiveBatches} · Completed: ${c.execCompletedBatches}` },
                { label: 'GRN Gate Receiving & Exempt', value: `${c.grnCount} GRNs · ${fmtQty(c.grnReceivedQty, 2)}`, note: `${c.grnExemptCount} lab-exempt · Exp<=30d (Batch col): ${c.invDashExp30Count}` },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {item.label}
                  </div>
                  <div className="mt-1 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {item.value}
                  </div>
                  <div className="mt-1 text-xs text-slate-600 dark:text-slate-400">{item.note}</div>
                </div>
              ))}
            </div>
          </AuditSectionCard>

          {/* Section 3: Purchase Orders Full Ledger */}
          <AuditSectionCard
            id="s3"
            title="Section 3 · Complete Purchase Orders Ledger"
            subtitle={`All ${c.poCount || 0} purchase orders — Total ${fmtInr(c.poTotalValue)}, Raw Paid ${fmtInr(c.poRawPaid)}, Capped Paid ${fmtInr(c.poCappedPaid)}, Unpaid ${fmtInr(c.poUnpaid)}.`}
            badge={`${c.poCount || 0} POs`}
            collapsible
            isOpen={openSections.s3}
            onToggle={() => setOpenSections((p) => ({ ...p, s3: !p.s3 }))}
            onBackToTop={() => scrollToSection('top')}
          >
            <ReportDataTable
              rows={model?.poRows || []}
              columns={poAllCols}
              searchFields={(r) => [r.referenceNo, r.supplierName, r.description, r.supplierInvoiceNo, r.grnRefs]}
              searchPlaceholder="Search PO ref, supplier, item, GRN, invoice..."
              forceSearch
              stickyFirstCol
              filters={[
                { key: 'paymentStatus', label: 'Payment', options: poPaymentStatuses, getValue: (r) => r.paymentStatus },
                { key: 'supplierName', label: 'Suppliers', options: poSuppliers, getValue: (r) => r.supplierName },
              ]}
              initialSortKey="referenceNo"
              initialSortDir="desc"
              maxHeightClass="max-h-[540px]"
              csvFileName="all-purchase-orders-audit.csv"
            />
          </AuditSectionCard>

          {/* Section 5: Active + Depleted Inventory Lots */}
          <AuditSectionCard
            id="s5"
            title="Section 5 · Inventory Lot & Batch Ledger (Active + Depleted)"
            subtitle={`${c.totalActiveLotsCount} active FEFO lots (Value ${fmtInr(c.fefoSafeValue + c.fefoLossAtRisk)}) + ${c.totalDepletedLotsCount} depleted zero-stock lots = ${c.totalLotCount} total lots.`}
            badge={`${c.totalLotCount || 0} lots`}
            collapsible
            isOpen={openSections.s5}
            onToggle={() => setOpenSections((p) => ({ ...p, s5: !p.s5 }))}
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="space-y-6">
              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Active Inventory Lots ({model?.activeLotRows?.length || 0})
                </h3>
                <ReportDataTable
                  rows={model?.activeLotRows || []}
                  columns={activeLotAllCols}
                  searchFields={(r) => [r.batchNumber, r.rmCode, r.rmName, r.poReferenceNo, r.supplierName, r.expiryLabel]}
                  searchPlaceholder="Search batch no, RM code, supplier, PO..."
                  forceSearch
                  stickyFirstCol
                  filters={[
                    { key: 'healthStatus', label: 'Health Status', options: ['EXPIRED', 'EXPIRING_SOON', 'SAFE', 'NO_EXPIRY'], getValue: (r) => r.healthStatus },
                  ]}
                  initialSortKey="batchValue"
                  initialSortDir="desc"
                  maxHeightClass="max-h-[500px]"
                  csvFileName="active-inventory-lots-audit.csv"
                />
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Depleted Inventory Lots (netQty = 0) ({model?.depletedLotRows?.length || 0})
                </h3>
                <ReportDataTable
                  rows={model?.depletedLotRows || []}
                  columns={depletedLotCols}
                  searchFields={(r) => [r.batchNumber, r.rmCode, r.rmName, r.poReferenceNo, r.grnReferenceNo]}
                  maxHeightClass="max-h-[340px]"
                  csvFileName="depleted-inventory-lots-audit.csv"
                />
              </div>
            </div>
          </AuditSectionCard>

          {/* Section 6 & 7: Adjustments, Waste & Returns */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <AuditSectionCard
              id="s6"
              title="Section 6 · Manual Stock Adjustments"
              subtitle="Live records from /rm/stock-adjustment/list."
              badge={`${model?.adjustmentRows?.length || 0} records`}
              collapsible
              isOpen={openSections.s6}
              onToggle={() => setOpenSections((p) => ({ ...p, s6: !p.s6 }))}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportDataTable
                rows={model?.adjustmentRows || []}
                columns={adjustmentCols}
                searchFields={(r) => [r.rmCode, r.rmName, r.notes]}
                csvFileName="manual-stock-adjustments.csv"
              />
            </AuditSectionCard>

            <AuditSectionCard
              id="s7"
              title="Section 7 · Raw Material Waste & Purchase Returns"
              subtitle="Live records from /waste/raw-material and purchase return ledger."
              badge={`${model?.wasteRows?.length || 0} waste · ${c.returnsCount || 0} returns`}
              collapsible
              isOpen={openSections.s7}
              onToggle={() => setOpenSections((p) => ({ ...p, s7: !p.s7 }))}
              onBackToTop={() => scrollToSection('top')}
            >
              {model?.wasteRows?.length ? (
                <ReportDataTable
                  rows={model.wasteRows}
                  columns={[
                    { key: 'referenceNo', header: 'Ref No' },
                    { key: 'date', header: 'Date' },
                    { key: 'itemCount', header: 'Items', align: 'right' },
                    { key: 'totalLoss', header: 'Loss Value', align: 'right', render: (r) => fmtInr(r.totalLoss) },
                    { key: 'reason', header: 'Reason' },
                  ]}
                  csvFileName="rm-waste-audit.csv"
                />
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs sm:text-sm text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Zero waste entries &amp; zero purchase returns recorded.</p>
                    <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300">
                      Both <code className="font-mono">/rm-waste</code> and <code className="font-mono">PurchaseReturn</code> tables are completely clean (₹0.00 loss).
                    </p>
                  </div>
                </div>
              )}
            </AuditSectionCard>
          </div>
        </div>
      </div>
    </div>
  );
}
