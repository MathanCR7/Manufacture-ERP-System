import { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Search, ShieldCheck,
  Sparkles, Info, RefreshCw, Box, AlertCircle
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/axios';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import { formatIndian } from '../utils/productionCalculation';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DEFAULT_CATEGORY_TABS = [
  { id: 'ALL', label: 'All Active Moulds' },
  { id: '2000 Series', label: '2000 Series (Egypt)' },
  { id: '3000 Series', label: '3000 Series (Flat Stick)' },
  { id: '6000 Series', label: '6000 Series' },
  { id: '8000 Series', label: '8000 Series (Kulfi)' },
];

function extractMouldList(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.moulds)) return payload.moulds;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.rows)) return payload.rows;
  return [];
}

export default function ProductionMouldPickerModal({
  isOpen = false,
  onClose,
  onSelectMould,
  selectedMouldId = null,
  initialCategory = 'ALL',
  moulds: initialMoulds = [],
  categories: propCategories = [],
}) {
  const [moulds, setMoulds] = useState(() => (Array.isArray(initialMoulds) ? initialMoulds : []));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [activeCategory, setActiveCategory] = useState(initialCategory || 'ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL, VERIFIED

  const fetchMoulds = useCallback(async () => {
    const fallbackList = Array.isArray(initialMoulds) && initialMoulds.length > 0 ? initialMoulds : [];
    try {
      setLoading(true);
      setLoadError(null);
      if (fallbackList.length > 0) {
        setMoulds(fallbackList);
      }

      const endpoints = [
        '/item-setup/mould-master?all=1',
        '/production/standard/moulds?all=1',
        '/production/moulds?all=1',
        '/production/standard/moulds',
        '/production/moulds',
      ];

      let loadedList = [];
      let lastErr = null;
      for (const endpoint of endpoints) {
        try {
          const res = await api.get(endpoint);
          const candidate = extractMouldList(res?.data);
          if (candidate.length > 0) {
            loadedList = candidate;
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }

      if (loadedList.length > 0) {
        setMoulds(loadedList);
      } else if (fallbackList.length > 0) {
        setMoulds(fallbackList);
      } else {
        setMoulds([]);
        if (lastErr) {
          setLoadError(lastErr?.response?.data?.error || lastErr?.message || 'Unable to load mould master list.');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [initialMoulds]);

  // Fetch moulds catalogue whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    fetchMoulds();
  }, [isOpen, fetchMoulds]);

  const activeMoulds = useMemo(
    () => moulds.filter(m => String(m.status || 'ACTIVE').toUpperCase() !== 'INACTIVE'),
    [moulds]
  );

  const categoryTabs = useMemo(() => {
    const knownIds = new Set(DEFAULT_CATEGORY_TABS.map(t => t.id));
    const extraCats = [];
    const seenExtra = new Set();

    const addCat = (raw) => {
      const cat = String(raw || '').trim();
      if (!cat || knownIds.has(cat) || seenExtra.has(cat) || cat === 'VERIFIED_SPECS' || cat === 'ALL') return;
      seenExtra.add(cat);
      extraCats.push({ id: cat, label: cat });
    };

    (Array.isArray(propCategories) ? propCategories : []).forEach(addCat);
    activeMoulds.forEach(m => addCat(m.mould_category || m.mouldCategory));

    return [
      ...DEFAULT_CATEGORY_TABS,
      ...extraCats,
      { id: 'VERIFIED_SPECS', label: '⭐ Verified Specs' }
    ];
  }, [activeMoulds, propCategories]);

  // Filtered moulds
  const filteredMoulds = useMemo(() => {
    return activeMoulds.filter(m => {
      const cat = m.mould_category || m.mouldCategory || '';
      const specStatus = String(m.specification_status || m.specificationStatus || '').toUpperCase();
      const code = (m.mould_code || m.mouldCode || '').toLowerCase();
      const name = (m.mould_name || m.mouldName || '').toLowerCase();
      const model = (m.model_number || m.modelNumber || '').toLowerCase();
      const supplier = (m.supplier_name || m.supplierName || '').toLowerCase();
      const machine = (m.machine_type || m.machineType || '').toLowerCase();

      // Category filter
      if (activeCategory === 'VERIFIED_SPECS') {
        if (specStatus !== 'VERIFIED') return false;
      } else if (activeCategory !== 'ALL' && cat !== activeCategory) {
        return false;
      }

      // Specification status filter
      if (statusFilter !== 'ALL' && specStatus !== statusFilter) {
        return false;
      }

      // Search term
      if (searchTerm.trim()) {
        if (!fuzzyMatch([code, name, model, supplier, machine, cat], searchTerm)) {
          return false;
        }
      }

      return true;
    });
  }, [activeMoulds, activeCategory, statusFilter, searchTerm]);

  if (!isOpen) return null;

  const modalContent = (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 bg-slate-900/70 backdrop-blur-sm animate-in fade-in duration-150">
      <div 
        className="w-full max-w-4xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]"
        role="dialog"
        aria-modal="true"
      >
        {/* ── HEADER ── */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  Ice Cream Mould Specifications Master
                </h2>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300">
                  {activeMoulds.length} Moulds Active
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Verified standard mould specifications with tray cavity capacity and batch delivery math
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ── FORMULA HIGHLIGHT BAR ── */}
        <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-900/40 px-5 py-2.5 flex items-center justify-between gap-3 text-xs shrink-0 flex-wrap">
          <div className="flex items-center gap-2 text-indigo-900 dark:text-indigo-200 font-medium">
            <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>
              <strong>Nominal Mould Set Capacity Formula:</strong>
              <code className="ml-2 px-2 py-0.5 rounded bg-white dark:bg-slate-900 font-mono text-[11.5px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200">
                Total Nominal Capacity (ml) = Cavity Volume (ml) × Cavities per Tray
              </code>
            </span>
          </div>
          <div className="text-[11px] text-indigo-600 dark:text-indigo-300 font-semibold">
            Manufacturer: Satnam Group (SS 304 Brine Tank Line)
          </div>
        </div>

        {/* ── SEARCH & CATEGORY FILTER BAR ── */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col gap-3 shrink-0">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search by mould code (SG-2006, SG-3006, SG-8112, SG-8115), series, shape..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-8 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/60 dark:bg-slate-950 focus:outline-hidden focus:ring-1.5 focus:ring-indigo-500 focus:bg-white transition-all shadow-3xs"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded-full cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Status:</span>
              <SearchableSelect
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="text-xs border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 bg-white dark:bg-slate-950 font-semibold text-slate-700 dark:text-slate-300 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
              >
                <option value="ALL">All Statuses</option>
                <option value="VERIFIED">Verified Specifications</option>
              </SearchableSelect>
            </div>
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1">
            {categoryTabs.map(tab => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveCategory(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>{tab.label}</span>
                  {active && <span className="w-1.5 h-1.5 rounded-full bg-white ml-0.5" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── MOULDS GRID CONTENT ── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50/50 dark:bg-slate-950/40">
          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
              <RefreshCw className="w-8 h-8 animate-spin text-indigo-500" />
              <p className="text-xs font-medium">Loading mould specifications from database...</p>
            </div>
          ) : filteredMoulds.length === 0 ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
              <AlertCircle className="w-10 h-10 text-slate-300" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                {loadError ? 'Failed to load moulds' : 'No moulds match your criteria'}
              </p>
              <p className="text-xs text-slate-400">
                {loadError || 'Try adjusting your category tabs or search query.'}
              </p>
              <div className="flex items-center gap-2 mt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setActiveCategory('ALL'); setSearchTerm(''); setStatusFilter('ALL'); }}
                  className="text-xs font-bold"
                >
                  Reset Filters
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={fetchMoulds}
                  className="text-xs font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Reload Moulds
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredMoulds.map(m => {
                const code = m.mould_code || m.mouldCode;
                const name = m.mould_name || m.mouldName;
                const category = m.mould_category || m.mouldCategory;
                const supplier = m.supplier_name || m.supplierName;
                const cap = Number(m.capacity_ml ?? m.capacityMl ?? 0);
                const cav = (m.cavity_count !== null && m.cavity_count !== undefined) ? Number(m.cavity_count) : ((m.cavityCount !== null && m.cavityCount !== undefined) ? Number(m.cavityCount) : null);
                const totalNominal = (m.total_nominal_capacity_ml !== null && m.total_nominal_capacity_ml !== undefined) ? Number(m.total_nominal_capacity_ml) : (cav !== null ? cap * cav : null);
                const deliveryText = m.dimension_text || m.dimensionText || '';
                const isSelected = selectedMouldId === m.id || selectedMouldId === code;

                return (
                  <div
                    key={m.id || code}
                    onClick={() => onSelectMould && onSelectMould({
                      ...m,
                      id: m.id,
                      mould_code: code,
                      mouldCode: code,
                      mould_name: name,
                      mouldName: name,
                      mould_category: category,
                      mouldCategory: category,
                      capacity_ml: cap,
                      capacityMl: cap,
                      cavity_count: cav,
                      cavityCount: cav,
                      total_nominal_capacity_ml: totalNominal,
                      dimension_text: deliveryText,
                      dimensionText: deliveryText,
                      linkedRawMaterials: m.linkedRawMaterials || m.linked_raw_materials || []
                    })}
                    className={`p-4 rounded-2xl border transition-all cursor-pointer relative flex flex-col justify-between ${
                      isSelected
                        ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30 ring-2 ring-indigo-500/20 shadow-md'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-300 hover:shadow-xs'
                    }`}
                  >
                    {/* Top Row: Code & Category Badge */}
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <span className="font-mono text-xs font-black text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800">
                          {code}
                        </span>

                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/70 dark:text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-300 shrink-0">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" />
                          VERIFIED SPEC
                        </span>
                      </div>

                      {/* Mould Title */}
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1 mt-1">
                        {name}
                      </h4>
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                        {category} • {supplier || 'Satnam Group'}
                      </p>
                    </div>

                    {/* Delivery & Mould Set Highlight Badge */}
                    {deliveryText && (
                      <div className="mt-2.5 px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/40 flex items-center justify-between text-xs">
                        <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                          Set & Delivery:
                        </span>
                        <span className="font-mono font-bold text-amber-900 dark:text-amber-200 text-[11.5px]">
                          {deliveryText}
                        </span>
                      </div>
                    )}

                    {/* Specifications Metrics Box */}
                    <div className="my-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800/80 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 text-[11px]">Cavity Capacity:</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {cap.toFixed(0)} ml
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 text-[11px]">Cavities per Tray:</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {cav !== null ? `${cav} cavities` : '42 cavities'}
                        </span>
                      </div>

                      <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                        <span className="text-indigo-600 dark:text-indigo-400 font-bold text-[11px]">
                          Tray Nominal Capacity:
                        </span>
                        <span className="font-mono font-black text-indigo-600 dark:text-indigo-400 text-sm">
                          {totalNominal !== null ? `${formatIndian(totalNominal)} ml` : 'Computed'}
                        </span>
                      </div>
                    </div>

                    {/* Stick & Packaging Cover Specification Master (Database Driven) */}
                    {(() => {
                      const dynamicRms = Array.isArray(m.linkedRawMaterials) 
                        ? m.linkedRawMaterials 
                        : (typeof m.linkedRawMaterials === 'string' ? JSON.parse(m.linkedRawMaterials || '[]') : []);

                      if (dynamicRms.length > 0) {
                        return (
                          <div className="my-2 p-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 space-y-1 text-xs">
                                {dynamicRms.map((rm, rIdx) => {
                                  const rmLabel = rm.rmName || rm.name || 'Linked Raw Material';
                                  const rmCode = rm.rmCode || rm.code || '';
                                  const rmQty = Number(rm.qtyPerUnit ?? rm.quantityPerUnit ?? 1);
                                  const rmUom = rm.uom || rm.baseUom || '';
                                  return (
                                    <div key={rIdx} className="flex items-center justify-between text-[11px] gap-1.5">
                                      <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1 shrink-0">
                                        {rm.role?.toLowerCase().includes('stick') ? (
                                          <Sparkles className="w-3 h-3 text-amber-500" />
                                        ) : (
                                          <Box className="w-3 h-3 text-indigo-500" />
                                        )}
                                        {rm.role || 'Linked Material'}:
                                      </span>
                                      <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 truncate max-w-[190px]" title={`${rmLabel} ${rmCode ? `(${rmCode})` : ''} • ${rmQty} ${rmUom}`}>
                                        {rmLabel} {rmCode ? `(${rmCode})` : ''} • {rmQty} {rmUom}
                                      </span>
                                    </div>
                                  );
                                })}
                          </div>
                        );
                      }

                      // Fallback for older legacy records
                      const codeUpper = (code || '').toUpperCase();
                      const nameUpper = (name || '').toUpperCase();
                      let stickName = 'STICK 144 MM';
                      let coverName = 'PACKING ROLL 170MM (RM-00156)';

                      if (codeUpper.includes('2006') || nameUpper.includes('EGYPT') || nameUpper.includes('65')) {
                        stickName = 'STICK 65 MM (Wooden Stick)';
                        coverName = 'PACKING ROLL 130MM (RM-00155)';
                      } else if (codeUpper.includes('8115') || (nameUpper.includes('KULFI') && (nameUpper.includes('LARGE') || nameUpper.includes('70')))) {
                        stickName = 'Round Stick (Wooden Kulfi Stick)';
                        coverName = 'PACKING ROLL 170MM (RM-00156)';
                      } else if (codeUpper.includes('3006') || nameUpper.includes('FLAT')) {
                        stickName = 'STICK 144 MM (Flat Stick)';
                        coverName = 'PACKING ROLL 170MM (RM-00156)';
                      } else if (codeUpper.includes('8112') || nameUpper.includes('8112') || nameUpper.includes('KULFI')) {
                        stickName = 'STICK 144 MM (Wooden Stick)';
                        coverName = 'PACKING ROLL 170MM (RM-00156)';
                      }

                      return (
                        <div className="my-2 p-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 space-y-1 text-xs">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-amber-500" />
                              Wooden Stick:
                            </span>
                            <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                              {stickName}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                              <Box className="w-3 h-3 text-indigo-500" />
                              Suggested Wrapper:
                            </span>
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                              {coverName}
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Material & Line */}
                    <div className="text-[10px] text-slate-500 border-t border-slate-100 dark:border-slate-800/60 pt-2 flex items-center justify-between">
                      <span className="font-medium text-slate-600 dark:text-slate-400">
                        {m.material || 'Stainless Steel 304'}
                      </span>
                      <span className="font-medium text-slate-400">
                        {m.machine_type || m.machineType || 'Brine Tank Line'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── FOOTER ── */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between shrink-0 text-xs text-slate-500 flex-wrap gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Active Mould Specs:
            </span>
            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
              SG 2006 (18ml • STICK 65 MM • Roll 130MM) • SG 3006 (40ml • STICK 144 MM • Roll 170MM) • SG 8112 (50ml • STICK 144 MM • Roll 170MM) • SG 8115 (70ml • Round Stick • Roll 170MM)
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            className="text-xs font-bold rounded-xl cursor-pointer"
          >
            Cancel
          </Button>
        </div>

      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
