import { Fragment, useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Printer, Unlock, CheckCircle2,
  Layers, Factory, FileSpreadsheet, ShieldCheck, Boxes,
  Calendar, Flame, Zap, MapPin, Edit3, Download, CalendarDays, Clock, AlertTriangle, Users,
  Search, ChevronDown, ChevronRight, ArrowUp, ArrowUpDown, ArrowUpRight, ExternalLink, Filter
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import {
  round2,
  formatIndian,
  formatExactQty,
  toMl,
  formatCleanUom,
  formatMlWithLtr,
  formatQtyWithLtr,
  allocateAmountByMixVolume,
  computeMilkRawFormulationMap,
  calcRowFormulationPct,
  formatFormulationPct
} from '../utils/productionCalculation';
import { exportCleanSheetPdf } from '../utils/cleanSheetPdfGenerator';
import {
  getDayColorTheme,
  getMaterialTypeOptions,
  buildGroupedUniqueRmLedger,
  sortGroupedRmLedger,
  buildProductCatalogLookup,
  resolveCleanSheetProductMeta,
  formatProductCodeCategoryLabel,
} from '../utils/cleanSheetRmLedgerUtils';

/**
 * Render crisp Product Code and Product Category pills consistently wherever a finished product appears.
 */
function ProductMetaPills({ code, category, onDark = false }) {
  if (!code && !category) return null;
  const codeCls = onDark
    ? 'bg-white/20 text-white border-white/30'
    : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800';
  const catCls = onDark
    ? 'bg-black/20 text-white/95 border-white/25'
    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';

  return (
    <span className="inline-flex items-center gap-1 flex-wrap align-middle">
      {code && (
        <span className={`px-1.5 py-0.5 rounded border font-mono font-bold text-[10px] leading-none ${codeCls}`}>
          {code}
        </span>
      )}
      {category && (
        <span className={`px-1.5 py-0.5 rounded border font-sans font-bold text-[10px] leading-none ${catCls}`}>
          {category}
        </span>
      )}
    </span>
  );
}
import { usePrintScope, triggerScopedPrint } from '@/utils/printTarget';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

const formatDateDMY = (dateVal, fallback = '—') => {
  if (!dateVal) return fallback;
  try {
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) {
      const s = String(dateVal).split('T')[0];
      const parts = s.split('-');
      if (parts.length === 3 && parts[0].length === 4) {
        return `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
      return s || fallback;
    }
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  } catch {
    return fallback;
  }
};

const getExpiryBadge = (expiryVal) => {
  if (!expiryVal) return { label: '—', cls: 'text-slate-400' };
  const formatted = formatDateDMY(expiryVal, '—');
  const dt = new Date(expiryVal);
  if (isNaN(dt.getTime())) return { label: formatted, cls: 'text-slate-600 dark:text-slate-300' };
  const diffDays = Math.ceil((dt.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { label: `${formatted} (Exp)`, cls: 'text-rose-600 dark:text-rose-400 font-bold' };
  if (diffDays <= 30) return { label: `${formatted} (${diffDays}d)`, cls: 'text-amber-600 dark:text-amber-400 font-bold' };
  return { label: formatted, cls: 'text-emerald-700 dark:text-emerald-400 font-semibold' };
};

const formatStageDuration = (stages = []) => {
  if (!Array.isArray(stages) || stages.length === 0) return '0h 0m';
  const totalMin = stages.reduce((s, st) => s + (Number(st.durationHours || 0) * 60) + Number(st.durationMinutes || 0), 0);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m}m`;
};

const cleanStaffNameOnly = (val) => {
  if (!val) return '';
  if (typeof val === 'object') {
    return cleanStaffNameOnly(val.name || val.fullName || val.userName || val.username || '');
  }
  return String(val)
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
};

const formatAssignedStaff = (staffList, fallback) => {
  if (Array.isArray(staffList) && staffList.length > 0) {
    const names = staffList.map(u => cleanStaffNameOnly(u)).filter(Boolean);
    if (names.length > 0) return names.join(', ');
  }
  const raw = fallback || 'Floor Operator';
  const cleaned = String(raw).split(',').map(s => cleanStaffNameOnly(s)).filter(Boolean).join(', ');
  return cleaned || raw;
};

const PRODUCT_THEMES = [
  {
    name: 'indigo',
    border: 'border-indigo-400 dark:border-indigo-700',
    bg: 'bg-indigo-50/40 dark:bg-indigo-950/20',
    headerBg: 'bg-indigo-600 text-white',
    badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200 border-indigo-300',
    text: 'text-indigo-700 dark:text-indigo-300',
    subText: 'text-indigo-600 dark:text-indigo-400',
    tableHead: 'bg-indigo-100/70 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200',
    footBg: 'bg-indigo-50 dark:bg-indigo-950/40',
    costAccent: 'text-indigo-600 dark:text-indigo-400'
  },
  {
    name: 'emerald',
    border: 'border-emerald-400 dark:border-emerald-700',
    bg: 'bg-emerald-50/40 dark:bg-emerald-950/20',
    headerBg: 'bg-emerald-600 text-white',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-300',
    text: 'text-emerald-700 dark:text-emerald-300',
    subText: 'text-emerald-600 dark:text-emerald-400',
    tableHead: 'bg-emerald-100/70 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200',
    footBg: 'bg-emerald-50 dark:bg-emerald-950/40',
    costAccent: 'text-emerald-600 dark:text-emerald-400'
  },
  {
    name: 'purple',
    border: 'border-purple-400 dark:border-purple-700',
    bg: 'bg-purple-50/40 dark:bg-purple-950/20',
    headerBg: 'bg-purple-600 text-white',
    badge: 'bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200 border-purple-300',
    text: 'text-purple-700 dark:text-purple-300',
    subText: 'text-purple-600 dark:text-purple-400',
    tableHead: 'bg-purple-100/70 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200',
    footBg: 'bg-purple-50 dark:bg-purple-950/40',
    costAccent: 'text-purple-600 dark:text-purple-400'
  },
  {
    name: 'amber',
    border: 'border-amber-400 dark:border-amber-700',
    bg: 'bg-amber-50/40 dark:bg-amber-950/20',
    headerBg: 'bg-amber-600 text-white',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 border-amber-300',
    text: 'text-amber-700 dark:text-amber-300',
    subText: 'text-amber-600 dark:text-amber-400',
    tableHead: 'bg-amber-100/70 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200',
    footBg: 'bg-amber-50 dark:bg-amber-950/40',
    costAccent: 'text-amber-600 dark:text-amber-400'
  },
  {
    name: 'rose',
    border: 'border-rose-400 dark:border-rose-700',
    bg: 'bg-rose-50/40 dark:bg-rose-950/20',
    headerBg: 'bg-rose-600 text-white',
    badge: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200 border-rose-300',
    text: 'text-rose-700 dark:text-rose-300',
    subText: 'text-rose-600 dark:text-rose-400',
    tableHead: 'bg-rose-100/70 dark:bg-rose-950/60 text-rose-900 dark:text-rose-200',
    footBg: 'bg-rose-50 dark:bg-rose-950/40',
    costAccent: 'text-rose-600 dark:text-rose-400'
  },
  {
    name: 'cyan',
    border: 'border-cyan-400 dark:border-cyan-700',
    bg: 'bg-cyan-50/40 dark:bg-cyan-950/20',
    headerBg: 'bg-cyan-600 text-white',
    badge: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200 border-cyan-300',
    text: 'text-cyan-700 dark:text-cyan-300',
    subText: 'text-cyan-600 dark:text-cyan-400',
    tableHead: 'bg-cyan-100/70 dark:bg-cyan-950/60 text-cyan-900 dark:text-cyan-200',
    footBg: 'bg-cyan-50 dark:bg-cyan-950/40',
    costAccent: 'text-cyan-600 dark:text-cyan-400'
  }
];

export default function ProductionCleanReportView({
  batch,
  costingData,
  allocations = [],
  products = [],
  productStagesMap = {},
  liveAllocationsResult,
  liveEvaporationResult,
  rmRows = [],
  actualYieldPieces = 0,
  completionNotes = '',
  timelineStages = [],
  labTestRequired = false,
  canViewCost = true,
  companyDetails = null,
  daysHistory = null,
  onEditDayCosts = null,
  onRefreshBatch = null,
  onReopen,
  onSwitchToSteps
}) {
  const navigate = useNavigate();
  const isCompleted = batch?.status === 'Completed' || batch?.status === 'qc_passed' || batch?.status === 'COMPLETED' || Boolean(batch?.isFinalized || batch?.is_finalized);
  const productUom = batch?.product?.unit?.abbreviation || batch?.product?.uom || 'pcs';

  // Multi-day ledger (from props or batch details)
  const rawDays = useMemo(() => (
    (Array.isArray(daysHistory) && daysHistory.length > 0)
      ? daysHistory
      : (Array.isArray(batch?.days) ? batch.days : [])
  ), [daysHistory, batch]);

  // Clean sheet inclusion rule: Only completed days are included.
  // If Day 1 is completed and Day 2 is IN_PROGRESS, Day 2 is not added to the clean sheet!
  const effectiveRawDays = useMemo(() => {
    const completedList = rawDays.filter(d =>
      d.status === 'COMPLETED' ||
      d.status === 'Completed' ||
      Boolean(d.pushedToSales) ||
      Boolean(d.is_completed) ||
      Boolean(d.isCompleted)
    );
    if (completedList.length > 0) {
      return completedList;
    }
    // If no days are marked completed yet, fallback to the first day (Day 1)
    return rawDays.length > 0 ? [rawDays[0]] : [];
  }, [rawDays]);

  // Day/Date Scope Filter ('ALL' shows entire batch clean sheet; numeric selects a specific production Day)
  const [selectedReportDayNo, setSelectedReportDayNo] = useState('ALL');
  const [standaloneEditDay, setStandaloneEditDay] = useState(null);
  const [savingStandaloneEdit, setSavingStandaloneEdit] = useState(false);
  const [entireRmSearch, setEntireRmSearch] = useState('');
  const [entireRmCategoryFilter, setEntireRmCategoryFilter] = useState('ALL');
  const [entireRmDayFilter, setEntireRmDayFilter] = useState('ALL');
  const [rmLedgerSortBy, setRmLedgerSortBy] = useState('rmCode');
  const [rmLedgerSortDir, setRmLedgerSortDir] = useState('asc');
  const [collapsedRmGroups, setCollapsedRmGroups] = useState(() => new Set());

  const scrollToCleanSection = useCallback((sectionId) => {
    if (typeof document === 'undefined' || !sectionId) return;
    const target = document.getElementById(sectionId);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleOpenProductPage = useCallback((item) => {
    const prodId = item?.productId || item?.product_id || null;
    const rawCode = item?.productCode || item?.product_code || '';
    const code = rawCode && rawCode !== 'FP' && rawCode !== '—' ? rawCode : '';
    const name = item?.productName || item?.usedFor || item?.product_name || '';
    if (!prodId && !code && !name) return;

    const params = new URLSearchParams({ period: 'all' });
    if (prodId || code) {
      params.set('openHistory', 'true');
      if (prodId) params.set('productId', prodId);
      if (code) params.set('code', code);
    } else if (name) {
      params.set('search', name);
    }
    navigate(`/products/stock/in-out?${params.toString()}`);
  }, [navigate]);

  const handleRmLedgerSort = useCallback((field) => {
    setRmLedgerSortBy((prev) => {
      if (prev === field) {
        setRmLedgerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        return prev;
      }
      setRmLedgerSortDir(field === 'totalCost' || field === 'consumedQty' || field === 'usageCount' ? 'desc' : 'asc');
      return field;
    });
  }, []);

  const toggleRmGroupCollapse = useCallback((groupKey) => {
    setCollapsedRmGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  }, []);

  // Live company settings
  const [fetchedCompany, setFetchedCompany] = useState(null);
  const liveCompany = companyDetails || batch?.companyDetails || fetchedCompany;
  useEffect(() => {
    if (!companyDetails && !batch?.companyDetails && !fetchedCompany) {
      api.get('/setup/tax')
        .then(res => {
          if (res.data?.data) setFetchedCompany(res.data.data);
          else if (res.data) setFetchedCompany(res.data);
        })
        .catch(() => {});
    }
  }, [companyDetails, batch?.companyDetails, fetchedCompany]);

  // Fallback master finished-product catalog when Clean Sheet is mounted without products prop
  const [fetchedProductsCatalog, setFetchedProductsCatalog] = useState([]);
  useEffect(() => {
    if (Array.isArray(products) && products.length > 0) return;
    let cancelled = false;
    api.get('/products?limit=250')
      .then(res => {
        if (cancelled) return;
        const list = Array.isArray(res?.data?.data) ? res.data.data : (Array.isArray(res?.data) ? res.data : []);
        if (list.length > 0) setFetchedProductsCatalog(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [products]);

  const productCatalogLookup = useMemo(() => (
    buildProductCatalogLookup([
      products,
      fetchedProductsCatalog,
      allocations,
      liveAllocationsResult?.allocations,
      batch?.allocations,
      batch?.items,
      batch?.salesOrder?.items,
    ])
  ), [products, fetchedProductsCatalog, allocations, liveAllocationsResult, batch]);

  const handleOpenReportDayCostEdit = (dayObj) => {
    if (onEditDayCosts && dayObj.id) {
      onEditDayCosts(dayObj);
      return;
    }
    setStandaloneEditDay({
      dayId: dayObj.id,
      dayNo: dayObj.dayNo,
      dayLabel: dayObj.dayLabel || `Day ${dayObj.dayNo}`,
      dayBatchCode: dayObj.dayBatchCode,
      ebStartReading: dayObj.ebStartReading !== null && dayObj.ebStartReading !== undefined ? String(dayObj.ebStartReading) : '',
      ebEndReading: dayObj.ebEndReading !== null && dayObj.ebEndReading !== undefined ? String(dayObj.ebEndReading) : '',
      ebUnitsKwh: Number(dayObj.ebUnitsKwh || 0),
      ebRatePerUnit: Number(dayObj.ebRatePerUnit || 8.5),
      ebTotalCost: Number(dayObj.ebTotalCost || 0),
      labourTotalCost: Number(dayObj.labourTotalCost || 0),
      overheadAmt: Number(dayObj.overheadAmt || 0),
      hasCustomProductLabour: false,
      outputs: (Array.isArray(dayObj.outputs) ? dayObj.outputs : []).map(o => ({
        ...o,
        allocatedBaseMl: Number(o.allocatedBaseMl || 0),
        labourAllocatedAmt: Number(o.allocatedLabourCost ?? o.labourAllocatedAmt ?? 0)
      }))
    });
  };

  const handleSaveStandaloneDayCostEdit = async () => {
    if (!standaloneEditDay?.dayId || !batch?.id) return;
    try {
      setSavingStandaloneEdit(true);
      let outputLabourOverrides;
      if (standaloneEditDay.hasCustomProductLabour) {
        outputLabourOverrides = {};
        (standaloneEditDay.outputs || []).forEach(o => {
          if (o.productId) outputLabourOverrides[o.productId] = Number(o.labourAllocatedAmt || 0);
        });
      }
      await api.put(`/production/standard/${batch.id}/days/${standaloneEditDay.dayId}/costs`, {
        ebStartReading: standaloneEditDay.ebStartReading !== '' ? Number(standaloneEditDay.ebStartReading) : null,
        ebEndReading: standaloneEditDay.ebEndReading !== '' ? Number(standaloneEditDay.ebEndReading) : null,
        ebUnitsKwh: Number(standaloneEditDay.ebUnitsKwh || 0),
        ebRatePerUnit: Number(standaloneEditDay.ebRatePerUnit || 8.5),
        ebTotalCost: Number(standaloneEditDay.ebTotalCost || 0),
        labourTotalCost: Number(standaloneEditDay.labourTotalCost || 0),
        overheadAmt: Number(standaloneEditDay.overheadAmt || 0),
        outputLabourOverrides
      });
      Swal.fire({
        title: `Day ${standaloneEditDay.dayNo} Costs Updated!`,
        text: 'Operational costs and unit costs recalculated cleanly.',
        icon: 'success',
        timer: 1600
      });
      setStandaloneEditDay(null);
      if (onRefreshBatch) await onRefreshBatch();
    } catch (err) {
      Swal.fire({ title: 'Error', text: err.response?.data?.error || 'Failed to update day operational costs.', icon: 'error' });
    } finally {
      setSavingStandaloneEdit(false);
    }
  };

  // ── NORMALIZE BASE RAW MATERIAL LINES (WITH LOT BATCH NO, QTY & EXPIRY DATE) ──
  const baseRmLines = useMemo(() => {
    const breakdownMap = new Map();
    if (Array.isArray(costingData?.rmCostBreakdown)) {
      costingData.rmCostBreakdown.forEach(item => {
        if (item.rawMaterialId) breakdownMap.set(item.rawMaterialId, item);
      });
    }

    const fromRows = (Array.isArray(rmRows) ? rmRows : [])
      .map(r => {
        const rmId = r.rawMaterialId || r.id;
        const bk = breakdownMap.get(rmId) || {};
        const taken = Number(r.takenQty ?? r.taken_qty ?? r.requiredQty ?? r.required_qty ?? bk.takenQty ?? 0);
        const rate = Number(r.unitRate ?? r.rate_per_unit ?? bk.unitRate ?? 0);
        const uom = r.uom || bk.uom || 'kg';
        const density = Number(r.density || 1.0);
        let liquidMl;
        try { liquidMl = toMl(taken, uom, density); } catch { liquidMl = Number(bk.liquidVolumeMl || 0); }

        const lotsRaw = (Array.isArray(r.allocatedBatches) && r.allocatedBatches.length > 0)
          ? r.allocatedBatches
          : (Array.isArray(bk.allocatedBatches) ? bk.allocatedBatches : []);

        const lots = lotsRaw.map(ab => {
          let exp = ab.expiryDate || r.expiryDate || bk.expiryDate || null;
          if (!exp && (ab.mfgDate || r.mfgDate || bk.mfgDate)) {
            const m = new Date(ab.mfgDate || r.mfgDate || bk.mfgDate);
            if (!isNaN(m.getTime())) {
              exp = new Date(m.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
            }
          }
          return {
            batchId: ab.batchId || ab.inventoryBatchId || ab.lotNumber,
            lotNumber: ab.lotNumber || ab.internalBatchNo || r.lotBatchNo || bk.lotBatchNo || 'BATCH-DIRECT',
            allocatedQty: Number(ab.allocatedQty || 0),
            uom: ab.uom || uom,
            unitRate: Number(ab.unitRate ?? rate),
            totalCost: round2(Number(ab.allocatedQty || 0) * Number(ab.unitRate ?? rate)),
            expiryDate: exp,
            poNumber: ab.poNumber || 'PO-DIRECT',
            grnNumber: ab.grnNumber || 'GRN-DIRECT',
            gstPercentage: Number(ab.gstPercentage ?? r.gstPercentage ?? bk.gstPercentage ?? 0),
            taxIncluded: ab.taxIncluded !== undefined ? Boolean(ab.taxIncluded) : true,
            rateWithoutTax: Number(ab.rateWithoutTax ?? r.rateWithoutTax ?? rate),
            rateWithTax: Number(ab.rateWithTax ?? r.rateWithTax ?? rate),
            taxAmount: Number(ab.taxAmount ?? 0)
          };
        });

        const lotBatchNo = lots.length > 0
          ? lots.map(l => l.lotNumber).filter(Boolean).join(', ')
          : (r.lotBatchNo || r.lot_batch_no || bk.lotBatchNo || 'BATCH-DIRECT');
        let expiryDate = r.expiryDate || lots.find(l => l.expiryDate)?.expiryDate || bk.expiryDate || r.lot_expiry_date || null;
        if (!expiryDate && (r.mfgDate || r.mfg_date || bk.mfgDate)) {
          const m = new Date(r.mfgDate || r.mfg_date || bk.mfgDate);
          if (!isNaN(m.getTime())) {
            expiryDate = new Date(m.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
          }
        }

        const resolvedGstPct = Number(r.gstPercentage ?? bk.gstPercentage ?? lots.find(l => Number(l.gstPercentage || 0) > 0)?.gstPercentage ?? 0);
        const resolvedTaxIncl = r.taxIncluded !== undefined
          ? Boolean(r.taxIncluded)
          : (bk.taxIncluded !== undefined ? Boolean(bk.taxIncluded) : true);
        const lineTot = round2(taken * rate);
        const resolvedTaxAmt = Number(r.taxAmount ?? bk.taxAmount ?? (
          resolvedGstPct > 0
            ? (resolvedTaxIncl ? Math.max(0, round2(lineTot - lineTot / (1 + resolvedGstPct / 100))) : round2((lineTot * resolvedGstPct) / 100))
            : 0
        ));

        return {
          rawMaterialId: rmId,
          rawMaterialName: r.rawMaterialName || r.name || bk.rawMaterialName || 'Raw Material',
          rawMaterialCode: r.rawMaterialCode || r.code || bk.rawMaterialCode || 'RM',
          takenQty: taken,
          uom,
          unitRate: rate,
          totalCost: lineTot,
          lotBatchNo,
          expiryDate,
          lots,
          gstPercentage: resolvedGstPct,
          taxIncluded: resolvedTaxIncl,
          rateWithoutTax: Number(r.rateWithoutTax ?? bk.rateWithoutTax ?? rate),
          rateWithTax: Number(r.rateWithTax ?? bk.rateWithTax ?? rate),
          taxAmount: resolvedTaxAmt,
          evaporates: Boolean(r.evaporates ?? bk.evaporates),
          liquidVolumeMl: liquidMl,
          hasAlternateUom: r.hasAlternateUom,
          alternateUom: r.alternateUom,
          conversionFactor: r.conversionFactor,
          consumptionUnit: r.consumptionUnit
        };
      })
      .filter(l => Number(l.takenQty || 0) > 0);

    if (fromRows.length > 0) return fromRows;

    if (Array.isArray(costingData?.rmCostBreakdown) && costingData.rmCostBreakdown.length > 0) {
      return costingData.rmCostBreakdown
        .filter(l => Number(l.takenQty || 0) > 0)
        .map(l => {
          let exp = l.expiryDate || l.allocatedBatches?.find(ab => ab.expiryDate)?.expiryDate || null;
          if (!exp && (l.mfgDate || l.mfg_date)) {
            const m = new Date(l.mfgDate || l.mfg_date);
            if (!isNaN(m.getTime())) {
              exp = new Date(m.getTime() + 180 * 24 * 60 * 60 * 1000).toISOString();
            }
          }
          return {
            ...l,
            lots: Array.isArray(l.allocatedBatches) ? l.allocatedBatches : [],
            expiryDate: exp
          };
        });
    }
    return [];
  }, [rmRows, costingData]);

  const totalBaseTakenQty = useMemo(
    () => round2(baseRmLines.reduce((s, l) => s + Number(l.takenQty || 0), 0)),
    [baseRmLines]
  );
  const baseUomEntries = useMemo(() => {
    const map = {};
    baseRmLines.forEach(l => {
      const u = formatCleanUom(l.uom, 'kg', l);
      map[u] = (map[u] || 0) + Number(l.takenQty || 0);
    });
    return Object.entries(map);
  }, [baseRmLines]);

  const totalBaseConsumedCost = useMemo(
    () => round2(baseRmLines.reduce((s, l) => s + Number(l.totalCost || 0), 0)),
    [baseRmLines]
  );
  const totalBaseLiquidVolumeMl = useMemo(
    () => round2(baseRmLines.reduce((s, l) => s + Number(l.liquidVolumeMl || 0), 0)),
    [baseRmLines]
  );
  const baseFormulationStats = useMemo(
    () => computeMilkRawFormulationMap(baseRmLines, {
      getQty: (l) => Number(l.takenQty || 0),
      getUom: (l) => formatCleanUom(l.uom, 'kg', l)
    }),
    [baseRmLines]
  );

  const baseMixExpiryDate = useMemo(() => {
    const dates = [];
    baseRmLines.forEach(l => {
      if (l.expiryDate) {
        const d = new Date(l.expiryDate);
        if (!isNaN(d.getTime())) dates.push(d);
      }
      (l.lots || []).forEach(lot => {
        if (lot.expiryDate) {
          const d = new Date(lot.expiryDate);
          if (!isNaN(d.getTime())) dates.push(d);
        }
      });
    });
    if (dates.length === 0) return null;
    dates.sort((a, b) => a.getTime() - b.getTime());
    return dates[0].toISOString();
  }, [baseRmLines]);

  // Mix / Evaporation Math (real numbers, zero fake hardcoded fallbacks)
  const netPostEvapMixMl = Number(
    liveEvaporationResult?.mixAfterEvapMl ??
    batch?.net_post_evap_mix_ml ??
    batch?.mix_after_evap_ml ??
    batch?.merged_pre_evap_ml ??
    0
  );
  const evaporationLossMl = Number(
    liveEvaporationResult?.evaporatedMl ??
    batch?.evaporation_loss_ml ??
    batch?.evaporated_ml ??
    0
  );
  const evaporationPct = Number(
    liveEvaporationResult?.evaporationPct ??
    batch?.evaporation_rate_pct ??
    batch?.evaporation_pct ??
    0
  );
  const mergeStageName = liveEvaporationResult?.mergeStage || batch?.merge_stage || batch?.evaporationData?.mergeStage || 'After heating';
  const totalBeforeEvapMl = Number(
    batch?.merged_pre_evap_ml ||
    batch?.mergedPreEvapMl ||
    liveEvaporationResult?.totalBeforeEvapMl ||
    (totalBaseLiquidVolumeMl > 0 ? totalBaseLiquidVolumeMl : 0) ||
    (netPostEvapMixMl > 0 && evaporationLossMl > 0 ? (netPostEvapMixMl + evaporationLossMl) : 0) ||
    (netPostEvapMixMl > 0 && evaporationPct > 0 && evaporationPct < 100 ? round2(netPostEvapMixMl / (1 - evaporationPct / 100)) : 0) ||
    netPostEvapMixMl ||
    0
  );

  // Pre-Evaporation Volume Pool (Option 1: Pure Pre-Mix Formula Costing)
  // Denominator MUST strictly be the Pre-Evaporation gross mix volume (e.g. 221,200 ml, not post-evap 199,080 ml)
  const preEvapMixVolumeMl = Number(
    batch?.merged_pre_evap_ml ||
    batch?.mergedPreEvapMl ||
    liveEvaporationResult?.totalBeforeEvapMl ||
    (totalBaseLiquidVolumeMl > 0 ? totalBaseLiquidVolumeMl : 0) ||
    (netPostEvapMixMl > 0 && evaporationLossMl > 0 ? (netPostEvapMixMl + evaporationLossMl) : 0) ||
    (netPostEvapMixMl > 0 && evaporationPct > 0 && evaporationPct < 100 ? round2(netPostEvapMixMl / (1 - evaporationPct / 100)) : 0) ||
    totalBeforeEvapMl ||
    netPostEvapMixMl ||
    0
  );

  // Post-Evaporation Tank Costing:
  // Full pre-evaporation RM spend (totalBaseConsumedCost) is absorbed into the surviving netPostEvapMixMl
  // so 100% of incurred RM spend reconciles with Card 3 & Section 4 without dropping the evaporated water's share.
  const effectiveBasePoolMl = netPostEvapMixMl > 0 ? netPostEvapMixMl : preEvapMixVolumeMl;

  // Before-Evaporation rate & notional evaporation loss value (for Card 2 Before/After display)
  const preEvapCostPerMl = (totalBaseConsumedCost > 0 && preEvapMixVolumeMl > 0)
    ? (totalBaseConsumedCost / preEvapMixVolumeMl)
    : 0;
  const resolvedEvapLossMl = evaporationLossMl > 0
    ? evaporationLossMl
    : Math.max(0, round2(preEvapMixVolumeMl - netPostEvapMixMl));
  const evapLossValue = (totalBaseConsumedCost > 0 && preEvapMixVolumeMl > 0 && resolvedEvapLossMl > 0)
    ? round2(totalBaseConsumedCost * (resolvedEvapLossMl / preEvapMixVolumeMl))
    : 0;

  // Effective Post-Evaporation Base Allocation Rate (INR / ml)
  const baseCostPerMl = (totalBaseConsumedCost > 0 && effectiveBasePoolMl > 0)
    ? (totalBaseConsumedCost / effectiveBasePoolMl)
    : 0;

  // ── NORMALIZE DAY-WISE EXECUTION ENTRIES (COMPLETED DAYS ONLY) ──
  const normalizedDays = useMemo(() => {
    if (effectiveRawDays.length > 0) {
      return effectiveRawDays.map(d => {
        const outs = Array.isArray(d.outputs) ? d.outputs : [];
        const dayAllocMl = Number(d.allocatedMixMl || outs.reduce((s, o) => s + Number(o.allocatedBaseMl || 0), 0));
        const dayExpected = outs.reduce((s, o) => s + Number(o.theoreticalQty || o.actualYield || 0), 0);
        const dayActual = Number(d.totalOutputQty || outs.reduce((s, o) => s + Number(o.actualYield || 0), 0));
        const dayRejected = Number(d.totalRejectedQty || outs.reduce((s, o) => s + Number(o.rejectOutput || 0), 0));
        const dStages = Array.isArray(d.timelineStages) && d.timelineStages.length > 0 ? d.timelineStages : timelineStages;

        const staffList = Array.isArray(d.assignedUsers) ? d.assignedUsers : [];
        const staffLabourSum = staffList.reduce((s, u) => {
          const amt = Number(u.amount !== undefined ? u.amount : (u.daySalary || 0));
          return s + amt;
        }, 0);
        const resolvedLabourCost = staffLabourSum > 0
          ? staffLabourSum
          : Number(d.labourTotalCost ?? d.labour_total_cost ?? d.labourCost ?? 0);

        const dayOverheadTotal = Number(d.overheadAmt ?? d.overhead_amt ?? 0);
        const dayTotalMix = outs.reduce((s, o) => s + Number(o.allocatedBaseMl || 0), 0);
        let remLabour = resolvedLabourCost;
        let remOverhead = dayOverheadTotal;

        const enrichedOuts = outs.map((o, oIdx) => {
          const exp = Number(o.theoreticalQty || o.actualYield || 0);
          const act = Number(o.actualYield || 0);
          const rej = Number(o.rejectOutput || 0);
          const yPct = exp > 0 ? round2((act / exp) * 100) : (act > 0 ? 100 : 0);

          const outMix = Number(o.allocatedBaseMl || 0);
          const mixShare = dayTotalMix > 0 ? (outMix / dayTotalMix) : (1 / Math.max(1, outs.length));
          let allocLabour;
          if (o.labourCostOverride !== undefined && Number(o.labourCostOverride) > 0) {
            allocLabour = Number(o.labourCostOverride);
          } else if (resolvedLabourCost > 0) {
            if (oIdx === outs.length - 1) {
              allocLabour = Math.max(0, round2(remLabour));
            } else {
              allocLabour = round2(resolvedLabourCost * mixShare);
              remLabour -= allocLabour;
            }
          } else {
            allocLabour = Number(o.allocatedLabourCost ?? o.labourAllocatedAmt ?? 0);
          }

          let allocOverhead = 0;
          if (dayOverheadTotal > 0) {
            if (oIdx === outs.length - 1) {
              allocOverhead = Math.max(0, round2(remOverhead));
            } else {
              allocOverhead = round2(dayOverheadTotal * mixShare);
              remOverhead -= allocOverhead;
            }
          }

          const outBaseCost = round2(outMix * baseCostPerMl);
          const prms = Array.isArray(o.productRms) ? o.productRms : [];
          const outAddedCost = round2(prms.reduce((s, r) => s + (Number(r.totalCost) > 0 ? Number(r.totalCost) : Number(r.takenQty || 0) * Number(r.unitRate || 0)), 0));
          const outEb = Number(o.allocatedEbCost ?? o.ebAllocatedAmt ?? 0);
          const outTotalCost = round2(outBaseCost + outAddedCost + allocLabour + outEb + allocOverhead);
          const uCost = act > 0 ? round2(outTotalCost / act) : 0;

          const prodMeta = resolveCleanSheetProductMeta(o, productCatalogLookup);

          return {
            ...o,
            productId: o.productId || o.product_id || null,
            productCode: prodMeta.productCode,
            productCategory: prodMeta.productCategory,
            productSubcategory: prodMeta.productSubcategory,
            categoryDisplay: prodMeta.categoryDisplay,
            theoreticalQty: exp,
            actualYield: act,
            rejectOutput: rej,
            yieldPct: yPct,
            unitCost: uCost,
            totalCost: outTotalCost,
            ebAllocatedAmt: outEb,
            allocatedLabourCost: allocLabour,
            labourAllocatedAmt: allocLabour,
            allocatedOverheadCost: allocOverhead,
            productRms: prms
          };
        });
        return {
          ...d,
          outputs: enrichedOuts,
          assignedUsers: staffList,
          labourTotalCost: resolvedLabourCost,
          allocatedMixMl: dayAllocMl,
          totalExpectedQty: dayExpected,
          totalOutputQty: dayActual,
          totalRejectedQty: dayRejected,
          timelineStages: dStages,
          durationText: formatStageDuration(dStages),
          statusLabel: d.pushedToSales
            ? 'Pushed to Sales'
            : (d.qcStatus === 'PENDING' ? 'QC Hold' : (d.status || 'COMPLETED'))
        };
      });
    }

    // Legacy single-day batch synthesis when production_batch_days is absent
    const fallbackAllocs = (Array.isArray(allocations) && allocations.length > 0)
      ? allocations
      : (liveAllocationsResult?.allocations || []);
    const synthesizedOutputs = fallbackAllocs.map((a, idx) => {
      const act = Number(a.actualYield ?? a.goodPieces ?? a.good_pieces ?? 0);
      const exp = Number(a.goodPieces ?? a.good_pieces ?? act);
      const rej = Number(a.rejectOutput || 0);
      const mix = Number(a.allocatedBaseMl ?? a.mixUsedMl ?? a.mix_used_ml ?? 0);
      const attr = costingData?.productCostAttribution?.[idx] || {};
      const tot = Number(attr.totalAssignedCost || 0);
      const prodMeta = resolveCleanSheetProductMeta(a, productCatalogLookup);
      return {
        id: `legacy-out-${idx}`,
        seq: a.seq || idx + 1,
        productId: a.productId || a.product_id,
        productName: a.productName || a.product_name || 'Finished Product',
        productCode: prodMeta.productCode,
        productCategory: prodMeta.productCategory,
        productSubcategory: prodMeta.productSubcategory,
        categoryDisplay: prodMeta.categoryDisplay,
        uom: formatCleanUom(a.productUom || a.product_unit, 'pcs', a),
        useMould: a.useMould !== undefined ? Boolean(a.useMould) : Boolean(a.mouldCode || a.mould_code),
        mouldCode: a.mouldCode || a.mould_code || '',
        mouldName: a.mouldName || a.mould_name || '',
        cavities: Number(a.cavities || 1),
        capacityMl: Number(a.capacityMl || a.capacity_ml || 0),
        trays: Number(a.trays || 0),
        bulkUom: a.bulkUom || 'L',
        allocatedBaseMl: mix,
        wasteMl: Number(a.wasteMl || a.waste_ml || 0),
        theoreticalQty: exp,
        actualYield: act,
        rejectOutput: rej,
        yieldPct: exp > 0 ? round2((act / exp) * 100) : (act > 0 ? 100 : 0),
        productBatchNo: a.productBatchNo || batch?.shortBatchCode || '',
        productSerialNo: a.productSerialNo || '',
        productRms: Array.isArray(a.productRms) ? a.productRms : [],
        allocatedEbCost: Number(attr.assignedUtilityCost || 0),
        allocatedLabourCost: Number(attr.assignedLabourCost || 0),
        ebAllocatedAmt: Number(attr.assignedUtilityCost || 0),
        labourAllocatedAmt: Number(attr.assignedLabourCost || 0),
        totalCost: tot,
        unitCost: Number(attr.costPerPiece || (act > 0 ? round2(tot / act) : 0))
      };
    });
    const sumMix = synthesizedOutputs.reduce((s, o) => s + o.allocatedBaseMl, 0);
    const sumAct = Number(actualYieldPieces || synthesizedOutputs.reduce((s, o) => s + o.actualYield, 0) || batch?.actualOutput || 0);
    const sumExp = synthesizedOutputs.reduce((s, o) => s + o.theoreticalQty, 0);
    const sumRej = synthesizedOutputs.reduce((s, o) => s + o.rejectOutput, 0);

    const resolvedLegacyStages = (timelineStages && timelineStages.length > 0)
      ? timelineStages
      : Object.values(productStagesMap || {}).flat().filter(Boolean);

    return [{
      id: null,
      dayNo: 1,
      dayLabel: 'Day 1',
      productionDate: batch?.startDate || batch?.start_date || new Date().toISOString(),
      dayBatchCode: batch?.shortBatchCode || batch?.short_batch_code || '—',
      status: isCompleted ? 'COMPLETED' : 'IN_PROGRESS',
      statusLabel: isCompleted ? (labTestRequired ? 'QC Hold' : 'Completed') : 'In Progress',
      openingMixMl: netPostEvapMixMl,
      allocatedMixMl: sumMix,
      wasteMl: synthesizedOutputs.reduce((s, o) => s + o.wasteMl, 0),
      remainingMixMl: Math.max(0, round2(netPostEvapMixMl - sumMix)),
      totalExpectedQty: sumExp,
      totalOutputQty: sumAct,
      totalRejectedQty: sumRej,
      ebTotalCost: Number(costingData?.utilityCost ?? batch?.eb_total_cost ?? batch?.ebTotalCost ?? 0),
      labourTotalCost: Number(costingData?.labourCost ?? batch?.labour_total_cost ?? batch?.labourTotalCost ?? 0),
      overheadAmt: Number(costingData?.overheadCost ?? batch?.overhead_amt ?? batch?.overheadAmt ?? 0),
      assignedUsers: Array.isArray(batch?.assignedUsers) ? batch.assignedUsers : [],
      timelineStages: resolvedLegacyStages,
      durationText: formatStageDuration(resolvedLegacyStages),
      outputs: synthesizedOutputs
    }];
  }, [effectiveRawDays, allocations, liveAllocationsResult, costingData, actualYieldPieces, batch, isCompleted, labTestRequired, netPostEvapMixMl, timelineStages, productStagesMap, baseCostPerMl, productCatalogLookup]);

  const scopedDays = useMemo(() => (
    selectedReportDayNo === 'ALL'
      ? normalizedDays
      : normalizedDays.filter(d => Number(d.dayNo) === Number(selectedReportDayNo))
  ), [normalizedDays, selectedReportDayNo]);

  // ── AGGREGATE METRICS FOR CURRENT SCOPE (ALL DAYS OR SINGLE DAY) ──
  const completedScopeDays = scopedDays.filter(d => d.status !== 'IN_PROGRESS');
  const activeScopeForTotals = completedScopeDays.length > 0 ? completedScopeDays : scopedDays;

  const totalAllocatedMixMl = round2(activeScopeForTotals.reduce((s, d) => s + Number(d.allocatedMixMl || 0), 0));
  const totalWasteMixMl = round2(activeScopeForTotals.reduce((s, d) => s + Number(d.wasteMl || 0), 0));
  const totalAllDaysAllocatedMl = round2(
    normalizedDays.filter(d => d.status !== 'IN_PROGRESS').reduce((s, d) => s + Number(d.allocatedMixMl || 0), 0) ||
    normalizedDays.reduce((s, d) => s + Number(d.allocatedMixMl || 0), 0)
  );
  const remainingTankMixMl = Math.max(0, round2(netPostEvapMixMl - totalAllDaysAllocatedMl));

  const plannedOutput = Number(batch?.quantity || 0);
  const totalExpectedOutput = activeScopeForTotals.reduce((s, d) => s + Number(d.totalExpectedQty || 0), 0) || plannedOutput;
  const actualGood = activeScopeForTotals.reduce((s, d) => s + Number(d.totalOutputQty || 0), 0);
  const totalRejected = activeScopeForTotals.reduce((s, d) => s + Number(d.totalRejectedQty || 0), 0);
  const yieldEfficiency = (selectedReportDayNo === 'ALL' ? plannedOutput : totalExpectedOutput) > 0
    ? round2((actualGood / (selectedReportDayNo === 'ALL' ? plannedOutput : totalExpectedOutput)) * 100)
    : (actualGood > 0 ? 100 : 0);

  // Financials across scoped days
  const directLabourCost = round2(activeScopeForTotals.reduce((s, d) => s + Number(d.labourTotalCost || 0), 0)) || Number(costingData?.labourCost || 0);
  const electricityCost = round2(activeScopeForTotals.reduce((s, d) => s + Number(d.ebTotalCost || 0), 0)) || Number(costingData?.utilityCost || 0);
  const overheadCost = round2(activeScopeForTotals.reduce((s, d) => s + Number(d.overheadAmt || 0), 0)) || Number(costingData?.overheadCost || 0);

  // Product-specific Added RMs cost across scoped days
  const productSpecificRmGroups = useMemo(() => {
    const groups = [];
    scopedDays.forEach(d => {
      (d.outputs || []).forEach((out, oIdx) => {
        const prms = Array.isArray(out.productRms) ? out.productRms : [];
        if (prms.length === 0) return;
        const items = prms.map((prm, pIdx) => {
          const taken = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
          const rate = Number(prm.unitRate ?? prm.rate ?? 0);
          const uom = prm.uom || 'pcs';
          const isMix = prm.addToMix !== false;
          const density = Number(prm.density || 1.0);
          let volMl;
          try { volMl = isMix ? toMl(taken, uom, density) : 0; } catch { volMl = 0; }
          const lots = Array.isArray(prm.allocatedBatches) ? prm.allocatedBatches : [];
          const lotBatchNo = lots.length > 0
            ? lots.map(l => l.lotNumber || l.internalBatchNo).filter(Boolean).join(', ')
            : (prm.lotBatchNo || 'BATCH-DIRECT');
          const expiryDate = prm.expiryDate || lots.find(l => l.expiryDate)?.expiryDate || null;
          return {
            seq: pIdx + 1,
            rmCode: prm.rawMaterialCode || prm.rmCode || `RM-ADD-${pIdx + 1}`,
            rmName: prm.rawMaterialName || prm.rmName || 'Added Ingredient',
            lotBatchNo,
            expiryDate,
            lots,
            takenQty: taken,
            uom,
            unitRate: rate,
            totalCost: Number(prm.totalCost) > 0 ? round2(Number(prm.totalCost)) : round2(taken * rate),
            liquidVolumeMl: volMl,
            isMix,
            purpose: isMix ? 'Liquid Flavour / Addition' : 'Packaging / Assembly'
          };
        });
        groups.push({
          key: `day-${d.dayNo}-out-${out.seq || oIdx}`,
          dayNo: d.dayNo,
          productionDate: d.productionDate,
          dayBatchCode: d.dayBatchCode,
          productName: out.productName,
          productCode: out.productCode || '',
          productCategory: out.productCategory || '',
          productSubcategory: out.productSubcategory || '',
          mouldCode: out.useMould !== false ? (out.mouldCode || 'Standard') : `Bulk (${out.bulkUom || out.uom})`,
          goodPieces: out.actualYield,
          uom: out.uom || 'pcs',
          items,
          totalCost: round2(items.reduce((s, it) => s + it.totalCost, 0))
        });
      });
    });
    return groups;
  }, [scopedDays]);

  const totalAddedRmsCost = round2(productSpecificRmGroups.reduce((s, g) => s + g.totalCost, 0));

  // Scoped base RM cost: full allocated share of consumed pre-evap RM spend at post-evaporation concentration rate.
  // Clamps sub-ml rounding residual cleanly to totalBaseConsumedCost when 100% of post-evap tank is allocated.
  const scopedBaseRmCost = useMemo(() => {
    if (!(totalAllocatedMixMl > 0 && effectiveBasePoolMl > 0)) {
      return totalBaseConsumedCost;
    }
    if (Math.abs(totalAllocatedMixMl - effectiveBasePoolMl) <= 1.0) {
      return totalBaseConsumedCost;
    }
    return round2(totalAllocatedMixMl * baseCostPerMl);
  }, [totalAllocatedMixMl, effectiveBasePoolMl, totalBaseConsumedCost, baseCostPerMl]);

  // Tax coverage summary (from backend taxSummary or base RM lines, read-only)
  const baseTaxSummary = useMemo(() => {
    if (costingData?.taxSummary) return costingData.taxSummary;
    const taxAmt = round2(baseRmLines.reduce((s, l) => s + (l.taxIncluded !== false ? Number(l.taxAmount || 0) : 0), 0));
    const covered = baseRmLines.filter(l => l.taxIncluded !== false && Number(l.gstPercentage || 0) > 0).length;
    const excluded = baseRmLines.filter(l => l.taxIncluded === false && Number(l.gstPercentage || 0) > 0).length;
    return {
      baseExclTax: round2(totalBaseConsumedCost - taxAmt),
      baseTaxAmount: taxAmt,
      baseInclTax: totalBaseConsumedCost,
      coveredLinesCount: covered,
      excludedLinesCount: excluded,
      status: excluded > 0 ? (covered > 0 ? 'PARTIAL_EXCL' : 'EXCL_GST') : 'INCL_GST'
    };
  }, [costingData, baseRmLines, totalBaseConsumedCost]);

  const grandTotalMaterialCost = round2(scopedBaseRmCost + totalAddedRmsCost);

  const totalCost = round2(
    scopedBaseRmCost + totalAddedRmsCost + directLabourCost + electricityCost + overheadCost
  );
  const costPerUnit = actualGood > 0 ? round2(totalCost / actualGood) : 0;

  // Consolidated Product Yield Summary across scoped days
  const consolidatedYieldRows = useMemo(() => {
    const map = new Map();
    scopedDays.forEach(d => {
      (d.outputs || []).forEach(out => {
        const key = `${out.productId || out.productName}__${out.uom || 'pcs'}`;
        if (!map.has(key)) {
          map.set(key, {
            productId: out.productId,
            productName: out.productName,
            productCode: out.productCode || '',
            productCategory: out.productCategory || '',
            productSubcategory: out.productSubcategory || '',
            categoryDisplay: out.categoryDisplay || out.productCategory || '',
            uom: out.uom || 'pcs',
            dayNums: new Set(),
            mixUsedMl: 0,
            expectedQty: 0,
            actualGood: 0,
            rejectOutput: 0,
            totalCost: 0
          });
        }
        const entry = map.get(key);
        entry.dayNums.add(`D${d.dayNo}`);
        entry.mixUsedMl = round2(entry.mixUsedMl + Number(out.allocatedBaseMl || 0));
        entry.expectedQty = round2(entry.expectedQty + Number(out.theoreticalQty || 0));
        entry.actualGood = round2(entry.actualGood + Number(out.actualYield || 0));
        entry.rejectOutput = round2(entry.rejectOutput + Number(out.rejectOutput || 0));
        entry.totalCost = round2(entry.totalCost + Number(out.totalCost || 0));
      });
    });
    return Array.from(map.values()).map(r => ({
      ...r,
      daysLabel: Array.from(r.dayNums).join(', '),
      variance: round2(r.actualGood - r.expectedQty),
      yieldPct: r.expectedQty > 0 ? round2((r.actualGood / r.expectedQty) * 100) : (r.actualGood > 0 ? 100 : 0),
      unitCost: r.actualGood > 0 ? round2(r.totalCost / r.actualGood) : 0
    }));
  }, [scopedDays]);

  // ── ENTIRE RAW MATERIALS CONSUMED IN THIS PRODUCTION (UNIFIED MASTER LIST) ──
  const entireProductionRmLines = useMemo(() => {
    const list = [];
    let seq = 1;

    // 1. Base Raw Materials (Used in Tank Preparation / Formulation)
    const baseDayNo = normalizedDays[0]?.dayNo || 1;
    const baseDayDate = normalizedDays[0]?.productionDate || batch?.startDate || batch?.start_date;
    const baseBatchCode = normalizedDays[0]?.dayBatchCode || batch?.shortBatchCode || batch?.short_batch_code || 'BASE-MIX';

    baseRmLines.forEach((line, bIdx) => {
      const uomClean = formatCleanUom(line.uom, 'kg', line);
      const lots = Array.isArray(line.lots) && line.lots.length > 0 ? line.lots : null;
      const rate = Number(line.unitRate || 0);

      if (lots && lots.length > 1) {
        lots.forEach((lot, lIdx) => {
          const qty = Number(lot.allocatedQty || 0);
          const lotRate = Number(lot.unitRate ?? rate);
          const cost = Number(lot.totalCost) > 0 ? Number(lot.totalCost) : round2(qty * lotRate);
          list.push({
            id: `entire-rm-base-${bIdx}-lot-${lIdx}`,
            seq: seq++,
            sourceType: 'BASE',
            sourceCategory: 'Base Tank Mix',
            categoryBadgeCls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200 border-indigo-200',
            dayNo: baseDayNo,
            dayLabel: `Day ${baseDayNo}`,
            productionDate: baseDayDate,
            dayBatchCode: baseBatchCode,
            rawMaterialCode: line.rawMaterialCode || 'RM',
            rawMaterialName: lIdx === 0 ? line.rawMaterialName : `${line.rawMaterialName} (Lot ${lIdx + 1})`,
            rawMaterialId: line.rawMaterialId,
            usedFor: 'Base Formulation (Tank Mix)',
            usedForSub: 'Primary Formula Pool',
            productName: 'Base Tank Mix',
            productBatchNo: baseBatchCode,
            lotBatchNo: lot.lotNumber || 'BATCH-DIRECT',
            consumedQty: qty,
            uom: formatCleanUom(lot.uom || uomClean, 'kg', line),
            expiryDate: lot.expiryDate || line.expiryDate,
            unitRate: lotRate,
            totalCost: cost,
            isMix: true,
            purpose: 'Base Mix Preparation'
          });
        });
      } else {
        const singleLot = lots?.[0];
        const qty = Number(line.takenQty || 0);
        const cost = Number(line.totalCost) > 0 ? Number(line.totalCost) : round2(qty * rate);
        list.push({
          id: `entire-rm-base-${bIdx}`,
          seq: seq++,
          sourceType: 'BASE',
          sourceCategory: 'Base Tank Mix',
          categoryBadgeCls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200 border-indigo-200',
          dayNo: baseDayNo,
          dayLabel: `Day ${baseDayNo}`,
          productionDate: baseDayDate,
          dayBatchCode: baseBatchCode,
          rawMaterialCode: line.rawMaterialCode || 'RM',
          rawMaterialName: line.rawMaterialName,
          rawMaterialId: line.rawMaterialId,
          usedFor: 'Base Formulation (Tank Mix)',
          usedForSub: 'Primary Formula Pool',
          productName: 'Base Tank Mix',
          productBatchNo: baseBatchCode,
          lotBatchNo: singleLot?.lotNumber || line.lotBatchNo || 'BATCH-DIRECT',
          consumedQty: qty,
          uom: uomClean,
          expiryDate: singleLot?.expiryDate || line.expiryDate,
          unitRate: rate,
          totalCost: cost,
          isMix: true,
          purpose: 'Base Mix Preparation'
        });
      }
    });

    // 2. Product-Specific Added Raw Materials across ALL Days & ALL Outputs
    normalizedDays.forEach(d => {
      (d.outputs || []).forEach((out, oIdx) => {
        const prms = Array.isArray(out.productRms) ? out.productRms : [];
        prms.forEach((prm, pIdx) => {
          const taken = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
          const rate = Number(prm.unitRate ?? prm.rate ?? 0);
          const cost = Number(prm.totalCost) > 0 ? Number(prm.totalCost) : round2(taken * rate);
          const lots = Array.isArray(prm.allocatedBatches) && prm.allocatedBatches.length > 0 ? prm.allocatedBatches : null;
          const isMix = prm.addToMix !== false;
          const uomClean = formatCleanUom(prm.uom, 'pcs', prm);

          if (lots && lots.length > 1) {
            lots.forEach((lot, lIdx) => {
              const lotQty = Number(lot.allocatedQty || 0);
              const lotRate = Number(lot.unitRate ?? rate);
              const lotCost = Number(lot.totalCost) > 0 ? Number(lot.totalCost) : round2(lotQty * lotRate);
              list.push({
                id: `entire-rm-day-${d.dayNo}-out-${oIdx}-prm-${pIdx}-lot-${lIdx}`,
                seq: seq++,
                sourceType: 'PRODUCT_RM',
                sourceCategory: isMix ? 'Product Additive' : 'Packaging & Assembly',
                categoryBadgeCls: isMix
                  ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200 border-purple-200'
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-200',
                dayNo: d.dayNo,
                dayLabel: `Day ${d.dayNo}`,
                productionDate: d.productionDate,
                dayBatchCode: d.dayBatchCode || batch?.shortBatchCode || '—',
                rawMaterialCode: prm.rawMaterialCode || prm.rmCode || `RM-${pIdx + 1}`,
                rawMaterialName: prm.rawMaterialName || prm.rmName || 'Added RM',
                rawMaterialId: prm.rawMaterialId,
                productId: out.productId || out.product_id || null,
                productCode: out.productCode || out.product_code || '',
                productCategory: out.productCategory || '',
                productSubcategory: out.productSubcategory || '',
                usedFor: out.productName,
                usedForSub: `Batch: ${out.productBatchNo || d.dayBatchCode || '—'}`,
                productName: out.productName,
                productBatchNo: out.productBatchNo || d.dayBatchCode || '—',
                lotBatchNo: lot.lotNumber || 'BATCH-DIRECT',
                consumedQty: lotQty,
                uom: formatCleanUom(lot.uom || uomClean, 'pcs', prm),
                expiryDate: lot.expiryDate || prm.expiryDate,
                unitRate: lotRate,
                totalCost: lotCost,
                isMix,
                purpose: isMix ? 'Flavor / Additive' : 'Packaging / Assembly'
              });
            });
          } else {
            const singleLot = lots?.[0];
            list.push({
              id: `entire-rm-day-${d.dayNo}-out-${oIdx}-prm-${pIdx}`,
              seq: seq++,
              sourceType: 'PRODUCT_RM',
              sourceCategory: isMix ? 'Product Additive' : 'Packaging & Assembly',
              categoryBadgeCls: isMix
                ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200 border-purple-200'
                : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-200',
              dayNo: d.dayNo,
              dayLabel: `Day ${d.dayNo}`,
              productionDate: d.productionDate,
              dayBatchCode: d.dayBatchCode || batch?.shortBatchCode || '—',
              rawMaterialCode: prm.rawMaterialCode || prm.rmCode || `RM-${pIdx + 1}`,
              rawMaterialName: prm.rawMaterialName || prm.rmName || 'Added Ingredient',
              rawMaterialId: prm.rawMaterialId,
              productId: out.productId || out.product_id || null,
              productCode: out.productCode || out.product_code || '',
              productCategory: out.productCategory || '',
              productSubcategory: out.productSubcategory || '',
              usedFor: out.productName,
              usedForSub: `Batch: ${out.productBatchNo || d.dayBatchCode || '—'}`,
              productName: out.productName,
              productBatchNo: out.productBatchNo || d.dayBatchCode || '—',
              lotBatchNo: singleLot?.lotNumber || prm.lotBatchNo || 'BATCH-DIRECT',
              consumedQty: taken,
              uom: uomClean,
              expiryDate: singleLot?.expiryDate || prm.expiryDate,
              unitRate: rate,
              totalCost: cost,
              isMix,
              purpose: isMix ? 'Flavor / Additive' : 'Packaging / Assembly'
            });
          }
        });
      });
    });

    return list;
  }, [baseRmLines, normalizedDays, batch]);

  // Section 2 Detailed Ledger strictly excludes Base Formulation (Tank Mix) rows (shown in Section 1)
  const detailedNonBaseRmLines = useMemo(() => (
    entireProductionRmLines.filter(
      row => row.sourceType !== 'BASE' && !/base formulation|tank mix/i.test(String(row.usedFor || row.sourceCategory || ''))
    )
  ), [entireProductionRmLines]);

  // Distinct Raw Material counts for KPI Card 5 (Base, Raw Material Added, Packing)
  const rmCategoryStats = useMemo(() => {
    const baseSet = new Set();
    baseRmLines.forEach((b, idx) => {
      baseSet.add(b.rawMaterialId || b.rawMaterialCode || b.rawMaterialName || `base-${idx}`);
    });
    const addedSet = new Set();
    const packingSet = new Set();
    scopedDays.forEach((d) => {
      (d.outputs || []).forEach((out) => {
        (out.productRms || []).forEach((prm, pIdx) => {
          const key = prm.rawMaterialId || prm.rawMaterialCode || prm.rawMaterialName || `prm-${pIdx}`;
          if (prm.addToMix === false) packingSet.add(key);
          else addedSet.add(key);
        });
      });
    });
    return {
      baseRmCount: baseSet.size,
      addedRmCount: addedSet.size,
      packingRmCount: packingSet.size,
      totalUniqueRmCount: baseSet.size + addedSet.size + packingSet.size
    };
  }, [baseRmLines, scopedDays]);

  // Filtered view for Entire Raw Materials Detailed Ledger (Non-Base)
  const filteredEntireRmLines = useMemo(() => {
    return detailedNonBaseRmLines.filter(row => {
      if (entireRmCategoryFilter === 'ADDED' && !row.isMix) return false;
      if (entireRmCategoryFilter === 'PACKING' && row.isMix) return false;
      if (entireRmDayFilter !== 'ALL' && String(row.dayNo) !== String(entireRmDayFilter)) {
        return false;
      }
      if (entireRmSearch.trim()) {
        const match = fuzzyMatch([
          row.rawMaterialName,
          row.rawMaterialCode,
          row.lotBatchNo,
          row.dayBatchCode,
          row.usedFor,
          row.productCode,
          row.productCategory,
          row.dayLabel,
          row.purpose,
        ], entireRmSearch);
        if (!match) return false;
      }
      return true;
    });
  }, [detailedNonBaseRmLines, entireRmCategoryFilter, entireRmDayFilter, entireRmSearch]);

  const materialTypeOptions = useMemo(
    () => getMaterialTypeOptions(detailedNonBaseRmLines),
    [detailedNonBaseRmLines]
  );

  const groupedRmLedger = useMemo(() => {
    const grouped = buildGroupedUniqueRmLedger(filteredEntireRmLines);
    return sortGroupedRmLedger(grouped, rmLedgerSortBy, rmLedgerSortDir);
  }, [filteredEntireRmLines, rmLedgerSortBy, rmLedgerSortDir]);

  const allRmGroupsCollapsed = groupedRmLedger.length > 0 && groupedRmLedger.every((g) => collapsedRmGroups.has(g.groupKey));
  const toggleAllRmGroups = useCallback(() => {
    setCollapsedRmGroups((prev) => {
      if (groupedRmLedger.length > 0 && groupedRmLedger.every((g) => prev.has(g.groupKey))) {
        return new Set();
      }
      return new Set(groupedRmLedger.map((g) => g.groupKey));
    });
  }, [groupedRmLedger]);

  // ── 21 UNIQUE RAW MATERIALS CONSOLIDATED SUMMARY (SINGLE TABLE ROLLUP) ──
  const uniqueRawMaterialsSummary = useMemo(() => {
    const map = new Map();

    entireProductionRmLines.forEach(row => {
      const key = row.rawMaterialId
        ? `${row.rawMaterialId}__${row.uom || ''}`
        : `${row.rawMaterialCode || 'RM'}__${row.rawMaterialName}__${row.uom || ''}`;

      if (!map.has(key)) {
        map.set(key, {
          key,
          rawMaterialId: row.rawMaterialId,
          rawMaterialCode: row.rawMaterialCode || 'RM',
          rawMaterialName: row.rawMaterialName,
          uom: row.uom || 'pcs',
          sourceTypes: new Set(),
          sourceCategories: new Set(),
          dayNumbers: new Set(),
          dayLabels: new Set(),
          dayBatchCodes: new Set(),
          lotBatchNumbers: new Set(),
          usedForItems: new Set(),
          productNames: new Set(),
          purposes: new Set(),
          totalConsumedQty: 0,
          totalCost: 0,
          entriesCount: 0,
          expiryDates: [],
          unitRates: []
        });
      }

      const item = map.get(key);
      if (row.sourceType) item.sourceTypes.add(row.sourceType);
      if (row.sourceCategory) item.sourceCategories.add(row.sourceCategory);
      if (row.dayNo) item.dayNumbers.add(row.dayNo);
      if (row.dayLabel) item.dayLabels.add(row.dayLabel);
      if (row.dayBatchCode && row.dayBatchCode !== '—') item.dayBatchCodes.add(row.dayBatchCode);
      if (row.lotBatchNo && row.lotBatchNo !== '—') item.lotBatchNumbers.add(row.lotBatchNo);
      if (row.usedFor) item.usedForItems.add(row.usedFor);
      if (row.productName) item.productNames.add(row.productName);
      if (row.purpose) item.purposes.add(row.purpose);
      item.totalConsumedQty = round2(item.totalConsumedQty + Number(row.consumedQty || 0));
      item.totalCost = round2(item.totalCost + Number(row.totalCost || 0));
      item.entriesCount += 1;
      if (row.expiryDate) item.expiryDates.push(row.expiryDate);
      if (Number(row.unitRate || 0) > 0) item.unitRates.push(Number(row.unitRate));
    });

    return Array.from(map.values()).map((item, idx) => {
      let categoryLabel = 'Base Tank Mix';
      let categoryBadgeCls = 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200 border-indigo-200';
      if (item.sourceTypes.has('BASE') && item.sourceTypes.has('PRODUCT_RM')) {
        categoryLabel = 'Multi-Stage (Base & Products)';
        categoryBadgeCls = 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 border-amber-200';
      } else if (item.sourceTypes.has('PRODUCT_RM')) {
        const isPackaging = Array.from(item.sourceCategories).some(c => c.toLowerCase().includes('packaging') || c.toLowerCase().includes('assembly'));
        categoryLabel = isPackaging ? 'Packaging & Assembly' : 'Product Additive / Flavor';
        categoryBadgeCls = isPackaging
          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-200'
          : 'bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200 border-purple-200';
      }

      let earliestExpiry = null;
      if (item.expiryDates.length > 0) {
        const sorted = item.expiryDates
          .map(d => new Date(d))
          .filter(d => !isNaN(d.getTime()))
          .sort((a, b) => a.getTime() - b.getTime());
        if (sorted.length > 0) earliestExpiry = sorted[0].toISOString();
      }

      const avgRate = item.totalConsumedQty > 0
        ? round2(item.totalCost / item.totalConsumedQty)
        : (item.unitRates[0] || 0);

      const daysText = Array.from(item.dayNumbers)
        .sort((a, b) => a - b)
        .map(n => `Day ${n}`)
        .join(', ') || 'Day 1';

      const batchCodesText = Array.from(item.dayBatchCodes).join(', ') || '—';
      const lotsText = Array.from(item.lotBatchNumbers).join(', ') || 'BATCH-DIRECT';
      const usedForText = Array.from(item.usedForItems).join(', ') || 'Base Formulation';

      return {
        seq: idx + 1,
        ...item,
        categoryLabel,
        categoryBadgeCls,
        earliestExpiry,
        avgRate,
        daysText,
        batchCodesText,
        lotsText,
        usedForText
      };
    });
  }, [entireProductionRmLines]);

  // Duration calculation (number of production days, date span & total factory stage hours)
  const dayCount = Math.max(1, normalizedDays.length);
  const firstDate = normalizedDays[0]?.productionDate || batch?.startDate || batch?.start_date;
  const lastDate = normalizedDays[normalizedDays.length - 1]?.productionDate || batch?.completedAt || batch?.endDate || firstDate;
  const dateRangeText = firstDate && lastDate && formatDateDMY(firstDate) !== formatDateDMY(lastDate)
    ? `${formatDateDMY(firstDate)} → ${formatDateDMY(lastDate)}`
    : formatDateDMY(firstDate);
  const durationDaysLabel = `${dayCount} Day${dayCount > 1 ? 's' : ''}`;
  const totalProcessDurationText = formatStageDuration(
    normalizedDays.flatMap(d => (Array.isArray(d.timelineStages) ? d.timelineStages : []))
  );

  // Day short batch codes list (strictly calculated from completed days only)
  const allBatchCodes = Array.from(
    new Set(normalizedDays.map(d => d.dayBatchCode).filter(Boolean))
  ).join(', ') || batch?.shortBatchCode || '—';

  const triggerPdfDownload = (pdfMode = 'full', forceDayNo = null) => {
    const targetDay = forceDayNo !== null
      ? Number(forceDayNo)
      : (selectedReportDayNo === 'ALL' ? null : Number(selectedReportDayNo));
    exportCleanSheetPdf({
      mode: pdfMode || 'full',
      targetDayNo: targetDay,
      companyDetails: liveCompany,
      batch,
      summary: {
        statusText: isCompleted ? (labTestRequired ? 'QC LAB HOLD' : 'COMPLETED') : (batch?.status || 'IN PROGRESS'),
        durationDaysLabel,
        totalProcessDurationText,
        dateRangeText,
        plannedOutput,
        totalExpectedOutput,
        actualGood,
        totalRejected,
        yieldEfficiency,
        productUom,
        preEvapMixVolumeMl,
        totalBeforeEvapMl: preEvapMixVolumeMl,
        evaporationLossMl,
        evaporationPct,
        netPostEvapMixMl,
        mergeStageName,
        totalAllocatedMixMl,
        totalWasteMixMl,
        remainingMixBalanceMl: isCompleted ? 0 : remainingTankMixMl,
        totalBasePreparedCost: totalBaseConsumedCost,
        totalBaseConsumedCost: scopedBaseRmCost,
        baseCostPerMl,
        preEvapCostPerMl,
        evapLossValue,
        baseTaxSummary,
        totalBaseLiquidVolumeMl,
        totalAddedRmsCost,
        totalMaterialCost: grandTotalMaterialCost,
        directLabourCost,
        electricityCost,
        overheadCost,
        totalCost,
        costPerUnit,
        baseRmCount: rmCategoryStats.baseRmCount,
        addedRmCount: rmCategoryStats.addedRmCount,
        packingRmCount: rmCategoryStats.packingRmCount
      },
      baseRmLines,
      entireProductionRmLines: detailedNonBaseRmLines,
      groupedRmLedger: forceDayNo === null ? groupedRmLedger : null,
      rmLedgerSortBy,
      rmLedgerSortDir,
      uniqueRawMaterialsSummary,
      dayEntries: scopedDays,
      yieldRows: consolidatedYieldRows,
      timelineStages,
      productStagesMap,
      canViewCost,
      completionNotes,
      labTestRequired
    });
  };

  usePrintScope('clean-sheet', true);

  const handlePrint = () => {
    triggerScopedPrint('clean-sheet');
  };

  return (
    <div
      data-print-root="true"
      className="space-y-4 sm:space-y-5 print-clean-report font-['Plus_Jakarta_Sans',sans-serif] overflow-x-clip"
    >
      {/* ── CLEAN SHEET PAGE & COLOR-PRESERVING PRINT RULES ── */}
      <style dangerouslySetInnerHTML={{ __html: `
        @page {
          size: A4 portrait;
          margin: 9mm;
        }
        @media print {
          .print-clean-report, .print-clean-report * {
            color-adjust: exact !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-light-force {
            background: #ffffff !important;
            color: #0f172a !important;
            border-color: #cbd5e1 !important;
          }
          .print-light-force * {
            color: #0f172a !important;
          }
          .print-card {
            border: 1px solid #cbd5e1 !important;
            box-shadow: none !important;
            background: white !important;
            color: #0f172a !important;
          }
          .print-break-avoid {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
        }
      `}} />

      {/* ── TOP ACTION BAR (HIDDEN IN PRINT) ── */}
      <div className="no-print flex flex-col gap-3 p-3 sm:p-4 bg-slate-900 text-white rounded-2xl border border-slate-800 shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-600/30 text-emerald-400 border border-emerald-500/50 flex items-center justify-center font-bold">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-extrabold text-base text-white tracking-wide">
                  Clean Sheet — Production, Consumption &amp; Yield Report
                </h2>
                <span className={`text-[10px] font-mono font-black px-2.5 py-0.5 rounded-full border ${
                  isCompleted
                    ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                    : 'bg-indigo-950 text-indigo-300 border-indigo-700'
                }`}>
                  {isCompleted ? 'BATCH FINALIZED ✓' : `${dayCount} DAY${dayCount > 1 ? 'S' : ''} RECORDED`}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Day-wise manufacturing ledger • RM lot batch &amp; expiry traceability • Consolidated yield &amp; cost audit
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSwitchToSteps}
              className="h-8 px-3 text-xs font-bold rounded-xl border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-pointer flex-1 sm:flex-initial"
            >
              <Layers className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Floor Run Steps</span>
            </Button>

            {isCompleted && onReopen && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onReopen}
                className="h-8 px-3 text-xs font-bold rounded-xl border-amber-500/60 text-amber-300 hover:bg-amber-950/40 flex items-center justify-center gap-1.5 cursor-pointer flex-1 sm:flex-initial"
                title="Unlock batch and resume edits in PostgreSQL"
              >
                <Unlock className="w-3.5 h-3.5 shrink-0" />
                <span>Reopen Batch</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrint}
              className="h-8 px-3 text-xs font-bold rounded-xl border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 cursor-pointer flex-1 sm:flex-initial"
              title="Print Clean Sheet Report"
            >
              <Printer className="w-3.5 h-3.5 text-slate-300 shrink-0" />
              <span>Print</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => triggerPdfDownload('full')}
              className="h-8 px-4 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs flex items-center justify-center gap-1.5 cursor-pointer w-full sm:w-auto"
              title="Download Full Clean Sheet PDF"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Download Full PDF</span>
            </Button>
          </div>
        </div>

        {/* Date / Day Filter Bar */}
        {normalizedDays.length > 0 && (
          <div className="flex items-center gap-1.5 pt-2 border-t border-slate-800 flex-wrap text-xs">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1">
              <Calendar className="w-3 h-3 text-indigo-400" />
              Report Scope:
            </span>
            <button
              type="button"
              onClick={() => setSelectedReportDayNo('ALL')}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer border ${
                selectedReportDayNo === 'ALL'
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-xs'
                  : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
              }`}
            >
              All Days ({dayCount} Day{dayCount > 1 ? 's' : ''} Combined)
            </button>
            {normalizedDays.map(d => (
              <button
                key={`filter-day-${d.dayNo}`}
                type="button"
                onClick={() => setSelectedReportDayNo(d.dayNo)}
                className={`px-2.5 py-1 rounded-lg font-mono font-bold text-[11px] transition-all cursor-pointer border ${
                  Number(selectedReportDayNo) === Number(d.dayNo)
                    ? 'bg-emerald-600 text-white border-emerald-500 shadow-xs'
                    : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                Day {d.dayNo} • {formatDateDMY(d.productionDate)} ({d.dayBatchCode})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── OFFICIAL EXECUTIVE CLEAN SHEET CONTAINER ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-8 space-y-5 sm:space-y-6 shadow-sm print-card">

        {/* ── 1. REPORT HEADER WITH LIVE COMPANY, PRODUCTION NO, BATCH NO & DURATION ── */}
        <div className="flex items-start justify-between pb-4 sm:pb-5 border-b-2 border-indigo-600/20 flex-wrap gap-3 sm:gap-4 print-break-avoid">
          <div className="space-y-1.5 max-w-xl min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-slate-900 text-white flex items-center justify-center font-black text-base shadow-sm shrink-0">
                {(liveCompany?.companyName || 'L').slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl lg:text-2xl font-black text-slate-900 dark:text-white uppercase tracking-wider leading-tight break-words">
                  {liveCompany?.companyName || 'Leonex Manufacturing ERP'}
                </h1>
                <p className="text-xs text-indigo-600 dark:text-indigo-400 font-bold uppercase tracking-widest">
                  Standard Production Clean Sheet • Consumption, Lot Traceability &amp; Yield Report
                </p>
              </div>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-0.5 pt-1">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {liveCompany?.companyAddress || 'Factory / Registered Office Address'}
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px] flex-wrap text-slate-500">
                <span>GSTIN: <strong className="text-slate-800 dark:text-slate-200">{liveCompany?.companyGstin || liveCompany?.taxRegNo || '—'}</strong></span>
                <span>•</span>
                <span>PAN: <strong className="text-slate-800 dark:text-slate-200">{liveCompany?.companyPan || '—'}</strong></span>
                <span>•</span>
                <span>Mobile: <strong className="text-slate-800 dark:text-slate-200">{liveCompany?.companyMobile || '—'}</strong></span>
                {liveCompany?.email && (
                  <>
                    <span>•</span>
                    <span>Email: <strong className="text-slate-800 dark:text-slate-200">{liveCompany.email}</strong></span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Production No, Batch No & Duration Stamp */}
          <div className="text-left sm:text-right space-y-1.5 w-full sm:w-auto">
            <div className="inline-flex flex-col items-start sm:items-end bg-slate-900 text-white px-3.5 sm:px-4 py-2 rounded-xl border border-slate-700 shadow-xs max-w-full">
              <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wider">Production No / Order Ref</span>
              <span className="font-mono font-black text-base text-emerald-300">
                {batch?.referenceNo || batch?.reference_no || batch?.batchNo || 'PROD-CURRENT'}
              </span>
              <span className="text-[10.5px] font-mono text-indigo-300">
                Batch Codes: <strong className="text-white">{allBatchCodes}</strong>
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 font-medium flex items-center justify-start sm:justify-end gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold border border-indigo-200 dark:border-indigo-800">
                <Clock className="w-3 h-3" />
                Duration: {durationDaysLabel} ({totalProcessDurationText})
              </span>
              <span>Date Span: <strong className="font-mono text-slate-800 dark:text-slate-100">{dateRangeText}</strong></span>
            </div>
          </div>
        </div>

        {/* Batch Metadata Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3 p-3 sm:p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 text-xs print-break-avoid">
          <div className="min-w-0">
            <span className="block text-[9.5px] uppercase font-bold text-slate-400">Production No</span>
            <span className="font-mono font-black text-slate-900 dark:text-white break-words">{batch?.referenceNo || batch?.batchNo || '—'}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[9.5px] uppercase font-bold text-slate-400">Day Batch Codes</span>
            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 break-words">{allBatchCodes}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[9.5px] uppercase font-bold text-slate-400">Duration (Days)</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 break-words">{durationDaysLabel} • {dateRangeText}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[9.5px] uppercase font-bold text-slate-400">Formulation Base</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 break-words">{batch?.baseName || batch?.base_name || batch?.templateName || 'Standard Base'}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[9.5px] uppercase font-bold text-slate-400">Line &amp; Shift</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 break-words">{batch?.machineLine || batch?.machine_line || 'Main Line'} ({batch?.shift || 'Morning'})</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[9.5px] uppercase font-bold text-slate-400">Status / Crew</span>
            <span className={`font-mono font-bold break-words ${isCompleted ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'}`}>
              {isCompleted ? 'COMPLETED' : (batch?.status?.toUpperCase() || 'ACTIVE')} • {batch?.labourCount || batch?.labour_count || 1} Crew
            </span>
          </div>
        </div>

        {/* Date-Wise Production Schedule & Day Team Allocation Roster */}
        {normalizedDays.length > 0 && (
          <div id="cs-schedule" className="scroll-mt-4 p-3 rounded-xl bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-200/80 dark:border-indigo-900/50 print-break-avoid">
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Date-Wise Production Schedule &amp; Allocated Staff</span>
              </div>
              <span className="text-[10.5px] font-mono font-semibold text-slate-500">
                {normalizedDays.length} Day{normalizedDays.length > 1 ? 's' : ''} Recorded • Click a day to jump
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {normalizedDays.map(d => {
                const staffList = Array.isArray(d.assignedUsers) ? d.assignedUsers : [];
                const dayTheme = getDayColorTheme(d.dayNo);
                return (
                  <button
                    key={`schedule-pill-${d.id || d.dayNo}`}
                    type="button"
                    onClick={() => scrollToCleanSection(`cs-day-${d.dayNo}`)}
                    title={`Jump to Day ${d.dayNo} breakdown`}
                    className={`w-full text-left flex flex-col gap-1 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200/70 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-600 hover:shadow-sm transition-all cursor-pointer text-[11px] ${dayTheme.leftBorderCls}`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className={`font-mono font-black px-2 py-0.5 rounded border text-[10.5px] inline-flex items-center gap-1.5 whitespace-nowrap ${dayTheme.badgeCls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${dayTheme.dotCls}`} />
                        Day {d.dayNo} • {formatDateDMY(d.productionDate)}
                      </span>
                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        Batch: {d.dayBatchCode || '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="text-slate-600 dark:text-slate-300 truncate flex items-center gap-1">
                        <Users className="w-3 h-3 text-emerald-600 shrink-0" />
                        {formatAssignedStaff(staffList, d.completedBy || d.startedBy || batch?.startedBy)}
                      </span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0 inline-flex items-center gap-1">
                        {formatExactQty(d.totalOutputQty)} {productUom}
                        <ArrowUpRight className="w-3 h-3 opacity-60 no-print" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick Section Jump Bar */}
        <div className="no-print flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-[11px]">
          <span className="font-bold uppercase tracking-wider text-[10px] text-slate-500 dark:text-slate-400">
            Quick Navigation (Click cards or sections to scroll):
          </span>
          <div className="flex items-center gap-1.5 flex-wrap font-mono">
            {[
              { id: 'cs-kpi-cards', label: 'Summary KPIs' },
              { id: 'cs-evap-section', label: 'Evap & Tank' },
              { id: 'cs-base-rm-section', label: '1. Base RMs' },
              { id: 'cs-rm-ledger', label: '2. Detailed RM Ledger' },
              { id: 'cs-day-breakdown', label: '3. Day & Product Breakdown' },
              { id: 'cs-yield-section', label: 'Yield & Variance' },
              ...(canViewCost ? [{ id: 'cs-cost-statement', label: '4. Cost Statement' }] : []),
            ].map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => scrollToCleanSection(nav.id)}
                className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 font-semibold transition-colors cursor-pointer"
              >
                {nav.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── 2. EXECUTIVE PERFORMANCE, OUTPUT & COSTING KPI CARDS (3x2 RESPONSIVE GRID) ── */}
        <div id="cs-kpi-cards" className="scroll-mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-3.5 print-break-avoid">
          {/* Card 1: No. of Days Production */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => scrollToCleanSection('cs-day-breakdown')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-day-breakdown'); } }}
            title="Click to scroll to Day-Wise Production Breakdown"
            className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-indigo-50/90 via-indigo-50/40 to-white dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-900 border border-indigo-200/90 dark:border-indigo-800/60 hover:border-indigo-400 dark:hover:border-indigo-500 hover:shadow-md hover:-translate-y-0.5 transition-all shadow-2xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase text-indigo-700 dark:text-indigo-400 tracking-wider">1. No. of Days Production</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                  {totalProcessDurationText}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-indigo-500 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
              </div>
            </div>
            <div className="text-xl font-mono font-black text-indigo-900 dark:text-white tabular-nums">
              {scopedDays.length} Day{scopedDays.length !== 1 ? 's' : ''}
            </div>
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 space-y-1 pt-1.5 border-t border-indigo-200/70 dark:border-indigo-800/40">
              <div className="flex justify-between gap-2"><span className="font-sans text-slate-500 dark:text-slate-400">Date Span:</span><strong className="text-right">{dateRangeText}</strong></div>
              <div className="flex justify-between gap-2"><span className="font-sans text-slate-500 dark:text-slate-400">Batch Codes:</span><strong className="truncate max-w-[160px] text-right">{allBatchCodes}</strong></div>
            </div>
          </div>

          {/* Card 2: Pre-Mix, Evaporation Loss (Qty + ₹ Before & After) & Post-Mix Concentrate */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => scrollToCleanSection('cs-evap-section')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-evap-section'); } }}
            title="Click to scroll to Thermal Evaporation & Tank Mix section"
            className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-amber-50/90 via-amber-50/40 to-white dark:from-amber-950/35 dark:via-slate-900 dark:to-slate-900 border border-amber-200/90 dark:border-amber-800/60 hover:border-amber-400 dark:hover:border-amber-500 hover:shadow-md hover:-translate-y-0.5 transition-all shadow-2xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase text-amber-800 dark:text-amber-300 tracking-wider">2. Pre-Mix, Evap &amp; Post-Mix</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/60">
                  {evaporationPct}% Evap Loss
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-amber-600 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
              </div>
            </div>
            <div className="text-[11.5px] font-mono space-y-1.5 pt-0.5 text-slate-800 dark:text-slate-200">
              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                <span className="font-sans text-[11px] text-slate-600 dark:text-slate-400">Before Evap (Pre-Mix):</span>
                <div className="text-right tabular-nums">
                  <strong>{formatMlWithLtr(totalBeforeEvapMl, 2, true)}</strong>
                  {canViewCost && (
                    <span className="ml-1.5 text-[10.5px] font-black text-indigo-700 dark:text-indigo-300">
                      • ₹{formatIndian(totalBaseConsumedCost)}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2 flex-wrap text-amber-700 dark:text-amber-400">
                <span className="font-sans text-[11px]">Evap Loss ({evaporationPct}%):</span>
                <div className="text-right tabular-nums">
                  <strong>-{formatMlWithLtr(resolvedEvapLossMl, 2, true)}</strong>
                  {canViewCost && (
                    <span
                      className="ml-1.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-300"
                      title="Pre-evap equivalent water-shrinkage value, fully absorbed into concentrated post-mix base rate"
                    >
                      • ₹{formatIndian(evapLossValue)} <span className="font-sans text-[9px] font-normal opacity-80">(absorbed)</span>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2 flex-wrap pt-1 border-t border-amber-200/70 dark:border-amber-800/50 text-emerald-700 dark:text-emerald-400">
                <span className="font-sans text-[11px] font-semibold">After Evap (Post-Mix):</span>
                <div className="text-right tabular-nums">
                  <strong>{formatMlWithLtr(netPostEvapMixMl, 2, true)}</strong>
                  {canViewCost && (
                    <span className="ml-1.5 text-[10.5px] font-black text-emerald-700 dark:text-emerald-300">
                      • ₹{formatIndian(totalBaseConsumedCost)}
                    </span>
                  )}
                </div>
              </div>
              {canViewCost && totalBeforeEvapMl > 0 && (
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                  <span>Rate Shift (Before → After):</span>
                  <span className="font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                    ₹{preEvapCostPerMl.toFixed(4)} → ₹{baseCostPerMl.toFixed(4)}/ml
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Total Production Cost Breakdown (Admin) OR Target & Mix Status (PRODUCTION_STAFF) */}
          {canViewCost ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => scrollToCleanSection('cs-cost-statement')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-cost-statement'); } }}
              title="Click to scroll to Comprehensive Financial Cost Statement"
              className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white border border-slate-800 hover:border-emerald-500/80 hover:shadow-md hover:-translate-y-0.5 transition-all shadow-sm space-y-2 print-light-force"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[10px] font-black uppercase text-emerald-400 tracking-wider">3. Total Production Cost</span>
                <div className="flex items-center gap-1.5">
                  <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                    baseTaxSummary.excludedLinesCount > 0
                      ? 'bg-amber-950/70 text-amber-300 border-amber-700'
                      : 'bg-emerald-950/80 text-emerald-300 border-emerald-700'
                  }`}>
                    {baseTaxSummary.excludedLinesCount > 0
                      ? `Tax Partial (${baseTaxSummary.excludedLinesCount} Excl.)`
                      : baseTaxSummary.baseTaxAmount > 0
                        ? `Incl. GST ₹${formatIndian(baseTaxSummary.baseTaxAmount)}`
                        : 'Tax Covered'}
                  </span>
                  <span className="text-sm font-mono font-black text-emerald-300 tabular-nums">₹{formatIndian(totalCost)}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
                </div>
              </div>
              <div className="text-[11px] font-mono space-y-1 pt-1.5 border-t border-slate-700/80 text-slate-300">
                <div className="flex justify-between gap-2">
                  <span className="font-sans text-slate-400">Base Mix Formulation:</span>
                  <strong className="tabular-nums text-white">₹{formatIndian(scopedBaseRmCost)}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-sans text-slate-400">Added RMs &amp; Packaging:</span>
                  <strong className="tabular-nums">₹{formatIndian(totalAddedRmsCost)}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-sans text-slate-400">Labour | Factory OH:</span>
                  <strong className="tabular-nums">₹{formatIndian(directLabourCost)} | ₹{formatIndian(overheadCost)}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-sans text-slate-400">Electricity &amp; Freezer (EB):</span>
                  <strong className="text-blue-300 tabular-nums">₹{formatIndian(electricityCost)}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => scrollToCleanSection('cs-evap-section')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-evap-section'); } }}
              title="Click to scroll to Mix Flow & Evap Pool"
              className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 hover:border-blue-400 hover:shadow-md hover:-translate-y-0.5 transition-all space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase text-blue-700 dark:text-blue-400 tracking-wider">3. Target &amp; Mix Flow</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">{yieldEfficiency}%</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-blue-600 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
                </div>
              </div>
              <div className="text-xl font-mono font-black text-blue-900 dark:text-white tabular-nums">
                {formatExactQty(selectedReportDayNo === 'ALL' ? plannedOutput : totalExpectedOutput)} {productUom}
              </div>
              <div className="text-[11px] font-mono space-y-1 pt-1.5 border-t border-blue-200/70 text-slate-700 dark:text-slate-300">
                <div className="flex justify-between gap-2"><span>Allocated Mix:</span><strong>{formatMlWithLtr(totalAllocatedMixMl, 2, true)}</strong></div>
                <div className="flex justify-between gap-2"><span>Rejected Qty:</span><strong className="text-rose-600">{formatExactQty(totalRejected)} {productUom}</strong></div>
              </div>
            </div>
          )}

          {/* Card 4: Unit Cost & Efficiency (Admin) OR Quality & Process Status (PRODUCTION_STAFF) */}
          {canViewCost ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => scrollToCleanSection('cs-yield-section')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-yield-section'); } }}
              title="Click to scroll to Output Yield & Unit Cost Variance Report"
              className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-emerald-950 via-emerald-950/95 to-slate-900 text-white border border-emerald-700 hover:border-emerald-400 hover:shadow-md hover:-translate-y-0.5 transition-all shadow-sm space-y-2 print-light-force"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase text-emerald-300 tracking-wider">4. Cost / Unit &amp; Efficiency</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-800 text-emerald-200">{yieldEfficiency}% Eff.</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-emerald-300 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
                </div>
              </div>
              <div className="text-xl font-mono font-black text-emerald-200 tabular-nums">
                ₹{formatIndian(costPerUnit)} <span className="text-xs font-normal text-emerald-400">/ {productUom}</span>
              </div>
              <div className="text-[11px] font-mono space-y-1 pt-1.5 border-t border-emerald-800 text-emerald-200/90">
                <div className="flex justify-between gap-2"><span className="font-sans">Target Planned:</span><strong>{formatExactQty(selectedReportDayNo === 'ALL' ? plannedOutput : totalExpectedOutput)} {productUom}</strong></div>
                <div className="flex justify-between gap-2"><span className="font-sans">Allocated Pool:</span><strong>{formatIndian(totalAllocatedMixMl / 1000, 2)} L</strong></div>
              </div>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => scrollToCleanSection('cs-yield-section')}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-yield-section'); } }}
              title="Click to scroll to Output Yield Report"
              className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 hover:border-slate-400 hover:shadow-md hover:-translate-y-0.5 transition-all space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 tracking-wider">4. Process &amp; QC Status</span>
                <div className="flex items-center gap-1.5">
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${labTestRequired ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {labTestRequired ? 'QC HOLD' : 'CLEARED'}
                  </span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
                </div>
              </div>
              <div className="text-xl font-mono font-black text-slate-900 dark:text-white">
                {isCompleted ? 'COMPLETED' : (batch?.status?.toUpperCase() || 'ACTIVE')}
              </div>
              <div className="text-[11px] font-mono space-y-1 pt-1.5 border-t border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                <div className="flex justify-between gap-2"><span>Line / Shift:</span><strong>{batch?.machineLine || 'Main Line'} ({batch?.shift || 'Morning'})</strong></div>
                <div className="flex justify-between gap-2"><span>Crew Size:</span><strong>{batch?.labourCount || batch?.labour_count || 1} Staff</strong></div>
              </div>
            </div>
          )}

          {/* Card 5: No. of Raw Materials Used (Base, Added RM, Packing) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => {
              setEntireRmCategoryFilter('ALL');
              scrollToCleanSection('cs-rm-ledger');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setEntireRmCategoryFilter('ALL');
                scrollToCleanSection('cs-rm-ledger');
              }
            }}
            title="Click to scroll to Detailed Raw Material Traceability Ledger"
            className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-purple-50/90 via-purple-50/40 to-white dark:from-purple-950/35 dark:via-slate-900 dark:to-slate-900 border border-purple-200/90 dark:border-purple-800/60 hover:border-purple-400 dark:hover:border-purple-500 hover:shadow-md hover:-translate-y-0.5 transition-all shadow-2xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase text-purple-700 dark:text-purple-400 tracking-wider">5. No. of Raw Materials Used</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-200">
                  {rmCategoryStats.totalUniqueRmCount} Unique
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-purple-500 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
              </div>
            </div>
            <div className="text-xl font-mono font-black text-purple-900 dark:text-white tabular-nums">
              {rmCategoryStats.totalUniqueRmCount} Materials
            </div>
            <div className="text-[11px] font-mono space-y-1 pt-1.5 border-t border-purple-200/70 dark:border-purple-800/40 text-slate-700 dark:text-slate-300">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); scrollToCleanSection('cs-base-rm-section'); }}
                className="w-full flex justify-between gap-2 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer text-left"
              >
                <span className="font-sans underline decoration-dotted">Base Raw Materials:</span><strong>{rmCategoryStats.baseRmCount}</strong>
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setEntireRmCategoryFilter('ADDED'); scrollToCleanSection('cs-rm-ledger'); }}
                className="w-full flex justify-between gap-2 hover:text-purple-700 dark:hover:text-purple-300 cursor-pointer text-left"
              >
                <span className="font-sans underline decoration-dotted">Raw Material Added:</span><strong>{rmCategoryStats.addedRmCount}</strong>
              </button>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setEntireRmCategoryFilter('PACKING'); scrollToCleanSection('cs-rm-ledger'); }}
                className="w-full flex justify-between gap-2 hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer text-left"
              >
                <span className="font-sans underline decoration-dotted">Packing Materials:</span><strong>{rmCategoryStats.packingRmCount}</strong>
              </button>
            </div>
          </div>

          {/* Card 6: No. of End Production Yield (Total + Day-Wise Breakdown) */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => scrollToCleanSection('cs-day-breakdown')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); scrollToCleanSection('cs-day-breakdown'); } }}
            title="Click to scroll to Day-Wise End Production Yield Breakdown"
            className="group cursor-pointer p-3.5 sm:p-4 rounded-xl bg-gradient-to-br from-emerald-50/90 via-emerald-50/40 to-white dark:from-emerald-950/35 dark:via-slate-900 dark:to-slate-900 border border-emerald-200/90 dark:border-emerald-800/60 hover:border-emerald-400 dark:hover:border-emerald-500 hover:shadow-md hover:-translate-y-0.5 transition-all shadow-2xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-400 tracking-wider">6. End Production Yield</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300">
                  Rej: {formatExactQty(totalRejected)}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-600 opacity-60 group-hover:opacity-100 transition-opacity no-print" />
              </div>
            </div>
            <div className="text-xl font-mono font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
              {formatExactQty(actualGood)} {productUom}
            </div>
            <div className="text-[11px] font-mono space-y-1 pt-1.5 border-t border-emerald-200/70 dark:border-emerald-800/40 text-slate-700 dark:text-slate-300">
              {scopedDays.map(d => {
                const dayTheme = getDayColorTheme(d.dayNo);
                return (
                  <button
                    key={`kpi-yield-d-${d.dayNo}`}
                    type="button"
                    onClick={(e) => { e.stopPropagation(); scrollToCleanSection(`cs-day-${d.dayNo}`); }}
                    className="w-full flex items-center justify-between gap-2 hover:text-indigo-700 dark:hover:text-indigo-300 cursor-pointer text-left"
                  >
                    <span className="font-sans inline-flex items-center gap-1.5 underline decoration-dotted">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dayTheme.dotCls}`} />
                      Day {d.dayNo} Yield:
                    </span>
                    <strong className="text-emerald-700 dark:text-emerald-300 tabular-nums">{formatExactQty(d.totalOutputQty)} {productUom}</strong>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── 2B. THERMAL EVAPORATION & MULTI-DAY MIX POOL BALANCE ── */}
        <div id="cs-evap-section" className="scroll-mt-4 p-3.5 sm:p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-300/80 dark:border-amber-700/60 space-y-2.5 print-break-avoid">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h3 className="text-xs font-black uppercase text-amber-900 dark:text-amber-200 tracking-wider">
                Thermal Evaporation &amp; Multi-Day Tank Balance
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 px-2.5 py-0.5 rounded-full border border-amber-300 dark:border-amber-700">
                Merge Stage: {mergeStageName}
              </span>
              <button
                type="button"
                onClick={() => scrollToCleanSection('cs-kpi-cards')}
                className="no-print inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" /> Summary
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5 text-xs font-mono pt-1">
            <div className="bg-white/90 dark:bg-slate-900/80 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/40">
              <span className="block text-[9.5px] uppercase font-bold text-slate-500 font-sans">Pre-Evap Mix (Before)</span>
              <span className="text-sm font-black text-slate-800 dark:text-slate-100 block">{formatMlWithLtr(totalBeforeEvapMl, 0)}</span>
              {canViewCost && (
                <span className="block text-[10px] font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                  ₹{formatIndian(totalBaseConsumedCost)} (₹{preEvapCostPerMl.toFixed(4)}/ml)
                </span>
              )}
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 p-2.5 rounded-lg border border-amber-200 dark:border-amber-900/40">
              <span className="block text-[9.5px] uppercase font-bold text-amber-600 dark:text-amber-400 font-sans">Evap Thermal Loss</span>
              <span className="text-sm font-black text-amber-600 dark:text-amber-400 block">-{formatMlWithLtr(resolvedEvapLossMl, 0)}</span>
              {canViewCost ? (
                <span className="block text-[10px] font-bold text-amber-600 dark:text-amber-300 mt-0.5">
                  {evaporationPct}% • ₹{formatIndian(evapLossValue)} absorbed
                </span>
              ) : (
                <span className="block text-[9px] text-amber-600 font-sans">{evaporationPct}% shrinkage</span>
              )}
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 p-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/40">
              <span className="block text-[9.5px] uppercase font-bold text-emerald-600 dark:text-emerald-400 font-sans">Net Post-Evap (After)</span>
              <span className="text-sm font-black text-emerald-700 dark:text-emerald-300 block">{formatMlWithLtr(netPostEvapMixMl, 0)}</span>
              {canViewCost ? (
                <span className="block text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  ₹{formatIndian(totalBaseConsumedCost)} (₹{baseCostPerMl.toFixed(4)}/ml)
                </span>
              ) : (
                <span className="block text-[9px] text-emerald-600 font-sans">Available tank mix</span>
              )}
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 p-2.5 rounded-lg border border-purple-200 dark:border-purple-900/40">
              <span className="block text-[9.5px] uppercase font-bold text-purple-600 dark:text-purple-400 font-sans">Allocated ({scopedDays.length} Day{scopedDays.length > 1 ? 's' : ''})</span>
              <span className="text-sm font-black text-purple-700 dark:text-purple-300 block">{formatMlWithLtr(totalAllocatedMixMl, 0)}</span>
              <span className="block text-[10px] text-purple-600 font-sans mt-0.5">
                {canViewCost ? `₹${formatIndian(scopedBaseRmCost)} • ` : ''}
                {effectiveBasePoolMl > 0 ? `${round2((totalAllocatedMixMl / effectiveBasePoolMl) * 100)}% of tank` : '—'}
              </span>
            </div>

            <div className="bg-white/90 dark:bg-slate-900/80 p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-900/40 col-span-2 sm:col-span-1 min-w-0">
              <span className="block text-[9.5px] uppercase font-bold text-indigo-600 dark:text-indigo-400 font-sans">Unallocated Tank Bal.</span>
              <span className="text-sm font-black text-indigo-700 dark:text-indigo-300 block">{formatMlWithLtr(isCompleted ? 0 : remainingTankMixMl, 0)}</span>
              <span className="block text-[9px] text-slate-500 font-sans mt-0.5">
                {isCompleted ? 'Batch finalized' : (canViewCost && remainingTankMixMl > 0 ? `₹${formatIndian(round2(remainingTankMixMl * baseCostPerMl))} carry-fwd` : (remainingTankMixMl > 0 ? 'Available for next day' : '100% allocated'))}
              </span>
            </div>
          </div>
        </div>

        {/* ── 3. SECTION 1: BASE RAW MATERIAL CONSUMPTION & INVENTORY LOT TRACEABILITY ── */}
        <div id="cs-base-rm-section" className="scroll-mt-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-indigo-600 text-white font-bold text-xs flex items-center justify-center">
                1
              </span>
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Base Raw Material Consumption &amp; Inventory Lot Traceability
              </h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-500 font-mono">
                {baseRmLines.length} Base Materials Used • Tank Preparation &amp; Formulation Valuation
              </span>
              <button
                type="button"
                onClick={() => scrollToCleanSection('cs-kpi-cards')}
                className="no-print inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" /> Summary
              </button>
            </div>
          </div>

          {/* Mobile & Tablet Cards (< lg): Base Raw Material Consumption */}
          <div className="lg:hidden print:hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
            {baseRmLines.length === 0 ? (
              <div className="py-5 px-3 text-center text-xs font-sans text-slate-400">
                No base raw materials recorded yet.
              </div>
            ) : (
              baseRmLines.flatMap((line, idx) => {
                const uomClean = formatCleanUom(line.uom, 'kg', line);
                const lots = Array.isArray(line.lots) && line.lots.length > 0 ? line.lots : null;
                const liquidMl = Number(line.liquidVolumeMl || 0);
                const evaporates = Boolean(line.evaporates);
                const rowFormInfo = baseFormulationStats.rowResults[idx] || { pct: null, isMilkAnchor: false, formatted: '—' };

                const cardItems = lots && lots.length > 1
                  ? lots.map((lot, lIdx) => ({
                      key: `m-base-${idx}-lot-${lIdx}`,
                      code: lIdx === 0 ? (line.rawMaterialCode || 'RM') : '↳ Lot',
                      name: lIdx === 0 ? line.rawMaterialName : `${line.rawMaterialName} (Lot ${lIdx + 1})`,
                      lotNumber: lot.lotNumber,
                      qtyText: formatQtyWithLtr(lot.allocatedQty, formatCleanUom(lot.uom || uomClean, 'kg', line), 2),
                      pctText: formatFormulationPct(calcRowFormulationPct(lot.allocatedQty, formatCleanUom(lot.uom || uomClean, 'kg', line), baseFormulationStats.milkRawBaseQty)),
                      expInfo: getExpiryBadge(lot.expiryDate || line.expiryDate),
                      unitRate: lot.unitRate ?? line.unitRate,
                      gstPercentage: lot.gstPercentage || line.gstPercentage,
                      totalCost: lot.totalCost,
                      liquidText: lIdx === 0 ? formatMlWithLtr(liquidMl, 0) : '—',
                    }))
                  : [{
                      key: `m-base-${line.rawMaterialCode || idx}-${idx}`,
                      code: line.rawMaterialCode || 'RM',
                      name: line.rawMaterialName,
                      lotNumber: lots?.[0]?.lotNumber || line.lotBatchNo || 'BATCH-DIRECT',
                      qtyText: formatQtyWithLtr(line.takenQty, uomClean, 2),
                      pctText: rowFormInfo.formatted,
                      expInfo: getExpiryBadge(lots?.[0]?.expiryDate || line.expiryDate),
                      unitRate: line.unitRate,
                      gstPercentage: line.gstPercentage,
                      totalCost: line.totalCost,
                      liquidText: `${formatMlWithLtr(liquidMl, 0)}${evaporates ? ' (Evap)' : ''}`,
                    }];

                return cardItems.map(item => (
                  <div key={item.key} className="p-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            {item.code}
                          </span>
                          <span className={rowFormInfo.isMilkAnchor
                            ? 'text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-black'
                            : 'text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 font-bold'
                          }>
                            {item.pctText}
                          </span>
                        </div>
                        <div className="font-sans font-extrabold text-slate-900 dark:text-white mt-1 break-words">
                          {item.name}
                        </div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="font-black text-slate-900 dark:text-white">{item.qtyText}</div>
                        {canViewCost && (
                          <div className="font-bold text-emerald-600 dark:text-emerald-400">₹{formatIndian(item.totalCost)}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-mono">
                      <span className="font-bold text-indigo-600 dark:text-indigo-400 break-all">{item.lotNumber}</span>
                      <span className={item.expInfo.cls}>{item.expInfo.label}</span>
                      <span className="text-blue-600 dark:text-blue-400 font-bold">{item.liquidText}</span>
                    </div>

                    {canViewCost && (
                      <div className="text-[10.5px] font-mono text-slate-500 flex items-center justify-between gap-2">
                        <span>Rate: ₹{formatIndian(item.unitRate)} / {uomClean}</span>
                        {Number(item.gstPercentage || 0) > 0 && (
                          <span className="font-sans text-[10px] text-slate-400">
                            {line.taxIncluded !== false ? `Incl. ${item.gstPercentage}% GST` : `Excl. ${item.gstPercentage}% GST`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ));
              })
            )}

            <div className="p-3 bg-slate-900 dark:bg-slate-950 text-white font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-sans uppercase font-black tracking-wider text-indigo-300">
                  TOTAL: {baseRmLines.length} Base Materials
                </span>
                <span className="font-black text-indigo-300">{baseFormulationStats.totalFormatted}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-800">
                <div>
                  <span className="block text-[9.5px] font-sans text-slate-400 uppercase">Qty</span>
                  <span className="font-black text-white">{baseUomEntries.length === 1 ? formatQtyWithLtr(totalBaseTakenQty, baseUomEntries[0][0], 2) : formatIndian(totalBaseTakenQty)}</span>
                </div>
                <div>
                  <span className="block text-[9.5px] font-sans text-slate-400 uppercase">Liquid / Evap</span>
                  <span className="font-black text-sky-300">{formatMlWithLtr(totalBaseLiquidVolumeMl, 0)}</span>
                </div>
                {canViewCost && (
                  <div className="col-span-2 sm:col-span-1">
                    <span className="block text-[9.5px] font-sans text-slate-400 uppercase">
                      Total Base {baseTaxSummary.baseTaxAmount > 0 ? `(Incl. ₹${formatIndian(baseTaxSummary.baseTaxAmount)} GST)` : ''}
                    </span>
                    <span className="font-black text-emerald-300 text-sm">₹{formatIndian(totalBaseConsumedCost)}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="hidden lg:block print:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Raw Material Name</th>
                  <th className="py-2.5 px-3 font-mono">RM Batch / Lot No</th>
                  <th className="py-2.5 px-3 text-right">Consumed Qty</th>
                  <th className="py-2.5 px-3 text-right" title="Ingredient % based on Milk Raw = 100% (1 L ≈ 1 kg)">Formulation %</th>
                  <th className="py-2.5 px-3 text-center">Expiry Date</th>
                  {canViewCost && <th className="py-2.5 px-3 text-right">Unit Rate</th>}
                  {canViewCost && <th className="py-2.5 px-3 text-right">Total Cost</th>}
                  <th className="py-2.5 px-3 text-right">Liquid / Evap</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                {baseRmLines.length === 0 ? (
                  <tr>
                    <td colSpan={canViewCost ? 9 : 7} className="py-4 px-3 text-center font-sans text-slate-400">
                      No base raw materials recorded yet.
                    </td>
                  </tr>
                ) : (
                  baseRmLines.flatMap((line, idx) => {
                    const uomClean = formatCleanUom(line.uom, 'kg', line);
                    const lots = Array.isArray(line.lots) && line.lots.length > 0 ? line.lots : null;
                    const liquidMl = Number(line.liquidVolumeMl || 0);
                    const evaporates = Boolean(line.evaporates);
                    const rowFormInfo = baseFormulationStats.rowResults[idx] || { pct: null, isMilkAnchor: false, formatted: '—' };

                    if (lots && lots.length > 1) {
                      return lots.map((lot, lIdx) => {
                        const expInfo = getExpiryBadge(lot.expiryDate || line.expiryDate);
                        const lotUomClean = formatCleanUom(lot.uom || uomClean, 'kg', line);
                        const lotPctText = formatFormulationPct(
                          calcRowFormulationPct(lot.allocatedQty, lotUomClean, baseFormulationStats.milkRawBaseQty)
                        );
                        return (
                          <tr key={`base-rm-${idx}-lot-${lIdx}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                            <td className="py-2 px-3 text-slate-500 font-bold">{lIdx === 0 ? (line.rawMaterialCode || 'RM') : '↳ Lot'}</td>
                            <td className="py-2 px-3 font-sans font-extrabold text-slate-900 dark:text-white">
                              {lIdx === 0 ? line.rawMaterialName : `${line.rawMaterialName} (Lot ${lIdx + 1})`}
                            </td>
                            <td className="py-2 px-3 font-black text-indigo-600 dark:text-indigo-400">{lot.lotNumber}</td>
                            <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                              {formatQtyWithLtr(lot.allocatedQty, lotUomClean, 2)}
                            </td>
                            <td className="py-2 px-3 text-right font-bold">
                              <span className={rowFormInfo.isMilkAnchor
                                ? 'px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-black'
                                : 'text-slate-700 dark:text-slate-300'
                              }>
                                {lotPctText}
                              </span>
                            </td>
                            <td className={`py-2 px-3 text-center ${expInfo.cls}`}>{expInfo.label}</td>
                            {canViewCost && (
                              <td className="py-2 px-3 text-right">
                                <div>₹{formatIndian(lot.unitRate ?? line.unitRate)} / {uomClean}</div>
                                {Number(lot.gstPercentage || line.gstPercentage || 0) > 0 && (
                                  <div className="text-[9px] text-slate-400 font-sans">
                                    {line.taxIncluded !== false ? `Incl. ${lot.gstPercentage || line.gstPercentage}% GST` : `Excl. ${lot.gstPercentage || line.gstPercentage}% GST`}
                                  </div>
                                )}
                              </td>
                            )}
                            {canViewCost && <td className="py-2 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400">₹{formatIndian(lot.totalCost)}</td>}
                            <td className="py-2 px-3 text-right text-blue-600 dark:text-blue-400">{lIdx === 0 ? formatMlWithLtr(liquidMl, 0) : '—'}</td>
                          </tr>
                        );
                      });
                    }

                    const singleLot = lots?.[0];
                    const expInfo = getExpiryBadge(singleLot?.expiryDate || line.expiryDate);
                    return [(
                      <tr key={`base-rm-${line.rawMaterialCode || idx}-${idx}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 text-slate-500 font-bold">{line.rawMaterialCode || 'RM'}</td>
                        <td className="py-2.5 px-3 font-sans font-extrabold text-slate-900 dark:text-white">{line.rawMaterialName}</td>
                        <td className="py-2.5 px-3 font-black text-indigo-600 dark:text-indigo-400">{singleLot?.lotNumber || line.lotBatchNo || 'BATCH-DIRECT'}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white">{formatQtyWithLtr(line.takenQty, uomClean, 2)}</td>
                        <td className="py-2.5 px-3 text-right font-bold">
                          <span className={rowFormInfo.isMilkAnchor
                            ? 'px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-black'
                            : 'text-indigo-700 dark:text-indigo-300'
                          }>
                            {rowFormInfo.formatted}
                          </span>
                        </td>
                        <td className={`py-2.5 px-3 text-center ${expInfo.cls}`}>{expInfo.label}</td>
                        {canViewCost && (
                          <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                            <div>₹{formatIndian(line.unitRate)} / {uomClean}</div>
                            {Number(line.gstPercentage || 0) > 0 && (
                              <div className="text-[9px] text-slate-400 font-sans">
                                {line.taxIncluded !== false ? `Incl. ${line.gstPercentage}% GST` : `Excl. ${line.gstPercentage}% GST`}
                              </div>
                            )}
                          </td>
                        )}
                        {canViewCost && <td className="py-2.5 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400">₹{formatIndian(line.totalCost)}</td>}
                        <td className="py-2.5 px-3 text-right text-blue-600 dark:text-blue-400 font-bold">
                          {formatMlWithLtr(liquidMl, 0)} {evaporates ? '(Evap)' : ''}
                        </td>
                      </tr>
                    )];
                  })
                )}
              </tbody>
              <tfoot className="bg-slate-900 dark:bg-slate-950 text-white font-black border-t-2 border-slate-900 dark:border-slate-700 font-mono text-xs">
                <tr className="divide-x divide-slate-700/80">
                  <td colSpan={3} className="py-3 px-3 font-sans uppercase font-black tracking-wider text-indigo-300 text-xs">
                    TOTAL: {baseRmLines.length} Base Materials
                  </td>
                  <td className="py-3 px-3 text-right font-black text-white text-xs sm:text-[13px] tabular-nums">
                    <div>{baseUomEntries.length === 1 ? formatQtyWithLtr(totalBaseTakenQty, baseUomEntries[0][0], 2) : formatIndian(totalBaseTakenQty)}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-black text-indigo-300 text-xs sm:text-[13px] tabular-nums">
                    {baseFormulationStats.totalFormatted}
                  </td>
                  <td className="py-3 px-3 text-center font-bold text-slate-300">—</td>
                  {canViewCost && (
                    <td className="py-3 px-3 text-right font-black text-slate-100">
                      <div className="font-sans uppercase tracking-wide text-[11px]">Total Base:</div>
                      {baseTaxSummary.baseTaxAmount > 0 && (
                        <div className="text-[10px] font-sans font-bold text-emerald-300">
                          Incl. ₹{formatIndian(baseTaxSummary.baseTaxAmount)} GST
                        </div>
                      )}
                    </td>
                  )}
                  {canViewCost && (
                    <td className="py-3 px-3 text-right text-emerald-300 font-black text-sm tabular-nums">
                      ₹{formatIndian(totalBaseConsumedCost)}
                    </td>
                  )}
                  <td className="py-3 px-3 text-right text-sky-300 font-black text-xs sm:text-[13px] tabular-nums">
                    {formatMlWithLtr(totalBaseLiquidVolumeMl, 0)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Audited Multi-Day Base Mix Allocation Callout */}
          <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 text-xs font-mono">
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2 pb-2 border-b border-indigo-200/80 dark:border-indigo-900/40">
              <span className="font-sans font-bold text-indigo-900 dark:text-indigo-200 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                <Factory className="w-3.5 h-3.5 text-indigo-600" />
                Base Mix Allocation Audit &amp; Multi-Day Economics
              </span>
              {canViewCost && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] text-indigo-700 dark:text-indigo-300 font-bold bg-white dark:bg-slate-900 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                    Post-Evap Rate: ₹{baseCostPerMl.toFixed(4)} / ml (Pre: ₹{preEvapCostPerMl.toFixed(4)}/ml)
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                    baseTaxSummary.excludedLinesCount > 0
                      ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700'
                  }`}>
                    {baseTaxSummary.baseTaxAmount > 0
                      ? `GST Covered: ₹${formatIndian(baseTaxSummary.baseTaxAmount)} (Excl: ₹${formatIndian(baseTaxSummary.baseExclTax)})`
                      : (baseTaxSummary.excludedLinesCount > 0 ? 'Mixed Tax Lines' : 'PO/Master Tax-Incl. Rates')}
                  </span>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/40">
                <span className="block text-[9.5px] uppercase font-bold text-slate-500 font-sans">1. Base Mix Prepared (Post-Evap Tank)</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">{formatMlWithLtr(netPostEvapMixMl, 0)}</span>
                {canViewCost && (
                  <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                    ₹{formatIndian(totalBaseConsumedCost)} full pre-evap RM spend
                  </span>
                )}
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/40">
                <span className="block text-[9.5px] uppercase font-bold text-purple-600 dark:text-purple-400 font-sans">2. Allocated Mix Consumed ({durationDaysLabel})</span>
                <span className="text-sm font-black text-purple-700 dark:text-purple-300">{formatMlWithLtr(totalAllocatedMixMl, 0)}</span>
                <span className="block text-[10px] text-purple-600 dark:text-purple-400 font-bold">
                  {canViewCost ? `₹${formatIndian(scopedBaseRmCost)} (${round2(effectiveBasePoolMl > 0 ? Math.min(100, (totalAllocatedMixMl / effectiveBasePoolMl) * 100) : 0)}% of tank)` : `${round2(effectiveBasePoolMl > 0 ? Math.min(100, (totalAllocatedMixMl / effectiveBasePoolMl) * 100) : 0)}% of tank pool`}
                </span>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-indigo-200/70 dark:border-indigo-900/40">
                <span className="block text-[9.5px] uppercase font-bold text-amber-600 dark:text-amber-400 font-sans">3. Unallocated Tank Balance</span>
                <span className="text-sm font-black text-amber-700 dark:text-amber-300">{formatMlWithLtr(isCompleted ? 0 : remainingTankMixMl, 0)}</span>
                <span className="block text-[10px] text-slate-500 font-sans">
                  {isCompleted ? 'Batch finalized' : (canViewCost ? `₹${formatIndian(Math.max(0, round2(totalBaseConsumedCost - scopedBaseRmCost)))} available for next day` : 'Available for next day')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── 4. SECTION 2: ENTIRE RAW MATERIAL CONSUMPTION & LOT TRACEABILITY — GROUPED UNIQUE RM LEDGER ── */}
        <div id="cs-rm-ledger" className="scroll-mt-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-emerald-600 text-white font-bold text-xs flex items-center justify-center">
                2
              </span>
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Entire Raw Material Consumption &amp; Lot Traceability — Detailed Ledger
              </h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-500 font-mono">
                {groupedRmLedger.length} Unique Raw Materials • {filteredEntireRmLines.length} Usage Entries Across {normalizedDays.length} Day{normalizedDays.length > 1 ? 's' : ''}
              </span>
              <button
                type="button"
                onClick={() => scrollToCleanSection('cs-kpi-cards')}
                className="no-print inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" /> Summary
              </button>
            </div>
          </div>

          {/* Search, Material Type Filter, Multi-Day Filter, Sort & Collapse Toolbar */}
          <div className="no-print p-3.5 bg-slate-50/90 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              {/* Search Bar */}
              <div className="flex items-center gap-2 flex-1 max-w-lg">
                <div className="relative w-full">
                  <input
                    type="text"
                    value={entireRmSearch}
                    onChange={(e) => setEntireRmSearch(e.target.value)}
                    placeholder="Search RM code, raw material name, lot no, batch, product, or day..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-hidden focus:ring-1 focus:ring-emerald-500 font-mono"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                </div>
                {entireRmSearch && (
                  <button
                    type="button"
                    onClick={() => setEntireRmSearch('')}
                    className="px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-200 hover:text-slate-900 bg-slate-200 dark:bg-slate-700 rounded-lg shrink-0 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Sort Controls & Expand/Collapse */}
              <div className="flex items-center gap-2 flex-wrap w-full lg:w-auto">
                <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 font-mono text-[11px] max-w-full min-w-0 flex-1 sm:flex-none">
                  <ArrowUpDown className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="font-sans text-[10.5px] font-bold text-slate-500 uppercase">Sort:</span>
                  <SearchableSelect
                    value={rmLedgerSortBy}
                    onChange={(e) => handleRmLedgerSort(e.target.value)}
                    aria-label="Sort raw material ledger"
                    className="bg-transparent text-slate-800 dark:text-slate-100 font-bold focus:outline-hidden cursor-pointer min-w-0 flex-1 truncate"
                  >
                    <option value="rmCode" className="dark:bg-slate-900">RM Code</option>
                    <option value="rmName" className="dark:bg-slate-900">Raw Material Name</option>
                    <option value="consumedQty" className="dark:bg-slate-900">Consumed Qty</option>
                    {canViewCost && <option value="totalCost" className="dark:bg-slate-900">Total Cost (₹)</option>}
                    <option value="materialType" className="dark:bg-slate-900">Material Type</option>
                    <option value="usageCount" className="dark:bg-slate-900">Products / Usage Count</option>
                    <option value="dayDate" className="dark:bg-slate-900">Day &amp; Date</option>
                  </SearchableSelect>
                  <button
                    type="button"
                    onClick={() => setRmLedgerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                    title={rmLedgerSortDir === 'asc' ? 'Ascending order (click to reverse)' : 'Descending order (click to reverse)'}
                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 font-black hover:bg-emerald-50 dark:hover:bg-emerald-950/60 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {rmLedgerSortDir === 'asc' ? '↑ Asc' : '↓ Desc'}
                  </button>
                </div>

                {groupedRmLedger.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAllRmGroups}
                    className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-mono text-[11px] font-bold hover:border-indigo-400 cursor-pointer w-full sm:w-auto shrink-0"
                  >
                    {allRmGroupsCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>{allRmGroupsCollapsed ? 'Expand All' : 'Collapse All'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
              {/* Material Type Filter Pills */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <Filter className="w-3 h-3 text-emerald-600" /> Material Type:
                </span>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/90 dark:bg-slate-700 font-mono text-[11px] flex-wrap">
                  {materialTypeOptions.map(tab => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setEntireRmCategoryFilter(tab.id)}
                      className={`px-2.5 py-1 rounded-md font-bold transition-all cursor-pointer ${
                        entireRmCategoryFilter === tab.id
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  ))}
                </div>
              </div>

              {/* Multi-Day Color-Coded Day Filter */}
              {normalizedDays.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Day Color Key:</span>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/90 dark:bg-slate-700 font-mono text-[11px] flex-wrap gap-0.5">
                    {normalizedDays.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setEntireRmDayFilter('ALL')}
                        className={`px-2 py-1 rounded-md font-bold transition-all cursor-pointer ${
                          entireRmDayFilter === 'ALL'
                            ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                        }`}
                      >
                        All Days
                      </button>
                    )}
                    {normalizedDays.map(d => {
                      const dTheme = getDayColorTheme(d.dayNo);
                      const isDayActive = normalizedDays.length === 1 || entireRmDayFilter === String(d.dayNo);
                      return (
                        <button
                          key={`entire-day-btn-${d.dayNo}`}
                          type="button"
                          onClick={() => {
                            if (normalizedDays.length > 1) {
                              setEntireRmDayFilter((prev) => prev === String(d.dayNo) ? 'ALL' : String(d.dayNo));
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-bold transition-all ${
                            normalizedDays.length > 1 ? 'cursor-pointer' : 'cursor-default'
                          } ${
                            isDayActive
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs ring-1 ring-slate-300 dark:ring-slate-600'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 opacity-75'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${dTheme.dotCls}`} />
                          <span>Day {d.dayNo} • {formatDateDMY(d.productionDate)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {/* Mobile & Tablet Cards (< lg): Grouped RM Consumption Ledger */}
            <div className="lg:hidden print:hidden space-y-2.5">
              {groupedRmLedger.length === 0 ? (
                <div className="py-8 px-3 text-center text-xs font-sans text-slate-400 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  No raw materials match the selected filters.
                </div>
              ) : (
                groupedRmLedger.map((group) => {
                  const isCollapsed = collapsedRmGroups.has(group.groupKey);
                  const groupExpInfo = group.earliestExpiry ? getExpiryBadge(group.earliestExpiry) : null;
                  const productsSummaryText = (group.productsSummary && group.productsSummary.length > 0
                    ? group.productsSummary.map((p) => {
                        const tag = formatProductCodeCategoryLabel(p);
                        return tag ? `${p.productName} (${tag})` : p.productName;
                      })
                    : group.rows.map((r) => r.usedFor).filter((v, i, a) => v && a.indexOf(v) === i)
                  ).join(', ');

                  return (
                    <div
                      key={`m-grp-${group.groupKey}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs"
                    >
                      {/* Group Accordion Header */}
                      <button
                        type="button"
                        onClick={() => toggleRmGroupCollapse(group.groupKey)}
                        className="w-full text-left p-3 bg-slate-100/95 dark:bg-slate-800/90 hover:bg-indigo-50/60 dark:hover:bg-slate-800 transition-colors space-y-2 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex items-start gap-1.5">
                            {isCollapsed
                              ? <ChevronRight className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                              : <ChevronDown className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[10.5px] font-black px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-300">
                                  {group.rawMaterialCode}
                                </span>
                                <span className="font-sans font-black text-slate-900 dark:text-white text-xs break-words">
                                  {group.rawMaterialName}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                  {group.usageCount} Usage{group.usageCount > 1 ? 's' : ''} • {group.lotCount} Lot{group.lotCount > 1 ? 's' : ''}
                                </span>
                                {group.daySummaries.map((ds) => (
                                  <span
                                    key={`m-grp-day-${group.groupKey}-${ds.dayNo}`}
                                    className={`inline-flex items-center gap-1 text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border whitespace-nowrap ${ds.colorTheme.badgeCls}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${ds.colorTheme.dotCls}`} />
                                    Day {ds.dayNo}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="text-right font-mono shrink-0">
                            <div className="font-black text-slate-900 dark:text-white text-xs">
                              {group.hasMixedUom
                                ? group.uomTotals.map((ut) => (
                                    <div key={`m-ut-${group.groupKey}-${ut.uom}`}>{formatQtyWithLtr(ut.qty, ut.uom, 2)}</div>
                                  ))
                                : formatQtyWithLtr(group.primaryQty, group.primaryUom, 2)}
                            </div>
                            {canViewCost && (
                              <div className="font-black text-emerald-700 dark:text-emerald-300 text-xs mt-0.5">
                                ₹{formatIndian(group.totalCost, 2)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70 text-[10.5px]">
                          <div className="flex items-center gap-1 flex-wrap font-sans">
                            {group.hasMix && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold border bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200 border-purple-200">
                                Product Additive
                              </span>
                            )}
                            {group.hasPacking && (
                              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold border bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-200">
                                Packaging &amp; Assembly
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[10px]">
                            {groupExpInfo && <span className={groupExpInfo.cls}>{groupExpInfo.label}</span>}
                            {canViewCost && (
                              <span className="font-bold text-slate-700 dark:text-slate-300">
                                {group.effectiveRate
                                  ? `₹${formatIndian(group.effectiveRate.rate, 2)}/${group.effectiveRate.uom}${group.effectiveRate.isWeighted ? ' Avg' : ''}`
                                  : 'Mixed'}
                              </span>
                            )}
                          </div>
                        </div>

                        {productsSummaryText && (
                          <div className="text-[10.5px] font-sans text-slate-600 dark:text-slate-300 line-clamp-2">
                            <strong className="text-slate-700 dark:text-slate-200">{group.productCount} Target Product{group.productCount !== 1 ? 's' : ''}:</strong> {productsSummaryText}
                          </div>
                        )}
                      </button>

                      {/* Expanded Child Rows */}
                      {!isCollapsed && (
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {group.rows.map((row, rIdx) => {
                            const expInfo = getExpiryBadge(row.expiryDate);
                            const dayTheme = row.dayTheme || getDayColorTheme(row.dayNo);
                            return (
                              <div
                                key={row.id || `m-entire-rm-${group.groupKey}-${rIdx}`}
                                className={`p-3 space-y-2 text-xs font-mono ${dayTheme.leftBorderCls} ${dayTheme.rowTintCls}`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border whitespace-nowrap ${dayTheme.badgeCls}`}>
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dayTheme.dotCls}`} />
                                      <span>{row.dayLabel} • {formatDateDMY(row.productionDate)}</span>
                                    </span>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                      Batch: <strong className="text-slate-700 dark:text-slate-200">{row.dayBatchCode || '—'}</strong>
                                    </span>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <div className="font-bold text-slate-900 dark:text-white">{formatQtyWithLtr(row.consumedQty, row.uom, 2)}</div>
                                    {canViewCost && (
                                      <div className="font-bold text-emerald-600 dark:text-emerald-400">₹{formatIndian(row.totalCost, 2)}</div>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-black text-indigo-700 dark:text-indigo-300 text-[10.5px] break-all">
                                    {row.lotBatchNo}
                                  </span>
                                  <span className={`font-sans inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${row.categoryBadgeCls}`}>
                                    {row.sourceCategory}
                                  </span>
                                </div>

                                <div className="font-sans">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenProductPage(row)}
                                      className="group inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-xs text-left cursor-pointer"
                                    >
                                      <span className="group-hover:underline break-words">{row.usedFor}</span>
                                      <ExternalLink className="w-3 h-3 text-indigo-500 shrink-0" />
                                    </button>
                                    <ProductMetaPills code={row.productCode} category={row.productCategory} />
                                  </div>
                                  {row.usedForSub && (
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 break-all">
                                      {row.usedForSub}
                                    </div>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800 text-[10.5px]">
                                  <span className={expInfo.cls}>Exp: {expInfo.label}</span>
                                  {canViewCost && (
                                    <span className="text-slate-600 dark:text-slate-400">
                                      Rate: ₹{formatIndian(row.unitRate, 2)} / {row.uom}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Totals Summary Strip */}
              <div className="p-3 rounded-xl bg-slate-900 dark:bg-slate-950 text-white font-mono text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-sans font-black uppercase tracking-wider text-emerald-300">
                    TOTAL: {groupedRmLedger.length} Unique RMs • {filteredEntireRmLines.length} Usages
                  </span>
                  <span className="text-[10.5px] text-slate-300 font-bold">
                    Added: {filteredEntireRmLines.filter(r => r.isMix).length} • Pkg: {filteredEntireRmLines.filter(r => !r.isMix).length}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800 flex-wrap">
                  <div>
                    <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Total Consumed Sum</span>
                    <span className="font-black text-white">{formatIndian(filteredEntireRmLines.reduce((s, r) => s + Number(r.consumedQty || 0), 0), 2)}</span>
                  </div>
                  {canViewCost && (
                    <div className="text-right">
                      <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Grand Total RM Cost</span>
                      <span className="font-black text-emerald-300 text-sm">
                        ₹{formatIndian(filteredEntireRmLines.reduce((s, r) => s + Number(r.totalCost || 0), 0), 2)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="hidden lg:block print:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs bg-white dark:bg-slate-900">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white font-bold border-b border-slate-800 text-[10.5px] uppercase tracking-wide">
                    <th className="py-2.5 px-3 w-[165px]">
                      <button
                        type="button"
                        onClick={() => handleRmLedgerSort('rmCode')}
                        className={`inline-flex items-center gap-1 uppercase cursor-pointer hover:text-emerald-300 ${
                          rmLedgerSortBy === 'rmCode' ? 'text-emerald-300' : ''
                        }`}
                      >
                        <span>RM Code / Day</span>
                        <ArrowUpDown className="w-3 h-3 no-print" />
                        {rmLedgerSortBy === 'rmCode' && <span className="font-mono no-print">{rmLedgerSortDir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 min-w-[215px] font-sans">
                      <button
                        type="button"
                        onClick={() => handleRmLedgerSort('rmName')}
                        className={`inline-flex items-center gap-1 uppercase cursor-pointer hover:text-emerald-300 ${
                          rmLedgerSortBy === 'rmName' ? 'text-emerald-300' : ''
                        }`}
                      >
                        <span>Raw Material / RM Lot No</span>
                        <ArrowUpDown className="w-3 h-3 no-print" />
                        {rmLedgerSortBy === 'rmName' && <span className="font-mono no-print">{rmLedgerSortDir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 min-w-[195px] font-sans">
                      <button
                        type="button"
                        onClick={() => handleRmLedgerSort('usageCount')}
                        className={`inline-flex items-center gap-1 uppercase cursor-pointer hover:text-emerald-300 ${
                          rmLedgerSortBy === 'usageCount' ? 'text-emerald-300' : ''
                        }`}
                      >
                        <span>Used For / Target Product</span>
                        <ArrowUpDown className="w-3 h-3 no-print" />
                        {rmLedgerSortBy === 'usageCount' && <span className="font-mono no-print">{rmLedgerSortDir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleRmLedgerSort('consumedQty')}
                        className={`inline-flex items-center justify-end gap-1 w-full uppercase cursor-pointer hover:text-emerald-300 ${
                          rmLedgerSortBy === 'consumedQty' ? 'text-emerald-300' : ''
                        }`}
                      >
                        <span>Consumed Qty</span>
                        <ArrowUpDown className="w-3 h-3 no-print" />
                        {rmLedgerSortBy === 'consumedQty' && <span className="font-mono no-print">{rmLedgerSortDir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap">Lot Expiry</th>
                    <th className="py-2.5 px-3 text-center font-sans whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleRmLedgerSort('materialType')}
                        className={`inline-flex items-center justify-center gap-1 w-full uppercase cursor-pointer hover:text-emerald-300 ${
                          rmLedgerSortBy === 'materialType' ? 'text-emerald-300' : ''
                        }`}
                      >
                        <span>Material Type</span>
                        <ArrowUpDown className="w-3 h-3 no-print" />
                        {rmLedgerSortBy === 'materialType' && <span className="font-mono no-print">{rmLedgerSortDir === 'asc' ? '↑' : '↓'}</span>}
                      </button>
                    </th>
                    {canViewCost && <th className="py-2.5 px-3 text-right whitespace-nowrap">Unit Rate</th>}
                    {canViewCost && (
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleRmLedgerSort('totalCost')}
                          className={`inline-flex items-center justify-end gap-1 w-full uppercase cursor-pointer hover:text-emerald-300 ${
                            rmLedgerSortBy === 'totalCost' ? 'text-emerald-300' : ''
                          }`}
                        >
                          <span>Total Cost</span>
                          <ArrowUpDown className="w-3 h-3 no-print" />
                          {rmLedgerSortBy === 'totalCost' && <span className="font-mono no-print">{rmLedgerSortDir === 'asc' ? '↑' : '↓'}</span>}
                        </button>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono text-[11.5px]">
                  {groupedRmLedger.length === 0 ? (
                    <tr>
                      <td colSpan={canViewCost ? 8 : 6} className="py-8 px-3 text-center font-sans text-slate-400">
                        No raw materials match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    groupedRmLedger.map((group) => {
                      const isCollapsed = collapsedRmGroups.has(group.groupKey);
                      const groupExpInfo = group.earliestExpiry ? getExpiryBadge(group.earliestExpiry) : null;
                      return (
                        <Fragment key={group.groupKey}>
                          {/* Unique Raw Material Summary Group Row */}
                          <tr
                            onClick={() => toggleRmGroupCollapse(group.groupKey)}
                            title={isCollapsed ? 'Click to expand lot & product usages' : 'Click to collapse lot & product usages'}
                            className="bg-slate-100/95 dark:bg-slate-800/90 hover:bg-indigo-50/60 dark:hover:bg-slate-800 cursor-pointer transition-colors border-t-2 border-slate-300 dark:border-slate-700"
                          >
                            <td className="py-2.5 px-3 font-black text-indigo-800 dark:text-indigo-300 align-top">
                              <div className="inline-flex items-center gap-1.5">
                                {isCollapsed
                                  ? <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0 no-print" />
                                  : <ChevronDown className="w-3.5 h-3.5 text-indigo-600 shrink-0 no-print" />}
                                <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800">
                                  {group.rawMaterialCode}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-sans align-top">
                              <div className="font-black text-slate-900 dark:text-white text-[12px]">
                                {group.rawMaterialName}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                  {group.usageCount} Usage{group.usageCount > 1 ? 's' : ''} • {group.lotCount} Lot{group.lotCount > 1 ? 's' : ''}
                                </span>
                                {group.daySummaries.map((ds) => (
                                  <span
                                    key={`grp-day-${group.groupKey}-${ds.dayNo}`}
                                    className={`inline-flex items-center gap-1 text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded border ${ds.colorTheme.badgeCls}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${ds.colorTheme.dotCls}`} />
                                    Day {ds.dayNo}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-sans align-top">
                              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                {group.productCount} Target Product{group.productCount !== 1 ? 's' : ''}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                                {(group.productsSummary && group.productsSummary.length > 0
                                  ? group.productsSummary.map((p) => {
                                      const tag = formatProductCodeCategoryLabel(p);
                                      return tag ? `${p.productName} (${tag})` : p.productName;
                                    })
                                  : group.rows.map((r) => r.usedFor).filter((v, i, a) => v && a.indexOf(v) === i)
                                ).join(', ')}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-slate-900 dark:text-white align-top whitespace-nowrap">
                              {group.hasMixedUom ? (
                                <div className="space-y-0.5">
                                  {group.uomTotals.map((ut) => (
                                    <div key={`ut-${group.groupKey}-${ut.uom}`}>
                                      {formatQtyWithLtr(ut.qty, ut.uom, 2)}
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                formatQtyWithLtr(group.primaryQty, group.primaryUom, 2)
                              )}
                            </td>
                            <td className={`py-2.5 px-3 text-center align-top ${groupExpInfo ? groupExpInfo.cls : 'text-slate-400'}`}>
                              {groupExpInfo ? groupExpInfo.label : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-sans align-top">
                              <div className="flex items-center justify-center gap-1 flex-wrap">
                                {group.hasMix && (
                                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold border bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200 border-purple-200">
                                    Product Additive
                                  </span>
                                )}
                                {group.hasPacking && (
                                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold border bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200 border-emerald-200">
                                    Packaging &amp; Assembly
                                  </span>
                                )}
                              </div>
                            </td>
                            {canViewCost && (
                              <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300 align-top whitespace-nowrap font-bold">
                                {group.effectiveRate
                                  ? `₹${formatIndian(group.effectiveRate.rate, 2)} / ${group.effectiveRate.uom}${group.effectiveRate.isWeighted ? ' (Avg)' : ''}`
                                  : 'Mixed'}
                              </td>
                            )}
                            {canViewCost && (
                              <td className="py-2.5 px-3 text-right font-black text-emerald-700 dark:text-emerald-300 text-xs align-top whitespace-nowrap">
                                ₹{formatIndian(group.totalCost, 2)}
                              </td>
                            )}
                          </tr>

                          {/* Child Usage Rows (RM Lot / Batch No + Used For / Target Product + Color-Coded Day & Date) */}
                          {!isCollapsed && group.rows.map((row, rIdx) => {
                            const expInfo = getExpiryBadge(row.expiryDate);
                            const dayTheme = row.dayTheme || getDayColorTheme(row.dayNo);
                            return (
                              <tr
                                key={row.id || `entire-rm-${group.groupKey}-${rIdx}`}
                                className={`hover:bg-slate-50/90 dark:hover:bg-slate-800/50 transition-colors ${dayTheme.leftBorderCls} ${dayTheme.rowTintCls}`}
                              >
                                <td className="py-2 px-3 pl-4 align-middle">
                                  <div className="flex flex-col gap-1 items-start">
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border whitespace-nowrap ${dayTheme.badgeCls}`}>
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dayTheme.dotCls}`} />
                                      <span>{row.dayLabel} • {formatDateDMY(row.productionDate)}</span>
                                    </span>
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono pl-1">
                                      Day Batch: <strong className="text-slate-700 dark:text-slate-200">{row.dayBatchCode || '—'}</strong>
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 pl-6 align-middle">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-slate-400 text-xs select-none">↳</span>
                                    <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 font-black text-indigo-700 dark:text-indigo-300 text-[11px]">
                                      {row.lotBatchNo}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-sans align-middle">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenProductPage(row)}
                                      title={`Open ${row.usedFor} stock & lot history`}
                                      className="group inline-flex items-center gap-1 font-bold text-slate-800 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-[11.5px] text-left cursor-pointer"
                                    >
                                      <span className="group-hover:underline">{row.usedFor}</span>
                                      <ExternalLink className="w-2.5 h-2.5 text-indigo-500 opacity-50 group-hover:opacity-100 shrink-0 no-print" />
                                    </button>
                                    <ProductMetaPills code={row.productCode} category={row.productCategory} />
                                  </div>
                                  {row.usedForSub && (
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                      {row.usedForSub}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white whitespace-nowrap align-middle">
                                  {formatQtyWithLtr(row.consumedQty, row.uom, 2)}
                                </td>
                                <td className={`py-2 px-3 text-center whitespace-nowrap align-middle ${expInfo.cls}`}>
                                  {expInfo.label}
                                </td>
                                <td className="py-2 px-3 text-center font-sans align-middle">
                                  <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border opacity-90 ${row.categoryBadgeCls}`}>
                                    {row.sourceCategory}
                                  </span>
                                </td>
                                {canViewCost && (
                                  <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400 whitespace-nowrap align-middle">
                                    ₹{formatIndian(row.unitRate, 2)} / {row.uom}
                                  </td>
                                )}
                                {canViewCost && (
                                  <td className="py-2 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap align-middle">
                                    ₹{formatIndian(row.totalCost, 2)}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
                <tfoot className="bg-slate-900 dark:bg-slate-950 font-black text-white border-t-2 border-slate-900 dark:border-slate-700 font-mono text-xs">
                  <tr className="divide-x divide-slate-700/80">
                    <td colSpan={3} className="py-3 px-3 font-sans uppercase">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-xs font-black tracking-wider text-emerald-300">
                          TOTAL: {groupedRmLedger.length} Unique Raw Materials • {filteredEntireRmLines.length} Lot / Product Usages
                        </span>
                        <span className="text-[10.5px] text-slate-300 font-bold">
                          Added RMs: {filteredEntireRmLines.filter(r => r.isMix).length} • Packaging: {filteredEntireRmLines.filter(r => !r.isMix).length}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-black text-white text-xs sm:text-[13px] whitespace-nowrap tabular-nums">
                      {formatIndian(filteredEntireRmLines.reduce((s, r) => s + Number(r.consumedQty || 0), 0), 2)}
                    </td>
                    <td colSpan={2} className="py-3 px-3 text-center text-slate-200 font-sans font-bold text-[11px]">
                      {filteredEntireRmLines.length} Lots Traced
                    </td>
                    {canViewCost && (
                      <td className="py-3 px-3 text-right font-sans font-black uppercase tracking-wide text-[11px] text-slate-200">
                        Grand Total RM Cost:
                      </td>
                    )}
                    {canViewCost && (
                      <td className="py-3 px-3 text-right text-emerald-300 font-black text-sm whitespace-nowrap tabular-nums">
                        ₹{formatIndian(filteredEntireRmLines.reduce((s, r) => s + Number(r.totalCost || 0), 0), 2)}
                      </td>
                    )}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>

        {/* ── 5. SECTION 3: DAY-WISE PRODUCTION BREAKDOWN & PER-PRODUCT RM TRACEABILITY ── */}
        <div id="cs-day-breakdown" className="scroll-mt-4 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-indigo-600 text-white font-bold text-xs flex items-center justify-center">
                3
              </span>
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Day-Wise Production Breakdown &amp; Per-Product RM Traceability
              </h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-slate-500 font-mono">
                Showing {scopedDays.length} of {normalizedDays.length} Day{normalizedDays.length > 1 ? 's' : ''} Recorded • Click any product to inspect stock &amp; lots
              </span>
              <button
                type="button"
                onClick={() => scrollToCleanSection('cs-kpi-cards')}
                className="no-print inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" /> Summary
              </button>
            </div>
          </div>

          <div className="space-y-5">
            {scopedDays.map(d => {
              const dayTheme = getDayColorTheme(d.dayNo);
              const dayBaseCost = (effectiveBasePoolMl > 0 && Math.abs(Number(d.allocatedMixMl || 0) - effectiveBasePoolMl) <= 1.0 && scopedDays.length === 1)
                ? totalBaseConsumedCost
                : round2(Number(d.allocatedMixMl || 0) * baseCostPerMl);
              return (
                <div
                  key={`report-day-${d.id || d.dayNo}`}
                  id={`cs-day-${d.dayNo}`}
                  className={`scroll-mt-4 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/70 rounded-xl overflow-hidden shadow-2xs print-break-avoid ${dayTheme.leftBorderCls}`}
                >
                  {/* Day Header Strip */}
                  <div className="px-3 sm:px-4 py-3 bg-gradient-to-r from-indigo-50 via-slate-50 to-white dark:from-indigo-950/60 dark:via-slate-900 dark:to-slate-900 border-b border-indigo-200/80 dark:border-indigo-900/60 flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2.5 py-0.5 rounded-md font-mono text-xs font-black border whitespace-nowrap ${dayTheme.pillCls}`}>
                        DAY {d.dayNo}
                      </span>
                      <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1 whitespace-nowrap">
                        <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        PRODUCTION DATE: {formatDateDMY(d.productionDate)}
                      </span>
                      <span className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100/70 dark:bg-indigo-950/70 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 whitespace-nowrap">
                        DAY BATCH NO: {d.dayBatchCode || '—'}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                        d.pushedToSales
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                      }`}>
                        {d.pushedToSales ? 'Pushed to Sales' : d.statusLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 text-xs font-mono flex-wrap">
                      {canViewCost && (
                        <>
                          <span>EB: <strong className="text-blue-600 dark:text-blue-400">₹{formatIndian(d.ebTotalCost)}</strong></span>
                          <span>Labour: <strong className="text-amber-600 dark:text-amber-400">₹{formatIndian(d.labourTotalCost)}</strong></span>
                          <span>OH: <strong className="text-slate-700 dark:text-slate-300">₹{formatIndian(d.overheadAmt)}</strong></span>
                        </>
                      )}
                      {canViewCost && d.status !== 'IN_PROGRESS' && d.id && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenReportDayCostEdit(d)}
                          className="h-7 px-2.5 text-[11px] font-bold rounded-lg border-indigo-300 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 cursor-pointer no-print flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit EB / Labour</span>
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Day Staff & Flow Meta */}
                  <div className="px-3 sm:px-4 py-2 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 text-[11px] font-mono flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 flex-wrap min-w-0">
                      <strong className="text-slate-500 uppercase font-sans text-[10px]">ASSIGNED STAFF:</strong>
                      <span className="font-bold text-slate-900 dark:text-white break-words">
                        {formatAssignedStaff(d.assignedUsers, d.completedBy || d.startedBy || batch?.startedBy)}
                      </span>
                    </div>
                    <div className="text-purple-700 dark:text-purple-300 font-bold break-words">
                      Mix Flow: Open {formatMlWithLtr(d.openingMixMl, 0)} → Used {formatMlWithLtr(d.allocatedMixMl, 0)} → Rem {formatMlWithLtr(d.remainingMixMl, 0)} | Output: {formatExactQty(d.totalOutputQty)} (Rej: {formatExactQty(d.totalRejectedQty)})
                    </div>
                  </div>

                  {/* Day Body: Products Table */}
                  <div className="p-3 sm:p-3.5 space-y-4">
                    {Array.isArray(d.outputs) && d.outputs.length > 0 ? (
                      <>
                        {/* Mobile & Tablet Cards (< lg): Day Outputs Summary */}
                        <div className="lg:hidden print:hidden space-y-2">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {d.outputs.map((out, oIdx) => {
                              const outBaseCost = round2(Number(out.allocatedBaseMl || 0) * baseCostPerMl);
                              return (
                                <div
                                  key={`m-rep-day-out-${d.dayNo}-${out.id || oIdx}`}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-2.5 space-y-2 text-xs font-mono"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 font-sans">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-mono text-[10.5px] font-bold text-slate-500">#{out.seq || oIdx + 1}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenProductPage(out)}
                                          className="group inline-flex items-center gap-1 font-extrabold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 text-xs text-left cursor-pointer"
                                        >
                                          <span className="group-hover:underline break-words">{out.productName}</span>
                                          <ExternalLink className="w-3 h-3 text-indigo-500 shrink-0" />
                                        </button>
                                        <ProductMetaPills code={out.productCode} category={out.productCategory} />
                                      </div>
                                      <div className="font-mono text-[10px] text-indigo-700 dark:text-indigo-300 font-bold mt-0.5 break-all">
                                        B: {out.productBatchNo || '—'} | S: {out.productSerialNo || '—'}
                                      </div>
                                      <div className="font-sans text-[10.5px] text-slate-500 mt-0.5">
                                        {out.useMould !== false && out.mouldCode
                                          ? `${out.mouldCode} (${out.trays || 0}T × ${out.cavities || 1}C)`
                                          : `Bulk (${out.bulkUom || out.uom})`}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <span className="text-[10px] font-sans uppercase text-slate-400 block">Yield</span>
                                      <span className="font-black text-slate-800 dark:text-slate-100">{out.yieldPct}%</span>
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70 text-[11px]">
                                    <div>
                                      <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Mix Used</span>
                                      <span className="font-bold text-purple-700 dark:text-purple-400">{formatMlWithLtr(out.allocatedBaseMl, 0)}</span>
                                      {canViewCost && <span className="block text-[9.5px] text-slate-500">₹{formatIndian(outBaseCost)}</span>}
                                    </div>
                                    <div>
                                      <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Planned</span>
                                      <span className="font-bold text-slate-700 dark:text-slate-300">{formatQtyWithLtr(out.theoreticalQty, out.uom)}</span>
                                    </div>
                                    <div>
                                      <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Actual Good</span>
                                      <span className="font-black text-emerald-700 dark:text-emerald-400">{formatQtyWithLtr(out.actualYield, out.uom)}</span>
                                    </div>
                                    <div>
                                      <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Reject / Cost</span>
                                      <span className="font-bold text-rose-600 dark:text-rose-400">{formatExactQty(out.rejectOutput)} rej</span>
                                      {canViewCost && (
                                        <span className="block font-black text-emerald-600 dark:text-emerald-400">
                                          ₹{formatIndian(out.unitCost)} <span className="font-normal text-[9.5px] text-slate-400">(Tot ₹{formatIndian(out.totalCost)})</span>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="p-2.5 rounded-lg bg-slate-900 dark:bg-slate-950 text-white font-mono text-xs flex flex-wrap items-center justify-between gap-2">
                            <span className="font-sans uppercase font-black text-indigo-300 text-[11px]">
                              TOTAL Day {d.dayNo} Output
                            </span>
                            <div className="flex flex-wrap items-center gap-3 text-[11px]">
                              <span className="text-purple-300 font-black">
                                {formatMlWithLtr(d.allocatedMixMl, 0)}
                                {canViewCost ? ` (₹${formatIndian(dayBaseCost)})` : ''}
                              </span>
                              <span className="text-emerald-300 font-black">
                                Good: {formatExactQty(d.totalOutputQty)} / {formatExactQty(d.totalExpectedQty)} ({d.totalExpectedQty > 0 ? `${round2((d.totalOutputQty / d.totalExpectedQty) * 100)}%` : '—'})
                              </span>
                              <span className="text-rose-300 font-bold">Rej: {formatExactQty(d.totalRejectedQty)}</span>
                              {canViewCost && (
                                <span className="text-emerald-300 font-black">
                                  Tot: ₹{formatIndian(d.outputs.reduce((s, o) => s + Number(o.totalCost || 0), 0))}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="hidden lg:block print:block overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                          <table className="w-full text-left text-[11.5px] font-mono border-collapse">
                            <thead>
                              <tr className="bg-slate-900 text-white text-[10px] uppercase border-b border-slate-800">
                                <th className="py-2 px-2.5">#</th>
                                <th className="py-2 px-2.5 font-sans">Product / Batch &amp; Serial No</th>
                                <th className="py-2 px-2.5 font-sans">Mould / Spec</th>
                                <th className="py-2 px-2.5 text-right">{canViewCost ? 'Mix Used & Base Cost' : 'Mix Used'}</th>
                                <th className="py-2 px-2.5 text-right">Planned</th>
                                <th className="py-2 px-2.5 text-right text-emerald-400">Actual Good</th>
                                <th className="py-2 px-2.5 text-right text-rose-400">Reject</th>
                                <th className="py-2 px-2.5 text-right">Yield %</th>
                                {canViewCost && <th className="py-2 px-2.5 text-right text-emerald-400 font-black">Cost / Unit</th>}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {d.outputs.map((out, oIdx) => {
                                const outBaseCost = round2(Number(out.allocatedBaseMl || 0) * baseCostPerMl);
                                return (
                                  <tr key={`rep-day-out-${d.dayNo}-${out.id || oIdx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                                    <td className="py-2.5 px-2.5 font-bold text-slate-500">#{out.seq || oIdx + 1}</td>
                                    <td className="py-2.5 px-2.5 font-sans">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenProductPage(out)}
                                          title={`Open ${out.productName} stock & batch history`}
                                          className="group inline-flex items-center gap-1.5 font-extrabold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 text-xs text-left cursor-pointer"
                                        >
                                          <span className="group-hover:underline">{out.productName}</span>
                                          <ExternalLink className="w-3 h-3 text-indigo-500 opacity-60 group-hover:opacity-100 shrink-0 no-print" />
                                        </button>
                                        <ProductMetaPills code={out.productCode} category={out.productCategory} />
                                      </div>
                                      <div className="font-mono text-[10px] text-indigo-700 dark:text-indigo-300 font-bold mt-0.5">
                                        B: {out.productBatchNo || '—'} | S: {out.productSerialNo || '—'}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-2.5 font-sans text-[11px] text-slate-600 dark:text-slate-300">
                                      {out.useMould !== false && out.mouldCode
                                        ? `${out.mouldCode} (${out.trays || 0}T × ${out.cavities || 1}C)`
                                        : `Bulk (${out.bulkUom || out.uom})`}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right font-bold text-purple-700 dark:text-purple-400">
                                      <div>{formatMlWithLtr(out.allocatedBaseMl, 0)}</div>
                                      {canViewCost && (
                                        <div className="text-[10px] text-slate-500 font-normal">
                                          (₹{formatIndian(outBaseCost)})
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right text-slate-600 dark:text-slate-400">
                                      {formatQtyWithLtr(out.theoreticalQty, out.uom)}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right font-black text-emerald-700 dark:text-emerald-400">
                                      {formatQtyWithLtr(out.actualYield, out.uom)}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                                      {formatExactQty(out.rejectOutput)}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right font-bold text-slate-800 dark:text-slate-200">
                                      {out.yieldPct}%
                                    </td>
                                    {canViewCost && (
                                      <td className="py-2.5 px-2.5 text-right font-bold text-slate-900 dark:text-white">
                                        <div className="text-emerald-600 dark:text-emerald-400 font-black">
                                          ₹{formatIndian(out.unitCost)}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-normal">
                                          (Tot ₹{formatIndian(out.totalCost)})
                                        </div>
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="bg-slate-900 dark:bg-slate-950 text-white font-black border-t-2 border-slate-900 dark:border-slate-700 text-xs">
                              <tr className="divide-x divide-slate-700/80">
                                <td colSpan={3} className="py-2.5 px-2.5 font-sans uppercase font-black tracking-wider text-indigo-300 text-[11px]">
                                  TOTAL Day {d.dayNo} Output Total
                                </td>
                                <td className="py-2.5 px-2.5 text-right text-purple-300 font-black tabular-nums">
                                  <div>{formatMlWithLtr(d.allocatedMixMl, 0)}</div>
                                  {canViewCost && (
                                    <div className="text-[10px] text-slate-300 font-bold">
                                      (₹{formatIndian(dayBaseCost)})
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-2.5 text-right font-black text-slate-100 tabular-nums">{formatExactQty(d.totalExpectedQty)}</td>
                                <td className="py-2.5 px-2.5 text-right text-emerald-300 font-black text-[13px] tabular-nums">{formatExactQty(d.totalOutputQty)}</td>
                                <td className="py-2.5 px-2.5 text-right text-rose-300 font-black tabular-nums">{formatExactQty(d.totalRejectedQty)}</td>
                                <td className="py-2.5 px-2.5 text-right font-black text-white tabular-nums">
                                  {d.totalExpectedQty > 0 ? `${round2((d.totalOutputQty / d.totalExpectedQty) * 100)}%` : '—'}
                                </td>
                                {canViewCost && (
                                  <td className="py-2.5 px-2.5 text-right font-black text-emerald-300 text-sm tabular-nums">
                                    ₹{formatIndian(d.outputs.reduce((s, o) => s + Number(o.totalCost || 0), 0))}
                                  </td>
                                )}
                              </tr>
                            </tfoot>
                          </table>
                        </div>

                        {/* Dedicated Single Table Per Finished Product with Distinct Theme Colors */}
                        <div className="space-y-3 pt-1">
                          <div className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <Boxes className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Product-Wise Raw Material Consumption &amp; Formulation Ledger — Day {d.dayNo} ({formatDateDMY(d.productionDate)})</span>
                          </div>

                          <div className="space-y-3">
                            {d.outputs.map((out, oIdx) => {
                              const theme = PRODUCT_THEMES[oIdx % PRODUCT_THEMES.length];
                              const outBaseCost = round2(Number(out.allocatedBaseMl || 0) * baseCostPerMl);
                              const prms = Array.isArray(out.productRms) ? out.productRms : [];
                              const addedCost = round2(
                                prms.reduce((s, prm) => {
                                  const taken = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
                                  const rate = Number(prm.unitRate ?? prm.rate ?? 0);
                                  const cost = Number(prm.totalCost) > 0 ? Number(prm.totalCost) : taken * rate;
                                  return s + cost;
                                }, 0)
                              );
                              const totalMatCost = round2(outBaseCost + addedCost);
                              const matUnitCost = out.actualYield > 0 ? round2(totalMatCost / out.actualYield) : 0;

                              return (
                                <div
                                  key={`prod-rm-box-${d.dayNo}-${out.seq || oIdx}`}
                                  className={`rounded-xl border ${theme.border} bg-white dark:bg-slate-900 overflow-hidden shadow-2xs`}
                                >
                                  {/* Distinct Color Header Strip */}
                                  <div className={`px-3 py-2 ${theme.headerBg} flex items-center justify-between flex-wrap gap-2 text-xs font-mono`}>
                                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                                      <span className="w-5 h-5 rounded-md bg-white/20 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                                        #{out.seq || oIdx + 1}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenProductPage(out)}
                                        title={`Open ${out.productName} stock & batch ledger`}
                                        className="group inline-flex items-center gap-1.5 text-left cursor-pointer hover:opacity-95 flex-wrap"
                                      >
                                        <span className="font-sans font-black text-sm tracking-wide text-white group-hover:underline break-words">
                                          {out.productName}
                                        </span>
                                        <ProductMetaPills code={out.productCode} category={out.productCategory} onDark />
                                        <span className="no-print inline-flex items-center gap-0.5 text-[10px] font-sans font-bold bg-white/20 hover:bg-white/30 px-1.5 py-0.5 rounded text-white">
                                          <span>Stock</span>
                                          <ExternalLink className="w-2.5 h-2.5" />
                                        </span>
                                      </button>
                                      <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded text-white font-bold">
                                        {out.useMould !== false && out.mouldCode ? out.mouldCode : `Bulk (${out.bulkUom || out.uom})`}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap text-xs">
                                      <span>Good: <strong>{formatExactQty(out.actualYield)} {out.uom}</strong></span>
                                      <span>•</span>
                                      <span className="break-all">Batch: <strong>{out.productBatchNo || '—'}</strong></span>
                                    </div>
                                  </div>

                                  {/* Mobile & Tablet Cards (< lg): Per-Product Material Breakdown */}
                                  <div className="lg:hidden print:hidden divide-y divide-slate-100 dark:divide-slate-800/80 text-xs font-mono">
                                    {/* Line 1: Base Mix Share */}
                                    <div className="p-2.5 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-1">
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-bold text-indigo-700 dark:text-indigo-300">[BASE-MIX]</span>
                                            <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold">
                                              Primary Base Form
                                            </span>
                                          </div>
                                          <div className="font-sans font-extrabold text-slate-900 dark:text-white mt-0.5">
                                            Base Mix Formulation (Allocated Share)
                                          </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                          <div className="font-black text-purple-700 dark:text-purple-300">{formatMlWithLtr(out.allocatedBaseMl, 0)}</div>
                                          {canViewCost && (
                                            <div className="font-black text-emerald-600 dark:text-emerald-400">₹{formatIndian(outBaseCost)}</div>
                                          )}
                                        </div>
                                      </div>
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
                                        <span className="font-bold text-indigo-600 dark:text-indigo-400 break-all">
                                          Lot: {d.dayBatchCode || batch?.shortBatchCode || 'BASE-MIX'}
                                        </span>
                                        <span>Exp: {baseMixExpiryDate ? formatDateDMY(baseMixExpiryDate) : '—'}</span>
                                        {canViewCost && <span>₹{baseCostPerMl.toFixed(4)} / ml</span>}
                                      </div>
                                    </div>

                                    {/* Subsequent Lines: Added RMs */}
                                    {prms.map((prm, pIdx) => {
                                      const taken = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
                                      const rate = Number(prm.unitRate ?? prm.rate ?? 0);
                                      const rowCost = Number(prm.totalCost) > 0 ? Number(prm.totalCost) : round2(taken * rate);
                                      const expInfo = getExpiryBadge(prm.expiryDate);
                                      const isMix = prm.addToMix !== false;
                                      return (
                                        <div key={`m-prm-row-${d.dayNo}-${out.seq}-${pIdx}`} className="p-2.5 space-y-1">
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                              <div className="flex items-center gap-1.5 flex-wrap">
                                                <span className="text-[10.5px] font-bold text-slate-500">
                                                  {prm.rawMaterialCode || prm.rmCode || `RM-${pIdx + 1}`}
                                                </span>
                                                <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                  {isMix ? `Mix (+${formatMlWithLtr(toMl(taken, prm.uom, Number(prm.density || 1)), 0)})` : 'Packaging / Stick'}
                                                </span>
                                              </div>
                                              <div className="font-sans font-bold text-slate-900 dark:text-white mt-0.5 break-words">
                                                {prm.rawMaterialName || prm.rmName || 'Added Ingredient'}
                                              </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                              <div className="font-bold text-slate-900 dark:text-white">
                                                {formatQtyWithLtr(taken, formatCleanUom(prm.uom, 'pcs', prm), 2)}
                                              </div>
                                              {canViewCost && (
                                                <div className="font-bold text-emerald-600 dark:text-emerald-400">₹{formatIndian(rowCost)}</div>
                                              )}
                                            </div>
                                          </div>
                                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
                                            <span className="font-bold text-indigo-600 dark:text-indigo-400 break-all">
                                              {prm.lotBatchNo || (Array.isArray(prm.allocatedBatches) && prm.allocatedBatches[0]?.lotNumber) || 'BATCH-DIRECT'}
                                            </span>
                                            <span className={expInfo.cls}>{expInfo.label}</span>
                                            {canViewCost && <span>Rate: ₹{formatIndian(rate)}</span>}
                                          </div>
                                        </div>
                                      );
                                    })}

                                    {canViewCost && (
                                      <div className="p-2.5 bg-slate-900 dark:bg-slate-950 text-white space-y-1">
                                        <div className="flex items-center justify-between gap-2 flex-wrap">
                                          <span className="font-sans uppercase font-black text-[10.5px] text-slate-100">
                                            Total Direct Materials
                                          </span>
                                          <span className="font-black text-emerald-300 text-sm">₹{formatIndian(totalMatCost)}</span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 flex-wrap text-[10.5px]">
                                          <span className="font-sans text-slate-300">
                                            Base: <strong className="text-sky-300">₹{formatIndian(outBaseCost)}</strong> + Added: <strong className="text-purple-300">₹{formatIndian(addedCost)}</strong>
                                          </span>
                                          <span className="text-sky-300 font-black">₹{formatIndian(matUnitCost)} / {out.uom}</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Unified Per-Product Material Table (Base Mix Row 1 + Added RMs) */}
                                  <div className="hidden lg:block print:block overflow-x-auto">
                                    <table className="w-full text-left text-[11px] font-mono border-collapse">
                                      <thead>
                                        <tr className={`${theme.tableHead} text-[9.5px] uppercase font-bold border-b border-slate-200 dark:border-slate-800`}>
                                          <th className="py-1.5 px-3">Item / Code</th>
                                          <th className="py-1.5 px-3 font-sans">Raw Material Description</th>
                                          <th className="py-1.5 px-3">Lot / Batch No</th>
                                          <th className="py-1.5 px-3 text-right">Consumed Qty</th>
                                          <th className="py-1.5 px-3 text-center">Lot Expiry</th>
                                          <th className="py-1.5 px-3 font-sans">Purpose / Mix</th>
                                          {canViewCost && <th className="py-1.5 px-3 text-right">Unit Rate</th>}
                                          {canViewCost && <th className="py-1.5 px-3 text-right">Total Cost</th>}
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                                        {/* Line 1: Allocated Base Mix Formulation */}
                                        <tr className="bg-indigo-50/40 dark:bg-indigo-950/20 font-semibold">
                                          <td className="py-2 px-3 font-bold text-indigo-700 dark:text-indigo-300">[BASE-MIX]</td>
                                          <td className="py-2 px-3 font-sans font-extrabold text-slate-900 dark:text-white">
                                            Base Mix Formulation (Allocated Share)
                                          </td>
                                          <td className="py-2 px-3 font-bold text-indigo-600 dark:text-indigo-400">
                                            {d.dayBatchCode || batch?.shortBatchCode || 'BASE-MIX'}
                                          </td>
                                          <td className="py-2 px-3 text-right font-black text-purple-700 dark:text-purple-300">
                                            {formatMlWithLtr(out.allocatedBaseMl, 0)}
                                          </td>
                                          <td className="py-2 px-3 text-center text-slate-600 dark:text-slate-300">
                                            {baseMixExpiryDate ? formatDateDMY(baseMixExpiryDate) : '—'}
                                          </td>
                                          <td className="py-2 px-3 font-sans text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                                            Primary Base Form
                                          </td>
                                          {canViewCost && (
                                            <td className="py-2 px-3 text-right text-slate-600 dark:text-slate-400">
                                              ₹{baseCostPerMl.toFixed(4)} / ml
                                            </td>
                                          )}
                                          {canViewCost && (
                                            <td className="py-2 px-3 text-right font-black text-emerald-600 dark:text-emerald-400">
                                              ₹{formatIndian(outBaseCost)}
                                            </td>
                                          )}
                                        </tr>

                                        {/* Subsequent Lines: Product-Specific Added RMs & Packaging */}
                                        {prms.map((prm, pIdx) => {
                                          const taken = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
                                          const rate = Number(prm.unitRate ?? prm.rate ?? 0);
                                          const rowCost = Number(prm.totalCost) > 0 ? Number(prm.totalCost) : round2(taken * rate);
                                          const expInfo = getExpiryBadge(prm.expiryDate);
                                          const isMix = prm.addToMix !== false;
                                          return (
                                            <tr key={`prm-row-${d.dayNo}-${out.seq}-${pIdx}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                                              <td className="py-1.5 px-3 text-slate-500 font-bold">
                                                {prm.rawMaterialCode || prm.rmCode || `RM-${pIdx + 1}`}
                                              </td>
                                              <td className="py-1.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                                                {prm.rawMaterialName || prm.rmName || 'Added Ingredient'}
                                              </td>
                                              <td className="py-1.5 px-3 font-bold text-indigo-600 dark:text-indigo-400">
                                                {prm.lotBatchNo || (Array.isArray(prm.allocatedBatches) && prm.allocatedBatches[0]?.lotNumber) || 'BATCH-DIRECT'}
                                              </td>
                                              <td className="py-1.5 px-3 text-right font-bold text-slate-900 dark:text-white">
                                                {formatQtyWithLtr(taken, formatCleanUom(prm.uom, 'pcs', prm), 2)}
                                              </td>
                                              <td className={`py-1.5 px-3 text-center ${expInfo.cls}`}>
                                                {expInfo.label}
                                              </td>
                                              <td className="py-1.5 px-3 font-sans text-[10px] text-slate-500">
                                                {isMix ? `Mix (+${formatMlWithLtr(toMl(taken, prm.uom, Number(prm.density || 1)), 0)})` : 'Packaging / Stick'}
                                              </td>
                                              {canViewCost && (
                                                <td className="py-1.5 px-3 text-right text-slate-700 dark:text-slate-300">
                                                  ₹{formatIndian(rate)}
                                                </td>
                                              )}
                                              {canViewCost && (
                                                <td className="py-1.5 px-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                                                  ₹{formatIndian(rowCost)}
                                                </td>
                                              )}
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                      {canViewCost && (
                                        <tfoot className="bg-slate-900 dark:bg-slate-950 text-white font-black border-t-2 border-slate-900 dark:border-slate-700 text-xs">
                                          <tr className="divide-x divide-slate-700/80">
                                            <td colSpan={3} className="py-2.5 px-3 font-sans uppercase font-black tracking-wide text-slate-100 text-[11px]">
                                              Total Direct Materials Consumed — {out.productName}
                                            </td>
                                            <td colSpan={3} className="py-2.5 px-3 text-[11px] font-sans font-bold text-slate-200">
                                              Base Mix: <strong className="text-sky-300 font-black">₹{formatIndian(outBaseCost)}</strong> + Added RMs: <strong className="text-purple-300 font-black">₹{formatIndian(addedCost)}</strong>
                                            </td>
                                            <td className="py-2.5 px-3 text-right text-[11px] font-mono font-black text-sky-300 whitespace-nowrap tabular-nums">
                                              ₹{formatIndian(matUnitCost)} / {out.uom}
                                            </td>
                                            <td className="py-2.5 px-3 text-right font-black text-emerald-300 text-sm whitespace-nowrap tabular-nums">
                                              ₹{formatIndian(totalMatCost)}
                                            </td>
                                          </tr>
                                        </tfoot>
                                      )}
                                    </table>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="p-3 rounded-lg bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Day {d.dayNo} is currently In Progress with {formatMlWithLtr(d.openingMixMl, 0)} opening mix available and no submitted product outputs yet.</span>
                      </div>
                    )}

                    {/* Day Process Stages Compact Strip */}
                    {Array.isArray(d.timelineStages) && d.timelineStages.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-1 text-[10.5px]">
                        <span className="font-bold uppercase text-slate-400 text-[9.5px] mr-1">Day {d.dayNo} Process Stages ({d.durationText}):</span>
                        {d.timelineStages.map((stg, si) => (
                          <span
                            key={`d-stg-${d.dayNo}-${stg.id || si}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-slate-700 dark:text-slate-300"
                          >
                            <strong className="text-indigo-600 dark:text-indigo-400">{si + 1}.</strong>
                            <span className="font-sans font-bold">{stg.name}</span>
                            <span className="text-blue-600 dark:text-blue-400">{stg.targetTemp || stg.defaultTemp || '—'}</span>
                            <span className="text-slate-400">({stg.durationHours || 0}h {stg.durationMinutes || 0}m)</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── 6. SECTION 4: CONSOLIDATED YIELD REPORT & VARIANCE ACCOUNTING ── */}
        <div id="cs-yield-section" className="scroll-mt-4 space-y-3 print-break-avoid">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-purple-600 text-white font-bold text-xs flex items-center justify-center">
                {canViewCost ? '3B' : '4'}
              </span>
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Output Yield Report, Wastage &amp; Variance Accounting
              </h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold text-slate-500">
                Overall Yield Efficiency: <strong className={yieldEfficiency >= 100 ? 'text-emerald-600' : 'text-amber-600'}>{yieldEfficiency}%</strong>
              </span>
              <button
                type="button"
                onClick={() => scrollToCleanSection('cs-kpi-cards')}
                className="no-print inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" /> Summary
              </button>
            </div>
          </div>

          {consolidatedYieldRows.length > 0 && (
            <div className="space-y-2.5">
              {/* Mobile & Tablet Cards (< lg): Consolidated Yield Report */}
              <div className="lg:hidden print:hidden grid grid-cols-1 md:grid-cols-2 gap-2.5 font-mono text-xs">
                {consolidatedYieldRows.map((yr, idx) => (
                  <div
                    key={`m-yield-row-${yr.productName}-${idx}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 font-sans">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleOpenProductPage(yr)}
                            className="group inline-flex items-center gap-1 font-extrabold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 text-left cursor-pointer"
                          >
                            <span className="group-hover:underline break-words">{yr.productName}</span>
                            <ExternalLink className="w-3 h-3 text-indigo-500 shrink-0" />
                          </button>
                          <ProductMetaPills code={yr.productCode} category={yr.productCategory} />
                        </div>
                        <div className="font-mono text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                          Run Days: {yr.daysLabel}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-black text-slate-900 dark:text-white shrink-0">
                        {yr.yieldPct}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                      <div>
                        <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Mix Consumed</span>
                        <span className="font-bold text-purple-700 dark:text-purple-400">{formatMlWithLtr(yr.mixUsedMl, 0)}</span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Planned</span>
                        <span className="font-bold text-slate-700 dark:text-slate-300">{formatQtyWithLtr(yr.expectedQty, yr.uom)}</span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Actual Good</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400">{formatQtyWithLtr(yr.actualGood, yr.uom)}</span>
                      </div>
                      <div>
                        <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Reject / Var</span>
                        <span className="font-bold text-rose-600">{formatExactQty(yr.rejectOutput)}</span>
                        <span className={`ml-1.5 font-bold ${yr.variance >= 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                          ({yr.variance >= 0 ? `+${formatExactQty(yr.variance)}` : formatExactQty(yr.variance)})
                        </span>
                      </div>
                    </div>

                    {canViewCost && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                        <span className="text-slate-500 font-sans">Total: <strong className="font-mono text-slate-900 dark:text-white">₹{formatIndian(yr.totalCost)}</strong></span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400">Avg: ₹{formatIndian(yr.unitCost)}/{yr.uom}</span>
                      </div>
                    )}
                  </div>
                ))}

                {(() => {
                  const totMix = consolidatedYieldRows.reduce((s, r) => s + Number(r.mixUsedMl || 0), 0);
                  const totExp = consolidatedYieldRows.reduce((s, r) => s + Number(r.expectedQty || 0), 0);
                  const totAct = consolidatedYieldRows.reduce((s, r) => s + Number(r.actualGood || 0), 0);
                  const totRej = consolidatedYieldRows.reduce((s, r) => s + Number(r.rejectOutput || 0), 0);
                  const totVar = round2(totAct - totExp);
                  const totVal = round2(consolidatedYieldRows.reduce((s, r) => s + Number(r.totalCost || 0), 0));
                  return (
                    <div className="md:col-span-2 p-3 rounded-xl bg-slate-900 dark:bg-slate-950 text-white font-mono text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-sans uppercase font-black tracking-wider text-purple-300">
                          TOTAL: {consolidatedYieldRows.length} Products
                        </span>
                        <span className="font-black text-white">{yieldEfficiency}% Efficiency</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-slate-800 text-[11px]">
                        <div>
                          <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Mix Consumed</span>
                          <span className="font-black text-purple-300">{formatMlWithLtr(totMix, 0)}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Planned → Good</span>
                          <span className="font-black text-emerald-300">{formatExactQty(totExp)} → {formatExactQty(totAct)} {productUom}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Reject / Var</span>
                          <span className="font-black text-rose-300">{formatExactQty(totRej)}</span>
                          <span className={`ml-1.5 font-black ${totVar >= 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                            ({totVar >= 0 ? `+${formatExactQty(totVar)}` : formatExactQty(totVar)})
                          </span>
                        </div>
                        {canViewCost && (
                          <div>
                            <span className="text-[9.5px] font-sans text-slate-400 uppercase block">Total / Avg Unit</span>
                            <span className="font-black text-emerald-300">₹{formatIndian(totVal)} (₹{formatIndian(costPerUnit)}/{productUom})</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="hidden lg:block print:block overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700">
                    <th className="py-2.5 px-3 font-sans">Finished Product</th>
                    <th className="py-2.5 px-3 text-center">Run Days</th>
                    <th className="py-2.5 px-3 text-right">Mix Consumed</th>
                    <th className="py-2.5 px-3 text-right">Planned / Expected</th>
                    <th className="py-2.5 px-3 text-right text-emerald-700 dark:text-emerald-400">Actual Good Yield</th>
                    <th className="py-2.5 px-3 text-right text-rose-600">Rejected</th>
                    <th className="py-2.5 px-3 text-right">Variance</th>
                    <th className="py-2.5 px-3 text-right">Yield %</th>
                    {canViewCost && <th className="py-2.5 px-3 text-right">Total Cost</th>}
                    {canViewCost && <th className="py-2.5 px-3 text-right text-emerald-600">Avg Cost / Unit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {consolidatedYieldRows.map((yr, idx) => (
                    <tr key={`yield-row-${yr.productName}-${idx}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3 font-sans font-extrabold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleOpenProductPage(yr)}
                            title={`Open ${yr.productName} stock & batch history`}
                            className="group inline-flex items-center gap-1.5 text-left hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                          >
                            <span className="group-hover:underline">{yr.productName}</span>
                            <ExternalLink className="w-3 h-3 text-indigo-500 opacity-50 group-hover:opacity-100 shrink-0 no-print" />
                          </button>
                          <ProductMetaPills code={yr.productCode} category={yr.productCategory} />
                        </div>
                      </td>
                      <td className="py-2 px-3 text-center font-bold text-indigo-600 dark:text-indigo-400">{yr.daysLabel}</td>
                      <td className="py-2 px-3 text-right text-purple-700 dark:text-purple-400 font-bold">{formatMlWithLtr(yr.mixUsedMl, 0)}</td>
                      <td className="py-2 px-3 text-right">{formatQtyWithLtr(yr.expectedQty, yr.uom)}</td>
                      <td className="py-2 px-3 text-right font-black text-emerald-600 dark:text-emerald-400">{formatQtyWithLtr(yr.actualGood, yr.uom)}</td>
                      <td className="py-2 px-3 text-right font-bold text-rose-600">{formatExactQty(yr.rejectOutput)}</td>
                      <td className={`py-2 px-3 text-right font-bold ${yr.variance >= 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {yr.variance >= 0 ? `+${formatExactQty(yr.variance)}` : formatExactQty(yr.variance)}
                      </td>
                      <td className="py-2 px-3 text-right font-black">{yr.yieldPct}%</td>
                      {canViewCost && <td className="py-2 px-3 text-right font-bold">₹{formatIndian(yr.totalCost)}</td>}
                      {canViewCost && <td className="py-2 px-3 text-right font-black text-emerald-600 dark:text-emerald-400">₹{formatIndian(yr.unitCost)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-900 dark:bg-slate-950 text-white font-black border-t-2 border-slate-900 dark:border-slate-700 font-mono text-xs">
                  {(() => {
                    const totMix = consolidatedYieldRows.reduce((s, r) => s + Number(r.mixUsedMl || 0), 0);
                    const totExp = consolidatedYieldRows.reduce((s, r) => s + Number(r.expectedQty || 0), 0);
                    const totAct = consolidatedYieldRows.reduce((s, r) => s + Number(r.actualGood || 0), 0);
                    const totRej = consolidatedYieldRows.reduce((s, r) => s + Number(r.rejectOutput || 0), 0);
                    const totVar = round2(totAct - totExp);
                    const totVal = round2(consolidatedYieldRows.reduce((s, r) => s + Number(r.totalCost || 0), 0));
                    return (
                      <tr className="divide-x divide-slate-700/80">
                        <td colSpan={2} className="py-3 px-3 font-sans uppercase font-black tracking-wider text-purple-300">
                          TOTAL: {consolidatedYieldRows.length} Products
                        </td>
                        <td className="py-3 px-3 text-right font-black text-purple-300 tabular-nums">
                          {formatMlWithLtr(totMix, 0)}
                        </td>
                        <td className="py-3 px-3 text-right font-black text-slate-100 tabular-nums">
                          {formatExactQty(totExp)} {productUom}
                        </td>
                        <td className="py-3 px-3 text-right font-black text-emerald-300 text-[13px] tabular-nums">
                          {formatExactQty(totAct)} {productUom}
                        </td>
                        <td className="py-3 px-3 text-right font-black text-rose-300 tabular-nums">
                          {formatExactQty(totRej)}
                        </td>
                        <td className={`py-3 px-3 text-right font-black tabular-nums ${totVar >= 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                          {totVar >= 0 ? `+${formatExactQty(totVar)}` : formatExactQty(totVar)}
                        </td>
                        <td className="py-3 px-3 text-right font-black text-white tabular-nums">
                          {yieldEfficiency}%
                        </td>
                        {canViewCost && (
                          <td className="py-3 px-3 text-right font-black text-white text-[13px] tabular-nums">
                            ₹{formatIndian(totVal)}
                          </td>
                        )}
                        {canViewCost && (
                          <td className="py-3 px-3 text-right font-black text-emerald-300 text-sm tabular-nums">
                            ₹{formatIndian(costPerUnit)}
                          </td>
                        )}
                      </tr>
                    );
                  })()}
                </tfoot>
              </table>
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="block text-[9.5px] uppercase font-bold text-slate-500 font-sans">1. Thermal + Mould Loss</span>
                <span className="text-sm font-black text-amber-600 dark:text-amber-400">-{formatMlWithLtr(evaporationLossMl + totalWasteMixMl, 0)}</span>
                <span className="block text-[9px] text-slate-400 font-sans">Evap ({evaporationPct}%) + Trim waste</span>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="block text-[9.5px] uppercase font-bold text-slate-500 font-sans">2. Total Good Output</span>
                <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">{formatExactQty(actualGood)} {productUom}</span>
                <span className="block text-[9px] text-rose-600 font-sans">Rejected: {formatExactQty(totalRejected)} {productUom}</span>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="block text-[9.5px] uppercase font-bold text-slate-500 font-sans">3. QC Disposition</span>
                <span className={`text-xs font-black ${labTestRequired ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {labTestRequired ? 'QUARANTINE (LAB)' : 'DIRECT TO STOCK'}
                </span>
                <span className="block text-[9px] text-slate-400 font-sans">{labTestRequired ? 'Pending QC release' : 'Inventory cleared'}</span>
              </div>
              <div className="bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="block text-[9.5px] uppercase font-bold text-slate-500 font-sans">4. Cost Efficiency</span>
                <span className="text-sm font-black text-slate-900 dark:text-white">
                  {canViewCost ? `₹${formatIndian(costPerUnit)} / ${productUom}` : 'Restricted'}
                </span>
                <span className="block text-[9px] text-slate-400 font-sans">
                  {canViewCost ? `Total: ₹${formatIndian(totalCost)}` : 'Admin/Supervisor only'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── 7. SECTION 4: COMPREHENSIVE FINANCIAL COST STATEMENT ── */}
        {canViewCost && (
          <div id="cs-cost-statement" className="scroll-mt-4 space-y-4 print-break-avoid">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-slate-900 text-white font-bold text-xs flex items-center justify-center">
                  4
                </span>
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  Comprehensive Financial Cost Statement
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-2.5 py-0.5 rounded border border-emerald-300 dark:border-emerald-700">
                  AUDITED BATCH ECONOMICS
                </span>
                <button
                  type="button"
                  onClick={() => scrollToCleanSection('cs-kpi-cards')}
                  className="no-print inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 hover:text-indigo-600 cursor-pointer"
                >
                  <ArrowUp className="w-3 h-3" /> Summary
                </button>
              </div>
            </div>

            {/* 4A. Overall Batch Audited Economics Mobile Stacked View (< sm) */}
            <div className="sm:hidden print:hidden rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              <div className="p-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">1. Base Raw Materials Consumed (Allocated Mix)</div>
                  <div className="font-sans text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    Allocated: {formatMlWithLtr(totalAllocatedMixMl, 0)} @ post-evap rate (₹{baseCostPerMl.toFixed(4)}/ml)
                    {baseTaxSummary.baseTaxAmount > 0 && (
                      <span className="block text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                        Incl. GST: ₹{formatIndian(baseTaxSummary.baseTaxAmount)} (Excl. Tax: ₹{formatIndian(baseTaxSummary.baseExclTax)})
                      </span>
                    )}
                  </div>
                </div>
                <span className="font-mono font-black text-slate-900 dark:text-white shrink-0">₹{formatIndian(scopedBaseRmCost)}</span>
              </div>

              <div className="p-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">2. Product-Specific Added RMs &amp; Packaging</div>
                  <div className="font-sans text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Flavours, essences, sticks &amp; poly covers</div>
                </div>
                <span className="font-mono font-black text-purple-700 dark:text-purple-300 shrink-0">₹{formatIndian(totalAddedRmsCost)}</span>
              </div>

              <div className="p-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">3. Direct Production Labour</div>
                  <div className="font-sans text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Total crew cost across {scopedDays.length} day(s)</div>
                </div>
                <span className="font-mono font-black text-amber-600 dark:text-amber-400 shrink-0">₹{formatIndian(directLabourCost)}</span>
              </div>

              <div className="p-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">4. Electricity &amp; Freezer Utilities (EB)</div>
                  <div className="font-sans text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Metered chiller / tank / tunnel consumption</div>
                </div>
                <span className="font-mono font-black text-blue-600 dark:text-blue-400 shrink-0">₹{formatIndian(electricityCost)}</span>
              </div>

              <div className="p-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">5. Factory Overheads</div>
                  <div className="font-sans text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">Allocated plant overhead charges</div>
                </div>
                <span className="font-mono font-black text-slate-800 dark:text-slate-200 shrink-0">₹{formatIndian(overheadCost)}</span>
              </div>

              <div className="p-3 bg-slate-900 text-white space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-sans uppercase font-black tracking-wider text-emerald-400">GRAND TOTAL PRODUCTION COST</span>
                  <span className="font-mono font-black text-emerald-300 text-sm">₹{formatIndian(totalCost)}</span>
                </div>
                <div className="font-sans text-emerald-300 text-[11px]">
                  Unit Cost = <strong className="text-white">₹{formatIndian(costPerUnit)}</strong> / {productUom} (Good Output: {formatExactQty(actualGood)} {productUom})
                </div>
              </div>
            </div>

            {/* 4A. Overall Batch Audited Economics Table */}
            <div className="hidden sm:block print:block overflow-x-auto rounded-xl border border-slate-300 dark:border-slate-700">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[10.5px] uppercase font-bold">
                    <th className="py-2.5 px-3 font-sans">Cost Component</th>
                    <th className="py-2.5 px-3 font-sans">Basis / Remarks</th>
                    <th className="py-2.5 px-3 text-right">Amount (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                      1. Base Raw Materials Consumed (Allocated Mix)
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-400">
                      Allocated: {formatMlWithLtr(totalAllocatedMixMl, 0)} @ post-evap rate (₹{baseCostPerMl.toFixed(4)}/ml)
                      {baseTaxSummary.baseTaxAmount > 0 && (
                        <span className="block text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          Incl. GST: ₹{formatIndian(baseTaxSummary.baseTaxAmount)} (Excl. Tax: ₹{formatIndian(baseTaxSummary.baseExclTax)})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-slate-900 dark:text-white">
                      ₹{formatIndian(scopedBaseRmCost)}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                      2. Product-Specific Added RMs &amp; Packaging
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-400">
                      Flavours, essences, sticks &amp; poly covers
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-purple-700 dark:text-purple-300">
                      ₹{formatIndian(totalAddedRmsCost)}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                      3. Direct Production Labour
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-400">
                      Total crew cost across {scopedDays.length} day(s)
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-amber-600 dark:text-amber-400">
                      ₹{formatIndian(directLabourCost)}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                      4. Electricity &amp; Freezer Utilities (EB)
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-400">
                      Metered chiller / tank / tunnel consumption
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-blue-600 dark:text-blue-400">
                      ₹{formatIndian(electricityCost)}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                      5. Factory Overheads
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-400">
                      Allocated plant overhead charges
                    </td>
                    <td className="py-2.5 px-3 text-right font-black text-slate-800 dark:text-slate-200">
                      ₹{formatIndian(overheadCost)}
                    </td>
                  </tr>
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold border-t-2 border-slate-900">
                  <tr>
                    <td className="py-3 px-3 font-sans uppercase font-black tracking-wider text-emerald-400 text-xs">
                      GRAND TOTAL PRODUCTION COST
                    </td>
                    <td className="py-3 px-3 font-sans text-emerald-300 text-xs">
                      Unit Cost = <strong className="text-white">₹{formatIndian(costPerUnit)}</strong> / {productUom} (Good Output: {formatExactQty(actualGood)} {productUom})
                    </td>
                    <td className="py-3 px-3 text-right font-black text-emerald-300 text-sm">
                      ₹{formatIndian(totalCost)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* 4B. Comprehensive Financial Cost Statement For Each Finished Product */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5 font-sans">
                  <Boxes className="w-3.5 h-3.5 text-indigo-600" />
                  Comprehensive Financial Cost Statement For Each Finished Product
                </h4>
                <span className="text-[10px] text-slate-500 font-mono">
                  Direct Cost Attribution &amp; Per-SKU Unit Valuation
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {scopedDays.flatMap(d => d.outputs || []).map((out, oIdx) => {
                  const theme = PRODUCT_THEMES[oIdx % PRODUCT_THEMES.length];
                  const outBaseCost = round2(Number(out.allocatedBaseMl || 0) * baseCostPerMl);
                  const prms = Array.isArray(out.productRms) ? out.productRms : [];
                  const addedCost = round2(
                    prms.reduce((s, prm) => {
                      const taken = Number(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
                      const rate = Number(prm.unitRate ?? prm.rate ?? 0);
                      const cost = Number(prm.totalCost) > 0 ? Number(prm.totalCost) : taken * rate;
                      return s + cost;
                    }, 0)
                  );
                  const outLabour = Number(out.allocatedLabourCost ?? out.labourAllocatedAmt ?? 0);
                  const outEb = Number(out.allocatedEbCost ?? out.ebAllocatedAmt ?? 0);
                  const outOh = out.allocatedOverheadCost !== undefined
                    ? Number(out.allocatedOverheadCost)
                    : round2(Number(out.totalCost || 0) - (outBaseCost + addedCost + outLabour + outEb));
                  const safeOh = outOh > 0 ? outOh : 0;
                  const finalTotalCost = Number(out.totalCost || 0) > 0 ? Number(out.totalCost) : round2(outBaseCost + addedCost + outLabour + outEb + safeOh);
                  const finalUnitCost = Number(out.unitCost || 0) > 0 ? Number(out.unitCost) : (out.actualYield > 0 ? round2(finalTotalCost / out.actualYield) : 0);

                  return (
                    <div
                      key={`prod-cost-stmt-${out.productId || oIdx}`}
                      className={`rounded-xl border ${theme.border} bg-white dark:bg-slate-900 overflow-hidden shadow-2xs`}
                    >
                      {/* Product Card Header */}
                      <div className={`px-3 py-2.5 ${theme.headerBg} flex items-center justify-between flex-wrap gap-2 text-xs font-mono`}>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-white/20 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                            #{out.seq || oIdx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-sans font-black text-sm tracking-wide text-white break-words">
                                {out.productName}
                              </span>
                              <ProductMetaPills code={out.productCode} category={out.productCategory} onDark />
                            </div>
                            <span className="text-[10px] opacity-80 font-mono block mt-0.5 break-all">
                              Batch: {out.productBatchNo || '—'} • Serial: {out.productSerialNo || '—'}
                            </span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[10px] font-sans uppercase opacity-90 block">Good Output</span>
                          <span className="text-sm font-black text-white">{formatExactQty(out.actualYield)} {out.uom}</span>
                        </div>
                      </div>

                      {/* Product Cost Mobile Stacked View (< sm) */}
                      <div className="sm:hidden print:hidden divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono">
                        <div className="p-2.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans text-slate-700 dark:text-slate-300 font-semibold">1. Base Mix Formulation (Allocated)</div>
                            <div className="text-[10px] text-slate-500">{formatMlWithLtr(out.allocatedBaseMl, 0)} @ ₹{baseCostPerMl.toFixed(4)}/ml</div>
                          </div>
                          <span className="font-bold text-slate-900 dark:text-white shrink-0">₹{formatIndian(outBaseCost)}</span>
                        </div>
                        <div className="p-2.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans text-slate-700 dark:text-slate-300 font-semibold">2. Added RMs &amp; Packaging</div>
                            <div className="text-[10px] text-slate-500">{prms.length} specific addition(s)</div>
                          </div>
                          <span className="font-bold text-purple-700 dark:text-purple-300 shrink-0">₹{formatIndian(addedCost)}</span>
                        </div>
                        <div className="p-2.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans text-slate-700 dark:text-slate-300 font-semibold">3. Direct Production Labour</div>
                            <div className="text-[10px] text-slate-500">Assigned floor labour share</div>
                          </div>
                          <span className="font-bold text-amber-600 dark:text-amber-400 shrink-0">₹{formatIndian(outLabour)}</span>
                        </div>
                        <div className="p-2.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans text-slate-700 dark:text-slate-300 font-semibold">4. Electricity &amp; Utilities (EB)</div>
                            <div className="text-[10px] text-slate-500">Metered / allocated power</div>
                          </div>
                          <span className="font-bold text-blue-600 dark:text-blue-400 shrink-0">₹{formatIndian(outEb)}</span>
                        </div>
                        <div className="p-2.5 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans text-slate-700 dark:text-slate-300 font-semibold">5. Factory Overheads</div>
                            <div className="text-[10px] text-slate-500">Allocated plant charges</div>
                          </div>
                          <span className="font-bold text-slate-800 dark:text-slate-200 shrink-0">₹{formatIndian(safeOh)}</span>
                        </div>
                        <div className="p-2.5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-sans uppercase font-black text-[11px] text-slate-100 break-words">Total Cost — {out.productName}</div>
                            <div className="font-bold text-[10.5px] text-emerald-300 mt-0.5">
                              Unit Cost = <strong className="text-white font-black">₹{formatIndian(finalUnitCost)}</strong> / {out.uom}
                            </div>
                          </div>
                          <span className="font-black text-emerald-300 text-sm shrink-0">₹{formatIndian(finalTotalCost)}</span>
                        </div>
                      </div>

                      {/* Product Cost Table */}
                      <div className="hidden sm:block print:block overflow-x-auto">
                      <table className="w-full min-w-0 text-left text-[11px] font-mono border-collapse">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              1. Base Mix Formulation (Allocated)
                            </td>
                            <td className="py-1.5 px-3 text-slate-500 text-[10px]">
                              {formatMlWithLtr(out.allocatedBaseMl, 0)} @ ₹{baseCostPerMl.toFixed(4)}/ml
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold text-slate-900 dark:text-white">
                              ₹{formatIndian(outBaseCost)}
                            </td>
                          </tr>
                          <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              2. Added RMs &amp; Packaging
                            </td>
                            <td className="py-1.5 px-3 text-slate-500 text-[10px]">
                              {prms.length} specific addition(s)
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold text-purple-700 dark:text-purple-300">
                              ₹{formatIndian(addedCost)}
                            </td>
                          </tr>
                          <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              3. Direct Production Labour
                            </td>
                            <td className="py-1.5 px-3 text-slate-500 text-[10px]">
                              Assigned floor labour share
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold text-amber-600 dark:text-amber-400">
                              ₹{formatIndian(outLabour)}
                            </td>
                          </tr>
                          <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              4. Electricity &amp; Utilities (EB)
                            </td>
                            <td className="py-1.5 px-3 text-slate-500 text-[10px]">
                              Metered / allocated power
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold text-blue-600 dark:text-blue-400">
                              ₹{formatIndian(outEb)}
                            </td>
                          </tr>
                          <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                            <td className="py-1.5 px-3 font-sans text-slate-700 dark:text-slate-300">
                              5. Factory Overheads
                            </td>
                            <td className="py-1.5 px-3 text-slate-500 text-[10px]">
                              Allocated plant charges
                            </td>
                            <td className="py-1.5 px-3 text-right font-bold text-slate-800 dark:text-slate-200">
                              ₹{formatIndian(safeOh)}
                            </td>
                          </tr>
                        </tbody>
                        <tfoot className="bg-slate-900 dark:bg-slate-950 text-white font-black border-t-2 border-slate-900 dark:border-slate-700 text-xs">
                          <tr className="divide-x divide-slate-700/80">
                            <td colSpan={2} className="py-2.5 px-3 font-sans uppercase font-black text-[11px] text-slate-100">
                              Total Cost — {out.productName}
                              <span className="block font-bold text-[10.5px] text-emerald-300 mt-0.5">
                                Unit Cost = <strong className="text-white font-black">₹{formatIndian(finalUnitCost)}</strong> / {out.uom}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-emerald-300 text-sm tabular-nums whitespace-nowrap">
                              ₹{formatIndian(finalTotalCost)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 5. Direct Production Labour Day-Wise Crew Bifurcation Audit */}
            <div className="space-y-3 pt-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-amber-600 text-white font-bold text-xs flex items-center justify-center">
                    5
                  </span>
                  <h4 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5 font-sans">
                    <Users className="w-4 h-4 text-amber-600" />
                    Direct Production Labour Day-Wise Crew Bifurcation Audit
                  </h4>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">
                  Day-Wise Assigned Staff • Monthly CTC / 30 Day Salary Breakdown
                </span>
              </div>

              {/* Mobile & Tablet Cards (< lg): Day-Wise Crew Bifurcation */}
              <div className="lg:hidden print:hidden space-y-2.5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {scopedDays.flatMap(d => {
                    const dayLabel = `Day ${d.dayNo || 1} • ${formatDateDMY(d.productionDate || batch?.startDate)}`;
                    const batchCode = d.dayBatchCode || d.day_batch_code || batch?.batchCode || batch?.shortCode || '—';
                    const staffList = Array.isArray(d.assignedUsers) && d.assignedUsers.length > 0 ? d.assignedUsers : [];

                    if (staffList.length > 0) {
                      return staffList.map((u, uIdx) => {
                        const staffName = cleanStaffNameOnly(u);
                        const empId = u?.empId || u?.userCode || u?.employeeId ? ` (${u?.empId || u?.userCode || u?.employeeId})` : '';
                        const role = u?.role || 'PRODUCTION_STAFF';
                        const yearlyCtc = Number(u?.yearlyCtc || 0);
                        const grossPay = Number(u?.grossPay || 0);
                        const monthlySalary = Number(u?.monthlySalary || (yearlyCtc > 0 ? Math.round((yearlyCtc / 12) * 100) / 100 : (grossPay > 0 ? grossPay : 0)));
                        const daySalary = Number(u?.daySalary || (monthlySalary > 0 ? Math.round(monthlySalary / 30) : 0));
                        const lineAmt = Number(u?.amount !== undefined ? u.amount : (daySalary > 0 ? daySalary : 0));

                        return (
                          <div
                            key={`m-clean-labour-${d.dayNo || 1}-${u.id || uIdx}`}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 text-xs font-mono"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-sans font-bold text-slate-900 dark:text-white">{dayLabel}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[10.5px] border border-indigo-200 dark:border-indigo-800">
                                    {batchCode}
                                  </span>
                                </div>
                                <div className="font-sans font-extrabold text-slate-800 dark:text-slate-100 mt-1 break-words">
                                  {staffName}{empId}
                                </div>
                              </div>
                              <span className="font-black text-amber-600 dark:text-amber-400 text-sm shrink-0">
                                ₹{formatIndian(lineAmt)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                              <span className="font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">
                                {role}
                              </span>
                              <span className="text-slate-600 dark:text-slate-400">
                                {yearlyCtc > 0
                                  ? `CTC ₹${formatIndian(yearlyCtc)}/yr (₹${formatIndian(daySalary)}/day)`
                                  : grossPay > 0
                                    ? `Gross ₹${formatIndian(grossPay)}/mo (₹${formatIndian(daySalary)}/day)`
                                    : monthlySalary > 0
                                      ? `Mo ₹${formatIndian(monthlySalary)} (₹${formatIndian(daySalary)}/day)`
                                      : lineAmt > 0
                                        ? `Day Rate: ₹${formatIndian(lineAmt)}`
                                        : 'Standard Shift Wage'}
                              </span>
                            </div>
                          </div>
                        );
                      });
                    } else {
                      const fallbackName = formatAssignedStaff(d.assignedUsers, d.completedBy || d.startedBy || batch?.startedBy);
                      const dayLabourAmt = Number(d.labourTotalCost ?? d.labourCost ?? 0);
                      return (
                        <div
                          key={`m-clean-labour-fallback-${d.dayNo || 1}`}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 text-xs font-mono"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-sans font-bold text-slate-900 dark:text-white">{dayLabel}</span>
                                <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[10.5px]">
                                  {batchCode}
                                </span>
                              </div>
                              <div className="font-sans font-extrabold text-slate-800 dark:text-slate-100 mt-1 break-words">
                                {fallbackName}
                              </div>
                            </div>
                            <span className="font-black text-amber-600 dark:text-amber-400 text-sm shrink-0">
                              ₹{formatIndian(dayLabourAmt)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                            <span className="font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                              Floor Operator
                            </span>
                            <span className="text-slate-500 italic">Shift Crew Allocation</span>
                          </div>
                        </div>
                      );
                    }
                  })}
                </div>

                <div className="p-3 rounded-xl bg-slate-900 text-white font-mono text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-sans uppercase font-black tracking-wider text-amber-400 block">TOTAL DIRECT LABOUR</span>
                    <span className="font-sans text-slate-300 text-[11px]">
                      {scopedDays.reduce((acc, d) => acc + (Array.isArray(d.assignedUsers) && d.assignedUsers.length > 0 ? d.assignedUsers.length : 1), 0)} Assigned Crew Shift(s) across {scopedDays.length} Day(s)
                    </span>
                  </div>
                  <span className="font-black text-amber-400 text-sm">₹{formatIndian(directLabourCost)}</span>
                </div>
              </div>

              <div className="hidden lg:block print:block overflow-x-auto rounded-xl border border-slate-300 dark:border-slate-700">
                <table className="w-full text-left text-xs font-mono border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[10.5px] uppercase font-bold">
                      <th className="py-2.5 px-3 font-sans">Day &amp; Production Date</th>
                      <th className="py-2.5 px-3 font-sans">Day Batch No</th>
                      <th className="py-2.5 px-3 font-sans">Assigned Staff &amp; ID</th>
                      <th className="py-2.5 px-3 font-sans">Role / Designation</th>
                      <th className="py-2.5 px-3 font-sans">Salary Basis (User Master / 30)</th>
                      <th className="py-2.5 px-3 text-right">Day Charge (INR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {scopedDays.flatMap(d => {
                      const dayLabel = `Day ${d.dayNo || 1} • ${formatDateDMY(d.productionDate || batch?.startDate)}`;
                      const batchCode = d.dayBatchCode || d.day_batch_code || batch?.batchCode || batch?.shortCode || '—';
                      const staffList = Array.isArray(d.assignedUsers) && d.assignedUsers.length > 0 ? d.assignedUsers : [];

                      if (staffList.length > 0) {
                        return staffList.map((u, uIdx) => {
                          const staffName = cleanStaffNameOnly(u);
                          const empId = u?.empId || u?.userCode || u?.employeeId ? ` (${u?.empId || u?.userCode || u?.employeeId})` : '';
                          const role = u?.role || 'PRODUCTION_STAFF';
                          const yearlyCtc = Number(u?.yearlyCtc || 0);
                          const grossPay = Number(u?.grossPay || 0);
                          const monthlySalary = Number(u?.monthlySalary || (yearlyCtc > 0 ? Math.round((yearlyCtc / 12) * 100) / 100 : (grossPay > 0 ? grossPay : 0)));
                          const daySalary = Number(u?.daySalary || (monthlySalary > 0 ? Math.round(monthlySalary / 30) : 0));
                          const lineAmt = Number(u?.amount !== undefined ? u.amount : (daySalary > 0 ? daySalary : 0));

                          return (
                            <tr
                              key={`clean-labour-row-${d.dayNo || 1}-${u.id || uIdx}`}
                              className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30"
                            >
                              <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                                {dayLabel}
                              </td>
                              <td className="py-2.5 px-3 font-bold text-indigo-700 dark:text-indigo-300">
                                {batchCode}
                              </td>
                              <td className="py-2.5 px-3 font-sans font-semibold text-slate-800 dark:text-slate-200">
                                {staffName}{empId}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">
                                  {role}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 text-[11px]">
                                {yearlyCtc > 0 ? (
                                  <>CTC ₹{formatIndian(yearlyCtc)}/yr (Mo: ₹{formatIndian(monthlySalary)}) • /12 /30 = ₹{formatIndian(daySalary)}/day</>
                                ) : grossPay > 0 ? (
                                  <>Gross ₹{formatIndian(grossPay)}/mo • /30 = ₹{formatIndian(daySalary)}/day</>
                                ) : monthlySalary > 0 ? (
                                  <>Mo: ₹{formatIndian(monthlySalary)} • /30 = ₹{formatIndian(daySalary)}/day</>
                                ) : lineAmt > 0 ? (
                                  <>Day Rate: ₹{formatIndian(lineAmt)}</>
                                ) : (
                                  <span className="text-slate-400 italic">Standard Shift Wage</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-black text-amber-600 dark:text-amber-400">
                                ₹{formatIndian(lineAmt)}
                              </td>
                            </tr>
                          );
                        });
                      } else {
                        const fallbackName = formatAssignedStaff(d.assignedUsers, d.completedBy || d.startedBy || batch?.startedBy);
                        const dayLabourAmt = Number(d.labourTotalCost ?? d.labourCost ?? 0);
                        return (
                          <tr
                            key={`clean-labour-fallback-${d.dayNo || 1}`}
                            className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30"
                          >
                            <td className="py-2.5 px-3 font-sans font-bold text-slate-900 dark:text-white">
                              {dayLabel}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-indigo-700 dark:text-indigo-300">
                              {batchCode}
                            </td>
                            <td className="py-2.5 px-3 font-sans font-semibold text-slate-800 dark:text-slate-200">
                              {fallbackName}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">
                                Floor Operator
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-500 italic text-[11px]">
                              Shift Crew Allocation
                            </td>
                            <td className="py-2.5 px-3 text-right font-black text-amber-600 dark:text-amber-400">
                              ₹{formatIndian(dayLabourAmt)}
                            </td>
                          </tr>
                        );
                      }
                    })}
                  </tbody>
                  <tfoot className="bg-slate-900 text-white font-bold border-t-2 border-slate-900">
                    <tr>
                      <td colSpan={2} className="py-2.5 px-3 font-sans uppercase font-black tracking-wider text-amber-400 text-xs">
                        TOTAL DIRECT LABOUR
                      </td>
                      <td colSpan={3} className="py-2.5 px-3 font-sans text-slate-300 text-xs">
                        {scopedDays.reduce((acc, d) => acc + (Array.isArray(d.assignedUsers) && d.assignedUsers.length > 0 ? d.assignedUsers.length : 1), 0)} Assigned Crew Shift(s) across {scopedDays.length} Day(s)
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-amber-400 text-sm">
                        ₹{formatIndian(directLabourCost)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ── 8. COMPACT ANALYTICS CHARTS (BAR, LINE & PIE IN SINGLE ROW) ── */}
        {(() => {
          const chartBarItems = scopedDays.length > 1
            ? scopedDays.slice(0, 6).map(d => ({
                label: `D${d.dayNo}`,
                planned: Number(d.totalExpectedQty || 0),
                actual: Number(d.totalOutputQty || 0)
              }))
            : consolidatedYieldRows.slice(0, 5).map((yr, idx) => ({
                label: (yr.productCode || yr.productName || `P${idx + 1}`).slice(0, 8),
                planned: Number(yr.expectedQty || 0),
                actual: Number(yr.actualGood || 0)
              }));
          const barMax = Math.max(1, ...chartBarItems.flatMap(b => [b.planned, b.actual]));

          const chartLinePts = scopedDays.length > 1
            ? scopedDays.slice(0, 7).map(d => ({
                label: `D${d.dayNo}`,
                pct: d.totalExpectedQty > 0 ? round2((Number(d.totalOutputQty || 0) / Number(d.totalExpectedQty)) * 100) : 100
              }))
            : consolidatedYieldRows.slice(0, 6).map((yr, idx) => ({
                label: (yr.productCode || yr.productName || `P${idx + 1}`).slice(0, 6),
                pct: Number(yr.yieldPct || 0)
              }));
          const lineMax = Math.max(105, ...chartLinePts.map(p => p.pct));

          const piePalette = ['#4f46e5', '#059669', '#d97706', '#9333ea', '#e11d48'];
          const pieRaw = canViewCost
            ? [
                { label: 'Base Mix', val: Number(scopedBaseRmCost || 0) },
                { label: 'Added+Pkg', val: Number(totalAddedRmsCost || 0) },
                { label: 'Labour', val: Number(directLabourCost || 0) },
                { label: 'EB Power', val: Number(electricityCost || 0) },
                { label: 'Overheads', val: Number(overheadCost || 0) }
              ].filter(s => s.val > 0)
            : (() => {
                const sorted = [...consolidatedYieldRows].sort((a, b) => Number(b.mixUsedMl || 0) - Number(a.mixUsedMl || 0));
                const top = sorted.slice(0, 4).map(r => ({ label: (r.productName || 'Product').slice(0, 12), val: Number(r.mixUsedMl || 0) }));
                const rest = sorted.slice(4).reduce((s, r) => s + Number(r.mixUsedMl || 0), 0);
                if (rest > 0) top.push({ label: 'Others', val: rest });
                return top.filter(s => s.val > 0);
              })();
          const pieSlices = pieRaw.length > 0 ? pieRaw : [{ label: 'Allocated', val: 100 }];
          const pieSum = pieSlices.reduce((s, x) => s + x.val, 0) || 1;
          const circumference = 2 * Math.PI * 22;
          const pieArcs = pieSlices.reduce((acc, sl) => {
            const segLen = (sl.val / pieSum) * circumference;
            const prevOffset = acc.length > 0 ? acc[acc.length - 1].endOffset : 0;
            acc.push({
              ...sl,
              dashArray: `${segLen} ${circumference}`,
              dashOffset: -prevOffset,
              endOffset: prevOffset + segLen,
            });
            return acc;
          }, []);

          return (
            <div className="space-y-3 print-break-avoid">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-indigo-600 text-white font-bold text-xs flex items-center justify-center">
                    {canViewCost ? 6 : 5}
                  </span>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    Production Analytics &amp; Performance Charts
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500">
                  Compact Bar (Yield) • Line (Efficiency %) • Pie ({canViewCost ? 'Cost Share' : 'Mix Share'})
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                {/* Bar Chart */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 space-y-1.5">
                  <div className="text-[10.5px] font-black uppercase text-slate-700 dark:text-slate-200">
                    Bar: {scopedDays.length > 1 ? 'Day-Wise Planned vs Good Yield' : 'Product Planned vs Good Yield'}
                  </div>
                  <svg viewBox="0 0 240 105" className="w-full h-28">
                    <line x1="26" y1="84" x2="232" y2="84" stroke="#94a3b8" strokeWidth="1" />
                    <line x1="26" y1="12" x2="26" y2="84" stroke="#94a3b8" strokeWidth="1" />
                    {chartBarItems.map((b, bi) => {
                      const slot = 200 / Math.max(1, chartBarItems.length);
                      const cx = 28 + bi * slot + slot / 2;
                      const bw = Math.min(14, Math.max(6, slot * 0.3));
                      const pH = Math.max(2, (b.planned / barMax) * 66);
                      const aH = Math.max(2, (b.actual / barMax) * 66);
                      return (
                        <g key={`ui-bar-${bi}`}>
                          <rect x={cx - bw - 1} y={84 - pH} width={bw} height={pH} fill="#94a3b8" rx="1.5" />
                          <rect x={cx + 1} y={84 - aH} width={bw} height={aH} fill="#059669" rx="1.5" />
                          <text x={cx + 1 + bw / 2} y={81 - aH} fontSize="8" fontWeight="700" textAnchor="middle" fill="#059669">
                            {formatExactQty(b.actual)}
                          </text>
                          <text x={cx} y="96" fontSize="8" fontWeight="700" textAnchor="middle" fill="#475569">
                            {b.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Line Chart */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 space-y-1.5">
                  <div className="text-[10.5px] font-black uppercase text-slate-700 dark:text-slate-200">
                    Line: Yield Efficiency % Trend ({yieldEfficiency}%)
                  </div>
                  <svg viewBox="0 0 240 105" className="w-full h-28">
                    <line x1="28" y1="84" x2="230" y2="84" stroke="#94a3b8" strokeWidth="1" />
                    <line x1="28" y1="12" x2="28" y2="84" stroke="#94a3b8" strokeWidth="1" />
                    <line x1="28" y1={84 - (100 / lineMax) * 66} x2="230" y2={84 - (100 / lineMax) * 66} stroke="#a7f3d0" strokeDasharray="3 2" strokeWidth="1" />
                    {chartLinePts.length > 0 && (() => {
                      const pts = chartLinePts.map((pt, pi) => ({
                        ...pt,
                        x: chartLinePts.length === 1 ? 129 : 42 + (pi * 172) / (chartLinePts.length - 1),
                        y: 84 - Math.min(66, Math.max(3, (pt.pct / lineMax) * 66))
                      }));
                      return (
                        <>
                          {pts.length > 1 && (
                            <polyline
                              fill="none"
                              stroke="#4f46e5"
                              strokeWidth="2.2"
                              points={pts.map(p => `${p.x},${p.y}`).join(' ')}
                            />
                          )}
                          {pts.map((p, pi) => (
                            <g key={`ui-line-${pi}`}>
                              <circle cx={p.x} cy={p.y} r="3.5" fill="#4f46e5" />
                              <text x={p.x} y={Math.max(10, p.y - 6)} fontSize="8" fontWeight="700" textAnchor="middle" fill="#4f46e5">
                                {round2(p.pct)}%
                              </text>
                              <text x={p.x} y="96" fontSize="8" fontWeight="700" textAnchor="middle" fill="#475569">
                                {p.label}
                              </text>
                            </g>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>

                {/* Pie / Donut Chart */}
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 space-y-1.5">
                  <div className="text-[10.5px] font-black uppercase text-slate-700 dark:text-slate-200">
                    Pie: {canViewCost ? 'Production Cost Share' : 'Mix Allocation Share'}
                  </div>
                  <div className="flex flex-col sm:flex-row items-center gap-3 sm:h-28">
                    <svg viewBox="0 0 64 64" className="w-24 h-24 shrink-0">
                      <g transform="rotate(-90 32 32)">
                        {pieArcs.map((sl, si) => (
                          <circle
                            key={`ui-pie-${si}`}
                            cx="32"
                            cy="32"
                            r="22"
                            fill="transparent"
                            stroke={piePalette[si % piePalette.length]}
                            strokeWidth="12"
                            strokeDasharray={sl.dashArray}
                            strokeDashoffset={sl.dashOffset}
                          />
                        ))}
                      </g>
                      <text x="32" y="34" fontSize="7" fontWeight="800" textAnchor="middle" fill="#334155">
                        {canViewCost ? 'COST' : 'MIX'}
                      </text>
                    </svg>
                    <div className="space-y-1 text-[10px] font-mono min-w-0 flex-1">
                      {pieSlices.map((sl, si) => (
                        <div key={`ui-pie-leg-${si}`} className="flex items-center justify-between gap-1 truncate">
                          <span className="flex items-center gap-1.5 truncate text-slate-700 dark:text-slate-300 font-sans font-semibold">
                            <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: piePalette[si % piePalette.length] }} />
                            <span className="truncate">{sl.label}</span>
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white shrink-0">
                            {round2((sl.val / pieSum) * 100)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ── 9. SECTION 7 / 6: VERIFIED REMARKS & AUTHORIZED PROCESS SIGN-OFF ── */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4 print-break-avoid">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-emerald-600 text-white font-bold text-xs flex items-center justify-center">
                {canViewCost ? 7 : 6}
              </span>
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                Quality Assurance &amp; Verified Authorized Signatures
              </h3>
            </div>
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-4 h-4" />
              <span>All Signatories Verified</span>
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 text-xs">
            <span className="block text-[10.5px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              Operator &amp; Supervisor Completion Remarks:
            </span>
            <p className="text-slate-700 dark:text-slate-300 italic font-mono">
              {completionNotes || `Production ${batch?.referenceNo || ''} (${durationDaysLabel}) verified across ${scopedDays.length} day(s).`}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 text-xs">
            <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-white dark:bg-slate-900 flex flex-col justify-between gap-3">
              <div className="space-y-1.5 text-center">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Production Floor In-Charge</span>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-700 border border-emerald-300">VERIFIED ✓</span>
                </div>
                <div className="font-bold text-slate-900 dark:text-white text-sm pt-1">
                  {batch?.completedBy || batch?.completed_by || batch?.startedBy || batch?.started_by || 'PRODUCTION STAFF'}
                </div>
                <div className="text-[10px] text-slate-400 font-mono">Ref: {batch?.referenceNo || batch?.batchNo || '—'}</div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 px-3 pt-9 pb-2 text-center">
                <div className="border-t border-slate-400/70 pt-1 text-[9.5px] uppercase font-bold tracking-widest text-slate-400">
                  Signature Here
                </div>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-white dark:bg-slate-900 flex flex-col justify-between gap-3">
              <div className="space-y-1.5 text-center">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Quality Assurance Inspector</span>
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-black border ${labTestRequired ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-emerald-100 text-emerald-700 border-emerald-300'}`}>
                    {labTestRequired ? 'LAB HOLD' : 'VERIFIED ✓'}
                  </span>
                </div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400 text-sm pt-1">
                  {labTestRequired ? 'QC LAB HOLD' : 'QC CLEARED - GRADE A'}
                </div>
                <div className="text-[10.5px] text-slate-500 font-semibold">
                  {labTestRequired ? 'Pending Lab Release' : 'Inventory &amp; Lots Verified'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 px-3 pt-9 pb-2 text-center">
                <div className="border-t border-slate-400/70 pt-1 text-[9.5px] uppercase font-bold tracking-widest text-slate-400">
                  Signature Here
                </div>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-white dark:bg-slate-900 flex flex-col justify-between gap-3">
              <div className="space-y-1.5 text-center">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 text-[10px] uppercase font-bold tracking-wider">Plant Operations Manager</span>
                  <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-700 border border-emerald-300">VERIFIED ✓</span>
                </div>
                <div className="font-bold text-slate-900 dark:text-white text-sm pt-1">
                  Authorized Signatory
                </div>
                <div className="text-[9.5px] text-slate-400 font-mono break-all">
                  ERP ID: #{String(batch?.id || batch?.referenceNo || '—')}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-300 dark:border-slate-700 px-3 pt-9 pb-2 text-center">
                <div className="border-t border-slate-400/70 pt-1 text-[9.5px] uppercase font-bold tracking-widest text-slate-400">
                  Signature Here
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── STANDALONE EDIT COMPLETED DAY OPERATIONAL COSTS MODAL ── */}
      {standaloneEditDay && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs no-print">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                  <Zap className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="break-words">Edit Operational Costs — {standaloneEditDay.dayLabel} ({standaloneEditDay.dayBatchCode})</span>
                </h4>
                <p className="text-[11px] text-slate-500">Dynamically recalculates unit costs &amp; stock valuation for this day&apos;s outputs</p>
              </div>
              <button type="button" onClick={() => setStandaloneEditDay(null)} className="text-slate-400 hover:text-slate-700 font-bold text-sm cursor-pointer shrink-0">✕</button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Electricity Amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={standaloneEditDay.ebTotalCost}
                  onChange={(e) => setStandaloneEditDay(p => ({ ...p, ebTotalCost: parseFloat(e.target.value) || 0 }))}
                  className="w-full h-9 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 px-2.5 font-mono font-bold text-sm text-amber-700 dark:text-amber-300"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Direct Labour Amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={standaloneEditDay.labourTotalCost}
                  onChange={(e) => {
                    const nextLab = parseFloat(e.target.value) || 0;
                    setStandaloneEditDay(p => {
                      const outs = p.outputs || [];
                      const shares = allocateAmountByMixVolume(outs, nextLab);
                      const updOuts = outs.map((o, idx) => ({
                        ...o,
                        labourAllocatedAmt: shares[idx] ?? 0
                      }));
                      return { ...p, labourTotalCost: nextLab, hasCustomProductLabour: false, outputs: updOuts };
                    });
                  }}
                  className="w-full h-9 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-950 px-2.5 font-mono font-bold text-sm text-indigo-700 dark:text-indigo-300"
                />
              </div>
            </div>

            {Array.isArray(standaloneEditDay.outputs) && standaloneEditDay.outputs.length > 0 && (
              <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5">
                <span className="text-[10px] font-bold uppercase text-slate-500 block">Per-Product Direct Labour Allocation:</span>
                {standaloneEditDay.outputs.map((o, oi) => (
                  <div key={`ed-out-${o.id || oi}`} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap font-bold text-slate-900 dark:text-white">
                        <span className="break-words">{o.productName}</span>
                        <ProductMetaPills code={o.productCode} category={o.productCategory} />
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5 break-all">{o.actualYield} {o.uom} • {o.productSerialNo}</div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={o.labourAllocatedAmt}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        setStandaloneEditDay(p => {
                          const updOuts = p.outputs.map((item, idx) => idx === oi ? { ...item, labourAllocatedAmt: val } : item);
                          const sumLab = round2(updOuts.reduce((s, item) => s + Number(item.labourAllocatedAmt || 0), 0));
                          return { ...p, labourTotalCost: sumLab, hasCustomProductLabour: true, outputs: updOuts };
                        });
                      }}
                      className="w-full sm:w-24 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-right font-mono font-bold shrink-0"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setStandaloneEditDay(null)} className="text-xs font-bold w-full sm:w-auto justify-center">Cancel</Button>
              <Button type="button" size="sm" disabled={savingStandaloneEdit} onClick={handleSaveStandaloneDayCostEdit} className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer w-full sm:w-auto justify-center">
                {savingStandaloneEdit ? 'Saving...' : 'Save & Recalculate Costs'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
