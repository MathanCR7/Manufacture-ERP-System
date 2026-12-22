import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Award,
  BarChart3,
  Boxes,
  Factory,
  FileSpreadsheet,
  Flame,
  Layers,
  Package,
  Scale,
  Tag,
  TrendingUp,
  Trophy,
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
import MouldBulkInspectorModal from '@/components/reports/MouldBulkInspectorModal';
import { formatCompactInrAxis } from '@/utils/overallReportUtils';
import {
  buildMouldBulkExportSheets,
  fmtInr,
  fmtQty,
  fmtSignedInr,
  normalizeMouldBulkPayload,
  rankMouldsByMetric,
  REPORT_CHART_COLORS,
  sliceBulkDetailData,
  sliceMouldDetailData,
  toNum,
} from '@/utils/mouldBulkReportUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const NAV_SECTIONS = [
  {
    id: 'summary',
    label: 'Summary & Tax',
    pillCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300',
    activeCls: 'border-indigo-600 bg-indigo-600 text-white shadow-sm',
  },
  {
    id: 'rankings-section',
    label: 'Top Mould & Bulk',
    pillCls: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    activeCls: 'border-amber-600 bg-amber-600 text-white shadow-sm',
  },
  {
    id: 'mould-section',
    label: 'Mould-Wise Cost',
    pillCls: 'border-violet-300 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
    activeCls: 'border-violet-600 bg-violet-600 text-white shadow-sm',
  },
  {
    id: 'bulk-section',
    label: 'Bulk-Wise Cost',
    pillCls: 'border-cyan-300 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300',
    activeCls: 'border-cyan-600 bg-cyan-600 text-white shadow-sm',
  },
  {
    id: 'stick-pack-section',
    label: 'Stick & Packing',
    pillCls: 'border-orange-300 bg-orange-50 text-orange-800 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
    activeCls: 'border-orange-600 bg-orange-600 text-white shadow-sm',
  },
  {
    id: 'runs-section',
    label: 'Run Ledger',
    pillCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    activeCls: 'border-emerald-600 bg-emerald-600 text-white shadow-sm',
  },
  {
    id: 'charts-section',
    label: 'Charts (8)',
    pillCls: 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300',
    activeCls: 'border-blue-600 bg-blue-600 text-white shadow-sm',
  },
];

const RANK_METRICS = [
  { id: 'goodQty', label: 'Good Yield (pcs)' },
  { id: 'totalCost', label: 'Total Cost (₹)' },
  { id: 'mixUsedLtr', label: 'Mix Used (L)' },
  { id: 'runsCount', label: 'Runs' },
  { id: 'stickAndPackingCost', label: 'Stick+Pack (₹)' },
  { id: 'saleInclGst', label: 'Sale Value (₹)' },
];

