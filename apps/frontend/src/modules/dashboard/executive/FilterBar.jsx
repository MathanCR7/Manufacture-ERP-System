import { useMemo, useState } from 'react';
import {
  Calendar, ChevronDown, Clock, FileSpreadsheet, FileText, Filter, RefreshCw, RotateCcw, Search, X,
} from 'lucide-react';
import {
  COMPARE_OPTIONS,
  DATE_PRESET_OPTIONS,
  DIMENSION_META,
  GROUP_BY_OPTIONS,
} from './formatters';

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
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full mt-1 z-40 w-64 max-w-[85vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl p-2 space-y-1.5">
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
  loading,
  exporting,
  lastUpdated,
  onParamChange,
  onCustomRange,
  onToggleDim,
  onRemoveChip,
  onReset,
  onRefresh,
  onExport,
}) {
  const [showDims, setShowDims] = useState(false);
  const [customFrom, setCustomFrom] = useState(filters.from || '');
  const [customTo, setCustomTo] = useState(filters.to || '');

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
    <div className="sticky top-0 z-20 -mx-3 sm:-mx-5 lg:-mx-6 px-3 sm:px-5 lg:px-6 py-2.5 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Date preset */}
          <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
            <Calendar className="w-3.5 h-3.5 text-[#0A6ED1]" />
            <select
              value={filters.preset}
              onChange={(e) => onParamChange('preset', e.target.value)}
              className="text-xs font-semibold bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
              aria-label="Date preset"
            >
              {DATE_PRESET_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key} className="bg-white dark:bg-slate-900">{opt.label}</option>
              ))}
            </select>
          </div>

          {filters.preset === 'custom' && (
            <div className="inline-flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="text-xs bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onCustomRange(customFrom, customTo)}
                className="px-2 py-0.5 text-[11px] font-bold rounded bg-[#0A6ED1] text-white cursor-pointer hover:bg-blue-700"
              >
                Apply
              </button>
            </div>
          )}

          {/* Compare with */}
          <select
            value={filters.compare}
            onChange={(e) => onParamChange('compare', e.target.value)}
            className="text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-slate-700 dark:text-slate-200 cursor-pointer"
            aria-label="Compare with"
          >
            {COMPARE_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>vs {opt.label}</option>
            ))}
          </select>

          {/* Group trend by */}
          <select
            value={filters.groupBy || range?.groupBy || 'month'}
            onChange={(e) => onParamChange('groupBy', e.target.value)}
            className="text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-slate-700 dark:text-slate-200 cursor-pointer"
            aria-label="Group trend by"
          >
            {GROUP_BY_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>By {opt.label}</option>
            ))}
          </select>

          {/* Dimension filters drawer toggle */}
          <button
            type="button"
            onClick={() => setShowDims((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
              activeChips.length > 0 || showDims
                ? 'border-[#0A6ED1] bg-blue-50 text-[#0A6ED1] dark:bg-blue-950/30 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {lastUpdated && (
            <span className="hidden md:inline-flex items-center gap-1 text-[10.5px] text-slate-500 mr-1">
              <Clock className="w-3 h-3" />
              {lastUpdated.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' })} IST
            </span>
          )}
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => onExport('xlsx')}
            disabled={Boolean(exporting)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3 h-3" /> {exporting === 'xlsx' ? 'Exporting...' : 'Excel'}
          </button>
          <button
            type="button"
            onClick={() => onExport('pdf')}
            disabled={Boolean(exporting)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <FileText className="w-3 h-3" /> {exporting === 'pdf' ? 'Exporting...' : 'PDF'}
          </button>
        </div>
      </div>

      {/* Expandable Multi-Select Dimensions Grid */}
      {showDims && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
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
