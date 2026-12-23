import { RefreshCw, Search, X } from 'lucide-react';
import SearchableSelect from '@/components/ui/SearchableSelect';

/**
 * Shared top header row matching the clean full-width CRM list layout:
 * Left: Title pill badge + subtitle (+ optional extra pill).
 * Right: Action buttons (Import / Sync / Export / + Create ...).
 */
export function CrmPageHeaderBar({ title, subtitle, badge = null, actions = null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <span className="px-3.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100 shrink-0">
          {title}
        </span>
        {badge}
        {subtitle && (
          <span className="text-[11.5px] text-slate-500 dark:text-slate-400 whitespace-normal sm:truncate max-w-full">
            {subtitle}
          </span>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * Shared Row 1 toolbar card matching the clean full-width CRM filter layout:
 * Left: Full-width search input with clear button.
 * Right: Sort searchable dropdown + View switcher + Refresh icon button.
 */
export function CrmActionToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search...',
  sortControl = null,
  viewControls = null,
  onRefresh = null,
  isFetching = false,
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center gap-2.5 shadow-sm">
      <div className="relative flex-1 min-w-[200px]">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="w-full h-9 pl-9 pr-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[13px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {sortControl}
        {viewControls && (
          <div className="flex items-center gap-1">
            {viewControls}
          </div>
        )}
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh"
            className="h-9 w-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Shared Row 2 always-visible pill filter bar:
 * Left: Segmented pill group inside soft gray track (e.g., All | Scheduled | Completed | Missed).
 * Middle: Optional standalone quick toggle pills (e.g., Today, Due Today, Pinned on Map) +
 *         compact pill-shaped SearchableSelect dropdowns (highlighted blue when selected).
 * Right: Red "Clear all" link when any filter or search is active.
 */
export function CrmSegmentedFilterBar({
  segments = [],
  activeSegment = '',
  onSegmentChange,
  toggles = [],
  dropdowns = [],
  hasActiveFilters = false,
  onClearAll,
}) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 flex flex-wrap items-center gap-2 shadow-sm">
      {segments.length > 0 && (
        <div className="inline-flex flex-nowrap sm:flex-wrap items-center gap-0.5 p-1 rounded-full bg-slate-100/95 dark:bg-slate-800/90 max-w-full overflow-x-auto sm:overflow-visible">
          {segments.map((seg) => {
            const active = activeSegment === seg.key;
            return (
              <button
                key={seg.key || '__all__'}
                type="button"
                onClick={() => onSegmentChange?.(seg.key)}
                className={`h-7 px-3.5 rounded-full text-xs whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-950 text-blue-600 dark:text-blue-400 font-bold shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium'
                }`}
              >
                {seg.label}
              </button>
            );
          })}
        </div>
      )}

      {toggles.map((tg) => (
        <button
          key={tg.key}
          type="button"
          onClick={tg.onClick}
          className={`h-9 px-3.5 rounded-full border text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            tg.active
              ? 'border-blue-400 dark:border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 font-semibold'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-300 hover:text-blue-700 dark:hover:text-blue-300 font-medium'
          }`}
        >
          {tg.label}
        </button>
      ))}

      {dropdowns.map((dd) => {
        const isSet = dd.value !== undefined && dd.value !== null && String(dd.value) !== '';
        const normalizedOptions = (dd.options || []).map((opt) =>
          typeof opt === 'object' && opt !== null ? opt : { value: String(opt), label: String(opt) }
        );
        return (
          <SearchableSelect
            key={dd.key}
            value={dd.value ?? ''}
            onChange={(e) => dd.onChange?.(e.target.value)}
            searchPlaceholder={dd.searchPlaceholder || `Search ${dd.label.toLowerCase()}...`}
            title={dd.label}
            aria-label={dd.label}
            chevronClassName={isSet ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}
            className={`h-9 px-3.5 rounded-full text-xs shrink-0 max-w-[160px] sm:max-w-[190px] w-auto ${
              isSet
                ? 'border-blue-400 dark:border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 hover:border-blue-500 font-semibold'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-blue-300 font-medium'
            }`}
          >
            <option value="">{dd.label}</option>
            {normalizedOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </SearchableSelect>
        );
      })}

      {hasActiveFilters && onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="sm:ml-auto text-xs font-semibold text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300 hover:underline px-2 py-1 whitespace-nowrap cursor-pointer shrink-0"
        >
          Clear all
        </button>
      )}
    </div>
  );
}

/**
 * Collapsible horizontal Filter Card — ONLY shown when the user clicks "Filter".
 * Matches reference design:
 *  - Header: "Filter <Entity> by" + optional "Clear all" + close icon
 *  - Row 1: "System Defined Filters" + wrapped pill checkboxes
 *  - Row 2: "Filter By Fields" + "Find filter field..." input + 5-column checkbox grid
 *  - Active inputs row shown neatly underneath for any checked field filters
 */
export function CrmHorizontalFilterPanel({
  title,
  systemFilters = [],
  activeSystemFilter = '',
  onToggleSystemFilter,
  fieldDefs = [],
  filterQuery = '',
  onFilterQueryChange,
  enabledFields = {},
  onToggleField,
  fieldValues = {},
  renderFieldInput,
  hasActiveFilters = false,
  onClearAll,
  onClose,
}) {
  const q = filterQuery.trim().toLowerCase();
  const visibleSystem = systemFilters.filter((sf) => sf.label.toLowerCase().includes(q));
  const visibleFields = fieldDefs.filter((f) => f.label.toLowerCase().includes(q));
  const checkedFieldDefs = fieldDefs.filter((f) => Boolean(enabledFields[f.key]));

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5 shadow-xs animate-in fade-in slide-in-from-top-1 duration-150">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs sm:text-[13px] font-bold text-slate-800 dark:text-slate-100">
          {title}
        </h3>
        <div className="flex items-center gap-3">
          {hasActiveFilters && onClearAll && (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
            >
              <X className="h-3 w-3" /> Clear all
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Hide filters"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* System Defined Filters row */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
        <p className="text-[11.5px] font-bold text-slate-700 dark:text-slate-200 sm:w-44 shrink-0">
          System Defined Filters
        </p>
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {visibleSystem.length === 0 ? (
            <span className="text-[11px] text-slate-400">No matching system filters</span>
          ) : (
            visibleSystem.map((sf) => {
              const active = activeSystemFilter === sf.key;
              return (
                <label
                  key={sf.key}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-medium cursor-pointer select-none transition-colors ${
                    active
                      ? 'border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 hover:border-blue-300 hover:text-blue-700 dark:hover:text-blue-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => onToggleSystemFilter(active ? '' : sf.key)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 accent-blue-600 cursor-pointer"
                  />
                  <span className="whitespace-nowrap">{sf.label}</span>
                </label>
              );
            })
          )}
        </div>
      </div>

      {/* Filter By Fields row */}
      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex flex-col sm:flex-row sm:items-start gap-2.5 sm:gap-4">
        <div className="sm:w-44 shrink-0 space-y-2">
          <p className="text-[11.5px] font-bold text-slate-700 dark:text-slate-200">
            Filter By Fields
          </p>
          <input
            type="text"
            value={filterQuery}
            onChange={(e) => onFilterQueryChange(e.target.value)}
            placeholder="Find filter field..."
            className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-[11.5px] text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex-1 min-w-0">
          {visibleFields.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-1">No matching fields.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-x-4 gap-y-2 pt-0.5">
              {visibleFields.map((def) => {
                const checked = Boolean(enabledFields[def.key]);
                const hasVal = Boolean(fieldValues[def.key]);
                return (
                  <label
                    key={def.key}
                    className={`flex items-center gap-2 text-xs cursor-pointer select-none truncate py-0.5 transition-colors ${
                      checked
                        ? 'text-blue-700 dark:text-blue-300 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400'
                    }`}
                    title={def.label}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleField(def.key, checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 accent-blue-600 shrink-0 cursor-pointer"
                    />
                    <span className="truncate">{def.label}</span>
                    {checked && hasVal && (
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-600 shrink-0" />
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Inline filter value inputs for checked fields */}
      {checkedFieldDefs.length > 0 && (
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {checkedFieldDefs.map((def) => (
            <div key={def.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate">
                  {def.label}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleField(def.key, true)}
                  className="text-slate-400 hover:text-rose-500 cursor-pointer"
                  title={`Remove ${def.label} filter`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              {renderFieldInput(def)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Shared footer pagination bar matching reference layout:
 * "Total Records X  [25 / page v]"  ...  "<  1 to 25  >"
 */
export function CrmPaginationBar({
  total,
  pageSize,
  onPageSizeChange,
  safePage,
  totalPages,
  onPageChange,
  ChevronLeftIcon,
  ChevronRightIcon,
}) {
  return (
    <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
      <div className="flex items-center gap-3">
        <span>
          Total Records <strong className="text-slate-900 dark:text-white">{total}</strong>
        </span>
        <SearchableSelect
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
          className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold"
        >
          {[10, 25, 50, 100].map((n) => (
            <option key={n} value={n}>{n} / page</option>
          ))}
        </SearchableSelect>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          className="p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ChevronLeftIcon className="h-3.5 w-3.5" />
        </button>
        <span className="font-semibold tabular-nums">
          {total === 0 ? '0 to 0' : `${(safePage - 1) * pageSize + 1} to ${Math.min(total, safePage * pageSize)}`}
        </span>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          className="p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
