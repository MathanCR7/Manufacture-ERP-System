import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Swal from 'sweetalert2';
import {
  Edit, Trash2, Plus, Search, Tag, Package, DollarSign, Settings,
  ArrowLeft, Save, Loader2, AlertCircle, Info, Check, Percent, Clock, 
  X, Layers, Image as ImageIcon, Sparkles, ChevronRight, Eye, RefreshCw,
  PlusCircle, Sliders, ShieldAlert, TrendingUp, Grid, List as ListIcon,
  ChevronLeft, Award, HelpCircle, FileText, AlertTriangle,
  ArrowUpDown, ArrowUp, ArrowDown, RotateCcw, ChevronDown,
  Snowflake, Flame, GripVertical, Scale, FileSpreadsheet
} from 'lucide-react';
import { api } from '@/lib/axios';
import { fuzzyMatch, fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import useAuthStore from '@/app/store/authStore';
import useCompanyStore from '@/app/store/companyStore';

import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import SearchSelect from '@/components/ui/SearchSelect';
import UniversalUomSelect from '@/components/ui/UniversalUomSelect';
import HsnSelect from '@/components/forms/HsnSelect';
import { Pagination } from '@/components/ui/Pagination';
import MaterialMasterImportModal from '../components/MaterialMasterImportModal';
import ProductPriceHistoryModal from '../components/ProductPriceHistoryModal';
import DynamicProductSpecPanel from '../components/DynamicProductSpecPanel';
import SearchableSelect from '@/components/ui/SearchableSelect';

// Standard Factory Workflow Stages for manufacturing
const STANDARD_FACTORY_STAGES = [
  { name: 'Pasteurization', category: 'Thermal & Mixing', icon: 'Flame', color: 'amber', desc: 'Thermal pasteurization for food safety' },
  { name: 'Ageing', category: 'Thermal & Mixing', icon: 'Clock', color: 'blue', desc: 'Mix aging in refrigerated vats at 4°C' },
  { name: 'VAT', category: 'Thermal & Mixing', icon: 'Layers', color: 'indigo', desc: 'Holding and agitation in process tanks' },
  { name: 'Mixing', category: 'Thermal & Mixing', icon: 'Sliders', color: 'sky', desc: 'Emulsifying sugars, milk solids and fats' },
  { name: 'CF - Cont. Freezer', category: 'Freezing & Molding', icon: 'Snowflake', color: 'cyan', desc: 'Continuous scraped surface freezing' },
  { name: 'BF - Bath Freezer', category: 'Freezing & Molding', icon: 'Snowflake', color: 'teal', desc: 'Brine tank sub-zero mold immersion' },
  { name: 'CM - Candy Machine', category: 'Freezing & Molding', icon: 'Sparkles', color: 'purple', desc: 'Automated candy stick molding & insertion' },
  { name: 'Manual Weight', category: 'Packing & Finishing', icon: 'Award', color: 'emerald', desc: 'Manual weighing and portion verification' },
  { name: 'HT - Hardening Tunner', category: 'Freezing & Molding', icon: 'Snowflake', color: 'indigo', desc: 'Hardening tunnel blast freezing (-30°C)' },
  { name: 'PACKING', category: 'Packing & Finishing', icon: 'Package', color: 'emerald', desc: 'Primary wrapper and carton packing' },
  { name: 'LABLE AND PRINTING', category: 'Packing & Finishing', icon: 'Tag', color: 'violet', desc: 'MRP, batch code and barcode labeling' },
  { name: 'Freezing', category: 'Freezing & Molding', icon: 'Snowflake', color: 'blue', desc: 'Solidification and sub-zero chilling' },
  { name: 'QC', category: 'Quality & Lab', icon: 'Check', color: 'rose', desc: 'Sensory, physical & lab QC clearance' },
  { name: 'Storage', category: 'Storage & Intake', icon: 'Layers', color: 'slate', desc: 'Cold storage pallet staging & intake' }
];

const renderStageIcon = (iconName, className = "w-4 h-4") => {
  switch (iconName) {
    case 'Flame': return <Flame className={className} />;
    case 'Clock': return <Clock className={className} />;
    case 'Layers': return <Layers className={className} />;
    case 'Sliders': return <Sliders className={className} />;
    case 'Snowflake': return <Snowflake className={className} />;
    case 'Sparkles': return <Sparkles className={className} />;
    case 'Award': return <Award className={className} />;
    case 'Package': return <Package className={className} />;
    case 'Tag': return <Tag className={className} />;
    case 'Check': return <Check className={className} />;
    default: return <Clock className={className} />;
  }
};

const FORM_STEPS = [
  { id: 'basic', num: 1, step: 'Step 1', name: 'Product Spec', desc: 'Specs, Dimensions & Unit of Sale' },
  { id: 'operations', num: 2, step: 'Step 2', name: 'Workflow Stages', desc: 'Processing Timeline & Routing' }
];

const UOM_OPTIONS = [
  // Weight
  'gm', 'kg', 'mg', 'lb', 'oz', 'ton', 'metric ton', 'quintal',
  // Volume
  'liter', 'ml', 'cl', 'dl', 'gallon', 'quart', 'pint', 'fluid oz', 'cubic meter', 'cubic ft', 'cubic cm', 'cubic inch',
  // Length
  'meter', 'cm', 'mm', 'km', 'inch', 'feet', 'yard', 'mile',
  // Area
  'square meter', 'square ft', 'square cm', 'square inch', 'square yard', 'acre', 'hectare',
  // Count / Packaging
  'pcs', 'pair', 'dozen', 'gross', 'set', 'kit', 'bundle', 'box', 'carton', 'case', 'pack', 'bag', 'sack', 'pallet', 'tray', 'tube', 'bottle', 'can', 'drum', 'barrel', 'cylinder',
  // Roll / Sheet
  'roll', 'sheet', 'ream',
  // Time-based
  'hour', 'day',
  // Energy
  'kWh', 'MJ',
  // Other
  'unit', 'lot', 'assortment'
];

function UomSelect({ value, onChange, error, triggerClassName }) {
  return (
    <UniversalUomSelect
      value={value}
      onChange={onChange}
      error={!!error}
      triggerClassName={triggerClassName || "text-sm border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-205"}
    />
  );
}

// Custom Checkbox Component
function TableCheckbox({ checked, onChange, indeterminate }) {
  return (
    <label className="inline-flex items-center justify-center cursor-pointer group select-none">
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        onChange={onChange}
      />
      <div
        className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-all duration-150 group-hover:scale-105 shadow-3xs relative ${
          checked
            ? 'bg-indigo-600 border-indigo-600 text-white'
            : indeterminate
            ? 'bg-indigo-500 border-indigo-500 text-white'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 group-hover:border-indigo-500'
        }`}
      >
        {checked ? (
          <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />
        ) : indeterminate ? (
          <div className="w-2 h-0.5 bg-white rounded-full"></div>
        ) : null}
      </div>
    </label>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Searchable Item Select Component (Raw Materials & Non-Inventory Items)
   Includes debounced search input, type filter tabs, category & UOM badges.
   Exact replica of /purchase-orders/create selector with 200ms debounce.
   ───────────────────────────────────────────────────────────────────────────── */
const RawMaterialSelect = React.forwardRef(function RawMaterialSelect(
  { rawMaterials = [], value, onChange, error, lowStockIds = new Set() },
  ref
) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isDebouncing, setIsDebouncing] = useState(false);
  const [typeFilter, setTypeFilter] = useState('ALL'); // 'ALL' | 'RAW_MATERIAL' | 'NON_INVENTORY'
  const containerRef = useRef(null);
  const searchRef = useRef(null);

  // Debounced search query
  useEffect(() => {
    if (!search.trim()) {
      setDebouncedSearch('');
      setIsDebouncing(false);
      return;
    }
    setIsDebouncing(true);
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setIsDebouncing(false);
    }, 200);
    return () => clearTimeout(handler);
  }, [search]);

  React.useImperativeHandle(ref, () => ({
    openDropdown: () => {
      setOpen(true);
      setTimeout(() => {
        containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        searchRef.current?.focus();
      }, 50);
    },
    closeDropdown: () => setOpen(false),
    focusSearch: () => searchRef.current?.focus(),
  }));

  const rmCount = rawMaterials.filter(it => it.itemType === 'RAW_MATERIAL').length;
  const nonInvCount = rawMaterials.filter(it => it.itemType === 'NON_INVENTORY').length;

  const filtered = useMemo(() => {
    return rawMaterials.filter(item => {
      if (typeFilter !== 'ALL' && item.itemType !== typeFilter) return false;
      if (!debouncedSearch.trim()) return true;
      return fuzzyMatch([
        item.name,
        item.code,
        item.categoryName,
        item.category?.name,
        typeof item.category === 'string' ? item.category : '',
        item.displayUom,
        item.unitId,
        item.consumptionUnit,
        item.description,
        item.itemTypeLabel,
      ], debouncedSearch);
    });
  }, [rawMaterials, typeFilter, debouncedSearch]);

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

  useEffect(() => {
    if (open && searchRef.current) {
      searchRef.current.focus();
    }
  }, [open]);

  const handleSelect = (item) => {
    onChange(item);
    setOpen(false);
    setSearch('');
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange(null);
    setSearch('');
  };

  const isSelectedNonInv = value?.itemType === 'NON_INVENTORY';
  const selectedCategoryName = value ? (value.categoryName || value.category?.name || (typeof value.category === 'string' ? value.category : '')) : '';
  const selectedUomLabel = value ? (value.displayUom || value.unitId || value.consumptionUnit || 'units').toUpperCase() : '';

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        className={`w-full px-2.5 sm:px-3.5 h-10 border rounded-xl text-left flex items-center justify-between transition-all duration-150 shadow-xs ${
          open 
            ? 'bg-indigo-50/70 border-indigo-500 ring-2 ring-indigo-500/15 dark:bg-indigo-950/40 dark:border-indigo-500' 
            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500'
        } ${error ? 'border-rose-400 ring-2 ring-rose-500/20 bg-rose-50/30' : ''}`}
      >
        <div className="flex items-center gap-2 truncate min-w-0 flex-1">
          <div className={`p-1 rounded-md shrink-0 ${
            isSelectedNonInv 
              ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400' 
              : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
          }`}>
            {isSelectedNonInv ? <Layers className="w-3.5 h-3.5" /> : <Package className="w-3.5 h-3.5" />}
          </div>

          {value ? (
            <div className="flex items-center gap-1.5 sm:gap-2 truncate flex-wrap">
              <span className="font-semibold text-slate-900 dark:text-white text-xs truncate">
                {value.code} — {value.name}
              </span>
              <span className={`inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                isSelectedNonInv 
                  ? 'bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200/80 dark:border-purple-800/60' 
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60'
              }`}>
                {isSelectedNonInv ? '🚫 Non-Inventory' : '🌾 Raw Material'}
              </span>
              {selectedCategoryName && (
                <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 shrink-0">
                  <Tag className="w-2.5 h-2.5 mr-0.5 sm:mr-1 opacity-70" />
                  {selectedCategoryName}
                </span>
              )}
              {selectedUomLabel && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 shrink-0">
                  <Scale className="w-2.5 h-2.5 mr-0.5 sm:mr-1 opacity-70" />
                  {selectedUomLabel}
                </span>
              )}
            </div>
          ) : (
            <span className="text-slate-400 dark:text-slate-500 text-xs truncate font-medium">
              Click to select Raw Material or Non-Inventory Item (search by Name, Code, Category, or UOM)...
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0 ml-1.5">
          {value && (
            <span
              onMouseDown={handleClear}
              className="text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer p-0.5 rounded transition-colors"
              title="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180 text-indigo-500' : ''}`} />
        </div>
      </button>

      {open && (
        <div className="absolute z-50 mt-1.5 left-0 right-0 w-full max-w-[calc(100vw-1.5rem)] sm:max-w-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden animate-in fade-in-50 zoom-in-95 duration-150 ring-1 ring-black/5 dark:ring-white/5">
          {/* Quick Filter Tabs */}
          <div className="flex items-center gap-1.5 p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 overflow-x-auto">
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); setTypeFilter('ALL'); }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all shrink-0 cursor-pointer ${
                typeFilter === 'ALL'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
            >
              All Items ({rawMaterials.length})
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); setTypeFilter('RAW_MATERIAL'); }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all shrink-0 flex items-center gap-1 cursor-pointer ${
                typeFilter === 'RAW_MATERIAL'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 border border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
              }`}
            >
              <span>🌾 Raw Materials</span>
              <span className="text-[10px] opacity-80 font-mono">({rmCount})</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); setTypeFilter('NON_INVENTORY'); }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all shrink-0 flex items-center gap-1 cursor-pointer ${
                typeFilter === 'NON_INVENTORY'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-purple-700 dark:text-purple-400 border border-slate-200 dark:border-slate-700 hover:bg-purple-50 dark:hover:bg-purple-950/40'
              }`}
            >
              <span>🚫 Non-Inventory</span>
              <span className="text-[10px] opacity-80 font-mono">({nonInvCount})</span>
            </button>
          </div>

          <div className="p-2 border-b border-slate-100 dark:border-slate-800 relative bg-slate-50/70 dark:bg-slate-950/70">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Type to search by Name, Code, Category, or UOM..."
              className="w-full pl-8 pr-14 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 text-slate-900 dark:text-white"
            />
            <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
              {isDebouncing && (
                <Loader2 className="w-3.5 h-3.5 text-indigo-500 animate-spin" />
              )}
              {search && (
                <button
                  type="button"
                  onMouseDown={() => setSearch('')}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <ul className="max-h-56 sm:max-h-64 overflow-y-auto p-1.5 space-y-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-xs text-slate-400 flex flex-col items-center justify-center">
                <Search className="w-5 h-5 text-slate-300 dark:text-slate-600 mb-1" />
                <span className="font-medium">No items matched "{debouncedSearch || search}"</span>
                <span className="text-[10px] text-slate-400 mt-0.5">Try searching by code, category name, or unit</span>
              </li>
            ) : (
              filtered.map(rm => {
                const isNonInv = rm.itemType === 'NON_INVENTORY';
                const isLow = rm.isLowStock || lowStockIds.has(rm.id);
                const categoryName = rm.categoryName || rm.category?.name || (typeof rm.category === 'string' ? rm.category : '') || (isNonInv ? 'Non-Inventory' : 'General');
                const uomLabel = (rm.displayUom || rm.unitId || rm.consumptionUnit || 'units').toUpperCase();

                return (
                  <li
                    key={rm.id}
                    onMouseDown={() => handleSelect(rm)}
                    className={`px-2.5 sm:px-3 py-2 text-xs cursor-pointer rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-3 transition-colors ${
                      value?.id === rm.id
                        ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-200 dark:ring-indigo-800'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800/80'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <div className={`p-1 rounded-md shrink-0 ${
                        isNonInv 
                          ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400' 
                          : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                      }`}>
                        {isNonInv ? <Layers className="w-3.5 h-3.5" /> : <Package className="w-3.5 h-3.5" />}
                      </div>

                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`font-semibold text-xs truncate ${isLow ? 'text-rose-700 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                            {rm.name}
                          </span>
                          {isNonInv ? (
                            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-950/80 dark:text-purple-300 font-bold border border-purple-200 dark:border-purple-800 shrink-0">
                              Non-Inventory
                            </span>
                          ) : (
                            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 font-bold border border-emerald-200 dark:border-emerald-800 shrink-0">
                              Raw Material
                            </span>
                          )}
                          {isLow && (
                            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-400 font-bold border border-rose-200 dark:border-rose-800 shrink-0">
                              Low Stock
                            </span>
                          )}
                        </div>
                        {rm.description && rm.description !== rm.name && (
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                            {rm.description}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metadata Badges: Category, UOM & Code */}
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap sm:flex-nowrap pl-4 sm:pl-0">
                      {/* Category Badge */}
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60">
                        <Tag className="w-2.5 h-2.5 mr-1 opacity-70" />
                        {categoryName}
                      </span>

                      {/* UOM Badge */}
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 font-mono">
                        <Scale className="w-2.5 h-2.5 mr-1 opacity-70" />
                        {uomLabel}
                      </span>

                      {/* Code */}
                      <span className="text-[10px] font-mono font-medium text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                        {rm.code}
                      </span>

                      {/* Available Stock or Rate */}
                      {rm.itemType === 'RAW_MATERIAL' && rm.currentStock !== undefined && (
                        <span className="text-[10px] font-mono font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                          Avail: {Number(rm.currentStock).toFixed(1)} {uomLabel}
                        </span>
                      )}

                      {rm.ratePerUnit ? (
                        <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 ml-1">
                          ₹{Number(rm.ratePerUnit).toFixed(2)}
                        </span>
                      ) : null}
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
});

function ProductForm({ editId, onBack }) {
  const isEditMode = !!editId;
  const queryClient = useQueryClient();

  // Active form Step: 'basic' | 'recipe' | 'bom' | 'operations'
  const [activeTab, setActiveTab] = useState('basic');

  // Masters
  const [masters, setMasters] = useState({
    categories: [],
    units: [],
    stages: [],
    nonInventoryItems: [],
    rawMaterials: [],
    users: []
  });

  const getUomLabel = (unitId) => {
    if (!unitId) return 'units';
    const match = (masters.units || []).find(u => 
      u.id === unitId || 
      u.abbreviation.toLowerCase() === unitId.toLowerCase() || 
      u.name.toLowerCase() === unitId.toLowerCase()
    );
    return match ? match.abbreviation : unitId;
  };

  // State
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Form Fields
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [debouncedName, setDebouncedName] = useState('');
  const [nameMatches, setNameMatches] = useState([]);
  const [isNameFocused, setIsNameFocused] = useState(false);

  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');

  const categoryOptions = useMemo(() => {
    return (masters.categories || []).map(c => ({
      value: c.id,
      label: (c.name || '').toUpperCase()
    }));
  }, [masters.categories]);

  const subcategoryOptions = useMemo(() => {
    return (masters.subcategories || [])
      .filter(s => !categoryId || s.categoryId === categoryId)
      .map(s => ({
        value: s.id,
        label: (s.name || '').toUpperCase(),
        code: s.code ? s.code.toUpperCase() : '',
        subLabel: s.specTemplate ? 'SPEC TEMPLATE' : undefined
      }));
  }, [masters.subcategories, categoryId]);

  const handleFetchNextSystemCode = async () => {
    try {
      const res = await api.get('/products/next-code');
      if (res.data?.code) {
        setCode(res.data.code);
        return;
      }
    } catch (err) {
      console.warn('Backend next-code endpoint unavailable, calculating locally:', err);
    }
    try {
      const listRes = await api.get('/products?includeDeleted=true');
      const products = listRes.data || [];
      let maxNum = 0;
      products.forEach(p => {
        const m = p.code && p.code.match(/^FP-(\d+)$/);
        if (m) {
          const n = parseInt(m[1], 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      });
      setCode(`FP-${String(maxNum + 1).padStart(6, '0')}`);
    } catch (fallbackErr) {
      setCode('FP-000001');
    }
  };
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [specifications, setSpecifications] = useState({});
  const [customAttributes, setCustomAttributes] = useState([]);
  const [activeSubTemplate, setActiveSubTemplate] = useState(null);
  const [isGeneratingSku, setIsGeneratingSku] = useState(false);

  // Universal Core Attributes
  const [brand, setBrand] = useState('');
  const [description, setDescription] = useState('');
  const [dimensionLength, setDimensionLength] = useState('');
  const [dimensionWidth, setDimensionWidth] = useState('');
  const [dimensionHeight, setDimensionHeight] = useState('');
  const [dimensionUnit, setDimensionUnit] = useState('cm');
  const [weightValue, setWeightValue] = useState('');
  const [weightUnit, setWeightUnit] = useState('kg');
  const [material, setMaterial] = useState('');
  const [color, setColor] = useState('');
  const [size, setSize] = useState('');
  const [modelNumber, setModelNumber] = useState('');
  const [upcEan, setUpcEan] = useState('');
  const [countryOfOrigin, setCountryOfOrigin] = useState('');
  const [warranty, setWarranty] = useState('');
  const [keyFeatures, setKeyFeatures] = useState('');

  const [unitId, setUnitId] = useState('');
  const [stockMethod, setStockMethod] = useState('FIFO');
  const [openingStock, setOpeningStock] = useState(0);
  const [alertLevel, setAlertLevel] = useState(0);
  const [minOrderQty, setMinOrderQty] = useState(1);
  const [hsnCode, setHsnCode] = useState('');
  const [salePrice, setSalePrice] = useState(0);
  const [priceHistoryModalOpen, setPriceHistoryModalOpen] = useState(false);

  // Dynamic template watcher
  useEffect(() => {
    if (!subcategoryId) {
      setActiveSubTemplate(null);
      return;
    }
    const foundSub = (masters.subcategories || []).find(s => s.id === subcategoryId);
    if (foundSub?.specTemplate) {
      setActiveSubTemplate(foundSub.specTemplate);
    } else {
      api.get(`/product-spec-templates/by-subcategory/${subcategoryId}`)
        .then(res => setActiveSubTemplate(res.data))
        .catch(() => setActiveSubTemplate(null));
    }
  }, [subcategoryId, masters.subcategories]);

  // Smart SKU Generator
  const handleAutoGenerateSku = async () => {
    if (!name.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Product Name Required',
        text: 'Please enter a product name first before generating a smart SKU.'
      });
      return;
    }
    setIsGeneratingSku(true);
    try {
      const res = await api.post('/products/generate-sku', {
        categoryId,
        subcategoryId,
        name: name.trim()
      });
      if (res.data?.sku) {
        setSku(res.data.sku);
        if (!barcode && res.data.barcode) {
          setBarcode(res.data.barcode);
        }
      }
    } catch (err) {
      console.error('Failed to generate SKU', err);
    } finally {
      setIsGeneratingSku(false);
    }
  };

  // SOP / Image fields
  const [expectedOutput, setExpectedOutput] = useState(100);
  const [sopSteps, setSopSteps] = useState([{ stepNumber: 1, instruction: '', tempTime: '', safetyNote: '' }]);
  const [imageUrl, setImageUrl] = useState('');
  const [isSopLocked, setIsSopLocked] = useState(false);
  const [sopHistory, setSopHistory] = useState([]);

  // BoM (Raw Material Consumption)
  const [bom, setBom] = useState([]);
  const [selectedRmId, setSelectedRmId] = useState('');

  // Non Inventory Cost
  const [nonInventoryCosts, setNonInventoryCosts] = useState([]);
  const [selectedNonInventoryId, setSelectedNonInventoryId] = useState('');

  // Searchable Item Selection State (Raw Materials & Non-Inventory)
  const [selectedItem, setSelectedItem] = useState(null);
  const [itemError, setItemError] = useState(false);
  const rmSelectRef = useRef(null);

  // Combined selectable catalog items with Category & UOM metadata (matching /purchase-orders/create)
  const allSelectableItems = useMemo(() => {
    const rms = (masters.rawMaterials || []).map(rm => ({
      ...rm,
      itemType: 'RAW_MATERIAL',
      itemTypeLabel: 'Raw Material',
      categoryName: rm.category?.name || (typeof rm.category === 'string' ? rm.category : '') || rm.categoryName || 'General',
      displayUom: getUomLabel(rm.consumptionUnit || rm.unitId),
      isLowStock: Number(rm.alertLevel) > 0 && Number(rm.currentStock || 0) <= Number(rm.alertLevel),
      currentStock: Number(rm.currentStock || 0),
      ratePerUnit: Number(rm.ratePerUnit || 0),
    }));

    const nonInvs = (masters.nonInventoryItems || []).map(ni => ({
      ...ni,
      itemType: 'NON_INVENTORY',
      itemTypeLabel: 'Non-Inventory',
      categoryName: ni.category || 'Non-Inventory',
      displayUom: ni.unitId || 'pcs',
      isLowStock: false,
      currentStock: 0,
      ratePerUnit: Number(ni.ratePerUnit || ni.cost || 0),
    }));

    return [...rms, ...nonInvs];
  }, [masters.rawMaterials, masters.nonInventoryItems, masters.units]);

  // Set of low stock item IDs
  const lowStockIds = useMemo(() => {
    return new Set(
      allSelectableItems
        .filter(it => it.itemType === 'RAW_MATERIAL' && it.isLowStock)
        .map(it => it.id)
    );
  }, [allSelectableItems]);

  // Totals & Taxes (default 5% GST = CGST 2.5% + SGST 2.5% / IGST 5%)
  const [profitMargin, setProfitMargin] = useState(0);
  const [cgst, setCgst] = useState(2.5);
  const [sgst, setSgst] = useState(2.5);
  const [igst, setIgst] = useState(5);

  // Production Stages
  const [stages, setStages] = useState([]);
  const [draggedIndex, setDraggedIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedName(name);
    }, 300);
    return () => clearTimeout(handler);
  }, [name]);

  useEffect(() => {
    if (debouncedName.trim().length >= 1) {
      api.get('/products')
        .then(res => {
          const list = res.data || [];
          const matches = fuzzyFilterAndSort(list, debouncedName, (p) => [p.name])
            .filter(p => p.id !== editId);
          setNameMatches(matches);
        })
        .catch(err => console.error(err));
    } else {
      setNameMatches([]);
    }
  }, [debouncedName, editId]);

  const handleHsnSelect = (item) => {
    setHsnCode(item.hsn_code);
    if (item.gst_rate) {
      const halfRate = Number(item.gst_rate) / 2;
      setCgst(halfRate);
      setSgst(halfRate);
      setIgst(Number(item.gst_rate));
    }
  };

  // Fetch masters and product details
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        const [mastersRes, rmRes, nonInvRes] = await Promise.all([
          api.get('/products/masters'),
          api.get('/item-setup/raw-material').catch(() => ({ data: [] })),
          api.get('/item-setup/non-inventory-item').catch(() => ({ data: [] }))
        ]);
        const mastersData = mastersRes.data || {};
        const rawMaterials = (rmRes.data && Array.isArray(rmRes.data) && rmRes.data.length > 0) ? rmRes.data : (mastersData.rawMaterials || []);
        const nonInventoryItems = (nonInvRes.data && Array.isArray(nonInvRes.data) && nonInvRes.data.length > 0) ? nonInvRes.data : (mastersData.nonInventoryItems || []);
        
        setMasters({
          ...mastersData,
          rawMaterials,
          nonInventoryItems
        });

        if (isEditMode) {
          const prodRes = await api.get(`/products/${editId}`);
          const prod = prodRes.data;
          
          setName(prod.name ? prod.name.toUpperCase() : (prod.productName ? prod.productName.toUpperCase() : ''));
          
          // Strict requirement: Never overwrite existing product system code in edit mode!
          const existingSystemCode = prod.code || prod.systemCode || prod.specifications?.itemCode || '';
          setCode(existingSystemCode);
          if (!existingSystemCode) {
            await handleFetchNextSystemCode();
          }

          const catId = prod.categoryId || prod.category?.id || '';
          const matchedCategory = (mastersData.categories || []).find(c => 
            c.id === catId || 
            (c.name && prod.category?.name && c.name.toLowerCase() === prod.category.name.toLowerCase()) ||
            (c.name && prod.specifications?.group && c.name.toLowerCase() === prod.specifications.group.toLowerCase())
          );
          setCategoryId(matchedCategory ? matchedCategory.id : catId);

          const matchedSubcategory = (mastersData.subcategories || []).find(s =>
            s.id === prod.subcategoryId ||
            (s.name && prod.subcategory?.name && s.name.toLowerCase() === prod.subcategory.name.toLowerCase()) ||
            (s.name && prod.specifications?.category && s.name.toLowerCase() === prod.specifications.category.toLowerCase()) ||
            (s.code && prod.specifications?.series && s.code.toLowerCase() === prod.specifications.series.toLowerCase())
          );
          setSubcategoryId(matchedSubcategory ? matchedSubcategory.id : (prod.subcategoryId || ''));

          setSku(prod.sku || prod.specifications?.itemCode || prod.specifications?.sku || prod.code || '');
          const existingBarcode = prod.barcode || prod.upcEan || prod.specifications?.barcode || prod.specifications?.upcEan || '';
          setBarcode(existingBarcode);
          setUpcEan(existingBarcode);

          setSpecifications(prod.specifications || {});
          setCustomAttributes(Array.isArray(prod.customAttributes) ? prod.customAttributes : []);
          setBrand(prod.brand || prod.specifications?.brand || '');
          setDescription(prod.description || prod.specifications?.description || '');
          setDimensionLength(prod.dimensionLength != null ? String(prod.dimensionLength) : '');
          setDimensionWidth(prod.dimensionWidth != null ? String(prod.dimensionWidth) : '');
          setDimensionHeight(prod.dimensionHeight != null ? String(prod.dimensionHeight) : '');
          setDimensionUnit(prod.dimensionUnit || 'cm');
          setWeightValue(prod.weightValue != null ? String(prod.weightValue) : '');
          setWeightUnit(prod.weightUnit || 'kg');
          setMaterial(prod.material || '');
          setColor(prod.color || '');
          setSize(prod.size || prod.specifications?.sizeML || '');
          setModelNumber(prod.modelNumber || '');
          setCountryOfOrigin(prod.countryOfOrigin || '');
          setWarranty(prod.warranty || '');
          setKeyFeatures(prod.keyFeatures || '');
          const initialUnit = (prod.unit?.abbreviation || prod.unit?.name || prod.unitId || prod.specifications?.dimensionUnit || 'pcs').toLowerCase();
          const matchedOption = UOM_OPTIONS.find(u => u.toLowerCase() === initialUnit) || prod.unit?.abbreviation || prod.unit?.name || prod.unitId || 'pcs';
          setUnitId(matchedOption);
          setStockMethod(prod.stockMethod || 'FIFO');
          setOpeningStock(Number(prod.openingStock || 0));
          setAlertLevel(Number(prod.alertLevel || 0));
          setMinOrderQty(Math.max(1, Number(prod.minOrderQty || 1)));
          setHsnCode(prod.hsnCode || prod.specifications?.hsnCode || '');
          setProfitMargin(Number(prod.profitMargin || 0));

          if (prod.cgst !== undefined && prod.cgst !== null && Number(prod.cgst) > 0) {
            setCgst(Number(prod.cgst));
            setSgst(Number(prod.sgst || 0));
            setIgst(Number(prod.igst || 0));
          } else if (prod.specifications?.gstPercent !== undefined) {
            const gstP = Number(prod.specifications.gstPercent || 0);
            setCgst(gstP / 2);
            setSgst(gstP / 2);
            setIgst(gstP);
          } else {
            setCgst(Number(prod.cgst || 0));
            setSgst(Number(prod.sgst || 0));
            setIgst(Number(prod.igst || 0));
          }

          setSalePrice(Number(prod.salePrice || prod.specifications?.factoryPrice || prod.specifications?.salePrice || 0));
          
          setExpectedOutput(Number(prod.expectedOutput || 1));
          setSopSteps(prod.sopSteps && prod.sopSteps.length > 0 ? prod.sopSteps : [{ stepNumber: 1, instruction: '', tempTime: '', safetyNote: '' }]);
          setImageUrl(prod.imageUrl || '');
          setIsSopLocked(!!prod.isSopLocked);
          setSopHistory(prod.sopHistory || []);

          if (prod.bom && Array.isArray(prod.bom)) {
            setBom(prod.bom.map(item => {
              const matchedRM = (mastersData.rawMaterials || []).find(m => m.id === item.rmId) || item.rawMaterial;
              const getLocalUomLabel = (uid) => {
                if (!uid) return 'units';
                const match = (mastersData.units || []).find(u => 
                  u.id === uid || 
                  (u.abbreviation && u.abbreviation.toLowerCase() === uid.toLowerCase()) || 
                  (u.name && u.name.toLowerCase() === uid.toLowerCase())
                );
                return match ? match.abbreviation : uid;
              };
              const rmObj = matchedRM || item.rawMaterial;
              const uomLabel = rmObj ? getLocalUomLabel(rmObj.consumptionUnit || rmObj.unitId) : 'units';
              const rawConsumption = Number(item.consumptionPerUnit || 0);

              return {
                rmId: item.rmId,
                name: item.rawMaterial?.name || matchedRM?.name || 'Raw Material',
                code: item.rawMaterial?.code || matchedRM?.code || '',
                unitPrice: Number(item.unitPrice || matchedRM?.ratePerUnit || 0),
                consumption: rawConsumption,
                totalCost: Number(item.totalCost || (rawConsumption * Number(item.unitPrice || 0)) || 0),
                currentStock: matchedRM ? Number(matchedRM.currentStock || 0) : 0,
                uomLabel
              };
            }));
          }

          if (prod.nonInventoryCosts && Array.isArray(prod.nonInventoryCosts)) {
            setNonInventoryCosts(prod.nonInventoryCosts.map(item => ({
              itemId: item.itemId,
              name: item.item?.name || (mastersData.nonInventoryItems || []).find(n => n.id === item.itemId)?.name || '',
              cost: Number(item.cost || 0)
            })));
          }

          if (prod.stages && Array.isArray(prod.stages)) {
            setStages(prod.stages.map(item => ({
              stageId: item.stageId,
              name: item.stage?.name || (mastersData.stages || []).find(s => s.id === item.stageId)?.name || '',
              months: item.months || 0,
              days: item.days || 0,
              hours: item.hours || 0,
              minutes: item.minutes || 0,
              sortOrder: item.sortOrder || 0
            })));
          }

          const companySettings = useCompanyStore.getState().company;
          if (companySettings?.taxes && Array.isArray(companySettings.taxes) && (!prod.cgst && !prod.specifications?.gstPercent)) {
            const cgstTax = companySettings.taxes.find(t => t.name.toUpperCase() === 'CGST');
            const sgstTax = companySettings.taxes.find(t => t.name.toUpperCase() === 'SGST');
            const igstTax = companySettings.taxes.find(t => t.name.toUpperCase() === 'IGST');
            if (cgstTax) setCgst(Number(cgstTax.rate));
            if (sgstTax) setSgst(Number(sgstTax.rate));
            if (igstTax) setIgst(Number(igstTax.rate));
          }
        } else {
          // New product formulation mode: automatically get next FP- code
          await handleFetchNextSystemCode();
        }
      } catch (err) {
        console.error(err);
        setError('Failed to load product setup form parameters.');
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [editId, isEditMode]);

  // BoM Handlers (Raw Materials & Non-Inventory Items)
  const handleAddItem = () => {
    if (!selectedItem) {
      setItemError(true);
      return;
    }
    setItemError(false);
    const isDark = document.documentElement.classList.contains('dark');

    if (selectedItem.itemType === 'RAW_MATERIAL') {
      if (bom.some(item => item.rmId === selectedItem.id)) {
        Swal.fire({
          title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">Already Assigned</span>`,
          text: `Raw material "${selectedItem.name}" is already assigned to the BoM.`,
          icon: 'warning',
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
          timer: 3000,
          background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
          color: isDark ? '#f8fafc' : '#0f172a',
        });
        return;
      }

      const uomLabel = selectedItem.displayUom || getUomLabel(selectedItem.consumptionUnit || selectedItem.unitId);

      setBom(prev => [...prev, {
        rmId: selectedItem.id,
        itemType: 'RAW_MATERIAL',
        name: selectedItem.name,
        code: selectedItem.code,
        categoryName: selectedItem.categoryName || 'General',
        unitPrice: Number(selectedItem.ratePerUnit || 0),
        consumption: 1,
        totalCost: Number(selectedItem.ratePerUnit || 0),
        currentStock: Number(selectedItem.currentStock || 0),
        uomLabel
      }]);
      setSelectedItem(null);
    } else {
      // Non-Inventory item
      if (nonInventoryCosts.some(item => item.itemId === selectedItem.id)) {
        Swal.fire({
          title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">Already Added</span>`,
          text: `Non-inventory item "${selectedItem.name}" is already in overhead costs.`,
          icon: 'warning',
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
          timer: 3000,
          background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
          color: isDark ? '#f8fafc' : '#0f172a',
        });
        return;
      }

      setNonInventoryCosts(prev => [...prev, {
        itemId: selectedItem.id,
        name: selectedItem.name,
        code: selectedItem.code || '',
        categoryName: selectedItem.categoryName || 'Non-Inventory',
        displayUom: selectedItem.displayUom || 'pcs',
        cost: Number(selectedItem.ratePerUnit || selectedItem.cost || 0)
      }]);
      setSelectedItem(null);
    }
  };

  const handleAddRm = () => {
    if (!selectedRmId) return;
    if (bom.some(item => item.rmId === selectedRmId)) {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">Already Assigned</span>`,
        text: 'This ingredient raw material is already assigned to BOM.',
        icon: 'warning',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3500,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
      });
      return;
    }
    const rm = masters.rawMaterials.find(m => m.id === selectedRmId);
    if (!rm) return;

    const uomLabel = getUomLabel(rm.consumptionUnit || rm.unitId);

    setBom([...bom, {
      rmId: rm.id,
      name: rm.name,
      code: rm.code,
      unitPrice: Number(rm.ratePerUnit || 0),
      consumption: 1,
      totalCost: Number(rm.ratePerUnit || 0),
      currentStock: Number(rm.currentStock || 0),
      uomLabel
    }]);
    setSelectedRmId('');
  };

  const handleRmQtyChange = (index, value) => {
    const updated = [...bom];
    const val = Number(value) || 0;
    updated[index].consumption = val;
    updated[index].totalCost = val * updated[index].unitPrice;
    setBom(updated);
  };

  const handleRmChange = (index, field, value) => {
    const updated = [...bom];
    const val = Number(value) || 0;
    updated[index][field] = val;
    if (field === 'consumption' || field === 'unitPrice') {
      updated[index].totalCost = updated[index].consumption * updated[index].unitPrice;
    }
    setBom(updated);
  };

  const handleRemoveRm = (index) => {
    setBom(bom.filter((_, i) => i !== index));
  };

  // Non Inventory Cost Handlers
  const handleAddNonInventory = () => {
    if (!selectedNonInventoryId) return;
    if (nonInventoryCosts.some(item => item.itemId === selectedNonInventoryId)) {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm">Already Added</span>`,
        text: 'This utility cost factor is already added.',
        icon: 'warning',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3000
      });
      return;
    }
    const item = masters.nonInventoryItems.find(n => n.id === selectedNonInventoryId);
    if (!item) return;

    setNonInventoryCosts([...nonInventoryCosts, {
      itemId: item.id,
      name: item.name,
      cost: Number(item.ratePerUnit || 0)
    }]);
    setSelectedNonInventoryId('');
  };

  const handleNonInventoryChange = (index, value) => {
    const updated = [...nonInventoryCosts];
    updated[index].cost = Number(value) || 0;
    setNonInventoryCosts(updated);
  };

  const handleRemoveNonInventory = (index) => {
    setNonInventoryCosts(nonInventoryCosts.filter((_, i) => i !== index));
  };

  // Production Stage Handlers
  const handleStageTimeChange = (index, field, value) => {
    const updated = [...stages];
    updated[index][field] = Math.max(0, parseInt(value, 10) || 0);
    setStages(updated);
  };

  // Smart Rollover & Normalization: (>= 60 min -> +1 hr, >= 24 hr -> +1 day, >= 30 days -> +1 mo)
  const handleStageTimeBlur = (index) => {
    const updated = [...stages];
    const s = updated[index];
    if (!s) return;

    let m = Number(s.months || 0);
    let d = Number(s.days || 0);
    let h = Number(s.hours || 0);
    let min = Number(s.minutes || 0);

    // Roll over minutes (>= 60 min -> hours)
    if (min >= 60) {
      h += Math.floor(min / 60);
      min = min % 60;
    }

    // Roll over hours (>= 24 hr -> days)
    if (h >= 24) {
      d += Math.floor(h / 24);
      h = h % 24;
    }

    // Roll over days (>= 30 days -> months)
    if (d >= 30) {
      m += Math.floor(d / 30);
      d = d % 30;
    }

    updated[index].months = m;
    updated[index].days = d;
    updated[index].hours = h;
    updated[index].minutes = min;

    setStages(updated);
  };

  const handleMoveStage = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= stages.length) return;
    const updated = [...stages];
    const temp = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = temp;
    updated.forEach((s, idx) => {
      s.sortOrder = idx;
    });
    setStages(updated);
  };

  // Drag and drop handlers for timeline stages
  const handleDragStart = (e, index) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = () => {
    setDragOverIndex(null);
  };

  const handleDrop = (e, targetIndex) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const updated = [...stages];
    const [draggedItem] = updated.splice(draggedIndex, 1);
    updated.splice(targetIndex, 0, draggedItem);
    updated.forEach((s, idx) => {
      s.sortOrder = idx;
    });

    setStages(updated);
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleQuickToggleStage = (stageName) => {
    const isDark = document.documentElement.classList.contains('dark');
    const existingIndex = stages.findIndex(s => s.name.toLowerCase() === stageName.toLowerCase());

    if (existingIndex !== -1) {
      const removedStage = stages[existingIndex];
      const updated = stages.filter((_, i) => i !== existingIndex).map((s, idx) => ({ ...s, sortOrder: idx }));
      setStages(updated);
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-700 dark:text-slate-200">Removed Stage</span>`,
        text: `Removed "${removedStage.name}" from timeline.`,
        icon: 'info',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 1500,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
      });
      return;
    }

    const match = (masters.stages || []).find(s => s.name.toLowerCase() === stageName.toLowerCase());
    const stageId = match ? match.id : stageName;
    const name = match ? match.name : stageName;

    setStages(prev => [...prev, {
      stageId,
      name,
      months: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      sortOrder: prev.length
    }]);

    Swal.fire({
      title: `<span class="font-bold text-sm text-emerald-600">Stage Added</span>`,
      text: `Added "${name}" to timeline.`,
      icon: 'success',
      toast: true,
      position: 'top-end',
      showConfirmButton: false,
      timer: 1500,
      background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
      color: isDark ? '#f8fafc' : '#0f172a',
    });
  };

  // Human-readable cumulative process duration
  const totalWorkflowTime = useMemo(() => {
    let m = 0, d = 0, h = 0, min = 0;
    stages.forEach(s => {
      m += Number(s.months || 0);
      d += Number(s.days || 0);
      h += Number(s.hours || 0);
      min += Number(s.minutes || 0);
    });
    const extraH = Math.floor(min / 60);
    const remMin = min % 60;
    const totalH = h + extraH;
    const extraD = Math.floor(totalH / 24);
    const remH = totalH % 24;
    const totalD = d + extraD;
    const extraM = Math.floor(totalD / 30);
    const remD = totalD % 30;
    const totalM = m + extraM;

    const parts = [];
    if (totalM > 0) parts.push(`${totalM}mo`);
    if (remD > 0) parts.push(`${remD}d`);
    if (remH > 0) parts.push(`${remH}h`);
    if (remMin > 0 || parts.length === 0) parts.push(`${remMin}m`);
    return parts.join(' ');
  }, [stages]);

  // Wizard Step Navigation Handlers
  const handleNext = () => {
    if (activeTab === 'basic') {
      if (!name.trim()) {
        Swal.fire({
          title: 'Validation Error',
          text: 'Product name is required before proceeding to the next step.',
          icon: 'warning',
          confirmButtonColor: '#4f46e5'
        });
        return;
      }
      if (!categoryId) {
        Swal.fire({
          title: 'Validation Error',
          text: 'Please select a Category before proceeding.',
          icon: 'warning',
          confirmButtonColor: '#4f46e5'
        });
        return;
      }
      if (!unitId) {
        Swal.fire({
          title: 'Validation Error',
          text: 'Please select a Unit of Sale before proceeding.',
          icon: 'warning',
          confirmButtonColor: '#4f46e5'
        });
        return;
      }

      // Check mandatory fields defined in activeSubTemplate
      if (activeSubTemplate?.fields && activeSubTemplate.fields.length > 0) {
        const missing = [];
        activeSubTemplate.fields.forEach(f => {
          if (f.isMandatory) {
            const val = specifications[f.fieldKey];
            if (val === undefined || val === null || String(val).trim() === '') {
              missing.push(f.fieldName);
            }
          }
        });
        if (missing.length > 0) {
          Swal.fire({
            title: 'Mandatory Specifications Missing',
            html: `<div class="text-xs text-left"><p class="mb-2">The following mandatory specifications must be completed:</p><ul class="list-disc pl-4 text-rose-600 font-semibold space-y-1">${missing.map(m => `<li>${m}</li>`).join('')}</ul></div>`,
            icon: 'warning',
            confirmButtonColor: '#4f46e5'
          });
          return;
        }
      }

      setActiveTab('operations');
    }
  };

  const handlePrev = () => {
    if (activeTab === 'operations') setActiveTab('basic');
  };

  // Calculations
  const totalRmCost = bom.reduce((sum, item) => sum + Number(item.totalCost), 0);
  const totalNonInventoryCost = nonInventoryCosts.reduce((sum, item) => sum + Number(item.cost), 0);
  const totalCost = totalRmCost + totalNonInventoryCost;

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const isDark = document.documentElement.classList.contains('dark');

    if (!name) {
      Swal.fire({ title: 'Validation Error', text: 'Product name is required', icon: 'error' });
      return;
    }
    if (!categoryId) {
      Swal.fire({ title: 'Validation Error', text: 'Category is required', icon: 'error' });
      return;
    }
    if (!unitId) {
      Swal.fire({ title: 'Validation Error', text: 'Unit is required', icon: 'error' });
      return;
    }

    // Check mandatory fields defined in activeSubTemplate
    if (activeSubTemplate?.fields && activeSubTemplate.fields.length > 0) {
      const missing = [];
      activeSubTemplate.fields.forEach(f => {
        if (f.isMandatory) {
          const val = specifications[f.fieldKey];
          if (val === undefined || val === null || String(val).trim() === '') {
            missing.push(f.fieldName);
          }
        }
      });
      if (missing.length > 0) {
        Swal.fire({
          title: 'Mandatory Specifications Missing',
          html: `<div class="text-xs text-left"><p class="mb-2">The following mandatory specifications must be completed before saving:</p><ul class="list-disc pl-4 text-rose-600 font-semibold space-y-1">${missing.map(m => `<li>${m}</li>`).join('')}</ul></div>`,
          icon: 'warning',
          confirmButtonColor: '#4f46e5'
        });
        return;
      }
    }

    const parsedMoq = Number(minOrderQty);
    if (minOrderQty === '' || !Number.isFinite(parsedMoq) || parsedMoq < 1) {
      Swal.fire({ title: 'Validation Error', text: 'Minimum order quantity must be at least 1.', icon: 'error' });
      return;
    }

    setSaving(true);
    setError(null);
    const payload = {
      code: code ? code.trim().toUpperCase() : '',
      name: name.trim().toUpperCase(),
      productName: name.trim().toUpperCase(),
      categoryId,
      subcategoryId: subcategoryId || null,
      sku: sku ? sku.trim() : null,
      barcode: barcode ? barcode.trim() : null,
      specifications: specifications || {},
      customAttributes: customAttributes || [],
      brand: brand ? brand.trim() : null,
      description: description ? description.trim() : null,
      dimensionLength: dimensionLength !== '' ? Number(dimensionLength) : null,
      dimensionWidth: dimensionWidth !== '' ? Number(dimensionWidth) : null,
      dimensionHeight: dimensionHeight !== '' ? Number(dimensionHeight) : null,
      dimensionUnit: dimensionUnit || 'cm',
      weightValue: weightValue !== '' ? Number(weightValue) : null,
      weightUnit: weightUnit || 'kg',
      material: material ? material.trim() : null,
      color: color ? color.trim() : null,
      size: size ? size.trim() : null,
      modelNumber: modelNumber ? modelNumber.trim() : null,
      upcEan: upcEan ? upcEan.trim() : null,
      countryOfOrigin: countryOfOrigin ? countryOfOrigin.trim() : null,
      warranty: warranty ? warranty.trim() : null,
      keyFeatures: keyFeatures ? keyFeatures.trim() : null,
      unitId,
      stockMethod: stockMethod || 'FIFO',
      openingStock: Math.max(0, Number(openingStock || 0)),
      alertLevel: Math.max(0, Number(alertLevel || 0)),
      minOrderQty: Math.max(1, Math.round(Number(minOrderQty) || 1)),
      hsnCode: hsnCode || '',
      profitMargin: Math.max(0, Number(profitMargin || 0)),
      salePrice: Math.max(0, Number(salePrice || 0)),
      cgst: Number(cgst || 0),
      sgst: Number(sgst || 0),
      igst: Number(igst || 0),
      bom: bom
        .filter(b => b.rmId && String(b.rmId).trim())
        .map(b => ({
          rmId: b.rmId,
          consumption: Math.max(0, Number(b.consumption || 0)),
          unitPrice: Math.max(0, Number(b.unitPrice || 0)),
          totalCost: Math.max(0, Number(b.totalCost || (Number(b.consumption || 0) * Number(b.unitPrice || 0))))
        })),
      nonInventoryCosts: nonInventoryCosts
        .filter(n => n.itemId && String(n.itemId).trim())
        .map(n => ({
          itemId: n.itemId,
          cost: Math.max(0, Number(n.cost || 0))
        })),
      stages: stages
        .filter(s => s.stageId && String(s.stageId).trim())
        .map((s, idx) => {
          let m = Math.max(0, Math.round(Number(s.months || 0)));
          let d = Math.max(0, Math.round(Number(s.days || 0)));
          let h = Math.max(0, Math.round(Number(s.hours || 0)));
          let min = Math.max(0, Math.round(Number(s.minutes || 0)));

          if (min >= 60) {
            h += Math.floor(min / 60);
            min = min % 60;
          }
          if (h >= 24) {
            d += Math.floor(h / 24);
            h = h % 24;
          }
          if (d >= 30) {
            m += Math.floor(d / 30);
            d = d % 30;
          }

          return {
            stageId: s.stageId,
            months: m,
            days: d,
            hours: h,
            minutes: min,
            sortOrder: idx
          };
        }),
      expectedOutput: Math.max(1, Number(expectedOutput || 1)),
      sopSteps: (sopSteps || []).map((step, idx) => ({
        stepNumber: Math.max(1, Math.round(Number(step.stepNumber || idx + 1))),
        instruction: step.instruction || '',
        tempTime: step.tempTime || '',
        safetyNote: step.safetyNote || ''
      })),
      imageUrl: imageUrl || null,
      isSopLocked: isEditMode ? true : isSopLocked
    };

    try {
      let savedData;
      if (isEditMode) {
        savedData = (await api.put(`/products/${editId}`, payload)).data;
      } else {
        savedData = (await api.post('/products', payload)).data;
      }
      queryClient.invalidateQueries({ queryKey: ['products'] });
      Swal.fire({
        title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">${isEditMode ? 'Product Updated' : 'Product Created'}</span>`,
        text: `Product details saved successfully under code ${savedData?.code || code}.`,
        icon: 'success',
        confirmButtonColor: '#4f46e5',
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
      });
      onBack();
    } catch (err) {
      console.error('Failed to save product details:', err);
      let errorMsg = 'Failed to save product recipe details.';
      if (typeof err.response?.data?.error === 'string') {
        errorMsg = err.response.data.error;
      } else if (Array.isArray(err.response?.data?.error)) {
        errorMsg = err.response.data.error.map(e => `${e.path ? e.path.join('.') : 'field'}: ${e.message}`).join('; ');
      } else if (err.response?.data?.message) {
        errorMsg = err.response.data.message;
      } else if (err.message) {
        errorMsg = err.message;
      }
      setError(errorMsg);
      Swal.fire({
        title: `<span class="font-extrabold text-sm text-rose-600 dark:text-rose-400">Failed to Save Product</span>`,
        text: errorMsg,
        icon: 'error',
        confirmButtonColor: '#ef4444',
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48 bg-slate-200 dark:bg-slate-800" />
        <Skeleton className="h-[400px] w-full bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-5 space-y-4 mx-auto transition-all duration-300 animate__animated animate__fadeIn">
      {/* Header bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 sm:gap-4 pb-3 sm:pb-4 border-b border-slate-200 dark:border-slate-850">
        <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
          <Button 
            variant="ghost" 
            onClick={onBack} 
            className="p-2 shrink-0 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors rounded-xl border border-slate-200 dark:border-slate-700"
          >
            <ArrowLeft className="w-5 h-5 text-slate-600 dark:text-slate-350" />
          </Button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-605 dark:text-indigo-400 shrink-0" />
              <span className="break-words">{isEditMode ? `Edit Finished Product Spec: ${code}` : 'New Finished Product Formulation'}</span>
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">Configure ingredient recipe ratios and processing steps.</p>
          </div>
        </div>

        {/* Header Action Button: Next on early steps, Save Product on final workflow stage */}
        <div className="flex items-center gap-2 w-full md:w-auto justify-end shrink-0">
          {activeTab === 'operations' ? (
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={saving}
              className="w-full sm:w-auto justify-center bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs py-2.5 px-5 shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>{isEditMode ? 'Update Product' : 'Save Product'}</span>
                </>
              )}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleNext}
              className="w-full sm:w-auto justify-center bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-bold rounded-xl text-xs py-2.5 px-5 shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer"
            >
              <span>Next: Workflow Stages</span>
              <ChevronRight className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Error Notification Banner */}
      {error && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-2xl flex items-center justify-between text-xs text-rose-700 dark:text-rose-300 shadow-xs animate__animated animate__shakeX">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 text-rose-500" />
            <span className="font-semibold">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Progress Wizard Tracker - Modern Interactive Stepper */}
      <div className="hidden sm:flex justify-between items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-2.5 px-4 rounded-xl shadow-xs">
        {FORM_STEPS.map((node, index) => {
          const isCurrent = activeTab === node.id;
          const currentIndex = FORM_STEPS.findIndex(s => s.id === activeTab);
          const isCompleted = index < currentIndex;

          return (
            <React.Fragment key={node.id}>
              <button
                type="button"
                onClick={() => setActiveTab(node.id)}
                className={`flex items-center gap-2.5 text-left focus:outline-none group px-2.5 py-1.5 rounded-xl transition-all ${
                  isCurrent 
                    ? 'bg-indigo-50/60 dark:bg-indigo-950/30' 
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className={`w-7 h-7 rounded-full flex items-center justify-center font-extrabold text-xs transition-all ${
                  isCurrent 
                    ? 'bg-indigo-600 dark:bg-indigo-500 text-white shadow-sm ring-2 ring-indigo-500/20' 
                    : isCompleted 
                    ? 'bg-emerald-500 text-white shadow-xs' 
                    : 'bg-slate-100 dark:bg-slate-800 border dark:border-slate-700 text-slate-500 group-hover:text-indigo-600'
                }`}>
                  {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : node.num}
                </div>
                <div>
                  <span className={`text-[10px] block font-bold uppercase tracking-wider ${
                    isCurrent ? 'text-indigo-600 dark:text-indigo-400' : isCompleted ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                  }`}>
                    {node.step}
                  </span>
                  <span className={`text-xs font-bold ${
                    isCurrent ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}>
                    {node.name}
                  </span>
                </div>
              </button>
              {index < FORM_STEPS.length - 1 && (
                <div className="flex-1 mx-2 flex items-center justify-center">
                  <div className={`h-0.5 w-full rounded-full transition-all ${
                    index < currentIndex ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-800'
                  }`} />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
        {/* Main Content Form Area */}
        <div className="lg:col-span-3 space-y-4">
          {/* Mobile responsive active selector */}
          <div className="flex sm:hidden overflow-x-auto gap-2 p-1.5 bg-slate-100 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
            {FORM_STEPS.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 text-xs font-bold rounded-xl shrink-0 transition-all flex items-center gap-1.5 ${
                  activeTab === tab.id
                    ? 'bg-indigo-600 dark:bg-indigo-500 text-white shadow-md'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab.step}: {tab.name}</span>
              </button>
            ))}
          </div>

          {/* TAB 1: Basic Identity & Presentation */}
          {activeTab === 'basic' && (
            <Card className="bg-white dark:bg-slate-900 border border-slate-205 dark:border-slate-800 shadow-md">
              <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-550 dark:text-slate-400 flex items-center">
                  <Package className="w-4 h-4 mr-1.5 text-indigo-500" /> General Specifications
                </h3>
              </CardHeader>
              <CardContent className="p-3.5 sm:p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* 1. Category FIRST with SearchSelect */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Category *</label>
                      <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">Searchable</span>
                    </div>
                    <SearchSelect
                      value={categoryId}
                      onChange={(val) => {
                        setCategoryId(val);
                        setSubcategoryId('');
                      }}
                      options={categoryOptions}
                      placeholder="SELECT CATEGORY..."
                      searchPlaceholder="Search category..."
                      showSearch={true}
                      required={true}
                      triggerClassName="h-10 text-xs rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  {/* 2. Subcategory SECOND with Fuzzy SearchSelect */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Subcategory</label>
                      {activeSubTemplate ? (
                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 uppercase">
                          <Sparkles className="w-2.5 h-2.5" /> Template Active
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">Searchable</span>
                      )}
                    </div>
                    <SearchSelect
                      value={subcategoryId}
                      onChange={(val) => setSubcategoryId(val || '')}
                      options={subcategoryOptions}
                      placeholder="SELECT SUBCATEGORY (OPTIONAL)..."
                      searchPlaceholder="Fuzzy search subcategory..."
                      showSearch={true}
                      required={false}
                      triggerClassName="h-10 text-xs rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  {/* 3. System Code THIRD - user can enter or auto-generate */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">System Code *</label>
                      <button
                        type="button"
                        onClick={handleFetchNextSystemCode}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 flex items-center gap-1 cursor-pointer transition-colors uppercase"
                        title="Auto-generate next FP-XXXXXX sequence"
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        Auto-Gen FP
                      </button>
                    </div>
                    <Input
                      value={code}
                      style={{ textTransform: 'uppercase' }}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="E.G. FP-000001 OR CUSTOM CODE"
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-slate-800 dark:text-slate-100 rounded-xl text-xs h-10"
                    />
                  </div>

                  {/* 4. Product Name FOURTH */}
                  <div className="space-y-1 relative">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Product Name *</label>
                      <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">Capital only</span>
                    </div>
                    <Input
                      required
                      placeholder="E.G. VANILLA CUP CONTAINER"
                      value={name}
                      style={{ textTransform: 'uppercase' }}
                      onChange={(e) => setName(e.target.value.toUpperCase())}
                      onFocus={() => setIsNameFocused(true)}
                      onBlur={() => setTimeout(() => setIsNameFocused(false), 200)}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-850 dark:text-slate-100 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 font-semibold text-xs transition-all shadow-3xs h-10"
                    />

                    {/* Similar Duplicate Warn overlay - Only display when focused on Product Name */}
                    {isNameFocused && nameMatches.length > 0 && (
                      <div className="absolute z-20 w-full mt-1 bg-amber-50 dark:bg-amber-950/90 border border-amber-200 dark:border-amber-800 rounded-lg p-2.5 shadow-md flex items-start justify-between gap-2 animate__animated animate__fadeIn">
                        <div className="flex items-start gap-2 flex-1">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Similar products exist:</p>
                            <ul className="list-disc pl-3.5 mt-0.5 space-y-0.5 text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                              {nameMatches.slice(0, 3).map(m => (
                                <li key={m.id}>{m.name?.toUpperCase()} ({m.code})</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setIsNameFocused(false);
                          }}
                          className="text-amber-600 hover:text-amber-800 dark:hover:text-amber-200 p-0.5 rounded cursor-pointer"
                          title="Dismiss"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 5. Unit of Sale FIFTH */}
                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Unit of Sale *</label>
                    <UomSelect value={unitId} onChange={setUnitId} />
                  </div>

                  {/* Remaining fields unchanged */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Smart SKU</label>
                      <button
                        type="button"
                        onClick={handleAutoGenerateSku}
                        disabled={isGeneratingSku}
                        className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 flex items-center gap-1 cursor-pointer transition-colors uppercase"
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        {isGeneratingSku ? 'Generating...' : '✨ Auto-Gen'}
                      </button>
                    </div>
                    <Input
                      placeholder="E.G. DAI-KUL-MAL-0001"
                      value={sku}
                      style={{ textTransform: 'uppercase' }}
                      onChange={(e) => setSku(e.target.value.toUpperCase())}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs rounded-xl font-bold"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Barcode / UPC-EAN</label>
                    <Input
                      placeholder="E.G. 8901234567890"
                      value={barcode || upcEan}
                      style={{ textTransform: 'uppercase' }}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setBarcode(val);
                        setUpcEan(val);
                      }}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs rounded-xl"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Stock Queue Method</label>
                    <SearchableSelect
                      value={stockMethod}
                      onChange={(e) => setStockMethod(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 h-10 px-3 py-2 text-xs focus:outline-none"
                    >
                      <option value="FIFO">FIFO (First In First Out)</option>
                      <option value="LIFO">LIFO (Last In First Out)</option>
                    </SearchableSelect>
                  </div>
                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">HSN Code</label>
                    <HsnSelect
                      value={hsnCode}
                      onChange={(val) => setHsnCode(typeof val === 'string' ? val : (val?.target?.value || ''))}
                      onSelect={handleHsnSelect}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">GST Rate (%)</label>
                    <SearchableSelect
                      value={igst ?? 5}
                      onChange={(e) => {
                        const r = Number(e.target.value) || 0;
                        setIgst(r);
                        setCgst(r / 2);
                        setSgst(r / 2);
                      }}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 h-10 px-3 py-2 text-xs focus:outline-none font-bold"
                    >
                      <option value="0">0% (Exempt)</option>
                      <option value="5">5% (Standard Food / Ice Cream)</option>
                      <option value="12">12%</option>
                      <option value="18">18% (Standard Commercial)</option>
                      <option value="28">28%</option>
                    </SearchableSelect>
                  </div>
                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Buffer Opening Stock</label>
                    <Input type="number" min="0" value={openingStock} onChange={(e) => setOpeningStock(Number(e.target.value) || 0)} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-850 dark:text-slate-100 rounded-xl focus:ring-indigo-500 focus:border-indigo-500" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block">Min Level Threshold</label>
                    <Input type="number" min="0" value={alertLevel} onChange={(e) => setAlertLevel(Number(e.target.value) || 0)} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-850 dark:text-slate-100 rounded-xl focus:ring-indigo-500 focus:border-indigo-500" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-emerald-700 dark:text-emerald-400 uppercase block">Minimum Order Qty (MOQ) *</label>
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">Customer Store</span>
                    </div>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={minOrderQty}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setMinOrderQty('');
                        } else {
                          const parsed = Number(raw);
                          setMinOrderQty(Number.isFinite(parsed) ? raw : '');
                        }
                      }}
                      onBlur={() => {
                        const parsed = Number(minOrderQty);
                        setMinOrderQty(Number.isFinite(parsed) && parsed >= 1 ? Math.round(parsed) : 1);
                      }}
                      placeholder="e.g. 24"
                      className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-slate-850 dark:text-slate-100 rounded-xl focus:ring-emerald-500 focus:border-emerald-500 font-bold font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-2xs font-bold text-slate-500 dark:text-slate-400 uppercase block text-indigo-600 dark:text-indigo-400">Sale Price (INR) *</label>
                      {isEditMode && (
                        <button
                          type="button"
                          onClick={() => setPriceHistoryModalOpen(true)}
                          className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <TrendingUp className="w-2.5 h-2.5" />
                          Price History & BOM
                        </button>
                      )}
                    </div>
                    <Input type="number" min="0" step="0.01" value={salePrice} onChange={(e) => setSalePrice(Number(e.target.value) || 0)} className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-850 dark:text-slate-100 rounded-xl focus:ring-indigo-500 focus:border-indigo-500 font-bold" />
                  </div>
                </div>

                {/* Presentation Image */}
                <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                  <label className="text-2xs font-bold text-slate-550 dark:text-slate-400 uppercase block mb-2">Presentation Photo</label>
                  <div className="border-2 border-dashed border-slate-250 dark:border-slate-800 rounded-2xl p-4 text-center bg-slate-50/50 dark:bg-slate-950/20 flex flex-col items-center justify-center min-h-[140px] relative group overflow-hidden transition-all">
                    {imageUrl ? (
                      <>
                        <img src={imageUrl} alt="Product spec preview" className="max-h-[120px] object-contain rounded-xl shadow-xs" />
                        <button
                          type="button"
                          onClick={() => setImageUrl('')}
                          className="absolute top-2 right-2 p-1.5 bg-rose-500 hover:bg-rose-600 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-8 h-8 text-slate-350 dark:text-slate-650 mb-2" />
                        <p className="text-2xs text-slate-550 dark:text-slate-450 mb-2">Upload presentation photo of the finished product</p>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onloadend = () => setImageUrl(reader.result);
                              reader.readAsDataURL(file);
                            }
                          }}
                          className="text-xs file:mr-4 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:bg-indigo-50 dark:file:bg-slate-800 file:text-indigo-700 dark:file:text-slate-200 hover:file:bg-indigo-105 dark:hover:file:bg-slate-700 text-slate-405 dark:text-slate-500 cursor-pointer"
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Material Master Dynamic Specifications & Universal Attributes Panel */}
                <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
                  <DynamicProductSpecPanel
                    template={activeSubTemplate}
                    specifications={specifications}
                    setSpecifications={setSpecifications}
                    customAttributes={customAttributes}
                    setCustomAttributes={setCustomAttributes}
                    brand={brand} setBrand={setBrand}
                    productName={name} setProductName={setName}
                    description={description} setDescription={setDescription}
                    dimensionLength={dimensionLength} setDimensionLength={setDimensionLength}
                    dimensionWidth={dimensionWidth} setDimensionWidth={setDimensionWidth}
                    dimensionHeight={dimensionHeight} setDimensionHeight={setDimensionHeight}
                    dimensionUnit={dimensionUnit} setDimensionUnit={setDimensionUnit}
                    weightValue={weightValue} setWeightValue={setWeightValue}
                    weightUnit={weightUnit} setWeightUnit={setWeightUnit}
                    material={material} setMaterial={setMaterial}
                    color={color} setColor={setColor}
                    size={size} setSize={setSize}
                    modelNumber={modelNumber} setModelNumber={setModelNumber}
                    upcEan={upcEan} setUpcEan={setUpcEan}
                    countryOfOrigin={countryOfOrigin} setCountryOfOrigin={setCountryOfOrigin}
                    warranty={warranty} setWarranty={setWarranty}
                    keyFeatures={keyFeatures} setKeyFeatures={setKeyFeatures}
                  />
                </div>

                {/* Step 1 Navigation Footer */}
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 pt-4 sm:pt-6 mt-4 sm:mt-6 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs text-slate-400 dark:text-slate-500 font-medium flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0"></span>
                    <span>Step 1 of 2: Core Specifications & Sizing</span>
                  </div>
                  <Button
                    type="button"
                    onClick={handleNext}
                    className="w-full sm:w-auto justify-center bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-bold rounded-xl text-xs py-2.5 px-6 shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <span>Next: Workflow Stages</span>
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* TAB 2: Operations & Workflow Timeline (Final Step with Submission) */}
          {activeTab === 'operations' && (
            <div className="space-y-3.5 animate__animated animate__fadeIn">
              {/* 14 Standard Factory Stages Palette (Click chip to toggle Add / Remove) */}
              <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="py-2.5 px-3 sm:px-4 border-b border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-1.5 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-lg shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                        Standard Factory Stages Palette
                      </h4>
                      <p className="text-[10px] text-slate-400">
                        Click any stage chip to toggle (add or remove) from your timeline.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/60">
                      {stages.length} / 14 Selected
                    </span>
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60">
                      Duration: {totalWorkflowTime || '0m'}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="p-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                    {STANDARD_FACTORY_STAGES.map((std, sidx) => {
                      const isAdded = stages.some(s => s.name.toLowerCase() === std.name.toLowerCase());
                      return (
                        <button
                          key={std.name}
                          type="button"
                          onClick={() => handleQuickToggleStage(std.name)}
                          className={`p-2 rounded-xl text-left border transition-all relative flex flex-col justify-between h-[74px] group cursor-pointer ${
                            isAdded
                              ? 'bg-emerald-50/50 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700/80 shadow-xs hover:border-rose-400 hover:bg-rose-50/30'
                              : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 hover:shadow-xs hover:scale-[1.01]'
                          }`}
                          title={isAdded ? `Click to remove "${std.name}" from timeline` : `Click to add "${std.name}" to timeline`}
                        >
                          <div className="flex items-start justify-between w-full">
                            <div className={`p-1 rounded-md transition-colors ${
                              isAdded 
                                ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 group-hover:bg-rose-100 group-hover:text-rose-700 dark:group-hover:bg-rose-950 dark:group-hover:text-rose-300' 
                                : 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 shadow-xs'
                            }`}>
                              {renderStageIcon(std.icon, "w-3 h-3")}
                            </div>
                            <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-md transition-colors ${
                              isAdded 
                                ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 group-hover:bg-rose-100 group-hover:text-rose-700' 
                                : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              <span className={isAdded ? 'group-hover:hidden' : ''}>{isAdded ? '✓ Added' : `+ ${sidx + 1}`}</span>
                              {isAdded && <span className="hidden group-hover:inline text-rose-600 font-bold">✕ Del</span>}
                            </span>
                          </div>
                          <div>
                            <div className="font-bold text-slate-800 dark:text-slate-100 text-[11px] leading-tight truncate">
                              {std.name}
                            </div>
                            <div className={`text-[9px] truncate transition-colors ${
                              isAdded 
                                ? 'text-emerald-600 dark:text-emerald-400 group-hover:text-rose-600 font-medium' 
                                : 'text-slate-400 dark:text-slate-500'
                            }`}>
                              {isAdded ? 'Click to remove' : std.category}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Manufacturing Stages Timeline - Drag & Drop Sequence & Duration Editor */}
              <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm rounded-xl overflow-hidden">
                <CardHeader className="py-2.5 px-3 sm:px-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-1.5">
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                      Configured Timeline Sequence ({stages.length} {stages.length === 1 ? 'stage' : 'stages'})
                    </h4>
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
                    <GripVertical className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    Drag and drop cards to reorder sequence
                  </span>
                </CardHeader>
                <CardContent className="p-3">
                  {stages.length === 0 ? (
                    <div className="py-8 text-center space-y-2">
                      <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-950/40 text-indigo-500 flex items-center justify-center mx-auto">
                        <Sliders className="w-5 h-5" />
                      </div>
                      <h5 className="font-bold text-xs text-slate-700 dark:text-slate-200">No Stages Selected</h5>
                      <p className="text-[11px] text-slate-400 max-w-sm mx-auto">
                        Click any of the 14 stage chips in the palette above to build your production pipeline.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2 relative before:absolute before:left-4 before:top-2 before:bottom-2 before:w-[2px] before:bg-indigo-100 dark:before:bg-indigo-950/60">
                      {stages.map((st, idx) => {
                        const stdConfig = STANDARD_FACTORY_STAGES.find(s => s.name.toLowerCase() === st.name.toLowerCase());
                        const isBeingDragged = draggedIndex === idx;
                        const isDragTarget = dragOverIndex === idx && draggedIndex !== idx;

                        return (
                          <div 
                            key={st.stageId || idx}
                            draggable
                            onDragStart={(e) => handleDragStart(e, idx)}
                            onDragOver={(e) => handleDragOver(e, idx)}
                            onDragLeave={handleDragLeave}
                            onDrop={(e) => handleDrop(e, idx)}
                            onDragEnd={handleDragEnd}
                            className={`flex gap-2 relative items-center group transition-all duration-150 ${
                              isBeingDragged ? 'opacity-30 scale-[0.98]' : ''
                            } ${
                              isDragTarget ? 'ring-2 ring-indigo-500 ring-offset-1 rounded-xl bg-indigo-50/20' : ''
                            }`}
                          >
                            {/* Circle badge marker with drag handle */}
                            <div 
                              className="z-10 flex items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border-2 border-indigo-500 text-indigo-600 dark:text-indigo-400 font-mono font-extrabold text-xs shrink-0 shadow-2xs cursor-grab active:cursor-grabbing hover:bg-indigo-50/50 transition-all"
                              title="Drag to reorder sequence"
                            >
                              #{idx + 1}
                            </div>
                            
                            <div className="flex-1 p-2.5 bg-slate-50/70 dark:bg-slate-950/40 hover:bg-slate-50 dark:hover:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all">
                              <div className="flex items-center gap-2">
                                <div 
                                  className="p-1 rounded text-slate-400 hover:text-indigo-600 cursor-grab active:cursor-grabbing transition-all"
                                  title="Drag to reorder sequence"
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </div>

                                <div>
                                  <div className="flex items-center gap-2">
                                    <h4 className="font-extrabold text-slate-900 dark:text-slate-100 text-xs tracking-wide">
                                      {st.name}
                                    </h4>
                                    {stdConfig && (
                                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 border border-indigo-200/50 dark:border-indigo-900/50">
                                        {stdConfig.category}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 truncate max-w-xs sm:max-w-sm">
                                    {stdConfig?.desc || 'Set estimated lead time needed for this stage.'}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 justify-between sm:justify-end">
                                <div className="grid grid-cols-4 sm:flex gap-1 items-center text-2xs text-slate-500 font-bold font-mono flex-1 sm:flex-none">
                                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800" title="Months (0-36)">
                                    <Input 
                                      type="number" 
                                      className="w-7 sm:w-9 h-6 p-0 text-center bg-transparent border-0 font-bold text-xs focus:ring-0 text-slate-900 dark:text-white" 
                                      min="0" 
                                      max="36"
                                      value={st.months} 
                                      onChange={(e) => handleStageTimeChange(idx, 'months', e.target.value)} 
                                      onBlur={() => handleStageTimeBlur(idx)}
                                    />
                                    <span className="text-slate-400 text-[10px]">Mo</span>
                                  </div>
                                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800" title="Days (0-29 days; 30+ rolls over to 1 Month)">
                                    <Input 
                                      type="number" 
                                      className="w-7 sm:w-9 h-6 p-0 text-center bg-transparent border-0 font-bold text-xs focus:ring-0 text-slate-900 dark:text-white" 
                                      min="0" 
                                      max="30"
                                      value={st.days} 
                                      onChange={(e) => handleStageTimeChange(idx, 'days', e.target.value)} 
                                      onBlur={() => handleStageTimeBlur(idx)}
                                    />
                                    <span className="text-slate-400 text-[10px]">Day</span>
                                  </div>
                                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800" title="Hours (0-23 hours; 24+ rolls over to 1 Day)">
                                    <Input 
                                      type="number" 
                                      className="w-7 sm:w-9 h-6 p-0 text-center bg-transparent border-0 font-bold text-xs focus:ring-0 text-slate-900 dark:text-white" 
                                      min="0" 
                                      max="23"
                                      value={st.hours} 
                                      onChange={(e) => handleStageTimeChange(idx, 'hours', e.target.value)} 
                                      onBlur={() => handleStageTimeBlur(idx)}
                                    />
                                    <span className="text-slate-400 text-[10px]">Hr</span>
                                  </div>
                                  <div className="flex items-center gap-1 bg-white dark:bg-slate-900 px-1.5 py-0.5 rounded-lg border border-slate-200 dark:border-slate-800" title="Minutes (0-59 minutes; 60+ rolls over to 1 Hour)">
                                    <Input 
                                      type="number" 
                                      className="w-7 sm:w-9 h-6 p-0 text-center bg-transparent border-0 font-bold text-xs focus:ring-0 text-slate-900 dark:text-white" 
                                      min="0" 
                                      max="59"
                                      value={st.minutes} 
                                      onChange={(e) => handleStageTimeChange(idx, 'minutes', e.target.value)} 
                                      onBlur={() => handleStageTimeBlur(idx)}
                                    />
                                    <span className="text-slate-400 text-[10px]">Min</span>
                                  </div>
                                </div>

                                <button 
                                  type="button" 
                                  onClick={() => handleRemoveStage(idx)} 
                                  className="text-rose-500 hover:text-rose-600 p-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-all"
                                  title="Remove stage"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>

                {/* Step 4 Navigation Footer - Final Submission */}
                <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handlePrev}
                    className="w-full sm:w-auto justify-center rounded-xl text-xs py-2 px-4 flex items-center gap-2 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous: Product Spec</span>
                  </Button>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3">
                    <span className="text-2xs text-slate-400 dark:text-slate-500 font-medium">
                      Step 2 of 2: Pipeline Ready ({stages.length} stages)
                    </span>
                    <Button
                      type="button"
                      onClick={handleSubmit}
                      disabled={saving}
                      className="w-full sm:w-auto justify-center bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white font-extrabold rounded-xl text-xs py-2 px-6 shadow-md hover:shadow-lg transition-all flex items-center gap-2 cursor-pointer"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Saving Product...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-4 h-4 stroke-[3]" />
                          <span>{isEditMode ? 'Update Product' : 'Save Product'}</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </div>

        {/* Real-time Pricing Summary Sticky Sidebar */}
        <div className="space-y-4">
          <div className="bg-indigo-50/20 dark:bg-indigo-950/10 border border-indigo-100 dark:border-indigo-900/40 p-4 rounded-2xl space-y-3 sticky top-6 shadow-md transition-all">
            <div>
              <h4 className="font-extrabold text-sm text-slate-800 dark:text-white flex items-center">
                <Sparkles className="w-4 h-4 mr-1.5 text-indigo-600 dark:text-indigo-400 animate-pulse" /> Live Cost & Stage Matrix
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Summary of formulation & processing timeline.</p>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between pb-1.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Ingredient Cost (BOM):</span>
                <span className="font-mono font-bold dark:text-white">₹{totalRmCost.toFixed(2)}</span>
              </div>
              <div className="flex justify-between pb-1.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Pipeline Stages:</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{stages.length} stages</span>
              </div>
              <div className="flex justify-between pb-1.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Est. Lead Time:</span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{totalWorkflowTime || '0m'}</span>
              </div>
              <div className="flex justify-between pt-0.5 font-extrabold text-indigo-600 dark:text-indigo-400 text-sm">
                <span>Selling Price:</span>
                <span className="font-mono">₹{Number(salePrice || 0).toFixed(2)}</span>
              </div>
            </div>

            {/* Sidebar Action Button: Display Save Product on last stage only */}
            {activeTab === 'operations' ? (
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={saving}
                className="w-full bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white font-extrabold py-2.5 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving Product...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>{isEditMode ? 'Update Product' : 'Save Product'}</span>
                  </>
                )}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleNext}
                className="w-full bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-extrabold py-2.5 rounded-xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Next: Workflow Stages</span>
                <ChevronRight className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Product Price Management & History Intelligence Modal */}
      {isEditMode && (
        <ProductPriceHistoryModal
          isOpen={priceHistoryModalOpen}
          productId={editId}
          productName={name}
          productCode={code}
          onClose={() => setPriceHistoryModalOpen(false)}
          onPriceUpdated={(data) => {
            if (data?.currentSalePrice) setSalePrice(data.currentSalePrice);
          }}
        />
      )}
    </div>
  );
}

export default function ProductListPage() {
  const user = useAuthStore(s => s.user);
  const canEdit = user?.role === 'MAIN_MASTER';
  const canEditMoq = canEdit || user?.role === 'SUPERVISOR';

  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [view, setView] = useState('list'); // 'list' | 'add' | 'edit'
  const [displayMode, setDisplayMode] = useState('grid'); // Default: 12 items in card grid as requested
  const [editId, setEditId] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [priceHistoryProduct, setPriceHistoryProduct] = useState(null);
  const [editingMoqId, setEditingMoqId] = useState(null);
  const [editingMoqValue, setEditingMoqValue] = useState('1');
  // Default sort is code ascending (PRD-00001 first) as requested
  const [sortBy, setSortBy] = useState('code_asc');
  const itemsPerPage = 12;

  const updateMoqMutation = useMutation({
    mutationFn: async ({ id, minOrderQty: nextMoq }) => (await api.patch(`/products/${id}/moq`, { minOrderQty: nextMoq })).data,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setEditingMoqId(null);
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">MOQ Saved</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${data?.message || 'Minimum order quantity updated.'}</p>`,
        icon: 'success',
        iconColor: '#10b981',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 2400,
        timerProgressBar: true,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-xl border border-emerald-100 dark:border-emerald-950 shadow-lg p-3.5',
          timerProgressBar: 'bg-emerald-500'
        }
      });
    },
    onError: (err) => {
      Swal.fire({
        icon: 'error',
        title: 'MOQ Update Failed',
        text: err.response?.data?.error || err.message || 'Could not update minimum order quantity.'
      });
    }
  });

  const handleStartMoqEdit = (item) => {
    setEditingMoqId(item.id);
    setEditingMoqValue(String(Math.max(1, Number(item.minOrderQty || 1))));
  };

  const handleSaveMoq = (item) => {
    const parsed = Number(editingMoqValue);
    if (editingMoqValue === '' || !Number.isFinite(parsed) || parsed < 1) {
      Swal.fire({
        icon: 'warning',
        title: 'Invalid MOQ',
        text: 'Minimum order quantity must be at least 1.'
      });
      return;
    }
    updateMoqMutation.mutate({ id: item.id, minOrderQty: Math.round(parsed) });
  };

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products'],
    queryFn: async () => (await api.get('/products')).data
  });

  const { data: subcategories = [] } = useQuery({
    queryKey: ['product-subcategories'],
    queryFn: async () => (await api.get('/product-subcategories')).data
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => await api.delete(`/products/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setSelectedIds(prev => prev.filter(x => x !== editId));
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Product Removed</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Finished product configuration deleted and recorded in audit log.</p>`,
        icon: 'success',
        iconColor: '#10b981',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3000,
        timerProgressBar: true,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-xl border border-emerald-100 dark:border-emerald-950 shadow-lg p-3.5',
          timerProgressBar: 'bg-emerald-500'
        }
      });
    },
    onError: (err) => {
      const isDark = document.documentElement.classList.contains('dark');
      const data = err.response?.data;
      const refs = data?.references || {};
      const orders = refs.orders || [];
      const batches = refs.batches || [];
      const movements = refs.stockMovements || 0;
      const wastages = refs.wastages || 0;

      if (orders.length > 0 || batches.length > 0 || movements > 0 || wastages > 0) {
        Swal.fire({
          title: '<span class="text-base font-bold text-rose-600 dark:text-rose-400">Cannot Delete Product</span>',
          html: `
            <div class="text-left text-xs space-y-2.5 mt-2">
              <div class="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
                ${data.message || 'This product is already billed or referenced in transactions.'}
              </div>
              ${orders.length > 0 ? `
                <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Associated Sales / Billing Orders (${orders.length}):</div>
                <div class="max-h-28 overflow-y-auto space-y-1 border border-slate-200 dark:border-slate-800 rounded-lg p-2 bg-slate-50 dark:bg-slate-900">
                  ${orders.map(orderNo => `
                    <div class="flex items-center justify-between text-xs py-0.5 border-b border-slate-200/50 dark:border-slate-800/50 last:border-0 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      <span>${orderNo}</span>
                      <span class="text-[10px] text-amber-600 dark:text-amber-400 font-sans font-medium">Billed Transaction</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              ${batches.length > 0 ? `
                <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mt-2">Associated Production Batches (${batches.length}):</div>
                <div class="max-h-24 overflow-y-auto space-y-1 border border-slate-200 dark:border-slate-800 rounded-lg p-2 bg-slate-50 dark:bg-slate-900">
                  ${batches.map(batchNo => `
                    <div class="flex items-center justify-between text-xs py-0.5 border-b border-slate-200/50 dark:border-slate-800/50 last:border-0 font-mono text-emerald-600 dark:text-emerald-400">
                      <span>${batchNo}</span>
                      <span class="text-[10px] text-slate-400 font-sans font-medium">Manufactured Batch</span>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
              <p class="text-[11px] text-slate-500 dark:text-slate-400">
                Products with sales invoices, quotations, POS, or production history cannot be deleted to preserve financial audit integrity.
              </p>
            </div>
          `,
          icon: 'error',
          confirmButtonText: 'Understood',
          confirmButtonColor: '#4f46e5',
          background: isDark ? '#1e293b' : '#ffffff',
          color: isDark ? '#f8fafc' : '#0f172a'
        });
      } else {
        Swal.fire({
          title: 'Cannot Delete Product',
          text: data?.message || err.message || 'Failed to delete product formulation.',
          icon: 'error',
          confirmButtonColor: '#4f46e5',
          background: isDark ? '#1e293b' : '#ffffff',
          color: isDark ? '#f8fafc' : '#0f172a'
        });
      }
    }
  });

  const handleDelete = (item) => {
    const isDark = document.documentElement.classList.contains('dark');
    Swal.fire({
      title: 'Delete Product Configuration?',
      html: `
        <div class="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Are you sure you want to delete <strong class="text-slate-900 dark:text-slate-100">"${item.name}" (${item.code || item.sku || ''})</strong>?
          <p class="text-rose-600 dark:text-rose-400 font-medium mt-1.5 text-[11px]">This action cannot be undone and will be recorded in the audit log.</p>
        </div>
      `,
      icon: 'warning',
      iconColor: '#f59e0b',
      showCancelButton: true,
      confirmButtonText: 'Yes, delete',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      background: isDark ? '#1e293b' : '#ffffff',
      color: isDark ? '#f8fafc' : '#0f172a',
      customClass: {
        popup: 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 select-none',
        confirmButton: 'px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition-all mr-2',
        cancelButton: 'px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold transition-all'
      },
      buttonsStyling: false
    }).then((result) => {
      if (result.isConfirmed) {
        deleteMutation.mutate(item.id);
      }
    });
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    const isDark = document.documentElement.classList.contains('dark');
    const result = await Swal.fire({
      title: 'Bulk Delete Products?',
      html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">You are about to delete <strong>${selectedIds.length}</strong> product formulations. Products with transaction history cannot be deleted.</p>`,
      icon: 'warning',
      iconColor: '#f59e0b',
      showCancelButton: true,
      confirmButtonText: `Delete ${selectedIds.length} products`,
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      background: isDark ? '#1e293b' : '#ffffff',
      color: isDark ? '#f8fafc' : '#0f172a',
      customClass: {
        popup: 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 select-none',
        confirmButton: 'px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition-all mr-2',
        cancelButton: 'px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold transition-all'
      },
      buttonsStyling: false
    });

    if (result.isConfirmed) {
      let failed = 0;
      for (const id of selectedIds) {
        try {
          await api.delete(`/products/${id}`);
        } catch (err) {
          failed++;
        }
      }
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ['products'] });

      if (failed > 0) {
        Swal.fire({
          title: 'Bulk Delete Partially Completed',
          html: `<p class="text-xs text-slate-600 dark:text-slate-400">${failed} product(s) could not be deleted because they are referenced in sales invoices, POS, or production batches.</p>`,
          icon: 'warning',
          confirmButtonColor: '#4f46e5',
          background: isDark ? '#1e293b' : '#ffffff',
          color: isDark ? '#f8fafc' : '#0f172a'
        });
      } else {
        Swal.fire({
          title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Bulk Deletion Successful</span>`,
          html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Selected product configurations removed.</p>`,
          icon: 'success',
          iconColor: '#10b981',
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
          timer: 3000,
          timerProgressBar: true,
          background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
          color: isDark ? '#f8fafc' : '#0f172a',
          customClass: {
            popup: 'rounded-xl border border-emerald-100 dark:border-emerald-950 shadow-lg p-3.5',
            timerProgressBar: 'bg-emerald-500'
          }
        });
      }
    }
  };

  const handleSelectRow = (id) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (visibleItems) => {
    const visibleIds = visibleItems.map(item => item.id);
    const allSelected = visibleIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  // Filter and Sort
  const sortedAndFiltered = useMemo(() => {
    let result = (products || []).filter(item => {
      if (!searchTerm.trim()) return true;
      return fuzzyMatch([
        item.name,
        item.code,
        item.category?.name,
        item.hsnCode,
        item.unit?.abbreviation,
        item.unit?.name,
        item.unitId,
      ], searchTerm);
    });

    result.sort((a, b) => {
      if (sortBy === 'code_asc') {
        return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true, sensitivity: 'base' });
      }
      if (sortBy === 'code_desc') {
        return (b.code || '').localeCompare(a.code || '', undefined, { numeric: true, sensitivity: 'base' });
      }
      if (sortBy === 'name_asc') {
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'name_desc') {
        return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'price_desc') {
        return (parseFloat(b.salePrice) || 0) - (parseFloat(a.salePrice) || 0);
      }
      if (sortBy === 'price_asc') {
        return (parseFloat(a.salePrice) || 0) - (parseFloat(b.salePrice) || 0);
      }
      if (sortBy === 'cost_desc') {
        return (parseFloat(b.totalCost) || 0) - (parseFloat(a.totalCost) || 0);
      }
      if (sortBy === 'cost_asc') {
        return (parseFloat(a.totalCost) || 0) - (parseFloat(b.totalCost) || 0);
      }
      if (sortBy === 'latest') {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return timeB - timeA;
      }
      if (sortBy === 'oldest') {
        const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return timeA - timeB;
      }
      return 0;
    });

    return result;
  }, [products, searchTerm, sortBy]);

  const totalPages = Math.ceil(sortedAndFiltered.length / itemsPerPage) || 1;
  const paginated = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedAndFiltered.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedAndFiltered, currentPage, itemsPerPage]);

  const visibleIds = paginated.map(item => item.id);
  const isAllVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.includes(id));
  const isSomeVisibleSelected = visibleIds.some(id => selectedIds.includes(id)) && !isAllVisibleSelected;

  // Header quick sort toggles
  const handleToggleSortCode = () => {
    setSortBy(prev => (prev === 'code_asc' ? 'code_desc' : 'code_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortName = () => {
    setSortBy(prev => (prev === 'name_asc' ? 'name_desc' : 'name_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortCost = () => {
    setSortBy(prev => (prev === 'cost_desc' ? 'cost_asc' : 'cost_desc'));
    setCurrentPage(1);
  };

  const handleToggleSortPrice = () => {
    setSortBy(prev => (prev === 'price_desc' ? 'price_asc' : 'price_desc'));
    setCurrentPage(1);
  };

  if (view !== 'list') {
    return <ProductForm editId={canEdit ? editId : null} onBack={() => { setView('list'); setEditId(null); }} />;
  }

  return (
    <div className="w-full px-2.5 sm:px-4 py-2.5 space-y-2.5 mx-auto transition-all duration-200">
      {!canEdit && (
        <div className="flex items-start sm:items-center gap-2 p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 rounded-xl text-amber-800 dark:text-amber-300 text-xs font-medium">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <span>You have <strong>Read-Only access</strong> to Products. Modifying product specifications is restricted.</span>
        </div>
      )}

      {/* Sleek Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-2 pb-2.5 sm:pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-800 shadow-3xs shrink-0">
            <Package className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Finished Products
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                {products.length} {products.length === 1 ? 'Product' : 'Products'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Configure finished product specifications, BOM formulas, and selling prices.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-between sm:justify-end shrink-0">
          {/* View Mode Toggle (Table / Grid) */}
          <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0">
            <button
              onClick={() => setDisplayMode('table')}
              className={`p-1 rounded-md transition-all cursor-pointer ${
                displayMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-3xs'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
              }`}
              title="Standard Table List"
            >
              <ListIcon className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setDisplayMode('grid')}
              className={`p-1 rounded-md transition-all cursor-pointer ${
                displayMode === 'grid'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-3xs'
                  : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
              }`}
              title="Cards Grid View"
            >
              <Grid className="w-3.5 h-3.5" />
            </button>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 flex-1 sm:flex-none justify-end">
              <Button 
                onClick={() => setIsImportModalOpen(true)}
                size="sm"
                className="h-8 px-2.5 sm:px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0"
                title="Bulk Material Master Import"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>📥 Material Master Import</span>
              </Button>
              <Button 
                onClick={() => { setEditId(null); setView('add'); }}
                size="sm"
                className="h-8 px-2.5 sm:px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] sm:text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                Add Product
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Selection Notification Banner */}
      {canEdit && selectedIds.length > 0 && (
        <div className="bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl px-3 py-2 sm:py-1.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 shadow-3xs animate__animated animate__fadeIn">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-5 h-5 rounded-md bg-indigo-600 text-white font-bold text-[10px] flex items-center justify-center shadow-3xs shrink-0">
              {selectedIds.length}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200 text-xs">
              {selectedIds.length} {selectedIds.length === 1 ? 'product' : 'products'} selected
            </span>
          </div>
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <button
              onClick={() => setSelectedIds([])}
              className="flex-1 sm:flex-none justify-center px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 rounded-lg transition-colors border border-slate-200/70 sm:border-transparent hover:border-slate-200 dark:hover:border-slate-700 cursor-pointer"
            >
              Clear
            </button>
            <button
              onClick={handleBulkDelete}
              className="flex-1 sm:flex-none justify-center flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-semibold transition-colors shadow-3xs cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Delete Selected
            </button>
          </div>
        </div>
      )}

      {/* Main Table Card */}
      <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs overflow-hidden flex flex-col text-xs">
        <CardContent className="p-0">
          {/* Integrated Pro Toolbar */}
          <div className="px-2.5 sm:px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            {/* Search Input with quick clear */}
            <div className="relative w-full sm:w-64 md:w-72 min-w-0">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search code, name, category, HSN..."
                value={searchTerm}
                onChange={(e) => { 
                  setSearchTerm(e.target.value); 
                  setCurrentPage(1); 
                }}
                className="w-full pl-8 pr-7 py-1.5 border border-slate-200 dark:border-slate-700/80 rounded-lg text-xs bg-white dark:bg-slate-950 dark:text-white focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 h-8 shadow-3xs transition-all placeholder:text-slate-400"
              />
              {searchTerm && (
                <button
                  onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Sorting & Filter Controls */}
            <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end min-w-0">
              {searchTerm && (
                <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium hidden md:inline-flex items-center gap-1 shrink-0">
                  <span>Found {sortedAndFiltered.length} matches</span>
                </div>
              )}

              {/* Sort Dropdown */}
              <div className="relative flex items-center flex-1 sm:flex-none min-w-0">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-indigo-600 dark:text-indigo-400">
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </span>
                <SearchableSelect
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="h-8 w-full sm:w-56 pl-8 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600 truncate"
                  aria-label="Sort options"
                >
                  <option value="code_asc">Sort: Code (PRD-00001 First)</option>
                  <option value="code_desc">Sort: Code (Descending)</option>
                  <option value="name_asc">Sort: Name (A → Z)</option>
                  <option value="name_desc">Sort: Name (Z → A)</option>
                  <option value="price_desc">Sort: Selling Price (High to Low)</option>
                  <option value="price_asc">Sort: Selling Price (Low to High)</option>
                  <option value="cost_desc">Sort: Total Cost (High to Low)</option>
                  <option value="cost_asc">Sort: Total Cost (Low to High)</option>
                  <option value="latest">Sort: Latest Added (Newest)</option>
                  <option value="oldest">Sort: Oldest First</option>
                </SearchableSelect>
                
              </div>

              {/* Quick Reset */}
              {(searchTerm || sortBy !== 'code_asc') && (
                <button
                  onClick={() => {
                    setSearchTerm('');
                    setSortBy('code_asc');
                    setCurrentPage(1);
                  }}
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors flex items-center gap-1 text-[11px] font-medium shrink-0 cursor-pointer"
                  title="Reset filters and sort"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden lg:inline">Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* STANDARD TABLE VIEW MODE (Default) */}
          {displayMode === 'table' && (
            <>
              {/* Mobile & Tablet Card View (< lg) */}
              <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                {canEdit && paginated.length > 0 && !isLoading && (
                  <div className="px-3 py-2 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <TableCheckbox
                        checked={isAllVisibleSelected}
                        indeterminate={isSomeVisibleSelected}
                        onChange={() => handleSelectAll(paginated)}
                      />
                      <span>Select all on page</span>
                    </label>
                    <span>{paginated.length} items</span>
                  </div>
                )}

                {isLoading ? (
                  Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="p-3 space-y-2">
                      <Skeleton className="h-4 w-32 rounded" />
                      <Skeleton className="h-4 w-48 rounded" />
                      <Skeleton className="h-12 w-full rounded" />
                    </div>
                  ))
                ) : paginated.length === 0 ? (
                  <div className="text-center py-10 px-4 text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-1.5">
                      <Package className="w-7 h-7 text-slate-300 dark:text-slate-600 stroke-1" />
                      <p className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                        {searchTerm ? `No products matching "${searchTerm}"` : 'No finished product specifications found.'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {searchTerm ? 'Try clearing your search term.' : 'Click "Add Product" above to create your first recipe formula.'}
                      </p>
                      {searchTerm && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                          className="mt-1.5 h-7 text-xs"
                        >
                          Clear Search
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  paginated.map((item) => {
                    const isSelected = selectedIds.includes(item.id);
                    const uomLabel = item.unit?.abbreviation || item.unit?.name || item.unitId || '—';

                    return (
                      <div
                        key={item.id}
                        className={`p-3 sm:p-3.5 space-y-2.5 transition-colors ${
                          isSelected
                            ? 'bg-indigo-50/50 dark:bg-indigo-950/30'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            {canEdit && (
                              <div className="pt-0.5 shrink-0">
                                <TableCheckbox
                                  checked={isSelected}
                                  onChange={() => handleSelectRow(item.id)}
                                />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                                <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                  {item.code}
                                </span>
                                {item.sku && (
                                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                    {item.sku}
                                  </span>
                                )}
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700 uppercase">
                                  {item.category?.name?.toUpperCase() || 'UNCATEGORISED'}
                                </span>
                                {item.subcategory && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 uppercase">
                                    ↳ {item.subcategory.name?.toUpperCase()}
                                  </span>
                                )}
                              </div>
                              <h3 className="font-bold text-slate-900 dark:text-slate-100 tracking-tight text-xs sm:text-sm break-words leading-snug">
                                {item.name?.toUpperCase()}
                              </h3>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPriceHistoryProduct(item)}
                              className="p-1.5 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer border border-emerald-100 dark:border-emerald-900/60"
                              title="Price Revisions & Quotation/Invoice History"
                            >
                              <TrendingUp className="w-3.5 h-3.5" />
                            </button>
                            {canEdit && (
                              <>
                                <button
                                  onClick={() => { setEditId(item.id); setView('edit'); }}
                                  className="p-1.5 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer border border-indigo-100 dark:border-indigo-900/60"
                                  title="Edit Product"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDelete(item)}
                                  className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer border border-rose-100 dark:border-rose-900/60"
                                  title="Delete Product"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold uppercase">
                            UOM: {uomLabel}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono">
                            HSN: {item.hsnCode || '—'}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900 font-medium">
                            BOM: {item.bom?.length || 0} items
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 bg-slate-50/80 dark:bg-slate-800/40 rounded-lg p-2 border border-slate-100 dark:border-slate-800 text-[11px]">
                          <div className="min-w-0">
                            <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">Total Cost</span>
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 break-all">
                              ₹{parseFloat(item.totalCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div className="min-w-0 text-center">
                            <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">Selling Price</span>
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 break-all">
                              ₹{parseFloat(item.salePrice || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                          <div className="min-w-0 text-right">
                            <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">Stock</span>
                            <span className="font-mono text-slate-600 dark:text-slate-400 font-medium break-all">
                              {item.currentStock ?? item.openingStock ?? 0}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table (>= lg) */}
              <div className="hidden lg:block overflow-x-auto">
              <Table className="text-xs">
                <TableHeader className="bg-slate-50/80 dark:bg-slate-950/80 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
                  <TableRow className="border-b border-slate-200 dark:border-slate-800">
                    {canEdit && (
                      <TableHead className="w-9 px-2 text-center py-2">
                        <TableCheckbox
                          checked={isAllVisibleSelected}
                          indeterminate={isSomeVisibleSelected}
                          onChange={() => handleSelectAll(paginated)}
                        />
                      </TableHead>
                    )}
                    {/* 1. Code */}
                    <TableHead className="py-2 px-3 w-28">
                      <button
                        onClick={handleToggleSortCode}
                        className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none"
                        title="Sort by Code"
                      >
                        <span>Code</span>
                        {sortBy === 'code_asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : sortBy === 'code_desc' ? (
                          <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 hover:text-slate-600" />
                        )}
                      </button>
                    </TableHead>
                    {/* 2. Category (Immediately after Code) */}
                    <TableHead className="py-2 px-3 w-32">Category</TableHead>
                    {/* 3. Name */}
                    <TableHead className="py-2 px-3">
                      <button
                        onClick={handleToggleSortName}
                        className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none"
                        title="Sort by Name"
                      >
                        <span>Specification Name</span>
                        {sortBy === 'name_asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : sortBy === 'name_desc' ? (
                          <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 hover:text-slate-600" />
                        )}
                      </button>
                    </TableHead>
                    {/* 4. UOM */}
                    <TableHead className="py-2 px-3 w-20">UOM</TableHead>
                    {/* 5. HSN */}
                    <TableHead className="py-2 px-3 w-24">HSN</TableHead>
                    {/* 6. BOM items */}
                    <TableHead className="py-2 px-3 w-20 text-center">BOM</TableHead>
                    {/* 7. Total Cost */}
                    <TableHead className="py-2 px-3 text-right w-28">
                      <button
                        onClick={handleToggleSortCost}
                        className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none ml-auto"
                        title="Sort by Cost"
                      >
                        <span>Total Cost</span>
                        {sortBy === 'cost_asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : sortBy === 'cost_desc' ? (
                          <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 hover:text-slate-600" />
                        )}
                      </button>
                    </TableHead>
                    {/* 8. Selling Price */}
                    <TableHead className="py-2 px-3 text-right w-28">
                      <button
                        onClick={handleToggleSortPrice}
                        className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none ml-auto"
                        title="Sort by Selling Price"
                      >
                        <span>Selling Price</span>
                        {sortBy === 'price_asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : sortBy === 'price_desc' ? (
                          <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400 hover:text-slate-600" />
                        )}
                      </button>
                    </TableHead>
                    {/* 9. MOQ (Customer Store Minimum Order Qty) */}
                    <TableHead className="py-2 px-3 text-center w-28">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        MOQ
                      </span>
                    </TableHead>
                    {/* 10. Stock */}
                    <TableHead className="py-2 px-3 text-right w-20">Stock</TableHead>
                    {/* 11. Actions */}
                    {canEdit && <TableHead className="py-2 px-3 text-right w-20">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    Array.from({ length: 5 }).map((_, idx) => (
                      <TableRow key={idx} className="border-b border-slate-100 dark:border-slate-800/60">
                        {canEdit && <TableCell className="py-2 px-2 text-center"><Skeleton className="h-3.5 w-3.5 mx-auto rounded" /></TableCell>}
                        <TableCell className="py-2 px-3"><Skeleton className="h-4 w-20 rounded" /></TableCell>
                        <TableCell className="py-2 px-3"><Skeleton className="h-4 w-24 rounded" /></TableCell>
                        <TableCell className="py-2 px-3"><Skeleton className="h-4 w-44 rounded" /></TableCell>
                        <TableCell className="py-2 px-3"><Skeleton className="h-4 w-12 rounded" /></TableCell>
                        <TableCell className="py-2 px-3"><Skeleton className="h-4 w-16 rounded" /></TableCell>
                        <TableCell className="py-2 px-3 text-center"><Skeleton className="h-4 w-14 mx-auto rounded" /></TableCell>
                        <TableCell className="py-2 px-3 text-right"><Skeleton className="h-4 w-20 ml-auto rounded" /></TableCell>
                        <TableCell className="py-2 px-3 text-right"><Skeleton className="h-4 w-20 ml-auto rounded" /></TableCell>
                        <TableCell className="py-2 px-3 text-center"><Skeleton className="h-5 w-14 mx-auto rounded-full" /></TableCell>
                        <TableCell className="py-2 px-3 text-right"><Skeleton className="h-4 w-12 ml-auto rounded" /></TableCell>
                        {canEdit && <TableCell className="py-2 px-3 text-right"><Skeleton className="h-6 w-14 ml-auto rounded" /></TableCell>}
                      </TableRow>
                    ))
                  ) : paginated.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={canEdit ? 12 : 10} className="text-center py-10 text-slate-400">
                        <div className="flex flex-col items-center justify-center gap-1.5">
                          <Package className="w-7 h-7 text-slate-300 dark:text-slate-600 stroke-1" />
                          <p className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                            {searchTerm ? `No products matching "${searchTerm}"` : 'No finished product specifications found.'}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {searchTerm ? 'Try clearing your search term.' : 'Click "Add Product" above to create your first recipe formula.'}
                          </p>
                          {searchTerm && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                              className="mt-1.5 h-7 text-xs"
                            >
                              Clear Search
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginated.map((item) => {
                      const isSelected = selectedIds.includes(item.id);
                      return (
                        <TableRow 
                          key={item.id} 
                          className={`transition-colors border-b border-slate-100 dark:border-slate-800/70 last:border-none ${
                            isSelected 
                              ? 'bg-indigo-50/50 dark:bg-indigo-950/30' 
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          }`}
                        >
                          {canEdit && (
                            <TableCell className="py-2 px-2 text-center">
                              <TableCheckbox
                                checked={isSelected}
                                onChange={() => handleSelectRow(item.id)}
                              />
                            </TableCell>
                          )}
                          {/* 1. Code & SKU */}
                          <TableCell className="py-2 px-3 font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                            <div>{item.code}</div>
                            {item.sku && (
                              <div className="text-[9px] font-mono text-slate-500 dark:text-slate-400 font-normal">
                                {item.sku}
                              </div>
                            )}
                          </TableCell>
                          {/* 2. Category & Subcategory */}
                          <TableCell className="py-2 px-3 whitespace-nowrap">
                            <div className="flex flex-col gap-0.5">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700 uppercase">
                                {item.category?.name?.toUpperCase() || 'UNCATEGORISED'}
                              </span>
                              {item.subcategory && (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 uppercase">
                                  ↳ {item.subcategory.name?.toUpperCase()}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          {/* 3. Name (After Category) */}
                          <TableCell className="py-2 px-3">
                            <span className="font-bold text-slate-900 dark:text-slate-100 tracking-tight text-xs">
                              {item.name?.toUpperCase()}
                            </span>
                          </TableCell>
                          {/* 4. UOM */}
                          <TableCell className="py-2 px-3 text-slate-600 dark:text-slate-400 font-semibold uppercase text-[11px]">
                            {item.unit?.abbreviation || item.unit?.name || item.unitId || '—'}
                          </TableCell>
                          {/* 5. HSN */}
                          <TableCell className="py-2 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {item.hsnCode || '—'}
                          </TableCell>
                          {/* 6. BOM items count */}
                          <TableCell className="py-2 px-3 text-center whitespace-nowrap">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-900">
                              {item.bom?.length || 0} items
                            </span>
                          </TableCell>
                          {/* 7. Total Cost */}
                          <TableCell className="py-2 px-3 text-right font-mono font-semibold text-slate-700 dark:text-slate-300">
                            ₹{parseFloat(item.totalCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </TableCell>
                          {/* 8. Selling Price */}
                          <TableCell className="py-2 px-3 text-right font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            <div className="flex items-center justify-end gap-1.5">
                              <span>₹{parseFloat(item.salePrice || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                              <button
                                type="button"
                                onClick={() => setPriceHistoryProduct(item)}
                                className="p-1 rounded text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                                title="View Price History & BOM Cost Analysis"
                              >
                                <TrendingUp className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </TableCell>
                          {/* 9. MOQ (Inline editable for MAIN_MASTER / SUPERVISOR) */}
                          <TableCell className="py-2 px-2 text-center whitespace-nowrap">
                            {editingMoqId === item.id ? (
                              <div className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  autoFocus
                                  value={editingMoqValue}
                                  onChange={(e) => setEditingMoqValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveMoq(item);
                                    if (e.key === 'Escape') setEditingMoqId(null);
                                  }}
                                  className="w-14 h-6 px-1.5 text-center font-mono text-[11px] font-bold rounded-md border border-emerald-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-emerald-500"
                                />
                                <button
                                  type="button"
                                  disabled={updateMoqMutation.isPending}
                                  onClick={() => handleSaveMoq(item)}
                                  className="w-5 h-5 rounded bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                  title="Save MOQ"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingMoqId(null)}
                                  className="w-5 h-5 rounded bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                                  title="Cancel"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : canEditMoq ? (
                              <button
                                type="button"
                                onClick={() => handleStartMoqEdit(item)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-pointer transition-colors"
                                title="Click to update Customer Store Minimum Order Qty"
                              >
                                <span>{Math.max(1, Number(item.minOrderQty || 1))}</span>
                                <span className="font-sans uppercase text-[9px] opacity-80">{item.unit?.abbreviation || item.unit?.name || 'pcs'}</span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                                {Math.max(1, Number(item.minOrderQty || 1))} {item.unit?.abbreviation || item.unit?.name || 'pcs'}
                              </span>
                            )}
                          </TableCell>
                          {/* 10. Stock */}
                          <TableCell className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-400 font-medium">
                            {item.currentStock ?? item.openingStock ?? 0}
                          </TableCell>
                          {/* 11. Actions */}
                          {canEdit && (
                            <TableCell className="py-2 px-3 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end space-x-1">
                                <button
                                  type="button"
                                  onClick={() => setPriceHistoryProduct(item)}
                                  className="p-1 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
                                  title="Price Revisions & Quotation/Invoice History"
                                >
                                  <TrendingUp className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  onClick={() => { setEditId(item.id); setView('edit'); }}
                                  className="p-1 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                                  title="Edit Product"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button 
                                  onClick={() => handleDelete(item)} 
                                  className="p-1 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                                  title="Delete Product"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            </>
          )}

          {/* GALLERY GRID VIEW MODE (Default) */}
          {displayMode === 'grid' && (
            <div className="p-3 sm:p-3.5">
              {isLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-3 sm:gap-3.5">
                  {Array.from({ length: 12 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 flex flex-col justify-between"
                    >
                      <Skeleton className="h-36 sm:h-38 w-full rounded-none" />
                      <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                        <div className="space-y-1.5">
                          <Skeleton className="h-4 w-3/4 rounded" />
                          <div className="flex justify-between">
                            <Skeleton className="h-3 w-16 rounded" />
                            <Skeleton className="h-3 w-16 rounded" />
                          </div>
                        </div>
                        <div className="p-2 border border-slate-100 dark:border-slate-800 rounded-lg space-y-1.5">
                          <Skeleton className="h-3 w-full rounded" />
                          <Skeleton className="h-3 w-4/5 rounded" />
                          <Skeleton className="h-4 w-1/2 rounded" />
                        </div>
                        <Skeleton className="h-7 w-full rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : paginated.length === 0 ? (
                <div className="py-16 text-center text-slate-400">
                  <Package className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2 stroke-1" />
                  <p className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                    {searchTerm ? `No products matching "${searchTerm}"` : 'No finished product specifications found.'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {searchTerm ? 'Try clearing your search term.' : 'Click "Add Product" above to create your first recipe formula.'}
                  </p>
                  {searchTerm && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                      className="mt-2 h-7 text-xs"
                    >
                      Clear Search
                    </Button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-3 sm:gap-3.5">
                  {paginated.map((item) => {
                    const isSelected = selectedIds.includes(item.id);
                    const uom = item.unit?.abbreviation || item.unit?.name || item.unitId || 'pcs';
                    const stock = item.currentStock ?? item.openingStock ?? 0;
                    const alert = item.alertLevel ?? 0;
                    const isLowStock = alert > 0 && stock <= alert && stock > 0;
                    const isOutOfStock = stock <= 0;
                    const totalCost = parseFloat(item.totalCost || 0);
                    const salePrice = parseFloat(item.salePrice || 0);

                    return (
                      <div
                        key={item.id}
                        className={`group border rounded-xl bg-white dark:bg-slate-950 overflow-hidden flex flex-col justify-between transition-all duration-200 shadow-3xs hover:shadow-md hover:border-indigo-200 dark:hover:border-indigo-900/60 relative ${
                          isSelected
                            ? 'border-indigo-600 dark:border-indigo-500 ring-1 ring-indigo-600 dark:ring-indigo-500 bg-indigo-50/15 dark:bg-indigo-950/20'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        {/* Top Media / Thumbnail Section */}
                        <div className="h-36 sm:h-38 w-full relative bg-slate-100 dark:bg-slate-900/90 border-b border-slate-100 dark:border-slate-800/80 overflow-hidden shrink-0 flex items-center justify-center">
                          {item.imageUrl ? (
                            <img 
                              src={item.imageUrl} 
                              alt={item.name} 
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-slate-300 dark:text-slate-600 select-none">
                              <Package className="w-8 h-8 stroke-1 mb-1 text-slate-400 dark:text-slate-500 group-hover:scale-110 transition-transform duration-300" />
                              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">Finished Good</span>
                            </div>
                          )}

                          {/* Checkbox overlay top-left */}
                          {canEdit && (
                            <div className="absolute top-2 left-2 z-10 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs p-1 rounded-md border border-slate-200/60 dark:border-slate-700/60 shadow-3xs">
                              <TableCheckbox
                                checked={isSelected}
                                onChange={() => handleSelectRow(item.id)}
                              />
                            </div>
                          )}

                          {/* Product Code Badge top-right */}
                          <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
                            <span className="px-2 py-0.5 bg-slate-900/85 dark:bg-slate-950/90 backdrop-blur-xs rounded-md text-[10px] font-bold font-mono text-white tracking-wider shadow-3xs border border-white/10">
                              {item.code}
                            </span>
                            {item.sku && (
                              <span className="px-1.5 py-0.5 bg-indigo-600/90 backdrop-blur-xs text-white rounded text-[8px] font-mono font-semibold shadow-3xs">
                                {item.sku}
                              </span>
                            )}
                          </div>

                          {/* Bottom category tag overlay */}
                          <div className="absolute bottom-2 left-2 max-w-[85%] truncate flex items-center gap-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xs rounded text-[9px] font-extrabold text-slate-700 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700/60 shadow-3xs truncate uppercase">
                              <Tag className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                              <span className="truncate">{item.category?.name?.toUpperCase() || 'UNCATEGORISED'}</span>
                            </span>
                            {item.subcategory && (
                              <span className="inline-flex items-center px-1.5 py-0.5 bg-indigo-500/90 backdrop-blur-xs text-white rounded text-[8px] font-extrabold shadow-3xs truncate uppercase">
                                {item.subcategory.name?.toUpperCase()}
                              </span>
                            )}
                          </div>

                          {/* Stock status indicator bottom-right */}
                          <div className="absolute bottom-2 right-2">
                            {isOutOfStock ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-500/90 backdrop-blur-xs text-white shadow-3xs">
                                Out of stock
                              </span>
                            ) : isLowStock ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/90 backdrop-blur-xs text-white shadow-3xs">
                                Low: {stock}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-600/90 backdrop-blur-xs text-white shadow-3xs">
                                {stock} {uom}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Card Content Details */}
                        <div className="p-3 flex-1 flex flex-col justify-between space-y-2.5 text-xs">
                          {/* Title & Specs */}
                          <div>
                            <h3 
                              className="font-bold text-slate-900 dark:text-slate-100 text-xs tracking-tight line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors uppercase"
                              title={item.name}
                            >
                              {item.name?.toUpperCase()}
                            </h3>
                            <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1 font-semibold">
                              <span>UOM: <strong className="text-slate-600 dark:text-slate-300 uppercase">{uom}</strong></span>
                              <span>HSN: <strong className="text-slate-600 dark:text-slate-300 font-mono">{item.hsnCode || '—'}</strong></span>
                            </div>
                          </div>

                          {/* Matrix Box */}
                          <div className="bg-slate-50/70 dark:bg-slate-900/60 rounded-lg p-2 border border-slate-100 dark:border-slate-800/80 space-y-1 text-[11px]">
                            <div className="flex justify-between items-center text-slate-500 dark:text-slate-400">
                              <span className="flex items-center gap-1 text-[10px]">
                                <Layers className="w-3 h-3 text-slate-400" /> BOM Ratio:
                              </span>
                              <span className="font-semibold text-slate-700 dark:text-slate-300 text-[10px]">
                                {item.bom?.length || 0} items
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-500 dark:text-slate-400">
                              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">Store MOQ:</span>
                              {editingMoqId === item.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    min="1"
                                    step="1"
                                    autoFocus
                                    value={editingMoqValue}
                                    onChange={(e) => setEditingMoqValue(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveMoq(item);
                                      if (e.key === 'Escape') setEditingMoqId(null);
                                    }}
                                    className="w-12 h-5 px-1 text-center font-mono text-[10px] font-bold rounded border border-emerald-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-white outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={updateMoqMutation.isPending}
                                    onClick={() => handleSaveMoq(item)}
                                    className="w-5 h-5 rounded bg-emerald-600 text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                    title="Save MOQ"
                                  >
                                    <Check className="w-2.5 h-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingMoqId(null)}
                                    className="w-5 h-5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                                    title="Cancel"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : canEditMoq ? (
                                <button
                                  type="button"
                                  onClick={() => handleStartMoqEdit(item)}
                                  className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold font-mono bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-pointer"
                                  title="Click to edit Minimum Order Quantity"
                                >
                                  Min. {Math.max(1, Number(item.minOrderQty || 1))} {uom}
                                </button>
                              ) : (
                                <span className="font-mono font-bold text-[10px] text-emerald-700 dark:text-emerald-400">
                                  Min. {Math.max(1, Number(item.minOrderQty || 1))} {uom}
                                </span>
                              )}
                            </div>
                            <div className="flex justify-between items-center text-slate-500 dark:text-slate-400">
                              <span className="text-[10px]">Total Cost:</span>
                              <span className="font-mono font-medium text-slate-700 dark:text-slate-300 text-[11px]">
                                ₹{totalCost.toFixed(2)}
                              </span>
                            </div>
                            <div className="flex justify-between items-center pt-1 border-t border-dashed border-slate-200 dark:border-slate-700/80">
                              <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-tight">
                                Selling Price:
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-extrabold text-slate-900 dark:text-white text-xs">
                                  ₹{salePrice.toFixed(2)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setPriceHistoryProduct(item)}
                                  className="p-1 rounded text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer"
                                  title="View Price History & Margins"
                                >
                                  <TrendingUp className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Card Actions */}
                          <div className="flex items-center gap-1.5 pt-1">
                            <Button
                              size="sm"
                              type="button"
                              onClick={() => setPriceHistoryProduct(item)}
                              className="h-7 px-2 text-[11px] bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-600 hover:text-white dark:hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/80 font-semibold rounded-lg transition-all shadow-3xs cursor-pointer inline-flex items-center gap-1"
                              title="Price History & Planning"
                            >
                              <TrendingUp className="w-3 h-3" />
                              <span>History</span>
                            </Button>
                            {canEdit && (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => { setEditId(item.id); setView('edit'); }}
                                  className="flex-1 h-7 text-[11px] bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-600 hover:text-white dark:hover:bg-indigo-600 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/80 font-semibold rounded-lg transition-all shadow-3xs cursor-pointer inline-flex items-center justify-center gap-1"
                                >
                                  <Edit className="w-3 h-3" />
                                  <span>Edit</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => handleDelete(item)}
                                  className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer shrink-0"
                                  title="Delete Product"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Integrated Compact Pagination */}
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium text-center sm:text-left">
              Showing <span className="font-semibold text-slate-800 dark:text-slate-200">{paginated.length > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0}</span> to <span className="font-semibold text-slate-800 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, sortedAndFiltered.length)}</span> of <span className="font-semibold text-slate-800 dark:text-slate-200">{sortedAndFiltered.length}</span> products
            </div>

            <div className="w-full sm:w-auto flex justify-center overflow-x-auto max-w-full">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Material Master Bulk Import Modal */}
      <MaterialMasterImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['products'] });
        }}
        subcategories={subcategories}
      />

      {/* Product Price Management & History Intelligence Modal */}
      <ProductPriceHistoryModal
        isOpen={!!priceHistoryProduct}
        product={priceHistoryProduct}
        onClose={() => setPriceHistoryProduct(null)}
        onPriceUpdated={() => {
          queryClient.invalidateQueries({ queryKey: ['products'] });
        }}
      />
    </div>
  );
}
