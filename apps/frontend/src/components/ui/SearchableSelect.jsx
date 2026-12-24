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
import { twMerge } from 'tailwind-merge';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';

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
      const nextGroup = child.props?.label ?? '';
      const nextDisabled = groupDisabled || Boolean(child.props?.disabled);
      extractOptions(child.props?.children, nextGroup, nextDisabled, out);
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

function isPlaceholderOption(opt) {
  if (!opt) return true;
  if (opt.value !== '') return false;
  return /^(select|choose|--|-none-|none\b)/i.test(String(opt.label || '').trim());
}

function deriveSearchPlaceholder(options, explicit) {
  if (explicit) return explicit;
  const firstEmpty = options.find((o) => o.value === '' && o.label);
  if (firstEmpty) {
    const cleaned = firstEmpty.label
      .replace(/^[-\s]+|[-\s.…]+$/g, '')
      .replace(/^(select|choose|all)\s+/i, '')
      .trim();
    if (cleaned && cleaned.length <= 28) {
      return `Search ${cleaned.toLowerCase()}...`;
    }
  }
  return 'Search options...';
}

function cleanTriggerClasses(rawClass = '') {
  if (!rawClass) return '';
  return rawClass
    .replace(/\bappearance-none\b/g, '')
    .replace(/\b(block|inline-block|inline)\b/g, '')
    .replace(/\b(sm:|md:|lg:|xl:)?pr-(6|7|8|9|10|11|12)\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildSyntheticEvent(nextVal, name, id) {
  const target = {
    value: nextVal,
    name: name || '',
    id: id || '',
    type: 'select-one',
  };
  return {
    target,
    currentTarget: target,
    preventDefault() {},
    stopPropagation() {},
  };
}

/**
 * Drop-in searchable replacement for native <select> elements.
 * Supports <option>, <optgroup>, fragments, controlled/uncontrolled values,
 * fuzzy search, keyboard navigation, dark/light themes, and viewport portals.
 */
export const SearchableSelect = forwardRef(function SearchableSelect(
  {
    children,
    value,
    defaultValue = '',
    onChange,
    onBlur,
    onFocus,
    disabled = false,
    required = false,
    multiple = false,
    size,
    name,
    id,
    className = '',
    style,
    title,
    placeholder,
    searchPlaceholder,
    menuClassName = '',
    chevronClassName = '',
    align = 'left',
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    ...rest
  },
  forwardedRef
) {
  // Always keep multi-select / listbox elements native
  const useNativeFallback = multiple || (size && Number(size) > 1);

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

  // Merge internal triggerRef with any forwarded ref (e.g. React Hook Form register())
  // so an external ref can never overwrite triggerRef.current and hide the dropdown menu.
  const setTriggerRef = useCallback(
    (node) => {
      triggerRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef && typeof forwardedRef === 'object') {
        forwardedRef.current = node;
      }
    },
    [forwardedRef]
  );

  const options = useMemo(() => extractOptions(children), [children]);
  const visibleOptions = useMemo(
    () => options.filter((o) => !o.hidden || o.value === currentValue),
    [options, currentValue]
  );

  const filtered = useMemo(() => {
    const q = search.trim();
    if (!q) return visibleOptions.filter((o) => !o.hidden);
    return fuzzyFilterAndSort(
      visibleOptions.filter((o) => !o.hidden),
      q,
      (opt) => [opt.label, opt.group, opt.value]
    );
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
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 224), Math.max(200, viewportW - 16));

    let left = align === 'right' ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, viewportW - width - 8));

    const spaceBelow = viewportH - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const preferTop = spaceBelow < 220 && spaceAbove > spaceBelow;
    const headerOffset = 58;
    const footerOffset = visibleOptions.length > 8 && search.trim() ? 28 : 0;
    const availableSpace = preferTop ? spaceAbove : spaceBelow;
    const listMaxHeight = Math.max(120, Math.min(272, availableSpace - headerOffset - footerOffset));

    if (preferTop) {
      setMenuStyle({
        top: undefined,
        bottom: viewportH - rect.top + 5,
        left,
        width,
        placement: 'top',
        listMaxHeight,
      });
    } else {
      setMenuStyle({
        top: rect.bottom + 5,
        bottom: undefined,
        left,
        width,
        placement: 'bottom',
        listMaxHeight,
      });
    }
  }, [align, search, visibleOptions.length]);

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
      const inTrigger = triggerRef.current && triggerRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inTrigger && !inMenu) {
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
    const timer = setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 20);
    return () => clearTimeout(timer);
  }, [open]);

  const activeIndex = useMemo(() => {
    if (filtered.length === 0) return -1;
    if (focusedIndex >= 0 && focusedIndex < filtered.length) return focusedIndex;
    const selIdx = filtered.findIndex((o) => o.value === currentValue);
    return selIdx >= 0 ? selIdx : 0;
  }, [filtered, focusedIndex, currentValue]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const targetEl = listRef.current.querySelector(`[data-option-idx="${activeIndex}"]`);
    targetEl?.scrollIntoView({ block: 'nearest' });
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
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setFocusedIndex(-1);
        updateMenuPosition();
        setOpen(true);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveFocus(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveFocus(-1);
        break;
      case 'Home':
        e.preventDefault();
        setFocusedIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setFocusedIndex(Math.max(0, filtered.length - 1));
        break;
      case 'Enter':
        e.preventDefault();
        if (activeIndex >= 0 && filtered[activeIndex] && !filtered[activeIndex].disabled) {
          commitValue(filtered[activeIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setMenuStyle(null);
        setSearch('');
        setFocusedIndex(-1);
        triggerRef.current?.focus({ preventScroll: true });
        break;
      case 'Tab':
        setOpen(false);
        setMenuStyle(null);
        setSearch('');
        setFocusedIndex(-1);
        break;
      default:
        break;
    }
  };

  if (useNativeFallback) {
    return (
      <select
        ref={forwardedRef}
        value={value}
        defaultValue={isControlled ? undefined : defaultValue}
        onChange={onChange}
        onBlur={onBlur}
        onFocus={onFocus}
        disabled={disabled}
        required={required}
        multiple={multiple}
        size={size}
        name={name}
        id={id}
        className={className}
        style={style}
        title={title}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        {...rest}
      >
        {children}
      </select>
    );
  }

  const displayLabel = selectedOption?.label || placeholder || 'Select...';
  const muted = isPlaceholderOption(selectedOption) && (!selectedOption || selectedOption.value === '');

  // Pre-compute group headers in current render order
  const renderedRows = [];
  let lastGroup = null;
  filtered.forEach((opt, idx) => {
    if (opt.group && opt.group !== lastGroup) {
      lastGroup = opt.group;
      renderedRows.push(
        <div
          key={`grp-${opt.group}-${idx}`}
          className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none"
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
        className={twMerge(
          'w-full text-left px-3 py-2 rounded-lg text-xs sm:text-[13px] flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
          isSelected
            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold'
            : isActive
              ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-medium'
              : 'text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-100 dark:hover:bg-slate-800'
        )}
      >
        <span className="truncate flex-1">{opt.label}</span>
        {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />}
      </button>
    );
  });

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
        ...(menuStyle.placement === 'top'
          ? { bottom: `${menuStyle.bottom}px` }
          : { top: `${menuStyle.top}px` }),
      }}
      className={twMerge(
        'bg-white dark:bg-slate-900 border border-blue-200 dark:border-slate-700 rounded-xl shadow-[0_14px_38px_-10px_rgba(30,64,175,0.28)] dark:shadow-[0_14px_38px_-10px_rgba(0,0,0,0.65)] overflow-hidden',
        menuClassName
      )}
    >
      {/* Search Bar Header (matches reference blue-ringed search design) */}
      <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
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
            className="w-full h-9 pl-9 pr-8 text-xs sm:text-[13px] font-medium rounded-lg border-2 border-blue-500/80 dark:border-blue-500 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 transition-all"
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
              className="absolute right-2.5 p-0.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Option List */}
      <div
        ref={listRef}
        style={{ maxHeight: `${menuStyle?.listMaxHeight ?? 240}px` }}
        className="overflow-y-auto p-1.5 space-y-0.5 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-slate-700"
      >
        {renderedRows.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-slate-400 flex flex-col items-center gap-1.5">
            <Search className="w-4 h-4 text-slate-300 dark:text-slate-600" />
            <span>No matching options found</span>
          </div>
        ) : (
          renderedRows
        )}
      </div>

      {/* Match count footer when filtering longer lists */}
      {visibleOptions.length > 8 && search.trim() && (
        <div className="px-3 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[10.5px] font-medium text-slate-400 flex items-center justify-between">
          <span>
            Showing {filtered.length} of {visibleOptions.filter((o) => !o.hidden).length}
          </span>
          <span className="font-mono text-[10px]">Esc to close</span>
        </div>
      )}
    </div>
  );

  const { ref: _unusedRef, ...safeRest } = rest;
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
        className={twMerge(
          'inline-flex items-center justify-between gap-1.5 px-2.5 text-left rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 transition-all duration-150 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 hover:border-blue-400 dark:hover:border-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-w-0',
          cleanTriggerClasses(className),
          open ? 'border-blue-500 ring-2 ring-blue-500/20' : ''
        )}
        {...safeRest}
      >
        <span
          className={twMerge(
            'truncate flex-1 min-w-0',
            muted ? 'text-slate-400 dark:text-slate-500 font-normal' : ''
          )}
        >
          {displayLabel}
        </span>
        <ChevronDown
          className={twMerge(
            'w-3.5 h-3.5 shrink-0 transition-transform duration-200',
            open ? 'rotate-180 text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500',
            chevronClassName
          )}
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
          className="sr-only pointer-events-none"
        />
      )}

      {open && menuStyle && (typeof document !== 'undefined' ? createPortal(portalMenu, document.body) : portalMenu)}
    </>
  );
});

export default SearchableSelect;
