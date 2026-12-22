import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BarChart2,
  BarChart3,
  Boxes,
  Building2,
  Calendar,
  Check,
  DollarSign,
  Factory,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Layers,
  Package,
  PieChart as PieIcon,
  Receipt,
  ShieldAlert,
  ShoppingBag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Wheat,
  Wrench,
  X,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import {
  formatCompactInrAxis,
  formatVendorStreamsLabel,
  fmtDateISO,
  fmtInr,
  fmtQty,
  fmtSignedInr,
  normalizeSupplierVendorPayload,
  REPORT_CHART_COLORS,
} from '@/utils/supplierVendorReportUtils';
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
    id: 'top-vendors',
    label: 'Top Vendors',
    dotCls: 'bg-amber-500',
    activeCls: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'suppliers',
    label: 'All Suppliers',
    dotCls: 'bg-indigo-500',
    activeCls: 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'rm-pos',
    label: 'RM Direct POs',
    dotCls: 'bg-emerald-500',
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'assets',
    label: 'Asset Vendors',
    dotCls: 'bg-cyan-500',
    activeCls: 'bg-gradient-to-r from-cyan-600 to-sky-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-cyan-300 bg-cyan-50 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  {
    id: 'expenses',
    label: 'Expenses',
    dotCls: 'bg-violet-500',
    activeCls: 'bg-gradient-to-r from-violet-600 to-purple-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'adjustments',
    label: 'Lots & Adj',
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

const PERIOD_PRESETS = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'this_year', label: 'This Year' },
];

