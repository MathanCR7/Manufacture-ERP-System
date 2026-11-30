import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, Sparkles, X } from 'lucide-react';
import { filterAndRankFuzzy } from '@/utils/smartFuzzyMatch';

const TONE_STYLES = {
  indigo: {
    dot: 'bg-[#3646C9] dark:bg-indigo-400',
    badge: 'bg-indigo-50 dark:bg-indigo-950/70 text-[#3646C9] dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-700/60',
    activeRow: 'bg-indigo-50/90 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-700/70'
  },
  emerald: {
    dot: 'bg-[#087A55] dark:bg-emerald-400',
    badge: 'bg-[#E6F5EF] dark:bg-emerald-500/15 text-[#087A55] dark:text-emerald-300 border-[#087A55]/25 dark:border-emerald-500/30',
    activeRow: 'bg-[#E6F5EF]/80 dark:bg-emerald-950/50 border-[#087A55]/30 dark:border-emerald-700/60'
  },
  amber: {
    dot: 'bg-[#D97706] dark:bg-amber-400',
    badge: 'bg-[#FEF4E6] dark:bg-amber-500/15 text-[#8A5300] dark:text-amber-300 border-[#8A5300]/25 dark:border-amber-500/30',
    activeRow: 'bg-[#FEF4E6]/80 dark:bg-amber-950/40 border-[#8A5300]/25 dark:border-amber-700/60'
  },
  rose: {
    dot: 'bg-[#B4232F] dark:bg-rose-400',
    badge: 'bg-[#FDECEC] dark:bg-rose-500/15 text-[#B4232F] dark:text-rose-300 border-[#B4232F]/25 dark:border-rose-500/30',
    activeRow: 'bg-[#FDECEC]/80 dark:bg-rose-950/40 border-[#B4232F]/25 dark:border-rose-700/60'
  },
  violet: {
    dot: 'bg-violet-600 dark:bg-violet-400',
    badge: 'bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-500/30',
    activeRow: 'bg-violet-50/80 dark:bg-violet-950/40 border-violet-200 dark:border-violet-700/60'
  },
  teal: {
    dot: 'bg-teal-600 dark:bg-teal-400',
    badge: 'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30',
    activeRow: 'bg-teal-50/80 dark:bg-teal-950/40 border-teal-200 dark:border-teal-700/60'
  },
  slate: {
    dot: 'bg-slate-400 dark:bg-slate-500',
    badge: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    activeRow: 'bg-slate-100/90 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700'
  }
};

function normalizeOption(opt) {
  if (opt && typeof opt === 'object') {
    const val = opt.value !== undefined ? opt.value : opt.id;
    return {
      value: String(val ?? ''),
      label: String(opt.label ?? opt.name ?? opt.title ?? val ?? ''),
      subLabel: opt.subLabel ? String(opt.subLabel) : '',
      badge: opt.badge ? String(opt.badge) : '',
      category: opt.category ? String(opt.category) : '',
      tone: opt.tone && TONE_STYLES[opt.tone] ? opt.tone : 'slate',
      keywords: opt.keywords ? String(opt.keywords) : '',
      hasDot: Boolean(opt.hasDot)
    };
  }
  const str = String(opt ?? '');
  return {
    value: str,
    label: str,
    subLabel: '',
    badge: '',
    category: '',
    tone: 'slate',
    keywords: '',
    hasDot: false
  };
}

/**
 * Responsive, portal-mounted searchable dropdown.
 * - Uses typo-tolerant fuzzy search across labels, descriptions, badges, categories & keywords.
 * - Renders as a slide-up mobile sheet (< 640px) and an edge/flip-aware floating popover (>= 640px).
 */
