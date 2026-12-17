import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Boxes,
  Calendar,
  ExternalLink,
  Factory,
  Flame,
  IndianRupee,
  Layers,
  PackageCheck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import {
  DAY_BADGE_THEMES,
  fmtDateISO,
  fmtInr,
  fmtQty,
  formatMlAndLtr,
} from '@/utils/productionBatchReportUtils';

export default function ProductionBatchInspectorModal({
  drilldown,
  onClose,
  onOpenCleanSheet,
  onOpenCockpit,
}) {
  const [activeTab, setActiveTab] = useState('base');

  const batch = drilldown?.batch;
  const days = drilldown?.days || [];
  const outputs = drilldown?.outputs || [];
  const baseFormulations = drilldown?.baseFormulations || [];
  const rmAllocations = drilldown?.rmAllocations || [];
  const stockLots = drilldown?.stockLots || [];

  const groupedAddedRms = useMemo(() => {
    const added = rmAllocations.filter((r) => r.dayNo > 0);
    const map = new Map();
    for (const r of added) {
      const key = `${r.code}::${r.lotNumber}::${r.uom}`;
      if (!map.has(key)) {
        map.set(key, { ...r, usedForSet: new Set([r.usedFor]), count: 1 });
      } else {
        const cur = map.get(key);
        cur.qty = Number(cur.qty || 0) + Number(r.qty || 0);
        cur.liquidMl = Number(cur.liquidMl || 0) + Number(r.liquidMl || 0);
        cur.exclTax = Number(cur.exclTax || 0) + Number(r.exclTax || 0);
        cur.tax = Number(cur.tax || 0) + Number(r.tax || 0);
        cur.withTax = Number(cur.withTax || 0) + Number(r.withTax || 0);
        cur.totalCost = Number(cur.totalCost || 0) + Number(r.totalCost || 0);
        cur.usedForSet.add(r.usedFor);
        cur.count += 1;
      }
    }
    return [...map.values()].map((x) => ({
      ...x,
      usedForJoined: [...x.usedForSet].slice(0, 3).join(', ') + (x.usedForSet.size > 3 ? ` +${x.usedForSet.size - 3}` : ''),
    }));
  }, [rmAllocations]);

  if (!batch) return null;

  const tabs = [
    { key: 'base', label: 'Base Formula (%)', count: baseFormulations.length },
    { key: 'days', label: 'Day Runs', count: days.length },
    { key: 'outputs', label: 'SKU Outputs', count: outputs.length },
    { key: 'rms', label: 'Added RMs & Lots', count: groupedAddedRms.length },
    { key: 'lots', label: 'Stock Lots', count: stockLots.length },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-inspector-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex flex-col gap-2 border-b border-slate-200 bg-slate-50/90 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-orange-600 text-white">
                <Factory className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h3 id="batch-inspector-title" className="text-sm font-black tracking-tight text-slate-900 sm:text-base dark:text-white">
                {batch.referenceNo} · Clean Sheet & Behavior Audit
              </h3>
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                {batch.baseName}
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                {batch.status}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Dates: {fmtDateISO(batch.firstDayDate || batch.startDate)} → {fmtDateISO(batch.lastDayDate || batch.completeDate)} · Shift: {batch.shift} · Machine: {batch.machineLine} · Cycle: {batch.stageDurationText}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onOpenCleanSheet ? (
              <button
                type="button"
                onClick={() => onOpenCleanSheet(batch)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs hover:bg-indigo-700"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Full Clean Sheet</span>
              </button>
            ) : null}
            {onOpenCockpit ? (
              <button
                type="button"
                onClick={() => onOpenCockpit(batch)}
                className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1.5 text-[11px] font-bold text-orange-800 hover:bg-orange-100 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-200"
              >
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Floor Cockpit</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3 overflow-y-auto p-3 sm:p-4 text-xs">
          {/* 6-Card Behavior Summary Strip (mirrors ProductionCleanReportView top KPI strip) */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-2.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                <span>1. Days & Stage Execution</span>
                <Calendar className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-base font-black text-slate-900 dark:text-white">
                {batch.daysCount} Days · {batch.stageDurationText}
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                Staff: {batch.staffCount} members ({fmtQty(batch.staffHours, 1)} hrs) · Pauses: {batch.pauseHistoryCount}
              </div>
            </div>

            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-2.5 dark:border-amber-900/60 dark:bg-amber-950/25">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                <span>2. Pre-Mix, Evap ({batch.evapRatePct}%) & Post-Mix</span>
                <Flame className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-sm font-black text-slate-900 dark:text-white">
                Pre: {fmtQty(batch.preEvapMl / 1000, 2)} L → Post: {fmtQty(batch.postEvapMixMl / 1000, 2)} L
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                Evap: -{fmtQty(batch.evapLossMl / 1000, 2)} L ({fmtInr(batch.absorbedEvapValue)} absorbed) · Rate ₹{Number(batch.preEvapRatePerMl || 0).toFixed(4)} → ₹{Number(batch.postEvapRatePerMl || 0).toFixed(4)}/ml
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/25">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                <span>3. Cost Breakdown (Excl / GST / Booked)</span>
                <IndianRupee className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-base font-black text-emerald-700 dark:text-emerald-300">
                {fmtInr(batch.grandTotal)}
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                Base: {fmtInr(batch.baseMixCost)} · AddRM: {fmtInr(batch.addedRmCost)} · Lab: {fmtInr(batch.labourCost)} · EB: {fmtInr(batch.ebCost)}
              </div>
            </div>

            <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-2.5 dark:border-blue-900/60 dark:bg-blue-950/25">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-blue-800 dark:text-blue-300">
                <span>4. Cost / Unit & Pool Efficiency</span>
                <Layers className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-base font-black text-slate-900 dark:text-white">
                {fmtInr(batch.unitCost)} / unit · {batch.floorRunYieldPct}% Floor Yield
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                Allocated: {fmtQty(batch.allocatedMixMl / 1000, 2)} L ({batch.mixPoolUtilPct}%) · Mix Waste: {fmtQty(batch.wasteMixMl, 0)} ml
              </div>
            </div>

            <div className="rounded-xl border border-purple-200/80 bg-purple-50/40 p-2.5 dark:border-purple-900/60 dark:bg-purple-950/25">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-purple-800 dark:text-purple-300">
                <span>5. Raw Material Tax Split</span>
                <Boxes className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-sm font-black text-slate-900 dark:text-white">
                Excl: {fmtInr(batch.matExclTax)} · Tax: {fmtInr(batch.matTaxAmt)}
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                With Tax: {fmtInr(batch.matWithTax)} · Base Lines: {batch.baseLinesCount} · Added Lines: {batch.addedRmLinesCount}
              </div>
            </div>

            <div className="rounded-xl border border-cyan-200/80 bg-cyan-50/40 p-2.5 dark:border-cyan-900/60 dark:bg-cyan-950/25">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase text-cyan-800 dark:text-cyan-300">
                <span>6. Output Yield & Sale Potential</span>
                <PackageCheck className="h-3.5 w-3.5" />
              </div>
              <div className="mt-1 text-sm font-black text-slate-900 dark:text-white">
                Good: {fmtQty(batch.goodQty, 2)} ({batch.outputsCount} SKUs) · Sale: {fmtInr(batch.saleInclGst)}
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                Est. Gross Margin: {fmtInr(batch.estGrossProfit)} ({batch.estMarginPct}%) · Lots Rem: {fmtQty(batch.lotRemainingQty, 1)} / {fmtQty(batch.lotInitialQty, 1)}
              </div>
            </div>
          </div>

          {/* Drill-down Subtabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-2 dark:border-slate-800">
            {tabs.map((t) => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <span>{t.label}</span>
                  <span className={`rounded-full px-1.5 text-[10px] font-bold ${active ? 'bg-white/20' : 'bg-white dark:bg-slate-900'}`}>
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Tab Panels */}
          {activeTab === 'base' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2">RM Code</th>
                    <th className="px-2.5 py-2">Material Name</th>
                    <th className="px-2.5 py-2">Lot No</th>
                    <th className="px-2.5 py-2 text-right">Consumed Qty</th>
                    <th className="px-2.5 py-2 text-right">Milk 100% Form %</th>
                    <th className="px-2.5 py-2 text-right">Excl Tax</th>
                    <th className="px-2.5 py-2 text-right">GST Tax</th>
                    <th className="px-2.5 py-2 text-right">With Tax</th>
                    <th className="px-2.5 py-2 text-right">Booked Cost</th>
                    <th className="px-2.5 py-2 text-right">Liquid / Evap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {baseFormulations.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/60">
                      <td className="px-2.5 py-1.5 font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.rmCode}</td>
                      <td className="px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white">{r.rmName}</td>
                      <td className="px-2.5 py-1.5 font-mono text-[10.5px] text-slate-500">{r.lotBatchNo}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold">{fmtQty(r.takenQty, 2)} {r.uom}</td>
                      <td className="px-2.5 py-1.5 text-right">
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {r.formulationLabel}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(r.exclTax)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums text-amber-700 dark:text-amber-300">{fmtInr(r.tax)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold">{fmtInr(r.withTax)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-extrabold text-emerald-700 dark:text-emerald-300">{fmtInr(r.totalCost)}</td>
                      <td className="px-2.5 py-1.5 text-right text-[10.5px] text-blue-700 dark:text-blue-300">
                        {formatMlAndLtr(r.liquidMl)} {r.evaporates ? '(Evap)' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-900 text-white font-bold">
                  <tr>
                    <td colSpan={4} className="px-2.5 py-2">TOTAL BASE ({baseFormulations.length} ingredients)</td>
                    <td className="px-2.5 py-2 text-right font-mono">
                      {fmtQty(baseFormulations.reduce((s, r) => s + Number(r.formulationPct || 0), 0), 3)}%
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{fmtInr(baseFormulations.reduce((s, r) => s + r.exclTax, 0))}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{fmtInr(baseFormulations.reduce((s, r) => s + r.tax, 0))}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{fmtInr(baseFormulations.reduce((s, r) => s + r.withTax, 0))}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums text-emerald-300">{fmtInr(batch.baseMixCost)}</td>
                    <td className="px-2.5 py-2 text-right tabular-nums">{formatMlAndLtr(batch.preEvapMl)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {activeTab === 'days' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2">Day</th>
                    <th className="px-2.5 py-2">Date / Code</th>
                    <th className="px-2.5 py-2 text-right">Opening → Alloc → Rem</th>
                    <th className="px-2.5 py-2 text-right">Yield</th>
                    <th className="px-2.5 py-2 text-right">Base RM</th>
                    <th className="px-2.5 py-2 text-right">Added RM</th>
                    <th className="px-2.5 py-2 text-right">Labour</th>
                    <th className="px-2.5 py-2 text-right">EB / OH</th>
                    <th className="px-2.5 py-2 text-right">Day Total</th>
                    <th className="px-2.5 py-2">Staff & Stage Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {days.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/60">
                      <td className="px-2.5 py-1.5">
                        <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold ${DAY_BADGE_THEMES[d.dayColorIdx || 0]}`}>
                          {d.dayLabel}
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-semibold">{fmtDateISO(d.productionDate)}</div>
                        <div className="text-[10px] text-slate-500 font-mono">Batch: {d.dayBatchCode}</div>
                      </td>
                      <td className="px-2.5 py-1.5 text-right text-[10.5px] tabular-nums">
                        {fmtQty(d.openingMixMl / 1000, 1)}L → <strong>{fmtQty(d.allocatedMixMl / 1000, 1)}L</strong> → {fmtQty(d.remainingMixMl / 1000, 1)}L
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold">{fmtQty(d.actualYield, 1)} ({d.outputsCount} SKUs)</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(d.baseRmCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(d.addedRmCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(d.labourCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(d.ebCost + d.overheadCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-extrabold text-indigo-700 dark:text-indigo-300">{fmtInr(d.dayGrandTotal)}</td>
                      <td className="px-2.5 py-1.5 text-[10.5px]">
                        <div className="font-medium truncate max-w-[200px]" title={d.staffNames}>{d.staffNames}</div>
                        <div className="text-slate-500">{d.staffHours}h staff · {d.stageDurationText} stages</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'outputs' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2">Day</th>
                    <th className="px-2.5 py-2">SKU & Category</th>
                    <th className="px-2.5 py-2">Format / Mould</th>
                    <th className="px-2.5 py-2 text-right">Mix ml</th>
                    <th className="px-2.5 py-2 text-right">Good Qty</th>
                    <th className="px-2.5 py-2 text-right">Base + AddRM</th>
                    <th className="px-2.5 py-2 text-right">Lab / EB</th>
                    <th className="px-2.5 py-2 text-right">Total Cost</th>
                    <th className="px-2.5 py-2 text-right">Unit Cost</th>
                    <th className="px-2.5 py-2 text-right">Sale Incl GST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {outputs.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/60">
                      <td className="px-2.5 py-1.5 font-bold">D{o.dayNo}</td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-semibold text-slate-900 dark:text-white">{o.code} · {o.name}</div>
                        <div className="text-[10px] text-slate-500">{o.category} · {o.productBatchNo}</div>
                      </td>
                      <td className="px-2.5 py-1.5 text-[10.5px]">{o.mouldCode} {o.trays > 0 ? `(${o.trays}T × ${o.cavities}C)` : ''}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtQty(o.allocatedMixMl, 0)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold">{fmtQty(o.actualYield, 2)} {o.uom}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(o.baseRmCost + o.addedRmCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(o.labourCost + o.ebCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold text-indigo-700 dark:text-indigo-300">{fmtInr(o.totalCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(o.unitCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-300">{fmtInr(o.saleInclGst)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'rms' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2">Code</th>
                    <th className="px-2.5 py-2">Material & Role</th>
                    <th className="px-2.5 py-2">Used For</th>
                    <th className="px-2.5 py-2">Lot No</th>
                    <th className="px-2.5 py-2 text-right">Qty</th>
                    <th className="px-2.5 py-2 text-right">Excl Tax</th>
                    <th className="px-2.5 py-2 text-right">Tax</th>
                    <th className="px-2.5 py-2 text-right">With Tax</th>
                    <th className="px-2.5 py-2 text-right">Booked Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {groupedAddedRms.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/60">
                      <td className="px-2.5 py-1.5 font-mono font-bold text-indigo-700 dark:text-indigo-300">{r.code}</td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-semibold">{r.name}</div>
                        <div className="text-[10px] text-slate-500">{r.role}</div>
                      </td>
                      <td className="px-2.5 py-1.5 text-[10.5px] max-w-[200px] truncate" title={r.usedForJoined}>{r.usedForJoined}</td>
                      <td className="px-2.5 py-1.5 font-mono text-[10.5px] text-slate-500">{r.lotNumber}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold">{fmtQty(r.qty, 2)} {r.uom}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(r.exclTax)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums text-amber-700 dark:text-amber-300">{fmtInr(r.tax)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(r.withTax)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-300">{fmtInr(r.totalCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'lots' && (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-[11.5px]">
                <thead className="bg-slate-100 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2">Day</th>
                    <th className="px-2.5 py-2">Product</th>
                    <th className="px-2.5 py-2">Product Lot / Serial</th>
                    <th className="px-2.5 py-2 text-right">Produced</th>
                    <th className="px-2.5 py-2 text-right">Dispatched</th>
                    <th className="px-2.5 py-2 text-right">Remaining</th>
                    <th className="px-2.5 py-2 text-right">Unit Cost</th>
                    <th className="px-2.5 py-2 text-right">Rem Value</th>
                    <th className="px-2.5 py-2">Sellable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {stockLots.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/60">
                      <td className="px-2.5 py-1.5 font-bold">D{l.dayNo}</td>
                      <td className="px-2.5 py-1.5 font-semibold">{l.code} · {l.name}</td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-mono text-[10.5px]">{l.productBatchNo}</div>
                        <div className="font-mono text-[9.5px] text-slate-400">{l.productSerialNo}</div>
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtQty(l.initialQty, 2)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums text-blue-600 dark:text-blue-400">{fmtQty(l.dispatchedQty, 2)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold">{fmtQty(l.remainingQty, 2)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(l.unitCost)}</td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-300">{fmtInr(l.remainingCostValue)}</td>
                      <td className="px-2.5 py-1.5">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${l.isSellable ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-slate-100 text-slate-500'}`}>
                          {l.isSellable ? 'SELLABLE' : 'HOLD'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
