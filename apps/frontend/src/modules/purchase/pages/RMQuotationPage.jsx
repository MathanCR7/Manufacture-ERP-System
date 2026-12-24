import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { 
  Plus, Search, RefreshCw, X, ChevronDown, ChevronRight, Calendar, Clock, 
  Send, FileText, CheckCircle2, AlertTriangle, Building2, Package, Tag, 
  ArrowUpDown, ExternalLink, ArrowRight, ShieldCheck, Mail, Info, Filter, Trash2, RotateCcw, Boxes, Eye, Scale
} from 'lucide-react';
import Swal from 'sweetalert2';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import DatePicker from '@/components/ui/DatePicker';
import { Badge } from '@/components/ui/badge';
import QuickAddSupplierModal from '@/components/forms/QuickAddSupplierModal';
import RMQuotationEmailPreviewModal from '../components/RMQuotationEmailPreviewModal';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import {
  getQuotationMailSummaryMeta,
  getSupplierMailBadgeMeta,
  formatMailTimestamp,
  formatCompactAckId,
  escapeHtmlText,
} from '@/utils/rmQuotationMailUtils';

// Multi-Select Supplier Dropdown Component with email sub-text
function MultiSupplierSelect({ suppliers, selectedIds, onChange, onAddNew }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef(null);

  const filtered = !search.trim()
    ? suppliers
    : fuzzyFilterAndSort(suppliers, search, (s) => [s.name, s.email, s.phone]);

  useEffect(() => {
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const toggleSupplier = (supId) => {
    if (selectedIds.includes(supId)) {
      onChange(selectedIds.filter(id => id !== supId));
    } else {
      onChange([...selectedIds, supId]);
    }
  };

  const selectedSuppliers = suppliers.filter(s => selectedIds.includes(s.id));

  return (
    <div className="flex gap-1.5 sm:gap-2 w-full min-w-0">
      <div ref={containerRef} className="relative flex-1 min-w-0">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className={`w-full px-3 sm:px-4 min-h-[42px] sm:min-h-[46px] py-1.5 sm:py-2 border rounded-xl sm:rounded-2xl text-left flex items-center justify-between gap-2 transition-all duration-200 shadow-sm ${
            open 
              ? 'bg-indigo-50/50 border-indigo-400 ring-4 ring-indigo-500/10 dark:bg-indigo-900/10 dark:border-indigo-500' 
              : 'bg-slate-50/50 dark:bg-slate-900/50 border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-white dark:hover:bg-slate-800'
          }`}
        >
          <div className="flex flex-wrap gap-1.5 items-center min-w-0 flex-1">
            {selectedSuppliers.length === 0 ? (
              <span className="text-slate-400 text-xs truncate">Select one or more suppliers...</span>
            ) : (
              selectedSuppliers.map(s => (
                <span key={s.id} className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] sm:text-xs max-w-full">
                  <span className="truncate max-w-[160px] sm:max-w-none">{s.name}</span>
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-500 shrink-0" onClick={(e) => { e.stopPropagation(); toggleSupplier(s.id); }} />
                </span>
              ))
            )}
          </div>
          <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${open ? 'rotate-180 text-indigo-500' : ''}`} />
        </button>

        {open && (
          <div className="absolute z-50 mt-2 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search Supplier Name or Email..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-white"
                  autoFocus
                />
              </div>
            </div>
            <ul className="max-h-60 overflow-y-auto p-1.5 divide-y divide-slate-100 dark:divide-slate-800/50">
              {filtered.length === 0 ? (
                <li className="px-4 py-6 text-xs text-slate-400 text-center">No suppliers found</li>
              ) : (
                filtered.map(s => {
                  const isChecked = selectedIds.includes(s.id);
                  return (
                    <li
                      key={s.id}
                      onClick={() => toggleSupplier(s.id)}
                      className={`px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl text-xs cursor-pointer flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 transition-colors ${
                        isChecked 
                          ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold' 
                          : 'hover:bg-slate-50 dark:hover:bg-slate-850 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}} // handled by row click
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-700 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 dark:text-slate-200 truncate">{s.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono truncate">{s.email || 'No Email Registered'}</div>
                        </div>
                      </div>
                      {s.phone && <span className="text-[10.5px] sm:text-[11px] text-slate-400 font-mono shrink-0">{s.phone}</span>}
                    </li>
                  );
                })
              )}
            </ul>
          </div>
        )}
      </div>
      <Button type="button" onClick={onAddNew} className="bg-indigo-600 hover:bg-indigo-700 text-white shrink-0 px-3 sm:px-4 rounded-xl sm:rounded-2xl shadow-sm h-[42px] sm:h-[46px]">
        <Plus className="w-5 h-5" />
      </Button>
    </div>
  );
}

