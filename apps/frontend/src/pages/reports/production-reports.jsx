import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Calendar,
  Check,
  Factory,
  FileSpreadsheet,
  IndianRupee,
  Package,
  Wheat,
} from 'lucide-react';
import { api } from '@/lib/axios';
import useCompanyStore from '@/app/store/companyStore';
import DateRangeFilter from '@/components/reports/DateRangeFilter';
import {
  AuditSectionCard,
  ReportChartTableToggleBar,
  ReportDataTable,
  TaxBreakdownKpiCard,
} from '@/components/reports/RawMaterialsReportParts';
import { MultiTypeChartCard } from '@/components/reports/OverallReportCharts';
import ProductionBatchInspectorModal from '@/components/reports/ProductionBatchInspectorModal';
import {
  buildCsvString,
  DAY_BADGE_THEMES,
  fmtDateISO,
  fmtInr,
  fmtQty,
  formatCompactInrAxis,
  formatMlAndLtr,
  normalizeProductionBatchesPayload,
  REPORT_CHART_COLORS,
  sliceBatchDrilldownData,
} from '@/utils/productionBatchReportUtils';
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
    id: 'batches',
    label: 'Batches & Evap',
    dotCls: 'bg-orange-500',
    activeCls: 'bg-gradient-to-r from-orange-600 to-amber-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
  },
  {
    id: 'days-section',
    label: 'Day Runs',
    dotCls: 'bg-indigo-500',
    activeCls: 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
  {
    id: 'outputs-section',
    label: 'SKU Outputs',
    dotCls: 'bg-emerald-500',
    activeCls: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  {
    id: 'rm-section',
    label: 'RM & Formula %',
    dotCls: 'bg-amber-500',
    activeCls: 'bg-gradient-to-r from-amber-600 to-orange-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  {
    id: 'behavior-section',
    label: 'Batch Behavior',
    dotCls: 'bg-purple-500',
    activeCls: 'bg-gradient-to-r from-purple-600 to-fuchsia-500 text-white border-transparent shadow-sm',
    visitedCls: 'border-purple-300 bg-purple-50 text-purple-700 dark:border-purple-800 dark:bg-purple-950/60 dark:text-purple-300',
  },
  {
    id: 'analytics',
    label: 'Analytics (10)',
    dotCls: 'bg-cyan-500',
    activeCls: 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white border-transparent shadow-sm',
    visitedCls: 'border-cyan-300 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
];

const BADGE_MAP = {
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  IN_PROGRESS: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  'IN PROGRESS': 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  PLANNED: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
  DRAFT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  QC_PASSED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  QC_FAILED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  EXEMPT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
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

function StatusBadge({ value }) {
  const text = String(value || '—');
  const key = text.toUpperCase();
  const cls = BADGE_MAP[key] || BADGE_MAP[text] || 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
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

function StatMiniTile({ label, value, sub, tone = 'slate', onClick }) {
  const clsMap = {
    blue: 'border-blue-200/80 bg-blue-50/50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200',
    amber: 'border-amber-200/80 bg-amber-50/50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200',
    orange: 'border-orange-200/80 bg-orange-50/50 text-orange-800 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-200',
    emerald: 'border-emerald-200/80 bg-emerald-50/50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200',
    rose: 'border-rose-200/80 bg-rose-50/50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200',
    indigo: 'border-indigo-200/80 bg-indigo-50/50 text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200',
    purple: 'border-purple-200/80 bg-purple-50/50 text-purple-800 dark:border-purple-900/60 dark:bg-purple-950/30 dark:text-purple-200',
    cyan: 'border-cyan-200/80 bg-cyan-50/50 text-cyan-800 dark:border-cyan-900/60 dark:bg-cyan-950/30 dark:text-cyan-200',
    slate: 'border-slate-200 bg-slate-50/70 text-slate-800 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200',
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex min-w-0 flex-col justify-between rounded-xl border p-2.5 text-left transition-all hover:shadow-sm ${clsMap[tone] || clsMap.slate}`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="truncate text-[10px] font-bold uppercase tracking-wider opacity-80">{label}</span>
        {onClick ? <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100" aria-hidden="true" /> : null}
      </div>
      <div className="mt-1 truncate text-sm font-extrabold tabular-nums tracking-tight sm:text-base lg:text-lg" title={String(value)}>
        {value}
      </div>
      {sub ? <div className="mt-0.5 truncate text-[10px] opacity-80" title={sub}>{sub}</div> : null}
    </button>
  );
}

export default function ProductionReportsPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';
  const topRef = useRef(null);
  const isDark = useGlobalDarkMode();

  const [dateFilter, setDateFilter] = useState({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' });
  const [statusFilter, setStatusFilter] = useState('All');
  const [baseFilter, setBaseFilter] = useState('All');
  const [qcFilter, setQcFilter] = useState('All');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [rawPayload, setRawPayload] = useState(null);
  const [activeNav, setActiveNav] = useState('summary');
  const [visitedSections, setVisitedSections] = useState(() => new Set(['summary']));
  const [rmTab, setRmTab] = useState('unique');
  const [behaviorTab, setBehaviorTab] = useState('bases');
  const [globalChartSwitch, setGlobalChartSwitch] = useState(null);
  const [inspectedBatchId, setInspectedBatchId] = useState(null);
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const pendingScrollRef = useRef(null);

  useEffect(() => {
    let active = true;

    const params = {
      datePreset: dateFilter.datePreset || dateFilter.preset || 'all',
      startDate: dateFilter.startDate || undefined,
      endDate: dateFilter.endDate || undefined,
      status: statusFilter !== 'All' ? statusFilter : undefined,
      baseName: baseFilter !== 'All' ? baseFilter : undefined,
      qcStatus: qcFilter !== 'All' ? qcFilter : undefined,
      _t: Date.now(),
    };

    api.get('/reports/production-reports', { params })
      .then((res) => {
        if (!active) return;
        setLoadError('');
        setRawPayload(res.data || {});
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err?.response?.data?.error || err?.message || 'Failed to load production batches audit report');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [dateFilter, statusFilter, baseFilter, qcFilter]);

  const model = useMemo(() => normalizeProductionBatchesPayload(rawPayload || {}), [rawPayload]);
  const s = model.summary;
  const opts = model.filterOptions;

  const inspectedDrilldown = useMemo(
    () => sliceBatchDrilldownData(model, inspectedBatchId),
    [model, inspectedBatchId]
  );

  const scrollToSection = useCallback((id) => {
    setActiveNav(id);
    setVisitedSections((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    if (
      (id === 'batches' || id === 'days-section' || id === 'outputs-section' || id === 'rm-section' || id === 'behavior-section') &&
      !showTables
    ) {
      pendingScrollRef.current = id;
      setShowTables(true);
      return;
    }
    if (id === 'analytics' && !showCharts) {
      pendingScrollRef.current = id;
      setShowCharts(true);
      return;
    }
    if (id === 'top') {
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [showCharts, showTables]);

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

  const handleGlobalChartMode = (type) => {
    setShowCharts(true);
    setGlobalChartSwitch((prev) => ({
      type,
      seq: (prev?.seq || 0) + 1,
    }));
  };

  const formatInrAxis = useCallback((v, compact) => formatCompactInrAxis(v, compact), []);
  const formatQtyAxis = useCallback((v) => fmtQty(v, 1), []);

  const openStandardCleanSheet = useCallback((row) => {
    const batchId = row?.batchId || row?.id;
    if (batchId) navigate(`/production/standard?reportBatchId=${encodeURIComponent(batchId)}`);
    else navigate('/production/standard');
  }, [navigate]);

  const openFloorCockpit = useCallback((row) => {
    const batchId = row?.batchId || row?.id;
    const dayNo = row?.dayNo;
    if (batchId) {
      navigate(`/production/standard?cockpitBatchId=${encodeURIComponent(batchId)}${dayNo ? `&dayNo=${dayNo}` : ''}`);
    } else {
      navigate('/production/standard');
    }
  }, [navigate]);

  const handleExportMasterCsv = () => {
    const cols = [
      { key: 'referenceNo', header: 'Prod Ref' },
      { key: 'baseName', header: 'Base Recipe' },
      { key: 'status', header: 'Status' },
      { key: 'qcStatus', header: 'QC Status' },
      { key: 'startDate', header: 'Start Date', render: (r) => fmtDateISO(r.startDate) },
      { key: 'completeDate', header: 'Completed Date', render: (r) => fmtDateISO(r.completeDate) },
      { key: 'daysCount', header: 'Days' },
      { key: 'preEvapMl', header: 'Pre-Evap (ml)' },
      { key: 'evapRatePct', header: 'Evap %' },
      { key: 'evapLossMl', header: 'Evap Loss (ml)' },
      { key: 'postEvapMixMl', header: 'Post-Evap (ml)' },
      { key: 'wasteMixMl', header: 'Floor Waste (ml)' },
      { key: 'baseMixCost', header: 'Base Mix Cost' },
      { key: 'flavoursCost', header: 'Flavours Cost' },
      { key: 'packagingCost', header: 'Packaging Cost' },
      { key: 'matExclTax', header: 'RM Excl Tax' },
      { key: 'matTaxAmt', header: 'RM Tax' },
      { key: 'matWithTax', header: 'RM With Tax' },
      { key: 'labourCost', header: 'Labour Cost' },
      { key: 'ebCost', header: 'EB Cost' },
      { key: 'overheadCost', header: 'Overheads' },
      { key: 'grandTotal', header: 'Total Batch Cost' },
      { key: 'plannedQty', header: 'Planned Qty' },
      { key: 'goodQty', header: 'Good Qty' },
      { key: 'floorRunYieldPct', header: 'Floor Yield %' },
      { key: 'unitCost', header: 'Avg Unit Cost' },
      { key: 'saleInclGst', header: 'Est Sale Incl GST' },
      { key: 'estMarginPct', header: 'Margin %' },
    ];
    const csv = buildCsvString(model.batches, cols);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `production-reports-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportWorkbook = () => {
    const wb = XLSX.utils.book_new();
    const appendSheet = (name, rows) => {
      const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: 'No data' }]);
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    };
    appendSheet('Batches_Behavior', model.batches.map((b) => ({
      ProdRef: b.referenceNo,
      BaseRecipe: b.baseName,
      Status: b.status,
      QC: b.qcStatus,
      Days: b.daysCount,
      StartDate: fmtDateISO(b.startDate),
      CompletedDate: fmtDateISO(b.completeDate),
      CycleDuration: b.stageDurationText,
      PreEvapLtr: Number((b.preEvapMl / 1000).toFixed(2)),
      EvapPct: b.evapRatePct,
      EvapLossLtr: Number((b.evapLossMl / 1000).toFixed(2)),
      PostEvapLtr: Number((b.postEvapMixMl / 1000).toFixed(2)),
      BaseMixCost: b.baseMixCost,
      FlavoursCost: b.flavoursCost,
      PackagingCost: b.packagingCost,
      MatExclTax: b.matExclTax,
      MatTax: b.matTaxAmt,
      MatWithTax: b.matWithTax,
      LabourCost: b.labourCost,
      EbCost: b.ebCost,
      GrandTotalCost: b.grandTotal,
      GoodOutputQty: b.goodQty,
      UnitCost: b.unitCost,
      EstSaleInclGst: b.saleInclGst,
      EstMarginPct: b.estMarginPct,
    })));
    appendSheet('Day_Runs', model.days.map((d) => ({
      ProdRef: d.referenceNo,
      DayNo: d.dayNo,
      Date: fmtDateISO(d.productionDate),
      DayBatchCode: d.dayBatchCode,
      Status: d.status,
      OpeningMixL: Number((d.openingMixMl / 1000).toFixed(2)),
      AllocatedMixL: Number((d.allocatedMixMl / 1000).toFixed(2)),
      WasteMl: d.wasteMl,
      RemainingMixL: Number((d.remainingMixMl / 1000).toFixed(2)),
      Outputs: d.outputsCount,
      ActualYield: d.actualYield,
      BaseRmCost: d.baseRmCost,
      AddedRmCost: d.addedRmCost,
      LabourCost: d.labourCost,
      EbCost: d.ebCost,
      DayGrandTotal: d.dayGrandTotal,
      Staff: d.staffNames,
      StaffHours: d.staffHours,
    })));
    appendSheet('SKU_Outputs', model.outputs.map((o) => ({
      ProdRef: o.referenceNo,
      DayNo: o.dayNo,
      Date: fmtDateISO(o.productionDate),
      Code: o.code,
      Product: o.name,
      Category: o.category,
      FormatMould: o.formatMode,
      LotNo: o.productBatchNo,
      MixMl: o.allocatedMixMl,
      PlannedQty: o.plannedQty,
      GoodQty: o.actualYield,
      YieldPct: o.efficiencyPct,
      TotalCost: o.totalCost,
      UnitCost: o.unitCost,
      SaleInclGst: o.saleInclGst,
    })));
    appendSheet('Base_Formulation_Pct', model.baseFormulations.map((f) => ({
      ProdRef: f.referenceNo,
      BaseRecipe: f.baseName,
      RMCode: f.rmCode,
      Material: f.rmName,
      Lot: f.lotBatchNo,
      Qty: f.takenQty,
      UOM: f.uom,
      Milk100Pct: f.formulationLabel,
      ExclTax: f.exclTax,
      Tax: f.tax,
      WithTax: f.withTax,
      BookedCost: f.totalCost,
      LiquidMl: f.liquidMl,
    })));
    appendSheet('Unique_RM_Summary', model.uniqueRmSummary.map((r) => ({
      Code: r.code,
      Material: r.name,
      Role: r.role,
      UOM: r.uom,
      ConsumedQty: r.consumedQty,
      BatchesUsedIn: r.batchesCount,
      ExclTax: r.exclTax,
      Tax: r.tax,
      WithTax: r.withTax,
      AvgRate: r.avgRate,
    })));
    appendSheet('Mould_Behavior', model.mouldUtilization);
    appendSheet('Staff_Hours', model.staffPerformance);
    appendSheet('Stock_Lots', model.stockLots);
    XLSX.writeFile(wb, `Production_Batches_Complete_Audit_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // ==================== COLUMN DEFINITIONS ====================
  const batchCols = useMemo(() => [
    {
      key: 'referenceNo',
      header: 'Batch Ref',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300">{r.referenceNo}</div>
          <div className="text-[10px] text-slate-500">{fmtDateISO(r.startDate)} · {r.daysCount}D</div>
        </div>
      ),
    },
    {
      key: 'baseName',
      header: 'Base & Scope',
      render: (r) => (
        <div className="min-w-[155px]">
          <div className="font-bold text-slate-900 dark:text-white">{r.baseName}</div>
          <div className="text-[10px] text-slate-500 truncate max-w-[210px]" title={r.productName}>
            {r.outputsCount} runs · {r.uniqueSkusCount} SKUs
          </div>
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge value={r.status} /> },
    {
      key: 'preEvapMl',
      header: 'Mix & Evap Behavior',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-bold text-slate-900 dark:text-white">{fmtQty(r.preEvapMl / 1000, 1)}L → {fmtQty(r.postEvapMixMl / 1000, 1)}L</div>
          <div className="text-[10px] text-amber-700 dark:text-amber-300">Evap {r.evapRatePct}% · Waste {fmtQty(r.wasteMixMl, 0)}ml</div>
        </div>
      ),
    },
    { key: 'baseMixCost', header: 'Base Mix', align: 'right', nowrap: true, render: (r) => fmtInr(r.baseMixCost) },
    {
      key: 'addedRmCost',
      header: 'Added RM + Pack',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-semibold">{fmtInr(r.addedRmCost)}</div>
          <div className="text-[9.5px] text-slate-500">Flv {fmtInr(r.flavoursCost)} · Pk {fmtInr(r.packagingCost)}</div>
        </div>
      ),
    },
    { key: 'matTaxAmt', header: 'RM Tax (GST)', align: 'right', nowrap: true, render: (r) => <span className="text-amber-700 dark:text-amber-300 font-semibold">{fmtInr(r.matTaxAmt)}</span> },
    {
      key: 'labourCost',
      header: 'Labour / EB',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div>{fmtInr(r.labourCost)}</div>
          <div className="text-[9.5px] text-slate-500">{r.ebCost > 0 ? `EB ${fmtInr(r.ebCost)}` : `${r.staffHours}h · ${r.staffCount} staff`}</div>
        </div>
      ),
    },
    {
      key: 'grandTotal',
      header: 'Total Cost',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-extrabold text-slate-900 dark:text-white">{fmtInr(r.grandTotal)}</div>
          <div className="text-[9.5px] text-slate-500">₹{fmtQty(r.unitCost, 2)} / u</div>
        </div>
      ),
    },
    {
      key: 'goodQty',
      header: 'Good Out / Lot Rem',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.goodQty, 2)}</div>
          <div className="text-[9.5px] text-slate-500">Rem {fmtQty(r.lotRemainingQty, 1)} / {fmtQty(r.lotInitialQty, 1)}</div>
        </div>
      ),
    },
    {
      key: 'saleInclGst',
      header: 'Sale Val (Margin)',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-bold text-indigo-700 dark:text-indigo-300">{fmtInr(r.saleInclGst)}</div>
          <div className="text-[9.5px] text-emerald-600 dark:text-emerald-400 font-semibold">{r.estMarginPct}% margin</div>
        </div>
      ),
    },
    {
      key: 'cleanAction',
      header: 'Action',
      align: 'center',
      sortable: false,
      nowrap: true,
      render: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openStandardCleanSheet(r);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
        >
          <span>Clean Sheet</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      ),
    },
  ], [openStandardCleanSheet]);

  const dayCols = useMemo(() => [
    {
      key: 'referenceNo',
      header: 'Prod Ref',
      nowrap: true,
      render: (r) => <span className="font-mono font-bold text-slate-900 dark:text-white">{r.referenceNo}</span>,
    },
    {
      key: 'dayNo',
      header: 'Day',
      nowrap: true,
      render: (r) => (
        <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold ${DAY_BADGE_THEMES[r.dayColorIdx || 0]}`}>
          {r.dayLabel} · {r.dayBatchCode}
        </span>
      ),
    },
    { key: 'productionDate', header: 'Date', nowrap: true, render: (r) => fmtDateISO(r.productionDate) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge value={r.pushedToSales ? 'COMPLETED' : r.status} /> },
    {
      key: 'allocatedMixMl',
      header: 'Pool Alloc / Waste',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-semibold">{fmtQty(r.allocatedMixMl / 1000, 2)} L <span className="text-[10px] text-slate-400">({r.poolUtilPct}%)</span></div>
          <div className="text-[9.5px] text-slate-500">Rem {fmtQty(r.remainingMixMl / 1000, 1)}L · Wst {fmtQty(r.wasteMl, 0)}ml</div>
        </div>
      ),
    },
    {
      key: 'actualYield',
      header: 'Yield (SKUs)',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-bold text-emerald-700 dark:text-emerald-300">{fmtQty(r.actualYield, 2)}</div>
          <div className="text-[9.5px] text-slate-500">{r.outputsCount} runs · {r.efficiencyPct}%</div>
        </div>
      ),
    },
    { key: 'baseRmCost', header: 'Base RM', align: 'right', nowrap: true, render: (r) => fmtInr(r.baseRmCost) },
    { key: 'addedRmCost', header: 'Added RM', align: 'right', nowrap: true, render: (r) => fmtInr(r.addedRmCost) },
    { key: 'labourCost', header: 'Labour', align: 'right', nowrap: true, render: (r) => fmtInr(r.labourCost) },
    { key: 'ebCost', header: 'EB Cost', align: 'right', nowrap: true, render: (r) => fmtInr(r.ebCost) },
    {
      key: 'dayGrandTotal',
      header: 'Day Total',
      align: 'right',
      nowrap: true,
      render: (r) => <span className="font-extrabold text-indigo-700 dark:text-indigo-300">{fmtInr(r.dayGrandTotal)}</span>,
    },
    {
      key: 'staffNames',
      header: 'Operators & Cycle',
      render: (r) => (
        <div className="max-w-[185px]">
          <div className="truncate text-[10.5px] font-medium" title={r.staffNames}>{r.staffNames}</div>
          <div className="text-[9.5px] text-slate-500">{r.staffHours}h work · {r.stageDurationText} stages</div>
        </div>
      ),
    },
  ], []);

  const outputCols = useMemo(() => [
    {
      key: 'referenceNo',
      header: 'Batch / Day',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-mono font-bold text-slate-900 dark:text-white">{r.referenceNo}</div>
          <div className="text-[10px] text-slate-500">{r.dayLabel} · {fmtDateISO(r.productionDate)}</div>
        </div>
      ),
    },
    {
      key: 'code',
      header: 'Code',
      nowrap: true,
      render: (r) => <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Finished Product & Lot',
      render: (r) => (
        <div className="min-w-[155px]">
          <div className="font-bold text-slate-900 dark:text-white">{r.name}</div>
          <div className="text-[10px] text-slate-500">{r.category} · <span className="font-mono">{r.productBatchNo}</span></div>
        </div>
      ),
    },
    {
      key: 'mouldCode',
      header: 'Mould / Pour',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-semibold text-[11px]">{r.mouldCode}</div>
          <div className="text-[9.5px] text-slate-500">{r.trays > 0 ? `${r.trays}T × ${r.cavities}C` : 'Bulk Tub/Ltr'}</div>
        </div>
      ),
    },
    { key: 'allocatedMixMl', header: 'Mix ml', align: 'right', nowrap: true, render: (r) => `${fmtQty(r.allocatedMixMl, 0)} ml` },
    {
      key: 'actualYield',
      header: 'Good Qty',
      align: 'right',
      nowrap: true,
      render: (r) => <span className="font-bold text-slate-900 dark:text-white">{fmtQty(r.actualYield, 2)} {r.uom}</span>,
    },
    { key: 'baseRmCost', header: 'Base RM', align: 'right', nowrap: true, render: (r) => fmtInr(r.baseRmCost) },
    { key: 'addedRmCost', header: 'Add RM', align: 'right', nowrap: true, render: (r) => fmtInr(r.addedRmCost) },
    { key: 'totalCost', header: 'Total Cost', align: 'right', nowrap: true, render: (r) => <span className="font-bold text-indigo-700 dark:text-indigo-300">{fmtInr(r.totalCost)}</span> },
    { key: 'unitCost', header: 'Cost/Unit', align: 'right', nowrap: true, render: (r) => fmtInr(r.unitCost) },
    {
      key: 'saleInclGst',
      header: 'Sale Incl GST',
      align: 'right',
      nowrap: true,
      render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{fmtInr(r.saleInclGst)}</span>,
    },
  ], []);

  const uniqueRmCols = useMemo(() => [
    {
      key: 'code',
      header: 'Code',
      nowrap: true,
      render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.code}</span>,
    },
    {
      key: 'name',
      header: 'Raw Material & Category',
      render: (r) => (
        <div className="min-w-[160px]">
          <div className="font-bold text-slate-900 dark:text-white">{r.name}</div>
          <div className="text-[10px] text-slate-500">{r.category} · {r.role}</div>
        </div>
      ),
    },
    {
      key: 'consumedQty',
      header: 'Consumed (Base UOM)',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <div>
          <div className="font-extrabold text-slate-900 dark:text-white">{fmtQty(r.consumedQty, 3)} {r.uom}</div>
          {r.liquidMl > 0 ? <div className="text-[9.5px] text-blue-600 dark:text-blue-400">{formatMlAndLtr(r.liquidMl)}</div> : null}
        </div>
      ),
    },
    { key: 'batchesCount', header: 'Batches / Uses', align: 'right', nowrap: true, render: (r) => `${r.batchesCount}B / ${r.usagesCount}×` },
    { key: 'lotsList', header: 'Lots Used', render: (r) => <span className="font-mono text-[10px] text-slate-500">{r.lotsList || '—'}</span> },
    { key: 'avgRate', header: 'Avg Rate', align: 'right', nowrap: true, render: (r) => fmtInr(r.avgRate) },
    { key: 'exclTax', header: 'Excl Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.exclTax) },
    { key: 'tax', header: 'GST Tax', align: 'right', nowrap: true, render: (r) => <span className="text-amber-700 dark:text-amber-300">{fmtInr(r.tax)}</span> },
    { key: 'withTax', header: 'With Tax', align: 'right', nowrap: true, render: (r) => <span className="font-extrabold text-emerald-700 dark:text-emerald-300">{fmtInr(r.withTax)}</span> },
  ], []);

  const baseFormulaCols = useMemo(() => [
    { key: 'referenceNo', header: 'Batch Ref', nowrap: true, render: (r) => <span className="font-mono font-bold">{r.referenceNo}</span> },
    { key: 'baseName', header: 'Base Recipe', nowrap: true },
    { key: 'rmCode', header: 'RM Code', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.rmCode}</span> },
    { key: 'rmName', header: 'Ingredient' },
    { key: 'lotBatchNo', header: 'Lot No', nowrap: true, render: (r) => <span className="font-mono text-[10.5px]">{r.lotBatchNo}</span> },
    { key: 'takenQty', header: 'Consumed', align: 'right', nowrap: true, render: (r) => <strong>{fmtQty(r.takenQty, 2)} {r.uom}</strong> },
    {
      key: 'formulationPct',
      header: 'Formulation % (Milk=100%)',
      align: 'right',
      nowrap: true,
      render: (r) => (
        <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10.5px] font-extrabold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
          {r.formulationLabel}
        </span>
      ),
    },
    { key: 'exclTax', header: 'Excl Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.exclTax) },
    { key: 'tax', header: 'Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.tax) },
    { key: 'withTax', header: 'With Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.withTax) },
    { key: 'totalCost', header: 'Booked Cost', align: 'right', nowrap: true, render: (r) => <strong className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.totalCost)}</strong> },
    { key: 'liquidMl', header: 'Liquid / Evap', align: 'right', nowrap: true, render: (r) => `${formatMlAndLtr(r.liquidMl)}${r.evaporates ? ' (Evap)' : ''}` },
  ], []);

  const rmLineCols = useMemo(() => [
    { key: 'referenceNo', header: 'Batch / Day', nowrap: true, render: (r) => <div><div className="font-mono font-bold">{r.referenceNo}</div><div className="text-[10px] text-slate-500">{r.dayLabel}</div></div> },
    { key: 'usedFor', header: 'Used For Product' },
    { key: 'code', header: 'RM Code', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.code}</span> },
    { key: 'name', header: 'Material', render: (r) => <div><div className="font-semibold">{r.name}</div><div className="text-[10px] text-slate-500">{r.role}</div></div> },
    { key: 'lotNumber', header: 'Lot / PO', nowrap: true, render: (r) => <div><div className="font-mono text-[10.5px]">{r.lotNumber}</div><div className="text-[9.5px] text-slate-400">{r.poRef}</div></div> },
    { key: 'qty', header: 'Qty', align: 'right', nowrap: true, render: (r) => <strong>{fmtQty(r.qty, 2)} {r.uom}</strong> },
    { key: 'formulationLabel', header: 'Form % / Mix+', align: 'right', nowrap: true },
    { key: 'exclTax', header: 'Excl Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.exclTax) },
    { key: 'tax', header: 'Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.tax) },
    { key: 'withTax', header: 'With Tax', align: 'right', nowrap: true, render: (r) => fmtInr(r.withTax) },
    { key: 'totalCost', header: 'Booked Cost', align: 'right', nowrap: true, render: (r) => <strong className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.totalCost)}</strong> },
  ], []);

  const mouldCols = useMemo(() => [
    { key: 'mouldCode', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300">{r.mouldCode}</span> },
    { key: 'mouldName', header: 'Mould / Pour Format', render: (r) => <div><div className="font-bold">{r.mouldName}</div><div className="text-[10px] text-slate-500">{r.mouldCategory}</div></div> },
    { key: 'capacityMl', header: 'Spec (Cap × Cav)', align: 'right', nowrap: true, render: (r) => r.capacityMl > 0 ? `${r.capacityMl} ml × ${r.cavities}` : 'Bulk Ltr' },
    { key: 'runsCount', header: 'Runs / Trays', align: 'right', nowrap: true, render: (r) => `${r.runsCount} runs · ${r.totalTrays} trays` },
    { key: 'mixUsedLtr', header: 'Mix Used', align: 'right', nowrap: true, render: (r) => `${fmtQty(r.mixUsedLtr, 2)} L` },
    { key: 'wasteMl', header: 'Waste (ml / %)', align: 'right', nowrap: true, render: (r) => `${fmtQty(r.wasteMl, 0)} ml (${r.wastePct}%)` },
    { key: 'actualYield', header: 'Yield / Plan', align: 'right', nowrap: true, render: (r) => <strong>{fmtQty(r.actualYield, 1)} / {fmtQty(r.plannedQty, 1)}</strong> },
    { key: 'efficiencyPct', header: 'Yield Eff %', align: 'right', nowrap: true, render: (r) => <span className="font-bold text-emerald-700 dark:text-emerald-300">{r.efficiencyPct}%</span> },
    { key: 'totalCost', header: 'Total Cost', align: 'right', nowrap: true, render: (r) => fmtInr(r.totalCost) },
    { key: 'avgCostPerUnit', header: 'Avg / Unit', align: 'right', nowrap: true, render: (r) => fmtInr(r.avgCostPerUnit) },
  ], []);

  const baseBehaviorCols = useMemo(() => [
    { key: 'baseCode', header: 'Code', nowrap: true, render: (r) => <span className="font-mono font-bold">{r.baseCode}</span> },
    { key: 'baseName', header: 'Base Master Recipe', render: (r) => <strong className="text-slate-900 dark:text-white">{r.baseName}</strong> },
    { key: 'batchesCount', header: 'Batches / Days', align: 'right', nowrap: true, render: (r) => `${r.batchesCount}B · ${r.daysCount}D` },
    { key: 'preEvapLtr', header: 'Pre-Evap (L)', align: 'right', nowrap: true, render: (r) => `${fmtQty(r.preEvapLtr, 2)} L` },
    { key: 'avgEvapPct', header: 'Avg Evap %', align: 'right', nowrap: true, render: (r) => <span className="text-amber-700 dark:text-amber-300 font-bold">{r.avgEvapPct}%</span> },
    { key: 'postEvapLtr', header: 'Post-Evap (L)', align: 'right', nowrap: true, render: (r) => <strong>{fmtQty(r.postEvapLtr, 2)} L</strong> },
    { key: 'postEvapCostPerLtr', header: 'Base Cost / L', align: 'right', nowrap: true, render: (r) => fmtInr(r.postEvapCostPerLtr) },
    { key: 'baseMixCost', header: 'Base Cost', align: 'right', nowrap: true, render: (r) => fmtInr(r.baseMixCost) },
    { key: 'grandTotal', header: 'Grand Cost', align: 'right', nowrap: true, render: (r) => <strong className="text-indigo-700 dark:text-indigo-300">{fmtInr(r.grandTotal)}</strong> },
    { key: 'goodQty', header: 'Good Output', align: 'right', nowrap: true, render: (r) => fmtQty(r.goodQty, 2) },
    { key: 'saleInclGst', header: 'Sale Incl GST', align: 'right', nowrap: true, render: (r) => <strong className="text-emerald-700 dark:text-emerald-300">{fmtInr(r.saleInclGst)}</strong> },
  ], []);

  const staffCols = useMemo(() => [
    { key: 'empId', header: 'Emp ID', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.empId}</span> },
    { key: 'name', header: 'Operator / Staff', render: (r) => <div><div className="font-bold">{r.name}</div><div className="text-[10px] text-slate-500">{r.role}</div></div> },
    { key: 'batchesCount', header: 'Batches', align: 'right', nowrap: true },
    { key: 'daysWorked', header: 'Days Worked', align: 'right', nowrap: true },
    { key: 'totalHours', header: 'Total Hours', align: 'right', nowrap: true, render: (r) => `${fmtQty(r.totalHours, 1)} h` },
    { key: 'avgHourlyRate', header: 'Rate / Hr', align: 'right', nowrap: true, render: (r) => fmtInr(r.avgHourlyRate) },
    { key: 'totalWages', header: 'Wages Earned', align: 'right', nowrap: true, render: (r) => <strong className="text-purple-700 dark:text-purple-300">{fmtInr(r.totalWages)}</strong> },
    { key: 'mixHandledLtr', header: 'Mix Handled (L)', align: 'right', nowrap: true, render: (r) => `${fmtQty(r.mixHandledLtr, 1)} L` },
    { key: 'unitsProduced', header: 'Floor Output Handled', align: 'right', nowrap: true, render: (r) => fmtQty(r.unitsProduced, 1) },
  ], []);

  const stageCols = useMemo(() => [
    { key: 'stageName', header: 'Process Stage', render: (r) => <strong>{r.stageName}</strong> },
    { key: 'category', header: 'Phase', nowrap: true },
    { key: 'temperature', header: 'Temp', nowrap: true },
    { key: 'batchesCount', header: 'Batches', align: 'right', nowrap: true },
    { key: 'occurrences', header: 'Runs Logged', align: 'right', nowrap: true },
    { key: 'durationText', header: 'Total Duration', align: 'right', nowrap: true, render: (r) => <strong className="text-indigo-700 dark:text-indigo-300">{r.durationText}</strong> },
    { key: 'avgMinutes', header: 'Avg / Run', align: 'right', nowrap: true, render: (r) => `${r.avgMinutes}m` },
  ], []);

  const lotCols = useMemo(() => [
    { key: 'prodNo', header: 'Batch / Day', nowrap: true, render: (r) => <div><div className="font-mono font-bold">{r.prodNo}</div><div className="text-[10px] text-slate-500">Day {r.dayNo}</div></div> },
    { key: 'code', header: 'SKU', nowrap: true, render: (r) => <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.code}</span> },
    { key: 'name', header: 'Product & Lot', render: (r) => <div><div className="font-semibold">{r.name}</div><div className="font-mono text-[10px] text-slate-500">{r.productBatchNo}</div></div> },
    { key: 'initialQty', header: 'Produced', align: 'right', nowrap: true, render: (r) => fmtQty(r.initialQty, 2) },
    { key: 'dispatchedQty', header: 'Dispatched', align: 'right', nowrap: true, render: (r) => <span className="text-blue-600 dark:text-blue-400 font-semibold">{fmtQty(r.dispatchedQty, 2)}</span> },
    { key: 'remainingQty', header: 'Remaining', align: 'right', nowrap: true, render: (r) => <strong className="text-emerald-700 dark:text-emerald-300">{fmtQty(r.remainingQty, 2)}</strong> },
    { key: 'sellThroughPct', header: 'Sell-Through', align: 'right', nowrap: true, render: (r) => `${r.sellThroughPct}%` },
    { key: 'unitCost', header: 'Unit Cost', align: 'right', nowrap: true, render: (r) => fmtInr(r.unitCost) },
    { key: 'remainingCostValue', header: 'Rem Cost Val', align: 'right', nowrap: true, render: (r) => fmtInr(r.remainingCostValue) },
  ], []);

  const rmFilterOpts = useMemo(() => [...new Set(model.uniqueRmSummary.map((r) => r.category).filter(Boolean))], [model.uniqueRmSummary]);
  const outCatOpts = useMemo(() => [...new Set(model.outputs.map((o) => o.category).filter(Boolean))], [model.outputs]);
  const outMouldOpts = useMemo(() => [...new Set(model.outputs.map((o) => o.mouldCode).filter(Boolean))], [model.outputs]);
  const dayBatchOpts = useMemo(() => [...new Set(model.days.map((d) => d.referenceNo).filter(Boolean))], [model.days]);

  return (
    <div ref={topRef} className="w-full max-w-full overflow-x-clip px-2.5 sm:px-4 lg:px-5 py-3 space-y-3 text-xs">
      {/* Top Hero Header & Filters */}
      <div className="w-full rounded-xl border border-slate-200/90 bg-white p-3 sm:p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-600 to-indigo-600 text-white shadow-xs shrink-0">
                <Factory className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h1 className="text-base font-black tracking-tight text-slate-900 sm:text-lg lg:text-xl dark:text-white">
                    Production Reports — Batches & Behavior Audit
                  </h1>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {s.totalBatches} Batches · {s.totalDaysCount} Days · {s.totalOutputsCount} SKUs
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {companyName} · Complete shopfloor audit: Pre/Post evaporation mix behavior, Milk-100% formulation %, added RMs & packing, mould & operator efficiency, tax split & stock lots
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportMasterCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportWorkbook}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Full Excel (8 Sheets)</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/production/standard')}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-indigo-700"
            >
              <span>/production/standard</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Live Filter Strip & Global Chart Type Control */}
        <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-2.5 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <DateRangeFilter value={dateFilter} onChange={setDateFilter} />
            <SearchableSelect
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by batch status"
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="All">Status: All</option>
              {(opts.statuses.length ? opts.statuses : ['Completed', 'In Progress', 'Planned']).map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </SearchableSelect>
            <SearchableSelect
              value={baseFilter}
              onChange={(e) => setBaseFilter(e.target.value)}
              aria-label="Filter by base recipe"
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="All">Base Recipe: All</option>
              {opts.baseNames.map((bn) => (
                <option key={bn} value={bn}>{bn}</option>
              ))}
            </SearchableSelect>
            <SearchableSelect
              value={qcFilter}
              onChange={(e) => setQcFilter(e.target.value)}
              aria-label="Filter by QC status"
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="All">QC: All</option>
              {opts.qcStatuses.map((q) => (
                <option key={q} value={q}>{q}</option>
              ))}
            </SearchableSelect>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/80">
            <span className="px-1.5 text-[10px] font-bold uppercase text-slate-400">Charts:</span>
            {[
              { k: 'bar', lbl: 'Bar' },
              { k: 'stacked', lbl: 'Stack' },
              { k: 'combo', lbl: 'Combo' },
              { k: 'line', lbl: 'Line' },
              { k: 'area', lbl: 'Area' },
              { k: 'pie', lbl: 'Donut' },
              { k: 'radar', lbl: 'Radar' },
              { k: 'table', lbl: 'Data' },
            ].map((m) => (
              <button
                key={m.k}
                type="button"
                onClick={() => handleGlobalChartMode(m.k)}
                className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold transition-colors ${
                  globalChartSwitch?.type === m.k
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {m.lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Section Quick-Jump Navigation Pills */}
      <nav aria-label="Production audit sections" className="sticky top-1 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-2 shadow-xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
          {NAV_SECTIONS.map((nav) => {
            const isActive = activeNav === nav.id;
            const isVisited = visitedSections.has(nav.id);
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => scrollToSection(nav.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition-all ${
                  isActive
                    ? nav.activeCls
                    : isVisited
                      ? nav.visitedCls
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${isActive ? 'bg-white' : nav.dotCls}`} />
                <span>{nav.label}</span>
                {isVisited && !isActive ? <Check className="h-3 w-3 opacity-70" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
        <ReportChartTableToggleBar
          showCharts={showCharts}
          onTurnChartsOn={() => setShowCharts(true)}
          onTurnChartsOff={() => setShowCharts(false)}
          showTables={showTables}
          onTurnTablesOn={() => setShowTables(true)}
          onTurnTablesOff={() => setShowTables(false)}
          compact
          className="shrink-0"
        />
      </nav>

      {loadError ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
          {loadError}
        </div>
      ) : null}

      {loading && !rawPayload ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          ))}
        </div>
      ) : (
        <>
          {/* SECTION 1: SUMMARY KPIS & TAX ATTRIBUTION */}
          <AuditSectionCard
            id="summary"
            title="1. Executive Production Summary & Cost Behavior"
            subtitle="Tax-split manufacturing costs, finished output sales valuation & live shopfloor mix behavior"
            badge={`${s.completedCount}/${s.totalBatches} Completed · ${s.uniqueProductsCount} Unique SKUs`}
            icon={IndianRupee}
          >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              <TaxBreakdownKpiCard
                title="Grand Manufacturing Cost"
                primaryValue={fmtInr(s.totalGrandCost)}
                primaryLabel={`${s.totalBatches} Batches`}
                subText={`Booked: ${fmtInr(s.totalGrandCost)} · Avg ₹${fmtQty(s.avgUnitCost, 2)}/u`}
                exclTax={s.totalProdExclTax}
                taxAmt={s.totalProdTax}
                withTax={s.totalProdWithTax}
                fmtInrFn={fmtInr}
                tone="orange"
                icon={Factory}
                redirectLabel="Batches"
                extraItems={[
                  { label: 'Base Mix', value: fmtInr(s.totalBaseMixCost) },
                  { label: 'Added RM', value: fmtInr(s.totalAddedRmCost) },
                  { label: 'Conv (Lab+EB)', value: fmtInr(s.totalConversionCost) },
                ]}
                onClick={() => scrollToSection('batches')}
              />

              <TaxBreakdownKpiCard
                title="Raw Material & Packing Used"
                primaryValue={fmtInr(s.totalRmSubTotal)}
                primaryLabel={`${s.uniqueRmsCount} Unique RMs`}
                subText={`Base Formulations + Flavours + Sticks/Rolls/Boxes`}
                exclTax={s.totalMatExclTax}
                taxAmt={s.totalMatTax}
                withTax={s.totalMatWithTax}
                fmtInrFn={fmtInr}
                tone="blue"
                icon={Wheat}
                redirectLabel="RM Ledger"
                extraItems={[
                  { label: 'Base Mix', value: fmtInr(s.totalBaseMixCost) },
                  { label: 'Flavours', value: fmtInr(s.totalFlavoursCost) },
                  { label: 'Packaging', value: fmtInr(s.totalPackagingCost) },
                ]}
                onClick={() => scrollToSection('rm-section')}
              />

              <TaxBreakdownKpiCard
                title="Finished Output Sale Value"
                primaryValue={fmtQty(s.totalGoodQty, 2)}
                primaryLabel={`${s.totalOutputsCount} SKU Runs`}
                subText={`Est Gross Profit: ${fmtInr(s.totalEstGrossProfit)} (${s.overallMarginPct}% margin)`}
                exclTax={s.totalSaleExclGst}
                taxAmt={s.totalSaleTax}
                withTax={s.totalSaleInclGst}
                fmtInrFn={fmtInr}
                tone="emerald"
                icon={Package}
                redirectLabel="Outputs"
                extraItems={[
                  { label: 'Floor Yield', value: `${s.floorRunYieldPct}%`, valueCls: 'text-emerald-700 dark:text-emerald-300' },
                  { label: 'Est Profit', value: fmtInr(s.totalEstGrossProfit) },
                  { label: 'Gross Margin', value: `${s.overallMarginPct}%`, valueCls: 'text-indigo-700 dark:text-indigo-300' },
                ]}
                onClick={() => scrollToSection('outputs-section')}
              />

              <TaxBreakdownKpiCard
                title="Stock Lots & Labour Conversion"
                primaryValue={fmtInr(s.totalConversionCost)}
                primaryLabel={`${s.totalStaffHours} Staff Hrs`}
                subText={`Finished Lots: ${fmtQty(s.totalLotRemQty, 1)} Rem / ${fmtQty(s.totalLotInitialQty, 1)} Init (${s.lotSellThroughPct}% Sold)`}
                exclTax={s.totalLabourCost}
                taxAmt={s.totalEbCost}
                withTax={s.totalConversionCost}
                fmtInrFn={fmtInr}
                tone="indigo"
                icon={Activity}
                redirectLabel="Behavior"
                extraItems={[
                  { label: 'Labour', value: fmtInr(s.totalLabourCost) },
                  { label: 'EB / Power', value: fmtInr(s.totalEbCost) },
                  { label: 'Lots Dispatched', value: fmtQty(s.totalLotDispQty, 1) },
                ]}
                onClick={() => scrollToSection('behavior-section')}
              />
            </div>

            {/* 8-Tile Evaporation, Tank Mix & Operations Strip */}
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
              <StatMiniTile
                label="Pre-Evap Mix"
                value={`${fmtQty(s.totalPreEvapLtr, 2)} L`}
                sub="Tank merged input"
                tone="blue"
                onClick={() => scrollToSection('batches')}
              />
              <StatMiniTile
                label="Evaporation Loss"
                value={`${fmtQty(s.totalEvapLossLtr, 2)} L`}
                sub={`Avg ${s.avgEvapRatePct}% thermal loss`}
                tone="amber"
                onClick={() => scrollToSection('analytics')}
              />
              <StatMiniTile
                label="Post-Evap Pool"
                value={`${fmtQty(s.totalPostEvapLtr, 2)} L`}
                sub={`Allocated: ${fmtQty(s.totalAllocatedLtr, 2)} L`}
                tone="indigo"
                onClick={() => scrollToSection('days-section')}
              />
              <StatMiniTile
                label="Mix Waste / Scrap"
                value={`${fmtQty(s.totalWasteLtr, 2)} L`}
                sub={`Loss Amt: ${fmtInr(s.totalWastageAmt)}`}
                tone="rose"
                onClick={() => scrollToSection('outputs-section')}
              />
              <StatMiniTile
                label="Day Runs & Shifts"
                value={`${s.totalDaysCount} Days`}
                sub={`${s.totalBatches} batches · 0 deleted`}
                tone="purple"
                onClick={() => scrollToSection('days-section')}
              />
              <StatMiniTile
                label="Moulds & Bulk"
                value={`${s.mouldsUsedCount} Active`}
                sub={`of ${s.mouldsMasterCount} master moulds`}
                tone="cyan"
                onClick={() => { setBehaviorTab('moulds'); scrollToSection('behavior-section'); }}
              />
              <StatMiniTile
                label="Operators & Hours"
                value={`${s.totalStaffCount} Staff`}
                sub={`${fmtQty(s.totalStaffHours, 0)} floor hrs logged`}
                tone="orange"
                onClick={() => { setBehaviorTab('staff'); scrollToSection('behavior-section'); }}
              />
              <StatMiniTile
                label="Finished Stock Lots"
                value={`${s.stockLotsCount} Lots`}
                sub={`Rem: ${fmtQty(s.totalLotRemQty, 1)} pcs/L`}
                tone="emerald"
                onClick={() => { setBehaviorTab('lots'); scrollToSection('behavior-section'); }}
              />
            </div>
          </AuditSectionCard>

          {/* SECTION 2: BATCHES MASTER & MIX BEHAVIOR */}
          {showTables ? (
            <>
              <AuditSectionCard
                id="batches"
            title="2. Production Batches Master & Evaporation Behavior"
            subtitle="Click any batch row for complete Clean Sheet breakdown (Base %, Day Runs, RM Lots & Stock)"
            badge={`${model.batches.length} Batches`}
            icon={Factory}
            onBackToTop={() => scrollToSection('top')}
          >
            <ReportDataTable
              rows={model.batches}
              columns={batchCols}
              searchFields={(r) => [r.referenceNo, r.baseName, r.productName, r.status, r.shift, r.creatorName]}
              searchPlaceholder="Search batch ref, base formula, product..."
              filters={[
                { key: 'status', label: 'Statuses', options: opts.statuses, getValue: (r) => r.status },
                { key: 'baseName', label: 'Bases', options: opts.baseNames, getValue: (r) => r.baseName },
              ]}
              onRowClick={(r) => setInspectedBatchId(r.id)}
              initialSortKey="startDate"
              initialSortDir="desc"
              csvFileName="production-reports-master.csv"
            />
          </AuditSectionCard>

          {/* SECTION 3: DAY-BY-DAY FLOOR EXECUTION */}
          <AuditSectionCard
            id="days-section"
            title="3. Day-by-Day Floor Execution Ledger"
            subtitle="Click any Day row to open its exact Floor Execution Cockpit"
            badge={`${model.days.length} Production Days`}
            icon={Calendar}
            onBackToTop={() => scrollToSection('top')}
          >
            <ReportDataTable
              rows={model.days}
              columns={dayCols}
              searchFields={(r) => [r.referenceNo, r.dayLabel, r.dayBatchCode, r.baseName, r.staffNames]}
              searchPlaceholder="Search batch, day code, operator..."
              filters={[
                { key: 'referenceNo', label: 'Batches', options: dayBatchOpts, getValue: (r) => r.referenceNo },
              ]}
              onRowClick={openFloorCockpit}
              initialSortKey="productionDate"
              initialSortDir="desc"
              csvFileName="production-day-runs.csv"
            />
          </AuditSectionCard>

          {/* SECTION 4: FINISHED SKU OUTPUTS & YIELD MATRIX */}
          <AuditSectionCard
            id="outputs-section"
            title="4. Produced SKU Outputs, Mould Utilization & Cost Matrix"
            subtitle="Every finished item yielded across all batches & days with Base, Added RM, Unit Cost & Sale Value"
            badge={`${model.outputs.length} Output Lines`}
            icon={Package}
            onBackToTop={() => scrollToSection('top')}
          >
            <ReportDataTable
              rows={model.outputs}
              columns={outputCols}
              searchFields={(r) => [r.referenceNo, r.code, r.name, r.category, r.productBatchNo, r.mouldCode]}
              searchPlaceholder="Search SKU code, product, batch lot, mould..."
              filters={[
                { key: 'category', label: 'Categories', options: outCatOpts, getValue: (r) => r.category },
                { key: 'mouldCode', label: 'Moulds', options: outMouldOpts, getValue: (r) => r.mouldCode },
              ]}
              onRowClick={openStandardCleanSheet}
              initialSortKey="totalCost"
              initialSortDir="desc"
              csvFileName="production-sku-outputs.csv"
            />
          </AuditSectionCard>

          {/* SECTION 5: RAW MATERIAL CONSUMPTION, MILK=100% FORMULATION & LOTS */}
          <AuditSectionCard
            id="rm-section"
            title="5. Raw Material Consumption, Formulation % (Milk Raw = 100%) & Lot Traceability"
            subtitle="Normalized Base UOM consumption, Milk-100% recipe percentages, GST tax attribution & PO/Lot links"
            badge={`${model.uniqueRmSummary.length} Unique RMs · ${model.rmAllocations.length} Lines`}
            icon={Boxes}
            onBackToTop={() => scrollToSection('top')}
          >
            <SubTabBar
              activeKey={rmTab}
              onChange={setRmTab}
              tabs={[
                { key: 'unique', label: 'Unique RM Summary', count: model.uniqueRmSummary.length },
                { key: 'base_formula', label: 'Base Formula % (Milk=100%)', count: model.baseFormulations.length },
                { key: 'all_lines', label: 'All Lot & Addition Lines', count: model.rmAllocations.length },
              ]}
            />

            {rmTab === 'unique' ? (
              <ReportDataTable
                rows={model.uniqueRmSummary}
                columns={uniqueRmCols}
                searchFields={(r) => [r.code, r.name, r.category, r.role, r.lotsList]}
                searchPlaceholder="Search RM code, name, category, lot..."
                filters={[{ key: 'category', label: 'Categories', options: rmFilterOpts, getValue: (r) => r.category }]}
                onRowClick={() => navigate('/reports/rawmaterialsreports')}
                initialSortKey="withTax"
                initialSortDir="desc"
                csvFileName="production-unique-rm-summary.csv"
              />
            ) : rmTab === 'base_formula' ? (
              <ReportDataTable
                rows={model.baseFormulations}
                columns={baseFormulaCols}
                searchFields={(r) => [r.referenceNo, r.baseName, r.rmCode, r.rmName, r.lotBatchNo]}
                searchPlaceholder="Search batch, base recipe, ingredient..."
                filters={[{ key: 'baseName', label: 'Bases', options: opts.baseNames, getValue: (r) => r.baseName }]}
                onRowClick={(r) => setInspectedBatchId(r.batchId)}
                initialSortKey="referenceNo"
                initialSortDir="desc"
                csvFileName="production-base-formulations-pct.csv"
              />
            ) : (
              <ReportDataTable
                rows={model.rmAllocations}
                columns={rmLineCols}
                searchFields={(r) => [r.referenceNo, r.usedFor, r.code, r.name, r.lotNumber, r.role]}
                searchPlaceholder="Search product, RM, lot, batch..."
                filters={[{ key: 'category', label: 'Categories', options: rmFilterOpts, getValue: (r) => r.category }]}
                onRowClick={(r) => setInspectedBatchId(r.batchId)}
                initialSortKey="totalCost"
                initialSortDir="desc"
                csvFileName="production-all-rm-traceability.csv"
              />
            )}
          </AuditSectionCard>

          {/* SECTION 6: BATCH BEHAVIOR & OPERATIONAL ANALYTICS */}
          <AuditSectionCard
            id="behavior-section"
            title="6. Batch Behavior: Base Recipes, Moulds, Staff Hours, Process Stages & Stock Lots"
            subtitle="Analyze how each batch behaves across equipment moulds, evaporation shrinkage, operators, cycle stages & sell-through"
            badge={`${model.mouldUtilization.length} Mould Formats · ${model.staffPerformance.length} Operators · ${model.stockLots.length} Lots`}
            icon={Activity}
            onBackToTop={() => scrollToSection('top')}
          >
            <SubTabBar
              activeKey={behaviorTab}
              onChange={setBehaviorTab}
              tabs={[
                { key: 'bases', label: 'Base Recipes & Evap', count: model.baseMasterSummary.length },
                { key: 'moulds', label: 'Mould & Bulk Behavior', count: model.mouldUtilization.length },
                { key: 'staff', label: 'Staff & Labour Hours', count: model.staffPerformance.length },
                { key: 'stages', label: 'Stage Cycle Durations', count: model.stageTimeline.length },
                { key: 'lots', label: 'Finished Stock Lots', count: model.stockLots.length },
              ]}
            />

            {behaviorTab === 'bases' ? (
              <ReportDataTable
                rows={model.baseMasterSummary}
                columns={baseBehaviorCols}
                searchFields={(r) => [r.baseCode, r.baseName]}
                searchPlaceholder="Search base recipe..."
                initialSortKey="grandTotal"
                initialSortDir="desc"
                csvFileName="production-base-recipe-behavior.csv"
              />
            ) : behaviorTab === 'moulds' ? (
              <ReportDataTable
                rows={model.mouldUtilization}
                columns={mouldCols}
                searchFields={(r) => [r.mouldCode, r.mouldName, r.mouldCategory]}
                searchPlaceholder="Search mould code or name..."
                initialSortKey="actualYield"
                initialSortDir="desc"
                csvFileName="production-mould-utilization.csv"
              />
            ) : behaviorTab === 'staff' ? (
              <ReportDataTable
                rows={model.staffPerformance}
                columns={staffCols}
                searchFields={(r) => [r.empId, r.name, r.role]}
                searchPlaceholder="Search staff member..."
                initialSortKey="totalWages"
                initialSortDir="desc"
                csvFileName="production-staff-labour.csv"
              />
            ) : behaviorTab === 'stages' ? (
              <ReportDataTable
                rows={model.stageTimeline}
                columns={stageCols}
                searchFields={(r) => [r.stageName, r.category, r.temperature]}
                searchPlaceholder="Search process stage..."
                initialSortKey="totalMinutes"
                initialSortDir="desc"
                csvFileName="production-stage-cycle-times.csv"
              />
            ) : (
              <ReportDataTable
                rows={model.stockLots}
                columns={lotCols}
                searchFields={(r) => [r.prodNo, r.code, r.name, r.productBatchNo, r.productSerialNo]}
                searchPlaceholder="Search finished stock lot or serial..."
                onRowClick={() => navigate('/products/stock')}
                initialSortKey="remainingCostValue"
                initialSortDir="desc"
                csvFileName="production-finished-stock-lots.csv"
              />
            )}
          </AuditSectionCard>
            </>
          ) : null}

          {/* SECTION 7: 10 MULTI-TYPE COMPARISON CHARTS */}
          {showCharts ? (
            <AuditSectionCard
              id="analytics"
            title="7. Visual Analytics & Batch Behavior Comparison (10 Interactive Charts)"
            subtitle="Switch every chart across Bar, Stack, Combo, Line, Area, Donut, Radar & Data Table + Details View"
            badge="10 Multi-View Charts"
            icon={BarChart3}
            onBackToTop={() => scrollToSection('top')}
          >
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              <MultiTypeChartCard
                title="1. Batch Cost Composition (Base, Flavours, Packing, Labour & EB)"
                subtitle="Compare cost drivers per production batch against total batch spend"
                data={model.charts.batchCostComposition}
                defaultType="stacked"
                globalSwitch={globalChartSwitch}
                stackedKeys={['baseMixCost', 'flavoursCost', 'packagingCost', 'labourCost', 'ebCost']}
                comboBarKeys={['baseMixCost', 'flavoursCost', 'packagingCost', 'labourCost']}
                comboLineKey="totalCost"
                comboLineLabel="Total Batch Cost"
                primaryMetricKey="totalCost"
                pieKey="totalCost"
                valueFormatter={formatInrAxis}
                series={[
                  { key: 'baseMixCost', label: 'Base Mix', color: REPORT_CHART_COLORS.blue },
                  { key: 'flavoursCost', label: 'Flavours & Add', color: REPORT_CHART_COLORS.orange },
                  { key: 'packagingCost', label: 'Packaging', color: REPORT_CHART_COLORS.cyan },
                  { key: 'labourCost', label: 'Labour', color: REPORT_CHART_COLORS.indigo },
                  { key: 'ebCost', label: 'EB Power', color: REPORT_CHART_COLORS.amber },
                  { key: 'totalCost', label: 'Total Cost', color: REPORT_CHART_COLORS.emerald },
                ]}
                onDrillDown={() => scrollToSection('batches')}
                drillDownLabel="Inspect Batches"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="2. Pre-Evap -> Evap Loss -> Post-Evap Mix Behavior (Ltrs)"
                subtitle="Tank mix shrinkage, thermal evaporation loss & allocated liters per batch"
                data={model.charts.evaporationMixBehavior}
                defaultType="bar"
                globalSwitch={globalChartSwitch}
                comboBarKeys={['preEvapLtr', 'postEvapLtr']}
                comboLineKey="evapLossLtr"
                comboLineLabel="Evap Loss (L)"
                primaryMetricKey="postEvapLtr"
                pieKey="preEvapLtr"
                valueFormatter={formatQtyAxis}
                series={[
                  { key: 'preEvapLtr', label: 'Pre-Evap (L)', color: REPORT_CHART_COLORS.blue },
                  { key: 'evapLossLtr', label: 'Evap Loss (L)', color: REPORT_CHART_COLORS.rose },
                  { key: 'postEvapLtr', label: 'Post-Evap (L)', color: REPORT_CHART_COLORS.emerald },
                  { key: 'wasteLtr', label: 'Floor Waste (L)', color: REPORT_CHART_COLORS.amber },
                ]}
                onDrillDown={() => { setBehaviorTab('bases'); scrollToSection('behavior-section'); }}
                drillDownLabel="Base Recipes"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="3. Batch Output Volume & Floor Yield vs Plan"
                subtitle="Planned tank capacity vs actual good units produced per batch"
                data={model.charts.batchYieldEfficiency}
                defaultType="combo"
                globalSwitch={globalChartSwitch}
                comboBarKeys={['plannedQty', 'goodQty']}
                comboLineKey="efficiencyPct"
                comboLineLabel="Plan Efficiency %"
                primaryMetricKey="goodQty"
                pieKey="goodQty"
                valueFormatter={formatQtyAxis}
                series={[
                  { key: 'plannedQty', label: 'Planned Qty', color: REPORT_CHART_COLORS.slate },
                  { key: 'goodQty', label: 'Good Produced', color: REPORT_CHART_COLORS.emerald },
                  { key: 'efficiencyPct', label: 'Plan Eff %', color: REPORT_CHART_COLORS.indigo },
                ]}
                onDrillDown={() => scrollToSection('outputs-section')}
                drillDownLabel="View SKU Outputs"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="4. Overall Manufacturing Cost Share Breakdown"
                subtitle="Base Mix, Flavours, Packaging, Direct Labour & Electricity distribution"
                data={model.charts.costComponentShare}
                defaultType="pie"
                globalSwitch={globalChartSwitch}
                primaryMetricKey="value"
                pieKey="value"
                valueFormatter={formatInrAxis}
                series={[{ key: 'value', label: 'Cost (₹)', color: REPORT_CHART_COLORS.orange }]}
                onDrillDown={() => scrollToSection('rm-section')}
                drillDownLabel="RM Breakdown"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="5. Day-by-Day Floor Run Trajectory (All 14 Days)"
                subtitle="Chronological day run cost buildup (Base RM + Added RM + Labour)"
                data={model.charts.dayByDayTrend}
                defaultType="area"
                globalSwitch={globalChartSwitch}
                stackedKeys={['baseRmCost', 'addedRmCost', 'labourCost']}
                comboBarKeys={['baseRmCost', 'addedRmCost', 'labourCost']}
                comboLineKey="totalCost"
                comboLineLabel="Day Grand Total"
                primaryMetricKey="totalCost"
                pieKey="totalCost"
                valueFormatter={formatInrAxis}
                series={[
                  { key: 'baseRmCost', label: 'Base RM', color: REPORT_CHART_COLORS.blue },
                  { key: 'addedRmCost', label: 'Added RM', color: REPORT_CHART_COLORS.orange },
                  { key: 'labourCost', label: 'Labour', color: REPORT_CHART_COLORS.purple },
                  { key: 'totalCost', label: 'Day Total', color: REPORT_CHART_COLORS.emerald },
                ]}
                onDrillDown={() => scrollToSection('days-section')}
                drillDownLabel="All Day Runs"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="6. Category Production Cost vs Est. Sale Value & Margin"
                subtitle="Production cost compared to Excl GST, Tax, With Tax & Gross Margin per category"
                data={model.charts.categoryProduction}
                defaultType="bar"
                globalSwitch={globalChartSwitch}
                comboBarKeys={['totalCost', 'saleExclGst', 'estMargin']}
                comboLineKey="saleInclGst"
                comboLineLabel="Sale Incl GST"
                primaryMetricKey="saleInclGst"
                pieKey="saleInclGst"
                valueFormatter={formatInrAxis}
                series={[
                  { key: 'totalCost', label: 'Prod Cost', color: REPORT_CHART_COLORS.orange },
                  { key: 'saleExclGst', label: 'Sale Excl GST', color: REPORT_CHART_COLORS.blue },
                  { key: 'saleTax', label: 'Output GST', color: REPORT_CHART_COLORS.amber },
                  { key: 'estMargin', label: 'Est Profit', color: REPORT_CHART_COLORS.emerald },
                  { key: 'saleInclGst', label: 'Sale Incl GST', color: REPORT_CHART_COLORS.indigo },
                ]}
                onDrillDown={() => scrollToSection('outputs-section')}
                drillDownLabel="SKU Matrix"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="7. Top 12 Produced SKUs (Production Cost vs Sale Potential)"
                subtitle="Highest value finished products ranked by total manufacturing cost"
                data={model.charts.topProducedSkus}
                defaultType="bar"
                orientation="horizontal"
                globalSwitch={globalChartSwitch}
                primaryMetricKey="totalCost"
                pieKey="totalCost"
                valueFormatter={formatInrAxis}
                series={[
                  { key: 'totalCost', label: 'Prod Cost', color: REPORT_CHART_COLORS.indigo },
                  { key: 'saleInclGst', label: 'Sale Incl GST', color: REPORT_CHART_COLORS.emerald },
                ]}
                onDrillDown={() => navigate('/reports/product-stock')}
                drillDownLabel="Product Audit"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="8. Top 12 Consumed Raw Materials (Excl / GST / With Tax)"
                subtitle="Primary cost drivers across base mixes, flavours & packaging"
                data={model.charts.topConsumedRms}
                defaultType="bar"
                orientation="horizontal"
                globalSwitch={globalChartSwitch}
                stackedKeys={['exclTax', 'tax']}
                primaryMetricKey="withTax"
                pieKey="withTax"
                valueFormatter={formatInrAxis}
                series={[
                  { key: 'exclTax', label: 'Excl Tax', color: REPORT_CHART_COLORS.blue },
                  { key: 'tax', label: 'GST Tax', color: REPORT_CHART_COLORS.amber },
                  { key: 'withTax', label: 'With Tax', color: REPORT_CHART_COLORS.emerald },
                ]}
                onDrillDown={() => scrollToSection('rm-section')}
                drillDownLabel="Full RM Summary"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="9. Mould & Bulk Pour Performance Comparison"
                subtitle="Compare good pieces, mix volume (L) & mould waste behavior by format"
                data={model.charts.mouldBehavior}
                defaultType="combo"
                globalSwitch={globalChartSwitch}
                comboBarKeys={['actualYield', 'plannedQty']}
                comboLineKey="mixUsedLtr"
                comboLineLabel="Mix Used (L)"
                primaryMetricKey="actualYield"
                pieKey="actualYield"
                valueFormatter={formatQtyAxis}
                series={[
                  { key: 'plannedQty', label: 'Theoretical', color: REPORT_CHART_COLORS.slate },
                  { key: 'actualYield', label: 'Actual Yield', color: REPORT_CHART_COLORS.emerald },
                  { key: 'mixUsedLtr', label: 'Mix Used (L)', color: REPORT_CHART_COLORS.blue },
                ]}
                onDrillDown={() => { setBehaviorTab('moulds'); scrollToSection('behavior-section'); }}
                drillDownLabel="Mould Table"
                isDark={isDark}
              />

              <MultiTypeChartCard
                title="10. Floor Staff Labour Wages & Hours Distribution"
                subtitle="Operator wages earned, worked hours & floor days across active batches"
                data={model.charts.staffBehaviour}
                defaultType="bar"
                globalSwitch={globalChartSwitch}
                comboBarKeys={['totalWages']}
                comboLineKey="totalHours"
                comboLineLabel="Total Hours"
                primaryMetricKey="totalWages"
                pieKey="totalWages"
                valueFormatter={formatInrAxis}
                series={[
                  { key: 'totalWages', label: 'Wages (₹)', color: REPORT_CHART_COLORS.purple },
                  { key: 'totalHours', label: 'Hours Worked', color: REPORT_CHART_COLORS.cyan },
                ]}
                onDrillDown={() => { setBehaviorTab('staff'); scrollToSection('behavior-section'); }}
                drillDownLabel="Staff Table"
                isDark={isDark}
              />
            </div>
          </AuditSectionCard>
          ) : null}
        </>
      )}

      {/* Batch Clean-Sheet & Behavior Modal Inspector */}
      {inspectedDrilldown ? (
        <ProductionBatchInspectorModal
          drilldown={inspectedDrilldown}
          onClose={() => setInspectedBatchId(null)}
          onOpenCleanSheet={openStandardCleanSheet}
          onOpenCockpit={openFloorCockpit}
        />
      ) : null}
    </div>
  );
}
