import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import Swal from 'sweetalert2';
import { 
  Edit, 
  Trash2, 
  Plus, 
  Search, 
  ChevronDown, 
  X, 
  ArrowLeft, 
  AlertCircle, 
  Save, 
  Loader2, 
  Check, 
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Boxes,
  Calendar,
  Scale,
  Sparkles,
  ArrowRightLeft,
  HelpCircle,
  CheckCircle2,
  Lock
} from 'lucide-react';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';

import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import SearchSelect from '@/components/ui/SearchSelect';
import UniversalUomSelect from '@/components/ui/UniversalUomSelect';
import { Pagination } from '@/components/ui/Pagination';
import { Button } from '@/components/ui/button';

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

const UOM_PRESETS = [
  // Packing / Volume / Count
  { label: '1 Box = 10 pcs', category: 'Packing', base: 'box', alt: 'pcs', baseQty: 1, altQty: 10 },
  { label: '1 Box = 20 pcs', category: 'Packing', base: 'box', alt: 'pcs', baseQty: 1, altQty: 20 },
  { label: '1 Carton = 10 Box', category: 'Packing', base: 'carton', alt: 'box', baseQty: 1, altQty: 10 },
  { label: '1 Packet = 50 pcs', category: 'Count', base: 'pack', alt: 'pcs', baseQty: 1, altQty: 50 },
  { label: '1 Dozen = 12 pcs', category: 'Count', base: 'dozen', alt: 'pcs', baseQty: 1, altQty: 12 },
  { label: '1 kg = 1000 gm', category: 'Weight', base: 'kg', alt: 'gm', baseQty: 1, altQty: 1000 },
  { label: '1 Liter = 1000 ml', category: 'Volume', base: 'liter', alt: 'ml', baseQty: 1, altQty: 1000 },
  { label: '1 Roll = 100 Meter', category: 'Length', base: 'roll', alt: 'meter', baseQty: 1, altQty: 100 },
  { label: '1 Drum = 200 Liter', category: 'Custom', base: 'drum', alt: 'liter', baseQty: 1, altQty: 200 }
];

