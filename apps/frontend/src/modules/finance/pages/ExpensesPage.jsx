import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller } from 'react-hook-form';
import {
  Plus, Search, Edit2, Trash2, DollarSign, Calendar, FileText, X,
  Layers, Download, CheckSquare, Square, ChevronDown, Filter,
  ArrowUpDown, ArrowUp, ArrowDown, Copy, PlusCircle, Check,
  RotateCcw, PieChart as PieChartIcon, BarChart3, Eye,
  Paperclip, Upload, Image as ImageIcon,
  ExternalLink, CreditCard, Loader2, Building2, Percent, Hash,
  Calculator, Receipt, Info, ShieldCheck, Sparkles, Maximize2, Minimize2,
  SlidersHorizontal, Wallet, User
} from 'lucide-react';
import { api } from '@/lib/axios';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import DatePicker from '@/components/ui/DatePicker';
import Swal from 'sweetalert2';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ResponsiveContainer, PieChart, Pie, Cell, Tooltip,
  BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid
} from 'recharts';
import { Pagination } from '@/components/ui/Pagination';
import useCompanyStore from '@/app/store/companyStore';
import QuickAddSupplierModal from '@/components/forms/QuickAddSupplierModal';
import GstCalculationModal, { calculateGstBreakdown } from '@/modules/purchase/components/GstCalculationModal';
import PaymentFieldsSection, { ImagePreviewModal, resolvePaymentImageUrl, PAYMENT_MODES } from '@/modules/purchase/components/PaymentFieldsSection';
import {
  DEFAULT_EXPENSE_OPTIONAL_COLUMNS,
  collectExpenseAttachments,
  getExpenseTotalFileCount,
  compareExpensesByField,
} from '../utils/expenseListUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

// Helper to construct fully qualified static file URL
const getFileUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const apiBase = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
  const serverHost = apiBase.replace(/\/api\/?$/, '');
  return `${serverHost}${url.startsWith('/') ? '' : '/'}${url}`;
};