// Searchable Catalog Item (Raw Material & Non-Inventory) Dropdown Component
function QuotationItemSelect({ items, value, onChange, selectedIds = [] }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [typeTab, setTypeTab] = useState('ALL'); // 'ALL' | 'RAW_MATERIAL' | 'NON_INVENTORY'
  const [hoveredItem, setHoveredItem] = useState(null);
  const containerRef = useRef(null);
  const addedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const tabFiltered = items.filter(it => typeTab === 'ALL' || it.itemType === typeTab);
  const filtered = !search.trim()
    ? tabFiltered
    : fuzzyFilterAndSort(tabFiltered, search, (it) => [it.name, it.code, it.categoryName, it.displayUom]);

  const rmCount = items.filter(it => it.itemType === 'RAW_MATERIAL').length;
  const nonInvCount = items.filter(it => it.itemType === 'NON_INVENTORY').length;

  const formatStockQty = (val) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0';
    return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)));
  };

  useEffect(() => {
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
        setSearch('');
        setHoveredItem(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`w-full px-3 sm:px-4 min-h-[42px] sm:h-[44px] py-1.5 sm:py-0 border rounded-2xl text-left flex items-center justify-between gap-2 transition-all duration-200 shadow-sm ${
          open 
            ? 'bg-indigo-50/50 border-indigo-400 ring-4 ring-indigo-500/10 dark:bg-indigo-900/10 dark:border-indigo-500' 
            : 'bg-slate-50/50 dark:bg-slate-900/50 border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-white dark:hover:bg-slate-800'
        }`}
      >
        <span className={value ? 'text-slate-900 dark:text-white truncate font-medium text-xs' : 'text-slate-400 text-xs'}>
          {value ? `${value.name} (${value.code || 'N/A'})` : 'Select Inventory (Raw Material) or Non-Inventory Item to Add...'}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180 text-indigo-500' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in duration-200">
          <div className="p-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-2">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search Item Name, Code, or Category..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-white"
                autoFocus
              />
            </div>

            {/* Filter Tabs */}
            <div className="flex gap-1 sm:gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-[10px] sm:text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setTypeTab('ALL')}
                className={`flex-1 py-1 rounded-lg transition-all ${
                  typeTab === 'ALL'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setTypeTab('RAW_MATERIAL')}
                className={`flex-1 py-1 rounded-lg transition-all flex items-center justify-center gap-1 ${
                  typeTab === 'RAW_MATERIAL'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>🌾 RM ({rmCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setTypeTab('NON_INVENTORY')}
                className={`flex-1 py-1 rounded-lg transition-all flex items-center justify-center gap-1 ${
                  typeTab === 'NON_INVENTORY'
                    ? 'bg-white dark:bg-slate-900 text-purple-600 dark:text-purple-400 shadow-xs font-bold'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span>🚫 Non-Inv ({nonInvCount})</span>
              </button>
            </div>
          </div>

          <ul className="max-h-72 overflow-y-auto p-1.5 divide-y divide-slate-100 dark:divide-slate-800/40">
            {filtered.length === 0 ? (
              <li className="px-4 py-6 text-xs text-slate-400 text-center">No items found</li>
            ) : (
              filtered.map(it => {
                const isNonInv = it.itemType === 'NON_INVENTORY';
                const uomLabel = String(it.displayUom || 'units').toUpperCase();
                const liveStockQty = !isNonInv && it.currentStock !== null && it.currentStock !== undefined
                  ? Number(it.currentStock)
                  : null;
                const isLow = Boolean(it.isLowStock);
                const isAdded = addedSet.has(it.id);

                const fullTooltip = [
                  it.name,
                  it.description && it.description !== it.name ? `(${it.description})` : '',
                  it.code ? `• ${it.code}` : '',
                  `• ${it.categoryName || 'General'}`,
                  !isNonInv && liveStockQty !== null ? `• Stock: ${formatStockQty(liveStockQty)} ${uomLabel}` : `• ${uomLabel}`,
                ].filter(Boolean).join(' ');

                return (
                  <li
                    key={`${it.itemType}-${it.id}`}
                    title={fullTooltip}
                    onMouseEnter={() => setHoveredItem(it)}
                    onMouseLeave={() => setHoveredItem((prev) => (prev?.id === it.id && prev?.itemType === it.itemType ? null : prev))}
                    onClick={() => { onChange(it); setOpen(false); setSearch(''); setHoveredItem(null); }}
                    className={`px-2.5 sm:px-3.5 py-2 sm:py-2.5 rounded-xl text-[11px] sm:text-xs cursor-pointer transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      isAdded
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                        : 'hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
                      <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-extrabold uppercase shrink-0 ${
                        isNonInv
                          ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/80 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      }`}>
                        {isNonInv ? 'Non-Inventory' : 'Raw Material'}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            title={it.name}
                            className={`font-bold truncate ${isLow ? 'text-amber-800 dark:text-amber-300' : 'text-slate-900 dark:text-slate-100'}`}
                          >
                            {it.name}
                          </span>
                          {isAdded && (
                            <span className="inline-flex items-center gap-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/80 px-1.5 py-0.2 rounded border border-emerald-300 dark:border-emerald-700 shrink-0">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Added
                            </span>
                          )}
                        </div>
                        {it.description && it.description !== it.name && (
                          <div title={it.description} className="text-[10px] text-slate-400 dark:text-slate-500 truncate">{it.description}</div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap sm:flex-nowrap justify-start sm:justify-end">
                      {/* Live Available Stock Badge (matches /purchase-orders/create) */}
                      {isNonInv ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800/60">
                          Non-Stock
                        </span>
                      ) : liveStockQty !== null ? (
                        liveStockQty <= 0 ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                            Out of Stock: 0 {uomLabel}
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            Stock: {formatStockQty(liveStockQty)} {uomLabel} (Low)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold font-mono bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800">
                            Stock: {formatStockQty(liveStockQty)} {uomLabel}
                          </span>
                        )
                      ) : null}

                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60">
                        <Tag className="w-2.5 h-2.5 mr-1 opacity-70" />
                        {it.categoryName || 'General'}
                      </span>

                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono">
                        <Scale className="w-2.5 h-2.5 mr-1 opacity-70" />
                        {uomLabel}
                      </span>

                      {it.code && (
                        <span className="text-[10px] font-mono font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                          {it.code}
                        </span>
                      )}

                      {it.ratePerUnit ? (
                        <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200 font-mono">
                          ₹{Number(it.ratePerUnit).toFixed(2)}
                        </span>
                      ) : null}

                      <span className="p-1 rounded-md text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40 shrink-0">
                        <Plus className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          {/* Instant Full-Name Hover Preview Bar (never clips long item names) */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/80 min-h-[34px] flex items-center gap-2 text-[11px]">
            {hoveredItem ? (
              <div className="min-w-0 break-words leading-snug">
                <span className="font-extrabold text-slate-900 dark:text-white">{hoveredItem.name}</span>
                {hoveredItem.description && hoveredItem.description !== hoveredItem.name && (
                  <span className="text-slate-500 dark:text-slate-400"> — {hoveredItem.description}</span>
                )}
                {hoveredItem.code && (
                  <span className="ml-1.5 font-mono text-[10px] text-indigo-600 dark:text-indigo-400">({hoveredItem.code})</span>
                )}
              </div>
            ) : (
              <span className="text-slate-400 dark:text-slate-500 text-[10.5px]">
                Hover over any item to view its full name &amp; details
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Live Countdown Chip Component for Quotation Row (Dynamic 4-Quartile Logic)
function TimeRemainingChip({ expiryAt, createdAt, status }) {
  const [timeStr, setTimeStr] = useState('');
  const [chipColor, setChipColor] = useState('');

  useEffect(() => {
    const updateTime = () => {
      if (status === 'EXPIRED') {
        setTimeStr('Expired');
        setChipColor('bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400');
        return;
      }

      const expiry = new Date(expiryAt).getTime();
      const created = createdAt ? new Date(createdAt).getTime() : expiry - (48 * 60 * 60 * 1000);
      const now = new Date().getTime();

      const diff = expiry - now;
      if (diff <= 0) {
        setTimeStr('Expired');
        setChipColor('bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400');
        return;
      }

      const totalDuration = Math.max(1, expiry - created);
      const remainingRatio = diff / totalDuration;

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

      let formatted = '';
      if (days > 0) formatted = `${days}d ${hours}h left`;
      else if (hours > 0) formatted = `${hours}h ${minutes}m left`;
      else formatted = `${minutes}m left`;

      setTimeStr(formatted);

      if (remainingRatio > 0.75) {
        // Q1: Green
        setChipColor('bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800');
      } else if (remainingRatio > 0.50) {
        // Q2: Orange
        setChipColor('bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-200 dark:border-amber-800');
      } else if (remainingRatio > 0.25) {
        // Q3: Red
        setChipColor('bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-200 dark:border-rose-800');
      } else {
        // Q4: Red with alert pulse / bounce animation
        setChipColor('bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-400 dark:border-rose-600 animate-pulse font-extrabold');
      }
    };

    updateTime();
    const timer = setInterval(updateTime, 5000);
    return () => clearInterval(timer);
  }, [expiryAt, createdAt, status]);

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold font-mono ${chipColor}`}>
      <Clock className="w-3.5 h-3.5" />
      {timeStr}
    </span>
  );
}

export default function RMQuotationPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Slide-over panel & preview modal state
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [showAddSupplierModal, setShowAddSupplierModal] = useState(false);
  const [mailPreviewTarget, setMailPreviewTarget] = useState(null);
  const [resendingSupplierId, setResendingSupplierId] = useState(null);

  // Filters State
  const [statusFilter, setStatusFilter] = useState('SENT');
  const [searchFilter, setSearchFilter] = useState('');
  const [expandedRowId, setExpandedRowId] = useState(null);
  const [sortAsc, setSortAsc] = useState(true);

  // Create Form State
  const [quotationDate, setQuotationDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [expiryDate, setExpiryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return format(d, 'yyyy-MM-dd');
  });
  const [expiryTime, setExpiryTime] = useState('18:00');
  const [selectedSupplierIds, setSelectedSupplierIds] = useState([]);
  const [instructionNote, setInstructionNote] = useState('');
  const [quotationItems, setQuotationItems] = useState([]);

  // Fetch Raw Materials master catalog (canonical Primary UOM: unitId) — matches Direct Order (/purchase-orders/create)
  const { data: rawMaterials = [] } = useQuery({
    queryKey: ['raw-materials-setup'],
    queryFn: async () => {
      try {
        const res = await api.get('/item-setup/raw-material');
        return res.data || [];
      } catch (err) {
        return [];
      }
    }
  });

  // Fetch live RM stock quantities & low-stock alert levels — matches Direct Order (/purchase-orders/create)
  const { data: rmStock = [] } = useQuery({
    queryKey: ['rm-stock'],
    queryFn: async () => {
      try {
        const res = await api.get('/rm-stock');
        return res.data || [];
      } catch (err) {
        return [];
      }
    }
  });

  // Fetch Non-Inventory items from /item-setup/non-inventory-item
  const { data: nonInventoryItems = [] } = useQuery({
    queryKey: ['nonInventoryItems'],
    queryFn: async () => {
      try {
        const res = await api.get('/item-setup/non-inventory-item');
        return res.data || [];
      } catch (err) {
        return [];
      }
    }
  });

  // Unified purchasable catalog (uses Primary UOM + live available stock, identical to Direct Order)
  const purchasableItems = useMemo(() => {
    const stockMap = new Map();
    const lowStockIds = new Set();
    (rmStock || []).forEach(s => {
      stockMap.set(s.id, Number(s.availableQuantity || 0));
      if (s.alertLevel != null && Number(s.availableQuantity) <= Number(s.alertLevel)) {
        lowStockIds.add(s.id);
      }
    });

    const sourceRms = rawMaterials.length > 0 ? rawMaterials : rmStock;
    const rmList = (sourceRms || []).map(rm => ({
      ...rm,
      itemType: 'RAW_MATERIAL',
      categoryName: rm.category?.name || (typeof rm.category === 'string' ? rm.category : '') || 'General',
      // Always prefer Primary UOM (unitId), matching Direct Order (/purchase-orders/create)
      displayUom: rm.unitId || rm.unit || rm.consumptionUnit || 'units',
      isLowStock: lowStockIds.has(rm.id),
      currentStock: stockMap.has(rm.id) ? stockMap.get(rm.id) : (Number(rm.currentStock) || 0),
    }));

    const nonInvList = (nonInventoryItems || []).map(ni => ({
      ...ni,
      itemType: 'NON_INVENTORY',
      categoryName: ni.category || 'Non-Inventory',
      displayUom: ni.unitId || 'pcs',
      isLowStock: false,
      currentStock: null,
    }));

    return [...rmList, ...nonInvList];
  }, [rawMaterials, rmStock, nonInventoryItems]);

  // Fetch Suppliers
  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => api.get('/parties/suppliers').then(r => r.data)
  });

  // Fetch RM Quotations List
  const { data: quotationsData = [], isLoading, refetch } = useQuery({
    queryKey: ['rmQuotations', statusFilter, searchFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.append('status', statusFilter);
      if (searchFilter) params.append('search', searchFilter);
      const res = await api.get(`/rm-quotations?${params.toString()}`);
      return res.data.data || [];
    }
  });

  // Create Quotation Mutation
  const createMutation = useMutation({
    mutationFn: (payload) => api.post('/rm-quotations', payload).then(r => r.data),
    onSuccess: (resPayload) => {
      queryClient.invalidateQueries(['rmQuotations']);
      setShowCreatePanel(false);
      resetCreateForm();

      const savedQ = resPayload?.data;
      const emailResults = Array.isArray(savedQ?.emailResults) ? savedQ.emailResults : [];
      const sentList = emailResults.filter((r) => r.status === 'SENT');
      const failedList = emailResults.filter((r) => r.status !== 'SENT');
      const firstAck = sentList[0] || emailResults[0];

      const summaryHtml = emailResults.length > 0
        ? `
          <div style="text-align:left; font-size:12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; margin-top:8px;">
            <div style="font-weight:700; color:#0f172a; margin-bottom:4px;">
              Sent: ${sentList.length} / ${emailResults.length} &bull; Quotation: ${escapeHtmlText(savedQ?.quotationNo || '')}
            </div>
            ${firstAck?.sentAt ? `<div style="color:#475569; font-family:monospace;">Time: ${escapeHtmlText(formatMailTimestamp(firstAck.sentAt))}</div>` : ''}
            ${firstAck?.messageId ? `<div style="color:#4338ca; font-family:monospace; word-break:break-all;">Msg ID: ${escapeHtmlText(firstAck.messageId)}</div>` : ''}
            ${firstAck?.logId ? `<div style="color:#64748b; font-family:monospace; word-break:break-all;">Ack ID: ${escapeHtmlText(firstAck.logId)}</div>` : ''}
            ${failedList.length > 0 ? `<div style="color:#dc2626; font-weight:700; margin-top:6px;">Failed/Skipped (${failedList.length}): ${escapeHtmlText(failedList.map(f => `${f.supplierName} (${f.errorMessage || f.status})`).join(', '))}</div>` : ''}
          </div>
        `
        : '';

      Swal.fire({
        icon: failedList.length > 0 ? (sentList.length > 0 ? 'warning' : 'error') : 'success',
        title: failedList.length > 0
          ? (sentList.length > 0 ? 'Partially Emailed' : 'Saved (Email Delivery Failed)')
          : 'Quotation Request Emailed!',
        html: `<p style="font-size:13px; color:#475569;">${escapeHtmlText(resPayload?.message || 'Quotation processed.')}</p>${summaryHtml}`,
        showCancelButton: Boolean(savedQ?.id),
        cancelButtonText: 'Preview Sent Mail',
        confirmButtonText: 'OK',
        confirmButtonColor: '#4f46e5',
        cancelButtonColor: '#0f172a',
      }).then((result) => {
        if (result.dismiss === Swal.DismissReason.cancel && savedQ?.id) {
          setMailPreviewTarget({
            quotation: savedQ,
            supplierId: savedQ?.suppliers?.[0]?.supplierId || null,
          });
        }
      });
    },
    onError: (err) => {
      console.error('[Create Quotation Error]', err);
      Swal.fire('Error', err.response?.data?.message || 'Failed to send quotation request', 'error');
    }
  });

  const resetCreateForm = () => {
    setQuotationDate(format(new Date(), 'yyyy-MM-dd'));
    const d = new Date();
    d.setDate(d.getDate() + 5);
    setExpiryDate(format(d, 'yyyy-MM-dd'));
    setExpiryTime('18:00');
    setSelectedSupplierIds([]);
    setInstructionNote('');
    setQuotationItems([]);
  };

  const handleAddQuotationItem = (item) => {
    if (!item) return;
    if (quotationItems.some(it => it.materialId === item.id)) {
      Swal.fire('Already Added', 'This item is already in the request table.', 'info');
      return;
    }

    setQuotationItems([
      ...quotationItems,
      {
        materialId: item.id,
        materialName: item.name,
        materialCode: item.code,
        itemType: item.itemType || 'RAW_MATERIAL',
        category: item.categoryName || item.category || 'General',
        quantity: 1,
        unit: item.displayUom || item.unitId || item.unit || 'units',
        gstApplicable: true
      }
    ]);
  };

  const updateItemQty = (index, val) => {
    const updated = [...quotationItems];
    updated[index].quantity = val;
    setQuotationItems(updated);
  };

  const toggleItemGst = (index) => {
    const updated = [...quotationItems];
    updated[index].gstApplicable = !updated[index].gstApplicable;
    setQuotationItems(updated);
  };

  const removeItem = (index) => {
    setQuotationItems(quotationItems.filter((_, i) => i !== index));
  };

  const handleSendQuotationRequest = (e) => {
    e.preventDefault();

    if (selectedSupplierIds.length === 0) {
      Swal.fire('Missing Suppliers', 'Please select at least one supplier for this quotation request.', 'warning');
      return;
    }

    if (quotationItems.length === 0) {
      Swal.fire('Missing Items', 'Please add at least one item (inventory or non-inventory) to the request table.', 'warning');
      return;
    }

    const expiryAtISO = `${expiryDate}T${expiryTime}:00`;

    const payload = {
      quotationDate,
      expiryAt: expiryAtISO,
      note: instructionNote,
      supplierIds: selectedSupplierIds,
      items: quotationItems.map(it => ({
        materialId: it.materialId,
        materialName: it.materialName,
        materialCode: it.materialCode,
        itemType: it.itemType || 'RAW_MATERIAL',
        category: it.category || 'General',
        quantity: Number(it.quantity) || 1,
        unit: it.unit,
        gstApplicable: it.gstApplicable
      }))
    };

    createMutation.mutate(payload);
  };

  // Convert Supplier Response to Direct Order Prefill
  const handleTurnIntoDirectOrder = (quotation, supplierRow, response) => {
    if (!response) return;

    // Resolve complete supplier details from master list for tax & delivery
    const matchedSupplier = suppliers.find(s => s.id === (supplierRow.supplierId || supplierRow.supplier?.id)) || supplierRow.supplier;

    // Match response items with quotation items and resolve from our live RM & Non-Inventory catalog
    const prefilledItems = response.items.map(ri => {
      const qItem = quotation.items.find(qi => qi.id === ri.quotationItemId);
      const matchedCatalog = purchasableItems.find(p =>
        (qItem?.materialId && String(p.id) === String(qItem.materialId)) ||
        (qItem?.materialCode && String(p.code || '').toLowerCase() === String(qItem.materialCode).toLowerCase()) ||
        (qItem?.materialName && String(p.name || '').toLowerCase() === String(qItem.materialName).toLowerCase())
      );

      const hasRespGst = ri.gstRate !== null && ri.gstRate !== undefined && ri.gstRate !== '' && !Number.isNaN(Number(ri.gstRate));
      const hasItemGst = qItem?.gstRate !== null && qItem?.gstRate !== undefined && qItem?.gstRate !== '' && !Number.isNaN(Number(qItem.gstRate));
      const gstApplicable = qItem?.gstApplicable !== false;
      const resolvedGstRate = gstApplicable
        ? (hasRespGst ? Number(ri.gstRate) : (hasItemGst ? Number(qItem.gstRate) : 18))
        : 0;

      const resolvedId = matchedCatalog?.id || qItem?.materialId || '';
      const resolvedName = matchedCatalog?.name || qItem?.materialName || 'Item';
      const resolvedCode = matchedCatalog?.code || qItem?.materialCode || '';
      const resolvedItemType = matchedCatalog?.itemType || qItem?.itemType || 'RAW_MATERIAL';
      const resolvedCategory = matchedCatalog?.categoryName || qItem?.category || 'General';
      const resolvedUnit = qItem?.unit || matchedCatalog?.displayUom || matchedCatalog?.unitId || 'Kg';

      return {
        id: resolvedId,
        rmId: resolvedId,
        materialId: resolvedId,
        rmCode: resolvedCode,
        code: resolvedCode,
        materialCode: resolvedCode,
        rmName: resolvedName,
        name: resolvedName,
        materialName: resolvedName,
        itemType: resolvedItemType,
        category: resolvedCategory,
        quantity: Number(qItem?.quantity) || 1,
        unit: resolvedUnit,
        uom: resolvedUnit,
        displayUom: resolvedUnit,
        unitPrice: Number(ri.unitPrice) || 0,
        gstApplicable,
        gstRate: resolvedGstRate,
        gstPercentage: resolvedGstRate,
        gstPercent: resolvedGstRate,
        lineTotal: Number(ri.lineSubtotal) || 0
      };
    });

    const prefillState = {
      quotationId: quotation.id,
      supplier: matchedSupplier,
      supplierId: supplierRow.supplierId,
      items: prefilledItems,
      discount: Number(response.discount) || 0,
      shipping: Number(response.shipping) || 0,
      otherCharges: Number(response.otherCharges) || 0,
      supplierNote: response.supplierNote || '',
      purchaseStatus: 'PENDING',
      referenceNo: `DO-FROM-${quotation.quotationNo}`
    };

    navigate('/purchase-orders/create', { state: { prefillFromQuotation: prefillState } });
  };

  const handleResendSupplierLink = async (quotationId, supplierId) => {
    setResendingSupplierId(supplierId);
    try {
      const res = await api.post(`/rm-quotations/${quotationId}/resend-supplier-link`, { supplierId });
      if (res.data.success) {
        const ack = res.data.data || {};
        const ackHtml = `
          <p style="font-size:13px; color:#475569;">${escapeHtmlText(res.data.message || 'Quotation link emailed to the supplier.')}</p>
          <div style="text-align:left; font-size:12px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:10px; padding:10px 12px; margin-top:8px;">
            <div><strong>Recipient:</strong> <span style="font-family:monospace;">${escapeHtmlText(ack.recipient || 'N/A')}</span></div>
            ${ack.sentAt ? `<div><strong>Sent Time:</strong> <span style="font-family:monospace;">${escapeHtmlText(formatMailTimestamp(ack.sentAt))}</span></div>` : ''}
            ${ack.messageId ? `<div><strong>Message ID:</strong> <span style="font-family:monospace; word-break:break-all;">${escapeHtmlText(ack.messageId)}</span></div>` : ''}
            ${ack.logId ? `<div><strong>Ack Log ID:</strong> <span style="font-family:monospace; word-break:break-all;">${escapeHtmlText(ack.logId)}</span></div>` : ''}
          </div>
        `;
        Swal.fire({
          icon: 'success',
          title: 'Email Sent & Acknowledged',
          html: ackHtml,
          confirmButtonColor: '#4f46e5'
        });
        queryClient.invalidateQueries(['rmQuotationEmailPreview', quotationId]);
        refetch();
      }
    } catch (err) {
      console.error('[Resend Error]', err);
      const isRateLimited = err.response?.status === 429;
      Swal.fire({
        icon: isRateLimited ? 'warning' : 'error',
        title: isRateLimited ? 'Rate Limit Cooldown Active' : 'Email Delivery Failed',
        text: err.response?.data?.message || 'Failed to send access link.',
        confirmButtonColor: isRateLimited ? '#f59e0b' : '#ef4444'
      });
      queryClient.invalidateQueries(['rmQuotationEmailPreview', quotationId]);
      refetch();
    } finally {
      setResendingSupplierId(null);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'DRAFT':
        return <Badge variant="outline" className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Draft</Badge>;
      case 'SENT':
        return <Badge variant="outline" className="bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400 border-blue-200">Sent</Badge>;
      case 'PARTIALLY_RESPONDED':
        return <Badge variant="outline" className="bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border-amber-200">Partially Responded</Badge>;
      case 'ALL_RESPONDED':
        return <Badge variant="outline" className="bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border-emerald-200">All Responded</Badge>;
      case 'EXPIRED':
        return <Badge variant="outline" className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Expired</Badge>;
      case 'CONVERTED':
        return <Badge variant="outline" className="bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-400 border-purple-200">Converted</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="p-2.5 sm:p-5 lg:p-6 space-y-3.5 sm:space-y-6 max-w-[1600px] w-full overflow-x-hidden mx-auto min-h-screen">
      
      {/* HEADER BAR WITH TOP-RIGHT "+ NEW QUOTATION" BUTTON */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 shadow-sm">
        <div className="min-w-0">
          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 shrink-0">
              <FileText className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate">Quotation Order</h1>
          </div>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-1">
            Request raw material pricing from multiple suppliers via secure links & compare submitted quotes.
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto justify-end shrink-0">
          <Button
            onClick={() => refetch()}
            variant="outline"
            size="icon"
            className="rounded-xl border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 shrink-0 h-9 w-9 sm:h-10 sm:w-10"
            title="Refresh List"
          >
            <RefreshCw className="w-4 h-4" />
          </Button>

          {/* "+ New Quotation" Button matching "+" button style next to Supplier on Direct Order */}
          <Button
            onClick={() => setShowCreatePanel(true)}
            className="bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-extrabold text-xs rounded-xl sm:rounded-2xl px-4 sm:px-5 h-9 sm:h-11 shadow-lg shadow-indigo-600/20 transition-all hover:scale-105 flex items-center justify-center gap-2 flex-1 sm:flex-none cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Quotation</span>
          </Button>
        </div>
      </div>

      {/* FILTER BAR */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 sm:gap-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap items-stretch sm:items-center gap-2.5 sm:gap-3 w-full lg:w-auto min-w-0">
          
          {/* Search filter */}
          <div className="relative w-full sm:w-64 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchFilter}
              onChange={e => setSearchFilter(e.target.value)}
              placeholder="Search Quotation ID, Material..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-950 focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-white"
            />
          </div>

          {/* Status Filter Tabs - Wraps cleanly on Mobile/Tablet (Zero Horizontal Overflow); Single Row on Desktop */}
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-[10.5px] sm:text-xs max-w-full w-full lg:w-auto">
            {['SENT', 'PARTIALLY_RESPONDED', 'CONVERTED', 'ALL_RESPONDED', 'EXPIRED', 'ALL'].map(st => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg font-bold transition-all whitespace-nowrap cursor-pointer ${
                  statusFilter === st 
                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs' 
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {st === 'ALL' ? 'All Status' : st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        </div>

        <div className="text-[11px] sm:text-xs text-slate-400 font-medium shrink-0">
          Showing <span className="font-bold text-slate-700 dark:text-slate-200">{quotationsData.length}</span> quotation requests
        </div>
      </div>

      {/* QUOTATION LIST TABLE (EXPANDABLE QUOTATION-WISE) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin mx-auto" />
            <p className="text-xs">Loading Quotation Orders...</p>
          </div>
        ) : quotationsData.length === 0 ? (
          <div className="p-16 text-center text-slate-400 space-y-4">
            <FileText className="w-12 h-12 text-slate-300 dark:text-slate-700 mx-auto" />
            <div>
              <h3 className="text-base font-bold text-slate-700 dark:text-slate-300">No Quotation Orders Found</h3>
              <p className="text-xs text-slate-500 mt-1">Create a quotation request to send to suppliers and receive pricing.</p>
            </div>
            <Button
              onClick={() => setShowCreatePanel(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl px-4 py-2"
            >
              <Plus className="w-4 h-4 mr-1.5" /> Create First Quotation
            </Button>
          </div>
        ) : (
          <>
            {/* MOBILE & TABLET COMPACT EXPANDABLE CARDS (< lg) */}
            <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {quotationsData.map(q => {
                const isExpanded = expandedRowId === q.id;
                const sortedSuppliers = [...q.suppliers].sort((a, b) => {
                  const totalA = a.responses[0] ? Number(a.responses[0].grandTotal) : Infinity;
                  const totalB = b.responses[0] ? Number(b.responses[0].grandTotal) : Infinity;
                  return sortAsc ? totalA - totalB : totalB - totalA;
                });

                return (
                  <div key={q.id} className={isExpanded ? 'bg-indigo-50/40 dark:bg-indigo-950/15' : ''}>
                    <div
                      onClick={() => setExpandedRowId(isExpanded ? null : q.id)}
                      className="p-3 sm:p-4 cursor-pointer transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-850/40 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <ChevronRight className={`w-4 h-4 mt-0.5 shrink-0 text-slate-400 transition-transform duration-200 ${isExpanded ? 'rotate-90 text-indigo-500' : ''}`} />
                          <div className="min-w-0">
                            <div className="font-extrabold text-indigo-600 dark:text-indigo-400 font-mono text-sm truncate">
                              {q.quotationNo}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5">
                              {q.items?.length || 0} items requested
                              {q.items?.some(i => i.itemType === 'NON_INVENTORY') && (
                                <span className="ml-1 text-purple-600 dark:text-purple-400 font-semibold">
                                  ({q.items.filter(i => i.itemType === 'NON_INVENTORY').length} non-inv)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0">{getStatusBadge(q.status)}</div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800/80 rounded-xl p-2.5">
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Created</div>
                          <div className="font-mono font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                            {format(new Date(q.createdAt), 'dd MMM yyyy')}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Expires</div>
                          <div className="font-mono font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                            {format(new Date(q.expiryAt), 'dd MMM, HH:mm')}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Responses</div>
                          <div className="mt-0.5">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold font-mono ${
                              q.responsesIn > 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                            }`}>
                              {q.responsesIn} / {q.totalSent}
                            </span>
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Lowest Total</div>
                          <div className="font-mono font-extrabold text-xs mt-0.5">
                            {q.lowestTotal !== null ? (
                              <span className="text-emerald-600 dark:text-emerald-400">
                                ₹ {q.lowestTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">Pending</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <TimeRemainingChip expiryAt={q.expiryAt} createdAt={q.createdAt} status={q.status} />
                        {(() => {
                          const qMailMeta = getQuotationMailSummaryMeta(q.emailSummary, q.totalSent);
                          return (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${qMailMeta.badgeClass}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${qMailMeta.dotClass}`} />
                                {qMailMeta.label}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMailPreviewTarget({ quotation: q, supplierId: q.suppliers?.[0]?.supplierId || null });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold cursor-pointer"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Preview Mail</span>
                              </button>
                            </div>
                          );
                        })()}
                        <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                          {isExpanded ? 'Hide quotes' : 'View items & quotes'}
                        </span>
                      </div>
                      {(q.emailSummary?.latestSentAt || q.emailSummary?.latestMessageId || q.emailSummary?.latestLogId) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-slate-500 pt-0.5">
                          {q.emailSummary?.latestSentAt && (
                            <span>Sent: {formatMailTimestamp(q.emailSummary.latestSentAt)}</span>
                          )}
                          {(q.emailSummary?.latestMessageId || q.emailSummary?.latestLogId) && (
                            <span className="text-indigo-600 dark:text-indigo-400">
                              Ack ID: {formatCompactAckId(q.emailSummary.latestMessageId, q.emailSummary.latestLogId)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="px-3 pb-4 pt-2 sm:px-4 bg-slate-50/90 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 space-y-4">
                        {/* SECTION 1: REQUESTED ITEMS */}
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                            <Boxes className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                            <span>Requested Items Catalog ({q.items?.length || 0})</span>
                          </div>
                          <div className="space-y-1.5">
                            {q.items?.length === 0 ? (
                              <div className="px-3 py-3 text-center text-xs text-slate-400 italic bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                                No item details found
                              </div>
                            ) : (
                              q.items?.map((it, idx) => (
                                <div key={it.id || idx} className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[10px] font-mono text-slate-400">#{idx + 1}</span>
                                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                                        it.itemType === 'NON_INVENTORY'
                                          ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                          : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                      }`}>
                                        {it.itemType === 'NON_INVENTORY' ? 'Non-Inventory' : 'Raw Material'}
                                      </span>
                                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        it.gstApplicable ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                                      }`}>
                                        GST: {it.gstApplicable ? 'Yes' : 'No'}
                                      </span>
                                    </div>
                                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 break-words">
                                      {it.materialName}
                                    </div>
                                    <div className="text-[10px] font-mono text-slate-400">
                                      {it.materialCode ? `${it.materialCode} • ` : ''}{it.category || 'General'}
                                    </div>
                                  </div>
                                  <div className="shrink-0 text-right font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                    {it.quantity} {it.unit}
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        {/* SECTION 2: SUPPLIER QUOTES */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                              <Building2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              <span>Supplier Quotes ({sortedSuppliers.length})</span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); setSortAsc(!sortAsc); }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              <ArrowUpDown className="w-3 h-3" />
                              <span>Sort ({sortAsc ? 'Cheapest' : 'Highest'})</span>
                            </button>
                          </div>

                          <div className="space-y-2.5">
                            {sortedSuppliers.map((supRow, idx) => {
                              const resp = supRow.responses[0];
                              const isCheapest = idx === 0 && resp;

                              return (
                                <div
                                  key={supRow.id}
                                  className={`p-3 rounded-xl border space-y-2.5 ${
                                    isCheapest
                                      ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="font-bold text-xs text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                                        <span>{supRow.supplier?.name}</span>
                                        {supRow.status === 'RESUBMISSION_REQUESTED' && (
                                          <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-extrabold border border-amber-500/20 animate-pulse">
                                            Resubmission Requested
                                          </span>
                                        )}
                                        {isCheapest && (
                                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-extrabold border border-emerald-500/20">
                                            Lowest Quote
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                                        {supRow.supplierEmail || supRow.supplier?.email || 'N/A'}
                                      </div>
                                      {(() => {
                                        const del = supRow.emailDelivery || {};
                                        const mailMeta = getSupplierMailBadgeMeta(del);
                                        return (
                                          <div className="mt-1 space-y-0.5">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${mailMeta.badgeClass}`}>
                                                <span className={`w-1.5 h-1.5 rounded-full ${mailMeta.dotClass}`} />
                                                {mailMeta.label}
                                              </span>
                                              {del.sentAt && (
                                                <span className="text-[10px] font-mono text-slate-500">
                                                  {formatMailTimestamp(del.sentAt)}
                                                </span>
                                              )}
                                            </div>
                                            {(del.messageId || del.logId) && (
                                              <div className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 truncate" title={del.messageId || del.logId}>
                                                Ack ID: {formatCompactAckId(del.messageId, del.logId)}
                                              </div>
                                            )}
                                            {del.errorMessage && (
                                              <div className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold">
                                                Error: {del.errorMessage}
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })()}
                                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                                        {supRow.respondedAt ? `Responded: ${format(new Date(supRow.respondedAt), 'dd MMM, HH:mm')}` : 'No response yet'}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-right font-mono font-extrabold text-sm">
                                      {resp ? (
                                        <span className={isCheapest ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}>
                                          ₹ {Number(resp.grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                      ) : (
                                        <span className="text-slate-400 text-xs font-normal">Pending</span>
                                      )}
                                    </div>
                                  </div>

                                  {resp && (
                                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
                                      <div>
                                        <div className="text-[10px] text-slate-400">Subtotal</div>
                                        <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">₹ {Number(resp.subtotal).toFixed(2)}</div>
                                      </div>
                                      <div>
                                        <div className="text-[10px] text-slate-400">Discount</div>
                                        <div className="font-mono font-semibold text-rose-500">
                                          {Number(resp.discount) > 0 ? `- ₹ ${Number(resp.discount).toFixed(2)}` : '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[10px] text-slate-400">Shipping</div>
                                        <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                          {Number(resp.shipping) > 0 ? `₹ ${Number(resp.shipping).toFixed(2)}` : '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[10px] text-slate-400">Other</div>
                                        <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                                          {Number(resp.otherCharges) > 0 ? `₹ ${Number(resp.otherCharges).toFixed(2)}` : '—'}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="text-[10px] text-slate-400">GST Tax</div>
                                        <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">₹ {Number(resp.taxTotal).toFixed(2)}</div>
                                      </div>
                                    </div>
                                  )}

                                  <div className="flex items-center justify-end gap-2 pt-1 flex-wrap">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setMailPreviewTarget({ quotation: q, supplierId: supRow.supplierId });
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 h-8 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 rounded-xl hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Preview Mail</span>
                                    </button>
                                    {supRow.status === 'RESUBMISSION_REQUESTED' ? (
                                      <Button
                                        type="button"
                                        disabled={q.status === 'CONVERTED' || resendingSupplierId === supRow.supplierId}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (q.status === 'CONVERTED') return;
                                          handleResendSupplierLink(q.id, supRow.supplierId);
                                        }}
                                        className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[11px] rounded-xl px-3 py-1.5 h-8 shadow-sm flex items-center gap-1.5"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        <span>Approve Resubmission</span>
                                      </Button>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={q.status === 'CONVERTED' || resendingSupplierId === supRow.supplierId}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          if (q.status === 'CONVERTED') return;
                                          handleResendSupplierLink(q.id, supRow.supplierId);
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 h-8 text-[11px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-30 disabled:cursor-not-allowed rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                        title={q.status === 'CONVERTED' ? 'Quotation already converted to PO' : 'Send or re-send access link to supplier'}
                                      >
                                        <Send className="w-3.5 h-3.5" />
                                        <span>{supRow.emailDelivery?.status === 'SENT' ? 'Re-send Link' : 'Send Mail'}</span>
                                      </button>
                                    )}

                                    <Button
                                      type="button"
                                      disabled={!resp || q.status === 'CONVERTED'}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (q.status === 'CONVERTED') return;
                                        handleTurnIntoDirectOrder(q, supRow, resp);
                                      }}
                                      className={
                                        q.status === 'CONVERTED'
                                          ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 font-extrabold text-[11px] rounded-xl px-3 py-1.5 h-8 border border-purple-500/20 flex items-center gap-1.5 cursor-not-allowed opacity-80"
                                          : "bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-extrabold text-[11px] rounded-xl px-3 py-1.5 h-8 shadow-sm flex items-center gap-1.5"
                                      }
                                    >
                                      <span>{q.status === 'CONVERTED' ? 'Converted to Order' : 'Turn into Direct Order'}</span>
                                      {q.status !== 'CONVERTED' && <ArrowRight className="w-3.5 h-3.5" />}
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* DESKTOP TABLE (UNCHANGED) */}
            <div className="hidden lg:block overflow-x-auto">
            <table className="w-full min-w-[940px] lg:min-w-full text-left text-xs text-slate-700 dark:text-slate-300">
              <thead className="bg-slate-50 dark:bg-slate-950/80 text-slate-400 uppercase font-semibold text-[11px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3.5 w-10"></th>
                  <th className="px-4 py-3.5 min-w-[140px]">Quotation ID</th>
                  <th className="px-4 py-3.5 min-w-[110px]">Created On</th>
                  <th className="px-4 py-3.5 min-w-[110px]">Expires On</th>
                  <th className="px-4 py-3.5 min-w-[130px]">Time Remaining</th>
                  <th className="px-4 py-3.5 text-center">Suppliers Sent</th>
                  <th className="px-4 py-3.5 min-w-[180px]">Mail Delivery &amp; Ack</th>
                  <th className="px-4 py-3.5 text-center">Responses In</th>
                  <th className="px-4 py-3.5 text-right min-w-[130px]">Lowest Total (₹)</th>
                  <th className="px-4 py-3.5 text-center min-w-[120px]">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-medium">
                {quotationsData.map(q => {
                  const isExpanded = expandedRowId === q.id;

                  // Sort supplier responses cheapest first by default
                  const sortedSuppliers = [...q.suppliers].sort((a, b) => {
                    const totalA = a.responses[0] ? Number(a.responses[0].grandTotal) : Infinity;
                    const totalB = b.responses[0] ? Number(b.responses[0].grandTotal) : Infinity;
                    return sortAsc ? totalA - totalB : totalB - totalA;
                  });

                  return (
                    <React.Fragment key={q.id}>
                      {/* TOP LEVEL QUOTATION ROW */}
                      <tr 
                        onClick={() => setExpandedRowId(isExpanded ? null : q.id)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded 
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/20' 
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-850/50'
                        }`}
                      >
                        <td className="px-4 py-4 text-slate-400">
                          <ChevronRight className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-90 text-indigo-500' : ''}`} />
                        </td>
                        <td className="px-4 py-4">
                          <span className="font-extrabold text-indigo-600 dark:text-indigo-400 font-mono text-sm">{q.quotationNo}</span>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {q.items?.length || 0} items requested 
                            {q.items?.some(i => i.itemType === 'NON_INVENTORY') && (
                              <span className="ml-1 text-purple-600 dark:text-purple-400 font-semibold">
                                ({q.items.filter(i => i.itemType === 'NON_INVENTORY').length} non-inv)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 font-mono text-slate-600 dark:text-slate-400">
                          {format(new Date(q.createdAt), 'dd MMM yyyy')}
                        </td>
                        <td className="px-4 py-4 font-mono text-slate-600 dark:text-slate-400">
                          {format(new Date(q.expiryAt), 'dd MMM, HH:mm')}
                        </td>
                        <td className="px-4 py-4">
                          <TimeRemainingChip expiryAt={q.expiryAt} createdAt={q.createdAt} status={q.status} />
                        </td>
                        <td className="px-4 py-4 text-center font-bold text-slate-700 dark:text-slate-300">
                          {q.totalSent}
                        </td>
                        <td className="px-4 py-3.5">
                          {(() => {
                            const qMailMeta = getQuotationMailSummaryMeta(q.emailSummary, q.totalSent);
                            const sentOrAttemptTime = q.emailSummary?.latestSentAt || q.emailSummary?.latestAttemptAt;
                            const compactId = formatCompactAckId(q.emailSummary?.latestMessageId, q.emailSummary?.latestLogId);
                            return (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${qMailMeta.badgeClass}`}>
                                    <span className={`w-1.5 h-1.5 rounded-full ${qMailMeta.dotClass}`} />
                                    <span>{qMailMeta.label}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setMailPreviewTarget({ quotation: q, supplierId: q.suppliers?.[0]?.supplierId || null });
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold transition-colors cursor-pointer"
                                    title="Preview sent email, delivery status & SMTP acknowledgement"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Preview</span>
                                  </button>
                                </div>
                                <div className="text-[10px] font-mono text-slate-500 truncate">
                                  {sentOrAttemptTime ? `At: ${formatMailTimestamp(sentOrAttemptTime, false)}` : 'Not dispatched yet'}
                                </div>
                                {compactId !== '—' && (
                                  <div
                                    className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 truncate max-w-[190px]"
                                    title={q.emailSummary?.latestMessageId || q.emailSummary?.latestLogId || ''}
                                  >
                                    ID: {compactId}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-4 text-center">
                          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold font-mono ${
                            q.responsesIn > 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {q.responsesIn} / {q.totalSent}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-right font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                          {q.lowestTotal !== null ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              ₹ {q.lowestTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs font-normal">Pending</span>
                          )}
                        </td>
                        <td className="px-4 py-4 text-center">
                          {getStatusBadge(q.status)}
                        </td>
                      </tr>

                      {/* EXPANDED QUOTATION BREAKDOWN ROW */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={10} className="px-6 py-5 bg-slate-50/80 dark:bg-slate-950/60 border-y border-slate-200 dark:border-slate-800 space-y-6">
                            
                            {/* SECTION 1: REQUESTED ITEMS (INVENTORY + NON-INVENTORY) */}
                            <div className="space-y-2.5">
                              <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                                <Boxes className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                                <span>Requested Items Catalog ({q.items?.length || 0})</span>
                              </div>
                              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
                                <div className="overflow-x-auto">
                                  <table className="w-full min-w-[580px] lg:min-w-full text-left text-xs">
                                    <thead className="bg-slate-100/70 dark:bg-slate-950 text-slate-400 text-[10px] uppercase font-semibold border-b border-slate-200 dark:border-slate-800">
                                      <tr>
                                        <th className="px-4 py-2.5 w-10 text-center">#</th>
                                        <th className="px-4 py-2.5 w-32">Type</th>
                                        <th className="px-4 py-2.5">Item Name & Code</th>
                                        <th className="px-4 py-2.5">Category</th>
                                        <th className="px-4 py-2.5 text-center w-32">Quantity</th>
                                        <th className="px-4 py-2.5 text-center w-28">GST Applicable</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                                      {q.items?.length === 0 ? (
                                        <tr>
                                          <td colSpan={6} className="px-4 py-4 text-center text-slate-400 italic">No item details found</td>
                                        </tr>
                                      ) : (
                                        q.items?.map((it, idx) => (
                                          <tr key={it.id || idx} className="hover:bg-slate-50 dark:hover:bg-slate-850/60">
                                            <td className="px-4 py-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                                            <td className="px-4 py-2.5">
                                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${
                                                it.itemType === 'NON_INVENTORY'
                                                  ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                                  : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                              }`}>
                                                {it.itemType === 'NON_INVENTORY' ? '🚫 Non-Inventory' : '🌾 Raw Material'}
                                              </span>
                                            </td>
                                            <td className="px-4 py-2.5">
                                              <div className="font-bold text-slate-800 dark:text-slate-200">{it.materialName}</div>
                                              {it.materialCode && <div className="text-[10px] font-mono text-slate-400">{it.materialCode}</div>}
                                            </td>
                                            <td className="px-4 py-2.5 text-slate-500 font-mono text-xs">{it.category || 'General'}</td>
                                            <td className="px-4 py-2.5 text-center font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                              {it.quantity} {it.unit}
                                            </td>
                                            <td className="px-4 py-2.5 text-center">
                                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                                it.gstApplicable ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-slate-100 text-slate-500'
                                              }`}>
                                                {it.gstApplicable ? 'Yes' : 'No'}
                                              </span>
                                            </td>
                                          </tr>
                                        ))
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>

                            {/* SECTION 2: SUPPLIER RESPONSES COMPARISON */}
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                                <div className="flex items-center gap-2">
                                  <Building2 className="w-4 h-4 text-indigo-500" />
                                  <span>Supplier Quotes & Pricing for {q.quotationNo}</span>
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setSortAsc(!sortAsc); }}
                                  className="inline-flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                >
                                  <ArrowUpDown className="w-3 h-3" />
                                  <span>Sort by Total ({sortAsc ? 'Cheapest First' : 'Highest First'})</span>
                                </button>
                              </div>

                              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-900 shadow-xs">
                                <div className="overflow-x-auto">
                                  <table className="w-full min-w-[850px] lg:min-w-full text-left text-xs">
                                  <thead className="bg-slate-100 dark:bg-slate-950 text-slate-400 text-[10px] uppercase font-semibold border-b border-slate-200 dark:border-slate-800">
                                    <tr>
                                      <th className="px-4 py-2.5">Supplier</th>
                                      <th className="px-4 py-2.5">Email &amp; Delivery Ack</th>
                                      <th className="px-4 py-2.5">Responded On</th>
                                      <th className="px-4 py-2.5 text-right">Subtotal (₹)</th>
                                      <th className="px-4 py-2.5 text-right">Discount</th>
                                      <th className="px-4 py-2.5 text-right">Shipping</th>
                                      <th className="px-4 py-2.5 text-right">Other</th>
                                      <th className="px-4 py-2.5 text-right">GST Tax</th>
                                      <th className="px-4 py-2.5 text-right font-bold">Grand Total (₹)</th>
                                      <th className="px-4 py-2.5 text-center">Action</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                                    {sortedSuppliers.map((supRow, idx) => {
                                      const resp = supRow.responses[0]; // latest response
                                      const isCheapest = idx === 0 && resp;

                                      return (
                                        <tr key={supRow.id} className={isCheapest ? 'bg-emerald-50/30 dark:bg-emerald-950/20' : 'hover:bg-slate-50 dark:hover:bg-slate-850'}>
                                          <td className="px-4 py-3 font-bold text-slate-800 dark:text-slate-200">
                                            <div className="flex items-center gap-2">
                                              <span>{supRow.supplier?.name}</span>
                                              {supRow.status === 'RESUBMISSION_REQUESTED' && (
                                                <span className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-extrabold border border-amber-500/20 animate-pulse">
                                                  Resubmission Requested
                                                </span>
                                              )}
                                              {isCheapest && (
                                                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-extrabold border border-emerald-500/20">
                                                  Lowest Quote
                                                </span>
                                              )}
                                            </div>
                                          </td>
                                          <td className="px-4 py-3 font-mono text-slate-400 text-[11px]">
                                            <div className="text-slate-600 dark:text-slate-300 font-semibold">
                                              {supRow.supplierEmail || supRow.supplier?.email || 'N/A'}
                                            </div>
                                            {(() => {
                                              const del = supRow.emailDelivery || {};
                                              const mailMeta = getSupplierMailBadgeMeta(del);
                                              return (
                                                <div className="mt-1 space-y-0.5">
                                                  <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold border ${mailMeta.badgeClass}`}>
                                                      <span className={`w-1.5 h-1.5 rounded-full ${mailMeta.dotClass}`} />
                                                      {mailMeta.label}
                                                    </span>
                                                    {del.sentAt && (
                                                      <span className="text-[10px] text-slate-500">
                                                        {formatMailTimestamp(del.sentAt)}
                                                      </span>
                                                    )}
                                                  </div>
                                                  {(del.messageId || del.logId) && (
                                                    <div className="text-[10px] text-indigo-600 dark:text-indigo-400 truncate max-w-[230px]" title={del.messageId || del.logId}>
                                                      Ack: {formatCompactAckId(del.messageId, del.logId)}
                                                    </div>
                                                  )}
                                                  {del.errorMessage && (
                                                    <div className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold max-w-[240px] truncate" title={del.errorMessage}>
                                                      Err: {del.errorMessage}
                                                    </div>
                                                  )}
                                                </div>
                                              );
                                            })()}
                                          </td>
                                          <td className="px-4 py-3 font-mono text-slate-500">
                                            {supRow.respondedAt ? format(new Date(supRow.respondedAt), 'dd MMM, HH:mm') : <span className="text-slate-400 italic">No response yet</span>}
                                          </td>
                                          <td className="px-4 py-3 text-right font-mono text-slate-600 dark:text-slate-300">
                                            {resp ? `₹ ${Number(resp.subtotal).toFixed(2)}` : '—'}
                                          </td>
                                          <td className="px-4 py-3 text-right font-mono text-rose-500">
                                            {resp && Number(resp.discount) > 0 ? `- ₹ ${Number(resp.discount).toFixed(2)}` : '—'}
                                          </td>
                                          <td className="px-4 py-3 text-right font-mono text-slate-600 dark:text-slate-300">
                                            {resp && Number(resp.shipping) > 0 ? `₹ ${Number(resp.shipping).toFixed(2)}` : '—'}
                                          </td>
                                          <td className="px-4 py-3 text-right font-mono text-slate-600 dark:text-slate-300">
                                            {resp && Number(resp.otherCharges) > 0 ? `₹ ${Number(resp.otherCharges).toFixed(2)}` : '—'}
                                          </td>
                                          <td className="px-4 py-3 text-right font-mono text-slate-600 dark:text-slate-300">
                                            {resp ? `₹ ${Number(resp.taxTotal).toFixed(2)}` : '—'}
                                          </td>
                                          <td className="px-4 py-3 text-right font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                                            {resp ? (
                                              <span className={isCheapest ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                                                ₹ {Number(resp.grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                              </span>
                                            ) : (
                                              <span className="text-slate-400 text-xs font-normal">Pending</span>
                                            )}
                                          </td>
                                          <td className="px-4 py-3 text-center">
                                            <div className="flex items-center justify-center gap-2">
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setMailPreviewTarget({ quotation: q, supplierId: supRow.supplierId });
                                                }}
                                                className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-bold text-indigo-600 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 rounded-lg hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors cursor-pointer shrink-0"
                                                title="Preview sent email, delivery timestamp & SMTP acknowledgement ID"
                                              >
                                                <Eye className="w-3.5 h-3.5" />
                                                <span>Preview</span>
                                              </button>

                                              {supRow.status === 'RESUBMISSION_REQUESTED' ? (
                                                <Button
                                                  type="button"
                                                  disabled={q.status === 'CONVERTED' || resendingSupplierId === supRow.supplierId}
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (q.status === 'CONVERTED') return;
                                                    handleResendSupplierLink(q.id, supRow.supplierId);
                                                  }}
                                                  className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold text-[11px] rounded-xl px-3 py-1.5 h-8 shadow-sm transition-all hover:scale-105 flex items-center gap-1.5 shrink-0"
                                                  title={q.status === 'CONVERTED' ? 'Quotation already converted to PO' : 'Supplier requested to update pricing. Click to approve & resend email link.'}
                                                >
                                                  <RotateCcw className="w-3.5 h-3.5" />
                                                  <span>Approve Resubmission</span>
                                                </Button>
                                              ) : (
                                                <button
                                                  type="button"
                                                  disabled={q.status === 'CONVERTED' || resendingSupplierId === supRow.supplierId}
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    if (q.status === 'CONVERTED') return;
                                                    handleResendSupplierLink(q.id, supRow.supplierId);
                                                  }}
                                                  className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-30 disabled:cursor-not-allowed rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                                                  title={q.status === 'CONVERTED' ? 'Quotation already converted to PO' : 'Send or re-send quotation access link email to supplier'}
                                                >
                                                  <Send className="w-3.5 h-3.5" />
                                                  <span>{supRow.emailDelivery?.status === 'SENT' ? 'Re-send' : 'Send'}</span>
                                                </button>
                                              )}

                                              <Button
                                                type="button"
                                                disabled={!resp || q.status === 'CONVERTED'}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  if (q.status === 'CONVERTED') return;
                                                  handleTurnIntoDirectOrder(q, supRow, resp);
                                                }}
                                                className={
                                                  q.status === 'CONVERTED'
                                                    ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 font-extrabold text-[11px] rounded-xl px-3 py-1.5 h-8 border border-purple-500/20 flex items-center gap-1.5 shrink-0 cursor-not-allowed opacity-80"
                                                    : "bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-extrabold text-[11px] rounded-xl px-3 py-1.5 h-8 shadow-sm transition-all hover:scale-105 flex items-center gap-1.5 shrink-0"
                                                }
                                              >
                                                <span>{q.status === 'CONVERTED' ? 'Converted to Order' : 'Turn into Direct Order'}</span>
                                                {q.status !== 'CONVERTED' && <ArrowRight className="w-3.5 h-3.5" />}
                                              </Button>
                                            </div>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* CREATE RM QUOTATION SLIDE-OVER PANEL / DRAWER */}
      {showCreatePanel && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop */}
          <div 
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity animate-in fade-in duration-200"
            onClick={() => setShowCreatePanel(false)}
          />

          {/* Drawer Container */}
          <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-10 pointer-events-none">
            <div 
              className="pointer-events-auto w-screen max-w-full sm:max-w-xl md:max-w-2xl lg:max-w-3xl bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col h-full transition-all duration-300 ease-out animate-in slide-in-from-right duration-300"
              onClick={(e) => e.stopPropagation()}
            >
            
            {/* 1. FIXED PANEL HEADER (ALWAYS VISIBLE AT TOP) */}
            <div className="shrink-0 bg-gradient-to-r from-purple-700 via-indigo-600 to-violet-700 p-3.5 sm:p-6 text-white relative overflow-hidden shadow-md z-20">
              <div className="absolute -right-10 -top-10 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>
              <div className="absolute right-20 -bottom-10 w-28 h-28 bg-pink-500/20 rounded-full blur-xl pointer-events-none"></div>
              
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowCreatePanel(false);
                }}
                className="absolute top-3.5 sm:top-5 right-3.5 sm:right-5 p-2 sm:p-2.5 rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 text-white transition-all active:scale-95 cursor-pointer z-30 pointer-events-auto shadow-sm"
                title="Close panel"
                aria-label="Close panel"
              >
                <X className="w-4 h-4 sm:w-5 sm:h-5 pointer-events-none" />
              </button>
              <div className="flex items-center gap-2.5 sm:gap-3.5 relative z-10 pr-12 sm:pr-14">
                <div className="p-2 sm:p-3 rounded-2xl bg-white/15 border border-white/25 shadow-inner shrink-0">
                  <FileText className="w-5 h-5 sm:w-6 sm:h-6 text-white drop-shadow-sm" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-xl font-black tracking-tight truncate">Create Quotation Order Request</h2>
                  <p className="text-[11px] sm:text-xs text-purple-200/90 font-medium mt-0.5 truncate sm:whitespace-normal">
                    Send pricing requests to multiple suppliers via secure link
                  </p>
                </div>
              </div>
            </div>

            {/* 2. SCROLLABLE FORM BODY (SCROLLS SMOOTHLY BETWEEN HEADER & FOOTER) */}
            <form id="createQuoteForm" onSubmit={handleSendQuotationRequest} className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-4 sm:space-y-6">
              
              {/* SECTION A: GENERAL DETAILS */}
              <div className="bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-5 space-y-3.5 sm:space-y-4 shadow-xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  <span>General Details</span>
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <Label className="text-xs text-slate-500 dark:text-slate-400">Quotation Date</Label>
                    <Input
                      type="date"
                      value={quotationDate}
                      onChange={e => setQuotationDate(e.target.value)}
                      className="mt-1 font-mono text-xs rounded-xl bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                      required
                    />
                  </div>

                  <div>
                    <Label className="text-xs text-indigo-600 dark:text-indigo-400 font-bold">Expiry Date & Time* (Deadline)</Label>
                    <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 mt-1">
                      <Input
                        type="date"
                        value={expiryDate}
                        onChange={e => setExpiryDate(e.target.value)}
                        className="font-mono text-xs rounded-xl bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                        required
                      />
                      <Input
                        type="time"
                        value={expiryTime}
                        onChange={e => setExpiryTime(e.target.value)}
                        className="font-mono text-xs rounded-xl bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700"
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* Multi-Select Suppliers */}
                <div>
                  <Label className="text-xs text-indigo-600 dark:text-indigo-400 font-bold">Select Suppliers* (Multi-Select)</Label>
                  <div className="mt-1">
                    <MultiSupplierSelect
                      suppliers={suppliers}
                      selectedIds={selectedSupplierIds}
                      onChange={setSelectedSupplierIds}
                      onAddNew={() => setShowAddSupplierModal(true)}
                    />
                  </div>
                </div>
              </div>

              {/* SECTION B: SELECT ITEMS TO ADD (INVENTORY & NON-INVENTORY) */}
              <div className="bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-5 space-y-3.5 sm:space-y-4 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                    <Package className="w-4 h-4 shrink-0" />
                    <span>Select Items to Add (Inventory & Non-Inventory)</span>
                  </h3>
                  <div className="flex items-center gap-2.5 text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <span className="w-2 h-2 rounded-full bg-indigo-500"></span> Raw Material
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium">
                      <span className="w-2 h-2 rounded-full bg-purple-500"></span> Non-Inventory
                    </span>
                  </div>
                </div>

                <div className="w-full">
                  <QuotationItemSelect
                    items={purchasableItems}
                    value={null}
                    onChange={handleAddQuotationItem}
                    selectedIds={quotationItems.map((it) => it.materialId)}
                  />
                </div>

                {/* Responsive Requested Items Table */}
                <div className="border border-slate-200/80 dark:border-slate-800/80 rounded-xl overflow-hidden bg-white dark:bg-slate-900 shadow-inner">
                  {/* MOBILE ITEM CARDS (< sm) */}
                  <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800/60">
                    {quotationItems.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400 italic">
                        No items added yet. Select a raw material or non-inventory item above to add to request.
                      </div>
                    ) : (
                      quotationItems.map((item, index) => (
                        <div key={index} className="p-3 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[10px] text-slate-400">#{index + 1}</span>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                                  item.itemType === 'NON_INVENTORY'
                                    ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                    : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                }`}>
                                  {item.itemType === 'NON_INVENTORY' ? 'Non-Inv' : 'RM'}
                                </span>
                              </div>
                              <div className="font-bold text-xs text-slate-800 dark:text-slate-200 break-words">
                                {item.materialName}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {item.materialCode ? `${item.materialCode} • ` : ''}{item.category || 'General'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(index)}
                              className="text-rose-400 hover:text-rose-600 p-1 transition-colors cursor-pointer shrink-0"
                              title="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-2 items-end">
                            <div>
                              <div className="text-[10px] font-semibold text-slate-400 mb-1">Qty</div>
                              <Input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={item.quantity}
                                onChange={e => updateItemQty(index, e.target.value)}
                                className="h-8 font-mono text-xs text-center rounded-lg bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700"
                              />
                            </div>
                            <div>
                              <div className="text-[10px] font-semibold text-slate-400 mb-1">Unit</div>
                              <div className="h-8 flex items-center px-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
                                {item.unit}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] font-semibold text-slate-400 mb-1">GST</div>
                              <button
                                type="button"
                                onClick={() => toggleItemGst(index)}
                                className={`w-full h-8 px-2.5 rounded-lg text-[11px] font-extrabold border transition-all cursor-pointer ${
                                  item.gstApplicable 
                                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 shadow-xs' 
                                    : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                                }`}
                              >
                                {item.gstApplicable ? 'Yes' : 'No'}
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full min-w-[540px] sm:min-w-full text-left text-xs">
                      <thead className="bg-slate-100/80 dark:bg-slate-950/80 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="px-3 py-2.5 w-10 text-center">#</th>
                          <th className="px-3 py-2.5 w-24">Type</th>
                          <th className="px-3 py-2.5">Item Details</th>
                          <th className="px-3 py-2.5 w-24 sm:w-28 text-center">Quantity</th>
                          <th className="px-3 py-2.5 w-16 sm:w-20">Unit</th>
                          <th className="px-3 py-2.5 text-center w-24 sm:w-28">GST Applicable</th>
                          <th className="px-3 py-2.5 text-center w-12">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                        {quotationItems.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-8 text-center text-slate-400 italic">
                              No items added yet. Select a raw material or non-inventory item above to add to request.
                            </td>
                          </tr>
                        ) : (
                          quotationItems.map((item, index) => (
                            <tr key={index} className="hover:bg-slate-50 dark:hover:bg-slate-850/60 transition-colors">
                              <td className="px-3 py-2.5 text-center font-mono text-slate-400">{index + 1}</td>
                              <td className="px-3 py-2.5">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                                  item.itemType === 'NON_INVENTORY'
                                    ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                    : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                }`}>
                                  {item.itemType === 'NON_INVENTORY' ? 'Non-Inv' : 'RM'}
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-bold text-slate-800 dark:text-slate-200">{item.materialName}</div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {item.materialCode ? `${item.materialCode} • ` : ''}{item.category || 'General'}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <Input
                                  type="number"
                                  min="0.01"
                                  step="0.01"
                                  value={item.quantity}
                                  onChange={e => updateItemQty(index, e.target.value)}
                                  className="h-8 font-mono text-xs text-center rounded-lg bg-slate-50 dark:bg-slate-950 border-slate-300 dark:border-slate-700"
                                />
                              </td>
                              <td className="px-3 py-2.5 font-bold text-slate-600 dark:text-slate-300">{item.unit}</td>
                              <td className="px-3 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleItemGst(index)}
                                  className={`px-2.5 py-1 rounded-xl text-[10px] font-extrabold border transition-all cursor-pointer ${
                                    item.gstApplicable 
                                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 shadow-xs' 
                                      : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                                  }`}
                                >
                                  {item.gstApplicable ? 'Yes' : 'No'}
                                </button>
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => removeItem(index)}
                                  className="text-rose-400 hover:text-rose-600 p-1 transition-colors cursor-pointer"
                                  title="Remove item"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* SECTION C: ADDITIONAL NOTE / INSTRUCTIONS */}
              <div className="bg-slate-50/80 dark:bg-slate-950/50 border border-slate-200/80 dark:border-slate-800/80 rounded-2xl p-3 sm:p-5 space-y-2 shadow-xs">
                <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Instructions visible to supplier (Optional)
                </Label>
                <textarea
                  rows={3}
                  value={instructionNote}
                  onChange={e => setInstructionNote(e.target.value)}
                  placeholder="Enter special instructions or requirements visible to selected suppliers..."
                  className="w-full p-3 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                />
              </div>
            </form>

            {/* 3. FIXED PANEL FOOTER (ALWAYS VISIBLE AT BOTTOM) */}
            <div className="shrink-0 p-3 sm:p-5 border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex flex-col-reverse min-[400px]:flex-row items-stretch min-[400px]:items-center justify-between gap-2.5 sm:gap-3 shadow-lg z-20">
              <Button
                type="button"
                variant="outline"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowCreatePanel(false);
                }}
                className="rounded-xl text-xs border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors h-9 sm:h-10 px-4 cursor-pointer w-full min-[400px]:w-auto"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                form="createQuoteForm"
                disabled={createMutation.isPending}
                className="bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-extrabold text-xs rounded-xl px-4 sm:px-6 h-10 sm:h-11 shadow-lg shadow-indigo-600/25 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 w-full min-[400px]:w-auto"
              >
                {createMutation.isPending ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Sending Requests...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Send Quotation Request</span>
                  </>
                )}
              </Button>
            </div>

          </div>
        </div>
      </div>
      )}

      {/* QUICK ADD SUPPLIER MODAL */}
      {showAddSupplierModal && (
        <QuickAddSupplierModal
          onClose={() => setShowAddSupplierModal(false)}
          onAdded={(newSup) => {
            queryClient.invalidateQueries(['suppliers']);
            if (newSup?.id) {
              setSelectedSupplierIds([...selectedSupplierIds, newSup.id]);
            }
            setShowAddSupplierModal(false);
          }}
        />
      )}

      {/* EMAIL PREVIEW & DELIVERY ACKNOWLEDGEMENT MODAL */}
      {mailPreviewTarget && (
        <RMQuotationEmailPreviewModal
          quotation={mailPreviewTarget.quotation}
          initialSupplierId={mailPreviewTarget.supplierId}
          onClose={() => setMailPreviewTarget(null)}
          onResendSupplier={handleResendSupplierLink}
          resendingSupplierId={resendingSupplierId}
        />
      )}

    </div>
  );
}
