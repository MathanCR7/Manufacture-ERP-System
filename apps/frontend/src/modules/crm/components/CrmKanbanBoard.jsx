import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  FoldHorizontal,
  UnfoldHorizontal,
} from 'lucide-react';

function hexToRgba(hex, alpha) {
  if (typeof hex !== 'string') return `rgba(100, 116, 139, ${alpha})`;
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return `rgba(100, 116, 139, ${alpha})`;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function readCollapsedState(storageKey) {
  if (!storageKey || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCollapsedState(storageKey, state) {
  if (!storageKey || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // ignore quota / privacy errors
  }
}

/**
 * Reusable CRM Kanban board with:
 *  - Expand / collapse each column to a slim vertical rail (matching screenshot)
 *  - Quick Collapse Empty / Collapse All / Expand All controls
 *  - Drag-and-drop onto BOTH expanded columns and collapsed rails
 *  - Default limit of 5 cards per column with "View more (+N)" -> scrollable list + "Show less"
 *  - Fully responsive (horizontal snap-scroll on mobile, flexible width fill on tablet/desktop)
 *
 * columns: Array<{
 *   key: string,
 *   label: string,
 *   color: string,          // hex accent color
 *   items: any[],
 *   metaText?: string,      // e.g. "10%"
 *   subtitle?: string,      // e.g. "₹2,50,000.00"
 *   railSummary?: string,   // e.g. "10% • ₹2,50,000.00"
 *   emptyText?: string,
 *   footer?: ReactNode,
 * }>
 */
export default function CrmKanbanBoard({
  storageKey = '',
  columns = [],
  renderCard,
  onDropItem,
  isLoading = false,
  cardLimit = 5,
  hintText = 'Drag cards between columns · Collapse unused columns into slim rails',
}) {
  const [collapsedMap, setCollapsedMap] = useState(() => readCollapsedState(storageKey));
  const [expandedCardsMap, setExpandedCardsMap] = useState({});
  const [dragOverKey, setDragOverKey] = useState(null);

  const updateCollapsed = (updater) => {
    setCollapsedMap((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveCollapsedState(storageKey, next);
      return next;
    });
  };

  const toggleColumnCollapse = (key) => {
    updateCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const expandAll = () => updateCollapsed({});

  const collapseAll = () => {
    const next = {};
    columns.forEach((col) => { next[col.key] = true; });
    updateCollapsed(next);
  };

  const collapseEmpty = () => {
    updateCollapsed((prev) => {
      const next = { ...prev };
      columns.forEach((col) => {
        if (!col.items || col.items.length === 0) next[col.key] = true;
      });
      return next;
    });
  };

  const toggleShowAllCards = (key) => {
    setExpandedCardsMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const collapsedCount = columns.filter((c) => Boolean(collapsedMap[c.key])).length;
  const emptyOpenCount = columns.filter((c) => (!c.items || c.items.length === 0) && !collapsedMap[c.key]).length;
  const allCollapsed = columns.length > 0 && collapsedCount === columns.length;

  return (
    <div className="space-y-2.5">
      {/* Compact Expand / Collapse Controls Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="hidden sm:inline">{hintText}</span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
            <span>{columns.length - collapsedCount} expanded</span>
            {collapsedCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-bold">
                {collapsedCount} collapsed
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={emptyOpenCount === 0}
            onClick={collapseEmpty}
            className="h-7 px-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            title="Collapse all empty columns into rails"
          >
            <FoldHorizontal className="h-3 w-3" />
            <span>Collapse Empty{emptyOpenCount > 0 ? ` (${emptyOpenCount})` : ''}</span>
          </button>

          {!allCollapsed && (
            <button
              type="button"
              onClick={collapseAll}
              className="h-7 px-2.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer transition-colors"
              title="Collapse all columns"
            >
              <span>Collapse All</span>
            </button>
          )}

          {collapsedCount > 0 && (
            <button
              type="button"
              onClick={expandAll}
              className="h-7 px-2.5 rounded-full border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-[11px] font-bold text-blue-600 dark:text-blue-300 inline-flex items-center gap-1 cursor-pointer transition-colors"
              title="Expand all collapsed columns"
            >
              <UnfoldHorizontal className="h-3 w-3" />
              <span>Expand All</span>
            </button>
          )}
        </div>
      </div>

      {/* Responsive Horizontal Kanban Board */}
      <div className="overflow-x-auto pb-3 -mx-0.5 px-0.5 snap-x snap-mandatory sm:snap-none">
        <div className="flex items-stretch gap-2.5 min-h-[460px] sm:min-h-[520px] w-full">
          {columns.map((col) => {
            const items = col.items || [];
            const isCollapsed = Boolean(collapsedMap[col.key]);
            const isDragOver = dragOverKey === col.key;
            const color = col.color || '#64748b';
            const showAllCards = Boolean(expandedCardsMap[col.key]);
            const hasMore = items.length > cardLimit;
            const visibleItems = showAllCards ? items : items.slice(0, cardLimit);
            const remainingCount = items.length - cardLimit;

            const handleDragOver = (e) => {
              e.preventDefault();
              if (dragOverKey !== col.key) setDragOverKey(col.key);
            };
            const handleDragLeave = (e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) {
                setDragOverKey((prev) => (prev === col.key ? null : prev));
              }
            };
            const handleDrop = (e) => {
              e.preventDefault();
              setDragOverKey(null);
              onDropItem?.(col.key);
            };

            // Collapsed Slim Vertical Rail (matching screenshot)
            if (isCollapsed) {
              return (
                <button
                  key={col.key}
                  type="button"
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => toggleColumnCollapse(col.key)}
                  title={`Expand ${col.label} (${items.length})`}
                  aria-label={`Expand ${col.label}`}
                  className={`group w-11 sm:w-12 shrink-0 snap-start rounded-xl border bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/90 flex flex-col items-center py-3 px-1 gap-2.5 cursor-pointer transition-colors shadow-sm ${
                    isDragOver
                      ? 'ring-2 ring-blue-500 border-blue-400 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                  style={{ borderTopWidth: '3px', borderTopColor: color }}
                >
                  {/* Vertical pill label */}
                  <span
                    className="rounded-full px-1 py-2.5 text-[11px] font-bold whitespace-nowrap tracking-tight transition-colors"
                    style={{
                      writingMode: 'vertical-rl',
                      color,
                      backgroundColor: hexToRgba(color, 0.1),
                      border: `1px solid ${hexToRgba(color, 0.35)}`,
                    }}
                  >
                    {col.label}
                  </span>

                  {/* Count badge */}
                  <span
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-black text-white tabular-nums shrink-0"
                    style={{ backgroundColor: color }}
                  >
                    {items.length}
                  </span>

                  {/* Optional vertical metadata (probability / total value) */}
                  {col.railSummary && (
                    <span
                      className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap tabular-nums"
                      style={{ writingMode: 'vertical-rl' }}
                    >
                      {col.railSummary}
                    </span>
                  )}

                  {/* Bottom expand icon matching screenshot */}
                  <span className="mt-auto pt-2 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    <UnfoldHorizontal className="h-3.5 w-3.5" />
                  </span>
                </button>
              );
            }

            // Expanded Column
            return (
              <div
                key={col.key}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`w-[82vw] max-w-[310px] sm:w-[272px] md:w-auto md:max-w-none md:flex-1 md:min-w-[235px] shrink-0 snap-start rounded-xl border bg-slate-100/75 dark:bg-slate-900/75 flex flex-col overflow-hidden transition-colors ${
                  isDragOver
                    ? 'ring-2 ring-blue-500 border-blue-400 bg-blue-50/40 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Colored Column Header */}
                <div
                  className="px-3 py-2.5 border-b"
                  style={{
                    borderTopWidth: '3px',
                    borderTopColor: color,
                    borderBottomColor: hexToRgba(color, 0.28),
                    backgroundColor: hexToRgba(color, 0.08),
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        title={col.label}
                        className="text-xs font-extrabold text-slate-800 dark:text-white truncate"
                      >
                        {col.label}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px] font-bold text-white shrink-0 tabular-nums leading-none"
                        style={{ backgroundColor: color }}
                      >
                        {items.length}
                      </span>
                      {col.metaText && (
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
                          • {col.metaText}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleColumnCollapse(col.key)}
                      title={`Collapse ${col.label}`}
                      aria-label={`Collapse ${col.label}`}
                      className="p-1 rounded-md text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-white/70 dark:hover:bg-slate-800/80 cursor-pointer shrink-0 transition-colors"
                    >
                      <FoldHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {col.subtitle && (
                    <p className="mt-1 text-[11.5px] font-bold text-slate-800 dark:text-slate-100 tabular-nums truncate">
                      {col.subtitle}
                    </p>
                  )}
                </div>

                {/* Cards Body — Limited to 5 cards; View more turns into scrollable list */}
                <div className="p-2 flex-1 flex flex-col min-h-0">
                  {isLoading ? (
                    <p className="py-10 text-center text-[11px] text-slate-400">Loading...</p>
                  ) : items.length === 0 ? (
                    <div className="py-10 text-center">
                      <p className="text-[11px] font-medium text-slate-400">
                        {col.emptyText || 'No records found.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div
                        className={`space-y-2 ${
                          showAllCards && hasMore
                            ? 'max-h-[540px] sm:max-h-[580px] overflow-y-auto pr-1'
                            : ''
                        }`}
                      >
                        {visibleItems.map((item) => renderCard(item, col))}
                      </div>

                      {hasMore && (
                        <div className="pt-2 mt-auto">
                          {!showAllCards ? (
                            <button
                              type="button"
                              onClick={() => toggleShowAllCards(col.key)}
                              className="w-full py-2 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white/85 dark:bg-slate-900/90 hover:border-blue-400 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 text-[11.5px] font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                            >
                              <ChevronDown className="h-3.5 w-3.5" />
                              <span>View more (+{remainingCount})</span>
                            </button>
                          ) : (
                            <div className="flex items-center justify-between gap-2 px-1 pt-1 border-t border-slate-200/80 dark:border-slate-800">
                              <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                Showing all {items.length} · scroll
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleShowAllCards(col.key)}
                                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <ChevronUp className="h-3 w-3" />
                                <span>Show less</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Optional Column Footer (e.g. Create Deal / Create Task) */}
                {col.footer && col.footer}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
