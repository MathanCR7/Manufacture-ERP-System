import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  CreditCard,
  Factory,
  FileSpreadsheet,
  Flame,
  Globe,
  Layers,
  Package,
  PackageCheck,
  Receipt,
  RotateCcw,
  ShoppingCart,
  Table2,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  Wheat,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import {
  AuditSectionCard,
  ReportDataTable,
  TaxBreakdownKpiCard,
} from '@/components/reports/RawMaterialsReportParts';
import { MultiTypeChartCard } from '@/components/reports/OverallReportCharts';
import {
  buildOverallVisibilityState,
  fmtDateISO,
  fmtInr,
  fmtQty,
  formatCompactInrAxis,
  normalizeOverallAuditPayload,
  REPORT_CHART_COLORS,
} from '@/utils/overallReportUtils';

const NAV_SECTIONS = [
  { id: 'summary', label: 'Executive Summary', pillCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300', activeCls: 'border-indigo-600 bg-indigo-600 text-white shadow-sm' },
  { id: 'po-section', label: 'Purchase Orders', pillCls: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300', activeCls: 'border-blue-600 bg-blue-600 text-white shadow-sm' },
  { id: 'rm-section', label: 'Raw Materials', pillCls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300', activeCls: 'border-amber-600 bg-amber-600 text-white shadow-sm' },
  { id: 'prod-section', label: 'Standard Production', pillCls: 'border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300', activeCls: 'border-orange-600 bg-orange-600 text-white shadow-sm' },
  { id: 'product-section', label: 'Product Stock', pillCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300', activeCls: 'border-emerald-600 bg-emerald-600 text-white shadow-sm' },
  { id: 'sales-section', label: 'Sales & Returns', pillCls: 'border-purple-300 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300', activeCls: 'border-purple-600 bg-purple-600 text-white shadow-sm' },
  { id: 'charts-section', label: 'Comparison Charts', pillCls: 'border-cyan-300 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300', activeCls: 'border-cyan-600 bg-cyan-600 text-white shadow-sm' },
];

const STATUS_BADGE = {
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  RECEIVED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  ORDERED: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  PARTIALLY_RECEIVED: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  DRAFT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  DELETED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  UNPAID: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  FREE_SAMPLE: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
  Completed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  IN_PROGRESS: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  INVOICE: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  POS: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
  SAMPLE_ORDER: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
  WAITING_SALES_ORDER: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  WAITING_QUOTATION: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  CONVERTED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  DEPLETED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  PARTIAL_USED: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  UNUSED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  UNLINKED_PO_USAGE: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800',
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

function OnOffSegmentedToggle({
  label,
  icon: Icon,
  isOn,
  onTurnOn,
  onTurnOff,
  compact = false,
}) {
  return (
    <div
      className={`inline-flex shrink-0 items-center rounded-lg border transition-colors ${
        isOn
          ? 'border-emerald-300/90 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/35'
          : 'border-slate-200 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-800/70'
      } ${compact ? 'p-0.5 text-[10px]' : 'p-0.5 text-[11px]'}`}
      role="group"
      aria-label={`${label} On Off Toggle`}
    >
      <span
        className={`inline-flex items-center gap-1 font-bold ${
          compact ? 'px-1.5' : 'px-2'
        } ${isOn ? 'text-emerald-800 dark:text-emerald-200' : 'text-slate-600 dark:text-slate-300'}`}
      >
        {Icon ? <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" /> : null}
        <span>{label}</span>
      </span>
      <button
        type="button"
        aria-pressed={isOn}
        onClick={onTurnOn}
        className={`rounded-md font-bold transition-all ${compact ? 'px-1.5 py-0.5' : 'px-2 py-0.5'} ${
          isOn
            ? 'bg-emerald-600 text-white shadow-2xs'
            : 'text-slate-600 hover:bg-emerald-100 hover:text-emerald-800 dark:text-slate-300 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-200'
        }`}
      >
        On
      </button>
      <button
        type="button"
        aria-pressed={!isOn}
        onClick={onTurnOff}
        className={`rounded-md font-bold transition-all ${compact ? 'px-1.5 py-0.5' : 'px-2 py-0.5'} ${
          !isOn
            ? 'bg-slate-700 text-white shadow-2xs dark:bg-slate-600'
            : 'text-slate-600 hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
        }`}
      >
        Off
      </button>
    </div>
  );
}

function StatusPill({ value }) {
  const text = String(value || '—');
  const cls = STATUS_BADGE[text] || STATUS_BADGE[text.toUpperCase()] || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  return (
    <span className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${cls}`}>
      {text.replace(/_/g, ' ')}
    </span>
  );
}

function SubTabBar({ tabs, activeKey, onChange }) {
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
                  active ? 'bg-white/20 text-white' : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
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

function CompactStatTile({ label, value, sub, tone = 'slate', onClick }) {
  const clsMap = {
    blue: 'border-blue-200/80 bg-blue-50/50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200',
    amber: 'border-amber-200/80 bg-amber-50/50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200',
    orange: 'border-orange-200/80 bg-orange-50/50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-200',
    emerald: 'border-emerald-200/80 bg-emerald-50/50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200',
    rose: 'border-rose-200/80 bg-rose-50/50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200',
    indigo: 'border-indigo-200/80 bg-indigo-50/50 text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200',
    purple: 'border-purple-200/80 bg-purple-50/50 text-purple-800 dark:border-purple-900/60 dark:bg-purple-950/30 dark:text-purple-200',
    slate: 'border-slate-200 bg-slate-50/70 text-slate-800 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex flex-col justify-between rounded-xl border p-2.5 text-left transition-all hover:shadow-sm ${clsMap[tone] || clsMap.slate}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-[10px] font-bold uppercase tracking-wider opacity-80">{label}</span>
        {onClick ? <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100" aria-hidden="true" /> : null}
      </div>
      <div className="mt-1 text-base font-extrabold tabular-nums tracking-tight sm:text-lg">{value}</div>
      {sub ? <div className="mt-0.5 truncate text-[10px] opacity-80" title={sub}>{sub}</div> : null}
    </button>
  );
}

export default function OverallReportPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';
  const topRef = useRef(null);
  const isDark = useGlobalDarkMode();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [rawPayload, setRawPayload] = useState(null);
  const [activeNav, setActiveNav] = useState('summary');
  const [visitedNavs, setVisitedNavs] = useState(() => new Set(['summary']));
  const [poTab, setPoTab] = useState('orders'); // 'orders' | 'statuses' | 'deleted'
  const [rmTab, setRmTab] = useState('lots'); // 'lots' | 'ledger' | 'resale' | 'waste_adj'
  const [prodStockTab, setProdStockTab] = useState('products'); // 'products' | 'lots' | 'alerts'
  const [salesTab, setSalesTab] = useState('documents'); // 'documents' | 'customers' | 'returns'
  const [globalChartSwitch, setGlobalChartSwitch] = useState({ type: 'bar', seq: 0 });
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const [sectionChartOverrides, setSectionChartOverrides] = useState({});
  const [sectionTableOverrides, setSectionTableOverrides] = useState({});

  const visibility = useMemo(
    () => buildOverallVisibilityState(showCharts, showTables, sectionChartOverrides, sectionTableOverrides),
    [showCharts, showTables, sectionChartOverrides, sectionTableOverrides]
  );

  const turnAllChartsOn = useCallback(() => {
    setShowCharts(true);
    setSectionChartOverrides({});
  }, []);

  const turnAllChartsOff = useCallback(() => {
    setShowCharts(false);
    setSectionChartOverrides({});
  }, []);

  const turnAllTablesOn = useCallback(() => {
    setShowTables(true);
    setSectionTableOverrides({});
  }, []);

  const turnAllTablesOff = useCallback(() => {
    setShowTables(false);
    setSectionTableOverrides({});
  }, []);

  const setSectionCharts = useCallback((sectionKey, value) => {
    setSectionChartOverrides((prev) => ({ ...prev, [sectionKey]: value }));
  }, []);

  const setSectionTables = useCallback((sectionKey, value) => {
    setSectionTableOverrides((prev) => ({ ...prev, [sectionKey]: value }));
  }, []);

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
    [markVisitedAndActivate]
  );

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
      { threshold: [0.12, 0.4], rootMargin: '-10% 0px -55% 0px' }
    );
    for (const s of NAV_SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [loading, markVisitedAndActivate]);

  useEffect(() => {
    let cancelled = false;
    const fetchReport = async () => {
      setLoading(true);
      setLoadError('');
      try {
        const res = await api.get('/reports/overall');
        if (cancelled) return;
        setRawPayload(res.data);
      } catch (err) {
        if (cancelled) return;
        setLoadError(err?.response?.data?.error || err?.message || 'Failed to load Overall Report');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchReport();
    return () => {
      cancelled = true;
    };
  }, []);

  const model = useMemo(() => normalizeOverallAuditPayload(rawPayload), [rawPayload]);

  const openPo = useCallback(
    (row) => {
      if (row?.id && !row.isDeleted) {
        navigate(`/purchase-orders/${encodeURIComponent(row.id)}`);
      } else {
        navigate('/purchase-orders');
      }
    },
    [navigate]
  );

  const openRmMaterial = useCallback(
    (row) => {
      const id = row?.rawMaterialId || row?.id;
      const code = row?.code;
      if (!id && !code) {
        navigate('/reports/rawmaterialsreports');
        return;
      }
      const params = new URLSearchParams({ openHistory: 'true' });
      if (id) params.set('materialId', id);
      if (code && code !== '—') params.set('code', code);
      navigate(`/rm/stock?${params.toString()}`);
    },
    [navigate]
  );

  const openBatchReport = useCallback(
    (row) => {
      if (!row?.id) {
        navigate('/production/standard');
        return;
      }
      const params = new URLSearchParams({ reportBatchId: row.id, mode: 'report' });
      navigate(`/production/standard?${params.toString()}`);
    },
    [navigate]
  );

  const openProductHistory = useCallback(
    (row) => {
      const id = row?.productId || row?.id;
      const code = row?.code;
      if (!id && !code) {
        navigate('/products/stock');
        return;
      }
      const params = new URLSearchParams({ period: 'all', openHistory: 'true' });
      if (id) params.set('productId', id);
      if (code && code !== '—') params.set('code', code);
      navigate(`/products/stock/in-out?${params.toString()}`);
    },
    [navigate]
  );

  const openSalesDoc = useCallback(
    (row) => {
      const id = row?.orderId || row?.id;
      if (id) {
        navigate(`/sales/list?id=${encodeURIComponent(id)}`);
      } else if (row?.docNo) {
        navigate(`/sales/list?search=${encodeURIComponent(row.docNo)}`);
      } else {
        navigate('/sales/list');
      }
    },
    [navigate]
  );

  // ── Table Column Definitions ──
  const poCols = useMemo(
    () => [
      {
        key: 'referenceNo',
        header: 'PO Ref',
        nowrap: true,
        render: (r) => (
          <div>
            <div className="font-mono font-bold text-blue-700 dark:text-blue-300">{r.referenceNo}</div>
            <div className="text-[10px] text-slate-400">{fmtDateISO(r.date)}</div>
          </div>
        ),
      },
      {
        key: 'name',
        header: 'Supplier & Materials',
        render: (r) => (
          <div className="max-w-[260px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.supplierName}>
              {r.supplierName}
            </div>
            <div className="truncate text-[10px] text-slate-500 dark:text-slate-400" title={r.rmName}>
              {r.rmName}
            </div>
          </div>
        ),
        csvValue: (r) => `${r.supplierName} | ${r.rmName}`,
      },
      { key: 'status', header: 'PO Status', sortValue: (r) => r.poStatus, render: (r) => <StatusPill value={r.isDeleted ? 'DELETED' : r.poStatus} /> },
      { key: 'paymentStatus', header: 'Payment', sortValue: (r) => r.paymentStatus, render: (r) => <StatusPill value={r.paymentStatus} /> },
      { key: 'exclTax', header: 'Without GST', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'tax', header: 'GST Tax', align: 'right', sortValue: (r) => r.tax, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.tax)}</span> },
      {
        key: 'otherCharges',
        header: 'Chg / Rnd',
        align: 'right',
        sortValue: (r) => r.otherCharges + r.roundOff,
        render: (r) => fmtInr(r.otherCharges + r.roundOff),
      },
      { key: 'withTax', header: 'With GST (Total)', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withTax)}</span> },
      { key: 'paidAmount', header: 'Paid', align: 'right', sortValue: (r) => r.paidAmount, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.paidAmount)}</span> },
      { key: 'dueAmount', header: 'Due Balance', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-slate-400'}>{fmtInr(r.dueAmount)}</span> },
    ],
    []
  );

  const poStatusCols = useMemo(
    () => [
      { key: 'status', header: 'PO Lifecycle Status', render: (r) => <StatusPill value={r.status} /> },
      { key: 'count', header: 'PO Count', align: 'right', sortValue: (r) => r.count, render: (r) => <span className="font-bold">{r.count}</span> },
      { key: 'exclTax', header: 'Without GST', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'tax', header: 'GST Tax', align: 'right', sortValue: (r) => r.tax, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.tax)}</span> },
      { key: 'otherCharges', header: 'Charges', align: 'right', sortValue: (r) => r.otherCharges, render: (r) => fmtInr(r.otherCharges) },
      { key: 'withTax', header: 'Total With GST', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withTax)}</span> },
      { key: 'paid', header: 'Paid', align: 'right', sortValue: (r) => r.paid, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.paid)}</span> },
      { key: 'due', header: 'Unpaid Due', align: 'right', sortValue: (r) => r.due, render: (r) => <span className={r.due > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-slate-400'}>{fmtInr(r.due)}</span> },
    ],
    []
  );

  const lotUsageCols = useMemo(
    () => [
      {
        key: 'code',
        header: 'RM Code',
        nowrap: true,
        render: (r) => <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{r.code}</span>,
      },
      {
        key: 'name',
        header: 'Raw Material & Lot',
        render: (r) => (
          <div className="max-w-[230px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>{r.name}</div>
            <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400" title={r.lotNumber}>{r.lotNumber}</div>
          </div>
        ),
        csvValue: (r) => `${r.name} (${r.lotNumber})`,
      },
      {
        key: 'poRef',
        header: 'PO & Supplier',
        render: (r) => (
          <div className="max-w-[180px]">
            <div className="truncate font-mono text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">{r.poRef}</div>
            <div className="truncate text-[10px] text-slate-500 dark:text-slate-400" title={r.supplierName}>{r.supplierName}</div>
          </div>
        ),
        csvValue: (r) => `${r.poRef} | ${r.supplierName}`,
      },
      {
        key: 'usedQty',
        header: 'Used Qty',
        align: 'right',
        sortValue: (r) => r.usedQty,
        render: (r) => (
          <span className="font-bold text-orange-700 dark:text-orange-300">
            {fmtQty(r.usedQty, 4)} <span className="text-[10px] font-normal text-slate-400">{r.uom}</span>
          </span>
        ),
        csvValue: (r) => `${r.usedQty} ${r.uom}`,
      },
      {
        key: 'remainingQty',
        header: 'Rem Qty',
        align: 'right',
        sortValue: (r) => r.remainingQty,
        render: (r) => `${fmtQty(r.remainingQty, 4)} ${r.uom}`,
      },
      {
        key: 'unitExclTax',
        header: 'PO Rate Excl / Incl',
        align: 'right',
        sortValue: (r) => r.unitWithTax,
        render: (r) => (
          <div>
            <div className="font-semibold">{fmtInr(r.unitExclTax)}</div>
            <div className="text-[10px] text-slate-400">Incl: {fmtInr(r.unitWithTax)} ({r.gstPct}%)</div>
          </div>
        ),
      },
      { key: 'usedExclTax', header: 'Used Without Tax', align: 'right', sortValue: (r) => r.usedExclTax, render: (r) => fmtInr(r.usedExclTax) },
      { key: 'usedTax', header: 'Used GST Tax', align: 'right', sortValue: (r) => r.usedTax, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.usedTax)}</span> },
      { key: 'usedWithTax', header: 'Used With Tax', align: 'right', sortValue: (r) => r.usedWithTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.usedWithTax)}</span> },
      { key: 'remWithTax', header: 'Rem Lot Value', align: 'right', sortValue: (r) => r.remWithTax, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.remWithTax)}</span> },
      { key: 'status', header: 'Lot Status', sortValue: (r) => r.status, render: (r) => <StatusPill value={r.status} /> },
    ],
    []
  );

  const rmLedgerCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{r.code}</span> },
      { key: 'name', header: 'Raw Material', render: (r) => <div className="max-w-[220px] truncate font-medium">{r.name}</div> },
      { key: 'category', header: 'Category', render: (r) => <span className="text-[11px] text-slate-500 dark:text-slate-400">{r.category}</span> },
      { key: 'inQty', header: 'IN Qty', align: 'right', sortValue: (r) => r.inQty, render: (r) => `${fmtQty(r.inQty, 4)} ${r.uom}` },
      { key: 'prodUsedQty', header: 'Prod Used', align: 'right', sortValue: (r) => r.prodUsedQty, render: (r) => `${fmtQty(r.prodUsedQty, 4)} ${r.uom}` },
      { key: 'wipQty', header: 'WIP', align: 'right', sortValue: (r) => r.wipQty, render: (r) => fmtQty(r.wipQty, 4) },
      { key: 'currentQty', header: 'Current Stock', align: 'right', sortValue: (r) => r.currentQty, render: (r) => <span className="font-bold">{fmtQty(r.currentQty, 4)} {r.uom}</span> },
      { key: 'currentExclTax', header: 'Val Without Tax', align: 'right', sortValue: (r) => r.currentExclTax, render: (r) => fmtInr(r.currentExclTax) },
      { key: 'currentTax', header: 'GST Tax', align: 'right', sortValue: (r) => r.currentTax, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.currentTax)}</span> },
      { key: 'currentWithTax', header: 'Val With Tax', align: 'right', sortValue: (r) => r.currentWithTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.currentWithTax)}</span> },
    ],
    []
  );

  const rmResaleCols = useMemo(
    () => [
      { key: 'docNo', header: 'Order / Inv No', nowrap: true, render: (r) => <span className="font-mono font-bold text-blue-700 dark:text-blue-300">{r.docNo}</span> },
      { key: 'customerName', header: 'Customer', render: (r) => <div className="max-w-[160px] truncate font-medium">{r.customerName}</div> },
      { key: 'name', header: 'Raw Material', render: (r) => <div><span className="font-mono text-[10px] text-slate-400 mr-1">{r.code}</span><span className="font-medium">{r.name}</span></div> },
      { key: 'status', header: 'Stage', render: (r) => <StatusPill value={r.stage || r.orderType} /> },
      { key: 'quantity', header: 'Qty', align: 'right', sortValue: (r) => r.quantity, render: (r) => `${fmtQty(r.quantity, 4)} ${r.uom}` },
      { key: 'costWithTax', header: 'Cost (Incl. Tax)', align: 'right', sortValue: (r) => r.costWithTax, render: (r) => fmtInr(r.costWithTax) },
      { key: 'saleExclTax', header: 'Sale Without Tax', align: 'right', sortValue: (r) => r.saleExclTax, render: (r) => fmtInr(r.saleExclTax) },
      { key: 'saleTax', header: 'Sale GST', align: 'right', sortValue: (r) => r.saleTax, render: (r) => fmtInr(r.saleTax) },
      { key: 'saleWithTax', header: 'Sale With Tax', align: 'right', sortValue: (r) => r.saleWithTax, render: (r) => <span className="font-bold">{fmtInr(r.saleWithTax)}</span> },
    ],
    []
  );

  const prodBatchCols = useMemo(
    () => [
      {
        key: 'referenceNo',
        header: 'Batch Ref',
        nowrap: true,
        render: (r) => (
          <div>
            <div className="font-mono font-bold text-orange-700 dark:text-orange-300">{r.referenceNo}</div>
            <div className="text-[10px] text-slate-400">{fmtDateISO(r.startDate)} · {r.daysCount} Days</div>
          </div>
        ),
      },
      { key: 'name', header: 'Base / Formula', render: (r) => <div className="max-w-[180px] truncate font-medium">{r.baseName}</div> },
      { key: 'status', header: 'Status', render: (r) => <StatusPill value={r.status} /> },
      { key: 'postEvapMixMl', header: 'Post-Evap Mix', align: 'right', sortValue: (r) => r.postEvapMixMl, render: (r) => `${fmtQty(r.postEvapMixMl / 1000, 2)} L` },
      { key: 'baseMixCost', header: 'Base Mix Cost', align: 'right', sortValue: (r) => r.baseMixCost, render: (r) => fmtInr(r.baseMixCost) },
      { key: 'addedRmCost', header: 'Added RM & Pack', align: 'right', sortValue: (r) => r.addedRmCost, render: (r) => fmtInr(r.addedRmCost) },
      { key: 'ebCost', header: 'EB Cost', align: 'right', sortValue: (r) => r.ebCost, render: (r) => fmtInr(r.ebCost) },
      { key: 'labourCost', header: 'Labour Cost', align: 'right', sortValue: (r) => r.labourCost, render: (r) => fmtInr(r.labourCost) },
      { key: 'overheadCost', header: 'Overhead', align: 'right', sortValue: (r) => r.overheadCost, render: (r) => fmtInr(r.overheadCost) },
      { key: 'totalCost', header: 'Total Batch Cost', align: 'right', sortValue: (r) => r.totalCost, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.totalCost)}</span> },
      {
        key: 'goodQty',
        header: 'Good / Plan',
        align: 'right',
        sortValue: (r) => r.goodQty,
        render: (r) => (
          <div>
            <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.goodQty, 2)}</span>
            <span className="text-[10px] text-slate-400"> / {fmtQty(r.plannedQty, 0)} ({r.efficiencyPct}%)</span>
          </div>
        ),
      },
      { key: 'unitCost', header: 'Unit Cost', align: 'right', sortValue: (r) => r.unitCost, render: (r) => <span className="font-semibold">{fmtInr(r.unitCost)}</span> },
    ],
    []
  );

  const productCols = useMemo(
    () => [
      { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">{r.code}</span> },
      { key: 'name', header: 'Product Name', render: (r) => <div className="max-w-[200px] truncate font-medium">{r.name}</div> },
      { key: 'category', header: 'Category', render: (r) => <span className="text-[11px] text-slate-500">{r.category}</span> },
      { key: 'prodInQty', header: 'Prod IN', align: 'right', sortValue: (r) => r.prodInQty, render: (r) => fmtQty(r.prodInQty, 2) },
      { key: 'invOutQty', header: 'Inv OUT', align: 'right', sortValue: (r) => r.invOutQty, render: (r) => fmtQty(r.invOutQty, 2) },
      { key: 'waitingQty', header: 'Waiting', align: 'right', sortValue: (r) => r.waitingQty, render: (r) => fmtQty(r.waitingQty, 2) },
      { key: 'currentStock', header: 'Current Stk', align: 'right', sortValue: (r) => r.currentStock, render: (r) => <span className="font-bold">{fmtQty(r.currentStock, 2)} {r.uom}</span> },
      { key: 'costVal', header: 'Cost Value', align: 'right', sortValue: (r) => r.costVal, render: (r) => fmtInr(r.costVal) },
      { key: 'stockExclGst', header: 'Sale Without GST', align: 'right', sortValue: (r) => r.stockExclGst, render: (r) => fmtInr(r.stockExclGst) },
      { key: 'stockGstAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.stockGstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.stockGstAmt)}</span> },
      { key: 'stockInclGst', header: 'Sale With GST', align: 'right', sortValue: (r) => r.stockInclGst, render: (r) => <span className="font-bold">{fmtInr(r.stockInclGst)}</span> },
    ],
    []
  );

  const productLotCols = useMemo(
    () => [
      { key: 'prodNo', header: 'Prod No', nowrap: true, render: (r) => <span className="font-mono font-semibold text-orange-700 dark:text-orange-300">{r.prodNo}</span> },
      { key: 'productBatchNo', header: 'Lot / Batch No', nowrap: true, render: (r) => <span className="font-mono text-[11px]">{r.productBatchNo}</span> },
      { key: 'name', header: 'Product', render: (r) => <div><span className="font-mono text-[10px] text-slate-400 mr-1">{r.code}</span>{r.name}</div> },
      { key: 'initialQty', header: 'Init Qty', align: 'right', sortValue: (r) => r.initialQty, render: (r) => fmtQty(r.initialQty, 2) },
      { key: 'remainingQty', header: 'Rem Qty', align: 'right', sortValue: (r) => r.remainingQty, render: (r) => <span className="font-bold">{fmtQty(r.remainingQty, 2)} {r.uom}</span> },
      { key: 'costValue', header: 'Lot Cost Value', align: 'right', sortValue: (r) => r.costValue, render: (r) => fmtInr(r.costValue) },
      { key: 'remExclGst', header: 'Without GST', align: 'right', sortValue: (r) => r.remExclGst, render: (r) => fmtInr(r.remExclGst) },
      { key: 'remGstAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.remGstAmt, render: (r) => fmtInr(r.remGstAmt) },
      { key: 'remInclGst', header: 'With GST', align: 'right', sortValue: (r) => r.remInclGst, render: (r) => <span className="font-bold">{fmtInr(r.remInclGst)}</span> },
      { key: 'qcStatus', header: 'QC', render: (r) => <StatusPill value={r.qcStatus} /> },
    ],
    []
  );

  const salesDocCols = useMemo(
    () => [
      {
        key: 'docNo',
        header: 'Document',
        nowrap: true,
        render: (r) => (
          <div>
            <div className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.docNo}</div>
            <div className="text-[10px] text-slate-400">{fmtDateISO(r.date)} · {r.type}</div>
          </div>
        ),
      },
      { key: 'customerName', header: 'Customer', render: (r) => <div className="max-w-[170px] truncate font-medium">{r.customerName}</div> },
      { key: 'classification', header: 'Stage', render: (r) => <StatusPill value={r.classification} /> },
      { key: 'totalQty', header: 'Qty', align: 'right', sortValue: (r) => r.totalQty, render: (r) => fmtQty(r.totalQty, 2) },
      { key: 'exclTax', header: 'Without GST', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'tax', header: 'GST Tax', align: 'right', sortValue: (r) => r.tax, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.tax)}</span> },
      { key: 'withTax', header: 'With GST (Total)', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withTax)}</span> },
      { key: 'costAmount', header: 'With Cost', align: 'right', sortValue: (r) => r.costAmount, render: (r) => <span className="font-semibold text-blue-700 dark:text-blue-300">{fmtInr(r.costAmount)}</span> },
      {
        key: 'profitAmount',
        header: 'Without Cost (Profit)',
        align: 'right',
        sortValue: (r) => r.profitAmount,
        render: (r) => (
          <div>
            <span className={`font-bold ${r.profitAmount >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'}`}>
              {fmtInr(r.profitAmount)}
            </span>
            <span className="ml-1 text-[10px] text-slate-400">({r.marginPct}%)</span>
          </div>
        ),
      },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => fmtInr(r.dueAmount) },
    ],
    []
  );

  const customerCols = useMemo(
    () => [
      { key: 'name', header: 'Customer Name', render: (r) => <div><div className="font-semibold">{r.name}</div><div className="text-[10px] text-slate-400">{r.phone} · GSTIN: {r.gstin}</div></div> },
      {
        key: 'counts',
        header: 'Docs (INV / SO / QT / SMP)',
        align: 'right',
        sortValue: (r) => r.invoiceCount + r.orderCount + r.quotationCount + r.sampleCount,
        render: (r) => <span className="font-mono text-[11px]">{r.invoiceCount} / {r.orderCount} / {r.quotationCount} / {r.sampleCount}</span>,
      },
      { key: 'exclTax', header: 'Invoiced Excl. GST', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'tax', header: 'GST Tax', align: 'right', sortValue: (r) => r.tax, render: (r) => fmtInr(r.tax) },
      { key: 'withTax', header: 'Invoiced With GST', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span> },
      { key: 'costAmount', header: 'With Cost', align: 'right', sortValue: (r) => r.costAmount, render: (r) => <span className="text-blue-700 dark:text-blue-300">{fmtInr(r.costAmount)}</span> },
      { key: 'profitAmount', header: 'Without Cost (Profit)', align: 'right', sortValue: (r) => r.profitAmount, render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtInr(r.profitAmount)}</span> },
      { key: 'pendingOrderValue', header: 'Open SO/QT Value', align: 'right', sortValue: (r) => r.pendingOrderValue, render: (r) => fmtInr(r.pendingOrderValue) },
      { key: 'dueAmount', header: 'Balance Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-bold text-rose-600' : 'text-slate-400'}>{fmtInr(r.dueAmount)}</span> },
    ],
    []
  );

  const returnCols = useMemo(
    () => [
      { key: 'returnNo', header: 'Return No', nowrap: true, render: (r) => <span className="font-mono font-bold text-rose-700 dark:text-rose-300">{r.returnNo}</span> },
      { key: 'invoiceDocNo', header: 'Invoice Ref', render: (r) => <span className="font-mono text-xs">{r.invoiceDocNo}</span> },
      { key: 'customerName', header: 'Customer' },
      { key: 'reason', header: 'Reason' },
      { key: 'refundMethod', header: 'Refund Method' },
      { key: 'quantity', header: 'Qty', align: 'right', sortValue: (r) => r.quantity, render: (r) => fmtQty(r.quantity, 2) },
      { key: 'exclTax', header: 'Without GST', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'tax', header: 'GST Tax', align: 'right', sortValue: (r) => r.tax, render: (r) => fmtInr(r.tax) },
      { key: 'withTax', header: 'Refund With GST', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-rose-700 dark:text-rose-300">{fmtInr(r.withTax)}</span> },
    ],
    []
  );

  const formatInrAxis = useCallback((v, compact = false) => formatCompactInrAxis(v, compact), []);

  if (loading) {
    return (
      <div className="min-h-screen w-full space-y-3 bg-slate-50 px-2.5 py-4 sm:px-4 dark:bg-slate-950">
        <div className="h-14 animate-pulse rounded-xl bg-white shadow-xs dark:bg-slate-900" />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-white shadow-xs dark:bg-slate-900" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl bg-white shadow-xs dark:bg-slate-900" />
      </div>
    );
  }

  const poSum = model.purchaseOrders.summary;
  const rmSum = model.rawMaterials.summary;
  const prodSum = model.production.summary;
  const psSum = model.productStock.summary;
  const sSum = model.sales.summary;

  const deletedPoRows = model.purchaseOrders.orders.filter((p) => p.isDeleted);
  const wasteAdjCombinedRows = [
    ...model.rawMaterials.wasteRows.map((w) => ({
      id: `w-${w.id}`,
      date: w.date,
      code: w.code,
      name: w.name,
      source: 'RM WASTAGE',
      referenceNo: w.referenceNo,
      quantity: -Math.abs(w.quantity),
      uom: w.uom,
      exclTax: -Math.abs(w.exclTax),
      tax: -Math.abs(w.tax),
      withTax: -Math.abs(w.withTax),
      notes: w.remarks,
    })),
    ...model.rawMaterials.adjustmentRows.map((a) => {
      const sign = a.type === 'ADDITION' ? 1 : -1;
      return {
        id: `a-${a.id}`,
        date: a.date,
        code: a.code,
        name: a.name,
        source: `ADJ (${a.type})`,
        referenceNo: a.createdBy,
        quantity: sign * Math.abs(a.quantity),
        uom: a.uom,
        exclTax: sign * Math.abs(a.exclTax),
        tax: sign * Math.abs(a.tax),
        withTax: sign * Math.abs(a.withTax),
        notes: a.notes,
      };
    }),
  ];

  return (
    <div
      ref={topRef}
      className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50/90 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      {/* ── Top Title & Controls ── */}
      <div className="border-b border-slate-200/80 bg-white px-2.5 py-2.5 sm:px-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-xs">
                <Globe className="h-4 w-4" aria-hidden="true" />
              </span>
              <h1 className="text-sm font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                {companyName} — Overall ERP Executive Audit Report
              </h1>
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                All Modules Reconciled Live
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {model.periodDateRange} · Snapshot: {fmtDateISO(model.snapshotTimestamp)} · Purchase Orders (Incl. Deleted), Raw Materials & Lot PO Rates, Standard Production, Product Stock & Sales / Returns.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <OnOffSegmentedToggle
              label="Chart"
              icon={BarChart3}
              isOn={visibility.hasAnyChartVisible}
              onTurnOn={turnAllChartsOn}
              onTurnOff={turnAllChartsOff}
            />
            <OnOffSegmentedToggle
              label="Table"
              icon={Table2}
              isOn={visibility.hasAnyTableVisible}
              onTurnOn={turnAllTablesOn}
              onTurnOff={turnAllTablesOff}
            />
            <div className="hidden h-5 w-px bg-slate-200 sm:block dark:bg-slate-700" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-1">
              {[
                { key: 'bar', label: 'Bar' },
                { key: 'stacked', label: 'Stacked' },
                { key: 'combo', label: 'Combo' },
                { key: 'line', label: 'Line' },
                { key: 'area', label: 'Area' },
                { key: 'pie', label: 'Donut' },
                { key: 'radar', label: 'Radar' },
                { key: 'table', label: 'Data' },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    turnAllChartsOn();
                    setGlobalChartSwitch((prev) => ({ type: t.key, seq: prev.seq + 1 }));
                  }}
                  className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                    visibility.hasAnyChartVisible && globalChartSwitch.type === t.key
                      ? 'border-blue-600 bg-blue-600 text-white shadow-2xs'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Sticky Color-Coded Section Navigator ── */}
      <div className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 px-2.5 py-1.5 backdrop-blur-sm sm:px-4 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
            {NAV_SECTIONS.map((sec) => {
              const isActive = activeNav === sec.id;
              const isVisited = visitedNavs.has(sec.id);
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                    isActive ? sec.activeCls : sec.pillCls
                  }`}
                >
                  <span>{sec.label}</span>
                  {isVisited && !isActive ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <OnOffSegmentedToggle
              label="Chart"
              icon={BarChart3}
              isOn={visibility.hasAnyChartVisible}
              onTurnOn={turnAllChartsOn}
              onTurnOff={turnAllChartsOff}
              compact
            />
            <OnOffSegmentedToggle
              label="Table"
              icon={Table2}
              isOn={visibility.hasAnyTableVisible}
              onTurnOn={turnAllTablesOn}
              onTurnOff={turnAllTablesOff}
              compact
            />
          </div>
        </div>
      </div>

      {/* ── Main Content ── */}
      <div className="w-full space-y-3 px-2.5 py-3 sm:px-4">
        {loadError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
            {loadError}
          </div>
        ) : null}

        {/* 1. EXECUTIVE CROSS-MODULE SUMMARY */}
        <AuditSectionCard
          id="summary"
          title="Executive Enterprise Summary (5-Module Overview)"
          subtitle="Click any card below to jump directly to the live operational module"
          badge="Excl. GST · Tax · Incl. GST"
          icon={Activity}
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <TaxBreakdownKpiCard
              title="1. Purchase Orders (Active)"
              primaryValue={fmtInr(poSum.active.withTax)}
              primaryLabel={`${poSum.activeCount} POs`}
              subText={`+ ${poSum.deletedCount} Deleted PO (${fmtInr(poSum.deleted.withTax)})`}
              exclTax={poSum.active.exclTax}
              taxAmt={poSum.active.tax}
              withTax={poSum.active.withTax}
              fmtInrFn={fmtInr}
              tone="blue"
              icon={ShoppingCart}
              redirectLabel="Purchase Orders"
              extraItems={[
                { label: 'Paid (Cap)', value: fmtInr(poSum.active.cappedPaid), valueCls: 'text-emerald-700 dark:text-emerald-300' },
                { label: 'Due Bal', value: fmtInr(poSum.active.dueAmount), valueCls: poSum.active.dueAmount > 0 ? 'text-rose-600 dark:text-rose-400' : '' },
              ]}
              onClick={() => navigate('/purchase-orders')}
            />
            <TaxBreakdownKpiCard
              title="2. Raw Material Closing Stock"
              primaryValue={fmtInr(rmSum.currentStock.withTax)}
              primaryLabel={`${rmSum.activeStockCount}/${rmSum.totalMaterials} OK`}
              subText={`Used: ${fmtInr(rmSum.productionUsed.withTax)} · IN: ${fmtInr(rmSum.totalIn.withTax)}`}
              exclTax={rmSum.currentStock.exclTax}
              taxAmt={rmSum.currentStock.tax}
              withTax={rmSum.currentStock.withTax}
              fmtInrFn={fmtInr}
              tone="orange"
              icon={Wheat}
              redirectLabel="RM Audit"
              extraItems={[
                { label: 'WIP Stock', value: fmtQty(rmSum.wip.qty, 2) },
                { label: 'Lot Used PO Val', value: fmtInr(rmSum.lotTotals.usedWithTax) },
              ]}
              onClick={() => navigate('/reports/rawmaterialsreports')}
            />
            <TaxBreakdownKpiCard
              title="3. Standard Production"
              primaryValue={fmtInr(prodSum.totalGrandCost)}
              primaryLabel={`${prodSum.totalBatches} Batches`}
              subText={`Yield: ${fmtQty(prodSum.totalGoodQty, 2)} pcs (${prodSum.overallEfficiencyPct}% eff.)`}
              exclTax={prodSum.totalRmSubTotal}
              taxAmt={prodSum.totalConversionCost}
              withTax={prodSum.totalGrandCost}
              fmtInrFn={fmtInr}
              tone="indigo"
              icon={Factory}
              redirectLabel="Floor Batches"
              extraItems={[
                { label: 'Base Mix', value: fmtInr(prodSum.totalBaseMixCost) },
                { label: 'EB + Labour', value: fmtInr(prodSum.totalEbCost + prodSum.totalLabourCost) },
              ]}
              onClick={() => navigate('/production/standard')}
            />
            <TaxBreakdownKpiCard
              title="4. Finished Product Stock"
              primaryValue={fmtInr(psSum.currentStock.withTax)}
              primaryLabel={`${fmtQty(psSum.currentStock.qty, 2)} units`}
              subText={`Cost Valuation: ${fmtInr(psSum.currentStock.costTotal)}`}
              exclTax={psSum.currentStock.exclTax}
              taxAmt={psSum.currentStock.tax}
              withTax={psSum.currentStock.withTax}
              fmtInrFn={fmtInr}
              tone="emerald"
              icon={Package}
              redirectLabel="Product Report"
              extraItems={[
                { label: 'Prod IN', value: fmtQty(psSum.productionIn.qty, 2) },
                { label: 'Available', value: fmtQty(psSum.availableStock.qty, 2) },
              ]}
              onClick={() => navigate('/reports/product-stock')}
            />
            <TaxBreakdownKpiCard
              title="5. Sales Invoices & Profit"
              primaryValue={fmtInr(sSum.invoices.withTax)}
              primaryLabel={`${sSum.invoices.count} Invoices`}
              subText={`With Cost: ${fmtInr(sSum.invoices.costAmount)} · Profit: ${fmtInr(sSum.invoices.profitAmount)}`}
              exclTax={sSum.invoices.exclTax}
              taxAmt={sSum.invoices.tax}
              withTax={sSum.invoices.withTax}
              fmtInrFn={fmtInr}
              tone="emerald"
              icon={Receipt}
              redirectLabel="Sales List"
              extraItems={[
                { label: 'SO / QT Pipe', value: fmtInr(sSum.salesOrders.open.withTax + sSum.quotations.open.withTax) },
                { label: 'Margin', value: `${sSum.invoices.marginPct}%` },
              ]}
              onClick={() => navigate('/sales/list')}
            />
          </div>
        </AuditSectionCard>

        {/* 2. PURCHASE ORDERS SECTION */}
        <AuditSectionCard
          id="po-section"
          title="1. Purchase Orders Audit (Active + Deleted + Payment & GST)"
          subtitle="Click cards or rows to open Purchase Orders"
          badge={`${poSum.activeCount} Active · ${poSum.deletedCount} Deleted`}
          icon={ShoppingCart}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="flex flex-wrap items-center gap-1.5">
              <OnOffSegmentedToggle
                label="Chart"
                icon={BarChart3}
                isOn={visibility.charts.po}
                onTurnOn={() => setSectionCharts('po', true)}
                onTurnOff={() => setSectionCharts('po', false)}
                compact
              />
              <OnOffSegmentedToggle
                label="Table"
                icon={Table2}
                isOn={visibility.tables.po}
                onTurnOn={() => setSectionTables('po', true)}
                onTurnOff={() => setSectionTables('po', false)}
                compact
              />
              <button
                type="button"
                onClick={() => navigate('/purchase-orders')}
                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
              >
                <span>Open /purchase-orders</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <TaxBreakdownKpiCard
              title="Active POs Total"
              primaryValue={fmtInr(poSum.active.withTax)}
              primaryLabel={`${poSum.activeCount} POs`}
              subText={`Chg: ${fmtInr(poSum.active.otherCharges)} · Rnd: ${fmtInr(poSum.active.roundOff)}`}
              exclTax={poSum.active.exclTax}
              taxAmt={poSum.active.tax}
              withTax={poSum.active.withTax}
              fmtInrFn={fmtInr}
              tone="blue"
              icon={ShoppingCart}
              redirectLabel="All POs"
              onClick={() => navigate('/purchase-orders')}
            />
            <TaxBreakdownKpiCard
              title="PO Paid (Settled)"
              primaryValue={fmtInr(poSum.active.cappedPaid)}
              primaryLabel={`${poSum.active.paidCount} PAID`}
              subText={`Raw Paid Ledger: ${fmtInr(poSum.active.rawPaid)} (Overpaid: ${fmtInr(poSum.active.overpaid)})`}
              exclTax={poSum.byPaymentStatus.find((x) => x.paymentStatus === 'PAID')?.paidExclTax || 0}
              taxAmt={poSum.byPaymentStatus.find((x) => x.paymentStatus === 'PAID')?.paidTax || 0}
              withTax={poSum.active.cappedPaid}
              fmtInrFn={fmtInr}
              tone="emerald"
              icon={CreditCard}
              redirectLabel="Paid POs"
              onClick={() => navigate('/purchase-orders?paymentStatus=PAID')}
            />
            <TaxBreakdownKpiCard
              title="PO Unpaid / Due"
              primaryValue={fmtInr(poSum.active.dueAmount)}
              primaryLabel={`${poSum.active.unpaidCount + poSum.active.partialCount} POs`}
              subText={`${poSum.active.unpaidCount} Unpaid · ${poSum.active.partialCount} Partial`}
              exclTax={poSum.byPaymentStatus.find((x) => x.paymentStatus === 'UNPAID')?.dueExclTax || 0}
              taxAmt={poSum.byPaymentStatus.find((x) => x.paymentStatus === 'UNPAID')?.dueTax || 0}
              withTax={poSum.active.dueAmount}
              fmtInrFn={fmtInr}
              tone={poSum.active.dueAmount > 0 ? 'orange' : 'emerald'}
              icon={Wallet}
              redirectLabel="Unpaid POs"
              onClick={() => navigate('/purchase-orders?paymentStatus=UNPAID')}
            />
            <TaxBreakdownKpiCard
              title="Deleted Purchase Orders"
              primaryValue={fmtInr(poSum.deleted.withTax)}
              primaryLabel={`${poSum.deletedCount} Deleted`}
              subText={`Combined Incl. Deleted: ${fmtInr(poSum.combined.withTax)} (${poSum.totalCount} POs)`}
              exclTax={poSum.deleted.exclTax}
              taxAmt={poSum.deleted.tax}
              withTax={poSum.deleted.withTax}
              fmtInrFn={fmtInr}
              tone="rose"
              icon={Trash2}
              redirectLabel="View Tab"
              onClick={() => {
                setPoTab('deleted');
                setSectionTables('po', true);
              }}
            />
          </div>

          {/* Purchase Orders Comparison Charts */}
          {visibility.charts.po ? (
            <div className="mb-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="PO Settlement & Status Comparison (Incl. Deleted)"
              subtitle="Without GST, Paid & Unpaid Due across every PO status"
              data={model.charts.poStatusBreakdownChart}
              defaultType="bar"
              globalSwitch={globalChartSwitch}
              stackedKeys={['paid', 'due']}
              comboBarKeys={['paid', 'due']}
              comboLineKey="withTax"
              comboLineLabel="Total With GST"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'paid', label: 'Paid', color: REPORT_CHART_COLORS.emerald },
                { key: 'due', label: 'Unpaid Due', color: REPORT_CHART_COLORS.rose },
                { key: 'withTax', label: 'Total With GST', color: REPORT_CHART_COLORS.indigo },
              ]}
              onDrillDown={() => navigate('/purchase-orders')}
              drillDownLabel="Open POs"
              isDark={isDark}
            />
            <MultiTypeChartCard
              title="Top 10 Suppliers Spend & Payment Comparison"
              subtitle="Vendor billing Without GST vs GST Tax vs Balance Due"
              data={model.charts.poBySupplierTop10}
              orientation="horizontal"
              defaultType="stacked"
              globalSwitch={globalChartSwitch}
              stackedKeys={['paid', 'due']}
              comboBarKeys={['exclTax', 'tax']}
              comboLineKey="withTax"
              comboLineLabel="Total With GST"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                { key: 'paid', label: 'Paid', color: REPORT_CHART_COLORS.emerald },
                { key: 'due', label: 'Due', color: REPORT_CHART_COLORS.rose },
                { key: 'withTax', label: 'Total With GST', color: REPORT_CHART_COLORS.indigo },
              ]}
              onDrillDown={() => navigate('/purchase-orders')}
              drillDownLabel="Supplier POs"
              isDark={isDark}
            />
          </div>
          ) : null}

          {visibility.tables.po ? (
            <>
              <SubTabBar
            activeKey={poTab}
            onChange={setPoTab}
            tabs={[
              { key: 'orders', label: 'All POs (Active + Deleted)', count: model.purchaseOrders.orders.length },
              { key: 'statuses', label: 'By Status (Draft / Ordered / Received / Deleted)', count: poSum.byPoStatus.length },
              { key: 'deleted', label: 'Deleted POs Only', count: deletedPoRows.length },
            ]}
          />

          {poTab === 'orders' ? (
            <ReportDataTable
              rows={model.purchaseOrders.orders}
              columns={poCols}
              searchPlaceholder="Search PO ref, supplier, material, status..."
              filters={[
                { key: 'poStatus', label: 'PO Status', options: [...new Set(model.purchaseOrders.orders.map((r) => r.poStatus))], getValue: (r) => r.poStatus },
                { key: 'paymentStatus', label: 'Payment', options: [...new Set(model.purchaseOrders.orders.map((r) => r.paymentStatus))], getValue: (r) => r.paymentStatus },
              ]}
              dimRowPredicate={(r) => r.isDeleted}
              onRowClick={openPo}
              csvFileName="overall-purchase-orders.csv"
            />
          ) : poTab === 'statuses' ? (
            <ReportDataTable
              rows={poSum.byPoStatus}
              columns={poStatusCols}
              searchPlaceholder="Filter status..."
              onRowClick={(r) => {
                if (r?.status === 'DELETED') setPoTab('deleted');
                else if (r?.status) navigate(`/purchase-orders?status=${encodeURIComponent(r.status)}`);
              }}
              csvFileName="overall-po-statuses.csv"
            />
          ) : (
            <ReportDataTable
              rows={deletedPoRows}
              columns={poCols}
              searchPlaceholder="Search deleted POs..."
              emptyMessage="No deleted purchase orders recorded."
              csvFileName="overall-deleted-purchase-orders.csv"
            />
          )}
            </>
          ) : null}
        </AuditSectionCard>

        {/* 3. RAW MATERIALS SECTION */}
        <AuditSectionCard
          id="rm-section"
          title="2. Raw Materials Audit (IN, WIP, Used, Waste, Adj, Resale, Current & PO-Rate Lots)"
          subtitle="Every metric shows Excl. Tax, GST Tax & Incl. Tax · Click to open /reports/rawmaterialsreports or RM ledger"
          badge={`${rmSum.totalMaterials} RMs · ${rmSum.lotTotals.lotCount} Lots`}
          icon={Wheat}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="flex flex-wrap items-center gap-1.5">
              <OnOffSegmentedToggle
                label="Chart"
                icon={BarChart3}
                isOn={visibility.charts.rm}
                onTurnOn={() => setSectionCharts('rm', true)}
                onTurnOff={() => setSectionCharts('rm', false)}
                compact
              />
              <OnOffSegmentedToggle
                label="Table"
                icon={Table2}
                isOn={visibility.tables.rm}
                onTurnOn={() => setSectionTables('rm', true)}
                onTurnOff={() => setSectionTables('rm', false)}
                compact
              />
              <button
                type="button"
                onClick={() => navigate('/reports/rawmaterialsreports')}
                className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
              >
                <span>Open /reports/rawmaterialsreports</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <TaxBreakdownKpiCard
              title="Total Entire IN Stock"
              primaryValue={fmtQty(rmSum.totalIn.qty, 2)}
              primaryLabel="GRN Received Qty"
              subText="Approved inward receipts"
              exclTax={rmSum.totalIn.exclTax}
              taxAmt={rmSum.totalIn.tax}
              withTax={rmSum.totalIn.withTax}
              fmtInrFn={fmtInr}
              tone="blue"
              icon={Boxes}
              redirectLabel="IN-OUT Ledger"
              onClick={() => navigate('/rm/stock/in-out?period=all')}
            />
            <TaxBreakdownKpiCard
              title="Work-In-Progress (WIP)"
              primaryValue={fmtQty(rmSum.wip.qty, 2)}
              primaryLabel="Floor Running"
              subText="Allocated to active batches"
              exclTax={rmSum.wip.exclTax}
              taxAmt={rmSum.wip.tax}
              withTax={rmSum.wip.withTax}
              fmtInrFn={fmtInr}
              tone="orange"
              icon={Flame}
              redirectLabel="RM Stock"
              onClick={() => navigate('/rm/stock')}
            />
            <TaxBreakdownKpiCard
              title="Production Used Stock"
              primaryValue={fmtQty(rmSum.productionUsed.qty, 2)}
              primaryLabel="Consumed"
              subText={`Lot PO Cost: ${fmtInr(rmSum.lotTotals.usedWithTax)}`}
              exclTax={rmSum.productionUsed.exclTax}
              taxAmt={rmSum.productionUsed.tax}
              withTax={rmSum.productionUsed.withTax}
              fmtInrFn={fmtInr}
              tone="indigo"
              icon={Factory}
              redirectLabel="RM Report"
              onClick={() => navigate('/reports/rawmaterialsreports')}
            />
            <TaxBreakdownKpiCard
              title="Available & Current Stock"
              primaryValue={fmtQty(rmSum.currentStock.qty, 2)}
              primaryLabel={`Avl: ${fmtQty(rmSum.availableStock.qty, 2)}`}
              subText={`${rmSum.activeStockCount} In Stock · ${rmSum.zeroStockCount} Zero · ${rmSum.categoryCount} Cats`}
              exclTax={rmSum.currentStock.exclTax}
              taxAmt={rmSum.currentStock.tax}
              withTax={rmSum.currentStock.withTax}
              fmtInrFn={fmtInr}
              tone="emerald"
              icon={PackageCheck}
              redirectLabel="RM Stock"
              extraItems={[
                { label: 'Avl Excl Tax', value: fmtInr(rmSum.availableStock.exclTax) },
                { label: 'Avl Incl Tax', value: fmtInr(rmSum.availableStock.withTax) },
              ]}
              onClick={() => navigate('/rm/stock')}
            />
          </div>

          <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <TaxBreakdownKpiCard
              title="RM Wastage Stock"
              primaryValue={fmtQty(rmSum.wastage.qty, 2)}
              primaryLabel={`${rmSum.wastage.count} Entries`}
              subText="Direct raw material scrap/expiry waste"
              exclTax={rmSum.wastage.exclTax}
              taxAmt={rmSum.wastage.tax}
              withTax={rmSum.wastage.withTax}
              fmtInrFn={fmtInr}
              tone="rose"
              icon={AlertTriangle}
              redirectLabel="RM Waste"
              onClick={() => navigate('/waste/raw-material')}
            />
            <TaxBreakdownKpiCard
              title="RM Adjustment Stock"
              primaryValue={fmtQty(rmSum.adjustments.netQty, 2)}
              primaryLabel={`${rmSum.adjustments.count} Adjustments`}
              subText={`+${fmtQty(rmSum.adjustments.addQty, 2)} Add / -${fmtQty(rmSum.adjustments.subQty, 2)} Sub`}
              exclTax={rmSum.adjustments.exclTax}
              taxAmt={rmSum.adjustments.tax}
              withTax={rmSum.adjustments.withTax}
              fmtInrFn={fmtInr}
              tone="orange"
              icon={RotateCcw}
              redirectLabel="Adjustments"
              onClick={() => navigate('/rm/stock-adjustment/list')}
            />
            <TaxBreakdownKpiCard
              title="RM Resale & Packing (/sales/order)"
              primaryValue={fmtInr(rmSum.resale.withTax)}
              primaryLabel={`${rmSum.resale.count} Invoiced (${fmtQty(rmSum.resale.qty, 2)})`}
              subText={`Waiting QT/SO: ${fmtQty(rmSum.resale.waitingQty, 2)} qty (${fmtInr(rmSum.resale.waitingWithTax)})`}
              exclTax={rmSum.resale.exclTax}
              taxAmt={rmSum.resale.tax}
              withTax={rmSum.resale.withTax}
              fmtInrFn={fmtInr}
              tone="indigo"
              icon={Receipt}
              redirectLabel="Sales Orders"
              onClick={() => navigate('/sales/list')}
            />
          </div>

          {/* Raw Materials Comparison Charts */}
          {visibility.charts.rm ? (
            <div className="mb-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="Raw Materials Flow Valuation (IN -> Used -> Stock)"
              subtitle="Tax breakdown across IN, Prod Used, Lot PO Used, WIP & Closing Stock"
              data={model.charts.rmLifecycleComparison}
              defaultType="bar"
              globalSwitch={globalChartSwitch}
              stackedKeys={['exclTax', 'tax']}
              comboBarKeys={['exclTax', 'tax']}
              comboLineKey="withTax"
              comboLineLabel="With Tax Total"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With Tax Total', color: REPORT_CHART_COLORS.emerald },
              ]}
              onDrillDown={() => navigate('/reports/rawmaterialsreports')}
              drillDownLabel="Full RM Audit"
              isDark={isDark}
            />
            <MultiTypeChartCard
              title="Top Consumed PO Lots vs Remaining Value"
              subtitle="Purchased PO rate consumed value vs remaining lot value"
              data={model.charts.rmTopUsedLotsChart}
              orientation="horizontal"
              defaultType="stacked"
              globalSwitch={globalChartSwitch}
              stackedKeys={['usedExclTax', 'usedTax']}
              comboBarKeys={['usedWithTax', 'remWithTax']}
              comboLineKey="usedWithTax"
              comboLineLabel="Used Incl. Tax"
              primaryMetricKey="usedWithTax"
              pieKey="usedWithTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'usedExclTax', label: 'Used Excl. Tax', color: REPORT_CHART_COLORS.orange },
                { key: 'usedTax', label: 'Used GST Tax', color: REPORT_CHART_COLORS.amber },
                { key: 'usedWithTax', label: 'Used With Tax', color: REPORT_CHART_COLORS.rose },
                { key: 'remWithTax', label: 'Remaining Value', color: REPORT_CHART_COLORS.emerald },
              ]}
              onDrillDown={() => navigate('/rm/stock/in-out?period=all')}
              drillDownLabel="RM Lot Audit"
              isDark={isDark}
            />
          </div>
          ) : null}

          {visibility.tables.rm ? (
            <>
              <SubTabBar
            activeKey={rmTab}
            onChange={setRmTab}
            tabs={[
              { key: 'lots', label: 'Lot-Wise Consumed Cost (PO Rate)', count: model.rawMaterials.lotUsage.length },
              { key: 'ledger', label: 'All Raw Materials Stock Ledger', count: model.rawMaterials.materials.length },
              { key: 'resale', label: 'Sales RM & Packing (/sales/order)', count: model.rawMaterials.resaleRows.length },
              { key: 'waste_adj', label: 'Wastage & Stock Adjustments', count: wasteAdjCombinedRows.length },
            ]}
          />

          {rmTab === 'lots' ? (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  Lot-Wise Used Total ({rmSum.lotTotals.usedLotCount} Used Lots):{' '}
                  <strong className="text-slate-900 dark:text-white">Excl: {fmtInr(rmSum.lotTotals.usedExclTax)}</strong> +{' '}
                  <strong className="text-amber-700 dark:text-amber-300">GST: {fmtInr(rmSum.lotTotals.usedTax)}</strong> ={' '}
                  <strong className="text-blue-700 dark:text-blue-300">Incl: {fmtInr(rmSum.lotTotals.usedWithTax)}</strong>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Remaining Lots Value: <strong>{fmtInr(rmSum.lotTotals.remWithTax)}</strong> (Excl: {fmtInr(rmSum.lotTotals.remExclTax)})
                </span>
              </div>
              <ReportDataTable
                rows={model.rawMaterials.lotUsage}
                columns={lotUsageCols}
                searchPlaceholder="Search RM code, name, lot no, PO ref, batch..."
                filters={[
                  { key: 'status', label: 'Lot Status', options: [...new Set(model.rawMaterials.lotUsage.map((r) => r.status))], getValue: (r) => r.status },
                  { key: 'category', label: 'Category', options: [...new Set(model.rawMaterials.lotUsage.map((r) => r.category))], getValue: (r) => r.category },
                ]}
                hideZeroPredicate={(r) => r.usedQty <= 0}
                hideZeroLabel="Used lots only"
                onRowClick={openRmMaterial}
                csvFileName="overall-rm-lot-po-cost.csv"
              />
            </>
          ) : rmTab === 'ledger' ? (
            <ReportDataTable
              rows={model.rawMaterials.materials}
              columns={rmLedgerCols}
              searchPlaceholder="Search code, raw material, category..."
              filters={[
                { key: 'category', label: 'Category', options: [...new Set(model.rawMaterials.materials.map((r) => r.category))], getValue: (r) => r.category },
              ]}
              hideZeroPredicate={(r) => r.currentQty <= 0 && r.inQty <= 0 && r.outQty <= 0}
              hideZeroLabel="Active RM only"
              onRowClick={openRmMaterial}
              csvFileName="overall-rm-ledger.csv"
            />
          ) : rmTab === 'resale' ? (
            <ReportDataTable
              rows={model.rawMaterials.resaleRows}
              columns={rmResaleCols}
              searchPlaceholder="Search order doc, RM code, customer..."
              onRowClick={openSalesDoc}
              emptyMessage="No raw material sales orders or invoices found."
              csvFileName="overall-rm-resale-orders.csv"
            />
          ) : (
            <ReportDataTable
              rows={wasteAdjCombinedRows}
              columns={[
                { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
                { key: 'name', header: 'Raw Material' },
                { key: 'source', header: 'Type', render: (r) => <StatusPill value={r.source} /> },
                { key: 'referenceNo', header: 'Ref / By' },
                { key: 'quantity', header: 'Qty Delta', align: 'right', sortValue: (r) => r.quantity, render: (r) => `${fmtQty(r.quantity, 4)} ${r.uom}` },
                { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                { key: 'tax', header: 'GST Tax', align: 'right', render: (r) => fmtInr(r.tax) },
                { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span> },
                { key: 'notes', header: 'Reason / Notes' },
              ]}
              searchPlaceholder="Search wastage & adjustments..."
              csvFileName="overall-rm-waste-adjustments.csv"
            />
          )}
            </>
          ) : null}
        </AuditSectionCard>

        {/* 4. STANDARD PRODUCTION SECTION */}
        <AuditSectionCard
          id="prod-section"
          title="3. Standard Production Audit (/production/standard)"
          subtitle="Click any batch row to inspect full Clean Sheet costing & day-by-day execution"
          badge={`${prodSum.totalBatches} Batches · ${prodSum.totalDaysCount} Production Days`}
          icon={Factory}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="flex flex-wrap items-center gap-1.5">
              <OnOffSegmentedToggle
                label="Chart"
                icon={BarChart3}
                isOn={visibility.charts.prod}
                onTurnOn={() => setSectionCharts('prod', true)}
                onTurnOff={() => setSectionCharts('prod', false)}
                compact
              />
              <OnOffSegmentedToggle
                label="Table"
                icon={Table2}
                isOn={visibility.tables.prod}
                onTurnOn={() => setSectionTables('prod', true)}
                onTurnOff={() => setSectionTables('prod', false)}
                compact
              />
              <button
                type="button"
                onClick={() => navigate('/production/standard')}
                className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300"
              >
                <span>Open /production/standard</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
            <CompactStatTile
              label="Total Batch Cost"
              value={fmtInr(prodSum.totalGrandCost)}
              sub={`Avg: ${fmtInr(prodSum.avgUnitCost)} / unit`}
              tone="orange"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Base Mix Cost"
              value={fmtInr(prodSum.totalBaseMixCost)}
              sub={`Alloc: ${fmtInr(prodSum.totalAllocatedBaseMixCost)}`}
              tone="indigo"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Added RM & Pack"
              value={fmtInr(prodSum.totalAddedRmCost)}
              sub={`All RM Sub: ${fmtInr(prodSum.totalRmSubTotal)}`}
              tone="blue"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Electricity (EB)"
              value={fmtInr(prodSum.totalEbCost)}
              sub={`${fmtQty(prodSum.totalEbKwh, 2)} kWh`}
              tone="amber"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Direct Labour"
              value={fmtInr(prodSum.totalLabourCost)}
              sub={`${prodSum.totalDaysCount} floor days`}
              tone="purple"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Factory Overheads"
              value={fmtInr(prodSum.totalOverheadCost)}
              sub={`Scrap/Waste: ${fmtInr(prodSum.totalWastageAmt)}`}
              tone="slate"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Post-Evap Mix"
              value={`${fmtQty(prodSum.totalPostEvapLtr, 2)} L`}
              sub={`Pre: ${fmtQty(prodSum.totalPreEvapLtr, 1)} L (-${fmtQty(prodSum.totalEvapLossLtr, 1)} L)`}
              tone="blue"
              onClick={() => navigate('/production/standard')}
            />
            <CompactStatTile
              label="Good Yield Output"
              value={fmtQty(prodSum.totalGoodQty, 2)}
              sub={`Plan: ${fmtQty(prodSum.totalPlannedQty, 0)} (${prodSum.overallEfficiencyPct}% Eff)`}
              tone="emerald"
              onClick={() => navigate('/production/standard')}
            />
          </div>

          {/* Standard Production Comparison Charts */}
          {visibility.charts.prod ? (
            <div className="mb-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="Batch-by-Batch Production Cost Comparison"
              subtitle="Stacked Base Mix, Added RM & Packing, Labour & EB cost vs Total Batch Cost"
              data={model.charts.prodBatchComparisonChart}
              defaultType="stacked"
              globalSwitch={globalChartSwitch}
              stackedKeys={['baseMixCost', 'addedRmCost', 'labourCost', 'ebCost', 'overheadCost']}
              comboBarKeys={['baseMixCost', 'addedRmCost', 'labourCost']}
              comboLineKey="totalCost"
              comboLineLabel="Total Batch Cost"
              primaryMetricKey="totalCost"
              pieKey="totalCost"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'baseMixCost', label: 'Base Mix', color: REPORT_CHART_COLORS.blue },
                { key: 'addedRmCost', label: 'Added RM & Pack', color: REPORT_CHART_COLORS.orange },
                { key: 'labourCost', label: 'Direct Labour', color: REPORT_CHART_COLORS.indigo },
                { key: 'ebCost', label: 'Electricity (EB)', color: REPORT_CHART_COLORS.amber },
                { key: 'overheadCost', label: 'Overhead', color: REPORT_CHART_COLORS.slate },
                { key: 'totalCost', label: 'Total Cost', color: REPORT_CHART_COLORS.emerald },
              ]}
              onDrillDown={() => navigate('/production/standard')}
              drillDownLabel="Production Batches"
              isDark={isDark}
            />
            <MultiTypeChartCard
              title="Standard Production Cost Share & Component Analysis"
              subtitle="Base Mix vs Added RMs vs Labour vs EB vs Factory Overheads"
              data={model.charts.productionCostCompositionChart}
              defaultType="pie"
              globalSwitch={globalChartSwitch}
              primaryMetricKey="value"
              pieKey="value"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'value', label: 'Cost Amount (₹)', color: REPORT_CHART_COLORS.orange },
              ]}
              onDrillDown={() => navigate('/production/standard')}
              drillDownLabel="Clean Sheet"
              isDark={isDark}
            />
          </div>
          ) : null}

          {visibility.tables.prod ? (
            <ReportDataTable
              rows={model.production.batches}
              columns={prodBatchCols}
              searchPlaceholder="Search batch ref, base formula, status..."
              filters={[
                { key: 'status', label: 'Status', options: [...new Set(model.production.batches.map((b) => b.status))], getValue: (b) => b.status },
              ]}
              onRowClick={openBatchReport}
              csvFileName="overall-standard-production.csv"
            />
          ) : null}
        </AuditSectionCard>

        {/* 5. FINISHED PRODUCT STOCK SECTION */}
        <AuditSectionCard
          id="product-section"
          title="4. Finished Product Stock Audit (/reports/product-stock)"
          subtitle="Production IN, Invoice OUT, Sample OUT, Waiting List (QT/SO), Available, Current, Waste & Lots"
          badge={`${psSum.totalProducts} SKUs · ${psSum.stockedCount} In Stock`}
          icon={Package}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="flex flex-wrap items-center gap-1.5">
              <OnOffSegmentedToggle
                label="Chart"
                icon={BarChart3}
                isOn={visibility.charts.product}
                onTurnOn={() => setSectionCharts('product', true)}
                onTurnOff={() => setSectionCharts('product', false)}
                compact
              />
              <OnOffSegmentedToggle
                label="Table"
                icon={Table2}
                isOn={visibility.tables.product}
                onTurnOn={() => setSectionTables('product', true)}
                onTurnOff={() => setSectionTables('product', false)}
                compact
              />
              <button
                type="button"
                onClick={() => navigate('/reports/product-stock')}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <span>Open /reports/product-stock</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <TaxBreakdownKpiCard
              title="Product Production IN"
              primaryValue={fmtQty(psSum.productionIn.qty, 2)}
              primaryLabel="Manufactured Units"
              subText={`Cost Valuation: ${fmtInr(psSum.productionIn.costTotal)}`}
              exclTax={psSum.productionIn.exclTax}
              taxAmt={psSum.productionIn.tax}
              withTax={psSum.productionIn.withTax}
              fmtInrFn={fmtInr}
              tone="blue"
              icon={Factory}
              redirectLabel="Product Audit"
              onClick={() => navigate('/reports/product-stock')}
            />
            <TaxBreakdownKpiCard
              title="Invoice OUT & Sample OUT"
              primaryValue={fmtQty(psSum.invoiceOut.qty + psSum.sampleOut.qty, 2)}
              primaryLabel={`Inv: ${fmtQty(psSum.invoiceOut.qty, 2)} · Smp: ${fmtQty(psSum.sampleOut.qty, 2)}`}
              subText={`Cost: Inv ${fmtInr(psSum.invoiceOut.costTotal)} | Smp ${fmtInr(psSum.sampleOut.costTotal)}`}
              exclTax={psSum.invoiceOut.exclTax}
              taxAmt={psSum.invoiceOut.tax}
              withTax={psSum.invoiceOut.withTax}
              fmtInrFn={fmtInr}
              tone="orange"
              icon={Receipt}
              redirectLabel="Product Stock"
              onClick={() => navigate('/products/stock')}
            />
            <TaxBreakdownKpiCard
              title="Waiting List (QT / SO)"
              primaryValue={fmtQty(psSum.waiting.qty, 2)}
              primaryLabel={`${psSum.waiting.count} Pending Docs`}
              subText="Reserved for open Quotations & Sales Orders"
              exclTax={psSum.waiting.exclTax}
              taxAmt={psSum.waiting.tax}
              withTax={psSum.waiting.withTax}
              fmtInrFn={fmtInr}
              tone="indigo"
              icon={Layers}
              redirectLabel="Waiting Orders"
              onClick={() => navigate('/reports/product-stock')}
            />
            <TaxBreakdownKpiCard
              title="Available & Physical Stock"
              primaryValue={fmtQty(psSum.currentStock.qty, 2)}
              primaryLabel={`Avl: ${fmtQty(psSum.availableStock.qty, 2)}`}
              subText={`Cost Val: ${fmtInr(psSum.currentStock.costTotal)} · ${psSum.lowStockCount} Low Stk`}
              exclTax={psSum.currentStock.exclTax}
              taxAmt={psSum.currentStock.tax}
              withTax={psSum.currentStock.withTax}
              fmtInrFn={fmtInr}
              tone="emerald"
              icon={CheckCircle2}
              redirectLabel="/products/stock"
              extraItems={[
                { label: 'Waste / Adj', value: `${psSum.wastageQty} / ${psSum.adjustmentsNetQty}` },
                { label: 'Lots', value: String(psSum.stockLotsCount) },
              ]}
              onClick={() => navigate('/products/stock')}
            />
          </div>

          {/* Product Stock Comparison Charts */}
          {visibility.charts.product ? (
            <div className="mb-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="Product Stock Lifecycle: Cost vs Sale Value (GST Split)"
              subtitle="Production IN, Waiting QT/SO, Closing Stock & Invoice OUT comparison"
              data={model.charts.productLifecycleComparison}
              defaultType="combo"
              globalSwitch={globalChartSwitch}
              stackedKeys={['exclTax', 'tax']}
              comboBarKeys={['costVal', 'exclTax', 'tax']}
              comboLineKey="withTax"
              comboLineLabel="Sale With GST"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'costVal', label: 'Cost Valuation', color: REPORT_CHART_COLORS.slate },
                { key: 'exclTax', label: 'Sale Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'Sale With GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              onDrillDown={() => navigate('/reports/product-stock')}
              drillDownLabel="Product Audit"
              isDark={isDark}
            />
            <MultiTypeChartCard
              title="Top Product Categories: Stock Cost vs Sale Value"
              subtitle="Category comparison across Cost Valuation, Excl. GST & Incl. GST"
              data={model.charts.productCategoryComparison}
              orientation="horizontal"
              defaultType="bar"
              globalSwitch={globalChartSwitch}
              stackedKeys={['costVal', 'exclTax']}
              comboBarKeys={['costVal', 'exclTax']}
              comboLineKey="withTax"
              comboLineLabel="Sale With GST"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'costVal', label: 'Cost Val', color: REPORT_CHART_COLORS.orange },
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'With GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              onDrillDown={() => navigate('/products/stock')}
              drillDownLabel="Stock Ledger"
              isDark={isDark}
            />
          </div>
          ) : null}

          {visibility.tables.product ? (
            <>
              <SubTabBar
            activeKey={prodStockTab}
            onChange={setProdStockTab}
            tabs={[
              { key: 'products', label: 'Complete Product Stock Ledger', count: model.productStock.products.length },
              { key: 'lots', label: 'Finished Product Lots (Batch & Cost)', count: model.productStock.lots.length },
              { key: 'alerts', label: 'Low Stock Alerts', count: model.productStock.lowStockAlerts.length },
            ]}
          />

          {prodStockTab === 'products' ? (
            <ReportDataTable
              rows={model.productStock.products}
              columns={productCols}
              searchPlaceholder="Search product code, name, category..."
              filters={[
                { key: 'category', label: 'Category', options: [...new Set(model.productStock.products.map((p) => p.category))], getValue: (p) => p.category },
              ]}
              hideZeroPredicate={(p) => p.currentStock <= 0 && p.prodInQty <= 0 && p.waitingQty <= 0}
              hideZeroLabel="Active / In Stock only"
              defaultHideZero
              onRowClick={openProductHistory}
              csvFileName="overall-product-stock.csv"
            />
          ) : prodStockTab === 'lots' ? (
            <ReportDataTable
              rows={model.productStock.lots}
              columns={productLotCols}
              searchPlaceholder="Search batch lot, product code, prod no..."
              hideZeroPredicate={(l) => l.remainingQty <= 0}
              hideZeroLabel="Active lots only"
              onRowClick={openProductHistory}
              csvFileName="overall-product-lots.csv"
            />
          ) : (
            <ReportDataTable
              rows={model.productStock.lowStockAlerts}
              columns={[
                { key: 'code', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
                { key: 'name', header: 'Product Name' },
                { key: 'category', header: 'Category' },
                { key: 'status', header: 'Severity', render: (r) => <StatusPill value={r.status} /> },
                { key: 'currentStock', header: 'Current', align: 'right', render: (r) => fmtQty(r.currentStock, 2) },
                { key: 'reorderPoint', header: 'Reorder Pt', align: 'right', render: (r) => fmtQty(r.reorderPoint, 2) },
                { key: 'shortfallToReorder', header: 'Shortfall', align: 'right', render: (r) => <span className="font-bold text-rose-600">{fmtQty(r.shortfallToReorder, 2)}</span> },
                { key: 'valInclGst', header: 'Stock Value (With GST)', align: 'right', render: (r) => fmtInr(r.valInclGst) },
              ]}
              searchPlaceholder="Search low stock SKUs..."
              onRowClick={() => navigate('/products/low-stock')}
              csvFileName="overall-low-stock-alerts.csv"
            />
          )}
            </>
          ) : null}
        </AuditSectionCard>

        {/* 6. SALES, COST & PROFIT, CUSTOMERS & RETURNS SECTION */}
        <AuditSectionCard
          id="sales-section"
          title="5. Sales, Quotations, Orders, Sample, Customers & Returns (/sales/list)"
          subtitle="Complete billing revenue with Excl. GST / GST / With GST and With Cost vs Without Cost (Profit)"
          badge={`${model.sales.documents.length} Docs · ${sSum.customers.totalRegistered} Customers`}
          icon={TrendingUp}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="flex flex-wrap items-center gap-1.5">
              <OnOffSegmentedToggle
                label="Chart"
                icon={BarChart3}
                isOn={visibility.charts.sales}
                onTurnOn={() => setSectionCharts('sales', true)}
                onTurnOff={() => setSectionCharts('sales', false)}
                compact
              />
              <OnOffSegmentedToggle
                label="Table"
                icon={Table2}
                isOn={visibility.tables.sales}
                onTurnOn={() => setSectionTables('sales', true)}
                onTurnOff={() => setSectionTables('sales', false)}
                compact
              />
              <button
                type="button"
                onClick={() => navigate('/sales/list')}
                className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300"
              >
                <span>Open /sales/list</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/sales/returns')}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
              >
                <span>Returns</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <TaxBreakdownKpiCard
              title="Invoices & POS Sales"
              primaryValue={fmtInr(sSum.invoices.withTax)}
              primaryLabel={`${sSum.invoices.count} Invoices (${sSum.invoices.qty} units)`}
              subText={`Paid: ${fmtInr(sSum.invoices.paidAmount)} · Due: ${fmtInr(sSum.invoices.dueAmount)}`}
              exclTax={sSum.invoices.exclTax}
              taxAmt={sSum.invoices.tax}
              withTax={sSum.invoices.withTax}
              fmtInrFn={fmtInr}
              tone="emerald"
              icon={Receipt}
              redirectLabel="Invoices"
              extraItems={[
                { label: 'With Cost', value: fmtInr(sSum.invoices.costAmount) },
                { label: 'Without Cost (Profit)', value: `${fmtInr(sSum.invoices.profitAmount)} (${sSum.invoices.marginPct}%)`, valueCls: 'text-emerald-700 dark:text-emerald-300' },
              ]}
              onClick={() => navigate('/sales/list')}
            />
            <TaxBreakdownKpiCard
              title="Sales Orders (All & Open)"
              primaryValue={fmtInr(sSum.salesOrders.all.withTax)}
              primaryLabel={`${sSum.salesOrders.all.count} Orders (${sSum.salesOrders.open.count} Open)`}
              subText={`Open Due Value: ${fmtInr(sSum.salesOrders.open.withTax)}`}
              exclTax={sSum.salesOrders.all.exclTax}
              taxAmt={sSum.salesOrders.all.tax}
              withTax={sSum.salesOrders.all.withTax}
              fmtInrFn={fmtInr}
              tone="orange"
              icon={Archive}
              redirectLabel="Sales Orders"
              extraItems={[
                { label: 'With Cost', value: fmtInr(sSum.salesOrders.all.costAmount) },
                { label: 'Profit Est', value: `${fmtInr(sSum.salesOrders.all.profitAmount)} (${sSum.salesOrders.all.marginPct}%)` },
              ]}
              onClick={() => navigate('/sales/list')}
            />
            <TaxBreakdownKpiCard
              title="Quotations (All & Open)"
              primaryValue={fmtInr(sSum.quotations.all.withTax)}
              primaryLabel={`${sSum.quotations.all.count} Quotes (${sSum.quotations.open.count} Open)`}
              subText={`Open Quotes: ${fmtInr(sSum.quotations.open.withTax)} · Conv: ${sSum.quotations.converted.count}`}
              exclTax={sSum.quotations.all.exclTax}
              taxAmt={sSum.quotations.all.tax}
              withTax={sSum.quotations.all.withTax}
              fmtInrFn={fmtInr}
              tone="blue"
              icon={FileSpreadsheet}
              redirectLabel="Quotations"
              extraItems={[
                { label: 'With Cost', value: fmtInr(sSum.quotations.all.costAmount) },
                { label: 'Profit Est', value: `${fmtInr(sSum.quotations.all.profitAmount)} (${sSum.quotations.all.marginPct}%)` },
              ]}
              onClick={() => navigate('/sales/list')}
            />
            <TaxBreakdownKpiCard
              title="Sample Orders & Sales Returns"
              primaryValue={fmtInr(sSum.netRevenue.withTax)}
              primaryLabel="Net Revenue After Returns"
              subText={`Samples: ${sSum.sampleOrders.count} (${fmtInr(sSum.sampleOrders.costAmount)} cost) · Ret: ${sSum.returns.count}`}
              exclTax={sSum.returns.exclTax}
              taxAmt={sSum.returns.tax}
              withTax={sSum.returns.withTax}
              fmtInrFn={fmtInr}
              tone="rose"
              icon={Users}
              redirectLabel="Sales Returns"
              extraItems={[
                { label: 'Net Profit', value: fmtInr(sSum.netRevenue.profitAfterReturns) },
                { label: 'Cust Due', value: fmtInr(sSum.customers.totalDue) },
              ]}
              onClick={() => navigate('/sales/returns')}
            />
          </div>

          {/* Sales & Returns Comparison Charts */}
          {visibility.charts.sales ? (
            <div className="mb-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="Sales Funnel: Revenue With GST vs With Cost vs Profit"
              subtitle="Compare Quotations, Sales Orders, Invoices & Sales Returns cleanly"
              data={model.charts.salesFunnelChart}
              defaultType="combo"
              globalSwitch={globalChartSwitch}
              stackedKeys={['costAmount', 'profitAmount']}
              comboBarKeys={['costAmount', 'profitAmount', 'tax']}
              comboLineKey="withTax"
              comboLineLabel="Revenue With GST"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'costAmount', label: 'With Cost', color: REPORT_CHART_COLORS.orange },
                { key: 'profitAmount', label: 'Without Cost (Profit)', color: REPORT_CHART_COLORS.emerald },
                { key: 'withTax', label: 'Total With GST', color: REPORT_CHART_COLORS.indigo },
              ]}
              onDrillDown={() => navigate('/sales/list')}
              drillDownLabel="Sales List"
              isDark={isDark}
            />
            <MultiTypeChartCard
              title="Top Customers: Billed Value, Cost, Profit & Pipeline"
              subtitle="Side-by-side customer revenue, cost, net profit & pending SO/QT pipeline"
              data={model.charts.salesCustomerTop10}
              orientation="horizontal"
              defaultType="bar"
              globalSwitch={globalChartSwitch}
              stackedKeys={['costAmount', 'profitAmount']}
              comboBarKeys={['withTax', 'pendingOrderValue']}
              comboLineKey="profitAmount"
              comboLineLabel="Profit"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'withTax', label: 'Invoiced With GST', color: REPORT_CHART_COLORS.blue },
                { key: 'costAmount', label: 'With Cost', color: REPORT_CHART_COLORS.orange },
                { key: 'profitAmount', label: 'Without Cost (Profit)', color: REPORT_CHART_COLORS.emerald },
                { key: 'pendingOrderValue', label: 'Open SO/QT Pipeline', color: REPORT_CHART_COLORS.indigo },
              ]}
              onDrillDown={() => navigate('/sales/list')}
              drillDownLabel="Customers & Orders"
              isDark={isDark}
            />
          </div>
          ) : null}

          {visibility.tables.sales ? (
            <>
              <SubTabBar
            activeKey={salesTab}
            onChange={setSalesTab}
            tabs={[
              { key: 'documents', label: 'Invoices, Sales Orders, Quotations & Samples', count: model.sales.documents.length },
              { key: 'customers', label: 'Customer Ledger (With Cost vs Profit)', count: model.sales.customers.length },
              { key: 'returns', label: 'Sales Returns', count: model.sales.returns.length },
            ]}
          />

          {salesTab === 'documents' ? (
            <ReportDataTable
              rows={model.sales.documents}
              columns={salesDocCols}
              searchPlaceholder="Search doc no, customer, status..."
              filters={[
                { key: 'type', label: 'Type', options: [...new Set(model.sales.documents.map((d) => d.type))], getValue: (d) => d.type },
                { key: 'classification', label: 'Stage', options: [...new Set(model.sales.documents.map((d) => d.classification))], getValue: (d) => d.classification },
              ]}
              dimRowPredicate={(d) => d.isDeleted}
              onRowClick={openSalesDoc}
              csvFileName="overall-sales-documents.csv"
            />
          ) : salesTab === 'customers' ? (
            <ReportDataTable
              rows={model.sales.customers}
              columns={customerCols}
              searchPlaceholder="Search customer name, phone, GSTIN..."
              csvFileName="overall-sales-customers.csv"
            />
          ) : (
            <ReportDataTable
              rows={model.sales.returns}
              columns={returnCols}
              searchPlaceholder="Search return no, invoice, customer..."
              onRowClick={openSalesDoc}
              emptyMessage="No sales returns recorded."
              csvFileName="overall-sales-returns.csv"
            />
          )}
            </>
          ) : null}
        </AuditSectionCard>

        {/* 7. CROSS-MODULE ANALYTICS & COMPARISON CHARTS */}
        <AuditSectionCard
          id="charts-section"
          title="6. Cross-Module Executive Comparison Charts & Details Studio"
          subtitle="All chart types (Bar, Stacked, Combo, Line, Area, Donut, Radar, Data) with interactive Details View across ERP"
          badge="Excl. GST · GST · Incl. GST · Cost vs Profit"
          icon={BarChart3}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <OnOffSegmentedToggle
              label="Chart"
              icon={BarChart3}
              isOn={visibility.charts.charts}
              onTurnOn={() => setSectionCharts('charts', true)}
              onTurnOff={() => setSectionCharts('charts', false)}
              compact
            />
          }
        >
          {visibility.charts.charts ? (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="1. End-to-End ERP Value Chain (Without Tax / Tax / With Tax)"
              subtitle="Procurement -> RM Stock -> Production -> Finished Valuation -> Billed Sales"
              data={model.charts.financialFlowComparison}
              defaultType="combo"
              globalSwitch={globalChartSwitch}
              stackedKeys={['exclTax', 'tax']}
              comboBarKeys={['exclTax', 'tax']}
              comboLineKey="withTax"
              comboLineLabel="With Tax Total"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'exclTax', label: 'Without Tax / RM', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'GST Tax / Conv.', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'Total With Tax', color: REPORT_CHART_COLORS.emerald },
              ]}
              isDark={isDark}
            />

            <MultiTypeChartCard
              title="2. Cross-Module GST Tax Position Comparison"
              subtitle="Input PO Tax vs RM Stock Tax vs Product Valuation Tax vs Sales Output Tax"
              data={model.charts.gstTaxPositionChart}
              defaultType="bar"
              globalSwitch={globalChartSwitch}
              stackedKeys={['exclTax', 'tax']}
              comboBarKeys={['tax']}
              comboLineKey="withTax"
              comboLineLabel="Total With Tax"
              primaryMetricKey="tax"
              pieKey="tax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'tax', label: 'GST Tax Amount', color: REPORT_CHART_COLORS.amber },
                { key: 'exclTax', label: 'Taxable Value (Excl. GST)', color: REPORT_CHART_COLORS.blue },
                { key: 'withTax', label: 'Gross Value (Incl. GST)', color: REPORT_CHART_COLORS.emerald },
              ]}
              isDark={isDark}
            />

            <MultiTypeChartCard
              title="3. PO Payment Status Split (Paid vs Partial vs Unpaid vs Deleted)"
              subtitle="Compare settled amounts against pending balances & deleted POs"
              data={model.charts.poByPaymentSplitChart}
              defaultType="stacked"
              globalSwitch={globalChartSwitch}
              stackedKeys={['paid', 'due']}
              comboBarKeys={['paid', 'due']}
              comboLineKey="withTax"
              comboLineLabel="Total With GST"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'paid', label: 'Paid', color: REPORT_CHART_COLORS.emerald },
                { key: 'due', label: 'Balance Due', color: REPORT_CHART_COLORS.rose },
                { key: 'exclTax', label: 'Without GST', color: REPORT_CHART_COLORS.blue },
                { key: 'withTax', label: 'Total With GST', color: REPORT_CHART_COLORS.indigo },
              ]}
              onDrillDown={() => navigate('/purchase-orders')}
              drillDownLabel="Manage POs"
              isDark={isDark}
            />

            <MultiTypeChartCard
              title="4. Raw Material Category Valuation (Closing Stock)"
              subtitle="Top RM categories by Closing Value With GST vs Excl. GST"
              data={model.charts.rmCategoryValuation}
              orientation="horizontal"
              defaultType="bar"
              globalSwitch={globalChartSwitch}
              stackedKeys={['exclTax', 'tax']}
              comboBarKeys={['exclTax', 'tax']}
              comboLineKey="inWithTax"
              comboLineLabel="Total Purchased (IN)"
              primaryMetricKey="withTax"
              pieKey="withTax"
              valueFormatter={formatInrAxis}
              series={[
                { key: 'exclTax', label: 'Closing Excl. GST', color: REPORT_CHART_COLORS.blue },
                { key: 'tax', label: 'Closing GST Tax', color: REPORT_CHART_COLORS.amber },
                { key: 'withTax', label: 'Closing With GST', color: REPORT_CHART_COLORS.emerald },
                { key: 'inWithTax', label: 'Total IN (With GST)', color: REPORT_CHART_COLORS.indigo },
              ]}
              onDrillDown={() => navigate('/reports/rawmaterialsreports')}
              drillDownLabel="RM Categories"
              isDark={isDark}
            />
          </div>
          ) : (
            <div className="flex flex-col items-center justify-between gap-2 rounded-xl border border-dashed border-cyan-300/80 bg-cyan-50/40 px-4 py-4 text-center sm:flex-row sm:text-left dark:border-cyan-900/60 dark:bg-cyan-950/20">
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Cross-Module Comparison Charts are currently Off
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Turn Charts On to display all 4 cross-module financial flow, GST position, PO split & RM category comparison charts.
                </div>
              </div>
              <button
                type="button"
                onClick={turnAllChartsOn}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700"
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Turn Charts On</span>
              </button>
            </div>
          )}
        </AuditSectionCard>
      </div>
    </div>
  );
}