// Curated Vibrant Color Palette for Master Categories
const PALETTE = [
  { color: '#10b981', bg: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' },
  { color: '#6366f1', bg: 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800' },
  { color: '#f59e0b', bg: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  { color: '#f97316', bg: 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800' },
  { color: '#06b6d4', bg: 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800' },
  { color: '#a855f7', bg: 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800' },
  { color: '#ec4899', bg: 'bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 border-pink-200 dark:border-pink-800' },
  { color: '#ef4444', bg: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800' },
  { color: '#3b82f6', bg: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800' },
  { color: '#64748b', bg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700' }
];

const DATE_PRESETS = [
  { id: 'ALL', label: 'All Time' },
  { id: 'TODAY', label: 'Today' },
  { id: 'THIS_WEEK', label: 'This Week' },
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'THIS_QUARTER', label: 'This Quarter' },
  { id: 'CUSTOM', label: 'Custom Range' }
];

// Clean Toast Without Backdrop Blur
const showCustomToast = (title, message, icon = 'success') => {
  const isDark = document.documentElement.classList.contains('dark');
  Swal.fire({
    title: `<span class="font-extrabold text-xs text-slate-800 dark:text-slate-100">${title}</span>`,
    html: `<p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${message}</p>`,
    icon: icon,
    iconColor: icon === 'success' ? '#10b981' : '#ef4444',
    toast: true,
    position: 'top-end',
    showConfirmButton: false,
    timer: 3500,
    timerProgressBar: true,
    background: isDark ? '#0f172a' : '#ffffff',
    color: isDark ? '#f8fafc' : '#0f172a',
    customClass: {
      popup: `rounded-xl border ${icon === 'success' ? 'border-emerald-200 dark:border-emerald-900' : 'border-red-200 dark:border-red-900'} shadow-lg p-3`,
      timerProgressBar: icon === 'success' ? 'bg-emerald-500' : 'bg-red-500'
    }
  });
};

// ==========================================
// 🌟 ULTRA-STYLISH PORTAL-POWERED SUPPLIER SELECT COMPONENT
// Mounted via React Portal with z-[9999999] so it is NEVER clipped by table overflow or dialogs
// Includes auto-flip positioning (opens upward if near screen bottom), search & quick-add
// ==========================================
function SupplierSelect({
  suppliers = [],
  value,
  onChange,
  onAddNew,
  placeholder = "Select Supplier / Vendor...",
  isInterStateForSupplier,
  compact = false
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const buttonRef = useRef(null);
  const dropdownRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);
  const [coords, setCoords] = useState(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return suppliers;
    return fuzzyFilterAndSort(suppliers, search, (s) => [
      s.name,
      s.phone,
      s.gstin,
      s.state,
      s.city,
    ]);
  }, [suppliers, search]);

  const calculateCoords = useCallback(() => {
    if (!buttonRef.current) return null;
    const rect = buttonRef.current.getBoundingClientRect();
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
    const dropdownWidth = isMobile
      ? Math.max(280, window.innerWidth - 24)
      : Math.min(520, Math.max(rect.width, 460));

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpwards = spaceBelow < 340 && spaceAbove > spaceBelow;

    let left = isMobile ? 12 : rect.left;
    if (!isMobile) {
      if (left + dropdownWidth > window.innerWidth - 16) {
        left = Math.max(16, window.innerWidth - dropdownWidth - 16);
      }
      if (left < 16) left = 16;
    }

    const availableHeight = openUpwards ? spaceAbove - 20 : spaceBelow - 20;
    const maxHeight = Math.min(420, Math.max(220, availableHeight));

    return {
      top: openUpwards ? undefined : rect.bottom + 6,
      bottom: openUpwards ? window.innerHeight - rect.top + 6 : undefined,
      left,
      width: dropdownWidth,
      maxHeight,
      openUpwards,
      isMobile
    };
  }, []);

  const updateCoords = useCallback(() => {
    const nextCoords = calculateCoords();
    if (nextCoords) setCoords(nextCoords);
  }, [calculateCoords]);

  const handleToggle = () => {
    if (!open) {
      const nextCoords = calculateCoords();
      if (nextCoords) setCoords(nextCoords);
      setOpen(true);
      setHighlightedIndex(0);
      setTimeout(() => {
        if (searchInputRef.current) searchInputRef.current.focus();
      }, 50);
    } else {
      setOpen(false);
      setSearch('');
    }
  };

  useEffect(() => {
    if (open) {
      updateCoords();
      const onScrollOrResize = () => updateCoords();
      window.addEventListener('resize', onScrollOrResize);
      window.addEventListener('scroll', onScrollOrResize, true);
      return () => {
        window.removeEventListener('resize', onScrollOrResize);
        window.removeEventListener('scroll', onScrollOrResize, true);
      };
    }
  }, [open, updateCoords]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (
        buttonRef.current && !buttonRef.current.contains(e.target) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target)
      ) {
        setOpen(false);
        setSearch('');
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Keep highlighted item in view during arrow navigation
  useEffect(() => {
    if (listRef.current && filtered.length > 0 && listRef.current.children[highlightedIndex]) {
      const activeEl = listRef.current.children[highlightedIndex];
      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [highlightedIndex, filtered.length]);

  const handleSelectSupplier = (s) => {
    onChange(s);
    setOpen(false);
    setSearch('');
  };

  const isValueInter = value && isInterStateForSupplier ? isInterStateForSupplier(value) : false;

  return (
    <div className={`flex ${compact ? 'gap-1' : 'gap-1.5'} w-full items-center`}>
      <div className="relative flex-1 min-w-0">
        <button
          ref={buttonRef}
          type="button"
          onClick={handleToggle}
          className={`w-full ${compact ? 'px-1.5 h-7 rounded-md text-[10px]' : 'px-2.5 h-8.5 rounded-xl text-xs'} border text-left flex items-center justify-between transition-all duration-150 shadow-2xs select-none ${
            open 
              ? 'bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/25 dark:bg-indigo-950/70 dark:border-indigo-500' 
              : value
              ? 'bg-gradient-to-r from-indigo-50/60 to-white dark:from-indigo-950/40 dark:to-slate-900 border-indigo-200 dark:border-indigo-800/80 hover:border-indigo-400'
              : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 hover:border-indigo-400'
          }`}
        >
          <div className="flex items-center gap-1.5 truncate flex-1 min-w-0">
            <Building2 className={`w-3.5 h-3.5 shrink-0 ${value ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
            <span className={value ? 'text-slate-900 dark:text-white truncate font-bold text-xs' : 'text-slate-400 dark:text-slate-500 truncate text-[11px]'}>
              {value ? `${value.name}${value.phone ? ` (${value.phone})` : ''}` : placeholder}
            </span>
            {value && value.gstin && (
              <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded shrink-0 hidden sm:inline-block ${
                isValueInter 
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300' 
                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
              }`}>
                {isValueInter ? 'IGST' : 'CGST+SGST'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0 ml-1">
            {value && (
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(null);
                }}
                className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                title="Clear selected supplier"
              >
                <X className="w-3 h-3" />
              </span>
            )}
            <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180 text-indigo-500' : ''}`} />
          </div>
        </button>

        {/* 🌟 ULTRA-STYLISH FLOATING PORTAL DROPDOWN (Mounts at Document Root with z-[9999999]) */}
        {open && coords && createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 9999999
            }}
            className="bg-white/98 dark:bg-slate-900/98 backdrop-blur-xl border-2 border-indigo-500/90 dark:border-indigo-500/90 rounded-2xl shadow-[0_25px_70px_-10px_rgba(15,23,42,0.45),0_0_0_1px_rgba(99,102,241,0.25)] overflow-hidden animate-in fade-in-50 zoom-in-95 duration-150 flex flex-col"
          >
            {/* Top Luxury Rainbow Gradient Accent */}
            <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 shrink-0" />

            {/* Header & Search Bar */}
            <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/90 space-y-2 shrink-0">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                    <Building2 className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <span className="text-[11px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider block leading-tight">
                      Select Supplier / Vendor
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block">
                      Auto-computes GST & tax classification
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 font-mono">
                    {filtered.length} {filtered.length === 1 ? 'vendor' : 'vendors'}
                  </span>
                  <button
                    type="button"
                    onClick={() => { setOpen(false); setSearch(''); }}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                    title="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Search input */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-indigo-500" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={e => {
                    setSearch(e.target.value);
                    setHighlightedIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setHighlightedIndex(prev => (prev + 1) % (filtered.length || 1));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setHighlightedIndex(prev => (prev - 1 + (filtered.length || 1)) % (filtered.length || 1));
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (filtered[highlightedIndex]) {
                        handleSelectSupplier(filtered[highlightedIndex]);
                      }
                    }
                  }}
                  placeholder="Search by vendor name, GSTIN, phone, state..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs border border-indigo-200 dark:border-indigo-800 rounded-xl bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 text-slate-900 dark:text-white font-medium shadow-xs"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Keyboard navigation helper */}
              <div className="flex items-center justify-between text-[10px] text-slate-400 px-0.5">
                <span>Use <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono font-bold text-[9px]">↑</kbd> <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono font-bold text-[9px]">↓</kbd> to navigate, <kbd className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono font-bold text-[9px]">↵</kbd> to select</span>
                <span className="font-mono text-indigo-500 font-semibold">ESC to close</span>
              </div>
            </div>

            {/* Scrollable Supplier List */}
            <div ref={listRef} className="overflow-y-auto p-1.5 space-y-1 flex-1">
              {filtered.length === 0 ? (
                <div className="p-6 text-center text-slate-400 space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-400 flex items-center justify-center mx-auto">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    No suppliers found matching "{search}"
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Register this supplier instantly with 1-click.
                  </p>
                  {onAddNew && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setOpen(false);
                        onAddNew();
                      }}
                      className="mt-2 h-8 px-4 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add New Supplier
                    </Button>
                  )}
                </div>
              ) : (
                filtered.map((s, idx) => {
                  const isSelected = value?.id === s.id;
                  const isHighlighted = idx === highlightedIndex;
                  const isInter = isInterStateForSupplier ? isInterStateForSupplier(s) : false;
                  const initials = (s.name || 'S')
                    .split(' ')
                    .filter(Boolean)
                    .map(w => w[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase() || 'SP';

                  return (
                    <div
                      key={s.id || idx}
                      onClick={() => handleSelectSupplier(s)}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`p-2.5 rounded-xl cursor-pointer transition-all flex items-center justify-between gap-3 border ${
                        isSelected
                          ? 'bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/80 dark:to-purple-950/80 border-indigo-400 dark:border-indigo-500 text-indigo-950 dark:text-indigo-100 shadow-sm ring-1 ring-indigo-500/30'
                          : isHighlighted
                          ? 'bg-indigo-50/60 dark:bg-slate-800/80 border-indigo-300 dark:border-indigo-700 text-slate-900 dark:text-white shadow-xs'
                          : 'border-transparent hover:border-indigo-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Avatar Initials Badge */}
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0 shadow-xs ${
                          isSelected
                            ? 'bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-indigo-500/20'
                            : 'bg-gradient-to-br from-indigo-100 to-indigo-200 dark:from-indigo-950 dark:to-purple-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200/50 dark:border-indigo-800/50'
                        }`}>
                          {initials}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs sm:text-[13px] text-slate-900 dark:text-white truncate">
                              {s.name}
                            </span>
                            {isSelected && (
                              <span className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[10px]">
                            {/* GSTIN badge */}
                            {s.gstin ? (
                              <span className="font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                GST: {s.gstin}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic text-[10px]">
                                No GSTIN
                              </span>
                            )}

                            {/* Tax Pill (Intrastate vs Interstate) */}
                            {s.gstin && (
                              <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold flex items-center gap-1 border ${
                                isInter
                                  ? 'bg-amber-50 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                  : 'bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              }`}>
                                {isInter ? (
                                  <>
                                    <Sparkles className="w-2.5 h-2.5" />
                                    Interstate (IGST)
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck className="w-2.5 h-2.5 text-emerald-600" />
                                    Intrastate (CGST+SGST)
                                  </>
                                )}
                              </span>
                            )}

                            {/* Phone */}
                            {s.phone && (
                              <span className="text-slate-500 dark:text-slate-400 font-medium">
                                • {s.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* State badge */}
                      {s.state && (
                        <div className="shrink-0 text-right">
                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 block">
                            {s.state}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer with Quick Add Button */}
            <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/90 flex items-center justify-between text-[11px] shrink-0">
              {onAddNew ? (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onAddNew();
                  }}
                  className="px-3 py-1.5 rounded-xl text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 font-bold flex items-center gap-1.5 transition-colors border border-indigo-200/80 dark:border-indigo-800/80"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Quick Add New Supplier</span>
                </button>
              ) : <span />}

              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setSearch('');
                }}
                className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Close
              </button>
            </div>
          </div>,
          document.body
        )}
      </div>

      {onAddNew && (
        <Button 
          type="button" 
          size="sm"
          onClick={onAddNew} 
          title="Quick Add New Supplier"
          className={`bg-indigo-600 hover:bg-indigo-700 text-white shrink-0 shadow-xs ${compact ? 'px-1.5 h-7 rounded-md' : 'px-2 h-8.5 rounded-xl'}`}
        >
          <Plus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        </Button>
      )}
    </div>
  );
}

// ==========================================
// 🌟 DYNAMIC MULTI-CHOICE CATEGORY DROPDOWN COMPONENT WITH PORTAL
// ==========================================
function MultiSelectCategoryDropdown({ categories = [], selectedValues = [], onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const buttonRef = useRef(null);
  const dropdownRef = useRef(null);
  const [coords, setCoords] = useState(null);

  const calculateCoords = useCallback(() => {
    if (!buttonRef.current) return null;
    const rect = buttonRef.current.getBoundingClientRect();
    const maxAllowed = typeof window !== 'undefined' ? window.innerWidth - 24 : 360;
    const dropdownWidth = Math.min(Math.max(rect.width, 280), maxAllowed);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpwards = spaceBelow < 300 && rect.top > 300;

    let left = rect.left;
    if (left + dropdownWidth > window.innerWidth - 16) {
      left = Math.max(16, window.innerWidth - dropdownWidth - 16);
    }
    if (left < 16) left = 16;

    return {
      top: openUpwards ? undefined : rect.bottom + 6,
      bottom: openUpwards ? window.innerHeight - rect.top + 6 : undefined,
      left,
      width: dropdownWidth,
      openUpwards
    };
  }, []);

  const updateCoords = useCallback(() => {
    const nextCoords = calculateCoords();
    if (nextCoords) setCoords(nextCoords);
  }, [calculateCoords]);

  const handleToggle = () => {
    if (!isOpen) {
      const nextCoords = calculateCoords();
      if (nextCoords) setCoords(nextCoords);
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      updateCoords();
      const onScrollOrResize = () => updateCoords();
      window.addEventListener('resize', onScrollOrResize);
      window.addEventListener('scroll', onScrollOrResize, true);
      return () => {
        window.removeEventListener('resize', onScrollOrResize);
        window.removeEventListener('scroll', onScrollOrResize, true);
      };
    }
  }, [isOpen, updateCoords]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (
        buttonRef.current && !buttonRef.current.contains(e.target) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) return categories;
    return fuzzyFilterAndSort(categories, searchQuery, (c) => [c.name, c.code]);
  }, [categories, searchQuery]);

  const handleToggleCategory = (catName) => {
    if (selectedValues.includes(catName)) {
      onChange(selectedValues.filter(v => v !== catName));
    } else {
      onChange([...selectedValues, catName]);
    }
  };

  const handleSelectAll = () => {
    onChange(categories.map(c => c.name));
  };

  const handleClearAll = () => {
    onChange([]);
  };

  const isAllSelected = categories.length > 0 && selectedValues.length === categories.length;
  const isNoneSelected = selectedValues.length === 0;

  return (
    <div className="relative inline-block w-full sm:w-auto">
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        className={`flex items-center justify-between gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-all h-8 cursor-pointer w-full sm:w-52 select-none ${
          selectedValues.length > 0
            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-500/20'
            : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
        }`}
      >
        <div className="flex items-center gap-1.5 truncate">
          <Filter className={`w-3.5 h-3.5 shrink-0 ${selectedValues.length > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
          <span className="truncate text-[11px]">
            {isNoneSelected
              ? 'All Categories'
              : isAllSelected
              ? 'All Categories (All)'
              : `${selectedValues.length} Categor${selectedValues.length > 1 ? 'ies' : 'y'}`}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {selectedValues.length > 0 && (
            <span className="flex items-center justify-center w-4 h-4 text-[9px] font-black rounded-full bg-indigo-600 text-white">
              {selectedValues.length}
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-indigo-500' : ''}`} />
        </div>
      </button>

      {isOpen && coords && createPortal(
        <div
          ref={dropdownRef}
          style={{
            position: 'fixed',
            top: coords.top !== undefined ? `${coords.top}px` : undefined,
            bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
            left: `${coords.left}px`,
            width: `${coords.width}px`,
            zIndex: 9999999
          }}
          className="bg-white dark:bg-slate-900 border-2 border-indigo-500/90 dark:border-indigo-500/90 rounded-2xl shadow-[0_25px_60px_-15px_rgba(15,23,42,0.4)] overflow-hidden animate-in fade-in-50 zoom-in-95 duration-150 flex flex-col"
        >
          <div className="h-1 w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-600 shrink-0" />

          <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            <div className="relative">
              <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
                className="w-full pl-7 pr-2 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-between mt-1.5 pt-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={handleSelectAll}
                className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer flex items-center gap-1"
              >
                <CheckSquare className="w-2.5 h-2.5" />
                Select All ({categories.length})
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                className="text-slate-400 hover:text-rose-500 hover:underline cursor-pointer flex items-center gap-1"
              >
                <X className="w-2.5 h-2.5" />
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto p-1 space-y-0.5">
            {filteredCategories.length === 0 ? (
              <div className="text-center py-4 text-xs text-slate-400 italic">
                No matching categories
              </div>
            ) : (
              filteredCategories.map((cat, idx) => {
                const isSelected = selectedValues.includes(cat.name);
                const colorMeta = PALETTE[idx % PALETTE.length];
                return (
                  <div
                    key={cat.id || cat.name}
                    onClick={() => handleToggleCategory(cat.name)}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-100 font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className={`w-3.5 h-3.5 rounded flex items-center justify-center border transition-all ${
                        isSelected
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                      }`}>
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: colorMeta.color }} />
                        <span className="text-[11px] font-medium">{cat.name}</span>
                        {cat.code && (
                          <span className="text-[9px] font-mono text-slate-400">({cat.code})</span>
                        )}
                        {cat.expenseWithSupplier && (
                          <span className="text-[8px] font-bold px-1 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            Supplier
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-[10px] text-slate-500 font-medium">
            <span><strong>{selectedValues.length}</strong> selected</span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-2.5 py-0.5 rounded bg-indigo-600 text-white font-bold hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

// ==========================================
// PER-EXPENSE CHARGES, PAYMENT & GST HELPERS
// ==========================================
function createDefaultChargesAndPayment() {
  return {
    discountAmount: '0',
    shippingAmount: '0',
    shippingGstApplicable: false,
    shippingGstRate: 18,
    packingAmount: '0',
    packingGstApplicable: false,
    packingGstRate: 18,
    loadingAmount: '0',
    loadingGstApplicable: false,
    loadingGstRate: 18,
    otherCharges: '0',
    otherChargesLabel: 'Other Charges',
    otherChargesGstApplicable: false,
    otherChargesGstRate: 18,
    remarks: '',
    paymentStatus: 'PAID',
    paidAmount: '0',
    paymentMode: 'CASH',
    paymentRef: '',
    paymentImage: null,
    paymentNotes: ''
  };
}

function getPaymentModeShortLabel(modeId) {
  const found = PAYMENT_MODES.find(m => m.id === modeId);
  if (!found) return modeId || 'Cash';
  if (modeId === 'BANK_TRANSFER') return 'Bank Transfer';
  if (modeId === 'UPI') return 'UPI';
  if (modeId === 'CHEQUE') return 'Cheque / DD';
  if (modeId === 'CARD') return 'Card';
  return found.label;
}

function getExpenseChargesBadges(exp) {
  if (!exp) return [];
  const items = [];
  const ship = Number(exp.shippingAmount || 0);
  const pack = Number(exp.packingAmount || 0);
  const load = Number(exp.loadingAmount || 0);
  const other = Number(exp.otherCharges || 0);
  const disc = Number(exp.discountAmount || 0);

  if (ship > 0) {
    items.push({
      key: 'ship',
      label: `Ship ₹${ship.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      gst: exp.shippingGstApplicable ? `+${Number(exp.shippingGstRate ?? 18)}%` : null,
      tone: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    });
  }
  if (pack > 0) {
    items.push({
      key: 'pack',
      label: `Pack ₹${pack.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      gst: exp.packingGstApplicable ? `+${Number(exp.packingGstRate ?? 18)}%` : null,
      tone: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    });
  }
  if (load > 0) {
    items.push({
      key: 'load',
      label: `Load ₹${load.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      gst: exp.loadingGstApplicable ? `+${Number(exp.loadingGstRate ?? 18)}%` : null,
      tone: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    });
  }
  if (other > 0) {
    items.push({
      key: 'other',
      label: `${exp.otherChargesLabel || 'Other'} ₹${other.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      gst: exp.otherChargesGstApplicable ? `+${Number(exp.otherChargesGstRate ?? 18)}%` : null,
      tone: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    });
  }
  if (disc > 0) {
    items.push({
      key: 'disc',
      label: `Disc -₹${disc.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
      gst: null,
      tone: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
    });
  }
  return items;
}

function computeExpenseFinancials(row = {}, idx = 0) {
  const taxable = Math.max(0, parseFloat(row.taxableAmount) || 0);
  const isSupplier = row.isSupplierExpense !== undefined
    ? Boolean(row.isSupplierExpense)
    : Boolean(row.supplierId || row.supplierName);
  const gstRate = isSupplier ? (parseFloat(row.gstPercentage) || 0) : 0;
  const itemGst = (taxable * gstRate) / 100;

  const shipping = Math.max(0, Number(row.shippingAmount) || 0);
  const packing = Math.max(0, Number(row.packingAmount) || 0);
  const loading = Math.max(0, Number(row.loadingAmount) || 0);
  const otherCharges = Math.max(0, Number(row.otherCharges) || 0);
  const discount = Math.max(0, Number(row.discountAmount) || 0);

  const parseRate = (val) => (val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val)) ? Number(val) : 18);
  const shippingGstRate = parseRate(row.shippingGstRate);
  const packingGstRate = parseRate(row.packingGstRate);
  const loadingGstRate = parseRate(row.loadingGstRate);
  const otherChargesGstRate = parseRate(row.otherChargesGstRate);

  const shippingGst = row.shippingGstApplicable && shipping > 0 ? (shipping * shippingGstRate) / 100 : 0;
  const packingGst = row.packingGstApplicable && packing > 0 ? (packing * packingGstRate) / 100 : 0;
  const loadingGst = row.loadingGstApplicable && loading > 0 ? (loading * loadingGstRate) / 100 : 0;
  const otherGst = row.otherChargesGstApplicable && otherCharges > 0 ? (otherCharges * otherChargesGstRate) / 100 : 0;

  const totalExtraCharges = shipping + packing + loading + otherCharges;
  const totalChargesTaxes = shippingGst + packingGst + loadingGst + otherGst;
  const totalTaxes = itemGst + totalChargesTaxes;

  const isInterState = Boolean(row.isInterState);
  const cgstAmount = isInterState ? 0 : totalTaxes / 2;
  const sgstAmount = isInterState ? 0 : totalTaxes / 2;
  const igstAmount = isInterState ? totalTaxes : 0;

  const chargesList = [];
  if (shipping > 0) {
    chargesList.push({ label: 'Shipping / Freight', value: shipping, applied: true, gstApplicable: Boolean(row.shippingGstApplicable), rate: shippingGstRate });
  }
  if (packing > 0) {
    chargesList.push({ label: 'Packing Charges', value: packing, applied: true, gstApplicable: Boolean(row.packingGstApplicable), rate: packingGstRate });
  }
  if (loading > 0) {
    chargesList.push({ label: 'Loading & Unloading', value: loading, applied: true, gstApplicable: Boolean(row.loadingGstApplicable), rate: loadingGstRate });
  }
  if (otherCharges > 0) {
    chargesList.push({ label: row.otherChargesLabel || 'Other Charges', value: otherCharges, applied: true, gstApplicable: Boolean(row.otherChargesGstApplicable), rate: otherChargesGstRate });
  }

  const itemsForBreakdown = taxable > 0
    ? [{
        id: row.id || `exp_${idx}`,
        name: row.title?.trim() || `Expense #${idx + 1}`,
        subtotal: taxable,
        quantity: 1,
        unitPrice: taxable,
        gstApplicable: gstRate > 0,
        gstPercentage: gstRate
      }]
    : [];

  const gstBreakdown = calculateGstBreakdown({
    items: itemsForBreakdown,
    charges: chargesList,
    isInterState
  });

  const unroundedGrandTotal = Math.max(0, taxable + totalTaxes + totalExtraCharges - discount);
  const grandTotal = Math.round(unroundedGrandTotal);
  const roundOff = Number((grandTotal - unroundedGrandTotal).toFixed(2));

  const paymentStatus = row.paymentStatus || 'PAID';
  const rawPaid = row.paidAmount !== undefined && row.paidAmount !== null && row.paidAmount !== ''
    ? parseFloat(row.paidAmount)
    : (paymentStatus === 'PAID' ? grandTotal : 0);
  const paidAmountNum = paymentStatus === 'UNPAID'
    ? 0
    : (paymentStatus === 'PAID' ? grandTotal : (Number.isFinite(rawPaid) ? rawPaid : 0));
  const balanceDue = Math.max(0, grandTotal - paidAmountNum);

  return {
    taxable,
    isSupplier,
    gstRate,
    itemGst,
    shipping,
    shippingGst,
    shippingGstRate,
    packing,
    packingGst,
    packingGstRate,
    loading,
    loadingGst,
    loadingGstRate,
    otherCharges,
    otherChargesLabel: row.otherChargesLabel || 'Other Charges',
    otherGst,
    otherChargesGstRate,
    discount,
    totalExtraCharges,
    totalChargesTaxes,
    totalTaxes,
    isInterState,
    cgstAmount,
    sgstAmount,
    igstAmount,
    chargesList,
    itemsForBreakdown,
    gstBreakdown,
    unroundedGrandTotal,
    grandTotal,
    roundOff,
    paymentStatus,
    paymentMode: row.paymentMode || 'CASH',
    paidAmountNum,
    balanceDue
  };
}

// ==========================================
// SHARED CHARGES & FINANCIAL SUMMARY EDITOR
// ==========================================
function ExpenseChargesAndSummarySection({
  values,
  onChangeField,
  summary,
  entryCountLabel = '1 expense entry',
  showRemarks = true,
  compactLayout = false
}) {
  const chargeCards = [
    {
      key: 'shipping',
      label: 'Shipping (₹)',
      amountField: 'shippingAmount',
      gstField: 'shippingGstApplicable',
      rateField: 'shippingGstRate',
      gstAmount: summary.shippingGst
    },
    {
      key: 'packing',
      label: 'Packing (₹)',
      amountField: 'packingAmount',
      gstField: 'packingGstApplicable',
      rateField: 'packingGstRate',
      gstAmount: summary.packingGst
    },
    {
      key: 'loading',
      label: 'Loading (₹)',
      amountField: 'loadingAmount',
      gstField: 'loadingGstApplicable',
      rateField: 'loadingGstRate',
      gstAmount: summary.loadingGst
    }
  ];

  return (
    <div className={compactLayout ? 'space-y-2.5' : 'grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-start'}>
      {/* Charges Inputs & Remarks */}
      <div className={compactLayout ? 'space-y-2.5' : 'xl:col-span-7 space-y-2.5'}>
        <div className={`grid ${compactLayout ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-3 gap-1.5' : 'grid-cols-2 sm:grid-cols-3 gap-1.5'}`}>
          {/* 1. Discount */}
          <div className="space-y-0.5 p-1.5 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
            <Label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 block leading-none">Discount (₹)</Label>
            <div className="relative">
              <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 select-none">₹</span>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={values.discountAmount ?? '0'}
                onChange={(e) => onChangeField('discountAmount', e.target.value)}
                className="h-6.5 text-xs pl-4.5 rounded-md bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 hover:border-emerald-400 focus:border-emerald-600 font-semibold shadow-2xs"
              />
            </div>
          </div>

          {/* 2-4. Shipping / Packing / Loading Cards */}
          {chargeCards.map((card) => {
            const amountVal = values[card.amountField] ?? '0';
            const gstEnabled = Boolean(values[card.gstField]);
            const rateVal = values[card.rateField] ?? 18;
            return (
              <div key={card.key} className="space-y-0.5 p-1.5 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-1">
                  <Label className="text-[10px] font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap truncate leading-none">{card.label}</Label>
                  <label className="inline-flex items-center gap-0.5 cursor-pointer select-none shrink-0">
                    <input
                      type="checkbox"
                      checked={gstEnabled}
                      onChange={(e) => onChangeField(card.gstField, e.target.checked)}
                      className="w-2.5 h-2.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-700 cursor-pointer"
                    />
                    <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400">GST</span>
                  </label>
                </div>
                <div className="relative">
                  <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 select-none">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amountVal}
                    onChange={(e) => onChangeField(card.amountField, e.target.value)}
                    className="h-6.5 text-xs pl-4.5 rounded-md bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 hover:border-indigo-400 focus:border-indigo-600 font-semibold shadow-2xs"
                  />
                </div>
                {gstEnabled && (
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <SearchableSelect
                      value={rateVal}
                      onChange={(e) => onChangeField(card.rateField, Number(e.target.value))}
                      className="h-5 text-[9px] px-1 rounded border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 font-bold focus:outline-none"
                    >
                      <option value={0}>0%</option>
                      <option value={5}>5%</option>
                      <option value={12}>12%</option>
                      <option value={18}>18%</option>
                      <option value={28}>28%</option>
                    </SearchableSelect>
                    {Number(amountVal) > 0 && (
                      <span className="text-[9px] font-mono text-indigo-600 dark:text-indigo-400 font-bold">
                        +₹{card.gstAmount.toFixed(2)}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* 5. Other Charges (with custom label) */}
          <div className={`space-y-0.5 p-1.5 rounded-lg bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 ${compactLayout ? 'col-span-2 sm:col-span-1' : 'col-span-2 sm:col-span-1'}`}>
            <div className="flex items-center justify-between gap-1">
              <Input
                type="text"
                value={values.otherChargesLabel ?? 'Other Charges'}
                onChange={(e) => onChangeField('otherChargesLabel', e.target.value)}
                placeholder="Other Charges"
                className="h-4 px-0.5 py-0 text-[10px] font-bold text-slate-700 dark:text-slate-300 border-0 bg-transparent focus-visible:ring-0 min-w-0 flex-1 leading-none"
                title="Edit charge title"
              />
              <label className="inline-flex items-center gap-0.5 cursor-pointer select-none shrink-0">
                <input
                  type="checkbox"
                  checked={Boolean(values.otherChargesGstApplicable)}
                  onChange={(e) => onChangeField('otherChargesGstApplicable', e.target.checked)}
                  className="w-2.5 h-2.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-700 cursor-pointer"
                />
                <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400">GST</span>
              </label>
            </div>
            <div className="relative">
              <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 select-none">₹</span>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={values.otherCharges ?? '0'}
                onChange={(e) => onChangeField('otherCharges', e.target.value)}
                className="h-6.5 text-xs pl-4.5 rounded-md bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 hover:border-indigo-400 focus:border-indigo-600 font-semibold shadow-2xs"
              />
            </div>
            {Boolean(values.otherChargesGstApplicable) && (
              <div className="flex items-center justify-between gap-1 pt-0.5">
                <SearchableSelect
                  value={values.otherChargesGstRate ?? 18}
                  onChange={(e) => onChangeField('otherChargesGstRate', Number(e.target.value))}
                  className="h-5 text-[9px] px-1 rounded border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 font-bold focus:outline-none"
                >
                  <option value={0}>0%</option>
                  <option value={5}>5%</option>
                  <option value={12}>12%</option>
                  <option value={18}>18%</option>
                  <option value={28}>28%</option>
                </SearchableSelect>
                {Number(values.otherCharges) > 0 && (
                  <span className="text-[9px] font-mono text-indigo-600 dark:text-indigo-400 font-bold">
                    +₹{summary.otherGst.toFixed(2)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row Remarks */}
        {showRemarks && (
          <div className="space-y-0.5">
            <Label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider leading-none">
              Supplier Instructions & Remarks
            </Label>
            <input
              type="text"
              value={values.remarks ?? ''}
              onChange={(e) => onChangeField('remarks', e.target.value)}
              className="w-full h-7 px-2 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 font-medium focus:outline-none focus:ring-1 focus:ring-indigo-500 shadow-2xs"
              placeholder="Supplier instructions, delivery notes, payment terms, or reference numbers..."
            />
          </div>
        )}
      </div>

      {/* Live Financial Summary Box */}
      <div className={`${compactLayout ? 'p-3 rounded-xl space-y-1.5 text-[11px]' : 'xl:col-span-5 p-3.5 rounded-xl space-y-2 text-xs'} bg-gradient-to-br from-slate-50 via-indigo-50/35 to-slate-50 dark:from-slate-950/90 dark:via-indigo-950/30 dark:to-slate-950/90 border border-indigo-200/80 dark:border-indigo-900/60 shadow-2xs`}>
        <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
          <span>Taxable Base ({entryCountLabel})</span>
          <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
            ₹{summary.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
          <span>Item GST ({summary.gstRate}%)</span>
          <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
            ₹{summary.itemGst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
        </div>

        {!summary.isInterState ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5 text-[11px]">
            <div className="flex justify-between items-center text-slate-600 dark:text-slate-400 bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <span className="inline-flex items-center gap-1">
                <span>CGST</span>
                <GstCalculationModal
                  items={summary.itemsForBreakdown}
                  charges={summary.chargesList}
                  isInterState={false}
                  breakdownData={summary.gstBreakdown}
                />
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                ₹{summary.cgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-600 dark:text-slate-400 bg-white/70 dark:bg-slate-900/60 px-2 py-1 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <span>SGST</span>
              <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                ₹{summary.sgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span>IGST (Interstate)</span>
              <GstCalculationModal
                items={summary.itemsForBreakdown}
                charges={summary.chargesList}
                isInterState={true}
                breakdownData={summary.gstBreakdown}
              />
            </span>
            <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
              ₹{summary.igstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        )}

        {summary.discount > 0 && (
          <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400 font-semibold">
            <span>Discount</span>
            <span className="font-mono">
              -₹{summary.discount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        )}

        {summary.totalExtraCharges > 0 && (
          <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
            <span>Extra Charges ({[
              summary.shipping > 0 ? 'Ship' : null,
              summary.packing > 0 ? 'Pack' : null,
              summary.loading > 0 ? 'Load' : null,
              summary.otherCharges > 0 ? (values.otherChargesLabel || 'Other') : null
            ].filter(Boolean).join(', ')})</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
              +₹{summary.totalExtraCharges.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
        )}

        {summary.totalChargesTaxes > 0 && (
          <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
            <span>Charges Tax (GST)</span>
            <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
              +₹{summary.totalChargesTaxes.toFixed(2)}
            </span>
          </div>
        )}

        {summary.roundOff !== 0 && (
          <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
            <span>Round Off</span>
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
              {summary.roundOff > 0 ? `+₹${summary.roundOff.toFixed(2)}` : `-₹${Math.abs(summary.roundOff).toFixed(2)}`}
            </span>
          </div>
        )}

        <div className="pt-2 border-t border-indigo-200 dark:border-indigo-800/80 flex flex-wrap justify-between items-baseline gap-1.5">
          <div>
            <span className="text-[11px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-400 block">
              EXPENSE GRAND TOTAL
            </span>
            <span className="text-[10px] text-slate-400 font-medium">Includes taxes, charges & discount</span>
          </div>
          <span className={`${compactLayout ? 'text-xl sm:text-2xl' : 'text-xl sm:text-2xl'} font-black font-mono text-indigo-600 dark:text-indigo-400`}>
            ₹{summary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// CSV EXPORT UTILITY FUNCTION
// ==========================================
function downloadExpensesCSV(expensesList, filenamePrefix = 'expenses') {
  if (!expensesList || expensesList.length === 0) {
    showCustomToast('Export Notice', 'No expenses available to export.', 'info');
    return;
  }

  const headers = [
    'Expense No', 'Date', 'Expense Title', 'Category', 'Category Code', 'HSN/SAC Code',
    'Supplier', 'Supplier GSTIN', 'Invoice No', 'Invoice Date',
    'Payment Mode', 'Payment Status', 'Paid Amount (INR)', 'Balance Due (INR)', 'Payment Ref',
    'Taxable (INR)', 'Discount (INR)', 'Shipping (INR)', 'Packing (INR)', 'Loading (INR)', 'Other Charges (INR)',
    'Supply Type', 'GST %', 'CGST', 'SGST', 'IGST', 'Round Off (INR)', 'Total Amount (INR)',
    'Recorded By', 'Attachments Count', 'Notes'
  ];
  const csvRows = [headers.join(',')];

  expensesList.forEach(item => {
    const attCount = Array.isArray(item.attachments) ? item.attachments.length : 0;
    const totalAmt = Number(item.totalAmount || item.amount || 0);
    const payStatus = item.paymentStatus || 'PAID';
    const paidAmt = item.paidAmount != null
      ? Number(item.paidAmount)
      : (payStatus === 'PAID' ? totalAmt : 0);
    const dueAmt = Math.max(0, totalAmt - paidAmt);
    const hasTax = Number(item.gstPercentage || 0) > 0 || (Number(item.cgstAmount || 0) + Number(item.sgstAmount || 0) + Number(item.igstAmount || 0)) > 0;
    const supplyType = !hasTax ? 'Nil / Exempt' : (item.isInterState ? 'Interstate (IGST)' : 'Intrastate (CGST+SGST)');
    const row = [
      `"${item.expenseNumber || ''}"`,
      `"${new Date(item.date).toISOString().split('T')[0]}"`,
      `"${(item.title || '').replace(/"/g, '""')}"`,
      `"${(item.category || '').replace(/"/g, '""')}"`,
      `"${item.expenseCategory?.code || ''}"`,
      `"${item.hsnSacCode || ''}"`,
      `"${(item.supplierName || '').replace(/"/g, '""')}"`,
      `"${item.supplierGstin || ''}"`,
      `"${item.invoiceNo || ''}"`,
      `"${item.invoiceDate ? new Date(item.invoiceDate).toISOString().split('T')[0] : ''}"`,
      `"${getPaymentModeShortLabel(item.paymentMode || 'CASH')}"`,
      `"${payStatus}"`,
      paidAmt.toFixed(2),
      dueAmt.toFixed(2),
      `"${(item.paymentRef || '').replace(/"/g, '""')}"`,
      Number(item.taxableAmount || item.amount || 0).toFixed(2),
      Number(item.discountAmount || 0).toFixed(2),
      Number(item.shippingAmount || 0).toFixed(2),
      Number(item.packingAmount || 0).toFixed(2),
      Number(item.loadingAmount || 0).toFixed(2),
      Number(item.otherCharges || 0).toFixed(2),
      `"${supplyType}"`,
      Number(item.gstPercentage || 0).toFixed(0),
      Number(item.cgstAmount || 0).toFixed(2),
      Number(item.sgstAmount || 0).toFixed(2),
      Number(item.igstAmount || 0).toFixed(2),
      Number(item.roundOff || 0).toFixed(2),
      totalAmt.toFixed(2),
      `"${(item.user?.name || item.user?.email || 'N/A').replace(/"/g, '""')}"`,
      attCount,
      `"${(item.notes || '').replace(/"/g, '""')}"`
    ];
    csvRows.push(row.join(','));
  });

  const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const timestamp = new Date().toISOString().slice(0, 10);
  link.setAttribute('href', url);
  link.setAttribute('download', `${filenamePrefix}_${timestamp}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ==========================================
// MAIN EXPENSES PAGE COMPONENT
// ==========================================
export default function ExpensesPage() {
  const queryClient = useQueryClient();

  // Company Store for GST & Interstate detection
  const storeCompany = useCompanyStore((s) => s.company);
  const fetchCompany = useCompanyStore((s) => s.fetchCompany);

  useEffect(() => {
    fetchCompany();
  }, [fetchCompany]);

  // Filter States
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [datePreset, setDatePreset] = useState('ALL');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('ALL');
  const [expenseTypeFilter, setExpenseTypeFilter] = useState('ALL');
  const [paymentModeFilter, setPaymentModeFilter] = useState('ALL');
  const [gstTypeFilter, setGstTypeFilter] = useState('ALL');
  const [supplierFilter, setSupplierFilter] = useState('ALL');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Analytics View State
  const [showAnalytics, setShowAnalytics] = useState(true);
  const [analyticsChartMode, setAnalyticsChartMode] = useState('donut');
  const [analyticsBreakdownTab, setAnalyticsBreakdownTab] = useState('category');

  // Sorting State
  const [sortBy, setSortBy] = useState('date');
  const [sortOrder, setSortOrder] = useState('desc');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Multi-Selection State
  const [selectedExpenseIds, setSelectedExpenseIds] = useState([]);

  // Modals State
  const [isMultiModalOpen, setIsMultiModalOpen] = useState(false);
  const [isMultiModalFullScreen, setIsMultiModalFullScreen] = useState(true);
  const [editingExpense, setEditingExpense] = useState(null);
  const [isSavingMixed, setIsSavingMixed] = useState(false);
  const [viewingExpense, setViewingExpense] = useState(null);
  const [isViewFullScreen, setIsViewFullScreen] = useState(false);
  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false);
  const [targetRowIdxForNewSupplier, setTargetRowIdxForNewSupplier] = useState(null);

  // Running Expense Number Query
  const { data: nextExpenseNumberData, refetch: refetchNextNumber } = useQuery({
    queryKey: ['expense-next-number'],
    queryFn: async () => {
      const res = await api.get('/finance/expenses/next-number');
      return res.data?.nextNumber || 'EXP-000001';
    }
  });
  const candidateExpenseNumber = nextExpenseNumberData || 'EXP-000001';

  // Fullscreen Attachment (Image / PDF) Preview State
  const [previewAttachmentUrl, setPreviewAttachmentUrl] = useState(null);
  const [previewAttachmentTitle, setPreviewAttachmentTitle] = useState('Expense Attachment');

  const handlePreviewAttachment = (file) => {
    if (!file) return;
    const url = file.url || file;
    const fullUrl = getFileUrl(url);
    const isPdf = (file.type && file.type.includes('pdf')) || (typeof url === 'string' && url.toLowerCase().endsWith('.pdf'));

    if (isPdf) {
      window.open(fullUrl, '_blank', 'noopener,noreferrer');
    } else {
      setPreviewAttachmentUrl(fullUrl);
      setPreviewAttachmentTitle(file.name || file.originalName || 'Attachment Preview');
    }
  };

  // Attachments State for Modals
  const [rowAttachmentModalIdx, setRowAttachmentModalIdx] = useState(null);
  const [editAttachments, setEditAttachments] = useState([]);
  const [viewingAttachmentsExpense, setViewingAttachmentsExpense] = useState(null);
  const [isUploadingAttachments, setIsUploadingAttachments] = useState(false);

  // Optional Table Columns (Taxable, GST, Charges) & Unified Attachments Gallery
  const [optionalCols, setOptionalCols] = useState(() => {
    try {
      const saved = localStorage.getItem('erp_expenses_optional_cols');
      if (saved) {
        return { ...DEFAULT_EXPENSE_OPTIONAL_COLUMNS, ...JSON.parse(saved) };
      }
    } catch {
      // Ignore storage error cleanly
    }
    return { ...DEFAULT_EXPENSE_OPTIONAL_COLUMNS };
  });
  const [columnsMenuOpen, setColumnsMenuOpen] = useState(false);
  const columnsMenuRef = useRef(null);
  const [allAttachmentsModalOpen, setAllAttachmentsModalOpen] = useState(false);
  const [allAttSearch, setAllAttSearch] = useState('');
  const [allAttFilter, setAllAttFilter] = useState('ALL');
  const [allAttViewMode, setAllAttViewMode] = useState('grid');

  useEffect(() => {
    try {
      localStorage.setItem('erp_expenses_optional_cols', JSON.stringify(optionalCols));
    } catch {
      // Ignore storage error cleanly
    }
  }, [optionalCols]);

  useEffect(() => {
    if (!columnsMenuOpen) return undefined;
    const handleOutside = (e) => {
      if (columnsMenuRef.current && !columnsMenuRef.current.contains(e.target)) {
        setColumnsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [columnsMenuOpen]);

  // Active Row Selection & Section Refs for Per-Expense Charges & Payment
  const [activeBatchRowIdx, setActiveBatchRowIdx] = useState(0);
  const chargesSectionRef = useRef(null);
  const paymentSectionRef = useRef(null);

  // Single Edit Modal Extra Charges & Payment State
  const [editChargesPayment, setEditChargesPayment] = useState(createDefaultChargesAndPayment);

  // 1. Fetch Dynamic Expense Master Categories
  const { data: masterCategories = [] } = useQuery({
    queryKey: ['expense-categories'],
    queryFn: async () => {
      const res = await api.get('/item-setup/expense-category');
      return Array.isArray(res.data) ? res.data : [];
    }
  });

  // Active categories for dropdowns
  const activeMasterCategories = useMemo(() => {
    const active = masterCategories.filter(c => (c.status || 'ACTIVE') === 'ACTIVE');
    return active.length > 0
      ? active
      : [{ id: 'EXP-DEF', name: 'General Expenses', code: 'EXP-GEN', status: 'ACTIVE', expenseWithSupplier: false, defaultGstRate: 0 }];
  }, [masterCategories]);

  // 2. Fetch Verified Active Suppliers
  const { data: suppliers = [], refetch: refetchSuppliers } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      const response = await api.get('/parties/suppliers');
      return Array.isArray(response.data) ? response.data : [];
    }
  });

  // Determine Interstate based on company GSTIN vs Supplier GSTIN
  const isInterStateForSupplier = useCallback((supplier) => {
    if (!supplier?.gstin) return false;
    const suppPrefix = supplier.gstin.trim().slice(0, 2);
    const compGstin = storeCompany?.companyGstin || '';
    const compPrefix = compGstin ? compGstin.trim().slice(0, 2) : '33'; // Default 33 = Tamil Nadu
    return suppPrefix !== compPrefix;
  }, [storeCompany]);

  // Helper to map category to color badge
  const getCategoryMeta = useCallback((catNameOrId) => {
    if (!catNameOrId) return { label: 'General', color: '#64748b', bg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700' };

    const found = masterCategories.find(c => c.id === catNameOrId || c.name === catNameOrId || c.code === catNameOrId);
    const name = found ? found.name : catNameOrId;

    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = (hash << 5) - hash + name.charCodeAt(i);
      hash |= 0;
    }
    const paletteIdx = Math.abs(hash) % PALETTE.length;
    return {
      label: name,
      code: found?.code,
      id: found?.id,
      expenseWithSupplier: Boolean(found?.expenseWithSupplier),
      defaultGstRate: found?.defaultGstRate,
      hsnSacCode: found?.hsnSacCode,
      ...PALETTE[paletteIdx]
    };
  }, [masterCategories]);

  // Batch Rows State
  const rowCounterRef = useRef(1);
  const getInitialBatchRow = useCallback((idOffset = 1) => {
    const defaultCat = activeMasterCategories[0] || null;
    const withSupplier = Boolean(defaultCat?.expenseWithSupplier);
    const defaultGst = defaultCat?.defaultGstRate != null ? Number(defaultCat.defaultGstRate) : (withSupplier ? 18 : 0);

    return {
      id: `row_${Date.now()}_${rowCounterRef.current++}_${idOffset}`,
      isExisting: false,
      existingId: null,
      expenseNumber: '',
      date: new Date().toISOString().split('T')[0],
      categoryId: defaultCat?.id || '',
      category: defaultCat?.name || 'Office Supplies',
      title: '',
      isSupplierExpense: withSupplier,
      selectedSupplier: null,
      supplierId: '',
      supplierName: '',
      supplierGstin: '',
      invoiceNo: '',
      invoiceDate: new Date().toISOString().split('T')[0],
      taxableAmount: '',
      gstPercentage: defaultGst,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalAmount: '',
      isInterState: false,
      hsnSacCode: defaultCat?.hsnSacCode || '',
      notes: '',
      attachments: [],
      ...createDefaultChargesAndPayment()
    };
  }, [activeMasterCategories]);

  const [batchRows, setBatchRows] = useState(() =>
    [1, 2, 3].map((num) => ({
      id: `row_${num}`,
      isExisting: false,
      existingId: null,
      expenseNumber: '',
      date: new Date().toISOString().split('T')[0],
      categoryId: '',
      category: 'Office Supplies',
      title: '',
      isSupplierExpense: false,
      selectedSupplier: null,
      supplierId: '',
      supplierName: '',
      supplierGstin: '',
      invoiceNo: '',
      invoiceDate: new Date().toISOString().split('T')[0],
      taxableAmount: '',
      gstPercentage: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalAmount: '',
      isInterState: false,
      hsnSacCode: '',
      notes: '',
      attachments: [],
      ...createDefaultChargesAndPayment()
    }))
  );

  // React Hook Form for Single Edit Record
  const {
    register: registerEdit,
    handleSubmit: handleSubmitEdit,
    reset: resetEdit,
    control: controlEdit,
    setValue: setValueEdit,
    watch: watchEdit,
    formState: { errors: editErrors }
  } = useForm({
    defaultValues: {
      date: new Date().toISOString().split('T')[0],
      categoryId: '',
      category: '',
      title: '',
      isSupplierExpense: false,
      supplierId: '',
      supplierName: '',
      supplierGstin: '',
      invoiceNo: '',
      invoiceDate: '',
      taxableAmount: '',
      gstPercentage: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalAmount: '',
      isInterState: false,
      hsnSacCode: '',
      notes: ''
    }
  });

  const editIsSupplierExpense = watchEdit('isSupplierExpense');
  const editSupplierId = watchEdit('supplierId');
  const editTaxableAmount = watchEdit('taxableAmount');
  const editGstPercentage = watchEdit('gstPercentage');
  const editIsInterState = watchEdit('isInterState');
  const editTitle = watchEdit('title');

  // Calculate Start & End Date based on Preset
  const { computedStartDate, computedEndDate } = useMemo(() => {
    const now = new Date();
    let start = '';
    let end = '';

    if (datePreset === 'TODAY') {
      const todayStr = now.toISOString().split('T')[0];
      start = todayStr;
      end = todayStr;
    } else if (datePreset === 'THIS_WEEK') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(now);
      monday.setDate(diff);
      start = monday.toISOString().split('T')[0];
      end = new Date().toISOString().split('T')[0];
    } else if (datePreset === 'THIS_MONTH') {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      start = firstDay.toISOString().split('T')[0];
      end = new Date().toISOString().split('T')[0];
    } else if (datePreset === 'THIS_QUARTER') {
      const currentQuarter = Math.floor(now.getMonth() / 3);
      const startQuarter = new Date(now.getFullYear(), currentQuarter * 3, 1);
      start = startQuarter.toISOString().split('T')[0];
      end = new Date().toISOString().split('T')[0];
    } else if (datePreset === 'CUSTOM') {
      start = customStartDate;
      end = customEndDate;
    }

    return { computedStartDate: start, computedEndDate: end };
  }, [datePreset, customStartDate, customEndDate]);

  // Query: Expenses List
  const { data: expenses = [], isLoading: isListLoading, refetch: refetchExpenses, isFetching } = useQuery({
    queryKey: ['expenses', searchTerm, selectedCategories, computedStartDate, computedEndDate],
    queryFn: async () => {
      const params = {};
      if (searchTerm.trim()) params.search = searchTerm.trim();
      if (selectedCategories.length > 0) params.categories = selectedCategories.join(',');
      if (computedStartDate) params.startDate = computedStartDate;
      if (computedEndDate) params.endDate = computedEndDate;

      const response = await api.get('/finance/expenses', { params });
      return response.data || [];
    }
  });

  // Query: Expenses Summary Stats
  const { data: summary, isLoading: isSummaryLoading, refetch: refetchSummary } = useQuery({
    queryKey: ['expenses-summary'],
    queryFn: async () => {
      const response = await api.get('/finance/expenses/summary');
      return response.data || { total: 0, monthly: 0, categoryBreakdown: [], recent: [] };
    }
  });

  // Mutations
  const bulkCreateMutation = useMutation({
    mutationFn: async (expensesList) => {
      const response = await api.post('/finance/expenses/bulk', { expenses: expensesList });
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['expenses-summary'] });
      queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      queryClient.invalidateQueries({ queryKey: ['expense-next-number'] });
      showCustomToast(
        'Expenses Saved!',
        `Successfully recorded ${data.count || data.expenses?.length || 1} expense(s).`,
        'success'
      );
      handleCloseMultiModal();
    },
    onError: (err) => {
      showCustomToast('Save Failed', err.response?.data?.error || err.message || 'Failed to save expenses.', 'error');
    }
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }) => {
      const response = await api.put(`/finance/expenses/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['expenses-summary'] });
      queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      queryClient.invalidateQueries({ queryKey: ['expense-next-number'] });
      showCustomToast('Expense Updated!', 'The expense entry has been updated.', 'success');
      setEditingExpense(null);
    },
    onError: (err) => {
      showCustomToast('Update Failed', err.response?.data?.error || err.message || 'Failed to update expense.', 'error');
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      await api.delete(`/finance/expenses/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['expenses-summary'] });
      queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      showCustomToast('Expense Deleted!', 'Expense record permanently removed from server storage.', 'success');
      setSelectedExpenseIds(prev => prev.filter(item => item !== deleteMutation.variables));
    },
    onError: (err) => {
      showCustomToast('Delete Failed', err.response?.data?.error || err.message || 'Failed to delete expense.', 'error');
    }
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids) => {
      const response = await api.post('/finance/expenses/bulk-delete', { ids });
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['expenses-summary'] });
      queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      showCustomToast('Bulk Delete Complete', `${data.count} expenses removed successfully.`, 'success');
      setSelectedExpenseIds([]);
    },
    onError: (err) => {
      showCustomToast('Bulk Delete Failed', err.response?.data?.error || err.message || 'Failed to delete selected expenses.', 'error');
    }
  });

  // Handlers for Multi-Entry Grid (Per-Expense Charges, Summary & Payment)
  const handleOpenMultiModal = () => {
    setEditingExpense(null);
    refetchNextNumber();
    setBatchRows([
      getInitialBatchRow(1),
      getInitialBatchRow(2),
      getInitialBatchRow(3)
    ]);
    setActiveBatchRowIdx(0);
    setIsMultiModalOpen(true);
  };

  const handleCloseMultiModal = () => {
    setIsMultiModalOpen(false);
    setEditingExpense(null);
  };

  const handleAddBatchRow = () => {
    setBatchRows(prev => {
      const next = [...prev, getInitialBatchRow(prev.length + 1)];
      setActiveBatchRowIdx(next.length - 1);
      return next;
    });
  };

  const handleAddMultipleBatchRows = (count = 3) => {
    setBatchRows(prev => {
      const newItems = [];
      for (let i = 1; i <= count; i++) {
        newItems.push(getInitialBatchRow(prev.length + i));
      }
      return [...prev, ...newItems];
    });
  };

  const handleDuplicateBatchRow = (idx) => {
    const sourceRow = batchRows[idx];
    const hadFiles = Boolean(sourceRow?.attachments?.length || sourceRow?.paymentImage);
    setBatchRows(prev => {
      const target = prev[idx];
      if (!target) return prev;
      const duplicated = {
        ...target,
        id: `row_${Date.now()}_${rowCounterRef.current++}`,
        isExisting: false,
        existingId: null,
        expenseNumber: '',
        attachments: [],
        paymentImage: null
      };
      const copy = [...prev];
      copy.splice(idx + 1, 0, duplicated);
      return copy;
    });
    setActiveBatchRowIdx(idx + 1);
    if (hadFiles) {
      showCustomToast(
        'Row Duplicated',
        'Created a new row copy. Attachments/payment proof were cleared so files stay linked to the original row.',
        'info'
      );
    }
  };

  const handleRemoveBatchRow = (idx) => {
    setBatchRows(prev => {
      if (prev.length <= 1) {
        setActiveBatchRowIdx(0);
        return [getInitialBatchRow(1)];
      }
      const next = prev.filter((_, i) => i !== idx);
      setActiveBatchRowIdx(curr => {
        if (curr > idx) return curr - 1;
        return Math.min(curr, next.length - 1);
      });
      return next;
    });
  };

  // Update a field in a specific batch row with automatic per-row financial & tax recalculation
  const handleUpdateBatchRow = useCallback((idx, field, value) => {
    setBatchRows(prev => {
      if (!prev[idx]) return prev;
      const copy = [...prev];
      const target = { ...copy[idx] };

      if (field === 'categorySelect') {
        const selectedMaster = activeMasterCategories.find(c => c.id === value || c.name === value);
        target.categoryId = selectedMaster ? selectedMaster.id : '';
        target.category = selectedMaster ? selectedMaster.name : value;

        if (selectedMaster?.expenseWithSupplier) {
          target.isSupplierExpense = true;
          if (selectedMaster.defaultGstRate != null) {
            target.gstPercentage = Number(selectedMaster.defaultGstRate);
          }
          if (selectedMaster.hsnSacCode) {
            target.hsnSacCode = selectedMaster.hsnSacCode;
          }
        }
      } else if (field === 'supplierSelect') {
        target.selectedSupplier = value;
        target.supplierId = value?.id || '';
        target.supplierName = value?.name || '';
        target.supplierGstin = value?.gstin || '';
        target.isInterState = isInterStateForSupplier(value);
      } else if (field === 'title') {
        target.title = typeof value === 'string' ? value.toUpperCase() : value;
      } else {
        target[field] = value;
      }

      const fin = computeExpenseFinancials(target, idx);
      target.cgstAmount = fin.cgstAmount;
      target.sgstAmount = fin.sgstAmount;
      target.igstAmount = fin.igstAmount;
      target.totalAmount = fin.grandTotal;

      const isPaymentOnlyField =
        field === 'paymentStatus' ||
        field === 'paidAmount' ||
        field === 'paymentMode' ||
        field === 'paymentRef' ||
        field === 'paymentImage' ||
        field === 'paymentNotes';

      // Keep paidAmount synced automatically when financial inputs change on a PAID row
      if (!isPaymentOnlyField && (target.paymentStatus || 'PAID') === 'PAID') {
        target.paidAmount = String(fin.grandTotal);
      }

      copy[idx] = target;
      return copy;
    });
  }, [activeMasterCategories, isInterStateForSupplier]);

  const safeActiveRowIdx = Math.min(activeBatchRowIdx, Math.max(0, batchRows.length - 1));
  const activeBatchRow = batchRows[safeActiveRowIdx] || batchRows[0];

  const handleUpdateActiveRowField = useCallback((field, value) => {
    handleUpdateBatchRow(safeActiveRowIdx, field, value);
  }, [safeActiveRowIdx, handleUpdateBatchRow]);

  const handleFocusRowSection = (idx, section = 'charges') => {
    setActiveBatchRowIdx(idx);
    const ref = section === 'payment' ? paymentSectionRef : chargesSectionRef;
    requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleCopyChargesToAllRows = () => {
    const src = batchRows[safeActiveRowIdx];
    if (!src) return;
    setBatchRows(prev =>
      prev.map((r, i) => {
        const merged = {
          ...r,
          discountAmount: src.discountAmount,
          shippingAmount: src.shippingAmount,
          shippingGstApplicable: src.shippingGstApplicable,
          shippingGstRate: src.shippingGstRate,
          packingAmount: src.packingAmount,
          packingGstApplicable: src.packingGstApplicable,
          packingGstRate: src.packingGstRate,
          loadingAmount: src.loadingAmount,
          loadingGstApplicable: src.loadingGstApplicable,
          loadingGstRate: src.loadingGstRate,
          otherCharges: src.otherCharges,
          otherChargesLabel: src.otherChargesLabel,
          otherChargesGstApplicable: src.otherChargesGstApplicable,
          otherChargesGstRate: src.otherChargesGstRate,
          remarks: src.remarks
        };
        const fin = computeExpenseFinancials(merged, i);
        return {
          ...merged,
          cgstAmount: fin.cgstAmount,
          sgstAmount: fin.sgstAmount,
          igstAmount: fin.igstAmount,
          totalAmount: fin.grandTotal,
          paidAmount: (merged.paymentStatus || 'PAID') === 'PAID' ? String(fin.grandTotal) : merged.paidAmount
        };
      })
    );
    showCustomToast('Charges Copied', `Copied Row #${safeActiveRowIdx + 1} charges to all ${batchRows.length} rows.`, 'success');
  };

  const handleCopyPaymentToAllRows = () => {
    const src = batchRows[safeActiveRowIdx];
    if (!src) return;
    setBatchRows(prev =>
      prev.map((r, i) => {
        const fin = computeExpenseFinancials(r, i);
        const status = src.paymentStatus || 'PAID';
        const nextPaid = status === 'PAID'
          ? String(fin.grandTotal)
          : status === 'UNPAID'
          ? '0'
          : src.paidAmount;
        return {
          ...r,
          paymentMode: src.paymentMode,
          paymentStatus: status,
          paidAmount: nextPaid,
          paymentRef: src.paymentRef,
          paymentImage: src.paymentImage,
          paymentNotes: src.paymentNotes
        };
      })
    );
    showCustomToast('Payment Mode Copied', `Applied Row #${safeActiveRowIdx + 1} payment details to all ${batchRows.length} rows.`, 'success');
  };

  // Per-row & Aggregate Summaries
  const rowSummaries = useMemo(
    () => batchRows.map((row, i) => computeExpenseFinancials(row, i)),
    [batchRows]
  );

  const activeRowSummary = rowSummaries[safeActiveRowIdx] || computeExpenseFinancials(activeBatchRow, safeActiveRowIdx);

  const batchSummary = useMemo(() => {
    let validCount = 0;
    let existingValidCount = 0;
    let newValidCount = 0;
    let existingTotal = 0;
    let grandTotal = 0;
    let totalPaid = 0;
    let totalDue = 0;

    batchRows.forEach((row, i) => {
      const taxable = parseFloat(row.taxableAmount) || 0;
      const isTitleFilled = Boolean(row.title && row.title.trim().length > 0);
      const isCatValid = Boolean(row.category || row.categoryId);
      const isDateValid = Boolean(row.date);
      if (taxable > 0 && isTitleFilled && isCatValid && isDateValid) {
        validCount++;
        const fin = rowSummaries[i] || computeExpenseFinancials(row, i);
        grandTotal += fin.grandTotal;
        totalPaid += fin.paidAmountNum;
        totalDue += fin.balanceDue;
        if (editingExpense && row.isExisting && row.existingId === editingExpense.id) {
          existingValidCount++;
          existingTotal += fin.grandTotal;
        } else {
          newValidCount++;
        }
      }
    });

    return { validCount, existingValidCount, newValidCount, existingTotal, grandTotal, totalPaid, totalDue };
  }, [batchRows, rowSummaries, editingExpense]);

  // Save Batch Expenses to Database (Supports Create Multi, Edit Single, and Edit + Add/Duplicate New Rows)
  const handleSaveBatchExpenses = async () => {
    const isRowValid = (row) => {
      const isTitleFilled = Boolean(row.title && row.title.trim().length > 0);
      const isCatValid = Boolean(row.category || row.categoryId);
      const numTaxable = parseFloat(row.taxableAmount);
      return isTitleFilled && isCatValid && !isNaN(numTaxable) && numTaxable > 0 && Boolean(row.date);
    };

    const isRowPartiallyFilled = (row) => {
      const hasTitle = Boolean(row.title && row.title.trim().length > 0);
      const numTaxable = parseFloat(row.taxableAmount);
      const hasAmount = !isNaN(numTaxable) && numTaxable > 0;
      return hasTitle || hasAmount;
    };

    const invalidFilledRowNumbers = [];
    const validEntries = [];

    batchRows.forEach((row, idx) => {
      if (isRowValid(row)) {
        const fin = computeExpenseFinancials(row, idx);
        const combinedNotes = [row.notes, row.remarks]
          .map(s => (typeof s === 'string' ? s.trim() : ''))
          .filter(Boolean)
          .join(' | ') || null;

        const isExistingRow = Boolean(editingExpense && row.isExisting && row.existingId === editingExpense.id);

        validEntries.push({
          isExistingRow,
          data: {
            date: row.date,
            categoryId: row.categoryId || undefined,
            category: row.category,
            title: (row.title || '').trim().toUpperCase(),
            amount: fin.grandTotal,
            taxableAmount: fin.taxable,
            isSupplierExpense: Boolean(row.isSupplierExpense),
            supplierId: row.supplierId || row.selectedSupplier?.id || null,
            supplierName: row.supplierName || row.selectedSupplier?.name || null,
            supplierGstin: row.supplierGstin || row.selectedSupplier?.gstin || null,
            invoiceNo: row.invoiceNo ? row.invoiceNo.trim() : null,
            invoiceDate: row.invoiceDate ? row.invoiceDate : null,
            gstPercentage: fin.gstRate,
            cgstAmount: fin.cgstAmount,
            sgstAmount: fin.sgstAmount,
            igstAmount: fin.igstAmount,
            totalAmount: fin.grandTotal,
            isInterState: fin.isInterState,
            hsnSacCode: row.hsnSacCode ? row.hsnSacCode.trim() : null,
            notes: combinedNotes,
            attachments: row.attachments && row.attachments.length > 0 ? row.attachments : (isExistingRow ? [] : undefined),
            // Per-Row Payment & Settlement Details
            paymentMode: fin.paymentMode,
            paymentStatus: fin.paymentStatus,
            paidAmount: fin.paidAmountNum,
            paymentRef: row.paymentRef ? String(row.paymentRef).trim() : null,
            paymentImage: row.paymentImage || null,
            paymentNotes: row.paymentNotes ? String(row.paymentNotes).trim() : null,
            // Per-Row Individual Charges & Tax Rates
            shippingAmount: fin.shipping,
            shippingGstApplicable: Boolean(row.shippingGstApplicable),
            shippingGstRate: fin.shippingGstRate,
            packingAmount: fin.packing,
            packingGstApplicable: Boolean(row.packingGstApplicable),
            packingGstRate: fin.packingGstRate,
            loadingAmount: fin.loading,
            loadingGstApplicable: Boolean(row.loadingGstApplicable),
            loadingGstRate: fin.loadingGstRate,
            otherCharges: fin.otherCharges,
            otherChargesLabel: row.otherChargesLabel ? String(row.otherChargesLabel).trim() : null,
            otherChargesGstApplicable: Boolean(row.otherChargesGstApplicable),
            otherChargesGstRate: fin.otherChargesGstRate,
            discountAmount: fin.discount,
            roundOff: fin.roundOff
          }
        });
      } else if (isRowPartiallyFilled(row)) {
        invalidFilledRowNumbers.push(`#${idx + 1}`);
      }
    });

    if (invalidFilledRowNumbers.length > 0) {
      showCustomToast(
        'Incomplete Row(s)',
        `Row ${invalidFilledRowNumbers.join(', ')} is missing required fields (Date, Category, Title, or Taxable Amount > 0).`,
        'error'
      );
      return;
    }

    if (validEntries.length === 0) {
      showCustomToast('Validation Warning', 'Please fill in required fields (Date, Category, Title, Taxable Amount > 0).', 'error');
      return;
    }

    if (editingExpense) {
      const existingEntry = validEntries.find(e => e.isExistingRow);
      const newEntries = validEntries.filter(e => !e.isExistingRow);

      if (newEntries.length === 0 && existingEntry) {
        updateMutation.mutate(
          { id: editingExpense.id, data: existingEntry.data },
          { onSuccess: () => handleCloseMultiModal() }
        );
        return;
      }

      setIsSavingMixed(true);
      let updatedOriginal = false;
      try {
        if (existingEntry) {
          await api.put(`/finance/expenses/${editingExpense.id}`, existingEntry.data);
          updatedOriginal = true;
        }
        const bulkRes = await api.post('/finance/expenses/bulk', {
          expenses: newEntries.map(e => e.data)
        });
        const createdCount = bulkRes.data?.count || bulkRes.data?.expenses?.length || newEntries.length;

        queryClient.invalidateQueries({ queryKey: ['expenses'] });
        queryClient.invalidateQueries({ queryKey: ['expenses-summary'] });
        queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
        queryClient.invalidateQueries({ queryKey: ['expense-next-number'] });

        showCustomToast(
          updatedOriginal ? 'Updated & Added!' : 'Expenses Saved!',
          updatedOriginal
            ? `Updated ${editingExpense.expenseNumber || 'expense'} and created ${createdCount} new expense(s).`
            : `Successfully recorded ${createdCount} new expense(s).`,
          'success'
        );
        handleCloseMultiModal();
      } catch (err) {
        if (updatedOriginal) {
          queryClient.invalidateQueries({ queryKey: ['expenses'] });
          queryClient.invalidateQueries({ queryKey: ['expenses-summary'] });
          queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
          queryClient.invalidateQueries({ queryKey: ['expense-next-number'] });
        }
        showCustomToast(
          updatedOriginal ? 'Partial Save' : 'Save Failed',
          updatedOriginal
            ? `Original expense updated, but adding new row(s) failed: ${err.response?.data?.error || err.message}`
            : (err.response?.data?.error || err.message || 'Failed to save expenses.'),
          'error'
        );
      } finally {
        setIsSavingMixed(false);
      }
    } else {
      bulkCreateMutation.mutate(validEntries.map(e => e.data));
    }
  };

  // Upload Attachments for Row
  const handleUploadRowAttachments = async (e, rowIdx) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    setIsUploadingAttachments(true);
    try {
      const formData = new FormData();
      files.forEach(f => formData.append('files', f));

      const res = await api.post('/finance/expenses/upload-attachments', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data?.success && res.data?.files) {
        setBatchRows(prev => {
          const copy = [...prev];
          const row = { ...copy[rowIdx] };
          row.attachments = [...(row.attachments || []), ...res.data.files];
          copy[rowIdx] = row;
          return copy;
        });
        showCustomToast('File Uploaded', `${res.data.files.length} attachment(s) uploaded successfully.`, 'success');
      }
    } catch (err) {
      showCustomToast('Upload Failed', err.response?.data?.error || 'Failed to upload attachments.', 'error');
    } finally {
      setIsUploadingAttachments(false);
      if (e.target) e.target.value = '';
    }
  };

  // Remove Attachment from Row
  const handleRemoveRowAttachment = async (rowIdx, fileObj) => {
    try {
      if (fileObj.url) {
        await api.delete('/finance/expenses/attachments', { data: { url: fileObj.url, fileId: fileObj.id } });
      }
      setBatchRows(prev => {
        const copy = [...prev];
        const row = { ...copy[rowIdx] };
        row.attachments = (row.attachments || []).filter(it => it.id !== fileObj.id && it.url !== fileObj.url);
        copy[rowIdx] = row;
        return copy;
      });
      showCustomToast('Attachment Removed', 'File deleted from server storage.', 'success');
    } catch (err) {
      console.warn('Failed to delete attachment from server:', err);
    }
  };

  // Live Financial Summary for Single Edit Record
  const editFinancialSummary = useMemo(
    () =>
      computeExpenseFinancials({
        id: editingExpense?.id || 'edit',
        title: editTitle || editingExpense?.title || '',
        isSupplierExpense: editIsSupplierExpense,
        isInterState: editIsInterState,
        taxableAmount: editTaxableAmount,
        gstPercentage: editGstPercentage,
        ...editChargesPayment
      }),
    [
      editingExpense?.id,
      editingExpense?.title,
      editTitle,
      editIsSupplierExpense,
      editIsInterState,
      editTaxableAmount,
      editGstPercentage,
      editChargesPayment
    ]
  );

  const handleUpdateEditExtraField = useCallback((field, value) => {
    setEditChargesPayment(prev => ({ ...prev, [field]: value }));
  }, []);

  // Open Edit Modal - Redirects & Loads Exact Expense Details into Create/Batch Grid
  const handleOpenEditModal = (expense) => {
    setEditingExpense(expense);

    const isSupplier = Boolean(expense.isSupplierExpense || expense.supplierId || expense.supplierName);
    const foundSupplier = suppliers.find(s => s.id === expense.supplierId) || (expense.supplierName ? {
      id: expense.supplierId || '',
      name: expense.supplierName,
      gstin: expense.supplierGstin || ''
    } : null);

    const editRow = {
      id: expense.id,
      isExisting: true,
      existingId: expense.id,
      expenseNumber: expense.expenseNumber || '',
      date: expense.date ? new Date(expense.date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      categoryId: expense.categoryId || activeMasterCategories.find(c => c.name === expense.category)?.id || '',
      category: expense.category || 'Office Supplies',
      title: (expense.title || '').toUpperCase(),
      isSupplierExpense: isSupplier,
      selectedSupplier: foundSupplier,
      supplierId: expense.supplierId || '',
      supplierName: expense.supplierName || '',
      supplierGstin: expense.supplierGstin || '',
      invoiceNo: expense.invoiceNo || '',
      invoiceDate: expense.invoiceDate ? new Date(expense.invoiceDate).toISOString().split('T')[0] : '',
      taxableAmount: expense.taxableAmount != null ? String(expense.taxableAmount) : String(expense.amount || '0'),
      gstPercentage: expense.gstPercentage != null ? Number(expense.gstPercentage) : 18,
      cgstAmount: expense.cgstAmount || 0,
      sgstAmount: expense.sgstAmount || 0,
      igstAmount: expense.igstAmount || 0,
      totalAmount: expense.totalAmount || expense.amount || 0,
      isInterState: Boolean(expense.isInterState),
      hsnSacCode: expense.hsnSacCode || '',
      notes: expense.notes || '',
      remarks: expense.remarks || '',
      attachments: Array.isArray(expense.attachments) ? [...expense.attachments] : [],
      discountAmount: expense.discountAmount != null ? String(Number(expense.discountAmount)) : '0',
      shippingAmount: expense.shippingAmount != null ? String(Number(expense.shippingAmount)) : '0',
      shippingGstApplicable: Boolean(expense.shippingGstApplicable),
      shippingGstRate: expense.shippingGstRate != null ? Number(expense.shippingGstRate) : 18,
      packingAmount: expense.packingAmount != null ? String(Number(expense.packingAmount)) : '0',
      packingGstApplicable: Boolean(expense.packingGstApplicable),
      packingGstRate: expense.packingGstRate != null ? Number(expense.packingGstRate) : 18,
      loadingAmount: expense.loadingAmount != null ? String(Number(expense.loadingAmount)) : '0',
      loadingGstApplicable: Boolean(expense.loadingGstApplicable),
      loadingGstRate: expense.loadingGstRate != null ? Number(expense.loadingGstRate) : 18,
      otherCharges: expense.otherCharges != null ? String(Number(expense.otherCharges)) : '0',
      otherChargesLabel: expense.otherChargesLabel || 'Other Charges',
      otherChargesGstApplicable: Boolean(expense.otherChargesGstApplicable),
      otherChargesGstRate: expense.otherChargesGstRate != null ? Number(expense.otherChargesGstRate) : 18,
      paymentStatus: expense.paymentStatus || 'PAID',
      paidAmount: String(expense.paidAmount != null ? expense.paidAmount : (expense.paymentStatus === 'UNPAID' ? 0 : (expense.totalAmount || expense.amount || 0))),
      paymentMode: expense.paymentMode || 'CASH',
      paymentRef: expense.paymentRef || '',
      paymentImage: expense.paymentImage || null,
      paymentNotes: expense.paymentNotes || ''
    };

    setBatchRows([editRow]);
    setActiveBatchRowIdx(0);
    setIsMultiModalOpen(true);
  };

  // Delete Single Expense
  const handleDeleteSingle = (id, title) => {
    const isDark = document.documentElement.classList.contains('dark');
    Swal.fire({
      title: `<span class="text-sm font-bold text-slate-900 dark:text-white">Delete Expense Record?</span>`,
      html: `<div class="text-xs text-slate-600 dark:text-slate-400 mt-1">Delete "${title}"? All associated files in server storage will be permanently wiped.</div>`,
      icon: 'warning',
      iconColor: '#ef4444',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, Delete',
      cancelButtonText: 'Cancel',
      reverseButtons: true,
      background: isDark ? '#0f172a' : '#ffffff',
      color: isDark ? '#f8fafc' : '#0f172a',
      customClass: {
        popup: 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5'
      }
    }).then((result) => {
      if (result.isConfirmed) {
        deleteMutation.mutate(id);
      }
    });
  };

  // Bulk Delete
  const handleBulkDelete = () => {
    if (selectedExpenseIds.length === 0) return;
    const isDark = document.documentElement.classList.contains('dark');
    Swal.fire({
      title: `<span class="text-sm font-bold text-slate-900 dark:text-white">Delete ${selectedExpenseIds.length} Expenses?</span>`,
      text: 'All selected expenses and their uploaded receipts/attachments will be permanently removed.',
      icon: 'warning',
      iconColor: '#ef4444',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: `Yes, Delete All (${selectedExpenseIds.length})`,
      cancelButtonText: 'Cancel',
      reverseButtons: true,
      background: isDark ? '#0f172a' : '#ffffff',
      color: isDark ? '#f8fafc' : '#0f172a',
      customClass: {
        popup: 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5'
      }
    }).then((result) => {
      if (result.isConfirmed) {
        bulkDeleteMutation.mutate(selectedExpenseIds);
      }
    });
  };

  // Dynamic Supplier options present in loaded expenses
  const supplierFilterOptions = useMemo(() => {
    const names = new Set();
    expenses.forEach(exp => {
      if (exp.supplierName) names.add(exp.supplierName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [expenses]);

  // Dynamic Payment Modes present or configured
  const paymentModeFilterOptions = useMemo(() => {
    const ids = new Set(PAYMENT_MODES.map(m => m.id));
    expenses.forEach(exp => {
      if (exp.paymentMode) ids.add(exp.paymentMode);
    });
    return Array.from(ids);
  }, [expenses]);

  // Apply Client-Side Table Filters on top of API-filtered expenses
  const filteredExpenses = useMemo(() => {
    const minVal = minAmount !== '' ? parseFloat(minAmount) : null;
    const maxVal = maxAmount !== '' ? parseFloat(maxAmount) : null;

    return expenses.filter(exp => {
      const status = exp.paymentStatus || 'PAID';
      if (paymentStatusFilter === 'DUE') {
        const totalAmt = Number(exp.totalAmount || exp.amount || 0);
        const paidVal = exp.paidAmount != null
          ? Number(exp.paidAmount)
          : (status === 'PAID' ? totalAmt : 0);
        const hasDue = Math.max(0, totalAmt - paidVal) > 0 || status === 'UNPAID' || status === 'PARTIALLY_PAID';
        if (!hasDue) return false;
      } else if (paymentStatusFilter !== 'ALL' && status !== paymentStatusFilter) {
        return false;
      }

      const isSupp = Boolean(exp.isSupplierExpense || exp.supplierId || exp.supplierName);
      if (expenseTypeFilter === 'SUPPLIER' && !isSupp) return false;
      if (expenseTypeFilter === 'INTERNAL' && isSupp) return false;

      const mode = exp.paymentMode || 'CASH';
      if (paymentModeFilter !== 'ALL' && mode !== paymentModeFilter) return false;

      if (supplierFilter !== 'ALL' && (exp.supplierName || '') !== supplierFilter) return false;

      const gstPct = Number(exp.gstPercentage || 0);
      const totalGst = Number(exp.cgstAmount || 0) + Number(exp.sgstAmount || 0) + Number(exp.igstAmount || 0);
      const hasGst = gstPct > 0 || totalGst > 0;
      if (gstTypeFilter === 'WITH_GST' && !hasGst) return false;
      if (gstTypeFilter === 'ZERO_GST' && hasGst) return false;
      if (gstTypeFilter === 'INTRASTATE' && (!hasGst || exp.isInterState)) return false;
      if (gstTypeFilter === 'INTERSTATE' && (!hasGst || !exp.isInterState)) return false;

      const totalAmt = Number(exp.totalAmount || exp.amount || 0);
      if (minVal !== null && !Number.isNaN(minVal) && totalAmt < minVal) return false;
      if (maxVal !== null && !Number.isNaN(maxVal) && totalAmt > maxVal) return false;

      return true;
    });
  }, [
    expenses,
    paymentStatusFilter,
    expenseTypeFilter,
    paymentModeFilter,
    gstTypeFilter,
    supplierFilter,
    minAmount,
    maxAmount
  ]);

  const advancedFilterCount = useMemo(() => {
    let count = 0;
    if (paymentStatusFilter !== 'ALL') count++;
    if (expenseTypeFilter !== 'ALL') count++;
    if (paymentModeFilter !== 'ALL') count++;
    if (gstTypeFilter !== 'ALL') count++;
    if (supplierFilter !== 'ALL') count++;
    if (minAmount !== '') count++;
    if (maxAmount !== '') count++;
    return count;
  }, [paymentStatusFilter, expenseTypeFilter, paymentModeFilter, gstTypeFilter, supplierFilter, minAmount, maxAmount]);

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
    selectedCategories.length > 0 ||
    datePreset !== 'ALL' ||
    advancedFilterCount > 0
  );

  const resetAllFilters = () => {
    setSearchTerm('');
    setSelectedCategories([]);
    setDatePreset('ALL');
    setCustomStartDate('');
    setCustomEndDate('');
    setPaymentStatusFilter('ALL');
    setExpenseTypeFilter('ALL');
    setPaymentModeFilter('ALL');
    setGstTypeFilter('ALL');
    setSupplierFilter('ALL');
    setMinAmount('');
    setMaxAmount('');
    setCurrentPage(1);
  };

  // Toggle selection scoped to visible filtered expenses
  const handleToggleSelectRow = (id) => {
    setSelectedExpenseIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filteredExpenses.map(exp => exp.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedExpenseIds.includes(id));
    if (allSelected) {
      setSelectedExpenseIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedExpenseIds(visibleIds);
    }
  };

  const handleQuickCategoryToggle = (rawCategory) => {
    if (!rawCategory) return;
    setSelectedCategories(prev =>
      prev.includes(rawCategory) ? prev.filter(c => c !== rawCategory) : [...prev, rawCategory]
    );
    setCurrentPage(1);
  };

  // Comprehensive Multi-Column Sorting
  const sortedExpenses = useMemo(() => {
    const list = [...filteredExpenses];
    const getGstTotal = (e) => Number(e.cgstAmount || 0) + Number(e.sgstAmount || 0) + Number(e.igstAmount || 0);
    const getPaidVal = (e) => {
      const totalExp = Number(e.totalAmount || e.amount || 0);
      const status = e.paymentStatus || 'PAID';
      return e.paidAmount != null ? Number(e.paidAmount) : (status === 'PAID' ? totalExp : 0);
    };
    const getChargesTotal = (e) => (
      Number(e.shippingAmount || 0) +
      Number(e.packingAmount || 0) +
      Number(e.loadingAmount || 0) +
      Number(e.otherCharges || 0) -
      Number(e.discountAmount || 0)
    );

    list.sort((a, b) =>
      compareExpensesByField(a, b, {
        sortBy,
        sortOrder,
        getGstTotal,
        getPaidVal,
        getChargesTotal,
      })
    );
    return list;
  }, [filteredExpenses, sortBy, sortOrder]);

  const getCategoryMetaRef = getCategoryMeta;
  const allExpenseAttachments = useMemo(
    () => collectExpenseAttachments(sortedExpenses, getCategoryMetaRef),
    [sortedExpenses, getCategoryMetaRef]
  );

  const hasAnyOptionalCol = optionalCols.taxable || optionalCols.gst || optionalCols.charges;

  const toggleAllOptionalCols = () => {
    const nextState = !hasAnyOptionalCol;
    setOptionalCols({ taxable: nextState, gst: nextState, charges: nextState });
  };

  const toggleSingleOptionalCol = (key) => {
    setOptionalCols(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const desktopTableColWidths = useMemo(() => {
    const weights = [
      { key: 'checkbox', w: 3 },
      { key: 'expDate', w: 9.5 },
      { key: 'category', w: 11 },
      { key: 'title', w: 17 },
      { key: 'supplier', w: 13.5 },
      ...(optionalCols.taxable ? [{ key: 'taxable', w: 7.5 }] : []),
      ...(optionalCols.gst ? [{ key: 'gst', w: 7.5 }] : []),
      ...(optionalCols.charges ? [{ key: 'charges', w: 8 }] : []),
      { key: 'total', w: 9.5 },
      { key: 'payment', w: 11.5 },
      { key: 'files', w: 5.5 },
      { key: 'actions', w: 7 },
    ];
    const sum = weights.reduce((acc, item) => acc + item.w, 0);
    return weights.map(item => `${((item.w / sum) * 100).toFixed(2)}%`);
  }, [optionalCols]);

  const handleSortToggle = (field) => {
    setCurrentPage(1);
    if (sortBy === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'title' || field === 'category' || field === 'supplierName' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (field) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400/80 shrink-0" />;
    }
    return sortOrder === 'asc'
      ? <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
      : <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />;
  };

  // Keep currentPage valid when filtered rows shrink
  const totalPages = Math.ceil(sortedExpenses.length / itemsPerPage) || 1;
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedExpenses = useMemo(() => {
    const start = (safeCurrentPage - 1) * itemsPerPage;
    return sortedExpenses.slice(start, start + itemsPerPage);
  }, [sortedExpenses, safeCurrentPage, itemsPerPage]);

  // Filter-Reactive KPIs & Chart Analytics (updates dynamically with ALL filters!)
  const filteredAnalytics = useMemo(() => {
    let totalSpend = 0;
    let taxableTotal = 0;
    let gstTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    let totalPaid = 0;
    let totalDue = 0;
    let totalDiscount = 0;
    let totalExtraCharges = 0;
    let supplierCount = 0;
    let internalCount = 0;

    const statusCounts = { ALL: filteredExpenses.length, PAID: 0, PARTIALLY_PAID: 0, UNPAID: 0 };
    const categoryMap = new Map();
    const modeMap = new Map();
    const trendMap = new Map();

    filteredExpenses.forEach((exp) => {
      const totalExp = Number(exp.totalAmount || exp.amount || 0);
      const taxable = Number(exp.taxableAmount || exp.amount || 0);
      const cgst = Number(exp.cgstAmount || 0);
      const sgst = Number(exp.sgstAmount || 0);
      const igst = Number(exp.igstAmount || 0);
      const gst = cgst + sgst + igst;
      const disc = Number(exp.discountAmount || 0);
      const extra = (
        Number(exp.shippingAmount || 0) +
        Number(exp.packingAmount || 0) +
        Number(exp.loadingAmount || 0) +
        Number(exp.otherCharges || 0)
      );

      const status = exp.paymentStatus || 'PAID';
      if (statusCounts[status] !== undefined) statusCounts[status]++;
      const paidVal = exp.paidAmount != null
        ? Number(exp.paidAmount)
        : (status === 'PAID' ? totalExp : 0);
      const dueVal = Math.max(0, totalExp - paidVal);

      const isSupp = Boolean(exp.isSupplierExpense || exp.supplierId || exp.supplierName);
      if (isSupp) supplierCount++;
      else internalCount++;

      totalSpend += totalExp;
      taxableTotal += taxable;
      gstTotal += gst;
      cgstTotal += cgst;
      sgstTotal += sgst;
      igstTotal += igst;
      totalPaid += paidVal;
      totalDue += dueVal;
      totalDiscount += disc;
      totalExtraCharges += extra;

      // Category aggregation
      const catKey = exp.category || 'General';
      const existingCat = categoryMap.get(catKey) || { rawCategory: catKey, amount: 0, count: 0, paid: 0, gst: 0 };
      existingCat.amount += totalExp;
      existingCat.count += 1;
      existingCat.paid += paidVal;
      existingCat.gst += gst;
      categoryMap.set(catKey, existingCat);

      // Payment Mode aggregation
      const modeId = exp.paymentMode || 'CASH';
      const existingMode = modeMap.get(modeId) || { modeId, amount: 0, count: 0 };
      existingMode.amount += totalExp;
      existingMode.count += 1;
      modeMap.set(modeId, existingMode);

      // Chronological Date Trend aggregation
      const d = exp.date ? new Date(exp.date) : null;
      if (d && !Number.isNaN(d.getTime())) {
        const dateKey = d.toISOString().split('T')[0];
        const existingDate = trendMap.get(dateKey) || {
          dateKey,
          dateLabel: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          amount: 0,
          taxable: 0,
          gst: 0,
          count: 0
        };
        existingDate.amount += totalExp;
        existingDate.taxable += taxable;
        existingDate.gst += gst;
        existingDate.count += 1;
        trendMap.set(dateKey, existingDate);
      }
    });

    const categoryBreakdown = Array.from(categoryMap.values())
      .map((item) => {
        const meta = getCategoryMeta(item.rawCategory);
        return {
          name: meta.label,
          rawCategory: item.rawCategory,
          code: meta.code || '',
          color: meta.color,
          bg: meta.bg,
          value: Number(item.amount.toFixed(2)),
          amount: Number(item.amount.toFixed(2)),
          count: item.count,
          gst: Number(item.gst.toFixed(2)),
          pct: totalSpend > 0 ? Math.round((item.amount / totalSpend) * 1000) / 10 : 0
        };
      })
      .sort((a, b) => b.amount - a.amount);

    const paymentModeBreakdown = Array.from(modeMap.values())
      .map((item, idx) => ({
        modeId: item.modeId,
        name: getPaymentModeShortLabel(item.modeId),
        value: Number(item.amount.toFixed(2)),
        amount: Number(item.amount.toFixed(2)),
        count: item.count,
        color: PALETTE[idx % PALETTE.length].color,
        pct: totalSpend > 0 ? Math.round((item.amount / totalSpend) * 1000) / 10 : 0
      }))
      .sort((a, b) => b.amount - a.amount);

    const spendTrend = Array.from(trendMap.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
      .map(d => ({
        ...d,
        amount: Number(d.amount.toFixed(2)),
        taxable: Number(d.taxable.toFixed(2)),
        gst: Number(d.gst.toFixed(2))
      }));

    return {
      totalSpend,
      taxableTotal,
      gstTotal,
      cgstTotal,
      sgstTotal,
      igstTotal,
      totalPaid,
      totalDue,
      totalDiscount,
      totalExtraCharges,
      supplierCount,
      internalCount,
      avgExpense: filteredExpenses.length > 0 ? totalSpend / filteredExpenses.length : 0,
      settlementPct: totalSpend > 0 ? Math.min(100, Math.round((totalPaid / totalSpend) * 100)) : 100,
      statusCounts,
      categoryBreakdown,
      paymentModeBreakdown,
      spendTrend
    };
  }, [filteredExpenses, getCategoryMeta]);

  const chartData = filteredAnalytics.categoryBreakdown;

  // Status counts computed prior to paymentStatusFilter so tabs retain accurate counts
  const quickStatusCounts = useMemo(() => {
    const minVal = minAmount !== '' ? parseFloat(minAmount) : null;
    const maxVal = maxAmount !== '' ? parseFloat(maxAmount) : null;
    const counts = { ALL: 0, PAID: 0, PARTIALLY_PAID: 0, UNPAID: 0, DUE: 0, SUPPLIER: 0, INTERNAL: 0 };

    expenses.forEach(exp => {
      const isSupp = Boolean(exp.isSupplierExpense || exp.supplierId || exp.supplierName);
      if (expenseTypeFilter === 'SUPPLIER' && !isSupp) return;
      if (expenseTypeFilter === 'INTERNAL' && isSupp) return;

      const mode = exp.paymentMode || 'CASH';
      if (paymentModeFilter !== 'ALL' && mode !== paymentModeFilter) return;
      if (supplierFilter !== 'ALL' && (exp.supplierName || '') !== supplierFilter) return;

      const gstPct = Number(exp.gstPercentage || 0);
      const totalGst = Number(exp.cgstAmount || 0) + Number(exp.sgstAmount || 0) + Number(exp.igstAmount || 0);
      const hasGst = gstPct > 0 || totalGst > 0;
      if (gstTypeFilter === 'WITH_GST' && !hasGst) return;
      if (gstTypeFilter === 'ZERO_GST' && hasGst) return;
      if (gstTypeFilter === 'INTRASTATE' && (!hasGst || exp.isInterState)) return;
      if (gstTypeFilter === 'INTERSTATE' && (!hasGst || !exp.isInterState)) return;

      const totalAmt = Number(exp.totalAmount || exp.amount || 0);
      if (minVal !== null && !Number.isNaN(minVal) && totalAmt < minVal) return;
      if (maxVal !== null && !Number.isNaN(maxVal) && totalAmt > maxVal) return;

      counts.ALL += 1;
      const st = exp.paymentStatus || 'PAID';
      if (counts[st] !== undefined) counts[st] += 1;
      const paidVal = exp.paidAmount != null ? Number(exp.paidAmount) : (st === 'PAID' ? totalAmt : 0);
      if (Math.max(0, totalAmt - paidVal) > 0 || st === 'UNPAID' || st === 'PARTIALLY_PAID') {
        counts.DUE += 1;
      }
      if (isSupp) counts.SUPPLIER += 1;
      else counts.INTERNAL += 1;
    });

    return counts;
  }, [expenses, expenseTypeFilter, paymentModeFilter, supplierFilter, gstTypeFilter, minAmount, maxAmount]);

  const pageTotals = useMemo(() => {
    return paginatedExpenses.reduce(
      (acc, exp) => {
        const totalExp = Number(exp.totalAmount || exp.amount || 0);
        const taxable = Number(exp.taxableAmount || exp.amount || 0);
        const gst = Number(exp.cgstAmount || 0) + Number(exp.sgstAmount || 0) + Number(exp.igstAmount || 0);
        const status = exp.paymentStatus || 'PAID';
        const paidVal = exp.paidAmount != null ? Number(exp.paidAmount) : (status === 'PAID' ? totalExp : 0);
        acc.taxable += taxable;
        acc.gst += gst;
        acc.total += totalExp;
        acc.paid += paidVal;
        acc.due += Math.max(0, totalExp - paidVal);
        return acc;
      },
      { taxable: 0, gst: 0, total: 0, paid: 0, due: 0 }
    );
  }, [paginatedExpenses]);

  const activeFilterSummaryLabel = useMemo(() => {
    if (!hasActiveFilters) return `All ${filteredExpenses.length} expenses`;
    return `${filteredExpenses.length} of ${expenses.length} loaded`;
  }, [hasActiveFilters, filteredExpenses.length, expenses.length]);

  return (
    <div className="w-full max-w-full overflow-x-hidden px-2 sm:px-3 py-2 space-y-2">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-500/20 flex items-center justify-center shrink-0">
            <DollarSign className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight truncate">
                Expenses
              </h1>
              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border ${
                hasActiveFilters
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}>
                <Sparkles className="w-2.5 h-2.5" />
                {activeFilterSummaryLabel}
              </span>
            </div>
            <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 truncate">
              Finance / Expense Ledger, GST Input Credit &amp; Cost Center Analytics
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowAnalytics(prev => !prev)}
            className={`h-7.5 px-2 rounded-lg border text-[11px] font-semibold transition-all ${
              showAnalytics
                ? 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
            title={showAnalytics ? 'Hide Charts' : 'Show Charts'}
          >
            <PieChartIcon className="w-3.5 h-3.5 sm:mr-1" />
            <span className="hidden sm:inline">{showAnalytics ? 'Charts On' : 'Charts Off'}</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              refetchExpenses();
              refetchSummary();
            }}
            disabled={isFetching}
            className="h-7.5 px-2 rounded-lg border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Refresh expenses"
          >
            <RotateCcw className={`w-3.5 h-3.5 sm:mr-1 ${isFetching ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadExpensesCSV(sortedExpenses, 'manufacturing_expenses')}
            className="h-7.5 px-2 rounded-lg border-emerald-200 dark:border-emerald-800/60 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/60 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
            title="Export Filtered CSV"
          >
            <Download className="w-3.5 h-3.5 sm:mr-1" />
            <span className="hidden sm:inline">Export ({sortedExpenses.length})</span>
          </Button>

          <Button
            size="sm"
            onClick={handleOpenMultiModal}
            className="h-7.5 px-2.5 rounded-lg bg-gradient-to-r from-indigo-600 via-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-[11px] shadow-sm shadow-indigo-500/20 flex-1 sm:flex-none justify-center"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            <span>Add Expenses</span>
          </Button>
        </div>
      </div>

      {/* KPI Cards - Zero Dead Space, Balanced & Clickable */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
        {/* Card 1: Total Spend */}
        <button
          type="button"
          onClick={resetAllFilters}
          title={hasActiveFilters ? 'Click to reset all filters and view all expenses' : 'Showing all expenses'}
          className={`text-left group relative overflow-hidden min-w-0 rounded-xl border bg-gradient-to-br from-white via-white to-indigo-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30 px-2.5 py-2 shadow-xs hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-1 ${
            !hasActiveFilters
              ? 'border-indigo-400 dark:border-indigo-600 ring-1 ring-indigo-500/20'
              : 'border-indigo-200/70 dark:border-indigo-900/60 hover:border-indigo-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[9.5px] font-extrabold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider truncate">
                {hasActiveFilters ? 'Filtered Spend' : 'Total Expenses'}
              </span>
              {hasActiveFilters && (
                <span className="text-[8.5px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 shrink-0">
                  Show All
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                {filteredExpenses.length} entries
              </span>
              <div className="w-6 h-6 rounded-lg bg-indigo-100/80 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Layers className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <div className="text-sm sm:text-[15px] font-black font-mono text-slate-900 dark:text-white leading-tight truncate">
              ₹{filteredAnalytics.totalSpend.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[9.5px] text-slate-500 dark:text-slate-400 font-mono shrink-0">
              Avg ₹{filteredAnalytics.avgExpense.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
          </div>
        </button>

        {/* Card 2: Taxable & GST ITC */}
        <button
          type="button"
          onClick={() => {
            setGstTypeFilter(prev => (prev === 'WITH_GST' ? 'ALL' : 'WITH_GST'));
            setCurrentPage(1);
          }}
          title={gstTypeFilter === 'WITH_GST' ? 'Click to show all expenses' : 'Click to show GST taxable expenses only'}
          className={`text-left group relative overflow-hidden min-w-0 rounded-xl border bg-gradient-to-br from-white via-white to-emerald-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/30 px-2.5 py-2 shadow-xs hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-1 ${
            gstTypeFilter === 'WITH_GST'
              ? 'border-emerald-500 dark:border-emerald-500 ring-1 ring-emerald-500/25'
              : 'border-emerald-200/70 dark:border-emerald-900/60 hover:border-emerald-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[9.5px] font-extrabold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider truncate">
                Taxable &amp; GST Input
              </span>
              {gstTypeFilter === 'WITH_GST' && (
                <span className="text-[8.5px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-600 text-white shrink-0">
                  Active
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800">
                {filteredAnalytics.igstTotal > 0 ? `IGST ₹${filteredAnalytics.igstTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : 'CGST+SGST'}
              </span>
              <div className="w-6 h-6 rounded-lg bg-emerald-100/80 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <Percent className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <div className="text-sm sm:text-[15px] font-black font-mono text-emerald-700 dark:text-emerald-400 leading-tight truncate">
              ₹{filteredAnalytics.gstTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
              Base ₹{filteredAnalytics.taxableTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
          </div>
        </button>

        {/* Card 3: Settled vs Balance Due */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            setPaymentStatusFilter(prev => {
              if (filteredAnalytics.totalDue > 0) return prev === 'DUE' ? 'ALL' : 'DUE';
              return prev === 'PAID' ? 'ALL' : 'PAID';
            });
            setCurrentPage(1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setPaymentStatusFilter(prev => {
                if (filteredAnalytics.totalDue > 0) return prev === 'DUE' ? 'ALL' : 'DUE';
                return prev === 'PAID' ? 'ALL' : 'PAID';
              });
              setCurrentPage(1);
            }
          }}
          title={filteredAnalytics.totalDue > 0 ? 'Click to filter Balance Due (Unpaid / Partial) expenses' : 'Click to filter Paid expenses'}
          className={`group relative overflow-hidden min-w-0 rounded-xl border bg-gradient-to-br from-white via-white to-cyan-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-cyan-950/30 px-2.5 py-2 shadow-xs hover:shadow-sm transition-all cursor-pointer flex flex-col justify-between gap-1 ${
            ['DUE', 'PAID', 'PARTIALLY_PAID', 'UNPAID'].includes(paymentStatusFilter)
              ? 'border-cyan-500 dark:border-cyan-500 ring-1 ring-cyan-500/25'
              : 'border-cyan-200/70 dark:border-cyan-900/60 hover:border-cyan-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[9.5px] font-extrabold text-cyan-700 dark:text-cyan-400 uppercase tracking-wider truncate">
                Settled vs Balance Due
              </span>
              {['DUE', 'PAID', 'PARTIALLY_PAID', 'UNPAID'].includes(paymentStatusFilter) && (
                <span className="text-[8.5px] font-bold px-1.5 py-0.2 rounded-full bg-cyan-600 text-white shrink-0">
                  {paymentStatusFilter === 'DUE' ? 'Due' : paymentStatusFilter}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-cyan-50 dark:bg-cyan-950/70 text-cyan-700 dark:text-cyan-300 border border-cyan-200/70 dark:border-cyan-800">
                {filteredAnalytics.settlementPct}% Paid
              </span>
              <div className="w-6 h-6 rounded-lg bg-cyan-100/80 dark:bg-cyan-950 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
                <Wallet className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPaymentStatusFilter(prev => (prev === 'PAID' ? 'ALL' : 'PAID'));
                setCurrentPage(1);
              }}
              title="Filter Paid expenses"
              className="text-sm sm:text-[15px] font-black font-mono text-slate-900 dark:text-white leading-tight truncate hover:text-cyan-600 dark:hover:text-cyan-400 transition-colors"
            >
              ₹{filteredAnalytics.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </button>
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-12 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden hidden sm:block">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all duration-500"
                  style={{ width: `${filteredAnalytics.settlementPct}%` }}
                />
              </div>
              {filteredAnalytics.totalDue > 0 ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPaymentStatusFilter(prev => (prev === 'DUE' ? 'ALL' : 'DUE'));
                    setCurrentPage(1);
                  }}
                  title="Filter Balance Due expenses"
                  className="text-[10px] font-mono font-bold text-amber-600 dark:text-amber-400 hover:underline"
                >
                  Due ₹{filteredAnalytics.totalDue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </button>
              ) : (
                <span className="text-[9.5px] font-bold text-emerald-600 dark:text-emerald-400">100% Settled</span>
              )}
            </div>
          </div>
        </div>

        {/* Card 4: Top Cost Center & Vendor Mix */}
        {(() => {
          const topCat = filteredAnalytics.categoryBreakdown[0];
          const isTopCatFiltered = Boolean(topCat?.rawCategory && selectedCategories.length === 1 && selectedCategories[0] === topCat.rawCategory);
          return (
            <button
              type="button"
              disabled={!topCat?.rawCategory}
              onClick={() => {
                if (!topCat?.rawCategory) return;
                setSelectedCategories(isTopCatFiltered ? [] : [topCat.rawCategory]);
                setCurrentPage(1);
              }}
              title={topCat ? (isTopCatFiltered ? `Click to clear ${topCat.name} filter` : `Click to show only ${topCat.name} expenses`) : 'No categories'}
              className={`text-left group relative overflow-hidden min-w-0 rounded-xl border bg-gradient-to-br from-white via-white to-amber-50/50 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/30 px-2.5 py-2 shadow-xs hover:shadow-sm transition-all disabled:opacity-70 disabled:cursor-default cursor-pointer flex flex-col justify-between gap-1 ${
                isTopCatFiltered
                  ? 'border-amber-500 dark:border-amber-500 ring-1 ring-amber-500/25'
                  : 'border-amber-200/70 dark:border-amber-900/60 hover:border-amber-400'
              }`}
            >
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[9.5px] font-extrabold text-amber-600 dark:text-amber-400 uppercase tracking-wider truncate">
                    Top Cost Center
                  </span>
                  {isTopCatFiltered && (
                    <span className="text-[8.5px] font-bold px-1.5 py-0.2 rounded-full bg-amber-600 text-white shrink-0">
                      Active
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800">
                    {topCat ? `${topCat.pct}% share` : '0% share'}
                  </span>
                  <div className="w-6 h-6 rounded-lg bg-amber-100/80 dark:bg-amber-950 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                    <Building2 className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white leading-tight truncate flex-1" title={topCat?.name || 'None'}>
                  {topCat?.name || 'None'}
                </div>
                <div className="text-[9.5px] text-slate-500 dark:text-slate-400 font-semibold shrink-0">
                  Vendor {filteredAnalytics.supplierCount} / Int {filteredAnalytics.internalCount}
                </div>
              </div>
            </button>
          );
        })()}
      </div>

      {/* Filter & Control Toolbar */}
      <div className="px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2 text-xs min-w-0 max-w-full">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2">
          {/* Primary Search & Category Filter */}
          <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0 sm:min-w-[220px] lg:max-w-md">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <Input
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search #, title, supplier, GSTIN, inv, ref..."
                className="pl-8 pr-7 h-8.5 text-xs rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="sm:w-64 min-w-0">
              <MultiSelectCategoryDropdown
                categories={activeMasterCategories}
                selectedValues={selectedCategories}
                onChange={(newVal) => {
                  setSelectedCategories(newVal);
                  setCurrentPage(1);
                }}
              />
            </div>
          </div>

          {/* Date Preset, Advanced Filter Toggle, Sort & Reset */}
          <div className="flex items-center flex-wrap gap-2 justify-between sm:justify-start lg:justify-end">
            <SearchableSelect
              value={datePreset}
              onChange={(e) => {
                setDatePreset(e.target.value);
                setCurrentPage(1);
              }}
              className="flex-1 sm:flex-none h-8.5 px-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-700 dark:text-slate-200"
            >
              {DATE_PRESETS.map(preset => (
                <option key={preset.id} value={preset.id}>{preset.label}</option>
              ))}
            </SearchableSelect>

            {datePreset === 'CUSTOM' && (
              <div className="flex items-center gap-1 w-full sm:w-auto">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => {
                    setCustomStartDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="flex-1 sm:flex-none min-w-0 h-8.5 px-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <span className="text-slate-400">-</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => {
                    setCustomEndDate(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="flex-1 sm:flex-none min-w-0 h-8.5 px-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowAdvancedFilters(prev => !prev)}
              className={`h-8.5 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                showAdvancedFilters || advancedFilterCount > 0
                  ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-indigo-300'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
              {advancedFilterCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                  {advancedFilterCount}
                </span>
              )}
            </button>

            {hasActiveFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={resetAllFilters}
                className="h-8.5 px-2.5 rounded-xl text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
              >
                <X className="w-3.5 h-3.5 mr-1" />
                Reset
              </Button>
            )}

            {selectedExpenseIds.length > 0 && (
              <Button
                size="sm"
                variant="destructive"
                onClick={handleBulkDelete}
                className="h-8.5 px-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5 mr-1" />
                Delete ({selectedExpenseIds.length})
              </Button>
            )}
          </div>
        </div>

        {/* Expandable Advanced Table Filter Drawer */}
        {showAdvancedFilters && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 animate-in fade-in slide-in-from-top-1 duration-150">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Expense Type</label>
              <SearchableSelect
                value={expenseTypeFilter}
                onChange={(e) => { setExpenseTypeFilter(e.target.value); setCurrentPage(1); }}
                className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-medium"
              >
                <option value="ALL">All Types</option>
                <option value="SUPPLIER">Vendor Linked Only</option>
                <option value="INTERNAL">Internal Operational</option>
              </SearchableSelect>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Payment Status</label>
              <SearchableSelect
                value={paymentStatusFilter}
                onChange={(e) => { setPaymentStatusFilter(e.target.value); setCurrentPage(1); }}
                className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-medium"
              >
                <option value="ALL">All Statuses</option>
                <option value="PAID">Paid</option>
                <option value="DUE">Has Balance Due (Unpaid / Partial)</option>
                <option value="PARTIALLY_PAID">Partially Paid</option>
                <option value="UNPAID">Unpaid Only</option>
              </SearchableSelect>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Payment Mode</label>
              <SearchableSelect
                value={paymentModeFilter}
                onChange={(e) => { setPaymentModeFilter(e.target.value); setCurrentPage(1); }}
                className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-medium"
              >
                <option value="ALL">All Modes</option>
                {paymentModeFilterOptions.map(modeId => (
                  <option key={modeId} value={modeId}>{getPaymentModeShortLabel(modeId)}</option>
                ))}
              </SearchableSelect>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">GST Classification</label>
              <SearchableSelect
                value={gstTypeFilter}
                onChange={(e) => { setGstTypeFilter(e.target.value); setCurrentPage(1); }}
                className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-medium"
              >
                <option value="ALL">All GST Types</option>
                <option value="WITH_GST">Taxable (Has GST)</option>
                <option value="INTRASTATE">Intrastate (CGST + SGST)</option>
                <option value="INTERSTATE">Interstate (IGST)</option>
                <option value="ZERO_GST">0% / Non-GST</option>
              </SearchableSelect>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Supplier</label>
              <SearchableSelect
                value={supplierFilter}
                onChange={(e) => { setSupplierFilter(e.target.value); setCurrentPage(1); }}
                className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-medium"
              >
                <option value="ALL">All Suppliers ({supplierFilterOptions.length})</option>
                {supplierFilterOptions.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </SearchableSelect>
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Amount Range (₹)</label>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min="0"
                  placeholder="Min"
                  value={minAmount}
                  onChange={(e) => { setMinAmount(e.target.value); setCurrentPage(1); }}
                  className="w-1/2 h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-mono"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Max"
                  value={maxAmount}
                  onChange={(e) => { setMaxAmount(e.target.value); setCurrentPage(1); }}
                  className="w-1/2 h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 font-mono"
                />
              </div>
            </div>
          </div>
        )}

        {/* Active Filter Chips */}
        {hasActiveFilters && (
          <div className="flex items-center flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[10.5px]">
            <span className="font-bold text-slate-400 uppercase tracking-wider mr-1">Active:</span>
            {searchTerm.trim() && (
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-200"
              >
                <span>Search: &quot;{searchTerm.trim()}&quot;</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedCategories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => handleQuickCategoryToggle(cat)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold"
              >
                <span>Category: {cat}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
            {datePreset !== 'ALL' && (
              <button
                type="button"
                onClick={() => { setDatePreset('ALL'); setCustomStartDate(''); setCustomEndDate(''); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-semibold"
              >
                <span>Date: {DATE_PRESETS.find(d => d.id === datePreset)?.label || datePreset}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {paymentStatusFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => { setPaymentStatusFilter('ALL'); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold"
              >
                <span>Status: {paymentStatusFilter === 'DUE' ? 'Balance Due' : paymentStatusFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {expenseTypeFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => { setExpenseTypeFilter('ALL'); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 font-semibold"
              >
                <span>Type: {expenseTypeFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {paymentModeFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => { setPaymentModeFilter('ALL'); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-semibold"
              >
                <span>Mode: {getPaymentModeShortLabel(paymentModeFilter)}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {gstTypeFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => { setGstTypeFilter('ALL'); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 font-semibold"
              >
                <span>GST: {gstTypeFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {supplierFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => { setSupplierFilter('ALL'); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-semibold"
              >
                <span>Vendor: {supplierFilter}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {(minAmount !== '' || maxAmount !== '') && (
              <button
                type="button"
                onClick={() => { setMinAmount(''); setMaxAmount(''); setCurrentPage(1); }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-semibold"
              >
                <span>Amount: ₹{minAmount || '0'} – ₹{maxAmount || '∞'}</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Content: Table & Mobile Cards */}
      <div className="space-y-2.5 min-w-0 max-w-full">
        {/* Expenses Table Container */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden min-w-0 max-w-full">
          {/* Quick Table Filters & Sort Toolbar */}
          <div className="px-2.5 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-col md:flex-row md:items-center justify-between gap-1.5 text-xs min-w-0">
            {/* Quick Payment Status & Type Tabs */}
            <div className="flex items-center flex-wrap gap-1 min-w-0">
              {[
                { id: 'ALL', label: 'All', count: quickStatusCounts.ALL, tone: 'indigo' },
                { id: 'PAID', label: 'Paid', count: quickStatusCounts.PAID, tone: 'emerald' },
                { id: 'DUE', label: 'Due', count: quickStatusCounts.DUE, tone: 'rose' },
                { id: 'PARTIALLY_PAID', label: 'Partial', count: quickStatusCounts.PARTIALLY_PAID, tone: 'blue' },
                { id: 'UNPAID', label: 'Unpaid', count: quickStatusCounts.UNPAID, tone: 'amber' }
              ].map(tab => {
                const active = paymentStatusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => { setPaymentStatusFilter(tab.id); setCurrentPage(1); }}
                    className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border transition-all inline-flex items-center gap-1 ${
                      active
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`px-1 py-0.2 rounded-full text-[9px] font-mono ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}

              <div className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5 hidden sm:block" />

              {[
                { id: 'SUPPLIER', label: 'Vendor', count: quickStatusCounts.SUPPLIER },
                { id: 'INTERNAL', label: 'Internal', count: quickStatusCounts.INTERNAL }
              ].map(typeBtn => {
                const active = expenseTypeFilter === typeBtn.id;
                return (
                  <button
                    key={typeBtn.id}
                    type="button"
                    onClick={() => {
                      setExpenseTypeFilter(prev => (prev === typeBtn.id ? 'ALL' : typeBtn.id));
                      setCurrentPage(1);
                    }}
                    className={`px-1.5 py-0.5 rounded-lg text-[10.5px] font-semibold border transition-all inline-flex items-center gap-1 ${
                      active
                        ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-purple-300'
                    }`}
                  >
                    <span>{typeBtn.label}</span>
                    <span className={`text-[9px] font-mono ${active ? 'text-purple-100' : 'text-slate-400'}`}>
                      ({typeBtn.count})
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Table Columns Toggle, Unified Files View, Sort & Rows Per Page */}
            <div className="flex items-center flex-wrap gap-1.5 justify-between sm:justify-end shrink-0">
              {/* Total Attachments in One View */}
              <button
                type="button"
                onClick={() => setAllAttachmentsModalOpen(true)}
                className="h-7 px-2 rounded-lg border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-[10.5px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                title="View all expense bills & payment proof attachments in one consolidated gallery"
              >
                <Paperclip className="w-3 h-3" />
                <span>All Files</span>
                <span className="px-1 py-0.2 rounded-full bg-indigo-600 text-white text-[9px] font-mono">
                  {allExpenseAttachments.length}
                </span>
              </button>

              {/* Optional Tax / GST / Charges Columns Toggle & Picker */}
              <div className="relative" ref={columnsMenuRef}>
                <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden h-7">
                  <button
                    type="button"
                    onClick={toggleAllOptionalCols}
                    className={`px-2 h-full text-[10.5px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                      hasAnyOptionalCol
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                    title={hasAnyOptionalCol ? 'Hide Taxable, GST & Charges columns' : 'Show Taxable, GST & Charges columns'}
                  >
                    <Eye className="w-3 h-3" />
                    <span>Tax / GST Cols: {hasAnyOptionalCol ? 'On' : 'Off'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setColumnsMenuOpen(prev => !prev)}
                    className="px-1.5 h-full border-l border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    title="Choose optional columns (Taxable, GST, Charges)"
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </div>

                {columnsMenuOpen && (
                  <div className="absolute right-0 mt-1 w-48 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-40 p-2 space-y-1 text-xs">
                    <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Optional Columns</span>
                      <button
                        type="button"
                        onClick={toggleAllOptionalCols}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        {hasAnyOptionalCol ? 'Hide All' : 'Show All'}
                      </button>
                    </div>
                    {[
                      { key: 'taxable', label: 'Taxable Base (₹)' },
                      { key: 'gst', label: 'GST Tax Breakdown' },
                      { key: 'charges', label: 'Extra Charges' },
                    ].map(colOpt => (
                      <label
                        key={colOpt.key}
                        className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(optionalCols[colOpt.key])}
                          onChange={() => toggleSingleOptionalCol(colOpt.key)}
                          className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer"
                        />
                        <span>{colOpt.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden h-7 bg-white dark:bg-slate-900 max-w-full">
                <span className="px-1.5 text-[9.5px] font-bold text-slate-400 uppercase border-r border-slate-200 dark:border-slate-700">Sort</span>
                <SearchableSelect
                  value={sortBy}
                  onChange={(e) => { setSortBy(e.target.value); setCurrentPage(1); }}
                  className="h-full px-1.5 text-[11px] bg-transparent font-semibold border-0 focus:ring-0 text-slate-700 dark:text-slate-200 max-w-[125px] sm:max-w-none truncate"
                >
                  <option value="date">Date</option>
                  <option value="expenseNumber">Expense #</option>
                  <option value="amount">Grand Total</option>
                  <option value="taxableAmount">Taxable</option>
                  <option value="gstTax">GST Amount</option>
                  <option value="title">Title</option>
                  <option value="category">Category</option>
                  <option value="supplierName">Supplier</option>
                  <option value="paymentStatus">Payment Status</option>
                  <option value="paidAmount">Paid Amount</option>
                  <option value="attachments">Files</option>
                </SearchableSelect>
                <button
                  type="button"
                  onClick={() => setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'))}
                  className="px-1.5 h-full bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                  title={sortOrder === 'asc' ? 'Ascending' : 'Descending'}
                >
                  {sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />}
                </button>
              </div>

              <SearchableSelect
                value={itemsPerPage}
                onChange={(e) => {
                  setItemsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="h-7 px-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold text-slate-600 dark:text-slate-300"
                title="Rows per page"
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </SearchableSelect>
            </div>
          </div>

          {isListLoading ? (
            <div className="p-3 space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full rounded-lg" />
              ))}
            </div>
          ) : sortedExpenses.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs">
              <CreditCard className="w-9 h-9 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
              <p className="font-bold text-sm text-slate-600 dark:text-slate-300">
                {hasActiveFilters ? 'No expenses match your filters' : 'No expense records found'}
              </p>
              <p className="mt-1">
                {hasActiveFilters
                  ? 'Try adjusting or clearing the active filter criteria.'
                  : 'Click "Add Expenses" to record expenses with supplier details, charges & payment modes.'}
              </p>
              {hasActiveFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={resetAllFilters}
                  className="mt-3 h-7.5 px-3 rounded-lg text-xs font-bold border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400"
                >
                  <X className="w-3.5 h-3.5 mr-1" />
                  Clear All Filters
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile / Tablet Card View (< 1024px) */}
              <div className="lg:hidden min-w-0 max-w-full overflow-hidden">
                <div className="flex items-center justify-between px-2.5 py-1.5 bg-slate-50/90 dark:bg-slate-950/80 border-b border-slate-100 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 hover:text-indigo-600 min-w-0 truncate"
                  >
                    {filteredExpenses.length > 0 && filteredExpenses.every(exp => selectedExpenseIds.includes(exp.id)) ? (
                      <CheckSquare className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">Select All ({selectedExpenseIds.length}/{filteredExpenses.length})</span>
                  </button>
                  <span className="shrink-0">{sortedExpenses.length} {sortedExpenses.length === 1 ? 'record' : 'records'}</span>
                </div>

                <div className="p-2 space-y-2 min-w-0">
                  {paginatedExpenses.map((exp) => {
                    const isSelected = selectedExpenseIds.includes(exp.id);
                    const catMeta = getCategoryMeta(exp.category);
                    const attachmentsCount = getExpenseTotalFileCount(exp);
                    const hasSupplier = Boolean(exp.isSupplierExpense || exp.supplierId || exp.supplierName);
                    const gstRate = Number(exp.gstPercentage || 0);
                    const totalTax = Number(exp.cgstAmount || 0) + Number(exp.sgstAmount || 0) + Number(exp.igstAmount || 0);
                    const chargeBadges = getExpenseChargesBadges(exp);
                    const totalExp = Number(exp.totalAmount || exp.amount || 0);
                    const roundOffVal = Number(exp.roundOff || 0);
                    const status = exp.paymentStatus || 'PAID';
                    const paidVal = exp.paidAmount != null
                      ? Number(exp.paidAmount)
                      : (status === 'PAID' ? totalExp : 0);
                    const dueVal = Math.max(0, totalExp - paidVal);

                    return (
                      <div
                        key={exp.id}
                        style={{ borderLeftWidth: '3px', borderLeftColor: catMeta.color }}
                        className={`rounded-xl border border-slate-200/80 dark:border-slate-800 p-2 space-y-1.5 text-xs shadow-2xs transition-colors min-w-0 overflow-hidden ${
                          isSelected
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30 ring-1 ring-indigo-400'
                            : 'bg-white dark:bg-slate-900'
                        }`}
                      >
                        {/* Top Row: Checkbox + Exp# + Date + Category + Actions */}
                        <div className="flex items-start justify-between gap-1.5 min-w-0">
                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => handleToggleSelectRow(exp.id)}
                              className="mt-0.5 text-slate-400 hover:text-indigo-600 shrink-0"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <Square className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => setViewingExpense(exp)}
                                  className="inline-block font-mono font-bold text-[9.5px] text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded bg-indigo-50/80 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/80 hover:underline max-w-full truncate"
                                >
                                  {exp.expenseNumber || 'EXP-—'}
                                </button>
                                <span className="font-semibold text-slate-500 dark:text-slate-400 text-[9.5px] shrink-0">
                                  {new Date(exp.date).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: '2-digit'
                                  })}
                                </span>
                                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border max-w-full truncate ${catMeta.bg}`}>
                                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: catMeta.color }} />
                                  <span className="truncate">{catMeta.label}</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setViewingExpense(exp)}
                              className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600 hover:bg-slate-50 dark:hover:bg-slate-800"
                              title="View Details"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(exp)}
                              className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600 hover:bg-slate-50 dark:hover:bg-slate-800"
                              title="Edit Expense"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSingle(exp.id, exp.title)}
                              className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:bg-slate-50 dark:hover:bg-slate-800"
                              title="Delete Expense"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Title, SAC, Recorded By & Notes */}
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100 text-[11px] uppercase break-words leading-snug">
                            {exp.title}
                          </div>
                          {(exp.hsnSacCode || exp.notes || exp.user?.name) && (
                            <div className="flex items-center flex-wrap gap-1 text-[9.5px] text-slate-400 min-w-0">
                              {exp.hsnSacCode && <span className="font-mono px-1 rounded bg-slate-100 dark:bg-slate-800 shrink-0">SAC:{exp.hsnSacCode}</span>}
                              {exp.user?.name && (
                                <span className="inline-flex items-center gap-0.5 text-slate-500 dark:text-slate-400 truncate max-w-full">
                                  <User className="w-2.5 h-2.5 shrink-0" />
                                  <span className="truncate">{exp.user.name}</span>
                                </span>
                              )}
                              {exp.notes && <span className="italic break-words">{exp.notes}</span>}
                            </div>
                          )}
                        </div>

                        {/* Supplier & Charges Strip */}
                        <div className="flex flex-wrap items-center justify-between gap-1 min-w-0">
                          {hasSupplier ? (
                            <div className="flex items-center gap-1 flex-wrap min-w-0 max-w-full">
                              <span className="font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 text-[10.5px] truncate max-w-full">
                                <Building2 className="w-3 h-3 text-indigo-500 shrink-0" />
                                <span className="truncate">{exp.supplierName || 'Vendor Assigned'}</span>
                              </span>
                              {exp.supplierGstin && (
                                <span className="font-mono text-[8.5px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 truncate max-w-full">
                                  {exp.supplierGstin}
                                </span>
                              )}
                              {exp.invoiceNo && (
                                <span className="font-mono text-[8.5px] px-1 py-0.2 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 truncate max-w-full">
                                  #{exp.invoiceNo}
                                  {exp.invoiceDate ? ` (${new Date(exp.invoiceDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})` : ''}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[9.5px] italic">Internal Operational Expense</span>
                          )}

                          {(chargeBadges.length > 0 || roundOffVal !== 0) && (
                            <div className="flex flex-wrap gap-1 max-w-full">
                              {chargeBadges.map((b) => (
                                <span
                                  key={b.key}
                                  className={`inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-bold border font-mono ${b.tone}`}
                                >
                                  <span>{b.label}</span>
                                  {b.gst && <span className="text-indigo-600 dark:text-indigo-400">{b.gst}</span>}
                                </span>
                              ))}
                              {roundOffVal !== 0 && (
                                <span className="inline-flex items-center px-1 py-0.2 rounded text-[8.5px] font-bold border font-mono bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700">
                                  Rnd {roundOffVal > 0 ? `+${roundOffVal}` : roundOffVal}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Financials: Optional Taxable / GST + Total */}
                        {hasAnyOptionalCol ? (
                          <div className="grid grid-cols-3 gap-1">
                            <div className="min-w-0 rounded-lg bg-slate-50 dark:bg-slate-800/70 px-1.5 py-1">
                              <span className="text-[8.5px] font-bold uppercase text-slate-400 block truncate">Taxable</span>
                              <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 text-[10px] truncate block">
                                ₹{Number(exp.taxableAmount || exp.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                            <div className="min-w-0 rounded-lg bg-slate-50 dark:bg-slate-800/70 px-1.5 py-1">
                              <span className="text-[8.5px] font-bold uppercase text-slate-400 block truncate">
                                {gstRate > 0 ? (exp.isInterState ? `IGST ${gstRate}%` : `GST ${gstRate}%`) : 'GST'}
                              </span>
                              <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400 text-[10px] truncate block">
                                {gstRate > 0 || totalTax > 0 ? `+₹${totalTax.toFixed(2)}` : '0%'}
                              </span>
                            </div>
                            <div className="min-w-0 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/50 px-1.5 py-1 text-right">
                              <span className="text-[8.5px] font-bold uppercase text-indigo-600 dark:text-indigo-400 block truncate">Total</span>
                              <span className="font-mono font-black text-slate-900 dark:text-white text-[10px] truncate block">
                                ₹{totalExp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/50 px-2 py-1">
                            <span className="text-[9px] font-bold uppercase text-indigo-600 dark:text-indigo-400">Grand Total</span>
                            <span className="font-mono font-black text-slate-900 dark:text-white text-[11px]">
                              ₹{totalExp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}

                        {/* Bottom Bar: Payment Status + Mode + Proof + Attachments */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/70 min-w-0">
                          <div className="flex items-center flex-wrap gap-1 min-w-0 flex-1">
                            <span className={`inline-flex items-center px-1.5 py-0.2 rounded-full text-[8.5px] font-bold border uppercase tracking-wider ${
                              status === 'PAID'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                : status === 'PARTIALLY_PAID'
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                            }`}>
                              {status === 'PAID' ? 'PAID' : status === 'PARTIALLY_PAID' ? 'PARTIAL' : 'UNPAID'}
                            </span>
                            <span className="text-[9.5px] font-bold text-slate-700 dark:text-slate-300">
                              {getPaymentModeShortLabel(exp.paymentMode)}
                            </span>
                            <span className={`text-[9px] font-mono ${status !== 'PAID' ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600/80 dark:text-emerald-400/80'}`}>
                              {status !== 'PAID'
                                ? `Paid ₹${paidVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })} • Due ₹{dueVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                                : `₹${paidVal.toLocaleString('en-IN', { maximumFractionDigits: 2 })} settled`}
                            </span>
                            {exp.paymentRef && (
                              <span className="text-[8.5px] font-mono text-slate-400 truncate max-w-full">
                                Ref: {exp.paymentRef}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {exp.paymentImage && (
                              <button
                                type="button"
                                onClick={() => handlePreviewAttachment({ url: exp.paymentImage, name: `Payment Receipt - ${exp.expenseNumber || exp.title}` })}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-[9.5px] font-bold"
                                title="View Payment Proof Image"
                              >
                                <Eye className="w-2.5 h-2.5" /> Proof
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setViewingAttachmentsExpense(exp)}
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold border transition-colors ${
                                attachmentsCount > 0
                                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                                  : 'bg-slate-50 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700 hover:text-indigo-600'
                              }`}
                            >
                              <Paperclip className="w-2.5 h-2.5" />
                              <span>{attachmentsCount}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Desktop Table View (>= 1024px) - Fixed-width zero-overflow layout */}
              <div className="hidden lg:block w-full overflow-hidden">
                <Table containerClassName="none" className="w-full table-fixed text-[10.5px] border-collapse">
                <colgroup>
                  {desktopTableColWidths.map((w, colIdx) => (
                    <col key={colIdx} style={{ width: w }} />
                  ))}
                </colgroup>
                <TableHeader className="bg-slate-50/90 dark:bg-slate-950/80 text-[9.5px] font-bold text-slate-500 uppercase tracking-tight">
                  <TableRow className="border-b border-slate-100 dark:border-slate-800">
                    <TableHead className="h-8 px-1.5 py-1.5 text-center align-middle">
                      <button
                        type="button"
                        onClick={handleToggleSelectAll}
                        className="inline-flex items-center justify-center w-5 h-5 rounded text-slate-400 hover:text-indigo-600 mx-auto"
                        title="Select All"
                      >
                        {filteredExpenses.length > 0 && filteredExpenses.every(exp => selectedExpenseIds.includes(exp.id)) ? (
                          <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </TableHead>

                    <TableHead className="h-8 px-1.5 font-bold text-slate-600 dark:text-slate-300 py-1.5 select-none align-middle text-left">
                      <div className="flex items-center gap-0.5 min-w-0 truncate">
                        <button
                          type="button"
                          onClick={() => handleSortToggle('expenseNumber')}
                          className={`hover:text-indigo-600 inline-flex items-center gap-0.5 truncate ${sortBy === 'expenseNumber' ? 'text-indigo-600 dark:text-indigo-400' : ''}`}
                          title="Sort by Expense #"
                        >
                          <span>Exp#</span>
                          {sortBy === 'expenseNumber' && renderSortIcon('expenseNumber')}
                        </button>
                        <span className="text-slate-300 dark:text-slate-700">/</span>
                        <button
                          type="button"
                          onClick={() => handleSortToggle('date')}
                          className={`hover:text-indigo-600 inline-flex items-center gap-0.5 truncate ${sortBy === 'date' ? 'text-indigo-600 dark:text-indigo-400' : ''}`}
                          title="Sort by Date"
                        >
                          <span>Date</span>
                          {renderSortIcon('date')}
                        </button>
                      </div>
                    </TableHead>

                    <TableHead
                      onClick={() => handleSortToggle('category')}
                      className={`h-8 px-1.5 font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'category' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      <div className="flex items-center gap-0.5 min-w-0">
                        <span className="truncate">Category</span>
                        {renderSortIcon('category')}
                      </div>
                    </TableHead>

                    <TableHead
                      onClick={() => handleSortToggle('title')}
                      className={`h-8 px-1.5 font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'title' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      <div className="flex items-center gap-0.5 min-w-0">
                        <span className="truncate">Title &amp; Details</span>
                        {renderSortIcon('title')}
                      </div>
                    </TableHead>

                    <TableHead
                      onClick={() => handleSortToggle('supplierName')}
                      className={`h-8 px-1.5 font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'supplierName' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      <div className="flex items-center gap-0.5 min-w-0">
                        <span className="truncate">Supplier / Inv</span>
                        {renderSortIcon('supplierName')}
                      </div>
                    </TableHead>

                    {optionalCols.taxable && (
                      <TableHead
                        onClick={() => handleSortToggle('taxableAmount')}
                        className={`h-8 px-1 text-right font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'taxableAmount' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                      >
                        <div className="flex items-center justify-end gap-0.5 min-w-0">
                          <span className="truncate">Taxable</span>
                          {renderSortIcon('taxableAmount')}
                        </div>
                      </TableHead>
                    )}

                    {optionalCols.gst && (
                      <TableHead
                        onClick={() => handleSortToggle('gstTax')}
                        className={`h-8 px-0.5 text-center font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'gstTax' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                      >
                        <div className="flex items-center justify-center gap-0.5 min-w-0">
                          <span className="truncate">GST</span>
                          {renderSortIcon('gstTax')}
                        </div>
                      </TableHead>
                    )}

                    {optionalCols.charges && (
                      <TableHead
                        onClick={() => handleSortToggle('charges')}
                        className={`h-8 px-1 font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'charges' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                      >
                        <div className="flex items-center gap-0.5 min-w-0">
                          <span className="truncate">Charges</span>
                          {renderSortIcon('charges')}
                        </div>
                      </TableHead>
                    )}

                    <TableHead
                      onClick={() => handleSortToggle('amount')}
                      className={`h-8 px-1.5 text-right font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'amount' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      <div className="flex items-center justify-end gap-0.5 min-w-0">
                        <span className="truncate">Total (₹)</span>
                        {renderSortIcon('amount')}
                      </div>
                    </TableHead>

                    <TableHead
                      onClick={() => handleSortToggle('paymentStatus')}
                      className={`h-8 px-1 text-center font-bold py-1.5 cursor-pointer select-none hover:text-indigo-600 align-middle ${sortBy === 'paymentStatus' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      <div className="flex items-center justify-center gap-0.5 min-w-0">
                        <span className="truncate">Payment</span>
                        {renderSortIcon('paymentStatus')}
                      </div>
                    </TableHead>

                    <TableHead
                      className={`h-8 px-0.5 text-center font-bold py-1.5 select-none align-middle ${sortBy === 'attachments' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      <div className="flex items-center justify-center gap-0.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setAllAttachmentsModalOpen(true)}
                          className="inline-flex items-center gap-0.5 hover:text-indigo-600 cursor-pointer"
                          title="Open All Expense Attachments in One View"
                        >
                          <span className="truncate">Files</span>
                          <span className="px-1 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[8.5px] font-mono">
                            {allExpenseAttachments.length}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSortToggle('attachments')}
                          className="hover:text-indigo-600 cursor-pointer"
                          title="Sort by attachment count"
                        >
                          {renderSortIcon('attachments')}
                        </button>
                      </div>
                    </TableHead>

                    <TableHead className="h-8 px-1 pr-2 text-center font-bold text-slate-600 dark:text-slate-300 py-1.5 align-middle">
                      <span className="truncate block">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {paginatedExpenses.map((exp) => {
                    const isSelected = selectedExpenseIds.includes(exp.id);
                    const catMeta = getCategoryMeta(exp.category);
                    const attachmentsCount = getExpenseTotalFileCount(exp);
                    const hasSupplier = Boolean(exp.isSupplierExpense || exp.supplierId || exp.supplierName);
                    const gstRate = Number(exp.gstPercentage || 0);
                    const totalTax = Number(exp.cgstAmount || 0) + Number(exp.sgstAmount || 0) + Number(exp.igstAmount || 0);
                    const chargeBadges = getExpenseChargesBadges(exp);
                    const roundOffVal = Number(exp.roundOff || 0);
                    const totalExp = Number(exp.totalAmount || exp.amount || 0);
                    const status = exp.paymentStatus || 'PAID';
                    const paidVal = exp.paidAmount != null
                      ? Number(exp.paidAmount)
                      : (status === 'PAID' ? totalExp : 0);
                    const dueVal = Math.max(0, totalExp - paidVal);

                    return (
                      <TableRow
                        key={exp.id}
                        className={`transition-colors ${
                          isSelected
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        <TableCell className="text-center px-1.5 py-1.5 align-middle">
                          <button
                            type="button"
                            onClick={() => handleToggleSelectRow(exp.id)}
                            className="inline-flex items-center justify-center w-5 h-5 rounded text-slate-400 hover:text-indigo-600 mx-auto"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                            ) : (
                              <Square className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </TableCell>

                        {/* Expense # & Date */}
                        <TableCell className="px-1.5 py-1.5 min-w-0 align-middle text-left">
                          <div className="flex flex-col items-start gap-0.5 leading-none min-w-0">
                            <button
                              type="button"
                              onClick={() => setViewingExpense(exp)}
                              title={exp.expenseNumber || 'View Expense'}
                              className="inline-block max-w-full truncate font-mono font-bold text-[8.5px] xl:text-[9px] text-indigo-600 dark:text-indigo-400 px-1 py-0.5 rounded bg-indigo-50/80 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/80 hover:underline text-left"
                            >
                              {exp.expenseNumber || 'EXP-—'}
                            </button>
                            <div className="font-semibold text-slate-600 dark:text-slate-400 text-[8.5px] xl:text-[9px] leading-tight truncate pl-0.5">
                              {new Date(exp.date).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: '2-digit'
                              })}
                            </div>
                          </div>
                        </TableCell>

                        {/* Category (Category Code removed cleanly) */}
                        <TableCell className="px-1.5 py-1.5 min-w-0 align-middle">
                          <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8.5px] font-bold border max-w-full truncate leading-none ${catMeta.bg}`} title={catMeta.label}>
                            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: catMeta.color }} />
                            <span className="truncate">{catMeta.label}</span>
                          </span>
                        </TableCell>

                        {/* Title, SAC, User & Notes */}
                        <TableCell className="px-1.5 py-1.5 min-w-0 align-middle">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate text-[10px] uppercase leading-tight" title={exp.title}>
                            {exp.title}
                          </div>
                          {(exp.hsnSacCode || exp.notes || exp.user?.name) && (
                            <div className="flex items-center gap-1 text-[8.5px] text-slate-400 truncate leading-none mt-0.5 min-w-0" title={[exp.hsnSacCode ? `SAC:${exp.hsnSacCode}` : '', exp.user?.name ? `By ${exp.user.name}` : '', exp.notes].filter(Boolean).join(' • ')}>
                              {exp.hsnSacCode && <span className="font-mono shrink-0 text-slate-500">SAC:{exp.hsnSacCode}</span>}
                              {exp.user?.name && <span className="shrink-0 text-slate-500 truncate max-w-[60px]">• {exp.user.name}</span>}
                              {exp.notes && <span className="truncate italic">{exp.notes}</span>}
                            </div>
                          )}
                        </TableCell>

                        {/* Supplier / Vendor */}
                        <TableCell className="px-1.5 py-1.5 min-w-0 align-middle">
                          {hasSupplier ? (
                            <div className="space-y-0.5 leading-none min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-0.5 truncate text-[9.5px]" title={exp.supplierName || ''}>
                                <Building2 className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                                <span className="truncate">{exp.supplierName || 'Vendor'}</span>
                              </div>
                              <div className="flex items-center gap-0.5 flex-wrap mt-0.5 min-w-0">
                                {exp.supplierGstin && (
                                  <span className="font-mono text-[7.5px] px-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 max-w-full truncate">
                                    {exp.supplierGstin}
                                  </span>
                                )}
                                {exp.invoiceNo && (
                                  <span className="font-mono text-[7.5px] px-0.5 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 max-w-full truncate">
                                    #{exp.invoiceNo}
                                  </span>
                                )}
                                {exp.invoiceDate && (
                                  <span className="text-[7.5px] text-slate-400 font-mono truncate">
                                    {new Date(exp.invoiceDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[8.5px] italic leading-none truncate block">Internal</span>
                          )}
                        </TableCell>

                        {/* Optional: Taxable */}
                        {optionalCols.taxable && (
                          <TableCell
                            className="px-1 py-1.5 text-right font-mono text-slate-700 dark:text-slate-300 text-[9.5px] xl:text-[10px] leading-tight truncate align-middle"
                            title={`₹${Number(exp.taxableAmount || exp.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          >
                            ₹{Number(exp.taxableAmount || exp.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                        )}

                        {/* Optional: GST Breakdown */}
                        {optionalCols.gst && (
                          <TableCell className="px-0.5 py-1.5 text-center min-w-0 align-middle">
                            {gstRate > 0 || totalTax > 0 ? (
                              <div className="space-y-0.5 leading-none min-w-0">
                                <span
                                  title={gstRate > 0 ? (exp.isInterState ? `IGST ${gstRate}%` : `CGST+SGST ${gstRate}%`) : (exp.isInterState ? 'IGST (Chg)' : 'GST (Chg)')}
                                  className={`inline-flex items-center px-1 py-0.2 rounded text-[7.5px] font-bold max-w-full truncate ${
                                    exp.isInterState
                                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                      : 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                  }`}
                                >
                                  {gstRate > 0
                                    ? (exp.isInterState ? `IGST ${gstRate}%` : `C+S ${gstRate}%`)
                                    : (exp.isInterState ? 'IGST' : 'GST')}
                                </span>
                                <div className="text-[8.5px] font-mono text-slate-500 mt-0.5 truncate">
                                  +₹{totalTax.toFixed(2)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[8.5px] text-slate-400 font-mono leading-none truncate block">0%</span>
                            )}
                          </TableCell>
                        )}

                        {/* Optional: Charges & Discount */}
                        {optionalCols.charges && (
                          <TableCell className="px-1 py-1.5 min-w-0 overflow-hidden align-middle">
                            {chargeBadges.length === 0 && roundOffVal === 0 ? (
                              <span className="text-[9.5px] text-slate-300 dark:text-slate-600 leading-none">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-0.5 max-w-full">
                                {chargeBadges.map((b) => (
                                  <span
                                    key={b.key}
                                    className={`inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[7.5px] font-bold border font-mono max-w-full truncate ${b.tone}`}
                                  >
                                    <span className="truncate">{b.label}</span>
                                    {b.gst && <span className="text-indigo-600 dark:text-indigo-400 shrink-0">{b.gst}</span>}
                                  </span>
                                ))}
                                {roundOffVal !== 0 && (
                                  <span className="inline-flex items-center px-1 py-0.2 rounded text-[7.5px] font-bold border font-mono bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700 max-w-full truncate">
                                    Rnd {roundOffVal > 0 ? `+${roundOffVal}` : roundOffVal}
                                  </span>
                                )}
                              </div>
                            )}
                          </TableCell>
                        )}

                        {/* Grand Total */}
                        <TableCell
                          className="px-1.5 py-1.5 text-right font-bold font-mono text-slate-900 dark:text-white text-[10px] xl:text-[10.5px] leading-tight truncate align-middle"
                          title={`₹${totalExp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        >
                          ₹{totalExp.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </TableCell>

                        {/* Payment Status, Mode & Ref */}
                        <TableCell className="px-1 py-1.5 text-center min-w-0 align-middle">
                          <div className="space-y-0.5 flex flex-col items-center leading-none min-w-0">
                            <div className="flex items-center justify-center gap-0.5 flex-wrap max-w-full">
                              <span className={`inline-flex items-center px-1 py-0.2 rounded-full text-[7.5px] font-bold border uppercase tracking-wider ${
                                status === 'PAID'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                  : status === 'PARTIALLY_PAID'
                                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800'
                                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                              }`}>
                                {status === 'PAID' ? 'PAID' : status === 'PARTIALLY_PAID' ? 'PART' : 'DUE'}
                              </span>
                              <span className="text-[8.5px] font-bold text-slate-700 dark:text-slate-300 truncate">
                                {getPaymentModeShortLabel(exp.paymentMode)}
                              </span>
                              {exp.paymentImage && (
                                <button
                                  type="button"
                                  onClick={() => handlePreviewAttachment({ url: exp.paymentImage, name: `Payment Receipt - ${exp.expenseNumber || exp.title}` })}
                                  className="p-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 shrink-0"
                                  title="View Payment Proof Image"
                                >
                                  <Eye className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                            {status !== 'PAID' ? (
                              <div className="text-[7.5px] font-mono text-amber-600 dark:text-amber-400 font-semibold mt-0.5 max-w-full truncate">
                                P:₹{paidVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })} • D:₹{dueVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                              </div>
                            ) : (
                              <div className="text-[7.5px] font-mono text-emerald-600/80 dark:text-emerald-400/80 mt-0.5 max-w-full truncate">
                                ₹{paidVal.toLocaleString('en-IN', { maximumFractionDigits: 0 })} paid
                              </div>
                            )}
                            {exp.paymentRef && (
                              <div className="text-[7.5px] font-mono text-slate-400 max-w-full truncate" title={exp.paymentRef}>
                                Ref: {exp.paymentRef}
                              </div>
                            )}
                          </div>
                        </TableCell>

                        {/* Attachments */}
                        <TableCell className="px-0.5 py-1.5 text-center align-middle">
                          <button
                            type="button"
                            onClick={() => setViewingAttachmentsExpense(exp)}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[8.5px] font-bold border transition-colors leading-none ${
                              attachmentsCount > 0
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700 hover:text-indigo-600'
                            }`}
                            title={attachmentsCount > 0 ? `View ${attachmentsCount} attachment(s)` : 'No attachments'}
                          >
                            <Paperclip className="w-2.5 h-2.5" />
                            <span>{attachmentsCount}</span>
                          </button>
                        </TableCell>

                        {/* Actions */}
                        <TableCell className="px-1 pr-2 py-1.5 text-center align-middle">
                          <div className="inline-flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => setViewingExpense(exp)}
                              className="p-0.5 rounded text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="View Details"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(exp)}
                              className="p-0.5 rounded text-slate-400 hover:text-amber-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Edit Expense"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSingle(exp.id, exp.title)}
                              className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="Delete Expense"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <tfoot className="bg-indigo-50/50 dark:bg-indigo-950/20 border-t-2 border-indigo-100 dark:border-indigo-900/50 text-[9.5px] xl:text-[10px] font-bold">
                  <tr>
                    <td colSpan={5} className="px-2 py-1.5 text-slate-600 dark:text-slate-300 truncate">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="uppercase tracking-wider">
                          Filtered Total ({sortedExpenses.length} record{sortedExpenses.length === 1 ? '' : 's'})
                        </span>
                        {!hasAnyOptionalCol && (
                          <span className="font-mono text-[9px] text-slate-500 dark:text-slate-400">
                            Base ₹{filteredAnalytics.taxableTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • GST +₹{filteredAnalytics.gstTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        )}
                      </div>
                    </td>
                    {optionalCols.taxable && (
                      <td className="px-1 py-1.5 text-right font-mono text-slate-800 dark:text-slate-200 truncate">
                        ₹{filteredAnalytics.taxableTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    )}
                    {optionalCols.gst && (
                      <td className="px-0.5 py-1.5 text-center font-mono text-indigo-600 dark:text-indigo-400 truncate">
                        +₹{filteredAnalytics.gstTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    )}
                    {optionalCols.charges && (
                      <td className="px-1 py-1.5 font-mono text-[8.5px] text-slate-500 truncate">
                        {filteredAnalytics.totalExtraCharges > 0 ? `+₹${filteredAnalytics.totalExtraCharges.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—'}
                        {filteredAnalytics.totalDiscount > 0 ? ` / -₹${filteredAnalytics.totalDiscount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : ''}
                      </td>
                    )}
                    <td className="px-1.5 py-1.5 text-right font-mono font-black text-indigo-700 dark:text-indigo-300 truncate">
                      ₹{filteredAnalytics.totalSpend.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td colSpan={3} className="px-1.5 py-1.5 text-center font-mono text-[9.5px] truncate">
                      <span className="text-emerald-600 dark:text-emerald-400">Paid ₹{filteredAnalytics.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                      {filteredAnalytics.totalDue > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 ml-1.5">Due ₹{filteredAnalytics.totalDue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setAllAttachmentsModalOpen(true)}
                        className="ml-2 text-[9px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        • {allExpenseAttachments.length} Files
                      </button>
                    </td>
                  </tr>
                </tfoot>
              </Table>
              </div>
            </>
          )}

          {/* Pagination & Footer Totals Summary */}
          {sortedExpenses.length > 0 && (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 px-2.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/30 text-[11px] min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  Showing <strong className="text-slate-800 dark:text-slate-200">{(safeCurrentPage - 1) * itemsPerPage + 1}</strong>–<strong className="text-slate-800 dark:text-slate-200">{Math.min(safeCurrentPage * itemsPerPage, sortedExpenses.length)}</strong> of <strong className="text-slate-800 dark:text-slate-200">{sortedExpenses.length}</strong>
                </span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>
                <span className="font-mono">
                  Page Total: <strong className="text-slate-900 dark:text-white">₹{pageTotals.total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
                </span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400">
                  Paid: <strong>₹{pageTotals.paid.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                </span>
                {pageTotals.due > 0 && (
                  <span className="font-mono text-amber-600 dark:text-amber-400">
                    Due: <strong>₹{pageTotals.due.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
                  </span>
                )}
              </div>
              {totalPages > 1 && (
                <div className="overflow-x-auto max-w-full flex justify-center sm:justify-end">
                  <Pagination
                    currentPage={safeCurrentPage}
                    totalPages={totalPages}
                    onPageChange={setCurrentPage}
                  />
                </div>
              )}
            </div>
          )}
        </div>

      {/* Filter-Synced Interactive Analytics Section */}
      {showAnalytics && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 min-w-0 max-w-full">
          {/* Left Chart Card: Donut / Bar / Trend Switcher (Synced to Filters) */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2.5 sm:p-3 shadow-xs flex flex-col min-w-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <PieChartIcon className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                    {analyticsChartMode === 'trend' ? 'Expense Spend Trend' : 'Expense Category Distribution'}
                  </h4>
                  <p className="text-[10px] text-slate-400 truncate">
                    Live chart updated for {filteredExpenses.length} {hasActiveFilters ? 'filtered' : 'total'} expense{filteredExpenses.length === 1 ? '' : 's'}
                  </p>
                </div>
              </div>

              <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-[10px] font-bold">
                {[
                  { id: 'donut', label: 'Donut' },
                  { id: 'bar', label: 'Bar' },
                  { id: 'trend', label: 'Trend' }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAnalyticsChartMode(tab.id)}
                    className={`px-2 py-0.5 rounded-lg transition-all ${
                      analyticsChartMode === tab.id
                        ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {isListLoading ? (
              <div className="h-48 sm:h-52 flex items-center justify-center">
                <Skeleton className="w-32 h-32 rounded-full" />
              </div>
            ) : chartData.length === 0 ? (
              <div className="h-48 sm:h-52 flex flex-col items-center justify-center text-slate-400 text-xs text-center p-4">
                <PieChartIcon className="w-8 h-8 mb-2 text-slate-300 dark:text-slate-700" />
                <p className="font-semibold text-slate-600 dark:text-slate-300">No matching expense data to chart</p>
                <p className="text-[11px] mt-0.5">Try clearing or adjusting your active table filters.</p>
              </div>
            ) : analyticsChartMode === 'donut' ? (
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center flex-1 min-w-0">
                <div className="sm:col-span-6 h-48 sm:h-52 relative min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={chartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={80}
                        paddingAngle={3}
                        dataKey="value"
                        onClick={(entry) => handleQuickCategoryToggle(entry?.rawCategory)}
                        className="cursor-pointer outline-none"
                      >
                        {chartData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={entry.color}
                            stroke={selectedCategories.includes(entry.rawCategory) ? '#4f46e5' : 'transparent'}
                            strokeWidth={selectedCategories.includes(entry.rawCategory) ? 2 : 0}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val, _name, props) => [
                          `₹${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${props?.payload?.pct || 0}%)`,
                          `${props?.payload?.name || 'Category'} • ${props?.payload?.count || 0} entries`
                        ]}
                        contentStyle={{
                          borderRadius: '10px',
                          fontSize: '11px',
                          background: '#0f172a',
                          color: '#fff',
                          border: '1px solid #334155',
                          boxShadow: '0 10px 25px rgba(0,0,0,0.25)'
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-2">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                      {hasActiveFilters ? 'Filtered' : 'Total'}
                    </span>
                    <span className="text-xs sm:text-sm font-black font-mono text-slate-900 dark:text-white leading-tight">
                      ₹{filteredAnalytics.totalSpend >= 100000
                        ? `${(filteredAnalytics.totalSpend / 100000).toFixed(2)}L`
                        : filteredAnalytics.totalSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </span>
                    <span className="text-[9px] text-slate-400 font-medium">
                      {chartData.length} categor{chartData.length === 1 ? 'y' : 'ies'}
                    </span>
                  </div>
                </div>

                {/* Interactive Category Legend Pills (Click slice or row to filter) */}
                <div className="sm:col-span-6 space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {chartData.map((item) => {
                    const isCatSelected = selectedCategories.includes(item.rawCategory);
                    return (
                      <button
                        key={item.rawCategory}
                        type="button"
                        onClick={() => handleQuickCategoryToggle(item.rawCategory)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-xl border transition-all flex items-center justify-between gap-2 text-[11px] ${
                          isCatSelected
                            ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700'
                            : 'bg-slate-50/60 dark:bg-slate-800/40 border-slate-100 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-800'
                        }`}
                        title="Click to filter by this category"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                          <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">{item.name}</span>
                          <span className="text-[9.5px] font-mono text-slate-400 shrink-0">({item.count})</span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-bold text-slate-900 dark:text-white block leading-tight">
                            ₹{item.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          </span>
                          <span className="text-[9.5px] font-mono text-slate-400">{item.pct}%</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : analyticsChartMode === 'bar' ? (
              <div className="pt-2.5 h-48 sm:h-52 w-full text-xs min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData.slice(0, 8)} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => (v && v.length > 10 ? `${v.slice(0, 10)}…` : v)}
                      interval={0}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => (v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`)}
                    />
                    <Tooltip
                      formatter={(val, _n, p) => [
                        `₹${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })} (${p?.payload?.count || 0} entries)`,
                        'Spend'
                      ]}
                      contentStyle={{
                        borderRadius: '10px',
                        fontSize: '11px',
                        background: '#0f172a',
                        color: '#fff',
                        border: 'none'
                      }}
                    />
                    <Bar
                      dataKey="amount"
                      radius={[6, 6, 0, 0]}
                      onClick={(entry) => handleQuickCategoryToggle(entry?.rawCategory)}
                      className="cursor-pointer"
                    >
                      {chartData.slice(0, 8).map((entry, idx) => (
                        <Cell key={`bar-${idx}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="pt-2.5 h-48 sm:h-52 w-full text-xs min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={filteredAnalytics.spendTrend} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
                    <defs>
                      <linearGradient id="expenseTrendGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="dateLabel" tick={{ fontSize: 10, fill: '#64748b' }} />
                    <YAxis
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => (v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${(v / 1000).toFixed(0)}k` : `₹${v}`)}
                    />
                    <Tooltip
                      formatter={(val, name) => [`₹${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`, name === 'amount' ? 'Total Spend' : 'GST Tax']}
                      contentStyle={{
                        borderRadius: '10px',
                        fontSize: '11px',
                        background: '#0f172a',
                        color: '#fff',
                        border: 'none'
                      }}
                    />
                    <Area type="monotone" dataKey="amount" stroke="#6366f1" strokeWidth={2.5} fill="url(#expenseTrendGrad)" />
                    <Area type="monotone" dataKey="gst" stroke="#10b981" strokeWidth={1.8} fillOpacity={0} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Right Card: Ranked Breakdown (Cost Centers / Payment Modes) Synced to Filters */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-2.5 sm:p-3 shadow-xs flex flex-col min-w-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                    {analyticsBreakdownTab === 'category' ? 'Top Cost Centers' : 'By Payment Mode'}
                  </h4>
                  <p className="text-[10px] text-slate-400 truncate">Click any item to filter table &amp; chart</p>
                </div>
              </div>

              <div className="flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 text-[10.5px] font-bold">
                <button
                  type="button"
                  onClick={() => setAnalyticsBreakdownTab('category')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    analyticsBreakdownTab === 'category'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Categories
                </button>
                <button
                  type="button"
                  onClick={() => setAnalyticsBreakdownTab('mode')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    analyticsBreakdownTab === 'mode'
                      ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  Modes
                </button>
              </div>
            </div>

            {analyticsBreakdownTab === 'category' ? (
              filteredAnalytics.categoryBreakdown.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-xs text-slate-400 italic">
                  No category records match active filters
                </div>
              ) : (
                <div className="pt-3 space-y-2.5 max-h-56 overflow-y-auto pr-1">
                  {filteredAnalytics.categoryBreakdown.slice(0, 6).map((item, idx) => {
                    const maxVal = Math.max(...filteredAnalytics.categoryBreakdown.map(c => c.value), 1);
                    const pctWidth = Math.round((item.value / maxVal) * 100);
                    const isCatActive = selectedCategories.includes(item.rawCategory);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleQuickCategoryToggle(item.rawCategory)}
                        className={`w-full text-left p-2 rounded-xl border transition-all space-y-1.5 text-[11px] ${
                          isCatActive
                            ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
                            : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex justify-between items-center gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                            <span className="truncate">{item.name}</span>
                            <span className="text-[9.5px] font-mono text-slate-400 font-normal">({item.count})</span>
                          </span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                            ₹{item.value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            <span className="text-[9.5px] text-slate-400 font-normal ml-1">({item.pct}%)</span>
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ width: `${pctWidth}%`, backgroundColor: item.color }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )
            ) : filteredAnalytics.paymentModeBreakdown.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-10 text-xs text-slate-400 italic">
                No payment mode data matches active filters
              </div>
            ) : (
              <div className="pt-3 space-y-2.5 max-h-56 overflow-y-auto pr-1">
                {filteredAnalytics.paymentModeBreakdown.map((item) => {
                  const maxVal = Math.max(...filteredAnalytics.paymentModeBreakdown.map(m => m.value), 1);
                  const pctWidth = Math.round((item.value / maxVal) * 100);
                  const isModeActive = paymentModeFilter === item.modeId;
                  return (
                    <button
                      key={item.modeId}
                      type="button"
                      onClick={() => {
                        setPaymentModeFilter(prev => (prev === item.modeId ? 'ALL' : item.modeId));
                        setCurrentPage(1);
                      }}
                      className={`w-full text-left p-2 rounded-xl border transition-all space-y-1.5 text-[11px] ${
                        isModeActive
                          ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700'
                          : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex justify-between items-center gap-2">
                        <span className="font-bold text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                          <span className="truncate">{item.name}</span>
                          <span className="text-[9.5px] font-mono text-slate-400 font-normal">({item.count})</span>
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                          ₹{item.value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          <span className="text-[9.5px] text-slate-400 font-normal ml-1">({item.pct}%)</span>
                        </span>
                      </div>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pctWidth}%`, backgroundColor: item.color }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
      </div>

      {/* =========================================================================
          FAST MULTI-ENTRY GRID MODAL WITH STYLISH SUPPLIER SELECT & CHARGES SUMMARY (SECTION 4)
          FULL SCREEN & FULLY RESPONSIVE FOR ALL DEVICES WITHOUT COLLAPSE
          ========================================================================= */}
      {isMultiModalOpen && (
        <div className={`fixed inset-0 z-50 flex ${isMultiModalFullScreen ? 'p-0' : 'items-center justify-center p-2 sm:p-3'} bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-200`}>
          <div className={`bg-white dark:bg-slate-900 ${isMultiModalFullScreen ? 'w-screen h-screen rounded-none' : 'rounded-2xl w-[97vw] xl:max-w-[1520px] max-h-[96vh]'} flex flex-col border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden transition-all duration-200`}>
            {/* Compact Enterprise Modal Header */}
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-slate-50 via-white to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm">
                  <CreditCard className="w-4 h-4 stroke-[2.5]" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                    {editingExpense ? (
                      <>
                        <span>Edit Expense</span>
                        <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300">
                          {editingExpense.expenseNumber || 'EXP'}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          EDIT MODE
                        </span>
                      </>
                    ) : (
                      <>
                        Record Expenses (Multi-Entry Grid)
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                          SUPPLIER &amp; GST
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-mono flex items-center gap-1">
                          <Hash className="w-3 h-3 text-purple-500" />
                          Next: {candidateExpenseNumber}
                        </span>
                      </>
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
                    {editingExpense
                      ? `Modifying all financial parameters, vendor tags, GST breakdown, ancillary charges & payment details.`
                      : `Enter batch expenses with per-row Charges, Financial Summary & Payment Settlement.`
                    }
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsMultiModalFullScreen(!isMultiModalFullScreen)}
                  className="h-7.5 px-2.5 rounded-lg border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5"
                  title={isMultiModalFullScreen ? "Exit Fullscreen (Windowed View)" : "Maximize to Fullscreen"}
                >
                  {isMultiModalFullScreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="hidden sm:inline">Windowed</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="hidden sm:inline">Full Screen</span>
                    </>
                  )}
                </Button>
                <button
                  type="button"
                  onClick={handleCloseMultiModal}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title="Close Window (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Quick Action Bar */}
            <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {editingExpense && (
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                    <Edit2 className="w-3.5 h-3.5" />
                    Editing: {editingExpense.expenseNumber || 'EXP'}
                  </span>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleAddBatchRow}
                  className="h-7 px-2.5 rounded-lg border-indigo-200 dark:border-indigo-800/80 font-bold text-[11px] bg-indigo-50/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 shadow-2xs"
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Add Row
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleAddMultipleBatchRows(3)}
                  className="h-7 px-2.5 rounded-lg border-slate-200 dark:border-slate-700 font-bold text-[11px] hover:border-indigo-300"
                >
                  <PlusCircle className="w-3 h-3 mr-1 text-slate-400" />
                  +3 Rows
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleAddMultipleBatchRows(5)}
                  className="h-7 px-2.5 rounded-lg border-slate-200 dark:border-slate-700 font-bold text-[11px] hover:border-indigo-300 hidden sm:inline-flex"
                >
                  <PlusCircle className="w-3 h-3 mr-1 text-slate-400" />
                  +5 Rows
                </Button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-slate-500">
                  Ready: <strong className="text-slate-900 dark:text-white font-mono">{batchSummary.validCount}</strong>/{batchRows.length}
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] font-mono">
                  Row #{safeActiveRowIdx + 1}: ₹{activeRowSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="px-2.5 py-0.5 rounded-lg bg-gradient-to-r from-indigo-50 to-purple-50 dark:from-indigo-950/80 dark:to-purple-950/80 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-mono font-black text-xs shadow-2xs">
                  Batch: ₹{batchSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            {/* Scrollable Content: Mobile/Tablet Row Cards + Desktop Zero-Overflow Spreadsheet Grid */}
            <div className="flex-1 overflow-y-auto p-2.5 sm:p-3.5 space-y-3 bg-slate-50/40 dark:bg-slate-950/30">
              {/* Mobile & Tablet Per-Row Cards (< 1024px) */}
              <div className="lg:hidden space-y-2">
                {batchRows.map((row, idx) => {
                  const isSupp = Boolean(row.isSupplierExpense);
                  const isActive = idx === safeActiveRowIdx;
                  const rowFin = rowSummaries[idx] || computeExpenseFinancials(row, idx);
                  const rowChargeBadges = getExpenseChargesBadges(row);
                  const payStatus = rowFin.paymentStatus;

                  return (
                    <div
                      key={row.id}
                      onMouseDown={() => setActiveBatchRowIdx(idx)}
                      onFocusCapture={() => setActiveBatchRowIdx(idx)}
                      className={`rounded-xl border p-2.5 space-y-2 text-xs transition-all bg-white dark:bg-slate-900 ${
                        isActive
                          ? 'border-indigo-500 ring-1 ring-indigo-500/30 shadow-xs'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {/* Row Top Bar */}
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => setActiveBatchRowIdx(idx)}
                            className={`h-6 px-2 rounded-md text-[11px] font-mono font-bold inline-flex items-center gap-1 ${
                              isActive
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Row #{idx + 1}
                          </button>
                          {editingExpense && (
                            <span className={`px-1.5 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider ${
                              row.isExisting && row.existingId === editingExpense.id
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                            }`}>
                              {row.isExisting && row.existingId === editingExpense.id ? 'EDIT' : 'NEW'}
                            </span>
                          )}
                          <span className="font-mono font-black text-xs text-slate-900 dark:text-white truncate">
                            ₹{rowFin.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRowAttachmentModalIdx(idx)}
                            className={`h-6.5 px-1.5 rounded text-[10px] font-bold inline-flex items-center gap-0.5 border ${
                              row.attachments && row.attachments.length > 0
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                            }`}
                            title="Upload Attachments"
                          >
                            <Paperclip className="w-3 h-3" />
                            <span>{row.attachments?.length || 0}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicateBatchRow(idx)}
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-indigo-600"
                            title="Duplicate Row"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveBatchRow(idx)}
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600"
                            title="Delete Row"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Date & Category */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Date *</label>
                          <input
                            type="date"
                            value={row.date}
                            onChange={(e) => handleUpdateBatchRow(idx, 'date', e.target.value)}
                            className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Category *</label>
                          <SearchableSelect
                            value={row.categoryId || row.category}
                            onChange={(e) => handleUpdateBatchRow(idx, 'categorySelect', e.target.value)}
                            className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold"
                          >
                            {activeMasterCategories.map(cat => (
                              <option key={cat.id || cat.name} value={cat.id || cat.name}>
                                {cat.name}{cat.expenseWithSupplier ? ' (Vendor)' : ''}
                              </option>
                            ))}
                          </SearchableSelect>
                        </div>
                      </div>

                      {/* Vendor / Internal Toggle + Select + Invoice # */}
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Vendor &amp; Invoice #</label>
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                          <label className={`inline-flex items-center gap-1 cursor-pointer select-none px-2 h-8 rounded-lg border shrink-0 transition-colors ${
                            isSupp
                              ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/60'
                              : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80'
                          }`}>
                            <input
                              type="checkbox"
                              checked={isSupp}
                              onChange={(e) => handleUpdateBatchRow(idx, 'isSupplierExpense', e.target.checked)}
                              className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                            <span className={`text-[10px] font-extrabold uppercase ${isSupp ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-500'}`}>
                              {isSupp ? 'Vendor' : 'Internal'}
                            </span>
                          </label>
                          {isSupp ? (
                            <>
                              <div className="flex-1 min-w-[150px]">
                                <SupplierSelect
                                  suppliers={suppliers}
                                  value={row.selectedSupplier}
                                  onChange={(s) => handleUpdateBatchRow(idx, 'supplierSelect', s)}
                                  onAddNew={() => {
                                    setTargetRowIdxForNewSupplier(idx);
                                    setShowAddSupplierModal(true);
                                  }}
                                  placeholder="Select vendor..."
                                  isInterStateForSupplier={isInterStateForSupplier}
                                  compact={true}
                                />
                              </div>
                              <input
                                type="text"
                                placeholder="Inv #"
                                value={row.invoiceNo}
                                onChange={(e) => handleUpdateBatchRow(idx, 'invoiceNo', e.target.value)}
                                className="w-24 sm:w-28 h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                              />
                            </>
                          ) : (
                            <input
                              type="text"
                              placeholder="Ref #"
                              value={row.invoiceNo}
                              onChange={(e) => handleUpdateBatchRow(idx, 'invoiceNo', e.target.value)}
                              className="flex-1 min-w-[120px] h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                            />
                          )}
                        </div>
                      </div>

                      {/* Title & Taxable + GST */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-6">
                          <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Title / Purpose *</label>
                          <input
                            type="text"
                            placeholder="PURPOSE (A-Z)..."
                            value={row.title}
                            onChange={(e) => handleUpdateBatchRow(idx, 'title', e.target.value.toUpperCase())}
                            className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium uppercase font-mono"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:col-span-6">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Taxable (₹) *</label>
                            <input
                              type="number"
                              step="0.01"
                              placeholder="0.00"
                              value={row.taxableAmount}
                              onChange={(e) => handleUpdateBatchRow(idx, 'taxableAmount', e.target.value)}
                              className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono font-bold text-right"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">GST %</label>
                            {isSupp ? (
                              <SearchableSelect
                                value={row.gstPercentage}
                                onChange={(e) => handleUpdateBatchRow(idx, 'gstPercentage', Number(e.target.value))}
                                className="w-full h-8 px-2 text-xs rounded-lg border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 font-bold text-center"
                              >
                                <option value={0}>0%</option>
                                <option value={5}>5%</option>
                                <option value={12}>12%</option>
                                <option value={18}>18%</option>
                                <option value={28}>28%</option>
                              </SearchableSelect>
                            ) : (
                              <div className="h-8 px-2 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs text-slate-400 font-mono">
                                0%
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Quick Triggers: Charges & Payment */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFocusRowSection(idx, 'charges');
                          }}
                          className={`h-8 px-2 rounded-lg border text-[10.5px] font-bold flex items-center justify-center gap-1 truncate ${
                            isActive
                              ? 'border-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'
                          }`}
                        >
                          <Calculator className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span className="truncate">
                            {rowChargeBadges.length > 0 ? rowChargeBadges.map(b => b.label).join('+') : 'Edit Charges'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleFocusRowSection(idx, 'payment');
                          }}
                          className={`h-8 px-2 rounded-lg border text-[10.5px] font-bold flex items-center justify-center gap-1 truncate ${
                            isActive
                              ? 'border-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'
                          }`}
                        >
                          <span className={`px-1 py-0.2 rounded text-[8.5px] font-extrabold uppercase shrink-0 ${
                            payStatus === 'PAID'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : payStatus === 'PARTIALLY_PAID'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                          }`}>
                            {payStatus === 'PAID' ? 'PAID' : payStatus === 'PARTIALLY_PAID' ? 'PART' : 'DUE'}
                          </span>
                          <span className="truncate">{getPaymentModeShortLabel(rowFin.paymentMode)}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Zero-Overflow Spreadsheet Grid Table (Desktop >= 1024px) */}
              <div
                className="hidden lg:block border border-slate-200 dark:border-slate-800 rounded-xl overflow-y-auto overflow-x-auto lg:overflow-x-hidden shadow-xs bg-white dark:bg-slate-900"
                style={{
                  maxHeight: isMultiModalFullScreen ? 'calc(100vh - 510px)' : '310px',
                  minHeight: '190px'
                }}
              >
                <table className="w-full text-left text-xs min-w-[960px] lg:min-w-0 lg:table-fixed">
                  <thead className="bg-slate-100/95 dark:bg-slate-950/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider sticky top-0 z-20">
                    <tr>
                      <th className="w-[3%] px-1 py-1.5 text-center">#</th>
                      <th className="w-[11%] px-1 py-1.5">Date *</th>
                      <th className="w-[13%] px-1 py-1.5">Category *</th>
                      <th className="w-[21%] px-1 py-1.5">Vendor &amp; Inv #</th>
                      <th className="w-[20%] px-1 py-1.5">Title / Purpose *</th>
                      <th className="w-[8%] px-1 py-1.5 text-right">Taxable *</th>
                      <th className="w-[5%] px-0.5 py-1.5 text-center">GST</th>
                      <th className="w-[7%] px-1 py-1.5 text-right">Total (₹)</th>
                      <th className="w-[4%] px-0.5 py-1.5 text-center">Charges</th>
                      <th className="w-[4%] px-0.5 py-1.5 text-center">Payment</th>
                      <th className="w-[4%] px-0.5 py-1.5 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 bg-white dark:bg-slate-900">
                    {batchRows.map((row, idx) => {
                      const isSupp = Boolean(row.isSupplierExpense);
                      const isActive = idx === safeActiveRowIdx;
                      const rowFin = rowSummaries[idx] || computeExpenseFinancials(row, idx);
                      const rowChargeBadges = getExpenseChargesBadges(row);
                      const payStatus = rowFin.paymentStatus;

                      return (
                        <tr
                          key={row.id}
                          onMouseDown={() => setActiveBatchRowIdx(idx)}
                          onFocusCapture={() => setActiveBatchRowIdx(idx)}
                          className={`transition-colors align-middle ${
                            isActive
                              ? 'bg-indigo-50/55 dark:bg-indigo-950/35 ring-1 ring-inset ring-indigo-500/40'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/20'
                          }`}
                        >
                          {/* 1. Row Index */}
                          <td className="px-1 py-1 text-center font-mono font-bold">
                            <button
                              type="button"
                              onClick={() => setActiveBatchRowIdx(idx)}
                              className={`h-7 w-7 rounded-md transition-all text-[11px] inline-flex items-center justify-center ${
                                isActive
                                  ? 'bg-indigo-600 text-white shadow-xs'
                                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                              title="Click to edit Charges & Payment for this row"
                            >
                              <span>{idx + 1}</span>
                            </button>
                            {editingExpense && (
                              <div className={`mt-0.5 text-[7.5px] font-black uppercase leading-none ${
                                row.isExisting && row.existingId === editingExpense.id
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}>
                                {row.isExisting && row.existingId === editingExpense.id ? 'EDIT' : 'NEW'}
                              </div>
                            )}
                          </td>

                          {/* 2. Date */}
                          <td className="px-1 py-1">
                            <input
                              type="date"
                              value={row.date}
                              onChange={(e) => handleUpdateBatchRow(idx, 'date', e.target.value)}
                              className="w-full h-7 px-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-medium"
                            />
                          </td>

                          {/* 3. Category */}
                          <td className="px-1 py-1">
                            <SearchableSelect
                              value={row.categoryId || row.category}
                              onChange={(e) => handleUpdateBatchRow(idx, 'categorySelect', e.target.value)}
                              className="w-full h-7 px-1.5 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-semibold truncate"
                            >
                              {activeMasterCategories.map(cat => (
                                <option key={cat.id || cat.name} value={cat.id || cat.name}>
                                  {cat.name}{cat.expenseWithSupplier ? ' (Vendor)' : ''}
                                </option>
                              ))}
                            </SearchableSelect>
                          </td>

                          {/* 4. Vendor & Inv # (Single Horizontal Line) */}
                          <td className="px-1 py-1">
                            <div className="flex items-center gap-1 h-7">
                              <label className={`inline-flex items-center gap-0.5 cursor-pointer select-none px-1 h-7 rounded border shrink-0 transition-colors ${
                                isSupp
                                  ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/60'
                                  : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80'
                              }`} title={isSupp ? "Vendor Expense" : "Internal Expense"}>
                                <input
                                  type="checkbox"
                                  checked={isSupp}
                                  onChange={(e) => handleUpdateBatchRow(idx, 'isSupplierExpense', e.target.checked)}
                                  className="w-3 h-3 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                />
                                <span className={`text-[9px] font-extrabold uppercase ${isSupp ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-500'}`}>
                                  {isSupp ? 'V' : 'I'}
                                </span>
                              </label>
                              {isSupp ? (
                                <>
                                  <div className="flex-1 min-w-0">
                                    <SupplierSelect
                                      suppliers={suppliers}
                                      value={row.selectedSupplier}
                                      onChange={(s) => handleUpdateBatchRow(idx, 'supplierSelect', s)}
                                      onAddNew={() => {
                                        setTargetRowIdxForNewSupplier(idx);
                                        setShowAddSupplierModal(true);
                                      }}
                                      placeholder="Select vendor..."
                                      isInterStateForSupplier={isInterStateForSupplier}
                                      compact={true}
                                    />
                                  </div>
                                  <input
                                    type="text"
                                    placeholder="Inv #"
                                    value={row.invoiceNo}
                                    onChange={(e) => handleUpdateBatchRow(idx, 'invoiceNo', e.target.value)}
                                    className="w-16 h-7 px-1 text-[10px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono shrink-0"
                                  />
                                </>
                              ) : (
                                <>
                                  <div className="flex-1 min-w-0 h-7 px-1.5 rounded border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center text-[10px] text-slate-400 italic truncate">
                                    Internal
                                  </div>
                                  <input
                                    type="text"
                                    placeholder="Ref #"
                                    value={row.invoiceNo}
                                    onChange={(e) => handleUpdateBatchRow(idx, 'invoiceNo', e.target.value)}
                                    className="w-16 h-7 px-1 text-[10px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono shrink-0"
                                  />
                                </>
                              )}
                            </div>
                          </td>

                          {/* 5. Title / Purpose (Single Horizontal Line, Auto-UPPERCASE) */}
                          <td className="px-1 py-1">
                            <input
                              type="text"
                              placeholder="PURPOSE (A-Z)..."
                              value={row.title}
                              onChange={(e) => handleUpdateBatchRow(idx, 'title', e.target.value.toUpperCase())}
                              className="w-full h-7 px-2 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-medium uppercase font-mono truncate leading-none"
                            />
                          </td>

                          {/* 6. Taxable Amount */}
                          <td className="px-1 py-1">
                            <input
                              type="number"
                              step="0.01"
                              placeholder="0.00"
                              value={row.taxableAmount}
                              onChange={(e) => handleUpdateBatchRow(idx, 'taxableAmount', e.target.value)}
                              className="w-full h-7 px-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono font-bold text-right"
                            />
                          </td>

                          {/* 7. GST % */}
                          <td className="px-0.5 py-1 text-center">
                            {isSupp ? (
                              <SearchableSelect
                                value={row.gstPercentage}
                                onChange={(e) => handleUpdateBatchRow(idx, 'gstPercentage', Number(e.target.value))}
                                className="w-full h-7 px-0.5 text-[11px] rounded-md border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-950 text-indigo-700 dark:text-indigo-300 font-bold focus:outline-none text-center"
                              >
                                <option value={0}>0%</option>
                                <option value={5}>5%</option>
                                <option value={12}>12%</option>
                                <option value={18}>18%</option>
                                <option value={28}>28%</option>
                              </SearchableSelect>
                            ) : (
                              <span className="inline-flex h-7 items-center text-[10px] text-slate-400 font-mono">0%</span>
                            )}
                          </td>

                          {/* 8. Total Amount */}
                          <td className="px-1 py-1 text-right font-mono whitespace-nowrap">
                            <div className="font-black text-xs text-slate-900 dark:text-white h-7 flex items-center justify-end leading-none">
                              ₹{rowFin.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                          </td>

                          {/* 9. Charges Trigger */}
                          <td className="px-0.5 py-1 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleFocusRowSection(idx, 'charges');
                              }}
                              className={`w-full h-7 px-1 rounded-md border text-[9px] font-bold transition-all flex items-center justify-center gap-0.5 truncate ${
                                isActive
                                  ? 'border-indigo-400 bg-white dark:bg-slate-900 shadow-xs'
                                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:border-indigo-400'
                              }`}
                              title="Click to enter Shipping, Packing, Loading, Other Charges & Discount"
                            >
                              {rowChargeBadges.length > 0 ? (
                                <span className="px-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-[9px] truncate">
                                  {rowChargeBadges.map(b => b.label).join('+')}
                                </span>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-0.5">
                                  <Calculator className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                                  <span>+Chg</span>
                                </span>
                              )}
                            </button>
                          </td>

                          {/* 10. Payment Trigger */}
                          <td className="px-0.5 py-1 text-center">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleFocusRowSection(idx, 'payment');
                              }}
                              className={`w-full h-7 px-1 rounded-md border text-[9px] font-bold transition-all flex items-center justify-center gap-1 truncate ${
                                isActive
                                  ? 'border-indigo-400 bg-white dark:bg-slate-900 shadow-xs'
                                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/70 hover:border-indigo-400'
                              }`}
                              title="Click to configure Payment Mode & Status"
                            >
                              <span className={`px-1 py-0.2 rounded text-[8px] font-extrabold uppercase shrink-0 ${
                                payStatus === 'PAID'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                  : payStatus === 'PARTIALLY_PAID'
                                  ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400'
                                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                              }`}>
                                {payStatus === 'PAID' ? 'PAID' : payStatus === 'PARTIALLY_PAID' ? 'PART' : 'DUE'}
                              </span>
                              <span className="text-[9px] font-bold text-slate-700 dark:text-slate-300 truncate">
                                {getPaymentModeShortLabel(rowFin.paymentMode)}
                              </span>
                            </button>
                          </td>

                          {/* 11. Files, Duplicate, Delete in a Single Horizontal Line */}
                          <td className="px-0.5 py-1 text-center">
                            <div className="flex items-center justify-center gap-0.5 h-7">
                              <button
                                type="button"
                                onClick={() => setRowAttachmentModalIdx(idx)}
                                className={`h-6 px-1 rounded text-[9px] font-bold inline-flex items-center gap-0.5 border transition-all ${
                                  row.attachments && row.attachments.length > 0
                                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                    : 'bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                                }`}
                                title="Upload Attachments"
                              >
                                <Paperclip className="w-2.5 h-2.5" />
                                <span>{row.attachments?.length || 0}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicateBatchRow(idx)}
                                className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Duplicate Row"
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveBatchRow(idx)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Delete Row"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Unified Active Row Switcher & Quick Copy Strip */}
              <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/60 rounded-xl px-3 py-2 shadow-2xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 mr-1">
                    Active Expense:
                  </span>
                  {batchRows.map((row, idx) => {
                    const isActive = idx === safeActiveRowIdx;
                    const rFin = rowSummaries[idx] || computeExpenseFinancials(row, idx);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => setActiveBatchRowIdx(idx)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-all inline-flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        <span className="font-mono">#{idx + 1}</span>
                        <span className="truncate max-w-[95px] font-medium">
                          {row.title?.trim() || row.category || 'Empty'}
                        </span>
                        <span className={`font-mono text-[10px] ${isActive ? 'text-indigo-100' : 'text-slate-400'}`}>
                          ₹{rFin.grandTotal.toLocaleString('en-IN')}
                        </span>
                        <span className={`text-[8px] uppercase font-extrabold px-1 rounded ${
                          rFin.paymentStatus === 'PAID'
                            ? (isActive ? 'bg-emerald-500/30 text-white' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400')
                            : rFin.paymentStatus === 'PARTIALLY_PAID'
                            ? (isActive ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400')
                            : (isActive ? 'bg-amber-400/30 text-white' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400')
                        }`}>
                          {getPaymentModeShortLabel(rFin.paymentMode)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {batchRows.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyChargesToAllRows}
                      className="h-7 px-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold hover:bg-indigo-100 transition-colors inline-flex items-center gap-1"
                      title="Apply active row's Charges & Discount to all rows"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy Charges to All</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyPaymentToAllRows}
                      className="h-7 px-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold hover:bg-indigo-100 transition-colors inline-flex items-center gap-1"
                      title="Apply active row's Payment Mode & Status to all rows"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy Payment to All</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Balanced 2-Column Enterprise Panel: Section 4 Charges & Section 5 Payment */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-start">
                {/* 4. Per-Row Charges & Financial Summary */}
                <div
                  ref={chargesSectionRef}
                  className="xl:col-span-6 bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/60 rounded-xl p-2.5 shadow-2xs space-y-2 w-full min-w-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <Calculator className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                        4. Charges &amp; Financial Summary
                      </span>
                      <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[9px] font-black">
                        ROW #{safeActiveRowIdx + 1}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                        {activeBatchRow.title?.trim() || 'Untitled'} • {activeBatchRow.isSupplierExpense ? (activeBatchRow.supplierName || 'Vendor') : 'Internal'}
                      </span>
                    </div>
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shrink-0">
                      INR (₹)
                    </span>
                  </div>

                  <ExpenseChargesAndSummarySection
                    values={activeBatchRow}
                    onChangeField={handleUpdateActiveRowField}
                    summary={activeRowSummary}
                    entryCountLabel={`Row #${safeActiveRowIdx + 1}`}
                    compactLayout={true}
                  />
                </div>

                {/* 5. Per-Row Payment & Settlement Details */}
                <div
                  ref={paymentSectionRef}
                  className="xl:col-span-6 bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/60 rounded-xl p-2.5 shadow-2xs space-y-2 w-full min-w-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <CreditCard className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                        5. Payment &amp; Settlement Details
                      </span>
                      <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[9px] font-black">
                        ROW #{safeActiveRowIdx + 1}
                      </span>
                    </div>

                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border uppercase tracking-wider ${
                      activeRowSummary.paymentStatus === 'PAID'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                        : activeRowSummary.paymentStatus === 'PARTIALLY_PAID'
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                    }`}>
                      {activeRowSummary.paymentStatus === 'PAID' ? 'Fully Settled' : activeRowSummary.paymentStatus === 'PARTIALLY_PAID' ? 'Partial Settlement' : 'Unpaid Expense'}
                    </span>
                  </div>

                  <PaymentFieldsSection
                    key={activeBatchRow.id}
                    paymentStatus={activeBatchRow.paymentStatus || 'PAID'}
                    setPaymentStatus={(val) => handleUpdateActiveRowField('paymentStatus', val)}
                    paidAmount={(activeBatchRow.paymentStatus || 'PAID') === 'PAID' ? String(activeRowSummary.grandTotal) : (activeBatchRow.paidAmount ?? '0')}
                    setPaidAmount={(val) => handleUpdateActiveRowField('paidAmount', val)}
                    paymentMode={activeBatchRow.paymentMode || 'CASH'}
                    setPaymentMode={(val) => handleUpdateActiveRowField('paymentMode', val)}
                    paymentRef={activeBatchRow.paymentRef ?? ''}
                    setPaymentRef={(val) => handleUpdateActiveRowField('paymentRef', val)}
                    paymentImage={activeBatchRow.paymentImage ?? null}
                    setPaymentImage={(val) => handleUpdateActiveRowField('paymentImage', val)}
                    paymentNotes={activeBatchRow.paymentNotes ?? ''}
                    setPaymentNotes={(val) => handleUpdateActiveRowField('paymentNotes', val)}
                    totalAmount={activeRowSummary.grandTotal}
                    isCompact={true}
                  />
                </div>
              </div>
            </div>

            {/* Compact Modal Footer */}
            <div className="px-3 sm:px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shadow-sm shrink-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-bold font-mono text-[11px]">
                  {batchSummary.validCount} Valid Row{batchSummary.validCount !== 1 ? 's' : ''}
                </span>
                {batchSummary.validCount > 0 && (
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold font-mono text-[11px]">
                    Paid: ₹{batchSummary.totalPaid.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    {batchSummary.totalDue > 0 ? ` • Due: ₹${batchSummary.totalDue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : ''}
                  </span>
                )}
                <span className="hidden lg:inline text-[11px]">• Per-expense Charges &amp; Payment Modes saved independently</span>
              </div>

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCloseMultiModal}
                  className="rounded-xl border-slate-300 dark:border-slate-700 text-xs font-bold h-8.5 px-4 hover:bg-slate-100 w-full sm:w-auto"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={handleSaveBatchExpenses}
                  disabled={bulkCreateMutation.isPending || updateMutation.isPending || isSavingMixed || batchSummary.validCount === 0}
                  className="rounded-xl text-xs font-black h-8.5 px-4 sm:px-5 bg-gradient-to-r from-indigo-600 via-indigo-700 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-md hover:shadow-indigo-500/25 transition-all flex items-center justify-center gap-1.5 w-full sm:w-auto"
                >
                  {bulkCreateMutation.isPending || updateMutation.isPending || isSavingMixed ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {isSavingMixed
                          ? 'Updating & Saving...'
                          : editingExpense
                          ? 'Updating Expense...'
                          : 'Saving Expenses...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>
                        {editingExpense
                          ? batchSummary.newValidCount > 0 && batchSummary.existingValidCount > 0
                            ? `Update 1 + Add ${batchSummary.newValidCount} New • ₹${batchSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                            : batchSummary.newValidCount > 0
                            ? `Save ${batchSummary.newValidCount} New Expense${batchSummary.newValidCount !== 1 ? 's' : ''} • ₹${batchSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                            : `Update Expense • ₹${batchSummary.existingTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                          : `Save (${batchSummary.validCount} Expense${batchSummary.validCount !== 1 ? 's' : ''}) • ₹${batchSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                        }
                      </span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ROW ATTACHMENTS MODAL (Inside Multi-Entry Grid)
          ========================================================================= */}
      {rowAttachmentModalIdx !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 bg-black/50 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h4 className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider">
                  Attachments: Row #{rowAttachmentModalIdx + 1}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setRowAttachmentModalIdx(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Upload Area */}
            <div>
              <Label className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>Upload Receipts / Invoices (PDF, PNG, JPG, WEBP)</span>
                {isUploadingAttachments && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">
                    <Loader2 className="w-3 h-3 animate-spin" /> Uploading...
                  </span>
                )}
              </Label>
              <div className="border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl p-4 text-center hover:bg-slate-50 dark:hover:bg-slate-850 transition-colors">
                <input
                  type="file"
                  multiple
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => handleUploadRowAttachments(e, rowAttachmentModalIdx)}
                  id="rowFileInput"
                  className="hidden"
                />
                <label htmlFor="rowFileInput" className="cursor-pointer block">
                  <Upload className="w-6 h-6 mx-auto text-indigo-500 mb-1" />
                  <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    Click to select multiple files
                  </span>
                  <p className="text-[10px] text-slate-400 mt-0.5">Maximum 25MB per file</p>
                </label>
              </div>
            </div>

            {/* List of uploaded files */}
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {(batchRows[rowAttachmentModalIdx]?.attachments || []).length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-3 italic">
                  No attachments added yet (optional).
                </p>
              ) : (
                (batchRows[rowAttachmentModalIdx]?.attachments || []).map((file, fIdx) => (
                  <div
                    key={file.id || fIdx}
                    className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1 mr-2">
                      {file.type?.includes('pdf') ? (
                        <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-emerald-500 shrink-0" />
                      )}
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">{file.name || file.originalName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePreviewAttachment(file)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 transition-colors shadow-2xs"
                        title="View Attachment"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveRowAttachment(rowAttachmentModalIdx, file)}
                        className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        title="Remove file from server"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <Button
                type="button"
                onClick={() => setRowAttachmentModalIdx(null)}
                className="h-8 px-4 text-xs font-bold bg-indigo-600 text-white rounded-lg"
              >
                Done
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Legacy Single Edit Modal replaced by Multi-Entry Create/Edit Grid */}
      {false && editingExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
            <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/60 dark:bg-slate-950/60">
              <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                <Edit2 className="w-3.5 h-3.5 text-indigo-500" />
                Edit Expense Record
              </h3>
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <form onSubmit={handleSubmitEdit(onEditSubmit)} className="p-5 space-y-3.5 overflow-y-auto text-xs flex-1">
              {/* 0. Running Expense Number */}
              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-slate-500 uppercase flex items-center justify-between">
                  <span>Running Expense #</span>
                  <span className="text-[9px] font-mono text-slate-400">System Tracked Identifier</span>
                </Label>
                <Input
                  {...registerEdit('expenseNumber')}
                  placeholder="e.g. EXP-000001"
                  className="h-8 text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 rounded-lg bg-indigo-50/40 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800"
                />
              </div>

              {/* 1. Date */}
              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-slate-500 uppercase">1. Date *</Label>
                <Controller
                  control={controlEdit}
                  name="date"
                  rules={{ required: 'Date is required' }}
                  render={({ field }) => (
                    <DatePicker
                      value={field.value}
                      onChange={(date) => field.onChange(date ? date.toISOString().split('T')[0] : '')}
                      triggerClassName="h-8 text-xs rounded-lg"
                    />
                  )}
                />
                {editErrors.date && <span className="text-[10px] text-rose-500">{editErrors.date.message}</span>}
              </div>

              {/* 2. Category (Expense Master Dynamic) */}
              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-slate-500 uppercase flex items-center justify-between">
                  <span>2. Category (Expense Master) *</span>
                </Label>
                <Controller
                  control={controlEdit}
                  name="categoryId"
                  rules={{ required: 'Category is required' }}
                  render={({ field }) => (
                    <SearchableSelect
                      value={field.value}
                      onChange={(e) => {
                        field.onChange(e.target.value);
                        const sel = activeMasterCategories.find(c => c.id === e.target.value);
                        if (sel) {
                          setValueEdit('category', sel.name);
                          if (sel.expenseWithSupplier) {
                            setValueEdit('isSupplierExpense', true);
                            if (sel.defaultGstRate != null) setValueEdit('gstPercentage', Number(sel.defaultGstRate));
                            if (sel.hsnSacCode) setValueEdit('hsnSacCode', sel.hsnSacCode);
                          }
                        }
                      }}
                      className="w-full h-8.5 px-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium"
                    >
                      <option value="">Select Category...</option>
                      {activeMasterCategories.map(cat => (
                        <option key={cat.id || cat.name} value={cat.id || cat.name}>
                          {cat.name} {cat.expenseWithSupplier ? '(Supplier)' : ''}
                        </option>
                      ))}
                    </SearchableSelect>
                  )}
                />
                {editErrors.categoryId && <span className="text-[10px] text-rose-500">{editErrors.categoryId.message}</span>}
              </div>

              {/* 3. With Supplier Checkbox Toggle */}
              <div className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    {...registerEdit('isSupplierExpense')}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                  />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                    Expense with Supplier (Vendor Billing & GST)
                  </span>
                </label>
              </div>

              {/* Supplier Selection Fields (If with supplier) */}
              {editIsSupplierExpense && (
                <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/30 dark:bg-indigo-950/20 space-y-2.5">
                  <div>
                    <Label className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase block mb-1">
                      Supplier / Vendor *
                    </Label>
                    <SupplierSelect
                      suppliers={suppliers}
                      value={suppliers.find(s => s.id === editSupplierId) || (watchEdit('supplierName') ? { id: editSupplierId, name: watchEdit('supplierName'), gstin: watchEdit('supplierGstin') } : null)}
                      onChange={(s) => {
                        setValueEdit('supplierId', s?.id || '');
                        setValueEdit('supplierName', s?.name || '');
                        setValueEdit('supplierGstin', s?.gstin || '');
                        setValueEdit('isInterState', isInterStateForSupplier(s));
                      }}
                      onAddNew={() => setShowAddSupplierModal(true)}
                      isInterStateForSupplier={isInterStateForSupplier}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-[10px] font-bold text-slate-500 uppercase">Invoice / Bill #</Label>
                      <Input
                        {...registerEdit('invoiceNo')}
                        placeholder="e.g. INV-1049"
                        className="h-8 text-xs font-mono rounded-lg"
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] font-bold text-slate-500 uppercase">Invoice Date</Label>
                      <Input
                        type="date"
                        {...registerEdit('invoiceDate')}
                        className="h-8 text-xs font-medium rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 4. Title / Purpose */}
              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-slate-500 uppercase">Title / Purpose *</Label>
                <Input
                  {...registerEdit('title', {
                    required: 'Title is required',
                    onChange: (e) => {
                      setValueEdit('title', e.target.value.toUpperCase());
                    }
                  })}
                  placeholder="e.g. TRAVEL EXPENSE, PURCHASE EXPENSE, FREIGHT..."
                  className="h-8 text-xs rounded-lg uppercase"
                />
                {editErrors.title && <span className="text-[10px] text-rose-500">{editErrors.title.message}</span>}
              </div>

              {/* 5. Taxable Amount & GST Rate */}
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-slate-500 uppercase">Taxable Amount (₹) *</Label>
                  <Input
                    type="number"
                    step="0.01"
                    {...registerEdit('taxableAmount', { required: 'Taxable amount is required' })}
                    className="h-8 text-xs font-mono font-bold rounded-lg"
                  />
                  {editErrors.taxableAmount && <span className="text-[10px] text-rose-500">{editErrors.taxableAmount.message}</span>}
                </div>

                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-slate-500 uppercase">GST Rate %</Label>
                  <SearchableSelect
                    {...registerEdit('gstPercentage')}
                    value={editGstPercentage ?? 0}
                    onChange={(e) => setValueEdit('gstPercentage', e.target.value, { shouldValidate: true, shouldDirty: true })}
                    className="w-full h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-bold text-indigo-600"
                  >
                    <option value={0}>0% GST</option>
                    <option value={5}>5% GST</option>
                    <option value={12}>12% GST</option>
                    <option value={18}>18% GST</option>
                    <option value={28}>28% GST</option>
                  </SearchableSelect>
                </div>
              </div>

              {/* 6. Reference / Notes */}
              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-slate-500 uppercase">Reference Note</Label>
                <textarea
                  {...registerEdit('notes')}
                  rows={2}
                  placeholder="Optional reference number or extra details"
                  className="w-full p-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 resize-none"
                />
              </div>

              {/* 7. Per-Expense Charges & Financial Summary */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 space-y-3">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/70 dark:border-slate-800">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Calculator className="w-3.5 h-3.5 text-indigo-500" />
                    Charges & Financial Summary
                  </span>
                  <span className="font-mono text-xs font-black text-indigo-600 dark:text-indigo-400">
                    ₹{editFinancialSummary.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <ExpenseChargesAndSummarySection
                  values={editChargesPayment}
                  onChangeField={handleUpdateEditExtraField}
                  summary={editFinancialSummary}
                  entryCountLabel={editTitle || editingExpense?.title || '1 expense'}
                  showRemarks={false}
                />
              </div>

              {/* 8. Payment & Settlement Details (PO Compatible) */}
              <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/40 space-y-3">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/70 dark:border-slate-800">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
                    Payment & Settlement Details
                  </span>
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border uppercase ${
                    editChargesPayment.paymentStatus === 'PAID'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-800'
                      : editChargesPayment.paymentStatus === 'PARTIALLY_PAID'
                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-400 dark:border-indigo-800'
                      : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-800'
                  }`}>
                    {editChargesPayment.paymentStatus || 'PAID'}
                  </span>
                </div>
                <PaymentFieldsSection
                  key={editingExpense.id}
                  paymentStatus={editChargesPayment.paymentStatus || 'PAID'}
                  setPaymentStatus={(val) => handleUpdateEditExtraField('paymentStatus', val)}
                  paidAmount={editChargesPayment.paymentStatus === 'PAID' ? String(editFinancialSummary.grandTotal) : (editChargesPayment.paidAmount ?? '0')}
                  setPaidAmount={(val) => handleUpdateEditExtraField('paidAmount', val)}
                  paymentMode={editChargesPayment.paymentMode || 'CASH'}
                  setPaymentMode={(val) => handleUpdateEditExtraField('paymentMode', val)}
                  paymentRef={editChargesPayment.paymentRef ?? ''}
                  setPaymentRef={(val) => handleUpdateEditExtraField('paymentRef', val)}
                  paymentImage={editChargesPayment.paymentImage ?? null}
                  setPaymentImage={(val) => handleUpdateEditExtraField('paymentImage', val)}
                  paymentNotes={editChargesPayment.paymentNotes ?? ''}
                  setPaymentNotes={(val) => handleUpdateEditExtraField('paymentNotes', val)}
                  totalAmount={editFinancialSummary.grandTotal}
                  isCompact={true}
                />
              </div>

              {/* Attachments */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <Label className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
                    <Paperclip className="w-3 h-3 text-indigo-500" />
                    <span>Attachments ({editAttachments.length})</span>
                  </Label>
                  <label
                    htmlFor="editFileInput"
                    className="cursor-pointer text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Add Files
                  </label>
                  <input
                    type="file"
                    id="editFileInput"
                    multiple
                    accept=".pdf,image/png,image/jpeg,image/webp"
                    onChange={handleUploadEditAttachments}
                    className="hidden"
                  />
                </div>

                {editAttachments.length > 0 && (
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {editAttachments.map((att, aIdx) => (
                      <div
                        key={att.id || aIdx}
                        className="flex items-center justify-between p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-xs"
                      >
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate mr-2">{att.name || att.originalName}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePreviewAttachment(att)}
                            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800"
                            title="View Attachment"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveEditAttachment(att)}
                            className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submit Buttons */}
              <div className="flex space-x-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingExpense(null)}
                  className="w-1/2 h-8 text-xs font-bold rounded-lg"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="w-1/2 h-8 text-xs font-bold rounded-lg bg-indigo-600 text-white"
                >
                  {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          ATTACHMENT VIEWER & MANAGER MODAL
          ========================================================================= */}
      {viewingAttachmentsExpense && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Paperclip className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    Expense Attachments
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    "{viewingAttachmentsExpense.title}" • ₹{parseFloat(viewingAttachmentsExpense.totalAmount || viewingAttachmentsExpense.amount).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setViewingAttachmentsExpense(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 max-h-72">
              {viewingAttachmentsExpense.paymentImage && (
                <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/30 flex items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <ImageIcon className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div className="min-w-0">
                      <span className="font-bold text-xs text-slate-900 dark:text-white truncate block">
                        Payment Proof Receipt ({viewingAttachmentsExpense.expenseNumber || 'EXP'})
                      </span>
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">Payment Attachment</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePreviewAttachment({ url: viewingAttachmentsExpense.paymentImage, name: `Payment Receipt - ${viewingAttachmentsExpense.expenseNumber || viewingAttachmentsExpense.title}` })}
                      className="h-7 px-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 inline-flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                  </div>
                </div>
              )}

              {(!viewingAttachmentsExpense.attachments || viewingAttachmentsExpense.attachments.length === 0) && !viewingAttachmentsExpense.paymentImage ? (
                <div className="text-center py-8 text-slate-400">
                  <Paperclip className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700 mb-1" />
                  <p className="text-xs font-semibold">No attachments yet</p>
                </div>
              ) : (
                (viewingAttachmentsExpense.attachments || []).map((file, idx) => {
                  const fullUrl = getFileUrl(file.url);
                  return (
                    <div
                      key={file.id || idx}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shadow-2xs"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <FileText className="w-5 h-5 text-indigo-500 shrink-0" />
                        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {file.name || file.originalName || 'Document'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePreviewAttachment(file)}
                          className="h-7 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 inline-flex items-center gap-1 transition-colors shadow-2xs"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                        <a
                          href={fullUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                          title="Open Original in New Window"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setViewingAttachmentsExpense(null);
                  setAllAttachmentsModalOpen(true);
                }}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                View All Expense Attachments ({allExpenseAttachments.length}) →
              </button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setViewingAttachmentsExpense(null)}
                className="h-8 px-3 rounded-lg"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          VIEW EXPENSE DETAILS MODAL (FULL SCREEN CAPABLE & COMPREHENSIVE VIEW)
          ========================================================================= */}
      {viewingExpense && (
        <div className={`fixed inset-0 z-50 flex ${isViewFullScreen ? 'p-0' : 'items-center justify-center p-2 sm:p-4'} bg-black/60 backdrop-blur-xs animate-in fade-in duration-150`}>
          <div className={`bg-white dark:bg-slate-900 ${isViewFullScreen ? 'w-screen h-screen rounded-none' : 'rounded-2xl max-w-4xl w-full max-h-[92vh]'} border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden transition-all duration-200`}>
            {/* Header */}
            <div className="px-3 sm:px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-2 bg-gradient-to-r from-slate-50 via-white to-slate-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900 shrink-0">
                  <FileText className="w-4 h-4 stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      Expense Overview &amp; Verification
                    </h3>
                    <span className="font-mono text-xs font-black px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300">
                      {viewingExpense.expenseNumber || 'EXP-000001'}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getCategoryMeta(viewingExpense.category).bg}`}>
                      {viewingExpense.category || 'General'}
                      {viewingExpense.expenseCategory?.code ? ` (${viewingExpense.expenseCategory.code})` : ''}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                        viewingExpense.paymentStatus === 'PAID'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                          : viewingExpense.paymentStatus === 'PARTIALLY_PAID'
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                      }`}
                    >
                      {viewingExpense.paymentStatus || 'PAID'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Date: {viewingExpense.date ? new Date(viewingExpense.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                    {viewingExpense.user?.name ? ` • Recorded by ${viewingExpense.user.name}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsViewFullScreen(!isViewFullScreen)}
                  className="h-7.5 px-2.5 rounded-lg border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5"
                  title={isViewFullScreen ? "Exit Fullscreen (Windowed)" : "Full Screen View"}
                >
                  {isViewFullScreen ? (
                    <>
                      <Minimize2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="hidden sm:inline">Windowed</span>
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="hidden sm:inline">Full Screen</span>
                    </>
                  )}
                </Button>
                <button
                  type="button"
                  onClick={() => setViewingExpense(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title="Close (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Content: 2-column layout */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                {/* Left Column (md:col-span-6): Details, Supplier, Attachments, Notes */}
                <div className="md:col-span-6 space-y-3">
                  {/* Title / Purpose Card */}
                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Title / Purpose *
                    </span>
                    <h2 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-tight">
                      {viewingExpense.title}
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 text-[11px] border-t border-slate-100 dark:border-slate-800/80">
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Category &amp; Cost Center:</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300 break-words">
                          {viewingExpense.category}
                          {viewingExpense.expenseCategory?.code && (
                            <span className="ml-1 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                              [{viewingExpense.expenseCategory.code}]
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-slate-400 block text-[10px]">Expense Date:</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {viewingExpense.date ? new Date(viewingExpense.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                        </span>
                      </div>
                      {viewingExpense.hsnSacCode && (
                        <div className="min-w-0">
                          <span className="text-slate-400 block text-[10px]">HSN / SAC Code:</span>
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{viewingExpense.hsnSacCode}</span>
                        </div>
                      )}
                      {viewingExpense.user && (
                        <div className="min-w-0">
                          <span className="text-slate-400 block text-[10px]">Recorded By:</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300 break-words">
                            {viewingExpense.user.name || 'User'}
                            {viewingExpense.user.email && <span className="text-[10px] text-slate-400 block truncate">{viewingExpense.user.email}</span>}
                          </span>
                        </div>
                      )}
                      {viewingExpense.createdAt && (
                        <div className="min-w-0">
                          <span className="text-slate-400 block text-[10px]">Created At:</span>
                          <span className="font-mono text-[10px] text-slate-500">{new Date(viewingExpense.createdAt).toLocaleString('en-IN')}</span>
                        </div>
                      )}
                      {viewingExpense.updatedAt && (
                        <div className="min-w-0">
                          <span className="text-slate-400 block text-[10px]">Last Updated:</span>
                          <span className="font-mono text-[10px] text-slate-500">{new Date(viewingExpense.updatedAt).toLocaleString('en-IN')}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Supplier & Invoice Card */}
                  {(viewingExpense.isSupplierExpense || viewingExpense.supplierName) ? (
                    <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-indigo-100 dark:border-indigo-900/50 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between pb-1.5 border-b border-indigo-50 dark:border-indigo-950">
                        <span className="text-[10px] font-black text-indigo-700 dark:text-indigo-400 uppercase flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                          Supplier &amp; Tax Invoice Details
                        </span>
                        {viewingExpense.invoiceNo && (
                          <span className="font-mono text-[10px] font-black px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            Inv #{viewingExpense.invoiceNo}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{viewingExpense.supplierName || 'Unknown Vendor'}</p>
                        <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                          <div>
                            <span className="text-slate-400 text-[10px] block">Supplier GSTIN:</span>
                            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                              {viewingExpense.supplierGstin || 'Not Available (Unregistered)'}
                            </span>
                          </div>
                          {viewingExpense.invoiceDate && (
                            <div>
                              <span className="text-slate-400 text-[10px] block">Invoice Date:</span>
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {new Date(viewingExpense.invoiceDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500 flex items-center gap-2">
                      <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Internal Operational Expense (Non-Supplier Direct Entry)</span>
                    </div>
                  )}

                  {/* Payment Receipt / Proof Photo */}
                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-2">
                    <span className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-indigo-500" />
                      Payment Receipt / Proof Photo
                    </span>
                    {viewingExpense.paymentImage ? (
                      <div className="flex items-center gap-3 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                        <img
                          src={resolvePaymentImageUrl(viewingExpense.paymentImage)}
                          alt="Payment Receipt"
                          className="w-14 h-14 object-cover rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer shadow-2xs hover:opacity-90 transition-opacity"
                          onClick={() => handlePreviewAttachment({ url: viewingExpense.paymentImage, name: `Receipt-${viewingExpense.expenseNumber || 'EXP'}` })}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">Payment Voucher / Receipt</p>
                          <p className="text-[10px] text-slate-400">Click to view full image</p>
                          <button
                            type="button"
                            onClick={() => handlePreviewAttachment({ url: viewingExpense.paymentImage, name: `Receipt-${viewingExpense.expenseNumber || 'EXP'}` })}
                            className="mt-1 h-6 px-2 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold inline-flex items-center gap-1 transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                            View Full Photo
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400 italic py-1">No payment receipt photo attached.</p>
                    )}
                  </div>

                  {/* Supporting Attachments */}
                  <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-2">
                    <span className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-indigo-500" />
                      Supporting Files &amp; Attachments ({viewingExpense.attachments?.length || 0})
                    </span>
                    {viewingExpense.attachments?.length > 0 ? (
                      <div className="space-y-1.5">
                        {viewingExpense.attachments.map((file, idx) => (
                          <div
                            key={file.id || idx}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2"
                          >
                            <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate flex items-center gap-1.5">
                              <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              {file.name || file.originalName || 'Document'}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handlePreviewAttachment(file)}
                                className="h-6 px-2 rounded border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 inline-flex items-center gap-1 shadow-2xs"
                              >
                                <Eye className="w-3 h-3" />
                                View
                              </button>
                              <a
                                href={getFileUrl(file.url)}
                                target="_blank"
                                rel="noreferrer"
                                className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center"
                                title="Open in New Window"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400 italic py-1">No file attachments associated.</p>
                    )}
                  </div>

                  {/* Notes / Remarks */}
                  {viewingExpense.notes && (
                    <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-1">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Notes / Remarks</span>
                      <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{viewingExpense.notes}</p>
                    </div>
                  )}
                </div>

                {/* Right Column (md:col-span-6): Financial & Tax Ledger, Payment Settlement */}
                <div className="md:col-span-6 space-y-3">
                  {/* Financial & GST Breakdown Ledger */}
                  <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-2.5">
                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                        <Calculator className="w-3.5 h-3.5 text-indigo-500" />
                        Financial &amp; GST Tax Ledger
                      </span>
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        INR (₹)
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between items-center text-slate-600 dark:text-slate-300">
                        <span>Taxable Value (Base):</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          ₹{Number(viewingExpense.taxableAmount || viewingExpense.amount || 0).toFixed(2)}
                        </span>
                      </div>

                      {Number(viewingExpense.discountAmount || 0) > 0 && (
                        <div className="flex justify-between items-center text-emerald-600 dark:text-emerald-400">
                          <span>Discount Applied:</span>
                          <span className="font-mono font-bold">-₹{Number(viewingExpense.discountAmount).toFixed(2)}</span>
                        </div>
                      )}

                      {/* Ancillary Charges */}
                      {Number(viewingExpense.shippingAmount || 0) > 0 && (
                        <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                          <span>
                            Freight / Shipping {viewingExpense.shippingGstApplicable ? `(GST ${Number(viewingExpense.shippingGstRate ?? 18)}% = +₹${((Number(viewingExpense.shippingAmount) * Number(viewingExpense.shippingGstRate ?? 18)) / 100).toFixed(2)})` : '(No GST)'}:
                          </span>
                          <span className="font-mono">₹{Number(viewingExpense.shippingAmount).toFixed(2)}</span>
                        </div>
                      )}

                      {Number(viewingExpense.packingAmount || 0) > 0 && (
                        <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                          <span>
                            Packaging {viewingExpense.packingGstApplicable ? `(GST ${Number(viewingExpense.packingGstRate ?? 18)}% = +₹${((Number(viewingExpense.packingAmount) * Number(viewingExpense.packingGstRate ?? 18)) / 100).toFixed(2)})` : '(No GST)'}:
                          </span>
                          <span className="font-mono">₹{Number(viewingExpense.packingAmount).toFixed(2)}</span>
                        </div>
                      )}

                      {Number(viewingExpense.loadingAmount || 0) > 0 && (
                        <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                          <span>
                            Loading &amp; Unloading {viewingExpense.loadingGstApplicable ? `(GST ${Number(viewingExpense.loadingGstRate ?? 18)}% = +₹${((Number(viewingExpense.loadingAmount) * Number(viewingExpense.loadingGstRate ?? 18)) / 100).toFixed(2)})` : '(No GST)'}:
                          </span>
                          <span className="font-mono">₹{Number(viewingExpense.loadingAmount).toFixed(2)}</span>
                        </div>
                      )}

                      {Number(viewingExpense.otherCharges || 0) > 0 && (
                        <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                          <span>
                            {viewingExpense.otherChargesLabel || 'Other Charges'} {viewingExpense.otherChargesGstApplicable ? `(GST ${Number(viewingExpense.otherChargesGstRate ?? 18)}% = +₹${((Number(viewingExpense.otherCharges) * Number(viewingExpense.otherChargesGstRate ?? 18)) / 100).toFixed(2)})` : '(No GST)'}:
                          </span>
                          <span className="font-mono">₹{Number(viewingExpense.otherCharges).toFixed(2)}</span>
                        </div>
                      )}

                      {/* GST Tax Breakdown */}
                      {(Number(viewingExpense.gstPercentage || 0) > 0 || (Number(viewingExpense.cgstAmount || 0) + Number(viewingExpense.sgstAmount || 0) + Number(viewingExpense.igstAmount || 0)) > 0) && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                          <div className="flex justify-between items-center text-slate-500">
                            <span>GST Mode:</span>
                            <span className="font-bold text-indigo-600 dark:text-indigo-400 font-mono">
                              {viewingExpense.isInterState ? 'Interstate (IGST)' : 'Intrastate (CGST + SGST)'} • {Number(viewingExpense.gstPercentage || 0)}%
                            </span>
                          </div>

                          {viewingExpense.isInterState ? (
                            <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                              <span>IGST Amount:</span>
                              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                ₹{Number(viewingExpense.igstAmount || 0).toFixed(2)}
                              </span>
                            </div>
                          ) : (
                            <>
                              <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                                <span>CGST Amount:</span>
                                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                  ₹{Number(viewingExpense.cgstAmount || 0).toFixed(2)}
                                </span>
                              </div>
                              <div className="flex justify-between items-center text-slate-600 dark:text-slate-400">
                                <span>SGST Amount:</span>
                                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                  ₹{Number(viewingExpense.sgstAmount || 0).toFixed(2)}
                                </span>
                              </div>
                            </>
                          )}
                          <div className="flex justify-between items-center text-slate-500 text-[11px]">
                            <span>Total GST Tax:</span>
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                              ₹{(Number(viewingExpense.cgstAmount || 0) + Number(viewingExpense.sgstAmount || 0) + Number(viewingExpense.igstAmount || 0)).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      )}

                      {Number(viewingExpense.roundOff || 0) !== 0 && (
                        <div className="flex justify-between items-center text-slate-500 text-[11px] pt-1">
                          <span>Round Off Adjustment:</span>
                          <span className="font-mono font-semibold">
                            {Number(viewingExpense.roundOff) > 0 ? '+' : ''}₹{Number(viewingExpense.roundOff).toFixed(2)}
                          </span>
                        </div>
                      )}

                      {/* Grand Total */}
                      <div className="pt-2.5 mt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2 bg-indigo-50/50 dark:bg-indigo-950/30 p-2.5 rounded-xl">
                        <div>
                          <span className="font-black text-slate-900 dark:text-white uppercase text-xs block">
                            Net Grand Total
                          </span>
                          <span className="text-[10px] text-slate-400">Inclusive of all taxes &amp; charges</span>
                        </div>
                        <span className="text-lg sm:text-xl font-black font-mono text-indigo-600 dark:text-indigo-400">
                          ₹{Number(viewingExpense.totalAmount || viewingExpense.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Payment & Settlement Card */}
                  <div className="p-3.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-2.5">
                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] font-black text-slate-800 dark:text-slate-100 uppercase tracking-wider flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
                        Payment &amp; Settlement Details
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${
                          viewingExpense.paymentStatus === 'PAID'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                            : viewingExpense.paymentStatus === 'PARTIALLY_PAID'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                        }`}
                      >
                        {viewingExpense.paymentStatus || 'PAID'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      <div className="min-w-0 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 block uppercase font-bold">Payment Mode</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block truncate">
                          {getPaymentModeShortLabel(viewingExpense.paymentMode || 'CASH')}
                        </span>
                      </div>
                      <div className="min-w-0 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 block uppercase font-bold">Paid Amount</span>
                        <span className="font-black font-mono text-emerald-600 dark:text-emerald-400 mt-0.5 block truncate">
                          ₹{Number(viewingExpense.paidAmount ?? (viewingExpense.paymentStatus === 'UNPAID' ? 0 : (viewingExpense.totalAmount || viewingExpense.amount || 0))).toFixed(2)}
                        </span>
                      </div>
                      <div className="min-w-0 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                        <span className="text-[10px] text-slate-400 block uppercase font-bold">Balance Due</span>
                        <span className="font-black font-mono text-amber-600 dark:text-amber-400 mt-0.5 block truncate">
                          ₹{Math.max(0, Number(viewingExpense.totalAmount || viewingExpense.amount || 0) - Number(viewingExpense.paidAmount ?? (viewingExpense.paymentStatus === 'UNPAID' ? 0 : (viewingExpense.totalAmount || viewingExpense.amount || 0)))).toFixed(2)}
                        </span>
                      </div>

                      {viewingExpense.paymentRef && (
                        <div className="sm:col-span-3 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Reference / Cheque / UTR #</span>
                          <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200 mt-0.5 block break-all">
                            {viewingExpense.paymentRef}
                          </span>
                        </div>
                      )}

                      {viewingExpense.paymentNotes && (
                        <div className="sm:col-span-3 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
                          <span className="text-[10px] text-slate-400 block uppercase font-bold">Payment Notes</span>
                          <span className="text-xs text-slate-700 dark:text-slate-300 mt-0.5 block break-words">
                            {viewingExpense.paymentNotes}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-3 sm:px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 shrink-0">
              <Button
                type="button"
                onClick={() => {
                  const exp = viewingExpense;
                  setViewingExpense(null);
                  handleOpenEditModal(exp);
                }}
                className="h-8 px-3.5 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-lg flex items-center gap-1.5 shadow-xs transition-all active:scale-[0.98]"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Edit This Expense
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => setViewingExpense(null)}
                className="h-8 px-4 text-xs font-bold rounded-lg border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          QUICK ADD SUPPLIER MODAL (Opened from SupplierSelect)
          ========================================================================= */}
      {showAddSupplierModal && (
        <QuickAddSupplierModal
          onClose={() => setShowAddSupplierModal(false)}
          onAdded={(newSupplier) => {
            queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            setShowAddSupplierModal(false);
            if (targetRowIdxForNewSupplier !== null) {
              handleUpdateBatchRow(targetRowIdxForNewSupplier, 'supplierSelect', newSupplier);
              setTargetRowIdxForNewSupplier(null);
            } else if (editingExpense) {
              handleUpdateBatchRow(0, 'supplierSelect', newSupplier);
            }
            showCustomToast('Supplier Added', `${newSupplier.name} registered and selected.`, 'success');
          }}
        />
      )}

      {/* =========================================================================
          TOTAL EXPENSE ATTACHMENTS IN ONE VIEW (Unified Bills & Payment Proofs Modal)
          ========================================================================= */}
      {allAttachmentsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-950 rounded-2xl max-w-5xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-indigo-50/80 via-slate-50 to-white dark:from-indigo-950/40 dark:via-slate-900 dark:to-slate-950 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="p-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300">
                    <Paperclip className="w-4 h-4" />
                  </span>
                  <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                    All Expense Attachments in One View
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                    {allExpenseAttachments.length} File{allExpenseAttachments.length === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Consolidated gallery of all supporting expense bills, invoices &amp; payment receipts for the active expense ledger.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setAllAttViewMode('grid')}
                    className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                      allAttViewMode === 'grid' ? 'bg-indigo-600 text-white' : 'text-slate-500'
                    }`}
                  >
                    Grid
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllAttViewMode('list')}
                    className={`px-2 py-1 rounded text-[10px] font-bold cursor-pointer ${
                      allAttViewMode === 'list' ? 'bg-indigo-600 text-white' : 'text-slate-500'
                    }`}
                  >
                    List
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAllAttachmentsModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Search & Filter Row */}
            <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { id: 'ALL', label: `All (${allExpenseAttachments.length})` },
                  { id: 'ATTACHMENT', label: 'Bills & Supporting Docs' },
                  { id: 'PAYMENT_PROOF', label: 'Payment Proofs' },
                  { id: 'PDF', label: 'PDF Only' },
                  { id: 'IMAGE', label: 'Images Only' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAllAttFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold transition-colors cursor-pointer ${
                      allAttFilter === tab.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="relative sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  value={allAttSearch}
                  onChange={(e) => setAllAttSearch(e.target.value)}
                  placeholder="Search Exp#, title, filename, vendor..."
                  className="h-8 pl-8 pr-2 text-xs bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-slate-50/40 dark:bg-slate-950">
              {(() => {
                const q = allAttSearch.trim().toLowerCase();
                const visibleAtts = allExpenseAttachments.filter(att => {
                  if (allAttFilter === 'ATTACHMENT' && att.sourceType !== 'ATTACHMENT') return false;
                  if (allAttFilter === 'PAYMENT_PROOF' && att.sourceType !== 'PAYMENT_PROOF') return false;
                  if (allAttFilter === 'PDF' && !att.isPdf) return false;
                  if (allAttFilter === 'IMAGE' && att.isPdf) return false;
                  if (!q) return true;
                  return [att.name, att.expenseNumber, att.expenseTitle, att.categoryLabel, att.supplierName, att.invoiceNo]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase()
                    .includes(q);
                });

                if (visibleAtts.length === 0) {
                  return (
                    <div className="py-14 text-center text-slate-400 text-xs">
                      <Paperclip className="w-9 h-9 mx-auto mb-2 opacity-30" />
                      <p className="font-semibold text-slate-600 dark:text-slate-300">No expense attachments found</p>
                      <p className="mt-1">Upload supporting receipts or payment proofs on any expense to see them consolidated here.</p>
                    </div>
                  );
                }

                if (allAttViewMode === 'grid') {
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {visibleAtts.map(att => {
                        const fullUrl = getFileUrl(att.url);
                        return (
                          <div
                            key={att.key}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs flex flex-col justify-between"
                          >
                            <div
                              onClick={() => handlePreviewAttachment(att.rawFile)}
                              className="h-32 bg-slate-100 dark:bg-slate-950 relative flex items-center justify-center cursor-pointer overflow-hidden group"
                            >
                              {att.isPdf ? (
                                <div className="flex flex-col items-center gap-1 text-rose-500">
                                  <FileText className="w-9 h-9" />
                                  <span className="text-[10px] font-black uppercase tracking-wider">PDF Document</span>
                                </div>
                              ) : (
                                <img
                                  src={att.sourceType === 'PAYMENT_PROOF' ? resolvePaymentImageUrl(att.url) : fullUrl}
                                  alt={att.name}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                />
                              )}
                              <span className={`absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-black uppercase shadow-xs ${
                                att.sourceType === 'PAYMENT_PROOF'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-indigo-600 text-white'
                              }`}>
                                {att.sourceLabel}
                              </span>
                            </div>
                            <div className="p-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetExp = expenses.find(e => e.id === att.expenseId);
                                    if (targetExp) {
                                      setAllAttachmentsModalOpen(false);
                                      setViewingExpense(targetExp);
                                    }
                                  }}
                                  className="font-mono font-bold text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                >
                                  {att.expenseNumber}
                                </button>
                                <span className="font-mono font-bold text-[10.5px] text-slate-900 dark:text-white">
                                  ₹{att.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate" title={att.name}>
                                {att.name}
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={att.expenseTitle}>
                                {att.categoryLabel} • {att.expenseTitle}
                              </div>
                              <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-[9.5px] font-mono text-slate-400">
                                  {att.uploadedAt ? new Date(att.uploadedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' }) : '—'}
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handlePreviewAttachment(att.rawFile)}
                                    className="h-6 px-2 rounded bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" /> View
                                  </button>
                                  <a
                                    href={att.sourceType === 'PAYMENT_PROOF' ? resolvePaymentImageUrl(att.url) : fullUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="h-6 px-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center"
                                    title="Open in New Tab"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                return (
                  <div className="space-y-1.5">
                    {visibleAtts.map(att => {
                      const fullUrl = att.sourceType === 'PAYMENT_PROOF' ? resolvePaymentImageUrl(att.url) : getFileUrl(att.url);
                      return (
                        <div
                          key={att.key}
                          className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {att.isPdf ? (
                              <FileText className="w-5 h-5 text-rose-500 shrink-0" />
                            ) : (
                              <ImageIcon className="w-5 h-5 text-indigo-500 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                                  att.sourceType === 'PAYMENT_PROOF'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                                }`}>
                                  {att.sourceLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetExp = expenses.find(e => e.id === att.expenseId);
                                    if (targetExp) {
                                      setAllAttachmentsModalOpen(false);
                                      setViewingExpense(targetExp);
                                    }
                                  }}
                                  className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                >
                                  {att.expenseNumber}
                                </button>
                                <span className="font-bold text-xs text-slate-900 dark:text-white truncate">{att.name}</span>
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                {att.categoryLabel} • {att.expenseTitle} • {att.supplierName} • ₹{att.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePreviewAttachment(att.rawFile)}
                              className="h-7 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" /> View
                            </button>
                            <a
                              href={fullUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          IMAGE / ATTACHMENT PREVIEW MODAL (Just like Purchase Order page)
          ========================================================================= */}
      {previewAttachmentUrl && (
        <ImagePreviewModal
          src={previewAttachmentUrl}
          title={previewAttachmentTitle}
          onClose={() => setPreviewAttachmentUrl(null)}
        />
      )}
    </div>
  );
}