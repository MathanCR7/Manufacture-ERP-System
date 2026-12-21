import { useNavigate } from 'react-router-dom';
import { Factory, Play, PlusCircle, ArrowRight, User, Layers, Flame, Droplets } from 'lucide-react';
import FioriCard from './FioriCard';
import FioriStatusPill from './FioriStatusPill';
import { FioriSkeleton, FioriEmptyState, FioriErrorRetry } from './FioriStateHandlers';
import DashboardDatePeriodFilter from './DashboardDatePeriodFilter';

const MAX_ROWS = 2;
const DESKTOP_COLS = 3;
const MAX_FULL_GRID = MAX_ROWS * DESKTOP_COLS; // 6 cards = 2 rows on desktop

export default function ActiveBatchesPanel({
  data,
  batches,
  period = 'all_time',
  onPeriodChange,
  customRange,
  onCustomRangeChange,
  isLoading,
  error,
  onRetry,
  updatedAt
}) {
  const navigate = useNavigate();
  const batchList = (Array.isArray(data) && data.length > 0) ? data : (Array.isArray(batches) ? batches : []);
  const hasOverflow = batchList.length > MAX_FULL_GRID;
  // Strictly cap to 2 rows on desktop: show 5 batch cards + View All card when > 6 batches
  const visibleBatches = hasOverflow ? batchList.slice(0, MAX_FULL_GRID - 1) : batchList;
  const hiddenCount = batchList.length - visibleBatches.length;
  const showViewAllCard = hasOverflow || visibleBatches.length % DESKTOP_COLS !== 0;

  return (
    <FioriCard
      eyebrow="Shop Floor Execution"
      title="Active Production Batches"
      icon={Factory}
      redirectRoute="/production/batches"
      updatedAt={updatedAt}
      action={
        <div className="flex flex-wrap items-center gap-1.5 max-w-full min-w-0">
          <DashboardDatePeriodFilter
            activePeriod={period}
            onPeriodChange={onPeriodChange}
            customRange={customRange}
            onCustomRangeChange={onCustomRangeChange}
          />
          <button
            type="button"
            onClick={() => navigate('/production/standard/add')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0A6ED1] hover:bg-blue-700 text-white text-[10px] font-semibold transition-colors cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>New Batch</span>
          </button>
        </div>
      }
    >
      {isLoading ? (
        <FioriSkeleton rows={4} height="h-48" />
      ) : error ? (
        <FioriErrorRetry error={error} onRetry={onRetry} />
      ) : (!batchList || batchList.length === 0) ? (
        <FioriEmptyState
          title="No Active Batches Running"
          message="There are currently no production batches in progress on the shop floor."
          actionButton={
            <button
              type="button"
              onClick={() => navigate('/production/standard/add')}
              className="px-3 py-1.5 rounded-lg bg-[#0A6ED1] text-white text-xs font-semibold cursor-pointer shadow-xs"
            >
              Start Formulation Batch
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleBatches.map((batch) => {
            const stages = Array.isArray(batch.stages) && batch.stages.length > 0
              ? batch.stages
              : [
                  'Mixing & Heating (VAT)',
                  'Aging Tank (4°C)',
                  'Continuous Freezer',
                  'Mould Filling & Sticks',
                  'Blast Hardening (-30°C)',
                  'Flow-wrap Packaging',
                  'Cold Room Storage'
                ];
            const totalStages = stages.length;
            const rawStatus = String(batch.status || '').trim();
            const normStatus = rawStatus.toUpperCase().replace(/\s+/g, '_');
            const isCompleted = Boolean(batch.isCompleted) || ['COMPLETED', 'DONE', 'QC_PASSED'].includes(normStatus);
            const isPaused = !isCompleted && (Boolean(batch.isPaused) || ['PAUSED', 'ON_HOLD', 'HOLD'].includes(normStatus));
            const isCancelled = ['CANCELLED', 'CANCELED', 'QC_FAILED', 'FAILED'].includes(normStatus);
            const isPlanned = !isCompleted && !isPaused && !isCancelled && ['PLANNED', 'DRAFT'].includes(normStatus);

            const progressPct = isCompleted
              ? 100
              : isPaused
              ? 50
              : isCancelled || isPlanned
              ? 0
              : Math.max(0, Math.min(100, Number(batch.stageProgressPercent ?? 0)));

            const currentIdx = isCompleted
              ? totalStages - 1
              : isPlanned
              ? -1
              : Math.max(0, Math.min(totalStages - 1, Number(batch.currentStageIndex ?? 0)));

            const doneQty = Number(batch.doneQty ?? batch.actualOutput ?? batch.partiallyDoneQty ?? 0);

            const pillConfig = isCompleted
              ? { label: 'Completed', type: 'good' }
              : isPaused
              ? { label: normStatus === 'ON_HOLD' ? 'On Hold' : 'Paused', type: 'warning' }
              : isCancelled
              ? { label: rawStatus || 'Cancelled', type: 'critical' }
              : isPlanned
              ? { label: rawStatus || 'Planned', type: 'neutral' }
              : { label: 'In Execution', type: 'in-progress' };

            const stageSummaryLabel = isCompleted
              ? `Completed (${totalStages}/${totalStages}): ${batch.currentStageName || stages[totalStages - 1]}`
              : isPaused
              ? `Paused (${progressPct}%): ${batch.currentStageName || stages[currentIdx]}`
              : isPlanned
              ? `Planned: ${stages[0]}`
              : `Stage ${Math.max(1, currentIdx + 1)}/${totalStages}: ${batch.currentStageName || stages[currentIdx]}`;

            const pctColorClass = isCompleted
              ? 'text-[#107E3E] dark:text-emerald-400'
              : isPaused
              ? 'text-[#A65800] dark:text-amber-400'
              : isCancelled
              ? 'text-[#BB0000] dark:text-rose-400'
              : 'text-[#0A6ED1] dark:text-blue-400';

            const barFillClass = isCompleted
              ? 'bg-[#107E3E]'
              : isPaused
              ? 'bg-amber-500'
              : isCancelled
              ? 'bg-rose-500'
              : 'bg-[#0A6ED1]';

            return (
              <div
                key={batch.id}
                onClick={() => navigate(`/production/batches?cockpitBatchId=${batch.id}`)}
                className="bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 hover:border-[#0A6ED1] dark:hover:border-blue-500 rounded-lg p-3 flex flex-col justify-between shadow-2xs hover:shadow-sm transition-all duration-200 cursor-pointer group"
                title="Click to open Production Floor Cockpit"
              >
                {/* Header: Batch Ref & Day Badge */}
                <div>
                  <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-1.5 mb-1.5">
                    <span className="font-mono text-xs font-black text-[#0A6ED1] dark:text-blue-400 group-hover:underline truncate">
                      {batch.referenceNo}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="px-1.5 py-0.5 rounded font-mono text-[9px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800">
                        Day {batch.activeDayNo} of {batch.totalDays} ({batch.dayBatchCode})
                      </span>
                      <FioriStatusPill status={pillConfig.label} type={pillConfig.type} size="xs" />
                    </div>
                  </div>

                  <div className="text-[13px] font-bold text-slate-800 dark:text-slate-100 truncate">
                    {batch.productName}
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                    Planned Qty: <strong className="text-slate-700 dark:text-slate-300 font-mono">{Number(batch.quantity || 0).toLocaleString('en-IN')} L</strong> • Done: <strong className="text-slate-700 dark:text-slate-300 font-mono">{doneQty.toLocaleString('en-IN')}</strong>
                  </div>
                </div>

                {/* Live Stage Progress Bar & Stage Stepper */}
                <div className="my-2.5">
                  <div className="flex items-center justify-between gap-2 text-[10px] mb-1">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 truncate" title={stageSummaryLabel}>
                      {stageSummaryLabel}
                    </span>
                    <span className={`font-mono font-bold shrink-0 ${pctColorClass}`}>
                      {progressPct}%
                    </span>
                  </div>

                  {/* Single exact percentage progress bar (100% Completed / 50% Paused / live % Active) */}
                  <div
                    className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden"
                    role="progressbar"
                    aria-valuenow={progressPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={stageSummaryLabel}
                    title={stageSummaryLabel}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${barFillClass}`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                {/* Mix Balance & Evaporation Radar */}
                <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-1.5 py-1.5 px-2 bg-white dark:bg-slate-900 rounded border border-slate-100 dark:border-slate-800 text-[9.5px]">
                  <div>
                    <div className="text-slate-400 text-[8.5px] uppercase font-bold flex items-center gap-0.5">
                      <Droplets className="w-2.5 h-2.5 text-blue-500" />
                      <span>Mix Prep</span>
                    </div>
                    <div className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate">
                      {batch.openingMixMl?.toLocaleString('en-IN')} ml
                    </div>
                  </div>

                  <div>
                    <div className="text-slate-400 text-[8.5px] uppercase font-bold flex items-center gap-0.5">
                      <Layers className="w-2.5 h-2.5 text-emerald-500" />
                      <span>Allocated</span>
                    </div>
                    <div className="font-mono font-bold text-slate-800 dark:text-slate-200 truncate">
                      {batch.allocatedMixMl?.toLocaleString('en-IN')} ml
                    </div>
                  </div>

                  <div>
                    <div className="text-slate-400 text-[8.5px] uppercase font-bold flex items-center gap-0.5">
                      <Flame className="w-2.5 h-2.5 text-amber-500" />
                      <span>Tank Left</span>
                    </div>
                    <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400 truncate">
                      {batch.remainingMixMl?.toLocaleString('en-IN')} ml
                    </div>
                  </div>
                </div>

                {/* Footer Operator Badge */}
                <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 mt-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60">
                  <span className="flex items-center gap-1">
                    <User className="w-3 h-3 text-slate-400" />
                    <span>Op: <strong>{batch.assignedOperator}</strong></span>
                  </span>
                  <span className="text-[9px] text-[#0A6ED1] dark:text-blue-400 font-bold flex items-center gap-0.5">
                    <span>Cockpit</span>
                    <ArrowRight className="w-2.5 h-2.5" />
                  </span>
                </div>
              </div>
            );
          })}

          {/* View All card completes the 2-row grid cleanly whenever there is overflow or an open slot */}
          {showViewAllCard && (
            <button
              type="button"
              onClick={() => navigate('/production/batches')}
              className="bg-slate-50/40 dark:bg-slate-800/20 border-2 border-dashed border-slate-200 dark:border-slate-800 hover:border-[#0A6ED1] dark:hover:border-blue-500 rounded-lg p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors group min-h-[170px] w-full"
            >
              <div className="p-2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 group-hover:text-[#0A6ED1] dark:group-hover:text-blue-400 transition-colors mb-2">
                <PlusCircle className="w-6 h-6" />
              </div>
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                View All Production Orders
              </div>
              <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                {hiddenCount > 0
                  ? `+${hiddenCount} more active batch${hiddenCount === 1 ? '' : 'es'} (${batchList.length} total)`
                  : 'Check scheduled recipes or start next sequence'}
              </div>
            </button>
          )}
          </div>

          {/* Always-visible compact footer bar with count & View All Production Orders button */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Showing <strong className="text-slate-700 dark:text-slate-200 font-mono">{visibleBatches.length}</strong> of{' '}
              <strong className="text-slate-700 dark:text-slate-200 font-mono">{batchList.length}</strong> active production batch{batchList.length === 1 ? '' : 'es'}
            </span>
            <button
              type="button"
              onClick={() => navigate('/production/batches')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0A6ED1]/30 bg-[#0A6ED1]/5 hover:bg-[#0A6ED1] text-[#0A6ED1] hover:text-white dark:border-blue-500/40 dark:bg-blue-950/40 dark:text-blue-400 dark:hover:bg-blue-600 dark:hover:text-white text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>View All Production Orders ({batchList.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </FioriCard>
  );
}
