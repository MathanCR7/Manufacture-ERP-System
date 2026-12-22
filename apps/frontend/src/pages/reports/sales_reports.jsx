import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowUpRight,
  BarChart2,
  BarChart3,
  Calendar,
  Check,
  Clock,
  DollarSign,
  FileSpreadsheet,
  FileText,
  Gift,
  IndianRupee,
  Layers,
  Package,
  PieChart as PieIcon,
  Receipt,
  RotateCcw,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import {
  formatCompactInrAxis,
  formatSalesDocClassification,
  fmtDateISO,
  fmtInr,
  fmtQty,
  fmtSignedInr,
  normalizeSalesReportsPayload,
  REPORT_CHART_COLORS,
} from '@/utils/salesReportsUtils';
import {
  AuditSectionCard,
  ChartWithTableCard,
  ReportChartTableToggleBar,
  ReportDataTable,
  TaxBreakdownKpiCard,
} from '@/components/reports/RawMaterialsReportParts';
import SearchableSelect from '@/components/ui/SearchableSelect';

const NAV_SECTIONS = [
  {
    id: 'summary',
    label: 'Summary',
    dotCls: 'bg-blue-500',
    activeCls: 'bg-gradient-to-r from-blue-600 to-sky-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'doctypes',
    label: 'Doc Stages & Cost',
    dotCls: 'bg-emerald-500',
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'samples',
    label: 'Sample Orders',
    dotCls: 'bg-teal-500',
    activeCls: 'bg-gradient-to-r from-teal-600 to-cyan-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-teal-300 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300',
  },
  {
    id: 'ledger',
    label: 'Sales Ledger',
    dotCls: 'bg-indigo-500',
    activeCls: 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'items',
    label: 'Items & Customers',
    dotCls: 'bg-violet-500',
    activeCls: 'bg-gradient-to-r from-violet-600 to-purple-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'returns',
    label: 'Returns & Deleted',
    dotCls: 'bg-rose-500',
    activeCls: 'bg-gradient-to-r from-rose-600 to-pink-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
  },
  {
    id: 'charts',
    label: 'Analytics (9)',
    dotCls: 'bg-orange-500',
    activeCls: 'bg-gradient-to-r from-orange-500 to-amber-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
  },
];

const DOC_BADGE_MAP = {
  INVOICE: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  POS: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800',
  WAITING_SALES_ORDER: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  INVOICED_SO: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  WAITING_QUOTATION: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  CONVERTED_QT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  SAMPLE_ORDER: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  DELETED: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/80 dark:text-rose-200 dark:border-rose-700',
};

const PAY_BADGE_MAP = {
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  PARTIAL: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  PENDING: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  FREE_SAMPLE: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
};

const PERIOD_PRESETS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'this_year', label: 'This Year' },
];

