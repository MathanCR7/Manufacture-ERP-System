import { useMemo, useState } from 'react';
import {
  Calendar, ChevronDown, Clock, ExternalLink, FileDown, Filter, Search, X,
} from 'lucide-react';
import {
  COMPARE_OPTIONS,
  DIRECTION_OPTIONS,
  DOC_TYPE_OPTIONS,
  FINANCE_DATE_PRESETS,
  GROUP_BY_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
} from './financeFormatters';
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
 * Executive-styled pinned filter bar for `/dashboard/finance`.
 * Flex sibling (solid background) — never overlaps KPI cards or clips dropdowns on mobile/tablet.
 */
export default function FinanceFilterBar({
  preset,
  from,
  to,
  compare,
  groupBy,
  periodLabel,
  resolvedFrom,
  resolvedTo,
  dims,
  expenseCategoryOptions = [],
  lastUpdated,
  exportingPdf = false,
  onPresetChange,
  onCustomRange,
  onCompareChange,
  onGroupByChange,
  onToggleDim,
  onRemoveChip,
  onDownloadPdf,
  onNavigate,
}) {
  const [showDims, setShowDims] = useState(false);
  const [draft, setDraft] = useState(null);
  const draftFrom = draft?.from ?? from ?? '';
  const draftTo = draft?.to ?? to ?? '';

  const dimGroups = useMemo(
    () => [
      { key: 'direction', label: 'Direction', options: DIRECTION_OPTIONS },
      { key: 'docType', label: 'Document Type', options: DOC_TYPE_OPTIONS },
      { key: 'paymentStatus', label: 'Payment Status', options: PAYMENT_STATUS_OPTIONS },
      { key: 'expenseCategory', label: 'Expense Category', options: expenseCategoryOptions },
    ],
    [expenseCategoryOptions]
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

  const timeStr = lastUpdated
    ? new Intl.DateTimeFormat('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        timeZone: 'Asia/Kolkata',
      }).format(lastUpdated)
    : null;

  return (
    <div className="relative shrink-0 z-20 px-2.5 sm:px-4 lg:px-5 py-1.5 lg:py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5">
      <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="hidden sm:inline text-xs sm:text-sm font-black text-slate-900 dark:text-slate-100 mr-1 whitespace-nowrap">
            Finance Dashboard
          </span>

          {/* Date Preset */}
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
              {FINANCE_DATE_PRESETS.map((opt) => (
                <option key={opt.key} value={opt.key} className="bg-white dark:bg-slate-900">
                  {opt.label}
                </option>
              ))}
            </SearchableSelect>
          </div>

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
              <input
                type="date"
                value={draftFrom}
                onChange={(e) => setDraft({ from: e.target.value, to: draftTo })}
                className="text-[11px] bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
              />
              <span className="text-[10px] text-slate-400">to</span>
              <input
                type="date"
                value={draftTo}
                onChange={(e) => setDraft({ from: draftFrom, to: e.target.value })}
                className="text-[11px] bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onCustomRange(draftFrom, draftTo)}
                className="px-2 py-0.5 rounded bg-[#0A6ED1] text-white text-[10.5px] font-bold hover:bg-blue-700 cursor-pointer"
              >
                Apply
              </button>
            </div>
          )}

          {/* Compare */}
          <SearchableSelect
            value={compare}
            onChange={(e) => onCompareChange(e.target.value)}
            aria-label="Comparison period"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
          >
            {COMPARE_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </SearchableSelect>

          {/* Group By */}
          <SearchableSelect
            value={groupBy}
            onChange={(e) => onGroupByChange(e.target.value)}
            aria-label="Group trend by"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
          >
            {GROUP_BY_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </SearchableSelect>

          {/* Filters Toggle */}
          <button
            type="button"
            onClick={() => setShowDims((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
              activeChips.length > 0 || showDims
                ? 'border-[#0A6ED1] bg-blue-50/70 text-[#0A6ED1] dark:bg-blue-950/30 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}</span>
          </button>

          {/* Range Pill */}
          <span className="hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-50 text-[#0A6ED1] dark:bg-blue-950/40 dark:text-blue-300 whitespace-nowrap">
            {resolvedFrom || resolvedTo ? `${resolvedFrom || 'Start'} to ${resolvedTo || 'Today'}` : (periodLabel || 'All Time')}
          </span>
        </div>

        {/* Right Status & Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {timeStr && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <Clock className="w-3 h-3 text-slate-400" />
              <span>Live · {timeStr} IST</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => onNavigate?.('/finance/dashboard')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
            <span className="hidden sm:inline">Finance Console</span>
          </button>

          <button
            type="button"
            onClick={onDownloadPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A6ED1] hover:bg-blue-700 disabled:opacity-60 text-white px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-bold shadow-xs transition cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>{exportingPdf ? 'Generating…' : 'Download PDF'}</span>
          </button>
        </div>
      </div>

      {/* Expandable Multi-Select Dimension Filters */}
      {showDims && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1.5 border-t border-slate-200/80 dark:border-slate-800">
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
            <button
              key={`${chip.key}-${chip.value}`}
              type="button"
              onClick={() => onRemoveChip(chip.key, chip.value)}
              className="inline-flex items-center gap-1 rounded-full bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-2 py-0.5 text-[10.5px] font-semibold text-[#0A6ED1] dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
            >
              <span>{chip.label}: {chip.display}</span>
              <X className="w-3 h-3" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
