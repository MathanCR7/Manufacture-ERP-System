import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowUpRight,
  BarChart2,
  BarChart3,
  Boxes,
  Check,
  Clock,
  Factory,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Layers,
  Package,
  PieChart as PieIcon,
  ShieldAlert,
  Tag,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import {
  formatCompactInrAxis,
  formatOrderClassificationLabel,
  fmtDateISO,
  fmtInr,
  fmtQty,
  fmtSignedInr,
  normalizeProductAuditPayload,
  REPORT_CHART_COLORS,
} from '@/utils/productReportUtils';
import {
  AuditSectionCard,
  ChartWithTableCard,
  ReportChartTableToggleBar,
  ReportDataTable,
  TaxBreakdownKpiCard,
} from '@/components/reports/RawMaterialsReportParts';

const NAV_SECTIONS = [
  {
    id: 'summary',
    label: 'Summary',
    dotCls: 'bg-blue-500',
    activeCls: 'bg-gradient-to-r from-blue-600 to-sky-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'rankings',
    label: 'Top Ordered & Prod',
    dotCls: 'bg-emerald-500',
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'ledger',
    label: 'Product Ledger',
    dotCls: 'bg-indigo-500',
    activeCls: 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'orders',
    label: 'Invoices & Orders',
    dotCls: 'bg-violet-500',
    activeCls: 'bg-gradient-to-r from-violet-600 to-purple-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'production',
    label: 'Production & Lots',
    dotCls: 'bg-cyan-500',
    activeCls: 'bg-gradient-to-r from-cyan-600 to-sky-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-cyan-300 bg-cyan-50 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  {
    id: 'alerts',
    label: 'Low Stock & Adj',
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

const STATUS_BADGE_MAP = {
  OK: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  Low: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  Critical: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  INVOICE_OUT: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  WAITING_SALES_ORDER: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  WAITING_QUOTATION: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  CONVERTED_OR_INVOICED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
};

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

export default function ProductStockReportPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';
  const topRef = useRef(null);
  const isDark = useGlobalDarkMode();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [rawPayload, setRawPayload] = useState(null);
  const [activeNav, setActiveNav] = useState('summary');
  const [visitedNavs, setVisitedNavs] = useState(() => new Set(['summary']));
  const [ledgerTab, setLedgerTab] = useState('products'); // 'products' | 'categories' | 'subcategories'
  const [ordersTab, setOrdersTab] = useState('all'); // 'all' | 'invoices' | 'waiting'
  const [prodTab, setProdTab] = useState('outputs'); // 'outputs' | 'batches' | 'lots'
  const [alertsTab, setAlertsTab] = useState('low_stock'); // 'low_stock' | 'adjustments' | 'wastage'
  const [globalChartSwitch, setGlobalChartSwitch] = useState({ type: 'bar', seq: 0 });
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const pendingScrollRef = useRef(null);

  const openProductHistory = useCallback(
    (row) => {
      const id = row?.productId || row?.id;
      const code = row?.code;
      if (!id && !code) return;
      const params = new URLSearchParams({ period: 'all', openHistory: 'true' });
      if (id) params.set('productId', id);
      if (code && code !== '—') params.set('code', code);
      navigate(`/products/stock/in-out?${params.toString()}`);
    },
    [navigate]
  );

  const openOrderDetail = useCallback(
    (row) => {
      const id = row?.orderId || row?.id;
      if (id) {
        navigate(`/sales/list?id=${encodeURIComponent(id)}`);
      } else if (row?.docNo) {
        navigate(`/sales/list?search=${encodeURIComponent(row.docNo)}`);
      }
    },
    [navigate]
  );

  const openBatchReport = useCallback(
    (row) => {
      const bId = row?.batchId || row?.id;
      if (!bId) return;
      const params = new URLSearchParams({ reportBatchId: bId, mode: 'report' });
      if (row?.dayNo) params.set('dayNo', String(row.dayNo));
      navigate(`/production/standard?${params.toString()}`);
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
        (id === 'rankings' || id === 'ledger' || id === 'orders' || id === 'production' || id === 'alerts') &&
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
    const loadAudit = async () => {
      try {
        const res = await api.get('/reports/product-stock');
        if (!cancelled) {
          setRawPayload(res.data || {});
          setLoadError('');
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.response?.data?.message || err?.message || 'Failed to load finished product report');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadAudit();
    return () => {
      cancelled = true;
    };
  }, []);

  const model = useMemo(() => (rawPayload ? normalizeProductAuditPayload(rawPayload) : null), [rawPayload]);
  const s = model?.summary || {};

  const categoryFilterOpts = useMemo(
    () => [...new Set((model?.products || []).map((r) => r.category).filter(Boolean))].sort(),
    [model]
  );
  const subcategoryFilterOpts = useMemo(
    () => [...new Set((model?.products || []).map((r) => r.subcategory).filter((x) => x && x !== '-'))].sort(),
    [model]
  );
  const alertCategoryOpts = useMemo(
    () => [...new Set((model?.lowStockAlerts || []).map((r) => r.category).filter(Boolean))].sort(),
    [model]
  );

  // Columns Definitions
  const topOrderedCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-400">{r.rank}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{r.code}</span> },
      {
        key: 'name',
        header: 'Product',
        render: (r) => (
          <div className="min-w-[140px] max-w-[230px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>{r.name}</div>
            <div className="truncate text-[10px] text-slate-400">{r.category} · {r.subcategory}</div>
          </div>
        ),
      },
      {
        key: 'totalOrderedQty',
        header: 'Ordered Qty',
        align: 'right',
        sortValue: (r) => r.totalOrderedQty,
        render: (r) => (
          <span className="font-bold text-indigo-700 dark:text-indigo-300">
            {fmtQty(r.totalOrderedQty, 2)} <span className="text-[10px] font-normal text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.totalOrderedQty} ${r.uom}`,
      },
      { key: 'invoicedQty', header: 'Inv OUT', align: 'right', sortValue: (r) => r.invoicedQty, render: (r) => fmtQty(r.invoicedQty, 2) },
      { key: 'waitingQty', header: 'Wait (SO/QT)', align: 'right', sortValue: (r) => r.waitingQty, render: (r) => fmtQty(r.waitingQty, 2) },
      { key: 'withoutGst', header: 'Without GST', align: 'right', sortValue: (r) => r.withoutGst, render: (r) => fmtInr(r.withoutGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      {
        key: 'docsLabel',
        header: 'Documents',
        render: (r) => (
          <div className="max-w-[180px] truncate text-[10px] font-mono text-slate-500 dark:text-slate-400" title={r.docsLabel}>
            {r.docsLabel || '—'}
          </div>
        ),
      },
    ],
    []
  );

  const topProductionCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-400">{r.rank}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{r.code}</span> },
      {
        key: 'name',
        header: 'Product',
        render: (r) => (
          <div className="min-w-[140px] max-w-[230px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>{r.name}</div>
            <div className="truncate text-[10px] text-slate-400">{r.category} · {r.subcategory}</div>
          </div>
        ),
      },
      {
        key: 'prodInQty',
        header: 'Produced IN',
        align: 'right',
        sortValue: (r) => r.prodInQty,
        render: (r) => (
          <span className="font-bold text-blue-700 dark:text-blue-300">
            {fmtQty(r.prodInQty, 2)} <span className="text-[10px] font-normal text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.prodInQty} ${r.uom}`,
      },
      { key: 'currentStock', header: 'Closing Stock', align: 'right', sortValue: (r) => r.currentStock, render: (r) => fmtQty(r.currentStock, 2) },
      { key: 'unitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => r.unitCost, render: (r) => fmtInr(r.unitCost) },
      { key: 'prodCostVal', header: 'Prod Cost', align: 'right', sortValue: (r) => r.prodCostVal, render: (r) => fmtInr(r.prodCostVal) },
      { key: 'prodExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.prodExclGst, render: (r) => fmtInr(r.prodExclGst) },
      { key: 'prodGstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.prodGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.prodGstAmt)}</span> },
      { key: 'prodInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.prodInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.prodInclGst)}</span> },
    ],
    []
  );

  const ledgerCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      {
        key: 'name',
        header: 'Finished Product',
        render: (r) => (
          <div className="min-w-[140px] max-w-[220px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>{r.name}</div>
            <div className="truncate text-[10px] text-slate-400">{r.category} · {r.subcategory} · {r.uom}</div>
          </div>
        ),
      },
      { key: 'prodInQty', header: 'Prod IN', align: 'right', sortValue: (r) => r.prodInQty, render: (r) => fmtQty(r.prodInQty, 2) },
      { key: 'invOutQty', header: 'Inv OUT', align: 'right', sortValue: (r) => r.invOutQty, render: (r) => <span className={r.invOutQty > 0 ? 'font-semibold text-orange-600 dark:text-orange-400' : ''}>{fmtQty(r.invOutQty, 2)}</span> },
      { key: 'waitingQty', header: 'Waiting', align: 'right', sortValue: (r) => r.waitingQty, render: (r) => fmtQty(r.waitingQty, 2) },
      {
        key: 'currentStock',
        header: 'Closing Stock',
        align: 'right',
        sortValue: (r) => r.currentStock,
        render: (r) => (
          <span className={`font-bold ${r.currentStock > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400'}`}>
            {fmtQty(r.currentStock, 2)}
          </span>
        ),
      },
      {
        key: 'unitCost',
        header: 'Cost / Sale Rate',
        align: 'right',
        sortValue: (r) => r.salePrice,
        render: (r) => (
          <div className="leading-tight">
            <div className="font-semibold text-slate-800 dark:text-slate-200">{fmtInr(r.salePrice)} <span className="text-[9px] text-slate-400">({r.gstPct}%)</span></div>
            <div className="text-[10px] text-slate-400">FIFO: {fmtInr(r.unitCost)}</div>
          </div>
        ),
      },
      { key: 'stockExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.stockExclGst, render: (r) => fmtInr(r.stockExclGst) },
      { key: 'stockGstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.stockGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.stockGstAmt)}</span> },
      { key: 'stockInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.stockInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.stockInclGst)}</span> },
      {
        key: 'status',
        header: 'Status',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE_MAP[r.status] || STATUS_BADGE_MAP.OK}`}>
            {r.status}
          </span>
        ),
      },
    ],
    []
  );

  const ledgerCsvCols = useMemo(
    () => [
      { key: 'code', header: 'Code' },
      { key: 'name', header: 'Product Name' },
      { key: 'category', header: 'Category' },
      { key: 'subcategory', header: 'Subcategory' },
      { key: 'uom', header: 'UOM' },
      { key: 'hsnCode', header: 'HSN' },
      { key: 'prodInQty', header: 'Prod IN' },
      { key: 'invOutQty', header: 'Invoice OUT' },
      { key: 'waitingQty', header: 'Waiting Qty' },
      { key: 'currentStock', header: 'Closing Stock' },
      { key: 'availStock', header: 'Net Available' },
      { key: 'unitCost', header: 'FIFO Unit Cost' },
      { key: 'costVal', header: 'Closing Cost Value' },
      { key: 'salePrice', header: 'Sale Price' },
      { key: 'gstPct', header: 'GST %' },
      { key: 'stockExclGst', header: 'Closing Without GST' },
      { key: 'stockGstAmt', header: 'Closing GST Amt' },
      { key: 'stockInclGst', header: 'Closing With GST' },
      { key: 'prodExclGst', header: 'Prod IN Without GST' },
      { key: 'prodGstAmt', header: 'Prod IN GST Amt' },
      { key: 'prodInclGst', header: 'Prod IN With GST' },
      { key: 'status', header: 'Status' },
    ],
    []
  );

  const categoryCols = useMemo(
    () => [
      { key: 'name', header: 'Category', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'status', header: 'Status' },
      { key: 'subcategoryCount', header: 'Subcats', align: 'right', sortValue: (r) => r.subcategoryCount },
      { key: 'productsCount', header: 'SKUs', align: 'right', sortValue: (r) => r.productsCount },
      { key: 'prodInQty', header: 'Prod IN', align: 'right', sortValue: (r) => r.prodInQty, render: (r) => fmtQty(r.prodInQty, 2) },
      { key: 'invOutQty', header: 'Inv OUT', align: 'right', sortValue: (r) => r.invOutQty, render: (r) => fmtQty(r.invOutQty, 2) },
      { key: 'waitingQty', header: 'Waiting', align: 'right', sortValue: (r) => r.waitingQty, render: (r) => fmtQty(r.waitingQty, 2) },
      { key: 'closingStock', header: 'Closing Stock', align: 'right', sortValue: (r) => r.closingStock, render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.closingStock, 2)}</span> },
      { key: 'costVal', header: 'FIFO Cost', align: 'right', sortValue: (r) => r.costVal, render: (r) => fmtInr(r.costVal) },
      { key: 'stockExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.stockExclGst, render: (r) => fmtInr(r.stockExclGst) },
      { key: 'stockGstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.stockGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.stockGstAmt)}</span> },
      { key: 'stockInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.stockInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.stockInclGst)}</span> },
    ],
    []
  );

  const subcategoryCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Subcategory', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'category', header: 'Parent Category' },
      { key: 'defaultUom', header: 'UOM' },
      { key: 'hsnCode', header: 'HSN' },
      { key: 'productsCount', header: 'SKUs', align: 'right', sortValue: (r) => r.productsCount },
      { key: 'prodInQty', header: 'Prod IN', align: 'right', sortValue: (r) => r.prodInQty, render: (r) => fmtQty(r.prodInQty, 2) },
      { key: 'closingStock', header: 'Closing Stock', align: 'right', sortValue: (r) => r.closingStock, render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.closingStock, 2)}</span> },
      { key: 'costVal', header: 'FIFO Cost', align: 'right', sortValue: (r) => r.costVal, render: (r) => fmtInr(r.costVal) },
      { key: 'stockExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.stockExclGst, render: (r) => fmtInr(r.stockExclGst) },
      { key: 'stockGstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.stockGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.stockGstAmt)}</span> },
      { key: 'stockInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.stockInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.stockInclGst)}</span> },
    ],
    []
  );

  const customerOrderCols = useMemo(
    () => [
      { key: 'docNo', header: 'Doc No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{r.docNo}</span> },
      {
        key: 'classification',
        header: 'Stage',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${STATUS_BADGE_MAP[r.classification] || ''}`}>
            {formatOrderClassificationLabel(r.classification)}
          </span>
        ),
      },
      { key: 'customerName', header: 'Customer', render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.customerName}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'status', header: 'Order Status' },
      { key: 'productQty', header: 'Prod Qty', align: 'right', sortValue: (r) => r.productQty, render: (r) => fmtQty(r.productQty, 2) },
      { key: 'withoutGst', header: 'Without GST', align: 'right', sortValue: (r) => r.withoutGst, render: (r) => fmtInr(r.withoutGst) },
      { key: 'freight', header: 'Freight', align: 'right', sortValue: (r) => r.freight, render: (r) => fmtInr(r.freight) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
      { key: 'balance', header: 'Balance', align: 'right', sortValue: (r) => r.balance, render: (r) => <span className={r.balance > 0 ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.balance)}</span> },
    ],
    []
  );

  const invoiceLineCols = useMemo(
    () => [
      { key: 'docNo', header: 'Invoice No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{r.docNo}</span> },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'customerName', header: 'Customer' },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'qty', header: 'Qty', align: 'right', sortValue: (r) => r.qty, render: (r) => `${fmtQty(r.qty, 2)} ${r.uom}` },
      { key: 'rate', header: 'Rate', align: 'right', sortValue: (r) => r.rate, render: (r) => fmtInr(r.rate) },
      { key: 'fifoCost', header: 'FIFO Cost', align: 'right', sortValue: (r) => r.fifoCost, render: (r) => fmtInr(r.fifoCost) },
      { key: 'withoutGst', header: 'Without GST', align: 'right', sortValue: (r) => r.withoutGst, render: (r) => fmtInr(r.withoutGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)} ({r.gstPct}%)</span> },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
    ],
    []
  );

  const waitingLineCols = useMemo(
    () => [
      { key: 'docNo', header: 'Doc No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">{r.docNo}</span> },
      { key: 'type', header: 'Type', nowrap: true },
      { key: 'customerName', header: 'Customer' },
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'qty', header: 'Wait Qty', align: 'right', sortValue: (r) => r.qty, render: (r) => `${fmtQty(r.qty, 2)} ${r.uom}` },
      { key: 'rate', header: 'Rate', align: 'right', sortValue: (r) => r.rate, render: (r) => fmtInr(r.rate) },
      { key: 'withoutGst', header: 'Without GST', align: 'right', sortValue: (r) => r.withoutGst, render: (r) => fmtInr(r.withoutGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withGst', header: 'With GST', align: 'right', sortValue: (r) => r.withGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withGst)}</span> },
    ],
    []
  );

  const dayOutputCols = useMemo(
    () => [
      { key: 'prodNo', header: 'Prod No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{r.prodNo}</span> },
      { key: 'dayLabel', header: 'Day / Seq', nowrap: true, render: (r) => `${r.dayLabel} #${r.seq}` },
      { key: 'productionDate', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.productionDate) },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      {
        key: 'name',
        header: 'Product & Batch No',
        render: (r) => (
          <div className="min-w-[140px] max-w-[240px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
            <div className="truncate text-[10px] font-mono text-slate-400" title={r.productBatchNo}>{r.productBatchNo}</div>
          </div>
        ),
      },
      { key: 'goodYield', header: 'Good Yield', align: 'right', sortValue: (r) => r.goodYield, render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.goodYield, 2)} {r.uom}</span> },
      { key: 'unitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => r.unitCost, render: (r) => fmtInr(r.unitCost) },
      { key: 'totalCost', header: 'Total Cost', align: 'right', sortValue: (r) => r.totalCost, render: (r) => fmtInr(r.totalCost) },
      { key: 'saleExclGst', header: 'Sale Excl GST', align: 'right', sortValue: (r) => r.saleExclGst, render: (r) => fmtInr(r.saleExclGst) },
      { key: 'saleGstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.saleGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.saleGstAmt)}</span> },
      { key: 'saleInclGst', header: 'Sale With GST', align: 'right', sortValue: (r) => r.saleInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.saleInclGst)}</span> },
    ],
    []
  );

  const batchSummaryCols = useMemo(
    () => [
      { key: 'prodNo', header: 'Prod No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{r.prodNo}</span> },
      { key: 'type', header: 'Type' },
      { key: 'status', header: 'Status' },
      { key: 'qcStatus', header: 'QC' },
      { key: 'productionDate', header: 'Prod Date', nowrap: true, render: (r) => fmtDateISO(r.productionDate) },
      { key: 'goodQty', header: 'Good Qty', align: 'right', sortValue: (r) => r.goodQty, render: (r) => fmtQty(r.goodQty, 2) },
      { key: 'subTotalRm', header: 'RM Sub Total', align: 'right', sortValue: (r) => r.subTotalRm, render: (r) => fmtInr(r.subTotalRm) },
      { key: 'conversionCost', header: 'Labour+EB+OH', align: 'right', sortValue: (r) => r.conversionCost, render: (r) => fmtInr(r.conversionCost) },
      { key: 'grandTotal', header: 'Grand Total', align: 'right', sortValue: (r) => r.grandTotal, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.grandTotal)}</span> },
      { key: 'unitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => r.unitCost, render: (r) => fmtInr(r.unitCost) },
    ],
    []
  );

  const stockLotCols = useMemo(
    () => [
      { key: 'productBatchNo', header: 'Batch No', render: (r) => <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{r.productBatchNo}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      { key: 'name', header: 'Product', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'initialQty', header: 'Init Qty', align: 'right', sortValue: (r) => r.initialQty, render: (r) => fmtQty(r.initialQty, 2) },
      { key: 'remainingQty', header: 'Rem Qty', align: 'right', sortValue: (r) => r.remainingQty, render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.remainingQty, 2)}</span> },
      { key: 'unitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => r.unitCost, render: (r) => fmtInr(r.unitCost) },
      { key: 'remExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.remExclGst, render: (r) => fmtInr(r.remExclGst) },
      { key: 'remGstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.remGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.remGstAmt)}</span> },
      { key: 'remInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.remInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.remInclGst)}</span> },
      { key: 'expiryDate', header: 'Expiry', nowrap: true, render: (r) => fmtDateISO(r.expiryDate) },
    ],
    []
  );

  const lowStockCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      {
        key: 'name',
        header: 'Product',
        render: (r) => (
          <div className="min-w-[140px] max-w-[220px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
            <div className="truncate text-[10px] text-slate-400">{r.category} · {r.subcategory}</div>
          </div>
        ),
      },
      { key: 'currentStock', header: 'Current Stock', align: 'right', sortValue: (r) => r.currentStock, render: (r) => `${fmtQty(r.currentStock, 2)} ${r.uom}` },
      { key: 'minLevel', header: 'Min / Reorder', align: 'right', sortValue: (r) => r.reorderPoint, render: (r) => `${r.minLevel} / ${r.reorderPoint}` },
      { key: 'shortfallToReorder', header: 'Shortfall', align: 'right', sortValue: (r) => r.shortfallToReorder, render: (r) => <span className="font-bold text-rose-600 dark:text-rose-400">{fmtQty(r.shortfallToReorder, 2)}</span> },
      { key: 'valExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.valExclGst, render: (r) => fmtInr(r.valExclGst) },
      { key: 'gstAmt', header: 'GST Amt', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'valInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.valInclGst, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.valInclGst)}</span> },
      {
        key: 'status',
        header: 'Alert',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${STATUS_BADGE_MAP[r.status] || ''}`}>
            {r.status}
          </span>
        ),
      },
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

  const quickSetupTiles = [
    {
      label: 'Product Categories',
      value: `${s.categoryCount || 0} categories`,
      to: '/setup/product-category',
      Icon: Tag,
      iconCls: 'text-indigo-500',
      hoverCls: 'hover:bg-indigo-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Subcategories',
      value: `${s.subcategoryCount || 0} subcats`,
      to: '/setup/product-category?tab=subcategories',
      Icon: Layers,
      iconCls: 'text-violet-500',
      hoverCls: 'hover:bg-violet-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Setup Products',
      value: `${s.totalProducts || 0} (${s.stockedCount}/${s.zeroStockCount})`,
      to: '/setup/product',
      Icon: Package,
      iconCls: 'text-blue-500',
      hoverCls: 'hover:bg-blue-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Prod Batches / Lots',
      value: `${s.prodBatchesCount} batches · ${s.stockLotsCount} lots`,
      to: '/production/standard',
      Icon: Factory,
      iconCls: 'text-cyan-500',
      hoverCls: 'hover:bg-cyan-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Adj / Waste / Ret',
      value: `${s.adjustmentsCount}/${s.wastagesCount}/${s.salesReturnsCount} rows`,
      to: '/products/stock-adjustment/list',
      Icon: ShieldAlert,
      iconCls: 'text-rose-500',
      hoverCls: 'hover:bg-rose-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Invoice Billing',
      value: `${s.invoiceDocsCount} inv (${fmtInr(s.invoiceOutBalance)})`,
      to: '/sales/list?type=Invoice',
      Icon: FileText,
      iconCls: 'text-emerald-500',
      hoverCls: 'hover:bg-emerald-50/50 dark:hover:bg-slate-800',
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
            className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-blue-600 via-indigo-500 to-orange-500"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-xs">
                <Package className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span>{companyName}</span>
                  </span>
                  <span className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {model?.periodLabel} · {fmtDateISO(model?.snapshotTimestamp)} · Finished Products Only
                  </span>
                </div>
                <h1 className="line-clamp-2 sm:truncate text-xs font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  Finished Products Valuation, GST, Production &amp; Sales Audit Report
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
              <nav aria-label="Product report sections" className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap lg:pb-0">
                {NAV_SECTIONS.map((nav) => {
                  const isActive = activeNav === nav.id;
                  const isVisited = visitedNavs.has(nav.id);
                  const dynamicLabel =
                    nav.id === 'ledger'
                      ? `${nav.label} (${s.totalProducts || 0})`
                      : nav.id === 'orders'
                        ? `${nav.label} (${s.totalOrdersCount || 0})`
                        : nav.id === 'production'
                          ? `${nav.label} (${s.prodDayOutputsCount || 0})`
                          : nav.id === 'alerts'
                            ? `${nav.label} (${s.lowStockCount || 0})`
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

        {/* SECTION 1 · STOCK, GST & ORDER LIFECYCLE SUMMARY */}
        <AuditSectionCard
          id="summary"
          title="Finished Product Stock, Production, Sales & GST Summary"
          subtitle="All amounts show Without GST, GST Amount, and With GST (Invoices Only for OUT stock). Click any card to open its ERP screen."
          badge={`${s.totalProducts || 0} products`}
          icon={IndianRupee}
        >
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title="Production Stock (IN)"
                primaryValue={fmtQty(s.totalProdInQty, 2)}
                primaryLabel="total qty"
                subText={`${s.prodBatchesCount} batches · ${s.prodDayOutputsCount} day outputs · ${s.stockLotsCount} lots`}
                exclTax={s.prodInExclGst}
                taxAmt={s.prodInGstAmt}
                withTax={s.prodInInclGst}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={ArrowDownCircle}
                redirectLabel="Prod IN"
                extraItems={[
                  {
                    label: 'Output Cost',
                    value: fmtInr(s.prodInCostTotal),
                    valueCls: 'text-blue-700 dark:text-blue-300',
                    hint: 'Sum of production day output cost across all batches',
                  },
                  {
                    label: 'Batches Cost',
                    value: fmtInr(s.batchHeaderGrandTotal),
                    valueCls: 'text-slate-700 dark:text-slate-200',
                    hint: 'Sum of batch header grandTotal (RM + Labour + EB + Overheads)',
                  },
                  {
                    label: 'Lot Gap Qty',
                    value: fmtQty(s.lotDayDiffQty, 2),
                    valueCls: Math.abs(s.lotDayDiffQty) > 0.01 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300',
                    hint: 'Difference between day output yield and sellable stock lots initial qty',
                  },
                ]}
                onClick={() => navigate('/products/stock/in-out?period=all&movement=IN_ONLY')}
              />
              <TaxBreakdownKpiCard
                title="Invoice Sales (OUT Only)"
                primaryValue={fmtQty(s.invoiceOutQty, 2)}
                primaryLabel={`${s.invoiceDocsCount} invoice(s)`}
                subText="Finalized Invoices/POS only (excludes QT & SO)"
                exclTax={s.invoiceOutExclGst}
                taxAmt={s.invoiceOutGstAmt}
                withTax={s.invoiceOutWithGst}
                fmtInrFn={fmtInr}
                tone="orange"
                icon={ArrowUpCircle}
                redirectLabel="Inv OUT"
                extraItems={[
                  {
                    label: 'FIFO Cost',
                    value: fmtInr(s.invoiceOutFifoCost),
                    valueCls: 'text-orange-700 dark:text-orange-300',
                    hint: 'FIFO batch/lot production cost for invoiced units',
                  },
                  {
                    label: 'Paid',
                    value: fmtInr(s.invoiceOutPaid),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Balance',
                    value: fmtInr(s.invoiceOutBalance),
                    valueCls: s.invoiceOutBalance > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                ]}
                onClick={() => navigate('/products/stock/in-out?period=all&movement=OUT_ONLY')}
              />
              <TaxBreakdownKpiCard
                title="Closing Product Stock"
                primaryValue={fmtQty(s.totalCurrentStock, 2)}
                primaryLabel="live qty"
                subText={`${s.stockedCount} stocked / ${s.zeroStockCount} zero · Drift: ${fmtQty(s.stockDriftQty, 2)}`}
                exclTax={s.closingStockExclGst}
                taxAmt={s.closingStockGstAmt}
                withTax={s.closingStockInclGst}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={Boxes}
                redirectLabel="Product Stock"
                extraItems={[
                  {
                    label: 'FIFO Cost',
                    value: fmtInr(s.closingCostValuation),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Net Avail',
                    value: fmtQty(s.totalAvailableStock, 2),
                    valueCls: 'text-blue-700 dark:text-blue-300',
                    hint: 'Closing stock minus allocated waiting QT/SO pipeline',
                  },
                  {
                    label: 'Margin (Excl)',
                    value: fmtInr(s.grossMarginExclGst),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                    hint: 'Potential gross margin (Sale Excl GST − FIFO Cost)',
                  },
                ]}
                onClick={() => navigate('/products/stock/in-out?period=all')}
              />
              <TaxBreakdownKpiCard
                title={`Waiting Pipeline (${s.waitingCount || 0} Docs)`}
                primaryValue={fmtQty(s.waitingQtyTotal, 2)}
                primaryLabel="waiting qty"
                subText={`${s.waitingSoCount} SOs (${fmtQty(s.waitingSoQty, 0)}) + ${s.waitingQtCount} QTs (${fmtQty(s.waitingQtQty, 0)})`}
                exclTax={s.waitingExclGst}
                taxAmt={s.waitingGstAmt}
                withTax={s.waitingWithGst}
                fmtInrFn={fmtInr}
                tone="indigo"
                icon={Clock}
                redirectLabel="Waiting List"
                extraItems={[
                  {
                    label: 'Freight',
                    value: fmtInr(s.waitingFreight),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                  },
                  {
                    label: 'Shortfall',
                    value: fmtQty(s.totalShortfallQty, 2),
                    valueCls: s.totalShortfallQty > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Round Off',
                    value: fmtSignedInr(s.waitingRoundOff),
                    valueCls: 'text-amber-700 dark:text-amber-300',
                  },
                ]}
                onClick={() => navigate('/products/stock/in-out?period=all&movement=WAITING_LIST')}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title={`Waiting Sales Orders (${s.waitingSoCount || 0} SOs)`}
                primaryValue={fmtInr(s.waitingSoWithGst)}
                primaryLabel={`${fmtQty(s.waitingSoQty, 0)} qty`}
                subText={`Freight: ${fmtInr(s.waitingSoFreight)} · Round: ${fmtSignedInr(s.waitingSoRoundOff)}`}
                exclTax={s.waitingSoExclGst}
                taxAmt={s.waitingSoGstAmt}
                withTax={s.waitingSoWithGst}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={FileSpreadsheet}
                redirectLabel="Sales Orders"
                onClick={() => navigate('/sales/list?type=Sales+Order')}
              />
              <TaxBreakdownKpiCard
                title={`Waiting Quotations (${s.waitingQtCount || 0} QTs)`}
                primaryValue={fmtInr(s.waitingQtWithGst)}
                primaryLabel={`${fmtQty(s.waitingQtQty, 0)} qty`}
                subText={`Freight: ${fmtInr(s.waitingQtFreight)} · Round: ${fmtSignedInr(s.waitingQtRoundOff)}`}
                exclTax={s.waitingQtExclGst}
                taxAmt={s.waitingQtGstAmt}
                withTax={s.waitingQtWithGst}
                fmtInrFn={fmtInr}
                tone="orange"
                icon={FileText}
                redirectLabel="Quotations"
                onClick={() => navigate('/sales/list?type=Quotation')}
              />
              <TaxBreakdownKpiCard
                title={`Low & Critical Stock (${s.lowStockCount || 0})`}
                primaryValue={fmtQty(s.lowStockTotalQty, 2)}
                primaryLabel={`${s.criticalAlertsCount} Crit · ${s.lowAlertsCount} Low`}
                subText="Click to inspect /products/low-stock"
                exclTax={s.lowStockExclGst}
                taxAmt={s.lowStockGstAmt}
                withTax={s.lowStockInclGst}
                fmtInrFn={fmtInr}
                tone={s.lowStockCount > 0 ? 'rose' : 'emerald'}
                icon={ShieldAlert}
                redirectLabel="Low Stock"
                onClick={() => navigate('/products/low-stock')}
              />

              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-800/40">
                {quickSetupTiles.map(({ label, value, to, Icon: TileIcon, iconCls, hoverCls }) => (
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
          </div>
        </AuditSectionCard>

        {/* SECTION 2 · TOP ORDERED & TOP PRODUCTION PRODUCTS */}
        {showTables ? (
          <>
            <AuditSectionCard
              id="rankings"
          title="Top Ordered Products & Top Production Products"
          subtitle="Deduplicated active customer orders (Invoice OUT + Waiting SO/QT) vs finished goods produced. Click any row to open its Stock History."
          badge={`${model?.topOrdered?.length || 0} ordered · ${model?.topProduction?.length || 0} produced`}
          icon={TrendingUp}
          onBackToTop={() => scrollToSection('top')}
        >
          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Top Ordered Products ({model?.topOrdered?.length || 0} SKUs across Active Invoices, SO &amp; QT)
                </h3>
              </div>
              <ReportDataTable
                rows={model?.topOrdered || []}
                columns={topOrderedCols}
                searchFields={(r) => [r.code, r.name, r.category, r.subcategory, r.docsLabel]}
                searchPlaceholder="Search ordered product or doc..."
                stickyFirstCol
                onRowClick={openProductHistory}
                initialSortKey="rank"
                initialSortDir="asc"
                csvFileName="top-ordered-finished-products.csv"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Factory className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Top Production Products ({model?.topProduction?.length || 0} Produced SKUs ranked by Production IN Qty)
                </h3>
              </div>
              <ReportDataTable
                rows={model?.topProduction || []}
                columns={topProductionCols}
                searchFields={(r) => [r.code, r.name, r.category, r.subcategory]}
                searchPlaceholder="Search produced product..."
                stickyFirstCol
                onRowClick={openProductHistory}
                initialSortKey="rank"
                initialSortDir="asc"
                csvFileName="top-production-finished-products.csv"
              />
            </div>
          </div>
        </AuditSectionCard>

        {/* SECTION 3 · COMPLETE PRODUCT LEDGER + CATEGORIES + SUBCATEGORIES */}
        <AuditSectionCard
          id="ledger"
          title="Finished Product Master, Categories, Subcategories & IN-OUT Ledger"
          subtitle="Click any product row to open its Stock History Drawer in /products/stock/in-out."
          badge={`${s.totalProducts || 0} products`}
          icon={FileSpreadsheet}
          onBackToTop={() => scrollToSection('top')}
        >
          <div className="mb-2.5 flex flex-wrap gap-1.5 text-[10.5px] sm:text-[11px]">
            {[
              `Closing Excl GST: ${fmtInr(s.closingStockExclGst)} · GST: ${fmtInr(s.closingStockGstAmt)} · With GST: ${fmtInr(s.closingStockInclGst)}`,
              `Prod IN Excl GST: ${fmtInr(s.prodInExclGst)} · GST: ${fmtInr(s.prodInGstAmt)} · With GST: ${fmtInr(s.prodInInclGst)}`,
              `Reconciliation: ${fmtQty(s.totalProdInQty, 2)} IN − ${fmtQty(s.invoiceOutQty, 2)} Inv OUT = ${fmtQty(s.totalCurrentStock, 2)} (Drift: ${fmtQty(s.stockDriftQty, 2)})`,
            ].map((pill) => (
              <span
                key={pill}
                className="max-w-full break-words rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold tabular-nums text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300"
              >
                {pill}
              </span>
            ))}
          </div>

          <ReportSubTabBar
            activeKey={ledgerTab}
            onChange={setLedgerTab}
            tabs={[
              { key: 'products', label: 'Finished Products Ledger', count: model?.products?.length || 0 },
              { key: 'categories', label: 'Product Categories', count: model?.categories?.length || 0 },
              { key: 'subcategories', label: 'Product Subcategories', count: model?.subcategories?.length || 0 },
            ]}
          />

          {ledgerTab === 'products' ? (
            <ReportDataTable
              rows={model?.products || []}
              columns={ledgerCols}
              extraCsvColumns={ledgerCsvCols}
              searchFields={(r) => [r.code, r.name, r.category, r.subcategory, r.uom, r.hsnCode]}
              searchPlaceholder="Search code, product name, category..."
              forceSearch
              stickyFirstCol
              onRowClick={openProductHistory}
              filters={[
                { key: 'category', label: 'Categories', options: categoryFilterOpts, getValue: (r) => r.category },
                { key: 'subcategory', label: 'Subcategories', options: subcategoryFilterOpts, getValue: (r) => r.subcategory },
                { key: 'status', label: 'Statuses', options: ['OK', 'Low', 'Critical'], getValue: (r) => r.status },
              ]}
              hideZeroPredicate={(r) => r.currentStock <= 0}
              hideZeroLabel="Hide zero stock"
              dimRowPredicate={(r) => r.currentStock <= 0}
              initialSortKey="code"
              initialSortDir="asc"
              csvFileName="complete-finished-products-gst-ledger.csv"
            />
          ) : ledgerTab === 'categories' ? (
            <ReportDataTable
              rows={model?.categories || []}
              columns={categoryCols}
              searchFields={(r) => [r.name, r.code, r.status]}
              searchPlaceholder="Search category..."
              forceSearch
              onRowClick={() => navigate('/setup/product-category')}
              initialSortKey="stockInclGst"
              initialSortDir="desc"
              csvFileName="product-categories-gst-summary.csv"
            />
          ) : (
            <ReportDataTable
              rows={model?.subcategories || []}
              columns={subcategoryCols}
              searchFields={(r) => [r.code, r.name, r.category, r.hsnCode]}
              searchPlaceholder="Search subcategory..."
              forceSearch
              onRowClick={() => navigate('/setup/product-category?tab=subcategories')}
              initialSortKey="stockInclGst"
              initialSortDir="desc"
              csvFileName="product-subcategories-gst-summary.csv"
            />
          )}
        </AuditSectionCard>

        {/* SECTION 4 · INVOICES (OUT ONLY), CUSTOMER ORDERS & WAITING LINES */}
        <AuditSectionCard
          id="orders"
          title="Invoices (Stock OUT Only), Customer Orders & Waiting Product Lines"
          subtitle="Click any order or invoice line to inspect full billing, GST slabs & payments in /sales/list."
          badge={`${s.totalOrdersCount || 0} orders · ${s.invoiceDocsCount || 0} invoice`}
          icon={FileText}
          onBackToTop={() => scrollToSection('top')}
        >
          <ReportSubTabBar
            activeKey={ordersTab}
            onChange={setOrdersTab}
            tabs={[
              { key: 'all', label: 'All Orders & Invoices', count: model?.customerOrders?.length || 0 },
              { key: 'invoices', label: 'Invoice Sales OUT Lines', count: model?.invoiceLineItems?.length || 0 },
              { key: 'waiting', label: 'Waiting Product Lines (SO/QT)', count: model?.waitingOrderLines?.length || 0 },
            ]}
          />

          {ordersTab === 'all' ? (
            <ReportDataTable
              rows={model?.customerOrders || []}
              columns={customerOrderCols}
              searchFields={(r) => [r.docNo, r.referenceNo, r.customerName, r.type, r.status, formatOrderClassificationLabel(r.classification)]}
              searchPlaceholder="Search doc no, customer, status..."
              forceSearch
              stickyFirstCol
              onRowClick={openOrderDetail}
              filters={[
                { key: 'type', label: 'Types', options: ['Invoice', 'Sales Order', 'Quotation'], getValue: (r) => r.type },
                {
                  key: 'classification',
                  label: 'Stages',
                  options: ['INVOICE_OUT', 'WAITING_SALES_ORDER', 'WAITING_QUOTATION', 'CONVERTED_OR_INVOICED'],
                  getValue: (r) => r.classification,
                },
              ]}
              initialSortKey="date"
              initialSortDir="desc"
              csvFileName="all-product-orders-and-invoices.csv"
            />
          ) : ordersTab === 'invoices' ? (
            <ReportDataTable
              rows={model?.invoiceLineItems || []}
              columns={invoiceLineCols}
              searchFields={(r) => [r.docNo, r.customerName, r.code, r.name]}
              searchPlaceholder="Search invoice line..."
              forceSearch
              stickyFirstCol
              onRowClick={openOrderDetail}
              initialSortKey="date"
              initialSortDir="desc"
              csvFileName="invoice-sales-out-product-lines.csv"
            />
          ) : (
            <ReportDataTable
              rows={model?.waitingOrderLines || []}
              columns={waitingLineCols}
              searchFields={(r) => [r.docNo, r.customerName, r.code, r.name, r.type]}
              searchPlaceholder="Search waiting SO/QT line..."
              forceSearch
              stickyFirstCol
              onRowClick={openOrderDetail}
              filters={[
                { key: 'type', label: 'Types', options: ['Sales Order', 'Quotation'], getValue: (r) => r.type },
              ]}
              initialSortKey="date"
              initialSortDir="desc"
              csvFileName="waiting-orders-product-lines.csv"
            />
          )}
        </AuditSectionCard>

        {/* SECTION 5 · PRODUCTION IN BATCHES, DAY OUTPUTS & STOCK LOTS */}
        <AuditSectionCard
          id="production"
          title="Production IN Batches, Day Outputs & Finished Product Stock Lots"
          subtitle="Click a production batch or day output row to open its Production Batch Report, or a Stock Lot to open product history."
          badge={`${s.prodBatchesCount || 0} batches · ${s.prodDayOutputsCount || 0} outputs`}
          icon={Factory}
          onBackToTop={() => scrollToSection('top')}
        >
          <ReportSubTabBar
            activeKey={prodTab}
            onChange={setProdTab}
            tabs={[
              { key: 'outputs', label: 'Day-Wise Production Outputs', count: model?.productionDayOutputs?.length || 0 },
              { key: 'batches', label: 'Production Batches', count: model?.productionBatches?.length || 0 },
              { key: 'lots', label: 'Finished Product Stock Lots', count: model?.stockLots?.length || 0 },
            ]}
          />

          {prodTab === 'outputs' ? (
            <ReportDataTable
              rows={model?.productionDayOutputs || []}
              columns={dayOutputCols}
              searchFields={(r) => [r.prodNo, r.code, r.name, r.productBatchNo, r.productSerialNo, r.category]}
              searchPlaceholder="Search prod no, batch no, product..."
              forceSearch
              stickyFirstCol
              onRowClick={openBatchReport}
              filters={[
                { key: 'category', label: 'Categories', options: categoryFilterOpts, getValue: (r) => r.category },
              ]}
              initialSortKey="productionDate"
              initialSortDir="desc"
              csvFileName="production-day-wise-outputs.csv"
            />
          ) : prodTab === 'batches' ? (
            <ReportDataTable
              rows={model?.productionBatches || []}
              columns={batchSummaryCols}
              searchFields={(r) => [r.prodNo, r.batchCode, r.status, r.qcStatus]}
              searchPlaceholder="Search production batch..."
              stickyFirstCol
              onRowClick={openBatchReport}
              initialSortKey="productionDate"
              initialSortDir="desc"
              csvFileName="production-batches-summary.csv"
            />
          ) : (
            <ReportDataTable
              rows={model?.stockLots || []}
              columns={stockLotCols}
              searchFields={(r) => [r.productBatchNo, r.productSerialNo, r.code, r.name, r.prodNo]}
              searchPlaceholder="Search stock lot, product..."
              forceSearch
              stickyFirstCol
              onRowClick={openProductHistory}
              initialSortKey="productBatchNo"
              initialSortDir="asc"
              csvFileName="finished-product-stock-lots.csv"
            />
          )}
        </AuditSectionCard>

        {/* SECTION 6 · LOW STOCK ALERTS, ADJUSTMENTS & WASTAGE / RETURNS */}
        <AuditSectionCard
          id="alerts"
          title="Low Stock Alerts, Manual Adjustments & Wastage / Returns"
          subtitle="Click any alert row to open that product's lot & movement history."
          badge={`${s.lowStockCount || 0} alerts · ${s.adjustmentsCount || 0} adj`}
          icon={ShieldAlert}
          onBackToTop={() => scrollToSection('top')}
        >
          <ReportSubTabBar
            activeKey={alertsTab}
            onChange={setAlertsTab}
            tabs={[
              { key: 'low_stock', label: 'Low & Critical Stock Alerts', count: model?.lowStockAlerts?.length || 0 },
              { key: 'adjustments', label: 'Stock Adjustments', count: model?.adjustments?.length || 0 },
              { key: 'wastage', label: 'Wastage & Sales Returns', count: (s.wastagesCount || 0) + (s.salesReturnsCount || 0) },
            ]}
          />

          {alertsTab === 'low_stock' ? (
            <ReportDataTable
              rows={model?.lowStockAlerts || []}
              columns={lowStockCols}
              searchFields={(r) => [r.code, r.name, r.category, r.subcategory, r.status]}
              searchPlaceholder="Search low stock code or name..."
              forceSearch
              stickyFirstCol
              onRowClick={openProductHistory}
              filters={[
                { key: 'status', label: 'Statuses', options: ['Critical', 'Low'], getValue: (r) => r.status },
                { key: 'category', label: 'Categories', options: alertCategoryOpts, getValue: (r) => r.category },
              ]}
              initialSortKey="code"
              initialSortDir="asc"
              csvFileName="low-and-critical-product-stock.csv"
            />
          ) : alertsTab === 'adjustments' ? (
            <ReportDataTable
              rows={model?.adjustments || []}
              columns={[
                { key: 'createdAt', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.createdAt) },
                { key: 'code', header: 'Code', nowrap: true },
                { key: 'name', header: 'Product' },
                { key: 'type', header: 'Type' },
                { key: 'quantity', header: 'Qty', align: 'right', render: (r) => `${fmtQty(r.quantity, 2)} ${r.uom}` },
                { key: 'notes', header: 'Notes' },
                { key: 'createdBy', header: 'By' },
              ]}
              searchFields={(r) => [r.code, r.name, r.type, r.notes, r.createdBy]}
              searchPlaceholder="Search product adjustment..."
              onRowClick={openProductHistory}
              emptyMessage="Zero manual finished product stock adjustments recorded (/products/stock-adjustment/list)."
              csvFileName="product-stock-adjustments.csv"
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Product Wastage Records</span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                    {model?.wastages?.length || 0} records
                  </span>
                </div>
                {model?.wastages?.length ? (
                  <div className="mt-2">
                    <ReportDataTable
                      rows={model.wastages}
                      columns={[
                        { key: 'referenceNo', header: 'Ref' },
                        { key: 'code', header: 'Code' },
                        { key: 'name', header: 'Product' },
                        { key: 'quantity', header: 'Qty', align: 'right' },
                        { key: 'date', header: 'Date', render: (r) => fmtDateISO(r.date) },
                      ]}
                      searchFields={(r) => [r.referenceNo, r.code, r.name]}
                      searchPlaceholder="Search product wastage..."
                      csvFileName="product-wastage.csv"
                    />
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Zero finished product wastage entries recorded.</p>
                )}
              </div>

              <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Sales Returns Restock</span>
                  <button
                    type="button"
                    onClick={() => navigate('/sales/return')}
                    className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-300"
                  >
                    {model?.salesReturns?.length || 0} returns · View
                  </button>
                </div>
                {model?.salesReturns?.length ? (
                  <div className="mt-2">
                    <ReportDataTable
                      rows={model.salesReturns}
                      columns={[
                        { key: 'returnNo', header: 'Return No' },
                        { key: 'orderNo', header: 'Order No' },
                        { key: 'customerName', header: 'Customer' },
                        { key: 'totalAmount', header: 'Amount', align: 'right', render: (r) => fmtInr(r.totalAmount) },
                      ]}
                      searchFields={(r) => [r.returnNo, r.orderNo, r.customerName]}
                      searchPlaceholder="Search sales return..."
                      csvFileName="sales-returns.csv"
                    />
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Zero sales returns recorded (/sales/return).</p>
                )}
              </div>
            </div>
          )}
        </AuditSectionCard>
          </>
        ) : null}

        {/* SECTION 7 · 9 INTERACTIVE COMPARISON & 3-MODE CHARTS (BAR | AREA | PIE) */}
        {showCharts ? (
          <AuditSectionCard
            id="charts"
          title="Comparison & Visual Analytics (Bar · Area · Pie)"
          subtitle="Toggle any chart individually or switch all 9 product charts together between Bar, Area, and Pie."
          badge="9 charts"
          icon={BarChart3}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <span className="hidden sm:inline px-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                All:
              </span>
              {[
                { type: 'bar', label: 'Bar', Icon: BarChart2 },
                { type: 'area', label: 'Area', Icon: TrendingUp },
                { type: 'pie', label: 'Pie', Icon: PieIcon },
              ].map(({ type, label, Icon: BIcon }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => triggerAllCharts(type)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    globalChartSwitch.type === type && globalChartSwitch.seq > 0
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <BIcon className="h-3 w-3" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <ChartWithTableCard
              className="lg:col-span-2"
              title="1. Finished Product Lifecycle Tax Comparison (Without GST · GST · With GST)"
              subtitle="Production IN, Closing Stock, Waiting Pipeline (SO/QT), and Finalized Invoice Sales (OUT) side-by-side."
              data={model?.charts?.lifecycleTaxComparison || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Stage' },
                { key: 'qty', header: 'Qty', align: 'right', render: (r) => fmtQty(r.qty, 2) },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amount', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="2. Closing Stock & GST Value by Product Category"
              subtitle="Category holdings split by Without GST, GST Amount, and With GST."
              data={model?.charts?.categoryValueComparison || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Category' },
                { key: 'closingStock', header: 'Qty', align: 'right', render: (r) => fmtQty(r.closingStock, 2) },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="3. Top 12 Products by Closing Stock Valuation"
              subtitle="Without GST, GST Amount, and With GST compared per finished product."
              data={model?.charts?.topProductsByStockValue || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Product' },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="4. Top 10 Ordered Products Valuation"
              subtitle="Active Invoice OUT + Waiting SO/QT demand Without GST, GST & With GST."
              data={model?.charts?.topOrderedChart || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.indigo },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Product' },
                { key: 'orderedQty', header: 'Ordered', align: 'right', render: (r) => fmtQty(r.orderedQty, 2) },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="5. Top 10 Produced Products (Volume & Sale Value)"
              subtitle="Produced IN qty and resulting sale valuation across top finished goods."
              data={model?.charts?.topProductionChart || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.cyan },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.blue },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Product' },
                { key: 'producedQty', header: 'Prod IN', align: 'right', render: (r) => fmtQty(r.producedQty, 2) },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="6. Subcategory Valuation Comparison (Top 12)"
              subtitle="Subcategory closing value split into Without GST, GST Amount & With GST."
              data={model?.charts?.subcategoryValueComparison || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Subcategory' },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="7. Stock Health Count by Product Category"
              subtitle="OK vs Low vs Critical SKU counts across product categories."
              data={model?.charts?.stockHealthByCategory || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="okCount"
              series={[
                { key: 'okCount', label: 'OK', stackId: 'health', color: REPORT_CHART_COLORS.emerald },
                { key: 'lowCount', label: 'Low', stackId: 'health', color: REPORT_CHART_COLORS.amber },
                { key: 'critCount', label: 'Critical', stackId: 'health', color: REPORT_CHART_COLORS.rose },
              ]}
              valueFormatter={(v) => `${v} SKUs`}
              tableColumns={[
                { key: 'name', header: 'Category' },
                { key: 'okCount', header: 'OK', align: 'right' },
                { key: 'lowCount', header: 'Low', align: 'right' },
                { key: 'critCount', header: 'Critical', align: 'right' },
                { key: 'totalSkus', header: 'Total', align: 'right' },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="8. Customer Orders & Quotations by Document Stage"
              subtitle="Invoice Sales OUT vs Waiting SO vs Waiting QT vs Converted Quotations/SOs."
              data={model?.charts?.ordersByDocClassification || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.indigo },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'Document Stage' },
                { key: 'docs', header: 'Docs', align: 'right' },
                { key: 'qty', header: 'Prod Qty', align: 'right', render: (r) => fmtQty(r.qty, 2) },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="9. Closing Stock Value by GST Slab"
              subtitle="Distribution of product stock across 0%, 5%, and 18% GST configurations."
              data={model?.charts?.gstSlabDistribution || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={formatCompactInrAxis}
              tableColumns={[
                { key: 'name', header: 'GST Slab' },
                { key: 'skuCount', header: 'SKUs', align: 'right' },
                { key: 'stockedSkus', header: 'In Stock', align: 'right' },
                { key: 'exclTax', header: 'Without GST', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Amt', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With GST', align: 'right', render: (r) => fmtInr(r.withTax) },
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
