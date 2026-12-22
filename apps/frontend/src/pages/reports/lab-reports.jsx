import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Award,
  BarChart2,
  Beaker,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileCheck2,
  FlaskConical,
  Layers,
  Microscope,
  PackageCheck,
  PieChart as PieIcon,
  ShieldAlert,
  ShieldCheck,
  Tag,
  TrendingUp,
  Truck,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import {
  buildCsvString,
  fmtDateISO,
  fmtInr,
  fmtQty,
  formatCompactInrAxis,
  getLabStatusBadge,
  normalizeLabReportsPayload,
  REPORT_CHART_COLORS,
} from '@/utils/labReportsUtils';
import {
  AuditSectionCard,
  ChartWithTableCard,
  ReportChartTableToggleBar,
  ReportDataTable,
  TaxBreakdownKpiCard,
} from '@/components/reports/RawMaterialsReportParts';
import SearchableSelect from '@/components/ui/SearchableSelect';

const AUTO_REFRESH_INTERVAL_MS = 30000;

const NAV_SECTIONS = [
  {
    id: 'summary',
    label: 'Summary',
    dotCls: 'bg-violet-500',
    activeCls: 'bg-gradient-to-r from-violet-600 to-indigo-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  },
  {
    id: 'grn-list',
    label: 'GRN Receipts',
    dotCls: 'bg-blue-500',
    activeCls: 'bg-gradient-to-r from-blue-600 to-sky-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
  },
  {
    id: 'rm-lab',
    label: 'RM Lab Pending & Results',
    dotCls: 'bg-emerald-500',
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'rm-categories',
    label: 'RM Lab Categories',
    dotCls: 'bg-indigo-500',
    activeCls: 'bg-gradient-to-r from-indigo-600 to-purple-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'lab-inventory',
    label: 'Lab Stock & Usage',
    dotCls: 'bg-cyan-500',
    activeCls: 'bg-gradient-to-r from-cyan-600 to-sky-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-cyan-300 bg-cyan-50 text-cyan-700 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  {
    id: 'production-qc',
    label: 'Production QC Queue',
    dotCls: 'bg-amber-500',
    activeCls: 'bg-gradient-to-r from-amber-500 to-orange-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'charts',
    label: 'Analytics (9)',
    dotCls: 'bg-rose-500',
    activeCls: 'bg-gradient-to-r from-rose-600 to-pink-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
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

function StatusPill({ status, isExempt = false }) {
  const { label, cls } = getLabStatusBadge(status, isExempt);
  return (
    <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${cls}`}>
      {label}
    </span>
  );
}

function ModuleShortcutPill({ label, to, onClick }) {
  return (
    <button
      type="button"
      onClick={() => onClick(to)}
      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200/80 bg-indigo-50/70 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
    >
      <span>{label}</span>
      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
    </button>
  );
}

function SubTabBar({ tabs, activeKey, onChange }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-1 dark:border-slate-800 dark:bg-slate-950/60">
      {tabs.map((t) => {
        const active = activeKey === t.key;
        return (
          <button
            key={t.key}
            type="button"
            onClick={() => onChange(t.key)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all ${
              active
                ? 'bg-indigo-600 text-white shadow-2xs'
                : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
          >
            <span>{t.label}</span>
            <span
              className={`rounded-full px-1.5 py-0.2 text-[9.5px] tabular-nums ${
                active ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {t.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function LabReportsPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'Manufacturing ERP';

  const [datePreset, setDatePreset] = useState('all');
  const [rawPayload, setRawPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Unified Charts / Tables On|Off bar (matching all ERP reports)
  const [showCharts, setShowCharts] = useState(true);
  const [showTables, setShowTables] = useState(true);
  const [globalChartSwitch, setGlobalChartSwitch] = useState({ type: null, seq: 0 });
  const [activeNav, setActiveNav] = useState('summary');
  const [visitedNavIds, setVisitedNavIds] = useState(() => new Set(['summary']));

  // Sub-tabs inside consolidated sections
  const [rmLabTab, setRmLabTab] = useState('results'); // 'pending' | 'results' | 'items' | 'legacy'
  const [labInvTab, setLabInvTab] = useState('items'); // 'items' | 'usages'
  const [prodQcTab, setProdQcTab] = useState('batches'); // 'queue' | 'batches' | 'days' | 'evaluations'

  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );
  const pendingScrollRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains('dark'));
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const fetchLabReport = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) {
        setSyncing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await api.get('/reports/lab-reports', { params: { datePreset } });
        if (isMountedRef.current) {
          setRawPayload(res.data || {});
          setLoadError('');
        }
      } catch (err) {
        if (isMountedRef.current && !silent) {
          setLoadError(err?.response?.data?.message || err?.message || 'Failed to load lab reports');
        }
      } finally {
        if (isMountedRef.current) {
          setLoading(false);
          setSyncing(false);
        }
      }
    },
    [datePreset]
  );

  // Initial load + automatic background polling every 30s + window focus/visibility sync
  useEffect(() => {
    fetchLabReport({ silent: false });
  }, [fetchLabReport]);

  useAutoRefresh(() => fetchLabReport({ silent: true }), AUTO_REFRESH_INTERVAL_MS);

  const markVisitedAndActivate = useCallback((id) => {
    setActiveNav(id);
    setVisitedNavIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const handleTurnChartsOn = useCallback(() => setShowCharts(true), []);
  const handleTurnChartsOff = useCallback(() => {
    setShowCharts(false);
    setShowTables((prev) => (prev ? prev : true));
  }, []);
  const handleTurnTablesOn = useCallback(() => setShowTables(true), []);
  const handleTurnTablesOff = useCallback(() => {
    setShowTables(false);
    setShowCharts((prev) => (prev ? prev : true));
  }, []);

  const scrollToSection = useCallback(
    (id) => {
      markVisitedAndActivate(id);
      let needsRender = false;
      if (id === 'charts' && !showCharts) {
        setShowCharts(true);
        needsRender = true;
      }
      if (['grn-list', 'rm-lab', 'rm-categories', 'lab-inventory', 'production-qc'].includes(id) && !showTables) {
        setShowTables(true);
        needsRender = true;
      }
      if (needsRender) {
        pendingScrollRef.current = id;
        return;
      }
      const el = document.getElementById(id);
      if (el) {
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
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

  const model = useMemo(() => (rawPayload ? normalizeLabReportsPayload(rawPayload) : null), [rawPayload]);
  const s = model?.summary || {};
  const grnS = s.grns || {};
  const rmLabS = s.rmLab || {};
  const catS = s.categories || {};
  const invS = s.labInventory || {};
  const prodS = s.productionQc || {};
  const healthS = s.overallHealth || {};

  // Auto-select Pending queue subtab if items exist, otherwise show Results or Categories seamlessly
  const handleGlobalChartSwitch = useCallback((type) => {
    setShowCharts(true);
    setGlobalChartSwitch((prev) => ({ type, seq: prev.seq + 1 }));
  }, []);

  const handleDownloadFullCsv = useCallback(() => {
    if (!model) return;
    const cols = [
      { key: 'referenceNo', header: 'GRN Ref' },
      { key: 'receivedDate', header: 'Received Date', csvValue: (r) => fmtDateISO(r.receivedDate) },
      { key: 'poReference', header: 'PO Ref' },
      { key: 'supplierName', header: 'Supplier' },
      { key: 'materialNames', header: 'Materials' },
      { key: 'receivedQty', header: 'Received Qty' },
      { key: 'sampleQty', header: 'Sample Qty' },
      { key: 'rejectedQty', header: 'Rejected Qty' },
      { key: 'isExempt', header: 'Lab Mode', csvValue: (r) => (r.isExempt ? 'EXEMPT' : 'LAB REQUIRED') },
      { key: 'status', header: 'Lab Status' },
      { key: 'overallDecision', header: 'Lab Decision' },
      { key: 'inventoryStatus', header: 'Inventory Status' },
      { key: 'withoutTax', header: 'Without Tax (INR)' },
      { key: 'gstTax', header: 'GST Tax (INR)' },
      { key: 'withTax', header: 'With Tax (INR)' },
    ];
    const csv = buildCsvString(model.grns, cols);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lab-reports-${datePreset}-${fmtDateISO(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [model, datePreset]);

  // ── Table Column Definitions ──
  const grnColumns = useMemo(
    () => [
      {
        key: 'referenceNo',
        header: 'GRN #',
        nowrap: true,
        render: (r) => (
          <div className="font-bold text-indigo-600 dark:text-indigo-400">
            <div>{r.referenceNo}</div>
            <div className="text-[10px] font-medium text-slate-400">{r.poReference}</div>
          </div>
        ),
      },
      {
        key: 'receivedDate',
        header: 'Date',
        nowrap: true,
        render: (r) => <span className="tabular-nums text-slate-600 dark:text-slate-300">{fmtDateISO(r.receivedDate)}</span>,
      },
      {
        key: 'supplierName',
        header: 'Supplier',
        render: (r) => (
          <div className="min-w-[120px] max-w-[180px]">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100" title={r.supplierName}>
              {r.supplierName}
            </div>
            <div className="truncate text-[10px] text-slate-400">Inv: {r.invoiceNumber}</div>
          </div>
        ),
      },
      {
        key: 'materialNames',
        header: 'Raw Materials',
        render: (r) => (
          <div className="min-w-[130px] max-w-[220px]">
            <div className="truncate font-medium text-slate-800 dark:text-slate-200" title={r.materialNames}>
              {r.materialNames}
            </div>
            <div className="truncate text-[10px] text-slate-400">
              {r.itemCount} line(s) {r.materialCodes ? `· ${r.materialCodes}` : ''}
            </div>
          </div>
        ),
      },
      {
        key: 'receivedQty',
        header: 'Qty / Sample',
        align: 'right',
        nowrap: true,
        render: (r) => (
          <div className="text-right tabular-nums">
            <div className="font-bold text-slate-900 dark:text-slate-100">
              {fmtQty(r.receivedQty)} {r.uom}
            </div>
            <div className="text-[10px] text-slate-400">
              Smp: {fmtQty(r.sampleQty)} · Rej: {fmtQty(r.rejectedQty)}
            </div>
          </div>
        ),
      },
      {
        key: 'isExempt',
        header: 'Lab Clearance',
        nowrap: true,
        sortValue: (r) => (r.isExempt ? 'EXEMPT' : r.overallDecision),
        render: (r) => (
          <div className="flex flex-col gap-0.5">
            <StatusPill status={r.overallDecision || r.status} isExempt={r.isExempt} />
            {r.isExempt ? (
              <span className="text-[9.5px] text-slate-400">Direct Upload</span>
            ) : (
              <span className="text-[9.5px] text-slate-500 dark:text-slate-400">By: {r.testedBy}</span>
            )}
          </div>
        ),
      },
      {
        key: 'inventoryStatus',
        header: 'Stock Status',
        nowrap: true,
        render: (r) => <StatusPill status={r.inventoryStatus} />,
      },
      {
        key: 'withoutTax',
        header: 'Without Tax',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="tabular-nums text-slate-700 dark:text-slate-300">{fmtInr(r.withoutTax)}</span>,
      },
      {
        key: 'gstTax',
        header: 'GST Tax',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="tabular-nums text-amber-600 dark:text-amber-400">{fmtInr(r.gstTax)}</span>,
      },
      {
        key: 'withTax',
        header: 'With Tax',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100">{fmtInr(r.withTax)}</span>,
      },
    ],
    []
  );

  const pendingRmColumns = useMemo(
    () => [
      {
        key: 'referenceNo',
        header: 'GRN #',
        nowrap: true,
        render: (r) => (
          <div className="font-bold text-violet-600 dark:text-violet-400">
            <div>{r.referenceNo}</div>
            <div className="text-[10px] text-slate-400">{r.poReference}</div>
          </div>
        ),
      },
      {
        key: 'receivedDate',
        header: 'Received Date',
        nowrap: true,
        render: (r) => fmtDateISO(r.receivedDate),
      },
      {
        key: 'ageHours',
        header: 'Queue Age',
        align: 'right',
        nowrap: true,
        render: (r) => (
          <span className={`font-bold tabular-nums ${r.isUrgent ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}`}>
            {r.ageHours}h {r.isUrgent ? '(URGENT)' : ''}
          </span>
        ),
      },
      { key: 'supplierName', header: 'Supplier' },
      { key: 'materialNames', header: 'Materials Pending Test' },
      {
        key: 'receivedQty',
        header: 'Qty',
        align: 'right',
        nowrap: true,
        render: (r) => `${fmtQty(r.receivedQty)} ${r.uom}`,
      },
      {
        key: 'withoutTax',
        header: 'Without Tax',
        align: 'right',
        nowrap: true,
        render: (r) => fmtInr(r.withoutTax),
      },
      {
        key: 'gstTax',
        header: 'GST',
        align: 'right',
        nowrap: true,
        render: (r) => fmtInr(r.gstTax),
      },
      {
        key: 'withTax',
        header: 'With Tax',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span>,
      },
    ],
    []
  );

  const rmLabResultsColumns = useMemo(
    () => [
      {
        key: 'grnReference',
        header: 'GRN / PO',
        nowrap: true,
        render: (r) => (
          <div>
            <div className="font-bold text-indigo-600 dark:text-indigo-400">{r.grnReference}</div>
            <div className="text-[10px] text-slate-400">{r.poReference}</div>
          </div>
        ),
      },
      {
        key: 'testedAt',
        header: 'Tested Date',
        nowrap: true,
        render: (r) => fmtDateISO(r.testedAt),
      },
      {
        key: 'supplierName',
        header: 'Supplier',
        render: (r) => (
          <div className="max-w-[160px] truncate font-medium" title={r.supplierName}>
            {r.supplierName}
          </div>
        ),
      },
      {
        key: 'materialNames',
        header: 'Materials Inspected',
        render: (r) => (
          <div className="max-w-[210px]">
            <div className="truncate font-medium" title={r.materialNames}>
              {r.materialNames}
            </div>
            <div className="text-[10px] text-slate-400">
              {r.totalMaterials} RM ({r.testedCount} lab tested · {r.exemptCount} exempt)
            </div>
          </div>
        ),
      },
      {
        key: 'overallDecision',
        header: 'Decision',
        nowrap: true,
        render: (r) => <StatusPill status={r.overallDecision} />,
      },
      {
        key: 'testedBy',
        header: 'Tester',
        nowrap: true,
      },
      {
        key: 'sampleQty',
        header: 'Sample Qty',
        align: 'right',
        nowrap: true,
        render: (r) => fmtQty(r.sampleQty),
      },
      {
        key: 'withoutTax',
        header: 'Without Tax',
        align: 'right',
        nowrap: true,
        render: (r) => fmtInr(r.withoutTax),
      },
      {
        key: 'gstTax',
        header: 'GST',
        align: 'right',
        nowrap: true,
        render: (r) => fmtInr(r.gstTax),
      },
      {
        key: 'withTax',
        header: 'With Tax',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span>,
      },
    ],
    []
  );

  const rmResultItemsColumns = useMemo(
    () => [
      { key: 'grnReference', header: 'GRN #', nowrap: true },
      {
        key: 'rmName',
        header: 'Raw Material',
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.rmName}</div>
            <div className="text-[10px] text-slate-400">{r.rmId}</div>
          </div>
        ),
      },
      { key: 'supplierName', header: 'Supplier' },
      { key: 'rmLabCategoryName', header: 'Lab Class', nowrap: true },
      {
        key: 'outcome',
        header: 'Result',
        nowrap: true,
        render: (r) => <StatusPill status={r.outcome} isExempt={!r.needTesting} />,
      },
      {
        key: 'expiryDate',
        header: 'Approved Expiry',
        nowrap: true,
        render: (r) => fmtDateISO(r.expiryDate),
      },
      {
        key: 'parametersSummary',
        header: 'Parameters / Notes',
        render: (r) => (
          <div className="max-w-[230px] truncate text-slate-600 dark:text-slate-300" title={r.testNotes || r.parametersSummary}>
            {r.parametersSummary !== '—' ? r.parametersSummary : r.testNotes || '—'}
          </div>
        ),
      },
      { key: 'testedBy', header: 'Tester', nowrap: true },
    ],
    []
  );

  const categoryColumns = useMemo(
    () => [
      {
        key: 'code',
        header: 'Code',
        nowrap: true,
        render: (r) => <span className="font-bold text-indigo-600 dark:text-indigo-400">{r.code}</span>,
      },
      {
        key: 'name',
        header: 'RM Lab Category',
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
            <div className="text-[10px] text-slate-400">{r.rmExamples}</div>
          </div>
        ),
      },
      {
        key: 'parameterCount',
        header: 'Tests',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="font-bold tabular-nums">{r.parameterCount}</span>,
      },
      {
        key: 'labTestsList',
        header: 'Test Parameters',
        render: (r) => (
          <div className="max-w-[240px] text-[11px] text-slate-600 dark:text-slate-300">
            {r.labTestsList || '—'}
          </div>
        ),
      },
      {
        key: 'requiredRulesSummary',
        header: 'Acceptable Specification',
        render: (r) => (
          <div className="max-w-[260px] text-[11px] text-slate-600 dark:text-slate-300">
            {r.requiredRulesSummary}
          </div>
        ),
      },
      {
        key: 'grnTestsCount',
        header: 'Applied GRNs',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="tabular-nums font-semibold">{r.grnTestsCount}</span>,
      },
      {
        key: 'status',
        header: 'Status',
        nowrap: true,
        render: (r) => <StatusPill status={r.status} />,
      },
    ],
    []
  );

  const labInventoryItemColumns = useMemo(
    () => [
      { key: 'name', header: 'Item / Reagent Name' },
      { key: 'itemCategory', header: 'Category', nowrap: true },
      {
        key: 'currentStock',
        header: 'Current Stock',
        align: 'right',
        nowrap: true,
        render: (r) => (
          <span className="font-bold tabular-nums">
            {fmtQty(r.currentStock)} {r.uom}
          </span>
        ),
      },
      {
        key: 'minimumStockLevel',
        header: 'Min Level',
        align: 'right',
        nowrap: true,
        render: (r) => `${fmtQty(r.minimumStockLevel)} ${r.uom}`,
      },
      {
        key: 'totalUsedQty',
        header: 'Total Consumed',
        align: 'right',
        nowrap: true,
        render: (r) => `${fmtQty(r.totalUsedQty)} ${r.uom}`,
      },
      { key: 'storageCondition', header: 'Storage', nowrap: true },
      { key: 'batchLotNumber', header: 'Batch / Lot #', nowrap: true },
      {
        key: 'expiryDate',
        header: 'Expiry',
        nowrap: true,
        render: (r) => (r.expiryDate ? fmtDateISO(r.expiryDate) : 'No Expiry'),
      },
      {
        key: 'status',
        header: 'Status',
        nowrap: true,
        render: (r) => <StatusPill status={r.status} />,
      },
    ],
    []
  );

  const labUsageColumns = useMemo(
    () => [
      {
        key: 'dateUsed',
        header: 'Date Used',
        nowrap: true,
        render: (r) => fmtDateISO(r.dateUsed),
      },
      { key: 'itemName', header: 'Reagent / Consumable' },
      { key: 'itemCategory', header: 'Category', nowrap: true },
      {
        key: 'quantityUsed',
        header: 'Qty Used',
        align: 'right',
        nowrap: true,
        render: (r) => (
          <span className="font-bold tabular-nums text-rose-600 dark:text-rose-400">
            -{fmtQty(r.quantityUsed)} {r.uom}
          </span>
        ),
      },
      { key: 'grnReference', header: 'GRN #', nowrap: true },
      { key: 'testedMaterials', header: 'Tested Materials' },
      { key: 'usedBy', header: 'Lab Analyst', nowrap: true },
    ],
    []
  );

  const batchQcColumns = useMemo(
    () => [
      {
        key: 'referenceNo',
        header: 'Batch #',
        nowrap: true,
        render: (r) => (
          <div>
            <div className="font-bold text-indigo-600 dark:text-indigo-400">{r.referenceNo}</div>
            <div className="text-[10px] text-slate-400">{r.productionType} · {r.batchStatus}</div>
          </div>
        ),
      },
      {
        key: 'mfd',
        header: 'MFD Date',
        nowrap: true,
        render: (r) => fmtDateISO(r.mfd),
      },
      {
        key: 'skuSummary',
        header: 'Products / SKUs',
        render: (r) => (
          <div className="min-w-[140px] max-w-[230px]">
            <div className="truncate font-medium" title={r.skuSummary}>{r.skuSummary}</div>
            <div className="text-[10px] text-slate-400">{r.daysCount} day(s) · {r.outputsCount} SKU run(s)</div>
          </div>
        ),
      },
      {
        key: 'qcStatus',
        header: 'QC Clearance',
        nowrap: true,
        render: (r) => (
          <div className="flex flex-col gap-0.5">
            <StatusPill status={r.qcStatus} isExempt={r.qcStatus === 'EXEMPT'} />
            {r.pendingDaysCount > 0 ? (
              <span className="text-[9.5px] font-semibold text-amber-600">{r.pendingDaysCount} day(s) pending</span>
            ) : null}
          </div>
        ),
      },
      {
        key: 'goodQty',
        header: 'Good / Reject',
        align: 'right',
        nowrap: true,
        render: (r) => (
          <div className="tabular-nums">
            <div className="font-bold text-slate-900 dark:text-slate-100">{fmtQty(r.goodQty)} {r.uom}</div>
            <div className="text-[10px] text-slate-400">
              Rej: {fmtQty(r.rejectedQty)} · Quar: {fmtQty(r.quarantineQty)}
            </div>
          </div>
        ),
      },
      {
        key: 'withoutTax',
        header: 'Without Tax',
        align: 'right',
        nowrap: true,
        render: (r) => fmtInr(r.withoutTax),
      },
      {
        key: 'gstTax',
        header: 'Header GST',
        align: 'right',
        nowrap: true,
        render: (r) => fmtInr(r.gstTax),
      },
      {
        key: 'withTax',
        header: 'Batch Total',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="font-bold">{fmtInr(r.withTax)}</span>,
      },
    ],
    []
  );

  const dayQcColumns = useMemo(
    () => [
      { key: 'batchReference', header: 'Batch #', nowrap: true },
      { key: 'dayLabel', header: 'Day', nowrap: true },
      {
        key: 'productionDate',
        header: 'Date',
        nowrap: true,
        render: (r) => fmtDateISO(r.productionDate),
      },
      { key: 'dayBatchCode', header: 'Day Batch Code', nowrap: true },
      { key: 'dayStatus', header: 'Floor Status', nowrap: true },
      {
        key: 'qcStatus',
        header: 'QC Status',
        nowrap: true,
        render: (r) => <StatusPill status={r.qcStatus} isExempt={r.qcStatus === 'EXEMPT'} />,
      },
      {
        key: 'goodQty',
        header: 'Output Qty',
        align: 'right',
        nowrap: true,
        render: (r) => fmtQty(r.goodQty),
      },
      {
        key: 'rejectedQty',
        header: 'Rejected',
        align: 'right',
        nowrap: true,
        render: (r) => fmtQty(r.rejectedQty),
      },
      {
        key: 'dayGrandTotal',
        header: 'Day Cost',
        align: 'right',
        nowrap: true,
        render: (r) => <span className="font-bold">{fmtInr(r.dayGrandTotal)}</span>,
      },
    ],
    []
  );

  const prodEvalColumns = useMemo(
    () => [
      { key: 'batchReference', header: 'Batch #', nowrap: true },
      {
        key: 'createdAt',
        header: 'Tested Date',
        nowrap: true,
        render: (r) => fmtDateISO(r.createdAt),
      },
      {
        key: 'productName',
        header: 'Product',
        render: (r) => (
          <div>
            <div className="font-semibold">{r.productName}</div>
            <div className="text-[10px] text-slate-400">{r.productCode}</div>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'QC Outcome',
        nowrap: true,
        render: (r) => <StatusPill status={r.status} />,
      },
      { key: 'qcNotes', header: 'QC Notes / Parameters', render: (r) => r.qcNotes || r.qcParamsSummary },
      { key: 'testedBy', header: 'QC Officer', nowrap: true },
      {
        key: 'expiryDate',
        header: 'Assigned Expiry',
        nowrap: true,
        render: (r) => fmtDateISO(r.expiryDate),
      },
    ],
    []
  );

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-clip px-2 py-2.5 sm:px-3 sm:py-3 space-y-2.5">
      {/* ── Top Sticky Control & Navigation Bar ── */}
      <div className="sticky top-0 z-20 -mx-2 sm:-mx-3 px-2 sm:px-3 py-2 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 space-y-2">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white shadow-sm">
              <FlaskConical className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                  Lab Reports
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <span className={`h-1.5 w-1.5 rounded-full bg-emerald-500 ${syncing ? 'animate-ping' : 'animate-pulse'}`} />
                  {syncing ? 'Auto-Syncing...' : 'Live Auto-Sync (30s)'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {companyName} · Unified audit across GRNs, Pending RM Tests, Lab Results, Categories, Lab Inventory &amp; Production QC Queue
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 justify-start lg:justify-end">
            <SearchableSelect
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value)}
              aria-label="Report period preset"
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {PERIOD_PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </SearchableSelect>

            <ReportChartTableToggleBar
              showCharts={showCharts}
              onTurnChartsOn={handleTurnChartsOn}
              onTurnChartsOff={handleTurnChartsOff}
              showTables={showTables}
              onTurnTablesOn={handleTurnTablesOn}
              onTurnTablesOff={handleTurnTablesOff}
              compact
            />

            <button
              type="button"
              onClick={handleDownloadFullCsv}
              disabled={!model}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Section Jump Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
          {NAV_SECTIONS.map((nav) => {
            const isActive = activeNav === nav.id;
            const isVisited = visitedNavIds.has(nav.id);
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => scrollToSection(nav.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all ${
                  isActive
                    ? nav.activeCls
                    : isVisited
                      ? nav.visitedCls
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-white' : nav.dotCls}`} />
                <span>{nav.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {loadError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {loadError}
        </div>
      ) : null}

      {loading && !model ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {/* ── 1. EXECUTIVE SUMMARY & TAX-SPLIT CARDS ── */}
          <AuditSectionCard
            id="summary"
            title="Executive Laboratory & QC Audit Summary"
            subtitle={`Period: ${model?.filterInfo?.label || 'All Time'} · Updated ${fmtDateISO(model?.fetchedAt)}`}
            badge={`${healthS.totalInspectionPoints || 0} Points`}
            icon={ShieldCheck}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 mb-2.5">
              <TaxBreakdownKpiCard
                title="GRN Receipts & Lab Gate Value"
                primaryValue={fmtInr(grnS.withTax)}
                primaryLabel={`${grnS.totalGrns || 0} GRNs`}
                subText={`${grnS.exemptGrns || 0} Exempt · ${grnS.labRequiredGrns || 0} Lab Tested · ${grnS.uploadedToInvCount || 0} Uploaded`}
                exclTax={grnS.withoutTax}
                taxAmt={grnS.gstTax}
                withTax={grnS.withTax}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={Truck}
                redirectLabel="Open /grn/list"
                onClick={() => navigate('/grn/list')}
                extraItems={[
                  { label: 'Total Items', value: `${grnS.totalItems || 0}` },
                  { label: 'Recv Qty', value: fmtQty(grnS.totalReceivedQty) },
                  { label: 'Sample Qty', value: fmtQty(grnS.totalSampleQty) },
                ]}
              />

              <TaxBreakdownKpiCard
                title="RM Lab Tested Lots Value"
                primaryValue={`${rmLabS.passRatePct ?? 100}%`}
                primaryLabel="Pass Rate"
                subText={`${rmLabS.completedTestsCount || 0} GRN Tests · ${rmLabS.pendingQueueCount || 0} Pending (${rmLabS.urgentPendingCount || 0} Urgent >24h)`}
                exclTax={rmLabS.testedGrnWithoutTax}
                taxAmt={rmLabS.testedGrnGstTax}
                withTax={rmLabS.testedGrnWithTax}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={Microscope}
                redirectLabel="Open /lab/results"
                onClick={() => navigate('/lab/results')}
                extraItems={[
                  { label: 'Approved', value: `${rmLabS.approvedCount || 0}` },
                  { label: 'Re-sample', value: `${rmLabS.resampleCount || 0}` },
                  { label: 'Rejected', value: `${rmLabS.rejectedCount || 0}` },
                ]}
              />

              <TaxBreakdownKpiCard
                title="Production QC Batches Valuation"
                primaryValue={fmtInr(prodS.withTax)}
                primaryLabel={`${prodS.totalBatchesCount || 0} Batches`}
                subText={`${prodS.pendingQueueCount || 0} In QC Queue · ${prodS.exemptBatchesCount || 0} Exempt · ${prodS.totalDaysCount || 0} Day Runs`}
                exclTax={prodS.withoutTax}
                taxAmt={prodS.gstTax}
                withTax={prodS.withTax}
                fmtInrFn={fmtInr}
                tone="violet"
                icon={ClipboardCheck}
                redirectLabel="Open /production/qc-queue"
                onClick={() => navigate('/production/qc-queue')}
                extraItems={[
                  { label: 'Good Qty', value: fmtQty(prodS.goodQtyTotal) },
                  { label: 'Rejected', value: fmtQty(prodS.rejectedQtyTotal) },
                  { label: 'Quarantine', value: fmtQty(prodS.quarantineQty) },
                ]}
              />
            </div>

            {/* Quick Status Strips for Categories, Lab Inventory, Pending Queues */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              <button
                type="button"
                onClick={() => navigate('/lab/pending')}
                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-left transition-colors hover:border-violet-400 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="text-[10px] font-bold uppercase text-slate-400">Pending RM Lab</div>
                <div className="mt-0.5 text-base font-black tabular-nums text-violet-700 dark:text-violet-300">
                  {rmLabS.pendingQueueCount || 0}
                </div>
                <div className="text-[10px] text-slate-500">{rmLabS.urgentPendingCount || 0} urgent &gt;24h</div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/lab/rm-lab-category')}
                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-left transition-colors hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="text-[10px] font-bold uppercase text-slate-400">RM Lab Categories</div>
                <div className="mt-0.5 text-base font-black tabular-nums text-indigo-700 dark:text-indigo-300">
                  {catS.activeCategories || 0} / {catS.totalCategories || 0}
                </div>
                <div className="text-[10px] text-slate-500">{catS.totalParametersDefined || 0} tests defined</div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/lab-inventory/list')}
                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-left transition-colors hover:border-cyan-400 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="text-[10px] font-bold uppercase text-slate-400">Lab Stock Items</div>
                <div className="mt-0.5 text-base font-black tabular-nums text-cyan-700 dark:text-cyan-300">
                  {invS.totalItems || 0}
                </div>
                <div className="text-[10px] text-slate-500">
                  {invS.alertCount || 0} alerts ({invS.expiredCount || 0} exp)
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/lab-inventory/use')}
                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-left transition-colors hover:border-sky-400 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="text-[10px] font-bold uppercase text-slate-400">Lab Chemical Usage</div>
                <div className="mt-0.5 text-base font-black tabular-nums text-sky-700 dark:text-sky-300">
                  {invS.totalUsagesCount || 0}
                </div>
                <div className="text-[10px] text-slate-500">{fmtQty(invS.totalQuantityConsumed)} units logged</div>
              </button>

              <button
                type="button"
                onClick={() => navigate('/production/qc-queue')}
                className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-left transition-colors hover:border-amber-400 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="text-[10px] font-bold uppercase text-slate-400">Production QC Queue</div>
                <div className="mt-0.5 text-base font-black tabular-nums text-amber-700 dark:text-amber-300">
                  {prodS.pendingQueueCount || 0}
                </div>
                <div className="text-[10px] text-slate-500">{prodS.evaluatedTestsCount || 0} evaluations</div>
              </button>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 text-left dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-[10px] font-bold uppercase text-slate-400">Gate Compliance</div>
                <div className="mt-0.5 text-base font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                  {healthS.combinedCompliancePct ?? 100}%
                </div>
                <div className="text-[10px] text-slate-500">
                  {prodS.finishedLotsCount || 0} finished lots · {prodS.totalOutputsCount || 0} SKUs
                </div>
              </div>
            </div>
          </AuditSectionCard>

          {/* ── 2. GRN RECEIPTS & LAB GATE (/grn/list) ── */}
          {showTables ? (
            <AuditSectionCard
              id="grn-list"
              title="1. GRN Receipts & Raw Material Gate Inspection"
              subtitle="All Goods Receipt Notes, Exempt vs Tested routing & tax-split values (/grn/list)"
              badge={`${grnS.totalGrns || 0} GRNs`}
              icon={Truck}
              onBackToTop={() => scrollToSection('summary')}
              headerRight={
                <ModuleShortcutPill label="Open /grn/list" to="/grn/list" onClick={navigate} />
              }
            >
              <ReportDataTable
                rows={model?.grns || []}
                columns={grnColumns}
                searchPlaceholder="Search GRN #, PO #, supplier, raw material..."
                initialSortKey="receivedDate"
                initialSortDir="desc"
                csvFileName="lab-grn-receipts.csv"
                onRowClick={(r) => navigate(`/grn/view/${r.id}`)}
                filters={[
                  {
                    key: 'labMode',
                    label: 'Lab Mode',
                    options: [
                      { value: 'EXEMPT', label: 'Exempt Only' },
                      { value: 'TESTED', label: 'Lab Required / Tested' },
                    ],
                    match: (r, val) => (val === 'EXEMPT' ? r.isExempt : !r.isExempt),
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    options: [
                      { value: 'LAB_APPROVED', label: 'Approved' },
                      { value: 'PENDING_LAB', label: 'Pending Lab' },
                      { value: 'LAB_RESAMPLE', label: 'Re-Sample' },
                      { value: 'LAB_REJECTED', label: 'Rejected' },
                    ],
                    match: (r, val) => r.status === val,
                  },
                ]}
              />
            </AuditSectionCard>
          ) : null}

          {/* ── 3. RM LAB PENDING QUEUE & TEST RESULTS (/lab/pending & /lab/results) ── */}
          {showTables ? (
            <AuditSectionCard
              id="rm-lab"
              title="2. Raw Material Lab Pending & Inspection Results"
              subtitle="Unified RM Lab Queue (/lab/pending), Batch Decisions (/lab/results) & Material Readings"
              badge={`${rmLabS.completedTestsCount || 0} Tested · ${rmLabS.pendingQueueCount || 0} Pending`}
              icon={Microscope}
              onBackToTop={() => scrollToSection('summary')}
              headerRight={
                <div className="flex flex-wrap items-center gap-1.5">
                  <ModuleShortcutPill label="Open /lab/pending" to="/lab/pending" onClick={navigate} />
                  <ModuleShortcutPill label="Open /lab/results" to="/lab/results" onClick={navigate} />
                </div>
              }
            >
              <SubTabBar
                activeKey={rmLabTab}
                onChange={setRmLabTab}
                tabs={[
                  { key: 'results', label: 'Completed Lab Tests', count: model?.rmLabResults?.length || 0 },
                  { key: 'items', label: 'Material Test Lines', count: model?.rmLabResultItems?.length || 0 },
                  { key: 'pending', label: 'Pending RM Queue', count: model?.pendingRmTests?.length || 0 },
                  ...(model?.legacyRmTests?.length ? [{ key: 'legacy', label: 'Direct Lab RM Tests', count: model.legacyRmTests.length }] : []),
                ]}
              />

              {rmLabTab === 'pending' ? (
                <ReportDataTable
                  rows={model?.pendingRmTests || []}
                  columns={pendingRmColumns}
                  searchPlaceholder="Search pending GRN #, PO #, supplier, material..."
                  initialSortKey="ageHours"
                  initialSortDir="desc"
                  csvFileName="pending-rm-lab-tests.csv"
                  emptyMessage="Zero GRNs currently pending RM Lab Testing."
                  onRowClick={(r) => navigate(`/lab/test/${r.grnId}`)}
                />
              ) : rmLabTab === 'items' ? (
                <ReportDataTable
                  rows={model?.rmLabResultItems || []}
                  columns={rmResultItemsColumns}
                  searchPlaceholder="Search GRN #, raw material, category, supplier..."
                  initialSortKey="testedAt"
                  initialSortDir="desc"
                  csvFileName="rm-lab-result-items.csv"
                  emptyMessage="No material test result rows in selected period."
                />
              ) : rmLabTab === 'legacy' ? (
                <ReportDataTable
                  rows={model?.legacyRmTests || []}
                  columns={[
                    { key: 'rmId', header: 'RM ID', nowrap: true },
                    { key: 'createdAt', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.createdAt) },
                    { key: 'decision', header: 'Decision', nowrap: true, render: (r) => <StatusPill status={r.decision} /> },
                    { key: 'fat', header: 'Fat', align: 'right' },
                    { key: 'protein', header: 'Protein', align: 'right' },
                    { key: 'moisture', header: 'Moisture', align: 'right' },
                    { key: 'acidity', header: 'Acidity', align: 'right' },
                    { key: 'testedBy', header: 'Tester', nowrap: true },
                  ]}
                  csvFileName="legacy-rm-lab-tests.csv"
                />
              ) : (
                <ReportDataTable
                  rows={model?.rmLabResults || []}
                  columns={rmLabResultsColumns}
                  searchPlaceholder="Search GRN #, PO #, supplier, tester, material..."
                  initialSortKey="testedAt"
                  initialSortDir="desc"
                  csvFileName="rm-lab-test-runs.csv"
                  onRowClick={(r) => navigate(`/grn/view/${r.grnId}`)}
                  filters={[
                    {
                      key: 'decision',
                      label: 'Decision',
                      options: [
                        { value: 'APPROVED', label: 'Approved' },
                        { value: 'REJECTED', label: 'Rejected' },
                        { value: 'NEED_SAMPLE', label: 'Re-Sample' },
                      ],
                      match: (r, val) => r.overallDecision === val,
                    },
                  ]}
                />
              )}
            </AuditSectionCard>
          ) : null}

          {/* ── 4. RM LAB CATEGORIES MASTER (/lab/rm-lab-category) ── */}
          {showTables ? (
            <AuditSectionCard
              id="rm-categories"
              title="3. RM Lab Categories & Inspection Parameters"
              subtitle="Configured raw material quality classes, test methods & acceptance limits (/lab/rm-lab-category)"
              badge={`${catS.totalCategories || 0} Classes · ${catS.totalParametersDefined || 0} Params`}
              icon={Tag}
              onBackToTop={() => scrollToSection('summary')}
              headerRight={
                <ModuleShortcutPill label="Open /lab/rm-lab-category" to="/lab/rm-lab-category" onClick={navigate} />
              }
            >
              <ReportDataTable
                rows={model?.rmLabCategories || []}
                columns={categoryColumns}
                searchPlaceholder="Search code, category name, test parameters, RM examples..."
                initialSortKey="code"
                initialSortDir="asc"
                csvFileName="rm-lab-categories.csv"
                onRowClick={() => navigate('/lab/rm-lab-category')}
              />
            </AuditSectionCard>
          ) : null}

          {/* ── 5. LAB INVENTORY & CONSUMPTION LOGS (/lab-inventory/list & /lab-inventory/use) ── */}
          {showTables ? (
            <AuditSectionCard
              id="lab-inventory"
              title="4. Lab Reagents Inventory & Consumption Ledger"
              subtitle="Stock status (/lab-inventory/list) & per-test chemical consumption (/lab-inventory/use)"
              badge={`${invS.totalItems || 0} Items · ${invS.totalUsagesCount || 0} Usages`}
              icon={Beaker}
              onBackToTop={() => scrollToSection('summary')}
              headerRight={
                <div className="flex flex-wrap items-center gap-1.5">
                  <ModuleShortcutPill label="Open /lab-inventory/list" to="/lab-inventory/list" onClick={navigate} />
                  <ModuleShortcutPill label="Open /lab-inventory/use" to="/lab-inventory/use" onClick={navigate} />
                </div>
              }
            >
              <SubTabBar
                activeKey={labInvTab}
                onChange={setLabInvTab}
                tabs={[
                  { key: 'items', label: 'Lab Stock Items', count: model?.labInventoryItems?.length || 0 },
                  { key: 'usages', label: 'Chemical Consumption Logs', count: model?.labInventoryUsages?.length || 0 },
                ]}
              />

              {labInvTab === 'usages' ? (
                <ReportDataTable
                  rows={model?.labInventoryUsages || []}
                  columns={labUsageColumns}
                  searchPlaceholder="Search item, GRN #, tested materials, analyst..."
                  initialSortKey="dateUsed"
                  initialSortDir="desc"
                  csvFileName="lab-inventory-usages.csv"
                  emptyMessage="No lab reagent consumption entries recorded in this period."
                />
              ) : (
                <ReportDataTable
                  rows={model?.labInventoryItems || []}
                  columns={labInventoryItemColumns}
                  searchPlaceholder="Search reagent/consumable name, category, batch..."
                  initialSortKey="name"
                  initialSortDir="asc"
                  csvFileName="lab-inventory-items.csv"
                  emptyMessage="No lab inventory items registered yet. Use /lab-inventory/add to stock reagents."
                  filters={[
                    {
                      key: 'status',
                      label: 'Stock Status',
                      options: [
                        { value: 'SUFFICIENT', label: 'Sufficient' },
                        { value: 'LOW_STOCK', label: 'Low Stock' },
                        { value: 'CRITICAL', label: 'Critical' },
                        { value: 'EXPIRED', label: 'Expired' },
                      ],
                      match: (r, val) => r.status === val,
                    },
                  ]}
                />
              )}
            </AuditSectionCard>
          ) : null}

          {/* ── 6. PRODUCTION QC QUEUE & BATCH/DAY AUDIT (/production/qc-queue) ── */}
          {showTables ? (
            <AuditSectionCard
              id="production-qc"
              title="5. Production QC Clearance Queue & Batch Quality Audit"
              subtitle="Live pending queue (/production/qc-queue), formal QC checks & batch/day exemptions"
              badge={`${prodS.pendingQueueCount || 0} Queue · ${prodS.totalBatchesCount || 0} Batches`}
              icon={ClipboardCheck}
              onBackToTop={() => scrollToSection('summary')}
              headerRight={
                <ModuleShortcutPill label="Open /production/qc-queue" to="/production/qc-queue" onClick={navigate} />
              }
            >
              <SubTabBar
                activeKey={prodQcTab}
                onChange={setProdQcTab}
                tabs={[
                  { key: 'batches', label: 'Batch QC Dispositions', count: model?.productionBatchQcSummary?.length || 0 },
                  { key: 'days', label: 'Day-Run QC Audit', count: model?.productionDayQcRows?.length || 0 },
                  { key: 'queue', label: 'Pending QC Queue', count: model?.productionQcQueue?.length || 0 },
                  { key: 'evaluations', label: 'Formal QC Test Logs', count: model?.productionQcEvaluations?.length || 0 },
                ]}
              />

              {prodQcTab === 'queue' ? (
                <ReportDataTable
                  rows={model?.productionQcQueue || []}
                  columns={[
                    { key: 'referenceNo', header: 'Batch #', nowrap: true },
                    { key: 'batchStatus', header: 'Floor Status', nowrap: true },
                    { key: 'qcStatus', header: 'QC Queue State', nowrap: true, render: (r) => <StatusPill status={r.qcStatus} /> },
                    { key: 'pendingDayLabels', header: 'Pending Days' },
                    { key: 'skuSummary', header: 'SKUs' },
                    { key: 'goodQty', header: 'Good Qty', align: 'right', nowrap: true, render: (r) => fmtQty(r.goodQty) },
                    { key: 'quarantineQty', header: 'Quarantine Qty', align: 'right', nowrap: true, render: (r) => fmtQty(r.quarantineQty) },
                    { key: 'withTax', header: 'Batch Value', align: 'right', nowrap: true, render: (r) => fmtInr(r.withTax) },
                  ]}
                  searchPlaceholder="Search pending production batch # or SKU..."
                  csvFileName="production-qc-queue.csv"
                  emptyMessage="Production QC Queue is clear — zero batches awaiting clearance."
                  onRowClick={() => navigate('/production/qc-queue')}
                />
              ) : prodQcTab === 'days' ? (
                <ReportDataTable
                  rows={model?.productionDayQcRows || []}
                  columns={dayQcColumns}
                  searchPlaceholder="Search batch #, day batch code, day label..."
                  initialSortKey="productionDate"
                  initialSortDir="desc"
                  csvFileName="production-day-qc-audit.csv"
                />
              ) : prodQcTab === 'evaluations' ? (
                <ReportDataTable
                  rows={model?.productionQcEvaluations || []}
                  columns={prodEvalColumns}
                  searchPlaceholder="Search batch #, product, QC tester, notes..."
                  initialSortKey="createdAt"
                  initialSortDir="desc"
                  csvFileName="production-qc-evaluations.csv"
                  emptyMessage="No formal production QC tests recorded yet in selected period."
                />
              ) : (
                <ReportDataTable
                  rows={model?.productionBatchQcSummary || []}
                  columns={batchQcColumns}
                  searchPlaceholder="Search batch #, type, SKU names..."
                  initialSortKey="mfd"
                  initialSortDir="desc"
                  csvFileName="production-batch-qc-summary.csv"
                />
              )}
            </AuditSectionCard>
          ) : null}

          {/* ── 7. 9 INTERACTIVE ANALYTICS CHARTS ── */}
          {showCharts ? (
            <AuditSectionCard
              id="charts"
              title="6. Cross-Module Laboratory & Quality Analytics (9 Charts)"
              subtitle="GRN Lab Routing, Tax-Split Receipt Value Trends, RM Lab Outcomes, Categories, Lab Stock & Production QC"
              badge="Bar · Area · Pie · Data"
              icon={BarChart2}
              onBackToTop={() => scrollToSection('summary')}
              headerRight={
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
                  {[
                    { key: 'bar', label: 'All Bar' },
                    { key: 'area', label: 'All Area' },
                    { key: 'pie', label: 'All Pie' },
                  ].map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => handleGlobalChartSwitch(b.key)}
                      className="rounded-md px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-indigo-600 hover:text-white dark:text-slate-300"
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              }
            >
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <ChartWithTableCard
                  title="1. GRN Receipts by Lab Gate Disposition (₹ Tax Split)"
                  subtitle="Exempt auto-uploads vs lab-tested approvals & pending/rejects"
                  data={model?.charts?.grnLabPipeline || []}
                  layout="horizontal"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={formatCompactInrAxis}
                  pieKey="withTax"
                  series={[
                    { key: 'withoutTax', label: 'Without Tax', color: REPORT_CHART_COLORS.blue },
                    { key: 'gstTax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                    { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
                  ]}
                  tableColumns={[
                    { key: 'name', header: 'Lab Gate Path' },
                    { key: 'count', header: 'GRNs', align: 'right' },
                    { key: 'withoutTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.withoutTax) },
                    { key: 'gstTax', header: 'GST', align: 'right', render: (r) => fmtInr(r.gstTax) },
                    { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                  ]}
                />

                <ChartWithTableCard
                  title="2. Monthly GRN Value Trend (Without Tax vs GST vs With Tax)"
                  subtitle="Chronological goods receipt volume and GST input exposure"
                  data={model?.charts?.grnTaxMonthlyTrend || []}
                  layout="horizontal"
                  defaultType="area"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={formatCompactInrAxis}
                  pieKey="withTax"
                  series={[
                    { key: 'withoutTax', label: 'Without Tax', color: REPORT_CHART_COLORS.indigo },
                    { key: 'gstTax', label: 'GST Tax', color: REPORT_CHART_COLORS.orange },
                    { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
                  ]}
                  tableColumns={[
                    { key: 'name', header: 'Month' },
                    { key: 'count', header: 'GRNs', align: 'right' },
                    { key: 'withoutTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.withoutTax) },
                    { key: 'gstTax', header: 'GST', align: 'right', render: (r) => fmtInr(r.gstTax) },
                    { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                  ]}
                />

                <ChartWithTableCard
                  title="3. Top Suppliers by GRN Received Value (₹)"
                  subtitle="Top 12 suppliers weighted by GRN total incl. tax & test exemption count"
                  data={model?.charts?.grnBySupplier || []}
                  layout="vertical"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={formatCompactInrAxis}
                  pieKey="withTax"
                  series={[
                    { key: 'withoutTax', label: 'Without Tax', color: REPORT_CHART_COLORS.sky },
                    { key: 'gstTax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                  ]}
                  tableColumns={[
                    { key: 'fullName', header: 'Supplier' },
                    { key: 'grns', header: 'GRNs', align: 'right' },
                    { key: 'exempt', header: 'Exempt', align: 'right' },
                    { key: 'tested', header: 'Tested', align: 'right' },
                    { key: 'withTax', header: 'With Tax', align: 'right', render: (r) => fmtInr(r.withTax) },
                  ]}
                />

                <ChartWithTableCard
                  title="4. RM Lab Decision & Result Outcomes"
                  subtitle="Tested materials vs exempt pass lines & pending inspection queue"
                  data={model?.charts?.rmLabDecisions || []}
                  layout="horizontal"
                  defaultType="pie"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={(v) => `${fmtQty(v)}`}
                  pieKey="count"
                  series={[{ key: 'count', label: 'Items / GRNs', color: REPORT_CHART_COLORS.violet }]}
                  tableColumns={[
                    { key: 'name', header: 'RM Lab Outcome' },
                    { key: 'count', header: 'Count', align: 'right' },
                  ]}
                />

                <ChartWithTableCard
                  title="5. RM Lab Categories Coverage (Tests & Rules per Class)"
                  subtitle="Configured parameter depth & linked GRN lab tests across all classes"
                  data={model?.charts?.labCategoryCoverage || []}
                  layout="vertical"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={(v) => `${fmtQty(v)}`}
                  pieKey="parametersCount"
                  series={[
                    { key: 'parametersCount', label: 'Parameters', color: REPORT_CHART_COLORS.indigo },
                    { key: 'requiredRulesCount', label: 'Spec Rules', color: REPORT_CHART_COLORS.teal },
                    { key: 'testsApplied', label: 'Applied GRNs', color: REPORT_CHART_COLORS.amber },
                  ]}
                  tableColumns={[
                    { key: 'name', header: 'Lab Category' },
                    { key: 'parametersCount', header: 'Parameters', align: 'right' },
                    { key: 'requiredRulesCount', header: 'Spec Rules', align: 'right' },
                    { key: 'testsApplied', header: 'Applied', align: 'right' },
                  ]}
                />

                <ChartWithTableCard
                  title="6. Lab Inventory Stock by Category"
                  subtitle="Current reagent/consumable counts & low/expired alerts by class"
                  data={model?.charts?.labInventoryByCategory || []}
                  layout="horizontal"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={(v) => `${fmtQty(v)}`}
                  pieKey="totalStock"
                  series={[
                    { key: 'itemsCount', label: 'Items', color: REPORT_CHART_COLORS.cyan },
                    { key: 'alertsCount', label: 'Alerts', color: REPORT_CHART_COLORS.rose },
                  ]}
                  tableColumns={[
                    { key: 'name', header: 'Item Category' },
                    { key: 'itemsCount', header: 'Items', align: 'right' },
                    { key: 'totalStock', header: 'Total Stock', align: 'right', render: (r) => fmtQty(r.totalStock) },
                    { key: 'alertsCount', header: 'Alerts', align: 'right' },
                  ]}
                />

                <ChartWithTableCard
                  title="7. Top Lab Reagents Consumed in Testing"
                  subtitle="Reagent & consumable usage volume across RM lab evaluations"
                  data={model?.charts?.labInventoryUsageTrend || []}
                  layout="vertical"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={(v) => `${fmtQty(v)}`}
                  pieKey="quantityUsed"
                  series={[{ key: 'quantityUsed', label: 'Qty Used', color: REPORT_CHART_COLORS.rose }]}
                  tableColumns={[
                    { key: 'name', header: 'Item' },
                    { key: 'events', header: 'Usage Logs', align: 'right' },
                    { key: 'quantityUsed', header: 'Qty Consumed', align: 'right', render: (r) => fmtQty(r.quantityUsed) },
                  ]}
                />

                <ChartWithTableCard
                  title="8. Production QC Status Across Batches & Day Runs"
                  subtitle="Cleared Exempt / Approved vs Pending / Rejected across active runs"
                  data={model?.charts?.productionQcStatus || []}
                  layout="horizontal"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={(v) => `${fmtQty(v)}`}
                  pieKey="days"
                  series={[
                    { key: 'batches', label: 'Batches', color: REPORT_CHART_COLORS.indigo },
                    { key: 'days', label: 'Day Runs', color: REPORT_CHART_COLORS.emerald },
                  ]}
                  tableColumns={[
                    { key: 'name', header: 'QC Disposition' },
                    { key: 'batches', header: 'Batches', align: 'right' },
                    { key: 'days', header: 'Day Runs', align: 'right' },
                  ]}
                />

                <ChartWithTableCard
                  title="9. Production Batch Yield vs Rejections & Batch Cost"
                  subtitle="Good output pieces against rejected pieces & total batch value"
                  data={model?.charts?.productionYieldVsRejection || []}
                  layout="horizontal"
                  defaultType="bar"
                  globalSwitch={globalChartSwitch}
                  isDark={isDark}
                  valueFormatter={(v) => `${fmtQty(v)}`}
                  pieKey="goodQty"
                  className="lg:col-span-2"
                  series={[
                    { key: 'goodQty', label: 'Good Yield', color: REPORT_CHART_COLORS.emerald },
                    { key: 'rejectedQty', label: 'Rejected', color: REPORT_CHART_COLORS.rose },
                  ]}
                  tableColumns={[
                    { key: 'name', header: 'Batch #' },
                    { key: 'goodQty', header: 'Good Qty', align: 'right', render: (r) => fmtQty(r.goodQty) },
                    { key: 'rejectedQty', header: 'Rejected Qty', align: 'right', render: (r) => fmtQty(r.rejectedQty) },
                    { key: 'withoutTax', header: 'Without Tax', align: 'right', render: (r) => fmtInr(r.withoutTax) },
                    { key: 'withTax', header: 'Batch Total', align: 'right', render: (r) => fmtInr(r.withTax) },
                  ]}
                />
              </div>
            </AuditSectionCard>
          ) : null}
        </div>
      )}
    </div>
  );
}
