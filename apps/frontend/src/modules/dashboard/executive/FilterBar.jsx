import { useMemo, useState } from 'react';
import {
  Calendar, ChevronDown, Clock, FileText, Filter, Search, X,
} from 'lucide-react';
import {
  COMPARE_OPTIONS,
  DATE_PRESET_OPTIONS,
  DIMENSION_META,
  GROUP_BY_OPTIONS,
} from './formatters';
import SearchableSelect from '@/components/ui/SearchableSelect';

function MultiSelectFilter({ meta, options = [], selected = [], onToggle }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const list = Array.isArray(options) ? options : [];
    if (!q.trim()) return list.slice(0, 80);
    const needle = q.toLowerCase();
    return list.filter((o) => String(o.label || '').toLowerCase().includes(needle) || String(o.value || '').toLowerCase().includes(needle)).slice(0, 80);
  }, [options, q]);

  if (meta.disabled) {
    return (
      <div
        title={meta.note}
        className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 text-[11px] text-slate-400 bg-slate-50/70 dark:bg-slate-900/50 cursor-not-allowed"
      >
        {meta.label}: <span className="italic">Not tracked</span>
      </div>
    );
  }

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
        <span className="truncate">
          {meta.label}{selected.length > 0 ? ` (${selected.length})` : ''}
        </span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30 bg-slate-950/25 sm:bg-transparent" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-3 bottom-4 z-40 sm:inset-auto sm:left-0 sm:top-full sm:mt-1 sm:w-64 sm:max-w-[85vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl sm:shadow-xl p-2.5 sm:p-2 space-y-1.5">
            <div className="flex items-center justify-between sm:hidden pb-1 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{meta.label}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                aria-label={`Close ${meta.label}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${meta.label.toLowerCase()}...`}
                className="w-full pl-6 pr-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="max-h-48 overflow-y-auto space-y-0.5">
              {filtered.length === 0 ? (
                <div className="text-[11px] text-slate-400 text-center py-3">No matches</div>
              ) : (
                filtered.map((opt) => {
                  const checked = selected.includes(opt.value);
                  return (
                    <label
                      key={opt.value}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-[11px] text-slate-700 dark:text-slate-200"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggle(meta.key, opt.value)}
                        className="rounded border-slate-300 text-[#0A6ED1]"
                      />
                      <span className="truncate">{opt.label}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function FilterBar({
  filters,
  range,
  filterOptions,
  exporting,
  lastUpdated,
  onPresetChange,
  onParamChange,
  onCustomRange,
  onToggleDim,
  onRemoveChip,
  onExport,
}) {
  const [showDims, setShowDims] = useState(false);
  const [customDraft, setCustomDraft] = useState(null);
  const customFrom = customDraft?.from ?? (filters.from || range?.from || '');
  const customTo = customDraft?.to ?? (filters.to || range?.to || '');

  const handlePresetChange = (nextPreset) => {
    if (nextPreset === 'custom') {
      const f = filters.from || range?.from || '';
      const t = filters.to || range?.to || '';
      setCustomDraft({ from: f, to: t });
      onPresetChange(nextPreset, f, t);
    } else {
      setCustomDraft(null);
      onPresetChange(nextPreset);
    }
  };

  const handleApplyCustom = () => {
    onCustomRange(customFrom, customTo);
    setCustomDraft(null);
  };

  const activeChips = useMemo(() => {
    const chips = [];
    for (const meta of DIMENSION_META) {
      if (meta.disabled) continue;
      const vals = filters.dims[meta.key] || [];
      const opts = Array.isArray(filterOptions[meta.key]) ? filterOptions[meta.key] : [];
      for (const v of vals) {
        const match = opts.find((o) => o.value === v);
        chips.push({ key: meta.key, label: meta.label, value: v, display: match?.label || v });
      }
    }
    return chips;
  }, [filters.dims, filterOptions]);

  return (
    <div className="relative shrink-0 z-20 px-2.5 sm:px-4 lg:px-5 py-1.5 lg:py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5 lg:space-y-2">
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-1.5 sm:gap-2 min-w-0 w-full lg:w-auto">
          {/* Date preset */}
          <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 sm:py-1 min-w-0">
            <Calendar className="w-3.5 h-3.5 text-[#0A6ED1] shrink-0" />
            <SearchableSelect
              value={filters.preset}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="w-full sm:w-auto text-xs font-semibold bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer truncate"
              aria-label="Date preset"
            >
              {DATE_PRESET_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key} className="bg-white dark:bg-slate-900">{opt.label}</option>
              ))}
            </SearchableSelect>
          </div>

          {filters.preset === 'custom' && (
            <div className="col-span-2 sm:col-span-1 inline-flex flex-wrap sm:flex-nowrap items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 min-w-0">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomDraft({ from: e.target.value, to: customTo })}
                className="flex-1 sm:flex-none min-w-0 text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                aria-label="From date"
              />
              <span className="text-xs text-slate-400 shrink-0">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomDraft({ from: customFrom, to: e.target.value })}
                className="flex-1 sm:flex-none min-w-0 text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
                aria-label="To date"
              />
              <button
                type="button"
                onClick={handleApplyCustom}
                disabled={!customFrom || !customTo}
                className="px-2 py-0.5 text-[11px] font-bold rounded bg-[#0A6ED1] text-white cursor-pointer hover:bg-blue-700 disabled:opacity-50 shrink-0"
              >
                Apply
              </button>
            </div>
          )}

          {/* Compare with */}
          <SearchableSelect
            value={filters.preset === 'all_time' ? 'none' : filters.compare}
            disabled={filters.preset === 'all_time'}
            onChange={(e) => onParamChange('compare', e.target.value)}
            className="w-full sm:w-auto min-w-0 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed truncate"
            aria-label="Compare with"
          >
            {COMPARE_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.key === 'none' ? opt.label : `vs ${opt.label}`}
              </option>
            ))}
          </SearchableSelect>

          {/* Group trend by */}
          <SearchableSelect
            value={filters.groupBy || range?.groupBy || 'month'}
            onChange={(e) => onParamChange('groupBy', e.target.value)}
            className="w-full sm:w-auto min-w-0 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-slate-700 dark:text-slate-200 cursor-pointer truncate"
            aria-label="Group trend by"
          >
            {GROUP_BY_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>By {opt.label}</option>
            ))}
          </SearchableSelect>

          {/* Dimension filters drawer toggle */}
          <button
            type="button"
            onClick={() => setShowDims((v) => !v)}
            className={`w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
              activeChips.length > 0 || showDims
                ? 'border-[#0A6ED1] bg-blue-50 text-[#0A6ED1] dark:bg-blue-950/30 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Filter className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}</span>
          </button>
          {range?.from && range?.to && (
            <span
              className="hidden xl:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-50/80 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 text-[10.5px] font-medium text-[#0A6ED1] dark:text-blue-300 whitespace-nowrap"
              title="Active IST date range and comparison period"
            >
              <span>{range.from} to {range.to}</span>
              {range.prevFrom && range.prevTo && (
                <span className="text-slate-500 dark:text-slate-400">· vs {range.prevFrom} to {range.prevTo}</span>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-1.5 w-full lg:w-auto">
          {lastUpdated && (
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-slate-500 lg:mr-1 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <Clock className="w-3 h-3 shrink-0" />
              Live · {lastUpdated.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' })} IST
            </span>
          )}
          <button
            type="button"
            onClick={() => onExport('pdf')}
            disabled={Boolean(exporting)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A6ED1] hover:bg-[#0854A0] text-white text-xs font-semibold shadow-sm cursor-pointer disabled:opacity-50 transition whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" /> {exporting === 'pdf' ? 'Generating PDF...' : 'Download PDF'}
          </button>
        </div>
      </div>

      {/* Compact date range & comparison caption on mobile/tablet only (desktop shows inline pill above) */}
      {range?.from && range?.to && (
        <div className="xl:hidden flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium text-[#0A6ED1] dark:text-blue-300">
          <span>{range.from} to {range.to}</span>
          {range.prevFrom && range.prevTo && (
            <span className="text-slate-500 dark:text-slate-400">· vs {range.prevFrom} to {range.prevTo}</span>
          )}
        </div>
      )}

      {/* Expandable Multi-Select Dimensions Grid */}
      {showDims && (
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 max-h-[45vh] overflow-y-auto sm:max-h-none sm:overflow-visible">
          {DIMENSION_META.map((meta) => (
            <MultiSelectFilter
              key={meta.key}
              meta={meta}
              options={filterOptions[meta.key]}
              selected={filters.dims[meta.key] || []}
              onToggle={onToggleDim}
            />
          ))}
        </div>
      )}

      {/* Applied Filter Chips */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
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
