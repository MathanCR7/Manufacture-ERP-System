import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  ArrowUpRight,
  BarChart2,
  BarChart3,
  Boxes,
  Check,
  CreditCard,
  Database,
  FileSpreadsheet,
  IndianRupee,
  Layers,
  PieChart as PieIcon,
  ShieldAlert,
  ShoppingCart,
  Tag,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import {
  buildRawMaterialsAuditModel,
  fmtDateISO,
  fmtInr,
  fmtQty,
  fmtSignedInr,
  REPORT_CHART_COLORS,
} from '@/utils/rawMaterialsReportUtils';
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
    label: 'Top 10 Movers',
    dotCls: 'bg-emerald-500',
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 's4',
    label: 'Full Ledger',
    dotCls: 'bg-indigo-500',
    activeCls: 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'charts',
    label: 'Analytics & Comparison',
    dotCls: 'bg-orange-500',
    activeCls: 'bg-gradient-to-r from-orange-500 to-amber-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
  },
];

/**
 * Tracks the ERP application's global Light/Dark mode on <html>
 * so Recharts SVG axes and tooltips switch cleanly alongside Tailwind `dark:`.
 */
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

function formatInrAxis(v, compact = false) {
  const num = Number(v || 0);
  if (!compact) return fmtInr(num);
  if (Math.abs(num) >= 100000) return `₹${(num / 100000).toFixed(1)}L`;
  if (Math.abs(num) >= 1000) return `₹${(num / 1000).toFixed(0)}k`;
  return `₹${num}`;
}