function useGlobalDarkMode() {
  const [isDark, setIsDark] = useState(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const root = document.documentElement;
    const sync = () => setIsDark(root.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  return isDark;
}

function ReportSubTabBar({ tabs, activeKey, onChange }) {
  return (
    <div className="mb-2.5 flex max-w-full items-center gap-1.5 overflow-x-auto border-b border-slate-100 pb-2 sm:flex-wrap dark:border-slate-800">
      {tabs.map((tab) => {
        const active = activeKey === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => onChange(tab.key)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
              active
                ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined ? (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export default function SalesReportsPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';
  const topRef = useRef(null);
  const isDark = useGlobalDarkMode();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [datePreset, setDatePreset] = useState('all');
  const [rawPayload, setRawPayload] = useState(null);
  const [activeNav, setActiveNav] = useState('summary');
  const [visitedNavs, setVisitedNavs] = useState(() => new Set(['summary']));
  const [sampleTab, setSampleTab] = useState('docs'); // 'docs' | 'lines'
  const [ledgerTab, setLedgerTab] = useState('all'); // 'all' | 'invoices' | 'so' | 'qt' | 'samples'
  const [itemsTab, setItemsTab] = useState('line_items'); // 'line_items' | 'products' | 'customers'
  const [returnsTab, setReturnsTab] = useState('deleted'); // 'deleted' | 'returns'
  const [globalChartSwitch, setGlobalChartSwitch] = useState({ type: 'bar', seq: 0 });
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const pendingScrollRef = useRef(null);

  const openOrderDetail = useCallback(
    (row) => {
      const id = row?.orderId || row?.id;
      if (id && !row?.isDeleted) {
        navigate(`/sales/list?id=${encodeURIComponent(id)}`);
      } else if (row?.docNo) {
        navigate(`/sales/list?search=${encodeURIComponent(row.docNo)}`);
      }
    },
    [navigate]
  );

  const openStageList = useCallback(
    (row) => {
      const t = row?.redirectType;
      if (!t || t === 'ALL') {
        navigate('/sales/list');
        return;
      }
      navigate(`/sales/list?type=${encodeURIComponent(t)}`);
    },
    [navigate]
  );

  const markVisitedAndActivate = useCallback((id) => {
    setActiveNav(id);
    setVisitedNavs((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const scrollToSection = useCallback(
    (id) => {
      if (id !== 'top') markVisitedAndActivate(id);
      if (
        (id === 'doctypes' || id === 'samples' || id === 'ledger' || id === 'items' || id === 'returns') &&
        !showTables
      ) {
        pendingScrollRef.current = id;
        setShowTables(true);
        return;
      }
      if (id === 'charts' && !showCharts) {
        pendingScrollRef.current = id;
        setShowCharts(true);
        return;
      }
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      const behavior = reduced ? 'auto' : 'smooth';
      window.requestAnimationFrame(() => {
        if (id === 'top') {
          topRef.current?.scrollIntoView({ behavior, block: 'start' });
          return;
        }
        document.getElementById(id)?.scrollIntoView({ behavior, block: 'start' });
      });
    },
    [markVisitedAndActivate, showCharts, showTables]
  );

  useEffect(() => {
    if (!pendingScrollRef.current) return;
    const target = pendingScrollRef.current;
    const el = document.getElementById(target);
    if (el) {
      pendingScrollRef.current = null;
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    }
  }, [showCharts, showTables]);

  useEffect(() => {
    if (loading || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          markVisitedAndActivate(visible[0].target.id);
        }
      },
      { threshold: [0.15, 0.45], rootMargin: '-10% 0px -55% 0px' }
    );
    for (const s of NAV_SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [loading, markVisitedAndActivate, showCharts, showTables]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const loadReport = async () => {
      try {
        const res = await api.get('/reports/sales_reports', { params: { datePreset } });
        if (!cancelled) {
          setRawPayload(res.data || {});
          setLoadError('');
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.response?.data?.message || err?.message || 'Failed to load sales report');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadReport();
    return () => {
      cancelled = true;
    };
  }, [datePreset]);

  const model = useMemo(() => (rawPayload ? normalizeSalesReportsPayload(rawPayload) : null), [rawPayload]);
  const s = model?.summary || {};

  const docGroups = useMemo(() => {
    const docs = model?.documents || [];
    return {
      all: docs,
      invoices: docs.filter((d) => !d.isDeleted && !d.isCancelled && (d.classification === 'INVOICE' || d.classification === 'POS')),
      so: docs.filter((d) => !d.isDeleted && !d.isCancelled && (d.classification === 'WAITING_SALES_ORDER' || d.classification === 'INVOICED_SO')),
      qt: docs.filter((d) => !d.isDeleted && !d.isCancelled && (d.classification === 'WAITING_QUOTATION' || d.classification === 'CONVERTED_QT')),
      samples: docs.filter((d) => !d.isDeleted && !d.isCancelled && d.isSample),
    };
  }, [model]);

  const activeLedgerRows = docGroups[ledgerTab] || docGroups.all;

  const docStageOpts = useMemo(
    () => [...new Set(activeLedgerRows.map((r) => formatSalesDocClassification(r.classification)).filter(Boolean))],
    [activeLedgerRows]
  );

  // Columns Definitions
  const stageMatrixCols = useMemo(
    () => [
      {
        key: 'stageLabel',
        header: 'Document Stage',
        render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.stageLabel}</span>,
      },
      { key: 'count', header: 'Docs', align: 'right', sortValue: (r) => r.count },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => r.qty, render: (r) => fmtQty(r.qty, 2) },
      { key: 'exclGst', header: 'Sales Excl GST', align: 'right', sortValue: (r) => r.exclGst, render: (r) => fmtInr(r.exclGst) },
      { key: 'gstAmt', header: 'Sales GST', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'Sales With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      { key: 'costExclTax', header: 'Cost Excl Tax', align: 'right', sortValue: (r) => r.costExclTax, render: (r) => fmtInr(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => r.costTaxAmt, render: (r) => <span className="text-cyan-700 dark:text-cyan-300">{fmtInr(r.costTaxAmt)}</span> },
      { key: 'costWithTax', header: 'Cost With Tax', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => <span className="font-bold text-indigo-700 dark:text-indigo-300">{fmtInr(r.costWithTax)}</span> },
      { key: 'profitAmount', header: 'Profit', align: 'right', sortValue: (r) => r.profitAmount, render: (r) => <span className={r.profitAmount < 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInr(r.profitAmount)}</span> },
      { key: 'marginPct', header: 'Margin %', align: 'right', sortValue: (r) => r.marginPct, render: (r) => `${r.marginPct}%` },
      { key: 'dueAmount', header: 'Due Balance', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.dueAmount)}</span> },
    ],
    []
  );

  const sampleDocCols = useMemo(
    () => [
      { key: 'docNo', header: 'Sample No', nowrap: true, render: (r) => <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'customerName', header: 'Recipient / Customer', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.customerName}</span> },
      { key: 'totalQty', header: 'Sample Qty', align: 'right', sortValue: (r) => r.totalQty, render: (r) => <span className="font-bold text-teal-700 dark:text-teal-300">{fmtQty(r.totalQty, 2)}</span> },
      { key: 'exclGst', header: 'Sales Billed', align: 'right', render: () => <span className="rounded-full bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">Free ₹0.00</span> },
      { key: 'costExclTax', header: 'Cost Without Tax', align: 'right', sortValue: (r) => r.costExclTax, render: (r) => fmtInr(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost GST Tax', align: 'right', sortValue: (r) => r.costTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.costTaxAmt)}</span> },
      { key: 'costWithTax', header: 'Cost With Tax', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInr(r.costWithTax)}</span> },
      { key: 'notionalExclGst', header: 'MRP Value (Excl)', align: 'right', sortValue: (r) => r.notionalExclGst, render: (r) => fmtInr(r.notionalExclGst) },
      { key: 'notionalWithGst', header: 'MRP Value (Incl)', align: 'right', sortValue: (r) => r.notionalWithGst, render: (r) => fmtInr(r.notionalWithGst) },
    ],
    []
  );

  const sampleLineCols = useMemo(
    () => [
      { key: 'docNo', header: 'Sample No', nowrap: true, render: (r) => <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'customerName', header: 'Customer' },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product / Item', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => r.qty, render: (r) => `${fmtQty(r.qty, 2)} ${r.uom}` },
      { key: 'fifoUnitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => r.fifoUnitCost, render: (r) => fmtInr(r.fifoUnitCost) },
      { key: 'costExclTax', header: 'Cost Excl Tax', align: 'right', sortValue: (r) => r.costExclTax, render: (r) => fmtInr(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => r.costTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.costTaxAmt)}</span> },
      { key: 'costWithTax', header: 'Cost With Tax', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInr(r.costWithTax)}</span> },
    ],
    []
  );

  const documentsCols = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'docNo', header: 'Doc Ref', nowrap: true, render: (r) => <span className="font-mono font-bold text-blue-700 dark:text-blue-300">{r.docNo}</span> },
      {
        key: 'classification',
        header: 'Stage',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${DOC_BADGE_MAP[r.classification] || ''}`}>
            {formatSalesDocClassification(r.classification)}
          </span>
        ),
      },
      {
        key: 'customerName',
        header: 'Customer & Flow',
        render: (r) => (
          <div className="min-w-[130px] max-w-[200px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.customerName}>{r.customerName}</div>
            <div className="truncate text-[10px] text-slate-400">
              {r.status}{r.parentDocNo ? ` · From ${r.parentDocNo}` : ''}{r.childDocNo ? ` → ${r.childDocNo}` : ''}
            </div>
          </div>
        ),
      },
      { key: 'totalQty', header: 'Qty', align: 'right', sortValue: (r) => r.totalQty, render: (r) => fmtQty(r.totalQty, 2) },
      { key: 'exclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.exclGst, render: (r) => fmtInr(r.exclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      {
        key: 'withGst',
        header: 'With GST',
        align: 'right',
        sortValue: (r) => r.withGst,
        render: (r) =>
          r.isSample ? (
            <span className="font-bold text-teal-700 dark:text-teal-300">Free ₹0.00</span>
          ) : (
            <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span>
          ),
      },
      { key: 'costExclTax', header: 'Cost Excl', align: 'right', sortValue: (r) => r.costExclTax, render: (r) => fmtInr(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => r.costTaxAmt, render: (r) => fmtInr(r.costTaxAmt) },
      { key: 'costWithTax', header: 'Cost Total', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => <span className="font-semibold text-indigo-700 dark:text-indigo-300">{fmtInr(r.costWithTax)}</span> },
      { key: 'profitAmount', header: 'Profit', align: 'right', sortValue: (r) => r.profitAmount, render: (r) => <span className={r.profitAmount < 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInr(r.profitAmount)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.dueAmount)}</span> },
      {
        key: 'paymentStatus',
        header: 'Pay',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold ${PAY_BADGE_MAP[r.paymentStatus] || PAY_BADGE_MAP.PENDING}`}>
            {r.paymentStatus === 'FREE_SAMPLE' ? 'SAMPLE' : r.paymentStatus}
          </span>
        ),
      },
    ],
    []
  );

  const documentsCsvCols = useMemo(
    () => [
      { key: 'date', header: 'Date', csvValue: (r) => fmtDateISO(r.date) },
      { key: 'docNo', header: 'Doc No' },
      { key: 'type', header: 'Document Type' },
      { key: 'classification', header: 'Stage', csvValue: (r) => formatSalesDocClassification(r.classification) },
      { key: 'status', header: 'Status' },
      { key: 'orderSource', header: 'Channel' },
      { key: 'customerName', header: 'Customer' },
      { key: 'totalQty', header: 'Total Qty' },
      { key: 'exclGst', header: 'Sales Without GST' },
      { key: 'cgst', header: 'CGST' },
      { key: 'sgst', header: 'SGST' },
      { key: 'igst', header: 'IGST' },
      { key: 'gstAmt', header: 'Sales GST Total' },
      { key: 'freight', header: 'Freight' },
      { key: 'packingCharges', header: 'Packing Charges' },
      { key: 'roundOff', header: 'Round Off' },
      { key: 'withGst', header: 'Sales With GST' },
      { key: 'costExclTax', header: 'Cost Without Tax' },
      { key: 'costTaxAmt', header: 'Cost Tax' },
      { key: 'costWithTax', header: 'Cost With Tax' },
      { key: 'profitAmount', header: 'Profit' },
      { key: 'marginPct', header: 'Margin %' },
      { key: 'paidAmount', header: 'Paid' },
      { key: 'dueAmount', header: 'Due Balance' },
      { key: 'notionalWithGst', header: 'Notional Retail Value' },
    ],
    []
  );

  const lineItemCols = useMemo(
    () => [
      { key: 'docNo', header: 'Doc No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'type', header: 'Type', nowrap: true },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Item', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => r.qty, render: (r) => `${fmtQty(r.qty, 2)} ${r.uom}` },
      { key: 'withoutGst', header: 'Sales Excl', align: 'right', sortValue: (r) => r.withoutGst, render: (r) => fmtInr(r.withoutGst) },
      { key: 'gstAmt', header: 'Sales GST', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'Sales With', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      { key: 'costExclTax', header: 'Cost Excl', align: 'right', sortValue: (r) => r.costExclTax, render: (r) => fmtInr(r.costExclTax) },
      { key: 'costTaxAmt', header: 'Cost Tax', align: 'right', sortValue: (r) => r.costTaxAmt, render: (r) => fmtInr(r.costTaxAmt) },
      { key: 'costWithTax', header: 'Cost Total', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => fmtInr(r.costWithTax) },
      { key: 'profitAmount', header: 'Profit', align: 'right', sortValue: (r) => r.profitAmount, render: (r) => <span className={r.profitAmount < 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInr(r.profitAmount)}</span> },
    ],
    []
  );

  const productRankingCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-400">{r.rank}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product / Item', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'invoicedQty', header: 'Inv Qty', align: 'right', sortValue: (r) => r.invoicedQty, render: (r) => fmtQty(r.invoicedQty, 2) },
      { key: 'waitingQty', header: 'Wait SO/QT', align: 'right', sortValue: (r) => r.waitingQty, render: (r) => fmtQty(r.waitingQty, 2) },
      { key: 'sampleQty', header: 'Sample Qty', align: 'right', sortValue: (r) => r.sampleQty, render: (r) => <span className="font-semibold text-teal-700 dark:text-teal-300">{fmtQty(r.sampleQty, 2)}</span> },
      { key: 'exclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.exclGst, render: (r) => fmtInr(r.exclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      { key: 'costWithTax', header: 'Inv Cost', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => fmtInr(r.costWithTax) },
      { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', sortValue: (r) => r.sampleCostWithTax, render: (r) => fmtInr(r.sampleCostWithTax) },
      { key: 'profitAmount', header: 'Net Profit', align: 'right', sortValue: (r) => r.profitAmount, render: (r) => <span className={r.profitAmount < 0 ? 'font-bold text-rose-600' : 'font-bold text-emerald-700 dark:text-emerald-300'}>{fmtSignedInr(r.profitAmount)}</span> },
    ],
    []
  );

  const customerCols = useMemo(
    () => [
      { key: 'name', header: 'Customer', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'customerType', header: 'Type', nowrap: true },
      { key: 'invoiceCount', header: 'Inv+POS', align: 'right', sortValue: (r) => r.invoiceCount + r.posCount, render: (r) => r.invoiceCount + r.posCount },
      { key: 'salesOrderCount', header: 'SO / QT', align: 'right', sortValue: (r) => r.salesOrderCount + r.quotationCount, render: (r) => `${r.salesOrderCount} / ${r.quotationCount}` },
      { key: 'sampleCount', header: 'Samples', align: 'right', sortValue: (r) => r.sampleCount },
      { key: 'exclGst', header: 'Sales Excl', align: 'right', sortValue: (r) => r.exclGst, render: (r) => fmtInr(r.exclGst) },
      { key: 'gstAmt', header: 'Sales GST', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'Sales With', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      { key: 'costWithTax', header: 'COGS Cost', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => fmtInr(r.costWithTax) },
      { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', sortValue: (r) => r.sampleCostWithTax, render: (r) => fmtInr(r.sampleCostWithTax) },
      { key: 'paidAmount', header: 'Paid', align: 'right', sortValue: (r) => r.paidAmount, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.paidAmount)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.dueAmount)}</span> },
      { key: 'waitingWithGst', header: 'Open SO/QT', align: 'right', sortValue: (r) => r.waitingWithGst, render: (r) => fmtInr(r.waitingWithGst) },
    ],
    []
  );

  const deletedCols = useMemo(
    () => [
      { key: 'docNo', header: 'Doc No', nowrap: true, render: (r) => <span className="font-mono font-bold text-rose-700 dark:text-rose-300">{r.docNo}</span> },
      { key: 'documentType', header: 'Type', nowrap: true },
      { key: 'source', header: 'Audit Source', nowrap: true },
      { key: 'customerName', header: 'Customer' },
      { key: 'deletedAt', header: 'Deleted At', nowrap: true, render: (r) => fmtDateISO(r.deletedAt) },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => r.qty, render: (r) => fmtQty(r.qty, 2) },
      { key: 'exclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.exclGst, render: (r) => fmtInr(r.exclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => fmtInr(r.gstAmt) },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      { key: 'costWithTax', header: 'Cost Est.', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => fmtInr(r.costWithTax) },
      { key: 'deletedBy', header: 'Deleted By' },
      { key: 'reason', header: 'Reason / Status' },
    ],
    []
  );

  const returnCols = useMemo(
    () => [
      { key: 'returnNo', header: 'Return No', nowrap: true, render: (r) => <span className="font-mono font-bold text-rose-700 dark:text-rose-300">{r.returnNo}</span> },
      { key: 'invoiceDocNo', header: 'Invoice No', nowrap: true },
      { key: 'customerName', header: 'Customer' },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'quantity', header: 'Qty', align: 'right', sortValue: (r) => r.quantity, render: (r) => fmtQty(r.quantity, 2) },
      { key: 'exclTax', header: 'Without GST', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'tax', header: 'GST Amt', align: 'right', sortValue: (r) => r.tax, render: (r) => fmtInr(r.tax) },
      { key: 'withTax', header: 'Refund With GST', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInr(r.withTax)}</span> },
      { key: 'refundMethod', header: 'Method' },
      { key: 'status', header: 'Status' },
    ],
    []
  );

  if (loading && !model) {
    return (
      <div className="w-full min-h-full overflow-x-clip bg-slate-50 px-2.5 py-2.5 sm:px-4 sm:py-3 dark:bg-slate-950">
        <div className="w-full space-y-3">
          <div className="h-20 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
            ))}
          </div>
          <div className="h-80 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  const triggerAllCharts = (type) => {
    setShowCharts(true);
    setGlobalChartSwitch((prev) => ({ type, seq: prev.seq + 1 }));
  };

  const quickSalesTiles = [
    {
      label: 'Tax Invoices',
      value: `${s.invoices?.count || 0} (${fmtInr(s.invoices?.withGst)})`,
      to: '/sales/list?type=Invoice',
      Icon: FileText,
      iconCls: 'text-emerald-500',
      hoverCls: 'hover:bg-emerald-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Retail POS',
      value: `${s.pos?.count || 0} (${fmtInr(s.pos?.withGst)})`,
      to: '/sales/list?type=POS',
      Icon: ShoppingBag,
      iconCls: 'text-cyan-500',
      hoverCls: 'hover:bg-cyan-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Sales Orders',
      value: `${s.salesOrders?.all?.count || 0} (${fmtInr(s.salesOrders?.all?.withGst)})`,
      to: '/sales/list?type=Sales+Order',
      Icon: Package,
      iconCls: 'text-blue-500',
      hoverCls: 'hover:bg-blue-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Quotations',
      value: `${s.quotations?.all?.count || 0} (${fmtInr(s.quotations?.all?.withGst)})`,
      to: '/sales/list?type=Quotation',
      Icon: FileSpreadsheet,
      iconCls: 'text-indigo-500',
      hoverCls: 'hover:bg-indigo-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Sample Orders',
      value: `${s.sampleOrders?.count || 0} (Cost ${fmtInr(s.sampleOrders?.costWithTax)})`,
      to: '/sales/list?type=Sample+Order',
      Icon: Gift,
      iconCls: 'text-teal-500',
      hoverCls: 'hover:bg-teal-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Sales Returns',
      value: `${s.returns?.count || 0} (${fmtInr(s.returns?.withTax)})`,
      to: '/sales/returns',
      Icon: RotateCcw,
      iconCls: 'text-rose-500',
      hoverCls: 'hover:bg-rose-50/50 dark:hover:bg-slate-800',
    },
  ];

  return (
    <div
      ref={topRef}
      id="top"
      className="w-full min-h-full overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <div className="w-full space-y-3 px-2.5 py-2.5 sm:px-4 sm:py-3">
        {/* Compact Full-Width Sticky Header */}
        <header className="sticky top-0 z-30 overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-2 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 sm:px-4 sm:py-2.5">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-emerald-500 via-blue-600 to-orange-500"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-blue-600 text-white shadow-xs">
                <Receipt className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span>{companyName}</span>
                  </span>
                  <span className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {model?.periodLabel} · {fmtDateISO(model?.snapshotTimestamp)} · sales_reports
                  </span>
                </div>
                <h1 className="line-clamp-2 sm:truncate text-xs font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  Complete Sales Audit: Quotations, Standard SO, Invoices, Sample Orders &amp; Cost Breakdown
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <Calendar className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <SearchableSelect
                  aria-label="Report Date Period"
                  value={datePreset}
                  onChange={(e) => setDatePreset(e.target.value)}
                  className="bg-transparent text-[11px] font-bold focus:outline-none cursor-pointer"
                >
                  {PERIOD_PRESETS.map((p) => (
                    <option key={p.value} value={p.value} className="bg-white dark:bg-slate-900">
                      {p.label}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              <nav aria-label="Sales report sections" className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap lg:pb-0">
                {NAV_SECTIONS.map((nav) => {
                  const isActive = activeNav === nav.id;
                  const isVisited = visitedNavs.has(nav.id);
                  const dynamicLabel =
                    nav.id === 'samples'
                      ? `${nav.label} (${s.sampleOrders?.count || 0})`
                      : nav.id === 'ledger'
                        ? `${nav.label} (${s.totalAllIncludingDeleted || 0})`
                        : nav.id === 'returns'
                          ? `${nav.label} (${(s.returns?.count || 0) + (model?.deletedAuditRecords?.length || 0)})`
                          : nav.label;
                  return (
                    <button
                      key={nav.id}
                      type="button"
                      onClick={() => scrollToSection(nav.id)}
                      aria-current={isActive ? 'location' : undefined}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all duration-150 ${
                        isActive
                          ? nav.activeCls
                          : isVisited
                            ? nav.visitedCls
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {isActive ? (
                        <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
                      ) : isVisited ? (
                        <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <span className={`h-1.5 w-1.5 rounded-full ${nav.dotCls}`} aria-hidden="true" />
                      )}
                      <span>{dynamicLabel}</span>
                    </button>
                  );
                })}
              </nav>

              <ReportChartTableToggleBar
                showCharts={showCharts}
                onTurnChartsOn={() => setShowCharts(true)}
                onTurnChartsOff={() => setShowCharts(false)}
                showTables={showTables}
                onTurnTablesOn={() => setShowTables(true)}
                onTurnTablesOff={() => setShowTables(false)}
                compact
              />
            </div>
          </div>

          {loadError ? (
            <div
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-2 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{loadError}</span>
            </div>
          ) : null}
        </header>

        {/* SECTION 1 · EXECUTIVE SALES, COST AMOUNT, SAMPLE COST & GST SUMMARY */}
        <AuditSectionCard
          id="summary"
          title="Sales Pipeline, Invoice Billing, Free Samples & Full Cost Audit Summary"
          subtitle="All Sales & Cost metrics display Without Tax, Tax Amount (GST) & With Tax. Click any card to inspect live records in /sales/list."
          badge={`${s.totalDocsCount || 0} active docs · ${s.customers?.activeOrdering || 0} ordering customers`}
          icon={IndianRupee}
        >
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title={`Tax Invoices & POS (${s.invoicesAndPos?.count || 0} Bills)`}
                primaryValue={fmtInr(s.invoicesAndPos?.withGst)}
                primaryLabel={`${fmtQty(s.invoicesAndPos?.qty, 0)} units OUT`}
                subText={`${s.invoices?.count || 0} Inv (${fmtInr(s.invoices?.withGst)}) + ${s.pos?.count || 0} POS (${fmtInr(s.pos?.withGst)})`}
                exclTax={s.invoicesAndPos?.exclGst}
                taxAmt={s.invoicesAndPos?.gstAmt}
                withTax={s.invoicesAndPos?.withGst}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={ArrowUpCircle}
                redirectLabel="Invoices"
                extraItems={[
                  {
                    label: 'Cost (With Tax)',
                    value: fmtInr(s.invoicesAndPos?.costWithTax),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                    hint: `Excl Tax: ${fmtInr(s.invoicesAndPos?.costExclTax)} · Tax: ${fmtInr(s.invoicesAndPos?.costTaxAmt)}`,
                  },
                  {
                    label: 'Gross Profit',
                    value: fmtSignedInr(s.invoicesAndPos?.profitAmount),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                    hint: `${s.invoicesAndPos?.marginPct || 0}% margin after landed cost`,
                  },
                  {
                    label: 'Due Balance',
                    value: fmtInr(s.invoicesAndPos?.dueAmount),
                    valueCls: (s.invoicesAndPos?.dueAmount || 0) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                ]}
                onClick={() => navigate('/sales/list?type=Invoice')}
              />

              <TaxBreakdownKpiCard
                title={`Standard Sales Orders (${s.salesOrders?.all?.count || 0} SOs)`}
                primaryValue={fmtInr(s.salesOrders?.all?.withGst)}
                primaryLabel={`${s.salesOrders?.open?.count || 0} Active · ${s.salesOrders?.invoiced?.count || 0} Invoiced`}
                subText={`Active SO Value: ${fmtInr(s.salesOrders?.open?.withGst)} (${s.salesOrders?.invoicedRatePct || 0}% converted)`}
                exclTax={s.salesOrders?.all?.exclGst}
                taxAmt={s.salesOrders?.all?.gstAmt}
                withTax={s.salesOrders?.all?.withGst}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={Package}
                redirectLabel="Sales Orders"
                extraItems={[
                  {
                    label: 'Active SO Value',
                    value: fmtInr(s.salesOrders?.open?.withGst),
                    valueCls: 'text-blue-700 dark:text-blue-300',
                  },
                  {
                    label: 'Active SO Cost',
                    value: fmtInr(s.salesOrders?.open?.costWithTax),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                    hint: `Excl: ${fmtInr(s.salesOrders?.open?.costExclTax)} · Tax: ${fmtInr(s.salesOrders?.open?.costTaxAmt)}`,
                  },
                  {
                    label: 'All SO Cost',
                    value: fmtInr(s.salesOrders?.all?.costWithTax),
                    valueCls: 'text-slate-700 dark:text-slate-200',
                  },
                ]}
                onClick={() => navigate('/sales/list?type=Sales+Order')}
              />

              <TaxBreakdownKpiCard
                title={`Quotations (${s.quotations?.all?.count || 0} QTs)`}
                primaryValue={fmtInr(s.quotations?.all?.withGst)}
                primaryLabel={`${s.quotations?.open?.count || 0} Open · ${s.quotations?.converted?.count || 0} Converted`}
                subText={`Open QT: ${fmtInr(s.quotations?.open?.withGst)} · Conv Rate: ${s.quotations?.conversionRatePct || 0}%`}
                exclTax={s.quotations?.all?.exclGst}
                taxAmt={s.quotations?.all?.gstAmt}
                withTax={s.quotations?.all?.withGst}
                fmtInrFn={fmtInr}
                tone="indigo"
                icon={FileSpreadsheet}
                redirectLabel="Quotations"
                extraItems={[
                  {
                    label: 'Open QT Value',
                    value: fmtInr(s.quotations?.open?.withGst),
                    valueCls: 'text-sky-700 dark:text-sky-300',
                  },
                  {
                    label: 'Open QT Cost',
                    value: fmtInr(s.quotations?.open?.costWithTax),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                  },
                  {
                    label: 'Conv Rate',
                    value: `${s.quotations?.conversionRatePct || 0}%`,
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                ]}
                onClick={() => navigate('/sales/list?type=Quotation')}
              />

              <TaxBreakdownKpiCard
                title={`Sample Orders Cost (${s.sampleOrders?.count || 0} Samples)`}
                primaryValue={fmtInr(s.sampleOrders?.costWithTax)}
                primaryLabel={`${fmtQty(s.sampleOrders?.qty, 0)} free units`}
                subText="Free Samples (Sales ₹0.00). Below shows actual production Cost Excl / Tax / With Tax:"
                exclTax={s.sampleOrders?.costExclTax}
                taxAmt={s.sampleOrders?.costTaxAmt}
                withTax={s.sampleOrders?.costWithTax}
                fmtInrFn={fmtInr}
                tone="orange"
                icon={Gift}
                redirectLabel="Sample Orders"
                extraItems={[
                  {
                    label: 'Retail MRP (Excl)',
                    value: fmtInr(s.sampleOrders?.notionalExclGst),
                    valueCls: 'text-amber-700 dark:text-amber-300',
                  },
                  {
                    label: 'Retail MRP (Incl)',
                    value: fmtInr(s.sampleOrders?.notionalWithGst),
                    valueCls: 'text-orange-700 dark:text-orange-300',
                  },
                  {
                    label: 'Billed Revenue',
                    value: fmtInr(0),
                    valueCls: 'text-teal-700 dark:text-teal-300',
                  },
                ]}
                onClick={() => navigate('/sales/list?type=Sample+Order')}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title="Total Cost Breakdown (Invoices + POS COGS)"
                primaryValue={fmtInr(s.invoicesAndPos?.costWithTax)}
                primaryLabel="landed cost"
                subText={`All Non-Superseded Cost (Incl Active SO/QT/Samples): ${fmtInr(s.activeNonSuperseded?.costWithTax)}`}
                exclTax={s.invoicesAndPos?.costExclTax}
                taxAmt={s.invoicesAndPos?.costTaxAmt}
                withTax={s.invoicesAndPos?.costWithTax}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={ArrowDownCircle}
                redirectLabel="Stage Matrix"
                extraItems={[
                  {
                    label: 'Active Pipeline Cost',
                    value: fmtInr(s.activeNonSuperseded?.costWithTax),
                    valueCls: 'text-blue-700 dark:text-blue-300',
                  },
                  {
                    label: 'Sample Cost',
                    value: fmtInr(s.sampleOrders?.costWithTax),
                    valueCls: 'text-orange-700 dark:text-orange-300',
                  },
                  {
                    label: 'Pipeline Excl Cost',
                    value: fmtInr(s.activeNonSuperseded?.costExclTax),
                    valueCls: 'text-slate-700 dark:text-slate-200',
                  },
                ]}
                onClick={() => scrollToSection('doctypes')}
              />

              <TaxBreakdownKpiCard
                title="Net Revenue After Returns & Margin"
                primaryValue={fmtInr(s.netRevenueAfterReturns?.withGst)}
                primaryLabel={`${s.netRevenueAfterReturns?.grossMarginPct || 0}% margin`}
                subText={`Returns: ${s.returns?.count || 0} (${fmtInr(s.returns?.withTax)}) · Net Profit After Samples: ${fmtSignedInr(s.netRevenueAfterReturns?.netProfitAfterSampleAndReturns)}`}
                exclTax={s.netRevenueAfterReturns?.exclGst}
                taxAmt={s.netRevenueAfterReturns?.gstAmt}
                withTax={s.netRevenueAfterReturns?.withGst}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={TrendingUp}
                redirectLabel="Returns"
                extraItems={[
                  {
                    label: 'Net Profit',
                    value: fmtSignedInr(s.netRevenueAfterReturns?.netProfitAfterSampleAndReturns),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Returns Total',
                    value: fmtInr(s.returns?.withTax),
                    valueCls: (s.returns?.withTax || 0) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-slate-500',
                  },
                  {
                    label: 'Portal Sales',
                    value: fmtInr(s.portalVsInternal?.portal?.withGst),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                  },
                ]}
                onClick={() => scrollToSection('returns')}
              />

              <TaxBreakdownKpiCard
                title={`Active Pipeline & Deleted Audit (${s.activeNonSuperseded?.count || 0} Docs)`}
                primaryValue={fmtInr(s.activeNonSuperseded?.withGst)}
                primaryLabel="deduplicated"
                subText={`Excludes converted QT/SO · Deleted/Cancelled: ${s.deletedAndCancelled?.auditFileRecordsCount || 0} (${fmtInr(s.deletedAndCancelled?.withGst)})`}
                exclTax={s.activeNonSuperseded?.exclGst}
                taxAmt={s.activeNonSuperseded?.gstAmt}
                withTax={s.activeNonSuperseded?.withGst}
                fmtInrFn={fmtInr}
                tone={(s.deletedAndCancelled?.auditFileRecordsCount || 0) > 0 ? 'rose' : 'indigo'}
                icon={ShieldAlert}
                redirectLabel="All Docs"
                extraItems={[
                  {
                    label: 'Paid Collected',
                    value: fmtInr(s.activeNonSuperseded?.paidAmount),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Total Customer Due',
                    value: fmtInr(s.customers?.totalDue),
                    valueCls: (s.customers?.totalDue || 0) > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Deleted / Can',
                    value: `${s.deletedAndCancelled?.auditFileRecordsCount || 0} (${fmtInr(s.deletedAndCancelled?.withGst)})`,
                    valueCls: 'text-rose-700 dark:text-rose-300',
                  },
                ]}
                onClick={() => scrollToSection('ledger')}
              />

              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-800/40">
                {quickSalesTiles.map(({ label, value, to, Icon: TileIcon, iconCls, hoverCls }) => (
                  <button
                    key={label}
                    type="button"
                    title={`Open ${to}`}
                    onClick={() => navigate(to)}
                    className={`group min-w-0 rounded-lg border border-slate-100 bg-white px-2 py-1.5 text-left shadow-2xs transition-all dark:border-slate-800/80 dark:bg-slate-900 ${hoverCls}`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[9px] font-bold uppercase text-slate-400">
                      <span className="flex items-center gap-1 truncate">
                        <TileIcon className={`h-3 w-3 shrink-0 ${iconCls}`} aria-hidden="true" />
                        <span className="truncate">{label}</span>
                      </span>
                      <ArrowUpRight className="h-2.5 w-2.5 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" aria-hidden="true" />
                    </div>
                    <div className="mt-0.5 truncate text-[11px] font-extrabold tabular-nums text-slate-800 dark:text-slate-100">
                      {value}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Bottom Reconciliation Strip */}
            <div className="flex flex-wrap gap-1.5 text-[10.5px] sm:text-[11px]">
              {[
                `Sales Billing (Inv+POS): Without Tax ${fmtInr(s.invoicesAndPos?.exclGst)} + GST ${fmtInr(s.invoicesAndPos?.gstAmt)} + Rnd ${fmtSignedInr(s.invoicesAndPos?.roundOff)} = ${fmtInr(s.invoicesAndPos?.withGst)}`,
                `Sales COGS Cost: Without Tax ${fmtInr(s.invoicesAndPos?.costExclTax)} + Cost Tax ${fmtInr(s.invoicesAndPos?.costTaxAmt)} = ${fmtInr(s.invoicesAndPos?.costWithTax)}`,
                `Sample Free Cost: ${fmtQty(s.sampleOrders?.qty, 0)} units · Without Tax ${fmtInr(s.sampleOrders?.costExclTax)} + Cost Tax ${fmtInr(s.sampleOrders?.costTaxAmt)} = ${fmtInr(s.sampleOrders?.costWithTax)}`,
                `Charges: Freight ${fmtInr(s.activeNonSuperseded?.freight)} · Packing ${fmtInr(s.activeNonSuperseded?.packingCharges)} · CGST ${fmtInr(s.activeNonSuperseded?.cgst)} · SGST ${fmtInr(s.activeNonSuperseded?.sgst)} · IGST ${fmtInr(s.activeNonSuperseded?.igst)}`,
              ].map((pill) => (
                <span
                  key={pill}
                  className="max-w-full break-words rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold tabular-nums text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300"
                >
                  {pill}
                </span>
              ))}
            </div>
          </div>
        </AuditSectionCard>

        {/* COLLAPSIBLE TABLES */}
        {showTables ? (
          <>
            {/* SECTION 2 · DOCUMENT STAGE & COST RECONCILIATION MATRIX */}
            <AuditSectionCard
              id="doctypes"
              title="Document Stage Matrix: Invoices, POS, Standard SO, Quotations, Sample Orders & Cost Tax Split"
              subtitle="Click any stage row to filter /sales/list directly. All active, converted, free-sample & deleted totals."
              badge={`${model?.documentStageMatrix?.length || 0} stages`}
              icon={Layers}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportDataTable
                rows={model?.documentStageMatrix || []}
                columns={stageMatrixCols}
                searchFields={(r) => [r.stageLabel, r.stageKey]}
                searchPlaceholder="Filter stage..."
                stickyFirstCol
                onRowClick={openStageList}
                initialSortKey="withGst"
                initialSortDir="desc"
                csvFileName="sales-document-stage-cost-matrix.csv"
              />
            </AuditSectionCard>

            {/* SECTION 3 · DEDICATED SAMPLE ORDERS & SAMPLE DATA COST ANALYSIS */}
            <AuditSectionCard
              id="samples"
              title="Sample Orders & Free Sample Data Cost Analysis"
              subtitle="Tracks free sample issues (₹0 billing) with exact Cost Without Tax, Cost GST Tax, Cost With Tax & Notional MRP value."
              badge={`${model?.sampleOrdersDetail?.length || 0} sample orders · ${model?.sampleLineItems?.length || 0} lines`}
              icon={Gift}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={sampleTab}
                onChange={setSampleTab}
                tabs={[
                  { key: 'docs', label: 'Sample Order Documents', count: model?.sampleOrdersDetail?.length || 0 },
                  { key: 'lines', label: 'Sample Item Cost Breakdown', count: model?.sampleLineItems?.length || 0 },
                ]}
              />

              {sampleTab === 'docs' ? (
                <ReportDataTable
                  rows={model?.sampleOrdersDetail || []}
                  columns={sampleDocCols}
                  searchFields={(r) => [r.docNo, r.customerName, r.status]}
                  searchPlaceholder="Search sample doc no, customer..."
                  stickyFirstCol
                  onRowClick={openOrderDetail}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="sample-orders-cost-audit.csv"
                />
              ) : (
                <ReportDataTable
                  rows={model?.sampleLineItems || []}
                  columns={sampleLineCols}
                  searchFields={(r) => [r.docNo, r.code, r.name, r.customerName]}
                  searchPlaceholder="Search sample item or customer..."
                  stickyFirstCol
                  onRowClick={openOrderDetail}
                  initialSortKey="costWithTax"
                  initialSortDir="desc"
                  csvFileName="sample-line-items-cost-audit.csv"
                />
              )}
            </AuditSectionCard>

            {/* SECTION 4 · COMPLETE /sales/list DOCUMENT REGISTER */}
            <AuditSectionCard
              id="ledger"
              title="Complete /sales/list Document Register (Billing, GST, Cost & Profit per Doc)"
              subtitle="Click any row to open its full document studio, PDF, lot allocations & payment history in /sales/list."
              badge={`${model?.documents?.length || 0} total docs`}
              icon={FileText}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={ledgerTab}
                onChange={setLedgerTab}
                tabs={[
                  { key: 'all', label: 'All Documents', count: docGroups.all.length },
                  { key: 'invoices', label: 'Tax Invoices & POS', count: docGroups.invoices.length },
                  { key: 'so', label: 'Standard Sales Orders', count: docGroups.so.length },
                  { key: 'qt', label: 'Quotations', count: docGroups.qt.length },
                  { key: 'samples', label: 'Sample Orders', count: docGroups.samples.length },
                ]}
              />

              <ReportDataTable
                rows={activeLedgerRows}
                columns={documentsCols}
                extraCsvColumns={documentsCsvCols}
                searchFields={(r) => [r.docNo, r.referenceNo, r.customerName, r.type, r.status, r.parentDocNo, r.childDocNo]}
                searchPlaceholder="Search doc no, customer, type, status..."
                forceSearch
                stickyFirstCol
                onRowClick={openOrderDetail}
                filters={[
                  { key: 'stage', label: 'All Stages', options: docStageOpts, getValue: (r) => formatSalesDocClassification(r.classification) },
                  { key: 'payment', label: 'All Payments', options: ['PAID', 'PARTIAL', 'PENDING', 'FREE_SAMPLE'], getValue: (r) => r.paymentStatus },
                  { key: 'source', label: 'All Channels', options: ['INTERNAL', 'CUSTOMER_PORTAL'], getValue: (r) => r.orderSource },
                ]}
                dimRowPredicate={(r) => r.isDeleted || r.isCancelled || r.classification === 'CONVERTED_QT' || r.classification === 'INVOICED_SO'}
                initialSortKey="date"
                initialSortDir="desc"
                csvFileName={`sales-reports-${ledgerTab}-ledger.csv`}
              />
            </AuditSectionCard>

            {/* SECTION 5 · LINE ITEMS, PRODUCT RANKINGS & CUSTOMER LEDGER */}
            <AuditSectionCard
              id="items"
              title="Line-Item Cost Ledger, Product Sales & Sample Ranking & Customer Ledger"
              subtitle="Full product, RM/packing & customer breakdown with Sales Excl/GST/With-Tax vs Cost Excl/Tax/With-Tax."
              badge={`${model?.lineItems?.length || 0} line items · ${model?.customers?.length || 0} customers`}
              icon={Users}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={itemsTab}
                onChange={setItemsTab}
                tabs={[
                  { key: 'line_items', label: 'Line-Item Sales & Cost Ledger', count: model?.lineItems?.length || 0 },
                  { key: 'products', label: 'Product Sales & Sample Ranking', count: model?.productSalesRanking?.length || 0 },
                  { key: 'customers', label: 'Customer Sales, Sample & Due Ledger', count: model?.customers?.length || 0 },
                ]}
              />

              {itemsTab === 'line_items' ? (
                <ReportDataTable
                  rows={model?.lineItems || []}
                  columns={lineItemCols}
                  searchFields={(r) => [r.docNo, r.code, r.name, r.category, r.customerName, r.type]}
                  searchPlaceholder="Search item, doc no, customer..."
                  forceSearch
                  stickyFirstCol
                  onRowClick={openOrderDetail}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="sales-line-items-cost-gst-ledger.csv"
                />
              ) : itemsTab === 'products' ? (
                <ReportDataTable
                  rows={model?.productSalesRanking || []}
                  columns={productRankingCols}
                  searchFields={(r) => [r.code, r.name, r.category]}
                  searchPlaceholder="Search sold or sample product..."
                  forceSearch
                  stickyFirstCol
                  initialSortKey="rank"
                  initialSortDir="asc"
                  csvFileName="sales-product-ranking-cost-gst.csv"
                />
              ) : (
                <ReportDataTable
                  rows={model?.customers || []}
                  columns={customerCols}
                  searchFields={(r) => [r.name, r.phone, r.gstin, r.customerType]}
                  searchPlaceholder="Search customer, phone, GSTIN..."
                  forceSearch
                  stickyFirstCol
                  onRowClick={(r) => navigate(`/sales/list?search=${encodeURIComponent(r.name)}`)}
                  initialSortKey="withGst"
                  initialSortDir="desc"
                  csvFileName="sales-customers-ledger-due-cost.csv"
                />
              )}
            </AuditSectionCard>

            {/* SECTION 6 · RETURNS & DELETED / CANCELLED AUDIT */}
            <AuditSectionCard
              id="returns"
              title="Deleted / Cancelled Quotations & Orders Audit & Sales Returns"
              subtitle="Merged audit from soft-deleted DB records and deleted-sales-orders.jsonl plus finalized credit/return notes."
              badge={`${model?.deletedAuditRecords?.length || 0} deleted · ${model?.returns?.length || 0} returns`}
              icon={Trash2}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={returnsTab}
                onChange={setReturnsTab}
                tabs={[
                  { key: 'deleted', label: 'Deleted & Cancelled Orders', count: model?.deletedAuditRecords?.length || 0 },
                  { key: 'returns', label: 'Sales Returns & Refunds', count: model?.returns?.length || 0 },
                ]}
              />

              {returnsTab === 'deleted' ? (
                <ReportDataTable
                  rows={model?.deletedAuditRecords || []}
                  columns={deletedCols}
                  searchFields={(r) => [r.docNo, r.customerName, r.documentType, r.deletedBy, r.reason]}
                  searchPlaceholder="Search deleted doc, customer, reason..."
                  stickyFirstCol
                  initialSortKey="deletedAt"
                  initialSortDir="desc"
                  csvFileName="sales-deleted-cancelled-audit.csv"
                />
              ) : (
                <ReportDataTable
                  rows={model?.returns || []}
                  columns={returnCols}
                  searchFields={(r) => [r.returnNo, r.invoiceDocNo, r.customerName, r.reason]}
                  searchPlaceholder="Search return no, invoice, customer..."
                  stickyFirstCol
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="sales-returns-refunds-audit.csv"
                />
              )}
            </AuditSectionCard>
          </>
        ) : null}

        {/* SECTION 7 · 9 INTERACTIVE COMPARISON & ANALYTICS CHARTS */}
        {showCharts ? (
          <AuditSectionCard
            id="charts"
            title="9 Interactive Sales, Cost & GST Comparison Analytics Charts"
            subtitle="Compare Bar, Area & Pie or open full tabular data inside any chart card."
            badge="9 interactive visuals"
            icon={BarChart3}
            onBackToTop={() => scrollToSection('top')}
            headerRight={
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <span className="px-1.5 text-[10px] font-bold uppercase text-slate-400">Switch All Charts:</span>
                {[
                  { key: 'bar', label: 'All Bar', Icon: BarChart2 },
                  { key: 'area', label: 'All Area', Icon: TrendingUp },
                  { key: 'pie', label: 'All Pie', Icon: PieIcon },
                ].map(({ key, label, Icon }) => {
                  const active = globalChartSwitch.type === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => triggerAllCharts(key)}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Icon className="h-3 w-3" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            }
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <ChartWithTableCard
                title="1. Document Types Comparison (Sales vs Cost vs GST)"
                subtitle="Tax Invoices, POS, Active SO, Quotations, Sample Orders & Deleted."
                data={model?.charts?.docTypeComparison || []}
                layout="vertical"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'exclGst', label: 'Sales Excl GST', color: REPORT_CHART_COLORS.blue },
                  { key: 'costWithTax', label: 'Cost With Tax', color: REPORT_CHART_COLORS.indigo },
                  { key: 'withGst', label: 'Sales With GST', color: REPORT_CHART_COLORS.emerald },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Stage' },
                  { key: 'docs', header: 'Docs', align: 'right' },
                  { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInr(r.exclGst) },
                  { key: 'costWithTax', header: 'Cost Total', align: 'right', render: (r) => fmtInr(r.costWithTax) },
                  { key: 'withGst', header: 'Sales With', align: 'right', render: (r) => fmtInr(r.withGst) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="2. Sales Billing vs Cost Breakdown (Without Tax / Tax / With Tax)"
                subtitle="Side-by-side Excl Tax, GST Tax & With Tax across Invoices, COGS, SOs & Samples."
                data={model?.charts?.salesVsCostTaxComparison || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withTax"
                series={[
                  { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                  { key: 'taxAmt', label: 'Tax Amount', color: REPORT_CHART_COLORS.amber },
                  { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.orange },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Category' },
                  { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                  { key: 'taxAmt', header: 'Tax Amt', align: 'right', render: (r) => fmtInr(r.taxAmt) },
                  { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="3. Daily Billing, COGS Cost & Sample Cost Trend"
                subtitle="Daily sales With GST compared with COGS & Sample Order Cost."
                data={model?.charts?.dailySalesTrend || []}
                layout="vertical"
                defaultType="area"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'withGst', label: 'Billing With GST', color: REPORT_CHART_COLORS.emerald },
                  { key: 'costWithTax', label: 'COGS Cost', color: REPORT_CHART_COLORS.indigo },
                  { key: 'sampleCostWithTax', label: 'Sample Cost', color: REPORT_CHART_COLORS.rose },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Date' },
                  { key: 'docs', header: 'Docs', align: 'right' },
                  { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInr(r.exclGst) },
                  { key: 'withGst', header: 'Sales With', align: 'right', render: (r) => fmtInr(r.withGst) },
                  { key: 'costWithTax', header: 'COGS Cost', align: 'right', render: (r) => fmtInr(r.costWithTax) },
                  { key: 'sampleCostWithTax', header: 'Sample Cost', align: 'right', render: (r) => fmtInr(r.sampleCostWithTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="4. Commercial Funnel (Quotation → SO → Invoice → Sample)"
                subtitle="Document conversion & cost exposure from quotation stage to billing."
                data={model?.charts?.pipelineFunnel || []}
                layout="vertical"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'withGst', label: 'Value / Retail MRP', color: REPORT_CHART_COLORS.blue },
                  { key: 'costWithTax', label: 'Cost With Tax', color: REPORT_CHART_COLORS.orange },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Stage' },
                  { key: 'docs', header: 'Docs', align: 'right' },
                  { key: 'withGst', header: 'Value With Tax', align: 'right', render: (r) => fmtInr(r.withGst) },
                  { key: 'costWithTax', header: 'Cost With Tax', align: 'right', render: (r) => fmtInr(r.costWithTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="5. Top 12 Products: Revenue vs Cost vs Net Profit"
                subtitle="Invoices OUT sales revenue compared against production FIFO cost & profit."
                data={model?.charts?.topProductsRevenueCost || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'exclGst', label: 'Sales Excl GST', color: REPORT_CHART_COLORS.blue },
                  { key: 'costWithTax', label: 'Cost With Tax', color: REPORT_CHART_COLORS.rose },
                  { key: 'profitAmount', label: 'Net Profit', color: REPORT_CHART_COLORS.emerald },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Product' },
                  { key: 'exclGst', header: 'Sales Excl', align: 'right', render: (r) => fmtInr(r.exclGst) },
                  { key: 'costWithTax', header: 'Cost', align: 'right', render: (r) => fmtInr(r.costWithTax) },
                  { key: 'profitAmount', header: 'Profit', align: 'right', render: (r) => fmtSignedInr(r.profitAmount) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="6. Top 12 Customers: Paid vs Due Balance vs COGS Cost"
                subtitle="Receivables aging, settled billing & cost exposure per customer."
                data={model?.charts?.topCustomersSales || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'paidAmount', label: 'Paid', color: REPORT_CHART_COLORS.emerald },
                  { key: 'dueAmount', label: 'Due', color: REPORT_CHART_COLORS.rose },
                  { key: 'costWithTax', label: 'COGS Cost', color: REPORT_CHART_COLORS.indigo },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Customer' },
                  { key: 'paidAmount', header: 'Paid', align: 'right', render: (r) => fmtInr(r.paidAmount) },
                  { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInr(r.dueAmount) },
                  { key: 'costWithTax', header: 'Cost', align: 'right', render: (r) => fmtInr(r.costWithTax) },
                  { key: 'withGst', header: 'Total Billed', align: 'right', render: (r) => fmtInr(r.withGst) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="7. Sample Orders Product Cost vs Notional MRP Value"
                subtitle="Cost Excl Tax, Cost GST Tax, Cost With Tax vs retail price of free samples."
                data={model?.charts?.sampleCostBreakdown || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="costWithTax"
                series={[
                  { key: 'costExclTax', label: 'Sample Cost Excl', color: REPORT_CHART_COLORS.cyan },
                  { key: 'costTaxAmt', label: 'Cost Tax', color: REPORT_CHART_COLORS.amber },
                  { key: 'costWithTax', label: 'Cost With Tax', color: REPORT_CHART_COLORS.rose },
                  { key: 'notionalWithGst', label: 'MRP Value', color: REPORT_CHART_COLORS.indigo },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Product' },
                  { key: 'qty', header: 'Sample Qty', align: 'right', render: (r) => fmtQty(r.qty, 2) },
                  { key: 'costExclTax', header: 'Cost Excl', align: 'right', render: (r) => fmtInr(r.costExclTax) },
                  { key: 'costWithTax', header: 'Cost With', align: 'right', render: (r) => fmtInr(r.costWithTax) },
                  { key: 'notionalWithGst', header: 'MRP Value', align: 'right', render: (r) => fmtInr(r.notionalWithGst) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="8. Payment Settlement & Free Sample Distribution"
                subtitle="Paid vs Partial vs Pending Receivables vs Free Sample cost value."
                data={model?.charts?.paymentStatusMix || []}
                layout="vertical"
                defaultType="pie"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'paidAmount', label: 'Paid', color: REPORT_CHART_COLORS.emerald },
                  { key: 'dueAmount', label: 'Due', color: REPORT_CHART_COLORS.rose },
                  { key: 'withGst', label: 'Value / Sample Cost', color: REPORT_CHART_COLORS.blue },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Payment Status' },
                  { key: 'docs', header: 'Docs', align: 'right' },
                  { key: 'paidAmount', header: 'Paid', align: 'right', render: (r) => fmtInr(r.paidAmount) },
                  { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInr(r.dueAmount) },
                  { key: 'withGst', header: 'Total / Cost', align: 'right', render: (r) => fmtInr(r.withGst) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="9. GST Tax Mode & Sales Channel Split"
                subtitle="Intra-State (CGST+SGST) vs Inter-State (IGST) and Internal ERP vs Customer Portal."
                data={model?.charts?.taxAndChannelMix || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withGst"
                series={[
                  { key: 'exclGst', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                  { key: 'gstAmt', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                  { key: 'withGst', label: 'With GST', color: REPORT_CHART_COLORS.indigo },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Bucket' },
                  { key: 'docs', header: 'Docs', align: 'right' },
                  { key: 'exclGst', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclGst) },
                  { key: 'gstAmt', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.gstAmt) },
                  { key: 'withGst', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withGst) },
                ]}
                isDark={isDark}
              />
            </div>
          </AuditSectionCard>
        ) : null}
      </div>
    </div>
  );
}
