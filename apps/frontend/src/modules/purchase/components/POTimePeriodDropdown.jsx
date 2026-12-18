import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  ChevronDown,
  X,
  Loader2,
  Filter
} from 'lucide-react';
import { Button } from '@/components/ui/button';

const DEFAULT_BASIS_OPTIONS = [
  {
    key: 'invoice_date',
    label: 'Invoice Date',
    shortLabel: 'Inv',
    calcLabel: 'Supplier Invoice Date',
    title: 'Filter POs by Supplier Invoice Date',
  },
  {
    key: 'po_date',
    label: 'PO Date',
    shortLabel: 'PO',
    calcLabel: 'PO Order Date',
    title: 'Filter POs by PO Creation / Order Date',
  },
];

export default function POTimePeriodDropdown({
  period = 'all',
  setPeriod,
  customStartDate = '',
  setCustomStartDate,
  customEndDate = '',
  setCustomEndDate,
  appliedCustomStart = '',
  appliedCustomEnd = '',
  handleApplyCustomRange,
  handleClearCustomRange,
  dateBasis = 'invoice_date',
  setDateBasis,
  basisOptions = DEFAULT_BASIS_OPTIONS,
  countLabel = 'POs',
  periodDisplayText,
  matchCount,
  isFetching = false,
  className = '',
  triggerHeightClass = 'h-8 rounded-lg',
  triggerClassName = ''
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth < 640 : false)
  );
  const [popoverCoords, setPopoverCoords] = useState({ top: 0, left: 0, width: 320 });
  const dropdownRef = useRef(null);
  const menuRef = useRef(null);

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const mobile = window.innerWidth < 640;
    setIsMobile(mobile);
    if (mobile || !dropdownRef.current) return;

    const rect = dropdownRef.current.getBoundingClientRect();
    const width = Math.min(340, Math.max(rect.width, 320));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const estHeight = period === 'custom' ? 360 : 280;
    const openUp = spaceBelow < estHeight && rect.top > spaceBelow;
    const top = openUp ? Math.max(8, rect.top - estHeight - 6) : rect.bottom + 6;
    setPopoverCoords({ top, left, width });
  }, [period]);

  useEffect(() => {
    if (!isOpen) return undefined;
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  // Close when clicking outside both trigger and portaled menu
  useEffect(() => {
    if (!isOpen) return undefined;
    function handleClickOutside(event) {
      if (dropdownRef.current?.contains(event.target)) return;
      if (menuRef.current?.contains(event.target)) return;
      setIsOpen(false);
    }
    function handleEscape(event) {
      if (event.key === 'Escape') setIsOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const periodOptions = [
    { id: 'all', label: 'All Time' },
    { id: 'today', label: 'Today' },
    { id: 'this_year', label: 'This Year' },
    { id: 'this_week', label: 'This Week' },
    { id: 'last_week', label: 'Last Week' },
    { id: 'this_month', label: 'This Month' },
    { id: 'last_month', label: 'Last Month' },
    { id: 'custom', label: 'Custom Date Range' }
  ];

  const activeOption = periodOptions.find(p => p.id === period) || periodOptions[0];

  const activeBasisOption = useMemo(
    () => (Array.isArray(basisOptions) && basisOptions.find((b) => b.key === dateBasis)) || basisOptions[0] || DEFAULT_BASIS_OPTIONS[0],
    [basisOptions, dateBasis]
  );

  const triggerLabel = useMemo(() => {
    const basisPrefix = activeBasisOption?.shortLabel || (dateBasis === 'invoice_date' ? 'Inv' : 'PO');
    if (period === 'custom' && (appliedCustomStart || appliedCustomEnd)) {
      return `${basisPrefix}: ${appliedCustomStart || '...'} → ${appliedCustomEnd || '...'}`;
    }
    if (period === 'all') {
      return 'All Time';
    }
    return `${basisPrefix}: ${activeOption.label}`;
  }, [period, activeOption, activeBasisOption, dateBasis, appliedCustomStart, appliedCustomEnd]);

  const isFiltered = period !== 'all';

  const popoverContent = (
    <div
      ref={menuRef}
      style={
        isMobile
          ? undefined
          : {
              position: 'fixed',
              top: `${popoverCoords.top}px`,
              left: `${popoverCoords.left}px`,
              width: `${popoverCoords.width}px`,
              zIndex: 9999
            }
      }
      className={`${
        isMobile
          ? 'w-full max-h-[85dvh] rounded-t-2xl border-t p-3.5 overflow-y-auto'
          : 'rounded-xl border p-2.5 shadow-2xl max-h-[85vh] overflow-y-auto'
      } border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 animate-in fade-in zoom-in-95 duration-100`}
    >
      {/* Header */}
      <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-1.5">
        <span className="flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Select Time Period:</span>
        </span>
        <div className="flex items-center gap-2">
          {isFetching ? (
            <span className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Syncing...</span>
            </span>
          ) : matchCount !== undefined ? (
            <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
              {matchCount} {countLabel}
            </span>
          ) : null}
          {isMobile && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 cursor-pointer"
              aria-label="Close time period filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Date Basis Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 p-1.5 bg-slate-50 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider pl-1 flex items-center gap-1">
          <Filter className="w-2.5 h-2.5 text-slate-400" />
          <span>Date Filter:</span>
        </span>
        <div className="flex items-center gap-1">
          {(basisOptions || DEFAULT_BASIS_OPTIONS).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setDateBasis?.(opt.key)}
              className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                dateBasis === opt.key
                  ? 'bg-emerald-600 text-white shadow-3xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              title={opt.title || opt.label}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Preset Buttons (2 Columns Matching Original Design) */}
      <div className="grid grid-cols-2 gap-1">
        {periodOptions.map(p => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              setPeriod(p.id);
              if (p.id !== 'custom') {
                handleClearCustomRange?.();
                setIsOpen(false);
              }
            }}
            className={`text-xs px-2.5 py-1.5 rounded-lg text-left font-medium transition-all cursor-pointer flex items-center justify-between ${
              period === p.id
                ? 'bg-emerald-600 text-white font-semibold shadow-xs'
                : 'bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <span className="truncate">{p.label}</span>
            {period === p.id && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />}
          </button>
        ))}
      </div>

      {/* Custom Date Form (Shown when custom is selected) */}
      {period === 'custom' && (
        <form
          onSubmit={(e) => {
            handleApplyCustomRange?.(e);
            setIsOpen(false);
          }}
          className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-0.5">From Date:</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate?.(e.target.value)}
                className="w-full text-xs px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-hidden focus:ring-1 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-0.5">To Date:</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate?.(e.target.value)}
                className="w-full text-xs px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white outline-hidden focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            {(appliedCustomStart || appliedCustomEnd) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  handleClearCustomRange?.();
                  setPeriod('all');
                  setIsOpen(false);
                }}
                className="text-xs h-7 px-2"
              >
                Clear
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-7 px-3"
            >
              Apply Range
            </Button>
          </div>
        </form>
      )}

      {/* Timeframe & Calculation Indicator Info Footer */}
      <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] space-y-1 text-slate-500 dark:text-slate-400">
        <div className="flex items-center justify-between gap-2">
          <span>Timeframe:</span>
          <span className="font-semibold text-slate-700 dark:text-slate-300 truncate max-w-[190px]">
            {periodDisplayText?.rangeText || 'Complete History'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>Calculation:</span>
          <span className="px-1.5 py-0.5 rounded-full font-medium text-[9.5px] bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300">
            {activeBasisOption?.calcLabel || (dateBasis === 'invoice_date' ? 'Supplier Invoice Date' : 'PO Order Date')}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div ref={dropdownRef} className={`relative ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => {
          if (!isOpen) updatePosition();
          setIsOpen(!isOpen);
        }}
        className={`w-full sm:w-auto ${triggerHeightClass} text-xs px-2.5 py-1 border transition-all flex items-center justify-between gap-1.5 text-left cursor-pointer min-w-0 sm:min-w-[145px] ${
          isFiltered
            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 font-semibold shadow-3xs'
            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 shadow-3xs'
        } ${triggerClassName}`}
        title={`Time Period: ${activeOption.label} (${activeBasisOption?.calcLabel || 'Date'})`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <Calendar className={`w-3.5 h-3.5 shrink-0 ${isFiltered ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
          <span className="truncate">
            {triggerLabel}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isFiltered && (
            <span
              onClick={(e) => {
                e.stopPropagation();
                setPeriod('all');
                handleClearCustomRange?.();
              }}
              className="p-0.5 rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-800 text-emerald-700 dark:text-emerald-300 transition-colors"
              title="Reset to All Time"
            >
              <X className="w-3 h-3" />
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-emerald-600' : ''}`} />
        </div>
      </button>

      {/* Portal Popover / Mobile Bottom Sheet (Prevents Card overflow-hidden clipping) */}
      {isOpen && typeof document !== 'undefined' && createPortal(
        isMobile ? (
          <div className="fixed inset-0 z-[9999] flex flex-col justify-end bg-slate-900/50 backdrop-blur-2xs" onClick={() => setIsOpen(false)}>
            <div onClick={(e) => e.stopPropagation()}>
              {popoverContent}
            </div>
          </div>
        ) : popoverContent,
        document.body
      )}
    </div>
  );
}