export default function RawMaterialsReportsPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';
  const topRef = useRef(null);
  const isDark = useGlobalDarkMode();

  const openMaterialById = useCallback(
    (row) => {
      if (!row?.id && !row?.code) return;
      const params = new URLSearchParams();
      if (row.id) params.set('materialId', row.id);
      if (row.code && row.code !== '—') params.set('code', row.code);
      params.set('openHistory', 'true');
      navigate(`/rm/stock?${params.toString()}`);
    },
    [navigate]
  );

  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState([]);
  const [rawPayloads, setRawPayloads] = useState(null);
  const [activeNav, setActiveNav] = useState('summary');
  const [visitedNavs, setVisitedNavs] = useState(() => new Set(['summary']));
  const [globalChartSwitch, setGlobalChartSwitch] = useState({ type: 'bar', seq: 0 });
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const pendingScrollRef = useRef(null);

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
      if ((id === 'rankings' || id === 's4') && !showTables) {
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
        const el = document.getElementById(id);
        if (el) el.scrollIntoView({ behavior, block: 'start' });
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

  // Highlight active & visited nav pills as the user scrolls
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

    const loadAllFeeds = async () => {
      const endpoints = [
        { key: 'invDash', url: '/dashboard/inventory', params: { period: 'all_time' } },
        { key: 'purchaseOrders', url: '/rm/po' },
        { key: 'rmStock', url: '/rm-stock' },
        { key: 'rmInOut', url: '/rm-stock/in-out', params: { period: 'all' } },
        { key: 'rmFefo', url: '/rm-stock/fefo', params: { status: 'ALL' } },
        { key: 'rmAdjustments', url: '/rm-stock-adjustment' },
        { key: 'rmCategories', url: '/item-setup/rm-category' },
        { key: 'setupRawMaterials', url: '/item-setup/raw-material' },
      ];

      const settled = await Promise.allSettled(
        endpoints.map((ep) => api.get(ep.url, ep.params ? { params: ep.params } : undefined))
      );

      if (cancelled) return;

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

      setRawPayloads(nextPayloads);
      setLoadErrors(errs);
      setLoading(false);
    };

    loadAllFeeds();
    return () => {
      cancelled = true;
    };
  }, []);

  const model = useMemo(() => {
    if (!rawPayloads) return null;
    return buildRawMaterialsAuditModel(rawPayloads);
  }, [rawPayloads]);

  const categories = useMemo(() => {
    if (!model) return [];
    return [...new Set(model.ledgerRows.map((r) => r.category).filter(Boolean))].sort();
  }, [model]);

  const topPurchasedCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-400">{r.rank}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{r.code}</span> },
      {
        key: 'name',
        header: 'Raw Material',
        render: (r) => (
          <div className="max-w-[260px] truncate font-medium text-slate-900 dark:text-slate-100" title={`${r.name} (${r.category})`}>
            {r.name}
          </div>
        ),
      },
      {
        key: 'inQty',
        header: 'Purchased (IN)',
        align: 'right',
        sortValue: (r) => r.inQty,
        render: (r) => (
          <span className="font-semibold text-blue-700 dark:text-blue-300">
            {fmtQty(r.inQty, 4)} <span className="text-[10px] font-normal text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.inQty} ${r.uom}`,
      },
      {
        key: 'masterStock',
        header: 'Current Stock',
        align: 'right',
        sortValue: (r) => r.masterStock,
        render: (r) => (
          <span>
            {fmtQty(r.masterStock, 4)} <span className="text-[10px] text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.masterStock} ${r.uom}`,
      },
      { key: 'inValExclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.inValExclTax, render: (r) => fmtInr(r.inValExclTax) },
      { key: 'inTaxAmt', header: 'Tax (GST)', align: 'right', sortValue: (r) => r.inTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.inTaxAmt)}</span> },
      { key: 'inValInclTax', header: 'With Tax', align: 'right', sortValue: (r) => r.inValInclTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.inValInclTax)}</span> },
    ],
    []
  );

  const topUsedCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="font-semibold text-slate-400">{r.rank}</span> },
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{r.code}</span> },
      {
        key: 'name',
        header: 'Raw Material',
        render: (r) => (
          <div className="max-w-[260px] truncate font-medium text-slate-900 dark:text-slate-100" title={`${r.name} (${r.category})`}>
            {r.name}
          </div>
        ),
      },
      {
        key: 'productionUsedQty',
        header: 'Prod Used',
        align: 'right',
        sortValue: (r) => r.productionUsedQty,
        render: (r) => (
          <span className="font-semibold text-orange-700 dark:text-orange-300">
            {fmtQty(r.productionUsedQty, 4)} <span className="text-[10px] font-normal text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.productionUsedQty} ${r.uom}`,
      },
      {
        key: 'masterStock',
        header: 'Current Stock',
        align: 'right',
        sortValue: (r) => r.masterStock,
        render: (r) => (
          <span>
            {fmtQty(r.masterStock, 4)} <span className="text-[10px] text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.masterStock} ${r.uom}`,
      },
      { key: 'prodValExclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.prodValExclTax, render: (r) => fmtInr(r.prodValExclTax) },
      { key: 'prodTaxAmt', header: 'Tax (GST)', align: 'right', sortValue: (r) => r.prodTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.prodTaxAmt)}</span> },
      { key: 'prodValInclTax', header: 'With Tax', align: 'right', sortValue: (r) => r.prodValInclTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.prodValInclTax)}</span> },
    ],
    []
  );

  // Streamlined 11-column desktop layout (fits screen cleanly with zero overflow while preserving all CSV fields)
  const ledgerCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
      {
        key: 'name',
        header: 'Raw Material',
        render: (r) => (
          <div className="min-w-[150px] max-w-[220px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>
              {r.name}
            </div>
            <div className="truncate text-[10px] text-slate-400">
              {r.category} · {r.uom}{r.altUomLabel !== '—' ? ` · ${r.altUomLabel}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'inQty',
        header: 'IN Qty',
        align: 'right',
        sortValue: (r) => r.inQty,
        render: (r) => fmtQty(r.inQty, 4),
      },
      {
        key: 'outQty',
        header: 'OUT Qty',
        align: 'right',
        sortValue: (r) => r.outQty,
        render: (r) => fmtQty(r.outQty, 4),
      },
      {
        key: 'masterStock',
        header: 'Closing Stock',
        align: 'right',
        sortValue: (r) => r.masterStock,
        render: (r) => (
          <span className={`font-bold ${r.masterStock > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400'}`}>
            {fmtQty(r.masterStock, 4)}
          </span>
        ),
      },
      {
        key: 'rateWithTax',
        header: 'Rate (Excl / Tax / Incl)',
        align: 'right',
        sortValue: (r) => r.rateWithTax,
        render: (r) => (
          <div className="leading-tight">
            <div className="font-semibold text-slate-800 dark:text-slate-200">{fmtInr(r.rateWithTax)}</div>
            <div className="text-[10px] text-slate-400">
              {fmtInr(r.rateWithoutTax)} + {fmtInr(r.rateTax)}
            </div>
          </div>
        ),
      },
      {
        key: 'inValInclTax',
        header: 'IN Amt (Excl / Tax / Incl)',
        align: 'right',
        sortValue: (r) => r.inValInclTax,
        render: (r) => (
          <div className="leading-tight">
            <div className="font-semibold text-blue-700 dark:text-blue-300">{fmtInr(r.inValInclTax)}</div>
            <div className="text-[10px] text-slate-400">
              {fmtInr(r.inValExclTax)} + {fmtInr(r.inTaxAmt)}
            </div>
          </div>
        ),
      },
      { key: 'valExclTax', header: 'Stock Without Tax', align: 'right', sortValue: (r) => r.valExclTax, render: (r) => fmtInr(r.valExclTax) },
      { key: 'taxAmt', header: 'Stock Tax', align: 'right', sortValue: (r) => r.taxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.taxAmt)}</span> },
      { key: 'valInclTax', header: 'Stock With Tax', align: 'right', sortValue: (r) => r.valInclTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.valInclTax)}</span> },
      { key: 'txnCount', header: 'Txns', align: 'right', sortValue: (r) => r.txnCount },
    ],
    []
  );

  const ledgerCsvCols = useMemo(
    () => [
      { key: 'code', header: 'Code' },
      { key: 'name', header: 'Raw Material' },
      { key: 'category', header: 'Category' },
      { key: 'uom', header: 'UOM' },
      { key: 'altUomLabel', header: 'Alt UOM' },
      { key: 'inQty', header: 'IN Qty' },
      { key: 'outQty', header: 'OUT Qty' },
      { key: 'masterStock', header: 'Closing Stock' },
      { key: 'rateWithoutTax', header: 'Rate Without Tax' },
      { key: 'rateTax', header: 'Rate Tax' },
      { key: 'rateWithTax', header: 'Rate With Tax' },
      { key: 'inValExclTax', header: 'IN Without Tax' },
      { key: 'inTaxAmt', header: 'IN Tax' },
      { key: 'inValInclTax', header: 'IN With Tax' },
      { key: 'valExclTax', header: 'Stock Without Tax' },
      { key: 'taxAmt', header: 'Stock Tax' },
      { key: 'valInclTax', header: 'Stock With Tax' },
      { key: 'txnCount', header: 'Txns' },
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

  const c = model?.cards || {};
  const triggerAllCharts = (type) => {
    setShowCharts(true);
    setGlobalChartSwitch((prev) => ({ type, seq: prev.seq + 1 }));
  };
  const quickSetupTiles = [
    {
      label: 'RM Categories',
      value: `${c.rmCategoryCount || 0} total`,
      to: '/setup/rm-category',
      Icon: Tag,
      iconCls: 'text-indigo-500',
      hoverCls: 'hover:bg-indigo-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Raw Materials',
      value: `${c.setupRawMaterialCount || c.totalRmCount || 0} RMs`,
      to: '/setup/raw-material',
      Icon: Boxes,
      iconCls: 'text-blue-500',
      hoverCls: 'hover:bg-blue-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Active / Zero',
      value: `${c.inStockCount} / ${c.zeroStockCount}`,
      to: '/rm/stock',
      Icon: Database,
      iconCls: 'text-emerald-500',
      hoverCls: 'hover:bg-emerald-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Lots (Act / Dep)',
      value: `${c.totalLotCount} (${c.totalActiveLotsCount}/${c.totalDepletedLotsCount})`,
      to: '/rm/stock/expiry',
      Icon: Layers,
      iconCls: 'text-violet-500',
      hoverCls: 'hover:bg-violet-50/50 dark:hover:bg-slate-800',
    },
    {
      label: '30d IN / OUT',
      value: `+${fmtQty(c.stock30In, 1)} / −${fmtQty(c.stock30Out, 1)}`,
      to: '/rm/stock/in-out',
      Icon: Activity,
      iconCls: 'text-sky-500',
      hoverCls: 'hover:bg-sky-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Transactions',
      value: `${c.totalTxnsCount} events`,
      to: '/rm/stock/in-out?period=all',
      Icon: TrendingUp,
      iconCls: 'text-orange-500',
      hoverCls: 'hover:bg-orange-50/50 dark:hover:bg-slate-800',
    },
  ];

  return (
    <div
      ref={topRef}
      id="top"
      className="w-full min-h-full overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <div className="w-full space-y-3 px-2.5 py-2.5 sm:px-4 sm:py-3">
        {/* Compact Full-Width Header with Visited + Active Color-Coded Navigation */}
        <header className="sticky top-0 z-30 overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-2 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 sm:px-4 sm:py-2.5">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-blue-600 via-indigo-500 to-orange-500"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-xs">
                <Database className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span>{companyName}</span>
                  </span>
                  <span className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {model?.periodLabel} · {fmtDateISO(model?.snapshotTimestamp)}
                  </span>
                </div>
                <h1 className="line-clamp-2 sm:truncate text-xs font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  Raw Materials Valuation, Tax &amp; Stock Movement Report
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
              <nav
                aria-label="Report sections"
                className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap lg:pb-0"
              >
                {NAV_SECTIONS.map((nav) => {
                  const isActive = activeNav === nav.id;
                  const isVisited = visitedNavs.has(nav.id);
                  const dynamicLabel =
                    nav.id === 's4'
                      ? `${nav.label} (${c.totalRmCount || 0})`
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

          {loadErrors.length > 0 && (
            <div
              role="alert"
              className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{loadErrors.join(' | ')}</span>
            </div>
          )}
        </header>

        {/* SECTION 1 · STOCK, TAX & PROCUREMENT OVERVIEW */}
        <AuditSectionCard
          id="summary"
          title="Stock, Purchasing & Tax Summary"
          subtitle="All amounts show Without Tax, Tax (GST), and With Tax. Click any card to open its filtered ERP screen."
          badge={`${c.totalRmCount || 0} materials`}
          icon={IndianRupee}
        >
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title="Purchased Stock (IN)"
                primaryValue={fmtQty(c.totalIn, 2)}
                primaryLabel="total qty"
                subText={`${c.grnInLotsCount} lots · ${c.grnCount} GRNs`}
                exclTax={c.purchasedExclTax}
                taxAmt={c.purchasedTax}
                withTax={c.purchasedInclTax}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={ArrowDownCircle}
                redirectLabel="In-Out IN"
                onClick={() => navigate('/rm/stock/in-out?period=all&movement=IN_ONLY')}
              />
              <TaxBreakdownKpiCard
                title="Consumed & Production (OUT)"
                primaryValue={fmtQty(c.totalOut, 2)}
                primaryLabel="total qty"
                subText={`Prod ${fmtQty(c.usedInProductionQty, 2)} · ${c.prodTxnCount} txns`}
                exclTax={c.consumedExclTax}
                taxAmt={c.consumedTax}
                withTax={c.consumedInclTax}
                fmtInrFn={fmtInr}
                tone="orange"
                icon={ArrowUpCircle}
                redirectLabel="In-Out OUT"
                onClick={() => navigate('/rm/stock/in-out?period=all&movement=OUT_ONLY')}
              />
              <TaxBreakdownKpiCard
                title="Current Closing Stock"
                primaryValue={fmtQty(c.totalCurrentStock, 2)}
                primaryLabel="live qty"
                subText={`${c.setupRawMaterialCount || c.totalRmCount} RMs · ${c.rmCategoryCount || 0} cats · ${c.inStockCount} in stock`}
                exclTax={c.totalValExclTax}
                taxAmt={c.totalTaxAmt}
                withTax={c.totalValInclTax}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={Boxes}
                redirectLabel="RM Stock"
                onClick={() => navigate('/rm/stock')}
              />
              <TaxBreakdownKpiCard
                title={`Purchase Orders (${c.poCount || 0} POs)`}
                primaryValue={fmtInr(c.poTotalValue)}
                primaryLabel="incl. tax"
                subText={
                  Math.abs(c.poVsInDiff || 0) > 0.01
                    ? `${c.poCount || 0} POs · ${c.poWithBalanceCount} w/ unpaid · Diff ${fmtSignedInr(c.poVsInDiff)}`
                    : `${c.poCount || 0} POs · ${c.poWithBalanceCount} w/ unpaid balance`
                }
                exclTax={c.poExclTax}
                taxAmt={c.poTax}
                withTax={c.poTotalValue}
                fmtInrFn={fmtInr}
                tone="indigo"
                icon={ShoppingCart}
                redirectLabel="All POs"
                extraItems={[
                  {
                    label: 'Other Charges',
                    value: fmtInr(c.poOtherCharges),
                    valueCls: 'text-indigo-700 dark:text-indigo-300',
                    hint: 'Additional PO freight / other charges included in grand total',
                  },
                  {
                    label: 'Round Off',
                    value: fmtSignedInr(c.poRoundOff),
                    valueCls: 'text-amber-700 dark:text-amber-300',
                    hint: `PO net rounding (${fmtSignedInr(c.poGrandRounding)}) + GST header/line diff`,
                  },
                  {
                    label: 'Items + GST',
                    value: fmtInr(c.purchasedInclTax),
                    valueCls: 'text-blue-700 dark:text-blue-300',
                    hint: 'Purchased Stock (IN) valuation excl. PO other charges & rounding',
                  },
                ]}
                onClick={() => navigate('/purchase-orders')}
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title="PO Paid Amount (Capped)"
                primaryValue={fmtInr(c.poCappedPaid)}
                primaryLabel="credited"
                subText={`Raw paid ledger: ${fmtInr(c.poRawPaid)}`}
                exclTax={c.poPaidExclTax}
                taxAmt={c.poPaidTax}
                withTax={c.poCappedPaid}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={CreditCard}
                redirectLabel="Paid POs"
                onClick={() => navigate('/purchase-orders?paymentStatus=PAID')}
              />
              <TaxBreakdownKpiCard
                title="PO Unpaid Balance"
                primaryValue={fmtInr(c.poUnpaid)}
                primaryLabel={`${c.poWithBalanceCount || 0} POs`}
                subText="Click to view Unpaid POs"
                exclTax={c.poUnpaidExclTax}
                taxAmt={c.poUnpaidTax}
                withTax={c.poUnpaid}
                fmtInrFn={fmtInr}
                tone={c.poUnpaid > 0 ? 'orange' : 'emerald'}
                icon={CreditCard}
                redirectLabel="Unpaid POs"
                onClick={() => navigate('/purchase-orders?paymentStatus=UNPAID')}
              />
              <TaxBreakdownKpiCard
                title="Expired & Expiring Stock"
                primaryValue={fmtInr(c.fefoLossAtRisk)}
                primaryLabel={`${c.fefoExpiredCount || 0} exp · ${c.fefoExpSoonCount || 0} soon`}
                subText="Click to inspect FEFO shelf-life"
                exclTax={c.atRiskExclTax}
                taxAmt={c.atRiskTax}
                withTax={c.fefoLossAtRisk}
                fmtInrFn={fmtInr}
                tone={c.fefoLossAtRisk > 0 ? 'rose' : 'emerald'}
                icon={ShieldAlert}
                redirectLabel="FEFO Lots"
                onClick={() => navigate('/rm/stock/expiry')}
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

        {/* TOP 10 MOST PURCHASED & MOST USED — FULL WIDTH STACKED SO ZERO OVERFLOW CLIPPING */}
        {showTables ? (
          <AuditSectionCard
            id="rankings"
            title="Most Purchased & Most Used in Production (Top 10)"
            subtitle="Click any material row to inspect its RM Stock lot & audit drawer by ID."
            badge="Top 10"
            icon={TrendingUp}
            onBackToTop={() => scrollToSection('top')}
          >
          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Most Purchased Stock (Top 10 by IN Quantity)
                </h3>
              </div>
              <ReportDataTable
                rows={model?.topPurchased || []}
                columns={topPurchasedCols}
                searchFields={(r) => [r.code, r.name, r.category, r.uom]}
                searchPlaceholder="Search purchased raw material..."
                stickyFirstCol
                onRowClick={openMaterialById}
                initialSortKey="rank"
                initialSortDir="asc"
                csvFileName="top-10-most-purchased-rm.csv"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                  Most Used in Production (Top 10 by Consumed Quantity)
                </h3>
              </div>
              <ReportDataTable
                rows={model?.topUsedInProduction || []}
                columns={topUsedCols}
                searchFields={(r) => [r.code, r.name, r.category, r.uom]}
                searchPlaceholder="Search production raw material..."
                stickyFirstCol
                onRowClick={openMaterialById}
                initialSortKey="rank"
                initialSortDir="asc"
                csvFileName="top-10-most-used-production-rm.csv"
              />
            </div>
          </div>
          </AuditSectionCard>
        ) : null}

        {/* FULL RM STOCK & IN-OUT LEDGER */}
        {showTables ? (
          <AuditSectionCard
            id="s4"
            title="Complete Raw Material Stock & All-Time IN-OUT Ledger"
            subtitle="Click any material row to open its full stock & transaction audit by ID."
            badge={`${c.totalRmCount || 0} items`}
            icon={FileSpreadsheet}
            onBackToTop={() => scrollToSection('top')}
          >
          <div className="mb-2.5 flex flex-wrap gap-1.5 text-[10.5px] sm:text-[11px]">
            {[
              `Purchased Excl: ${fmtInr(c.purchasedExclTax)} · Tax: ${fmtInr(c.purchasedTax)} · With Tax: ${fmtInr(c.purchasedInclTax)}`,
              `Consumed Excl: ${fmtInr(c.consumedExclTax)} · Tax: ${fmtInr(c.consumedTax)} · With Tax: ${fmtInr(c.consumedInclTax)}`,
              `Closing Excl: ${fmtInr(c.totalValExclTax)} · Tax: ${fmtInr(c.totalTaxAmt)} · With Tax: ${fmtInr(c.totalValInclTax)}`,
            ].map((pill) => (
              <span
                key={pill}
                className="max-w-full break-words rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold tabular-nums text-slate-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300"
              >
                {pill}
              </span>
            ))}
          </div>

          <ReportDataTable
            rows={model?.ledgerRows || []}
            columns={ledgerCols}
            extraCsvColumns={ledgerCsvCols}
            searchFields={(r) => [r.code, r.name, r.category, r.uom, r.altUomLabel]}
            searchPlaceholder="Search RM code, name, category..."
            forceSearch
            stickyFirstCol
            onRowClick={openMaterialById}
            filters={[
              { key: 'category', label: 'Categories', options: categories, getValue: (r) => r.category },
            ]}
            hideZeroPredicate={(r) => r.masterStock <= 0}
            hideZeroLabel="Hide zero stock"
            dimRowPredicate={(r) => r.masterStock <= 0}
            initialSortKey="code"
            initialSortDir="asc"
            csvFileName="complete-rm-stock-tax-ledger.csv"
          />
          </AuditSectionCard>
        ) : null}

        {/* INTERACTIVE COMPARISON & 3-TYPE TOGGLE CHARTS */}
        {showCharts ? (
          <AuditSectionCard
            id="charts"
            title="Comparison & Visual Analytics (Bar · Area · Pie)"
            subtitle="Toggle any chart individually or switch all charts together between Bar, Area, and Pie."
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
              title="1. Stock Lifecycle Tax Comparison (Without Tax · GST · With Tax)"
              subtitle="Purchased (IN), Consumed (OUT), Closing Stock, and PO Billed Total (incl. Other Charges & Round Off) compared side-by-side."
              data={model?.charts?.lifecycleTaxComparison || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Stage' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'otherCharges', header: 'Other Charges', align: 'right', render: (r) => fmtInr(r.otherCharges) },
                { key: 'roundOff', header: 'Round Off', align: 'right', render: (r) => fmtSignedInr(r.roundOff) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="2. Shelf-Life Lot Value Breakdown"
              subtitle="Without Tax, GST Tax & With Tax across expiry health groups."
              data={model?.charts?.lotValueByExpiryHealth || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Health Group' },
                { key: 'count', header: 'Lots', align: 'right' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="3. Top 12 Raw Materials Stock Value"
              subtitle="Compares Without Tax, GST Tax, and With Tax per material."
              data={model?.charts?.topMaterialsByValue || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Raw Material' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="4. Stock Value by Category"
              subtitle="Category holdings split by Without Tax, GST Tax, and With Tax."
              data={model?.charts?.valueByCategory || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Category' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="5. Active vs Zero Stock Count by Category"
              subtitle="SKU availability distribution across raw material categories."
              data={model?.charts?.inStockVsZeroByCategory || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="inStock"
              series={[
                { key: 'inStock', label: 'In Stock', stackId: 'cat', color: REPORT_CHART_COLORS.blue },
                { key: 'atZero', label: 'Zero Stock', stackId: 'cat', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={(v) => `${v} SKUs`}
              tableColumns={[
                { key: 'name', header: 'Category' },
                { key: 'inStock', header: 'In Stock', align: 'right' },
                { key: 'atZero', header: 'Zero Stock', align: 'right' },
                { key: 'total', header: 'Total SKUs', align: 'right' },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="6. Top 10 Suppliers PO Spend Comparison"
              subtitle="Vendor billing Without Tax, GST Tax & With Tax totals."
              data={model?.charts?.poValueBySupplierTop10 || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Supplier' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                { key: 'unpaid', header: 'Unpaid', align: 'right', render: (r) => fmtInr(r.unpaid) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="7. Monthly Purchase Order Trend"
              subtitle="Monthly Without Tax, GST Tax, and With Tax spend."
              data={model?.charts?.poValueByMonth || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Month' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                { key: 'unpaid', header: 'Unpaid', align: 'right', render: (r) => fmtInr(r.unpaid) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="8. Purchase Orders by Payment Status"
              subtitle="Value Without Tax, GST Tax & With Tax per payment status."
              data={model?.charts?.posByPaymentStatus || []}
              layout="vertical"
              globalSwitch={globalChartSwitch}
              pieKey="withTax"
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Tax (GST)', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={formatInrAxis}
              tableColumns={[
                { key: 'name', header: 'Status' },
                { key: 'count', header: 'POs', align: 'right' },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'Tax (GST)', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
              ]}
              isDark={isDark}
            />

            <ChartWithTableCard
              title="9. Most Active Raw Materials (Txns)"
              subtitle="Materials with highest combined GRN & production movement events."
              data={model?.charts?.mostActiveMaterials || []}
              layout="horizontal"
              globalSwitch={globalChartSwitch}
              pieKey="transactions"
              series={[
                { key: 'transactions', label: 'Transactions', color: REPORT_CHART_COLORS.orange },
              ]}
              valueFormatter={(v) => `${v} txns`}
              tableColumns={[
                { key: 'name', header: 'Raw Material' },
                { key: 'transactions', header: 'Txns', align: 'right' },
                { key: 'inQty', header: 'IN Qty', align: 'right', render: (r) => fmtQty(r.inQty, 2) },
                { key: 'outQty', header: 'OUT Qty', align: 'right', render: (r) => fmtQty(r.outQty, 2) },
                { key: 'withTax', header: 'Purchased Incl. Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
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
