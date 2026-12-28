import {
  Children,
  Fragment,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

function flattenText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join('');
  if (isValidElement(node)) return flattenText(node.props?.children);
  return '';
}

function extractOptions(children, group = null, groupDisabled = false, out = []) {
  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (Array.isArray(child)) {
      extractOptions(child, group, groupDisabled, out);
      return;
    }
    if (!isValidElement(child)) return;

    if (child.type === Fragment) {
      extractOptions(child.props?.children, group, groupDisabled, out);
      return;
    }

    if (child.type === 'optgroup') {
      extractOptions(child.props?.children, child.props?.label ?? '', groupDisabled || Boolean(child.props?.disabled), out);
      return;
    }

    if (child.type === 'option') {
      const label = flattenText(child.props?.children).replace(/\s+/g, ' ').trim();
      const hasValueProp = Object.prototype.hasOwnProperty.call(child.props || {}, 'value');
      const rawVal = hasValueProp ? child.props.value : label;
      const value = rawVal === null || rawVal === undefined ? '' : String(rawVal);
      if (child.props?.hidden && !label) return;
      out.push({
        value,
        label: label || value,
        group: group || null,
        disabled: groupDisabled || Boolean(child.props?.disabled),
        hidden: Boolean(child.props?.hidden),
      });
    }
  });
  return out;
}

function matchScore(opt, query) {
  const q = query.toLowerCase();
  const label = String(opt.label || '').toLowerCase();
  const val = String(opt.value || '').toLowerCase();
  const grp = String(opt.group || '').toLowerCase();
  if (label === q) return 100;
  if (label.startsWith(q)) return 85;
  if (label.includes(q)) return 65;
  if (grp.includes(q) || val.includes(q)) return 45;
  // Subsequence fuzzy check
  let qi = 0;
  for (let i = 0; i < label.length && qi < q.length; i += 1) {
    if (label[i] === q[qi]) qi += 1;
  }
  return qi === q.length ? 25 : 0;
}

function buildSyntheticEvent(nextVal, name, id) {
  const target = { value: nextVal, name: name || '', id: id || '', type: 'select-one' };
  return {
    target,
    currentTarget: target,
    preventDefault() {},
    stopPropagation() {},
  };
}

function deriveSearchPlaceholder(options, explicit) {
  if (explicit) return explicit;
  const firstEmpty = options.find((o) => o.value === '' && o.label);
  if (firstEmpty) {
    const cleaned = firstEmpty.label
      .replace(/^[-\s]+|[-\s.…]+$/g, '')
      .replace(/^(select|choose|all)\s+/i, '')
      .trim();
    if (cleaned && cleaned.length <= 28) return `Search ${cleaned.toLowerCase()}…`;
  }
  return 'Search options…';
}

/**
 * Reusable drop-in searchable dropdown component for ERP Billing Portal.
 * Replaces native <select> with a blue-ringed search popover, keyboard navigation,
 * fuzzy matching, dark/light theme support, and viewport-safe portal positioning.
 */
