import { useMemo, useState } from 'react';
import {
  Calendar, ChevronDown, Clock, ExternalLink, Filter, Search, X,
} from 'lucide-react';
import {
  CHANNEL_FILTER_OPTIONS,
  PAYMENT_FILTER_OPTIONS,
  SALES_DATE_PRESETS,
  STAGE_FILTER_OPTIONS,
} from './salesFormatters';
import SearchableSelect from '@/components/ui/SearchableSelect';

function MultiSelectDim({ label, options = [], selected = [], onToggle }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const list = Array.isArray(options) ? options : [];
    if (!q.trim()) return list.slice(0, 100);
    const needle = q.toLowerCase();
    return list
      .filter((o) => String(o.label || '').toLowerCase().includes(needle) || String(o.value || '').toLowerCase().includes(needle))
      .slice(0, 100);
  }, [options, q]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition ${
          selected.length > 0
            ? 'border-[#0A6ED1] bg-blue-50/70 text-[#0A6ED1] dark:bg-blue-950/30 dark:text-blue-300'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
      >
        <span className="truncate">{label}{selected.length > 0 ? ` (${selected.length})` : ''}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30 bg-slate-950/25 sm:bg-transparent" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-3 bottom-4 z-40 sm:inset-auto sm:left-0 sm:top-full sm:mt-1 sm:w-64 sm:max-w-[85vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl sm:shadow-xl p-2.5 space-y-1.5">
            <div className="flex items-center justify-between sm:hidden pb-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{label}</span>
              <button type="button" onClick={() => setOpen(false)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${label.toLowerCase()}...`}
                className="w-full pl-6 pr-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="max-h-52 overflow-y-auto space-y-0.5">
              {filtered.length === 0 ? (
                <div className="text-[11px] text-slate-400 text-center py-3">No matches</div>
              ) : (
                filtered.map((opt) => (
                  <label
                    key={opt.value}
                    className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-[11px] text-slate-700 dark:text-slate-200"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(opt.value)}
                      onChange={() => onToggle(opt.value)}
                      className="rounded border-slate-300 text-[#0A6ED1]"
                    />
                    <span className="truncate">{opt.label}</span>
                  </label>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Executive-styled pinned filter bar for `/dashboard/sales`.
 * Uses solid background & flex-sibling positioning (never overlaps KPI cards or traps mobile sheets).
 */
export default function SalesFilterBar({
  preset,
  from,
  to,
  periodLabel,
  periodDateRange,
  dims,
  customerOptions = [],
  canViewFullReport = true,
  lastUpdated,
  onPresetChange,
  onCustomRange,
  onToggleDim,
  onRemoveChip,
  onNavigate,
}) {
  const [showDims, setShowDims] = useState(false);
  const [draft, setDraft] = useState(null);
  const draftFrom = draft?.from ?? from ?? '';
  const draftTo = draft?.to ?? to ?? '';

  const dimGroups = useMemo(
    () => [
      { key: 'customer', label: 'Customer', options: customerOptions },
      { key: 'stage', label: 'Doc Stage', options: STAGE_FILTER_OPTIONS },
      { key: 'payment', label: 'Payment Status', options: PAYMENT_FILTER_OPTIONS },
      { key: 'channel', label: 'Channel', options: CHANNEL_FILTER_OPTIONS },
    ],
    [customerOptions]
  );

  const activeChips = useMemo(() => {
    const chips = [];
    for (const g of dimGroups) {
      const vals = dims?.[g.key] || [];
      for (const v of vals) {
        const match = g.options.find((o) => o.value === v);
        chips.push({ key: g.key, label: g.label, value: v, display: match?.label || v });
      }
    }
    return chips;
  }, [dimGroups, dims]);

  return (
    <div className="relative shrink-0 z-20 px-2.5 sm:px-4 lg:px-5 py-1.5 lg:py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5">
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="hidden sm:inline text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 mr-1 whitespace-nowrap">
            Sales Dashboard
          </span>

          {canViewFullReport && (
            <>
              <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 min-w-0">
                <Calendar className="w-3.5 h-3.5 text-[#0A6ED1] shrink-0" />
                <SearchableSelect
                  value={preset}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next === 'custom') setDraft({ from: from || '', to: to || '' });
                    else setDraft(null);
                    onPresetChange(next);
                  }}
                  aria-label="Date preset"
                  className="text-xs font-semibold bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                >
                  {SALES_DATE_PRESETS.map((opt) => (
                    <option key={opt.key} value={opt.key} className="bg-white dark:bg-slate-900">
                      {opt.label}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {preset === 'custom' && (
                <div className="inline-flex flex-wrap sm:flex-nowrap items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
                  <input
                    type="date"
                    value={draftFrom}
                    onChange={(e) => setDraft({ from: e.target.value, to: draftTo })}
                    className="text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                    aria-label="From date"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <input
                    type="date"
                    value={draftTo}
                    onChange={(e) => setDraft({ from: draftFrom, to: e.target.value })}
                    className="text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                    aria-label="To date"
                  />
                  <button
                    type="button"
                    disabled={!draftFrom || !draftTo}
                    onClick={() => { onCustomRange(draftFrom, draftTo); setDraft(null); }}
                    className="px-2 py-0.5 text-[11px] font-bold rounded bg-[#0A6ED1] text-white cursor-pointer hover:bg-blue-700 disabled:opacity-50"
                  >
                    Apply
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowDims((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                  activeChips.length > 0 || showDims
                    ? 'border-[#0A6ED1] bg-blue-50 text-[#0A6ED1] dark:bg-blue-950/30 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Filter className="w-3.5 h-3.5 shrink-0" />
                <span>Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}</span>
              </button>

              {periodLabel && (
                <span
                  title={periodDateRange}
                  className="hidden xl:inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 text-[10.5px] font-medium text-[#0A6ED1] dark:text-blue-300 whitespace-nowrap"
                >
                  {periodLabel}{periodDateRange && preset !== 'all' ? ` · ${periodDateRange}` : ''}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {lastUpdated && (
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500 mr-1 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <Clock className="w-3 h-3 shrink-0" />
              Live · {lastUpdated.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' })} IST
            </span>
          )}
          <button
            type="button"
            onClick={() => onNavigate('/sales/list')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <span>Sales List</span>
            <ExternalLink className="w-3 h-3 opacity-60" />
          </button>
          {canViewFullReport && (
            <button
              type="button"
              onClick={() => onNavigate('/reports/sales_reports')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0A6ED1] hover:bg-[#0854A0] text-white text-[11px] font-semibold shadow-xs cursor-pointer whitespace-nowrap"
            >
              <span>Audit Report</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Multi-Select Dimensions Grid */}
      {canViewFullReport && showDims && (
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          {dimGroups.map((g) => (
            <MultiSelectDim
              key={g.key}
              label={g.label}
              options={g.options}
              selected={dims?.[g.key] || []}
              onToggle={(val) => onToggleDim(g.key, val)}
            />
          ))}
        </div>
      )}

      {/* Active Filter Chips */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {activeChips.map((chip) => (
            <span
              key={`${chip.key}-${chip.value}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-100 text-[#0A6ED1] dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
            >
              <span className="opacity-70">{chip.label}:</span> {chip.display}
              <button
                type="button"
                onClick={() => onRemoveChip(chip.key, chip.value)}
                className="hover:text-rose-600 cursor-pointer"
                aria-label={`Remove ${chip.label} ${chip.display}`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