// Searchable Universal UOM Dropdown Component
function UomSelect({ value, onChange, error, disabled, triggerClassName }) {
  return (
    <UniversalUomSelect
      value={value}
      onChange={onChange}
      disabled={disabled}
      error={!!error}
      size="sm"
      triggerClassName={triggerClassName || `text-xs border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 rounded-lg h-8 font-medium ${disabled ? 'opacity-70 cursor-not-allowed bg-slate-50 dark:bg-slate-900' : ''}`}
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

function NonInventoryItemForm({ editId, onBack }) {
  const isEditMode = !!editId;
  const queryClient = useQueryClient();

  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm({
    defaultValues: { 
      unitId: 'pcs', 
      ratePerUnit: 0, 
      code: '',
      hasAlternateUom: false,
      alternateUom: '',
      baseUomQty: 1,
      alternateUomQty: 1,
      description: ''
    }
  });

  const selectedUom = watch('unitId');
  const hasAlternateUom = watch('hasAlternateUom');
  const alternateUom = watch('alternateUom');
  const baseUomQty = watch('baseUomQty') || 1;
  const alternateUomQty = watch('alternateUomQty') || 1;

  const calculatedFactor = (Number(alternateUomQty) > 0 && Number(baseUomQty) > 0)
    ? (Number(alternateUomQty) / Number(baseUomQty))
    : 1;

  const { data: allNonInventoryItems } = useQuery({
    queryKey: ['non-inventory-items-list'],
    queryFn: async () => (await api.get('/item-setup/non-inventory-item')).data,
    enabled: !isEditMode
  });

  const [debouncedName, setDebouncedName] = useState('');
  const [nameMatches, setNameMatches] = useState([]);
  const [isNameFocused, setIsNameFocused] = useState(false);
  const nameValue = watch('name') || '';

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedName(nameValue);
    }, 300);
    return () => clearTimeout(handler);
  }, [nameValue]);

  useEffect(() => {
    if (debouncedName.trim().length >= 1) {
      api.get('/item-setup/non-inventory-item')
        .then(res => {
          const list = res.data || [];
          const matches = list.filter(item => 
            item.name.toLowerCase().includes(debouncedName.toLowerCase()) && 
            item.id !== editId
          );
          setNameMatches(matches);
        })
        .catch(err => console.error(err));
    } else {
      setNameMatches([]);
    }
  }, [debouncedName, editId]);

  useEffect(() => {
    if (!isEditMode && allNonInventoryItems) {
      let maxNum = 0;
      allNonInventoryItems.forEach(item => {
        const match = item.code && item.code.match(/^NI-(\d+)$/);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > maxNum) maxNum = num;
        }
      });
      const nextCode = `NI-${String(maxNum + 1).padStart(7, '0')}`;
      setValue('code', nextCode);
    }
  }, [allNonInventoryItems, isEditMode, setValue]);

  const { data: existingData, isLoading: isFetching } = useQuery({
    queryKey: ['non-inventory-item', editId],
    queryFn: async () => (await api.get(`/item-setup/non-inventory-item/${editId}`)).data,
    enabled: isEditMode
  });

  useEffect(() => {
    if (existingData) {
      let unitValue = existingData.unitId ? existingData.unitId.toLowerCase() : 'pcs';
      if (unitValue === 'ltr') unitValue = 'liter';
      const normalizedData = {
        ...existingData,
        unitId: unitValue,
        hasAlternateUom: Boolean(existingData.hasAlternateUom),
        alternateUom: existingData.alternateUom || existingData.consumptionUnit || '',
        baseUomQty: existingData.baseUomQty != null ? Number(existingData.baseUomQty) : 1,
        alternateUomQty: existingData.alternateUomQty != null ? Number(existingData.alternateUomQty) : 1
      };
      reset(normalizedData);
    }
  }, [existingData, reset]);

  const mutation = useMutation({
    mutationFn: async (data) => {
      data.ratePerUnit = parseFloat(data.ratePerUnit) || 0;
      data.name = data.name.toUpperCase().replace(/[^A-Z ]/g, '').trim().replace(/\s+/g, ' ');
      data.hasAlternateUom = Boolean(data.hasAlternateUom);
      if (data.hasAlternateUom && data.alternateUom) {
        data.baseUomQty = parseFloat(data.baseUomQty) || 1;
        data.alternateUomQty = parseFloat(data.alternateUomQty) || 1;
        data.conversionFactor = data.alternateUomQty / data.baseUomQty;
      }
      if (isEditMode) return (await api.put(`/item-setup/non-inventory-item/${editId}`, data)).data;
      return (await api.post('/item-setup/non-inventory-item', data)).data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['non-inventory-items'] });
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">${isEditMode ? 'Item Updated!' : 'Item Configured!'}</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${isEditMode ? `Non-inventory item "${data.name}" has been updated.` : `Non-inventory item "${data.name}" has been configured.`}</p>`,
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
      onBack();
    },
    onError: (err) => {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Operation Failed</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${err.response?.data?.message || 'Failed to save non-inventory item.'}</p>`,
        icon: 'error',
        iconColor: '#ef4444',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3500,
        timerProgressBar: true,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-xl border border-red-100 dark:border-red-950 shadow-lg p-3.5',
          timerProgressBar: 'bg-red-500'
        }
      });
    }
  });

  const onSubmit = (data) => {
    data.name = data.name.toUpperCase().replace(/[^A-Z ]/g, '').trim().replace(/\s+/g, ' ');
    const duplicate = nameMatches.find(item => item.name.toLowerCase() === data.name.toLowerCase());
    if (duplicate) {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: '<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Duplicate Name Detected</span>',
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">An item named <strong>"${data.name}"</strong> already exists (${duplicate.code}). Do you want to proceed and save it anyway?</p>`,
        icon: 'warning',
        iconColor: '#f59e0b',
        showCancelButton: true,
        confirmButtonColor: '#4f46e5',
        cancelButtonColor: '#ef4444',
        confirmButtonText: 'Yes, save anyway',
        cancelButtonText: 'Cancel',
        background: isDark ? '#1e293b' : '#ffffff',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-2xl border border-amber-100 dark:border-amber-950 shadow-xl p-5'
        }
      }).then(res => {
        if (res.isConfirmed) mutation.mutate(data);
      });
    } else {
      mutation.mutate(data);
    }
  };

  if (isEditMode && isFetching) {
    return (
      <div className="w-full max-w-4xl px-2.5 sm:px-5 py-2.5 space-y-2.5 mx-auto">
        <Skeleton className="h-7 w-full max-w-48 rounded-lg" />
        <Skeleton className="h-60 w-full rounded-xl" />
      </div>
    );
  }

  const isPurchased = isEditMode && Boolean(existingData?.hasPurchases);
  const poNumbers = existingData?.purchaseOrders || [];

  return (
    <div className="w-full max-w-4xl px-2.5 sm:px-5 py-2.5 space-y-2.5 mx-auto transition-all duration-200">
      {/* Sleek Header */}
      <div className="flex items-start sm:items-center gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onBack}
          className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 mt-0.5 sm:mt-0"
          title="Back to list"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
        </Button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
            <Boxes className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{isEditMode ? 'Edit Non-Inventory Item' : 'Add Non-Inventory Item'}</span>
          </h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            Configure non-inventory service items, expenses, and utility rates.
          </p>
        </div>
      </div>

      {/* PO Purchased Locked Warning Banner */}
      {isPurchased && (
        <div className="p-2.5 sm:p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-100 shadow-2xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="font-bold flex flex-wrap items-center gap-1.5 text-amber-950 dark:text-amber-200">
              <span>Purchase Order History Detected</span>
              <span className="px-1.5 py-0.5 bg-amber-200 dark:bg-amber-900/60 rounded text-[10px] font-mono text-amber-900 dark:text-amber-300 break-all">
                PO: {poNumbers.join(', ')}
              </span>
            </div>
            <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
              This non-inventory item has already been purchased in Purchase Orders. Core fields (Code, Primary Unit, Standard Rate, Opening Stock) are locked to maintain ledger history. <strong>Item Name is editable and updating it will automatically sync across existing purchase orders.</strong>
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)}>
        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs overflow-visible">
          <CardHeader className="px-3 sm:px-3.5 py-2 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-950/30">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span>
              <span>Item Configuration</span>
              {isPurchased && <span className="sm:ml-auto text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wide">✓ Item Name Editable (Syncs with POs)</span>}
            </div>
          </CardHeader>
          <CardContent className="p-3.5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            
            {/* Code Field */}
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Item Code *</label>
              <input
                {...register('code', { required: 'Code is required' })}
                readOnly
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none h-8 font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-slate-50/60 cursor-not-allowed"
              />
            </div>

            {/* Name Field */}
            <div className="space-y-1 relative sm:col-span-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Item Name *</label>
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                  {isPurchased ? 'Syncs with POs' : 'Capital A-Z & Spaces only'}
                </span>
              </div>
              <input
                {...register('name', { 
                  required: 'Item name is required',
                  pattern: {
                    value: /^[A-Z ]+$/,
                    message: 'Only capital letters (A-Z) and spaces are allowed'
                  },
                  validate: (val) => {
                    if (!val || !val.trim()) return 'Item name cannot be empty';
                    if (!/^[A-Z ]+$/.test(val)) return 'Only capital letters (A-Z) and spaces are allowed';
                    return true;
                  }
                })}
                onChange={(e) => {
                  const upper = e.target.value.toUpperCase().replace(/[^A-Z ]/g, '');
                  setValue('name', upper, { shouldValidate: true });
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Backspace' ||
                    e.key === 'Delete' ||
                    e.key === 'Tab' ||
                    e.key === 'Enter' ||
                    e.key === 'ArrowLeft' ||
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowUp' ||
                    e.key === 'ArrowDown' ||
                    e.key === 'Home' ||
                    e.key === 'End' ||
                    e.ctrlKey ||
                    e.metaKey
                  ) {
                    return;
                  }
                  if (!/^[a-zA-Z ]$/.test(e.key)) {
                    e.preventDefault();
                  }
                }}
                onFocus={() => setIsNameFocused(true)}
                onBlur={(e) => {
                  register('name').onBlur?.(e);
                  setTimeout(() => setIsNameFocused(false), 200);
                }}
                className={`w-full px-2.5 py-1.5 border border-slate-200 rounded-lg dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 h-8 font-semibold text-xs transition-all shadow-3xs uppercase tracking-wide ${isPurchased ? 'opacity-70 cursor-not-allowed bg-slate-100 dark:bg-slate-800' : ''}`}
                placeholder="e.g. MACHINE MAINTENANCE SERVICE, FREIGHT CHARGES"
              />
              {errors.name && <span className="text-[11px] text-rose-500 font-medium block">{errors.name.message}</span>}

              {/* Similar Duplicate Warn overlay - Only display when focused on Name */}
              {!isPurchased && isNameFocused && nameMatches.length > 0 && (
                <div className="absolute z-20 w-full mt-1 bg-amber-50 dark:bg-amber-950/90 border border-amber-200 dark:border-amber-800 rounded-lg p-2.5 shadow-md flex items-start justify-between gap-2 animate__animated animate__fadeIn">
                  <div className="flex items-start gap-2 flex-1">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Similar items exist:</p>
                      <ul className="list-disc pl-3.5 mt-0.5 space-y-0.5 text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                        {nameMatches.slice(0, 3).map(m => (
                          <li key={m.id}>{m.name} ({m.code})</li>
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

            {/* UOM Select */}
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Unit of Measure (UOM) *</label>
              <UomSelect
                value={selectedUom}
                onChange={(val) => !isPurchased && setValue('unitId', val)}
                error={errors.unitId}
                disabled={isPurchased}
              />
              {errors.unitId && <span className="text-[11px] text-rose-500 font-medium block">{errors.unitId.message}</span>}
            </div>

            {/* Rate Per Unit */}
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Standard Rate / Unit (INR) *</label>
              <input
                type="number"
                step="0.01"
                disabled={isPurchased}
                {...register('ratePerUnit', { required: 'Rate is required', min: 0 })}
                className={`w-full px-2.5 py-1.5 border border-slate-200 rounded-lg dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 h-8 font-mono text-xs font-bold ${isPurchased ? 'opacity-70 cursor-not-allowed bg-slate-100 dark:bg-slate-800' : ''}`}
                placeholder="0.00"
              />
              {errors.ratePerUnit && <span className="text-[11px] text-rose-500 font-medium block">{errors.ratePerUnit.message}</span>}
            </div>

            {/* Opening Stock */}
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Opening Balance / Quantity</label>
              <input
                type="number"
                step="0.01"
                disabled={isEditMode || isPurchased}
                {...register('openingStock', { min: 0 })}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 h-8 font-mono text-xs font-bold bg-slate-50/60 disabled:opacity-75 cursor-not-allowed"
                placeholder="0.00"
              />
            </div>

            {/* Description / Notes */}
            <div className="space-y-1 sm:col-span-2 md:col-span-3">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">Description / Service Details</label>
              <textarea
                {...register('description')}
                rows="2"
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg dark:bg-slate-950 dark:border-slate-800 dark:text-white focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 text-xs font-medium resize-none"
                placeholder="Describe nature of service or procurement expense..."
              />
            </div>

          </CardContent>
        </Card>

        {/* Alternate UOM & Conversion Engine Card */}
        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs overflow-visible mt-2.5">
          <CardHeader className="px-3 sm:px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-950/30 flex flex-row flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 min-w-0">
              <span className={`w-2 h-2 rounded-full transition-colors shrink-0 ${hasAlternateUom ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
              <Scale className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span className="leading-snug">Alternate Unit of Measure (UOM) & Conversion Rate</span>
            </div>

            {/* Toggle Switch */}
            <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                {hasAlternateUom ? 'Enabled' : 'Disabled'}
              </span>
              <input
                type="checkbox"
                {...register('hasAlternateUom')}
                className="sr-only peer"
              />
              <div className="w-8 h-4.5 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all dark:border-slate-600 peer-checked:bg-indigo-600 relative"></div>
            </label>
          </CardHeader>

          <CardContent className="p-3 sm:p-3.5 space-y-3 text-xs">
            {!hasAlternateUom ? (
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/40 border border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <HelpCircle className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                <div className="text-[11px] leading-relaxed">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Single UOM Active: </span>
                  This non-inventory item is measured solely in <strong>{selectedUom ? selectedUom.toUpperCase() : 'its Base Unit'}</strong>. Enable this option if you purchase in one packaging unit (e.g. <em>Box</em> or <em>Carton</em>) but count or allocate in another unit (e.g. <em>Pieces</em>, <em>Packets</em>, or <em>Meters</em>).
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 animate__animated animate__fadeIn">
                {/* 1. Quick Presets */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-500" />
                      Quick Conversion Presets
                    </span>
                    <span className="text-[10px] text-slate-400">Click to apply common ratio</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {UOM_PRESETS.map((preset, idx) => {
                      const isMatch = selectedUom && (
                        preset.base.toLowerCase() === selectedUom.toLowerCase() ||
                        preset.alt.toLowerCase() === selectedUom.toLowerCase()
                      );
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setValue('alternateUom', preset.alt);
                            setValue('baseUomQty', preset.baseQty);
                            setValue('alternateUomQty', preset.altQty);
                            if (preset.base.toLowerCase() !== (selectedUom || '').toLowerCase()) {
                              setValue('unitId', preset.base);
                            }
                          }}
                          className={`text-[10px] px-2 py-1 rounded-md font-semibold transition-all border cursor-pointer ${
                            isMatch
                              ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800'
                              : 'bg-white hover:bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
                          }`}
                        >
                          <span className="opacity-60 mr-1 text-[9px]">[{preset.category}]</span>
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Visual Equivalence Ratio Builder */}
                <div className="p-2.5 sm:p-3 bg-gradient-to-r from-indigo-50/70 via-purple-50/40 to-slate-50 dark:from-indigo-950/30 dark:via-purple-950/20 dark:to-slate-950/30 rounded-xl border border-indigo-100 dark:border-indigo-900/50 space-y-2">
                  <div className="text-[11px] font-bold text-indigo-950 dark:text-indigo-200 flex flex-wrap items-center justify-between gap-1.5">
                    <span>Equivalence Conversion Equation</span>
                    <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                      Ratio: {baseUomQty} {selectedUom || 'Base'} = {alternateUomQty} {alternateUom || 'Alt'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                    {/* Primary/Base Unit Qty */}
                    <div className="flex items-center justify-between sm:justify-start gap-1 bg-white dark:bg-slate-900 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 shadow-3xs w-full sm:w-auto">
                      <span className="text-[10px] text-slate-400 font-bold">QTY</span>
                      <input
                        type="number"
                        step="any"
                        min="0.000001"
                        {...register('baseUomQty', { required: 'Base quantity required', min: 0.000001 })}
                        className="w-16 text-center font-mono font-bold text-xs bg-transparent focus:outline-none text-slate-800 dark:text-white"
                        placeholder="1"
                      />
                      <span className="font-extrabold text-[11px] uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200">
                        {selectedUom || 'Base'}
                      </span>
                    </div>

                    <div className="text-slate-400 flex items-center justify-center font-bold px-1 text-sm mx-auto sm:mx-0">
                      <ArrowRightLeft className="w-4 h-4 text-indigo-500" />
                    </div>

                    {/* Equals Alternate Qty & Dropdown */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 w-full sm:w-auto sm:flex-1 min-w-0">
                      <div className="flex items-center justify-between sm:justify-start gap-1 bg-white dark:bg-slate-900 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 shadow-3xs flex-1 sm:flex-none">
                        <span className="text-[10px] text-slate-400 font-bold">EQUALS</span>
                        <input
                          type="number"
                          step="any"
                          min="0.000001"
                          {...register('alternateUomQty', { required: 'Alt quantity required', min: 0.000001 })}
                          className="w-16 text-center font-mono font-bold text-xs bg-transparent focus:outline-none text-slate-800 dark:text-white"
                          placeholder="1"
                        />
                      </div>

                      {/* Alternate UOM Dropdown */}
                      <div className="w-full sm:w-36 min-w-0">
                        <UomSelect
                          value={alternateUom}
                          onChange={(val) => setValue('alternateUom', val)}
                          error={errors.alternateUom}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 3. Live Calculated Conversion Result Banner */}
                  <div className="pt-2 border-t border-indigo-100/80 dark:border-indigo-900/40 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Effective Factor: <strong>1 {selectedUom || 'Base'} = {calculatedFactor.toLocaleString(undefined, { maximumFractionDigits: 6 })} {alternateUom || 'Alt'}</strong>
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      Multiplier: ×{calculatedFactor.toFixed(4)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button 
            type="submit" 
            disabled={mutation.isPending}
            className="flex-1 sm:flex-none justify-center h-8 px-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg shadow-xs font-semibold text-xs cursor-pointer inline-flex items-center gap-1.5 transition-colors"
          >
            {mutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {isEditMode ? 'Update Item' : 'Save Item'}
          </Button>
          <Button 
            type="button" 
            onClick={onBack}
            variant="outline"
            className="flex-1 sm:flex-none justify-center h-8 px-3.5 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-semibold text-xs cursor-pointer transition-colors"
          >
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}

export default function NonInventoryItemListPage() {
  const user = useAuthStore(s => s.user);
  const canEdit = user?.role === 'MAIN_MASTER';

  const [view, setView] = useState('list'); // list | add | edit
  const [editId, setEditId] = useState(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('latest');
  const [selectedIds, setSelectedIds] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const queryClient = useQueryClient();

  const { data: nonInventoryItems = [], isLoading } = useQuery({
    queryKey: ['non-inventory-items'],
    queryFn: async () => {
      const response = await api.get('/item-setup/non-inventory-item');
      return response.data;
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      await api.delete(`/item-setup/non-inventory-item/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['non-inventory-items'] });
      setSelectedIds(prev => prev.filter(selectedId => selectedId !== editId));
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Item Deleted</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Non-inventory item has been removed and recorded in the audit log.</p>`,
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
      const poList = data?.purchaseOrders || [];

      if (poList.length > 0) {
        Swal.fire({
          title: '<span class="text-base font-bold text-rose-600 dark:text-rose-400">Cannot Delete Non-Inventory Item</span>',
          html: `
            <div class="text-left text-xs space-y-2.5 mt-2">
              <div class="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
                ${data.message || 'This item has already been purchased in Purchase Order(s).'}
              </div>
              <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Associated Purchase Orders:</div>
              <div class="max-h-40 overflow-y-auto space-y-1.5 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 bg-slate-50 dark:bg-slate-900">
                ${poList.map(po => `
                  <div class="flex items-center justify-between text-xs py-1 border-b border-slate-200/60 dark:border-slate-800/60 last:border-0 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    <span>${po}</span>
                    <span class="text-[10px] text-amber-600 dark:text-amber-400 font-sans font-medium">Purchased Record</span>
                  </div>
                `).join('')}
              </div>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">
                Items with purchase order history cannot be deleted. You can configure Alternate Unit of Measure (UOM) & Conversion Rate instead.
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
          title: 'Cannot Delete Item',
          text: data?.message || err.message || 'Failed to delete non-inventory item.',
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
    const poList = item.purchaseOrders || [];

    if (item.hasPurchases || poList.length > 0) {
      Swal.fire({
        title: '<span class="text-base font-bold text-rose-600 dark:text-rose-400">Cannot Delete Non-Inventory Item</span>',
        html: `
          <div class="text-left text-xs space-y-2.5 mt-2">
            <div class="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium">
              Item <strong class="text-slate-900 dark:text-white">"${item.name}" (${item.code})</strong> has already been purchased in <strong>${poList.length || 'active'} Purchase Order(s)</strong>.
            </div>
            <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Associated Purchase Orders:</div>
            <div class="max-h-40 overflow-y-auto space-y-1.5 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 bg-slate-50 dark:bg-slate-900">
              ${poList.map(po => `
                <div class="flex items-center justify-between text-xs py-1 border-b border-slate-200/60 dark:border-slate-800/60 last:border-0 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                  <span>${po}</span>
                  <span class="text-[10px] text-amber-600 dark:text-amber-400 font-sans font-medium">Purchased Record</span>
                </div>
              `).join('')}
            </div>
            <p class="text-[11px] text-slate-500 dark:text-slate-400">
              Items with purchase order history cannot be deleted. You can configure Alternate Unit of Measure (UOM) & Conversion Rate instead.
            </p>
          </div>
        `,
        icon: 'error',
        confirmButtonText: 'Understood',
        confirmButtonColor: '#4f46e5',
        background: isDark ? '#1e293b' : '#ffffff',
        color: isDark ? '#f8fafc' : '#0f172a'
      });
      return;
    }

    Swal.fire({
      title: 'Delete Non-Inventory Item?',
      html: `
        <div class="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Are you sure you want to delete <strong class="text-slate-900 dark:text-slate-100">"${item.name}" (${item.code})</strong>?
          <p class="text-rose-600 dark:text-rose-400 font-medium mt-1.5 text-[11px]">This action cannot be undone and will be logged in the audit log.</p>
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
      title: 'Bulk Delete Items?',
      html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">You are about to delete <strong>${selectedIds.length}</strong> non-inventory items. Items with purchase orders cannot be deleted.</p>`,
      icon: 'warning',
      iconColor: '#f59e0b',
      showCancelButton: true,
      confirmButtonText: `Delete ${selectedIds.length} items`,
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
      let errorMessages = [];
      for (const id of selectedIds) {
        try {
          await api.delete(`/item-setup/non-inventory-item/${id}`);
        } catch (err) {
          failed++;
          if (err.response?.data?.message) {
            errorMessages.push(err.response.data.message);
          }
        }
      }
      setSelectedIds([]);
      queryClient.invalidateQueries({ queryKey: ['non-inventory-items'] });
      
      if (failed > 0) {
        Swal.fire({
          title: 'Bulk Delete Partially Completed',
          html: `<p class="text-xs text-slate-600 dark:text-slate-400">${failed} item(s) could not be deleted because they are referenced in purchase orders or other records.</p>`,
          icon: 'warning',
          confirmButtonColor: '#4f46e5',
          background: isDark ? '#1e293b' : '#ffffff',
          color: isDark ? '#f8fafc' : '#0f172a'
        });
      } else {
        Swal.fire({
          title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Bulk Deletion Successful</span>`,
          html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Selected non-inventory items removed.</p>`,
          icon: 'success',
          iconColor: '#10b981',
          toast: true,
          position: 'top-end',
          showConfirmButton: false,
          timer: 3000,
          timerProgressBar: true,
          background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
          color: isDark ? '#f8fafc' : '#0f172a'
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
      setSelectedIds(prev => {
        const unique = new Set([...prev, ...visibleIds]);
        return Array.from(unique);
      });
    }
  };

  // Filter and Sort
  const sortedAndFiltered = useMemo(() => {
    let result = nonInventoryItems.filter(item => {
      const term = searchTerm.toLowerCase().trim();
      if (!term) return true;
      return (
        (item.name || '').toLowerCase().includes(term) ||
        (item.code || '').toLowerCase().includes(term) ||
        (item.unitId || '').toLowerCase().includes(term) ||
        (item.description || '').toLowerCase().includes(term)
      );
    });

    result.sort((a, b) => {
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
      if (sortBy === 'name_asc') {
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'name_desc') {
        return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'code_asc') {
        return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true });
      }
      if (sortBy === 'code_desc') {
        return (b.code || '').localeCompare(a.code || '', undefined, { numeric: true });
      }
      if (sortBy === 'rate_desc') {
        return (parseFloat(b.ratePerUnit) || 0) - (parseFloat(a.ratePerUnit) || 0);
      }
      if (sortBy === 'rate_asc') {
        return (parseFloat(a.ratePerUnit) || 0) - (parseFloat(b.ratePerUnit) || 0);
      }
      return 0;
    });

    return result;
  }, [nonInventoryItems, searchTerm, sortBy]);

  const totalPages = Math.ceil(sortedAndFiltered.length / itemsPerPage) || 1;
  const paginated = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedAndFiltered.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedAndFiltered, currentPage, itemsPerPage]);

  const visibleIds = paginated.map(item => item.id);
  const isAllVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.includes(id));
  const isSomeVisibleSelected = visibleIds.some(id => selectedIds.includes(id)) && !isAllVisibleSelected;

  // Header quick sort toggles
  const handleToggleSortName = () => {
    setSortBy(prev => (prev === 'name_asc' ? 'name_desc' : 'name_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortCode = () => {
    setSortBy(prev => (prev === 'code_asc' ? 'code_desc' : 'code_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortRate = () => {
    setSortBy(prev => (prev === 'rate_desc' ? 'rate_asc' : 'rate_desc'));
    setCurrentPage(1);
  };

  if (view !== 'list') {
    return <NonInventoryItemForm editId={canEdit ? editId : null} onBack={() => { setView('list'); setEditId(null); }} />;
  }

  return (
    <div className="w-full px-2.5 sm:px-4 py-2.5 space-y-2.5 mx-auto transition-all duration-200">
      {!canEdit && (
        <div className="flex items-start sm:items-center gap-2 p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 rounded-xl text-amber-800 dark:text-amber-300 text-xs font-medium">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
          <span>You have <strong>Read-Only access</strong> to Non-Inventory Items. Modifying item setup is restricted.</span>
        </div>
      )}

      {/* Sleek Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-2 pb-2.5 sm:pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-800 shadow-3xs shrink-0">
            <Boxes className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                Non-Inventory Items
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800">
                {nonInventoryItems.length} {nonInventoryItems.length === 1 ? 'Item' : 'Items'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
              Configure non-inventory service items, direct expenses, and utility rates.
            </p>
          </div>
        </div>

        {canEdit && (
          <Button 
            onClick={() => { setEditId(null); setView('add'); }}
            size="sm"
            className="h-8 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-3xs transition-all cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0 w-full sm:w-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Item
          </Button>
        )}
      </div>

      {/* Selection Notification Banner */}
      {canEdit && selectedIds.length > 0 && (
        <div className="bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl px-3 py-2 sm:py-1.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 shadow-3xs animate__animated animate__fadeIn">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-5 h-5 rounded-md bg-indigo-600 text-white font-bold text-[10px] flex items-center justify-center shadow-3xs shrink-0">
              {selectedIds.length}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200 text-xs">
              {selectedIds.length} {selectedIds.length === 1 ? 'item' : 'items'} selected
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
                placeholder="Search code, name, UOM, description..."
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
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="h-8 w-full sm:w-56 pl-8 pr-7 text-xs font-semibold border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1.5 focus:ring-indigo-500/30 focus:border-indigo-500 appearance-none cursor-pointer transition-all shadow-3xs hover:border-slate-300 dark:hover:border-slate-600 truncate"
                  aria-label="Sort options"
                >
                  <option value="latest">Sort: Latest Added (Newest)</option>
                  <option value="oldest">Sort: Oldest First</option>
                  <option value="name_asc">Sort: Name (A → Z)</option>
                  <option value="name_desc">Sort: Name (Z → A)</option>
                  <option value="code_asc">Sort: Code (Ascending)</option>
                  <option value="code_desc">Sort: Code (Descending)</option>
                  <option value="rate_desc">Sort: Rate (High to Low)</option>
                  <option value="rate_asc">Sort: Rate (Low to High)</option>
                </select>
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3 h-3" />
                </span>
              </div>

              {/* Quick Reset */}
              {(searchTerm || sortBy !== 'latest') && (
                <button
                  onClick={() => {
                    setSearchTerm('');
                    setSortBy('latest');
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
                  <Skeleton className="h-4 w-28 rounded" />
                  <Skeleton className="h-4 w-48 rounded" />
                  <Skeleton className="h-9 w-full rounded" />
                </div>
              ))
            ) : paginated.length === 0 ? (
              <div className="text-center py-10 px-4 text-slate-400">
                <div className="flex flex-col items-center justify-center gap-1.5">
                  <Boxes className="w-7 h-7 text-slate-300 dark:text-slate-600 stroke-1" />
                  <p className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                    {searchTerm ? `No items matching "${searchTerm}"` : 'No non-inventory items configured.'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {searchTerm ? 'Try clearing your search term.' : 'Click "Add Item" above to configure service & expense items.'}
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
                          <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400 block">
                            {item.code}
                          </span>
                          <h3 className="font-bold text-slate-900 dark:text-slate-100 tracking-tight text-xs sm:text-sm break-words leading-snug">
                            {item.name}
                          </h3>
                        </div>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => { setEditId(item.id); setView('edit'); }}
                            className="p-1.5 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer border border-indigo-100 dark:border-indigo-900/60"
                            title="Edit Item"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(item)}
                            className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer border border-rose-100 dark:border-rose-900/60"
                            title="Delete Item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-700 dark:text-slate-300 font-bold uppercase text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                        UOM: {item.unitId}
                      </span>
                      {item.hasAlternateUom && item.alternateUom && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200/60 dark:border-emerald-800/50">
                          1 {item.unitId} = {Number(item.conversionFactor || (item.alternateUomQty / item.baseUomQty) || 1).toLocaleString()} {item.alternateUom}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 bg-slate-50/80 dark:bg-slate-800/40 rounded-lg p-2 border border-slate-100 dark:border-slate-800 text-[11px]">
                      <div className="min-w-0">
                        <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">Rate (INR)</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white break-all">
                          ₹{parseFloat(item.ratePerUnit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="min-w-0 text-right">
                        <span className="block text-[9px] uppercase font-bold tracking-wider text-slate-400">Op. Stock</span>
                        <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold break-all">
                          {item.openingStock ?? 0}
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
                  <TableHead className="py-2 px-3 w-32">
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
                  <TableHead className="py-2 px-3">
                    <button
                      onClick={handleToggleSortName}
                      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none"
                      title="Sort by Name"
                    >
                      <span>Item Name</span>
                      {sortBy === 'name_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : sortBy === 'name_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400 hover:text-slate-600" />
                      )}
                    </button>
                  </TableHead>
                  <TableHead className="py-2 px-3 w-20">UOM</TableHead>
                  <TableHead className="py-2 px-3 text-right w-28">
                    <button
                      onClick={handleToggleSortRate}
                      className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer select-none ml-auto"
                      title="Sort by Rate"
                    >
                      <span>Rate (INR)</span>
                      {sortBy === 'rate_asc' ? (
                        <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : sortBy === 'rate_desc' ? (
                        <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-400 hover:text-slate-600" />
                      )}
                    </button>
                  </TableHead>
                  <TableHead className="py-2 px-3 text-right w-20">Op. Stock</TableHead>
                  {canEdit && <TableHead className="py-2 px-3 text-right w-20">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <TableRow key={idx} className="border-b border-slate-100 dark:border-slate-800/60">
                      {canEdit && <TableCell className="py-2 px-2 text-center"><Skeleton className="h-3.5 w-3.5 mx-auto rounded" /></TableCell>}
                      <TableCell className="py-2 px-3"><Skeleton className="h-4 w-24 rounded" /></TableCell>
                      <TableCell className="py-2 px-3"><Skeleton className="h-4 w-48 rounded" /></TableCell>
                      <TableCell className="py-2 px-3"><Skeleton className="h-4 w-12 rounded" /></TableCell>
                      <TableCell className="py-2 px-3 text-right"><Skeleton className="h-4 w-20 ml-auto rounded" /></TableCell>
                      <TableCell className="py-2 px-3 text-right"><Skeleton className="h-4 w-12 ml-auto rounded" /></TableCell>
                      {canEdit && <TableCell className="py-2 px-3 text-right"><Skeleton className="h-6 w-14 ml-auto rounded" /></TableCell>}
                    </TableRow>
                  ))
                ) : paginated.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={canEdit ? 7 : 6} className="text-center py-10 text-slate-400">
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <Boxes className="w-7 h-7 text-slate-300 dark:text-slate-600 stroke-1" />
                        <p className="font-semibold text-xs text-slate-600 dark:text-slate-300">
                          {searchTerm ? `No items matching "${searchTerm}"` : 'No non-inventory items configured.'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {searchTerm ? 'Try clearing your search term.' : 'Click "Add Item" above to configure service & expense items.'}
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
                        <TableCell className="py-2 px-3 font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                          {item.code}
                        </TableCell>
                        <TableCell className="py-2 px-3">
                          <span className="font-bold text-slate-900 dark:text-slate-100 tracking-tight text-xs">
                            {item.name}
                          </span>
                        </TableCell>
                        <TableCell className="py-2 px-3">
                          <div className="flex flex-col gap-0.5">
                            <span className="text-slate-700 dark:text-slate-300 font-bold uppercase text-[11px]">
                              {item.unitId}
                            </span>
                            {item.hasAlternateUom && item.alternateUom && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200/60 dark:border-emerald-800/50 w-fit">
                                1 {item.unitId} = {Number(item.conversionFactor || (item.alternateUomQty / item.baseUomQty) || 1).toLocaleString()} {item.alternateUom}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-2 px-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                          ₹{parseFloat(item.ratePerUnit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </TableCell>
                        <TableCell className="py-2 px-3 text-right font-mono text-slate-600 dark:text-slate-400 font-medium">
                          {item.openingStock ?? 0}
                        </TableCell>
                        {canEdit && (
                          <TableCell className="py-2 px-3 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end space-x-0.5">
                              <button 
                                onClick={() => { setEditId(item.id); setView('edit'); }}
                                className="p-1 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                                title="Edit Item"
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button 
                                onClick={() => handleDelete(item)} 
                                className="p-1 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                                title="Delete Item"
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
          
          {/* Pagination */}
          <div className="px-3 py-2 sm:py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex flex-col sm:flex-row justify-between items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="text-center sm:text-left">
              {sortedAndFiltered.length > 0 ? (
                <span>
                  Showing <strong className="text-slate-700 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</strong> to <strong className="text-slate-700 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, sortedAndFiltered.length)}</strong> of <strong className="text-slate-700 dark:text-slate-200">{sortedAndFiltered.length}</strong> items
                </span>
              ) : (
                <span>0 items found</span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="w-full sm:w-auto flex justify-center overflow-x-auto max-w-full">
                <Pagination 
                  currentPage={currentPage} 
                  totalPages={totalPages} 
                  onPageChange={setCurrentPage} 
                />
              </div>
            )}

            <div className="text-[10px] text-slate-400 hidden sm:block">
              Page {currentPage} of {totalPages}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