const PAY_BADGE_CLS = {
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  PARTIAL: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  UNPAID: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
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

export default function PurchaseVendorReportPage() {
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

  const [topTab, setTopTab] = useState('overall'); // 'overall' | 'raw_materials' | 'assets' | 'expenses'
  const [assetTab, setAssetTab] = useState('pos'); // 'pos' | 'grpos' | 'invoices' | 'assets'
  const [expenseTab, setExpenseTab] = useState('vendor'); // 'vendor' | 'all' | 'categories'
  const [adjTab, setAdjTab] = useState('lots'); // 'lots' | 'rm_adj' | 'waste_ret' | 'prod_adj'

  const [inspectedVendor, setInspectedVendor] = useState(null);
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
      if (
        ['top-vendors', 'suppliers', 'rm-pos', 'assets', 'expenses', 'adjustments'].includes(id) &&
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
    for (const nav of NAV_SECTIONS) {
      const el = document.getElementById(nav.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [loading, markVisitedAndActivate, showCharts, showTables]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const loadReport = async () => {
      try {
        const res = await api.get('/reports/purchase-vendor', { params: { datePreset } });
        if (!cancelled) {
          setRawPayload(res.data || {});
          setLoadError('');
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.response?.data?.message || err?.message || 'Failed to load supplier & vendor report');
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

  const model = useMemo(() => (rawPayload ? normalizeSupplierVendorPayload(rawPayload) : null), [rawPayload]);
  const s = model?.summary || {};
  const sup = s.suppliers || {};
  const comb = s.combinedSpend || {};
  const rm = s.rawMaterials || {};
  const asset = s.assetManagement || {};
  const vExp = s.vendorExpenses || {};
  const allExp = s.allExpenses || {};
  const adjS = s.adjustmentsAndStock || {};

  // Inspected Vendor 360 Slices
  const inspectedSlice = useMemo(() => {
    if (!inspectedVendor || !model) return null;
    const vKey = inspectedVendor.key;
    const vNameUpper = String(inspectedVendor.name || '').trim().toUpperCase();
    const matchName = (n) => String(n || '').trim().toUpperCase() === vNameUpper;
    return {
      rmPOs: model.rmPurchaseOrders.filter((p) => p.vendorKey === vKey || matchName(p.supplierName)),
      assetPOs: model.assetPOs.filter((p) => matchName(p.vendorName)),
      assets: model.assets.filter((a) => matchName(a.vendorName)),
      expenses: model.vendorExpenses.filter((e) => e.vendorKey === vKey || matchName(e.supplierName)),
      rmLots: model.vendorRmLots.filter((l) => matchName(l.supplierName)),
      rmAdjs: model.rmAdjustments.filter((a) => matchName(a.supplierName)),
    };
  }, [inspectedVendor, model]);

  // Table Columns
  const topOverallCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="font-bold text-slate-400">#{r.rank}</span> },
      {
        key: 'name',
        header: 'Supplier / Vendor',
        render: (r) => (
          <div className="min-w-[150px] max-w-[240px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>{r.name}</div>
            <div className="truncate text-[10px] text-slate-400">
              {r.gstin !== '—' ? r.gstin : 'Unregistered'} · {formatVendorStreamsLabel(r.streamsList)}
            </div>
          </div>
        ),
      },
      { key: 'combinedDocsCount', header: 'Docs', align: 'right', sortValue: (r) => r.combinedDocsCount },
      { key: 'rmPoWithTax', header: 'RM POs', align: 'right', sortValue: (r) => r.rmPoWithTax, render: (r) => fmtInr(r.rmPoWithTax) },
      { key: 'assetEffectiveWith', header: 'Asset Mgmt', align: 'right', sortValue: (r) => r.assetEffectiveWith, render: (r) => fmtInr(r.assetEffectiveWith) },
      { key: 'expenseWithTax', header: 'Expenses', align: 'right', sortValue: (r) => r.expenseWithTax, render: (r) => fmtInr(r.expenseWithTax) },
      { key: 'combinedExclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.combinedExclTax, render: (r) => fmtInr(r.combinedExclTax) },
      { key: 'combinedTaxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.combinedTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.combinedTaxAmt)}</span> },
      { key: 'combinedWithTax', header: 'Combined Total', align: 'right', sortValue: (r) => r.combinedWithTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.combinedWithTax)}</span> },
      { key: 'combinedPaid', header: 'Paid', align: 'right', sortValue: (r) => r.combinedPaid, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.combinedPaid)}</span> },
      { key: 'combinedDue', header: 'Due', align: 'right', sortValue: (r) => r.combinedDue, render: (r) => <span className={r.combinedDue > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.combinedDue)}</span> },
      { key: 'sharePct', header: 'Share %', align: 'right', sortValue: (r) => r.sharePct, render: (r) => `${r.sharePct}%` },
    ],
    []
  );

  const topStreamCols = useMemo(() => {
    if (topTab === 'raw_materials') {
      return [
        { key: 'streamRank', header: '#', nowrap: true, sortValue: (r) => r.streamRank, render: (r) => <span className="font-bold text-emerald-600">#{r.streamRank}</span> },
        { key: 'name', header: 'RM Vendor', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
        { key: 'gstin', header: 'GSTIN', nowrap: true, render: (r) => <span className="font-mono text-[10px]">{r.gstin}</span> },
        { key: 'rmPoCount', header: 'POs', align: 'right', sortValue: (r) => r.rmPoCount },
        { key: 'rmPoGrnCount', header: 'GRNs', align: 'right', sortValue: (r) => r.rmPoGrnCount },
        { key: 'rmPoExclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.rmPoExclTax, render: (r) => fmtInr(r.rmPoExclTax) },
        { key: 'rmPoTaxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.rmPoTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.rmPoTaxAmt)}</span> },
        { key: 'rmPoWithTax', header: 'PO With Tax', align: 'right', sortValue: (r) => r.rmPoWithTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.rmPoWithTax)}</span> },
        { key: 'rmPoPaid', header: 'Paid', align: 'right', sortValue: (r) => r.rmPoPaid, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.rmPoPaid)}</span> },
        { key: 'rmPoDue', header: 'Due', align: 'right', sortValue: (r) => r.rmPoDue, render: (r) => <span className={r.rmPoDue > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.rmPoDue)}</span> },
        { key: 'rmLotsStockWithTax', header: 'Lot Stock Held', align: 'right', sortValue: (r) => r.rmLotsStockWithTax, render: (r) => fmtInr(r.rmLotsStockWithTax) },
      ];
    }
    if (topTab === 'assets') {
      return [
        { key: 'streamRank', header: '#', nowrap: true, sortValue: (r) => r.streamRank, render: (r) => <span className="font-bold text-cyan-600">#{r.streamRank}</span> },
        { key: 'name', header: 'Asset Vendor', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
        { key: 'vendorCode', header: 'Code', nowrap: true, render: (r) => <span className="font-mono text-[10px]">{r.vendorCode || '—'}</span> },
        { key: 'gstin', header: 'GSTIN', nowrap: true, render: (r) => <span className="font-mono text-[10px]">{r.gstin}</span> },
        { key: 'assetPoCount', header: 'Asset POs', align: 'right', sortValue: (r) => r.assetPoCount },
        { key: 'assetGrpoCount', header: 'GRPOs', align: 'right', sortValue: (r) => r.assetGrpoCount },
        { key: 'assetsCount', header: 'Assets Reg', align: 'right', sortValue: (r) => r.assetsCount },
        { key: 'assetPoExclTax', header: 'PO Excl Tax', align: 'right', sortValue: (r) => r.assetPoExclTax, render: (r) => fmtInr(r.assetPoExclTax) },
        { key: 'assetPoTaxAmt', header: 'PO GST Tax', align: 'right', sortValue: (r) => r.assetPoTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.assetPoTaxAmt)}</span> },
        { key: 'assetEffectiveWith', header: 'PO Total', align: 'right', sortValue: (r) => r.assetEffectiveWith, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.assetEffectiveWith)}</span> },
        { key: 'assetsCapitalizedCost', header: 'Capitalized Cost', align: 'right', sortValue: (r) => r.assetsCapitalizedCost, render: (r) => fmtInr(r.assetsCapitalizedCost) },
      ];
    }
    return [
      { key: 'streamRank', header: '#', nowrap: true, sortValue: (r) => r.streamRank, render: (r) => <span className="font-bold text-violet-600">#{r.streamRank}</span> },
      { key: 'name', header: 'Expense Vendor', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</span> },
      { key: 'gstin', header: 'GSTIN', nowrap: true, render: (r) => <span className="font-mono text-[10px]">{r.gstin}</span> },
      { key: 'expenseCount', header: 'Bills', align: 'right', sortValue: (r) => r.expenseCount },
      { key: 'expenseExclTax', header: 'Taxable Base', align: 'right', sortValue: (r) => r.expenseExclTax, render: (r) => fmtInr(r.expenseExclTax) },
      { key: 'expenseTaxAmt', header: 'GST Input', align: 'right', sortValue: (r) => r.expenseTaxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.expenseTaxAmt)}</span> },
      { key: 'expenseWithTax', header: 'Total Billed', align: 'right', sortValue: (r) => r.expenseWithTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.expenseWithTax)}</span> },
      { key: 'expensePaid', header: 'Paid', align: 'right', sortValue: (r) => r.expensePaid, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.expensePaid)}</span> },
      { key: 'expenseDue', header: 'Due', align: 'right', sortValue: (r) => r.expenseDue, render: (r) => <span className={r.expenseDue > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.expenseDue)}</span> },
    ];
  }, [topTab]);

  const supplierDirectoryCols = useMemo(
    () => [
      { key: 'rank', header: '#', nowrap: true, sortValue: (r) => r.rank, render: (r) => <span className="text-slate-400">{r.rank}</span> },
      {
        key: 'name',
        header: 'Supplier Name (/parties/suppliers)',
        render: (r) => (
          <div className="min-w-[160px] max-w-[240px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.name}>{r.name}</div>
            <div className="truncate text-[10px] text-slate-400">
              {r.phone !== '—' ? r.phone : 'No Phone'} · {r.isRegisteredSupplier ? 'Registered Master' : 'Stream Vendor'}
            </div>
          </div>
        ),
      },
      { key: 'gstin', header: 'GSTIN', nowrap: true, render: (r) => <span className="font-mono text-[10px]">{r.gstin}</span> },
      { key: 'streamsLabel', header: 'Active Streams', render: (r) => <span className="text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300">{formatVendorStreamsLabel(r.streamsList)}</span> },
      { key: 'rmPoWithTax', header: 'RM POs', align: 'right', sortValue: (r) => r.rmPoWithTax, render: (r) => `${r.rmPoCount} · ${fmtInr(r.rmPoWithTax)}` },
      { key: 'assetEffectiveWith', header: 'Assets', align: 'right', sortValue: (r) => r.assetEffectiveWith, render: (r) => `${r.assetPoCount}/${r.assetsCount} · ${fmtInr(r.assetEffectiveWith)}` },
      { key: 'expenseWithTax', header: 'Expenses', align: 'right', sortValue: (r) => r.expenseWithTax, render: (r) => `${r.expenseCount} · ${fmtInr(r.expenseWithTax)}` },
      { key: 'combinedWithTax', header: 'Total Spend', align: 'right', sortValue: (r) => r.combinedWithTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.combinedWithTax)}</span> },
      { key: 'combinedDue', header: 'Total Due', align: 'right', sortValue: (r) => r.combinedDue, render: (r) => <span className={r.combinedDue > 0 ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-emerald-600'}>{fmtInr(r.combinedDue)}</span> },
      { key: 'rmLotsStockWithTax', header: 'RM Lots Held', align: 'right', sortValue: (r) => r.rmLotsStockWithTax, render: (r) => `${r.rmLotsCount} · ${fmtInr(r.rmLotsStockWithTax)}` },
      { key: 'rmAdjCount', header: 'Adj / Ret', align: 'right', sortValue: (r) => r.rmAdjCount + r.purchaseReturnCount, render: (r) => `${r.rmAdjCount} / ${r.purchaseReturnCount}` },
    ],
    []
  );

  const rmPoCols = useMemo(
    () => [
      { key: 'date', header: 'PO Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'referenceNo', header: 'PO Ref', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.referenceNo}</span> },
      { key: 'supplierName', header: 'Supplier', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.supplierName}</span> },
      {
        key: 'rmName',
        header: 'Materials',
        render: (r) => <div className="max-w-[200px] truncate text-[11px]" title={r.rmName}>{r.rmName}</div>,
      },
      { key: 'poStatus', header: 'PO Status', nowrap: true },
      { key: 'exclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'taxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.taxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.taxAmt)}</span> },
      { key: 'otherAndRound', header: 'Chg/Rnd', align: 'right', sortValue: (r) => r.otherAndRound, render: (r) => fmtSignedInr(r.otherAndRound) },
      { key: 'withTax', header: 'Grand Total', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withTax)}</span> },
      { key: 'paidAmount', header: 'Paid', align: 'right', sortValue: (r) => r.paidAmount, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.paidAmount)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-bold text-rose-600' : 'text-emerald-600'}>{fmtInr(r.dueAmount)}</span> },
      {
        key: 'paymentStatus',
        header: 'Payment',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold ${PAY_BADGE_CLS[r.paymentStatus] || PAY_BADGE_CLS.UNPAID}`}>
            {r.paymentStatus}
          </span>
        ),
      },
    ],
    []
  );

  const assetPoCols = useMemo(
    () => [
      { key: 'date', header: 'PO Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'poNo', header: 'Asset PO No', nowrap: true, render: (r) => <span className="font-mono font-bold text-cyan-700 dark:text-cyan-300">{r.poNo}</span> },
      { key: 'vendorName', header: 'Asset Vendor', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.vendorName}</span> },
      { key: 'vendorCode', header: 'Code', nowrap: true },
      { key: 'itemsSummary', header: 'Equipment / Assets', render: (r) => <div className="max-w-[210px] truncate" title={r.itemsSummary}>{r.itemsSummary}</div> },
      { key: 'costCenter', header: 'Cost Center', nowrap: true },
      { key: 'exclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'taxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.taxAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.taxAmt)}</span> },
      { key: 'withTax', header: 'Grand Total', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withTax)}</span> },
      { key: 'status', header: 'Status', nowrap: true },
    ],
    []
  );

  const assetGrpoCols = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'grpoNo', header: 'GRPO No', nowrap: true, render: (r) => <span className="font-mono font-bold text-cyan-700 dark:text-cyan-300">{r.grpoNo}</span> },
      { key: 'poNo', header: 'PO No', nowrap: true },
      { key: 'vendorName', header: 'Asset Vendor', render: (r) => <span className="font-semibold">{r.vendorName}</span> },
      { key: 'challanNo', header: 'Challan', nowrap: true },
      { key: 'location', header: 'Location' },
      { key: 'acceptedQty', header: 'Accepted', align: 'right', sortValue: (r) => r.acceptedQty },
      { key: 'rejectedQty', header: 'Rejected', align: 'right', sortValue: (r) => r.rejectedQty },
      { key: 'qcStatus', header: 'QC Status', nowrap: true },
    ],
    []
  );

  const assetInvoiceCols = useMemo(
    () => [
      { key: 'date', header: 'Inv Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'invoiceNo', header: 'AP Inv No', nowrap: true, render: (r) => <span className="font-mono font-bold">{r.invoiceNo}</span> },
      { key: 'poNo', header: 'PO No', nowrap: true },
      { key: 'vendorName', header: 'Vendor', render: (r) => <span className="font-semibold">{r.vendorName}</span> },
      { key: 'exclTax', header: 'Taxable', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'taxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.taxAmt, render: (r) => fmtInr(r.taxAmt) },
      { key: 'withTax', header: 'Total', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => fmtInr(r.dueAmount) },
      { key: 'status', header: 'Status', nowrap: true },
    ],
    []
  );

  const assetRegisterCols = useMemo(
    () => [
      { key: 'assetId', header: 'Asset ID', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.assetId}</span> },
      { key: 'assetName', header: 'Asset Name', render: (r) => <div className="max-w-[230px] truncate font-semibold" title={r.assetName}>{r.assetName}</div> },
      { key: 'category', header: 'Category', nowrap: true },
      { key: 'vendorName', header: 'Vendor', render: (r) => <span className="font-medium">{r.vendorName}</span> },
      { key: 'poNo', header: 'PO Ref', nowrap: true },
      { key: 'purchaseDate', header: 'Purchase Date', nowrap: true, render: (r) => fmtDateISO(r.purchaseDate) },
      { key: 'purchaseCost', header: 'Purchase Cost', align: 'right', sortValue: (r) => r.purchaseCost, render: (r) => fmtInr(r.purchaseCost) },
      { key: 'capitalizedCost', header: 'Capitalized', align: 'right', sortValue: (r) => r.capitalizedCost, render: (r) => <span className="font-bold">{fmtInr(r.capitalizedCost)}</span> },
      { key: 'bookValue', header: 'Book Value', align: 'right', sortValue: (r) => r.bookValue, render: (r) => fmtInr(r.bookValue) },
      { key: 'status', header: 'Status', nowrap: true },
    ],
    []
  );

  const expenseCols = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'expenseNumber', header: 'Exp No', nowrap: true, render: (r) => <span className="font-mono font-bold text-violet-700 dark:text-violet-300">{r.expenseNumber}</span> },
      { key: 'supplierName', header: 'Vendor / Party', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.supplierName}</span> },
      { key: 'category', header: 'Category', nowrap: true },
      { key: 'title', header: 'Expense Title', render: (r) => <div className="max-w-[200px] truncate" title={r.title}>{r.title}</div> },
      { key: 'exclTax', header: 'Taxable Base', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'gstAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.gstAmt)}</span> },
      { key: 'withTax', header: 'Total (₹)', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtInr(r.withTax)}</span> },
      { key: 'paidAmount', header: 'Paid', align: 'right', sortValue: (r) => r.paidAmount, render: (r) => <span className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.paidAmount)}</span> },
      { key: 'dueAmount', header: 'Due', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-bold text-rose-600' : 'text-emerald-600'}>{fmtInr(r.dueAmount)}</span> },
      {
        key: 'paymentStatus',
        header: 'Status',
        render: (r) => (
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold ${PAY_BADGE_CLS[r.paymentStatus] || PAY_BADGE_CLS.PAID}`}>
            {r.paymentStatus}
          </span>
        ),
      },
    ],
    []
  );

  const expenseCatCols = useMemo(
    () => [
      { key: 'category', header: 'Expense Category', render: (r) => <span className="font-semibold text-slate-900 dark:text-slate-100">{r.category}</span> },
      { key: 'totalCount', header: 'Bills', align: 'right', sortValue: (r) => r.totalCount },
      { key: 'vendorCount', header: 'Vendor Bills', align: 'right', sortValue: (r) => r.vendorCount },
      { key: 'internalCount', header: 'Internal', align: 'right', sortValue: (r) => r.internalCount },
      { key: 'exclTax', header: 'Taxable Base', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'gstAmt', header: 'GST Input', align: 'right', sortValue: (r) => r.gstAmt, render: (r) => fmtInr(r.gstAmt) },
      { key: 'withTax', header: 'Total Spend', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span> },
      { key: 'vendorWithTax', header: 'Vendor Portion', align: 'right', sortValue: (r) => r.vendorWithTax, render: (r) => fmtInr(r.vendorWithTax) },
      { key: 'dueAmount', header: 'Due Balance', align: 'right', sortValue: (r) => r.dueAmount, render: (r) => <span className={r.dueAmount > 0 ? 'font-bold text-rose-600' : 'text-emerald-600'}>{fmtInr(r.dueAmount)}</span> },
    ],
    []
  );

  const vendorLotCols = useMemo(
    () => [
      { key: 'batchNumber', header: 'Lot / Batch No', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.batchNumber}</span> },
      { key: 'supplierName', header: 'Supplier', render: (r) => <span className="font-semibold">{r.supplierName}</span> },
      { key: 'poRef', header: 'PO Ref', nowrap: true },
      { key: 'rmCode', header: 'Code', nowrap: true },
      { key: 'rmName', header: 'Raw Material', render: (r) => <div className="max-w-[190px] truncate" title={r.rmName}>{r.rmName}</div> },
      { key: 'receivedQty', header: 'Inward', align: 'right', sortValue: (r) => r.receivedQty, render: (r) => `${fmtQty(r.receivedQty, 2)} ${r.uom}` },
      { key: 'remainingQty', header: 'Remaining', align: 'right', sortValue: (r) => r.remainingQty, render: (r) => <span className="font-bold">{fmtQty(r.remainingQty, 2)}</span> },
      { key: 'exclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'taxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.taxAmt, render: (r) => fmtInr(r.taxAmt) },
      { key: 'withTax', header: 'Stock Value', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span> },
      { key: 'expiryDate', header: 'Expiry', nowrap: true, render: (r) => <span className={r.isExpired ? 'font-bold text-rose-600' : ''}>{fmtDateISO(r.expiryDate)}{r.isExpired ? ' (Exp)' : ''}</span> },
    ],
    []
  );

  const rmAdjCols = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'rmCode', header: 'Code', nowrap: true },
      { key: 'rmName', header: 'Raw Material', render: (r) => <span className="font-semibold">{r.rmName}</span> },
      { key: 'supplierName', header: 'Traced Vendor', render: (r) => <span className="font-semibold text-indigo-700 dark:text-indigo-300">{r.supplierName}</span> },
      { key: 'sourcePoRef', header: 'Source PO', nowrap: true },
      { key: 'type', header: 'Type', nowrap: true },
      { key: 'quantity', header: 'Qty', align: 'right', sortValue: (r) => r.quantity, render: (r) => `${fmtQty(r.quantity, 2)} ${r.uom}` },
      { key: 'exclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'taxAmt', header: 'GST Tax', align: 'right', sortValue: (r) => r.taxAmt, render: (r) => fmtInr(r.taxAmt) },
      { key: 'withTax', header: 'With Tax', align: 'right', sortValue: (r) => r.withTax, render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span> },
      { key: 'notes', header: 'Notes' },
    ],
    []
  );

  const prodAdjCols = useMemo(
    () => [
      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
      { key: 'code', header: 'Code', nowrap: true },
      { key: 'name', header: 'Product', render: (r) => <span className="font-semibold">{r.name}</span> },
      { key: 'type', header: 'Type', nowrap: true },
      { key: 'quantity', header: 'Qty', align: 'right', sortValue: (r) => r.quantity, render: (r) => fmtQty(r.quantity, 2) },
      { key: 'exclTax', header: 'Without Tax', align: 'right', sortValue: (r) => r.exclTax, render: (r) => fmtInr(r.exclTax) },
      { key: 'withTax', header: 'With Tax', align: 'right', sortValue: (r) => r.withTax, render: (r) => fmtInr(r.withTax) },
      { key: 'costValue', header: 'Cost Val', align: 'right', sortValue: (r) => r.costValue, render: (r) => fmtInr(r.costValue) },
      { key: 'notes', header: 'Notes' },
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

  const quickVendorTiles = [
    {
      label: 'Suppliers Master',
      value: `${sup.totalRegistered || 0} registered`,
      to: '/parties/suppliers',
      Icon: Users,
      iconCls: 'text-indigo-500',
      hoverCls: 'hover:bg-indigo-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Direct RM POs',
      value: `${rm.activeCount || 0} POs (${fmtInr(rm.dueAmount)} due)`,
      to: '/purchase-orders',
      Icon: Truck,
      iconCls: 'text-emerald-500',
      hoverCls: 'hover:bg-emerald-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Asset Management',
      value: `${asset.poCount || 0} POs · ${asset.assetsCount || 0} assets`,
      to: '/asset-management/po',
      Icon: Building2,
      iconCls: 'text-cyan-500',
      hoverCls: 'hover:bg-cyan-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Vendor Expenses',
      value: `${vExp.count || 0} bills (${fmtInr(vExp.dueAmount)} due)`,
      to: '/finance/expenses',
      Icon: Wallet,
      iconCls: 'text-violet-500',
      hoverCls: 'hover:bg-violet-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'RM Adjustments',
      value: `${adjS.rmAdjCount || 0} adj · ${adjS.purchaseReturnCount || 0} ret`,
      to: '/rm/stock-adjustment/list',
      Icon: Wheat,
      iconCls: 'text-rose-500',
      hoverCls: 'hover:bg-rose-50/50 dark:hover:bg-slate-800',
    },
    {
      label: 'Product Adjustments',
      value: `${adjS.prodAdjCount || 0} adj · ${adjS.prodWasteCount || 0} waste`,
      to: '/products/stock-adjustment/list',
      Icon: Package,
      iconCls: 'text-amber-500',
      hoverCls: 'hover:bg-amber-50/50 dark:hover:bg-slate-800',
    },
  ];

  const topPodiumCards = [
    {
      title: 'Top Combined Vendor',
      badge: 'OVERALL #1',
      name: comb.topVendor?.name || '—',
      amount: comb.topVendor?.amount || 0,
      sub: comb.topVendor ? `${comb.topVendor.sharePct || 0}% of total procurement` : 'No vendor spend in range',
      tone: 'border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/30',
      accent: 'text-amber-700 dark:text-amber-300',
      onClick: () => { setTopTab('overall'); scrollToSection('top-vendors'); },
    },
    {
      title: 'Top Raw Materials Vendor',
      badge: 'RM PO #1',
      name: rm.topVendor?.name || '—',
      amount: rm.topVendor?.amount || 0,
      sub: rm.topVendor ? `${rm.topVendor.count} direct RM POs` : 'No RM POs in range',
      tone: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/30',
      accent: 'text-emerald-700 dark:text-emerald-300',
      onClick: () => { setTopTab('raw_materials'); scrollToSection('top-vendors'); },
    },
    {
      title: 'Top Asset Vendor',
      badge: 'CAPEX #1',
      name: asset.topVendor?.name || '—',
      amount: asset.topVendor?.amount || 0,
      sub: asset.topVendor ? `${asset.topVendor.count} asset POs / equipment` : 'No Asset POs in range',
      tone: 'border-cyan-200 bg-cyan-50/60 dark:border-cyan-900/60 dark:bg-cyan-950/30',
      accent: 'text-cyan-700 dark:text-cyan-300',
      onClick: () => { setTopTab('assets'); scrollToSection('top-vendors'); },
    },
    {
      title: 'Top Expense Vendor',
      badge: 'EXPENSE #1',
      name: vExp.topVendor?.name || '—',
      amount: vExp.topVendor?.amount || 0,
      sub: vExp.topVendor ? `${vExp.topVendor.count} expense bill(s)` : 'No vendor expenses in range',
      tone: 'border-violet-200 bg-violet-50/60 dark:border-violet-900/60 dark:bg-violet-950/30',
      accent: 'text-violet-700 dark:text-violet-300',
      onClick: () => { setTopTab('expenses'); scrollToSection('top-vendors'); },
    },
  ];

  const activeTopRows =
    topTab === 'overall'
      ? model?.topVendors?.overall || []
      : topTab === 'raw_materials'
        ? model?.topVendors?.rawMaterials || []
        : topTab === 'assets'
          ? model?.topVendors?.assetManagement || []
          : model?.topVendors?.expenses || [];

  return (
    <div
      ref={topRef}
      id="top"
      className="w-full min-h-full overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <div className="w-full space-y-3 px-2.5 py-2.5 sm:px-4 sm:py-3">
        {/* Sticky Full-Width Header */}
        <header className="sticky top-0 z-30 overflow-hidden rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-2 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 sm:px-4 sm:py-2.5">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-indigo-600 via-emerald-500 to-cyan-500"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-cyan-600 text-white shadow-xs">
                <Truck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    <span>{companyName}</span>
                  </span>
                  <span className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {model?.periodLabel} · {sup.totalUnifiedVendors || 0} Suppliers · {comb.docsCount || 0} Spend Docs
                  </span>
                </div>
                <h1 className="line-clamp-2 sm:truncate text-xs font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  Supplier / Vendor Reports — Parties, RM POs, Asset Management, Expenses &amp; Stock Traceability
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <Calendar className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <SearchableSelect
                  aria-label="Vendor Report Period"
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

              <nav aria-label="Vendor report sections" className="flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap lg:pb-0">
                {NAV_SECTIONS.map((nav) => {
                  const isActive = activeNav === nav.id;
                  const isVisited = visitedNavs.has(nav.id);
                  const dynamicLabel =
                    nav.id === 'suppliers'
                      ? `${nav.label} (${sup.totalUnifiedVendors || 0})`
                      : nav.id === 'rm-pos'
                        ? `${nav.label} (${rm.activeCount || 0})`
                        : nav.id === 'assets'
                          ? `${nav.label} (${asset.poCount || 0})`
                          : nav.id === 'expenses'
                            ? `${nav.label} (${vExp.count || 0})`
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

        {/* SECTION 1 · UNIFIED SUPPLIER & VENDOR SUMMARY */}
        <AuditSectionCard
          id="summary"
          title="Unified Supplier / Vendor Summary & Stream Leaders"
          subtitle="Consolidates /parties/suppliers, /purchase-orders, /asset-management/, /finance/expenses & RM/Product adjustments. Click cards to drill down."
          badge={`${sup.activeTransactingVendors || 0} active / ${sup.totalRegistered || 0} suppliers`}
          icon={IndianRupee}
        >
          <div className="space-y-2.5">
            {/* Row 1: 4 Main Spend KPI Cards with Without Tax / GST Tax / With Tax */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title={`Combined Vendor Spend (${comb.docsCount || 0} Docs)`}
                primaryValue={fmtInr(comb.withTax)}
                primaryLabel={`${sup.activeTransactingVendors || 0} vendors`}
                subText="RM Direct POs + Asset POs + Vendor Expenses"
                exclTax={comb.exclTax}
                taxAmt={comb.taxAmt}
                withTax={comb.withTax}
                fmtInrFn={fmtInr}
                tone="indigo"
                icon={Award}
                redirectLabel="Leaderboard"
                extraItems={[
                  {
                    label: 'Paid Settled',
                    value: fmtInr(comb.paidAmount),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Payable Due',
                    value: fmtInr(comb.dueAmount),
                    valueCls: comb.dueAmount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Top Share',
                    value: comb.topVendor ? `${comb.topVendor.sharePct}%` : '—',
                    valueCls: 'text-amber-700 dark:text-amber-300',
                  },
                ]}
                onClick={() => scrollToSection('top-vendors')}
              />

              <TaxBreakdownKpiCard
                title={`Raw Material Direct POs (${rm.activeCount || 0} POs)`}
                primaryValue={fmtInr(rm.withTax)}
                primaryLabel={`${rm.grnCount || 0} GRNs`}
                subText={`Chg/Rnd: ${fmtSignedInr(rm.otherAndRound)} · Deleted POs: ${rm.deletedCount || 0}`}
                exclTax={rm.exclTax}
                taxAmt={rm.taxAmt}
                withTax={rm.withTax}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={Truck}
                redirectLabel="/purchase-orders"
                extraItems={[
                  {
                    label: 'Paid',
                    value: fmtInr(rm.paidAmount),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Due Balance',
                    value: fmtInr(rm.dueAmount),
                    valueCls: rm.dueAmount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'RFQs Issued',
                    value: `${rm.quotationsCount || 0} RFQs`,
                    valueCls: 'text-blue-700 dark:text-blue-300',
                  },
                ]}
                onClick={() => navigate('/purchase-orders')}
              />

              <TaxBreakdownKpiCard
                title={`Asset Management Vendors (${asset.poCount || 0} POs)`}
                primaryValue={fmtInr(asset.withTax)}
                primaryLabel={`${asset.assetsCount || 0} fixed assets`}
                subText={`${asset.grpoCount || 0} GRPOs · Capitalized Register: ${fmtInr(asset.capitalizedCost)}`}
                exclTax={asset.exclTax}
                taxAmt={asset.taxAmt}
                withTax={asset.withTax}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={Building2}
                redirectLabel="/asset-management"
                extraItems={[
                  {
                    label: 'Assets Book Val',
                    value: fmtInr(asset.bookValue),
                    valueCls: 'text-blue-700 dark:text-blue-300',
                  },
                  {
                    label: 'AP Invoices',
                    value: `${asset.invoiceCount || 0} (${fmtInr(asset.invoicedTotal)})`,
                    valueCls: 'text-slate-700 dark:text-slate-200',
                  },
                  {
                    label: 'Top Asset Spend',
                    value: fmtInr(asset.topVendor?.amount || 0),
                    valueCls: 'text-cyan-700 dark:text-cyan-300',
                  },
                ]}
                onClick={() => navigate('/asset-management/po')}
              />

              <TaxBreakdownKpiCard
                title={`Vendor Expenses (${vExp.count || 0} Vendor Bills)`}
                primaryValue={fmtInr(vExp.withTax)}
                primaryLabel={`of ${allExp.count || 0} all exp`}
                subText={`Total All /finance/expenses: ${fmtInr(allExp.withTax)} (Int + Vendor)`}
                exclTax={vExp.exclTax}
                taxAmt={vExp.taxAmt}
                withTax={vExp.withTax}
                fmtInrFn={fmtInr}
                tone="orange"
                icon={Wallet}
                redirectLabel="/finance/expenses"
                extraItems={[
                  {
                    label: 'Paid',
                    value: fmtInr(vExp.paidAmount),
                    valueCls: 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'Due Balance',
                    value: fmtInr(vExp.dueAmount),
                    valueCls: vExp.dueAmount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300',
                  },
                  {
                    label: 'All Exp GST',
                    value: fmtInr(allExp.taxAmt),
                    valueCls: 'text-amber-700 dark:text-amber-300',
                  },
                ]}
                onClick={() => navigate('/finance/expenses')}
              />
            </div>

            {/* Row 2: Top Vendor Highlight Podium (Overall, RM, Asset, Expense) */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {topPodiumCards.map((c) => (
                <button
                  key={c.title}
                  type="button"
                  onClick={c.onClick}
                  className={`group flex flex-col justify-between rounded-xl border p-2.5 text-left transition-all hover:shadow-sm ${c.tone}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {c.title}
                    </span>
                    <span className={`rounded-full bg-white/80 px-2 py-0.5 text-[9.5px] font-extrabold dark:bg-slate-900/80 ${c.accent}`}>
                      {c.badge}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs font-extrabold text-slate-900 sm:text-sm dark:text-white" title={c.name}>
                    {c.name}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className={`text-sm font-black tabular-nums ${c.accent}`}>
                      {fmtInr(c.amount)}
                    </span>
                    <span className="truncate text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      {c.sub}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Row 3: Suppliers Directory Summary + RM Lots / Adjustments / Returns + Quick Redirect Tiles */}
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    /parties/suppliers Master Directory
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/parties/suppliers')}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    <span>Open Directory</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-center">
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">Total Master</div>
                    <div className="text-xs font-black tabular-nums text-slate-900 dark:text-white">{sup.totalRegistered || 0}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">GSTIN Reg</div>
                    <div className="text-xs font-black tabular-nums text-emerald-600">{sup.withGstinCount || 0}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">Active Spend</div>
                    <div className="text-xs font-black tabular-nums text-indigo-600">{sup.activeTransactingVendors || 0}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">Unified Rows</div>
                    <div className="text-xs font-black tabular-nums text-blue-600">{sup.totalUnifiedVendors || 0}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Vendor RM Stock Lots, Adjustments &amp; Product Adj
                  </span>
                  <button
                    type="button"
                    onClick={() => scrollToSection('adjustments')}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-600 hover:underline dark:text-rose-400"
                  >
                    <span>Inspect Lots</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-center">
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">RM Lots ({adjS.rmLotsCount})</div>
                    <div className="truncate text-[11px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">{fmtInr(adjS.rmLotsStockWithTax)}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">Expired Lots</div>
                    <div className="truncate text-[11px] font-black tabular-nums text-rose-600">{fmtInr(adjS.rmLotsExpiredWithTax)}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">RM Adj ({adjS.rmAdjCount})</div>
                    <div className="truncate text-[11px] font-black tabular-nums text-amber-700 dark:text-amber-300">{fmtSignedInr(adjS.rmAdjNetWithTax)}</div>
                  </div>
                  <div className="rounded-lg bg-white p-1.5 dark:bg-slate-900">
                    <div className="text-[9px] font-semibold text-slate-400">Prod Adj / Ret</div>
                    <div className="truncate text-[11px] font-black tabular-nums text-slate-700 dark:text-slate-200">{adjS.prodAdjCount} / {adjS.purchaseReturnCount}</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-2 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-800/40">
                {quickVendorTiles.map(({ label, value, to, Icon: TileIcon, iconCls, hoverCls }) => (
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
                    <div className="mt-0.5 truncate text-[10.5px] font-extrabold tabular-nums text-slate-800 dark:text-slate-100">
                      {value}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Bottom Reconciliation Pill Strip */}
            <div className="flex flex-wrap gap-1.5 text-[10.5px] sm:text-[11px]">
              {[
                `Combined Vendor Total: Without Tax ${fmtInr(comb.exclTax)} + Tax ${fmtInr(comb.taxAmt)} = ${fmtInr(comb.withTax)}`,
                `RM PO Settled: Paid ${fmtInr(rm.paidAmount)} · Unpaid Due ${fmtInr(rm.dueAmount)}`,
                `Expenses Total (All /finance/expenses): Excl ${fmtInr(allExp.exclTax)} + GST ${fmtInr(allExp.taxAmt)} = ${fmtInr(allExp.withTax)}`,
                `Asset POs vs Capitalized Assets: PO Total ${fmtInr(asset.withTax)} · Registered Cost ${fmtInr(asset.capitalizedCost)}`,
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
            {/* SECTION 2 · TOP VENDORS BY STREAM */}
            <AuditSectionCard
              id="top-vendors"
              title="Top Vendors Ranking: Combined, Raw Materials, Asset Management & Expenses"
              subtitle="Click any vendor row to open their complete Vendor 360 profile (RM POs, Asset POs, Expenses, RM Lots & Adjustments)."
              badge={`${model?.topVendors?.overall?.length || 0} active spend vendors`}
              icon={Award}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={topTab}
                onChange={setTopTab}
                tabs={[
                  { key: 'overall', label: 'Top Overall (Combined)', count: model?.topVendors?.overall?.length || 0 },
                  { key: 'raw_materials', label: 'Top Raw Materials Vendors', count: model?.topVendors?.rawMaterials?.length || 0 },
                  { key: 'assets', label: 'Top Asset Management Vendors', count: model?.topVendors?.assetManagement?.length || 0 },
                  { key: 'expenses', label: 'Top Expense Vendors', count: model?.topVendors?.expenses?.length || 0 },
                ]}
              />

              <ReportDataTable
                rows={activeTopRows}
                columns={topTab === 'overall' ? topOverallCols : topStreamCols}
                searchFields={(r) => [r.name, r.gstin, r.vendorCode, r.streamsLabel]}
                searchPlaceholder="Search vendor name, GSTIN, code..."
                forceSearch
                stickyFirstCol
                onRowClick={(r) => setInspectedVendor(r)}
                initialSortKey={topTab === 'overall' ? 'rank' : 'streamRank'}
                initialSortDir="asc"
                csvFileName={`top-vendors-${topTab}.csv`}
              />
            </AuditSectionCard>

            {/* SECTION 3 · ALL SUPPLIERS MASTER DIRECTORY (/parties/suppliers) */}
            <AuditSectionCard
              id="suppliers"
              title="Complete Supplier Master Directory & Cross-Module Ledger (/parties/suppliers)"
              subtitle="All registered suppliers unified with Asset & Expense vendors. Toggle 'Hide zero spend' to focus on active vendors."
              badge={`${model?.vendors?.length || 0} unified suppliers`}
              icon={Users}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportDataTable
                rows={model?.vendors || []}
                columns={supplierDirectoryCols}
                searchFields={(r) => [r.name, r.phone, r.gstin, r.pan, r.vendorCode, r.streamsLabel]}
                searchPlaceholder="Search supplier name, phone, GSTIN..."
                forceSearch
                stickyFirstCol
                onRowClick={(r) => setInspectedVendor(r)}
                hideZeroPredicate={(r) => r.combinedWithTax <= 0 && r.rmLotsCount <= 0}
                hideZeroLabel="Hide zero spend"
                dimRowPredicate={(r) => r.combinedWithTax <= 0 && r.rmLotsCount <= 0}
                initialSortKey="rank"
                initialSortDir="asc"
                csvFileName="all-suppliers-unified-ledger.csv"
              />
            </AuditSectionCard>

            {/* SECTION 4 · DIRECT ORDER POs (/purchase-orders) */}
            <AuditSectionCard
              id="rm-pos"
              title="Raw Material Direct Purchase Orders (/purchase-orders)"
              subtitle="Active & deleted RM POs with Without Tax, GST, Charges/Round, Paid, Due & GRN counts. Click row to open /purchase-orders."
              badge={`${model?.rmPurchaseOrders?.length || 0} POs`}
              icon={Truck}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportDataTable
                rows={model?.rmPurchaseOrders || []}
                columns={rmPoCols}
                searchFields={(r) => [r.referenceNo, r.supplierName, r.rmName, r.poStatus, r.paymentStatus]}
                searchPlaceholder="Search PO ref, supplier, raw material..."
                forceSearch
                stickyFirstCol
                onRowClick={(r) => navigate(`/purchase-orders?search=${encodeURIComponent(r.referenceNo)}`)}
                filters={[
                  { key: 'payment', label: 'All Payments', options: ['PAID', 'PARTIALLY_PAID', 'UNPAID'], getValue: (r) => r.paymentStatus },
                  { key: 'status', label: 'All Statuses', options: ['APPROVED', 'PENDING', 'DRAFT', 'DELETED'], getValue: (r) => r.poStatus },
                ]}
                dimRowPredicate={(r) => r.isDeleted}
                initialSortKey="date"
                initialSortDir="desc"
                csvFileName="rm-purchase-orders-vendor-audit.csv"
              />
            </AuditSectionCard>

            {/* SECTION 5 · ASSET MANAGEMENT VENDORS (/asset-management/) */}
            <AuditSectionCard
              id="assets"
              title="Asset Management Procurement, GRPOs, AP Invoices & Registered Assets (/asset-management/)"
              subtitle="Complete capital expenditure audit across Asset POs, receipts, AP invoices & fixed assets by vendor."
              badge={`${model?.assetPOs?.length || 0} POs · ${model?.assets?.length || 0} assets`}
              icon={Building2}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={assetTab}
                onChange={setAssetTab}
                tabs={[
                  { key: 'pos', label: 'Asset POs', count: model?.assetPOs?.length || 0 },
                  { key: 'grpos', label: 'Asset GRPOs', count: model?.assetGRPOs?.length || 0 },
                  { key: 'invoices', label: 'Asset AP Invoices', count: model?.assetInvoices?.length || 0 },
                  { key: 'assets', label: 'Registered Fixed Assets', count: model?.assets?.length || 0 },
                ]}
              />

              {assetTab === 'pos' ? (
                <ReportDataTable
                  rows={model?.assetPOs || []}
                  columns={assetPoCols}
                  searchFields={(r) => [r.poNo, r.vendorName, r.vendorCode, r.itemsSummary, r.costCenter]}
                  searchPlaceholder="Search asset PO, vendor, equipment..."
                  stickyFirstCol
                  onRowClick={() => navigate('/asset-management/po')}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="asset-management-pos-audit.csv"
                />
              ) : assetTab === 'grpos' ? (
                <ReportDataTable
                  rows={model?.assetGRPOs || []}
                  columns={assetGrpoCols}
                  searchFields={(r) => [r.grpoNo, r.poNo, r.vendorName, r.challanNo]}
                  searchPlaceholder="Search GRPO no, PO no, vendor..."
                  stickyFirstCol
                  onRowClick={() => navigate('/asset-management/grpo')}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="asset-management-grpos.csv"
                />
              ) : assetTab === 'invoices' ? (
                <ReportDataTable
                  rows={model?.assetInvoices || []}
                  columns={assetInvoiceCols}
                  searchFields={(r) => [r.invoiceNo, r.poNo, r.vendorName]}
                  searchPlaceholder="Search AP invoice no, vendor..."
                  stickyFirstCol
                  onRowClick={() => navigate('/asset-management/invoice')}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="asset-management-ap-invoices.csv"
                />
              ) : (
                <ReportDataTable
                  rows={model?.assets || []}
                  columns={assetRegisterCols}
                  searchFields={(r) => [r.assetId, r.assetName, r.category, r.vendorName, r.poNo]}
                  searchPlaceholder="Search asset ID, name, vendor..."
                  forceSearch
                  stickyFirstCol
                  onRowClick={() => navigate('/asset-management/register')}
                  initialSortKey="capitalizedCost"
                  initialSortDir="desc"
                  csvFileName="asset-management-registered-assets.csv"
                />
              )}
            </AuditSectionCard>

            {/* SECTION 6 · FINANCE EXPENSES (/finance/expenses) */}
            <AuditSectionCard
              id="expenses"
              title="Finance Expenses & Vendor Expense Ledger (/finance/expenses)"
              subtitle="Vendor-linked expenses alongside complete expense category breakdown (Taxable Base, GST Input, Paid & Due)."
              badge={`${model?.vendorExpenses?.length || 0} vendor bills · ${model?.allExpenses?.length || 0} total`}
              icon={Wallet}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={expenseTab}
                onChange={setExpenseTab}
                tabs={[
                  { key: 'vendor', label: 'Vendor Expenses Only', count: model?.vendorExpenses?.length || 0 },
                  { key: 'all', label: 'All Expenses Ledger', count: model?.allExpenses?.length || 0 },
                  { key: 'categories', label: 'Category Comparison', count: model?.expenseCategoriesSummary?.length || 0 },
                ]}
              />

              {expenseTab === 'vendor' ? (
                <ReportDataTable
                  rows={model?.vendorExpenses || []}
                  columns={expenseCols}
                  searchFields={(r) => [r.expenseNumber, r.supplierName, r.category, r.title, r.invoiceNo]}
                  searchPlaceholder="Search vendor expense, bill no, category..."
                  forceSearch
                  stickyFirstCol
                  onRowClick={() => navigate('/finance/expenses')}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="finance-vendor-expenses.csv"
                />
              ) : expenseTab === 'all' ? (
                <ReportDataTable
                  rows={model?.allExpenses || []}
                  columns={expenseCols}
                  searchFields={(r) => [r.expenseNumber, r.supplierName, r.category, r.title]}
                  searchPlaceholder="Search any expense..."
                  forceSearch
                  stickyFirstCol
                  onRowClick={() => navigate('/finance/expenses')}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="finance-all-expenses.csv"
                />
              ) : (
                <ReportDataTable
                  rows={model?.expenseCategoriesSummary || []}
                  columns={expenseCatCols}
                  searchFields={(r) => [r.category]}
                  searchPlaceholder="Search category..."
                  stickyFirstCol
                  onRowClick={() => navigate('/finance/expenses')}
                  initialSortKey="withTax"
                  initialSortDir="desc"
                  csvFileName="finance-expenses-by-category.csv"
                />
              )}
            </AuditSectionCard>

            {/* SECTION 7 · RM LOTS, ADJUSTMENTS, WASTAGE, RETURNS & PRODUCT ADJUSTMENTS */}
            <AuditSectionCard
              id="adjustments"
              title="Vendor RM Stock Lots, RM Adjustments, Wastage, Purchase Returns & Product Adjustments"
              subtitle="Traces every inventory lot, stock adjustment, waste & purchase return directly back to its supplying Vendor / PO."
              badge={`${model?.rmAdjustments?.length || 0} RM adj · ${model?.productAdjustments?.length || 0} prod adj · ${model?.vendorRmLots?.length || 0} lots`}
              icon={ShieldAlert}
              onBackToTop={() => scrollToSection('top')}
            >
              <ReportSubTabBar
                activeKey={adjTab}
                onChange={setAdjTab}
                tabs={[
                  { key: 'lots', label: 'RM Lots by Supplier', count: model?.vendorRmLots?.length || 0 },
                  { key: 'rm_adj', label: 'RM Adjustments (Vendor Traced)', count: model?.rmAdjustments?.length || 0 },
                  { key: 'waste_ret', label: 'RM Wastage & Purchase Returns', count: (model?.rmWastage?.length || 0) + (model?.purchaseReturns?.length || 0) },
                  { key: 'prod_adj', label: 'Product Adjustments & Wastage', count: (model?.productAdjustments?.length || 0) + (model?.productWastage?.length || 0) },
                ]}
              />

              {adjTab === 'lots' ? (
                <ReportDataTable
                  rows={model?.vendorRmLots || []}
                  columns={vendorLotCols}
                  searchFields={(r) => [r.batchNumber, r.supplierName, r.poRef, r.rmCode, r.rmName]}
                  searchPlaceholder="Search lot, supplier, PO, raw material..."
                  forceSearch
                  stickyFirstCol
                  hideZeroPredicate={(r) => r.remainingQty <= 0}
                  hideZeroLabel="Hide depleted lots"
                  dimRowPredicate={(r) => r.remainingQty <= 0}
                  onRowClick={() => navigate('/rm/stock')}
                  initialSortKey="withTax"
                  initialSortDir="desc"
                  csvFileName="vendor-rm-stock-lots.csv"
                />
              ) : adjTab === 'rm_adj' ? (
                <ReportDataTable
                  rows={model?.rmAdjustments || []}
                  columns={rmAdjCols}
                  searchFields={(r) => [r.rmCode, r.rmName, r.supplierName, r.sourcePoRef, r.notes]}
                  searchPlaceholder="Search material, vendor, PO, reason..."
                  stickyFirstCol
                  onRowClick={() => navigate('/rm/stock-adjustment/list')}
                  initialSortKey="date"
                  initialSortDir="desc"
                  csvFileName="vendor-traced-rm-adjustments.csv"
                />
              ) : adjTab === 'waste_ret' ? (
                <div className="space-y-4">
                  <ReportDataTable
                    rows={model?.rmWastage || []}
                    columns={[
                      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
                      { key: 'referenceNo', header: 'Waste Ref', nowrap: true },
                      { key: 'rmCode', header: 'RM Code', nowrap: true },
                      { key: 'rmName', header: 'Raw Material' },
                      { key: 'supplierName', header: 'Traced Vendor' },
                      { key: 'quantity', header: 'Qty', align: 'right', render: (r) => fmtQty(r.quantity, 2) },
                      { key: 'withTax', header: 'Loss Value', align: 'right', render: (r) => fmtInr(r.withTax) },
                      { key: 'notes', header: 'Remarks' },
                    ]}
                    searchFields={(r) => [r.referenceNo, r.rmCode, r.rmName, r.supplierName]}
                    searchPlaceholder="Search RM wastage..."
                    onRowClick={() => navigate('/waste/raw-material')}
                    csvFileName="vendor-traced-rm-wastage.csv"
                  />
                  <ReportDataTable
                    rows={model?.purchaseReturns || []}
                    columns={[
                      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
                      { key: 'referenceNo', header: 'Return Ref', nowrap: true },
                      { key: 'poRef', header: 'PO Ref', nowrap: true },
                      { key: 'supplierName', header: 'Supplier' },
                      { key: 'returnQty', header: 'Qty', align: 'right', render: (r) => `${fmtQty(r.returnQty, 2)} ${r.uom}` },
                      { key: 'returnReason', header: 'Reason' },
                      { key: 'withTax', header: 'Value', align: 'right', render: (r) => fmtInr(r.withTax) },
                      { key: 'status', header: 'Status' },
                    ]}
                    searchFields={(r) => [r.referenceNo, r.poRef, r.supplierName, r.returnReason]}
                    searchPlaceholder="Search purchase return..."
                    onRowClick={() => navigate('/purchase/returns')}
                    csvFileName="vendor-purchase-returns.csv"
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  <ReportDataTable
                    rows={model?.productAdjustments || []}
                    columns={prodAdjCols}
                    searchFields={(r) => [r.code, r.name, r.notes]}
                    searchPlaceholder="Search product adjustment..."
                    onRowClick={() => navigate('/products/stock-adjustment/list')}
                    csvFileName="product-stock-adjustments.csv"
                  />
                  <ReportDataTable
                    rows={model?.productWastage || []}
                    columns={[
                      { key: 'date', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.date) },
                      { key: 'referenceNo', header: 'Ref No', nowrap: true },
                      { key: 'code', header: 'Code', nowrap: true },
                      { key: 'name', header: 'Product' },
                      { key: 'quantity', header: 'Qty', align: 'right', render: (r) => fmtQty(r.quantity, 2) },
                      { key: 'reason', header: 'Reason' },
                      { key: 'createdBy', header: 'By' },
                    ]}
                    searchFields={(r) => [r.referenceNo, r.code, r.name, r.reason]}
                    searchPlaceholder="Search product wastage..."
                    csvFileName="product-wastage-audit.csv"
                  />
                </div>
              )}
            </AuditSectionCard>
          </>
        ) : null}

        {/* SECTION 8 · 9 INTERACTIVE COMPARISON & VENDOR ANALYTICS CHARTS */}
        {showCharts ? (
          <AuditSectionCard
            id="charts"
            title="9 Interactive Supplier / Vendor Analytics & Comparison Charts"
            subtitle="Compare Bar, Area & Pie views or inspect Data tables for RM POs, Asset Vendors, Expenses & Lots."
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
                title="1. Spend Stream Comparison (Without Tax / GST / With Tax)"
                subtitle="Raw Materials POs vs Asset Management vs Vendor & Total Expenses."
                data={model?.charts?.streamComparison || []}
                layout="vertical"
                globalSwitch={globalChartSwitch}
                pieKey="withTax"
                series={[
                  { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                  { key: 'taxAmt', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                  { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Stream' },
                  { key: 'docs', header: 'Docs', align: 'right' },
                  { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                  { key: 'taxAmt', header: 'GST Tax', align: 'right', render: (r) => fmtInr(r.taxAmt) },
                  { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="2. Top 12 Overall Vendors (RM PO + Asset + Expense)"
                subtitle="Stacked contribution by each procurement & expense stream."
                data={model?.charts?.topOverall || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="combinedWithTax"
                series={[
                  { key: 'rmPoWithTax', label: 'RM POs', stackId: 'v', color: REPORT_CHART_COLORS.emerald },
                  { key: 'assetWithTax', label: 'Assets', stackId: 'v', color: REPORT_CHART_COLORS.cyan },
                  { key: 'expenseWithTax', label: 'Expenses', stackId: 'v', color: REPORT_CHART_COLORS.indigo },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Vendor' },
                  { key: 'rmPoWithTax', header: 'RM POs', align: 'right', render: (r) => fmtInr(r.rmPoWithTax) },
                  { key: 'assetWithTax', header: 'Assets', align: 'right', render: (r) => fmtInr(r.assetWithTax) },
                  { key: 'expenseWithTax', header: 'Expenses', align: 'right', render: (r) => fmtInr(r.expenseWithTax) },
                  { key: 'combinedWithTax', header: 'Total', align: 'right', render: (r) => fmtInr(r.combinedWithTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="3. Top 12 Raw Material Vendors (/purchase-orders)"
                subtitle="Excl Tax, GST Tax, Total PO Spend & Unpaid Balance."
                data={model?.charts?.topRmVendors || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withTax"
                series={[
                  { key: 'exclTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                  { key: 'taxAmt', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                  { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'RM Vendor' },
                  { key: 'exclTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.exclTax) },
                  { key: 'taxAmt', header: 'GST Tax', align: 'right', render: (r) => fmtInr(r.taxAmt) },
                  { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                  { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInr(r.dueAmount) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="4. Top Asset Management Vendors (/asset-management/)"
                subtitle="Capital Asset PO spend (Excl/Tax/With Tax) vs Registered Capitalized Cost."
                data={model?.charts?.topAssetVendors || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="poWithTax"
                series={[
                  { key: 'poExclTax', label: 'PO Excl Tax', color: REPORT_CHART_COLORS.blue },
                  { key: 'poWithTax', label: 'PO Grand Total', color: REPORT_CHART_COLORS.cyan },
                  { key: 'capitalizedCost', label: 'Assets Reg Cost', color: REPORT_CHART_COLORS.indigo },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Asset Vendor' },
                  { key: 'poExclTax', header: 'PO Excl', align: 'right', render: (r) => fmtInr(r.poExclTax) },
                  { key: 'poTaxAmt', header: 'PO Tax', align: 'right', render: (r) => fmtInr(r.poTaxAmt) },
                  { key: 'poWithTax', header: 'PO Total', align: 'right', render: (r) => fmtInr(r.poWithTax) },
                  { key: 'capitalizedCost', header: 'Assets Cost', align: 'right', render: (r) => fmtInr(r.capitalizedCost) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="5. Top Expense Vendors (/finance/expenses)"
                subtitle="Vendor expense spend split into Taxable Base, GST Input & Unpaid Due."
                data={model?.charts?.topExpenseVendors || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withTax"
                series={[
                  { key: 'exclTax', label: 'Taxable Base', color: REPORT_CHART_COLORS.indigo },
                  { key: 'taxAmt', label: 'GST Input', color: REPORT_CHART_COLORS.amber },
                  { key: 'withTax', label: 'Total', color: REPORT_CHART_COLORS.orange },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Expense Vendor' },
                  { key: 'exclTax', header: 'Taxable Base', align: 'right', render: (r) => fmtInr(r.exclTax) },
                  { key: 'taxAmt', header: 'GST Input', align: 'right', render: (r) => fmtInr(r.taxAmt) },
                  { key: 'withTax', header: 'Total', align: 'right', render: (r) => fmtInr(r.withTax) },
                  { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInr(r.dueAmount) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="6. Monthly Procurement Timeline (RM + Assets + Expenses)"
                subtitle="Monthly trend comparing direct RM POs, Asset POs & Vendor Expenses."
                data={model?.charts?.monthlySpendTrend || []}
                layout="vertical"
                defaultType="area"
                globalSwitch={globalChartSwitch}
                pieKey="totalWithTax"
                series={[
                  { key: 'rmPoWithTax', label: 'RM POs', color: REPORT_CHART_COLORS.emerald },
                  { key: 'assetWithTax', label: 'Asset POs', color: REPORT_CHART_COLORS.cyan },
                  { key: 'expenseWithTax', label: 'Vendor Exp', color: REPORT_CHART_COLORS.indigo },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Month' },
                  { key: 'rmPoWithTax', header: 'RM POs', align: 'right', render: (r) => fmtInr(r.rmPoWithTax) },
                  { key: 'assetWithTax', header: 'Asset POs', align: 'right', render: (r) => fmtInr(r.assetWithTax) },
                  { key: 'expenseWithTax', header: 'Vendor Exp', align: 'right', render: (r) => fmtInr(r.expenseWithTax) },
                  { key: 'totalWithTax', header: 'Combined', align: 'right', render: (r) => fmtInr(r.totalWithTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="7. Payment Settlement across Streams"
                subtitle="Settled vs Outstanding Payable Balance for RM POs, Vendor Expenses & Asset Invoices."
                data={model?.charts?.paymentSettlement || []}
                layout="vertical"
                globalSwitch={globalChartSwitch}
                pieKey="dueAmount"
                series={[
                  { key: 'paidAmount', label: 'Paid', color: REPORT_CHART_COLORS.emerald },
                  { key: 'dueAmount', label: 'Unpaid Due', color: REPORT_CHART_COLORS.rose },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Stream' },
                  { key: 'paidAmount', header: 'Paid', align: 'right', render: (r) => fmtInr(r.paidAmount) },
                  { key: 'dueAmount', header: 'Due', align: 'right', render: (r) => fmtInr(r.dueAmount) },
                  { key: 'withTax', header: 'Total Billed', align: 'right', render: (r) => fmtInr(r.withTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="8. Finance Expenses by Category (Vendor vs Internal)"
                subtitle="Breakdown across all expense categories showing vendor vs internal share."
                data={model?.charts?.expenseByCategory || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withTax"
                series={[
                  { key: 'vendorWithTax', label: 'Vendor Exp', stackId: 'e', color: REPORT_CHART_COLORS.indigo },
                  { key: 'internalWithTax', label: 'Internal Exp', stackId: 'e', color: REPORT_CHART_COLORS.blue },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Category' },
                  { key: 'vendorWithTax', header: 'Vendor Exp', align: 'right', render: (r) => fmtInr(r.vendorWithTax) },
                  { key: 'internalWithTax', header: 'Internal Exp', align: 'right', render: (r) => fmtInr(r.internalWithTax) },
                  { key: 'withTax', header: 'Total', align: 'right', render: (r) => fmtInr(r.withTax) },
                ]}
                isDark={isDark}
              />

              <ChartWithTableCard
                title="9. Supplier RM Stock Health & Adjustment / Expiry Exposure"
                subtitle="Live stock value held by supplier lot vs expired lots & traced adjustments."
                data={model?.charts?.vendorLotHealth || []}
                layout="horizontal"
                globalSwitch={globalChartSwitch}
                pieKey="withTax"
                series={[
                  { key: 'activeStockWithTax', label: 'Safe Stock', stackId: 'l', color: REPORT_CHART_COLORS.emerald },
                  { key: 'expiredStockWithTax', label: 'Expired Stock', stackId: 'l', color: REPORT_CHART_COLORS.rose },
                  { key: 'adjImpact', label: 'Adj Exposure', color: REPORT_CHART_COLORS.amber },
                ]}
                valueFormatter={formatCompactInrAxis}
                tableColumns={[
                  { key: 'name', header: 'Supplier' },
                  { key: 'activeStockWithTax', header: 'Safe Stock', align: 'right', render: (r) => fmtInr(r.activeStockWithTax) },
                  { key: 'expiredStockWithTax', header: 'Expired', align: 'right', render: (r) => fmtInr(r.expiredStockWithTax) },
                  { key: 'adjImpact', header: 'Adj Impact', align: 'right', render: (r) => fmtInr(r.adjImpact) },
                ]}
                isDark={isDark}
              />
            </div>
          </AuditSectionCard>
        ) : null}
      </div>

      {/* VENDOR 360 INSPECTOR MODAL */}
      {inspectedVendor && inspectedSlice ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4 backdrop-blur-xs"
          onClick={() => setInspectedVendor(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900 sm:text-base dark:text-white">
                    {inspectedVendor.name}
                  </h3>
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    Rank #{inspectedVendor.rank}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  GSTIN: {inspectedVendor.gstin} · Phone: {inspectedVendor.phone} · Streams: {formatVendorStreamsLabel(inspectedVendor.streamsList)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedVendor(null)}
                className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                aria-label="Close vendor inspector"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto p-3 sm:p-4 text-xs">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-800/50">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Combined Total</div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">{fmtInr(inspectedVendor.combinedWithTax)}</div>
                  <div className="text-[10px] text-slate-500">Paid {fmtInr(inspectedVendor.combinedPaid)} · Due {fmtInr(inspectedVendor.combinedDue)}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                  <div className="text-[10px] font-bold uppercase text-emerald-600">RM POs ({inspectedVendor.rmPoCount})</div>
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-300">{fmtInr(inspectedVendor.rmPoWithTax)}</div>
                  <div className="text-[10px] text-slate-500">Lots Stock: {fmtInr(inspectedVendor.rmLotsStockWithTax)}</div>
                </div>
                <div className="rounded-xl border border-cyan-200 bg-cyan-50/50 p-2.5 dark:border-cyan-900/50 dark:bg-cyan-950/30">
                  <div className="text-[10px] font-bold uppercase text-cyan-600">Assets ({inspectedVendor.assetPoCount} POs)</div>
                  <div className="text-sm font-black text-cyan-700 dark:text-cyan-300">{fmtInr(inspectedVendor.assetEffectiveWith)}</div>
                  <div className="text-[10px] text-slate-500">{inspectedVendor.assetsCount} Registered Assets</div>
                </div>
                <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-2.5 dark:border-violet-900/50 dark:bg-violet-950/30">
                  <div className="text-[10px] font-bold uppercase text-violet-600">Expenses ({inspectedVendor.expenseCount})</div>
                  <div className="text-sm font-black text-violet-700 dark:text-violet-300">{fmtInr(inspectedVendor.expenseWithTax)}</div>
                  <div className="text-[10px] text-slate-500">Due: {fmtInr(inspectedVendor.expenseDue)}</div>
                </div>
              </div>

              {inspectedSlice.rmPOs.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">RM Purchase Orders ({inspectedSlice.rmPOs.length})</h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/70">
                        <tr>
                          <th className="px-2 py-1.5 text-left">PO Ref</th>
                          <th className="px-2 py-1.5 text-left">Date</th>
                          <th className="px-2 py-1.5 text-left">Items</th>
                          <th className="px-2 py-1.5 text-right">Without Tax</th>
                          <th className="px-2 py-1.5 text-right">Tax</th>
                          <th className="px-2 py-1.5 text-right">Total</th>
                          <th className="px-2 py-1.5 text-right">Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {inspectedSlice.rmPOs.map((p) => (
                          <tr key={p.id}>
                            <td className="px-2 py-1 font-mono font-bold text-indigo-600">{p.referenceNo}</td>
                            <td className="px-2 py-1">{fmtDateISO(p.date)}</td>
                            <td className="px-2 py-1 max-w-[200px] truncate">{p.rmName}</td>
                            <td className="px-2 py-1 text-right">{fmtInr(p.exclTax)}</td>
                            <td className="px-2 py-1 text-right">{fmtInr(p.taxAmt)}</td>
                            <td className="px-2 py-1 text-right font-bold">{fmtInr(p.withTax)}</td>
                            <td className="px-2 py-1 text-right text-rose-600 font-semibold">{fmtInr(p.dueAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {inspectedSlice.assetPOs.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Asset Management POs ({inspectedSlice.assetPOs.length})</h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/70">
                        <tr>
                          <th className="px-2 py-1.5 text-left">PO No</th>
                          <th className="px-2 py-1.5 text-left">Date</th>
                          <th className="px-2 py-1.5 text-left">Equipment / Description</th>
                          <th className="px-2 py-1.5 text-right">Without Tax</th>
                          <th className="px-2 py-1.5 text-right">GST</th>
                          <th className="px-2 py-1.5 text-right">Grand Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {inspectedSlice.assetPOs.map((a) => (
                          <tr key={a.id}>
                            <td className="px-2 py-1 font-mono font-bold text-cyan-600">{a.poNo}</td>
                            <td className="px-2 py-1">{fmtDateISO(a.date)}</td>
                            <td className="px-2 py-1 max-w-[240px] truncate">{a.itemsSummary}</td>
                            <td className="px-2 py-1 text-right">{fmtInr(a.exclTax)}</td>
                            <td className="px-2 py-1 text-right">{fmtInr(a.taxAmt)}</td>
                            <td className="px-2 py-1 text-right font-bold">{fmtInr(a.withTax)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {inspectedSlice.expenses.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">Vendor Expenses ({inspectedSlice.expenses.length})</h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/70">
                        <tr>
                          <th className="px-2 py-1.5 text-left">Exp No</th>
                          <th className="px-2 py-1.5 text-left">Date</th>
                          <th className="px-2 py-1.5 text-left">Category &amp; Title</th>
                          <th className="px-2 py-1.5 text-right">Base</th>
                          <th className="px-2 py-1.5 text-right">GST</th>
                          <th className="px-2 py-1.5 text-right">Total</th>
                          <th className="px-2 py-1.5 text-right">Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {inspectedSlice.expenses.map((e) => (
                          <tr key={e.id}>
                            <td className="px-2 py-1 font-mono font-bold text-violet-600">{e.expenseNumber}</td>
                            <td className="px-2 py-1">{fmtDateISO(e.date)}</td>
                            <td className="px-2 py-1 max-w-[220px] truncate">{e.category} — {e.title}</td>
                            <td className="px-2 py-1 text-right">{fmtInr(e.exclTax)}</td>
                            <td className="px-2 py-1 text-right">{fmtInr(e.gstAmt)}</td>
                            <td className="px-2 py-1 text-right font-bold">{fmtInr(e.withTax)}</td>
                            <td className="px-2 py-1 text-right text-rose-600 font-semibold">{fmtInr(e.dueAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {inspectedSlice.rmAdjs.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-rose-600">Traced RM Adjustments ({inspectedSlice.rmAdjs.length})</h4>
                  <div className="overflow-x-auto rounded-xl border border-rose-200 dark:border-rose-900/50">
                    <table className="w-full text-[11px]">
                      <thead className="bg-rose-50 dark:bg-rose-950/30">
                        <tr>
                          <th className="px-2 py-1.5 text-left">Material</th>
                          <th className="px-2 py-1.5 text-left">Source PO</th>
                          <th className="px-2 py-1.5 text-right">Qty</th>
                          <th className="px-2 py-1.5 text-right">Value With Tax</th>
                          <th className="px-2 py-1.5 text-left">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rose-100 dark:divide-rose-900/30">
                        {inspectedSlice.rmAdjs.map((a) => (
                          <tr key={a.id}>
                            <td className="px-2 py-1 font-semibold">{a.rmCode} {a.rmName}</td>
                            <td className="px-2 py-1 font-mono">{a.sourcePoRef}</td>
                            <td className="px-2 py-1 text-right">{fmtQty(a.quantity, 2)} {a.uom}</td>
                            <td className="px-2 py-1 text-right font-bold">{fmtInr(a.withTax)}</td>
                            <td className="px-2 py-1">{a.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
