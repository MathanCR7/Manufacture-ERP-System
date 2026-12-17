import { useEffect, useState } from 'react';
import {
  X,
  Boxes,
  Package,
  Layers,
  Factory,
  TrendingUp,
  ArrowUpRight,
  Wrench,
  Droplets,
  IndianRupee,
} from 'lucide-react';
import { fmtQty, fmtInr, fmtSignedInr } from '@/utils/mouldBulkReportUtils';

export default function MouldBulkInspectorModal({
  detail,
  onClose,
  onOpenBatch,
}) {
  const [activeTab, setActiveTab] = useState('breakdown');

  useEffect(() => {
    if (!detail) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [detail, onClose]);

  if (!detail) return null;

  const isMould = detail.type === 'MOULD';
  const m = detail.metrics || {};
  const specs = detail.specs || {};
  const totalCost = m.totalCost > 0 ? m.totalCost : 0.0001;

  const costParts = [
    { label: 'Base Mix (Post-Evap)', value: m.baseMixCost, color: 'bg-blue-500', textCls: 'text-blue-700 dark:text-blue-300' },
    { label: 'Flavour & Mix-Ins', value: m.flavourCost, color: 'bg-indigo-500', textCls: 'text-indigo-700 dark:text-indigo-300' },
    ...(isMould
      ? [{ label: `Wooden Sticks (${fmtQty(m.stickQty, 0)} Nos)`, value: m.stickCost, color: 'bg-amber-500', textCls: 'text-amber-700 dark:text-amber-300' }]
      : []),
    { label: `Packing (${fmtQty(m.packingQtyEntry)} ${isMould ? 'pcs' : 'units'})`, value: m.packingCost, color: 'bg-orange-500', textCls: 'text-orange-700 dark:text-orange-300' },
    { label: 'Direct Labour & EB/OH', value: m.labourCost + m.ebCost + m.overheadCost, color: 'bg-emerald-500', textCls: 'text-emerald-700 dark:text-emerald-300' },
  ];

  const tabs = [
    { id: 'breakdown', label: 'Cost, Stick & Packing' },
    { id: 'products', label: `${isMould ? 'Mould-Wise Products' : 'Bulk SKUs'} (${detail.products.length})` },
    { id: 'runs', label: `Batches & Runs (${detail.runs.length})` },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-0 sm:items-center sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`${detail.code} production breakdown`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Top Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-slate-50 via-white to-slate-50 px-4 py-3 dark:border-slate-800 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isMould
                ? 'bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300'
                : 'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300'
            }`}>
              {isMould ? <Boxes className="h-4.5 w-4.5" /> : <Package className="h-4.5 w-4.5" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white dark:bg-slate-700">
                  {detail.code}
                </span>
                <h3 className="truncate text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                  {detail.title}
                </h3>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  m.runsCount > 0
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}>
                  {m.runsCount > 0 ? `${m.runsCount} Runs · ${m.batchesCount} Batches` : 'Standby Master Mould (0 Runs)'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {detail.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="rounded-xl border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Good Output & Yield</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtQty(m.goodQty)} <span className="text-[11px] font-medium text-slate-500">{m.uom}</span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              {isMould ? `${specs.trays} trays · ` : ''}{fmtQty(m.mixUsedLtr)} L mix · {fmtQty(specs.wastePct)}% waste
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Production Cost & Unit</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-blue-700 dark:text-blue-300">
              {fmtInr(m.totalCost)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              {fmtInr(m.avgUnitCost)}/{m.uom} · {fmtInr(m.costPerLiterMix)}/L mix
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Tax Split (RM + Conv)</div>
            <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtInr(m.totalWithTax)}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              Excl: {fmtInr(m.totalExclTax)} · Tax: {fmtInr(m.matTax)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Sale Value & Est. Margin</div>
            <div className={`mt-0.5 text-sm font-bold tabular-nums ${m.estProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {fmtSignedInr(m.estProfit)} <span className="text-[10px]">({fmtQty(m.estMarginPct, 1)}%)</span>
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              MRP/Sale Incl GST: {fmtInr(m.saleInclGst)}
            </div>
          </div>
        </div>

        {/* Subtabs */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {activeTab === 'breakdown' && (
            <>
              {/* Visual Share Bar */}
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <IndianRupee className="h-3.5 w-3.5 text-blue-600" />
                    Cost Component Allocation ({fmtInr(m.totalCost)})
                  </span>
                  <span className="text-[11px] font-normal text-slate-500">
                    Post-evap absorbed base mix + added RMs + sticks + packing + labour/EB
                  </span>
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  {costParts.map((part) => {
                    const pct = m.totalCost > 0 ? Math.max(0, (part.value / totalCost) * 100) : 0;
                    if (pct <= 0) return null;
                    return (
                      <div
                        key={part.label}
                        style={{ width: `${pct}%` }}
                        title={`${part.label}: ${fmtInr(part.value)} (${pct.toFixed(1)}%)`}
                        className={`${part.color} h-full transition-all`}
                      />
                    );
                  })}
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {costParts.map((part) => {
                    const pct = m.totalCost > 0 ? (part.value / totalCost) * 100 : 0;
                    return (
                      <div key={part.label} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50/70 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`h-2.5 w-2.5 rounded-xs shrink-0 ${part.color}`} />
                          <span className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-300">{part.label}</span>
                        </div>
                        <div className="text-right shrink-0 pl-2">
                          <div className={`text-xs font-bold tabular-nums ${part.textCls}`}>{fmtInr(part.value)}</div>
                          <div className="text-[10px] text-slate-400">{pct.toFixed(1)}%</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Equipment & Linked RM Spec */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                    <Wrench className="h-3 w-3" /> Line / Machine & Spec
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">{specs.machineType}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {isMould ? `${specs.setsInPlant} mould set(s) in plant` : 'Direct tank / container pour'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                    <Droplets className="h-3 w-3" /> Default Linked RMs
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-slate-800 dark:text-slate-200 break-words">
                    {specs.linkedRmSpec}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-slate-400">
                    <Layers className="h-3 w-3" /> Consumed Stick & Packing Labels
                  </div>
                  <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-300">
                    {isMould ? <div>Sticks: <span className="font-semibold">{m.stickMaterialsLabel}</span></div> : null}
                    <div>Packing: <span className="font-semibold">{m.packingMaterialsLabel}</span></div>
                  </div>
                </div>
              </div>

              {/* Stick & Packing Consumed Matrix for this Format */}
              <div className="rounded-xl border border-slate-200 overflow-hidden dark:border-slate-800">
                <div className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 border-b border-slate-200 dark:bg-slate-800/80 dark:text-slate-100 dark:border-slate-700">
                  Stick & Packing Raw Materials Consumed on {detail.code}
                </div>
                {detail.stickPackLines.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-slate-500">
                    No stick or packing material charges logged for {detail.code}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-100/80 text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-1.5">RM Code & Name</th>
                          <th className="px-3 py-1.5">Role</th>
                          <th className="px-3 py-1.5 text-right">Entry Qty</th>
                          <th className="px-3 py-1.5 text-right">Stock Base Qty</th>
                          <th className="px-3 py-1.5 text-right">Output Made</th>
                          <th className="px-3 py-1.5 text-right">Excl Tax</th>
                          <th className="px-3 py-1.5 text-right">GST</th>
                          <th className="px-3 py-1.5 text-right">Booked Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {detail.stickPackLines.map((sp) => (
                          <tr key={sp.id}>
                            <td className="px-3 py-1.5 font-medium text-slate-900 dark:text-slate-100">
                              <span className="font-mono text-[10px] text-blue-600 dark:text-blue-400">{sp.rmCode}</span> {sp.rmName}
                            </td>
                            <td className="px-3 py-1.5">
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                sp.roleType === 'STICK'
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                  : 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300'
                              }`}>
                                {sp.roleType}
                              </span>
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{fmtQty(sp.entryQty)} {sp.entryUom}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{fmtQty(sp.baseQty, 4)} {sp.baseUom}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{fmtQty(sp.outputQty)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(sp.exclTax)}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(sp.tax)}</td>
                            <td className="px-3 py-1.5 text-right font-bold tabular-nums text-slate-900 dark:text-slate-100">{fmtInr(sp.bookedCost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'products' && (
            <div className="rounded-xl border border-slate-200 overflow-hidden dark:border-slate-800">
              {detail.products.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-slate-500">
                  No finished products produced yet under {detail.code}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-100 text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Product SKU</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2 text-right">Runs</th>
                        <th className="px-3 py-2 text-right">Mix (L)</th>
                        <th className="px-3 py-2 text-right">Good Qty</th>
                        <th className="px-3 py-2 text-right">Base Mix</th>
                        <th className="px-3 py-2 text-right">Flavour</th>
                        {isMould ? <th className="px-3 py-2 text-right">Stick</th> : null}
                        <th className="px-3 py-2 text-right">Packing</th>
                        <th className="px-3 py-2 text-right">Total Cost</th>
                        <th className="px-3 py-2 text-right">Unit Cost</th>
                        <th className="px-3 py-2 text-right">Sale Incl GST</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detail.products.map((p) => (
                        <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="px-3 py-1.5">
                            <span className="font-mono text-[10px] font-semibold text-blue-600 dark:text-blue-400">{p.productCode}</span>{' '}
                            <span className="font-medium text-slate-900 dark:text-slate-100">{p.productName}</span>
                          </td>
                          <td className="px-3 py-1.5 text-slate-500">{p.category}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{p.runsCount}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{fmtQty(p.mixLtr)}</td>
                          <td className="px-3 py-1.5 text-right font-bold tabular-nums">{fmtQty(p.goodQty)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(p.baseMixCost)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(p.flavourCost)}</td>
                          {isMould ? <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(p.stickCost)}</td> : null}
                          <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(p.packingCost)}</td>
                          <td className="px-3 py-1.5 text-right font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(p.totalCost)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{fmtInr(p.unitCost)}</td>
                          <td className="px-3 py-1.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">{fmtInr(p.saleInclGst)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'runs' && (
            <div className="space-y-3">
              {/* Batch Summary Strip */}
              {detail.batches.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {detail.batches.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => onOpenBatch?.(b.batchId)}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-left transition-all hover:border-blue-400 hover:bg-blue-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-blue-500"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Factory className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">{b.referenceNo}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-slate-500">
                          {b.startDate} · {b.runsCount} runs · {fmtQty(b.mixLtr)} L · {fmtQty(b.goodQty)} {m.uom}
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <div className="text-xs font-bold tabular-nums text-blue-700 dark:text-blue-300">{fmtInr(b.totalCost)}</div>
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          Open Batch <ArrowUpRight className="h-2.5 w-2.5" />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              {/* Individual Production Runs Table */}
              <div className="rounded-xl border border-slate-200 overflow-hidden dark:border-slate-800">
                {detail.runs.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-slate-500">No production runs recorded.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-100 text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-2">Date</th>
                          <th className="px-2.5 py-2">Batch</th>
                          <th className="px-2.5 py-2">Product</th>
                          <th className="px-2.5 py-2 text-right">Mix (L)</th>
                          <th className="px-2.5 py-2 text-right">Good Qty</th>
                          {isMould ? <th className="px-2.5 py-2 text-right">Stick</th> : null}
                          <th className="px-2.5 py-2 text-right">Packing</th>
                          <th className="px-2.5 py-2 text-right">Total Cost</th>
                          <th className="px-2.5 py-2 text-right">Unit Cost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {detail.runs.map((r) => (
                          <tr
                            key={r.id}
                            onClick={() => onOpenBatch?.(r.batchId)}
                            className="cursor-pointer hover:bg-blue-50/50 dark:hover:bg-slate-800/60"
                          >
                            <td className="px-2.5 py-1.5 whitespace-nowrap">{r.productionDate} <span className="text-[10px] text-slate-400">D{r.dayNo}</span></td>
                            <td className="px-2.5 py-1.5 font-mono text-[10px] font-semibold text-blue-600 dark:text-blue-400">{r.referenceNo}</td>
                            <td className="px-2.5 py-1.5 font-medium text-slate-900 dark:text-slate-100">
                              <span className="font-mono text-[10px] text-slate-500">{r.productCode}</span> {r.productName}
                            </td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtQty(r.mixLtr)}</td>
                            <td className="px-2.5 py-1.5 text-right font-semibold tabular-nums">{fmtQty(r.goodQty)}</td>
                            {isMould ? <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(r.stickCost)}</td> : null}
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(r.packingCost)}</td>
                            <td className="px-2.5 py-1.5 text-right font-bold tabular-nums">{fmtInr(r.totalCost)}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{fmtInr(r.unitCost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          <span className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            Click any batch or run row to inspect the full Production Clean Sheet
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