export const SearchableSelect = forwardRef(function SearchableSelect(
  {
    children,
    options: explicitOptions,
    value,
    defaultValue = '',
    onChange,
    onBlur,
    onFocus,
    disabled = false,
    required = false,
    name,
    id,
    className = '',
    style,
    title,
    placeholder,
    searchPlaceholder,
    align = 'left',
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    ...rest
  },
  forwardedRef
) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(
    defaultValue === null || defaultValue === undefined ? '' : String(defaultValue)
  );
  const currentValue = isControlled
    ? value === null || value === undefined
      ? ''
      : String(value)
    : internalValue;

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [menuStyle, setMenuStyle] = useState(null);

  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  const setTriggerRef = useCallback(
    (node) => {
      triggerRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef && typeof forwardedRef === 'object') forwardedRef.current = node;
    },
    [forwardedRef]
  );

  const options = useMemo(() => {
    if (Array.isArray(explicitOptions)) {
      return explicitOptions.map((o) => ({
        value: o.value === null || o.value === undefined ? '' : String(o.value),
        label: o.label ?? String(o.value ?? ''),
        group: o.group || null,
        disabled: Boolean(o.disabled),
        hidden: Boolean(o.hidden),
      }));
    }
    return extractOptions(children);
  }, [explicitOptions, children]);

  const visibleOptions = useMemo(
    () => options.filter((o) => !o.hidden || o.value === currentValue),
    [options, currentValue]
  );

  const filtered = useMemo(() => {
    const q = search.trim();
    const list = visibleOptions.filter((o) => !o.hidden);
    if (!q) return list;
    return list
      .map((opt) => ({ opt, score: matchScore(opt, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.opt);
  }, [visibleOptions, search]);

  const selectedOption = useMemo(() => {
    const match = options.find((o) => o.value === currentValue);
    if (match) return match;
    if (currentValue !== '') return { value: currentValue, label: currentValue };
    return options[0] || null;
  }, [options, currentValue]);

  const effectiveSearchPlaceholder = useMemo(
    () => deriveSearchPlaceholder(options, searchPlaceholder),
    [options, searchPlaceholder]
  );

  const updateMenuPosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 224), Math.max(200, vw - 16));
    let left = align === 'right' ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, vw - width - 8));

    const spaceBelow = vh - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const preferTop = spaceBelow < 220 && spaceAbove > spaceBelow;
    const avail = preferTop ? spaceAbove : spaceBelow;
    const listMaxHeight = Math.max(120, Math.min(272, avail - 62));

    setMenuStyle(
      preferTop
        ? { top: undefined, bottom: vh - rect.top + 5, left, width, placement: 'top', listMaxHeight }
        : { top: rect.bottom + 5, bottom: undefined, left, width, placement: 'bottom', listMaxHeight }
    );
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updateMenuPosition();
    const handleScroll = (e) => {
      if (menuRef.current && menuRef.current.contains(e.target)) return;
      updateMenuPosition();
    };
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (
        (!triggerRef.current || !triggerRef.current.contains(e.target)) &&
        (!menuRef.current || !menuRef.current.contains(e.target))
      ) {
        setOpen(false);
        setMenuStyle(null);
        setSearch('');
        setFocusedIndex(-1);
        onBlur?.(buildSyntheticEvent(currentValue, name, id));
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, currentValue, name, id, onBlur]);

  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => searchInputRef.current?.focus({ preventScroll: true }), 16);
    return () => clearTimeout(t);
  }, [open]);

  const activeIndex = useMemo(() => {
    if (filtered.length === 0) return -1;
    if (focusedIndex >= 0 && focusedIndex < filtered.length) return focusedIndex;
    const idx = filtered.findIndex((o) => o.value === currentValue);
    return idx >= 0 ? idx : 0;
  }, [filtered, focusedIndex, currentValue]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    listRef.current.querySelector(`[data-option-idx="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const commitValue = useCallback(
    (opt) => {
      if (disabled || !opt || opt.disabled) return;
      if (!isControlled) setInternalValue(opt.value);
      onChange?.(buildSyntheticEvent(opt.value, name, id));
      setOpen(false);
      setMenuStyle(null);
      setSearch('');
      setFocusedIndex(-1);
      triggerRef.current?.focus({ preventScroll: true });
    },
    [disabled, isControlled, onChange, name, id]
  );

  const moveFocus = (delta) => {
    if (filtered.length === 0) return;
    let next = activeIndex;
    for (let step = 0; step < filtered.length; step += 1) {
      next = (next + delta + filtered.length) % filtered.length;
      if (!filtered[next].disabled) {
        setFocusedIndex(next);
        return;
      }
    }
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        setFocusedIndex(-1);
        updateMenuPosition();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && filtered[activeIndex] && !filtered[activeIndex].disabled) {
        commitValue(filtered[activeIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setMenuStyle(null);
      setSearch('');
      setFocusedIndex(-1);
      triggerRef.current?.focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      setOpen(false);
      setMenuStyle(null);
      setSearch('');
      setFocusedIndex(-1);
    }
  };

  const displayLabel = selectedOption?.label || placeholder || 'Select…';
  const muted =
    selectedOption?.value === '' &&
    /^(select|choose|--|-none-|none\b)/i.test(String(selectedOption?.label || '').trim());

  const renderedRows = [];
  let lastGroup = null;
  filtered.forEach((opt, idx) => {
    if (opt.group && opt.group !== lastGroup) {
      lastGroup = opt.group;
      renderedRows.push(
        <div
          key={`grp-${opt.group}-${idx}`}
          className="select-none px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500"
        >
          {opt.group}
        </div>
      );
    }
    const isSelected = opt.value === currentValue;
    const isActive = idx === activeIndex;
    renderedRows.push(
      <button
        key={`${opt.group || ''}-${opt.value}-${idx}`}
        type="button"
        role="option"
        aria-selected={isSelected}
        data-option-idx={idx}
        disabled={opt.disabled}
        onMouseEnter={() => !opt.disabled && setFocusedIndex(idx)}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          commitValue(opt);
        }}
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition sm:text-[13px] ${
          isSelected
            ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
            : isActive
            ? 'bg-slate-100 font-medium text-slate-900 dark:bg-slate-800 dark:text-white'
            : 'font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
        } disabled:cursor-not-allowed disabled:opacity-45`}
      >
        <span className="flex-1 truncate">{opt.label}</span>
        {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />}
      </button>
    );
  });

  const cleanClass = String(className || '')
    .replace(/\b(block|inline-block|inline)\b/g, '')
    .replace(/\bpr-\d+\b/g, '')
    .trim();

  const portalMenu = open && menuStyle && (
    <div
      ref={menuRef}
      role="listbox"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: `${menuStyle.left}px`,
        width: `${menuStyle.width}px`,
        zIndex: 99999,
        ...(menuStyle.placement === 'top' ? { bottom: `${menuStyle.bottom}px` } : { top: `${menuStyle.top}px` }),
      }}
      className="overflow-hidden rounded-xl border border-blue-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="border-b border-slate-100 bg-slate-50/90 p-2 dark:border-slate-800 dark:bg-slate-950/70">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setFocusedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={effectiveSearchPlaceholder}
            autoComplete="off"
            className="h-9 w-full rounded-lg border-2 border-blue-500/80 bg-white pl-9 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-blue-500 dark:bg-slate-900 dark:text-slate-100 sm:text-[13px]"
          />
          {search && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setSearch('');
                setFocusedIndex(0);
                searchInputRef.current?.focus();
              }}
              className="absolute right-2 rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        style={{ maxHeight: `${menuStyle.listMaxHeight}px` }}
        className="space-y-0.5 overflow-y-auto p-1.5"
      >
        {renderedRows.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-3 py-6 text-center text-xs text-slate-400">
            <Search className="h-4 w-4 text-slate-300 dark:text-slate-600" />
            <span>No matching options</span>
          </div>
        ) : (
          renderedRows
        )}
      </div>

      {visibleOptions.length > 8 && search.trim() && (
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[10.5px] font-medium text-slate-400 dark:border-slate-800 dark:bg-slate-950/60">
          <span>
            Showing {filtered.length} of {visibleOptions.filter((o) => !o.hidden).length}
          </span>
          <span className="font-mono text-[10px]">Esc</span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        disabled={disabled}
        title={title || displayLabel}
        style={style}
        onClick={() => {
          if (disabled) return;
          if (open) {
            setOpen(false);
            setMenuStyle(null);
            setSearch('');
            setFocusedIndex(-1);
          } else {
            updateMenuPosition();
            setOpen(true);
          }
        }}
        onFocus={onFocus}
        onKeyDown={handleKeyDown}
        className={`inline-flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-900 shadow-sm transition hover:border-blue-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-blue-500 ${
          open ? 'border-blue-500 ring-2 ring-blue-500/20' : ''
        } ${cleanClass}`}
        {...rest}
      >
        <span className={`min-w-0 flex-1 truncate ${muted ? 'font-normal text-slate-400 dark:text-slate-500' : ''}`}>
          {displayLabel}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-blue-600 dark:text-blue-400' : ''
          }`}
        />
      </button>

      {(required || name) && (
        <input
          type="text"
          name={name}
          required={required}
          value={currentValue}
          onChange={() => {}}
          tabIndex={-1}
          aria-hidden="true"
          className="pointer-events-none sr-only"
        />
      )}

      {open && menuStyle && (typeof document !== 'undefined' ? createPortal(portalMenu, document.body) : portalMenu)}
    </>
  );
});

export default SearchableSelect;