const CHART_SWITCH_TYPES = [
  { id: 'bar', label: 'Bar' },
  { id: 'stacked', label: 'Stacked' },
  { id: 'combo', label: 'Combo' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
  { id: 'pie', label: 'Pie' },
  { id: 'radar', label: 'Radar' },
  { id: 'table', label: 'Data' },
];

function formatCompactQty(val) {
  const n = toNum(val);
  if (Math.abs(n) >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return fmtQty(n, 0);
}

export default function MouldBulkReportPage() {
  const navigate = useNavigate();
  const companyName = useCompanyStore((s) => s.company?.companyName) || 'VITTA INDUSTRIES';

  const [isDark, setIsDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
  );
  useEffect(() => {
    const checkDark = () => setIsDark(document.documentElement.classList.contains('dark'));
    const obs = new MutationObserver(checkDark);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const [dateFilter, setDateFilter] = useState({ datePreset: 'all', preset: 'all', startDate: '', endDate: '' });
  const [modeFilter, setModeFilter] = useState('ALL');
  const [mouldFilter, setMouldFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [rankMetric, setRankMetric] = useState('goodQty');
  const [globalChartType, setGlobalChartType] = useState({ type: 'bar', seq: 0 });

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [rawReport, setRawReport] = useState(null);
  const [activeNav, setActiveNav] = useState('summary');
  const [inspectorState, setInspectorState] = useState(null);
  const [showCharts, setShowCharts] = useState(false);
  const [showTables, setShowTables] = useState(false);

  const navClickLockRef = useRef(false);
  const navLockTimerRef = useRef(null);
  const pendingScrollRef = useRef(null);

  useEffect(() => {
    let active = true;
    const params = {
      datePreset: dateFilter.datePreset || 'all',
      startDate: dateFilter.startDate || '',
      endDate: dateFilter.endDate || '',
      mode: modeFilter,
      mouldCode: mouldFilter,
      status: statusFilter,
      _v: Date.now(),
    };
    api
      .get('/reports/product-performance', { params })
      .then((res) => {
        if (!active) return;
        setErrorMsg('');
        setRawReport(res.data || {});
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err?.response?.data?.message || err?.message || 'Failed to load Mould & Bulk report.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dateFilter, modeFilter, mouldFilter, statusFilter]);

  useEffect(() => {
    const ids = NAV_SECTIONS.map((s) => s.id);
    const onScroll = () => {
      if (navClickLockRef.current) return;
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= 170) current = id;
      }
      setActiveNav(current);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (navLockTimerRef.current) clearTimeout(navLockTimerRef.current);
    };
  }, []);

  const scrollToSection = useCallback((id) => {
    setActiveNav(id);
    navClickLockRef.current = true;
    if (navLockTimerRef.current) clearTimeout(navLockTimerRef.current);
    navLockTimerRef.current = setTimeout(() => {
      navClickLockRef.current = false;
    }, 700);
    if (
      (id === 'mould-section' || id === 'bulk-section' || id === 'stick-pack-section' || id === 'runs-section') &&
      !showTables
    ) {
      pendingScrollRef.current = id;
      setShowTables(true);
      return;
    }
    if (id === 'charts-section' && !showCharts) {
      pendingScrollRef.current = id;
      setShowCharts(true);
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

  const report = useMemo(() => normalizeMouldBulkPayload(rawReport), [rawReport]);
  const {
    summary,
    mouldSummary,
    bulkSummary,
    topBulkProducts,
    bulkCategories,
    stickAndPackingMaterials,
    stickPackFormatMatrix,
    runs,
    charts,
    filterInfo,
    filterOptions,
  } = report;

  const mt = summary.mouldTotals;
  const bt = summary.bulkTotals;

  const rankedMoulds = useMemo(
    () => rankMouldsByMetric(mouldSummary, rankMetric),
    [mouldSummary, rankMetric]
  );

  const openMouldInspector = useCallback(
    (mouldRow) => {
      const sliced = sliceMouldDetailData(mouldRow, runs, stickPackFormatMatrix);
      if (sliced) setInspectorState(sliced);
    },
    [runs, stickPackFormatMatrix]
  );

  const openBulkInspector = useCallback(
    (bulkRow) => {
      const sliced = sliceBulkDetailData(bulkRow, runs, topBulkProducts, stickPackFormatMatrix);
      if (sliced) setInspectorState(sliced);
    },
    [runs, topBulkProducts, stickPackFormatMatrix]
  );

  const handleOpenBatch = useCallback(
    (batchId) => {
      setInspectorState(null);
      if (batchId) {
        navigate(`/production/standard?reportBatchId=${encodeURIComponent(batchId)}`);
      } else {
        navigate('/production/standard');
      }
    },
    [navigate]
  );

  const handleExportWorkbook = useCallback(() => {
    const sheets = buildMouldBulkExportSheets(report);
    const wb = XLSX.utils.book_new();
    for (const s of sheets) {
      const ws = XLSX.utils.json_to_sheet(s.rows.length ? s.rows : [{ Info: 'No data' }]);
      XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
    }
    XLSX.writeFile(wb, `Mould_Bulk_Production_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }, [report]);

  // Share percentages for Mould vs Bulk comparison bar
  const totalCostMixDenom = summary.combinedCost > 0 ? summary.combinedCost : 1;
  const mouldCostShare = ((mt.totalCost / totalCostMixDenom) * 100).toFixed(1);
  const bulkCostShare = ((bt.totalCost / totalCostMixDenom) * 100).toFixed(1);
  const totalLtrDenom = summary.combinedMixLtr > 0 ? summary.combinedMixLtr : 1;
  const mouldMixShare = ((mt.mixLtr / totalLtrDenom) * 100).toFixed(1);
  const bulkMixShare = ((bt.mixLtr / totalLtrDenom) * 100).toFixed(1);

  // =========================================================================
  // Table Column Definitions
  // =========================================================================
  const mouldColumns = useMemo(
    () => [
      {
        key: 'rank',
        header: 'Rank',
        sortable: true,
        sortValue: (r) => r.rank,
        render: (r) => (
          <span className={`inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
            r.rank === 1 && r.runsCount > 0
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
              : r.runsCount > 0
                ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                : 'bg-slate-100/60 text-slate-400 dark:bg-slate-800/50'
          }`}>
            #{r.rank}
          </span>
        ),
        exportValue: (r) => r.rank,
      },
      {
        key: 'mouldCode',
        header: 'Mould Code',
        sortable: true,
        nowrap: true,
        render: (r) => (
          <div>
            <span className="font-mono text-xs font-bold text-violet-700 dark:text-violet-300">{r.mouldCode}</span>
            <div className="text-[10px] text-slate-400">{r.mouldCategory}</div>
          </div>
        ),
        exportValue: (r) => r.mouldCode,
      },
      {
        key: 'mouldName',
        header: 'Mould Name & Spec',
        sortable: true,
        render: (r) => (
          <div className="min-w-[145px]">
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.mouldName}</div>
            <div className="text-[10px] text-slate-500">
              {r.capacityMl} ml × {r.cavities} cav = {r.nominalTrayMl} ml/tray · {r.setsInPlant} set(s)
            </div>
          </div>
        ),
        exportValue: (r) => `${r.mouldName} (${r.capacityMl}ml x ${r.cavities})`,
      },
      {
        key: 'runsCount',
        header: 'Runs / Trays',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.runsCount,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{r.runsCount} runs</div>
            <div className="text-[10px] text-slate-400">{r.batchesCount}B · {r.trays} trays</div>
          </div>
        ),
        exportValue: (r) => `${r.runsCount} runs / ${r.trays} trays`,
      },
      {
        key: 'mixUsedLtr',
        header: 'Mix & Waste',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.mixUsedLtr,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-blue-700 dark:text-blue-300">{fmtQty(r.mixUsedLtr)} L</div>
            <div className="text-[10px] text-slate-400">Waste: {fmtQty(r.wasteMl, 0)} ml ({fmtQty(r.wastePct, 1)}%)</div>
          </div>
        ),
        exportValue: (r) => r.mixUsedLtr,
      },
      {
        key: 'goodQty',
        header: 'Good Qty (pcs)',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.goodQty,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{fmtQty(r.goodQty, 0)} pcs</div>
            <div className="text-[10px] text-slate-400">Plan {fmtQty(r.plannedQty, 0)} · {fmtQty(r.efficiencyPct, 1)}%</div>
          </div>
        ),
        exportValue: (r) => r.goodQty,
      },
      {
        key: 'baseMixCost',
        header: 'Base + Flavour',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.baseMixCost + r.flavourCost,
        render: (r) => (
          <div>
            <div className="font-medium tabular-nums">{fmtInr(r.baseMixCost)}</div>
            <div className="text-[10px] text-slate-400">+Flav {fmtInr(r.flavourCost)}</div>
          </div>
        ),
        exportValue: (r) => r.baseMixCost + r.flavourCost,
      },
      {
        key: 'stickCost',
        header: 'Stick Qty & Cost',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.stickCost,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">{fmtInr(r.stickCost)}</div>
            <div className="text-[10px] text-slate-400">{fmtQty(r.stickQty, 0)} Nos ({fmtInr(r.stickCostPerPc)}/pc)</div>
          </div>
        ),
        exportValue: (r) => r.stickCost,
      },
      {
        key: 'packingCost',
        header: 'Packing Qty & Cost',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.packingCost,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-orange-700 dark:text-orange-300">{fmtInr(r.packingCost)}</div>
            <div className="text-[10px] text-slate-400">
              {fmtQty(r.packingQtyEntry, 0)} pcs ({fmtQty(r.packingQtyBase, 3)} kg)
            </div>
          </div>
        ),
        exportValue: (r) => r.packingCost,
      },
      {
        key: 'labourCost',
        header: 'Labour & EB',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.labourCost + r.ebCost,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.labourCost)}</div>
            <div className="text-[10px] text-slate-400">EB {fmtInr(r.ebCost)}</div>
          </div>
        ),
        exportValue: (r) => r.labourCost + r.ebCost,
      },
      {
        key: 'totalExclTax',
        header: 'Excl / GST / With Tax',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.totalWithTax,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{fmtInr(r.totalWithTax)}</div>
            <div className="text-[10px] text-slate-400">
              {fmtInr(r.totalExclTax)} + {fmtInr(r.matTax)}
            </div>
          </div>
        ),
        exportValue: (r) => r.totalWithTax,
      },
      {
        key: 'totalCost',
        header: 'Booked Cost & /pc',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.totalCost,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(r.totalCost)}</div>
            <div className="text-[10px] text-slate-500">
              {fmtInr(r.avgUnitCost)}/pc · {fmtInr(r.costPerLiterMix)}/L
            </div>
          </div>
        ),
        exportValue: (r) => r.totalCost,
      },
      {
        key: 'saleInclGst',
        header: 'Sale Value & Margin',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.saleInclGst,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{fmtInr(r.saleInclGst)}</div>
            <div className="text-[10px] text-slate-400">
              Margin {fmtQty(r.estMarginPct, 1)}% ({fmtSignedInr(r.estProfit)})
            </div>
          </div>
        ),
        exportValue: (r) => r.saleInclGst,
      },
    ],
    []
  );

  const bulkFormatColumns = useMemo(
    () => [
      {
        key: 'rank',
        header: 'Rank',
        sortable: true,
        render: (r) => (
          <span className="rounded-md bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300">
            #{r.rank}
          </span>
        ),
        exportValue: (r) => r.rank,
      },
      {
        key: 'bulkCode',
        header: 'Format Code',
        sortable: true,
        nowrap: true,
        render: (r) => <span className="font-mono text-xs font-bold text-cyan-700 dark:text-cyan-300">{r.bulkCode}</span>,
        exportValue: (r) => r.bulkCode,
      },
      {
        key: 'bulkName',
        header: 'Bulk Format & Pack Size',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.bulkName}</div>
            <div className="text-[10px] text-slate-500">Pack Ref: {r.packSizeMl} ml / {r.uom} · {r.packingMaterialsLabel}</div>
          </div>
        ),
        exportValue: (r) => r.bulkName,
      },
      {
        key: 'runsCount',
        header: 'Batches / SKUs',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{r.runsCount} runs</div>
            <div className="text-[10px] text-slate-400">{r.batchesCount}B · {r.productsCount} SKUs</div>
          </div>
        ),
        exportValue: (r) => r.runsCount,
      },
      {
        key: 'mixUsedLtr',
        header: 'Mix & Waste',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-blue-700 dark:text-blue-300">{fmtQty(r.mixUsedLtr)} L</div>
            <div className="text-[10px] text-slate-400">Waste {fmtQty(r.wasteMl, 0)} ml ({fmtQty(r.wastePct, 1)}%)</div>
          </div>
        ),
        exportValue: (r) => r.mixUsedLtr,
      },
      {
        key: 'goodQty',
        header: 'Output Qty',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {fmtQty(r.goodQty)} {r.uom}
          </div>
        ),
        exportValue: (r) => r.goodQty,
      },
      {
        key: 'baseMixCost',
        header: 'Base + Flavour',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.baseMixCost)}</div>
            <div className="text-[10px] text-slate-400">+Flav {fmtInr(r.flavourCost)}</div>
          </div>
        ),
        exportValue: (r) => r.baseMixCost + r.flavourCost,
      },
      {
        key: 'packingCost',
        header: 'Packing Box Qty & Cost',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-orange-700 dark:text-orange-300">{fmtInr(r.packingCost)}</div>
            <div className="text-[10px] text-slate-400">{fmtQty(r.packingQtyEntry)} units</div>
          </div>
        ),
        exportValue: (r) => r.packingCost,
      },
      {
        key: 'labourCost',
        header: 'Labour & EB',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.labourCost)}</div>
            <div className="text-[10px] text-slate-400">EB {fmtInr(r.ebCost)}</div>
          </div>
        ),
        exportValue: (r) => r.labourCost + r.ebCost,
      },
      {
        key: 'totalWithTax',
        header: 'Excl / GST / With Tax',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{fmtInr(r.totalWithTax)}</div>
            <div className="text-[10px] text-slate-400">{fmtInr(r.totalExclTax)} + {fmtInr(r.matTax)}</div>
          </div>
        ),
        exportValue: (r) => r.totalWithTax,
      },
      {
        key: 'totalCost',
        header: 'Booked Cost & Unit',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(r.totalCost)}</div>
            <div className="text-[10px] text-slate-500">{fmtInr(r.avgUnitCost)}/{r.uom} · {fmtInr(r.costPerLiterMix)}/L</div>
          </div>
        ),
        exportValue: (r) => r.totalCost,
      },
      {
        key: 'saleInclGst',
        header: 'Sale Value & Margin',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{fmtInr(r.saleInclGst)}</div>
            <div className="text-[10px] text-slate-400">Margin {fmtQty(r.estMarginPct, 1)}% ({fmtSignedInr(r.estProfit)})</div>
          </div>
        ),
        exportValue: (r) => r.saleInclGst,
      },
    ],
    []
  );

  const topBulkSkuColumns = useMemo(
    () => [
      {
        key: 'rank',
        header: 'Rank',
        sortable: true,
        render: (r) => <span className="font-mono text-[11px] font-bold text-cyan-700 dark:text-cyan-300">#{r.rank}</span>,
        exportValue: (r) => r.rank,
      },
      {
        key: 'code',
        header: 'SKU',
        sortable: true,
        nowrap: true,
        render: (r) => <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">{r.code}</span>,
        exportValue: (r) => r.code,
      },
      {
        key: 'name',
        header: 'Bulk Product Name',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.name}</div>
            <div className="text-[10px] text-slate-400">{r.category} · {r.bulkCode}</div>
          </div>
        ),
        exportValue: (r) => r.name,
      },
      {
        key: 'runsCount',
        header: 'Runs / Batches',
        align: 'right',
        sortable: true,
        render: (r) => (
          <span className="tabular-nums">{r.runsCount}R / {r.batchesCount}B</span>
        ),
        exportValue: (r) => r.runsCount,
      },
      {
        key: 'mixLtr',
        header: 'Mix (L)',
        align: 'right',
        sortable: true,
        render: (r) => <span className="tabular-nums text-blue-700 dark:text-blue-300">{fmtQty(r.mixLtr)} L</span>,
        exportValue: (r) => r.mixLtr,
      },
      {
        key: 'goodQty',
        header: 'Produced Qty',
        align: 'right',
        sortable: true,
        render: (r) => (
          <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {fmtQty(r.goodQty)} {r.uom}
          </span>
        ),
        exportValue: (r) => r.goodQty,
      },
      {
        key: 'baseMixCost',
        header: 'Base + Flavour',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.baseMixCost + r.flavourCost,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.baseMixCost)}</div>
            <div className="text-[10px] text-slate-400">+Flav {fmtInr(r.flavourCost)}</div>
          </div>
        ),
        exportValue: (r) => r.baseMixCost + r.flavourCost,
      },
      {
        key: 'packingCost',
        header: 'Box / Pack Cost',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums text-orange-700 dark:text-orange-300">{fmtInr(r.packingCost)}</div>
            <div className="text-[10px] text-slate-400">{fmtQty(r.packingQty)} {r.uom}</div>
          </div>
        ),
        exportValue: (r) => r.packingCost,
      },
      {
        key: 'totalCost',
        header: 'Total & Unit Cost',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(r.totalCost)}</div>
            <div className="text-[10px] text-slate-400">{fmtInr(r.unitCost)}/{r.uom}</div>
          </div>
        ),
        exportValue: (r) => r.totalCost,
      },
      {
        key: 'saleInclGst',
        header: 'Sale Value & Margin',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{fmtInr(r.saleInclGst)}</div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400">{fmtQty(r.estMarginPct, 1)}% ({fmtSignedInr(r.estProfit)})</div>
          </div>
        ),
        exportValue: (r) => r.saleInclGst,
      },
      {
        key: 'lotRemainingQty',
        header: 'Stock Left',
        align: 'right',
        sortable: true,
        render: (r) => <span className="tabular-nums text-slate-600 dark:text-slate-300">{fmtQty(r.lotRemainingQty)}</span>,
        exportValue: (r) => r.lotRemainingQty,
      },
    ],
    []
  );

  const stickPackMaterialColumns = useMemo(
    () => [
      {
        key: 'rmCode',
        header: 'RM Code',
        sortable: true,
        nowrap: true,
        render: (r) => <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">{r.rmCode}</span>,
        exportValue: (r) => r.rmCode,
      },
      {
        key: 'rmName',
        header: 'Raw Material & Category',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{r.rmName}</div>
            <div className="text-[10px] text-slate-400">{r.rmCategory} · Factor {r.conversionFactor}</div>
          </div>
        ),
        exportValue: (r) => r.rmName,
      },
      {
        key: 'roleType',
        header: 'Role',
        sortable: true,
        render: (r) => (
          <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
            r.roleType === 'STICK'
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              : 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
          }`}>
            {r.roleType}
          </span>
        ),
        exportValue: (r) => r.roleType,
      },
      {
        key: 'entryQty',
        header: 'Entry Qty',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums">{fmtQty(r.entryQty)} {r.entryUom}</div>
            <div className="text-[10px] text-slate-400">{r.runsCount} runs</div>
          </div>
        ),
        exportValue: (r) => r.entryQty,
      },
      {
        key: 'baseQty',
        header: 'Stock Base Qty',
        align: 'right',
        sortable: true,
        render: (r) => (
          <span className="tabular-nums font-medium text-slate-700 dark:text-slate-300">
            {fmtQty(r.baseQty, 4)} {r.baseUom}
          </span>
        ),
        exportValue: (r) => r.baseQty,
      },
      {
        key: 'outputQtyProduced',
        header: 'Yield vs Variance',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtQty(r.outputQtyProduced)} produced</div>
            <div className={`text-[10px] ${Math.abs(r.varianceQty) < 0.01 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              Diff: {r.varianceQty >= 0 ? `+${fmtQty(r.varianceQty)}` : fmtQty(r.varianceQty)}
            </div>
          </div>
        ),
        exportValue: (r) => r.varianceQty,
      },
      {
        key: 'avgUnitRateEntry',
        header: 'Avg Rate',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.avgUnitRateEntry)}/{r.entryUom}</div>
            <div className="text-[10px] text-slate-400">{fmtInr(r.avgUnitRateBase)}/{r.baseUom}</div>
          </div>
        ),
        exportValue: (r) => r.avgUnitRateEntry,
      },
      {
        key: 'exclTax',
        header: 'Excl / GST / With Tax',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.withTax,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{fmtInr(r.withTax)}</div>
            <div className="text-[10px] text-slate-400">{fmtInr(r.exclTax)} + {fmtInr(r.tax)}</div>
          </div>
        ),
        exportValue: (r) => r.withTax,
      },
      {
        key: 'bookedCost',
        header: 'Booked Charge',
        align: 'right',
        sortable: true,
        render: (r) => <span className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(r.bookedCost)}</span>,
        exportValue: (r) => r.bookedCost,
      },
      {
        key: 'formatsUsed',
        header: 'Formats & Lots',
        sortable: true,
        render: (r) => (
          <div className="max-w-[190px]">
            <div className="truncate font-semibold text-slate-800 dark:text-slate-200">{r.formatsUsed || '—'}</div>
            <div className="truncate text-[10px] text-slate-400">{r.lotsUsed || '—'}</div>
          </div>
        ),
        exportValue: (r) => `${r.formatsUsed} (${r.lotsUsed})`,
      },
    ],
    []
  );

  const stickPackMatrixColumns = useMemo(
    () => [
      {
        key: 'formatKey',
        header: 'Format / Mould',
        sortable: true,
        nowrap: true,
        render: (r) => (
          <span className={`font-mono text-xs font-bold ${r.isMould ? 'text-violet-700 dark:text-violet-300' : 'text-cyan-700 dark:text-cyan-300'}`}>
            {r.formatKey}
          </span>
        ),
        exportValue: (r) => r.formatKey,
      },
      {
        key: 'roleType',
        header: 'Role',
        sortable: true,
        render: (r) => (
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
            r.roleType === 'STICK'
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
              : 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
          }`}>
            {r.roleType}
          </span>
        ),
        exportValue: (r) => r.roleType,
      },
      {
        key: 'rmName',
        header: 'Material',
        sortable: true,
        render: (r) => (
          <div>
            <span className="font-mono text-[10px] text-slate-400">{r.rmCode}</span>{' '}
            <span className="font-medium text-slate-900 dark:text-slate-100">{r.rmName}</span>
          </div>
        ),
        exportValue: (r) => `${r.rmCode} ${r.rmName}`,
      },
      {
        key: 'runsCount',
        header: 'Runs',
        align: 'right',
        sortable: true,
        render: (r) => <span className="tabular-nums">{r.runsCount}</span>,
        exportValue: (r) => r.runsCount,
      },
      {
        key: 'entryQty',
        header: 'Consumed Qty',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{fmtQty(r.entryQty)} {r.entryUom}</div>
            <div className="text-[10px] text-slate-400">{fmtQty(r.baseQty, 4)} {r.baseUom}</div>
          </div>
        ),
        exportValue: (r) => r.entryQty,
      },
      {
        key: 'outputQty',
        header: 'Output Qty',
        align: 'right',
        sortable: true,
        render: (r) => <span className="tabular-nums text-emerald-700 dark:text-emerald-400">{fmtQty(r.outputQty)}</span>,
        exportValue: (r) => r.outputQty,
      },
      {
        key: 'withTax',
        header: 'Excl + GST',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.withTax)}</div>
            <div className="text-[10px] text-slate-400">{fmtInr(r.exclTax)} + {fmtInr(r.tax)}</div>
          </div>
        ),
        exportValue: (r) => r.withTax,
      },
      {
        key: 'bookedCost',
        header: 'Booked Cost',
        align: 'right',
        sortable: true,
        render: (r) => <span className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(r.bookedCost)}</span>,
        exportValue: (r) => r.bookedCost,
      },
    ],
    []
  );

  const runLedgerColumns = useMemo(
    () => [
      {
        key: 'productionDate',
        header: 'Date / Batch',
        sortable: true,
        nowrap: true,
        render: (r) => (
          <div>
            <div className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">{r.referenceNo}</div>
            <div className="text-[10px] text-slate-400">{r.productionDate} · Day {r.dayNo}</div>
          </div>
        ),
        exportValue: (r) => `${r.productionDate} ${r.referenceNo}`,
      },
      {
        key: 'mode',
        header: 'Mode & Format',
        sortable: true,
        render: (r) => (
          <div>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
              r.isMould
                ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300'
            }`}>
              {r.mouldCode}
            </span>
            <div className="text-[10px] text-slate-400">{r.isMould ? `${r.trays} trays` : 'Bulk Container'}</div>
          </div>
        ),
        exportValue: (r) => r.mouldCode,
      },
      {
        key: 'productName',
        header: 'Finished Product',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              <span className="font-mono text-[10px] text-slate-400">{r.productCode}</span> {r.productName}
            </div>
            <div className="text-[10px] text-slate-400">{r.category} · {r.productBatchNo}</div>
          </div>
        ),
        exportValue: (r) => `${r.productCode} ${r.productName}`,
      },
      {
        key: 'mixLtr',
        header: 'Mix & Yield',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.goodQty,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{fmtQty(r.goodQty)} {r.uom}</div>
            <div className="text-[10px] text-slate-400">{fmtQty(r.mixLtr)} L · waste {fmtQty(r.wasteMl, 0)} ml</div>
          </div>
        ),
        exportValue: (r) => r.goodQty,
      },
      {
        key: 'baseMixCost',
        header: 'Base + Flavour',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.baseMixCost + r.flavourCost,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.baseMixCost)}</div>
            <div className="text-[10px] text-slate-400">+Flav {fmtInr(r.flavourCost)}</div>
          </div>
        ),
        exportValue: (r) => r.baseMixCost + r.flavourCost,
      },
      {
        key: 'stickCost',
        header: 'Stick + Pack',
        align: 'right',
        sortable: true,
        sortValue: (r) => r.stickCost + r.packingCost,
        render: (r) => (
          <div>
            <div className="tabular-nums text-amber-700 dark:text-amber-300">
              {fmtInr(r.stickCost + r.packingCost)}
            </div>
            <div className="text-[10px] text-slate-400">
              {r.isMould ? `${fmtQty(r.stickQty, 0)}S · ` : ''}{fmtQty(r.packingQtyEntry)}P
            </div>
          </div>
        ),
        exportValue: (r) => r.stickCost + r.packingCost,
      },
      {
        key: 'labourCost',
        header: 'Labour & EB',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="tabular-nums">{fmtInr(r.labourCost)}</div>
            <div className="text-[10px] text-slate-400">EB {fmtInr(r.ebCost)}</div>
          </div>
        ),
        exportValue: (r) => r.labourCost + r.ebCost,
      },
      {
        key: 'totalCost',
        header: 'Total & Unit',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(r.totalCost)}</div>
            <div className="text-[10px] text-slate-400">{fmtInr(r.unitCost)}/{r.uom}</div>
          </div>
        ),
        exportValue: (r) => r.totalCost,
      },
      {
        key: 'saleInclGst',
        header: 'Sale Value',
        align: 'right',
        sortable: true,
        render: (r) => (
          <div>
            <div className="font-semibold tabular-nums">{fmtInr(r.saleInclGst)}</div>
            <div className="text-[10px] text-emerald-600 dark:text-emerald-400">{fmtQty(r.estMarginPct, 1)}% margin</div>
          </div>
        ),
        exportValue: (r) => r.saleInclGst,
      },
    ],
    []
  );

  // Loading Skeleton
  if (loading && !rawReport) {
    return (
      <div className="w-full max-w-full space-y-3 p-3 sm:p-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div id="top" className="w-full max-w-full space-y-3 overflow-x-clip px-2 py-2.5 sm:px-3 lg:px-4">
      {/* =====================================================================
          HERO HEADER & LIVE FILTER TOOLBAR
      ====================================================================== */}
      <header className="rounded-2xl border border-slate-200/90 bg-gradient-to-br from-white via-slate-50/80 to-violet-50/40 p-3 shadow-xs dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-violet-950/20">
        <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-950/70 dark:text-violet-300">
                <Boxes className="h-3 w-3" /> {companyName}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-cyan-100 px-2 py-0.5 text-[10px] font-bold text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300">
                <Package className="h-3 w-3" /> {filterInfo.label}
              </span>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {summary.batchesCount} Batches · {summary.totalRuns} Runs · {fmtQty(summary.combinedMixLtr)} L Mix
              </span>
            </div>
            <h1 className="mt-1 text-base font-extrabold tracking-tight text-slate-900 sm:text-lg dark:text-white">
              Mould & Bulk Production Cost, Yield, Stick & Packing Audit
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Complete production costing split between Mould stick lines (cavities, trays, wooden sticks & roll packing) and Bulk gallon/liter pours, including GST tax breakdown and top rankings.
            </p>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <DateRangeFilter
              value={dateFilter}
              onChange={(next) => setDateFilter(next)}
            />

            {/* Mode Switcher */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              {[
                { id: 'ALL', label: 'All Lines' },
                { id: 'MOULD', label: 'Moulds' },
                { id: 'BULK', label: 'Bulk' },
              ].map((mOpt) => (
                <button
                  key={mOpt.id}
                  type="button"
                  onClick={() => setModeFilter(mOpt.id)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                    modeFilter === mOpt.id
                      ? 'bg-slate-900 text-white dark:bg-violet-600 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {mOpt.label}
                </button>
              ))}
            </div>

            {/* Specific Mould Filter */}
            <SearchableSelect
              value={mouldFilter}
              onChange={(e) => setMouldFilter(e.target.value)}
              aria-label="Filter by mould code"
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="ALL">All Moulds</option>
              {filterOptions.mouldCodes.map((code) => (
                <option key={code} value={code}>{code}</option>
              ))}
            </SearchableSelect>

            {/* Status Filter */}
            <SearchableSelect
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by batch status"
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="ALL">All Statuses</option>
              {filterOptions.statuses.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </SearchableSelect>

            <button
              type="button"
              onClick={handleExportWorkbook}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Export Excel (7 Sheets)</span>
            </button>
          </div>
        </div>
      </header>

      {errorMsg ? (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      {/* =====================================================================
          STICKY SECTION NAVIGATION + GLOBAL CHART TYPE SWITCH
      ====================================================================== */}
      <nav
        aria-label="Report section navigation"
        className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-2 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="flex flex-wrap items-center gap-1">
          {NAV_SECTIONS.map((s) => {
            const active = activeNav === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => scrollToSection(s.id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  active ? s.activeCls : s.pillCls
                }`}
              >
                {s.label}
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

      {/* =====================================================================
          SECTION 1: EXECUTIVE KPI SUMMARY & MOULD VS BULK SPLIT
      ====================================================================== */}
      <section id="summary" className="scroll-mt-20 space-y-2.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          <TaxBreakdownKpiCard
            title="Combined Mould + Bulk Cost"
            primaryValue={fmtInr(summary.combinedCost)}
            primaryLabel="Booked Production Cost (Post-Evap Absorbed)"
            subText={`${summary.totalRuns} Runs · ${fmtQty(summary.combinedMixLtr)} L · Conv ${fmtInr(summary.combinedConvCost)}`}
            exclTax={summary.combinedExclTax}
            taxAmt={summary.combinedTax}
            withTax={summary.combinedWithTax}
            fmtInrFn={fmtInr}
            tone="blue"
            icon={Factory}
            onClick={() => scrollToSection('runs-section')}
            redirectLabel="Run Ledger"
          />

          <TaxBreakdownKpiCard
            title="Mould Production Lines"
            primaryValue={`${fmtQty(mt.goodQty, 0)} pcs`}
            primaryLabel={`${mt.count}/${mt.masterCount} Active Moulds · ${mt.runs} Runs · ${mt.trays} Trays`}
            subText={`Booked: ${fmtInr(mt.totalCost)} (${fmtInr(mt.avgUnitCost)}/pc) · ${fmtQty(mt.mixLtr)} L`}
            exclTax={mt.totalExclTax}
            taxAmt={mt.matTax}
            withTax={mt.totalWithTax}
            fmtInrFn={fmtInr}
            tone="indigo"
            icon={Boxes}
            onClick={() => scrollToSection('mould-section')}
            redirectLabel="Mould Report"
          />

          <TaxBreakdownKpiCard
            title="Bulk Production Lines"
            primaryValue={`${fmtQty(bt.goodQty)} units`}
            primaryLabel={`${bt.count} Container Formats · ${bt.runs} Runs`}
            subText={`Booked: ${fmtInr(bt.totalCost)} (${fmtInr(bt.avgUnitCost)}/unit) · ${fmtQty(bt.mixLtr)} L`}
            exclTax={bt.totalExclTax}
            taxAmt={bt.matTax}
            withTax={bt.totalWithTax}
            fmtInrFn={fmtInr}
            tone="emerald"
            icon={Package}
            onClick={() => scrollToSection('bulk-section')}
            redirectLabel="Bulk Report"
          />

          <TaxBreakdownKpiCard
            title="Stick & Packing Charges"
            primaryValue={fmtInr(summary.combinedStickAndPackCost)}
            primaryLabel={`Sticks: ${fmtInr(summary.combinedStickCost)} · Packing: ${fmtInr(summary.combinedPackingCost)}`}
            subText={`${fmtQty(summary.combinedStickQty, 0)} Sticks · ${fmtQty(summary.combinedPackingQtyEntry)} Pack units`}
            fmtInrFn={fmtInr}
            tone="orange"
            icon={Tag}
            onClick={() => scrollToSection('stick-pack-section')}
            redirectLabel="Stick & Pack"
            extraItems={[
              { label: 'Mould Sticks (Nos)', value: `${fmtQty(mt.stickQty, 0)} (${fmtInr(mt.stickCost)})`, valueCls: 'text-amber-700 dark:text-amber-300' },
              { label: 'Mould Roll Packing', value: `${fmtQty(mt.packingQtyEntry, 0)} pcs (${fmtQty(mt.packingQtyBase, 3)} kg)`, valueCls: 'text-orange-700 dark:text-orange-300' },
              { label: 'Bulk Boxes (Gallon)', value: `${fmtQty(bt.packingQtyEntry)} (${fmtInr(bt.packingCost)})` },
            ]}
          />

          <TaxBreakdownKpiCard
            title="Output Value & Est. Margin"
            primaryValue={fmtInr(summary.combinedSaleInclGst)}
            primaryLabel={`Excl GST: ${fmtInr(summary.combinedSaleExclGst)} · GST: ${fmtInr(summary.combinedSaleTax)}`}
            subText={`Est. Profit: ${fmtSignedInr(summary.combinedEstProfit)} (${fmtQty(summary.combinedMarginPct, 1)}% margin)`}
            fmtInrFn={fmtInr}
            tone="rose"
            icon={TrendingUp}
            onClick={() => scrollToSection('charts-section')}
            redirectLabel="Charts"
            extraItems={[
              { label: 'Mould Sale Incl GST', value: fmtInr(mt.saleInclGst), valueCls: 'text-violet-700 dark:text-violet-300' },
              { label: 'Bulk Sale Incl GST', value: fmtInr(bt.saleInclGst), valueCls: 'text-cyan-700 dark:text-cyan-300' },
              { label: 'Est. Margin %', value: `${fmtQty(summary.combinedMarginPct, 1)}%`, valueCls: 'text-emerald-700 dark:text-emerald-400' },
            ]}
          />
        </div>

        {/* Mould vs Bulk Cost & Volume Split Bar */}
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
              <span>Mould vs Bulk Cost Share ({fmtInr(summary.combinedCost)})</span>
              <span className="text-[11px] font-medium text-slate-500">
                Mould {mouldCostShare}% · Bulk {bulkCostShare}%
              </span>
            </div>
            <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div style={{ width: `${mouldCostShare}%` }} className="bg-violet-600 transition-all" title={`Mould: ${fmtInr(mt.totalCost)}`} />
              <div style={{ width: `${bulkCostShare}%` }} className="bg-cyan-500 transition-all" title={`Bulk: ${fmtInr(bt.totalCost)}`} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span><strong className="text-violet-700 dark:text-violet-300">Mould:</strong> {fmtInr(mt.totalCost)} (Base {fmtInr(mt.baseMixCost)} + Flav {fmtInr(mt.flavourCost)} + Stick/Pack {fmtInr(mt.stickAndPackCost)} + Labour {fmtInr(mt.labourCost)})</span>
              <span><strong className="text-cyan-700 dark:text-cyan-300">Bulk:</strong> {fmtInr(bt.totalCost)} (Base {fmtInr(bt.baseMixCost)} + Flav {fmtInr(bt.flavourCost)} + Pack {fmtInr(bt.packingCost)} + Labour/EB {fmtInr(bt.labourCost + bt.ebCost)})</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
              <span>Mould vs Bulk Mix Volume Split ({fmtQty(summary.combinedMixLtr)} L Post-Evap)</span>
              <span className="text-[11px] font-medium text-slate-500">
                Mould {mouldMixShare}% · Bulk {bulkMixShare}%
              </span>
            </div>
            <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div style={{ width: `${mouldMixShare}%` }} className="bg-amber-500 transition-all" title={`Mould Mix: ${fmtQty(mt.mixLtr)} L`} />
              <div style={{ width: `${bulkMixShare}%` }} className="bg-emerald-500 transition-all" title={`Bulk Mix: ${fmtQty(bt.mixLtr)} L`} />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span><strong className="text-amber-600 dark:text-amber-300">Mould Mix:</strong> {fmtQty(mt.mixLtr)} L ({fmtQty(mt.wasteMl, 0)} ml waste · {fmtQty(mt.goodQty, 0)} pcs)</span>
              <span><strong className="text-emerald-600 dark:text-emerald-400">Bulk Mix:</strong> {fmtQty(bt.mixLtr)} L ({fmtQty(bt.wasteMl, 0)} ml waste · {fmtQty(bt.goodQty)} units)</span>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 2: OVERALL TOP USED MOULDS & TOP BULK RANKINGS
      ====================================================================== */}
      <section id="rankings-section" className="scroll-mt-20">
        <AuditSectionCard
          title="Overall Top Used Moulds & Top Bulk Rankings"
          subtitle="Click any Mould or Bulk format card below to open full Cost, Stick & Packing, Product & Batch drill-down."
          icon={Trophy}
          badge={`${mt.count} Active Moulds · ${topBulkProducts.length} Bulk SKUs`}
          onBackToTop={() => scrollToSection('top')}
          headerRight={
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] font-semibold text-slate-400">Rank Moulds by:</span>
              {RANK_METRICS.map((rmOpt) => (
                <button
                  key={rmOpt.id}
                  type="button"
                  onClick={() => setRankMetric(rmOpt.id)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                    rankMetric === rmOpt.id
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {rmOpt.label}
                </button>
              ))}
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
            {/* Top Used Moulds Leaderboard */}
            <div className="space-y-2 xl:col-span-6">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                <span className="flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-amber-500" />
                  Overall Top Used Moulds ({rankedMoulds.length})
                </span>
                <span className="text-[10px] font-normal text-slate-500">Includes active & standby master moulds</span>
              </div>

              <div className="space-y-2">
                {rankedMoulds.map((m) => {
                  const metricVal = toNum(m[rankMetric]);
                  const maxMetricVal = Math.max(1, toNum(rankedMoulds[0]?.[rankMetric], 1));
                  const barPct = m.runsCount > 0 ? Math.min(100, Math.round((metricVal / maxMetricVal) * 100)) : 0;
                  return (
                    <button
                      key={m.mouldCode}
                      type="button"
                      onClick={() => openMouldInspector(m)}
                      className={`w-full rounded-xl border p-2.5 text-left transition-all hover:border-violet-400 hover:shadow-xs dark:hover:border-violet-500 ${
                        m.runsCount > 0
                          ? 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/60'
                          : 'border-dashed border-slate-200 bg-slate-50/30 opacity-65 dark:border-slate-800 dark:bg-slate-900/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                              m.dynamicRank === 1 && m.runsCount > 0
                                ? 'bg-amber-500 text-white'
                                : m.dynamicRank === 2 && m.runsCount > 0
                                  ? 'bg-slate-700 text-white'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}>
                              #{m.dynamicRank}
                            </span>
                            <span className="font-mono text-xs font-bold text-violet-700 dark:text-violet-300">{m.mouldCode}</span>
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{m.mouldName}</span>
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-500 border border-slate-200 dark:bg-slate-900 dark:border-slate-700">
                              {m.capacityMl} ml × {m.cavities}c
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400">
                            <span>{m.runsCount} runs · {m.trays} trays</span>
                            <span>Mix: <strong className="text-slate-700 dark:text-slate-200">{fmtQty(m.mixUsedLtr)} L</strong></span>
                            <span>Stick: <strong className="text-amber-700 dark:text-amber-300">{fmtInr(m.stickCost)}</strong></span>
                            <span>Pack: <strong className="text-orange-700 dark:text-orange-300">{fmtInr(m.packingCost)}</strong></span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {fmtQty(m.goodQty, 0)} pcs
                          </div>
                          <div className="text-[11px] font-bold tabular-nums text-blue-700 dark:text-blue-300">
                            {fmtInr(m.totalCost)} <span className="text-[10px] font-normal text-slate-400">({fmtInr(m.avgUnitCost)}/pc)</span>
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div style={{ width: `${barPct}%` }} className="h-full rounded-full bg-gradient-to-r from-violet-600 to-amber-500 transition-all" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Top Bulk Format + Top 5 Bulk SKUs Leaderboard */}
            <div className="space-y-2.5 xl:col-span-6">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                <span className="flex items-center gap-1.5">
                  <Flame className="h-3.5 w-3.5 text-cyan-600" />
                  Top Bulk Formats & Leading Bulk Products
                </span>
                <span className="text-[10px] font-normal text-slate-500">{bulkSummary.length} Container Lines</span>
              </div>

              {/* Bulk Format Cards */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {bulkSummary.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => openBulkInspector(b)}
                    className="rounded-xl border border-cyan-200/80 bg-cyan-50/40 p-2.5 text-left transition-all hover:border-cyan-500 dark:border-cyan-900/60 dark:bg-cyan-950/20"
                  >
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-cyan-700 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                        #{b.rank} {b.bulkCode}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500">{b.runsCount} runs · {b.productsCount} SKUs</span>
                    </div>
                    <div className="mt-1 text-xs font-bold text-slate-900 dark:text-slate-100">{b.bulkName}</div>
                    <div className="mt-1.5 grid grid-cols-2 gap-1 text-[10.5px]">
                      <div>Yield: <strong className="text-emerald-700 dark:text-emerald-400">{fmtQty(b.goodQty)} {b.uom}</strong></div>
                      <div className="text-right">Mix: <strong>{fmtQty(b.mixUsedLtr)} L</strong></div>
                      <div>Pack: <strong className="text-orange-700 dark:text-orange-300">{fmtInr(b.packingCost)}</strong></div>
                      <div className="text-right">Cost: <strong className="text-blue-700 dark:text-blue-300">{fmtInr(b.totalCost)}</strong></div>
                    </div>
                  </button>
                ))}
              </div>

              {/* Top 5 Bulk Products Leaderboard */}
              <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  <span>Top 5 Bulk Products by Output Quantity</span>
                  <button
                    type="button"
                    onClick={() => scrollToSection('bulk-section')}
                    className="text-[10px] font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
                  >
                    See all {topBulkProducts.length} SKUs ↓
                  </button>
                </div>
                <div className="space-y-1.5">
                  {topBulkProducts.slice(0, 5).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-white px-2.5 py-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <span className="mr-1.5 font-mono text-[10px] font-bold text-cyan-600">#{p.rank}</span>
                        <span className="font-mono text-[10px] text-slate-400">{p.code}</span>{' '}
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</span>
                        <span className="ml-1.5 text-[10px] text-slate-400">({p.category})</span>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{fmtQty(p.goodQty)} {p.uom}</span>
                        <span className="ml-2 font-semibold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(p.totalCost)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </AuditSectionCard>
      </section>

      {/* =====================================================================
          SECTION 3: MOULD-WISE COST & QUANTITY REPORT (CLEAN MOULD GRAIN)
      ====================================================================== */}
      {showTables ? (
        <>
          <section id="mould-section" className="scroll-mt-20">
        <AuditSectionCard
          title="Mould-Wise Production Cost & Quantity Report"
          subtitle={`Pure mould-level costing (${mt.runs} runs · ${mt.trays} trays · ${fmtQty(mt.mixLtr)} L · ${fmtQty(mt.goodQty, 0)} pcs · Booked ${fmtInr(mt.totalCost)} · Stick ${fmtInr(mt.stickCost)} · Pack ${fmtInr(mt.packingCost)}). Click any mould row to view its products & batches.`}
          icon={Boxes}
          badge={`${mouldSummary.length} Moulds`}
          onBackToTop={() => scrollToSection('top')}
        >
          <ReportDataTable
            rows={mouldSummary}
            columns={mouldColumns}
            searchFields={['mouldCode', 'mouldName', 'mouldCategory', 'machineType']}
            searchPlaceholder="Search mould code (SG-8112, SG-3006...), name..."
            stickyFirstCol
            dimRowPredicate={(r) => r.runsCount === 0}
            initialSortKey="rank"
            initialSortDir="asc"
            defaultPageSize={15}
            csvFileName="mould-wise-cost-report.csv"
            onRowClick={openMouldInspector}
          />
        </AuditSectionCard>
      </section>

      {/* =====================================================================
          SECTION 4: BULK-WISE COST & QUANTITY REPORT
      ====================================================================== */}
      <section id="bulk-section" className="scroll-mt-20 space-y-3">
        <AuditSectionCard
          title="Bulk-Wise Production Cost & Quantity Report"
          subtitle={`Bulk Gallon & Direct Liter pours (${bt.runs} runs · ${fmtQty(bt.mixLtr)} L · ${fmtQty(bt.goodQty)} output units · Booked ${fmtInr(bt.totalCost)} · Box Pack ${fmtInr(bt.packingCost)}). Click a container row to inspect runs.`}
          icon={Package}
          badge={`${bulkSummary.length} Bulk Formats · ${topBulkProducts.length} SKUs`}
          onBackToTop={() => scrollToSection('top')}
        >
          <div className="space-y-4">
            <ReportDataTable
              rows={bulkSummary}
              columns={bulkFormatColumns}
              searchFields={['bulkCode', 'bulkName', 'uom']}
              searchPlaceholder="Search bulk container format..."
              initialSortKey="rank"
              initialSortDir="asc"
              defaultPageSize={15}
              csvFileName="bulk-container-summary.csv"
              onRowClick={openBulkInspector}
            />

            {/* Bulk Category Chips Strip */}
            {bulkCategories.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {bulkCategories.map((bc) => (
                  <div
                    key={bc.id}
                    className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{bc.category}</span>
                      <span className="rounded bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300">
                        {bc.skusCount} SKUs · {bc.runsCount} runs
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between text-xs">
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">{fmtQty(bc.goodQty)} units ({fmtQty(bc.mixLtr)} L)</span>
                      <span className="font-bold text-blue-700 dark:text-blue-300">{fmtInr(bc.totalCost)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500">
                      <span>Pack: {fmtInr(bc.packingCost)} · Avg {fmtInr(bc.unitCost)}</span>
                      <span>Margin: {fmtQty(bc.estMarginPct, 1)}%</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Full Top Bulk Products Ranking Table */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                <Layers className="h-3.5 w-3.5 text-cyan-600" />
                Top Bulk Products Cost & Quantity Ledger ({topBulkProducts.length} SKUs)
              </h3>
              <ReportDataTable
                rows={topBulkProducts}
                columns={topBulkSkuColumns}
                searchFields={['code', 'name', 'category', 'bulkCode']}
                searchPlaceholder="Search bulk product SKU, name, category..."
                stickyFirstCol
                initialSortKey="rank"
                initialSortDir="asc"
                defaultPageSize={15}
                csvFileName="top-bulk-products-report.csv"
              />
            </div>
          </div>
        </AuditSectionCard>
      </section>

      {/* =====================================================================
          SECTION 5: STICK & PACKING CHARGES AND QUANTITY USED AUDIT
      ====================================================================== */}
      <section id="stick-pack-section" className="scroll-mt-20">
        <AuditSectionCard
          title="Stick & Packing Charges and Quantity Used Audit"
          subtitle={`Total Stick & Packing Charge: ${fmtInr(summary.combinedStickAndPackCost)} (Wooden Sticks ${fmtInr(summary.combinedStickCost)} for ${fmtQty(summary.combinedStickQty, 0)} Nos + Packing Rolls/Boxes ${fmtInr(summary.combinedPackingCost)}). Packing roll entry qty vs normalized stock kg shown cleanly.`}
          icon={Tag}
          badge={`${stickAndPackingMaterials.length} Materials`}
          onBackToTop={() => scrollToSection('top')}
        >
          <div className="space-y-4">
            {/* Material-Level Table */}
            <ReportDataTable
              rows={stickAndPackingMaterials}
              columns={stickPackMaterialColumns}
              searchFields={['rmCode', 'rmName', 'roleType', 'formatsUsed', 'lotsUsed']}
              searchPlaceholder="Search RM code (RM-00119, RM-00156...), name, format..."
              initialSortKey="bookedCost"
              initialSortDir="desc"
              defaultPageSize={15}
              csvFileName="stick-packing-materials-audit.csv"
            />

            {/* Per-Format Matrix */}
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                <Scale className="h-3.5 w-3.5 text-orange-600" />
                Mould & Bulk Format Stick/Packing Cost Matrix (Click row to inspect Format)
              </h3>
              <ReportDataTable
                rows={stickPackFormatMatrix}
                columns={stickPackMatrixColumns}
                searchFields={['formatKey', 'formatLabel', 'rmCode', 'rmName', 'roleType']}
                searchPlaceholder="Search format (SG-8112, BULK-GALLON...), RM..."
                initialSortKey="bookedCost"
                initialSortDir="desc"
                defaultPageSize={15}
                csvFileName="stick-packing-format-matrix.csv"
                onRowClick={(row) => {
                  if (row.isMould) {
                    const target = mouldSummary.find((m) => m.mouldCode === row.formatKey);
                    if (target) openMouldInspector(target);
                  } else {
                    const target = bulkSummary.find((b) => b.id === row.formatKey);
                    if (target) openBulkInspector(target);
                  }
                }}
              />
            </div>
          </div>
        </AuditSectionCard>
      </section>

      {/* =====================================================================
          SECTION 6: COMPLETE MOULD VS BULK PRODUCTION RUN LEDGER
      ====================================================================== */}
      <section id="runs-section" className="scroll-mt-20">
        <AuditSectionCard
          title="Complete Mould vs Bulk Production Run Ledger"
          subtitle={`All ${runs.length} filtered day-output production runs across ${summary.batchesCount} batches. Click any run to open the full Batch Clean Sheet.`}
          icon={Factory}
          badge={`${runs.length} Runs`}
          onBackToTop={() => scrollToSection('top')}
        >
          <ReportDataTable
            rows={runs}
            columns={runLedgerColumns}
            searchFields={['referenceNo', 'productCode', 'productName', 'mouldCode', 'category', 'productBatchNo']}
            searchPlaceholder="Search batch, product code, flavour, mould, bulk..."
            filters={[
              {
                key: 'mode',
                label: 'Mode',
                options: ['MOULD', 'BULK'],
                getValue: (r) => r.mode,
              },
              {
                key: 'format',
                label: 'Format',
                options: [...new Set(runs.map((r) => r.mouldCode).filter(Boolean))],
                getValue: (r) => r.mouldCode,
              },
            ]}
            initialSortKey="productionDate"
            initialSortDir="desc"
            defaultPageSize={15}
            csvFileName="mould-bulk-production-runs.csv"
            onRowClick={(r) => handleOpenBatch(r.batchId)}
          />
        </AuditSectionCard>
      </section>
        </>
      ) : null}

      {/* =====================================================================
          SECTION 7: 8 INTERACTIVE MULTI-TYPE COMPARISON CHARTS
      ====================================================================== */}
      {showCharts ? (
        <section id="charts-section" className="scroll-mt-20">
          <AuditSectionCard
            title="Interactive Mould & Bulk Comparison Charts (8 Views)"
            subtitle="Toggle each card independently or switch all 8 charts together (Bar, Stacked, Combo, Line, Area, Pie, Radar, Data). Click data points on Mould/Bulk charts to inspect."
            icon={BarChart3}
            badge="8 Charts"
            onBackToTop={() => scrollToSection('top')}
            headerRight={
              <div className="flex flex-wrap items-center gap-1">
                {CHART_SWITCH_TYPES.map((ct) => (
                  <button
                    key={ct.id}
                    type="button"
                    onClick={() => {
                      setShowCharts(true);
                      setGlobalChartType((prev) => ({ type: ct.id, seq: prev.seq + 1 }));
                    }}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      globalChartType.type === ct.id && globalChartType.seq > 0
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {ct.label}
                  </button>
                ))}
              </div>
            }
          >
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            <MultiTypeChartCard
              title="1. Top Used Moulds Ranking (Output Qty vs Mix L & Total Cost)"
              subtitle="Click bar/row to drill into the mould's Stick, Packing & Product breakdown"
              data={charts.topMouldsRanking}
              orientation="horizontal"
              defaultType="bar"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'goodQty', label: 'Good Yield (pcs)', color: REPORT_CHART_COLORS.emerald },
                { key: 'totalCost', label: 'Total Cost (₹)', color: REPORT_CHART_COLORS.blue },
                { key: 'mixUsedLtr', label: 'Mix Used (L)', color: REPORT_CHART_COLORS.indigo },
              ]}
              pieKey="goodQty"
              primaryMetricKey="totalCost"
              valueFormatter={(v) => fmtQty(v, 1)}
              drillDownLabel="Inspect Mould"
              onDrillDown={(row) => {
                const target = mouldSummary.find((m) => m.mouldCode === row.id);
                if (target) openMouldInspector(target);
              }}
              tableColumns={[
                { key: 'name', label: 'Mould' },
                { key: 'goodQty', label: 'Good (pcs)', align: 'right' },
                { key: 'mixUsedLtr', label: 'Mix (L)', align: 'right' },
                { key: 'totalCost', label: 'Cost (₹)', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="2. Mould Cost Composition (Base, Flavour, Stick, Pack, Labour)"
              subtitle="Exact rupee allocation inside each active mould line"
              data={charts.mouldCostComposition}
              defaultType="stacked"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'baseMixCost', label: 'Base Mix', color: REPORT_CHART_COLORS.blue },
                { key: 'flavourCost', label: 'Flavour', color: REPORT_CHART_COLORS.indigo },
                { key: 'stickCost', label: 'Sticks', color: REPORT_CHART_COLORS.amber },
                { key: 'packingCost', label: 'Packing', color: REPORT_CHART_COLORS.orange },
                { key: 'labourCost', label: 'Labour', color: REPORT_CHART_COLORS.emerald },
              ]}
              stackedKeys={['baseMixCost', 'flavourCost', 'stickCost', 'packingCost', 'labourCost']}
              pieKey="totalCost"
              valueFormatter={(v) => fmtInr(v)}
              drillDownLabel="Inspect Mould"
              onDrillDown={(row) => {
                const target = mouldSummary.find((m) => m.mouldCode === row.id);
                if (target) openMouldInspector(target);
              }}
              tableColumns={[
                { key: 'name', label: 'Mould' },
                { key: 'baseMixCost', label: 'Base', align: 'right' },
                { key: 'stickCost', label: 'Stick', align: 'right' },
                { key: 'packingCost', label: 'Pack', align: 'right' },
                { key: 'totalCost', label: 'Total', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="3. Mould vs Bulk Production Cost & Output Sale Comparison"
              subtitle="Side-by-side comparison across all material, packaging & conversion costs"
              data={charts.mouldVsBulkComparison}
              defaultType="bar"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'baseMixCost', label: 'Base Mix', color: REPORT_CHART_COLORS.blue },
                { key: 'flavourCost', label: 'Flavour', color: REPORT_CHART_COLORS.indigo },
                { key: 'stickAndPackCost', label: 'Stick + Pack', color: REPORT_CHART_COLORS.amber },
                { key: 'labourAndEb', label: 'Labour + EB', color: REPORT_CHART_COLORS.orange },
                { key: 'saleInclGst', label: 'Sale Incl GST', color: REPORT_CHART_COLORS.emerald },
              ]}
              pieKey="totalCost"
              valueFormatter={(v) => fmtInr(v)}
              tableColumns={[
                { key: 'name', label: 'Line Type' },
                { key: 'mixLtr', label: 'Mix (L)', align: 'right' },
                { key: 'totalCost', label: 'Total Cost', align: 'right' },
                { key: 'saleInclGst', label: 'Sale Incl GST', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="4. Stick & Packing Charges by Mould & Bulk Format"
              subtitle="Compares wooden stick charges vs roll/gallon-box packing charges per format"
              data={charts.stickPackingChargesByFormat}
              defaultType="stacked"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'stickCost', label: 'Stick Cost (₹)', color: REPORT_CHART_COLORS.amber },
                { key: 'packingCost', label: 'Packing Cost (₹)', color: REPORT_CHART_COLORS.orange },
                { key: 'totalCharge', label: 'Total Charge (₹)', color: REPORT_CHART_COLORS.rose },
              ]}
              stackedKeys={['stickCost', 'packingCost']}
              pieKey="totalCharge"
              valueFormatter={(v) => fmtInr(v)}
              tableColumns={[
                { key: 'name', label: 'Format' },
                { key: 'stickCost', label: 'Sticks', align: 'right' },
                { key: 'packingCost', label: 'Packing', align: 'right' },
                { key: 'totalCharge', label: 'Total', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="5. Stick & Packing Consumed Qty vs Yield Produced"
              subtitle="Verifies 1:1 count parity between packaging units issued & good units made"
              data={charts.stickPackingQtyComparison}
              defaultType="combo"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'entryQty', label: 'RM Entry Qty', color: REPORT_CHART_COLORS.blue },
                { key: 'outputQtyProduced', label: 'Good Output Qty', color: REPORT_CHART_COLORS.emerald },
              ]}
              comboBarKeys={['entryQty', 'outputQtyProduced']}
              comboLineKey="bookedCost"
              comboLineLabel="Booked Cost (₹)"
              pieKey="bookedCost"
              valueFormatter={(v) => formatCompactQty(v)}
              tableColumns={[
                { key: 'name', label: 'Material' },
                { key: 'entryQty', label: 'Issued', align: 'right' },
                { key: 'outputQtyProduced', label: 'Output', align: 'right' },
                { key: 'bookedCost', label: 'Cost (₹)', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="6. Top Bulk Products Ranking (Output Qty vs Cost & Sale Value)"
              subtitle="Leading Bulk Gallon & Liter SKUs ranked by produced output"
              data={charts.topBulkProductsChart}
              orientation="horizontal"
              defaultType="bar"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'totalCost', label: 'Total Cost (₹)', color: REPORT_CHART_COLORS.cyan },
                { key: 'saleInclGst', label: 'Sale Incl GST (₹)', color: REPORT_CHART_COLORS.emerald },
                { key: 'packingCost', label: 'Box Cost (₹)', color: REPORT_CHART_COLORS.orange },
              ]}
              pieKey="totalCost"
              valueFormatter={(v) => fmtInr(v)}
              tableColumns={[
                { key: 'name', label: 'Bulk Product' },
                { key: 'goodQty', label: 'Produced', align: 'right' },
                { key: 'totalCost', label: 'Cost (₹)', align: 'right' },
                { key: 'saleInclGst', label: 'Sale (₹)', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="7. Mould Unit Economics (₹/pc vs ₹/L Mix & Waste %)"
              subtitle="Compares unit manufacturing cost, mix cost per liter & brine waste across moulds"
              data={charts.mouldUnitEconomics}
              defaultType="combo"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'avgUnitCost', label: 'Cost / pc (₹)', color: REPORT_CHART_COLORS.indigo },
                { key: 'costPerLiterMix', label: 'Cost / L Mix (₹)', color: REPORT_CHART_COLORS.blue },
                { key: 'stickCostPerPc', label: 'Stick / pc (₹)', color: REPORT_CHART_COLORS.amber },
                { key: 'packingCostPerPc', label: 'Pack / pc (₹)', color: REPORT_CHART_COLORS.orange },
              ]}
              comboBarKeys={['avgUnitCost', 'stickCostPerPc', 'packingCostPerPc']}
              comboLineKey="costPerLiterMix"
              comboLineLabel="Cost / L Mix (₹)"
              pieKey="avgUnitCost"
              valueFormatter={(v) => formatCompactInrAxis(v)}
              tableColumns={[
                { key: 'name', label: 'Mould' },
                { key: 'avgUnitCost', label: '₹/pc', align: 'right' },
                { key: 'costPerLiterMix', label: '₹/L', align: 'right' },
                { key: 'wastePct', label: 'Waste %', align: 'right' },
              ]}
            />

            <MultiTypeChartCard
              title="8. Bulk Category Cost, Packing & Estimated Margin"
              subtitle="Breakdown across Gallon, FD Gallon & Bulk Direct Categories"
              data={charts.bulkCategoryComparison}
              defaultType="bar"
              globalSwitch={globalChartType}
              isDark={isDark}
              series={[
                { key: 'totalCost', label: 'Total Cost (₹)', color: REPORT_CHART_COLORS.blue },
                { key: 'packingCost', label: 'Packing Cost (₹)', color: REPORT_CHART_COLORS.orange },
                { key: 'saleInclGst', label: 'Sale Incl GST (₹)', color: REPORT_CHART_COLORS.emerald },
                { key: 'estProfit', label: 'Est. Profit (₹)', color: REPORT_CHART_COLORS.indigo },
              ]}
              pieKey="totalCost"
              valueFormatter={(v) => fmtInr(v)}
              tableColumns={[
                { key: 'name', label: 'Category' },
                { key: 'mixLtr', label: 'Mix (L)', align: 'right' },
                { key: 'totalCost', label: 'Cost (₹)', align: 'right' },
                { key: 'estProfit', label: 'Profit (₹)', align: 'right' },
              ]}
            />
          </div>
        </AuditSectionCard>
      </section>
      ) : null}

      {/* =====================================================================
          INTERACTIVE DRILL-DOWN MODAL
      ====================================================================== */}
      {inspectorState ? (
        <MouldBulkInspectorModal
          key={`${inspectorState.type}::${inspectorState.code}`}
          detail={inspectorState}
          onClose={() => setInspectorState(null)}
          onOpenBatch={handleOpenBatch}
        />
      ) : null}
    </div>
  );
}