export default function ResponsiveSearchDropdown({
  options = [],
  value = '',
  onChange,
  placeholder = 'Select option...',
  searchPlaceholder = 'Type to search...',
  title = 'Select Option',
  ariaLabel,
  disabled = false,
  clearable = false,
  clearValue = '',
  size = 'md', // 'sm' | 'md'
  showSearch = true,
  groupByCategory = false,
  minMenuWidth = 280,
  className = '',
  triggerClassName = ''
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [isMobile, setIsMobile] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth < 640 : false)
  );
  const [popoverCoords, setPopoverCoords] = useState({
    top: 0,
    left: 0,
    width: minMenuWidth,
    maxHeight: 320,
    openUpward: false
  });

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  const normalized = useMemo(() => options.map(normalizeOption), [options]);

  const selectedOption = useMemo(
    () => normalized.find((opt) => opt.value === String(value ?? '')) || null,
    [normalized, value]
  );

  const filtered = useMemo(() => {
    if (!search.trim()) return normalized;
    return filterAndRankFuzzy(normalized, search, (opt) => [
      opt.label,
      opt.subLabel,
      opt.badge,
      opt.category,
      opt.keywords,
      opt.value
    ]);
  }, [normalized, search]);

  const activeIndex = filtered.length === 0
    ? -1
    : Math.min(Math.max(0, focusedIndex), filtered.length - 1);

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile || !triggerRef.current) return;

    const rect = triggerRef.current.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const gap = 6;
    const desiredWidth = Math.min(
      Math.max(rect.width, minMenuWidth),
      viewportW - 16
    );
    const clampedLeft = Math.max(
      8,
      Math.min(rect.left, viewportW - desiredWidth - 8)
    );

    const spaceBelow = viewportH - rect.bottom - gap - 10;
    const spaceAbove = rect.top - gap - 10;
    const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(180, Math.min(360, openUpward ? spaceAbove : spaceBelow));

    setPopoverCoords({
      top: openUpward ? Math.max(8, rect.top - gap - maxHeight) : rect.bottom + gap,
      left: clampedLeft,
      width: desiredWidth,
      maxHeight,
      openUpward
    });
  }, [minMenuWidth]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setSearch('');
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    updatePosition();
    const currentIdx = normalized.findIndex((opt) => opt.value === String(value ?? ''));
    setFocusedIndex(currentIdx >= 0 ? currentIdx : 0);
    setSearch('');
    setOpen(true);
  }, [disabled, normalized, updatePosition, value]);

  // Reposition on resize/scroll while open
  useEffect(() => {
    if (!open) return undefined;
    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePosition]);

  // Focus search bar slightly after opening so portal & layout settle
  useEffect(() => {
    if (!open || !showSearch) return undefined;
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    return () => clearTimeout(timer);
  }, [open, showSearch]);

  // Close when clicking/tapping outside both trigger and portaled menu
  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      closeMenu();
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeMenu();
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open, closeMenu]);

  // Lock background body scroll cleanly when mobile bottom sheet is open
  useEffect(() => {
    if (!open || !isMobile || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isMobile]);

  const handleSelect = (opt) => {
    if (disabled) return;
    onChange?.(opt.value);
    closeMenu();
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        const next = activeIndex < filtered.length - 1 ? activeIndex + 1 : 0;
        setFocusedIndex(next);
        listRef.current?.querySelector(`[data-option-idx="${next}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        const prev = activeIndex > 0 ? activeIndex - 1 : filtered.length - 1;
        setFocusedIndex(prev);
        listRef.current?.querySelector(`[data-option-idx="${prev}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && filtered[activeIndex]) {
        handleSelect(filtered[activeIndex]);
      }
    } else if (e.key === 'Tab') {
      closeMenu();
    }
  };

  const isSmall = size === 'sm';
  const selectedTone = TONE_STYLES[selectedOption?.tone || 'slate'] || TONE_STYLES.slate;

  // Group filtered rows by category only when browsing (empty search query) and grouping requested
  const showGroups = groupByCategory && !search.trim();

  const renderOptionsList = () => {
    if (filtered.length === 0) {
      return (
        <div className="px-4 py-8 text-center">
          <Search className="w-5 h-5 mx-auto text-slate-300 dark:text-slate-600 mb-1.5" />
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300">No matching option</div>
          <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
            Try another keyword, GST term, or clear your search
          </div>
        </div>
      );
    }

    let lastCategory = '';
    return filtered.map((opt, idx) => {
      const isSelected = opt.value === String(value ?? '');
      const isFocused = idx === activeIndex;
      const tone = TONE_STYLES[opt.tone] || TONE_STYLES.slate;
      const showHeader = showGroups && opt.category && opt.category !== lastCategory;
      if (showHeader) lastCategory = opt.category;

      return (
        <div key={`${opt.value}-${idx}`}>
          {showHeader && (
            <div className="px-2.5 pt-2 pb-1 text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
              <span>{opt.category}</span>
              <span className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
          )}
          <button
            type="button"
            role="option"
            aria-selected={isSelected}
            data-option-idx={idx}
            onMouseEnter={() => setFocusedIndex(idx)}
            onClick={() => handleSelect(opt)}
            className={`w-full text-left px-2.5 py-2 sm:py-1.5 rounded-xl border transition-all flex items-start justify-between gap-2 cursor-pointer ${
              isSelected
                ? `${tone.activeRow} shadow-2xs`
                : isFocused
                  ? 'bg-[#F3F6FB] dark:bg-slate-800/90 border-transparent'
                  : 'border-transparent hover:bg-[#F4F6FA] dark:hover:bg-slate-800/60'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${tone.dot}`} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`text-xs leading-snug break-words ${
                    isSelected
                      ? 'font-black text-[#14213D] dark:text-white'
                      : 'font-bold text-[#14213D] dark:text-slate-100'
                  }`}>
                    {opt.label}
                  </span>
                  {opt.badge && (
                    <span className={`inline-flex items-center px-1.5 py-0.2 rounded-md text-[9.5px] font-extrabold border shrink-0 ${tone.badge}`}>
                      {opt.badge}
                    </span>
                  )}
                  {!showGroups && opt.category && (
                    <span className="text-[9.5px] font-semibold text-slate-400 dark:text-slate-500">
                      • {opt.category}
                    </span>
                  )}
                </div>
                {opt.subLabel && (
                  <div className="text-[10.5px] leading-snug text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                    {opt.subLabel}
                  </div>
                )}
              </div>
            </div>
            {isSelected && (
              <span className="w-5 h-5 rounded-full bg-[#3646C9] dark:bg-indigo-500 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
            )}
          </button>
        </div>
      );
    });
  };

  const menuContent = open && typeof document !== 'undefined'
    ? createPortal(
        isMobile ? (
          <div className="fixed inset-0 z-[9999] flex flex-col justify-end bg-slate-900/55 backdrop-blur-2xs animate-in fade-in duration-150">
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel || title}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-h-[82dvh] bg-white dark:bg-slate-900 rounded-t-2xl border-t border-[#E3E8F0] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="flex justify-center pt-2 pb-1">
                <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
              </div>
              <div className="px-4 py-2 border-b border-[#E3E8F0] dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400 shrink-0" />
                  <span className="text-xs font-black text-[#14213D] dark:text-slate-100 truncate">{title}</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-[#EEF2F8] dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                    {filtered.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closeMenu}
                  className="p-1.5 rounded-lg bg-[#F4F6FA] dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 cursor-pointer"
                  aria-label="Close dropdown"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {showSearch && (
                <div className="p-3 border-b border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setFocusedIndex(0);
                      }}
                      onKeyDown={handleKeyDown}
                      placeholder={searchPlaceholder}
                      className="w-full h-10 pl-9 pr-9 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-[#14213D] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3646C9]/30 focus:border-[#3646C9]"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setFocusedIndex(0);
                          searchInputRef.current?.focus();
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div ref={listRef} className="flex-1 overflow-y-auto p-2.5 space-y-1">
                {renderOptionsList()}
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel || title}
            style={{
              position: 'fixed',
              top: `${popoverCoords.top}px`,
              left: `${popoverCoords.left}px`,
              width: `${popoverCoords.width}px`,
              zIndex: 9999
            }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-2xl shadow-[0_18px_48px_-12px_rgba(15,23,42,0.28)] overflow-hidden flex flex-col"
          >
            {showSearch && (
              <div className="p-2 border-b border-[#E3E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#3646C9] dark:text-indigo-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setFocusedIndex(0);
                    }}
                    onKeyDown={handleKeyDown}
                    placeholder={searchPlaceholder}
                    className="w-full h-8 pl-8 pr-14 rounded-xl border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#14213D] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3646C9]/30 focus:border-[#3646C9]"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    {search && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setFocusedIndex(0);
                          searchInputRef.current?.focus();
                        }}
                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label="Clear search"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                    <span className="px-1.5 py-0.2 rounded-full bg-[#EEF2F8] dark:bg-slate-800 text-[9.5px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {filtered.length}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div
              ref={listRef}
              style={{ maxHeight: `${Math.max(160, popoverCoords.maxHeight - (showSearch ? 52 : 0))}px` }}
              className="overflow-y-auto p-1.5 space-y-0.5"
            >
              {renderOptionsList()}
            </div>
          </div>
        ),
        document.body
      )
    : null;

  return (
    <div className={`relative w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || title}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        className={`w-full text-left flex items-center justify-between gap-1.5 border bg-white dark:bg-slate-950 transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
          isSmall
            ? 'h-8 px-2.5 rounded-lg text-xs font-bold'
            : 'min-h-[38px] h-9 px-2.5 rounded-xl text-xs font-bold shadow-2xs'
        } ${
          open
            ? 'border-[#3646C9] dark:border-indigo-400 ring-2 ring-[#3646C9]/20 dark:ring-indigo-500/25'
            : 'border-[#E3E8F0] dark:border-slate-700 hover:border-[#3646C9]/60 dark:hover:border-indigo-500/60'
        } ${triggerClassName}`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
          {selectedOption ? (
            <>
              <span className={`w-2 h-2 rounded-full shrink-0 ${selectedTone.dot}`} />
              <span className="truncate text-[#14213D] dark:text-slate-100">
                {selectedOption.label}
              </span>
              {selectedOption.badge && !isSmall && (
                <span className={`hidden sm:inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-extrabold border shrink-0 ml-auto ${selectedTone.badge}`}>
                  {selectedOption.badge}
                </span>
              )}
            </>
          ) : (
            <span className="truncate font-medium text-slate-400 dark:text-slate-500">
              {placeholder}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {clearable && !disabled && selectedOption && selectedOption.value !== clearValue && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChange?.(clearValue);
              }}
              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              title="Reset filter"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
              open ? 'rotate-180 text-[#3646C9] dark:text-indigo-400' : ''
            }`}
          />
        </div>
      </button>

      {menuContent}
    </div>
  );
}
